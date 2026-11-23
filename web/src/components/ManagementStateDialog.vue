<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElButton, ElDialog } from 'element-plus'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/dialog/style/css'
import { updateRoomStatus, updateSeatStatus } from '@/api/resource'
import { disableStudent } from '@/api/student'
import { feedback, isUncertain } from '@/utils/auth-feedback'
import type { ResourceStatus } from '@/types/resource'
export interface StateTarget {kind:'student'|'room'|'seat';id:string;label:string;desired:ResourceStatus}
const props=defineProps<{modelValue:boolean;target:StateTarget|null}>(),emit=defineEmits<{ 'update:modelValue':[boolean];saved:[] }>()
const busy=ref(false),error=ref(''),uncertain=ref(false)
const visible=computed({get:()=>props.modelValue,set:value=>{if(!busy.value)emit('update:modelValue',value)}})
const action=computed(()=>props.target?.desired==='ARCHIVED'?'注销':props.target?.desired==='DISABLED'?'停用':'恢复')
watch(()=>props.modelValue,()=>{error.value='';uncertain.value=false})
async function save() {
  const target=props.target;if(!target||busy.value||uncertain.value)return
  busy.value=true;error.value=''
  try {
    if(target.kind==='student')await disableStudent(target.id)
    else if(target.kind==='room')await updateRoomStatus(target.id,target.desired)
    else await updateSeatStatus(target.id,target.desired)
    emit('update:modelValue',false);emit('saved')
  } catch(failure){uncertain.value=isUncertain(failure);error.value=feedback(failure)+(uncertain.value?'；请关闭弹窗并刷新状态、预约及操作记录核对，不要重复提交。':'')}
  finally{busy.value=false}
}
</script>
<template><ElDialog v-model="visible" :title="`确认${action}`" width="min(580px,94vw)" :show-close="!busy" :close-on-click-modal="false" :close-on-press-escape="!busy"><p>{{ target?.label }}</p><div class="notice"><template v-if="target?.kind==='student'">停用后学生不能登录，全部旧登录失效；所有未结束预约（含已签到）将取消并通知。此操作不记录违约，不提供资格恢复。</template><template v-else-if="target?.desired==='ENABLED'">解除人工停用，不恢复已取消的预约；维修限制仍由工单验收管理，空间及座位须同时满足开放和可用条件。</template><template v-else>{{ target?.desired==='ARCHIVED'?'注销永久生效，不可恢复。':'停用后可恢复。' }}受影响的全部未结束预约（含已签到）将取消、释放并通知，不记录学生违约。<span v-if="target?.kind==='room'&&target?.desired==='ARCHIVED'">空间下的全部座位也将注销。</span></template></div><p v-if="error" class="form-error" role="alert">{{ error }}</p><ElButton :type="target?.desired==='ENABLED'?'primary':'danger'" :loading="busy" :disabled="uncertain" @click="save">确认{{ action }}</ElButton><ElButton :disabled="busy" @click="visible=false">取消</ElButton></ElDialog></template>
