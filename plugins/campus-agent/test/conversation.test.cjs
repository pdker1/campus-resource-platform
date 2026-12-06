const {test}=require('node:test'),assert=require('node:assert/strict');
const {Conversation,dateFrom,hoursFrom}=require('../src/conversation.cjs'),{ApiFailure,PublicApi}=require('../src/api.cjs');
function fixture(overrides={}){const writes=[],saved=[];const api={base:'http://127.0.0.1:28181/api/v1',me:async()=>({accountId:'1',accountType:'STUDENT'}),calendar:async()=>({serverTime:'2026-11-24T00:00:00Z'}),availability:async()=>[{room:{id:'12',name:'江湾阅览室'},freeSeatCount:1}],rooms:async()=>[{id:'12',name:'江湾阅览室'}],seats:async()=>({room:{id:'12',name:'江湾阅览室'},seats:[{id:'35',seatCode:'A101',availability:'FREE'}]}),reservation:async id=>({id,studyRoomId:'12',seatId:'35',roomName:'江湾阅览室',seatCode:'A101',usageDate:'2020-01-01'}),history:async()=>({items:[{id:'9',seatId:'35'}]}),application:async id=>({id,status:'PENDING_INITIAL'}),repair:async id=>({id,allowedActions:['assignment','start','completion','acceptance','evaluation','sync']}),write:async(kind,args,key)=>{writes.push({kind,args:structuredClone(args),key});return {id:kind==='seat'?'100':kind==='classroom'?'M2-100':'M3-100',status:'CREATED',syncStatus:'CONFIRMED'};},...overrides};const chat=new Conversation({api,state:{binding:{api:api.base,accountType:'STUDENT',accountId:'1',loginName:null}},keyFactory:()=>`key-${writes.length+1}`,save:async state=>saved.push(structuredClone(state))});return {chat,api,writes,saved};}
test('ambiguous classroom wording and missing interval never write',async()=>{const {chat,writes}=fixture();assert.match((await chat.say('我要订教室')).message,/一个自习座位.*整间教室/);assert.match((await chat.say('一个座位')).message,/日期/);assert.match((await chat.say('明天9到11点')).message,/请选择教室/);assert.equal(writes.length,0);});
test('explicit Chinese multi-turn choices are previewed before one creation; repeated confirmation is read-only',async()=>{const {chat,writes}=fixture();await chat.say('我要预约一个座位，明天9到11点');await chat.say('选江湾阅览室');const preview=await chat.say('座位A101');assert.equal(preview.pending.args.seatId,'35');assert.equal(writes.length,0);await chat.say('确认');await chat.say('确认');assert.equal(writes.length,1);assert.deepEqual(writes[0].args,{seatId:'35',usageDate:'2026-11-25',startAt:'2026-11-25T01:00:00Z',endAt:'2026-11-25T03:00:00Z'});});
test('history rebooking reuses authorized original seat and requires a NEW explicit interval',async()=>{const {chat,writes}=fixture();const result=await chat.say('再约预约号9');assert.match(result.message,/新的日期/);await chat.say('2026-11-26 9到11点');await chat.say('确认');assert.equal(writes[0].args.seatId,'35');assert.equal(writes[0].args.usageDate,'2026-11-26');});
test('invalid minutes cannot silently retain previously valid hours',async()=>{const {chat,writes}=fixture();await chat.say('整间教室 房间12 明天9到11点');assert.match((await chat.say('改成9:30到11:00')).message,/日期及整点/);await chat.say('确认');assert.equal(writes.length,0);});
test('non-hour ranges never create a classroom booking before an explicit whole-hour correction',async()=>{
  for(const range of ['9到11点半','9到11点30分','9到11:30','9：30到11点','9点一刻到11点','9到11时三十分','9到11点差一刻','9到11点过5分','9到11點半','9到11時30分']){
    const {chat,writes}=fixture();
    assert.match((await chat.say('申请整间教室 房间12 明天'+range)).message,/日期及整点/,range);
    await chat.say('确认');
    assert.equal(writes.length,0,range);
    const preview=await chat.say('改成9:00到11:00');
    assert.equal(preview.pending.args.endAt,'2026-11-25T03:00:00Z');
    await chat.say('确认');
    assert.equal(writes.length,1);
  }
});
test('editing a ready seat booking clears old hours even if a calendar read fails during the edit',async()=>{
  const {chat,api,saved,writes}=fixture();
  await chat.say('预约一个座位 房间12 座位35 明天9到11点');
  assert.equal(chat.state.pending.phase,'READY');
  const calendar=api.calendar;
  api.calendar=async()=>{throw new ApiFailure('日历暂不可用');};
  await chat.say('结束时间改成11点半');
  assert.equal(saved.at(-1).pending.fields.hours,undefined);
  api.calendar=calendar;
  const reopened=await Conversation.open({api,state:structuredClone(saved.at(-1))});
  await reopened.say('继续');
  await reopened.say('确认');
  assert.equal(writes.length,0);
  await reopened.say('改成9点至12点');
  await reopened.say('确认');
  assert.equal(writes[0].args.endAt,'2026-11-25T04:00:00Z');
});
test('an approximate or alternative interval must be clarified before a write, with free text purpose preserved',async()=>{
  for(const edit of ['9到11点或者10到12点','9到11点左右','约9到11点','大约上午9点至11点','9到11点，10到12点']){
    const {chat,writes}=fixture();
    await chat.say('申请整间教室 房间12 明天9到11点');
    assert.match((await chat.say(edit)).message,/日期及整点/,edit);
    await chat.say('继续');
    await chat.say('确认');
    assert.equal(writes.length,0,edit);
    await chat.say('9到12点 用途：讨论约9到11点或者10到12点的活动');
    await chat.say('确认');
    assert.equal(writes.length,1);
    assert.equal(writes[0].args.endAt,'2026-11-25T04:00:00Z');
    assert.equal(writes[0].args.purpose,'讨论约9到11点或者10到12点的活动');
  }
});
test('the entire scheduling request must identify exactly two endpoints before confirmation',async()=>{
  for(const range of ['9到11点或11点半','9到11点，11:30结束','11:30开始，9到11点','9到11点、12','9到11点，十一点半结束','9到11点，下午结束','9到11点廿分','9到11点出头']){
    const {chat,writes}=fixture();
    const reply=await chat.say('申请整间教室 房间12 明天'+range);
    await chat.say('确认');
    assert.equal(writes.length,0,range);
    assert.match(reply.message,/日期及整点/);
  }
});
test('unconsumed times invalidate a saved draft; dates and identifiers inside the purpose stay literal',async()=>{
  const {chat,api,saved,writes}=fixture();
  await chat.say('申请整间教室 房间12 明天9到11点');
  await chat.say('改成9到11点，11:30结束');
  const restored=await Conversation.open({api,state:structuredClone(saved.at(-1))});
  await restored.say('继续');
  await restored.say('确认');
  assert.equal(writes.length,0);
  const purpose='讨论2030-01-01房间99的报修，9到11点或11点半结束';
  const reply=await restored.say('房间12 明天9到12点 用途：'+purpose);
  assert.equal(writes.length,0);
  assert.deepEqual(reply.pending.args,{roomId:'12',startAt:'2026-11-25T01:00:00Z',endAt:'2026-11-25T04:00:00Z',purpose});
  await restored.say('确认 用途：更新后的研讨用途');
  assert.equal(writes.length,0);
  await restored.say('确认');
  assert.equal(writes.length,1);
  assert.equal(writes[0].args.purpose,'更新后的研讨用途');
});
test('incomplete successful receipts survive reopening and reuse the original body and key until a record arrives',async()=>{
  const {chat,api,saved}=fixture();
  const calls=[];
  const receipts=[null,{status:'CREATED'},{id:'M3-100',status:'CREATED'}];
  const http=new PublicApi({baseUrl:api.base,token:'synthetic',fetchImpl:async(url,options)=>{
    calls.push({path:url.pathname,key:options.headers['Idempotency-Key'],body:options.body});
    return {ok:true,status:201,json:async()=>({code:0,message:'ok',data:receipts.shift()})};
  }});
  api.write=http.write.bind(http);
  await chat.say('报修 房间12 标题：灯坏 描述：不亮');
  const request=structuredClone(chat.state.pending);
  assert.equal((await chat.say('确认')).uncertain,true);
  assert.equal(saved.at(-1).pending.phase,'UNKNOWN');
  const reopened=await Conversation.open({api,state:structuredClone(saved.at(-1)),save:chat.save});
  assert.equal((await reopened.say('报修 房间13 标题：门坏 描述：关不上')).uncertain,true);
  assert.equal((await reopened.say('重试')).uncertain,true);
  assert.equal(saved.at(-1).pending.key,request.key);
  assert.deepEqual(saved.at(-1).pending.args,request.args);
  assert.equal((await reopened.say('重试')).result.id,'M3-100');
  assert.equal(saved.at(-1).pending,undefined);
  await reopened.say('确认');
  assert.deepEqual(calls,Array(3).fill({path:'/api/v1/workflow/repairs',key:request.key,body:JSON.stringify(request.args)}));
});
test('local calendar parser separates explicit dates from ranges and respects China timezone',()=>{assert.equal(dateFrom('今天','2026-11-24T17:00:00Z'),'2026-11-25');assert.deepEqual(hoursFrom('2026-11-25 9到11'),{start:9,end:11});assert.throws(()=>dateFrom('2026-02-30','2026-01-01'),ApiFailure);assert.equal(hoursFrom('9:30到11:00'),undefined);});
test('M2 only uses eligible catalog and does not impose M1 four-hour limit',async()=>{const {chat,writes}=fixture();await chat.say('申请整间教室 房间12 明天9到15点 用途：研讨');await chat.say('确认');assert.equal(writes[0].kind,'classroom');assert.equal(writes[0].args.purpose,'研讨');assert.equal(writes[0].args.endAt,'2026-11-25T07:00:00Z');});
test('M2 out-of-catalog room, missing qualification and invented cancellation cannot write',async()=>{const {chat,writes}=fixture();assert.match((await chat.say('申请整间教室 房间99 明天9到11点')).message,/不在本人整室候选/);await chat.say('取消我的申请');assert.equal(writes.length,0);const denied=fixture({rooms:async()=>{throw new ApiFailure('无申请资格',{status:403,code:10003});}});assert.equal((await denied.chat.say('申请整间教室 房间12 明天9到11')).error.status,403);assert.equal(denied.writes.length,0);});
test('repair collects actual title and description; assignment and evaluation use fixed public operations',async()=>{const {chat,writes}=fixture();assert.match((await chat.say('我要报修 房间12')).message,/标题和具体描述/);await chat.say('标题：灯不亮 描述：第二排照明故障');await chat.say('确认');assert.equal(writes[0].kind,'repair');await chat.say('派单工单号M3-100 给45');await chat.say('确认');assert.equal(writes[1].args.assigneeAccountId,'45');await chat.say('评价工单号M3-100 5分 评语：已修好');await chat.say('确认');assert.deepEqual(writes[2].args,{id:'M3-100',action:'evaluation',rating:5,comment:'已修好'});});
test('repair disallowed action and permission revocation remain original API decisions',async()=>{const denied=fixture({repair:async()=>({id:'M3-1',allowedActions:[]})});assert.match((await denied.chat.say('开工工单号M3-1')).message,/未开放/);assert.equal(denied.writes.length,0);const f=fixture({write:async()=>{throw new ApiFailure('权限已撤销',{status:403,code:10003});}});await f.chat.say('终审通过申请号M2-1');assert.equal((await f.chat.say('确认')).error.status,403);assert.equal(f.chat.state.pending,undefined);});
test('uncertain creation persists original payload/key and survives a new conversation; no changed write is allowed',async()=>{const f=fixture();let calls=0;f.api.write=async(kind,args,key)=>{f.writes.push({kind,args:structuredClone(args),key});if(!calls++)throw new ApiFailure('gateway',{status:502,uncertain:true});return {id:'M3-100',status:'CREATED'};};await f.chat.say('报修 房间12 标题：灯坏 描述：不亮');await f.chat.say('确认');assert.equal(f.saved.at(-1).pending.phase,'UNKNOWN');const chat=await Conversation.open({api:f.api,state:structuredClone(f.saved.at(-1)),save:async()=>{}});assert.equal((await chat.say('报修 房间99 标题：新故障 描述：另一个')).uncertain,true);await chat.say('重试');assert.equal(f.writes.length,2);assert.deepEqual(f.writes[1],f.writes[0]);});
test('journal failure before dispatch never sends a mutation; another account cannot reuse stored operations',async()=>{const f=fixture();await f.chat.say('报修 房间12 标题：灯坏 描述：不亮');f.chat.save=async()=>{throw Error('disk unavailable');};await assert.rejects(f.chat.say('确认'));assert.equal(f.writes.length,0);await assert.rejects(Conversation.open({api:f.api,state:{owner:'another-account'}}),/缺少|另一/);});
test('expired credentials during an uncertain replay do not erase the original key or authorize a new mutation',async()=>{const f=fixture();let calls=0;f.api.write=async()=>{if(!calls++)throw new ApiFailure('timeout',{uncertain:true});throw new ApiFailure('会话过期',{status:401});};await f.chat.say('报修 房间12 标题：灯坏 描述：不亮');await f.chat.say('确认');const original=structuredClone(f.chat.state.pending);assert.equal((await f.chat.say('重试')).uncertain,true);assert.deepEqual(f.chat.state.pending,original);assert.equal((await f.chat.say('取消')).uncertain,true);});
test('editing a ready draft with an invalid date invalidates both in-memory and persisted submit state',async()=>{const f=fixture();await f.chat.say('申请整间教室 房间12 明天9到11点');assert.equal(f.chat.state.pending.phase,'READY');assert.match((await f.chat.say('改成2026-02-30 9到11点')).message,/日期无效/);assert.equal(f.chat.state.pending.args,undefined);assert.equal(f.chat.state.pending.key,undefined);assert.equal(f.saved.at(-1).pending.fields.date,undefined);await f.chat.say('继续');await f.chat.say('确认');const reopened=await Conversation.open({api:f.api,state:structuredClone(f.saved.at(-1)),save:async()=>{}});await reopened.say('继续');await reopened.say('确认');assert.equal(f.writes.length,0);});
test('same numeric account id cannot replay an unknown operation on another origin or account type',async()=>{const f=fixture({write:async()=>{throw new ApiFailure('lost',{uncertain:true});}});await f.chat.say('报修 房间12 标题：灯坏 描述：不亮');await f.chat.say('确认');const state=structuredClone(f.chat.state);await assert.rejects(Conversation.open({api:{...f.api,base:'http://127.0.0.1:28281/api/v1'},state}),/另一API环境/);await assert.rejects(Conversation.open({api:{...f.api,me:async()=>({accountId:'1',accountType:'ADMIN'})},state:structuredClone(f.chat.state)}),/另一API环境/);assert.equal(f.chat.state.pending.key,state.pending.key);});
test('credential-like input is rejected before it can enter a business payload or journal',async()=>{const f=fixture();await f.chat.say('我要报修 房间12');const count=f.saved.length;assert.match((await f.chat.say('描述：Bearer synthetic-private-value')).message,/请勿/);assert.equal(f.saved.length,count);assert.equal(f.chat.state.pending.fields.description,undefined);});
