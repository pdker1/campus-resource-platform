<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import BrandHeader from '@/components/BrandHeader.vue'
import { dictionaries, studentRooms, studentRoom } from '@/api/resource'
import { calendar, timeOptions, availability, seatMap, createReservation } from '@/api/reservation'
import { feedback, isUncertain } from '@/utils/auth-feedback'
import { hourLabel } from '@/utils/resource'
import { hourInstant } from '@/utils/reservation'
import { useVisiblePolling } from '@/composables/useVisiblePolling'
import { useSessionStore } from '@/stores/session'
import type { Dictionaries, Room } from '@/types/resource'
import type { RoomAvailability, SeatMap, SeatAvailability, CreateReservation } from '@/types/reservation'

const route=useRoute(),session=useSessionStore()
const dict=ref<Dictionaries>({campuses:[],buildings:[],floors:[],departments:[]}),ready=ref(false)
const dates=ref<string[]>([]),candidates=ref<Room[]>([]),detail=ref<Room|null>(null),results=ref<RoomAvailability[]>([]),map=ref<SeatMap|null>(null)
const loading=ref(false),error=ref(''),message=ref(''),searched=ref(false),selected=ref<SeatAvailability|null>(null)
const startHours=ref<number[]>([]),endHours=ref<number[]>([])
const filters=reactive({campusId:'',buildingId:'',floorId:'',roomId:'',date:'',start:null as number|null,end:null as number|null,power:''})
const pending=ref<{key:string;input:CreateReservation}|null>(null),busy=ref(false),uncertain=ref(false),confirming=ref(false)
const locked=computed(()=>busy.value || uncertain.value || confirming.value)
const buildings=computed(()=>dict.value.buildings.filter(b=>!filters.campusId||b.campusId===filters.campusId))
const floors=computed(()=>dict.value.floors.filter(f=>!filters.buildingId||f.buildingId===filters.buildingId).filter(f=>!filters.campusId||buildings.value.some(b=>b.id===f.buildingId)))
const power=computed(()=>filters.power===''?undefined:filters.power==='true')
const rows=computed(()=>{
  const groups=new Map<number,SeatAvailability[]>()
  for(const seat of map.value?.seats || []) {const group=groups.get(seat.rowNo)||[];group.push(seat);groups.set(seat.rowNo,group)}
  return [...groups.entries()].sort((a,b)=>a[0]-b[0])
})
let generation=0,carriedSeatApplied=false
function locationParams() {return {campusId:filters.campusId||undefined,buildingId:filters.buildingId||undefined,buildingFloorId:filters.floorId||undefined,studyRoomId:filters.roomId||undefined}}
function interval() {return filters.start!==null && filters.end!==null && filters.date?{usageDate:filters.date,startAt:hourInstant(filters.date,filters.start),endAt:hourInstant(filters.date,filters.end),hasPower:power.value}:null}
function clearResult() {selected.value=null;map.value=null;results.value=[];searched.value=false;message.value='';confirming.value=false}
async function options(current:number) {
  const scope=detail.value?[detail.value]:candidates.value.filter(r=>!filters.roomId||r.id===filters.roomId)
  if(!filters.date||!scope.length) {startHours.value=[];endHours.value=[];filters.start=null;filters.end=null;return}
  const args={usageDate:filters.date,hasPower:power.value,seatId:selected.value?.id}
  let values=await Promise.all(scope.map(r=>timeOptions(r.id,args)))
  if(current!==generation)return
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
    dates.value=cal.availableDates
    if(!dates.value.includes(filters.date)) {filters.date=dates.value[0]||'';clearResult()}
    const roomId=route.params.id?String(route.params.id):null
    if(roomId) {const result=await studentRoom(roomId);if(current!==generation)return;detail.value=result}
    else {const result=await studentRooms({...locationParams(),studyRoomId:undefined});if(current!==generation)return;detail.value=null;candidates.value=result}
    if(current!==generation)return
    const priorStart=filters.start,priorEnd=filters.end
    await options(current)
    if(current!==generation)return
    if(selected.value && (priorStart!==filters.start || priorEnd!==filters.end)) {selected.value=null;await options(current);if(current!==generation)return}
    if(searched.value || detail.value) {await reloadResults(current);if(current===generation)searched.value=true}
  } catch(failure) {if(current===generation){error.value=feedback(failure);map.value=null;results.value=[];selected.value=null}}
  finally {if(current===generation)loading.value=false}
}
async function changed(level?:'campus'|'building'|'floor') {
  if(locked.value)return
  if(level==='campus'){filters.buildingId='';filters.floorId=''}
  if(level==='building')filters.floorId=''
  if(level)filters.roomId=''
  clearResult();await load()
}
async function search() {
  if(locked.value)return
  searched.value=true;selected.value=null
  const current=++generation;loading.value=true;error.value=''
  try {await reloadResults(current)} catch(failure){if(current===generation){error.value=feedback(failure);map.value=null;results.value=[]}}
  finally {if(current===generation)loading.value=false}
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
    message.value=`预约成功：${result.roomName} · ${result.seatCode}。请在签到窗口内完成签到。`
    busy.value=false;await load(true)
  } catch(failure) {uncertain.value=isUncertain(failure);error.value=feedback(failure)+(uncertain.value?'；请使用「核对本次提交」重试，保留原座位和时段。':'');if(!uncertain.value){confirming.value=false;pending.value=null}}
  finally {busy.value=false}
}
watch(()=>route.params.id,()=>{generation++;carriedSeatApplied=false;clearResult();detail.value=null;filters.start=null;filters.end=null;filters.roomId='';filters.date=typeof route.query.date==='string'?route.query.date:'';if(typeof route.query.start==='string')filters.start=Number(route.query.start);if(typeof route.query.end==='string')filters.end=Number(route.query.end);void load()},{immediate:true})
useVisiblePolling(()=>load(true))
</script>

<template>
  <BrandHeader />
  <main class="page-container auth-page">
    <nav class="resource-tabs"><RouterLink to="/student/rooms" class="active">探索自习空间</RouterLink><RouterLink to="/student/reservations">我的预约</RouterLink><RouterLink to="/student">我的账号</RouterLink></nav>
    <p class="eyebrow">FIND YOUR STUDY SPACE</p><h1>{{ detail?.name || '探索自习空间' }}</h1>
    <p v-if="detail" class="muted">{{ detail.locationDescription }} · {{ detail.floorLabel || detail.departmentName }} · 每日 {{ hourLabel(detail.openHour) }}—{{ hourLabel(detail.closeHour) }}</p>
    <p v-if="session.identity?.mustChangePassword" class="notice">请先<RouterLink to="/account/password">修改初始或重置密码</RouterLink>，再新增预约。已有预约仍可查询和履行。</p>
    <section class="account-panel">
      <form class="resource-filters" @submit.prevent="search">
        <label>预约日期<select v-model="filters.date" :disabled="loading||locked" @change="changed()"><option v-for="date in dates" :key="date" :value="date">{{ date }}</option></select></label>
        <label>开始时间<select v-model="filters.start" :disabled="loading||locked" @change="changed()"><option v-if="!startHours.length" :value="null">暂无可约时间</option><option v-for="hour in startHours" :key="hour" :value="hour">{{ hourLabel(hour) }}</option></select></label>
        <label>结束时间<select v-model="filters.end" :disabled="loading||locked" @change="changed()"><option v-if="!endHours.length" :value="null">暂无可约时间</option><option v-for="hour in endHours" :key="hour" :value="hour">{{ hourLabel(hour) }}</option></select></label>
        <template v-if="!route.params.id">
          <label>校区<select v-model="filters.campusId" :disabled="loading||locked" @change="changed('campus')"><option value="">全部校区 · 含本院系空间</option><option v-for="item in dict.campuses" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
          <label>楼宇<select v-model="filters.buildingId" :disabled="loading||locked" @change="changed('building')"><option value="">全部楼宇</option><option v-for="item in buildings" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
          <label>楼层<select v-model="filters.floorId" :disabled="loading||locked" @change="changed('floor')"><option value="">全部楼层</option><option v-for="item in floors" :key="item.id" :value="item.id">{{ dict.buildings.find(b=>b.id===item.buildingId)?.name }} · {{ item.floorLabel }}</option></select></label>
          <label>自习室名称<select v-model="filters.roomId" :disabled="loading||locked" @change="changed()"><option value="">全部自习室</option><option v-for="room in candidates" :key="room.id" :value="room.id">{{ room.name }}</option></select></label>
        </template>
        <label>插座<select v-model="filters.power" :disabled="loading||locked" @change="changed()"><option value="">不限插座</option><option value="true">有插座</option><option value="false">无插座</option></select></label>
        <button class="primary-button" :disabled="loading||locked||!interval()">{{ detail?'查找座位':'查找空间' }}</button>
      </form>
      <p class="muted">使用北京时间，按整点预约；预约时长不限，同一时段仅可预约一个位置。</p>
    </section>
    <p v-if="loading" role="status" class="muted">正在查询…</p><p v-if="error" role="alert" class="form-error">{{ error }}</p><p v-if="message" role="status" class="form-success">{{ message }} <RouterLink to="/student/reservations">查看我的预约 →</RouterLink></p>
    <section v-if="confirming" class="notice" role="dialog" aria-label="确认预约">
      <p>确认预约 {{ detail?.name }} · {{ selected?.seatCode }}，{{ filters.date }} {{ hourLabel(filters.start!) }}—{{ hourLabel(filters.end!) }}？</p>
      <button class="primary-button" :disabled="busy" @click="submit">{{ busy?'正在提交…':uncertain?'核对本次提交':'确认预约' }}</button>
      <button v-if="!uncertain" class="text-button" :disabled="busy" @click="confirming=false;pending=null">取消</button>
    </section>
    <section v-if="map" class="account-panel seat-section">
      <div class="account-heading"><h2>{{ map.room.name }} <small>{{ map.room.floorLabel }}</small></h2><span class="resource-status">{{ map.seats.filter(s=>s.availability==='FREE').length }} 个可约座位</span></div>
      <p class="muted">空闲 / 已占用 / 不可预约 · ⚡有插座</p>
      <div class="seat-map-scroll">
        <div v-for="[row,seats] in rows" :key="row" class="booking-seat-row"><span class="seat-row-label">第 {{ row }} 行</span>
          <template v-for="(seat,index) in seats" :key="seat.id">
            <span v-if="seat.columnNo>(index===0?1:seats[index-1]!.columnNo+1)" class="seat-gap">空置列 {{ index===0?1:seats[index-1]!.columnNo+1 }}—{{ seat.columnNo-1 }}</span>
            <button class="booking-seat" :class="[seat.availability.toLowerCase(),{selected:selected?.id===seat.id}]" :disabled="seat.availability!=='FREE'||locked||loading" :aria-pressed="selected?.id===seat.id" @click="choose(seat)"><strong>{{ seat.seatCode }}</strong><span>{{ seat.hasPower?'⚡ 有插座':'无插座' }}</span><small>第 {{ seat.columnNo }} 列 · {{ seat.availability==='FREE'?'可约':seat.availability==='OCCUPIED'?'已占用':'不可预约' }}</small></button>
          </template>
        </div>
      </div>
      <p v-if="!map.seats.length" class="empty-state">此空间暂无登记座位</p>
      <div class="booking-selection"><span>{{ selected?'已选 '+selected.seatCode:'请选择一个可约座位' }}</span><button class="primary-button" :disabled="!selected||locked||loading||!!session.identity?.mustChangePassword" @click="confirm">预约此座位</button></div>
    </section>
    <template v-if="!route.params.id">
      <p v-if="!searched&&!loading" class="muted">选择日期和时段后查找空间。</p>
      <p v-if="searched&&!loading&&!results.length&&!error" class="empty-state">当前条件下暂无空间，请调整条件。</p>
      <section class="space-cards"><article v-for="item in results" :key="item.room.id" class="space-card"><p class="eyebrow">{{ item.room.roomType==='PUBLIC'?'PUBLIC STUDY SPACE':'DEPARTMENT SPACE' }}</p><h2>{{ item.room.name }}</h2><p>{{ item.room.locationDescription }}</p><p class="muted">{{ item.room.floorLabel || item.room.departmentName }} · 每日 {{ hourLabel(item.room.openHour) }}—{{ hourLabel(item.room.closeHour) }}</p><div class="account-heading"><span class="resource-status">{{ item.freeSeatCount }} / {{ item.seatCount }} 可约</span><RouterLink :to="{path:`/student/rooms/${item.room.id}`,query:{date:filters.date,start:filters.start,end:filters.end}}" class="text-button">查看座位 →</RouterLink></div></article></section>
    </template>
  </main>
</template>
