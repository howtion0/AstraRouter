import {mkdir,appendFile,rename,unlink,open} from 'node:fs/promises';
import {join} from 'node:path';

export const LOG_LIMITS={lineBytes:8192,queue:128,fileBytes:524288,rotations:3,recent:200} as const;
export interface LogEvent {level?:string;event:string;source?:string;traceId?:string;data?:unknown}
export interface LogRecord {time:string;level:string;event:string;source:string;traceId?:string;data?:unknown}
const sensitive=/(?:password|passwd|secret|token|api.?key|key$|authorization|credential|private.?key|cookie)/i;
export function redact(value:unknown,depth=0,seen=new WeakSet<object>()):unknown {
 if(depth>10)return '[depth limit]';
 if(typeof value==='string')return value
  .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g,'[REDACTED]')
  .replace(/\bsk-[a-zA-Z0-9_-]+/g,'[REDACTED]')
  .replace(/\bBearer\s+[^\s"',;]+/gi,'Bearer [REDACTED]')
  .replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/gi,'$1[REDACTED]@')
  .replace(/((?:api[_-]?key|token|password|secret|authorization)["']?\s*[:=]\s*)["']?[^\s,;&"']+/gi,'$1[REDACTED]')
  .slice(0,2048);
 if(value===null||typeof value==='boolean')return value;
 if(typeof value==='number')return Number.isFinite(value)?value:null;
 if(typeof value!=='object')return String(value).slice(0,128);
 if(seen.has(value))return '[circular]';seen.add(value);
 if(Array.isArray(value))return value.slice(0,64).map(v=>redact(v,depth+1,seen));
 const out:Record<string,unknown>=Object.create(null);
 for(const key of Object.keys(value).slice(0,64)) {
  // Never invoke accessors supplied by callers.
  const descriptor=Object.getOwnPropertyDescriptor(value,key);
  out[key.slice(0,128)]=sensitive.test(key)?'[REDACTED]':descriptor&&'value' in descriptor?redact(descriptor.value,depth+1,seen):'[accessor]';
 }
 return out;
}
function record(input:LogEvent,time=new Date().toISOString()):LogRecord {
 const clean=redact(input) as Record<string,unknown>;
 const r:LogRecord={time,level:['debug','info','warn','error'].includes(String(clean.level))?String(clean.level):'info',event:String(clean.event??'unknown').slice(0,160),source:String(clean.source??'controller').slice(0,80)};
 if(clean.traceId!==undefined)r.traceId=String(clean.traceId).slice(0,100);
 if(clean.data!==undefined)r.data=clean.data;
 if(Buffer.byteLength(JSON.stringify(r))+1>LOG_LIMITS.lineBytes)r.data={truncated:true};
 return r;
}
export class EventLog {
 private readonly path:string;private queue:string[]=[];private running?:Promise<void>;private initialization?:Promise<void>;private bytes=0;private closed=false;private available=false;
 private counts={written:0,dropped:0,ioErrors:0};
 constructor(private directory:string){this.path=join(directory,'events.jsonl');}
 async init():Promise<void>{
  this.initialization??=(async()=>{try{await mkdir(this.directory,{recursive:true,mode:0o700});const file=await open(this.path,'a',0o600);try{this.bytes=(await file.stat()).size;}finally{await file.close();}this.available=true;}catch{this.counts.ioErrors++;}})();
  await this.initialization;
 }
 write(event:LogEvent):void {
  if(this.closed||this.queue.length>=LOG_LIMITS.queue){this.counts.dropped++;return;}
  try{this.queue.push(JSON.stringify(record(event))+'\n');}catch{this.counts.dropped++;return;}
  if(!this.running)this.pump();
 }
 private pump(){this.running=this.drain().finally(()=>{this.running=undefined;if(this.queue.length)this.pump();});}
 private async rotate(){
  await unlink(this.path+'.'+LOG_LIMITS.rotations).catch(e=>{if(e.code!=='ENOENT')throw e;});
  for(let i=LOG_LIMITS.rotations-1;i>=0;i--)await rename(this.path+(i?'.'+i:''),this.path+'.'+(i+1)).catch(e=>{if(e.code!=='ENOENT')throw e;});
  this.bytes=0;
 }
 private async drain(){
  await this.init();
  while(this.queue.length){const line=this.queue.shift()!;if(!this.available){this.counts.dropped++;continue;}
   try{const size=Buffer.byteLength(line);if(this.bytes+size>LOG_LIMITS.fileBytes)await this.rotate();await appendFile(this.path,line,{mode:0o600});this.bytes+=size;this.counts.written++;}
   catch{this.counts.ioErrors++;this.counts.dropped++;}
  }
 }
 async recent(limit=100):Promise<LogRecord[]> {
  const count=Math.max(0,Math.min(LOG_LIMITS.recent,Number.isFinite(limit)?Math.floor(limit):100));if(!count)return [];
  if(this.running)await this.running;
  const records:LogRecord[]=[];
  for(let i=LOG_LIMITS.rotations;i>=0;i--){
   try{const h=await open(this.path+(i?'.'+i:''),'r');let text='';try{const n=Math.min((await h.stat()).size,LOG_LIMITS.fileBytes);const buffer=Buffer.alloc(n);const r=await h.read(buffer,0,n,0);text=buffer.subarray(0,r.bytesRead).toString('utf8');}finally{await h.close();}
    for(const line of text.split('\n'))if(line&&Buffer.byteLength(line)<=LOG_LIMITS.lineBytes){try{const raw=JSON.parse(line);if(raw&&typeof raw.event==='string'&&typeof raw.time==='string'){records.push(record(raw,new Date(raw.time).toISOString()));if(records.length>count)records.shift();}}catch{/* Skip malformed/truncated lines. */}}
   }catch{/* Missing/unreadable logs must not break the API. */}
  }
  return records;
 }
 stats(){return {...this.counts,queued:this.queue.length,fileBytes:this.bytes,closed:this.closed};}
 async close(){this.closed=true;while(this.running)await this.running;}
}
