const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { spawn, spawnSync } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')
const { hashFile } = require('./artifact-integrity.cjs')

const root = path.resolve(__dirname, '../..')
const delivery = path.join(root, '.run/engineering-delivery')
const runtime = path.join(delivery, 'platform')
const privateFile = path.join(delivery, 'secrets/platform.json')
const config = path.join(runtime, 'custom/conf/app.ini')
const runnerConfig = path.join(runtime, 'runner/config.yaml')
const tools = path.join(root, '.tools/delivery-platform')
const gitea = path.join(tools, 'gitea.exe')
const runner = path.join(tools, 'gitea-runner.exe')
const origin = 'http://127.0.0.1:33000'
const repository = 'course-delivery'
const automation = 'delivery-automation'
const reviewer = 'delivery-reviewer'

function environment(extra = {}) {
  const allowed = new Set(['SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'SYSTEMDRIVE', 'OS', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE'])
  return Object.assign(Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toUpperCase()))), extra)
}
function command(executable, args, options = {}) {
  const result = spawnSync(executable, args, { cwd: runtime, env: environment(), windowsHide: true, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, ...options })
  if (result.error || result.status !== 0) {
    const errorLog = path.join(runtime, 'last-command-error.log')
    fs.writeFileSync(errorLog, (result.stderr || '') + (result.stdout || ''))
    throw new Error(`${path.basename(executable)} failed; inspect the private ${path.basename(errorLog)}`)
  }
  return result.stdout.trim()
}
function ps(script) { return command('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]) }
function processInfo(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) throw new Error('Invalid registered process')
  const raw = ps(`$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'; if($p){[pscustomobject]@{pid=$p.ProcessId;exe=$p.ExecutablePath;start=$p.CreationDate.ToFileTimeUtc().ToString();command=$p.CommandLine}|ConvertTo-Json -Compress}`)
  return raw ? JSON.parse(raw) : null
}
function listeners(port = 33000) {
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error('Invalid platform port')
  const raw = ps(`$x=@(Get-NetTCPConnection -State Listen -LocalPort ${port} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique); ConvertTo-Json -Compress -InputObject $x`)
  return raw ? JSON.parse(raw) : []
}
function secure(file) {
  const sid = ps('[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value')
  command('icacls.exe', [file, '/inheritance:r', '/grant:r', `*${sid}:(F)`])
}
function save(state) {
  fs.mkdirSync(path.dirname(privateFile), { recursive: true })
  fs.writeFileSync(privateFile, JSON.stringify(state, null, 2), { mode: 0o600 }); secure(privateFile)
}
function state() {
  const value = JSON.parse(fs.readFileSync(privateFile, 'utf8'))
  if (value.runtime !== runtime || value.origin !== origin || !/^[a-f0-9]{48}$/.test(value.instanceId)) throw new Error('Refused a foreign platform manifest')
  return value
}
function owned(s, name) {
  const registered = s.processes[name]
  if (!registered) return null
  const actual = processInfo(registered.pid)
  if (!actual) return null
  if (actual.start !== registered.start || path.resolve(actual.exe).toLowerCase() !== path.resolve(registered.exe).toLowerCase() || !actual.command.toLowerCase().includes(runtime.toLowerCase())) throw new Error(`Refused unowned ${name} process`)
  return actual
}
function checkPort(s) {
  const pids = listeners()
  if (!pids.length) return false
  const process = owned(s, 'gitea')
  if (!process || pids.some(pid => pid !== process.pid)) throw new Error('Port 33000 belongs to an unknown listener')
  return true
}
async function launch(s, name, executable, args, cwd, extra = {}) {
  const out = fs.openSync(path.join(runtime, `${name}.stdout.log`), 'a')
  const err = fs.openSync(path.join(runtime, `${name}.stderr.log`), 'a')
  let child
  try {
    child = spawn(executable, args, { cwd, env: environment(extra), windowsHide: true, detached: true, stdio: ['ignore', out, err] })
    await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject) })
  } finally { fs.closeSync(out); fs.closeSync(err) }
  await delay(250)
  const current = processInfo(child.pid)
  if (!current) throw new Error(`${name} exited during startup; inspect private logs`)
  s.processes[name] = { pid: current.pid, exe: current.exe, start: current.start }
  save(s); child.unref()
}
async function api(endpoint, method = 'GET', body, options = {}) {
  const s = state()
  const response = await fetch(origin + '/api/v1' + endpoint, { method, headers: { Authorization: `token ${s.token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(options.timeoutMs || 30000) })
  const text = await response.text()
  if (!response.ok && !options.accept?.includes(response.status)) throw new Error(`Local Gitea ${method} ${endpoint} returned ${response.status}`)
  return { status: response.status, data: text ? JSON.parse(text) : null }
}
function giteaCommand(args) { return command(gitea, ['--work-path', runtime, '--config', config, ...args]) }

async function up() {
  fs.mkdirSync(path.join(runtime, 'custom/conf'), { recursive: true }); fs.mkdirSync(path.join(runtime, 'runner'), { recursive: true })
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'deploy/ci/platform-tools.lock.json'), 'utf8'))
  if (hashFile(gitea) !== lock.gitea.sha256 || hashFile(runner) !== lock.runner.sha256) throw new Error('Official platform binary checksum mismatch')
  let s
  if (fs.existsSync(privateFile)) { s = state(); checkPort(s) }
  else {
    if (listeners().length) throw new Error('Refused unknown existing listener on 33000')
    s = { instanceId: crypto.randomBytes(24).toString('hex'), runtime, origin, repository, automation, reviewer, automationPassword: crypto.randomBytes(24).toString('hex'), reviewerPassword: crypto.randomBytes(24).toString('hex'), processes: {} }
    const iniPath = x => x.replaceAll('\\', '/')
    const ini = `APP_NAME = Fudan Local Delivery\nRUN_USER = ${process.env.USERNAME}\nRUN_MODE = prod\n\n[server]\nHTTP_ADDR = 127.0.0.1\nHTTP_PORT = 33000\nROOT_URL = ${origin}/\nDOMAIN = 127.0.0.1\nDISABLE_SSH = true\nSTART_SSH_SERVER = false\nOFFLINE_MODE = true\nAPP_DATA_PATH = ${iniPath(path.join(runtime, 'data'))}\n\n[database]\nDB_TYPE = sqlite3\nPATH = ${iniPath(path.join(runtime, 'gitea.db'))}\n\n[repository]\nROOT = ${iniPath(path.join(runtime, 'repositories'))}\nDEFAULT_PRIVATE = private\n\n[security]\nINSTALL_LOCK = true\nSECRET_KEY = ${crypto.randomBytes(32).toString('hex')}\nINTERNAL_TOKEN = ${crypto.randomBytes(48).toString('hex')}\n\n[service]\nDISABLE_REGISTRATION = true\nREQUIRE_SIGNIN_VIEW = true\nDEFAULT_KEEP_EMAIL_PRIVATE = true\n\n[mailer]\nENABLED = false\n\n[picture]\nDISABLE_GRAVATAR = true\nENABLE_FEDERATED_AVATAR = false\n\n[actions]\nENABLED = true\n\n[log]\nMODE = file\nLEVEL = Info\nROOT_PATH = ${iniPath(path.join(runtime, 'log'))}\n`
    fs.writeFileSync(config, ini, { mode: 0o600 }); secure(config); save(s)
  }
  if (!s.token) {
    giteaCommand(['migrate'])
    const users = giteaCommand(['admin', 'user', 'list'])
    if (!users.includes(automation)) giteaCommand(['admin', 'user', 'create', '--username', automation, '--user-type', 'Bot', '--email', 'delivery-automation@example.invalid'])
    if (!users.includes(reviewer)) giteaCommand(['admin', 'user', 'create', '--username', reviewer, '--password', s.reviewerPassword, '--email', 'delivery-reviewer@example.invalid', '--admin', '--must-change-password=false'])
    const output = giteaCommand(['admin', 'user', 'generate-access-token', '--username', automation, '--token-name', 'local-delivery-controller', '--raw', '--scopes', 'all'])
    const tokens = output.match(/\b[a-f0-9]{40}\b/g)
    if (!tokens?.length) throw new Error('Local Gitea token generation did not return a token')
    s.token = tokens[tokens.length - 1]; save(s)
    const keyPath = path.join(delivery, 'secrets/attestation-key.hex')
    if (!fs.existsSync(keyPath)) { fs.writeFileSync(keyPath, crypto.randomBytes(32).toString('hex'), { mode: 0o600 }); secure(keyPath) }
  }
  if (!checkPort(s)) await launch(s, 'gitea', gitea, ['--work-path', runtime, '--config', config, 'web'], runtime)
  for (let n = 0; n < 60; n++) { try { if ((await fetch(origin + '/api/healthz', { signal: AbortSignal.timeout(1000) })).ok) break } catch {} await delay(500); if (n === 59) throw new Error('Local Gitea did not become healthy') }
  const repo = await api(`/repos/${automation}/${repository}`, 'GET', undefined, { accept: [404] })
  if (repo.status === 404) await api('/user/repos', 'POST', { name: repository, private: true, auto_init: false, default_branch: 'main', description: 'Local-only course delivery verification. Automation is not human review.' })
  await api(`/repos/${automation}/${repository}/collaborators/${reviewer}`, 'PUT', { permission: 'write' })
  if (!fs.existsSync(runnerConfig)) command(runner, ['config', 'init', '--config', runnerConfig])
    for (const [key, value] of Object.entries({ 'runner.capacity': '1', 'runner.timeout': '60m', 'runner.labels': 'fudan-windows:host', 'runner.envs.DELIVERY_CONTROL_ROOT': root, 'runner.envs.JAVA_HOME': 'C:/Program Files/Java/jdk-1.8', 'host.workdir_parent': path.join(runtime, 'workspaces'), 'cache.enabled': 'false' })) command(runner, ['config', 'set', '--config', runnerConfig, key, value])
  if (!fs.existsSync(path.join(runtime, 'runner/.runner'))) {
    const tokenOutput = giteaCommand(['actions', 'generate-runner-token', '--scope', automation + '/' + repository])
    const match = tokenOutput.match(/\b[A-Za-z0-9]{40}\b/g)
    if (!match?.length) throw new Error('Runner registration token is missing')
    const tokenFile = path.join(runtime, 'runner/registration-token.txt'); fs.writeFileSync(tokenFile, match[match.length - 1], { mode: 0o600 }); secure(tokenFile)
    command(runner, ['--config', runnerConfig, 'register', '--no-interactive', '--instance', origin, '--token-file', tokenFile, '--name', 'fudan-local-windows', '--labels', 'fudan-windows:host'], { cwd: path.join(runtime, 'runner') })
    fs.unlinkSync(tokenFile)
  }
  if (!owned(s, 'runner')) await launch(s, 'runner', runner, ['--config', runnerConfig, 'daemon'], path.join(runtime, 'runner'))
  await reviewerAccess()
  console.log(JSON.stringify({ origin, repository: `${origin}/${automation}/${repository}`, reviewerInstructions: '.run/engineering-delivery/reviewer/README.md', runnerCapacity: 1, localOnly: true }))
}
async function status() {
  const s = state(); const running = checkPort(s)
  console.log(JSON.stringify({ origin, giteaOwned: running, runnerOwned: Boolean(owned(s, 'runner')), repository: `${origin}/${automation}/${repository}`, reviewerInstructions: '.run/engineering-delivery/reviewer/README.md' }))
}
async function reviewerAccess() {
  const s = state(), directory = path.join(delivery, 'reviewer'), loginFile = path.join(directory, 'login.json')
  fs.mkdirSync(directory, { recursive: true })
  if (fs.lstatSync(directory).isSymbolicLink()) throw new Error('Refused linked reviewer directory')
  const pullRequestUrl = `${origin}/${automation}/${repository}/pulls/1`
  fs.writeFileSync(loginFile, JSON.stringify({ origin, username: reviewer, password: s.reviewerPassword, pullRequestUrl }, null, 2), { mode: 0o600 }); secure(loginFile)
  const instructions = `# 本机真人评审登录\n\n仅本人需要登录时，在本机打开同目录 login.json，使用其中 username/password 登录 ${origin}/user/login。\n\n待审PR：${pullRequestUrl}\n\n该文件只含真人登录资料，不含Bot token或制品签章密钥；不要打开或分享总 secrets/platform.json。\n\n本轮自动化没有使用该账号登录、批准或合并。请本人核对差异和两项必需CI，再决定是否把草稿标为可评审及批准；生产发布仍有单独交互批准，PR批准不代替生产审批。\n\n本机同Windows身份不提供不可信PR强隔离。文件不可提交或复制到MR／作业环境。\n`
  fs.writeFileSync(path.join(directory, 'README.md'), instructions); secure(path.join(directory, 'README.md'))
  console.log(JSON.stringify({ reviewerLoginFile: path.relative(root, loginFile), instructions: path.relative(root, path.join(directory, 'README.md')), pullRequestUrl, automaticLoginOrApproval: false }))
}
async function auditAccess() {
  const ini = fs.readFileSync(config, 'utf8')
  const setting = (section, key) => {
    const body = ini.split(new RegExp('\\[' + section + '\\]', 'i'))[1]?.split(/\r?\n\s*\[/)[0] || ''
    return body.match(new RegExp('^' + key + '\\s*=\\s*(.*?)\\s*$', 'mi'))?.[1]
  }
  const prefix = `/repos/${automation}/${repository}`
  const [repo, collaborators, forks, anonymous, registration] = await Promise.all([
    api(prefix), api(prefix + '/collaborators'), api(prefix + '/forks'),
    fetch(origin + '/api/v1' + prefix, { redirect: 'manual' }), fetch(origin + '/user/sign_up', { redirect: 'manual' }),
  ])
  const disabled = setting('service', 'DISABLE_REGISTRATION')?.toLowerCase() === 'true'
  const registrationBody = await registration.text()
  if (!repo.data.private || !disabled || anonymous.status < 400 || collaborators.data.some(user => user.login !== reviewer)) throw new Error('The platform no longer matches the private trusted single-user model')
  const evidence = { recordedAt: new Date().toISOString(), origin, privateRepository: repo.data.private, registrationDisabledInActiveConfig: disabled,
    signInRequiredInConfig: setting('service', 'REQUIRE_SIGNIN_VIEW'), registrationPageHttpStatus: registration.status,
    registrationDisabledMessagePresent: /registration is disabled|register.{0,30}disabled|注册.{0,15}(关闭|禁用)/i.test(registrationBody),
    anonymousRepositoryApiHttpStatus: anonymous.status, owner: repo.data.owner.login, collaborators: collaborators.data.map(user => user.login), forkCount: forks.data.length,
    globallyDisabledForking: false, foreignForkExecutionTested: false,
    sourcePolicy: 'Current workflow skips foreign-fork PRs and the controller refuses their source; PR-editable YAML is not a hostile-code isolation boundary.',
    sharedWindowsIdentity: true, untrustedPullRequestsSupported: false,
    externalCollaborationRequires: ['A separate low-privilege runner OS identity or disposable VM with no access to controller, reviewer or signing files', 'Controller/signing and human approval identities with explicit separate read/write ACLs', 'A repository-side approval policy for fork workflows, confirmed before enabling any untrusted source'] }
  fs.mkdirSync(path.join(delivery, 'evidence'), { recursive: true })
  fs.writeFileSync(path.join(delivery, 'evidence/platform-access-model.json'), JSON.stringify(evidence, null, 2))
  console.log(JSON.stringify(evidence))
}
async function down() {
  const s = state(); checkPort(s)
  const processes = ['controller', 'runner', 'gitea'].map(name => ({ name, process: owned(s, name) }))
  for (const p of processes) if (p.process) ps(`Stop-Process -Id ${p.process.pid} -ErrorAction Stop`)
  console.log('Stopped only the registered local Git platform and runner; all data retained.')
}
if (require.main === module) ({ up, status, down, 'reviewer-access': reviewerAccess, 'audit-access': auditAccess }[process.argv[2]] || (() => { throw new Error('Usage: node scripts/ci/platform.cjs up|status|down|reviewer-access|audit-access') }))().catch(error => { console.error(error.message); process.exitCode = 1 })
module.exports = { root, delivery, runtime, privateFile, origin, repository, automation, reviewer, environment, command, state, api, up, status, processInfo, save, owned, launch, listeners, secure }
