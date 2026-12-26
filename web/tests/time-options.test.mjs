import test from 'node:test'
import assert from 'node:assert/strict'
import { readTimeSelection } from '../src/utils/time-options.ts'

test('batch refresh uses at most two reads and preserves a valid selected interval in one read',async()=>{
  const calls=[]
  const query=async startHour=>{
    calls.push(startHour)
    return {startHours:[9,10,11],endHours:startHour===undefined?[]:[startHour+1,startHour+2],maxSingleHours:2}
  }
  const initial=await readTimeSelection(query,null,null)
  assert.deepEqual(calls,[undefined,9])
  assert.deepEqual([initial.start,initial.end],[9,10])
  calls.length=0
  const prior=await readTimeSelection(query,10,12)
  assert.deepEqual(calls,[10])
  assert.deepEqual([prior.start,prior.end],[10,12])
  calls.length=0
  const changed=await readTimeSelection(query,8,12)
  assert.deepEqual(calls,[8,9])
  assert.deepEqual([changed.start,changed.end],[9,10])
  calls.length=0
  await readTimeSelection(query,NaN,null)
  assert.deepEqual(calls,[undefined,9])
})

test('a fallback consumed during refresh cannot leave a selectable interval',async()=>{
  const result=await readTimeSelection(async startHour=>({startHours:startHour===undefined?[9]:[10],endHours:[],maxSingleHours:2}),null,null)
  assert.deepEqual([result.start,result.end,result.endHours],[null,null,[]])
})

