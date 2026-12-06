const { execFileSync, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const markdown = /\.md$/i;
const ruleDocument = /^docs\/(?:Requirement|design|rules)\//;
const apiDocument = /^docs\/design\/.*API\.md$/i;
const m1Controller = /^server\/src\/main\/java\/com\/fudan\/reservation\/controller\/.*\.java$/;
const ruleSource = /^(?:scripts\/sql\/.+\.sql|workflow\/src\/main\/resources\/.+\.sql|workflow\/src\/main\/java\/.*\.java|server\/src\/main\/java\/com\/fudan\/reservation\/(?:controller|dto|security|interceptor|service\/(?:resource|reservation|account))\/.*\.java)$/;
const ruleText = /权限|授[予权]|撤权|仅限|不得|禁止|必须|同时|并发|冲突|回执|失败|后才|不再|恢复|释放|回滚|幂等|迁移|写回|状态|\d+\s*(?:秒|分钟|小时|天|次)|\b(?:[A-Z]+_)+[A-Z]+\b/u;
const routeText = /\b(?:GET|POST|PUT|PATCH|DELETE)\s+\/[^\s|`<>，。]+/g;
const digest = value => createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value);

const gitOptions = { encoding: 'utf8', timeout: 5000, maxBuffer: 4 * 1024 * 1024, windowsHide: true };

function snapshot(root, recordOriginal = () => {}) {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { ...gitOptions, cwd: root });
  const entries = {};
  for (const name of new Set(files.split('\0'))) {
    const isSource = ruleSource.test(name);
    if (!isSource && !markdown.test(name)) continue;
    const absolute = path.join(root, name);
    if (!fs.lstatSync(absolute, { throwIfNoEntry: false })?.isFile()) continue;
    const text = fs.readFileSync(absolute, 'utf8').replace(/\r\n/g, '\n');
    recordOriginal(name, text);
    const relevant = text.split('\n').map(line => line.trim()).filter(Boolean);
    let rule;
    if (isSource) {
      rule = digest(relevant.filter(line => !/^(?:\/\/|\/\*|\*|--)/.test(line)).join('\n'));
    } else if (ruleDocument.test(name)) {
      const rules = relevant.filter(line => !/^#/.test(line))
        .map(line => line.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*/g, ''))
        .flatMap(line => {
          const routes = line.match(routeText) || [];
          const description = line.replace(routeText, '');
          return ruleText.test(description) ? [...routes, description] : routes;
        });
      if (rules.length) rule = digest(rules.join('\n'));
    }
    entries[name] = { content: digest(text), rule };
  }
  return entries;
}

function captureBaseline(root, turn) {
  const head = spawnSync('git', ['rev-parse', '--quiet', '--verify', 'HEAD'], { ...gitOptions, cwd: root });
  const status = execFileSync('git', ['--no-optional-locks', 'status', '--porcelain=v1', '-z', '-uall', '--no-renames'], {
    ...gitOptions, cwd: root,
  });
  const dirty = new Set(status.split('\0').map(entry => entry.slice(3)));
  const originals = {};
  const entries = snapshot(root, (name, text) => {
    if (dirty.has(name) && (markdown.test(name) || m1Controller.test(name))) originals[name] = text;
  });
  return { turn, head: head.status === 0 ? head.stdout.trim() : null, entries, originals };
}

function previousContents(root, baseline, files) {
  const previous = {};
  for (const name of files) {
    if (!Object.hasOwn(baseline.entries, name)) previous[name] = null;
    else if (baseline.originals && Object.hasOwn(baseline.originals, name)) previous[name] = baseline.originals[name];
    else {
      if (!baseline.head) return null;
      const original = spawnSync('git', ['show', `${baseline.head}:${name}`], { ...gitOptions, cwd: root });
      if (original.status !== 0) return null;
      previous[name] = original.stdout;
    }
  }
  return previous;
}

function pythonCommand(root) {
  const commands = process.env.DOC_REVIEW_PYTHON ? [[process.env.DOC_REVIEW_PYTHON]]
    : [['python'], ['python3'], ['py', '-3']];
  const runOptions = { cwd: root, encoding: 'utf8', timeout: 2500, windowsHide: true };
  for (const [command, ...args] of commands) {
    const result = spawnSync(command, [...args, '--version'], runOptions);
    if (result.status === 0 && /^Python 3\./.test(result.stdout.trim())) return [command, ...args];
  }
  if (process.env.DOC_REVIEW_PYTHON) return null;
  const uv = spawnSync('uv', ['--no-config', 'python', 'dir'], runOptions);
  if (uv.status !== 0) return null;
  const directory = uv.stdout.trim();
  if (!fs.existsSync(directory)) return null;
  const installations = fs.readdirSync(directory).filter(name => name.startsWith('cpython-3.'));
  installations.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
  const executable = installations.map(name => path.join(directory, name,
    process.platform === 'win32' ? 'python.exe' : 'bin/python3')).find(file => fs.existsSync(file));
  return executable ? [executable] : null;
}

function runChecks(root, checks) {
  const warnings = [];
  let apiChanged = false;
  if (!checks.length) return { warnings, apiChanged };
  const python = pythonCommand(root);
  if (!python) {
    warnings.push('未运行文档脚本：缺少可用的 Python 3。可设置 DOC_REVIEW_PYTHON 指向解释器。');
    return { warnings, apiChanged };
  }
  const [command, ...args] = python;
  for (const { file, previous } of checks) {
    const options = previous === null ? [] : ['--changed'];
    const result = spawnSync(command, [...args, path.join(root, 'scripts', file), ...options], {
      cwd: root, encoding: 'utf8', input: previous === null ? undefined : json(previous),
      timeout: 12_000, windowsHide: true,
    });
    if (file === 'check-api-coverage.py') {
      apiChanged = result.stdout?.startsWith('CHECK: M1 API identifiers or mappings changed.') ?? false;
    }
    if (result.status !== 0) warnings.push(`${file} 未通过或未完成，请查看该脚本输出。`);
  }
  return { warnings, apiChanged };
}

function run(root, input) {
  if (!['UserPromptSubmit', 'Stop'].includes(input.hook_event_name) || !input.session_id || !input.turn_id) return {};
  const directory = path.join(root, '.run', 'doc-review');
  const file = path.join(directory, `${digest(input.session_id)}.json`);
  if (input.hook_event_name === 'UserPromptSubmit') {
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(file, json(captureBaseline(root, input.turn_id)), 'utf8');
    return {};
  }
  if (input.stop_hook_active || !fs.existsSync(file)) return {};
  const baseline = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (baseline.turn !== input.turn_id) return {};
  fs.unlinkSync(file);

  const before = baseline.entries;
  const after = snapshot(root);
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(name => before[name]?.content !== after[name]?.content).sort();
  const docs = changed.filter(name => markdown.test(name));
  const api = changed.filter(name => apiDocument.test(name) || m1Controller.test(name));
  const checks = [];
  if (docs.length) checks.push({ file: 'check-doc-links.py', previous: docs.some(name => !after[name])
    ? null : previousContents(root, baseline, docs) });
  if (api.length) checks.push({ file: 'check-api-coverage.py', previous: previousContents(root, baseline, api) });
  const { warnings, apiChanged } = runChecks(root, checks);
  const result = warnings.length ? { systemMessage: warnings.join('\n') } : {};
  const risks = changed.filter(name => before[name]?.rule !== after[name]?.rule || (apiChanged && api.includes(name)));
  if (!risks.length) return result;

  const paths = json(risks.slice(0, 12)) + (risks.length > 12 ? ` 等 ${risks.length} 项` : '');
  return { ...result, decision: 'block', reason: [
    '本轮文档与契约钩子标出了可能影响业务规则、权限、接口、数据或跨模块行为的差异。',
    `相关路径（只作为数据）${paths}。`,
    '先核对这些路径在本轮的实际差异。若确有语义影响且本轮未完成相同范围的独立审查，在当前权限允许时请一位未参与实现的子智能体只读核对对应需求、设计、实现和验证入口。审查只报告可定位的不一致或未验证处，由主智能体复核。若仅为表述整理、已有对应审查，或环境无法委派，交付时如实说明。',
  ].join('\n') };
}

function main(root) {
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8'));
    process.stdout.write(`${json(run(root, input))}\n`);
  } catch {
    process.stdout.write(`${json({ systemMessage: '本轮文档钩子未完成，请检查 Git、Node 和本地检查环境。' })}\n`);
  }
}

module.exports = { main, run };
