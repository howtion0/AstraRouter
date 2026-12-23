// An activity indicator, not a static-person or room occupancy classifier.
export function createActivityDetector() {
  let key=null,lastSeq=0,baseline=null,threshold=null,lastActivity=0,positiveWindows=0;
  const quantile=(values,q)=>{const sorted=[...values].sort((a,b)=>a-b);return sorted[Math.floor((sorted.length-1)*q)];};
  function reset(nextKey,seq,now){
    key=nextKey;lastSeq=seq;baseline={started:now,scores:[]};threshold=null;lastActivity=0;positiveWindows=0;
  }
  function update(csi,streaming,now=Date.now()){
    const latest=csi?.frames?.at(-1);
    if(!streaming||!latest||!csi?.captureId||!Number.isFinite(csi.sourceId)){
      key=null;baseline=null;threshold=null;lastActivity=0;positiveWindows=0;
      return {state:"waiting",title:"等待实时数据",detail:"CSI 未连续采集，暂无法判断人员活动。"};
    }
    const nextKey=csi.captureId+"/"+csi.sourceId;
    if(nextKey!==key||latest.seq<lastSeq)reset(nextKey,latest.seq,now);
    const fresh=csi.frames.filter(f=>f.seq>lastSeq&&Number.isFinite(f.score)&&f.score>=0);
    lastSeq=Math.max(lastSeq,latest.seq);
    if(baseline){
      baseline.scores.push(...fresh.map(f=>f.score));
      if(baseline.scores.length>512)baseline.scores=baseline.scores.slice(-512);
      if(baseline.scores.length>=30&&now-baseline.started>=12000){
        threshold=Math.max(.001,quantile(baseline.scores,.95)*1.35);
        baseline=null;
      }else{
        const progress=Math.min(99,Math.floor(100*Math.min((now-baseline.started)/12000,baseline.scores.length/30)));
        return {state:"calibrating",title:"正在校准",detail:"保持环境静止、信号终端固定 · "+progress+"%"};
      }
    }
    const window=csi.frames.filter(f=>Number.isFinite(f.score)&&f.score>=0&&latest.elapsed-f.elapsed<=1.2);
    if(fresh.length&&window.length>=8){
      const scores=window.map(f=>f.score),metric=quantile(scores,.75);
      const above=scores.filter(v=>v>threshold).length;
      positiveWindows=metric>threshold&&above>=3?positiveWindows+1:0;
      if(positiveWindows>=2)lastActivity=now;
    }
    const active=lastActivity>0&&now-lastActivity<=2000;
    return active?{state:"activity",title:"疑似有人活动",detail:"连续信道变化超过静止阈值 · 活动提示保留 2 秒"}:
      {state:"quiet",title:"暂未检测到活动",detail:"信号相对稳定 · 静止人员仍可能存在"};
  }
  return {update,recalibrate:()=>{key=null;},reset:()=>{key=null;baseline=null;threshold=null;lastActivity=0;positiveWindows=0;}};
}

if (typeof document !== "undefined") {
const $ = id => document.getElementById(id);
let mode = "login";
let loggedIn = false;
let csiEvents=null, latestStream=null;
async function api(path, payload) {
  const res = await fetch("./api/" + path, payload === undefined ? {} : {
    method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) {const error=Error(data.error || "请求失败");error.status=res.status;throw error;}
  return data;
}
function show(data) {
  loggedIn = Boolean(data);
  $("auth").hidden = Boolean(data);
  $("dashboard").hidden = !data;
  $("logout").hidden = !data;
  if (!data) {if(csiEvents)csiEvents.close();csiEvents=null;latestStream=null;return;}
  $("welcome").textContent = "你好，" + data.username;
  $("bind-form").hidden = Boolean(data.device);
  $("device").hidden = !data.device;
  $("csi-panel").hidden = !data.device;
  if (data.device) {
    $("device-id").textContent = data.device.id;
    $("device-status").textContent = data.device.online ? "● 在线" : "○ 离线";
    $("device-status").classList.toggle("offline",!data.device.online);
    $("device-time").textContent = data.device.lastSeen ? "最近在线 " + new Date(data.device.lastSeen).toLocaleString() : "等待设备连接";
    const {csi, ...telemetry} = data.device.status || {};
    $("telemetry").textContent = JSON.stringify(telemetry, null, 2);
    openCsiStream();
    if(!latestStream||Date.now()-latestStream.receivedAt>=3000)renderCsi(csi,data.device.online);
    for (const id of ["csi-on","csi-off","probe","agent-send","event-test"]) $(id).disabled = !data.device.online;
    for(const button of document.querySelectorAll("[data-module],[data-scheduler]"))button.disabled=!data.device.online;
    renderDashboard(data.device);
    const command = data.device.commands?.at(-1);
    $("command-status").textContent = command ? "最近命令 · " + ({pending:"等待板端执行",completed:"已执行",failed:"执行失败",expired:"已过期"}[command.outcome] || command.outcome) : "";
  }
}
function setMode(next) {
  mode = next;
  $("login-tab").classList.toggle("active", mode === "login");
  $("register-tab").classList.toggle("active", mode === "register");
  $("submit").textContent = mode === "login" ? "登录" : "创建账号";
  $("auth-form").password.autocomplete = mode === "login" ? "current-password" : "new-password";
  $("message").textContent = "";
}
$("login-tab").onclick = () => setMode("login");
$("register-tab").onclick = () => setMode("register");
async function handle(operation) {
  $("message").textContent = "";
  try { await operation(); } catch (e) { $("message").textContent = e.message; }
}
$("auth-form").onsubmit = e => {
  e.preventDefault();
  const values = Object.fromEntries(new FormData(e.target));
  $("submit").disabled = true;
  handle(async () => { show(await api(mode, values)); e.target.reset(); }).finally(() => $("submit").disabled = false);
};
$("bind-form").onsubmit = e => {
  e.preventDefault();
  handle(async () => { show(await api("bind", Object.fromEntries(new FormData(e.target)))); e.target.reset(); });
};
$("logout").onclick = () => handle(async () => { await api("logout", {}); show(null); });
$("refresh").onclick = () => handle(async () => show(await api("session")));
api("session").then(show).catch(() => show(null));

async function control(payload) {
  await handle(async () => { await api("control", payload); show(await api("session")); });
}
$("csi-on").onclick = () => control({action:"module.set",module:"csi",enabled:true});
$("csi-off").onclick = () => control({action:"module.set",module:"csi",enabled:false});
$("probe").onclick = () => control({action:"status.read"});
for(const button of document.querySelectorAll("[data-module]"))button.onclick=()=>control({action:"module.set",module:button.dataset.module,enabled:button.dataset.enabled==="true"});
for(const button of document.querySelectorAll("[data-scheduler]"))button.onclick=()=>control({action:"scheduler.set",enabled:button.dataset.scheduler==="true"});
$("event-test").onclick=()=>control({action:"event.test"});
$("agent-form").onsubmit=e=>{
  e.preventDefault();
  const value=$("agent-input").value.trim();
  if(!value)return;
  $("agent-send").disabled=true;
  handle(async()=>{await api("control",{action:"agent.request",text:value});$("agent-input").value="";$("message").textContent="已提交板端任务";show(await api("session"));}).finally(()=>$("agent-send").disabled=false);
};
$("log-filter").onchange=()=>renderEvents(lastEvents);
setInterval(()=>{if(loggedIn)api("session").then(show).catch(e=>{if(e.status===401)show(null);});},5000);
setInterval(()=>{if(loggedIn&&latestStream&&Date.now()-latestStream.receivedAt>=3000)showActivity(null,false);},500);

const numberOrDash=x=>Number.isFinite(x)?x:"—";
const fmtSize=x=>{
  if(!Number.isFinite(x)||x<0)return "—";
  if(x>=1024**3)return (x/1024**3).toFixed(2)+" GiB";
  if(x>=1024**2)return (x/1024**2).toFixed(1)+" MiB";
  if(x>=1024)return (x/1024).toFixed(1)+" KiB";
  return x+" B";
};
const fmtDate=x=>x&&Number.isFinite(new Date(x).getTime())?new Date(x).toLocaleString():"—";
const yes=x=>typeof x==="boolean"?(x?"开启":"关闭"):"—";
const phase=x=>({running:"运行中",disabled:"停用",stopped:"已停止",starting:"启动中",active:"运行中",inactive:"未运行",failed:"故障",online:"在线",waiting:"等待"}[x]||x||"—");
const outcome=x=>({completed:"已完成",pending:"等待执行",processing:"处理中",failed:"执行失败",cancelled:"已取消",expired:"已过期",interrupted:"中断"}[x]||x||"—");
const actionName=x=>({ignore:"忽略",record:"记录",wake:"唤醒 Pi Agent"}[x]||x||"—");
let lastEvents=[];
function node(tag,txt,className){const el=document.createElement(tag);if(txt!==undefined)el.textContent=String(txt);if(className)el.className=className;return el;}
function kv(id,values){
  const target=$(id);target.replaceChildren();
  for(const [k,v] of values){target.append(node("dt",k),node("dd",v??"—"));}
}
function table(id,headers,rows){
  const target=$(id);target.replaceChildren();
  if(!rows.length){target.append(node("p","暂无数据","empty"));return;}
  const t=node("table"),head=node("thead"),tr=node("tr"),body=node("tbody");
  for(const h of headers)tr.append(node("th",h));head.append(tr);
  for(const row of rows){const r=node("tr");for(const v of row)r.append(node("td",v??"—"));body.append(r);}
  t.append(head,body);target.append(t);
}
function renderEvents(events){
  lastEvents=events||[];
  const target=$("event-list"),filter=$("log-filter").value;target.replaceChildren();
  const selected=lastEvents.filter(e=>filter==="all"||e.level===filter).slice().reverse();
  if(!selected.length){target.append(node("p","暂无匹配日志","empty"));return;}
  for(const e of selected){
    const row=node("div",undefined,"event-entry"),time=node("time",e.time?new Date(e.time).toLocaleTimeString():"—");
    const src=node("div",undefined,"event-source");src.append(node("span",String(e.level||"info").toUpperCase(),"level "+(e.level||"info")),node("div",e.source||""));
    const content=node("div",undefined,"event-content");content.append(node("strong",e.event||"事件"),node("p",e.summary||""));
    row.append(time,src,content);target.append(row);
  }
}
function renderDashboard(device){
  const status=device.status||{},d=status.details||{},sys=d.system||{},net=d.network||{},ctrl=d.controller||{},t=d.tunnel||{},ai=d.ai||{};
  const seconds=status.uptimeSeconds;
  $("overview-uptime").textContent=Number.isFinite(seconds)?Math.floor(seconds/3600)+"h "+Math.floor(seconds%3600/60)+"m":"—";
  $("overview-board").textContent=sys.board||"LubanCat / RK3576";
  $("overview-memory").textContent=fmtSize(status.memoryAvailableBytes);
  $("overview-mem-total").textContent="总内存 "+fmtSize(sys.memoryTotalBytes);
  $("overview-temp").textContent=Number.isFinite(sys.temperatureC)?sys.temperatureC.toFixed(1)+" °C":"—";
  $("overview-cpu").textContent=(sys.cpuCount||"—")+" 核 · "+(sys.architecture||"—");
  $("overview-disk").textContent=fmtSize(sys.diskAvailableBytes);
  $("overview-load").textContent="负载 "+(sys.load?.join(" / ")||"—")+" · "+(sys.kernel||"");
  $("wg-status").textContent=t.handshakeRecent?"● 隧道在线":"握手状态未知";
  kv("ap-details",[["SSID",net.ssid],["状态",phase(net.apState)],["信道",net.channel],["默认网关",net.gateway],["WAN 接口",net.wan],["LAN 接口",net.lan],["已关联设备",numberOrDash(net.stationCount)],["上游路由",net.defaultRoute]]);
  kv("wg-details",[["接口",t.interface],["后端",t.backend],["握手",t.handshakeRecent?"近期成功":"—"],["上次握手",t.lastHandshake?fmtDate(t.lastHandshake*1000):"—"],["接收",fmtSize(t.receivedBytes)],["发送",fmtSize(t.sentBytes)],["进程内存",fmtSize(t.rssBytes)],["家庭子网转发",yes(t.homeForwarding)]]);
  table("network-table",["接口","状态","IPv4","RX","TX"],(net.interfaces||[]).map(i=>[i.name,i.state,(i.addresses||[]).join(", "),fmtSize(i.rxBytes),fmtSize(i.txBytes)]));
  table("client-table",["终端","内网 IP","RSSI","RX","TX"],(net.clients||[]).map(i=>[i.id,i.address||"—",i.signalDbm!=null?i.signalDbm+" dBm":"—",fmtSize(i.rxBytes),fmtSize(i.txBytes)]));
  const models=ai.models||[];
  kv("npu-details",[["RKLLM 服务",phase(ai.nativeStatus)],["RKLLM 当前模型",models[0]?.name||"—"],["模型大小",fmtSize(models[0]?.sizeBytes)],["服务内存",fmtSize(ai.nativeMemoryBytes)],["NPU Worker",phase(status.modules?.npu)]]);
  const decision=ai.decision;
  $("npu-decision").textContent=decision?[({"rknn-npu":"RKNN 硬件推理","rkllm":"RKLLM 语言模型","rule-fallback":"规则兜底"}[decision.engine]||decision.engine||"本地决策"),actionName(decision.action),decision.stage||"",decision.confidence!=null?"置信度 "+(decision.confidence*100).toFixed(1)+"%":"",decision.runMicros!=null?"NPU "+decision.runMicros+" µs":"",decision.reason||"",fmtDate(decision.at)].filter(Boolean).join(" · "):"等待本地小模型决策记录";
  $("agent-state").textContent=ctrl.agentBusy?"● 正在推理":ctrl.cloudEnabled?"可按需唤醒":"已暂停";
  kv("agent-details",[["云端调用",yes(ctrl.cloudEnabled)],["当前工作",ctrl.agentBusy?"推理中":"空闲"],["待执行任务",numberOrDash((ai.tasks||[]).filter(t=>["pending","processing"].includes(t.status)).length)]]);
  $("environment-state").textContent=ai.environment?[ai.environment.kind,ai.environment.summary].join(" · "):"等待环境事件";
  const list=$("task-list");list.replaceChildren();
  if(!(ai.tasks||[]).length)list.append(node("p","暂无任务或模型回复","empty"));
  for(const task of ai.tasks||[]){
    const entry=node("article",undefined,"report-entry");const result=task.result||{};
    entry.append(node("strong",outcome(task.status)+" · "+(task.reason||task.id?.slice(0,8)||"任务")),node("time",fmtDate(task.finishedAt||task.createdAt)));
    if(result.text)entry.append(node("p",result.text));
    if(result.message)entry.append(node("p",result.message));
    if(result.model||result.httpStatus)entry.append(node("p",String(result.model||"")+" · HTTP "+(result.httpStatus??"—")+" · "+(result.elapsedMs??"—")+" ms"));
    list.append(entry);
  }
  $("controller-pid").textContent=numberOrDash(ctrl.pid);
  $("controller-rss").textContent=fmtSize(ctrl.rssBytes);
  $("controller-bus").textContent=numberOrDash(ctrl.bus?.delivered);
  $("controller-pressure").textContent=({normal:"正常",warning:"警告",critical:"严重"}[ctrl.memory?.level]||ctrl.memory?.level||"—");
  table("worker-table",["功能","线程","状态","开关","重启"],(ctrl.workers||Object.entries(status.modules||{}).map(([name,phase])=>({name,phase}))).map(w=>[w.name,w.threadId??"—",phase(w.phase),yes(w.enabled),w.restarts??"—"]));
  table("scheduler-table",["任务","周期","启用","下次执行"],(ctrl.scheduler?.jobs||[]).map(j=>[j.name,j.intervalMs/1000+" 秒",yes(j.enabled),fmtDate(j.nextAt)]));
  table("command-table",["命令","参数","状态"],(device.commands||[]).slice().reverse().map(c=>[c.type,c.type==="agent.request"?"用户问题":JSON.stringify(c.payload),outcome(c.outcome)]));
  renderEvents(d.events);
}

function openCsiStream(){
  if(csiEvents)return;
  csiEvents=new EventSource("./api/csi-stream");
  csiEvents.addEventListener("csi",event=>{
    try{latestStream=JSON.parse(event.data);renderCsi(latestStream,true);}catch{/* ignore malformed event */}
  });
  csiEvents.addEventListener("waiting",()=>{latestStream=null;showActivity(null,false);$("csi-mode").textContent="等待实时帧";});
  csiEvents.onerror=()=>{latestStream=null;showActivity(null,false);$("csi-mode").textContent="正在恢复实时连接";};
}
function surface(id) {
  const canvas=$(id), scale=Math.min(window.devicePixelRatio||1,2);
  const width=Math.max(240,canvas.clientWidth), height=Math.max(120,canvas.clientHeight);
  canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
  const ctx=canvas.getContext("2d");ctx.scale(scale,scale);
  ctx.fillStyle="#091824";ctx.fillRect(0,0,width,height);
  return {ctx,width,height};
}
function emptyPlot(id) {
  const {ctx,width,height}=surface(id);ctx.fillStyle="#819bac";ctx.font="12px sans-serif";ctx.textAlign="center";ctx.fillText("等待真实 CSI 数据",width/2,height/2);
}
function linePlot(id, series, maxValue) {
  const {ctx,width,height}=surface(id),pad=12,w=width-pad*2,h=height-pad*2;
  ctx.strokeStyle="#243e50";ctx.lineWidth=1;
  for(let i=0;i<=4;i++){const y=pad+h*i/4;ctx.beginPath();ctx.moveTo(pad,y);ctx.lineTo(width-pad,y);ctx.stroke();}
  const max=Math.max(maxValue,0.0001);
  for(const {values,color,alpha} of series) {
    ctx.globalAlpha=alpha;ctx.strokeStyle=color;ctx.lineWidth=1.3;ctx.beginPath();
    let started=false;
    values.forEach((v,i)=>{
      if(v===null||!Number.isFinite(v)){started=false;return;}
      const x=pad+w*i/Math.max(1,values.length-1),y=pad+h*(1-v/max);
      if(started)ctx.lineTo(x,y);else{ctx.moveTo(x,y);started=true;}
    });ctx.stroke();
  }
  ctx.globalAlpha=1;
}
const activityDetector=createActivityDetector();
$("csi-calibrate").onclick=()=>{
  activityDetector.recalibrate();
  $("presence-card").dataset.state="calibrating";
  $("presence-title").textContent="正在校准";
  $("csi-detection").textContent="保持环境静止、信号终端固定。";
};
function showActivity(csi,streaming){
  const value=activityDetector.update(csi,streaming);
  $("presence-card").dataset.state=value.state;
  $("presence-title").textContent=value.title;
  $("csi-detection").textContent=value.detail;
}
function renderCsi(csi,online) {
  const frames=csi?.frames||[],last=frames.at(-1);
  const streaming=online&&csi?.state==="live"&&Number.isFinite(csi.receivedAt)&&Date.now()-csi.receivedAt<3000;
  const live=streaming||(online&&csi?.state==="live"&&Date.now()-Date.parse(csi.capturedAt)<15000);
  $("csi-calibrate").disabled=!streaming;
  showActivity(csi,streaming);
  $("csi-mode").textContent=streaming?"● 实时帧流":live?"● 实时抽样":last?"历史采集快照":"等待采集";
  $("csi-count").textContent=csi?.frameCount?.toLocaleString()||"—";
  $("csi-fps").textContent=live?csi.fps+" fps":"—";
  $("csi-score").textContent=last?.score!=null?last.score.toFixed(3):"—";
  $("csi-time").textContent=csi?.capturedAt?"采集文件更新时间 "+new Date(csi.capturedAt).toLocaleString():"暂无 CSI 样本";
  if(!last){["csi-wave","csi-heat","csi-motion"].forEach(emptyPlot);return;}
  const colors=["#79dbde","#b6a3ff","#ffbd73","#d0e7ac"];
  const series=frames.flatMap((f,i)=>f.amplitudes.map((v,j)=>({values:v,color:colors[j%4],alpha:i===frames.length-1?1:.16})));
  const max=Math.max(1,...series.flatMap(s=>s.values));
  linePlot("csi-wave",series,max);
  const {ctx,width,height}=surface("csi-heat");
  const rows=frames.flatMap(f=>f.amplitudes),cols=last.amplitudes[0].length;
  const logs=rows.flatMap(row=>row.map(v=>Math.log1p(v)));
  const lo=Math.min(...logs),hi=Math.max(...logs),cw=width/cols,rh=height/rows.length;
  rows.forEach((row,y)=>row.forEach((v,x)=>{
    const q=(Math.log1p(v)-lo)/Math.max(.001,hi-lo);
    ctx.fillStyle=`hsl(${222-180*q} 78% ${16+42*q}%)`;
    ctx.fillRect(x*cw,y*rh,Math.ceil(cw),Math.ceil(rh));
  }));
  const scores=frames.map(f=>f.score);
  linePlot("csi-motion",[{values:scores,color:"#ffbd73",alpha:1}],Math.max(.01,...scores.filter(Number.isFinite)));
}

}
