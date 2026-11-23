import type { RepairAction, RepairOrder, RepairScope, RepairStatus } from '../types/workflow'
import type { Identity } from '../types/account.ts'
import { can } from './permissions.ts'
import { characterLength } from './password-validation.ts'

export const repairStatusLabels: Record<RepairStatus, string> = {
  CREATED: '已报修',
  ASSIGNED: '已派单',
  IN_REPAIR: '维修中',
  AWAITING_ACCEPTANCE: '完工待验收',
  ACCEPTED: '验收完成',
}

export const repairActionLabels: Record<RepairAction, string> = {
  assignment: '派单',
  start: '进入维修',
  completion: '提交完工',
  acceptance: '验收通过',
  sync: '核对并重试同步',
  evaluation: '评价维修',
}

export const repairScopeLabels: Record<RepairScope, string> = {
  managed: '教室工单', assigned: '指派给我的维修', escalated: '超时升级', mine: '我的报修',
}

export function repairScopes(identity: Identity | null): RepairScope[] {
  const scopes: RepairScope[] = []
  if (can(identity, 'repair.read')) scopes.push('managed')
  if (can(identity, 'repair.work')) scopes.push('assigned')
  if (can(identity, 'repair.escalation.read')) scopes.push('escalated')
  scopes.push('mine')
  return scopes
}

export function repairActionLabel(order: Pick<RepairOrder, 'status' | 'syncStatus'>, action: RepairAction): string {
  if (action === 'assignment' && order.status === 'ASSIGNED') return '重新派单'
  if (action === 'sync' && order.syncStatus === 'REJECTED') return '核对处理结果'
  return repairActionLabels[action]
}

export function repairEvaluationError(rating: string, comment: string): string {
  if (!/^[1-5]$/.test(rating)) return '请选择1至5星的维修评分。'
  return characterLength(comment) > 500 ? '评价说明最多500个字符。' : ''
}

export function repairCreationUncertain(error: { status: number | null; resultUncertain: boolean }): boolean {
  return error.resultUncertain || error.status === null || error.status === 502 || error.status === 503 || error.status === 504
}
