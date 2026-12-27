// Run in the short-lived migrator. Both application accounts have only one database.
const fs = require('node:fs')
const root = require('node:path').resolve(__dirname, '../..')
const { main: manage } = require('../../scripts/delivery/manage-database.cjs')
const { client, quote } = require('../../scripts/delivery/database-model.cjs')

function decide({ receipt, system, cold }) {
  if (receipt) return 'verify'
  if (system) return 'retain'
  return cold ? 'initialize' : 'manual'
}

async function ensureAdmin({ sql, db, run }, file, intent) {
  const query = statement => Number(sql(statement, db))
  const hasReceipts = query("SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='delivery_bootstrap'")
  const receipt = hasReceipts && query('SELECT COUNT(*) FROM delivery_bootstrap WHERE login_name=' + quote(process.env.DELIVERY_BOOTSTRAP_LOGIN))
  const system = query("SELECT COUNT(*) FROM management_account_role a JOIN management_role r ON r.id=a.role_id WHERE r.code='SYSTEM_ADMIN'")
  const cold = fs.existsSync(file) && fs.readFileSync(file, 'utf8') === intent
  const decision = decide({ receipt, system, cold })
  if (decision === 'manual') throw Error('Existing database needs explicit administrator review')
  if (decision !== 'retain') await run('bootstrap', true)
  if (cold) fs.unlinkSync(file)
  console.log('Administrator policy:', decision)
}

async function migrate(mode) {
  const env = process.env
  const target = env.CAMPUS_ENV
  if (!['test', 'production'].includes(target)) throw Error('Unknown environment')
  if (!['plan', 'deploy', 'status', 'demo'].includes(mode)) throw Error('Unknown database action')
  if (mode === 'demo' && target !== 'test') throw Error('Demo data is restricted to test')
  const jobs = []
  for (const [name, db, password] of [
    ['m1', 'delivery_m1_' + target, env.M1_PASSWORD],
    ['workflow', 'fudan_workflow_delivery_' + target, env.WORKFLOW_PASSWORD]
  ]) {
    const settings = { mysql: 'mysql', host: 'mysql', port: '3306', user: 'campus_' + name, password }
    const sql = client(settings)
    const run = async (action, apply = false) => {
      Object.assign(env, { DB_HOST: settings.host, DB_PORT: settings.port, DB_USERNAME: settings.user,
        DB_PASSWORD: password, DB_NAME: db, DELIVERY_EXPECTED_DATADIR: '/var/lib/mysql' })
      await manage(['--module', name, '--database', db, '--action', action,
        '--source-root', root, ...(apply ? ['--apply'] : [])])
    }
    const tables = Number(sql('SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=' + quote(db)))
    const action = tables === 0 ? 'initialize' : 'upgrade'
    await run(['deploy', 'plan'].includes(mode) ? action : 'status')
    jobs.push({ name, db, sql, run, action })
  }

  // Check both plans before the first write. MySQL DDL can commit implicitly.
  if (mode === 'deploy') {
    const first = jobs[0]
    const file = '/intent/first-admin'
    const intent = JSON.stringify([first.sql('SELECT @@server_uuid'), first.db, env.DELIVERY_BOOTSTRAP_LOGIN])
    if (first.action === 'initialize') {
      fs.writeFileSync(file + '.tmp', intent, { mode: 0o600 })
      fs.renameSync(file + '.tmp', file)
    }
    for (const { run, action } of jobs) {
      await run(action, true)
      await run('status')
    }
    await ensureAdmin(first, file, intent)
  }
  if (mode === 'demo') {
    // Only insert classrooms and seats. Do not copy the public example password hashes.
    const data = fs.readFileSync(root + '/scripts/sql/resource-sample-data.sql', 'utf8')
    jobs[0].sql(data, jobs[0].db)
    console.log('Test room and seat fixtures applied')
  }
}

module.exports = { decide }
if (require.main === module) migrate(process.argv[2]).catch(err => {
  console.error('Migration stopped:', err instanceof SyntaxError ? 'invalid response' : err.message)
  process.exitCode = 1
})
