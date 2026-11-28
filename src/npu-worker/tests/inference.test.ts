import {test} from 'node:test';
import assert from 'node:assert/strict';
import {infer} from '../inference.js';
test('Pi adapter avoids /nothink injection and cancels after validated bounded decision',async()=>{
 const original=globalThis.fetch;let cancelled=false;let request:any;
 globalThis.fetch=async(_input,init)=>{
  request=JSON.parse(String(init?.body));
  return new Response(new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify({choices:[{delta:{content:'{"action":"wake","reason":"test failure"}'}}]})+'\n\n'));},cancel(){cancelled=true;}}),{status:200});
 };
 try{assert.equal(await infer('classify only',{kind:'test'}),'{"action":"wake","reason":"test failure"}');assert.equal(request.think,true);assert.equal(cancelled,true);assert.equal(request.messages.length,2);}finally{globalThis.fetch=original;}
});
