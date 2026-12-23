#!/usr/bin/env python3
"""Run under astracloud on the live cloud host. No paid model calls are made."""
import hashlib,json,os,pathlib,secrets,socket,subprocess,tempfile,time,urllib.request,urllib.error
root=pathlib.Path('/var/lib/astrarouter-cloud')
if (root / "state" / "commands").stat().st_uid != os.geteuid():raise SystemExit('Run as astracloud')
with socket.socket() as listener:
 listener.bind(('127.0.0.1',0));port=listener.getsockname()[1]
with tempfile.TemporaryDirectory(prefix='astra-tokenhub-web-') as tmp:
 code=secrets.token_hex(16)
 pathlib.Path(tmp,'claim.json').write_text(json.dumps({'id':'rk3576','codeHash':hashlib.sha256(code.encode()).hexdigest()}))
 origin=f'http://127.0.0.1:{port}'
 env=dict(os.environ,ASTRA_WEB_STATE=tmp,ASTRA_WEB_ASSETS='/opt/astrarouter-web',ASTRA_CLOUD_STATE=str(root),ASTRA_WEB_ORIGIN=origin,ASTRA_WEB_PORT=str(port),ASTRA_TOKENHUB_RELAY_FILE='/var/lib/astrarouter-web/tokenhub-relay')
 proc=subprocess.Popen(['node','/opt/astrarouter-web/server.js'],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 cookie='';test_key=None
 def call(path,payload=None):
  global cookie
  h={'Origin':origin,'Content-Type':'application/json','Cookie':cookie}
  req=urllib.request.Request(origin+path,headers=h,data=None if payload is None else json.dumps(payload).encode())
  with urllib.request.urlopen(req,timeout=25) as r:
   if r.headers.get('Set-Cookie'):cookie=r.headers['Set-Cookie'].split(';',1)[0]
   return r.status,json.load(r)
 try:
  for _ in range(30):
   try:urllib.request.urlopen(origin+'/',timeout=1).close();break
   except OSError:time.sleep(.2)
  try:call('/api/tokenhub');raise RuntimeError('Unauthorized access')
  except urllib.error.HTTPError as e:assert e.code==401
  assert call('/api/register',{'username':'tokenhub-e2e','password':secrets.token_hex(20)})[0]==201
  try:call('/api/tokenhub');raise RuntimeError('Unbound access')
  except urllib.error.HTTPError as e:assert e.code==403
  assert call('/api/bind',{'code':code})[0]==200
  status,data=call('/api/tokenhub');assert status==200
  key=next(k for k in data['keys'] if k['name']=='Windows Pi CLI');assert 'key' not in key
  log=next(u for u in data['usage'] if u['keyId']==key['id']);assert log['input']+log['output']>0
  print('Authenticated Web sees actual Windows usage',json.dumps(log),flush=True)
  _,created=call('/api/tokenhub',{'action':'key.create','name':'Web issuance smoke','quota':0.25,'daily':0.25});test_key=created['id'];assert created['key'].startswith('sk-astra-');print('Web key issuance succeeded id',test_key,flush=True)
  _,changed=call('/api/tokenhub',{'action':'key.update','id':test_key,'status':'inactive'});assert changed['status']=='inactive';print('Web revocation succeeded',flush=True)
  _,d=call('/api/tokenhub',{'action':'key.delete','id':test_key});assert d['ok'];test_key=None;print('Test Key removed',flush=True)
 finally:
  if test_key is not None:
   try:call('/api/tokenhub',{'action':'key.delete','id':test_key})
   except Exception:pass
  proc.terminate()
  try:proc.wait(timeout=5)
  except subprocess.TimeoutExpired:proc.kill();proc.wait()
