import test from 'node:test';
import assert from 'node:assert/strict';
import {consumeOne,persistThenApply,ResultGate,type QueueOperations} from '../runtime-safety.js';
import type {WakeRequest} from '../queue.js';
const task:WakeRequest={id:'test',createdAt:'',expiresAt:'',reason:'test',context:''};
function harness(){
  const events:string[]=[];let allowed=true;
  const queue:QueueOperations={claim:async()=>{events.push('claim');return task;},reserveBudget:async()=>{events.push('reserve');return true;},release:async()=>{events.push('release');},finish:async(_id,result)=>{events.push('finish:'+JSON.stringify(result));}};
  return {queue,events,allowed:()=>allowed,block:()=>{allowed=false;},run:async()=>{events.push('run');return {status:'pass'};}};
}
test('shutdown while claim is pending releases without spending budget',async()=>{
  const h=harness();h.queue.claim=async()=>{h.block();return task;};await consumeOne(h.queue,h.allowed,h.run);assert.deepEqual(h.events,['release']);
});
test('pressure while reserving budget never starts cloud and finishes explicitly',async()=>{
  const h=harness();h.queue.reserveBudget=async()=>{h.block();return true;};await consumeOne(h.queue,h.allowed,h.run);
  assert.ok(!h.events.includes('run'));assert.ok(h.events.some(e=>e.includes('dispatch_blocked')));assert.ok(!h.events.includes('release'));
});
test('unavailable budget releases claim, dispatch failure finishes once without retry',async()=>{
  const h=harness();h.queue.reserveBudget=async()=>false;await consumeOne(h.queue,h.allowed,h.run);assert.deepEqual(h.events,['claim','release']);
  const k=harness();await consumeOne(k.queue,k.allowed,async()=>{throw Error('failed');});assert.ok(k.events.at(-1)?.includes('worker_start_failed'));
});
test('failed controls persistence never changes live state',async()=>{
  let enabled=false;await assert.rejects(persistThenApply(true,async()=>{throw Error('disk');},next=>{enabled=next;}));assert.equal(enabled,false);
});
test('Worker exit waits for an accepted asynchronous bus result; duplicate result cannot replace it',()=>{
  const values:unknown[]=[];const gate=new ResultGate(v=>values.push(v));let publishes=0;
  gate.accept(()=>{publishes++;return true;});gate.exited();assert.deepEqual(values,[]);
  gate.accept(()=>{publishes++;return false;});assert.equal(publishes,1);
  gate.deliver({status:'pass'});gate.fail('timeout');assert.deepEqual(values,[{status:'pass'}]);
});
test('bus rejection and accepted-but-undelivered timeout are explicit failures',()=>{
  const values:unknown[]=[];const a=new ResultGate(v=>values.push(v));a.accept(()=>false);a.exited();
  const b=new ResultGate(v=>values.push(v));b.accept(()=>true);b.exited();b.fail('timeout');
  assert.deepEqual(values,[{status:'fail',category:'bus_backpressure'},{status:'fail',category:'timeout'}]);
});
