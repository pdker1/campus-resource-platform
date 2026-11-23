// Pure authorization and sequencing policy. No filesystem, network or deployment side effects.
function requestIdentity(runId, commit) {
  if (!/^[1-9][0-9]*$/.test(runId) || !Number.isSafeInteger(Number(runId)) || !/^[a-f0-9]{40}$/.test(commit)) throw new Error('A real run ID and exact commit are required')
}
function decision({ runId, commit, manifest, manifestPath, manifestSha256, run, verify, deploy, currentHead, ledger, completed }) {
  requestIdentity(runId, commit)
  if (manifest.runId !== runId || manifest.sourceCommit !== commit || manifest.pipelineCommit !== commit || run.head_sha !== commit) throw new Error('Requested run and verified source differ')
  if (run.head_branch === 'ci/history-m2') throw new Error('Historical reproduction cannot deploy to the current test environment')
  if (completed) {
    if (completed.passed !== true || completed.runId !== runId || completed.sourceCommit !== commit) throw new Error('Stored completion does not match this request')
    if ((manifestPath && completed.manifestPath !== manifestPath) || (manifestSha256 && completed.manifestSha256 !== manifestSha256)) throw new Error('This completed run is already bound to another immutable artifact; create a new native run')
    return 'read-only-completed'
  }
  if (run.status !== 'in_progress' || deploy?.status !== 'in_progress' || deploy.head_sha !== commit || !Number.isSafeInteger(deploy.id)) throw new Error('The matching native deploy-test job must currently be executing')
  if (verify?.status !== 'completed' || verify.conclusion !== 'success' || verify.head_sha !== commit) throw new Error('The matching native verify job must have succeeded')
  if (currentHead !== commit) throw new Error('This run has been replaced by a newer source revision')
  if (!ledger || ledger.schemaVersion !== 1 || !Number.isSafeInteger(ledger.highestStartedRun) || ledger.highestStartedRun < 0) throw new Error('Invalid deployment sequence ledger')
  if (Number(runId) < ledger.highestStartedRun) throw new Error('An older run cannot replace a newer test deployment')
  if (Number(runId) === ledger.highestStartedRun && ledger.sourceCommit !== commit) throw new Error('The resumed run has a different source revision')
  return Number(runId) === ledger.highestStartedRun ? 'resume-active-run' : 'start-active-run'
}
module.exports = { requestIdentity, decision }
