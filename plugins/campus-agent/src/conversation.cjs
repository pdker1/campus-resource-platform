const {randomUUID}=require('node:crypto');
const {ApiFailure}=require('./api.cjs');
const HELP='可以说：查明天9到11点可预约座位；预约一个座位；查历史预约；再约预约号123；申请整间教室；查我的教室申请／审批待办；报修；查我的报修／我的维修任务。写操作会先询问确认。';
const actions={'初审通过':['classroom-action','initial-approval'],'终审通过':['classroom-action','final-approval'],'驳回申请':['classroom-action','rejection'],'核对申请':['classroom-action','sync'],'派单':['repair-action','assignment'],'改派':['repair-action','assignment'],'开工':['repair-action','start'],'开始维修':['repair-action','start'],'完工':['repair-action','completion'],'验收通过':['repair-action','acceptance'],'验收报修':['repair-action','acceptance'],'核对报修':['repair-action','sync'],'评价':['repair-action','evaluation']};
const labels={seat:'个人座位预约',classroom:'整间教室申请',repair:'故障报修','classroom-action':'教室申请处理','repair-action':'维修工单处理'};
const idFrom=text=>(text.match(/\bM[23]-[A-Za-z0-9_-]+\b/i)||text.match(/(?:预约号|申请号|工单号|编号|#)\s*([A-Za-z0-9_-]+)/)||[]).slice(-1)[0];
const chinaDate=instant=>new Date(new Date(instant).getTime()+8*3600000).toISOString().slice(0,10);
function dateFrom(text,now){const exact=text.match(/\b(\d{4}-\d{2}-\d{2})\b/);if(exact){const parsed=new Date(exact[1]+'T00:00:00Z');if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==exact[1])throw new ApiFailure('日期无效，请使用真实的YYYY-MM-DD日期');return exact[1];}const delta=text.includes('大后天')?3:text.includes('后天')?2:text.includes('明天')?1:text.includes('今天')?0:null;if(delta===null)return undefined;return new Date(new Date(chinaDate(now)+'T00:00:00Z').getTime()+delta*86400000).toISOString().slice(0,10);}
function timeText(text,resourceNames=[]){
  const clockCharacters={點:'点',時:'时',鐘:'钟',兩:'两',約:'约',過:'过',後:'后'};
  let command=text.split(/用途\s*[:：]/,1)[0];
  for(const name of resourceNames){
    if(name&&command.trim()===name)return '';
    if(name)command=command.replaceAll('选'+name,' ').replaceAll('座位'+name,' ');
  }
  return command.normalize('NFKC')
    .replace(/[點時鐘兩約過後]/g,letter=>clockCharacters[letter])
    .replace(/\d{4}-\d{2}-\d{2}|大后天|后天|明天|今天/g,' ')
    .replace(/(?:预约号|申请号|工单号|编号|房间|教室|座位)\s*#?\s*(?:[A-Za-z][-A-Za-z0-9_]*\d|\d+)(?![A-Za-z0-9]|\s*(?:到|至|点|时|:))/g,' ')
    .replace(/一个|一间|一张|一下/g,' ').replace(/\s*([点时:.])\s*/g,'$1');
}
const clockToken='[0-9零〇一二两三四五六七八九十:.点时半刻分秒钟整过差多又前后]+';
const hourRange=new RegExp('(上午|下午|晚上)?\\s*('+clockToken+')\\s*(?:到|至|[-~—])\\s*('+clockToken+')');
const uncertainTime=/大概|大约|大致|差不多|左右|前后|或|还是|(?<!预)约\s*(?=[上下]午|晚上|[\d零〇一二两三四五六七八九十])/;
// After removing dates and identified resources, every remaining clock or quantity belongs to the user's time request.
const clockEvidence=/[\p{N}零〇一二两三四五六七八九十百千万半刻秒]|上午|下午|中午|凌晨|傍晚|晚上|早上|小时|分钟|[至~—]/u;
// Outside the structured fields, the suffix may finish the booking/query phrase. Other trailing text needs clarification.
const bookingSuffix=/^(?:[\s,，。！？!?;；、（）()]|之间|这段时间|开始|结束|的|请|帮我|我要|查询|查看|看看|还有|有没有|可否|能否|可以|可|预约|预订|申请|可用|空闲|空位|自习|座位|教室|整室|整间|哪些|多少|吗|呢)*$/;
function intervalEdit(text,resourceNames){
  const timing=timeText(text,resourceNames);
  if(uncertainTime.test(timing))return null;
  const range=hourRange.exec(timing);
  if(!range)return clockEvidence.test(timing)||/时间|时段|开始|结束|截止/.test(timing)?null:undefined;
  const prefix=timing.slice(0,range.index),suffix=timing.slice(range.index+range[0].length);
  if(clockEvidence.test(prefix)||!bookingSuffix.test(suffix))return null;
  const wholeHour=/^(\d{1,2})(?::00|[点时](?:整|钟|0{1,2}分|零分)?)?$/;
  const from=wholeHour.exec(range[2]),to=wholeHour.exec(range[3]);
  if(!from||!to)return null;
  let start=Number(from[1]),end=Number(to[1]);
  if((range[1]==='下午'||range[1]==='晚上')&&start<12){start+=12;if(end<12)end+=12;}
  return start<24&&end>start&&end<=24?{start,end}:null;
}
function hoursFrom(text){return intervalEdit(text)||undefined;}
function interval(fields){const day=fields.date,h=fields.hours;if(!day||!h)return null;const instant=hour=>new Date(new Date(day+'T00:00:00+08:00').getTime()+hour*3600000).toISOString().replace('.000Z','Z');return {usageDate:day,startAt:instant(h.start),endAt:instant(h.end)};}
const items=value=>Array.isArray(value)?value:value?.items||value?.records||[];
const compact=value=>{if(!value||typeof value!=='object')return value;const result={};for(const key of ['id','roomId','studyRoomId','seatId','roomName','name','seatCode','status','syncStatus','resultCode','startAt','endAt','usageDate','freeSeatCount','allowedActions','rating','title'])if(value[key]!==undefined)result[key]=value[key];return result;};
class Conversation {
  constructor({api,state={},save=async()=>{},keyFactory=randomUUID,now=()=>new Date().toISOString()}){Object.assign(this,{api,state,save,keyFactory,now});}
  static async open(options){const user=await options.api.me(),state=options.state||{};if(!user||!user.accountId||!user.accountType||!options.api.base)throw new ApiFailure('当前身份或API环境响应不完整');const binding={api:options.api.base,accountType:user.accountType,accountId:user.accountId,loginName:user.loginName||null};
    if(state.binding&&JSON.stringify(state.binding)!==JSON.stringify(binding))throw new ApiFailure('此本地会话属于另一API环境或账号，不能跨环境重放，请使用独立会话文件');
    if(!state.binding&&(state.owner||state.pending||state.last))throw new ApiFailure('旧会话缺少已验证的API环境绑定，原记录须先核对，不能猜测并自动重放');
    state.binding=binding;delete state.owner;delete state.accountType;const chat=new Conversation({...options,state});await chat.persist();return chat;}
  async persist(){await this.save(this.state);}
  reply(message,extra={}){return {message,...extra};}
  async say(raw){const message=String(raw||'').trim();if(!message||message.length>2500)return this.reply('请输入不超过2500字的业务请求。');
    if(/Bearer\s+\S+|(?:密码|token|令牌)\s*[:：]\s*\S+/i.test(message))return this.reply('请勿在对话发送密码或令牌；本人Bearer仅通过私有进程环境配置，不会把凭据写入业务内容。');
    const text=message.split(/用途\s*[:：]/,1)[0].trim();
    try {
      const pending=this.state.pending;
      if(pending?.phase==='UNKNOWN'){
        if(/^(重试|核对|重试原操作|确认重试)$/.test(message))return await this.submit();
        return this.reply('上次写入结果不明。原参数与幂等键已保留，请输入“重试”按原请求核对；不能改参数或发起另一笔写入。',{uncertain:true,pending:this.preview(pending)});
      }
      if(/^(确认|确认提交|是的|提交)$/.test(message)){
        if(pending?.phase==='READY')return await this.submit();
        if(pending)return this.reply('当前草稿信息尚未完整，请补齐上一步要求；没有发送写入请求。');
        if(this.state.last)return this.reply('上一笔已有回执；重复确认不会创建新单。',{result:this.state.last});
        return this.reply('目前没有可提交的完整请求。'+HELP);
      }
      if(/^(取消|重新开始|放弃)$/.test(message)){delete this.state.pending;await this.persist();return this.reply('已放弃本地草稿，没有调用取消业务接口。');}
      if(/取消.*(整室|整间|申请|报修|维修单)|撤回.*(申请|报修)/.test(text))return this.reply('当前公开业务未提供此取消／撤回操作，请使用已开放的查询或审批操作。');
      if(/^(帮助|help|菜单)$/.test(text))return this.reply(HELP);
      if(/^(我的身份|我是谁)$/.test(text)){const me=await this.api.me();return this.reply('已核对当前账号，权限由原服务判断。',{result:{accountId:me.accountId,accountType:me.accountType,permissions:me.permissions||[]}});}
      if(/(查|看|我的|历史).*(历史预约|预约历史)|^历史预约$/.test(text))return this.reply('本人历史预约（第一页）；“再约预约号123”复用同席，仍需新的日期时段。',{items:items(await this.api.history()).map(compact)});
      if(/^(查|查看)?我的预约$/.test(text))return this.reply('本人预约（第一页）。',{items:items(await this.api.reservations()).map(compact)});
      if(/(查|查看)?(我的教室申请|我的申请|审批待办)/.test(text))return this.reply('教室申请（第一页）；可用处理仍由服务当前授权与状态判断。',{items:items(await this.api.applications(text.includes('审批')?'review':'mine')).map(compact)});
      const repairScope=/升级待办/.test(text)?'escalated':/我的维修任务|分派给我/.test(text)?'assigned':/维修待办/.test(text)?'managed':/我的报修|报修记录/.test(text)?'mine':null;
      if(repairScope)return this.reply('维修工单（第一页），allowedActions 为服务给出的当前可用操作。',{items:items(await this.api.repairs(repairScope)).map(compact)});
      if(/^(查询|查看|查)\s*(申请|报修|预约|工单)/.test(text)&&idFrom(text)){const id=idFrom(text);const result=/申请/.test(text)?await this.api.application(id):/报修|工单/.test(text)?await this.api.repair(id):await this.api.reservation(id);return this.reply('已取得原服务的当前结果。',{result:compact(result)});}
      if(/^(可借教室|整室候选|可申请教室)$/.test(text))return this.reply('本人有资格使用的整室候选。',{items:items(await this.api.rooms('classroom')).map(compact)});
      if(/可派维修员/.test(text)){const room=text.match(/(?:房间|教室)\s*#?\s*(\d+)/)?.[1];if(!room)return this.reply('请明确教室编号，例如“房间12可派维修员”。');return this.reply('该教室可派维修员（第一页）。',{items:items(await this.api.assignees(room)).map(x=>({accountId:x.accountId,name:x.name}))});}
      let draft=this.state.pending;
      if(/订教室|预[约订]教室/.test(text)&&!/(整间|整室|一个座位|个人座位)/.test(text)&&!draft){this.state.clarifying=true;await this.persist();return this.reply('你要预约一个自习座位，还是申请整间教室？这两种业务的资格和流程不同。');}
      let kind,action;for(const [phrase,value]of Object.entries(actions))if(text.includes(phrase)){[kind,action]=value;break;}
      const rebook=/再约|再订|同席/.test(text);
      if(!kind){if(rebook)kind='seat';else if(/报修|故障上报/.test(text))kind='repair';else if(/整间|整室|申请教室/.test(text))kind='classroom';else if(/座位|自习|个人预约/.test(text))kind='seat';}
      if(kind&&(!draft||draft.kind!==kind||action&&draft.action!==action||rebook)){draft={kind,action,phase:'COLLECTING',fields:{},query:kind==='seat'&&/查|可预约|可用/.test(text)&&!/我要约|帮我约|预约一个|订一个/.test(text)};this.state.pending=draft;}
      if(!draft)return this.reply('没有识别到明确业务。'+HELP);
      const f=draft.fields;
      const needsInterval=draft.kind==='seat'||draft.kind==='classroom';
      let hours;
      if(needsInterval){
        if(/\d{4}-\d{2}-\d{2}|今天|明天|后天/.test(text))delete f.date;
        const names=[...(this.state.roomChoices||[]).map(room=>room.name),...(this.state.seatChoices||[]).map(seat=>seat.seatCode)];
        hours=intervalEdit(text,names);
        if(hours!==undefined)delete f.hours;
      }
      draft.phase='COLLECTING';delete draft.args;delete draft.key;await this.persist();
      if(rebook&&!f.rebookId){const id=idFrom(text);if(!id)return this.reply('请给出本人历史预约编号，例如“再约预约号123”。');const old=await this.api.reservation(id);f.rebookId=id;f.roomId=old.studyRoomId;f.seatId=old.seatId;f.roomName=old.roomName;f.seatCode=old.seatCode;if(!f.seatId||!f.roomId)throw new ApiFailure('历史预约缺少座位信息，不能猜测同席');}
      if(needsInterval){
        const cal=await this.api.calendar(draft.kind==='seat'?'seat':'classroom');this.state.serverTime=cal.serverTime;
        const date=dateFrom(text,this.state.serverTime||this.now());if(date)f.date=date;if(hours)f.hours=hours;
      }
      const room=text.match(/(?:房间|教室)\s*#?\s*(\d+)(?![-\d])/),seat=text.match(/座位\s*#?\s*(\d+)/);if(room)f.roomId=room[1];if(seat)f.seatId=seat[1];
      const namedRooms=(this.state.roomChoices||[]).filter(x=>x.name&&text.includes(x.name));if(!room&&namedRooms.length===1)f.roomId=namedRooms[0].id;
      const namedSeats=(this.state.seatChoices||[]).filter(x=>x.seatCode&&text.includes(x.seatCode));if(!seat&&namedSeats.length===1)f.seatId=namedSeats[0].id;
      const title=message.match(/标题\s*[:：]\s*(.+?)(?=\s*描述\s*[:：]|$)/),description=message.match(/描述\s*[:：]\s*(.+)$/);if(title)f.title=title[1].trim();if(description)f.description=description[1].trim();
      const purpose=message.match(/用途\s*[:：]\s*(.+)$/);if(purpose)f.purpose=purpose[1].trim();
      if(draft.kind.endsWith('-action')){
        const id=idFrom(text);if(id)f.id=id;
        const worker=text.match(/(?:给|维修员|执行人)\s*#?\s*(\d+)/);if(worker)f.assigneeAccountId=worker[1];
        const rating=text.match(/([1-5])\s*分/);if(rating)f.rating=Number(rating[1]);
        const comment=message.match(/(?:意见|评语|原因)\s*[:：]\s*(.+)$/);if(comment)f.comment=comment[1];
      }
      await this.persist();
      return await this.prepare(draft);
    }catch(error){if(error instanceof ApiFailure)return this.reply(`请求未完成：${error.message}`,{error:{status:error.status,code:error.code},result:error.data?compact(error.data):undefined});throw error;}
  }
  async prepare(d){const f=d.fields;let args;
    if(d.kind==='seat'||d.kind==='classroom'){
      if(!f.date||!f.hours)return this.reply('请明确新的日期及整点起止时间（北京时间），例如“明天9到11点”。没有默认日期或时段。');
      const time=interval(f);
      if(!f.roomId){if(d.kind==='seat'){const available=await this.api.availability(time);this.state.roomChoices=available.map(x=>({...x.room,freeSeatCount:x.freeSeatCount}));}else this.state.roomChoices=items(await this.api.rooms('classroom'));
        await this.persist();return this.reply(this.state.roomChoices.length?'请选择教室编号，例如“房间12”；候选仅来自本人公开查询。':'当前没有本人可用候选，请调整日期时段或核对资格；不会任选房间。',{items:this.state.roomChoices.map(compact)});}
      if(d.kind==='seat'){
        const map=await this.api.seats(f.roomId,time);const free=(map.seats||[]).filter(x=>x.availability==='FREE');this.state.seatChoices=free;await this.persist();
        if(!f.seatId)return this.reply(free.length?'请选择一个当前可用座位编号，例如“座位35”。':'该教室当前无可用座位，请调整选择。',{room:compact(map.room),items:free.map(compact)});
        if(!free.some(x=>x.id===f.seatId))return this.reply('所选座位当前不可用；请重新选择，最终以提交时原服务判断为准。',{items:free.map(compact)});
        if(d.query){d.query=false;await this.persist();return this.reply('已找到可用座位，输入“预约这个座位”后将展示提交确认。',{items:free.map(compact)});}
        args={seatId:f.seatId,...time};
      }else {const rooms=items(await this.api.rooms('classroom'));if(!rooms.some(x=>x.id===f.roomId))return this.reply('此教室不在本人整室候选中，请另选。',{items:rooms.map(compact)});args={roomId:f.roomId,startAt:time.startAt,endAt:time.endAt,purpose:f.purpose||''};}
    }else if(d.kind==='repair'){
      if(!f.roomId)return this.reply('请明确报修的房间编号，例如“房间12”。');
      if(!f.title||!f.description)return this.reply('请给出标题和具体描述，例如“标题：灯不亮 描述：第二排照明无法开启”。');
      args={roomId:f.roomId,title:f.title,description:f.description};
    }else {
      if(!f.id)return this.reply('请明确申请／工单编号；不会代选另一笔记录。');
      const record=d.kind==='repair-action'?await this.api.repair(f.id):await this.api.application(f.id);
      if(d.kind==='repair-action'&&(!Array.isArray(record.allowedActions)||!record.allowedActions.includes(d.action)))return this.reply('原服务当前未开放此操作，请核对状态、分派人与权限。',{result:compact(record)});
      args={id:f.id,action:d.action};
      if(d.action==='assignment'){if(!f.assigneeAccountId)return this.reply('请明确维修员账号编号，例如“给35”；可先查询该房间可派维修员。');args.assigneeAccountId=f.assigneeAccountId;}
      if(d.action==='evaluation'){if(!f.rating)return this.reply('请输入1到5分及可选评语。');Object.assign(args,{rating:f.rating,comment:f.comment||''});}
      if(d.kind==='classroom-action'&&d.action!=='sync')args.comment=f.comment||'';
    }
    d.args=args;d.phase='READY';d.key=this.keyFactory();await this.persist();return this.reply('请检查待提交内容，输入“确认”才调用原业务；输入“取消”只放弃草稿。',{pending:this.preview(d)});
  }
  preview(d){return {business:labels[d.kind],operation:d.action||'create',args:d.args||d.fields};}
  async submit(){const d=this.state.pending;if(!d?.args||!d.key)throw new ApiFailure('草稿尚未完整');const wasUnknown=d.phase==='UNKNOWN';d.phase='UNKNOWN';await this.persist();
    try {const value=await this.api.write(d.kind,d.args,d.key);this.state.last=compact(value);delete this.state.pending;await this.persist();return this.reply(value?.syncStatus==='PENDING'?'服务已受理，跨模块结果仍待核对；请按原编号查询。':'原服务已返回回执。',{result:compact(value)});}
    catch(error){if(!(error instanceof ApiFailure))throw error;if(error.uncertain||wasUnknown){await this.persist();return this.reply('写入结果仍待核对，原参数与幂等键已落盘。输入“重试”沿原请求核对；本次拒绝或失效的会话不能证明此前写入未发生。',{uncertain:true,error:{status:error.status,code:error.code},pending:this.preview(d)});}delete this.state.pending;this.state.last=error.data?compact(error.data):undefined;await this.persist();return this.reply('原服务拒绝此操作：'+error.message,{error:{status:error.status,code:error.code},result:error.data?compact(error.data):undefined});}
  }
}
module.exports={Conversation,HELP,dateFrom,hoursFrom,interval,compact};
