import type {
  AssistantChoice, AssistantChoiceField, AssistantDisplayItem, AssistantDraft, AssistantDraftKind, AssistantFields,
  AssistantGateway, AssistantInterpretation, AssistantReceipt, AssistantReply, AssistantSeatMap, AssistantStorage,
} from '../types/assistant.ts'
import type { ApplicationAction, ApplicationScope } from '../types/classroom.ts'
import type { Room } from '../types/resource.ts'
import type { Reservation, RoomAvailability, SeatAvailability, SeatMap } from '../types/reservation.ts'
import type { RepairAction, RepairAssignee, RepairOrder, RepairScope } from '../types/workflow.ts'
import { actionWindow, beijingTime, hourInstant, reservationCreationNotice, reservationStatus } from './reservation.ts'
import { actionLabel as classroomActionLabel, applicationStatus } from './classroom.ts'
import { repairActionLabels, repairStatusLabels } from './repair.ts'

const CREDENTIAL_LIKE = /Bearer\s+\S+|(?:密码|口令|token|令牌)\s*[:：]\s*\S+/i
const MAX_INPUT = 2500
const MAX_CONTEXT = 2000
const STORAGE_VERSION = 1

const INTENTS = new Set([
  'help', 'identity', 'confirm', 'cancel', 'retry', 'clarify', 'unsupported',
  'search_seats', 'reserve_seat', 'rebook_seat', 'cancel_reservation', 'query_history', 'query_reservations', 'query_reservation',
  'apply_classroom', 'query_applications', 'query_application', 'query_eligible_classrooms',
  'create_repair', 'query_repairs', 'query_repair', 'query_assignees', 'classroom_action', 'repair_action',
])
const CLASSROOM_ACTIONS = new Set(['initial-approval', 'final-approval', 'rejection', 'sync'])
const REPAIR_ACTIONS = new Set(['assignment', 'start', 'completion', 'acceptance', 'sync', 'evaluation'])
const APPLICATION_SCOPES = new Set(['mine', 'review'])
const REPAIR_SCOPES = new Set(['mine', 'managed', 'assigned', 'escalated'])
const CLEARABLE = new Set([
  'date', 'startHour', 'endHour', 'roomId', 'seatId', 'campus', 'building', 'floor', 'hasPower', 'id', 'title', 'description',
  'purpose', 'assigneeAccountId', 'rating', 'comment',
])
const DRAFT_KINDS = new Set(['seat', 'reservation-cancel', 'classroom', 'repair', 'classroom-action', 'repair-action'])
const CHOICE_FIELDS = new Set<AssistantChoiceField>(['roomId', 'seatId', 'id'])
const FIELD_KEYS = [
  'date', 'startHour', 'endHour', 'roomId', 'seatId', 'campus', 'building', 'floor', 'hasPower', 'id', 'title', 'description',
  'purpose', 'assigneeAccountId', 'rating', 'comment',
] as const
const MAX_SEAT_MAP_SEATS = 400
const MAX_SEAT_COORDINATE = 4294967295
const VISIBLE_CHOICE_LIMIT = 20
const SEAT_AVAILABILITIES = new Set(['FREE', 'OCCUPIED', 'UNAVAILABLE'])

const FIELDS_BY_INTENT: Record<string, readonly string[]> = {
  search_seats: ['date', 'startHour', 'endHour', 'roomId', 'seatId', 'campus', 'building', 'floor', 'hasPower'],
  reserve_seat: ['date', 'startHour', 'endHour', 'roomId', 'seatId', 'campus', 'building', 'floor', 'hasPower'],
  rebook_seat: ['date', 'startHour', 'endHour', 'id'],
  cancel_reservation: ['id'],
  apply_classroom: ['date', 'startHour', 'endHour', 'roomId', 'purpose', 'campus', 'building', 'floor'],
  query_eligible_classrooms: ['campus', 'building', 'floor'],
  query_reservation: ['id'],
  query_application: ['id'],
  query_repair: ['id'],
  query_assignees: ['roomId'],
  create_repair: ['roomId', 'title', 'description'],
  classroom_action: ['id', 'comment'],
  repair_action: ['id', 'assigneeAccountId', 'rating', 'comment'],
}

const KIND_LABELS: Record<AssistantDraftKind, string> = {
  seat: '个人座位预约',
  'reservation-cancel': '预约取消',
  classroom: '整间教室申请',
  repair: '故障报修',
  'classroom-action': '整教室申请处理',
  'repair-action': '维修工单处理',
}
const APPLICATION_SCOPE_LABELS: Record<string, string> = { mine: '我的整教室申请', review: '审批范围内整教室申请' }
const REPAIR_SCOPE_LABELS: Record<string, string> = {
  mine: '我的报修', managed: '管理范围内工单', assigned: '分派给我的维修任务', escalated: '超时升级工单',
}
const appStatusMap = applicationStatus as unknown as Record<string, string>
const appActionMap = classroomActionLabel as unknown as Record<string, string>
const repairStatusMap = repairStatusLabels as unknown as Record<string, string>
const repairActionMap = repairActionLabels as unknown as Record<string, string>

const CONFIRM_COMMANDS = new Set(['确认', '确认提交', '确认预约', '确认申请', '确认报修', '确认处理', '是的', '是', '提交', '确定'])
const CANCEL_COMMANDS = new Set(['取消', '取消本次', '取消草稿', '放弃', '放弃草稿', '不提交了', '算了'])
const RESET_COMMANDS = new Set(['重新开始', '清空', '清空对话', '重置', '新对话'])
const RETRY_COMMANDS = new Set(['重试', '重试原操作', '确认重试', '核对', '核对结果', '再试一次', '重试核对'])
const HELP_COMMANDS = new Set(['帮助', 'help', '菜单', '你能做什么', '怎么用', '使用说明', '功能'])
const IDENTITY_COMMANDS = new Set(['我是谁', '我的身份', '当前身份', '身份'])
const STUDENT_ONLY_INTENTS = new Set([
  'search_seats', 'reserve_seat', 'rebook_seat', 'cancel_reservation', 'query_history', 'query_reservations', 'query_reservation',
])
const ADMIN_STUDENT_ONLY_MESSAGE = '当前账号为管理员，查座位、预约座位、同席再约、取消预约以及个人历史／当前预约查询仅对学生账号开放；如需查询预约记录，请到已授权的“预约管理”页面查看，整教室申请与维修工单可继续在此办理。'

const DATE_HINT = /(?:今天|明天|后天|大后天|昨天|前天|周[一二三四五六日天]|星期[一二三四五六日天]|下+周|本?周|月[初底]|\d{4}\s*[-/年]\s*\d{1,2}\s*[-/月]\s*\d{1,2}\s*[日号]?|\d{1,2}\s*月\s*\d{1,2}\s*[日号])/
const TIME_HINT = /(?:[\d零〇一二两三四五六七八九十]+\s*[点时]|[:：]\s*\d|点半|半点|整点|上午|下午|中午|晚上|早上|早晨|凌晨|傍晚|通宵|\d+\s*(?:到|至|[-~—])\s*\d+)/u

export interface AssistantEngineOptions {
  gateway: AssistantGateway
  storage?: AssistantStorage | null
  storageKey?: string
  accountType?: 'STUDENT' | 'ADMIN'
  displayName?: string
  now?: () => number
  uuid?: () => string
}

export function helpText(role: 'STUDENT' | 'ADMIN' = 'STUDENT'): string {
  const lines = ['我可以帮你办理以下公开业务（所有写操作都会先展示确认卡片，只有输入“确认”或点击“确认提交”才会调用原业务接口）：']
  if (role === 'STUDENT') {
    lines.push(
      '- 查座位：例如“查明天9到11点可预约座位”“查明天9到11点有插座的座位”',
      '- 预约座位：说明日期、整点时段、教室和座位（可说明插座条件），例如“预约明天9到11点 1201教室 A17 有插座”',
      '- 同席再约：例如“再约 123 明天14到16点”（使用原预约教室与座位，须给新的日期时段）',
      '- 取消预约：“取消预约 123”或“取消我的预约”（仅限本人尚未开始的预约，开始后不能主动取消）',
      '- 查询预约：“查我的预约”“查历史预约”“查预约 123”',
    )
  }
  lines.push(
    '- 整间教室：“申请整间教室 明天9到11点 报告厅 用途：班会”“查可借整间教室”“查我的整间申请”',
    '- 报修与查询：“报修 房间12 标题：灯不亮 描述：第二排照明无法开启”“查我的报修”“查报修 M3-...”',
  )
  if (role === 'ADMIN') {
    lines.push(
      '- 整教室审批：“审批待办”“初审通过 M2-...”“终审通过 M2-...”“驳回申请 M2-... 原因：材料不全”“核对申请 M2-...”',
      '- 维修处理：“查维修待办”“查我的维修任务”“查升级工单”“派单 M3-... 给35”“开工 M3-...”“完工 M3-...”“验收通过 M3-...”“评价 M3-... 5分 评语：维修及时”“核对报修 M3-...”',
      '- 维修员查询：“房间12可派维修员”',
      '- 说明：管理员账号不开放学生端个人座位查询、预约与取消功能；如需查询预约记录，请到已授权的“预约管理”页面查看。',
    )
  }
  lines.push('当前助手不支持撤回整教室申请或取消报修；如需这些操作，请到对应业务页面处理。')
  return lines.join('\n')
}

function randomKey(): string {
  const cryptoApi = globalThis.crypto
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const value = Math.floor(Math.random() * 16)
    return (ch === 'x' ? value : (value & 0x3) | 0x8).toString(16)
  })
}

function cleanText(value: unknown, maxCodePoints: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  return Array.from(trimmed).length <= maxCodePoints ? trimmed : undefined
}

function cleanId(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) value = String(value)
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return /^[A-Za-z0-9_-]{1,64}$/.test(trimmed) ? trimmed : undefined
}

function cleanRoomRef(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed || Array.from(trimmed).length > 80) return undefined
  if (/[/\\?#&=%<>`"';]/.test(trimmed)) return undefined
  for (const ch of trimmed) {
    const code = ch.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return undefined
  }
  return trimmed
}

function cleanAccount(value: unknown): string | undefined {
  const text = cleanId(value)
  return text && /^[1-9][0-9]{0,18}$/.test(text) ? text : undefined
}

function validDate(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (!match) return undefined
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3])
  if (month < 1 || month > 12 || day < 1) return undefined
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (day > days[month - 1]) return undefined
  return `${match[1]}-${match[2]}-${match[3]}`
}

function cleanHour(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 24 ? value : undefined
}

function cleanRating(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5 ? value : undefined
}

function cloneJson<T>(value: T): T {
  return value === null || value === undefined ? value : JSON.parse(JSON.stringify(value)) as T
}

function statusLabel(map: Record<string, string>, value: unknown): string {
  if (typeof value !== 'string' || !value) return '未知'
  return map[value] || value
}

function formatHours(startHour: number, endHour: number): string {
  const two = (value: number) => String(value).padStart(2, '0')
  return `${two(startHour)}:00 - ${two(endHour)}:00`
}

function roomLabel(room: { id?: string; name?: string; floorLabel?: string | null } | null | undefined): string {
  const name = room && typeof room.name === 'string' ? room.name.trim() : ''
  const floor = room && typeof room.floorLabel === 'string' ? room.floorLabel.trim() : ''
  if (name && floor && !name.includes(floor)) return `${name} · ${floor}`
  if (name) return name
  return room && room.id ? `教室 ${room.id}` : '未知教室'
}

function roomLocationLabel(room: { campusName?: string | null; buildingName?: string | null; floorLabel?: string | null } | null | undefined): string {
  const campus = room && typeof room.campusName === 'string' ? room.campusName.trim() : ''
  const building = room && typeof room.buildingName === 'string' ? room.buildingName.trim() : ''
  const floor = room && typeof room.floorLabel === 'string' ? room.floorLabel.trim() : ''
  return [campus, building, floor].filter(Boolean).join(' · ')
}

function normalizePlace(value: string): string {
  return value.toLowerCase().replace(/\s+/g, '').replace(/校区$/u, '')
}

const CN_FLOOR_DIGITS: Record<string, string> = {
  '零': '0', '〇': '0', '一': '1', '二': '2', '两': '2', '三': '3', '四': '4',
  '五': '5', '六': '6', '七': '7', '八': '8', '九': '9',
}

function chineseNumberToDigits(value: string): string | null {
  if (!value || /[^零〇一二两三四五六七八九十]/.test(value)) return null
  if (!value.includes('十')) {
    return Array.from(value).map((ch) => CN_FLOOR_DIGITS[ch] ?? '').join('') || null
  }
  const [tensPart, onesPart] = value.split('十')
  if (value.split('十').length > 2) return null
  const tens = tensPart ? CN_FLOOR_DIGITS[tensPart] : '1'
  const ones = onesPart ? CN_FLOOR_DIGITS[onesPart] : '0'
  if (tens === undefined || ones === undefined) return null
  return `${tens}${ones}`
}

/** 将 1F／1楼／一楼／1层 等统一为同一楼层号，便于比较。 */
function normalizeFloor(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const compact = value.trim().toLowerCase().replace(/\s+/g, '')
  if (!compact) return null
  const match = /^(地下|b)?([0-9零〇一二两三四五六七八九十]+)(?:f|楼|层)?$/i.exec(compact)
  if (!match) return null
  const rawNumber = match[2]
  const digits = /^\d+$/.test(rawNumber) ? rawNumber : chineseNumberToDigits(rawNumber)
  if (!digits) return null
  const prefix = match[1] ? 'B' : ''
  return `${prefix}${String(Number(digits))}`
}

function floorMatches(actual: unknown, requested: string): boolean {
  const actualFloor = normalizeFloor(actual)
  const requestedFloor = normalizeFloor(requested)
  return Boolean(actualFloor && requestedFloor) && actualFloor === requestedFloor
}

function parseFloorInput(raw: string): { value: string; valid: boolean } | null {
  const command = raw.trim().replace(/[。.!！?？~～]+$/g, '')
  const matched = /^(?:选|选择|要|去)?\s*((?:地下|b)?[0-9零〇一二两三四五六七八九十]+\s*(?:f|楼|层))\s*(?:的)?$/i.exec(command)
  if (!matched) return null
  const value = matched[1].trim()
  const cleaned = cleanRoomRef(value)
  return cleaned ? { value: cleaned, valid: true } : { value, valid: false }
}

function placeMatches(actual: unknown, requested: string): boolean {
  if (typeof actual !== 'string') return false
  const actualNorm = normalizePlace(actual)
  const requestedNorm = normalizePlace(requested)
  return Boolean(actualNorm && requestedNorm) && (actualNorm.includes(requestedNorm) || requestedNorm.includes(actualNorm))
}

function roomMatchesLocation(
  room: Room | null | undefined, campus: string | undefined, building: string | undefined, floor?: string,
): boolean {
  if (!room) return false
  if (campus && !placeMatches(room.campusName, campus)) return false
  if (building && !placeMatches(room.buildingName, building) && !placeMatches(room.name, building)) return false
  if (floor && !floorMatches(room.floorLabel, floor)) return false
  return true
}

function locationConditionText(fields: AssistantFields): string {
  return [fields.campus, fields.building, fields.floor].filter(Boolean).join(' · ')
}

function hasLocationCondition(fields: AssistantFields): boolean {
  return Boolean(fields.campus || fields.building || fields.floor)
}

function powerConditionText(fields: AssistantFields): string {
  if (fields.hasPower === true) return '有插座'
  if (fields.hasPower === false) return '无插座'
  return ''
}

function conditionNames(fields: AssistantFields): string[] {
  const names: string[] = []
  if (hasLocationCondition(fields)) names.push('位置')
  if (typeof fields.hasPower === 'boolean') names.push('插座')
  return names
}

function seatScopeText(fields: AssistantFields): string {
  const parts: string[] = []
  if (hasLocationCondition(fields)) parts.push(`位于${locationConditionText(fields)}的`)
  if (typeof fields.hasPower === 'boolean') parts.push(`符合“${powerConditionText(fields)}”条件的`)
  return parts.join('')
}

function roomDetailWithLocation(room: { campusName?: string | null; buildingName?: string | null } | null | undefined, detail: string): string {
  const location = roomLocationLabel(room)
  return location ? `${location} · ${detail}` : detail
}

function sanitizeFields(allowed: readonly string[] | undefined, raw: unknown, allowRoomRef = false): AssistantFields | undefined {
  if (!allowed || !allowed.length || !raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const source = raw as Record<string, unknown>
  const fields: AssistantFields = {}
  if (allowed.includes('date')) {
    const value = validDate(source.date)
    if (value) fields.date = value
  }
  if (allowed.includes('startHour') && allowed.includes('endHour')) {
    const start = cleanHour(source.startHour)
    const end = cleanHour(source.endHour)
    if (start !== undefined && end !== undefined && start < end) {
      fields.startHour = start
      fields.endHour = end
    }
  }
  if (allowed.includes('roomId')) {
    const value = allowRoomRef ? cleanRoomRef(source.roomId) : cleanId(source.roomId)
    if (value) fields.roomId = value
  }
  if (allowed.includes('seatId')) { const value = cleanId(source.seatId); if (value) fields.seatId = value }
  if (allowed.includes('campus')) { const value = cleanRoomRef(source.campus); if (value) fields.campus = value }
  if (allowed.includes('building')) { const value = cleanRoomRef(source.building); if (value) fields.building = value }
  if (allowed.includes('floor')) { const value = cleanRoomRef(source.floor); if (value) fields.floor = value }
  if (allowed.includes('hasPower') && typeof source.hasPower === 'boolean') fields.hasPower = source.hasPower
  if (allowed.includes('id')) { const value = cleanId(source.id); if (value) fields.id = value }
  if (allowed.includes('assigneeAccountId')) { const value = cleanAccount(source.assigneeAccountId); if (value) fields.assigneeAccountId = value }
  if (allowed.includes('title')) { const value = cleanText(source.title, 120); if (value) fields.title = value }
  if (allowed.includes('description')) { const value = cleanText(source.description, 2000); if (value) fields.description = value }
  if (allowed.includes('purpose')) { const value = cleanText(source.purpose, 2000); if (value) fields.purpose = value }
  if (allowed.includes('comment')) { const value = cleanText(source.comment, 500); if (value) fields.comment = value }
  if (allowed.includes('rating')) { const value = cleanRating(source.rating); if (value !== undefined) fields.rating = value }
  return Object.keys(fields).length ? fields : undefined
}

function normalizeClear(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const values = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const name = item.trim()
    if (name === 'hours' || name === 'time') {
      values.add('startHour')
      values.add('endHour')
    } else if (CLEARABLE.has(name)) {
      values.add(name)
    }
  }
  return values.size ? Array.from(values) : undefined
}

function normalizeInterpretation(raw: unknown): AssistantInterpretation {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { intent: 'clarify', clarification: '我暂时没有理解这个请求，请换一种说法。' }
  }
  const source = raw as Record<string, unknown>
  const intent = typeof source.intent === 'string' ? source.intent.trim().toLowerCase() : ''
  const clarification = cleanText(source.clarification, 400)
  if (!INTENTS.has(intent)) {
    return { intent: 'clarify', clarification: clarification || '我暂时没有理解这个请求，请换一种说法。' }
  }
  const result: AssistantInterpretation = { intent }
  if (clarification) result.clarification = clarification
  if (intent === 'classroom_action' || intent === 'repair_action') {
    const allowed = intent === 'classroom_action' ? CLASSROOM_ACTIONS : REPAIR_ACTIONS
    const action = typeof source.action === 'string' ? source.action.trim().toLowerCase() : ''
    if (!allowed.has(action)) {
      return { intent: 'clarify', clarification: clarification || '请明确要执行的工单或申请操作。' }
    }
    result.action = action
  }
  if (intent === 'query_applications') {
    const scope = typeof source.scope === 'string' ? source.scope.trim().toLowerCase() : ''
    result.scope = APPLICATION_SCOPES.has(scope) ? scope : 'mine'
  } else if (intent === 'query_repairs') {
    const scope = typeof source.scope === 'string' ? source.scope.trim().toLowerCase() : ''
    result.scope = REPAIR_SCOPES.has(scope) ? scope : 'mine'
  }
  const allowRoomRef = intent === 'search_seats' || intent === 'reserve_seat' || intent === 'apply_classroom'
  const fields = sanitizeFields(FIELDS_BY_INTENT[intent], source.fields, allowRoomRef)
  if (fields) result.fields = fields
  const clear = normalizeClear(source.clear)
  if (clear) result.clear = clear
  return result
}

function rawEditHints(raw: string): { date: boolean; time: boolean } {
  const command = raw.split(/(?:用途|描述|标题|内容|评语|意见|原因|备注)\s*[:：]/)[0] ?? raw
  const forDate = command.replace(/\bM[23]-[A-Za-z0-9_-]+/gi, ' ')
  const forTime = forDate
    .replace(/\d{4}\s*[-/.年]\s*\d{1,2}\s*[-/.月]\s*\d{1,2}\s*[日号]?/g, ' ')
    .replace(/\d{1,2}\s*月\s*\d{1,2}\s*[日号]?/g, ' ')
  return { date: DATE_HINT.test(forDate), time: TIME_HINT.test(forTime) }
}

function deleteField(fields: AssistantFields, name: string) {
  delete (fields as unknown as Record<string, unknown>)[name]
}

function applyFieldEdits(fields: AssistantFields, raw: string, clear?: readonly string[] | null): { changed: boolean } {
  const hints = rawEditHints(raw)
  let changed = false
  if (hints.date && fields.date !== undefined) {
    delete fields.date
    changed = true
  }
  if (hints.time && (fields.startHour !== undefined || fields.endHour !== undefined)) {
    delete fields.startHour
    delete fields.endHour
    changed = true
  }
  for (const name of clear || []) {
    if (name === 'roomId') {
      if (fields.roomId !== undefined) changed = true
      delete fields.roomId
      delete fields.seatId
    } else if (name === 'hasPower') {
      if (fields.hasPower !== undefined) changed = true
      delete fields.hasPower
      if (fields.seatId !== undefined) {
        delete fields.seatId
        changed = true
      }
    } else if (name === 'floor') {
      if (fields.floor !== undefined) changed = true
      delete fields.floor
      if (fields.seatId !== undefined) {
        delete fields.seatId
        changed = true
      }
    } else if (name === 'date') {
      if (fields.date !== undefined) changed = true
      delete fields.date
    } else if (name === 'startHour' || name === 'endHour') {
      if (fields.startHour !== undefined || fields.endHour !== undefined) changed = true
      delete fields.startHour
      delete fields.endHour
    } else {
      if ((fields as unknown as Record<string, unknown>)[name] !== undefined) changed = true
      deleteField(fields, name)
    }
  }
  return { changed }
}

export function buildDraftContext(draft: AssistantDraft | null): string {
  if (!draft) return ''
  const base: Record<string, unknown> = { kind: draft.kind, phase: draft.phase }
  if (draft.action) base.action = draft.action
  if (draft.rebook) base.rebook = true
  const structural = ['date', 'startHour', 'endHour', 'roomId', 'seatId', 'campus', 'building', 'floor', 'hasPower', 'id', 'assigneeAccountId', 'rating']
  const free = ['title', 'description', 'purpose', 'comment']
  const allFields: Record<string, unknown> = {}
  for (const key of [...structural, ...free]) {
    const value = (draft.fields as unknown as Record<string, unknown>)[key]
    if (value !== undefined) allFields[key] = value
  }
  let text = JSON.stringify({ ...base, fields: allFields })
  if (text.length > MAX_CONTEXT) {
    const trimmed: Record<string, unknown> = {}
    for (const key of structural) if (allFields[key] !== undefined) trimmed[key] = allFields[key]
    text = JSON.stringify({ ...base, fields: trimmed })
    if (text.length > MAX_CONTEXT) text = JSON.stringify(base)
  }
  return text
}

export function draftKindLabel(draft: AssistantDraft): string {
  if (draft.kind === 'seat' && draft.rebook) return '同席再约'
  return KIND_LABELS[draft.kind]
}

export function draftPreview(draft: AssistantDraft): string[] {
  if (draft.preview && draft.preview.length) return draft.preview.slice()
  const lines: string[] = []
  const actionText = draft.action ? statusLabel(draft.kind === 'classroom-action' ? appActionMap : repairActionMap, draft.action) : ''
  lines.push(`业务：${KIND_LABELS[draft.kind]}${draft.rebook ? '（同席再约）' : ''}`)
  if (actionText) lines.push(`操作：${actionText}`)
  const fields = draft.fields
  if (fields.date) lines.push(`日期：${fields.date}`)
  if (fields.startHour !== undefined && fields.endHour !== undefined) {
    lines.push(`时段：${formatHours(fields.startHour, fields.endHour)}（北京时间）`)
  }
  if (fields.campus || fields.building || fields.floor) lines.push(`位置条件：${locationConditionText(fields)}`)
  if (typeof fields.hasPower === 'boolean') lines.push(`插座条件：${powerConditionText(fields)}`)
  if (fields.roomId) {
    const prefix = draft.kind === 'repair' ? '房间' : '教室'
    lines.push(`${prefix}：${draft.meta && draft.meta.roomName ? `${draft.meta.roomName}（编号 ${fields.roomId}）` : fields.roomId}`)
  }
  if (fields.seatId) {
    lines.push(`座位：${draft.meta && draft.meta.seatCode ? `${draft.meta.seatCode}（编号 ${fields.seatId}）` : fields.seatId}`)
  }
  if (fields.id) lines.push(`编号：${fields.id}`)
  if (fields.title) lines.push(`标题：${fields.title}`)
  if (fields.description) lines.push(`描述：${fields.description}`)
  if (fields.purpose) lines.push(`用途：${fields.purpose}`)
  if (fields.assigneeAccountId) lines.push(`维修员账号：${fields.assigneeAccountId}`)
  if (fields.rating !== undefined) lines.push(`评分：${fields.rating} 分`)
  if (fields.comment) lines.push(`备注：${fields.comment}`)
  return lines
}

function missingTimePrompt(fields: AssistantFields): string {
  const missing: string[] = []
  if (!fields.date) missing.push('日期（今天/明天或具体日期）')
  if (fields.startHour === undefined || fields.endHour === undefined) missing.push('起止整点时段（例如 9:00 到 11:00）')
  return missing.join('、')
}

function findByRef(rooms: Room[], ref: string): { room?: Room; ambiguous?: boolean; matches?: Room[] } {
  const byId = rooms.find((room) => room && room.id === ref)
  if (byId) return { room: byId }
  const exact = rooms.filter((room) => room && typeof room.name === 'string' && room.name === ref)
  if (exact.length === 1) return { room: exact[0] }
  if (exact.length > 1) return { ambiguous: true, matches: exact }
  const lower = ref.toLowerCase()
  const insensitive = rooms.filter((room) => room && typeof room.name === 'string' && room.name.toLowerCase() === lower)
  if (insensitive.length === 1) return { room: insensitive[0] }
  if (insensitive.length > 1) return { ambiguous: true, matches: insensitive }
  return {}
}

function seatChoice(seat: SeatAvailability): AssistantChoice {
  return {
    value: seat.id,
    label: seat.seatCode || `座位 ${seat.id}`,
    detail: `编号 ${seat.id} · ${seat.hasPower ? '有插座' : '无插座'}`,
    field: 'seatId',
  }
}

function seatItem(seat: SeatAvailability): AssistantDisplayItem {
  return { id: seat.id, title: seat.seatCode || `座位 ${seat.id}`, detail: `座位编号 ${seat.id} · ${seat.hasPower ? '有插座' : '无插座'}` }
}

function freeSeatsOf(map: SeatMap | null | undefined): SeatAvailability[] {
  if (!map || !Array.isArray(map.seats)) return []
  return map.seats.filter((seat) => seat && seat.availability === 'FREE')
}

function findFreeSeat(free: SeatAvailability[], ref: string): SeatAvailability | undefined {
  const byId = free.find((seat) => seat.id === ref)
  if (byId) return byId
  const lower = ref.toLowerCase()
  const byCode = free.filter((seat) => typeof seat.seatCode === 'string' && seat.seatCode.toLowerCase() === lower)
  return byCode.length === 1 ? byCode[0] : undefined
}

function successId(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null
  const id = (value as Record<string, unknown>).id
  return typeof id === 'string' && id.trim() ? id.trim() : null
}

interface ErrorInfo {
  message: string
  status: number | null
  code: number | null
  resultUncertain: boolean
  data: unknown
}

function describeError(error: unknown): ErrorInfo {
  const source = error && typeof error === 'object' ? error as Record<string, unknown> : {}
  const data = source.data
  const dataUncertain = Boolean(data && typeof data === 'object' && (data as Record<string, unknown>).resultUncertain === true)
  const rawMessage = typeof source.message === 'string' ? source.message.trim() : ''
  const message = rawMessage ? rawMessage.slice(0, 500) : '请求未完成'
  const status = typeof source.status === 'number' ? source.status : null
  const code = typeof source.code === 'number' ? source.code : null
  const resultUncertain = source.resultUncertain === true || dataUncertain
  return { message, status, code, resultUncertain, data }
}

function sanitizeErrorData(data: unknown): { record: Record<string, unknown> | null; items: AssistantDisplayItem[] } {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { record: null, items: [] }
  const source = data as Record<string, unknown>
  const record: Record<string, unknown> = {}
  const items: AssistantDisplayItem[] = []
  if (Array.isArray(source.fieldErrors)) {
    const fields = source.fieldErrors.slice(0, 5).flatMap((entry) => {
      if (!entry || typeof entry !== 'object') return []
      const item = entry as Record<string, unknown>
      return [{ field: typeof item.field === 'string' ? item.field.slice(0, 64) : '', message: typeof item.message === 'string' ? item.message.slice(0, 200) : '' }]
    })
    if (fields.length) {
      record.fieldErrors = fields
      for (const field of fields) items.push({ title: field.field || '字段校验', detail: field.message || '参数不正确' })
    }
  }
  for (const key of ['resultUncertain', 'codeConsumed', 'retryAfterSeconds', 'resultCode']) {
    const value = source[key]
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      record[key] = typeof value === 'string' ? value.slice(0, 200) : value
      if (key !== 'resultUncertain') items.push({ title: key, detail: String(value).slice(0, 200) })
    }
  }
  for (const [key, value] of Object.entries(source)) {
    if (key in record || key === 'fieldErrors' || items.length >= 8) continue
    if (/token|password|secret|authorization|credential/i.test(key)) continue
    if (typeof value === 'string') {
      record[key] = value.slice(0, 200)
      items.push({ title: key.slice(0, 64), detail: value.slice(0, 200) })
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      record[key] = value
      items.push({ title: key.slice(0, 64), detail: String(value) })
    }
  }
  return { record: Object.keys(record).length ? record : null, items: items.slice(0, 8) }
}

function buildSuccessReceipt(draft: AssistantDraft, value: unknown, id: string, nowMs: number): AssistantReceipt {
  const data: Record<string, unknown> = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const syncPending = data.syncStatus === 'PENDING'
  let title = '操作已提交'
  let message = ''
  const items: AssistantDisplayItem[] = []
  if (draft.kind === 'seat') {
    const looksLikeReservation = typeof data.roomName === 'string' && typeof data.seatCode === 'string'
      && typeof data.startAt === 'string' && typeof data.endAt === 'string' && typeof data.status === 'string'
    if (looksLikeReservation) {
      const status = data.status as string
      const roomName = data.roomName as string
      const seatCode = data.seatCode as string
      const startAt = data.startAt as string
      const endAt = data.endAt as string
      const notice = reservationCreationNotice({
        status: status as Reservation['status'],
        roomName,
        seatCode,
        startAt,
        endAt,
        cancelReason: (typeof data.cancelReason === 'string' ? data.cancelReason : null) as Reservation['cancelReason'],
      })
      title = draft.rebook ? `同席再约：${notice.title}` : notice.title
      message = `${title}\n${notice.message}\n业务编号：${id}。`
      const statusText = reservationStatus(status)
      items.push({ id, title: `${roomName} · ${seatCode}`, detail: `${statusText} · 编号 ${id}`, badge: statusText })
    } else {
      title = draft.rebook ? '同席再约已提交' : '个人座位预约已提交'
      message = `${title}，业务编号：${id}。`
    }
  } else if (draft.kind === 'reservation-cancel') {
    const status = typeof data.status === 'string' && data.status ? data.status : 'CANCELLED'
    const cancelled = status === 'CANCELLED'
    const statusText = reservationStatus(status)
    const roomName = typeof data.roomName === 'string' && data.roomName ? data.roomName : (draft.meta?.roomName || '')
    const seatCode = typeof data.seatCode === 'string' && data.seatCode ? data.seatCode : (draft.meta?.seatCode || '')
    const startAt = typeof data.startAt === 'string' ? data.startAt : ''
    const endAt = typeof data.endAt === 'string' ? data.endAt : ''
    const when = startAt && endAt ? `${beijingTime(startAt)} → ${beijingTime(endAt)}` : ''
    const target = [roomName, seatCode].filter(Boolean).join(' · ')
    title = cancelled ? '预约取消成功' : '预约取消结果已确认'
    message = `预约 ${id}${target ? `（${target}）` : ''}${when ? `，时段 ${when}` : ''}，当前状态：${statusText}。`
    if (cancelled) message += '\n预约已取消，座位已释放。'
    if (data.signedAt) message += '\n原预约已签到，本次取消仍会释放座位。'
    message += `\n业务编号：${id}。`
    items.push({ id, title: target || `预约 ${id}`, detail: `${statusText}${when ? ` · ${when}` : ''} · 编号 ${id}`, badge: statusText })
  } else if (draft.kind === 'classroom') {
    const statusText = statusLabel(appStatusMap, data.status)
    const room = typeof data.roomName === 'string' && data.roomName
      ? data.roomName
      : (typeof data.roomId === 'string' && data.roomId ? data.roomId : draft.fields.roomId || '')
    title = '整间教室申请已提交'
    message = `整间教室申请 ${id} 已提交${room ? `：${room}` : ''}，当前状态：${statusText}。`
    if (typeof data.lastSyncError === 'string' && data.lastSyncError) message += `\n同步说明：${data.lastSyncError}`
    items.push({ id, title: room || `整间教室申请 ${id}`, detail: `当前状态：${statusText} · 编号 ${id}`, badge: statusText })
  } else if (draft.kind === 'repair') {
    const statusText = statusLabel(repairStatusMap, data.status)
    const repairTitle = typeof data.title === 'string' && data.title ? data.title : '故障报修'
    title = '故障报修已提交'
    message = `报修工单 ${id} 已提交：${repairTitle}，当前状态：${statusText}。`
    items.push({ id, title: repairTitle, detail: `当前状态：${statusText} · 编号 ${id}`, badge: statusText })
  } else if (draft.kind === 'classroom-action') {
    const actionText = statusLabel(appActionMap, draft.action)
    const statusText = statusLabel(appStatusMap, data.status)
    title = '整教室申请处理已提交'
    message = `已对整教室申请 ${id} 执行“${actionText}”，当前状态：${statusText}。`
    if (typeof data.lastSyncError === 'string' && data.lastSyncError) message = `已对整教室申请 ${id} 执行“${actionText}”，当前状态：${statusText}；同步说明：${data.lastSyncError}。`
    items.push({ id, title: `整教室申请 ${id}`, detail: `操作：${actionText} · 状态：${statusText}`, badge: statusText })
  } else {
    const actionText = statusLabel(repairActionMap, draft.action)
    const statusText = statusLabel(repairStatusMap, data.status)
    title = '维修工单处理已提交'
    message = `已对维修工单 ${id} 执行“${actionText}”，当前状态：${statusText}。`
    if (typeof data.lastSyncError === 'string' && data.lastSyncError) message = `已对维修工单 ${id} 执行“${actionText}”，当前状态：${statusText}；同步说明：${data.lastSyncError}。`
    items.push({ id, title: `维修工单 ${id}`, detail: `操作：${actionText} · 状态：${statusText}`, badge: statusText })
  }
  if (syncPending) message += '\n服务已受理，跨模块结果仍待核对；请按原编号查询。'
  return {
    kind: draft.kind, action: draft.action, outcome: 'success', id, title, message, syncPending,
    items: items.length ? items : undefined, errorData: null, at: new Date(nowMs).toISOString(),
  }
}

function draftFieldKeys(kind: AssistantDraftKind, action: string | undefined, rebook: boolean): readonly string[] {
  if (kind === 'seat') return rebook ? ['date', 'startHour', 'endHour', 'id'] : ['date', 'startHour', 'endHour', 'roomId', 'seatId', 'campus', 'building', 'floor', 'hasPower']
  if (kind === 'reservation-cancel') return ['id']
  if (kind === 'classroom') return ['date', 'startHour', 'endHour', 'roomId', 'purpose', 'campus', 'building', 'floor']
  if (kind === 'repair') return ['roomId', 'title', 'description']
  if (kind === 'classroom-action') return ['id', 'comment']
  return ['id', 'assigneeAccountId', 'rating', 'comment']
}

function validInstant(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value || value.length > 64) return undefined
  return Number.isNaN(Date.parse(value)) ? undefined : value
}

function sanitizeStoredArgs(kind: AssistantDraftKind, action: string | undefined, raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const source = raw as Record<string, unknown>
  if (kind === 'seat') {
    const seatId = cleanId(source.seatId)
    const usageDate = validDate(source.usageDate)
    const startAt = validInstant(source.startAt)
    const endAt = validInstant(source.endAt)
    return seatId && usageDate && startAt && endAt ? { seatId, usageDate, startAt, endAt } : null
  }
  if (kind === 'reservation-cancel') {
    const id = cleanId(source.id)
    return id ? { id } : null
  }
  if (kind === 'classroom') {
    const roomId = cleanId(source.roomId)
    const startAt = validInstant(source.startAt)
    const endAt = validInstant(source.endAt)
    if (!roomId || !startAt || !endAt) return null
    const purpose = typeof source.purpose === 'string' && Array.from(source.purpose).length <= 2000 ? source.purpose : ''
    return { roomId, startAt, endAt, purpose }
  }
  if (kind === 'repair') {
    const roomId = cleanId(source.roomId)
    const title = cleanText(source.title, 120)
    const description = cleanText(source.description, 2000)
    return roomId && title && description ? { roomId, title, description } : null
  }
  const id = cleanId(source.id)
  const storedAction = typeof source.action === 'string' ? source.action : ''
  if (kind === 'classroom-action') {
    if (!id || !CLASSROOM_ACTIONS.has(storedAction) || storedAction !== action) return null
    const comment = typeof source.comment === 'string' && Array.from(source.comment).length <= 500 ? source.comment : ''
    return storedAction === 'sync' ? { id, action: storedAction } : { id, action: storedAction, comment }
  }
  if (!id || !REPAIR_ACTIONS.has(storedAction) || storedAction !== action) return null
  if (storedAction === 'assignment') {
    const assigneeAccountId = cleanAccount(source.assigneeAccountId)
    return assigneeAccountId ? { id, action: storedAction, assigneeAccountId } : null
  }
  if (storedAction === 'evaluation') {
    const rating = cleanRating(source.rating)
    const comment = typeof source.comment === 'string' && Array.from(source.comment).length <= 500 ? source.comment : ''
    return rating !== undefined ? { id, action: storedAction, rating, comment } : null
  }
  return { id, action: storedAction }
}

function sanitizeStoredSeatMap(raw: unknown, fields: AssistantFields): AssistantSeatMap | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const roomId = fields.roomId
  const usageDate = fields.date
  const startHour = fields.startHour
  const endHour = fields.endHour
  if (!roomId || !usageDate || startHour === undefined || endHour === undefined) return undefined
  const source = raw as Record<string, unknown>
  if (cleanId(source.roomId) !== roomId) return undefined
  if (validDate(source.usageDate) !== usageDate) return undefined
  if (cleanHour(source.startHour) !== startHour || cleanHour(source.endHour) !== endHour) return undefined
  const expectedPower = typeof fields.hasPower === 'boolean' ? fields.hasPower : undefined
  if (source.hasPower !== undefined && typeof source.hasPower !== 'boolean') return undefined
  const snapshotPower = typeof source.hasPower === 'boolean' ? source.hasPower : undefined
  if (expectedPower !== snapshotPower) return undefined
  const roomName = cleanText(source.roomName, 200)
  if (!roomName) return undefined
  const location = cleanText(source.location, 200)
  if (!Array.isArray(source.seats)) return undefined
  const seats: AssistantSeatMap['seats'] = []
  for (const entry of source.seats.slice(0, MAX_SEAT_MAP_SEATS)) {
    if (!entry || typeof entry !== 'object') continue
    const item = entry as Record<string, unknown>
    const id = cleanId(item.id)
    const seatCode = cleanText(item.seatCode, 64)
    const rowNo = item.rowNo
    const columnNo = item.columnNo
    if (!id || !seatCode) continue
    if (typeof rowNo !== 'number' || !Number.isInteger(rowNo) || rowNo < 1 || rowNo > MAX_SEAT_COORDINATE) continue
    if (typeof columnNo !== 'number' || !Number.isInteger(columnNo) || columnNo < 1 || columnNo > MAX_SEAT_COORDINATE) continue
    if (typeof item.hasPower !== 'boolean') continue
    if (typeof item.availability !== 'string' || !SEAT_AVAILABILITIES.has(item.availability)) continue
    seats.push({
      id, seatCode, rowNo, columnNo, hasPower: item.hasPower,
      availability: item.availability as AssistantSeatMap['seats'][number]['availability'],
    })
  }
  const map: AssistantSeatMap = { roomId, roomName, usageDate, startHour, endHour, seats }
  if (location) map.location = location
  if (snapshotPower !== undefined) map.hasPower = snapshotPower
  return map
}

function sanitizeStoredDraft(raw: unknown): AssistantDraft | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const source = raw as Record<string, unknown>
  const kind = typeof source.kind === 'string' && DRAFT_KINDS.has(source.kind) ? source.kind as AssistantDraftKind : null
  if (!kind) return null
  let action: string | undefined
  if (kind === 'classroom-action' || kind === 'repair-action') {
    const allowed = kind === 'classroom-action' ? CLASSROOM_ACTIONS : REPAIR_ACTIONS
    if (typeof source.action !== 'string' || !allowed.has(source.action)) return null
    action = source.action
  }
  const rebook = kind === 'seat' && source.rebook === true
  const fields = sanitizeFields(draftFieldKeys(kind, action, rebook), source.fields, kind === 'seat' || kind === 'classroom') || {}
  let phase: AssistantDraft['phase'] = source.phase === 'READY' || source.phase === 'UNKNOWN' || source.phase === 'COLLECTING'
    ? source.phase : 'COLLECTING'
  const draft: AssistantDraft = { kind, phase, fields }
  if (action) draft.action = action
  if (rebook) draft.rebook = true
  if (source.meta && typeof source.meta === 'object' && !Array.isArray(source.meta)) {
    const metaSource = source.meta as Record<string, unknown>
    const meta: NonNullable<AssistantDraft['meta']> = {}
    for (const key of ['roomId', 'roomName', 'seatId', 'seatCode'] as const) {
      const value = metaSource[key]
      if (typeof value === 'string' && value && value.length <= 200) meta[key] = value
    }
    if (Object.keys(meta).length) draft.meta = meta
  }
  if (Array.isArray(source.preview)) {
    const preview = source.preview.filter((line): line is string => typeof line === 'string' && line.length <= 500).slice(0, 40)
    if (preview.length) draft.preview = preview
  }
  if (Array.isArray(source.choices)) {
    const choices: AssistantChoice[] = []
    for (const entry of source.choices.slice(0, 100)) {
      if (!entry || typeof entry !== 'object') continue
      const item = entry as Record<string, unknown>
      const value = cleanId(item.value)
      const label = typeof item.label === 'string' ? item.label.trim().slice(0, 200) : ''
      if (!value || !label) continue
      const explicitField = typeof item.field === 'string' && CHOICE_FIELDS.has(item.field as AssistantChoiceField)
        ? item.field as AssistantChoiceField : undefined
      const field = explicitField ?? (kind === 'reservation-cancel' ? 'id' : kind === 'classroom' ? 'roomId'
        : kind === 'seat' ? (fields.roomId === undefined ? 'roomId' : 'seatId') : undefined)
      const choice: AssistantChoice = { value, label }
      if (field) choice.field = field
      if (typeof item.detail === 'string') choice.detail = item.detail.slice(0, 200)
      if (typeof item.floorLabel === 'string') {
        const floorLabel = cleanRoomRef(item.floorLabel)
        if (floorLabel) choice.floorLabel = floorLabel
      }
      choices.push(choice)
    }
    if (choices.length) draft.choices = choices
  }
  if (kind === 'seat' && !rebook) {
    const seatMap = sanitizeStoredSeatMap(source.seatMap, fields)
    if (seatMap) draft.seatMap = seatMap
  }
  if (phase === 'READY' || phase === 'UNKNOWN') {
    const key = typeof source.key === 'string' && source.key.length > 0 && source.key.length <= 128 ? source.key : undefined
    const args = sanitizeStoredArgs(kind, action, source.args)
    if (!key || !args) {
      if (phase === 'UNKNOWN') return null
      phase = 'COLLECTING'
      draft.phase = 'COLLECTING'
    } else {
      draft.phase = phase
      draft.key = key
      draft.args = args
    }
  }
  return draft
}

export function visibleChoices(draft: AssistantDraft | null): AssistantChoice[] {
  if (!draft || !Array.isArray(draft.choices)) return []
  return draft.choices.slice(0, VISIBLE_CHOICE_LIMIT)
}

function choiceTarget(choice: AssistantChoice, draft: AssistantDraft): AssistantChoiceField | undefined {
  if (choice.field && CHOICE_FIELDS.has(choice.field)) return choice.field
  if (draft.kind === 'reservation-cancel') return 'id'
  if (draft.kind === 'classroom') return 'roomId'
  if (draft.kind === 'seat') return draft.fields.roomId === undefined ? 'roomId' : 'seatId'
  return undefined
}

function buildSeatMapView(
  room: Room, map: SeatMap | null | undefined, date: string, startHour: number, endHour: number, hasPower?: boolean,
): AssistantSeatMap {
  const sourceSeats = map && Array.isArray(map.seats) ? map.seats.slice(0, MAX_SEAT_MAP_SEATS) : []
  const seats: AssistantSeatMap['seats'] = []
  for (const entry of sourceSeats) {
    if (!entry) continue
    const id = cleanId(entry.id)
    const seatCode = cleanText(entry.seatCode, 64)
    const rowNo = entry.rowNo
    const columnNo = entry.columnNo
    if (!id || !seatCode) continue
    if (typeof rowNo !== 'number' || !Number.isInteger(rowNo) || rowNo < 1 || rowNo > MAX_SEAT_COORDINATE) continue
    if (typeof columnNo !== 'number' || !Number.isInteger(columnNo) || columnNo < 1 || columnNo > MAX_SEAT_COORDINATE) continue
    const availability = typeof entry.availability === 'string' && SEAT_AVAILABILITIES.has(entry.availability)
      ? entry.availability as AssistantSeatMap['seats'][number]['availability'] : 'UNAVAILABLE'
    seats.push({ id, seatCode, rowNo, columnNo, hasPower: entry.hasPower === true, availability })
  }
  const displayRoom = map && map.room ? map.room : room
  const result: AssistantSeatMap = {
    roomId: room.id,
    roomName: roomLabel(displayRoom),
    usageDate: date,
    startHour,
    endHour,
    seats,
  }
  const location = roomLocationLabel(displayRoom)
  if (location) result.location = location
  if (typeof hasPower === 'boolean') result.hasPower = hasPower
  return result
}

function parseOrdinal(raw: string): number | null {
  const command = raw.trim().replace(/[。.!！?？~～]+$/g, '')
  const patterns = [
    /^(?:选|选择|要)?\s*第\s*([0-9零〇一二两三四五六七八九十]+)\s*(?:个|项|号)?$/,
    /^(?:选|选择|要)\s*([0-9零〇一二两三四五六七八九十]+)\s*(?:个|项|号)?$/,
    /^([0-9零〇一二两三四五六七八九十]+)\s*(?:个|项|号)$/,
  ]
  for (const pattern of patterns) {
    const matched = pattern.exec(command)
    if (!matched) continue
    const token = matched[1]
    const digits = /^\d+$/.test(token) ? token : chineseNumberToDigits(token)
    if (!digits) return null
    const value = Number(digits)
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }
  return null
}

const SEAT_PICK_PREFIX = /^(?:选择座位|选座位|预约座位|选择|选座|选)\s*(.+)$/i
const SEAT_ID_COMMAND = /^选座位编号\s+(.+)$/

interface SeatReferenceMatch {
  seat?: AssistantSeatMap['seats'][number]
  ambiguous?: boolean
}

function matchSeatToken(seats: AssistantSeatMap['seats'], token: string): SeatReferenceMatch {
  if (!token) return {}
  const exactCode = seats.filter((seat) => seat.seatCode === token)
  if (exactCode.length === 1) return { seat: exactCode[0] }
  if (exactCode.length > 1) return { ambiguous: true }
  const exactId = seats.filter((seat) => seat.id === token)
  if (exactId.length === 1) return { seat: exactId[0] }
  if (exactId.length > 1) return { ambiguous: true }
  const lower = token.toLowerCase()
  const insensitiveCode = seats.filter((seat) => seat.seatCode.toLowerCase() === lower)
  if (insensitiveCode.length === 1) return { seat: insensitiveCode[0] }
  if (insensitiveCode.length > 1) return { ambiguous: true }
  const insensitiveId = seats.filter((seat) => seat.id.toLowerCase() === lower)
  if (insensitiveId.length === 1) return { seat: insensitiveId[0] }
  if (insensitiveId.length > 1) return { ambiguous: true }
  return {}
}

function resolveSeatFromView(seatMap: AssistantSeatMap, raw: string): SeatReferenceMatch {
  const command = raw.trim()
  const prefixed = SEAT_PICK_PREFIX.exec(command)
  const token = (prefixed ? prefixed[1] : command).trim()
  if (!token) return {}
  // 先按原文精确匹配，避免把自定义座位代号中的标点或大小写误处理。
  const exact = matchSeatToken(seatMap.seats, token)
  if (exact.seat || exact.ambiguous) return exact
  const stripped = token.replace(/[。.!！?？~～]+$/g, '').trim()
  if (!stripped || stripped === token) return {}
  return matchSeatToken(seatMap.seats, stripped)
}

function sanitizeStoredReceipt(raw: unknown): AssistantReceipt | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const source = raw as Record<string, unknown>
  if (source.outcome !== 'success' && source.outcome !== 'rejected') return null
  const receipt: AssistantReceipt = {
    outcome: source.outcome,
    title: typeof source.title === 'string' ? source.title.slice(0, 200) : '',
    message: typeof source.message === 'string' ? source.message.slice(0, 4000) : '',
    at: typeof source.at === 'string' ? source.at.slice(0, 64) : new Date(0).toISOString(),
  }
  if (typeof source.kind === 'string' && DRAFT_KINDS.has(source.kind)) receipt.kind = source.kind as AssistantDraftKind
  if (typeof source.action === 'string') receipt.action = source.action.slice(0, 64)
  if (typeof source.id === 'string') receipt.id = source.id.slice(0, 64)
  if (source.syncPending === true) receipt.syncPending = true
  if (Array.isArray(source.items)) {
    const items: AssistantDisplayItem[] = []
    for (const entry of source.items.slice(0, 20)) {
      if (!entry || typeof entry !== 'object') continue
      const item = entry as Record<string, unknown>
      if (typeof item.title !== 'string') continue
      const clean: AssistantDisplayItem = { title: item.title.slice(0, 200) }
      if (typeof item.id === 'string') clean.id = item.id.slice(0, 64)
      if (typeof item.detail === 'string') clean.detail = item.detail.slice(0, 500)
      if (typeof item.badge === 'string') clean.badge = item.badge.slice(0, 64)
      items.push(clean)
    }
    if (items.length) receipt.items = items
  }
  return receipt
}

export class AssistantEngine {
  readonly gateway: AssistantGateway
  private storage: AssistantStorage | null
  private storageKey: string
  private accountType: 'STUDENT' | 'ADMIN'
  private displayName: string
  private now: () => number
  private newKey: () => string
  private pending: AssistantDraft | null = null
  private last: AssistantReceipt | null = null
  private inFlight = false

  constructor(options: AssistantEngineOptions) {
    this.gateway = options.gateway
    this.storage = options.storage ?? null
    this.storageKey = options.storageKey ?? ''
    this.accountType = options.accountType === 'ADMIN' ? 'ADMIN' : 'STUDENT'
    this.displayName = options.displayName ?? ''
    this.now = options.now ?? (() => Date.now())
    this.newKey = options.uuid ?? randomKey
  }

  currentPending(): AssistantDraft | null {
    return cloneJson(this.pending)
  }

  currentResult(): AssistantReceipt | null {
    return cloneJson(this.last)
  }

  restore(): boolean {
    if (!this.storage || !this.storageKey) return false
    let rawText: string | null
    try { rawText = this.storage.getItem(this.storageKey) } catch { return false }
    if (!rawText || rawText.length > 100_000) return false
    let parsed: unknown
    try { parsed = JSON.parse(rawText) } catch { return false }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false
    const state = parsed as Record<string, unknown>
    if (state.v !== STORAGE_VERSION || state.binding !== this.storageKey) return false
    let pending = sanitizeStoredDraft(state.pending)
    if (this.accountType === 'ADMIN' && pending && this.isStudentOnlyDraft(pending)) pending = null
    const last = sanitizeStoredReceipt(state.last)
    if (!pending && !last) return false
    this.pending = pending
    this.last = last
    return true
  }

  reset(): AssistantReply {
    if (this.inFlight) return this.busyReply()
    return this.resetLocal()
  }

  private resetLocal(): AssistantReply {
    if (this.pending?.phase === 'UNKNOWN') {
      return this.respond('上一次写入结果尚未确认，不能清空或放弃原请求。请先输入“重试”或点击“重试原操作”核对结果。', { uncertain: true })
    }
    if (!this.pending && !this.last) return this.respond('当前没有本地草稿或回执，已经是新对话。')
    this.pending = null
    this.last = null
    this.persistQuiet()
    return this.respond('已清空本地草稿与回执，未调用任何业务取消接口。')
  }

  private busyReply(): AssistantReply {
    if (this.pending?.phase === 'UNKNOWN') {
      return this.respond('上一条操作仍在处理中，请稍候；在结果返回前不会修改原参数或重复提交。', { uncertain: true, error: true })
    }
    return this.respond('我仍在处理上一条请求，请稍候再试；当前草稿未被修改。', { error: true })
  }

  async say(rawInput: string): Promise<AssistantReply> {
    if (this.inFlight) return this.busyReply()
    this.inFlight = true
    try {
      return await this.handleSay(rawInput)
    } finally {
      this.inFlight = false
    }
  }

  private async handleSay(rawInput: string): Promise<AssistantReply> {
    const raw = typeof rawInput === 'string' ? rawInput.trim() : ''
    if (!raw) return this.respond('请输入你的需求。', { error: true })
    if (raw.length > MAX_INPUT) return this.respond(`输入过长，请控制在 ${MAX_INPUT} 字以内。`, { error: true })
    if (CREDENTIAL_LIKE.test(raw)) return this.respond('请勿在对话中发送密码、密钥或令牌。', { error: true })
    const command = raw.replace(/[\s。.!！?？~～]+$/g, '')
    const pending = this.pending
    if (pending?.phase === 'UNKNOWN') {
      if (RETRY_COMMANDS.has(command)) return this.submit(pending)
      return this.respond('上一次写入结果尚未确认。请直接输入“重试”或点击“重试原操作”，用原请求和原参数核对结果；核对前不能修改参数、取消或发起新操作。', { uncertain: true })
    }
    if (CONFIRM_COMMANDS.has(command)) return this.handleConfirm()
    if (CANCEL_COMMANDS.has(command)) return this.handleCancel()
    if (RETRY_COMMANDS.has(command)) return this.handleRetryOutsideUnknown()
    if (RESET_COMMANDS.has(command)) return this.resetLocal()
    if (HELP_COMMANDS.has(command.toLowerCase())) return this.respond(helpText(this.accountType))
    if (IDENTITY_COMMANDS.has(command)) return this.respond(this.identityText())

    const deterministicSelection = this.tryDeterministicSelection(raw)
    if (deterministicSelection) return deterministicSelection

    let interpretation: AssistantInterpretation
    try {
      interpretation = normalizeInterpretation(await this.gateway.interpret(raw, buildDraftContext(this.pending)))
    } catch (error) {
      return this.failure(error)
    }
    if (this.accountType === 'ADMIN' && STUDENT_ONLY_INTENTS.has(interpretation.intent)) {
      return this.respond(ADMIN_STUDENT_ONLY_MESSAGE, { error: true })
    }
    switch (interpretation.intent) {
      case 'help': return this.respond(helpText(this.accountType))
      case 'identity': return this.respond(this.identityText())
      case 'confirm': return this.handleConfirm()
      case 'cancel': return this.handleCancel()
      case 'retry': return this.handleRetryOutsideUnknown()
      case 'unsupported':
        return this.respond(interpretation.clarification || '当前助手暂不支持该操作。可办理座位预约与取消、整教室申请、报修查询与处理等已开放业务；撤回整教室申请、取消报修等请到对应业务页面处理。')
      case 'clarify': return this.handleClarify(raw, interpretation)
      case 'search_seats': return this.handleSeat(raw, interpretation, 'search')
      case 'reserve_seat': return this.handleSeat(raw, interpretation, 'reserve')
      case 'rebook_seat': return this.handleRebook(raw, interpretation)
      case 'cancel_reservation': return this.handleReservationCancel(raw, interpretation)
      case 'apply_classroom': return this.handleClassroom(raw, interpretation)
      case 'create_repair': return this.handleRepair(raw, interpretation)
      case 'classroom_action': return this.handleClassroomAction(raw, interpretation)
      case 'repair_action': return this.handleRepairAction(raw, interpretation)
      case 'query_history': return this.handleReservationList('history')
      case 'query_reservations': return this.handleReservationList('upcoming')
      case 'query_reservation': return this.handleReservationDetail(interpretation)
      case 'query_applications': return this.handleApplicationList(interpretation)
      case 'query_application': return this.handleApplicationDetail(interpretation)
      case 'query_eligible_classrooms': return this.handleEligibleClassrooms(interpretation)
      case 'query_repairs': return this.handleRepairList(interpretation)
      case 'query_repair': return this.handleRepairDetail(interpretation)
      case 'query_assignees': return this.handleAssignees(interpretation)
      default:
        return this.respond('我暂时没有理解这个请求，请换一种说法，或输入“帮助”查看已开放的操作。')
    }
  }

  private identityText(): string {
    const role = this.accountType === 'ADMIN' ? '管理员' : '学生'
    const name = this.displayName ? `（${this.displayName}）` : ''
    return `当前登录身份：${role}${name}。所有查询和写入仍由原业务服务按当前账号权限与资格裁决，助手不会绕过登录、权限或状态校验。`
  }

  private respond(text: string, extra: { items?: AssistantDisplayItem[]; uncertain?: boolean; error?: boolean; result?: AssistantReceipt | null } = {}): AssistantReply {
    const reply: AssistantReply = { text, pending: cloneJson(this.pending) }
    if (extra.items && extra.items.length) reply.items = extra.items
    if (extra.uncertain) reply.uncertain = true
    if (extra.error) reply.error = true
    if (extra.result !== undefined) reply.result = extra.result
    return reply
  }

  private saveState() {
    if (!this.storage || !this.storageKey) throw new Error('assistant state storage unavailable')
    this.storage.setItem(this.storageKey, JSON.stringify({
      v: STORAGE_VERSION, binding: this.storageKey, pending: this.pending, last: this.last,
    }))
  }

  private persistQuiet(): boolean {
    try {
      this.saveState()
      return true
    } catch {
      return false
    }
  }

  private isStudentOnlyDraft(draft: AssistantDraft | null): boolean {
    return draft?.kind === 'seat' || draft?.kind === 'reservation-cancel'
  }

  private async handleConfirm(): Promise<AssistantReply> {
    const draft = this.pending
    if (this.accountType === 'ADMIN' && this.isStudentOnlyDraft(draft)) {
      this.pending = null
      this.persistQuiet()
      return this.respond(ADMIN_STUDENT_ONLY_MESSAGE, { error: true })
    }
    if (draft?.phase === 'READY') return this.submit(draft)
    if (draft) {
      return this.respond('当前草稿还未准备完整，请先按上一条提示补充信息；没有发送任何写入请求。')
    }
    if (this.last) {
      const label = this.last.outcome === 'success' ? '已提交' : '已被原服务拒绝'
      return this.respond(`上一笔操作已有回执（${label}），重复确认不会创建新的请求。`, {
        items: this.last.items, result: this.last,
      })
    }
    return this.respond(`当前没有待确认的完整操作。\n${helpText(this.accountType)}`)
  }

  private handleCancel(): AssistantReply {
    if (!this.pending) return this.respond('当前没有需要放弃的草稿。')
    this.pending = null
    this.persistQuiet()
    return this.respond('已放弃本地草稿，未调用任何业务取消接口。')
  }

  private handleRetryOutsideUnknown(): AssistantReply {
    if (this.pending?.phase === 'READY') {
      return this.respond('当前有待确认的草稿，请先核对并输入“确认”提交；目前没有结果不明的写入需要重试。')
    }
    return this.respond('当前没有结果不明的写入需要核对重试。')
  }

  private handleClarify(raw: string, parsed: AssistantInterpretation): AssistantReply {
    const draft = this.pending
    if (draft) {
      const hadClear = Boolean(parsed.clear && parsed.clear.length)
      const edits = applyFieldEdits(draft.fields, raw, parsed.clear)
      if (hadClear || edits.changed) {
        draft.phase = 'COLLECTING'
        draft.args = undefined
        draft.key = undefined
        draft.preview = undefined
        draft.choices = undefined
        draft.meta = undefined
        draft.seatMap = undefined
        this.persistQuiet()
      }
    }
    return this.respond(parsed.clarification || '请补充更明确的业务意图。')
  }

  private applyChoiceSelection(draft: AssistantDraft, raw: string, choice: AssistantChoice): Promise<AssistantReply> | null {
    const field = choiceTarget(choice, draft)
    if (!field) return null
    const fields: AssistantFields = { [field]: choice.value }
    if (draft.kind === 'seat') return this.handleSeat(raw, { intent: 'reserve_seat', fields }, 'reserve')
    if (draft.kind === 'classroom') return this.handleClassroom(raw, { intent: 'apply_classroom', fields })
    if (draft.kind === 'reservation-cancel') return this.handleReservationCancel(raw, { intent: 'cancel_reservation', fields })
    return null
  }

  private applyFloorSelection(draft: AssistantDraft, raw: string, floor: string): Promise<AssistantReply> | null {
    const cleaned = cleanRoomRef(floor)
    if (!cleaned) return Promise.resolve(this.respond('楼层输入过长或包含不支持的字符，请重新选择楼层。', { error: true }))
    const fields: AssistantFields = { floor: cleaned }
    if (draft.kind === 'seat' && !draft.rebook) return this.handleSeat(raw, { intent: 'reserve_seat', fields }, 'reserve')
    if (draft.kind === 'classroom') return this.handleClassroom(raw, { intent: 'apply_classroom', fields })
    return null
  }

  private tryDeterministicSelection(raw: string): Promise<AssistantReply> | null {
    const draft = this.pending
    if (!draft) return null
    const command = raw.trim().replace(/[。.!！?？~～]+$/g, '')
    if (draft.kind === 'seat' && !draft.rebook && draft.seatMap) {
      const idCommand = SEAT_ID_COMMAND.exec(raw.trim())
      if (idCommand) {
        const requestedId = idCommand[1].trim()
        const seat = draft.seatMap.seats.find((entry) => entry.id === requestedId)
        if (seat) return this.handleSeat(raw, { intent: 'reserve_seat', fields: { seatId: seat.id } }, 'reserve')
        return Promise.resolve(this.respond('座位图已更新，所选座位不在当前座位图中，请重新选择。', { error: true }))
      }
      const match = resolveSeatFromView(draft.seatMap, raw)
      if (match.ambiguous) {
        return Promise.resolve(this.respond('存在多个匹配的座位代号，请直接点击座位图中的空闲座位。', { error: true }))
      }
      if (match.seat) {
        return this.handleSeat(raw, { intent: 'reserve_seat', fields: { seatId: match.seat.id } }, 'reserve')
      }
    }
    const choices = visibleChoices(draft)
    if (!choices.length) return null
    const normalizedCommand = command.toLowerCase()
    const exact = choices.find((choice) => choice.value.trim().toLowerCase() === normalizedCommand
      || choice.label.trim().toLowerCase() === normalizedCommand)
    if (exact) return this.applyChoiceSelection(draft, raw, exact)
    const roomChoices = choices.filter((choice) => choiceTarget(choice, draft) === 'roomId')
    const floorInput = parseFloorInput(raw)
    if (floorInput && roomChoices.length && ((draft.kind === 'seat' && !draft.rebook) || draft.kind === 'classroom')) {
      if (!floorInput.valid) {
        return Promise.resolve(this.respond('楼层输入过长或包含不支持的字符，请重新选择楼层。', { error: true }))
      }
      return this.applyFloorSelection(draft, raw, floorInput.value)
    }
    const ordinal = parseOrdinal(raw)
    if (ordinal !== null) {
      if (ordinal > choices.length) {
        return Promise.resolve(this.respond(`当前只有 ${choices.length} 个可选候选项，请回复 1 到 ${choices.length} 的序号。`, { error: true }))
      }
      return this.applyChoiceSelection(draft, raw, choices[ordinal - 1])
    }
    return null
  }

  private beginDraft(kind: AssistantDraftKind, action: string | undefined, rebook: boolean, raw: string, parsed: AssistantInterpretation): AssistantDraft {
    const existing = this.pending
    let draft: AssistantDraft
    if (existing && existing.kind === kind) {
      if (kind === 'classroom-action' || kind === 'repair-action') {
        if (existing.action === action) {
          draft = existing
        } else {
          draft = { kind, action, phase: 'COLLECTING', fields: {} }
          if (existing.fields.id) draft.fields.id = existing.fields.id
        }
      } else if (kind === 'seat') {
        if (Boolean(existing.rebook) === rebook) draft = existing
        else draft = { kind, phase: 'COLLECTING', fields: {} }
      } else {
        draft = existing
      }
    } else {
      draft = { kind, phase: 'COLLECTING', fields: {} }
    }
    if (action) draft.action = action
    if (kind === 'seat' && rebook) draft.rebook = true
    const fields = draft.fields
    const priorId = fields.id
    applyFieldEdits(fields, raw, parsed.clear)
    const incoming = parsed.fields
    const nextId = incoming && incoming.id !== undefined ? incoming.id : fields.id
    if ((kind === 'classroom-action' || kind === 'repair-action') && priorId !== undefined && nextId !== undefined && nextId !== priorId) {
      delete fields.comment
      delete fields.rating
      delete fields.assigneeAccountId
    }
    if (incoming) {
      const priorRoom = fields.roomId
      const nextRoom = incoming.roomId
      const priorCampus = fields.campus
      const priorBuilding = fields.building
      const priorFloor = fields.floor
      const priorPower = fields.hasPower
      const changedRoom = nextRoom !== undefined && priorRoom !== undefined && nextRoom !== priorRoom
      const changedCampus = incoming.campus !== undefined && (priorCampus === undefined || normalizePlace(incoming.campus) !== normalizePlace(priorCampus))
      const changedBuilding = incoming.building !== undefined && (priorBuilding === undefined || normalizePlace(incoming.building) !== normalizePlace(priorBuilding))
      const changedFloor = incoming.floor !== undefined && (priorFloor === undefined || !floorMatches(incoming.floor, priorFloor))
      const changedPower = incoming.hasPower !== undefined && incoming.hasPower !== priorPower
      if (changedCampus || changedBuilding || changedFloor) {
        delete fields.roomId
        delete fields.seatId
      } else if (changedRoom || changedPower) {
        delete fields.seatId
      }
      for (const key of FIELD_KEYS) {
        const value = (incoming as unknown as Record<string, unknown>)[key]
        if (value !== undefined) (fields as unknown as Record<string, unknown>)[key] = value
      }
    }
    draft.phase = 'COLLECTING'
    draft.args = undefined
    draft.key = undefined
    draft.preview = undefined
    draft.choices = undefined
    draft.meta = undefined
    draft.seatMap = undefined
    this.pending = draft
    this.persistQuiet()
    return draft
  }

  private async collectUpcomingReservations(): Promise<Reservation[]> {
    const first = await this.gateway.upcoming()
    const rows = first && Array.isArray(first.items) ? first.items.slice() : []
    const total = first && typeof first.total === 'number' ? first.total : rows.length
    const pageSize = first && typeof first.pageSize === 'number' && first.pageSize > 0 ? Math.min(first.pageSize, 100) : 20
    if (total > rows.length) {
      const seen = new Set<string>()
      for (const row of rows) if (row && typeof row.id === 'string' && row.id) seen.add(row.id)
      const totalPages = Math.min(10, Math.ceil(total / pageSize))
      for (let pageNo = 2; pageNo <= totalPages && rows.length < total; pageNo++) {
        const next = await this.gateway.upcoming(pageNo, pageSize)
        const items = next && Array.isArray(next.items) ? next.items : []
        let added = 0
        for (const item of items) {
          if (!item || typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue
          seen.add(item.id)
          rows.push(item)
          added++
        }
        if (!added) break
      }
    }
    return rows
  }

  private async findOwnOverlap(startAt: string, endAt: string): Promise<{ rows: Reservation[]; checked: boolean }> {
    const startMs = Date.parse(startAt)
    const endMs = Date.parse(endAt)
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return { rows: [], checked: true }
    let rows: Reservation[]
    try {
      rows = await this.collectUpcomingReservations()
    } catch {
      return { rows: [], checked: false }
    }
    const overlapping = rows.filter((row) => {
      if (!row || (row.status !== 'RESERVED' && row.status !== 'SIGNED')) return false
      const rowStart = Date.parse(row.startAt)
      const rowEnd = Date.parse(row.endAt)
      return Number.isFinite(rowStart) && Number.isFinite(rowEnd) && rowStart < endMs && rowEnd > startMs
    })
    return { rows: overlapping, checked: true }
  }

  private overlapUnavailableText(rows: Reservation[]): string {
    const first = rows[0]
    const target = `${first.roomName || '教室'} · ${first.seatCode || '座位'}`
    const when = `${beijingTime(first.startAt)} → ${beijingTime(first.endAt)}`
    const status = reservationStatus(String(first.status))
    const more = rows.length > 1 ? ` 等 ${rows.length} 条` : ''
    return `你在该时段已有预约（${target}，${when}，${status}，编号 ${first.id}${more}）。同一学生同一时段只能保留一笔预约，原服务因此会把该时段的所有座位都对你排除。请调整日期或时段；如需换座，请先处理原预约（例如说“取消预约 ${first.id}”，已开始的预约不能取消）。`
  }

  private roomTimeBlockReason(room: Room, startHour: number, endHour: number): string | null {
    if (room.maintenanceBlocked === true) return '教室正在维修，暂不可预约'
    if (typeof room.openHour === 'number' && typeof room.closeHour === 'number' && (startHour < room.openHour || endHour > room.closeHour)) {
      const two = (value: number) => String(value).padStart(2, '0')
      return `查询时段不在教室开放时间（${two(room.openHour)}:00-${two(room.closeHour)}:00）内`
    }
    return null
  }

  private unavailableRoomsReason(scoped: RoomAvailability[], startHour: number, endHour: number): string {
    if (!scoped.length) return '当前账号没有可见的自习教室（可能未分配授权空间或教室均已停用）'
    const rooms = scoped.map((entry) => entry.room).filter((room): room is Room => Boolean(room))
    const blocked = rooms.map((room) => this.roomTimeBlockReason(room, startHour, endHour))
    if (blocked.length && blocked.every((reason): reason is string => reason !== null)) {
      const unique = Array.from(new Set(blocked))
      if (unique.length <= 2) return unique.join('；')
    }
    const totalSeats = scoped.reduce((sum, entry) => sum + (typeof entry.seatCount === 'number' ? entry.seatCount : 0), 0)
    if (totalSeats === 0) return '符合条件的教室均未配置座位'
    return `符合条件的 ${scoped.length} 间教室（共 ${totalSeats} 个座位）在该时段均不可用：座位可能已被占用、被整室借用、教室维修或不在开放时间`
  }

  private async seatShortageReason(
    date: string, startHour: number, endHour: number, startAt: string, endAt: string,
    fields: AssistantFields, scoped: RoomAvailability[], room?: Room,
  ): Promise<{ reason: string; items?: AssistantDisplayItem[]; overlap: boolean }> {
    const hasPower = typeof fields.hasPower === 'boolean'
    const powerText = powerConditionText(fields)
    const overlap = await this.findOwnOverlap(startAt, endAt)
    if (overlap.rows.length) {
      return { reason: this.overlapUnavailableText(overlap.rows), items: overlap.rows.map(reservationItem), overlap: true }
    }
    const parts: string[] = []
    if (room) {
      parts.push(this.roomTimeBlockReason(room, startHour, endHour) || '该教室的座位在该时段均不可用（可能已被其他同学预约或被整室借用）')
    } else {
      parts.push(this.unavailableRoomsReason(scoped, startHour, endHour))
    }
    if (hasPower) {
      let relaxed: number | null = null
      try {
        if (room) {
          const map = await this.gateway.seatMap(room.id, date, startAt, endAt)
          relaxed = freeSeatsOf(map).length
        } else if (scoped.length) {
          const result = await this.gateway.roomAvailability(date, startAt, endAt)
          const rows = Array.isArray(result) ? result : []
          const matched = hasLocationCondition(fields)
            ? rows.filter((entry) => entry && roomMatchesLocation(entry.room, fields.campus, fields.building, fields.floor))
            : rows
          relaxed = matched.reduce((sum, entry) => sum + (entry && typeof entry.freeSeatCount === 'number' ? entry.freeSeatCount : 0), 0)
        }
      } catch {
        relaxed = null
      }
      if (relaxed !== null && relaxed > 0) {
        parts.push(`不过去掉“${powerText}”条件后，该时段仍有 ${relaxed} 个可用座位，可调整或清除插座条件`)
      } else if (relaxed === 0) {
        parts.push(`即使去掉“${powerText}”条件，该时段也没有可用座位`)
      }
    }
    if (!overlap.checked) parts.push('未能读取你的预约记录；如果你已有同时段预约，该时段也会被排除')
    return { reason: parts.join('；'), overlap: false }
  }

  private async handleSeat(raw: string, parsed: AssistantInterpretation, mode: 'search' | 'reserve'): Promise<AssistantReply> {
    const draft = this.beginDraft('seat', undefined, false, raw, parsed)
    const fields = draft.fields
    const missing = missingTimePrompt(fields)
    if (missing) return this.respond(`请补充${missing}。只支持北京时间整点时段，不会默认日期或时段。`)
    const date = fields.date as string
    const startHour = fields.startHour as number
    const endHour = fields.endHour as number
    const startAt = hourInstant(date, startHour)
    const endAt = hourInstant(date, endHour)
    const hasPower = typeof fields.hasPower === 'boolean'
    const power = fields.hasPower
    const powerText = powerConditionText(fields)
    const powerSuffix = hasPower ? ` · ${powerText}` : ''
    let available: RoomAvailability[]
    try {
      const result = hasPower
        ? await this.gateway.roomAvailability(date, startAt, endAt, power)
        : await this.gateway.roomAvailability(date, startAt, endAt)
      available = Array.isArray(result) ? result : []
    } catch (error) {
      return this.failure(error)
    }
    const hasLocation = hasLocationCondition(fields)
    const locationText = locationConditionText(fields)
    const conditionText = conditionNames(fields).join('、')
    const scopeText = seatScopeText(fields)
    const scoped = hasLocation
      ? available.filter((entry) => entry && roomMatchesLocation(entry.room, fields.campus, fields.building, fields.floor))
      : available
    const withSeats = scoped.filter((entry) => entry && entry.room && typeof entry.freeSeatCount === 'number' && entry.freeSeatCount > 0)
    const roomChoices = (entries: RoomAvailability[]): AssistantChoice[] => entries.slice(0, 50).map((entry) => ({
      value: entry.room.id,
      label: roomLabel(entry.room),
      detail: roomDetailWithLocation(entry.room, `房间编号 ${entry.room.id} · 空闲座位 ${entry.freeSeatCount}/${entry.seatCount}${powerSuffix}`),
      field: 'roomId' as const,
      ...(entry.room.floorLabel ? { floorLabel: entry.room.floorLabel } : {}),
    }))
    const roomItems = (entries: RoomAvailability[]): AssistantDisplayItem[] => entries.slice(0, 20).map((entry) => ({
      id: entry.room.id,
      title: roomLabel(entry.room),
      detail: roomDetailWithLocation(entry.room, `空闲座位 ${entry.freeSeatCount}/${entry.seatCount}${powerSuffix} · 房间编号 ${entry.room.id}`),
    }))
    if (!fields.roomId) {
      delete fields.seatId
      if (hasLocation && !scoped.length) {
        this.persistQuiet()
        return this.respond(`没有找到${scopeText}可预约教室，请核对${hasLocation ? '校区、楼宇或楼层名称' : ''}${hasLocation && hasPower ? '或' : ''}${hasPower ? '插座条件' : ''}，或说明要调整或清除${conditionText}条件。`, { error: true })
      }
      if (!withSeats.length) {
        const shortage = await this.seatShortageReason(date, startHour, endHour, startAt, endAt, fields, scoped)
        this.persistQuiet()
        if (shortage.overlap) {
          return this.respond(`在 ${date} ${formatHours(startHour, endHour)}，没有找到${scopeText}可预约座位。原因：${shortage.reason}`, { items: shortage.items })
        }
        const reason = shortage.reason ? `原因：${shortage.reason}。` : ''
        if (hasLocation || hasPower) {
          return this.respond(`在 ${date} ${formatHours(startHour, endHour)}，没有找到${scopeText}可预约座位。${reason}请调整日期、时段${conditionText ? `或${conditionText}条件` : ''}。`)
        }
        return this.respond(`在 ${date} ${formatHours(startHour, endHour)} 暂未查询到可预约座位。${reason}请调整日期、时段。`)
      }
      if (hasLocation && withSeats.length === 1) {
        fields.roomId = withSeats[0].room.id
      } else {
        draft.choices = roomChoices(withSeats)
        this.persistQuiet()
        const shown = withSeats.slice(0, 20)
        const suffix = withSeats.length > shown.length ? `（列表显示前 ${shown.length} 间，共 ${withSeats.length} 间）` : ''
        return this.respond(`以下${scopeText}教室在 ${date} ${formatHours(startHour, endHour)} 有可用座位，请点击候选，或回复序号、楼层（如“选1”“选1楼”）、教室编号或名称：${suffix}`, {
          items: roomItems(withSeats),
        })
      }
    }
    const found = findByRef(scoped.map((entry) => entry.room).filter(Boolean), fields.roomId)
    if (found.ambiguous) {
      const matches = found.matches || []
      return this.respond(`存在多个名称为“${fields.roomId}”的教室，请提供准确的教室编号。`, {
        items: matches.map((room) => ({ id: room.id, title: roomLabel(room), detail: roomDetailWithLocation(room, `房间编号 ${room.id}`) })),
      })
    }
    if (!found.room) {
      const requested = fields.roomId
      delete fields.roomId
      delete fields.seatId
      if (hasLocation && !scoped.length) {
        this.persistQuiet()
        return this.respond(`${hasLocation ? `在${locationText}` : ''}没有找到${hasPower ? `符合“${powerText}”条件的` : ''}编号或名称为“${requested}”的可预约教室，请核对${hasLocation ? '校区、楼宇或楼层名称' : ''}${hasLocation && hasPower ? '或' : ''}${hasPower ? '插座条件' : ''}，或调整${conditionText}条件。`, { error: true })
      }
      draft.choices = roomChoices(withSeats)
      const conditionLabel = hasPower ? `符合“${powerText}”条件的` : ''
      if (!withSeats.length) {
        const shortage = await this.seatShortageReason(date, startHour, endHour, startAt, endAt, fields, scoped)
        this.persistQuiet()
        if (shortage.overlap) {
          return this.respond(`没有找到${conditionLabel}教室“${requested}”，该时段没有可用座位。原因：${shortage.reason}`, { items: shortage.items })
        }
        return this.respond(`没有找到${conditionLabel}教室“${requested}”，该时段也没有可预约座位。原因：${shortage.reason}。请调整日期或时段${conditionText ? `或${conditionText}条件` : ''}。`)
      }
      this.persistQuiet()
      return this.respond(`没有找到${conditionLabel}编号或名称为“${requested}”的可预约教室，请从可预约列表中选择：`, {
        items: roomItems(withSeats),
      })
    }
    const room = found.room
    if (fields.roomId !== room.id) {
      delete fields.seatId
      fields.roomId = room.id
    }
    draft.meta = { roomId: room.id, roomName: roomLabel(room) }
    let seatMap: SeatMap
    try {
      seatMap = hasPower
        ? await this.gateway.seatMap(room.id, date, startAt, endAt, power)
        : await this.gateway.seatMap(room.id, date, startAt, endAt)
    } catch (error) {
      return this.failure(error)
    }
    const free = freeSeatsOf(seatMap)
    const roomName = seatMap && seatMap.room ? roomLabel(seatMap.room) : roomLabel(room)
    const powerNote = hasPower ? `（插座条件：${powerText}）` : ''
    draft.meta = { roomId: room.id, roomName }
    draft.seatMap = free.length ? buildSeatMapView(room, seatMap, date, startHour, endHour, hasPower ? power : undefined) : undefined
    if (mode === 'search') {
      const codes = free.slice(0, 12).map((seat) => seat.seatCode || seat.id).join('、')
      if (fields.seatId) {
        const match = findFreeSeat(free, fields.seatId)
        if (match) {
          fields.seatId = match.id
          draft.meta = { roomId: room.id, roomName, seatId: match.id, seatCode: match.seatCode || match.id }
        } else delete fields.seatId
      }
      if (!free.length) {
        draft.choices = undefined
        const shortage = await this.seatShortageReason(date, startHour, endHour, startAt, endAt, fields, scoped, room)
        this.persistQuiet()
        if (shortage.overlap) {
          return this.respond(`教室 ${roomName} 在 ${date} ${formatHours(startHour, endHour)}${powerNote} 没有可用座位。原因：${shortage.reason}`, { items: shortage.items })
        }
        return this.respond(`教室 ${roomName} 在 ${date} ${formatHours(startHour, endHour)}${powerNote} 没有可用座位。原因：${shortage.reason}。请调整教室、日期或时段${hasPower ? '或插座条件' : ''}。`)
      }
      draft.choices = free.slice(0, 200).map(seatChoice)
      this.persistQuiet()
      const shown = free.slice(0, 20)
      const more = free.length > shown.length ? `（列表显示前 ${shown.length} 个，共 ${free.length} 个）` : ''
      return this.respond(`${roomName} 在 ${date} ${formatHours(startHour, endHour)}${powerNote} 有 ${free.length} 个可用座位：${codes}${free.length > 12 ? ' 等' : ''}。下方已展示座位图，可直接点击空闲座位，或说明/选择座位代号或编号（例如“选座位 ${free[0].seatCode || free[0].id}”或“预约座位 ${free[0].seatCode || free[0].id}”）。${more}`, {
        items: shown.map(seatItem),
      })
    }
    const requestedSeat = fields.seatId
    if (!requestedSeat) {
      if (!free.length) {
        draft.choices = undefined
        const shortage = await this.seatShortageReason(date, startHour, endHour, startAt, endAt, fields, scoped, room)
        this.persistQuiet()
        if (shortage.overlap) {
          return this.respond(`教室 ${roomName} 在 ${date} ${formatHours(startHour, endHour)}${powerNote} 没有可用座位。原因：${shortage.reason}`, { items: shortage.items })
        }
        return this.respond(`教室 ${roomName} 在 ${date} ${formatHours(startHour, endHour)}${powerNote} 没有可用座位。原因：${shortage.reason}。请调整教室、日期或时段${hasPower ? '或插座条件' : ''}。`)
      }
      draft.choices = free.slice(0, 200).map(seatChoice)
      this.persistQuiet()
      return this.respond(`请选择 ${roomName} 在 ${date} ${formatHours(startHour, endHour)}${powerNote} 的可用座位：下方已展示座位图，可直接点击空闲座位，或回复“选座位 ${free[0].seatCode || free[0].id}”/“预约座位 ${free[0].seatCode || free[0].id}”。`, {
        items: free.slice(0, 20).map(seatItem),
      })
    }
    const seat = findFreeSeat(free, requestedSeat)
    if (!seat) {
      delete fields.seatId
      if (!free.length) {
        draft.choices = undefined
        const shortage = await this.seatShortageReason(date, startHour, endHour, startAt, endAt, fields, scoped, room)
        this.persistQuiet()
        if (shortage.overlap) {
          return this.respond(`你选择的座位“${requestedSeat}”不可预约，且教室 ${roomName} 在此时段${powerNote}没有可用座位。原因：${shortage.reason}`, { items: shortage.items })
        }
        return this.respond(`你选择的座位“${requestedSeat}”不可预约，且教室 ${roomName} 在此时段${powerNote}没有可用座位。原因：${shortage.reason}。请调整教室、日期或时段${hasPower ? '或插座条件' : ''}。`)
      }
      draft.choices = free.slice(0, 200).map(seatChoice)
      this.persistQuiet()
      const codes = free.slice(0, 12).map((entry) => entry.seatCode || entry.id).join('、')
      return this.respond(`你选择的座位“${requestedSeat}”在此时段不可预约或不存在${hasPower ? `（当前仅列出${powerText}可选空位）` : ''}。可选空位：${codes}${free.length > 12 ? ' 等' : ''}，请重新说明座位代号或编号。`, {
        items: free.slice(0, 20).map(seatItem),
      })
    }
    fields.seatId = seat.id
    draft.meta = { roomId: room.id, roomName, seatId: seat.id, seatCode: seat.seatCode || seat.id }
    const args = { seatId: seat.id, usageDate: date, startAt, endAt }
    const roomLocation = roomLocationLabel(room) || roomLocationLabel(seatMap && seatMap.room)
    const preview = [
      '业务：个人座位预约',
      `教室：${roomName}（编号 ${room.id}）`,
      ...(roomLocation ? [`位置：${roomLocation}`] : []),
      ...(hasPower ? [`插座条件：${powerText}`] : []),
      `座位：${seat.seatCode || seat.id}（编号 ${seat.id}）${seat.hasPower ? ' · 有插座' : ' · 无插座'}`,
      `日期：${date}`,
      `时段：${formatHours(startHour, endHour)}（北京时间）`,
      '说明：提交时由原服务校验预约资格、时段冲突和座位占用。',
    ]
    return this.ready(draft, args, preview)
  }

  private async handleRebook(raw: string, parsed: AssistantInterpretation): Promise<AssistantReply> {
    const draft = this.beginDraft('seat', undefined, true, raw, parsed)
    const fields = draft.fields
    if (!fields.id) {
      const timeMissing = missingTimePrompt(fields)
      return this.respond(timeMissing
        ? `请提供要同席再约的本人历史预约编号（例如“再约 123”），并补充${timeMissing}；不会沿用原预约时段。`
        : '请提供要同席再约的本人历史预约编号（例如“再约 123”）。')
    }
    let original: Reservation
    try {
      original = await this.gateway.reservation(fields.id)
    } catch (error) {
      return this.failure(error)
    }
    if (!original || original.id !== fields.id || typeof original.studyRoomId !== 'string' || !original.studyRoomId
      || typeof original.seatId !== 'string' || !original.seatId) {
      return this.respond('未能确定该历史预约的教室或座位信息，无法同席再约；请核对预约编号或改为座位预约。')
    }
    const originalRoomId = original.studyRoomId
    const originalSeatId = original.seatId
    const originalSeatLabel = `${original.roomName || `教室 ${originalRoomId}`} · ${original.seatCode || originalSeatId}`
    draft.meta = { roomId: originalRoomId, roomName: original.roomName || '', seatId: originalSeatId, seatCode: original.seatCode || '' }
    this.persistQuiet()
    const missing = missingTimePrompt(fields)
    if (missing) {
      return this.respond(`已找到原预约同席：${originalSeatLabel}（预约编号 ${original.id}）。请提供${missing}；不会沿用原预约时段。`)
    }
    const date = fields.date as string
    const startHour = fields.startHour as number
    const endHour = fields.endHour as number
    const startAt = hourInstant(date, startHour)
    const endAt = hourInstant(date, endHour)
    let map: SeatMap
    try {
      map = await this.gateway.seatMap(originalRoomId, date, startAt, endAt)
    } catch (error) {
      return this.failure(error)
    }
    const seats = map && Array.isArray(map.seats) ? map.seats : []
    const target = seats.find((seat) => seat && seat.id === originalSeatId)
    if (!target || target.availability !== 'FREE') {
      return this.respond(`原座位 ${original.seatCode || originalSeatId} 在 ${date} ${formatHours(startHour, endHour)} 当前不可预约，请更换日期或时段（仍将使用原预约的同席教室和座位）。`)
    }
    const roomName = map.room ? roomLabel(map.room) : (original.roomName || `教室 ${originalRoomId}`)
    const seatCode = target.seatCode || original.seatCode || originalSeatId
    draft.meta = { roomId: originalRoomId, roomName, seatId: target.id, seatCode }
    const args = { seatId: originalSeatId, usageDate: date, startAt, endAt }
    const preview = [
      '业务：同席再约',
      `原预约编号：${original.id}`,
      `教室：${roomName}（编号 ${originalRoomId}）`,
      `座位：${seatCode}（编号 ${originalSeatId}）${target.hasPower ? ' · 有插座' : ' · 无插座'}`,
      `日期：${date}`,
      `时段：${formatHours(startHour, endHour)}（北京时间）`,
      '说明：只使用原预约的同席教室与座位，新时段以本卡片为准；提交时由原服务校验冲突与占用。',
    ]
    return this.ready(draft, args, preview)
  }

  private async handleReservationCancel(raw: string, parsed: AssistantInterpretation): Promise<AssistantReply> {
    const draft = this.beginDraft('reservation-cancel', undefined, false, raw, parsed)
    const fields = draft.fields
    if (parsed.fields?.id === undefined) delete fields.id
    let serverNow: number
    try {
      const calendar = await this.gateway.calendar()
      const parsedNow = calendar && typeof calendar.serverTime === 'string' ? Date.parse(calendar.serverTime) : NaN
      serverNow = Number.isFinite(parsedNow) ? parsedNow : this.now()
    } catch {
      serverNow = this.now()
    }
    let target: Reservation | undefined
    if (!fields.id) {
      let rows: Reservation[]
      try {
        rows = await this.collectUpcomingReservations()
      } catch (error) {
        return this.failure(error)
      }
      const cancellable = rows.filter((row) => row && typeof row.id === 'string' && row.id && actionWindow(row, serverNow).cancel)
      if (!cancellable.length) {
        if (this.pending === draft) this.pending = null
        this.persistQuiet()
        return this.respond('当前没有可取消的本人预约。仅本人尚未开始的待签到或已签到预约可以取消；已开始、已完成或已取消的预约不能取消。')
      }
      if (cancellable.length > 1) {
        draft.phase = 'COLLECTING'
        draft.args = undefined
        draft.key = undefined
        draft.preview = undefined
        draft.meta = undefined
        draft.choices = cancellable.slice(0, 50).map((row) => ({
          value: row.id,
          label: `${row.roomName || '教室'} · ${row.seatCode || '座位'}`,
          detail: `${reservationStatus(String(row.status))} · ${beijingTime(row.startAt)} → ${beijingTime(row.endAt)} · 编号 ${row.id}`,
          field: 'id' as const,
        }))
        this.persistQuiet()
        return this.respond(`你有 ${cancellable.length} 条尚未开始、可以取消的预约，请说明要取消的预约编号（例如“取消预约 ${cancellable[0].id}”）：`, {
          items: cancellable.slice(0, 20).map(reservationItem),
        })
      }
      target = cancellable[0]
      fields.id = target.id
    } else {
      try {
        const row = await this.gateway.reservation(fields.id)
        if (!row || row.id !== fields.id) {
          if (this.pending === draft) this.pending = null
          this.persistQuiet()
          return this.respond('预约信息与编号不一致，无法核对取消条件。')
        }
        target = row
      } catch (error) {
        return this.failure(error)
      }
    }
    if (!target || typeof target.id !== 'string' || !target.id) {
      if (this.pending === draft) this.pending = null
      this.persistQuiet()
      return this.respond('未能确定要取消的预约，请提供预约编号后重试。')
    }
    const status = String(target.status || '')
    if (status === 'CANCELLED') {
      if (this.pending === draft) this.pending = null
      this.persistQuiet()
      return this.respond(`预约 ${target.id} 已经是已取消状态，无需重复取消。`, { items: [reservationItem(target)] })
    }
    if (status === 'COMPLETED') {
      if (this.pending === draft) this.pending = null
      this.persistQuiet()
      return this.respond(`预约 ${target.id} 已完成，不能取消。`, { items: [reservationItem(target)] })
    }
    if (status !== 'RESERVED' && status !== 'SIGNED') {
      if (this.pending === draft) this.pending = null
      this.persistQuiet()
      return this.respond(`预约 ${target.id} 当前状态为“${reservationStatus(status)}”，不能取消。`, { items: [reservationItem(target)] })
    }
    if (!target.startAt || Number.isNaN(Date.parse(target.startAt))) {
      if (this.pending === draft) this.pending = null
      this.persistQuiet()
      return this.respond(`未能读取预约 ${target.id} 的开始时间，无法核对取消条件，请到「我的预约」查看。`)
    }
    if (!actionWindow(target, serverNow).cancel) {
      if (this.pending === draft) this.pending = null
      this.persistQuiet()
      return this.respond(`预约 ${target.id} 已开始（${beijingTime(target.startAt)}），开始后不能主动取消；未签到将按预约规则处理。`, {
        items: [reservationItem(target)],
      })
    }
    draft.meta = {
      roomId: target.studyRoomId,
      roomName: target.roomName || '',
      seatId: target.seatId,
      seatCode: target.seatCode || '',
    }
    const args = { id: target.id }
    const preview = [
      '业务：取消个人座位预约',
      `预约编号：${target.id}`,
      `教室：${target.roomName || `教室 ${target.studyRoomId}`}${target.studyRoomId ? `（编号 ${target.studyRoomId}）` : ''}`,
      `座位：${target.seatCode || target.seatId}`,
      `时段：${beijingTime(target.startAt)} → ${beijingTime(target.endAt)}（北京时间）`,
      `当前状态：${reservationStatus(status)}`,
      ...(status === 'SIGNED' ? ['提示：该预约已签到，取消后座位仍会释放，且不可恢复。'] : []),
      '说明：确认后调用取消预约接口；仅可取消本人尚未开始的预约，取消后座位释放，开始后原服务会拒绝取消。',
    ]
    return this.ready(draft, args, preview)
  }

  private async handleClassroom(raw: string, parsed: AssistantInterpretation): Promise<AssistantReply> {
    const draft = this.beginDraft('classroom', undefined, false, raw, parsed)
    const fields = draft.fields
    const missing = missingTimePrompt(fields)
    if (missing) return this.respond(`请补充${missing}。只支持北京时间整点时段，不会默认日期或时段。`)
    const date = fields.date as string
    const startHour = fields.startHour as number
    const endHour = fields.endHour as number
    let rooms: Room[]
    try {
      const result = await this.gateway.eligibleClassrooms()
      rooms = Array.isArray(result) ? result : []
    } catch (error) {
      return this.failure(error)
    }
    const hasLocation = hasLocationCondition(fields)
    const locationText = locationConditionText(fields)
    const scopedRooms = hasLocation
      ? rooms.filter((room) => roomMatchesLocation(room, fields.campus, fields.building, fields.floor))
      : rooms
    const roomItemDetail = (room: Room, detail: string): string => roomDetailWithLocation(room, detail)
    const choices: AssistantChoice[] = scopedRooms.slice(0, 50).map((room) => ({
      value: room.id,
      label: roomLabel(room),
      detail: roomItemDetail(room, `房间编号 ${room.id} · 开放 ${String(room.openHour).padStart(2, '0')}:00-${String(room.closeHour).padStart(2, '0')}:00`),
      field: 'roomId' as const,
      ...(room.floorLabel ? { floorLabel: room.floorLabel } : {}),
    }))
    const items: AssistantDisplayItem[] = scopedRooms.slice(0, 20).map((room) => ({
      id: room.id,
      title: roomLabel(room),
      detail: roomItemDetail(room, `房间编号 ${room.id} · 开放 ${String(room.openHour).padStart(2, '0')}:00-${String(room.closeHour).padStart(2, '0')}:00`),
    }))
    if (!rooms.length) {
      return this.respond('当前账号没有可申请的整间教室；请核对借用资格或联系管理员。')
    }
    if (hasLocation && !scopedRooms.length) {
      delete fields.roomId
      delete fields.seatId
      this.persistQuiet()
      return this.respond(`当前可申请整间教室中没有位于${locationText}的教室，请核对校区、楼宇或楼层名称，或说明要调整或清除的位置条件。`, { error: true })
    }
    if (!fields.roomId) {
      if (hasLocation && scopedRooms.length === 1) {
        fields.roomId = scopedRooms[0].id
      } else {
        draft.choices = choices
        this.persistQuiet()
        const scopeText = hasLocation ? `（位置条件：${locationText}）` : ''
        return this.respond(`请选择要申请的整间教室${scopeText}（可点击候选，或回复序号/楼层、编号或名称）；日期 ${date}，时段 ${formatHours(startHour, endHour)}：`, { items })
      }
    }
    const found = findByRef(scopedRooms, fields.roomId)
    if (found.ambiguous) {
      const matches = found.matches || []
      return this.respond(`存在多个名称为“${fields.roomId}”的教室，请提供准确的教室编号。`, {
        items: matches.map((room) => ({ id: room.id, title: roomLabel(room), detail: roomItemDetail(room, `房间编号 ${room.id}`) })),
      })
    }
    if (!found.room) {
      const requested = fields.roomId
      delete fields.roomId
      draft.choices = choices
      this.persistQuiet()
      if (hasLocation) {
        return this.respond(`在${locationText}的当前整间教室候选中没有找到教室“${requested}”，请从候选中重新选择。`, { items })
      }
      return this.respond(`教室“${requested}”不在当前整间教室候选中，请从候选中重新选择。`, { items })
    }
    const room = found.room
    fields.roomId = room.id
    draft.meta = { roomId: room.id, roomName: roomLabel(room) }
    const startAt = hourInstant(date, startHour)
    const endAt = hourInstant(date, endHour)
    const args = { roomId: room.id, startAt, endAt, purpose: fields.purpose || '' }
    const roomLocation = roomLocationLabel(room)
    const preview = [
      '业务：整间教室申请',
      '使用人数：默认 1 人。多人借用请改用整教室申请表单。',
      `教室：${roomLabel(room)}（编号 ${room.id}）`,
      ...(roomLocation ? [`位置：${roomLocation}`] : []),
      `日期：${date}`,
      `时段：${formatHours(startHour, endHour)}（北京时间）`,
      `用途：${fields.purpose || '（未填写）'}`,
      '说明：提交时由原服务校验借用资格、开放时间及占用冲突。',
    ]
    return this.ready(draft, args, preview)
  }

  private handleRepair(raw: string, parsed: AssistantInterpretation): AssistantReply {
    const draft = this.beginDraft('repair', undefined, false, raw, parsed)
    const fields = draft.fields
    const missing: string[] = []
    if (!fields.roomId) missing.push('房间编号')
    if (!fields.title) missing.push('故障标题')
    if (!fields.description) missing.push('故障描述')
    if (missing.length) {
      return this.respond(`请补充报修信息：${missing.join('、')}。例如“报修 房间12 标题：灯不亮 描述：第二排照明无法开启”。`)
    }
    const args = { roomId: fields.roomId, title: fields.title, description: fields.description }
    const preview = [
      '业务：故障报修',
      `房间：${fields.roomId}`,
      `标题：${fields.title}`,
      `描述：${fields.description}`,
      '说明：提交时由原服务校验空间状态及维修冲突。',
    ]
    return this.ready(draft, args, preview)
  }

  private handleClassroomAction(raw: string, parsed: AssistantInterpretation): AssistantReply {
    const action = parsed.action as string
    const draft = this.beginDraft('classroom-action', action, false, raw, parsed)
    const fields = draft.fields
    const actionText = statusLabel(appActionMap, action)
    if (!fields.id) {
      return this.respond(`请提供要处理的整教室申请编号（例如 M2-...），操作为“${actionText}”。`)
    }
    const args: Record<string, unknown> = { id: fields.id, action }
    if (action !== 'sync') args.comment = fields.comment || ''
    const preview = ['业务：整教室申请处理', `操作：${actionText}`, `申请编号：${fields.id}`]
    if (action !== 'sync') preview.push(`备注：${fields.comment || '（空）'}`)
    preview.push('说明：提交后由原服务根据当前权限、回避规则和申请状态裁决。')
    return this.ready(draft, args, preview)
  }

  private async handleRepairAction(raw: string, parsed: AssistantInterpretation): Promise<AssistantReply> {
    const action = parsed.action as string
    const draft = this.beginDraft('repair-action', action, false, raw, parsed)
    const fields = draft.fields
    const actionText = statusLabel(repairActionMap, action)
    if (!fields.id) {
      return this.respond(`请提供要处理的维修工单编号（例如 M3-...），操作为“${actionText}”。`)
    }
    let record: RepairOrder
    try {
      record = await this.gateway.repair(fields.id)
    } catch (error) {
      return this.failure(error)
    }
    if (!record || typeof record.id !== 'string' || record.id !== fields.id) {
      return this.respond('工单信息与编号不一致，无法核对可执行操作。')
    }
    const allowed = Array.isArray(record.allowedActions) ? record.allowedActions : []
    if (!allowed.includes(action as RepairAction)) {
      const statusText = statusLabel(repairStatusMap, record.status)
      const allowedText = allowed.length ? allowed.map((item) => statusLabel(repairActionMap, item)).join('、') : '无'
      this.pending = null
      this.persistQuiet()
      const item: AssistantDisplayItem = {
        id: record.id,
        title: record.title || `维修工单 ${record.id}`,
        detail: `状态：${statusText} · 可执行：${allowedText}${record.assigneeName ? ` · 维修员：${record.assigneeName}` : ''}`,
      }
      return this.respond(`原服务当前不允许对工单 ${record.id} 执行“${actionText}”（当前状态：${statusText}，可执行：${allowedText}）。未创建可提交草稿。`, { items: [item] })
    }
    const args: Record<string, unknown> = { id: fields.id, action }
    if (action === 'assignment') {
      if (!fields.assigneeAccountId) {
        return this.respond(`请提供要派单的维修员账号编号（例如“给35”）；可先查询“房间${record.roomId || ''}可派维修员”。`)
      }
      args.assigneeAccountId = fields.assigneeAccountId
    } else if (action === 'evaluation') {
      if (fields.rating === undefined) {
        return this.respond(`请给出 1 到 5 的整数评分（可选评语），例如“评价 ${fields.id} 5分 评语：维修及时”。`)
      }
      args.rating = fields.rating
      args.comment = fields.comment || ''
    }
    const preview = [
      '业务：维修工单处理',
      `操作：${actionText}`,
      `工单编号：${fields.id}`,
      `工单：${record.title || '（无标题）'}`,
      `当前状态：${statusLabel(repairStatusMap, record.status)}`,
    ]
    if (action === 'assignment') preview.push(`维修员账号：${fields.assigneeAccountId}`)
    if (action === 'evaluation') {
      preview.push(`评分：${fields.rating} 分`)
      preview.push(`评语：${fields.comment || '（空）'}`)
    }
    preview.push('说明：提交后由原服务按当前权限、分派状态与流程版本裁决。')
    return this.ready(draft, args, preview)
  }

  private ready(draft: AssistantDraft, args: Record<string, unknown>, preview: string[]): AssistantReply {
    draft.phase = 'READY'
    draft.args = args
    draft.key = this.newKey()
    draft.preview = preview
    draft.choices = undefined
    this.pending = draft
    this.persistQuiet()
    const label = draftKindLabel(draft)
    return this.respond(`待确认的${label}已准备好，请核对下方内容后输入“确认”或点击“确认提交”；目前尚未调用写入接口。`)
  }

  private failure(error: unknown): AssistantReply {
    const info = describeError(error)
    const data = sanitizeErrorData(info.data)
    return this.respond(`请求未完成：${info.message}`, { error: true, items: data.items })
  }

  private async submit(draft: AssistantDraft): Promise<AssistantReply> {
    if (this.accountType === 'ADMIN' && this.isStudentOnlyDraft(draft)) {
      if (this.pending === draft) this.pending = null
      this.persistQuiet()
      return this.respond(ADMIN_STUDENT_ONLY_MESSAGE, { error: true })
    }
    if (!draft.args || !draft.key) {
      draft.phase = 'COLLECTING'
      this.persistQuiet()
      return this.respond('当前草稿尚未准备完整，没有发送写入请求。请先补充所需信息。')
    }
    const previousPhase = draft.phase
    const wasUnknown = previousPhase === 'UNKNOWN'
    draft.phase = 'UNKNOWN'
    this.pending = draft
    try {
      this.saveState()
    } catch {
      draft.phase = previousPhase
      return this.respond('无法在本地保存待核对状态，已中止提交，未发送写入请求。请检查浏览器存储设置后重试。', { error: true })
    }
    try {
      const value = await this.dispatchWrite(draft)
      const id = successId(value)
      if (!id) {
        return this.respond('原服务返回的回执缺少业务编号，无法确认写入结果。原参数与请求编号已保留，请输入“重试”按原请求核对；核对前不要发起新请求。', {
          uncertain: true, error: true,
        })
      }
      const receipt = buildSuccessReceipt(draft, value, id, this.now())
      this.pending = null
      this.last = receipt
      this.persistQuiet()
      return this.respond(receipt.message, { items: receipt.items, result: receipt })
    } catch (error) {
      const info = describeError(error)
      const uncertain = wasUnknown || info.resultUncertain || info.status === null || info.status === 408 || info.status >= 500
      if (uncertain) {
        draft.phase = 'UNKNOWN'
        this.pending = draft
        this.persistQuiet()
        const lead = wasUnknown ? '重试后仍无法确认原操作结果' : '写入结果暂不能确认'
        return this.respond(`${lead}：${info.message}。原参数与请求编号已保留，请输入“重试”或点击“重试原操作”按原请求核对；核对前不能修改参数、取消或重复发起新请求。`, {
          uncertain: true, error: true,
        })
      }
      const errorData = sanitizeErrorData(info.data)
      const receipt: AssistantReceipt = {
        kind: draft.kind, action: draft.action, outcome: 'rejected', title: '原服务拒绝此操作', message: info.message,
        items: errorData.items.length ? errorData.items : undefined, errorData: errorData.record, at: new Date(this.now()).toISOString(),
      }
      this.pending = null
      this.last = receipt
      this.persistQuiet()
      return this.respond(`原服务拒绝此操作：${info.message}`, { error: true, items: receipt.items, result: receipt })
    }
  }

  private async dispatchWrite(draft: AssistantDraft): Promise<unknown> {
    const args = draft.args as Record<string, unknown>
    const key = String(draft.key)
    if (draft.kind === 'seat') {
      return this.gateway.submitSeat({
        seatId: String(args.seatId), usageDate: String(args.usageDate), startAt: String(args.startAt), endAt: String(args.endAt),
      }, key)
    }
    if (draft.kind === 'reservation-cancel') {
      return this.gateway.cancelReservation(String(args.id))
    }
    if (draft.kind === 'classroom') {
      return this.gateway.submitClassroom({
        roomId: String(args.roomId), startAt: String(args.startAt), endAt: String(args.endAt),
        purpose: typeof args.purpose === 'string' ? args.purpose : '',
      }, key)
    }
    if (draft.kind === 'repair') {
      return this.gateway.submitRepair({
        roomId: String(args.roomId), title: String(args.title), description: String(args.description),
      }, key)
    }
    if (draft.kind === 'classroom-action') {
      return this.gateway.submitClassroomAction(String(args.id), String(args.action) as ApplicationAction, typeof args.comment === 'string' ? args.comment : '')
    }
    const action = String(args.action) as RepairAction
    if (action === 'assignment') {
      return this.gateway.submitRepairAction(String(args.id), action, { assigneeAccountId: String(args.assigneeAccountId) })
    }
    if (action === 'evaluation') {
      return this.gateway.submitRepairAction(String(args.id), action, { rating: Number(args.rating), comment: typeof args.comment === 'string' ? args.comment : '' })
    }
    return this.gateway.submitRepairAction(String(args.id), action)
  }

  private async handleReservationList(which: 'history' | 'upcoming'): Promise<AssistantReply> {
    try {
      const page = which === 'history' ? await this.gateway.history() : await this.gateway.upcoming()
      const rows = page && Array.isArray(page.items) ? page.items : []
      const total = page && typeof page.total === 'number' ? page.total : rows.length
      const label = which === 'history' ? '历史预约' : '当前预约'
      if (!rows.length) return this.respond(which === 'history' ? '没有查询到你的历史预约记录。' : '当前没有查询到你的预约记录。')
      const items = rows.map((row) => reservationItem(row))
      const suffix = total > items.length ? `（这里显示前 ${items.length} 条，更多请到「我的预约」查看）` : ''
      return this.respond(`${label}共 ${total} 条${suffix}：`, { items })
    } catch (error) {
      return this.failure(error)
    }
  }

  private async handleReservationDetail(parsed: AssistantInterpretation): Promise<AssistantReply> {
    const id = parsed.fields?.id
    if (!id) return this.respond('请提供要查询的预约编号（例如 123）。')
    try {
      const row = await this.gateway.reservation(id)
      const statusText = reservationStatus(String(row.status))
      return this.respond(`预约 ${row.id}：${row.roomName} · ${row.seatCode}，状态 ${statusText}，时段 ${beijingTime(row.startAt)} → ${beijingTime(row.endAt)}。`, {
        items: [reservationItem(row)],
      })
    } catch (error) {
      return this.failure(error)
    }
  }

  private async handleApplicationList(parsed: AssistantInterpretation): Promise<AssistantReply> {
    const scope: ApplicationScope = parsed.scope === 'review' ? 'review' : 'mine'
    try {
      const page = await this.gateway.applications(scope)
      const rows = page && Array.isArray(page.items) ? page.items : []
      const total = page && typeof page.total === 'number' ? page.total : rows.length
      const label = APPLICATION_SCOPE_LABELS[scope]
      if (!rows.length) return this.respond(scope === 'review' ? '审批范围内暂无整教室申请。' : '你还没有整教室申请记录。')
      const items = rows.map((row) => applicationItem(row))
      const suffix = total > items.length ? `（这里显示前 ${items.length} 条，更多请到对应页面查看）` : ''
      return this.respond(`${label}共 ${total} 条${suffix}：`, { items })
    } catch (error) {
      return this.failure(error)
    }
  }

  private async handleApplicationDetail(parsed: AssistantInterpretation): Promise<AssistantReply> {
    const id = parsed.fields?.id
    if (!id) return this.respond('请提供要查询的整教室申请编号（例如 M2-...）。')
    try {
      const row = await this.gateway.application(id)
      const statusText = statusLabel(appStatusMap, row.status)
      const sync = row.syncStatus === 'PENDING' ? '，占用结果待核对' : ''
      const room = row.roomName || `教室 ${row.roomId}`
      return this.respond(`整教室申请 ${row.id}：${room}，状态 ${statusText}${sync}，时段 ${beijingTime(row.startAt)} → ${beijingTime(row.endAt)}，用途：${row.purpose || '未填写'}。`, {
        items: [applicationItem(row)],
      })
    } catch (error) {
      return this.failure(error)
    }
  }

  private async handleEligibleClassrooms(parsed: AssistantInterpretation): Promise<AssistantReply> {
    try {
      const result = await this.gateway.eligibleClassrooms()
      const rooms = Array.isArray(result) ? result : []
      if (!rooms.length) return this.respond('当前账号没有可申请的整间教室；请核对借用资格或联系管理员。')
      const fields = parsed.fields || {}
      const hasLocation = hasLocationCondition(fields)
      const locationText = locationConditionText(fields)
      const scopedRooms = hasLocation
        ? rooms.filter((room) => roomMatchesLocation(room, fields.campus, fields.building, fields.floor))
        : rooms
      if (hasLocation && !scopedRooms.length) {
        return this.respond(`当前可申请整间教室中没有位于${locationText}的教室，请核对校区、楼宇或楼层名称，或说明要调整或清除的位置条件。`, { error: true })
      }
      const items = scopedRooms.slice(0, 20).map((room) => ({
        id: room.id, title: roomLabel(room),
        detail: roomDetailWithLocation(room, `房间编号 ${room.id} · 开放 ${String(room.openHour).padStart(2, '0')}:00-${String(room.closeHour).padStart(2, '0')}:00`),
      }))
      if (hasLocation) return this.respond(`位于${locationText}的可申请整间教室共 ${scopedRooms.length} 间：`, { items })
      return this.respond(`当前可申请整间教室共 ${rooms.length} 间：`, { items })
    } catch (error) {
      return this.failure(error)
    }
  }

  private async handleRepairList(parsed: AssistantInterpretation): Promise<AssistantReply> {
    const scope: RepairScope = parsed.scope && REPAIR_SCOPES.has(parsed.scope) ? parsed.scope as RepairScope : 'mine'
    try {
      const page = await this.gateway.repairs(scope)
      const rows = page && Array.isArray(page.items) ? page.items : []
      const total = page && typeof page.total === 'number' ? page.total : rows.length
      const label = REPAIR_SCOPE_LABELS[scope]
      if (!rows.length) return this.respond(`没有查询到${label}。`)
      const items = rows.map((row) => repairItem(row))
      const suffix = total > items.length ? `（这里显示前 ${items.length} 条，更多请到报修页面查看）` : ''
      return this.respond(`${label}共 ${total} 条${suffix}：`, { items })
    } catch (error) {
      return this.failure(error)
    }
  }

  private async handleRepairDetail(parsed: AssistantInterpretation): Promise<AssistantReply> {
    const id = parsed.fields?.id
    if (!id) return this.respond('请提供要查询的维修工单编号（例如 M3-...）。')
    try {
      const row = await this.gateway.repair(id)
      const statusText = statusLabel(repairStatusMap, row.status)
      const sync = row.syncStatus === 'PENDING' ? '，同步待确认' : row.syncStatus === 'REJECTED' ? '，同步被拒绝' : ''
      const assignee = row.assigneeName ? `，维修员：${row.assigneeName}` : ''
      const syncNote = row.lastSyncError ? `；同步说明：${row.lastSyncError}` : ''
      return this.respond(`维修工单 ${row.id}：${row.title}，状态 ${statusText}${sync}${assignee}，房间 ${row.roomId}${syncNote}。`, {
        items: [repairItem(row)],
      })
    } catch (error) {
      return this.failure(error)
    }
  }

  private async handleAssignees(parsed: AssistantInterpretation): Promise<AssistantReply> {
    const roomId = parsed.fields?.roomId
    if (!roomId) return this.respond('请提供要查询可派维修员的教室编号，例如“房间12可派维修员”。')
    try {
      const page = await this.gateway.assignees(roomId)
      const rows = page && Array.isArray(page.items) ? page.items : []
      const total = page && typeof page.total === 'number' ? page.total : rows.length
      if (!rows.length) return this.respond(`教室 ${roomId} 当前没有可派维修员。`)
      const items = rows.map((row) => ({ id: row.accountId, title: `${row.name}（账号 ${row.accountId}）`, detail: `可派维修员 · 账号 ${row.accountId}` }))
      return this.respond(`教室 ${roomId} 当前可派维修员共 ${total} 人：`, { items })
    } catch (error) {
      return this.failure(error)
    }
  }
}

function reservationItem(row: Reservation): AssistantDisplayItem {
  const statusText = reservationStatus(String(row.status))
  return {
    id: row.id,
    title: `${row.roomName || '教室'} · ${row.seatCode || '座位'}`,
    detail: `${statusText} · ${beijingTime(row.startAt)} → ${beijingTime(row.endAt)} · 编号 ${row.id}`,
    badge: statusText,
  }
}

function applicationItem(row: { id: string; roomId: string; roomName?: string | null; purpose?: string | null; status: string; syncStatus?: string; startAt: string; endAt: string; applicantName?: string }): AssistantDisplayItem {
  const statusText = statusLabel(appStatusMap, row.status)
  const sync = row.syncStatus === 'PENDING' ? '（占用待核对）' : ''
  const purpose = row.purpose ? ` · ${row.purpose}` : ''
  return {
    id: row.id,
    title: `${row.roomName || `教室 ${row.roomId}`}${purpose}`,
    detail: `${statusText}${sync} · ${beijingTime(row.startAt)} → ${beijingTime(row.endAt)} · 编号 ${row.id}${row.applicantName ? ` · 申请人 ${row.applicantName}` : ''}`,
    badge: statusText,
  }
}

function repairItem(row: RepairOrder): AssistantDisplayItem {
  const statusText = statusLabel(repairStatusMap, row.status)
  const sync = row.syncStatus === 'PENDING' ? ' · 同步待确认' : row.syncStatus === 'REJECTED' ? ' · 同步被拒绝' : ''
  const assignee = row.assigneeName ? ` · 维修员 ${row.assigneeName}` : ''
  const created = row.createdAt ? ` · ${beijingTime(row.createdAt)}` : ''
  return {
    id: row.id,
    title: `${row.title || '维修工单'} · 房间 ${row.roomId}`,
    detail: `${statusText}${sync}${assignee} · 编号 ${row.id}${created}`,
    badge: statusText,
  }
}
