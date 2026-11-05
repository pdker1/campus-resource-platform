<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import BrandHeader from '@/components/BrandHeader.vue'
import { changePassword, me } from '@/api/account'
import { useSessionStore } from '@/stores/session'
import { characterLength, feedback, isUncertain, newPasswordError } from '@/utils/auth-feedback'

const session=useSessionStore(), router=useRouter()
const currentPassword=ref(''), newPassword=ref(''), confirmPassword=ref('')
const busy=ref(false), error=ref(''), message=ref(''), uncertain=ref(false)
const home=session.identity?.accountType==='ADMIN'?'/admin':'/student'
async function submit() {
  if (busy.value || uncertain.value) return
  error.value=newPasswordError(newPassword.value,confirmPassword.value); message.value=''
  if (error.value) return
  if (!currentPassword.value || characterLength(currentPassword.value)>64) { error.value='请填写当前密码，最多64个字符'; return }
  busy.value=true
  try {
    const result=await changePassword(currentPassword.value,newPassword.value,confirmPassword.value)
    currentPassword.value=''; newPassword.value=''; confirmPassword.value=''
    if (result.loginRequired) {
      const admin=session.identity?.accountType==='ADMIN'; session.clear()
      await router.replace({name:'login',query:{...(admin?{role:'admin'}:{}),reset:'success'}})
    } else {
      message.value='密码已修改，其他旧登录已失效。'
      // 密码已经成功，不把随后资料刷新失败提示为改密失败。
      try { session.identity=await me() } catch { message.value+=' 账号资料暂未刷新，请返回账号页核对。' }
    }
  } catch (failure) {
    error.value=feedback(failure); uncertain.value=isUncertain(failure)
    if (uncertain.value) message.value='请先核对新密码能否登录，不要自动重复提交。'
  } finally { busy.value=false }
}
</script>

<template>
  <BrandHeader />
  <main class="page-container auth-page">
    <p class="eyebrow">ACCOUNT SECURITY</p><h1>修改密码</h1>
    <section class="login-panel">
      <p class="muted">正常改密保留当前窗口登录，其他旧登录失效。</p>
      <form class="auth-form" @submit.prevent="submit">
        <label>当前密码<input v-model="currentPassword" type="password" autocomplete="current-password" :disabled="busy || uncertain" required /></label>
        <label>新密码<input v-model="newPassword" type="password" autocomplete="new-password" :disabled="busy || uncertain" required /><small>8—64个字符，同时包含英文字母和数字</small></label>
        <label>确认新密码<input v-model="confirmPassword" type="password" autocomplete="new-password" :disabled="busy || uncertain" required /></label>
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
        <p v-if="message" class="form-success" role="status">{{ message }}</p>
        <button class="primary-button" type="submit" :disabled="busy || uncertain">{{ busy?'正在保存…':'保存新密码' }}</button>
      </form>
      <RouterLink :to="home" class="card-link">← 返回账号页</RouterLink>
    </section>
  </main>
</template>
