const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')
const rt = require('./delivery/runtime.cjs')

// Only this local CLI registers the demo. Delivery and CI keep their own environments.
rt.environments.demo = { mysql: 23316, redis: 26389, m1: 28080, web: 28081, workflow: 28082 }
const accountsFile = path.join(rt.project, '.run/campus-demo/accounts.json')
const apps = ['m1', 'workflow', 'web']

function resolveBinaries() {
  for (const [key, executable] of Object.entries(rt.binaries)) {
    if (fs.existsSync(executable) || process.env['DELIVERY_' + key.toUpperCase() + '_EXE']) continue
    const found = spawnSync('where.exe', [path.basename(executable)],
      { encoding: 'utf8', windowsHide: true })
    if (found.status === 0) rt.binaries[key] = found.stdout.trim().split(/\r?\n/)[0]
  }
}

function manage(state, module, action, extra = {}) {
  const cli = path.join(rt.project, 'scripts/delivery/manage-database.cjs')
  const result = spawnSync(process.execPath, [
    cli, '--module', module, '--database', state.databases[module],
    '--action', action, '--source-root', rt.project, '--apply',
  ], { cwd: rt.project, env: { ...rt.databaseEnvironment(state, module, rt.project), ...extra },
    windowsHide: true, encoding: 'utf8' })
  if (result.status !== 0) throw Error(result.stderr || module + ' ' + action + ' failed')
}

function demoAccounts() {
  if (!fs.existsSync(accountsFile)) {
    const password = () => 'Fd-' + crypto.randomBytes(7).toString('base64url') + '8'
    const accounts = {
      student: { accountType: 'STUDENT', loginName: '2024001001', password: password() },
      admin: { accountType: 'ADMIN', loginName: 'campus_admin', password: password() },
    }
    fs.mkdirSync(path.dirname(accountsFile), { recursive: true })
    fs.writeFileSync(accountsFile, JSON.stringify(accounts, null, 2), { flag: 'wx', mode: 0o600 })
  }
  return JSON.parse(fs.readFileSync(accountsFile, 'utf8'))
}

function seedDemo(state) {
  const { student, admin } = demoAccounts()
  const sql = statement => rt.sql(state, statement, state.databases.m1, 'm1')
  manage(state, 'm1', 'bootstrap', {
    DELIVERY_BOOTSTRAP_LOGIN: admin.loginName, DELIVERY_BOOTSTRAP_PASSWORD: admin.password,
    DELIVERY_BOOTSTRAP_EMAIL: 'campus-admin@example.invalid',
  })
  if (sql('SELECT COUNT(*) FROM study_room') === '0') {
    const rooms = fs.readFileSync(path.join(rt.project, 'scripts/sql/resource-sample-data.sql'), 'utf8')
    sql(rooms.replaceAll('（模拟位置）', '').replaceAll('（模拟）', ''))
  }
  if (sql("SELECT COUNT(*) FROM login_account WHERE account_type='STUDENT' AND login_name='2024001001'") === '0') {
    const salt = crypto.randomBytes(16)
    const hash = ['pbkdf2-sha256', '600000', salt.toString('base64'),
      crypto.pbkdf2Sync(student.password, salt, 600000, 32, 'sha256').toString('base64')].join('$')
    sql(`START TRANSACTION;
      INSERT INTO login_account(account_type,login_name,email,password_hash,must_change_password)
        VALUES('STUDENT','2024001001','linzhixia@example.invalid','${hash}',0);
      INSERT INTO student_profile(account_id,name,department_id)
        VALUES(LAST_INSERT_ID(),'林知夏',(SELECT id FROM department WHERE name='计算机科学技术学院'));
      COMMIT;`)
  }
}

async function start() {
  const state = await rt.prepare('demo')
  const running = apps.filter(name => rt.inspect(state, name))
  if (running.length === apps.length) {
    await checkReady(state)
    return
  }
  for (const module of ['m1', 'workflow']) {
    const database = state.databases[module]
    const count = rt.sql(state, `SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${database}'`, database, module)
    manage(state, module, count === '0' ? 'initialize' : 'status')
  }
  if (!state.demoSeeded) {
    seedDemo(state)
    state.demoSeeded = true
    rt.save(state)
  }
  if (running.length) await rt.stopApps(state)
  const release = path.join(state.directory, 'release')
  const build = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', path.join(__dirname, 'build-demo.ps1'), '-Release', release], {
    cwd: rt.project, windowsHide: true, stdio: 'inherit',
    env: { ...process.env, JAVA_HOME: process.env.JAVA_HOME || path.dirname(path.dirname(rt.binaries.java)) },
  })
  if (build.status !== 0) throw build.error || Error('Local demo build failed')
  await rt.startApps(state, release, { environment: 'demo', sourceCommit: 'local-workspace' }, rt.bookingEmailEnvironment('demo'))
  await checkReady(state)
}

async function checkReady(state) {
  for (const [port, route] of [[state.ports.web, '/actuator/health'], [state.ports.workflow, '/actuator/health']]) {
    const response = await fetch(`http://127.0.0.1:${port}${route}`, { signal: AbortSignal.timeout(10000) })
    if (!response.ok || (await response.json()).status !== 'UP') throw Error('Demo service unavailable on port ' + port)
  }
  const url = `http://127.0.0.1:${state.ports.web}/login`
  const page = await fetch(url, { signal: AbortSignal.timeout(10000) })
  if (!page.ok || !(await page.text()).includes('id="app"')) throw Error('Demo login page unavailable')
  console.log('Demo ready: ' + url + '\nDemo accounts: ' + accountsFile)
}

async function stop() {
  const state = rt.load('demo')
  if (!state) return
  const redisRunning = rt.inspect(state, 'redis')
  const mysqlRunning = rt.inspect(state, 'mysql')
  if (mysqlRunning) rt.verifyDataDirectory(state, state.secured ? undefined : '')
  await rt.stopApps(state)
  if (redisRunning && rt.inspect(state, 'redis')) {
    const cli = path.join(path.dirname(state.processes.redis.executable), 'redis-cli.exe')
    rt.execute(cli, ['-h', '127.0.0.1', '-p', String(state.ports.redis), 'SHUTDOWN', 'SAVE'], {
      env: rt.isolatedEnvironment({ REDISCLI_AUTH: rt.secrets(state).redisPassword }),
    })
  }
  if (mysqlRunning && rt.inspect(state, 'mysql')) {
    if (state.secured) rt.sql(state, 'SHUTDOWN;')
    else rt.execute(rt.binaries.mysql, ['--no-defaults', '--protocol=TCP', '--host=127.0.0.1',
      '--port=' + state.ports.mysql, '--user=root', '--execute=SHUTDOWN;'])
  }
  for (const name of ['redis', 'mysql']) {
    const recorded = state.processes[name]
    if (recorded) await rt.wait(name + ' shutdown', () => {
      const observed = rt.observe(state.ports[name], recorded.pid)
      return !observed.pids.length && !observed.processes.some(process =>
        process.pid === recorded.pid && process.started === recorded.started)
    }, 45)
    delete state.processes[name]
  }
  rt.save(state)
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  if (rest.length || !['start', 'stop'].includes(command)) throw Error('Usage: node scripts/demo.cjs start|stop')
  resolveBinaries()
  await rt.withLock('demo', command === 'start' ? start : stop)
  if (command === 'stop') console.log('Demo stopped. Data and accounts are preserved.')
}

main().catch(error => { console.error(error.message); process.exitCode = 1 })
