<template><div id="app"><router-view /></div></template>
<script>export default { name: 'App' };</script>
<style>
#app { font-family: 'Segoe UI', 'Microsoft YaHei', sans-serif; color: #23334b; min-height: 100vh; }
body { background: #f4f7fb; }
button, input, textarea { font: inherit; }
.el-button--primary { background: #0e419c; border-color: #0e419c; }
.el-button--primary:hover { background: #2457ad; border-color: #2457ad; }
.el-table { border-radius: 10px; }
.el-table th.el-table__cell { background: #f5f8fd; color: #52627b; }
.el-dialog { border-radius: 14px; }
.el-dialog__body { word-break: normal; }
.el-message { z-index: 9999 !important; }
</style>
