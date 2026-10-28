import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';

const fields = ['目标','状态','依赖','验收标准','已完成','剩余','阻塞','下一步','被测版本','验收证据'];
const statuses = new Set(['planned','in_progress','in_review','blocked','done','cancelled']);
const triage = new Set(['needs-triage','needs-info','ready-for-agent','ready-for-human','wontfix']);
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const value = (text, key) => text.match(new RegExp('^'+key+':\\s*(.+)$','m'))?.[1].trim();
const plain = text => (text || '').trim().replace(/^[-*]\s+/, '').replace(/^`([^`]+)`$/, '$1');

function files(root) {
  return [...new Set(execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean))]
    .filter(file => fs.existsSync(path.join(root,file)) && fs.statSync(path.join(root,file)).isFile()).sort();
}

function isVersioned(file) {
  if (/(^|\/)(\.git|\.local|node_modules|target|dist|uploads|\.npm-cache)(\/|$)/.test(file)) return false;
  if (/(^|\/)(\.env(?:\.[^/]*)?|private[^/]*)(\/|$)/i.test(file)) return false;
  if (file.startsWith('.scratch/')) return /^\.scratch\/[^/]+\/(?:PRD\.md|issues\/[^/]+\.md)$/.test(file);
  if (file.startsWith('docs/acceptance/')) return file === 'docs/acceptance/README.md';
  return true;
}

const isTask = file => /^\.scratch\/[^/]+\/issues\/[^/]+\.md$/.test(file);
function taskContract(text) {
  const normalized = text.replace(/\r\n?/g,'\n');
  const heading = normalized.search(/^##\s/m);
  const header = normalized.slice(0,heading<0?normalized.length:heading).replace(/^Status:.*\n?/gm,'').trim();
  const progress = new Set(['状态','已完成','剩余','阻塞','下一步','被测版本','验收证据','Comments']);
  const contract = Object.entries(sections(normalized)).filter(([name])=>!progress.has(name))
    .map(([name,body])=>[name,name==='验收标准'?body.replace(/(^- \[)[ xX](\])/gm,'$1 $2'):body]).sort(([a],[b])=>a.localeCompare(b,'en'));
  return JSON.stringify({header,contract});
}

function fingerprint(root,file) {
  const buffer = fs.readFileSync(path.join(root,file));
  return isTask(file)?{path:file,sha256:hash(taskContract(buffer.toString('utf8'))),normalization:'task-contract-v1'}:{path:file,sha256:hash(buffer)};
}

export function version(root, write = false) {
  const entries = files(root).filter(isVersioned).map(file=>fingerprint(root,file));
  const id = 'sha256:'+hash(JSON.stringify(entries));
  let baseCommit = null;
  try { baseCommit = execFileSync('git',['rev-parse','--verify','HEAD'],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim(); } catch { /* A new repository can have no commit yet. */ }
  const manifest = {schemaVersion:2,id,baseCommit,files:entries};
  const manifestPath = 'docs/acceptance/versions/'+id.slice(7)+'.json';
  if (write) {
    const absolute = path.join(root,manifestPath);
    fs.mkdirSync(path.dirname(absolute),{recursive:true});
    if (!fs.existsSync(absolute)) fs.writeFileSync(absolute,JSON.stringify(manifest,null,2)+'\n');
  }
  return {id,baseCommit,fileCount:entries.length,manifestPath};
}

function sections(text) {
  const headings = [...text.matchAll(/^##\s+(.+?)\s*$/gm)];
  const result = {};
  for (let i=0;i<headings.length;i++) {
    const name = headings[i][1].trim();
    if (Object.hasOwn(result,name)) throw new Error('重复栏目：'+name);
    result[name]=text.slice(headings[i].index+headings[i][0].length,headings[i+1]?.index??text.length).trim();
  }
  return result;
}

function checkManifest(root,id,task) {
  if (!/^sha256:[a-f0-9]{64}$/.test(id)) throw new Error('无效被测版本');
  const manifest = JSON.parse(fs.readFileSync(path.join(root,'docs/acceptance/versions',id.slice(7)+'.json'),'utf8'));
  if (!Array.isArray(manifest.files) || manifest.id!==id || 'sha256:'+hash(JSON.stringify(manifest.files))!==id) throw new Error('版本清单内容与指纹不符');
  const contract = manifest.files.find(file=>file.path===task.file);
  if (contract?.normalization!=='task-contract-v1' || contract.sha256!==fingerprint(root,task.file).sha256) throw new Error(task.id+'：任务契约与被测版本清单不符');
}

function localLinks(text) {
  return [...text.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)].map(match=>match[1].trim().replace(/^<|>$/g,''))
    .filter(link=> !/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(link));
}

function checkLinks(root) {
  for (const file of files(root).filter(file=>file.endsWith('.md'))) {
    for (const link of localLinks(fs.readFileSync(path.join(root,file),'utf8'))) {
      const target = decodeURIComponent(link.split('#')[0]);
      if (!fs.existsSync(path.resolve(root,path.dirname(file),target))) throw new Error(file+'：链接不存在 '+link);
    }
  }
}

function loadTasks(root) {
  const tasks = new Map();
  for (const file of files(root).filter(file=>/^\.scratch\/[^/]+\/issues\/[^/]+\.md$/.test(file))) {
    const text = fs.readFileSync(path.join(root,file),'utf8');
    const id = value(text,'Task');
    if (!/^[A-Z][A-Z0-9_]*-\d{3,}$/.test(id||'')) throw new Error(file+'：无效 Task ID');
    if (tasks.has(id)) throw new Error('重复 Task ID：'+id);
    const section = sections(text);
    for (const field of fields) if (!section[field]) throw new Error(id+'：缺少或空白栏目 '+field);
    const status = plain(section['状态']);
    if (!statuses.has(status)) throw new Error(id+'：无效状态 '+status);
    if (!triage.has(value(text,'Status'))) throw new Error(id+'：无效分诊标签');
    if (!['AFK','HITL'].includes(value(text,'Type'))) throw new Error(id+'：无效任务类型');
    const implementer = value(text,'Implementer');
    if (!implementer) throw new Error(id+'：缺少 Implementer');
    const lines = section['验收标准'].split(/\r?\n/).map(line=>line.trimEnd()).filter(line=>line.trim());
    const criteria = lines.map(line=>line.match(/^- \[([ xX])\]\s+(AC-\d+)[：:]\s*(.+)$/));
    if (!criteria.length || criteria.some(item=>!item) || new Set(criteria.map(item=>item[2])).size!==criteria.length) throw new Error(id+'：验收标准格式错误，所有非空行必须使用唯一 AC 编号、冒号和复选框');
    const dependencies = [...new Set(section['依赖'].match(/\b[A-Z][A-Z0-9_]*-\d{3,}\b/g)||[])];
    if (!dependencies.length && plain(section['依赖'])!=='无') throw new Error(id+'：依赖须为任务 ID 或无');
    tasks.set(id,{id,file,text,section,status,criteria,dependencies,implementer});
  }
  return tasks;
}

function checkGraph(tasks) {
  const visited = new Set(), active = new Set();
  function walk(id) {
    if (active.has(id)) throw new Error('循环依赖：'+id);
    if (visited.has(id)) return;
    active.add(id);
    for (const dependency of tasks.get(id).dependencies) {
      if (!tasks.has(dependency)) throw new Error(id+'：依赖不存在 '+dependency);
      walk(dependency);
    }
    active.delete(id); visited.add(id);
  }
  for (const id of tasks.keys()) walk(id);
}

function checkReport(root,task,id) {
  const reports = localLinks(task.section['验收证据']).filter(link=>link.endsWith('.md'));
  if (reports.length!==1) throw new Error(task.id+'：须引用一个当前独立验收报告，历史报告放 Comments');
  const absolute = path.resolve(root,path.dirname(task.file),reports[0]);
  const reportRoot = path.resolve(root,'docs/acceptance')+path.sep;
  if (!absolute.startsWith(reportRoot)) throw new Error(task.id+'：报告必须保存在 docs/acceptance 内');
  const report = fs.readFileSync(absolute,'utf8');
  if (value(report,'Task')!==task.id || value(report,'Verdict')!=='PASS') throw new Error(task.id+'：报告不是本任务的 PASS');
  const reviewer = value(report,'Reviewer');
  const automated = value(task.text,'Acceptance')==='reusable-tests';
  if (automated && (value(task.text,'Acceptance-Authorization')!=='user' || value(report,'Method')!=='reusable-tests' || !task.section.Comments?.includes('用户'))) throw new Error(task.id+'：自动测试验收缺少用户授权记录或报告方式');
  if (!reviewer || (!automated && reviewer===task.implementer) || /<|待|unknown/i.test(reviewer)) throw new Error(task.id+'：缺少独立验收者');
  if (value(report,'Tested-Version')!==id) throw new Error(task.id+'：报告与任务版本不符');
  const parts = sections(report);
  for (const field of ['验收范围与环境','实际执行与结果','未覆盖与风险','结论与后续']) if (!parts[field]) throw new Error(task.id+'：报告缺少 '+field);
  for (const criterion of task.criteria) {
    const row = parts['实际执行与结果'].split('\n').find(line=>new RegExp('^\\|\\s*'+criterion[2]+'\\s*\\|').test(line));
    if (!row || row.trim().split('|').filter(cell=>cell.trim()).at(-1).trim()!=='PASS') throw new Error(task.id+'：报告未逐项通过 '+criterion[2]);
  }
}

export function check(root,{taskId,forCompletion=false,requireCurrent=false}={}) {
  if (forCompletion && !taskId) throw new Error('完成门禁须通过 --task 指定任务');
  checkLinks(root);
  const tasks = loadTasks(root);
  if (!tasks.size) throw new Error('未发现功能任务');
  checkGraph(tasks);
  if (taskId && !tasks.has(taskId)) throw new Error('任务不存在：'+taskId);
  const selected = taskId?[tasks.get(taskId)]:[...tasks.values()];
  const current = requireCurrent?version(root).id:null;
  for (const task of tasks.values()) {
    const {section,status,id} = task;
    const completing = forCompletion && id===taskId;
    if (['in_progress','in_review','done'].includes(status) || completing) {
      for (const dependency of task.dependencies) if (tasks.get(dependency).status!=='done') throw new Error(id+'：依赖尚未完成 '+dependency);
    }
    if (completing && !['in_review','done'].includes(status)) throw new Error(id+'：尚未进入独立验收阶段');
    const tested = plain(section['被测版本']);
    if (['in_review','done'].includes(status) || completing) checkManifest(root,tested,task);
    if (requireCurrent && (!taskId || id===taskId) && tested!==current) throw new Error(id+'：被测版本不是当前内容版本');
    if (status==='done' || completing) {
      if (task.criteria.some(item=>item[1].toLowerCase()!=='x')) throw new Error(id+'：有未勾选验收标准');
      if (plain(section['剩余'])!=='无' || plain(section['阻塞'])!=='无') throw new Error(id+'：仍有剩余或阻塞');
      checkReport(root,task,tested);
    }
  }
  return {tasks:selected.map(task=>({id:task.id,status:task.status})),currentVersion:current,result:'PASS'};
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url) {
  try {
    const root = fileURLToPath(new URL('../',import.meta.url));
    const [command,...args] = process.argv.slice(2);
    const allowed = command==='version'?new Set(['--write']):new Set(['--task','--for-completion','--require-current']);
    for (let index=0;index<args.length;index++) {
      if (!allowed.has(args[index])) throw new Error('未知参数：'+args[index]);
      if (args[index]==='--task') { if (!args[index+1] || args[index+1].startsWith('--')) throw new Error('--task 缺少 ID'); index++; }
    }
    if (command==='version') console.log(JSON.stringify(version(root,args.includes('--write')),null,2));
    else if (command==='check') console.log(JSON.stringify(check(root,{taskId:args.includes('--task')?args[args.indexOf('--task')+1]:undefined,forCompletion:args.includes('--for-completion'),requireCurrent:args.includes('--require-current')}),null,2));
    else throw new Error('用法：node scripts/delivery.mjs version [--write] | check [--task ID] [--for-completion] [--require-current]');
  } catch (error) { console.error('FAIL: '+error.message); process.exitCode=1; }
}
