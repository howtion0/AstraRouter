import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Bus, type Envelope } from '../message-bus/index.js';
const message=(id:string,target?:string):Envelope=>({id,type:'test',source:'test',createdAt:new Date().toISOString(),payload:{value:id},...(target?{target}:{})});
const tick=()=>new Promise<void>(r=>setImmediate(r));
test('publish never synchronously invokes consumers; FIFO and snapshot isolation',async()=>{
 const bus=new Bus();const seen:string[]=[];bus.subscribe('a',['test'],async e=>{seen.push(e.id);assert.equal((e.payload as any).value,e.id);});
 const input=message('1');assert.equal(bus.publish(input).accepted,true);(input.payload as any).value='mutated';bus.publish(message('2'));assert.deepEqual(seen,[]);
 assert.equal((await bus.close()).drained,true);assert.deepEqual(seen,['1','2']);assert.equal(bus.stats().pendingBytes,0);
});
test('slow consumer is serial and does not block a different consumer',async()=>{
 const bus=new Bus({perConsumer:2});let release!:()=>void;const block=new Promise<void>(r=>release=r);const seen:string[]=[];
 bus.subscribe('slow',['test'],async e=>{seen.push('slow'+e.id);await block;});bus.subscribe('fast',['test'],async e=>{seen.push('fast'+e.id);});
 bus.publish(message('1'));bus.publish(message('2'));await tick();await tick();
 assert.ok(seen.includes('fast2'));assert.ok(!seen.includes('slow2'));assert.equal(bus.publish(message('3')).reason,'backpressure');
 assert.equal(bus.publish(message('4','fast')).accepted,true);release();await bus.close();assert.ok(seen.includes('slow2'));
});
test('global byte/delivery limits include active work and fan-out is atomic',async()=>{
 const bus=new Bus({maxMessages:2});let release!:()=>void;const wait=new Promise<void>(r=>release=r);let fast=0;
 bus.subscribe('a',['test'],async()=>{await wait;});bus.subscribe('b',['test'],async()=>{fast++;});
 assert.equal(bus.publish(message('1')).accepted,true);assert.equal(bus.publish(message('2')).reason,'backpressure');await tick();assert.equal(fast,1);release();await bus.close();
 const bytes=new Bus({maxBytes:300});bytes.subscribe('a',['*'],async()=>{});assert.equal(bytes.publish({...message('x'),payload:'x'.repeat(400)}).reason,'backpressure');await bytes.close();
});
test('malformed, cyclic, oversized and accessor payloads are rejected without invoking accessors',async()=>{
 const bus=new Bus();bus.subscribe('a',['*'],async()=>{});
 const cyclic:any={};cyclic.self=cyclic;
 for(const payload of [cyclic,'x'.repeat(17000),NaN,()=>0])assert.equal(bus.publish({...message('x'),payload}).accepted,false);
 let accessed=false;const payload=Object.defineProperty({},'x',{enumerable:true,get(){accessed=true;return 'secret';}});
 assert.equal(bus.publish({...message('x'),payload}).accepted,false);assert.equal(accessed,false);await bus.close();
});
test('failures retain bounded metadata only; close timeout aborts and rejects new producers',async()=>{
 const bus=new Bus({deadLetterLimit:2});bus.subscribe('fail',['test'],async()=>{throw Error('do not store secrets');});for(let i=0;i<4;i++)bus.publish(message(String(i)));
 await bus.close();assert.equal(bus.stats().failed,4);assert.equal(bus.stats().deadLetters.length,2);assert.equal(JSON.stringify(bus.stats()).includes('secrets'),false);
 const stuck=new Bus();let release!:()=>void;const pending=new Promise<void>(r=>release=r);let signal:AbortSignal|undefined;
 stuck.subscribe('slow',['test'],async(_,s)=>{signal=s;await pending;});stuck.publish(message('1'));stuck.publish(message('2'));await tick();
 const result=await stuck.close({timeoutMs:10});assert.equal(result.drained,false);assert.equal(result.pending,1);assert.equal(signal?.aborted,true);assert.equal(stuck.publish(message('3')).reason,'closed');release();await tick();assert.equal(stuck.stats().pendingDeliveries,0);
});
