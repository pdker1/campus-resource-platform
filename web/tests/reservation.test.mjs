import test from 'node:test'
import assert from 'node:assert/strict'
import { hourInstant, actionWindow, cancellationReason, reservationCreationNotice } from '../src/utils/reservation.ts'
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

const result={roomName:'阅览室',seatCode:'A101',startAt:'2026-11-05T02:00:00.000Z',endAt:'2026-11-05T04:00:00.000Z',cancelReason:null}
test('幂等核对已取消预约时不能提示重新预约成功',()=>{
  const notice=reservationCreationNotice({...result,status:'CANCELLED',cancelReason:'RESOURCE_DISABLED'})
  assert.equal(notice.title,'原预约已取消')
  assert.equal(notice.type,'info')
  assert.match(notice.message,/资源停用或注销/)
  assert.match(notice.message,/未重新保留座位/)
})
test('幂等核对已完成预约时明确没有重复创建',()=>{
  const notice=reservationCreationNotice({...result,status:'COMPLETED'})
  assert.equal(notice.type,'info')
  assert.match(notice.message,/未重复创建预约/)
})
test('已签到预约不再提示学生重复签到',()=>{
  const notice=reservationCreationNotice({...result,status:'SIGNED'})
  assert.equal(notice.title,'预约已签到')
  assert.match(notice.message,/无需重复签到/)
})
test('新预约仍使用成功弹窗并保留座位时段及签到提醒',()=>{
  const notice=reservationCreationNotice({...result,status:'RESERVED'})
  assert.equal(notice.title,'预约成功');assert.equal(notice.type,'success')
  assert.match(notice.message,/A101/);assert.match(notice.message,/10:00/);assert.match(notice.message,/签到窗口/)
})
