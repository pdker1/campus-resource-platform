const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { execFileSync } = require('node:child_process')
const p = require('./platform.cjs')
const { safePath } = require('./artifact-integrity.cjs')
const { forbiddenSourcePath } = require('../delivery/artifact.cjs')

function git(source, args, input, encoding = 'utf8') {
  return execFileSync('git', args, { cwd: source, input, encoding, windowsHide: true,
    env: p.environment({ GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: 'NUL', GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0' }),
    maxBuffer: 128 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] })
}

function requireCommit(source, commit) {
  if (!/^[0-9a-f]{40}$/.test(commit) || git(source, ['cat-file', '-t', commit]).trim() !== 'commit') {
    throw Error('Select a full 40-character Git commit SHA')
  }
}

function prepare(source, commit, parent) {
  requireCommit(source, commit)
  fs.mkdirSync(parent, { recursive: true })
  const checkout = fs.mkdtempSync(path.join(parent, 'committed-'))
  git(checkout, ['clone', '--local', '--no-hardlinks', '--no-checkout', '--no-tags', '--config', 'core.autocrlf=false', '--', source, '.'])
  git(checkout, ['-c', 'core.hooksPath=NUL', 'checkout', '--detach', commit])
  git(checkout, ['remote', 'remove', 'origin'])
  if (git(checkout, ['rev-parse', 'HEAD']).trim() !== commit) throw Error('Unexpected candidate checkout')
  return { checkout, sourceCommit: commit }
}

function inputEntries(source, commit) {
  const records = git(source, ['ls-tree', '-rz', commit]).split('\0').filter(Boolean)
  const entries = []
  for (const record of records) {
    const separator = record.indexOf('\t')
    const header = record.slice(0, separator), file = record.slice(separator + 1)
    if (file.startsWith('prototype/') || forbiddenSourcePath(file) || /(^|\/)__pycache__\/|\.(?:py[co]|class|jar|tgz|tar\.gz)$/i.test(file)) continue
    const match = /^(?:100644|100755) blob ([a-f0-9]{40})$/.exec(header)
    if (!match || /[\r\n]/.test(file)) throw Error('Unsupported candidate tree entry: ' + file)
    entries.push({ path: file, gitBlobSha1: match[1] })
  }
  if (!entries.length) throw Error('The selected commit has no build inputs')
  return entries
}

function snapshot(source, commit, destinations) {
  requireCommit(source, commit)
  if (git(source, ['rev-parse', 'HEAD']).trim() !== commit) throw Error('The candidate checkout does not match the selected commit')
  const entries = inputEntries(source, commit)
  // Git applies checkout-specific clean filters, including the native CRLF policy.
  // Build bytes themselves come directly from the selected tree's binary blobs.
  for (const entry of entries) safePath(source, entry.path)
  const checked = git(source, ['hash-object', '--stdin-paths'], entries.map(entry => JSON.stringify(entry.path)).join('\n') + '\n').trimEnd().split(/\r?\n/)
  const data = git(source, ['cat-file', '--batch'], entries.map(entry => entry.gitBlobSha1).join('\n') + '\n', null)
  let offset = 0
  for (const [i, entry] of entries.entries()) {
    if (checked[i] !== entry.gitBlobSha1) throw Error('Checkout differs from the selected Git blob: ' + entry.path)
    const newline = data.indexOf(10, offset)
    const [oid, type, length] = data.toString('ascii', offset, newline).split(' ')
    const end = newline + 1 + Number(length)
    if (oid !== entry.gitBlobSha1 || type !== 'blob' || !/^\d+$/.test(length) || data[end] !== 10) throw Error('Invalid candidate blob response')
    const bytes = data.subarray(newline + 1, end)
    offset = end + 1
    entry.buildSha256 = crypto.createHash('sha256').update(bytes).digest('hex')
    for (const directory of destinations) {
      const file = path.join(directory, entry.path)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, bytes, { flag: 'wx' })
    }
  }
  return { schemaVersion: 2, sourceCommit: commit, tree: git(source, ['rev-parse', commit + '^{tree}']).trim(), entries }
}

module.exports = { prepare, snapshot }
