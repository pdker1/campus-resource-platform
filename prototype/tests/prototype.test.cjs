const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const assets = path.join(__dirname, '../assets');
const dataSource = fs.readFileSync(path.join(assets, 'data.js'), 'utf8');
const passwordSource = fs.readFileSync(path.join(assets, 'passwords.js'), 'utf8');
const appSource = fs.readFileSync(path.join(assets, 'app.js'), 'utf8').replace(/\r\n/g, '\n');
const at = (hour, minute = 0) => Date.parse(`2026-11-02T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+08:00`);

async function launch(storage = new Map(), now = at(9, 40)) {
  const clock = { now }, inputs = new Map(), listeners = {}, windowListeners = {}, messages = [];
  let draws = 0, editing = false;
  const notices = [];
  const app = { contains: () => false, set innerHTML(value) { draws++; } };
  const node = () => ({ children: [], textContent: '', value: '', disabled: false, innerHTML: '', append() {}, remove() {}, focus() {} });
  for (const selector of ['#overlay-root', '#toast-root', '#modal-error', '#login-error', '#csv-input', '#import-password', '#import-result', '#commit-import']) inputs.set(selector, node());
  inputs.get('#toast-root').append = child => { notices.push(child.textContent || child.innerHTML.replace(/<[^>]*>/g, '')); };
  const document = {
    body: { dataset: { entry: 'student' }, style: {}, classList: { toggle() {} } },
    activeElement: { matches: () => false }, hidden: false,
    querySelector: selector => selector === '#app' ? app : selector === '#app form' && editing ? {} : inputs.get(selector) || null,
    querySelectorAll: () => [], createElement: node,
    addEventListener: (event, callback) => { listeners[event] = callback; }
  };
  class Clock extends Date { static now() { return clock.now; } }
  class Form {
    constructor(id, values, dataset = {}) { this.id = id; this.values = values; this.dataset = dataset; }
    getAttribute(name) { return name === 'id' ? this.id : null; }
  }
  class FormData {
    constructor(form) { this.values = Object.entries(form.values); }
    [Symbol.iterator]() { return this.values[Symbol.iterator](); }
  }
  class Channel {
    constructor() { Channel.current = this; }
    postMessage(message) { messages.push(structuredClone(message)); }
  }
  const location = new URL('http://localhost/student/index.html#login');
  const box = {
    Date: Clock, Intl, URL, URLSearchParams, Math, Uint32Array, document, location,
    crypto: webcrypto, TextEncoder, btoa, atob,
    history: { replaceState(a, b, url) { location.href = String(url); }, pushState(a, b, url) { location.href = String(url); } },
    localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) },
    HTMLFormElement: Form, FormData, BroadcastChannel: Channel,
    setTimeout() {}, setInterval() {}, scrollTo() {},
    addEventListener: (event, callback) => { windowListeners[event] = callback; }
  };
  box.window = box;
  vm.createContext(box);
  vm.runInContext(dataSource, box);
  vm.runInContext(passwordSource, box);
  box.FDNavigation = { defaultRoute: () => 'login', entryAt: () => 'student', entryFor: route => route.startsWith('admin') ? 'admin' : 'student', urlFor: route => new URL(`http://localhost/${route.startsWith('admin') ? 'admin' : 'student'}/index.html#${route}`) };
  box.FDView = new Proxy({ roomOptions: () => [], visibleRooms: () => [] }, { get: (target, key) => target[key] || (() => '<view>') });
  const instrumented = appSource.replace('  navigate();\n  saveState();', '  globalThis.testing={state:()=>S,U,publish,tick,syncSavedState,parseCSV,studentDataError,lengthError,limits,validateCSV,sessionRuntime,importRows:()=>importRows};\n  navigate();\n  saveState();');
  assert.notEqual(instrumented, appSource, 'test instrumentation must match the boot sequence');
  vm.runInContext(instrumented, box);
  await box.FDPrototypeReady;
  const api = box.testing;
  const submit = async (id, values, dataset = {}) => {
    if (['student-form', 'reset-form', 'revoke-form', 'room-form', 'seat-form', 'room-rules-form'].includes(id)) api.U.adminVersion = api.state().admin.version;
    inputs.get('#modal-error').textContent = '';
    inputs.get('#login-error').textContent = '';
    await listeners.submit({ target: new Form(id, values, dataset), preventDefault() {} });
    return inputs.get('#modal-error').textContent;
  };
  const click = async (action, dataset = {}) => {
    const button = { dataset: { action, ...dataset }, disabled: false };
    await listeners.click({ target: { closest: selector => selector === '[data-action]' ? button : null, matches: () => false }, button: 0, preventDefault() {} });
  };
  return { ...api, D: box.FD, passwords: box.FDPasswords, storage, inputs, clock, messages, notices, document, windowListeners, submit, click, input: target => listeners.input({ target }), draws: () => draws, edit: value => { editing = value; } };
}

let fixtureSequence = 0;
function addBooking(api, values = {}) {
  const state = api.state(), room = state.rooms[0];
  const booking = { id: `fixture-booking-${++fixtureSequence}`, student: state.students[0].id, room: room.id, seat: room.seats[0].id, date: '2026-11-02', start: 10, end: 12, created: at(9), status: 'reserved', ...values };
  state.bookings.push(booking);
  return booking;
}
function addViolation(api, values = {}) {
  const { date = api.D.dateAdd(api.D.day(api.clock.now), -1), ...overrides } = values;
  const time = api.D.at(date, 10, 15);
  const booking = addBooking(api, { date, status: 'cancelled', reason: '未签到超时', released: time });
  const violation = { id: `fixture-violation-${++fixtureSequence}`, student: booking.student, booking: booking.id, time, revoked: false, ...overrides };
  api.state().violations.push(violation);
  return violation;
}

async function login(api, role = 'student', id = '2024001001', password = 'fudan123') {
  await api.submit('login-form', { id, password }, { role });
  assert.equal(api.inputs.get('#login-error').textContent, '');
}

function recoveryFixture(api, id = '2024001001') {
  const record = { id: 'recovery-fixture', code: '123456', sent: api.clock.now, expires: api.clock.now + 300000, used: false, errors: 0 };
  api.state().recovery['student:' + id] = record;
  assert.equal(api.publish(), true);
  return record;
}

test('new browser data contains no reservation, violation or suspension history and persists only hashes', async () => {
  const api = await launch(), state = api.state();
  assert.equal(state.bookings.length, 0); assert.equal(state.violations.length, 0);
  assert.ok(state.students.every(student => student.banUntil === 0 && student.triggers.length === 0));
  const saved = JSON.parse([...api.storage.values()][0]);
  assert.equal(saved.schema, 2);
  for (const account of [saved.state.admin, ...saved.state.students]) {
    assert.equal(Object.hasOwn(account, 'password'), false);
    assert.ok(api.passwords.isEncoded(account.passwordHash));
  }
});

test('legacy plaintext storage migrates without resetting changed passwords or old reservation identities', async () => {
  const original = await launch(), record = addBooking(original);
  original.state().students[0].password = 'legacyChanged123';
  original.state().rooms[0].seats[0].archived = true;
  const raw = { schema: 1, state: structuredClone(original.state()), revision: { number: 50, source: 'legacy' } };
  delete raw.state.students[0].passwordHash;
  original.storage.set('fudan-study-prototype-state-v1', JSON.stringify(raw));
  const migrated = await launch(original.storage);
  await login(migrated, 'student', '2024001001', 'legacyChanged123');
  assert.equal(migrated.state().bookings[0].seat, record.seat);
  assert.equal(Object.hasOwn(migrated.state().students[0], 'password'), false);
  assert.equal(await migrated.passwords.verify('fudan123', migrated.state().students[0].passwordHash), false);
});

test('normal password change keeps only its current login and rejects the older window', async () => {
  const current = await launch(), other = await launch(current.storage);
  await login(current); await login(other);
  assert.equal(await current.submit('password-form', { old: 'fudan123', next: 'changed123', confirm: 'changed123' }), '');
  assert.equal(current.U.studentVersion, 1); assert.equal(current.state().session, '2024001001');
  other.tick(); assert.equal(other.state().session, '');
  assert.equal(await current.passwords.verify('changed123', current.state().students[0].passwordHash), true);
  assert.equal(current.state().audit.length, 0);
});

test('administrator can change its own password and keeps the current window', async () => {
  const api = await launch(); await login(api, 'admin', 'admin');
  assert.equal(await api.submit('password-form', { old: 'fudan123', next: 'adminChanged123', confirm: 'adminChanged123' }, { role: 'admin' }), '');
  assert.equal(api.U.adminVersion, 1);
  assert.equal(await api.passwords.verify('adminChanged123', api.state().admin.passwordHash), true);
  assert.equal(api.state().audit.length, 0);
});

test('recovery consumes its code before a failed password save and does not restore the code', async () => {
  const api = await launch(), rec = recoveryFixture(api), oldHash = api.state().students[0].passwordHash;
  const originalSet = api.storage.set.bind(api.storage);
  api.storage.set = (key, value) => {
    if (JSON.parse(value).state.students[0].version > 0) throw Error('simulated password save failure');
    return originalSet(key, value);
  };
  assert.match(await api.submit('recovery-form', { id: '2024001001', code: rec.code, password: 'newPassword123', confirm: 'newPassword123' }, { role: 'student' }), /密码未修改.*验证码已作废/);
  const persisted = JSON.parse(api.storage.get('fudan-study-prototype-state-v1')).state;
  assert.equal(persisted.recovery['student:2024001001'].used, true);
  assert.equal(persisted.students[0].passwordHash, oldHash);
  assert.equal(api.state().students[0].passwordHash, oldHash); assert.equal(api.state().audit.length, 0);
  api.inputs.set('#recovery-form', { elements: { id: { value: '2024001001' } }, dataset: { role: 'student' } });
  await api.click('send-otp'); assert.match(api.inputs.get('#modal-error').textContent, /秒后重新发送/);
});

test('failed code consumption never writes a password or emits a reset audit', async () => {
  const api = await launch(), rec = recoveryFixture(api), oldHash = api.state().students[0].passwordHash;
  api.storage.set = () => { throw Error('simulated storage unavailable'); };
  assert.match(await api.submit('recovery-form', { id: '2024001001', code: rec.code, password: 'newPassword123', confirm: 'newPassword123' }, { role: 'student' }), /本次未重置密码/);
  assert.equal(api.state().students[0].passwordHash, oldHash); assert.equal(api.state().audit.length, 0);
});

test('successful email recovery records the account itself and its explicit source', async () => {
  const api = await launch(), rec = recoveryFixture(api);
  assert.equal(await api.submit('recovery-form', { id: '2024001001', code: rec.code, password: 'newPassword123', confirm: 'newPassword123' }, { role: 'student' }), '');
  assert.equal(api.state().recovery['student:2024001001'].used, true);
  assert.equal(api.state().audit[0].actor, '2024001001');
  assert.equal(api.state().audit[0].source, 'EMAIL_SELF_SERVICE');
  await login(api, 'student', '2024001001', 'newPassword123');
});

test('session continuation failure preserves the committed new password and asks for login', async () => {
  const api = await launch(); await login(api);
  api.sessionRuntime.resume = () => { throw Error('simulated session continuation failure'); };
  await api.submit('password-form', { old: 'fudan123', next: 'committed123', confirm: 'committed123' });
  assert.ok(api.notices.includes('密码已修改，请重新登录'));
  assert.equal(api.state().session, '');
  const restored = await launch(api.storage); await login(restored, 'student', '2024001001', 'committed123');
});

test('failed publications do not allow an old window to restore a password reset by another window', async () => {
  const stale = await launch(), newer = await launch(stale.storage), originalSet = stale.storage.set.bind(stale.storage);
  stale.storage.set = () => { throw Error('simulated repeated storage failures'); };
  for (let i = 0; i < 3; i++) assert.equal(stale.publish(), false);
  stale.storage.set = originalSet;
  newer.state().students[0].passwordHash = await newer.passwords.hash('newerPassword123');
  newer.state().students[0].version++;
  assert.equal(newer.publish(), true); assert.equal(stale.syncSavedState(), true); assert.equal(stale.publish(), true);
  const persisted = JSON.parse(stale.storage.get('fudan-study-prototype-state-v1')).state;
  assert.equal(persisted.students[0].version, 1);
  assert.equal(await stale.passwords.verify('newerPassword123', persisted.students[0].passwordHash), true);
});

test('an in-flight password change cannot continue a different or newly established login', async () => {
  for (const switchAccount of [true, false]) {
    const api = await launch(); await login(api);
    const oldHash = api.state().students[0].passwordHash;
    const pending = api.submit('password-form', { old: 'fudan123', next: 'neverApplied123', confirm: 'neverApplied123' });
    api.state().session = switchAccount ? '2024001002' : '2024001001';
    api.U.studentVersion = 0; api.U.studentSession++;
    assert.match(await pending, /状态已变化/);
    assert.equal(api.state().students[0].passwordHash, oldHash);
    assert.equal(api.state().session, switchAccount ? '2024001002' : '2024001001');
    assert.equal(api.U.studentVersion, 0);
  }
});

test('registering an archived seat code creates a new identity and retains the old reservation link', async () => {
  const api = await launch(), state = api.state(), room = state.rooms[0], original = room.seats[0], history = addBooking(api, { status: 'cancelled', reason: '资源停用', released: at(9) });
  original.archived = true; original.active = false;
  assert.equal(await api.submit('seat-form', { id: original.code, row: String(original.row), col: String(original.col), power: 'yes' }, { room: room.id }), '');
  const replacement = room.seats.find(seat => !seat.archived && seat.code === original.code);
  assert.ok(replacement); assert.notEqual(replacement.id, original.id);
  assert.equal(history.seat, original.id);
  assert.equal(api.D.bookingSeatCode(state, history), original.code);
  assert.equal(api.D.availability(state, room, replacement, history.date, 14, 15), 'free');
});

test('all confirmed business data survives a new page without resetting passwords or retaining login', async () => {
  const first = await launch(), state = first.state();
  state.admin.passwordHash = await first.passwords.hash('changed123'); state.admin.version = 2;
  state.students[0].passwordHash = await first.passwords.hash('student123'); state.students[0].active = false;
  state.rooms[0].active = false; state.rooms[0].seats[0].archived = true;
  addBooking(first, { status: 'cancelled', reason: '学生资格停用', released: at(9, 40) });
  addViolation(first, { revoked: true, reason: '核对更正' });
  state.rooms[0].single = 2; state.rooms[0].continuous = 3;
  state.rooms[1].single = 4; state.rooms[1].continuous = 6;
  state.mail.push({ id: 'mail', subject: '保留测试' }); state.audit.push({ action: '停用学生', object: state.students[0].id });
  state.session = state.students[0].id; first.publish();
  const second = await launch(first.storage, at(9, 41)), restored = second.state();
  for (const key of ['admin', 'students', 'rooms', 'bookings', 'violations', 'mail', 'audit']) assert.equal(JSON.stringify(restored[key]), JSON.stringify(state[key]), key);
  assert.equal(Object.hasOwn(restored, 'settings'), false);
  assert.equal(restored.session, ''); assert.equal(second.U.adminVersion, null); assert.equal(second.U.studentVersion, null);
  assert.equal(Object.hasOwn(restored.admin, 'password'), false);
  assert(restored.students.every(student => !Object.hasOwn(student, 'password')));
});

test('reopening catches missed deadlines once using their original times without daily quota', async () => {
  const first = await launch(), state = first.state();
  addBooking(first, { id: 'deadline' });
  state.mail = []; state.violations = []; first.publish();
  const second = await launch(first.storage, at(10, 20)), restored = second.state();
  assert.equal(restored.bookings[0].status, 'cancelled'); assert.equal(restored.bookings[0].released, at(10, 15)); assert.equal(Object.hasOwn(restored.bookings[0], 'quota'), false);
  assert.equal(restored.violations.length, 1); assert.equal(restored.violations[0].time, at(10, 15));
  assert.deepEqual(Array.from(restored.mail, mail => mail.time), [at(9, 45), at(10, 10), at(10, 15)]);
  const third = await launch(first.storage, at(10, 21)); assert.equal(third.state().mail.length, 3); assert.equal(third.state().violations.length, 1);
});

test('security cooldowns and original penalty triggers survive page reload', async () => {
  const first = await launch(), state = first.state();
  state.security['student:2024001001'] = { fails: [at(9, 39)], until: at(9, 45) };
  const times = [3, 2, 1].map(days => addViolation(first, { date: first.D.dateAdd('2026-11-02', -days) }).time);
  state.students[0].triggers = [times[2]]; first.publish();
  const second = await launch(first.storage, at(9, 41));
  assert.equal(second.state().security['student:2024001001'].until, at(9, 45));
  assert.deepEqual(Array.from(second.state().students[0].triggers), [times[2]]);
});

test('reopening processes continuous signin before completing the preceding reservation', async () => {
  const first = await launch(new Map(), at(10, 50)), state = first.state(), student = state.students[0].id;
  const base = { student, room: 'r1', seat: state.rooms[0].seats[0].id, date: '2026-11-02', created: at(9) };
  state.bookings = [{ ...base, id: 'first', start: 10, end: 11, status: 'signed', signed: at(9, 55) }, { ...base, id: 'next', start: 11, end: 12, status: 'reserved' }];
  state.mail = []; state.violations = []; first.publish();
  const second = await launch(first.storage, at(11, 20)), restored = second.state();
  assert.equal(restored.bookings[0].status, 'completed'); assert.equal(restored.bookings[1].status, 'signed'); assert.equal(restored.bookings[1].signed, at(11));
  assert.equal(restored.violations.length, 0); assert(!restored.mail.some(mail => mail.key === 'next-late' || mail.key === 'next-cancel'));
});

test('an old window cannot overwrite a newer saved signin during time processing or close', async () => {
  const storage = new Map(), first = await launch(storage);
  addBooking(first); first.publish();
  const old = await launch(storage);
  first.state().bookings[0].status = 'signed'; first.state().bookings[0].signed = at(9, 55); first.publish();
  old.clock.now = at(10, 20); old.tick(); old.windowListeners.pagehide();
  const third = await launch(storage, at(10, 20)); assert.equal(third.state().bookings[0].status, 'signed'); assert.equal(third.state().violations.filter(v => v.booking === third.state().bookings[0].id).length, 0);
});

test('CSV requires the complete exact header and column order', async () => {
  const api = await launch(), valid = '学号,姓名,所属院系,邮箱\nnew01,张三,数学科学学院,test@example.edu';
  assert.equal(api.parseCSV(valid).rows.length, 1);
  for (const invalid of ['\n' + valid, valid.split('\n')[1], valid.replace('姓名,所属院系', '所属院系,姓名'), valid.replace('邮箱\n', '邮箱,密码\n'), valid.replace('姓名,所属院系,邮箱', '姓名,院系,邮箱')]) assert.throws(() => api.parseCSV(invalid), /表头及顺序/);
  assert.equal(api.parseCSV('\uFEFF' + valid.replaceAll('\n', '\r\n')).rows.length, 1);
});

test('CSV quoting and physical error row numbers are preserved', async () => {
  const api = await launch(), csv = '学号,姓名,所属院系,邮箱\n\nnew01,"张,三",数学科学学院,test@example.edu';
  const parsed = api.parseCSV(csv); assert.equal(parsed.rows[0][1], '张,三'); assert.equal(parsed.lines[0], 3);
  assert.throws(() => api.parseCSV('学号,姓名,所属院系,邮箱\nnew01,"张三,数学科学学院,test@example.edu'), /引号未闭合/);
});

test('student field limits count characters and use the same validation for import and single add', async () => {
  const api = await launch(), valid = ['a'.repeat(32), '𠮷'.repeat(50), '数学科学学院', 'a'.repeat(249) + '@x.co'];
  assert.equal(api.studentDataError(valid), '');
  for (const [index, label] of [[0, '学号'], [1, '姓名'], [3, '邮箱']]) {
    const row = [...valid]; row[index] += '字'; assert.match(api.studentDataError(row), new RegExp(label + '最多'));
  }
  const before = api.state().students.length;
  assert.match(await api.submit('student-form', { id: 'a'.repeat(33), name: '张三', dept: valid[2], email: 'new@example.edu', password: 'fudan123' }), /学号最多 32/);
  assert.equal(api.state().students.length, before);
});

test('invalid CSV rejects the entire batch and reports the correct row', async () => {
  const api = await launch(), before = api.state().students.length;
  api.inputs.get('#csv-input').value = '学号,姓名,所属院系,邮箱\nnew01,张三,数学科学学院,a@example.edu\nnew02,' + '名'.repeat(51) + ',数学科学学院,b@example.edu';
  api.inputs.get('#import-password').value = 'fudan123'; api.validateCSV();
  assert.equal(api.importRows().length, 0); assert.equal(api.inputs.get('#commit-import').disabled, true);
  assert.match(api.inputs.get('#import-result').textContent, /第 3 行：姓名最多 50/); assert.equal(api.state().students.length, before);
});

test('room and seat overlength submissions leave resources unchanged', async () => {
  const api = await launch(), count = api.state().rooms.length;
  assert.match(await api.submit('room-form', { name: '名'.repeat(101), location: '位置' }), /名称最多 100/);
  assert.match(await api.submit('room-form', { name: '自习室', location: '位'.repeat(201) }), /位置说明最多 200/); assert.equal(api.state().rooms.length, count);
  const room = api.state().rooms.find(room => room.type === 'department'), seats = room.seats.length;
  assert.match(await api.submit('seat-form', { id: '座'.repeat(21), row: '5', col: '1', power: 'yes' }, { room: room.id }), /座位编号最多 20/); assert.equal(room.seats.length, seats);
});

test('seat registration uses room type for the form, row edits and saved code', async () => {
  const api = await launch(), state = api.state();
  api.U.adminVersion = state.admin.version;
  const department = state.rooms.find(room => room.type === 'department');
  const publicRoom = state.rooms.find(room => room.type === 'public');
  const manualCode = '座'.repeat(20);
  for (const [room, row, generatedCode] of [[department, 5, null], [publicRoom, 7, 'G301']]) {
    await api.click('add-seat', { id: room.id });
    const field = api.inputs.get('#overlay-root').innerHTML.match(/<input name="id"[^>]*>/)?.[0];
    assert.ok(field, 'seat registration form must render a code field');
    assert.equal(field.includes('readonly'), Boolean(generatedCode));
    const fields = { id: { value: manualCode }, row: { value: String(row) }, col: { value: '1' } };
    api.input({ name: 'row', closest: selector => selector === '#seat-form', matches: () => false,
      form: { dataset: { room: room.id }, elements: { namedItem: name => fields[name] } } });
    assert.equal(fields.id.value, generatedCode ?? manualCode);
    assert.equal(await api.submit('seat-form', { id: manualCode, row: fields.row.value, col: fields.col.value, power: 'yes' }, { room: room.id }), '');
    assert.equal(room.seats.at(-1).code, generatedCode ?? manualCode);
  }
});

test('overlength reset and revoke reasons do not change account, violation, or audit', async () => {
  const api = await launch(), state = api.state(), student = state.students[0], passwordHash = student.passwordHash;
  addViolation(api);
  assert.match(await api.submit('reset-form', { verified: 'on', reason: '因'.repeat(501), password: 'changed123' }, { id: student.id }), /重置原因最多 500/);
  assert.equal(student.passwordHash, passwordHash); assert.equal(state.audit.length, 0);
  assert.match(await api.submit('revoke-form', { reason: '因'.repeat(501) }, { id: state.violations[0].id }), /撤销原因最多 500/);
  assert.equal(state.violations[0].revoked, false); assert.equal(state.audit.length, 0);
  assert.equal(await api.submit('reset-form', { verified: 'on', reason: '因'.repeat(500), password: 'changed123' }, { id: student.id }), '');
  assert.equal(await api.passwords.verify('changed123', student.passwordHash), true); assert.equal(state.audit[0].reason.length, 500);
});

test('automatic minute updates leave forms intact', async () => {
  const api = await launch(new Map(), at(10, 59)); api.edit(true); const before = api.draws();
  api.clock.now = at(11); api.tick(); assert.equal(api.draws(), before);
  api.edit(false); api.tick(); assert(api.draws() > before);
});

test('daily totals above eight hours are allowed while overlapping locations are rejected', async () => {
  const api = await launch(), state = api.state(), date = '2026-11-03';
  state.session = state.students[0].id;
  const room = state.rooms[0], base = { student: state.session, room: room.id, seat: room.seats[0].id, date, status: 'reserved' };
  state.bookings = [{ ...base, id: 'morning', start: 8, end: 12 }, { ...base, id: 'afternoon', start: 13, end: 17 }];
  assert.equal(api.D.reservationPolicyError(state, room, date, 18, 20), '');
  assert(api.D.bookableEndTimes(state, { date, start: 18 }, [room]).includes(20));
  assert.match(api.D.reservationPolicyError(state, state.rooms[1], date, 11, 13), /同一时间段只能预约一个位置/);
});

test('cross-room continuous reservations use the new target room limit', async () => {
  const api = await launch(), state = api.state(), date = '2026-11-03', first = state.rooms[0], target = state.rooms[1];
  state.session = state.students[0].id; first.single = first.continuous = 2; target.single = target.continuous = 4;
  state.bookings = [{ id: 'prior', student: state.session, room: first.id, seat: first.seats[0].id, date, start: 8, end: 10, status: 'reserved' }];
  assert.equal(api.D.reservationPolicyError(state, target, date, 10, 12), '');
  assert(api.D.bookableEndTimes(state, { date, start: 10 }, [target]).includes(12));
  assert.match(api.D.reservationPolicyError(state, first, date, 10, 12), /目标空间/);
  assert.equal(api.D.bookableEndTimes(state, { date, start: 10 }, [first]).length, 0);
});

test('room rule edits are independent, persist and leave existing reservations intact', async () => {
  const api = await launch(), state = api.state(), room = state.rooms[0], other = state.rooms[1];
  const otherRules = JSON.stringify({ open: other.open, close: other.close, single: other.single, continuous: other.continuous });
  const id = addBooking(api).id;
  assert.equal(await api.submit('room-rules-form', { open: '8', close: '22', single: '1', continuous: '2' }, { id: room.id }), '');
  assert.equal(room.single, 1); assert.equal(room.continuous, 2); assert.equal(state.bookings.find(b => b.id === id).status, 'reserved');
  assert.equal(JSON.stringify({ open: other.open, close: other.close, single: other.single, continuous: other.continuous }), otherRules);
  const restored = (await launch(api.storage)).state().rooms.find(r => r.id === room.id); assert.equal(restored.single, 1); assert.equal(restored.continuous, 2);
});

test('opening edits that exclude unfinished reservations are rejected without side effects', async () => {
  const api = await launch(), state = api.state(), room = state.rooms[0], original = JSON.stringify(room), mailCount = state.mail.length;
  addBooking(api);
  const bookings = JSON.stringify(state.bookings);
  assert.match(await api.submit('room-rules-form', { open: '8', close: '11', single: '4', continuous: '4' }, { id: room.id }), /影响未结束预约/);
  assert.equal(JSON.stringify(room), original); assert.equal(JSON.stringify(state.bookings), bookings); assert.equal(state.mail.length, mailCount); assert.equal(state.audit.length, 0);
  state.bookings.filter(b => b.room === room.id).forEach(b => { b.status = 'cancelled'; });
  assert.equal(await api.submit('room-rules-form', { open: '8', close: '11', single: '4', continuous: '4' }, { id: room.id }), ''); assert.equal(room.close, 11);
});

test('department laboratories use seat bookings and deny students from other departments', async () => {
  const api = await launch(), state = api.state(), date = '2026-11-03', lab = state.rooms.find(r => r.type === 'department');
  lab.name = '计算机系专属实验室'; lab.single = lab.continuous = 1; lab.open = 10; lab.close = 17; state.bookings = [];
  state.session = '2024001001'; assert.equal(api.D.eligible(lab, state.students[0]), true);
  assert.deepEqual(Array.from(api.D.bookableEndTimes(state, { date, start: 10 }, [lab], lab.seats[0].id)), [11]);
  state.session = '2024001002'; assert.equal(api.D.eligible(lab, state.students[1]), false); assert.equal(api.D.bookableEndTimes(state, { date, start: 10 }, [lab]).length, 0);
});

test('legacy global rules migrate into rooms without overwriting saved room-specific settings', async () => {
  const original = await launch(), legacy = JSON.parse(JSON.stringify(original.state()));
  legacy.bookings.push({ ...addBooking(original), quota: 2 });
  legacy.rooms.forEach(room => { delete room.single; delete room.continuous; }); legacy.settings = { single: 6, continuous: 8 };
  legacy.rooms[1].single = 1; legacy.rooms[1].continuous = 2;
  const storage = new Map([['fudan-study-prototype-state-v1', JSON.stringify({ schema: 1, state: legacy, revision: { number: 7, source: 'legacy' } })]]);
  const state = (await launch(storage)).state();
  assert.equal(state.rooms[0].single, 6); assert.equal(state.rooms[0].continuous, 8);
  assert.equal(state.rooms[1].single, 1); assert.equal(state.rooms[1].continuous, 2);
  assert.equal(Object.hasOwn(state, 'settings'), false); assert.equal(Object.hasOwn(state.bookings[0], 'quota'), false);
});
