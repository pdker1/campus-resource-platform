import { request } from './client'
import type { PageResult } from '@/types/api'
import type { StudentRoomQuery } from '@/types/resource'
import type { Calendar, Interval, AvailabilityQuery, RoomAvailability, TimeOptions, SeatMap, Reservation, AdminReservation, CreateReservation, Display, Restriction } from '@/types/reservation'
export const calendar=()=>request<Calendar>({url:'/student/reservation-calendar'})
export const availability=(params:AvailabilityQuery)=>request<RoomAvailability[]>({url:'/student/room-availability',params})
export const seatMap=(room:string,params:Interval)=>request<SeatMap>({url:`/student/rooms/${room}/seat-map`,params})
export const timeOptions=(room:string,params:{usageDate:string;startHour?:number;seatId?:string;hasPower?:boolean})=>request<TimeOptions>({url:`/student/rooms/${room}/time-options`,params})
export const roomTimeOptions=(params:StudentRoomQuery & {usageDate:string;startHour?:number;hasPower?:boolean})=>request<TimeOptions>({url:'/student/room-time-options',params})
export const createReservation=(key:string,data:CreateReservation)=>request<Reservation>({url:'/student/reservations',method:'POST',headers:{'Idempotency-Key':key},data})
export const reservations=(params:{pageNo?:number;pageSize?:number;scope?:string;usageDate?:string})=>request<PageResult<Reservation>>({url:'/student/reservations',params})
export const reservation=(id:string)=>request<Reservation>({url:`/student/reservations/${id}`})
export const cancelReservation=(id:string)=>request<Reservation>({url:`/student/reservations/${id}/cancellations`,method:'POST'})
export const signIn=(id:string,code:string)=>request<Reservation>({url:`/student/reservations/${id}/sign-ins`,method:'POST',data:{code}})
export const adminReservations=(params:Record<string,unknown>)=>request<PageResult<AdminReservation>>({url:'/admin/reservations',params})
export const adminReservation=(id:string)=>request<AdminReservation>({url:`/admin/reservations/${id}`})
export const display=(room:string)=>request<Display>({url:`/display/rooms/${room}`})
export const restriction=()=>request<Restriction>({url:'/student/reservation-restriction'})
