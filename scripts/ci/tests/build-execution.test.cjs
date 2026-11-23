const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const p = require('../platform.cjs')
const build = require('../build.cjs')
const { hashFile, assertCandidateTooling } = require('../artifact-integrity.cjs')
function temporary() { fs.mkdirSync(p.delivery, { recursive: true }); return fs.mkdtempSync(path.join(p.delivery, 'build-execution-test-')) }

test('the actual PowerShell child executor works without any main-scope build or report variables', () => {
  const directory = temporary(), log = path.join(directory, 'child.log')
  build.execute('executor-regression', process.execPath, ['-e', "process.stdout.write('executor fixture')"], directory, log)
  assert.equal(fs.readFileSync(log, 'utf8'), 'executor fixture')
})

test('real Git input readback binds normalized blobs and actual copied bytes, including the native workflow', () => {
  const directory = temporary(), source = path.join(directory, 'source'), output = path.join(directory, 'build')
  fs.mkdirSync(source); fs.mkdirSync(path.join(directory, 'empty-hooks'))
  const empty = path.join(directory, 'gitconfig'); fs.writeFileSync(empty, '')
  const environment = p.environment({ GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_NOSYSTEM: '1' })
  const git = args => p.command('git.exe', ['-c', 'core.autocrlf=true', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=' + path.join(directory, 'empty-hooks'), ...args], { cwd: source, env: environment })
  git(['init'])
  const files = ['.gitea/workflows/delivery-ci.yaml', 'notes.txt']
  fs.mkdirSync(path.join(source, '.gitea/workflows'), { recursive: true }); fs.mkdirSync(path.join(source, '.delivery'))
  fs.writeFileSync(path.join(source, files[0]), 'name: fixture\n'); fs.writeFileSync(path.join(source, files[1]), 'one\r\ntwo\r\n')
  git(['add', '--', ...files])
  const stages = new Map(git(['ls-files', '--stage', '-z']).split('\0').filter(Boolean).map(line => { const match = line.match(/^\d{6} ([a-f0-9]{40}) 0\t(.+)$/); return [match[2], match[1]] }))
  const inventory = { entries: files.map(file => ({ path: file, workspaceSha256: hashFile(path.join(source, file)), gitBlobSha1: stages.get(file) })) }
  fs.writeFileSync(path.join(source, '.delivery/candidate-inputs.json'), JSON.stringify(inventory))
  git(['add', '--', '.delivery/candidate-inputs.json'])
  git(['-c', 'user.name=Local CI Regression Fixture', '-c', 'user.email=ci-fixture@example.invalid', 'commit', '-m', 'ci regression fixture'])
  build.copyTracked(source, output)
  const readback = build.candidateReadback(output, source)
  assert.equal(readback.length, 2); assert.ok(fs.existsSync(path.join(output, files[0])))
  for (const record of readback) assert.equal(record.checkoutSha256, record.buildSha256)
  assert.equal(git(['show', 'HEAD:notes.txt']), 'one\ntwo')
  inventory.entries[0].gitBlobSha1 = 'a'.repeat(40)
  fs.writeFileSync(path.join(source, '.delivery/candidate-inputs.json'), JSON.stringify(inventory))
  assert.throws(() => build.candidateReadback(output, source), /exact committed input/)
})

test('a complete candidate cannot borrow changed external control tools from a later workspace edit', () => {
  const directory = temporary(), source = path.join(directory, 'source'), control = path.join(directory, 'control'), file = 'scripts/ci/fixture.cjs'
  fs.mkdirSync(path.join(source, '.delivery'), { recursive: true }); fs.mkdirSync(path.dirname(path.join(control, file)), { recursive: true })
  fs.writeFileSync(path.join(control, file), 'original fixture')
  fs.writeFileSync(path.join(source, '.delivery/candidate-inputs.json'), JSON.stringify({ sourceInputs: ['docs'], entries: [{ path: file, workspaceSha256: hashFile(path.join(control, file)) }] }))
  assert.equal(assertCandidateTooling(source, control), 1)
  fs.writeFileSync(path.join(control, file), 'changed fixture')
  assert.throws(() => assertCandidateTooling(source, control), /changed after this candidate/)
})
