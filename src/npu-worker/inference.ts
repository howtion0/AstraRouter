import { parseDecision } from './policy.js';
import { Agent } from '@earendil-works/pi-agent-core';
import { createAssistantMessageEventStream, type AssistantMessage, type Model } from '@earendil-works/pi-ai';
// Existing service is SSE-only. think:true avoids its nonstandard /nothink injection
// into every message; Qwen2.5 is not a thinking model. Pi still uses thinkingLevel off.
async function transport(skills:string,event:unknown,signal?:AbortSignal):Promise<string> {
  const stop = AbortSignal.any([AbortSignal.timeout(15000), ...(signal ? [signal] : [])]);
  const response = await fetch('http://127.0.0.1:8080/v1/chat/completions', {method:'POST', signal:stop,headers:{'Content-Type':'application/json'},body:JSON.stringify({stream:true,think:true,messages:[{role:'system',content:skills},{role:'user',content:JSON.stringify(event)}]})});
  if (!response.ok || !response.body) throw new Error(`local_http_${response.status}`);
  const reader=response.body.getReader(); const decoder=new TextDecoder(); let buffer='', result='', total=0;
  try {
    while(true) {
      const chunk=await reader.read(); if(chunk.done) break;
      total+=chunk.value.byteLength; if(total>65536) throw new Error('stream_limit');
      buffer+=decoder.decode(chunk.value,{stream:true});
      let pos:number;
      while((pos=buffer.indexOf('\n'))>=0) {
        const line=buffer.slice(0,pos).trim(); buffer=buffer.slice(pos+1);
        if(!line.startsWith('data:')) continue;
        const payload=line.slice(5).trim(); if(payload==='[DONE]') return result;
        const value=JSON.parse(payload); result+=value.choices?.[0]?.delta?.content ?? '';
        if(result.length>1200) throw new Error('output_limit');
        // This server ignores max_tokens: terminate after a complete validated decision.
        if(result.includes('}')) {try {return JSON.stringify(parseDecision(result));}catch{/* incomplete or invalid: bounded stream continues */}}
      }
    }
    return result;
  } finally {await reader.cancel().catch(()=>{});}
}

export async function infer(skills:string,event:unknown,signal?:AbortSignal):Promise<string> {
  const model:Model<'openai-completions'>={id:'local-rkllm',name:'Existing RK3576 RKLLM',api:'openai-completions',provider:'rkllm-local',baseUrl:'http://127.0.0.1:8080/v1',input:['text'],reasoning:false,contextWindow:4096,maxTokens:256,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
  const agent=new Agent({initialState:{model,systemPrompt:skills,tools:[],thinkingLevel:'off'},finishTurn:()=>({action:'end'}),streamFn:(_model,_context,options)=>{
    const stream=createAssistantMessageEventStream();
    const message:AssistantMessage={role:'assistant',content:[],api:model.api,provider:model.provider,model:model.id,stopReason:'stop',timestamp:Date.now(),usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
    stream.push({type:'start',partial:message});
    void transport(skills,event,AbortSignal.any([...(signal?[signal]:[]),...(options?.signal?[options.signal]:[])])).then(text=>{
      message.content=[{type:'text',text}];stream.push({type:'done',reason:'stop',message});
    }).catch(error=>{message.stopReason='error';message.errorMessage=(error as Error).message;stream.push({type:'error',reason:'error',error:message});});
    return stream;
  }});
  await agent.prompt(JSON.stringify(event));
  const result=agent.state.messages.findLast(m=>m.role==='assistant') as AssistantMessage|undefined;
  if(!result||result.stopReason==='error'||result.stopReason==='aborted') throw new Error(result?.errorMessage??'local_inference_failed');
  return result.content.filter(c=>c.type==='text').map(c=>c.text).join('');
}
