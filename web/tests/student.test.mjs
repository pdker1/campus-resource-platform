import { test } from 'node:test'
import assert from 'node:assert/strict'
import { studentFieldsError } from '../src/utils/student-validation.ts'

test('学生登记字段、邮箱及字符边界校验一致',()=>{
  const value={loginName:'Student-A',name:'测试学生',departmentId:'1',email:'test@example.edu'}
  assert.equal(studentFieldsError(value),'')
  assert.equal(studentFieldsError({...value,loginName:'非数字学号'}),'')
  assert.notEqual(studentFieldsError({...value,email:'invalid'}),'')
  assert.notEqual(studentFieldsError({...value,departmentId:''}),'')
  assert.equal(studentFieldsError({...value,name:'😀'.repeat(50)}),'')
  assert.notEqual(studentFieldsError({...value,name:'😀'.repeat(51)}),'')
})
