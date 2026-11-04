import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError, isApiEnvelope, shouldClearSession } from '../src/api/errors.ts'

test('只接受统一业务响应，拒绝代理返回的HTML及缺失data的伪响应', () => {
  assert.equal(isApiEnvelope({ code: 0, message: '成功', data: null }), true)
  assert.equal(isApiEnvelope('<html>gateway failure</html>'), false)
  assert.equal(isApiEnvelope({ code: '0', message: '成功', data: null }), false)
  assert.equal(isApiEnvelope({ code: 0, message: '成功' }), false)
})

test('登录密码错误不清理已有窗口，失效和资格停用才清理', () => {
  assert.equal(shouldClearSession(401, 11001), false)
  assert.equal(shouldClearSession(400, 10001), false)
  assert.equal(shouldClearSession(401, 10002), true)
  assert.equal(shouldClearSession(403, 11002), true)
})

test('保留提交不明标记供调用方处理，不将其当作明确回滚', () => {
  const error = new ApiError('结果待核实', { status: 503, code: 10007, data: { resultUncertain: true } })
  assert.equal(error.resultUncertain, true)
  assert.equal(error.code, 10007)
  assert.equal(new ApiError('网络超时').resultUncertain, false)
})
