const fs = require('node:fs')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { parseArgs } = require('node:util')
const env = require('./maintenance-test-env.cjs')
const { bookingEmailEnvironment } = require('./delivery/runtime.cjs')

async function main() {
  const { values } = parseArgs({ options: {
    'source-root': { type: 'string' }, offline: { type: 'boolean' }, 'scheduled-only': { type: 'boolean' },
  } })
  const source = values['source-root'] ? fs.realpathSync(values['source-root']) : env.root
  const state = env.readState()
  await env.requireTestEnvironment(state)
  for (const name of ['inbox', 'mailWeb']) {
    if (!await env.ensureOwnedPort(state, name)) throw new Error('Start the owned local SMTP inbox first.')
  }
  const database = 'fudan_reservation_email_it'
  env.sql(state, `CREATE DATABASE IF NOT EXISTS ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
    GRANT ALL PRIVILEGES ON ${database}.* TO 'm1_integration'@'127.0.0.1';`)
  const count = Number(env.sql(state, `SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${database}';`))
  if (count === 0) {
    for (const filename of ['schema.sql', 'base-data.sql', 'sample-data.sql', 'resource-sample-data.sql']) {
      env.sql(state, fs.readFileSync(path.join(source, 'scripts/sql', filename), 'utf8'), database)
    }
  }
  const build = fs.mkdtempSync(path.join(env.runtime, 'email-tests-'))
  fs.copyFileSync(path.join(source, 'server/pom.xml'), path.join(build, 'pom.xml'))
  fs.cpSync(path.join(source, 'server/src'), path.join(build, 'src'), { recursive: true })
  const scheduledOnly = values['scheduled-only']
  const suites = scheduledOnly ? ['ScheduledBookingEmailIntegrationTest']
    : ['BookingEmailTransportTest', 'BookingEmailIntegrationTest', 'ScheduledBookingEmailIntegrationTest']
  const cache = path.join(source, '.tools/m2')
  const args = [...(fs.existsSync(cache) ? ['-Dmaven.repo.local=' + cache] : []),
    ...(values.offline ? ['-o'] : []), '-f', path.join(build, 'pom.xml'),
    'test', '-Dtest=' + suites.join(','),
    '-Dintegration.mailbox.directory=' + path.join(env.runtime, 'mailbox')]
  const environment = env.isolatedEnvironment({
    JAVA_HOME: path.dirname(path.dirname(path.resolve(env.binaries.java))),
    ...bookingEmailEnvironment('test', { enabled: true }),
    RUN_RESERVATION_INTEGRATION: 'true', RUN_SCHEDULED_EMAIL_INTEGRATION: 'true',
    SPRING_DATASOURCE_URL: `jdbc:mysql://127.0.0.1:${env.ports.mysql}/${database}?connectionTimeZone=UTC&forceConnectionTimeZoneToSession=true&characterEncoding=UTF-8`,
    SPRING_DATASOURCE_USERNAME: 'm1_integration', SPRING_DATASOURCE_PASSWORD: state.m1Password,
    SPRING_REDIS_HOST: '127.0.0.1', SPRING_REDIS_PORT: String(env.ports.redis), SPRING_REDIS_PASSWORD: state.redisPassword,
    SPRING_REDIS_URL: '', INTEGRATION_MAVEN_SCRIPT: 'mvn.cmd', INTEGRATION_MAVEN_ARGS: JSON.stringify(args),
  })
  // A bare java command uses the caller's PATH; do not invent JAVA_HOME from it.
  if (!path.isAbsolute(env.binaries.java)) delete environment.JAVA_HOME
  const log = path.join(env.runtime, scheduledOnly ? 'scheduled-email-tests.log' : 'email-tests.log')
  const handle = fs.openSync(log, 'w')
  let code
  try {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '$taskMavenArgs=@(ConvertFrom-Json $env:INTEGRATION_MAVEN_ARGS); & $env:INTEGRATION_MAVEN_SCRIPT @taskMavenArgs; exit $LASTEXITCODE'],
    { cwd: env.root, env: environment, windowsHide: true, stdio: ['ignore', handle, handle] })
    code = await new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject) })
  } finally { fs.closeSync(handle) }
  if (code !== 0) throw Error('Booking email verification failed; inspect ' + log)
  const report = { checkedAt: new Date().toISOString(), scope: 'isolated MySQL/Redis and loopback SMTP only', source, build,
    database, exitCode: code, smtpPort: env.ports.inbox, inbox: `http://127.0.0.1:${env.ports.mailWeb}/`,
    receiverIndex: path.join(env.runtime, 'mailbox/index.json'), log,
    suites: suites.map(name => {
      const text = fs.readFileSync(path.join(build, 'target/surefire-reports/com.fudan.reservation.' +
        (name === 'BookingEmailTransportTest' ? 'service.notification.' : '') + name + '.txt'), 'utf8')
      const result = text.split(/\r?\n/).find(line => line.startsWith('Tests run:'))
      if (!/^Tests run: [1-9]\d*, Failures: 0, Errors: 0, Skipped: 0\b/.test(result)) throw Error(name + ' did not execute successfully')
      return { name, result }
    }) }
  fs.writeFileSync(path.join(env.runtime, scheduledOnly ? 'scheduled-email-verification.json' : 'email-verification.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1 })
