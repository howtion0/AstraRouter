import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createTransport,validateProxy} from '../transport.js';

test('proxy configuration is loopback-only and cannot contain credentials',()=>{
 assert.equal(validateProxy('http://127.0.0.1:17897').port,'17897');
 for(const url of ['http://192.168.1.1:17897','http://user:pass@127.0.0.1:17897','https://127.0.0.1:17897','http://localhost:17897','http://127.0.0.1:80','http://127.0.0.1:17897/path'])assert.throws(()=>validateProxy(url));
});
test('provider transport refuses other origins before sending a request',async()=>{
 const transport=createTransport('http://127.0.0.1:17897');
 try {await assert.rejects(transport.fetch('https://example.com',{headers:{authorization:'Bearer fake'}}),/only permits/);} finally {transport.close();}
});
test('CONNECT does not expose provider authorization to local proxy', {timeout:5000},async()=>{
 const server=createServer();let target='',authorization:string|undefined;
 server.on('connect',(request,socket)=>{target=request.url??'';authorization=request.headers.authorization;socket.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n');});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const address=server.address();assert.ok(address && typeof address==='object');
 const transport=createTransport(`http://127.0.0.1:${address.port}`);
 try {
  const response=await transport.fetch('https://api.deepseek.com/models',{headers:{authorization:'Bearer fake-unit-only'},signal:AbortSignal.timeout(2000)});
  assert.equal(response.status,502);assert.equal(target,'api.deepseek.com:443');assert.equal(authorization,undefined);
 } finally {transport.close();server.close();}
});

test('TLS forward and CONNECT proxy are mutually exclusive',()=>{
 assert.throws(()=>createTransport('http://127.0.0.1:17897','18443'),/either/);
 for(const value of ['443','65536','127.0.0.1:18443','18443;sh','abc'])assert.throws(()=>createTransport(undefined,value));
});
