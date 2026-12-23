#!/usr/bin/env python3
"""Bounded AX210 CSI acquisition; emits anonymous live frames from the real radio."""
import argparse
import importlib.util
import ipaddress
import json
import math
from pathlib import Path
import re
import select
import signal
import subprocess
import tempfile
import time

parser = argparse.ArgumentParser()
parser.add_argument('state', type=Path)
parser.add_argument('bundle', type=Path)
parser.add_argument('decoder', type=Path)
args = parser.parse_args()
state = args.state
spec = importlib.util.spec_from_file_location('csi_decoder', args.decoder)
decoder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(decoder)
phy, = Path('/sys/kernel/debug/iwl-csi').glob('phy*')
collector = args.bundle / 'collector/csi-collect.aarch64'
seq = 0
start = time.monotonic()
stop = False
signal.signal(signal.SIGTERM, lambda *_: globals().__setitem__('stop', True))
signal.signal(signal.SIGINT, lambda *_: globals().__setitem__('stop', True))


def emit(event, **fields):
    print(json.dumps({'event': event, 'elapsed': round(time.monotonic() - start, 3), **fields}, separators=(',', ':')), flush=True)


def run(*argv):
    return subprocess.check_output(argv, text=True, timeout=4)


def control(name, value):
    (phy / name).write_text(str(value) + '\n')


def stations():
    output = run('/usr/sbin/iw', 'dev', 'wlan0', 'station', 'dump')
    return [match.group(1) for block in re.split(r'(?=^Station )', output, flags=re.M)
            if (match := re.match(r'Station ([0-9a-f:]{17})', block)) and re.search(r'authorized:\s+yes', block)]


def target_ip(mac):
    # Use only an IP already associated with this exact local AP client.
    for line in run('/usr/sbin/ip', '-4', 'neigh', 'show', 'dev', 'wlan0').splitlines():
        parts = line.split()
        if 'lladdr' in parts and parts[parts.index('lladdr') + 1] == mac:
            ip = ipaddress.ip_address(parts[0])
            if ip in ipaddress.ip_network('10.77.0.0/24') and ip != ipaddress.ip_address('10.77.0.1'):
                return str(ip)
    return None


last_target = None
source_epoch = 0
last_wait = None
emit('radio', firmware='71.058653f6.0', mode='AP', channel=6)
while not stop:
    available_kb = int(re.search(r'^MemAvailable:\s+(\d+)', Path('/proc/meminfo').read_text(), re.M).group(1))
    if available_kb < 1024 * 1024:
        emit('error', reason='memory_pressure_stop'); break
    if available_kb < 1536 * 1024:
        emit('waiting', reason='memory_pressure'); time.sleep(2); continue
    if (state / 'live.jsonl').stat().st_size >= 64 * 1024 * 1024:
        emit('error', reason='log_limit_stop'); break
    clients = stations()
    if len(clients) != 1:
        reason = 'waiting_client' if not clients else 'multiple_clients'
        if last_wait != reason:
            emit('waiting', reason=reason, clients=len(clients))
            last_wait = reason
        last_target = None
        time.sleep(1)
        continue
    mac = clients[0]
    last_wait = None
    if last_target != mac:
        source_epoch += 1
        last_target = mac
        emit('source', sourceEpoch=source_epoch, clients=1)
    # One 6-second, <=64 frame acquisition window. Re-arm only after disabling.
    control('enabled', 0)
    try:
        control('addresses', mac)
        if (phy / 'addresses').read_text().strip() != mac:
            raise RuntimeError('address filter readback mismatch')
        control('count', 64)
        control('timeout', 6000000)
        control('interval', 10000)
    except OSError as exc:
        emit('error', reason='driver_configuration_failed', errno=exc.errno)
        raise
    ip = target_ip(mac)
    with tempfile.TemporaryDirectory(prefix='frames-', dir=state) as temp:
        frames = Path(temp)
        process = subprocess.Popen([str(collector), 'wlan0', str(frames), '7', '64'], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, bufsize=1)
        ping = None
        try:
            ready, _, _ = select.select([process.stdout], [], [], 4)
            if not ready or json.loads(process.stdout.readline()) != {'subscribed': True}:
                raise RuntimeError('collector subscription failed')
            control('enabled', 1)
            if ip:
                ping = subprocess.Popen(['/usr/bin/ping', '-n', '-I', 'wlan0', '-i', '0.08', '-w', '6', ip], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            count = 0
            while not stop:
                line = process.stdout.readline()
                if not line:
                    break
                msg = json.loads(line)
                index = msg.get('sample')
                if not isinstance(index, int) or not 1 <= index <= 64:
                    continue
                sample = frames / f'sample-{index:03d}.csiraw'
                try:
                    data = decoder.decode(sample.read_bytes(), include_matrix=True)
                    matrix = data['matrixRealImag']
                    amplitudes = [[round(math.hypot(real, imag), 3) for real, imag in stream]
                                  for receiver in matrix for stream in receiver]
                except (OSError, ValueError):
                    emit('invalid')
                    continue
                finally:
                    sample.unlink(missing_ok=True)
                seq += 1
                count += 1
                emit('frame', seq=seq, sourceEpoch=source_epoch, shape=data['shapeRxTxTone'], rate=data['rateType'], bandwidth=data['bandwidthMHz'], amplitudes=amplitudes, rssi=data['rssiFromIaxHeader'])
            emit('window', frames=count, driver=run('/bin/cat', str(phy/'stats')).split(' identity_mismatch=')[0])
        finally:
            control('enabled', 0)
            for child in (ping, process):
                if child and child.poll() is None:
                    child.terminate()
                    try: child.wait(timeout=2)
                    except subprocess.TimeoutExpired: child.kill(); child.wait()
    time.sleep(0.25)
emit('stopped')
