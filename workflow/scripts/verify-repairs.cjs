// M3 dispatch/SLA/evaluation verification. Never uses the running workflow database.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawn } = require('node:child_process')
const e = require('../../scripts/maintenance-test-env.cjs')

function sourceDigest(directory) {
  const hash = crypto.createHash('sha256')
  function visit(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const file = path.join(current, entry.name)
      if (entry.isDirectory()) visit(file)
      else { hash.update(path.relative(directory, file)); hash.update('\0'); hash.update(fs.readFileSync(file)); hash.update('\0') }
    }
  }
  visit(directory)
  return hash.digest('hex')
}

async function main() {
  const mutation = process.argv.includes('--mutation')
  const slaDemo = process.argv.includes('--sla-demo')
  if (mutation && slaDemo || process.argv.slice(2).some(arg => !['--mutation', '--sla-demo'].includes(arg))) throw new Error('Usage: node workflow/scripts/verify-repairs.cjs [--mutation | --sla-demo]')
  const state = e.readState()
  if (!await e.ensureOwnedPort(state, 'mysql')) throw new Error('The owned isolated MySQL listener is not running.')
  if (path.resolve(e.sql(state, 'SELECT @@datadir;')).toLowerCase() !== path.join(e.runtime, 'mysql-data').toLowerCase()) throw new Error('Refused a different MySQL directory.')
  const database = 'fudan_workflow_repair_it'
  e.sql(state, `CREATE DATABASE IF NOT EXISTS ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
    GRANT ALL PRIVILEGES ON ${database}.* TO 'm3_integration'@'127.0.0.1';
    CREATE DATABASE IF NOT EXISTS fudan_workflow_repair_migration_it CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
    GRANT ALL PRIVILEGES ON fudan_workflow_repair_migration_it.* TO 'm3_integration'@'127.0.0.1';`)
  const directory = path.join(e.runtime, 'workflow-repair-runs', `${Date.now()}-${crypto.randomUUID()}`)
  const build = path.join(directory, 'workflow')
  fs.mkdirSync(build, { recursive: true })
  fs.copyFileSync(path.join(e.root, 'workflow/pom.xml'), path.join(build, 'pom.xml'))
  fs.cpSync(path.join(e.root, 'workflow/src'), path.join(build, 'src'), { recursive: true })
  const digest = sourceDigest(path.join(build, 'src/main'))
  if (mutation) {
    const file = path.join(build, 'src/main/java/com/fudan/workflow/RepairService.java')
    const original = fs.readFileSync(file, 'utf8')
    if (original.split('current.status=confirmed.state;').length !== 2) throw new Error('The state mutation no longer matches the current implementation')
    fs.writeFileSync(file, original.replace('current.status=confirmed.state;', '// Deliberate isolated regression: stale state overwrites the confirmed SQL state.'))
  }
  const args = ['-Dmaven.repo.local=' + path.join(e.root, '.tools/m2'), '-o', '-f', path.join(build, 'pom.xml'), 'test',
    mutation ? '-Dtest=RepairStorageIntegrationTest#newChainPersistsTheConfirmedStateAndOnceOnlyEvaluation' : slaDemo ? '-Dtest=RepairStorageIntegrationTest#realBackgroundTaskEscalatesAtDeadlineWithoutAReadOrManualTick+completionBeforeTheScannerStillRetainsTheAlreadyOverdueFact+twoScannersAndLateCompletionSerializeOneEscalation' : '-Dtest=Repair*,M1ClientTest,ClassroomRulesTest,ClassroomServiceTest,ClassroomM1ClientTest', '-Dintegration.mysql.datadir=' + path.join(e.runtime, 'mysql-data')]
  const settings = {
    RUN_WORKFLOW_REPAIR_INTEGRATION: 'true', WORKFLOW_DB_HOST: '127.0.0.1', WORKFLOW_DB_PORT: String(e.ports.mysql),
    WORKFLOW_DB_NAME: database, WORKFLOW_DB_USERNAME: 'm3_integration', WORKFLOW_DB_PASSWORD: state.m3Password,
    INTEGRATION_MAVEN_SCRIPT: 'mvn.cmd', INTEGRATION_MAVEN_ARGS: JSON.stringify(args),
  }
  if (path.isAbsolute(e.binaries.java)) settings.JAVA_HOME = path.dirname(path.dirname(e.binaries.java))
  else if (process.env.JAVA_HOME) settings.JAVA_HOME = process.env.JAVA_HOME
  const log = path.join(directory, 'tests.log')
  const output = fs.openSync(log, 'w')
  let code
  try {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '$taskMavenArgs=@(ConvertFrom-Json $env:INTEGRATION_MAVEN_ARGS); & $env:INTEGRATION_MAVEN_SCRIPT @taskMavenArgs; exit $LASTEXITCODE'],
    { cwd: e.root, env: e.isolatedEnvironment(settings), windowsHide: true, stdio: ['ignore', output, output] })
    code = await new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject) })
  } finally { fs.closeSync(output) }
  const reports = path.join(build, 'target/surefire-reports')
  const suites = fs.existsSync(reports) ? fs.readdirSync(reports).filter(file => file.endsWith('.txt')).map(file => ({
    name: file.replace(/\.txt$/, ''), result: fs.readFileSync(path.join(reports, file), 'utf8').split(/\r?\n/).find(line => line.startsWith('Tests run:')),
  })) : []
  const storage = suites.find(suite => suite.name.endsWith('.RepairStorageIntegrationTest'))
  const detected = mutation && code !== 0 && storage && /Tests run: 1, Failures: 1, Errors: 0, Skipped: 0/.test(storage.result)
    && fs.readFileSync(log, 'utf8').includes('expected: <IN_REPAIR> but was: <ASSIGNED>')
  const valid = mutation ? detected : code === 0 && storage && (slaDemo ? /Tests run: 3, Failures: 0, Errors: 0, Skipped: 0/ : /Tests run: [1-9][0-9]*, Failures: 0, Errors: 0, Skipped: 0/).test(storage.result)
  const report = { checkedAt: new Date().toISOString(), scope: mutation ? 'deliberately broken isolated confirmed-state persistence; expected behavioral test failure' : slaDemo ? 'controlled Clock and real MySQL; automatic deadline escalation, queue access and concurrent late completion' : 'isolated M3 dispatch, SLA, evaluation and storage; M2 protocol regression',
    mutation: mutation ? { name: 'stale-confirmed-state', detected: Boolean(detected), mutatedMainSourceSha256: sourceDigest(path.join(build, 'src/main')) } : undefined,
    database, mainSourceSha256: digest, passed: Boolean(valid), exitCode: code, directory, log, suites }
  fs.writeFileSync(path.join(directory, 'verification.json'), JSON.stringify(report, null, 2))
  fs.writeFileSync(path.join(e.runtime, mutation ? 'workflow-repair-mutation-verification.json' : slaDemo ? 'workflow-repair-sla-demo.json' : 'workflow-repair-verification.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  if (!valid) process.exitCode = 1
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1 })
module.exports = { sourceDigest }
