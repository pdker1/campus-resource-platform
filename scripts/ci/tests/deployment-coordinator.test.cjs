const test = require('node:test')
const assert = require('node:assert/strict')
const { createCoordinator } = require('../deployment-coordinator.cjs')
const sha = 'a'.repeat(40)
function fixture() {
  let ledger = { schemaVersion: 1, highestStartedRun: 3, sourceCommit: 'b'.repeat(40) }, effects = 0, writes = 0, lockCount = 0
  const completed = new Map()
  const data = { manifest: { runId: '20', sourceCommit: sha, pipelineCommit: sha }, run: { head_sha: sha, head_branch: 'ci/delivery-ready', status: 'in_progress' },
    verify: { status: 'completed', conclusion: 'success', head_sha: sha }, deploy: { id: 55, status: 'in_progress', head_sha: sha }, currentHead: sha }
  const io = { prepare: async () => data, loadLedger: () => ledger, readCompleted: id => completed.get(id),
    saveLedger: value => { writes++; ledger = value }, acquire: () => { lockCount++; return () => { lockCount-- } },
    act: async (_, runId, commit) => { effects++; return { passed: true, runId, sourceCommit: commit } }, complete: (id, value) => { writes++; completed.set(id, value) } }
  return { io, data, completed, counts: () => ({ effects, writes, lockCount }), ledger: () => ledger }
}
test('a successful request repeated after completion performs no deployment, smoke, lock or store write', async () => {
  const f = fixture(), gate = createCoordinator(f.io)
  await gate.deploy('20', sha)
  const before = f.counts(); f.data.run.status = 'completed'; f.data.deploy.status = 'completed'
  const result = await gate.deploy('20', sha)
  assert.equal(result.readOnlyReplay, true); assert.deepEqual(f.counts(), before)
})
test('two concurrent same-run callbacks share exactly one real effect', async () => {
  const f = fixture(); let unblock
  f.io.act = async (_, runId, commit) => { await new Promise(resolve => { unblock = resolve }); return { passed: true, runId, sourceCommit: commit } }
  let calls = 0; const action = f.io.act; f.io.act = (...args) => { calls++; return action(...args) }
  const gate = createCoordinator(f.io), first = gate.deploy('20', sha), duplicate = gate.deploy('20', sha)
  assert.equal(first, duplicate)
  await new Promise(resolve => setImmediate(resolve))
  await assert.rejects(() => gate.deploy('21', sha), /Another deployment/)
  unblock(); await Promise.all([first, duplicate]); assert.equal(calls, 1); assert.equal(f.counts().lockCount, 0)
})
test('inactive and stale requests fail before any environment effect or persistence', async () => {
  for (const mutate of [f => { f.data.deploy.status = 'skipped' }, f => { f.data.run.status = 'completed' }, f => { f.data.currentHead = 'c'.repeat(40) }, f => { f.io.loadLedger = () => ({ schemaVersion: 1, highestStartedRun: 21 }) }]) {
    const f = fixture(); mutate(f)
    await assert.rejects(() => createCoordinator(f.io).deploy('20', sha))
    assert.deepEqual(f.counts(), { effects: 0, writes: 0, lockCount: 0 })
  }
})
test('a failed active deployment preserves its high-water mark and a native rerun may resume it', async () => {
  const f = fixture(); f.io.act = async () => { throw new Error('controlled failure') }
  const gate = createCoordinator(f.io)
  await assert.rejects(() => gate.deploy('20', sha), /controlled failure/)
  assert.equal(f.ledger().highestStartedRun, 20); assert.equal(f.ledger().status, 'FAILED'); assert.equal(f.counts().lockCount, 0)
  f.io.act = async (_, runId, commit) => ({ passed: true, runId, sourceCommit: commit })
  await gate.deploy('20', sha); assert.equal(f.ledger().status, 'COMPLETED')
})
test('the store is rechecked under the lock to close an inter-process sequencing race', async () => {
  const f = fixture(); f.io.acquire = () => { f.io.loadLedger = () => ({ schemaVersion: 1, highestStartedRun: 21 }); return () => {} }
  await assert.rejects(() => createCoordinator(f.io).deploy('20', sha), /older run/)
  assert.equal(f.counts().effects, 0); assert.equal(f.counts().writes, 0)
})
