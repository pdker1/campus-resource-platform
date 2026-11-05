/* UI prototype only. In-memory fixtures; no API, database or production authentication. */
window.FD = (() => {
  const base = '2026-11-01';
  const at = (day, hour, minute = 0) => new Date(`${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+08:00`).getTime();
  const day = value => new Date(value + 8 * 3600000).toISOString().slice(0, 10);
  const dateAdd = (date, n) => day(at(date, 0) + n * 86400000);
  const time = value => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false }).format(value).replace('24:', '00:');
  const dateLabel = value => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', weekday: 'long' }).format(value);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const floorNumber = floor => {const match=String(floor||'').trim().match(/^(\d+)F$/i);return match?String(Number(match[1])):'';};
  const seatId = (row,col,floor='') => `${String.fromCharCode(64+row)}${floorNumber(floor)}${String(col).padStart(2,'0')}`;
  const seatName = (n,floor='') => seatId(Math.floor(n/8)+1,n%8+1,floor);
  const makeSeats = (count = 48,floor='') => Array.from({ length: count }, (_, i) => ({ id: seatName(i,floor), row: Math.floor(i / 8) + 1, col: i % 8 + 1, power: i % 4 < 2, active: i !== 38, archived: false }));
  function seed() {
    const students = [
      { id:'2024001001', name:'林知夏', dept:'计算机科学技术学院', email:'linzhixia@example.edu', password:'fudan123', active:true, banUntil:0 },
      { id:'2024001002', name:'陈一舟', dept:'数学科学学院', email:'chenyizhou@example.edu', password:'fudan123', active:true, banUntil:0 },
      { id:'2024001003', name:'周予安', dept:'计算机科学技术学院', email:'zhouyuan@example.edu', password:'fudan123', active:true, banUntil:at('2026-11-06',10,15) },
      { id:'2024001004', name:'许书宁', dept:'新闻学院', email:'xushuning@example.edu', password:'fudan123', active:false, banUntil:0 },
    ];
    const rooms = [
      { id:'r1', name:'理科图书馆 · 静思阅览室', type:'public', campus:'邯郸校区', building:'理科图书馆', floor:'3F', dept:'', location:'东侧临窗区', open:8, close:22, active:true, archived:false, seats:makeSeats(48,'3F'), style:'blue', subtitle:'临窗采光 · 安静自习' },
      { id:'r2', name:'文科图书馆 · 博雅自习室', type:'public', campus:'邯郸校区', building:'文科图书馆', floor:'2F', dept:'', location:'南侧阅览区', open:8, close:22, active:true, archived:false, seats:makeSeats(40,'2F'), style:'sand', subtitle:'书架环绕 · 沉浸阅读' },
      { id:'r3', name:'江湾图书馆 · 知行自习室', type:'public', campus:'江湾校区', building:'江湾图书馆', floor:'4F', dept:'', location:'中庭北侧', open:9, close:21, active:true, archived:false, seats:makeSeats(32,'4F'), style:'green', subtitle:'开阔空间 · 专注学习' },
      { id:'r4', name:'计算机学院 · 求索自习室', type:'department', campus:'邯郸校区', building:'计算机学院教学楼（模拟）', floor:'2F', dept:'计算机科学技术学院', location:'学院教学楼 201 室（模拟位置）', open:8, close:22, active:true, archived:false, seats:makeSeats(24), style:'rust', subtitle:'院系专属 · 自主研学' },
      { id:'r5', name:'数学学院 · 致远自习室', type:'department', campus:'江湾校区', building:'数学学院教学楼（模拟）', floor:'3F', dept:'数学科学学院', location:'学院教学楼 302 室（模拟位置）', open:8, close:22, active:true, archived:false, seats:makeSeats(24), style:'green', subtitle:'院系专属 · 安静研习' },
    ];
    // Each public building has independent floor resources, seat layouts and bookings.
    const floorCapacities={'1F':24,'2F':40,'3F':48};
    for(const source of rooms.filter(r=>r.type==='public')){
      for(const floor of ['1F','2F','3F']){
        if(source.floor===floor)continue;
        rooms.push({...source,id:`${source.id}-${floor.toLowerCase()}`,name:`${source.name} · ${floor}`,floor,location:`${floor} 自习区（模拟位置）`,seats:makeSeats(floorCapacities[floor],floor)});
      }
    }
    const bookings = [
      { id:'FD20261101001', student:'2024001001', room:'r1', seat:'A301', date:base, start:10, end:12, status:'reserved', quota:2, created:at(base,8), limit:4 },
      { id:'FD20261101002', student:'2024001002', room:'r2', seat:'A203', date:base, start:10, end:12, status:'reserved', quota:2, created:at(base,8), limit:4 },
      { id:'FD20261030001', student:'2024001001', room:'r1', seat:'B304', date:'2026-10-30', start:14, end:16, status:'completed', quota:2, signed:at('2026-10-30',13,50), created:at('2026-10-29',9), limit:4 },
      { id:'FD20261029001', student:'2024001001', room:'r4', seat:'A03', date:'2026-10-29', start:10, end:12, status:'cancelled', reason:'未签到超时', quota:2, released:at('2026-10-29',10,15), created:at('2026-10-28',9), limit:4 },
      { id:'FD20261027001', student:'2024001001', room:'r1', seat:'B302', date:'2026-10-27', start:14, end:16, status:'cancelled', reason:'未签到超时', quota:2, released:at('2026-10-27',14,15), created:at('2026-10-26',9), limit:4 },
    ];
    const publicRooms=rooms;
    for(const [r,resource] of publicRooms.entries()){
      const occupied=r<3?13-r*2:({'1F':6,'2F':8,'3F':10}[resource.floor]||5);
      const offset=r<3?5:({'1F':0,'2F':7,'3F':12}[resource.floor]||0);
      for(let i=0;i<occupied;i++){
        const sid=`202499${String(r*20+i+1).padStart(4,'0')}`;
        students.push({id:sid,name:`模拟同学${r*20+i+1}`,dept:'数学科学学院',email:`student${r*20+i+1}@example.edu`,password:'fudan123',active:true,banUntil:0});
        bookings.push({id:`MOCK-${r}-${i}`,student:sid,room:resource.id,seat:resource.seats[i+offset].id,date:base,start:14,end:16,status:'reserved',quota:2,created:at(base,8),limit:4});
      }
    }
    const violations = [
      { id:'v1', student:'2024001001', booking:'FD20261029001', time:at('2026-10-29',10,15), revoked:false },
      { id:'v2', student:'2024001001', booking:'FD20261027001', time:at('2026-10-27',14,15), revoked:false },
      ...[28,29,30].map((n,i) => ({ id:`vz${i}`, student:'2024001003', booking:'', time:at(`2026-10-${n}`,10,15), revoked:false }))
    ];
    return { now:at(base,9,40), students, rooms, bookings, violations, mail:[], settings:{single:4,continuous:4}, locations:publicRooms.map(({campus,building,floor})=>({campus,building,floor})), departments:['计算机科学技术学院','数学科学学院','新闻学院'], changes:[], session:'2024001001' };
  }
  function migrateRoomLocations(state){
    state.locations??=[];
    for(const [id,campus,building,floor] of [['r4','邯郸校区','计算机学院教学楼（模拟）','2F'],['r5','江湾校区','数学学院教学楼（模拟）','3F']]){
      const target=state.rooms.find(r=>r.id===id);
      if(target&&!target.campus)Object.assign(target,{campus,building,floor});
      if(!state.locations.some(l=>l.campus===campus&&l.building===building&&l.floor===floor))state.locations.push({campus,building,floor});
    }
  }
  const active = b => ['reserved','signed'].includes(b.status);
  const status = b => ({reserved:['待签到','amber'],signed:['已签到','green'],completed:['已完成','muted'],cancelled:['已取消','red']}[b.status] || ['未知','muted']);
  const roomLocation = r => [r.campus,r.building,r.floor,r.type==='department'?r.dept:'',r.type==='department'?r.location:''].filter(Boolean).join(' · ');
  const roomIsOpen = (r,now) => Boolean(r&&r.active&&!r.archived&&now>=at(day(now),r.open)&&now<at(day(now),r.close));
  const code = (r,now) => {
    if(!roomIsOpen(r,now))return '';
    const roomHash=Array.from(r.id).reduce((hash,ch)=>(hash*31+ch.charCodeAt(0))%900000,0);
    return String((Math.floor(now/3600000)*7919+roomHash)%900000+100000);
  };
  const startAt = b => at(b.date,b.start);
  const endAt = b => at(b.date,b.end);
  const eligible = (r,s) => r.type === 'public' || r.dept === s?.dept;
  const dailyQuota = (state,sid,date) => state.bookings.filter(b=>b.student===sid && b.date===date && !b.fixture).reduce((sum,b)=>sum+b.quota,0);
  const validViolations = (state,sid) => state.violations.filter(v=>v.student===sid && !v.revoked && v.time>state.now-30*86400000 && v.time<=state.now);
  const powerMatches=(seat,filter)=>filter==='no'?!seat.power:(filter===true||filter==='yes')?seat.power:true;
  const availability = (state,r,seat,date,start,end) => {
    if (!Number.isFinite(end) || end <= start || start < r.open || end > r.close) return 'disabled';
    if (!r.active || r.archived || !seat.active || seat.archived) return 'disabled';
    if (state.bookings.some(b=>b.room===r.id && b.seat===seat.id && b.date===date && active(b) && b.start<end && b.end>start)) return 'occupied';
    return 'free';
  };
  // A candidate end must keep the entire interval bookable; never jump over a blocked hour.
  function bookableEndTimes(state,filters,rooms,seatId='') {
    const {date,start,power}=filters;
    const today=day(state.now),lastDay=dateAdd(today,state.now>=at(today,8)?2:1);
    if(date<today||date>lastDay)return [];
    if (!Number.isInteger(start) || at(date,start)<=state.now) return [];
    const mine=state.bookings.filter(b=>b.student===state.session&&b.date===date&&active(b));
    const remaining=Math.max(0,8-dailyQuota(state,state.session,date));
    const last=Math.min(24,start+state.settings.single,start+remaining);
    const options=[];
    for(let end=start+1;end<=last;end++) {
      if(mine.some(b=>b.start<end&&b.end>start))break;
      const intervals=[...mine.map(b=>({start:b.start,end:b.end})),{start,end}].sort((a,b)=>a.start-b.start);
      let chainStart=intervals[0].start,chainEnd=intervals[0].end,tooLong=false;
      for(let i=1;i<=intervals.length;i++) {
        if(i<intervals.length&&intervals[i].start===chainEnd){chainEnd=intervals[i].end;continue;}
        if(chainStart<=start&&chainEnd>=end&&chainEnd-chainStart>state.settings.continuous){tooLong=true;break;}
        if(i<intervals.length){chainStart=intervals[i].start;chainEnd=intervals[i].end;}
      }
      if(tooLong)break;
      const hasSeat=rooms.some(r=>r.seats.some(s=>(!seatId||s.id===seatId)&&powerMatches(s,power)&&availability(state,r,s,date,start,end)==='free'));
      if(!hasSeat)break;
      options.push(end);
    }
    return options;
  }
  function bookableStartTimes(state,filters,rooms,seatId='') {
    return Array.from({length:24},(_,start)=>start).filter(start=>
      bookableEndTimes(state,{...filters,start},rooms,seatId).length>0
    );
  }
  return { seed,migrateRoomLocations,at,day,time,dateAdd,dateLabel,escape,floorNumber,seatId,seatName,makeSeats,active,status,roomLocation,roomIsOpen,powerMatches,code,startAt,endAt,eligible,dailyQuota,validViolations,availability,bookableEndTimes,bookableStartTimes };
})();
