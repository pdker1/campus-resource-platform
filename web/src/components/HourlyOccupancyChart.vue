<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { init, use, type EChartsType } from 'echarts/core'
import { BarChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { HourlyItem } from '@/types/statistics'

use([BarChart, GridComponent, TooltipComponent, CanvasRenderer])
const props = defineProps<{ items: HourlyItem[] }>()
const element = ref<HTMLDivElement>()
let chart: EChartsType | undefined, observer: ResizeObserver | undefined
function render() {
  chart?.setOption({
    animation: false,
    grid: { top: 24, bottom: 36, left: 48, right: 20 },
    tooltip: { trigger: 'axis', textStyle: { fontSize: 14, color: '#334155' }, valueFormatter: (value: unknown) => `${Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 4 })} 座位·小时` },
    xAxis: { type: 'category', data: props.items.map(item => `${String(item.hour).padStart(2, '0')}:00`), axisTick: { show: false }, axisLabel: { color: '#64748b', fontSize: 12, hideOverlap: true } },
    yAxis: { type: 'value', min: 0, axisLabel: { color: '#64748b', fontSize: 12 }, splitLine: { lineStyle: { color: '#edf0f4' } } },
    series: [{ type: 'bar', data: props.items.map(item => item.occupiedSeatHours), barMaxWidth: 20, itemStyle: { color: '#214b81', borderRadius: [3, 3, 0, 0] } }],
  })
}
watch(() => props.items, render)
onMounted(() => {
  if (!element.value) return
  chart = init(element.value); render()
  observer = new ResizeObserver(() => chart?.resize()); observer.observe(element.value)
})
onUnmounted(() => { observer?.disconnect(); chart?.dispose() })
</script>
<template>
  <div ref="element" class="hourly-occupancy-chart" role="img" aria-label="北京时间0至23点已发生的预约占用时长柱状图" />
  <details class="occupancy-data"><summary>查看分小时数据</summary><div class="table-scroll"><table><thead><tr><th>北京时间</th><th>预约占用（座位·小时）</th></tr></thead><tbody><tr v-for="item in items" :key="item.hour"><td>{{String(item.hour).padStart(2,'0')}}:00—{{String(item.hour+1).padStart(2,'0')}}:00</td><td>{{item.occupiedSeatHours.toLocaleString('zh-CN',{maximumFractionDigits:4})}}</td></tr></tbody></table></div></details>
</template>
