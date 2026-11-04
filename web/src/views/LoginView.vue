<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import BrandHeader from '@/components/BrandHeader.vue'

const route = useRoute()
const isAdmin = computed(() => route.query.role === 'admin')
</script>

<template>
  <BrandHeader />
  <main class="page-container">
    <section class="intro">
      <p class="eyebrow">FUDAN STUDY SPACES</p>
      <h1>让每一份专注，都有归处。</h1>
      <p class="intro-copy">复旦大学预约系统</p>
    </section>
    <section class="login-panel" aria-labelledby="login-title">
      <nav class="login-roles" aria-label="登录身份">
        <RouterLink :to="{ name: 'login' }" :class="{ active: !isAdmin }"
          :aria-current="!isAdmin ? 'page' : undefined">学生登录</RouterLink>
        <RouterLink :to="{ name: 'login', query: { role: 'admin' } }" :class="{ active: isAdmin }"
          :aria-current="isAdmin ? 'page' : undefined">管理员登录</RouterLink>
      </nav>
      <h2 id="login-title">{{ isAdmin ? '管理员登录' : '欢迎回到自习空间' }}</h2>
      <p class="intro-copy">{{ isAdmin ? '使用管理员账号登录管理工作台。' : '使用学校名单中的学号登录。' }}</p>
      <p class="muted" role="status">当前为基础工程，登录表单及身份验证将在账号模块开发时接入。</p>
    </section>
  </main>
  <footer class="page-footer">博学而笃志 · 切问而近思</footer>
</template>
