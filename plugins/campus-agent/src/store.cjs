const fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto'),lockfile=require('proper-lockfile');
class PrivateStore {
  constructor(file=process.env.CAMPUS_AGENT_STATE){const directory=path.resolve(process.env.CAMPUS_AGENT_STATE_DIR||path.resolve(__dirname,'../../../.run/campus-agent'));if(!directory.split(path.sep).includes('.run'))throw Error('会话目录必须位于私有 .run 下');this.file=path.resolve(file||path.join(directory,'session.json'));if(!this.file.startsWith(directory+path.sep))throw Error('会话文件必须位于指定私有目录，不写入跟踪文件');}
  async acquire(){if(this.release)throw Error('此会话已持有锁');await fs.mkdir(path.dirname(this.file),{recursive:true});try {this.release=await lockfile.lock(this.file,{realpath:false,retries:0,stale:300000,update:10000,onCompromised:()=>{this.compromised=true;}});}catch {throw Error('此会话正由另一进程使用或锁尚未到安全恢复期；请保留原文件，不并发覆盖待核对请求');}}
  assertOwner(){if(!this.release||this.compromised)throw Error('未持有有效的会话排他锁，禁止读取或覆盖原请求');}
  async load(){this.assertOwner();try{return JSON.parse(await fs.readFile(this.file,'utf8'));}catch(error){if(error.code==='ENOENT')return {};throw Error('本地会话无法读取，先核实文件，不自动覆盖未知请求');}}
  async save(state){this.assertOwner();const temporary=this.file+'.'+randomUUID()+'.tmp';try {await fs.writeFile(temporary,JSON.stringify(state,null,2)+'\n',{mode:0o600});this.assertOwner();await fs.rename(temporary,this.file);}finally {await fs.unlink(temporary).catch(()=>{});}}
  async close(){const release=this.release;this.release=null;if(release)await release();}
}
module.exports={PrivateStore};
