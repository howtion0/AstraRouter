import { spawn, type ChildProcess } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { backendArgs, overlaps, type RouterConfig } from './config.js';
import { command, defaultWan, interfaces } from './system.js';
export class Backend {
  child?: ChildProcess; state = 'disabled'; error = ''; mode = ''; retryAfter = 0; busy = false;
  constructor(readonly root: string, readonly stateDir: string) {}
  async preflight(c: RouterConfig) {
    const list = await interfaces();
    const lan = list.find(i => i.name === c.lan);
    if (!lan?.wireless) throw Error('无线网卡未就绪：尚不能启动热点或验证无线 DHCP');
    if (await defaultWan(c.lan)) throw Error('拒绝接管当前默认路由接口');
    if (overlaps(c.gateway, list.filter(i => i.name !== c.lan).flatMap(i => i.ipv4))) throw Error('热点网段与现有网络重叠');
    const info = await command('/usr/sbin/iw', ['list']);
    if (!/\* AP\s/.test(info)) throw Error('驱动未报告 AP 能力');
    await command('/usr/sbin/iptables-legacy', ['-t', 'nat', '-S']);
    return (list.find(i => i.name === c.wan)?.up ?? false) && await defaultWan(c.wan);
  }
  async stop() {
    const child = this.child;
    if (!child) return;
    await new Promise<void>(resolveStop => {
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolveStop(); }, 10000);
      child.once('exit', () => { clearTimeout(timer); resolveStop(); });
      child.kill('SIGTERM');
    });
    if (this.child === child) this.child = undefined;
    this.state = 'disabled';
  }
  async reconcile(c: RouterConfig, force = false) {
    if (this.busy || (!force && Date.now() < this.retryAfter)) return;
    this.busy = true;
    try {
      if (!c.enabled) { await this.stop(); this.state = 'disabled'; return; }
      const online = await this.preflight(c);
      const desired = online ? 'routed-ap' : 'setup-ap';
      if (this.child && this.mode === desired && !force) return;
      await this.stop();
      await writeFile(resolve(this.stateDir, 'hotspot.secret'), c.passphrase, { mode: 0o600 });
      this.state = 'starting'; this.mode = desired; this.error = '';
      const child = spawn('/bin/bash', [resolve(this.root, 'deploy/run-router.sh'), ...backendArgs(c, online)], {
        env: { ...process.env, ASTRA_ROUTER_STATE: this.stateDir, PATH: `${this.root}/deploy/bin:/usr/sbin:/usr/bin:/sbin:/bin` }, stdio: ['ignore', 'pipe', 'pipe'],
      });
      this.child = child;
      // Never forward backend output: third-party output may contain configuration.
      child.stdout?.on('data', b => { if (String(b).includes('should be working')) this.state = desired; });
      child.stderr?.on('data', () => {});
      child.once('error', () => { this.error = '后端启动失败'; });
      child.once('exit', code => { if (this.child === child) { this.child = undefined; this.state = 'backend-exited'; this.error = `后端退出 (${code})，60 秒后重试`; this.retryAfter = Date.now() + 60000; } });
    } catch (e) { this.state = 'blocked'; this.error = (e as Error).message; this.retryAfter = Date.now() + 60000; }
    finally { this.busy = false; }
  }
  status() { return { state: this.state, mode: this.mode, error: this.error, pid: this.child?.pid ?? null }; }
}
