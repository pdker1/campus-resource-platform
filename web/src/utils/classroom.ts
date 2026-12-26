import { can } from './permissions.ts'
import type { Identity } from '../types/account.ts'
import type { ApplicationAction, ApplicationStatus, ClassroomApplication } from '../types/classroom.ts'

export const applicationStatus: Record<ApplicationStatus, string> = {
  PENDING_INITIAL: '待初审', PENDING_FINAL: '待终审', CONFIRMING: '待核对占用',
  APPROVED: '已批准', COMPLETED: '已结束', REJECTED: '已驳回', EXPIRED: '已超时撤销',
  WITHDRAWN: '已撤回',
}
export const actionLabel: Record<ApplicationAction, string> = {
  'initial-approval': '初审通过', 'final-approval': '终审通过', rejection: '驳回申请', sync: '核对占用结果',
  withdrawal: '撤回申请',
}
export function attendanceError(count: number, capacity: number): string {
  if (!Number.isInteger(capacity) || capacity < 1) return '这间教室暂无可用的登记容量，请选择其他教室。'
  if (!Number.isInteger(count) || count < 1) return '请输入正整数人数。'
  return count > capacity ? `申请人数不能超过 ${capacity} 人。` : ''
}
export function canReview(identity: Identity | null): boolean {
  return can(identity, 'classroom.review') || can(identity, 'classroom.final-review')
}
export function canCreateApplication(identity: Identity | null): boolean {
  return identity?.classroomApplicationEligible === true && !(identity.accountType === 'STUDENT' && identity.mustChangePassword)
}
export function applicationResult(code: string): string {
  const messages: Record<string, string> = {
    M1_14001: '申请时段已有个人预约', M1_14002: '申请时段已有整室占用',
    M1_14004: '教室当前不可借', M1_14005: '申请资格已失效',
    M1_14006: '所选时段不符合借用条件', M1_11003: '学生须先修改登录密码',
    M1_14007: '申请人数超过教室当前登记座位数', WITHDRAWN: '申请人主动撤回',
    M1_10003: '审批权限或回避条件不满足', DEADLINE_EXCEEDED: '已超过审批截止时间',
    INITIAL_REJECTED: '初审驳回', FINAL_REJECTED: '终审驳回', SOURCE_RELEASED: '本申请的占用已释放',
  }
  return messages[code] ? `${messages[code]}（${code}）` : code
}
export function applicationActions(row: ClassroomApplication, identity: Identity | null, now: number): ApplicationAction[] {
  if (!identity) return []
  const owns = row.applicantAccountId === identity.accountId
  const initial = can(identity, 'classroom.review') &&
    identity.permissionScopes?.['classroom.review']?.roomIds.includes(row.roomId) === true
  const final = can(identity, 'classroom.final-review')
  if (row.syncStatus === 'PENDING') return owns || initial || final ? ['sync'] : []
  if (!(now < Date.parse(row.deadlineAt))) return []
  if (owns) return row.status === 'PENDING_INITIAL' || row.status === 'PENDING_FINAL' ? ['withdrawal'] : []
  if (row.status === 'PENDING_INITIAL' && initial) return ['initial-approval', 'rejection']
  if (row.status === 'PENDING_FINAL' && final && identity.accountId !== row.initialReviewerAccountId) {
    return ['final-approval', 'rejection']
  }
  return []
}
