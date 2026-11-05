<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import UiIcon from '@/components/UiIcon.vue'
import HourlyOccupancyChart from '@/components/HourlyOccupancyChart.vue'
import { adminRooms } from '@/api/resource'
import { statisticsSummary, hourlyOccupancy } from '@/api/statistics'
import { useVisiblePolling } from '@/composables/useVisiblePolling'
import { feedback } from '@/utils/auth-feedback'
import { roomDisplayName } from '@/utils/presentation'
import { cancellationReason } from '@/utils/reservation'
import type { Room } from '@/types/resource'
import type { StatisticsPeriod, StatisticsSummary, HourlyOccupancy } from '@/types/statistics'

const rooms=ref<Room[]>([])
const loading=ref(false),error=ref(''),roomLoading=ref(false),roomError=ref('')
const period=ref<StatisticsPeriod>('TODAY'),roomId=ref(''),summary=ref<StatisticsSummary|null>(null),hourly=ref<HourlyOccupancy|null>(null)
const periods: {key:StatisticsPeriod;label:string}[]=[{key:'TODAY',label:'今日'},{key:'WEEK',label:'本周'},{key:'MONTH',label:'本月'}]
const metrics=[{key:'reservationCount',title:'预约笔数',icon:'calendar',color:'blue',note:'包含已取消和未来待履约预约'},{key:'signedCount',title:'签到笔数',icon:'check',color:'green',note:'含自动签到及签到后取消'},{key:'validViolationCount',title:'有效违约',icon:'shield',color:'amber',note:'已撤销违约不计入'},{key:'cancelledCount',title:'取消笔数',icon:'refresh',color:'red',note:'按四类取消原因汇总'}] as const
const hasOccupancy=computed(()=>hourly.value?.items.some(item=>item.occupiedSeatHours>0))
let generation=0
async function load(silent=false) {
  const current=++generation,query={period:period.value,studyRoomId:roomId.value||undefined}
  if(!silent)loading.value=true
  error.value=''
  try {
    const [totals,hours]=await Promise.all([statisticsSummary(query),hourlyOccupancy(query)])
    if(current!==generation)return
    summary.value=totals;hourly.value=hours
  } catch(failure) {if(current===generation){summary.value=null;hourly.value=null;error.value=feedback(failure)}}
  finally {if(current===generation)loading.value=false}
}
function changePeriod(value:StatisticsPeriod){period.value=value;changeScope()}
function changeScope(){summary.value=null;hourly.value=null;void load()}
async function loadRooms() {
  roomLoading.value=true;roomError.value=''
  try {
    const all:Room[]=[];let page=1,total=0
    do {const value=await adminRooms({pageNo:page++,pageSize:100});all.push(...value.items);total=value.total}while(all.length<total)
    rooms.value=all
  } catch(failure){roomError.value=feedback(failure)}finally{roomLoading.value=false}
}
onMounted(loadRooms)
useVisiblePolling(()=>load(true))
</script>
<template>
  <div class="dashboard-view">
    <div class="page-heading"><div><div class="eyebrow">OPERATION OVERVIEW</div><h1>每一席，都被认真看见。</h1><p>从预约与签到，了解自习空间的使用情况。</p></div><div class="segmented"><button v-for="item in periods" :key="item.key" :class="{active:period===item.key}" :aria-pressed="period===item.key" @click="changePeriod(item.key)">{{item.label}}</button></div></div>
    <div class="stats-scope"><span><UiIcon name="calendar"/>按预约使用日期统计 <template v-if="summary">· {{summary.startDate}} → {{summary.endDate}}</template></span><div class="statistics-filter"><label>统计范围<select v-model="roomId" aria-label="统计自习室" :disabled="roomLoading||!!roomError" @change="changeScope"><option value="">全校汇总</option><option v-for="room in rooms" :key="room.id" :value="room.id">{{roomDisplayName(room)}}{{room.resourceStatus==='ARCHIVED'?'（已注销）':''}}</option></select></label><button class="btn soft" :disabled="loading" @click="load()">刷新统计</button></div></div>
    <p v-if="roomError" class="form-error" role="alert">自习室筛选加载失败：{{roomError}} <button class="text-btn" :disabled="roomLoading" @click="loadRooms">重新加载自习室</button></p>
    <p v-if="loading" class="loading-line" role="status">正在加载统计…</p><p v-if="error" class="form-error" role="alert">{{error}} <button class="text-btn" @click="load()">重试</button></p>
    <div class="metric-grid"><article v-for="item in metrics" :key="item.key" class="metric-card"><div><span>{{item.title}}</span><span class="metric-icon" :class="item.color"><UiIcon :name="item.icon"/></span></div><strong>{{summary?summary[item.key]:'—'}}<small>笔</small></strong><p>{{item.note}}</p></article></div>
    <div class="dashboard-charts"><section class="panel"><div class="panel-heading"><div><h3>预约时段分布</h3><p>各小时已发生的预约保留时长 · 座位·小时</p></div><span class="badge blue">预约占用 · 非实际在座</span></div><p class="occupancy-total">累计 {{summary?summary.occupiedSeatHours.toLocaleString('zh-CN',{maximumFractionDigits:4}):'—'}} 座位·小时</p><template v-if="hourly"><p v-if="!hasOccupancy" class="panel-note">当前范围暂无已发生的预约占用。</p><HourlyOccupancyChart :items="hourly.items"/></template><div v-else class="chart-pending"><UiIcon name="chart"/><p>{{error?'统计加载失败，请重试':'正在读取时段统计…'}}</p></div></section>
    <section class="panel"><div class="panel-heading"><h3>取消原因分布</h3></div><div class="cancel-breakdown"><div v-for="(reason,index) in ['STUDENT','NO_SHOW','RESOURCE_DISABLED','QUALIFICATION_DISABLED']" :key="reason"><span><i class="reason-dot" :class="`c${index}`"/>{{cancellationReason(reason)}}</span><strong>{{summary?summary.cancellationsByReason.find(item=>item.cancelReason===reason)?.count??0:'—'}}<small>笔</small></strong></div></div><div class="panel-note">签到、取消和违约分别保留事实，不能直接相加。</div></section></div>
  </div>
</template>
