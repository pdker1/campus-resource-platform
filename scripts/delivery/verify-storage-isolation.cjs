const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const runtime = require('./runtime.cjs')
const originalPorts = require('../maintenance-test-env.cjs').ports
function main() {
  const report = { checkedAt: new Date().toISOString(), environments: {}, productionInitialized: Boolean(runtime.load('production')) }
  const passwords = [], uuids = []
  for (const name of ['test', 'production-rehearsal']) {
    const state = runtime.load(name)
    assert.ok(state)
    for (const service of ['mysql', 'redis']) assert.equal(runtime.inspect(state, service), true)
    runtime.verifyDataDirectory(state)
    const [uuid, port] = runtime.sql(state, 'SELECT @@server_uuid,@@port;').split('\t')
    assert.equal(Number(port), state.ports.mysql); uuids.push(uuid)
    const secret = runtime.secrets(state)
    passwords.push(secret.rootPassword, secret.m1Password, secret.workflowPassword, secret.redisPassword, secret.serviceToken)
    report.environments[name] = { instanceId: state.instanceId, mysqlServerUuid: uuid, mysqlPort: state.ports.mysql,
      redisPort: state.ports.redis, mysqlPid: state.processes.mysql.pid, redisPid: state.processes.redis.pid,
      verifiedDedicatedDataDirectory: true, databases: state.databases }
  }
  assert.equal(new Set(uuids).size, 2); assert.equal(new Set(passwords).size, passwords.length)
  report.separatePhysicalStorage = true; report.distinctCredentials = true
  const baseline = JSON.parse(fs.readFileSync(path.join(runtime.root, 'evidence/protected-original-before.json'), 'utf8'))
  const original = JSON.parse(fs.readFileSync(path.join(runtime.project, '.run/maintenance-network/state.json'), 'utf8'))
  for (const [name, expected] of Object.entries(baseline.processes)) {
    assert.equal(original.processes[name].pid, expected.pid); assert.equal(original.processes[name].started, expected.started)
    const info = runtime.observe(original.ports[name] ?? originalPorts[name], expected.pid)
    assert.ok(info.pids.includes(original.processes[name].listener.pid), name + ': original listener differs from its recorded owner')
    assert.ok(info.processes.find(p => p.pid === expected.pid))
  }
  for (const [name, expected] of Object.entries(baseline.files)) assert.equal(crypto.createHash('sha256')
    .update(fs.readFileSync(path.join(runtime.project, '.run/maintenance-network', name))).digest('hex'), expected)
  report.originalRecordedProcessesAndArtifactsUnchanged = true
  runtime.write(path.join(runtime.root, 'evidence/storage-isolation-verification.json'), report)
  console.log(JSON.stringify(report, null, 2))
}
if (require.main === module) { try { main() } catch (error) { console.error(error.message); process.exitCode = 1 } }
