#!/usr/bin/env python3
"""Private trial parameter setter. One NUL-terminated write; exact readback."""
from pathlib import Path
import os,sys,re
state=Path(sys.argv[1]);mode=sys.argv[2]
if os.geteuid()!=0 or not re.fullmatch(r'/var/lib/astra-csi-trial\.[A-Za-z0-9-]+',str(state)):
 raise SystemExit('invalid root trial directory')
parameter=Path('/sys/module/firmware_class/parameters/path')
original=(state/'fwpath.original.raw').read_bytes()
if not original.endswith(b'\n') or b'\0' in original:
 raise SystemExit('unexpected original parameter encoding')
value=str(state/'firmware').encode() if mode=='apply' else original[:-1]
if mode not in ('apply','restore') or len(value)>=255 or b'\n' in value or b'\0' in value:
 raise SystemExit('invalid parameter value')
if mode=='apply':(state/'fwpath-change-started').touch()
fd=os.open(parameter,os.O_WRONLY)
try:
 data=value+b'\0'
 if os.write(fd,data)!=len(data):raise RuntimeError('short sysfs write')
finally:os.close(fd)
actual=parameter.read_bytes();expected=value+b'\n'
if actual!=expected:raise RuntimeError('firmware lookup parameter readback mismatch')
print('firmware lookup '+mode+' verified; original_empty='+str(original==b'\n'))
