// Official Cordis config loader + DSH registry/native executor. No model or cloud key.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createDshRuntime} from '../src/dsh-runtime.mjs';
const directory=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),root=path.resolve(directory,'../..');
async function main(){
  const checks=[],requests=[];const server=http.createServer(async(req,res)=>{let body='';for await(const part of req)body+=part;requests.push({method:req.method,path:req.url,key:req.headers['idempotency-key']});res.setHeader('Content-Type','application/json');let data;
    if(req.url==='/api/v1/auth/me')data={accountId:'dsh-synthetic-user',accountType:'STUDENT'};
    else if(req.url==='/api/v1/student/reservation-calendar')data={serverTime:'2026-11-24T00:00:00Z'};
    else if(req.url.startsWith('/api/v1/student/room-availability'))data=[{room:{id:'12',name:'本机合成候选'},freeSeatCount:1}];
    else if(req.url.startsWith('/api/v1/student/rooms/12/seat-map'))data={room:{id:'12'},seats:[{id:'35',seatCode:'A101',availability:'FREE'}]};
    else if(req.url==='/api/v1/student/reservations'&&req.method==='POST'){assert.equal(JSON.parse(body).seatId,'35');data={id:'synthetic-reservation',status:'RESERVED'};}
    else {res.statusCode=404;res.end(JSON.stringify({code:10004,message:'synthetic route missing',data:null}));return;}
    res.end(JSON.stringify({code:0,data}));
  });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const runtime=path.join(root,'.run/campus-agent/dsh-'+Date.now());await fs.mkdir(runtime,{recursive:true});
  const old={base:process.env.CAMPUS_API_BASE_URL,token:process.env.CAMPUS_API_TOKEN};process.env.CAMPUS_API_BASE_URL=`http://127.0.0.1:${server.address().port}`;process.env.CAMPUS_API_TOKEN='synthetic-local-only-token';
  let installed,events=0;
  try {
    installed=await createDshRuntime({stateFile:path.join(runtime,'session.json')});checks.push('Official fixed Cordis loader installed the configured campus plugin and DSH tool registry');
    installed.ctx.on('tools/result',()=>{events++;});
    let seq=0;const call=async text=>{seq++;return installed.call(text);};
    assert.match((await call('我要订教室')).message,/一个自习座位.*整间教室/);assert.equal(requests.filter(x=>x.method==='POST').length,0);checks.push('Real DSH execution pipeline clarifies ambiguity without a mutation');
    await call('一个座位 明天9到11点');await call('房间12');assert.ok((await call('座位35')).pending);assert.equal(requests.filter(x=>x.method==='POST').length,0);await call('确认');await call('确认');assert.equal(requests.filter(x=>x.method==='POST').length,1);checks.push('Configured tool performs a confirmed public HTTP request once and emits native result events');
    assert.equal(events,seq);assert.ok(requests.filter(x=>x.method==='POST').every(x=>x.key));checks.push('All calls traversed tools/result; mutation carried the persisted business idempotency key');
    const text=await fs.readFile(path.join(runtime,'session.json'),'utf8');assert.ok(!text.includes(process.env.CAMPUS_API_TOKEN));checks.push('Session journal contains no Bearer or model key');
    const manifest=JSON.parse(await fs.readFile(path.join(directory,'package.json'),'utf8'));assert.equal(manifest.dsh.bundle.patch,'./cordis.patch.yml');assert.equal(manifest.engines.dsh,'0.2.2-rc.5');checks.push('Installable DSH bundle manifest and fixed SDK compatibility are present');
    console.log(JSON.stringify({passed:true,checks,scope:'Official DSH runtime with a synthetic loopback API; no LLM, database or external service called.'}));
  }finally {if(installed)await installed.close();await new Promise(resolve=>server.close(resolve));if(old.base===undefined)delete process.env.CAMPUS_API_BASE_URL;else process.env.CAMPUS_API_BASE_URL=old.base;if(old.token===undefined)delete process.env.CAMPUS_API_TOKEN;else process.env.CAMPUS_API_TOKEN=old.token;}
}
main().catch(error=>{console.error(JSON.stringify({passed:false,error:'DSH plugin verification failed; no private response or credential is logged.',reason:error.name,message:error.message}));process.exitCode=1;});
