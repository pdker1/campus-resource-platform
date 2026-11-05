import type { Id } from './api'

export type AccountType = 'STUDENT' | 'ADMIN'
export interface Identity {
  accountId: Id
  accountType: AccountType
  loginName: string
  email: string
  mustChangePassword: boolean
  studentId: Id | null
  name: string | null
  departmentId: Id | null
  departmentName: string | null
  qualificationStatus: 'ENABLED' | 'DISABLED' | null
}
export interface Session { token: string; tokenType: 'Bearer'; identity: Identity }
export interface PasswordResult { passwordChanged: boolean; loginRequired: boolean }
export interface MailSummary {
  id: Id; recipientAccountId: Id; recipientEmail: string; reservationId: Id | null
  templateCode: string; subject: string; occurredAt: string; createdAt: string
}
export interface MailDetail extends MailSummary { body: string }
export interface OperationLog {
  id: Id; operatorAccountId: Id; operationSource: string; actionType: string
  objectType: string; objectId: Id; objectLabel: string; reason: string | null
  details: Record<string, unknown> | null; resultStatus: string; occurredAt: string; createdAt: string
}
