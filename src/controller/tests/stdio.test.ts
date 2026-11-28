import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Bus, type Envelope } from '../message-bus/index.js';
import { ExternalProcessAdapter } from '../gateway/stdio.js';
const envelope=(type:string):Envelope=>({id:'test-1',type,source:'controller',createdAt:new Date().toISOString(),payload:{summary:'hello'}});
const waitFor=async(check:()=>boolean)=>{for(let i=0;i<100;i++){if(check())return;await new Promise(r=>setTimeout(r,10));}throw Error('test_timeout');};
test('explicit native JSONL plugin receives queued input and publishes normalized source',async()=>{
 const bus=new Bus();let received:Envelope|undefined;bus.subscribe('sink',['device.status'],async e=>{received=e;});
 const program='import sys,json\nfor line in sys.stdin:\n d=json.loads(line); d["type"]="device.status"; d["source"]="controller"; print(json.dumps(d),flush=True)';
 const adapter=new ExternalProcessAdapter({id:'fixture',executable:'/usr/bin/python3',args:['-u','-c',program]},bus);
 await adapter.start();assert.equal(adapter.send(envelope('tool.exec')).accepted,false);assert.equal(adapter.send(envelope('device.poll')).accepted,true);
 await waitFor(()=>Boolean(received));assert.equal(received!.source,'process:fixture');assert.equal(received!.type,'device.status');
 await adapter.stop();assert.equal(adapter.status().pid,null);assert.equal(adapter.status().pendingBytes,0);await bus.close();
});
test('native output rejects malformed JSON and shuts down owned child',async()=>{
 const bus=new Bus();const a=new ExternalProcessAdapter({id:'bad',executable:'/usr/bin/python3',args:['-u','-c','import time; print("not-json",flush=True); time.sleep(30)']},bus);
 await a.start();await waitFor(()=>a.status().lastError==='invalid_native_envelope');await a.stop();assert.equal(a.status().pid,null);assert.equal(a.status().failed>0,true);await bus.close();
});
test('native Node and shell launchers are refused; abort reclaims a native child',async()=>{
 const bus=new Bus();const node=new ExternalProcessAdapter({id:'bad',executable:process.execPath},bus);await assert.rejects(node.start(),/use_worker/);
 const shell=new ExternalProcessAdapter({id:'bad',executable:'/bin/sh'},bus);await assert.rejects(shell.start(),/use_worker/);
 const a=new ExternalProcessAdapter({id:'idle',executable:'/usr/bin/python3',args:['-c','import time; time.sleep(30)']},bus);const abort=new AbortController();await a.start(abort.signal);abort.abort();await a.stop();assert.equal(a.status().pid,null);await bus.close();
});
test('native output line length and message rate are bounded',async()=>{
 for(const [code,error] of [['print("x"*17000,flush=True)','stdout_line_too_large'],['import json\nd='+JSON.stringify(envelope('device.status'))+'\nfor i in range(40): print(json.dumps(d),flush=True)','stdout_rate_exceeded']] as const){
  const bus=new Bus();bus.subscribe('sink',['*'],async()=>{});const a=new ExternalProcessAdapter({id:'flood',executable:'/usr/bin/python3',args:['-u','-c',code+'\nimport time; time.sleep(30)']},bus);
  await a.start();await waitFor(()=>Boolean(a.status().lastError));assert.equal(a.status().lastError,error);await a.stop();await bus.close();
 }
});
