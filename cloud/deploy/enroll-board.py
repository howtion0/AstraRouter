#!/usr/bin/env python3
"""Enroll one RK3576 using its existing WireGuard public key."""
import fcntl
import hashlib
import json
import os
import pathlib
import re
import secrets
import subprocess
import sys
import tempfile

ROOT = pathlib.Path("/var/lib/astrarouter-cloud")
HUB = pathlib.Path("/etc/wireguard/astra-hub.conf")
PRIVATE = pathlib.Path("/root/astrarouter-cloud-enrollment")
DEVICE = ROOT / "devices/rk3576.json"
ENROLLMENT = PRIVATE / "rk3576.json"

def atomic_write(path, content, mode, group=None):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        name = pathlib.Path(tmp.name)
        os.fchmod(tmp.fileno(), mode)
        if group is not None:
            os.fchown(tmp.fileno(), 0, group)
        tmp.write(content.encode())
    try:
        os.replace(name, path)
    finally:
        name.unlink(missing_ok=True)

def wg(*args):
    return subprocess.check_output(["wg", *args], text=True).strip()

def main():
    if os.geteuid() != 0 or len(sys.argv) != 3:
        raise SystemExit("Usage: sudo enroll-board.py BOARD_PUBLIC_KEY HUB_ENDPOINT")
    pub = sys.argv[1]
    endpoint = sys.argv[2]
    if not re.fullmatch(r"[A-Za-z0-9.-]+:51876", endpoint):
        raise SystemExit("Use a public hub hostname or IPv4 address with port 51876")
    if not re.fullmatch(r"[A-Za-z0-9+/]{43}=", pub):
        raise SystemExit("Invalid board public key")
    os.umask(0o077)
    PRIVATE.mkdir(mode=0o700, exist_ok=True)
    with open("/run/lock/astrarouter-cloud-enroll.lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if DEVICE.exists() or ENROLLMENT.exists():
            raise SystemExit("Board already enrolled; existing credentials preserved")
        hub_key = wg("show", "astra-hub", "public-key")
        if pub == hub_key:
            raise SystemExit("Board and hub public keys must differ")
        for line in wg("show", "astra-hub", "allowed-ips").splitlines():
            if pub in line or "10.88.0.2/32" in line:
                raise SystemExit("Board key or address is already in use")
        original = HUB.read_text()
        if pub in original or "10.88.0.2/32" in original:
            raise SystemExit("Board key or address is already configured on disk")
        token = secrets.token_hex(32)
        config = {"id": "rk3576", "address": "10.88.0.2", "tokenSha256": hashlib.sha256(token.encode()).hexdigest(),
                  "revision": 1, "desired": {"schemaVersion": 1, "syncIntervalMs": 30000}, "tasks": []}
        enrollment = {"deviceId": "rk3576", "address": "10.88.0.2", "hubAddress": "10.88.0.1",
                      "endpoint": endpoint, "hubPublicKey": hub_key,
                      "cloudUrl": "http://10.88.0.1:18080", "token": token}
        new_config = original.rstrip() + f"\n\n[Peer]\nPublicKey = {pub}\nAllowedIPs = 10.88.0.2/32\n"
        try:
            atomic_write(ENROLLMENT, json.dumps(enrollment, indent=2), 0o600)
            atomic_write(DEVICE, json.dumps(config, indent=2), 0o640, DEVICE.parent.stat().st_gid)
            atomic_write(HUB, new_config, 0o600)
            wg("set", "astra-hub", "peer", pub, "allowed-ips", "10.88.0.2/32")
        except Exception:
            subprocess.run(["wg", "set", "astra-hub", "peer", pub, "remove"], check=False)
            atomic_write(HUB, original, 0o600)
            DEVICE.unlink(missing_ok=True)
            ENROLLMENT.unlink(missing_ok=True)
            raise
    print("RK3576 enrolled. Private enrollment file saved to", ENROLLMENT)

if __name__ == "__main__":
    main()
