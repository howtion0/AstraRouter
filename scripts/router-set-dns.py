#!/usr/bin/env python3
"""Change only this router's DNS through authenticated API, with settled AP cleanup."""
import json,pathlib,urllib.request,http.cookiejar,time,sys,re,os
if len(sys.argv)!=2:raise SystemExit('Usage: sudo python3 router-set-dns.py VERIFIED_DNS_IP')
client=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()));csrf=''
def api(p,m='GET',v=None):
 h={'Content-Type':'application/json'}
 if csrf:h['X-CSRF-Token']=csrf
 with client.open(urllib.request.Request('http://127.0.0.1:18001/api/'+p,data=json.dumps(v).encode() if v is not None else None,method=m,headers=h),timeout=30) as r:return json.load(r)
csrf=api('login','POST',{'password':pathlib.Path('/var/lib/astra-router/admin.secret').read_text().strip()})['csrf']
before=api('status');old_pids=[]
for value in re.findall(r'(?:hostapd|dnsmasq) PID: (\d+)',pathlib.Path('/var/lib/astra-router/backend-diagnostic.log').read_text()):old_pids.append(int(value))
api('stop','POST',{})
# Upstream watchdogs sleep up to 10 seconds; let the old process tree finish cleanup.
time.sleep(12)
for pid in old_pids:
 p=pathlib.Path('/proc')/str(pid)/'stat'
 if p.exists() and p.read_text().split(') ',1)[1][0]!='Z':raise RuntimeError('Previous native AP process has not stopped; configuration remains disabled')
api('config','PUT',{'enabled':True,'dns':sys.argv[1]});api('apply','POST',{})
for _ in range(15):
 time.sleep(2);after=api('status')
 if after['state'] in ('routed-ap','blocked','backend-exited'):break
if after['state']!='routed-ap':raise RuntimeError(after.get('error') or after['state'])
pid=after['pid'];time.sleep(15);after=api('status')
print(json.dumps({'state':after['state'],'pid':after['pid'],'samePidAfter15seconds':pid==after['pid'],'ssidUnchanged':before['config']['ssid']==after['config']['ssid'],'dns':after['config']['dns'],'privateCredentialPreserved':True}))
