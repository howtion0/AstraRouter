import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const shim=fileURLToPath(new URL('../../deploy/bin/iptables',import.meta.url));
function translate(args:string[],lan='wlan0') {
  return spawnSync('/bin/bash',['-c','source "$1"; shift; astra_translate_iptables "$@" || exit $?; printf "%s\\0" "${ASTRA_IPTABLES_ARGS[@]}"','test',shim,...args],{encoding:'utf8',env:{...process.env,ASTRA_ROUTER_LAN:lan}});
}
test('scoped deny insertion and deletion translate symmetrically',()=>{
  for(const op of ['-I','-D']){
    const args=['-w','-t','filter',op,'FORWARD','-i','wlan0','!','-o','eth0','-j','REJECT'];
    const result=translate(args);assert.equal(result.status,0,result.stderr);
    assert.deepEqual(result.stdout.split('\0').slice(0,-1),[...args.slice(0,-1),'DROP']);
  }
});
test('unrelated names and comments are unchanged',()=>{
  const args=['-A','REJECT','-i','eth0','-m','comment','--comment','REJECT','-j','ACCEPT'];
  const result=translate(args);assert.equal(result.status,0);assert.deepEqual(result.stdout.split('\0').slice(0,-1),args);
});
test('unscoped REJECT and reject response options fail closed',()=>{
  assert.equal(translate(['-I','FORWARD','-i','eth0','-j','REJECT']).status,64);
  assert.equal(translate(['-I','FORWARD','-i','wlan0','-j','REJECT','--reject-with','icmp-port-unreachable']).status,64);
  assert.equal(translate(['-I','FORWARD','-i','wlan0','-j','REJECT'],'').status,64);
});
