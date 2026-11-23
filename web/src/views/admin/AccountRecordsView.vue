<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElTable, ElTableColumn, ElPagination, ElButton, ElDialog, ElMessageBox } from 'element-plus'
import 'element-plus/es/components/table/style/css'
import 'element-plus/es/components/pagination/style/css'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/dialog/style/css'
import { useRoute } from 'vue-router'
import BrandHeader from '@/components/BrandHeader.vue'
import { listLogs, listMail, readMail, retryMail } from '@/api/account'
import { useSessionStore } from '@/stores/session'
import { feedback } from '@/utils/auth-feedback'
import { hourLabel } from '@/utils/resource'
import type { MailSummary, MailDetail, OperationLog } from '@/types/account'

const route=useRoute(), isMail=computed(()=>route.name==='mock-emails')
const session=useSessionStore()
const canRetry=computed(()=>session.identity?.permissions?.includes('notification.manage')===true)
const retrying=ref(false)
const page=ref(1), total=ref(0), loading=ref(false), detailLoading=ref(false), error=ref('')
const rows=ref<(MailSummary | OperationLog)[]>([]), detail=ref<MailDetail | null>(null), dialog=ref(false)
const operation=ref<OperationLog | null>(null), operationDialog=ref(false)
let generation=0
async function load() {
  const current=++generation
  loading.value=true; error.value=''; rows.value=[]; total.value=0
  try {
    const result=isMail.value?await listMail(page.value):await listLogs(page.value)
    if (current===generation) { rows.value=result.items; total.value=result.total }
  } catch (failure) { if (current===generation) error.value=feedback(failure) }
  finally { if (current===generation) loading.value=false }
}
async function openMail(id: string) {
  detail.value=null; dialog.value=true; detailLoading.value=true; error.value=''
  try { detail.value=await readMail(id) }
  catch (failure) { error.value=feedback(failure); dialog.value=false }
  finally { detailLoading.value=false }
}
function formatTime(value: string) { return new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}) }
function openOperation(id: string) {
  const row=rows.value.find(item=>item.id===id)
  if(row && 'actionType' in row) {operation.value=row;operationDialog.value=true}
}
function hours(value: unknown): string {
  if(typeof value==='object' && value!==null && 'openHour' in value && 'closeHour' in value
    && typeof value.openHour==='number' && typeof value.closeHour==='number') return `${hourLabel(value.openHour)}—${hourLabel(value.closeHour)}`
  return '—'
}
function actionLabel(value: string) { const labels:Record<string,string>={EMAIL_RESET_PASSWORD:'邮箱自助重置密码',ADMIN_RESET_PASSWORD:'人工重置学生密码',UPDATE_ROOM_RULES:'调整空间开放时间',DISABLE_STUDENT:'停用学生资格',DISABLE_RESOURCE:'停用资源',ARCHIVE_RESOURCE:'注销资源',REVOKE_VIOLATION:'撤销误判违约',MANAGE_ACCESS:'调整管理授权',UPDATE_SYSTEM_SETTINGS:'调整系统参数',UPDATE_CLASSROOM_CONFIG:'调整整教室申请配置',RETRY_BOOKING_EMAIL:'重试预约邮件'}; return labels[value] || value }
function deliveryLabel(status: string) { const labels:Record<string,string>={MOCK_ONLY:'仅站内审计',PENDING:'等待投递',SENDING:'正在投递',ACCEPTED:'SMTP 已接收',RETRY:'等待重试',FAILED:'投递失败',UNCERTAIN:'结果不确定',SUPPRESSED:'已停止投递'}; return labels[status] || status }
async function retryDelivery(mail: MailDetail) {
  let reason: string
  try {
    const result=await ElMessageBox.prompt(mail.deliveryStatus==='UNCERTAIN'?'接收方可能已经收到邮件。请先核对收件端；继续重试可能重复送达，请填写核对结果及重试原因。':'请填写核对结果及重试原因。','重试预约邮件',{confirmButtonText:mail.deliveryStatus==='UNCERTAIN'?'接受重复风险并重试':'确认重试',inputValidator:value=>!!value?.trim() && [...value.trim()].length<=200 || '请填写 1–200 字原因'})
    reason=result.value.trim()
  } catch { return }
  retrying.value=true; error.value=''
  try { detail.value=await retryMail(mail.id,reason,mail.deliveryStatus==='UNCERTAIN'); await load() }
  catch(failure) { error.value=feedback(failure) }
  finally { retrying.value=false }
}
watch(()=>route.name,()=>{ page.value=1; detail.value=null; dialog.value=false; void load() })
onMounted(load)
</script>

<template>
  <BrandHeader />
  <main class="page-container auth-page">
    <RouterLink to="/admin" class="card-link">← 返回管理工作台</RouterLink>
    <div class="account-heading"><h1>{{ isMail?'邮件通知记录':'操作记录' }}</h1><ElButton :loading="loading" @click="load">刷新</ElButton></div>
    <p v-if="isMail" class="muted">“SMTP 已接收”表示邮件服务器已接受邮件，不代表学生已经读信。仅站内审计的记录不会补发。</p>
    <p v-if="error" role="alert" class="form-error">{{ error }}</p>
    <p v-if="loading" role="status" class="muted">正在加载…</p>
    <section class="account-panel">
      <ElTable :data="rows" :empty-text="loading?'正在加载…':error?'加载失败，请重试':'暂无记录'" row-key="id">
        <template v-if="isMail">
          <ElTableColumn prop="recipientEmail" label="收件邮箱" min-width="200" />
          <ElTableColumn prop="subject" label="标题" min-width="160" />
          <ElTableColumn prop="templateCode" label="邮件类型" min-width="180" />
          <ElTableColumn label="投递状态" min-width="145"><template #default="scope">{{ deliveryLabel(scope.row.deliveryStatus) }}</template></ElTableColumn>
          <ElTableColumn label="尝试次数" width="100"><template #default="scope">{{ scope.row.deliveryAttemptCount ?? '—' }}</template></ElTableColumn>
        </template>
        <template v-else>
          <ElTableColumn prop="objectLabel" label="操作对象" min-width="130" />
          <ElTableColumn label="操作类型" min-width="200"><template #default="scope">{{ actionLabel(scope.row.actionType) }}</template></ElTableColumn>
          <ElTableColumn label="操作来源" min-width="190"><template #default="scope">{{ scope.row.operationSource==='ADMIN'?'系统管理员':'邮箱自助找回' }}</template></ElTableColumn>
          <ElTableColumn label="结果" width="110"><template #default="scope">{{ scope.row.resultStatus==='SUCCESS'?'成功':scope.row.resultStatus }}</template></ElTableColumn>
        </template>
        <ElTableColumn label="发生时间（北京时间）" min-width="210"><template #default="scope">{{ formatTime(scope.row.occurredAt) }}</template></ElTableColumn>
        <ElTableColumn v-if="isMail" label="操作" width="100"><template #default="scope"><ElButton link type="primary" @click="openMail(scope.row.id)">查看正文</ElButton></template></ElTableColumn>
        <ElTableColumn v-else label="操作" width="100"><template #default="scope"><ElButton link type="primary" @click="openOperation(scope.row.id)">查看详情</ElButton></template></ElTableColumn>
      </ElTable>
      <ElPagination v-model:current-page="page" :page-size="20" :total="total" layout="prev, pager, next, total" :disabled="loading" @current-change="load" />
    </section>
    <ElDialog v-model="dialog" title="邮件通知详情" width="min(640px, 92vw)">
      <p v-if="detailLoading" role="status">正在加载…</p>
      <template v-if="detail">
        <p>收件邮箱：{{ detail.recipientEmail }}</p><p>标题：{{ detail.subject }}</p>
        <p>投递状态：{{ deliveryLabel(detail.deliveryStatus) }}<template v-if="detail.deliveryAttemptCount!==null"> · 累计尝试 {{ detail.deliveryAttemptCount }} / 本轮累计上限 {{ detail.deliveryAttemptLimit }}</template></p>
        <p v-if="detail.deliveryStatus==='RETRY' && detail.deliveryNextAttemptAt">下次尝试：{{ formatTime(detail.deliveryNextAttemptAt) }}</p>
        <p v-if="detail.deliveryAcceptedAt">SMTP 接收时间：{{ formatTime(detail.deliveryAcceptedAt) }}</p>
        <p v-if="detail.deliveryLastErrorCode">投递诊断代码：{{ detail.deliveryLastErrorCode }}</p>
        <p v-if="detail.deliveryStatus==='UNCERTAIN'">接收方可能已收到邮件，自动投递已暂停。请先核对收件端，显式重试可能重复送达。</p>
        <ElButton v-if="canRetry && ['FAILED','UNCERTAIN'].includes(detail.deliveryStatus)" :loading="retrying" @click="retryDelivery(detail)">核对后重试</ElButton>
        <p class="mail-body">{{ detail.body }}</p>
      </template>
    </ElDialog>
    <ElDialog v-model="operationDialog" title="操作记录详情" width="min(640px,92vw)">
      <template v-if="operation">
        <dl class="identity-grid"><div><dt>操作对象</dt><dd>{{ operation.objectLabel }}</dd></div><div><dt>操作类型</dt><dd>{{ actionLabel(operation.actionType) }}</dd></div><div><dt>操作者账号ID</dt><dd>{{ operation.operatorAccountId }}</dd></div><div><dt>发生时间（北京时间）</dt><dd>{{ formatTime(operation.occurredAt) }}</dd></div></dl>
        <template v-if="operation.actionType==='UPDATE_ROOM_RULES'"><p>调整前：{{ hours(operation.details?.before) }}</p><p>调整后：{{ hours(operation.details?.after) }}</p></template>
        <p v-if="operation.reason">原因：{{ operation.reason }}</p>
        <p v-if="operation.actionType==='ADMIN_RESET_PASSWORD'">身份核验：{{ operation.details?.identityVerified===true?'已核验学生身份':'—' }}</p>
      </template>
    </ElDialog>
  </main>
</template>
