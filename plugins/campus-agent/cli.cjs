const readline=require('node:readline/promises');
const {PublicApi}=require('./src/api.cjs'),{Conversation,HELP}=require('./src/conversation.cjs'),{PrivateStore}=require('./src/store.cjs');
const clean=text=>text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'');
async function main(){const api=new PublicApi({baseUrl:process.env.CAMPUS_API_BASE_URL,token:process.env.CAMPUS_API_TOKEN}),store=new PrivateStore();await store.acquire();let input;try {const chat=await Conversation.open({api,state:await store.load(),save:state=>store.save(state)});input=readline.createInterface({input:process.stdin,output:process.stdout,terminal:Boolean(process.stdin.isTTY)});console.log(HELP+' 输入“退出”结束，会话不保存令牌。');for await(const line of input){if(/^(退出|exit)$/.test(line.trim()))break;const result=await chat.say(line);console.log(clean(JSON.stringify(result,null,2)));}}finally {input?.close();await store.close();}}
if(require.main===module)main().catch(()=>{console.error('会话无法启动或持久化失败。请核对私有环境、本人会话及API状态；不会显示令牌、原始响应或堆栈。');process.exitCode=1});
module.exports={main};
