// Real data-controller calls in new scratch databases; no deployment or prior application data is reused.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const model = require('./delivery/database-model.cjs')
const runtime = require('./delivery/runtime.cjs')
const manager = require('./delivery/manager.cjs')
async function main() {
  if (process.env.RUN_DATABASE_DELIVERY_TESTS !== 'true' || process.env.DB_HOST !== '127.0.0.1' || ['3306', '13306', '24306', '25306', '26306'].includes(process.env.DB_PORT)) throw Error('Use an explicit separate data-only MySQL instance')
  const settings = { mysql: process.env.MYSQL_EXE, host: process.env.DB_HOST, port: process.env.DB_PORT, user: process.env.DB_USERNAME, password: process.env.DB_PASSWORD }
  if (!settings.mysql || !settings.password || !process.env.DELIVERY_EXPECTED_DATADIR) throw Error('Explicit data-only credentials and datadir are required')
  const sql = model.client(settings), normalized = value => path.resolve(value).toLowerCase()
  assert.equal(normalized(sql('SELECT @@datadir')), normalized(process.env.DELIVERY_EXPECTED_DATADIR))
  const prefix = 'delivery_bootstrap_guard_' + Date.now(), checks = [], databases = []
  const root = path.resolve(__dirname, '..'), release = path.join(root, '.run/data-evolution', prefix)
  fs.mkdirSync(release, { recursive: true })
  let credentials = { bootstrapLogin: 'new_environment_admin', bootstrapPassword: 'Bst3-' + crypto.randomBytes(20).toString('hex') }
  const original = { sql: runtime.sql, secrets: runtime.secrets, databaseEnvironment: runtime.databaseEnvironment }
  const env = extra => ({ ...runtime.isolatedEnvironment(), DB_HOST: settings.host, DB_PORT: settings.port, DB_USERNAME: settings.user,
    DB_PASSWORD: settings.password, MYSQL_EXE: settings.mysql, DELIVERY_EXPECTED_DATADIR: process.env.DELIVERY_EXPECTED_DATADIR, ...extra })
  runtime.sql = (state, statement, database) => sql(statement, database)
  runtime.secrets = () => credentials
  runtime.databaseEnvironment = state => env({ DB_NAME: state.databases.m1, DELIVERY_BOOTSTRAP_LOGIN: credentials.bootstrapLogin,
    DELIVERY_BOOTSTRAP_PASSWORD: credentials.bootstrapPassword, DELIVERY_BOOTSTRAP_EMAIL: credentials.bootstrapLogin + '@example.invalid' })
  // The manager selects source beneath a retained release. This test keeps only a link-free path to the current reviewed source.
  const dataSource = path.join(release, 'source')
  for (const directory of ['scripts/sql', 'workflow/src/main/resources']) fs.cpSync(path.join(root, directory), path.join(dataSource, directory), { recursive: true })
  function run(database, action, extra = {}) {
    const result = spawnSync(process.execPath, [path.join(root, 'scripts/delivery/manage-database.cjs'), '--module', 'm1', '--database', database,
      '--action', action, '--source-root', dataSource, '--apply'], { cwd: root, env: env({ DB_NAME: database, ...extra }), windowsHide: true, encoding: 'utf8' })
    if (result.status !== 0) throw Error('Data-only fixture preparation refused')
  }
  function state(database, suffix) {
    const value = { environment: 'test', directory: path.join(release, suffix), instanceId: crypto.randomBytes(24).toString('hex'), databases: { m1: database } }
    fs.mkdirSync(value.directory, { recursive: true }); runtime.save(value); return value
  }
  const accountRows = database => sql('SELECT JSON_ARRAY(id,login_name,password_hash,credential_version) FROM login_account ORDER BY id;SELECT JSON_ARRAY(id,account_id,role_id) FROM management_account_role ORDER BY id;', database)
  try {
    const configured = prefix + '_configured_it'; databases.push(configured); run(configured, 'initialize')
    run(configured, 'bootstrap', { DELIVERY_BOOTSTRAP_LOGIN: 'existing_system_admin', DELIVERY_BOOTSTRAP_PASSWORD: 'Old3-' + crypto.randomBytes(20).toString('hex') })
    const configuredState = state(configured, 'configured'), before = accountRows(configured)
    assert.equal(manager.environmentBootstrap(configuredState, release), 'RETAIN_EXISTING_ADMINISTRATORS')
    assert.equal(accountRows(configured), before)
    configuredState.bootstrapInitialization = { kind: 'EMPTY_DATABASE_INITIALIZATION', instanceId: configuredState.instanceId, database: configured }
    assert.equal(manager.environmentBootstrap(configuredState, release), 'RETAIN_EXISTING_ADMINISTRATORS')
    assert.equal(accountRows(configured), before)
    checks.push('A configured historical SYS is retained without creating the environment account, even when an old cold intent exists')
    delete configuredState.bootstrapInitialization
    sql('DELETE FROM management_account_role', configured)
    assert.equal(manager.environmentBootstrap(configuredState, release), 'EXPLICIT_BOOTSTRAP_REQUIRED')
    assert.equal(Number(sql('SELECT COUNT(*) FROM management_account_role', configured)), 0)
    assert.equal(Number(sql('SELECT COUNT(*) FROM login_account', configured)), 1)
    checks.push('An existing database without cold intent does not acquire a new SYS or regain a revoked grant')

    const cold = prefix + '_cold_it'; databases.push(cold)
    const coldState = state(cold, 'cold')
    coldState.bootstrapInitialization = { kind: 'EMPTY_DATABASE_INITIALIZATION', instanceId: coldState.instanceId, database: cold }
    runtime.save(coldState); run(cold, 'initialize')
    credentials.bootstrapPassword = 'intentionally-invalid'
    assert.throws(() => manager.environmentBootstrap(coldState, release), /bootstrap failed/)
    assert.equal(Number(sql('SELECT COUNT(*) FROM login_account', cold)), 0)
    credentials.bootstrapPassword = 'New3-' + crypto.randomBytes(20).toString('hex')
    const resumed = JSON.parse(fs.readFileSync(path.join(coldState.directory, 'state.json'), 'utf8'))
    assert.equal(manager.environmentBootstrap(resumed, release), 'COMPLETE_COLD_INITIALIZATION')
    assert.equal(Number(sql('SELECT COUNT(*) FROM management_account_role', cold)), 1)
    checks.push('A real failed bootstrap writes no account; persisted empty-install intent authorizes a later successful retry')
    const passwordDigest = model.hash(sql('SELECT password_hash FROM login_account', cold))
    credentials.bootstrapPassword = 'Different3-' + crypto.randomBytes(20).toString('hex')
    assert.equal(manager.environmentBootstrap(resumed, release), 'VERIFY_OWNED_RECEIPT')
    assert.equal(model.hash(sql('SELECT password_hash FROM login_account', cold)), passwordDigest)
    assert.equal(Number(sql('SELECT COUNT(*) FROM login_account', cold)), 1)
    checks.push('A repeated owned receipt retains the existing password and creates no duplicate administrator')
    sql('DELETE FROM management_account_role', cold)
    assert.equal(manager.environmentBootstrap(resumed, release), 'VERIFY_OWNED_RECEIPT')
    assert.equal(Number(sql('SELECT COUNT(*) FROM management_account_role', cold)), 0)
    assert.equal(model.hash(sql('SELECT password_hash FROM login_account', cold)), passwordDigest)
    checks.push('The manager and real data CLI together preserve a later revocation on an owned bootstrap account')
    const report = { checkedAt: new Date().toISOString(), passed: true, port: Number(settings.port), checks, databases,
      scope: 'Real data-only scratch databases. The manager SQL adapter targets the explicit verified test instance; no application deployment, prior fixtures or original service is changed.' }
    runtime.write(path.join(runtime.root, 'evidence/bootstrap-policy-verification.json'), report)
    console.log(JSON.stringify({ passed: true, checks: checks.length, report: 'evidence/bootstrap-policy-verification.json' }))
    return report
  } finally { Object.assign(runtime, original) }
}
if (require.main === module) main().catch(() => { console.error('Bootstrap policy verification failed; no SQL, password or account content is printed. Inspect only its new data-only scratch targets.'); process.exitCode = 1 })
module.exports = { main }
