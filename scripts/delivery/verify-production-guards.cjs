// Negative execution only: it cannot create a production approval or start production.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const manager = require('./manager.cjs')
const artifact = require('./artifact.cjs')
const approval = require('./approval.cjs')
const runtime = require('./runtime.cjs')
async function main(argv = process.argv.slice(2)) {
  const { options } = manager.argumentsOf(['verify-production-guards', ...argv])
  if (process.stdin.isTTY || process.stdout.isTTY) throw Error('This refusal check must run noninteractively; it must never request or create human approval')
  if (!options.manifest || !options.attestation) throw Error('Provide an actual signed test manifest and attestation')
  if (runtime.load('production')) throw Error('This check requires the intentionally uninitialized production environment')
  const verified = artifact.verify(options.manifest, 'test', options.attestation)
  const checks = []
  await assert.rejects(manager.main(['release', '--environment', 'production', '--manifest', verified.file,
    '--attestation', verified.attestationPath, '--tag', 'release/unapproved-negative-probe']), /attestation|purpose|environment/i)
  checks.push('A real signed test artifact cannot authorize the formal production release command')
  assert.throws(() => manager.gate('production', verified, { tag: 'release/unapproved-negative-probe' }, 'deploy'), /separately recorded human approval/)
  checks.push('The production action gate refuses an otherwise verified candidate without its separate human record')
  await assert.rejects(approval.approve(verified, 'release/unapproved-negative-probe', 'deploy'), /human interactive terminal/)
  checks.push('The actual approval entry refuses a noninteractive CI process before creating an approval key or record')
  assert.equal(runtime.load('production'), null)
  assert.equal(fs.existsSync(path.join(runtime.root, 'secrets/production-approval-key.hex')), false)
  const report = { checkedAt: new Date().toISOString(), passed: true, checks, humanApprovalCreated: false,
    productionInitialized: false, formalDeploymentPerformed: false, sourceCommit: verified.manifest.sourceCommit,
    scope: 'Negative gates only. The trusted controller separately enforces protected-main and real human PR review before production attestation; this script does not impersonate that approval.' }
  runtime.write(path.join(runtime.root, 'evidence/production-guard-verification.json'), report)
  console.log(JSON.stringify(report, null, 2)); return report
}
if (require.main === module) main().catch(error => { console.error('Production guard verification failed: ' + error.message); process.exitCode = 1 })
module.exports = { main }
