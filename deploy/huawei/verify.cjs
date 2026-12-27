const assert = require('node:assert/strict')
const { verify } = require('../../scripts/delivery/module-http-checks.cjs')

async function check() {
  const env = process.env
  assert.equal(env.CAMPUS_ENV, 'test', 'Refuse to create fixtures outside test')
  const origin = 'http://web:8081'
  const checkVersion = version => assert.equal(version.commit, env.REVISION)
  checkVersion(await fetch(origin + '/__delivery/version', { signal: AbortSignal.timeout(6000) }).then(r => r.json()))
  const result = await verify({
    name: 'test', origin, internalOrigin: 'http://m1:8080', checkVersion,
    secret: { bootstrapLogin: env.ADMIN_LOGIN, bootstrapPassword: env.ADMIN_PASSWORD,
      serviceToken: env.SERVICE_TOKEN },
    onPhase: step => console.log('Checking', step),
    persist: () => {} // Generated account passwords stay in memory.
  })
  console.log(JSON.stringify({ commit: env.REVISION, ...result }, null, 2))
}
check().catch(error => {
  console.error('Module checks failed:', error instanceof SyntaxError ? 'malformed HTTP JSON' : error.message)
  process.exitCode = 1
})
