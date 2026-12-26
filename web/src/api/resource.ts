import { request } from './client'
import type { PageResult } from '@/types/api'
import type { Campus, Building, Floor, Department, Dictionaries, Room, Seat, RoomCreateInput, RoomQuery, StudentRoomQuery, SeatCreateInput, ResourceStatus } from '@/types/resource'

export const campuses = () => request<Campus[]>({url:'/dictionaries/campuses'})
export const buildings = (campusId?: string) => request<Building[]>({url:'/dictionaries/buildings',params:{campusId}})
export const floors = (buildingId?: string) => request<Floor[]>({url:'/dictionaries/floors',params:{buildingId}})
export const departments = () => request<Department[]>({url:'/dictionaries/departments'})
export async function dictionaries(): Promise<Dictionaries> {
  const [campusList,buildingList,floorList,departmentList]=await Promise.all([campuses(),buildings(),floors(),departments()])
  return {campuses:campusList,buildings:buildingList,floors:floorList,departments:departmentList}
}
export const adminRooms = (query: RoomQuery) => request<PageResult<Room>>({url:'/admin/rooms',params:query})
export const adminRoom = (id: string) => request<Room>({url:`/admin/rooms/${id}`})
export const createRoom = (data: RoomCreateInput) => request<Room>({method:'POST',url:'/admin/rooms',data})
export const updateHours = (id: string, data: {openHour?: number; closeHour?: number}) => request<Room>({method:'PATCH',url:`/admin/rooms/${id}/reservation-policy`,data})
export const adminSeats = (id: string, resourceStatus?: ResourceStatus) => request<Seat[]>({url:`/admin/rooms/${id}/seats`,params:{resourceStatus}})
export const createSeat = (id: string, data: SeatCreateInput) => request<Seat>({method:'POST',url:`/admin/rooms/${id}/seats`,data})
export const studentRooms = (query: StudentRoomQuery) => request<Room[]>({url:'/student/rooms',params:query})
export const studentRoom = (id: string) => request<Room>({url:`/student/rooms/${id}`})

export const updateRoomStatus=(id:string,resourceStatus:ResourceStatus)=>request<Room>({method:'PATCH',url:`/admin/rooms/${id}/status`,data:{resourceStatus}})
export const updateSeatStatus=(id:string,resourceStatus:ResourceStatus)=>request<Seat>({method:'PATCH',url:`/admin/seats/${id}/status`,data:{resourceStatus}})
