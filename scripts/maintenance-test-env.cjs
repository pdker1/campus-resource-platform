const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')
const crypto = require('node:crypto')
const { spawn, spawnSync } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')

const root = path.resolve(__dirname, '..')
const runtime = path.join(root, '.run', 'maintenance-network')
const statePath = path.join(runtime, 'state.json')
const ports = { mysql: 13306, redis: 16379, m1: 18080, web: 18081, m3: 18082, inbox: 12525, mailWeb: 18025 }
const binaries = {
  mysql: process.env.INTEGRATION_MYSQL_EXE || 'mysql',
  mysqld: process.env.INTEGRATION_MYSQLD_EXE || 'mysqld',
  redis: process.env.INTEGRATION_REDIS_EXE || 'redis-server',
  java: process.env.INTEGRATION_JAVA_EXE || 'java',
  nginx: process.env.INTEGRATION_NGINX_EXE || path.join(root, '.tools', 'nginx-1.31.8', 'nginx.exe'),
}

function save(state) {
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2), { mode: 0o600 })
}

function secret() {
  return crypto.randomBytes(24).toString('hex')
}

function readState() {
  if (!fs.existsSync(statePath)) throw new Error('Start the isolated storage first.')
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'))
  if (state.runtime !== runtime) throw new Error('Runtime manifest path does not match this checkout.')
  return state
}

function run(executable, args, options = {}) {
  const result = spawnSync(executable, args, {
    cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 10 * 1024 * 1024,
    ...options,
  })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${path.basename(executable)} failed. ${result.stderr || result.stdout}`)
  return result.stdout.trim()
}

function isolatedEnvironment(overrides = {}, parent = process.env) {
  const allowed = new Set(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP',
    'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA',
    'PROGRAMFILES', 'PROGRAMFILES(X86)', 'SYSTEMDRIVE', 'OS', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE'])
  const environment = {}
  for (const [name, value] of Object.entries(parent)) {
    if (allowed.has(name.toUpperCase())) environment[name] = value
  }
  return { ...environment, ...overrides }
}

function assistantEnvironment(parent = process.env) {
  const names = ['DEEPSEEK_API_KEY', 'DEEPSEEK_BASE_URL', 'DEEPSEEK_MODEL', 'DEEPSEEK_CONNECT_TIMEOUT_MS', 'DEEPSEEK_READ_TIMEOUT_MS']
  const environment = {}
  for (const name of names) if (typeof parent[name] === 'string' && parent[name] !== '') environment[name] = parent[name]
  return environment
}

function workflowEnvironment(state, baseUrl) {
  return {
    M1_WORKFLOW_SERVICE_TOKEN: state.serviceToken, M1_BASE_URL: baseUrl,
    WORKFLOW_DB_HOST: '127.0.0.1', WORKFLOW_DB_PORT: String(ports.mysql),
    WORKFLOW_DB_NAME: state.databases.m3, WORKFLOW_DB_USERNAME: 'm3_integration', WORKFLOW_DB_PASSWORD: state.m3Password,
    WORKFLOW_DATABASE_HOST: '127.0.0.1', WORKFLOW_DATABASE_PORT: String(ports.mysql),
    WORKFLOW_DATABASE_NAME: state.databases.m3, WORKFLOW_DATABASE_USERNAME: 'm3_integration', WORKFLOW_DATABASE_PASSWORD: state.m3Password,
    WORKFLOW_M1_BASE_URL: baseUrl, WORKFLOW_SERVICE_TOKEN: state.serviceToken, ...assistantEnvironment(),
  }
}

function reservationEnvironment(state) {
  return {
    DB_HOST: '127.0.0.1', DB_PORT: String(ports.mysql), M1_WORKFLOW_SERVICE_TOKEN: state.serviceToken,
    DB_NAME: state.databases.m1, DB_USERNAME: 'm1_integration', DB_PASSWORD: state.m1Password,
    REDIS_HOST: '127.0.0.1', REDIS_PORT: String(ports.redis), REDIS_PASSWORD: state.redisPassword,
    SPRING_DATASOURCE_URL: `jdbc:mysql://127.0.0.1:${ports.mysql}/${state.databases.m1}?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true&characterEncoding=UTF-8`,
    SPRING_DATASOURCE_USERNAME: 'm1_integration', SPRING_DATASOURCE_PASSWORD: state.m1Password,
    SPRING_REDIS_HOST: '127.0.0.1', SPRING_REDIS_PORT: String(ports.redis), SPRING_REDIS_PASSWORD: state.redisPassword,
    SPRING_REDIS_URL: '', BOOKING_EMAIL_ENABLED: 'true', BOOKING_EMAIL_HOST: '127.0.0.1',
    BOOKING_EMAIL_PORT: String(ports.inbox), BOOKING_EMAIL_FROM: 'reservation@example.invalid',
    BOOKING_EMAIL_USERNAME: '', BOOKING_EMAIL_PASSWORD: '', BOOKING_EMAIL_START_TLS_REQUIRED: 'false',
  }
}

function reservationArguments() {
  return ['-Dfile.encoding=UTF-8', '-jar', path.join(runtime, 'm1.jar'), '--spring.profiles.active=local',
    '--server.address=127.0.0.1', `--server.port=${ports.m1}`, '--reservation.scheduling-enabled=false',
    '--reservation.redis-key-prefix=reservation:maintenance-integration:', `--logging.file.name=${path.join(runtime, 'm1.log')}`]
}

function sql(state, statement, database, credentials = {}) {
  return run(binaries.mysql, [
    '--no-defaults', '--protocol=TCP', '--host=127.0.0.1', `--port=${ports.mysql}`, '--connect-timeout=5',
    `--user=${credentials.user || 'root'}`, '--default-character-set=utf8mb4',
    '--batch', '--raw', '--skip-column-names', ...(database ? [`--database=${database}`] : []),
  ], { input: statement, env: isolatedEnvironment({ MYSQL_PWD: credentials.password ?? state.rootPassword }) })
}

function listening(port) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port })
    socket.setTimeout(500)
    socket.once('connect', () => { socket.destroy(); resolve(true) })
    socket.once('error', error => {
      if (error.code === 'EACCES' || error.code === 'EPERM') reject(error)
      else resolve(false)
    })
    socket.once('timeout', () => { socket.destroy(); resolve(false) })
  })
}

async function waitFor(description, check) {
  for (let attempt = 0; attempt < 120; attempt++) {
    try { if (await check()) return } catch {}
    await delay(500)
  }
  throw new Error(`${description} did not become ready. See ${runtime}.`)
}

function identity(pid) {
  if (process.platform !== 'win32') {
    const fields = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(' ')
    return { executable: fs.readlinkSync(`/proc/${pid}/exe`), started: fields[21] }
  }
  const command = `$p=Get-Process -Id ${Number(pid)} -ErrorAction SilentlyContinue; if($null -eq $p -or $null -eq $p.StartTime -or [string]::IsNullOrEmpty($p.Path)){Write-Output 'null'}else{$w=Get-CimInstance Win32_Process -Filter 'ProcessId=${Number(pid)}' -ErrorAction Stop;[pscustomobject]@{executable=$p.Path;started=$p.StartTime.ToUniversalTime().Ticks.ToString();parentPid=$w.ParentProcessId;commandLine=$w.CommandLine} | ConvertTo-Json -Compress}`
  return JSON.parse(run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command]))
}

function listenerPids(port) {
  if (process.platform !== 'win32') throw new Error('This native test environment requires Windows listener ownership inspection.')
  const command = `@(Get-NetTCPConnection -LocalPort ${Number(port)} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique) | ConvertTo-Json -Compress`
  const output = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command])
  if (!output) return []
  const parsed = JSON.parse(output)
  return Array.isArray(parsed) ? parsed : [parsed]
}

function sameProcess(expected, current) {
  return Boolean(expected && current && expected.executable === current.executable && expected.started === current.started)
}

function assertListenerIdentity(expected, observed, instanceId) {
  if (!expected || !expected.listener || expected.instanceId !== instanceId || observed.pids.length !== 1
      || expected.listener.pid !== observed.pids[0] || !sameProcess(expected, observed.controller)
      || !sameProcess(expected.listener, observed.listener)) {
    throw new Error('The listening process does not belong to the recorded isolated instance.')
  }
}

async function publishedListenerPid(port, inspect = listenerPids) {
  // Windows can accept connections before the listener appears in the TCP ownership table.
  let owners = inspect(port)
  for (let attempt = 0; owners.length === 0 && attempt < 4; attempt++) {
    await delay(250)
    owners = inspect(port)
  }
  if (owners.length !== 1) throw new Error(`Cannot establish one owner for port ${port}.`)
  return owners[0]
}

async function captureListener(state, name) {
  const expected = state.processes[name]
  if (!expected) throw new Error(`No recorded ${name} process owns port ${ports[name]}.`)
  const controller = identity(expected.pid)
  if (!sameProcess(expected, controller)) throw new Error(`The recorded ${name} controller changed.`)
  const normalizedCommand = (controller.commandLine || '').replaceAll('\\', '/').toLowerCase()
  const requiredPath = name === 'mysql' ? path.join(runtime, 'mysql-data')
    : name === 'redis' ? path.join(runtime, 'redis.conf')
    : name === 'web' ? root : ['inbox', 'mailWeb'].includes(name) ? path.join(runtime, 'mailbox') : path.join(runtime, `${name}.jar`)
  if (!normalizedCommand.includes(requiredPath.replaceAll('\\', '/').toLowerCase())) {
    throw new Error(`The ${name} command does not reference this isolated runtime.`)
  }
  if (name === 'web' && !normalizedCommand.includes('deploy/local-integration/nginx.conf')) {
    throw new Error('The Nginx controller uses another configuration.')
  }
  const owner = await publishedListenerPid(ports[name])
  const listener = identity(owner)
  let ancestor = owner
  for (let depth = 0; depth < 5 && ancestor !== expected.pid; depth++) {
    const processInfo = identity(ancestor)
    ancestor = processInfo ? processInfo.parentPid : 0
  }
  if (ancestor !== expected.pid || !listener || listener.executable !== expected.executable) {
    throw new Error(`Port ${ports[name]} belongs to an unrelated process.`)
  }
  if (!state.instanceId) state.instanceId = secret()
  expected.instanceId = state.instanceId
  expected.listener = { pid: owner, executable: listener.executable, started: listener.started }
  save(state)
}

async function ensureOwnedPort(state, name) {
  if (!await listening(ports[name])) return false
  const expected = state.processes[name]
  if (!expected) throw new Error(`Port ${ports[name]} is occupied by an unrecorded process.`)
  if (!expected.listener) await captureListener(state, name)
  const owners = listenerPids(ports[name])
  assertListenerIdentity(expected, {
    pids: owners, controller: identity(expected.pid),
    listener: owners.length === 1 ? identity(owners[0]) : null,
  }, state.instanceId)
  if (name === 'web') {
    const masterPid = Number(fs.readFileSync(path.join(runtime, 'nginx.pid'), 'utf8').trim())
    if (masterPid !== expected.pid) throw new Error('Nginx PID file belongs to another controller.')
  }
  return true
}

async function requireTestEnvironment(state, inspectPort = ensureOwnedPort,
    inspectDirectory = () => sql(state, 'SELECT @@datadir;')) {
  for (const name of ['mysql', 'redis', 'm1', 'm3', 'web']) {
    if (!await inspectPort(state, name)) throw new Error(`The isolated ${name} listener is not running.`)
  }
  const directory = inspectDirectory()
  if (path.resolve(directory).toLowerCase() !== path.join(runtime, 'mysql-data').toLowerCase()) {
    throw new Error('The test database uses another data directory.')
  }
}

async function launch(state, name, executable, args, environment = {}) {
  if (await listening(ports[name])) throw new Error(`Port ${ports[name]} is occupied. No existing process was changed.`)
  const output = fs.openSync(path.join(runtime, `${name}.out.log`), 'a')
  const error = fs.openSync(path.join(runtime, `${name}.err.log`), 'a')
  const child = spawn(executable, args, {
    cwd: root, env: isolatedEnvironment(environment), detached: true,
    windowsHide: true, stdio: ['ignore', output, error],
  })
  await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject) })
  child.unref()
  fs.closeSync(output)
  fs.closeSync(error)
  state.processes[name] = { pid: child.pid, ...identity(child.pid) }
  save(state)
  await waitFor(`${name} listener`, () => listening(ports[name]))
  await captureListener(state, name)
}

function stopOwned(state, name) {
  const expected = state.processes[name]
  if (!expected) return
  try {
    process.kill(expected.pid, 0)
    const current = identity(expected.pid)
    if (!current) {
      delete state.processes[name]
      save(state)
      return
    }
    if (current.executable !== expected.executable || current.started !== expected.started) {
      throw new Error(`Process identity changed for ${name}. Refusing to stop PID ${expected.pid}.`)
    }
    process.kill(expected.pid)
  } catch (error) {
    if (!String(error.message).includes('Cannot find a process') && error.code !== 'ENOENT' && error.code !== 'ESRCH') throw error
  }
  delete state.processes[name]
  save(state)
}

async function storage() {
  fs.mkdirSync(runtime, { recursive: true })
  let state
  if (fs.existsSync(statePath)) state = readState()
  else {
    const data = path.join(runtime, 'mysql-data')
    if (fs.existsSync(data)) throw new Error('MySQL data exists without its manifest. Inspect it before retrying.')
    state = {
      runtime, ports, databases: { m1: 'fudan_reservation_integration', m3: 'fudan_workflow_integration' },
      rootPassword: secret(), m1Password: secret(), m3Password: secret(), redisPassword: secret(),
      serviceToken: secret(), processes: {}, initialized: false,
    }
    save(state)
  }
  for (const name of ['mysql', 'redis']) await ensureOwnedPort(state, name)
  if (!state.initialized) {
    run(binaries.mysqld, ['--no-defaults', '--initialize-insecure', `--datadir=${path.join(runtime, 'mysql-data')}`])
    state.initialized = true
    save(state)
  }
  if (!await listening(ports.mysql)) {
    await launch(state, 'mysql', binaries.mysqld, [
      '--no-defaults', `--datadir=${path.join(runtime, 'mysql-data')}`, '--bind-address=127.0.0.1',
      `--port=${ports.mysql}`, '--mysqlx=OFF', '--skip-log-bin',
      `--pid-file=${path.join(runtime, 'mysql.pid')}`, `--log-error=${path.join(runtime, 'mysql.log')}`,
      '--innodb-buffer-pool-size=64M',
    ])
  }
  await waitFor('Isolated MySQL', () => listening(ports.mysql))
  await ensureOwnedPort(state, 'mysql')
  const dataDirectory = sql(state, 'SELECT @@datadir;', null, { password: state.secured ? state.rootPassword : '' })
  if (path.resolve(dataDirectory).toLowerCase() !== path.join(runtime, 'mysql-data').toLowerCase()) {
    throw new Error('MySQL is using another data directory. No provisioning was performed.')
  }
  if (!state.secured) {
    sql(state, `ALTER USER 'root'@'localhost' IDENTIFIED BY '${state.rootPassword}';`, null, { password: '' })
    state.secured = true
    save(state)
  }
  sql(state, `
    CREATE DATABASE IF NOT EXISTS ${state.databases.m1} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
    CREATE DATABASE IF NOT EXISTS ${state.databases.m3} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
    CREATE USER IF NOT EXISTS 'm1_integration'@'127.0.0.1' IDENTIFIED BY '${state.m1Password}';
    CREATE USER IF NOT EXISTS 'm3_integration'@'127.0.0.1' IDENTIFIED BY '${state.m3Password}';
    GRANT ALL PRIVILEGES ON ${state.databases.m1}.* TO 'm1_integration'@'127.0.0.1';
    GRANT ALL PRIVILEGES ON ${state.databases.m3}.* TO 'm3_integration'@'127.0.0.1';
  `)
  sql(state, 'SELECT 1;', state.databases.m1, { user: 'm1_integration', password: state.m1Password })
  sql(state, 'SELECT 1;', state.databases.m3, { user: 'm3_integration', password: state.m3Password })
  if (!await listening(ports.redis)) {
    const config = path.join(runtime, 'redis.conf')
    fs.writeFileSync(config, `bind 127.0.0.1\nport ${ports.redis}\nrequirepass ${state.redisPassword}\ndir "${runtime.replaceAll('\\', '/')}"\ndbfilename redis-test.rdb\nappendonly no\nsave ""\n`)
    await launch(state, 'redis', binaries.redis, [config])
  }
  await waitFor('Isolated Redis', () => listening(ports.redis))
  await ensureOwnedPort(state, 'redis')
  console.log(`Isolated storage ready. MySQL 127.0.0.1:${ports.mysql}, Redis 127.0.0.1:${ports.redis}.`)
  console.log(`Local credentials are stored in the ignored manifest ${statePath}.`)
}

async function up() {
  await storage()
  const state = readState()
  const tableCount = Number(sql(state, `SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${state.databases.m1}';`))
  if (tableCount === 0) {
    for (const filename of ['schema.sql', 'base-data.sql', 'sample-data.sql', 'resource-sample-data.sql']) {
      sql(state, fs.readFileSync(path.join(root, 'scripts', 'sql', filename), 'utf8'), state.databases.m1)
    }
  }
  if (sql(state, `SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${state.databases.m1}' AND table_name='room_maintenance_source';`) !== '1') {
    throw new Error('The existing isolated M1 database needs the documented room-maintenance migration before startup.')
  }
  // Explicitly selected isolated database only; all migrations retain existing records and grants.
  for (const filename of ['20261123-management-access.sql', '20261123-reservation-policy.sql', '20261123-booking-email-delivery.sql']) {
    sql(state, fs.readFileSync(path.join(root, 'scripts/sql/migrations', filename), 'utf8'), state.databases.m1)
  }
  // Validate the old schema (including partial migrations) before changing the owned M1 database.
  run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File',
    path.join(root, 'scripts', 'migrate-classroom-booking.ps1'), '-DatabaseName', state.databases.m1,
    '-MysqlExe', binaries.mysql, '-Apply'], {
    env: isolatedEnvironment({ DB_HOST: '127.0.0.1', DB_PORT: String(ports.mysql),
      DB_USERNAME: 'root', DB_PASSWORD: state.rootPassword }),
  })
  await startInbox(state)
  const m1Jar = path.join(runtime, 'build/server/target/reservation-server-0.1.0-SNAPSHOT.jar')
  const m3Jar = path.join(runtime, 'build/workflow/target/reservation-workflow-0.1.0-SNAPSHOT.jar')
  for (const jar of [m1Jar, m3Jar]) if (!fs.existsSync(jar)) throw new Error(`Build ${jar} first.`)
  if (!await ensureOwnedPort(state, 'm1')) {
    const snapshot = path.join(runtime, 'm1.jar')
    fs.copyFileSync(m1Jar, snapshot)
    state.m1JarSha256 = crypto.createHash('sha256').update(fs.readFileSync(snapshot)).digest('hex')
    save(state)
    await launch(state, 'm1', binaries.java, reservationArguments(), reservationEnvironment(state))
  }
  await waitFor('M1 HTTP', async () => (await fetch(`http://127.0.0.1:${ports.m1}/actuator/health`)).ok)
  if (!await ensureOwnedPort(state, 'm3')) {
    const snapshot = path.join(runtime, 'm3.jar')
    fs.copyFileSync(m3Jar, snapshot)
    state.m3JarSha256 = crypto.createHash('sha256').update(fs.readFileSync(snapshot)).digest('hex')
    save(state)
    await launch(state, 'm3', binaries.java, [
    '-Dfile.encoding=UTF-8', '-jar', snapshot, '--server.address=127.0.0.1', `--server.port=${ports.m3}`,
    `--logging.file.name=${path.join(runtime, 'm3.log')}`,
  ], workflowEnvironment(state, `http://127.0.0.1:${ports.m1}`))
  }
  await waitFor('M3 HTTP', async () => (await fetch(`http://127.0.0.1:${ports.m3}/actuator/health`)).ok)
  const nginxConfig = 'deploy/local-integration/nginx.conf'
  for (const directory of ['client_temp', 'proxy_temp', 'fastcgi_temp', 'uwsgi_temp', 'scgi_temp']) {
    fs.mkdirSync(path.join(runtime, directory), { recursive: true })
  }
  run(binaries.nginx, ['-t', '-p', `${root.replaceAll('\\', '/')}/`, '-c', nginxConfig,
    '-e', '.run/maintenance-network/nginx-error.log'])
  if (!await ensureOwnedPort(state, 'web')) {
    fs.cpSync(path.join(runtime, 'frontend-build'), path.join(runtime, 'web'), { recursive: true })
    state.frontendEntrySha256 = crypto.createHash('sha256').update(fs.readFileSync(path.join(runtime, 'web', 'index.html'))).digest('hex')
    save(state)
    await launch(state, 'web', binaries.nginx, ['-p', `${root.replaceAll('\\', '/')}/`, '-c', nginxConfig,
      '-e', '.run/maintenance-network/nginx-error.log'])
  }
  console.log(`Test UI http://127.0.0.1:${ports.web}/login. M1 :${ports.m1}, M3 :${ports.m3}.`)
  console.log(`Loopback-only SMTP inbox http://127.0.0.1:${ports.mailWeb}/ (synthetic example.invalid recipients only).`)
}

async function startInbox(state) {
  const smtpRunning = await ensureOwnedPort(state, 'inbox')
  const webRunning = await ensureOwnedPort(state, 'mailWeb')
  if (smtpRunning !== webRunning) throw new Error('The isolated mailbox listeners are incomplete. Inspect its logs before retrying.')
  if (smtpRunning) return
  const directory = path.join(runtime, 'mailbox')
  fs.mkdirSync(directory, { recursive: true })
  await launch(state, 'inbox', process.execPath, [path.join(root, 'scripts/local-smtp-inbox.cjs'), directory])
  state.processes.mailWeb = { ...state.processes.inbox }
  save(state)
  await waitFor('Mailbox HTTP', () => listening(ports.mailWeb))
  await captureListener(state, 'mailWeb')
}

async function restartInbox(state) {
  for (const name of ['inbox', 'mailWeb']) {
    if (!await ensureOwnedPort(state, name)) throw new Error('Both recorded mailbox listeners are required for restart.')
  }
  stopOwned(state, 'inbox')
  delete state.processes.mailWeb
  save(state)
  await waitFor('Mailbox SMTP shutdown', async () => !await listening(ports.inbox))
  await waitFor('Mailbox HTTP shutdown', async () => !await listening(ports.mailWeb))
  await startInbox(state)
}

async function refreshFrontend() {
  const state=readState()
  if (!await ensureOwnedPort(state,'web')) throw new Error('The recorded isolated Nginx listener must be running.')
  const source=path.join(runtime,'frontend-build'), destination=path.join(runtime,'web')
  const entry=fs.readFileSync(path.join(source,'index.html'))
  // Keep old fingerprinted assets for open browser tabs; publish the entry only after new assets exist.
  for (const name of fs.readdirSync(source)) {
    if (name !== 'index.html') fs.cpSync(path.join(source,name),path.join(destination,name),{recursive:true})
  }
  const temporary=path.join(destination,`.index-${crypto.randomUUID()}.html`)
  fs.writeFileSync(temporary,entry)
  fs.renameSync(temporary,path.join(destination,'index.html'))
  state.frontendEntrySha256=crypto.createHash('sha256').update(entry).digest('hex')
  save(state)
  console.log('Refreshed the isolated frontend snapshot; application and storage processes remain running.')
}

async function down() {
  const state = readState()
  for (const name of ['web', 'm3', 'm1', 'inbox', 'mailWeb', 'redis', 'mysql']) await ensureOwnedPort(state, name)
  if (await ensureOwnedPort(state, 'web')) run(binaries.nginx, ['-p', `${root.replaceAll('\\', '/')}/`,
    '-c', 'deploy/local-integration/nginx.conf', '-e', '.run/maintenance-network/nginx-error.log', '-s', 'quit'])
  delete state.processes.web
  save(state)
  for (const name of ['m3', 'm1', 'inbox', 'redis']) stopOwned(state, name)
  delete state.processes.mailWeb
  save(state)
  if (await listening(ports.mysql)) {
    sql(state, 'SHUTDOWN;')
    await waitFor('MySQL shutdown', async () => !await listening(ports.mysql))
  }
  stopOwned(state, 'mysql')
  console.log('Stopped processes recorded by this isolated environment. Its data remains available for the next run.')
}

async function refresh() {
  const state = readState()
  await requireTestEnvironment(state)
  for (const name of ['inbox', 'mailWeb']) await ensureOwnedPort(state, name)
  run(binaries.nginx, ['-p', `${root.replaceAll('\\', '/')}/`, '-c', 'deploy/local-integration/nginx.conf',
    '-e', '.run/maintenance-network/nginx-error.log', '-s', 'quit'])
  await waitFor('Web shutdown', async () => !await listening(ports.web))
  delete state.processes.web
  save(state)
  for (const name of ['m3', 'm1']) {
    stopOwned(state, name)
    await waitFor(`${name} shutdown`, async () => !await listening(ports[name]))
  }
  await up()
}

async function refreshWorkflow() {
  const state = readState()
  await requireTestEnvironment(state)
  const candidate = path.join(runtime, 'build/workflow/target/reservation-workflow-0.1.0-SNAPSHOT.jar')
  // Stage the complete artifact before stopping the known listener. On Windows the running Jar may be locked.
  const staged = path.join(runtime, `m3-${crypto.randomUUID()}.jar`)
  fs.copyFileSync(candidate, staged)
  try { await restartWorkflow(state, undefined, staged) }
  finally { if (fs.existsSync(staged)) fs.unlinkSync(staged) }
}

async function restartWorkflow(state, baseUrl = `http://127.0.0.1:${ports.m1}`, stagedArtifact) {
  await ensureOwnedPort(state, 'm3')
  stopOwned(state, 'm3')
  await waitFor('M3 shutdown', async () => !await listening(ports.m3))
  if (stagedArtifact) {
    const snapshot = path.join(runtime, 'm3.jar')
    fs.renameSync(stagedArtifact, snapshot)
    state.m3JarSha256 = crypto.createHash('sha256').update(fs.readFileSync(snapshot)).digest('hex')
    save(state)
  }
  await launch(state, 'm3', binaries.java, ['-Dfile.encoding=UTF-8', '-jar', path.join(runtime, 'm3.jar'),
    '--server.address=127.0.0.1', `--server.port=${ports.m3}`, `--logging.file.name=${path.join(runtime, 'm3.log')}`], workflowEnvironment(state, baseUrl))
  await waitFor('M3 HTTP', async () => (await fetch(`http://127.0.0.1:${ports.m3}/actuator/health`)).ok)
}

async function restartReservation(state) {
  await requireTestEnvironment(state)
  for (const name of ['inbox', 'mailWeb']) if (!await ensureOwnedPort(state, name)) throw new Error('Mailbox is not ready.')
  stopOwned(state, 'm1')
  await waitFor('M1 shutdown', async () => !await listening(ports.m1))
  await launch(state, 'm1', binaries.java, reservationArguments(), reservationEnvironment(state))
  await waitFor('M1 HTTP', async () => (await fetch(`http://127.0.0.1:${ports.m1}/actuator/health`)).ok)
}

module.exports = { root, runtime, statePath, ports, binaries, readState, run, sql,
  publishedListenerPid, assertListenerIdentity, ensureOwnedPort, requireTestEnvironment, restartWorkflow,
  isolatedEnvironment, assistantEnvironment, workflowEnvironment, reservationEnvironment, reservationArguments,
  startInbox, restartInbox, restartReservation }

if (require.main === module) {
  const actions = { storage, up, down, refresh, 'frontend-refresh': refreshFrontend, 'workflow-refresh': refreshWorkflow,
    inbox: () => startInbox(readState()), 'inbox-refresh': () => restartInbox(readState()) }
  const action = actions[process.argv[2]]
  if (!action) { console.error('Usage: node scripts/maintenance-test-env.cjs ' + Object.keys(actions).join('|')); process.exitCode = 1 }
  else action().catch(error => { console.error(error.message); process.exitCode = 1 })
}
