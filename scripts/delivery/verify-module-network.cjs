// Real public-HTTP behavior gate for the dedicated deployment environments. No direct business SQL.
const path = require('node:path')
const assert = require('node:assert/strict')
const { verify } = require('./module-http-checks.cjs')
const runtime = require('./runtime.cjs')
const { argumentsOf } = require('./manager.cjs')
let phase = 'environment ownership'
async function main(argv = process.argv.slice(2)) {
  const { options } = argumentsOf(['verify', ...argv]), name = options.environment
  if (!['test', 'production-rehearsal'].includes(name)) throw Error('Functional fixtures are restricted to the dedicated test or rehearsal environment')
  const state = runtime.load(name)
  if (!state?.current) throw Error('Deploy a verified complete bundle first')
  for (const service of ['mysql', 'redis', 'm1', 'workflow', 'web']) if (!runtime.inspect(state, service)) throw Error('All owned modules must be running')
  runtime.verifyDataDirectory(state)
  const secret = runtime.secrets(state), origin = `http://127.0.0.1:${state.ports.web}`
  let privateFile
  const { checks, fixture } = await verify({
    name, origin, secret, internalOrigin: `http://127.0.0.1:${state.ports.m1}`,
    checkVersion: version => assert.equal(version.manifestSha256, state.current.manifestSha256),
    onPhase: step => { phase = step },
    persist: (marker, record) => {
      privateFile = path.join(runtime.root, 'secrets/manual', name + '-' + marker + '.json')
      runtime.write(privateFile, record)
    }
  })
  const report = { checkedAt: new Date().toISOString(), environment: name, sourceCommit: state.current.sourceCommit,
    manifestSha256: state.current.manifestSha256, checks, fixture,
    businessWrites: 'All identities, resources, reservations, application decisions, repairs and evaluations use real HTTP. SQL is used only for the initial owned-directory verification.',
    privateAccounts: path.relative(runtime.root, privateFile).replaceAll('\\', '/') }
  runtime.write(path.join(runtime.root, 'evidence', name + '-module-network.json'), report)
  console.log(JSON.stringify(report, null, 2))
  return report
}
if (require.main === module) main().catch(error => { console.error(`Module behavior gate failed during ${phase}: ${error instanceof SyntaxError ? 'malformed HTTP JSON' : error.message}`); process.exitCode = 1 })
module.exports = { main }
