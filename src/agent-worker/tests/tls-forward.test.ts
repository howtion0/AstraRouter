import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {createSecureContext} from 'node:tls';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {createTransport} from '../transport.js';

test('raw TLS forward fixes SNI and rejects an untrusted certificate before HTTP credentials', {timeout:15000}, async()=>{
 const directory=await mkdtemp(join(tmpdir(),'astra-tls-test-'));
 const keyPath=join(directory,'key.pem'), certPath=join(directory,'cert.pem');
 let server:ReturnType<typeof createServer>|undefined, transport:ReturnType<typeof createTransport>|undefined;
 try {
  const generated=spawnSync('openssl',['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes','-keyout',keyPath,'-out',certPath,'-subj','/CN=api.deepseek.com','-days','1'],{timeout:10000,stdio:'ignore'});
  assert.equal(generated.status,0,'openssl creates temporary test-only certificate');
  const key=await readFile(keyPath),cert=await readFile(certPath);let sni='',httpRequests=0;
  server=createServer({key,cert,SNICallback:(name,callback)=>{sni=name;callback(null,createSecureContext({key,cert}));}},(_request,response)=>{httpRequests++;response.end('should not reach HTTP');});
  server.on('tlsClientError',()=>{});server.listen(0,'127.0.0.1');await once(server,'listening');
  const address=server.address();assert.ok(address && typeof address==='object');
  transport=createTransport(undefined,String(address.port));
  await assert.rejects(transport.fetch('https://api.deepseek.com/models',{headers:{authorization:'Bearer fake-unit-only',host:'wrong.example'},signal:AbortSignal.timeout(3000)}),/self.signed|certificate/i);
  assert.equal(sni,'api.deepseek.com');assert.equal(httpRequests,0);
 } finally {transport?.close();server?.close();await rm(directory,{recursive:true,force:true});}
});
