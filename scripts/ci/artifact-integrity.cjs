const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

function hashFile(file) {
  if (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink()) throw new Error('Artifact must be a regular file')
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function safePath(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || relative.includes('\\') || relative.split('/').some(p => !p || p === '.' || p === '..')) throw new Error('Artifact path must be relative POSIX without traversal')
  const base = fs.realpathSync(root)
  let current = base
  for (const part of relative.split('/')) {
    current = path.join(current, part)
    if (fs.lstatSync(current).isSymbolicLink()) throw new Error('Artifact links are not accepted')
  }
  const resolved = fs.realpathSync(current)
  if (!resolved.startsWith(base + path.sep)) throw new Error('Artifact escaped its root')
  return resolved
}

function hashTree(directory) {
  if (fs.lstatSync(directory).isSymbolicLink() || !fs.lstatSync(directory).isDirectory()) throw new Error('Artifact tree must be a real directory')
  const files = []
  function visit(current, prefix = '') {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name)
      const relative = prefix + entry.name
      if (fs.lstatSync(file).isSymbolicLink()) throw new Error('Artifact links are not accepted')
      if (entry.isDirectory()) visit(file, relative + '/')
      else if (entry.isFile()) files.push(relative)
      else throw new Error('Artifact contains a nonregular entry')
    }
  }
  visit(directory)
  const digest = crypto.createHash('sha256')
  for (const relative of files.sort()) {
    digest.update(relative, 'utf8'); digest.update('\0'); digest.update(fs.readFileSync(path.join(directory, ...relative.split('/')))); digest.update('\0')
  }
  return digest.digest('hex')
}

function attestationPayload(a) {
  if (a.schemaVersion !== 1 || !/^[a-f0-9]{64}$/.test(a.manifestSha256) || !/^[a-f0-9]{40}$/.test(a.sourceCommit) || !/^[a-f0-9]{40}$/.test(a.pipelineCommit) || typeof a.runId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(a.runId) || a.verificationPassed !== true || !['test', 'production-rehearsal', 'production'].includes(a.purpose)) throw new Error('Invalid attestation fields')
  return JSON.stringify({ schemaVersion: 1, manifestSha256: a.manifestSha256, sourceCommit: a.sourceCommit,
    pipelineCommit: a.pipelineCommit, runId: a.runId, verificationPassed: true, purpose: a.purpose })
}

module.exports = { hashFile, hashTree, safePath, attestationPayload }
