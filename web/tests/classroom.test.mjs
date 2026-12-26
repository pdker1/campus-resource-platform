import test from 'node:test'
import assert from 'node:assert/strict'
import { applicationActions, canCreateApplication, canReview } from '../src/utils/classroom.ts'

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
  assert.deepEqual(applicationActions(row, reviewer('1', ['22'], true), now), [])
  const next = { ...row, status: 'PENDING_FINAL', initialReviewerAccountId: '2' }
  assert.deepEqual(applicationActions(next, reviewer('2', ['22'], true), now), [])
  assert.deepEqual(applicationActions(next, reviewer('3', [], true), now), ['final-approval', 'rejection'])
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
