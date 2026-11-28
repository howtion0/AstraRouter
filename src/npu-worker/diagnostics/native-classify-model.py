#!/usr/bin/env python3
import json,os,pathlib,selectors,signal,subprocess,sys,time
NAME=sys.argv[1];BASE=pathlib.Path('/var/lib/astra-router/diagnostics/rkllm-template-20261128/classify-probe');BASE.mkdir(exist_ok=True)
MODEL={'qwen':'Qwen2.5-1.5B-rk3576-w4a16.rkllm','tiny':'TinyLlama-1.1B-Chat-v1.0-rk3576-w4a16.rkllm'}[NAME]
def mem():return int(next(x.split()[1] for x in pathlib.Path('/proc/meminfo').read_text().splitlines() if x.startswith('MemAvailable:')))
results={'name':NAME,'cases':[],'passed':False};proc=None;raw=bytearray();buf=bytearray();sel=selectors.DefaultSelector()
def read_until(marker,seconds):
 deadline=time.monotonic()+seconds
 while marker not in buf:
  if mem()<1572864:raise RuntimeError('memory_guard')
  if time.monotonic()>deadline:raise RuntimeError('deadline')
  if proc.poll() is not None:raise RuntimeError('native exited early')
  for key,_ in sel.select(.25):
   data=os.read(key.fd,4096)
   if not data:raise RuntimeError('native EOF')
   raw.extend(data);buf.extend(data)
   lower=bytes(buf).lower()
   if any(x in lower for x in [b'unkown shape',b'unknown shape',b'matmul run failed',b'init failed']):raise RuntimeError('native_error')
   if len(buf)>131072:raise RuntimeError('output_limit')
 pos=buf.index(marker);answer=bytes(buf[:pos]);del buf[:pos+len(marker)];return answer.decode('utf8','replace')
def interrupted(sig,frame):raise RuntimeError('interrupted')
signal.signal(signal.SIGTERM,interrupted);signal.signal(signal.SIGINT,interrupted)
try:
 cg=pathlib.Path('/sys/fs/cgroup')/pathlib.Path(pathlib.Path('/proc/self/cgroup').read_text().strip().split(':')[-1]).relative_to('/')
 cpus=(cg/'cpuset.cpus.effective').read_text().strip()
 if cpus not in ['4-5','4,5']:raise RuntimeError('effective CPU set is not exactly 4,5: '+cpus)
 results['cgroup']={'path':str(cg),'effectiveCPUs':cpus,'cpuMax':(cg/'cpu.max').read_text().strip(),'memoryMax':(cg/'memory.max').read_text().strip(),'swapMax':(cg/'memory.swap.max').read_text().strip()}
 env=dict(os.environ,LD_LIBRARY_PATH='/home/cat/rkllm/demo_Linux_aarch64/lib')
 proc=subprocess.Popen(['/usr/bin/stdbuf','-o0','-e0','/home/cat/rkllm/demo_Linux_aarch64/llm_demo','/home/cat/rkllm-models/'+MODEL,'64','512'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,env=env)
 sel.register(proc.stdout,selectors.EVENT_READ);read_until(b'user: ',25)
 results['nativePid']=proc.pid
 results['threadCPULists']=sorted(set(next(x.split(':',1)[1].strip() for x in f.read_text().splitlines() if x.startswith('Cpus_allowed_list:')) for f in pathlib.Path('/proc/'+str(proc.pid)+'/task').glob('*/status')))
 cases=[('healthy','Internet is healthy and all connected devices work normally.','ignore'),('new-device','One new known household device joined WiFi. Internet remains healthy.','record'),('complex-issue','SIMULATED TEST: Internet has been down for 10 minutes. Automatic reconnect failed. Further diagnosis is needed.','wake')]
 for name,event,expected in cases:
  prompt='Classify the router status. Choose ignore for healthy routine, record for ordinary device changes, or wake for persistent failures needing diagnosis. Return ONLY a JSON object with action and a short reason. Status: '+event
  start=time.monotonic();proc.stdin.write((prompt+'\n').encode());proc.stdin.flush()
  answer=read_until(b'user: ',15)
  if answer.startswith('robot: '):answer=answer[len('robot: '):]
  answer=answer.strip();decision=None
  try:
   obj=json.loads(answer)
   if isinstance(obj,dict) and set(obj)=={'action','reason'} and obj['action'] in ['ignore','record','wake'] and isinstance(obj['reason'],str) and len(obj['reason'])<=300:decision=obj
  except json.JSONDecodeError:pass
  passed=bool(decision and decision['action']==expected)
  results['cases'].append({'name':name,'event':event,'expected':expected,'response':answer,'decision':decision,'elapsedMs':round((time.monotonic()-start)*1000),'passed':passed,'memAvailableKiB':mem()})
  if not passed:raise RuntimeError('classification_failed')
 results['passed']=True
 proc.stdin.write(b'exit\n');proc.stdin.flush();proc.wait(timeout=5)
except Exception as e:results['error']=str(e)
finally:
 if proc and proc.poll() is None:
  proc.terminate()
  try:proc.wait(timeout=5)
  except subprocess.TimeoutExpired:proc.kill();proc.wait(timeout=5)
 if proc:results['nativeExit']=proc.returncode
 (BASE/(NAME+'.raw.log')).write_bytes(raw)
 (BASE/(NAME+'.json')).write_text(json.dumps(results,ensure_ascii=False,indent=2)+'\n')
 print(json.dumps(results,ensure_ascii=False),flush=True)
sys.exit(0 if results['passed'] else 1)
