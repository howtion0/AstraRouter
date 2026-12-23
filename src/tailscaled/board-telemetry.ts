import { readFile, statfs } from "node:fs/promises";
import { cpus, loadavg, release, totalmem, networkInterfaces, arch } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";

const exec=promisify(execFile);
async function command(binary:string,args:string[]){
  return (await exec(binary,args,{timeout:2200,maxBuffer:48*1024})).stdout;
}
async function text(path:string){return (await readFile(path,"utf8").catch(()=>"")).replace(/\0/g,"").trim();}
function clean(value:unknown,limit=240){
  return String(value??"").replace(/sk-[A-Za-z0-9_-]+/gi,"[redacted]")
    .replace(/(bearer|password|passphrase|token|api[_-]?key|secret|private[_-]?key)\s*[:=]?\s*\S+/gi,"[redacted]")
    .replace(/[\x00-\x1f]/g," ").slice(0,limit);
}
function numeric(value:unknown){return typeof value==="number"&&Number.isFinite(value)?value:null;}
function pick(source:any,keys:string[]){return Object.fromEntries(keys.filter(k=>source?.[k]!==undefined).map(k=>[k,typeof source[k]==="string"?clean(source[k]):source[k]]));}
type Local=(path:string,method?:string,data?:unknown)=>Promise<any>;
export async function collectBoardDetails(local:Local,controllerDir:string){
  const [runtime,queue,logs,radio,neighbors,route,disk,temp,board,npuService,npuModels,config,decision,environment]=await Promise.all([
    local("status").catch(()=>null),local("tasks").catch(()=>[]),local("logs?limit=24").catch(()=>[]),
    command("/usr/sbin/iw",["dev","wlan0","info"]).catch(()=>""),command("/usr/sbin/ip",["-j","neigh","show","dev","wlan0"]).catch(()=>"[]"),
    command("/usr/sbin/ip",["-4","route","show","default"]).catch(()=>""),
    statfs("/").catch(()=>null),text("/sys/class/thermal/thermal_zone0/temp"),text("/proc/device-tree/model"),
    command("/usr/bin/systemctl",["show","rkllm-chat.service","-p","ActiveState","-p","MemoryCurrent"]).catch(()=>""),
    fetch("http://127.0.0.1:8080/api/ps",{signal:AbortSignal.timeout(1800)}).then(r=>r.ok?r.json():null).catch(()=>null),
    readFile("/var/lib/astra-router/config.json","utf8").then(JSON.parse).catch(()=>null),
    readFile(join(controllerDir,"npu","last-decision.json"),"utf8").then(JSON.parse).catch(()=>null),
    readFile(join(controllerDir,"npu","environment.json"),"utf8").then(JSON.parse).catch(()=>null),
  ]);
  const interfaces=await Promise.all(Object.entries(networkInterfaces()).filter(([name])=>["eth0","wlan0","wg-astra","usb0"].includes(name)).map(async([name,addrs])=>{
    const [state,rx,tx]=await Promise.all([text("/sys/class/net/"+name+"/operstate"),text("/sys/class/net/"+name+"/statistics/rx_bytes"),text("/sys/class/net/"+name+"/statistics/tx_bytes")]);
    return {name,state,addresses:(addrs??[]).filter(a=>a.family==="IPv4").map(a=>a.address),rxBytes:Number(rx)||0,txBytes:Number(tx)||0};
  }));
  const stationText=await command("/usr/sbin/iw",["dev","wlan0","station","dump"]).catch(()=>"");
  const stations=stationText.split(/(?=Station )/).filter(x=>x.startsWith("Station "));
  const neigh:any[]=JSON.parse(neighbors);
  const clients=stations.slice(0,20).map(s=>{
    const id=/^Station ([a-f0-9:]+)/i.exec(s)?.[1];const n=neigh.find(x=>x.lladdr===id);
    return {id:id?"设备 "+id.slice(-5).toUpperCase():"设备",address:typeof n?.dst==="string"?n.dst:"",signalDbm:Number(/signal:\s*(-?\d+)/.exec(s)?.[1])||null,rxBytes:Number(/rx bytes:\s*(\d+)/.exec(s)?.[1])||0,txBytes:Number(/tx bytes:\s*(\d+)/.exec(s)?.[1])||0};
  });
  const tasks=Array.isArray(queue)?queue.slice(0,12).map((t:any)=>({
    ...pick(t,["id","status","createdAt","finishedAt","expiresAt","reason"]),
    result:t.result?{...pick(t.result,["status","category","model","provider","httpStatus","elapsedMs","stopReason"]),message:clean(t.result.message,300),text:clean(t.result.text,1000)}:null
  })):[];
  const events=Array.isArray(logs)?logs.slice(-24).map((l:any)=>{
    const data=l?.data??{};
    return {...pick(l,["time","level","event","source","traceId"]),
      summary:clean(data.summary??data.message??data.reason??(data.name?data.name+" "+String(data.enabled??""):""),240)};
  }):[];
  const tunnel=runtime?.threads?.find((t:any)=>t.name==="tunnel")?.status?.runtime;
  const csi=runtime?.threads?.find((t:any)=>t.name==="csi")?.status;
  const native=Object.fromEntries(npuService.trim().split("\n").filter(l=>l.includes("=")).map(l=>l.split("=")));
  return {
    system:{board:clean(board),kernel:release(),architecture:arch(),cpuCount:cpus().length,load:loadavg().map(n=>Math.round(n*100)/100),memoryTotalBytes:totalmem(),
      temperatureC:temp&&Number.isFinite(Number(temp))?Number(temp)/1000:null,diskTotalBytes:disk?disk.blocks*disk.bsize:null,diskAvailableBytes:disk?disk.bavail*disk.bsize:null},
    network:{interfaces,defaultRoute:clean(route,240),ssid:clean(/\bssid (.+)/.exec(radio)?.[1]??config?.ssid,64),channel:Number(/channel (\d+)/.exec(radio)?.[1]??config?.channel)||null,
      apState:radio.includes("type AP")&&radio.includes("channel")?"running":"inactive",gateway:clean(config?.gateway,64),wan:clean(config?.wan,32),lan:clean(config?.lan,32),stationCount:stations.length,clients},
    controller:runtime?{...pick(runtime,["pid","node","rssBytes","cloudEnabled","agentBusy"]),
      workers:(runtime.threads??[]).map((t:any)=>pick(t,["name","phase","enabled","threadId","restarts","ready"])),
      scheduler:runtime.scheduler?{...pick(runtime.scheduler,["enabled","pressureBlocked","publishFailures"]),jobs:(runtime.scheduler.jobs??[]).map((j:any)=>pick(j,["name","enabled","essential","intervalMs","nextAt"]))}:null,
      memory:runtime.memory?{...pick(runtime.memory,["sampledAt","level","availableKiB","rssBytes","criticalSamples"]),cgroup:pick(runtime.memory.cgroup,["available","currentBytes","maxBytes"]),psi:pick(runtime.memory.psi,["available","someAvg10","fullAvg10"])}:null,
      bus:pick(runtime.bus,["accepted","rejected","delivered","failed","pendingDeliveries","pendingBytes"]),logs:pick(runtime.logs,["written","dropped","ioErrors","queued","fileBytes"])}:null,
    tunnel:tunnel?pick(tunnel,["backend","state","interface","handshakeRecent","lastHandshake","receivedBytes","sentBytes","rssBytes","homeForwarding"]):null,
    csiHardware:csi?{...pick(csi,["state","intelWireless","apConcurrentCsiVerified"]),phyNames:csi.phyNames??[]}:null,
    ai:{nativeStatus:clean(native.ActiveState||"unknown"),nativeMemoryBytes:Number(native.MemoryCurrent)||null,
      models:Array.isArray(npuModels?.models)?npuModels.models.slice(0,8).map((m:any)=>({name:clean(m.name??m.model,100),sizeBytes:numeric(m.size)})):[],
      decision:decision?{...pick(decision,["at","engine","action","stage","elapsedMs","confidence","runMicros","taskId"]),reason:clean(decision.reason,240)}:null,
      environment:environment?{kind:clean(environment.kind,80),summary:clean(environment.summary,240)}:null,tasks},
    events
  };
}
