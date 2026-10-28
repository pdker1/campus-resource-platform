import fs from 'node:fs';
const catalog=JSON.parse(fs.readFileSync(new URL('../Library-vue/src/data/fudan-libraries.json',import.meta.url),'utf8'));
const base=process.env.BRANDING_API_BASE||'http://127.0.0.1:8080';
const password=process.env.LIBRARY_ADMIN_PASSWORD;
if(!password)throw new Error('Set LIBRARY_ADMIN_PASSWORD to the current administrator password.');
let token;
async function api(path,method='GET',body){
 const response=await fetch(base+'/'+path,{method,headers:{'Content-Type':'application/json',...(token?{token}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const result=await response.json();if(result.code!==200)throw new Error(path+': '+(result.msg||'Request failed'));return result;
}
token=(await api('auth/login','POST',{username:'admin',password})).token;
try{
 const school=(await api('school')).data;
 for(const entry of catalog){
  const existing=(school.libraries||[]).find(library=>library.libraryId===entry.seedId||library.name===entry.name);
  if(existing){
   const query=new URLSearchParams({libraryId:existing.libraryId,schoolId:school.schoolId,name:existing.name,descs:entry.descs,background:entry.background,weekend:String(existing.weekend),beginTime:String(existing.beginTime).slice(0,5),endTime:String(existing.endTime).slice(0,5),tt:String(existing.tt).slice(0,5)});
   await api('library?'+query,'PUT');
   console.log('Updated image: '+entry.name);
  }else{
   await api('library','POST',{schoolId:school.schoolId,name:entry.name,descs:entry.descs,background:entry.background,weekend:true,beginTime:'08:00:00',endTime:'22:00:00',tt:'02:00:00'});
   console.log('Added library: '+entry.name);
  }
 }
 const result=(await api('school')).data.libraries;
 for(const entry of catalog){const library=result.find(item=>item.name===entry.name);if(!library||library.background!==entry.background)throw new Error('Verification failed: '+entry.name);}
 console.log('Verified all 5 libraries and their individual image assignments. Existing rooms and reservations were preserved.');
}finally{await api('auth/logout','POST');}
