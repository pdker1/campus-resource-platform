import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Run with node tests/work-orders.mjs --dispatch in the same isolated fixture.
export async function verifyDispatch({ api, admin, a, b, sql, prefix, orderId, path, login, password, users }) {
  const root = 'admin/work-orders';
  const staff = (username, enabled, code) => api(root+'/technicians', admin, {username, enabled}, code);
  const assign = (user, code) => api(root+'/'+orderId+'/assign', admin, {username:user.account.username}, code);
  const jobs = async user => (await api(path+'/assigned', user.token)).data;
  const summary = async () => (await api(root, admin)).data.orders.find(o => o.orderId === orderId);
  const withdraw = (id, code) => api(root+'/dispatch/'+id+'/withdraw', admin, {}, code);
  const username = prefix+'c';
  await api('auth/register', null, {username, password, name:'维修测试', schoolId:'campus'});
  const c = await login(username, password);
  users.push(c);
  await api(root+'/technicians', a.token, {username, enabled:true}, 403);
  await api(root+'/'+orderId+'/assign', a.token, {username}, 403);
  assert.deepEqual(await jobs(a), []);
  await assign(b, 403);
  sql(`UPDATE user_school SET school_id='${prefix}' WHERE user_id='${c.account.userId}'`);
  try { await staff(username, true, 403); }
  finally { sql(`UPDATE user_school SET school_id='campus' WHERE user_id='${c.account.userId}'`); }
  for (const user of [a,b,c]) await staff(user.account.username, true);
  await assign(a, 403);
  await api('admin/users', b.token, undefined, 403);
  const results = await Promise.all([assign(b, [200,409]), assign(b, [200,409])]);
  assert.deepEqual(results.map(r=>r.code).sort(), [200,409]);
  const [job] = await jobs(b);
  assert.equal(job.orderId, orderId);
  assert.deepEqual(Object.keys(job).sort(), ['createdAt','description','libraryName','note','orderId','phase','roomName','status']);
  assert.deepEqual(await jobs(c), []);
  assert.equal((await api(path, a.token)).data[0].status, 'ASSIGNED');
  await staff(b.account.username, false, 409);
  const original = await summary();
  assert.equal(original.technician, b.account.username);
  await withdraw(original.dispatchId);
  await staff(b.account.username, false);
  assert.deepEqual(await jobs(b), []);
  await assign(c);
  await withdraw(original.dispatchId, 409);
  assert.equal((await jobs(c))[0].orderId, orderId);
  const history = () => sql(`SELECT dispatch_id, assigned_by, assigned_at, withdrawn_by, withdrawn_at
    FROM m3_dispatch WHERE order_id='${orderId}' ORDER BY assigned_at`);
  const before = history();
  assert.match(before.split('\n')[0], /\tadmin\t\d{4}-.*\tadmin\t\d{4}-/);
  assert.equal(before.split('\n').length, 2);
  sql(readFileSync(new URL('../Library-Server/src/main/resources/sql/migrations/004-m3-dispatch.sql', import.meta.url),'utf8'));
  assert.equal(history(), before);
  await withdraw((await summary()).dispatchId);
  assert.deepEqual(await jobs(c), []);
}
