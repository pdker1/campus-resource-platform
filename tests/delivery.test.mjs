import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {version,check} from '../scripts/delivery.mjs';

const taskFile='.scratch/feature/issues/01-workflow.md';
const reportFile='docs/acceptance/LIB-001/r1.md';
function write(root,file,text) { const absolute=path.join(root,file);fs.mkdirSync(path.dirname(absolute),{recursive:true});fs.writeFileSync(absolute,text); }
function taskText(id) {return `# Fixture task
Task: LIB-001
Status: ready-for-agent
Type: AFK
Implementer: /root
## 目标
执行隔离的工作流验证。
## 状态
in_review
## 依赖
无
## 验收标准
- [x] AC-1：隔离用例可执行。
## 已完成
隔离用例。
## 剩余
无
## 阻塞
无
## 下一步
完成门禁。
## 被测版本
${id}
## 验收证据
[独立报告](../../../${reportFile})
`;}
function reportText(id) {return `# Isolated fixture only, not project acceptance
Task: LIB-001
Reviewer: /root/fixture-reviewer
Verdict: PASS
Tested-Version: ${id}
## 验收范围与环境
仅用于测试门禁的临时文件。
## 实际执行与结果
| AC-1 | fixture | 拒绝或接受匹配条件 | fixture result | PASS |
## 未覆盖与风险
此文件不是实际项目的验收证据。
## 结论与后续
仅用于隔离用例。
`;}
function fixture(action) {
 const prefix=path.resolve(os.tmpdir(),'library-delivery-test-');
 const root=fs.mkdtempSync(prefix);
 try {
  execFileSync('git',['init','--quiet',root],{stdio:'ignore'});
  write(root,'AGENTS.md','# Fixture conventions\n');
  write(root,taskFile,taskText('未验证'));
  const id=version(root,true).id;
  write(root,taskFile,taskText(id));write(root,reportFile,reportText(id));
  action({root,id,editTask:fn=>write(root,taskFile,fn(fs.readFileSync(path.join(root,taskFile),'utf8'))),editReport:fn=>write(root,reportFile,fn(fs.readFileSync(path.join(root,reportFile),'utf8')))});
 } finally {
  const resolved=fs.realpathSync(root);
  assert.ok(resolved.startsWith(prefix),'Only remove the verified temporary fixture directory');
  fs.rmSync(resolved,{recursive:true,force:true});
 }
}
const gate=root=>check(root,{taskId:'LIB-001',forCompletion:true,requireCurrent:true});

test('accepts matching independent PASS before and after closing a task',()=>fixture(({root,editTask})=>{
 assert.equal(gate(root).result,'PASS');editTask(text=>text.replace('in_review','done'));assert.equal(gate(root).result,'PASS');
}));
test('version includes uncommitted source, normative docs and PRD, but excludes runtime and progress',()=>fixture(({root,id,editTask,editReport})=>{
 editTask(text=>text+'\n## Comments\n进度更新。');editReport(text=>text+'\n附加观察。');
 write(root,'.local/env.ps1','fixture secret, not real credentials');write(root,'target/output.txt','generated');write(root,'uploads/photo.txt','uploaded');
 assert.equal(version(root).id,id);
 write(root,'application.mjs','export const feature = 1;');const sourceVersion=version(root).id;assert.notEqual(sourceVersion,id);
 write(root,'.scratch/feature/PRD.md','# New requirement');const prdVersion=version(root).id;assert.notEqual(prdVersion,sourceVersion);
 write(root,'AGENTS.md','# Changed conventions');assert.notEqual(version(root).id,prdVersion);
}));
for(const [title,mutation,pattern] of [
 ['missing required field',text=>text.replace('## 下一步','## Other'),/缺少或空白栏目/],
 ['unknown execution status',text=>text.replace('in_review','complete'),/无效状态/],
 ['unknown triage label',text=>text.replace('ready-for-agent','approved'),/无效分诊/],
 ['unchecked criterion',text=>text.replace('[x]','[ ]'),/未勾选/],
 ['remaining work',text=>text.replace('## 剩余\n无','## 剩余\n补验'),/剩余或阻塞/],
 ['unresolved blocker',text=>text.replace('## 阻塞\n无','## 阻塞\n环境不可用'),/剩余或阻塞/],
 ['missing evidence',text=>text.replace(/\[独立报告\].*/, '尚未验收。'),/独立验收报告/],
 ['unknown dependency',text=>text.replace('## 依赖\n无','## 依赖\nLIB-009'),/依赖不存在/]
]) test('rejects '+title,()=>fixture(({root,editTask})=>{editTask(mutation);assert.throws(()=>gate(root),pattern);}));
for(const [title,mutation,pattern] of [
 ['same reviewer as implementer',text=>text.replace('/root/fixture-reviewer','/root'),/独立验收者/],
 ['failed review',text=>text.replace('Verdict: PASS','Verdict: FAIL'),/不是本任务的 PASS/],
 ['wrong report version',text=>text.replace(/Tested-Version:.*/, 'Tested-Version: sha256:'+'0'.repeat(64)),/报告与任务版本不符/],
 ['criterion not actually passed',text=>text.replace('fixture result | PASS','fixture result | BLOCKED'),/未逐项通过/]
]) test('rejects '+title,()=>fixture(({root,editReport})=>{editReport(mutation);assert.throws(()=>gate(root),pattern);}));
test('rejects stale current version and tampered manifest',()=>fixture(({root,id})=>{
 write(root,'AGENTS.md','# Normative change');assert.throws(()=>gate(root),/不是当前内容版本/);
 write(root,'AGENTS.md','# Fixture conventions\n');
 const manifest='docs/acceptance/versions/'+id.slice(7)+'.json';const data=JSON.parse(fs.readFileSync(path.join(root,manifest),'utf8'));data.files[0].sha256='0'.repeat(64);write(root,manifest,JSON.stringify(data));
 assert.throws(()=>gate(root),/清单内容与指纹不符/);
}));
test('rejects unfinished dependencies and cycles',()=>fixture(({root,id,editTask})=>{
 write(root,'.scratch/feature/issues/02-dependency.md',taskText(id).replaceAll('LIB-001','LIB-002').replace('in_review','planned').replace(/\[独立报告\].*/, '尚未验收。'));
 editTask(text=>text.replace('## 依赖\n无','## 依赖\nLIB-002'));assert.throws(()=>gate(root),/依赖尚未完成/);
 const dependency='.scratch/feature/issues/02-dependency.md';write(root,dependency,fs.readFileSync(path.join(root,dependency),'utf8').replace('## 依赖\n无','## 依赖\nLIB-001'));assert.throws(()=>gate(root),/循环依赖/);
}));
test('checks links and refuses a missing manifest',()=>fixture(({root,id})=>{
 write(root,'README.md','[Broken](missing.md)');assert.throws(()=>gate(root),/链接不存在/);
 write(root,'README.md','# Existing link removed');fs.unlinkSync(path.join(root,'docs/acceptance/versions/'+id.slice(7)+'.json'));assert.throws(()=>gate(root),/ENOENT/);
}));
test('a dependency labelled done still requires its own valid independent evidence',()=>fixture(({root,id,editTask,editReport})=>{
 write(root,'.scratch/feature/issues/02-dependency.md',taskText(id).replaceAll('LIB-001','LIB-002').replace('in_review','done').replace(/\[独立报告\].*/, '尚未验收。'));
 editTask(text=>text.replace('## 依赖\n无','## 依赖\nLIB-002'));
 const current = version(root,true).id;
 editTask(text=>text.replace(id,current));editReport(text=>text.replace(id,current));
 const dependency='.scratch/feature/issues/02-dependency.md';write(root,dependency,fs.readFileSync(path.join(root,dependency),'utf8').replace(id,current));
 assert.throws(()=>gate(root),/独立验收报告/);
}));
test('rejects malformed appended acceptance criteria instead of silently ignoring them',()=>fixture(({root,editTask})=>{
 editTask(text=>text.replace('## 已完成','- [ ] AC-2 Newly requested but not accepted\n## 已完成'));
 assert.throws(()=>gate(root),/验收标准格式错误/);
}));
test('changed task goals and criteria invalidate old acceptance, including historical done records',()=>fixture(({root,id,editTask})=>{
 editTask(text=>text.replace('in_review','done').replace('执行隔离的工作流验证。','交付不同的目标。'));
 assert.notEqual(version(root).id,id);assert.throws(()=>check(root),/任务契约与被测版本清单不符/);
 editTask(text=>text.replace('交付不同的目标。','执行隔离的工作流验证。').replace('隔离用例可执行。','新的验收行为。'));
 assert.notEqual(version(root).id,id);assert.throws(()=>check(root),/任务契约与被测版本清单不符/);
}));
test('historical completion stays valid without requiring current content',()=>fixture(({root,editTask})=>{
 editTask(text=>text.replace('in_review','done'));write(root,'AGENTS.md','# Newer implementation');
 assert.equal(check(root).result,'PASS');assert.throws(()=>gate(root),/不是当前内容版本/);
}));
test('self-test acceptance requires explicit user authorization and matching report method',()=>fixture(({root,id,editTask,editReport})=>{
 editTask(text=>text.replace('Implementer: /root','Implementer: /root\nAcceptance: reusable-tests\nAcceptance-Authorization: user')+'\n## Comments\n用户明确授权自动测试验收。');
 const current=version(root,true).id;
 editTask(text=>text.replace(id,current));
 editReport(text=>text.replace(id,current).replace('Reviewer: /root/fixture-reviewer','Reviewer: /root\nMethod: reusable-tests'));
 assert.equal(gate(root).result,'PASS');
 editReport(text=>text.replace('Method: reusable-tests','Method: unspecified'));
 assert.throws(()=>gate(root),/自动测试验收缺少用户授权记录或报告方式/);
}));
