import { request } from './client'
import type { PageResult } from '@/types/api'
import type { Room } from '@/types/resource'
import type { ApplicationAction, ApplicationInput, ApplicationScope, ClassroomApplication } from '@/types/classroom'

const applications = '/workflow/classroom-applications'
export const classroomCalendar = () => request<{ serverTime: string; availableDates: string[] }>({ url: '/classroom-booking/calendar' })
export const eligibleClassrooms = () => request<(Room & { registeredSeatCount: number })[]>({ url: '/classroom-booking/rooms' })
export type ClassroomAvailabilityReason = 'PERSONAL_RESERVATION' | 'M2_OCCUPANCY' | 'RESOURCE_UNAVAILABLE'
export const classroomAvailability = (roomId: string, usageDate: string, startAt: string, endAt: string) =>
  request<{ room: Room; available: boolean; reason: ClassroomAvailabilityReason | null }>({
    url: `/classroom-booking/rooms/${encodeURIComponent(roomId)}/availability`, params: { usageDate, startAt, endAt },
  })

export interface ApplicantGrant {
  accountId: string
  accountType: 'STUDENT' | 'ADMIN'
  loginName: string
  name: string | null
  eligible: boolean
  version: string
}
export const applicantGrants = (pageNo: number, keyword: string) => request<PageResult<ApplicantGrant>>({
  url: '/admin/classroom-applicants', params: { pageNo, pageSize: 20, keyword: keyword || undefined },
})
export const setApplicantGrant = (account: ApplicantGrant) => request<ApplicantGrant>({
  url: `/admin/classroom-applicants/${account.accountId}`, method: 'PATCH',
  data: { eligible: !account.eligible, expectedVersion: account.version },
})
export const setRoomBooking = (id: string, enabled: boolean) => request<Room>({
  url: `/admin/rooms/${id}/classroom-booking`, method: 'PATCH', data: { enabled },
})
export const createClassroomApplication = (data: ApplicationInput, key: string) => request<ClassroomApplication>({
  url: applications, method: 'POST', headers: { 'Idempotency-Key': key }, data,
})
export const classroomApplications = (scope: ApplicationScope, pageNo: number) => request<PageResult<ClassroomApplication>>({
  url: applications, params: { scope, pageNo, pageSize: 20 },
})
export const classroomApplication = (id: string) => request<ClassroomApplication>({
  url: `${applications}/${encodeURIComponent(id)}`,
})
export const actOnApplication = (id: string, action: ApplicationAction, comment = '') => request<ClassroomApplication>({
  url: `${applications}/${encodeURIComponent(id)}/${action}`, method: 'POST',
  data: action === 'sync' || action === 'withdrawal' ? undefined : { comment },
})
