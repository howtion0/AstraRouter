import { readdir, open, stat, access } from 'node:fs/promises';
import { join } from 'node:path';

type Frame={seq:number;elapsed:number;amplitudes:number[][];shape:number[];score:number|null;rate?:string;bandwidth?:number};
function median(a:number[]){const sorted=[...a].sort((x,y)=>x-y);const mid=Math.floor(sorted.length/2);return sorted.length%2?sorted[mid]!:(sorted[mid-1]!+sorted[mid]!)/2;}
function vector(frame:Frame){
  const values=frame.amplitudes.map(row=>row.map(x=>Math.log1p(x)));
  const centers=values.map(median);
  return values.flatMap((row,i)=>row.map(x=>x-centers[i]!)).concat(centers.slice(1).map(m=>(m-centers[0]!)*3));
}
export async function csiSnapshot(root='/var/lib',limit=12,maxBytes=10*1024,liveOnly=false){
  try{
    const names=(await readdir(root)).filter(x=>/^astra-csi-trial\.motion-\d+$/.test(x)).sort((a,b)=>Number(b.split('-').at(-1))-Number(a.split('-').at(-1)));
    const name=names[0];
    if(!name)return {state:'no_data',frames:[]};
    const directory=join(root,name), file=join(directory,'live.jsonl');
    const info=await stat(file);
    if(!info.isFile()||info.size===0)return {state:'waiting',frames:[]};
    const restored=await access(join(directory,'restored')).then(()=>true,()=>false);
    const live=!restored&&Date.now()-info.mtimeMs<(liveOnly?3000:12000);
    if(liveOnly&&!live)return {state:'waiting',frames:[]};
    const fd=await open(file,'r');
    let data='';
    try{const size=Math.min(info.size,128*1024);const buf=Buffer.alloc(size);const read=await fd.read(buf,0,size,info.size-size);data=buf.subarray(0,read.bytesRead).toString('utf8');}finally{await fd.close();}
    const sourceFrames:any[]=[];
    for(const line of data.split('\n')){
      try{
        const x=JSON.parse(line);
        if(x.event!=='frame'||!Number.isSafeInteger(x.seq)||!Number.isFinite(x.elapsed)||!Array.isArray(x.shape)||x.shape.length!==3||
          x.shape.some((n:unknown)=>!Number.isSafeInteger(n)||Number(n)<1)||x.shape[0]*x.shape[1]>4||x.shape[2]>64||
          !Array.isArray(x.amplitudes)||x.amplitudes.length!==x.shape[0]*x.shape[1]||
          !x.amplitudes.every((row:unknown)=>Array.isArray(row)&&row.length===x.shape[2]&&row.every(n=>Number.isFinite(n)&&n>=0)))continue;
        sourceFrames.push(x);
      }catch{/* truncated or non-frame records */}
    }
    const latest=sourceFrames.at(-1);
    if(!latest)return {state:'waiting',frames:[]};
    const same=sourceFrames.filter(f=>f.sourceEpoch===latest.sourceEpoch&&String(f.shape)===String(latest.shape)&&f.rate===latest.rate&&f.bandwidth===latest.bandwidth);
    const frames:Frame[]=[];
    let previous:number[]|undefined,previousTime=0;
    for(const f of same.slice(-(limit+1))){
      const frame:Frame={seq:f.seq,elapsed:f.elapsed,shape:f.shape,
        amplitudes:f.amplitudes.map((r:number[])=>r.map(x=>Math.min(100000,Math.round(x*10)/10))),score:null};
      const v=vector(frame);
      if(previous&&v.length===previous.length&&frame.elapsed>previousTime&&frame.elapsed-previousTime<=1.5)
        frame.score=Math.round(Math.sqrt(v.reduce((sum,x,i)=>sum+(x-previous![i]!)**2,0)/v.length)*10000)/10000;
      previous=v;previousTime=frame.elapsed;frames.push(frame);
    }
    const bounded=frames.slice(-limit);
    while(bounded.length>1&&Buffer.byteLength(JSON.stringify(bounded))>maxBytes)bounded.shift();
    return {state:live?'live':'recorded',captureId:name,sourceId:Number(latest.sourceEpoch)||0,capturedAt:info.mtime.toISOString(),frameCount:latest.seq,shape:latest.shape,
      fps:live?same.filter(f=>f.elapsed>=latest.elapsed-1).length:0,frames:bounded};
  }catch{return {state:'no_data',frames:[]};}
}
