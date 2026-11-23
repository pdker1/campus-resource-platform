const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const runtime = require('./runtime.cjs')
const { hashTree, attestationPayload } = require('../ci/artifact-integrity.cjs')
const sha = value => crypto.createHash('sha256').update(value).digest('hex')
function regularTree(directory) {
  const names = []
  function visit(relative) {
    const current = path.join(directory, relative), stat = fs.lstatSync(current)
    if (stat.isSymbolicLink()) throw Error('Artifact symbolic links are forbidden')
    if (stat.isDirectory()) for (const name of fs.readdirSync(current)) visit(relative ? relative + '/' + name : name)
    else if (stat.isFile()) names.push(relative)
    else throw Error('Artifact contains a non-regular entry')
  }
  visit(''); return names.sort()
}
function component(directory, relative, type) {
  if (typeof relative !== 'string' || !relative || relative.includes('\\') || relative.split('/').some(p => !p || p === '.' || p === '..') || path.isAbsolute(relative)) throw Error('Invalid artifact component path')
  const file = runtime.confined(directory, path.join(directory, relative))
  let current = directory
  for (const part of relative.split('/')) { current = path.join(current, part); if (fs.lstatSync(current).isSymbolicLink()) throw Error('Artifact symbolic links are forbidden') }
  const stat = fs.statSync(file)
  if (type === 'file' ? !stat.isFile() : !stat.isDirectory()) throw Error('Artifact component has the wrong type')
  return file
}
function forbiddenSourcePath(name) {
  return /(^|\/)(\.git|\.tools|node_modules|target|dist|\.run)(\/|$)|(^|\/)\.env[^/]*(\/|$)|application-local\.(ya?ml|properties)$/i.test(name)
}
function verify(manifestFile, environment, attestationFile) {
  runtime.directory(environment)
  const file = runtime.confined(path.join(runtime.root, 'artifacts'), path.resolve(manifestFile))
  if (fs.realpathSync(file) !== file) throw Error('Artifact manifest path is indirect')
  const directory = path.dirname(file), bytes = fs.readFileSync(file), manifest = JSON.parse(bytes)
  if (manifest.schemaVersion !== 1 || !/^[a-f0-9]{40}$/.test(manifest.sourceCommit) || !/^[a-f0-9]{40}$/.test(manifest.pipelineCommit)
    || !/^[a-f0-9]{40}$/.test(manifest.businessBaselineCommit) || !/^[A-Za-z0-9_.-]{1,80}$/.test(manifest.runId)
    || manifest.verification?.passed !== true) throw Error('Artifact manifest is not a verified versioned bundle')
  const manifestSha256 = sha(bytes)
  const attestationPath = runtime.confined(runtime.root, path.resolve(attestationFile || path.join(directory, 'attestation.json')))
  const attestation = JSON.parse(fs.readFileSync(attestationPath, 'utf8'))
  if (attestation.schemaVersion !== 1 || attestation.manifestSha256 !== manifestSha256 || attestation.sourceCommit !== manifest.sourceCommit
    || attestation.pipelineCommit !== manifest.pipelineCommit || attestation.runId !== manifest.runId || attestation.verificationPassed !== true
    || attestation.purpose !== environment || !/^[a-f0-9]{64}$/.test(attestation.signature)) throw Error('Artifact attestation does not authorize this version and environment')
  const key = fs.readFileSync(path.join(runtime.root, 'secrets/attestation-key.hex'), 'utf8').trim()
  if (!/^[a-f0-9]{64}$/i.test(key)) throw Error('Invalid trusted controller key')
  const expected = crypto.createHmac('sha256', Buffer.from(key, 'hex')).update(attestationPayload(attestation)).digest()
  if (!crypto.timingSafeEqual(expected, Buffer.from(attestation.signature, 'hex'))) throw Error('Untrusted artifact attestation')
  const components = {}
  for (const name of ['m1', 'workflow']) {
    const entry = manifest.components?.[name]
    components[name] = component(directory, entry?.path, 'file')
    if (sha(fs.readFileSync(components[name])) !== entry.sha256) throw Error('Artifact Java component checksum mismatch')
  }
  for (const name of ['web', 'source']) {
    const entry = manifest.components?.[name]
    components[name] = component(directory, entry?.path, 'directory')
    if (hashTree(components[name]) !== entry.treeSha256) throw Error('Artifact tree checksum mismatch')
  }
  if (sha(fs.readFileSync(component(components.web, 'index.html', 'file'))) !== manifest.components.web.indexSha256) throw Error('Artifact web entry checksum mismatch')
  for (const name of regularTree(components.source)) if (forbiddenSourcePath(name)) throw Error('Artifact source contains external configuration or build/cache data')
  const sql = ['scripts/sql/schema.sql', 'workflow/src/main/resources/schema.sql'].map(p => component(components.source, p, 'file'))
  const schemaFingerprint = sha(Buffer.concat(sql.map(p => fs.readFileSync(p))))
  return { file, directory, manifest, manifestSha256, attestationPath, components, schemaFingerprint }
}
function stage(verified, state) {
  const versions = path.join(state.directory, 'versions'), destination = path.join(versions, verified.manifestSha256)
  const directDirectory = directory => {
    if (fs.lstatSync(directory).isSymbolicLink() || runtime.normalized(fs.realpathSync(directory)) !== runtime.normalized(directory)) throw Error('Retained artifact directory must not be indirect')
  }
  directDirectory(state.directory)
  if (fs.existsSync(versions)) directDirectory(versions)
  if (fs.existsSync(destination)) directDirectory(destination)
  function validate(directory) {
    for (const name of ['m1', 'workflow']) if (sha(fs.readFileSync(component(directory, name + '/app.jar', 'file'))) !== verified.manifest.components[name].sha256) throw Error('Retained Java artifact was modified')
    for (const name of ['web', 'source']) if (hashTree(component(directory, name, 'directory')) !== verified.manifest.components[name].treeSha256) throw Error('Retained artifact tree was modified')
  }
  if (!fs.existsSync(destination)) {
    fs.mkdirSync(versions, { recursive: true })
    directDirectory(versions)
    const assembling = destination + '.assembling-' + crypto.randomUUID()
    fs.mkdirSync(assembling)
    // Interrupted copies remain unpublished and inspectable. A retry assembles a fresh directory, never deleting old versions.
    for (const name of ['m1', 'workflow']) { fs.mkdirSync(path.join(assembling, name)); fs.copyFileSync(verified.components[name], path.join(assembling, name, 'app.jar')) }
    for (const name of ['web', 'source']) fs.cpSync(verified.components[name], path.join(assembling, name), { recursive: true, errorOnExist: true, force: false })
    validate(assembling)
    fs.renameSync(assembling, destination)
  }
  validate(destination)
  return destination
}
module.exports = { sha, hashTree, regularTree, attestationPayload, component, forbiddenSourcePath, verify, stage }
