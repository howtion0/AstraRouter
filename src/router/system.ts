import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, readdir } from 'node:fs/promises';
const exec = promisify(execFile);
export async function command(file: string, args: string[], timeout = 4000): Promise<string> {
  const { stdout } = await exec(file, args, { timeout, maxBuffer: 256 * 1024, env: { ...process.env, PATH: '/usr/sbin:/usr/bin:/sbin:/bin', LC_ALL: 'C' } });
  return stdout.trim();
}
export interface Interface { name: string; up: boolean; wireless: boolean; ipv4: { local: string; prefixlen: number }[] }
export async function interfaces(): Promise<Interface[]> {
  const data = JSON.parse(await command('/usr/sbin/ip', ['-j', 'address'])) as any[];
  return Promise.all(data.map(async i => ({
    name: i.ifname, up: i.flags?.includes('LOWER_UP') ?? false,
    wireless: await readdir(`/sys/class/net/${i.ifname}/wireless`).then(() => true, () => false),
    ipv4: (i.addr_info ?? []).filter((a: any) => a.family === 'inet').map((a: any) => ({ local: a.local, prefixlen: a.prefixlen })),
  })));
}
export async function defaultWan(name: string): Promise<boolean> {
  const routes = JSON.parse(await command('/usr/sbin/ip', ['-j', '-4', 'route', 'show', 'default'])) as any[];
  return routes.some(r => r.dev === name);
}
export async function memory() {
  const data = await readFile('/proc/meminfo', 'utf8');
  const kib = (key: string) => Number(data.match(new RegExp(`^${key}:\\s+(\\d+)`, 'm'))?.[1] ?? 0);
  return { totalMiB: Math.round(kib('MemTotal') / 1024), availableMiB: Math.round(kib('MemAvailable') / 1024), processRssMiB: +(process.memoryUsage().rss / 1048576).toFixed(1) };
}
