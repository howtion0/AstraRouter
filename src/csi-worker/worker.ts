import {parentPort} from 'node:worker_threads';
import {preflight} from './diagnostics.js';
const abort=new AbortController();let busy=false;
if(parentPort) {
 parentPort.postMessage({type:'ready',module:'csi',role:'diagnostics',captureImplemented:false,protocol:1});
 parentPort.on('message',async(message:unknown)=>{
  if(!message || typeof message!=='object')return;
  const m=message as {type?:string;id?:string};
  if(m.type==='shutdown'){abort.abort();parentPort!.postMessage({type:'shutdown',id:m.id,ok:true});parentPort!.close();return;}
  if(m.type!=='status'&&m.type!=='preflight'){parentPort!.postMessage({type:'error',id:m.id,error:'csi_ftm_capture_not_implemented'});return;}
  if(busy){parentPort!.postMessage({type:'error',id:m.id,error:'preflight_busy'});return;}
  busy=true;
  try {const data=await preflight(abort.signal);if(!abort.signal.aborted)parentPort!.postMessage({type:'status',id:m.id,data});}
  catch {if(!abort.signal.aborted)parentPort!.postMessage({type:'error',id:m.id,error:'preflight_failed'});}
  finally {busy=false;}
 });
}
