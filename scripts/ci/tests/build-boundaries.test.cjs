const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const p = require('../platform.cjs')
const build = require('../build.cjs')

function fixture() {
  fs.mkdirSync(p.delivery, { recursive: true })
  return fs.mkdtempSync(path.join(p.delivery, 'ci-boundary-test-'))
}

test('tracked environment files and every local application extension stay outside the artifact', () => {
  const folder = fixture(), source = path.join(folder, 'source'), output = path.join(folder, 'output')
  const files = ['normal.txt', '.envrc', '.env', 'nested/.env.production', 'nested/application-local.yaml', 'nested/application-local.yml', 'nested/application-local.properties']
  for (const file of files) { fs.mkdirSync(path.dirname(path.join(source, file)), { recursive: true }); fs.writeFileSync(path.join(source, file), 'synthetic fixture') }
  const command = p.command
  try {
    p.command = () => files.join('\0')
    build.copyTracked(source, output)
    assert.equal(fs.readFileSync(path.join(output, 'normal.txt'), 'utf8'), 'synthetic fixture')
    for (const file of files.slice(1)) assert.equal(fs.existsSync(path.join(output, file)), false, file)
  } finally { p.command = command }
})

test('a tracked file reached through a linked parent is refused before copying', () => {
  const folder = fixture(), source = path.join(folder, 'source'), target = path.join(folder, 'outside')
  fs.mkdirSync(source); fs.mkdirSync(target); fs.writeFileSync(path.join(target, 'file.txt'), 'synthetic fixture')
  fs.symlinkSync(target, path.join(source, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
  const command = p.command
  try { p.command = () => 'linked/file.txt'; assert.throws(() => build.copyTracked(source, path.join(folder, 'output'))) }
  finally { p.command = command }
})

test('the actual Node spec summary is accepted and missing or cancelled tests fail closed', () => {
  const file = path.join(fixture(), 'node.log')
  const summary = 'ℹ tests 34\nℹ pass 34\nℹ fail 0\nℹ cancelled 0\nℹ skipped 0\n'
  fs.writeFileSync(file, summary)
  assert.deepEqual(build.nodeTestResult(file), { tests: 34, failures: 0, skipped: 0 })
  fs.writeFileSync(file, summary.replace('cancelled 0', 'cancelled 1'))
  assert.throws(() => build.nodeTestResult(file))
  fs.writeFileSync(file, 'ℹ pass 34\n')
  assert.throws(() => build.nodeTestResult(file))
})
