<script setup lang="ts">
import {computed} from 'vue'
import UiIcon from './UiIcon.vue'
import type {Seat} from '@/types/resource'
type MapSeat=Pick<Seat,'id'|'seatCode'|'rowNo'|'columnNo'|'hasPower'>&{availability?:'FREE'|'OCCUPIED'|'UNAVAILABLE';resourceStatus?:Seat['resourceStatus']}
const props=withDefaults(defineProps<{seats:MapSeat[];selectedId?:string;busy?:boolean;admin?:boolean}>(),{selectedId:'',busy:false,admin:false})
const emit=defineEmits<{select:[string]}>()
const rows=computed(()=>[...new Set(props.seats.map(s=>s.rowNo))].sort((a,b)=>a-b))
const columns=computed(()=>[...new Set(props.seats.map(s=>s.columnNo))].sort((a,b)=>a-b))
const sparse=computed(()=>Math.max(0,...columns.value)>99)
const count=computed(()=>sparse.value?Math.max(1,columns.value.length*2):Math.max(1,...columns.value))
function position(col:number){return sparse.value?columns.value.indexOf(col)*2+2:col+1}
function state(seat:MapSeat){return seat.availability==='UNAVAILABLE'||(seat.resourceStatus!==undefined&&seat.resourceStatus!=='ENABLED')?'disabled':seat.availability==='OCCUPIED'?'occupied':'free'}
</script>
<template><div class="seat-map-scroll"><div class="seat-map"><div class="window-wall">窗 边 采 光 区 <span>WINDOW SIDE</span></div><div v-for="row in rows" :key="row" class="seat-row" :style="{'--seat-cols':count,'min-width':`${Math.max(535,22+count*54)}px`}"><span class="row-label">{{row<=26?String.fromCharCode(64+row):row}}</span><template v-if="sparse"><span v-for="(col,index) in columns" :key="`gap-${col}`" class="sparse-column-gap" :style="{'grid-column':index*2+1}" v-show="index>0&&col>columns[index-1]!+1">{{columns[index-1]!+1}}—{{col-1}}列</span></template><button v-for="seat in seats.filter(s=>s.rowNo===row)" :key="seat.id" class="seat" :class="[state(seat),{selected:selectedId===seat.id}]" :style="{'grid-column':position(seat.columnNo)}" :title="`第${seat.rowNo}行，第${seat.columnNo}列`" :disabled="busy||!admin&&state(seat)!=='free'" :aria-label="`${seat.seatCode} ${seat.hasPower?'有插座':'无插座'} ${admin?(seat.resourceStatus==='ENABLED'?'启用':seat.resourceStatus==='DISABLED'?'停用':seat.resourceStatus==='ARCHIVED'?'已注销':'不可用'):(state(seat)==='free'?'可预约':state(seat)==='occupied'?'已预约':'不可用')}`" :aria-pressed="selectedId===seat.id" @click="emit('select',seat.id)"><span class="seat-back"/><strong>{{seat.seatCode}}</strong><UiIcon v-if="seat.hasPower" name="plug"/><span class="seat-front"/></button></div><p v-if="!rows.length" class="empty">暂无可展示的座位</p><div class="map-entrance"><UiIcon name="arrow"/>自习室入口<span>请保持安静</span></div></div></div><div class="seat-legend"><span><i class="legend-seat"/>{{admin?'启用':'可预约'}}</span><span v-if="!admin"><i class="legend-seat occupied"/>已预约</span><span><i class="legend-seat selected"/>已选择</span><span><i class="legend-seat disabled"/>{{admin?'停用':'不可用'}}</span><span><UiIcon name="plug"/>有插座</span></div></template>
