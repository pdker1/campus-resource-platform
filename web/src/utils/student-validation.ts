import { characterLength } from './password-validation.ts'

export function studentFieldsError(input: {loginName:string;name:string;departmentId:string;email:string}): string {
  if(!input.loginName.trim() || characterLength(input.loginName)>32) return '学号必填，最多32个字符'
  if(!input.name.trim() || characterLength(input.name)>50) return '姓名必填，最多50个字符'
  if(!input.departmentId) return '请选择所属院系'
  if(characterLength(input.email)>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) return '请填写有效邮箱，最多254个字符'
  return ''
}
