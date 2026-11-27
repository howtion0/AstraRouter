import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {templates,validatePlan,type TunnelPlan} from '../plan.js';
const plan:TunnelPlan={endpoint:'vpn.example.com:51820',homeSubnet:'10.77.0.0/24',vpnSubnet:'10.88.0.0/24',lanInterface:'wlan0',interfaceName:'wg-astra',hubPublicKey:Buffer.alloc(32,1).toString('base64'),boardPublicKey:Buffer.alloc(32,2).toString('base64'),phonePublicKey:Buffer.alloc(32,3).toString('base64'),masquerade:true,otherLocalSubnets:['192.168.1.0/24']};
test('split routes and placeholder private keys only',()=>{const files=templates(plan);assert.match(files['phone.conf.in']!,/AllowedIPs = 10.88.0.1\/32, 10.88.0.2\/32, 10.77.0.0\/24/);assert.match(files['board.conf.in']!,/PersistentKeepalive = 25/);assert.ok(Object.values(files).every(v=>!v.includes('0.0.0.0/0')));assert.match(files['board-firewall.sh']!,/-s 10.88.0.3\/32 -d 10.77.0.0\/24 -o wlan0 -j MASQUERADE/);});
test('reject overlap including remote phone LAN',()=>{assert.throws(()=>validatePlan({...plan,vpnSubnet:plan.homeSubnet}));assert.throws(()=>validatePlan({...plan,otherLocalSubnets:['10.77.0.0/16']}));});
test('reject default route, IPv6, command injection and unknown fields',()=>{for(const patch of [{homeSubnet:'0.0.0.0/0'},{homeSubnet:'fd00::/64'},{lanInterface:'eth0;reboot'},{endpoint:'host:123\nPostUp=reboot'},{extra:true}])assert.throws(()=>validatePlan({...plan,...patch}));});
test('reject repeated or invalid public keys',()=>{assert.throws(()=>validatePlan({...plan,phonePublicKey:plan.boardPublicKey}));assert.throws(()=>validatePlan({...plan,phonePublicKey:'secret'}));});
test('reject malformed endpoint labels and noncanonical networks',()=>{for(const patch of [{endpoint:'999.1.2.3:51820'},{endpoint:'a.-bad.example:51820'},{homeSubnet:'10.77.0.1/24'}])assert.throws(()=>validatePlan({...plan,...patch}));});
test('hub forwards phone to board VPN address as well as home LAN',()=>{const script=templates(plan)['hub-firewall.sh']!;assert.match(script,/-s 10.88.0.3\/32 -d 10.88.0.2\/32 -j ACCEPT/);assert.match(script,/case "\$\{1:-\}" in apply\|remove/);assert.ok(!script.includes('sysctl -w'));});

test('generated firewall shell parses and refuses no-argument activation',()=>{for(const role of ['hub','board']){const script=templates(plan)[role+'-firewall.sh']!;assert.equal(spawnSync('/bin/sh',['-n'],{input:script,encoding:'utf8'}).status,0);const run=spawnSync('/bin/sh',[],{input:script,encoding:'utf8'});assert.equal(run.status,2);assert.match(run.stdout,/Usage:/);}});
