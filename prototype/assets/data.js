/* UI prototype only. In-memory fixtures; no API, database or production authentication. */
window.FD = (() => {
  const at = (day, hour, minute = 0) => new Date(`${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+08:00`).getTime();
  const day = value => new Date(value + 8 * 3600000).toISOString().slice(0, 10);
  const dateAdd = (date, n) => day(at(date, 0) + n * 86400000);
  const time = value => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hour12: false }).format(value).replace('24:', '00:');
  const dateLabel = value => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', weekday: 'long' }).format(value);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const floorNumber = floor => {const match=String(floor||'').trim().match(/^(\d+)F$/i);return match?String(Number(match[1])):'';};
  const seatId = (row,col,floor='') => `${String.fromCharCode(64+row)}${floorNumber(floor)}${String(col).padStart(2,'0')}`;
  const seatName = (n,floor='') => seatId(Math.floor(n/8)+1,n%8+1,floor);
  let seatSequence=0;
  const newSeatId = () => globalThis.crypto?.randomUUID?.() || `seat-${Date.now().toString(36)}-${++seatSequence}-${Math.random().toString(36).slice(2,10)}`;
  const seatCode = seat => String(seat?.code??seat?.id??'');
  const seatLabel = (room,reference) => seatCode(room?.seats.find(seat=>seat.id===reference)) || String(reference??'—');
  const bookingSeatCode = (state,booking) => seatLabel(state.rooms.find(room=>room.id===booking.room),booking.seat);
  const makeSeats = (count = 48,floor='') => Array.from({ length: count }, (_, i) => ({ id: newSeatId(), code: seatName(i,floor), row: Math.floor(i / 8) + 1, col: i % 8 + 1, power: i % 4 < 2, active: i !== 38, archived: false }));
  // Older archives used the displayed code as identity. Keep their first matching
  // row as the historical target, even when a later row has reused that code.
  function migrateSeatIds(state) {
    let changed=false;
    const used=new Set(state.rooms.flatMap(room=>room.seats.filter(seat=>seat.code!==undefined).map(seat=>seat.id)));
    state.rooms.forEach(room=>{
      const legacy=new Map();
      room.seats.forEach((seat,index)=>{
        if(seat.code!==undefined)return;
        const oldId=seat.id;
        let id=`seat-legacy-${encodeURIComponent(room.id)}-${index+1}`,suffix=1;
        while(used.has(id))id=`seat-legacy-${encodeURIComponent(room.id)}-${index+1}-${suffix++}`;
        seat.id=id;seat.code=String(oldId??seatName(index,room.floor));used.add(id);changed=true;
        if(!legacy.has(oldId))legacy.set(oldId,id);
      });
      (state.bookings||[]).forEach(booking=>{
        if(booking.room===room.id&&legacy.has(booking.seat))booking.seat=legacy.get(booking.seat);
      });
    });
    return changed;
  }
  function seed() {
    const now=Date.now();
    const students = [
      { id:'2024001001', name:'林知夏', dept:'计算机科学技术学院', email:'linzhixia@example.edu', password:'fudan123', active:true, banUntil:0 },
      { id:'2024001002', name:'陈一舟', dept:'数学科学学院', email:'chenyizhou@example.edu', password:'fudan123', active:true, banUntil:0 },
      { id:'2024001003', name:'周予安', dept:'计算机科学技术学院', email:'zhouyuan@example.edu', password:'fudan123', active:true, banUntil:0 },
      { id:'2024001004', name:'许书宁', dept:'新闻学院', email:'xushuning@example.edu', password:'fudan123', active:false, banUntil:0 },
    ];
    const rooms = [
      { id:'r1', name:'理科图书馆 · 静思阅览室', type:'public', campus:'邯郸校区', building:'理科图书馆', floor:'3F', dept:'', location:'东侧临窗区', open:8, close:22, active:true, archived:false, seats:makeSeats(48,'3F'), style:'blue', subtitle:'临窗采光 · 安静自习' },
      { id:'r2', name:'文科图书馆 · 博雅自习室', type:'public', campus:'邯郸校区', building:'文科图书馆', floor:'2F', dept:'', location:'南侧阅览区', open:8, close:22, active:true, archived:false, seats:makeSeats(40,'2F'), style:'sand', subtitle:'书架环绕 · 沉浸阅读' },
      { id:'r3', name:'江湾图书馆 · 知行自习室', type:'public', campus:'江湾校区', building:'江湾图书馆', floor:'4F', dept:'', location:'中庭北侧', open:9, close:21, active:true, archived:false, seats:makeSeats(32,'4F'), style:'green', subtitle:'开阔空间 · 专注学习' },
      { id:'r4', name:'计算机学院 · 求索实验室', type:'department', campus:'邯郸校区', building:'计算机学院教学楼（模拟）', floor:'2F', dept:'计算机科学技术学院', location:'学院教学楼 201 室（模拟位置）', open:8, close:22, active:true, archived:false, seats:makeSeats(24), style:'rust', subtitle:'院系专属 · 实验室自习座位' },
      { id:'r5', name:'数学学院 · 致远自习室', type:'department', campus:'江湾校区', building:'数学学院教学楼（模拟）', floor:'3F', dept:'数学科学学院', location:'学院教学楼 302 室（模拟位置）', open:8, close:22, active:true, archived:false, seats:makeSeats(24), style:'green', subtitle:'院系专属 · 安静研习' },
    ];
    // Each public building has independent floor resources and seat layouts.
    const floorCapacities={'1F':24,'2F':40,'3F':48};
    for(const source of rooms.filter(r=>r.type==='public')){
      for(const floor of ['1F','2F','3F']){
        if(source.floor===floor)continue;
        rooms.push({...source,id:`${source.id}-${floor.toLowerCase()}`,name:`${source.name} · ${floor}`,floor,location:`${floor} 自习区（模拟位置）`,seats:makeSeats(floorCapacities[floor],floor)});
      }
    }
    rooms.forEach(r=>{r.single=4;r.continuous=4;});
    const publicRooms=rooms;
    return { now, students, rooms, bookings:[], violations:[], mail:[], locations:publicRooms.map(({campus,building,floor})=>({campus,building,floor})), departments:['计算机科学技术学院','数学科学学院','新闻学院'], changes:[], session:'' };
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
  const validViolations = (state,sid) => state.violations.filter(v=>v.student===sid && !v.revoked && v.time>state.now-30*86400000 && v.time<=state.now);
  const powerMatches=(seat,filter)=>filter==='no'?!seat.power:(filter===true||filter==='yes')?seat.power:true;
  const availability = (state,r,seat,date,start,end) => {
    if (!Number.isFinite(end) || end <= start || start < r.open || end > r.close) return 'disabled';
    if (!r.active || r.archived || !seat.active || seat.archived) return 'disabled';
    if (state.bookings.some(b=>b.room===r.id && b.seat===seat.id && b.date===date && active(b) && b.start<end && b.end>start)) return 'occupied';
    return 'free';
  };
  function reservationPolicyError(state,r,date,start,end,sid=state.session){
    if(end-start>r.single)return `该空间单笔预约最多 ${r.single} 小时，请缩短时段`;
    const mine=state.bookings.filter(b=>b.student===sid&&b.date===date&&active(b));
    if(mine.some(b=>b.start<end&&b.end>start))return '同一时间段只能预约一个位置，你已有时间重叠的预约';
    const chain=[...mine.map(b=>({start:b.start,end:b.end})),{start,end}].sort((a,b)=>a.start-b.start);
    let begin=chain[0].start,finish=chain[0].end;
    for(let i=1;i<=chain.length;i++){
      if(i<chain.length&&chain[i].start===finish){finish=chain[i].end;continue;}
      if(begin<=start&&finish>=end&&finish-begin>r.continuous)return `按目标空间规则，跨空间连续预约最多 ${r.continuous} 小时，请调整时段或间隔至少 1 小时`;
      if(i<chain.length){begin=chain[i].start;finish=chain[i].end;}
    }
    return '';
  }
  // Each candidate must satisfy its target room's rules and the full interval availability.
  function bookableEndTimes(state,filters,rooms,seatId='') {
    const {date,start,power}=filters;
    const today=day(state.now),lastDay=dateAdd(today,state.now>=at(today,8)?2:1);
    if(date<today||date>lastDay)return [];
    if (!Number.isInteger(start) || at(date,start)<=state.now) return [];
    const mine=state.bookings.filter(b=>b.student===state.session&&b.date===date&&active(b));
    const last=Math.min(24,start+Math.max(0,...rooms.map(r=>r.single)));
    const options=[];
    for(let end=start+1;end<=last;end++) {
      if(mine.some(b=>b.start<end&&b.end>start))break;
      const hasSeat=rooms.some(r=>eligible(r,state.students.find(s=>s.id===state.session))&&!reservationPolicyError(state,r,date,start,end)&&r.seats.some(s=>(!seatId||s.id===seatId)&&powerMatches(s,power)&&availability(state,r,s,date,start,end)==='free'));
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
  return { seed,migrateRoomLocations,at,day,time,dateAdd,dateLabel,escape,floorNumber,seatId,seatName,newSeatId,seatCode,seatLabel,bookingSeatCode,migrateSeatIds,makeSeats,active,status,roomLocation,roomIsOpen,powerMatches,code,startAt,endAt,eligible,reservationPolicyError,validViolations,availability,bookableEndTimes,bookableStartTimes };
})();
