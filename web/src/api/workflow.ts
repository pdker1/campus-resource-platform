import { request } from './client'
import type { PageResult } from '@/types/api'
import type { CreateRepair, RepairAction, RepairOrder } from '@/types/workflow'

const path = '/workflow/repairs'

export const createRepair = (input: CreateRepair, key: string) => request<RepairOrder>({
  url: path,
  method: 'POST',
  headers: { 'Idempotency-Key': key },
  data: input,
})

export const repairOrders = (pageNo = 1) => request<PageResult<RepairOrder>>({
  url: path,
  params: { pageNo, pageSize: 20 },
})

export const processRepair = (id: string, action: RepairAction) => request<RepairOrder>({
  url: `${path}/${encodeURIComponent(id)}/${action}`,
  method: 'POST',
})
