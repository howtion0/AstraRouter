#!/usr/bin/env python3
"""Verify real CSI SSE delivery using isolated auth against deployed live stream."""
import datetime
import hashlib
import json
import os
import pathlib
import secrets
import socket
import statistics
import subprocess
import tempfile
import time
import urllib.request

root="/var/lib/astrarouter-cloud"
with socket.socket() as sock:
    sock.bind(("127.0.0.1",0))
    port=sock.getsockname()[1]
with tempfile.TemporaryDirectory(prefix="astra-csi-sse-") as tmp:
    code=secrets.token_hex(16)
    pathlib.Path(tmp,"claim.json").write_text(json.dumps({"id":"rk3576","codeHash":hashlib.sha256(code.encode()).hexdigest()}))
    origin=f"http://127.0.0.1:{port}"
    env=dict(os.environ,ASTRA_WEB_STATE=tmp,ASTRA_WEB_ASSETS="/opt/astrarouter-web",ASTRA_CLOUD_STATE=root,
        ASTRA_WEB_ORIGIN=origin,ASTRA_WEB_PORT=str(port),ASTRA_CSI_STREAM_DIR="/run/astrarouter-csi")
    proc=subprocess.Popen(["node","/opt/astrarouter-web/server.js"],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    cookie=""
    def call(path,data=None):
        global cookie
        headers={"Content-Type":"application/json","Origin":origin}
        if cookie:headers["Cookie"]=cookie
        req=urllib.request.Request(origin+path,headers=headers,data=None if data is None else json.dumps(data).encode())
        resp=urllib.request.urlopen(req,timeout=7)
        if resp.headers.get("Set-Cookie"):cookie=resp.headers["Set-Cookie"].split(";",1)[0]
        return resp
    try:
        for _ in range(30):
            try:
                with call("/") as response:assert response.status==200
                break
            except OSError:time.sleep(.1)
        else:raise RuntimeError("web service startup failed")
        with call("/api/register",{"username":"sse-test","password":secrets.token_hex(16)}) as response:assert response.status==201
        with call("/api/bind",{"code":code}) as response:assert json.load(response)["device"]["online"]
        stamps=[];ages=[];seqs=[];gaps=0;last=0
        with call("/api/csi-stream") as stream:
            assert "text/event-stream" in stream.headers.get("Content-Type","")
            deadline=time.monotonic()+15
            while len(stamps)<10 and time.monotonic()<deadline:
                line=stream.readline().decode()
                if not line:break
                if not line.startswith("data: "):continue
                d=json.loads(line[6:])
                if d.get("state")!="live":continue
                if last:
                    new=[f["seq"] for f in d["frames"] if f["seq"]>last]
                    if new:gaps+=max(0,new[0]-last-1)+sum(max(0,b-a-1) for a,b in zip(new,new[1:]))
                last=d["frames"][-1]["seq"]
                seqs.append(last);stamps.append(time.monotonic())
                captured=datetime.datetime.fromisoformat(d["capturedAt"].replace("Z","+00:00")).timestamp()
                ages.append(round((time.time()-captured)*1000))
        assert len(stamps)>=8 and seqs[-1]>seqs[0]
        periods=[round((b-a)*1000) for a,b in zip(stamps,stamps[1:])]
        print(json.dumps({"sseEvents":len(stamps),"firstSeq":seqs[0],"lastSeq":seqs[-1],
                          "medianEventIntervalMs":round(statistics.median(periods)),
                          "medianCaptureAgeMs":round(statistics.median(ages)),
                          "maxCaptureAgeMs":max(ages),"sequenceGapsObserved":gaps}),flush=True)
    finally:
        proc.terminate()
        try:proc.wait(timeout=5)
        except subprocess.TimeoutExpired:proc.kill();proc.wait()
