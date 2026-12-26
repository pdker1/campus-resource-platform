<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElDialog, ElPagination } from 'element-plus'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/pagination/style/css'
import ClassroomApplicationForm from '@/components/ClassroomApplicationForm.vue'
import { classroomApplication, classroomApplications, actOnApplication } from '@/api/classroom'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import { useVisiblePolling } from '@/composables/useVisiblePolling'
import { beijingTime } from '@/utils/reservation'
import { feedback, characterLength } from '@/utils/auth-feedback'
import { actionLabel, applicationActions, applicationResult, applicationStatus, canCreateApplication } from '@/utils/classroom'
import type { ApplicationAction, ApplicationScope, ClassroomApplication } from '@/types/classroom'

const route = useRoute(), session = useSessionStore()
const reviewing = computed(() => route.name === 'classroom-reviews')
const pendingOnly = ref(false)
const scope = computed<ApplicationScope>(() => reviewing.value ? (pendingOnly.value ? 'pending' : 'review') : 'mine')
const emptyText = computed(() => ({
  mine: '暂无申请记录。',
  review: '当前审批范围内没有申请。',
  pending: '当前没有需要你审批的申请。',
})[scope.value])
const items = ref<ClassroomApplication[]>([]), page = ref(1), total = ref(0)
const loading = ref(false), busy = ref(false), showForm = ref(false)
const formGeneration = ref(0)
const error = ref(''), notice = ref(''), detail = ref<ClassroomApplication | null>(null)
const pendingAction = ref<ApplicationAction | null>(null), comment = ref(''), actionError = ref('')
const now = ref(Date.now())
let generation = 0, detailGeneration = 0
const actions = computed(() => detail.value ? applicationActions(detail.value, session.identity, now.value) : [])
const needsPassword = computed(() => session.identity?.accountType === 'STUDENT' && session.identity.mustChangePassword)

async function load(): Promise<void> {
  if (busy.value) return
  const current = ++generation
  loading.value = true
  error.value = ''
  now.value = Date.now()
  try {
    const result = await classroomApplications(scope.value, page.value)
    if (current !== generation) return
    // 审批或到期可能移走末页最后一条申请。
    const lastPage = Math.max(1, Math.ceil(result.total / result.pageSize))
    if (page.value > lastPage) {
      page.value = lastPage
      if (result.total) return await load()
    }
    items.value = result.items
    total.value = result.total
    if (detail.value && !pendingAction.value) await readDetail(detail.value.id)
  } catch (failure) {
    if (current === generation) { error.value = feedback(failure); items.value = []; total.value = 0 }
  } finally { if (current === generation) loading.value = false }
}
async function readDetail(id: string) {
  const current = ++detailGeneration
  try {
    const result = await classroomApplication(id)
    if (current === detailGeneration) { detail.value = result; now.value = Date.now() }
  } catch (failure) {
    if (current === detailGeneration) { closeDetail(); error.value = feedback(failure) }
  }
}
function closeDetail() {
  detailGeneration++
  detail.value = null
  pendingAction.value = null
  actionError.value = ''
  comment.value = ''
}
function created(value: ClassroomApplication) {
  showForm.value = false
  formGeneration.value++
  notice.value = `申请 ${value.id} 已提交。`
  detail.value = value
  page.value = 1
  void load()
}
function choose(action: ApplicationAction) {
  pendingAction.value = action
  actionError.value = ''
  comment.value = ''
}
async function execute() {
  if (!detail.value || !pendingAction.value || busy.value) return
  if (characterLength(comment.value) > 500) { actionError.value = '审批意见最多 500 个字符'; return }
  const id = detail.value.id, action = pendingAction.value
  const current = ++generation
  detailGeneration++
  busy.value = true
  actionError.value = ''
  notice.value = ''
  try {
    const result = await actOnApplication(id, action, comment.value.trim())
    if (current !== generation) return
    detail.value = result
    notice.value = `申请 ${id}：${applicationStatus[detail.value.status]}。`
  } catch (failure) {
    if (current !== generation) return
    await readDetail(id)
    if (current !== generation) return
    actionError.value = feedback(failure)
    if (failure instanceof ApiError && (failure.status === null || failure.status >= 500)) {
      actionError.value += '。请刷新详情核对最新状态。'
    }
  } finally {
    if (current === generation) {
      pendingAction.value = null
      comment.value = ''
      busy.value = false
      await load()
    }
  }
}
watch(reviewing, () => { pendingOnly.value = false })
watch(scope, () => {
  closeDetail()
  // 浏览器后退也会切换范围，新列表立即加载，旧审批回执不能重开详情。
  busy.value = false
  showForm.value = false
  notice.value = ''
  page.value = 1
  items.value = []
  total.value = 0
  void load()
})
useVisiblePolling(load)
</script>

<template>
  <main class="page-container auth-page resource-page">
    <div class="account-heading"><h1>{{ reviewing ? '整教室审批' : '我的整教室申请' }}</h1>
      <div class="button-row">
        <button v-if="scope === 'mine' && canCreateApplication(session.identity)" class="btn primary" @click="showForm = true">申请整教室</button>
        <button class="btn ghost" :disabled="loading || busy" @click="load">刷新</button>
      </div>
    </div>
    <div v-if="reviewing" class="button-row" role="group" aria-label="审批范围">
      <button type="button" :class="['btn', pendingOnly ? 'ghost' : 'primary']"
        :aria-pressed="!pendingOnly" :disabled="busy" @click="pendingOnly = false">全部申请</button>
      <button type="button" :class="['btn', pendingOnly ? 'primary' : 'ghost']"
        :aria-pressed="pendingOnly" :disabled="busy" @click="pendingOnly = true">待我审批</button>
    </div>
    <p v-if="error" role="alert" class="form-error">{{ error }}</p>
    <p v-if="notice" role="status" class="form-success">{{ notice }}</p>
    <p v-if="scope === 'mine' && !session.identity?.classroomApplicationEligible" class="notice">当前账号尚无整教室申请资格，可查看自己的历史申请。</p>
    <p v-else-if="scope === 'mine' && needsPassword" class="notice">申请前请先<RouterLink to="/account/password">修改密码</RouterLink>。自己的历史申请仍可查看。</p>
    <p v-if="loading && !items.length" role="status">正在读取申请…</p>
    <p v-else-if="!items.length && !error" class="empty-state" role="status">{{ emptyText }}</p>
    <article v-for="row in items" :key="row.id" class="admin-panel application-card">
      <div class="account-heading"><h2>{{ row.roomName || ('教室 ' + row.roomId) }}</h2><strong>{{ applicationStatus[row.status] }}</strong></div>
      <p>{{ beijingTime(row.startAt) }} — {{ beijingTime(row.endAt) }}</p>
      <p class="muted">{{ row.applicantName }} · {{ row.attendeeCount == null ? '历史人数未填' : row.attendeeCount + ' 人' }} · {{ row.id }}</p>
      <p v-if="row.status === 'PENDING_INITIAL' || row.status === 'PENDING_FINAL'" class="muted">审批截止 {{ beijingTime(row.deadlineAt) }}</p>
      <button class="btn ghost" :aria-label="'查看申请 ' + row.id" @click="readDetail(row.id)">查看详情</button>
    </article>
    <ElPagination v-if="total" v-model:current-page="page" :page-size="20" :total="total"
      layout="prev,pager,next,total" :disabled="busy || loading" @current-change="load"/>
    <ElDialog v-model="showForm" title="整教室申请" width="min(620px,94vw)" :close-on-click-modal="false">
      <ClassroomApplicationForm v-if="scope === 'mine' && canCreateApplication(session.identity)" :active="showForm" @created="created"
        :key="`${session.identity?.accountId}-${formGeneration}`" />
    </ElDialog>
    <ElDialog :model-value="detail !== null" title="整教室申请详情" width="min(660px,94vw)" :show-close="!busy" :close-on-click-modal="false"
      :close-on-press-escape="!busy" @update:model-value="value => { if (!value && !busy) closeDetail() }">
      <template v-if="detail">
        <h3>{{ detail.roomName || ('教室 ' + detail.roomId) }} · {{ applicationStatus[detail.status] }}</h3>
        <dl class="identity-grid">
          <div><dt>申请编号</dt><dd>{{ detail.id }}</dd></div><div><dt>申请人</dt><dd>{{ detail.applicantName }}（{{ detail.applicantAccountId }}）</dd></div>
          <div><dt>申请时段</dt><dd>{{ beijingTime(detail.startAt) }} — {{ beijingTime(detail.endAt) }}</dd></div>
          <div><dt>使用人数</dt><dd>{{ detail.attendeeCount == null ? '历史申请未填写' : detail.attendeeCount + ' 人' }}</dd></div>
          <div><dt>审批截止</dt><dd>{{ beijingTime(detail.deadlineAt) }}</dd></div>
          <div><dt>提交时间</dt><dd>{{ beijingTime(detail.submittedAt) }}</dd></div>
          <div v-if="detail.status === 'WITHDRAWN'"><dt>撤回时间</dt><dd>{{ beijingTime(detail.updatedAt) }}</dd></div>
          <div v-if="detail.effectiveAt"><dt>占用生效</dt><dd>{{ beijingTime(detail.effectiveAt) }}</dd></div>
          <div v-if="detail.releasedAt"><dt>占用结束</dt><dd>{{ beijingTime(detail.releasedAt) }}</dd></div>
        </dl>
        <p v-if="detail.purpose" class="application-text">用途说明：{{ detail.purpose }}</p>
        <p v-if="detail.initialReviewedAt">初审 · 账号 {{ detail.initialReviewerAccountId }} · {{ beijingTime(detail.initialReviewedAt) }} {{ detail.initialComment }}</p>
        <p v-if="detail.finalReviewedAt">终审 · 账号 {{ detail.finalReviewerAccountId }} · {{ beijingTime(detail.finalReviewedAt) }} {{ detail.finalComment }}</p>
        <p v-if="detail.resultCode" class="muted">处理结果：{{ applicationResult(detail.resultCode) }}</p>
        <p v-if="detail.syncStatus === 'PENDING'" class="notice">正在核对预约系统的占用结果。{{ detail.lastSyncError }}</p>
        <p v-if="actionError" class="form-error" role="alert">{{ actionError }}</p>
        <form v-if="pendingAction" class="auth-form" @submit.prevent="execute">
          <p v-if="pendingAction === 'withdrawal'">撤回后将停止审批，保留已有记录。如需再次借用，请重新提交申请。</p>
          <label v-else-if="pendingAction !== 'sync'">审批意见（选填）<textarea v-model="comment" rows="2" :disabled="busy"/></label>
          <p v-if="pendingAction === 'final-approval'">终审将向预约系统核对完整时段并申请占用全部座位。</p>
          <div class="button-row"><button class="btn primary" :disabled="busy">确认{{ actionLabel[pendingAction] }}</button>
            <button type="button" class="btn ghost" :disabled="busy" @click="pendingAction = null">取消</button></div>
        </form>
        <div v-else class="button-row"><button v-for="action in actions" :key="action" class="btn ghost"
          :disabled="busy" @click="choose(action)">{{ actionLabel[action] }}</button></div>
      </template>
    </ElDialog>
  </main>
</template>

<style scoped>
.application-card { margin: 16px 0; padding: 22px; }
.application-card h2 { font-size: 20px; }
.application-card p { margin: 10px 0; }
.application-text, dd { white-space: pre-wrap; overflow-wrap: anywhere; }
.identity-grid dt { white-space: nowrap; }
.identity-grid { row-gap: 8px; }
</style>
