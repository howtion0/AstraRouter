#!/usr/bin/env python3
"""Explicit, bounded isolated WireGuard proof. No host routes/firewall changes."""
import argparse, hashlib, json, os, pathlib, signal, subprocess, sys, tempfile, threading, time, uuid

parser=argparse.ArgumentParser()
parser.add_argument('--run',action='store_true',required=True)
parser.add_argument('--output',required=True)
args=parser.parse_args()
os.umask(0o077)
output=pathlib.Path(args.output)
if not output.is_absolute() or os.geteuid()!=0:
    parser.error('root and absolute --output path required')
output.mkdir(parents=True,exist_ok=True)
report={'startedAt':time.strftime('%Y-%m-%dT%H:%M:%S%z'),'passed':False,'exitCode':1,'networkScope':'two temporary network namespaces only','samples':[]}
processes=[]; namespaces=[]; temp=None; stopping=threading.Event(); pressure=threading.Event()
unique=uuid.uuid4().hex[:8]; left='astra-wga-'+unique; right='astra-wgb-'+unique
interfaces={left:'awga'+unique,right:'awgb'+unique}
def interrupted(signum,frame): raise InterruptedError('Test interrupted')
for sig in (signal.SIGTERM,signal.SIGINT): signal.signal(sig,interrupted)
start=time.monotonic()

def run(argv,timeout=15,input=None):
    result=subprocess.run(argv,input=input,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=timeout,check=False)
    if result.returncode: raise RuntimeError('Command failed: '+pathlib.Path(argv[0]).name+' exit='+str(result.returncode))
    return result.stdout.decode().strip()

def memory():
    data=pathlib.Path('/proc/meminfo').read_text()
    return int(next(x.split()[1] for x in data.splitlines() if x.startswith('MemAvailable:')))*1024

def host_snapshot():
    return {'routes4':run(['ip','-4','route','show','table','all']),'routes6':run(['ip','-6','route','show','table','all']),'links':run(['ip','-o','link','show'])}

def rss(pid):
    try:
        text=pathlib.Path(f'/proc/{pid}/smaps_rollup').read_text().splitlines()
        return {x.split(':')[0]:int(x.split()[1])*1024 for x in text if x.startswith(('Rss:','Pss:'))}
    except (FileNotFoundError,ProcessLookupError,PermissionError): return {}

def monitor():
    severe=0
    while not stopping.wait(0.25):
        available=memory()
        values={'elapsedSeconds':round(time.monotonic()-start,3),'memAvailableBytes':available,'processes':[{'pid':p.pid,**rss(p.pid)} for p in processes[:2]]}
        report['samples'].append(values)
        try:
            psi=pathlib.Path('/proc/pressure/memory').read_text()
            avg=float(psi.split('avg10=')[1].split()[0])
        except FileNotFoundError: avg=None
        values['memorySomeAvg10']=avg
        severe=severe+1 if available<1024**3 or (avg is not None and avg>20) else 0
        if severe>=4 or time.monotonic()-start>90:
            pressure.set()
            for p in processes:
                try: os.killpg(p.pid,signal.SIGTERM)
                except ProcessLookupError: pass
            break

def spawn(ns,argv):
    p=subprocess.Popen(['ip','netns','exec',ns,*argv],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,env={**os.environ,'GOMAXPROCS':'1'},start_new_session=True)
    processes.append(p);return p

def nsrun(ns,argv,**kw):
    if pressure.is_set(): raise RuntimeError('Memory pressure or deadline; own processes terminated')
    return run(['ip','netns','exec',ns,*argv],**kw)

before=None
try:
    if memory()<1536*1024**2: raise RuntimeError('MemAvailable below 1.5 GiB')
    cg=pathlib.Path('/sys/fs/cgroup')/next(x.split('::',1)[1].strip().lstrip('/') for x in pathlib.Path('/proc/self/cgroup').read_text().splitlines() if x.startswith('0::'))
    limits={k:(cg/k).read_text().strip() for k in ('memory.max','memory.swap.max')}
    limits['cpu.max']=(cg/'cpu.max').read_text().strip() if (cg/'cpu.max').exists() else 'not-exposed'
    limits['cpuAffinity']=sorted(os.sched_getaffinity(0))
    if limits['memory.max']!='201326592' or limits['memory.swap.max']!='0': raise RuntimeError('Require MemoryMax=192M MemorySwapMax=0 cgroup')
    if limits['cpu.max']=='not-exposed':
        if len(limits['cpuAffinity'])!=1: raise RuntimeError('CPU quota unavailable: require actual single-CPU affinity')
    else:
        quota,period=limits['cpu.max'].split()
        if quota=='max' or int(quota)>int(period): raise RuntimeError('Require CPUQuota<=100%')
    report['resourceLimits']=limits
    before=host_snapshot()
    report['hostBefore']=before
    temp=pathlib.Path(tempfile.mkdtemp(prefix='astra-wg-proof-'))
    thread=threading.Thread(target=monitor,daemon=True);thread.start()
    for ns in (left,right):
        run(['ip','netns','add',ns]);namespaces.append(ns)
        nsrun(ns,['ip','link','set','lo','up'])
    # Both endpoints are created directly in their namespaces: no host veth transient.
    nsrun(left,['ip','link','add','under-a','type','veth','peer','name','under-b','netns',right])
    for ns,dev,addr in ((left,'under-a','192.0.2.1/30'),(right,'under-b','192.0.2.2/30')):
        nsrun(ns,['ip','address','add',addr,'dev',dev]);nsrun(ns,['ip','link','set',dev,'up'])
    public=[]
    for i in range(2):
        private=run(['wg','genkey'])
        (temp/f'key{i}').write_text(private+'\n')
        public.append(run(['wg','pubkey'],input=(private+'\n').encode()))
    for ns in (left,right):
        p=spawn(ns,['wireguard-go','-f',interfaces[ns]])
        for _ in range(40):
            if p.poll() is not None: raise RuntimeError('wireguard-go exited during startup')
            if subprocess.run(['ip','netns','exec',ns,'ip','link','show',interfaces[ns]],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=3).returncode==0:break
            time.sleep(0.05)
        else: raise RuntimeError('WireGuard interface creation timed out')
    for i,ns in enumerate((left,right)):
        peer=1-i
        nsrun(ns,['wg','set',interfaces[ns],'listen-port','51820','private-key',str(temp/f'key{i}'),'peer',public[peer],'allowed-ips',f'10.250.76.{peer+1}/32','endpoint',f'192.0.2.{peer+1}:51820','persistent-keepalive','1'])
        nsrun(ns,['ip','address','add',f'10.250.76.{i+1}/30','dev',interfaces[ns]])
        nsrun(ns,['ip','link','set',interfaces[ns],'up'])
    report['ping']=nsrun(left,['ping','-n','-c','3','-W','2','10.250.76.2'],timeout=12)
    payload=bytes(range(256))*4096
    expected=hashlib.sha256(payload).hexdigest();(temp/'public').mkdir();(temp/'public'/'payload').write_bytes(payload)
    server="import http.server,os;os.chdir("+repr(str(temp/'public'))+ ");http.server.HTTPServer(('10.250.76.2',18088),http.server.SimpleHTTPRequestHandler).serve_forever()"
    spawn(right,['python3','-c',server]);time.sleep(0.3)
    receiver="import urllib.request,hashlib,json;d=urllib.request.build_opener(urllib.request.ProxyHandler({})).open('http://10.250.76.2:18088/payload',timeout=10).read(1048577);print(json.dumps({'bytes':len(d),'sha256':hashlib.sha256(d).hexdigest()}))"
    transfer_start=time.monotonic();received=json.loads(nsrun(left,['python3','-c',receiver],timeout=15))
    received['seconds']=round(time.monotonic()-transfer_start,6);received['expectedSha256']=expected
    if received['bytes']!=len(payload) or received['sha256']!=expected: raise RuntimeError('Payload hash mismatch')
    report['transfer']=received;report['peers']=[]
    for ns in (left,right):
        handshake=int(nsrun(ns,['wg','show',interfaces[ns],'latest-handshakes']).split()[1])
        counters=nsrun(ns,['wg','show',interfaces[ns],'transfer']).split()
        rx,tx=int(counters[1]),int(counters[2])
        if handshake<=0 or rx<=0 or tx<=0: raise RuntimeError('Missing real handshake or traffic')
        report['peers'].append({'namespace':ns,'handshakeUnix':handshake,'rxBytes':rx,'txBytes':tx})
    time.sleep(0.5)
    if pressure.is_set() or not thread.is_alive(): raise RuntimeError('Resource monitor stopped test')
    report['passed']=True;report['exitCode']=0
except Exception as error:
    # Never include command output or key material in failure reports.
    report['error']=str(error) if isinstance(error,RuntimeError) else type(error).__name__
finally:
    stopping.set()
    for p in reversed(processes):
        if p.poll() is None:
            try: os.killpg(p.pid,signal.SIGTERM);p.wait(timeout=3)
            except ProcessLookupError: pass
            except subprocess.TimeoutExpired: os.killpg(p.pid,signal.SIGKILL);p.wait(timeout=3)
    cleanup_errors=[]
    for interface in interfaces.values():
        socket=pathlib.Path('/run/wireguard')/(interface+'.sock')
        if socket.exists():
            try: socket.unlink()
            except OSError: cleanup_errors.append('control-socket-'+interface)
    for ns in reversed(namespaces):
        try: run(['ip','netns','delete',ns])
        except Exception: cleanup_errors.append(ns)
    if temp:
        import shutil
        shutil.rmtree(temp)
    remaining=run(['ip','netns','list'])
    report['cleanup']={'namespacesAbsent':all(ns not in remaining for ns in namespaces),'processesExited':all(p.poll() is not None for p in processes),'errors':cleanup_errors}
    if before is not None:
        report['hostAfter']=host_snapshot()
        report['cleanup']['hostNetworkUnchanged']=before==report['hostAfter']
    if cleanup_errors or not report['cleanup']['namespacesAbsent'] or not report['cleanup']['processesExited'] or report['cleanup'].get('hostNetworkUnchanged') is False:
        report['passed']=False;report['exitCode']=1
    report['elapsedSeconds']=round(time.monotonic()-start,3)
    report['processMemoryPeaks']={str(p.pid):{key:max((sample.get(key,0) for row in report['samples'] for sample in row['processes'] if sample['pid']==p.pid),default=0) for key in ('Rss','Pss')} for p in processes[:2]}
    try: report['cgroupFinal']={key:(cg/key).read_text().strip() for key in ('memory.current','memory.peak','memory.events')}
    except (OSError,NameError): pass
    (output/'result.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report))
sys.exit(report['exitCode'])
