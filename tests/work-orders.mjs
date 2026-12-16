// Only against a dedicated, seeded test server. See .scratch/maintenance/PRD.md.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const { TEST_BASE_URL: base, M3_TEST_DB: db, DB_PASSWORD, LIBRARY_ADMIN_PASSWORD } = process.env;
assert.match(base || '', /^http:\/\/127\.0\.0\.1:\d+(\/api)?$/);
assert.match(db || '', /^library_m3_qa_[a-zA-Z0-9_]+$/);
assert.ok(DB_PASSWORD && LIBRARY_ADMIN_PASSWORD);
const sql = input => execFileSync('mysql', ['-h', '127.0.0.1', '-u', 'root', '-N', '-B', db], {
  input, encoding: 'utf8', env: { ...process.env, MYSQL_PWD: DB_PASSWORD }
}).trim();
const prefix = 'm3_' + randomUUID().slice(0, 8);
const path = 'student/work-orders';
const roomId = 'central-1';
const report = { roomId, description: '靠窗第三排灯不亮' };
const users = [];
const escalation = process.argv.includes('--escalation');
const repair = escalation || process.argv.includes('--repair');
let checks = 0;
async function api(route, token, body, code = 200, method = body ? 'POST' : 'GET') {
  const response = await fetch(base + '/' + route, {
    method, headers: { 'Content-Type':'application/json', ...(token && { token }) },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  assert.ok([].concat(code).includes(data.code), method + ' ' + route + ': expected ' + code + ', actual ' + data.code);
  checks++;
  return data;
}
const login = (username, password) => api('auth/login', null, { username, password });
await api(path, null, undefined, 401);
await api(path, null, report, 401);
const admin = (await login('admin', LIBRARY_ADMIN_PASSWORD)).token;
try {
  await api(path, admin, report, 403);
  await api(path, admin, undefined, 403);
  const password = randomUUID();
  for (const username of [prefix+'a', prefix+'b']) {
    await api('auth/register', null, { username, password, name: '测试学生', schoolId:'campus' });
    const user = await login(username, password);
    users.push(user);
    assert.equal(sql(`SELECT user_id FROM web_account WHERE username='${username}'`), user.account.userId);
  }
  const [a, b] = users;
  const seats = async () => (await api('student/seats?today=false&idx=0&roomId='+roomId, a.token)).data.librarySeats;
  const before = await seats();
  const free = before.find(s => !s.repair && !s.red);
  assert.ok(free);
  sql(`INSERT INTO school (school_id,name) VALUES ('${prefix}','QA');
       INSERT INTO library (library_id,school_id,name) VALUES ('${prefix}','${prefix}','QA');
       INSERT INTO library_room (room_id,library_id,name) VALUES ('${prefix}','${prefix}','QA');`);
  for (const bad of [{description:'x'}, {...report, description:'   '}, {...report, description:'灯'.repeat(501)}]) {
    await api(path, a.token, bad, 400);
  }
  for (const id of [prefix, prefix+'missing']) await api(path, a.token, {...report, roomId:id}, 403);
  assert.deepEqual((await api(path, a.token)).data, []);
  const created = (await api(path, a.token, {
    ...report, userId:b.account.userId, reporterId:b.account.userId, schoolId:prefix, status:'COMPLETED'
  })).data;
  assert.ok(created.orderId);
  assert.equal(created.status, 'PENDING');
  const relogin = await login(a.account.username, password);
  a.token = relogin.token;
  const records = (await api(path, a.token)).data;
  assert.equal(records.length, 1);
  assert.equal(records[0].orderId, created.orderId);
  assert.equal(records[0].description, report.description);
  assert.equal(records[0].status, 'PENDING');
  assert.ok(records[0].roomName && records[0].libraryName && records[0].createdAt);
  assert.deepEqual((await api(path+'?userId='+a.account.userId, b.token)).data, []);
  await api(path, b.token, {...report, description:'灯'.repeat(500)});
  assert.equal((await api(path, b.token)).data[0].description.length, 500);
  assert.equal((await api(path, a.token)).data.length, 1);
  const flags = rows => rows.map(s => [s.seatId, s.repair, s.red]).sort();
  assert.deepEqual(flags(await seats()), flags(before));
  if (process.argv.includes('--dispatch')) {
    const { verifyDispatch } = await import('./work-order-dispatch.mjs');
    await verifyDispatch({ api, admin, a, b, sql, prefix, orderId: created.orderId, path, login, password, users });
    assert.deepEqual(flags(await seats()), flags(before));
  }
  await api('student/reservations', a.token, [{libraryId:'central',roomId,seatId:free.seatId,today:false,timeIdx:0}]);
  const booking = (await api('student/reservations', a.token)).data[0];
  assert.equal(booking.seatId, free.seatId);
  if (repair) {
    const { verifyRepair } = await import('./work-order-repair.mjs');
    // The dispatch suite already withdrew two assignments on its own order.
    const orderId = process.argv.includes('--dispatch') ? (await api(path,a.token,report)).data.orderId : created.orderId;
    const fixture = {api, admin, a, b, sql, path, prefix, orderId};
    const audit = escalation ? (await import('./work-order-escalation.mjs')).escalationChecks(fixture) : null;
    await verifyRepair({...fixture, report, free:before.filter(s=>!s.repair && !s.red), booking, audit});
  }
  const beforeMigration = (await api(path, a.token)).data;
  assert.equal(beforeMigration[0].status, repair ? 'ACCEPTED' : 'PENDING');
  const migration = ['002-m3-work-order.sql', '003-m3-order-collation.sql'].map(name =>
    readFileSync(new URL('../Library-Server/src/main/resources/sql/migrations/'+name, import.meta.url), 'utf8')
  ).join('\n');
  sql(migration);
  sql(migration);
  assert.deepEqual((await api(path, a.token)).data, beforeMigration);
  assert.equal((await api('student/reservations', a.token)).data[0].receiveId, booking.receiveId);
  await api('student/reservations/'+booking.receiveId, a.token, undefined, 200, 'DELETE');
  assert.deepEqual(flags(await seats()), flags(before));
} finally {
  const reporters = `SELECT user_id FROM web_account WHERE username IN ('${prefix}a','${prefix}b')`;
  for (const table of ['m3_escalation','m3_rating']) {
    if (sql(`SHOW TABLES LIKE '${table}'`))
      sql(`DELETE FROM ${table} WHERE order_id IN (SELECT order_id FROM m3_work_order WHERE reporter_id IN (${reporters}))`);
  }
  if (repair) {
    const owned = `SELECT o.order_id FROM m3_work_order o JOIN web_account a ON a.user_id=o.reporter_id WHERE a.username='${prefix}a'`;
    sql(`DELETE FROM m1_room_restriction WHERE source_module='M3' AND source_id IN (${owned});
         DELETE FROM m3_repair_event WHERE order_id IN (${owned});`);
  }
  if ((repair || process.argv.includes('--dispatch')) && sql("SHOW TABLES LIKE 'm3_dispatch'")) {
    sql(`DELETE d FROM m3_dispatch d JOIN m3_work_order o ON o.order_id=d.order_id
         JOIN web_account a ON a.user_id=o.reporter_id WHERE a.username='${prefix}a';
         DELETE t FROM m3_technician t JOIN web_account a ON a.user_id=t.user_id
         WHERE a.username IN ('${prefix}a','${prefix}b','${prefix}c');`);
  }
  sql(`DELETE FROM m3_work_order WHERE reporter_id IN (${reporters});
       DELETE FROM library_room WHERE room_id='${prefix}';
       DELETE FROM library WHERE library_id='${prefix}';
       DELETE FROM school WHERE school_id='${prefix}';`);
  for (const user of users) await api('admin/users/'+user.account.userId, admin, undefined, 200, 'DELETE');
  await api('auth/logout', admin, {}, 200);
}
console.log('PASS', escalation ? 'M3-004' : repair ? 'M3-003' : process.argv.includes('--dispatch') ? 'M3-002' : 'M3-001', checks, 'API checks, isolation, reservation and migration replay');
