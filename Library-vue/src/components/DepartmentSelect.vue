<template>
  <el-select :value="value" @input="$emit('input', $event)" filterable clearable :disabled="disabled" placeholder="请选择所属院系（可搜索）" style="width:100%">
    <el-option v-if="legacyValue" :value="value" :label="value + '（原有记录）'" disabled />
    <el-option-group v-for="group in groups" :key="group.label" :label="group.label">
      <el-option v-for="department in group.options" :key="department" :label="department" :value="department" />
    </el-option-group>
  </el-select>
</template>
<script>
// One catalog is packaged by the backend and bundled by the frontend.
import catalog from '../../../Library-Server/src/main/resources/config/departments.json';
const allowed = new Set(catalog.groups.flatMap(group => group.options));
export default {
  props: { value: { type: String, default: '' }, disabled: { type: Boolean, default: false } },
  data: () => ({ groups: catalog.groups }),
  computed: { legacyValue() { return this.value && !allowed.has(this.value); } }
};
</script>
