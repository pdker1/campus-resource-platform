<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { classroomAvailability, classroomCalendar, createClassroomApplication, eligibleClassrooms } from '@/api/classroom'
import { characterLength, feedback } from '@/utils/auth-feedback'
import { ApiError } from '@/api/errors'
import { hourInstant } from '@/utils/reservation'
import { hourLabel } from '@/utils/resource'
import { attendanceError } from '@/utils/classroom'
import type { ApplicationInput, ClassroomApplication, EligibleClassroom } from '@/types/classroom'

const emit = defineEmits<{ created: [application: ClassroomApplication] }>()
const props = defineProps<{ active: boolean }>()
const form = reactive({ roomId: '', date: '', startHour: '', endHour: '', purpose: '', attendeeCount: 1 })
const rooms = ref<EligibleClassroom[]>([])
const dates = ref<string[]>([])
const clockOffset = ref(0)
const loading = ref(false), saving = ref(false), error = ref('')
const pending = ref<{ key: string; input: ApplicationInput } | null>(null)
const room = computed(() => rooms.value.find(item => item.id === form.roomId))
const countError = computed(() => room.value ? attendanceError(form.attendeeCount, room.value.registeredSeatCount) : '')
const startHours = computed(() => {
  if (!room.value) return []
  const { openHour, closeHour } = room.value
  return Array.from({ length: closeHour - openHour }, (_, i) => openHour + i)
    .filter(hour => form.date && Date.parse(hourInstant(form.date, hour)) > Date.now() + clockOffset.value)
})
const endHours = computed(() => {
  if (!room.value || form.startHour === '') return []
  const start = Number(form.startHour)
  return Array.from({ length: room.value.closeHour - start }, (_, i) => start + i + 1)
})
const locked = computed(() => saving.value || pending.value !== null)
const availability = ref(''), checking = ref(false)
let checkSequence = 0
watch(() => [form.roomId, form.date, form.startHour, form.endHour], () => {
  checkSequence++
  availability.value = ''
  checking.value = false
})
watch(() => [form.roomId, form.date], () => { form.startHour = ''; form.endHour = '' })
watch(() => form.startHour, () => { if (!endHours.value.includes(Number(form.endHour))) form.endHour = '' })

async function loadRooms() {
  loading.value = true
  error.value = ''
  try {
    const [calendar, options] = await Promise.all([classroomCalendar(), eligibleClassrooms()])
    rooms.value = options
    dates.value = calendar.availableDates
    clockOffset.value = Date.parse(calendar.serverTime) - Date.now()
    if (!dates.value.includes(form.date)) form.date = ''
    if (!rooms.value.some(item => item.id === form.roomId)) form.roomId = ''
  }
  catch (failure) { error.value = feedback(failure) }
  finally { loading.value = false }
}
async function checkAvailability() {
  if (!room.value || !form.date || !form.endHour) return
  const current = ++checkSequence
  checking.value = true
  availability.value = ''
  try {
    const result = await classroomAvailability(form.roomId, form.date,
      hourInstant(form.date, Number(form.startHour)), hourInstant(form.date, Number(form.endHour)))
    if (current !== checkSequence) return
    const reasons = { PERSONAL_RESERVATION: '已有个人预约', M2_OCCUPANCY: '已有整室占用', RESOURCE_UNAVAILABLE: '教室暂不可借' }
    availability.value = result.available ? '当前时段可借，终审时会重新核对。' :
      `当前时段不可借：${result.reason ? reasons[result.reason] : '资源不可用'}。`
  } catch (failure) { if (current === checkSequence) availability.value = feedback(failure) }
  finally { if (current === checkSequence) checking.value = false }
}
async function submit() {
  if (saving.value) return
  error.value = ''
  if (!pending.value) {
    if (countError.value) return
    if (characterLength(form.purpose) > 2000) { error.value = '用途说明最多 2000 个字符'; return }
    if (!form.roomId || !form.date || !startHours.value.includes(Number(form.startHour)) ||
        form.startHour === '' || !endHours.value.includes(Number(form.endHour))) {
      error.value = '请选择教室、日期和完整开放时段。'
      return
    }
    const startAt = hourInstant(form.date, Number(form.startHour))
    const endAt = hourInstant(form.date, Number(form.endHour))
    if (Date.parse(startAt) <= Date.now() + clockOffset.value) { error.value = '请选择尚未开始的整点。'; return }
    pending.value = { key: crypto.randomUUID(), input: {
      roomId: form.roomId, startAt, endAt, purpose: form.purpose.trim(), attendeeCount: form.attendeeCount,
    } }
  }
  saving.value = true
  try {
    const application = await createClassroomApplication(pending.value.input, pending.value.key)
    pending.value = null
    emit('created', application)
  } catch (failure) {
    error.value = feedback(failure)
    if (failure instanceof ApiError && (failure.resultUncertain || failure.status === null || failure.status >= 500)) {
      error.value += '。请用原提交标识核对本次申请。'
    } else pending.value = null
  } finally { saving.value = false }
}
watch(() => props.active, active => { if (active && !pending.value) void loadRooms() }, { immediate: true })
</script>

<template>
  <form class="auth-form classroom-form" @submit.prevent="submit">
    <p v-if="loading" role="status">正在读取可借教室…</p>
    <template v-else-if="rooms.length">
      <label>可借教室<select v-model="form.roomId" :disabled="locked" required>
        <option value="" disabled>请选择教室</option>
        <option v-for="item in rooms" :key="item.id" :value="item.id">{{ item.name }} · {{ item.registeredSeatCount }} 人 · {{ hourLabel(item.openHour) }}—{{ hourLabel(item.closeHour) }}</option>
      </select></label>
      <div class="form-grid">
        <label><span>使用人数<template v-if="room">（上限 {{ room.registeredSeatCount }} 人）</template></span>
          <input v-model.number="form.attendeeCount" type="number" min="1" step="1" :max="room?.registeredSeatCount"
            required :disabled="locked" :aria-invalid="!!countError" />
        </label>
        <label>使用日期（北京时间）<select v-model="form.date" required :disabled="locked">
          <option value="" disabled>请选择日期</option><option v-for="date in dates" :key="date" :value="date">{{ date }}</option>
        </select></label>
      </div>
      <p v-if="countError" class="form-error" role="alert">{{ countError }}</p>
      <div class="form-grid">
        <label>开始时间<select v-model="form.startHour" required :disabled="locked || !room">
          <option value="" disabled>请选择</option><option v-for="hour in startHours" :key="hour" :value="String(hour)">{{ hourLabel(hour) }}</option>
        </select></label>
        <label>结束时间<select v-model="form.endHour" required :disabled="locked || form.startHour === ''">
          <option value="" disabled>请选择</option><option v-for="hour in endHours" :key="hour" :value="String(hour)">{{ hourLabel(hour) }}</option>
        </select></label>
      </div>
      <div><button type="button" class="btn ghost" :disabled="locked || !form.endHour || checking" @click="checkAvailability">查看时段可用性</button>
        <p v-if="availability" role="status">{{ availability }}</p></div>
      <label>用途说明（选填）<textarea v-model="form.purpose" rows="3" :disabled="locked" /></label>
      <p class="form-help">待审期间可在截止前撤回。终审时会再次检查人数上限和个人预约冲突。</p>
    </template>
    <p v-else-if="!error">当前没有可借教室。</p>
    <p v-if="error" role="alert" class="form-error">{{ error }}</p>
    <button v-if="rooms.length" class="btn primary" type="submit" :disabled="saving">{{ pending && !saving ? '使用原标识核对申请' : '提交申请' }}</button>
    <button v-else-if="!loading" type="button" class="btn ghost" @click="loadRooms">重新读取可借教室</button>
  </form>
</template>

<style scoped>
.classroom-form.auth-form { margin-top: 0; gap: 16px; grid-template-columns: minmax(0, 1fr); }
.classroom-form label, .classroom-form select { min-width: 0; }
@media (max-width: 520px) {
  .classroom-form .form-grid:first-of-type { grid-template-columns: 1fr; }
}
</style>
