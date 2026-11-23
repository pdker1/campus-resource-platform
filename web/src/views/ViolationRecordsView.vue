<script setup lang="ts">
import {computed,ref} from 'vue'
import {useRoute} from 'vue-router'
import {ElButton,ElDialog,ElPagination,ElTable,ElTableColumn} from 'element-plus'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/pagination/style/css'
import 'element-plus/es/components/table/style/css'
import BrandHeader from '@/components/BrandHeader.vue'
import UiIcon from '@/components/UiIcon.vue'
import {myViolations,adminViolations,suspensions,studentRestriction,revokeViolation} from '@/api/violation'
import {restriction} from '@/api/reservation'
import {students} from '@/api/student'
import {useSessionStore} from '@/stores/session'
import {useVisiblePolling} from '@/composables/useVisiblePolling'
import {beijingTime} from '@/utils/reservation'
import {feedback,isUncertain,characterLength} from '@/utils/auth-feedback'
import type {Student} from '@/types/student'
import type {Violation,AdminViolation,Suspension} from '@/types/violation'
import type {Restriction} from '@/types/reservation'
const route=useRoute(),isAdmin=computed(()=>route.path.startsWith('/admin'))
const session=useSessionStore()
const selected=ref(typeof route.query.studentId==='string'?route.query.studentId:''),people=ref<Student[]>([]),peopleReady=ref(false)
const rows=ref<(Violation|AdminViolation)[]>([]),penalties=ref<Suspension[]>([]),current=ref<Restriction|null>(null),total=ref(0),penaltyTotal=ref(0),page=ref(1),penaltyPage=ref(1),revoked=ref('')
const loading=ref(false),error=ref(''),message=ref(''),dialog=ref(false),target=ref<Violation|null>(null),reason=ref(''),saving=ref(false),uncertain=ref(false),saveError=ref('')
let generation=0
async function load() {
  if(saving.value)return
  const run=++generation;loading.value=true;error.value=''
  try {
    if(isAdmin.value&&!peopleReady.value) {
      const values:Student[]=[];let next=1,count=0
      do {const result=await students({pageNo:next,pageSize:100});values.push(...result.items);count=result.total;next++}while(values.length<count)
      if(run!==generation)return;people.value=values;peopleReady.value=true
    }
    const filter={pageNo:page.value,pageSize:20,revoked:revoked.value===''?undefined:revoked.value==='true'}
    const value=isAdmin.value?await adminViolations({...filter,studentId:selected.value||undefined}):await myViolations(filter)
    if(run!==generation)return;rows.value=value.items;total.value=value.total
    if(!isAdmin.value||selected.value) {
      const [state,history]=await Promise.all([isAdmin.value?studentRestriction(selected.value):restriction(),suspensions(isAdmin.value?selected.value:null,penaltyPage.value)])
      if(run!==generation)return;current.value=state;penalties.value=history.items;penaltyTotal.value=history.total
    } else {current.value=null;penalties.value=[];penaltyTotal.value=0}
  }catch(failure){if(run===generation)error.value=feedback(failure)}finally{if(run===generation)loading.value=false}
}
function search(){page.value=1;penaltyPage.value=1;current.value=null;penalties.value=[];void load()}
function name(id:string){const row=rows.value.find(item=>item.id===id);return row&&'studentName'in row?`${row.studentName} / ${row.loginName}`:''}
function open(id:string){target.value=rows.value.find(item=>item.id===id)||null;reason.value='';saveError.value='';uncertain.value=false;dialog.value=true}
async function revoke() {
  if(!target.value||saving.value||uncertain.value)return
  if(!reason.value.trim()||characterLength(reason.value)>500){saveError.value='请填写撤销原因，最多500字符';return}
  saving.value=true;saveError.value=''
  try{await revokeViolation(target.value.id,reason.value);dialog.value=false;message.value='违约已撤销，相关停约已重新计算；原预约取消事实保留。';saving.value=false;await load()}
  catch(failure){uncertain.value=isUncertain(failure);saveError.value=feedback(failure)+(uncertain.value?'；请关闭弹窗并刷新违约、处罚及操作记录核对。':'')}
  finally{saving.value=false}
}
useVisiblePolling(load)
</script>
<template><BrandHeader/><main class="page-container auth-page resource-page"><nav class="resource-tabs"><RouterLink :to="isAdmin?'/admin':'/student/account'">{{isAdmin?'管理工作台':'我的资料'}}</RouterLink><RouterLink v-if="!isAdmin" to="/student/reservations">我的预约</RouterLink><span class="active">违约与停约</span></nav><p class="eyebrow">VIOLATIONS & RESTRICTIONS</p><h1>{{isAdmin?'违约处理':'每一次赴约，都值得珍惜。'}}</h1><p class="page-description">{{isAdmin?'核对未签到记录，纠正误判并同步处理预约资格。':'查看自己的预约资格、违约记录与处理结果。'}}</p>
<div v-if="!isAdmin" class="credit-overview" :class="{restricted:current?.isSuspended}"><div class="credit-symbol"><UiIcon name="shield"/></div><div><span class="eyebrow">CURRENT STATUS</span><h2>{{current?.isSuspended?'新增预约已暂停':current?'当前无违约停约':'正在查询预约资格'}}</h2><p>{{current?.isSuspended?`预计 ${beijingTime(current.suspendedUntil!)} 恢复。已有预约请继续按时履行。`:'请按时到场签到，共同维护公平有序的自习环境。'}}</p></div><span class="badge" :class="current?.isSuspended?'red':'green'">{{current?.isSuspended?'停约中':'按现有资格使用'}}</span></div><aside v-if="!isAdmin" class="rules-card credit-rule-summary"><h3><UiIcon name="info"/>规则说明</h3><ol><li>开始后15分钟仍未签到，取消预约并记一次违约。</li><li>滚动30天内达到3次有效违约，暂停新增预约7天。</li><li>停约期间已有预约保留，请继续按时履约。</li><li>如记录有误，请联系系统管理员处理。</li></ol></aside>
<section class="account-panel"><form class="resource-filters" @submit.prevent="search"><label v-if="isAdmin">学生<select v-model="selected" :disabled="loading"><option value="">全校违约</option><option v-for="person in people" :key="person.id" :value="person.id">{{person.name}} / {{person.loginName}}</option></select></label><label>撤销情况<select v-model="revoked"><option value="">全部</option><option value="false">未撤销</option><option value="true">已撤销</option></select></label><button class="primary-button" :disabled="loading||saving">查询</button><button type="button" class="secondary-button" :disabled="loading||saving" @click="load">刷新</button></form>
<p v-if="error" class="form-error" role="alert">{{error}}</p><p v-if="message" class="form-success" role="status">{{message}}</p><p v-if="loading" class="muted" role="status">正在加载…</p>
<ElTable :data="rows" row-key="id" empty-text="当前条件下暂无违约"><ElTableColumn prop="id" label="违约编号" width="100"/><ElTableColumn v-if="isAdmin" label="学生" min-width="200"><template #default="scope">{{name(scope.row.id)}}</template></ElTableColumn><ElTableColumn label="空间 / 座位" min-width="210"><template #default="scope">{{scope.row.roomName}} / {{scope.row.seatCode}}<br/><small>预约 {{scope.row.reservationId}} · {{scope.row.usageDate}}</small></template></ElTableColumn><ElTableColumn label="发生时间（北京时间）" min-width="190"><template #default="scope">{{beijingTime(scope.row.occurredAt)}}</template></ElTableColumn><ElTableColumn label="处理结果" min-width="220"><template #default="scope"><span>{{scope.row.revokedAt?'已撤销':'未撤销'}}</span><p v-if="scope.row.revokedAt" class="muted">{{beijingTime(scope.row.revokedAt)}}<br/>原因：{{scope.row.revocationReason}}</p></template></ElTableColumn><ElTableColumn v-if="isAdmin&&session.has('violation.manage')" label="操作" width="120"><template #default="scope"><ElButton v-if="!scope.row.revokedAt" link type="primary" :disabled="saving||loading" @click="open(scope.row.id)">撤销误判</ElButton></template></ElTableColumn></ElTable><ElPagination v-model:current-page="page" :page-size="20" :total="total" :disabled="loading||saving" layout="total,prev,pager,next" @current-change="load"/>
</section>
<section class="account-panel seat-section"><h2>停约状态与原组成依据</h2><p v-if="isAdmin&&!selected" class="muted">选择学生后，可查看当前限制及其全部停约触发记录。</p><template v-else><p v-if="current?.isSuspended" class="notice">暂停新增预约，预计恢复：{{beijingTime(current.suspendedUntil!)}}。已有预约仍可履行，仍可登录和查询。</p><p v-else-if="current" class="form-success">当前没有生效中的违约停约；新增预约仍须满足资格、密码及资源规则。</p><ElTable :data="penalties" row-key="id" empty-text="暂无停约触发记录"><ElTableColumn label="触发 / 原恢复时间" min-width="240"><template #default="scope">{{beijingTime(scope.row.triggeredAt)}}<br/>→ {{beijingTime(scope.row.suspendedUntil)}}</template></ElTableColumn><ElTableColumn label="原组成违约编号" min-width="190"><template #default="scope">{{scope.row.basisViolationIds.join(' / ')}}</template></ElTableColumn><ElTableColumn label="依据状态" min-width="200"><template #default="scope">{{scope.row.isValid?'依据有效（是否到期见当前限制）':'依据不足，已失效'}}<p v-if="scope.row.invalidatedAt" class="muted">{{beijingTime(scope.row.invalidatedAt)}}</p></template></ElTableColumn></ElTable><ElPagination v-model:current-page="penaltyPage" :page-size="20" :total="penaltyTotal" :disabled="loading||saving" layout="total,prev,pager,next" @current-change="load"/></template></section>
<ElDialog v-model="dialog" title="撤销误判违约" width="min(620px,94vw)" :show-close="!saving" :close-on-click-modal="false" :close-on-press-escape="!saving"><p>{{target?.roomName}} / {{target?.seatCode}} · 违约 {{target?.id}}</p><p class="notice">撤销将重算全部受影响停约，保留原组成依据及取消事实，不恢复预约。</p><form class="auth-form" @submit.prevent="revoke"><label>撤销原因<textarea v-model="reason" rows="4" :disabled="saving||uncertain" required/><small>必填，最多500字符</small></label><p v-if="saveError" class="form-error" role="alert">{{saveError}}</p><div><ElButton type="primary" native-type="submit" :loading="saving" :disabled="uncertain">确认撤销</ElButton><ElButton :disabled="saving" @click="dialog=false">取消</ElButton></div></form></ElDialog>
</main></template>
