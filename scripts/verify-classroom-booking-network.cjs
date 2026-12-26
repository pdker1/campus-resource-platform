const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { root, runtime, ports, readState, sql, requireTestEnvironment, restartWorkflow } = require('./maintenance-test-env.cjs')

const origin = `http://127.0.0.1:${ports.web}`
const directM1 = `http://127.0.0.1:${ports.m1}`
const applications = '/api/v1/workflow/classroom-applications'
const checks = []
let phase = 'isolated environment gate'

function quote(value) { return `'${String(value).replaceAll("'", "''")}'` }
function password() { return `M2-fixture-${crypto.randomBytes(18).toString('base64url')}` }
function hash(value) {
  const salt = crypto.randomBytes(16)
  return `pbkdf2-sha256$600000$${salt.toString('base64')}$${crypto.pbkdf2Sync(value, salt, 600000, 32, 'sha256').toString('base64')}`
}
function privateFile(file, value) { fs.writeFileSync(file, JSON.stringify(value, null, 2), { mode: 0o600 }) }
function passed(value) { checks.push(value); console.log(`PASS ${value}`) }
function hour(date, value) { return new Date(`${date}T${String(value).padStart(2, '0')}:00:00+08:00`).toISOString() }
function interval(date, start, end) { return { usageDate: date, startAt: hour(date, start), endAt: hour(date, end) } }

async function request(route, { token, method = 'GET', body, headers = {}, status = 200, internal = false } = {}) {
  const response = await fetch((internal ? directM1 : origin) + route, {
    method, signal: AbortSignal.timeout(25000),
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const value = await response.json()
  assert.ok((Array.isArray(status) ? status : [status]).includes(response.status),
    `${method} ${route}: HTTP ${response.status}, business code ${value.code}`)
  if (response.status < 400) assert.equal(value.code, 0, `${method} ${route}: unexpected business error`)
  return { ...value, httpStatus: response.status }
}
async function login(account) {
  const result = await request('/api/v1/auth/sessions', { method: 'POST', body: {
    accountType: account.accountType, loginName: account.loginName, password: account.password,
  } })
  assert.equal(typeof result.data.token, 'string')
  return result.data.token
}

function fixture(state) {
  const marker = `m2-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`
  const actors = Object.fromEntries(['system', 'final', 'applicant', 'peer'].map((name, index) => [name,
    { accountType: index < 2 ? 'ADMIN' : 'STUDENT', loginName: `${marker}-${index}`, password: password() }]))
  const inserts = Object.entries(actors).map(([name, account]) => `
    INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password)
      VALUES(${quote(account.accountType)},${quote(account.loginName)},${quote(account.loginName + '@example.invalid')},${quote(hash(account.password))},0);
    SET @${name}=LAST_INSERT_ID();`).join('\n')
  const ids = JSON.parse(sql(state, `
    SET time_zone='+00:00'; START TRANSACTION;
    ${inserts}
    INSERT INTO management_account_role(account_id,role_id) SELECT @system,id FROM management_role WHERE code='SYSTEM_ADMIN';
    INSERT INTO management_account_role(account_id,role_id) SELECT @final,id FROM management_role WHERE code='SYSTEM_ADMIN';
    INSERT INTO student_profile(account_id,name,department_id) VALUES(@applicant,'M2隔离申请学生',(SELECT MIN(id) FROM department));
    SET @applicantStudent=LAST_INSERT_ID();
    INSERT INTO student_profile(account_id,name,department_id) VALUES(@peer,'M2个人预约对照学生',(SELECT MIN(id) FROM department));
    INSERT INTO study_room(name,room_type,building_floor_id,location_description,open_hour,close_hour,resource_status)
      VALUES(${quote('M2验收教室 A ' + marker)},'PUBLIC',(SELECT MIN(id) FROM building_floor),'整室联动与分配范围验收，默认先关闭整借',0,24,'ENABLED');
    SET @roomA=LAST_INSERT_ID();
    INSERT INTO seat(study_room_id,seat_code,row_no,column_no,has_power) VALUES(@roomA,'A101',1,1,1),(@roomA,'A102',1,2,0);
    SET @seatA=LAST_INSERT_ID();
    INSERT INTO study_room(name,room_type,building_floor_id,location_description,open_hour,close_hour,resource_status)
      VALUES(${quote('M2验收教室 B ' + marker)},'PUBLIC',(SELECT MIN(id) FROM building_floor),'别室与双申请竞争对照',0,24,'ENABLED');
    SET @roomB=LAST_INSERT_ID();
    INSERT INTO seat(study_room_id,seat_code,row_no,column_no,has_power) VALUES(@roomB,'A101',1,1,1),(@roomB,'A102',1,2,0);
    SET @seatB=LAST_INSERT_ID(); COMMIT;
    SELECT JSON_OBJECT('system',CAST(@system AS CHAR),'final',CAST(@final AS CHAR),'applicant',CAST(@applicant AS CHAR),
      'applicantStudentId',CAST(@applicantStudent AS CHAR),'peer',CAST(@peer AS CHAR),'roomA',CAST(@roomA AS CHAR),'roomB',CAST(@roomB AS CHAR),'seatA',CAST(@seatA AS CHAR),'seatB',CAST(@seatB AS CHAR));
  `, state.databases.m1))
  for (const name of Object.keys(actors)) actors[name].id = ids[name]
  return { marker, actors, ...ids }
}

async function main() {
  const state = readState()
  await requireTestEnvironment(state)
  assert.equal(state.databases.m1, 'fudan_reservation_integration')
  assert.equal(state.databases.m3, 'fudan_workflow_integration')
  phase = 'new private fixture'
  const f = fixture(state), record = { createdAt: new Date().toISOString(), origin, actors: f.actors,
    rooms: { A: f.roomA, B: f.roomB }, applications: {} }
  const directory = path.join(runtime, 'm2-runs', f.marker)
  fs.mkdirSync(directory, { recursive: true })
  const save = () => { privateFile(path.join(directory, 'manual-accounts.json'), record); privateFile(path.join(root, '.run/m2-manual-accounts.json'), record) }
  save()
  const tokens = {}
  for (const [name, account] of Object.entries(f.actors)) tokens[name] = await login(account)
  const query = statement => sql(state, statement, state.databases.m1)
  const sourcePath = a => `/internal/v1/rooms/${a.roomId}/classroom-applications/${a.id}`
  const source = (a, status = 200) => request(sourcePath(a), { internal: true, status, headers: { 'X-Service-Token': state.serviceToken } })
  const sourceCount = a => Number(query(`SELECT COUNT(*) FROM classroom_booking_source WHERE application_id=${quote(a.id)} AND state='ACTIVE';`))
  const detail = (a, token = tokens.applicant) => request(`${applications}/${a.id}`, { token })
  // 全校终审人可能已有其他批次的待办，按本轮申请编号核实，不能假定总数或页码。
  const listed = async (a, token, scope = 'pending') => {
    for (let pageNo = 1; ; pageNo++) {
      const { data } = await request(`${applications}?scope=${scope}&pageNo=${pageNo}&pageSize=100`, { token })
      if (data.items.some(item => item.id === a.id)) return true
      if (pageNo * 100 >= data.total) return false
    }
  }
  const action = async (a, name, token, status = 200) => {
    const expected = Array.isArray(status) ? status : [status]
    // NOWAIT decisions may briefly lose the local row to the reconciliation task.
    // Only these same-ID, same-comment idempotent actions are retried, with a finite budget.
    for (let attempt = 0; attempt < 3; attempt++) {
      const value = await request(`${applications}/${a.id}/${name}`, { token, method: 'POST',
        status: [...new Set([...expected, 503])], body: ['sync', 'withdrawal'].includes(name) ? undefined : { comment: '' } })
      if (value.httpStatus !== 503) return value
      if (attempt < 2) await delay(100)
    }
    throw new Error('The same-ID decision remained unavailable after three attempts')
  }
  const access = '/api/v1/admin/access'
  const role = (await request(`${access}/roles`, { token: tokens.system, method: 'POST', status: 201,
    body: { name: `M2教室初审 ${f.marker}`, scopeType: 'ASSIGNED_ROOMS', permissions: ['resource.read', 'classroom.review'] } })).data
  const reviewer = { accountType: 'ADMIN', loginName: `${f.marker}-review`, password: password() }
  const createdReviewer = (await request(`${access}/accounts`, { token: tokens.system, method: 'POST', status: 201,
    body: { loginName: reviewer.loginName, email: `${reviewer.loginName}@example.invalid`, initialPassword: reviewer.password,
      roleIds: [role.id], roomIds: [f.roomA] } })).data
  Object.assign(reviewer, { id: createdReviewer.id, version: createdReviewer.version })
  record.actors.reviewer = reviewer; record.initialRole = role.id; save()
  tokens.reviewer = await login(reviewer)
  const grantVersions = new Map()
  const eligibility = async (account, eligible) => {
    const result = (await request(`/api/v1/admin/classroom-applicants/${account}`, { token: tokens.system, method: 'PATCH',
      body: { eligible, expectedVersion: grantVersions.get(account) || '0' } })).data
    grantVersions.set(account, result.version)
    return result
  }
  const reviewerGrants = async roleIds => {
    const result = (await request(`${access}/accounts/${reviewer.id}/grants`, { token: tokens.system, method: 'PUT',
      body: { roleIds, roomIds: [f.roomA], expectedVersion: reviewer.version } })).data
    reviewer.version = result.version; save()
  }
  const accountView = async accountId => {
    for (let page = 1; ; page++) {
      const result = (await request(`${access}/accounts?pageNo=${page}&pageSize=100`, { token: tokens.final })).data
      const found = result.items.find(account => account.id === accountId)
      if (found) return found
      if (page * 100 >= result.total) throw new Error('The new fixture administrator was not listed')
    }
  }

  phase = 'eligibility and explicit opt-in'
  await request(applications, { status: 401 })
  await request('/api/v1/classroom-booking/calendar', { status: 401 })
  await request('/api/v1/classroom-booking/calendar', { token: tokens.peer, status: 403 })
  await eligibility(f.applicant, true)
  const beforeRooms = (await request('/api/v1/classroom-booking/rooms', { token: tokens.applicant })).data
  assert.equal(beforeRooms.some(room => [f.roomA, f.roomB].includes(room.id)), false)
  for (const room of [f.roomA, f.roomB]) await request(`/api/v1/admin/rooms/${room}/classroom-booking`, {
    token: tokens.system, method: 'PATCH', body: { enabled: true },
  })
  await request(`/api/v1/admin/rooms/${f.roomA}/classroom-booking`, { token: tokens.reviewer, method: 'PATCH', body: { enabled: false }, status: 403 })
  const calendar = (await request('/api/v1/classroom-booking/calendar', { token: tokens.applicant })).data
  assert.equal(calendar.availableDates.length, 7)
  const personalCalendar = (await request('/api/v1/student/reservation-calendar', { token: tokens.peer })).data
  assert.equal(personalCalendar.maxSingleHours, 4, 'The shared isolated environment must start with the restored four-hour policy')
  const date = personalCalendar.availableDates[1]
  assert.ok(date)
  const create = async (room, day, start, end, token = tokens.applicant, key = crypto.randomUUID(), attendeeCount) => {
    const body = { roomId: room, startAt: hour(day, start), endAt: hour(day, end), purpose: '隔离网络验收', attendeeCount }
    const value = (await request(applications, { token, method: 'POST', status: 201, headers: { 'Idempotency-Key': key }, body })).data
    assert.equal(Object.hasOwn(value, 'idempotencyKey'), false)
    assert.equal(Object.hasOwn(value, 'requestHash'), false)
    return { ...value, key, input: body }
  }
  const personal = (seat, start, end, key = crypto.randomUUID(), status = 201) => request('/api/v1/student/reservations', {
    token: tokens.peer, method: 'POST', status, headers: { 'Idempotency-Key': key }, body: { seatId: seat, ...interval(date, start, end) },
  })
  phase = 'withdrawal and attendance'
  const capacity = async () => (await request('/api/v1/classroom-booking/rooms', { token: tokens.applicant }))
    .data.find(room => room.id === f.roomA).registeredSeatCount
  assert.equal(await capacity(), 2)
  const legacy = await create(f.roomA, date, 8, 9)
  assert.equal(legacy.attendeeCount, 1)
  const withCount = (attendeeCount, status, key = crypto.randomUUID()) => request(applications, {
    token: tokens.applicant, method: 'POST', status, headers: { 'Idempotency-Key': key }, body: { ...legacy.input, attendeeCount },
  })
  for (const count of [0, -1, 1.5, '2', null, true, 2147483648, 3]) await withCount(count, 400)
  assert.equal((await withCount(1, 201, legacy.key)).data.id, legacy.id)
  await withCount(2, 409, legacy.key)
  await action(legacy, 'withdrawal', tokens.peer, 404)
  await action(legacy, 'withdrawal', tokens.reviewer, 404)
  assert.equal((await action(legacy, 'withdrawal', tokens.applicant)).data.status, 'WITHDRAWN')
  await action(legacy, 'initial-approval', tokens.reviewer, 409)
  assert.equal(await listed(legacy, tokens.reviewer), false)
  await source(legacy, 404)
  const full = (await withCount(2, 201)).data
  assert.equal(full.attendeeCount, 2)
  await action(full, 'initial-approval', tokens.reviewer)
  for (let n = 0; n < 2; n++) assert.equal((await action(full, 'withdrawal', tokens.applicant)).data.status, 'WITHDRAWN')
  await action(full, 'final-approval', tokens.final, 409)
  const history = (await detail(full)).data
  assert.equal(history.attendeeCount, 2)
  assert.deepEqual(history.events.map(e => e.eventType), ['SUBMITTED', 'INITIAL_REVIEW', 'WITHDRAWN'])
  assert.equal(history.events[2].actorAccountId, full.applicantAccountId)
  assert.equal(await listed(full, tokens.final), false)
  await source(full, 404)
  passed('Both waiting stages allow only owner withdrawal; retries preserve one event and no M1 source. Omitted attendance equals one and invalid or excessive counts fail')

  const extra = (await request(`/api/v1/admin/rooms/${f.roomA}/seats`, { token: tokens.system, method: 'POST',
    status: 201, body: { rowNo: 1, columnNo: 3, hasPower: false } })).data
  assert.equal(await capacity(), 3)
  const shrinking = await create(f.roomA, date, 8, 9, tokens.applicant, crypto.randomUUID(), 3)
  await action(shrinking, 'initial-approval', tokens.reviewer)
  await request(`/api/v1/admin/seats/${extra.id}/status`, { token: tokens.system, method: 'PATCH', body: { resourceStatus: 'ARCHIVED' } })
  assert.equal(await capacity(), 2)
  const refused = (await action(shrinking, 'final-approval', tokens.final, 409)).data
  assert.equal(refused.resultCode, 'M1_14007')
  assert.equal(refused.status, 'REJECTED')
  assert.equal(sourceCount(shrinking), 0)
  passed('Final activation checks the current registered capacity after a seat is archived and leaves no active claim')
  const withdrawalRace = await create(f.roomA, calendar.availableDates[5], 8, 9)
  await action(withdrawalRace, 'initial-approval', tokens.reviewer)
  const outcomes = await Promise.all([
    action(withdrawalRace, 'withdrawal', tokens.applicant, [200, 409]),
    action(withdrawalRace, 'final-approval', tokens.final, [200, 409]),
  ])
  assert.deepEqual(outcomes.map(result => result.httpStatus).sort(), [200, 409])
  const decided = (await detail(withdrawalRace)).data
  const withdrawn = outcomes[0].httpStatus === 200
  assert.equal(decided.status, withdrawn ? 'WITHDRAWN' : 'APPROVED')
  assert.equal(sourceCount(withdrawalRace), withdrawn ? 0 : 1)
  assert.equal(decided.events.filter(e => ['FINAL_REVIEW', 'WITHDRAWN'].includes(e.eventType)).length, 1)
  passed('Concurrent withdrawal and final approval produce one decision with a matching M1 state')
  phase = 'approval and occupancy'
  const far = await create(f.roomA, calendar.availableDates[6], 8, 13)
  assert.equal(far.status, 'PENDING_INITIAL')
  assert.equal(Date.parse(far.deadlineAt), Math.min(Date.parse(far.submittedAt) + 86400000, Date.parse(far.startAt)))
  await action(far, 'initial-approval', tokens.reviewer)
  assert.equal((await action(far, 'final-approval', tokens.final)).data.status, 'APPROVED')
  passed('Explicit applicant grants and per-room opt-in are independent; the seven-day M2 window permits a five-hour application')

  phase = 'three-account approval and complete room projection'
  const active = await create(f.roomA, date, 10, 12)
  const originalReplay = await request(applications, { token: tokens.applicant, method: 'POST', status: 201,
    headers: { 'Idempotency-Key': active.key.toUpperCase() }, body: active.input })
  assert.equal(originalReplay.data.id, active.id)
  await request(applications, { token: tokens.applicant, method: 'POST', status: 409,
    headers: { 'Idempotency-Key': active.key }, body: { ...active.input, purpose: '不同申请内容' } })
  assert.equal(sourceCount(active), 0)
  await request(sourcePath(active), { internal: true, token: tokens.system, status: 401 })
  await request(sourcePath(active), { internal: true, headers: { 'X-Service-Token': 'incorrect-fixture-token' }, status: 401 })
  await request(`${applications}/${active.id}`, { token: tokens.peer, status: [403, 404] })
  const scopedB = await create(f.roomB, date, 8, 9)
  // Even SYSTEM_ADMIN must have a direct room assignment for this first-stage action.
  await action(scopedB, 'initial-approval', tokens.system, 403)
  const systemGrant = await accountView(f.system)
  await request(`${access}/accounts/${f.system}/grants`, { token: tokens.final, method: 'PUT',
    body: { roleIds: systemGrant.roleIds, roomIds: [f.roomB], expectedVersion: systemGrant.version } })
  record.actors.system.roomIds = [f.roomB]; save()
  const systemIdentity = (await request('/api/v1/auth/me', { token: tokens.system })).data
  assert.equal(systemIdentity.permissionScopes['classroom.review'].allRooms, false)
  assert.deepEqual(systemIdentity.permissionScopes['classroom.review'].roomIds, [f.roomB])
  await request(`${applications}/${scopedB.id}`, { token: tokens.reviewer, status: [403, 404] })
  assert.ok((await request(`${applications}?scope=review&pageSize=100`, { token: tokens.reviewer })).data.items.every(a => a.roomId === f.roomA))
  assert.equal((await request(`${applications}?scope=mine`, { token: tokens.peer })).data.total, 0)
  await action(scopedB, 'initial-approval', tokens.reviewer, 403)
  await action(active, 'initial-approval', tokens.applicant, 403)
  await action(active, 'initial-approval', tokens.system, 403)
  await request(`${applications}?scope=pending`, { token: tokens.applicant, status: 403 })
  assert.equal(await listed(active, tokens.reviewer), true)
  assert.equal(await listed(scopedB, tokens.reviewer), false)
  assert.equal(await listed(active, tokens.final), false)
  await action(active, 'initial-approval', tokens.reviewer)
  assert.equal(await listed(active, tokens.reviewer), false)
  assert.equal(await listed(active, tokens.final), true)
  assert.equal(sourceCount(active), 0)
  const approved = (await action(active, 'final-approval', tokens.final)).data
  assert.equal(approved.status, 'APPROVED')
  await action(active, 'withdrawal', tokens.applicant, 409)
  assert.equal(await listed(active, tokens.final), false)
  assert.equal(await listed(active, tokens.reviewer, 'review'), true)
  passed('The same application moves from its assigned initial reviewer to the final reviewer and then leaves both queues while remaining in history')
  assert.ok(Date.parse(approved.effectiveAt) < Date.parse(approved.deadlineAt))
  assert.equal((await source(active)).data.sourceModule, 'M2')
  const eventCount = (await detail(active)).data.events.length
  assert.equal((await action(active, 'final-approval', tokens.final)).data.status, 'APPROVED')
  assert.equal((await detail(active)).data.events.length, eventCount)
  assert.equal(sourceCount(active), 1)
  const search = new URLSearchParams({ ...interval(date, 10, 12), studyRoomId: f.roomA })
  const available = (await request(`/api/v1/student/room-availability?${search}`, { token: tokens.peer })).data
  assert.equal(available.find(row => row.room.id === f.roomA).freeSeatCount, 0)
  const seats = (await request(`/api/v1/student/rooms/${f.roomA}/seat-map?${new URLSearchParams(interval(date, 10, 12))}`, { token: tokens.peer })).data.seats
  assert.ok(seats.length >= 2); assert.ok(seats.every(seat => seat.availability === 'OCCUPIED'))
  assert.equal((await personal(f.seatA, 10, 11, crypto.randomUUID(), 409)).code, 14002)
  const options = (await request(`/api/v1/student/rooms/${f.roomA}/time-options?usageDate=${date}&startHour=10`, { token: tokens.peer })).data
  assert.equal(options.endHours.length, 0)
  await personal(f.seatA, 12, 13)
  await personal(f.seatB, 10, 11)
  passed('Three distinct accounts approve through HTTP; all seats and direct submissions share the half-open room projection without affecting adjacent times or other rooms')

  phase = 'personal conflict protection'
  const reserved = await personal(f.seatA, 14, 18)
  const conflict = await create(f.roomA, date, 15, 17)
  await action(conflict, 'initial-approval', tokens.reviewer)
  const mailsBefore = query(`SELECT COUNT(*) FROM mock_email WHERE reservation_id=${reserved.data.id};`)
  const slotsBefore = query(`SELECT COUNT(*) FROM reservation_slot WHERE reservation_id=${reserved.data.id};`)
  const denial = await action(conflict, 'final-approval', tokens.final, 409)
  assert.equal(denial.data.status, 'REJECTED'); assert.equal(sourceCount(conflict), 0)
  assert.equal((await request(`/api/v1/student/reservations/${reserved.data.id}`, { token: tokens.peer })).data.status, 'RESERVED')
  assert.equal(query(`SELECT COUNT(*) FROM mock_email WHERE reservation_id=${reserved.data.id};`), mailsBefore)
  assert.equal(query(`SELECT COUNT(*) FROM reservation_slot WHERE reservation_id=${reserved.data.id};`), slotsBefore)
  passed('A personal order covering the entire requested subinterval rejects M2 without cancelling, releasing or notifying that personal order')

  phase = 'historical initial approval and live revocation'
  const historical = await create(f.roomA, date, 18, 19)
  await action(historical, 'initial-approval', tokens.reviewer)
  await reviewerGrants([])
  const newReview = await create(f.roomA, date, 19, 20)
  await action(newReview, 'initial-approval', tokens.reviewer, 403)
  assert.equal((await action(historical, 'final-approval', tokens.final)).data.status, 'APPROVED')
  await reviewerGrants([role.id])
  const lostEligibility = await create(f.roomB, date, 14, 15)
  await action(lostEligibility, 'initial-approval', tokens.system)
  await eligibility(f.applicant, false)
  await action(lostEligibility, 'final-approval', tokens.final, [403, 409])
  assert.equal(sourceCount(lostEligibility), 0)
  assert.equal((await request(applications, { token: tokens.applicant, method: 'POST', status: 201,
    headers: { 'Idempotency-Key': active.key }, body: active.input })).data.id, active.id)
  assert.ok((await request(`${applications}?scope=mine&pageSize=100`, { token: tokens.applicant })).data.items.some(a => a.id === active.id))
  await eligibility(f.applicant, true)
  passed('A valid completed initial review survives later reviewer revocation, while new review actions and applicants losing eligibility are blocked')

  phase = 'current final reviewer authorization'
  const revokedFinal = await create(f.roomB, date, 17, 18)
  await action(revokedFinal, 'initial-approval', tokens.system)
  const finalGrant = await accountView(f.final)
  let finalVersion = finalGrant.version
  const setFinalRoles = async roleIds => {
    const value = (await request(`${access}/accounts/${f.final}/grants`, { token: tokens.system, method: 'PUT',
      body: { roleIds, roomIds: finalGrant.roomIds, expectedVersion: finalVersion } })).data
    finalVersion = value.version
  }
  await setFinalRoles([])
  try {
    await action(revokedFinal, 'final-approval', tokens.final, 403)
    assert.equal(sourceCount(revokedFinal), 0)
  } finally { await setFinalRoles(finalGrant.roleIds) }
  passed('Revoking the current final reviewer immediately blocks its existing session without invalidating the pending application')

  phase = 'student password-reset restriction'
  const pendingReset = await create(f.roomB, date, 18, 19)
  await action(pendingReset, 'initial-approval', tokens.system)
  const originalPassword = f.actors.applicant.password, temporaryPassword = password()
  await request(`/api/v1/admin/students/${f.applicantStudentId}/password-resets`, { token: tokens.system, method: 'POST',
    body: { identityVerified: true, reason: '仅对隔离夹具核对M2待改密边界', temporaryPassword } })
  f.actors.applicant.password = temporaryPassword; save()
  tokens.applicant = await login(f.actors.applicant)
  assert.equal((await detail(active)).data.status, 'APPROVED')
  assert.equal((await request(applications, { token: tokens.applicant, method: 'POST', status: 201,
    headers: { 'Idempotency-Key': active.key }, body: active.input })).data.id, active.id)
  await request(applications, { token: tokens.applicant, method: 'POST', status: 403,
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    body: { roomId: f.roomB, startAt: hour(date, 6), endAt: hour(date, 7), purpose: '' } })
  await action(pendingReset, 'final-approval', tokens.final, [403, 409])
  assert.equal(sourceCount(pendingReset), 0); assert.equal(sourceCount(active), 1)
  await request('/api/v1/auth/password-changes', { token: tokens.applicant, method: 'POST',
    body: { currentPassword: temporaryPassword, newPassword: originalPassword, confirmPassword: originalPassword } })
  f.actors.applicant.password = originalPassword; save()
  tokens.applicant = await login(f.actors.applicant)
  assert.equal((await action(active, 'sync', tokens.applicant)).data.status, 'APPROVED')
  passed('A real password reset blocks new student applications and first activation, while old approved history remains and fixture credentials are restored')

  phase = 'review separation and terminal rejection'
  const sameReviewer = await create(f.roomB, date, 15, 16)
  await action(sameReviewer, 'initial-approval', tokens.system)
  await action(sameReviewer, 'final-approval', tokens.system, 403)
  assert.equal(sourceCount(sameReviewer), 0)
  await action(sameReviewer, 'rejection', tokens.final, [200, 409])
  await eligibility(reviewer.id, true)
  const self = await create(f.roomA, date, 7, 8, tokens.reviewer)
  await action(self, 'initial-approval', tokens.reviewer, 403)
  assert.equal(sourceCount(self), 0)
  await eligibility(reviewer.id, false)
  const rejected = await create(f.roomA, date, 8, 9)
  await action(rejected, 'rejection', tokens.reviewer, [200, 409])
  const rejectionDetail = (await detail(rejected)).data
  assert.equal(rejectionDetail.status, 'REJECTED'); assert.ok(rejectionDetail.resultCode)
  await action(rejected, 'initial-approval', tokens.reviewer, [200, 409])
  assert.equal((await detail(rejected)).data.status, 'REJECTED'); assert.equal(sourceCount(rejected), 0)
  assert.equal(await listed(rejected, tokens.reviewer), false)
  const afterRejection = await personal(f.seatA, 8, 9)
  assert.equal(afterRejection.data.status, 'RESERVED')
  assert.equal(sourceCount(active), 1)
  passed('The rejected interval accepts a real personal reservation while another approved M2 source stays active')
  passed('The two approval stages require different reviewers; rejected applications remain terminal under late approval requests')

  phase = 'competing HTTP submissions'
  const race = await create(f.roomA, date, 20, 21)
  await action(race, 'initial-approval', tokens.reviewer)
  const [finalRace, personalRace] = await Promise.all([
    action(race, 'final-approval', tokens.final, [200, 409]), personal(f.seatA, 20, 21, crypto.randomUUID(), [201, 409]),
  ])
  assert.equal(Number(finalRace.httpStatus === 200) + Number(personalRace.httpStatus === 201), 1)
  const first = await create(f.roomB, date, 20, 21), second = await create(f.roomB, date, 20, 21)
  await action(first, 'initial-approval', tokens.system); await action(second, 'initial-approval', tokens.system)
  const results = await Promise.all([action(first, 'final-approval', tokens.final, [200, 409]), action(second, 'final-approval', tokens.final, [200, 409])])
  assert.equal(results.filter(result => result.httpStatus === 200).length, 1)
  assert.equal(sourceCount(first) + sourceCount(second), 1)
  passed('A personal submission versus final approval, and two final approvals, each produce exactly one overlapping owner')

  record.applications = { approved: active.id, sevenDayFiveHour: far.id, personalConflict: conflict.id,
    historicalReviewer: historical.id, rejected: rejected.id, pendingInitial: newReview.id, pendingFinal: revokedFinal.id }
  record.usageDate = date
  save()
  if (process.argv.includes('--recovery')) {
    phase = 'committed response loss and restart recovery'
    const recovery = await create(f.roomB, date, 16, 17)
    await action(recovery, 'initial-approval', tokens.system)
    let dropWrites = true, holdReads = false, dropped = 0, outagePath = null
    const proxy = http.createServer((incoming, outgoing) => {
      if (outagePath === incoming.url && incoming.method === 'PUT') {
        outgoing.writeHead(503, { 'Content-Type': 'application/json' })
        outgoing.end('{"code":10007,"message":"isolated pre-write outage","data":null}')
        return
      }
      const target = incoming.url === sourcePath(recovery)
      if (target && holdReads && incoming.method === 'GET') { outgoing.writeHead(503, { 'Content-Type': 'application/json' }); outgoing.end('{"code":10007,"message":"isolated recovery hold","data":null}'); return }
      const upstream = http.request({ host: '127.0.0.1', port: ports.m1, path: incoming.url, method: incoming.method, headers: incoming.headers }, response => {
        if (target && dropWrites && incoming.method === 'PUT' && response.statusCode < 300) {
          // Keep concurrent automatic retries unconfirmed throughout the injected failure window.
          holdReads = true
          response.resume(); response.on('end', () => { dropped++; outgoing.destroy() }); return
        }
        outgoing.writeHead(response.statusCode, response.headers); response.pipe(outgoing)
      })
      upstream.on('error', () => { if (!outgoing.headersSent) outgoing.writeHead(502); outgoing.end() })
      incoming.pipe(upstream)
    })
    await new Promise((resolve, reject) => { proxy.once('error', reject); proxy.listen(18084, '127.0.0.1', resolve) })
    try {
      await restartWorkflow(state, 'http://127.0.0.1:18084')
      const pending = (await action(recovery, 'final-approval', tokens.final, 202)).data
      assert.equal(pending.syncStatus, 'PENDING'); assert.ok(dropped >= 1); assert.equal(sourceCount(recovery), 1)
      await restartWorkflow(state, 'http://127.0.0.1:18084')
      assert.equal((await detail(recovery)).data.syncStatus, 'PENDING')
      dropWrites = false; holdReads = false
      assert.equal((await action(recovery, 'sync', tokens.applicant)).data.status, 'APPROVED')
      assert.equal(sourceCount(recovery), 1)
      record.applications.responseLossRecovered = recovery.id
      record.recoveryEvidence = { droppedCommittedResponses: dropped, pendingSurvivedRestart: true, sourceRows: 1 }
      save()
      passed('After a committed M1 response is discarded, the pending approval survives workflow restart and same-ID reconciliation confirms exactly one source')
      const outage = await create(f.roomB, date, 9, 10)
      await action(outage, 'initial-approval', tokens.system)
      outagePath = sourcePath(outage)
      const unconfirmed = (await action(outage, 'final-approval', tokens.final, 202)).data
      assert.equal(unconfirmed.syncStatus, 'PENDING'); assert.equal(unconfirmed.status, 'CONFIRMING')
      assert.equal(sourceCount(outage), 0)
      outagePath = null
      assert.equal((await action(outage, 'sync', tokens.applicant)).data.status, 'APPROVED')
      assert.equal(sourceCount(outage), 1)
      record.applications.serviceOutageRecovered = outage.id
      Object.assign(record.recoveryEvidence, { preWriteFailureRemainedUnoccupied: true, serviceRecoverySourceRows: 1 })
      save()
      passed('An M1 outage before activation keeps M2 pending with no source, then the original application recovers after the service returns')
    } finally {
      let restoreError
      try { await restartWorkflow(state) } catch (error) { restoreError = error }
      finally { proxy.closeAllConnections(); await new Promise(resolve => proxy.close(resolve)) }
      if (restoreError) throw restoreError
    }
  }
  const report = { executedAt: new Date().toISOString(), origin, checks, responseLossRecoveryExecuted: process.argv.includes('--recovery'),
    boundaryEvidence: 'SIGNED preservation and exact deadline boundaries require separate isolated controlled-clock evidence',
    recoveryEvidence: record.recoveryEvidence || null,
    fixture: { roomA: f.roomA, roomB: f.roomB, applications: record.applications }, privateAccountFile: '.run/m2-manual-accounts.json' }
  fs.writeFileSync(path.join(runtime, 'm2-network-verification.json'), JSON.stringify(report, null, 2))
  fs.writeFileSync(path.join(directory, 'verification.json'), JSON.stringify(report, null, 2))
  console.log('M2 network verification passed. Private manual credentials remain in the ignored .run directory.')
}

if (require.main === module) main().catch(error => {
  fs.mkdirSync(runtime, { recursive: true })
  privateFile(path.join(runtime, 'm2-network-failure.json'), { phase, checks, error: error.stack || String(error) })
  console.error(`FAIL M2 verification during ${phase}; inspect the ignored private failure report.`)
  process.exitCode = 1
})
module.exports = { main }
