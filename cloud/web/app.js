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
  if (!res.ok) throw Error(data.error || "请求失败");
  return data;
}
function show(data) {
  loggedIn = Boolean(data);
  $("auth").hidden = Boolean(data);
  $("dashboard").hidden = !data;
  if (!data) {if(csiEvents)csiEvents.close();csiEvents=null;latestStream=null;return;}
  $("welcome").textContent = "你好，" + data.username;
  $("bind-form").hidden = Boolean(data.device);
  $("device").hidden = !data.device;
  $("csi-panel").hidden = !data.device;
  if (data.device) {
    $("device-id").textContent = data.device.id;
    $("device-status").textContent = data.device.online ? "● 在线" : "○ 离线";
    $("device-time").textContent = data.device.lastSeen ? "最近在线 " + new Date(data.device.lastSeen).toLocaleString() : "等待设备连接";
    const {csi, ...telemetry} = data.device.status || {};
    $("telemetry").textContent = JSON.stringify(telemetry, null, 2);
    openCsiStream();
    if(!latestStream||Date.now()-latestStream.receivedAt>=3000)renderCsi(csi,data.device.online);
    for (const id of ["csi-on","csi-off","probe"]) $(id).disabled = !data.device.online;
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
setInterval(()=>{if(loggedIn)api("session").then(show).catch(()=>{});},5000);
setInterval(()=>{if(loggedIn&&latestStream&&Date.now()-latestStream.receivedAt>=3000)showActivity(null,false);},500);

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
