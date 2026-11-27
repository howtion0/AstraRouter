import { parentPort } from 'node:worker_threads';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, mkdir, rename, chmod } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaults, publicConfig, validate, type RouterConfig } from './config.js';
import { Backend } from './backend.js';
import { interfaces, memory, command } from './system.js';
const root = process.env.ASTRA_ROUTER_ROOT || resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = process.env.ASTRA_ROUTER_STATE || '/var/lib/astra-router';
const port = Number(process.env.ASTRA_ROUTER_PORT || 18001);
await mkdir(dir, { recursive: true, mode: 0o700 }); await chmod(dir, 0o700);
const secretPath = resolve(dir, 'admin.secret');
let secret: string;
try { secret = (await readFile(secretPath, 'utf8')).trim(); }
catch { secret = randomBytes(24).toString('base64url'); await writeFile(secretPath, secret, { mode: 0o600 }); }
let config: RouterConfig = { ...defaults };
try { config = validate(JSON.parse(await readFile(resolve(dir, 'config.json'), 'utf8'))); } catch (e: any) { if (e.code !== 'ENOENT') throw e; }
const backend = new Backend(root, dir);
let pendingApply = false, mutating = false;
const sessions = new Map<string, { csrf: string; expires: number }>();
let authFailures = 0, authWindow = 0;
const equal = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
async function body(req: IncomingMessage): Promise<any> {
  if (!(req.headers['content-type'] || '').startsWith('application/json')) throw Error('需要 application/json');
  let size = 0; const data: Buffer[] = [];
  for await (const b of req) { size += b.length; if (size > 8192) throw Error('请求过大'); data.push(b); }
  return JSON.parse(Buffer.concat(data).toString());
}
function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data));
}
const server = createServer(async (req, res) => {
  let ownsMutation = false;
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'");
  try {
    const path = new URL(req.url || '/', 'http://localhost').pathname;
    if (req.method === 'GET' && ['/','/app.js','/style.css'].includes(path)) {
      const f = path === '/' ? 'index.html' : path.slice(1);
      res.setHeader('Content-Type', f.endsWith('html') ? 'text/html; charset=utf-8' : f.endsWith('js') ? 'application/javascript' : 'text/css');
      res.end(await readFile(resolve(root, 'web', f))); return;
    }
    if (req.method === 'GET' && path === '/health') { json(res, 200, { service: 'astra-router', ready: true }); return; }
    if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) { json(res, 403, { error: '跨站请求被拒绝' }); return; }
    if (req.method === 'POST' && path === '/api/login') {
      if (Date.now() > authWindow) { authWindow = Date.now() + 60000; authFailures = 0; }
      if (authFailures >= 10) { json(res, 429, { error: '请稍后重试' }); return; }
      const input = await body(req);
      if (typeof input.password !== 'string' || !equal(input.password, secret)) { authFailures++; json(res, 401, { error: '管理密码错误' }); return; }
      for (const [k,v] of sessions) if (v.expires < Date.now()) sessions.delete(k);
      if (sessions.size >= 32) sessions.delete(sessions.keys().next().value!);
      const token = randomBytes(24).toString('hex'), csrf = randomBytes(24).toString('hex');
      sessions.set(token, { csrf, expires: Date.now() + 8 * 3600000 });
      res.setHeader('Set-Cookie', `astra=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800`); json(res, 200, { csrf }); return;
    }
    const token = req.headers.cookie?.match(/(?:^|;\s*)astra=([a-f0-9]+)/)?.[1] || '';
    const session = sessions.get(token);
    if (!session || session.expires < Date.now()) { json(res, 401, { error: '请先登录' }); return; }
    if (req.method !== 'GET' && req.headers['x-csrf-token'] !== session.csrf) { json(res, 403, { error: 'CSRF 校验失败' }); return; }
    if (req.method !== 'GET') {
      if (mutating || backend.busy) { json(res, 409, { error: '网络操作正在进行，请稍后重试' }); return; }
      mutating = true; ownsMutation = true;
    }
    if (req.method === 'GET' && path === '/api/status') {
      json(res, 200, { ...backend.status(), config: publicConfig(config), interfaces: await interfaces(), memory: await memory(), transparentProxy: 'not-configured', notes: '上游状态按网卡与默认路由判断，不保证互联网可达；当前仅支持有线上游＋独立无线 AP。' }); return;
    }
    if (req.method === 'GET' && path === '/api/clients') {
      const list = JSON.parse(await command('/usr/sbin/ip', ['-j', 'neigh', 'show', 'dev', config.lan]).catch(() => '[]'));
      json(res, 200, { neighbors: list, note: '邻居表不等于 DHCP 租约或人员识别' }); return;
    }
    if (req.method === 'PUT' && path === '/api/config') {
      if (backend.child || backend.busy) { json(res, 409, { error: '请先停止热点再更改配置' }); return; }
      const next = validate(await body(req), config);
      await writeFile(resolve(dir, 'config.json.tmp'), JSON.stringify(next), { mode: 0o600 });
      await rename(resolve(dir, 'config.json.tmp'), resolve(dir, 'config.json')); config = next; pendingApply = true;
      json(res, 200, { saved: true, config: publicConfig(config) }); return;
    }
    if (req.method === 'POST' && path === '/api/apply') {
      if (config.enabled) await backend.preflight(config);
      pendingApply = false; await backend.reconcile(config, true); json(res, 202, { accepted: true }); return;
    }
    if (req.method === 'POST' && path === '/api/stop') {
      config.enabled = false; pendingApply = false;
      await writeFile(resolve(dir, 'config.json.tmp'), JSON.stringify(config), { mode: 0o600 });
      await rename(resolve(dir, 'config.json.tmp'), resolve(dir, 'config.json'));
      await backend.stop(); json(res, 200, { stopped: true }); return;
    }
    json(res, 404, { error: '接口不存在' });
  } catch (e) { json(res, 400, { error: (e as Error).message.slice(0, 180) }); }
  finally { if (ownsMutation) mutating = false; }
});
server.requestTimeout = 10000; server.headersTimeout = 10000; server.maxConnections = 16;
server.listen(port, '127.0.0.1', () => { console.log(JSON.stringify({ service: 'astra-router', port, credentials: secretPath })); parentPort?.postMessage({ type: 'ready', worker: 'router', port }); });
const timer = setInterval(() => { if (!pendingApply && !mutating) void backend.reconcile(config); }, 10000);
void backend.reconcile(config);
async function shutdown() { clearInterval(timer); server.close(); await backend.stop(); process.exit(0); }
for (const sig of ['SIGTERM','SIGINT']) process.on(sig, shutdown);
parentPort?.on('message', message => { if (message?.type === 'shutdown') void shutdown(); });
