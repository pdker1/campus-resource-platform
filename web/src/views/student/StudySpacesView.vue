<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import UiIcon from '@/components/UiIcon.vue'
import LibraryArtwork from '@/components/LibraryArtwork.vue'
import SeatMapCanvas from '@/components/SeatMapCanvas.vue'
import RepairCreateDialog from '@/components/RepairCreateDialog.vue'
import {roomTheme,roomLocation,roomDisplayName} from '@/utils/presentation'
import {reservations} from '@/api/reservation'
import {beijingTime,reservationCreationNotice} from '@/utils/reservation'
import { dictionaries, studentRooms, studentRoom } from '@/api/resource'
import { calendar, timeOptions, availability, seatMap, createReservation } from '@/api/reservation'
import { feedback, isUncertain } from '@/utils/auth-feedback'
import { hourLabel, effectiveRoomStatus, roomAvailabilityLabel } from '@/utils/resource'
import { studentLocationOptions, normalizeStudentLocation, clearLocationDescendants, locationQuery, buildingOptionLabel, floorOptionLabel, type LocationLevel } from '@/utils/resource-filters'
import { hourInstant } from '@/utils/reservation'
import { showReservationNotice } from '@/utils/reservation-feedback'
import { useVisiblePolling } from '@/composables/useVisiblePolling'
import { useSessionStore } from '@/stores/session'
import type { Dictionaries, Room } from '@/types/resource'
import type { RoomAvailability, SeatMap, SeatAvailability, CreateReservation } from '@/types/reservation'

const route=useRoute(),session=useSessionStore()
const dict=ref<Dictionaries>({campuses:[],buildings:[],floors:[],departments:[]}),ready=ref(false)
const dates=ref<string[]>([]),catalogue=ref<Room[]>([]),detail=ref<Room|null>(null),results=ref<RoomAvailability[]>([]),map=ref<SeatMap|null>(null)
const loading=ref(false),error=ref(''),message=ref(''),searched=ref(false),selected=ref<SeatAvailability|null>(null)
const startHours=ref<number[]>([]),endHours=ref<number[]>([]),maxSingleHours=ref(4)
const filters=reactive({campusId:'',buildingId:'',floorId:'',roomId:'',date:'',start:null as number|null,end:null as number|null,power:''})
const pending=ref<{key:string;input:CreateReservation}|null>(null),busy=ref(false),uncertain=ref(false),confirming=ref(false)
const locked=computed(()=>busy.value || uncertain.value || confirming.value)
const locationChoices=computed(()=>studentLocationOptions(dict.value,catalogue.value,filters))
const campuses=computed(()=>locationChoices.value.campuses)
const buildings=computed(()=>locationChoices.value.buildings)
const floors=computed(()=>locationChoices.value.floors)
const candidates=computed(()=>locationChoices.value.rooms)
const power=computed(()=>filters.power===''?undefined:filters.power==='true')
const rows=computed(()=>{
  const groups=new Map<number,SeatAvailability[]>()
  for(const seat of map.value?.seats || []) {const group=groups.get(seat.rowNo)||[];group.push(seat);groups.set(seat.rowNo,group)}
  return [...groups.entries()].sort((a,b)=>a[0]-b[0])
})
const nextStudy=ref<import('@/types/reservation').Reservation|null>(null)
let generation=0,carriedSeatApplied=false
async function loadNextStudy(){const first=await reservations({scope:'UPCOMING',pageNo:1,pageSize:1});nextStudy.value=first.total>1?(await reservations({scope:'UPCOMING',pageNo:first.total,pageSize:1})).items[0]||null:first.items[0]||null}
function dateLabel(date:string){return `${Number(date.slice(5,7))}月${Number(date.slice(8,10))}日`}
function resetFilters(){Object.assign(filters,{campusId:'',buildingId:'',floorId:'',roomId:'',power:''});void changed()}
function chooseId(id:string){const value=map.value?.seats.find(s=>s.id===id);if(value)void choose(value)}
function endTime(value:string){return hourLabel((new Date(value).getUTCHours()+8)%24||24)}
function locationParams() {return {...locationQuery(filters),studyRoomId:filters.roomId||undefined}}
function interval() {return filters.start!==null && filters.end!==null && filters.date?{usageDate:filters.date,startAt:hourInstant(filters.date,filters.start),endAt:hourInstant(filters.date,filters.end),hasPower:power.value}:null}
function clearResult() {selected.value=null;map.value=null;results.value=[];searched.value=false;message.value='';confirming.value=false}
async function options(current:number) {
  const scope=detail.value?[detail.value]:candidates.value.filter(r=>!filters.roomId||r.id===filters.roomId)
  if(!filters.date||!scope.length) {startHours.value=[];endHours.value=[];filters.start=null;filters.end=null;return}
  const args={usageDate:filters.date,hasPower:power.value,seatId:selected.value?.id}
  let values=await Promise.all(scope.map(r=>timeOptions(r.id,args)))
  if(current!==generation)return
  if(values[0])maxSingleHours.value=values[0].maxSingleHours
  startHours.value=[...new Set(values.flatMap(v=>v.startHours))].sort((a,b)=>a-b)
  if(filters.start===null || !startHours.value.includes(filters.start))filters.start=startHours.value[0]??null
  if(filters.start!==null) values=await Promise.all(scope.map(r=>timeOptions(r.id,{...args,startHour:filters.start!})))
  if(current!==generation)return
  endHours.value=[...new Set(values.flatMap(v=>v.endHours))].sort((a,b)=>a-b)
  if(filters.end===null || !endHours.value.includes(filters.end))filters.end=endHours.value[0]??null
}
async function reloadResults(current:number) {
  const params=interval();if(!params) {map.value=null;results.value=[];return}
  if(detail.value) {
    const result=await seatMap(detail.value.id,params)
    if(current!==generation)return
    map.value=result
    if(typeof route.query.seat==='string' && !carriedSeatApplied) {
      carriedSeatApplied=true
      const original=result.seats.find(s=>s.id===route.query.seat)
      if(original?.availability==='FREE')selected.value=original
      else message.value='原座位在当前时段不可预约，请重新选择日期、时段或座位。'
    }
    if(selected.value && !result.seats.some(s=>s.id===selected.value?.id&&s.availability==='FREE'))selected.value=null
  } else {
    const result=await availability({...locationParams(),...params})
    if(current===generation)results.value=result
  }
}
async function load(silent=false) {
  if(locked.value)return
  const current=++generation
  if(!silent)loading.value=true
  error.value=''
  try {
    if(!ready.value) {dict.value=await dictionaries();ready.value=true}
    const cal=await calendar();if(current!==generation)return
    dates.value=cal.availableDates;maxSingleHours.value=cal.maxSingleHours
    if(!dates.value.includes(filters.date)) {filters.date=dates.value[0]||'';clearResult()}
    const roomId=route.params.id?String(route.params.id):null
    if(roomId) {const result=await studentRoom(roomId);if(current!==generation)return;detail.value=result}
    else {const result=await studentRooms({});if(current!==generation)return;detail.value=null;catalogue.value=result;normalizeStudentLocation(dict.value,result,filters)}
    if(current!==generation)return
    const priorStart=filters.start,priorEnd=filters.end
    await options(current)
    if(current!==generation)return
    if(selected.value && (priorStart!==filters.start || priorEnd!==filters.end)) {selected.value=null;await options(current);if(current!==generation)return}
    if(interval()) {await reloadResults(current);if(current===generation)searched.value=true}
    else if(current===generation) {map.value=null;results.value=[];selected.value=null;searched.value=false}
    if(!detail.value)await loadNextStudy()
  } catch(failure) {if(current===generation){error.value=feedback(failure);map.value=null;results.value=[];selected.value=null;startHours.value=[];endHours.value=[];filters.start=null;filters.end=null}}
  finally {if(current===generation)loading.value=false}
}
async function changed(level?:LocationLevel) {
  if(locked.value)return
  if(level)clearLocationDescendants(filters,level)
  clearResult();await load()
}
async function search() {
  if(locked.value||loading.value)return
  clearResult();await load()
}
async function choose(seat:SeatAvailability) {
  if(seat.availability!=='FREE'||locked.value||loading.value)return
  selected.value=seat;error.value='';loading.value=true;const current=++generation
  try {await options(current)} catch(failure){if(current===generation){error.value=feedback(failure);selected.value=null}} finally {if(current===generation)loading.value=false}
}
function confirm() {
  const params=interval();if(!selected.value||!params||locked.value)return
  pending.value={key:crypto.randomUUID(),input:{seatId:selected.value.id,usageDate:params.usageDate,startAt:params.startAt,endAt:params.endAt}}
  confirming.value=true;error.value=''
}
async function submit() {
  if(!pending.value||busy.value)return
  busy.value=true;error.value=''
  try {
    const result=await createReservation(pending.value.key,pending.value.input)
    uncertain.value=false;pending.value=null;confirming.value=false;selected.value=null
    message.value=''
    const notice=reservationCreationNotice(result)
    showReservationNotice(notice.title,notice.message,notice.type)
    busy.value=false;await load(true)
  } catch(failure) {uncertain.value=isUncertain(failure);error.value=feedback(failure)+(uncertain.value?'；请使用「核对本次提交」重试，保留原座位和时段。':'');if(!uncertain.value){confirming.value=false;pending.value=null}}
  finally {busy.value=false}
}
watch(()=>route.params.id,()=>{generation++;carriedSeatApplied=false;clearResult();detail.value=null;filters.start=null;filters.end=null;filters.roomId='';filters.date=typeof route.query.date==='string'?route.query.date:'';if(typeof route.query.start==='string')filters.start=Number(route.query.start);if(typeof route.query.end==='string')filters.end=Number(route.query.end);void load()},{immediate:true})
useVisiblePolling(async()=>{if(!loading.value)await load(true)})
</script>

<template>
  <main :class="detail?'page-container room-detail-page':'explore-editorial'">
    <section v-if="!route.params.id" class="hero"><div class="hero-copy"><div class="eyebrow"><span class="tiny-line"/>FUDAN STUDY SPACES</div><h1>让专注，<br/>有一席之地<span>。</span></h1><p>在书页与时光之间，找到属于你的安静角落。<br/>提前预约，从容开启每一段自习。</p><div class="hero-meta"><span><UiIcon name="seat"/>选一席，静心学</span><i/><span><UiIcon name="sun"/>每日 08:00 开放新预约</span></div></div><div class="hero-visual"><LibraryArtwork/><div class="hero-stamp">笃学 · 致远<span>STAY CURIOUS, STAY FOCUSED</span></div><span class="art-caption">一席静好，一寸光阴。</span></div></section>
    <div v-else class="breadcrumb"><RouterLink to="/student/rooms">探索自习空间</RouterLink><UiIcon name="chevron"/><span>{{detail?roomDisplayName(detail):'查找空间'}}</span></div>
    <div v-if="detail" class="button-row"><RepairCreateDialog :room-id="detail.id" :room-name="roomDisplayName(detail)" /><RouterLink to="/student/repairs" class="btn ghost">我的报修</RouterLink></div>
    <section :class="{'search-section':!route.params.id}"><form class="filter-panel" @submit.prevent="search"><div class="date-tabs" role="group" aria-label="预约日期"><button v-for="(date,index) in dates" :key="date" type="button" :class="{selected:filters.date===date}" :disabled="loading||locked" @click="filters.date=date;changed()"><span>{{['今天','明天','后天'][index]}}</span><strong>{{dateLabel(date)}}</strong></button></div><div v-if="!route.params.id" class="location-filters" role="group" aria-label="空间位置筛选"><label><span>校区</span><select v-model="filters.campusId" :disabled="loading||locked||!campuses.length" @change="changed('campus')"><option value="">全部校区</option><option v-for="item in campuses" :key="item.id" :value="item.id">{{item.name}}</option></select></label><label><span>楼宇</span><select v-model="filters.buildingId" aria-label="楼宇" :disabled="loading||locked||!buildings.length" @change="changed('building')"><option value="">{{buildings.length?'全部楼宇':'暂无匹配楼宇'}}</option><option v-for="item in buildings" :key="item.id" :value="item.id">{{buildingOptionLabel(dict,item,filters.campusId)}}</option></select></label><label><span>楼层</span><select v-model="filters.floorId" aria-label="楼层" :disabled="loading||locked||!floors.length" @change="changed('floor')"><option value="">{{floors.length?'全部楼层':'暂无匹配楼层'}}</option><option v-for="item in floors" :key="item.id" :value="item.id">{{floorOptionLabel(dict,item,filters)}}</option></select></label><label class="search-field"><span>自习室</span><select v-model="filters.roomId" aria-label="自习室名称" :disabled="loading||locked||!candidates.length" @change="changed()"><option value="">{{candidates.length?'全部自习室':'暂无匹配空间'}}</option><option v-for="room in candidates" :key="room.id" :value="room.id">{{roomDisplayName(room)}}</option></select></label></div><div class="filter-fields"><label><span>开始时间</span><select v-model="filters.start" :disabled="loading||locked" @change="changed()"><option v-if="!startHours.length" :value="null">无可预约时段</option><option v-for="hour in startHours" :key="hour" :value="hour">{{hourLabel(hour)}}</option></select></label><span class="filter-dash">—</span><label><span>结束时间</span><select v-model="filters.end" :disabled="loading||locked" @change="changed()"><option v-if="!endHours.length" :value="null">无可预约时段</option><option v-for="hour in endHours" :key="hour" :value="hour">{{hourLabel(hour)}}</option></select></label><button class="btn primary search-submit" :disabled="loading||locked||!interval()"><UiIcon name="search"/>查找座位</button></div><p class="time-range-note" role="status">{{endHours.length?`当前最晚可选 ${hourLabel(endHours[endHours.length-1]!)}，不跨越不可预约时段。`:'当前条件下无可预约时段，请调整日期或空间。'}}</p><div class="filter-extra"><label class="check"><UiIcon name="plug"/><select v-model="filters.power" aria-label="插座筛选" :disabled="loading||locked" @change="changed()"><option value="">全部插座条件</option><option value="true">有插座</option><option value="false">无插座</option></select></label><template v-if="!route.params.id"><button type="button" class="text-btn" :disabled="loading||locked" @click="resetFilters">重置条件</button></template><span class="filter-note"><UiIcon name="info"/>仅展示你有使用资格的空间</span></div></form></section>
    <p v-if="session.identity?.mustChangePassword" class="notice">请先<RouterLink to="/account/password">修改初始或重置密码</RouterLink>，再新增预约。已有预约仍可查询和履行。</p><p v-if="loading" role="status" class="muted loading-line">正在查询…</p><p v-if="error" role="alert" class="form-error">{{error}}</p><p v-if="message" role="status" class="form-success">{{message}} <RouterLink to="/student/reservations">查看我的预约 →</RouterLink></p>
    <template v-if="!route.params.id"><div class="upcoming" :class="{'no-booking':!nextStudy}"><div class="upcoming-icon"><UiIcon :name="nextStudy?'calendar':'book'"/></div><div v-if="nextStudy"><small>你的下一场自习</small><strong>{{nextStudy.roomName}} <span>{{nextStudy.seatCode}} 座</span></strong><span>{{beijingTime(nextStudy.startAt)}}—{{endTime(nextStudy.endAt)}} · {{nextStudy.signedAt?'已签到':'开始前 15 分钟可签到'}}</span></div><div v-else><strong>为下一段专注，留一个位置</strong><span>选好时间，找到属于你的自习空间。</span></div><RouterLink to="/student/reservations" class="text-link">查看预约<UiIcon name="arrow"/></RouterLink></div><section class="spaces-section"><div class="section-heading"><div><span class="eyebrow">FIND YOUR FOCUS</span><h2>寻找一处，安心自习</h2></div><span>{{results.length}} 处匹配空间 <i class="dot"/>{{filters.date}} · {{filters.start!==null?hourLabel(filters.start):'—'}}—{{filters.end!==null?hourLabel(filters.end):'—'}}</span></div><div class="room-grid"><article v-for="item in results" :key="item.room.id" class="room-card"><div class="room-cover" :class="roomTheme(item.room)"><LibraryArtwork/><span class="room-type">{{item.room.roomType==='PUBLIC'?'公共自习室':'本院系专属（含实验室）'}}</span><span class="room-floor">{{item.room.floorLabel||'院系'}}</span></div><div class="room-card-body"><div class="room-card-top"><span class="room-location"><UiIcon name="pin"/>{{[item.room.campusName,item.room.buildingName,item.room.floorLabel].filter(Boolean).join(' · ')}}</span><span class="badge" :class="effectiveRoomStatus(item.room)==='ENABLED'?'green':'muted'">{{roomAvailabilityLabel(item.room)}}</span></div><h3>{{roomDisplayName(item.room)}}</h3><p class="room-subtitle">{{item.room.locationDescription}}</p><div class="room-features"><span><UiIcon name="clock"/>{{hourLabel(item.room.openHour)}}—{{hourLabel(item.room.closeHour)}}</span><span><UiIcon name="plug"/>可筛选插座座位</span></div><div class="room-card-bottom"><span><strong>{{item.freeSeatCount}}</strong><small> / {{item.seatCount}} 席可预约</small></span><RouterLink class="btn soft" :to="{path:`/student/rooms/${item.room.id}`,query:{date:filters.date,start:filters.start,end:filters.end}}">选择座位<UiIcon name="arrow"/></RouterLink></div></div></article></div><div v-if="!loading&&!results.length&&!error" class="empty"><UiIcon name="book"/><h3>没有匹配的自习室</h3><p>试试调整日期、校区或搜索条件。</p><button class="btn soft" @click="resetFilters">重置筛选</button></div></section><div class="rule-strip"><span><UiIcon name="clock"/>各空间独立设置开放时间</span><span><UiIcon name="seat"/>单笔最多 {{maxSingleHours}} 小时</span><span><UiIcon name="calendar"/>可预约含当天共 3 天</span><span><UiIcon name="shield"/>到场签到，珍惜每一席</span></div></template>
    <div v-else-if="map" class="seat-workbench"><section class="seat-map-panel"><div class="seat-panel-heading"><div><span class="eyebrow">CHOOSE YOUR SEAT</span><h2>{{roomDisplayName(map.room)}}</h2><p><UiIcon name="pin"/>{{roomLocation(map.room)}}</p></div><span class="badge green">{{map.seats.filter(s=>s.availability==='FREE').length}} 席可约</span></div><SeatMapCanvas :seats="map.seats" :selected-id="selected?.id" :busy="locked||loading" @select="chooseId"/></section><aside class="booking-summary"><div class="eyebrow">YOUR RESERVATION</div><h3>预约确认</h3><div class="selected-seat-display"><UiIcon name="seat"/><strong>{{selected?.seatCode||'—'}}</strong><span>{{selected?'已选择座位':'请在左侧选择座位'}}</span><button v-if="selected" class="text-btn" :disabled="locked" @click="selected=null;load()">重新选座</button></div><dl><div><dt>预约日期</dt><dd>{{filters.date}}</dd></div><div><dt>自习时段</dt><dd>{{filters.start!==null?hourLabel(filters.start):'—'}}—{{filters.end!==null?hourLabel(filters.end):'—'}}</dd></div><div><dt>本次时长</dt><dd>{{filters.start!==null&&filters.end!==null?`${filters.end-filters.start} 小时`:'—'}}</dd></div><div><dt>插座配置</dt><dd>{{selected?(selected.hasPower?'有插座':'无插座'):'待选择'}}</dd></div></dl><p class="form-help">单笔最多 {{maxSingleHours}} 小时，同一时段只能预约一个位置。结束时间以当前可选时段为准。</p><button class="btn primary full" :disabled="!selected||locked||loading||!!session.identity?.mustChangePassword" @click="confirm">确认预约<UiIcon name="arrow"/></button><p class="summary-note">开始前 15 分钟可签到<br/>开始后 15 分钟未签到将记违约</p></aside></div>
    <section v-if="confirming" class="booking-confirm-overlay" role="dialog" aria-label="确认预约"><div class="booking-confirm-box"><h3>确认预约</h3><p>{{detail?roomDisplayName(detail):''}} · {{selected?.seatCode}}</p><p>{{filters.date}} {{hourLabel(filters.start!)}}—{{hourLabel(filters.end!)}}</p><p v-if="error" class="form-error">{{error}}</p><div class="button-row"><button class="btn primary" :disabled="busy" @click="submit">{{busy?'正在提交…':uncertain?'核对本次提交':'确认预约'}}</button><button v-if="!uncertain" class="btn ghost" :disabled="busy" @click="confirming=false;pending=null">取消</button></div></div></section><div v-if="route.params.id" class="quiet-note"><UiIcon name="book"/>留一席给专注，也留一份安静给身边的人。</div>
  </main>
</template>
