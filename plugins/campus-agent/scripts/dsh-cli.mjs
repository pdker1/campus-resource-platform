import readline from 'node:readline/promises';
import {createDshRuntime} from '../src/dsh-runtime.mjs';
import conversation from '../src/conversation.cjs';
async function main(){const runtime=await createDshRuntime(),input=readline.createInterface({input:process.stdin,output:process.stdout,terminal:Boolean(process.stdin.isTTY)});try {console.log('DSH本地工具模式；不连接模型。'+conversation.HELP);for await(const line of input){if(/^(退出|exit)$/.test(line.trim()))break;const reply=await runtime.call(line);console.log(JSON.stringify(reply,null,2).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,''));}}finally {input.close();await runtime.close();}}
main().catch(()=>{console.error('DSH会话未完成，请核对固定依赖及私有本人API环境；不会打印令牌或原始响应。');process.exitCode=1;});
