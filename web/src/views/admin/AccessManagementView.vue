<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElButton, ElDialog, ElPagination } from 'element-plus'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/pagination/style/css'
import { permissions, roles, saveRole, managementAccounts, createManagementAccount, assignManagementGrants } from '@/api/access'
import { adminRooms } from '@/api/resource'
import ClassroomApplicantGrants from '@/components/ClassroomApplicantGrants.vue'
import { feedback, isUncertain } from '@/utils/auth-feedback'
import { newPasswordError } from '@/utils/password-validation'
import { useSessionStore } from '@/stores/session'
import type { Permission, ManagementRole, ManagementAccount } from '@/types/access'
import type { Room } from '@/types/resource'
const session=useSessionStore(), catalog=ref<Permission[]>([]), roleRows=ref<ManagementRole[]>([]), accounts=ref<ManagementAccount[]>([]), rooms=ref<Room[]>([])
const page=ref(1),total=ref(0),loading=ref(false),busy=ref(false),error=ref(''),message=ref(''),saveError=ref(''),uncertain=ref(false)
const roleOpen=ref(false),roleId=ref<string|null>(null),roleVersion=ref('')
const roleForm=reactive({name:'',scopeType:'ASSIGNED_ROOMS',permissions:[] as string[]})
const accountOpen=ref(false),selected=ref<ManagementAccount|null>(null)
const accountForm=reactive({loginName:'',email:'',initialPassword:'',roleIds:[] as string[],roomIds:[] as string[]})
const editablePermissions=computed(()=>catalog.value.filter(p=>!p.reserved))
const ownRoles=computed(()=>accounts.value.find(a=>a.id===session.identity?.accountId)?.roleIds || [])
async function load() {
  loading.value=true;error.value=''
  try {
    const [p,r,a]=await Promise.all([permissions(),roles(),managementAccounts(page.value)])
    catalog.value=p;roleRows.value=r;accounts.value=a.items;total.value=a.total
    const values:Room[]=[];let n=1,count=0
    do {const result=await adminRooms({pageNo:n++,pageSize:100});values.push(...result.items);count=result.total}while(values.length<count)
    rooms.value=values
  }catch(failure){error.value=feedback(failure)}finally{loading.value=false}
}
function openRole(role?:ManagementRole) {
  roleId.value=role?.id||null;roleVersion.value=role?.version||''
  Object.assign(roleForm,{name:role?.name||'',scopeType:role?.scopeType||'ASSIGNED_ROOMS',permissions:[...(role?.permissions||[])]})
  saveError.value='';uncertain.value=false;roleOpen.value=true
}
function preset(kind: 'operations' | 'manager' | 'worker') {
  const templates = {
    operations: {name:'运营只读',scopeType:'ALL_ROOMS',permissions:['resource.read','reservation.read','repair.read','statistics.read']},
    manager: {name:'教室管理员',scopeType:'ASSIGNED_ROOMS',permissions:['resource.read','resource.manage','reservation.read','repair.read','repair.process','classroom.review']},
    worker: {name:'维修人员',scopeType:'ASSIGNED_ROOMS',permissions:['resource.read','repair.work']},
  }
  Object.assign(roleForm,templates[kind])
}
async function submitRole() {
  if(busy.value||uncertain.value)return;busy.value=true;saveError.value=''
  try {await saveRole(roleId.value,{...roleForm,expectedVersion:roleId.value?roleVersion.value:undefined});roleOpen.value=false;message.value='角色已保存，现有会话下次请求即使用新授权。';await load()}
  catch(failure){uncertain.value=isUncertain(failure);saveError.value=feedback(failure)+(uncertain.value?'；请关闭并刷新核对，勿重复保存。':'')}finally{busy.value=false}
}
function openAccount(account?:ManagementAccount) {
  selected.value=account||null;Object.assign(accountForm,{loginName:account?.loginName||'',email:account?.email||'',initialPassword:'',roleIds:[...(account?.roleIds||[])],roomIds:[...(account?.roomIds||[])]})
  saveError.value='';uncertain.value=false;accountOpen.value=true
}
async function submitAccount() {
  if(busy.value||uncertain.value)return
  saveError.value=''
  if(!selected.value) {const problem=newPasswordError(accountForm.initialPassword,accountForm.initialPassword);if(problem){saveError.value=problem;return}}
  busy.value=true
  try {
    if(selected.value)await assignManagementGrants(selected.value.id,{roleIds:accountForm.roleIds,roomIds:accountForm.roomIds,expectedVersion:selected.value.version})
    else await createManagementAccount({...accountForm})
    accountForm.initialPassword='';accountOpen.value=false;message.value='管理账号授权已保存。';await load()
  }catch(failure){uncertain.value=isUncertain(failure);saveError.value=feedback(failure)+(uncertain.value?'；请关闭并刷新核对，勿重复新建。':'')}finally{busy.value=false}
}
onMounted(load)
</script>
<template>
  <div class="account-heading"><div><p class="eyebrow">ACCESS MANAGEMENT</p><h1>角色与管理账号</h1></div><ElButton :disabled="loading||busy" @click="load">刷新</ElButton></div>
  <p class="notice">先建立角色，再为管理账号选择角色及教室。教室范围按每项权限合并；全校只读不会扩大另一角色的教室写入范围。系统专有权限仅属于系统管理员。</p>
  <p v-if="error" class="form-error" role="alert">{{error}}</p><p v-if="message" class="form-success" role="status">{{message}}</p>
  <section class="account-panel"><div class="account-heading"><h2>角色</h2><ElButton type="primary" :disabled="loading||busy" @click="openRole()">新建角色</ElButton></div>
    <div v-for="role in roleRows" :key="role.id" class="access-row"><div><strong>{{role.name}}</strong><p>{{role.scopeType==='ALL_ROOMS'?'全校范围':'账号分配的教室'}} · {{role.permissions.length}} 项权限{{role.builtin?' · 系统角色不可编辑':''}}</p><small>{{role.permissions.map(key=>catalog.find(p=>p.key===key)?.label||key).join('、')}}</small></div><ElButton v-if="!role.builtin" :disabled="busy||ownRoles.includes(role.id)" @click="openRole(role)">编辑</ElButton></div>
  </section>
  <section class="account-panel"><div class="account-heading"><h2>管理账号与教室分配</h2><ElButton type="primary" :disabled="loading||busy" @click="openAccount()">新建管理账号</ElButton></div>
    <p class="form-help">普通学生不能分配管理角色。全校范围权限覆盖所有教室。整教室初审只限账号已分配的教室，系统管理员也须逐间分配。维修执行须显式授予执行角色并分配教室。自己的角色和教室分配不可修改。新账号密码由系统管理者安全交付，可通过“修改密码”更换。</p>
    <div v-for="account in accounts" :key="account.id" class="access-row"><div><strong>{{account.loginName}}</strong> · {{account.email}}<p>角色：{{account.roleIds.map(id=>roleRows.find(r=>r.id===id)?.name||id).join('、')||'无管理权限'}}</p><small>分配教室：{{account.roomIds.map(id=>rooms.find(r=>r.id===id)?.name||`教室 ${id}（已注销或不可见）`).join('、')||'未分配'}}</small></div><ElButton :disabled="busy||account.id===session.identity?.accountId" @click="openAccount(account)">{{account.id===session.identity?.accountId?'当前账号':'调整授权'}}</ElButton></div>
    <ElPagination v-model:current-page="page" :page-size="20" :total="total" layout="prev,pager,next,total" @current-change="load"/>
  </section>
  <ClassroomApplicantGrants v-if="session.has('classroom.configure')" />
  <ElDialog v-model="roleOpen" :title="roleId?'编辑角色':'新建角色'" width="min(720px,96vw)" :close-on-click-modal="false"><form class="auth-form" @submit.prevent="submitRole">
    <div v-if="!roleId" class="button-row"><ElButton @click="preset('manager')">填入教室管理员示例</ElButton><ElButton @click="preset('worker')">填入维修人员示例</ElButton><ElButton @click="preset('operations')">填入运营只读示例</ElButton></div>
    <label>角色名称<input v-model="roleForm.name" maxlength="50" required :disabled="busy"/></label>
    <label>教室数据范围<select v-model="roleForm.scopeType" :disabled="busy"><option value="ASSIGNED_ROOMS">账号分配的教室</option><option value="ALL_ROOMS">全校（教室写入权限不可使用）</option></select></label>
    <p class="form-help">空间、预约、维修和整教室初审按教室范围授权；学生、违约、统计、审计是全校读取或管理能力。授予写入时需同时勾选对应读取权限，维修读取还需空间读取。</p>
    <fieldset class="access-permissions"><legend>可授予权限</legend><label v-for="permission in editablePermissions" :key="permission.key"><input v-model="roleForm.permissions" type="checkbox" :value="permission.key" :disabled="busy"/>{{permission.label}}</label></fieldset>
    <p v-if="saveError" class="form-error" role="alert">{{saveError}}</p><ElButton native-type="submit" type="primary" :loading="busy" :disabled="uncertain">保存角色</ElButton>
  </form></ElDialog>
  <ElDialog v-model="accountOpen" :title="selected?'调整角色与教室':'新建管理账号'" width="min(680px,96vw)" :close-on-click-modal="false"><form class="auth-form" @submit.prevent="submitAccount">
    <template v-if="!selected"><label>管理账号<input v-model="accountForm.loginName" pattern="[A-Za-z0-9_.-]+" maxlength="32" required :disabled="busy" autocomplete="off"/></label><label>登记邮箱<input v-model="accountForm.email" type="email" maxlength="254" required :disabled="busy"/></label><label>初始密码<input v-model="accountForm.initialPassword" type="password" minlength="8" maxlength="64" required :disabled="busy" autocomplete="new-password"/></label></template>
    <label>角色（可多选）<select v-model="accountForm.roleIds" multiple size="5" :disabled="busy"><option v-for="role in roleRows" :key="role.id" :value="role.id">{{role.name}} · {{role.scopeType==='ALL_ROOMS'?'全校':'分配教室'}}</option></select></label>
    <label>分配教室（可多选）<select v-model="accountForm.roomIds" multiple size="8" :disabled="busy"><option v-for="room in rooms.filter(r=>r.resourceStatus!=='ARCHIVED'||accountForm.roomIds.includes(r.id))" :key="room.id" :value="room.id">{{room.name}}{{room.resourceStatus==='ARCHIVED'?'（已注销，可移除）':''}} · {{room.campusName}} / {{room.buildingName}} / {{room.floorLabel}}</option></select></label>
    <p class="form-help">按 Ctrl/Command 可选择多项。清空角色会撤销该账号的管理能力；不会使其获得学生身份。</p>
    <p v-if="saveError" class="form-error" role="alert">{{saveError}}</p><ElButton native-type="submit" type="primary" :loading="busy" :disabled="uncertain">保存账号与授权</ElButton>
  </form></ElDialog>
</template>
<style scoped>
.access-row{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:20px 0;border-bottom:1px solid #e5e9ef}.access-row>div{min-width:0;overflow-wrap:anywhere}.access-row p{margin:8px 0}.access-permissions{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px;border:1px solid #d9e1eb;padding:20px}.access-permissions label{display:flex;gap:8px;align-items:center}.access-permissions input{width:auto}select[multiple]{min-height:130px}.account-panel{margin-top:24px}
</style>
