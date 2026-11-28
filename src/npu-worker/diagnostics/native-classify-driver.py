#!/usr/bin/env python3
import json,pathlib,signal,subprocess,sys,time
B=pathlib.Path('/var/lib/astra-router/diagnostics/rkllm-template-20261128/classify-probe');B.mkdir(exist_ok=True)
UNITS=['astra-rkllm-classify-qwen.service','astra-rkllm-classify-tiny.service'];OLD='rkllm-chat.service';passed=False

def cmd(*args,timeout=40):return subprocess.run(args,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=timeout)
def active(unit):return cmd('systemctl','is-active',unit,timeout=4).stdout.strip()=='active'
def emit(**data):
 with (B/'driver.jsonl').open('a') as f:f.write(json.dumps({'time':time.time(),**data})+'\n')
def mem():return int(next(x.split()[1] for x in pathlib.Path('/proc/meminfo').read_text().splitlines() if x.startswith('MemAvailable:')))
def interrupted(*args):raise RuntimeError('interrupted')
signal.signal(signal.SIGTERM,interrupted);signal.signal(signal.SIGINT,interrupted)
try:
 if not active(OLD) or pathlib.Path('/var/lib/astra-router/runtime/npu/environment.json').exists():raise RuntimeError('preflight failed')
 if mem()<1572864:raise RuntimeError('memory guard')
 if any(active(u) for u in UNITS):raise RuntimeError('unexpected active probe')
 (B/'armed').write_text('restore original\n');cmd('systemctl','stop',OLD)
 if active(OLD) or cmd('ss','-ltnH','sport = :8080').stdout.strip():raise RuntimeError('old service did not exit')
 for name,unit in zip(['qwen','tiny'],UNITS):
  if mem()<1572864:raise RuntimeError('memory guard prevents next model')
  t=time.monotonic();cmd('systemctl','start',unit)
  while active(unit):
   if mem()<1572864:cmd('systemctl','stop',unit);raise RuntimeError('memory guard')
   if time.monotonic()-t>75:cmd('systemctl','stop',unit);raise RuntimeError('model deadline')
   time.sleep(.5)
  cmd('systemctl','stop',unit)
  if active(unit):raise RuntimeError('model still running')
  result=json.loads((B/(name+'.json')).read_text())
  emit(stage='model_result',name=name,passed=result.get('passed'),error=result.get('error'))
  if result.get('passed'):passed=True;break
  if result.get('error')=='memory_guard':raise RuntimeError('memory guard; stop')
except Exception as e:emit(stage='failed',error=str(e))
finally:
 for unit in UNITS:cmd('systemctl','stop',unit)
 if not any(active(u) for u in UNITS) and (B/'armed').exists():
  r=cmd('systemctl','start',OLD);restored=active(OLD);emit(stage='rollback',restored=restored,returncode=r.returncode,pid=cmd('systemctl','show',OLD,'-p','MainPID').stdout.strip())
  if restored:(B/'armed').unlink(missing_ok=True)
 (B/'exit').write_text(('0' if passed else '1')+'\n')
sys.exit(0 if passed else 1)
