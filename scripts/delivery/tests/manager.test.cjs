const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const artifact = require('../artifact.cjs')
const approval = require('../approval.cjs')
const runtime = require('../runtime.cjs')
const manager = require('../manager.cjs')
const { hashTree, attestationPayload } = require('../../ci/artifact-integrity.cjs')

test('the isolated environments have separate physical storage and no original demo ports', () => {
  const ports = Object.values(runtime.environments).flatMap(Object.values)
  assert.equal(new Set(ports).size, ports.length)
  for (const forbidden of [3306, 6379, 13306, 16379, 18080, 18081, 18082, 23306, 26379]) assert.ok(!ports.includes(forbidden))
  for (const name of Object.keys(runtime.environments)) assert.match(runtime.databaseBindings(name).workflow, /^fudan_workflow(?:_[A-Za-z0-9]+)*$/)
})
test('each environment supplies only its own booking mail settings to M1', () => {
  assert.deepEqual(runtime.bookingEmailEnvironment('production'), { BOOKING_EMAIL_ENABLED: 'false' })
  for (const name of ['test', 'production-rehearsal']) {
    const mail = runtime.bookingEmailEnvironment(name, { enabled: true })
    assert.equal(mail.BOOKING_EMAIL_HOST, '127.0.0.1')
    assert.equal(mail.BOOKING_EMAIL_PORT, '12525')
    assert.equal(mail.BOOKING_EMAIL_START_TLS_REQUIRED, 'false')
    assert.throws(() => runtime.bookingEmailEnvironment(name, { enabled: true, host: 'external.example.invalid' }), /loopback/)
  }
  const production = { enabled: true, host: 'mail.example.invalid', port: 587, from: 'booking@example.invalid',
    username: 'example', password: 'synthetic' }
  const mail = runtime.bookingEmailEnvironment('production', production)
  assert.equal(mail.BOOKING_EMAIL_USERNAME, production.username)
  assert.equal(mail.BOOKING_EMAIL_PASSWORD, production.password)
  assert.equal(mail.BOOKING_EMAIL_START_TLS_REQUIRED, 'true')
  const state = { ports: runtime.environments.test, accounts: { workflow: 'wf' }, databases: { workflow: 'wf_test' } }
  const wf = runtime.isolatedEnvironment(runtime.workflowEnvironment(state, { bookingEmail: production, serviceToken: 'workflow-only' }), mail)
  assert.ok(!Object.keys(wf).some(key => key.startsWith('BOOKING_EMAIL_')))
  assert.ok(!Object.values(wf).includes(production.password))
  assert.throws(() => runtime.bookingEmailEnvironment('production', { ...production, startTlsRequired: false }), /STARTTLS/)
  assert.throws(() => runtime.bookingEmailEnvironment('production', { ...production, port: 0 }),
    { message: 'Invalid booking email transport settings' })
})
test('assistant model settings are forwarded only to workflow and never invented', () => {
  const parent = { DEEPSEEK_API_KEY: 'synthetic-key', DEEPSEEK_MODEL: 'deepseek-flash', DEEPSEEK_BASE_URL: '', OTHER_SECRET: 'no' }
  assert.deepEqual(runtime.assistantEnvironment(parent), { DEEPSEEK_API_KEY: 'synthetic-key', DEEPSEEK_MODEL: 'deepseek-flash' })
  assert.deepEqual(runtime.assistantEnvironment({}), {})
  const state = { ports: runtime.environments.test, accounts: { workflow: 'wf' }, databases: { workflow: 'wf_test' } }
  const original = process.env.DEEPSEEK_API_KEY
  try {
    process.env.DEEPSEEK_API_KEY = 'synthetic-key'
    const wf = runtime.workflowEnvironment(state, { workflowPassword: 'p', serviceToken: 't' })
    assert.equal(wf.DEEPSEEK_API_KEY, 'synthetic-key')
    const isolated = runtime.isolatedEnvironment(wf, parent)
    assert.equal(isolated.DEEPSEEK_API_KEY, 'synthetic-key')
    assert.ok(!Object.keys(runtime.bookingEmailEnvironment('production')).some(key => key.startsWith('DEEPSEEK_')));
  } finally {
    if (original === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = original
  }
})
test('unknown environments and escaped artifact roots are rejected', () => {
  assert.throws(() => manager.argumentsOf(['deploy', '--environment', 'default']))
  assert.throws(() => runtime.confined(runtime.root, path.join(runtime.root, '..', 'maintenance-network')))
})
test('a cold install and subsequent deployment read the same isolated SMTP file before consuming approval', async t => {
  let state = null, insideLock = false
  const read = runtime.readBookingEmailEnvironment
  const trace = []
  t.mock.method(runtime, 'load', () => state)
  t.mock.method(runtime, 'withLock', async (_, action) => {
    insideLock = true
    try { return await action() } finally { insideLock = false }
  })
  t.mock.method(approval, 'validate', () => ({ payload: {} }))
  t.mock.method(approval, 'consume', () => trace.push('consumed'))
  t.mock.method(runtime, 'prepare', () => { trace.push('prepared'); throw Error('unexpected preparation') })
  t.mock.method(runtime, 'stopApps', () => trace.push('stopped'))
  t.mock.method(runtime, 'readBookingEmailEnvironment', name => read(name, file => {
    assert.ok(insideLock)
    trace.push(file)
    return '{"enabled":true,"password":"private-test-only",'
  }))
  const file = path.join(runtime.root, 'secrets/booking-email/production.json')
  for (state of [null, { environment: 'production' }]) {
    await assert.rejects(() => manager.deployVerified({ manifest: {} }, { environment: 'production' }),
      { message: 'Invalid JSON in the private booking email configuration' })
    assert.deepEqual(trace.splice(0), [file])
  }
  assert.throws(() => read('../production'), /Unknown delivery environment/)
  assert.deepEqual(read('test', () => { throw Object.assign(Error(), { code: 'ENOENT' }) }), { BOOKING_EMAIL_ENABLED: 'false' })
  assert.throws(() => read('test', () => { throw Object.assign(Error(), { code: 'EACCES' }) }), /Cannot read/)
  assert.equal(read('test', () => '\uFEFF{"enabled":true}').BOOKING_EMAIL_ENABLED, 'true')
})
test('matching a PID alone is insufficient to stop or adopt another listener', () => {
  const state = { directory: path.join(runtime.root, 'environments/test'), instanceId: 'owned', processes: {
    m1: { pid: 11, executable: 'C:/java.exe', started: '1', instanceId: 'owned', listener: { pid: 11, executable: 'C:/java.exe', started: '1' } },
  } }
  const process = { pid: 11, parentPid: 1, executable: 'C:/java.exe', started: '1', commandLine: 'java -jar ' + state.directory + '/versions/a.jar' }
  assert.equal(runtime.checkObserved(state, 'm1', { pids: [11], processes: [process] }), true)
  assert.throws(() => runtime.checkObserved(state, 'm1', { pids: [11], processes: [{ ...process, started: '2' }] }))
  assert.throws(() => runtime.checkObserved(state, 'm1', { pids: [12], processes: [{ ...process, pid: 12 }] }))
  assert.throws(() => runtime.checkObserved(state, 'm1', { pids: [11], processes: [{ ...process, commandLine: 'java -jar D:/unrelated/app.jar' }] }))
  assert.throws(() => runtime.checkObserved({ ...state, instanceId: 'another' }, 'm1', { pids: [11], processes: [process] }))
})
test('only the recorded listener tree is accepted, including Nginx child workers', () => {
  const directory = path.join(runtime.root, 'environments/test')
  const state = { directory, instanceId: 'owned', processes: { web: { pid: 10, executable: 'C:/nginx.exe', started: '1', instanceId: 'owned', listener: { pid: 12, executable: 'C:/nginx.exe', started: '2' } } } }
  const parent = { pid: 10, parentPid: 1, executable: 'C:/nginx.exe', started: '1', commandLine: 'nginx -p ' + directory }
  const child = { pid: 12, parentPid: 10, executable: 'C:/nginx.exe', started: '2', commandLine: 'nginx' }
  assert.equal(runtime.checkObserved(state, 'web', { pids: [12], processes: [parent, child] }), true)
  assert.throws(() => runtime.checkObserved(state, 'web', { pids: [12], processes: [parent, { ...child, parentPid: 99 }] }))
  assert.throws(() => runtime.checkObserved(state, 'web', { pids: [12, 13], processes: [parent, child] }))
})
test('human production approval cannot be synthesized by noninteractive CI or a rehearsal identity', async () => {
  assert.throws(() => approval.validate(undefined, {}, 'release/x', 'deploy'), /human approval/)
  if (!process.stdin.isTTY) await assert.rejects(() => approval.approve({}, 'release/x', 'deploy'), /interactive terminal/)
  assert.throws(() => manager.gate('production-rehearsal', {}, {}, 'deploy'), /REHEARSAL_AUTOMATION/)
})
test('cold-install authority survives failure but existing administrators and revoked grants are never repaired implicitly', () => {
  const decide = changes => manager.bootstrapDecision({ coldIntent: false, hasReceipt: false, systemAdministrators: 0, hasAccessModel: true, ...changes })
  assert.equal(decide({ coldIntent: true }), 'COMPLETE_COLD_INITIALIZATION')
  assert.equal(decide({ systemAdministrators: 1 }), 'RETAIN_EXISTING_ADMINISTRATORS')
  assert.equal(decide({ coldIntent: true, systemAdministrators: 1 }), 'RETAIN_EXISTING_ADMINISTRATORS')
  assert.equal(decide({}), 'EXPLICIT_BOOTSTRAP_REQUIRED')
  assert.equal(decide({ hasReceipt: true }), 'VERIFY_OWNED_RECEIPT')
  assert.equal(decide({ hasAccessModel: false }), 'LEGACY_MODEL_WITHOUT_BOOTSTRAP')
})
test('source and web digests bind raw file content and relative names', () => {
  fs.mkdirSync(runtime.root, { recursive: true })
  const directory = fs.mkdtempSync(path.join(runtime.root, 'unit-hash-'))
  fs.writeFileSync(path.join(directory, 'a'), 'one')
  assert.equal(artifact.hashTree(directory), hashTree(directory))
  const before = hashTree(directory)
  fs.renameSync(path.join(directory, 'a'), path.join(directory, 'b'))
  assert.notEqual(hashTree(directory), before)
  fs.writeFileSync(path.join(directory, 'b'), 'two')
  assert.notEqual(hashTree(directory), before)
  assert.throws(() => artifact.component(directory, '../escape', 'file'))
  assert.throws(() => artifact.component(directory, path.resolve(directory, 'b'), 'file'))
})
test('runtime configuration variants and build caches cannot enter a source bundle', () => {
  for (const file of ['.env', 'server/.env.local', 'web/.envrc', 'server/application-local.yaml', 'server/application-local.yml', '.tools/cache/value', 'server/target/app.jar', 'web/dist/index.html']) assert.equal(artifact.forbiddenSourcePath(file), true, file)
  for (const file of ['web/src/env.d.ts', 'server/src/main/resources/application.yml', 'plugins/campus-agent/cli.cjs']) assert.equal(artifact.forbiddenSourcePath(file), false, file)
})
test('an interrupted artifact copy stays unpublished and the same immutable release retries successfully', () => {
  const directory = fs.mkdtempSync(path.join(runtime.root, 'unit-stage-'))
  const inputs = path.join(directory, 'inputs'); fs.mkdirSync(inputs)
  const components = {}, entries = {}
  for (const name of ['m1', 'workflow']) { components[name] = path.join(inputs, name + '.jar'); fs.writeFileSync(components[name], name); entries[name] = { sha256: artifact.sha(name) } }
  for (const name of ['web', 'source']) { components[name] = path.join(inputs, name); fs.mkdirSync(components[name]); fs.writeFileSync(path.join(components[name], 'entry'), name); entries[name] = { treeSha256: hashTree(components[name]) } }
  const verified = { manifestSha256: 'd'.repeat(64), components, manifest: { components: entries } }
  const expected = path.join(directory, 'versions', verified.manifestSha256), original = fs.copyFileSync
  let copies = 0
  fs.copyFileSync = (...args) => { if (++copies === 2) throw Error('Injected interrupted copy'); return original(...args) }
  try { assert.throws(() => artifact.stage(verified, { directory }), /Injected interrupted copy/) }
  finally { fs.copyFileSync = original }
  assert.equal(fs.existsSync(expected), false)
  assert.equal(artifact.stage(verified, { directory }), expected)
  assert.equal(fs.readFileSync(path.join(expected, 'workflow/app.jar'), 'utf8'), 'workflow')
  assert.equal(artifact.stage(verified, { directory }), expected)
  fs.writeFileSync(path.join(expected, 'm1/app.jar'), 'changed')
  assert.throws(() => artifact.stage(verified, { directory }), /modified/)
})
test('a retained versions junction cannot redirect staging into an unrelated directory', () => {
  const base = fs.mkdtempSync(path.join(runtime.root, 'unit-stage-link-')), owned = path.join(base, 'owned'), other = path.join(base, 'other')
  fs.mkdirSync(owned); fs.mkdirSync(other)
  fs.symlinkSync(other, path.join(owned, 'versions'), 'junction')
  assert.throws(() => artifact.stage({ manifestSha256: 'e'.repeat(64) }, { directory: owned }), /must not be indirect/)
  assert.deepEqual(fs.readdirSync(other), [])
})
test('attestation uses the same controller canonical payload and purpose cannot be swapped', () => {
  const a = { schemaVersion: 1, manifestSha256: 'a'.repeat(64), sourceCommit: 'b'.repeat(40), pipelineCommit: 'c'.repeat(40), runId: '12', verificationPassed: true, purpose: 'test' }
  assert.equal(artifact.attestationPayload(a), attestationPayload(a))
  const sign = value => crypto.createHmac('sha256', Buffer.alloc(32, 9)).update(attestationPayload(value)).digest('hex')
  assert.notEqual(sign(a), sign({ ...a, purpose: 'production' }))
})
test('rollback refuses unknown schema compatibility before acquiring or writing an environment', async () => {
  await assert.rejects(() => manager.deployVerified({ manifest: {}, schemaFingerprint: 'unproven' }, { environment: 'test' }, 'rollback'), /schema contract/)
  const original = runtime.load
  runtime.load = () => ({ current: { schemaFingerprint: 'newer', businessBaselineCommit: 'b' },
    databaseState: { status: 'READY', schemaFingerprint: 'newer', businessBaselineCommit: 'b' } })
  try { await assert.rejects(() => manager.deployVerified({ manifest: { businessBaselineCommit: 'b' }, schemaFingerprint: 'older' }, { environment: 'test' }, 'rollback'), /schema contract/) }
  finally { runtime.load = original }
})
test('a partially applied or interrupted migration cannot authorize an old application rollback', async () => {
  const original = runtime.load
  runtime.load = () => ({ current: { sourceCommit: 'old', schemaFingerprint: 'old', businessBaselineCommit: 'b' },
    databaseState: { status: 'MIGRATING', targetFingerprint: 'new' } })
  try { await assert.rejects(() => manager.deployVerified({ manifest: { businessBaselineCommit: 'b' }, schemaFingerprint: 'old' }, { environment: 'test' }, 'rollback'), /schema contract/) }
  finally { runtime.load = original }
})
test('a manifest with no valid controller attestation fails without creating a runtime', () => {
  const directory = path.join(runtime.root, 'artifacts', 'unit-invalid-' + crypto.randomUUID())
  fs.mkdirSync(directory, { recursive: true })
  const file = path.join(directory, 'manifest.json')
  fs.writeFileSync(file, JSON.stringify({ schemaVersion: 1, sourceCommit: 'a'.repeat(40), pipelineCommit: 'b'.repeat(40), businessBaselineCommit: 'c'.repeat(40), runId: '1', verification: { passed: true } }))
  assert.throws(() => artifact.verify(file, 'production'))
})
