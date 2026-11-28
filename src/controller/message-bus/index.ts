import { randomUUID } from 'node:crypto';
export interface Envelope { id:string; type:string; source:string; target?:string; createdAt:string; payload:unknown; correlationId?:string }
export interface Receipt { accepted:boolean; id:string; reason?:string }
export type Handler=(message:Readonly<Envelope>,signal:AbortSignal)=>Promise<void>;
export interface BusOptions { maxMessages?:number; maxBytes?:number; perConsumer?:number; maxConsumers?:number; deadLetterLimit?:number }
export interface DeadLetter { id:string; consumerId:string; type:string; reason:string; failedAt:string }
const MAX_MESSAGE_BYTES=16*1024;
export function record(value:unknown):Record<string,unknown> {
  if(!value || typeof value!=='object' || Array.isArray(value) || ![Object.prototype,null].includes(Object.getPrototypeOf(value))) throw Error('expected_plain_object');
  return value as Record<string,unknown>;
}
export function boundedJSON(value:unknown,maxBytes=MAX_MESSAGE_BYTES):unknown {
  let bytes=0,nodes=0; const seen=new Set<object>();
  const visit=(v:unknown,depth:number):void=>{
    if(++nodes>1024 || depth>10) throw Error('payload_too_complex');
    if(v===null || typeof v==='boolean') bytes+=5;
    else if(typeof v==='string') bytes+=Buffer.byteLength(v)+2;
    else if(typeof v==='number' && Number.isFinite(v)) bytes+=24;
    else if(typeof v==='object' && v!==null){
      if(seen.has(v)) throw Error('cyclic_payload'); seen.add(v);
      if(Array.isArray(v)){if(v.length>256)throw Error('array_too_large');for(const item of v)visit(item,depth+1);}
      else {const r=record(v);const keys=Object.keys(r);if(keys.length>128)throw Error('too_many_fields');for(const key of keys){bytes+=Buffer.byteLength(key)+4;const d=Object.getOwnPropertyDescriptor(r,key)!;if(!('value' in d))throw Error('accessor_not_allowed');visit(d.value,depth+1);}}
      seen.delete(v);
    } else throw Error('non_json_payload');
    if(bytes>maxBytes)throw Error('message_too_large');
  };
  visit(value,0);const serialized=JSON.stringify(value);if(Buffer.byteLength(serialized)>maxBytes)throw Error('message_too_large');return JSON.parse(serialized);
}
function field(v:unknown,name:string,max:number):string {
  if(typeof v!=='string'||!v.length||v.length>max||/[\x00-\x1f\x7f]/.test(v))throw Error('invalid_'+name);return v;
}
export function normalizeEnvelope(input:unknown):Envelope {
  const r=record(boundedJSON(input));
  if(Object.keys(r).some(k=>!['id','type','source','target','createdAt','payload','correlationId'].includes(k)))throw Error('unknown_envelope_field');
  const value:Envelope={id:field(r.id,'id',128),type:field(r.type,'type',80),source:field(r.source,'source',80),createdAt:field(r.createdAt,'createdAt',40),payload:r.payload};
  if(!Object.hasOwn(r,'payload')||!Number.isFinite(Date.parse(value.createdAt)))throw Error('invalid_envelope');
  if(r.target!==undefined)value.target=field(r.target,'target',80);
  if(r.correlationId!==undefined)value.correlationId=field(r.correlationId,'correlationId',128);
  return value;
}
function freeze<T>(v:T):T {if(v && typeof v==='object'){for(const child of Object.values(v))freeze(child);Object.freeze(v);}return v;}
interface Entry { message:Readonly<Envelope>; bytes:number }
interface Consumer {id:string;types:Set<string>;handler:Handler;queue:Entry[];running:boolean;scheduled:boolean;active:boolean;abort:AbortController;pending:number}
export class Bus {
  private consumers=new Map<string,Consumer>(); private pending=0; private bytes=0; private closing=false;
  private accepted=0; private rejected=0; private delivered=0; private failed=0;
  private letters:DeadLetter[]=[]; private completion?:()=>void; private closingPromise?:Promise<{drained:boolean;pending:number}>;
  private limits:Required<BusOptions>;
  constructor(options:BusOptions={}) {
    this.limits={maxMessages:128,maxBytes:256*1024,perConsumer:32,maxConsumers:16,deadLetterLimit:32,...options};
    const ceilings={maxMessages:128,maxBytes:256*1024,perConsumer:128,maxConsumers:32,deadLetterLimit:64};
    for(const key of Object.keys(ceilings) as (keyof BusOptions)[])if(!Number.isInteger(this.limits[key])||this.limits[key]<1||this.limits[key]>ceilings[key])throw Error('invalid_bus_limit');
  }
  publish(input:unknown):Receipt {
    let id:string=randomUUID();
    if(input&&typeof input==='object'){const d=Object.getOwnPropertyDescriptor(input,'id');if(d&&'value' in d&&typeof d.value==='string'&&d.value.length>0&&d.value.length<=128&&!/[\x00-\x1f\x7f]/.test(d.value))id=d.value;}
    const reject=(reason:string):Receipt=>{this.rejected++;return {accepted:false,id,reason};};
    if(this.closing)return reject('closed');
    let message:Envelope;try{message=normalizeEnvelope(input);id=message.id;}catch(e){return reject((e as Error).message);}
    const targets=[...this.consumers.values()].filter(c=>c.active&&(!message.target||message.target===c.id)&&(c.types.has(message.type)||c.types.has('*')));
    if(!targets.length)return reject('no_subscribers');
    const bytes=Buffer.byteLength(JSON.stringify(message));
    if(this.pending+targets.length>this.limits.maxMessages||this.bytes+bytes*targets.length>this.limits.maxBytes||targets.some(c=>c.pending>=this.limits.perConsumer))return reject('backpressure');
    const immutable=freeze(message);this.accepted++;
    // Atomic fan-out: every matching consumer accepts, or none receives this message.
    for(const c of targets){c.queue.push({message:immutable,bytes});c.pending++;this.pending++;this.bytes+=bytes;this.schedule(c);}
    return {accepted:true,id};
  }
  subscribe(consumerId:string,types:string[],handler:Handler):()=>void {
    field(consumerId,'consumerId',80);
    if(this.closing)throw Error('closed');
    if(this.consumers.has(consumerId)||this.consumers.size>=this.limits.maxConsumers)throw Error('consumer_conflict_or_limit');
    if(!Array.isArray(types)||!types.length||types.length>32||typeof handler!=='function')throw Error('invalid_subscription');
    types.forEach(t=>field(t,'subscription_type',80));
    const c:Consumer={id:consumerId,types:new Set(types),handler,queue:[],running:false,scheduled:false,active:true,abort:new AbortController(),pending:0};
    this.consumers.set(c.id,c);
    return ()=>{if(!c.active)return;c.active=false;c.abort.abort();this.discard(c,'unsubscribed');if(!c.running)this.consumers.delete(c.id);};
  }
  private schedule(c:Consumer){if(c.scheduled||c.running||!c.active||!c.queue.length)return;c.scheduled=true;setImmediate(()=>{c.scheduled=false;void this.pump(c);});}
  private async pump(c:Consumer){
    if(c.running||!c.active)return;const entry=c.queue.shift();if(!entry)return;c.running=true;
    try{await c.handler(entry.message,c.abort.signal);this.delivered++;}catch{this.dead(c,entry,'handler_failed');}
    finally{c.running=false;this.release(c,entry);if(!c.active)this.consumers.delete(c.id);else this.schedule(c);}
  }
  private dead(c:Consumer,e:Entry,reason:string){this.failed++;this.letters.push({id:e.message.id,consumerId:c.id,type:e.message.type,reason,failedAt:new Date().toISOString()});if(this.letters.length>this.limits.deadLetterLimit)this.letters.shift();}
  private release(c:Consumer,e:Entry){c.pending--;this.pending--;this.bytes-=e.bytes;if(!this.pending)this.completion?.();}
  private discard(c:Consumer,reason:string){for(const entry of c.queue.splice(0)){this.dead(c,entry,reason);this.release(c,entry);}}
  stats(){return {closed:this.closing,accepted:this.accepted,rejected:this.rejected,delivered:this.delivered,failed:this.failed,pendingDeliveries:this.pending,pendingBytes:this.bytes,limits:{...this.limits},consumers:[...this.consumers.values()].map(c=>({id:c.id,pending:c.pending,running:c.running,active:c.active})),deadLetters:this.letters.map(d=>({...d}))};}
  close(options:{drain?:boolean;timeoutMs?:number}={}):Promise<{drained:boolean;pending:number}>{
    if(this.closingPromise)return this.closingPromise;
    const timeout=options.timeoutMs??5000;if(!Number.isFinite(timeout)||timeout<0||timeout>60000)throw Error('invalid_close_timeout');this.closing=true;
    this.closingPromise=new Promise(resolve=>{
      let finished=false;let timer:NodeJS.Timeout|undefined;
      const finish=(drained:boolean)=>{if(finished)return;finished=true;if(timer)clearTimeout(timer);this.completion=undefined;
        for(const c of this.consumers.values()){c.active=false;c.abort.abort();this.discard(c,'shutdown');if(!c.running)this.consumers.delete(c.id);}
        resolve({drained,pending:this.pending});};
      this.completion=()=>finish(true);
      if(options.drain===false||!this.pending){finish(!this.pending);return;}
      timer=setTimeout(()=>finish(false),timeout);
    });return this.closingPromise;
  }
}
