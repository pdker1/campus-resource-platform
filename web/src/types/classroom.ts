export type ApplicationStatus = 'PENDING_INITIAL' | 'PENDING_FINAL' | 'CONFIRMING' | 'APPROVED' | 'COMPLETED' | 'REJECTED' | 'EXPIRED' | 'WITHDRAWN'
export type ApplicationAction = 'initial-approval' | 'final-approval' | 'rejection' | 'sync' | 'withdrawal'
export type ApplicationScope = 'mine' | 'review' | 'pending'

export interface EligibleClassroom {
  id: string
  name: string
  openHour: number
  closeHour: number
  registeredSeatCount: number
}
export interface ApplicationInput {
  roomId: string
  startAt: string
  endAt: string
  purpose?: string
  attendeeCount?: number
}
export interface ClassroomApplication {
  id: string
  roomId: string
  roomName?: string | null
  purpose: string | null
  attendeeCount: number | null
  applicantAccountId: string
  applicantName: string
  startAt: string
  endAt: string
  submittedAt: string
  deadlineAt: string
  status: ApplicationStatus
  syncStatus: 'PENDING' | 'CONFIRMED'
  pendingTarget: 'ACTIVE' | 'RELEASED' | null
  lastSyncError: string | null
  resultCode: string | null
  initialReviewerAccountId: string | null
  initialReviewedAt: string | null
  initialComment: string | null
  finalReviewerAccountId: string | null
  finalReviewedAt: string | null
  finalComment: string | null
  effectiveAt: string | null
  releasedAt: string | null
  createdAt: string
  updatedAt: string
}
