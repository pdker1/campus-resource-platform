import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require=createRequire(new URL('../Library-vue/package.json',import.meta.url));
const Vue=require('vue');
const compiler=require('vue-template-compiler');
const source=fs.readFileSync(new URL('../Library-vue/src/components/Header.vue',import.meta.url),'utf8');
const template=compiler.compile(compiler.parseComponent(source).template.content);
assert.deepEqual(template.errors,[]);
function render(account) {
 const view=new Vue({data:()=>({account,title:'在线选座'}),methods:{logout(){}},render:new Function(template.render),staticRenderFns:template.staticRenderFns.map(code=>new Function(code))});
 const tree=view._render();
 const nodes=[];function visit(node){nodes.push(node);for(const child of node.children||[])visit(child);}visit(tree);
 view.$destroy();return nodes;
}
test('student header renders department and supports a changed value',()=>{
 for(const department of ['计算与智能创新学院','数学科学学院']) {
  const nodes=render({role:'student',name:'测试学生',department});
  assert.ok(nodes.some(node=>node.text?.includes('所属院系：'+department)));
 }
});
test('legacy student sees an explicit empty department label; administrator has no student label',()=>{
 assert.ok(render({role:'student',name:'旧学生'}).some(node=>node.text?.includes('所属院系未填写')));
 assert.equal(render({role:'admin',name:'管理员',department:'不应展示'}).some(node=>node.text?.includes('不应展示')||node.text?.includes('所属院系')),false);
});
test('a long department keeps the full value in its tooltip',()=>{
 const department='系'.repeat(60);
 assert.ok(render({role:'student',name:'测试学生',department}).some(node=>node.data?.attrs?.title===department));
});
