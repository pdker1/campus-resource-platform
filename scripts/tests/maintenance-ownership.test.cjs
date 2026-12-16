const assert = require('node:assert/strict')
const { test } = require('node:test')
const path = require('node:path')
const { publishedListenerPid, assertListenerIdentity, requireTestEnvironment, runtime, isolatedEnvironment, assistantEnvironment, workflowEnvironment, reservationEnvironment, reservationArguments } = require('../maintenance-test-env.cjs')

const expected = {
  pid: 100, executable: 'test.exe', started: 'start-controller', instanceId: 'this-test-instance',
  listener: { pid: 101, executable: 'test.exe', started: 'start-listener' },
}

test('listener publication can lag TCP readiness, but multiple owners are rejected immediately', async () => {
  const readings = [[], [101]]
  assert.equal(await publishedListenerPid(13306, () => readings.shift()), 101)
  let observations = 0
  await assert.rejects(publishedListenerPid(13306, () => { observations++; return [101, 102] }), /one owner/)
  assert.equal(observations, 1)
})

test('verification entry rejects a missing listener before inspecting or writing a database', async () => {
  let databaseCalls = 0
  await assert.rejects(requireTestEnvironment({}, async (_, name) => name !== 'm3', () => {
    databaseCalls++
    return path.join(runtime, 'mysql-data')
  }), /m3 listener is not running/)
  assert.equal(databaseCalls, 0)
})

test('verification entry rejects a different MySQL data directory', async () => {
  await assert.rejects(requireTestEnvironment({}, async () => true, () => path.dirname(runtime)), /another data directory/)
})

test('verification entry accepts every recorded listener and the isolated data directory', async () => {
  await assert.doesNotReject(requireTestEnvironment({}, async () => true, () => path.join(runtime, 'mysql-data')))
})
const observed = {
  pids: [101], controller: { executable: 'test.exe', started: 'start-controller' },
  listener: { executable: 'test.exe', started: 'start-listener' },
}

test('child processes inherit system essentials and reject external Spring, database, Redis, and JVM configuration', () => {
  const injected = { PATH: 'test-system-path', SystemRoot: 'test-windows', TEMP: 'test-temp',
    SPRING_DATASOURCE_URL: 'jdbc:mysql://outside/production', SPRING_DATASOURCE_PASSWORD: 'outside-secret',
    SPRING_REDIS_URL: 'redis://outside', SPRING_APPLICATION_JSON: '{"server":{"port":8080}}',
    JAVA_TOOL_OPTIONS: '-Dspring.datasource.url=outside', JDK_JAVA_OPTIONS: '--external-option',
    SPRING_CONFIG_LOCATION: 'outside.yml', CLASSPATH: 'outside-classes',
    DB_HOST: 'outside', REDIS_HOST: 'outside', WORKFLOW_DB_HOST: 'outside',
    BOOKING_EMAIL_HOST: 'outside', BOOKING_EMAIL_PASSWORD: 'outside', NODE_OPTIONS: '--require outside' }
  const actual = isolatedEnvironment({ DB_HOST: '127.0.0.1', DB_PORT: '13306' }, injected)
  assert.deepEqual(actual, { PATH: 'test-system-path', SystemRoot: 'test-windows', TEMP: 'test-temp', DB_HOST: '127.0.0.1', DB_PORT: '13306' })
})

test('M1 first start and restart explicitly use isolated DB, Redis, and loopback-only SMTP', () => {
  const actual = reservationEnvironment({ databases: { m1: 'fudan_reservation_integration' }, m1Password: 'synthetic', redisPassword: 'synthetic', serviceToken: 'synthetic' })
  assert.equal(actual.BOOKING_EMAIL_HOST, '127.0.0.1')
  assert.equal(actual.BOOKING_EMAIL_PORT, '12525')
  assert.equal(actual.BOOKING_EMAIL_USERNAME, '')
  assert.equal(actual.SPRING_REDIS_URL, '')
  assert.match(actual.SPRING_DATASOURCE_URL, /^jdbc:mysql:\/\/127\.0\.0\.1:13306\/fudan_reservation_integration\?/)
  assert.ok(reservationArguments().includes('--server.address=127.0.0.1'))
})

test('workflow first start and restart use the same explicit isolated configuration', () => {
  const fakeState = { serviceToken: 'test-service-token', m3Password: 'test-only-password', databases: { m3: 'fudan_workflow_integration' } }
  const actual = workflowEnvironment(fakeState, 'http://127.0.0.1:18080')
  assert.equal(actual.WORKFLOW_DATABASE_HOST, '127.0.0.1')
  assert.equal(actual.WORKFLOW_DATABASE_PORT, '13306')
  assert.equal(actual.WORKFLOW_DATABASE_NAME, 'fudan_workflow_integration')
  assert.equal(actual.WORKFLOW_DATABASE_USERNAME, 'm3_integration')
  assert.equal(actual.WORKFLOW_M1_BASE_URL, 'http://127.0.0.1:18080')
  const forwarded = workflowEnvironment(fakeState, 'http://127.0.0.1:18080')
  assert.ok(!Object.keys(forwarded).some(key => key.startsWith('DEEPSEEK_') && process.env[key] === ''),
    'empty assistant settings are not forwarded')
  const original = process.env.DEEPSEEK_MODEL
  try {
    process.env.DEEPSEEK_MODEL = 'deepseek-flash'
    assert.equal(workflowEnvironment(fakeState, 'http://127.0.0.1:18080').DEEPSEEK_MODEL, 'deepseek-flash')
    assert.deepEqual(assistantEnvironment({ DEEPSEEK_API_KEY: 'synthetic-key', DEEPSEEK_MODEL: '', OTHER: 'x' }),
      { DEEPSEEK_API_KEY: 'synthetic-key' })
  } finally {
    if (original === undefined) delete process.env.DEEPSEEK_MODEL
    else process.env.DEEPSEEK_MODEL = original
  }
})

test('accepts the exact recorded controller and listener in this instance', () => {
  assert.doesNotThrow(() => assertListenerIdentity(expected, observed, 'this-test-instance'))
})

for (const [description, recorded, actual, instance] of [
  ['unrecorded service', undefined, observed, 'this-test-instance'],
  ['another instance manifest', expected, observed, 'another-instance'],
  ['unrelated listener PID', expected, { ...observed, pids: [999] }, 'this-test-instance'],
  ['reused controller PID', expected, { ...observed, controller: { ...observed.controller, started: 'reused' } }, 'this-test-instance'],
  ['exited controller', expected, { ...observed, controller: null }, 'this-test-instance'],
  ['reused listener PID', expected, { ...observed, listener: { ...observed.listener, started: 'reused' } }, 'this-test-instance'],
  ['exited listener', expected, { ...observed, listener: null }, 'this-test-instance'],
  ['ambiguous listening owners', expected, { ...observed, pids: [101, 102] }, 'this-test-instance'],
]) {
  test(`rejects ${description} before any side effect`, () => {
    let sideEffects = 0
    assert.throws(() => {
      assertListenerIdentity(recorded, actual, instance)
      sideEffects++
    }, /does not belong/)
    assert.equal(sideEffects, 0)
  })
}
