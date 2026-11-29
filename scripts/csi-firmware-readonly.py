#!/usr/bin/env python3
"""Read-only Intel TLV inspection. Layout from vendor iwlwifi @1eb5e046.
fw/file.h:119-149 TLV/header;156-165 capability;919-930 cmd version.
iwl-drv.c:402-421 capability index*32; TLVs padded to 4-byte alignment.
"""
import pathlib,struct,json,hashlib,datetime
p=pathlib.Path('/lib/firmware/iwlwifi-ty-a0-gf-a0-72.ucode');data=p.read_bytes()
header=struct.Struct('<II64sIIQ');tlv=struct.Struct('<II');cap=struct.Struct('<II');version=struct.Struct('<BBBB')
zero,magic,human,ver,build,ignore=header.unpack_from(data)
if zero!=0 or magic!=0x0a4c5749:raise ValueError('Unexpected Intel TLV header')
pos=header.size;caps={};commands=[];fw_version=[];types={}
while pos<len(data):
 if len(data)-pos<tlv.size:raise ValueError('Truncated TLV header')
 kind,length=tlv.unpack_from(data,pos);pos+=tlv.size
 if length>len(data)-pos:raise ValueError('TLV length exceeds firmware')
 payload=data[pos:pos+length];types[kind]=types.get(kind,0)+1
 if kind==30:
  if length!=cap.size:raise ValueError('Invalid capability size')
  index,bits=cap.unpack(payload);caps[index]=caps.get(index,0)|bits
 elif kind==48:
  if length%version.size:raise ValueError('Invalid cmd version length')
  for cmd,group,cmd_ver,notif_ver in version.iter_unpack(payload):
   if (group,cmd) in [(5,0x14),(8,0xfa),(8,0xfb)]:commands.append({'group':group,'cmd':cmd,'cmdVersion':cmd_ver,'notificationVersion':notif_ver})
 elif kind==36:
  fw_version.append({'length':length,'u32':list(struct.unpack('<'+'I'*(length//4),payload)) if length%4==0 else []})
 pos+=(length+3)&~3
 if pos>len(data):raise ValueError('Truncated TLV padding')
print(json.dumps({'checkedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'file':str(p),'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest(),'layoutSourceCommit':'1eb5e0460564d8092d039e1ea817a7be35900ffd','headerBytesDerivedFromStruct':header.size,'versionHeader':ver,'buildHeader':build,'fwVersionTLV36':fw_version,'capability90':bool(caps.get(90//32,0)&(1<<(90%32))),'capability91':bool(caps.get(91//32,0)&(1<<(91%32))),'csiApiVersionsTLV48':commands,'capabilityWords':{str(k):hex(v) for k,v in caps.items()},'tlvCount':sum(types.values()),'fileFullyParsed':pos==len(data),'driverReloaded':False,'rawCSICaptured':False},indent=2))
