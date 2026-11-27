import { isIP } from 'node:net';

export interface TunnelPlan {
  endpoint: string;
  homeSubnet: string;
  vpnSubnet: string;
  lanInterface: string;
  interfaceName: string;
  hubPublicKey: string;
  boardPublicKey: string;
  phonePublicKey: string;
  masquerade: boolean;
  otherLocalSubnets: string[];
}
function ipv4(ip: string): number {
  if (isIP(ip) !== 4) throw Error('IPv4 required');
  return ip.split('.').reduce((n, v) => ((n << 8) | Number(v)) >>> 0, 0);
}
export function cidr(value: string) {
  if (typeof value !== 'string' || !/^\d+\.\d+\.\d+\.\d+\/\d+$/.test(value)) throw Error('IPv4 CIDR required');
  const [ip, raw] = value.split('/');
  const bits = Number(raw);
  if (bits < 8 || bits > 30) throw Error('Only private /8 through /30 subnets; no default routes');
  const n = ipv4(ip!);
  const privateIp = n >>> 24 === 10 || n >>> 20 === 0xac1 || n >>> 16 === 0xc0a8;
  const mask = (0xffffffff << (32 - bits)) >>> 0;
  if (!privateIp || ((n & mask) >>> 0) !== n || (n >>> 16 === 0xc0a8 && bits < 16) || (n >>> 20 === 0xac1 && bits < 12)) throw Error('Canonical private network required');
  return { first: n, last: (n | ~mask) >>> 0, bits };
}
export function overlap(a: string, b: string) {
  const x = cidr(a), y = cidr(b);
  return x.first <= y.last && y.first <= x.last;
}
export function validatePlan(input: unknown): TunnelPlan {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Plan object required');
  const p = input as TunnelPlan;
  const keys = ['endpoint','homeSubnet','vpnSubnet','lanInterface','interfaceName','hubPublicKey','boardPublicKey','phonePublicKey','masquerade','otherLocalSubnets'];
  if (Object.keys(p).some(k => !keys.includes(k)) || keys.some(k => !Object.hasOwn(p,k))) throw Error('Unexpected/missing plan fields');
  if (typeof p.endpoint !== 'string') throw Error('Endpoint required');
  const endpoint = /^([a-zA-Z0-9](?:[a-zA-Z0-9.-]{0,251}[a-zA-Z0-9])?):([0-9]{1,5})$/.exec(p.endpoint);
  if (!endpoint || +endpoint[2]! < 1 || +endpoint[2]! > 65535 || endpoint[1]!.includes('..')) throw Error('IPv4/hostname:port endpoint required');
  const host = endpoint[1]!;
  if ((/^[0-9.]+$/.test(host) && isIP(host) !== 4) || host.split('.').some(label => !/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(label))) throw Error('Invalid endpoint host');
  for (const v of [p.interfaceName,p.lanInterface]) if (typeof v !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,14}$/.test(v)) throw Error('Invalid interface');
  if (p.interfaceName === p.lanInterface) throw Error('VPN and LAN interfaces must differ');
  for (const k of [p.hubPublicKey,p.boardPublicKey,p.phonePublicKey]) {
    if (typeof k !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(k) || Buffer.from(k,'base64').length !== 32 || Buffer.from(k,'base64').toString('base64') !== k) throw Error('32-byte public key required');
  }
  if (new Set([p.hubPublicKey,p.boardPublicKey,p.phonePublicKey]).size !== 3) throw Error('Peers must use different keys');
  cidr(p.homeSubnet);
  if (cidr(p.vpnSubnet).bits !== 24 || overlap(p.homeSubnet,p.vpnSubnet)) throw Error('VPN needs disjoint private /24');
  if (typeof p.masquerade !== 'boolean' || !Array.isArray(p.otherLocalSubnets) || p.otherLocalSubnets.length > 32) throw Error('Invalid network options');
  for (const s of p.otherLocalSubnets) if (overlap(s,p.vpnSubnet) || overlap(s,p.homeSubnet)) throw Error('Overlapping local subnet; renumber or redesign routing first');
  return { ...p, otherLocalSubnets: [...p.otherLocalSubnets] };
}
export function templates(input: unknown): Record<string,string> {
  const p = validatePlan(input), base = p.vpnSubnet.slice(0,p.vpnSubnet.lastIndexOf('.')+1);
  const hub = `${base}1`, board = `${base}2`, phone = `${base}3`;
  const port = p.endpoint.split(':')[1];
  const local = (ip: string, listener = false) => `[Interface]\n# Replace locally; never commit rendered config.\nPrivateKey = __LOCAL_PRIVATE_KEY__\nAddress = ${ip}/32\n${listener ? `ListenPort = ${port}\n` : ''}`;
  const peer = (key: string, allowed: string, endpoint = false) => `\n[Peer]\nPublicKey = ${key}\nAllowedIPs = ${allowed}\n${endpoint ? `Endpoint = ${p.endpoint}\nPersistentKeepalive = 25\n` : ''}`;
  const out: Record<string,string> = {
    'hub.conf.in':local(hub,true)+peer(p.boardPublicKey,`${board}/32, ${p.homeSubnet}`)+peer(p.phonePublicKey,`${phone}/32`),
    'board.conf.in':local(board)+peer(p.hubPublicKey,`${hub}/32, ${phone}/32`,true),
    'phone.conf.in':local(phone)+peer(p.hubPublicKey,`${hub}/32, ${board}/32, ${p.homeSubnet}`,true),
  };
  for (const role of ['hub','board'] as const) {
    const fw = role === 'hub'
      ? [p.homeSubnet,`${board}/32`].flatMap(destination => [`-i ${p.interfaceName} -o ${p.interfaceName} -s ${phone}/32 -d ${destination} -j ACCEPT`,`-i ${p.interfaceName} -o ${p.interfaceName} -s ${destination} -d ${phone}/32 -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT`])
      : [`-i ${p.interfaceName} -o ${p.lanInterface} -s ${phone}/32 -d ${p.homeSubnet} -j ACCEPT`,`-i ${p.lanInterface} -o ${p.interfaceName} -s ${p.homeSubnet} -d ${phone}/32 -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT`];
    const input = role === 'hub' ? `-p udp --dport ${port} -j ACCEPT` : `-i ${p.interfaceName} -s ${phone}/32 -p tcp -m multiport --dports 22,80,443 -j ACCEPT`;
    const rules = [['filter','INPUT',input], ...fw.map(r=>['filter','FORWARD',r])];
    if (role === 'board' && p.masquerade) rules.push(['nat','POSTROUTING',`-s ${phone}/32 -d ${p.homeSubnet} -o ${p.lanInterface} -j MASQUERADE`]);
    out[`${role}-firewall.sh`] = `#!/bin/sh\nset -eu\numask 077\n# Does not start WireGuard or change default route; explicit apply/remove only.\ncase "\${1:-}" in apply|remove) ;; *) echo 'Usage: sh FILE apply|remove'; exit 2;; esac\n[ "$(id -u)" = 0 ] || { echo 'root required'; exit 1; }\n[ "$(sysctl -n net.ipv4.ip_forward)" = 1 ] || { echo 'IPv4 forwarding must be explicitly enabled first'; exit 1; }\nIPT=\${ASTRA_IPTABLES:-iptables}\ncase "$IPT" in iptables|iptables-legacy|iptables-nft) ;; *) exit 2;; esac\n` + rules.map(([table,chain,args])=>`if [ "$1" = apply ]; then\n "$IPT" -w -t ${table} -C ${chain} ${args} -m comment --comment astra-wg-${role} 2>/dev/null || "$IPT" -w -t ${table} -I ${chain} 1 ${args} -m comment --comment astra-wg-${role}\nelse\n "$IPT" -w -t ${table} -D ${chain} ${args} -m comment --comment astra-wg-${role} 2>/dev/null || :\nfi\n`).join('');
  }
  return out;
}
