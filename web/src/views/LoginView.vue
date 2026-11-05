<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BrandHeader from '@/components/BrandHeader.vue'
import { login } from '@/api/account'
import { useSessionStore } from '@/stores/session'
import { characterLength, feedback } from '@/utils/auth-feedback'

const route = useRoute()
const router = useRouter()
const session = useSessionStore()
const isAdmin = computed(() => route.query.role === 'admin')
const loginName = ref('')
const password = ref('')
const loading = ref(false)
const error = ref('')
watch(isAdmin, () => { loginName.value=''; password.value=''; error.value='' })
async function submit() {
  if (loading.value) return
  error.value=''
  if (!loginName.value.trim() || characterLength(loginName.value)>32 || !password.value || characterLength(password.value)>64) {
    error.value='请填写账号（最多32字符）与密码（最多64字符）'; return
  }
  loading.value=true
  const role = isAdmin.value ? 'ADMIN' : 'STUDENT'
  try {
    const result = await login(role, loginName.value, password.value)
    session.establish(result.token, result.identity)
    password.value=''
    await router.replace(result.identity.accountType==='ADMIN'?'/admin':'/student')
  } catch (failure) { error.value=feedback(failure) }
  finally { loading.value=false }
}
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
        <RouterLink :to="{ name: 'login' }" :class="{ active: !isAdmin }" @click="loading && $event.preventDefault()"
          :aria-current="!isAdmin ? 'page' : undefined">学生登录</RouterLink>
        <RouterLink :to="{ name: 'login', query: { role: 'admin' } }" :class="{ active: isAdmin }" @click="loading && $event.preventDefault()"
          :aria-current="isAdmin ? 'page' : undefined">管理员登录</RouterLink>
      </nav>
      <h2 id="login-title">{{ isAdmin ? '管理员登录' : '欢迎回到自习空间' }}</h2>
      <p class="intro-copy">{{ isAdmin ? '使用管理员账号登录管理工作台。' : '使用学校名单中的学号登录。' }}</p>
      <form class="auth-form" @submit.prevent="submit">
        <label>{{ isAdmin ? '管理员账号' : '学号' }}<input v-model="loginName" name="username" autocomplete="username" :disabled="loading" required /></label>
        <label>密码<input v-model="password" name="password" type="password" autocomplete="current-password" :disabled="loading" required /></label>
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
        <button class="primary-button" type="submit" :disabled="loading">{{ loading ? '正在登录…' : '登录 →' }}</button>
      </form>
      <RouterLink :to="{ name: 'recovery', query: isAdmin ? { role: 'admin' } : {} }" class="card-link">忘记密码？邮箱找回</RouterLink>
      <p v-if="route.query.reset === 'success'" class="form-success" role="status">密码已重置，请使用新密码登录。</p>
      <p v-if="route.query.reason === 'expired'" class="form-error" role="alert">登录已失效或资格已停用，请重新登录。</p>
    </section>
  </main>
  <footer class="page-footer">博学而笃志 · 切问而近思</footer>
</template>
