#!/usr/bin/python3
"""Owned passive monitor interface; no packet sockets, scans, TX, or channel changes."""
import json, os, pathlib, re, subprocess, sys
state=pathlib.Path(sys.argv[1]); action=sys.argv[2]
assert os.geteuid()==0 and re.fullmatch(r'/var/lib/astra-csi-trial\.[a-zA-Z0-9-]+',str(state))
name='astra-csi-mon'; device=pathlib.Path('/sys/class/net')/name
record=state/'monitor-owned.json'
def run(args): return subprocess.check_output(args,text=True)
def identity():
 return {'name':name,'ifindex':int((device/'ifindex').read_text()),'phy':str((device/'phy80211').resolve())}
if action=='start':
 assert not device.exists() and not record.exists(), 'Owned interface name already exists'
 phy=str(pathlib.Path('/sys/class/net/wlan0/phy80211').resolve())
 info=run(['/usr/sbin/iw','dev','wlan0','info'])
 assert 'channel 6 (2437 MHz), width: 20 MHz,' in info and 'no HT' not in info
 run(['/usr/sbin/iw','dev','wlan0','interface','add',name,'type','monitor','flags','none'])
 owned=identity()
 # Record immediately after success so rollback can clean failures during bring-up.
 record.write_text(json.dumps(owned)); record.chmod(0o600)
 assert owned['phy']==phy
 run(['/usr/sbin/ip','link','set','dev',name,'up'])
 info=run(['/usr/sbin/iw','dev','wlan0','info'])
 assert 'channel 6 (2437 MHz), width: 20 MHz,' in info and 'no HT' not in info
 mon=run(['/usr/sbin/iw','dev',name,'info'])
 assert 'type monitor' in mon
 (state/'monitor-status.txt').write_text('owned passive monitor created; same PHY; AP remained2437MHz HT20; no channel change or packet capture\n')
 print('Owned same-PHY passive monitor ready; AP channel unchanged')
elif action=='stop':
 if not record.exists(): sys.exit(0)
 owned=json.loads(record.read_text())
 assert owned['name']==name
 if device.exists():
  assert identity()==owned, 'Refuse to delete interface with changed ownership identity'
  run(['/usr/sbin/iw','dev',name,'del'])
 assert not device.exists()
 (state/'monitor-removed').touch()
 print('Owned monitor removed or already absent')
else: raise SystemExit('Unknown lifecycle action')
