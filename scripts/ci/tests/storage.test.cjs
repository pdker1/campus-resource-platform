const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const { spawnSync } = require('node:child_process')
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
test('a private CI DACL can be applied repeatedly in the actual filtered child environment without audit privileges', () => {
  const directory = fs.mkdtempSync(path.join(runtime.root, 'unit-ci-acl-')), file = path.join(directory, 'empty-probe')
  fs.writeFileSync(file, '')
  storage.secure(file); storage.secure(file)
  if (process.platform !== 'win32') { assert.equal(fs.statSync(file).mode & 0o777, 0o600); return }
  const script = "$s=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value;$a=[System.IO.File]::GetAccessControl($env:CI_STORAGE_SECRET_PATH,[System.Security.AccessControl.AccessControlSections]::Access);$r=@($a.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier]));if(-not $a.AreAccessRulesProtected -or $r.Count -ne 1 -or $r[0].IdentityReference.Value -ne $s -or $r[0].AccessControlType -ne 'Allow'){exit 1}"
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: runtime.isolatedEnvironment({ CI_STORAGE_SECRET_PATH: file }), windowsHide: true, encoding: 'utf8' })
  assert.equal(result.status, 0, 'Real repeated DACL protection must preserve exactly one current-user access rule')
})
