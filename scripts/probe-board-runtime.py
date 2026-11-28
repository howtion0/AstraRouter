#!/usr/bin/env python3
"""Read-only board runtime/resource snapshot; run on the board with sudo."""
import json
from pathlib import Path
import subprocess
import time
from datetime import datetime, timezone


def command(*args):
    return subprocess.check_output(args, timeout=8, text=True).strip()


def optional(path):
    try:
        return Path(path).read_text().strip()
    except FileNotFoundError:
        return None


def process(pid):
    rows = dict(line.split(':', 1) for line in Path(f'/proc/{pid}/status').read_text().splitlines() if ':' in line)
    return {'pid': pid, 'name': rows['Name'].strip(), 'rssKiB': int(rows['VmRSS'].split()[0]),
            'threads': int(rows['Threads']), 'cpusAllowed': rows['Cpus_allowed_list'].strip(),
            'cgroup': Path(f'/proc/{pid}/cgroup').read_text().strip()}


def main():
    unit = 'astra-runtime.service'
    pid = int(command('systemctl', 'show', unit, '-p', 'MainPID', '--value'))
    group = command('systemctl', 'show', unit, '-p', 'ControlGroup', '--value')
    cg = Path('/sys/fs/cgroup' + group)
    tunnel = json.loads(Path('/var/lib/astra-router/tunnel/status.json').read_text())
    runtime = json.loads(Path('/var/lib/astra-router/runtime/runtime.json').read_text())
    before = [int(x) for x in Path('/proc/stat').read_text().splitlines()[0].split()[1:9]]
    time.sleep(5)
    after = [int(x) for x in Path('/proc/stat').read_text().splitlines()[0].split()[1:9]]
    delta = [b-a for a, b in zip(before, after)]
    mem = {k: int(v.split()[0]) for k, v in (line.split(':', 1) for line in Path('/proc/meminfo').read_text().splitlines())}
    result = {'at': datetime.now(timezone.utc).isoformat(), 'kernel': command('uname', '-r'),
        'runtime': runtime, 'tunnel': tunnel, 'node': process(pid),
        'wireguardGo': process(tunnel['runtime']['pid']) if tunnel['runtime']['pid'] else None,
        'originalModelService': command('systemctl', 'is-active', 'rkllm-chat.service'),
        'limits': {name: optional(cg/name) for name in ['memory.max', 'memory.high', 'memory.swap.max', 'memory.current', 'memory.peak', 'memory.events', 'cpu.max']},
        'memoryKiB': {k: mem[k] for k in ['MemTotal', 'MemAvailable', 'SwapTotal', 'SwapFree', 'Slab', 'SUnreclaim', 'Percpu']},
        'cpu': {'sampleSeconds': 5, 'logicalCpus': int(command('getconf', '_NPROCESSORS_ONLN')),
                'busyPercent': round(100*(sum(delta)-delta[3]-delta[4])/sum(delta), 2)},
        'memoryPSI': optional('/proc/pressure/memory'), 'defaultRoute': command('ip', '-4', 'route', 'show', 'default')}
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
