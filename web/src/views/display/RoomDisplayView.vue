<script setup lang="ts">
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import BrandHeader from '@/components/BrandHeader.vue'
import { display } from '@/api/reservation'
import { useVisiblePolling } from '@/composables/useVisiblePolling'
import { feedback } from '@/utils/auth-feedback'
import type { Display } from '@/types/reservation'
const route=useRoute(),value=ref<Display|null>(null),error=ref('')
let offset=0,validUntil=0
async function refresh() {
  // 查询之前清除上次凭证；失败或跨过整点时不继续展示旧码。
  value.value=null;error.value=''
  try {const result=await display(String(route.params.roomId));offset=Date.parse(result.serverTime)-Date.now();validUntil=(Math.floor(Date.parse(result.serverTime)/3_600_000)+1)*3_600_000;value.value=result}
  catch(failure){error.value=feedback(failure)}
}
useVisiblePolling(refresh,30_000,()=>Math.max(100,validUntil-(Date.now()+offset)))
</script>
<template><BrandHeader /><main class="page-container display-page"><p class="eyebrow">CLASSROOM CHECK-IN</p><h1>{{ value?.name || '教室签到屏' }}</h1><p class="muted">{{ value?.date }} · 北京时间 · 每小时整点更新</p><p v-if="error" class="form-error" role="alert">{{ error }} <button class="text-button" @click="refresh">重新加载</button></p><div v-else-if="value" class="display-code-panel"><p>{{ value.message }}</p><strong v-if="value.code" class="display-code" aria-label="当前小时签到码">{{ value.code }}</strong><p v-if="value.code" class="muted">请在预约签到窗口内输入此码</p></div><p v-else class="muted">正在获取当前教室状态…</p></main></template>
