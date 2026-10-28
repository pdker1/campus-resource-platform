import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require=createRequire(new URL('../Library-vue/package.json',import.meta.url));
const Vue=require('vue'), compiler=require('vue-template-compiler');
const catalog=JSON.parse(fs.readFileSync(new URL('../Library-Server/src/main/resources/config/departments.json',import.meta.url),'utf8'));
const component=compiler.parseComponent(fs.readFileSync(new URL('../Library-vue/src/components/DepartmentSelect.vue',import.meta.url),'utf8'));
const template=compiler.compile(component.template.content);
assert.deepEqual(template.errors,[]);
const definition=new Function('catalog',component.script.content.replace(/^import .*;\s*$/m,'').replace('export default','return'))(catalog);
function withSelect(value,callback) {
 const vm=new Vue({...definition,propsData:{value},render:new Function(template.render),staticRenderFns:template.staticRenderFns.map(code=>new Function(code))});
 const nodes=[];function walk(node){nodes.push(node);for(const child of node.children||[])walk(child);}walk(vm._render());
 try {callback(nodes,vm);}finally{vm.$destroy();}
}
test('all 46 screenshot options are present once and truncated names are complete',()=>{
 const names=catalog.groups.flatMap(group=>group.options);
 assert.equal(names.length,46);assert.equal(new Set(names).size,46);
 assert.equal(names[0],'中国语言文学系');assert.equal(names.at(-1),'终身教育集团(终身教育学院)');
 assert.ok(names.includes('现代物理研究所/核科学与技术系'));
 assert.ok(names.includes('智能机器人与先进制造创新学院'));
 withSelect('',nodes=>assert.deepEqual(nodes.filter(node=>node.tag==='el-option').map(node=>node.data.attrs.value),names));
});
test('selector supports searching, clearing and v-model input without creating custom options',()=>{
 withSelect('数学科学学院',(nodes,vm)=>{
  const select=nodes.find(node=>node.tag==='el-select');
  assert.ok(Object.hasOwn(select.data.attrs,'filterable'));assert.ok(Object.hasOwn(select.data.attrs,'clearable'));
  assert.equal(Object.hasOwn(select.data.attrs,'allow-create'),false);
  const emitted=[];vm.$on('input',value=>emitted.push(value));
  select.data.on.input('物理学系');select.data.on.input('');assert.deepEqual(emitted,['物理学系','']);
 });
});
test('legacy free-text values are shown as disabled records instead of being silently overwritten',()=>{
 withSelect('历史手填院系',nodes=>{
  const legacy=nodes.find(node=>node.tag==='el-option'&&node.data.attrs.value==='历史手填院系');
  assert.ok(legacy);assert.ok(Object.hasOwn(legacy.data.attrs,'disabled'));
  assert.equal(legacy.data.attrs.label,'历史手填院系（原有记录）');
 });
});
test('registration, admin creation and student profile use the same selector',()=>{
 for(const file of ['components/Login.vue','pages/admin/Tools.vue','pages/student/StudentPortal.vue']) {
  const source=fs.readFileSync(new URL('../Library-vue/src/'+file,import.meta.url),'utf8');
  assert.ok(source.includes('<DepartmentSelect v-model="'));
  assert.equal(/<el-input[^>]+v-model[^>]+(?:form.department|profileDepartment)/.test(source),false);
 }
});
