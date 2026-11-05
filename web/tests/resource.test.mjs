import { test } from 'node:test'
import assert from 'node:assert/strict'
import { publicSeatCode, hourLabel } from '../src/utils/resource.ts'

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
