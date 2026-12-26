import { test } from 'node:test'
import assert from 'node:assert/strict'
import { publicSeatCode, hourLabel, effectiveRoomStatus, roomAvailabilityLabel } from '../src/utils/resource.ts'
import { roomDisplayName } from '../src/utils/presentation.ts'

test('空间显示名称始终携带实际楼层，已有楼层不重复追加',()=>{
  assert.equal(roomDisplayName({name:'理科图书馆 · 静思阅览室',floorLabel:'3F'}),'理科图书馆 · 静思阅览室 · 3F')
  assert.equal(roomDisplayName({name:'文科图书馆 · 博雅自习室 · 1F',floorLabel:'1F'}),'文科图书馆 · 博雅自习室 · 1F')
  assert.equal(roomDisplayName({name:'计算机学院 · 求索实验室',floorLabel:'2F'}),'计算机学院 · 求索实验室 · 2F')
  assert.equal(roomDisplayName({name:'未提供楼层的空间',floorLabel:null}),'未提供楼层的空间')
})

test('同一位置根据楼层显示不同公共座位编号',()=>{
  assert.equal(publicSeatCode('1F',1,1),'A101')
  assert.equal(publicSeatCode('2F',1,1),'A201')
  assert.equal(publicSeatCode('3F',1,1),'A301')
  assert.equal(publicSeatCode('2F',2,3),'B203')
})
test('公共座位编号边界和24点展示',()=>{
  assert.equal(publicSeatCode('9F',26,99),'Z999')
  assert.equal(publicSeatCode('2F',27,1),null)
  assert.equal(publicSeatCode('2F',1,100),null)
  assert.equal(publicSeatCode(null,1,1),null)
  assert.equal(publicSeatCode('B1',1,1),null)
  assert.equal(hourLabel(24),'24:00')
})

test('room maintenance remains unavailable independently of the manual resource setting', () => {
  const maintained = { resourceStatus: 'ENABLED', maintenanceBlocked: true, effectiveResourceStatus: 'DISABLED' }
  assert.equal(effectiveRoomStatus(maintained), 'DISABLED')
  assert.equal(roomAvailabilityLabel(maintained), '维修中 · 实际不可预约')
  assert.equal(roomAvailabilityLabel({ resourceStatus: 'DISABLED', maintenanceBlocked: true }), '维修中 · 实际不可预约')
  assert.equal(roomAvailabilityLabel({ resourceStatus: 'DISABLED', maintenanceBlocked: false }), '人工停用 · 实际不可预约')
  assert.equal(roomAvailabilityLabel({ resourceStatus: 'ARCHIVED', maintenanceBlocked: true }), '已注销')
})
