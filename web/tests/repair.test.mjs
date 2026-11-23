import test from 'node:test'
import assert from 'node:assert/strict'
import { nextRepairAction, repairCreationUncertain } from '../src/utils/repair.ts'

test('pending maintenance commands offer reconciliation before advancing the work order', () => {
  for (const status of ['CREATED', 'IN_REPAIR', 'AWAITING_ACCEPTANCE', 'ACCEPTED']) {
    assert.equal(nextRepairAction({ status, syncStatus: 'PENDING' }), 'sync')
  }
})

test('completion keeps the work order awaiting acceptance and terminal orders have no reopening action', () => {
  assert.equal(nextRepairAction({ status: 'CREATED', syncStatus: 'CONFIRMED' }), 'start')
  assert.equal(nextRepairAction({ status: 'IN_REPAIR', syncStatus: 'CONFIRMED' }), 'completion')
  assert.equal(nextRepairAction({ status: 'AWAITING_ACCEPTANCE', syncStatus: 'CONFIRMED' }), 'acceptance')
  assert.equal(nextRepairAction({ status: 'ACCEPTED', syncStatus: 'CONFIRMED' }), undefined)
})

test('gateway response loss keeps the same creation key while business rejection allows editing', () => {
  for (const status of [null, 502, 503, 504]) assert.equal(repairCreationUncertain({ status, resultUncertain: false }), true)
  for (const status of [400, 403, 404, 409]) assert.equal(repairCreationUncertain({ status, resultUncertain: false }), false)
  assert.equal(repairCreationUncertain({ status: 500, resultUncertain: true }), true)
})

test('a rejected command offers result inspection without advancing the order', () => {
  assert.equal(nextRepairAction({ status: 'CREATED', syncStatus: 'REJECTED' }), 'sync')
})
