import {mkdir,open,rename,link,unlink,lstat,opendir} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join,dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
import {parseWake,canWake,type WakeRequest,type Budget} from '../queue.js';
import {redact} from '../event-log/index.js';
export {type WakeRequest};
const idPattern=/^[a-f0-9-]{36}$/;
const filePattern=/^[a-f0-9-]{36}\.json$/;
export class TaskQueueError extends Error {constructor(message:string,public statusCode:number){super(message);this.name='TaskQueueError';}}
export interface TaskSummary {id:string;status:'pending'|'processing'|'completed'|'interrupted'|'cancelled'|'rejected';createdAt?:string;finishedAt?:string;reason?:string;result?:unknown}
async function fileNames(dir:string):Promise<string[]>{const result:string[]=[];let scanned=0;const handle=await opendir(dir);for await(const e of handle){if(++scanned>4096)break;if(filePattern.test(e.name)&&e.isFile())result.push(e.name);}return result;}
async function readJson(path:string,max=8192):Promise<unknown>{const h=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);try{const s=await h.stat();if(!s.isFile()||s.size>max)throw Error('invalid_file');const b=Buffer.alloc(s.size+1);const r=await h.read(b,0,b.length,0);if(r.bytesRead!==s.size)throw Error('file_changed');return JSON.parse(b.subarray(0,r.bytesRead).toString('utf8'));}finally{await h.close();}}
async function syncDir(dir:string){const h=await open(dir,'r');try{await h.sync();}finally{await h.close();}}
async function atomic(path:string,value:unknown,exclusive=false){
 const text=JSON.stringify(value);if(Buffer.byteLength(text)>32768)throw Error('record_too_large');
 const temp=path+'.'+randomUUID()+'.tmp';let h;
 try{h=await open(temp,'wx',0o600);await h.writeFile(text);await h.sync();await h.close();h=undefined;if(exclusive){await link(temp,path);await unlink(temp);}else await rename(temp,path);await syncDir(dirname(path));}
 finally{if(h)await h.close();await unlink(temp).catch(()=>{});}
}
export class TaskQueue {
 private pending:string;private processing:string;private results:string;private serial:Promise<unknown>=Promise.resolve();private ready=false;
 constructor(private stateDir:string){this.pending=join(stateDir,'wake/pending');this.processing=join(stateDir,'wake/processing');this.results=join(stateDir,'wake/results');}
 private lock<T>(fn:()=>Promise<T>):Promise<T>{const next=this.serial.then(fn,fn);this.serial=next.catch(()=>{});return next;}
 private check(){if(!this.ready)throw new TaskQueueError('queue_not_initialized',503);}
 private id(id:string){if(!idPattern.test(id))throw new TaskQueueError('invalid_id',400);}
 private async exists(path:string){try{await lstat(path);return true;}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return false;throw e;}}
 async init(){return this.lock(async()=>{if(this.ready)return;for(const dir of [this.pending,this.processing,this.results])await mkdir(dir,{recursive:true,mode:0o700});
  for(const name of await fileNames(this.processing)){
   const id=name.slice(0,-5);if(!(await this.exists(join(this.results,name))))await atomic(join(this.results,name),{id,status:'interrupted',retry:false,finishedAt:new Date().toISOString()},true);
   await unlink(join(this.processing,name));
  }
  await this.trim();this.ready=true;
 });}
 private async summary(id:string):Promise<TaskSummary|undefined>{
  for(const [status,dir] of [['pending',this.pending],['processing',this.processing],['completed',this.results]] as const){const path=join(dir,id+'.json');if(await this.exists(path)){
   try{const data=await readJson(path,status==='completed'?32768:8192) as Record<string,unknown>;return {id,status:status==='completed'&&['interrupted','cancelled','rejected'].includes(String(data.status))?data.status as TaskSummary['status']:status,...typeof data.createdAt==='string'?{createdAt:data.createdAt}:{},...typeof data.finishedAt==='string'?{finishedAt:data.finishedAt}:{},...typeof data.reason==='string'?{reason:String(redact(data.reason))}:{},...status==='completed'&&data.result!==undefined?{result:redact(data.result)}:{}};}
   catch{return {id,status:status==='completed'?'rejected':status};}
  }}return undefined;
 }
 async enqueue(input:unknown):Promise<{id:string;status:TaskSummary['status'];duplicate:boolean}>{return this.lock(async()=>{this.check();const raw=input as {id?:unknown}|null;if(raw&&typeof raw.id==='string'&&idPattern.test(raw.id)){const prior=await this.summary(raw.id);if(prior)return {id:raw.id,status:prior.status,duplicate:true};}let request:WakeRequest;try{request=parseWake(input);}catch(e){throw new TaskQueueError((e as Error).message,400);}
  if((await fileNames(this.pending)).length+(await fileNames(this.processing)).length>=16)throw new TaskQueueError('queue_full',429);
  if(Buffer.byteLength(JSON.stringify(request))>8192)throw new TaskQueueError('request_too_large',400);
  try{await atomic(join(this.pending,request.id+'.json'),request,true);}catch(e){if((e as NodeJS.ErrnoException).code==='EEXIST'){const found=await this.summary(request.id);return {id:request.id,status:found?.status??'pending',duplicate:true};}throw e;}
  return {id:request.id,status:'pending',duplicate:false};
 });}
 async claim():Promise<WakeRequest|undefined>{return this.lock(async()=>{this.check();if((await fileNames(this.processing)).length)return undefined;
  for(const name of (await fileNames(this.pending)).sort().slice(0,16)){
   const path=join(this.pending,name),id=name.slice(0,-5);let req:WakeRequest;
   if(await this.exists(join(this.results,name))){await unlink(path);continue;}
   try{req=parseWake(await readJson(path));if(req.id!==id)throw Error('id_mismatch');}
   catch{await atomic(join(this.results,name),{id,status:'rejected',finishedAt:new Date().toISOString(),reason:'expired_or_invalid_request'},true);await unlink(path);await this.trim();continue;}
   try{await rename(path,join(this.processing,name));await syncDir(this.pending);await syncDir(this.processing);return req;}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')continue;throw e;}
  }return undefined;
 });}
 /** Scheduler may release only before budget reservation / external execution. */
 async release(id:string):Promise<void>{return this.lock(async()=>{this.check();this.id(id);const name=id+'.json';
  if(await this.exists(join(this.results,name)))throw new TaskQueueError('task_already_finished',409);
  if(!(await this.exists(join(this.processing,name))))throw new TaskQueueError('task_not_processing',409);
  if(await this.exists(join(this.pending,name)))throw new TaskQueueError('pending_id_conflict',409);
  await rename(join(this.processing,name),join(this.pending,name));await syncDir(this.processing);await syncDir(this.pending);
 });}
 async finish(id:string,result:unknown):Promise<void>{return this.lock(async()=>{this.check();this.id(id);const name=id+'.json';if(await this.exists(join(this.results,name))){if(await this.exists(join(this.processing,name)))await unlink(join(this.processing,name));return;}
  if(!(await this.exists(join(this.processing,name))))throw new TaskQueueError('task_not_processing',409);
  let safe=redact(result);if(Buffer.byteLength(JSON.stringify(safe))>24000)safe={truncated:true};
  await atomic(join(this.results,name),{id,status:'completed',finishedAt:new Date().toISOString(),result:safe},true);await unlink(join(this.processing,name));await syncDir(this.processing);await this.trim();
 });}
 async list():Promise<TaskSummary[]>{return this.lock(async()=>{this.check();const result:TaskSummary[]=[];for(const dir of [this.pending,this.processing,this.results])for(const name of (await fileNames(dir)).sort().slice(0,dir===this.results?64:16)){const item=await this.summary(name.slice(0,-5));if(item&&!result.some(x=>x.id===item.id))result.push(item);}return result;});}
 async cancel(id:string):Promise<void>{return this.lock(async()=>{this.check();this.id(id);const name=id+'.json';if(await this.exists(join(this.processing,name)))throw new TaskQueueError('task_busy',409);if(await this.exists(join(this.results,name)))return;if(!(await this.exists(join(this.pending,name))))throw new TaskQueueError('task_not_found',404);
  await atomic(join(this.results,name),{id,status:'cancelled',finishedAt:new Date().toISOString()},true);await unlink(join(this.pending,name));await syncDir(this.pending);await this.trim();
 });}
 private async trim(){const names=await fileNames(this.results);if(names.length<=64)return;const rows=await Promise.all(names.map(async name=>({name,time:(await lstat(join(this.results,name))).mtimeMs})));for(const row of rows.sort((a,b)=>a.time-b.time||a.name.localeCompare(b.name)).slice(0,names.length-64))await unlink(join(this.results,row.name));await syncDir(this.results);}
 async reserveBudget(now=Date.now()):Promise<boolean>{return this.lock(async()=>{this.check();if(!Number.isFinite(now)||now<0)return false;const path=join(this.stateDir,'cloud-budget.json');let b:Budget={day:'',count:0,lastAt:0};
  try{b=await readJson(path,4096) as Budget;}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')return false;}
  if(!b||typeof b.day!=='string'||!(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(b.day)||b.day===''&&b.count===0&&b.lastAt===0)||!Number.isInteger(b.count)||b.count<0||b.count>6||!Number.isFinite(b.lastAt)||b.lastAt<0)return false;
  try{const day=new Date(now).toISOString().slice(0,10);if(b.day&&(new Date(b.day+'T00:00:00Z').toISOString().slice(0,10)!==b.day||b.day>day))return false;if(!canWake(b,now))return false;await atomic(path,{day,count:(b.day===day?b.count:0)+1,lastAt:now});return true;}catch{return false;}
 });}
}
