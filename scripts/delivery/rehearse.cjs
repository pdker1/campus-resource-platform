// Technical rehearsal identity only. This never approves or deploys formal production.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const runtime = require('./runtime.cjs')
const artifact = require('./artifact.cjs')
const manager = require('./manager.cjs')
const modules = require('./verify-module-network.cjs')
async function main(argv = process.argv.slice(2)) {
  const { options } = manager.argumentsOf(['rehearse', ...argv])
  const environment = 'production-rehearsal'
  for (const key of ['manifest-a', 'manifest-b', 'attestation-a', 'attestation-b', 'repository', 'tag-prefix']) if (!options[key]) throw Error('Missing explicit rehearsal option: ' + key)
  const a = artifact.verify(options['manifest-a'], environment, options['attestation-a'])
  const b = artifact.verify(options['manifest-b'], environment, options['attestation-b'])
  if (a.manifest.sourceCommit === b.manifest.sourceCommit) throw Error('Rehearsal requires two different real source commits')
  if (a.schemaFingerprint !== b.schemaFingerprint || a.manifest.businessBaselineCommit !== b.manifest.businessBaselineCommit) throw Error('Rehearsal A/B must have an explicitly identical schema/business baseline')
  const tagA = options['tag-prefix'] + '-a', tagB = options['tag-prefix'] + '-b'
  const release = (verified, tag) => manager.main(['release', '--environment', environment, '--manifest', verified.file,
    '--attestation', verified.attestationPath, '--repository', options.repository, '--tag', tag, '--actor', 'REHEARSAL_AUTOMATION', '--examples', 'true'])
  const releasedA = await release(a, tagA)
  const behavior = await modules.main(['--environment', environment])
  const state = runtime.load(environment), secret = runtime.secrets(state), origin = `http://127.0.0.1:${state.ports.web}`
  const accounts = JSON.parse(fs.readFileSync(path.join(runtime.root, behavior.privateAccounts), 'utf8')).accounts
  async function request(route, token, method = 'GET', body, status = 200) {
    const response = await fetch(origin + route, { method, signal: AbortSignal.timeout(20000),
      headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body) })
    const json = await response.json(); assert.equal(response.status, status, route + ': HTTP ' + response.status)
    if (status < 400) assert.equal(json.code, 0)
    return json.data
  }
  const login = account => request('/api/v1/auth/sessions', null, 'POST', account).then(r => r.token)
  let admin = await login({ accountType: 'ADMIN', loginName: secret.bootstrapLogin, password: secret.bootstrapPassword })
  let student = await login(accounts.student)
  const fixture = behavior.fixture
  const grantPage = await request('/api/v1/admin/access/accounts?pageSize=100', admin)
  const reviewer = grantPage.items.find(v => v.id === fixture.initialReviewerId)
  assert.ok(reviewer)
  await request('/api/v1/admin/access/accounts/' + reviewer.id + '/grants', admin, 'PUT', { roleIds: [], roomIds: [], expectedVersion: reviewer.version })
  const policyPath = '/api/v1/admin/system/reservation-policy'
  const beforePolicy = await request(policyPath, admin)
  let policyRestored = false
  try {
    await request(policyPath, admin, 'PATCH', { maxSingleHours: 6, expectedVersion: beforePolicy.version })
    async function snapshot() {
      const page = await request('/api/v1/admin/access/accounts?pageSize=100', admin)
      const account = page.items.find(v => v.id === fixture.initialReviewerId)
      assert.deepEqual(account.roleIds, []); assert.deepEqual(account.roomIds, [])
      const result = { policy: await request(policyPath, admin), revokedReviewer: account,
        personal: [], classroom: await request('/api/v1/workflow/classroom-applications/' + fixture.classroomApplicationId, student),
        repair: await request('/api/v1/workflow/repairs/' + fixture.repairId, student) }
      for (const id of [fixture.initialCancelledReservationId, fixture.repairCancelledReservationId, fixture.restoredReservationId]) result.personal.push(await request('/api/v1/student/reservations/' + id, student))
      assert.equal(result.policy.maxSingleHours, 6)
      return result
    }
    const before = await snapshot(), beforeHash = artifact.sha(JSON.stringify(before))
    const releasedB = await release(b, tagB)
    // Sessions and data remain on their existing dedicated Redis/MySQL instances.
    assert.equal(artifact.sha(JSON.stringify(await snapshot())), beforeHash)
    // Persist a genuine B-only order so the rollback also proves new data is retained.
    const createB = await fetch(origin + '/api/v1/workflow/repairs', { method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { Authorization: 'Bearer ' + admin, 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
      body: JSON.stringify({ roomId: fixture.roomId, title: 'B版本新写入保留核验', description: '回退只切应用，不撤销此条业务事实。' }) })
    assert.equal(createB.status, 201); const newOrder = (await createB.json()).data
    const rolled = await manager.main(['rollback', '--environment', environment, '--tag', tagA, '--actor', 'REHEARSAL_AUTOMATION'])
    assert.equal(artifact.sha(JSON.stringify(await snapshot())), beforeHash)
    assert.equal((await request('/api/v1/workflow/repairs/' + newOrder.id, admin)).id, newOrder.id)
    const finalVersion = await fetch(origin + '/__delivery/version').then(r => r.json())
    assert.equal(finalVersion.tag, tagA); assert.equal(finalVersion.sourceCommit, a.manifest.sourceCommit)
    assert.equal(runtime.load(environment).instanceId, state.instanceId)
    const policy = await request(policyPath, admin)
    await request(policyPath, admin, 'PATCH', { maxSingleHours: beforePolicy.maxSingleHours, expectedVersion: policy.version })
    policyRestored = true
    const report = { checkedAt: new Date().toISOString(), environment, actor: 'REHEARSAL_AUTOMATION', humanApprovalClaimed: false,
      releaseA: releasedA, releaseB: releasedB, rollbackA: rolled, businessSnapshotSha256: beforeHash,
      originalBusinessFactsPreservedAfterB: true, originalBusinessFactsPreservedAfterRollback: true,
      revokedGrantsNotRestoredBySeed: true, changedParameterNotResetBySeed: true, bCreatedRepairSurvivesRollback: newOrder.id,
      originalMaxSingleHours: beforePolicy.maxSingleHours, finalMaxSingleHours: beforePolicy.maxSingleHours,
      databaseDowngradeAttempted: false, physicalStorageInstancePreserved: true, finalVersion,
      moduleBehaviorReport: environment + '-module-network.json', manualAccountFile: behavior.privateAccounts }
    runtime.write(path.join(runtime.root, 'evidence/release-rehearsal-verification.json'), report)
    console.log(JSON.stringify(report, null, 2)); return report
  } finally {
    if (!policyRestored) {
      try {
        const policy = await request(policyPath, admin)
        if (policy.maxSingleHours === 6) await request(policyPath, admin, 'PATCH', { maxSingleHours: beforePolicy.maxSingleHours, expectedVersion: policy.version })
        else if (policy.maxSingleHours !== beforePolicy.maxSingleHours) throw Error('Another policy change is present')
      } catch {
        console.error('Rehearsal parameter restoration remains pending; inspect only its dedicated environment before retrying.')
        process.exitCode = 1
      }
    }
  }
}
if (require.main === module) main().catch(error => { console.error(error instanceof SyntaxError ? 'Malformed rehearsal HTTP JSON' : error.message); process.exitCode = 1 })
module.exports = { main }
