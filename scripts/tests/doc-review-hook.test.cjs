const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { run } = require('../doc-review-hook.cjs');

function fixture(t) {
  const temp = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temp, 'big-pj-doc-hook-'));
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(root)), temp);
    fs.rmSync(root, { recursive: true, force: true });
  });
  execFileSync('git', ['init', '-q'], { cwd: root, windowsHide: true });
  const write = (name, contents) => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents, 'utf8');
  };
  const session_id = 'review-test';
  return {
    root, write,
    start: turn_id => run(root, { session_id, turn_id, hook_event_name: 'UserPromptSubmit' }),
    stop: (turn_id, stop_hook_active = false) => run(root, { session_id, turn_id, stop_hook_active, hook_event_name: 'Stop' }),
  };
}

test('read-only turns ignore an existing dirty worktree and mismatched turn IDs', t => {
  const hook = fixture(t);
  hook.write('docs/Requirement/报修.md', '验收后才释放维修限制。\n');
  hook.start('turn-a');
  assert.deepEqual(hook.stop('unrelated-turn'), {});
  assert.deepEqual(hook.stop('turn-a'), {});
});

test('heading and link destination edits check links without requesting a semantic reviewer', t => {
  const hook = fixture(t);
  hook.write('scripts/check-doc-links.py', 'raise SystemExit(1)\n');
  hook.write('docs/Requirement/报修.md', '# 维修状态\n\n见[验收权限](old.md)，验收后才释放维修限制。\n');
  hook.start('turn-b');
  hook.write('docs/Requirement/报修.md', '# 报修状态\n\n见[验收权限](new.md)，验收后才释放维修限制。\n');
  const result = hook.stop('turn-b');
  assert.match(result.systemMessage, /check-doc-links\.py/);
  assert.equal(result.decision, undefined);
});

test('a rule change requests independent review once for the changed document', t => {
  const hook = fixture(t);
  hook.write('scripts/check-doc-links.py', 'raise SystemExit(0)\n');
  hook.write('docs/Requirement/报修.md', '24 小时后升级。\n');
  hook.start('turn-c');
  hook.write('docs/Requirement/报修.md', '48 小时后升级。\n');
  const result = hook.stop('turn-c');
  assert.equal(result.decision, 'block');
  assert.match(result.reason, /docs\/Requirement\/报修\.md/);
  assert.deepEqual(hook.stop('turn-c', true), {});
  assert.deepEqual(hook.stop('turn-c'), {});
});

test('an M1 Controller change checks the API and prompts review without a Markdown edit', t => {
  const hook = fixture(t);
  const controller = 'server/src/main/java/com/fudan/reservation/controller/SampleController.java';
  hook.write('scripts/check-doc-links.py', 'raise SystemExit(1)\n');
  hook.write('scripts/check-api-coverage.py', 'raise SystemExit(1)\n');
  hook.write(controller, '@GetMapping("/old")\n');
  hook.start('turn-d');
  hook.write(controller, '@GetMapping("/new")\n');
  const result = hook.stop('turn-d');
  assert.equal(result.decision, 'block');
  assert.match(result.systemMessage, /check-api-coverage\.py/);
  assert.doesNotMatch(result.systemMessage, /check-doc-links\.py/);
});

test('the configured commands work with Codex event JSON from a repository subdirectory', t => {
  const hook = fixture(t);
  const settings = require('../../.codex/hooks.json').hooks;
  hook.write('scripts/doc-review-hook.cjs', fs.readFileSync(require.resolve('../doc-review-hook.cjs'), 'utf8'));
  hook.write('scripts/check-doc-links.py', 'raise SystemExit(0)\n');
  hook.write('docs/Requirement/报修.md', '验收后才释放维修限制。\n');
  function send(event) {
    const command = settings[event][0].hooks[0].command;
    return JSON.parse(execSync(command, {
      cwd: path.join(hook.root, 'docs', 'Requirement'),
      shell: process.platform === 'win32' ? 'powershell.exe' : '/bin/sh',
      encoding: 'utf8',
      input: JSON.stringify({ session_id: 'configured-hook', turn_id: 'turn-e', hook_event_name: event }),
      windowsHide: true,
    }));
  }
  assert.deepEqual(send('UserPromptSubmit'), {});
  hook.write('docs/Requirement/报修.md', '验收前释放维修限制。\n');
  const result = send('Stop');
  assert.equal(result.decision, 'block');
  assert.equal(result.systemMessage, undefined);
});
