import { parentPort } from 'node:worker_threads';
import { readFile, access, stat, mkdir, writeFile, rename, lstat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { templates } from './plan.js';
import { UserspaceBackend, validateBackendConfig } from './backend.js';
import { join } from 'node:path';
const directory=process.env.ASTRA_TUNNEL_STATE || '/var/lib/astra-router/tunnel';
const backend=new UserspaceBackend(directory);
const managed=process.env.ASTRA_TUNNEL_MANAGED==='true';
let inFlight:Promise<void>|undefined, timer:NodeJS.Timeout|undefined, stopping=false, lastConfig='', attempts=0, retryAt=0, configurationError='';
async function reconcile() {
 if(stopping)return;
 const file=join(directory,'backend.json');
 try {
  const info=await lstat(file); if(!info.isFile()||info.isSymbolicLink()||(info.mode&0o077)!==0||info.size>8192) throw Error('config_permissions');
  const raw=await readFile(file,'utf8'), config=validateBackendConfig(JSON.parse(raw));
  if(raw!==lastConfig) {await backend.stop();lastConfig=raw;attempts=0;retryAt=0;}
  if(!config.enabled) {await backend.stop();configurationError='';return;}
  if((await backend.status()).state!=='running' && attempts<3 && Date.now()>=retryAt) {
   attempts++;retryAt=Date.now()+60000;await backend.start(config.plan);
  }
  configurationError='';
 } catch(error) {const e=error as NodeJS.ErrnoException;configurationError=e.code==='ENOENT'?'not_configured':/^[a-z_]{1,50}$/.test(e.message)?e.message:'configuration_unavailable';}
}
async function tick() {
 if(inFlight)return;
 inFlight=(async()=>{await reconcile();const data=await status();await writeFile(join(directory,'status.json.tmp'),JSON.stringify(data,null,2),{mode:0o600});await rename(join(directory,'status.json.tmp'),join(directory,'status.json'));parentPort?.postMessage({type:'status',id:'periodic',data});})().catch(()=>{}).finally(()=>{inFlight=undefined;});
 await inFlight;
}
async function shutdown(id?:string) {stopping=true;clearInterval(timer);await inFlight;await backend.stop();parentPort?.postMessage({type:'shutdown',id,ok:true});parentPort?.close();}
const exec = promisify(execFile);
export async function status() {
  const kernel = (await readFile('/proc/sys/kernel/osrelease','utf8').catch(()=>'' )).trim();
  const config = await readFile(`/usr/src/linux-headers-${kernel}/.config`,'utf8').catch(()=>'');
  const builtIn = /^CONFIG_WIREGUARD=y$/m.test(config);
  const moduleConfigured = /^CONFIG_WIREGUARD=m$/m.test(config);
  const disabled = /^# CONFIG_WIREGUARD is not set$/m.test(config);
  const wgPath = await Promise.all(['/usr/bin/wg','/usr/sbin/wg'].map(async p=>await access(p).then(()=>p,()=>null))).then(a=>a.find(Boolean));
  const moduleAvailable = builtIn || await exec('/usr/sbin/modprobe',['-n','wireguard'],{timeout:3000,maxBuffer:8192}).then(()=>true,()=>false);
  const tunDevicePresent = await stat('/dev/net/tun').then(s=>s.isCharacterDevice(),()=>false);
  const wireguardGoInstalled = await access('/usr/bin/wireguard-go').then(()=>true,()=>false);
  const userspaceCandidate = { backend:'wireguard-go', tunDevicePresent, tunConfigured:/^CONFIG_TUN=[ym]$/m.test(config), installed:wireguardGoInstalled, toolsInstalled:Boolean(wgPath), requiresKernelRebuild:false, runtimeVerified:false, deployed:false };
  const runtime=await backend.status();
  userspaceCandidate.runtimeVerified=runtime.lastHandshake>0;userspaceCandidate.deployed=runtime.state==='running';
  return { runtime, configurationError, userspaceCandidate, backend:wireguardGoInstalled?'wireguard-go':'kernel-wireguard', kernel, kernelSupport:disabled ? 'disabled' : moduleAvailable ? 'available' : moduleConfigured ? 'module-missing' : 'unknown', toolsInstalled:Boolean(wgPath), ready:Boolean(wgPath) && (moduleAvailable || (wireguardGoInstalled && tunDevicePresent)), deployed:runtime.state==='running', ipv6Supported:false };
}
if (parentPort) {
  parentPort.postMessage({ type:'ready', module:'tailscaled', backend:'wireguard-go', protocol:2 });
  parentPort.on('message', async (message: unknown) => {
    if (!message || typeof message !== 'object') return;
    const m = message as {type?:string; id?:string; plan?:unknown};
    if (m.type === 'shutdown') { await shutdown(m.id); return; }
    try {
      if (m.type === 'status') parentPort!.postMessage({type:'status',id:m.id,data:await status()});
      else if (m.type === 'templates') parentPort!.postMessage({type:'templates',id:m.id,data:templates(m.plan)});
      else parentPort!.postMessage({type:'error',id:m.id,error:'Unsupported operation'});
    } catch { parentPort!.postMessage({type:'error',id:m.id,error:'Invalid plan or status unavailable'}); }
  });
}

if(managed && parentPort) {await mkdir(directory,{recursive:true,mode:0o700});timer=setInterval(()=>void tick(),10000);void tick();}
