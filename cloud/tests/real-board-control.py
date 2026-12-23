#!/usr/bin/env python3
"""Run actual authenticated web commands against an enrolled live board.

Use an isolated web account database with the real cloud command queue.
Run as the cloud service user when the owner is not exercising controls.
The CSI Worker is restored to its initial desired state after the test.
"""
import hashlib
import json
import os
import pathlib
import secrets
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request

ROOT=pathlib.Path("/var/lib/astrarouter-cloud")
STATE=ROOT/"state/rk3576.json"
def state():
    return json.loads(STATE.read_text())

def main():
    initial=state()["status"]["modules"]["csi"]
    if initial not in ("running","disabled"):
        raise SystemExit("CSI worker must be initially running or disabled")
    desired=initial=="running"
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        port=sock.getsockname()[1]
    with tempfile.TemporaryDirectory(prefix="astra-board-e2e-") as tmp:
        directory=pathlib.Path(tmp)
        code=secrets.token_hex(16)
        (directory/"claim.json").write_text(json.dumps({"id":"rk3576","codeHash":hashlib.sha256(code.encode()).hexdigest()}))
        origin=f"http://127.0.0.1:{port}"
        env=dict(os.environ,ASTRA_WEB_STATE=tmp,ASTRA_WEB_ASSETS="/opt/astrarouter-web",
                 ASTRA_CLOUD_STATE=str(ROOT),ASTRA_WEB_ORIGIN=origin,ASTRA_WEB_PORT=str(port))
        proc=subprocess.Popen(["node","/opt/astrarouter-web/server.js"],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        cookie=""
        def call(path, payload=None, authenticated=True):
            nonlocal cookie
            headers={"Origin":origin,"Content-Type":"application/json"}
            if cookie and authenticated: headers["Cookie"]=cookie
            req=urllib.request.Request(origin+path,headers=headers,data=None if payload is None else json.dumps(payload).encode())
            with urllib.request.urlopen(req,timeout=5) as response:
                if response.headers.get("Set-Cookie"):cookie=response.headers["Set-Cookie"].split(";",1)[0]
                return response.status,json.load(response)
        def command(payload,expected=None):
            status,result=call("/api/control",payload)
            assert status==202
            cid=result["id"]
            deadline=time.monotonic()+45
            while time.monotonic()<deadline:
                _,response=call("/api/session")
                device=response["device"]
                outcome=next((c["outcome"] for c in device["commands"] if c["id"]==cid),None)
                if outcome=="failed":raise RuntimeError("board reported command failure")
                if outcome=="completed" and (expected is None or device["status"]["modules"]["csi"]==expected):
                    print(json.dumps({"command":payload,"id":cid,"acknowledgement":outcome,"csi":device["status"]["modules"]["csi"]}),flush=True)
                    return
                time.sleep(2)
            raise TimeoutError("board command not acknowledged")
        changed=False
        try:
            for _ in range(30):
                try:
                    with urllib.request.urlopen(origin+"/",timeout=1) as response:
                        assert response.status==200
                    break
                except OSError:time.sleep(.1)
            else:raise RuntimeError("test web startup failed")
            credentials={"username":"e2e-test","password":secrets.token_hex(16)}
            assert call("/api/register",credentials)[0]==201
            assert call("/api/bind",{"code":code})[1]["device"]["online"]
            command({"action":"status.read"})
            changed=True
            command({"action":"module.set","module":"csi","enabled":not desired},"disabled" if desired else "running")
            command({"action":"module.set","module":"csi","enabled":desired},initial)
            changed=False
            print("Real board control and restoration passed",flush=True)
        finally:
            try:
                if changed:
                    command({"action":"module.set","module":"csi","enabled":desired},initial)
            finally:
                proc.terminate()
                try:proc.wait(timeout=5)
                except subprocess.TimeoutExpired:proc.kill();proc.wait()

if __name__=="__main__":main()
