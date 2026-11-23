const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const storage = require('../storage.cjs')
const runtime = require('../../delivery/runtime.cjs')

test('CI storage has two dedicated ports and shares no deployment or original service port', () => {
  assert.deepEqual(storage.ports, { mysql: 23306, redis: 26379 })
  for (const port of Object.values(storage.ports)) {
    assert.ok(!Object.values(runtime.environments).flatMap(Object.values).includes(port))
    assert.ok(![3306, 6379, 13306, 16379, 18080, 18081, 18082].includes(port))
  }
})
test('a CI ownership manifest cannot redirect to another datadir, port, account or instance', () => {
  const state = { environment: 'ci-storage', directory: path.dirname(storage.stateFile), ports: storage.ports, instanceId: 'a'.repeat(48), account: 'delivery_ci' }
  assert.doesNotThrow(() => storage.assertState(state))
  for (const changed of [{ directory: path.join(runtime.root, 'environments/test') }, { ports: { mysql: 13306, redis: 16379 } }, { account: 'root' }, { instanceId: 'unowned' }, { environment: 'test' }]) assert.throws(() => storage.assertState({ ...state, ...changed }), /does not own/)
})
test('Redis ownership parsing waits for complete replies and never exposes a server rejection payload', () => {
  assert.equal(storage.parseReply(Buffer.from('$5\r\nabc')), null)
  assert.deepEqual(storage.parseReply(Buffer.from('*2\r\n$3\r\ndir\r\n$5\r\nowned\r\n')).value, ['dir', 'owned'])
  assert.throws(() => storage.parseReply(Buffer.from('-ERR private-value\r\n')), error => !error.message.includes('private-value'))
})
