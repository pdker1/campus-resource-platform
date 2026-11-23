import type { Id } from './api'

export type ResourceStatus = 'ENABLED' | 'DISABLED' | 'ARCHIVED'
export interface Campus { id: Id; name: string }
export interface Building { id: Id; campusId: Id; name: string }
export interface Floor { id: Id; buildingId: Id; floorLabel: string }
export interface Department { id: Id; name: string }
export interface Dictionaries { campuses: Campus[]; buildings: Building[]; floors: Floor[]; departments: Department[] }
export interface Room {
  classroomBookingEnabled?: boolean
  id: Id; name: string; roomType: 'PUBLIC' | 'DEPARTMENT'; buildingFloorId: Id; departmentId: Id | null
  locationDescription: string; openHour: number; closeHour: number; resourceStatus: ResourceStatus
  maintenanceBlocked?: boolean; effectiveResourceStatus?: ResourceStatus
  archivedAt: string | null; createdAt: string; updatedAt: string; campusId: Id | null; campusName: string | null
  buildingId: Id | null; buildingName: string | null; floorLabel: string | null; departmentName: string | null
}
export interface Seat {
  id: Id; studyRoomId: Id; seatCode: string; rowNo: number; columnNo: number; hasPower: boolean
  resourceStatus: ResourceStatus; archivedAt: string | null; createdAt: string; updatedAt: string
}
export interface RoomCreateInput {
  name: string; roomType: Room['roomType']; locationDescription: string; buildingFloorId: Id; departmentId?: Id; openHour: number; closeHour: number
}
export interface RoomQuery { pageNo?: number; pageSize?: number; keyword?: string; roomType?: Room['roomType']; campusId?: Id; buildingId?: Id; buildingFloorId?: Id; departmentId?: Id; resourceStatus?: ResourceStatus }
export interface StudentRoomQuery { campusId?: Id; buildingId?: Id; buildingFloorId?: Id; studyRoomId?: Id }
export interface SeatCreateInput { rowNo: number; columnNo: number; hasPower: boolean; seatCode?: string }
