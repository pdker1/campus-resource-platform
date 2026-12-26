<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ElInputNumber, ElButton } from 'element-plus'
import 'element-plus/es/components/input-number/style/css'
import 'element-plus/es/components/button/style/css'
import { reservationPolicy, updateReservationPolicy } from '@/api/system'
import { feedback, isUncertain } from '@/utils/auth-feedback'
import type { ReservationPolicy } from '@/types/system'

const current = ref<ReservationPolicy | null>(null)
const hours = ref(4), loading = ref(false), saving = ref(false), uncertain = ref(false)
const inputRevision = ref(0)
const error = ref(''), message = ref('')
function applyPolicy(policy: ReservationPolicy) {
  current.value = policy
  hours.value = policy.maxSingleHours
  inputRevision.value++
}
function settleDraft() {
  // InputNumber has a separate display value. Recreate it from the current draft after
  // typing/blur, including when a later confirmed response has the same numeric value.
  inputRevision.value++
}
async function load() {
  loading.value = true; error.value = ''; message.value = ''
  try { applyPolicy(await reservationPolicy()); uncertain.value = false }
  catch (failure) { error.value = feedback(failure) }
  finally { loading.value = false }
}
async function save() {
  if (!current.value || saving.value || uncertain.value) return
  if (!Number.isInteger(hours.value) || hours.value < 1 || hours.value > 24) { error.value = '请输入 1–24 的整数小时数'; return }
  saving.value = true; error.value = ''; message.value = ''
  try {
    applyPolicy(await updateReservationPolicy(hours.value, current.value.version))
    message.value = `已保存，新的单笔预约最多 ${hours.value} 小时。`
  } catch (failure) {
    uncertain.value = isUncertain(failure)
    error.value = feedback(failure) + (uncertain.value ? '；请先读取当前设置核对结果。' : '；请刷新当前设置后再修改。')
  } finally { saving.value = false }
}
onMounted(load)
</script>

<template>
  <main class="page-container">
    <div class="page-heading"><div><h1>系统预约设置</h1><p>全局统一的单笔预约时长上限，由系统管理员维护。</p></div></div>
    <section class="panel" style="max-width: 720px; padding: 24px">
      <p v-if="loading" role="status">正在读取当前设置…</p>
      <p v-if="error" role="alert" class="form-error">{{ error }}</p>
      <p v-if="message" role="status" class="form-success">{{ message }}</p>
      <form v-if="current" @submit.prevent="save">
        <label><span>单笔预约最多小时数</span><el-input-number :key="inputRevision" v-model="hours" :min="1" :max="24" :step="1" step-strictly :precision="0" :disabled="loading || saving || uncertain" aria-label="单笔预约最多小时数" @blur="settleDraft" /></label>
        <p class="form-help">可设为 1–24 的整数，默认 4 小时。保存后只约束新建预约；既有预约、原提交结果的核对与回放继续保留。</p>
        <p class="form-help">连续预约和每日累计时长沿用现行规则，同一时段只能预约一个位置。学生仍须遵守空间开放时间、同日完成及可预约日期范围。</p>
        <div class="button-row"><el-button type="primary" native-type="submit" :loading="saving" :disabled="loading || uncertain">保存设置</el-button><el-button :disabled="loading || saving" @click="load">读取当前设置</el-button></div>
      </form>
      <el-button v-else :disabled="loading" @click="load">重新读取</el-button>
    </section>
  </main>
</template>
