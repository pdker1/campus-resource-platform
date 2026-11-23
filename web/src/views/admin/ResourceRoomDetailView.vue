<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ElButton, ElDialog, ElTable, ElTableColumn } from 'element-plus'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/table/style/css'
import BrandHeader from '@/components/BrandHeader.vue'
import { useSessionStore } from '@/stores/session'
import SeatMapCanvas from '@/components/SeatMapCanvas.vue'
import RepairCreateDialog from '@/components/RepairCreateDialog.vue'
import ManagementStateDialog, {type StateTarget} from '@/components/ManagementStateDialog.vue'
import { adminRoom, adminSeats, createSeat } from '@/api/resource'
import { setRoomBooking } from '@/api/classroom'
import { characterLength, feedback, isUncertain } from '@/utils/auth-feedback'
import { roomDisplayName } from '@/utils/presentation'
import { hourLabel, publicSeatCode, statusLabel, roomAvailabilityLabel } from '@/utils/resource'
import type { Room, Seat, ResourceStatus, SeatCreateInput } from '@/types/resource'

const session=useSessionStore()
const writable=computed(()=>session.has('resource.manage',String(route.params.id)))
const route=useRoute(), room=ref<Room | null>(null), seats=ref<Seat[]>([])
const loading=ref(false), error=ref(''), message=ref(''), status=ref<ResourceStatus | ''>(''), mode=ref<'grid' | 'table'>('grid')
const bookingBusy = ref(false)
async function toggleRoomBooking() {
  if (!room.value || bookingBusy.value) return
  const target = room.value
  bookingBusy.value = true
  error.value = ''; message.value = ''
  try {
    const updated = await setRoomBooking(target.id, !target.classroomBookingEnabled)
    if (room.value?.id === target.id) {
      room.value = updated
      message.value = updated.classroomBookingEnabled ? '已开启本教室整借。' : '已关闭本教室整借。'
    }
  } catch (failure) {
    if (room.value?.id === target.id) {
      await load()
      error.value = feedback(failure)
    }
  } finally { bookingBusy.value = false }
}
const dialog=ref(false), saving=ref(false), saveError=ref(''), uncertain=ref(false)
const form=reactive({rowNo:'' as number | '',columnNo:'' as number | '',seatCode:'',hasPower:null as boolean | null})
const generatedCode=computed(()=>publicSeatCode(room.value?.floorLabel || null,Number(form.rowNo),Number(form.columnNo)))
const stateOpen=ref(false),stateTarget=ref<StateTarget|null>(null)
function openState(id:string,desired:ResourceStatus) {const value=seats.value.find(row=>row.id===id);if(value){stateTarget.value={kind:'seat',id,label:`${room.value?roomDisplayName(room.value):''} / ${value.seatCode}`,desired};stateOpen.value=true}}
function stateSaved(){message.value='座位状态已更新，相关预约已同步处理。';void load()}
const seatDetail=ref<Seat|null>(null),seatDetailOpen=ref(false)
function showSeat(id:string){seatDetail.value=seats.value.find(s=>s.id===id)||null;seatDetailOpen.value=true}
let generation=0
async function load() {
  const current=++generation, id=String(route.params.id)
  loading.value=true; error.value=''; room.value=null; seats.value=[]
  try {
    const [detail,list]=await Promise.all([adminRoom(id),adminSeats(id,status.value || undefined)])
    if(current===generation) { room.value=detail; seats.value=list }
  } catch(failure) { if(current===generation) error.value=feedback(failure) }
  finally { if(current===generation) loading.value=false }
}
function openCreate() {
  Object.assign(form,{rowNo:'',columnNo:'',seatCode:'',hasPower:null}); saveError.value=''; uncertain.value=false; dialog.value=true
}
async function save() {
  if(!room.value || saving.value || uncertain.value) return
  const row=Number(form.rowNo), column=Number(form.columnNo), publicRoom=room.value.roomType==='PUBLIC'
  const maxRow=publicRoom?26:4294967295, maxColumn=publicRoom?99:4294967295
  saveError.value=''
  if(!Number.isInteger(row) || row<1 || row>maxRow || !Number.isInteger(column) || column<1 || column>maxColumn) { saveError.value=`行号须为1—${maxRow}，列号须为1—${maxColumn}的整数`; return }
  if(form.hasPower===null) { saveError.value='请选择插座属性'; return }
  if(!publicRoom && (!form.seatCode.trim() || characterLength(form.seatCode)>20)) { saveError.value='请填写座位号，最多20个字符'; return }
  const input: SeatCreateInput={rowNo:row,columnNo:column,hasPower:form.hasPower}
  if(!publicRoom) input.seatCode=form.seatCode
  saving.value=true
  try { await createSeat(room.value.id,input); dialog.value=false; message.value='座位登记成功'; await load() }
  catch(failure) {
    uncertain.value=isUncertain(failure); saveError.value=feedback(failure)
    if(uncertain.value) saveError.value+='；请关闭窗口并刷新座位清单核对，不要重复登记。'
  } finally { saving.value=false }
}
watch(()=>route.params.id,()=>{status.value='';dialog.value=false;message.value='';void load()})
onMounted(load)
</script>

<template>
  <BrandHeader />
  <main class="page-container auth-page resource-page">
    <RouterLink to="/admin/rooms" class="card-link">← 返回自习资源</RouterLink>
    <p v-if="loading" class="muted" role="status">正在加载空间与座位…</p>
    <p v-if="error" class="form-error" role="alert">{{ error }} <ElButton @click="load">重新加载</ElButton></p>
    <template v-if="room">
      <p class="eyebrow">ROOM & SEATS</p><div class="account-heading"><h1>{{ roomDisplayName(room) }}</h1><a :href="`/display/${room.id}`" target="_blank" rel="noopener" class="secondary-button">打开教室展示 ↗</a></div>
      <section class="account-panel">
        <dl class="identity-grid">
          <div><dt>类型与归属</dt><dd>{{ room.roomType==='PUBLIC'?'公共空间':room.departmentName+' · 院系专属' }}</dd></div>
          <div><dt>位置</dt><dd>{{ room.campusName }} · {{ room.buildingName }} · {{ room.floorLabel }}</dd></div>
          <div><dt>位置说明</dt><dd>{{ room.locationDescription }}</dd></div>
          <div><dt>每日开放时间</dt><dd>{{ hourLabel(room.openHour) }}—{{ hourLabel(room.closeHour) }}</dd></div>
          <div><dt>人工状态</dt><dd>{{ statusLabel(room.resourceStatus) }}</dd></div>
          <div><dt>维修状态</dt><dd>{{ room.maintenanceBlocked ? '维修中' : '无维修限制' }}</dd></div>
          <div><dt>有效资源状态</dt><dd>{{ roomAvailabilityLabel(room) }}</dd></div>
        </dl>
        <RepairCreateDialog v-if="session.has('repair.process',room.id) && room.resourceStatus !== 'ARCHIVED'"
          :room-id="room.id" :room-name="roomDisplayName(room)" />
        <div v-if="session.has('classroom.configure')" class="button-row">
          <span>整教室申请：{{ room.classroomBookingEnabled ? '已开启' : '已关闭' }}</span>
          <button class="btn ghost" :disabled="bookingBusy || room.resourceStatus === 'ARCHIVED'" @click="toggleRoomBooking">
            {{ room.classroomBookingEnabled ? '关闭本教室整借' : '开启本教室整借' }}
          </button>
        </div>
      </section>
      <p v-if="room.maintenanceBlocked" class="notice">当前空间因维修限制不可预约，解除人工停用仍会保留维修限制，需由对应工单验收解除。</p>
      <section class="account-panel seat-section">
        <div class="account-heading"><h2>座位登记清单</h2><ElButton v-if="writable" type="primary" :disabled="room.resourceStatus==='ARCHIVED'" @click="openCreate">登记座位</ElButton></div>
        <div class="seat-toolbar"><label>状态<select v-model="status" @change="load"><option value="">全部状态</option><option value="ENABLED">启用</option><option value="DISABLED">停用</option><option value="ARCHIVED">已注销</option></select></label><div><button class="text-button" :aria-pressed="mode==='grid'" @click="mode='grid'">座位一览</button><button class="text-button" :aria-pressed="mode==='table'" @click="mode='table'">明细表格</button></div><span class="muted">共 {{ seats.length }} 个登记座位</span></div>
        <p v-if="message" class="form-success" role="status">{{ message }}</p>
        <p v-if="seats.length===0" class="empty-state">当前条件下暂无座位</p>
        <div v-else-if="mode==='grid'" class="seat-map-panel"><SeatMapCanvas :seats="seats.filter(s=>s.resourceStatus!=='ARCHIVED')" admin @select="showSeat"/></div>
        <ElTable v-else :data="seats" row-key="id">
          <ElTableColumn prop="seatCode" label="座位号" min-width="150" /><ElTableColumn prop="rowNo" label="行号" /><ElTableColumn prop="columnNo" label="列号" />
          <ElTableColumn label="插座属性"><template #default="scope">{{ scope.row.hasPower?'有插座':'无插座' }}</template></ElTableColumn>
          <ElTableColumn label="资源状态"><template #default="scope">{{ statusLabel(scope.row.resourceStatus) }}</template></ElTableColumn>
          <ElTableColumn label="操作" min-width="160"><template #default="scope"><template v-if="writable&&scope.row.resourceStatus!=='ARCHIVED'&&room.resourceStatus!=='ARCHIVED'"><ElButton link @click="openState(scope.row.id,scope.row.resourceStatus==='ENABLED'?'DISABLED':'ENABLED')">{{ scope.row.resourceStatus==='ENABLED'?'停用':'恢复' }}</ElButton><ElButton link type="danger" @click="openState(scope.row.id,'ARCHIVED')">注销</ElButton></template></template></ElTableColumn>
        </ElTable>
      </section>
    </template>
    <ElDialog v-model="seatDetailOpen" title="座位资料" width="min(520px,94vw)"><template v-if="seatDetail"><h3>{{seatDetail.seatCode}}</h3><dl class="identity-grid"><div><dt>行列</dt><dd>第{{seatDetail.rowNo}}行 · 第{{seatDetail.columnNo}}列</dd></div><div><dt>插座</dt><dd>{{seatDetail.hasPower?'有插座':'无插座'}}</dd></div><div><dt>状态</dt><dd>{{statusLabel(seatDetail.resourceStatus)}}</dd></div></dl><div v-if="writable&&seatDetail.resourceStatus!=='ARCHIVED'&&room?.resourceStatus!=='ARCHIVED'" class="button-row"><ElButton @click="seatDetailOpen=false;openState(seatDetail.id,seatDetail.resourceStatus==='ENABLED'?'DISABLED':'ENABLED')">{{seatDetail.resourceStatus==='ENABLED'?'停用':'恢复'}}</ElButton><ElButton type="danger" @click="seatDetailOpen=false;openState(seatDetail.id,'ARCHIVED')">注销</ElButton></div></template></ElDialog>
    <ManagementStateDialog v-model="stateOpen" :target="stateTarget" @saved="stateSaved" />
    <ElDialog v-model="dialog" title="登记座位" width="min(580px,94vw)" :show-close="!saving" :close-on-click-modal="false" :close-on-press-escape="!saving">
      <form class="auth-form" @submit.prevent="save">
        <div class="form-grid"><label>行号<input v-model.number="form.rowNo" type="number" min="1" :max="room?.roomType==='PUBLIC'?26:4294967295" step="1" :disabled="saving" required /></label><label>列号<input v-model.number="form.columnNo" type="number" min="1" :max="room?.roomType==='PUBLIC'?99:4294967295" step="1" :disabled="saving" required /></label></div>
        <label v-if="room?.roomType==='PUBLIC'">座位号（自动生成）<output class="seat-code-preview">{{ generatedCode || '选择行列后显示编号' }}</output><small>例如1F的A101、2F的A201；实际编号由服务端生成。</small></label>
        <label v-else>座位号<input v-model="form.seatCode" :disabled="saving" required /><small>院系空间自填编号，最多20个字符，精确区分大小写。</small></label>
        <fieldset class="radio-group"><legend>插座属性</legend><label><input v-model="form.hasPower" type="radio" :value="true" :disabled="saving" required />有插座</label><label><input v-model="form.hasPower" type="radio" :value="false" :disabled="saving" required />无插座</label></fieldset>
        <p v-if="saveError" class="form-error" role="alert">{{ saveError }}</p>
        <div><ElButton native-type="submit" type="primary" :loading="saving" :disabled="uncertain">确认登记</ElButton><ElButton :disabled="saving" @click="dialog=false">取消</ElButton></div>
      </form>
    </ElDialog>
  </main>
</template>
