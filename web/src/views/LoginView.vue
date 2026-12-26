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
        <p class="access-intro">{{ isAdmin ? '使用管理员账号进入校园空间管理工作台' : '使用学校名单中的学号登录，查询并预约自习座位' }}</p>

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
            <input v-model="loginName" name="username" autocomplete="username" :placeholder="isAdmin ? '请输入管理员登录账号' : '请输入学号'" :disabled="loading" required />
          </label>
          <label>
            密码
            <input v-model="password" name="password" type="password" autocomplete="current-password" placeholder="请输入登录密码" :disabled="loading" required />
          </label>
          <p v-if="error" class="access-message failure" role="alert">{{ error }}</p>
          <button type="submit" class="access-submit" :disabled="loading">
            <span>{{ loading ? '正在登录…' : '登录' }}</span><UiIcon name="arrow" />
          </button>
        </form>
        <div class="access-foot">
          <RouterLink class="access-recover" :to="{ name: 'recovery', query: isAdmin ? { role: 'admin' } : {} }">
            忘记密码？通过绑定邮箱找回
          </RouterLink>
        </div>
        <p v-if="route.query.reset === 'success'" class="access-message success" role="status">密码已重置，请使用新密码登录。</p>
        <p v-if="route.query.reason === 'expired'" class="access-message failure" role="alert">登录已失效或资格已停用，请重新登录。</p>
      </div>
    </section>
  </main>
</template>

<style scoped>
.access-page {
  --campus-ink: var(--app-nav, #112d4a);
  --campus-blue: var(--app-brand, #184e7e);
  --campus-ease: var(--app-ease, cubic-bezier(0.22, 1, 0.36, 1));
  display: grid;
  grid-template-columns: minmax(0, 1.04fr) minmax(0, 0.96fr);
  min-height: 100vh;
  min-height: 100svh;
  background: radial-gradient(circle at 82% 14%, #ffffff 0%, var(--app-workspace, #f4f6f9) 62%);
  color: var(--app-text, #1e2f42);
}

.access-poster {
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: clamp(34px, 4.6vw, 76px);
  background:
    radial-gradient(circle at 16% 18%, rgba(56, 118, 173, 0.24), transparent 50%),
    radial-gradient(circle at 88% 88%, rgba(194, 149, 90, 0.14), transparent 44%),
    linear-gradient(155deg, #0d243d 14%, #133658 64%, #1b4b73 100%);
  border-right: 1px solid rgba(255, 255, 255, 0.08);
  color: #fff;
}
.access-poster :deep(.brand) { --brand-width: clamp(156px, 12.5vw, 198px); align-self: flex-start; }
.access-poster :deep(.brand-light .brand-lockup) { background: transparent; }
.access-poster :deep(.brand-light .brand-caption) { color: #dceaf4; font-size: 13px; }
.access-poster h1 {
  margin: clamp(40px, 7.5vh, 88px) 0 0;
  font: 600 clamp(42px, 4.4vw, 72px)/1.28 var(--app-serif, "Songti SC", serif);
  letter-spacing: .04em;
  color: #f8fbfe;
}
.access-gate {
  flex: 1;
  display: grid;
  align-items: end;
  min-height: 108px;
  margin: 18px -4% 0 -3%;
}
.access-gate :deep(.library-art) { width: 100%; max-height: 31vh; min-height: 96px; color: #b2cbdc; opacity: 0.92; }
.access-poster .access-motto {
  display: flex;
  align-items: center;
  gap: .7em;
  margin: 26px 0 0;
  font: 400 14px/1.5 var(--app-serif, "Songti SC", serif);
  letter-spacing: .16em;
  color: #e2eef6;
}
.access-motto::before { content: ""; width: 38px; height: 2px; border-radius: 2px; background: var(--app-accent-warm, #c2955a); }

.access-entry {
  display: grid;
  place-items: center;
  padding: clamp(28px, 5vw, 72px);
}
.access-content {
  width: min(100%, 436px);
  min-width: 0;
  background: var(--app-surface, #fff);
  border: 1px solid var(--app-border, #d7e1ec);
  border-radius: 16px;
  padding: clamp(26px, 3.4vw, 40px);
  box-shadow: 0 18px 46px rgba(17, 45, 74, 0.075);
}
.access-content h2 {
  margin: 0;
  color: var(--campus-ink);
  font: 600 clamp(26px, 2.3vw, 34px)/1.28 var(--app-serif, "Songti SC", serif);
  letter-spacing: .02em;
}
.access-intro {
  margin: 10px 0 24px;
  color: var(--app-muted, #4d6278);
  font-size: 15px;
  line-height: 1.7;
}
.access-roles {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  padding: 4px;
  background: #edf2f7;
  border: 1px solid #dfe8f0;
  border-radius: 10px;
}
.access-roles a {
  position: relative;
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  border-radius: 7px;
  color: var(--app-muted, #4d6278);
  font-size: 15px;
  font-weight: 500;
  transition: background-color .18s var(--campus-ease), color .18s var(--campus-ease), box-shadow .18s var(--campus-ease);
}
.access-roles a:hover:not(.selected) { color: var(--campus-ink); background: rgba(255, 255, 255, 0.55); }
.access-roles a.selected {
  color: var(--campus-ink);
  font-weight: 600;
  background: #ffffff;
  box-shadow: 0 2px 8px rgba(17, 45, 74, 0.08);
}
.access-roles :deep(.icon), .access-submit :deep(.icon) { width: 18px; height: 18px; flex: none; }

.access-credentials { display: grid; gap: 18px; margin-top: 24px; }
.access-credentials label { display: grid; gap: 8px; color: var(--app-text, #1e2f42); font-size: 15px; font-weight: 600; }
.access-credentials input {
  width: 100%;
  min-width: 0;
  min-height: 48px;
  border: 1px solid var(--app-border-strong, #b6c8dc);
  border-radius: 8px;
  padding: 11px 14px;
  font: inherit;
  font-size: 15px;
  font-weight: 400;
  color: var(--app-text, #1e2f42);
  background: #fbfcfe;
  transition: border-color .18s var(--campus-ease), background-color .18s var(--campus-ease), box-shadow .18s var(--campus-ease);
}
.access-credentials input:hover:not(:disabled):not(:focus) { border-color: #93acc6; background: #fff; }
.access-credentials input:focus {
  outline: none;
  background: #fff;
  border-color: var(--campus-blue);
  box-shadow: 0 0 0 3px rgba(24, 78, 126, 0.14);
}
.access-credentials input:focus-visible {
  outline: 2px solid var(--app-focus, #256ba6);
  outline-offset: 1px;
}
.access-page :is(button, a):focus-visible { outline: 3px solid var(--app-focus, #256ba6); outline-offset: 3px; }
.access-poster :deep(.brand:focus-visible) { outline-color: #dfecf3; }
.access-credentials .access-submit {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 10px;
  margin-top: 6px;
  min-height: 50px;
  border: 0;
  border-radius: 9px;
  background: linear-gradient(180deg, #1d588d 0%, var(--campus-blue) 100%);
  color: #fff;
  font: 600 16px/1.5 var(--app-sans, sans-serif);
  box-shadow: 0 6px 16px rgba(24, 78, 126, 0.2);
  cursor: pointer;
  transition: background-color .18s var(--campus-ease), box-shadow .18s var(--campus-ease), transform .18s var(--campus-ease);
}
.access-submit :deep(.icon) { transition: transform .18s var(--campus-ease); }
.access-submit:enabled:hover {
  background: linear-gradient(180deg, var(--campus-blue) 0%, var(--campus-ink) 100%);
  box-shadow: 0 8px 20px rgba(17, 45, 74, 0.24);
}
.access-submit:enabled:hover :deep(.icon) { transform: translateX(3px); }
.access-submit:disabled { cursor: wait; opacity: .65; box-shadow: none; }
.access-foot {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid #edf2f7;
  display: flex;
  justify-content: center;
}
.access-content .access-recover {
  display: inline-flex;
  align-items: center;
  min-height: 40px;
  color: var(--campus-blue);
  font-size: 14px;
  font-weight: 500;
}
.access-recover:hover { text-decoration: underline; text-underline-offset: 3px; }
.access-message {
  margin: 14px 0 0;
  border-inline-start: 3px solid;
  border-radius: 6px;
  padding: 10px 13px;
  font-size: 14px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}
.access-credentials .access-message { margin: 0; }
.access-message.failure { color: #8c2d35; background: #fbf0f0; border-color: #c2555d; }
.access-message.success { color: #1f6148; background: #eaf4ef; border-color: #3b8a6b; }

@media (max-width: 860px) {
  .access-page { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto 1fr; }
  .access-poster {
    padding: 24px max(22px, calc((100vw - 460px) / 2)) 24px;
    border-right: 0;
    border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  }
  .access-poster :deep(.brand) { --brand-width: 136px; }
  .access-poster h1 { margin-top: 18px; font-size: clamp(25px, 5.8vw, 33px); letter-spacing: .03em; }
  .access-poster h1 br { display: none; }
  .access-gate { position: absolute; z-index: -1; right: -28px; bottom: -14px; width: min(50%, 300px); min-height: 0; margin: 0; opacity: .45; }
  .access-gate :deep(.library-art) { min-height: 0; }
  .access-poster .access-motto { margin-top: 12px; font-size: 13px; letter-spacing: .06em; }
  .access-motto::before { width: 22px; }
  .access-entry { align-items: start; padding: 24px 18px 40px; }
  .access-content { padding: 24px 20px; border-radius: 14px; }
  .access-intro { margin: 8px 0 18px; }
  .access-credentials { margin-top: 20px; gap: 16px; }
}
</style>
