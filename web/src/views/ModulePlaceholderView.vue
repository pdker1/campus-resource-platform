<script setup lang="ts">
import BrandHeader from '@/components/BrandHeader.vue'
defineProps<{ title: string; description: string }>()
</script>

<template>
  <BrandHeader />
  <main class="page-container placeholder-page">
    <p class="eyebrow">FUDAN STUDY SPACES</p>
    <h1>{{ title }}</h1>
    <p class="intro-copy">{{ description }}</p>
    <RouterLink to="/login" class="card-link">← 返回统一登录入口</RouterLink>
  </main>
</template>
