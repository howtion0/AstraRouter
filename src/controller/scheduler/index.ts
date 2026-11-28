import {readFile,writeFile,rename,mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';
export interface Schedule {name:string;intervalMs:number;enabled:boolean;essential:boolean;nextAt:number}
/** One timer for all jobs. Producers only enqueue; consumers perform the work. */
export class Scheduler {
 private jobs=new Map<string,Schedule>();private timer?:NodeJS.Timeout;private enabled=true;
 private pressure=false;private failures=0;private chain=Promise.resolve();
 constructor(private path:string,private emit:(name:string)=>boolean){}
 register(name:string,intervalMs:number,essential=false){if(this.jobs.has(name)||!Number.isInteger(intervalMs)||intervalMs<1000||intervalMs>3600000)throw Error('invalid_schedule');this.jobs.set(name,{name,intervalMs,enabled:true,essential,nextAt:Date.now()+intervalMs});}
 async init(){
  try{
   const s=JSON.parse(await readFile(this.path,'utf8'));
   if(!s||typeof s.enabled!=='boolean'||!Array.isArray(s.jobs)||s.jobs.length>32)throw Error('invalid_schedule');
   const names=new Set<string>();
   for(const saved of s.jobs){
    if(!saved||typeof saved.name!=='string'||names.has(saved.name)||typeof saved.enabled!=='boolean'||!Number.isInteger(saved.intervalMs)||saved.intervalMs<1000||saved.intervalMs>3600000||!Number.isFinite(saved.nextAt)||saved.nextAt<0)throw Error('invalid_schedule');
    names.add(saved.name);
   }
   this.enabled=s.enabled;
   const now=Date.now();
   for(const j of this.jobs.values()){
    const saved=s.jobs.find((v:Schedule)=>v.name===j.name);
    if(saved&&!j.essential){j.enabled=saved.enabled;j.intervalMs=saved.intervalMs;j.nextAt=Math.min(saved.nextAt,now+j.intervalMs);}
   }
  }catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT'){this.enabled=false;this.failures++;}}
 }
 start(){this.timer??=setInterval(()=>this.tick(),1000);}
 tick(now=Date.now()){for(const j of this.jobs.values()){if(now<j.nextAt)continue;j.nextAt=now+j.intervalMs;if(!j.enabled||(!j.essential&&(!this.enabled||this.pressure)))continue;if(!this.emit(j.name))this.failures++;}}
 setPressure(value:boolean){this.pressure=value;}
 allowed(){return this.enabled&&!this.pressure;}
 status(){return {enabled:this.enabled,pressureBlocked:this.pressure,publishFailures:this.failures,jobs:[...this.jobs.values()].map(j=>({...j}))};}
 configure(input:unknown):Promise<void>{const job=this.chain.then(async()=>{if(!input||typeof input!=='object'||Array.isArray(input))throw Error('invalid_schedule');const v=input as Record<string,unknown>;if(Object.keys(v).some(k=>!['enabled','job','intervalMs'].includes(k))||typeof v.enabled!=='boolean')throw Error('invalid_schedule');const old=this.status();if(v.job!==undefined){const j=this.jobs.get(String(v.job));if(!j||j.essential)throw Error('protected_or_unknown_schedule');if(v.intervalMs!==undefined&&(!Number.isInteger(v.intervalMs)||Number(v.intervalMs)<1000||Number(v.intervalMs)>3600000))throw Error('invalid_interval');j.enabled=v.enabled;if(v.intervalMs!==undefined){j.intervalMs=Number(v.intervalMs);j.nextAt=Date.now()+j.intervalMs;}}else{if(v.intervalMs!==undefined)throw Error('job_required');this.enabled=v.enabled;}try{await mkdir(dirname(this.path),{recursive:true,mode:0o700});await writeFile(this.path+'.tmp',JSON.stringify(this.status()),{mode:0o600});await rename(this.path+'.tmp',this.path);}catch(e){this.enabled=old.enabled;this.jobs=new Map(old.jobs.map(j=>[j.name,j]));throw e;}});this.chain=job.catch(()=>{});return job;}
 stop(){clearInterval(this.timer);this.timer=undefined;}
}
