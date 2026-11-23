const fs = require('node:fs')
const path = require('node:path')
const p = require('./platform.cjs')
const r = require('./repository.cjs')
const checks = ['delivery-ci / verify (pull_request)', 'delivery-ci / deploy-test (pull_request)']
const prefix = `/repos/${p.automation}/${p.repository}`
const gateBranch = 'codex/ci-gate-demonstration'

async function protection(branch, human) {
  const payload = { rule_name: branch, enable_push: false, enable_force_push: false, enable_status_check: true,
    status_check_contexts: checks, required_approvals: human ? 1 : 0,
    enable_approvals_whitelist: human, approvals_whitelist_username: human ? [p.reviewer] : [],
    dismiss_stale_approvals: true, block_on_rejected_reviews: true, block_on_outdated_branch: true, block_admin_merge_override: true, enable_bypass_allowlist: false }
  const existing = await p.api(prefix + '/branch_protections')
  const found = existing.data.find(x => x.rule_name === branch || x.branch_name === branch)
  await p.api(prefix + '/branch_protections' + (found ? '/' + encodeURIComponent(branch) : ''), found ? 'PATCH' : 'POST', payload)
}
async function configure() {
  await r.init()
  const exists = r.git(['branch', '--list', gateBranch])
  if (!exists) { r.git(['branch', gateBranch, 'main']); r.git(['push', 'origin', gateBranch]) }
  await protection('main', true); await protection(gateBranch, false)
  const record = { recordedAt: new Date().toISOString(), main: { branch: 'main', humanApprovals: 1, reviewer: p.reviewer, administratorBypass: false, requiredChecks: checks },
    technicalGateOnly: { branch: gateBranch, humanApprovals: 0, description: 'Isolated CI-failure enforcement experiment; never presented as a human review.', requiredChecks: checks } }
  fs.mkdirSync(path.join(p.delivery, 'evidence'), { recursive: true }); fs.writeFileSync(path.join(p.delivery, 'evidence/branch-protection.json'), JSON.stringify(record, null, 2))
  const readback = await p.api(prefix + '/branch_protections')
  const actual = readback.data.filter(rule => ['main', gateBranch].includes(rule.rule_name)).map(rule => ({ branch: rule.rule_name,
    requiredApprovals: rule.required_approvals, requiredChecks: rule.status_check_contexts, statusChecksEnabled: rule.enable_status_check,
    administratorBypassBlocked: rule.block_admin_merge_override, staleApprovalsDismissed: rule.dismiss_stale_approvals,
    rejectedReviewsBlock: rule.block_on_rejected_reviews, outdatedBranchesBlock: rule.block_on_outdated_branch }))
  if (actual.length !== 2 || actual.some(rule => !rule.statusChecksEnabled || !rule.administratorBypassBlocked || checks.some(check => !rule.requiredChecks.includes(check)))) throw new Error('The platform did not preserve both required verification and deployment checks')
  fs.writeFileSync(path.join(p.delivery, 'evidence/branch-protection-readback.json'), JSON.stringify({ recordedAt: new Date().toISOString(), actual }, null, 2))
  console.log(JSON.stringify(record))
}
async function open(head, base, title, body) {
  const prs = await p.api(prefix + '/pulls?state=open')
  const existing = prs.data.find(x => x.head.ref === head && x.base.ref === base)
  const data = existing || (await p.api(prefix + '/pulls', 'POST', { head, base, title, body }, { timeoutMs: 120000 })).data
  return { number: data.number, url: data.html_url, head: data.head.sha, base, draft: data.draft === true }
}
async function candidates() {
  await configure()
  const main = await open('ci/delivery-ready', 'main', '[WIP] Delivery pipeline candidate awaiting real human review', 'Automation created this concrete local-only candidate. No human approval has been submitted or simulated. Main requires the real reviewer account and passing native CI checks. Production also requires a separate interactive release approval. Business baseline: 524ce61.')
  const technical = { branch: gateBranch, humanApprovals: 0, description: 'Only the failing fixture needs a PR here; avoid duplicate positive builds.' }
  fs.writeFileSync(path.join(p.delivery, 'evidence/candidate-pull-requests.json'), JSON.stringify({ main, technical, humanApprovalGranted: false }, null, 2))
  console.log(JSON.stringify({ main, technical, humanApprovalGranted: false }))
}
async function failure() {
  await configure()
  const branch = 'codex/ci-intentional-password-regression'
  const exists = r.git(['branch', '--list', branch]); r.git(exists ? ['switch', branch] : ['switch', '-c', branch, 'ci/delivery-ready'])
  const file = path.join(r.checkout, 'server/src/main/java/com/fudan/reservation/security/PasswordHasher.java')
  let source = fs.readFileSync(file, 'utf8')
  if (!source.includes('return salt.length == 15 && expected.length == 32')) {
    if (source.split('return salt.length == 16 && expected.length == 32').length !== 2) throw new Error('Password regression fixture no longer matches its expected baseline')
    source = source.replace('return salt.length == 16 && expected.length == 32', 'return salt.length == 15 && expected.length == 32')
    fs.writeFileSync(file, source)
  }
  fs.copyFileSync(path.join(p.root, '.gitea/workflows/delivery-ci.yaml'), path.join(r.checkout, '.gitea/workflows/delivery-ci.yaml'))
  r.git(['add', '--', 'server/src/main/java/com/fudan/reservation/security/PasswordHasher.java', '.gitea/workflows/delivery-ci.yaml'])
  if (r.git(['status', '--porcelain'])) r.git(['commit', '-m', 'ci failure fixture: break valid password verification only in isolated demonstration'])
  r.git(['push', '--set-upstream', 'origin', branch])
  const pr = await open(branch, gateBranch, 'Intentional behavioral regression: CI must reject merge and deployment', 'This local-only fixture deliberately breaks real password verification. Existing PasswordHasherTest must fail; it is not an artificial exit-code check. No product change or human approval is claimed. The isolated target has no review requirement so a rejected merge demonstrates the CI gate itself.')
  fs.writeFileSync(path.join(p.delivery, 'evidence/failing-pull-request.json'), JSON.stringify({ ...pr, fixture: 'salt length 16 -> 15 in real password verification', productWorkspaceChanged: false }, null, 2))
  console.log(JSON.stringify(pr))
}
async function prove() {
  const record = JSON.parse(fs.readFileSync(path.join(p.delivery, 'evidence/failing-pull-request.json'), 'utf8'))
  const status = await p.api(prefix + '/commits/' + record.head + '/status')
  const verify = status.data.statuses.find(s => s.context === checks[0])
  const deploy = status.data.statuses.find(s => s.context === checks[1])
  if (!verify || verify.status !== 'failure') throw new Error('The real pull-request verification job has not failed yet')
  if (deploy?.status === 'success') throw new Error('A failed verification unexpectedly deployed')
  const merge = await p.api(prefix + '/pulls/' + record.number + '/merge', 'POST', { Do: 'merge', head_commit_id: record.head }, { accept: [405, 409, 403] })
  if (merge.status < 400) throw new Error('FAILED: the protected technical branch accepted a failing merge')
  const evidence = { checkedAt: new Date().toISOString(), pullRequest: record.url, sourceCommit: record.head, verifyContext: verify.context, verifyState: verify.status,
    deploymentState: deploy?.status || 'not run', mergeHttpStatus: merge.status, mergeReason: merge.data,
    genuineHumanReviewStillPendingOnMain: true, technicalBranchHasNoHumanApprovalRequirement: true }
  fs.writeFileSync(path.join(p.delivery, 'evidence/failed-ci-gates.json'), JSON.stringify(evidence, null, 2)); console.log(JSON.stringify(evidence))
}
if (require.main === module) (async () => { const action = { configure, candidates, failure, prove }[process.argv[2]]; if (!action) throw new Error('Usage: gates.cjs configure|candidates|failure|prove'); return action() })().catch(error => { console.error(error.message); process.exitCode = 1 })
module.exports = { protection, checks, gateBranch }
