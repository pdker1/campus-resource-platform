<template>
  <div :class="['fudan-brand', { 'fudan-brand--inverse': inverse, 'fudan-brand--large': large }]">
    <img class="fudan-brand__seal" src="/branding/fudan-emblem.svg" alt="复旦大学校徽" />
    <div class="fudan-brand__text"><strong>复旦大学</strong><span>{{ subtitle }}</span></div>
  </div>
</template>
<script>
export default { props: { inverse: Boolean, large: Boolean, subtitle: { type: String, default: '图书馆 · 座位预约' } } };
</script>
<style scoped>
.fudan-brand{display:flex;align-items:center;gap:11px;min-width:0;color:#0e419c}.fudan-brand__seal{display:block;flex-shrink:0;width:43px;height:43px;object-fit:contain}.fudan-brand__text{min-width:0}.fudan-brand__text strong{display:block;font-family:'STSong','SimSun',serif;font-size:22px;font-weight:700;letter-spacing:3px;line-height:1.2;white-space:nowrap}.fudan-brand__text span{display:block;font-size:10px;letter-spacing:1px;margin-top:7px;color:#7e8da5;white-space:nowrap}.fudan-brand--inverse{color:#fff}.fudan-brand--inverse .fudan-brand__seal{filter:brightness(0) invert(1)}.fudan-brand--inverse .fudan-brand__text span{color:#b8cae8}.fudan-brand--large .fudan-brand__seal{width:64px;height:64px}.fudan-brand--large .fudan-brand__text strong{font-size:30px}.fudan-brand--large .fudan-brand__text span{font-size:11px;letter-spacing:2px}
</style>
