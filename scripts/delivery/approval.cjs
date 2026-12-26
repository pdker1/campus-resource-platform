const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const readline = require('node:readline/promises')
const runtime = require('./runtime.cjs')
const keyPath = path.join(runtime.root, 'secrets/production-approval-key.hex')
function signature(value) {
  const key = fs.readFileSync(keyPath, 'utf8').trim()
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error('Invalid local human approval key')
  return crypto.createHmac('sha256', Buffer.from(key, 'hex')).update(JSON.stringify(value)).digest('hex')
}
async function approve(verified, tag, action) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('Production approval requires a human interactive terminal; CI cannot approve')
  if (!['deploy', 'rollback', 'stop'].includes(action)) throw Error('Invalid approval action')
  const phrase = `APPROVE production ${action} ${tag} ${verified.manifestSha256}`
  console.log(`Production request: ${action}; tag ${tag}; commit ${verified.manifest.sourceCommit}.\nType exactly:\n${phrase}`)
  const input = readline.createInterface({ input: process.stdin, output: process.stdout })
  let answer
  try { answer = await input.question('Human approval: ') } finally { input.close() }
  if (answer !== phrase) throw Error('Production was not approved')
  if (!fs.existsSync(keyPath)) { fs.mkdirSync(path.dirname(keyPath), { recursive: true }); fs.writeFileSync(keyPath, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' }) }
  const payload = { schemaVersion: 1, environment: 'production', action, tag, manifestSha256: verified.manifestSha256,
    sourceCommit: verified.manifest.sourceCommit, actor: { kind: 'HUMAN_INTERACTIVE', localUser: process.env.USERNAME || process.env.USER || 'local-operator' },
    approvedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 3600000).toISOString(), nonce: crypto.randomUUID() }
  const file = path.join(runtime.root, 'approvals/production', payload.nonce + '.json')
  runtime.write(file, { payload, signature: signature(payload) }); return file
}
function validate(file, verified, tag, action) {
  if (!file) throw Error('Production requires a separately recorded human approval')
  file = runtime.confined(path.join(runtime.root, 'approvals/production'), path.resolve(file))
  const record = JSON.parse(fs.readFileSync(file, 'utf8')), p = record.payload
  if (!p || p.environment !== 'production' || p.action !== action || p.tag !== tag || p.manifestSha256 !== verified.manifestSha256
    || p.sourceCommit !== verified.manifest.sourceCommit || p.actor?.kind !== 'HUMAN_INTERACTIVE' || !(Date.parse(p.expiresAt) > Date.now())
    || !/^[a-f0-9]{64}$/.test(record.signature || '') || !crypto.timingSafeEqual(Buffer.from(record.signature, 'hex'), Buffer.from(signature(p), 'hex'))) throw Error('Human approval does not match this production action')
  const ledger = path.join(runtime.root, 'approvals/consumed', p.nonce + '.json')
  if (fs.existsSync(ledger)) throw Error('Human approval was already consumed')
  return { payload: p, ledger }
}
function consume(approval) { if (approval) { fs.mkdirSync(path.dirname(approval.ledger), { recursive: true }); fs.writeFileSync(approval.ledger, JSON.stringify({ consumedAt: new Date().toISOString(), action: approval.payload.action }), { flag: 'wx', mode: 0o600 }) } }
module.exports = { approve, validate, consume }
