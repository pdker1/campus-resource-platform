// Real loopback negative check; creates only its own temporary listener, never stops an existing service.
const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const runtime = require('./runtime.cjs')
async function main() {
  const name = 'production-rehearsal', directory = runtime.directory(name)
  if (fs.existsSync(directory)) throw Error('Run this ownership preflight before initializing the dedicated rehearsal environment')
  const server = net.createServer(socket => socket.end())
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(runtime.environments[name].web, '127.0.0.1', resolve) })
  try {
    const child = spawn(process.execPath, [path.join(__dirname, 'manager.cjs'), 'prepare', '--environment', name, '--actor', 'REHEARSAL_AUTOMATION'],
      { cwd: runtime.project, env: runtime.isolatedEnvironment(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''; child.stderr.on('data', data => { output += data })
    const code = await new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject) })
    assert.equal(code, 1); assert.match(output, /dedicated delivery port is already occupied/)
    assert.equal(fs.existsSync(directory), false)
    assert.equal(server.listening, true)
    const production = runtime.directory('production')
    assert.equal(fs.existsSync(production), false)
    const report = { checkedAt: new Date().toISOString(), occupiedPort: runtime.environments[name].web,
      existingListenerPreserved: true, environmentNotInitialized: true, productionNotInitialized: true,
      outcome: 'Real unrecorded listener blocked preparation before state/storage creation; no service was stopped' }
    runtime.write(path.join(runtime.root, 'evidence/ownership-block-verification.json'), report)
    console.log(JSON.stringify(report, null, 2))
  } finally { await new Promise(resolve => server.close(resolve)) }
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1 })
