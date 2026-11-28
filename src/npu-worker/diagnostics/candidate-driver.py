#!/usr/bin/env python3
"""One bounded, sequential model probe; always restore the original service."""
import datetime,json,os,pathlib,signal,subprocess,threading,time,urllib.request
BASE=pathlib.Path('/var/lib/astra-router/diagnostics/rkllm-template-20261128')
OUT=BASE/'probe'; OUT.mkdir(exist_ok=True)
MODEL='astra-rkllm-probe-model.service'; OLD='rkllm-chat.service'
RUNTIME=pathlib.Path('/var/lib/astra-router/runtime')
stop=threading.Event();trip=threading.Event();armed=False
started='@'+str(int(time.time()))
def command(*args,timeout=40):return subprocess.run(args,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=timeout)
def emit(**data):
 data={'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),**data}
 with (OUT/'results.jsonl').open('a') as f:f.write(json.dumps(data,ensure_ascii=False)+'\n')
 print(json.dumps(data,ensure_ascii=False),flush=True)
def available():
 return int(next(x.split()[1] for x in pathlib.Path('/proc/meminfo').read_text().splitlines() if x.startswith('MemAvailable:')))
def active(unit):return command('systemctl','is-active',unit,timeout=5).stdout.strip()=='active'
def endpoint():
 try:
  with urllib.request.urlopen('http://127.0.0.1:8080/api/ps',timeout=2) as r:return r.status==200
 except Exception:return False
def rollback():
 stop.set()
 result=command('systemctl','stop',MODEL,timeout=30)
 if active(MODEL):raise RuntimeError('candidate did not stop; refusing second model')
 if armed or (OUT/'armed').exists():
  result=command('systemctl','start',OLD,timeout=40)
  for _ in range(20):
   if active(OLD) and endpoint():break
   time.sleep(1)
  emit(stage='rollback',originalActive=active(OLD),endpoint=endpoint(),returncode=result.returncode)
  if active(OLD) and endpoint():(OUT/'armed').unlink(missing_ok=True)
  else:raise RuntimeError('original service restoration failed')
def interrupted(signum,frame):raise RuntimeError('driver interrupted '+str(signum))
signal.signal(signal.SIGTERM,interrupted);signal.signal(signal.SIGINT,interrupted)
def monitor():
 while not stop.wait(.5):
  try:
   mem=available();journal=command('journalctl','-u',MODEL,'--since',started,'--no-pager','-o','cat',timeout=3)
   if journal.returncode:raise RuntimeError('journal reader failed: '+journal.stdout[:160])
   logs=journal.stdout
   bad=any(x in logs.lower() for x in ['unkown shape','unknown shape','matmul run failed'])
   if mem<1572864 or bad:
    trip.set();emit(stage='guard_stop',memAvailableKiB=mem,nativeError=bad)
    command('systemctl','stop',MODEL,timeout=30);return
  except Exception as e:trip.set();emit(stage='monitor_error',error=str(e));command('systemctl','stop',MODEL,timeout=30);return
try:
 probe=command('journalctl','-u',MODEL,'--since',started,'--no-pager',timeout=3)
 if probe.returncode:raise RuntimeError('journal preflight failed')
 if (RUNTIME/'npu/environment.json').exists():raise RuntimeError('NPU event file exists')
 for d in ['pending','processing']:
  if list((RUNTIME/'wake'/d).glob('*.json')):raise RuntimeError('wake queue not empty')
 if not active(OLD):raise RuntimeError('original model not active')
 if active(MODEL):raise RuntimeError('candidate unexpectedly active')
 if available()<1572864:raise RuntimeError('insufficient available RAM')
 emit(stage='preflight',memAvailableKiB=available(),original=command('systemctl','show',OLD,'-p','MainPID').stdout.strip())
 (OUT/'armed').write_text('restore original model after this probe\n');armed=True
 command('systemctl','stop',OLD)
 if active(OLD):raise RuntimeError('original failed to stop')
 listeners=command('ss','-ltnH','sport = :8080').stdout.strip()
 if listeners:raise RuntimeError('8080 still listening; refusing second model')
 command('systemctl','start',MODEL)
 threading.Thread(target=monitor,daemon=True).start()
 for _ in range(25):
  if trip.is_set():raise RuntimeError('guard triggered on candidate startup')
  if endpoint():break
  if not active(MODEL):raise RuntimeError('candidate startup failed')
  time.sleep(1)
 else:raise RuntimeError('candidate readiness timeout')
 emit(stage='candidate_ready',memAvailableKiB=available(),limits=command('systemctl','show',MODEL,'-p','MemoryMax','-p','MemorySwapMax','-p','CPUQuotaPerSecUSec','-p','CPUAffinity','-p','MainPID','-p','MemoryCurrent').stdout)
 skills='Classify a household router event. Return ONLY JSON with action and reason. action: ignore for healthy routine; record for ordinary status changes; wake for persistent failures requiring investigation. reason is a short sentence. Do not execute commands.'
 cases=[('healthy','Router and Internet healthy; all devices working normally.','ignore'),('record','A new known household device joined WiFi; Internet remains healthy.','record'),('complexwake','SIMULATED TEST ONLY: Internet has been down for ten minutes and automatic reconnect failed. Diagnosis needs further reasoning.','wake')]
 for name,summary,expected in cases:
  if trip.is_set() or available()<1572864:raise RuntimeError('guard prevents next request')
  body={'stream':True,'think':True,'messages':[{'role':'system','content':skills},{'role':'user','content':json.dumps({'kind':'integration-test-'+name,'summary':summary})}]}
  text='';decision=None;t0=time.monotonic();deadline=t0+15
  with urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8080/v1/chat/completions',data=json.dumps(body).encode(),headers={'Content-Type':'application/json'}),timeout=15) as r:
   for line in r:
    if trip.is_set() or time.monotonic()>deadline:raise RuntimeError('guard or request deadline')
    if not line.startswith(b'data:'):continue
    payload=line[5:].strip()
    if payload==b'[DONE]':break
    text+=json.loads(payload)['choices'][0]['delta'].get('content','')
    if len(text)>1200:raise RuntimeError('response size limit')
    try:
     obj=json.loads(text.strip())
     if isinstance(obj,dict) and set(obj)=={'action','reason'} and obj['action'] in ['ignore','record','wake'] and isinstance(obj['reason'],str) and len(obj['reason'])<=300:decision=obj;break
    except json.JSONDecodeError:pass
  emit(stage='case',name=name,expected=expected,response=text,decision=decision,elapsedMs=round((time.monotonic()-t0)*1000),passed=bool(decision and decision['action']==expected),memAvailableKiB=available())
  if not decision or decision['action']!=expected:raise RuntimeError('classification did not pass')
  time.sleep(1)
 emit(stage='probe_pass',note='Three cases only; not long-term quality validation')
 (OUT/'exit').write_text('0\n')
except Exception as e:
 emit(stage='failed',error=str(e));(OUT/'exit').write_text('1\n')
finally:
 stop.set()
 try:
  (OUT/'candidate-native.log').write_text(command('journalctl','-u',MODEL,'--since',started,'--no-pager').stdout)
  rollback()
 except Exception as e:emit(stage='rollback_error',error=str(e));(OUT/'exit').write_text('2\n')
