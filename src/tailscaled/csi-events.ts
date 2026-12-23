type Frame = {seq:number;elapsed:number;score:number|null};
type Snapshot = {state:string;captureId?:string;sourceId?:number;frames:Frame[];frameCount?:number};
function quantile(values:number[],q:number){const a=[...values].sort((x,y)=>x-y);return a[Math.floor((a.length-1)*q)]!;}
export class CsiEvents{
  private identity="";
  private lastSeq=0;
  private started=0;
  private baseline:number[]=[];
  private threshold?:number;
  private lastMotion=0;
  private windows=0;
  private state="waiting";
  private lastPublished=0;
  update(s:Snapshot,now=Date.now()){
    if(s.state!=="live"||!s.captureId||s.sourceId===undefined||!s.frames.length){
      this.identity="";this.state="waiting";return;
    }
    const identity=s.captureId+"/"+s.sourceId,latest=s.frames.at(-1)!;
    if(identity!==this.identity||latest.seq<this.lastSeq){
      this.identity=identity;this.lastSeq=latest.seq;this.started=now;this.baseline=[];this.threshold=undefined;this.lastMotion=0;this.windows=0;this.state="calibrating";return;
    }
    const fresh=s.frames.filter(f=>f.seq>this.lastSeq&&f.score!==null&&Number.isFinite(f.score));
    this.lastSeq=latest.seq;
    if(this.threshold===undefined){
      this.baseline.push(...fresh.map(f=>f.score!));this.baseline=this.baseline.slice(-512);
      if(now-this.started<12000||this.baseline.length<30)return;
      this.threshold=Math.max(.001,quantile(this.baseline,.95)*1.35);
    }
    const values=s.frames.filter(f=>f.score!==null&&Number.isFinite(f.score)&&latest.elapsed-f.elapsed<=1.2).map(f=>f.score!);
    if(fresh.length&&values.length>=8){
      this.windows=quantile(values,.75)>this.threshold&&values.filter(v=>v>this.threshold!).length>=3?this.windows+1:0;
      if(this.windows>=2)this.lastMotion=now;
    }
    const next=this.lastMotion&&now-this.lastMotion<=2000?"activity":"quiet";
    if(next===this.state||now-this.lastPublished<10000)return;
    this.state=next;this.lastPublished=now;
    return {type:"csi.summary",payload:{kind:next==="activity"?"csi-activity":"csi-quiet",
      summary:next==="activity"?"无线信道发生明显变化，疑似活动，未确认人体存在。":"无线信道相对稳定，未检测到明显活动。",
      sampleCount:values.length,windowMs:1200,stationCount:1}};
  }
}
