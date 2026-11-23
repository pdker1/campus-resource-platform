<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ElPagination } from 'element-plus'
import 'element-plus/es/components/pagination/style/css'
import { applicantGrants, setApplicantGrant, type ApplicantGrant } from '@/api/classroom'
import { feedback } from '@/utils/auth-feedback'

const rows = ref<ApplicantGrant[]>([]), page = ref(1), total = ref(0)
const keyword = ref(''), query = ref(''), busy = ref(false), loading = ref(false)
const error = ref(''), notice = ref('')
let sequence = 0
async function load() {
  const current = ++sequence
  loading.value = true
  error.value = ''
  try {
    const result = await applicantGrants(page.value, query.value)
    if (current === sequence) { rows.value = result.items; total.value = result.total }
  } catch (failure) { if (current === sequence) { rows.value = []; total.value = 0; error.value = feedback(failure) } }
  finally { if (current === sequence) loading.value = false }
}
function search() { query.value = keyword.value.trim(); page.value = 1; notice.value = ''; void load() }
async function toggle(account: ApplicantGrant) {
  if (busy.value) return
  busy.value = true
  notice.value = ''
  let saveError = ''
  try {
    const result = await setApplicantGrant(account)
    notice.value = `${result.loginName} 的整教室申请资格已${result.eligible ? '授予' : '撤销'}。`
  } catch (failure) { saveError = feedback(failure) }
  finally { await load(); if (saveError) error.value = saveError; busy.value = false }
}
onMounted(load)
</script>
<template>
  <section class="account-panel">
    <h2>整教室申请资格</h2>
    <form class="button-row" @submit.prevent="search">
      <label>查询申请账号<input v-model="keyword" placeholder="账号或姓名" :disabled="busy" /></label>
      <button type="submit" class="btn ghost" :disabled="busy || loading">查询资格</button>
    </form>
    <p v-if="error" role="alert" class="form-error">{{ error }}</p>
    <p v-if="notice" role="status" class="form-success">{{ notice }}</p>
    <p v-if="loading" role="status">正在读取账号…</p>
    <p v-else-if="!rows.length && !error">没有匹配的账号。</p>
    <ul class="grant-list"><li v-for="account in rows" :key="account.accountId">
      <span><strong>{{ account.loginName }}</strong> · {{ account.name || (account.accountType === 'ADMIN' ? '管理账号' : '学生') }} · {{ account.eligible ? '已获资格' : '无申请资格' }}</span>
      <button class="btn ghost" :disabled="busy || loading" @click="toggle(account)">{{ account.eligible ? '撤销资格' : '授予资格' }}</button>
    </li></ul>
    <ElPagination v-if="total" v-model:current-page="page" :page-size="20" :total="total" layout="prev,pager,next,total"
      :disabled="busy || loading" @current-change="load" />
  </section>
</template>
<style scoped>
.grant-list { padding: 0; list-style: none; }
.grant-list li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 0; border-bottom: 1px solid #d8e1ee; }
</style>
