import { request, CSV_IMPORT_TIMEOUT } from './client'
import type { PageResult } from '@/types/api'
import type { Student, StudentQuery, StudentCreateInput, ManualResetInput, ManualResetResult } from '@/types/student'

export const students = (params: StudentQuery) => request<PageResult<Student>>({url:'/admin/students',params})
export const student = (id: string) => request<Student>({url:`/admin/students/${id}`})
export const createStudent = (data: StudentCreateInput) => request<Student>({method:'POST',url:'/admin/students',data})
export const resetStudentPassword = (id: string,data: ManualResetInput) => request<ManualResetResult>({method:'POST',url:`/admin/students/${id}/password-resets`,data})
export function importStudents(file: File,initialPassword: string) {
  const data=new FormData();data.append('file',file);data.append('initialPassword',initialPassword)
  return request<{importedCount:number}>({method:'POST',url:'/admin/student-imports',data,timeout:CSV_IMPORT_TIMEOUT})
}

export const disableStudent=(id:string)=>request<Student>({method:'PATCH',url:`/admin/students/${id}/qualification`,data:{qualificationStatus:'DISABLED'}})
