const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { root, runtime, ports, readState, sql, requireTestEnvironment } = require('./maintenance-test-env.cjs')

const origin = `http://127.0.0.1:${ports.web}`
const workflowOrigin = `http://127.0.0.1:${ports.m3}`
const policyPath = '/api/v1/admin/system/reservation-policy'
const accessPath = '/api/v1/admin/access'
const repairPath = '/api/v1/workflow/repairs'
const checks = []
let phase = 'isolated environment gate'

function quote(value) { return `'${String(value).replaceAll("'", "''")}'` }
function id(value) { assert.match(String(value), /^[1-9][0-9]*$/); return String(value) }
function passed(description) { checks.push(description); console.log(`PASS ${description}`) }
function secret() { return `Stage3-${crypto.randomBytes(18).toString('base64url')}` }
function passwordHash(password) {
  const salt = crypto.randomBytes(16)
  return `pbkdf2-sha256$600000$${salt.toString('base64')}$${crypto.pbkdf2Sync(password, salt, 600000, 32, 'sha256').toString('base64')}`
}
function writePrivate(file, value) { fs.writeFileSync(file, JSON.stringify(value, null, 2), { mode: 0o600 }) }

async function request(route, { token, method = 'GET', body, headers = {}, status = 200, directWorkflow = false } = {}) {
  const response = await fetch((directWorkflow ? workflowOrigin : origin) + route, {
    method, signal: AbortSignal.timeout(20000),
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const payload = await response.json()
  // Never interpolate response data: session creation returns a live token.
  assert.equal(response.status, status, `${method} ${route}: expected HTTP ${status}, received ${response.status}, code ${payload.code}`)
  if (status < 400) assert.equal(payload.code, 0, `${method} ${route}: nonzero business code`)
  return payload
}

async function login(account) {
  const payload = await request('/api/v1/auth/sessions', { method: 'POST', body: {
    accountType: account.accountType, loginName: account.loginName, password: account.password,
  } })
  assert.equal(typeof payload.data.token, 'string')
  return payload.data.token
}

function createInitialFixture(state) {
  const marker = `s3-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`
  const system = { accountType: 'ADMIN', loginName: `${marker}-sys`, password: secret() }
  const student = { accountType: 'STUDENT', loginName: `${marker}-s1`, password: secret() }
  const secondStudent = { accountType: 'STUDENT', loginName: `${marker}-s2`, password: secret() }
  const accounts = [system, student, secondStudent]
  const accountInserts = accounts.map((account, index) => `
    INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password)
      VALUES (${quote(account.accountType)},${quote(account.loginName)},${quote(account.loginName + '@example.invalid')},${quote(passwordHash(account.password))},0);
    SET @account${index}=LAST_INSERT_ID();`).join('\n')
  const values = JSON.parse(sql(state, `
    SET time_zone='+00:00';
    START TRANSACTION;
    ${accountInserts}
    INSERT INTO management_account_role(account_id,role_id) SELECT @account0,id FROM management_role WHERE code='SYSTEM_ADMIN';
    INSERT INTO student_profile(account_id,name,department_id) VALUES(@account1,'第三阶段验收学生甲',(SELECT MIN(id) FROM department));
    SET @student1=LAST_INSERT_ID();
    INSERT INTO student_profile(account_id,name,department_id) VALUES(@account2,'第三阶段验收学生乙',(SELECT MIN(id) FROM department));
    SET @student2=LAST_INSERT_ID();
    INSERT INTO study_room(name,room_type,building_floor_id,location_description,open_hour,close_hour,resource_status)
      VALUES(${quote('第三阶段验收 A ' + marker)},'PUBLIC',(SELECT MIN(id) FROM building_floor),'本轮分配教室，可用于人工核对参数及维修权限',0,24,'ENABLED');
    SET @roomA=LAST_INSERT_ID();
    INSERT INTO seat(study_room_id,seat_code,row_no,column_no,has_power) VALUES(@roomA,'A101',1,1,1),(@roomA,'A102',1,2,0);
    SET @seatA=LAST_INSERT_ID();
    INSERT INTO study_room(name,room_type,building_floor_id,location_description,open_hour,close_hour,resource_status)
      VALUES(${quote('第三阶段验收 B ' + marker)},'PUBLIC',(SELECT MIN(id) FROM building_floor),'本轮只读对照教室，分配教室管理员无写权限',0,24,'ENABLED');
    SET @roomB=LAST_INSERT_ID();
    INSERT INTO seat(study_room_id,seat_code,row_no,column_no,has_power) VALUES(@roomB,'A101',1,1,1),(@roomB,'A102',1,2,0);
    SET @seatB=LAST_INSERT_ID();
    COMMIT;
    SELECT JSON_OBJECT('systemAccountId',CAST(@account0 AS CHAR),'studentAccountId',CAST(@account1 AS CHAR),
      'secondStudentAccountId',CAST(@account2 AS CHAR),'studentId',CAST(@student1 AS CHAR),'secondStudentId',CAST(@student2 AS CHAR),
      'roomA',CAST(@roomA AS CHAR),'roomB',CAST(@roomB AS CHAR),'seatA',CAST(@seatA AS CHAR),'seatB',CAST(@seatB AS CHAR));
  `, state.databases.m1))
  return { marker, system, student, secondStudent, ...values }
}

async function main() {
  const state = readState()
  await requireTestEnvironment(state)
  assert.equal(state.databases.m1, 'fudan_reservation_integration')
  assert.equal(state.databases.m3, 'fudan_workflow_integration')
  assert.equal(sql(state, "SELECT COUNT(*) FROM management_role WHERE code='SYSTEM_ADMIN';", state.databases.m1), '1')
  phase = 'new isolated fixture'
  const fixture = createInitialFixture(state)
  const runDirectory = path.join(runtime, 'stage3-runs', fixture.marker)
  fs.mkdirSync(runDirectory, { recursive: true })
  const manual = {
    createdAt: new Date().toISOString(), origin, scope: 'Windows local isolated environment only',
    accounts: { system: fixture.system, student: fixture.student, secondStudent: fixture.secondStudent },
    rooms: { assigned: { id: fixture.roomA, name: `第三阶段验收 A ${fixture.marker}` },
      readOnlyComparison: { id: fixture.roomB, name: `第三阶段验收 B ${fixture.marker}` } },
  }
  const saveManual = () => {
    writePrivate(path.join(runDirectory, 'manual-accounts.json'), manual)
    writePrivate(path.join(root, '.run', 'stage3-manual-accounts.json'), manual)
  }
  saveManual()
  const system = await login(fixture.system)
  let restoreFailure
  try {
    phase = 'HTTP role and account setup'
    const role = async (name, scopeType, permissions) => (await request(`${accessPath}/roles`, {
      token: system, method: 'POST', status: 201, body: { name, scopeType, permissions },
    })).data
    const readRole = await role(`只读运营 ${fixture.marker}`, 'ALL_ROOMS', ['resource.read', 'repair.read', 'statistics.read'])
    const roomRole = await role(`分配教室管理 ${fixture.marker}`, 'ASSIGNED_ROOMS',
      ['resource.read', 'resource.manage', 'reservation.read', 'repair.read', 'repair.process'])
    const workerRole = await role(`分配维修人员 ${fixture.marker}`, 'ASSIGNED_ROOMS', ['resource.read', 'repair.work'])
    const account = async (suffix, roleIds, roomIds) => {
      const value = { accountType: 'ADMIN', loginName: `${fixture.marker}-${suffix}`, password: secret() }
      const created = (await request(`${accessPath}/accounts`, { token: system, method: 'POST', status: 201,
        body: { loginName: value.loginName, email: `${value.loginName}@example.invalid`, initialPassword: value.password, roleIds, roomIds } })).data
      return { ...value, id: created.id, grantVersion: created.version, roleIds, roomIds }
    }
    manual.accounts.readOnly = await account('read', [id(readRole.id)], [])
    manual.accounts.roomManager = await account('room', [id(readRole.id), id(roomRole.id)], [id(fixture.roomA)])
    manual.accounts.worker = await account('worker', [id(workerRole.id)], [id(fixture.roomA)])
    manual.roles = { readOnly: readRole.id, assignedRoomManager: roomRole.id }
    saveManual()
    const reader = await login(manual.accounts.readOnly)
    const manager = await login(manual.accounts.roomManager)
    const worker = await login(manual.accounts.worker)
    const student = await login(fixture.student)
    const secondStudent = await login(fixture.secondStudent)
    const identity = (await request('/api/v1/auth/me', { token: manager })).data
    assert.equal(identity.permissionScopes['repair.read'].allRooms, true)
    assert.equal(identity.permissionScopes['repair.process'].allRooms, false)
    assert.deepEqual(identity.permissionScopes['repair.process'].roomIds, [fixture.roomA])
    await request(`${accessPath}/roles`, { token: system, method: 'POST', status: 400,
      body: { name: '禁止自定义授予系统参数权限', scopeType: 'ALL_ROOMS', permissions: ['system.settings.manage'] } })
    passed('HTTP-created roles preserve global repair reads and assigned-room writes as separate capabilities')

    phase = 'default policy and unauthorized changes'
    await request(policyPath, { status: 401 })
    let policy = (await request(policyPath, { token: system })).data
    const setHours = async hours => {
      policy = (await request(policyPath, { token: system })).data
      policy = (await request(policyPath, { token: system, method: 'PATCH',
        body: { maxSingleHours: hours, expectedVersion: policy.version } })).data
      return policy
    }
    await setHours(4)
    await request(policyPath, { token: reader, status: 403 })
    await request(policyPath, { token: student, method: 'PATCH', status: 403, body: { maxSingleHours: 1, expectedVersion: policy.version } })
    await request(policyPath, { token: reader, method: 'PATCH', status: 403, body: { maxSingleHours: 1, expectedVersion: policy.version } })
    await request(policyPath, { token: manager, method: 'PATCH', status: 403, body: { maxSingleHours: 1, expectedVersion: policy.version } })
    assert.equal((await request(policyPath, { token: system })).data.maxSingleHours, 4)
    passed('Only the system administrator can read or change the global policy; student and other roles are rejected')

    phase = 'four-hour boundary and duration changes'
    const calendar = (await request('/api/v1/student/reservation-calendar', { token: student })).data
    assert.equal(calendar.maxSingleHours, 4)
    const date = calendar.availableDates[1]
    assert.ok(date)
    const interval = (start, end) => ({ usageDate: date,
      startAt: new Date(`${date}T${String(start).padStart(2, '0')}:00:00+08:00`).toISOString(),
      endAt: new Date(`${date}T${String(end).padStart(2, '0')}:00:00+08:00`).toISOString() })
    const options = async (room, start, token = student) => (await request(
      `/api/v1/student/rooms/${room}/time-options?usageDate=${date}&startHour=${start}`, { token })).data
    const book = async (seat, start, end, token, key = crypto.randomUUID(), status = 201) => ({ key,
      input: { seatId: seat, ...interval(start, end) },
      response: await request('/api/v1/student/reservations', { method: 'POST', token, status,
        headers: { 'Idempotency-Key': key }, body: { seatId: seat, ...interval(start, end) } }),
    })
    const firstOptions = await options(fixture.roomA, 8)
    assert.equal(firstOptions.endHours.at(-1), 12)
    const exact = await book(fixture.seatA, 8, 12, student)
    const rejected = await book(fixture.seatA, 13, 18, student, crypto.randomUUID(), 409)
    assert.equal(rejected.response.code, 13009)
    const query = new URLSearchParams(interval(13, 18))
    assert.equal((await request(`/api/v1/student/room-availability?${query}`, { token: student, status: 409 })).code, 13009)
    assert.equal((await request(`/api/v1/student/rooms/${fixture.roomA}/seat-map?${query}`, { token: student, status: 409 })).code, 13009)
    passed('The same four-hour boundary governs selectable ends, search, seat maps and direct reservation submission')
    await setHours(6)
    assert.equal((await options(fixture.roomB, 12)).endHours.at(-1), 18)
    const long = await book(fixture.seatB, 12, 18, student)
    await setHours(2)
    const lowerOptions = await options(fixture.roomA, 12, secondStudent)
    assert.equal(lowerOptions.endHours.at(-1), 14)
    assert.equal((await book(fixture.seatA, 13, 16, secondStudent, crypto.randomUUID(), 409)).response.code, 13009)
    const replay = await book(fixture.seatB, 12, 18, student, long.key, 200)
    assert.equal(replay.response.data.id, long.response.data.id)
    assert.equal(replay.response.data.status, 'RESERVED')
    assert.equal((await request(`/api/v1/student/reservations/${long.response.data.id}`, { token: student })).data.endAt, long.input.endAt)
    const other = await book(fixture.seatA, 12, 14, secondStudent)
    manual.reservations = { exactFourHour: exact.response.data.id, retainedSixHour: long.response.data.id, secondStudent: other.response.data.id, usageDate: date }
    saveManual()
    passed('Raising and lowering the policy changes new choices while the old six-hour order and its original key replay remain intact')

    phase = 'room scope and student filter intersection'
    const rows = (await request(`/api/v1/admin/reservations?studentId=${fixture.studentId}&pageSize=100`, { token: manager })).data
    assert.equal(rows.total, 1)
    assert.deepEqual(rows.items.map(row => row.id), [exact.response.data.id])
    assert.ok(rows.items.every(row => row.studyRoomId === fixture.roomA && row.studentId === fixture.studentId))
    const outside = (await request(`/api/v1/admin/reservations?studentId=${fixture.studentId}&studyRoomId=${fixture.roomB}`, { token: manager })).data
    assert.equal(outside.total, 0); assert.equal(outside.items.length, 0)
    await request(`/api/v1/admin/reservations/${exact.response.data.id}`, { token: manager })
    await request(`/api/v1/admin/reservations/${long.response.data.id}`, { token: manager, status: 403 })
    passed('Reservation scope and studentId filters intersect before totals and pagination; out-of-room detail access is denied')

    phase = 'per-capability room writes'
    await request('/api/v1/admin/statistics/summary', { token: reader })
    const roomPolicy = room => `/api/v1/admin/rooms/${room}/reservation-policy`
    await request(roomPolicy(fixture.roomA), { token: reader, method: 'PATCH', body: { openHour: 0, closeHour: 24 }, status: 403 })
    await request(roomPolicy(fixture.roomA), { token: manager, method: 'PATCH', body: { openHour: 0, closeHour: 24 } })
    await request(roomPolicy(fixture.roomB), { token: manager, method: 'PATCH', body: { openHour: 0, closeHour: 24 }, status: 403 })
    passed('The operations reader cannot modify resources; global read permissions do not widen the manager room write scope')

    phase = 'direct M3 authorization'
    const repair = async room => (await request(repairPath, { token: student, method: 'POST', status: 201,
      directWorkflow: true, headers: { 'Idempotency-Key': crypto.randomUUID() },
      body: { roomId: room, title: '第三阶段教室权限核对', description: '隔离环境验证全校读取和分配教室写入分别生效' } })).data
    const repairA = await repair(fixture.roomA), repairB = await repair(fixture.roomB)
    const directAction = (order, action, token, status = 200) => request(`${repairPath}/${order.id}/${action}`,
      { token, method: 'POST', status, directWorkflow: true })
    await request(`${repairPath}/${repairB.id}`, { token: reader, directWorkflow: true })
    await request(`${repairPath}/${repairB.id}`, { token: manager, directWorkflow: true })
    for (const action of ['start', 'completion', 'acceptance', 'sync']) await directAction(repairB, action, manager, 403)
    await directAction(repairA, 'start', reader, 403)
    await directAction(repairA, 'start', student, 403)
    assert.equal(sql(state, `SELECT COUNT(*) FROM room_maintenance_source WHERE work_order_id=${quote(repairB.id)};`, state.databases.m1), '0')
    await request(`${repairPath}/${repairA.id}/assignment`, { token: manager, method: 'POST', directWorkflow: true,
      body: { assigneeAccountId: manual.accounts.worker.id } })
    assert.equal((await directAction(repairA, 'start', worker)).data.status, 'IN_REPAIR')
    assert.equal((await directAction(repairA, 'completion', worker)).data.status, 'AWAITING_ACCEPTANCE')
    assert.equal((await directAction(repairA, 'acceptance', manager)).data.status, 'ACCEPTED')
    for (const room of [fixture.roomA, fixture.roomB]) {
      const view = (await request(`/api/v1/admin/rooms/${room}`, { token: system })).data
      assert.equal(view.resourceStatus, 'ENABLED'); assert.equal(view.maintenanceBlocked, false)
    }
    manual.repairs = { acceptedAssignedRoom: repairA.id, createdReadOnlyRoom: repairB.id }
    saveManual()
    passed('Direct M3 requests enforce assigned-room processing even with global repair reads; the allowed repair completes and both rooms stay enabled')

    phase = 'live account room reassignment'
    const managerAccount = manual.accounts.roomManager
    const grant = async roomIds => {
      const changed = (await request(`${accessPath}/accounts/${managerAccount.id}/grants`, { token: system,
        method: 'PUT', body: { roleIds: managerAccount.roleIds, roomIds, expectedVersion: managerAccount.grantVersion } })).data
      managerAccount.grantVersion = changed.version; managerAccount.roomIds = roomIds
    }
    await grant([fixture.roomB])
    await request(roomPolicy(fixture.roomA), { token: manager, method: 'PATCH', body: { openHour: 0, closeHour: 24 }, status: 403 })
    await request(roomPolicy(fixture.roomB), { token: manager, method: 'PATCH', body: { openHour: 0, closeHour: 24 } })
    await grant([fixture.roomA])
    saveManual()
    passed('Existing administrator sessions observe changed room assignments; the manual sample is restored to room A')
  } finally {
    const precedingPhase = phase
    phase = 'restore four-hour default'
    try {
      const current = (await request(policyPath, { token: system })).data
      if (current.maxSingleHours !== 4) await request(policyPath, { token: system, method: 'PATCH',
        body: { maxSingleHours: 4, expectedVersion: current.version } })
      assert.equal((await request(policyPath, { token: system })).data.maxSingleHours, 4)
    } catch (error) { restoreFailure = error }
    if (!restoreFailure) phase = precedingPhase
  }
  if (restoreFailure) throw restoreFailure
  const report = { executedAt: new Date().toISOString(), origin, workflowOrigin, checks,
    globalMaxSingleHoursRestored: 4, fixture: { assignedRoom: fixture.roomA, comparisonRoom: fixture.roomB,
      studentId: fixture.studentId, roles: manual.roles, reservations: manual.reservations, repairs: manual.repairs },
    privateManualAccountFile: '.run/stage3-manual-accounts.json' }
  fs.writeFileSync(path.join(runtime, 'stage3-policy-access-verification.json'), JSON.stringify(report, null, 2))
  fs.writeFileSync(path.join(runDirectory, 'verification.json'), JSON.stringify(report, null, 2))
  console.log('Stage3 policy/access verification passed. Private manual credentials were saved in the ignored .run directory.')
}

if (require.main === module) main().catch(error => {
  fs.mkdirSync(runtime, { recursive: true })
  writePrivate(path.join(runtime, 'stage3-policy-access-failure.json'), { phase, error: error.stack || String(error), checks })
  console.error(`FAIL Stage3 policy/access verification during ${phase}; inspect the ignored private failure report.`)
  process.exitCode = 1
})

module.exports = { main }
