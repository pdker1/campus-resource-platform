<script setup lang="ts">
import { ref } from 'vue'
import { repairOrder } from '@/api/workflow'
import type { RepairEvent } from '@/types/workflow'
import { feedback } from '@/utils/auth-feedback'
import { beijingTime } from '@/utils/reservation'

const props = defineProps<{ orderId: string }>()
const events = ref<RepairEvent[]>([]), error = ref(''), loading = ref(false)
const labels: Record<string, string> = {
  CREATED: '提交报修', ASSIGNMENT: '派单', START_REQUESTED: '申请进入维修', COMPLETION: '提交完工',
  ACCEPTANCE_REQUESTED: '提交验收', M1_CONFIRMED: '预约系统确认', ESCALATION: '超时升级', EVALUATION: '提交评价',
}
const results: Record<string, string> = {REPORTED:'已报修',IN_REPAIR_REQUESTED:'等待预约系统确认',ACCEPTED_REQUESTED:'等待预约系统确认',
  AWAITING_ACCEPTANCE:'完工待验收',IN_REPAIR:'维修中',ACCEPTED:'验收完成',COMPLETION_OVERDUE:'超过完工时限'}
function outcome(code: string) {
  if (code.startsWith('ASSIGNED_TO_')) return `指派给账号 ${code.slice('ASSIGNED_TO_'.length)}`
  if (code.startsWith('RATED_')) return `${code.slice('RATED_'.length)} 星`
  return results[code] ?? code
}
let generation = 0
async function toggle(event: Event) {
  const current = ++generation
  events.value = []; error.value = ''
  if (!(event.currentTarget as HTMLDetailsElement).open) return
  loading.value = true
  try {
    const order = await repairOrder(props.orderId)
    if (current === generation) events.value = order.events || []
  } catch (failure) { if (current === generation) error.value = feedback(failure) }
  finally { if (current === generation) loading.value = false }
}
</script>
<template>
  <details class="repair-history" @toggle="toggle"><summary>查看工单处理记录</summary>
    <p v-if="loading" role="status">正在读取记录…</p><p v-else-if="error" role="alert" class="form-error">{{ error }}</p>
    <ol v-else-if="events.length"><li v-for="event in events" :key="event.id">
      <time :datetime="event.occurredAt">{{ beijingTime(event.occurredAt) }}</time> · {{ labels[event.eventType] || event.eventType }} · {{ event.actorName || event.actorAccountId || '系统' }} · {{ outcome(event.resultCode) }}
      <span v-if="event.comment"> · {{ event.comment }}</span></li></ol><p v-else>暂无已记录的处理事件。</p>
  </details>
</template>
<style scoped>.repair-history { margin: 12px 0; }.repair-history summary { cursor: pointer; }.repair-history li { padding: 4px 0; overflow-wrap: anywhere; }</style>
