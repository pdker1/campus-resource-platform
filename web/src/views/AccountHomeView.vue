<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import BrandHeader from '@/components/BrandHeader.vue'
import { me, logout } from '@/api/account'
import { useSessionStore } from '@/stores/session'
import { feedback } from '@/utils/auth-feedback'

const session=useSessionStore(), router=useRouter()
const busy=ref(false), error=ref('')
const identity=computed(()=>session.identity)
async function refresh() {
  busy.value=true; error.value=''
  try { session.identity=await me() } catch (failure) { error.value=feedback(failure) }
  finally { busy.value=false }
}
async function signOut() {
  if (busy.value) return
  busy.value=true; error.value=''
  const admin=identity.value?.accountType==='ADMIN'
  try {
    await logout(); session.clear()
    await router.replace({name:'login',query:admin?{role:'admin'}:{}})
  } catch (failure) { error.value=feedback(failure) }
  finally { busy.value=false }
}
onMounted(refresh)
</script>

<template>
  <BrandHeader />
  <main class="page-container auth-page">
    <p class="eyebrow">{{ identity?.accountType==='ADMIN'?'ADMINISTRATION':'MY ACCOUNT' }}</p>
    <h1>{{ identity?.accountType==='ADMIN'?'管理工作台':'我的账号' }}</h1>
    <section class="account-panel">
      <div class="account-heading"><h2>{{ identity?.name || identity?.loginName }}，欢迎回来</h2><button class="secondary-button" :disabled="busy" @click="signOut">退出登录</button></div>
      <dl class="identity-grid">
        <div><dt>登录账号</dt><dd>{{ identity?.loginName }}</dd></div>
        <div><dt>身份</dt><dd>{{ identity?.accountType==='ADMIN'?'系统管理员':'学生' }}</dd></div>
        <div><dt>绑定邮箱</dt><dd>{{ identity?.email }}</dd></div>
        <div v-if="identity?.departmentName"><dt>所属院系</dt><dd>{{ identity.departmentName }}</dd></div>
      </dl>
      <p v-if="identity?.mustChangePassword" class="notice">当前使用初始或人工重置密码，请先修改密码；修改前不能新增预约。</p>
      <div class="account-links">
        <RouterLink to="/account/password" class="primary-button">修改密码</RouterLink>
        <template v-if="identity?.accountType==='ADMIN'">
          <RouterLink to="/admin/students" class="secondary-button">学生名单</RouterLink>
          <RouterLink to="/admin/violations" class="secondary-button">违约与停约</RouterLink>
          <RouterLink to="/admin/reservations" class="secondary-button">预约查询</RouterLink>
          <RouterLink to="/admin/rooms" class="secondary-button">自习资源</RouterLink>
          <RouterLink to="/admin/mock-emails" class="secondary-button">查看模拟邮件</RouterLink>
          <RouterLink to="/admin/operation-logs" class="secondary-button">查看操作记录</RouterLink>
        </template>
        <template v-else><RouterLink to="/student/rooms" class="secondary-button">探索自习空间</RouterLink><RouterLink to="/student/reservations" class="secondary-button">我的预约</RouterLink><RouterLink to="/student/violations" class="secondary-button">我的违约与停约</RouterLink></template>
        <button class="secondary-button" :disabled="busy" @click="refresh">刷新账号资料</button>
      </div>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </section>

  </main>
</template>
