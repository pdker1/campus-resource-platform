const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const e = require('./maintenance-test-env.cjs')
const { createFixture, waitForFixtureWindow } = require('./verify-maintenance-network.cjs')

async function main() {
  const state = e.readState()
  await e.requireTestEnvironment(state)
  for (const name of ['inbox', 'mailWeb']) if (!await e.ensureOwnedPort(state, name)) throw new Error('The local SMTP inbox is not ready.')
  await waitForFixtureWindow()
  const fixture = createFixture(new Date())
  const origin = `http://127.0.0.1:${e.ports.web}`
  const query = statement => e.sql(state, statement, state.databases.m1)
  const modePath = path.join(e.runtime, 'mailbox/test-mode.json')
  const receipts = mailId => JSON.parse(fs.readFileSync(path.join(e.runtime, 'mailbox/index.json'), 'utf8'))
    .filter(item => item.messageId === `<booking-email-${mailId}@reservation.local>` && item.recipients.includes(`${fixture.marker}-s@example.invalid`))
  async function request(route, { method = 'GET', token, body, status = 200 } = {}) {
    const response = await fetch(origin + '/api/v1' + route, { method, signal: AbortSignal.timeout(20000),
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body) })
    const value = await response.json()
    assert.equal(response.status, status, `${method} ${route}: HTTP ${response.status}, code ${value.code}`)
    return value.data
  }
  async function waitStatus(mail, expected) {
    for (let attempt = 0; attempt < 80; attempt++) {
      if (query(`SELECT status FROM booking_email_delivery WHERE mock_email_id=${mail};`) === expected) return
      await delay(500)
    }
    throw new Error(`Delivery did not reach ${expected}.`)
  }
  const admin = await request('/auth/sessions', { method: 'POST', body: { accountType: 'ADMIN', loginName: fixture.adminLogin, password: fixture.password } })
  const student = await request('/auth/sessions', { method: 'POST', body: { accountType: 'STUDENT', loginName: fixture.studentLogin, password: fixture.password } })
  let mail
  try {
    fs.writeFileSync(modePath, JSON.stringify({ recipientPrefix: fixture.marker, dropFinalAck: true }))
    await request(`/admin/rooms/${fixture.roomId}/status`, { method: 'PATCH', token: admin.token, body: { resourceStatus: 'DISABLED' } })
    mail = query(`SELECT id FROM mock_email WHERE reservation_id=${fixture.signedReservation} AND template_code='RESOURCE_CANCELLED';`)
    assert.match(mail, /^\d+$/)
    await waitStatus(mail, 'UNCERTAIN')
    assert.equal(receipts(mail).length, 1)
    const before = await request(`/admin/mock-emails/${mail}`, { token: admin.token })
    assert.equal(before.deliveryStatus, 'UNCERTAIN'); assert.equal(before.deliveryAttemptCount, 1)
    assert.equal(query(`SELECT status FROM reservation WHERE id=${fixture.signedReservation};`), 'CANCELLED')
    assert.equal(query(`SELECT COUNT(*) FROM violation_record WHERE student_id=${fixture.studentId};`), '0')
    const originalPid = state.processes.m1.pid
    await e.restartReservation(state)
    assert.notEqual(state.processes.m1.pid, originalPid)
    await delay(6000)
    assert.equal(query(`SELECT status FROM booking_email_delivery WHERE mock_email_id=${mail};`), 'UNCERTAIN')
    assert.equal(receipts(mail).length, 1)
    await request(`/admin/mock-emails/${mail}/delivery-retries`, { method: 'POST', token: student.token,
      body: { reason: '无权重试测试', acceptDuplicateRisk: true }, status: 403 })
    await request(`/admin/mock-emails/${mail}/delivery-retries`, { method: 'POST', token: admin.token,
      body: { reason: '核对后未接受重复风险', acceptDuplicateRisk: false }, status: 409 })
    fs.writeFileSync(modePath, '{}')
    await request(`/admin/mock-emails/${mail}/delivery-retries`, { method: 'POST', token: admin.token,
      body: { reason: '本机已核对收件，明确接受重复风险验证重试', acceptDuplicateRisk: true } })
    await waitStatus(mail, 'ACCEPTED'); assert.equal(receipts(mail).length, 2)
    assert.equal(query(`SELECT COUNT(*) FROM mock_email WHERE reservation_id=${fixture.signedReservation} AND template_code='RESOURCE_CANCELLED';`), '1')
    assert.equal(query(`SELECT COUNT(*) FROM operation_log WHERE action_type='RETRY_BOOKING_EMAIL' AND object_id=${mail};`), '1')
    const report = { checkedAt: new Date().toISOString(), scope: 'real isolated M1 HTTP, actual M1 process restart, and local SMTP',
      mailId: mail, reservationId: fixture.signedReservation, roomId: fixture.roomId,
      cancellationCommittedDuringSmtpFault: true, violationCount: 0, statusBeforeRestart: 'UNCERTAIN',
      m1ProcessRestarted: state.processes.m1.pid !== originalPid,
      m1PidBeforeRestart: originalPid, m1PidAfterRestart: state.processes.m1.pid,
      statusAfterRestart: 'UNCERTAIN', automaticReceiptsBeforeExplicitRetry: 1,
      finalStatus: 'ACCEPTED', finalReceipts: 2, mailAuditRows: 1, retryAuditRows: 1,
      receipts: receipts(mail).map(({ id, filename, sha256, messageId, receivedAt }) => ({ id, filename, sha256, messageId, receivedAt })),
      ui: origin + '/login', inbox: `http://127.0.0.1:${e.ports.mailWeb}/`,
      limitation: 'SMTP acceptance and local receipt are verified; real external mail and user read status are not tested.' }
    fs.writeFileSync(path.join(e.runtime, 'smtp-network-verification.json'), JSON.stringify(report, null, 2))
    fs.writeFileSync(path.join(e.runtime, 'smtp-test-accounts.json'), JSON.stringify({ adminLogin: fixture.adminLogin,
      studentLogin: fixture.studentLogin, password: fixture.password, roomId: fixture.roomId,
      reservationId: fixture.signedReservation, mailId: mail }, null, 2), { mode: 0o600 })
    console.log(JSON.stringify(report, null, 2))
  } finally { fs.writeFileSync(modePath, '{}') }
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1 })
