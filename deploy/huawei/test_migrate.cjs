const assert = require('node:assert/strict')
const { test } = require('node:test')
const { spawnSync } = require('node:child_process')
const { decide } = require('./migrate.cjs')

test('first installation can resume with bound intent only', () => {
  assert.equal(decide({ cold: true }), 'initialize')
  assert.equal(decide({ cold: false }), 'manual')
})

test('retained receipts and administrators never authorize a second grant', () => {
  assert.equal(decide({ system: 1, cold: true }), 'retain')
  assert.equal(decide({ system: 0, receipt: true }), 'verify')
})

test('production rejects demo and network fixtures before accessing the network', () => {
  for (const [file, message] of [['migrate.cjs', /restricted to test/], ['verify.cjs', /outside test/]]) {
    const result = spawnSync(process.execPath, [file, 'demo'], {
      cwd: __dirname, env: { CAMPUS_ENV: 'production' }, encoding: 'utf8'
    })
    assert.equal(result.status, 1)
    assert.match(result.stderr, message)
  }
})
