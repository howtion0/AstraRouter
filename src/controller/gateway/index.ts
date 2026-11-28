import { randomUUID } from 'node:crypto';
import { boundedJSON, normalizeEnvelope, record, type Envelope } from '../message-bus/index.js';
function text(value:unknown,name:string,max:number):string {if(typeof value!=='string'||value.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))throw Error('invalid_'+name);return value;}
function identity(value:string):string {if(!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,63}$/.test(value))throw Error('invalid_producer_identity');return value;}
function keys(r:Record<string,unknown>,allowed:string[]){if(Object.keys(r).some(k=>!allowed.includes(k)))throw Error('unsupported_payload_field');}
function optionalText(r:Record<string,unknown>,out:Record<string,unknown>,key:string,max:number){if(r[key]!==undefined)out[key]=text(r[key],key,max);}
function number(r:Record<string,unknown>,out:Record<string,unknown>,key:string,min:number,max:number){if(r[key]!==undefined){if(typeof r[key]!=='number'||!Number.isFinite(r[key])||r[key]<min||r[key]>max)throw Error('invalid_'+key);out[key]=r[key];}}
function boolean(r:Record<string,unknown>,out:Record<string,unknown>,key:string){if(r[key]!==undefined){if(typeof r[key]!=='boolean')throw Error('invalid_'+key);out[key]=r[key];}}
function noBulkData(value:unknown):void {
  if(!value||typeof value!=='object')return;
  for(const [key,child] of Object.entries(value)){if(/^(matrix|csiMatrix|rawCsi|rawSamples|packet|packets|frameBytes|captureBytes)$/i.test(key))throw Error('bulk_data_not_allowed');noBulkData(child);}
}
function envelope(type:string,source:string,payload:unknown,correlationId?:string):Envelope {return normalizeEnvelope({id:randomUUID(),type,source,createdAt:new Date().toISOString(),payload,...(correlationId?{correlationId}:{})});}
/** Called only after transport authentication. Caller identity wins; input.source/target are never trusted. */
export function normalizeDeviceMessage(input:unknown,authenticatedSource:string):Envelope {
  const source='device:'+identity(authenticatedSource),r=record(boundedJSON(input,8192));
  const type=text(r.type,'type',80),p=record(r.payload),out:Record<string,unknown>={};
  const fields:Record<string,string[]>={
    'device.status':['kind','summary','online','battery','temperature','uptimeSeconds'],
    'csi.summary':['kind','summary','present','confidence','stationCount','sampleCount','windowMs'],
    'device.alert':['kind','summary','severity'],
  };
  if(!Object.hasOwn(fields,type))throw Error('unsupported_device_type');keys(p,fields[type]!);
  optionalText(p,out,'kind',80);optionalText(p,out,'summary',800);
  boolean(p,out,'online');boolean(p,out,'present');number(p,out,'battery',0,100);number(p,out,'temperature',-100,200);number(p,out,'uptimeSeconds',0,1e10);
  number(p,out,'confidence',0,1);number(p,out,'stationCount',0,4096);number(p,out,'sampleCount',0,1e9);number(p,out,'windowMs',0,3600000);
  if(p.severity!==undefined){if(!['info','warning','critical'].includes(String(p.severity)))throw Error('invalid_severity');out.severity=p.severity;}
  return envelope(type,source,out);
}
/** Worker reports are data. No type here represents arbitrary tools, shell commands, or raw CSI matrices. */
export function workerMessage(name:string,input:unknown):Envelope {
  const source='worker:'+identity(name),r=record(boundedJSON(input)),type=text(r.type,'worker_type',32),out:Record<string,unknown>={};
  if(!['ready','status','wake','result','diagnostic'].includes(type))throw Error('unsupported_worker_type');
  if(type==='ready'){
    for(const key of ['module','role','backend'])optionalText(r,out,key,80);
    number(r,out,'port',1,65535);number(r,out,'protocol',0,100);boolean(r,out,'captureImplemented');
  } else if(type==='status'){
    // Existing workers produce structured read-only diagnostics, bounded independently of the bus.
    out.data=boundedJSON(r.data??{},12*1024);noBulkData(out.data);
  } else if(type==='wake'){
    const q=record(r.request);keys(q,['id','createdAt','expiresAt','reason','context']);const request:Record<string,unknown>={};
    for(const [key,max] of [['id',128],['createdAt',40],['expiresAt',40],['reason',300],['context',1500]] as const)request[key]=text(q[key],key,max);
    // This only announces a durable queue entry; the scheduler still validates expiry and budget.
    out.request=request;
  } else if(type==='result'){
    for(const [key,max] of [['status',20],['category',80],['message',800],['text',8000],['model',120],['provider',80],['stopReason',80]] as const)optionalText(r,out,key,max);
    for(const key of ['httpStatus','turns','elapsedMs'])number(r,out,key,0,1e9);
    if(r.usage!==undefined)out.usage=boundedJSON(r.usage,2048);
  } else {
    optionalText(r,out,'kind',80);optionalText(r,out,'summary',800);optionalText(r,out,'code',80);
  }
  const correlation=r.id===undefined?undefined:text(r.id,'correlationId',128);
  return envelope('worker.'+type,source,out,correlation);
}
