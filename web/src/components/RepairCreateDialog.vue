<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElButton, ElDialog } from 'element-plus'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/dialog/style/css'
import { createRepair } from '@/api/workflow'
import { characterLength, feedback } from '@/utils/auth-feedback'
import { ApiError } from '@/api/errors'
import { repairCreationUncertain } from '@/utils/repair'
import { useSessionStore } from '@/stores/session'
import type { CreateRepair, RepairOrder } from '@/types/workflow'

const props = defineProps<{ roomId: string; roomName: string }>()
const session = useSessionStore()
const recordsLink = computed(() => session.identity?.accountType === 'ADMIN' ? '/admin/repairs' : '/student/repairs')
const open = ref(false), saving = ref(false), uncertain = ref(false), error = ref('')
const result = ref<RepairOrder | null>(null)
const form = reactive({ title: '', description: '' })
const pending = ref<{ key: string; input: CreateRepair } | null>(null)

function anotherReport() {
  result.value = null
  error.value = ''
  Object.assign(form, { title: '', description: '' })
}

watch(() => props.roomId, () => {
  open.value = false
  pending.value = null
  uncertain.value = false
  result.value = null
  error.value = ''
  Object.assign(form, { title: '', description: '' })
})

async function submit() {
  if (saving.value) return
  if (!pending.value) {
    if (!form.title.trim() || !form.description.trim() || characterLength(form.title) > 120 || characterLength(form.description) > 2000) {
      error.value = '请填写标题和问题说明，标题最多120字符，说明最多2000字符'
      return
    }
    pending.value = { key: crypto.randomUUID(), input: { roomId: props.roomId, title: form.title, description: form.description } }
  }
  const attempt = pending.value
  saving.value = true
  error.value = ''
  try {
    const created = await createRepair(attempt.input, attempt.key)
    if (props.roomId !== attempt.input.roomId) return
    result.value = created
    pending.value = null
    uncertain.value = false
  } catch (failure) {
    if (props.roomId !== attempt.input.roomId) return
    uncertain.value = failure instanceof ApiError && repairCreationUncertain(failure)
    error.value = feedback(failure)
    if (uncertain.value) error.value += '；请核对本次提交，或在我的报修查看，重试会沿用原提交标识。'
    else pending.value = null
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <button type="button" class="btn ghost" @click="open = true">报修此空间</button>
  <ElDialog v-model="open" title="空间报修" width="min(560px,94vw)" :show-close="!saving" :close-on-click-modal="false" :close-on-press-escape="!saving">
    <p>{{ roomName }}</p>
    <template v-if="result">
      <p class="form-success" role="status">报修已登记，编号 {{ result.id }}</p>
      <p>进入维修后，预约系统会处理该空间的未结束个人预约。</p>
      <RouterLink :to="recordsLink" class="primary-button" @click="open = false">查看报修记录</RouterLink>
      <ElButton @click="anotherReport">提交另一项报修</ElButton>
    </template>
    <form v-else class="auth-form" @submit.prevent="submit">
      <label>问题标题<input v-model="form.title" :disabled="saving || uncertain" required /></label>
      <label>问题说明<textarea v-model="form.description" rows="4" :disabled="saving || uncertain" required /></label>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
      <ElButton type="primary" native-type="submit" :loading="saving">{{ uncertain ? '核对本次提交' : '提交报修' }}</ElButton>
      <RouterLink :to="recordsLink">查看报修记录</RouterLink>
    </form>
  </ElDialog>
</template>
