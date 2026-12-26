import test from 'node:test'
import assert from 'node:assert/strict'
import { can, managementLanding } from '../src/utils/permissions.ts'

const identity = { accountType: 'ADMIN', permissions: ['resource.read', 'resource.manage'], permissionScopes: {
  'resource.read': { allRooms: true, roomIds: [] }, 'resource.manage': { allRooms: false, roomIds: ['101'] },
} }
test('a school-wide read capability never widens assigned write capabilities', () => {
  assert.equal(can(identity, 'resource.read', '202'), true)
  assert.equal(can(identity, 'resource.manage', '101'), true)
  assert.equal(can(identity, 'resource.manage', '202'), false)
  assert.equal(can(identity, 'repair.process', '101'), false)
})
test('student, missing grants and revoked sessions have no management navigation', () => {
  assert.equal(can({ ...identity, accountType: 'STUDENT' }, 'resource.read'), false)
  assert.equal(can({ accountType: 'ADMIN' }, 'resource.read'), false)
  assert.equal(managementLanding(identity), '/admin/rooms')
  assert.equal(managementLanding({ ...identity, permissions: [] }), '/admin/no-access')
})
