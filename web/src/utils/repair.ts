import type { RepairAction, RepairOrder, RepairStatus } from '../types/workflow'

export const repairStatusLabels: Record<RepairStatus, string> = {
  CREATED: '已报修',
  IN_REPAIR: '维修中',
  AWAITING_ACCEPTANCE: '完工待验收',
  ACCEPTED: '验收完成',
}

export const repairActionLabels: Record<RepairAction, string> = {
  start: '进入维修',
  completion: '提交完工',
  acceptance: '验收通过',
  sync: '核对并重试同步',
}

export function nextRepairAction(order: Pick<RepairOrder, 'status' | 'syncStatus'>): RepairAction | undefined {
  if (order.syncStatus === 'PENDING' || order.syncStatus === 'REJECTED') return 'sync'
  const actions: Partial<Record<RepairStatus, RepairAction>> = {
    CREATED: 'start',
    IN_REPAIR: 'completion',
    AWAITING_ACCEPTANCE: 'acceptance',
  }
  return actions[order.status]
}

export function repairCreationUncertain(error: { status: number | null; resultUncertain: boolean }): boolean {
  return error.resultUncertain || error.status === null || error.status === 502 || error.status === 503 || error.status === 504
}
