import { readFile, lstat, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { uptime } from 'node:os';
import { request } from 'node:http';
import { csiSnapshot } from './csi-snapshot.js';
import { collectBoardDetails } from './board-telemetry.js';
import { CsiEvents } from './csi-events.js';

type Ack = {id: string; outcome: 'completed' | 'failed'};
type Task = {id: string; type: string; payload: Record<string, unknown>; expiresAt: number};
type Enrollment = {deviceId: string; address: string; cloudUrl: string; token: string};
const ID = /^[a-zA-Z0-9_-]{1,64}$/;
async function privateJson(path: string) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) || info.size > 128 * 1024) throw Error('invalid_private_file');
  return JSON.parse(await readFile(path, 'utf8'));
}
async function jsonRequest(url: string, options: {method: string; token: string; data?: unknown; localAddress?: string; timeout?: number}) {
  return new Promise<any>((resolve, reject) => {
    const data = options.data === undefined ? undefined : JSON.stringify(options.data);
    const req = request(url, {method:options.method, localAddress:options.localAddress,
      signal:AbortSignal.timeout(options.timeout ?? 4500), headers:{Authorization:'Bearer '+options.token,
        ...(data===undefined?{}:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(data)})}},
      res => {
        const chunks: Buffer[]=[]; let n=0;
        res.on('data', chunk=>{n+=chunk.length;if(n>128*1024){req.destroy(Error('response_too_large'));return;} chunks.push(chunk);});
        res.on('error',reject);
        res.on('end',()=>{if(res.statusCode!==200){reject(Error('http_error'));return;}
          try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch{reject(Error('invalid_response'));}});
      });
    req.on('error',reject);req.end(data);
  });
}
export class CloudSync {
  private nextAt=0;
  private running=false;
  private streamRunning=false;
  private localEvents=new CsiEvents();
  private streamRetryAt=0;
  private detailsAt=0;
  private details:unknown;
  private streamCursor={capture:'',source:-1,seq:0};
  private summary={state:'waiting',lastSync:null as string|null,lastError:''};
  constructor(readonly directory:string, readonly controllerDirectory='/var/lib/astra-router/runtime'){}
  status(){return {...this.summary};}
  async streamTick(){
    if(this.streamRunning||Date.now()<this.streamRetryAt)return;
    this.streamRunning=true;
    try{
      const snapshot=await csiSnapshot('/var/lib',40,42*1024,true);
      const event=this.localEvents.update(snapshot);
      if(event){
        const token=(await readFile(join(this.controllerDirectory,'controller-api.token'),'utf8')).trim();
        await jsonRequest('http://127.0.0.1:18002/v1/messages',{method:'POST',token,data:event,timeout:4000}).catch(()=>{});
      }
      if(snapshot.state!=='live'||!snapshot.captureId||snapshot.sourceId===undefined||!snapshot.frames.length)return;
      const same=this.streamCursor.capture===snapshot.captureId&&this.streamCursor.source===snapshot.sourceId;
      const frames=snapshot.frames.filter(f=>!same||f.seq>this.streamCursor.seq);
      if(!frames.length)return;
      const enrollment=await privateJson(join(this.directory,'cloud.json')) as Enrollment;
      if(enrollment.deviceId!=='rk3576'||enrollment.address!=='10.88.0.2'||enrollment.cloudUrl!=='http://10.88.0.1:18080'||!/^[a-f0-9]{64}$/.test(enrollment.token))return;
      await jsonRequest(enrollment.cloudUrl+'/v1/csi',{method:'POST',token:enrollment.token,localAddress:enrollment.address,
        timeout:3000,data:{deviceId:enrollment.deviceId,csi:{...snapshot,frames}}});
      this.streamCursor={capture:snapshot.captureId,source:snapshot.sourceId,seq:frames.at(-1)!.seq};
    }catch{this.streamRetryAt=Date.now()+2000;}
    finally{this.streamRunning=false;}
  }
  async tick(){
    if(this.running||Date.now()<this.nextAt)return;
    this.running=true;this.nextAt=Date.now()+10_000;
    try{
      const enrollment=await privateJson(join(this.directory,'cloud.json')) as Enrollment;
      if(enrollment.deviceId!=='rk3576'||enrollment.address!=='10.88.0.2'||enrollment.cloudUrl!=='http://10.88.0.1:18080'||!/^[a-f0-9]{64}$/.test(enrollment.token))throw Error('invalid_enrollment');
      const token=(await readFile(join(this.controllerDirectory,'controller-api.token'),'utf8')).trim();
      if(!/^[a-f0-9]{64}$/.test(token))throw Error('invalid_controller_token');
      const base='http://127.0.0.1:18002/v1/';
      const local=(path:string, method='GET',data?:unknown)=>jsonRequest(base+path,{method,token,data,timeout:14000});
      const bootId=(await readFile('/proc/sys/kernel/random/boot_id','utf8')).trim();
      const ledgerPath=join(this.directory,'cloud-acks.json');
      let ledger:Ack[]=[];
      try{const value=await privateJson(ledgerPath);if(!Array.isArray(value))throw Error('invalid_acknowledgements');ledger=value.filter((a:Ack)=>ID.test(a.id)&&['completed','failed'].includes(a.outcome)).slice(-64);}
      catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;}
      const persist=async()=>{await writeFile(ledgerPath+'.tmp',JSON.stringify(ledger),{mode:0o600});await rename(ledgerPath+'.tmp',ledgerPath);};
      const telemetry=async()=>{
        if(!this.details||Date.now()-this.detailsAt>=15000){this.details=await collectBoardDetails(local,this.controllerDirectory).catch(()=>null);this.detailsAt=Date.now();}
        const m=await local('modules');
        const memory=await readFile('/proc/meminfo','utf8');
        const modules:Record<string,string>={};
        for(const worker of m.workers??[])if(['router','npu','csi','tunnel','tokenhub'].includes(worker.name))modules[worker.name]=String(worker.phase).slice(0,64);
        return {version:'0.1.0',uptimeSeconds:Math.floor(uptime()),memoryAvailableBytes:Number(/MemAvailable:\s+(\d+)/.exec(memory)?.[1]??0)*1024,modules,csi:await csiSnapshot(),details:this.details??undefined};
      };
      const sync=async()=>jsonRequest(enrollment.cloudUrl+'/v1/sync',{method:'POST',token:enrollment.token,localAddress:enrollment.address,
        data:{deviceId:enrollment.deviceId,bootId,status:await telemetry(),acknowledgements:ledger}});
      const reply=await sync();
      if(reply.protocol!==1||reply.deviceId!==enrollment.deviceId||!Array.isArray(reply.tasks)||reply.tasks.length>64)throw Error('invalid_sync_response');
      this.summary={state:'online',lastSync:new Date().toISOString(),lastError:''};
      if(Number.isSafeInteger(reply.revision)&&reply.revision>0&&reply.desired&&typeof reply.desired==='object'){
        const configPath=join(this.directory,'cloud-desired.json');
        await writeFile(configPath+'.tmp',JSON.stringify({revision:reply.revision,desired:reply.desired}),{mode:0o600});await rename(configPath+'.tmp',configPath);
      }
      // One idempotent command per tick keeps the controller responsive.
      const task=(reply.tasks as Task[]).find(t=>t&&ID.test(t.id)&&t.expiresAt>Date.now()&&!ledger.some(a=>a.id===t.id));
      if(task){
        let outcome:Ack['outcome']='failed';
        try{
          if(task.type==='status.read'){await local('modules');outcome='completed';}
          else if(task.type==='module.set'&&['csi','npu','cloud'].includes(String(task.payload?.module))&&typeof task.payload.enabled==='boolean'){
            const enabled=task.payload.enabled;
            const name=String(task.payload.module);
            const result=await local('modules/'+name,'PUT',{enabled});
            if(result.name===name&&result.enabled===enabled)outcome='completed';
          } else if(task.type==='scheduler.set'&&typeof task.payload?.enabled==='boolean'){
            const result=await local('scheduler','PUT',{job:'queue',enabled:task.payload.enabled});
            if(result.jobs?.some((j:any)=>j.name==='queue'&&j.enabled===task.payload.enabled))outcome='completed';
          } else if(task.type==='agent.request'&&typeof task.payload?.text==='string'&&task.payload.text.length<=1000){
            const now=Date.now();
            const result=await local('tasks','POST',{id:task.id,createdAt:new Date(now).toISOString(),expiresAt:new Date(now+1800000).toISOString(),reason:'Web 用户请求',context:task.payload.text});
            if(result.id===task.id)outcome='completed';
          } else if(task.type==='event.test'){
            await local('messages','POST',{type:'device.alert',payload:{kind:'demo-review',summary:'明确标记的 Web 演示事件：请审阅一次模拟复杂网络异常。事件 '+task.id,severity:'critical'}});
            outcome='completed';
          }
        }catch{ /* failed is reported to the cloud, never arbitrary shell execution */ }
        ledger=[...ledger,{id:task.id,outcome}].slice(-64);await persist();
        this.detailsAt=0;await sync();
      }
    }catch(e){this.summary={...this.summary,state:'waiting',lastError:(e as NodeJS.ErrnoException).code==='ENOENT'?'not_enrolled':'sync_unavailable'};}
    finally{this.running=false;}
  }
}
