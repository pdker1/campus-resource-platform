<template>
  <article class="work-order">
    <header>
      <strong>{{ order.libraryName }} · {{ order.roomName }}</strong>
      <el-tag size="small" :type="order.status === 'PENDING' ? 'warning' : 'primary'">
        {{ labels[order.status] || order.status }}
      </el-tag>
    </header>
    <p v-if="order.escalatedAt" class="overdue">
      {{ labels[order.status] }}超时 · {{ new Date(order.escalatedAt).toLocaleString('zh-CN', { hour12: false }) }} 已提醒
    </p>
    <p class="description">{{ order.description }}</p>
    <p v-if="order.note" class="note">{{ order.status === 'REPAIRING' ? '退回原因' : '处理说明' }}　{{ order.note }}</p>
    <p class="meta">提交时间　{{ new Date(order.createdAt).toLocaleString('zh-CN', { hour12: false }) }}</p>
    <p class="meta">工单编号　{{ order.orderId }}</p>
    <p v-if="order.stars" class="rating">维修评价　{{ order.stars }} 星</p>
    <slot />
  </article>
</template>
<script>
export default {
  props: { order: { type: Object, required: true } },
  data: () => ({ labels: { PENDING:'待派单', ASSIGNED:'已派单', REPAIRING:'维修中', VERIFYING:'待验收', ACCEPTED:'已验收' } })
};
</script>
<style scoped>
.work-order{border-top:1px solid #e6edf6;padding:22px 0;overflow-wrap:anywhere}
.work-order:last-child{padding-bottom:0}
header{display:flex;align-items:center;justify-content:space-between;gap:12px}
.el-tag{flex-shrink:0}
.description{white-space:pre-wrap;line-height:1.7;color:#40536d;font-size:15px;margin:12px 0}
.meta{margin:6px 0 0;color:#617490;font-size:13px;line-height:1.6}
.overdue,.rating{font-size:14px;margin:12px 0 0;font-weight:600}
.overdue{color:#a63716}
.rating{color:#865500}
.note{background:#f2f6fc;color:#305280;font-size:14px;line-height:1.6;padding:10px 14px;border-radius:6px;white-space:pre-wrap}
</style>
