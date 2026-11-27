import { isIP } from 'node:net';

export interface RouterConfig {
  enabled: boolean;
  lan: string;
  wan: string;
  ssid: string;
  passphrase: string;
  gateway: string;
  country: string;
  channel: number;
  dns: string;
}
export const defaults: RouterConfig = {
  enabled: false, lan: 'wlan0', wan: 'eth0', ssid: 'AstraRouter',
  passphrase: '', gateway: '10.77.0.1', country: 'CN', channel: 6, dns: '',
};
export function validate(input: unknown, previous: RouterConfig = defaults): RouterConfig {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('配置必须是对象');
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some(key => !Object.hasOwn(defaults, key))) throw Error('包含未知配置字段');
  const c = { ...previous, ...value } as RouterConfig;
  if (typeof c.enabled !== 'boolean') throw Error('enabled 必须为布尔值');
  for (const key of ['lan', 'wan'] as const) {
    if (typeof c[key] !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,14}$/.test(c[key])) throw Error('网卡名称不合法');
  }
  if (c.lan === c.wan) throw Error('第一版要求独立 LAN 与 WAN；单无线网卡并发模式尚未验证');
  if (typeof c.ssid !== 'string' || Buffer.byteLength(c.ssid) < 1 || Buffer.byteLength(c.ssid) > 32 || /[\x00-\x1f\x7f]/.test(c.ssid)) throw Error('SSID 必须是 1–32 字节且不含控制字符');
  if (typeof c.passphrase !== 'string') throw Error('热点密码不合法');
  if (c.passphrase === '') c.passphrase = previous.passphrase;
  if (c.passphrase && !/^[\x20-\x7e]{8,63}$/.test(c.passphrase)) throw Error('WPA2 密码需要 8–63 个 ASCII 字符');
  if (c.enabled && !c.passphrase) throw Error('启用前请设置热点密码');
  if (typeof c.gateway !== 'string' || isIP(c.gateway) !== 4) throw Error('网关必须是 IPv4 地址');
  const octets = c.gateway.split('.').map(Number);
  if (!(octets[0] === 10 || (octets[0] === 172 && octets[1]! >= 16 && octets[1]! <= 31) || (octets[0] === 192 && octets[1] === 168)) || octets[3] !== 1) throw Error('第一版使用私有 /24 网段，网关末位必须是 1');
  if (typeof c.country !== 'string' || !/^[A-Z]{2}$/.test(c.country)) throw Error('需要两位国家代码');
  if (!Number.isInteger(c.channel) || c.channel < 1 || c.channel > 11) throw Error('第一版仅配置 2.4 GHz 信道 1–11');
  if (typeof c.dns !== 'string' || (c.dns !== '' && isIP(c.dns) !== 4)) throw Error('上游 DNS 必须是 IPv4 地址，留空使用系统 DNS');
  return c;
}
export function publicConfig(c: RouterConfig) {
  const { passphrase, ...rest } = c;
  return { ...rest, passwordConfigured: Boolean(passphrase), dhcpRange: `${c.gateway.slice(0, c.gateway.lastIndexOf('.'))}.10–250`, prefix: 24 };
}
export function overlaps(gateway: string, addresses: { local: string; prefixlen: number }[]): boolean {
  const number = (ip: string) => ip.split('.').reduce((a, b) => ((a << 8) | Number(b)) >>> 0, 0);
  return addresses.some(a => {
    if (isIP(a.local) !== 4 || a.prefixlen < 0 || a.prefixlen > 32) return false;
    const prefix = Math.min(24, a.prefixlen);
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    return (number(gateway) & mask) === (number(a.local) & mask);
  });
}
export function backendArgs(c: RouterConfig, online: boolean): string[] {
  const args = ['--ap', c.lan, c.ssid, '--no-virt', '--no-haveged', '-g', c.gateway, '--country', c.country, '-c', String(c.channel), '--freq-band', '2.4', '-w', '2'];
  args.push(...(online ? ['-o', c.wan] : ['-n']));
  if (c.dns) args.push('--dns', c.dns);
  return args;
}
