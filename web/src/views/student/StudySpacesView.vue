<script setup lang="ts">
import { computed, onScopeDispose, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElButton, ElDialog } from 'element-plus'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/dialog/style/css'
import UiIcon from '@/components/UiIcon.vue'
import LibraryArtwork from '@/components/LibraryArtwork.vue'
import SeatMapCanvas from '@/components/SeatMapCanvas.vue'
import RepairCreateDialog from '@/components/RepairCreateDialog.vue'
import {roomTheme,roomLocation,roomDisplayName} from '@/utils/presentation'
import {reservations} from '@/api/reservation'
import {beijingTime,reservationCreationNotice} from '@/utils/reservation'
import { dictionaries, studentRooms, studentRoom } from '@/api/resource'
import { calendar, timeOptions, roomTimeOptions, availability, seatMap, createReservation } from '@/api/reservation'
import { ApiError } from '@/api/errors'
import { readTimeSelection } from '@/utils/time-options'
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
const timeOptionsReady=ref(false)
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
const nextStudy=ref<import('@/types/reservation').Reservation|null>()
const confirmTrigger=ref<HTMLButtonElement|null>(null)
const bookingSummary=ref<HTMLElement|null>(null)
let generation=0,carriedSeatApplied=false
let displayedScope: string | null = null
async function loadNextStudy(current:number){
  const first=await reservations({scope:'UPCOMING',pageNo:1,pageSize:1})
  if(current!==generation)return
  const page=first.total>1?await reservations({scope:'UPCOMING',pageNo:first.total,pageSize:1}):first
  if(current===generation)nextStudy.value=page.total===0?null:page.items[0]
}
function dateLabel(date:string){return `${Number(date.slice(5,7))}月${Number(date.slice(8,10))}日`}
function resetFilters(){Object.assign(filters,{campusId:'',buildingId:'',floorId:'',roomId:'',power:''});void changed()}
function chooseId(id:string){const value=map.value?.seats.find(s=>s.id===id);if(value)void choose(value)}
function endTime(value:string){return hourLabel((new Date(value).getUTCHours()+8)%24||24)}
function locationParams() {return {...locationQuery(filters),studyRoomId:filters.roomId||undefined}}
function interval() {
  const {date,start,end}=filters
  if(start===null || end===null || !dates.value.includes(date) || !startHours.value.includes(start) || !endHours.value.includes(end))return null
  return {usageDate:date,startAt:hourInstant(date,start),endAt:hourInstant(date,end),hasPower:power.value}
}
function clearResult() {selected.value=null;map.value=null;results.value=[];searched.value=false;message.value='';confirming.value=false}
function scopeKey() {
  return JSON.stringify([session.identity?.accountId,session.identity?.departmentId,session.identity?.qualificationStatus,route.params.id,
    filters.date,locationParams(),filters.power,filters.start,filters.end,selected.value?.id,
    (detail.value?[detail.value]:candidates.value).map(room=>[room.id,room.resourceStatus,room.maintenanceBlocked])])
}
async function options(current:number) {
  if(!filters.date||(!detail.value&&!candidates.value.length)) {startHours.value=[];endHours.value=[];filters.start=null;filters.end=null;timeOptionsReady.value=true;return}
  const args={usageDate:filters.date,hasPower:power.value},room=detail.value,seatId=selected.value?.id,scope=locationParams()
  const selection=await readTimeSelection(startHour=>room
    ?timeOptions(room.id,{...args,seatId,startHour})
    :roomTimeOptions({...args,...scope,startHour}),filters.start,filters.end)
  if(current!==generation)return
  maxSingleHours.value=selection.maxSingleHours
  startHours.value=selection.startHours;endHours.value=selection.endHours
  filters.start=selection.start;filters.end=selection.end
  timeOptionsReady.value=true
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
  if(!silent){loading.value=true;timeOptionsReady.value=false}
  error.value=''
  try {
    if(!ready.value) {const result=await dictionaries();if(current!==generation)return;dict.value=result;ready.value=true}
    const cal=await calendar();if(current!==generation)return
    dates.value=cal.availableDates;maxSingleHours.value=cal.maxSingleHours
    if(!dates.value.includes(filters.date)) {filters.date=dates.value[0]||'';clearResult()}
    const roomId=route.params.id?String(route.params.id):null
    if(roomId) {const result=await studentRoom(roomId);if(current!==generation)return;detail.value=result}
    else {const result=await studentRooms({});if(current!==generation)return;detail.value=null;catalogue.value=result;normalizeStudentLocation(dict.value,result,filters)}
    if(current!==generation)return
    if(silent && !roomId && displayedScope!==scopeKey()){clearResult();startHours.value=[];endHours.value=[];timeOptionsReady.value=false}
    const priorStart=filters.start,priorEnd=filters.end
    await options(current)
    if(current!==generation)return
    if(selected.value && (priorStart!==filters.start || priorEnd!==filters.end)) {selected.value=null;await options(current);if(current!==generation)return}
    if(interval()) {await reloadResults(current);if(current===generation)searched.value=true}
    else if(current===generation) {map.value=null;results.value=[];selected.value=null;searched.value=false}
    if(current!==generation)return
    displayedScope=scopeKey()
    if(!detail.value)await loadNextStudy(current)
  } catch(failure) {
    if(current!==generation)return
    const transient=failure instanceof ApiError && (failure.status===null || failure.status>=500)
    if(!transient || !nextStudy.value)nextStudy.value=undefined
    if(silent && transient && displayedScope===scopeKey()) {
      error.value='刷新失败，暂时显示上次查询结果。'+feedback(failure)
    } else {
      clearResult();displayedScope=null;startHours.value=[];endHours.value=[];filters.start=null;filters.end=null
      timeOptionsReady.value=false
      if(!transient){detail.value=null;catalogue.value=[]}
      error.value=feedback(failure)
    }
  }
  finally {if(current===generation)loading.value=false}
}
async function changed(level?:LocationLevel) {
  if(locked.value)return
  if(level)clearLocationDescendants(filters,level)
  clearResult();startHours.value=[];endHours.value=[];await load()
}
async function search() {
  if(locked.value||loading.value)return
  clearResult();await load()
}
async function choose(seat:SeatAvailability) {
  if(seat.availability!=='FREE'||locked.value||loading.value)return
  selected.value=seat;error.value='';loading.value=true;const current=++generation
  const previousStart=filters.start,previousEnd=filters.end
  try {
    await options(current)
    if(current!==generation)return
    if(previousStart!==filters.start || previousEnd!==filters.end)await reloadResults(current)
    if(current===generation){if(!interval())selected.value=null;displayedScope=scopeKey()}
  } catch(failure) {
    if(current===generation){error.value=feedback(failure);selected.value=null;map.value=null;displayedScope=null}
  } finally {if(current===generation)loading.value=false}
}
function confirm() {
  const params=interval();if(!selected.value||!params||loading.value||locked.value)return
  // An earlier background refresh must not change a booking awaiting confirmation or replay.
  generation++
  pending.value={key:crypto.randomUUID(),input:{seatId:selected.value.id,usageDate:params.usageDate,startAt:params.startAt,endAt:params.endAt}}
  confirming.value=true;error.value=''
}
function cancelConfirmation() {
  if(busy.value || uncertain.value)return
  confirming.value=false
  pending.value=null
}
function restoreBookingFocus() {
  if(confirmTrigger.value && !confirmTrigger.value.disabled)confirmTrigger.value.focus()
  else bookingSummary.value?.focus()
}
async function submit() {
  if(!pending.value||busy.value)return
  const submitting=pending.value
  busy.value=true;error.value=''
  try {
    const result=await createReservation(submitting.key,submitting.input)
    if(pending.value!==submitting)return
    uncertain.value=false;pending.value=null;confirming.value=false;selected.value=null;busy.value=false
    message.value=''
    const notice=reservationCreationNotice(result)
    showReservationNotice(notice.title,notice.message,notice.type)
    await load(true)
  } catch(failure) {
    if(pending.value!==submitting)return
    busy.value=false;uncertain.value=isUncertain(failure);error.value=feedback(failure)+(uncertain.value?'；请使用「核对本次提交」重试，保留原座位和时段。':'')
    if(!uncertain.value){confirming.value=false;pending.value=null}
  }
}
watch([()=>route.params.id,()=>session.token,()=>session.identity?.accountId,()=>session.identity?.departmentId,()=>session.identity?.qualificationStatus],()=>{
  generation++;carriedSeatApplied=false;displayedScope=null;clearResult();detail.value=null;catalogue.value=[];nextStudy.value=undefined;timeOptionsReady.value=false
  pending.value=null;uncertain.value=false;busy.value=false;error.value=''
  startHours.value=[];endHours.value=[];filters.start=null;filters.end=null;filters.roomId='';loading.value=false
  filters.date=typeof route.query.date==='string'?route.query.date:''
  if(typeof route.query.start==='string')filters.start=Number(route.query.start)
  if(typeof route.query.end==='string')filters.end=Number(route.query.end)
  if(session.isAuthenticated)void load()
},{immediate:true,flush:'sync'})
onScopeDispose(()=>{generation++;pending.value=null})
useVisiblePolling(async()=>{if(!loading.value)await load(true)})
</script>

<template>
  <main class="study-spaces" :class="route.params.id ? 'page-container room-detail-page' : 'explore-editorial'">
    <header v-if="!route.params.id" class="study-banner">
      <div class="study-banner-copy">
        <h1>探索自习空间</h1>
        <p><UiIcon name="clock"/>每日 08:00 开放第三天预约</p>
      </div>
      <div class="study-banner-art" aria-hidden="true"><LibraryArtwork/></div>
    </header>
    <template v-else>
      <nav class="breadcrumb" aria-label="当前位置">
        <RouterLink to="/student/rooms">探索自习空间</RouterLink><UiIcon name="chevron"/><span>空间详情</span>
      </nav>
      <div v-if="detail" class="detail-heading">
        <div><h1>{{ roomDisplayName(detail) }}</h1><p>{{ roomLocation(detail) }}</p></div>
        <div class="button-row">
          <RepairCreateDialog :room-id="detail.id" :room-name="roomDisplayName(detail)"/>
          <RouterLink to="/student/repairs" class="btn ghost">我的报修</RouterLink>
        </div>
      </div>
    </template>

    <section aria-label="预约条件">
      <form class="filter-panel study-filter" @submit.prevent="search">
        <div class="study-filter-head">
          <h2><UiIcon name="calendar"/>预约日期</h2>
          <div class="date-tabs" role="group" aria-label="预约日期">
            <button v-for="(date,index) in dates" :key="date" type="button" :class="{selected:filters.date===date}"
              :aria-pressed="filters.date===date" :disabled="loading||locked" @click="filters.date=date;changed()">
              <span>{{ ['今天','明天','后天'][index] }}</span><strong>{{ dateLabel(date) }}</strong>
            </button>
          </div>
        </div>
        <div v-if="!route.params.id" class="location-filters" role="group" aria-label="空间位置筛选">
          <label><span>校区</span>
            <select v-model="filters.campusId" :disabled="loading||locked||!campuses.length" @change="changed('campus')">
              <option value="">全部校区</option><option v-for="item in campuses" :key="item.id" :value="item.id">{{ item.name }}</option>
            </select>
          </label>
          <label><span>楼宇</span>
            <select v-model="filters.buildingId" aria-label="楼宇" :disabled="loading||locked||!buildings.length" @change="changed('building')">
              <option value="">{{ buildings.length?'全部楼宇':'暂无匹配楼宇' }}</option><option v-for="item in buildings" :key="item.id" :value="item.id">{{ buildingOptionLabel(dict,item,filters.campusId) }}</option>
            </select>
          </label>
          <label><span>楼层</span>
            <select v-model="filters.floorId" aria-label="楼层" :disabled="loading||locked||!floors.length" @change="changed('floor')">
              <option value="">{{ floors.length?'全部楼层':'暂无匹配楼层' }}</option><option v-for="item in floors" :key="item.id" :value="item.id">{{ floorOptionLabel(dict,item,filters) }}</option>
            </select>
          </label>
          <label><span>自习室</span>
            <select v-model="filters.roomId" aria-label="自习室名称" :disabled="loading||locked||!candidates.length" @change="changed()">
              <option value="">{{ candidates.length?'全部自习室':'暂无匹配空间' }}</option><option v-for="room in candidates" :key="room.id" :value="room.id">{{ roomDisplayName(room) }}</option>
            </select>
          </label>
        </div>
        <div class="study-time-fields">
          <label><span>开始时间</span>
            <select v-model="filters.start" :disabled="loading||locked" @change="changed()">
              <option v-if="!startHours.length" :value="null">{{ timeOptionsReady?'无可预约时段':'时段待查询' }}</option><option v-for="hour in startHours" :key="hour" :value="hour">{{ hourLabel(hour) }}</option>
            </select>
          </label>
          <label><span>结束时间</span>
            <select v-model="filters.end" :disabled="loading||locked" @change="changed()">
              <option v-if="!endHours.length" :value="null">{{ timeOptionsReady?'无可预约时段':'时段待查询' }}</option><option v-for="hour in endHours" :key="hour" :value="hour">{{ hourLabel(hour) }}</option>
            </select>
          </label>
          <label><span>插座</span>
            <select v-model="filters.power" aria-label="插座筛选" :disabled="loading||locked" @change="changed()">
              <option value="">全部插座条件</option><option value="true">有插座</option><option value="false">无插座</option>
            </select>
          </label>
          <button class="btn primary search-submit" :disabled="loading||locked||!interval()"><UiIcon name="search"/>查找座位</button>
        </div>
        <div class="study-filter-foot">
          <p class="time-range-note" role="status">
            <template v-if="endHours.length">最晚可选至 {{ hourLabel(endHours[endHours.length-1]!) }}，单笔最多 {{ maxSingleHours }} 小时。</template>
            <template v-else-if="timeOptionsReady">当前条件下无可预约时段，请调整日期或空间。</template>
            <template v-else>时段待查询。</template>
          </p>
          <button v-if="!route.params.id" type="button" class="text-btn" :disabled="loading||locked" @click="resetFilters">重置条件</button>
        </div>
      </form>
    </section>
    <p v-if="session.identity?.mustChangePassword" class="notice">请先<RouterLink to="/account/password">修改初始或重置密码</RouterLink>，再新增预约。已有预约仍可查询和履行。</p>
    <p v-if="loading" role="status" class="muted loading-line">正在查询…</p>
    <p v-if="error" role="alert" class="form-error">{{ error }}</p>
    <p v-if="message" role="status" class="form-success">{{ message }} <RouterLink to="/student/reservations">查看我的预约</RouterLink></p>

    <template v-if="!route.params.id">
      <div class="upcoming study-upcoming" :class="{'no-booking':!nextStudy}">
        <div class="upcoming-icon"><UiIcon name="calendar"/></div>
        <div v-if="nextStudy"><small>下一场自习</small><strong>{{ nextStudy.roomName }} <span>{{ nextStudy.seatCode }} 座</span></strong>
          <span>{{ beijingTime(nextStudy.startAt) }}—{{ endTime(nextStudy.endAt) }} · {{ nextStudy.signedAt?'已签到':'开始前 15 分钟可签到' }}</span>
        </div>
        <div v-else><strong>{{ nextStudy===null?'暂无待履行预约':'下一场自习' }}</strong></div>
        <RouterLink to="/student/reservations" class="text-link">查看预约<UiIcon name="arrow"/></RouterLink>
      </div>

      <section class="spaces-section" aria-labelledby="room-results-title">
        <div class="section-heading study-results-head">
          <div><h2 id="room-results-title">匹配空间</h2><span>{{ results.length }} 间</span></div>
          <span v-if="filters.date">{{ filters.date }}<template v-if="filters.start!==null && filters.end!==null">　{{ hourLabel(filters.start) }}—{{ hourLabel(filters.end) }}</template></span>
        </div>
        <div class="room-grid">
          <article v-for="item in results" :key="item.room.id" class="room-card space-record" :class="roomTheme(item.room)">
            <div class="record-band">
              <span><UiIcon :name="item.room.roomType==='PUBLIC'?'book':'people'"/>{{ item.room.roomType==='PUBLIC'?'公共自习室':'本院系专属（含实验室）' }}</span>
              <span class="record-status" :class="{enabled:effectiveRoomStatus(item.room)==='ENABLED'}">{{ roomAvailabilityLabel(item.room) }}</span>
            </div>
            <div class="room-card-body">
              <h3>{{ roomDisplayName(item.room) }}</h3>
              <p v-if="item.room.campusName||item.room.buildingName" class="record-location"><UiIcon name="pin"/>{{ [item.room.campusName,item.room.buildingName].filter(Boolean).join(' · ') }}</p>
              <p v-if="item.room.locationDescription" class="record-description">{{ item.room.locationDescription }}</p>
              <p class="record-hours"><UiIcon name="clock"/>开放时间 {{ hourLabel(item.room.openHour) }}—{{ hourLabel(item.room.closeHour) }}</p>
              <div class="room-card-bottom">
                <div class="record-count"><span>可预约座位</span><div><strong>{{ item.freeSeatCount }}</strong><small> / {{ item.seatCount }} 席</small></div></div>
                <RouterLink class="btn soft" :to="{path:`/student/rooms/${item.room.id}`,query:{date:filters.date,start:filters.start,end:filters.end}}">选择座位<UiIcon name="arrow"/></RouterLink>
              </div>
            </div>
          </article>
        </div>
        <div v-if="!loading&&!results.length&&!error" class="empty study-empty">
          <UiIcon name="search"/><h3>没有匹配的自习室</h3><p>仅展示你有使用资格的空间，试试其他日期或筛选条件。</p>
          <button class="btn soft" @click="resetFilters">重置筛选</button>
        </div>
      </section>
    </template>

    <div v-else-if="map" class="seat-workbench">
      <section class="seat-map-panel">
        <div class="seat-panel-heading"><h2>座位图</h2><span class="badge green">{{ map.seats.filter(s=>s.availability==='FREE').length }} 席可约</span></div>
        <SeatMapCanvas :seats="map.seats" :selected-id="selected?.id" :busy="locked||loading" @select="chooseId"/>
      </section>
      <aside ref="bookingSummary" class="booking-summary" tabindex="-1" aria-label="预约确认">
        <h2>预约确认</h2>
        <div class="selected-seat-display"><UiIcon name="seat"/><strong>{{ selected?.seatCode||'待选座' }}</strong><span>{{ selected?'已选择座位':'请在座位图中选座' }}</span><button v-if="selected" class="text-btn" :disabled="locked" @click="selected=null;load()">重新选座</button></div>
        <dl>
          <div><dt>预约日期</dt><dd>{{ filters.date }}</dd></div>
          <div><dt>自习时段</dt><dd>{{ filters.start!==null?hourLabel(filters.start):'—' }}—{{ filters.end!==null?hourLabel(filters.end):'—' }}</dd></div>
          <div><dt>本次时长</dt><dd>{{ filters.start!==null&&filters.end!==null?`${filters.end-filters.start} 小时`:'—' }}</dd></div>
          <div><dt>插座配置</dt><dd>{{ selected?(selected.hasPower?'有插座':'无插座'):'待选择' }}</dd></div>
        </dl>
        <p class="form-help">单笔最多 {{ maxSingleHours }} 小时，同一时段只能预约一个位置。</p>
        <button ref="confirmTrigger" class="btn primary full" :disabled="!selected||locked||loading||!!session.identity?.mustChangePassword" @click="confirm">确认预约<UiIcon name="arrow"/></button>
        <p class="summary-note">开始前 15 分钟可签到<br/>开始后 15 分钟未签到将记违约</p>
      </aside>
    </div>
    <ElDialog :model-value="confirming" title="确认预约" width="min(470px,94vw)" modal-class="booking-confirm-overlay"
      append-to-body align-center destroy-on-close :show-close="false" :close-on-click-modal="false"
      :close-on-press-escape="!busy&&!uncertain" :before-close="cancelConfirmation" @closed="restoreBookingFocus">
      <div v-if="pending" class="booking-confirm-box">
        <p>{{ detail?roomDisplayName(detail):'' }} · {{ selected?.seatCode }}</p>
        <p>{{ filters.date }}　{{ hourLabel(filters.start!) }}—{{ hourLabel(filters.end!) }}</p>
        <p v-if="error" role="alert" class="form-error">{{ error }}</p>
      </div>
      <template #footer>
        <ElButton v-if="!uncertain" class="btn ghost" :disabled="busy" @click="cancelConfirmation">取消</ElButton>
        <ElButton type="primary" class="btn primary" :disabled="busy" @click="submit">{{ busy?'正在提交…':uncertain?'核对本次提交':'确认预约' }}</ElButton>
      </template>
    </ElDialog>
  </main>
</template>

<style scoped>
.study-spaces {
  --study-ink: var(--app-nav, #112d4a);
  --study-blue: var(--app-brand, #184e7e);
  --study-muted: var(--app-muted, #4d6278);
  --study-line: var(--app-border, #d7e1ec);
  --study-serif: var(--app-serif, "Songti SC", serif);
  --study-ease: var(--app-ease, cubic-bezier(0.22, 1, 0.36, 1));
  color: var(--app-text, #1e2f42);
}
.study-spaces.explore-editorial, .study-spaces.room-detail-page {
  width: min(1200px, calc(100% - clamp(32px, 7vw, 96px)));
  max-width: none;
  margin: 0 auto;
  padding: 26px 0 clamp(52px, 7vw, 96px);
}
.study-banner {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(170px, 36%);
  align-items: center;
  position: relative;
  overflow: hidden;
  min-height: 156px;
  background:
    radial-gradient(circle at 14% 25%, rgba(255, 255, 255, 0.7), transparent 54%),
    linear-gradient(135deg, #e3eef8 0%, #eff5fa 58%, #ddeaf5 100%);
  border: 1px solid var(--study-line);
  border-bottom: 0;
  border-radius: 16px 16px 0 0;
}
.study-banner-copy { padding: 28px clamp(24px, 4vw, 48px); }
.study-banner h1, .detail-heading h1 {
  color: var(--study-ink);
  font: 600 clamp(32px, 3.4vw, 48px)/1.24 var(--study-serif);
  letter-spacing: .03em;
  margin: 0;
}
.study-banner p, .detail-heading p, .record-location, .record-hours {
  display: flex;
  align-items: center;
  gap: 7px;
  color: var(--study-muted);
}
.study-banner p { font-size: 14px; font-weight: 500; margin: 12px 0 0; }
.study-banner-art { position: relative; height: 152px; align-self: end; color: #396d93; opacity: .9; overflow: hidden; }
.study-banner-art :deep(.library-art) { width: 100%; height: 100%; display: block; }
.study-spaces .study-filter {
  margin: 0;
  background: #ffffff;
  border: 1px solid var(--study-line);
  border-radius: 0 0 16px 16px;
  padding: 22px clamp(18px, 2.8vw, 34px) 16px;
  box-shadow: var(--app-shadow-sm);
}
.study-filter-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px 22px;
  margin-bottom: 18px;
  padding-bottom: 16px;
  border-bottom: 1px solid #edf2f7;
}
.study-filter-head h2 { display: flex; align-items: center; gap: 8px; font-size: 16px; font-weight: 600; color: var(--study-ink); margin: 0; }
.study-spaces .date-tabs {
  margin: 0;
  gap: 4px;
  padding: 4px;
  background: #edf2f7;
  border: 1px solid #dfe8f0;
  border-radius: 10px;
}
.study-spaces .date-tabs button {
  min-height: 40px;
  gap: 7px;
  padding: 6px 15px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--study-muted);
  font-variant-numeric: tabular-nums;
  transition: background-color .18s var(--study-ease), color .18s var(--study-ease), box-shadow .18s var(--study-ease);
}
.study-spaces .date-tabs button:hover:not(:disabled):not(.selected) {
  background: rgba(255, 255, 255, 0.65);
  color: var(--study-ink);
}
.study-spaces .date-tabs button.selected {
  background: var(--study-ink);
  color: #fff;
  box-shadow: 0 2px 8px rgba(17, 45, 74, 0.16);
}
.study-spaces .date-tabs button strong { font-size: 14px; font-weight: 600; line-height: 1.4; }
.study-filter .location-filters, .study-time-fields {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr)) minmax(0, 1.25fr);
  gap: 12px 18px;
}
.study-filter .location-filters { margin: 0 0 14px; }
.study-filter .location-filters label, .study-time-fields label { display: grid; min-width: 0; align-content: end; gap: 6px; }
.study-filter label > span { color: #3f556b; font-size: 14px; font-weight: 500; }
.study-filter label select {
  width: 100%;
  min-width: 0;
  height: 44px;
  min-height: 44px;
  border: 1px solid var(--app-border-strong, #b6c8dc);
  border-radius: 8px;
  background-color: #fbfcfe;
  padding: 0 28px 0 12px;
  font-size: 15px;
  text-overflow: ellipsis;
  transition: border-color .18s var(--study-ease), background-color .18s var(--study-ease), box-shadow .18s var(--study-ease);
}
.study-filter label select:hover:not(:disabled):not(:focus) { border-color: #93acc6; background-color: #fff; }
.study-filter label select:focus {
  border-color: var(--study-blue);
  background-color: #fff;
  box-shadow: 0 0 0 3px rgba(24, 78, 126, 0.13);
}
.study-filter .search-submit {
  min-height: 44px;
  align-self: end;
  height: 44px;
  width: 100%;
  border-radius: 8px;
  background: linear-gradient(180deg, #1d588d 0%, var(--study-blue) 100%);
  box-shadow: 0 4px 12px rgba(24, 78, 126, 0.18);
}
.study-filter .search-submit:hover:not(:disabled) {
  background: linear-gradient(180deg, var(--study-blue) 0%, var(--study-ink) 100%);
}
.study-filter .search-submit:disabled { background: #e3eaf0; color: #5b6e80; box-shadow: none; opacity: 1; }
.study-filter-foot, .study-results-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.study-filter-foot { margin-top: 12px; padding-top: 10px; border-top: 1px solid #f1f5f9; }
.study-filter-foot .time-range-note { margin: 0; color: var(--study-muted); font-size: 14px; font-variant-numeric: tabular-nums; }
.study-filter-foot .text-btn { min-height: 34px; padding: 4px 8px; border-radius: 6px; flex: 0 0 auto; font-size: 14px; transition: background-color .16s var(--study-ease); }
.study-filter-foot .text-btn:hover:not(:disabled) { background: var(--app-brand-soft); }
.study-spaces .study-upcoming {
  margin: 18px 0 30px;
  padding: 14px 18px;
  border: 1px solid var(--study-line);
  border-left: 3.5px solid var(--app-accent-warm, #c2955a);
  border-radius: 12px;
  background: #ffffff;
  box-shadow: var(--app-shadow-sm);
}
.study-upcoming .upcoming-icon {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: var(--app-brand-soft);
  border: 1px solid #d5e4f2;
  color: var(--study-blue);
  flex-shrink: 0;
}
.study-upcoming strong, .study-upcoming div > span, .study-upcoming small { overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.study-upcoming .text-link {
  white-space: nowrap;
  color: var(--study-blue);
  font-weight: 600;
  padding: 6px 10px;
  border-radius: 7px;
  transition: background-color .16s var(--study-ease);
}
.study-upcoming .text-link:hover { background: var(--app-brand-soft); }
.study-spaces .study-results-head { margin: 0 0 18px; flex-wrap: wrap; }
.study-results-head > div { display: flex; align-items: baseline; gap: 12px; }
.study-results-head h2, .study-spaces .seat-panel-heading h2, .study-spaces .booking-summary h2 {
  font: 600 24px/1.35 var(--study-serif);
  color: var(--study-ink);
  margin: 0;
}
.study-results-head > span, .study-results-head > div > span { color: var(--study-muted); font-size: 14px; font-variant-numeric: tabular-nums; }
.study-spaces .room-grid { gap: 20px; grid-template-columns: repeat(3,minmax(0,1fr)); }
.study-spaces .space-record {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--study-line);
  border-radius: 12px;
  background: white;
  box-shadow: var(--app-shadow-sm);
  animation: none;
  transform: none;
  transition: border-color .18s var(--study-ease), box-shadow .18s var(--study-ease), transform .18s var(--study-ease);
  --record-tint: #eaf2f8;
  --record-ink: #1f4f75;
}
.study-spaces .space-record.rust { --record-tint: #f6efe7; --record-ink: #724b2c; }
.study-spaces .space-record.green { --record-tint: #e8f2ee; --record-ink: #2d5e50; }
.study-spaces .space-record.sand { --record-tint: #f4f0e6; --record-ink: #635837; }
.study-spaces .space-record:hover, .study-spaces .space-record:focus-within {
  border-color: #9cb4cb;
  box-shadow: var(--app-shadow-md);
  transform: translateY(-2px);
}
.record-band {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 11px 18px;
  color: var(--record-ink);
  background: var(--record-tint);
  border-bottom: 1px solid rgba(17, 45, 74, 0.06);
}
.record-band > span, .study-results-head > span { display: inline-flex; align-items: center; gap: 6px; }
.record-band > span { font-size: 13px; font-weight: 500; }
.record-band .record-status { flex: 0 0 auto; color: #405669; font-weight: 600; }
.record-status::before { content: ''; height: 7px; width: 7px; border-radius: 50%; background: #697887; }
.record-status.enabled::before { background: #227053; }
.study-spaces .room-card-body { display: flex; flex: 1; flex-direction: column; min-width: 0; padding: 18px; }
.study-spaces .room-card h3 { color: var(--study-ink); font-size: 20px; font-weight: 600; line-height: 1.4; margin: 0; overflow-wrap: anywhere; }
.record-location, .record-description, .record-hours { margin: 8px 0 0; line-height: 1.6; font-size: 14px; overflow-wrap: anywhere; }
.record-description { color: var(--study-muted); }
.record-hours { margin-top: auto; padding: 14px 0; font-variant-numeric: tabular-nums; }
.study-spaces .room-card-bottom { align-items: center; padding-top: 14px; border-top: 1px solid #e7eef4; }
.record-count > span { color: var(--study-muted); font-size: 13px; display: block; margin-bottom: 2px; }
.study-spaces .record-count strong { color: var(--study-ink); font: 650 30px/1.1 var(--app-sans, sans-serif); font-variant-numeric: tabular-nums; }
.study-spaces .record-count small { color: var(--study-muted); font-size: 14px; font-variant-numeric: tabular-nums; }
.study-spaces .room-card-bottom .btn {
  border-radius: 8px;
  min-height: 40px;
  padding: 8px 15px;
  color: var(--study-blue);
  background: var(--app-brand-soft);
  border: 1px solid #d4e3f1;
}
.study-spaces .room-card-bottom .btn :deep(.icon) { transition: transform .18s var(--study-ease); }
.study-spaces .space-record:hover .room-card-bottom .btn {
  background: var(--study-blue);
  border-color: var(--study-blue);
  color: #fff;
}
.study-spaces .space-record:hover .room-card-bottom .btn :deep(.icon) { transform: translateX(2px); }
.study-empty {
  background: #ffffff;
  border: 1px dashed #b9cbd9;
  color: var(--study-muted);
  border-radius: 12px;
  padding: 40px 20px;
}
.study-spaces .detail-heading {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 16px;
  margin: 8px 0 22px;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--study-line);
}
.detail-heading h1 { font-size: clamp(28px, 3vw, 40px); overflow-wrap: anywhere; }
.detail-heading p { margin: 8px 0 0; font-size: 15px; }
.room-detail-page .study-filter { border-radius: 14px; }
.study-spaces .seat-workbench { margin-top: 24px; grid-template-columns: minmax(0, 1fr) minmax(276px, 31%); gap: 24px; }
.study-spaces .seat-panel-heading {
  background: linear-gradient(180deg, #f2f7fb 0%, #ffffff 100%);
  border-bottom: 1px solid var(--study-line);
  padding: 20px 24px;
}
.study-spaces .booking-summary {
  position: sticky;
  top: 96px;
  border-top: 3px solid var(--study-blue);
  border-radius: 12px;
  padding: 24px;
  box-shadow: var(--app-shadow-sm);
}
.study-spaces .booking-summary h2 { font-size: 22px; }
.study-spaces .selected-seat-display {
  border-radius: 10px;
  background: linear-gradient(180deg, #f4f8fc 0%, #eaf2fa 100%);
  border: 1px solid #cfe0ef;
  padding: 20px 16px;
  min-height: 138px;
}
.study-spaces .booking-summary dl > div {
  border-bottom: 1px solid #eef3f7;
  padding: 11px 0;
}
.study-spaces .booking-summary dl > div:last-child { border-bottom: 0; }
.study-spaces .booking-summary dd { font-weight: 500; color: var(--study-ink); font-variant-numeric: tabular-nums; }
.study-spaces .booking-summary .form-help { margin: 14px 0 16px; }
.study-spaces .summary-note {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid #eef3f7;
  line-height: 1.75;
}
.booking-confirm-box {
  background: #f6f9fc;
  border: 1px solid var(--study-line);
  border-radius: 10px;
  padding: 16px 18px;
  display: grid;
  gap: 8px;
}
.booking-confirm-box p:first-child { font-size: 17px; font-weight: 600; color: var(--study-ink); }
.booking-confirm-box p:nth-child(2) { color: var(--study-muted); font-variant-numeric: tabular-nums; }
.study-spaces :is(button,select,a):focus-visible { outline: 3px solid var(--app-focus, #256ba6); outline-offset: 2px; }
@media (max-width: 920px) {
  .study-spaces .room-grid { grid-template-columns: repeat(2,minmax(0,1fr)); }
  .study-spaces .seat-workbench { grid-template-columns: minmax(0,1fr); }
  .study-spaces .booking-summary { position: static; display: block; }
  .study-spaces .booking-summary .selected-seat-display { margin: 16px 0; grid-row: auto; }
}
@media (max-width: 680px) {
  .study-spaces.explore-editorial, .study-spaces.room-detail-page { width: calc(100% - 28px); padding-top: 14px; }
  .study-banner { min-height: 104px; grid-template-columns: minmax(0,1.15fr) minmax(0,1fr); }
  .study-banner-copy { padding: 15px 0 15px 16px; }
  .study-banner h1 { font-size: clamp(24px,6.1vw,34px); letter-spacing: 0; }
  .study-banner p { font-size: 12px; gap: 4px; margin-top: 7px; }
  .study-banner-art { height: 95px; }
  .study-spaces .study-filter { padding: 14px 12px 10px; }
  .study-filter-head { display: grid; gap: 7px; margin-bottom: 13px; }
  .study-filter-head h2 { font-size: 14px; }
  .study-spaces .date-tabs { display: grid; grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0,1fr); }
  .study-spaces .date-tabs button { flex-direction: column; justify-content: center; gap: 1px; padding: 4px 2px; }
  .study-filter .location-filters, .study-time-fields { grid-template-columns: repeat(2,minmax(0,1fr)); gap: 9px 12px; }
  .study-filter .location-filters { margin-bottom: 9px; }
  .study-filter-foot .time-range-note { line-height: 1.5; }
  .study-spaces .study-upcoming { padding: 9px 10px; gap: 8px; margin-bottom: 20px; }
  .study-spaces .study-upcoming > .text-link { width: auto; margin-left: auto; }
  .study-spaces .room-grid { grid-template-columns: minmax(0,1fr); gap: 12px; }
  .study-spaces .study-results-head { gap: 4px 8px; }
  .study-results-head h2 { font-size: 23px; }
  .study-results-head > span, .study-results-head > div > span { font-size: 12px; }
}
@media (max-width: 360px) {
  .study-banner { grid-template-columns: minmax(0,1.8fr) minmax(0,1fr); }
}
</style>
