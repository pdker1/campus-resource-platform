const fs = require('node:fs')
const path = require('node:path')
const p = require('./platform.cjs')
const { hashFile } = require('./artifact-integrity.cjs')
const checkout = path.join(p.delivery, 'checkouts/platform-harness')
const remote = `${p.origin}/${p.automation}/${p.repository}.git`

function gitEnvironment() {
  const empty = path.join(p.runtime, 'empty-git-config')
  if (!fs.existsSync(empty)) fs.writeFileSync(empty, '')
  const helper = path.join(p.runtime, 'askpass.cjs')
  fs.writeFileSync(helper, `const fs=require('fs');const s=JSON.parse(fs.readFileSync(${JSON.stringify(p.privateFile)},'utf8'));process.stdout.write(/username/i.test(process.argv.slice(2).join(' '))?s.automation:s.token);\n`)
  const command = path.join(p.runtime, 'askpass.cmd')
  fs.writeFileSync(command, `@echo off\r\n"${process.execPath}" "${helper}" %*\r\n`)
  return p.environment({ GIT_ASKPASS: command, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_NOSYSTEM: '1', GCM_INTERACTIVE: 'Never' })
}
function git(args, cwd = checkout) {
  if (path.resolve(cwd) !== checkout) throw new Error('Git write operations are confined to the delivery harness checkout')
  if (args[0] === 'push' && p.command('git.exe', ['remote', 'get-url', 'origin'], { cwd, env: gitEnvironment() }) !== remote) throw new Error('Refused a nonloopback push destination')
  return p.command('git.exe', args, { cwd, env: gitEnvironment() })
}
async function init() {
  const baseline = p.command('git.exe', ['rev-parse', '524ce61^{commit}'], { cwd: p.root, env: gitEnvironment() })
  fs.mkdirSync(path.dirname(checkout), { recursive: true })
  if (!fs.existsSync(checkout)) {
    p.command('git.exe', ['clone', '--no-hardlinks', '--branch', 'test', p.root, checkout], { cwd: path.dirname(checkout), env: gitEnvironment() })
    git(['config', 'user.name', 'Local Delivery Automation'])
    git(['config', 'user.email', 'delivery-automation@example.invalid'])
    git(['config', 'commit.gpgsign', 'false'])
    git(['config', 'core.hooksPath', path.join(p.runtime, 'empty-hooks')])
    git(['remote', 'rename', 'origin', 'workspace-source'])
    git(['remote', 'add', 'origin', remote])
    git(['switch', '-c', 'main', baseline])
    git(['push', '--set-upstream', 'origin', 'main'])
  }
  if (git(['rev-parse', '--show-toplevel']).replaceAll('\\', '/').toLowerCase() !== checkout.replaceAll('\\', '/').toLowerCase()) throw new Error('Refused a foreign checkout')
  await p.api(`/repos/${p.automation}/${p.repository}`, 'PATCH', { has_actions: true, has_pull_requests: true, allow_manual_merge: false, allow_rebase_update: false })
  console.log(JSON.stringify({ checkout, baselineCommit: baseline, privateRemote: remote, originalWorkspaceUntouched: true }))
}
async function probe() {
  await init()
  const branch = 'ci/platform-probe'
  const exists = p.command('git.exe', ['branch', '--list', branch], { cwd: checkout, env: gitEnvironment() })
  git(exists ? ['switch', branch] : ['switch', '-c', branch, 'main'])
  const folder = path.join(checkout, '.gitea/workflows'); fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(path.join(folder, 'platform-probe.yaml'), `name: platform-probe\non: [push]\njobs:\n  platform-probe:\n    runs-on: fudan-windows\n    defaults:\n      run:\n        shell: powershell\n    steps:\n      - uses: builtin:checkout\n      - name: Verify local native tools\n        run: |\n          git --version\n          node --version\n          java -version\n          if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }\n          Write-Output 'Local platform probe only; this is not the application test pipeline.'\n`)
  git(['add', '--', '.gitea/workflows/platform-probe.yaml'])
  if (git(['status', '--porcelain'])) git(['commit', '-m', 'ci fixture: probe local Windows runner without external actions'])
  git(['push', '--set-upstream', 'origin', branch])
  const runs = await p.api(`/repos/${p.automation}/${p.repository}/actions/runs`)
  console.log(JSON.stringify({ branch, commit: git(['rev-parse', 'HEAD']), runs: runs.data }))
}
function copyCandidate(relative, copied = []) {
  const input = path.join(p.root, relative), output = path.join(checkout, relative)
  const stat = fs.lstatSync(input)
  if (stat.isSymbolicLink()) throw new Error('Refused linked candidate input')
  if (stat.isDirectory()) {
    fs.mkdirSync(output, { recursive: true })
    for (const entry of fs.readdirSync(input)) {
      if (['node_modules', 'target', 'dist', '.run', '.git', '.tools', '__pycache__'].includes(entry) || entry.startsWith('.env') || /\.(?:py[co]|class|jar|tgz|tar\.gz)$/i.test(entry)) continue
      copyCandidate(path.join(relative, entry), copied)
    }
  } else if (stat.isFile()) { fs.mkdirSync(path.dirname(output), { recursive: true }); fs.copyFileSync(input, output); copied.push(relative.replaceAll(path.sep, '/')) }
  else throw new Error('Refused nonregular candidate input')
}
function candidateInventory(files, copied, baseline, includeDocs) {
  const isSelected = relative => files.some(input => relative === input || relative.startsWith(input + '/'))
  const readRootGit = args => p.command('git.exe', args, { cwd: p.root, env: gitEnvironment() }).split('\0').filter(Boolean)
  const changed = [...new Set([...readRootGit(['diff', '--name-only', 'HEAD', '-z']), ...readRootGit(['ls-files', '--others', '--exclude-standard', '-z'])])].sort()
  const excluded = changed.filter(file => file.startsWith('prototype/'))
  const runtimeInput = file => /(^|\/)(?:__pycache__|node_modules|target|dist|\.run|\.tools)(?:\/|$)|\.(?:py[co]|class|jar|tgz|tar\.gz)$|(^|\/)\.env[^/]*(?:$|\/)/i.test(file)
  const excludedRuntime = changed.filter(runtimeInput)
  const missing = includeDocs ? changed.filter(file => !file.startsWith('prototype/') && !runtimeInput(file) && !isSelected(file)) : []
  if (missing.length) throw new Error('Candidate input allowlist is missing current task changes: ' + missing.join(', '))
  const index = new Map(git(['ls-files', '--stage', '-z']).split('\0').filter(Boolean).map(line => {
    const match = line.match(/^\d{6} ([a-f0-9]{40}) 0\t([\s\S]+)$/)
    if (!match) throw new Error('Candidate index has an unresolved or unexpected entry')
    return [match[2], match[1]]
  }))
  const entries = copied.sort().map(file => {
    const workspaceSha256 = hashFile(path.join(p.root, file)), candidateSha256 = hashFile(path.join(checkout, file))
    if (workspaceSha256 !== candidateSha256) throw new Error('Candidate content differs from its selected workspace input: ' + file)
    if (!index.has(file)) throw new Error('A selected candidate input was not staged: ' + file)
    return { path: file, workspaceSha256, gitBlobSha1: index.get(file) }
  })
  const businessDifferences = [], checkoutByteDifferences = [], candidateBusinessChanges = []
  if (baseline === '524ce61') {
    const ignored = file => file.endsWith('/README.md') || (file.startsWith('server/src/test/') && files.includes(file)) || /(^|\/)\.env[^/]*(?:$|\/)/i.test(file) || /application-local\.(?:ya?ml|properties)$/i.test(file)
    // Compare through Git's clean conversion: the accepted source was checked out
    // with Windows CRLF rules, while some original workspace files use LF.
    const candidateChanges = git(['diff', '--name-only', baseline, '-z', '--', 'server', 'workflow', 'web']).split('\0').filter(Boolean)
    const workspaceChanges = readRootGit(['diff', '--name-only', baseline, '-z', '--', 'server', 'workflow', 'web'])
    for (const file of new Set([...candidateChanges, ...workspaceChanges].filter(file => !ignored(file)))) {
      if (files.includes(file) && candidateChanges.includes(file) && workspaceChanges.includes(file) && hashFile(path.join(p.root, file)) === hashFile(path.join(checkout, file))) candidateBusinessChanges.push(file)
      else businessDifferences.push(file)
    }
    for (const file of readRootGit(['ls-files', '-z', '--', 'server', 'workflow', 'web']).filter(file => !ignored(file))) {
      if (fs.existsSync(path.join(checkout, file)) && hashFile(path.join(p.root, file)) !== hashFile(path.join(checkout, file))) checkoutByteDifferences.push(file)
    }
  }
  if (businessDifferences.length) throw new Error('Accepted business source differs from the local business tree: ' + businessDifferences.join(', '))
  return { schemaVersion: 1, businessBaselineCommit: git(['rev-parse', baseline + '^{commit}']), sourceInputs: files,
    digestScope: 'workspaceSha256 binds copied workspace bytes before Git clean conversion; gitBlobSha1 binds exact staged/committed content available for review. CI separately records actual checkout SHA256 for each input.', entries,
    comparison: { acceptedBusinessSourceMatchesWorkspace: baseline === '524ce61' && candidateBusinessChanges.length === 0,
      candidateBusinessSourceMatchesWorkspace: baseline === '524ce61', candidateBusinessChanges,
      businessComparison: 'Git clean blob semantics against the prior accepted baseline; explicit production corrections, verification additions and Windows checkout LF/CRLF differences are separately listed', businessDifferences, checkoutByteDifferences,
      additionalRegressionFiles: files.filter(file => file.startsWith('server/src/test/')), excludedRuntimePaths: excludedRuntime, excludedWorkspacePrototypeChanges: excluded,
      excludedDescription: `The existing committed prototype remains baseline history; none of the ${excluded.length} workspace prototype changes are copied into this candidate.` } }
}
async function pipeline(argv = []) {
  await init()
  const options = {}
  for (let n = 0; n < argv.length; n += 2) {
    if (!['--branch', '--baseline', '--include-docs', '--prepare-only'].includes(argv[n]) || !argv[n + 1]) throw new Error('pipeline accepts --branch NAME --baseline 524ce61|2fdaa07 --include-docs true --prepare-only true')
    options[argv[n].slice(2)] = argv[n + 1]
  }
  const branch = options.branch || 'ci/delivery-ready', baseline = options.baseline || '524ce61'
  if (!/^(ci|codex)\/[A-Za-z0-9_-]+$/.test(branch) || !['524ce61', '2fdaa07'].includes(baseline)) throw new Error('Only isolated candidate branches and the accepted business baselines are allowed')
  const exists = git(['branch', '--list', branch])
  git(exists ? ['switch', branch] : ['switch', '-c', branch, baseline])
  const allowlist = JSON.parse(fs.readFileSync(path.join(p.root, 'deploy/ci/candidate-inputs.json'), 'utf8'))
  const files = [...allowlist.deliveryTools]
  if (baseline === '524ce61') files.push(...allowlist.modernData)
  if (options['include-docs'] === 'true') files.push(...allowlist.finalBusinessCorrections, ...allowlist.finalRegression, ...allowlist.finalDocumentationAndAgent)
  const copied = []
  for (const relative of files) copyCandidate(relative, copied)
  git(['add', '--', ...files])
  fs.mkdirSync(path.join(checkout, '.gitea/workflows'), { recursive: true })
  fs.copyFileSync(path.join(p.root, '.gitea/workflows/delivery-ci.yaml'), path.join(checkout, '.gitea/workflows/delivery-ci.yaml'))
  fs.mkdirSync(path.join(checkout, '.delivery'), { recursive: true })
  const inventory = candidateInventory(files, copied, baseline, options['include-docs'] === 'true')
  fs.writeFileSync(path.join(checkout, '.delivery/business-baseline.json'), JSON.stringify({ commit: git(['rev-parse', baseline + '^{commit}']),
    productionChanges: inventory.comparison.candidateBusinessChanges,
    scope: 'Prior accepted business/schema baseline. Explicit production corrections, delivery tools, tests, documentation and agent belong to this candidate; no automated human acceptance.' }, null, 2))
  fs.writeFileSync(path.join(checkout, '.delivery/candidate-inputs.json'), JSON.stringify(inventory, null, 2))
  fs.mkdirSync(path.join(p.delivery, 'evidence'), { recursive: true })
  fs.writeFileSync(path.join(p.delivery, 'evidence/candidate-input-inventory.json'), JSON.stringify(inventory, null, 2))
  git(['add', '--', ...files, '.delivery/business-baseline.json', '.delivery/candidate-inputs.json'])
  const staged = git(['diff', '--cached', '--name-only', '-z']).split('\0').filter(Boolean)
  if (staged.some(file => /^(prototype|\.run|\.tools|\.git)\//.test(file) || /(^|\/)(?:node_modules|target|dist|__pycache__)(?:\/|$)|\.(?:py[co]|class|jar|tgz|tar\.gz)$|(^|\/)\.env[^/]*(?:$|\/)/i.test(file))) throw new Error('Runtime, secret or prototype changes entered the candidate')
  if (options['prepare-only'] === 'true') return console.log(JSON.stringify({ branch, checkout, preparedOnly: true, stagedFiles: staged.length,
    copiedFiles: inventory.entries.length, candidateProductionChanges: inventory.comparison.candidateBusinessChanges,
    originalWorkspaceIndexUntouched: true, committed: false, pushed: false }))
  if (git(['status', '--porcelain'])) {
    const message = path.join(p.runtime, 'candidate-commit-message.txt')
    fs.writeFileSync(message, `ci: prepare a complete reviewable local delivery candidate\n\nUse prior accepted business/schema baseline ${git(['rev-parse', baseline + '^{commit}'])}.\nExplicit candidate production corrections: ${inventory.comparison.candidateBusinessChanges.join(', ') || 'none'}.\nSnapshot native Gitea CI, active-job deployment gates, immutable artifacts, database evolution and isolated release tools.\n${options['include-docs'] === 'true' ? 'Include module documentation, API/link checks, additional Java regression and installable campus agent with actual HTTP verification.' : 'This focused candidate records delivery tool changes; the final documentation/agent candidate remains separate.'}\n\nValidation before this candidate: CI policy/concurrency and file-boundary tests pass; native verify and isolated deployment/HTTP checks must run on this exact commit.\nHuman review and production approval are pending; automation has not impersonated either.\n`)
    git(['commit', '--file', message])
  }
  git(['push', '--set-upstream', 'origin', branch])
  console.log(JSON.stringify({ branch, commit: git(['rev-parse', 'HEAD']), candidateOnly: true, automaticHumanApproval: false }))
}
if (require.main === module) (async () => {
  if (process.argv[2] === 'committed' && process.argv.length === 5 && process.argv[3] === '--source-commit') {
    const candidate = require('./committed-source.cjs').prepare(p.root, process.argv[4], path.join(p.delivery, 'checkouts'))
    return console.log(JSON.stringify(candidate))
  }
  if (process.argv[2] === 'init') return init()
  if (process.argv[2] === 'probe') return probe()
  if (process.argv[2] === 'pipeline') return pipeline(process.argv.slice(3))
  throw new Error('Usage: repository.cjs committed --source-commit SHA | init | probe | pipeline [options]')
})().catch(error => { console.error(error.message); process.exitCode = 1 })
module.exports = { checkout, remote, gitEnvironment, git, init, pipeline }
