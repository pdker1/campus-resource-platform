// Read-only/rejection regression for an already populated dedicated CI environment.
const fs = require('node:fs')
const path = require('node:path')
const p = require('./platform.cjs')
const { hashFile } = require('./artifact-integrity.cjs')
async function main(argv = process.argv.slice(2)) {
  const options = {}
  for (let n = 0; n < argv.length; n += 2) {
    if (!['--completed-run', '--inactive-run', '--historical-run'].includes(argv[n]) || !/^[1-9][0-9]*$/.test(argv[n + 1] || '')) throw new Error('Specify completed, inactive and historical real run IDs')
    options[argv[n]] = argv[n + 1]
  }
  if (Object.keys(options).length !== 3) throw new Error('All three explicit real run IDs are required')
  const completed = options['--completed-run'], watched = ['environments/test/state.json', 'evidence/test-module-network.json', `runs/${completed}/deployment-test.log`]
  const snapshot = () => Object.fromEntries(watched.map(file => [file, hashFile(path.join(p.delivery, file))]))
  const before = snapshot(), calls = []
  for (const runId of [completed, options['--inactive-run'], options['--historical-run']]) {
    const registry = JSON.parse(fs.readFileSync(path.join(p.delivery, 'run-artifacts', runId + '.json'), 'utf8'))
    const response = await fetch('http://127.0.0.1:33001/deploy-test', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runId, sourceCommit: registry.sourceCommit }), signal: AbortSignal.timeout(30000) })
    const value = await response.json()
    calls.push({ runId, httpStatus: response.status, passed: value.passed === true, readOnlyReplay: value.readOnlyReplay === true, error: value.error })
  }
  if (JSON.stringify(before) !== JSON.stringify(snapshot()) || !calls[0].readOnlyReplay || calls[1].httpStatus < 400 || calls[2].httpStatus < 400) throw new Error('The replay boundary failed')
  const report = { recordedAt: new Date().toISOString(), passed: true, calls, watchedFileHashesUnchanged: before, noDeploymentOrSmokeRepeated: true }
  fs.writeFileSync(path.join(p.delivery, 'evidence/controller-v2-replay-verification.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report))
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1 })
module.exports = { main }
