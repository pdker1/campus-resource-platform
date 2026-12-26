const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const net = require('node:net')
const { spawn, spawnSync } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')
const { isolatedEnvironment, assertListenerIdentity } = require('../maintenance-test-env.cjs')
const project = path.resolve(__dirname, '../..')
const root = path.join(project, '.run/engineering-delivery')
const environments = {
  test: { mysql: 24306, redis: 27379, m1: 28180, web: 28181, workflow: 28182 },
  'production-rehearsal': { mysql: 25306, redis: 28379, m1: 28280, web: 28281, workflow: 28282 },
  production: { mysql: 26306, redis: 29379, m1: 28380, web: 28381, workflow: 28382 },
}
const binaries = {
  mysql: process.env.DELIVERY_MYSQL_EXE || 'C:/Program Files/MySQL/MySQL Server 8.0/bin/mysql.exe',
  mysqld: process.env.DELIVERY_MYSQLD_EXE || 'C:/Program Files/MySQL/MySQL Server 8.0/bin/mysqld.exe',
  redis: process.env.DELIVERY_REDIS_EXE || 'D:/Program Files/Redis-x64-5.0.14.1/redis-server.exe',
  java: process.env.DELIVERY_JAVA_EXE || 'C:/Program Files/Java/jdk-1.8/bin/java.exe',
  nginx: process.env.DELIVERY_NGINX_EXE || path.join(project, '.tools/nginx-1.31.8/nginx.exe'),
}
const normalized = value => path.resolve(value).replaceAll('\\', '/').toLowerCase()
function confined(base, value) {
  const resolved = path.resolve(value)
  if (resolved !== path.resolve(base) && !resolved.startsWith(path.resolve(base) + path.sep)) throw Error('Path is outside the dedicated delivery directory')
  return resolved
}
function directory(name) { if (!environments[name]) throw Error('Unknown delivery environment'); return path.join(root, 'environments', name) }
function databaseBindings(name) {
  directory(name); const suffix = name === 'production-rehearsal' ? 'rehearsal' : name
  return { m1: 'delivery_m1_' + suffix, workflow: 'fudan_workflow_delivery_' + suffix }
}
function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = file + '.' + crypto.randomUUID() + '.tmp'
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2), { mode: 0o600 }); fs.renameSync(temporary, file)
}
function save(state) { write(path.join(state.directory, 'state.json'), state) }
function load(name) {
  const dir = directory(name), file = path.join(dir, 'state.json')
  if (!fs.existsSync(file)) return null
  if (normalized(fs.realpathSync(dir)) !== normalized(dir)) throw Error('Delivery environment directory must not be indirect')
  const state = JSON.parse(fs.readFileSync(file, 'utf8'))
  const suffix = name === 'production-rehearsal' ? 'rehearsal' : name
  if (state.environment !== name || normalized(state.directory) !== normalized(dir)
    || JSON.stringify(state.ports) !== JSON.stringify(environments[name]) || !/^[a-f0-9]{48}$/.test(state.instanceId)
    || state.databases?.m1 !== databaseBindings(name).m1
    || ![databaseBindings(name).workflow, 'delivery_workflow_' + suffix].includes(state.databases?.workflow)
    || state.accounts?.m1 !== 'm1_' + suffix || state.accounts?.workflow !== 'wf_' + suffix) throw Error('Delivery state ownership does not match this environment')
  return state
}
function secrets(state) {
  const value = JSON.parse(fs.readFileSync(path.join(root, 'secrets/environments', state.environment + '.json'), 'utf8'))
  if (value.instanceId !== state.instanceId) throw Error('Environment credentials belong to another instance')
  return value
}
function execute(exe, args, options = {}) {
  const result = spawnSync(exe, args, { cwd: project, env: isolatedEnvironment(), windowsHide: true, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, ...options })
  if (result.error || result.status !== 0) throw Error(`${path.basename(exe)} failed (exit ${result.status ?? 'unavailable'}).`)
  return result.stdout.trim()
}
function observe(port, controllerPid) {
  const script = `$owners=@(Get-NetTCPConnection -LocalPort ${Number(port)} -State Listen -ErrorAction SilentlyContinue|Select-Object -ExpandProperty OwningProcess -Unique);$seen=@{};$todo=@($owners)+@(${Number(controllerPid || 0)});foreach($first in $todo){$id=$first;for($depth=0;$depth -lt 8 -and $id -gt 0;$depth++){if($seen.ContainsKey([string]$id)){break};$p=Get-CimInstance Win32_Process -Filter ('ProcessId='+$id) -ErrorAction Stop;if($null -eq $p){break};$seen[[string]$id]=[pscustomobject]@{pid=[int]$p.ProcessId;parentPid=[int]$p.ParentProcessId;executable=[string]$p.ExecutablePath;started=$p.CreationDate.ToUniversalTime().Ticks.ToString();commandLine=[string]$p.CommandLine};$id=[int]$p.ParentProcessId}};[pscustomobject]@{pids=@($owners);processes=@($seen.Values)}|ConvertTo-Json -Compress -Depth 5`
  return JSON.parse(execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]))
}
function checkObserved(state, name, observed, capture = false) {
  const expected = state.processes[name]
  if (!observed.pids.length) return false
  if (!expected || observed.pids.length !== 1) throw Error(`Unrecorded or ambiguous owner on delivery ${name} port`)
  const controller = observed.processes.find(p => p.pid === expected.pid)
  const listener = observed.processes.find(p => p.pid === observed.pids[0])
  const same = (a, b) => a && b && normalized(a.executable) === normalized(b.executable) && a.started === b.started
  if (!same(expected, controller) || !controller.commandLine.replaceAll('\\', '/').toLowerCase().includes(normalized(state.directory))) throw Error(`Changed ${name} controller identity or runtime path`)
  let ancestor = listener
  for (let i = 0; i < 8 && ancestor && ancestor.pid !== controller.pid; i++) ancestor = observed.processes.find(p => p.pid === ancestor.parentPid)
  if (!ancestor || !listener || normalized(listener.executable) !== normalized(controller.executable)) throw Error(`Unrelated ${name} listener tree`)
  if (capture) {
    expected.instanceId = state.instanceId
    expected.listener = { pid: listener.pid, executable: listener.executable, started: listener.started }
    save(state)
  }
  // Reuse the existing precise instance/PID/start-time guard, after command/tree verification.
  assertListenerIdentity(expected, { pids: observed.pids, controller: { ...controller, executable: expected.executable },
    listener: { ...listener, executable: expected.listener.executable } }, state.instanceId)
  return true
}
function inspect(state, name) { return checkObserved(state, name, observe(state.ports[name], state.processes[name]?.pid), Boolean(state.processes[name] && !state.processes[name].listener)) }
async function wait(description, check, attempts = 90) {
  for (let i = 0; i < attempts; i++) { if (await check()) return; await delay(1000) }
  throw Error(`${description} did not become ready; inspect the dedicated environment logs`)
}
async function listening(port) {
  return new Promise((resolve, reject) => {
    const s = net.createConnection({ host: '127.0.0.1', port }); s.setTimeout(500)
    s.once('connect', () => { s.destroy(); resolve(true) }); s.once('timeout', () => { s.destroy(); resolve(false) })
    s.once('error', e => ['EACCES', 'EPERM'].includes(e.code) ? reject(e) : resolve(false))
  })
}
async function launch(state, name, executable, args, environment = {}) {
  if (await listening(state.ports[name])) throw Error(`Delivery ${name} port is occupied; no process was stopped`)
  const out = fs.openSync(path.join(state.directory, name + '.out.log'), 'a'), err = fs.openSync(path.join(state.directory, name + '.err.log'), 'a')
  const child = spawn(executable, args, { cwd: state.directory, env: isolatedEnvironment(environment), windowsHide: true, detached: true, stdio: ['ignore', out, err] })
  await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject) }); child.unref(); fs.closeSync(out); fs.closeSync(err)
  const observation = observe(state.ports[name], child.pid), identity = observation.processes.find(p => p.pid === child.pid)
  if (!identity) throw Error(`Cannot record delivery ${name} process identity`)
  state.processes[name] = identity; save(state)
  if (name === 'web') { state.processes[name].configSha256 = crypto.createHash('sha256').update(fs.readFileSync(path.join(state.directory, 'nginx.conf'))).digest('hex'); save(state) }
  await wait(name + ' listener', () => listening(state.ports[name]))
  checkObserved(state, name, observe(state.ports[name], child.pid), true)
}
function sql(state, statement, database, app) {
  const s = secrets(state), user = app ? state.accounts[app] : 'root', password = app ? s[app + 'Password'] : s.rootPassword
  return execute(binaries.mysql, ['--no-defaults', '--protocol=TCP', '--host=127.0.0.1', `--port=${state.ports.mysql}`,
    '--connect-timeout=10', `--user=${user}`, '--default-character-set=utf8mb4', '--batch', '--raw', '--skip-column-names', ...(database ? [`--database=${database}`] : [])],
  { input: statement, env: isolatedEnvironment({ MYSQL_PWD: password }) })
}
function verifyDataDirectory(state, password) {
  if (!inspect(state, 'mysql')) throw Error('Owned MySQL is required')
  const actual = password === undefined ? sql(state, 'SELECT @@datadir;') : execute(binaries.mysql,
    ['--no-defaults', '--protocol=TCP', '--host=127.0.0.1', `--port=${state.ports.mysql}`, '--user=root', '--batch', '--raw', '--skip-column-names', '--execute=SELECT @@datadir;'],
    { env: isolatedEnvironment({ MYSQL_PWD: password }) })
  if (normalized(actual) !== normalized(path.join(state.directory, 'mysql-data'))) throw Error('MySQL data directory does not match the recorded delivery instance')
}
async function prepare(name) {
  let state = load(name)
  if (state && state.databases.workflow !== databaseBindings(name).workflow) throw Error('The initial workflow name requires the explicit empty-business correction check before retry')
  if (!state) {
    const dir = directory(name)
    if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw Error('Refusing an existing delivery directory without ownership state')
    for (const port of Object.values(environments[name])) if (await listening(port)) throw Error('A dedicated delivery port is already occupied')
    fs.mkdirSync(dir, { recursive: true })
    const suffix = name === 'production-rehearsal' ? 'rehearsal' : name
    state = { schemaVersion: 1, environment: name, directory: dir, ports: environments[name], instanceId: crypto.randomBytes(24).toString('hex'),
      databases: databaseBindings(name),
      accounts: { m1: 'm1_' + suffix, workflow: 'wf_' + suffix }, processes: {}, history: [], mysqlInitialized: false, secured: false }
    const secret = () => crypto.randomBytes(24).toString('hex')
    write(path.join(root, 'secrets/environments', name + '.json'), { instanceId: state.instanceId, rootPassword: secret(),
      m1Password: secret(), workflowPassword: secret(), redisPassword: secret(), serviceToken: secret(),
      bootstrapLogin: 'delivery_' + suffix, bootstrapPassword: 'Dlv3-' + secret() })
    save(state)
  }
  const s = secrets(state)
  for (const name of ['mysql', 'redis']) inspect(state, name)
  if (!state.mysqlInitialized) {
    if (fs.existsSync(path.join(state.directory, 'mysql-data'))) throw Error('Unrecorded MySQL data directory; refusing initialization')
    execute(binaries.mysqld, ['--no-defaults', '--initialize-insecure', `--datadir=${path.join(state.directory, 'mysql-data')}`])
    state.mysqlInitialized = true; save(state)
  }
  const data = path.join(state.directory, 'mysql-data')
  if (fs.lstatSync(data).isSymbolicLink() || normalized(fs.realpathSync(data)) !== normalized(data)) throw Error('MySQL data directory must not be indirect')
  if (!inspect(state, 'mysql')) await launch(state, 'mysql', binaries.mysqld, ['--no-defaults',
    `--datadir=${path.join(state.directory, 'mysql-data')}`, '--bind-address=127.0.0.1', `--port=${state.ports.mysql}`,
    '--mysqlx=OFF', '--skip-log-bin', '--performance-schema=OFF', '--innodb-buffer-pool-size=64M', '--max-connections=30',
    '--table-open-cache=128', '--tmp-table-size=16M', '--max-heap-table-size=16M',
    `--pid-file=${path.join(state.directory, 'mysql.pid')}`, `--log-error=${path.join(state.directory, 'mysql.log')}`])
  if (!state.secured) {
    verifyDataDirectory(state, '')
    execute(binaries.mysql, ['--no-defaults', '--protocol=TCP', '--host=127.0.0.1', `--port=${state.ports.mysql}`, '--user=root'],
      { input: `ALTER USER 'root'@'localhost' IDENTIFIED BY '${s.rootPassword}';` })
    state.secured = true; save(state)
  }
  verifyDataDirectory(state)
  for (const module of ['m1', 'workflow']) sql(state, `CREATE DATABASE IF NOT EXISTS ${state.databases[module]} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
    CREATE USER IF NOT EXISTS '${state.accounts[module]}'@'127.0.0.1' IDENTIFIED BY '${s[module + 'Password']}';
    GRANT ALL PRIVILEGES ON ${state.databases[module]}.* TO '${state.accounts[module]}'@'127.0.0.1';`)
  if (!inspect(state, 'redis')) {
    const config = path.join(state.directory, 'redis.conf')
    if (!fs.existsSync(config)) fs.writeFileSync(config, `bind 127.0.0.1\nport ${state.ports.redis}\nrequirepass ${s.redisPassword}\ndir "${state.directory.replaceAll('\\', '/')}"\nappendonly yes\nappendfilename delivery.aof\ndbfilename delivery.rdb\nmaxmemory 64mb\n`, { mode: 0o600 })
    await launch(state, 'redis', binaries.redis, [config])
  }
  return state
}
function stopProcess(state, name) {
  const expected = state.processes[name]
  if (!expected) return
  const observed = observe(state.ports[name], expected.pid), current = observed.processes.find(p => p.pid === expected.pid)
  if (observed.pids.length) checkObserved(state, name, observed)
  if (current) {
    if (normalized(current.executable) !== normalized(expected.executable) || current.started !== expected.started
      || !current.commandLine.replaceAll('\\', '/').toLowerCase().includes(normalized(state.directory))) throw Error('Refusing to stop a changed or unrelated controller')
    process.kill(expected.pid)
  }
  delete state.processes[name]; save(state)
}
async function stopApps(state) {
  for (const name of ['web', 'workflow', 'm1']) inspect(state, name)
  if (inspect(state, 'web')) {
    if (Number(fs.readFileSync(path.join(state.directory, 'nginx.pid'), 'utf8').trim()) !== state.processes.web.pid) throw Error('Nginx PID file has a different owner')
    const configHash = crypto.createHash('sha256').update(fs.readFileSync(path.join(state.directory, 'nginx.conf'))).digest('hex')
    if (configHash !== state.processes.web.configSha256) throw Error('Nginx signaling configuration changed; refusing a potentially redirected signal')
    const master = state.processes.web.pid
    execute(binaries.nginx, ['-p', state.directory.replaceAll('\\', '/') + '/', '-c', path.join(state.directory, 'nginx.conf'), '-s', 'quit'])
    await wait('Nginx shutdown', async () => !await listening(state.ports.web), 30)
    await wait('Nginx master shutdown', () => { try { process.kill(master, 0); return false } catch { return true } }, 30)
  } else stopProcess(state, 'web')
  delete state.processes.web; save(state)
  for (const name of ['workflow', 'm1']) { stopProcess(state, name); await wait(name + ' shutdown', async () => !await listening(state.ports[name]), 30) }
}
function databaseEnvironment(state, module, source) {
  const s = secrets(state)
  return isolatedEnvironment({ DB_HOST: '127.0.0.1', DB_PORT: String(state.ports.mysql), DB_USERNAME: state.accounts[module], DB_PASSWORD: s[module + 'Password'],
    DB_NAME: state.databases[module], MYSQL_EXE: binaries.mysql, DELIVERY_EXPECTED_DATADIR: path.join(state.directory, 'mysql-data'),
    DELIVERY_BOOTSTRAP_LOGIN: s.bootstrapLogin, DELIVERY_BOOTSTRAP_PASSWORD: s.bootstrapPassword, DELIVERY_BOOTSTRAP_EMAIL: s.bootstrapLogin + '@example.invalid', DELIVERY_SOURCE_ROOT: source })
}
function bookingEmailEnvironment(name, settings = {}) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw Error('Expected a booking email configuration object')
  if (settings.enabled === undefined || settings.enabled === false) return { BOOKING_EMAIL_ENABLED: 'false' }
  if (settings.enabled !== true) throw Error('Booking email enabled must be a boolean')
  const production = name === 'production'
  const host = settings.host ?? (production ? '' : '127.0.0.1')
  const port = settings.port ?? (production ? 587 : 12525)
  const tls = settings.startTlsRequired ?? production
  const from = settings.from ?? (production ? '' : 'reservation@example.invalid')
  if (typeof host !== 'string' || !host.trim() || !Number.isInteger(port) || port < 1 || port > 65535 ||
      typeof from !== 'string' || !/^[^\s@<>]+@[^\s@<>]+$/.test(from) || typeof tls !== 'boolean' ||
      (settings.username !== undefined && typeof settings.username !== 'string') ||
      (settings.password !== undefined && typeof settings.password !== 'string')) throw Error('Invalid booking email transport settings')
  if (!production && host !== '127.0.0.1') throw Error('Test and rehearsal must use a loopback SMTP inbox')
  if (production && !tls && !['127.0.0.1', '::1', 'localhost'].includes(host)) throw Error('External SMTP requires STARTTLS')
  return { BOOKING_EMAIL_ENABLED: 'true', BOOKING_EMAIL_HOST: host, BOOKING_EMAIL_PORT: String(port),
    BOOKING_EMAIL_FROM: from, BOOKING_EMAIL_USERNAME: settings.username ?? '', BOOKING_EMAIL_PASSWORD: settings.password ?? '',
    BOOKING_EMAIL_START_TLS_REQUIRED: String(tls) }
}
function readBookingEmailEnvironment(name, read = fs.readFileSync) {
  if (!Object.hasOwn(environments, name)) throw Error('Unknown delivery environment')
  const file = path.join(root, 'secrets/booking-email', name + '.json')
  let content
  try { content = read(file, 'utf8') }
  catch (error) {
    if (error.code === 'ENOENT') return bookingEmailEnvironment(name)
    throw Error('Cannot read the private booking email configuration')
  }
  let settings
  try { settings = JSON.parse(content.replace(/^\uFEFF/, '')) }
  catch { throw Error('Invalid JSON in the private booking email configuration') }
  return bookingEmailEnvironment(name, settings)
}
function assistantEnvironment(parent = process.env) {
  const names = ['DEEPSEEK_API_KEY', 'DEEPSEEK_BASE_URL', 'DEEPSEEK_MODEL', 'DEEPSEEK_CONNECT_TIMEOUT_MS', 'DEEPSEEK_READ_TIMEOUT_MS']
  const environment = {}
  for (const name of names) if (typeof parent[name] === 'string' && parent[name] !== '') environment[name] = parent[name]
  return environment
}
function workflowEnvironment(state, s) {
  return { WORKFLOW_DB_HOST: '127.0.0.1', WORKFLOW_DB_PORT: String(state.ports.mysql), WORKFLOW_DB_NAME: state.databases.workflow,
    WORKFLOW_DB_USERNAME: state.accounts.workflow, WORKFLOW_DB_PASSWORD: s.workflowPassword,
    M1_BASE_URL: `http://127.0.0.1:${state.ports.m1}`, M1_WORKFLOW_SERVICE_TOKEN: s.serviceToken,
    WORKFLOW_REPAIR_SCHEDULING_ENABLED: 'true', WORKFLOW_CLASSROOM_SCHEDULING_ENABLED: 'true', ...assistantEnvironment() }
}
async function startApps(state, release, version, emailEnvironment) {
  const s = secrets(state), port = state.ports, dir = state.directory
  fs.mkdirSync(path.join(dir, 'public'), { recursive: true }); write(path.join(dir, 'public/version.json'), version)
  const m1Environment = { ...databaseEnvironment(state, 'm1', release), REDIS_HOST: '127.0.0.1', REDIS_PORT: String(port.redis), REDIS_PASSWORD: s.redisPassword,
    M1_WORKFLOW_SERVICE_TOKEN: s.serviceToken, ...emailEnvironment, SPRING_REDIS_URL: '' }
  await launch(state, 'm1', binaries.java, ['-Xms32m', '-Xmx192m', '-XX:MaxMetaspaceSize=160m', '-Dfile.encoding=UTF-8', '-jar', path.join(release, 'm1/app.jar'),
    '--spring.profiles.active=local', '--server.address=127.0.0.1', `--server.port=${port.m1}`, '--reservation.scheduling-enabled=true',
    '--spring.datasource.hikari.maximum-pool-size=4', '--spring.datasource.hikari.minimum-idle=0', '--spring.datasource.hikari.connection-timeout=15000',
    `--reservation.redis-key-prefix=delivery:${state.instanceId}:`, `--logging.file.name=${path.join(dir, 'm1.log')}`], m1Environment)
  await wait('M1 health', async () => { try { return (await fetch(`http://127.0.0.1:${port.m1}/actuator/health`, { signal: AbortSignal.timeout(2500) })).ok } catch { return false } })
  await launch(state, 'workflow', binaries.java, ['-Xms32m', '-Xmx128m', '-XX:MaxMetaspaceSize=128m', '-Dfile.encoding=UTF-8', '-jar', path.join(release, 'workflow/app.jar'),
    '--server.address=127.0.0.1', `--server.port=${port.workflow}`, `--logging.file.name=${path.join(dir, 'workflow.log')}`], workflowEnvironment(state, s))
  await wait('Workflow health', async () => { try { return (await fetch(`http://127.0.0.1:${port.workflow}/actuator/health`, { signal: AbortSignal.timeout(2500) })).ok } catch { return false } })
  const slash = p => p.replaceAll('\\', '/')
  for (const name of ['client_temp', 'proxy_temp', 'fastcgi_temp', 'uwsgi_temp', 'scgi_temp']) fs.mkdirSync(path.join(dir, name), { recursive: true })
  fs.writeFileSync(path.join(dir, 'nginx.conf'), `worker_processes 1;\npid "${slash(path.join(dir, 'nginx.pid'))}";\nerror_log "${slash(path.join(dir, 'nginx-error.log'))}";\nevents { worker_connections 128; }\nhttp {\ninclude "${slash(path.join(project, 'deploy/nginx/mime.types'))}";\ndefault_type application/octet-stream;\naccess_log "${slash(path.join(dir, 'nginx-access.log'))}";\nclient_body_temp_path client_temp; proxy_temp_path proxy_temp; fastcgi_temp_path fastcgi_temp; uwsgi_temp_path uwsgi_temp; scgi_temp_path scgi_temp;\nserver { listen 127.0.0.1:${port.web}; server_name localhost; root "${slash(path.join(release, 'web'))}"; client_max_body_size 2m;\nadd_header X-Delivery-Commit "${version.sourceCommit}" always;\nproxy_set_header Authorization $http_authorization; proxy_set_header Idempotency-Key $http_idempotency_key;\nlocation = /__delivery/version { alias "${slash(path.join(dir, 'public/version.json'))}"; add_header Cache-Control no-store always; }\nlocation /api/v1/workflow/ { proxy_pass http://127.0.0.1:${port.workflow}; }\nlocation /api/v1/ { proxy_pass http://127.0.0.1:${port.m1}; }\nlocation = /actuator/health { proxy_pass http://127.0.0.1:${port.m1}; }\nlocation = /index.html { add_header Cache-Control no-cache always; }\nlocation / { try_files $uri $uri/ /index.html; } } }\n`)
  execute(binaries.nginx, ['-t', '-p', slash(dir) + '/', '-c', path.join(dir, 'nginx.conf')])
  await launch(state, 'web', binaries.nginx, ['-p', slash(dir) + '/', '-c', path.join(dir, 'nginx.conf')])
}
async function withLock(name, operation) {
  directory(name); const dir = path.join(root, 'locks'); fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, name + '.lock'), token = crypto.randomUUID()
  let descriptor
  try { descriptor = fs.openSync(file, 'wx') } catch { throw Error('Another deployment operation holds this environment lock; inspect it rather than overriding') }
  fs.writeFileSync(descriptor, JSON.stringify({ pid: process.pid, token, environment: name, createdAt: new Date().toISOString() })); fs.closeSync(descriptor)
  try { return await operation() } finally { if (JSON.parse(fs.readFileSync(file, 'utf8')).token === token) fs.unlinkSync(file) }
}
module.exports = { project, root, environments, binaries, directory, databaseBindings, confined, normalized, write, save, load, secrets, execute,
  observe, checkObserved, inspect, prepare, sql, verifyDataDirectory, stopApps, startApps, databaseEnvironment, wait,
  bookingEmailEnvironment, readBookingEmailEnvironment, assistantEnvironment, workflowEnvironment, withLock, isolatedEnvironment }
