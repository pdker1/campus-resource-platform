// Read-only data evidence around a real historical -> modern application release.
// Row contents never leave MySQL: only primary IDs and SHA256 digests are recorded.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const runtime = require('./runtime.cjs')
const database = require('./database-model.cjs')
const manager = require('./manager.cjs')
const sha = require('./artifact.cjs').sha

async function main(argv = process.argv.slice(2)) {
  const [action, ...args] = argv
  const { options } = manager.argumentsOf(['verify-schema', ...args])
  const environment = options.environment
  if (!['capture', 'verify'].includes(action) || environment !== 'production-rehearsal') throw Error('Use capture|verify --environment production-rehearsal')
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(options.label || '')) throw Error('An explicit safe --label is required')
  const state = runtime.load(environment)
  if (!state?.current || state.databaseState?.status !== 'READY') throw Error('A successful owned application release is required')
  for (const service of ['mysql', 'redis', 'm1', 'workflow', 'web']) if (!runtime.inspect(state, service)) throw Error('Every owned service must be running')
  runtime.verifyDataDirectory(state)
  const file = path.join(runtime.root, 'evidence', options.label + '-schema-before.json')
  const sql = (module, query) => runtime.sql(state, query, state.databases[module])
  const identity = { instanceId: state.instanceId, mysqlUuid: runtime.sql(state, 'SELECT @@server_uuid'), databases: state.databases }
  function rows(module, table, columns, ids) {
    assert.ok(['m1', 'workflow'].includes(module)); assert.match(table, /^[a-z][a-z0-9_]*$/)
    assert.ok(columns.length > 0 && columns.length <= 512)
    for (const column of columns) assert.match(column.name, /^[a-z][a-z0-9_]*$/)
    for (const id of ids || []) assert.match(id, /^\d+$/)
    const expression = columns.map(column => /binary/.test(column.type) ? `HEX(\`${column.name}\`)` : `CAST(\`${column.name}\` AS CHAR)`)
    const filter = ids ? ' WHERE id IN (' + (ids.length ? ids.join(',') : 'NULL') + ')' : ''
    const output = sql(module, `SELECT id,SHA2(CAST(JSON_ARRAY(${expression.join(',')}) AS CHAR),256) FROM \`${table}\`${filter} ORDER BY id`)
    return output ? output.split(/\r?\n/).map(line => {
      const [id, digest] = line.split('\t')
      assert.match(id, /^\d+$/); assert.match(digest, /^[a-f0-9]{64}$/)
      return { id, digest }
    }) : []
  }
  if (action === 'capture') {
    if (fs.existsSync(file)) throw Error('Capture labels are immutable; choose a new label')
    const modules = {}
    for (const module of ['m1', 'workflow']) {
      const output = sql(module, `SELECT TABLE_NAME,COLUMN_NAME,COLUMN_TYPE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=${database.quote(state.databases[module])} AND TABLE_NAME NOT IN ('delivery_schema_history','delivery_bootstrap','delivery_legacy_admin') ORDER BY TABLE_NAME,ORDINAL_POSITION`)
      const tables = {}
      for (const line of output.split(/\r?\n/).filter(Boolean)) {
        const [table, name, type] = line.split('\t')
        assert.match(table, /^[a-z][a-z0-9_]*$/); assert.match(name, /^[a-z][a-z0-9_]*$/)
        ;(tables[table] ||= { columns: [] }).columns.push({ name, type })
      }
      for (const [table, value] of Object.entries(tables)) {
        assert.ok(value.columns.some(column => column.name === 'id'), 'Expected an internal id primary key: ' + table)
        value.rows = rows(module, table, value.columns)
        value.sha256 = sha(JSON.stringify(value.rows))
      }
      modules[module] = tables
    }
    const snapshot = { checkedAt: new Date().toISOString(), environment, identity, version: state.current.sourceCommit,
      schemaFingerprint: state.databaseState.schemaFingerprint, modules, rowContentsRecorded: false }
    runtime.write(file, snapshot)
    const result = { captured: true, environment, sourceCommit: snapshot.version, file: path.relative(runtime.root, file).replaceAll('\\', '/'),
      tables: Object.fromEntries(Object.entries(modules).map(([module, tables]) => [module, Object.keys(tables).length])),
      rows: Object.fromEntries(Object.entries(modules).map(([module, tables]) => [module, Object.values(tables).reduce((count, table) => count + table.rows.length, 0)])) }
    console.log(JSON.stringify(result, null, 2)); return result
  }
  const before = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(before.environment, environment); assert.deepEqual(identity, before.identity)
  assert.notEqual(state.current.sourceCommit, before.version, 'A different actual application release must be running')
  assert.notEqual(state.databaseState.schemaFingerprint, before.schemaFingerprint, 'This evidence requires a real schema change')
  const tables = []
  for (const [module, moduleTables] of Object.entries(before.modules)) for (const [table, value] of Object.entries(moduleTables)) {
    const after = rows(module, table, value.columns, value.rows.map(row => row.id))
    assert.deepEqual(after, value.rows, `Original fields or rows changed in ${module}.${table}`)
    tables.push({ module, table, retainedRows: after.length, oldColumns: value.columns.map(column => column.name), sha256: value.sha256 })
  }
  let oldSchemaRollbackRefused = false
  if (options['old-tag']) {
    try { await manager.main(['rollback', '--environment', environment, '--tag', options['old-tag'], '--actor', 'REHEARSAL_AUTOMATION']) }
    catch (error) { if (!String(error.message).includes('target schema contract is not proven compatible')) throw error; oldSchemaRollbackRefused = true }
    assert.equal(oldSchemaRollbackRefused, true, 'Old incompatible application tag must be refused')
    assert.equal(runtime.load(environment).current.sourceCommit, state.current.sourceCommit)
  }
  const report = { checkedAt: new Date().toISOString(), passed: true, environment, actor: 'REHEARSAL_AUTOMATION', humanApprovalClaimed: false,
    fromCommit: before.version, toCommit: state.current.sourceCommit, fromSchemaFingerprint: before.schemaFingerprint,
    toSchemaFingerprint: state.databaseState.schemaFingerprint, physicalDatabaseIdentityPreserved: true,
    allOriginalRowsAndFieldsPreserved: true, oldSchemaRollbackRefused, tables,
    migrationRecords: Object.fromEntries(['m1', 'workflow'].map(module => [module, sql(module, "SELECT version_key,checksum,state FROM delivery_schema_history ORDER BY id").split(/\r?\n/).map(line => { const [version, checksum, state] = line.split('\t'); return { version, checksum, state } })])),
    scope: 'Read-only digests surrounding a real application release. No fixture writes, data restoration, destructive downgrade or host-clock changes.' }
  runtime.write(path.join(runtime.root, 'evidence', options.label + '-schema-transition.json'), report)
  console.log(JSON.stringify({ passed: true, fromCommit: report.fromCommit, toCommit: report.toCommit,
    retainedTables: tables.length, retainedRows: tables.reduce((count, table) => count + table.retainedRows, 0),
    oldSchemaRollbackRefused, report: 'evidence/' + options.label + '-schema-transition.json' }, null, 2)); return report
}
if (require.main === module) main().catch(error => { console.error('Schema transition verification failed: ' + error.message); process.exitCode = 1 })
module.exports = { main }
