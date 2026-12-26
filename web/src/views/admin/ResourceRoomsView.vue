<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { ElButton, ElDialog, ElPagination } from 'element-plus'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/pagination/style/css'
import BrandHeader from '@/components/BrandHeader.vue'
import { useSessionStore } from '@/stores/session'
import LibraryArtwork from '@/components/LibraryArtwork.vue'
import UiIcon from '@/components/UiIcon.vue'
import {roomTheme,roomLocation,roomDisplayName} from '@/utils/presentation'
import ManagementStateDialog, {type StateTarget} from '@/components/ManagementStateDialog.vue'
import { dictionaries, adminRooms, adminSeats, createRoom, updateHours } from '@/api/resource'
import { feedback, isUncertain } from '@/utils/auth-feedback'
import { characterLength } from '@/utils/password-validation'
import { adminRoomQuery, locationOptions, clearLocationDescendants, sortedLocationFloors, buildingOptionLabel, floorOptionLabel, type LocationLevel } from '@/utils/resource-filters'
import { hourLabel, statusLabel, effectiveRoomStatus, roomAvailabilityLabel } from '@/utils/resource'
import type { Dictionaries, Room, RoomCreateInput, ResourceStatus } from '@/types/resource'

const session=useSessionStore()
const dict=ref<Dictionaries>({campuses:[],buildings:[],floors:[],departments:[]})
const dictReady=ref(false), loading=ref(false), error=ref(''), message=ref(''), page=ref(1), total=ref(0), rows=ref<Room[]>([])
const filters=reactive({keyword:'',roomType:'' as Room['roomType'] | '',campusId:'',buildingId:'',floorId:'',departmentId:'',status:'' as ResourceStatus | ''})
const filterLocations=computed(()=>locationOptions(dict.value,filters))
const dirty=ref(false)
const dialog=ref(false), saving=ref(false), saveError=ref(''), uncertain=ref(false), policyRoom=ref<Room | null>(null)
const form=reactive({name:'',roomType:'PUBLIC' as Room['roomType'],locationDescription:'',campusId:'',buildingId:'',floorId:'',departmentId:'',openHour:'' as number | '',closeHour:'' as number | ''})
const formBuildings=computed(()=>dict.value.buildings.filter(b=>b.campusId===form.campusId))
const formFloors=computed(()=>sortedLocationFloors(dict.value.floors.filter(f=>f.buildingId===form.buildingId),dict.value.buildings))
const stateOpen=ref(false),stateTarget=ref<StateTarget|null>(null)
function openState(id:string,desired:ResourceStatus) {const value=rows.value.find(row=>row.id===id);if(value){stateTarget.value={kind:'room',id,label:roomDisplayName(value),desired};stateOpen.value=true}}
function stateSaved(){message.value='空间状态已更新，相关预约已同步处理。';void load()}
const seatCounts=ref<Record<string,{total:number;enabled:number}>>({})
let generation=0
async function load() {
  const current=++generation, query=adminRoomQuery(filters,page.value); loading.value=true; dirty.value=false; error.value=''; rows.value=[]; total.value=0
  try {
    if(!dictReady.value) { dict.value=await dictionaries(); dictReady.value=true }
    if(current!==generation)return
    const result=await adminRooms(query)
    if(current!==generation)return
    const counts=await Promise.all(result.items.map(async room=>{const list=await adminSeats(room.id);return [room.id,{total:list.filter(s=>s.resourceStatus!=='ARCHIVED').length,enabled:list.filter(s=>s.resourceStatus==='ENABLED').length}] as const}))
    if(current===generation) { rows.value=result.items; total.value=result.total;seatCounts.value=Object.fromEntries(counts) }
  } catch(failure) { if(current===generation) error.value=feedback(failure) }
  finally { if(current===generation) loading.value=false }
}
function locationChanged(level:LocationLevel) { clearLocationDescendants(filters,level) }
function typeChanged() { if(filters.roomType!=='DEPARTMENT')filters.departmentId='' }
watch(filters,()=>{generation++; loading.value=false; dirty.value=true; page.value=1; rows.value=[]; total.value=0; seatCounts.value={}; error.value=''; message.value=''}, {flush:'sync'})
function search() { typeChanged(); page.value=1; void load() }
function reset() { Object.assign(filters,{keyword:'',roomType:'',campusId:'',buildingId:'',floorId:'',departmentId:'',status:''}); search() }
function openCreate() {
  policyRoom.value=null; saveError.value=''; uncertain.value=false
  Object.assign(form,{name:'',roomType:'PUBLIC',locationDescription:'',campusId:'',buildingId:'',floorId:'',departmentId:'',openHour:'',closeHour:''}); dialog.value=true
}
function openPolicy(id: string) {
  const room=rows.value.find(item=>item.id===id)
  if(!room) return
  policyRoom.value=room; saveError.value=''; uncertain.value=false
  form.openHour=room.openHour; form.closeHour=room.closeHour; dialog.value=true
}
async function save() {
  if(saving.value || uncertain.value) return
  saveError.value=''
  const open=Number(form.openHour), close=Number(form.closeHour)
  if(form.openHour==='' || form.closeHour==='' || open>=close) { saveError.value='请选择同一自然日内的开放、关闭时间，关闭时间须晚于开放时间'; return }
  if(!policyRoom.value && (!form.name.trim() || characterLength(form.name)>100 || !form.locationDescription.trim() || characterLength(form.locationDescription)>200)) {
    saveError.value='空间名称（最多100字符）及位置说明（最多200字符）均为必填'; return
  }
  if(!policyRoom.value && (!form.campusId || !form.buildingId || !form.floorId || form.roomType==='DEPARTMENT'&&!form.departmentId)) { saveError.value='请选择所属校区、楼宇及楼层；院系空间还须选择所属院系'; return }
  saving.value=true
  try {
    if(policyRoom.value) await updateHours(policyRoom.value.id,{openHour:open,closeHour:close})
    else {
      const input: RoomCreateInput={name:form.name,roomType:form.roomType,locationDescription:form.locationDescription,buildingFloorId:form.floorId,openHour:open,closeHour:close}
      if(form.roomType==='DEPARTMENT') input.departmentId=form.departmentId
      await createRoom(input)
    }
    dialog.value=false; message.value=policyRoom.value?'本空间开放时间已保存':'空间登记成功'; await load()
  } catch(failure) {
    uncertain.value=isUncertain(failure); saveError.value=feedback(failure)
    if(uncertain.value) saveError.value+='；请关闭窗口并刷新资源列表核对，不要重复保存。'
  } finally { saving.value=false }
}
onMounted(load)
</script>

<template>
  <BrandHeader />
  <main class="page-container auth-page resource-page">
    <RouterLink to="/admin" class="card-link">← 返回管理工作台</RouterLink>
    <div class="account-heading"><div><p class="eyebrow">RESOURCE MANAGEMENT</p><h1>自习资源</h1></div><ElButton v-if="session.identity?.permissionScopes['resource.manage']?.allRooms" type="primary" :disabled="!dictReady || loading" @click="openCreate">登记空间</ElButton></div>
    <nav class="resource-tabs"><span class="active">空间与座位</span><RouterLink to="/admin/resources/dictionaries">预置资料 · 只读</RouterLink></nav>
    <section class="account-panel">
      <form class="resource-query-form" @submit.prevent="search">
        <div class="location-filters admin-location-filters" role="group" aria-label="空间位置筛选">
          <label><span>校区</span><select v-model="filters.campusId" @change="locationChanged('campus')"><option value="">全部校区</option><option v-for="campus in dict.campuses" :key="campus.id" :value="campus.id">{{campus.name}}</option></select></label>
          <label><span>楼宇</span><select v-model="filters.buildingId" @change="locationChanged('building')"><option value="">全部楼宇</option><option v-for="building in filterLocations.buildings" :key="building.id" :value="building.id">{{buildingOptionLabel(dict,building,filters.campusId)}}</option></select></label>
          <label><span>楼层</span><select v-model="filters.floorId"><option value="">全部楼层</option><option v-for="floor in filterLocations.floors" :key="floor.id" :value="floor.id">{{floorOptionLabel(dict,floor,filters)}}</option></select></label>
        </div>
        <div class="resource-filters">
          <label>空间类型<select v-model="filters.roomType" @change="typeChanged"><option value="">全部类型</option><option value="PUBLIC">公共空间</option><option value="DEPARTMENT">院系专属空间</option></select></label>
          <label v-if="filters.roomType==='DEPARTMENT'">所属院系<select v-model="filters.departmentId"><option value="">全部院系</option><option v-for="dept in dict.departments" :key="dept.id" :value="dept.id">{{dept.name}}</option></select></label>
          <label>空间名称<input v-model="filters.keyword" placeholder="输入名称关键词" /></label>
          <label>人工状态<select v-model="filters.status"><option value="">全部状态</option><option value="ENABLED">启用</option><option value="DISABLED">停用</option><option value="ARCHIVED">已注销</option></select></label>
          <div class="filter-actions"><ElButton native-type="submit" type="primary" :loading="loading">查询</ElButton><ElButton :disabled="loading" @click="reset">重置</ElButton></div>
        </div>
      </form>
      <p v-if="dirty" class="query-pending" role="status">筛选条件已变更，请点击「查询」。</p>
      <p v-else-if="loading" class="loading-line" role="status">正在查询空间…</p>
      <p v-else-if="!error&&!rows.length" class="empty-state">当前条件下暂无空间。</p>
      <p v-if="error" class="form-error" role="alert">{{ error }} <button class="text-button" @click="load">重新加载</button></p>
      <p v-if="message" class="form-success" role="status">{{ message }}</p>
      <div class="admin-room-grid"><article v-for="room in rows" :key="room.id" class="admin-room-card"><div class="admin-room-art" :class="roomTheme(room)"><LibraryArtwork/><span class="badge" :class="effectiveRoomStatus(room)==='ENABLED'?'green':'muted'">{{roomAvailabilityLabel(room)}}</span></div><div class="admin-room-body"><div class="room-location">{{room.roomType==='PUBLIC'?'公共自习室':'院系专属空间（含实验室）'}}</div><h3>{{roomDisplayName(room)}}</h3><p>{{roomLocation(room)}}</p><p class="muted">人工状态 {{statusLabel(room.resourceStatus)}}</p><div class="admin-room-numbers"><span><strong>{{seatCounts[room.id]?.total??'—'}}</strong>登记座位</span><span><strong>{{seatCounts[room.id]?.enabled??'—'}}</strong>启用座位</span><span><strong>{{hourLabel(room.openHour)}}—{{hourLabel(room.closeHour)}}</strong>每日开放</span></div><div class="row-actions"><RouterLink :to="`/admin/rooms/${room.id}`" class="btn text">查看资料 / 座位管理</RouterLink><button v-if="session.has('resource.manage',room.id)" class="btn text" :disabled="room.resourceStatus==='ARCHIVED'" @click="openPolicy(room.id)">开放设置</button><template v-if="session.has('resource.manage',room.id)&&room.resourceStatus!=='ARCHIVED'"><button class="btn text danger-text" @click="openState(room.id,room.resourceStatus==='ENABLED'?'DISABLED':'ENABLED')">{{room.resourceStatus==='ENABLED'?'人工停用':'解除人工停用'}}</button><button class="btn text subtle" @click="openState(room.id,'ARCHIVED')">注销</button></template></div></div></article></div>
      <ElPagination v-if="!dirty" v-model:current-page="page" :page-size="20" :total="total" :disabled="loading" layout="prev, pager, next, total" @current-change="load" />
    </section>
    <ManagementStateDialog v-model="stateOpen" :target="stateTarget" @saved="stateSaved" />
    <ElDialog v-model="dialog" :title="policyRoom?'调整本空间开放时间':'登记空间'" width="min(660px, 94vw)" :show-close="!saving" :close-on-click-modal="false" :close-on-press-escape="!saving">
      <form class="auth-form" @submit.prevent="save">
        <template v-if="!policyRoom">
          <label>空间名称<input v-model="form.name" :disabled="saving" required /></label>
          <label>空间类型<select v-model="form.roomType" :disabled="saving" @change="form.departmentId=''"><option value="PUBLIC">公共空间</option><option value="DEPARTMENT">院系专属空间（含实验室）</option></select></label>
          <div class="form-grid">
            <label>校区<select v-model="form.campusId" :disabled="saving" required @change="form.buildingId=''; form.floorId='' "><option value="">请选择校区</option><option v-for="campus in dict.campuses" :key="campus.id" :value="campus.id">{{ campus.name }}</option></select></label>
            <label>楼宇<select v-model="form.buildingId" :disabled="saving || !form.campusId" required @change="form.floorId='' "><option value="">请选择楼宇</option><option v-for="building in formBuildings" :key="building.id" :value="building.id">{{ building.name }}</option></select></label>
            <label>楼层<select v-model="form.floorId" :disabled="saving || !form.buildingId" required><option value="">请选择楼层</option><option v-for="floor in formFloors" :key="floor.id" :value="floor.id">{{ floor.floorLabel }}</option></select></label>
          </div>
          <label v-if="form.roomType==='DEPARTMENT'">所属院系<select v-model="form.departmentId" :disabled="saving" required><option value="">请选择院系</option><option v-for="dept in dict.departments" :key="dept.id" :value="dept.id">{{ dept.name }}</option></select></label>
          <label>位置说明<textarea v-model="form.locationDescription" :disabled="saving" rows="2" required placeholder="如东侧临窗区，或学院教学楼201室" /></label>
        </template>
        <template v-else><h3>{{ roomDisplayName(policyRoom) }}</h3><p class="muted">当前开放时间：{{ hourLabel(policyRoom.openHour) }}—{{ hourLabel(policyRoom.closeHour) }}。如新时间排除未结束预约，将无法保存。</p></template>
        <div class="form-grid">
          <label>每日开放时间<select v-model="form.openHour" :disabled="saving" required><option value="">请选择</option><option v-for="hour in 24" :key="hour-1" :value="hour-1">{{ hourLabel(hour-1) }}</option></select></label>
          <label>每日关闭时间<select v-model="form.closeHour" :disabled="saving" required><option value="">请选择</option><option v-for="hour in 24" :key="hour" :value="hour" :disabled="form.openHour!=='' && hour<=Number(form.openHour)">{{ hourLabel(hour) }}</option></select></label>
        </div>
        <p v-if="saveError" role="alert" class="form-error">{{ saveError }}</p>
        <div class="account-links"><ElButton native-type="submit" type="primary" :loading="saving" :disabled="uncertain">{{ policyRoom?'保存开放时间':'确认登记' }}</ElButton><ElButton :disabled="saving" @click="dialog=false">取消</ElButton></div>
      </form>
    </ElDialog>
  </main>
</template>
