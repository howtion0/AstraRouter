import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { validatePlan, cidr, type TunnelPlan } from './plan.js';
const run = promisify(execFile);
const IP='/usr/sbin/ip', WG='/usr/bin/wg';
async function command(file:string,args:string[]) {return (await run(file,args,{timeout:8000,maxBuffer:65536})).stdout.trim();}
export function boardAddresses(plan:TunnelPlan) {
  const base=plan.vpnSubnet.slice(0,plan.vpnSubnet.lastIndexOf('.')+1);
  return {hub:base+'1',board:base+'2',phone:base+'3'};
}
export function validateBackendConfig(input:unknown): {enabled:boolean;plan?:TunnelPlan} {
  if (!input || typeof input!=='object' || Array.isArray(input)) throw Error('invalid_backend_config');
  const v=input as Record<string,unknown>;
  if(Object.keys(v).some(k=>!['enabled','plan'].includes(k)) || typeof v.enabled!=='boolean') throw Error('invalid_backend_config');
  const plan=v.plan===undefined?undefined:validatePlan(v.plan);
  if(v.enabled && !plan) throw Error('enabled_requires_plan');
  if(plan && plan.interfaceName!=='wg-astra') throw Error('only_wg_astra_is_managed');
  return {enabled:v.enabled,plan};
}
async function publicKey(key:string) {
  const info=await lstat(key);
  if(!info.isFile() || info.isSymbolicLink() || (info.mode&0o077)!==0 || info.size>128) throw Error('private_key_permissions');
  const secret=await readFile(key,'utf8');
  if(!/^[A-Za-z0-9+/]{43}=\s*$/.test(secret)) throw Error('invalid_private_key');
  return new Promise<string>((resolve,reject)=>{
    const child=execFile(WG,['pubkey'],{timeout:3000,maxBuffer:1024},(error,stdout)=>error?reject(Error('private_key_invalid')):resolve(stdout.trim()));
    child.stdin!.end(secret);
  });
}
/** Owns only wg-astra and its foreground native child. Never changes default routes or forwarding. */
export class UserspaceBackend {
  private child?:ChildProcess;
  private plan?:TunnelPlan;
  private phase='disabled';
  private error='';
  private owned=false;
  constructor(readonly directory:string) {}
  async start(input:unknown) {
    if(this.child) throw Error('already_running');
    const config=validateBackendConfig({enabled:true,plan:input}), plan=config.plan!;
    const mem=await readFile('/proc/meminfo','utf8');
    if(Number(/MemAvailable:\s+(\d+)/.exec(mem)?.[1]??0)<1572864) throw Error('memory_pressure');
    if(await command(IP,['-j','link','show','dev',plan.interfaceName]).then(()=>true,()=>false)) throw Error('interface_already_exists');
    const range=cidr(plan.vpnSubnet);
    const addresses=JSON.parse(await command(IP,['-j','-4','addr','show'])) as {addr_info?:{local?:string;prefixlen?:number}[]}[];
    for(const item of addresses.flatMap(a=>a.addr_info??[])) {
      if(!item.local || item.prefixlen===undefined)continue;
      const value=item.local.split('.').reduce((n,x)=>((n<<8)|Number(x))>>>0,0);
      const mask=item.prefixlen===0?0:(0xffffffff<<(32-item.prefixlen))>>>0;
      if(((value&mask)>>>0)<=range.last && ((value|~mask)>>>0)>=range.first) throw Error('vpn_overlaps_local_network');
    }
    const key=join(this.directory,'board.key');
    if(await publicKey(key)!==plan.boardPublicKey) throw Error('board_public_key_mismatch');
    await command('/usr/sbin/modprobe',['tun']);
    const tun=await lstat('/dev/net/tun');if(!tun.isCharacterDevice())throw Error('tun_missing');
    this.phase='starting';this.error='';this.plan=plan;
    const child=spawn('/usr/bin/wireguard-go',['-f',plan.interfaceName],{
      env:{PATH:'/usr/sbin:/usr/bin:/sbin:/bin',GOMAXPROCS:'1',LOG_LEVEL:'error'},stdio:'ignore',
    });
    this.child=child;this.owned=true;
    child.on('error',()=>{this.error='backend_spawn_failed';this.phase='failed';});
    child.on('exit',()=>{if(this.child===child){this.child=undefined;this.phase='failed';this.error='backend_exited';}});
    try {
      let up=false;
      for(let i=0;i<30;i++) {
        if(this.phase==='failed')throw Error('backend_start_failed');
        up=await command(WG,['show',plan.interfaceName,'public-key']).then(()=>true,()=>false);
        if(up)break;await sleep(100);
      }
      if(!up)throw Error('backend_start_timeout');
      const a=boardAddresses(plan);
      await command(WG,['set',plan.interfaceName,'private-key',key,'peer',plan.hubPublicKey,'endpoint',plan.endpoint,'allowed-ips',`${a.hub}/32,${a.phone}/32`,'persistent-keepalive','25']);
      await command(IP,['addr','add',`${a.board}/32`,'dev',plan.interfaceName]);
      await command(IP,['link','set','dev',plan.interfaceName,'mtu','1280','up']);
      for(const peer of [a.hub,a.phone]) await command(IP,['route','add',`${peer}/32`,'dev',plan.interfaceName]);
      this.phase='running';
    } catch {await this.stop();this.phase='failed';this.error='configuration_failed';throw Error(this.error);}
  }
  async stop() {
    const child=this.child;this.child=undefined;
    if(child?.pid && child.exitCode===null && child.signalCode===null) {
      await new Promise<void>(resolve=>{
        const timer=setTimeout(()=>{child.kill('SIGKILL');},3000);
        child.once('exit',()=>{clearTimeout(timer);resolve();});child.kill('SIGTERM');
      });
    }
    if(this.owned && this.plan) {
      await command(IP,['link','del','dev',this.plan.interfaceName]).catch(()=>{});
      this.owned=false;
    }
    this.phase='disabled';this.plan=undefined;
  }
  async status() {
    let lastHandshake=0,receivedBytes=0,sentBytes=0,rssBytes=0;
    if(this.child?.pid && this.plan) {
      const lines=await command(WG,['show',this.plan.interfaceName,'latest-handshakes']).catch(()=>'');
      lastHandshake=Math.max(0,...lines.split('\n').map(l=>Number(l.split(/\s+/)[1])||0));
      const transfer=(await command(WG,['show',this.plan.interfaceName,'transfer']).catch(()=>'')).split(/\s+/);
      receivedBytes=Number(transfer[1])||0;sentBytes=Number(transfer[2])||0;
      const mem=await readFile(`/proc/${this.child.pid}/status`,'utf8').catch(()=>'');rssBytes=Number(/VmRSS:\s+(\d+)/.exec(mem)?.[1]??0)*1024;
    }
    return {backend:'wireguard-go',state:this.phase,error:this.error,pid:this.child?.pid??null,interface:this.plan?.interfaceName??null,lastHandshake,handshakeRecent:lastHandshake>0&&Date.now()/1000-lastHandshake<180,receivedBytes,sentBytes,rssBytes,homeForwarding:false};
  }
}
