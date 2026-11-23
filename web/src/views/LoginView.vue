<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import UniversityBrand from '@/components/UniversityBrand.vue'
import LibraryArtwork from '@/components/LibraryArtwork.vue'
import UiIcon from '@/components/UiIcon.vue'
import { login } from '@/api/account'
import { useSessionStore } from '@/stores/session'
import { managementLanding } from '@/utils/permissions'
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
    await router.replace(result.identity.accountType==='ADMIN'?managementLanding(result.identity):'/student/rooms')
  } catch (failure) { error.value=feedback(failure) }
  finally { loading.value=false }
}
</script>

<template><main id="main" class="login-page"><section class="login-story"><UniversityBrand to="/login" light/><div><div class="eyebrow">FUDAN STUDY SPACES</div><h1>一席安静，<br/>万千可能。</h1><LibraryArtwork/></div><span>博学而笃志 · 切问而近思</span></section><section class="login-form-wrap"><div class="login-form-inner"><div class="eyebrow">{{isAdmin?'ADMINISTRATION':'WELCOME BACK'}}</div><h2>{{isAdmin?'管理员登录':'欢迎回到自习空间'}}</h2><p>{{isAdmin?'使用管理员账号登录管理工作台':'使用学校名单中的学号登录'}}</p><nav class="login-roles" aria-label="登录身份"><RouterLink :to="{name:'login'}" :class="{active:!isAdmin}" @click="loading && $event.preventDefault()">学生登录</RouterLink><RouterLink :to="{name:'login',query:{role:'admin'}}" :class="{active:isAdmin}" @click="loading && $event.preventDefault()">管理员登录</RouterLink></nav><form class="auth-form" @submit.prevent="submit"><label>{{isAdmin?'管理员账号':'学号'}}<input v-model="loginName" name="username" autocomplete="username" :disabled="loading" required/></label><label>密码<input v-model="password" name="password" type="password" autocomplete="current-password" :disabled="loading" required/></label><p v-if="error" class="form-error" role="alert">{{error}}</p><button class="btn primary full" :disabled="loading">{{loading?'正在登录…':'登录'}}<UiIcon name="arrow"/></button></form><RouterLink :to="{name:'recovery',query:isAdmin?{role:'admin'}:{}}" class="text-btn forgot">忘记密码？邮箱找回</RouterLink><p v-if="route.query.reset==='success'" class="form-success" role="status">密码已重置，请使用新密码登录。</p><p v-if="route.query.reason==='expired'" class="form-error" role="alert">登录已失效或资格已停用，请重新登录。</p></div></section></main></template>
