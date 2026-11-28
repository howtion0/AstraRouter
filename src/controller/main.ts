import { Worker } from 'node:worker_threads';
import { mkdir, readFile, writeFile, rename, readdir, lstat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { parseWake, canWake, type Budget } from './queue.js';

const state = process.env.ASTRA_STATE_DIR || '/var/lib/astra-router/runtime';
const pending = join(state, 'wake/pending'), processing = join(state, 'wake/processing'), results = join(state, 'wake/results');
for (const dir of [state, pending, processing, results]) await mkdir(dir, {recursive:true,mode:0o700});
const workers = new Map<string, Worker>();
const ready = new Set<string>();
const moduleStatus = new Map<string, unknown>();
let stopping = false, busy = false;
const log = (data: object) => console.log(JSON.stringify({time:new Date().toISOString(),pid:process.pid,...data}));
const cleanEnv: Record<string,string> = {};
for (const [key,value] of Object.entries(process.env)) if (value !== undefined && !/KEY|TOKEN|PASSWORD|SECRET/i.test(key)) cleanEnv[key] = value;

function start(name: string, entry: URL, heap: number, attempt = 0) {
  const worker = new Worker(entry, {env:cleanEnv,resourceLimits:{maxOldGenerationSizeMb:heap,maxYoungGenerationSizeMb:8,stackSizeMb:2}});
  workers.set(name,worker);
  worker.on('message', (message: {type?:string; data?:unknown}) => {
    if (message.type === 'ready') { ready.add(name); log({event:'thread_ready',name,threadId:worker.threadId}); }
    if (['tunnel','csi'].includes(name) && message.type === 'ready') worker.postMessage({type:'status',id:'initial'});
    if (['tunnel','csi'].includes(name) && message.type === 'status') moduleStatus.set(name,message.data);
    if (name === 'npu' && message.type === 'wake') void consume(); // Only read durable, validated queue files.
  });
  worker.on('error', () => log({event:'thread_error',name}));
  worker.on('exit', code => {
    workers.delete(name); ready.delete(name);
    if (stopping) return;
    log({event:'thread_exit',name,code,attempt});
    // A router failure may have native descendants. Restart the whole unit for cgroup cleanup.
    if (name === 'router' || name === 'tunnel' || attempt >= 3) { void shutdown(1); return; }
    setTimeout(() => { if (!stopping) start(name,entry,heap,attempt+1); },30000);
  });
}

async function atomic(path: string, value: unknown) {
  await writeFile(path+'.tmp',JSON.stringify(value,null,2),{mode:0o600}); await rename(path+'.tmp',path);
}
async function memorySafe() {
  const mem = await readFile('/proc/meminfo','utf8');
  const psi = await readFile('/proc/pressure/memory','utf8').catch(()=>'');
  return Number(/MemAvailable:\s+(\d+)/.exec(mem)?.[1] || 0) >= 1572864 && Number(/some avg10=([\d.]+)/.exec(psi)?.[1] || 0) <= 5;
}
async function cloud(request: unknown): Promise<unknown> {
  return new Promise(resolve => {
    const worker = new Worker(new URL('../../agent-worker/dist/thread.js',import.meta.url), {workerData:{request},env:cleanEnv,resourceLimits:{maxOldGenerationSizeMb:64,maxYoungGenerationSizeMb:8,stackSizeMb:2}});
    workers.set('agent',worker);
    log({event:'thread_started',name:'agent',threadId:worker.threadId});
    let result: unknown = {status:'fail',category:'worker_exit'};
    const timer = setTimeout(() => { result={status:'fail',category:'timeout'}; void worker.terminate(); },50000);
    worker.on('message', message => { if (message?.type === 'result') result=message; });
    worker.on('error', () => { result={status:'fail',category:'worker_error'}; });
    worker.on('exit', () => {clearTimeout(timer);workers.delete('agent');resolve(result);});
  });
}
async function consume() {
  if (stopping || busy) return;
  busy=true;
  try {
    // Bounded producer and periodic expiry prevent accumulation while cloud is disabled.
    const files=(await readdir(pending)).filter(n=>/^[a-f0-9-]{36}\.json$/.test(n)).sort().slice(0,16);
    for (const file of files) {
      const path=join(pending,file); let request;
      try {
        const info=await lstat(path); if (!info.isFile() || info.size>4096) throw Error('invalid_file');
        request=parseWake(JSON.parse(await readFile(path,'utf8')));
        if (file!==request.id+'.json') throw Error('id_mismatch');
      } catch {await unlink(path).catch(()=>{});log({event:'wake_rejected',file});continue;}
      if (process.env.ASTRA_ALLOW_CLOUD!=='true' || !(await memorySafe())) return;
      let budget: Budget={day:'',count:0,lastAt:0};
      try {budget=JSON.parse(await readFile(join(state,'cloud-budget.json'),'utf8'));}
      catch(error) {if ((error as NodeJS.ErrnoException).code!=='ENOENT') throw Error('invalid_budget');}
      if (!Number.isInteger(budget.count) || budget.count<0 || !Number.isFinite(budget.lastAt)) throw Error('invalid_budget');
      const now=Date.now(); if (!canWake(budget,now)) return;
      await rename(path,join(processing,file));
      const day=new Date(now).toISOString().slice(0,10);
      await atomic(join(state,'cloud-budget.json'),{day,count:(budget.day===day?budget.count:0)+1,lastAt:now});
      // Charge the budget before issuing a request. Crash recovery never automatically retries it.
      const result=await cloud({reason:request.reason,context:request.context});
      await atomic(join(results,file),{id:request.id,finishedAt:new Date().toISOString(),result});
      await unlink(join(processing,file));
      const old=(await readdir(results)).filter(n=>n.endsWith('.json'));
      if(old.length>64) {
        const sorted=await Promise.all(old.map(async name=>({name,mtime:(await lstat(join(results,name))).mtimeMs})));
        for(const item of sorted.sort((a,b)=>a.mtime-b.mtime).slice(0,old.length-64)) await unlink(join(results,item.name));
      }
      log({event:'wake_finished',id:request.id});return;
    }
  } catch {log({event:'queue_error'});} finally {busy=false;}
}
async function snapshot() {
  await atomic(join(state,'runtime.json'),{time:new Date().toISOString(),pid:process.pid,node:process.version,rssBytes:process.memoryUsage().rss,threads:[...workers].map(([name,w])=>({name,id:w.threadId,ready:ready.has(name),status:moduleStatus.get(name)})),cloudEnabled:process.env.ASTRA_ALLOW_CLOUD==='true'});
}
let timer: NodeJS.Timeout;
async function shutdown(code: number) {
  if(stopping)return;stopping=true;clearInterval(timer);
  const all=[...workers.values()];
  await Promise.all(all.map(async worker=>{
    const exit=new Promise<void>(resolve=>worker.once('exit',()=>resolve()));
    worker.postMessage({type:'shutdown'});
    const kill=setTimeout(()=>{void worker.terminate();},12000);
    await exit;clearTimeout(kill);
  }));
  process.exit(code);
}
// Leave interrupted entries as evidence; never issue an automatic duplicate billable request.
for(const file of (await readdir(processing)).filter(n=>/^[a-f0-9-]{36}\.json$/.test(n))) {
  await atomic(join(results,file),{status:'interrupted',retry:false});await unlink(join(processing,file));
}
start('router',new URL('../../router/dist/server.js',import.meta.url),24);
start('npu',new URL('../../npu-worker/dist/loop.js',import.meta.url),64);
if(process.env.ASTRA_TUNNEL_THREAD==='true') start('tunnel',new URL('../../tailscaled/dist/worker.js',import.meta.url),24);
if(process.env.ASTRA_CSI_THREAD==='true') start('csi',new URL('../../csi-worker/dist/worker.js',import.meta.url),16);
timer=setInterval(()=>{workers.get('csi')?.postMessage({type:'status',id:'periodic'});void consume();void snapshot().catch(()=>log({event:'snapshot_error'}));},60000);
void consume(); await snapshot();
for(const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>{void shutdown(0);});
log({event:'runtime_started',cloudEnabled:process.env.ASTRA_ALLOW_CLOUD==='true'});
