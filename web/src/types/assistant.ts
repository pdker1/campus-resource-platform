import type { PageResult } from './api'
import type { Room } from './resource'
import type { Calendar, CreateReservation, Reservation, RoomAvailability, SeatMap } from './reservation'
import type { ApplicationAction, ApplicationInput, ApplicationScope, ClassroomApplication } from './classroom'
import type { CreateRepair, RepairAction, RepairAssignee, RepairOrder, RepairScope } from './workflow'

export type AssistantIntent =
  | 'help' | 'identity' | 'confirm' | 'cancel' | 'retry' | 'clarify' | 'unsupported'
  | 'search_seats' | 'reserve_seat' | 'rebook_seat' | 'cancel_reservation'
  | 'query_history' | 'query_reservations' | 'query_reservation'
  | 'apply_classroom' | 'query_applications' | 'query_application' | 'query_eligible_classrooms'
  | 'create_repair' | 'query_repairs' | 'query_repair' | 'query_assignees'
  | 'classroom_action' | 'repair_action'

export interface AssistantFields {
  date?: string
  startHour?: number
  endHour?: number
  roomId?: string
  seatId?: string
  campus?: string
  building?: string
  floor?: string
  hasPower?: boolean
  id?: string
  title?: string
  description?: string
  purpose?: string
  assigneeAccountId?: string
  rating?: number
  comment?: string
}

export interface AssistantInterpretation {
  intent: string
  action?: string | null
  scope?: string | null
  fields?: AssistantFields | null
  clear?: string[] | null
  clarification?: string | null
}

export type AssistantDraftKind = 'seat' | 'reservation-cancel' | 'classroom' | 'repair' | 'classroom-action' | 'repair-action'
export type AssistantDraftPhase = 'COLLECTING' | 'READY' | 'UNKNOWN'

export type AssistantChoiceField = 'roomId' | 'seatId' | 'id'

export interface AssistantChoice {
  value: string
  label: string
  detail?: string
  field?: AssistantChoiceField
  floorLabel?: string
}

export interface AssistantSeatMapSeat {
  id: string
  seatCode: string
  rowNo: number
  columnNo: number
  hasPower: boolean
  availability: 'FREE' | 'OCCUPIED' | 'UNAVAILABLE'
}

/** 仅用于抽屉展示的紧凑座位图快照，不作为提交参数或模型上下文。 */
export interface AssistantSeatMap {
  roomId: string
  roomName: string
  location?: string
  usageDate: string
  startHour: number
  endHour: number
  hasPower?: boolean
  seats: AssistantSeatMapSeat[]
}

export interface AssistantDraftMeta {
  roomId?: string
  roomName?: string
  seatId?: string
  seatCode?: string
}

export interface AssistantDraft {
  kind: AssistantDraftKind
  action?: string
  rebook?: boolean
  phase: AssistantDraftPhase
  fields: AssistantFields
  choices?: AssistantChoice[]
  meta?: AssistantDraftMeta
  seatMap?: AssistantSeatMap
  args?: Record<string, unknown>
  key?: string
  preview?: string[]
}

export interface AssistantDisplayItem {
  id?: string
  title: string
  detail?: string
  badge?: string
}

export interface AssistantReceipt {
  kind?: AssistantDraftKind
  action?: string
  outcome: 'success' | 'rejected'
  id?: string
  title: string
  message: string
  syncPending?: boolean
  items?: AssistantDisplayItem[]
  errorData?: Record<string, unknown> | null
  at: string
}

export interface AssistantReply {
  text: string
  pending: AssistantDraft | null
  items?: AssistantDisplayItem[]
  uncertain?: boolean
  error?: boolean
  result?: AssistantReceipt | null
}

export interface AssistantStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface AssistantGateway {
  interpret(text: string, context?: string): Promise<AssistantInterpretation>
  roomAvailability(usageDate: string, startAt: string, endAt: string, hasPower?: boolean): Promise<RoomAvailability[]>
  seatMap(roomId: string, usageDate: string, startAt: string, endAt: string, hasPower?: boolean): Promise<SeatMap>
  calendar(): Promise<Calendar>
  history(): Promise<PageResult<Reservation>>
  upcoming(pageNo?: number, pageSize?: number): Promise<PageResult<Reservation>>
  reservation(id: string): Promise<Reservation>
  cancelReservation(id: string): Promise<Reservation>
  eligibleClassrooms(): Promise<Room[]>
  applications(scope: ApplicationScope): Promise<PageResult<ClassroomApplication>>
  application(id: string): Promise<ClassroomApplication>
  repairs(scope: RepairScope): Promise<PageResult<RepairOrder>>
  repair(id: string): Promise<RepairOrder>
  assignees(roomId: string): Promise<PageResult<RepairAssignee>>
  submitSeat(input: CreateReservation, key: string): Promise<Reservation>
  submitClassroom(input: ApplicationInput, key: string): Promise<ClassroomApplication>
  submitRepair(input: CreateRepair, key: string): Promise<RepairOrder>
  submitClassroomAction(id: string, action: ApplicationAction, comment: string): Promise<ClassroomApplication>
  submitRepairAction(id: string, action: RepairAction, data?: { assigneeAccountId: string } | { rating: number; comment: string }): Promise<RepairOrder>
}
