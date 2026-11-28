import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { Supervisor, cleanWorkerEnvironment, type Scheduler, type WorkerHandle, type CriticalFailure } from '../supervisor/index.js';
import type { WorkerOptions } from 'node:worker_threads';

class Clock implements Scheduler {
  timers = new Map<number, { fn: () => void; delay: number }>();
  id = 0;
  setTimeout(fn: () => void, delay: number): unknown { const id = ++this.id; this.timers.set(id, { fn, delay }); return id; }
  clearTimeout(id: unknown): void { this.timers.delete(id as number); }
  fire(): number {
    const pair = [...this.timers][0]; assert.ok(pair, 'expected a pending timer');
    const [id, timer] = pair; this.timers.delete(id); timer.fn(); return timer.delay;
  }
}
class FakeWorker extends EventEmitter implements WorkerHandle {
  messages: unknown[] = [];
  terminationCalls = 0;
  graceful = true;
  hungTermination = false;
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  constructor(public threadId: number) { super(); }
  postMessage(message: unknown): void {
    this.messages.push(message);
    if ((message as { type?: string }).type === 'shutdown' && this.graceful) queueMicrotask(() => this.emit('exit', 0));
  }
  terminate(): Promise<number> {
    this.terminationCalls++;
    if (this.hungTermination) return new Promise(() => {});
    this.emit('exit', 1); return Promise.resolve(1);
  }
}
const entry = new URL('file:///worker.js');
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
function harness() {
  const workers: FakeWorker[] = [], options: WorkerOptions[] = [], failures: CriticalFailure[] = [], messages: unknown[] = [];
  const clock = new Clock();
  const supervisor = new Supervisor({
    scheduler: clock, env: { PATH: '/bin', DEEPSEEK_API_KEY: 'hidden', HTTPS_PROXY: 'http://127.0.0.1:17898' },
    workerFactory: (_entry, config) => { options.push(config); const worker = new FakeWorker(workers.length + 1); workers.push(worker); return worker; },
    onCriticalFailure: failure => { failures.push(failure); },
    onMessage: (name, message) => { messages.push({ name, message }); },
  });
  return { supervisor, workers, options, failures, messages, clock };
}

test('enabled registry, messages, env and heap limits; start/enable are idempotent', async () => {
  const h = harness();
  h.supervisor.register('npu', { entry, heapMb: 64, critical: false });
  h.supervisor.register('csi', { entry, heapMb: 16, critical: false, enabled: false });
  await h.supervisor.start(); await h.supervisor.start(); await h.supervisor.enable('npu', true);
  assert.equal(h.workers.length, 1);
  assert.equal(h.options[0]?.resourceLimits?.maxOldGenerationSizeMb, 64);
  assert.equal(h.options[0]?.stdout, true); assert.equal(h.options[0]?.stderr, true);
  assert.deepEqual(h.options[0]?.env, { PATH: '/bin', HTTPS_PROXY: 'http://127.0.0.1:17898' });
  h.workers[0]!.emit('message', { type: 'ready' });
  assert.equal(h.supervisor.list()[0]?.ready, true);
  assert.equal(h.supervisor.send('npu', { type: 'status' }), true);
  assert.equal(h.supervisor.send('csi', {}), false);
  assert.equal(h.messages.length, 1);
  await h.supervisor.enable('csi', true); assert.equal(h.workers.length, 2);
  await h.supervisor.stopAll(); assert.equal(h.clock.timers.size, 0);
});

test('noncritical workers get only three exponential retries', async () => {
  const h = harness(); h.supervisor.register('npu', { entry, heapMb: 32, critical: false }); await h.supervisor.start();
  for (const delay of [1000, 2000, 4000]) {
    h.workers.at(-1)!.emit('exit', 1);
    assert.equal(h.supervisor.list()[0]?.phase, 'backoff');
    assert.equal(h.clock.fire(), delay);
  }
  h.workers.at(-1)!.emit('exit', 1);
  assert.equal(h.workers.length, 4); assert.equal(h.clock.timers.size, 0);
  assert.equal(h.supervisor.list()[0]?.phase, 'failed'); assert.equal(h.failures.length, 0);
  await h.supervisor.enable('npu', true); assert.equal(h.workers.length, 4);
  await h.supervisor.enable('npu', false); await h.supervisor.enable('npu', true); assert.equal(h.workers.length, 5);
  await h.supervisor.stopAll();
});

test('disable cancels queued retries; rapid enable cannot race an old exit', async () => {
  const h = harness(); h.supervisor.register('csi', { entry, heapMb: 16, critical: false }); await h.supervisor.start();
  h.workers[0]!.emit('exit', 1);
  await h.supervisor.enable('csi', false); assert.equal(h.clock.timers.size, 0);
  await h.supervisor.enable('csi', true);
  const old = h.workers[1]!; old.graceful = false;
  const disabled = h.supervisor.enable('csi', false);
  const enabled = h.supervisor.enable('csi', true);
  assert.equal(h.workers.length, 2);
  old.emit('exit', 0); await disabled; await enabled;
  assert.equal(h.workers.length, 3);
  old.emit('exit', 1); old.emit('message', { type: 'ready' });
  assert.equal(h.supervisor.list()[0]?.threadId, 3);
  assert.equal(h.supervisor.list()[0]?.ready, false);
  await h.supervisor.stopAll();
});

test('router/tunnel are always critical; error+exit triggers whole-unit callback once', async () => {
  for (const name of ['router', 'tunnel']) {
    const h = harness(); h.supervisor.register(name, { entry, heapMb: 24, critical: false }); await h.supervisor.start();
    h.workers[0]!.emit('error', new Error('private failure details'));
    h.workers[0]!.emit('exit', 0);
    assert.equal(h.failures.length, 1);
    assert.equal(h.failures[0]?.nativeCleanupGuaranteed, false);
    assert.equal(h.failures[0]?.reason, 'worker_error');
    assert.equal(h.clock.timers.size, 0);
    await assert.rejects(h.supervisor.enable(name, true), /stopped/);
    await h.supervisor.stopAll();
  }
});

test('shutdown deadline terminates worker but reports native cleanup uncertainty and remains bounded', async () => {
  const h = harness(); h.supervisor.register('router', { entry, heapMb: 24, critical: true }); await h.supervisor.start();
  const worker = h.workers[0]!; worker.graceful = false; worker.hungTermination = true;
  const stopped = h.supervisor.stopAll(); await flush();
  assert.equal(h.clock.fire(), 12000); await flush();
  assert.equal(worker.terminationCalls, 1); assert.equal(h.failures[0]?.reason, 'stop_timeout');
  assert.equal(h.clock.fire(), 1000); await stopped;
  assert.equal(h.supervisor.list()[0]?.phase, 'stopped'); assert.equal(h.clock.timers.size, 0);
  worker.emit('exit', 1); assert.equal(h.failures.length, 1);
});

test('synchronous constructor failure is bounded and critical startup is reported', async () => {
  const clock = new Clock(), failures: CriticalFailure[] = [];
  const s = new Supervisor({ scheduler: clock, workerFactory: () => { throw new Error('private'); }, onCriticalFailure: f => { failures.push(f); } });
  s.register('router', { entry, heapMb: 24, critical: true }); await s.start();
  assert.equal(failures[0]?.reason, 'start_error'); assert.equal(clock.timers.size, 0);
  await s.stopAll();
});

test('credential-like keys and proxy userinfo never cross worker env boundary', () => {
  assert.deepEqual(cleanWorkerEnvironment({
    PATH: '/bin', ASTRA_STATE_DIR: '/var/lib/astra-router', AUTHORIZATION: 'hidden',
    sessionCookie: 'hidden', HTTP_PROXY: 'http://user:pass@proxy:8080',
    URL: 'https://host/?token=hidden', NORMAL: 'works', SECRET_FILE: '/private',
  }), { PATH: '/bin', ASTRA_STATE_DIR: '/var/lib/astra-router', NORMAL: 'works' });
});

test('stdout/stderr use redacted diagnostics and drop oversized lines with bounded accumulation', async () => {
  const h = harness(); h.supervisor.register('npu', { entry, heapMb: 32, critical: false }); await h.supervisor.start();
  const w = h.workers[0]!;
  w.stdout.write('Authorization: Bearer ');
  w.stdout.write('do-not-publish\n');
  w.stderr.write('x'.repeat(5000)); w.stderr.write('x'.repeat(5000)); w.stderr.write('\nnormal\n');
  w.stdout.write('-----BEGIN PRIVATE KEY-----\nbase64-private-material\n-----END PRIVATE KEY-----\n');
  const text = JSON.stringify(h.messages);
  assert.ok(!text.includes('do-not-publish')); assert.ok(!text.includes('base64-private-material'));
  assert.ok(text.includes('REDACTED')); assert.ok(text.includes('normal'));
  assert.equal(h.supervisor.list()[0]?.diagnosticDroppedLines, 1);
  assert.equal(h.supervisor.list()[0]?.diagnosticErrors, 1);
  assert.ok(h.messages.every(m => ((m as any).message.summary as string).length <= 800));
  await h.supervisor.stopAll();
});

test('real Worker runs in one process, routes diagnostics and shuts down gracefully', { timeout: 5000 }, async () => {
  const failures: CriticalFailure[] = [];
  const messages: unknown[] = [];
  let ready!: () => void, logged!: () => void, pong!: () => void;
  const readyPromise = new Promise<void>(resolve => { ready = resolve; });
  const loggedPromise = new Promise<void>(resolve => { logged = resolve; });
  const pongPromise = new Promise<void>(resolve => { pong = resolve; });
  const supervisor = new Supervisor({
    onCriticalFailure: failure => { failures.push(failure); },
    onMessage: (_name, message) => {
      messages.push(message);
      const type = (message as { type?: string }).type;
      if (type === 'ready') ready();
      if (type === 'diagnostic') logged();
      if (type === 'pong') pong();
    },
  });
  supervisor.register('fixture', { entry: new URL('../supervisor/tests/fixture-worker.js', import.meta.url), heapMb: 16, critical: false });
  try {
    await supervisor.start();
    await Promise.all([readyPromise, loggedPromise]);
    assert.ok(supervisor.list()[0]!.threadId! > 0);
    assert.equal(supervisor.send('fixture', { type: 'ping' }), true);
    await pongPromise;
    assert.ok(!JSON.stringify(messages).includes('fixture-not-a-real-secret'));
  } finally { await supervisor.stopAll(); }
  assert.deepEqual(failures, []);
  assert.equal(supervisor.list()[0]?.phase, 'stopped');
});
