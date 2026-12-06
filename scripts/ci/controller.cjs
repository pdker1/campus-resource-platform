const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const crypto = require('node:crypto')
const { spawn } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')
const p = require('./platform.cjs')
const { hashFile, hashTree, safePath, attestationPayload, assertCandidateTooling } = require('./artifact-integrity.cjs')
const { createCoordinator } = require('./deployment-coordinator.cjs')
const { decision } = require('./deploy-policy.cjs')
const port = 33001
const loadedSourceSha256 = hashFile(__filename)

async function verifiedManifest(runId) {
  if (!/^[0-9]+$/.test(runId)) throw new Error('A real numeric Gitea run ID is required')
  const registry = JSON.parse(fs.readFileSync(path.join(p.delivery, 'run-artifacts', runId + '.json'), 'utf8'))
  const artifactsRoot = fs.realpathSync(path.join(p.delivery, 'artifacts'))
  const manifestPath = fs.realpathSync(registry.manifestPath)
  if (!manifestPath.startsWith(artifactsRoot + path.sep) || hashFile(manifestPath) !== registry.manifestSha256) throw new Error('Registered artifact manifest was changed or escaped the artifact store')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  if (manifest.schemaVersion !== 1 || manifest.runId !== runId || manifest.sourceCommit !== registry.sourceCommit || manifest.pipelineCommit !== registry.pipelineCommit || manifest.verification?.passed !== true) throw new Error('Artifact verification metadata mismatch')
  const base = path.dirname(manifestPath)
  for (const name of ['m1', 'workflow']) if (hashFile(safePath(base, manifest.components[name].path)) !== manifest.components[name].sha256) throw new Error('Executable artifact hash mismatch')
  for (const name of ['web', 'source']) if (hashTree(safePath(base, manifest.components[name].path)) !== manifest.components[name].treeSha256) throw new Error('Artifact tree hash mismatch')
  const verification = safePath(base, manifest.verification.report)
  if (hashFile(verification) !== manifest.verification.sha256) throw new Error('Verification evidence was altered')
  const report = JSON.parse(fs.readFileSync(verification, 'utf8'))
  if (report.passed !== true || report.runId !== runId || report.sourceCommit !== manifest.sourceCommit || Object.values(report.checks).some(v => !(v.tests > 0))) throw new Error('No actual passing test evidence')
  if (report.candidateInventory && (report.candidateInventory.sourceCommit !== manifest.sourceCommit || report.candidateInventory.schemaVersion !== 2 || !report.candidateInventory.entries?.length)) throw Error('Committed candidate inventory is not bound to this source commit')
  const prefix = `/repos/${p.automation}/${p.repository}/actions/runs/${runId}`
  const [run, jobs] = await Promise.all([p.api(prefix), p.api(prefix + '/jobs')])
  const verify = jobs.data.jobs.find(j => j.name === 'verify')
  if (run.data.head_sha !== manifest.pipelineCommit || !verify || verify.status !== 'completed' || verify.conclusion !== 'success' || verify.head_sha !== manifest.pipelineCommit) throw new Error('The real Gitea verify job did not succeed for this exact commit')
  const deployed = jobs.data.jobs.find(j => j.name === 'deploy-test')
  return { manifest, manifestPath, manifestSha256: hashFile(manifestPath), candidateInventory: report.candidateInventory, run: run.data, verify, deploy: deployed, verifyJobId: verify.id,
    completePipelinePassed: Boolean(deployed && deployed.status === 'completed' && deployed.conclusion === 'success') }
}
async function attest(runId, purpose, prepared) {
  if (!['test', 'production-rehearsal', 'production'].includes(purpose)) throw new Error('Unknown attestation purpose')
  const data = prepared || await verifiedManifest(runId)
  const historicalReproduction = data.run.head_branch === 'ci/history-m2' && data.manifest.businessBaselineCommit === '2fdaa0707b10f99c50202c5bd76ea89245a8e79c'
  if (purpose === 'test' && historicalReproduction) throw new Error('Historical reproduction must never downgrade the current automatic test environment')
  if (purpose === 'test' && (data.run.status !== 'in_progress' || data.deploy?.status !== 'in_progress' || data.deploy.head_sha !== data.manifest.sourceCommit)) throw new Error('Test signing requires the matching active native deployment job')
  if (purpose !== 'test' && !data.completePipelinePassed && !(purpose === 'production-rehearsal' && historicalReproduction)) throw new Error('Publication requires the complete verify, automatic deployment and real HTTP job to pass; the dedicated historical build may only initialize its separate rehearsal')
  if (purpose !== 'test' && !historicalReproduction) {
    const completed = readCompleted(runId)
    if (!completed?.passed || completed.manifestPath !== data.manifestPath || completed.manifestSha256 !== data.manifestSha256) throw new Error('Publication requires the actual successful test deployment of this exact immutable artifact')
    const source = safePath(path.dirname(data.manifestPath), data.manifest.components.source.path)
    if (fs.existsSync(path.join(source, 'plugins/campus-agent'))) {
      const proof = completed.agentNetworkVerification
      if (!(proof?.tests > 0) || !proof.report || !proof.sha256) throw new Error('The included agent has no passing actual network proof')
      const relative = path.relative(p.delivery, proof.report).replaceAll(path.sep, '/')
      if (hashFile(safePath(p.delivery, relative)) !== proof.sha256) throw new Error('The agent network proof changed after deployment')
    }
  }
  if (purpose === 'production') {
    if (data.run.head_branch !== 'main' || data.run.event !== 'push') throw new Error('Production requires a post-merge CI run on the protected main branch, not an unreviewed candidate')
    const prefix = `/repos/${p.automation}/${p.repository}`
    const [main, protections, pulls] = await Promise.all([p.api(prefix + '/branches/main'), p.api(prefix + '/branch_protections'), p.api(prefix + '/pulls?state=closed&limit=50')])
    const protection = protections.data.find(rule => rule.rule_name === 'main' || rule.branch_name === 'main')
    if (!protection || protection.required_approvals < 1 || !protection.enable_status_check || !protection.block_admin_merge_override || main.data.commit.id !== data.manifest.sourceCommit) throw new Error('Current main protection or exact commit is not eligible for production')
    const merged = pulls.data.find(pr => pr.merged && pr.merge_commit_sha === data.manifest.sourceCommit)
    if (!merged) throw new Error('No genuinely merged review request corresponds to this commit')
    const reviews = await p.api(prefix + '/pulls/' + merged.number + '/reviews')
    if (!reviews.data.some(review => review.state === 'APPROVED' && review.user.login === p.reviewer && review.commit_id === merged.head.sha)) throw new Error('The actual human reviewer has not approved this exact source')
  }
  const keyText = fs.readFileSync(path.join(p.delivery, 'secrets/attestation-key.hex'), 'utf8').trim()
  if (!/^[a-f0-9]{64}$/.test(keyText)) throw new Error('Invalid external signing key')
  const signed = { schemaVersion: 1, manifestSha256: hashFile(data.manifestPath), sourceCommit: data.manifest.sourceCommit,
    pipelineCommit: data.manifest.pipelineCommit, runId, verificationPassed: true, purpose }
  signed.signature = crypto.createHmac('sha256', Buffer.from(keyText, 'hex')).update(attestationPayload(signed)).digest('hex')
  const file = path.join(path.dirname(data.manifestPath), 'attestation-' + purpose + '.json')
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') !== JSON.stringify(signed, null, 2)) throw new Error('Refused to replace a different immutable attestation')
  fs.writeFileSync(file, JSON.stringify(signed, null, 2), { mode: 0o600 })
  return { ...data, attestation: file }
}
async function execute(args, log) {
  const out = fs.openSync(log, 'a')
  try {
    const child = spawn(process.execPath, args, { cwd: p.root, env: p.environment(), windowsHide: true, stdio: ['ignore', out, out] })
    const code = await new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject) })
    if (code !== 0) throw new Error('Test deployment or real network verification failed; see ' + log)
  } finally { fs.closeSync(out) }
}
const control = path.join(p.delivery, 'controller')
function atomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  if (fs.realpathSync(path.dirname(file)) !== path.dirname(file)) throw new Error('Refused linked controller storage')
  const temporary = file + '.' + crypto.randomUUID() + '.tmp'
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2), { flag: 'wx' })
  fs.renameSync(temporary, file)
}
function readCompleted(runId) {
  const relative = 'runs/' + runId + '/deployment-test.json'
  if (!fs.existsSync(path.join(p.delivery, relative))) return undefined
  const file = safePath(p.delivery, relative), value = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (value.manifestPath && !value.manifestSha256) value.manifestSha256 = hashFile(value.manifestPath)
  return value
}
function loadLedger() {
  const file = path.join(control, 'test-ledger.json')
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(safePath(p.delivery, 'controller/test-ledger.json'), 'utf8'))
  const result = { schemaVersion: 1, highestStartedRun: 0, sourceCommit: null, status: 'INITIAL' }
  const runs = path.join(p.delivery, 'runs')
  for (const id of fs.existsSync(runs) ? fs.readdirSync(runs).filter(x => /^[1-9][0-9]*$/.test(x)) : []) {
    const completed = readCompleted(id)
    if (completed?.passed && Number(id) > result.highestStartedRun) Object.assign(result, { highestStartedRun: Number(id), sourceCommit: completed.sourceCommit, status: 'COMPLETED' })
  }
  return result
}
function acquire() {
  fs.mkdirSync(control, { recursive: true }); safePath(p.delivery, 'controller')
  const s = p.state(), owner = p.owned(s, 'controller')
  if (!owner || owner.pid !== process.pid) throw new Error('Only the registered controller process may mutate a test deployment')
  const file = path.join(control, 'test-deployment.lock')
  if (fs.existsSync(file)) {
    const previous = JSON.parse(fs.readFileSync(safePath(p.delivery, 'controller/test-deployment.lock'), 'utf8'))
    if (previous.instanceId !== s.instanceId || p.processInfo(previous.pid)) throw new Error('Another or unknown controller holds the deployment lock')
    fs.unlinkSync(file)
  }
  const value = { pid: owner.pid, started: owner.start, instanceId: s.instanceId, token: crypto.randomUUID() }
  fs.writeFileSync(file, JSON.stringify(value), { flag: 'wx' })
  return () => {
    const current = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (current.token !== value.token) throw new Error('The controller deployment lock changed ownership')
    fs.unlinkSync(file)
  }
}
async function prepareDeployment(runId) {
  const data = await verifiedManifest(runId)
  const prefix = `/repos/${p.automation}/${p.repository}`
  if (data.run.event === 'pull_request') {
    const request = data.run.pull_requests?.find(pr => pr.head.repo.id === data.run.repository.id)
    if (!request) throw new Error('A foreign or unknown pull-request source is not trusted by this local host controller')
    const current = await p.api(prefix + '/pulls/' + request.number)
    data.currentHead = current.data.head.sha
  } else if (['push', 'workflow_dispatch'].includes(data.run.event) && data.run.head_branch) {
    const current = await p.api(prefix + '/branches/' + encodeURIComponent(data.run.head_branch))
    data.currentHead = current.data.commit.id
  } else throw new Error('Unknown native source event')
  return data
}
const coordinator = createCoordinator({ prepare: prepareDeployment, readCompleted, loadLedger, acquire,
  saveLedger: value => atomic(path.join(control, 'test-ledger.json'), value),
  complete: (runId, value) => atomic(path.join(p.delivery, 'runs', runId, 'deployment-test.json'), value),
  act: async (data, runId, commit) => {
    const fresh = await prepareDeployment(runId)
    decision({ ...fresh, runId, commit, ledger: loadLedger(), completed: readCompleted(runId) })
    if (fresh.deploy.id !== data.deploy.id) throw new Error('The native deployment attempt changed during preparation')
    assertCandidateTooling(safePath(path.dirname(fresh.manifestPath), fresh.manifest.components.source.path), p.root, fresh.candidateInventory)
    const accepted = await attest(runId, 'test', fresh)
    const log = path.join(p.delivery, 'runs', runId, 'deployment-test.log')
    fs.mkdirSync(path.dirname(log), { recursive: true })
    await execute(['scripts/delivery/manager.cjs', 'deploy', '--environment', 'test', '--manifest', accepted.manifestPath, '--attestation', accepted.attestation, '--examples', 'true'], log)
    const smoke = path.join(p.root, 'scripts/delivery/verify-module-network.cjs')
    for (let i = 0; !fs.existsSync(smoke); i++) { if (i === 600) throw new Error('Real module smoke entry is not available'); await delay(1000) }
    await execute([smoke, '--environment', 'test'], log)
    const agentNetworkVerification = await require('./agent-network.cjs').verifyAgent(accepted, runId)
    const result = { passed: true, environment: 'test', runId, sourceCommit: commit, manifestPath: accepted.manifestPath,
      manifestSha256: accepted.manifestSha256, attestation: accepted.attestation, realGiteaVerifyJob: accepted.verifyJobId,
      realGiteaDeployJob: accepted.deploy.id, agentNetworkVerification, completedAt: new Date().toISOString(), log }
    return result
  },
})
const deployTest = (runId, commit) => coordinator.deploy(runId, commit)
function serve() {
  http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.method === 'GET' && req.url === '/health') return res.end(JSON.stringify({ healthy: true, localOnly: true, automaticProductionApproval: false, busy: coordinator.busy(), loadedSourceSha256 }))
    if (req.method !== 'POST' || req.url !== '/deploy-test') { res.writeHead(404); return res.end('{}') }
    try {
      let body = ''; for await (const chunk of req) { body += chunk; if (body.length > 4096) throw new Error('Request too large') }
      const input = JSON.parse(body)
      const result = await deployTest(String(input.runId), input.sourceCommit)
      res.end(JSON.stringify(result))
    } catch (error) { res.writeHead(coordinator.busy() ? 409 : 400); res.end(JSON.stringify({ passed: false, error: error.message })) }
  }).listen(port, '127.0.0.1', () => console.log('Local CI deployment controller listening on 127.0.0.1:33001; production approval unavailable.'))
}
async function up() {
  const s = p.state(), existing = p.listeners(port)
  const registered = p.owned(s, 'controller')
  if (existing.length && (!registered || existing.some(pid => pid !== registered.pid))) throw new Error('Port 33001 belongs to an unknown process')
  if (!registered) await p.launch(s, 'controller', process.execPath, [__filename, 'serve', '--instance-root', p.runtime], p.runtime)
  for (let n = 0; n < 30; n++) { try { if ((await fetch('http://127.0.0.1:33001/health')).ok) return console.log('Owned local CI controller is ready.') } catch {} await delay(500) }
  throw new Error('Local controller did not start')
}
async function reload() {
  const s = p.state(), registered = p.owned(s, 'controller')
  if (registered) {
    const health = await fetch('http://127.0.0.1:33001/health').then(r => r.json())
    if (health.busy) throw new Error('A deployment is in progress; controller reload refused')
    const runs = await p.api(`/repos/${p.automation}/${p.repository}/actions/runs`)
    for (const run of runs.data.workflow_runs.filter(x => x.status === 'in_progress')) {
      const jobs = await p.api(`/repos/${p.automation}/${p.repository}/actions/runs/${run.id}/jobs`)
      if (jobs.data.jobs.some(job => job.name === 'deploy-test' && job.status === 'in_progress')) throw new Error('A real deployment job is active; controller reload refused')
    }
    process.kill(registered.pid)
    for (let n = 0; n < 30 && p.processInfo(registered.pid); n++) await delay(100)
    if (p.processInfo(registered.pid)) throw new Error('Owned controller did not stop')
    delete s.processes.controller; p.save(s)
  }
  await up()
}
if (require.main === module) (async () => { if (process.argv[2] === 'serve') return serve(); if (process.argv[2] === 'up') return up(); if (process.argv[2] === 'reload') return reload(); if (['attest-rehearsal', 'attest-production'].includes(process.argv[2])) { const signed = await attest(process.argv[3], process.argv[2] === 'attest-production' ? 'production' : 'production-rehearsal'); return console.log(JSON.stringify({ manifest: signed.manifestPath, attestation: signed.attestation, humanReleaseApprovalGranted: false })) } throw new Error('Usage: controller.cjs up|reload|attest-rehearsal RUN_ID|attest-production MAIN_RUN_ID') })().catch(error => { console.error(error.message); process.exitCode = 1 })
module.exports = { attest, verifiedManifest, deployTest }
