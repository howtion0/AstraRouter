#!/usr/bin/env python3
"""Run pre-existing native demo sequentially, with original-service restoration."""
import datetime,json,pathlib,signal,subprocess,sys,time
BASE=pathlib.Path('/var/lib/astra-router/diagnostics/rkllm-template-20261128/native-probe')
BASE.mkdir(exist_ok=True)
UNITS=['astra-rkllm-native-qwen.service','astra-rkllm-native-tiny.service']
OLD='rkllm-chat.service';outcome=1
started='@'+str(int(time.time()))
def command(*args,timeout=35):return subprocess.run(args,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=timeout)
def emit(**data):
 data={'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),**data}
 with (BASE/'results.jsonl').open('a') as f:f.write(json.dumps(data,ensure_ascii=False)+'\n')
 print(json.dumps(data,ensure_ascii=False),flush=True)
def mem():return int(next(x.split()[1] for x in pathlib.Path('/proc/meminfo').read_text().splitlines() if x.startswith('MemAvailable:')))
def active(unit):return command('systemctl','is-active',unit,timeout=4).stdout.strip()=='active'
def logs(unit):
 result=command('journalctl','-u',unit,'--since',started,'--no-pager','-o','cat',timeout=4)
 if result.returncode:raise RuntimeError('journal failed: '+result.stdout[:160])
 return result.stdout

def interrupted(signum,frame):raise RuntimeError('interrupted '+str(signum))
signal.signal(signal.SIGTERM,interrupted);signal.signal(signal.SIGINT,interrupted)
try:
 if not active(OLD):raise RuntimeError('old service not active')
 if pathlib.Path('/var/lib/astra-router/runtime/npu/environment.json').exists():raise RuntimeError('NPU event exists')
 for unit in UNITS:
  if active(unit):raise RuntimeError('probe already active')
  logs(unit) # Ensure @epoch journal filter works before stopping original.
 if mem()<1572864:raise RuntimeError('low memory before probe')
 emit(stage='preflight',memAvailableKiB=mem(),oldPid=command('systemctl','show',OLD,'-p','MainPID').stdout.strip())
 (BASE/'armed').write_text('restore original after native probe\n')
 command('systemctl','stop',OLD)
 if active(OLD) or command('ss','-ltnH','sport = :8080').stdout.strip():raise RuntimeError('original did not exit')
 for name,unit in zip(['qwen','tiny'],UNITS):
  if mem()<1572864:raise RuntimeError('memory guard prevents next model')
  t0=time.monotonic();minimum=mem();reason='';last=''
  result=command('systemctl','start',unit)
  if result.returncode:raise RuntimeError('native service startup failed')
  emit(stage='model_start',name=name,limits=command('systemctl','show',unit,'-p','MainPID','-p','MemoryMax','-p','MemorySwapMax','-p','CPUQuotaPerSecUSec','-p','CPUAffinity','-p','RuntimeMaxUSec').stdout)
  while True:
   current=mem();minimum=min(minimum,current);last=logs(unit)
   native_bad=any(x in last.lower() for x in ['unkown shape','unknown shape','matmul run failed','rkllm init failed'])
   if current<1572864:reason='memory_guard'
   elif native_bad:reason='native_error'
   elif time.monotonic()-t0>40:reason='deadline'
   if reason:
    command('systemctl','stop',unit);emit(stage='guard_stop',name=name,reason=reason,memAvailableKiB=current);break
   if not active(unit):break
   time.sleep(.3)
  command('systemctl','stop',unit)
  if active(unit):raise RuntimeError('native model did not exit')
  last=logs(unit);(BASE/(name+'.log')).write_text(last)
  statuses=command('systemctl','show',unit,'-p','Result','-p','ExecMainStatus','-p','MemoryPeak').stdout
  # Human assesses the actual answer. Matching Paris alone is not classification validation.
  emit(stage='model_end',name=name,reason=reason or 'process_exit',elapsedMs=round((time.monotonic()-t0)*1000),memAvailableMinKiB=minimum,statuses=statuses,containsParis='paris' in last.lower())
  if reason=='memory_guard':raise RuntimeError('system memory pressure; no next model')
  if name=='qwen' and not reason and 'paris' in last.lower():
   outcome=0;emit(stage='simple_chat_pass',name=name,note='Not task-classification verification');break
  if name=='tiny' and not reason and 'paris' in last.lower():outcome=0;emit(stage='simple_chat_pass',name=name,note='Not task-classification verification')
except Exception as e:emit(stage='failed',error=str(e))
finally:
 for unit in UNITS:
  command('systemctl','stop',unit)
  try:(BASE/(unit+'.journal')).write_text(logs(unit))
  except Exception as e:emit(stage='log_error',error=str(e))
 if any(active(unit) for unit in UNITS):emit(stage='rollback_error',error='native process still active');outcome=2
 elif (BASE/'armed').exists():
  result=command('systemctl','start',OLD,timeout=45)
  restored=active(OLD)
  emit(stage='rollback',originalActive=restored,returncode=result.returncode,pid=command('systemctl','show',OLD,'-p','MainPID').stdout.strip())
  if restored:(BASE/'armed').unlink(missing_ok=True)
  else:outcome=2
 (BASE/'exit').write_text(str(outcome)+'\n')
sys.exit(outcome)
