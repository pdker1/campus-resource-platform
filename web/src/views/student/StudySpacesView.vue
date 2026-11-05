<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import BrandHeader from '@/components/BrandHeader.vue'
import { dictionaries, studentRooms, studentRoom } from '@/api/resource'
import { feedback } from '@/utils/auth-feedback'
import { hourLabel, statusLabel } from '@/utils/resource'
import type { Dictionaries, Room } from '@/types/resource'

const route=useRoute(), dict=ref<Dictionaries>({campuses:[],buildings:[],floors:[],departments:[]})
const dictReady=ref(false), loading=ref(false), error=ref(''), rooms=ref<Room[]>([]), candidates=ref<Room[]>([]), detail=ref<Room | null>(null)
const filters=reactive({campusId:'',buildingId:'',floorId:'',roomId:''})
const buildings=computed(()=>dict.value.buildings.filter(item=>!filters.campusId || item.campusId===filters.campusId))
const floors=computed(()=>dict.value.floors.filter(item=>!filters.buildingId || item.buildingId===filters.buildingId).filter(item=>!filters.campusId || buildings.value.some(building=>building.id===item.buildingId)))
let generation=0
async function loadCandidates() {
  const current=++generation;loading.value=true;error.value='';rooms.value=[];candidates.value=[]
  try {
    if(!dictReady.value) {dict.value=await dictionaries();dictReady.value=true}
    const result=await studentRooms({campusId:filters.campusId || undefined,buildingId:filters.buildingId || undefined,buildingFloorId:filters.floorId || undefined})
    if(current===generation) {candidates.value=result;rooms.value=filters.roomId?result.filter(room=>room.id===filters.roomId):result}
  } catch(failure) {if(current===generation) error.value=feedback(failure)} finally {if(current===generation)loading.value=false}
}
async function load() {
  detail.value=null
  if(!route.params.id) {await loadCandidates();return}
  const current=++generation;loading.value=true;error.value='';rooms.value=[]
  try {const room=await studentRoom(String(route.params.id)); if(current===generation) detail.value=room}
  catch(failure) {if(current===generation) error.value=feedback(failure)} finally {if(current===generation)loading.value=false}
}
function locationChanged(level: 'campus' | 'building' | 'floor') {
  if(level==='campus') {filters.buildingId='';filters.floorId=''}
  if(level==='building') filters.floorId=''
  filters.roomId=''; void loadCandidates()
}
function search() {rooms.value=filters.roomId?candidates.value.filter(room=>room.id===filters.roomId):[...candidates.value]}
function reset() {Object.assign(filters,{campusId:'',buildingId:'',floorId:'',roomId:''});void loadCandidates()}
watch(()=>route.params.id,()=>{void load()})
onMounted(load)
</script>

<template>
  <BrandHeader />
  <main class="page-container auth-page">
    <nav class="resource-tabs"><RouterLink to="/student/rooms" :class="{active:!detail}">探索自习空间</RouterLink><RouterLink to="/student">我的账号</RouterLink></nav>
    <p class="eyebrow">FIND YOUR STUDY SPACE</p><h1>{{ detail?.name || '探索自习空间' }}</h1>
    <p v-if="error" class="form-error" role="alert">{{ error }} <button class="text-button" @click="load">重新加载</button></p>
    <p v-if="loading" class="muted" role="status">正在加载空间…</p>
    <template v-if="!route.params.id">
      <section class="account-panel">
        <form class="resource-filters" @submit.prevent="search">
          <label>校区<select v-model="filters.campusId" :disabled="loading" @change="locationChanged('campus')"><option value="">全部校区 · 含本院系空间</option><option v-for="item in dict.campuses" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
          <label>楼宇<select v-model="filters.buildingId" :disabled="loading" @change="locationChanged('building')"><option value="">全部楼宇</option><option v-for="item in buildings" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
          <label>楼层<select v-model="filters.floorId" :disabled="loading" @change="locationChanged('floor')"><option value="">全部楼层</option><option v-for="item in floors" :key="item.id" :value="item.id">{{ dict.buildings.find(building=>building.id===item.buildingId)?.name }} · {{ item.floorLabel }}</option></select></label>
          <label>自习室名称<select v-model="filters.roomId" :disabled="loading"><option value="">全部自习室</option><option v-for="room in candidates" :key="room.id" :value="room.id">{{ room.name }}</option></select></label>
          <div class="filter-actions"><button type="submit" class="primary-button" :disabled="loading">查找空间</button><button type="button" class="secondary-button" :disabled="loading" @click="reset">重置</button></div>
        </form>
      </section>
      <p v-if="!loading && !error && rooms.length===0" class="empty-state">当前条件下暂无可查看的自习空间，请调整筛选条件。</p>
      <section class="space-cards" aria-label="有资格查看的自习空间">
        <article v-for="room in rooms" :key="room.id" class="space-card">
          <p class="eyebrow">{{ room.roomType==='PUBLIC'?'PUBLIC STUDY SPACE':'DEPARTMENT SPACE' }}</p><h2>{{ room.name }}</h2>
          <p class="muted">{{ room.roomType==='PUBLIC'?[room.campusName,room.buildingName,room.floorLabel].join(' · '):room.departmentName+' · 院系专属' }}</p>
          <p>{{ room.locationDescription }}</p><p>每日 {{ hourLabel(room.openHour) }}—{{ hourLabel(room.closeHour) }}</p>
          <div class="account-heading"><span class="resource-status" :class="{unavailable:room.resourceStatus!=='ENABLED'}">{{ statusLabel(room.resourceStatus) }}</span><RouterLink :to="`/student/rooms/${room.id}`" class="text-button">查看空间 →</RouterLink></div>
        </article>
      </section>
    </template>
    <section v-else-if="detail" class="account-panel">
      <dl class="identity-grid"><div><dt>归属</dt><dd>{{ detail.roomType==='PUBLIC'?'公共空间':detail.departmentName+' · 院系专属空间' }}</dd></div><div v-if="detail.roomType==='PUBLIC'"><dt>位置</dt><dd>{{ detail.campusName }} · {{ detail.buildingName }} · {{ detail.floorLabel }}</dd></div><div><dt>位置说明</dt><dd>{{ detail.locationDescription }}</dd></div><div><dt>每日开放时间</dt><dd>{{ hourLabel(detail.openHour) }}—{{ hourLabel(detail.closeHour) }}</dd></div><div><dt>资源状态</dt><dd>{{ statusLabel(detail.resourceStatus) }}</dd></div></dl>
      <RouterLink to="/student/rooms" class="card-link">← 返回空间列表</RouterLink>
    </section>
  </main>
</template>
