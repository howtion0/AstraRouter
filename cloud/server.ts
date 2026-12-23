import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { readFileSync, renameSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { startDeepSeekRelay } from "./deepseek-relay.js";

const MAX_BODY = 64 * 1024;
const MAX_STATE = 128 * 1024;
const DEVICE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const TASK_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const POLL_MS = 10_000;
type JsonObject = Record<string, unknown>;
type Task = { id: string; type: string; payload: JsonObject; expiresAt: number };
type Device = { id: string; address: string; tokenSha256: string; revision: number; desired: JsonObject; tasks: Task[] };
type Ack = { id: string; outcome: "completed" | "failed" };
type DeviceState = { lastSeen: string; bootId: string; status: JsonObject; acknowledgements: Record<string, Ack["outcome"]> };

class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
function object(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function readJson(file: string): unknown {
  const data = readFileSync(file);
  if (data.length > MAX_STATE) throw Error("state_too_large");
  return JSON.parse(data.toString("utf8"));
}
function loadDevice(root: string, id: string): Device {
  let value: unknown;
  try { value = readJson(join(root, "devices", id + ".json")); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new RequestError(401, "unauthorized");
    throw error;
  }
  if (!object(value) || value.id !== id || typeof value.address !== "string" ||
      !/^10\.88\.0\.(?:[2-9]|[1-9]\d|1\d\d|2[0-4]\d|25[0-4])$/.test(value.address) ||
      typeof value.tokenSha256 !== "string" || !/^[a-f0-9]{64}$/.test(value.tokenSha256) ||
      !Number.isSafeInteger(value.revision) || Number(value.revision) < 1 ||
      !object(value.desired) || !Array.isArray(value.tasks) || value.tasks.length > 64 ||
      !value.tasks.every(t => object(t) && typeof t.id === "string" && TASK_ID.test(t.id) &&
        typeof t.type === "string" && t.type.length <= 64 && object(t.payload) &&
        Number.isSafeInteger(t.expiresAt)) ||
      new Set(value.tasks.map(t => t.id)).size !== value.tasks.length) throw Error("invalid_device_config");
  return value as Device;
}
function authenticated(req: IncomingMessage, device: Device): boolean {
  if (req.socket.remoteAddress !== device.address) return false;
  const auth = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization ?? "");
  if (!auth) return false;
  return timingSafeEqual(createHash("sha256").update(auth[1]!).digest(), Buffer.from(device.tokenSha256, "hex"));
}
async function body(req: IncomingMessage, maximum=MAX_BODY): Promise<JsonObject> {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json") throw new RequestError(415, "json_required");
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > maximum) throw new RequestError(413, "body_too_large");
    parts.push(Buffer.from(part));
  }
  try {
    const data: unknown = JSON.parse(Buffer.concat(parts).toString("utf8"));
    if (object(data)) return data;
  } catch { /* error below */ }
  throw new RequestError(400, "invalid_json");
}
function respond(res: ServerResponse, code: number, value: unknown) {
  const data = JSON.stringify(value);
  res.writeHead(code, {"Content-Type": "application/json", "Cache-Control": "no-store", "Content-Length": Buffer.byteLength(data)});
  res.end(data);
}
function loadState(file: string): DeviceState {
  try { return readJson(file) as DeviceState; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return {lastSeen: "", bootId: "", status: {}, acknowledgements: {}};
  }
}
function parseStatus(value: unknown, maxCsiFrames=12): JsonObject {
  if (value === undefined) return {};
  if (!object(value) || Object.keys(value).some(key => !["version", "uptimeSeconds", "memoryAvailableBytes", "modules", "csi", "details"].includes(key))) {
    throw new RequestError(400, "invalid_status");
  }
  if (value.version !== undefined && (typeof value.version !== "string" || value.version.length > 80)) throw new RequestError(400,"invalid_status");
  for (const key of ["uptimeSeconds", "memoryAvailableBytes"]) {
    if (value[key] !== undefined && (!Number.isSafeInteger(value[key]) || Number(value[key]) < 0)) throw new RequestError(400,"invalid_status");
  }
  if (value.modules !== undefined && (!object(value.modules) || Object.keys(value.modules).length > 32 ||
      Object.entries(value.modules).some(([key, v]) => !DEVICE_ID.test(key) || typeof v !== "string" || v.length > 64))) {
    throw new RequestError(400,"invalid_status");
  }
  if(value.csi!==undefined){
    const c=value.csi;
    if(!object(c)||Object.keys(c).some(k=>!["state","captureId","sourceId","capturedAt","frameCount","shape","fps","frames"].includes(k))||
      !["live","recorded","waiting","no_data"].includes(String(c.state))||
      !Array.isArray(c.frames)||c.frames.length>maxCsiFrames||!c.frames.every(f=>{
        if(!object(f)||Object.keys(f).some(k=>!["seq","elapsed","amplitudes","shape","score"].includes(k))||
          !Number.isSafeInteger(f.seq)||!Number.isFinite(f.elapsed)||(f.score!==null&&!Number.isFinite(f.score))||!Array.isArray(f.shape))return false;
        const shape=f.shape;
        return shape.length===3&&shape.every(n=>Number.isSafeInteger(n)&&n>0)&&shape[0]*shape[1]<=4&&shape[2]<=64&&
          Array.isArray(f.amplitudes)&&f.amplitudes.length===shape[0]*shape[1]&&
          f.amplitudes.every(row=>Array.isArray(row)&&row.length===shape[2]&&row.every(n=>Number.isFinite(n)&&n>=0&&n<=100000));
      }))throw new RequestError(400,"invalid_csi");
    if(c.captureId!==undefined&&(typeof c.captureId!=="string"||!/^astra-csi-trial\.motion-\d+$/.test(c.captureId)))throw new RequestError(400,"invalid_csi");
    if(c.sourceId!==undefined&&(!Number.isSafeInteger(c.sourceId)||Number(c.sourceId)<0))throw new RequestError(400,"invalid_csi");
    if(c.capturedAt!==undefined&&(typeof c.capturedAt!=="string"||!Number.isFinite(Date.parse(c.capturedAt))))throw new RequestError(400,"invalid_csi");
    if(c.frameCount!==undefined&&(!Number.isSafeInteger(c.frameCount)||Number(c.frameCount)<0))throw new RequestError(400,"invalid_csi");
    if(c.fps!==undefined&&(!Number.isSafeInteger(c.fps)||Number(c.fps)<0))throw new RequestError(400,"invalid_csi");
  }
  if(value.details!==undefined&&(!object(value.details)||Buffer.byteLength(JSON.stringify(value.details))>48*1024))throw new RequestError(400,"invalid_details");
  return value;
}
function parseAcks(value: unknown): Ack[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 64 || !value.every(v => object(v) &&
      typeof v.id === "string" && TASK_ID.test(v.id) && ["completed", "failed"].includes(String(v.outcome)))) {
    throw new RequestError(400, "invalid_acknowledgements");
  }
  if (new Set(value.map(v => v.id)).size !== value.length) throw new RequestError(400,"duplicate_acknowledgement");
  return value as Ack[];
}

export function createCloudServer(root: string) {
  const stateDir = join(root, "state");
  mkdirSync(stateDir, {recursive: true, mode: 0o700});
  const streamDir=process.env.ASTRA_CSI_STREAM_DIR||join(stateDir,"csi-stream");
  mkdirSync(streamDir,{recursive:true,mode:0o700});
  const server = createServer(async (req, res) => {
    try {
      if (req.method === "GET" && req.url === "/health") {
        respond(res, 200, {service: "astrarouter-cloud", protocol: 1});
        return;
      }
      if (req.method !== "POST" || !["/v1/sync","/v1/csi"].includes(req.url||"")) {
        respond(res, 404, {error: "not_found"});
        return;
      }
      const streaming=req.url==="/v1/csi";
      const input = await body(req,streaming?48*1024:MAX_BODY);
      if (typeof input.deviceId !== "string" || !DEVICE_ID.test(input.deviceId) ||
          (!streaming&&(typeof input.bootId !== "string" || !TASK_ID.test(input.bootId)))) throw new RequestError(400, "invalid_identity");
      const device = loadDevice(root, input.deviceId);
      if (!authenticated(req, device)) throw new RequestError(401, "unauthorized");
      if(streaming){
        const csi=parseStatus({csi:input.csi},40).csi as JsonObject;
        if(!csi||csi.state!=="live"||typeof csi.captureId!=="string"||!Array.isArray(csi.frames)||!csi.frames.length)throw new RequestError(400,"invalid_stream");
        const file=join(streamDir,device.id+".json");
        let prior:JsonObject|undefined;
        try{const old=readJson(file);if(object(old))prior=old;}catch(error){if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;}
        const previous=prior?.captureId===csi.captureId&&prior?.sourceId===csi.sourceId&&Array.isArray(prior?.frames)?prior.frames:[];
        const merged=new Map<number,JsonObject>();
        for(const f of [...previous,...csi.frames])if(object(f)&&typeof f.seq==="number")merged.set(f.seq,f);
        const frames=[...merged.values()].sort((a,b)=>Number(a.seq)-Number(b.seq)).slice(-64);
        while(frames.length>1&&Buffer.byteLength(JSON.stringify(frames))>100*1024)frames.shift();
        const next={...csi,frames,receivedAt:Date.now()};
        writeFileSync(file+".tmp",JSON.stringify(next),{mode:0o600});renameSync(file+".tmp",file);
        respond(res,200,{accepted:true,receivedAt:next.receivedAt,latestSequence:frames.at(-1)?.seq});
        return;
      }
      const status = parseStatus(input.status);
      const acks = parseAcks(input.acknowledgements);
      const stateFile = join(stateDir, device.id + ".json");
      const old = loadState(stateFile);
      let commands: Task[] = [];
      try {
        const value = readJson(join(stateDir, "commands", device.id + ".json"));
        if (!Array.isArray(value) || value.length > 16 || !value.every(t => object(t) && typeof t.id === "string" && TASK_ID.test(t.id) &&
            ["status.read","module.set","scheduler.set","agent.request","event.test"].includes(String(t.type)) && object(t.payload) && Number.isSafeInteger(t.expiresAt))) throw Error("invalid_command_queue");
        commands = value as Task[];
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      const allTasks = [...device.tasks, ...commands];
      const known = new Set(allTasks.map(t => t.id));
      const acknowledgements: Record<string, Ack["outcome"]> = Object.create(null);
      for (const [id, outcome] of Object.entries(old.acknowledgements)) {
        if (known.has(id)) acknowledgements[id] = outcome;
      }
      for (const ack of acks) {
        if (!known.has(ack.id)) continue;
        if (Object.hasOwn(acknowledgements, ack.id) && acknowledgements[ack.id] !== ack.outcome) {
          throw new RequestError(409, "acknowledgement_conflict");
        }
        acknowledgements[ack.id] = ack.outcome;
      }
      const state = {lastSeen: new Date().toISOString(), bootId: input.bootId, status, acknowledgements};
      writeFileSync(stateFile + ".tmp", JSON.stringify(state), {mode: 0o600});
      renameSync(stateFile + ".tmp", stateFile);
      const tasks = allTasks.filter(task => task.expiresAt > Date.now() && !Object.hasOwn(acknowledgements, task.id)).slice(0,64);
      respond(res, 200, {protocol: 1, deviceId: device.id, serverTime: state.lastSeen,
        revision: device.revision, desired: device.desired, tasks, pollAfterMs: POLL_MS});
    } catch (error) {
      if (error instanceof RequestError) respond(res, error.status, {error: error.message});
      else { console.error("Cloud request failed"); respond(res, 500, {error: "internal_error"}); }
    }
  });
  server.requestTimeout = 10_000;
  server.headersTimeout = 5_000;
  server.keepAliveTimeout = 3_000;
  server.maxConnections = 32;
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = process.env.ASTRA_CLOUD_STATE ?? "/var/lib/astrarouter-cloud";
  const server = createCloudServer(root);
  server.listen(18080, "10.88.0.1", () => console.log("AstraRouter cloud ready on WireGuard"));
  const relay=startDeepSeekRelay();
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => {relay.close();server.close(() => process.exit(0));});
}
