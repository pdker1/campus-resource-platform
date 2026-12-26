<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BrandHeader from '@/components/BrandHeader.vue'
import { resetPassword, sendRecoveryCode } from '@/api/account'
import { characterLength, feedback, isUncertain, newPasswordError } from '@/utils/auth-feedback'

const route=useRoute(), router=useRouter()
const isAdmin=computed(()=>route.query.role==='admin')
const loginName=ref(''), code=ref(''), newPassword=ref(''), confirmPassword=ref('')
const busy=ref(false), sent=ref(false), seconds=ref(0), error=ref(''), message=ref(''), uncertain=ref(false)
let deadline=0
const timer=setInterval(()=>{ seconds.value=Math.max(0,Math.ceil((deadline-Date.now())/1000)) },250)
onUnmounted(()=>clearInterval(timer))
watch(loginName,()=>{ sent.value=false; code.value=''; message.value=''; error.value=''; deadline=0; seconds.value=0 })
function accountValid() {
  if (!loginName.value.trim() || characterLength(loginName.value)>32) { error.value='请填写账号，最多32个字符'; return false }
  return true
}
async function send() {
  if (busy.value || seconds.value || uncertain.value || !accountValid()) return
  busy.value=true; error.value=''; message.value=''
  try {
    await sendRecoveryCode(isAdmin.value?'ADMIN':'STUDENT',loginName.value)
    sent.value=true; deadline=Date.now()+60_000; seconds.value=60
    message.value='如账号存在，验证码已模拟发送至登记邮箱。'
  } catch (failure) {
    error.value=feedback(failure); uncertain.value=isUncertain(failure)
    if (uncertain.value) message.value='发送结果尚未确认，请先由管理员核对模拟邮件，不要重复申请。'
  } finally { busy.value=false }
}
async function submit() {
  if (busy.value || uncertain.value || !accountValid()) return
  error.value=newPasswordError(newPassword.value,confirmPassword.value)
  if (error.value) return
  if (!/^[0-9]{6}$/.test(code.value)) { error.value='请输入六位数字验证码'; return }
  busy.value=true; message.value=''
  try {
    await resetPassword(isAdmin.value?'ADMIN':'STUDENT',loginName.value,code.value,newPassword.value,confirmPassword.value)
    code.value=''; newPassword.value=''; confirmPassword.value=''
    await router.replace({name:'login',query:{...(isAdmin.value?{role:'admin'}:{}),reset:'success'}})
  } catch (failure) {
    error.value=feedback(failure); uncertain.value=isUncertain(failure)
    if (uncertain.value) message.value='请先尝试使用新密码登录或核对操作记录，不要重复提交重置。'
  } finally { busy.value=false }
}
</script>

<template>
  <BrandHeader />
  <main class="page-container auth-page">
    <p class="eyebrow">ACCOUNT RECOVERY</p><h1>找回密码</h1>
    <section class="login-panel">
      <h2>{{ isAdmin?'管理员':'学生' }}邮箱找回</h2>
      <p class="muted">验证码仅发送至账号已绑定的登记邮箱，5分钟内有效。</p>
      <form class="auth-form" @submit.prevent="submit">
        <label>{{ isAdmin?'管理员账号':'学号' }}<input v-model="loginName" autocomplete="username" required :disabled="busy || uncertain" /></label>
        <button class="secondary-button" type="button" :disabled="busy || seconds>0 || uncertain" @click="send">{{ seconds>0?`${seconds}秒后可重新申请`:'发送邮箱验证码' }}</button>
        <p v-if="message" role="status" class="form-success">{{ message }}</p>
        <label>邮箱验证码<input v-model="code" inputmode="numeric" autocomplete="one-time-code" required :disabled="busy || uncertain" /></label>
        <label>新密码<input v-model="newPassword" type="password" autocomplete="new-password" required :disabled="busy || uncertain" /><small>8—64个字符，同时包含英文字母和数字</small></label>
        <label>确认新密码<input v-model="confirmPassword" type="password" autocomplete="new-password" required :disabled="busy || uncertain" /></label>
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
        <button class="primary-button" :disabled="busy || uncertain" type="submit">{{ busy?'正在处理…':'重置密码' }}</button>
      </form>
      <RouterLink :to="{name:'login',query:isAdmin?{role:'admin'}:{}}" class="card-link">← 返回登录</RouterLink>
    </section>
  </main>
</template>
