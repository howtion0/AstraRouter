import test from "node:test";
import assert from "node:assert/strict";
import {createActivityDetector} from "../web/app.js";

function sample(seq, score, key="test") {
  return {
    captureId:key,sourceId:1,frames:Array.from({length:20},(_,i)=>({seq:seq-19+i,elapsed:(seq-19+i)/20,score})),
  };
}
test("calibrates, detects active changes, holds, clears and rejects stale data",()=>{
  const d=createActivityDetector();
  assert.equal(d.update(sample(20,.02),true,1000).state,"calibrating");
  for(let i=1;i<=12;i++)d.update(sample(20+i*20,.02),true,1000+i*1000);
  assert.equal(d.update(sample(280,.02),true,14000).state,"quiet");
  d.update(sample(300,.2),true,15000);
  assert.equal(d.update(sample(320,.2),true,16000).state,"activity");
  assert.equal(d.update(sample(340,.02),true,17500).state,"activity");
  assert.equal(d.update(sample(360,.02),true,18500).state,"quiet");
  assert.equal(d.update(sample(360,.02),false,26000).state,"waiting");
  assert.equal(d.update(sample(20,.02,"new"),true,27000).state,"calibrating");
});
