#!/usr/bin/env python3
"""Loopback-only live CSI dashboard. Data is read via the existing board SSH connection."""
import argparse
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
from pathlib import Path
import re
import statistics
import subprocess
import threading
import time
from urllib.parse import urlsplit, parse_qs

ap = argparse.ArgumentParser()
ap.add_argument('board_state')
ap.add_argument('--host', default='astra-board')
ap.add_argument('--port', type=int, default=18765)
args = ap.parse_args()
if not re.fullmatch(r'/var/lib/astra-csi-trial\.motion-[0-9]+', args.board_state):
    ap.error('invalid board trial directory')
root = Path(__file__).resolve().parent
lock = threading.Lock()
frames = deque(maxlen=240)
scores = deque(maxlen=180)
previous = {}
rolling = deque(maxlen=12)
calibration = []
threshold = None
calibrating = None
source = None
last_frame = None
last_event = 'connecting'
last_window = None
label = None
labels = {k: {'samples': 0, 'motion': 0, 'score': []} for k in ('still', 'moving')}
connected = False
invalid = 0


def clear_calibration():
    global threshold, calibrating, label
    threshold = None; calibrating = None; label = None
    calibration.clear(); rolling.clear(); previous.clear(); scores.clear()
    for stats in labels.values():
        stats.update(samples=0, motion=0, score=[])


def ingest(event):
    global source, last_frame, last_event, last_window, threshold, calibrating, invalid
    kind = event.get('event')
    if kind == 'source':
        if source != event['sourceEpoch']:
            source = event['sourceEpoch']; clear_calibration(); frames.clear()
    if kind in ('radio', 'waiting', 'error', 'stopped', 'source'):
        last_event = event.get('reason', kind)
    if kind == 'window':
        last_window = event
    if kind == 'invalid':
        invalid += 1
    if kind != 'frame':
        return
    if source is None:
        source = event['sourceEpoch']
    elif source != event['sourceEpoch']:
        source = event['sourceEpoch']; clear_calibration(); frames.clear()
    arrays = event['amplitudes']; shape = event['shape']
    if not arrays or not all(len(x) == shape[2] for x in arrays):
        return
    clock = float(event['elapsed'])
    key = (event['sourceEpoch'], tuple(shape), event['rate'], event['bandwidth'])
    vector = []
    medians = []
    for channel in arrays:
        logged = [math.log1p(x) for x in channel]
        median = statistics.median(logged); medians.append(median)
        vector.extend(x - median for x in logged)
    if len(medians) > 1:
        # Relative antenna amplitude avoids treating shared gain as motion.
        vector.extend([(m - medians[0]) * 3 for m in medians[1:]])
    past = previous.get(key); previous[key] = (clock, vector)
    event['score'] = None
    if past and 0 < clock - past[0] <= 1.5:
        delta = math.sqrt(statistics.mean((a - b) ** 2 for a, b in zip(vector, past[1])))
        rolling.append(delta)
        score = statistics.median(rolling)
        event['score'] = round(score, 4)
        scores.append((clock, event['score']))
        now = time.monotonic()
        if calibrating is not None:
            if len(calibration) < 1500: calibration.append(score)
            if now - calibrating >= 12 and len(calibration) >= 30:
                q = sorted(calibration)[int(.95 * (len(calibration) - 1))]
                threshold = max(.035, q * 1.35)
                calibrating = None
        elif threshold is not None and label in labels:
            point = labels[label]
            point['samples'] += 1
            point['motion'] += score > threshold
            if len(point['score']) < 10000: point['score'].append(score)
    frames.append(event); last_frame = time.monotonic(); last_event = 'receiving'


def reader():
    global connected, last_event
    # --follow=name keeps the reader alive during initial radio setup. Only the private JSONL is read.
    command = ['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', '-o', 'ServerAliveInterval=10', args.host,
               f'sudo -n tail -n 0 --follow=name --retry {args.board_state}/live.jsonl']
    while True:
        try:
            process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
            with lock: connected = True
            for line in process.stdout:
                if len(line) > 40000: continue
                try:
                    event = json.loads(line)
                    with lock:
                        if event.get('event') == 'frame' and frames and event['seq'] <= frames[-1]['seq']:
                            continue
                        ingest(event)
                except (ValueError, KeyError, TypeError, ArithmeticError): continue
            process.wait()
        except OSError: pass
        with lock: connected = False; last_event = 'ssh_disconnected'
        time.sleep(3)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_): pass
    def reply(self, payload, status=200):
        data = json.dumps(payload, separators=(',', ':'), allow_nan=False).encode()
        self.send_response(status); self.send_header('Content-Type', 'application/json'); self.send_header('Cache-Control', 'no-store'); self.send_header('Content-Length', str(len(data))); self.end_headers(); self.wfile.write(data)
    def do_GET(self):
        parsed = urlsplit(self.path)
        if parsed.path == '/':
            data = (root/'index.html').read_bytes()
            self.send_response(200); self.send_header('Content-Type','text/html; charset=utf-8'); self.send_header('Cache-Control','no-store'); self.send_header('Content-Length',str(len(data))); self.end_headers(); self.wfile.write(data); return
        if parsed.path != '/api/status': self.reply({'error':'not found'},404); return
        try: since = int(parse_qs(parsed.query).get('since',['0'])[0])
        except ValueError: since = 0
        with lock:
            now = time.monotonic(); age = None if last_frame is None else now - last_frame
            latest = frames[-1] if frames else None
            density = sum(f['elapsed'] >= latest['elapsed'] - 1.0 for f in frames) if latest and age < 2 else 0
            fresh = age is not None and age < 2 and last_event == 'receiving' and density >= 3
            score = latest.get('score') if latest else None
            state = ('no_data' if not fresh else 'calibrating' if calibrating is not None else 'uncalibrated' if threshold is None else 'insufficient' if score is None else 'motion' if score > threshold else 'quiet')
            out = {'state':state,'link':connected,'phase':last_event,'fps':density,'frameCount':latest['seq'] if latest else 0,
                   'age':round(age,2) if age is not None else None,'threshold':threshold,'calibrationCount':len(calibration),
                   'calibrationSeconds':round(now-calibrating,1) if calibrating is not None else None,
                   'latest':latest,'frames':[f for f in frames if f['seq']>since][-160:],'scores':list(scores),
                   'lastWindow':last_window,'invalid':invalid,'label':label,
                   'validation':{k:{'samples':v['samples'],'motion':v['motion'],'median':statistics.median(v['score']) if v['score'] else None} for k,v in labels.items()}}
        self.reply(out)
    def do_POST(self):
        global calibrating, label
        # Mutations are only local dashboard annotations; they never change the radio.
        if self.headers.get('Origin') not in (None,f'http://127.0.0.1:{args.port}',f'http://localhost:{args.port}'):
            self.reply({'error':'origin'},403); return
        with lock:
            if self.path == '/api/calibrate':
                clear_calibration(); calibrating=time.monotonic(); self.reply({'ok':True}); return
            if self.path in ('/api/still','/api/moving','/api/clear-label'):
                label=None if self.path.endswith('clear-label') else self.path.split('/')[-1]
                self.reply({'ok':True}); return
        self.reply({'error':'not found'},404)

threading.Thread(target=reader,daemon=True).start()
print(f'CSI dashboard http://127.0.0.1:{args.port}',flush=True)
ThreadingHTTPServer(('127.0.0.1',args.port),Handler).serve_forever()
