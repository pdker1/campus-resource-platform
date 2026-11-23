import type { Identity } from '../types/account.ts'

export function can(identity: Identity | null, permission: string, roomId?: string): boolean {
  if (identity?.accountType !== 'ADMIN' || !identity.permissions?.includes(permission)) return false
  if (roomId === undefined) return true
  const scope = identity.permissionScopes?.[permission]
  return Boolean(scope && (scope.allRooms || scope.roomIds.includes(roomId)))
}

export function canOpenPage(identity: Identity | null, permission: string, alternative?: string): boolean {
  return can(identity, permission) || Boolean(alternative && can(identity, alternative))
}

export const managementPages = [
  { to: '/admin', icon: 'chart', label: '运营概览', permission: 'statistics.read' },
  { to: '/admin/rooms', icon: 'book', label: '自习资源', permission: 'resource.read' },
  { to: '/admin/repairs', icon: 'settings', label: '报修与维修', permission: 'repair.read', alternative: 'repair.work' },
  { to: '/admin/students', icon: 'people', label: '学生名单', permission: 'student.read' },
  { to: '/admin/reservations', icon: 'calendar', label: '预约管理', permission: 'reservation.read' },
  { to: '/admin/violations', icon: 'shield', label: '违约处理', permission: 'violation.read' },
  { to: '/admin/mock-emails', icon: 'mail', label: '邮件与投递', permission: 'notification.read' },
  { to: '/admin/operation-logs', icon: 'shield', label: '操作记录', permission: 'audit.read' },
  { to: '/admin/settings', icon: 'settings', label: '系统参数', permission: 'system.settings.manage' },
  { to: '/admin/access', icon: 'people', label: '角色与管理账号', permission: 'access.manage' },
]
export function managementLanding(identity: Identity | null): string {
  return managementPages.find(page => canOpenPage(identity, page.permission, page.alternative))?.to || '/admin/no-access'
}
