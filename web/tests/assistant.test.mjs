import test from 'node:test'
import assert from 'node:assert/strict'
import { AssistantEngine, buildDraftContext, draftKindLabel, draftPreview, helpText } from '../src/utils/assistant.ts'
import { hourInstant } from '../src/utils/reservation.ts'

const DATE = '2026-12-16'
const NEXT_DATE = '2026-12-17'
const START = hourInstant(DATE, 9)
const END = hourInstant(DATE, 11)
const NOW = Date.parse('2026-12-15T02:00:00Z')
const STORAGE_KEY = 'campus-agent:v1:http://localhost:5173:STUDENT:2:student'

const clone = (value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value))

function memoryStorage() {
  const map = new Map()
  return {
    map,
    getItem(key) { return map.has(key) ? map.get(key) : null },
    setItem(key, value) { map.set(key, String(value)) },
    removeItem(key) { map.delete(key) },
  }
}

function sequence(...answers) {
  const pending = answers.map(clone)
  let index = 0
  const calls = []
  const interpret = async (text, context) => {
    calls.push({ text, context })
    if (index >= pending.length) throw new Error(`unexpected interpret call: ${text}`)
    return clone(pending[index++])
  }
  interpret.calls = calls
  return interpret
}

const GATEWAY_DEFAULTS = {
  interpret: async () => ({ intent: 'clarify', clarification: '' }),
  roomAvailability: async () => [],
  seatMap: async () => ({ seats: [] }),
  calendar: async () => ({ serverTime: new Date(NOW).toISOString(), availableDates: [], maxSingleHours: 4 }),
  history: async () => ({ items: [], total: 0, pageNo: 1, pageSize: 20 }),
  upcoming: async () => ({ items: [], total: 0, pageNo: 1, pageSize: 20 }),
  reservation: async () => null,
  cancelReservation: async () => null,
  eligibleClassrooms: async () => [],
  applications: async () => ({ items: [], total: 0, pageNo: 1, pageSize: 20 }),
  application: async () => null,
  repairs: async () => ({ items: [], total: 0, pageNo: 1, pageSize: 20 }),
  repair: async () => null,
  assignees: async () => ({ items: [], total: 0, pageNo: 1, pageSize: 20 }),
  submitSeat: async () => null,
  submitClassroom: async () => null,
  submitRepair: async () => null,
  submitClassroomAction: async () => null,
  submitRepairAction: async () => null,
}

function createGateway(overrides = {}) {
  const calls = []
  const gateway = { ...GATEWAY_DEFAULTS }
  for (const [name, handler] of Object.entries(overrides)) {
    gateway[name] = async (...args) => {
      calls.push({ name, args })
      return handler(...args)
    }
  }
  for (const name of Object.keys(GATEWAY_DEFAULTS)) {
    if (overrides[name]) continue
    gateway[name] = async (...args) => {
      calls.push({ name, args })
      return GATEWAY_DEFAULTS[name](...args)
    }
  }
  gateway.calls = calls
  gateway.callsOf = (name) => calls.filter((call) => call.name === name)
  return gateway
}

function room(id, name, openHour = 8, closeHour = 22, location = {}) {
  return { id, name, roomType: 'STUDY_ROOM', floorLabel: null, locationDescription: '', openHour, closeHour, resourceStatus: 'AVAILABLE', ...location }
}

function seat(id, code, availability = 'FREE', hasPower = false, rowNo = 1, columnNo = 1) {
  return { id, seatCode: code, hasPower, availability, rowNo, columnNo, resourceStatus: 'ENABLED' }
}

function reservationRow(overrides = {}) {
  return {
    id: 'M2-1', studentId: '2', studyRoomId: '1201', seatId: 'seat-a17', usageDate: DATE,
    startAt: START, endAt: END, status: 'RESERVED', signedAt: null, signInSource: null,
    cancelledAt: null, cancelReason: null, createdAt: '2026-12-15T01:00:00.000Z', updatedAt: '2026-12-15T01:00:00.000Z',
    roomName: '第一教学楼 1201', seatCode: 'A17', locationDescription: '', ...overrides,
  }
}

function applicationRow(overrides = {}) {
  return {
    id: 'M2-100', roomId: 'R1', roomName: '报告厅', purpose: '班会', applicantAccountId: '2', applicantName: '小明',
    startAt: START, endAt: END, submittedAt: '2026-12-15T01:00:00.000Z', deadlineAt: '2026-12-16T01:00:00.000Z',
    status: 'PENDING_INITIAL', syncStatus: 'CONFIRMED', pendingTarget: null, lastSyncError: null, resultCode: null,
    initialReviewerAccountId: null, initialReviewedAt: null, initialComment: null, finalReviewerAccountId: null,
    finalReviewedAt: null, finalComment: null, effectiveAt: null, releasedAt: null,
    createdAt: '2026-12-15T01:00:00.000Z', updatedAt: '2026-12-15T01:00:00.000Z', ...overrides,
  }
}

function repairRow(overrides = {}) {
  return {
    id: 'M3-1', roomId: '12', title: '灯不亮', description: '第二排照明无法开启', createdBy: '2', createdByName: '小明',
    status: 'CREATED', syncStatus: 'CONFIRMED', pendingTarget: null, lastSyncError: null, m1State: null,
    maintenanceBlocked: null, effectiveResourceStatus: null, lastSyncedAt: null,
    createdAt: '2026-12-15T01:00:00.000Z', updatedAt: '2026-12-15T01:00:00.000Z', flowVersion: 'DISPATCH_V1',
    assigneeAccountId: null, assigneeName: null, assignedByAccountId: null, assignedByName: null, assignedAt: null,
    deadlineAt: null, startedAt: null, completedAt: null, acceptedAt: null, escalatedAt: null, escalationRecordedAt: null,
    rating: null, evaluationComment: null, evaluatedAt: null, allowedActions: [], events: null, ...overrides,
  }
}

function makeEngine(overrides = {}, options = {}) {
  const gateway = createGateway(overrides)
  const storage = options.storage === undefined ? memoryStorage() : options.storage
  let sequenceNo = 0
  const engine = new AssistantEngine({
    gateway, storage, storageKey: options.storageKey ?? 'test:binding',
    accountType: options.accountType ?? 'STUDENT', displayName: options.displayName ?? '测试用户',
    now: options.now ?? (() => NOW), uuid: options.uuid ?? (() => `key-${++sequenceNo}`),
  })
  return { engine, gateway, storage, nextKey: () => `key-${sequenceNo + 1}` }
}

const RESERVE_1201 = {
  intent: 'reserve_seat',
  fields: { date: DATE, startHour: 9, endHour: 11, roomId: '1201', seatId: 'seat-a17' },
}

async function prepareSeatEngine(submitSeat, options = {}) {
  const roomA = room('1201', '第一教学楼 1201')
  const seats = options.seats ?? [seat('seat-a17', 'A17', 'FREE', true), seat('seat-b01', 'B01', 'FREE')]
  const followup = options.followupInterpret ?? []
  const interpret = sequence(RESERVE_1201, ...followup)
  const gateway = createGateway({
    interpret,
    roomAvailability: async () => [{ room: roomA, freeSeatCount: seats.length, seatCount: seats.length }],
    seatMap: async (roomId, date, startAt, endAt) => ({ room: roomA, usageDate: date, startAt, endAt, seats }),
    ...(submitSeat ? { submitSeat } : {}),
  })
  const storage = options.storage === undefined ? memoryStorage() : options.storage
  const engine = new AssistantEngine({
    gateway, storage, storageKey: options.storageKey ?? 'seat-test', accountType: options.role ?? 'STUDENT',
    displayName: '小明', uuid: options.uuid ?? (() => options.key ?? 'key-1'), now: () => NOW,
  })
  const reply = await engine.say('预约明天9到11点 1201教室 A17')
  assert.equal(reply.pending.phase, 'READY')
  return { engine, gateway, storage, roomA, seats, interpret }
}

test('deterministic commands stay local and role-aware help never calls the model', async () => {
  const { engine, gateway } = makeEngine()
  let reply = await engine.say('帮助。')
  assert.match(reply.text, /查座位/)
  assert.match(reply.text, /确认卡片/)
  assert.match(reply.text, /取消预约/)
  assert.doesNotMatch(reply.text, /不支持取消预约/)
  assert.match(reply.text, /不支持撤回整教室申请或取消报修/)
  assert.doesNotMatch(reply.text, /整教室审批/)
  assert.equal(gateway.callsOf('interpret').length, 0)

  reply = await engine.say('我是谁')
  assert.match(reply.text, /当前登录身份：学生（测试用户）/)
  assert.match(reply.text, /原业务服务/)
  assert.equal(gateway.callsOf('interpret').length, 0)

  const admin = makeEngine({}, { accountType: 'ADMIN', displayName: '管理员甲' })
  reply = await admin.engine.say('HELP')
  assert.match(reply.text, /整教室审批/)
  assert.match(reply.text, /维修处理/)
  assert.match(reply.text, /房间12可派维修员/)
  assert.match(reply.text, /预约管理/)
  assert.doesNotMatch(reply.text, /查座位|预约座位|同席再约|取消预约/)
  reply = await admin.engine.say('身份')
  assert.match(reply.text, /当前登录身份：管理员（管理员甲）/)
  reply = await admin.engine.say('重试。')
  assert.match(reply.text, /当前没有结果不明的写入需要核对重试/)
  assert.equal(admin.gateway.callsOf('interpret').length, 0)
  assert.match(helpText('ADMIN'), /派单 M3-\.\.\. 给35/)
})

test('admin role refuses student-only seat intents and drops restored seat drafts', async () => {
  const interpretations = [
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11 } },
    { intent: 'reserve_seat', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '1201', seatId: 'seat-a17' } },
    { intent: 'rebook_seat', fields: { id: '123', date: DATE, startHour: 9, endHour: 11 } },
    { intent: 'cancel_reservation', fields: { id: '123' } },
    { intent: 'query_history' },
    { intent: 'query_reservations' },
    { intent: 'query_reservation', fields: { id: '123' } },
  ]
  const gateway = createGateway({ interpret: sequence(...interpretations) })
  const engine = new AssistantEngine({
    gateway, storage: memoryStorage(), storageKey: 'admin-test', accountType: 'ADMIN',
    displayName: '管理员甲', uuid: () => 'key-admin', now: () => NOW,
  })
  for (const input of ['查座位', '预约座位', '同席再约', '取消预约 123', '查历史预约', '查我的预约', '查预约 123']) {
    const reply = await engine.say(input)
    assert.equal(reply.error, true, input)
    assert.match(reply.text, /当前账号为管理员/, input)
    assert.match(reply.text, /仅对学生账号开放/, input)
    assert.equal(reply.pending, null, input)
  }
  for (const name of ['roomAvailability', 'seatMap', 'calendar', 'history', 'upcoming', 'reservation', 'cancelReservation', 'submitSeat']) {
    assert.equal(gateway.callsOf(name).length, 0, name)
  }
  assert.equal(gateway.callsOf('interpret').length, interpretations.length)

  const storage = memoryStorage()
  await prepareSeatEngine(async () => { throw new Error('must not write') }, { storage, storageKey: 'admin-binding', key: 'seat-key' })
  const stored = JSON.parse(storage.getItem('admin-binding'))
  stored.pending.phase = 'UNKNOWN'
  storage.setItem('admin-binding', JSON.stringify(stored))
  const adminGateway = createGateway({})
  const admin = new AssistantEngine({ gateway: adminGateway, storage, storageKey: 'admin-binding', accountType: 'ADMIN', now: () => NOW })
  assert.equal(admin.restore(), false)
  assert.equal(admin.currentPending(), null)
  const retry = await admin.say('重试')
  assert.match(retry.text, /当前没有结果不明的写入需要核对重试/)
  assert.equal(adminGateway.callsOf('submitSeat').length, 0)
  assert.equal(adminGateway.callsOf('interpret').length, 0)

  const cancelStorage = memoryStorage()
  cancelStorage.setItem('admin-cancel-binding', JSON.stringify({
    v: 1, binding: 'admin-cancel-binding',
    pending: { kind: 'reservation-cancel', phase: 'READY', fields: { id: 'M2-1' }, args: { id: 'M2-1' }, key: 'cancel-key' },
    last: null,
  }))
  const adminCancelGateway = createGateway({})
  const adminCancel = new AssistantEngine({ gateway: adminCancelGateway, storage: cancelStorage, storageKey: 'admin-cancel-binding', accountType: 'ADMIN', now: () => NOW })
  assert.equal(adminCancel.restore(), false)
  assert.equal(adminCancel.currentPending(), null)
  const confirmReply = await adminCancel.say('确认')
  assert.equal(confirmReply.pending, null)
  assert.match(confirmReply.text, /当前没有待确认的完整操作/)
  assert.equal(adminCancelGateway.callsOf('cancelReservation').length, 0)
})

test('empty, oversized and credential-like input is rejected before the model or storage', async () => {
  const storage = memoryStorage()
  const { engine, gateway } = makeEngine({}, { storage })
  for (const input of ['', '   \n ', 'a'.repeat(2501), 'Bearer abc', '帮我查 token：xyz', '我的密码: 123456', 'TOKEN：hidden']) {
    const reply = await engine.say(input)
    assert.equal(reply.error, true)
    assert.equal(reply.pending, null)
  }
  assert.equal(gateway.callsOf('interpret').length, 0)
  assert.equal(storage.map.size, 0)
})

test('model failures preserve the current ready draft and sanitize diagnostic data', async () => {
  let mode = 'seat'
  const gateway = createGateway({
    interpret: async () => {
      if (mode === 'seat') return clone(RESERVE_1201)
      throw Object.assign(new Error('模型暂不可用'), { status: 503, code: 10008 })
    },
    roomAvailability: async () => [{ room: room('1201', '第一教学楼 1201'), freeSeatCount: 1, seatCount: 1 }],
    seatMap: async () => ({ room: room('1201', '第一教学楼 1201'), usageDate: DATE, startAt: START, endAt: END, seats: [seat('seat-a17', 'A17')] }),
  })
  let keyNo = 0
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k', uuid: () => `key-${++keyNo}`, now: () => NOW })
  let reply = await engine.say('预约座位')
  const ready = clone(reply.pending)
  assert.equal(ready.phase, 'READY')
  mode = 'fail'
  reply = await engine.say('改成别的想法')
  assert.equal(reply.error, true)
  assert.match(reply.text, /请求未完成：模型暂不可用/)
  assert.equal(reply.pending.phase, 'READY')
  assert.deepEqual(reply.pending.args, ready.args)
  assert.equal(reply.pending.key, ready.key)
  assert.equal(gateway.callsOf('submitSeat').length, 0)

  const failing = createGateway({
    interpret: sequence({ intent: 'query_reservations' }),
    upcoming: async () => { throw { message: '请求参数有误', status: 400, code: 10001, data: { fieldErrors: [{ field: 'scope', message: '范围不合法' }], token: 'secret-value' } } },
  })
  const queryEngine = new AssistantEngine({ gateway: failing, storage: memoryStorage(), storageKey: 'q' })
  reply = await queryEngine.say('查我的预约')
  assert.equal(reply.error, true)
  assert.match(reply.text, /请求未完成：请求参数有误/)
  assert.ok(reply.items.some((item) => item.title === 'scope' && item.detail === '范围不合法'))
  assert.ok(!JSON.stringify(reply).includes('secret-value'))
})

test('clarify keeps a ready draft unless it clears fields, and clear hints downgrade it', async () => {
  const followup = [
    { intent: 'clarify', clarification: '能再说具体一点吗？' },
    { intent: 'clarify', clarification: '时间段不确定', clear: ['hours'] },
  ]
  const { engine, gateway } = await prepareSeatEngine(async () => { throw new Error('must not write') }, { followupInterpret: followup })
  const ready = clone(engine.currentPending())

  let reply = await engine.say('我还没想好')
  assert.match(reply.text, /能再说具体一点吗/)
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.key, ready.key)
  assert.deepEqual(reply.pending.args, ready.args)

  reply = await engine.say('时间不确认')
  assert.match(reply.text, /时间段不确定/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.args, undefined)
  assert.equal(reply.pending.key, undefined)
  assert.equal(reply.pending.preview, undefined)
  assert.equal(reply.pending.fields.startHour, undefined)
  assert.equal(reply.pending.fields.endHour, undefined)
  assert.equal(reply.pending.fields.date, DATE)
  assert.equal(reply.pending.fields.seatId, 'seat-a17')

  reply = await engine.say('确认')
  assert.match(reply.text, /还未准备完整/)
  assert.equal(gateway.callsOf('submitSeat').length, 0)
})

test('clarify without model clear still clears stale fields from explicit raw edit hints', async () => {
  const followup = [
    { intent: 'clarify', clarification: '时间说法有歧义' },
    { intent: 'clarify', clarification: '还需要确认教室', clear: ['roomId'] },
  ]
  const { engine, gateway } = await prepareSeatEngine(async () => { throw new Error('must not write') }, { followupInterpret: followup })
  let reply = await engine.say('改到9点半')
  assert.match(reply.text, /时间说法有歧义/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.startHour, undefined)
  assert.equal(reply.pending.fields.endHour, undefined)
  assert.equal(reply.pending.fields.date, DATE)
  assert.equal(reply.pending.key, undefined)

  // Rebuild a ready draft, then let the model clear roomId: seatId must not survive.
  const second = await prepareSeatEngine(async () => { throw new Error('must not write') }, { followupInterpret: [{ intent: 'clarify', clarification: '教室丢了', clear: ['roomId'] }] })
  reply = await second.engine.say('教室也不确定了')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.roomId, undefined)
  assert.equal(reply.pending.fields.seatId, undefined)
  assert.equal(reply.pending.args, undefined)
  assert.equal(gateway.callsOf('submitSeat').length, 0)
  assert.equal(second.gateway.callsOf('submitSeat').length, 0)
})

test('seat search, code matching, canonical ids, confirmation and duplicate confirmation', async () => {
  const roomA = room('1201', '第一教学楼 1201')
  const roomB = room('1202', '第一教学楼 1202')
  const seats = [seat('seat-a17', 'A17', 'FREE', true), seat('seat-occ', 'A18', 'OCCUPIED'), seat('seat-b01', 'B01', 'FREE')]
  const interpret = sequence(
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11 } },
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '第一教学楼 1201' } },
    { intent: 'reserve_seat', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '1201', seatId: 'a17' } },
  )
  const gateway = createGateway({
    interpret,
    roomAvailability: async () => [{ room: roomA, freeSeatCount: 2, seatCount: 3 }, { room: roomB, freeSeatCount: 0, seatCount: 3 }],
    seatMap: async (roomId, date, startAt, endAt) => {
      assert.equal(roomId, '1201')
      return { room: roomA, usageDate: date, startAt, endAt, seats }
    },
    submitSeat: async (input) => reservationRow({ id: 'M2-50', ...input, status: 'RESERVED' }),
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k', uuid: () => 'key-1', now: () => NOW })

  let reply = await engine.say('查明天9到11点可预约座位')
  assert.equal(gateway.callsOf('roomAvailability').length, 1)
  assert.deepEqual(gateway.callsOf('roomAvailability')[0].args, [DATE, START, END])
  assert.equal(gateway.callsOf('seatMap').length, 0)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.deepEqual(reply.pending.choices, [{ value: '1201', label: '第一教学楼 1201', detail: '房间编号 1201 · 空闲座位 2/3', field: 'roomId' }])
  assert.equal(reply.items.length, 1)
  assert.equal(reply.items[0].id, '1201')
  assert.equal(gateway.callsOf('submitSeat').length, 0)

  reply = await engine.say('就看第一教学楼 1201')
  assert.equal(reply.pending.fields.roomId, '1201')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.items.length, 2)
  assert.match(reply.text, /A17/)
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['seat-a17', 'seat-b01'])
  assert.equal(gateway.callsOf('seatMap')[0].args[0], '1201')
  assert.equal(gateway.callsOf('submitSeat').length, 0)

  reply = await engine.say('预约A17')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.seatId, 'seat-a17')
  assert.equal(reply.pending.key, 'key-1')
  assert.deepEqual(reply.pending.args, { seatId: 'seat-a17', usageDate: DATE, startAt: START, endAt: END })
  const preview = reply.pending.preview.join('\n')
  assert.match(preview, /个人座位预约/)
  assert.match(preview, /A17/)
  assert.match(preview, /09:00 - 11:00/)
  assert.equal(gateway.callsOf('submitSeat').length, 0)

  reply = await engine.say('确认')
  const submits = gateway.callsOf('submitSeat')
  assert.equal(submits.length, 1)
  assert.deepEqual(submits[0].args[0], { seatId: 'seat-a17', usageDate: DATE, startAt: START, endAt: END })
  assert.equal(submits[0].args[1], 'key-1')
  assert.equal(reply.pending, null)
  assert.equal(reply.result.outcome, 'success')
  assert.equal(reply.result.id, 'M2-50')
  assert.equal(reply.result.title, '预约成功')
  assert.match(reply.text, /M2-50/)
  assert.equal(engine.currentPending(), null)
  assert.equal(engine.currentResult().id, 'M2-50')

  reply = await engine.say('确认')
  assert.equal(gateway.callsOf('submitSeat').length, 1)
  assert.match(reply.text, /重复确认不会创建新的请求/)
  assert.equal(reply.result.outcome, 'success')
})

test('seat searches reject occupied or unknown seats and resolve rooms strictly', async () => {
  const roomA = room('1201', '第一教学楼 1201')
  const duplicateA = room('R1', '报告厅')
  const duplicateB = room('R2', '报告厅')
  const interpret = sequence(
    { intent: 'reserve_seat', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '1201', seatId: 'seat-occ' } },
    { intent: 'reserve_seat', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '1201', seatId: 'seat-nope' } },
    { intent: 'reserve_seat', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '报告厅', seatId: 'seat-a17' } },
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '9999' } },
  )
  const gateway = createGateway({
    interpret,
    roomAvailability: async () => [
      { room: roomA, freeSeatCount: 1, seatCount: 2 }, { room: duplicateA, freeSeatCount: 1, seatCount: 2 }, { room: duplicateB, freeSeatCount: 1, seatCount: 2 },
    ],
    seatMap: async () => ({ room: roomA, usageDate: DATE, startAt: START, endAt: END, seats: [seat('seat-a17', 'A17', 'FREE'), seat('seat-occ', 'A18', 'OCCUPIED')] }),
    submitSeat: async () => { throw new Error('must not write') },
  })
  let keyNo = 0
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k', uuid: () => `key-${++keyNo}` })

  let reply = await engine.say('预约 A18')
  assert.match(reply.text, /不可预约或不存在/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.seatId, undefined)
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['seat-a17'])
  assert.equal(reply.pending.args, undefined)

  reply = await engine.say('预约 seat-nope')
  assert.match(reply.text, /不可预约或不存在/)
  assert.equal(reply.pending.fields.seatId, undefined)
  assert.equal(reply.pending.args, undefined)

  reply = await engine.say('换到报告厅')
  assert.match(reply.text, /多个名称为“报告厅”的教室/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.roomId, '报告厅')
  assert.equal(reply.items.length, 2)

  reply = await engine.say('查9999')
  assert.match(reply.text, /没有找到编号或名称为“9999”的可预约教室/)
  assert.equal(reply.pending.fields.roomId, undefined)
  assert.equal(reply.pending.fields.seatId, undefined)
  assert.ok(reply.pending.choices.some((choice) => choice.value === '1201'))
  assert.equal(gateway.callsOf('submitSeat').length, 0)
})

test('seat searches and reservations honor campus and building filters without cross-campus fallback', async () => {
  const handanLibrary = room('R1', '理科图书馆 · 静思阅览室 · 3F', 8, 22, { campusName: '邯郸校区', buildingName: '理科图书馆' })
  const handanOther = room('R2', '文科图书馆 · 博雅自习室 · 2F', 8, 22, { campusName: '邯郸校区', buildingName: '文科图书馆' })
  const jiangwanLibrary = room('R3', '江湾图书馆 · 知行自习室 · 4F', 8, 22, { campusName: '江湾校区', buildingName: '江湾图书馆' })
  const jiangwanOther = room('R4', '数学学院 · 致远自习室', 8, 22, { campusName: '江湾校区', buildingName: '数学学院' })
  const handanFull = room('R5', '理科图书馆 · 满座自习室 · 5F', 8, 22, { campusName: '邯郸校区', buildingName: '理科图书馆' })
  const interpret = sequence(
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, campus: '邯郸', building: '图书馆' } },
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, campus: '江湾校区', building: '图书馆', roomId: '江湾图书馆 · 知行自习室 · 4F' } },
    { intent: 'reserve_seat', fields: { seatId: 'J1' } },
    { intent: 'reserve_seat', fields: { campus: '邯郸校区' } },
    { intent: 'search_seats', fields: { campus: '枫林校区', building: '图书馆' } },
    { intent: 'search_seats', clear: ['campus', 'building'] },
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, building: '图书馆' } },
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, campus: '邯郸校区', building: '满座' } },
  )
  const gateway = createGateway({
    interpret,
    roomAvailability: async () => [
      { room: handanLibrary, freeSeatCount: 2, seatCount: 3 },
      { room: handanOther, freeSeatCount: 1, seatCount: 2 },
      { room: jiangwanLibrary, freeSeatCount: 2, seatCount: 3 },
      { room: jiangwanOther, freeSeatCount: 4, seatCount: 6 },
      { room: handanFull, freeSeatCount: 0, seatCount: 2 },
    ],
    seatMap: async (roomId, date, startAt, endAt) => {
      assert.equal(roomId, 'R3')
      return { room: jiangwanLibrary, usageDate: date, startAt, endAt, seats: [seat('seat-j1', 'J1', 'FREE'), seat('seat-j2', 'J2', 'FREE')] }
    },
    submitSeat: async () => { throw new Error('must not write') },
  })
  let keyNo = 0
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k', uuid: () => `key-${++keyNo}`, now: () => NOW })

  let reply = await engine.say('查邯郸校区图书馆明天9到11点可预约座位')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.campus, '邯郸')
  assert.equal(reply.pending.fields.building, '图书馆')
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['R1', 'R2'])
  assert.deepEqual(reply.items.map((item) => item.id), ['R1', 'R2'])
  assert.match(reply.pending.choices[0].detail, /邯郸校区 · 理科图书馆 · 房间编号 R1/)
  assert.ok(!reply.pending.choices.some((choice) => choice.value === 'R5'))
  assert.doesNotMatch(JSON.stringify(reply), /江湾校区|江湾图书馆|R3|R4/)
  assert.equal(gateway.callsOf('seatMap').length, 0)

  reply = await engine.say('换到江湾校区图书馆 江湾图书馆 知行自习室 4F')
  assert.equal(reply.pending.fields.campus, '江湾校区')
  assert.equal(reply.pending.fields.roomId, 'R3')
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['seat-j1', 'seat-j2'])
  assert.equal(gateway.callsOf('seatMap').length, 1)

  reply = await engine.say('预约 J1')
  const contextBeforeReserve = JSON.parse(interpret.calls[2].context)
  assert.equal(contextBeforeReserve.fields.roomId, 'R3')
  assert.equal(contextBeforeReserve.fields.campus, '江湾校区')
  assert.equal(contextBeforeReserve.fields.building, '图书馆')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.seatId, 'seat-j1')
  assert.equal(reply.pending.fields.campus, '江湾校区')
  assert.equal(reply.pending.fields.building, '图书馆')
  assert.match(reply.pending.preview.join('\n'), /位置：江湾校区 · 江湾图书馆/)

  reply = await engine.say('只看邯郸校区')
  const contextBeforeSwitch = JSON.parse(interpret.calls[3].context)
  assert.equal(contextBeforeSwitch.fields.roomId, 'R3')
  assert.equal(contextBeforeSwitch.fields.seatId, 'seat-j1')
  assert.equal(contextBeforeSwitch.fields.campus, '江湾校区')
  assert.equal(contextBeforeSwitch.fields.building, '图书馆')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.campus, '邯郸校区')
  assert.equal(reply.pending.fields.seatId, undefined)
  assert.equal(reply.pending.fields.roomId, undefined)
  assert.equal(reply.pending.args, undefined)
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['R1', 'R2'])
  assert.deepEqual(reply.items.map((item) => item.id), ['R1', 'R2'])
  assert.doesNotMatch(reply.text, /江湾/)
  assert.equal(gateway.callsOf('submitSeat').length, 0)

  reply = await engine.say('查枫林校区图书馆')
  assert.equal(reply.error, true)
  assert.match(reply.text, /没有找到位于枫林校区 · 图书馆的可预约教室/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.choices, undefined)
  assert.equal(reply.items, undefined)
  assert.doesNotMatch(reply.text, /R1|R2|R3|R4/)

  reply = await engine.say('不限校区和楼宇了')
  assert.equal(reply.pending.fields.campus, undefined)
  assert.equal(reply.pending.fields.building, undefined)
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['R1', 'R2', 'R3', 'R4'])
  assert.match(reply.text, /以下教室在/)

  reply = await engine.say('只查图书馆')
  assert.equal(reply.pending.fields.campus, undefined)
  assert.equal(reply.pending.fields.building, '图书馆')
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['R1', 'R2', 'R3'])
  assert.ok(!reply.pending.choices.some((choice) => choice.value === 'R4' || choice.value === 'R5'))
  assert.doesNotMatch(reply.text, /数学学院/)

  reply = await engine.say('换到邯郸校区满座教室')
  assert.notEqual(reply.error, true)
  assert.match(reply.text, /没有找到位于邯郸校区 · 满座的可预约座位/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.choices, undefined)
  assert.equal(reply.items, undefined)
  assert.doesNotMatch(reply.text, /R1|R2|R3|R4|江湾/)
})

test('clarify clearing location downgrades a ready draft and invalidates its key and args', async () => {
  const roomA = room('R1', '理科图书馆 · 静思阅览室 · 3F', 8, 22, { campusName: '邯郸校区', buildingName: '理科图书馆' })
  const interpret = sequence(
    { intent: 'reserve_seat', fields: { date: DATE, startHour: 9, endHour: 11, campus: '邯郸校区', building: '图书馆', roomId: 'R1', seatId: 'J1' } },
    { intent: 'clarify', clarification: '位置先不确定', clear: ['campus', 'building'] },
  )
  const gateway = createGateway({
    interpret,
    roomAvailability: async () => [{ room: roomA, freeSeatCount: 1, seatCount: 1 }],
    seatMap: async () => ({ room: roomA, usageDate: DATE, startAt: START, endAt: END, seats: [seat('seat-j1', 'J1', 'FREE')] }),
    submitSeat: async () => { throw new Error('must not write') },
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k', uuid: () => 'key-1', now: () => NOW })
  let reply = await engine.say('预约明天9到11点 邯郸校区图书馆 R1 J1')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.campus, '邯郸校区')
  assert.equal(reply.pending.fields.building, '图书馆')
  assert.equal(reply.pending.key, 'key-1')

  reply = await engine.say('位置先不确定')
  assert.match(reply.text, /位置先不确定/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.args, undefined)
  assert.equal(reply.pending.key, undefined)
  assert.equal(reply.pending.preview, undefined)
  assert.equal(reply.pending.fields.campus, undefined)
  assert.equal(reply.pending.fields.building, undefined)
  assert.equal(gateway.callsOf('submitSeat').length, 0)
})

test('classroom application and eligible classroom queries honor campus and building filters', async () => {
  const handanLibrary = room('C1', '理科图书馆 报告厅', 8, 22, { campusName: '邯郸校区', buildingName: '理科图书馆' })
  const handanOther = room('C2', '第一教学楼 1201', 8, 22, { campusName: '邯郸校区', buildingName: '第一教学楼' })
  const jiangwanLibrary = room('C3', '江湾图书馆 报告厅', 8, 22, { campusName: '江湾校区', buildingName: '江湾图书馆' })
  const interpret = sequence(
    { intent: 'apply_classroom', fields: { date: DATE, startHour: 9, endHour: 11, campus: '邯郸校区', building: '图书馆' } },
    { intent: 'apply_classroom', fields: { roomId: '江湾图书馆 报告厅' } },
    { intent: 'query_eligible_classrooms', fields: { campus: '江湾校区', building: '图书馆' } },
    { intent: 'query_eligible_classrooms', fields: { campus: '枫林校区' } },
    { intent: 'apply_classroom', fields: { date: DATE, startHour: 9, endHour: 11, campus: '枫林校区' } },
  )
  const gateway = createGateway({
    interpret,
    eligibleClassrooms: async () => [handanLibrary, handanOther, jiangwanLibrary],
    submitClassroom: async () => { throw new Error('must not write') },
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k' })

  let reply = await engine.say('申请邯郸校区图书馆 明天9到11点整间教室')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.roomId, 'C1')
  assert.equal(reply.pending.choices, undefined)
  assert.deepEqual(reply.pending.args, { roomId: 'C1', startAt: START, endAt: END, purpose: '' })
  assert.match(reply.pending.preview.join('\n'), /理科图书馆 报告厅/)
  assert.match(reply.pending.preview.join('\n'), /位置：邯郸校区 · 理科图书馆/)
  assert.doesNotMatch(JSON.stringify(reply), /江湾校区|江湾图书馆|C3/)

  reply = await engine.say('就申请江湾图书馆报告厅')
  assert.match(reply.text, /在邯郸校区 · 图书馆的当前整间教室候选中没有找到教室/)
  assert.equal(reply.pending.fields.roomId, undefined)
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['C1'])
  assert.deepEqual(reply.items.map((item) => item.id), ['C1'])
  assert.doesNotMatch(JSON.stringify(reply.items), /江湾校区|江湾图书馆|C3/)

  const beforeReadOnly = clone(engine.currentPending())
  reply = await engine.say('江湾校区图书馆有哪些可借整间教室')
  assert.deepEqual(reply.items.map((item) => item.id), ['C3'])
  assert.match(reply.items[0].detail, /江湾校区 · 江湾图书馆 · 房间编号 C3/)
  assert.match(reply.text, /位于江湾校区 · 图书馆的可申请整间教室共 1 间/)
  assert.deepEqual(engine.currentPending(), beforeReadOnly)

  reply = await engine.say('枫林校区有哪些可借整间教室')
  assert.equal(reply.error, true)
  assert.equal(reply.items, undefined)
  assert.match(reply.text, /当前可申请整间教室中没有位于枫林校区的教室/)

  reply = await engine.say('申请枫林校区图书馆 明天9到11点整间教室')
  assert.equal(reply.error, true)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.choices, undefined)
  assert.equal(reply.items, undefined)
  assert.match(reply.text, /当前可申请整间教室中没有位于枫林校区 · 图书馆的教室/)
  assert.equal(gateway.callsOf('submitClassroom').length, 0)
})

test('seat requests without a room drop a seat hint and never pick defaults', async () => {
  const roomA = room('1201', '第一教学楼 1201')
  const interpret = sequence(
    { intent: 'reserve_seat', fields: { date: DATE, startHour: 9, endHour: 11, seatId: 'seat-a17' } },
    { intent: 'reserve_seat', fields: { roomId: '1201' } },
    { intent: 'reserve_seat', fields: {} },
  )
  const gateway = createGateway({
    interpret,
    roomAvailability: async () => [{ room: roomA, freeSeatCount: 1, seatCount: 1 }],
    seatMap: async () => ({ room: roomA, usageDate: DATE, startAt: START, endAt: END, seats: [seat('seat-a17', 'A17', 'FREE')] }),
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k' })
  let reply = await engine.say('预约 A17 明天9到11点')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.seatId, undefined)
  assert.equal(reply.pending.fields.roomId, undefined)
  assert.equal(gateway.callsOf('roomAvailability').length, 1)
  assert.equal(gateway.callsOf('seatMap').length, 0)
  assert.match(reply.text, /教室编号或名称/)

  reply = await engine.say('就1201吧')
  assert.equal(reply.pending.fields.roomId, '1201')
  assert.equal(reply.pending.fields.date, DATE)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(gateway.callsOf('seatMap').length, 1)
  assert.match(reply.text, /请选择/)
  assert.equal(gateway.callsOf('submitSeat').length, 0)

  // A request without date or hours never guesses a default window.
  const noTime = makeEngine({ interpret: sequence({ intent: 'reserve_seat', fields: {} }) })
  reply = await noTime.engine.say('预约座位')
  assert.match(reply.text, /请补充日期/)
  assert.match(reply.text, /整点时段/)
  assert.equal(noTime.gateway.callsOf('roomAvailability').length, 0)
  assert.equal(noTime.gateway.callsOf('seatMap').length, 0)
  assert.equal(noTime.gateway.callsOf('submitSeat').length, 0)
})

test('rebook keeps the original room and seat with a new date and hour window', async () => {
  const roomA = room('1201', '第一教学楼 1201')
  const original = reservationRow({ id: 'M2-1', status: 'COMPLETED', usageDate: '2026-12-10', startAt: hourInstant('2026-12-10', 9), endAt: hourInstant('2026-12-10', 11) })
  const start14 = hourInstant(DATE, 14)
  const end16 = hourInstant(DATE, 16)
  const interpret = sequence(
    { intent: 'rebook_seat', fields: { id: 'M2-1' } },
    { intent: 'rebook_seat', fields: { date: DATE, startHour: 14, endHour: 16 } },
    { intent: 'rebook_seat', fields: { id: 'M2-1', date: DATE, startHour: 14, endHour: 16, roomId: '9999', seatId: 'seat-evil' } },
  )
  const gateway = createGateway({
    interpret,
    reservation: async (id) => { assert.equal(id, 'M2-1'); return clone(original) },
    seatMap: async (roomId, date, startAt, endAt) => {
      assert.equal(roomId, '1201')
      return { room: roomA, usageDate: date, startAt, endAt, seats: [seat('seat-a17', 'A17', 'FREE', true)] }
    },
    submitSeat: async (input) => reservationRow({ id: 'M2-2', ...input, status: 'RESERVED' }),
  })
  let keyNo = 0
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k', uuid: () => `key-${++keyNo}`, now: () => NOW })

  let reply = await engine.say('再约 M2-1')
  assert.equal(gateway.callsOf('reservation').length, 1)
  assert.match(reply.text, /已找到原预约同席/)
  assert.match(reply.text, /不会沿用原预约时段/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.id, 'M2-1')
  assert.equal(gateway.callsOf('seatMap').length, 0)

  reply = await engine.say('明天下午2到4点')
  assert.equal(gateway.callsOf('seatMap').length, 1)
  assert.deepEqual(gateway.callsOf('seatMap')[0].args, ['1201', DATE, start14, end16])
  assert.equal(reply.pending.phase, 'READY')
  assert.deepEqual(reply.pending.args, { seatId: 'seat-a17', usageDate: DATE, startAt: start14, endAt: end16 })
  assert.equal(reply.pending.key, 'key-1')
  const preview = reply.pending.preview.join('\n')
  assert.match(preview, /同席再约/)
  assert.match(preview, /原预约编号：M2-1/)
  assert.match(preview, /14:00 - 16:00/)

  reply = await engine.say('确认')
  assert.equal(gateway.callsOf('submitSeat').length, 1)
  assert.deepEqual(gateway.callsOf('submitSeat')[0].args[0], { seatId: 'seat-a17', usageDate: DATE, startAt: start14, endAt: end16 })
  assert.equal(reply.result.title, '同席再约：预约成功')
  assert.match(reply.text, /同席再约/)
  assert.equal(reply.pending, null)

  reply = await engine.say('再约 M2-1 明天14到16点')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.roomId, undefined)
  assert.equal(reply.pending.fields.seatId, undefined)
  assert.equal(reply.pending.args.seatId, 'seat-a17')
  assert.equal(reply.pending.key, 'key-2')
  assert.equal(gateway.callsOf('submitSeat').length, 1)
})

test('rebook asks for the reservation id and new time, and refuses unavailable original seats', async () => {
  const roomA = room('1201', '第一教学楼 1201')
  const original = reservationRow({ id: 'M2-1', status: 'COMPLETED' })
  const missingId = makeEngine({
    interpret: sequence({ intent: 'rebook_seat', fields: { date: DATE, startHour: 9, endHour: 11 } }),
    reservation: async () => { throw new Error('must not fetch without id') },
  })
  let reply = await missingId.engine.say('再约明天9到11点')
  assert.match(reply.text, /历史预约编号/)
  assert.doesNotMatch(reply.text, /不会沿用原预约时段/)
  assert.equal(missingId.gateway.callsOf('reservation').length, 0)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.date, DATE)

  const noTimeNoId = makeEngine({
    interpret: sequence({ intent: 'rebook_seat', fields: {} }),
    reservation: async () => { throw new Error('must not fetch without id') },
  })
  reply = await noTimeNoId.engine.say('再约一次')
  assert.match(reply.text, /历史预约编号/)
  assert.match(reply.text, /不会沿用原预约时段/)
  assert.match(reply.text, /并补充日期/)
  assert.equal(noTimeNoId.gateway.callsOf('reservation').length, 0)

  const missingTime = makeEngine({
    interpret: sequence({ intent: 'rebook_seat', fields: { id: 'M2-1' } }),
    reservation: async () => clone(original),
    seatMap: async () => { throw new Error('must not fetch seat map without time') },
  })
  reply = await missingTime.engine.say('再约 M2-1')
  assert.match(reply.text, /不会沿用原预约时段/)
  assert.match(reply.text, /请提供日期/)
  assert.equal(missingTime.gateway.callsOf('reservation').length, 1)
  assert.equal(missingTime.gateway.callsOf('seatMap').length, 0)

  const unavailable = makeEngine({
    interpret: sequence({ intent: 'rebook_seat', fields: { id: 'M2-1', date: DATE, startHour: 9, endHour: 11 } }),
    reservation: async () => clone(original),
    seatMap: async () => ({ room: roomA, usageDate: DATE, startAt: START, endAt: END, seats: [seat('seat-a17', 'A17', 'OCCUPIED')] }),
  })
  reply = await unavailable.engine.say('再约 M2-1 明天9到11点')
  assert.match(reply.text, /当前不可预约，请更换日期或时段/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.date, DATE)
  assert.equal(reply.pending.args, undefined)
  reply = await unavailable.engine.say('确认')
  assert.equal(unavailable.gateway.callsOf('submitSeat').length, 0)

  const noSeatInfo = makeEngine({
    interpret: sequence({ intent: 'rebook_seat', fields: { id: 'M2-1', date: DATE, startHour: 9, endHour: 11 } }),
    reservation: async () => reservationRow({ id: 'M2-1', seatId: null, studyRoomId: null }),
    seatMap: async () => { throw new Error('must not guess a room') },
  })
  reply = await noSeatInfo.engine.say('再约 M2-1 明天9到11点')
  assert.match(reply.text, /未能确定该历史预约的教室或座位信息/)
  assert.equal(noSeatInfo.gateway.callsOf('seatMap').length, 0)
})

test('classroom application resolves eligible rooms by id or name and honours sync pending receipts', async () => {
  const hall = room('R1', '报告厅', 8, 22)
  const interpret = sequence(
    { intent: 'apply_classroom', fields: { date: DATE, startHour: 9, endHour: 11 } },
    { intent: 'apply_classroom', fields: { roomId: '报告厅', purpose: '班会', rating: 5, id: 'nope' } },
  )
  const gateway = createGateway({
    interpret,
    eligibleClassrooms: async () => [hall],
    submitClassroom: async (input, key) => applicationRow({ id: 'M2-100', ...input, status: 'PENDING_INITIAL', syncStatus: 'PENDING', roomName: '报告厅' }),
  })
  let keyNo = 0
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k', uuid: () => `key-${++keyNo}`, now: () => NOW })

  let reply = await engine.say('申请整间教室 明天9到11点')
  assert.equal(gateway.callsOf('eligibleClassrooms').length, 1)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['R1'])
  assert.equal(reply.items.length, 1)

  reply = await engine.say('申请报告厅，用途：班会')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.roomId, 'R1')
  assert.equal(reply.pending.fields.rating, undefined)
  assert.equal(reply.pending.fields.id, undefined)
  assert.deepEqual(reply.pending.args, { roomId: 'R1', startAt: START, endAt: END, purpose: '班会' })
  assert.equal(reply.pending.key, 'key-1')
  const preview = reply.pending.preview.join('\n')
  assert.match(preview, /整间教室申请/)
  assert.match(preview, /报告厅（编号 R1）/)
  assert.match(preview, /用途：班会/)
  assert.match(preview, /09:00 - 11:00/)

  reply = await engine.say('确认')
  assert.equal(gateway.callsOf('submitClassroom').length, 1)
  assert.deepEqual(gateway.callsOf('submitClassroom')[0].args[0], { roomId: 'R1', startAt: START, endAt: END, purpose: '班会' })
  assert.equal(gateway.callsOf('submitClassroom')[0].args[1], 'key-1')
  assert.equal(reply.pending, null)
  assert.equal(reply.result.outcome, 'success')
  assert.equal(reply.result.syncPending, true)
  assert.match(reply.text, /当前状态：待初审/)
  assert.match(reply.text, /跨模块结果仍待核对/)
  assert.match(reply.result.items[0].detail, /待初审/)
})

test('classroom application handles missing time, ambiguous names and unknown rooms', async () => {
  const hall = room('R1', '报告厅', 8, 22)
  const duplicate = room('R2', '报告厅', 8, 22)
  const interpret = sequence(
    { intent: 'apply_classroom', fields: { roomId: '报告厅' } },
    { intent: 'apply_classroom', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '报告厅' } },
    { intent: 'apply_classroom', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '不存在的教室' } },
  )
  let rooms = [hall]
  const gateway = createGateway({
    interpret,
    eligibleClassrooms: async () => rooms,
    submitClassroom: async () => { throw new Error('must not write') },
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k' })

  let reply = await engine.say('申请整间教室')
  assert.match(reply.text, /请补充日期/)
  assert.match(reply.text, /整点时段/)
  assert.equal(gateway.callsOf('eligibleClassrooms').length, 0)
  assert.equal(reply.pending.fields.roomId, '报告厅')

  rooms = [hall, duplicate]
  reply = await engine.say('报告厅 明天9到11点')
  assert.match(reply.text, /多个名称为“报告厅”的教室/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.items.length, 2)
  assert.equal(gateway.callsOf('submitClassroom').length, 0)

  rooms = [hall]
  reply = await engine.say('就申请不存在的教室')
  assert.match(reply.text, /不在当前整间教室候选中/)
  assert.equal(reply.pending.fields.roomId, undefined)
  assert.ok(reply.pending.choices.some((choice) => choice.value === 'R1'))
  reply = await engine.say('确认')
  assert.equal(gateway.callsOf('submitClassroom').length, 0)
  assert.match(reply.text, /还未准备完整/)
})

test('repair drafts collect required fields before ready and submit once', async () => {
  const interpret = sequence(
    { intent: 'create_repair', fields: { roomId: '12', title: '灯不亮' } },
    { intent: 'create_repair', fields: { description: '第二排照明无法开启' } },
  )
  const gateway = createGateway({
    interpret,
    submitRepair: async (input, key) => repairRow({ id: 'M3-10', ...input, status: 'CREATED', syncStatus: 'PENDING' }),
  })
  let keyNo = 0
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k', uuid: () => `key-${++keyNo}`, now: () => NOW })
  let reply = await engine.say('报修 房间12 标题：灯不亮')
  assert.match(reply.text, /故障描述/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.roomId, '12')

  reply = await engine.say('描述：第二排照明无法开启')
  assert.equal(reply.pending.phase, 'READY')
  assert.deepEqual(reply.pending.args, { roomId: '12', title: '灯不亮', description: '第二排照明无法开启' })
  assert.equal(reply.pending.key, 'key-1')
  assert.match(reply.pending.preview.join('\n'), /描述：第二排照明无法开启/)

  reply = await engine.say('确认')
  assert.equal(gateway.callsOf('submitRepair').length, 1)
  assert.deepEqual(gateway.callsOf('submitRepair')[0].args[0], { roomId: '12', title: '灯不亮', description: '第二排照明无法开启' })
  assert.equal(gateway.callsOf('submitRepair')[0].args[1], 'key-1')
  assert.equal(reply.pending, null)
  assert.equal(reply.result.outcome, 'success')
  assert.match(reply.text, /当前状态：已报修/)
  assert.match(reply.text, /跨模块结果仍待核对/)
})

test('classroom actions require an id, support sync without comment, and switching action keeps only the id', async () => {
  const interpret = sequence(
    { intent: 'classroom_action', action: 'rejection', fields: {} },
    { intent: 'classroom_action', action: 'rejection', fields: { id: 'M2-1', comment: '材料不全', rating: 5 } },
    { intent: 'classroom_action', action: 'sync', fields: { id: 'M2-2' } },
  )
  const gateway = createGateway({
    interpret,
    submitClassroomAction: async (id, action) => applicationRow({ id, status: action === 'rejection' ? 'REJECTED' : 'APPROVED', syncStatus: 'CONFIRMED' }),
  })
  let keyNo = 0
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k', uuid: () => `key-${++keyNo}`, now: () => NOW })

  let reply = await engine.say('驳回这个申请')
  assert.match(reply.text, /请提供要处理的整教室申请编号/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(gateway.callsOf('submitClassroomAction').length, 0)

  reply = await engine.say('驳回 M2-1，材料不全')
  assert.equal(reply.pending.phase, 'READY')
  assert.deepEqual(reply.pending.args, { id: 'M2-1', action: 'rejection', comment: '材料不全' })
  assert.equal(reply.pending.key, 'key-1')
  const preview = reply.pending.preview.join('\n')
  assert.match(preview, /驳回申请/)
  assert.match(preview, /备注：材料不全/)

  reply = await engine.say('确认')
  assert.equal(gateway.callsOf('submitClassroomAction').length, 1)
  assert.deepEqual(gateway.callsOf('submitClassroomAction')[0].args, ['M2-1', 'rejection', '材料不全'])
  assert.equal(reply.pending, null)
  assert.match(reply.text, /执行“驳回申请”/)
  assert.match(reply.text, /当前状态：已驳回/)

  reply = await engine.say('核对 M2-2')
  assert.equal(reply.pending.phase, 'READY')
  assert.deepEqual(reply.pending.args, { id: 'M2-2', action: 'sync' })
  assert.equal(Object.hasOwn(reply.pending.args, 'comment'), false)
  assert.doesNotMatch(reply.pending.preview.join('\n'), /备注/)
  reply = await engine.say('确认')
  assert.equal(gateway.callsOf('submitClassroomAction').length, 2)
  assert.deepEqual(gateway.callsOf('submitClassroomAction')[1].args, ['M2-2', 'sync', ''])
  assert.match(reply.text, /执行“核对占用结果”/)

  // Switching from a ready rejection draft to sync must drop the old comment and key.
  const switching = makeEngine({
    interpret: sequence(
      { intent: 'classroom_action', action: 'rejection', fields: { id: 'M2-1', comment: '旧备注' } },
      { intent: 'classroom_action', action: 'sync', fields: {} },
    ),
    submitClassroomAction: async (id, action) => applicationRow({ id, status: 'APPROVED' }),
  }, { now: () => NOW })
  reply = await switching.engine.say('驳回 M2-1，旧备注')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.comment, '旧备注')
  reply = await switching.engine.say('改为核对')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.action, 'sync')
  assert.equal(reply.pending.fields.id, 'M2-1')
  assert.equal(reply.pending.fields.comment, undefined)
  assert.deepEqual(reply.pending.args, { id: 'M2-1', action: 'sync' })
  assert.equal(reply.pending.key, 'key-2')
  assert.doesNotMatch(reply.pending.preview.join('\n'), /备注/)
  await switching.engine.say('确认')
  assert.equal(switching.gateway.callsOf('submitClassroomAction').length, 1)
  assert.deepEqual(switching.gateway.callsOf('submitClassroomAction')[0].args, ['M2-1', 'sync', ''])
})

test('invalid action values and unknown intents degrade to clarification without writes', async () => {
  const badAction = makeEngine({
    interpret: sequence({ intent: 'classroom_action', action: 'drop', fields: { id: 'M2-1' } }),
  })
  let reply = await badAction.engine.say('把这个申请删掉')
  assert.match(reply.text, /请明确要执行的工单或申请操作/)
  assert.equal(reply.pending, null)
  assert.equal(badAction.gateway.callsOf('submitClassroomAction').length, 0)

  const unknownIntent = makeEngine({
    interpret: sequence({ intent: 'delete_all', fields: { id: 'M2-1' } }),
  })
  reply = await unknownIntent.engine.say('全部删除')
  assert.match(reply.text, /我暂时没有理解这个请求/)
  assert.equal(reply.pending, null)
  assert.equal(unknownIntent.gateway.callsOf('interpret').length, 1)
})

test('repair actions verify allowed actions, request assignment/evaluation data, and pass no body otherwise', async () => {
  const orders = {
    'M3-1': repairRow({ id: 'M3-1', status: 'CREATED', allowedActions: ['assignment'] }),
    'M3-2': repairRow({ id: 'M3-2', title: '空调故障', status: 'ACCEPTED', allowedActions: ['evaluation'] }),
    'M3-3': repairRow({ id: 'M3-3', title: '门锁损坏', status: 'AWAITING_ACCEPTANCE', allowedActions: ['acceptance', 'sync'] }),
  }
  const interpret = sequence(
    { intent: 'repair_action', action: 'assignment', fields: { id: 'M3-1', comment: '不应带入' } },
    { intent: 'repair_action', action: 'assignment', fields: { assigneeAccountId: '35' } },
    { intent: 'repair_action', action: 'evaluation', fields: { id: 'M3-2', rating: 4.5, comment: '维修及时' } },
    { intent: 'repair_action', action: 'evaluation', fields: { id: 'M3-2', rating: 5, comment: '维修及时' } },
    { intent: 'repair_action', action: 'acceptance', fields: { id: 'M3-3' } },
    { intent: 'repair_action', action: 'start', fields: { id: 'M3-3' } },
    { intent: 'repair_action', action: 'start', fields: {} },
  )
  const gateway = createGateway({
    interpret,
    repair: async (id) => clone(orders[id]),
    submitRepairAction: async (id, action, data) => repairRow({
      id, status: action === 'assignment' ? 'ASSIGNED' : action === 'evaluation' ? 'ACCEPTED' : action === 'acceptance' ? 'ACCEPTED' : 'IN_REPAIR',
      assigneeAccountId: action === 'assignment' ? '35' : null, assigneeName: action === 'assignment' ? '王师傅' : null, rating: action === 'evaluation' ? 5 : null,
    }),
  })
  let keyNo = 0
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k', uuid: () => `key-${++keyNo}`, now: () => NOW })

  let reply = await engine.say('派单 M3-1')
  assert.match(reply.text, /请提供要派单的维修员账号编号/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(gateway.callsOf('repair').length, 1)

  reply = await engine.say('给35')
  assert.equal(reply.pending.phase, 'READY')
  assert.deepEqual(reply.pending.args, { id: 'M3-1', action: 'assignment', assigneeAccountId: '35' })
  assert.equal(reply.pending.key, 'key-1')
  const assignmentPreview = reply.pending.preview.join('\n')
  assert.match(assignmentPreview, /派单/)
  assert.match(assignmentPreview, /维修员账号：35/)
  assert.doesNotMatch(assignmentPreview, /不应带入/)

  reply = await engine.say('确认')
  assert.deepEqual(gateway.callsOf('submitRepairAction')[0].args, ['M3-1', 'assignment', { assigneeAccountId: '35' }])
  assert.match(reply.text, /执行“派单”/)
  assert.match(reply.text, /已派单/)
  assert.equal(reply.pending, null)

  reply = await engine.say('评价 M3-2 4.5分 维修及时')
  assert.match(reply.text, /请给出 1 到 5 的整数评分/)
  assert.equal(reply.pending.fields.rating, undefined)
  assert.equal(reply.pending.fields.comment, '维修及时')

  reply = await engine.say('5分 评语：维修及时')
  assert.equal(reply.pending.phase, 'READY')
  assert.deepEqual(reply.pending.args, { id: 'M3-2', action: 'evaluation', rating: 5, comment: '维修及时' })
  assert.equal(reply.pending.key, 'key-2')
  reply = await engine.say('确认')
  assert.deepEqual(gateway.callsOf('submitRepairAction')[1].args, ['M3-2', 'evaluation', { rating: 5, comment: '维修及时' }])

  reply = await engine.say('验收通过 M3-3')
  assert.equal(reply.pending.phase, 'READY')
  assert.deepEqual(reply.pending.args, { id: 'M3-3', action: 'acceptance' })
  reply = await engine.say('确认')
  assert.deepEqual(gateway.callsOf('submitRepairAction')[2].args, ['M3-3', 'acceptance'])
  assert.equal(gateway.callsOf('submitRepairAction')[2].args.length, 2)

  reply = await engine.say('开工 M3-3')
  assert.match(reply.text, /原服务当前不允许对工单 M3-3 执行“进入维修”/)
  assert.match(reply.text, /未创建可提交草稿/)
  assert.equal(reply.pending, null)
  assert.match(reply.items[0].detail, /状态：完工待验收/)
  assert.match(reply.items[0].detail, /可执行：验收通过、核对并重试同步/)

  const repairCallsBefore = gateway.callsOf('repair').length
  reply = await engine.say('开工')
  assert.match(reply.text, /请提供要处理的维修工单编号/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(gateway.callsOf('repair').length, repairCallsBefore)
  assert.equal(gateway.callsOf('submitRepairAction').length, 3)
})

test('switching repair action keeps only the ticket id and clears old rating and comment', async () => {
  const order = repairRow({ id: 'M3-2', status: 'ACCEPTED', allowedActions: ['evaluation', 'assignment'] })
  const { engine, gateway } = makeEngine({
    interpret: sequence(
      { intent: 'repair_action', action: 'evaluation', fields: { id: 'M3-2', rating: 4, comment: '不错' } },
      { intent: 'repair_action', action: 'assignment', fields: {} },
      { intent: 'repair_action', action: 'assignment', fields: { assigneeAccountId: '35' } },
    ),
    repair: async () => clone(order),
    submitRepairAction: async (id, action) => repairRow({ id, status: 'ASSIGNED' }),
  })
  let reply = await engine.say('评价 M3-2 4分 不错')
  assert.equal(reply.pending.phase, 'READY')
  assert.deepEqual(reply.pending.args, { id: 'M3-2', action: 'evaluation', rating: 4, comment: '不错' })

  reply = await engine.say('改成派单 M3-2')
  assert.match(reply.text, /请提供要派单的维修员账号编号/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.action, 'assignment')
  assert.equal(reply.pending.fields.id, 'M3-2')
  assert.equal(reply.pending.fields.rating, undefined)
  assert.equal(reply.pending.fields.comment, undefined)
  assert.equal(reply.pending.args, undefined)
  assert.equal(reply.pending.key, undefined)

  reply = await engine.say('给35')
  assert.equal(reply.pending.phase, 'READY')
  assert.deepEqual(reply.pending.args, { id: 'M3-2', action: 'assignment', assigneeAccountId: '35' })
  assert.equal(reply.pending.key, 'key-2')
  assert.equal(gateway.callsOf('submitRepairAction').length, 0)
})

test('reservation and history queries map to read-only APIs with paging notes and id prompts', async () => {
  const interpret = sequence(
    { intent: 'query_history' },
    { intent: 'query_reservations' },
    { intent: 'query_reservation' },
    { intent: 'query_reservation', fields: { id: 'M2-1' } },
  )
  const gateway = createGateway({
    interpret,
    history: async () => ({ items: [reservationRow({ id: 'M2-9', status: 'COMPLETED' })], total: 25, pageNo: 1, pageSize: 20 }),
    upcoming: async () => ({ items: [], total: 0, pageNo: 1, pageSize: 20 }),
    reservation: async (id) => reservationRow({ id, status: 'RESERVED' }),
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k' })
  let reply = await engine.say('查历史预约')
  assert.equal(gateway.callsOf('history').length, 1)
  assert.match(reply.text, /历史预约共 25 条/)
  assert.match(reply.text, /这里显示前 1 条/)
  assert.equal(reply.items.length, 1)
  assert.match(reply.items[0].title, /第一教学楼 1201 · A17/)
  assert.match(reply.items[0].detail, /已完成/)
  assert.equal(reply.pending, null)

  reply = await engine.say('查我的预约')
  assert.equal(gateway.callsOf('upcoming').length, 1)
  assert.match(reply.text, /当前没有查询到你的预约记录/)
  assert.equal(reply.items, undefined)

  reply = await engine.say('查预约')
  assert.match(reply.text, /请提供要查询的预约编号/)
  assert.equal(gateway.callsOf('reservation').length, 0)

  reply = await engine.say('查预约 M2-1')
  assert.deepEqual(gateway.callsOf('reservation')[0].args, ['M2-1'])
  assert.match(reply.text, /预约 M2-1/)
  assert.match(reply.text, /待签到/)
  assert.equal(reply.items.length, 1)
  assert.equal(gateway.callsOf('submitSeat').length, 0)
  assert.equal(gateway.callsOf('interpret').length, 4)
})

test('classroom queries enforce scope whitelist and show sync pending state', async () => {
  const interpret = sequence(
    { intent: 'query_applications', scope: 'review' },
    { intent: 'query_applications', scope: 'everyone' },
    { intent: 'query_application' },
    { intent: 'query_application', fields: { id: 'M2-100' } },
    { intent: 'query_eligible_classrooms' },
  )
  const gateway = createGateway({
    interpret,
    applications: async (scope) => ({ items: [applicationRow({ scope })], total: scope === 'review' ? 21 : 1, pageNo: 1, pageSize: 20 }),
    application: async (id) => applicationRow({ id, syncStatus: 'PENDING', status: 'CONFIRMING', purpose: null }),
    eligibleClassrooms: async () => [room('R1', '报告厅', 8, 22)],
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k' })
  let reply = await engine.say('查待审批整教室申请')
  assert.deepEqual(gateway.callsOf('applications')[0].args, ['review'])
  assert.match(reply.text, /审批范围内整教室申请共 21 条/)
  assert.match(reply.text, /这里显示前 1 条/)
  assert.equal(reply.items.length, 1)
  assert.match(reply.items[0].detail, /待初审/)
  assert.match(reply.items[0].detail, /申请人 小明/)

  reply = await engine.say('查整教室申请')
  assert.deepEqual(gateway.callsOf('applications')[1].args, ['mine'])
  assert.match(reply.text, /我的整教室申请共 1 条/)

  reply = await engine.say('查整教室申请详情')
  assert.match(reply.text, /请提供要查询的整教室申请编号/)
  assert.equal(gateway.callsOf('application').length, 0)

  reply = await engine.say('查 M2-100')
  assert.deepEqual(gateway.callsOf('application')[0].args, ['M2-100'])
  assert.match(reply.text, /占用结果待核对/)
  assert.match(reply.text, /用途：未填写/)
  assert.equal(reply.items.length, 1)

  reply = await engine.say('查可借整间教室')
  assert.equal(gateway.callsOf('eligibleClassrooms').length, 1)
  assert.match(reply.text, /当前可申请整间教室共 1 间/)
  assert.equal(reply.items.length, 1)
  assert.match(reply.items[0].detail, /开放 08:00-22:00/)
})

test('repair queries enforce scope whitelist and expose sync, assignee and escalation details', async () => {
  const interpret = sequence(
    { intent: 'query_repairs', scope: 'managed' },
    { intent: 'query_repairs', scope: 'everyone' },
    { intent: 'query_repairs', scope: 'escalated' },
    { intent: 'query_repair' },
    { intent: 'query_repair', fields: { id: 'M3-1' } },
    { intent: 'query_assignees' },
    { intent: 'query_assignees', fields: { roomId: '12' } },
  )
  let assigneeItems = [{ accountId: '35', name: '王师傅' }]
  const gateway = createGateway({
    interpret,
    repairs: async (scope) => ({ items: [repairRow({ id: `M3-${scope}`, syncStatus: scope === 'managed' ? 'PENDING' : 'CONFIRMED', assigneeName: '王师傅' })], total: 1, pageNo: 1, pageSize: 20 }),
    repair: async (id) => repairRow({ id, syncStatus: 'REJECTED', assigneeName: '王师傅', lastSyncError: '占用释放失败' }),
    assignees: async () => ({ items: assigneeItems, total: assigneeItems.length, pageNo: 1, pageSize: 20 }),
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k' })
  let reply = await engine.say('查维修待办')
  assert.deepEqual(gateway.callsOf('repairs')[0].args, ['managed'])
  assert.match(reply.text, /管理范围内工单共 1 条/)
  assert.match(reply.items[0].detail, /同步待确认/)
  assert.match(reply.items[0].detail, /维修员 王师傅/)

  reply = await engine.say('查全部工单')
  assert.deepEqual(gateway.callsOf('repairs')[1].args, ['mine'])
  assert.match(reply.text, /我的报修共 1 条/)

  reply = await engine.say('查升级工单')
  assert.deepEqual(gateway.callsOf('repairs')[2].args, ['escalated'])
  assert.match(reply.text, /超时升级工单共 1 条/)

  reply = await engine.say('查报修详情')
  assert.match(reply.text, /请提供要查询的维修工单编号/)
  assert.equal(gateway.callsOf('repair').length, 0)

  reply = await engine.say('查报修 M3-1')
  assert.deepEqual(gateway.callsOf('repair')[0].args, ['M3-1'])
  assert.match(reply.text, /同步被拒绝/)
  assert.match(reply.text, /维修员：王师傅/)
  assert.match(reply.text, /同步说明：占用释放失败/)
  assert.equal(reply.items.length, 1)

  reply = await engine.say('可派维修员')
  assert.match(reply.text, /请提供要查询可派维修员的教室编号/)
  assert.equal(gateway.callsOf('assignees').length, 0)

  reply = await engine.say('房间12可派维修员')
  assert.deepEqual(gateway.callsOf('assignees')[0].args, ['12'])
  assert.match(reply.text, /教室 12 当前可派维修员共 1 人/)
  assert.match(reply.items[0].title, /王师傅（账号 35）/)

  assigneeItems = []
  const emptyAssignees = makeEngine({
    interpret: sequence({ intent: 'query_assignees', fields: { roomId: '12' } }),
    assignees: async () => ({ items: [], total: 0, pageNo: 1, pageSize: 20 }),
  })
  reply = await emptyAssignees.engine.say('房间12可派维修员')
  assert.match(reply.text, /教室 12 当前没有可派维修员/)
  assert.equal(reply.items, undefined)
})

test('read-only queries never alter a ready pending draft', async () => {
  const { engine, gateway } = await prepareSeatEngine(async () => { throw new Error('must not write') }, {
    followupInterpret: [{ intent: 'query_history' }],
  })
  const before = clone(engine.currentPending())
  const reply = await engine.say('先看看我的历史预约')
  assert.equal(gateway.callsOf('history').length, 1)
  assert.equal(reply.result, undefined)
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.key, before.key)
  assert.deepEqual(reply.pending.args, before.args)
  assert.deepEqual(engine.currentPending(), before)
  assert.equal(gateway.callsOf('submitSeat').length, 0)
})

test('editing a ready seat draft revalidates and mints a new key, and changing rooms clears the seat', async () => {
  const roomA = room('1201', '第一教学楼 1201')
  const roomB = room('1202', '第一教学楼 1202')
  const start10 = hourInstant(DATE, 10)
  const end12 = hourInstant(DATE, 12)
  const interpret = sequence(
    RESERVE_1201,
    { intent: 'reserve_seat', fields: { date: NEXT_DATE, startHour: 10, endHour: 12 } },
    { intent: 'reserve_seat', fields: { roomId: '1202' } },
    { intent: 'reserve_seat', fields: { seatId: 'B01' } },
  )
  const gateway = createGateway({
    interpret,
    roomAvailability: async () => [
      { room: roomA, freeSeatCount: 2, seatCount: 2 }, { room: roomB, freeSeatCount: 1, seatCount: 1 },
    ],
    seatMap: async (roomId, date, startAt, endAt) => {
      if (roomId === '1201') return { room: roomA, usageDate: date, startAt, endAt, seats: [seat('seat-a17', 'A17', 'FREE')] }
      return { room: roomB, usageDate: date, startAt, endAt, seats: [seat('seat-b01', 'B01', 'FREE')] }
    },
    submitSeat: async (input) => reservationRow({ id: 'M2-edit', ...input }),
  })
  let keyNo = 0
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k', uuid: () => `key-${++keyNo}`, now: () => NOW })

  let reply = await engine.say('预约明天9到11点 1201 A17')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.key, 'key-1')

  reply = await engine.say('改到明天10到12点')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.key, 'key-2')
  assert.equal(reply.pending.fields.seatId, 'seat-a17')
  assert.deepEqual(reply.pending.args, { seatId: 'seat-a17', usageDate: NEXT_DATE, startAt: hourInstant(NEXT_DATE, 10), endAt: hourInstant(NEXT_DATE, 12) })
  assert.match(reply.pending.preview.join('\n'), /2026-12-17/)
  assert.match(reply.pending.preview.join('\n'), /10:00 - 12:00/)
  assert.equal(gateway.callsOf('submitSeat').length, 0)

  reply = await engine.say('换到1202教室')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.roomId, '1202')
  assert.equal(reply.pending.fields.seatId, undefined)
  assert.equal(reply.pending.args, undefined)
  assert.equal(reply.pending.key, undefined)
  assert.equal(reply.pending.fields.date, NEXT_DATE)
  assert.equal(reply.pending.fields.startHour, 10)
  assert.match(reply.text, /请选择/)
  assert.equal(gateway.callsOf('submitSeat').length, 0)
  reply = await engine.say('确认')
  assert.equal(gateway.callsOf('submitSeat').length, 0)
  assert.match(reply.text, /还未准备完整/)

  reply = await engine.say('预约B01')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.key, 'key-3')
  assert.deepEqual(reply.pending.args, { seatId: 'seat-b01', usageDate: NEXT_DATE, startAt: hourInstant(NEXT_DATE, 10), endAt: hourInstant(NEXT_DATE, 12) })
  reply = await engine.say('确认')
  assert.equal(gateway.callsOf('submitSeat').length, 1)
  assert.equal(gateway.callsOf('submitSeat')[0].args[1], 'key-3')
  assert.equal(reply.result.id, 'M2-edit')
})

test('an ISO date edit keeps the existing hour window and still revalidates', async () => {
  const roomA = room('1201', '第一教学楼 1201')
  const interpret = sequence(
    RESERVE_1201,
    { intent: 'reserve_seat', fields: { date: NEXT_DATE } },
  )
  const gateway = createGateway({
    interpret,
    roomAvailability: async () => [{ room: roomA, freeSeatCount: 1, seatCount: 1 }],
    seatMap: async (roomId, date, startAt, endAt) => ({ room: roomA, usageDate: date, startAt, endAt, seats: [seat('seat-a17', 'A17', 'FREE')] }),
  })
  let keyNo = 0
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k', uuid: () => `key-${++keyNo}`, now: () => NOW })
  let reply = await engine.say('预约明天9到11点 1201 A17')
  assert.equal(reply.pending.phase, 'READY')
  reply = await engine.say('改到2026-12-17')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.date, NEXT_DATE)
  assert.equal(reply.pending.fields.startHour, 9)
  assert.equal(reply.pending.fields.endHour, 11)
  assert.equal(reply.pending.key, 'key-2')
  assert.deepEqual(reply.pending.args, { seatId: 'seat-a17', usageDate: NEXT_DATE, startAt: hourInstant(NEXT_DATE, 9), endAt: hourInstant(NEXT_DATE, 11) })
})

test('a different draft kind replaces the old pending draft without carrying it into confirmation', async () => {
  const { engine, gateway } = makeEngine({
    interpret: sequence(RESERVE_1201, { intent: 'create_repair', fields: { roomId: '12' } }),
    roomAvailability: async () => [{ room: room('1201', '第一教学楼 1201'), freeSeatCount: 1, seatCount: 1 }],
    seatMap: async () => ({ room: room('1201', '第一教学楼 1201'), usageDate: DATE, startAt: START, endAt: END, seats: [seat('seat-a17', 'A17', 'FREE')] }),
  })
  let reply = await engine.say('预约明天9到11点 1201 A17')
  assert.equal(reply.pending.phase, 'READY')
  reply = await engine.say('还是先报修')
  assert.equal(reply.pending.kind, 'repair')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.roomId, '12')
  assert.equal(reply.pending.args, undefined)
  reply = await engine.say('确认')
  assert.match(reply.text, /还未准备完整/)
  assert.equal(gateway.callsOf('submitSeat').length, 0)
  assert.equal(gateway.callsOf('submitRepair').length, 0)
})

test('persistence failure before sending aborts the write and preserves the ready draft', async () => {
  const storage = memoryStorage()
  let failWrites = false
  const controlled = {
    getItem: (key) => storage.getItem(key),
    setItem: (key, value) => { if (failWrites) throw new Error('quota exceeded'); storage.setItem(key, value) },
    removeItem: (key) => storage.removeItem(key),
  }
  let submitCalls = 0
  const { engine, gateway } = await prepareSeatEngine(async (input) => {
    submitCalls++
    return reservationRow({ id: 'M2-77', ...input })
  }, { storage: controlled, key: 'key-persist' })
  const ready = clone(engine.currentPending())

  failWrites = true
  let reply = await engine.say('确认')
  assert.equal(reply.error, true)
  assert.match(reply.text, /中止提交，未发送写入请求/)
  assert.equal(submitCalls, 0)
  assert.equal(gateway.callsOf('submitSeat').length, 0)
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.key, 'key-persist')
  assert.deepEqual(reply.pending.args, ready.args)
  assert.equal(engine.currentPending().phase, 'READY')

  failWrites = false
  reply = await engine.say('确认')
  assert.equal(submitCalls, 1)
  assert.equal(gateway.callsOf('submitSeat')[0].args[1], 'key-persist')
  assert.equal(reply.pending, null)
  assert.equal(reply.result.id, 'M2-77')
})

test('without usable storage writes are aborted, but reading storage failures are tolerated', async () => {
  const noStorage = await prepareSeatEngine(async () => { throw new Error('must not write') }, { storage: null, key: 'key-none' })
  let reply = await noStorage.engine.say('确认')
  assert.equal(reply.error, true)
  assert.match(reply.text, /中止提交，未发送写入请求/)
  assert.equal(noStorage.gateway.callsOf('submitSeat').length, 0)
  assert.equal(reply.pending.phase, 'READY')

  const broken = {
    getItem() { throw new Error('storage denied') },
    setItem() { throw new Error('storage denied') },
    removeItem() { throw new Error('storage denied') },
  }
  const brokenGateway = createGateway({ interpret: sequence(RESERVE_1201), roomAvailability: async () => [{ room: room('1201', '第一教学楼 1201'), freeSeatCount: 1, seatCount: 1 }], seatMap: async () => ({ room: room('1201', '第一教学楼 1201'), usageDate: DATE, startAt: START, endAt: END, seats: [seat('seat-a17', 'A17')] }) })
  const brokenEngine = new AssistantEngine({ gateway: brokenGateway, storage: broken, storageKey: 'k', uuid: () => 'key-broken' })
  assert.equal(brokenEngine.restore(), false)
  reply = await brokenEngine.say('预约明天9到11点 1201 A17')
  assert.equal(reply.pending.phase, 'READY')
  reply = await brokenEngine.say('确认')
  assert.match(reply.text, /中止提交，未发送写入请求/)
  assert.equal(brokenGateway.callsOf('submitSeat').length, 0)
})

test('stored ready drafts restore under the same account binding and never contain auth credentials', async () => {
  const storage = memoryStorage()
  const first = await prepareSeatEngine(async () => { throw new Error('must not write yet') }, { storage, storageKey: STORAGE_KEY, key: 'restore-key' })
  const stored = storage.getItem(STORAGE_KEY)
  assert.ok(stored)
  assert.doesNotMatch(stored, /Bearer|Authorization|password|secret/i)
  assert.equal(first.gateway.callsOf('submitSeat').length, 0)

  const secondGateway = createGateway({
    submitSeat: async (input, key) => reservationRow({ id: 'M2-88', ...input }),
  })
  const second = new AssistantEngine({ gateway: secondGateway, storage, storageKey: STORAGE_KEY, uuid: () => 'different-key', now: () => NOW })
  assert.equal(second.restore(), true)
  assert.equal(second.currentPending().phase, 'READY')
  assert.equal(second.currentPending().key, 'restore-key')
  assert.deepEqual(second.currentPending().args, { seatId: 'seat-a17', usageDate: DATE, startAt: START, endAt: END })
  const reply = await second.say('确认')
  assert.equal(secondGateway.callsOf('submitSeat').length, 1)
  assert.equal(secondGateway.callsOf('submitSeat')[0].args[1], 'restore-key')
  assert.equal(reply.result.id, 'M2-88')
  assert.equal(second.currentPending(), null)

  const third = new AssistantEngine({ gateway: createGateway(), storage, storageKey: STORAGE_KEY })
  assert.equal(third.restore(), true)
  assert.equal(third.currentPending(), null)
  assert.equal(third.currentResult().id, 'M2-88')

  const otherAccount = new AssistantEngine({
    gateway: createGateway(), storage, storageKey: 'campus-agent:v1:http://localhost:5173:STUDENT:3:other',
  })
  assert.equal(otherAccount.restore(), false)
  assert.equal(otherAccount.currentPending(), null)

  const tampered = JSON.parse(stored)
  tampered.binding = 'another-binding'
  storage.setItem(STORAGE_KEY, JSON.stringify(tampered))
  const wrongBinding = new AssistantEngine({ gateway: createGateway(), storage, storageKey: STORAGE_KEY })
  assert.equal(wrongBinding.restore(), false)

  storage.setItem('corrupt', '{not-json')
  const corrupt = new AssistantEngine({ gateway: createGateway(), storage, storageKey: 'corrupt' })
  assert.equal(corrupt.restore(), false)
})

test('restored drafts with broken execution state are downgraded or discarded safely', () => {
  const storage = memoryStorage()
  storage.setItem('ready-no-args', JSON.stringify({
    v: 1, binding: 'ready-no-args', last: null,
    pending: { kind: 'seat', phase: 'READY', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '1201', seatId: 'seat-a17' }, key: 'k-1', args: { seatId: 'seat-a17' } },
  }))
  const downgraded = new AssistantEngine({ gateway: createGateway(), storage, storageKey: 'ready-no-args' })
  assert.equal(downgraded.restore(), true)
  assert.equal(downgraded.currentPending().phase, 'COLLECTING')
  assert.equal(downgraded.currentPending().key, undefined)
  assert.equal(downgraded.currentPending().args, undefined)

  storage.setItem('unknown-no-args', JSON.stringify({
    v: 1, binding: 'unknown-no-args', last: null,
    pending: { kind: 'classroom', phase: 'UNKNOWN', fields: {}, key: 'k-2', args: {} },
  }))
  const discarded = new AssistantEngine({ gateway: createGateway(), storage, storageKey: 'unknown-no-args' })
  assert.equal(discarded.restore(), false)
  assert.equal(discarded.currentPending(), null)

  storage.setItem('future-version', JSON.stringify({ v: 99, binding: 'future-version', pending: null, last: null }))
  const future = new AssistantEngine({ gateway: createGateway(), storage, storageKey: 'future-version' })
  assert.equal(future.restore(), false)
})

test('an unknown write locks every other input and retries with the same key and parameters', async () => {
  const seen = []
  const { engine, gateway, storage } = await prepareSeatEngine(async (input, key) => {
    seen.push({ input: clone(input), key })
    if (seen.length === 1) throw { message: '网络异常', status: null, code: null, data: { resultUncertain: true } }
    if (seen.length === 2) throw { message: '认证失败', status: 401, code: 10002 }
    if (seen.length === 3) throw { message: '服务拒绝', status: 400, code: 12001, data: {} }
    return reservationRow({ id: 'M2-99', ...input })
  }, { key: 'key-fixed' })
  const readyArgs = clone(engine.currentPending().args)
  const interpretBefore = gateway.callsOf('interpret').length

  let reply = await engine.say('确认')
  assert.equal(reply.uncertain, true)
  assert.equal(reply.error, true)
  assert.match(reply.text, /写入结果暂不能确认/)
  assert.match(reply.text, /重试/)
  assert.equal(reply.pending.phase, 'UNKNOWN')
  assert.equal(reply.pending.key, 'key-fixed')
  assert.deepEqual(reply.pending.args, readyArgs)
  assert.equal(JSON.parse(storage.getItem('seat-test')).pending.phase, 'UNKNOWN')

  for (const input of ['取消', '改成明天10到12点', '查我的预约', '确认', '重新开始', '换一间教室']) {
    const blocked = await engine.say(input)
    assert.equal(blocked.uncertain, true, input)
    assert.equal(blocked.pending.phase, 'UNKNOWN')
    assert.equal(blocked.pending.key, 'key-fixed')
    assert.deepEqual(blocked.pending.args, readyArgs)
  }
  const lockedReset = engine.reset()
  assert.equal(lockedReset.uncertain, true)
  assert.equal(engine.currentPending().phase, 'UNKNOWN')
  assert.equal(gateway.callsOf('interpret').length, interpretBefore)
  assert.equal(gateway.callsOf('upcoming').length, 0)
  assert.equal(seen.length, 1)

  reply = await engine.say('重试。')
  assert.equal(seen.length, 2)
  assert.equal(reply.uncertain, true)
  assert.match(reply.text, /重试后仍无法确认原操作结果/)
  assert.equal(reply.pending.phase, 'UNKNOWN')

  reply = await engine.say('核对！')
  assert.equal(seen.length, 3)
  assert.equal(reply.pending.phase, 'UNKNOWN')
  assert.equal(reply.pending.key, 'key-fixed')
  assert.equal(JSON.parse(storage.getItem('seat-test')).pending.phase, 'UNKNOWN')

  reply = await engine.say('重试原操作')
  assert.equal(seen.length, 4)
  assert.equal(reply.pending, null)
  assert.equal(reply.result.outcome, 'success')
  assert.equal(reply.result.id, 'M2-99')
  assert.equal(seen.every((entry) => entry.key === 'key-fixed'), true)
  assert.deepEqual(seen.map((entry) => entry.input), [readyArgs, readyArgs, readyArgs, readyArgs])
  assert.equal(gateway.callsOf('submitSeat').length, 4)
})

test('uncertain statuses, flags and missing success ids keep the draft unknown', async () => {
  const failures = [
    { message: '网络中断', status: null },
    { message: '网关超时', status: 408 },
    { message: '内部错误', status: 500 },
    { message: '服务不可用', status: 503 },
    { message: '结果待核对', status: 409, data: { resultUncertain: true } },
  ]
  for (const failure of failures) {
    const { engine } = await prepareSeatEngine(async () => { throw failure })
    const reply = await engine.say('确认')
    assert.equal(reply.uncertain, true, failure.message)
    assert.equal(reply.error, true)
    assert.equal(reply.pending.phase, 'UNKNOWN', failure.message)
    assert.equal(reply.pending.key, 'key-1')
    assert.match(reply.text, /原参数与请求编号已保留/)
  }

  let keys = []
  const missingId = await prepareSeatEngine(async (input, key) => {
    keys.push(key)
    return { status: 'RESERVED', seatId: input.seatId }
  })
  let reply = await missingId.engine.say('确认')
  assert.equal(reply.uncertain, true)
  assert.match(reply.text, /缺少业务编号/)
  assert.equal(reply.pending.phase, 'UNKNOWN')
  reply = await missingId.engine.say('重试')
  assert.equal(keys.length, 2)
  assert.equal(keys[0], keys[1])
  assert.equal(reply.pending.phase, 'UNKNOWN')
  assert.equal(missingId.gateway.callsOf('submitSeat').length, 2)
})

test('an unknown draft restored from storage refuses other input and retries with the stored key', async () => {
  const storage = memoryStorage()
  const first = await prepareSeatEngine(async () => { throw { message: '网络中断', status: 503 } }, { storage, storageKey: STORAGE_KEY, key: 'unknown-key' })
  let reply = await first.engine.say('确认')
  assert.equal(reply.pending.phase, 'UNKNOWN')
  const stored = JSON.parse(storage.getItem(STORAGE_KEY))
  assert.equal(stored.pending.phase, 'UNKNOWN')
  assert.equal(stored.pending.key, 'unknown-key')

  const secondGateway = createGateway({
    interpret: async () => { throw new Error('model must not be called while unknown') },
    submitSeat: async (input, key) => reservationRow({ id: 'M2-unknown-done', ...input, idempotencyKey: key }),
  })
  const second = new AssistantEngine({ gateway: secondGateway, storage, storageKey: STORAGE_KEY, uuid: () => 'new-key', now: () => NOW })
  assert.equal(second.restore(), true)
  assert.equal(second.currentPending().phase, 'UNKNOWN')
  assert.equal(second.currentPending().key, 'unknown-key')
  const blocked = await second.say('取消')
  assert.equal(blocked.uncertain, true)
  assert.equal(secondGateway.callsOf('interpret').length, 0)
  assert.equal(secondGateway.callsOf('submitSeat').length, 0)
  reply = await second.say('重试')
  assert.equal(secondGateway.callsOf('submitSeat').length, 1)
  assert.equal(secondGateway.callsOf('submitSeat')[0].args[1], 'unknown-key')
  assert.deepEqual(secondGateway.callsOf('submitSeat')[0].args[0], { seatId: 'seat-a17', usageDate: DATE, startAt: START, endAt: END })
  assert.equal(reply.pending, null)
  assert.equal(reply.result.id, 'M2-unknown-done')
})

test('explicit business rejection clears the draft and sanitizes error details', async () => {
  let calls = 0
  const { engine, gateway, storage } = await prepareSeatEngine(async () => {
    calls++
    throw { message: '该座位已被占用', status: 409, code: 13001, data: { fieldErrors: [{ field: 'seatId', message: '座位不可用' }], resultCode: 'SEAT_OCCUPIED', token: 'secret-value', debug: 'line' } }
  }, { key: 'key-reject' })
  const reply = await engine.say('确认')
  assert.equal(reply.error, true)
  assert.match(reply.text, /原服务拒绝此操作：该座位已被占用/)
  assert.equal(reply.pending, null)
  assert.equal(reply.result.outcome, 'rejected')
  assert.equal(reply.result.kind, 'seat')
  assert.equal(reply.result.errorData.fieldErrors[0].field, 'seatId')
  assert.equal(Object.hasOwn(reply.result.errorData, 'token'), false)
  assert.ok(reply.items.some((item) => item.title === 'seatId' && item.detail === '座位不可用'))
  assert.ok(reply.items.some((item) => item.title === 'resultCode' && item.detail === 'SEAT_OCCUPIED'))
  assert.ok(!JSON.stringify(reply).includes('secret-value'))
  assert.ok(!storage.getItem('seat-test').includes('secret-value'))
  assert.equal(engine.currentPending(), null)
  const stored = JSON.parse(storage.getItem('seat-test'))
  assert.equal(stored.pending, null)
  assert.equal(stored.last.outcome, 'rejected')

  const again = await engine.say('确认')
  assert.equal(calls, 1)
  assert.equal(gateway.callsOf('submitSeat').length, 1)
  assert.match(again.text, /重复确认不会创建新的请求/)
  assert.equal(again.result.outcome, 'rejected')
})

test('in-flight interpretation rejects concurrent input and never overwrites the pending draft', async () => {
  const roomA = room('1201', '第一教学楼 1201')
  const seats = [seat('seat-a17', 'A17', 'FREE'), seat('seat-b01', 'B01', 'FREE')]
  let releaseEdit
  const editGate = new Promise((resolve) => { releaseEdit = resolve })
  let interpretCount = 0
  let submitCount = 0
  let keyNo = 0
  const { engine, gateway, storage } = makeEngine({
    interpret: async () => {
      interpretCount++
      if (interpretCount === 1) return RESERVE_1201
      await editGate
      return { intent: 'reserve_seat', fields: { date: NEXT_DATE, startHour: 10, endHour: 12, roomId: '1201', seatId: 'A17' } }
    },
    roomAvailability: async () => [{ room: roomA, freeSeatCount: seats.length, seatCount: seats.length }],
    seatMap: async (roomId, date, startAt, endAt) => ({ room: roomA, usageDate: date, startAt, endAt, seats }),
    submitSeat: async () => { submitCount++; return reservationRow({ id: 'M2-must-not-submit' }) },
  }, { uuid: () => `key-${++keyNo}` })
  const initial = await engine.say('预约明天9到11点 1201教室 A17')
  assert.equal(initial.pending.phase, 'READY')
  assert.equal(initial.pending.key, 'key-1')
  assert.equal(interpretCount, 1)

  const editing = engine.say('改成明天10到12点')
  assert.equal(interpretCount, 2)
  const confirm = await engine.say('确认')
  assert.equal(confirm.error, true)
  assert.match(confirm.text, /仍在处理上一条请求/)
  assert.equal(confirm.pending.phase, 'READY')
  assert.equal(confirm.pending.key, 'key-1')
  assert.equal(confirm.pending.fields.startHour, 9)
  assert.equal(confirm.pending.fields.endHour, 11)
  assert.equal(submitCount, 0)

  const another = await engine.say('改成明天14到16点')
  assert.equal(another.error, true)
  assert.equal(interpretCount, 2)
  assert.equal(engine.currentPending().key, 'key-1')
  const cleared = engine.reset()
  assert.equal(cleared.error, true)
  assert.equal(engine.currentPending().phase, 'READY')

  releaseEdit()
  const updated = await editing
  assert.equal(updated.pending.phase, 'READY')
  assert.equal(updated.pending.key, 'key-2')
  assert.equal(updated.pending.fields.date, NEXT_DATE)
  assert.equal(updated.pending.fields.startHour, 10)
  assert.equal(updated.pending.fields.endHour, 12)
  assert.equal(updated.pending.args.startAt, hourInstant(NEXT_DATE, 10))
  assert.equal(updated.pending.args.endAt, hourInstant(NEXT_DATE, 12))
  assert.equal(submitCount, 0)
  assert.equal(gateway.callsOf('submitSeat').length, 0)
  assert.ok(storage.getItem('test:binding').includes('"key":"key-2"'))
})

test('write in flight rejects concurrent edits and retries and keeps the original key and args', async () => {
  let releaseWrite
  const writeGate = new Promise((resolve) => { releaseWrite = resolve })
  const submitted = []
  const { engine, gateway, storage } = await prepareSeatEngine(async (input, key) => {
    submitted.push({ input, key })
    if (submitted.length === 1) {
      await writeGate
      throw Object.assign(new Error('服务暂时不可用'), { status: 503, resultUncertain: true })
    }
    return reservationRow({ id: 'M2-retried', ...input })
  }, { key: 'key-original', followupInterpret: [{ intent: 'reserve_seat', fields: { date: NEXT_DATE, startHour: 10, endHour: 12, roomId: '1201', seatId: 'A17' } }] })

  const writing = engine.say('确认')
  assert.equal(submitted.length, 1)
  const retry = await engine.say('重试')
  assert.equal(retry.uncertain, true)
  assert.equal(retry.error, true)
  assert.equal(submitted.length, 1)
  const edit = await engine.say('改成明天10到12点')
  assert.equal(edit.uncertain, true)
  assert.equal(edit.error, true)
  assert.equal(submitted.length, 1)
  assert.equal(engine.currentPending().phase, 'UNKNOWN')
  assert.equal(engine.currentPending().key, 'key-original')
  const cleared = engine.reset()
  assert.equal(cleared.uncertain, true)
  assert.equal(engine.currentPending().key, 'key-original')

  releaseWrite()
  const failed = await writing
  assert.equal(failed.uncertain, true)
  assert.equal(failed.pending.phase, 'UNKNOWN')
  assert.equal(failed.pending.key, 'key-original')
  assert.equal(failed.pending.args.startAt, START)
  assert.equal(failed.pending.args.endAt, END)
  const storedUnknown = JSON.parse(storage.getItem('seat-test'))
  assert.equal(storedUnknown.pending.key, 'key-original')
  assert.equal(storedUnknown.pending.args.startAt, START)
  assert.equal(storedUnknown.pending.args.endAt, END)
  assert.equal(submitted.length, 1)

  const finished = await engine.say('重试')
  assert.equal(finished.pending, null)
  assert.equal(finished.result.id, 'M2-retried')
  assert.equal(submitted.length, 2)
  assert.equal(submitted[0].key, 'key-original')
  assert.equal(submitted[1].key, 'key-original')
  assert.deepEqual(submitted[1].input, submitted[0].input)
  assert.equal(submitted[0].input.startAt, START)
  assert.equal(submitted[0].input.endAt, END)
  assert.equal(gateway.callsOf('interpret').length, 1)
})

test('changing the ticket id on an action draft clears fields tied to the previous ticket', async () => {
  const classroom = makeEngine({
    interpret: sequence(
      { intent: 'classroom_action', action: 'rejection', fields: { id: 'M2-1', comment: '材料不全' } },
      { intent: 'classroom_action', action: 'rejection', fields: { id: 'M2-2' } },
      { intent: 'classroom_action', action: 'rejection', fields: { id: 'M2-3', comment: '重复申请' } },
    ),
  }, { accountType: 'ADMIN' })
  let reply = await classroom.engine.say('驳回 M2-1 原因：材料不全')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.args.id, 'M2-1')
  assert.equal(reply.pending.args.comment, '材料不全')
  reply = await classroom.engine.say('改为驳回 M2-2')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.args.id, 'M2-2')
  assert.equal(reply.pending.fields.comment, undefined)
  assert.equal(reply.pending.args.comment, '')
  reply = await classroom.engine.say('驳回 M2-3 原因：重复申请')
  assert.equal(reply.pending.args.id, 'M2-3')
  assert.equal(reply.pending.args.comment, '重复申请')

  const repair = makeEngine({
    interpret: sequence(
      { intent: 'repair_action', action: 'evaluation', fields: { id: 'M3-1', rating: 5, comment: '维修及时' } },
      { intent: 'repair_action', action: 'evaluation', fields: { id: 'M3-2', rating: 4 } },
      { intent: 'repair_action', action: 'assignment', fields: { id: 'M3-5', assigneeAccountId: '35' } },
      { intent: 'repair_action', action: 'assignment', fields: { id: 'M3-6' } },
    ),
    repair: async (id) => repairRow({
      id, allowedActions: id === 'M3-2' ? ['evaluation'] : id === 'M3-6' ? ['assignment'] : ['evaluation', 'assignment'],
    }),
  }, { accountType: 'ADMIN' })
  reply = await repair.engine.say('评价 M3-1 5分 评语：维修及时')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.args.rating, 5)
  assert.equal(reply.pending.args.comment, '维修及时')
  reply = await repair.engine.say('评价 M3-2 4分')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.args.id, 'M3-2')
  assert.equal(reply.pending.args.rating, 4)
  assert.equal(reply.pending.args.comment, '')
  assert.equal(reply.pending.fields.comment, undefined)
  reply = await repair.engine.say('派单 M3-5 给35')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.args.id, 'M3-5')
  assert.equal(reply.pending.args.assigneeAccountId, '35')
  reply = await repair.engine.say('派单 M3-6')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.id, 'M3-6')
  assert.equal(reply.pending.fields.assigneeAccountId, undefined)
})

test('a second confirmation while the first request is in flight cannot submit twice', async () => {
  let release
  const gate = new Promise((resolve) => { release = resolve })
  let count = 0
  const { engine, gateway } = await prepareSeatEngine(async (input) => {
    count++
    await gate
    return reservationRow({ id: 'M2-concurrent', ...input })
  }, { key: 'key-once' })
  const pendingFirst = engine.say('确认')
  assert.equal(count, 1)
  const second = await engine.say('确认')
  assert.equal(second.uncertain, true)
  assert.equal(second.pending.phase, 'UNKNOWN')
  assert.equal(gateway.callsOf('submitSeat').length, 1)
  release()
  const finished = await pendingFirst
  assert.equal(count, 1)
  assert.equal(finished.pending, null)
  assert.equal(finished.result.id, 'M2-concurrent')
  assert.equal(gateway.callsOf('submitSeat')[0].args[1], 'key-once')
})

test('cancelling or resetting only clears local drafts and never calls business cancellation', async () => {
  const { engine, gateway } = await prepareSeatEngine(async () => { throw new Error('must not write') })
  let reply = await engine.say('算了')
  assert.equal(reply.pending, null)
  assert.equal(engine.currentPending(), null)
  assert.match(reply.text, /已放弃本地草稿，未调用任何业务取消接口/)
  assert.equal(gateway.callsOf('submitSeat').length, 0)
  reply = await engine.say('确认')
  assert.equal(gateway.callsOf('submitSeat').length, 0)
  assert.match(reply.text, /当前没有待确认的完整操作/)

  const partial = makeEngine({
    interpret: sequence({ intent: 'create_repair', fields: { roomId: '12' } }),
  })
  reply = await partial.engine.say('报修')
  assert.equal(reply.pending.phase, 'COLLECTING')
  const reset = partial.engine.reset()
  assert.equal(reset.pending, null)
  assert.match(reset.text, /已清空本地草稿与回执/)
  assert.equal(partial.engine.currentPending(), null)
  assert.equal(partial.engine.currentResult(), null)
  const stored = JSON.parse(partial.storage.getItem('test:binding'))
  assert.equal(stored.pending, null)
  assert.equal(stored.last, null)
  reply = partial.engine.reset()
  assert.match(reply.text, /已经是新对话/)
  assert.equal(partial.gateway.callsOf('submitRepair').length, 0)
})

test('draft context strips execution data, caps length, and is passed to the interpretation call', async () => {
  const huge = '修'.repeat(2000)
  const interpret = sequence(
    { intent: 'create_repair', fields: { roomId: '12', title: '灯不亮', description: huge } },
    { intent: 'query_repairs', scope: 'mine' },
  )
  const gateway = createGateway({ interpret })
  let keyNo = 0
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k', uuid: () => `key-${++keyNo}`, now: () => NOW })
  let reply = await engine.say('报修 房间12 标题：灯不亮')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.description, huge)
  assert.equal(interpret.calls[0].context, '')
  reply = await engine.say('查我的报修')
  assert.equal(interpret.calls.length, 2)
  const context = interpret.calls[1].context
  assert.ok(context.length <= 2000)
  const parsed = JSON.parse(context)
  assert.equal(parsed.kind, 'repair')
  assert.equal(parsed.phase, 'READY')
  assert.equal(parsed.fields.roomId, '12')
  assert.equal(parsed.fields.description, undefined)
  assert.equal(Object.hasOwn(parsed, 'args'), false)
  assert.equal(Object.hasOwn(parsed, 'key'), false)
  assert.equal(Object.hasOwn(parsed, 'preview'), false)
  assert.ok(!context.includes(huge.slice(0, 50)))
  assert.ok(!context.includes('key-1'))
  assert.ok(!context.includes('idempotency'))
  assert.equal(reply.pending.phase, 'READY')

  const direct = buildDraftContext({
    kind: 'seat', phase: 'READY', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '1201', seatId: 'seat-a17', comment: 'c'.repeat(500) },
    args: { seatId: 'seat-a17' }, key: 'secret-key-123', meta: { roomId: '1201' }, preview: ['hidden'], choices: [{ value: 'x', label: 'y' }],
  })
  assert.ok(direct.length <= 2000)
  assert.ok(!direct.includes('secret-key-123'))
  assert.ok(!direct.includes('"args"'))
  assert.ok(!direct.includes('"preview"'))
  const directParsed = JSON.parse(direct)
  assert.equal(directParsed.fields.roomId, '1201')
  assert.equal(directParsed.fields.date, DATE)
  assert.equal(buildDraftContext(null), '')
})

test('model output is normalized by a second local whitelist', async () => {
  const gateway = createGateway({
    interpret: sequence({
      intent: 'reserve_seat',
      fields: { date: '2026-02-30', startHour: 11, endHour: 9, roomId: '../../etc', seatId: 'A17', id: 'x', title: 't', unknown: 'y', rating: 5 },
      clear: ['seatId', 'password', 'hours'],
    }),
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'k' })
  let reply = await engine.say('订座')
  assert.match(reply.text, /请补充日期/)
  assert.match(reply.text, /整点时段/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.deepEqual(reply.pending.fields, { seatId: 'A17' })
  assert.equal(reply.pending.args, undefined)
  assert.equal(gateway.callsOf('roomAvailability').length, 0)
  assert.equal(gateway.callsOf('seatMap').length, 0)

  const tokenGuard = createGateway({
    interpret: sequence({ intent: 'create_repair', fields: { roomId: '12', title: '标'.repeat(121), description: '漏水' } }),
  })
  const second = new AssistantEngine({ gateway: tokenGuard, storage: memoryStorage(), storageKey: 'k2' })
  reply = await second.say('报修')
  assert.equal(reply.pending.fields.title, undefined)
  assert.equal(reply.pending.fields.description, '漏水')
  assert.match(reply.text, /故障标题/)

  const namedRepairRoom = makeEngine({
    interpret: sequence({ intent: 'create_repair', fields: { roomId: '第一教学楼 1201', title: '灯不亮', description: '不亮' } }),
  })
  reply = await namedRepairRoom.engine.say('报修第一教学楼1201，灯不亮')
  assert.equal(reply.pending.fields.roomId, undefined)
  assert.match(reply.text, /房间编号/)
  assert.equal(namedRepairRoom.gateway.callsOf('submitRepair').length, 0)

  const unsafeLocation = makeEngine({
    interpret: sequence({
      intent: 'search_seats',
      fields: { date: DATE, startHour: 9, endHour: 11, campus: '邯郸校区?x=1', building: '图书馆;drop' },
    }),
  })
  reply = await unsafeLocation.engine.say('查邯郸校区图书馆')
  assert.deepEqual(reply.pending.fields, { date: DATE, startHour: 9, endHour: 11 })
  assert.equal(reply.pending.choices, undefined)
})

test('draft helpers produce deterministic previews and labels', () => {
  assert.equal(draftKindLabel({ kind: 'seat', phase: 'COLLECTING', fields: {}, rebook: true }), '同席再约')
  assert.equal(draftKindLabel({ kind: 'classroom', phase: 'COLLECTING', fields: {} }), '整间教室申请')
  const lines = draftPreview({
    kind: 'repair', phase: 'COLLECTING', fields: { roomId: '12', title: '灯不亮', description: '第二排不亮' },
    args: { hidden: true }, key: 'hidden-key', preview: undefined,
  })
  const text = lines.join('\n')
  assert.match(text, /业务：故障报修/)
  assert.match(text, /房间：12/)
  assert.match(text, /标题：灯不亮/)
  assert.match(text, /描述：第二排不亮/)
  assert.ok(!text.includes('hidden'))
  const custom = draftPreview({ kind: 'seat', phase: 'READY', fields: {}, preview: ['自定义一', '自定义二'] })
  assert.deepEqual(custom, ['自定义一', '自定义二'])
})

test('seat receipts use creation notices for cancelled replays and fall back when only an id is returned', async () => {
  const cancelled = await prepareSeatEngine(async (input) => reservationRow({ id: 'M2-c', ...input, status: 'CANCELLED', cancelReason: 'STUDENT' }))
  let reply = await cancelled.engine.say('确认')
  assert.equal(reply.pending, null)
  assert.equal(reply.result.outcome, 'success')
  assert.equal(reply.result.title, '原预约已取消')
  assert.match(reply.text, /本次核对未重新保留座位/)
  assert.equal(reply.result.items.length, 1)

  const minimal = await prepareSeatEngine(async () => ({ id: 'M2-min' }))
  reply = await minimal.engine.say('确认')
  assert.equal(reply.result.title, '个人座位预约已提交')
  assert.match(reply.text, /业务编号：M2-min/)
  assert.equal(reply.result.items, undefined)
})

test('seat search and reservation honor hasPower and clear stale selection when the outlet condition changes', async () => {
  const roomA = room('1201', '第一教学楼 1201', 8, 22, { campusName: '邯郸校区', buildingName: '第一教学楼' })
  const roomB = room('1202', '第一教学楼 1202', 8, 22, { campusName: '邯郸校区', buildingName: '第一教学楼' })
  const seatsFor = (roomId, hasPower) => roomId === '1201'
    ? [
        seat('seat-a17', 'A17', hasPower === false ? 'UNAVAILABLE' : 'FREE', true),
        seat('seat-b01', 'B01', hasPower === true ? 'UNAVAILABLE' : 'FREE', false),
      ]
    : [seat('seat-a18', 'A18', hasPower === false ? 'UNAVAILABLE' : 'FREE', true)]
  const interpret = sequence(
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, campus: '邯郸', building: '第一教学楼', hasPower: true } },
    { intent: 'search_seats', fields: { roomId: '1201' } },
    { intent: 'reserve_seat', fields: { seatId: 'A17' } },
    { intent: 'reserve_seat', fields: { hasPower: false } },
    { intent: 'reserve_seat', fields: { seatId: 'B01' } },
    { intent: 'reserve_seat', clear: ['hasPower'] },
  )
  const gateway = createGateway({
    interpret,
    roomAvailability: async (usageDate, startAt, endAt, hasPower) => {
      if (hasPower === false) return [{ room: roomA, freeSeatCount: 1, seatCount: 2 }]
      if (hasPower === true) return [{ room: roomA, freeSeatCount: 1, seatCount: 2 }, { room: roomB, freeSeatCount: 1, seatCount: 1 }]
      return [{ room: roomA, freeSeatCount: 2, seatCount: 2 }, { room: roomB, freeSeatCount: 1, seatCount: 1 }]
    },
    seatMap: async (roomId, usageDate, startAt, endAt, hasPower) => {
      const selected = roomId === '1201' ? roomA : roomB
      return { room: selected, usageDate, startAt, endAt, seats: seatsFor(roomId, hasPower) }
    },
    submitSeat: async () => { throw new Error('must not write') },
  })
  let keyNo = 0
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'outlet-test', uuid: () => `key-${++keyNo}`, now: () => NOW })

  let reply = await engine.say('查邯郸校区第一教学楼明天9到11点有插座的座位')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.hasPower, true)
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['1201', '1202'])
  assert.match(reply.pending.choices[0].detail, /空闲座位 1\/2 · 有插座/)
  assert.match(reply.text, /符合“有插座”条件的/)
  assert.deepEqual(gateway.callsOf('roomAvailability')[0].args, [DATE, START, END, true])
  assert.equal(gateway.callsOf('seatMap').length, 0)

  reply = await engine.say('看1201')
  assert.equal(reply.pending.fields.hasPower, true)
  assert.deepEqual(gateway.callsOf('seatMap')[0].args, ['1201', DATE, START, END, true])
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['seat-a17'])
  assert.match(reply.pending.choices[0].detail, /有插座/)
  assert.match(reply.text, /插座条件：有插座/)

  reply = await engine.say('预约A17')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.args.seatId, 'seat-a17')
  assert.equal(reply.pending.key, 'key-1')
  assert.match(reply.pending.preview.join('\n'), /插座条件：有插座/)
  assert.match(reply.pending.preview.join('\n'), /座位：A17（编号 seat-a17） · 有插座/)
  const contextBeforeReserve = JSON.parse(interpret.calls[2].context)
  assert.equal(contextBeforeReserve.fields.hasPower, true)
  assert.equal(contextBeforeReserve.fields.roomId, '1201')

  reply = await engine.say('只要不带插座的')
  assert.equal(reply.pending.fields.hasPower, false)
  assert.equal(reply.pending.fields.seatId, undefined)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.args, undefined)
  assert.equal(reply.pending.key, undefined)
  assert.deepEqual(gateway.callsOf('roomAvailability')[3].args, [DATE, START, END, false])
  assert.deepEqual(gateway.callsOf('seatMap')[2].args, ['1201', DATE, START, END, false])
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['seat-b01'])
  assert.match(reply.text, /插座条件：无插座/)
  reply = await engine.say('确认')
  assert.match(reply.text, /当前草稿还未准备完整/)
  assert.equal(gateway.callsOf('submitSeat').length, 0)

  reply = await engine.say('预约B01')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.args.seatId, 'seat-b01')
  assert.match(reply.pending.preview.join('\n'), /插座条件：无插座/)
  assert.match(reply.pending.preview.join('\n'), /座位：B01（编号 seat-b01） · 无插座/)

  reply = await engine.say('取消插座要求')
  assert.equal(reply.pending.fields.hasPower, undefined)
  assert.equal(reply.pending.fields.seatId, undefined)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.args, undefined)
  assert.equal(reply.pending.key, undefined)
  assert.deepEqual(gateway.callsOf('roomAvailability')[5].args, [DATE, START, END])
  assert.deepEqual(gateway.callsOf('seatMap')[4].args, ['1201', DATE, START, END])
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['seat-a17', 'seat-b01'])
  assert.doesNotMatch(reply.text, /插座条件/)
  assert.equal(gateway.callsOf('submitSeat').length, 0)
})

test('outlet filtering never falls back to other rooms or seats when nothing matches', async () => {
  const roomA = room('1201', '第一教学楼 1201', 8, 22, { campusName: '邯郸校区', buildingName: '第一教学楼' })
  const interpret = sequence(
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, hasPower: true } },
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, campus: '邯郸校区', hasPower: true } },
    { intent: 'reserve_seat', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '1201', seatId: 'A17', hasPower: true } },
  )
  let availabilityCalls = 0
  const gateway = createGateway({
    interpret,
    roomAvailability: async () => {
      availabilityCalls++
      if (availabilityCalls === 3) return [{ room: roomA, freeSeatCount: 1, seatCount: 2 }]
      return []
    },
    seatMap: async (roomId, usageDate, startAt, endAt, hasPower) => ({
      room: roomA, usageDate, startAt, endAt,
      seats: [
        seat('seat-a17', 'A17', hasPower === true ? 'UNAVAILABLE' : 'FREE', true),
        seat('seat-b01', 'B01', hasPower === true ? 'UNAVAILABLE' : 'FREE', false),
      ],
    }),
    submitSeat: async () => { throw new Error('must not write') },
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'outlet-empty', now: () => NOW })

  let reply = await engine.say('查明天9到11点有插座的座位')
  assert.match(reply.text, /没有找到符合“有插座”条件的可预约座位/)
  assert.match(reply.text, /插座条件/)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.choices, undefined)
  assert.equal(reply.items, undefined)

  reply = await engine.say('查邯郸校区有插座的座位')
  assert.equal(reply.error, true)
  assert.match(reply.text, /没有找到位于邯郸校区的符合“有插座”条件的可预约教室/)
  assert.equal(reply.pending.choices, undefined)
  assert.equal(reply.items, undefined)

  reply = await engine.say('预约1201 A17 要带插座的')
  assert.match(reply.text, /不可预约/)
  assert.match(reply.text, /插座条件：有插座/)
  assert.match(reply.text, /没有可用座位/)
  assert.doesNotMatch(JSON.stringify(reply), /B01|seat-b01/)
  assert.equal(reply.items, undefined)
  assert.equal((reply.pending.choices || []).length, 0)
  assert.equal(gateway.callsOf('submitSeat').length, 0)
})

test('seat search explains an overlapping own reservation as the reason no seats are returned', async () => {
  const roomA = room('1201', '第一教学楼 1201', 8, 22, { campusName: '邯郸校区', buildingName: '第一教学楼' })
  const owned = reservationRow({
    id: 'M2-88', roomName: '江湾图书馆 · 知行自习室 · 4F', seatCode: '143',
    startAt: START, endAt: END, status: 'RESERVED',
  })
  const interpret = sequence(
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, campus: '邯郸', hasPower: true } },
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '1201' } },
    { intent: 'reserve_seat', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '1201', seatId: 'A17' } },
  )
  const gateway = createGateway({
    interpret,
    roomAvailability: async () => [{ room: roomA, freeSeatCount: 0, seatCount: 2 }],
    seatMap: async (roomId, usageDate, startAt, endAt) => ({
      room: roomA, usageDate, startAt, endAt,
      seats: [seat('seat-a17', 'A17', 'UNAVAILABLE', true)],
    }),
    upcoming: async () => ({ items: [owned], total: 1, pageNo: 1, pageSize: 20 }),
    submitSeat: async () => { throw new Error('must not write') },
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'own-overlap', now: () => NOW })

  let reply = await engine.say('查邯郸校区明天9到11点有插座的座位')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.match(reply.text, /没有找到位于邯郸的符合“有插座”条件的可预约座位/)
  assert.match(reply.text, /原因：你在该时段已有预约/)
  assert.match(reply.text, /江湾图书馆 · 知行自习室 · 4F · 143/)
  assert.match(reply.text, /待签到/)
  assert.match(reply.text, /编号 M2-88/)
  assert.match(reply.text, /同一学生同一时段只能保留一笔预约/)
  assert.match(reply.text, /取消预约 M2-88/)
  assert.deepEqual(reply.items.map((item) => item.id), ['M2-88'])
  assert.equal(reply.pending.choices, undefined)

  reply = await engine.say('看1201')
  assert.match(reply.text, /教室 第一教学楼 1201 在 .*没有可用座位。原因：你在该时段已有预约/)
  assert.deepEqual(reply.items.map((item) => item.id), ['M2-88'])
  assert.equal((reply.pending.choices || []).length, 0)

  reply = await engine.say('预约A17')
  assert.match(reply.text, /你选择的座位“A17”不可预约/)
  assert.match(reply.text, /没有可用座位。原因：你在该时段已有预约/)
  assert.deepEqual(reply.items.map((item) => item.id), ['M2-88'])
  assert.equal(gateway.callsOf('submitSeat').length, 0)
})

test('missing outlet seats explain that clearing the outlet condition would find seats', async () => {
  const roomA = room('1201', '第一教学楼 1201', 8, 22, { campusName: '邯郸校区', buildingName: '第一教学楼' })
  const interpret = sequence(
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, hasPower: true } },
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '1201' } },
  )
  const gateway = createGateway({
    interpret,
    roomAvailability: async (usageDate, startAt, endAt, hasPower) => [
      { room: roomA, freeSeatCount: hasPower === true ? 0 : 1, seatCount: 2 },
    ],
    seatMap: async (roomId, usageDate, startAt, endAt, hasPower) => ({
      room: roomA, usageDate, startAt, endAt,
      seats: [
        seat('seat-a17', 'A17', hasPower === true ? 'UNAVAILABLE' : 'FREE', true),
        seat('seat-b01', 'B01', hasPower === true ? 'UNAVAILABLE' : 'FREE', false),
      ],
    }),
    submitSeat: async () => { throw new Error('must not write') },
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'outlet-reason', now: () => NOW })

  let reply = await engine.say('查明天9到11点有插座的座位')
  assert.match(reply.text, /没有找到符合“有插座”条件的可预约座位/)
  assert.match(reply.text, /去掉“有插座”条件后，该时段仍有 1 个可用座位/)
  assert.equal(reply.items, undefined)
  assert.equal(reply.pending.choices, undefined)

  reply = await engine.say('看1201')
  assert.match(reply.text, /教室 第一教学楼 1201 在 .*没有可用座位/)
  assert.match(reply.text, /去掉“有插座”条件后，该时段仍有 2 个可用座位/)
  assert.doesNotMatch(JSON.stringify(reply), /A17|seat-a17|B01|seat-b01/)
  assert.equal(reply.items, undefined)
  assert.equal((reply.pending.choices || []).length, 0)
})

test('no-seat diagnosis reports opening hours, maintenance, and unreadable reservation history', async () => {
  const closed = room('1201', '第一教学楼 1201', 10, 12, { campusName: '邯郸校区', buildingName: '第一教学楼' })
  const blocked = { ...closed, maintenanceBlocked: true }
  const interpret = sequence(
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11 } },
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11 } },
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, campus: '邯郸' } },
  )
  let mode = 'closed'
  const gateway = createGateway({
    interpret,
    roomAvailability: async () => [{ room: mode === 'closed' ? closed : blocked, freeSeatCount: 0, seatCount: 2 }],
    upcoming: async () => {
      if (mode === 'error') throw new Error('upcoming outage')
      return { items: [], total: 0, pageNo: 1, pageSize: 20 }
    },
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'reason-detail', now: () => NOW })

  let reply = await engine.say('查明天9到11点的座位')
  assert.match(reply.text, /原因：查询时段不在教室开放时间（10:00-12:00）内/)
  assert.match(reply.text, /请调整日期、时段/)

  mode = 'blocked'
  reply = await engine.say('再查一次')
  assert.match(reply.text, /原因：教室正在维修，暂不可预约/)
  assert.equal(reply.items, undefined)

  mode = 'error'
  reply = await engine.say('查邯郸校区的座位')
  assert.match(reply.text, /没有找到位于邯郸的可预约座位/)
  assert.match(reply.text, /未能读取你的预约记录；如果你已有同时段预约，该时段也会被排除/)
})

test('hasPower is whitelisted for seat intents, stays in draft context, and restore sanitizes it', async () => {
  const interpret = sequence(
    { intent: 'reserve_seat', fields: { date: DATE, startHour: 9, endHour: 11, hasPower: false } },
    { intent: 'apply_classroom', fields: { date: DATE, startHour: 9, endHour: 11, roomId: 'R1', hasPower: true } },
    { intent: 'rebook_seat', fields: { id: 'M2-1', hasPower: true } },
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, hasPower: 'yes' } },
  )
  const gateway = createGateway({ interpret })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'power-whitelist', now: () => NOW })

  let reply = await engine.say('预约明早有位子的座位，不要插座')
  assert.equal(reply.pending.kind, 'seat')
  assert.equal(reply.pending.fields.hasPower, false)
  reply = await engine.say('申请整间教室')
  const contextBeforeApply = JSON.parse(interpret.calls[1].context)
  assert.equal(contextBeforeApply.fields.hasPower, false)
  assert.equal(reply.pending.kind, 'classroom')
  assert.equal(reply.pending.fields.hasPower, undefined)
  reply = await engine.say('再约 M2-1')
  assert.equal(reply.pending.kind, 'seat')
  assert.equal(reply.pending.rebook, true)
  assert.equal(reply.pending.fields.hasPower, undefined)
  reply = await engine.say('查座位')
  assert.equal(reply.pending.fields.hasPower, undefined)

  const direct = JSON.parse(buildDraftContext({ kind: 'seat', phase: 'READY', fields: { date: DATE, startHour: 9, endHour: 11, hasPower: false } }))
  assert.equal(direct.fields.hasPower, false)

  const storage = memoryStorage()
  storage.setItem('power-restore', JSON.stringify({
    v: 1, binding: 'power-restore',
    pending: {
      kind: 'seat', phase: 'READY', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '1201', seatId: 'seat-a17', hasPower: true },
      args: { seatId: 'seat-a17', usageDate: DATE, startAt: START, endAt: END }, key: 'power-key',
    },
    last: null,
  }))
  const restored = new AssistantEngine({ gateway: createGateway({}), storage, storageKey: 'power-restore', now: () => NOW })
  assert.equal(restored.restore(), true)
  assert.equal(restored.currentPending().fields.hasPower, true)

  storage.setItem('power-bad', JSON.stringify({
    v: 1, binding: 'power-bad',
    pending: {
      kind: 'seat', phase: 'READY', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '1201', seatId: 'seat-a17', hasPower: 'true' },
      args: { seatId: 'seat-a17', usageDate: DATE, startAt: START, endAt: END }, key: 'power-key',
    },
    last: null,
  }))
  const bad = new AssistantEngine({ gateway: createGateway({}), storage, storageKey: 'power-bad', now: () => NOW })
  assert.equal(bad.restore(), true)
  assert.equal(bad.currentPending().fields.hasPower, undefined)
})

test('reservation cancellation lists cancellable upcoming bookings, builds a card, and cancels only after confirmation', async () => {
  const future1 = reservationRow({ id: 'M2-1', status: 'RESERVED' })
  const future2 = reservationRow({ id: 'M2-2', status: 'SIGNED', seatCode: 'B01', signedAt: '2026-12-15T01:30:00.000Z' })
  const started = reservationRow({ id: 'M2-old', status: 'RESERVED', startAt: hourInstant('2026-12-15', 8), endAt: hourInstant('2026-12-15', 10) })
  const future3 = reservationRow({ id: 'M2-3', status: 'RESERVED', seatCode: 'C03' })
  const storage = memoryStorage()
  let keyNo = 0
  let cancelAttempt = 0
  const interpret = sequence(
    { intent: 'cancel_reservation' },
    { intent: 'cancel_reservation', fields: { id: 'M2-1' } },
    { intent: 'cancel_reservation', fields: { id: 'M2-2' } },
    { intent: 'cancel_reservation', fields: { id: 'M2-3' } },
  )
  const gateway = createGateway({
    interpret,
    calendar: async () => ({ serverTime: new Date(NOW).toISOString(), availableDates: [], maxSingleHours: 4 }),
    upcoming: async () => ({ items: [future1, future2, started], total: 3, pageNo: 1, pageSize: 20 }),
    reservation: async (id) => clone(id === 'M2-1' ? future1 : id === 'M2-2' ? future2 : future3),
    cancelReservation: async (id) => {
      cancelAttempt++
      const stored = JSON.parse(storage.getItem('cancel-test'))
      assert.equal(stored.pending.phase, 'UNKNOWN')
      assert.equal(stored.pending.kind, 'reservation-cancel')
      assert.deepEqual(stored.pending.args, { id })
      assert.equal(stored.pending.key, `key-${cancelAttempt}`)
      return reservationRow({
        id, status: 'CANCELLED', seatCode: id === 'M2-2' ? 'B01' : 'A17',
        signedAt: id === 'M2-2' ? '2026-12-15T02:07:33.000Z' : null,
        cancelledAt: new Date(NOW).toISOString(), cancelReason: 'STUDENT',
      })
    },
  })
  const engine = new AssistantEngine({ gateway, storage, storageKey: 'cancel-test', uuid: () => `key-${++keyNo}`, now: () => NOW })

  let reply = await engine.say('取消我的预约')
  assert.equal(reply.pending.kind, 'reservation-cancel')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.id, undefined)
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['M2-1', 'M2-2'])
  assert.deepEqual(reply.items.map((item) => item.id), ['M2-1', 'M2-2'])
  assert.match(reply.text, /2 条尚未开始、可以取消的预约/)
  assert.equal(gateway.callsOf('upcoming').length, 1)
  assert.equal(gateway.callsOf('calendar').length, 1)
  assert.equal(gateway.callsOf('cancelReservation').length, 0)

  reply = await engine.say('取消预约 M2-1')
  const contextBeforeCancel = JSON.parse(interpret.calls[1].context)
  assert.equal(contextBeforeCancel.kind, 'reservation-cancel')
  assert.equal(contextBeforeCancel.phase, 'COLLECTING')
  assert.equal(contextBeforeCancel.fields.id, undefined)
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.id, 'M2-1')
  assert.deepEqual(reply.pending.args, { id: 'M2-1' })
  assert.equal(reply.pending.key, 'key-1')
  const preview = reply.pending.preview.join('\n')
  assert.match(preview, /业务：取消个人座位预约/)
  assert.match(preview, /预约编号：M2-1/)
  assert.match(preview, /当前状态：待签到/)
  assert.match(reply.text, /待确认的预约取消已准备好/)
  assert.equal(gateway.callsOf('reservation').length, 1)
  assert.equal(gateway.callsOf('cancelReservation').length, 0)

  reply = await engine.say('确认')
  assert.equal(gateway.callsOf('cancelReservation').length, 1)
  assert.deepEqual(gateway.callsOf('cancelReservation')[0].args, ['M2-1'])
  assert.equal(reply.pending, null)
  assert.equal(reply.result.kind, 'reservation-cancel')
  assert.equal(reply.result.outcome, 'success')
  assert.equal(reply.result.title, '预约取消成功')
  assert.match(reply.text, /预约已取消，座位已释放/)
  assert.match(reply.text, /业务编号：M2-1/)
  assert.equal(reply.result.items[0].badge, '已取消')

  reply = await engine.say('确认')
  assert.equal(gateway.callsOf('cancelReservation').length, 1)
  assert.equal(reply.result.outcome, 'success')

  reply = await engine.say('取消预约 M2-2')
  assert.equal(reply.pending.phase, 'READY')
  assert.match(reply.pending.preview.join('\n'), /当前状态：已签到/)
  assert.match(reply.pending.preview.join('\n'), /提示：该预约已签到/)
  reply = await engine.say('确认')
  assert.equal(gateway.callsOf('cancelReservation').length, 2)
  assert.deepEqual(gateway.callsOf('cancelReservation')[1].args, ['M2-2'])
  assert.match(reply.text, /原预约已签到，本次取消仍会释放座位/)
  assert.equal(reply.result.outcome, 'success')

  reply = await engine.say('取消预约 M2-3')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.key, 'key-3')
  reply = await engine.say('取消')
  assert.equal(reply.pending, null)
  assert.match(reply.text, /已放弃本地草稿，未调用任何业务取消接口/)
  assert.equal(gateway.callsOf('cancelReservation').length, 2)
  reply = await engine.say('确认')
  assert.equal(gateway.callsOf('cancelReservation').length, 2)
  assert.match(reply.text, /上一笔操作已有回执/)
})

test('a single upcoming cancellable reservation becomes a confirmation card without an explicit id', async () => {
  const row = reservationRow({ id: 'M2-9', roomName: '理科图书馆 · 静思阅览室', seatCode: 'C09' })
  const started = reservationRow({ id: 'M2-old', startAt: hourInstant('2026-12-15', 8), endAt: hourInstant('2026-12-15', 10) })
  const gateway = createGateway({
    interpret: sequence({ intent: 'cancel_reservation' }),
    calendar: async () => ({ serverTime: new Date(NOW).toISOString(), availableDates: [], maxSingleHours: 4 }),
    upcoming: async () => ({ items: [started, row], total: 2, pageNo: 1, pageSize: 20 }),
    cancelReservation: async (id) => reservationRow({
      id, status: 'CANCELLED', roomName: row.roomName, seatCode: row.seatCode, startAt: row.startAt, endAt: row.endAt, cancelReason: 'STUDENT',
    }),
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'cancel-single', uuid: () => 'key-single', now: () => NOW })

  let reply = await engine.say('取消我的预约')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.kind, 'reservation-cancel')
  assert.equal(reply.pending.fields.id, 'M2-9')
  assert.deepEqual(reply.pending.args, { id: 'M2-9' })
  assert.match(reply.pending.preview.join('\n'), /理科图书馆 · 静思阅览室/)
  assert.match(reply.pending.preview.join('\n'), /座位：C09/)
  assert.equal(gateway.callsOf('reservation').length, 0)
  assert.equal(gateway.callsOf('cancelReservation').length, 0)

  reply = await engine.say('确认')
  assert.equal(gateway.callsOf('cancelReservation').length, 1)
  assert.deepEqual(gateway.callsOf('cancelReservation')[0].args, ['M2-9'])
  assert.equal(reply.pending, null)
  assert.equal(reply.result.outcome, 'success')
  assert.match(reply.text, /预约已取消，座位已释放/)
})

test('reservation cancellation refuses non-cancellable records and uses the server clock boundary', async () => {
  const cancelled = reservationRow({ id: 'M2-c', status: 'CANCELLED', cancelReason: 'STUDENT' })
  const completed = reservationRow({ id: 'M2-d', status: 'COMPLETED' })
  const bounded = reservationRow({ id: 'M2-s', status: 'RESERVED', startAt: hourInstant(DATE, 9), endAt: hourInstant(DATE, 11) })
  const signedBounded = reservationRow({ id: 'M2-ss', status: 'SIGNED', signedAt: '2026-12-16T00:30:00.000Z', startAt: hourInstant(DATE, 9), endAt: hourInstant(DATE, 11) })
  const interpret = sequence(
    { intent: 'cancel_reservation', fields: { id: 'M2-c' } },
    { intent: 'cancel_reservation', fields: { id: 'M2-d' } },
    { intent: 'cancel_reservation', fields: { id: 'M2-s' } },
    { intent: 'cancel_reservation', fields: { id: 'M2-ss' } },
    { intent: 'cancel_reservation' },
    { intent: 'cancel_reservation', fields: { id: 'M2-missing' } },
  )
  const gateway = createGateway({
    interpret,
    calendar: async () => ({ serverTime: hourInstant(DATE, 10), availableDates: [], maxSingleHours: 4 }),
    upcoming: async () => ({ items: [bounded, completed, cancelled], total: 3, pageNo: 1, pageSize: 20 }),
    reservation: async (id) => {
      if (id === 'M2-missing') throw { status: 404, code: 40401, message: '预约不存在' }
      return clone({ 'M2-c': cancelled, 'M2-d': completed, 'M2-s': bounded, 'M2-ss': signedBounded }[id])
    },
    cancelReservation: async () => { throw new Error('must not write') },
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'cancel-blocked', uuid: () => 'key-blocked', now: () => NOW })

  let reply = await engine.say('取消预约 M2-c')
  assert.match(reply.text, /已经是已取消状态/)
  assert.equal(reply.pending, null)

  reply = await engine.say('取消预约 M2-d')
  assert.match(reply.text, /已完成，不能取消/)
  assert.equal(reply.pending, null)

  reply = await engine.say('取消预约 M2-s')
  assert.match(reply.text, /开始后不能主动取消/)
  assert.match(reply.text, /已开始/)
  assert.equal(reply.pending, null)

  reply = await engine.say('取消预约 M2-ss')
  assert.match(reply.text, /开始后不能主动取消/)
  assert.equal(reply.pending, null)

  reply = await engine.say('取消我的预约')
  assert.match(reply.text, /当前没有可取消的本人预约/)
  assert.equal(reply.pending, null)
  assert.equal(reply.items, undefined)

  reply = await engine.say('取消预约 M2-missing')
  assert.equal(reply.error, true)
  assert.match(reply.text, /请求未完成：预约不存在/)
  assert.equal(gateway.callsOf('cancelReservation').length, 0)
})

test('reservation cancellation keeps UNKNOWN state and retries the original request until confirmed', async () => {
  const row = reservationRow({ id: 'M2-1' })
  const storage = memoryStorage()
  let attempts = 0
  const gateway = createGateway({
    interpret: sequence({ intent: 'cancel_reservation', fields: { id: 'M2-1' } }),
    reservation: async () => clone(row),
    cancelReservation: async (id) => {
      attempts++
      if (attempts === 1) throw { status: 503, message: '服务暂不可用' }
      if (attempts === 2) throw { status: 401, message: '登录已失效' }
      return reservationRow({ id, status: 'CANCELLED', cancelReason: 'STUDENT' })
    },
  })
  const engine = new AssistantEngine({ gateway, storage, storageKey: 'cancel-unknown', uuid: () => 'key-unknown', now: () => NOW })

  let reply = await engine.say('取消预约 M2-1')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.key, 'key-unknown')

  reply = await engine.say('确认')
  assert.equal(reply.uncertain, true)
  assert.equal(reply.pending.phase, 'UNKNOWN')
  assert.deepEqual(reply.pending.args, { id: 'M2-1' })
  assert.equal(reply.pending.key, 'key-unknown')
  const stored = JSON.parse(storage.getItem('cancel-unknown'))
  assert.equal(stored.pending.phase, 'UNKNOWN')
  assert.equal(stored.pending.kind, 'reservation-cancel')

  reply = await engine.say('取消')
  assert.equal(reply.uncertain, true)
  assert.equal(reply.pending.phase, 'UNKNOWN')

  reply = await engine.say('重试。')
  assert.equal(reply.uncertain, true)
  assert.equal(reply.pending.phase, 'UNKNOWN')
  assert.deepEqual(reply.pending.args, { id: 'M2-1' })
  assert.equal(reply.pending.key, 'key-unknown')
  assert.equal(attempts, 2)

  reply = await engine.say('重试！')
  assert.equal(attempts, 3)
  assert.equal(reply.pending, null)
  assert.equal(reply.result.outcome, 'success')
  assert.equal(reply.result.title, '预约取消成功')
  assert.equal(gateway.callsOf('reservation').length, 1)
})

test('reservation cancellation clears the draft on a definitive business rejection and restores persisted drafts', async () => {
  const row = reservationRow({ id: 'M2-race' })
  const storage = memoryStorage()
  const gateway = createGateway({
    interpret: sequence({ intent: 'cancel_reservation', fields: { id: 'M2-race' } }),
    reservation: async () => clone(row),
    cancelReservation: async () => { throw { status: 409, code: 13006, message: '预约已开始，不能取消' } },
  })
  const engine = new AssistantEngine({ gateway, storage, storageKey: 'cancel-reject', uuid: () => 'key-reject', now: () => NOW })

  let reply = await engine.say('取消预约 M2-race')
  assert.equal(reply.pending.phase, 'READY')
  reply = await engine.say('确认')
  assert.equal(reply.pending, null)
  assert.equal(reply.result.outcome, 'rejected')
  assert.equal(reply.result.kind, 'reservation-cancel')
  assert.equal(reply.result.message, '预约已开始，不能取消')
  assert.equal(gateway.callsOf('cancelReservation').length, 1)
  reply = await engine.say('确认')
  assert.equal(gateway.callsOf('cancelReservation').length, 1)

  const persistStorage = memoryStorage()
  const persistGateway = createGateway({
    interpret: sequence({ intent: 'cancel_reservation', fields: { id: 'M2-race' } }),
    reservation: async () => clone(row),
    cancelReservation: async (id) => reservationRow({ id, status: 'CANCELLED', cancelReason: 'STUDENT' }),
  })
  const first = new AssistantEngine({ gateway: persistGateway, storage: persistStorage, storageKey: 'cancel-restore', uuid: () => 'key-restore', now: () => NOW })
  reply = await first.say('取消预约 M2-race')
  assert.equal(reply.pending.phase, 'READY')
  const restored = new AssistantEngine({ gateway: persistGateway, storage: persistStorage, storageKey: 'cancel-restore', uuid: () => 'key-new', now: () => NOW })
  assert.equal(restored.restore(), true)
  const restoredDraft = restored.currentPending()
  assert.equal(restoredDraft.kind, 'reservation-cancel')
  assert.equal(restoredDraft.phase, 'READY')
  assert.equal(restoredDraft.fields.id, 'M2-race')
  assert.deepEqual(restoredDraft.args, { id: 'M2-race' })
  assert.equal(restoredDraft.key, 'key-restore')
  assert.match(restoredDraft.preview.join('\n'), /业务：取消个人座位预约/)
  reply = await restored.say('确认')
  assert.equal(reply.pending, null)
  assert.equal(reply.result.outcome, 'success')

  const tampered = memoryStorage()
  tampered.setItem('cancel-bad', JSON.stringify({
    v: 1, binding: 'cancel-bad',
    pending: { kind: 'reservation-cancel', phase: 'UNKNOWN', fields: { id: 'M2-race' }, args: { id: '../bad' }, key: 'key-bad' },
    last: null,
  }))
  const bad = new AssistantEngine({ gateway: createGateway({}), storage: tampered, storageKey: 'cancel-bad', now: () => NOW })
  assert.equal(bad.restore(), false)
  assert.equal(bad.currentPending(), null)
})

test('reservation cancellation paginates upcoming bookings, falls back to local time without calendar, and clears mismatched targets', async () => {
  const r1 = reservationRow({ id: 'M2-1' })
  const r2 = reservationRow({ id: 'M2-2' })
  const r3 = reservationRow({ id: 'M2-3' })
  const gateway = createGateway({
    interpret: sequence(
      { intent: 'cancel_reservation' },
      { intent: 'cancel_reservation', fields: { id: 'M2-mis' } },
    ),
    calendar: async () => { throw { status: 503, message: '日历服务暂不可用' } },
    upcoming: async (pageNo = 1, pageSize = 2) => pageNo === 2
      ? { items: [r3], total: 3, pageNo: 2, pageSize }
      : { items: [r1, r2], total: 3, pageNo: 1, pageSize },
    reservation: async () => clone(reservationRow({ id: 'M2-other' })),
    cancelReservation: async () => { throw new Error('must not write') },
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'cancel-pages', now: () => NOW })

  let reply = await engine.say('取消我的预约')
  assert.equal(gateway.callsOf('upcoming').length, 2)
  assert.deepEqual(gateway.callsOf('upcoming')[1].args, [2, 2])
  assert.equal(reply.pending.kind, 'reservation-cancel')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['M2-1', 'M2-2', 'M2-3'])
  assert.equal(gateway.callsOf('calendar').length, 1)
  assert.equal(gateway.callsOf('cancelReservation').length, 0)

  reply = await engine.say('取消预约 M2-mis')
  assert.match(reply.text, /预约信息与编号不一致/)
  assert.equal(reply.pending, null)
  assert.equal(gateway.callsOf('cancelReservation').length, 0)
})

test('floor filters candidates by normalized floor label and supports deterministic floor and index selection', async () => {
  const handan1F = room('R1', '文科图书馆 · 博雅自习室', 8, 22, { campusName: '邯郸校区', buildingName: '文科图书馆', floorLabel: '1F' })
  const handan1F2 = room('R2', '理科图书馆 · 静思阅览室', 8, 22, { campusName: '邯郸校区', buildingName: '理科图书馆', floorLabel: '1F' })
  const jiangwan2F = room('R3', '江湾图书馆 · 知行自习室', 8, 22, { campusName: '江湾校区', buildingName: '江湾图书馆', floorLabel: '2F' })
  const seatsByRoom = {
    R1: [seat('s1', 'A1', 'FREE', true, 1, 1)],
    R2: [seat('s2', 'B2', 'FREE', false, 1, 2)],
    R3: [seat('s3', 'C3', 'FREE', false, 2, 1)],
  }
  const rooms = { R1: handan1F, R2: handan1F2, R3: jiangwan2F }
  const interpret = sequence({ intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11 } })
  const gateway = createGateway({
    interpret,
    roomAvailability: async () => [
      { room: handan1F, freeSeatCount: 2, seatCount: 3 },
      { room: handan1F2, freeSeatCount: 1, seatCount: 2 },
      { room: jiangwan2F, freeSeatCount: 4, seatCount: 6 },
    ],
    seatMap: async (roomId, date, startAt, endAt) => ({ room: rooms[roomId], usageDate: date, startAt, endAt, seats: seatsByRoom[roomId] || [] }),
  })
  const storage = memoryStorage()
  let keyNo = 0
  const engine = new AssistantEngine({ gateway, storage, storageKey: 'floor-test', uuid: () => `key-${++keyNo}`, now: () => NOW })

  let reply = await engine.say('查明天9到11点可预约座位')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['R1', 'R2', 'R3'])
  assert.equal(reply.pending.choices[0].field, 'roomId')
  assert.equal(reply.pending.choices[0].floorLabel, '1F')
  assert.match(reply.pending.choices[0].label, /文科图书馆 · 博雅自习室 · 1F/)
  assert.match(reply.pending.choices[0].detail, /邯郸校区 · 文科图书馆 · 1F/)
  assert.equal(gateway.callsOf('interpret').length, 1)

  const restoredList = new AssistantEngine({ gateway: createGateway(), storage, storageKey: 'floor-test' })
  assert.equal(restoredList.restore(), true)
  assert.equal(restoredList.currentPending().choices[0].field, 'roomId')
  assert.equal(restoredList.currentPending().choices[0].floorLabel, '1F')

  reply = await engine.say('选1楼')
  assert.equal(gateway.callsOf('interpret').length, 1)
  assert.equal(gateway.callsOf('roomAvailability').length, 2)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.floor, '1楼')
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['R1', 'R2'])
  assert.ok(!reply.pending.choices.some((choice) => choice.value === 'R3'))
  assert.doesNotMatch(reply.text, /江湾图书馆|R3/)
  const context = JSON.parse(buildDraftContext(reply.pending))
  assert.equal(context.fields.floor, '1楼')
  assert.equal(Object.hasOwn(context, 'choices'), false)
  assert.equal(Object.hasOwn(context, 'seatMap'), false)

  reply = await engine.say('选第2个')
  assert.equal(gateway.callsOf('interpret').length, 1)
  assert.equal(reply.pending.fields.roomId, 'R2')
  assert.equal(reply.pending.fields.floor, '1楼')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.seatMap.roomId, 'R2')
  assert.equal(reply.pending.seatMap.location, '邯郸校区 · 理科图书馆 · 1F')
  assert.equal(reply.pending.seatMap.seats[0].seatCode, 'B2')
  assert.equal(reply.pending.seatMap.seats[0].rowNo, 1)
  assert.equal(reply.pending.seatMap.seats[0].columnNo, 2)
  assert.match(reply.text, /座位图/)

  reply = await engine.say('B2')
  assert.equal(gateway.callsOf('interpret').length, 1)
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.seatId, 's2')
  assert.deepEqual(reply.pending.args, { seatId: 's2', usageDate: DATE, startAt: START, endAt: END })
  assert.equal(reply.pending.key, 'key-1')
  assert.equal(gateway.callsOf('submitSeat').length, 0)
})

test('floor selection auto-selects a single matching classroom and reports no match without fallback', async () => {
  const r1 = room('R1', '文科图书馆 · 博雅自习室', 8, 22, { campusName: '邯郸校区', buildingName: '文科图书馆', floorLabel: '1F' })
  const r2 = room('R2', '江湾图书馆 · 知行自习室', 8, 22, { campusName: '江湾校区', buildingName: '江湾图书馆', floorLabel: '2F' })
  const seats = [seat('s1', 'A1', 'FREE', true, 1, 1)]
  const gateway = createGateway({
    interpret: sequence({ intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11 } }),
    roomAvailability: async () => [
      { room: r1, freeSeatCount: 1, seatCount: 2 },
      { room: r2, freeSeatCount: 1, seatCount: 2 },
    ],
    seatMap: async (roomId, date, startAt, endAt) => ({ room: r1, usageDate: date, startAt, endAt, seats }),
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'floor-single', uuid: () => 'key-single', now: () => NOW })
  let reply = await engine.say('查明天9到11点可预约座位')
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['R1', 'R2'])

  reply = await engine.say('选1楼')
  assert.equal(gateway.callsOf('interpret').length, 1)
  assert.equal(reply.pending.fields.floor, '1楼')
  assert.equal(reply.pending.fields.roomId, 'R1')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.seatMap.roomId, 'R1')
  assert.equal(reply.pending.seatMap.seats[0].seatCode, 'A1')
  assert.match(reply.text, /座位图/)

  // 模型直接返回楼层条件且仅匹配 1 间教室时也会自动选定并展示座位图。
  const directGateway = createGateway({
    interpret: sequence({ intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, campus: '邯郸校区', floor: '1F' } }),
    roomAvailability: async () => [
      { room: r1, freeSeatCount: 1, seatCount: 2 },
      { room: r2, freeSeatCount: 1, seatCount: 2 },
    ],
    seatMap: async (roomId, date, startAt, endAt) => ({ room: r1, usageDate: date, startAt, endAt, seats }),
  })
  const direct = new AssistantEngine({ gateway: directGateway, storage: memoryStorage(), storageKey: 'floor-direct', now: () => NOW })
  reply = await direct.say('查1楼明天9到11点可预约座位')
  assert.equal(reply.pending.fields.roomId, 'R1')
  assert.equal(reply.pending.seatMap.roomId, 'R1')
  assert.equal(directGateway.callsOf('seatMap').length, 1)

  // 无匹配楼层时不回退其他楼层或全量候选。
  const noneGateway = createGateway({
    interpret: sequence({ intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11 } }),
    roomAvailability: async () => [
      { room: r1, freeSeatCount: 1, seatCount: 2 },
      { room: r2, freeSeatCount: 1, seatCount: 2 },
    ],
  })
  const none = new AssistantEngine({ gateway: noneGateway, storage: memoryStorage(), storageKey: 'floor-none', now: () => NOW })
  await none.say('查明天9到11点可预约座位')
  reply = await none.say('选3楼')
  assert.equal(noneGateway.callsOf('interpret').length, 1)
  assert.equal(reply.error, true)
  assert.match(reply.text, /没有找到位于3楼的可预约教室/)
  assert.equal(reply.pending.fields.floor, '3楼')
  assert.equal(reply.pending.fields.roomId, undefined)
  assert.equal(reply.pending.choices, undefined)
  assert.doesNotMatch(reply.text, /R1|R2|文科图书馆|江湾图书馆/)
  assert.equal(noneGateway.callsOf('seatMap').length, 0)
})

test('classroom candidates support floor filtering, ordinal selection and single-match auto selection', async () => {
  const c1 = room('C1', '报告厅A', 8, 22, { campusName: '邯郸校区', buildingName: '理科图书馆', floorLabel: '1F' })
  const c2 = room('C2', '报告厅B', 8, 22, { campusName: '邯郸校区', buildingName: '理科图书馆', floorLabel: '1F' })
  const c3 = room('C3', '报告厅C', 8, 22, { campusName: '江湾校区', buildingName: '江湾图书馆', floorLabel: '2F' })
  const interpret = sequence(
    { intent: 'apply_classroom', fields: { date: DATE, startHour: 9, endHour: 11, floor: '1F' } },
    { intent: 'query_eligible_classrooms', fields: { campus: '江湾校区', floor: '2楼' } },
    { intent: 'apply_classroom', fields: { date: DATE, startHour: 9, endHour: 11, campus: '江湾校区', floor: '2F' } },
  )
  const gateway = createGateway({
    interpret,
    eligibleClassrooms: async () => [c1, c2, c3],
    submitClassroom: async () => { throw new Error('must not write') },
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'classroom-floor', uuid: () => 'key-1', now: () => NOW })

  let reply = await engine.say('申请1楼明天9到11点整间教室')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.floor, '1F')
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['C1', 'C2'])
  assert.equal(reply.pending.choices[0].field, 'roomId')
  assert.equal(reply.pending.choices[0].floorLabel, '1F')
  assert.match(reply.pending.choices[0].label, /报告厅A · 1F/)
  assert.match(reply.pending.choices[0].detail, /邯郸校区 · 理科图书馆 · 1F/)

  reply = await engine.say('选第1个')
  assert.equal(gateway.callsOf('interpret').length, 1)
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.roomId, 'C1')
  assert.deepEqual(reply.pending.args, { roomId: 'C1', startAt: START, endAt: END, purpose: '' })
  assert.equal(reply.pending.key, 'key-1')

  reply = await engine.say('江湾校区有哪些可借整间教室')
  assert.equal(gateway.callsOf('interpret').length, 2)
  assert.deepEqual(reply.items.map((item) => item.id), ['C3'])
  assert.match(reply.items[0].detail, /江湾校区 · 江湾图书馆 · 2F/)
  assert.match(reply.text, /位于江湾校区 · 2楼的可申请整间教室共 1 间/)
  assert.equal(engine.currentPending().phase, 'READY')
  assert.equal(engine.currentPending().fields.roomId, 'C1')

  reply = await engine.say('申请江湾校区2楼明天9到11点整间教室')
  assert.equal(gateway.callsOf('interpret').length, 3)
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.roomId, 'C3')
  assert.match(reply.pending.preview.join('\n'), /位置：江湾校区 · 江湾图书馆 · 2F/)
  assert.equal(gateway.callsOf('submitClassroom').length, 0)
})

test('cancellable reservation candidates carry id field and support deterministic ordinal selection', async () => {
  const r1 = reservationRow({ id: 'M2-1' })
  const r2 = reservationRow({ id: 'M2-2', seatCode: 'A18' })
  const gateway = createGateway({
    interpret: sequence({ intent: 'cancel_reservation' }),
    calendar: async () => ({ serverTime: new Date(NOW).toISOString(), availableDates: [], maxSingleHours: 4 }),
    upcoming: async () => ({ items: [r1, r2], total: 2, pageNo: 1, pageSize: 20 }),
    reservation: async (id) => id === 'M2-1' ? r1 : r2,
    cancelReservation: async () => { throw new Error('must not write before confirm') },
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'cancel-choice', uuid: () => 'key-cancel', now: () => NOW })
  let reply = await engine.say('取消我的预约')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['M2-1', 'M2-2'])
  assert.ok(reply.pending.choices.every((choice) => choice.field === 'id'))

  reply = await engine.say('选第1个')
  assert.equal(gateway.callsOf('interpret').length, 1)
  assert.equal(gateway.callsOf('reservation').length, 1)
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.id, 'M2-1')
  assert.deepEqual(reply.pending.args, { id: 'M2-1' })
  assert.equal(reply.pending.key, 'key-cancel')
  assert.equal(gateway.callsOf('cancelReservation').length, 0)
})

test('seat map is shown after classroom selection and direct seat clicks revalidate before READY', async () => {
  const roomA = room('1201', '第一教学楼 1201', 8, 22, { campusName: '邯郸校区', buildingName: '第一教学楼', floorLabel: '1F' })
  const seats = [
    seat('seat-a17', 'A17', 'FREE', true, 1, 1),
    seat('seat-b01', 'B01', 'FREE', false, 1, 2),
    seat('seat-a18', 'A18', 'OCCUPIED', false, 2, 1),
  ]
  const interpret = sequence({ intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '1201' } })
  const gateway = createGateway({
    interpret,
    roomAvailability: async () => [{ room: roomA, freeSeatCount: 2, seatCount: 3 }],
    seatMap: async (roomId, date, startAt, endAt) => ({ room: roomA, usageDate: date, startAt, endAt, seats }),
    submitSeat: async () => { throw new Error('must not write before confirm') },
  })
  let keyNo = 0
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'seat-map', uuid: () => `key-${++keyNo}`, now: () => NOW })

  let reply = await engine.say('查明天9到11点 1201教室的座位')
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['seat-a17', 'seat-b01'])
  assert.ok(reply.pending.choices.every((choice) => choice.field === 'seatId'))
  assert.equal(reply.pending.seatMap.roomId, '1201')
  assert.equal(reply.pending.seatMap.location, '邯郸校区 · 第一教学楼 · 1F')
  assert.deepEqual(reply.pending.seatMap.seats.map((entry) => entry.seatCode), ['A17', 'B01', 'A18'])
  assert.equal(reply.pending.seatMap.seats[2].availability, 'OCCUPIED')
  assert.match(reply.text, /座位图/)
  assert.equal(gateway.callsOf('seatMap').length, 1)
  assert.doesNotMatch(buildDraftContext(reply.pending), /seatMap|choices|A17/)

  reply = await engine.say('选座位 A17')
  assert.equal(gateway.callsOf('interpret').length, 1)
  assert.equal(gateway.callsOf('seatMap').length, 2)
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.seatId, 'seat-a17')
  assert.equal(reply.pending.key, 'key-1')
  assert.equal(reply.pending.seatMap.roomId, '1201')
  assert.equal(reply.pending.seatMap.seats[0].availability, 'FREE')
  assert.match(reply.pending.preview.join('\n'), /位置：邯郸校区 · 第一教学楼 · 1F/)
  assert.equal(gateway.callsOf('submitSeat').length, 0)

  reply = await engine.say('选座位 B01')
  assert.equal(gateway.callsOf('interpret').length, 1)
  assert.equal(gateway.callsOf('seatMap').length, 3)
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.seatId, 'seat-b01')
  assert.equal(reply.pending.key, 'key-2')
  assert.deepEqual(reply.pending.args, { seatId: 'seat-b01', usageDate: DATE, startAt: START, endAt: END })
  assert.equal(gateway.callsOf('submitSeat').length, 0)

  reply = await engine.say('选座位 A18')
  assert.equal(gateway.callsOf('interpret').length, 1)
  assert.equal(gateway.callsOf('seatMap').length, 4)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.seatId, undefined)
  assert.equal(reply.pending.key, undefined)
  assert.match(reply.text, /不可预约/)
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['seat-a17', 'seat-b01'])
  assert.equal(gateway.callsOf('submitSeat').length, 0)
})

test('UNKNOWN write state blocks deterministic seat and candidate picks', async () => {
  const seatMapCalls = []
  const { engine, gateway } = await prepareSeatEngine(async () => {
    throw Object.assign(new Error('服务暂时不可用'), { status: 503, resultUncertain: true })
  }, { key: 'key-original' })
  const reply = await engine.say('确认')
  assert.equal(reply.pending.phase, 'UNKNOWN')
  const before = clone(engine.currentPending())
  const seatMapCount = gateway.callsOf('seatMap').length
  const submitCount = gateway.callsOf('submitSeat').length
  const interpretCount = gateway.callsOf('interpret').length

  const blocked = await engine.say('选座位 A17')
  assert.equal(blocked.uncertain, true)
  assert.match(blocked.text, /尚未确认/)
  assert.deepEqual(engine.currentPending(), before)
  assert.equal(gateway.callsOf('seatMap').length, seatMapCount)
  assert.equal(gateway.callsOf('submitSeat').length, submitCount)
  assert.equal(gateway.callsOf('interpret').length, interpretCount)
})

test('restored seat map snapshots are sanitized and dropped when inconsistent with the draft', async () => {
  const storage = memoryStorage()
  const { engine } = await prepareSeatEngine(async () => { throw new Error('must not write') }, {
    storage, storageKey: 'seat-map-restore', key: 'restore-map-key',
  })
  assert.equal(engine.currentPending().seatMap.roomId, '1201')

  const restored = new AssistantEngine({ gateway: createGateway(), storage, storageKey: 'seat-map-restore' })
  assert.equal(restored.restore(), true)
  assert.equal(restored.currentPending().seatMap.roomId, '1201')
  assert.equal(restored.currentPending().seatMap.seats.length, 2)
  assert.ok(restored.currentPending().seatMap.seats.every((entry) => entry.seatCode && entry.rowNo === 1 && entry.columnNo === 1))

  const stored = JSON.parse(storage.getItem('seat-map-restore'))
  stored.pending.seatMap.roomId = '9999'
  storage.setItem('seat-map-restore', JSON.stringify(stored))
  const mismatched = new AssistantEngine({ gateway: createGateway(), storage, storageKey: 'seat-map-restore' })
  assert.equal(mismatched.restore(), true)
  assert.equal(mismatched.currentPending().phase, 'READY')
  assert.equal(mismatched.currentPending().seatMap, undefined)
  assert.equal(mismatched.currentPending().key, 'restore-map-key')

  const invalidSeats = JSON.parse(JSON.stringify(stored))
  invalidSeats.pending.seatMap.roomId = '1201'
  invalidSeats.pending.seatMap.seats = [
    { id: 'bad id', seatCode: 'X1', rowNo: 1, columnNo: 1, hasPower: true, availability: 'FREE' },
    { id: 'seat-ok', seatCode: 'A17', rowNo: 0, columnNo: 1, hasPower: true, availability: 'FREE' },
    { id: 'seat-ok2', seatCode: 'A18', rowNo: 1, columnNo: 1, hasPower: true, availability: 'BROKEN' },
    { id: 'seat-b01', seatCode: 'B01', rowNo: 1, columnNo: 2, hasPower: false, availability: 'FREE' },
  ]
  storage.setItem('seat-map-restore', JSON.stringify(invalidSeats))
  const sanitized = new AssistantEngine({ gateway: createGateway(), storage, storageKey: 'seat-map-restore' })
  assert.equal(sanitized.restore(), true)
  assert.deepEqual(sanitized.currentPending().seatMap.seats.map((entry) => entry.id), ['seat-b01'])
})

test('seat references honor case-sensitive custom codes, canonical ids and advertised commands', async () => {
  const roomA = room('1201', '第一教学楼 1201', 8, 22, { campusName: '邯郸校区', buildingName: '第一教学楼', floorLabel: '1F' })
  const seats = [
    seat('1', 'LabA', 'FREE', false, 1, 1),
    seat('2', 'laba', 'FREE', false, 1, 2),
    seat('3', '1', 'FREE', false, 1, 3),
    seat('4', 'A1!', 'FREE', false, 2, 1),
  ]
  const interpret = sequence({ intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '1201' } })
  const gateway = createGateway({
    interpret,
    roomAvailability: async () => [{ room: roomA, freeSeatCount: seats.length, seatCount: seats.length }],
    seatMap: async (roomId, date, startAt, endAt) => ({ room: roomA, usageDate: date, startAt, endAt, seats }),
    submitSeat: async () => { throw new Error('must not write') },
  })
  let keyNo = 0
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'seat-codes', uuid: () => `key-${++keyNo}`, now: () => NOW })
  let reply = await engine.say('查明天9到11点 1201教室的座位')
  assert.equal(reply.pending.seatMap.seats.length, 4)

  // 抽屉点击使用规范座位 id，不受大小写或数字代号与 id 冲突影响。
  reply = await engine.say('选座位编号 2')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.seatId, '2')
  assert.equal(reply.pending.args.seatId, '2')
  assert.match(reply.pending.preview.join('\n'), /座位：laba（编号 2）/)

  reply = await engine.say('选座位 LabA')
  assert.equal(reply.pending.fields.seatId, '1')
  reply = await engine.say('选座位 laba')
  assert.equal(reply.pending.fields.seatId, '2')

  // 精确代号优先于另一个座位的内部 id。
  reply = await engine.say('选座位 1')
  assert.equal(reply.pending.fields.seatId, '3')
  assert.match(reply.pending.preview.join('\n'), /座位：1（编号 3）/)

  reply = await engine.say('选座位 A1!')
  assert.equal(reply.pending.fields.seatId, '4')

  reply = await engine.say('预约座位 LabA')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.seatId, '1')
  reply = await engine.say('选择 laba')
  assert.equal(reply.pending.fields.seatId, '2')
  assert.equal(gateway.callsOf('interpret').length, 1)
  assert.equal(gateway.callsOf('submitSeat').length, 0)
})

test('floor input normalization handles equivalent forms without matching adjacent floor numbers', async () => {
  const r1 = room('R1', '一楼自习室', 8, 22, { floorLabel: '1F' })
  const r2 = room('R2', '十楼自习室', 8, 22, { floorLabel: '10F' })
  const seats = [seat('s1', 'A1', 'FREE', false, 1, 1), seat('s2', 'B1', 'FREE', false, 1, 1)]
  for (const [input, expectedRoom, expectedSeat] of [
    ['选1楼', 'R1', 'A1'], ['选一楼', 'R1', 'A1'], ['选1层', 'R1', 'A1'], ['选1F', 'R1', 'A1'], ['选10楼', 'R2', 'B1'],
  ]) {
    const gateway = createGateway({
      interpret: sequence({ intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11 } }),
      roomAvailability: async () => [
        { room: r1, freeSeatCount: 1, seatCount: 1 },
        { room: r2, freeSeatCount: 1, seatCount: 1 },
      ],
      seatMap: async (roomId, date, startAt, endAt) => ({
        room: roomId === 'R1' ? r1 : r2, usageDate: date, startAt, endAt,
        seats: roomId === 'R1' ? [seats[0]] : [seats[1]],
      }),
    })
    const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: `floor-form-${input}`, now: () => NOW })
    await engine.say('查明天9到11点可预约座位')
    const reply = await engine.say(input)
    assert.equal(gateway.callsOf('interpret').length, 1, input)
    assert.equal(reply.pending.fields.roomId, expectedRoom, input)
    assert.equal(reply.pending.seatMap.roomId, expectedRoom, input)
    assert.equal(reply.pending.seatMap.seats[0].seatCode, expectedSeat, input)
  }
})

test('oversized deterministic floor input is rejected without model call or invalid draft field', async () => {
  const rooms = [
    { room: room('R1', '文科图书馆 · 博雅自习室', 8, 22, { floorLabel: '1F' }), freeSeatCount: 1, seatCount: 2 },
    { room: room('R2', '理科图书馆 · 静思阅览室', 8, 22, { floorLabel: '2F' }), freeSeatCount: 1, seatCount: 2 },
  ]
  const gateway = createGateway({
    interpret: sequence({ intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11 } }),
    roomAvailability: async () => rooms,
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'floor-oversize', now: () => NOW })
  await engine.say('查明天9到11点可预约座位')
  const reply = await engine.say(`选${'9'.repeat(81)}楼`)
  assert.equal(reply.error, true)
  assert.match(reply.text, /楼层输入过长或包含不支持的字符/)
  assert.equal(reply.pending.fields.floor, undefined)
  assert.equal(gateway.callsOf('interpret').length, 1)
  assert.equal(gateway.callsOf('roomAvailability').length, 1)
})

test('switching floor re-filters candidates and clearing floor keeps the still-valid classroom for reselection', async () => {
  const r1 = room('R1', '文科图书馆 · 博雅自习室', 8, 22, { campusName: '邯郸校区', buildingName: '文科图书馆', floorLabel: '1F' })
  const r2 = room('R2', '理科图书馆 · 静思阅览室', 8, 22, { campusName: '邯郸校区', buildingName: '理科图书馆', floorLabel: '1F' })
  const r3 = room('R3', '江湾图书馆 · 知行自习室', 8, 22, { campusName: '江湾校区', buildingName: '江湾图书馆', floorLabel: '2F' })
  const rooms = { R1: r1, R2: r2, R3: r3 }
  const seats = { R1: [seat('s1', 'A1', 'FREE', false, 1, 1)], R2: [seat('s2', 'B2', 'FREE', false, 1, 1)], R3: [seat('s3', 'C3', 'FREE', true, 1, 1)] }
  const interpret = sequence(
    { intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11 } },
    { intent: 'search_seats', clear: ['floor'] },
  )
  const gateway = createGateway({
    interpret,
    roomAvailability: async () => [
      { room: r1, freeSeatCount: 1, seatCount: 1 },
      { room: r2, freeSeatCount: 1, seatCount: 1 },
      { room: r3, freeSeatCount: 1, seatCount: 1 },
    ],
    seatMap: async (roomId, date, startAt, endAt) => ({ room: rooms[roomId], usageDate: date, startAt, endAt, seats: seats[roomId] }),
    submitSeat: async () => { throw new Error('must not write') },
  })
  let keyNo = 0
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'floor-switch', uuid: () => `key-${++keyNo}`, now: () => NOW })

  let reply = await engine.say('查明天9到11点可预约座位')
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['R1', 'R2', 'R3'])
  reply = await engine.say('选1楼')
  assert.equal(reply.pending.fields.floor, '1楼')
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['R1', 'R2'])
  assert.equal(reply.pending.seatMap, undefined)

  reply = await engine.say('选2楼')
  assert.equal(gateway.callsOf('interpret').length, 1)
  assert.equal(reply.pending.fields.floor, '2楼')
  assert.equal(reply.pending.fields.roomId, 'R3')
  assert.equal(reply.pending.seatMap.roomId, 'R3')
  assert.equal(reply.pending.fields.seatId, undefined)

  reply = await engine.say('选座位 C3')
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.key, 'key-1')
  assert.deepEqual(reply.pending.args, { seatId: 's3', usageDate: DATE, startAt: START, endAt: END })

  reply = await engine.say('取消楼层要求')
  assert.equal(gateway.callsOf('interpret').length, 2)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.floor, undefined)
  assert.equal(reply.pending.fields.roomId, 'R3')
  assert.equal(reply.pending.fields.seatId, undefined)
  assert.equal(reply.pending.key, undefined)
  assert.equal(reply.pending.args, undefined)
  assert.equal(reply.pending.seatMap.roomId, 'R3')
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['s3'])
  assert.equal(gateway.callsOf('roomAvailability').length, 5)
  assert.equal(gateway.callsOf('submitSeat').length, 0)
})

test('restored candidates validate values per field and seat coordinates follow the M1 unsigned range', async () => {
  const storage = memoryStorage()
  storage.setItem('choice-restore', JSON.stringify({
    v: 1, binding: 'choice-restore', last: null,
    pending: {
      kind: 'reservation-cancel', phase: 'COLLECTING', fields: {},
      choices: [
        { value: '../rooms/1/seat-map', label: '注入', field: 'id' },
        { value: 'M2-1', label: '   ', field: 'id' },
        { value: 'R1', label: '教室 · 座位', field: 'roomId', floorLabel: '1楼;drop' },
        { value: 'M2-2', label: '教室 · 座位2', field: 'id', floorLabel: '2F' },
      ],
    },
  }))
  const restored = new AssistantEngine({ gateway: createGateway(), storage, storageKey: 'choice-restore' })
  assert.equal(restored.restore(), true)
  const choices = restored.currentPending().choices
  assert.deepEqual(choices.map((choice) => choice.value), ['R1', 'M2-2'])
  assert.equal(choices[0].field, 'roomId')
  assert.equal(choices[0].floorLabel, undefined)
  assert.equal(choices[1].floorLabel, '2F')

  const largeGateway = createGateway({
    interpret: sequence({ intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, roomId: '1201' } }),
    roomAvailability: async () => [{ room: room('1201', '第一教学楼 1201'), freeSeatCount: 1, seatCount: 1 }],
    seatMap: async (roomId, date, startAt, endAt) => ({
      room: room('1201', '第一教学楼 1201'), usageDate: date, startAt, endAt,
      seats: [seat('s-big', 'Z1', 'FREE', false, 4294967295, 4294967295)],
    }),
  })
  const engine = new AssistantEngine({ gateway: largeGateway, storage: memoryStorage(), storageKey: 'seat-big', now: () => NOW })
  const reply = await engine.say('查明天9到11点 1201教室的座位')
  assert.equal(reply.pending.seatMap.seats.length, 1)
  assert.equal(reply.pending.seatMap.seats[0].rowNo, 4294967295)
  assert.equal(reply.pending.seatMap.seats[0].columnNo, 4294967295)
})

test('classroom candidates support deterministic floor selection with re-list and single auto-READY', async () => {
  const c1 = room('C1', '报告厅A', 8, 22, { campusName: '邯郸校区', buildingName: '理科图书馆', floorLabel: '1F' })
  const c2 = room('C2', '报告厅B', 8, 22, { campusName: '邯郸校区', buildingName: '理科图书馆', floorLabel: '1F' })
  const c3 = room('C3', '报告厅C', 8, 22, { campusName: '江湾校区', buildingName: '江湾图书馆', floorLabel: '2F' })
  const gateway = createGateway({
    interpret: sequence({ intent: 'apply_classroom', fields: { date: DATE, startHour: 9, endHour: 11 } }),
    eligibleClassrooms: async () => [c1, c2, c3],
    submitClassroom: async () => { throw new Error('must not write') },
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'classroom-floor-det', uuid: () => 'key-1', now: () => NOW })
  let reply = await engine.say('申请明天9到11点整间教室')
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['C1', 'C2', 'C3'])

  reply = await engine.say('选1楼')
  assert.equal(gateway.callsOf('interpret').length, 1)
  assert.equal(reply.pending.phase, 'COLLECTING')
  assert.equal(reply.pending.fields.floor, '1楼')
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['C1', 'C2'])

  reply = await engine.say('选2楼')
  assert.equal(gateway.callsOf('interpret').length, 1)
  assert.equal(reply.pending.phase, 'READY')
  assert.equal(reply.pending.fields.floor, '2楼')
  assert.equal(reply.pending.fields.roomId, 'C3')
  assert.deepEqual(reply.pending.args, { roomId: 'C3', startAt: START, endAt: END, purpose: '' })
  assert.equal(gateway.callsOf('submitClassroom').length, 0)
})

test('ordinal out-of-range does not call the model and exact candidate labels select deterministically', async () => {
  const r1 = room('R1', '文科图书馆 · 博雅自习室', 8, 22, { campusName: '邯郸校区', buildingName: '文科图书馆', floorLabel: '1F' })
  const r2 = room('R2', '理科图书馆 · 静思阅览室', 8, 22, { campusName: '邯郸校区', buildingName: '理科图书馆', floorLabel: '1F' })
  const seats = [seat('s2', 'B2', 'FREE', false, 1, 1)]
  const gateway = createGateway({
    interpret: sequence({ intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11 } }),
    roomAvailability: async () => [
      { room: r1, freeSeatCount: 1, seatCount: 1 },
      { room: r2, freeSeatCount: 1, seatCount: 1 },
    ],
    seatMap: async (roomId, date, startAt, endAt) => ({ room: r2, usageDate: date, startAt, endAt, seats }),
  })
  const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: 'ordinal-range', now: () => NOW })
  let reply = await engine.say('查明天9到11点可预约座位')
  const secondLabel = reply.pending.choices[1].label

  reply = await engine.say('选第5个')
  assert.equal(reply.error, true)
  assert.match(reply.text, /当前只有 2 个可选候选项/)
  assert.equal(gateway.callsOf('interpret').length, 1)
  assert.deepEqual(reply.pending.choices.map((choice) => choice.value), ['R1', 'R2'])

  reply = await engine.say(secondLabel)
  assert.equal(gateway.callsOf('interpret').length, 1)
  assert.equal(reply.pending.fields.roomId, 'R2')
  assert.equal(reply.pending.fields.floor, undefined)
  assert.equal(reply.pending.seatMap.roomId, 'R2')
})

test('frontend interpretation whitelist sanitizes floor and restored outlet seat maps match the draft', async () => {
  const cases = [
    [{ floor: '1楼' }, '1楼'],
    [{ floor: '1楼;drop' }, undefined],
    [{ floor: 123 }, undefined],
    [{ floor: '1'.repeat(81) }, undefined],
  ]
  for (const [fields, expected] of cases) {
    const gateway = createGateway({
      interpret: async () => ({ intent: 'search_seats', fields: { date: DATE, startHour: 9, endHour: 11, ...fields } }),
      roomAvailability: async () => [],
    })
    const engine = new AssistantEngine({ gateway, storage: memoryStorage(), storageKey: `floor-whitelist-${JSON.stringify(fields)}`, now: () => NOW })
    const reply = await engine.say('查明天9到11点可预约座位')
    assert.equal(reply.pending.fields.floor, expected, JSON.stringify(fields))
  }

  const storage = memoryStorage()
  const { engine } = await prepareSeatEngine(async () => { throw new Error('must not write') }, {
    storage, storageKey: 'seat-power-restore', key: 'power-key',
  })
  const stored = JSON.parse(storage.getItem('seat-power-restore'))
  stored.pending.fields.hasPower = false
  stored.pending.seatMap.hasPower = false
  storage.setItem('seat-power-restore', JSON.stringify(stored))
  const restored = new AssistantEngine({ gateway: createGateway(), storage, storageKey: 'seat-power-restore' })
  assert.equal(restored.restore(), true)
  assert.equal(restored.currentPending().seatMap.hasPower, false)

  stored.pending.seatMap.hasPower = true
  storage.setItem('seat-power-restore', JSON.stringify(stored))
  const mismatched = new AssistantEngine({ gateway: createGateway(), storage, storageKey: 'seat-power-restore' })
  assert.equal(mismatched.restore(), true)
  assert.equal(mismatched.currentPending().seatMap, undefined)
})
