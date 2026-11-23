// CI-only native storage. No existing service is adopted, stopped, reset or shared with deployment environments.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const net = require('node:net')
const { spawn } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')
const runtime = require('../delivery/runtime.cjs')
const model = require('../delivery/database-model.cjs')
const ports = Object.freeze({ mysql: 23306, redis: 26379 })
const directory = path.join(runtime.root, 'ci-storage')
const stateFile = path.join(directory, 'state.json')
const secretFile = path.join(runtime.root, 'secrets/ci-storage.json')
const account = 'delivery_ci'
const normalize = runtime.normalized
const hash = value => crypto.createHash('sha256').update(value).digest('hex')
function direct(file) {
  if (fs.lstatSync(file).isSymbolicLink() || normalize(fs.realpathSync(file)) !== normalize(file)) throw Error('CI storage path must not be indirect')
}
function assertState(state) {
  if (state.environment !== 'ci-storage' || normalize(state.directory) !== normalize(directory)
    || JSON.stringify(state.ports) !== JSON.stringify(ports) || !/^[a-f0-9]{48}$/.test(state.instanceId)
    || state.account !== account) throw Error('CI storage state does not own these exact paths, ports and account')
}
function save(state) { runtime.write(stateFile, state) }
function secure(file) {
  if (process.platform !== 'win32') { fs.chmodSync(file, 0o600); return }
  // Update only the existing DACL. Replacing a whole descriptor can request unrelated owner/audit privileges on a host runner.
  const script = "$sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User;$sections=[System.Security.AccessControl.AccessControlSections]::Access;$acl=[System.IO.File]::GetAccessControl($env:CI_STORAGE_SECRET_PATH,$sections);$acl.SetAccessRuleProtection($true,$false);foreach($rule in @($acl.GetAccessRules($true,$false,[System.Security.Principal.SecurityIdentifier]))){$acl.RemoveAccessRuleSpecific($rule)};$acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($sid,'FullControl','Allow')));[System.IO.File]::SetAccessControl($env:CI_STORAGE_SECRET_PATH,$acl);$check=[System.IO.File]::GetAccessControl($env:CI_STORAGE_SECRET_PATH,$sections);$rules=@($check.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier]));if(-not $check.AreAccessRulesProtected -or $rules.Count -ne 1 -or $rules[0].IdentityReference.Value -ne $sid.Value -or $rules[0].AccessControlType -ne 'Allow' -or (($rules[0].FileSystemRights -band [System.Security.AccessControl.FileSystemRights]::FullControl) -ne [System.Security.AccessControl.FileSystemRights]::FullControl)){throw 'CI private DACL verification failed'}"
  try { runtime.execute('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: runtime.isolatedEnvironment({ CI_STORAGE_SECRET_PATH: file }) }) }
  catch { throw Error('CI secret DACL protection failed; ownership probing and database access have not been authorized') }
}
function writeSecret(secret) {
  const temporary = secretFile + '.' + crypto.randomUUID() + '.tmp'
  fs.writeFileSync(temporary, '', { flag: 'wx', mode: 0o600 }); secure(temporary)
  fs.writeFileSync(temporary, JSON.stringify(secret, null, 2), { mode: 0o600 }); fs.renameSync(temporary, secretFile)
}
function listening(port) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port }); socket.setTimeout(1000)
    socket.once('connect', () => { socket.destroy(); resolve(true) })
    socket.once('timeout', () => { socket.destroy(); reject(Error('CI port probe timed out')) })
    socket.once('error', error => ['EACCES', 'EPERM'].includes(error.code) ? reject(error) : resolve(false))
  })
}
function owned(state, name) {
  const observed = runtime.observe(ports[name], state.processes[name]?.pid)
  if (observed.pids.length) return runtime.checkObserved(state, name, observed, Boolean(state.processes[name] && !state.processes[name].listener))
  const expected = state.processes[name]
  if (expected && observed.processes.some(process => process.pid === expected.pid)) throw Error('Recorded CI process still exists without its expected listener; no second instance will be started')
  return false
}
async function launch(state, name, executable, args) {
  if (await listening(ports[name])) throw Error('CI port became occupied; no service was stopped')
  const output = fs.openSync(path.join(directory, name + '.out.log'), 'a'), errors = fs.openSync(path.join(directory, name + '.err.log'), 'a')
  const child = spawn(executable, args, { cwd: directory, env: runtime.isolatedEnvironment(), windowsHide: true, detached: true, stdio: ['ignore', output, errors] })
  await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject) }); child.unref(); fs.closeSync(output); fs.closeSync(errors)
  const observed = runtime.observe(ports[name], child.pid), identity = observed.processes.find(process => process.pid === child.pid)
  if (!identity) throw Error('Cannot record the new CI storage process identity')
  state.processes[name] = identity; save(state)
  for (let attempt = 0; attempt < 90; attempt++) {
    if (await listening(ports[name])) { runtime.checkObserved(state, name, runtime.observe(ports[name], child.pid), true); return }
    await delay(500)
  }
  throw Error('New CI storage listener did not start; inspect its owned logs')
}
function parseReply(buffer, offset = 0) {
  const end = buffer.indexOf('\r\n', offset); if (end < 0) return null
  const kind = String.fromCharCode(buffer[offset]), text = buffer.subarray(offset + 1, end).toString('utf8'), next = end + 2
  if (kind === '-') throw Error('CI Redis refused the private ownership handshake')
  if (kind === '+' || kind === ':') return { value: text, next }
  if (!/^-?\d+$/.test(text)) throw Error('Malformed CI Redis reply')
  const length = Number(text)
  if (kind === '$') { if (length === -1) return { value: null, next }; if (length < 0 || buffer.length < next + length + 2) return null; return { value: buffer.subarray(next, next + length).toString('utf8'), next: next + length + 2 } }
  if (kind === '*') { if (length < 0 || length > 100) throw Error('Malformed CI Redis array'); const values = []; let at = next; for (let i = 0; i < length; i++) { const reply = parseReply(buffer, at); if (!reply) return null; values.push(reply.value); at = reply.next } return { value: values, next: at } }
  throw Error('Unsupported CI Redis reply')
}
async function verifyRedis(secret) {
  const commands = [['AUTH', secret.redisPassword], ['CONFIG', 'GET', 'dir'], ['CONFIG', 'GET', 'port'], ['CONFIG', 'GET', 'bind'], ['PING']]
  const encode = parts => '*' + parts.length + '\r\n' + parts.map(value => '$' + Buffer.byteLength(value) + '\r\n' + value + '\r\n').join('')
  const replies = await new Promise((resolve, reject) => {
    const socket = net.connect({ host: '127.0.0.1', port: ports.redis }); let buffer = Buffer.alloc(0), offset = 0; const result = []
    const timer = setTimeout(() => { socket.destroy(); reject(Error('CI Redis ownership handshake timed out')) }, 5000)
    const fail = error => { clearTimeout(timer); socket.destroy(); reject(error) }
    socket.once('error', () => fail(Error('CI Redis ownership connection failed')))
    socket.once('connect', () => socket.write(commands.map(encode).join('')))
    socket.on('data', chunk => { try { buffer = Buffer.concat([buffer, chunk]); for (;;) { const reply = parseReply(buffer, offset); if (!reply) break; result.push(reply.value); offset = reply.next; if (result.length === commands.length) { clearTimeout(timer); socket.destroy(); resolve(result); break } } } catch (error) { fail(error) } })
  })
  if (replies[0] !== 'OK' || replies[4] !== 'PONG' || normalize(replies[1]?.[1] || '') !== normalize(path.join(directory, 'redis-data'))
    || replies[2]?.[1] !== String(ports.redis) || replies[3]?.[1] !== '127.0.0.1') throw Error('Actual CI Redis configuration does not match its dedicated instance')
}
async function ensure() {
  const locks = path.join(runtime.root, 'locks'); fs.mkdirSync(locks, { recursive: true }); direct(locks)
  const lock = path.join(locks, 'ci-storage.lock'), token = crypto.randomUUID(); let handle
  try { handle = fs.openSync(lock, 'wx') } catch { throw Error('Another CI storage preparation holds the lock; inspect it without overriding ownership') }
  fs.writeFileSync(handle, JSON.stringify({ pid: process.pid, token, createdAt: new Date().toISOString() })); fs.closeSync(handle)
  try {
    let state, secret
    if (fs.existsSync(stateFile)) {
      direct(directory); direct(stateFile); direct(secretFile)
      state = JSON.parse(fs.readFileSync(stateFile, 'utf8')); assertState(state)
      secure(secretFile)
      secret = JSON.parse(fs.readFileSync(secretFile, 'utf8'))
      if (secret.instanceId !== state.instanceId) throw Error('CI credentials belong to another instance')
      for (const name of ['mysql', 'redis']) owned(state, name)
    } else {
      for (const port of Object.values(ports)) if (await listening(port)) throw Error('Unknown listener occupies a CI-only port; no external service is adopted or stopped')
      if (fs.existsSync(directory) && fs.readdirSync(directory).length || fs.existsSync(secretFile)) throw Error('Unrecorded CI storage data or credentials; refusing initialization')
      fs.mkdirSync(directory, { recursive: true }); direct(directory)
      state = { schemaVersion: 1, environment: 'ci-storage', directory, ports, account, instanceId: crypto.randomBytes(24).toString('hex'), processes: {}, mysqlInitialized: false, secured: false, accountInitialized: false }
      const random = () => crypto.randomBytes(24).toString('hex')
      secret = { instanceId: state.instanceId, rootPassword: random(), ciPassword: random(), redisPassword: random() }
      fs.mkdirSync(path.dirname(secretFile), { recursive: true }); direct(path.dirname(secretFile))
      writeSecret(secret); save(state)
    }
    for (const key of ['rootPassword', 'ciPassword', 'redisPassword']) if (!/^[a-f0-9]{48}$/.test(secret[key])) throw Error('CI secret format is not the controlled private format')
    const data = path.join(directory, 'mysql-data')
    if (!state.mysqlInitialized) {
      if (fs.existsSync(data)) throw Error('Unrecorded CI MySQL data directory; refusing to reset it')
      runtime.execute(runtime.binaries.mysqld, ['--no-defaults', '--initialize-insecure', '--datadir=' + data]); state.mysqlInitialized = true; save(state)
    }
    direct(data)
    if (!owned(state, 'mysql')) await launch(state, 'mysql', runtime.binaries.mysqld, ['--no-defaults', '--datadir=' + data, '--bind-address=127.0.0.1', '--port=' + ports.mysql,
      '--mysqlx=OFF', '--skip-log-bin', '--performance-schema=OFF', '--innodb-buffer-pool-size=64M', '--max-connections=24', '--tmp-table-size=16M', '--max-heap-table-size=16M', '--pid-file=' + path.join(directory, 'mysql.pid'), '--log-error=' + path.join(directory, 'mysql.log')])
    const connection = password => model.client({ mysql: runtime.binaries.mysql, host: '127.0.0.1', port: ports.mysql, user: 'root', password })
    let root = connection(state.secured ? secret.rootPassword : '')
    if (normalize(root('SELECT @@datadir')) !== normalize(data)) throw Error('Actual CI MySQL datadir does not match the recorded instance')
    if (!state.secured) { root(`ALTER USER 'root'@'localhost' IDENTIFIED BY ${model.quote(secret.rootPassword)}`); state.secured = true; save(state); root = connection(secret.rootPassword) }
    if (!state.accountInitialized) {
      // Only this namespace can be created or mutated by the CI job; root credentials never enter its environment.
      root(`CREATE USER IF NOT EXISTS '${account}'@'127.0.0.1' IDENTIFIED BY ${model.quote(secret.ciPassword)};GRANT ALL PRIVILEGES ON \`fudan\\_reservation\\_%\\_agent\\_it\`.* TO '${account}'@'127.0.0.1';`)
      state.accountInitialized = true; save(state)
    }
    const client = model.client({ mysql: runtime.binaries.mysql, host: '127.0.0.1', port: ports.mysql, user: account, password: secret.ciPassword })
    if (normalize(client('SELECT @@datadir')) !== normalize(data)) throw Error('CI job account cannot verify its dedicated MySQL instance')
    const redisData = path.join(directory, 'redis-data'); fs.mkdirSync(redisData, { recursive: true }); direct(redisData)
    const config = path.join(directory, 'redis.conf'), expected = `bind 127.0.0.1\nport ${ports.redis}\nrequirepass ${secret.redisPassword}\ndir "${redisData.replaceAll('\\', '/')}"\nappendonly yes\nappendfilename ci-storage.aof\ndbfilename ci-storage.rdb\nmaxmemory 64mb\n`
    if (fs.existsSync(config)) { direct(config); if (hash(fs.readFileSync(config)) !== hash(expected)) throw Error('CI Redis configuration changed; refusing to overwrite or adopt it') }
    else fs.writeFileSync(config, expected, { mode: 0o600 })
    if (!owned(state, 'redis')) await launch(state, 'redis', runtime.binaries.redis, [config])
    await verifyRedis(secret)
    state.lastVerifiedAt = new Date().toISOString(); state.mysqlUuid = root('SELECT @@server_uuid'); save(state)
    return { ports, stateFile, secretFile, env: { DB_HOST: '127.0.0.1', DB_PORT: String(ports.mysql), DB_USERNAME: account, DB_PASSWORD: secret.ciPassword,
      MYSQL_EXE: runtime.binaries.mysql, DELIVERY_EXPECTED_DATADIR: data, REDIS_HOST: '127.0.0.1', REDIS_PORT: String(ports.redis), REDIS_PASSWORD: secret.redisPassword } }
  } finally { if (JSON.parse(fs.readFileSync(lock, 'utf8')).token === token) fs.unlinkSync(lock) }
}
if (require.main === module) ensure().then(result => console.log(JSON.stringify({ ready: true, ports: result.ports, stateFile, secretFile, credentialsPrinted: false }))).catch(error => { console.error('CI storage refused: ' + error.message); process.exitCode = 1 })
module.exports = { ensure, ports, stateFile, secretFile, assertState, parseReply, secure }
