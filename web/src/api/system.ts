import { request } from './client'
import type { ReservationPolicy } from '@/types/system'

export const reservationPolicy = () => request<ReservationPolicy>({ url: '/admin/system/reservation-policy' })
export const updateReservationPolicy = (maxSingleHours: number, expectedVersion: string) =>
  request<ReservationPolicy>({ url: '/admin/system/reservation-policy', method: 'PATCH', data: { maxSingleHours, expectedVersion } })
