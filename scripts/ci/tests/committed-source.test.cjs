const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { snapshot } = require('../committed-source.cjs')
const { hashFile, assertCandidateTooling } = require('../artifact-integrity.cjs')
const p = require('../platform.cjs')

test('a selected Git tree binds the complete build, includes later business changes and rejects a dirty checkout', (t) => {
  fs.mkdirSync(p.delivery, { recursive: true })
  const root = fs.mkdtempSync(path.join(p.delivery, 'ci-tree-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const source = path.join(root, 'source'), build = path.join(root, 'build')
  fs.mkdirSync(source)
  const git = (...args) => execFileSync('git', args, { cwd: source, windowsHide: true, encoding: 'utf8',
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: 'NUL' }, stdio: ['pipe', 'pipe', 'pipe'] }).trim()
  const write = (file, bytes) => {
    fs.mkdirSync(path.dirname(path.join(source, file)), { recursive: true })
    fs.writeFileSync(path.join(source, file), bytes)
  }
  git('init', '--template=')
  git('config', 'core.autocrlf', 'true')
  git('config', 'core.hooksPath', path.join(root, 'no-hooks'))
  git('config', 'user.name', 'CI fixture')
  git('config', 'user.email', 'fixture@example.invalid')
  write('server/日期.txt', 'committed\r\n')
  write('.delivery/candidate-inputs.json', '{"schemaVersion":1,"entries":[]}')
  for (const file of ['scripts/ci/build.cjs', 'scripts/delivery/test.cjs', 'deploy/ci/options.json']) write(file, 'original\r\n')
  for (const file of ['prototype/draft', '.envrc', 'web/dist/private.js', 'web/binary.dat']) write(file, Buffer.from([0, 255, 13, 10]))
  git('add', '-f', '.')
  git('commit', '-m', 'synthetic fixture')
  const sha = git('rev-parse', 'HEAD')
  write('untracked', 'workspace only')
  const inventory = snapshot(source, sha, [build])
  assert.equal(inventory.sourceCommit, sha)
  assert.equal(inventory.tree, git('rev-parse', 'HEAD^{tree}'))
  assert.deepEqual(inventory.entries.map(entry => entry.path).sort(), ['.delivery/candidate-inputs.json', 'deploy/ci/options.json', 'scripts/ci/build.cjs', 'scripts/delivery/test.cjs', 'server/日期.txt', 'web/binary.dat'].sort())
  for (const entry of inventory.entries) {
    assert.equal(entry.gitBlobSha1, git('rev-parse', sha + ':' + entry.path))
    assert.equal(entry.buildSha256, hashFile(path.join(build, entry.path)))
  }
  assert.equal(fs.readFileSync(path.join(build, 'server/日期.txt'), 'utf8'), 'committed\n')
  assert.deepEqual(fs.readFileSync(path.join(build, 'web/binary.dat')), Buffer.from([0, 255, 13, 10]))
  assert.equal(assertCandidateTooling(build, source, inventory), 3)
  write('scripts/ci/unlisted.cjs', 'new control tool')
  assert.throws(() => assertCandidateTooling(build, source, inventory), /unlisted.cjs/)
  write('scripts/ci/build.cjs', 'edited')
  assert.throws(() => assertCandidateTooling(build, source, inventory), /build.cjs/)
  git('update-index', '--assume-unchanged', 'scripts/ci/build.cjs')
  assert.throws(() => snapshot(source, sha, []), /Checkout differs from the selected Git blob/)
  assert.throws(() => snapshot(source, 'HEAD', []), /full 40-character/)

  git('update-index', '--no-assume-unchanged', 'scripts/ci/build.cjs')
  git('restore', 'scripts/ci/build.cjs')
  fs.unlinkSync(path.join(source, 'scripts/ci/unlisted.cjs'))
  fs.unlinkSync(path.join(source, 'untracked'))
  write('.delivery/candidate-inputs.json', JSON.stringify({ schemaVersion: 2, source: 'git-commit-tree' }))
  git('commit', '-am', 'select committed tree policy')
  const selected = git('rev-parse', 'HEAD')
  const cli = (...args) => execFileSync(process.execPath, [require.resolve('../build.cjs'), '--source', source, '--pipeline-commit', git('rev-parse', 'HEAD'), ...args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] })
  const result = JSON.parse(cli('--run-id', 'local_input_fixture', '--verify-inputs-only', 'true'))
  assert.equal(result.sourceCommit, selected)
  assert.equal(result.inputs, inventory.entries.length)
  assert.throws(() => cli('--run-id', 'native_input_fixture', '--committed-inputs', 'true'), /requires a local_ run ID/)
  assert.throws(() => cli('--run-id', 'native_input_fixture'), /Trusted delivery tooling changed/)

  // Focused history candidates can contain the CI tools without the project's doc checker.
  // This fixture asks the build's documentation stage to resolve the two actual link targets.
  write('scripts/check-doc-links.py', [
    'from pathlib import Path',
    'import re, sys',
    'errors = 0',
    'for line, target in enumerate(re.findall(r"\\]\\(([^)]+)\\)", Path("README.md").read_text()), 1):',
    '    if not Path(target).is_file():',
    '        print(f"README.md:{line} missing {target}")',
    '        errors += 1',
    'print(f"1 Markdown files, {errors} errors")',
    'sys.exit(bool(errors))',
  ].join('\n'))
  write('.gitignore', 'runner-only.txt\n')
  write('README.md', '[tracked prototype](prototype/draft)\n[missing input](runner-only.txt)\n')
  git('add', '.')
  git('commit', '-m', 'document links to tracked prototype and missing target')
  write('runner-only.txt', 'left on runner')
  assert.throws(() => cli('--run-id', 'local_doc_fixture'), error => {
    assert.match(error.stderr, /README\.md:2.*runner-only\.txt/)
    assert.doesNotMatch(error.stderr, /README\.md:1/)
    assert.match(error.stderr, /1 errors/)
    return true
  })
})
