import { request } from './client'
import type { AccountType, Identity, Session, PasswordResult, MailSummary, MailDetail, OperationLog } from '@/types/account'
import type { PageResult } from '@/types/api'

export const login = (accountType: AccountType, loginName: string, password: string) =>
  request<Session>({ method: 'POST', url: '/auth/sessions', data: { accountType, loginName, password } })
export const me = () => request<Identity>({ url: '/auth/me' })
export const logout = () => request<null>({ method: 'DELETE', url: '/auth/sessions/current' })
export const changePassword = (currentPassword: string, newPassword: string, confirmPassword: string) =>
  request<PasswordResult>({ method: 'POST', url: '/auth/password-changes', data: { currentPassword, newPassword, confirmPassword } })
export const sendRecoveryCode = (accountType: AccountType, loginName: string) =>
  request<null>({ method: 'POST', url: '/auth/password-recovery-codes', data: { accountType, loginName } })
export const resetPassword = (accountType: AccountType, loginName: string, code: string, newPassword: string, confirmPassword: string) =>
  request<PasswordResult>({ method: 'POST', url: '/auth/password-resets', data: { accountType, loginName, code, newPassword, confirmPassword } })
export const listMail = (pageNo: number, pageSize = 20) => request<PageResult<MailSummary>>({ url: '/admin/mock-emails', params: { pageNo, pageSize } })
export const readMail = (id: string) => request<MailDetail>({ url: `/admin/mock-emails/${id}` })
export const listLogs = (pageNo: number, pageSize = 20) => request<PageResult<OperationLog>>({ url: '/admin/operation-logs', params: { pageNo, pageSize } })

export const retryMail = (id: string, reason: string, acceptDuplicateRisk: boolean) =>
  request<MailDetail>({ method: 'POST', url: `/admin/mock-emails/${id}/delivery-retries`, data: { reason, acceptDuplicateRisk } })
