import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate as settle } from 'node:timers/promises'
import * as vue from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'
import ts from 'typescript'
import * as classroom from '../src/utils/classroom.ts'

// 运行页面本身的 setup、watch 和轮询回调，替换网络与路由。
const filename = 'ClassroomApplicationsView.vue'
const source = readFileSync(new URL('../src/views/' + filename, import.meta.url), 'utf8')
const script = compileScript(parse(source, { filename }).descriptor, { id: 'classroom-reviews-test' })
const compiled = ts.transpileModule(script.content, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
})
const evaluate = new Function('require', 'exports', compiled.outputText)

function openPage(t, list) {
  const route = vue.reactive({ name: 'classroom-reviews' })
  const calls = []
  let poll
  const api = {
    classroomApplications(scope, page) {
      calls.push([scope, page])
      return list(scope, page)
    },
    actOnApplication: async id => ({ id, status: 'PENDING_FINAL' }),
    classroomApplication: async id => ({ id, status: 'PENDING_FINAL' }),
  }
  const modules = {
    vue, 'vue-router': { useRoute: () => route },
    '@/stores/session': { useSessionStore: () => ({ identity: null }) },
    '@/api/classroom': api, '@/utils/classroom': classroom,
    '@/utils/auth-feedback': { characterLength: s => s.length, feedback: e => e.message },
    '@/composables/useVisiblePolling': { useVisiblePolling: fn => { poll = fn } },
  }
  const exports = {}
  evaluate(name => modules[name] ?? {}, exports)
  const effect = vue.effectScope()
  t.after(() => effect.stop())
  const view = effect.run(() => exports.default.setup({}, { expose() {} }))
  return { view, route, poll, calls, api }
}

test('审批切换重置页码，丢弃迟到响应，离开后本人列表和默认审批列表各自独立', async t => {
  let finishOld
  const { view, route, poll, calls } = openPage(t, (scope, page) =>
    page === 2 ? new Promise(resolve => { finishOld = resolve }) :
      { items: [{ id: scope }], total: 21, pageSize: 20 })
  await poll()
  view.page.value = 2
  const old = poll()
  view.pendingOnly.value = true
  await settle()
  finishOld({ items: [{ id: 'obsolete' }], total: 45, pageSize: 20 })
  await old
  assert.equal(view.items.value[0].id, 'pending')
  assert.equal(view.total.value, 21)
  assert.equal(view.page.value, 1)
  route.name = 'admin-classroom-applications'
  await settle()
  assert.equal(view.items.value[0].id, 'mine')
  route.name = 'classroom-reviews'
  await settle()
  assert.deepEqual(calls, [['review', 1], ['review', 2], ['pending', 1], ['mine', 1], ['review', 1]])
})

test('待办末页处理后回到有效页，清空后仍可切回全部申请', async t => {
  let total = 21
  const { view, poll, calls } = openPage(t, (scope, page) => ({
    items: total > (page - 1) * 20 ? [{ id: String(page) }] : [], total, pageSize: 20,
  }))
  view.pendingOnly.value = true
  await settle()
  view.page.value = 2
  await poll()
  view.detail.value = view.items.value[0]
  view.choose('initial-approval')
  total = 20
  await view.execute()
  assert.deepEqual(calls.slice(-2), [['pending', 2], ['pending', 1]])
  assert.equal(view.page.value, 1)
  assert.equal(view.items.value[0].id, '1')
  total = 0
  await poll()
  assert.equal(view.items.value.length, 0)
  assert.match(view.emptyText.value, /没有需要你审批/)
  view.pendingOnly.value = false
  await settle()
  assert.deepEqual(calls.at(-1), ['review', 1])
  assert.equal(view.detail.value, null)
})

for (const outcome of ['成功', '失败']) {
  test('审批' + outcome + '回执迟到时不覆盖本人申请页', async t => {
    const { view, route, api } = openPage(t, scope => ({
      items: [{ id: scope }], total: 1, pageSize: 20,
    }))
    let finish
    api.actOnApplication = () => new Promise((resolve, reject) => {
      finish = () => outcome === '成功'
        ? resolve({ id: 'pending', status: 'PENDING_FINAL' })
        : reject(new Error('审批失败'))
    })
    view.pendingOnly.value = true
    await settle()
    view.detail.value = view.items.value[0]
    view.choose('initial-approval')
    const action = view.execute()
    route.name = 'admin-classroom-applications'
    await settle()
    finish()
    await action
    assert.equal(view.detail.value, null)
    assert.equal(view.notice.value, '')
    assert.equal(view.actionError.value, '')
    assert.equal(view.items.value[0].id, 'mine')
    assert.equal(view.busy.value, false)
  })
}
