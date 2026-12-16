import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export async function verifyRepair({api, admin, a, b, sql, path, report, free, booking, orderId, audit}) {
  const username = b.account.username;
  const read = async id => (await api(path, a.token)).data.find(o=>o.orderId===id);
  const change = (id, actor, action, phase, note='', code=200) =>
    api(path+'/'+id+'/'+action,actor.token,{phase,note},code);
  const seats = async (roomId='central-1') =>
    (await api('student/seats?today=false&idx=0&roomId='+roomId,b.token)).data.librarySeats;
  const second = (await api(path, a.token, {...report, description:'空调滴水'})).data.orderId;
  await audit?.stage(0,'PENDING');
  await api('admin/work-orders/technicians',admin,{username,enabled:true});
  for (const id of [orderId,second]) await api('admin/work-orders/'+id+'/assign',admin,{username});
  await audit?.stage(1,'ASSIGNED');
  await change(orderId,a,'start',1,'',403);
  await change(orderId,b,'start',1);
  await audit?.stage(2,'REPAIRING');
  await change(orderId,b,'start',1,'',409);
  assert.deepEqual(await seats(),[]);
  assert.ok((await seats('central-2')).length);
  const existing = await api('student/reservations',a.token);
  assert.ok(existing.maintenanceRooms.includes('central-1'));
  assert.equal(existing.data[0].receiveId,booking.receiveId);
  const item = {libraryId:'central',roomId:'central-1',seatId:free[1].seatId,today:false,timeIdx:0};
  await api('student/reservations',b.token,[item],400);
  await api('student/fast',b.token,{seatId:item.seatId,open:true},400,'PUT');
  await change(orderId,b,'finish',2,'   ',400);
  await change(orderId,b,'finish',2,'更换灯管');
  await audit?.stage(3,'VERIFYING');
  assert.equal((await read(orderId)).note,'更换灯管');
  assert.deepEqual(await seats(),[]);
  await change(orderId,b,'accept',3,'',403);
  await change(orderId,a,'reject',3,'仍有闪烁');
  await audit?.stage(4,'REPAIRING');
  assert.deepEqual(await seats(),[]);
  await change(orderId,b,'finish',4,'修复接触不良');
  await change(orderId,a,'accept',3,'',409);
  await change(second,b,'start',1);
  await change(orderId,a,'accept',5);
  assert.deepEqual(await seats(),[]);
  await change(second,b,'finish',2,'排水管已疏通');
  await change(second,a,'accept',3);
  await change(second,a,'accept',3,'',409);
  await audit?.ratings(seats);
  assert.ok((await seats()).some(s=>s.repair));
  assert.deepEqual((await api('student/reservations',a.token)).maintenanceRooms,[]);
  await api('student/reservations',b.token,[item]);
  const reserved = (await api('student/reservations',b.token)).data[0];
  await api('student/reservations/'+reserved.receiveId,b.token,undefined,200,'DELETE');
  for (const name of ['005-m3-repair.sql','006-m1-room-restriction.sql'])
    sql(readFileSync(new URL('../Library-Server/src/main/resources/sql/migrations/'+name,import.meta.url),'utf8'));
  assert.equal(sql(`SELECT COUNT(*) FROM m1_room_restriction WHERE source_module='M3'
    AND source_id IN ('${orderId}','${second}') AND released_at IS NOT NULL`),'2');
  assert.equal((await read(orderId)).status,'ACCEPTED');
  assert.deepEqual((await api(path+'/assigned',b.token)).data,[]);
  await api('admin/work-orders/technicians',admin,{username,enabled:false});
}
