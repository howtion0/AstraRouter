import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate, defaults, overlaps, backendArgs, publicConfig } from '../config.js';
test('reject control characters and interface injection',()=>{assert.throws(()=>validate({lan:'wlan0;reboot'}));assert.throws(()=>validate({ssid:'hello\ninterface=eth0'}));assert.throws(()=>validate({passphrase:'abc\n123456'}));assert.throws(()=>validate({enabled:true}));});
test('no takeover of same LAN/WAN and invalid subnet',()=>{assert.throws(()=>validate({lan:'eth0'}));assert.throws(()=>validate({gateway:'8.8.8.1'}));assert.throws(()=>validate({gateway:'10.0.0.10'}));});
test('private password is retained but not exposed',()=>{const c=validate({passphrase:'test-only-1234'});assert.equal(validate({passphrase:''},c).passphrase,c.passphrase);assert.equal('passphrase' in publicConfig(c),false);assert.equal(JSON.stringify(backendArgs(c,false)).includes(c.passphrase),false)});
test('subnet overlap handles broad and narrow existing networks',()=>{assert.equal(overlaps('10.77.0.1',[{local:'10.77.0.124',prefixlen:24}]),true);assert.equal(overlaps('10.77.0.1',[{local:'10.1.1.1',prefixlen:8}]),true);assert.equal(overlaps('10.77.0.1',[{local:'10.42.76.124',prefixlen:24}]),false);});
test('offline hotspot has no Internet forwarding flag',()=>{const a=backendArgs(defaults,false);assert.ok(a.includes('-n'));assert.ok(!a.includes('-o'));assert.ok(backendArgs(defaults,true).includes('-o'));});
