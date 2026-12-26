import type { Room, Seat, StudentRoomQuery } from './resource'
export interface Calendar { serverTime: string; availableDates: string[]; maxSingleHours: number }
export interface Interval { usageDate: string; startAt: string; endAt: string; hasPower?: boolean }
export interface TimeOptions { studyRoomId: string | null; seatId: string | null; usageDate: string; startHours: number[]; endHours: number[]; maxSingleHours: number }
export interface SeatAvailability extends Seat { availability: 'FREE' | 'OCCUPIED' | 'UNAVAILABLE' }
export interface SeatMap { room: Room; usageDate: string; startAt: string; endAt: string; seats: SeatAvailability[] }
export interface RoomAvailability { room: Room; freeSeatCount: number; seatCount: number }
export interface AvailabilityQuery extends Interval, StudentRoomQuery {}
export interface Reservation {
  id: string; studentId: string; studyRoomId: string; seatId: string; usageDate: string; startAt: string; endAt: string
  status: 'RESERVED' | 'SIGNED' | 'COMPLETED' | 'CANCELLED'; signedAt: string | null; signInSource: 'MANUAL' | 'AUTO' | null
  cancelledAt: string | null; cancelReason: 'STUDENT' | 'NO_SHOW' | 'RESOURCE_DISABLED' | 'QUALIFICATION_DISABLED' | null
  createdAt: string; updatedAt: string; roomName: string; seatCode: string; locationDescription: string
}
export interface AdminReservation extends Reservation { loginName: string; studentName: string }
export interface CreateReservation { seatId: string; usageDate: string; startAt: string; endAt: string }
export interface Display { studyRoomId: string; name: string; serverTime: string; date: string; code: string | null; message: string }
export interface Restriction { isSuspended: boolean; suspendedUntil: string | null; activeSuspensionIds: string[] }
