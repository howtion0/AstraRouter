#!/usr/bin/env python3
"""Board-only controlled AP bring-up; credentials never printed or passed in argv."""
import json,pathlib,urllib.request,urllib.error,http.cookiejar,secrets,os,time,subprocess,datetime
root=pathlib.Path('/var/lib/astra-router');client=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
csrf=''
def api(path,method='GET',value=None):
 headers={'Content-Type':'application/json'}
 if csrf:headers['X-CSRF-Token']=csrf
 req=urllib.request.Request('http://127.0.0.1:18001/api/'+path,data=json.dumps(value).encode() if value is not None else None,method=method,headers=headers)
 try:
  with client.open(req,timeout=20) as response:return json.load(response)
 except urllib.error.HTTPError as e:
  error=json.load(e).get('error','HTTP error');raise RuntimeError(str(e.code)+': '+error)
csrf=api('login','POST',{'password':(root/'admin.secret').read_text().strip()})['csrf']
before=api('status')
if before.get('pid') or before.get('config',{}).get('enabled'):raise RuntimeError('Existing router backend enabled; refusing to replace it')
radio=next((i for i in before['interfaces'] if i['name']=='wlan0'),None)
if not radio or not radio['wireless']:raise RuntimeError('wlan0 wireless interface not present')
routes_before=json.loads(subprocess.check_output(['ip','-j','route','show','default']))
password=secrets.token_urlsafe(18)
config={'enabled':True,'lan':'wlan0','wan':'eth0','ssid':'AstraRouter-Test','passphrase':password,'gateway':'10.77.0.1','country':'CN','channel':6}
api('config','PUT',config)
access=root/'wifi-test-access.json'
fd=os.open(access,os.O_CREAT|os.O_WRONLY|os.O_TRUNC,0o600)
with os.fdopen(fd,'w') as f:json.dump({'ssid':config['ssid'],'passphrase':password,'privateOnly':True},f)
os.chmod(access,0o600);del password
try:
 api('apply','POST',{})
 for _ in range(15):
  time.sleep(2);state=api('status')
  if state['state'] in ('routed-ap','setup-ap','backend-exited','blocked'):break
 if state['state'] not in ('routed-ap','setup-ap'):raise RuntimeError(state.get('error') or state['state'])
except Exception:
 api('stop','POST',{})
 raise
routes_after=json.loads(subprocess.check_output(['ip','-j','route','show','default']))
print(json.dumps({'time':datetime.datetime.now(datetime.timezone.utc).isoformat(),'state':state['state'],'pid':state['pid'],'interfaces':state['interfaces'],'memory':state['memory'],'defaultRouteUnchanged':routes_before==routes_after,'defaultRoute':routes_after,'ssid':'AstraRouter-Test','privateAccessFile':str(access),'phoneAssociationVerified':False,'dhcpNatClientVerified':False},ensure_ascii=False))
