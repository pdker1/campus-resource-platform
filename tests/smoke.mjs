import assert from 'node:assert/strict';

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:8070/api';
const initialPassword = process.env.LIBRARY_ADMIN_PASSWORD;
if (!initialPassword) throw new Error('Set LIBRARY_ADMIN_PASSWORD to the current administrator password.');
let checks = 0;
let testLibraryId, testNoticeId;
async function api(path, { method = 'GET', token, body, code = 200 } = {}) {
  const response = await fetch(base + '/' + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json();
  assert.equal(result.code, code, path + ': ' + JSON.stringify(result));
  checks++;
  return result;
}
const login = (username, password) => api('auth/login', { method: 'POST', body: { username, password } });
const prefix = 'qa_' + Date.now();
const password = 'Test@2026!';
const users = [];
const admin = (await login('admin', initialPassword)).token;
try {
  const school = (await api('auth/schools')).data[0];
  assert.ok(school.schoolId);
  await api('student/school', { code: 401 });
  await api('auth/login', { method: 'POST', body: { username: 'admin', password: 'invalid' }, code: 400 });
  await api('auth/register', { method: 'POST', body: { username: prefix + 'weak', password: '1', name: '验证用户', schoolId: school.schoolId }, code: 400 });
  for (let index = 0; index < 2; index++) {
    const username = prefix + index;
    await api('auth/register', { method: 'POST', body: { username, password, name: '验证学生' + index, schoolId: school.schoolId } });
    const session = await login(username, password);
    assert.equal(session.account.role, 'student');
    users.push({ ...session.account, token: session.token });
  }
  await api('auth/register', { method: 'POST', body: { username: users[0].username, password, name: '重复用户', schoolId: school.schoolId }, code: 400 });
  const a = users[0], b = users[1];
  const temporaryLibrary = (await api('library', {method:'POST',token:admin,body:{schoolId:school.schoolId,name:'验证图书馆',descs:'仅用于自动化验证',weekend:true,beginTime:'08:00:00',endTime:'22:00:00',tt:'02:00:00'}})).data;
  testLibraryId = temporaryLibrary.libraryId;
  const temporaryRoom = (await api('room', {method:'POST',token:admin,body:{libraryId:testLibraryId,name:'验证阅览室',descs:'仅用于自动化验证'}})).data;
  const temporarySeat = {seatId:prefix+'seat',roomId:temporaryRoom.roomId,name:'验证座位',repair:false,x:1,y:1,direction:0,width:1,height:1};
  await api('room/layout',{method:'POST',token:admin,body:{seats:[temporarySeat],tables:[]}});
  let temporarySeats = (await api(`student/seats?roomId=${temporaryRoom.roomId}&today=false&idx=0`,{token:a.token})).data.librarySeats;
  assert.equal(temporarySeats.length,1);
  temporarySeat.repair=true;
  await api('room/layout',{method:'POST',token:admin,body:{seats:[temporarySeat],tables:[]}});
  assert.equal((await api(`student/seats?roomId=${temporaryRoom.roomId}&today=false&idx=0`,{token:a.token})).data.librarySeats[0].repair,true);
  await api('seat?seatId='+temporarySeat.seatId,{method:'DELETE',token:admin});
  assert.equal((await api('room/id/'+temporaryRoom.roomId,{token:admin})).data.librarySeats.length,0);
  await api('library?libraryId='+testLibraryId,{method:'DELETE',token:admin}); testLibraryId=null;
  testNoticeId=(await api('notification',{method:'POST',token:admin,body:{schoolId:school.schoolId,userId:'admin',title:prefix,context:'网页通知验证'}})).data.notificationId;
  assert.ok((await api('student/notifications',{token:a.token})).data.content.some(notice=>notice.notificationId===testNoticeId));
  await api('notification?notificationId='+testNoticeId,{method:'DELETE',token:admin});testNoticeId=null;
  await api('admin/users', { token: a.token, code: 403 });
  await api('school', { token: a.token, code: 403 });
  await api('auth/me', { token: a.token });
  await api('student/profile', { method: 'PUT', token: a.token, body: { name: '验证资料更新' } });
  assert.equal((await api('student/profile', { token: a.token })).data.nickName, '验证资料更新');
  const libraries = (await api('student/school', { token: a.token })).data.libraries;
  let library, room;
  for (const candidate of libraries) {
    const rooms = (await api('student/rooms?libraryId=' + candidate.libraryId, { token: a.token })).data;
    if (rooms.length) { library = candidate; room = rooms[0]; break; }
  }
  assert.ok(room, 'At least one configured reading room is required for reservation checks.');
  const seats = (await api(`student/seats?roomId=${room.roomId}&today=false&idx=0`, { token: a.token })).data.librarySeats;
  assert.equal(seats.length, 24);
  const free = seats.filter(seat => !seat.repair && !seat.red);
  const broken = seats.find(seat => seat.repair);
  const item = seat => ({ libraryId: library.libraryId, roomId: room.roomId, seatId: seat.seatId, today: false, timeIdx: 0 });
  await api('student/reservations', { method: 'POST', token: a.token, body: [item(broken)], code: 400 });
  await api('student/reservations', { method: 'POST', token: a.token, body: [{ ...item(free[0]), timeIdx: 9 }], code: 400 });
  await api('student/seats?roomId=other-school&today=false&idx=0', { token: a.token, code: 403 });
  const race = await Promise.all(users.map(async user => {
    const response = await fetch(base + '/student/reservations', { method: 'POST', headers: { 'Content-Type': 'application/json', token: user.token }, body: JSON.stringify([item(free[0])]) });
    return { user, result: await response.json() };
  }));
  assert.equal(race.filter(entry => entry.result.code === 200).length, 1, 'Exactly one concurrent booking must succeed');
  assert.equal(race.filter(entry => entry.result.code === 400).length, 1);
  checks += 2;
  const winner = race.find(entry => entry.result.code === 200).user;
  const loser = race.find(entry => entry.result.code !== 200).user;
  const booking = (await api('student/reservations', { token: winner.token })).data[0];
  await api('student/reservations/' + booking.receiveId, { method: 'DELETE', token: loser.token, code: 403 });
  await api('student/reservations', { method: 'POST', token: winner.token, body: [item(free[1])], code: 400 });
  assert.ok((await api('admin/dashboard', { token: admin })).data.recent.some(row => row.seatName === free[0].name));
  await api('student/reservations/' + booking.receiveId, { method: 'DELETE', token: winner.token });
  assert.equal((await api(`student/seats?roomId=${room.roomId}&today=false&idx=0`, { token: a.token })).data.librarySeats.find(seat => seat.seatId === free[0].seatId).red, false);
  await api('student/fast', { method: 'PUT', token: a.token, body: { seatId: free[0].seatId, open: true } });
  await api('student/fast', { method: 'PUT', token: b.token, body: { seatId: free[0].seatId, open: true }, code: 400 });
  assert.equal((await api('student/fast', { token: a.token })).data[0].open, true);
  await api('student/fast', { method: 'PUT', token: a.token, body: { open: false } });
  const hour = new Date().getHours();
  if (hour >= 8 && hour < 22) {
    await api('student/reservations', { method: 'POST', token: a.token, body: [{ ...item(free[1]), today: true, timeIdx: Math.floor((hour - 8) / 2) }] });
    const current = (await api('student/reservations', { token: a.token })).data[0];
    for (const action of ['checkin', 'leave', 'resume', 'checkout']) await api(`student/reservations/${current.receiveId}/attendance`, { method: 'POST', token: a.token, body: { action } });
    assert.equal((await api('student/attendance', { token: a.token })).data[0].status, 'completed');
    await api(`student/reservations/${current.receiveId}/attendance`, { method: 'POST', token: b.token, body: { action: 'checkin' }, code: 403 });
  }
  await api('student/feedback', { method: 'POST', token: a.token, body: { title: prefix, context: '网页端联调验证反馈' } });
  const feedback = (await api('student/feedback', { token: a.token })).data.content[0];
  await api(`feedback?feedbackId=${feedback.feedbackId}&tag=1`, { method: 'PUT', token: admin });
  assert.equal((await api('student/feedback', { token: a.token })).data.content[0].tag, 1);
  await api('admin/credit', { method: 'POST', token: admin, body: { userId: a.userId, amount: -5, reason: '自动化联调验证' } });
  assert.equal((await api('student/profile', { token: a.token })).data.userRecord.credit, 95);
  assert.ok((await api('admin/users', { token: admin })).data.some(user => user.username === a.username));
  await api('auth/password', { method: 'POST', token: a.token, body: { oldPassword: password, newPassword: 'Changed@2026!' } });
  await api('auth/me', { token: a.token, code: 401 });
  const relogin = await login(a.username, 'Changed@2026!');
  await api('auth/logout', { method: 'POST', token: relogin.token });
  await api('auth/me', { token: relogin.token, code: 401 });
  console.log(`PASS: ${checks} API checks, including concurrent booking, role access, attendance, feedback, credit, password and logout.`);
} finally {
  if(testLibraryId) await api('library?libraryId='+testLibraryId,{method:'DELETE',token:admin});
  if(testNoticeId) await api('notification?notificationId='+testNoticeId,{method:'DELETE',token:admin});
  for (const user of users) await api('admin/users/' + user.userId, { method: 'DELETE', token: admin });
  await api('auth/logout', { method: 'POST', token: admin });
}
