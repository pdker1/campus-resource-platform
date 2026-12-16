import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

// Reuse the two work orders, users and room from --repair. Only age this run's orders.
export function escalationChecks({api, admin, a, b, sql, path, prefix, orderId}) {
  const scan = Number(process.env.M3_SCAN_MS ?? 1000);
  const limits = {
    PENDING: Number(process.env.M3_PENDING_SECONDS ?? 120),
    ASSIGNED: Number(process.env.M3_ASSIGNED_SECONDS ?? 150),
    REPAIRING: Number(process.env.M3_REPAIRING_SECONDS ?? 210)
  };
  const margin = Math.ceil(2 * scan / 1000) + 6;
  assert.ok(Number.isSafeInteger(scan) && scan > 0);
  assert.ok(Object.values(limits).every(n => Number.isSafeInteger(n) && n > margin));
  const owned = `order_id='${orderId}' AND reporter_id='${a.account.userId}' AND school_id='campus'`;
  const board = async () => (await api('admin/work-orders',admin)).data.orders;
  const find = rows => rows.find(row => row.orderId === orderId);
  const reminders = () => sql(`SELECT phase_no, stage, triggered_at FROM m3_escalation
    WHERE order_id='${orderId}' ORDER BY phase_no`);
  const rate = (actor, stars, code) => api(path+'/'+orderId+'/rating',actor.token,{stars},code);
  const scans = () => wait(2 * scan + 200);
  const expected = [];

  async function inOtherSchool(actor,run) {
    const move = school => sql(`UPDATE user_school SET school_id='${school}' WHERE user_id='${actor.account.userId}'`);
    move(prefix);
    try { return await run(); }
    finally { move('campus'); }
  }

  async function foreignReport() {
    const result = await inOtherSchool(b,() => api(path,b.token,{roomId:prefix,description:'外校测试'}));
    const id = result.data.orderId;
    sql(`UPDATE m3_work_order SET created_at=NOW(6) - INTERVAL ${limits.PENDING+2} SECOND
      WHERE order_id='${id}' AND reporter_id='${b.account.userId}' AND school_id='${prefix}'`);
    return id;
  }

  function age(phase, seconds) {
    const time = `NOW(6) - INTERVAL ${seconds} SECOND`;
    // A legacy assignment may have no phase timestamp. Its creation date is much older.
    if (phase === 1) {
      sql(`UPDATE m3_dispatch d JOIN m3_work_order o ON d.active_order=o.order_id
        SET d.assigned_at=${time},o.phase_at=NULL,o.created_at=NOW(6) - INTERVAL ${seconds+60} SECOND
        WHERE o.order_id='${orderId}' AND o.reporter_id='${a.account.userId}' AND o.phase_no=1`);
    } else {
      const field = phase === 0 ? 'created_at' : 'phase_at';
      sql(`UPDATE m3_work_order SET ${field}=${time} WHERE ${owned} AND phase_no=${phase}`);
    }
  }

  async function stage(phase,status) {
    const row = find(await board());
    assert.equal(row.status,status);
    assert.equal(row.phase,phase);
    assert.equal(row.escalatedAt ?? null,null);
    if (phase === 4) {
      // VERIFYING was aged beyond the repair deadline. Rejection must reset the clock.
      assert.equal(sql(`SELECT phase_at > NOW(6) - INTERVAL ${limits.REPAIRING} SECOND
        FROM m3_work_order WHERE ${owned}`),'1');
    }
    if (phase === 3) await rate(a,4,409);
    const foreign = phase === 0 ? await foreignReport() : null;
    const limit = limits[status];
    const before = reminders();
    age(phase,limit ? limit - margin : Math.max(...Object.values(limits)) + 5);
    await scans();
    assert.equal(reminders(),before,status+' escalated early or while exempt');
    assert.equal(find(await board()).escalatedAt ?? null,null);
    if (!limit) return;

    age(phase,limit+2);
    const deadline = Date.now() + 4 * scan + 3000;
    while (reminders() === before && Date.now() < deadline) await wait(Math.min(scan,500));
    const history = reminders();
    expected.push(phase+'\t'+status);
    assert.deepEqual(history.split(/\r?\n/).map(line => line.split('\t',2).join('\t')),expected);
    const orders = await board();
    if (foreign) {
      assert.equal(sql(`SELECT COUNT(*) FROM m3_escalation WHERE order_id='${foreign}'`),'1');
      assert.ok(!orders.some(o => o.orderId === foreign));
    }
    const alerted = find(orders);
    assert.ok(alerted.escalatedAt);
    assert.equal(alerted.status,status);
    assert.ok(orders.slice(0,orders.indexOf(alerted)).every(o => o.escalatedAt));
    await scans();
    assert.equal(reminders(),history,'repeated scans changed alert history');
    console.log('M3-004',status,'phase',phase,'limit',limit,'seconds, one reminder');
  }

  async function ratings(seats) {
    const before = await seats();
    await stage(6,'ACCEPTED');
    const mine = async () => find((await api(path,a.token)).data);
    assert.equal((await mine()).stars ?? null,null);
    await rate(b,4,403);
    for (const invalid of [0,6,2.5,'3',null,undefined]) await rate(a,invalid,400);
    // The reporter also needs a current membership in the work order's school.
    await inOtherSchool(a, async () => {
      assert.equal(await mine(),undefined);
      await rate(a,4,403);
    });

    const stars = [1,5];
    const attempts = await Promise.all(stars.map(n => rate(a,n,[200,409])));
    assert.deepEqual(attempts.map(r => r.code).sort(),[200,409]);
    const winner = stars[attempts.findIndex(r => r.code === 200)];
    const rating = () => sql(`SELECT stars,rated_at FROM m3_rating WHERE order_id='${orderId}'`);
    const original = rating();
    assert.equal(original.split('\t')[0],String(winner));
    assert.match(original,/^[1-5]\t\d{4}-[^\r\n]+$/);
    await rate(a,3,409);
    const history = reminders();
    const migration = readFileSync(new URL('../Library-Server/src/main/resources/sql/migrations/007-m3-escalation-rating.sql',import.meta.url),'utf8');
    sql(migration);
    sql(migration);
    assert.equal(reminders(),history);
    assert.equal(rating(),original);
    const report = await mine();
    assert.equal(report.status,'ACCEPTED');
    assert.equal(report.stars,winner);
    assert.equal(find(await board()).stars,winner);
    assert.deepEqual(await seats(),before);
  }

  return {stage,ratings};
}
