// Run only after the deployment owner releases the isolated final runtime.
// node scripts/verify-repair-lifecycle-network.cjs [--recovery]
// --recovery temporarily restarts the owned workflow through loopback :18084.
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const env = require('./maintenance-test-env.cjs')
const origin = `http://127.0.0.1:${env.ports.web}`
const repairs = '/api/v1/workflow/repairs'
const access = '/api/v1/admin/access'
const checks = []
let phase = 'isolated environment gate'
function quote(value) { return `'${String(value).replaceAll("'", "''")}'` }
function password() { return `Repair3-fixture-${crypto.randomBytes(18).toString('base64url')}` }
function passwordHash(value) {
  const salt = crypto.randomBytes(16)
  return `pbkdf2-sha256$600000$${salt.toString('base64')}$${crypto.pbkdf2Sync(value, salt, 600000, 32, 'sha256').toString('base64')}`
}
function privateFile(file, value) { fs.writeFileSync(file, JSON.stringify(value, null, 2), { mode: 0o600 }) }
function passed(description) { checks.push(description); console.log(`PASS ${description}`) }
async function request(route, { token, method = 'GET', body, status = 200, headers = {}, internal = false, directWorkflow = false } = {}) {
  const base = internal ? `http://127.0.0.1:${env.ports.m1}` : directWorkflow ? `http://127.0.0.1:${env.ports.m3}` : origin
  const response = await fetch(base + route, {
    method, signal: AbortSignal.timeout(25000),
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const value = await response.json()
  assert.ok((Array.isArray(status) ? status : [status]).includes(response.status),
    `${method} ${route}: HTTP ${response.status}, business code ${value.code}`)
  if (response.status < 400) assert.equal(value.code, 0)
  return { ...value, httpStatus: response.status }
}
async function login(actor) {
  return (await request('/api/v1/auth/sessions', { method: 'POST', body: {
    accountType: actor.accountType, loginName: actor.loginName, password: actor.password,
  } })).data.token
}
function fixture(state) {
  const marker = `r3-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`
  const actors = Object.fromEntries(['system', 'reporter', 'peer'].map((name, i) => [name,
    { accountType: i ? 'STUDENT' : 'ADMIN', loginName: `${marker}-${name}`, password: password() }]))
  const inserts = Object.entries(actors).map(([name, actor]) => `
    INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password)
      VALUES(${quote(actor.accountType)},${quote(actor.loginName)},${quote(actor.loginName + '@example.invalid')},${quote(passwordHash(actor.password))},0);
    SET @${name}=LAST_INSERT_ID();`).join('\n')
  const ids = JSON.parse(env.sql(state, `START TRANSACTION;
    ${inserts}
    INSERT INTO management_account_role(account_id,role_id) SELECT @system,id FROM management_role WHERE code='SYSTEM_ADMIN';
    INSERT INTO student_profile(account_id,name,department_id) VALUES(@reporter,'派单验收报修学生',(SELECT MIN(id) FROM department));
    INSERT INTO student_profile(account_id,name,department_id) VALUES(@peer,'派单越权对照学生',(SELECT MIN(id) FROM department));
    INSERT INTO study_room(name,room_type,building_floor_id,location_description,open_hour,close_hour,resource_status)
      VALUES(${quote('维修闭环 A ' + marker)},'PUBLIC',(SELECT MIN(id) FROM building_floor),'派单与一次评价隔离验收',0,24,'ENABLED');
    SET @roomA=LAST_INSERT_ID();
    INSERT INTO seat(study_room_id,seat_code,row_no,column_no,has_power) VALUES(@roomA,'A101',1,1,1),(@roomA,'A102',1,2,0);
    INSERT INTO study_room(name,room_type,building_floor_id,location_description,open_hour,close_hour,resource_status)
      VALUES(${quote('维修闭环 B ' + marker)},'PUBLIC',(SELECT MIN(id) FROM building_floor),'维修执行范围对照',0,24,'ENABLED');
    SET @roomB=LAST_INSERT_ID();
    INSERT INTO seat(study_room_id,seat_code,row_no,column_no,has_power) VALUES(@roomB,'A101',1,1,1);
    COMMIT;
    SELECT JSON_OBJECT('system',CAST(@system AS CHAR),'reporter',CAST(@reporter AS CHAR),'peer',CAST(@peer AS CHAR),
      'roomA',CAST(@roomA AS CHAR),'roomB',CAST(@roomB AS CHAR));`, state.databases.m1))
  for (const name of Object.keys(actors)) actors[name].id = ids[name]
  return { marker, actors, ...ids }
}
async function main() {
  const state = env.readState()
  await env.requireTestEnvironment(state)
  assert.equal(state.databases.m1, 'fudan_reservation_integration')
  assert.equal(state.databases.m3, 'fudan_workflow_integration')
  phase = 'private new fixture'
  const f = fixture(state)
  const directory = path.join(env.runtime, 'repair-lifecycle-runs', f.marker)
  fs.mkdirSync(directory, { recursive: true })
  const record = { createdAt: new Date().toISOString(), origin, actors: f.actors, rooms: { A: f.roomA, B: f.roomB }, orders: {} }
  const save = () => {
    privateFile(path.join(directory, 'manual-accounts.json'), record)
    privateFile(path.join(env.root, '.run/repair-lifecycle-manual-accounts.json'), record)
  }
  save()
  const tokens = {}
  for (const [name, actor] of Object.entries(record.actors)) tokens[name] = await login(actor)
  const roles = {}
  for (const [name, permissions] of Object.entries({ coordinator: ['resource.read', 'resource.manage', 'repair.read', 'repair.process'],
    worker: ['resource.read', 'repair.work'], reader: ['resource.read', 'repair.read'] })) {
    roles[name] = (await request(`${access}/roles`, { token: tokens.system, method: 'POST', status: 201,
      body: { name: `维修闭环 ${name} ${f.marker}`, scopeType: 'ASSIGNED_ROOMS', permissions } })).data.id
  }
  for (const [name, role, room] of [['coordinator', 'coordinator', f.roomA], ['worker', 'worker', f.roomA],
    ['alternate', 'worker', f.roomA], ['foreignWorker', 'worker', f.roomB], ['reader', 'reader', f.roomA]]) {
    const actor = { accountType: 'ADMIN', loginName: `${f.marker}-${name}`, password: password() }
    const created = (await request(`${access}/accounts`, { token: tokens.system, method: 'POST', status: 201,
      body: { loginName: actor.loginName, email: actor.loginName + '@example.invalid', initialPassword: actor.password,
        roleIds: [roles[role]], roomIds: [room] } })).data
    Object.assign(actor, { id: created.id, version: created.version })
    record.actors[name] = actor
    tokens[name] = await login(actor)
    save()
  }
  const grants = async (name, roleIds, roomIds) => {
    const actor = record.actors[name]
    const updated = (await request(`${access}/accounts/${actor.id}/grants`, { token: tokens.system, method: 'PUT',
      body: { roleIds, roomIds, expectedVersion: actor.version } })).data
    actor.version = updated.version; save()
  }
  const detail = async (order, actor = 'reporter', status = 200) =>
    request(`${repairs}/${order.id}`, { token: tokens[actor], status })
  const action = async (order, name, actor, body, status = 200) => {
    const expected = Array.isArray(status) ? status : [status]
    // Only a NOWAIT busy response is retried, with the identical stable order/action/body.
    for (let attempt = 0; attempt < 3; attempt++) {
      const result = await request(`${repairs}/${order.id}/${name}`, { token: tokens[actor], method: 'POST', body,
        status: [...new Set([...expected, 409])] })
      if (result.httpStatus === 409 && String(result.message).includes('正在处理中')) {
        if (attempt < 2) { await delay(100); continue }
        throw new Error('The same-order action remained busy after three attempts')
      }
      assert.ok(expected.includes(result.httpStatus), `${name}: unexpected HTTP ${result.httpStatus}, business code ${result.code}`)
      return result
    }
  }
  const assign = async (order, worker = 'worker', actor = 'coordinator', status = 200) =>
    action(order, 'assignment', actor, { assigneeAccountId: record.actors[worker].id }, status)
  const sourcePath = order => `/internal/v1/rooms/${order.roomId}/maintenance-orders/${order.id}`
  const source = async (order, status = 200) => request(sourcePath(order), { internal: true,
    headers: { 'X-Service-Token': state.serviceToken }, status })
  const room = async () => (await request(`/api/v1/admin/rooms/${f.roomA}`, { token: tokens.coordinator })).data
  const sourceRows = order => Number(env.sql(state, `SELECT COUNT(*) FROM room_maintenance_source WHERE work_order_id=${quote(order.id)};`, state.databases.m1))
  const create = async (label, roomId = f.roomA) => {
    const key = crypto.randomUUID(), body = { roomId, title: `维修闭环 ${label} ${f.marker}`, description: '仅隔离验收，无真实邮箱。' }
    const created = (await request(repairs, { token: tokens.reporter, method: 'POST', body, headers: { 'Idempotency-Key': key }, status: 201 })).data
    record.orders[label] = created.id; save()
    return { ...created, key, body }
  }
  phase = 'creation, candidate minimization and scopes'
  const primary = await create('primary'), overlap = await create('overlap'), unrelated = await create('unrelated'), recovery = await create('recovery')
  const dispatchRace = await create('dispatchRace')
  const foreign = await create('foreign', f.roomB)
  assert.equal(primary.flowVersion, 'DISPATCH_V1'); assert.equal(primary.status, 'CREATED')
  assert.equal(Date.parse(primary.deadlineAt) - Date.parse(primary.createdAt), 86400000)
  const replay = (await request(repairs, { token: tokens.reporter, method: 'POST', body: primary.body,
    headers: { 'Idempotency-Key': primary.key }, status: 201 })).data
  assert.equal(replay.id, primary.id); assert.equal(replay.deadlineAt, primary.deadlineAt)
  await request(repairs, { token: tokens.reporter, method: 'POST', body: { ...primary.body, title: 'changed' },
    headers: { 'Idempotency-Key': primary.key }, status: 409 })
  const candidates = (await request(`/api/v1/admin/rooms/${f.roomA}/repair-assignees?pageNo=1&pageSize=100`, { token: tokens.coordinator })).data
  assert.equal(candidates.total, 2)
  assert.deepEqual(candidates.items.map(v => v.accountId).sort(), [record.actors.worker.id, record.actors.alternate.id].sort())
  for (const candidate of candidates.items) assert.deepEqual(Object.keys(candidate).sort(), ['accountId', 'name'])
  for (const name of ['reader', 'worker', 'reporter']) await request(`/api/v1/admin/rooms/${f.roomA}/repair-assignees`, { token: tokens[name], status: 403 })
  await request(`/api/v1/admin/rooms/${f.roomB}/repair-assignees`, { token: tokens.coordinator, status: 403 })
  await detail(primary, 'peer', 404); await detail(primary, 'worker', 404); await detail(foreign, 'coordinator', 404)
  await request(repairs, { status: 401, directWorkflow: true })
  await request(`${repairs}?scope=managed`, { token: tokens.worker, status: 403, directWorkflow: true })
  await request(`${repairs}/${primary.id}/completion`, { token: tokens.peer, method: 'POST', status: 403, directWorkflow: true })
  await request(`${repairs}?scope=assigned`, { token: tokens.peer, status: 403, directWorkflow: true })
  await request(`${repairs}?scope=escalated`, { token: tokens.coordinator, status: 403 })
  const systemIdentity = (await request('/api/v1/auth/me', { token: tokens.system })).data
  assert.ok(!systemIdentity.permissions.includes('repair.work'))
  passed('New reports have a fixed 24-hour deadline; idempotency, minimal explicit-worker candidates and room/owner read scopes are enforced')

  phase = 'assignment and reassignment'
  await action(primary, 'start', 'worker', undefined, 403)
  for (const actor of ['system', 'reader', 'coordinator']) await action(primary, 'start', actor, undefined, 403)
  await action(primary, 'evaluation', 'reporter', { rating: 5 }, 409)
  await action(primary, 'evaluation', 'peer', { rating: 5 }, 403)
  await assign(primary, 'foreignWorker', 'coordinator', 404)
  await assign(primary, 'system', 'coordinator', 404)
  await assign(primary, 'worker', 'reader', 403)
  const firstAssignment = (await assign(primary)).data
  assert.equal(firstAssignment.status, 'ASSIGNED'); assert.equal(firstAssignment.assigneeAccountId, record.actors.worker.id)
  const sameAssignment = (await assign(primary)).data
  assert.equal(sameAssignment.assignedAt, firstAssignment.assignedAt)
  await source(primary, 404); assert.equal((await room()).maintenanceBlocked, false)
  await assign(primary, 'alternate'); await action(primary, 'start', 'worker', undefined, 403); await detail(primary, 'worker', 404)
  await assign(primary)
  const assigned = (await detail(primary, 'worker')).data
  assert.equal(assigned.deadlineAt, primary.deadlineAt)
  assert.equal(assigned.events.filter(e => e.eventType === 'ASSIGNMENT').length, 3)
  const myWork = (await request(`${repairs}?scope=assigned`, { token: tokens.worker })).data
  assert.deepEqual(myWork.items.map(v => v.id), [primary.id])
  await detail(unrelated, 'worker', 404)
  passed('Only a current explicit worker can be assigned; reassignment before start invalidates the old worker and never occupies M1 or extends the deadline')

  phase = 'current authorization revocation'
  await grants('worker', [], [f.roomA]); await action(primary, 'start', 'worker', undefined, 403); await detail(primary, 'worker', 404)
  await grants('worker', [roles.worker], [f.roomB]); await action(primary, 'start', 'worker', undefined, 403)
  await grants('worker', [roles.worker], [f.roomA])
  await grants('coordinator', [], [f.roomA]); await assign(overlap, 'alternate', 'coordinator', 403)
  await grants('coordinator', [roles.coordinator], [f.roomA])
  passed('Role and room revocation block existing sessions before execution or coordination; restoring explicit grants enables the same original assignment')

  phase = 'concurrent reassignment versus original worker start'
  await assign(dispatchRace)
  const [racingStart, racingAssignment] = await Promise.all([
    action(dispatchRace, 'start', 'worker', undefined, [200, 403, 409]),
    assign(dispatchRace, 'alternate', 'coordinator', [200, 409]),
  ])
  assert.equal(Number(racingStart.httpStatus === 200) + Number(racingAssignment.httpStatus === 200), 1)
  const raceResult = (await detail(dispatchRace, 'coordinator')).data
  let raceWorker
  if (raceResult.status === 'IN_REPAIR') {
    assert.equal(raceResult.assigneeAccountId, record.actors.worker.id)
    assert.equal((await source(dispatchRace)).data.state, 'IN_REPAIR')
    raceWorker = 'worker'
  } else {
    assert.equal(raceResult.status, 'ASSIGNED'); assert.equal(raceResult.assigneeAccountId, record.actors.alternate.id)
    await source(dispatchRace, 404)
    assert.equal((await action(dispatchRace, 'start', 'alternate')).data.status, 'IN_REPAIR')
    raceWorker = 'alternate'
  }
  await action(dispatchRace, 'completion', raceWorker); await action(dispatchRace, 'acceptance', 'coordinator')
  passed('Concurrent reassignment and the original worker starting have one winning decision; the actual designated worker alone can complete the resulting chain')

  phase = 'execution, overlapping sources and self acceptance'
  const started = (await action(primary, 'start', 'worker')).data
  assert.equal(started.status, 'IN_REPAIR'); assert.equal(started.syncStatus, 'CONFIRMED'); assert.ok(started.startedAt)
  assert.equal((await source(primary)).data.state, 'IN_REPAIR'); assert.equal((await room()).maintenanceBlocked, true)
  assert.equal((await action(primary, 'start', 'worker')).data.startedAt, started.startedAt)
  assert.equal(sourceRows(primary), 1)
  await assign(primary, 'alternate', 'coordinator', 409)
  for (const actor of ['alternate', 'system', 'coordinator', 'reader']) await action(primary, 'completion', actor, undefined, 403)
  await assign(overlap, 'alternate'); assert.equal((await action(overlap, 'start', 'alternate')).data.status, 'IN_REPAIR')
  const completed = (await action(primary, 'completion', 'worker')).data
  assert.equal(completed.status, 'AWAITING_ACCEPTANCE'); assert.ok(completed.completedAt)
  assert.equal((await source(primary)).data.state, 'IN_REPAIR')
  assert.equal((await action(primary, 'completion', 'worker')).data.completedAt, completed.completedAt)
  await grants('worker', [roles.worker, roles.coordinator], [f.roomA])
  await action(primary, 'acceptance', 'worker', undefined, 403)
  await grants('worker', [roles.worker], [f.roomA])
  await action(primary, 'acceptance', 'reader', undefined, 403)
  assert.equal((await action(primary, 'acceptance', 'coordinator')).data.status, 'ACCEPTED')
  assert.equal((await source(primary)).data.state, 'ACCEPTED')
  assert.equal((await room()).maintenanceBlocked, true)
  passed('The designated worker executes and completes; self acceptance is rejected even with coordination rights, and accepting one order retains the other M1 source')

  phase = 'evaluation exactly once'
  await action(primary, 'evaluation', 'peer', { rating: 5 }, 403)
  for (const rating of [0, 6, 1.5, '5', true]) await action(primary, 'evaluation', 'reporter', { rating }, 400)
  await action(primary, 'evaluation', 'reporter', { rating: 5, comment: '😀'.repeat(501) }, 400)
  const rating = { rating: 4, comment: 'HTTP验证：维修已完成' }
  const votes = await Promise.all([action(primary, 'evaluation', 'reporter', rating, [200, 409]), action(primary, 'evaluation', 'reporter', rating, [200, 409])])
  assert.ok(votes.some(v => v.httpStatus === 200))
  const rated = (await action(primary, 'evaluation', 'reporter', rating)).data
  assert.equal(rated.rating, 4); assert.equal(rated.evaluationComment, rating.comment)
  assert.equal(rated.events.filter(e => e.eventType === 'EVALUATION').length, 1)
  for (const eventType of ['START_REQUESTED', 'COMPLETION', 'ACCEPTANCE_REQUESTED']) {
    assert.equal(rated.events.filter(e => e.eventType === eventType).length, 1)
  }
  assert.ok(!rated.allowedActions.includes('evaluation'))
  assert.equal((await action(primary, 'evaluation', 'reporter', rating)).data.evaluatedAt, rated.evaluatedAt)
  await action(primary, 'evaluation', 'reporter', { rating: 5, comment: rating.comment }, 409)
  assert.equal(sourceRows(primary), 1)
  passed('Only the original reporter rates a confirmed acceptance; strict 1–5 input, concurrent same-content retries and immutable one-event evaluation are enforced')

  phase = 'manual resource status remains independent'
  await action(overlap, 'completion', 'alternate')
  await request(`/api/v1/admin/rooms/${f.roomA}/status`, { token: tokens.coordinator, method: 'PATCH', body: { resourceStatus: 'DISABLED' } })
  await action(overlap, 'acceptance', 'coordinator')
  const disabled = await room()
  assert.equal(disabled.maintenanceBlocked, false); assert.equal(disabled.resourceStatus, 'DISABLED'); assert.equal(disabled.effectiveResourceStatus, 'DISABLED')
  await request(`/api/v1/admin/rooms/${f.roomA}/status`, { token: tokens.coordinator, method: 'PATCH', body: { resourceStatus: 'ENABLED' } })
  assert.equal((await room()).effectiveResourceStatus, 'ENABLED')
  passed('Completion retains the maintenance block; final acceptance releases only its own source and preserves manual disablement until explicitly restored')

  const legacyFile = path.join(env.runtime, 'pre-dispatch-stage3-accounts.json')
  if (fs.existsSync(legacyFile)) {
    phase = 'preserving a real pre-upgrade manual evaluation example'
    const previous = JSON.parse(fs.readFileSync(legacyFile, 'utf8'))
    const legacyToken = await login(previous.accounts.student)
    const identity = (await request('/api/v1/auth/me', { token: legacyToken })).data
    const legacyId = previous.repairs.acceptedAssignedRoom
    const before = (await request(`${repairs}/${legacyId}`, { token: legacyToken })).data
    assert.equal(before.flowVersion, 'LEGACY'); assert.equal(before.status, 'ACCEPTED')
    assert.equal(before.syncStatus, 'CONFIRMED'); assert.equal(before.createdBy, identity.accountId)
    for (const field of ['assigneeAccountId', 'assignedAt', 'deadlineAt', 'startedAt', 'completedAt', 'escalatedAt']) assert.equal(before[field], null)
    // This is the one known historical accepted fixture. Keep it available for user evaluation.
    if (before.rating == null) assert.ok(before.allowedActions.includes('evaluation'))
    record.legacyEvaluationEvidence = { orderId: legacyId, priorFlow: 'LEGACY', originalReporterConfirmed: true,
      noInventedExecutionOrSla: true, readOnly: true, preservedForManualEvaluation: before.rating == null,
      evaluationActionAvailable: before.allowedActions.includes('evaluation') }
    save()
    passed('The original reporter can read a genuine accepted LEGACY order with no invented execution or SLA; its unsubmitted evaluation is preserved for manual verification')
  }

  if (process.argv.includes('--recovery')) {
    phase = 'acceptance response loss and persistent recovery'
    await assign(recovery); await action(recovery, 'start', 'worker'); await action(recovery, 'completion', 'worker')
    let hold = true, dropped = 0
    const proxy = http.createServer((incoming, outgoing) => {
      const target = incoming.url === sourcePath(recovery)
      if (target && hold && incoming.method === 'GET' && dropped) {
        outgoing.writeHead(503, { 'Content-Type': 'application/json' }); outgoing.end('{"code":10007,"message":"isolated recovery hold","data":null}'); return
      }
      const upstream = http.request({ host: '127.0.0.1', port: env.ports.m1, path: incoming.url, method: incoming.method, headers: incoming.headers }, response => {
        if (target && hold && incoming.method === 'PUT' && response.statusCode < 300) {
          response.resume(); response.on('end', () => { dropped++; outgoing.destroy() }); return
        }
        outgoing.writeHead(response.statusCode, response.headers); response.pipe(outgoing)
      })
      upstream.on('error', () => { if (!outgoing.headersSent) outgoing.writeHead(502); outgoing.end() })
      incoming.pipe(upstream)
    })
    await new Promise((resolve, reject) => { proxy.once('error', reject); proxy.listen(18084, '127.0.0.1', resolve) })
    try {
      await env.restartWorkflow(state, 'http://127.0.0.1:18084')
      const pending = (await action(recovery, 'acceptance', 'coordinator', undefined, 202)).data
      assert.equal(pending.status, 'AWAITING_ACCEPTANCE'); assert.equal(pending.syncStatus, 'PENDING'); assert.ok(dropped >= 1)
      assert.ok(!pending.allowedActions.includes('evaluation'))
      assert.equal((await source(recovery)).data.state, 'ACCEPTED')
      await action(recovery, 'evaluation', 'reporter', { rating: 5 }, 409)
      await env.restartWorkflow(state, 'http://127.0.0.1:18084')
      assert.equal((await detail(recovery)).data.syncStatus, 'PENDING')
      await action(recovery, 'evaluation', 'reporter', { rating: 5 }, 409)
      hold = false
      const recovered = (await action(recovery, 'sync', 'coordinator')).data
      assert.equal(recovered.status, 'ACCEPTED'); assert.equal(recovered.syncStatus, 'CONFIRMED'); assert.equal(sourceRows(recovery), 1)
      assert.equal(recovered.events.filter(e => e.eventType === 'M1_CONFIRMED' && e.resultCode === 'ACCEPTED').length, 1)
      assert.ok((await detail(recovery)).data.allowedActions.includes('evaluation'))
      assert.equal((await action(recovery, 'start', 'worker')).data.status, 'ACCEPTED')
      assert.equal((await source(recovery)).data.state, 'ACCEPTED')
      record.recoveryEvidence = { discardedCommittedAcceptanceResponses: dropped, pendingSurvivedRestart: true,
        evaluationDeniedWhilePending: true, sourceRows: 1, lateStartKeptAccepted: true }
      save()
      passed('A committed acceptance with a discarded response remains non-evaluable across restart; same-ID reconciliation enables evaluation once and late start cannot reopen M1')
    } finally {
      let restoreError
      try { await env.restartWorkflow(state) } catch (error) { restoreError = error }
      finally { proxy.closeAllConnections(); await new Promise(resolve => proxy.close(resolve)) }
      if (restoreError) throw restoreError
    }
  }
  // Leave clearly named unstarted/assigned examples for manual role-based verification.
  await assign(unrelated)
  save()
  const report = { executedAt: new Date().toISOString(), origin, checks,
    recoveryExecuted: process.argv.includes('--recovery'), recoveryEvidence: record.recoveryEvidence || null,
    legacyEvaluationEvidence: record.legacyEvaluationEvidence || null,
    fixture: { rooms: record.rooms, orders: record.orders }, privateAccountFile: '.run/repair-lifecycle-manual-accounts.json',
    timingBoundary: 'Normal-clock HTTP creates genuine new orders. Automatic 24-hour escalation, forced row-lock order and legacy migration/evaluation require separately identified controlled-clock/storage evidence.' }
  fs.writeFileSync(path.join(env.runtime, 'repair-lifecycle-network-verification.json'), JSON.stringify(report, null, 2))
  fs.writeFileSync(path.join(directory, 'verification.json'), JSON.stringify(report, null, 2))
  console.log('Repair lifecycle network verification passed. Private manual credentials remain in the ignored .run directory.')
}
if (require.main === module) main().catch(error => {
  fs.mkdirSync(env.runtime, { recursive: true })
  privateFile(path.join(env.runtime, 'repair-lifecycle-network-failure.json'), { phase, checks, error: error.stack || String(error) })
  console.error(`FAIL repair lifecycle verification during ${phase}; inspect the ignored private failure report.`)
  process.exitCode = 1
})
module.exports = { main }
