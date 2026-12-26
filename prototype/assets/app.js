/* Interaction prototype. Business data is kept in this browser; no backend is used. */
(() => {
  const D=FD,V=FDView,N=FDNavigation,P=FDPasswords,e=D.escape;
  let ready=false,migratingRevision='';
  const storageKey='fudan-study-prototype-state-v1';
  function savedState(){
    const raw=localStorage.getItem(storageKey);if(!raw)return null;
    const saved=JSON.parse(raw),s=saved.state;
    if(![1,2].includes(saved.schema)||!s||!Array.isArray(s.students)||!Array.isArray(s.rooms)||!Array.isArray(s.bookings)||!Array.isArray(s.violations)||!saved.revision||!Number.isInteger(saved.revision.number)||typeof saved.revision.source!=='string')throw Error('Invalid saved prototype data');
    return saved;
  }
  let restored=null,storageProblem=false;
  try{restored=savedState();}catch{storageProblem=true;}
  let S=restored?.state||D.seed();
  D.migrateRoomLocations(S);
  S.admin??={id:'admin',email:'admin@example.edu',password:'fudan123',version:0};S.security??={};S.recovery??={};S.audit??=[];S.session='';
  function migrateRoomRules(state){
    D.migrateRoomLocations(state);
    state.admin??={id:'admin',email:'admin@example.edu',password:'fudan123',version:0};state.security??={};state.recovery??={};state.audit??=[];
    state.rooms.forEach(r=>{r.single??=state.settings?.single??4;r.continuous??=state.settings?.continuous??4;});
    state.bookings.forEach(b=>{delete b.quota;delete b.limit;});
    delete state.settings;
    D.migrateSeatIds(state);
  }
  async function prepareCredentials(state){
    await Promise.all([state.admin,...state.students].map(async who=>{
      if(typeof who.password==='string'){who.passwordHash=await P.hash(who.password);delete who.password;}
      if(!P.isEncoded(who.passwordHash))throw Error('账号密码资料无法读取，请检查已保存资料');
      who.version??=0;
    }));
  }
  const hasLegacyPasswords=state=>[state.admin,...state.students].some(who=>typeof who?.password==='string');
  migrateRoomRules(S);
  const U={route:'explore',variant:new URLSearchParams(location.search).get('variant')||'A',roomId:'r1',selectedSeat:'',filters:{date:D.day(S.now),start:14,end:16,campus:'',building:'',floor:'',roomId:'',power:false},bookingTab:'upcoming',resourceTab:'rooms',period:'today',statsRoom:'',adminSearch:'',studentState:'',orderStatus:'',orderRoom:'',orderSearch:'',screenRoom:new URLSearchParams(location.search).get('room')||'r1'};
  if(!['A','B','C'].includes(U.variant))U.variant='A';
  let lastFocus=null,importRows=[],channel,renderedMinute=null;U.studentVersion=null;U.adminVersion=null;U.studentSession=0;U.adminSession=0;
  const $=selector=>document.querySelector(selector);
  const currentStudent=()=>S.students.find(s=>s.id===S.session);
  const room=id=>S.rooms.find(r=>r.id===id);
  const booking=id=>S.bookings.find(b=>b.id===id);
  const student=id=>S.students.find(s=>s.id===id);
  const uid=prefix=>prefix+Math.random().toString(36).slice(2,10).toUpperCase();
  const event=(text,when=S.now)=>S.changes.push({text,time:when});
  const instanceId=uid('TAB');
  let revision=restored?.revision||{number:0,source:instanceId},hasSharedState=Boolean(restored);
  const newerRevision=(a,b)=>a.number>b.number||a.number===b.number&&a.source>b.source;
  function saveState(expectedRevision=revision){
    if(!ready||hasLegacyPasswords(S))return false;
    try{
      const saved=savedState();if(saved&&newerRevision(saved.revision,expectedRevision))return false;
      const {session,...state}=S;
      localStorage.setItem(storageKey,JSON.stringify({schema:2,state,revision}));
      hasSharedState=true;
      return true;
    }catch{storageProblem=true;return false;}
  }
  function adoptState(saved){
    if(!saved||hasSharedState&&!newerRevision(saved.revision,revision))return false;
    if(hasLegacyPasswords(saved.state)){
      const key=JSON.stringify(saved.revision);if(migratingRevision===key)return false;migratingRevision=key;
      prepareCredentials(saved.state).then(()=>{if(adoptState(saved)){publish();render();}}).catch(()=>{storageProblem=true;}).finally(()=>{if(migratingRevision===key)migratingRevision='';});
      return false;
    }
    const session=S.session;revision=saved.revision;hasSharedState=true;S=saved.state;S.session=session;migrateRoomRules(S);return true;
  }
  function syncSavedState(){try{return adoptState(savedState());}catch{storageProblem=true;return false;}}
  function publish(changed=true){
    const previousRevision=revision,previousShared=hasSharedState;
    if(changed)revision={number:revision.number+1,source:instanceId};
    if(!saveState(previousRevision)){revision=previousRevision;hasSharedState=previousShared;return false;}
    try{channel?.postMessage({type:'state',state:S,revision})}catch{}
    return true;
  }
  // Time notifications ask peers to check their own clock; they never replace business facts.
  function publishTime(){saveState();try{channel?.postMessage({type:'time'})}catch{}}
  const limits={studentId:32,studentName:50,email:254,roomName:100,location:200,seatId:20,reason:500};
  const lengthError=(label,value,max)=>[...String(value??'')].length>max?`${label}最多 ${max} 个字符`:'';
  function studentDataError(row){
    const [id='',name='',dept='',email='']=row;
    if(row.length!==4||[id,name,dept,email].some(value=>!value.trim()))return '学号、姓名、所属院系和邮箱四项均须填写';
    const error=lengthError('学号',id,limits.studentId)||lengthError('姓名',name,limits.studentName)||lengthError('邮箱',email,limits.email);
    if(error)return error;
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return '邮箱格式不正确';
    if(!S.departments.includes(dept))return '院系不在预置院系列表中';
    return '';
  }
  const passwordOK=p=>[...p].length>=8&&[...p].length<=64&&/[A-Za-z]/.test(p)&&/\d/.test(p);
  const passwordHelp='密码须为8—64个字符，至少包含英文字母和数字';
  const adminOK=()=>U.adminVersion!==null&&U.adminVersion===(S.admin.version||0);
  const studentOK=()=>currentStudent()?.active&&U.studentVersion===(currentStudent().version||0);
  function audit(action,object,reason='',origin){S.audit.push({actor:origin?.actor||(adminOK()?'系统管理员':S.session||'邮箱自助'),source:origin?.source||'ADMIN',time:S.now,action,object,result:'成功',reason});}
  function account(role,id){return role==='admin'?(id===S.admin.id?S.admin:null):student(id);}
  const sessionRuntime={resume(role,expectedVersion,nextVersion,expectedSession){
    const key=role==='admin'?'adminVersion':'studentVersion';
    if(U[key]!==expectedVersion||expectedSession!==undefined&&U[role+'Session']!==expectedSession)throw Error('当前登录状态已经变化');
    U[key]=nextVersion;
  }};
  function commitPassword(role,id,passwordHash,mustChange,origin,reason=''){
    const who=account(role,id),previous={...who},auditCount=S.audit.length;
    who.passwordHash=passwordHash;delete who.password;who.mustChange=mustChange;who.version=(who.version||0)+1;
    if(origin)audit(origin.source==='EMAIL_SELF_SERVICE'?'邮箱重置密码':'重置学生密码',id,reason,origin);
    if(!publish()){for(const key of Object.keys(who))delete who[key];Object.assign(who,previous);S.audit.length=auditCount;return null;}
    return who.version;
  }
  function recoveryForm(){
    const role=U.route.startsWith('admin')?'admin':'student';
    modal('邮箱找回密码',`<p>向账号登记邮箱模拟发送验证码；5分钟内有效。</p><form id="recovery-form" data-role="${role}"><label>${role==='admin'?'管理员账号':'学号'}<input name="id" value="${role==='admin'?'admin':''}" required></label><button class="btn ghost" type="button" data-action="send-otp">发送验证码</button><p id="recovery-status" role="status"></p><label>邮箱验证码<input name="code" inputmode="numeric" maxlength="6" required></label><label>新密码<input type="password" name="password" required></label><label>确认新密码<input type="password" name="confirm" required></label><p class="form-help">${passwordHelp}。邮箱不可用时，学生可联系管理员线下核验并重置。</p>${errorSlot}<button class="btn primary full" type="submit">重置密码</button></form>`);
  }
  function sendOTP(){
    syncSavedState();
    const form=$('#recovery-form'),id=form.elements.id.value.trim(),role=form.dataset.role,key=role+':'+id,who=account(role,id),now=Date.now(),old=S.recovery[key];
    if(old&&now-old.sent<60000)return modalError(`请在${Math.ceil((60000-now+old.sent)/1000)}秒后重新发送`);
    if(who){const bytes=new Uint32Array(1);let code;do{crypto.getRandomValues(bytes);code=String(100000+bytes[0]%900000);}while(code===old?.code);const mailCount=S.mail.length;S.recovery[key]={id:uid('OTP'),code,sent:now,expires:now+300000,errors:0,used:false};S.mail.push({id:uid('M'),to:who.email,subject:'找回密码验证码',booking:'—',time:now,body:`你的恢复验证码为 ${code}，5分钟内有效，仅用于重置本账号密码。`});if(!publish()){if(old)S.recovery[key]=old;else delete S.recovery[key];S.mail.length=mailCount;return modalError('验证码未能保存，请稍后重试');}}
    $('#recovery-status').textContent='如账号存在，验证码已模拟发送至登记邮箱。';
  }
  function recalcBan(s){
    const times=s.triggers||[];s.banUntil=Math.max(0,...times.filter(t=>S.violations.filter(v=>v.student===s.id&&!v.revoked&&v.time>t-30*86400000&&v.time<=t).length>=3).map(t=>t+7*86400000));
  }
  function readonlyInfo(title,rows){modal(title,`<p class="form-help">登记资料只读，可通过对应业务操作调整状态。</p><dl class="confirmation-dl">${rows.map(([k,v])=>`<div><dt>${e(k)}</dt><dd>${e(v)}</dd></div>`).join('')}</dl>`,V.btn('关闭','close-modal','primary'));}
  function syncBookingTimes(){
    if(!['explore','room'].includes(U.route))return;
    if(U.filters.roomId&&!V.roomOptions(S,U).some(r=>r.id===U.filters.roomId)){
      U.filters.roomId='';U.selectedSeat='';U.rebookSeat='';
    }
    let rooms=V.visibleRooms(S,U);
    U.matchingRoomCount=rooms.length;
    const focused=U.route==='room'||U.variant==='C';
    if(focused){
      const previous=room(U.roomId)||room(U.roomContextId);
      const target=rooms.find(r=>r.id===U.roomId)||rooms.find(r=>previous&&r.type==='public'&&r.campus===previous.campus&&r.building===previous.building)||rooms[0];
      const targetId=target?.id||'';
      if(targetId!==U.roomId){
        if(previous)U.roomContextId=previous.id;
        U.roomId=targetId;U.selectedSeat='';U.rebookSeat='';
        if(U.route==='room'){
          const url=new URL(location.href);url.hash=targetId?`room/${targetId}`:'room';history.replaceState(null,'',url);
        }
      }
      rooms=target?[target]:[];
    }
    const seatId=focused?U.selectedSeat:'';
    U.startTimes=D.bookableStartTimes(S,U.filters,rooms,seatId);
    if(!U.startTimes.includes(U.filters.start)){
      const preferred=Number.isFinite(U.filters.start)?U.filters.start:0;
      U.filters.start=U.startTimes.find(hour=>hour>=preferred)??U.startTimes.at(-1)??null;
    }
    U.endTimes=D.bookableEndTimes(S,U.filters,rooms,seatId);
    if(!U.endTimes.includes(U.filters.end)){
      const preferred=Number.isFinite(U.filters.end)?U.filters.end:U.filters.start+2;
      U.filters.end=U.endTimes.filter(hour=>hour<=preferred).at(-1)??U.endTimes[0]??null;
    }
  }
  function render(){
    if(!ready)return;
    if(syncCurrentTime())publishTime();
    U.needsTimeRender=false;
    if(S.session&&!studentOK()){S.session='';closeModal();}
    if(U.route.startsWith('admin')&&!adminOK())U.route='admin/login';
    if(!['login','screen'].includes(U.route)&&!U.route.startsWith('admin')&&(!currentStudent()||!currentStudent().active))U.route='login';
    syncBookingTimes();
    let content='';
    const adminViews={dashboard:V.adminDashboard,rooms:V.adminRooms,students:V.adminStudents,reservations:V.adminReservations,violations:V.adminViolations,mail:V.adminMail,logs:V.adminLogs};
    if(U.route==='screen')content=V.screen(S,U);
    else if(U.route==='login'||U.route==='admin/login')content=V.login(S,U)+V.prototypeBar(S,U);
    else if(U.route.startsWith('admin'))content=V.adminShell(S,U,(adminViews[U.route.split('/')[1]]||V.adminDashboard)(S,U))+V.prototypeBar(S,U);
    else content=V.studentHeader(S,U)+(currentStudent()?.mustChange?`<div class="notice amber must-change-banner">请先修改初始或重置密码才能新增预约；已有预约仍可履行。${V.btn('修改密码','change-password','primary')}</div>`:'')+({explore:V.explore,room:V.roomDetail,bookings:V.bookings,credit:V.credit}[U.route]||V.explore)(S,U)+V.prototypeBar(S,U);
    $('#app').innerHTML=content;
    renderedMinute=Math.floor(S.now/60000);
    document.body.classList.toggle('screen-mode',U.route==='screen');
    document.title=U.route.startsWith('admin')?'管理工作台 · 复旦大学自习空间':U.route==='screen'?'教室签到屏 · 复旦大学自习空间':'复旦大学 · 自习空间预约';
  }
  function navigate(){
    if(!ready)return;
    let hash=location.hash.slice(1)||N.defaultRoute(N.entryAt(location.pathname));
    if(hash==='admin/settings')hash='admin/rooms';
    if(hash.startsWith('admin/')&&!['login','dashboard','rooms','students','reservations','violations','mail','logs'].includes(hash.split('/')[1]))hash='admin/dashboard';
    const url=N.urlFor(hash,location.search);
    if(location.pathname!==url.pathname){
      if(location.protocol==='file:'){location.replace(url.href);return;}
      history.replaceState(null,'',url);
    }
    document.body.dataset.entry=N.entryFor(hash);
    U.route=hash.startsWith('room/')?'room':hash;
    if(hash.startsWith('room/')){
      const id=hash.split('/')[1];
      if(id!==U.roomId){U.selectedSeat='';U.rebookSeat='';}
      U.roomId=id;
      const target=room(id),f=U.filters;
      if(target){
        if(f.roomId&&f.roomId!==target.id)f.roomId='';
        if(target){
          if(f.campus&&f.campus!==target.campus)f.campus=target.campus;
          if(f.building&&f.building!==target.building)f.building=target.building;
          if(f.floor&&f.floor!==target.floor)f.floor=target.floor;
        }
      }
    }
    closeModal();render();window.scrollTo(0,0);
  }
  function goto(hash){
    const url=N.urlFor(hash,location.search);
    if(location.protocol==='file:'&&location.pathname!==url.pathname){location.assign(url.href);return;}
    if(url.href!==location.href)history.pushState(null,'',url);
    navigate();
  }
  function toast(text,error=false){const n=document.createElement('div');n.className=`toast ${error?'error':''}`;n.innerHTML=V.icon(error?'info':'check')+`<span>${e(text)}</span>`;$('#toast-root').append(n);setTimeout(()=>n.remove(),4200)}
  function modal(title,body,footer='',size=''){
    const hints={'student-form':`学号最多 ${limits.studentId} 字符，姓名最多 ${limits.studentName} 字符，邮箱最多 ${limits.email} 字符。`,'room-form':`自习室名称最多 ${limits.roomName} 字符，位置说明最多 ${limits.location} 字符。`,'seat-form':`座位编号最多 ${limits.seatId} 字符。`,'reset-form':`重置原因最多 ${limits.reason} 字符。`,'revoke-form':`撤销原因最多 ${limits.reason} 字符。`};
    const hint=hints[body.match(/<form id="([^"]+)"/)?.[1]];
    if(hint)body=body.replace(errorSlot,`<p class="form-help">${hint}中文一个字计一个字符。</p>${errorSlot}`);
    if(!$('#overlay-root').children.length)lastFocus=document.activeElement;
    $('#overlay-root').innerHTML=`<div class="overlay" data-overlay="true"><section class="modal ${size}" role="dialog" aria-modal="true" aria-labelledby="modal-title"><header class="modal-header"><h2 id="modal-title">${title}</h2><button class="icon-btn" data-action="close-modal" aria-label="关闭弹窗">${V.icon('close')}</button></header><div class="modal-body">${body}</div>${footer?`<footer class="modal-footer">${footer}</footer>`:''}</section></div>`;
    document.body.style.overflow='hidden';setTimeout(()=>$('.modal input:not([type=hidden]), .modal textarea, .modal button, .modal-header button')?.focus(),35);
  }
  function closeModal(){const wasOpen=!!$('#overlay-root').children.length;$('#overlay-root').innerHTML='';document.body.style.overflow='';if(wasOpen&&lastFocus?.isConnected)lastFocus.focus()}
  const modalError=message=>{const target=$('#modal-error');if(target)target.textContent=message;else toast(message,true)};
  const footer=(label,action,id='',danger=false)=>V.btn('返回','close-modal','ghost')+V.btn(label,action,danger?'danger':'primary',id?`data-id="${e(id)}"`:'');
  const errorSlot='<div id="modal-error" class="modal-error" role="alert"></div>';
  function confirm(title,text,action,id,danger=false,extra=''){modal(title,`<p>${text}</p>${extra}${errorSlot}`,footer('确认'+(danger?'操作':''),action,id,danger))}
  function refresh(){render();publish()}
  function notify(b,subject,when=S.now,key=''){
    if(key&&S.mail.some(m=>m.key===key))return;
    const person=student(b.student);if(!person)return;
    S.mail.push({id:uid('M'),key,to:person.email,subject,booking:b.id,student:person.name,room:room(b.room)?.name||'历史自习室',seat:D.bookingSeatCode(S,b),date:b.date,start:b.start,end:b.end,time:when});
    event(`模拟邮件：${subject} → ${person.name}`,when);
  }
  function cancel(b,reason,when=S.now){
    if(!D.active(b))return;
    b.status='cancelled';b.reason=reason;b.released=when;
    if(reason!=='学生主动')notify(b,reason==='未签到超时'?'未签到，预约已取消':`${reason}，预约已结束`,when,`${b.id}-cancel`);
    event(`${student(b.student)?.name||b.student} · ${D.bookingSeatCode(S,b)} 预约取消（${reason}）`,when);
  }
  function addViolation(b,when){
    if(S.violations.some(v=>v.booking===b.id&&!v.revoked))return;
    const v={id:uid('V'),student:b.student,booking:b.id,time:when,revoked:false};S.violations.push(v);
    const s=student(b.student);if(D.validViolations(S,s.id).length>=3){(s.triggers??=[]).push(when);recalcBan(s);event(`${s.name} 有效违约达到 3 次，新增预约暂停 7 天`,when)}
  }
  function syncCurrentTime(){
    const target=Date.now(),old=S.now,previousChanges=S.changes.length;
    if(target<=old)return false;
    const events=[];
    S.bookings.filter(b=>D.active(b)&&!b.fixture).forEach(b=>{
      [['before',D.startAt(b)-15*60000],['start',D.startAt(b)],['late',D.startAt(b)+10*60000],['cancel',D.startAt(b)+15*60000],['end',D.endAt(b)]].forEach(([type,t])=>{if(t>old&&t<=target)events.push({b,type,t})});
    });
    events.sort((a,b)=>a.t-b.t||(['start','before','late','cancel','end'].indexOf(a.type)-['start','before','late','cancel','end'].indexOf(b.type)));
    for(const {b,type,t} of events){
      S.now=t;if(!D.active(b))continue;
      if(type==='before'&&b.created<=t)notify(b,'自习即将开始，请按时到场',t,`${b.id}-before`);
      if(type==='start'&&b.status==='reserved'){
        const previous=S.bookings.find(x=>x.id!==b.id&&x.student===b.student&&x.room===b.room&&x.seat===b.seat&&x.date===b.date&&x.end===b.start&&x.signed&&['signed','completed'].includes(x.status));
        if(previous){b.status='signed';b.signed=t;b.autoSigned=true;event(`${D.bookingSeatCode(S,b)} 同座位连续预约自动延续签到`,t)}
      }
      if(type==='late'&&b.status==='reserved')notify(b,'预约已开始，请尽快签到',t,`${b.id}-late`);
      if(type==='cancel'&&b.status==='reserved'){cancel(b,'未签到超时',t);addViolation(b,t)}
      if(type==='end'&&b.status==='signed'){b.status='completed';event(`${student(b.student)?.name} · ${D.bookingSeatCode(S,b)} 自习到期完成`,t)}
    }
    S.now=target;
    if(U.filters.date<D.day(target)){U.filters.date=D.day(target);U.selectedSeat='';U.rebookSeat='';}
    return S.changes.length!==previousChanges;
  }
  function updateTimeLabels(){
    document.querySelectorAll('[data-current-date]').forEach(node=>{node.textContent=D.day(S.now)});
    document.querySelectorAll('[data-current-time]').forEach(node=>{node.textContent=D.time(S.now)});
    const windowLabel=$('.signin-window'),form=$('#signin-form'),b=form&&booking(form.dataset.id);
    if(windowLabel&&b)windowLabel.textContent=`签到窗口 ${D.time(D.startAt(b)-15*60000)}—${D.time(D.startAt(b)+15*60000)} 之前 · 当前 ${D.time(S.now)}`;
  }
  function redrawForTime(){
    updateTimeLabels();
    const focused=document.activeElement;
    const editing=Boolean($('#app form'))||focused?.matches('input,select,textarea,[contenteditable=true]')&&$('#app').contains(focused);
    const invalidSession=S.session&&!studentOK()||U.route.startsWith('admin')&&U.route!=='admin/login'&&!adminOK();
    if(editing&&!invalidSession){U.needsTimeRender=true;return;}
    render();
  }
  function tick(){
    if(!ready)return;
    const adopted=syncSavedState(),changed=syncCurrentTime();
    if(changed)publishTime();
    if(adopted||changed||renderedMinute!==Math.floor(S.now/60000)||U.needsTimeRender)redrawForTime();
  }
  function bookingError(){
    const s=currentStudent(),r=room(U.roomId),seat=r?.seats.find(s=>s.id===U.selectedSeat),f=U.filters,start=D.at(f.date,f.start);
    if(!studentOK())return '学生资格不可用，请先登录有效账号';if(s.mustChange)return '请先修改初始或重置密码，再新增预约；已有预约仍可履行';
    if(s.banUntil>S.now)return `当前处于停约期间，将于 ${D.day(s.banUntil)} ${D.time(s.banUntil)} 恢复`;
    const last=D.dateAdd(D.day(S.now),Number(D.time(S.now).slice(0,2))>=8?2:1);
    if(f.date<D.day(S.now)||f.date>last)return '该日期尚未开放预约，请选择已开放日期';
    if(!r||!seat)return '请先选择一个可预约座位';
    if(!D.eligible(r,s))return '你没有该自习室的使用资格';
    if(!Number.isFinite(f.end))return '当前开始时间没有可预约的结束时间，请调整开始时间或重新选座';
    if(f.start>=f.end)return '结束时间必须晚于开始时间';
    if(start<=S.now)return '只能预约尚未开始的整点时段';
    if(f.start<r.open||f.end>r.close)return `所选时段不在自习室开放时间 ${r.open}:00—${r.close}:00 内`;
    if(D.availability(S,r,seat,f.date,f.start,f.end)!=='free')return '该座位在所选时段不可预约，请重新选座';
    return D.reservationPolicyError(S,r,f.date,f.start,f.end,s.id);
  }
  function openBookingConfirm(){
    const message=bookingError();if(message){toast(message,true);return}
    U.confirmedBooking='';const r=room(U.roomId),f=U.filters;
    modal('确认这段专注时光',`<div class="selected-seat-display">${V.icon('seat')}<strong>${e(D.seatLabel(r,U.selectedSeat))}</strong><span>${e(r.name)}</span></div><dl class="confirmation-dl"><div><dt>预约日期</dt><dd>${f.date}</dd></div><div><dt>自习时段</dt><dd>${f.start}:00—${f.end}:00</dd></div><div><dt>本次时长</dt><dd>${f.end-f.start} 小时</dd></div></dl><div class="notice blue">${V.icon('info')} 请在开始前 15 分钟至开始后 15 分钟之前签到。逾期未签到将取消预约并记录违约。</div>${errorSlot}`,footer('确认预约','create-booking'));
  }
  function createBooking(){
    if(U.confirmedBooking){return toast('该次预约已提交成功');}
    const error=bookingError();if(error){modalError(error);return}
    const f=U.filters,r=room(U.roomId),b={id:uid(`FD${f.date.replaceAll('-','')}`),student:S.session,room:r.id,seat:U.selectedSeat,date:f.date,start:f.start,end:f.end,status:'reserved',created:S.now};S.bookings.push(b);U.confirmedBooking=b.id;if(S.now===D.startAt(b)-15*60000)notify(b,'自习即将开始，请按时到场',S.now,`${b.id}-before`);event(`${currentStudent().name} 预约 ${r.name} ${D.bookingSeatCode(S,b)} 成功`);refresh();
    modal('预约成功',`<div class="success-modal"><div class="success-circle">${V.icon('check')}</div><h3>一席已留，静候赴约。</h3><p>${e(r.name)} · ${e(D.bookingSeatCode(S,b))} 座<br>${b.date} ${b.start}:00—${b.end}:00</p><span class="pill-label">请在开始前后 15 分钟内完成签到</span></div>`,V.btn('继续找座','close-modal','ghost')+V.btn('查看我的预约','go-bookings','primary'));
  }
  function signin(id){
    const b=booking(id);if(!b||b.student!==S.session)return;
    const r=room(b.room),start=D.startAt(b);
    if(!D.roomIsOpen(r,S.now))return modal('已闭门，不可预约',`<p>${e(r.name)} 当前未开放，不显示签到码，也不能通过编码签到。</p>`,V.btn('我知道了','close-modal','primary'));
    modal('到场签到',`<p>${e(r.name)} · ${e(D.bookingSeatCode(S,b))} 座</p><form id="signin-form" data-id="${b.id}" style="margin-top:20px"><label>输入教室屏幕上当前小时的编码<input class="signin-code-input" name="code" inputmode="numeric" maxlength="6" placeholder="······" autocomplete="off" required></label><div class="signin-window">签到窗口 ${D.time(start-15*60000)}—${D.time(start+15*60000)} 之前 · 当前 ${D.time(S.now)}</div>${errorSlot}<button class="btn primary full" type="submit">确认签到 ${V.icon('check')}</button></form><p class="form-help" style="margin-top:15px">签到码每小时整点更新，请使用当前编码。提前签到不代表可以提前使用座位。</p>`);
  }
  function bookingDetail(id){
    const b=booking(id);if(!b||(!adminOK()&&b.student!==S.session))return;
    const r=room(b.room),[st,c]=D.status(b);
    modal('预约详情',`<span class="pill-label">${e(b.id)}</span><h3>${e(r?.name||'历史自习室')} · ${e(D.bookingSeatCode(S,b))} 座</h3><dl class="confirmation-dl"><div><dt>预约学生</dt><dd>${e(V.studentName(S,b.student))}</dd></div><div><dt>日期与时段</dt><dd>${b.date} ${b.start}:00—${b.end}:00</dd></div><div><dt>当前状态</dt><dd>${V.badge(st,c)}</dd></div>${b.reason?`<div><dt>取消原因</dt><dd>${e(b.reason)}</dd></div>`:''}</dl><div class="detail-timeline"><div>${V.icon('calendar')} 预约已创建 <small>${D.day(b.created)} ${D.time(b.created)}</small></div>${b.signed?`<div class="current">${V.icon('check')} ${b.autoSigned?'连续预约自动签到':'已完成签到'}<small>${D.time(b.signed)}</small></div>`:''}${b.released?`<div>${V.icon('refresh')} 预约取消并释放座位 <small>${D.time(b.released)}</small></div>`:''}${b.status==='completed'?`<div>${V.icon('check')} 自习到期结束 <small>${b.end}:00</small></div>`:''}</div>`,V.btn('关闭详情','close-modal','primary'));
  }
  function studentForm(id){
    const s=student(id),isEdit=!!s;if(s)return readonlyInfo('学生资料',[['学号',s.id],['姓名',s.name],['所属院系',s.dept],['邮箱',s.email]]);
    modal(isEdit?'编辑学生资料':'新增学生',`<form id="student-form" data-id="${e(id||'')}"><div class="form-grid"><label>学号<input name="id" value="${e(s?.id||'')}" ${isEdit?'readonly':''} required></label><label>姓名<input name="name" value="${e(s?.name||'')}" required></label><label class="span-2">所属院系<select name="dept">${S.departments.map(d=>V.option(d,d,s?.dept)).join('')}</select></label><label class="span-2">邮箱<input name="email" type="email" value="${e(s?.email||'')}" required></label>${!isEdit?'<label class="span-2">初始密码<input name="password" value="fudan123" required></label>':''}</div>${isEdit?`<div class="notice amber">${V.icon('info')} 修改院系后，会取消该学生已失去资格的未结束预约。</div>`:''}${errorSlot}<button class="btn primary full" type="submit">${isEdit?'保存资料':'建立学生账号'}</button></form>`);
  }
  function importDialog(){
    importRows=[];
    modal('批量导入学生名单',`<div class="notice blue">${V.icon('info')} 原型使用 CSV 示例演示字段校验。学号、姓名、所属院系、邮箱四项必填；任意记录错误则整批不导入。</div><label class="file-drop">${V.icon('download')}<span>选择 CSV 文件<input type="file" id="csv-file" accept=".csv,text/csv"></span></label><label>本批学生初始密码<input id="import-password" type="password" value="fudan123" required></label><p class="form-help">由管理员设置，学生首次登录后须修改；密码8—64字符且至少含英文字母和数字。</p><label style="margin-top:18px">或粘贴名单内容<textarea id="csv-input" rows="6" spellcheck="false" placeholder="学号,姓名,所属院系,邮箱&#10;2024001005,顾清和,计算机科学技术学院,gu@example.edu"></textarea></label><div class="button-row" style="margin-top:12px">${V.btn('填入正确示例','csv-valid','soft')}${V.btn('填入错误示例','csv-invalid','ghost')}</div><div id="import-result" class="import-result" role="status"></div>`,V.btn('取消','close-modal','ghost')+V.btn('校验名单','validate-csv','primary')+V.btn('确认整批导入','commit-import','primary','id="commit-import" disabled'),'wide');
  }
  function parseCSV(text){
    const rows=[],lines=[],content=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');let row=[],cell='',quoted=false,line=1,rowLine=1;
    const finish=()=>{row.push(cell.trim());if(row.some(Boolean)){rows.push(row);lines.push(rowLine);}row=[];cell='';};
    for(let i=0;i<content.length;i++){
      const ch=content[i];
      if(ch==='"'){if(quoted&&content[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
      else if(ch===','&&!quoted){row.push(cell.trim());cell='';}
      else if(ch==='\n'){if(quoted)cell+=ch;else finish();line++;if(!quoted)rowLine=line;}
      else cell+=ch;
    }
    if(quoted)throw Error(`第 ${rowLine} 行：CSV 引号未闭合`);
    if(cell||row.length)finish();
    if(lines[0]!==1||rows[0]?.length!==4||rows[0].join(',')!=='学号,姓名,所属院系,邮箱')throw Error('第 1 行：表头及顺序必须为「学号,姓名,所属院系,邮箱」，不包含密码列');
    return {rows:rows.slice(1),lines:lines.slice(1)};
  }
  function validateCSV(){
    let parsed={rows:[],lines:[]};const errors=[],ids=new Set();
    try{parsed=parseCSV($('#csv-input').value);}catch(error){errors.push(error.message);}
    const {rows,lines}=parsed;
    if(!passwordOK($('#import-password').value))errors.push(passwordHelp);
    if(!rows.length&&!errors.length)errors.push('请提供至少一条学生记录');
    rows.forEach((r,i)=>{const error=studentDataError(r);if(error)errors.push(`第 ${lines[i]} 行：${error}`);if(student(r[0])||ids.has(r[0]))errors.push(`第 ${lines[i]} 行：学号 ${r[0]} 重复`);ids.add(r[0]);});
    $('#import-result').textContent=errors.length?`校验失败，整批不会导入：\n${errors.join('\n')}`:`校验通过：共 ${rows.length} 条，确认后整批建立账号，使用管理员设置的初始密码，首次登录须修改。`;
    importRows=errors.length?[]:rows;$('#commit-import').disabled=!!errors.length;
  }
  function roomForm(id){
    const r=room(id);if(r)return readonlyInfo('自习室资料',[['名称',r.name],['位置',D.roomLocation(r)],['每日开放',r.open+':00—'+r.close+':00']]);
    modal(r?'编辑自习室':'登记自习室',`<form id="room-form" data-id="${e(id||'')}"><label>自习室名称<input name="name" value="${e(r?.name||'')}" required></label><div class="form-grid"><label>资源归属<select id="room-type" name="type">${V.option('public','公共自习室',r?.type||'public')}${V.option('department','院系专属空间（含实验室）',r?.type)}</select></label><label>单笔预约上限（小时）<input type="number" name="single" min="1" max="8" value="4" required></label><label>连续预约上限（小时）<input type="number" name="continuous" min="1" max="8" value="4" required></label><label>每日开放<input type="number" name="open" min="0" max="23" value="${r?.open??8}" required></label><label>每日关闭<input type="number" name="close" min="1" max="24" value="${r?.close??22}" required></label><div id="public-fields" class="span-2 form-grid" ><label>校区<select name="campus">${[...new Set(S.locations.map(l=>l.campus))].map(x=>V.option(x,x,r?.campus)).join('')}</select></label><label>楼宇<select name="building">${[...new Set(S.locations.map(x=>x.building))].map(x=>V.option(x,x,r?.building||S.locations[0].building)).join('')}</select></label><label>楼层<select name="floor">${[...new Set(S.locations.map(x=>x.floor))].sort().map(x=>V.option(x,x,r?.floor||S.locations[0].floor)).join('')}</select></label></div><label id="department-field" class="span-2" ${r?.type!=='department'?'hidden':''}>所属院系<select name="dept">${S.departments.map(x=>V.option(x,x,r?.dept)).join('')}</select></label><label class="span-2">位置说明<input name="location" value="${e(r?.location||'')}" required></label></div>${!r?'<div class="notice blue">'+V.icon('info')+' 登记后生成 4 行 × 8 列模拟座位；规则和开放时间可在该空间的「预约与开放设置」中调整。院系实验室同样按具体座位预约。</div>':''}${errorSlot}<button class="btn primary full" type="submit">保存自习室</button></form>`, '', 'wide');
    toggleRoomType();
  }
  function toggleRoomType(){if(!$('#room-type'))return;const dep=$('#room-type').value==='department';$('#public-fields').hidden=false;$('#department-field').hidden=!dep}
  function roomRulesError(values){
    if(!Number.isInteger(values.open)||!Number.isInteger(values.close)||values.open<0||values.close>24||values.open>=values.close)return '开放与关闭时间须为整点，开始早于结束，不跨午夜';
    if(![values.single,values.continuous].every(x=>Number.isInteger(x)&&x>=1&&x<=8)||values.single>values.continuous)return '时长范围为 1—8 整数小时，单笔不得大于连续上限';
    return '';
  }
  function roomRulesForm(id){
    const r=room(id);if(!r||r.archived)return;
    modal('预约与开放设置',`<p>${e(r.name)} · ${r.type==='department'?'院系专属空间，含实验室；仅本院系学生按座位预约':'公共自习空间'}</p><form id="room-rules-form" data-id="${e(id)}"><div class="form-grid"><label>单笔预约上限（小时）<input name="single" type="number" min="1" max="8" value="${r.single}" required></label><label>连续预约上限（小时）<input name="continuous" type="number" min="1" max="8" value="${r.continuous}" required></label><label>每日开放时间<input name="open" type="number" min="0" max="23" value="${r.open}" required></label><label>每日关闭时间<input name="close" type="number" min="1" max="24" value="${r.close}" required></label></div><p class="form-help">只修改本空间的规则。学生每天累计预约不限，同一时段不能预约多个位置。时长上限仅校验新预约；新开放时段若影响未结束预约，将阻止保存。</p>${errorSlot}<button class="btn primary full" type="submit">保存本空间设置</button></form>`,'','wide');
  }
  function openSeats(id){
    const r=room(id);U.manageRoom=id;
    modal('座位管理',`<div class="seat-manager-actions"><p>点击座位查看只读资料，或执行停用、恢复、注销。</p><div class="button-row">${V.btn(`${V.icon('plus')} 登记座位`,'add-seat','primary',`data-id="${id}"`)}</div></div>${V.seatWorkbench(S,U,r,true)}`,'','extra-wide');
  }
  const usesGeneratedSeatCode=r=>r?.type==='public'&&Boolean(D.floorNumber(r.floor));
  function seatForm(rid,sid){
    const r=room(rid),s=r.seats.find(s=>s.id===sid);U.manageRoom=rid;
    if(s)return modal('座位资料',`<dl class="confirmation-dl"><div><dt>座位号</dt><dd>${e(D.seatCode(s))}</dd></div><div><dt>行 / 列</dt><dd>${s.row} / ${s.col}</dd></div><div><dt>插座</dt><dd>${s.power?'有插座':'无插座'}</dd></div></dl><p class="form-help">登记资料只读</p><div class="button-row">${V.btn(s.active?'停用座位':'恢复座位',s.active?'disable-seat':'restore-seat','ghost',`data-room="${rid}" data-id="${s.id}"`)}${V.btn('注销座位','archive-seat','danger',`data-room="${rid}" data-id="${s.id}"`)}</div>`);
    const numbered=usesGeneratedSeatCode(r);
    const code=numbered?D.seatName(r.seats.length,r.floor):'';
    modal(s?'编辑座位':'登记座位',`<form id="seat-form" data-room="${rid}" data-seat="${e(sid||'')}"><div class="form-grid"><label>座位编号<input name="id" value="${e(code)}" ${numbered?'readonly':''} required></label><label>插座<select name="power">${V.option('yes','有插座',s?.power?'yes':'no')}${V.option('no','无插座',s?.power?'yes':'no')}</select></label><label>行<input name="row" type="number" min="1" max="20" value="${s?.row||Math.floor(r.seats.length/8)+1}" required></label><label>列<input name="col" type="number" min="1" max="12" value="${s?.col||r.seats.length%8+1}" required></label></div>${numbered?'<p class="form-help">编号按“排号字母 + 楼层数 + 两位位置”自动生成，修改行列时同步更新。</p>':''}${errorSlot}<button class="btn primary full" type="submit">保存座位</button></form>${s?`<div class="button-row" style="margin-top:18px">${s.active?V.btn('停用此座位','disable-seat','ghost danger-text',`data-id="${s.id}" data-room="${rid}"`):V.badge('座位已停用','red')}${V.btn('注销座位','archive-seat','text danger-text',`data-id="${s.id}" data-room="${rid}"`)}</div>`:''}`);
  }
  function syncSeatFormId(form){
    const r=room(form.dataset.room);
    if(!usesGeneratedSeatCode(r))return;
    const row=Number(form.elements.namedItem('row').value),col=Number(form.elements.namedItem('col').value);
    if(Number.isInteger(row)&&row>0&&Number.isInteger(col)&&col>0)form.elements.namedItem('id').value=D.seatId(row,col,r.floor);
  }
  function cancelAffected(predicate,reason){S.bookings.filter(b=>D.active(b)&&predicate(b)).forEach(b=>cancel(b,reason))}
  function cycleVariant(delta){const a=['A','B','C'];U.variant=a[(a.indexOf(U.variant)+delta+3)%3];const url=new URL(location.href);url.searchParams.set('variant',U.variant);history.replaceState(null,'',url);render()}
  function openScreen(){const url=N.urlFor('screen');url.searchParams.set('room',U.roomId||'r1');window.open(url.href,'fudan-classroom');}
  document.addEventListener('click',async eventObject=>{
    if(!ready)return;
    syncSavedState();
    if(syncCurrentTime())publishTime();
    const link=eventObject.target.closest('a[data-route]');
    if(link&&!eventObject.defaultPrevented&&eventObject.button===0&&!eventObject.ctrlKey&&!eventObject.metaKey&&!eventObject.shiftKey&&!eventObject.altKey&&!link.target){
      eventObject.preventDefault();goto(link.dataset.route);return;
    }
    if(eventObject.target.matches('[data-overlay]')){closeModal();return}
    const button=eventObject.target.closest('[data-action]');if(!button||button.disabled)return;
    const a=button.dataset.action,id=button.dataset.id,value=button.dataset.value;
    const adminActions=/^(add-|edit-|reset-password|disable-|confirm-disable|restore-|archive-|confirm-archive|import-|csv-|validate-csv|commit-import|resource-tab|manage-seats|manage-room-rules|revoke-violation|view-mail|period)/;
    if(adminActions.test(a)&&!adminOK()){goto('admin/login');return;}
    if(['profile','book-confirm','create-booking','signin','cancel-booking','confirm-cancel','rebook'].includes(a)&&!studentOK()){goto('login');return;}
    if(a==='change-password'&&!(U.route.startsWith('admin')?adminOK():studentOK()))return goto(U.route.startsWith('admin')?'admin/login':'login');
    if(a==='send-otp')return sendOTP();
    if(a==='admin-logout'){U.adminVersion=null;U.adminSession++;closeModal();return goto('admin/login');}
    if(a==='restore-room'){const r=room(id);if(r.archived)return;r.active=true;refresh();return toast('已恢复开放，原取消预约不恢复');}
    if(a==='restore-seat'){const r=room(button.dataset.room),seat=r.seats.find(x=>x.id===id);if(r.archived||seat.archived)return;seat.active=true;refresh();return openSeats(r.id);}
    if(a==='confirm-archive'){const p=U.pendingArchive,r=room(p.room);if(r.archived)return closeModal();if(p.seat){const seat=r.seats.find(x=>x.id===p.seat);if(seat.archived)return closeModal();seat.archived=true;seat.active=false;}else{r.archived=true;r.active=false;r.seats.forEach(x=>{x.archived=true;x.active=false})}cancelAffected(b=>b.room===r.id&&(!p.seat||b.seat===p.seat),'资源停用');audit('注销资源',r.name+(p.seat?' '+D.seatLabel(r,p.seat):''));closeModal();refresh();return toast('已注销，历史记录保留');}
    if(a==='close-modal')return closeModal();
    if(a==='variant-prev')return cycleVariant(-1);if(a==='variant-next')return cycleVariant(1);
    if(a==='open-screen')return openScreen();
    if(a==='date'){U.filters.date=value;U.selectedSeat=U.rebookSeat||'';return render()}
    if(a==='search'){U.selectedSeat='';U.rebookSeat='';render();const results=$('.room-search-results,.room-search-empty,.seat-workbench,.spaces-section,.workspace-results,.focus-workbench');results?.scrollIntoView({behavior:'smooth',block:'start'});return}
    if(a==='clear-filters'){U.rebookSeat='';U.filters={date:D.day(S.now),start:Math.min(21,Math.max(10,Number(D.time(S.now).slice(0,2))+1)),end:Math.min(23,Math.max(12,Number(D.time(S.now).slice(0,2))+3)),campus:'',building:'',floor:'',roomId:'',power:false};U.selectedSeat='';render();return}
    if(a==='open-room'){U.roomId=id;U.selectedSeat='';U.rebookSeat='';return goto(`room/${id}`)}
    if(a==='focus-room'){U.roomId=id;U.selectedSeat='';return render()}
    if(a==='select-seat'){U.roomId=button.dataset.room;U.selectedSeat=id;return render()}
    if(a==='clear-seat'){U.selectedSeat='';U.rebookSeat='';return render()}
    if(a==='book-confirm')return openBookingConfirm();if(a==='create-booking')return createBooking();
    if(a==='go-bookings'){U.bookingTab='upcoming';return goto('bookings')}
    if(a==='booking-tab'){U.bookingTab=value;return render()}
    if(a==='cancel-booking')return confirm('取消这笔预约？','取消后立即释放座位。再次预约时不保证原座位仍可用。','confirm-cancel',id,false);
    if(a==='confirm-cancel'){const b=booking(id);if(b?.student!==S.session)return;if(b?.status==='cancelled'){closeModal();return toast('该预约已取消');}if(!b||S.now>=D.startAt(b))return modalError('预约已经开始，无法主动取消');cancel(b,'学生主动');closeModal();refresh();toast('预约已取消，座位已释放');return}
    if(a==='signin')return signin(id);if(a==='booking-detail')return bookingDetail(id);
    if(a==='rebook'){const b=booking(id);U.roomId=b.room;U.selectedSeat=b.seat;U.rebookSeat=b.seat;Object.assign(U.filters,{date:D.day(S.now),campus:'',building:'',floor:'',roomId:'',power:false});U.bookingTab='upcoming';goto(`room/${b.room}`);toast(`已带入原自习室与 ${D.bookingSeatCode(S,b)} 座，请重选日期及时段`);return}
    if(a==='profile'){const s=currentStudent();return modal('我的账号',`<div class="person-cell"><span class="avatar">${e(s.name.slice(-2))}</span><div><h3>${e(s.name)}</h3><p>${e(s.id)} · ${e(s.dept)}</p></div></div><dl class="confirmation-dl"><div><dt>联系邮箱</dt><dd>${e(s.email)}</dd></div><div><dt>当前资格</dt><dd>${V.badge(s.banUntil>S.now?'违约停约':'正常',s.banUntil>S.now?'amber':'green')}</dd></div></dl><div class="profile-actions">${V.btn(`${V.icon('settings')} 修改密码`,'change-password','ghost')}${V.btn(`${V.icon('logout')} 退出登录`,'logout','ghost')}</div>`)}
    if(a==='change-password')return modal('修改密码',`<form id="password-form" data-role="${U.route.startsWith('admin')?'admin':'student'}"><label>当前密码<input name="old" type="password" required></label><label>新密码<input name="next" type="password" required></label><label>确认新密码<input name="confirm" type="password" required></label>${errorSlot}<button class="btn primary full" type="submit">保存新密码</button></form>`);
    if(a==='logout'){S.session='';U.studentVersion=null;U.studentSession++;U.selectedSeat='';U.rebookSeat='';publish();return goto('login')}
    if(a==='forgot-password')return recoveryForm();
    if(a==='fill-account'){$('#login-form [name=id]').value=id;$('#login-form [name=password]').value='fudan123';$('#login-error').textContent='';return}
    if(a==='period'){U.period=value;return render()}
    if(a==='add-student')return studentForm();if(a==='edit-student')return studentForm(id);
    if(a==='reset-password')return modal('重置学生密码',`<p>学生：${e(student(id).name)} · ${e(id)}</p><form id="reset-form" data-id="${id}" style="margin-top:15px"><label><input type="checkbox" name="verified" required> 已线下核验校园卡或学生证，确认本人身份</label><label>重置原因<textarea name="reason" required></textarea></label><label>临时密码<input name="password" value="fudan123" required></label><p class="form-help">临时密码线下交付，学生登录后须改密。</p>${errorSlot}<button type="submit" class="btn primary full">确认重置</button></form>`);
    if(a==='disable-student')return confirm('停用学生资格',`将停用 ${e(student(id).name)} 的登录资格，并取消其全部未结束预约；不记录违约。`,'confirm-disable-student',id,true);
    if(a==='confirm-disable-student'){const s=student(id);if(!s.active)return closeModal();s.active=false;s.version=(s.version||0)+1;audit('停用学生',s.id);cancelAffected(b=>b.student===id,'学生资格停用');event(`${s.name} 学生资格已停用`);closeModal();refresh();toast('资格已停用，受影响预约已处理');return}
    if(a==='import-students')return importDialog();
    if(a==='csv-valid'||a==='csv-invalid'){$('#csv-input').value=`学号,姓名,所属院系,邮箱\n2024001005,顾清和,计算机科学技术学院,gu@example.edu\n${a==='csv-invalid'?'2024001001,重复学号,数学科学学院,错误邮箱':'2024001006,沈书白,数学科学学院,shen@example.edu'}`;$('#commit-import').disabled=true;$('#import-result').textContent='';return}
    if(a==='validate-csv')return validateCSV();
    if(a==='commit-import'){
      if(!importRows.length)return;const importPassword=$('#import-password').value;if(!passwordOK(importPassword))return modalError(passwordHelp);
      const rows=importRows.map(row=>[...row]),adminVersion=U.adminVersion,adminSession=U.adminSession;button.disabled=true;
      try{
        const accounts=await Promise.all(rows.map(async ([id,name,dept,email])=>({id,name,dept,email,passwordHash:await P.hash(importPassword),mustChange:true,version:0,active:true,banUntil:0})));
        syncSavedState();if(!adminOK()||U.adminVersion!==adminVersion||U.adminSession!==adminSession)return goto('admin/login');
        if(rows.some(row=>student(row[0])))return modalError('名单含已有学号，请重新校验');
        const count=S.students.length;S.students.push(...accounts);
        if(!publish()){S.students.splice(count);return modalError('名单未能保存，本批未导入，请重试');}
        importRows=[];event('整批导入 '+accounts.length+' 名学生');closeModal();refresh();toast('已成功导入 '+accounts.length+' 名学生');return;
      }catch(error){modalError(error.message||'名单未能导入');}finally{button.disabled=false;}
      return;
    }
    if(a==='resource-tab'){U.resourceTab=value;return render()}
    if(a==='add-room')return roomForm();if(a==='edit-room')return roomForm(id);
    if(a==='manage-room-rules')return roomRulesForm(id);
    if(a==='add-location')return toast('位置字典为预置只读资料');
    if(false)return modal('新增公共资源位置',`<form id="location-form"><label>校区<input name="campus" required></label><label>楼宇<input name="building" required></label><label>楼层<input name="floor" placeholder="例如 3F" required></label>${errorSlot}<button class="btn primary full" type="submit">添加位置</button></form>`);
    if(a==='manage-seats')return openSeats(id);if(a==='edit-seat')return seatForm(button.dataset.room,id);if(a==='add-seat')return seatForm(id);
    if(a==='disable-room'){if(!room(id).active)return modal('自习室已停用','<p>该自习室当前不接受新预约，已有受影响预约已按资源停用规则处理。</p>',V.btn('关闭','close-modal','primary'));return confirm('临时关闭自习室',`关闭 ${e(room(id).name)}，取消该室全部未结束预约，通知学生且不记录违约。`,'confirm-disable-room',id,true)}
    if(a==='confirm-disable-room'){if(!room(id).active)return closeModal();room(id).active=false;audit('停用资源',room(id).name);cancelAffected(b=>b.room===id,'资源停用');event(`${room(id).name} 临时关闭`);closeModal();refresh();toast('自习室已关闭，受影响预约已取消');return}
    if(a==='disable-seat'){U.pendingSeat={room:button.dataset.room,seat:id};return confirm('停用座位',`将停用 ${e(D.seatLabel(room(button.dataset.room),id))} 座，取消对应未结束预约，通知学生且不记违约。`,'confirm-disable-seat',id,true)}
    if(a==='confirm-disable-seat'){const p=U.pendingSeat;if(!room(p.room).seats.find(s=>s.id===p.seat).active)return closeModal();room(p.room).seats.find(s=>s.id===p.seat).active=false;audit('停用座位',room(p.room).name+' '+D.seatLabel(room(p.room),p.seat));cancelAffected(b=>b.room===p.room&&b.seat===p.seat,'资源停用');refresh();openSeats(p.room);toast('座位已停用');return}
    if(a==='archive-room'||a==='archive-seat'){U.pendingArchive={room:button.dataset.room||id,seat:a==='archive-seat'?id:null};return confirm('确认注销资源','注销后不可恢复；受影响未结束预约按资源停用取消，历史记录保留。','confirm-archive',id,true)}
    if(a==='revoke-violation')return modal('撤销误判违约',`<p>学生：${e(V.studentName(S,S.violations.find(v=>v.id===id).student))}</p><form id="revoke-form" data-id="${id}" style="margin-top:17px"><label>撤销原因<textarea name="reason" placeholder="请说明认定为误判的原因" required></textarea></label><div class="notice blue">${V.icon('info')} 撤销后重新判断相关停约是否需要解除；不恢复原座位预约。</div>${errorSlot}<button class="btn primary full" type="submit">撤销误判并联动处理</button></form>`);
    if(a==='view-mail'){const m=S.mail.find(m=>m.id===id);if(m.body)return modal('模拟邮件',`<h3>${e(m.subject)}</h3><p>${e(m.body)}</p><p>收件人：${e(m.to)}</p>`,V.btn('关闭','close-modal','primary'));return modal('模拟邮件',`<div class="mail-letter"><span class="pill-label">仅模拟 · 未真实发送</span><h3>${e(m.subject)}</h3><p>${e(m.student)}同学，你好：</p><p>你的自习预约信息：<br>${e(m.room)} · ${e(m.seat)} 座<br>${m.date} ${m.start}:00—${m.end}:00</p><p>${e(m.subject)}。请以预约记录中的最新状态为准。</p><div class="letter-footer">收件人：${e(m.to)}<br>模拟发送：${D.day(m.time)} ${D.time(m.time)}<br>预约编号：${e(m.booking)}</div></div>`,V.btn('关闭邮件','close-modal','primary'))}
  });
  document.addEventListener('submit',async ev=>{
    ev.preventDefault();
    if(!ready)return;
    syncSavedState();
    if(syncCurrentTime())publishTime();
    const form=ev.target;if(!(form instanceof HTMLFormElement)||form.dataset.pending)return;
    form.dataset.pending='true';const submitButton=form.querySelector?.('button[type="submit"]');if(submitButton)submitButton.disabled=true;
    try{
    const formId=form.getAttribute('id'),f=Object.fromEntries(new FormData(form)),adminSession=U.adminSession;
    if(['student-form','reset-form','room-form','room-rules-form','seat-form','revoke-form','location-form'].includes(formId)&&!adminOK())return goto('admin/login');
    if(formId==='signin-form'&&!studentOK())return goto('login');
    if(formId==='password-form'&&!(form.dataset.role==='admin'?adminOK():studentOK()))return goto(form.dataset.role==='admin'?'admin/login':'login');
    if(formId==='login-form'){
      const role=form.dataset.role||'student',key=role+':'+f.id.trim(),now=Date.now(),bucket=S.security[key]??={fails:[],until:0},who=account(role,f.id.trim());
      const error=msg=>{$('#login-error').textContent=msg;publish();};
      if(bucket.until>now)return error(`登录尝试过多，请${Math.ceil((bucket.until-now)/1000)}秒后重试`);
      if(bucket.until){bucket.fails=[];bucket.until=0;}bucket.fails=bucket.fails.filter(t=>t>now-600000);
      const verifiedHash=who?.passwordHash,verifiedVersion=who?.version||0,valid=who&&await P.verify(f.password,verifiedHash);
      syncSavedState();const current=account(role,f.id.trim());
      if(!valid){const currentBucket=S.security[key]??={fails:[],until:0};currentBucket.fails.push(now);if(currentBucket.fails.length>=5)currentBucket.until=now+300000;return error(currentBucket.until?'10分钟内登录失败5次，已冷却5分钟':'账号或密码不正确');}
      if(!current||current.passwordHash!==verifiedHash||(current.version||0)!==verifiedVersion)return error('账号状态已更新，请重新登录');
      if(role==='student'&&!current.active)return error('学生资格已停用，请联系管理员');
      if(role==='student'&&!who.active)return error('学生资格已停用，请联系管理员');
      S.security[key]={fails:[],until:0};
      if(role==='admin'){U.adminVersion=verifiedVersion;U.adminSession++;goto('admin/dashboard');}else{S.session=current.id;U.studentVersion=verifiedVersion;U.studentSession++;goto('explore');if(current.mustChange)toast('请先修改初始或重置密码；已有预约仍可履行');}publish();return;
    }
    if(formId==='recovery-form'){
      if(!passwordOK(f.password))return modalError(passwordHelp);if(f.password!==f.confirm)return modalError('两次新密码不一致');
      const passwordHash=await P.hash(f.password);syncSavedState();
      const key=form.dataset.role+':'+f.id.trim(),rec=S.recovery[key],who=account(form.dataset.role,f.id.trim());
      if(!who||!rec||rec.used||Date.now()>=rec.expires)return modalError('验证码无效或已过期，请重新申请');
      if(f.code!==rec.code){rec.errors++;if(rec.errors>=5)rec.used=true;publish();return modalError(rec.used?'验证码输错5次，已失效，请重新申请':'验证码不正确');}
      rec.used=true;if(!publish()){rec.used=false;return modalError('验证码状态未能保存，本次未重置密码，请稍后重试');}
      const version=commitPassword(form.dataset.role,f.id.trim(),passwordHash,false,{actor:f.id.trim(),source:'EMAIL_SELF_SERVICE'});
      if(version===null)return modalError('本次密码未修改，验证码已作废，请重新申请');
      closeModal();toast('密码重置成功，请使用新密码重新登录');render();return;
    }
    if(formId==='signin-form'){
      const b=booking(form.dataset.id),r=room(b.room);
      if(!D.roomIsOpen(r,S.now))return modalError('已闭门，不可预约');
      if(b.student!==S.session)return modalError('只能操作本人预约');if(b.signed)return toast('该预约已签到');if(b.status!=='reserved')return modalError('该预约当前无需签到');
      if(S.now<D.startAt(b)-15*60000)return modalError('尚未进入签到窗口，请在开始前 15 分钟内签到');
      if(S.now>=D.startAt(b)+15*60000)return modalError('已超过签到截止时间');
      const now=Date.now();if(b.codeUntil>now)return modalError(`签到暂时受限，请${Math.ceil((b.codeUntil-now)/1000)}秒后重试`);if(b.codeUntil){b.codeErrors=0;b.codeUntil=0;}
      if(f.code!==D.code(r,S.now)){b.codeErrors=(b.codeErrors||0)+1;if(b.codeErrors>=5)b.codeUntil=now+60000;publish();return modalError(b.codeUntil?'编码输错5次，该笔签到暂停60秒；截止时间不延长':'签到编码已更新或不正确，请核对当前小时编码');}b.codeErrors=0;b.codeUntil=0;
      b.status='signed';b.signed=S.now;event(`${currentStudent().name} · ${D.bookingSeatCode(S,b)} 到场签到`);closeModal();refresh();toast('签到成功，祝你自习愉快');return;
    }
    if(formId==='password-form'){
      const role=form.dataset.role||'student',id=role==='admin'?S.admin.id:S.session,who=account(role,id),oldHash=who.passwordHash,oldVersion=who.version||0,sessionId=U[role+'Session'];
      if(f.next!==f.confirm)return modalError('两次新密码输入不一致');if(!passwordOK(f.next))return modalError(passwordHelp);
      if(!await P.verify(f.old,oldHash))return modalError('当前密码不正确');
      const nextHash=await P.hash(f.next);syncSavedState();const current=account(role,id);
      if(!current||current.passwordHash!==oldHash||(current.version||0)!==oldVersion||U[role+'Session']!==sessionId||role==='student'&&S.session!==id||!(role==='admin'?adminOK():studentOK()))return modalError('登录或账号状态已变化，请重新登录');
      const nextVersion=commitPassword(role,id,nextHash,false);
      if(nextVersion===null)return modalError('密码未能保存，本次未修改，请稍后重试');
      try{sessionRuntime.resume(role,oldVersion,nextVersion,sessionId);}catch{
        if(role==='admin')U.adminVersion=null;else{S.session='';U.studentVersion=null;}
        closeModal();goto(role==='admin'?'admin/login':'login');toast('密码已修改，请重新登录',true);return;
      }
      closeModal();refresh();toast('密码已修改');return;
    }
    if(formId==='student-form'){
      const id=form.dataset.id,s=student(id);if(s)return modalError('登记资料只读');if(!passwordOK(f.password))return modalError(passwordHelp);const error=studentDataError([f.id.trim(),f.name.trim(),f.dept,f.email.trim()]);if(error)return modalError(error);if(!id&&student(f.id.trim()))return modalError('学号已存在，登记资料只读');
      if(s){const previous=s.dept;Object.assign(s,{name:f.name.trim(),dept:f.dept,email:f.email.trim()});if(previous!==s.dept)cancelAffected(b=>b.student===s.id&&!D.eligible(room(b.room),s),'学生资格停用')}
      else{const passwordHash=await P.hash(f.password);syncSavedState();if(!adminOK()||U.adminSession!==adminSession)return goto('admin/login');if(student(f.id.trim()))return modalError('学号已存在');S.students.push({id:f.id.trim(),name:f.name.trim(),dept:f.dept,email:f.email.trim(),passwordHash,mustChange:true,version:0,active:true,banUntil:0});}
      closeModal();refresh();toast(s?'学生资料已保存':'学生账号已建立');return;
    }
    if(formId==='reset-form'){if(!f.verified||!f.reason.trim())return modalError('请确认身份核验并填写原因');const error=lengthError('重置原因',f.reason.trim(),limits.reason);if(error)return modalError(error);if(!passwordOK(f.password))return modalError(passwordHelp);const passwordHash=await P.hash(f.password);syncSavedState();if(!adminOK()||U.adminSession!==adminSession)return goto('admin/login');if(commitPassword('student',form.dataset.id,passwordHash,true,{actor:S.admin.id,source:'ADMIN'},f.reason.trim())===null)return modalError('密码未能保存，本次未修改');closeModal();refresh();toast('学生密码已重置');return}
    if(formId==='location-form')return modalError('预置位置只读');
    if(false){if(S.locations.some(l=>l.campus===f.campus&&l.building===f.building&&l.floor===f.floor))return modalError('该位置已存在');S.locations.push({campus:f.campus,building:f.building,floor:f.floor});closeModal();refresh();toast('公共资源位置已添加');return}
    if(formId==='room-form'){
      if(!f.name.trim()||!f.location.trim())return modalError('请填写自习室名称和位置说明');
      const error=lengthError('自习室名称',f.name,limits.roomName)||lengthError('位置说明',f.location,limits.location);if(error)return modalError(error);
      if(!S.locations.some(x=>x.campus===f.campus&&x.building===f.building&&x.floor===f.floor))return modalError('请选择匹配的预置校区、楼宇及楼层');
      if(!Number.isInteger(Number(f.open))||!Number.isInteger(Number(f.close)))return modalError('开放与关闭时间须为整点');
      if(Number(f.open)>=Number(f.close))return modalError('关闭时间必须晚于开放时间，不支持跨午夜');
      const rules={open:Number(f.open),close:Number(f.close),single:Number(f.single),continuous:Number(f.continuous)};
      const rulesError=roomRulesError(rules);if(rulesError)return modalError(rulesError);
      const original=room(form.dataset.id),values={name:f.name,type:f.type,...rules,campus:f.campus,building:f.building,floor:f.floor,dept:f.type==='department'?f.dept:'',location:f.location};
      if(original)return modalError('登记后的资料只读');
      S.rooms.push({...values,id:uid('r'),active:true,archived:false,seats:D.makeSeats(32,values.type==='public'?values.floor:''),style:f.type==='public'?'blue':'rust',subtitle:'新登记自习空间'});
      closeModal();refresh();toast('自习室信息已保存');return;
    }
    if(formId==='seat-form'){
      const r=room(form.dataset.room),old=r.seats.find(s=>s.id===form.dataset.seat),row=Number(f.row),col=Number(f.col);
      const id=usesGeneratedSeatCode(r)?D.seatId(row,col,r.floor):f.id.trim();
      const error=lengthError('座位编号',id,limits.seatId);if(error)return modalError(error);
      if(r.seats.some(s=>s!==old&&!s.archived&&(s.code===id||s.row===row&&s.col===col)))return modalError('座位编号或行列位置重复');
      if(old)return modalError('登记后的座位资料只读');
      if(!Number.isInteger(row)||row<1||!Number.isInteger(col)||col<1||!id)return modalError('请填写有效座位编号及正整数行列');
      r.seats.push({id:D.newSeatId(),code:id,row,col,power:f.power==='yes',active:true,archived:false});refresh();openSeats(r.id);toast('座位信息已保存');return;
    }
    if(formId==='revoke-form'){
      if(!f.reason.trim())return modalError('请填写撤销原因');const v=S.violations.find(v=>v.id===form.dataset.id);if(v.revoked)return toast('该误判已撤销');
      const error=lengthError('撤销原因',f.reason.trim(),limits.reason);if(error)return modalError(error);
      v.revoked=true;v.reason=f.reason.trim();v.revokedAt=S.now;
      const s=student(v.student);recalcBan(s);audit('撤销误判',v.booking||v.id,f.reason.trim());
      event(`已撤销 ${s.name} 的误判违约：${v.reason}`);closeModal();refresh();toast('误判已撤销，相关停约已重新计算');return;
    }
    if(formId==='room-rules-form'){
      const r=room(form.dataset.id);if(!r||r.archived)return modalError('该空间已注销，不能修改规则');
      const values={open:Number(f.open),close:Number(f.close),single:Number(f.single),continuous:Number(f.continuous)},error=roomRulesError(values);if(error)return modalError(error);
      const hoursChanged=r.open!==values.open||r.close!==values.close;
      if(hoursChanged&&S.bookings.some(b=>b.room===r.id&&D.active(b)&&(b.start<values.open||b.end>values.close)))return modalError('新的开放时间会影响未结束预约，不能保存；请先处理相关预约，需要立即关闭时使用停用操作');
      Object.assign(r,values);audit('调整空间预约与开放规则',`${r.name} · 单笔 ${r.single} / 连续 ${r.continuous} 小时 · ${r.open}:00—${r.close}:00`);event(`${r.name} 预约与开放设置已更新`);closeModal();refresh();toast('本空间设置已保存，其他空间不受影响');return;
    }
    }catch(error){modalError(error.message||'操作未完成，请稍后重试');}
    finally{delete form.dataset.pending;if(submitButton)submitButton.disabled=false;}
  });
  function updateField(target,renderNow=true){
    if(target.dataset.filter){const key=target.dataset.filter;U.filters[key]=target.type==='checkbox'?target.checked:['start','end'].includes(key)?Number(target.value):target.value;if(key==='campus'){U.filters.building='';U.filters.floor=''}if(key==='building')U.filters.floor='';if(!['start','end'].includes(key))U.selectedSeat=U.rebookSeat||'';}
    if(target.dataset.filter==='roomId'){U.selectedSeat='';U.rebookSeat='';}
    if(target.dataset.ui)U[target.dataset.ui]=target.value;
    if(renderNow)render();
  }
  document.addEventListener('change',async ev=>{
    const t=ev.target;
    if(t.dataset.filter||t.dataset.ui){updateField(t);return}
    if(t.id==='room-type')toggleRoomType();
    if(t.closest('#room-form')&&['campus','building'].includes(t.name)){const form=t.form,loc=S.locations.filter(l=>l.campus===form.elements.campus.value);if(t.name==='campus')form.elements.building.innerHTML=[...new Set(loc.map(l=>l.building))].map(x=>V.option(x,x,'')).join('');form.elements.floor.innerHTML=[...new Set(loc.filter(l=>l.building===form.elements.building.value).map(l=>l.floor))].sort().map(x=>V.option(x,x,'')).join('');}
    if(t.id==='csv-file'&&t.files[0]){$('#csv-input').value=await t.files[0].text();$('#commit-import').disabled=true;$('#import-result').textContent='文件已读取，请先校验名单。'}
  });
  document.addEventListener('input',ev=>{
    const t=ev.target;
    if(t.closest('#seat-form')&&['row','col'].includes(t.name))syncSeatFormId(t.form);
    if(t.id==='csv-input'||t.id==='import-password'){importRows=[];$('#commit-import').disabled=true;$('#import-result').textContent='';return}
    if(t.matches('input[data-filter],input[data-ui]')&&t.type!=='checkbox'){
      const selector=t.dataset.filter?`input[data-filter="${t.dataset.filter}"]`:`input[data-ui="${t.dataset.ui}"]`,start=t.selectionStart,end=t.selectionEnd;updateField(t);const next=$(selector);next?.focus();next?.setSelectionRange(start,end);
    }
  });
  document.addEventListener('keydown',ev=>{
    if(ev.key==='Escape'&&$('#overlay-root').children.length){closeModal();return}
    if(ev.key==='Tab'&&$('#overlay-root').children.length){const controls=Array.from(document.querySelectorAll('.modal button:not(:disabled),.modal input:not([type=hidden]),.modal select,.modal textarea,.modal a[href]')).filter(x=>x.offsetParent!==null),first=controls[0],last=controls.at(-1);if(ev.shiftKey&&document.activeElement===first){ev.preventDefault();last?.focus()}else if(!ev.shiftKey&&document.activeElement===last){ev.preventDefault();first?.focus()}}
    if(['ArrowLeft','ArrowRight'].includes(ev.key)&&['explore','room'].includes(U.route)&&!$('#overlay-root').children.length&&!ev.target.closest('input,textarea,select,[contenteditable=true]')){ev.preventDefault();cycleVariant(ev.key==='ArrowLeft'?-1:1)}
  });
  window.addEventListener('hashchange',navigate);
  window.addEventListener('popstate',navigate);
  window.addEventListener('focus',tick);
  window.addEventListener('storage',ev=>{if(ev.key===storageKey)tick();});
  window.addEventListener('pagehide',()=>{syncSavedState();syncCurrentTime();saveState();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){channel?.postMessage({type:'request'});tick();}});
  try{
    channel=new BroadcastChannel('fudan-study-prototype-realtime');
    channel.onmessage=({data})=>{
      if(!ready)return;
      if(data.type==='time'){tick();return;}
      if(data.type==='request'){syncCurrentTime();publish(false);}
      if(data.type!=='state'||!data.revision||!data.state)return;
      if(!adoptState(data))return;
      if(syncCurrentTime())publishTime();
      else saveState();
      if(U.filters.date<D.day(S.now)){U.filters.date=D.day(S.now);U.selectedSeat='';U.rebookSeat='';}
      redrawForTime();
    };
    channel.postMessage({type:'request'});
  }catch{}
  async function initialize(){
    $('#app').innerHTML='<main class="empty-state" role="status">正在加载自习空间…</main>';
    await prepareCredentials(S);
    const latest=savedState();if(latest&&newerRevision(latest.revision,revision)){S=latest.state;S.session='';revision=latest.revision;await prepareCredentials(S);migrateRoomRules(S);}
    ready=true;
    S.students.forEach(s=>{s.triggers??=S.violations.filter(v=>v.student===s.id).map(v=>v.time).filter(t=>S.violations.filter(v=>v.student===s.id&&!v.revoked&&v.time>t-30*86400000&&v.time<=t).length>=3)});
  navigate();
  saveState();
  if(storageProblem)toast('浏览器数据读取或保存失败，请检查此站点的存储权限',true);
  setInterval(tick,1000);
    channel?.postMessage({type:'request'});
    return true;
  }
  window.FDPrototypeReady=initialize().catch(error=>{$('#app').innerHTML=`<main class="empty-state" role="alert">${e(error.message)}。请通过本地 HTTP 地址访问并检查浏览器存储权限。</main>`;return false;});
})();
