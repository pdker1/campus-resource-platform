import { request } from './client'
import type { Permission, ManagementRole, ManagementAccount } from '@/types/access'
import type { PageResult } from '@/types/api'

export const permissions = () => request<Permission[]>({ url: '/admin/access/permissions' })
export const roles = () => request<ManagementRole[]>({ url: '/admin/access/roles' })
export const saveRole = (id: string | null, data: { name: string; scopeType: string; permissions: string[]; expectedVersion?: string }) =>
  request<ManagementRole>({ method: id ? 'PUT' : 'POST', url: `/admin/access/roles${id ? '/' + id : ''}`, data })
export const managementAccounts = (pageNo: number) => request<PageResult<ManagementAccount>>({ url: '/admin/access/accounts', params: { pageNo, pageSize: 20 } })
export const createManagementAccount = (data: { loginName: string; email: string; initialPassword: string; roleIds: string[]; roomIds: string[] }) =>
  request<ManagementAccount>({ method: 'POST', url: '/admin/access/accounts', data })
export const assignManagementGrants = (id: string, data: { roleIds: string[]; roomIds: string[]; expectedVersion: string }) =>
  request<ManagementAccount>({ method: 'PUT', url: `/admin/access/accounts/${id}/grants`, data })
