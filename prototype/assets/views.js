/* Shared view helpers, seat map and classroom screen. */
window.FDView = (() => {
  const { escape:e, time, day, dateAdd, dateLabel, status, roomLocation, validViolations, availability, active, at, code } = FD;
  const entryUrl=route=>FDNavigation.urlFor(route).href;
  const paths = {search:'m21 21-4.4-4.4M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0',arrow:'M4 12h15m-6-6 6 6-6 6',chevron:'m9 5 7 7-7 7',clock:'M12 8v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',calendar:'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2',pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',plug:'M8 2v6m8-6v6M5 8h14v3a7 7 0 0 1-7 7v4m-7-14v3a7 7 0 0 0 7 7',book:'M12 6v15M3 3h4a5 5 0 0 1 5 3 5 5 0 0 1 5-3h4v16h-4a5 5 0 0 0-5 2 5 5 0 0 0-5-2H3Z',seat:'M6 10V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5M4 10v7h16v-7M6 17v4m12-4v4M4 13h16',user:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 8 0 0 1 16 0v2',check:'m5 12 4 4L20 5',close:'m6 6 12 12M6 18 18 6',mail:'M3 5h18v14H3Zm0 0 9 8 9-8',grid:'M3 3h7v7H3Zm11 0h7v7h-7ZM3 14h7v7H3Zm11 0h7v7h-7Z',people:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 3a4 4 0 0 1 0 8m8 10v-2a4 4 0 0 0-3-3.87M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',shield:'m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6Zm-4 10 3 3 5-6',settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',chart:'M3 3v18h18M7 16v-5m5 5V7m5 9V4',screen:'M3 3h18v14H3Zm5 18h8m-4-4v4',logout:'M9 3H3v18h6m4-5 5-4-5-4m-6 4h12',plus:'M12 5v14M5 12h14',edit:'m15 5 4 4M4 20l5-1L21 7l-5-5L4 14Z',download:'M12 3v12m-5-5 5 5 5-5M3 16v5h18v-5',refresh:'M20 7v5h-5M4 17v-5h5m-4-5a8 8 0 0 1 13-3l2 3M4 17l2 3a8 8 0 0 0 13-3',info:'M12 11v6m0-10v1M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0'};
  const icon=(name,cls='')=>`<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]||paths.grid}"/></svg>`;
  const badge=(label,color='muted')=>`<span class="badge ${color}">${e(label)}</span>`;
  const btn=(label,action,kind='',attrs='')=>`<button type="button" class="btn ${kind}" data-action="${action}" ${attrs}>${label}</button>`;
  const empty=(title,detail='',action='')=>`<div class="empty">${icon('book')}<h3>${title}</h3><p>${detail}</p>${action}</div>`;
  const hourText=value=>Number.isFinite(value)?`${String(value).padStart(2,'0')}:00`:'—';
  const option=(value,label,current)=>`<option value="${e(value)}" ${String(value)===String(current)?'selected':''}>${e(label)}</option>`;
  const brand=(light=false,route="explore")=>`<a href="${entryUrl(route)}" data-route="${route}" class="brand ${light?'brand-light':''}" aria-label="复旦大学自习空间首页"><span class="brand-lockup"><img src="${new URL('assets/fudan-university-logo.jpg',FDNavigation.root).href}" alt="复旦大学校徽与中英文校名" width="231" height="160"></span><small class="brand-caption">自习空间预约 · STUDY SPACES</small></a>`;
  function art(style='blue',small=false) {
    return `<svg class="library-art ${style} ${small?'small':''}" viewBox="0 0 520 260" fill="none" aria-hidden="true"><defs><pattern id="lines-${style}-${small}" width="14" height="14" patternUnits="userSpaceOnUse"><path d="M0 14 14 0" stroke="currentColor" opacity=".045"/></pattern></defs><path d="M0 0h520v260H0z" fill="url(#lines-${style}-${small})"/><circle cx="406" cy="65" r="30" fill="currentColor" opacity=".07"/><path d="M45 218h438M105 218V96l147-54 147 54v122M92 98h320M118 88h270M251 42V24m-5 0h23v10h-18" stroke="currentColor" stroke-width="2"/><path d="M132 218V117h48v101m31 0V117h82v101m30 0V117h48v101M142 129h28m-28 13h28m-28 13h28m163-26h28m-28 13h28m-28 13h28M224 218v-56a28 28 0 0 1 56 0v56M218 115v-12h70v12" stroke="currentColor" stroke-width="1.5"/><path d="M70 218v-38m-14 3c-20-26 4-41 14-22 8-28 32-14 16 8-3 5-10 11-16 14m369 35v-38m-14 3c-20-26 4-41 14-22 8-28 32-14 16 8-3 5-10 11-16 14" stroke="currentColor" stroke-width="1.5"/><path d="M116 218h271l20 8H96z" fill="currentColor" opacity=".12"/><path d="M145 188h21v30h-21m194-30h21v30h-21" fill="currentColor" opacity=".08"/><text x="251" y="84" fill="currentColor" text-anchor="middle" font-size="11" letter-spacing="6">博学而笃志</text></svg>`;
  }
  function prototypeBar(S,U) {
    const show=['explore','room'].includes(U.route), v=U.variant||'A';
    return `<aside class="prototype-bar" aria-label="原型演示控制"><a class="proto-mark" href="${new URL("index.html",FDNavigation.root).href}">原型入口</a>${show?`<button data-action="variant-prev" aria-label="上一种布局">←</button><button class="variant-name" data-action="variant-next">${v} · ${{A:'书院 · 空间探索',B:'效率 · 列表工作台',C:'专注 · 直接选座'}[v]}</button><button data-action="variant-next" aria-label="下一种布局">→</button><span class="proto-divider"></span>`:''}<a href="${entryUrl("explore")}" data-route="explore" class="${!U.route.startsWith('admin')?'current':''}">学生端</a><a href="${entryUrl("admin/dashboard")}" data-route="admin/dashboard" class="${U.route.startsWith('admin')?'current':''}">管理后台</a><button data-action="open-screen">教室屏幕 ${icon('screen')}</button><span class="proto-state">${S.bookings.filter(b=>b.student===S.session&&active(b)).length} 笔待履行 · <span data-current-time>${time(S.now)}</span></span></aside>`;
  }
  function pageHeading(kicker,title,description='',action='') {return `<div class="page-heading"><div><div class="eyebrow">${kicker}</div><h1>${title}</h1>${description?`<p>${description}</p>`:''}</div>${action}</div>`;}
  function roomOptions(S,U) {
    const s=S.students.find(x=>x.id===S.session), f=U.filters;
    return S.rooms.filter(r=>!r.archived&&FD.eligible(r,s)&&(!f.campus||r.campus===f.campus)&&(!f.building||r.building===f.building)&&(!f.floor||r.floor===f.floor));
  }
  function visibleRooms(S,U) {
    return roomOptions(S,U).filter(r=>!U.filters.roomId||r.id===U.filters.roomId);
  }
  const freeSeats=(S,U,r,admin=false)=>r.seats.filter(s=>availability(S,r,s,U.filters.date,U.filters.start,U.filters.end)==='free'&&(admin||!FD.reservationPolicyError(S,r,U.filters.date,U.filters.start,U.filters.end))&&FD.powerMatches(s,U.filters.power));
  function seatWorkbench(S,U,r,admin=false) {
    const selected=r.seats.find(s=>s.id===U.selectedSeat), f=U.filters;
    const cols=Math.max(...r.seats.filter(s=>!s.archived).map(s=>s.col),1),rows=Math.max(...r.seats.filter(s=>!s.archived).map(s=>s.row),1);
    const grid=Array.from({length:rows},(_,y)=>`<div class="seat-row"><span class="row-label">${String.fromCharCode(65+y)}</span>${Array.from({length:cols},(_,x)=>{const s=r.seats.find(s=>s.row===y+1&&s.col===x+1&&!s.archived);if(!s)return '<span class="seat-hole"></span>';let state=availability(S,r,s,f.date,f.start,f.end);const filtered=!FD.powerMatches(s,f.power);if(!admin&&state==='free'&&FD.reservationPolicyError(S,r,f.date,f.start,f.end))state='disabled';return `<button class="seat ${state} ${selected?.id===s.id?'selected':''} ${filtered?'filtered':''}" data-action="${admin?'edit-seat':'select-seat'}" data-id="${s.id}" data-room="${r.id}" aria-label="${e(FD.seatCode(s))} ${s.power?'有插座':'无插座'} ${state==='free'?'可预约':state==='occupied'?'已预约':'不可用'}" ${!admin&&(state!=='free'||filtered)?'disabled':''}><span class="seat-back"></span><strong>${e(FD.seatCode(s))}</strong>${s.power?icon('plug'):'<span class="no-plug"></span>'}<span class="seat-front"></span></button>`}).join('')}</div>`).join('');
    return `<div class="seat-workbench ${admin?'admin-seat-workbench':''}"><section class="seat-map-panel"><div class="seat-panel-heading"><div><span class="eyebrow">${admin?'SEAT MANAGEMENT':'CHOOSE YOUR SEAT'}</span><h2>${e(r.name)}</h2><p>${icon('pin')} ${e(roomLocation(r))}</p><p>单笔最多 ${r.single} 小时 · 连续最多 ${r.continuous} 小时</p></div>${badge(`${freeSeats(S,U,r,admin).length} 席可约`,'green')}</div><div class="seat-map-scroll"><div class="seat-map" style="--seat-cols:${cols}"><div class="window-wall">窗 边 采 光 区 <span>WINDOW SIDE</span></div>${grid}<div class="map-entrance">${icon('arrow')} 自习室入口 <span>请保持安静</span></div></div></div><div class="seat-legend"><span><i class="legend-seat free"></i>可预约</span><span><i class="legend-seat occupied"></i>已预约</span><span><i class="legend-seat selected"></i>已选择</span><span><i class="legend-seat disabled"></i>不可用</span><span>${icon('plug')}有插座</span></div></section>${!admin?`<aside class="booking-summary"><div class="eyebrow">YOUR RESERVATION</div><h3>预约确认</h3><div class="selected-seat-display">${icon('seat')}<strong>${selected?e(FD.seatCode(selected)):'—'}</strong><span>${selected?'已选择座位':'请在左侧选择座位'}</span>${selected?'<button class="text-btn" data-action="clear-seat">重新选座</button>':''}</div><dl><div><dt>预约日期</dt><dd>${e(f.date)}</dd></div><div><dt>自习时段</dt><dd>${hourText(f.start)}—${hourText(f.end)}</dd></div><div><dt>本次时长</dt><dd>${Number.isFinite(f.end)?f.end-f.start+' 小时':'—'}</dd></div><div><dt>插座配置</dt><dd>${selected?(selected.power?'有插座':'无插座'):'待选择'}</dd></div></dl><p class="form-help">每天累计预约不限，同一时段只能预约一个位置。</p><button class="btn primary full" data-action="book-confirm" ${!selected||!Number.isFinite(f.end)?'disabled':''}>确认预约 ${icon('arrow')}</button><p class="summary-note">开始前 15 分钟可签到<br>开始后 15 分钟未签到将记违约</p></aside>`:''}</div>`;
  }
  function table(headers,rows,emptyText='暂无符合条件的记录') {return `<div class="table-scroll"><table class="data-table"><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.join(''):`<tr><td colspan="${headers.length}">${empty(emptyText,'调整筛选条件后再试。')}</td></tr>`}</tbody></table></div>`;}
  const studentName=(S,id)=>S.students.find(s=>s.id===id)?.name||id;
  const roomName=(S,id)=>S.rooms.find(r=>r.id===id)?.name||'历史自习室';
  function violationTable(S,vs,admin) {
    return table(admin?['学生','违约时间','关联预约','记录状态','操作']:['违约时间','关联预约','记录状态','处理说明'],vs.slice().sort((a,b)=>b.time-a.time).map(v=>`<tr>${admin?`<td><strong>${e(studentName(S,v.student))}</strong><small class="cell-sub">${e(v.student)}</small></td>`:''}<td>${day(v.time)}<small class="cell-sub">${time(v.time)}</small></td><td>${v.booking?e(v.booking):'历史违约样例'}</td><td>${badge(v.revoked?'已撤销':'有效违约',v.revoked?'muted':'amber')}</td><td>${admin&&!v.revoked?btn('撤销误判','revoke-violation','text',`data-id="${v.id}"`):e(v.reason||'未签到超时')}</td></tr>`),'暂无违约记录');
  }
  function screen(S,U) {
    const r=S.rooms.find(r=>r.id===U.screenRoom)||S.rooms[0];
    const open=FD.roomIsOpen(r,S.now),hour=Number(time(S.now).slice(0,2));
    const credential=open?`
      <div class="screen-code-card">
        <div class="screen-code-caption">${icon('check')} 到场后，请在学生端输入当前小时的签到码</div>
        <div class="screen-code">${code(r,S.now).split('').map(n=>`<span>${n}</span>`).join('')}</div>
        <div class="screen-code-footer">
          <span>${icon('clock')} ${hourText(hour)}—${hourText(Math.min(hour+1,r.close))} 有效</span>
          <span>${icon('refresh')} 每小时整点更新</span>
        </div>
      </div>`:`
      <div class="screen-code-card screen-closed-card" role="status" aria-live="polite">
        <div class="closed-symbol">${icon('clock')}</div>
        <h2>已闭门，不可预约</h2>
        <p>${r.active&&!r.archived?'请在自习室开放时间内预约、签到。':'自习室当前未开放，请选择其他自习室。'}</p>
        <div class="screen-code-footer"><span>${icon('calendar')} 每日开放 ${hourText(r.open)}—${hourText(r.close)}</span></div>
      </div>`;
    return `<main id="main" class="classroom-screen">
      <header>${brand(true)}<div><span data-current-date>${day(S.now)}</span><strong data-current-time>${time(S.now)}</strong></div></header>
      <div class="screen-body">
        <div class="eyebrow">WELCOME TO YOUR STUDY SPACE</div>
        <h1>${e(r.name)}</h1><p>${e(roomLocation(r))}</p>
        ${credential}
        <div class="screen-rules">
          <div><strong>提前 15 分钟</strong><span>开放时段内签到，不代表可提前使用</span></div>
          <div><strong>开始后 15 分钟前</strong><span>使用当前小时编码完成签到</span></div>
          <div><strong>保持安静</strong><span>让专注成为彼此的默契</span></div>
        </div>
      </div>
      <footer><span>博学而笃志 · 切问而近思</span><select data-ui="screenRoom" aria-label="选择展示的自习室">${S.rooms.filter(r=>!r.archived).map(x=>option(x.id,x.name,r.id)).join('')}</select><a href="${entryUrl("admin/dashboard")}" data-route="admin/dashboard">管理工作台 ${icon('arrow')}</a></footer>
      <div class="screen-watermark">静</div>
    </main>`;
  }
  return {entryUrl,icon,badge,btn,empty,hourText,option,brand,art,prototypeBar,pageHeading,roomOptions,visibleRooms,freeSeats,seatWorkbench,screen,table,roomName,studentName,violationTable};
})();
