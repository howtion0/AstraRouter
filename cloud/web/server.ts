import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from "node:crypto";
import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const root = process.env.ASTRA_WEB_STATE || "/var/lib/astrarouter-web";
const deviceRoot = process.env.ASTRA_CLOUD_STATE || "/var/lib/astrarouter-cloud";
const assets = process.env.ASTRA_WEB_ASSETS || "/opt/astrarouter-web";
const origin = process.env.ASTRA_WEB_ORIGIN || "https://petanything.net";
const secureCookie = origin.startsWith("https:");
const streamDir=process.env.ASTRA_CSI_STREAM_DIR||join(deviceRoot,"state","csi-stream");
let streams=0;
const derive = promisify(scrypt);
const sessionDuration = 8 * 60 * 60 * 1000;
const usernamePattern = /^[a-zA-Z0-9][a-zA-Z0-9_-]{2,31}$/;
type Account = { salt: string; passwordHash: string; device?: string };
type Database = { accounts: Record<string, Account>; bindings: Record<string, string> };
type Json = Record<string, unknown>;
class HttpError extends Error { constructor(readonly code: number, message: string) { super(message); } }

mkdirSync(root, { recursive: true, mode: 0o700 });
const dbFile = join(root, "accounts.json");
function load(): Database {
  try { return JSON.parse(readFileSync(dbFile, "utf8")); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { accounts: {}, bindings: {} };
    throw error;
  }
}
function save(db: Database) {
  writeFileSync(dbFile + ".tmp", JSON.stringify(db), { mode: 0o600 });
  renameSync(dbFile + ".tmp", dbFile);
}
async function passwordHash(password: string, salt: string) {
  return (await derive(password, salt, 64) as Buffer).toString("hex");
}
function hash(text: string) { return createHash("sha256").update(text).digest("hex"); }
function equal(a: string, b: string) { return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b)); }

const sessions = new Map<string, { username: string; expires: number }>();
const attempts = new Map<string, { count: number; until: number }>();
function rate(req: IncomingMessage) {
  const now = Date.now();
  const key = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress).split(",").at(-1)!.trim();
  for (const [id, a] of attempts) if (a.until <= now) attempts.delete(id);
  if (attempts.size >= 1024 && !attempts.has(key)) throw new HttpError(429, "请稍后再试");
  const a = attempts.get(key) || { count: 0, until: now + 10 * 60 * 1000 };
  if (++a.count > 12) throw new HttpError(429, "请求过于频繁，请十分钟后再试");
  attempts.set(key, a);
}
function cookie(req: IncomingMessage) {
  return /(?:^|;\s*)astra_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || "")?.[1];
}
function account(req: IncomingMessage) {
  const token = cookie(req);
  const session = token ? sessions.get(hash(token)) : undefined;
  if (!session || session.expires <= Date.now()) throw new HttpError(401, "请先登录");
  return session.username;
}
function session(res: ServerResponse, username: string) {
  for (const [id, value] of sessions) if (value.expires <= Date.now()) sessions.delete(id);
  if (sessions.size >= 1024) throw new HttpError(503, "请稍后再试");
  const key = randomBytes(32).toString("hex");
  sessions.set(hash(key), { username, expires: Date.now() + sessionDuration });
  res.setHeader("Set-Cookie", `astra_session=${key}; Path=/astra/; HttpOnly; SameSite=Strict; Max-Age=28800${secureCookie ? "; Secure" : ""}`);
}
function json(res: ServerResponse, code: number, data: unknown) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}
async function requestBody(req: IncomingMessage): Promise<Json> {
  if (!req.headers["content-type"]?.startsWith("application/json")) throw new HttpError(415, "JSON required");
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const data of req) {
    n += data.length;
    if (n > 8192) throw new HttpError(413, "请求过大");
    chunks.push(Buffer.from(data));
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString());
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch { /* reject below */ }
  throw new HttpError(400, "请求格式错误");
}
function credentials(data: Json) {
  if (typeof data.username !== "string" || !usernamePattern.test(data.username) ||
      typeof data.password !== "string" || data.password.length < 10 || data.password.length > 128) {
    throw new HttpError(400, "用户名须为 3–32 位字母、数字或下划线，密码至少 10 位");
  }
  return { username: data.username.toLowerCase(), password: data.password };
}
type Command = {id:string; type:string; payload:Json; expiresAt:number};
function commands(device:string): Command[] {
  try { return JSON.parse(readFileSync(join(deviceRoot,"state","commands",device+".json"),"utf8")); }
  catch(error) { if((error as NodeJS.ErrnoException).code==="ENOENT")return []; throw error; }
}
function deviceStatus(username: string) {
  const device = load().accounts[username]?.device;
  if (!device) return { username, device: null };
  try {
    const state = JSON.parse(readFileSync(join(deviceRoot, "state", device + ".json"), "utf8"));
    const seen = Date.parse(state.lastSeen);
    const recent = commands(device).map(c=>({id:c.id,type:c.type,payload:c.payload,
      outcome:state.acknowledgements?.[c.id]||(c.expiresAt<Date.now()?"expired":"pending")}));
    return { username, device: { id: device, online: Number.isFinite(seen) && Date.now() - seen < 90_000, lastSeen: state.lastSeen, status: state.status, commands:recent } };
  } catch { return { username, device: { id: device, online: false, commands:[] } }; }
}
function queueControl(username:string, data:Json) {
  const current=deviceStatus(username);
  if(!current.device||!current.device.online)throw new HttpError(409,"设备离线");
  const type=data.action;
  let payload:Json={};
  if(type==="module.set"&&["csi","npu","cloud"].includes(String(data.module))&&typeof data.enabled==="boolean")payload={module:data.module,enabled:data.enabled};
  else if(type==="scheduler.set"&&typeof data.enabled==="boolean")payload={enabled:data.enabled};
  else if(type==="agent.request"&&typeof data.text==="string"&&data.text.trim().length>0&&data.text.length<=1000)payload={text:data.text.trim()};
  else if(!["status.read","event.test"].includes(String(type)))throw new HttpError(400,"不支持的控制操作");
  const existing=commands(current.device.id);
  const summary=current.device.commands??[];
  const pending=existing.filter(c=>summary.some(v=>v.id===c.id&&v.outcome==="pending"));
  if(pending.length>=4)throw new HttpError(429,"等待现有命令执行");
  if(pending.some(c=>c.type===type&&JSON.stringify(c.payload)===JSON.stringify(payload)))throw new HttpError(409,"相同命令正在执行");
  const command:Command={id:randomUUID(),type:String(type),payload,expiresAt:Date.now()+120000};
  const recent=existing.filter(c=>!pending.some(p=>p.id===c.id)).slice(-(15-pending.length));
  const path=join(deviceRoot,"state","commands",current.device.id+".json");
  writeFileSync(path+".tmp",JSON.stringify([...recent,...pending,command]),{mode:0o600});
  renameSync(path+".tmp",path);
  return {id:command.id,outcome:"pending"};
}
function bind(username: string, code: unknown) {
  if (typeof code !== "string" || !/^[a-f0-9]{32}$/.test(code)) throw new HttpError(400, "请输入设备绑定码");
  let claim: { id: string; codeHash: string };
  try { claim = JSON.parse(readFileSync(join(root, "claim.json"), "utf8")); }
  catch { throw new HttpError(404, "当前没有待绑定设备"); }
  if (claim.id !== "rk3576" || !equal(hash(code), claim.codeHash)) throw new HttpError(403, "绑定码无效");
  const db = load();
  if (!Object.hasOwn(db.accounts, username)) throw new HttpError(401, "请先登录");
  if (Object.hasOwn(db.bindings, claim.id) && db.bindings[claim.id] !== username) throw new HttpError(409, "设备已绑定");
  db.bindings[claim.id] = username;
  db.accounts[username]!.device = claim.id;
  save(db);
}
function csiStream(req:IncomingMessage,res:ServerResponse){
  const username=account(req),device=load().accounts[username]?.device;
  if(!device||!usernamePattern.test(device))throw new HttpError(403,"请先绑定设备");
  if(streams>=8)throw new HttpError(429,"实时连接数已满");
  streams++;
  res.writeHead(200,{"Content-Type":"text/event-stream; charset=utf-8","Cache-Control":"no-cache, no-transform","X-Accel-Buffering":"no","Connection":"keep-alive"});
  res.flushHeaders();
  res.write("retry: 1500\n\n");
  let last=0,heartbeat=Date.now(),closed=false,offlineSent=false,blockedSince=0;
  const send=(data:string)=>{if(!res.write(data))blockedSince=Date.now();};
  res.on("drain",()=>{blockedSince=0;});
  const timer=setInterval(()=>{
    try{
      if(blockedSince){if(Date.now()-blockedSince>3000)res.destroy();return;}
      if(account(req)!==username||load().accounts[username]?.device!==device){res.end();return;}
      let snapshot:Json|undefined;
      try{snapshot=JSON.parse(readFileSync(join(streamDir,device+".json"),"utf8"));}catch(error){if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;}
      const received=Number(snapshot?.receivedAt??0);
      if(snapshot&&received>last&&Date.now()-received<3000){
        last=received;offlineSent=false;
        send("event: csi\ndata: "+JSON.stringify(snapshot)+"\n\n");
      }else if(Date.now()-received>=3000&&!offlineSent){
        offlineSent=true;
        send("event: waiting\ndata: {}\n\n");
      }
      if(Date.now()-heartbeat>=10000){heartbeat=Date.now();send(": heartbeat\n\n");}
    }catch{res.end();}
  },250);
  res.on("close",()=>{if(!closed){closed=true;clearInterval(timer);streams--;}});
}
const staticFiles: Record<string, [string, string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/tokenhub.js": ["tokenhub.js", "text/javascript; charset=utf-8"],
  "/tokenhub.css": ["tokenhub.css", "text/css; charset=utf-8"],
  "/tokenhub.html": ["tokenhub.html", "text/html; charset=utf-8"]
};
const server = createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try {
    const url = req.url || "/";
    if (req.method === "GET" && Object.hasOwn(staticFiles, url)) {
      const file = staticFiles[url]!;
      res.writeHead(200, {"Content-Type": file[1], "Cache-Control": "no-cache"});
      res.end(readFileSync(join(assets, file[0])));
      return;
    }
    if (url === "/api/tokenhub" && ["GET","POST"].includes(req.method||"")) {
      const username=account(req);
      if(load().accounts[username]?.device!=="rk3576")throw new HttpError(403,"请先绑定自己的路由器");
      if(req.method=== "POST" && req.headers.origin!==origin)throw new HttpError(403,"Invalid origin");
      const payload=req.method==="POST"?await requestBody(req):undefined;
      let secret:string;try{secret=readFileSync(process.env.ASTRA_TOKENHUB_RELAY_FILE||"/var/lib/astrarouter-web/tokenhub-relay", "utf8").trim();}catch{throw new HttpError(503,"TokenHub 尚未部署");}
      if(!/^[a-f0-9]{64}$/.test(secret))throw new HttpError(503,"TokenHub 配置不可用");
      try{const reply=await fetch("http://10.88.0.2:18083/tokenhub",{method:req.method,headers:{Authorization:"Bearer "+secret,...(payload?{"Content-Type":"application/json"}:{})},body:payload?JSON.stringify(payload):undefined,signal:AbortSignal.timeout(20000)});const result=await reply.json();json(res,reply.status,result);}
      catch{throw new HttpError(503,"板端 TokenHub 暂时不可用");}return;
    }
    if (req.method === "GET" && url === "/api/csi-stream") { csiStream(req,res); return; }
    if (req.method === "GET" && url === "/api/session") {
      json(res, 200, deviceStatus(account(req)));
      return;
    }
    if (req.method !== "POST" || !["/api/register", "/api/login", "/api/logout", "/api/bind", "/api/control"].includes(url)) throw new HttpError(404, "页面不存在");
    if (req.headers.origin !== origin) throw new HttpError(403, "Invalid origin");
    if (url === "/api/logout") {
      const token = cookie(req);
      if (token) sessions.delete(hash(token));
      res.setHeader("Set-Cookie", `astra_session=; Path=/astra/; HttpOnly; SameSite=Strict; Max-Age=0${secureCookie ? "; Secure" : ""}`);
      json(res, 200, { ok: true }); return;
    }
    rate(req);
    const data = await requestBody(req);
    if (url === "/api/control") { json(res,202,queueControl(account(req),data)); return; }
    if (url === "/api/bind") {
      bind(account(req), data.code);
      json(res, 200, deviceStatus(account(req))); return;
    }
    const { username, password } = credentials(data);
    if (url === "/api/register") {
      const salt = randomBytes(16).toString("hex");
      const digest = await passwordHash(password, salt);
      const db = load();
      if (Object.hasOwn(db.accounts, username)) throw new HttpError(409, "用户名已存在");
      if (Object.keys(db.accounts).length >= 128) throw new HttpError(503, "注册已暂停");
      db.accounts[username] = { salt, passwordHash: digest };
      save(db);
      session(res, username);
      json(res, 201, deviceStatus(username));
    } else {
      const db = load();
      const entry = Object.hasOwn(db.accounts, username) ? db.accounts[username] : undefined;
      const digest = await passwordHash(password, entry?.salt || "00000000000000000000000000000000");
      if (!entry || !equal(digest, entry.passwordHash)) throw new HttpError(401, "用户名或密码错误");
      session(res, username);
      json(res, 200, deviceStatus(username));
    }
  } catch (error) {
    if (error instanceof HttpError) json(res, error.code, { error: error.message });
    else { console.error("Web request failed"); json(res, 500, {error:"服务器暂时不可用"}); }
  }
});
server.requestTimeout = 10_000;
server.headersTimeout = 5_000;
server.maxConnections = 32;
server.listen(Number(process.env.ASTRA_WEB_PORT || 18081), "127.0.0.1", () => console.log("AstraRouter Web ready"));
