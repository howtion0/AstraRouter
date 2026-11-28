#!/usr/bin/env python3
"""Bounded Mac -> Windows SSH -> WireGuard -> board integration probe.

Uses existing SSH aliases/keys. Credentials and session cookies stay in memory.
No route, VPN, AP or model configuration is changed.
"""
import argparse
import hashlib
import http.cookiejar
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import time
from datetime import datetime, timezone
from urllib import request, error


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    ssh = ['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=12',
           '-o', 'HostName=10.88.0.2', '-o', 'HostKeyAlias=10.42.76.124',
           '-o', 'ProxyCommand=ssh -o BatchMode=yes -o ConnectTimeout=10 '
           '-o HostName=192.168.1.193 -W %h:%p home-win']

    def remote(command, data=None):
        return subprocess.run(ssh + ['astra-board', command], input=data,
                              capture_output=True, check=True, timeout=25).stdout

    result = {'at': datetime.now(timezone.utc).isoformat(),
              'path': 'Mac -> Windows SSH relay -> WireGuard -> RK3576',
              'scope': 'LAN simulated hub; not public Internet or phone VPN',
              'checks': {}, 'temporary_forward_cleaned': False}
    forward = None
    try:
        connection = remote('printf "%s" "$SSH_CONNECTION"').decode().split()
        result['checks']['ssh_vpn_endpoints'] = {
            'source': connection[0], 'destination': connection[2],
            'pass': connection[0] == '10.88.0.1' and connection[2] == '10.88.0.2'}
        # A real bounded byte transfer through SSH+WG, not a throughput benchmark.
        data = os.urandom(256 * 1024)
        received = remote("python3 -c 'import sys,hashlib;print(hashlib.sha256(sys.stdin.buffer.read()).hexdigest())'", data).decode().strip()
        result['checks']['transfer'] = {'bytes': len(data), 'sha256': received,
                                        'pass': received == hashlib.sha256(data).hexdigest()}
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        forward = subprocess.Popen(ssh + ['-N', '-o', 'ExitOnForwardFailure=yes',
                    '-L', f'127.0.0.1:{port}:127.0.0.1:18001', 'astra-board'],
                    stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL, start_new_session=True)
        for _ in range(50):
            if forward.poll() is not None:
                raise RuntimeError('forward_failed')
            try:
                with socket.create_connection(('127.0.0.1', port), timeout=.2):
                    break
            except OSError:
                time.sleep(.1)
        else:
            raise RuntimeError('forward_start_timeout')
        client = request.build_opener(request.ProxyHandler({}),
                    request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

        def fetch_http(path, body=None):
            req = request.Request(f'http://127.0.0.1:{port}' + path,
                data=json.dumps(body).encode() if body is not None else None,
                headers={'Content-Type': 'application/json'})
            try:
                with client.open(req, timeout=8) as response:
                    return response.status, response.read(65536)
            except error.HTTPError as response:
                return response.code, response.read(65536)

        code, _ = fetch_http('/api/status')
        result['checks']['unauthenticated_status'] = {'http': code, 'pass': code == 401}
        result['checks']['web_assets'] = []
        for path in ['/', '/app.js', '/style.css', '/health']:
            code, body = fetch_http(path)
            result['checks']['web_assets'].append({'path': path, 'http': code,
                'bytes': len(body), 'pass': code == 200 and len(body) > 0})
        secret = remote('sudo -n cat /var/lib/astra-router/admin.secret').decode().strip()
        code, body = fetch_http('/api/login', {'password': secret})
        del secret, body
        result['checks']['login'] = {'http': code, 'pass': code == 200}
        code, body = fetch_http('/api/status')
        status = json.loads(body)
        result['checks']['authenticated_status'] = {'http': code, 'pass': code == 200,
            'router_state': status.get('state'), 'memory': status.get('memory'),
            'transparentProxy': status.get('transparentProxy')}
        for path in ['/health', '/health', '/health']:
            code, _ = fetch_http(path)
            if code != 200:
                raise RuntimeError('health_not_stable')
        checks = result['checks']
        result['pass'] = all(v['pass'] if isinstance(v, dict) else all(x['pass'] for x in v)
                             for v in checks.values())
    except Exception as exc:
        # Never serialize request bodies, cookies, process stderr or credentials.
        result['pass'] = False
        result['failure_type'] = type(exc).__name__
    finally:
        if forward is not None:
            try:
                os.killpg(forward.pid, signal.SIGTERM)
                forward.wait(timeout=4)
            except ProcessLookupError:
                pass
            except subprocess.TimeoutExpired:
                os.killpg(forward.pid, signal.SIGKILL)
                forward.wait(timeout=4)
        result['temporary_forward_cleaned'] = forward is None or forward.poll() is not None
        destination = Path(args.output)
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result.get('pass') and result['temporary_forward_cleaned'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
