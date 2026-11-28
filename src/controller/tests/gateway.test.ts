import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDeviceMessage,workerMessage } from '../gateway/index.js';
test('device transport identity overrides claimed producer and routing target',()=>{
 const e=normalizeDeviceMessage({type:'device.status',source:'controller',target:'shell',payload:{kind:'sensor',summary:'ready',online:true}},'phone-1');
 assert.equal(e.source,'device:phone-1');assert.equal(e.target,undefined);assert.equal(e.type,'device.status');
});
test('device whitelist rejects command messages, CSI matrices and oversized summary',()=>{
 for(const v of [{type:'tool.exec',payload:{}},{type:'csi.summary',payload:{matrix:[[1,2]]}},{type:'device.alert',payload:{summary:'x'.repeat(801)}},{type:'device.status',payload:{battery:101}}])assert.throws(()=>normalizeDeviceMessage(v,'device1'));
 assert.throws(()=>normalizeDeviceMessage({type:'device.status',payload:{}},'bad\nsource'));
});
test('worker normalization assigns identity, bounded data and only supported event kinds',()=>{
 const e=workerMessage('csi',{type:'status',source:'controller',id:'probe',data:{captureImplemented:false}});
 assert.equal(e.source,'worker:csi');assert.equal(e.type,'worker.status');assert.equal(e.correlationId,'probe');
 assert.throws(()=>workerMessage('csi',{type:'exec',command:'reboot'}));
 assert.throws(()=>workerMessage('csi',{type:'status',data:{matrix:[[1,2]]}}));
 assert.throws(()=>workerMessage('csi',{type:'status',data:{value:'x'.repeat(13000)}}));
 const wake=workerMessage('npu',{type:'wake',request:{id:'id',createdAt:new Date().toISOString(),expiresAt:new Date().toISOString(),reason:'motion',context:'summary'}});assert.equal(wake.type,'worker.wake');
});
