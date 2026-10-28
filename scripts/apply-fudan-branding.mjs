// Update this local installation through its existing authenticated management APIs.
const base = process.env.BRANDING_API_BASE || 'http://127.0.0.1:8080';
const password = process.env.LIBRARY_ADMIN_PASSWORD;
if (!password) throw new Error('Set LIBRARY_ADMIN_PASSWORD to the current administrator password.');
let token;
async function request(path, method='GET', body) {
  const response = await fetch(base+'/'+path, {method,headers:{'Content-Type':'application/json',...(token?{token}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const result=await response.json();
  if(result.code!==200)throw new Error(path+': '+(result.msg||'Request failed'));
  return result;
}
function query(data) { return new URLSearchParams(Object.entries(data).filter(([,value])=>value!==undefined&&value!==null)).toString(); }
token=(await request('auth/login','POST',{username:'admin',password})).token;
try {
  const school=(await request('school')).data;
  await request('school?'+query({name:'复旦大学',descs:'复旦大学始建于1905年，坐落于上海，校训为“博学而笃志，切问而近思”。复旦大学图书馆初创于1918年，服务师生的阅读、学习与学术研究。欢迎使用图书馆座位预约系统，选择学习空间，安排专注时光。',icon:'/branding/fudan-emblem.svg'}),'PUT');
  const names={central:{name:'文科馆',descs:'复旦大学图书馆 · 文科馆，书香相伴，潜心求知。'},east:{name:'江湾馆',descs:'复旦大学图书馆 · 江湾馆（李兆基图书馆），在阅读中发现新的可能。'}};
  for(const library of school.libraries||[]) {
    if(!names[library.libraryId])continue;
    await request('library?'+query({libraryId:library.libraryId,schoolId:school.schoolId,...names[library.libraryId],weekend:library.weekend,beginTime:String(library.beginTime).slice(0,5),endTime:String(library.endTime).slice(0,5),tt:String(library.tt).slice(0,5)}),'PUT');
  }
  const notices=(await request('notification?'+query({schoolId:school.schoolId,page:0,size:100}))).data.content;
  const welcome=notices.find(item=>item.notificationId==='welcome');
  if(welcome)await request('notification?'+query({notificationId:welcome.notificationId,schoolId:school.schoolId,userId:welcome.userId,title:'欢迎使用复旦大学图书馆座位预约系统',context:'博学而笃志，切问而近思。欢迎在线选择图书馆、阅览室和预约时段，安排你的学习日程。如行程有变，请及时取消预约，共同维护安静有序的阅读环境。'}),'PUT');
  console.log('Updated Fudan school information, library names, emblem and welcome notice. Existing reservations were preserved.');
} finally { await request('auth/logout','POST'); }
