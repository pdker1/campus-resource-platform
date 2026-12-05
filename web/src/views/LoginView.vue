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

<template>
  <main id="main" class="access-page">
    <section class="access-poster" aria-labelledby="poster-title">
      <UniversityBrand to="/login" light />
      <h1 id="poster-title">一席安静，<br />万千可能。</h1>
      <div class="access-gate" aria-hidden="true"><LibraryArtwork /></div>
      <p class="access-motto">博学而笃志<span aria-hidden="true"> · </span>切问而近思</p>
    </section>

    <section class="access-entry" aria-labelledby="access-title">
      <div class="access-content">
        <h2 id="access-title">{{ isAdmin ? '登录管理工作台' : '登录自习空间' }}</h2>
        <p class="access-intro">{{ isAdmin ? '使用管理员账号登录管理工作台' : '使用学校名单中的学号登录' }}</p>

        <nav class="access-roles" aria-label="登录身份">
          <RouterLink
            :to="{ name: 'login' }"
            :class="{ selected: !isAdmin }"
            :aria-current="!isAdmin ? 'true' : 'false'"
            @click="loading && $event.preventDefault()"
          ><UiIcon name="book" />学生登录</RouterLink>
          <RouterLink
            :to="{ name: 'login', query: { role: 'admin' } }"
            :class="{ selected: isAdmin }"
            :aria-current="isAdmin ? 'true' : 'false'"
            @click="loading && $event.preventDefault()"
          ><UiIcon name="shield" />管理员登录</RouterLink>
        </nav>

        <form class="access-credentials" :aria-busy="loading" @submit.prevent="submit">
          <label>
            {{ isAdmin ? '管理员账号' : '学号' }}
            <input v-model="loginName" name="username" autocomplete="username" :disabled="loading" required />
          </label>
          <label>
            密码
            <input v-model="password" name="password" type="password" autocomplete="current-password" :disabled="loading" required />
          </label>
          <p v-if="error" class="access-message failure" role="alert">{{ error }}</p>
          <button type="submit" class="access-submit" :disabled="loading">
            {{ loading ? '正在登录…' : '登录' }}<UiIcon name="arrow" />
          </button>
        </form>
        <RouterLink class="access-recover" :to="{ name: 'recovery', query: isAdmin ? { role: 'admin' } : {} }">
          忘记密码？邮箱找回
        </RouterLink>
        <p v-if="route.query.reset === 'success'" class="access-message success" role="status">密码已重置，请使用新密码登录。</p>
        <p v-if="route.query.reason === 'expired'" class="access-message failure" role="alert">登录已失效或资格已停用，请重新登录。</p>
      </div>
    </section>
  </main>
</template>

<style scoped>
.access-page {
  --campus-ink: #123351;
  --campus-blue: #155784;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  min-height: 100vh;
  min-height: 100svh;
  background: #f5f7f8;
  color: #263849;
}

.access-poster {
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: clamp(32px, 4.8vw, 82px);
  background: linear-gradient(155deg, #123351 22%, #174667 79%, #1d4c6b);
  color: #fff;
}
.access-poster :deep(.brand) { --brand-width: clamp(152px, 12vw, 195px); align-self: flex-start; }
.access-poster :deep(.brand-light .brand-lockup) { background: transparent; }
.access-poster :deep(.brand-light .brand-caption) { color: #dfecf3; }
.access-poster h1 {
  margin: clamp(42px, 8vh, 96px) 0 0;
  font: 500 clamp(44px, 4.7vw, 78px)/1.3 "Songti SC", "STSong", "SimSun", serif;
  letter-spacing: .07em;
  color: #fff;
}
.access-gate {
  flex: 1;
  display: grid;
  align-items: end;
  min-height: 100px;
  margin: 0 -4% 0 -3%;
}
.access-gate :deep(.library-art) { width: 100%; max-height: 32vh; min-height: 96px; color: #adc5d2; }
.access-poster .access-motto {
  display: flex;
  align-items: center;
  gap: .65em;
  margin: 24px 0 0;
  font: 400 14px/1.5 "Songti SC", "STSong", "SimSun", serif;
  letter-spacing: .16em;
  color: #dfecf3;
}
.access-motto::before { content: ""; width: 36px; height: 2px; background: #d4ad7b; }

.access-entry { display: grid; place-items: center; padding: clamp(34px, 6vw, 100px); }
.access-content { width: min(100%, 390px); min-width: 0; }
.access-content h2 {
  margin: 0;
  color: var(--campus-ink);
  font: 650 clamp(29px, 2.6vw, 42px)/1.25 var(--sans);
  letter-spacing: .015em;
}
.access-intro { margin: 12px 0 28px; color: #526779; font-size: 15px; line-height: 1.7; }
.access-roles {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border-bottom: 1px solid #bccbd5;
}
.access-roles a {
  position: relative;
  display: flex;
  gap: 9px;
  align-items: center;
  justify-content: center;
  min-height: 48px;
  color: #536879;
  font-size: 15px;
}
.access-roles a:hover { background: #eaf1f5; color: var(--campus-ink); }
.access-roles a.selected { color: var(--campus-blue); font-weight: 650; background: #e3edf3; }
.access-roles a.selected::after { position: absolute; right: 0; bottom: -1px; left: 0; height: 3px; background: var(--campus-blue); content: ""; }
.access-roles :deep(.icon), .access-submit :deep(.icon) { width: 18px; height: 18px; flex: none; }

.access-credentials { display: grid; gap: 20px; margin-top: 30px; }
.access-credentials label { display: grid; gap: 8px; color: #263849; font-size: 15px; font-weight: 600; }
.access-credentials input {
  width: 100%;
  min-width: 0;
  min-height: 48px;
  border: 1px solid #93a8b7;
  border-radius: 5px;
  padding: 10px 13px;
  font: inherit;
  font-weight: 400;
  background: #fff;
}
.access-credentials input:focus { outline: 2px solid var(--campus-blue); outline-offset: 2px; border-color: var(--campus-blue); }
.access-page :is(button,a):focus-visible { outline: 3px solid #2775a8; outline-offset: 3px; }
.access-poster :deep(.brand:focus-visible) { outline-color: #dfecf3; }
.access-credentials .access-submit {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 12px;
  margin-top: 4px;
  min-height: 49px;
  border: 0;
  border-radius: 5px;
  background: var(--campus-blue);
  color: #fff;
  font: 600 16px/1.5 var(--sans);
  cursor: pointer;
}
.access-submit:enabled:hover { background: var(--campus-ink); }
.access-submit:disabled { cursor: wait; opacity: .65; }
.access-content .access-recover {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  margin-top: 8px;
  color: var(--campus-blue);
  font-size: 14px;
}
.access-recover:hover { text-decoration: underline; text-underline-offset: 3px; }
.access-message { margin: 12px 0 0; border-inline-start: 3px solid; padding: 9px 12px; font-size: 14px; line-height: 1.6; overflow-wrap: anywhere; }
.access-credentials .access-message { margin: 0; }
.access-message.failure { color: #86353c; background: #f9ecec; }
.access-message.success { color: #215d46; background: #e7f1eb; }

@media (max-width: 760px) {
  .access-page { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto 1fr; }
  .access-poster { padding: 23px max(24px, calc((100vw - 440px) / 2)) 22px; }
  .access-poster :deep(.brand) { --brand-width: 132px; }
  .access-poster h1 { margin-top: 19px; font-size: clamp(24px, 5.5vw, 32px); letter-spacing: .03em; }
  .access-poster h1 br { display: none; }
  .access-gate { position: absolute; z-index: -1; right: -34px; bottom: -16px; width: min(52%, 310px); min-height: 0; margin: 0; opacity: .55; }
  .access-gate :deep(.library-art) { min-height: 0; }
  .access-poster .access-motto { margin-top: 12px; font-size: 12px; letter-spacing: .04em; }
  .access-motto::before { width: 20px; }
  .access-entry { align-items: start; padding: 32px 24px; }
  .access-intro { margin: 8px 0 20px; }
  .access-credentials { margin-top: 23px; gap: 16px; }
}
</style>
