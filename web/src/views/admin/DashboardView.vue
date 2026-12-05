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
const metrics = [
  { key: 'reservationCount', title: '预约笔数', icon: 'calendar', note: '含待履约及已取消预约' },
  { key: 'signedCount', title: '签到笔数', icon: 'check', note: '含自动签到及签到后取消' },
  { key: 'validViolationCount', title: '有效违约', icon: 'shield', note: '仅统计仍有效的违约记录' },
  { key: 'cancelledCount', title: '取消笔数', icon: 'refresh', note: '四类取消原因的合计' },
] as const
const cancellationGroups = computed(() => {
  const totals = summary.value
  return ['STUDENT', 'NO_SHOW', 'RESOURCE_DISABLED', 'QUALIFICATION_DISABLED'].map(reason => {
    const count = totals?.cancellationsByReason.find(item => item.cancelReason === reason)?.count ?? 0
    return {
      reason, count,
      share: totals?.cancelledCount ? Math.min(100, count / totals.cancelledCount * 100) : 0,
    }
  })
})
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
    <header class="overview-heading">
      <div>
        <h1>运营概览</h1>
        <p class="usage-dates">
          <UiIcon name="calendar"/>按预约使用日期统计
          <span v-if="summary">{{ summary.startDate }}<template v-if="summary.endDate !== summary.startDate"> 至 {{ summary.endDate }}</template></span>
        </p>
      </div>
      <div class="period-switch" role="group" aria-label="统计周期">
        <button v-for="item in periods" :key="item.key" type="button" :aria-pressed="period === item.key"
          @click="changePeriod(item.key)">{{ item.label }}</button>
      </div>
    </header>
    <div class="scope-controls">
      <label>统计范围
        <select v-model="roomId" aria-label="统计自习室" :disabled="roomLoading || !!roomError" @change="changeScope">
          <option value="">全校汇总</option>
          <option v-for="room in rooms" :key="room.id" :value="room.id">{{ roomDisplayName(room) }}{{ room.resourceStatus === 'ARCHIVED' ? '（已注销）' : '' }}</option>
        </select>
      </label>
      <button type="button" :disabled="loading" @click="load()"><UiIcon name="refresh"/>刷新统计</button>
    </div>
    <p v-if="roomError" class="form-error" role="alert">自习室筛选加载失败：{{roomError}} <button class="text-btn" :disabled="roomLoading" @click="loadRooms">重新加载自习室</button></p>
    <p v-if="loading" class="loading-line" role="status">正在加载统计…</p><p v-if="error" class="form-error" role="alert">{{error}} <button class="text-btn" @click="load()">重试</button></p>
    <dl class="totals" aria-label="预约指标">
      <div v-for="item in metrics" :key="item.key" class="total">
        <dt><UiIcon :name="item.icon"/>{{ item.title }}</dt>
        <dd><strong>{{ summary ? summary[item.key].toLocaleString('zh-CN') : '—' }}</strong><small>笔</small></dd>
        <dd class="metric-note">{{ item.note }}</dd>
      </div>
    </dl>
    <div class="report-grid">
      <section class="report-section">
        <div class="report-heading">
          <div><h2>预约时段分布</h2><p>按预约保留座位的时间累计，含未到场时段。</p></div>
          <div class="occupied-total">
            <span>累计占用</span>
            <strong>{{ summary ? summary.occupiedSeatHours.toLocaleString('zh-CN',{maximumFractionDigits:4}) : '—' }}</strong> 座位·小时
          </div>
        </div>
        <template v-if="hourly">
          <p v-if="!hasOccupancy" class="zero-occupancy">当前范围暂无已发生的预约占用。</p>
          <HourlyOccupancyChart :items="hourly.items"/>
        </template>
        <div v-else class="chart-pending"><UiIcon name="chart"/><p>{{ error ? '统计加载失败，请重试' : '正在读取时段统计…' }}</p></div>
      </section>
      <section class="report-section">
        <div class="report-heading"><div><h2>取消原因分布</h2><p>各类原因占取消预约的比例</p></div></div>
        <ul class="reason-list">
          <li v-for="item in cancellationGroups" :key="item.reason">
            <div>
              <span>{{ cancellationReason(item.reason) }}</span>
              <span><span v-if="summary?.cancelledCount" class="reason-share">{{ item.share.toLocaleString('zh-CN',{maximumFractionDigits:1}) }}%</span><b>{{ summary ? item.count.toLocaleString('zh-CN') : '—' }}</b> 笔</span>
            </div>
            <div class="reason-track" aria-hidden="true"><i :style="{width: item.share + '%'}"/></div>
          </li>
        </ul>
        <p class="report-note">签到、取消和违约按各自发生的事实分别统计。</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.dashboard-view {
  --overview-ink: #123351;
  --overview-blue: #155784;
  --overview-line: #d6e1e8;
  --overview-muted: #526673;
  color: #263849;
  min-width: 0;
}
.overview-heading, .scope-controls, .usage-dates, .period-switch, .report-heading, .total dt {
  display: flex;
  align-items: center;
}
.overview-heading { justify-content: space-between; flex-wrap: wrap; gap: 14px 24px; }
.overview-heading h1 {
  margin: 0;
  font: 700 clamp(29px, 3vw, 41px)/1.2 "Songti SC", "STSong", "SimSun", serif;
  color: var(--overview-ink);
}
.usage-dates { flex-wrap: wrap; gap: 4px 7px; margin: 9px 0 0; color: var(--overview-muted); font-size: 13px; }
.usage-dates .icon, .scope-controls .icon, .total dt .icon { width: 16px; height: 16px; flex: none; }
.usage-dates span { font-variant-numeric: tabular-nums; }
.period-switch { width: fit-content; padding: 3px; border-radius: 7px; background: #dfebf2; }
.period-switch button {
  min-width: 54px; min-height: 36px; padding: 5px 12px; border: 0;
  border-radius: 5px; background: transparent; font: inherit; font-size: 14px; color: #365366;
}
.period-switch button[aria-pressed="true"] { background: var(--overview-ink); color: white; }
.period-switch button:hover:not([aria-pressed="true"]) { background: #f3f7fa; }
.scope-controls {
  margin: 20px 0 15px; padding-top: 15px; border-top: 1px solid var(--overview-line);
  gap: 10px 16px; flex-wrap: wrap;
}
.scope-controls label { display: flex; align-items: center; gap: 10px; min-width: 0; color: var(--overview-muted); font-size: 14px; }
.scope-controls select {
  width: clamp(155px, 22vw, 300px); max-width: 100%; min-width: 0; min-height: 38px;
  padding: 6px 10px; border: 1px solid #acbdc9; border-radius: 6px; color: var(--overview-ink); background: white; font: inherit;
}
.scope-controls button {
  display: inline-flex; align-items: center; gap: 7px; min-height: 38px;
  padding: 5px 8px; border: 0; border-radius: 5px; background: transparent; color: var(--overview-blue); font: inherit; font-size: 14px;
}
.scope-controls button:hover:not(:disabled) { background: #dfecf3; }
.dashboard-view :is(button, select, summary):focus-visible { outline: 2px solid #155784; outline-offset: 3px; }
.totals {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1px; margin: 0;
  overflow: hidden; border: 1px solid var(--overview-line); border-radius: 12px; background: var(--overview-line);
}
.total { display: block; min-width: 0; padding: clamp(15px, 1.75vw, 26px); background: white; }
.total dt { gap: 8px; color: #36556a; font-size: 15px; font-weight: 600; }
.total dd { margin: 9px 0 0; line-height: 1.25; text-align: left; }
.total strong {
  color: var(--overview-ink); font-family: "Segoe UI", "Microsoft YaHei", sans-serif;
  font-size: clamp(30px, 3vw, 46px); font-weight: 600; font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.total small { margin-left: 5px; color: var(--overview-muted); font-size: 13px; }
.total .metric-note { margin-top: 9px; color: var(--overview-muted); font-size: 13px; line-height: 1.5; }
.total:first-child { background: var(--overview-ink); }
.total:first-child :is(dt, strong) { color: white; }
.total:first-child :is(small, .metric-note) { color: #d8e7ee; }
.report-grid { display: grid; grid-template-columns: minmax(0, 1.65fr) minmax(250px, 1fr); gap: 17px; margin-top: 22px; align-items: start; }
.report-section { min-width: 0; padding: clamp(16px, 1.8vw, 26px); border: 1px solid var(--overview-line); border-radius: 12px; background: white; }
.report-heading { justify-content: space-between; align-items: start; gap: 10px 16px; flex-wrap: wrap; }
.report-heading h2 { margin: 0; color: var(--overview-ink); font-size: 20px; line-height: 1.4; }
.report-heading p, .report-note, .zero-occupancy { margin: 5px 0 0; color: var(--overview-muted); font-size: 13px; line-height: 1.6; }
.occupied-total { color: var(--overview-muted); font-size: 12px; }
.occupied-total span { display: block; margin-bottom: 2px; }
.occupied-total strong, .reason-list b { color: var(--overview-ink); font-size: 18px; font-variant-numeric: tabular-nums; }
.zero-occupancy { margin-top: 14px; padding: 8px 11px; border-radius: 5px; background: #f0f5f8; }
.reason-list { display: grid; gap: 20px; margin: 23px 0; padding: 0; list-style: none; }
.reason-list li > div:first-child { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; font-size: 14px; }
.reason-list li > div:first-child > span:last-child { color: var(--overview-muted); white-space: nowrap; }
.reason-share { margin-right: 8px; font-size: 12px; font-variant-numeric: tabular-nums; }
.reason-track { height: 5px; margin-top: 7px; border-radius: 3px; background: #e7eef2; overflow: hidden; }
.reason-track i { display: block; height: 100%; border-radius: inherit; background: var(--overview-blue); }
.report-note { padding-top: 12px; border-top: 1px solid var(--overview-line); }
@media (max-width: 1050px) { .report-grid { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 760px) {
  .totals { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .scope-controls { margin-top: 14px; }
  .period-switch button { min-height: 42px; }
  .scope-controls :is(button, select) { min-height: 44px; }
}
@media (max-width: 480px) {
  .scope-controls { gap: 7px; }
  .scope-controls label { flex: 1 1 150px; font-size: 13px; }
  .scope-controls select { flex: 1; width: 0; }
  .report-section { padding: 15px; }
  .report-heading { display: grid; }
  .occupied-total span { display: inline; margin-right: 4px; }
  .total { padding: 15px 12px; }
  .total dt { gap: 5px; font-size: 14px; }
}
</style>
