#!/usr/bin/env python3
"""Test the deployed service through a temporary real WireGuard peer."""
import grp
import hashlib
import json
import os
import pathlib
import secrets
import subprocess
import tempfile
import time

ROOT = pathlib.Path("/var/lib/astrarouter-cloud")
DEVICE = ROOT / "devices/cloud-smoke.json"
STATE = ROOT / "state/cloud-smoke.json"
NAMESPACE = f"astra-smoke-{os.getpid()}"
INTERFACE = "astrasmoke"
ADDRESS = "10.88.0.254"

def run(*args, input=None):
    return subprocess.check_output(args, input=input, text=True, stderr=subprocess.PIPE).strip()

CLIENT = """
import json, sys, urllib.request, urllib.error
t = json.load(sys.stdin)
request = urllib.request.Request('http://10.88.0.1:18080/v1/sync',
    data=json.dumps(t['payload']).encode(), headers={'Authorization':'Bearer '+t['token'],
    'Content-Type':'application/json'}, method='POST')
try:
    with urllib.request.urlopen(request, timeout=7) as response:
        print(json.dumps({'code': response.status, 'data': json.load(response)}))
except urllib.error.HTTPError as error:
    print(json.dumps({'code': error.code, 'data': json.load(error)}))
"""

def call(token, acknowledgements=None):
    request = {"deviceId":"cloud-smoke","bootId":"smoke-boot","status":{"version":"smoke","uptimeSeconds":1},
               "acknowledgements": acknowledgements or []}
    return json.loads(run("ip","netns","exec",NAMESPACE,"python3","-c",CLIENT,
                          input=json.dumps({"token":token,"payload":request})))

def main():
    if os.geteuid() != 0:
        raise SystemExit("root required")
    if DEVICE.exists() or STATE.exists():
        raise SystemExit("prior test data exists")
    if ADDRESS in run("wg","show","astra-hub","allowed-ips"):
        raise SystemExit("test peer address occupied")
    os.umask(0o077)
    key = run("wg","genkey")
    public = run("wg","pubkey",input=key+"\n")
    hub = run("wg","show","astra-hub","public-key")
    token = secrets.token_hex(32)
    config = {"id":"cloud-smoke","address":ADDRESS,"tokenSha256":hashlib.sha256(token.encode()).hexdigest(),
              "revision":7,"desired":{"schemaVersion":1,"test":True},
              "tasks":[{"id":"test-task","type":"status.read","payload":{},"expiresAt":int(time.time()*1000)+120000}]}
    created_ns = created_link = added_peer = created_device = False
    try:
        with DEVICE.open("x") as f:
            json.dump(config,f)
        created_device = True
        os.chown(DEVICE,0,grp.getgrnam("astracloud").gr_gid)
        DEVICE.chmod(0o640)
        run("ip","netns","add",NAMESPACE)
        created_ns = True
        run("ip","link","add",INTERFACE,"type","wireguard")
        created_link = True
        run("ip","link","set",INTERFACE,"netns",NAMESPACE)
        created_link = False
        with tempfile.NamedTemporaryFile(mode="w") as keyfile:
            keyfile.write(key+"\n")
            keyfile.flush()
            run("ip","netns","exec",NAMESPACE,"wg","set",INTERFACE,"private-key",keyfile.name,
                "peer",hub,"allowed-ips","10.88.0.1/32","endpoint","127.0.0.1:51876")
        run("wg","set","astra-hub","peer",public,"allowed-ips",ADDRESS+"/32")
        added_peer = True
        run("ip","netns","exec",NAMESPACE,"ip","addr","add",ADDRESS+"/32","dev",INTERFACE)
        run("ip","netns","exec",NAMESPACE,"ip","link","set",INTERFACE,"up")
        run("ip","netns","exec",NAMESPACE,"ip","route","add","10.88.0.1/32","dev",INTERFACE)
        run("ip","netns","exec",NAMESPACE,"ping","-c","2","-W","2","10.88.0.1")
        denied = call("0"*64)
        assert denied["code"] == 401
        first = call(token)
        assert first["code"] == 200 and first["data"]["revision"] == 7
        assert first["data"]["desired"]["test"] and first["data"]["tasks"][0]["id"] == "test-task"
        ack = call(token,[{"id":"test-task","outcome":"completed"}])
        assert ack["code"] == 200 and ack["data"]["tasks"] == []
        repeat = call(token)
        assert repeat["code"] == 200 and repeat["data"]["tasks"] == []
        assert json.loads(STATE.read_text())["acknowledgements"]["test-task"] == "completed"
        handshake = [line.split()[1] for line in run("wg","show","astra-hub","latest-handshakes").splitlines()
                     if line.split()[0] == public]
        assert handshake and int(handshake[0]) > 0
        print(json.dumps({"wireguardHandshake":True,"ping":"2/2","invalidToken":401,
                          "configurationPull":200,"revision":7,"taskAcknowledged":True,"deduplication":True}))
    finally:
        if added_peer:
            run("wg","set","astra-hub","peer",public,"remove")
        if created_ns:
            run("ip","netns","delete",NAMESPACE)
        if created_link:
            run("ip","link","delete",INTERFACE)
        if created_device:
            DEVICE.unlink(missing_ok=True)
            STATE.unlink(missing_ok=True)
    assert NAMESPACE not in run("ip","netns","list")
    assert ADDRESS not in run("wg","show","astra-hub","allowed-ips")
    print("Temporary peer, namespace and test state cleaned")

if __name__ == "__main__":
    main()
