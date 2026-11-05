<script setup lang="ts">
import logo from '@/assets/fudan-university-logo.jpg'
</script>

<template>
  <header class="brand-header">
    <RouterLink to="/" class="brand" aria-label="返回首页">
      <img :src="logo" alt="复旦大学校徽与校名" />
      <span>自习空间预约 <small>STUDY SPACES</small></span>
    </RouterLink>
    <span class="environment-label">博学而笃志 · 切问而近思</span>
  </header>
</template>
