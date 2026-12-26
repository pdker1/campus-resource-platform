const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawn } = require('node:child_process')
const p = require('./platform.cjs')
const { hashFile, hashTree, safePath } = require('./artifact-integrity.cjs')

async function verifyAgent(accepted, runId) {
  const artifact = path.dirname(accepted.manifestPath), source = safePath(artifact, accepted.manifest.components.source.path)
  const relative = 'plugins/campus-agent'
  if (!fs.existsSync(path.join(source, relative))) return undefined
  const input = safePath(source, relative)
  if (!fs.existsSync(path.join(input, 'scripts/verify-network.cjs'))) throw new Error('The included campus agent has no repeatable public network verification')
  const runtime = require('../delivery/runtime.cjs'), state = runtime.load('test')
  if (state?.current?.manifestSha256 !== accepted.manifestSha256) throw new Error('Agent verification requires this exact attested test deployment')
  for (const service of ['web', 'm1', 'workflow']) if (!runtime.inspect(state, service)) throw new Error('Agent verification refused an unowned module listener')
  const workspace = path.join(p.delivery, 'agent-checks', runId + '-' + crypto.randomUUID()), directory = path.join(workspace, relative)
  fs.mkdirSync(path.dirname(directory), { recursive: true })
  safePath(p.delivery, path.relative(p.delivery, path.dirname(directory)).replaceAll(path.sep, '/'))
  fs.cpSync(input, directory, { recursive: true, errorOnExist: true, force: false })
  if (hashTree(input) !== hashTree(directory)) throw new Error('Agent verification copy differs from the immutable source')
  const lock = JSON.parse(fs.readFileSync(path.join(directory, 'package-lock.json'), 'utf8'))
  for (const dependency of Object.values(lock.packages)) if (dependency.resolved && new URL(dependency.resolved).host !== 'registry.npmjs.org') throw new Error('Agent verification only installs public locked dependencies')
  const secret = runtime.secrets(state), credentials = path.join(workspace, 'bootstrap.json')
  fs.writeFileSync(credentials, JSON.stringify({ bootstrapLogin: secret.bootstrapLogin, bootstrapPassword: secret.bootstrapPassword }), { mode: 0o600 })
  p.secure(credentials)
  const npmrc = path.join(workspace, 'npmrc'), globalrc = path.join(workspace, 'npm-globalrc')
  fs.writeFileSync(npmrc, 'registry=https://registry.npmjs.org/\naudit=false\nfund=false\n'); fs.writeFileSync(globalrc, '')
  const environment = p.environment({ NPM_CONFIG_USERCONFIG: npmrc, NPM_CONFIG_GLOBALCONFIG: globalrc,
    NPM_CONFIG_CACHE: path.join(process.env.LOCALAPPDATA, 'npm-cache'), NODE_DISABLE_COLORS: '1',
    CAMPUS_API_BASE_URL: 'http://127.0.0.1:28181/api/v1', CAMPUS_AGENT_NETWORK_VERIFY: 'true', CAMPUS_AGENT_VERIFY_SECRETS: credentials })
  const run = async (args, log) => {
    const out = fs.openSync(log, 'a')
    try {
      const child = spawn(process.execPath, args, { cwd: directory, env: environment, windowsHide: true, stdio: ['ignore', out, out] })
      const code = await new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject) })
      if (code !== 0) throw new Error('Campus agent installation or real HTTP verification failed; inspect its dedicated run log')
    } finally { fs.closeSync(out) }
  }
  const log = path.join(p.delivery, 'runs', runId, 'campus-agent-network.log')
  await run([path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), 'ci', '--ignore-scripts', '--prefer-offline', '--no-audit', '--fund=false'], log)
  await run(['scripts/verify-network.cjs'], log)
  const evidence = fs.readFileSync(log, 'utf8').split(/\r?\n/).reverse().map(line => { try { return JSON.parse(line) } catch { return null } }).find(value => value?.passed === true && Array.isArray(value.checks))
  if (!evidence?.checks.length || typeof evidence.report !== 'string') throw new Error('No actual passing agent HTTP evidence was produced')
  const report = safePath(workspace, evidence.report.replaceAll('\\', '/')), value = JSON.parse(fs.readFileSync(report, 'utf8'))
  if (value.passed !== true) throw new Error('Agent HTTP report did not pass')
  const output = path.join(p.delivery, 'runs', runId, 'campus-agent-network.json')
  fs.copyFileSync(report, output)
  return { report: output, sha256: hashFile(output), tests: evidence.checks.length, sourceTreeSha256: hashTree(input) }
}
module.exports = { verifyAgent }
