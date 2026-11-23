<script setup lang="ts">
import {computed,ref,onMounted,onUnmounted,watch} from 'vue'
import {useRoute,useRouter} from 'vue-router'
import {ElDialog,ElButton} from 'element-plus'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/button/style/css'
import UniversityBrand from './UniversityBrand.vue'
import UiIcon from './UiIcon.vue'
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
watch(()=>route.path,()=>profileOpen.value=false)
const displayDialog=ref(false),rooms=ref<Room[]>([]),roomId=ref(''),displayLoading=ref(false)
async function chooseDisplay(){displayDialog.value=true;displayLoading.value=true;error.value='';try{const values:Room[]=[];let page=1,total=0;do{const value=await adminRooms({pageNo:page++,pageSize:100});values.push(...value.items);total=value.total}while(values.length<total);rooms.value=values;roomId.value=route.params.id&&values.some(r=>r.id===route.params.id)?String(route.params.id):values[0]?.id||''}catch(failure){error.value=feedback(failure)}finally{displayLoading.value=false}}
let timer:ReturnType<typeof setInterval>|undefined
onMounted(()=>{timer=setInterval(()=>now.value=Date.now(),1000)});onUnmounted(()=>clearInterval(timer))
</script>
<template>
  <div v-if="admin" class="admin-layout">
    <aside class="admin-sidebar"><UniversityBrand to="/admin"/><div class="admin-label">ADMINISTRATION</div><nav aria-label="管理导航"><RouterLink v-for="item in menu" :key="item.to" :to="item.to" :class="{active:active(item.to)}"><UiIcon :name="item.icon"/><span>{{item.label}}</span></RouterLink></nav><div class="admin-side-bottom"><a href="/login" target="_blank" rel="noopener"><UiIcon name="arrow"/>学生端 · 新窗口</a><span class="admin-avatar"><UiIcon name="user"/><span>{{session.identity?.loginName}}<small>按当前角色与教室授权</small></span></span></div></aside>
    <div class="admin-main"><header class="admin-topbar"><span>管理工作台 <i>/</i> {{current}}</span><div><span class="admin-current-time"><UiIcon name="clock"/>{{clock}}</span><button v-if="session.has('resource.read')" class="icon-btn" aria-label="打开教室展示" @click="chooseDisplay"><UiIcon name="screen"/></button><RouterLink to="/account/password" class="btn ghost">修改密码</RouterLink><button class="btn ghost" :disabled="busy" @click="signOut">退出登录</button></div></header><main id="main" class="admin-content"><p v-if="error" class="form-error" role="alert">{{error}}</p><slot/></main></div>
  </div>
  <template v-else>
    <div class="utility"><span>FUDAN UNIVERSITY <i/>让每一份专注，都有归处</span><span><UiIcon name="clock"/>{{clock}}</span></div>
    <header class="student-header"><UniversityBrand/><nav aria-label="学生主导航"><RouterLink to="/student/rooms" :class="{active:route.path.startsWith('/student/rooms')}">探索自习空间</RouterLink><RouterLink to="/student/reservations" :class="{active:route.path==='/student/reservations'}">我的预约</RouterLink><RouterLink to="/student/classroom-applications" :class="{active:route.path==='/student/classroom-applications'}">整教室申请</RouterLink><RouterLink to="/student/violations" :class="{active:route.path==='/student/violations'}">违约与资格</RouterLink></nav><details class="profile-menu" :open="profileOpen"><summary class="user-menu" @click.prevent="profileOpen=!profileOpen"><span class="avatar">{{session.identity?.name?.slice(-2)||'同学'}}</span><span>{{session.identity?.name}}<small>{{session.identity?.departmentName}}</small></span><UiIcon name="chevron"/></summary><div class="profile-dropdown"><RouterLink to="/student/account">我的资料</RouterLink><RouterLink to="/student/repairs">我的报修</RouterLink><RouterLink to="/account/password">修改密码</RouterLink><button :disabled="busy" @click="signOut">退出登录</button></div></details></header><p v-if="error" class="shell-error form-error" role="alert">{{error}}</p><slot/>
  </template>
  <ElDialog v-model="displayDialog" title="选择教室展示" width="min(520px,94vw)"><p class="form-help">在独立窗口显示指定自习室的当前小时签到码。</p><label>自习室<select v-model="roomId" :disabled="displayLoading"><option v-for="room in rooms" :key="room.id" :value="room.id">{{roomDisplayName(room)}}</option></select></label><p v-if="error" class="form-error">{{error}}</p><a v-if="roomId" :href="`/display/${roomId}`" target="_blank" rel="noopener" class="primary-button" @click="displayDialog=false">打开教室展示 ↗</a></ElDialog>
</template>
