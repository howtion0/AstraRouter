import { Worker, type WorkerOptions } from 'node:worker_threads';
import type { Readable } from 'node:stream';
import { redact } from '../event-log/index.js';

export type WorkerPhase = 'stopped' | 'starting' | 'running' | 'stopping' | 'backoff' | 'disabled' | 'failed';
export interface WorkerDefinition {
  entry: URL;
  heapMb: number;
  critical: boolean;
  enabled?: boolean;
}
export interface WorkerStatus {
  name: string;
  enabled: boolean;
  critical: boolean;
  phase: WorkerPhase;
  ready: boolean;
  threadId: number | null;
  generation: number;
  restarts: number;
  lastExitCode: number | null;
  lastError: string | null;
  diagnosticErrors: number;
  diagnosticDroppedLines: number;
}
export interface CriticalFailure {
  name: string;
  reason: 'unexpected_exit' | 'worker_error' | 'start_error' | 'stop_timeout' | 'terminate_error';
  exitCode?: number;
  nativeCleanupGuaranteed: false;
}
export interface WorkerHandle {
  readonly threadId: number;
  readonly stdout?: Readable | null;
  readonly stderr?: Readable | null;
  on(event: string, listener: (...args: any[]) => void): unknown;
  postMessage(message: unknown): void;
  terminate(): Promise<number>;
}
export interface Scheduler {
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}
export interface SupervisorOptions {
  onCriticalFailure: (failure: CriticalFailure) => void | Promise<void>;
  onMessage?: (name: string, message: unknown) => void;
  onStateChange?: (status: WorkerStatus) => void;
  env?: NodeJS.ProcessEnv;
  workerFactory?: (entry: URL, options: WorkerOptions) => WorkerHandle;
  scheduler?: Scheduler;
  restartBaseMs?: number;
  maxRestarts?: number;
  shutdownTimeoutMs?: number;
  terminationGraceMs?: number;
}

/** Workers receive independent env copies, never SHARE_ENV or credential values. */
export function cleanWorkerEnvironment(source: NodeJS.ProcessEnv): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || /KEY|TOKEN|PASSWORD|SECRET|CREDENTIAL|AUTH|COOKIE|PRIVATE|DSN|CONNECTION_STRING/i.test(key)) continue;
    if (/-----BEGIN .*PRIVATE KEY-----|sk-[A-Za-z0-9_-]{20,}/.test(value)) continue;
    if (/[?&](?:api[_-]?key|token|secret|password|signature|authorization)=/i.test(value)) continue;
    try {
      const url = new URL(value);
      if (url.username || url.password) continue;
    } catch { /* Ordinary non-URL env values are allowed. */ }
    result[key] = value;
  }
  return result;
}

interface Run {
  worker: WorkerHandle;
  generation: number;
  stopping: boolean;
  exited: boolean;
  exit: Promise<void>;
  resolveExit: () => void;
  stop?: Promise<void>;
}
interface RecordState {
  definition: WorkerDefinition;
  status: WorkerStatus;
  current?: Run;
  restartTimer?: unknown;
}
const nativeScheduler: Scheduler = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: timer => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

/** Long-lived Worker registry only. One-shot cloud jobs must not register here. */
export class Supervisor {
  private readonly records = new Map<string, RecordState>();
  private readonly scheduler: Scheduler;
  private readonly factory: NonNullable<SupervisorOptions['workerFactory']>;
  private readonly environment: Record<string, string>;
  private readonly restartBaseMs: number;
  private readonly maxRestarts: number;
  private readonly shutdownTimeoutMs: number;
  private readonly terminationGraceMs: number;
  private started = false;
  private closed = false;
  private fatal = false;
  private stopping?: Promise<void>;

  constructor(private readonly options: SupervisorOptions) {
    this.scheduler = options.scheduler ?? nativeScheduler;
    this.factory = options.workerFactory ?? ((entry, config) => new Worker(entry, config));
    this.environment = cleanWorkerEnvironment(options.env ?? process.env);
    this.restartBaseMs = this.duration(options.restartBaseMs ?? 1_000, 'restartBaseMs');
    this.shutdownTimeoutMs = Math.min(12_000, this.duration(options.shutdownTimeoutMs ?? 12_000, 'shutdownTimeoutMs'));
    this.terminationGraceMs = Math.min(1_000, this.duration(options.terminationGraceMs ?? 1_000, 'terminationGraceMs'));
    const retries = options.maxRestarts ?? 3;
    if (!Number.isInteger(retries) || retries < 0 || retries > 3) throw new Error('maxRestarts must be 0..3');
    this.maxRestarts = retries;
  }

  register(name: string, definition: WorkerDefinition): void {
    if (this.started || this.closed || this.fatal) throw new Error('Register workers before start');
    if (!/^[a-z][a-z0-9_-]{0,47}$/.test(name) || this.records.has(name)) throw new Error('Invalid or duplicate worker name');
    if (!(definition.entry instanceof URL) || !Number.isInteger(definition.heapMb) || definition.heapMb < 1) throw new Error('Invalid worker definition');
    const enabled = definition.enabled ?? true;
    this.records.set(name, {
      definition: { ...definition, entry: new URL(definition.entry.href) },
      status: {
        name, enabled, critical: definition.critical || name === 'router' || name === 'tunnel',
        phase: enabled ? 'stopped' : 'disabled', ready: false, threadId: null,
        generation: 0, restarts: 0, lastExitCode: null, lastError: null,
        diagnosticErrors: 0, diagnosticDroppedLines: 0,
      },
    });
  }

  async start(): Promise<void> {
    if (this.closed || this.fatal) throw new Error('Supervisor is stopped');
    if (this.started) return;
    this.started = true;
    for (const record of this.records.values()) if (record.status.enabled) this.spawn(record);
  }

  async enable(name: string, enabled: boolean): Promise<void> {
    const record = this.get(name);
    if (enabled && (this.closed || this.fatal)) throw new Error('Supervisor is stopped');
    const changed = record.status.enabled !== enabled;
    record.status.enabled = enabled;
    if (!enabled) {
      this.cancelRestart(record);
      const run = record.current;
      if (run) await this.stopRun(record, run);
      else { record.status.phase = this.closed ? 'stopped' : 'disabled'; this.notify(record); }
      return;
    }
    if (changed) { record.status.restarts = 0; record.status.lastError = null; }
    // A rapid disable -> enable waits for that exact old generation to finish.
    if (record.current?.stopping) await record.current.stop;
    if (!record.status.enabled || this.closed || this.fatal || !this.started) return;
    if (!record.current && record.restartTimer === undefined && (changed || record.status.phase !== 'failed')) this.spawn(record);
  }

  list(): WorkerStatus[] { return [...this.records.values()].map(record => ({ ...record.status })); }

  send(name: string, message: unknown): boolean {
    const record = this.get(name), run = record.current;
    if (!record.status.enabled || !run || run.stopping || run.exited || this.closed || this.fatal) return false;
    try { run.worker.postMessage(message); return true; } catch { return false; }
  }

  stopAll(): Promise<void> {
    if (this.stopping) return this.stopping;
    this.closed = true;
    this.started = false;
    const operations: Promise<void>[] = [];
    for (const record of this.records.values()) {
      record.status.enabled = false;
      this.cancelRestart(record);
      if (record.current) operations.push(this.stopRun(record, record.current));
      else { record.status.phase = 'stopped'; this.notify(record); }
    }
    this.stopping = Promise.all(operations).then(() => undefined);
    return this.stopping;
  }

  private spawn(record: RecordState): void {
    if (!this.started || this.closed || this.fatal || !record.status.enabled || record.current) return;
    record.status.generation++;
    record.status.phase = 'starting';
    record.status.ready = false;
    let worker: WorkerHandle;
    try {
      worker = this.factory(record.definition.entry, {
        env: { ...this.environment },
        stdout: true, stderr: true,
        resourceLimits: { maxOldGenerationSizeMb: record.definition.heapMb, maxYoungGenerationSizeMb: 8, stackSizeMb: 2 },
      });
    } catch {
      record.status.lastError = 'start_error';
      this.failed(record, 'start_error');
      return;
    }
    let resolveExit!: () => void;
    const run: Run = {
      worker, generation: record.status.generation, stopping: false, exited: false,
      exit: new Promise<void>(resolve => { resolveExit = resolve; }), resolveExit: () => resolveExit(),
    };
    record.current = run;
    record.status.threadId = worker.threadId;
    this.captureOutput(record, run, 'stdout', worker.stdout);
    this.captureOutput(record, run, 'stderr', worker.stderr);
    worker.on('online', () => {
      if (record.current !== run || run.stopping) return;
      record.status.phase = 'running'; this.notify(record);
    });
    worker.on('message', (message: unknown) => {
      if (record.current !== run || run.stopping || run.exited) return;
      if (message && typeof message === 'object' && 'type' in message && message.type === 'ready') {
        record.status.ready = true; record.status.phase = 'running'; this.notify(record);
      }
      this.options.onMessage?.(record.status.name, message);
    });
    worker.on('error', () => {
      if (record.current !== run || run.stopping) return;
      record.status.lastError = 'worker_error';
      if (record.status.critical) this.reportFatal(record, 'worker_error');
    });
    worker.on('exit', (code: number) => {
      if (run.exited) return;
      run.exited = true; run.resolveExit();
      // Never delete a newer generation because an old worker emitted a late exit.
      if (record.current !== run) return;
      record.current = undefined; record.status.threadId = null; record.status.ready = false;
      record.status.lastExitCode = code;
      if (run.stopping || !record.status.enabled || this.closed || this.fatal) {
        record.status.phase = this.closed || this.fatal ? 'stopped' : 'disabled'; this.notify(record); return;
      }
      this.failed(record, 'unexpected_exit', code);
    });
    this.notify(record);
  }

  private failed(record: RecordState, reason: CriticalFailure['reason'], code?: number): void {
    record.status.phase = 'failed';
    record.status.threadId = null;
    if (record.status.critical) { this.reportFatal(record, reason, code); this.notify(record); return; }
    if (record.status.restarts >= this.maxRestarts || this.closed || this.fatal || !record.status.enabled) { this.notify(record); return; }
    const delay = this.restartBaseMs * 2 ** record.status.restarts;
    record.status.restarts++;
    record.status.phase = 'backoff';
    const generation = record.status.generation;
    record.restartTimer = this.scheduler.setTimeout(() => {
      record.restartTimer = undefined;
      if (record.status.generation === generation && record.status.enabled && !this.closed && !this.fatal) this.spawn(record);
    }, delay);
    this.notify(record);
  }

  private stopRun(record: RecordState, run: Run): Promise<void> {
    if (run.stop) return run.stop;
    run.stopping = true; record.status.ready = false; record.status.phase = 'stopping';
    this.notify(record);
    // Assign before posting shutdown: parent callbacks may synchronously call stopAll.
    run.stop = Promise.resolve().then(() => this.finishStop(record, run));
    return run.stop;
  }

  private async finishStop(record: RecordState, run: Run): Promise<void> {
    if (run.exited) return;
    let posted = true;
    try { run.worker.postMessage({ type: 'shutdown' }); } catch { posted = false; }
    const graceful = run.exited || (posted && await this.beforeDeadline(run.exit, this.shutdownTimeoutMs));
    if (!graceful) {
      // Worker.terminate() only stops JS. Native descendants need whole-unit cleanup.
      this.reportFatal(record, 'stop_timeout');
      try { await this.beforeDeadline(run.worker.terminate(), this.terminationGraceMs); }
      catch { this.reportFatal(record, 'terminate_error'); }
    }
    if (record.current === run) {
      record.current = undefined; record.status.threadId = null; record.status.ready = false;
      record.status.phase = this.closed || this.fatal ? 'stopped' : 'disabled';
      this.notify(record);
    }
  }

  private captureOutput(record: RecordState, run: Run, kind: 'stdout' | 'stderr', stream?: Readable | null): void {
    if (!stream) return; // Fake workers and manually supplied handles may lack streams.
    const limit = 8192;
    let buffer = Buffer.alloc(0), dropping = false, privateKeyBlock = false;
    const emitLine = () => {
      const line = buffer.toString('utf8').replace(/\r$/, '');
      buffer = Buffer.alloc(0);
      if (record.current !== run || run.exited) return;
      const beginsKey = /-----BEGIN [^-]*PRIVATE KEY-----/.test(line);
      const endsKey = /-----END [^-]*PRIVATE KEY-----/.test(line);
      if (privateKeyBlock) { if (endsKey) privateKeyBlock = false; return; }
      if (beginsKey && !endsKey) privateKeyBlock = true;
      const summary = String(redact(line)).slice(0, 800);
      try { this.options.onMessage?.(record.status.name, { type: 'diagnostic', kind, summary }); }
      catch { record.status.diagnosticErrors++; }
    };
    stream.on('data', (chunk: Buffer | string) => {
      if (record.current !== run || run.exited) return;
      const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      let offset = 0;
      while (offset < data.length) {
        const newline = data.indexOf(10, offset), end = newline < 0 ? data.length : newline;
        const length = end - offset;
        if (!dropping && buffer.length + length > limit) {
          record.status.diagnosticDroppedLines++; record.status.diagnosticErrors++;
          buffer = Buffer.alloc(0); dropping = true;
        } else if (!dropping && length) {
          buffer = Buffer.concat([buffer, data.subarray(offset, end)], buffer.length + length);
        }
        if (newline < 0) break;
        if (!dropping) emitLine();
        dropping = false; offset = newline + 1;
      }
    });
    stream.on('end', () => { if (!dropping && buffer.length) emitLine(); buffer = Buffer.alloc(0); });
    stream.on('error', () => { record.status.diagnosticErrors++; buffer = Buffer.alloc(0); dropping = false; });
  }

  private async beforeDeadline(promise: Promise<unknown>, delay: number): Promise<boolean> {
    let timer: unknown;
    try {
      return await Promise.race([
        promise.then(() => true),
        new Promise<boolean>(resolve => { timer = this.scheduler.setTimeout(() => resolve(false), delay); }),
      ]);
    } finally { if (timer !== undefined) this.scheduler.clearTimeout(timer); }
  }

  private reportFatal(record: RecordState, reason: CriticalFailure['reason'], exitCode?: number): void {
    if (this.fatal) return;
    this.fatal = true;
    for (const item of this.records.values()) this.cancelRestart(item);
    // Required callback owns a bounded process exit; this module never calls process.exit.
    try {
      Promise.resolve(this.options.onCriticalFailure({ name: record.status.name, reason, exitCode, nativeCleanupGuaranteed: false })).catch(() => {});
    } catch { /* A callback failure never permits more workers/restarts. */ }
  }

  private cancelRestart(record: RecordState): void {
    if (record.restartTimer !== undefined) this.scheduler.clearTimeout(record.restartTimer);
    record.restartTimer = undefined;
  }
  private get(name: string): RecordState {
    const record = this.records.get(name);
    if (!record) throw new Error('Unknown worker');
    return record;
  }
  private notify(record: RecordState): void { this.options.onStateChange?.({ ...record.status }); }
  private duration(value: number, name: string): number {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error('Invalid ' + name);
    return value;
  }
}
