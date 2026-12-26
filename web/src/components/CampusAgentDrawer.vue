<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { CSSProperties } from 'vue'
import { useSessionStore } from '@/stores/session'
import { createAssistantGateway } from '@/api/assistant'
import { AssistantEngine, draftKindLabel, draftPreview, visibleChoices } from '@/utils/assistant'
import SeatMapCanvas from '@/components/SeatMapCanvas.vue'
import type { AssistantDisplayItem, AssistantDraft, AssistantReceipt } from '@/types/assistant'

interface AgentMessage {
  id: number
  role: 'user' | 'assistant'
  text: string
  items?: AssistantDisplayItem[]
  error?: boolean
  uncertain?: boolean
  result?: AssistantReceipt | null
}

const session = useSessionStore()
const open = ref(false)
const busy = ref(false)
const input = ref('')
const messages = ref<AgentMessage[]>([])
const pending = ref<AssistantDraft | null>(null)
const draftExpanded = ref(true)
const seatMapExpanded = ref(true)
const lastResult = ref<AssistantReceipt | null>(null)
const toggleButton = ref<HTMLButtonElement | null>(null)
const inputElement = ref<HTMLTextAreaElement | null>(null)
const listElement = ref<HTMLElement | null>(null)
const panelElement = ref<HTMLElement | null>(null)
const resizeHandle = ref<HTMLElement | null>(null)
const AGENT_WIDTH_KEY = 'campus-agent:panel-width'
const PANEL_DEFAULT_WIDTH = 440
const PANEL_MIN_WIDTH = 360
const panelWidth = ref(PANEL_DEFAULT_WIDTH)
const viewportWidth = ref(typeof window === 'undefined' ? 1024 : window.innerWidth)
const resizing = ref(false)
let engine: AssistantEngine | null = null
let messageSeq = 0
let previousBodyOverflow = ''
let dragPointerId: number | null = null
let dragStartX = 0
let dragStartWidth = 0

const panelMaxWidth = computed(() => Math.max(0, Math.floor(viewportWidth.value * 2 / 3)))
const panelMinWidth = computed(() => Math.min(PANEL_MIN_WIDTH, panelMaxWidth.value))
const effectivePanelWidth = computed(() => clampPanelWidth(panelWidth.value))
const panelStyle = computed<CSSProperties>(() => ({ '--agent-panel-width': `${effectivePanelWidth.value}px` }))

const role = computed<'STUDENT' | 'ADMIN'>(() => session.identity?.accountType === 'ADMIN' ? 'ADMIN' : 'STUDENT')
const roleLabel = computed(() => role.value === 'ADMIN' ? '管理员' : '学生')
const who = computed(() => session.identity?.name || session.identity?.loginName || '')
const locked = computed(() => pending.value?.phase === 'UNKNOWN')
const previewLines = computed(() => pending.value ? draftPreview(pending.value) : [])
const pendingSummary = computed(() => previewLines.value.filter((line) => !line.startsWith('业务：')).join(' · '))
const seatMap = computed(() => pending.value?.seatMap ?? null)
const candidateChoices = computed(() => seatMap.value ? [] : visibleChoices(pending.value))
const seatMapSummary = computed(() => {
  const map = seatMap.value
  if (!map) return ''
  const two = (value: number) => String(value).padStart(2, '0')
  const parts = [`${map.usageDate} ${two(map.startHour)}:00-${two(map.endHour)}:00`]
  if (typeof map.hasPower === 'boolean') parts.push(map.hasPower ? '有插座' : '无插座')
  parts.push(`${map.seats.filter((seat) => seat.availability === 'FREE').length} 席可约`)
  return parts.join(' · ')
})
const showQuickPrompts = computed(() => !locked.value && !(pending.value?.choices && pending.value.choices.length > 0))
watch(() => pending.value?.phase ?? null, (phase) => {
  draftExpanded.value = phase !== 'COLLECTING'
}, { immediate: true })
watch(() => seatMap.value ? `${seatMap.value.roomId}|${seatMap.value.usageDate}|${seatMap.value.startHour}|${seatMap.value.endHour}|${seatMap.value.hasPower ?? ''}` : '', () => {
  seatMapExpanded.value = true
})
const pendingTitle = computed(() => {
  const draft = pending.value
  if (!draft) return ''
  const label = draftKindLabel(draft)
  if (draft.phase === 'UNKNOWN') return `待核对：${label}`
  if (draft.phase === 'READY') return `待确认：${label}`
  return `正在补充：${label}`
})
const pendingPhaseLabel = computed(() => {
  const phase = pending.value?.phase
  if (phase === 'UNKNOWN') return '结果未知'
  if (phase === 'READY') return '待确认'
  return '填写中'
})
const inputPlaceholder = computed(() => {
  if (locked.value) return '写入结果待核对，输入已锁定；请点击上方“重试原操作”'
  if (pending.value?.phase === 'READY') return '如需修改请直接说明，例如“改成明天10到12点”'
  return '用自然语言描述，例如“查明天9到11点有插座的座位”或“取消预约 123”'
})
const quickPrompts = computed(() => role.value === 'ADMIN'
  ? ['查维修待办', '查升级工单', '查待审批整教室申请', '帮助']
  : ['查明天9到11点有插座的座位', '取消我的预约', '查我的预约', '查可借整间教室', '帮助'])

function clampPanelWidth(value: number) {
  const max = panelMaxWidth.value
  const min = panelMinWidth.value
  if (!Number.isFinite(value)) return Math.min(PANEL_DEFAULT_WIDTH, max)
  return Math.round(Math.min(Math.max(value, min), max))
}

function setPanelWidth(value: number) {
  panelWidth.value = clampPanelWidth(value)
}

function persistPanelWidth() {
  try { window.localStorage.setItem(AGENT_WIDTH_KEY, String(panelWidth.value)) } catch { /* storage optional */ }
}

function loadPanelWidth() {
  viewportWidth.value = window.innerWidth
  try {
    const raw = window.localStorage.getItem(AGENT_WIDTH_KEY)
    const parsed = raw ? Number(raw) : NaN
    if (Number.isFinite(parsed) && parsed > 0) setPanelWidth(parsed)
  } catch { /* storage optional */ }
}

function beginResize(event: PointerEvent) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  event.preventDefault()
  dragPointerId = event.pointerId
  dragStartX = event.clientX
  dragStartWidth = effectivePanelWidth.value
  resizing.value = true
  window.addEventListener('pointermove', moveResize)
  window.addEventListener('pointerup', endResize)
  window.addEventListener('pointercancel', endResize)
  try { resizeHandle.value?.setPointerCapture(event.pointerId) } catch { /* rely on window listeners */ }
}

function moveResize(event: PointerEvent) {
  if (!resizing.value || event.pointerId !== dragPointerId) return
  event.preventDefault()
  setPanelWidth(dragStartWidth + (dragStartX - event.clientX))
}

function endResize(event?: PointerEvent) {
  if (!resizing.value) return
  if (event && dragPointerId !== null && event.pointerId !== dragPointerId) return
  const pointerId = dragPointerId
  dragPointerId = null
  resizing.value = false
  window.removeEventListener('pointermove', moveResize)
  window.removeEventListener('pointerup', endResize)
  window.removeEventListener('pointercancel', endResize)
  if (pointerId !== null) {
    try { resizeHandle.value?.releasePointerCapture(pointerId) } catch { /* capture optional */ }
  }
  persistPanelWidth()
}

function resetPanelWidth() {
  setPanelWidth(PANEL_DEFAULT_WIDTH)
  persistPanelWidth()
}

function onResizeKeydown(event: KeyboardEvent) {
  const step = event.shiftKey ? 64 : 16
  let next: number
  switch (event.key) {
    case 'ArrowLeft': next = effectivePanelWidth.value + step; break
    case 'ArrowRight': next = effectivePanelWidth.value - step; break
    case 'Home': next = panelMinWidth.value; break
    case 'End': next = panelMaxWidth.value; break
    case 'Enter': next = PANEL_DEFAULT_WIDTH; break
    default: return
  }
  event.preventDefault()
  setPanelWidth(next)
  persistPanelWidth()
}

function onViewportResize() {
  viewportWidth.value = window.innerWidth
}

function scrollToLatest() {
  void nextTick(() => {
    const list = listElement.value
    if (!list) return
    const latest = messages.value.length ? messages.value[messages.value.length - 1] : null
    if (latest && latest.role === 'assistant' && latest.items && latest.items.length) {
      const rows = list.querySelectorAll<HTMLElement>('.agent-row.assistant')
      const row = rows[rows.length - 1]
      if (row) {
        const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop - 12
        list.scrollTop = Math.max(0, top)
        return
      }
    }
    list.scrollTop = list.scrollHeight
  })
}

function pushAssistant(text: string, items?: AssistantDisplayItem[], extra: { error?: boolean; uncertain?: boolean; result?: AssistantReceipt | null } = {}) {
  messages.value.push({
    id: ++messageSeq, role: 'assistant', text,
    items: items && items.length ? items : undefined,
    error: extra.error, uncertain: extra.uncertain, result: extra.result,
  })
  scrollToLatest()
}

function pushUser(text: string) {
  messages.value.push({ id: ++messageSeq, role: 'user', text })
  scrollToLatest()
}

function setupEngine() {
  const identity = session.identity
  if (!identity) return
  let storage: Storage | null = null
  try { storage = window.sessionStorage } catch { storage = null }
  const key = `campus-agent:v1:${window.location.origin}:${identity.accountType}:${identity.accountId}:${identity.loginName}`
  engine = new AssistantEngine({
    gateway: createAssistantGateway(),
    storage,
    storageKey: key,
    accountType: identity.accountType,
    displayName: identity.name || identity.loginName,
  })
  const restored = engine.restore()
  pending.value = engine.currentPending()
  lastResult.value = engine.currentResult()
  pushAssistant(`我是校园${roleLabel.value}助手。可以用自然语言查询和办理已开放的业务，所有写操作都会先展示确认卡片，只有你核对并确认后才会提交。`)
  if (restored) {
    const draft = pending.value
    if (draft?.phase === 'UNKNOWN') {
      pushAssistant('检测到上次有一笔写入结果尚未确认，已按原参数与请求编号恢复。请点击“重试原操作”按原请求核对；核对前不能修改参数或发起新操作。', undefined, { uncertain: true })
    } else if (draft?.phase === 'READY') {
      pushAssistant('已恢复上次待确认的草稿，请核对下方内容后点击“确认提交”或输入“确认”。')
    } else if (draft) {
      pushAssistant('已恢复上次尚未完成的草稿，请继续补充信息，或点击“放弃草稿”。')
    } else if (lastResult.value) {
      pushAssistant('已恢复上次操作的回执，重复确认不会创建新的请求。')
    }
  }
}

function openDrawer() {
  if (open.value) return
  open.value = true
  previousBodyOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  void nextTick(() => {
    scrollToLatest()
    if (!locked.value) inputElement.value?.focus()
    else panelElement.value?.focus()
  })
}

function closeDrawer() {
  if (!open.value) return
  endResize()
  open.value = false
  document.body.style.overflow = previousBodyOverflow
  void nextTick(() => toggleButton.value?.focus())
}

function onKeydown(event: KeyboardEvent) {
  if (!open.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    closeDrawer()
    return
  }
  if (event.key === 'Tab') {
    const panel = panelElement.value
    if (!panel) return
    const focusable = Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'))
      .filter((element) => element.offsetParent !== null)
    if (!focusable.length) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = document.activeElement
    if (event.shiftKey && (active === first || active === panel || !panel.contains(active))) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (active === last || active === panel || !panel.contains(active))) {
      event.preventDefault()
      first.focus()
    }
  }
}

function applyReply(reply: { pending: AssistantDraft | null; text: string; items?: AssistantDisplayItem[]; error?: boolean; uncertain?: boolean; result?: AssistantReceipt | null }) {
  pending.value = reply.pending
  lastResult.value = engine ? engine.currentResult() : lastResult.value
  pushAssistant(reply.text, reply.items, { error: reply.error, uncertain: reply.uncertain, result: reply.result })
}

async function send(raw?: string, displayText?: string) {
  if (busy.value || !engine) return
  const text = typeof raw === 'string' ? raw.trim() : input.value.trim()
  if (!text) return
  input.value = ''
  pushUser(displayText || text)
  busy.value = true
  try {
    const reply = await engine.say(text)
    applyReply(reply)
  } catch {
    pushAssistant('助手处理时出现意外错误，请稍后重试。', undefined, { error: true })
  } finally {
    busy.value = false
    scrollToLatest()
    void nextTick(() => {
      if (!locked.value) inputElement.value?.focus()
    })
  }
}

async function clearConversation() {
  if (busy.value || !engine || locked.value) return
  busy.value = true
  try {
    const reply = engine.reset()
    applyReply(reply)
  } finally {
    busy.value = false
    void nextTick(() => inputElement.value?.focus())
  }
}

function usePrompt(prompt: string) {
  if (busy.value || locked.value) return
  input.value = prompt
  void nextTick(() => inputElement.value?.focus())
}

function chooseCandidate(index: number) {
  if (busy.value || locked.value) return
  void send(`选第${index + 1}个`)
}

function chooseSeat(seatId: string) {
  if (busy.value || locked.value) return
  const target = seatMap.value?.seats.find((seat) => seat.id === seatId)
  if (!target) return
  void send(`选座位编号 ${target.id}`, `选择座位 ${target.seatCode || target.id}`)
}

function onInputKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault()
    void send()
  }
}

onMounted(() => {
  setupEngine()
  loadPanelWidth()
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', onViewportResize)
})

onBeforeUnmount(() => {
  endResize()
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', onViewportResize)
  if (open.value) document.body.style.overflow = previousBodyOverflow
})
</script>

<template>
  <Teleport to="body">
    <button ref="toggleButton" class="agent-fab" type="button" aria-haspopup="dialog" aria-controls="campus-agent-panel"
      :aria-expanded="open" @click="openDrawer">
      <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">
        <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v7A2.5 2.5 0 0 1 17.5 15H11l-4.5 3.5V15H6.5A2.5 2.5 0 0 1 4 12.5v-7Z"/>
        <path d="M8 8h8M8 11h5"/>
      </svg>
      <span>校园助手</span>
    </button>
    <div v-if="open" class="agent-overlay" :class="{ resizing }" @mousedown.self="closeDrawer">
      <section id="campus-agent-panel" ref="panelElement" class="agent-panel" :class="{ resizing }" :style="panelStyle"
        role="dialog" aria-modal="true" aria-labelledby="campus-agent-title" tabindex="-1">
        <div ref="resizeHandle" class="agent-resize" role="separator" aria-orientation="vertical"
          aria-label="调整校园助手宽度" title="拖动调整宽度，双击恢复默认"
          :aria-valuemin="panelMinWidth" :aria-valuenow="effectivePanelWidth" :aria-valuemax="panelMaxWidth"
          :aria-valuetext="`面板宽度 ${effectivePanelWidth} 像素`" tabindex="0"
          @pointerdown="beginResize" @lostpointercapture="endResize" @dblclick="resetPanelWidth" @keydown="onResizeKeydown" />
        <header class="agent-head">
          <div class="agent-head-title">
            <h2 id="campus-agent-title">校园助手</h2>
            <p>{{ roleLabel }}<template v-if="who"> · {{ who }}</template> · 大模型解析，确认后提交</p>
          </div>
          <div class="agent-head-actions">
            <button type="button" class="agent-head-btn" :disabled="busy || locked" aria-label="清空本地对话与草稿"
              title="仅清空本地对话与草稿，不撤销已提交业务" @click="clearConversation">清空</button>
            <button type="button" class="agent-head-btn agent-close" aria-label="关闭校园助手" @click="closeDrawer">关闭</button>
          </div>
        </header>
        <div ref="listElement" class="agent-messages" role="log" aria-live="polite" aria-relevant="additions">
          <div v-for="message in messages" :key="message.id" class="agent-row" :class="message.role">
            <div class="agent-bubble" :class="{
              assistant: message.role === 'assistant', user: message.role === 'user',
              error: message.error, uncertain: message.uncertain,
              'result-success': message.result?.outcome === 'success', 'result-rejected': message.result?.outcome === 'rejected',
            }">
              <p class="agent-text">{{ message.text }}</p>
              <ul v-if="message.items?.length" class="agent-items">
                <li v-for="(item, index) in message.items" :key="item.id || index" class="agent-item">
                  <div class="agent-item-head">
                    <span class="agent-item-title">{{ item.title }}</span>
                    <span v-if="item.badge" class="agent-badge">{{ item.badge }}</span>
                  </div>
                  <span v-if="item.detail" class="agent-item-detail">{{ item.detail }}</span>
                </li>
              </ul>
            </div>
          </div>
        </div>
        <section v-if="candidateChoices.length" class="agent-choices" aria-label="可选择的候选项">
          <div class="agent-panel-heading">
            <strong>候选项</strong>
            <span>点击选择，或回复序号（如“选1”）</span>
          </div>
          <div class="agent-choice-list">
            <button v-for="(choice, index) in candidateChoices" :key="`${choice.value}-${index}`" type="button"
              class="agent-choice" :disabled="busy || locked" @click="chooseCandidate(index)">
              <span class="agent-choice-index">{{ index + 1 }}</span>
              <span class="agent-choice-body">
                <span class="agent-choice-label">{{ choice.label }}</span>
                <span v-if="choice.detail" class="agent-choice-detail">{{ choice.detail }}</span>
              </span>
            </button>
          </div>
        </section>
        <section v-if="seatMap" class="agent-seatmap-panel" aria-label="教室座位图">
          <div class="agent-seatmap-head">
            <div class="agent-seatmap-title">
              <strong>座位图 · {{ seatMap.roomName }}</strong>
              <span v-if="seatMap.location">{{ seatMap.location }}</span>
            </div>
            <div class="agent-seatmap-meta">
              <span>{{ seatMapSummary }}</span>
              <button type="button" class="agent-pending-toggle" :aria-expanded="seatMapExpanded"
                @click="seatMapExpanded = !seatMapExpanded">{{ seatMapExpanded ? '收起' : '展开' }}</button>
            </div>
          </div>
          <div v-if="seatMapExpanded" class="agent-seatmap">
            <div class="prototype-ui agent-seatmap-scope">
              <SeatMapCanvas :seats="seatMap.seats" :selected-id="pending?.fields.seatId || ''"
                :busy="busy || locked" @select="chooseSeat" />
            </div>
          </div>
        </section>
        <section v-if="pending" class="agent-pending" :class="{ ready: pending.phase === 'READY', unknown: pending.phase === 'UNKNOWN', collapsed: !draftExpanded }"
          aria-label="当前操作草稿">
          <div class="agent-pending-head">
            <strong>{{ pendingTitle }}</strong>
            <div class="agent-pending-head-right">
              <span class="agent-phase">{{ pendingPhaseLabel }}</span>
              <button v-if="pending.phase !== 'UNKNOWN'" type="button" class="agent-pending-toggle"
                :aria-expanded="draftExpanded" @click="draftExpanded = !draftExpanded">{{ draftExpanded ? '收起' : '展开' }}</button>
            </div>
          </div>
          <p v-if="!draftExpanded" class="agent-pending-summary" :title="pendingSummary">{{ pendingSummary || '尚未填写字段' }}</p>
          <template v-else>
            <p v-if="pending.phase === 'UNKNOWN'" class="agent-warning" role="alert">写入结果待核对：请勿修改参数或重新发起操作，只能按原请求与原参数核对重试。</p>
            <p v-else-if="pending.phase === 'READY'" class="agent-pending-note">以下操作尚未提交。核对无误后点击“确认提交”，或直接输入修改要求。</p>
            <p v-else class="agent-pending-note">草稿尚未完整，请继续补充信息；也可以点击“放弃草稿”。</p>
            <ul class="agent-preview">
              <li v-for="(line, index) in previewLines" :key="index">{{ line }}</li>
            </ul>
          </template>
          <div class="agent-pending-actions">
            <template v-if="pending.phase === 'READY'">
              <button type="button" class="agent-btn primary" :disabled="busy" @click="send('确认')">确认提交</button>
              <button type="button" class="agent-btn" :disabled="busy" @click="send('取消')">取消</button>
            </template>
            <template v-else-if="pending.phase === 'UNKNOWN'">
              <button type="button" class="agent-btn warning" :disabled="busy" @click="send('重试')">{{ busy ? '核对中…' : '重试原操作' }}</button>
            </template>
            <template v-else>
              <button type="button" class="agent-btn" :disabled="busy" @click="send('取消')">放弃草稿</button>
            </template>
          </div>
        </section>
        <div v-if="showQuickPrompts" class="agent-quick">
          <button v-for="prompt in quickPrompts" :key="prompt" type="button" class="agent-chip" :disabled="busy"
            :title="`填入输入框：${prompt}`" @click="usePrompt(prompt)">{{ prompt }}</button>
        </div>
        <form class="agent-composer" @submit.prevent="send()">
          <label class="agent-sr-only" for="campus-agent-input">输入给校园助手的消息</label>
          <textarea id="campus-agent-input" ref="inputElement" v-model="input" :maxlength="2500" :disabled="busy || locked"
            :placeholder="inputPlaceholder" rows="2" @keydown="onInputKeydown" />
          <div class="agent-composer-foot">
            <span class="agent-hint">{{ locked ? '核对完成前输入已锁定' : busy ? '正在处理…' : 'Enter 发送 · Shift+Enter 换行' }}</span>
            <button type="submit" class="agent-btn primary" :disabled="busy || locked || !input.trim()">{{ busy ? '处理中…' : '发送' }}</button>
          </div>
        </form>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.agent-fab {
  position: fixed;
  right: max(24px, env(safe-area-inset-right));
  bottom: max(24px, env(safe-area-inset-bottom));
  z-index: 50;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 46px;
  padding: 0 18px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 999px;
  background: var(--app-brand, #184e7e);
  color: #fff;
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.01em;
  box-shadow: var(--app-shadow-md, 0 10px 24px rgba(17, 45, 74, 0.18));
  cursor: pointer;
  transition: background-color 0.18s var(--app-ease, ease), transform 0.18s var(--app-ease, ease);
}
.agent-fab:hover { background: var(--app-brand-hover, #123d65); }
.agent-fab:active { transform: translateY(1px); }
.agent-fab:focus-visible { outline: 3px solid var(--app-focus, #256ba6); outline-offset: 3px; }

.agent-overlay {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  justify-content: flex-end;
  background: rgba(13, 35, 58, 0.34);
}
.agent-overlay.resizing { cursor: col-resize; user-select: none; }

.agent-panel {
  position: relative;
  box-sizing: border-box;
  width: min(var(--agent-panel-width, 440px), 66.6667vw);
  height: 100%;
  max-height: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--app-surface, #fff);
  color: var(--app-text, #1b2a3a);
  font-family: var(--app-sans, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif);
  box-shadow: -12px 0 32px rgba(13, 35, 58, 0.18);
  animation: agent-slide-in 0.22s var(--app-ease, ease);
}
.agent-panel *, .agent-panel *::before, .agent-panel *::after { box-sizing: border-box; }
.agent-panel:focus { outline: none; }
.agent-panel.resizing { user-select: none; }
.agent-resize {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  z-index: 5;
  width: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: col-resize;
  touch-action: none;
  outline: none;
}
.agent-resize::before {
  content: '';
  width: 3px;
  height: 44px;
  border-radius: 999px;
  background: rgba(17, 45, 74, 0.18);
  transition: background-color 0.16s var(--app-ease, ease), height 0.16s var(--app-ease, ease);
}
.agent-resize:hover::before, .agent-resize:focus-visible::before, .agent-panel.resizing .agent-resize::before {
  height: 64px;
  background: var(--app-brand, #184e7e);
}
.agent-resize:focus-visible { box-shadow: inset 2px 0 0 var(--app-focus, #256ba6); }
@keyframes agent-slide-in {
  from { transform: translateX(24px); opacity: 0.6; }
  to { transform: translateX(0); opacity: 1; }
}

.agent-head {
  flex: 0 0 auto;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 18px 14px;
  background: var(--app-nav, #112d4a);
  color: #fff;
}
.agent-head-title { min-width: 0; }
.agent-head-title h2 { margin: 0; font-family: var(--app-serif, Georgia, 'Noto Serif SC', serif); font-size: 18px; font-weight: 600; letter-spacing: 0.02em; }
.agent-head-title p { margin: 4px 0 0; font-size: 12px; line-height: 1.5; color: rgba(255, 255, 255, 0.72); overflow-wrap: anywhere; }
.agent-head-actions { flex: 0 0 auto; display: flex; gap: 6px; }
.agent-head-btn {
  min-height: 32px;
  padding: 4px 10px;
  border: 1px solid rgba(255, 255, 255, 0.28);
  border-radius: 6px;
  background: transparent;
  color: #fff;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background-color 0.16s var(--app-ease, ease), border-color 0.16s var(--app-ease, ease);
}
.agent-head-btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.12); }
.agent-head-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.agent-head-btn:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }

.agent-messages {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  background: var(--app-workspace, #f4f7fa);
}
.agent-row { display: flex; }
.agent-row.user { justify-content: flex-end; }
.agent-row.assistant { justify-content: flex-start; }
.agent-bubble {
  max-width: 92%;
  padding: 10px 12px;
  border: 1px solid var(--app-border, #dfe6ee);
  border-radius: 12px;
  font-size: 14px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.agent-bubble.assistant { background: #fff; border-bottom-left-radius: 4px; }
.agent-bubble.user { background: var(--app-brand, #184e7e); border-color: var(--app-brand, #184e7e); color: #fff; border-bottom-right-radius: 4px; }
.agent-bubble.error { border-color: #e0b4ae; background: #fdf6f5; }
.agent-bubble.uncertain { border-color: #d6a43c; background: #fff9ee; }
.agent-bubble.result-success:not(.user) { border-color: #a9cdb6; }
.agent-bubble.result-rejected:not(.user) { border-color: #e0b4ae; }
.agent-text { margin: 0; white-space: pre-wrap; }

.agent-items { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 6px; }
.agent-item {
  display: grid;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid var(--app-border, #dfe6ee);
  border-radius: 8px;
  background: #fbfdff;
  color: var(--app-text, #1b2a3a);
}
.agent-item-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.agent-item-title { font-size: 13px; font-weight: 600; color: var(--app-nav, #112d4a); overflow-wrap: anywhere; }
.agent-badge {
  flex: 0 0 auto;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--app-brand-soft, #eaf1f8);
  color: var(--app-brand, #184e7e);
  font-size: 11px;
  line-height: 1.5;
}
.agent-item-detail { font-size: 12px; line-height: 1.55; color: var(--app-muted, #5c6b7c); overflow-wrap: anywhere; }

.agent-pending {
  flex: 0 0 auto;
  max-height: 38vh;
  overflow-y: auto;
  padding: 12px 16px;
  border-top: 1px solid var(--app-border, #dfe6ee);
  background: #fff;
  box-shadow: 0 -4px 12px rgba(17, 45, 74, 0.04);
}
.agent-choices, .agent-seatmap-panel {
  flex: 0 0 auto;
  padding: 10px 16px;
  border-top: 1px solid var(--app-border, #dfe6ee);
  background: #fff;
}
.agent-choices { flex: 0 1 auto; max-height: 20vh; min-height: 0; overflow-y: auto; }
.agent-seatmap-panel { flex: 0 1 auto; max-height: 32vh; min-height: 140px; overflow-y: auto; }
.agent-panel-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.agent-panel-heading strong { font-size: 13px; color: var(--app-nav, #112d4a); }
.agent-panel-heading span { font-size: 11px; color: var(--app-muted, #5c6b7c); }
.agent-choice-list { display: grid; gap: 6px; }
.agent-choice {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  padding: 7px 9px;
  border: 1px solid var(--app-border, #dfe6ee);
  border-radius: 8px;
  background: #fbfdff;
  color: var(--app-text, #1b2a3a);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.agent-choice:hover:not(:disabled) { border-color: var(--app-brand, #184e7e); background: #f4f9ff; }
.agent-choice:disabled { opacity: 0.55; cursor: not-allowed; }
.agent-choice:focus-visible { outline: 2px solid var(--app-focus, #256ba6); outline-offset: 2px; }
.agent-choice-index {
  flex: 0 0 auto;
  min-width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  background: var(--app-brand-soft, #eaf1f8);
  color: var(--app-brand, #184e7e);
  font-size: 12px;
  font-weight: 600;
}
.agent-choice-body { min-width: 0; display: grid; gap: 2px; }
.agent-choice-label { font-size: 13px; font-weight: 600; color: var(--app-nav, #112d4a); overflow-wrap: anywhere; }
.agent-choice-detail { font-size: 11px; line-height: 1.5; color: var(--app-muted, #5c6b7c); overflow-wrap: anywhere; }
.agent-seatmap-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.agent-seatmap-title { min-width: 0; display: grid; gap: 2px; }
.agent-seatmap-title strong { font-size: 13px; color: var(--app-nav, #112d4a); overflow-wrap: anywhere; }
.agent-seatmap-title span { font-size: 11px; color: var(--app-muted, #5c6b7c); overflow-wrap: anywhere; }
.agent-seatmap-meta { flex: 0 0 auto; display: flex; flex-direction: column; align-items: flex-end; gap: 2px; font-size: 11px; color: var(--app-muted, #5c6b7c); text-align: right; }
.agent-seatmap { border: 1px solid var(--app-border, #dfe6ee); border-radius: 8px; background: #fbfdff; overflow: hidden; }
.agent-seatmap-scope.prototype-ui { padding: 0 8px; background: transparent; color: inherit; font: inherit; }
.agent-seatmap-scope :deep(.seat-map-scroll) { padding: 8px 0 12px; }
.agent-seatmap-scope :deep(.seat-legend) { padding: 8px 6px; font-size: 12px; background: transparent; }
.agent-seatmap-scope :deep(.seat-map-panel) { box-shadow: none; }
.agent-pending.ready { border-top-color: var(--app-brand, #184e7e); background: #f8fbff; }
.agent-pending.unknown { border-top: 2px solid #c58a1a; background: #fffaf0; }
.agent-pending.collapsed { padding-top: 10px; padding-bottom: 10px; }
.agent-pending-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.agent-pending-head strong { font-size: 13px; color: var(--app-nav, #112d4a); }
.agent-pending-head-right { flex: 0 0 auto; display: flex; align-items: center; gap: 6px; }
.agent-pending-toggle { padding: 2px 4px; border: 0; border-radius: 4px; background: transparent; color: var(--app-brand, #184e7e); font: inherit; font-size: 12px; cursor: pointer; }
.agent-pending-toggle:hover { text-decoration: underline; }
.agent-pending-toggle:focus-visible { outline: 2px solid var(--app-focus, #256ba6); outline-offset: 2px; }
.agent-pending-summary { margin: 6px 0 0; overflow: hidden; color: var(--app-muted, #5c6b7c); font-size: 12px; line-height: 1.55; text-overflow: ellipsis; white-space: nowrap; }
.agent-pending.collapsed .agent-pending-actions { margin-top: 8px; }
.agent-phase { padding: 2px 8px; border-radius: 999px; background: var(--app-brand-soft, #eaf1f8); color: var(--app-brand, #184e7e); font-size: 11px; font-weight: 600; }
.agent-pending.unknown .agent-phase { background: #f6e3b8; color: #7a4e00; }
.agent-warning { margin: 8px 0 0; font-size: 13px; font-weight: 600; line-height: 1.55; color: #8a4b00; }
.agent-pending-note { margin: 8px 0 0; font-size: 12px; line-height: 1.55; color: var(--app-muted, #5c6b7c); }
.agent-preview { margin: 8px 0 0; padding-left: 18px; font-size: 13px; line-height: 1.65; color: var(--app-text, #1b2a3a); }
.agent-preview li { overflow-wrap: anywhere; }
.agent-pending-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }

.agent-btn {
  min-height: 38px;
  padding: 6px 14px;
  border: 1px solid var(--app-border-strong, #c3cfdc);
  border-radius: 8px;
  background: #fff;
  color: var(--app-nav, #112d4a);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.16s var(--app-ease, ease), border-color 0.16s var(--app-ease, ease);
}
.agent-btn:hover:not(:disabled) { background: var(--app-surface-subtle, #f3f6f9); }
.agent-btn.primary { border-color: var(--app-brand, #184e7e); background: var(--app-brand, #184e7e); color: #fff; }
.agent-btn.primary:hover:not(:disabled) { background: var(--app-brand-hover, #123d65); }
.agent-btn.warning { border-color: #b47b12; background: #b47b12; color: #fff; }
.agent-btn.warning:hover:not(:disabled) { background: #96650d; }
.agent-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.agent-btn:focus-visible { outline: 3px solid var(--app-focus, #256ba6); outline-offset: 2px; }

.agent-quick {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 16px;
  border-top: 1px solid var(--app-border, #dfe6ee);
  background: #fff;
}
.agent-chip {
  min-height: 32px;
  padding: 5px 10px;
  border: 1px solid var(--app-border, #dfe6ee);
  border-radius: 999px;
  background: var(--app-brand-soft, #eaf1f8);
  color: var(--app-brand, #184e7e);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.agent-chip:hover:not(:disabled) { border-color: var(--app-brand, #184e7e); }
.agent-chip:disabled { opacity: 0.55; cursor: not-allowed; }
.agent-chip:focus-visible { outline: 2px solid var(--app-focus, #256ba6); outline-offset: 2px; }

.agent-composer {
  flex: 0 0 auto;
  display: grid;
  gap: 8px;
  padding: 12px 16px calc(14px + env(safe-area-inset-bottom));
  border-top: 1px solid var(--app-border, #dfe6ee);
  background: #fff;
}
.agent-composer textarea {
  width: 100%;
  min-height: 50px;
  max-height: 160px;
  padding: 8px 12px;
  border: 1px solid var(--app-border-strong, #c3cfdc);
  border-radius: 10px;
  background: #fff;
  color: var(--app-text, #1b2a3a);
  font: inherit;
  font-size: 14px;
  line-height: 1.55;
  resize: vertical;
}
.agent-composer textarea::placeholder { color: #7a8898; }
.agent-composer textarea:focus { outline: none; border-color: var(--app-focus, #256ba6); box-shadow: 0 0 0 3px rgba(37, 107, 166, 0.16); }
.agent-composer textarea:disabled { background: var(--app-surface-subtle, #f3f6f9); color: var(--app-muted, #5c6b7c); cursor: not-allowed; }
.agent-composer-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.agent-hint { font-size: 12px; line-height: 1.5; color: var(--app-muted, #5c6b7c); }
.agent-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
@media (max-width: 560px) {
  .agent-fab { right: max(14px, env(safe-area-inset-right)); bottom: max(14px, env(safe-area-inset-bottom)); padding: 0 16px; }
  .agent-panel { width: 100vw; }
  .agent-resize { display: none; }
  .agent-head { padding: 14px 14px 12px; }
  .agent-messages { padding: 12px 14px; }
  .agent-pending, .agent-quick, .agent-composer, .agent-choices, .agent-seatmap-panel { padding-left: 14px; padding-right: 14px; }
}
@media (prefers-reduced-motion: reduce) {
  .agent-panel { animation: none; }
  .agent-fab, .agent-btn, .agent-chip, .agent-head-btn { transition: none; }
}
</style>
