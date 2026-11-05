import test from 'node:test'
import assert from 'node:assert/strict'
import { hourInstant, actionWindow, cancellationReason } from '../src/utils/reservation.ts'
test('Beijing midnight and 24:00 convert to UTC without browser timezone dependence',()=>{
  assert.equal(hourInstant('2026-11-05',0),'2026-11-04T16:00:00.000Z')
  assert.equal(hourInstant('2026-11-05',24),'2026-11-05T16:00:00.000Z')
})
test('sign-in and cancellation windows use exact boundaries and state',()=>{
  const startAt='2026-11-05T02:00:00.000Z',row={status:'RESERVED',startAt},start=Date.parse(startAt)
  assert.equal(actionWindow(row,start-900001).sign,false)
  assert.equal(actionWindow(row,start-900000).sign,true)
  assert.equal(actionWindow(row,start+899999).sign,true)
  assert.equal(actionWindow(row,start+900000).sign,false)
  assert.equal(actionWindow(row,start).cancel,false)
  assert.equal(actionWindow({status:'SIGNED',startAt},start-1).cancel,true)
  assert.deepEqual(actionWindow({status:'CANCELLED',startAt},start),{cancel:false,sign:false})
})
test('all four cancellation categories retain their distinct meaning',()=>{
  assert.equal(cancellationReason('NO_SHOW'),'未签到超时')
  assert.equal(cancellationReason('QUALIFICATION_DISABLED'),'学生资格停用')
  assert.equal(cancellationReason(null),'—')
})
