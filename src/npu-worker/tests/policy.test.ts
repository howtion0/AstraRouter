import {test} from 'node:test';import assert from 'node:assert/strict';import {parseDecision,pressure,safeSummary,failureBackoff} from '../policy.js';
test('only schema decisions accepted',()=>{assert.deepEqual(parseDecision('{"action":"record","reason":"normal"}'),{action:'record',reason:'normal'});for(const t of ['```json {}','{"action":"shell","reason":"x"}','{"action":"wake","reason":"x","command":"reboot"}'])assert.throws(()=>parseDecision(t));});
test('resource pressure skips',()=>{assert.equal(pressure(1000000,0),true);assert.equal(pressure(2000000,6),true);assert.equal(pressure(2000000,0),false);});
test('summaries bounded and redact credentials',()=>{assert.equal(safeSummary('sk-example-secret'),'[redacted]');assert.equal(safeSummary('a'.repeat(1000)).length,300);});
test('one wrapped JSON can be used but ambiguous objects cannot',()=>{assert.equal(parseDecision('CDATA[{"action":"ignore","reason":"healthy"}]').action,'ignore');assert.throws(()=>parseDecision('{"action":"ignore","reason":"a"} {"action":"wake","reason":"b"}'));});

test("failed events retry exponentially with bounded delay",()=>{assert.equal(failureBackoff(0).delayMs,60000);assert.equal(failureBackoff(1).delayMs,120000);assert.equal(failureBackoff(10).delayMs,900000);assert.equal(failureBackoff(NaN).delayMs,60000);});
