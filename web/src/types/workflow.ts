export type RepairStatus = 'CREATED' | 'ASSIGNED' | 'IN_REPAIR' | 'AWAITING_ACCEPTANCE' | 'ACCEPTED'
export type RepairAction = 'assignment' | 'start' | 'completion' | 'acceptance' | 'sync' | 'evaluation'
export type RepairScope = 'mine' | 'managed' | 'assigned' | 'escalated'
export interface RepairAssignee { accountId: string; name: string }
export interface RepairEvent {
  id: string
  eventType: string
  actorAccountId: string | null
  actorName: string | null
  resultCode: string
  comment: string | null
  occurredAt: string
  recordedAt: string
}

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
  flowVersion: 'LEGACY' | 'DISPATCH_V1'
  assigneeAccountId: string | null
  assigneeName: string | null
  assignedByAccountId: string | null
  assignedByName: string | null
  assignedAt: string | null
  deadlineAt: string | null
  startedAt: string | null
  completedAt: string | null
  acceptedAt: string | null
  escalatedAt: string | null
  escalationRecordedAt: string | null
  rating: number | null
  evaluationComment: string | null
  evaluatedAt: string | null
  allowedActions: RepairAction[]
  events: RepairEvent[] | null
}

export interface CreateRepair {
  roomId: string
  title: string
  description: string
}
