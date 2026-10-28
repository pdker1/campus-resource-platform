import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

const base=process.env.TEST_BASE_URL||'http://127.0.0.1:8070/api';
const password='DepartmentTest@2026!';
const prefix='dept_'+Date.now();
let admin,checks=0;
async function api(route,{method='GET',token,body,code=200}={}) {
 const response=await fetch(base+'/'+route,{method,headers:{'Content-Type':'application/json',...(token?{token}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const data=await response.json();assert.equal(data.code,code,route+': '+JSON.stringify(data));checks++;return data;
}
async function login(username,pass=password) {return api('auth/login',{method:'POST',body:{username,password:pass}});}
try {
 assert.ok(process.env.LIBRARY_ADMIN_PASSWORD,'Load .local/env.ps1 before running this test.');
 admin=(await login('admin',process.env.LIBRARY_ADMIN_PASSWORD)).token;
 const schoolId=(await api('auth/schools')).data[0].schoolId;
 const registration={username:prefix+'a',password,name:'所属系验证学生',schoolId,department:'  计算与智能创新学院  '};
 await api('auth/register',{method:'POST',body:registration});
 let session=await login(registration.username);
 assert.equal(session.account.department,'计算与智能创新学院');
 assert.equal((await api('auth/me',{token:session.token})).data.department,'计算与智能创新学院');
 assert.equal((await api('student/profile',{token:session.token})).data.department,'计算与智能创新学院');
 await api('student/profile',{method:'PUT',token:session.token,body:{name:'所属系更新学生',department:'  数学科学学院  '}});
 assert.equal((await api('auth/me',{token:session.token})).data.department,'数学科学学院');
 await api('student/profile',{method:'PUT',token:session.token,body:{name:'旧载荷仍兼容'}});
 assert.equal((await api('auth/me',{token:session.token})).data.department,'数学科学学院');
 session=await login(registration.username);assert.equal(session.account.department,'数学科学学院');
 await api('student/profile',{method:'PUT',token:session.token,body:{name:'边界验证',department:'智能机器人与先进制造创新学院'}});
 assert.equal((await api('student/profile',{token:session.token})).data.department,'智能机器人与先进制造创新学院');
 await api('student/profile',{method:'PUT',token:session.token,body:{name:'不应保存此名',department:'不在名单中的院系'},code:400});
 await api('student/profile',{method:'PUT',token:session.token,body:{name:'不应保存此名',department:'系'.repeat(61)},code:400});
 const unchanged=(await api('student/profile',{token:session.token})).data;
 assert.equal(unchanged.department,'智能机器人与先进制造创新学院');assert.equal(unchanged.nickName,'边界验证');
 await api('auth/register',{method:'POST',body:{...registration,username:prefix+'bad',department:'系'.repeat(61)},code:400});
 await api('student/profile',{method:'PUT',token:session.token,body:{name:'清空测试',department:'   '}});
 assert.equal((await api('auth/me',{token:session.token})).data.department,'');
 await api('auth/register',{method:'POST',body:{...registration,username:prefix+'outside',department:'不在名单中的院系'},code:400});
 const legacy={username:prefix+'b',password,name:'未填写所属系',schoolId};
 await api('auth/register',{method:'POST',body:legacy});const old=await login(legacy.username);assert.equal(old.account.department,'');
 await api('admin/users',{method:'POST',token:admin,body:{username:prefix+'invalid',password,name:'不应创建',schoolId,department:'不在名单中的院系'},code:400});
 await api('admin/users',{method:'POST',token:admin,body:{username:prefix+'c',password,name:'管理员新增学生',schoolId,department:'物理学系'}});
 const managed=await login(prefix+'c');assert.equal(managed.account.department,'物理学系');
 const list=(await api('admin/users',{token:admin})).data;
 assert.equal(list.find(user=>user.userId===managed.account.userId).department,'物理学系');
 if(process.env.DB_PASSWORD && !process.env.TEST_BASE_URL) {
  assert.match(old.account.userId,/^[a-f0-9-]{36}$/i); assert.match(legacy.username,/^dept_\d+b$/);
  execFileSync('mysql.exe',['--host=127.0.0.1','--user=root','--default-character-set=utf8mb4','library_web','--execute',`UPDATE web_account SET department='历史手填院系' WHERE user_id='${old.account.userId}' AND username='${legacy.username}'`],{env:{...process.env,MYSQL_PWD:process.env.DB_PASSWORD},stdio:'pipe'});
  await api('student/profile',{method:'PUT',token:old.token,body:{name:'只修改姓名',department:'历史手填院系'}});
  assert.equal((await api('auth/me',{token:old.token})).data.department,'历史手填院系');
  await api('student/profile',{method:'PUT',token:old.token,body:{name:'已重新选择',department:'中国语言文学系'}});
  assert.equal((await api('auth/me',{token:old.token})).data.department,'中国语言文学系');
 } else console.log('SKIP: legacy storage fixture requires local default TEST_BASE_URL and DB_PASSWORD.');
 await api('student/profile',{method:'PUT',token:old.token,body:{name:'本人资料',department:'化学系',userId:managed.account.userId}});
 assert.equal((await api('auth/me',{token:managed.token})).data.department,'物理学系');
 await api('admin/users',{token:old.token,code:403});
 console.log('PASS: student department — registration, admin creation, persistence, legacy payloads, fixed options, legacy value compatibility and length limit, trim/clear and account isolation.');
} finally {
 if(admin) {
  const remaining=(await api('admin/users',{token:admin})).data.filter(user=>user.username?.startsWith(prefix));
  for(const user of remaining)await api('admin/users/'+user.userId,{method:'DELETE',token:admin});
  await api('auth/logout',{method:'POST',token:admin});
 }
}
console.log(`PASS: ${checks} department API checks; temporary accounts removed.`);
