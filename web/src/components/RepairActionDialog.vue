<script setup lang="ts">
import { ref, watch } from 'vue'
import { ElDialog, ElPagination } from 'element-plus'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/pagination/style/css'
import { processRepair, repairAssignees } from '@/api/workflow'
import type { RepairAction, RepairAssignee, RepairOrder } from '@/types/workflow'
import { feedback } from '@/utils/auth-feedback'
import { repairActionLabel, repairEvaluationError } from '@/utils/repair'

const props = defineProps<{ order: RepairOrder; action: RepairAction }>()
const emit = defineEmits<{ close: []; saved: [RepairOrder]; failed: [string] }>()
const busy = ref(false), error = ref(''), loading = ref(false)
const keyword = ref(''), search = ref(''), candidates = ref<RepairAssignee[]>([])
const page = ref(1), total = ref(0), assigneeId = ref('')
const rating = ref(''), comment = ref('')
let sequence = 0

async function loadCandidates() {
  const current = ++sequence
  loading.value = true
  error.value = ''; candidates.value = []; assigneeId.value = ''
  try {
    const result = await repairAssignees(props.order.roomId, page.value, search.value)
    if (current !== sequence) return
    candidates.value = result.items
    total.value = result.total
  } catch (failure) {
    if (current === sequence) { error.value = feedback(failure); total.value = 0 }
  } finally { if (current === sequence) loading.value = false }
}

function findCandidates() {
  page.value = 1
  search.value = keyword.value.trim()
  void loadCandidates()
}

async function submit() {
  if (busy.value) return
  error.value = ''
  if (props.action === 'assignment' && !assigneeId.value) { error.value = '请选择该教室的维修人员。'; return }
  if (props.action === 'evaluation') error.value = repairEvaluationError(rating.value, comment.value)
  if (error.value) return
  busy.value = true
  try {
    const data = props.action === 'assignment' ? { assigneeAccountId: assigneeId.value } :
      props.action === 'evaluation' ? { rating: Number(rating.value), comment: comment.value.trim() } : undefined
    const order = await processRepair(props.order.id, props.action, data)
    emit('saved', order)
  } catch (failure) {
    emit('failed', `${feedback(failure)}。请查看工单最新状态后继续。`)
  } finally { busy.value = false }
}

watch(() => [props.order.id, props.action], () => {
  if (props.action === 'assignment') void loadCandidates()
}, { immediate: true })
</script>

<template>
  <ElDialog :model-value="true" :title="repairActionLabel(order,action)" width="min(580px,94vw)" :show-close="!busy"
    :close-on-click-modal="false" :close-on-press-escape="!busy" @update:model-value="v => { if (!v && !busy) emit('close') }">
    <p>{{ order.title }} · {{ order.id }}</p>
    <form v-if="action === 'assignment'" class="button-row" @submit.prevent="findCandidates">
      <label>查找维修人员<input v-model="keyword" placeholder="账号或姓名" :disabled="busy" /></label>
      <button class="btn ghost" type="submit" :disabled="loading || busy">查询可派人员</button>
    </form>
    <form class="auth-form" @submit.prevent="submit">
      <template v-if="action === 'assignment'">
        <label>维修人员<select v-model="assigneeId" :disabled="busy || loading || !candidates.length" required>
          <option value="" disabled>请选择维修人员</option>
          <option v-for="person in candidates" :key="person.accountId" :value="person.accountId">{{ person.name }}（账号 {{ person.accountId }}）</option>
        </select></label>
        <p v-if="loading" role="status">正在读取可派人员…</p>
        <p v-else-if="!candidates.length && !error">没有匹配的维修人员。请核对账号的维修执行权限和教室分配。</p>
        <ElPagination v-if="total > 20" v-model:current-page="page" :page-size="20" :total="total" layout="prev,pager,next,total"
          :disabled="busy || loading" @current-change="loadCandidates" />
      </template>
      <template v-else-if="action === 'evaluation'">
        <label>维修评分<select v-model="rating" required :disabled="busy"><option value="" disabled>请选择评分</option>
          <option v-for="n in 5" :key="n" :value="String(n)">{{ n }} 星</option></select></label>
        <label>评价说明（选填）<textarea v-model="comment" rows="3" :disabled="busy" /></label>
        <p class="form-help">每张工单可评价一次，提交后可在工单记录中查看。</p>
      </template>
      <p v-else-if="action === 'start'" class="notice">进入维修将取消该空间全部未结束的个人预约，包含已签到预约。系统会释放座位、通知预约人并保留签到记录。</p>
      <p v-else-if="action === 'completion'" class="notice">提交完工后进入待验收，预约系统继续保留维修限制。</p>
      <p v-else-if="action === 'acceptance'" class="notice">验收通过解除本工单的维修限制。其他工单和人工停用仍独立生效。</p>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <div class="button-row"><button class="btn primary" :disabled="busy || loading || (action === 'assignment' && !assigneeId)">确认{{ repairActionLabel(order,action) }}</button>
        <button class="btn ghost" type="button" :disabled="busy" @click="emit('close')">取消</button></div>
    </form>
  </ElDialog>
</template>
