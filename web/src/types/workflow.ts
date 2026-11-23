export type RepairStatus = 'CREATED' | 'IN_REPAIR' | 'AWAITING_ACCEPTANCE' | 'ACCEPTED'
export type RepairAction = 'start' | 'completion' | 'acceptance' | 'sync'

export interface RepairOrder {
  id: string
  roomId: string
  title: string
  description: string
  createdBy: string
  createdByName: string
  status: RepairStatus
  syncStatus: 'CONFIRMED' | 'PENDING' | 'REJECTED'
  pendingTarget: 'IN_REPAIR' | 'ACCEPTED' | null
  lastSyncError: string | null
  m1State: string | null
  maintenanceBlocked: boolean | null
  effectiveResourceStatus: string | null
  lastSyncedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface CreateRepair {
  roomId: string
  title: string
  description: string
}
