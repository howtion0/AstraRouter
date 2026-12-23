import {Worker} from 'node:worker_threads';
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {Bus} from './message-bus/index.js';
import {workerMessage,normalizeDeviceMessage} from './gateway/index.js';
import {EventLog,redact} from './event-log/index.js';
import {TaskQueue} from './task-queue/index.js';
import {Scheduler} from './scheduler/index.js';
import {Supervisor,cleanWorkerEnvironment} from './supervisor/index.js';
import {MemoryMonitor,type MemorySample} from './memory-monitor/index.js';
import {ModuleRegistry} from './module-registry/index.js';
import {ControlApi,ApiError,type ApiRequest} from './api/index.js';
import {consumeOne,persistThenApply,ResultGate} from './runtime-safety.js';

const state=process.env.ASTRA_STATE_DIR||'/var/lib/astra-router/runtime';
await mkdir(state,{recursive:true,mode:0o700});
const journal=new EventLog(join(state,'logs'));await journal.init();
const bus=new Bus(),queue=new TaskQueue(state),memory=new MemoryMonitor(),registry=new ModuleRegistry();
let exitCode=0;
let stopping=false,busy=false,cloudWorker:Worker|undefined,cloudEnabled=process.env.ASTRA_ALLOW_CLOUD==='true';
let sample:MemorySample=await memory.sample(),memoryPaused=false;
let consuming:Promise<void>|undefined;
const status=new Map<string,unknown>(),desired=new Map<string,boolean>();
const cleanEnv=cleanWorkerEnvironment(process.env);
const audit=(event:string,data:unknown={},level='info')=>journal.write({event,data,level,source:'controller'});
const atomic=async(path:string,value:unknown)=>{await writeFile(path+'.tmp',JSON.stringify(value,null,2),{mode:0o600});await rename(path+'.tmp',path);};
function emit(type:string,payload:unknown,target?:string){return bus.publish({id:randomUUID(),type,source:'controller',createdAt:new Date().toISOString(),payload,...(target?{target}:{})});}
const scheduler=new Scheduler(join(state,'scheduler.json'),name=>emit('scheduler.tick',{name},'jobs').accepted);
for(const [name,interval,essential] of [['memory',5000,true],['queue',10000,false],['snapshot',10000,true],['module-status',60000,true],['watchdog',10000,true]] as const)scheduler.register(name,interval,essential);
await scheduler.init();scheduler.setPressure(sample.level!=='normal');
const supervisor=new Supervisor({env:process.env,onMessage:(name,message)=>{
 try{const receipt=bus.publish(workerMessage(name,message));if(!receipt.accepted)audit('worker_message_rejected',{name,reason:receipt.reason},'warn');}
 catch{audit('invalid_worker_message',{name},'warn');}
},onStateChange:s=>audit('module_state',s),onCriticalFailure:failure=>{audit('critical_worker_failure',failure,'error');void shutdown(1);}});

for(const [name,entry,heap,essential,enabled] of [
 ['router','../../router/dist/server.js',24,true,true],['npu','../../npu-worker/dist/loop.js',64,false,true],
 ['tunnel','../../tailscaled/dist/worker.js',24,true,process.env.ASTRA_TUNNEL_THREAD==='true'],
 ['csi','../../csi-worker/dist/worker.js',16,false,process.env.ASTRA_CSI_THREAD==='true'],
 ['tokenhub','../../tokenhub/dist/worker.js',32,false,process.env.ASTRA_TOKENHUB_THREAD==='true'],
] as const)registry.register({name,kind:'worker',entry:new URL(entry,import.meta.url),heapMb:heap,essential,enabled,description:name+' worker',consumes:['status','shutdown'],produces:['worker.ready','worker.status','worker.diagnostic',...(name==='npu'?['worker.wake']:[])]});
try{const saved=JSON.parse(await readFile(join(state,'module-controls.json'),'utf8'));if(typeof saved.npu!=='boolean'||typeof saved.csi!=='boolean'||typeof saved.cloudEnabled!=='boolean')throw Error('invalid_controls');desired.set('npu',saved.npu);desired.set('csi',saved.csi);cloudEnabled=saved.cloudEnabled&&process.env.ASTRA_ALLOW_CLOUD==='true';}
catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT'){desired.set('npu',false);desired.set('csi',false);cloudEnabled=false;audit('invalid_controls',{},'error');}}
memoryPaused=sample.level!=='normal';
for(const m of registry.definitions()){if(!desired.has(m.name))desired.set(m.name,m.enabled);supervisor.register(m.name,{entry:m.entry!,heapMb:m.heapMb!,critical:m.essential,enabled:desired.get(m.name)&&!(m.name==='npu'&&memoryPaused)});}

// Every ingress frame is queued. Each consumer owns its mutable state.
bus.subscribe('worker-state',['worker.ready','worker.status','worker.wake'],async m=>{
 const name=m.source.replace(/^worker:/,'');const p=m.payload as {data?:unknown};
 if(m.type==='worker.ready'&&name==='npu')supervisor.send('npu',{type:'pressure',blocked:sample.level!=='normal'||stopping});
 if(m.type==='worker.ready'&&['csi','tunnel','tokenhub'].includes(name))supervisor.send(name,{type:'status',id:m.id});
 if(m.type==='worker.status')status.set(name,p.data);
 if(m.type==='worker.wake')emit('scheduler.tick',{name:'queue'},'jobs');
});
bus.subscribe('journal',['worker.ready','worker.status','worker.diagnostic','device.status','csi.summary','device.alert'],async m=>journal.write({event:m.type,source:m.source,traceId:m.id,data:m.payload}));
bus.subscribe('environment',['device.status','csi.summary','device.alert'],async m=>{
 const p=m.payload as {kind?:string;summary?:string};await mkdir(join(state,'npu'),{recursive:true,mode:0o700});
 await atomic(join(state,'npu/environment.json'),{kind:p.kind||m.type,summary:JSON.stringify(redact({source:m.source,...p})).slice(0,800)});
 supervisor.send('npu',{type:'environment'});
});
const resultWaiters=new Map<string,(value:unknown)=>void>();
bus.subscribe('cloud-results',['worker.result'],async m=>{const resolve=resultWaiters.get(m.correlationId??'');if(resolve){resultWaiters.delete(m.correlationId!);resolve(m.payload);}});
async function cloud(request:{reason:string;context:string},id:string):Promise<unknown>{
 let resolveResult!:(value:unknown)=>void;const result=new Promise<unknown>(resolve=>{resolveResult=resolve;});
 const gate=new ResultGate(resolveResult);resultWaiters.set(id,value=>gate.deliver(value));
 let worker:Worker;
 try{worker=new Worker(new URL('../../agent-worker/dist/thread.js',import.meta.url),{workerData:{request},env:cleanEnv,stdout:true,stderr:true,resourceLimits:{maxOldGenerationSizeMb:64,maxYoungGenerationSizeMb:8,stackSizeMb:2}});}
 catch(error){resultWaiters.delete(id);throw error;}
 cloudWorker=worker;
 // Credentials remain inside the isolated agent; structured reports cross the bus.
 worker.stdout.resume();worker.stderr.resume();
 const terminate=()=>{void worker.terminate().catch(()=>{audit('cloud_terminate_failed',{id},'error');void shutdown(1);});};
 const timer=setTimeout(()=>{gate.fail('timeout');terminate();},50000);
 const exited=new Promise<void>(resolve=>worker.once('exit',()=>{gate.exited();resolve();}));
 worker.on('message',raw=>{
  if(!gate.pending||gate.awaitingDelivery)return;
  try{const m=workerMessage('agent',raw);if(m.type!=='worker.result')return;m.target='cloud-results';m.correlationId=id;gate.accept(()=>bus.publish(m).accepted);if(!gate.pending)terminate();}
  catch{gate.fail('invalid_result');terminate();}
 });
 worker.on('error',()=>{if(!gate.awaitingDelivery)gate.fail('worker_error');});audit('cloud_started',{id,threadId:worker.threadId});
 try{const value=await result;await exited;return value;}finally{clearTimeout(timer);resultWaiters.delete(id);if(cloudWorker===worker)cloudWorker=undefined;}
}
function dispatchAllowed(){return !stopping&&cloudEnabled&&scheduler.allowed()&&sample.level==='normal'&&scheduler.status().jobs.some(j=>j.name==='queue'&&j.enabled);}
function consume():Promise<void>{
 if(busy||!dispatchAllowed())return Promise.resolve();busy=true;
 const operation=(async()=>{try{const id=await consumeOne(queue,dispatchAllowed,task=>cloud({reason:task.reason,context:task.context},task.id));if(id)audit('task_finished',{id});}catch{audit('queue_error',{},'error');}finally{busy=false;}})();
 consuming=operation;void operation.finally(()=>{if(consuming===operation)consuming=undefined;});return operation;
}
function runtime(){return {time:new Date().toISOString(),pid:process.pid,node:process.version,rssBytes:process.memoryUsage().rss,threads:supervisor.list().map(s=>({...s,id:s.threadId,status:status.get(s.name)})),cloudEnabled,agentBusy:busy,memory:sample,scheduler:scheduler.status(),bus:bus.stats(),logs:journal.stats(),modules:registry.describe()};}
async function checkMemory(){if(stopping)return;const previous=sample.level;sample=await memory.sample();if(stopping)return;scheduler.setPressure(sample.level!=='normal');supervisor.send('npu',{type:'pressure',blocked:sample.level!=='normal'});if(sample.level!==previous)audit('memory_level',sample,'warn');
 if(sample.actions.includes('stop_agent_npu')){memoryPaused=true;await supervisor.enable('npu',false);if(cloudWorker)await cloudWorker.terminate();audit('memory_shed',{stopped:['npu','agent'],preserved:['router','tunnel','rkllm-chat']},'warn');}
 if(sample.level==='normal'&&memoryPaused){memoryPaused=false;if(desired.get('npu'))await supervisor.enable('npu',true);audit('memory_recovered');}
}
bus.subscribe('jobs',['scheduler.tick'],async m=>{const name=(m.payload as {name:string}).name;if(name==='queue'){void consume();return;}if(name==='memory')await checkMemory();if(name==='snapshot')await atomic(join(state,'runtime.json'),runtime());if(name==='module-status')for(const name of ['csi','tunnel','tokenhub'])supervisor.send(name,{type:'status',id:m.id});if(name==='watchdog'&&process.env.NOTIFY_SOCKET)execFile('/usr/bin/systemd-notify',['WATCHDOG=1'],{timeout:2000},error=>{if(error)audit('watchdog_notify_failed',{},'warn');});});

async function execute(r:ApiRequest):Promise<unknown>{
 if(stopping)throw new ApiError('shutting_down',503);
 if(r.method==='GET'&&r.path==='/v1/status')return runtime();
 if(r.method==='GET'&&r.path==='/v1/modules')return {modules:registry.describe(),workers:supervisor.list(),desired:Object.fromEntries(desired)};
 if(r.method==='GET'&&r.path==='/v1/scheduler')return scheduler.status();
 if(r.method==='PUT'&&r.path==='/v1/scheduler'){try{await scheduler.configure(r.body);}catch{throw new ApiError('invalid_schedule');}audit('scheduler_changed',scheduler.status());return scheduler.status();}
 if(r.method==='GET'&&r.path==='/v1/tasks')return queue.list();
 if(r.method==='POST'&&r.path==='/v1/tasks'){const result=await queue.enqueue(r.body);emit('scheduler.tick',{name:'queue'},'jobs');return result;}
 if(r.method==='DELETE'&&/^\/v1\/tasks\/[a-f0-9-]{36}$/.test(r.path)){await queue.cancel(r.path.split('/').pop()!);return {cancelled:true};}
 if(r.method==='GET'&&r.path==='/v1/logs'){const n=Number(r.query.limit??100);if(!Number.isInteger(n)||n<1||n>200)throw new ApiError('invalid_limit');return journal.recent(n);}
 if(r.method==='GET'&&r.path==='/v1/memory')return sample;
 if(r.method==='GET'&&r.path==='/v1/bus')return bus.stats();
 if(r.method==='POST'&&r.path==='/v1/messages'){try{const receipt=bus.publish(normalizeDeviceMessage(r.body,'api-client'));if(!receipt.accepted)throw new ApiError('bus_busy',429);return receipt;}catch(e){if(e instanceof ApiError)throw e;throw new ApiError('invalid_device_message');}}
 if(r.method==='PUT'&&/^\/v1\/modules\/(npu|csi|cloud)$/.test(r.path)){const name=r.path.split('/').pop()!,v=r.body as {enabled?:unknown};if(!v||typeof v.enabled!=='boolean'||Object.keys(v).some(k=>k!=='enabled'))throw new ApiError('invalid_module_control');if(name==='cloud'&&v.enabled&&process.env.ASTRA_ALLOW_CLOUD!=='true')throw new ApiError('cloud_disabled_by_host',403);const next={npu:name==='npu'?v.enabled:desired.get('npu')!,csi:name==='csi'?v.enabled:desired.get('csi')!,cloudEnabled:name==='cloud'?v.enabled:cloudEnabled};await persistThenApply(next,value=>atomic(join(state,'module-controls.json'),value),value=>{desired.set('npu',value.npu);desired.set('csi',value.csi);cloudEnabled=value.cloudEnabled;});if(name==='npu'&&v.enabled&&sample.level!=='normal')memoryPaused=true;if(name!=='cloud'&&!stopping)await supervisor.enable(name,v.enabled&&!(name==='npu'&&(memoryPaused||sample.level!=='normal')));audit('module_control',{name,enabled:v.enabled});return {name,enabled:v.enabled};}
 throw new ApiError('not_found',404);
}
const rpc=new Map<string,{resolve:(v:unknown)=>void;reject:(e:unknown)=>void;timer:NodeJS.Timeout}>();
bus.subscribe('commands',['controller.command'],async m=>{const waiter=rpc.get(m.id);if(!waiter)return;try{waiter.resolve(await execute(m.payload as ApiRequest));}catch(e){waiter.reject(e);}finally{clearTimeout(waiter.timer);rpc.delete(m.id);}});
function request(r:ApiRequest):Promise<unknown>{if(stopping||rpc.size>=16)return Promise.reject(new ApiError('controller_busy',503));return new Promise((resolve,reject)=>{const id=randomUUID(),timer=setTimeout(()=>{rpc.delete(id);reject(new ApiError('command_timeout',504));},15000);rpc.set(id,{resolve,reject,timer});const receipt=bus.publish({id,type:'controller.command',source:'api',target:'commands',createdAt:new Date().toISOString(),payload:r});if(!receipt.accepted){clearTimeout(timer);rpc.delete(id);reject(new ApiError('bus_busy',429));}});}
const port=Number(process.env.ASTRA_CONTROLLER_PORT??18002);if(!Number.isInteger(port)||port<1024||port>65535)throw Error('invalid_controller_port');
const api=new ControlApi(join(state,'controller-api.token'),request,port);
async function shutdown(code:number){exitCode=Math.max(exitCode,code);if(stopping)return;stopping=true;scheduler.stop();const deadline=setTimeout(()=>process.exit(1),20000);deadline.unref();
 try{for(const w of rpc.values()){clearTimeout(w.timer);w.reject(new ApiError('shutting_down',503));}rpc.clear();const closingApi=api.close();if(cloudWorker)await cloudWorker.terminate();await supervisor.stopAll();if(consuming)await consuming;await bus.close({drain:true,timeoutMs:2000});await closingApi;audit('runtime_stopped',{code:exitCode});await journal.close();}finally{process.exit(exitCode);}}
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{void shutdown(0);});
process.on('uncaughtException',()=>{audit('uncaught_exception',{},'error');void shutdown(1);});
process.on('unhandledRejection',()=>{audit('unhandled_rejection',{},'error');void shutdown(1);});
await queue.init();await api.start();await supervisor.start();if(stopping)throw Error('startup_stopped');scheduler.start();await atomic(join(state,'runtime.json'),runtime());audit('runtime_started',{pid:process.pid,controllerPort:port,cloudEnabled});emit('scheduler.tick',{name:'queue'},'jobs');
