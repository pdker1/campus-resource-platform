import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {Context} from '@deepseek-ai/cordis';
import Loader from '@deepseek-ai/cordis-plugin-loader';
import {brandString} from '@deepseek-ai/dsh-brand';
import storeModule from './store.cjs';
const require=createRequire(import.meta.url);
export async function createDshRuntime({stateFile,baseUrl}={}){
  const store=new storeModule.PrivateStore(stateFile),directory=path.join(path.dirname(store.file),'dsh-runtime-'+randomUUID());await fs.mkdir(directory,{recursive:true});
  const entries=[require.resolve('@deepseek-ai/dsh-system-prompt'),require.resolve('@deepseek-ai/dsh-tools'),require.resolve('@deepseek-ai/dsh-tool-executor-native'),path.join(path.dirname(fileURLToPath(import.meta.url)),'dsh-plugin.mjs')];
  const config=entries.map((file,i)=>`- name: ${JSON.stringify(pathToFileURL(file).href)}${i===3?'\n  config:\n    stateFile: '+JSON.stringify(store.file.replaceAll('\\','/'))+(baseUrl?'\n    baseUrl: '+JSON.stringify(baseUrl):''):''}`).join('\n')+'\n';const configFile=path.join(directory,'cordis.yml');await fs.writeFile(configFile,config,{mode:0o600});
  const ctx=new Context();ctx.baseUrl=pathToFileURL(directory).href+'/';const loader=ctx.plugin(Loader);try {await loader.await();await ctx.loader.create({name:'@deepseek-ai/cordis-plugin-include',config:{path:pathToFileURL(configFile).href}});for(let n=0;n<100&&!ctx.tools?.get('campus_chat');n++)await new Promise(resolve=>setTimeout(resolve,20));if(!ctx.tools?.get('campus_chat'))throw Error('DSH插件未加载，请核对固定依赖与私有API配置');}
  catch(error){await loader.dispose();throw error;}
  return {ctx,async call(text){const batch=await ctx.tools.execute({calls:[{type:'tool-call',id:brandString('campus-'+randomUUID()),name:'campus_chat',arguments:JSON.stringify({text})}],signal:new AbortController().signal});const result=batch.results[0]?.result;if(!result||result.isError)throw Error('DSH业务工具未完成，请核对本人会话与API；原未定操作仍保留');return JSON.parse(result.content.filter(x=>x.type==='text').map(x=>x.text).join(''));},close:()=>loader.dispose()};
}
