import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryMonitor } from '../memory-monitor/index.js';

const MiB = 1024 * 1024;
function fixture() {
  const state = { available: '2097152', rss: 100 * MiB, psi: 'some avg10=0.00 avg60=0.00 avg300=0.00 total=0\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=0', coreMissing: false, psiMissing: false, cgroupMissing: false, rssMissing: false, max: '335544320' };
  const monitor = new MemoryMonitor({
    cgroupDirectory: '/cgroup', now: () => new Date('2026-11-28T00:00:00Z'),
    rss: () => { if (state.rssMissing) throw new Error('private'); return state.rss; },
    readText: async path => {
      if (path === '/proc/meminfo') { if (state.coreMissing) throw new Error('private'); return 'MemAvailable: ' + state.available + ' kB\n'; }
      if (path === '/proc/pressure/memory') { if (state.psiMissing) throw new Error('private'); return state.psi; }
      if (state.cgroupMissing) throw new Error('private');
      if (path.endsWith('memory.current')) return '104857600';
      if (path.endsWith('memory.max')) return state.max;
      if (path.endsWith('memory.events')) return 'low 0\nhigh 2\nmax 0\noom 0\noom_kill 0\n';
      throw new Error('unexpected fixture path');
    },
  });
  return { state, monitor };
}

test('critical needs two samples; recovery needs three fully healthy samples', async () => {
  const { state, monitor } = fixture();
  assert.equal((await monitor.sample()).level, 'normal');
  state.available = '1400000'; assert.deepEqual((await monitor.sample()).actions, ['stop_new_work']);
  state.available = '900000'; assert.equal((await monitor.sample()).level, 'warning');
  const critical = await monitor.sample(); assert.equal(critical.level, 'critical');
  assert.deepEqual(critical.actions, ['stop_new_work', 'stop_agent_npu']);
  state.available = '1400000'; assert.equal((await monitor.sample()).level, 'critical');
  state.available = '2097152';
  assert.equal((await monitor.sample()).level, 'critical');
  assert.equal((await monitor.sample()).level, 'critical');
  assert.equal((await monitor.sample()).level, 'normal');
});

test('RSS thresholds are process-wide and do not act on an external model service', async () => {
  const { state, monitor } = fixture();
  state.rss = 220 * MiB; assert.equal((await monitor.sample()).level, 'warning');
  state.rss = 280 * MiB; assert.equal((await monitor.sample()).level, 'warning');
  assert.equal((await monitor.sample()).level, 'critical');
  // The public policy vocabulary cannot restart/kill router, tunnel, or rkllm-chat.
  assert.deepEqual((await monitor.sample()).actions, ['stop_new_work', 'stop_agent_npu']);
});

test('missing core metrics fail closed without inventing zero; recovery is hysteretic', async () => {
  const { state, monitor } = fixture();
  state.coreMissing = true;
  const unknown = await monitor.sample();
  assert.equal(unknown.level, 'unknown'); assert.equal(unknown.availableKiB, null);
  assert.deepEqual(unknown.actions, ['stop_new_work']);
  state.coreMissing = false;
  assert.equal((await monitor.sample()).level, 'unknown');
  assert.equal((await monitor.sample()).level, 'unknown');
  assert.equal((await monitor.sample()).level, 'normal');
  state.rssMissing = true; assert.equal((await monitor.sample()).rssBytes, null);
});

test('PSI/cgroup unavailable are explicitly reported, but known core readings still determine level', async () => {
  const { state, monitor } = fixture();
  state.psiMissing = true; state.cgroupMissing = true;
  const sample = await monitor.sample();
  assert.equal(sample.level, 'normal');
  assert.equal(sample.psi.available, false); assert.equal(sample.psi.someAvg10, null);
  assert.equal(sample.cgroup.available, false); assert.equal(sample.cgroup.currentBytes, null);
  assert.ok(sample.issues.includes('psi_unavailable'));
  assert.ok(!JSON.stringify(sample).includes('private'));
});

test('PSI threshold, cgroup events, and unlimited max have distinct representations', async () => {
  const { state, monitor } = fixture(); state.max = 'max'; state.psi = 'some avg10=5.00 avg60=0 avg300=0 total=0\nfull avg10=0.00 avg60=0 avg300=0 total=0';
  const sample = await monitor.sample();
  assert.equal(sample.level, 'warning'); assert.equal(sample.psi.someAvg10, 5);
  assert.equal(sample.cgroup.maxUnlimited, true); assert.equal(sample.cgroup.maxBytes, null);
  assert.equal(sample.cgroup.events?.high, 2); assert.equal(sample.cgroup.available, true);
});

test('malformed core readings and invalid cgroup paths never look like healthy zero usage', async () => {
  const { state, monitor } = fixture(); state.available = 'NaN';
  assert.equal((await monitor.sample()).level, 'unknown');
  const other = new MemoryMonitor({
    rss: () => 100 * MiB,
    readText: async path => path.endsWith('meminfo') ? 'MemAvailable: 2000000 kB' : path.endsWith('cgroup') ? '0::/../../escape' : '',
  });
  const sample = await other.sample(); assert.equal(sample.level, 'normal');
  assert.equal(sample.cgroup.path, null); assert.equal(sample.cgroup.available, false);
});

test('overlapping sample calls preserve critical-sample ordering', async () => {
  const { state, monitor } = fixture(); state.available = '900000';
  const results = await Promise.all([monitor.sample(), monitor.sample(), monitor.sample()]);
  assert.deepEqual(results.map(r => r.level), ['warning', 'critical', 'critical']);
});
