import test from 'node:test';
import assert from 'node:assert/strict';
import { boardAddresses, validateBackendConfig } from '../backend.js';
const plan={endpoint:'192.168.1.193:51876',homeSubnet:'10.42.76.0/24',vpnSubnet:'10.88.0.0/24',lanInterface:'eth0',interfaceName:'wg-astra',hubPublicKey:Buffer.alloc(32,1).toString('base64'),boardPublicKey:Buffer.alloc(32,2).toString('base64'),phonePublicKey:Buffer.alloc(32,3).toString('base64'),masquerade:false,otherLocalSubnets:['192.168.1.0/24']};
test('backend cannot activate from an empty, injected or unrelated interface config',()=>{
 assert.deepEqual(validateBackendConfig({enabled:false}),{enabled:false,plan:undefined});
 for(const value of [{enabled:true},{enabled:true,plan:{...plan,interfaceName:'eth0'}},{enabled:true,plan,command:'reboot'},{enabled:'true',plan}]) assert.throws(()=>validateBackendConfig(value));
});
test('backend derives only three fixed VPN hosts, not a default route',()=>{
 assert.deepEqual(boardAddresses(validateBackendConfig({enabled:true,plan}).plan!),{hub:'10.88.0.1',board:'10.88.0.2',phone:'10.88.0.3'});
});
