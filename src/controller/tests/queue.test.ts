import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWake, canWake } from '../queue.js';
const now = Date.parse('2026-11-28T00:00:00Z');
const request = { id: '12345678-1234-1234-1234-123456789abc', createdAt: new Date(now).toISOString(), expiresAt: new Date(now + 600000).toISOString(), reason: 'test', context: 'healthy' };
test('only bounded fresh requests can reach the cloud', () => {
  assert.equal(parseWake(request, now).id, request.id);
  assert.throws(() => parseWake({...request, context: 'x'.repeat(1501)}, now));
  assert.throws(() => parseWake({...request, context: 'Bearer fake'}, now));
  assert.throws(() => parseWake({...request, id: '../test'}, now));
  assert.throws(() => parseWake(request, now + 600001));
});
test('cloud budget is bounded even if producer repeats wake messages', () => {
  assert.equal(canWake({day:'2026-11-28',count:6,lastAt:0}, now), false);
  assert.equal(canWake({day:'2026-11-27',count:6,lastAt:0}, now), true);
  assert.equal(canWake({day:'2026-11-28',count:0,lastAt:now-1000}, now), false);
});
