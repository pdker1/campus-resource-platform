// Reproducible M2 unit/storage verification. Never uses the running workflow database.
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
  const state = e.readState()
  if (!await e.ensureOwnedPort(state, 'mysql')) throw new Error('The owned isolated MySQL listener is not running.')
  if (path.resolve(e.sql(state, 'SELECT @@datadir;')).toLowerCase() !== path.join(e.runtime, 'mysql-data').toLowerCase()) throw new Error('Refused a different MySQL directory.')
  const database = 'fudan_workflow_m2_it'
  e.sql(state, `CREATE DATABASE IF NOT EXISTS ${database} CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
    GRANT ALL PRIVILEGES ON ${database}.* TO 'm3_integration'@'127.0.0.1';`)
  const directory = path.join(e.runtime, 'workflow-classroom-runs', `${Date.now()}-${crypto.randomUUID()}`)
  const build = path.join(directory, 'workflow')
  fs.mkdirSync(build, { recursive: true })
  fs.copyFileSync(path.join(e.root, 'workflow/pom.xml'), path.join(build, 'pom.xml'))
  fs.cpSync(path.join(e.root, 'workflow/src'), path.join(build, 'src'), { recursive: true })
  const digest = sourceDigest(path.join(build, 'src/main'))
  const args = ['-Dmaven.repo.local=' + path.join(e.root, '.tools/m2'), '-o', '-f', path.join(build, 'pom.xml'), 'test',
    '-Dintegration.mysql.datadir=' + path.join(e.runtime, 'mysql-data')]
  const settings = {
    RUN_WORKFLOW_CLASSROOM_INTEGRATION: 'true', WORKFLOW_DB_HOST: '127.0.0.1', WORKFLOW_DB_PORT: String(e.ports.mysql),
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
  const storage = suites.find(suite => suite.name.endsWith('.ClassroomStorageIntegrationTest'))
  const valid = code === 0 && storage && /Tests run: [1-9][0-9]*, Failures: 0, Errors: 0, Skipped: 0/.test(storage.result)
  const report = { checkedAt: new Date().toISOString(), scope: 'isolated workflow M2 storage and protocol tests, plus M3 regression',
    database, mainSourceSha256: digest, passed: Boolean(valid), exitCode: code, directory, log, suites }
  fs.writeFileSync(path.join(directory, 'verification.json'), JSON.stringify(report, null, 2))
  fs.writeFileSync(path.join(e.runtime, 'workflow-classroom-verification.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  if (!valid) process.exitCode = 1
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1 })
module.exports = { sourceDigest }
