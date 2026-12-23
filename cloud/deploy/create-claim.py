#!/usr/bin/env python3
"""Generate a private first-use board binding code after cloud enrollment."""
import hashlib
import json
import os
import pathlib
import secrets
import grp

if os.geteuid() != 0:
    raise SystemExit("root required")
device = pathlib.Path("/var/lib/astrarouter-cloud/devices/rk3576.json")
if not device.is_file():
    raise SystemExit("Enroll RK3576 before creating a binding code")
root = pathlib.Path("/var/lib/astrarouter-web")
private = pathlib.Path("/root/astrarouter-cloud-enrollment/rk3576-claim.txt")
claim = root / "claim.json"
if claim.exists() or private.exists():
    raise SystemExit("Existing binding code preserved")
os.umask(0o077)
private.parent.mkdir(mode=0o700, exist_ok=True)
code = secrets.token_hex(16)
with private.open("x") as file:
    file.write(code + "\n")
try:
    with claim.open("x") as file:
        json.dump({"id":"rk3576","codeHash":hashlib.sha256(code.encode()).hexdigest()}, file)
    os.chown(claim, 0, grp.getgrnam("astracloud").gr_gid)
    claim.chmod(0o640)
except Exception:
    private.unlink(missing_ok=True)
    raise
print("Private binding code saved at", private)
