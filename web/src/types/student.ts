import type { Id } from './api'

export interface Student {
  id: Id; accountId: Id; loginName: string; name: string; departmentId: Id; departmentName: string; email: string
  qualificationStatus: 'ENABLED' | 'DISABLED'; disabledAt: string | null; mustChangePassword: boolean; createdAt: string; updatedAt: string
}
export interface StudentCreateInput { loginName: string; name: string; departmentId: Id; email: string; initialPassword: string }
export interface StudentQuery { pageNo?: number; pageSize?: number; keyword?: string; departmentId?: Id; qualificationStatus?: Student['qualificationStatus'] }
export interface ManualResetInput { identityVerified: boolean; reason: string; temporaryPassword: string }
export interface ManualResetResult { student: Student; loginRequired: true }
