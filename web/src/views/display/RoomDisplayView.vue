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
<template>
  <BrandHeader/>
  <main class="page-container display-page room-sign">
    <header>
      <p class="room-sign-label">教室签到屏</p>
      <h1>{{value?.name || '教室签到'}}</h1>
      <p v-if="value" class="room-sign-time">{{value.date}} <span>北京时间</span></p>
    </header>
    <p v-if="error" class="form-error" role="alert">{{error}} <button class="text-button" @click="refresh">重新加载</button></p>
    <section v-else-if="value" class="display-code-panel" :class="{'has-code':value.code}" aria-label="签到状态">
      <p class="room-sign-status">{{value.message}}</p>
      <strong v-if="value.code" class="display-code" aria-label="当前小时签到码">{{value.code}}</strong>
      <p v-if="value.code" class="room-sign-hint">请在预约签到窗口内输入此码，每小时整点更新。</p>
    </section>
    <p v-else class="muted" role="status">正在获取当前教室状态…</p>
  </main>
</template>

<style scoped>
.room-sign.page-container {
  width: min(880px, calc(100% - 40px));
  margin: auto;
  padding: clamp(40px, 8vh, 84px) 0;
  color: var(--app-nav);
  text-align: left;
}
.room-sign .room-sign-label { margin: 0; color: var(--app-brand); font-size: 15px; font-weight: 600; }
.room-sign h1 {
  margin: 8px 0;
  font: 600 clamp(28px, 4.5vw, 52px)/1.28 "Songti SC", "STSong", "SimSun", serif;
  overflow-wrap: anywhere;
}
.room-sign-time { display: flex; gap: 12px; color: var(--app-muted); font-variant-numeric: tabular-nums; }
.room-sign .display-code-panel {
  padding: clamp(30px, 6vw, 65px) clamp(22px, 5vw, 48px);
  margin: clamp(24px, 4vw, 40px) 0 0;
  max-width: none;
  border: 1px solid var(--app-border);
  border-top: 4px solid #6f899a;
  border-radius: 4px 4px 12px 12px;
  background: white;
  text-align: center;
}
.room-sign .display-code-panel.has-code { background: var(--app-nav); color: white; border-color: var(--app-nav); border-top-color: #a9ccdf; }
.room-sign-status { margin: 0; font-size: clamp(19px, 2.6vw, 29px); font-weight: 600; }
.room-sign .display-code {
  margin: 8px auto;
  color: white;
  font: 600 clamp(38px, 10vw, 108px)/1.2 "Consolas", monospace;
  letter-spacing: .1em;
  font-variant-numeric: tabular-nums;
}
.room-sign-hint { margin: 12px 0 0; color: #d9e9f1; font-size: 15px; }
</style>
