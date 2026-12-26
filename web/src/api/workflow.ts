import { request } from './client'
import type { PageResult } from '@/types/api'
import type { CreateRepair, RepairAction, RepairAssignee, RepairOrder, RepairScope } from '@/types/workflow'

const path = '/workflow/repairs'

export const createRepair = (input: CreateRepair, key: string) => request<RepairOrder>({
  url: path,
  method: 'POST',
  headers: { 'Idempotency-Key': key },
  data: input,
})

export const repairOrders = (scope: RepairScope, pageNo = 1) => request<PageResult<RepairOrder>>({
  url: path,
  params: { scope, pageNo, pageSize: 20 },
})

export const repairOrder = (id: string) => request<RepairOrder>({ url: `${path}/${encodeURIComponent(id)}` })

export const repairAssignees = (roomId: string, pageNo: number, keyword: string) => request<PageResult<RepairAssignee>>({
  url: `/admin/rooms/${encodeURIComponent(roomId)}/repair-assignees`,
  params: { pageNo, pageSize: 20, keyword: keyword || undefined },
})

export const processRepair = (id: string, action: RepairAction, data?: { assigneeAccountId: string } | { rating: number; comment: string }) => request<RepairOrder>({
  url: `${path}/${encodeURIComponent(id)}/${action}`,
  method: 'POST',
  data,
})
