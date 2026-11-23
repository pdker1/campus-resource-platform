async function main() {
  const [runId, sourceCommit] = process.argv.slice(2)
  if (!/^[0-9]+$/.test(runId || '') || !/^[a-f0-9]{40}$/.test(sourceCommit || '')) throw new Error('Expected exact Gitea run ID and source commit')
  const result = await fetch('http://127.0.0.1:33001/deploy-test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ runId, sourceCommit }), signal: AbortSignal.timeout(25 * 60 * 1000) })
  const data = await result.json()
  if (!result.ok || data.passed !== true) throw new Error(data.error || 'Automatic test deployment did not pass')
  console.log(JSON.stringify(data))
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
