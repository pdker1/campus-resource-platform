import {defineTool} from '@deepseek-ai/dsh-tools';
import apiModule from './api.cjs';
import conversationModule from './conversation.cjs';
import storeModule from './store.cjs';
const {PublicApi}=apiModule,{Conversation}=conversationModule,{PrivateStore}=storeModule;
export const name='campus-agent';
export const inject=['tools'];
export function apply(ctx,config={}){
  const api=new PublicApi({baseUrl:config.baseUrl||process.env.CAMPUS_API_BASE_URL,token:process.env.CAMPUS_API_TOKEN});
  const store=new PrivateStore(config.stateFile);let chat,tail=Promise.resolve();
  ctx.effect(()=>()=>store.close());
  ctx.tools.register(defineTool({
    name:'campus_chat',description:'本人校园资源业务的中文多轮会话。先澄清座位/整室、资源与日期时段；写入必须用户确认。仅调用公开M1/M2/M3，不能传入URL、令牌、SQL或内部API。',
    parameters:{text:{type:'string',required:true,description:'用户本轮原话；仅在用户明确确认待提交内容后传入“确认”。'}},
    output:{schema:{type:'string'},render:(_args,value)=>[{type:'text',text:value}]},
    execute(args){const result=tail.then(async()=>{if(!chat){if(!store.release)await store.acquire();chat=await Conversation.open({api,state:await store.load(),save:state=>store.save(state)});}return JSON.stringify(await chat.say(args.text));});tail=result.catch(()=>undefined);return result;},
  }));
}
