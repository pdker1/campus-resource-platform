<script setup lang="ts">
import { onMounted, onUnmounted, reactive, ref } from 'vue'
import { ElButton, ElDialog, ElPagination, ElTable, ElTableColumn } from 'element-plus'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/table/style/css'
import 'element-plus/es/components/pagination/style/css'
import BrandHeader from '@/components/BrandHeader.vue'
import { useSessionStore } from '@/stores/session'
const session=useSessionStore()
import ManagementStateDialog, {type StateTarget} from '@/components/ManagementStateDialog.vue'
import { departments } from '@/api/resource'
import { students, student, createStudent, importStudents, resetStudentPassword } from '@/api/student'
import { feedback, isUncertain } from '@/utils/auth-feedback'
import { ApiError } from '@/api/errors'
import { characterLength, newPasswordError } from '@/utils/password-validation'
import { studentFieldsError } from '@/utils/student-validation'
import type { Student, StudentCreateInput } from '@/types/student'
import type { Department } from '@/types/resource'
import type { FieldError } from '@/types/api'

const rows=ref<Student[]>([]), depts=ref<Department[]>([]), page=ref(1), total=ref(0), loading=ref(false), error=ref(''), message=ref('')
const filters=reactive({keyword:'',departmentId:'',qualificationStatus:'' as Student['qualificationStatus'] | ''})
const dialog=ref(false), kind=ref<'create' | 'import' | 'reset'>('create'), saving=ref(false), uncertain=ref(false), saveError=ref(''), rowErrors=ref<FieldError[]>([])
const selected=ref<Student | null>(null), detail=ref<Student | null>(null), detailOpen=ref(false), detailLoading=ref(false), dictReady=ref(false)
const form=reactive<StudentCreateInput>({loginName:'',name:'',departmentId:'',email:'',initialPassword:''})
const resetForm=reactive({identityVerified:false,reason:'',temporaryPassword:''})
const file=ref<File | null>(null), fileInput=ref<HTMLInputElement | null>(null)
const stateOpen=ref(false),stateTarget=ref<StateTarget|null>(null)
const wideTable=ref(false)
let tableMedia:MediaQueryList|undefined
function syncTableLayout() {wideTable.value=tableMedia?.matches ?? false}
function openDisable(id:string) {const value=rows.value.find(row=>row.id===id);if(value){stateTarget.value={kind:'student',id,label:`${value.name}（${value.loginName}）`,desired:'DISABLED'};stateOpen.value=true}}
function stateSaved(){message.value='学生资格已停用，相关预约及登录已同步处理。';void load()}
let generation=0, detailGeneration=0
async function load() {
  const current=++generation;loading.value=true;error.value='';rows.value=[];total.value=0
  try {
    if(!dictReady.value) {depts.value=await departments();dictReady.value=true}
    const result=await students({pageNo:page.value,pageSize:20,keyword:filters.keyword || undefined,departmentId:filters.departmentId || undefined,qualificationStatus:filters.qualificationStatus || undefined})
    if(current===generation) {rows.value=result.items;total.value=result.total}
  } catch(failure) {if(current===generation)error.value=feedback(failure)} finally {if(current===generation)loading.value=false}
}
function search() {page.value=1;void load()}
function clearFilters() {Object.assign(filters,{keyword:'',departmentId:'',qualificationStatus:''});search()}
function clearSecretFields() {form.initialPassword='';resetForm.temporaryPassword='';file.value=null;if(fileInput.value)fileInput.value.value=''}
function open(mode: 'create' | 'import' | 'reset',id?: string) {
  if(saving.value) return
  selected.value=id?rows.value.find(item=>item.id===id) || null:null
  if(mode==='reset' && !selected.value) return
  kind.value=mode;saveError.value='';rowErrors.value=[];uncertain.value=false;file.value=null
  Object.assign(form,{loginName:'',name:'',departmentId:'',email:'',initialPassword:''})
  Object.assign(resetForm,{identityVerified:false,reason:'',temporaryPassword:''});dialog.value=true
}
async function showDetail(id: string) {
  const current=++detailGeneration;detail.value=null;detailOpen.value=true;detailLoading.value=true;error.value=''
  try {const result=await student(id);if(current===detailGeneration)detail.value=result}
  catch(failure) {if(current===detailGeneration){error.value=feedback(failure);detailOpen.value=false}}
  finally {if(current===detailGeneration)detailLoading.value=false}
}
function chooseFile(event: Event) {file.value=(event.target as HTMLInputElement).files?.[0] || null;saveError.value='';rowErrors.value=[]}
function showErrors(failure: unknown) {
  saveError.value=feedback(failure);uncertain.value=isUncertain(failure)
  if(failure instanceof ApiError && typeof failure.data==='object' && failure.data!==null && 'fieldErrors' in failure.data && Array.isArray(failure.data.fieldErrors)) {
    rowErrors.value=failure.data.fieldErrors.filter((item):item is FieldError=>typeof item==='object' && item!==null && 'field' in item && typeof item.field==='string' && 'message' in item && typeof item.message==='string')
    if(rowErrors.value.length)saveError.value=failure.message
  }
  if(uncertain.value)saveError.value+='；请关闭窗口，刷新名单或核对操作记录，不要重复提交。'
}
async function save() {
  if(saving.value || uncertain.value) return
  saveError.value='';rowErrors.value=[]
  if(kind.value==='create') saveError.value=studentFieldsError(form) || newPasswordError(form.initialPassword,form.initialPassword)
  else if(kind.value==='import') {
    if(!file.value)saveError.value='请选择CSV文件'
    else if(file.value.size>1048576)saveError.value='CSV文件不能超过1 MiB'
    else saveError.value=newPasswordError(form.initialPassword,form.initialPassword)
  } else {
    if(!resetForm.identityVerified)saveError.value='请先线下核验校园卡或学生证，并确认已核验身份'
    else if(!resetForm.reason.trim() || characterLength(resetForm.reason)>500)saveError.value='请填写重置原因，最多500个字符'
    else saveError.value=newPasswordError(resetForm.temporaryPassword,resetForm.temporaryPassword)
  }
  if(saveError.value) return
  saving.value=true;message.value=''
  try {
    if(kind.value==='create') {await createStudent({...form});message.value='学生登记成功，请线下交付初始密码。'}
    else if(kind.value==='import' && file.value) {const result=await importStudents(file.value,form.initialPassword);message.value=`已完整导入${result.importedCount}名学生，请线下交付初始密码。`}
    else if(kind.value==='reset' && selected.value) {await resetStudentPassword(selected.value.id,{...resetForm});message.value='临时密码已设置，学生旧登录已失效，请线下交付临时密码。'}
    dialog.value=false;clearSecretFields();await load()
  } catch(failure) {showErrors(failure)} finally {saving.value=false}
}
function date(value: string) {return new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}
function fieldLabel(field: string) {const labels:Record<string,string>={loginName:'学号',name:'姓名',departmentId:'所属院系',email:'邮箱',file:'文件',initialPassword:'初始密码'};return labels[field] || field}
onMounted(()=>{
  tableMedia=window.matchMedia('(min-width: 1100px)')
  syncTableLayout()
  tableMedia.addEventListener('change',syncTableLayout)
  void load()
})
onUnmounted(()=>tableMedia?.removeEventListener('change',syncTableLayout))
</script>

<template>
  <BrandHeader />
  <main class="page-container auth-page resource-page">
    <RouterLink to="/admin" class="card-link">← 返回管理工作台</RouterLink>
    <div class="account-heading"><div><p class="eyebrow">STUDENT DIRECTORY</p><h1>学生名单</h1></div><div class="account-links"><ElButton :disabled="!dictReady || loading" v-if="session.has('student.manage')" @click="open('import')">CSV整批导入</ElButton><ElButton type="primary" :disabled="!dictReady || loading" v-if="session.has('student.manage')" @click="open('create')">新增学生</ElButton></div></div>
    <section class="account-panel">
      <form class="resource-filters" @submit.prevent="search">
        <label>学号或姓名<input v-model="filters.keyword" placeholder="输入学号或姓名关键词" /></label>
        <label>所属院系<select v-model="filters.departmentId"><option value="">全部院系</option><option v-for="dept in depts" :key="dept.id" :value="dept.id">{{ dept.name }}</option></select></label>
        <label>使用资格<select v-model="filters.qualificationStatus"><option value="">全部资格</option><option value="ENABLED">正常</option><option value="DISABLED">已停用</option></select></label>
        <div class="filter-actions"><ElButton native-type="submit" type="primary" :loading="loading">查询</ElButton><ElButton :disabled="loading" @click="clearFilters">重置筛选</ElButton></div>
      </form>
      <p v-if="error" class="form-error" role="alert">{{ error }} <ElButton @click="load">重新加载</ElButton></p><p v-if="message" class="form-success" role="status">{{ message }}</p>
      <ElTable class="student-directory-table" :data="rows" row-key="id" :max-height="560" scrollbar-always-on :empty-text="loading?'正在加载…':error?'加载失败':'当前条件下暂无学生'">
        <ElTableColumn prop="loginName" label="学号" min-width="150" /><ElTableColumn prop="name" label="姓名" min-width="120" /><ElTableColumn prop="departmentName" label="所属院系" min-width="180" /><ElTableColumn prop="email" label="邮箱" min-width="210" />
        <ElTableColumn label="资格" width="100"><template #default="scope">{{ scope.row.qualificationStatus==='ENABLED'?'正常':'已停用' }}</template></ElTableColumn>
        <ElTableColumn label="密码状态" min-width="130"><template #default="scope">{{ scope.row.mustChangePassword?'需主动改密':'已设置' }}</template></ElTableColumn>
        <ElTableColumn label="操作" width="230" :fixed="wideTable?'right':false"><template #default="scope"><div class="student-row-actions"><ElButton link type="primary" @click="showDetail(scope.row.id)">查看</ElButton><ElButton v-if="session.has('student.manage')" link type="primary" @click="open('reset',scope.row.id)">重置密码</ElButton><ElButton v-if="session.has('student.manage')&&scope.row.qualificationStatus==='ENABLED'" link type="danger" @click="openDisable(scope.row.id)">停用资格</ElButton><RouterLink v-if="session.has('violation.read')" :to="{path:'/admin/violations',query:{studentId:scope.row.id}}" class="text-button">违约与停约</RouterLink></div></template></ElTableColumn>
      </ElTable>
      <ElPagination v-model:current-page="page" :page-size="20" :total="total" :disabled="loading" layout="prev, pager, next, total" @current-change="load" />
    </section>
    <ElDialog v-model="dialog" class="student-editor-dialog" :title="kind==='create'?'新增学生':kind==='import'?'CSV整批导入学生':'人工重置学生密码'" width="min(720px,94vw)" :show-close="!saving" :close-on-click-modal="false" :close-on-press-escape="!saving" @closed="clearSecretFields">
      <form class="auth-form student-editor-form" @submit.prevent="save">
        <template v-if="kind==='create'">
          <div class="student-create-fields">
          <label>学号<input v-model="form.loginName" :disabled="saving" required /><small>最多32字符，精确区分大小写</small></label><label>姓名<input v-model="form.name" :disabled="saving" required /></label>
          <label>所属院系<select v-model="form.departmentId" :disabled="saving" required><option value="">请选择院系</option><option v-for="dept in depts" :key="dept.id" :value="dept.id">{{ dept.name }}</option></select></label><label>邮箱<input v-model="form.email" :disabled="saving" type="email" required /></label>
          </div>
        </template>
        <template v-else-if="kind==='import'">
          <p class="notice">仅新增学生，不覆盖已有账号。任意一条错误则整批不导入。</p><p class="muted">UTF-8 CSV，可带BOM；列头及顺序：学号,姓名,所属院系,邮箱。每文件最多1 MiB、1000条数据记录（不计表头）。</p>
          <label>CSV文件<input ref="fileInput" type="file" accept=".csv,text/csv" :disabled="saving" required @change="chooseFile" /></label>
        </template>
        <template v-if="kind!=='reset'"><label>{{ kind==='import'?'本批学生初始密码':'初始密码' }}<input v-model="form.initialPassword" type="password" autocomplete="new-password" :disabled="saving" required /><small>8—64个字符，同时包含英文字母和数字；学生登录后须主动改密。</small></label></template>
        <template v-else>
          <p class="notice">重置对象：{{ selected?.name }}（{{ selected?.loginName }}）。成功后其旧登录全部失效，临时密码需线下交付。</p>
          <label class="verification-checkbox"><input v-model="resetForm.identityVerified" type="checkbox" :disabled="saving" required />已线下核验校园卡或学生证，确认学生身份</label>
          <label>重置原因<textarea v-model="resetForm.reason" rows="3" :disabled="saving" required /><small>必填，最多500字符</small></label><label>临时密码<input v-model="resetForm.temporaryPassword" type="password" autocomplete="new-password" :disabled="saving" required /><small>8—64个字符，同时包含英文字母和数字。</small></label>
        </template>
        <p v-if="saving && kind==='import'" class="muted" role="status">正在校验并导入，请等待完整结果，不要重复提交。</p>
        <p v-if="saveError" class="form-error" role="alert">{{ saveError }}</p>
        <ElTable v-if="rowErrors.length" :data="rowErrors" max-height="280"><ElTableColumn label="文件行号" width="100"><template #default="scope">{{ scope.row.rowNo || '—' }}</template></ElTableColumn><ElTableColumn label="字段" width="110"><template #default="scope">{{ fieldLabel(scope.row.field) }}</template></ElTableColumn><ElTableColumn prop="message" label="原因" min-width="240" /></ElTable>
        <div class="student-editor-actions"><ElButton native-type="submit" type="primary" :loading="saving" :disabled="uncertain">{{ kind==='import'?'确认整批导入':kind==='reset'?'确认重置':'确认新增' }}</ElButton><ElButton :disabled="saving" @click="dialog=false">取消</ElButton></div>
      </form>
    </ElDialog>
    <ManagementStateDialog v-model="stateOpen" :target="stateTarget" @saved="stateSaved" />
    <ElDialog v-model="detailOpen" title="学生资料 · 只读" width="min(700px,94vw)">
      <p v-if="detailLoading" role="status">正在加载学生资料…</p>
      <dl v-if="detail" class="identity-grid"><div><dt>学号</dt><dd>{{ detail.loginName }}</dd></div><div><dt>姓名</dt><dd>{{ detail.name }}</dd></div><div><dt>院系</dt><dd>{{ detail.departmentName }}</dd></div><div><dt>邮箱</dt><dd>{{ detail.email }}</dd></div><div><dt>使用资格</dt><dd>{{ detail.qualificationStatus==='ENABLED'?'正常':'已停用' }}</dd></div><div><dt>密码状态</dt><dd>{{ detail.mustChangePassword?'需主动改密':'已设置' }}</dd></div><div><dt>登记时间（北京时间）</dt><dd>{{ date(detail.createdAt) }}</dd></div></dl>
    </ElDialog>
  </main>
</template>

<style scoped>
.student-row-actions {
  display: grid;
  grid-template-columns: max-content max-content;
  justify-content: start;
  align-items: center;
  gap: 4px 18px;
}
.student-row-actions :deep(.el-button),
.student-row-actions .text-button {
  justify-content: flex-start;
  margin: 0;
  padding: 4px 0;
  min-height: 30px;
  font-size: 15px;
  line-height: 1.5;
  white-space: nowrap;
}
.student-directory-table :deep(.el-table__cell .cell) { overflow-wrap: anywhere; }
.student-editor-form { margin-top: 4px; gap: 22px; }
.student-create-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: 20px 24px;
  padding-bottom: 22px;
  border-bottom: 1px solid #d8e1ee;
}
.student-create-fields label { min-width: 0; }
.student-editor-actions {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 12px;
  padding-top: 18px;
  border-top: 1px solid #d8e1ee;
}
.student-editor-actions :deep(.el-button) { margin: 0; min-height: 44px; padding: 10px 20px; }
@media (max-width: 600px) {
  .student-create-fields { grid-template-columns: 1fr; gap: 18px; padding-bottom: 18px; }
  .student-editor-form { gap: 18px; }
  .student-editor-actions > :deep(.el-button) { flex: 1 1 auto; }
}
</style>
