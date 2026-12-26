import test from 'node:test'
import assert from 'node:assert/strict'
import { applicationActions, attendanceError, canCreateApplication, canReview } from '../src/utils/classroom.ts'

const now = Date.parse('2026-11-24T01:00:00Z')
const row = { roomId: '22', applicantAccountId: '1', status: 'PENDING_INITIAL', syncStatus: 'CONFIRMED',
  deadlineAt: '2026-11-24T02:00:00Z', initialReviewerAccountId: null }
function reviewer(id, roomIds, final = false) {
  const scopes = { 'classroom.review': { allRooms: false, roomIds } }
  if (final) scopes['classroom.final-review'] = { allRooms: true, roomIds: [] }
  return { accountId: id, accountType: 'ADMIN', permissions: Object.keys(scopes), permissionScopes: scopes }
}
test('初审限授权教室，申请人回避，两级处理人不同', () => {
  assert.deepEqual(applicationActions(row, reviewer('2', ['22']), now), ['initial-approval', 'rejection'])
  assert.deepEqual(applicationActions(row, reviewer('2', ['23']), now), [])
  assert.deepEqual(applicationActions(row, reviewer('1', ['22'], true), now), ['withdrawal'])
  const next = { ...row, status: 'PENDING_FINAL', initialReviewerAccountId: '2' }
  assert.deepEqual(applicationActions(next, reviewer('2', ['22'], true), now), [])
  assert.deepEqual(applicationActions(next, reviewer('3', [], true), now), ['final-approval', 'rejection'])
})
test('仅本人可在截止前撤回待审单，确认占用后不可撤回', () => {
  const me = { accountId: '1', accountType: 'STUDENT' }
  for (const status of ['PENDING_INITIAL', 'PENDING_FINAL']) {
    assert.deepEqual(applicationActions({ ...row, status }, me, now), ['withdrawal'])
    assert.deepEqual(applicationActions({ ...row, status }, me, Date.parse(row.deadlineAt)), [])
    assert.deepEqual(applicationActions({ ...row, status }, { ...me, accountId: '2' }, now), [])
  }
  for (const status of ['CONFIRMING', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'EXPIRED', 'COMPLETED']) {
    assert.deepEqual(applicationActions({ ...row, status }, me, now), [])
  }
})
test('按登记座位校验人数，允许满额并拒绝缺失容量', () => {
  for (const count of [1, 2]) assert.equal(attendanceError(count, 2), '')
  for (const count of ['', 0, -1, 1.5, 3]) assert.ok(attendanceError(count, 2))
  for (const capacity of [0, undefined, null]) assert.ok(attendanceError(1, capacity))
})
test('到截止不再审批，已提交的待核对意图仍可由本人核对', () => {
  assert.deepEqual(applicationActions(row, reviewer('2', ['22']), Date.parse(row.deadlineAt)), [])
  const applicant = { accountId: '1', accountType: 'STUDENT', classroomApplicationEligible: false }
  assert.equal(canReview(applicant), false)
  assert.deepEqual(applicationActions({ ...row, syncStatus: 'PENDING' }, applicant, now), ['sync'])
  assert.deepEqual(applicationActions({ ...row, syncStatus: 'PENDING' }, reviewer('4', ['23']), now), [])
})
test('系统级权限不能代替初审显式分配，待改密的学生只能查既有申请', () => {
  const sys = reviewer('8', [], true)
  sys.permissionScopes['classroom.review'].allRooms = true
  assert.deepEqual(applicationActions(row, sys, now), [])
  const applicant = { accountType: 'STUDENT', classroomApplicationEligible: true, mustChangePassword: true }
  assert.equal(canCreateApplication(applicant), false)
  assert.equal(canCreateApplication({ ...applicant, mustChangePassword: false }), true)
})
