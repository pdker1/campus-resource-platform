const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');

function fixture(){
  const context=vm.createContext({console});context.window=context;
  for(const file of ['assets/data.js','assets/views.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),context);
  return context;
}
test('院系空间按校区筛选，同时保留本院系准入',()=>{
  const c=fixture(),state=c.FD.seed();state.session=state.students.find(s=>s.dept==='计算机科学技术学院').id;
  const choices=campus=>c.FDView.roomOptions(state,{filters:{campus}}).map(r=>r.id);
  assert.ok(choices('邯郸校区').includes('r4'));assert.ok(!choices('江湾校区').includes('r4'));
  assert.ok(!choices('江湾校区').includes('r5'));
  state.session=state.students.find(s=>s.dept==='数学科学学院').id;
  assert.ok(choices('江湾校区').includes('r5'));assert.ok(!choices('邯郸校区').includes('r5'));
});
test('旧原型样例补位置时保留空间与座位身份',()=>{
  const c=fixture(),state=c.FD.seed(),lab=state.rooms.find(r=>r.id==='r4'),seatId=lab.seats[0].id;
  lab.campus='';lab.building='';lab.floor='';c.FD.migrateRoomLocations(state);
  assert.equal(lab.campus,'邯郸校区');assert.equal(lab.floor,'2F');assert.equal(lab.seats[0].id,seatId);
  assert.ok(state.locations.some(l=>l.campus===lab.campus&&l.building===lab.building&&l.floor===lab.floor));
});
