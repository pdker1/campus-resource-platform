import {request} from './client'
import type {PageResult} from '@/types/api'
import type {Violation,AdminViolation,Suspension} from '@/types/violation'
import type {Restriction} from '@/types/reservation'
export const myViolations=(params:{pageNo:number;pageSize:number;revoked?:boolean})=>request<PageResult<Violation>>({url:'/student/violations',params})
export const adminViolations=(params:{pageNo:number;pageSize:number;revoked?:boolean;studentId?:string})=>request<PageResult<AdminViolation>>({url:'/admin/violations',params})
export const suspensions=(studentId:string|null,pageNo:number)=>request<PageResult<Suspension>>({url:studentId?`/admin/students/${studentId}/reservation-suspensions`:'/student/reservation-suspensions',params:{pageNo,pageSize:20}})
export const studentRestriction=(id:string)=>request<Restriction>({url:`/admin/students/${id}/reservation-restriction`})
export const revokeViolation=(id:string,reason:string)=>request<Violation>({url:`/admin/violations/${id}/revocations`,method:'POST',data:{reason}})
