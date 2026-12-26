<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ElButton, ElDialog, ElPagination, ElTable, ElTableColumn } from 'element-plus'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/pagination/style/css'
import 'element-plus/es/components/table/style/css'
import BrandHeader from '@/components/BrandHeader.vue'
import UiIcon from '@/components/UiIcon.vue'
import { calendar, reservations, reservation, adminReservations, adminReservation, cancelReservation, signIn, restriction } from '@/api/reservation'
import { adminRooms } from '@/api/resource'
import { useVisiblePolling } from '@/composables/useVisiblePolling'
import { feedback, isUncertain } from '@/utils/auth-feedback'
import { actionWindow, beijingTime, cancellationReason, reservationStatus } from '@/utils/reservation'
import { roomDisplayName } from '@/utils/presentation'
import { showReservationSuccess } from '@/utils/reservation-feedback'
import type { Reservation, AdminReservation, Restriction } from '@/types/reservation'
import type { Room } from '@/types/resource'
const route=useRoute(),isAdmin=computed(()=>route.path.startsWith('/admin'))
const list=ref<(Reservation|AdminReservation)[]>([]),total=ref(0),rooms=ref<Room[]>([]),restrictions=ref<Restriction|null>(null)
const query=reactive({pageNo:1,pageSize:20,scope:route.path.startsWith('/admin')?'ALL':'UPCOMING',usageDate:'',keyword:'',studyRoomId:'',status:''})
const loading=ref(false),busy=ref(false),error=ref(''),message=ref(''),detail=ref<Reservation|AdminReservation|null>(null),dialog=ref(false)
const mode=ref<'detail'|'cancel'|'sign'>('detail'),code=ref(''),saveError=ref(''),uncertain=ref(false),serverNow=ref(Date.now())
const upcomingCount=ref<number|null>(null),historyCount=ref<number|null>(null),listReady=ref(false)
let generation=0
async function load(silent=false) {
  if(busy.value)return
  const current=++generation;if(!silent)loading.value=true;error.value=''
  try {
    if(isAdmin.value && !rooms.value.length) {
      // 选择器完整读取既有分页资源，不把第一页误当作全校资源。
      const values:Room[]=[];let page=1,count=0
      do {const result=await adminRooms({pageNo:page,pageSize:100});values.push(...result.items);count=result.total;page++} while(values.length<count)
      rooms.value=values
    }
    if(!isAdmin.value) {const [cal,value]=await Promise.all([calendar(),restriction()]);if(current!==generation)return;serverNow.value=Date.parse(cal.serverTime);restrictions.value=value
      const counts=await Promise.all([reservations({scope:'UPCOMING',pageNo:1,pageSize:1}),reservations({scope:'HISTORY',pageNo:1,pageSize:1})]);if(current!==generation)return;upcomingCount.value=counts[0].total;historyCount.value=counts[1].total}
    const result=isAdmin.value?await adminReservations({pageNo:query.pageNo,pageSize:query.pageSize,usageDate:query.usageDate||undefined,keyword:query.keyword||undefined,studyRoomId:query.studyRoomId||undefined,status:query.status||undefined}):await reservations({pageNo:query.pageNo,pageSize:query.pageSize,usageDate:query.usageDate||undefined,scope:query.scope})
    if(current===generation){list.value=result.items;total.value=result.total;listReady.value=true}
  } catch(failure){if(current===generation)error.value=feedback(failure)} finally{if(current===generation)loading.value=false}
}
async function open(id:string,action:'detail'|'cancel'|'sign') {
  if(busy.value||loading.value)return
  saveError.value='';code.value='';uncertain.value=false;mode.value=action;loading.value=true
  try {detail.value=isAdmin.value?await adminReservation(id):await reservation(id);dialog.value=true}
  catch(failure){error.value=feedback(failure)}finally{loading.value=false}
}
async function save() {
  if(!detail.value||busy.value||uncertain.value)return
  if(mode.value==='sign'&&!/^[0-9]{6}$/.test(code.value)){saveError.value='请输入6位数字教室签到码';return}
  busy.value=true;saveError.value=''
  try {
    detail.value=mode.value==='cancel'?await cancelReservation(detail.value.id):await signIn(detail.value.id,code.value)
    message.value=''
    showReservationSuccess(mode.value==='cancel'?'取消成功':'签到成功',mode.value==='cancel'?'预约已取消，座位已释放。':'签到成功，请按预约时段使用座位。')
    code.value='';dialog.value=false;busy.value=false;await load(true)
  } catch(failure) {
    uncertain.value=isUncertain(failure);saveError.value=feedback(failure)
    if(uncertain.value)saveError.value+='；请关闭弹窗并刷新预约详情，核对结果后再操作。'
  } finally{busy.value=false}
}
function search(){query.pageNo=1;void load()}
function studentName(id:string) {const row=list.value.find(item=>item.id===id);return row && 'studentName' in row?`${row.studentName} / ${row.loginName}`:''}
function actions(id:string) {const row=list.value.find(item=>item.id===id);return row?actionWindow(row,serverNow.value):{sign:false,cancel:false}}
useVisiblePolling(()=>load(true))
</script>

<template>
  <BrandHeader />
  <main class="page-container auth-page resource-page booking-records-page" :class="{ 'student-bookings-page': !isAdmin }">
    <nav class="resource-tabs">
      <RouterLink :to="isAdmin ? '/admin' : '/student/account'">{{ isAdmin ? '管理工作台' : '我的资料' }}</RouterLink>
      <RouterLink v-if="!isAdmin" to="/student/rooms">探索自习空间</RouterLink>
      <span class="active">{{ isAdmin ? '预约查询' : '我的预约' }}</span>
    </nav>

    <div class="page-heading">
      <div>
        <h1>{{ isAdmin ? '预约管理' : '我的预约' }}</h1>
        <p>{{ isAdmin ? '查看全校预约，了解座位保留、签到与取消情况。' : '查看预约记录，在签到时段内输入教室签到码完成履约。' }}</p>
      </div>
      <RouterLink v-if="!isAdmin" to="/student/rooms" class="btn primary"><UiIcon name="plus" />查找座位</RouterLink>
    </div>

    <template v-if="!isAdmin">
      <div class="booking-overview">
        <div>
          <span class="overview-icon"><UiIcon name="calendar" /></span>
          <span>待履行预约<strong>{{ upcomingCount ?? '—' }}<small>笔</small></strong></span>
        </div>
        <div>
          <span class="overview-icon"><UiIcon name="check" /></span>
          <span>历史预约（含取消）<strong>{{ historyCount ?? '—' }}<small>笔</small></strong></span>
        </div>
      </div>

      <div class="tabs" role="group" aria-label="预约范围">
        <button
          v-for="tab in [{ key: 'UPCOMING', label: '待履行' }, { key: 'HISTORY', label: '历史预约' }, { key: 'ALL', label: '全部记录' }]"
          :key="tab.key"
          type="button"
          :class="{ active: query.scope === tab.key }"
          :aria-pressed="query.scope === tab.key"
          @click="query.scope = tab.key; search()"
        >
          {{ tab.label }}<span v-if="tab.key === 'UPCOMING' && upcomingCount !== null">{{ upcomingCount }}</span>
        </button>
      </div>
    </template>

    <p v-if="restrictions?.isSuspended" class="notice">当前暂停新增预约，恢复时间：{{ beijingTime(restrictions.suspendedUntil!) }}。已有预约仍可按规则履行。</p>

    <section class="account-panel">
      <form class="resource-filters" @submit.prevent="search">
        <template v-if="isAdmin">
          <label>关键词<input v-model="query.keyword" placeholder="姓名 / 学号 / 座位号 / 预约编号" /></label>
          <label>自习室<select v-model="query.studyRoomId"><option value="">全部自习室</option><option v-for="room in rooms" :key="room.id" :value="room.id">{{ roomDisplayName(room) }}</option></select></label>
          <label>状态<select v-model="query.status"><option value="">全部状态</option><option v-for="status in ['RESERVED', 'SIGNED', 'COMPLETED', 'CANCELLED']" :key="status" :value="status">{{ reservationStatus(status) }}</option></select></label>
        </template>
        <label>使用日期<input v-model="query.usageDate" type="date" /></label>
        <button class="primary-button" :disabled="loading || busy">查询</button>
        <button type="button" class="secondary-button" :disabled="loading || busy" @click="load()">刷新</button>
      </form>

      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <p v-if="message" class="form-success" role="status">{{ message }}</p>
      <p v-if="loading" class="muted" role="status">正在加载预约…</p>

      <div v-if="!isAdmin" class="booking-list">
        <article v-for="row in list" :key="row.id" class="booking-card" :class="`status-${row.status.toLowerCase()}`">
          <div class="booking-card-date">
            <strong>{{ row.usageDate.slice(8) }}</strong>
            <span>{{ row.usageDate.slice(5, 7) }}月</span>
            <small>{{ row.usageDate.slice(0, 4) }}</small>
          </div>
          <div class="booking-card-content">
            <div class="booking-card-title">
              <h3>{{ row.roomName }}</h3>
              <span class="badge" :class="row.status === 'SIGNED' ? 'green' : row.status === 'CANCELLED' ? 'muted' : 'blue'">{{ reservationStatus(row.status) }}</span>
            </div>
            <p v-if="row.locationDescription" class="booking-location"><UiIcon name="pin" />{{ row.locationDescription }}</p>
            <div class="booking-card-meta">
              <span><UiIcon name="seat" />{{ row.seatCode }} 座</span>
              <span><UiIcon name="clock" />{{ beijingTime(row.startAt) }} → {{ beijingTime(row.endAt) }}</span>
            </div>
            <p v-if="row.cancelReason" class="cancel-reason">取消原因：{{ cancellationReason(row.cancelReason) }}</p>
            <small class="record-id">预约编号 {{ row.id }}</small>
          </div>
          <div class="booking-card-actions">
            <button v-if="actions(row.id).sign" class="btn primary" :disabled="busy || loading" @click="open(row.id, 'sign')">输入编码签到</button>
            <button v-if="actions(row.id).cancel" class="btn ghost" :disabled="busy || loading" @click="open(row.id, 'cancel')">取消预约</button>
            <span v-if="row.status === 'SIGNED'" class="signed-indicator"><UiIcon name="check" />到期自动结束</span>
            <RouterLink v-if="['COMPLETED', 'CANCELLED'].includes(row.status)" :to="{ path: `/student/rooms/${row.studyRoomId}`, query: { seat: row.seatId } }" class="btn soft">再次预约<UiIcon name="arrow" /></RouterLink>
            <button class="btn text" :disabled="busy || loading" @click="open(row.id, 'detail')">预约详情</button>
          </div>
        </article>
        <div v-if="listReady && !error && !loading && !list.length" class="empty student-booking-empty">
          <span class="empty-medallion"><UiIcon name="book" /></span>
          <h3>这里还没有预约</h3>
          <p>为下一段自习，寻找一处安静空间。</p>
          <RouterLink to="/student/rooms" class="btn primary">探索自习空间</RouterLink>
        </div>
      </div>

      <ElTable v-else :data="list" row-key="id" empty-text="当前条件下暂无预约">
        <ElTableColumn prop="id" label="预约编号" min-width="90" />
        <ElTableColumn v-if="isAdmin" label="学生" min-width="200"><template #default="scope">{{ studentName(scope.row.id) }}</template></ElTableColumn>
        <ElTableColumn label="空间与座位" min-width="210"><template #default="scope">{{ scope.row.roomName }}<br /><small>{{ scope.row.seatCode }}</small></template></ElTableColumn>
        <ElTableColumn label="预约时段（北京时间）" min-width="220"><template #default="scope">{{ beijingTime(scope.row.startAt) }}<br />→ {{ beijingTime(scope.row.endAt) }}</template></ElTableColumn>
        <ElTableColumn label="状态" width="100"><template #default="scope"><span class="resource-status" :class="{ unavailable: scope.row.status === 'CANCELLED' }">{{ reservationStatus(scope.row.status) }}</span></template></ElTableColumn>
        <ElTableColumn label="操作" min-width="220"><template #default="scope">
          <ElButton link type="primary" :disabled="busy || loading" @click="open(scope.row.id, 'detail')">详情</ElButton>
          <template v-if="!isAdmin"><ElButton v-if="actions(scope.row.id).sign" link type="primary" :disabled="busy || loading" @click="open(scope.row.id, 'sign')">签到</ElButton><ElButton v-if="actions(scope.row.id).cancel" link type="danger" :disabled="busy || loading" @click="open(scope.row.id, 'cancel')">取消预约</ElButton><RouterLink v-if="['COMPLETED', 'CANCELLED'].includes(scope.row.status)" :to="{ path: `/student/rooms/${scope.row.studyRoomId}`, query: { seat: scope.row.seatId } }" class="text-button">再次预约</RouterLink></template>
        </template></ElTableColumn>
      </ElTable>

      <ElPagination v-model:current-page="query.pageNo" :page-size="query.pageSize" :total="total" layout="total, prev, pager, next" :disabled="loading || busy" @current-change="load()" />
    </section>

    <ElDialog v-model="dialog" :title="mode === 'cancel' ? '确认取消预约' : mode === 'sign' ? '到场签到' : '预约详情'" width="min(640px,94vw)" :show-close="!busy" :close-on-click-modal="false" :close-on-press-escape="!busy" @closed="code = ''; detail = null">
      <template v-if="detail">
        <dl class="identity-grid reservation-detail-grid">
          <div><dt>空间与座位</dt><dd>{{ detail.roomName }} / {{ detail.seatCode }}</dd></div>
          <div><dt>当前位置说明</dt><dd>{{ detail.locationDescription || '—' }}</dd></div>
          <div><dt>使用时段</dt><dd>{{ beijingTime(detail.startAt) }}<br />→ {{ beijingTime(detail.endAt) }}</dd></div>
          <div><dt>状态</dt><dd>{{ reservationStatus(detail.status) }}</dd></div>
          <div><dt>签到事实</dt><dd>{{ detail.signedAt ? beijingTime(detail.signedAt) + (detail.signInSource === 'AUTO' ? ' · 自动延续' : ' · 手动签到') : '未签到' }}</dd></div>
          <div><dt>取消事实</dt><dd>{{ cancellationReason(detail.cancelReason) }}<br /><span v-if="detail.cancelledAt">{{ beijingTime(detail.cancelledAt) }}</span></dd></div>
        </dl>
        <form v-if="mode !== 'detail'" class="auth-form" @submit.prevent="save">
          <p v-if="mode === 'cancel'" class="notice">取消后立即释放座位，不保证能再次预约原座位。已发生的签到记录将保留。</p>
          <label v-else>
            教室当前小时签到码
            <input v-model="code" class="checkin-code-input" type="text" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="6位数字" :disabled="busy || uncertain" />
            <small>到达预约教室后，输入屏幕上的6位数字。签到窗口为开始前15分钟至开始后15分钟之前。</small>
          </label>
          <p v-if="saveError" class="form-error" role="alert">{{ saveError }}</p>
          <div class="dialog-action-row">
            <ElButton type="primary" native-type="submit" :loading="busy" :disabled="uncertain">{{ mode === 'cancel' ? '确认取消' : '确认签到' }}</ElButton>
            <ElButton :disabled="busy" @click="dialog = false">关闭</ElButton>
          </div>
        </form>
      </template>
    </ElDialog>
  </main>
</template>

<style scoped>
.student-bookings-page.page-container {
  width: min(1200px, calc(100% - clamp(32px, 7vw, 96px)));
  padding: 28px 0 clamp(56px, 7vw, 96px);
}
.booking-records-page .page-heading h1 {
  color: var(--app-nav);
  font: 600 clamp(28px, 3vw, 40px)/1.28 var(--app-serif, "Songti SC", serif);
  letter-spacing: .02em;
}
.student-bookings-page .booking-overview {
  gap: 0;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: white;
  box-shadow: var(--app-shadow-sm);
  overflow: hidden;
  margin-bottom: 24px;
}
.student-bookings-page .booking-overview > div {
  padding: 18px clamp(16px, 2.4vw, 28px);
  border: 0;
  border-radius: 0;
  background: transparent;
  gap: 16px;
}
.student-bookings-page .booking-overview > div + div { border-left: 1px solid var(--app-border); }
.student-bookings-page .overview-icon {
  width: 42px;
  height: 42px;
  display: inline-grid;
  place-items: center;
  border-radius: 10px;
  background: var(--app-brand-soft);
  border: 1px solid #d4e3f1;
  color: var(--app-brand);
  flex-shrink: 0;
}
.student-bookings-page .booking-overview strong {
  font-family: var(--app-sans);
  font-size: 28px;
  font-weight: 650;
  color: var(--app-nav);
  font-variant-numeric: tabular-nums;
}
.student-bookings-page .tabs {
  gap: 28px;
  margin-bottom: 20px;
  border-bottom: 1px solid var(--app-border);
}
.student-bookings-page .tabs > button {
  padding: 12px 4px;
  color: var(--app-muted);
  transition: color .16s var(--app-ease);
}
.student-bookings-page .tabs > button:hover { color: var(--app-nav); }
.student-bookings-page .tabs > button.active { color: var(--app-nav); font-weight: 600; }
.student-bookings-page .tabs > button.active::after { height: 2.5px; background: var(--app-brand); border-radius: 2px 2px 0 0; }
.student-bookings-page .tabs > button > span {
  background: var(--app-brand-soft);
  color: var(--app-brand);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 1px 7px;
  border-radius: 999px;
  margin-left: 6px;
}
.student-bookings-page .resource-filters {
  background: #ffffff;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  padding: 14px 18px;
  box-shadow: var(--app-shadow-sm);
  margin-bottom: 20px;
}
.student-bookings-page .booking-card {
  gap: 22px;
  padding: 22px 24px;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: #ffffff;
  box-shadow: var(--app-shadow-sm);
  transition: border-color .18s var(--app-ease), box-shadow .18s var(--app-ease), transform .18s var(--app-ease);
}
.student-bookings-page .booking-card:hover {
  border-color: #9cb4cb;
  box-shadow: var(--app-shadow-md);
  transform: translateY(-1px);
}
.student-bookings-page .booking-card-date {
  min-width: 78px;
  height: 98px;
  border-radius: 10px;
  background: linear-gradient(180deg, #eff5fb 0%, #e5eff8 100%);
  border: 1px solid #d4e3f1;
  color: var(--app-brand);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.student-bookings-page .booking-card.status-cancelled .booking-card-date {
  background: #f2f5f8;
  border-color: #dfe5ec;
  color: var(--app-muted);
}
.student-bookings-page .booking-card-date > strong {
  font-family: var(--app-sans);
  font-size: 28px;
  font-weight: 650;
  line-height: 1.15;
}
.student-bookings-page .booking-location {
  display: flex;
  align-items: center;
  gap: 6px;
}
.student-bookings-page .booking-card-meta {
  font-variant-numeric: tabular-nums;
  margin: 12px 0 8px;
}
.student-bookings-page .booking-card-meta > span:last-child { display: inline-flex; }
.student-bookings-page .record-id { font-variant-numeric: tabular-nums; }
.student-bookings-page .booking-card-actions {
  min-width: 138px;
  gap: 8px;
}
.student-bookings-page .student-booking-empty {
  background: #ffffff;
  border: 1px dashed #b9cbd9;
  border-radius: 14px;
  padding: 46px 24px;
  display: grid;
  justify-items: center;
  gap: 10px;
  text-align: center;
}
.student-bookings-page .empty-medallion {
  width: 48px;
  height: 48px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--app-brand-soft);
  color: var(--app-brand);
}
.reservation-detail-grid {
  background: #f6f9fc;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  padding: 16px 20px;
  gap: 16px 22px;
}
.reservation-detail-grid dd { font-weight: 500; font-variant-numeric: tabular-nums; }
.checkin-code-input {
  font-family: var(--app-sans);
  font-size: 22px !important;
  font-weight: 650 !important;
  letter-spacing: .26em;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.dialog-action-row { display: flex; gap: 10px; align-items: center; }
@media (max-width: 760px) {
  .student-bookings-page.page-container { width: calc(100% - 28px); margin-inline: auto; padding-top: 18px; }
  .booking-records-page .page-heading { gap: 12px; }
  .student-bookings-page .booking-overview { grid-template-columns: 1fr; }
  .student-bookings-page .booking-overview > div + div { border-left: 0; border-top: 1px solid var(--app-border); }
  .booking-records-page:has(.booking-list) .resource-filters {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    gap: 8px;
    align-items: end;
    padding: 12px;
  }
  .booking-records-page:has(.booking-list) .resource-filters label { min-width: 0; }
  .booking-records-page:has(.booking-list) .resource-filters input { min-width: 0; width: 100%; }
  .booking-records-page:has(.booking-list) .resource-filters button { min-height: 44px; padding-inline: 12px; }
  .student-bookings-page .booking-card { padding: 18px; gap: 16px; }
  .student-bookings-page .booking-card-actions { padding-left: 0; width: 100%; }
}
</style>
