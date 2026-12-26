const {randomUUID}=require('node:crypto');
class ApiFailure extends Error {
  constructor(message,{status,code,uncertain=false,data}={}) {super(message);Object.assign(this,{status,code,uncertain,data});}
}
const segment=value=>{if(typeof value!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(value))throw new ApiFailure('编号格式不正确');return encodeURIComponent(value);};
class PublicApi {
  constructor({baseUrl,token,fetchImpl=globalThis.fetch,timeoutMs=15000}) {
    const url=new URL(baseUrl);if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||!['','/','/api/v1','/api/v1/'].includes(url.pathname))throw Error('请配置公开API根地址，例如 http://127.0.0.1:28181/api/v1');
    if(url.protocol==='http:'&&!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('非本机API地址必须使用HTTPS');
    if(!token||/[\r\n]/.test(token))throw Error('请通过私有环境 CAMPUS_API_TOKEN 提供本人Bearer，不在对话输入密码或令牌');
    Object.assign(this,{base:url.origin+'/api/v1',token,fetchImpl,timeoutMs});
  }
  async request(method,path,{query,body,key}={}) {
    if(!/^\/(student|classroom-booking|workflow|admin\/rooms|auth\/me)(\/|\?|$)/.test(path)||path.includes('..'))throw Error('仅允许既有公开业务API');
    const url=new URL(this.base+path);for(const [name,value]of Object.entries(query||{}))if(value!==undefined)url.searchParams.set(name,String(value));
    const headers={Authorization:'Bearer '+this.token,Accept:'application/json'};if(body!==undefined)headers['Content-Type']='application/json';if(key)headers['Idempotency-Key']=key;
    let response,envelope;try {response=await this.fetchImpl(url,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(this.timeoutMs)});try {envelope=await response.json();}catch {throw new ApiFailure('响应格式不完整，请核对原操作',{status:response.status,uncertain:method!=='GET'});}}
    catch(error){if(error instanceof ApiFailure)throw error;throw new ApiFailure('网络请求未取得可靠回执',{uncertain:method!=='GET'});}
    if(!envelope||typeof envelope.code!=='number'||!Object.hasOwn(envelope,'data'))throw new ApiFailure('响应格式不完整，请核对原操作',{status:response.status,uncertain:method!=='GET'});
    if(!response.ok||envelope.code!==0)throw new ApiFailure(typeof envelope.message==='string'?envelope.message:'业务请求被拒绝',{status:response.status,code:envelope.code,data:envelope.data,uncertain:method!=='GET'&&(response.status>=500||response.status===408)});
    if(method==='POST'&&(typeof envelope.data?.id!=='string'||!envelope.data.id.trim())){
      throw new ApiFailure('写入回执缺少业务编号，请核对原操作',{status:response.status,uncertain:true});
    }
    return envelope.data;
  }
  me(){return this.request('GET','/auth/me');}
  calendar(module='seat'){return this.request('GET',module==='seat'?'/student/reservation-calendar':'/classroom-booking/calendar');}
  rooms(module='seat'){return this.request('GET',module==='seat'?'/student/rooms':'/classroom-booking/rooms');}
  availability(query){return this.request('GET','/student/room-availability',{query});}
  seats(room,query){return this.request('GET',`/student/rooms/${segment(room)}/seat-map`,{query});}
  history(){return this.request('GET','/student/reservations',{query:{scope:'HISTORY',pageNo:1,pageSize:20}});}
  reservations(){return this.request('GET','/student/reservations',{query:{pageNo:1,pageSize:20}});}
  reservation(id){return this.request('GET','/student/reservations/'+segment(id));}
  applications(scope='mine'){return this.request('GET','/workflow/classroom-applications',{query:{scope,pageNo:1,pageSize:20}});}
  application(id){return this.request('GET','/workflow/classroom-applications/'+segment(id));}
  repairs(scope='mine'){return this.request('GET','/workflow/repairs',{query:{scope,pageNo:1,pageSize:20}});}
  repair(id){return this.request('GET','/workflow/repairs/'+segment(id));}
  assignees(room){return this.request('GET',`/admin/rooms/${segment(room)}/repair-assignees`,{query:{pageNo:1,pageSize:20}});}
  write(operation,args,key=randomUUID()) {
    const {id,action,...body}=args;
    if(operation==='seat')return this.request('POST','/student/reservations',{body,key});
    if(operation==='classroom')return this.request('POST','/workflow/classroom-applications',{body,key});
    if(operation==='repair')return this.request('POST','/workflow/repairs',{body,key});
    if(operation==='classroom-action'&&['initial-approval','final-approval','rejection','sync'].includes(action))return this.request('POST',`/workflow/classroom-applications/${segment(id)}/${action}`,{body:action==='sync'?undefined:body});
    if(operation==='repair-action'&&['assignment','start','completion','acceptance','sync','evaluation'].includes(action))return this.request('POST',`/workflow/repairs/${segment(id)}/${action}`,{body:Object.keys(body).length?body:undefined});
    throw new ApiFailure('此操作没有开放的业务接口');
  }
}
module.exports={PublicApi,ApiFailure,segment};
