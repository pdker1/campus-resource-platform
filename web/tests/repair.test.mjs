import test from 'node:test'
import assert from 'node:assert/strict'
import { repairActionLabel, repairCreationUncertain, repairEvaluationError, repairScopes } from '../src/utils/repair.ts'

test('own reports, assigned work, managed rooms and the escalation queue have independent navigation', () => {
  const admin = permissions => ({ accountType: 'ADMIN', permissions })
  assert.deepEqual(repairScopes({ accountType: 'STUDENT' }), ['mine'])
  assert.deepEqual(repairScopes(admin([])), ['mine'])
  assert.deepEqual(repairScopes(admin(['repair.work'])), ['assigned', 'mine'])
  assert.deepEqual(repairScopes(admin(['repair.read', 'repair.process'])), ['managed', 'mine'])
  assert.deepEqual(repairScopes(admin(['repair.work', 'repair.read', 'repair.escalation.read'])), ['managed','assigned','escalated','mine'])
})

test('the evaluation accepts one through five stars and at most 500 Unicode characters', () => {
  for (const rating of ['', '0', '6', '1.5']) assert.ok(repairEvaluationError(rating, ''))
  for (const rating of ['1', '2', '3', '4', '5']) assert.equal(repairEvaluationError(rating, ''), '')
  assert.equal(repairEvaluationError('4', '🌻'.repeat(500)), '')
  assert.ok(repairEvaluationError('4', '🌻'.repeat(501)))
})

test('gateway response loss keeps the same creation key while business rejection allows editing', () => {
  for (const status of [null, 502, 503, 504]) assert.equal(repairCreationUncertain({ status, resultUncertain: false }), true)
  for (const status of [400, 403, 404, 409]) assert.equal(repairCreationUncertain({ status, resultUncertain: false }), false)
  assert.equal(repairCreationUncertain({ status: 500, resultUncertain: true }), true)
})

test('permitted actions distinguish selecting another assignee from reconciling an uncertain result', () => {
  assert.equal(repairActionLabel({status:'CREATED'}, 'assignment'), '派单')
  assert.equal(repairActionLabel({status:'ASSIGNED'}, 'assignment'), '重新派单')
  assert.equal(repairActionLabel({syncStatus:'REJECTED'}, 'sync'), '核对处理结果')
  assert.equal(repairActionLabel({syncStatus:'PENDING'}, 'sync'), '核对并重试同步')
})
