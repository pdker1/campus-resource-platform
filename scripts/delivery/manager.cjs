const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const runtime = require('./runtime.cjs')
const artifact = require('./artifact.cjs')
const approval = require('./approval.cjs')
function argumentsOf(argv) {
  const [action, ...rest] = argv, options = {}
  if (!action) throw Error('Expected deploy, release, rollback, approve, status, prepare, or stop')
  for (let i = 0; i < rest.length; i++) {
    if (!rest[i].startsWith('--') || !rest[i + 1] || rest[i + 1].startsWith('--')) throw Error('Options require explicit values')
    options[rest[i].slice(2)] = rest[++i]
  }
  options.environment ||= 'test'; runtime.directory(options.environment)
  return { action, options }
}
function gate(environment, verified, options, action) {
  if (environment === 'production') return approval.validate(options.approval, verified, options.tag, action)
  if (environment === 'production-rehearsal' && options.actor !== 'REHEARSAL_AUTOMATION') throw Error('Rehearsal requires an explicit REHEARSAL_AUTOMATION identity; it is not human production approval')
  return null
}
function releaseFile(tag) { return path.join(runtime.root, 'releases', artifact.sha(tag) + '.json') }
function repositoryOf(options) {
  if (!options.repository) throw Error('A dedicated delivery Git repository is required for release tags')
  const repository = runtime.confined(runtime.root, path.resolve(options.repository))
  if (runtime.execute('git', ['-C', repository, 'rev-parse', '--show-toplevel']) !== repository.replaceAll('\\', '/')) {
    const actual = runtime.execute('git', ['-C', repository, 'rev-parse', '--show-toplevel'])
    if (runtime.normalized(actual) !== runtime.normalized(repository)) throw Error('Git repository root mismatch')
  }
  return repository
}
function validateTag(repository, tag, verified, create) {
  if (typeof tag !== 'string' || !/^(release|rehearsal)\/[A-Za-z0-9][A-Za-z0-9._/-]{0,120}$/.test(tag)) throw Error('Release tag must use release/ or rehearsal/ and a safe name')
  runtime.execute('git', ['-C', repository, 'check-ref-format', 'refs/tags/' + tag])
  const source = runtime.execute('git', ['-C', repository, 'rev-parse', '--verify', verified.manifest.sourceCommit + '^{commit}'])
  if (source !== verified.manifest.sourceCommit) throw Error('Release source commit is unavailable')
  let existing
  try { existing = runtime.execute('git', ['-C', repository, 'rev-parse', '--verify', 'refs/tags/' + tag + '^{commit}']) } catch {}
  if (existing) {
    if (existing !== source || !runtime.execute('git', ['-C', repository, 'for-each-ref', '--format=%(contents)', 'refs/tags/' + tag]).includes(verified.manifestSha256)) throw Error('Tag already names a different release')
  } else {
    if (!create) throw Error('Rollback tag does not exist')
    const file = path.join(runtime.root, 'releases', 'tag-' + crypto.randomUUID() + '.txt')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, `Delivery ${tag}\n\nSource: ${source}\nPipeline: ${verified.manifest.pipelineCommit}\nManifest-SHA256: ${verified.manifestSha256}\n`)
    try { runtime.execute('git', ['-C', repository, '-c', 'user.name=Local delivery controller', '-c', 'user.email=delivery@example.invalid', 'tag', '-a', tag, source, '-F', file]) }
    finally { fs.unlinkSync(file) }
  }
  return runtime.execute('git', ['-C', repository, 'rev-parse', 'refs/tags/' + tag])
}
function bootstrapDecision({ coldIntent, hasReceipt, systemAdministrators, hasAccessModel }) {
  if (!hasAccessModel) return 'LEGACY_MODEL_WITHOUT_BOOTSTRAP'
  if (hasReceipt) return 'VERIFY_OWNED_RECEIPT'
  if (systemAdministrators > 0) return 'RETAIN_EXISTING_ADMINISTRATORS'
  return coldIntent ? 'COMPLETE_COLD_INITIALIZATION' : 'EXPLICIT_BOOTSTRAP_REQUIRED'
}
function environmentBootstrap(state, release) {
  const quote = require('./database-model.cjs').quote
  const sql = statement => runtime.sql(state, statement, state.databases.m1)
  const tables = name => Number(sql(`SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=${quote(state.databases.m1)} AND TABLE_NAME=${quote(name)}`))
  const hasAccessModel = tables('management_role') > 0
  const hasReceipt = tables('delivery_bootstrap') > 0 && Number(sql(`SELECT COUNT(*) FROM delivery_bootstrap WHERE login_name=${quote(runtime.secrets(state).bootstrapLogin)}`)) > 0
  const systemAdministrators = hasAccessModel ? Number(sql("SELECT COUNT(*) FROM management_account_role ar JOIN management_role r ON r.id=ar.role_id JOIN login_account a ON a.id=ar.account_id AND a.account_type='ADMIN' WHERE r.code='SYSTEM_ADMIN'")) : 0
  const intent = state.bootstrapInitialization
  const coldIntent = intent?.instanceId === state.instanceId && intent?.database === state.databases.m1 && intent?.kind === 'EMPTY_DATABASE_INITIALIZATION'
  const decision = bootstrapDecision({ coldIntent, hasReceipt, systemAdministrators, hasAccessModel })
  state.bootstrapDecision = { decision, checkedAt: new Date().toISOString(), systemAdministrators }
  runtime.save(state)
  if (!['VERIFY_OWNED_RECEIPT', 'COMPLETE_COLD_INITIALIZATION'].includes(decision)) return decision
  const result = require('node:child_process').spawnSync(process.execPath, [path.join(runtime.project, 'scripts/delivery/manage-database.cjs'),
    '--module', 'm1', '--database', state.databases.m1, '--action', 'bootstrap', '--source-root', path.join(release, 'source'), '--apply'],
  { cwd: runtime.project, env: runtime.databaseEnvironment(state, 'm1', release), windowsHide: true, encoding: 'utf8' })
  fs.appendFileSync(path.join(state.directory, 'database-m1.log'), result.stdout || '')
  if (result.error || result.status !== 0) throw Error('Explicit cold-environment bootstrap failed; existing accounts were not automatically repaired')
  return decision
}
function database(state, verified, release, options) {
  runtime.verifyDataDirectory(state)
  const tool = path.join(runtime.project, 'scripts/delivery/manage-database.cjs')
  if (!fs.existsSync(tool)) throw Error('Versioned database runner is not installed')
  for (const module of ['m1', 'workflow']) {
    const count = Number(runtime.sql(state, `SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${state.databases[module]}';`))
    const action = count ? 'upgrade' : 'initialize'
    if (module === 'm1' && action === 'initialize' && !state.bootstrapInitialization) {
      // Persist before DDL so a failed cold installation can resume without inferring authority from a populated database.
      state.bootstrapInitialization = { kind: 'EMPTY_DATABASE_INITIALIZATION', database: state.databases.m1, instanceId: state.instanceId, recordedAt: new Date().toISOString() }
      runtime.save(state)
    }
    const args = [tool, '--module', module, '--database', state.databases[module], '--action', action,
      '--source-root', path.join(release, 'source'), '--apply']
    const log = path.join(state.directory, 'database-' + module + '.log')
    const { spawnSync } = require('node:child_process')
    const result = spawnSync(process.execPath, args, { cwd: runtime.project, env: runtime.databaseEnvironment(state, module, release), windowsHide: true, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })
    fs.appendFileSync(log, `\n${new Date().toISOString()} ${action}\n${result.stdout || ''}\n${result.stderr || ''}`)
    if (result.error || result.status !== 0) throw Error(`Versioned ${module} database ${action} failed; inspect its private delivery log`)
  }
  // Existing configured administrators need no new environment account; an owned receipt never restores revoked grants.
  environmentBootstrap(state, release)
  if (options.examples === 'true') {
    if (state.environment === 'production') throw Error('Formal production cannot automatically load demonstration examples')
    const sample = require('node:child_process').spawnSync(process.execPath, [tool, '--module', 'm1', '--database', state.databases.m1,
      '--action', 'examples', '--source-root', path.join(release, 'source'), '--apply'],
    { cwd: runtime.project, env: { ...runtime.databaseEnvironment(state, 'm1', release), DELIVERY_ALLOW_EXAMPLES: 'true' }, windowsHide: true, encoding: 'utf8' })
    fs.appendFileSync(path.join(state.directory, 'database-m1.log'), sample.stdout || '')
    if (sample.error || sample.status !== 0) throw Error('Explicit demonstration examples failed')
  }
}
async function deployVerified(verified, options, action = 'deploy') {
  const name = options.environment
  if (name === 'production' && options.examples === 'true') throw Error('Formal production cannot automatically load demonstration examples')
  const human = gate(name, verified, options, action)
  let previous = runtime.load(name)
  const compatible = state => state?.current && state.databaseState?.status === 'READY'
    && state.databaseState.schemaFingerprint === verified.schemaFingerprint
    && state.databaseState.businessBaselineCommit === verified.manifest.businessBaselineCommit
  if (action === 'rollback' && !compatible(previous)) throw Error('Rollback rejected: target schema contract is not proven compatible; no database downgrade is allowed')
  return runtime.withLock(name, async () => {
    previous = runtime.load(name)
    if (action === 'rollback' && !compatible(previous)) throw Error('Rollback rejected: schema contract changed before the environment lock was acquired')
    const emailEnvironment = runtime.readBookingEmailEnvironment(name)
    if (previous) for (const process of ['mysql', 'redis', 'web', 'workflow', 'm1']) runtime.inspect(previous, process)
    // All trust, compatibility, approval and ownership checks precede any stop or database mutation.
    approval.consume(human)
    const state = await runtime.prepare(name), release = artifact.stage(verified, state)
    const before = state.current || null
    await runtime.stopApps(state)
    try {
      if (action !== 'rollback') {
        // Record uncertainty before DDL: an interrupted/failed upgrade must never authorize an old-schema rollback.
        state.databaseState = { status: 'MIGRATING', targetFingerprint: verified.schemaFingerprint, targetCommit: verified.manifest.sourceCommit }
        runtime.save(state)
        database(state, verified, release, options)
        state.databaseState = { status: 'READY', schemaFingerprint: verified.schemaFingerprint,
          businessBaselineCommit: verified.manifest.businessBaselineCommit, verifiedAt: new Date().toISOString() }
        runtime.save(state)
      }
      const version = { schemaVersion: 1, environment: name, sourceCommit: verified.manifest.sourceCommit,
        pipelineCommit: verified.manifest.pipelineCommit, businessBaselineCommit: verified.manifest.businessBaselineCommit,
        runId: verified.manifest.runId, tag: options.tag || null, manifestSha256: verified.manifestSha256,
        schemaFingerprint: verified.schemaFingerprint, deployedAt: new Date().toISOString(), action,
        actor: human ? human.payload.actor : { kind: name === 'production-rehearsal' ? 'REHEARSAL_AUTOMATION' : 'TRUSTED_CI_CONTROLLER' }, databasePolicy: 'forward-only; no automatic downgrade' }
      await runtime.startApps(state, release, version, emailEnvironment)
      const response = await fetch(`http://127.0.0.1:${state.ports.web}/__delivery/version`, { signal: AbortSignal.timeout(5000) })
      if (!response.ok || (await response.json()).manifestSha256 !== verified.manifestSha256) throw Error('Deployed version endpoint mismatch')
      state.current = { ...version, release, manifest: verified.file, attestation: verified.attestationPath }
      state.history = [...(state.history || []), { ...version, previousCommit: before?.sourceCommit || null }].slice(-20)
      runtime.save(state)
      runtime.write(path.join(runtime.root, 'evidence', `${name}-last-deployment.json`), { ...version, ports: state.ports, previousCommit: before?.sourceCommit || null, health: 'UP', versionMatched: true })
      return { environment: name, sourceCommit: version.sourceCommit, tag: version.tag, manifestSha256: version.manifestSha256,
        url: `http://127.0.0.1:${state.ports.web}`, actor: version.actor, databasePolicy: version.databasePolicy }
    } catch (error) {
      state.lastFailure = { at: new Date().toISOString(), targetCommit: verified.manifest.sourceCommit,
        message: 'Deployment failed. Inspect private logs; no automatic database downgrade was attempted.' }; runtime.save(state)
      // A failed schema migration must not automatically run an older potentially incompatible application.
      throw error
    }
  })
}
async function status(name) {
  const state = runtime.load(name)
  if (!state) return { environment: name, initialized: false, ports: runtime.environments[name] }
  const services = {}
  for (const process of ['mysql', 'redis', 'm1', 'workflow', 'web']) services[process] = runtime.inspect(state, process) ? 'owned-running' : 'stopped'
  return { environment: name, instanceId: state.instanceId, ports: state.ports, current: state.current ? {
    sourceCommit: state.current.sourceCommit, pipelineCommit: state.current.pipelineCommit, tag: state.current.tag,
    manifestSha256: state.current.manifestSha256, deployedAt: state.current.deployedAt, actor: state.current.actor } : null,
    databaseState: state.databaseState || null, bootstrapDecision: state.bootstrapDecision || null, services, recentVersions: state.history }
}
async function main(argv = process.argv.slice(2)) {
  const { action, options } = argumentsOf(argv), name = options.environment
  if (action === 'status') return status(name)
  if (action === 'prepare') {
    if (name === 'production') throw Error('Production storage is initialized only through a human-approved deployment')
    if (name === 'production-rehearsal' && options.actor !== 'REHEARSAL_AUTOMATION') throw Error('Explicit rehearsal actor required')
    const state = await runtime.withLock(name, () => runtime.prepare(name)); return { environment: name, instanceId: state.instanceId, ports: state.ports, storage: 'ready' }
  }
  if (action === 'rollback') {
    if (!options.tag) throw Error('An existing release tag is required')
    const record = JSON.parse(fs.readFileSync(releaseFile(options.tag), 'utf8'))
    if (record.environment !== name || record.tag !== options.tag) throw Error('Release does not belong to this environment')
    options.manifest = record.manifest; options.attestation = record.attestation; options.repository = record.repository
    const verified = artifact.verify(options.manifest, name, options.attestation)
    if (record.manifestSha256 !== verified.manifestSha256) throw Error('Retained release manifest changed')
    validateTag(repositoryOf(options), options.tag, verified, false)
    return deployVerified(verified, options, 'rollback')
  }
  if (action === 'stop') {
    const state = runtime.load(name); if (!state) return { environment: name, stopped: true }
    const verified = artifact.verify(state.current?.manifest, name, state.current?.attestation)
    options.tag ||= state.current.tag
    const human = gate(name, verified, options, 'stop')
    return runtime.withLock(name, async () => { approval.consume(human); await runtime.stopApps(state); return { environment: name, applications: 'stopped', storage: 'preserved' } })
  }
  if (!['deploy', 'release', 'approve'].includes(action) || !options.manifest) throw Error('A manifest is required for deploy/release/approve')
  const verified = artifact.verify(options.manifest, name, options.attestation)
  if (action === 'approve') {
    if (name !== 'production' || !options.tag) throw Error('Human approval is only for an explicit production tag')
    return { approval: await approval.approve(verified, options.tag, options.action || 'deploy'), automatedDeployment: false }
  }
  if (action === 'release') {
    if (name === 'test') throw Error('Use deploy for automatic test releases')
    if (!options.tag?.startsWith(name === 'production' ? 'release/' : 'rehearsal/')) throw Error('Release tag namespace must match the production or rehearsal environment')
    gate(name, verified, options, 'deploy')
    const repository = repositoryOf(options), tagObject = validateTag(repository, options.tag, verified, true)
    const deployed = await deployVerified(verified, options)
    runtime.write(releaseFile(options.tag), { environment: name, tag: options.tag, tagObject, repository,
      sourceCommit: verified.manifest.sourceCommit, manifest: verified.file, manifestSha256: verified.manifestSha256,
      attestation: verified.attestationPath, publishedAt: new Date().toISOString(), actor: deployed.actor })
    return { ...deployed, tagObject }
  }
  if (name !== 'test') throw Error('Production deployment uses the release command with a real Git tag; direct deploy is test-only')
  return deployVerified(verified, options)
}
if (require.main === module) main().then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {
  console.error(error instanceof SyntaxError ? 'Malformed delivery JSON metadata' : error.message); process.exitCode = 1
})
module.exports = { main, argumentsOf, gate, validateTag, bootstrapDecision, environmentBootstrap, deployVerified, status }
