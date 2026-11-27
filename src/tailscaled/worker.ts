import { parentPort } from 'node:worker_threads';
import { readFile, access, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { templates } from './plan.js';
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
  return { userspaceCandidate, backend:'kernel-wireguard', kernel, kernelSupport:disabled ? 'disabled' : moduleAvailable ? 'available' : moduleConfigured ? 'module-missing' : 'unknown', toolsInstalled:Boolean(wgPath), ready:moduleAvailable && Boolean(wgPath), deployed:false, ipv6Supported:false };
}
if (parentPort) {
  parentPort.postMessage({ type:'ready', module:'tailscaled', backend:'kernel-wireguard', protocol:1 });
  parentPort.on('message', async (message: unknown) => {
    if (!message || typeof message !== 'object') return;
    const m = message as {type?:string; id?:string; plan?:unknown};
    if (m.type === 'shutdown') { parentPort!.postMessage({type:'shutdown',id:m.id,ok:true}); parentPort!.close(); return; }
    try {
      if (m.type === 'status') parentPort!.postMessage({type:'status',id:m.id,data:await status()});
      else if (m.type === 'templates') parentPort!.postMessage({type:'templates',id:m.id,data:templates(m.plan)});
      else parentPort!.postMessage({type:'error',id:m.id,error:'Unsupported operation'});
    } catch { parentPort!.postMessage({type:'error',id:m.id,error:'Invalid plan or status unavailable'}); }
  });
}
