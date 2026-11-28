#!/usr/bin/env python3
"""Explicit board-only test event. A successful wake uses the normal paid API budget.

--mode npu tests model -> queue -> cloud; --mode queue tests only queue -> cloud.
Never bypasses budgets, changes routes, executes model advice or fabricates a decision.
"""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import subprocess
import time
import uuid


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--run', action='store_true', required=True)
    parser.add_argument('--mode', choices=['npu', 'queue'], required=True)
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    root = Path('/var/lib/astra-router/runtime')
    environment = root/'npu/environment.json'
    pending, processing, results = [root/'wake'/x for x in ['pending', 'processing', 'results']]
    if environment.exists() or list(pending.glob('*.json')) or list(processing.glob('*.json')):
        raise SystemExit('Existing event or work found; refusing to replace it')
    started = datetime.now(timezone.utc)
    marker = str(uuid.uuid4())
    event = {'kind': 'integration-test', 'summary':
        'SIMULATED TEST ONLY '+marker+': The home network repeatedly loses connectivity after basic checks. '
        'The user asks the large assistant to analyze possible causes and offer advice only. '
        'Do not change router settings or execute commands.'}
    expected_id = marker if args.mode == 'queue' else None
    owned_file = environment if args.mode == 'npu' else pending/(marker+'.json')
    body = event if args.mode == 'npu' else {
        'id': marker, 'createdAt': started.isoformat(),
        'expiresAt': datetime.fromtimestamp(started.timestamp()+600, timezone.utc).isoformat(),
        'reason': 'Explicit manual integration test; no NPU decision claimed',
        'context': json.dumps(event)}
    raw = json.dumps(body)
    outcome = {'startedAt': started.isoformat(), 'mode': args.mode, 'marker': marker,
               'modelDecisionRequired': args.mode == 'npu', 'pass': False, 'samples': []}
    temporary = owned_file.with_suffix('.probe.tmp')
    fd = os.open(temporary, os.O_WRONLY|os.O_CREAT|os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w') as file:
        file.write(raw)
    os.rename(temporary, owned_file)
    try:
        for _ in range(90):
            mem = Path('/proc/meminfo').read_text()
            available = int(next(line for line in mem.splitlines() if line.startswith('MemAvailable:')).split()[1])
            outcome['samples'].append({'elapsedSeconds': round(time.time()-started.timestamp(), 1), 'memAvailableKiB': available})
            if available < 1048576:
                outcome['reason'] = 'memory_pressure'; break
            if expected_id is None:
                lines = subprocess.check_output(['journalctl','-u','astra-runtime.service',
                    '--since', started.strftime('%Y-%m-%d %H:%M:%S UTC'), '-o','cat','--no-pager'], timeout=5, text=True)
                for line in lines.splitlines():
                    try:
                        entry = json.loads(line)
                    except ValueError:
                        continue
                    if entry.get('stage') == 'decision':
                        outcome['decision'] = entry.get('decision')
                    if entry.get('stage') == 'wake_queued':
                        expected_id = entry['id']
                    if entry.get('stage') == 'fallback':
                        outcome['fallback'] = {'action': entry.get('action'), 'reason': entry.get('reason')}
                if outcome.get('fallback') or (outcome.get('decision', {}).get('action') in ['ignore','record']):
                    outcome['reason'] = 'model_did_not_wake'; break
            if expected_id and (results/(expected_id+'.json')).exists():
                outcome['wakeId'] = expected_id
                outcome['result'] = json.loads((results/(expected_id+'.json')).read_text())
                outcome['pass'] = outcome['result'].get('result', {}).get('status') == 'pass'
                break
            time.sleep(2)
        else:
            outcome['reason'] = 'bounded_wait_expired_or_budget_deferred'
    finally:
        # Remove only this exact test input; never delete another event/result.
        if owned_file.exists() and owned_file.read_text() == raw:
            owned_file.unlink()
        outcome['finishedAt'] = datetime.now(timezone.utc).isoformat()
        destination = Path(args.output)
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_text(json.dumps(outcome, ensure_ascii=False, indent=2)+'\n')
    print(json.dumps({k:v for k,v in outcome.items() if k not in ['samples','result']}, ensure_ascii=False))
    return 0 if outcome['pass'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
