#!/usr/bin/env python3
"""Board-only integration probe. Reads the private token without printing it.
Temporarily pauses compute scheduling; does not toggle router/tunnel or make a cloud call.
"""
import datetime, hashlib, json, pathlib, urllib.request, urllib.error, uuid

STATE = pathlib.Path('/var/lib/astra-router/runtime')
TOKEN = (STATE / 'controller-api.token').read_text().strip()
BASE = 'http://127.0.0.1:18002'
results = []

def call(method, path, body=None, auth=True, expect=200):
    headers = {'Authorization': 'Bearer '+TOKEN} if auth else {}
    data = None
    if body is not None:
        data = json.dumps(body).encode(); headers['Content-Type'] = 'application/json'
    request = urllib.request.Request(BASE+path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=18) as response:
            status, raw = response.status, response.read()
    except urllib.error.HTTPError as error:
        status, raw = error.code, error.read()
    results.append({'method':method,'path':path,'status':status,'expected':expect})
    assert status == expect, (method, path, status, raw[:160])
    return json.loads(raw)

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest() if path.exists() else None

def main():
    call('GET','/health',auth=False)
    call('GET','/v1/status',auth=False,expect=401)
    original = call('GET','/v1/status')
    modules = call('GET','/v1/modules')
    schedule = call('GET','/v1/scheduler')
    budget = digest(STATE/'cloud-budget.json')
    task_id = str(uuid.uuid4())
    env = STATE/'npu/environment.json'
    env_before = env.read_bytes() if env.exists() else None
    try:
        call('PUT','/v1/scheduler',{'enabled':False})
        call('PUT','/v1/modules/cloud',{'enabled':False})
        call('PUT','/v1/modules/npu',{'enabled':False})
        now = datetime.datetime.now(datetime.timezone.utc)
        task = {'id':task_id,'createdAt':now.isoformat(),'expiresAt':(now+datetime.timedelta(minutes=5)).isoformat(),'reason':'controller integration test','context':'Synthetic queue check; cancelled before dispatch.'}
        first=call('POST','/v1/tasks',task); second=call('POST','/v1/tasks',task)
        assert not first['duplicate'] and second['duplicate']
        assert any(t['id']==task_id and t['status']=='pending' for t in call('GET','/v1/tasks'))
        call('DELETE','/v1/tasks/'+task_id)
        call('PUT','/v1/modules/router',{'enabled':False},expect=404)
        call('PUT','/v1/scheduler',{'job':'memory','enabled':False},expect=400)
        call('POST','/v1/messages',{'type':'controller.command','payload':{}},expect=400)
        receipt=call('POST','/v1/messages',{'type':'device.status','payload':{'kind':'synthetic-controller-smoke','summary':'Gateway enqueue test only','online':True}})
        assert receipt['accepted']
        # Same commands consumer is FIFO, while the environment consumer is independent.
        import time
        deadline=time.monotonic()+2
        while time.monotonic()<deadline:
            if env.exists() and 'synthetic-controller-smoke' in env.read_text(): break
            time.sleep(.05)
        else: raise AssertionError('device message not consumed')
        call('GET','/v1/logs?limit=10')
        call('GET','/v1/bus')
        call('GET','/v1/memory')
        assert budget == digest(STATE/'cloud-budget.json'), 'probe must not spend cloud budget'
    finally:
        if env_before is None: env.unlink(missing_ok=True)
        else: env.write_bytes(env_before)
        call('PUT','/v1/modules/npu',{'enabled':modules['desired']['npu']})
        call('PUT','/v1/modules/cloud',{'enabled':original['cloudEnabled']})
        call('PUT','/v1/scheduler',{'enabled':schedule['enabled']})
    final=call('GET','/v1/status')
    assert original['pid']==final['pid'],'API operations must not spawn another Node or restart host'
    print(json.dumps({'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'passed':True,'checks':results,'nodePid':final['pid'],'rssBytes':final['rssBytes'],'memory':final['memory'],'bus':final['bus'],'cloudBudgetUnchanged':budget==digest(STATE/'cloud-budget.json'),'syntheticTaskCancelled':task_id},indent=2))

if __name__=='__main__': main()
