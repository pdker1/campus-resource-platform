const fs = require('node:fs')
const path = require('node:path')
const { randomBytes } = require('node:crypto')
const { spawnSync } = require('node:child_process')
const { parseArgs } = require('node:util')
const storage = require('./maintenance-test-env.cjs')

const suites = {
  reservation: 'ReservationIntegrationTest', management: 'ManagementIntegrationTest',
  statistics: 'StatisticsIntegrationTest', policy: 'ReservationPolicyIntegrationTest',
}
const all = [...Object.values(suites), 'AuthIntegrationTest', 'ResourceIntegrationTest', 'StudentIntegrationTest']

async function main() {
  const { values } = parseArgs({ options: { suite: { type: 'string', default: 'reservation' }, offline: { type: 'boolean' } } })
  if (values.suite !== 'all' && !Object.hasOwn(suites, values.suite)) throw Error('Choose reservation, management, statistics, policy or all')
  const selected = values.suite === 'all' ? all : [suites[values.suite]]
  const state = storage.readState()
  for (const name of ['mysql', 'redis']) {
    if (!await storage.ensureOwnedPort(state, name)) throw Error('Start the owned 13306/16379 test storage first')
  }
  const dataDir = path.join(storage.runtime, 'mysql-data')
  if (path.resolve(storage.sql(state, 'SELECT @@datadir')).toLowerCase() !== dataDir.toLowerCase()) throw Error('Unexpected MySQL data directory')

  const id = randomBytes(8).toString('hex')
  const database = 'fudan_reservation_regression_' + id + '_it'
  const account = 'regression_' + id
  const password = randomBytes(24).toString('hex')
  const folder = path.join(storage.root, '.run', 'reservation-regression-' + id)
  fs.mkdirSync(folder)
  console.log('Isolated database ' + database + ' on 13306; Redis 16379. Reports in ' + folder)
  storage.sql(state, `CREATE DATABASE ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
    CREATE USER '${account}'@'127.0.0.1' IDENTIFIED BY '${password}';
    GRANT ALL PRIVILEGES ON \`${database.replaceAll('_', '\\_')}\`.* TO '${account}'@'127.0.0.1';`)
  const sql = text => storage.sql(state, text, database, { user: account, password })
  for (const file of ['schema.sql', 'base-data.sql', 'sample-data.sql', 'resource-sample-data.sql']) {
    sql(fs.readFileSync(path.join(storage.root, 'scripts/sql', file), 'utf8'))
  }
  sql("UPDATE reservation_policy SET max_single_hours=7, version=9, updated_by=(SELECT MIN(id) FROM login_account) WHERE policy_key='GLOBAL'")
  const readPolicy = () => sql("SELECT max_single_hours, version, updated_by, updated_at FROM reservation_policy WHERE policy_key='GLOBAL'")
  const original = readPolicy()
  const server = path.join(storage.root, 'server')
  fs.copyFileSync(path.join(server, 'pom.xml'), path.join(folder, 'pom.xml'))
  fs.cpSync(path.join(server, 'src'), path.join(folder, 'src'), { recursive: true })
  const cache = path.join(storage.root, '.tools/m2')
  const args = ['-B', ...(values.offline ? ['-o'] : []), ...(fs.existsSync(cache) ? ['-Dmaven.repo.local=' + cache] : []),
    '-Dspring.main.sources=com.fudan.reservation.IsolatedIntegrationTestConfiguration', '-Dtest=' + selected.join(','), 'test']
  const environment = storage.isolatedEnvironment({
    ...(process.env.JAVA_HOME ? { JAVA_HOME: process.env.JAVA_HOME } : {}),
    DB_NAME: database, DB_HOST: '127.0.0.1', DB_PORT: '13306', DB_USERNAME: account, DB_PASSWORD: password,
    DELIVERY_EXPECTED_DATADIR: dataDir, REDIS_HOST: '127.0.0.1', REDIS_PORT: '16379', REDIS_PASSWORD: state.redisPassword,
    RUN_RESERVATION_INTEGRATION: 'true', RUN_MANAGEMENT_INTEGRATION: 'true', RUN_STATISTICS_INTEGRATION: 'true',
    RUN_AUTH_INTEGRATION: 'true', RUN_RESOURCE_INTEGRATION: 'true', RUN_STUDENT_INTEGRATION: 'true',
    BOOKING_EMAIL_ENABLED: 'false', BOOKING_EMAIL_DISPATCH_ENABLED: 'false', REGRESSION_MAVEN_ARGS: JSON.stringify(args),
  })
  const log = fs.openSync(path.join(folder, 'tests.log'), 'w')
  let result
  try {
    result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '$argsForMaven=@(ConvertFrom-Json $env:REGRESSION_MAVEN_ARGS); & mvn.cmd @argsForMaven; exit $LASTEXITCODE'],
    { cwd: folder, env: environment, stdio: ['ignore', log, log], windowsHide: true })
  } finally {
    fs.closeSync(log)
    const after = readPolicy()
    if (after !== original) throw Error('Global policy changed. Inspect the isolated database and ' + folder)
    console.log('Global policy restored: ' + original + ' -> ' + after)
  }
  if (result.error) throw result.error
  if (result.status !== 0) throw Error('Maven failed; inspect ' + path.join(folder, 'tests.log'))
  for (const suite of selected) {
    const report = fs.readFileSync(path.join(folder, 'target/surefire-reports/com.fudan.reservation.' + suite + '.txt'), 'utf8')
    const counts = report.match(/Tests run: (\d+), Failures: 0, Errors: 0, Skipped: (\d+)/)
    const expectedSkipped = suite === 'StudentIntegrationTest' ? 1 : 0 // separate 1,000-row load exercise
    if (!counts || Number(counts[2]) !== expectedSkipped || Number(counts[1]) <= expectedSkipped) throw Error(suite + ' did not execute the expected suite')
    console.log(suite + ': ' + counts[0])
  }
  // Both names were created without IF NOT EXISTS by this invocation. Keep failed runs for diagnosis.
  storage.sql(state, `DROP USER '${account}'@'127.0.0.1'; DROP DATABASE \`${database}\`;`)
  console.log('Removed this run\'s database and SQL account; reports retained in ' + folder)
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
