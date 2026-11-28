import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export type MemoryLevel = 'normal' | 'warning' | 'critical' | 'unknown';
export type MemoryAction = 'stop_new_work' | 'stop_agent_npu';
export interface MemorySample {
  sampledAt: string;
  level: MemoryLevel;
  availableKiB: number | null;
  rssBytes: number | null;
  psi: { available: boolean; someAvg10: number | null; fullAvg10: number | null };
  cgroup: {
    available: boolean;
    path: string | null;
    currentBytes: number | null;
    maxBytes: number | null;
    maxUnlimited: boolean | null;
    events: Record<string, number> | null;
  };
  actions: MemoryAction[];
  issues: string[];
  criticalSamples: number;
  recoverySamples: number;
}
export interface MemoryMonitorOptions {
  readText?: (path: string) => Promise<string>;
  rss?: () => number;
  now?: () => Date;
  meminfoPath?: string;
  psiPath?: string;
  procCgroupPath?: string;
  cgroupRoot?: string;
  cgroupDirectory?: string;
  warningAvailableKiB?: number;
  criticalAvailableKiB?: number;
  warningRssBytes?: number;
  criticalRssBytes?: number;
  warningPsiSomeAvg10?: number;
}

const numeric = (text: string): number | null => {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
};

/** Observe only. Never signals workers, touches cache, or controls rkllm-chat. */
export class MemoryMonitor {
  private readonly read: (path: string) => Promise<string>;
  private readonly options: MemoryMonitorOptions;
  private readonly warningAvailable: number;
  private readonly criticalAvailable: number;
  private readonly warningRss: number;
  private readonly criticalRss: number;
  private readonly warningPsi: number;
  private lastLevel?: MemoryLevel;
  private criticalCount = 0;
  private recoveryCount = 0;
  private pending: Promise<unknown> = Promise.resolve();

  constructor(options: MemoryMonitorOptions = {}) {
    this.options = options;
    this.read = options.readText ?? (path => readFile(path, 'utf8'));
    this.warningAvailable = options.warningAvailableKiB ?? 1_572_864;
    this.criticalAvailable = options.criticalAvailableKiB ?? 1_048_576;
    this.warningRss = options.warningRssBytes ?? 220 * 1024 * 1024;
    this.criticalRss = options.criticalRssBytes ?? 280 * 1024 * 1024;
    this.warningPsi = options.warningPsiSomeAvg10 ?? 5;
    if (![this.warningAvailable, this.criticalAvailable, this.warningRss, this.criticalRss, this.warningPsi].every(n => Number.isFinite(n) && n >= 0) ||
      this.criticalAvailable > this.warningAvailable || this.warningRss > this.criticalRss) throw new Error('Invalid memory thresholds');
  }

  /** Serialize overlapping timer calls so hysteresis follows sample order. */
  sample(): Promise<MemorySample> {
    const next = this.pending.then(() => this.collect());
    this.pending = next.catch(() => {});
    return next;
  }

  private async collect(): Promise<MemorySample> {
    const issues: string[] = [];
    const read = async (path: string, issue: string): Promise<string | null> => {
      try { return await this.read(path); } catch { issues.push(issue); return null; }
    };
    const [meminfo, psiText, cgroup] = await Promise.all([
      read(this.options.meminfoPath ?? '/proc/meminfo', 'meminfo_unavailable'),
      read(this.options.psiPath ?? '/proc/pressure/memory', 'psi_unavailable'),
      this.readCgroup(issues),
    ]);
    const value = meminfo?.match(/^MemAvailable:\s+(\d+)\s+kB\s*$/m)?.[1];
    const availableKiB = value === undefined ? null : numeric(value);
    if (meminfo !== null && availableKiB === null) issues.push('memavailable_invalid');
    let rssBytes: number | null = null;
    try {
      const rss = (this.options.rss ?? (() => process.memoryUsage().rss))();
      if (Number.isSafeInteger(rss) && rss >= 0) rssBytes = rss;
      else issues.push('rss_invalid');
    } catch { issues.push('rss_unavailable'); }
    const pressure = (kind: string): number | null => {
      const match = psiText?.match(new RegExp('^' + kind + '\\s+avg10=([0-9]+(?:\\.[0-9]+)?)', 'm'));
      if (!match) return null;
      const n = Number(match[1]);
      return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
    };
    const someAvg10 = pressure('some'), fullAvg10 = pressure('full');
    if (psiText !== null && someAvg10 === null) issues.push('psi_some_invalid');
    if (psiText !== null && fullAvg10 === null) issues.push('psi_full_unavailable');
    // PSI/cgroup are optional kernel facilities. Missing them is reported, never zero-filled.
    const psi = { available: someAvg10 !== null, someAvg10, fullAvg10 };
    let raw: MemoryLevel = 'unknown';
    if (availableKiB !== null && rssBytes !== null) {
      if (availableKiB < this.criticalAvailable || rssBytes >= this.criticalRss) raw = 'critical';
      else if (availableKiB < this.warningAvailable || rssBytes >= this.warningRss || (someAvg10 !== null && someAvg10 >= this.warningPsi)) raw = 'warning';
      else raw = 'normal';
    }
    this.criticalCount = raw === 'critical' ? this.criticalCount + 1 : 0;
    let level: MemoryLevel;
    if (raw === 'unknown') {
      this.recoveryCount = 0; level = 'unknown';
    } else if (raw === 'critical') {
      this.recoveryCount = 0;
      level = this.criticalCount >= 2 || this.lastLevel === 'critical' ? 'critical' : 'warning';
    } else if (raw === 'warning') {
      this.recoveryCount = 0;
      // Once critical, require three fully healthy samples before relaxing.
      level = this.lastLevel === 'critical' ? 'critical' : 'warning';
    } else {
      this.recoveryCount++;
      level = this.lastLevel && this.lastLevel !== 'normal' && this.recoveryCount < 3 ? this.lastLevel : 'normal';
    }
    this.lastLevel = level;
    const actions: MemoryAction[] = level === 'normal' ? [] : ['stop_new_work'];
    if (level === 'critical') actions.push('stop_agent_npu');
    return {
      sampledAt: (this.options.now ?? (() => new Date()))().toISOString(), level, availableKiB, rssBytes,
      psi, cgroup, actions, issues, criticalSamples: this.criticalCount, recoverySamples: this.recoveryCount,
    };
  }

  private async readCgroup(issues: string[]): Promise<MemorySample['cgroup']> {
    const result: MemorySample['cgroup'] = {
      available: false, path: null, currentBytes: null, maxBytes: null, maxUnlimited: null, events: null,
    };
    let directory = this.options.cgroupDirectory;
    if (!directory) {
      try {
        const self = await this.read(this.options.procCgroupPath ?? '/proc/self/cgroup');
        const path = self.match(/^0::([^\n]+)$/m)?.[1];
        if (!path || !path.startsWith('/') || path.split('/').includes('..')) throw new Error('no v2');
        directory = resolve(this.options.cgroupRoot ?? '/sys/fs/cgroup', '.' + path);
      } catch { issues.push('cgroup_unavailable'); return result; }
    }
    result.path = directory;
    const entries = await Promise.allSettled(['memory.current', 'memory.max', 'memory.events'].map(name => this.read(resolve(directory, name))));
    const current = entries[0], max = entries[1], events = entries[2];
    if (current?.status === 'fulfilled') result.currentBytes = numeric(current.value);
    if (result.currentBytes === null) issues.push('cgroup_current_unavailable');
    if (max?.status === 'fulfilled') {
      if (max.value.trim() === 'max') result.maxUnlimited = true;
      else {
        result.maxBytes = numeric(max.value);
        if (result.maxBytes !== null) result.maxUnlimited = false;
      }
    }
    if (result.maxUnlimited === null) issues.push('cgroup_max_unavailable');
    if (events?.status === 'fulfilled') {
      const parsed: Record<string, number> = {};
      let valid = events.value.trim().length > 0;
      for (const line of events.value.trim().split('\n')) {
        const match = /^([a-z_]+)\s+(\d+)$/.exec(line.trim());
        const count = match?.[2] === undefined ? null : numeric(match[2]);
        if (!match?.[1] || count === null) { valid = false; break; }
        parsed[match[1]] = count;
      }
      if (valid) result.events = parsed;
    }
    if (result.events === null) issues.push('cgroup_events_unavailable');
    result.available = result.currentBytes !== null && result.maxUnlimited !== null && result.events !== null;
    return result;
  }
}
