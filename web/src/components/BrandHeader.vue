<script setup lang="ts">
import logo from '@/assets/fudan-university-logo.jpg'
import {useRoute} from 'vue-router'
import {useSessionStore} from '@/stores/session'
const route=useRoute(),session=useSessionStore()
</script>

<template>
  <header v-if="!route.meta.requiresAuth || !session.isAuthenticated" class="brand-header">
    <RouterLink to="/" class="brand" aria-label="返回首页">
      <img :src="logo" alt="复旦大学校徽与校名" />
      <span>自习空间预约 <small>STUDY SPACES</small></span>
    </RouterLink>
    <span class="environment-label">博学而笃志 · 切问而近思</span>
  </header>
</template>
