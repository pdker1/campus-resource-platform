<script setup lang="ts">
import logo from '@/assets/fudan-university-logo.jpg'
withDefaults(defineProps<{to?:string;light?:boolean}>(),{to:'/student/rooms',light:false})
</script>
<template><RouterLink :to="to" class="brand" :class="{'brand-light':light}" aria-label="复旦大学自习空间首页"><span class="brand-lockup"><img :src="logo" alt="复旦大学校徽与中英文校名" width="231" height="160"/></span><small class="brand-caption">自习空间预约 · STUDY SPACES</small></RouterLink></template>
