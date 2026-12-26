const assert = require('node:assert/strict')
const http = require('node:http')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { ports, runtime, readState, sql, restartWorkflow, requireTestEnvironment } = require('./maintenance-test-env.cjs')
const { createFixture, waitForFixtureWindow, provisionWorker, assignWorker } = require('./verify-maintenance-network.cjs')

const state = readState()
const proxyPort = 18083
let droppedResponses = 0
let discardWriteResponses = true

async function request(route, token, method = 'GET', body, status = 200, headers = {}) {
  const response = await fetch(`http://127.0.0.1:${ports.web}${route}`, {
    method, signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  })
  const payload = await response.json()
  assert.equal(response.status, status, `${method} ${route}: HTTP ${response.status}, code ${payload.code}`)
  return payload.data
}

async function main() {
  await requireTestEnvironment(state)
  const proxy = http.createServer((incoming, outgoing) => {
    const upstream = http.request({ host: '127.0.0.1', port: ports.m1, path: incoming.url,
      method: incoming.method, headers: incoming.headers }, response => {
      if (discardWriteResponses && incoming.method === 'PUT' && incoming.url.startsWith('/internal/v1/')) {
        // Wait for the real M1 response, then discard it after its database transaction completed.
        response.resume()
        response.on('end', () => { droppedResponses++; outgoing.destroy() })
        return
      }
      outgoing.writeHead(response.statusCode, response.headers)
      response.pipe(outgoing)
    })
    upstream.on('error', () => { outgoing.writeHead(502); outgoing.end() })
    incoming.pipe(upstream)
  })
  await new Promise((resolve, reject) => { proxy.once('error', reject); proxy.listen(proxyPort, '127.0.0.1', resolve) })
  try {
    await restartWorkflow(state, `http://127.0.0.1:${proxyPort}`)
    await waitForFixtureWindow()
    const fixture = createFixture(new Date())
    const login = async type => (await request('/api/v1/auth/sessions', '', 'POST', {
      accountType: type, loginName: type === 'ADMIN' ? fixture.adminLogin : fixture.studentLogin, password: fixture.password,
    })).token
    const admin = await login('ADMIN')
    const worker = await provisionWorker(fixture, admin)
    const student = await login('STUDENT')
    const tomorrow = new Date(Date.now() + 32 * 3600000).toISOString().slice(0, 10)
    await request('/api/v1/student/reservations', student, 'POST', {
      seatId: fixture.futureSeat, usageDate: tomorrow,
      startAt: new Date(`${tomorrow}T10:00:00+08:00`).toISOString(), endAt: new Date(`${tomorrow}T11:00:00+08:00`).toISOString(),
    }, 201, { 'Idempotency-Key': crypto.randomUUID() })
    const order = await request('/api/v1/workflow/repairs', student, 'POST', {
      roomId: fixture.roomId, title: '网络响应丢失验收', description: '只丢弃真实M1事务提交后的首次HTTP响应',
    }, 201, { 'Idempotency-Key': crypto.randomUUID() })
    await assignWorker(order.id, worker, admin)
    const pending = await request(`/api/v1/workflow/repairs/${order.id}/start`, worker.token, 'POST', undefined, 202)
    assert.ok(droppedResponses >= 1)
    discardWriteResponses = false
    assert.equal(pending.syncStatus, 'PENDING')
    assert.equal(pending.pendingTarget, 'IN_REPAIR')
    const count = statement => sql(state, statement, state.databases.m1)
    assert.equal(count(`SELECT COUNT(*) FROM room_maintenance_source WHERE work_order_id='${order.id}' AND state='IN_REPAIR';`), '1')
    assert.equal(count(`SELECT COUNT(*) FROM mock_email WHERE recipient_account_id=${fixture.accountId} AND template_code='RESOURCE_CANCELLED';`), '2')
    console.log('PASS M1 commits repair cancellation while its HTTP response is deliberately lost; M3 durably keeps PENDING')

    await restartWorkflow(state, `http://127.0.0.1:${proxyPort}`)
    const restored = await request(`/api/v1/workflow/repairs/${order.id}`, admin)
    assert.equal(restored.syncStatus, 'PENDING')
    const synced = await request(`/api/v1/workflow/repairs/${order.id}/sync`, admin, 'POST')
    assert.equal(synced.syncStatus, 'CONFIRMED')
    assert.equal(synced.status, 'IN_REPAIR')
    assert.equal(count(`SELECT COUNT(*) FROM room_maintenance_source WHERE work_order_id='${order.id}';`), '1')
    assert.equal(count(`SELECT COUNT(*) FROM mock_email WHERE recipient_account_id=${fixture.accountId} AND template_code='RESOURCE_CANCELLED';`), '2')
    await request(`/api/v1/workflow/repairs/${order.id}/completion`, worker.token, 'POST')
    await request(`/api/v1/workflow/repairs/${order.id}/acceptance`, admin, 'POST')
    fs.writeFileSync(path.join(runtime, 'recovery-verification.json'), JSON.stringify({ executedAt: new Date().toISOString(),
      failure: 'M1 committed its real transaction, a test-only proxy discarded its first PUT response',
      processRestarted: 'M3', orderId: order.id, droppedResponses, pendingSurvivedRestart: true,
      sourceRows: 1, cancellationNotifications: 2, recovered: true }, null, 2))
    console.log('PASS Pending survives an M3 restart; querying the original work order confirms it without duplicate source rows or notifications')
  } finally {
    await restartWorkflow(state)
    proxy.closeAllConnections()
    await new Promise(resolve => proxy.close(resolve))
  }
}

main().catch(error => { console.error(error.stack); process.exitCode = 1 })
