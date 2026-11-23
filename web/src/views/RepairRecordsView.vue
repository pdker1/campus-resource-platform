<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElButton, ElDialog, ElPagination } from 'element-plus'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/pagination/style/css'
import { repairOrders, processRepair } from '@/api/workflow'
import { useSessionStore } from '@/stores/session'
import { useVisiblePolling } from '@/composables/useVisiblePolling'
import { feedback } from '@/utils/auth-feedback'
import { beijingTime } from '@/utils/reservation'
import { nextRepairAction, repairActionLabels, repairStatusLabels } from '@/utils/repair'
import type { RepairAction, RepairOrder } from '@/types/workflow'

const session = useSessionStore()
const admin = computed(() => session.identity?.accountType === 'ADMIN')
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
    const result = await repairOrders(page.value)
    if (current !== generation) return
    items.value = result.items
    total.value = result.total
  } catch (failure) {
    if (current === generation) error.value = feedback(failure)
  } finally {
    if (current === generation) loading.value = false
  }
}

function choose(order: RepairOrder) {
  const action = nextRepairAction(order)
  if (!action || busy.value) return
  if (action === 'sync') void execute(order, action)
  else confirmation.value = { order, action }
}

async function execute(order: RepairOrder, action: RepairAction) {
  if (busy.value) return
  generation++
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    const result = await processRepair(order.id, action)
    confirmation.value = null
    message.value = result.syncStatus === 'PENDING'
      ? '操作意图已保存，预约系统结果待核对，请使用「核对并重试同步」。'
      : `${repairStatusLabels[result.status]}，工单 ${result.id}`
  } catch (failure) {
    confirmation.value = null
    error.value = `${feedback(failure)}；请刷新工单核对结果后继续。`
  } finally {
    busy.value = false
    const actionError = error.value
    await load()
    if (actionError && !error.value) error.value = actionError
  }
}

useVisiblePolling(load)
</script>

<template>
  <main class="page-container auth-page resource-page">
    <div class="account-heading">
      <h1>{{ admin ? '报修与维修工单' : '我的报修' }}</h1>
      <button class="secondary-button" :disabled="loading || busy" @click="load">刷新</button>
    </div>
    <p v-if="admin" class="notice">进入维修会取消该空间全部未结束预约（含已签到），释放座位并通知。完工待验收期间继续保留维修限制，验收通过后解除本工单限制。</p>
    <p v-else class="muted">在空间详情可以提交报修，工单编号可用于核对处理结果。</p>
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
      <p v-if="order.status === 'AWAITING_ACCEPTANCE' && order.syncStatus === 'CONFIRMED'" class="notice">完工已提交，等待管理员验收，维修限制继续生效。</p>
      <p v-if="order.syncStatus === 'PENDING'" class="notice">{{ order.pendingTarget === 'IN_REPAIR' ? '进入维修' : '验收通过' }}结果待核对，空间实时状态以预约系统为准。{{ order.lastSyncError }}</p>
      <p v-if="order.syncStatus === 'REJECTED'" class="form-error">操作已明确拒绝，工单保持原状态。{{ order.lastSyncError }}。核对只读取已存在的处理结果。</p>
      <p v-if="order.lastSyncedAt" class="muted">最近核对 {{ beijingTime(order.lastSyncedAt) }} · {{ order.maintenanceBlocked ? '空间仍有维修限制' : '本次核对空间无维修限制' }}，实时可用性请查看空间。</p>
      <div class="button-row">
        <RouterLink :to="`${admin ? '/admin' : '/student'}/rooms/${order.roomId}`" class="btn ghost">查看空间</RouterLink>
        <ElButton v-if="admin && session.has('repair.process',order.roomId) && nextRepairAction(order)" type="primary" :disabled="busy || loading" @click="choose(order)">{{ order.syncStatus === 'REJECTED' ? '核对处理结果' : repairActionLabels[nextRepairAction(order)!] }}</ElButton>
      </div>
    </section>
    <ElPagination v-if="total" v-model:current-page="page" :total="total" :page-size="20" :disabled="busy || loading" layout="prev,pager,next,total" @current-change="load" />
    <ElDialog :model-value="!!confirmation" title="确认工单操作" width="min(580px,94vw)" :show-close="!busy" :close-on-click-modal="false" :close-on-press-escape="!busy" @update:model-value="value => { if (!value && !busy) confirmation = null }">
      <template v-if="confirmation">
        <p>{{ confirmation.order.title }} · {{ confirmation.order.id }}</p>
        <p v-if="confirmation.action === 'start'" class="notice">进入维修将取消此空间全部未结束预约，包含已签到预约，释放并通知，不记录学生违约。</p>
        <p v-else-if="confirmation.action === 'completion'" class="notice">提交完工后进入待验收，预约系统中的维修限制继续保留。</p>
        <p v-else class="notice">验收通过解除本工单的维修限制，其他维修工单或手动停用仍独立生效，已取消预约保留原状态。</p>
        <ElButton type="primary" :loading="busy" @click="execute(confirmation.order, confirmation.action)">确认{{ repairActionLabels[confirmation.action] }}</ElButton>
        <ElButton :disabled="busy" @click="confirmation = null">取消</ElButton>
      </template>
    </ElDialog>
  </main>
</template>

<style scoped>
.repair-card { margin-top: 20px; }
.repair-description { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.8; margin: 16px 0; }
</style>
