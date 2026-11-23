const { requestIdentity, decision } = require('./deploy-policy.cjs')

// The injected store and effect functions make ordering, replay and concurrency testable
// without touching a running environment or contacting Gitea.
function createCoordinator(io) {
  let active
  async function perform(runId, commit) {
    const data = await io.prepare(runId, commit)
    const context = () => ({ ...data, runId, commit, ledger: io.loadLedger(), completed: io.readCompleted(runId) })
    if (decision(context()) === 'read-only-completed') return { ...io.readCompleted(runId), readOnlyReplay: true }
    const release = io.acquire()
    let started = false
    try {
      if (decision(context()) === 'read-only-completed') return { ...io.readCompleted(runId), readOnlyReplay: true }
      io.saveLedger({ schemaVersion: 1, highestStartedRun: Number(runId), sourceCommit: commit, status: 'DEPLOYING', deployJobId: data.deploy.id })
      started = true
      const result = await io.act(data, runId, commit)
      io.complete(runId, result)
      io.saveLedger({ schemaVersion: 1, highestStartedRun: Number(runId), sourceCommit: commit, status: 'COMPLETED', deployJobId: data.deploy.id })
      return result
    } catch (error) {
      if (started) io.saveLedger({ schemaVersion: 1, highestStartedRun: Number(runId), sourceCommit: commit, status: 'FAILED', deployJobId: data.deploy.id })
      throw error
    } finally { release() }
  }
  function deploy(runId, commit) {
    try { requestIdentity(runId, commit) } catch (error) { return Promise.reject(error) }
    const key = runId + ':' + commit
    if (active) return active.key === key ? active.promise : Promise.reject(new Error('Another deployment is in progress'))
    const promise = perform(runId, commit).finally(() => { active = undefined })
    active = { key, promise }
    return promise
  }
  return { deploy, busy: () => Boolean(active) }
}
module.exports = { createCoordinator }
