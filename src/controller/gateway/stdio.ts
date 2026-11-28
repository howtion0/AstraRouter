import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { basename, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Bus, normalizeEnvelope, type Envelope, type Receipt } from '../message-bus/index.js';
import { normalizeDeviceMessage } from './index.js';
export interface NativeRegistration {
  id:string; executable:string; args?:string[];
  /** Explicitly registered data operations; this is not a shell-command API. */
  inputTypes?:string[];
}
/** Opt-in POSIX native plugin adapter. Never created or started by an HTTP command body. */
export class ExternalProcessAdapter {
  private child?:ChildProcessWithoutNullStreams; private starting=false; private stopping=false;
  private stopPromise?:Promise<void>; private closed?:Promise<void>; private abortCleanup?:()=>void;
  private buffer=Buffer.alloc(0); private queue:{line:string;bytes:number}[]=[]; private writing=false;
  private queuedBytes=0; private queuedCount=0; private received=0; private sent=0; private rejected=0; private failed=0;
  private stderrBytes=0; private lastError=''; private exitCode:number|null=null;
  private window=0; private rateCount=0;
  private readonly registration:Readonly<Required<NativeRegistration>>;
  constructor(registration:NativeRegistration,private readonly bus:Bus){
    if(!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,47}$/.test(registration.id)||!isAbsolute(registration.executable))throw Error('invalid_native_registration');
    const args=registration.args??[],inputTypes=registration.inputTypes??['device.poll'];
    if(args.length>32||args.some(s=>typeof s!=='string'||s.length>4096||s.includes('\0'))||Buffer.byteLength(JSON.stringify(args))>16384)throw Error('invalid_native_arguments');
    if(inputTypes.length>32||inputTypes.some(s=>!/^[a-zA-Z0-9_.:-]{1,80}$/.test(s)))throw Error('invalid_native_input_types');
    this.registration=Object.freeze({id:registration.id,executable:registration.executable,args:[...args],inputTypes:[...inputTypes]});
  }
  async start(signal?:AbortSignal):Promise<void>{
    if(this.child||this.starting||this.stopping)throw Error('native_already_started_or_stopped');
    if(signal?.aborted)throw Error('aborted');
    if(process.platform==='win32')throw Error('native_adapter_requires_posix_process_groups');
    this.starting=true;
    try{
      const executable=await realpath(this.registration.executable);
      const forbidden=/^(?:node(?:js)?(?:[.-].*)?|bash|sh|dash|zsh|fish|ksh|env|sudo|su)$/i;
      if(forbidden.test(basename(executable))||forbidden.test(basename(this.registration.executable)))throw Error('use_worker_for_typescript_no_shell_launcher');
      if(signal?.aborted||this.stopping)throw Error('aborted');
      const child=spawn(executable,this.registration.args,{shell:false,detached:true,stdio:['pipe','pipe','pipe'],env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8'}});
      this.child=child;
      this.closed=new Promise<void>(resolve=>child.once('close',()=>{this.buffer=Buffer.alloc(0);this.abortCleanup?.();this.child=undefined;resolve();}));
      child.once('exit',code=>{this.exitCode=code;this.stopping=true;this.clearQueue();this.killGroup(child,'SIGKILL');});
      child.once('error',()=>{this.lastError='native_process_error';this.failed++;this.stopping=true;this.clearQueue();});
      child.stdout.on('data',(chunk:Buffer)=>this.receive(chunk));
      child.stdout.on('end',()=>{if(this.buffer.length)this.fault('unterminated_json_line');});
      child.stderr.on('data',(chunk:Buffer)=>{this.stderrBytes+=chunk.length;}); // Count and discard, never log untrusted secrets.
      if(signal){const abort=()=>{void this.stop();};signal.addEventListener('abort',abort,{once:true});this.abortCleanup=()=>signal.removeEventListener('abort',abort);if(signal.aborted)abort();}
      await new Promise<void>((resolve,reject)=>{child.once('spawn',resolve);child.once('error',()=>reject(Error('native_spawn_failed')));});
    }finally{this.starting=false;}
  }
  private receive(chunk:Buffer){
    if(this.stopping)return;
    this.buffer=Buffer.concat([this.buffer,chunk]);
    let index:number;
    while((index=this.buffer.indexOf(10))>=0){
      if(index>16384){this.fault('stdout_line_too_large');return;}
      const line=this.buffer.subarray(0,index);this.buffer=this.buffer.subarray(index+1);
      const now=Math.floor(Date.now()/1000);if(now!==this.window){this.window=now;this.rateCount=0;}
      if(++this.rateCount>32){this.fault('stdout_rate_exceeded');return;}
      try{
        const raw=normalizeEnvelope(JSON.parse(line.toString('utf8')));
        const normalized=normalizeDeviceMessage(raw,this.registration.id);
        const message:Envelope={...normalized,id:raw.id,source:'process:'+this.registration.id,...(raw.correlationId?{correlationId:raw.correlationId}:{})};
        const receipt=this.bus.publish(message);
        if(!receipt.accepted){this.rejected++;this.fault('bus_'+receipt.reason);return;}
        this.received++;
      }catch{this.rejected++;this.fault('invalid_native_envelope');return;}
    }
    if(this.buffer.length>16384)this.fault('stdout_line_too_large');
    // Copy the small remainder so it does not retain a much larger Node stream chunk.
    else this.buffer=Buffer.from(this.buffer);
  }
  send(input:unknown):Receipt {
    let id:string=randomUUID();const reject=(reason:string)=>{this.rejected++;return {accepted:false,id,reason};};
    if(!this.child||this.stopping)return reject('native_not_running');
    let message:Envelope;try{message=normalizeEnvelope(input);id=message.id;}catch{return reject('invalid_envelope');}
    if(!this.registration.inputTypes.includes(message.type))return reject('unsupported_native_input_type');
    if(message.target && message.target!=='process:'+this.registration.id)return reject('wrong_native_target');
    const line=JSON.stringify(message)+'\n',bytes=Buffer.byteLength(line);
    if(this.queuedCount>=32||this.queuedBytes+bytes>256*1024)return reject('backpressure');
    this.queue.push({line,bytes});this.queuedCount++;this.queuedBytes+=bytes;setImmediate(()=>this.flush());return {accepted:true,id};
  }
  private flush(){
    if(this.writing||this.stopping||!this.child)return;const entry=this.queue.shift();if(!entry)return;
    this.writing=true;this.child.stdin.write(entry.line,error=>{
      this.writing=false;this.queuedCount--;this.queuedBytes-=entry.bytes;
      if(error){this.failed++;this.fault('stdin_write_failed');}else this.sent++;
      setImmediate(()=>this.flush());
    });
  }
  private clearQueue(){for(const entry of this.queue.splice(0)){this.failed++;this.queuedCount--;this.queuedBytes-=entry.bytes;}}
  private killGroup(child:ChildProcessWithoutNullStreams,signal:NodeJS.Signals){if(!child.pid)return;try{process.kill(-child.pid,signal);}catch(error){if((error as NodeJS.ErrnoException).code!=='ESRCH')this.lastError='native_signal_failed';}}
  private fault(reason:string){this.lastError=reason;this.failed++;this.buffer=Buffer.alloc(0);void this.stop();}
  stop():Promise<void>{
    if(this.stopPromise)return this.stopPromise;this.stopping=true;this.clearQueue();
    const child=this.child;if(!child)return Promise.resolve();
    this.stopPromise=(async()=>{this.killGroup(child,'SIGTERM');const timer=setTimeout(()=>this.killGroup(child,'SIGKILL'),1500);try{await this.closed;}finally{clearTimeout(timer);this.abortCleanup?.();}})();return this.stopPromise;
  }
  status(){return {id:this.registration.id,pid:this.child?.pid??null,running:Boolean(this.child)&&!this.stopping,starting:this.starting,stopping:this.stopping,received:this.received,sent:this.sent,rejected:this.rejected,failed:this.failed,pending:this.queuedCount,pendingBytes:this.queuedBytes,stderrBytes:this.stderrBytes,lastError:this.lastError,exitCode:this.exitCode};}
}
