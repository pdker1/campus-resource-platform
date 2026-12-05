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
    grid: { top: 20, bottom: 6, left: 4, right: 8, outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' },
    tooltip: {
      trigger: 'axis', confine: true, textStyle: { fontSize: 14, color: '#263849' },
      axisPointer: { type: 'shadow', shadowStyle: { color: '#dfecf3' } },
      valueFormatter: (value: unknown) => `${Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 4 })} 座位·小时`,
    },
    xAxis: {
      type: 'category', data: props.items.map(item => `${String(item.hour).padStart(2, '0')}:00`),
      axisTick: { show: false }, axisLine: { lineStyle: { color: '#aabcc9' } },
      axisLabel: { color: '#526673', fontSize: 12, hideOverlap: true, margin: 9 },
    },
    yAxis: {
      type: 'value', min: 0, splitNumber: 4,
      axisLabel: { color: '#526673', fontSize: 12 }, splitLine: { lineStyle: { color: '#dbe4ea', type: 'dashed' } },
    },
    series: [{
      name: '预约占用', type: 'bar', data: props.items.map(item => item.occupiedSeatHours),
      barMaxWidth: 20, itemStyle: { color: '#24638c', borderRadius: [3, 3, 0, 0] },
      emphasis: { itemStyle: { color: '#123351' } },
    }],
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
  <div ref="element" class="hourly-occupancy-chart" role="img" aria-label="北京时间0至23点预约时段分布柱状图，按预约保留座位的时间累计，含未到场时段。" />
  <details class="occupancy-data">
    <summary>查看分小时数据</summary>
    <div class="table-scroll">
      <table>
        <thead><tr><th scope="col">北京时间</th><th scope="col">预约占用（座位·小时）</th></tr></thead>
        <tbody>
          <tr v-for="item in items" :key="item.hour">
            <td>{{ String(item.hour).padStart(2,'0') }}:00—{{ String(item.hour+1).padStart(2,'0') }}:00</td>
            <td>{{ item.occupiedSeatHours.toLocaleString('zh-CN',{maximumFractionDigits:4}) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </details>
</template>

<style scoped>
.hourly-occupancy-chart { width: 100%; min-width: 0; }
details.occupancy-data { margin: 13px 0 0; border-top: 1px solid #d6e1e8; color: #36556a; }
.occupancy-data summary { width: fit-content; min-height: 40px; padding: 10px 0; font-size: 14px; }
.occupancy-data summary:focus-visible { outline: 2px solid #155784; outline-offset: 2px; }
.occupancy-data .table-scroll { max-height: 260px; overflow: auto; }
.occupancy-data table { width: 100%; min-width: 0; font-size: 13px; font-variant-numeric: tabular-nums; }
.occupancy-data :is(th, td):last-child { text-align: right; }
.occupancy-data th { color: #263849; background: #f1f5f7; }
</style>
