<script setup lang="ts">
import { ElConfigProvider } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import { watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import ApplicationShell from '@/components/ApplicationShell.vue'

const session=useSessionStore(), route=useRoute(), router=useRouter()
watch(()=>session.isAuthenticated,(authenticated)=>{
  if (!authenticated && session.invalidationReason==='expired' && route.meta.requiresAuth) void router.replace({name:'login',query:{reason:'expired',...(route.meta.accountType==='ADMIN'?{role:'admin'}:{})}})
})
</script>

<template>
  <ElConfigProvider :locale="zhCn">
    <div class="prototype-ui"><ApplicationShell v-if="route.meta.requiresAuth && session.isAuthenticated"><RouterView/></ApplicationShell><RouterView v-else/></div>
  </ElConfigProvider>
</template>
