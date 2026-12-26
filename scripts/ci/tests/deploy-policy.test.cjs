const test = require('node:test')
const assert = require('node:assert/strict')
const { decision } = require('../deploy-policy.cjs')
const sha = 'a'.repeat(40)
function context() {
  return { runId: '20', commit: sha, manifest: { runId: '20', sourceCommit: sha, pipelineCommit: sha },
    run: { head_sha: sha, head_branch: 'ci/delivery-ready', status: 'in_progress' }, currentHead: sha,
    verify: { head_sha: sha, status: 'completed', conclusion: 'success' }, deploy: { id: 45, head_sha: sha, status: 'in_progress' },
    ledger: { schemaVersion: 1, highestStartedRun: 19, sourceCommit: 'b'.repeat(40) } }
}
test('only the exact currently executing native deployment can start', () => {
  assert.equal(decision(context()), 'start-active-run')
  for (const status of ['requested', 'queued', 'completed', 'skipped']) {
    const x = context(); x.deploy.status = status; assert.throws(() => decision(x), /currently be executing/)
  }
  const x = context(); x.run.status = 'completed'; assert.throws(() => decision(x))
})
test('failed, skipped, missing or wrong-source verification cannot authorize deployment', () => {
  for (const patch of [{ conclusion: 'failure' }, { conclusion: 'skipped' }, { status: 'in_progress' }, { head_sha: 'b'.repeat(40) }]) {
    const x = context(); Object.assign(x.verify, patch); assert.throws(() => decision(x))
  }
  const x = context(); delete x.deploy; assert.throws(() => decision(x))
})
test('a completed same-run retry is explicitly read-only even after a newer deployment', () => {
  const x = context(); x.run.status = 'completed'; x.deploy.status = 'completed'; x.currentHead = 'b'.repeat(40)
  x.ledger.highestStartedRun = 25; x.completed = { passed: true, runId: '20', sourceCommit: sha }
  assert.equal(decision(x), 'read-only-completed')
  x.completed.sourceCommit = 'c'.repeat(40); assert.throws(() => decision(x))
})
test('an older active run and a superseded source cannot mutate the test environment', () => {
  const x = context(); x.ledger.highestStartedRun = 21; assert.throws(() => decision(x), /older run/)
  const y = context(); y.currentHead = 'b'.repeat(40); assert.throws(() => decision(y), /newer source/)
})
test('a native rerun may resume its exact interrupted run but not change its source', () => {
  const x = context(); x.ledger.highestStartedRun = 20; x.ledger.sourceCommit = sha
  assert.equal(decision(x), 'resume-active-run')
  x.ledger.sourceCommit = 'b'.repeat(40); assert.throws(() => decision(x))
})
test('a new build artifact cannot borrow an earlier completed deployment proof from the same run', () => {
  const x = context(); x.manifestSha256 = 'c'.repeat(64); x.manifestPath = 'artifacts/new/manifest.json'
  x.completed = { passed: true, runId: '20', sourceCommit: sha, manifestSha256: 'd'.repeat(64), manifestPath: 'artifacts/old/manifest.json' }
  assert.throws(() => decision(x), /another immutable artifact/)
})
test('historical builds and invalid run/commit identities fail closed', () => {
  const x = context(); x.run.head_branch = 'ci/history-m2'; assert.throws(() => decision(x), /Historical/)
  for (const runId of ['0', '../20', '20x', '9007199254740992']) assert.throws(() => decision({ ...context(), runId }))
  assert.throws(() => decision({ ...context(), commit: 'main' }))
})
