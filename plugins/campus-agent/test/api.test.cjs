const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {PublicApi,ApiFailure}=require('../src/api.cjs');
test('successful writes need a usable business id for creations, replays and pending workflow actions',async()=>{
  for(const [operation,args,status] of [
    ['seat',{},201],['seat',{},200],['classroom',{},201],['repair',{},201],
    ['classroom-action',{id:'M2-1',action:'final-approval'},202],
    ['repair-action',{id:'M3-1',action:'sync'},202]
  ]){
    const reply=data=>new PublicApi({baseUrl:'http://127.0.0.1',token:'synthetic',fetchImpl:async()=>({
      ok:true,status,json:async()=>({code:0,message:'ok',data})
    })});
    for(const data of [null,[],{},'unexpected',{id:42},{id:'   '}]){
      await assert.rejects(reply(data).write(operation,args,'retained-key'),
        error=>error instanceof ApiFailure&&error.uncertain&&error.status===status,operation);
    }
    const receipt={id:args.id||'17',status:'CREATED'};
    if(status===202)receipt.syncStatus='PENDING';
    assert.deepEqual(await reply(receipt).write(operation,args,'retained-key'),receipt);
  }
});
test('only explicit public API origin receives Bearer; redirects cannot leak it',async()=>{let request;const api=new PublicApi({baseUrl:'http://127.0.0.1:9876',token:'private-test-token',fetchImpl:async(url,options)=>{request={url,options};return {ok:true,status:200,json:async()=>({code:0,data:[]})};}});await api.history();assert.equal(request.url.pathname,'/api/v1/student/reservations');assert.equal(request.url.searchParams.get('scope'),'HISTORY');assert.equal(request.options.redirect,'error');assert.equal(request.options.headers.Authorization,'Bearer private-test-token');await assert.rejects(api.request('GET','/internal/v1/anything'),/公开/);assert.throws(()=>new PublicApi({baseUrl:'http://example.com',token:'x'}),/HTTPS/);assert.throws(()=>new PublicApi({baseUrl:'https://user:secret@example.com',token:'x'}));});
test('gateway and malformed successful write responses are uncertain; explicit business denial is definite',async()=>{for(const status of [502,504,503]){const api=new PublicApi({baseUrl:'http://127.0.0.1',token:'x',fetchImpl:async()=>({ok:false,status,json:async()=>({code:10005,message:'失败',data:null})})});await assert.rejects(api.write('repair',{roomId:'1',title:'a',description:'b'},'same-key'),error=>error.uncertain&&error.status===status);}const api=new PublicApi({baseUrl:'http://127.0.0.1',token:'x',fetchImpl:async()=>({ok:true,status:201,json:async()=>{throw Error('truncated');}})});await assert.rejects(api.write('seat',{},'key'),error=>error.uncertain);const denied=new PublicApi({baseUrl:'http://127.0.0.1',token:'x',fetchImpl:async()=>({ok:false,status:403,json:async()=>({code:10003,message:'未授权',data:null})})});await assert.rejects(denied.write('repair',{},'key'),error=>!error.uncertain&&error.code===10003);});
test('real HTTP response loss simulation reuses exact key against a deduplicating recipient',async()=>{const accepted=new Map(),keys=[];const server=http.createServer(async(req,res)=>{let body='';for await(const chunk of req)body+=chunk;const key=req.headers['idempotency-key'];keys.push(key);if(!accepted.has(key)){accepted.set(key,JSON.parse(body));res.writeHead(502,{'Content-Type':'application/json'});res.end(JSON.stringify({code:10005,message:'response lost after commit',data:null}));}else{res.writeHead(201,{'Content-Type':'application/json'});res.end(JSON.stringify({code:0,data:{id:'M3-same'}}));}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));try {const api=new PublicApi({baseUrl:`http://127.0.0.1:${server.address().port}`,token:'synthetic'}),input={roomId:'12',title:'灯坏',description:'不亮'};await assert.rejects(api.write('repair',input,'retained-key'),error=>error.uncertain);assert.equal((await api.write('repair',input,'retained-key')).id,'M3-same');assert.equal(accepted.size,1);assert.deepEqual(keys,['retained-key','retained-key']);}finally {await new Promise(resolve=>server.close(resolve));}});
