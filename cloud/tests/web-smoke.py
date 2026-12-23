#!/usr/bin/env python3
"""Exercise account/session/binding against an isolated web process."""
import hashlib
import http.cookiejar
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

def main():
    server = pathlib.Path(os.environ.get("ASTRA_WEB_TEST_SERVER", "/opt/astrarouter-web/server.js"))
    assets = pathlib.Path(os.environ.get("ASTRA_WEB_TEST_ASSETS", "/opt/astrarouter-web"))
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    with tempfile.TemporaryDirectory(prefix="astra-web-smoke-") as tmp:
        root = pathlib.Path(tmp)
        state = root / "web"
        state.mkdir()
        devices = root / "device/state"
        devices.mkdir(parents=True)
        (devices / "commands").mkdir()
        code = secrets.token_hex(16)
        (state / "claim.json").write_text(json.dumps({"id":"rk3576","codeHash":hashlib.sha256(code.encode()).hexdigest()}))
        (devices / "rk3576.json").write_text(json.dumps({"lastSeen":time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime()),"status":{"version":"test"}}))
        origin = f"http://127.0.0.1:{port}"
        env = dict(os.environ, ASTRA_WEB_STATE=str(state), ASTRA_WEB_ASSETS=str(assets),
                   ASTRA_CLOUD_STATE=str(root/"device"), ASTRA_WEB_ORIGIN=origin, ASTRA_WEB_PORT=str(port))
        process = subprocess.Popen(["node",str(server)],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        try:
            opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
            def call(path, body=None, client=opener, csrf=origin):
                url = origin + path
                req = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode(),
                    headers={"Origin":csrf,"Content-Type":"application/json"})
                try:
                    with client.open(req,timeout=4) as res:
                        return res.status, json.load(res)
                except urllib.error.HTTPError as err:
                    return err.code,json.load(err)
            for _ in range(30):
                try:
                    with urllib.request.urlopen(origin+"/",timeout=1) as response:
                        assert response.status==200
                    break
                except OSError:
                    time.sleep(.1)
            else: raise AssertionError("web server did not start")
            # The production cookie path is /astra/, whereas the isolated reverse proxy is absent.
            # Preserve the actual cookie policy while explicitly testing transmission to internal API paths.
            cookie = ""
            password = "Smoke-" + secrets.token_hex(12)
            creds = {"username":"smoke-user","password":password}
            req=urllib.request.Request(origin+"/api/register",data=json.dumps(creds).encode(),
                headers={"Origin":origin,"Content-Type":"application/json"})
            with urllib.request.urlopen(req,timeout=4) as res:
                assert res.status==201
                cookie = res.headers["Set-Cookie"].split(";",1)[0]
                assert "HttpOnly" in res.headers["Set-Cookie"] and "SameSite=Strict" in res.headers["Set-Cookie"]
            class SessionClient:
                def open(self,req,timeout):
                    req.add_header("Cookie",cookie)
                    return urllib.request.urlopen(req,timeout=timeout)
            client=SessionClient()
            assert call("/api/session",client=client)[0]==200
            assert call("/api/bind",{"code":"0"*32},client=client)[0]==403
            assert call("/api/bind",{"code":code},client=client,csrf="http://invalid")[0]==403
            status, result=call("/api/bind",{"code":code},client=client)
            assert status==200 and result["device"]["online"]
            status, command = call("/api/control",{"action":"status.read"},client=client)
            assert status==202 and command["id"]
            assert call("/api/control",{"action":"module.set","module":"tunnel","enabled":False},client=client)[0]==400
            assert call("/api/session",client=client)[1]["device"]["commands"][0]["outcome"]=="pending"
            assert call("/api/logout",{},client=client)[0]==200
            assert call("/api/session",client=client)[0]==401
            assert call("/api/login",{"username":"smoke-user","password":"wrong-password"})[0]==401
            assert call("/api/login",creds)[0]==200
            assert password not in (state/"accounts.json").read_text()
            print(json.dumps({"register":201,"session":200,"wrongCode":403,"csrf":403,"bind":200,
                              "deviceStatus":"online","logout":200,"sessionAfterLogout":401,"login":200,
                              "passwordStoredPlaintext":False}))
        finally:
            process.terminate()
            try: process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
if __name__ == "__main__": main()
