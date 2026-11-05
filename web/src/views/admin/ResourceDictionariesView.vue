<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElTable, ElTableColumn, ElButton } from 'element-plus'
import 'element-plus/es/components/table/style/css'
import 'element-plus/es/components/button/style/css'
import BrandHeader from '@/components/BrandHeader.vue'
import { dictionaries } from '@/api/resource'
import { feedback } from '@/utils/auth-feedback'
import type { Dictionaries } from '@/types/resource'

const dict=ref<Dictionaries>({campuses:[],buildings:[],floors:[],departments:[]}), error=ref(''), loading=ref(false)
const locations=computed(()=>dict.value.floors.map(floor=>{
  const building=dict.value.buildings.find(item=>item.id===floor.buildingId)
  return {...floor,buildingName:building?.name,campusName:dict.value.campuses.find(item=>item.id===building?.campusId)?.name}
}))
async function load() { loading.value=true;error.value='';try {dict.value=await dictionaries()} catch(failure) {error.value=feedback(failure)} finally {loading.value=false} }
onMounted(load)
</script>
<template>
  <BrandHeader />
  <main class="page-container auth-page resource-page">
    <RouterLink to="/admin/rooms" class="card-link">← 返回自习资源</RouterLink>
    <div class="account-heading"><div><p class="eyebrow">READ-ONLY DICTIONARIES</p><h1>预置资料</h1></div><ElButton :loading="loading" @click="load">刷新</ElButton></div>
    <p class="muted">校区、楼宇、楼层和院系为预置只读资料。</p><p v-if="error" role="alert" class="form-error">{{ error }}</p>
    <section class="account-panel"><h2>公共位置</h2><ElTable :data="locations" :empty-text="loading?'正在加载…':'暂无公共位置'"><ElTableColumn prop="campusName" label="校区" /><ElTableColumn prop="buildingName" label="楼宇" /><ElTableColumn prop="floorLabel" label="楼层" /></ElTable></section>
    <section class="account-panel seat-section"><h2>院系</h2><ElTable :data="dict.departments" :empty-text="loading?'正在加载…':'暂无院系'"><ElTableColumn prop="name" label="院系名称" /></ElTable></section>
  </main>
</template>
