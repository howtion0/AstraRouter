import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
test('worker ready, read-only status, invalid plan and graceful shutdown', {timeout:10000}, async()=>{
 const worker = new Worker(new URL('../worker.js',import.meta.url));
 try {
  const [ready]=await once(worker,'message'); assert.equal(ready.type,'ready');
  let response=once(worker,'message'); worker.postMessage({type:'status',id:'probe'});
  const [status]=await response; assert.equal(status.id,'probe');assert.equal(status.data.deployed,false);assert.equal(status.data.ipv6Supported,false);assert.equal(status.data.userspaceCandidate.backend,'wireguard-go');assert.equal(status.data.userspaceCandidate.runtimeVerified,false);assert.equal(status.data.userspaceCandidate.deployed,false);
  response=once(worker,'message');worker.postMessage({type:'templates',id:'invalid',plan:{privateKey:'never-echo-this'}});
  const [error]=await response;assert.equal(error.type,'error');assert.ok(!JSON.stringify(error).includes('never-echo-this'));
  const exited=once(worker,'exit');response=once(worker,'message');worker.postMessage({type:'shutdown',id:'stop'});
  assert.equal((await response)[0].ok,true);assert.equal((await exited)[0],0);
 } finally {await worker.terminate();}
});
