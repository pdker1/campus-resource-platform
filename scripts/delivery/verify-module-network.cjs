// Real public-HTTP behavior gate for the dedicated deployment environments. No direct business SQL.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const { setTimeout: delay } = require('node:timers/promises')
const runtime = require('./runtime.cjs')
const { argumentsOf } = require('./manager.cjs')
let phase = 'environment ownership'
async function main(argv = process.argv.slice(2)) {
  const { options } = argumentsOf(['verify', ...argv]), name = options.environment
  if (!['test', 'production-rehearsal'].includes(name)) throw Error('Functional fixtures are restricted to the dedicated test or rehearsal environment')
  const state = runtime.load(name)
  if (!state?.current) throw Error('Deploy a verified complete bundle first')
  for (const service of ['mysql', 'redis', 'm1', 'workflow', 'web']) if (!runtime.inspect(state, service)) throw Error('All owned modules must be running')
  runtime.verifyDataDirectory(state)
  const secret = runtime.secrets(state), origin = `http://127.0.0.1:${state.ports.web}`, checks = []
  const marker = `net-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`
  const credentials = { system: { accountType: 'ADMIN', loginName: secret.bootstrapLogin, password: secret.bootstrapPassword } }
  const privateFile = path.join(runtime.root, 'secrets/manual', name + '-' + marker + '.json')
  const record = { createdAt: new Date().toISOString(), environment: name, origin, accounts: credentials, fixture: {} }
  const save = () => runtime.write(privateFile, record)
  save()
  const password = () => 'Net3-' + crypto.randomBytes(15).toString('hex')
  async function request(route, { token, method = 'GET', body, headers = {}, status = 200, internal = false } = {}) {
    const response = await fetch((internal ? `http://127.0.0.1:${state.ports.m1}` : origin) + route, {
      method, signal: AbortSignal.timeout(20000), headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
    })
    const value = await response.json()
    assert.ok((Array.isArray(status) ? status : [status]).includes(response.status), `${method} ${route}: HTTP ${response.status}, code ${value.code}`)
    if (response.status < 400) assert.equal(value.code, 0)
    return { data: value.data, status: response.status, message: value.message }
  }
  async function login(account) { return (await request('/api/v1/auth/sessions', { method: 'POST', body: account })).data.token }
  const admin = await login(credentials.system)
  const version = await fetch(origin + '/__delivery/version').then(r => r.json())
  assert.equal(version.manifestSha256, state.current.manifestSha256)
  checks.push('Nginx serves the attested full-bundle version and the explicit bootstrap identity authenticates through M1')
  phase = 'new public-HTTP fixture'
  const departments = (await request('/api/v1/dictionaries/departments', { token: admin })).data
  const floors = (await request('/api/v1/dictionaries/floors', { token: admin })).data
  if (!departments.length || !floors.length) throw Error('Explicit demonstration position data is required; deploy test with --examples true')
  const room = (await request('/api/v1/admin/rooms', { token: admin, method: 'POST', status: 201, body: {
    name: '交付网络 ' + marker, roomType: 'PUBLIC', buildingFloorId: floors[0].id,
    locationDescription: '独立交付环境新建HTTP夹具，非原演示数据', openHour: 0, closeHour: 24,
  } })).data
  const seats = []
  for (let columnNo = 1; columnNo <= 2; columnNo++) seats.push((await request(`/api/v1/admin/rooms/${room.id}/seats`, {
    token: admin, method: 'POST', status: 201, body: { rowNo: 1, columnNo, hasPower: columnNo === 1 },
  })).data)
  credentials.student = { accountType: 'STUDENT', loginName: marker + '-s', password: password() }; save()
  await request('/api/v1/admin/students', { token: admin, method: 'POST', status: 201, body: {
    loginName: credentials.student.loginName, name: '交付隔离学生', departmentId: departments[0].id,
    email: credentials.student.loginName + '@example.invalid', initialPassword: credentials.student.password,
  } })
  let student = await login(credentials.student)
  const changedPassword = password()
  await request('/api/v1/auth/password-changes', { token: student, method: 'POST', body: {
    currentPassword: credentials.student.password, newPassword: changedPassword, confirmPassword: changedPassword,
  } })
  credentials.student.password = changedPassword; save(); student = await login(credentials.student)
  const identity = (await request('/api/v1/auth/me', { token: student })).data
  const calendar = (await request('/api/v1/student/reservation-calendar', { token: student })).data
  const date = new Date(Date.parse(calendar.serverTime) + 8 * 3600000 + 86400000).toISOString().slice(0, 10)
  const hour = h => new Date(`${date}T${String(h).padStart(2, '0')}:00:00+08:00`).toISOString()
  const interval = (start, end) => ({ usageDate: date, startAt: hour(start), endAt: hour(end) })
  const booking = async (start, end, status = 201) => request('/api/v1/student/reservations', { token: student, method: 'POST', status,
    headers: { 'Idempotency-Key': crypto.randomUUID() }, body: { seatId: seats[0].id, ...interval(start, end) } })
  const map = async (start, end, status = 200) => request(`/api/v1/student/rooms/${room.id}/seat-map?${new URLSearchParams(interval(start, end))}`, { token: student, status })
  record.fixture = { roomId: room.id, seatIds: seats.map(s => s.id), studentAccountId: identity.accountId, usageDate: date }; save()
  phase = 'M1 reservation and cancellation'
  const personal = (await booking(10, 11)).data
  assert.equal(personal.status, 'RESERVED')
  await request(`/api/v1/student/reservations/${personal.id}/cancellations`, { token: student, method: 'POST' })
  assert.equal((await request(`/api/v1/student/reservations/${personal.id}`, { token: student })).data.status, 'CANCELLED')
  assert.equal((await map(10, 11)).data.seats.filter(s => s.availability === 'FREE').length, 2)
  checks.push('M1 creates and cancels a real one-hour personal reservation, retains its history and releases the seat')
  phase = 'M2 three-account approval and M1 room projection'
  const role = (await request('/api/v1/admin/access/roles', { token: admin, method: 'POST', status: 201,
    body: { name: '交付初审 ' + marker, scopeType: 'ASSIGNED_ROOMS', permissions: ['resource.read', 'classroom.review'] } })).data
  credentials.reviewer = { accountType: 'ADMIN', loginName: marker + '-r', password: password() }; save()
  const reviewerAccount = (await request('/api/v1/admin/access/accounts', { token: admin, method: 'POST', status: 201, body: {
    loginName: credentials.reviewer.loginName, email: credentials.reviewer.loginName + '@example.invalid', initialPassword: credentials.reviewer.password,
    roleIds: [role.id], roomIds: [room.id],
  } })).data
  const reviewer = await login(credentials.reviewer)
  await request(`/api/v1/admin/classroom-applicants/${identity.accountId}`, { token: admin, method: 'PATCH', body: { eligible: true, expectedVersion: '0' } })
  await request(`/api/v1/admin/rooms/${room.id}/classroom-booking`, { token: admin, method: 'PATCH', body: { enabled: true } })
  const application = (await request('/api/v1/workflow/classroom-applications', { token: student, method: 'POST', status: 201,
    headers: { 'Idempotency-Key': crypto.randomUUID() }, body: { roomId: room.id, startAt: hour(10), endAt: hour(11), purpose: '交付网络审批' } })).data
  async function action(id, suffix, token, body, statuses = 200) {
    const list = Array.isArray(statuses) ? statuses : [statuses]
    for (let i = 0; i < 3; i++) {
      const result = await request(id + '/' + suffix, { token, method: 'POST', body, status: [...new Set([...list, 409, 503])] })
      if ((result.status === 503 || String(result.message).includes('正在处理中')) && i < 2) { await delay(150); continue }
      assert.ok(list.includes(result.status), `${suffix}: unexpected HTTP ${result.status}`); return result.data
    }
  }
  const appPath = '/api/v1/workflow/classroom-applications/' + application.id
  assert.equal((await action(appPath, 'initial-approval', reviewer)).status, 'PENDING_FINAL')
  assert.equal((await action(appPath, 'final-approval', admin)).status, 'APPROVED')
  assert.ok((await map(10, 11)).data.seats.every(s => s.availability === 'OCCUPIED'))
  await booking(10, 11, 409)
  const appSource = (await request(`/internal/v1/rooms/${room.id}/classroom-applications/${application.id}`,
    { internal: true, headers: { 'X-Service-Token': secret.serviceToken } })).data
  assert.equal(appSource.state, 'ACTIVE'); assert.equal(appSource.sourceModule, 'M2')
  checks.push('M2 uses three distinct accounts and explicit room initial review; final approval actually occupies every M1 room seat and rejects personal overlap')
  phase = 'M3 execution and source independence'
  const future = (await booking(11, 12)).data
  const repair = (await request('/api/v1/workflow/repairs', { token: student, method: 'POST', status: 201,
    headers: { 'Idempotency-Key': crypto.randomUUID() }, body: { roomId: room.id, title: '交付维修 ' + marker, description: '全公开HTTP流水线联动' } })).data
  const dispatch = (await request('/api/v1/admin/access/permissions', { token: admin })).data.some(p => p.key === 'repair.work')
  let worker = admin
  if (dispatch) {
    const workerRole = (await request('/api/v1/admin/access/roles', { token: admin, method: 'POST', status: 201,
      body: { name: '交付维修 ' + marker, scopeType: 'ASSIGNED_ROOMS', permissions: ['resource.read', 'repair.work'] } })).data
    credentials.worker = { accountType: 'ADMIN', loginName: marker + '-w', password: password() }; save()
    const account = (await request('/api/v1/admin/access/accounts', { token: admin, method: 'POST', status: 201, body: {
      loginName: credentials.worker.loginName, email: credentials.worker.loginName + '@example.invalid', initialPassword: credentials.worker.password,
      roleIds: [workerRole.id], roomIds: [room.id],
    } })).data
    worker = await login(credentials.worker)
    await action('/api/v1/workflow/repairs/' + repair.id, 'assignment', admin, { assigneeAccountId: account.id })
  }
  const repairPath = '/api/v1/workflow/repairs/' + repair.id
  assert.equal((await action(repairPath, 'start', worker)).status, 'IN_REPAIR')
  await request(`/api/v1/student/rooms/${room.id}`, { token: student, status: 409 })
  const cancelled = (await request(`/api/v1/student/reservations/${future.id}`, { token: student })).data
  assert.equal(cancelled.status, 'CANCELLED'); assert.equal(cancelled.cancelReason, 'RESOURCE_DISABLED')
  assert.equal((await action(repairPath, 'completion', worker)).status, 'AWAITING_ACCEPTANCE')
  await request(`/api/v1/student/rooms/${room.id}`, { token: student, status: 409 })
  assert.equal((await action(repairPath, 'acceptance', admin)).status, 'ACCEPTED')
  const restored = (await request(`/api/v1/student/rooms/${room.id}`, { token: student })).data
  assert.equal(restored.maintenanceBlocked, false)
  assert.ok((await map(10, 11)).data.seats.every(s => s.availability === 'OCCUPIED'))
  assert.equal((await map(11, 12)).data.seats.filter(s => s.availability === 'FREE').length, 2)
  const restoredPersonal = (await booking(11, 12)).data
  assert.notEqual(restoredPersonal.id, future.id)
  if (dispatch) assert.equal((await action(repairPath, 'evaluation', student, { rating: 5, comment: '流水线真实联动已核实' })).rating, 5)
  const repairSource = (await request(`/internal/v1/rooms/${room.id}/maintenance-orders/${repair.id}`,
    { internal: true, headers: { 'X-Service-Token': secret.serviceToken } })).data
  assert.equal(repairSource.state, 'ACCEPTED'); assert.equal(repairSource.sourceModule, 'M3')
  checks.push('M3 actual execution hides the M1 room and cancels a future personal reservation; completion retains the block and acceptance releases only M3 while M2 remains occupied')
  if (dispatch) checks.push('The dispatch-version M3 chain assigns an explicit worker, separates acceptance and records the original reporter evaluation')
  record.fixture = { ...record.fixture, initialCancelledReservationId: personal.id, repairCancelledReservationId: future.id,
    restoredReservationId: restoredPersonal.id, classroomApplicationId: application.id, initialReviewerId: reviewerAccount.id,
    initialReviewerRoleId: role.id, repairId: repair.id, repairFlow: dispatch ? 'DISPATCH_V1' : 'LEGACY' }; save()
  const report = { checkedAt: new Date().toISOString(), environment: name, sourceCommit: state.current.sourceCommit,
    manifestSha256: state.current.manifestSha256, checks, fixture: record.fixture,
    businessWrites: 'All identities, resources, reservations, application decisions, repairs and evaluations use real HTTP. SQL is used only for the initial owned-directory verification.',
    privateAccounts: path.relative(runtime.root, privateFile).replaceAll('\\', '/') }
  runtime.write(path.join(runtime.root, 'evidence', name + '-module-network.json'), report)
  console.log(JSON.stringify(report, null, 2))
  return report
}
if (require.main === module) main().catch(error => { console.error(`Module behavior gate failed during ${phase}: ${error instanceof SyntaxError ? 'malformed HTTP JSON' : error.message}`); process.exitCode = 1 })
module.exports = { main }
