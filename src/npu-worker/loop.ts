import {parentPort} from 'node:worker_threads';
import {readFile,writeFile,mkdir,readdir,stat,rename,unlink} from 'node:fs/promises';
import {homedir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {decide} from './triage.js';
import {pressure,safeSummary,failureBackoff} from './policy.js';
const base=process.env.ASTRA_STATE_DIR||join(homedir(),'.local/state/astra-router'), stateDir=join(base,'npu'), queue=join(base,'wake/pending');
const skillsDir=join(dirname(fileURLToPath(import.meta.url)),'../skills');
let controllerBlocked=parentPort!==null;
let pendingEvent=false,notifyEvent:(()=>void)|undefined;
const abort=new AbortController();parentPort?.on('message',message=>{if(message?.type==='stop'||message?.type==='shutdown'){abort.abort();notifyEvent?.();}if(message?.type==='pressure'&&typeof message.blocked==='boolean'){controllerBlocked=message.blocked;if(!message.blocked)notifyEvent?.();}if(message?.type==='environment'){pendingEvent=true;notifyEvent?.();}}); for(const sig of ['SIGTERM','SIGINT'] as const) process.on(sig,()=>abort.abort());
const log=(event:unknown)=>console.log(JSON.stringify({at:new Date().toISOString(),...event as object}));
async function skills():Promise<string> {
  let result=''; for(const name of (await readdir(skillsDir)).sort().filter(n=>n.endsWith('.md')).slice(0,8)) {
    const file=join(skillsDir,name); if((await stat(file)).size>4096) throw new Error('skill_size_limit');
    result+=await readFile(file,'utf8'); if(result.length>1800) throw new Error('skills_total_limit');
  } return result;
}
async function memory() {const text=await readFile('/proc/meminfo','utf8'), psi=await readFile('/proc/pressure/memory','utf8').catch(()=>'unavailable');return {memKb:Number(/MemAvailable:\s+(\d+)/.exec(text)?.[1]??0),psi:Number(/some avg10=([\d.]+)/.exec(psi)?.[1]??0),psiAvailable:psi!=='unavailable'};}
async function tick(test=false) {
  if(abort.signal.aborted||controllerBlocked){log({stage:'skip',reason:'controller_pressure'});return;}
  const policy=await skills(); const mem=await memory();
  if(pressure(mem.memKb,mem.psi)) {log({stage:'skip',reason:'memory_pressure',...mem});return;}
  let event={kind:'self-test',summary:'routine healthy state'};
  if(!test) {
    const file=join(stateDir,'environment.json');
    try {if((await stat(file)).size>4096) throw new Error('environment_size_limit');const input=JSON.parse(await readFile(file,'utf8'));event={kind:safeSummary(input.kind,80),summary:safeSummary(input.summary,800)};} catch(error) {if((error as NodeJS.ErrnoException).code==='ENOENT') {log({stage:'idle',...mem});return;}throw error;}
  }
  const digest=createHash('sha256').update(JSON.stringify(event)).digest('hex');
  let state:{digest?:string,lastWake?:number,day?:string,count?:number,failureDigest?:string,failures?:number,nextAttemptAt?:number}={};
  try {state=JSON.parse(await readFile(join(stateDir,'state.json'),'utf8'));}catch{}
  if(!test&&state.digest===digest) {log({stage:'unchanged'});return;}
  if(!test&&state.failureDigest===digest&&Date.now()<(state.nextAttemptAt??0)){log({stage:'backoff',nextAttemptAt:state.nextAttemptAt});return;}
  // Recheck after file I/O: a pressure message can arrive while loading context.
  if(abort.signal.aborted||controllerBlocked){log({stage:'skip',reason:'controller_pressure'});return;}
  const started=Date.now(); let decision;
  try {decision=await decide(policy,event,abort.signal);} catch(error) {log({stage:'fallback',action:'record',reason:safeSummary((error as Error).message)});if(test)throw new Error('npu_self_test_failed');if(!test){const backoff=failureBackoff(state.failureDigest===digest?(state.failures??0):0);state.failureDigest=digest;state.failures=backoff.failures;state.nextAttemptAt=Date.now()+backoff.delayMs;await writeFile(join(stateDir,'state.tmp'),JSON.stringify(state),{mode:0o600});await rename(join(stateDir,'state.tmp'),join(stateDir,'state.json'));}return;}
  log({stage:'decision',decision,elapsedMs:Date.now()-started,rssBytes:process.memoryUsage().rss});
  const report:Record<string,unknown>={...decision,at:new Date().toISOString(),stage:'decision',elapsedMs:Date.now()-started};
  if(test){if(decision.engine==='rule-fallback')throw Error('npu_classifier_unavailable');return;}
  const day=new Date().toISOString().slice(0,10); if(state.day!==day) {state.day=day;state.count=0;}
  if(decision.action==='wake'&&process.env.ASTRA_NPU_WAKE==='true'&&Date.now()-(state.lastWake??0)>900000&&(state.count??0)<6) {
    await mkdir(queue,{recursive:true,mode:0o700});
    // Expired entries belong to the queue consumer; bound producer without deleting other requests.
    if((await readdir(queue)).filter(n=>n.endsWith('.json')).length<16) {
      const id=randomUUID(),tmp=join(queue,id+'.tmp'), now=Date.now();
      const request={id,createdAt:new Date(now).toISOString(),expiresAt:new Date(now+600000).toISOString(),reason:safeSummary(decision.reason),context:JSON.stringify(event).slice(0,1500)};await writeFile(tmp,JSON.stringify(request),{mode:0o600});await rename(tmp,join(queue,id+'.json'));parentPort?.postMessage({type:'wake',request});state.lastWake=now;state.count=(state.count??0)+1;report.stage='wake_queued';report.taskId=id;log({stage:'wake_queued',id});
    }
  }
  if(decision.action==='wake'&&report.stage==='decision')report.stage='wake_budget_or_queue_blocked';
  await writeFile(join(stateDir,'last-decision.tmp'),JSON.stringify(report),{mode:0o600});
  await rename(join(stateDir,'last-decision.tmp'),join(stateDir,'last-decision.json'));
  parentPort?.postMessage({type:'diagnostic',kind:'npu-decision',summary:decision.engine+' · '+decision.action+' · '+String(report.stage)+' · '+decision.reason});
  delete state.failureDigest;delete state.failures;delete state.nextAttemptAt;state.digest=digest; await writeFile(join(stateDir,'state.tmp'),JSON.stringify(state),{mode:0o600});await rename(join(stateDir,'state.tmp'),join(stateDir,'state.json'));
}
await mkdir(stateDir,{recursive:true,mode:0o700});parentPort?.postMessage({type:'ready',worker:'npu'});
if(process.argv.includes('--self-test')) {await tick(true);} else {
  do {try {await tick();}catch(error){log({stage:'error',reason:safeSummary((error as Error).message)});}if(process.argv.includes('--once')) break;if(pendingEvent){pendingEvent=false;continue;}await new Promise<void>(resolve=>{const timer=setTimeout(done,10000);function done(){clearTimeout(timer);notifyEvent=undefined;resolve();}notifyEvent=done;});pendingEvent=false;}while(!abort.signal.aborted);
}

parentPort?.close();
