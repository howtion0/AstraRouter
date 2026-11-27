#!/usr/bin/env python3
"""Board-only HTTP/auth/hardware guard proof. Never prints passwords or cookies."""
import json, urllib.request, urllib.error, http.cookiejar, pathlib, secrets
url='http://127.0.0.1:18001'
cookies=http.cookiejar.CookieJar()
client=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cookies))
def call(path, method='GET', body=None, csrf=None, origin=None):
    headers={'Content-Type':'application/json'}
    if csrf: headers['X-CSRF-Token']=csrf
    if origin: headers['Origin']=origin
    req=urllib.request.Request(url+path,data=json.dumps(body).encode() if body is not None else None, headers=headers,method=method)
    try:
        with client.open(req,timeout=15) as r: return r.status,json.load(r)
    except urllib.error.HTTPError as e: return e.code,json.load(e)
def expect(label,result,code):
    assert result[0]==code,(label,result[0])
    print(json.dumps({'check':label,'http':result[0],'pass':True},ensure_ascii=False))
expect('health',call('/health'),200)
expect('unauthenticated status rejected',call('/api/status'),401)
expect('invalid login rejected',call('/api/login','POST',{'password':'incorrect'}),401)
secret=pathlib.Path('/var/lib/astra-router/admin.secret').read_text().strip()
r=call('/api/login','POST',{'password':secret}); expect('login',r,200); csrf=r[1]['csrf']
r=call('/api/status'); expect('status',r,200)
print(json.dumps({'state':r[1]['state'],'interfaces':r[1]['interfaces'],'memory':r[1]['memory']},ensure_ascii=False))
expect('CSRF rejected',call('/api/config','PUT',{}),403)
expect('cross-origin rejected',call('/api/config','PUT',{},csrf,'http://untrusted.invalid'),403)
expect('invalid interface rejected',call('/api/config','PUT',{'lan':'eth0;id'},csrf),400)
original=json.loads(pathlib.Path('/var/lib/astra-router/config.json').read_text()) if pathlib.Path('/var/lib/astra-router/config.json').exists() else None
if original and not original['enabled'] and not any(i['wireless'] for i in r[1]['interfaces']):
    try:
        expect('save AP configuration',call('/api/config','PUT',{'enabled':True,'passphrase':secrets.token_hex(12)},csrf),200)
        failure=call('/api/apply','POST',{},csrf)
        expect('no wireless hardware blocks AP activation',failure,400)
        assert '无线' in failure[1]['error']
    finally:
        expect('restore disabled configuration',call('/api/config','PUT',original,csrf),200)
        expect('persistent stop',call('/api/stop','POST',{},csrf),200)
else:
    print('Hardware guard mutation skipped: existing config or radio differs; no live network changed.')
