import type {WakeRequest} from './queue.js';

export interface QueueOperations {
  claim(): Promise<WakeRequest|undefined>;
  reserveBudget(): Promise<boolean>;
  release(id:string): Promise<void>;
  finish(id:string,result:unknown): Promise<void>;
}

/** Recheck after every asynchronous hand-off; reservation is never refunded automatically. */
export async function consumeOne(queue:QueueOperations,allowed:()=>boolean,run:(task:WakeRequest)=>Promise<unknown>):Promise<string|undefined>{
  if(!allowed())return;
  const task=await queue.claim();if(!task)return;
  if(!allowed()){await queue.release(task.id);return;}
  let reserved:boolean;
  try{reserved=await queue.reserveBudget();}
  catch(error){await queue.release(task.id);throw error;}
  if(!reserved){await queue.release(task.id);return;}
  // The reservation may have hit disk while shutdown/pressure was signalled.
  // Preserve the conservative budget charge and explicitly finish without executing.
  if(!allowed()){await queue.finish(task.id,{status:'cancelled',category:'dispatch_blocked',executed:false});return task.id;}
  let result:unknown;
  try{result=await run(task);}catch{result={status:'fail',category:'worker_start_failed'};}
  await queue.finish(task.id,result);return task.id;
}

/** Config is durable before activation. A failed write must not silently enable a module. */
export async function persistThenApply<T>(next:T,persist:(next:T)=>Promise<void>,apply:(next:T)=>void):Promise<void>{
  await persist(next);apply(next);
}

/** An accepted result may still be queued when its Worker exits. First result wins. */
export class ResultGate {
  private accepted=false;
  private settled=false;
  constructor(private resolve:(value:unknown)=>void){}
  get pending(){return !this.settled;}
  get awaitingDelivery(){return this.accepted&&!this.settled;}
  accept(publish:()=>boolean):void{
    if(this.settled||this.accepted)return;
    if(publish())this.accepted=true;
    else this.fail('bus_backpressure');
  }
  deliver(value:unknown):void{if(this.settled)return;this.settled=true;this.resolve(value);}
  exited():void{if(!this.accepted)this.fail('worker_exit');}
  fail(category:string):void{this.deliver({status:'fail',category});}
}
