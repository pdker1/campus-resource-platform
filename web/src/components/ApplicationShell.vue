<script setup lang="ts">
import {computed,ref,onMounted,onUnmounted,watch} from 'vue'
import {useRoute,useRouter} from 'vue-router'
import {ElDialog,ElButton} from 'element-plus'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/button/style/css'
import UniversityBrand from './UniversityBrand.vue'
import UiIcon from './UiIcon.vue'
import CampusAgentDrawer from './CampusAgentDrawer.vue'
import {useSessionStore} from '@/stores/session'
import {logout} from '@/api/account'
import {canOpenPage,managementPages} from '@/utils/permissions'
import {canReview} from '@/utils/classroom'
import {adminRooms} from '@/api/resource'
import {roomDisplayName} from '@/utils/presentation'
import {feedback} from '@/utils/auth-feedback'
import type {Room} from '@/types/resource'
const route=useRoute(),router=useRouter(),session=useSessionStore()
const admin=computed(()=>session.identity?.accountType==='ADMIN'),now=ref(Date.now()),busy=ref(false),error=ref('')
const clock=computed(()=>new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now.value).replaceAll('/','-'))
const menu=computed(()=>{
  const items=managementPages.filter(item=>canOpenPage(session.identity,item.permission,item.alternative))
  if(!items.some(item=>item.to==='/admin/repairs'))items.push({to:'/admin/my-repairs',icon:'settings',label:'我的报修',permission:''})
  items.push({to:'/admin/classroom-applications',icon:'calendar',label:'我的整教室申请',permission:''})
  if(canReview(session.identity))items.push({to:'/admin/classroom-reviews',icon:'check',label:'整教室审批',permission:''})
  return items
})
const current=computed(()=>menu.value.find(item=>active(item.to))?.label || route.meta.title)
function active(path:string){return path==='/admin'?route.path===path:route.path.startsWith(path)||path==='/admin/rooms'&&route.path.startsWith('/admin/resources')}
async function signOut(){if(busy.value)return;busy.value=true;error.value='';try{const wasAdmin=admin.value;await logout();session.clear();await router.replace({name:'login',query:wasAdmin?{role:'admin'}:{}})}catch(failure){error.value=feedback(failure)}finally{busy.value=false}}
const profileOpen=ref(false)
const profileToggle = ref<HTMLElement | null>(null)
function dismissProfile() {
  if (!profileOpen.value) return
  profileOpen.value = false
  profileToggle.value?.focus()
}
const navigationOpen = ref(false)
const navigationToggle = ref<HTMLButtonElement | null>(null)
function dismissNavigation() {
  if (!navigationOpen.value) return
  navigationOpen.value = false
  navigationToggle.value?.focus()
}
watch(() => route.path, () => { profileOpen.value = false; navigationOpen.value = false })
const displayDialog=ref(false),rooms=ref<Room[]>([]),roomId=ref(''),displayLoading=ref(false)
async function chooseDisplay(){displayDialog.value=true;displayLoading.value=true;error.value='';try{const values:Room[]=[];let page=1,total=0;do{const value=await adminRooms({pageNo:page++,pageSize:100});values.push(...value.items);total=value.total}while(values.length<total);rooms.value=values;roomId.value=route.params.id&&values.some(r=>r.id===route.params.id)?String(route.params.id):values[0]?.id||''}catch(failure){error.value=feedback(failure)}finally{displayLoading.value=false}}
let timer:ReturnType<typeof setInterval>|undefined
onMounted(()=>{timer=setInterval(()=>now.value=Date.now(),1000)});onUnmounted(()=>clearInterval(timer))
</script>
<template>
  <div v-if="admin" class="admin-layout campus-admin">
    <aside class="admin-sidebar" @keydown.esc="dismissNavigation">
      <div class="admin-brand-row">
        <UniversityBrand to="/admin"/>
        <button ref="navigationToggle" class="navigation-toggle" type="button" aria-label="管理导航"
          aria-controls="management-navigation" :aria-expanded="navigationOpen" @click="navigationOpen=!navigationOpen">
          <UiIcon name="grid"/>导航<UiIcon name="chevron" class="navigation-chevron"/>
        </button>
      </div>
      <nav id="management-navigation" aria-label="管理导航" :class="{'navigation-open':navigationOpen}">
        <RouterLink v-for="item in menu" :key="item.to" :to="item.to" :class="{active:active(item.to)}"
          :aria-current="active(item.to)?'page':undefined" @click="navigationOpen=false">
          <UiIcon :name="item.icon"/><span>{{item.label}}</span>
        </RouterLink>
      </nav>
      <div class="admin-side-bottom">
        <a href="/login" target="_blank" rel="noopener"><UiIcon name="arrow"/>学生端 · 新窗口</a>
        <span class="admin-avatar"><UiIcon name="user"/><span>{{session.identity?.loginName}}<small>管理账号</small></span></span>
      </div>
    </aside>
    <div class="admin-main">
      <header class="admin-topbar">
        <span>管理工作台<i aria-hidden="true">/</i><strong>{{current}}</strong></span>
        <div>
          <span class="admin-current-time"><UiIcon name="clock"/>{{clock}}</span>
          <button v-if="session.has('resource.read')" class="icon-btn" aria-label="打开教室展示" @click="chooseDisplay"><UiIcon name="screen"/></button>
          <RouterLink to="/account/password" class="btn ghost">修改密码</RouterLink>
          <button class="btn ghost" :disabled="busy" @click="signOut">退出登录</button>
        </div>
      </header>
      <main id="main" class="admin-content"><p v-if="error" class="form-error" role="alert">{{error}}</p><slot/></main>
    </div>
  </div>
  <template v-else>
    <div class="utility campus-utility"><span><UiIcon name="clock"/>北京时间 {{clock}}</span></div>
    <header class="student-header campus-student-header">
      <UniversityBrand/>
      <nav aria-label="学生主导航">
        <RouterLink to="/student/rooms" :class="{active:route.path.startsWith('/student/rooms')}">探索自习空间</RouterLink>
        <RouterLink to="/student/reservations" :class="{active:route.path==='/student/reservations'}">我的预约</RouterLink>
        <RouterLink to="/student/classroom-applications" :class="{active:route.path==='/student/classroom-applications'}">整教室申请</RouterLink>
        <RouterLink to="/student/violations" :class="{active:route.path==='/student/violations'}">违约与资格</RouterLink>
      </nav>
      <details class="profile-menu" :open="profileOpen" @keydown.esc="dismissProfile">
        <summary ref="profileToggle" class="user-menu" aria-label="账号菜单" @click.prevent="profileOpen=!profileOpen">
          <span class="avatar">{{session.identity?.name?.slice(-2)||'同学'}}</span>
          <span>{{session.identity?.name}}<small>{{session.identity?.departmentName}}</small></span><UiIcon name="chevron"/>
        </summary>
        <div class="profile-dropdown">
          <RouterLink to="/student/account">我的资料</RouterLink><RouterLink to="/student/repairs">我的报修</RouterLink>
          <RouterLink to="/account/password">修改密码</RouterLink><button :disabled="busy" @click="signOut">退出登录</button>
        </div>
      </details>
    </header>
    <p v-if="error" class="shell-error form-error" role="alert">{{error}}</p><slot/>
  </template>
  <ElDialog v-model="displayDialog" title="选择教室展示" width="min(520px,94vw)">
    <p class="form-help">在独立窗口显示指定自习室的当前小时签到码。</p>
    <label>自习室<select v-model="roomId" :disabled="displayLoading"><option v-for="room in rooms" :key="room.id" :value="room.id">{{roomDisplayName(room)}}</option></select></label>
    <p v-if="error" class="form-error">{{error}}</p>
    <a v-if="roomId" :href="`/display/${roomId}`" target="_blank" rel="noopener" class="primary-button" @click="displayDialog=false">打开教室展示 ↗</a>
  </ElDialog>
  <CampusAgentDrawer v-if="session.isAuthenticated"/>
</template>

<style>
.prototype-ui .utility.campus-utility {
  min-height: 30px;
  justify-content: flex-end;
  padding-block: 4px;
  background: var(--app-nav);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  color: #dce8f2;
  font-variant-numeric: tabular-nums;
}
.prototype-ui .campus-utility > span:first-child { max-width: none; font-size: 13px; letter-spacing: .02em; }
.prototype-ui .student-header.campus-student-header {
  position: sticky;
  top: 0;
  z-index: 25;
  min-height: 0;
  height: 78px;
  gap: clamp(16px, 3vw, 48px);
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--app-border);
  box-shadow: 0 2px 12px rgba(17, 45, 74, 0.035);
}
.prototype-ui .campus-student-header .brand { --brand-width: 138px; }
.prototype-ui .campus-student-header .brand-caption { margin: 0; font-size: 13px; font-weight: 500; color: var(--app-muted); line-height: 1.25; letter-spacing: .02em; }
.prototype-ui .campus-student-header nav { gap: clamp(18px, 2.5vw, 38px); }
.prototype-ui .campus-student-header nav a {
  color: var(--app-muted);
  white-space: nowrap;
  transition: color .18s var(--app-ease);
}
.prototype-ui .campus-student-header nav a:hover { color: var(--app-nav); }
.prototype-ui .campus-student-header nav a.active { color: var(--app-nav); font-weight: 600; }
.prototype-ui .campus-student-header nav a.active::after {
  height: 3px;
  width: 100%;
  background: var(--app-brand);
  border-radius: 3px 3px 0 0;
}
.prototype-ui .campus-student-header .user-menu {
  min-height: 44px;
  padding: 5px 12px 5px 6px;
  border: 1px solid transparent;
  border-radius: 999px;
  transition: background-color .18s var(--app-ease), border-color .18s var(--app-ease);
}
.prototype-ui .campus-student-header .profile-menu[open] .user-menu,
.prototype-ui .campus-student-header .user-menu:hover {
  background: #f1f6fb;
  border-color: var(--app-border);
}
.prototype-ui .campus-student-header .avatar {
  background: var(--app-brand-soft);
  color: var(--app-brand);
  border: 1px solid #cfe0ef;
  font-weight: 600;
}
.prototype-ui .campus-student-header .profile-dropdown {
  top: calc(100% + 8px);
  min-width: 176px;
  padding: 6px;
  border-radius: 12px;
  border: 1px solid var(--app-border);
  box-shadow: var(--app-shadow-md);
}
.prototype-ui .campus-student-header .profile-dropdown a,
.prototype-ui .campus-student-header .profile-dropdown button {
  border-radius: 8px;
  padding: 9px 12px;
  transition: background-color .15s var(--app-ease), color .15s var(--app-ease);
}
.prototype-ui .campus-student-header .profile-dropdown button {
  margin-top: 4px;
  border-top: 1px solid #edf2f7;
  border-radius: 0 0 8px 8px;
  color: #8c333a;
}
.prototype-ui .campus-student-header .profile-dropdown button:hover:not(:disabled) {
  background: #fbf0f0;
}
.prototype-ui .campus-admin .admin-sidebar {
  padding: 22px 14px 12px;
  gap: 14px;
  background: #f8fafb;
  border-right: 1px solid var(--app-border);
}
.prototype-ui .campus-admin .admin-brand-row {
  padding: 0 8px 17px;
  border-bottom: 1px solid var(--app-border);
}
.prototype-ui .campus-admin .admin-brand-row .brand { --brand-width: 138px; }
.prototype-ui .campus-admin .admin-brand-row .brand-caption { font-size: 11px; color: var(--app-muted); }
.prototype-ui .campus-admin .navigation-toggle { display: none; }
.prototype-ui .campus-admin .admin-sidebar nav {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  gap: 2px;
  padding: 3px;
}
.prototype-ui .campus-admin .admin-sidebar nav > a {
  min-height: 40px;
  padding: 8px 12px;
  border-radius: 6px;
  font-size: 14px;
  font-weight: 500;
  line-height: 1.55;
}
.prototype-ui .campus-admin .admin-sidebar nav > a.active {
  color: #fff;
  background: var(--app-nav);
}
.prototype-ui .campus-admin .admin-side-bottom { padding: 0 5px; margin: 0; }
.prototype-ui .campus-admin .admin-side-bottom > a { color: var(--app-brand); }
.prototype-ui .campus-admin .admin-avatar > span { min-width: 0; overflow-wrap: anywhere; }
.prototype-ui .campus-admin .admin-topbar { height: 62px; min-height: 0; }
.prototype-ui .campus-admin .admin-topbar > div { gap: 12px; }
.prototype-ui .campus-admin .admin-topbar strong { color: var(--app-nav); font-weight: 600; }
.prototype-ui .campus-admin .admin-current-time { font-variant-numeric: tabular-nums; }
@media (min-width: 761px) and (max-width: 990px) {
  .prototype-ui .campus-admin .admin-topbar .admin-current-time { display: none; }
}
@media (max-width: 760px) {
  .prototype-ui .utility.campus-utility { padding-inline: 16px; min-height: 24px; }
  .prototype-ui .student-header.campus-student-header {
    padding: 8px 16px 0;
    height: auto;
    gap: 3px 12px;
    align-items: center;
  }
  .prototype-ui .campus-student-header .brand { --brand-width: 112px; }
  .prototype-ui .campus-student-header .brand-caption { font-size: 10px; }
  .prototype-ui .campus-student-header nav {
    display: flex;
    justify-content: space-between;
    width: 100%;
    gap: 4px;
    min-height: 44px;
  }
  .prototype-ui .campus-student-header nav a { font-size: clamp(12px, 3.5vw, 14px); min-height: 44px; }
  .prototype-ui .campus-admin .admin-sidebar { padding: 6px 16px; gap: 0; }
  .prototype-ui .campus-admin .admin-brand-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0;
    border: 0;
  }
  .prototype-ui .campus-admin .admin-brand-row .brand { --brand-width: 108px; }
  .prototype-ui .campus-admin .navigation-toggle {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 6px 10px;
    background: transparent;
    border: 1px solid var(--app-border);
    border-radius: 6px;
    color: var(--app-nav);
    font: inherit;
    font-size: 14px;
  }
  .prototype-ui .campus-admin .navigation-toggle .icon { width: 16px; height: 16px; }
  .prototype-ui .campus-admin .navigation-chevron { transform: rotate(90deg); }
  .prototype-ui .campus-admin .navigation-toggle[aria-expanded=true] .navigation-chevron { transform: rotate(-90deg); }
  .prototype-ui .campus-admin .admin-sidebar nav { display: none; }
  .prototype-ui .campus-admin .admin-sidebar nav.navigation-open {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 3px;
    margin: 8px 0 2px;
    max-height: 50vh;
    overflow: auto;
  }
  .prototype-ui .campus-admin .admin-sidebar nav > a { min-height: 44px; padding: 6px 8px; white-space: normal; }
  .prototype-ui .campus-admin .admin-topbar { height: auto; padding: 6px 16px; }
  .prototype-ui .campus-admin .admin-topbar > div { justify-content: flex-end; gap: 8px; }
  .prototype-ui .campus-admin .admin-topbar .admin-current-time { display: none; }
  .prototype-ui .campus-admin .admin-topbar .icon-btn { margin: 0 auto 0 0; }
}
</style>
