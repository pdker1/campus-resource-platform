<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import BrandHeader from '@/components/BrandHeader.vue'
import UiIcon from '@/components/UiIcon.vue'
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
  <main v-if="identity?.accountType === 'ADMIN'" class="page-container auth-page">
    <p class="eyebrow">ADMINISTRATION</p>
    <h1>管理工作台</h1>
    <section class="account-panel">
      <div class="account-heading"><h2>{{ identity?.name || identity?.loginName }}，欢迎回来</h2><button class="secondary-button" :disabled="busy" @click="signOut">退出登录</button></div>
      <dl class="identity-grid">
        <div><dt>登录账号</dt><dd>{{ identity?.loginName }}</dd></div>
        <div><dt>身份</dt><dd>系统管理员</dd></div>
        <div><dt>绑定邮箱</dt><dd>{{ identity?.email }}</dd></div>
        <div v-if="identity?.departmentName"><dt>所属院系</dt><dd>{{ identity.departmentName }}</dd></div>
      </dl>
      <p v-if="identity?.mustChangePassword" class="notice">当前使用初始或人工重置密码，请先修改密码；修改前不能新增预约。</p>
      <div class="account-links">
        <RouterLink to="/account/password" class="primary-button">修改密码</RouterLink>
        <RouterLink to="/admin/students" class="secondary-button">学生名单</RouterLink>
        <RouterLink to="/admin/violations" class="secondary-button">违约与停约</RouterLink>
        <RouterLink to="/admin/reservations" class="secondary-button">预约查询</RouterLink>
        <RouterLink to="/admin/rooms" class="secondary-button">自习资源</RouterLink>
        <RouterLink to="/admin/mock-emails" class="secondary-button">查看模拟邮件</RouterLink>
        <RouterLink to="/admin/operation-logs" class="secondary-button">查看操作记录</RouterLink>
        <button class="secondary-button" :disabled="busy" @click="refresh">刷新账号资料</button>
      </div>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </section>
  </main>

  <main v-else class="page-container student-account-page">
    <header class="profile-page-heading">
      <div>
        <h1>我的资料</h1>
        <p>查看学籍身份、绑定邮箱与账号安全状态。</p>
      </div>
    </header>

    <section class="student-profile-card" aria-labelledby="student-profile-name">
      <div class="profile-card-head">
        <div class="profile-identity">
          <span class="profile-monogram" aria-hidden="true">{{ identity?.name?.slice(-2) || '同学' }}</span>
          <div>
            <h2 id="student-profile-name">{{ identity?.name || identity?.loginName }}</h2>
            <p>{{ identity?.departmentName || '在校学生' }} · 校内自习空间使用资格已关联</p>
          </div>
        </div>
        <button type="button" class="btn ghost" :disabled="busy" @click="signOut">退出登录</button>
      </div>

      <dl class="profile-meta-grid">
        <div><dt>登录学号</dt><dd>{{ identity?.loginName || '—' }}</dd></div>
        <div><dt>账号身份</dt><dd>学生</dd></div>
        <div><dt>绑定邮箱</dt><dd>{{ identity?.email || '—' }}</dd></div>
        <div><dt>所属院系</dt><dd>{{ identity?.departmentName || '—' }}</dd></div>
      </dl>

      <p v-if="identity?.mustChangePassword" class="notice">当前使用初始或人工重置密码，请先修改密码；修改前不能新增预约。</p>

      <div class="profile-security-bar">
        <RouterLink to="/account/password" class="btn primary">修改密码</RouterLink>
        <button type="button" class="btn soft" :disabled="busy" @click="refresh">{{ busy ? '正在刷新…' : '刷新账号资料' }}</button>
      </div>
      <p v-if="error" class="form-error" role="alert">{{ error }}</p>
    </section>

    <section class="student-quick-directory" aria-labelledby="quick-directory-title">
      <h2 id="quick-directory-title">自习服务入口</h2>
      <div class="directory-grid">
        <RouterLink to="/student/rooms" class="directory-item">
          <span class="directory-icon"><UiIcon name="search" /></span>
          <div>
            <h3>探索自习空间</h3>
            <p>按校区、楼宇与整点时段查找可约座位</p>
          </div>
          <UiIcon name="arrow" class="directory-arrow" />
        </RouterLink>
        <RouterLink to="/student/reservations" class="directory-item">
          <span class="directory-icon"><UiIcon name="calendar" /></span>
          <div>
            <h3>我的预约</h3>
            <p>输入编码到场签到、开始前取消或再次预约</p>
          </div>
          <UiIcon name="arrow" class="directory-arrow" />
        </RouterLink>
        <RouterLink to="/student/violations" class="directory-item">
          <span class="directory-icon"><UiIcon name="shield" /></span>
          <div>
            <h3>违约与资格</h3>
            <p>核对当前预约资格、违约记录与恢复时间</p>
          </div>
          <UiIcon name="arrow" class="directory-arrow" />
        </RouterLink>
      </div>
    </section>
  </main>
</template>

<style scoped>
.student-account-page.page-container {
  width: min(1040px, calc(100% - clamp(32px, 7vw, 96px)));
  padding: 28px 0 clamp(56px, 7vw, 96px);
}
.profile-page-heading { margin-bottom: 24px; }
.profile-page-heading h1 {
  margin: 0;
  color: var(--app-nav);
  font: 600 clamp(28px, 3vw, 40px)/1.28 var(--app-serif, "Songti SC", serif);
  letter-spacing: .02em;
}
.profile-page-heading p {
  margin: 8px 0 0;
  color: var(--app-muted);
  font-size: 15px;
}
.student-profile-card {
  background: #ffffff;
  border: 1px solid var(--app-border);
  border-radius: 14px;
  padding: clamp(22px, 3vw, 32px);
  box-shadow: var(--app-shadow-sm);
}
.profile-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
  padding-bottom: 22px;
  border-bottom: 1px solid #edf2f7;
}
.profile-identity {
  display: flex;
  align-items: center;
  gap: 16px;
  min-width: 0;
}
.profile-monogram {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: linear-gradient(145deg, #e7f0f8 0%, #d8e7f5 100%);
  border: 1px solid #c6daed;
  color: var(--app-brand);
  font-size: 17px;
  font-weight: 650;
  flex-shrink: 0;
}
.profile-identity h2 {
  margin: 0;
  font-size: 22px;
  font-weight: 650;
  color: var(--app-nav);
}
.profile-identity p {
  margin: 4px 0 0;
  font-size: 14px;
  color: var(--app-muted);
}
.profile-meta-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0;
  margin: 0;
  padding: 6px 0;
}
.profile-meta-grid > div {
  display: grid;
  gap: 6px;
  padding: 16px 14px 16px 0;
  border-bottom: 1px solid #f1f5f9;
}
.profile-meta-grid > div:nth-child(2n) {
  padding-left: 20px;
  border-left: 1px solid #f1f5f9;
}
.profile-meta-grid dt {
  font-size: 14px;
  color: var(--app-muted);
}
.profile-meta-grid dd {
  margin: 0;
  font-size: 16px;
  font-weight: 500;
  color: var(--app-text);
  text-align: left;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.student-profile-card .notice { margin: 18px 0 0; }
.profile-security-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  margin-top: 22px;
}
.student-quick-directory { margin-top: 32px; }
.student-quick-directory > h2 {
  font: 600 20px/1.4 var(--app-serif, "Songti SC", serif);
  color: var(--app-nav);
  margin: 0 0 16px;
}
.directory-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
}
.directory-item {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  padding: 20px;
  background: #ffffff;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  box-shadow: var(--app-shadow-sm);
  transition: border-color .18s var(--app-ease), box-shadow .18s var(--app-ease), transform .18s var(--app-ease);
}
.directory-item:hover {
  border-color: #9cb4cb;
  box-shadow: var(--app-shadow-md);
  transform: translateY(-2px);
}
.directory-icon {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: var(--app-brand-soft);
  border: 1px solid #d4e3f1;
  color: var(--app-brand);
  flex-shrink: 0;
}
.directory-item > div { flex: 1; min-width: 0; }
.directory-item h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--app-nav);
}
.directory-item p {
  margin: 6px 0 0;
  font-size: 14px;
  line-height: 1.6;
  color: var(--app-muted);
}
.directory-arrow {
  width: 17px;
  height: 17px;
  color: var(--app-muted);
  margin-top: 2px;
  transition: transform .18s var(--app-ease), color .18s var(--app-ease);
}
.directory-item:hover .directory-arrow {
  color: var(--app-brand);
  transform: translateX(3px);
}
@media (max-width: 860px) {
  .directory-grid { grid-template-columns: 1fr; gap: 12px; }
}
@media (max-width: 720px) {
  .student-account-page.page-container { width: calc(100% - 28px); padding-top: 18px; }
  .profile-meta-grid { grid-template-columns: 1fr; }
  .profile-meta-grid > div:nth-child(2n) { padding-left: 0; border-left: 0; }
}
</style>
