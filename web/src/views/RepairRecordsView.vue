<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElButton, ElPagination } from 'element-plus'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/pagination/style/css'
import { repairOrders, processRepair } from '@/api/workflow'
import RepairActionDialog from '@/components/RepairActionDialog.vue'
import RepairOrderHistory from '@/components/RepairOrderHistory.vue'
import { useSessionStore } from '@/stores/session'
import { useVisiblePolling } from '@/composables/useVisiblePolling'
import { feedback } from '@/utils/auth-feedback'
import { beijingTime } from '@/utils/reservation'
import { repairActionLabel, repairScopes, repairScopeLabels, repairStatusLabels } from '@/utils/repair'
import type { RepairAction, RepairOrder, RepairScope } from '@/types/workflow'

const session = useSessionStore()
const route = useRoute()
const admin = computed(() => session.identity?.accountType === 'ADMIN')
const scopes = computed<RepairScope[]>(() => route.name === 'admin-repairs' ? repairScopes(session.identity) : ['mine'])
const scope = ref<RepairScope>(scopes.value[0] || 'mine')
const items = ref<RepairOrder[]>([]), page = ref(1), total = ref(0)
const loading = ref(false), busy = ref(false), error = ref(''), message = ref('')
const confirmation = ref<{ order: RepairOrder; action: RepairAction } | null>(null)
let generation = 0

async function load() {
  if (busy.value) return
  const current = ++generation
  loading.value = true
  error.value = ''
  try {
    const result = await repairOrders(scope.value, page.value)
    if (current !== generation) return
    items.value = result.items
    total.value = result.total
  } catch (failure) {
    if (current === generation) { error.value = feedback(failure); items.value = []; total.value = 0 }
  } finally {
    if (current === generation) loading.value = false
  }
}

function choose(order: RepairOrder, action: RepairAction) {
  if (!order.allowedActions.includes(action) || busy.value) return
  if (action === 'sync') void syncOrder(order)
  else confirmation.value = { order, action }
}

async function syncOrder(order: RepairOrder) {
  generation++
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    const result = await processRepair(order.id, 'sync')
    message.value = result.syncStatus === 'PENDING'
      ? '操作意图已保存，预约系统结果待核对，请使用「核对并重试同步」。'
      : `${repairStatusLabels[result.status]}，工单 ${result.id}`
  } catch (failure) {
    error.value = `${feedback(failure)}；请刷新工单核对结果后继续。`
  } finally {
    busy.value = false
    const actionError = error.value
    await load()
    if (actionError && !error.value) error.value = actionError
  }
}

async function finish(result: RepairOrder | string) {
  confirmation.value = null
  message.value = ''
  await load()
  if (typeof result === 'string') error.value = result
  else message.value = result.syncStatus === 'PENDING' ? '操作已登记，正在等待预约系统确认。' :
    `工单 ${result.id} 已更新 · ${repairStatusLabels[result.status]}。`
}

function selectScope(value: RepairScope) {
  if (scope.value === value) return
  scope.value = value; page.value = 1; items.value = []; total.value = 0
  confirmation.value = null; message.value = ''; error.value = ''
  void load()
}
watch(scopes, values => { if (!values.includes(scope.value)) selectScope(values[0] || 'mine') })
watch(() => route.name, () => selectScope(scopes.value[0] || 'mine'))

useVisiblePolling(load)
</script>

<template>
  <main class="page-container auth-page resource-page">
    <div class="account-heading">
      <h1>{{ route.name === 'admin-repairs' ? '报修与维修工单' : '我的报修' }}</h1>
      <button class="secondary-button" :disabled="loading || busy" @click="load">刷新</button>
    </div>
    <div v-if="scopes.length > 1" class="button-row" role="group" aria-label="工单队列">
      <button v-for="item in scopes" :key="item" :class="['btn', item === scope ? 'primary' : 'ghost']"
        :aria-pressed="scope === item" :disabled="busy" @click="selectScope(item)">{{ repairScopeLabels[item] }}</button>
    </div>
    <p v-if="scope === 'escalated'" class="notice">这里列出已超时升级且尚未完工的工单。完工后仍可在工单里查看升级时间。</p>
    <p v-else-if="scope === 'assigned'" class="muted">这里只列出指派给你的工单。进入维修后，预约系统会下架该空间的座位。</p>
    <p v-else-if="scope === 'mine'" class="muted">在空间详情可以提交报修，工单编号可用于核对处理结果。</p>
    <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    <p v-if="message" class="form-success" role="status">{{ message }}</p>
    <p v-if="loading && !items.length" role="status">正在读取工单…</p>
    <p v-else-if="!items.length && !error" class="empty-state">暂无报修记录</p>
    <section v-for="order in items" :key="order.id" class="account-panel repair-card">
      <div class="account-heading">
        <h2>{{ order.title }}</h2>
        <span>{{ repairStatusLabels[order.status] }}{{ order.syncStatus === 'PENDING' ? ' · 待同步' : order.syncStatus === 'REJECTED' ? ' · 操作已拒绝' : '' }}</span>
      </div>
      <p class="muted">工单 {{ order.id }} · 空间 {{ order.roomId }} · {{ beijingTime(order.createdAt) }}</p>
      <p v-if="admin" class="muted">报修人 {{ order.createdByName }} · 账号 {{ order.createdBy }}</p>
      <p class="repair-description">{{ order.description }}</p>
      <p v-if="order.assigneeAccountId">维修人员 {{ order.assigneeName || order.assigneeAccountId }}（账号 {{ order.assigneeAccountId }}）</p>
      <p v-if="order.assignedAt" class="muted">派单 {{ beijingTime(order.assignedAt) }} · {{ order.assignedByName || order.assignedByAccountId }}</p>
      <p v-if="order.deadlineAt">完工时限 {{ beijingTime(order.deadlineAt) }}</p>
      <p v-if="order.escalatedAt" class="notice">已超时升级 · {{ beijingTime(order.escalatedAt) }}</p>
      <p v-if="order.startedAt" class="muted">确认进入维修 {{ beijingTime(order.startedAt) }}</p>
      <p v-if="order.completedAt" class="muted">提交完工 {{ beijingTime(order.completedAt) }}</p>
      <p v-if="order.acceptedAt" class="muted">确认验收 {{ beijingTime(order.acceptedAt) }}</p>
      <p v-if="order.evaluatedAt" class="repair-description">维修评价 {{ order.rating }} 星 · {{ beijingTime(order.evaluatedAt) }}<span v-if="order.evaluationComment"> · {{ order.evaluationComment }}</span></p>
      <p v-if="order.status === 'AWAITING_ACCEPTANCE' && order.syncStatus === 'CONFIRMED'" class="notice">完工已提交，等待管理员验收，维修限制继续生效。</p>
      <p v-if="order.syncStatus === 'PENDING'" class="notice">{{ order.pendingTarget === 'IN_REPAIR' ? '进入维修' : '验收通过' }}结果待核对，空间实时状态以预约系统为准。{{ order.lastSyncError }}</p>
      <p v-if="order.syncStatus === 'REJECTED'" class="form-error">操作已明确拒绝，工单保持原状态。{{ order.lastSyncError }}。核对只读取已存在的处理结果。</p>
      <p v-if="order.lastSyncedAt" class="muted">最近核对 {{ beijingTime(order.lastSyncedAt) }} · {{ order.maintenanceBlocked ? '空间仍有维修限制' : '本次核对空间无维修限制' }}，实时可用性请查看空间。</p>
      <RepairOrderHistory :order-id="order.id" :key="order.id + order.updatedAt" />
      <div class="button-row">
        <RouterLink v-if="!admin || session.has('resource.read',order.roomId)" :to="`${admin ? '/admin' : '/student'}/rooms/${order.roomId}`" class="btn ghost">查看空间</RouterLink>
        <ElButton v-for="action in order.allowedActions" :key="action" type="primary" :disabled="busy || loading"
          @click="choose(order, action)">{{ repairActionLabel(order,action) }}</ElButton>
      </div>
    </section>
    <ElPagination v-if="total" v-model:current-page="page" :total="total" :page-size="20" :disabled="busy || loading" layout="prev,pager,next,total" @current-change="load" />
    <RepairActionDialog v-if="confirmation" :order="confirmation.order" :action="confirmation.action"
      @close="confirmation = null" @saved="finish" @failed="finish" />
  </main>
</template>

<style scoped>
.repair-card { margin-top: 20px; }
.repair-description { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.8; margin: 16px 0; }
</style>
