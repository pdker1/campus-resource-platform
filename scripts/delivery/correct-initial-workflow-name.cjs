// One-off correction for the first run-2 preparation. Never copies, renames or deletes database data.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const runtime = require('./runtime.cjs')
async function main(argv = process.argv.slice(2)) {
  const name = argv[0]
  if (!['test', 'production-rehearsal'].includes(name) || argv.length !== 1) throw Error('Select the initial test or production-rehearsal preparation explicitly')
  return runtime.withLock(name, async () => {
    const state = runtime.load(name), desired = runtime.databaseBindings(name).workflow
    if (!state) throw Error('No recorded preparation exists')
    if (state.databases.workflow === desired) return { environment: name, alreadyCorrected: true }
    if (state.current || state.history?.length) throw Error('This one-off correction cannot rebind a previously deployed environment')
    if (runtime.inspect(state, 'workflow')) throw Error('A workflow listener is active; correction is not allowed')
    runtime.verifyDataDirectory(state)
    const old = state.databases.workflow
    const tables = runtime.sql(state, `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA='${old}' ORDER BY TABLE_NAME;`).split(/\r?\n/).filter(Boolean)
    const allowed = new Set(['workflow_repair_order', 'workflow_repair_event', 'workflow_classroom_application', 'workflow_classroom_event', 'delivery_schema_history'])
    const snapshots = []
    for (const table of tables) {
      if (!allowed.has(table)) throw Error('Unexpected table in the failed initial workflow database')
      const count = Number(runtime.sql(state, `SELECT COUNT(*) FROM \`${table}\`;`, old))
      if (table !== 'delivery_schema_history') assert.equal(count, 0, 'A business row exists; do not rebind or transfer it with this one-off correction')
      const rows = runtime.sql(state, `SET time_zone='+00:00';SELECT * FROM \`${table}\` ORDER BY id;`, old)
      snapshots.push({ table, count, sha256: crypto.createHash('sha256').update(rows).digest('hex') })
    }
    const targetTables = Number(runtime.sql(state, `SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='${desired}';`))
    if (targetTables) throw Error('The corrected target already contains tables; refusing to guess its ownership')
    const correction = { checkedAt: new Date().toISOString(), environment: name, instanceId: state.instanceId,
      from: old, to: desired, priorPreparationOnly: true, businessRows: 0, priorTables: snapshots,
      originalDatabaseRetained: true, noDataCopiedRenamedOrDeleted: true, applicationNamespaceGuardUnchanged: true }
    state.initialWorkflowNameCorrection = correction
    state.databases.workflow = desired
    state.databaseState = { status: 'MIGRATING', reason: 'Corrected empty initial workflow namespace; verified initialization required' }
    runtime.save(state)
    runtime.write(path.join(runtime.root, 'evidence', name + '-initial-workflow-correction.json'), correction)
    console.log(JSON.stringify(correction, null, 2)); return correction
  })
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1 })
module.exports = { main }
