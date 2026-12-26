const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')
const p = require('./platform.cjs')
const { hashFile, hashTree, safePath, assertCandidateTooling, committedToolingDifferences } = require('./artifact-integrity.cjs')
const { prepare, snapshot } = require('./committed-source.cjs')

function options(argv) {
  const out = {}
  for (let n = 0; n < argv.length; n += 2) {
    if (!['--source', '--run-id', '--pipeline-commit', '--committed-inputs', '--verify-inputs-only'].includes(argv[n]) || !argv[n + 1]) throw new Error('Usage: build.cjs --source PATH --run-id ID [--pipeline-commit SHA] [--committed-inputs true] [--verify-inputs-only true]')
    out[argv[n].slice(2)] = argv[n + 1]
  }
  if (!out.source || !/^[A-Za-z0-9_-]+$/.test(out['run-id'] || '')) throw new Error('Source and safe run ID are required')
  for (const option of ['committed-inputs', 'verify-inputs-only']) {
    if (out[option] !== undefined && (out[option] !== 'true' || !/^local_[a-z0-9_]+$/.test(out['run-id']) || !/^[a-f0-9]{40}$/.test(out['pipeline-commit'] || ''))) throw Error('Explicit input selection requires a local_ run ID and a full pipeline commit')
  }
  return out
}
function git(args, source) {
  return p.command('git.exe', args, { cwd: source, env: p.environment({ GIT_CONFIG_GLOBAL: path.join(p.runtime, 'empty-git-config'), GIT_CONFIG_NOSYSTEM: '1', GIT_NO_REPLACE_OBJECTS: '1' }) })
}
function copyTracked(source, destination) {
  fs.mkdirSync(destination, { recursive: true })
  const files = git(['ls-files', '-z'], source).split('\0').filter(Boolean)
  for (const relative of files) {
    if (relative.startsWith('prototype/')) continue
    if (relative.split('/').some(v => ['.git', '.run', '.tools', 'node_modules', 'target'].includes(v)) || /(^|\/)\.env[^/]*(?:$|\/)/i.test(relative) || /application-local\.(?:ya?ml|properties)$/i.test(relative)) continue
    const input = safePath(source, relative)
    if (!fs.lstatSync(input).isFile() || fs.lstatSync(input).isSymbolicLink()) throw new Error('The build source contains a nonregular tracked file')
    const output = path.join(destination, ...relative.split('/')); fs.mkdirSync(path.dirname(output), { recursive: true }); fs.copyFileSync(input, output)
  }
}
function unitSuites(moduleRoot) {
  const base = path.join(moduleRoot, 'src/test/java'), selected = [], excluded = []
  function visit(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) visit(file)
      else if (entry.name.endsWith('Test.java')) {
        const name = path.relative(base, file).replaceAll(path.sep, '.').replace(/\.java$/, '')
        const body = fs.readFileSync(file, 'utf8')
        if (entry.name.endsWith('IntegrationTest.java') || /@SpringBootTest|@EnabledIfEnvironmentVariable/.test(body)) excluded.push({ name, reason: 'dedicated database/integration environment required; not counted as a unit-test pass' })
        else selected.push(name)
      }
    }
  }
  visit(base)
  if (!selected.length) throw new Error('No actual unit-test suites selected')
  return { selected: selected.sort(), excluded }
}
function sureFire(moduleRoot, expected) {
  const folder = path.join(moduleRoot, 'target/surefire-reports')
  const suites = fs.readdirSync(folder).filter(x => x.startsWith('TEST-') && x.endsWith('.xml')).map(file => {
    const head = fs.readFileSync(path.join(folder, file), 'utf8').match(/<testsuite\b([^>]*)>/)?.[1]
    if (!head) throw new Error('Invalid Surefire report')
    const attr = key => head.match(new RegExp(`\\b${key}="([^"]*)"`))?.[1]
    return { name: attr('name'), tests: Number(attr('tests')), failures: Number(attr('failures')), errors: Number(attr('errors')), skipped: Number(attr('skipped')) }
  })
  for (const name of expected) if (!suites.some(s => s.name === name && s.tests > 0)) throw new Error('A selected suite did not actually run: ' + name)
  if (suites.some(s => !Number.isFinite(s.tests) || s.tests < 1 || s.failures || s.errors || s.skipped)) throw new Error('Unit tests failed, were skipped or did not execute')
  return { tests: suites.reduce((a, x) => a + x.tests, 0), suites }
}
function execute(label, executable, args, cwd, log, extra = {}) {
  console.log(`[${label}] executing real verification`)
  const output = fs.openSync(log, 'w')
  let result
  try {
    result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '$taskArgs=@(ConvertFrom-Json $env:DELIVERY_COMMAND_ARGS); & $env:DELIVERY_COMMAND @taskArgs; exit $LASTEXITCODE'], {
      cwd, env: p.environment({ DELIVERY_COMMAND: executable, DELIVERY_COMMAND_ARGS: JSON.stringify(args), JAVA_HOME: 'C:/Program Files/Java/jdk-1.8', MAVEN_OPTS: '-Xmx256m -XX:MaxMetaspaceSize=160m', ...extra }), windowsHide: true, stdio: ['ignore', output, output], timeout: 25 * 60 * 1000,
    })
  } finally { fs.closeSync(output) }
  if (result.error || result.status !== 0) {
    console.error(fs.readFileSync(log, 'utf8').split(/\r?\n/).slice(-24).join('\n'))
    throw new Error(`${label} failed; deployment is forbidden. See ${log}`)
  }
}
function candidateReadback(build, source) {
  const inventoryPath = path.join(source, '.delivery/candidate-inputs.json')
  if (!fs.existsSync(inventoryPath)) return []
  const inventory = JSON.parse(fs.readFileSync(inventoryPath, 'utf8'))
  const committed = new Map(git(['ls-tree', '-r', '-z', 'HEAD'], source).split('\0').filter(Boolean).map(line => {
    const match = line.match(/^\d{6} blob ([a-f0-9]{40})\t([\s\S]+)$/)
    if (!match) throw new Error('Unexpected committed source entry')
    return [match[2], match[1]]
  }))
  return inventory.entries.map(entry => {
    if (committed.get(entry.path) !== entry.gitBlobSha1) throw new Error('Candidate inventory does not bind this exact committed input: ' + entry.path)
    const checkoutSha256 = hashFile(safePath(source, entry.path)), buildSha256 = hashFile(safePath(build, entry.path))
    if (checkoutSha256 !== buildSha256) throw new Error('Build bytes differ from the native checkout: ' + entry.path)
    return { path: entry.path, gitBlobSha1: entry.gitBlobSha1, checkoutSha256, buildSha256 }
  })
}
function nodeTestResult(log) {
  const body = fs.readFileSync(log, 'utf8').replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
  const count = key => Number(body.match(new RegExp(`^(?:#|ℹ)\\s+${key} (\\d+)`, 'm'))?.[1])
  const tests = count('tests'), failures = count('fail'), skipped = count('skipped')
  if (!(tests > 0) || count('pass') !== tests || failures !== 0 || skipped !== 0 || count('cancelled') !== 0) throw new Error('Node tests did not actually pass without skips')
  return { tests, failures, skipped }
}
function testFiles(folder) {
  const files = []
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name)
    if (entry.isDirectory() && entry.name !== 'node_modules') files.push(...testFiles(file))
    else if (entry.isFile() && /\.test\.cjs$/.test(entry.name)) files.push(file)
  }
  return files.sort()
}
async function main() {
  const opts = options(process.argv.slice(2)), source = fs.realpathSync(opts.source)
  const allowed = fs.realpathSync(p.delivery)
  if (!source.startsWith(allowed + path.sep) || !fs.existsSync(path.join(source, '.git'))) throw new Error('Builds must use a dedicated delivery checkout, not the user workspace')
  const sourceCommit = git(['rev-parse', 'HEAD'], source), pipelineCommit = opts['pipeline-commit'] || sourceCommit
  if (!/^[a-f0-9]{40}$/.test(sourceCommit) || pipelineCommit !== sourceCommit) throw new Error('The pipeline must build the exact requested commit')
  if (git(['status', '--porcelain', '--untracked-files=no'], source)) throw new Error('Refused tracked changes in the delivery checkout')
  const runId = opts['run-id'], artifactId = `${runId}-${crypto.randomUUID()}`
  const artifact = path.join(p.delivery, 'artifacts', pipelineCommit, artifactId)
  // Nested Git and Maven test fixtures must also fit native Windows path limits.
  const builds = path.join(p.delivery, 'builds')
  fs.mkdirSync(builds, { recursive: true })
  const build = fs.mkdtempSync(path.join(builds, 'job-'))
  const logs = path.join(p.delivery, 'runs', runId, artifactId)
  fs.mkdirSync(logs, { recursive: true })
  const declarationFile = '.delivery/candidate-inputs.json'
  const declaration = git(['ls-tree', '--name-only', sourceCommit, '--', declarationFile], source)
    ? JSON.parse(git(['show', sourceCommit + ':' + declarationFile], source)) : {}
  if (declaration.schemaVersion === 2 && declaration.source !== 'git-commit-tree') throw Error('Unknown committed input selection policy')
  const committedInputs = opts['committed-inputs'] === 'true' || declaration.schemaVersion === 2
  if (committedInputs && git(['ls-files', '--others', '--exclude-standard', '-z'], source)) throw Error('Refused untracked inputs in the dedicated build checkout')
  const local = runId.startsWith('local_')
  const inventory = committedInputs ? snapshot(source, sourceCommit, opts['verify-inputs-only'] ? [] : [build, path.join(artifact, 'source')]) : null
  if (inventory) {
    const inventoryPath = path.join(logs, 'candidate-inputs.json')
    fs.writeFileSync(inventoryPath, JSON.stringify(inventory, null, 2))
    if (opts['verify-inputs-only']) {
      return console.log(JSON.stringify({ scope: 'committed inputs only', sourceCommit, inputs: inventory.entries.length, inventoryPath }))
    }
  } else {
    if (opts['verify-inputs-only']) throw Error('Verify-inputs-only requires committed input selection')
    fs.mkdirSync(artifact, { recursive: true })
    copyTracked(source, build); copyTracked(source, path.join(artifact, 'source'))
  }
  const report = { schemaVersion: 1, runId, sourceCommit, pipelineCommit, startedAt: new Date().toISOString(), passed: false, modules: ['M1', 'M2', 'M3', 'D'], checks: {}, exclusions: {}, logs,
    trustedTooling: { buildScriptSha256: hashFile(__filename), ciTreeSha256: hashTree(path.join(p.root, 'scripts/ci')), deliveryTreeSha256: hashTree(path.join(p.root, 'scripts/delivery')) } }
  try {
    const checkTooling = () => {
      if (local && inventory) {
        report.trustedTooling.localBuildComparison = committedToolingDifferences(inventory, p.root)
      } else {
        report.trustedTooling.boundCandidateInputs = assertCandidateTooling(source, p.root, inventory)
      }
    }
    checkTooling()
    if (inventory) report.candidateInventory = inventory
    else report.candidateInputReadback = candidateReadback(build, source)
    const coverage = path.join(build, 'scripts/check-api-coverage.py')
    if (fs.existsSync(coverage)) {
      const log = path.join(logs, 'api-coverage.log')
      execute('api-coverage', 'python.exe', [coverage], build, log)
      const mappings = Number(fs.readFileSync(log, 'utf8').match(/PASS: (\d+) documented APIs/)?.[1])
      if (!(mappings > 0)) throw new Error('API contract mapping evidence is missing')
      report.checks.apiContracts = { tests: mappings, scope: 'static method/path mapping, not runtime authorization' }
    }
    if (fs.existsSync(path.join(build, 'scripts/check-doc-links.py'))) {
      // Links can target tracked prototypes excluded from the artifact. A fresh full tree
      // also prevents ignored or untracked files on the runner from satisfying a link.
      const docSource = inventory ? prepare(source, sourceCommit, path.join(builds, 'docs')).checkout : source
      const docCheck = path.join(docSource, 'scripts/check-doc-links.py')
      const log = path.join(logs, 'documentation-links.log')
      execute('documentation-links', 'python.exe', [docCheck], docSource, log)
      const pages = Number(fs.readFileSync(log, 'utf8').match(/(\d+) Markdown files/)?.[1])
      if (!(pages > 0)) throw new Error('Documentation link evidence is missing')
      report.checks.documentation = { tests: pages, scope: 'offline relative paths and heading anchors' }
    }
    for (const [name, folder] of [['ciInfrastructure', 'scripts/ci/tests'], ['deliveryInfrastructure', 'scripts/delivery/tests']]) {
      const directory = path.join(build, folder)
      if (!fs.existsSync(directory)) continue
      const files = testFiles(directory), log = path.join(logs, name + '.log')
      if (!files.length) throw new Error('An included test module has no actual test files: ' + name)
      execute(name, process.execPath, ['--test', ...files], build, log)
      report.checks[name] = nodeTestResult(log)
    }
    for (const module of ['server', 'workflow']) {
      const folder = path.join(build, module), suites = unitSuites(folder)
      report.exclusions[module] = suites.excluded
      const settings = path.join(p.root, 'deploy/ci/maven-settings.xml')
      execute(module, 'mvn.cmd', ['-o', '-s', settings, '-gs', settings, '-Dmaven.repo.local=' + path.join(p.root, '.tools/m2'), '-f', path.join(folder, 'pom.xml'), '-Dtest=' + suites.selected.join(','), '-DargLine=-Xmx384m -XX:MaxMetaspaceSize=192m', 'verify'], build, path.join(logs, module + '.log'))
      report.checks[module] = sureFire(folder, suites.selected)
      console.log(`[${module}] ${report.checks[module].tests} actual tests passed; skipped=0`)
      const jars = fs.readdirSync(path.join(folder, 'target')).filter(name => name.endsWith('.jar') && !name.endsWith('.original'))
      if (jars.length !== 1) throw new Error('Expected one executable Jar for ' + module)
      const component = module === 'server' ? 'm1' : 'workflow'
      fs.mkdirSync(path.join(artifact, component), { recursive: true }); fs.copyFileSync(path.join(folder, 'target', jars[0]), path.join(artifact, component, 'app.jar'))
      if (module === 'server' && fs.existsSync(path.join(folder, 'src/test/java/com/fudan/reservation/AgentLifecycleIntegrationTest.java'))) {
        const storage = await require('./storage.cjs').ensure(), output = path.join(logs, 'agent-m1-integration')
        const database = `fudan_reservation_ci_${runId}_${crypto.randomBytes(5).toString('hex')}_agent_it`
        execute('agent-m1-integration', process.execPath, [path.join(build, 'scripts/verify-agent-m1-lifecycle.cjs')], build, path.join(logs, 'agent-m1-integration.log'), {
          ...storage.env, DB_NAME: database, RUN_AGENT_M1_INTEGRATION: 'true', AGENT_SOURCE_ROOT: build, AGENT_TEST_OUTPUT_ROOT: output,
          AGENT_MAVEN_REPO: path.join(p.root, '.tools/m2'), AGENT_MAVEN_SETTINGS: settings,
        })
        const result = JSON.parse(fs.readFileSync(path.join(output, 'verification.json'), 'utf8'))
        if (result.passed !== true || result.counts.tests !== 3 || result.counts.errors !== 0 || result.counts.failures !== 0 || result.counts.skipped !== 0
          || result.dueServiceSha256 !== hashFile(path.join(folder, 'src/main/java/com/fudan/reservation/service/reservation/impl/ReservationDueServiceImpl.java'))) throw new Error('The exact candidate M1 source did not pass all three real lifecycle/concurrency tests')
        report.checks.agentM1Integration = { tests: result.counts.tests, errors: 0, failures: 0, skipped: 0,
          scope: 'real dedicated CI MySQL/Redis, actual scheduled callbacks and controlled Clock; exact candidate DueService digest checked',
          report: path.join(output, 'verification.json'), dueServiceSha256: result.dueServiceSha256 }
        report.ciStorage = { ports: storage.ports, stateFile: storage.stateFile }
      }
    }
    const web = path.join(build, 'web'), npmConfig = path.join(logs, 'npmrc'), npmGlobal = path.join(logs, 'npm-globalrc')
    fs.writeFileSync(npmConfig, 'registry=https://registry.npmjs.org/\naudit=false\nfund=false\n'); fs.writeFileSync(npmGlobal, '')
    const npmEnv = { NPM_CONFIG_USERCONFIG: npmConfig, NPM_CONFIG_GLOBALCONFIG: npmGlobal, NPM_CONFIG_CACHE: path.join(process.env.LOCALAPPDATA, 'npm-cache'), VITE_API_BASE_URL: '/api/v1', NODE_OPTIONS: '--max-old-space-size=1024', NODE_DISABLE_COLORS: '1' }
    for (const pkg of Object.values(JSON.parse(fs.readFileSync(path.join(web, 'package-lock.json'), 'utf8')).packages)) if (pkg.resolved && new URL(pkg.resolved).host !== 'registry.npmjs.org') throw new Error('Only public locked npm dependencies are permitted')
    execute('web-install', 'npm.cmd', ['ci', '--prefer-offline', '--ignore-scripts', '--no-audit', '--fund=false'], web, path.join(logs, 'web-install.log'), npmEnv)
    execute('web-test', 'npm.cmd', ['test'], web, path.join(logs, 'web-test.log'), npmEnv)
    report.checks.web = nodeTestResult(path.join(logs, 'web-test.log'))
    execute('web-typecheck-build', 'npm.cmd', ['run', 'build', '--', '--outDir', path.join(artifact, 'web')], web, path.join(logs, 'web-build.log'), npmEnv)
    const agent = path.join(build, 'plugins/campus-agent')
    if (fs.existsSync(path.join(agent, 'package.json'))) {
      const lock = JSON.parse(fs.readFileSync(path.join(agent, 'package-lock.json'), 'utf8'))
      for (const pkg of Object.values(lock.packages)) if (pkg.resolved && new URL(pkg.resolved).host !== 'registry.npmjs.org') throw new Error('Only public locked agent dependencies are permitted')
      execute('campus-agent-install', 'npm.cmd', ['ci', '--prefer-offline', '--ignore-scripts', '--no-audit', '--fund=false'], agent, path.join(logs, 'campus-agent-install.log'), npmEnv)
      execute('campus-agent-test', 'npm.cmd', ['test'], agent, path.join(logs, 'campus-agent-test.log'), npmEnv)
      report.checks.campusAgent = nodeTestResult(path.join(logs, 'campus-agent-test.log'))
      const dshLog = path.join(logs, 'campus-agent-dsh.log')
      execute('campus-agent-dsh', 'npm.cmd', ['run', 'test:dsh'], agent, dshLog, npmEnv)
      const evidence = fs.readFileSync(dshLog, 'utf8').split(/\r?\n/).reverse().map(line => { try { return JSON.parse(line) } catch { return null } }).find(value => value?.passed === true && Array.isArray(value.checks))
      if (!evidence || evidence.checks.length < 1) throw new Error('Real DSH invocation did not produce actual passing checks')
      report.checks.campusAgentDsh = { tests: evidence.checks.length, scope: 'actual local Cordis/DSH plugin invocation without a cloud model' }
    }
    checkTooling()
    report.passed = true; report.finishedAt = new Date().toISOString()
    const baselinePath = path.join(inventory ? build : source, '.delivery/business-baseline.json')
    if (inventory && !fs.existsSync(baselinePath)) throw Error('Missing committed business compatibility baseline')
    const baselineRecord = fs.existsSync(baselinePath) ? JSON.parse(fs.readFileSync(baselinePath, 'utf8')) : { commit: '524ce61d9575b4d1ed932db1dbefde6faf3223b4' }
    const baseline = baselineRecord.commit
    if (!/^[0-9a-f]{40}$/.test(baseline)) throw Error('Expected an exact business baseline commit')
    const productionChanges = inventory ? git(['diff', '--name-only', '-z', baseline, sourceCommit, '--', 'server/src/main', 'workflow/src/main', 'web/src', 'scripts/sql'], source).split('\0').filter(Boolean) : baselineRecord.productionChanges || []
    const manifest = { schemaVersion: 1, artifactId, sourceCommit, pipelineCommit, businessBaselineCommit: baseline,
      runId, createdAt: new Date().toISOString(), candidateProductionChanges: productionChanges, humanApproval: 'not granted by automation',
      verification: { passed: true, report: 'verification.json', scope: 'actual module unit tests, selected dedicated CI lifecycle/concurrency integration when present, frontend/agent tests/typecheck/build; remaining historical DB suites explicitly listed as excluded; HTTP follows deployment' },
      components: { m1: { path: 'm1/app.jar', sha256: hashFile(path.join(artifact, 'm1/app.jar')) }, workflow: { path: 'workflow/app.jar', sha256: hashFile(path.join(artifact, 'workflow/app.jar')) },
        web: { path: 'web', indexSha256: hashFile(path.join(artifact, 'web/index.html')), treeSha256: hashTree(path.join(artifact, 'web')) }, source: { path: 'source', treeSha256: hashTree(path.join(artifact, 'source')) } } }
    fs.writeFileSync(path.join(artifact, 'verification.json'), JSON.stringify(report, null, 2))
    manifest.verification.sha256 = hashFile(path.join(artifact, 'verification.json'))
    const manifestPath = path.join(artifact, 'manifest.json'); fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2))
    if (!local) {
      fs.mkdirSync(path.join(p.delivery, 'run-artifacts'), { recursive: true })
      fs.writeFileSync(path.join(p.delivery, 'run-artifacts', runId + '.json'), JSON.stringify({ runId, sourceCommit, pipelineCommit, manifestPath, manifestSha256: hashFile(manifestPath), verificationReport: path.join(logs, 'verification.json') }, null, 2))
    }
    console.log(JSON.stringify({ passed: true, manifestPath, runId, sourceCommit, tests: Object.fromEntries(Object.entries(report.checks).map(([key, value]) => [key, value.tests])) }))
  } catch (error) { report.error = error.message; throw error }
  finally { fs.writeFileSync(path.join(logs, 'verification.json'), JSON.stringify(report, null, 2)) }
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1 })
module.exports = { unitSuites, sureFire, copyTracked, nodeTestResult, candidateReadback, execute }
