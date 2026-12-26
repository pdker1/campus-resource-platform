const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { runtime, ports, readState, sql, requireTestEnvironment } = require('./maintenance-test-env.cjs')

const state = readState()
const origin = `http://127.0.0.1:${ports.web}`
const internalOrigin = `http://127.0.0.1:${ports.m1}`
const results = []

function query(statement) { return sql(state, statement, state.databases.m1) }
function quote(value) { return `'${String(value).replaceAll("'", "''")}'` }
function utc(value) { return value.toISOString().slice(0, 23).replace('T', ' ') }
function day(value) { return new Date(value.getTime() + 8 * 3600000).toISOString().slice(0, 10) }

async function request(route, { token, method = 'GET', body, headers = {}, status = 200, internal = false } = {}) {
  const response = await fetch((internal ? internalOrigin : origin) + route, {
    method, signal: AbortSignal.timeout(15000),
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const payload = await response.json()
  assert.equal(response.status, status, `${method} ${route}: HTTP ${response.status}, code ${payload.code}`)
  if (status < 400) assert.equal(payload.code, 0)
  return payload
}

function passed(description) {
  results.push(description)
  console.log(`PASS ${description}`)
}

async function login(accountType, loginName, password) {
  return (await request('/api/v1/auth/sessions', { method: 'POST', body: { accountType, loginName, password } })).data.token
}

async function provisionWorker(fixture, admin) {
  const role = (await request('/api/v1/admin/access/roles', { token: admin, method: 'POST', status: 201,
    body: { name: `维修人员 ${fixture.marker}`, scopeType: 'ASSIGNED_ROOMS', permissions: ['resource.read','repair.work'] } })).data
  const loginName = fixture.marker + '-worker', password = 'Wrk3-' + crypto.randomBytes(15).toString('hex')
  const account = (await request('/api/v1/admin/access/accounts', { token: admin, method: 'POST', status: 201,
    body: { loginName, email: loginName + '@example.invalid', initialPassword: password, roleIds: [role.id], roomIds: [fixture.roomId] } })).data
  return { id: account.id, loginName, password, token: await login('ADMIN', loginName, password) }
}

async function assignWorker(orderId, worker, admin) {
  const assigned = (await request(`/api/v1/workflow/repairs/${orderId}/assignment`, { token: admin, method: 'POST',
    body: { assigneeAccountId: worker.id } })).data
  assert.equal(assigned.status, 'ASSIGNED')
  assert.equal(assigned.assigneeAccountId, worker.id)
}

async function waitForFixtureWindow() {
  const remaining = 3600000 - Date.now() % 3600000
  if (remaining < 60000) await delay(remaining + 1000)
}

function createFixture(now) {
  const marker = `maint-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`
  const password = crypto.randomBytes(12).toString('base64url')
  const salt = crypto.randomBytes(16)
  const hash = `pbkdf2-sha256$600000$${salt.toString('base64')}$${crypto.pbkdf2Sync(password, salt, 600000, 32, 'sha256').toString('base64')}`
  const hour = new Date(Math.floor(now.getTime() / 3600000) * 3600000)
  const end = new Date(hour.getTime() + 3600000)
  const data = query(`
    SET time_zone='+00:00';
    START TRANSACTION;
    INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password)
      VALUES ('ADMIN',${quote(marker + '-a')},${quote(marker + '-a@example.invalid')},${quote(hash)},0);
    SET @admin=LAST_INSERT_ID();
    INSERT INTO management_account_role(account_id,role_id) SELECT @admin,id FROM management_role WHERE code='SYSTEM_ADMIN';
    INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password)
      VALUES ('STUDENT',${quote(marker + '-s')},${quote(marker + '-s@example.invalid')},${quote(hash)},0);
    SET @account=LAST_INSERT_ID();
    INSERT INTO student_profile(account_id,name,department_id) VALUES(@account,'维修联调学生',(SELECT MIN(id) FROM department));
    SET @student=LAST_INSERT_ID();
    INSERT INTO study_room(name,room_type,building_floor_id,location_description,open_hour,close_hour,resource_status)
      VALUES (${quote(marker)},'PUBLIC',(SELECT MIN(id) FROM building_floor),'隔离环境维修验收',0,24,'ENABLED');
    SET @room=LAST_INSERT_ID();
    INSERT INTO seat(study_room_id,seat_code,row_no,column_no,has_power) VALUES(@room,'A101',1,1,1);
    SET @signedSeat=LAST_INSERT_ID();
    INSERT INTO seat(study_room_id,seat_code,row_no,column_no,has_power) VALUES(@room,'A102',1,2,0);
    SET @futureSeat=LAST_INSERT_ID();
    INSERT INTO reservation(student_id,study_room_id,seat_id,usage_date,start_at,end_at,status,signed_at,sign_in_source,request_key_hash,request_payload_hash)
      VALUES(@student,@room,@signedSeat,${quote(day(hour))},${quote(utc(hour))},${quote(utc(end))},'SIGNED',${quote(utc(hour))},'MANUAL',UNHEX(SHA2(${quote(marker)},256)),UNHEX(SHA2(${quote(marker + '-payload')},256)));
    SET @signedReservation=LAST_INSERT_ID();
    INSERT INTO reservation_slot(reservation_id,student_id,seat_id,slot_start_at)
      VALUES(@signedReservation,@student,@signedSeat,${quote(utc(hour))});
    COMMIT;
    SELECT JSON_OBJECT('roomId',CAST(@room AS CHAR),'studentId',CAST(@student AS CHAR),
      'accountId',CAST(@account AS CHAR),'futureSeat',CAST(@futureSeat AS CHAR),
      'signedReservation',CAST(@signedReservation AS CHAR));
  `)
  return { ...JSON.parse(data), marker, password, adminLogin: marker + '-a', studentLogin: marker + '-s' }
}

async function main() {
  await requireTestEnvironment(state)
  // The fixture is signed in the current hour. Avoid crossing its end while checking cancellation.
  await waitForFixtureWindow()
  const fixture = createFixture(new Date())
  const admin = await login('ADMIN', fixture.adminLogin, fixture.password)
  const worker = await provisionWorker(fixture, admin)
  const student = await login('STUDENT', fixture.studentLogin, fixture.password)
  const tomorrow = day(new Date(Date.now() + 24 * 3600000))
  const booking = { seatId: fixture.futureSeat, usageDate: tomorrow,
    startAt: new Date(`${tomorrow}T10:00:00+08:00`).toISOString(),
    endAt: new Date(`${tomorrow}T11:00:00+08:00`).toISOString() }
  const bookingKey = crypto.randomUUID()
  const future = (await request('/api/v1/student/reservations', { method: 'POST', token: student,
    body: booking, headers: { 'Idempotency-Key': bookingKey }, status: 201 })).data
  const rooms = await request('/api/v1/student/rooms', { token: student })
  assert.ok(rooms.data.some(room => room.id === fixture.roomId))
  passed('A student sees the enabled room and creates a future reservation through HTTP')

  await request('/api/v1/workflow/repairs', { status: 401 })
  const createBody = { roomId: fixture.roomId, title: '隔离验收报修', description: '由独立M3进程经HTTP写回M1' }
  const createKey = crypto.randomUUID()
  const create = () => request('/api/v1/workflow/repairs', { method: 'POST', token: student,
    body: createBody, headers: { 'Idempotency-Key': createKey }, status: 201 })
  const first = (await create()).data
  assert.equal((await create()).data.id, first.id)
  const action = (id, name) => request(`/api/v1/workflow/repairs/${id}/${name}`, { method: 'POST',
    token: ['start', 'completion'].includes(name) ? worker.token : admin })
  await request(`/api/v1/workflow/repairs/${first.id}/start`, { method: 'POST', token: student, status: 403 })
  const internal = `/internal/v1/rooms/${fixture.roomId}/maintenance-orders/${first.id}`
  for (const headers of [{}, { 'X-Service-Token': 'incorrect' }, { Authorization: `Bearer ${admin}` }]) {
    await request(internal, { method: 'PUT', internal: true, headers, body: { state: 'IN_REPAIR' }, status: 401 })
  }
  assert.equal(query(`SELECT COUNT(*) FROM room_maintenance_source WHERE study_room_id=${fixture.roomId};`), '0')
  passed('Anonymous, student-management, and missing or incorrect service credentials are rejected without writeback')

  await assignWorker(first.id, worker, admin)
  const active = (await action(first.id, 'start')).data
  assert.equal(active.status, 'IN_REPAIR')
  assert.equal(active.syncStatus, 'CONFIRMED')
  assert.equal(active.maintenanceBlocked, true)
  await request('/api/v1/workflow/repairs', { method: 'POST', token: student,
    body: createBody, headers: { 'Idempotency-Key': crypto.randomUUID() }, status: 409 })
  assert.equal((await request('/api/v1/student/rooms', { token: student })).data.some(room => room.id === fixture.roomId), false)
  const rejected = await request('/api/v1/student/reservations', { method: 'POST', token: student,
    body: booking, headers: { 'Idempotency-Key': crypto.randomUUID() }, status: 409 })
  assert.equal(rejected.code, 12004)
  const mapQuery = new URLSearchParams({ usageDate: booking.usageDate, startAt: booking.startAt, endAt: booking.endAt })
  await request(`/api/v1/student/rooms/${fixture.roomId}/seat-map?${mapQuery}`, { token: student, status: 409 })
  assert.equal((await request(`/api/v1/display/rooms/${fixture.roomId}`)).data.code, null)
  passed('Starting M3 repair hides every room seat, rejects direct booking and seat-map access, and removes the display code')

  for (const id of [fixture.signedReservation, future.id]) {
    const record = (await request(`/api/v1/student/reservations/${id}`, { token: student })).data
    assert.equal(record.status, 'CANCELLED')
    assert.equal(record.cancelReason, 'RESOURCE_DISABLED')
  }
  assert.equal(query(`SELECT COUNT(*) FROM reservation WHERE id=${fixture.signedReservation} AND signed_at IS NOT NULL AND sign_in_source='MANUAL';`), '1')
  assert.equal(query(`SELECT COUNT(*) FROM reservation_slot WHERE reservation_id IN (${fixture.signedReservation},${future.id});`), '0')
  assert.equal(query(`SELECT COUNT(*) FROM mock_email WHERE reservation_id IN (${fixture.signedReservation},${future.id}) AND template_code='RESOURCE_CANCELLED';`), '2')
  assert.equal(query(`SELECT COUNT(*) FROM violation_record WHERE student_id=${fixture.studentId};`), '0')
  await action(first.id, 'start')
  await request(internal, { internal: true, method: 'PUT', headers: { 'X-Service-Token': state.serviceToken }, body: { state: 'IN_REPAIR' } })
  assert.equal(query(`SELECT COUNT(*) FROM room_maintenance_source WHERE work_order_id=${quote(first.id)};`), '1')
  assert.equal(query(`SELECT COUNT(*) FROM mock_email WHERE reservation_id IN (${fixture.signedReservation},${future.id}) AND template_code='RESOURCE_CANCELLED';`), '2')
  passed('Signed and future reservations are cancelled once, slots released, sign-in preserved, two notifications created, and no violation recorded')

  const second = (await request('/api/v1/workflow/repairs', { method: 'POST', token: admin,
    body: createBody, headers: { 'Idempotency-Key': crypto.randomUUID() }, status: 201 })).data
  await assignWorker(second.id, worker, admin)
  await action(second.id, 'start')
  await action(first.id, 'completion')
  assert.equal((await request(internal, { internal: true, headers: { 'X-Service-Token': state.serviceToken } })).data.maintenanceBlocked, true)
  assert.equal((await action(first.id, 'acceptance')).data.maintenanceBlocked, true)
  await action(second.id, 'completion')
  assert.equal((await action(second.id, 'acceptance')).data.maintenanceBlocked, false)
  assert.ok((await request('/api/v1/student/rooms', { token: student })).data.some(room => room.id === fixture.roomId))
  assert.equal((await request(`/api/v1/student/reservations/${future.id}`, { token: student })).data.status, 'CANCELLED')
  const delayed = await request(internal, { internal: true, method: 'PUT', headers: { 'X-Service-Token': state.serviceToken }, body: { state: 'IN_REPAIR' } })
  assert.equal(delayed.data.state, 'ACCEPTED')
  assert.equal(delayed.data.maintenanceBlocked, false)
  passed('Completion keeps the block, both repair acceptances are required to restore access, and a delayed retry cannot reopen an accepted order')

  const third = (await request('/api/v1/workflow/repairs', { method: 'POST', token: admin,
    body: createBody, headers: { 'Idempotency-Key': crypto.randomUUID() }, status: 201 })).data
  await assignWorker(third.id, worker, admin)
  await action(third.id, 'start')
  await request(`/api/v1/admin/rooms/${fixture.roomId}/status`, { method: 'PATCH', token: admin, body: { resourceStatus: 'DISABLED' } })
  await action(third.id, 'completion')
  const accepted = (await action(third.id, 'acceptance')).data
  assert.equal(accepted.maintenanceBlocked, false)
  assert.equal(accepted.effectiveResourceStatus, 'DISABLED')
  const room = (await request(`/api/v1/admin/rooms/${fixture.roomId}`, { token: admin })).data
  assert.equal(room.resourceStatus, 'DISABLED')
  assert.equal(room.effectiveResourceStatus, 'DISABLED')
  passed('Accepting repairs preserves a separate manual room disable')

  await waitForFixtureWindow()
  const archivedFixture = createFixture(new Date())
  const archivedBody = { ...createBody, roomId: archivedFixture.roomId, title: '归档冲突验收' }
  const rejectedOrder = (await request('/api/v1/workflow/repairs', { method: 'POST', token: admin,
    body: archivedBody, headers: { 'Idempotency-Key': crypto.randomUUID() }, status: 201 })).data
  const archiveWorker = await provisionWorker(archivedFixture, admin)
  await assignWorker(rejectedOrder.id, archiveWorker, admin)
  await request(`/api/v1/admin/rooms/${archivedFixture.roomId}/status`, { method: 'PATCH', token: admin, body: { resourceStatus: 'ARCHIVED' } })
  await request('/api/v1/workflow/repairs', { method: 'POST', token: admin,
    body: archivedBody, headers: { 'Idempotency-Key': crypto.randomUUID() }, status: 409 })
  for (const name of ['start', 'sync']) {
    const denied = await request(`/api/v1/workflow/repairs/${rejectedOrder.id}/${name}`, { method: 'POST', token: name === 'start' ? archiveWorker.token : admin, status: 409 })
    assert.equal(denied.data.syncStatus, 'REJECTED')
  }
  assert.equal(query(`SELECT COUNT(*) FROM room_maintenance_source WHERE work_order_id=${quote(rejectedOrder.id)};`), '0')
  await request(`/internal/v1/rooms/${archivedFixture.roomId}/maintenance-orders/${rejectedOrder.id}`, {
    internal: true, method: 'PUT', headers: { 'X-Service-Token': state.serviceToken }, body: { state: 'ACCEPTED' } })
  assert.equal((await action(rejectedOrder.id, 'sync')).data.syncStatus, 'CONFIRMED')
  passed('Archived-room business rejection stays REJECTED during read-only reconciliation and clears when M1 confirms the accepted terminal state')

  const report = { executedAt: new Date().toISOString(), origin, checks: results,
    fixture: { roomId: fixture.roomId, signedReservationId: fixture.signedReservation, futureReservationId: future.id,
      repairIds: [first.id, second.id, third.id], adminLogin: fixture.adminLogin, studentLogin: fixture.studentLogin } }
  fs.writeFileSync(path.join(runtime, 'network-verification.json'), JSON.stringify(report, null, 2))
  fs.writeFileSync(path.join(runtime, 'manual-test-accounts.json'), JSON.stringify({ origin,
    admin: { loginName: fixture.adminLogin, password: fixture.password },
    worker: { loginName: worker.loginName, password: worker.password },
    student: { loginName: fixture.studentLogin, password: fixture.password },
    roomId: fixture.roomId, note: 'Only for this isolated test database. The verified room remains manually disabled.' }, null, 2), { mode: 0o600 })
  console.log(`Network verification passed. Report ${path.join(runtime, 'network-verification.json')}`)
  console.log(`Manual test credentials ${path.join(runtime, 'manual-test-accounts.json')}`)
}

module.exports = { createFixture, waitForFixtureWindow, provisionWorker, assignWorker }

if (require.main === module) main().catch(error => { console.error(error.stack); process.exitCode = 1 })
