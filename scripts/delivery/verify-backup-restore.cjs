// Restore a two-schema logical snapshot to a newly initialized MySQL instance.
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')
const { binaries, execute, isolatedEnvironment, project } = require('./runtime.cjs')
const { hash, metadata, stable } = require('./database-model.cjs')

const databases = ['restore_m1', 'fudan_workflow_restore']
const applicationId = 'M2-00000000-0000-4000-8000-000000000074'
const orderId = 'M3-00000000-0000-4000-8000-000000000075'
const schemas = ['scripts/sql/schema.sql', 'workflow/src/main/resources/schema.sql']
const jarPaths = ['server/target/reservation-server-0.1.0-SNAPSHOT.jar', 'workflow/target/reservation-workflow-0.1.0-SNAPSHOT.jar']
const jarRoot = path.resolve(process.env.BACKUP_RESTORE_JAR_ROOT || project)
const host = '127.0.0.1'
const secret = () => crypto.randomBytes(24).toString('hex')

async function temporaryPort() {
  const socket = net.createServer()
  await new Promise((resolve, reject) => socket.once('error', reject).listen(0, host, resolve))
  const port = socket.address().port
  await new Promise(resolve => socket.close(resolve))
  return port
}

function launch(directory, name, executable, args, env = {}) {
  const log = fs.openSync(path.join(directory, name + '.log'), 'wx')
  try {
    const child = spawn(executable, args, { cwd: directory, env: isolatedEnvironment(env),
      windowsHide: true, stdio: ['ignore', log, log] })
    child.once('error', error => { child.startError = error })
    return child
  } finally { fs.closeSync(log) }
}

async function untilReady(name, child, check) {
  for (let i = 0; i < 120; i++) {
    if (child.startError) throw child.startError
    if (child.exitCode !== null || child.signalCode) throw Error(name + ' exited before readiness; see its private log')
    if (await check()) return
    await delay(500)
  }
  throw Error(name + ' did not become ready; see its private log')
}

async function stopChild(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode) return
  const exit = new Promise(resolve => child.once('exit', resolve))
  child.kill()
  await Promise.race([exit, delay(15000, null, { ref: false })])
  if (child.exitCode === null && !child.signalCode) throw Error('A private child process did not stop: ' + child.pid)
}

async function withMysql(run, name, use) {
  const directory = path.join(run, name)
  fs.mkdirSync(directory)
  const data = path.join(directory, 'data'), init = path.join(directory, 'init.sql')
  const port = await temporaryPort(), password = secret()
  const args = ['--no-defaults', '--protocol=TCP', '--host=' + host, '--port=' + port, '--user=root']
  const env = isolatedEnvironment({ MYSQL_PWD: password, MYSQL_TEST_LOGIN_FILE: path.join(directory, 'unused-login-file') })
  const sql = (statement, database) => execute(binaries.mysql,
    [...args, '--connect-timeout=2', '--default-character-set=utf8mb4', '--batch', '--raw', '--skip-column-names', ...(database ? ['--database=' + database] : [])],
    { input: statement, env, cwd: directory })
  execute(binaries.mysqld, ['--no-defaults', '--initialize-insecure', '--datadir=' + data], { cwd: directory })
  fs.writeFileSync(init, "ALTER USER 'root'@'localhost' IDENTIFIED BY '" + password + "';\n", { flag: 'wx', mode: 0o600 })
  const child = launch(directory, 'mysql', binaries.mysqld, ['--no-defaults', '--datadir=' + data,
    '--init-file=' + init, '--bind-address=' + host, '--port=' + port, '--mysqlx=OFF', '--skip-log-bin',
    '--innodb-buffer-pool-size=64M', '--performance-schema=OFF', '--console'])
  let ownsServer = false
  try {
    await untilReady(name, child, () => {
      let reported
      try { reported = sql('SELECT @@datadir;') } catch { return false }
      assert.equal(fs.realpathSync(reported), fs.realpathSync(data), 'Unexpected MySQL datadir')
      return true
    })
    ownsServer = true
    fs.unlinkSync(init)
    return await use({ port, sql, args, env, uuid: sql('SELECT @@server_uuid;'), version: sql('SELECT VERSION();') })
  } finally {
    if (fs.existsSync(init)) fs.unlinkSync(init)
    if (ownsServer && child.exitCode === null && !child.signalCode) {
      const exit = new Promise(resolve => child.once('exit', resolve))
      try {
        sql('SHUTDOWN;')
        await Promise.race([exit, delay(15000, null, { ref: false })])
      } finally { await stopChild(child) }
    } else await stopChild(child)
  }
}

function tableChecksums(sql) {
  const tables = sql("SELECT CONCAT(TABLE_SCHEMA,'.',TABLE_NAME) FROM information_schema.TABLES WHERE TABLE_SCHEMA IN ('restore_m1','fudan_workflow_restore') ORDER BY TABLE_SCHEMA,TABLE_NAME;").split(/\r?\n/)
  assert.ok(tables.length > 4)
  const rows = sql('CHECKSUM TABLE ' + tables.join(',') + ' EXTENDED;').split(/\r?\n/)
  assert.equal(rows.length, tables.length)
  return Object.fromEntries(rows.map(row => {
    const [table, checksum] = row.split('\t')
    assert.match(checksum, /^\d+$/)
    return [table, checksum]
  }))
}

function schemaHashes(sql) {
  const result = {}
  for (const database of databases) {
    for (const [table, definition] of Object.entries(metadata(sql, database, { includeOwned: true }))) {
      result[database + '.' + table] = hash(JSON.stringify(stable(definition)))
    }
  }
  return result
}

async function readBusinessRecords(run, db, accountPassword) {
  const children = [], readerPassword = secret(), redisPassword = secret()
  const [redisPort, m1Port, workflowPort] = await Promise.all([temporaryPort(), temporaryPort(), temporaryPort()])
  assert.equal(new Set([redisPort, m1Port, workflowPort, db.port]).size, 4)
  const m1 = 'http://' + host + ':' + m1Port, workflow = 'http://' + host + ':' + workflowPort
  db.sql("CREATE USER 'restore_reader'@'127.0.0.1' IDENTIFIED BY '" + readerPassword + "';\n" +
    "GRANT SELECT ON restore_m1.* TO 'restore_reader'@'127.0.0.1';\n" +
    "GRANT UPDATE ON restore_m1.login_account TO 'restore_reader'@'127.0.0.1';\n" +
    "CREATE USER 'restore_workflow'@'127.0.0.1' IDENTIFIED BY '" + readerPassword + "';\n" +
    "GRANT SELECT, CREATE, ALTER, UPDATE ON fudan_workflow_restore.* TO 'restore_workflow'@'127.0.0.1';")
  const redisConfig = path.join(run, 'redis.conf')
  fs.writeFileSync(redisConfig, ['bind ' + host, 'port ' + redisPort, 'requirepass ' + redisPassword, 'save ""', 'appendonly no'].join('\n'), { flag: 'wx', mode: 0o600 })
  const serviceToken = secret()
  try {
    children.push(launch(run, 'redis', binaries.redis, [redisConfig]))
    const m1Child = launch(run, 'm1', binaries.java, ['-Dfile.encoding=UTF-8', '-jar', path.join(jarRoot, jarPaths[0]),
      '--spring.profiles.active=local', '--spring.datasource.hikari.connection-timeout=30000',
      '--reservation.scheduling-enabled=false', '--booking-email.dispatch-enabled=false'], {
      SERVER_ADDRESS: host, SERVER_PORT: String(m1Port),
      SPRING_DATASOURCE_URL: 'jdbc:mysql://' + host + ':' + db.port + '/' + databases[0] + '?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true&characterEncoding=UTF-8',
      SPRING_DATASOURCE_USERNAME: 'restore_reader', SPRING_DATASOURCE_PASSWORD: readerPassword, SPRING_REDIS_HOST: host,
      SPRING_REDIS_PORT: String(redisPort), SPRING_REDIS_PASSWORD: redisPassword, M1_WORKFLOW_SERVICE_TOKEN: serviceToken })
    children.push(m1Child)
    const wfChild = launch(run, 'workflow', binaries.java, ['-Dfile.encoding=UTF-8', '-jar', path.join(jarRoot, jarPaths[1])], {
      WORKFLOW_SERVER_ADDRESS: host, WORKFLOW_PORT: String(workflowPort), WORKFLOW_DATABASE_HOST: host, WORKFLOW_DATABASE_PORT: String(db.port),
      WORKFLOW_DATABASE_NAME: databases[1], WORKFLOW_DATABASE_USERNAME: 'restore_workflow', WORKFLOW_DATABASE_PASSWORD: readerPassword,
      WORKFLOW_DATABASE_CONNECTION_TIMEOUT_MS: '30000', WORKFLOW_SERVICE_TOKEN: serviceToken, WORKFLOW_M1_BASE_URL: m1,
      WORKFLOW_CLASSROOM_SCHEDULING_ENABLED: 'false', WORKFLOW_REPAIR_SCHEDULING_ENABLED: 'false' })
    children.push(wfChild)
    const healthy = async base => {
      try { return (await fetch(base + '/actuator/health', { signal: AbortSignal.timeout(2000), redirect: 'error' })).ok }
      catch { return false }
    }
    await Promise.all([untilReady('M1', m1Child, () => healthy(m1)), untilReady('workflow', wfChild, () => healthy(workflow))])
    async function request(base, route, options) {
      const response = await fetch(base + '/api/v1' + route, { ...options, signal: AbortSignal.timeout(15000), redirect: 'error' })
      const value = await response.json()
      assert.ok(response.ok, route + ' HTTP ' + response.status + ', business code ' + value.code)
      assert.equal(value.code, 0)
      return value.data
    }
    const session = await request(m1, '/auth/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountType: 'STUDENT', loginName: 'restore-student', password: accountPassword }) })
    assert.equal(session.identity.accountId, '61')
    const options = { headers: { Authorization: 'Bearer ' + session.token } }
    const seat = await request(m1, '/student/reservations/73', options)
    const classroom = await request(workflow, '/workflow/classroom-applications/' + applicationId, options)
    const repair = await request(workflow, '/workflow/repairs/' + orderId, options)
    const result = {
      seat: [seat.id, seat.status, seat.roomName, seat.seatCode],
      classroom: [classroom.id, classroom.status, classroom.purpose, classroom.events.map(event => event.eventType)],
      repair: [repair.id, repair.status, repair.title, repair.events.map(event => event.eventType)]
    }
    assert.deepEqual(result, { seat: ['73', 'COMPLETED', '恢复演练教室', 'A101'],
      classroom: [applicationId, 'EXPIRED', '恢复点内的整室申请', ['SUBMITTED', 'EXPIRED']], repair: [orderId, 'CREATED', '恢复点内的灯具工单', ['CREATED']] })
    return result
  } finally {
    for (const child of children.reverse()) await stopChild(child)
    fs.unlinkSync(redisConfig)
  }
}

async function main() {
  const parent = path.join(project, '.run/backup-restore')
  for (const jar of jarPaths) fs.accessSync(path.join(jarRoot, jar))
  fs.mkdirSync(parent, { recursive: true })
  const run = fs.mkdtempSync(path.join(parent, 'run-')), dump = path.join(run, 'snapshot.sql')
  const accountPassword = secret(), salt = crypto.randomBytes(16)
  const passwordHash = 'pbkdf2-sha256$600000$' + salt.toString('base64') + '$' + crypto.pbkdf2Sync(accountPassword, salt, 600000, 32, 'sha256').toString('base64')
  const report = { sourceCommit: execute('git', ['rev-parse', 'HEAD']), files: {}, databaseNames: databases }
  for (const file of [...schemas, 'scripts/delivery/verify-backup-restore.sql', 'scripts/delivery/verify-backup-restore.cjs']) {
    report.files[file] = hash(fs.readFileSync(path.join(project, file)))
  }
  for (const file of jarPaths) report.files[file] = hash(fs.readFileSync(path.join(jarRoot, file)))
  await withMysql(run, 'source', async db => {
    for (const [index, database] of databases.entries()) {
      db.sql('CREATE DATABASE ' + database + ' CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;')
      db.sql(fs.readFileSync(path.join(project, schemas[index])), database)
    }
    db.sql("SET time_zone='+00:00'; SET @fixture_hash='" + passwordHash + "', @application_id='" + applicationId + "', @order_id='" + orderId + "';\n" +
      fs.readFileSync(path.join(__dirname, 'verify-backup-restore.sql'), 'utf8'))
    report.source = { uuid: db.uuid, version: db.version, port: db.port, checksums: tableChecksums(db.sql), schemaHashes: schemaHashes(db.sql) }
    // No other writer runs between this UTC marker and the end of the single InnoDB snapshot.
    report.recoveryPointUtc = db.sql("SELECT DATE_FORMAT(UTC_TIMESTAMP(6),'%Y-%m-%dT%H:%i:%s.%fZ');")
    const dumpTool = process.env.DELIVERY_MYSQLDUMP_EXE || path.join(path.dirname(binaries.mysql), process.platform === 'win32' ? 'mysqldump.exe' : 'mysqldump')
    execute(dumpTool, [...db.args, '--single-transaction', '--quick', '--hex-blob', '--default-character-set=utf8mb4',
      '--skip-add-drop-table', '--no-tablespaces', '--set-gtid-purged=OFF', '--result-file=' + dump, '--databases', ...databases], { env: db.env })
    report.backup = { file: 'snapshot.sql', bytes: fs.statSync(dump).size, sha256: hash(fs.readFileSync(dump)) }
    db.sql("UPDATE restore_m1.study_room SET name='恢复点后的改名' WHERE id=71; UPDATE fudan_workflow_restore.workflow_repair_order SET title='恢复点后的改名' WHERE work_order_id='" + orderId + "';")
    const laterValues = db.sql("SELECT name FROM restore_m1.study_room WHERE id=71; SELECT title FROM fudan_workflow_restore.workflow_repair_order WHERE work_order_id='" + orderId + "';")
    assert.deepEqual(laterValues.split(/\r?\n/), ['恢复点后的改名', '恢复点后的改名'])
  })
  await withMysql(run, 'target', async db => {
    assert.notEqual(db.uuid, report.source.uuid)
    assert.equal(db.sql("SELECT COUNT(*) FROM information_schema.SCHEMATA WHERE SCHEMA_NAME IN ('restore_m1','fudan_workflow_restore');"), '0')
    const bytes = fs.readFileSync(dump)
    assert.equal(hash(bytes), report.backup.sha256)
    db.sql(bytes)
    const restored = tableChecksums(db.sql)
    assert.deepEqual(restored, report.source.checksums)
    assert.deepEqual(schemaHashes(db.sql), report.source.schemaHashes)
    report.target = { uuid: db.uuid, version: db.version, port: db.port, matchingTables: Object.keys(restored).length,
      businessRecords: await readBusinessRecords(run, db, accountPassword) }
    assert.deepEqual(tableChecksums(db.sql), restored)
  })
  fs.writeFileSync(path.join(run, 'verification.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' })
  console.log('Backup restore verified: ' + path.join(run, 'verification.json'))
}

main().catch(error => { console.error(error.message); process.exitCode = 1 })
