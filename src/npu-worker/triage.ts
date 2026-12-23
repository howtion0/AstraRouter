import {access} from "node:fs/promises";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {fileURLToPath} from "node:url";
import {infer} from "./inference.js";
import {parseDecision,safeSummary,type Decision} from "./policy.js";
const exec=promisify(execFile);
const native=fileURLToPath(new URL("../native/rknn-decision/triage",import.meta.url));
const model=fileURLToPath(new URL("../native/rknn-decision/decision.rknn",import.meta.url));
export type TriageResult=Decision&{engine:"rknn-npu"|"rkllm"|"rule-fallback";confidence?:number;runMicros?:number};
type Event={kind:string;summary:string};
export function eventFeatures(event:Event):{features:number[];expected:Decision}{
  let data:Record<string,unknown>={};
  try{const parsed=JSON.parse(event.summary);if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed))data=parsed;}catch{}
  const kind=event.kind;
  const critical=data.severity==="critical"||kind==="demo-review";
  const alert=critical||data.severity==="warning"||kind==="network-failure";
  const routine=!alert&&["self-test","network-healthy","csi-quiet","routine"].includes(kind);
  const observation=!alert&&!routine&&["csi-activity","csi.summary","device.status","network-status","motion"].includes(kind);
  const unknown=!alert&&!routine&&!observation;
  const motion=typeof data.confidence==="number"?Math.max(0,Math.min(1,data.confidence)):observation?.6:0;
  const features=[routine?1:0,observation?1:0,alert?1:0,alert?.9:.1,alert?.9:.2,motion,alert?.8:.1,unknown?1:0];
  const expected:Decision=alert?{action:"wake",reason:"复杂或高优先级事件，需要 Pi Agent 审阅"}:
    routine?{action:"ignore",reason:"常规健康状态"}:{action:"record",reason:"记录环境状态变化"};
  return {features,expected};
}
export async function decide(skills:string,event:Event,signal:AbortSignal):Promise<TriageResult>{
  const {features,expected}=eventFeatures(event);
  try{
    await Promise.all([access(native),access(model)]);
    const {stdout}=await exec(native,[model,...features.map(x=>x.toFixed(4))],{timeout:5000,maxBuffer:4096,signal});
    const result=JSON.parse(stdout);
    const action=(["ignore","record","wake"] as const)[result.classId];
    if(!action||!Number.isFinite(result.confidence)||result.confidence<.55)throw Error("rknn_low_confidence");
    // A critical local safety rule cannot be suppressed by a low-cost classifier.
    if(expected.action==="wake"&&action!=="wake")throw Error("rknn_critical_disagreement");
    return {action,reason:action===expected.action?expected.reason:"结构化事件分类结果",engine:"rknn-npu",confidence:result.confidence,runMicros:result.runMicros};
  }catch(error){
    if(signal.aborted)throw error;
    if(process.env.ASTRA_NPU_LEGACY_LLM==="true"){
      try{return {...parseDecision(await infer(skills,event,signal)),engine:"rkllm"};}
      catch{if(signal.aborted)throw error;}
    }
    return {...expected,engine:"rule-fallback",reason:expected.reason+"；NPU 分类器不可用，使用规则兜底"};
  }
}
