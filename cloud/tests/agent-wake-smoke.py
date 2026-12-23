#!/usr/bin/env python3
"""Show a real Web → controller event → local decision → Pi result roundtrip.
Uses an isolated test login and the existing production queue; one real model call
may occur subject to the existing board-side cloud budget.
"""
import hashlib,json,os,pathlib,secrets,socket,subprocess,tempfile,time,urllib.request
root=pathlib.Path("/var/lib/astrarouter-cloud")
# Use the production service identity so command files retain compatible ownership.
if (root / "state" / "commands").stat().st_uid != os.geteuid():
 raise SystemExit("Run as the cloud service user (astracloud), not root.")
with socket.socket() as s:s.bind(("127.0.0.1",0));port=s.getsockname()[1]
with tempfile.TemporaryDirectory(prefix="astra-agent-e2e-") as tmp:
 code=secrets.token_hex(16)
 pathlib.Path(tmp,"claim.json").write_text(json.dumps({"id":"rk3576","codeHash":hashlib.sha256(code.encode()).hexdigest()}))
 origin=f"http://127.0.0.1:{port}"
 env=dict(os.environ,ASTRA_WEB_STATE=tmp,ASTRA_WEB_ASSETS="/opt/astrarouter-web",ASTRA_CLOUD_STATE=str(root),ASTRA_WEB_ORIGIN=origin,ASTRA_WEB_PORT=str(port))
 proc=subprocess.Popen(["node","/opt/astrarouter-web/server.js"],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 cookie=""
 expected_engine=os.environ.get("ASTRA_EXPECT_TRIAGE_ENGINE")
 def call(path,payload=None):
  global cookie
  h={"Origin":origin,"Content-Type":"application/json","Cookie":cookie}
  req=urllib.request.Request(origin+path,headers=h,data=None if payload is None else json.dumps(payload).encode())
  with urllib.request.urlopen(req,timeout=8) as res:
   if res.headers.get("Set-Cookie"):cookie=res.headers["Set-Cookie"].split(";",1)[0]
   return res.status,json.load(res)
 try:
  for _ in range(35):
   try:urllib.request.urlopen(origin+"/",timeout=1).close();break
   except OSError:time.sleep(.15)
  assert call("/api/register",{"username":"wake-test","password":secrets.token_hex(20)})[0]==201
  _,data=call("/api/bind",{"code":code})
  assert data["device"]["online"]
  previous={t["id"] for t in data["device"]["status"].get("details",{}).get("ai",{}).get("tasks",[])}
  status,command=call("/api/control",{"action":"event.test"})
  assert status==202
  print("Web simulated critical event queued",command["id"],flush=True)
  deadline=time.monotonic()+120
  seen=""
  expected_task=None
  while time.monotonic()<deadline:
   _,data=call("/api/session")
   ai=data["device"]["status"].get("details",{}).get("ai",{})
   dec=ai.get("decision")
   if dec and dec.get("at")!=seen:
    seen=dec.get("at")
    print("decision",json.dumps({k:dec.get(k) for k in ("engine","action","stage","at","confidence","runMicros","taskId")}),flush=True)
    if dec.get("stage")=="wake_queued" and dec.get("taskId") not in previous and dec.get("taskId"):
     if expected_engine and dec.get("engine")!=expected_engine:
      raise SystemExit("Unexpected triage engine: "+str(dec.get("engine")))
     expected_task=dec["taskId"]
   for task in ai.get("tasks",[]):
    if task["id"] in previous or (expected_engine and task["id"]!=expected_task):continue
    if task.get("status")=="completed":
     result=task.get("result") or {}
     print("actual Pi result",json.dumps({k:result.get(k) for k in ("status","provider","model","httpStatus","elapsedMs","category")}),flush=True)
     raise SystemExit(0 if result.get("status")=="pass" else 3)
   time.sleep(3)
  raise SystemExit("Timed out before a new Pi result, check existing budget and events")
 finally:
  proc.terminate()
  try:proc.wait(timeout=5)
  except subprocess.TimeoutExpired:proc.kill();proc.wait()
