import {readFile,readdir,readlink,access} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {basename,join} from 'node:path';
import {arch} from 'node:os';
const exec=promisify(execFile);
export interface PciDevice { address:string; vendor:string; device:string; classCode:string; driver:string|null }
export function summarize(pci:PciDevice[],phyNames:string[],iwAvailable:boolean) {
 const intelWireless=pci.filter(p=>p.vendor==='0x8086' && p.classCode.startsWith('0x0280'));
 return {
  state:intelWireless.length===0?'awaiting_pci_device':phyNames.length===0?'awaiting_wireless_phy':!iwAvailable?'awaiting_iw_tool':'backend_not_validated',
  intelWireless,phyNames,
  csi:{captureImplemented:false,collecting:false,framesReceived:0,dataKind:'none',driverValidated:false},
  ftm:{measurementImplemented:false,measuring:false,measurementsReceived:0,peerCapabilityVerified:false},
  apConcurrentCsiVerified:false,
 };
}
const text=async(path:string)=>readFile(path,'utf8').then(s=>s.trim(),()=>null);
const names=async(path:string)=>readdir(path).catch(()=>[] as string[]);
const exists=async(path:string)=>access(path).then(()=>true,()=>false);
export async function preflight(signal?:AbortSignal) {
 const kernel=await text('/proc/sys/kernel/osrelease');
 const devices=await names('/sys/bus/pci/devices'),pci:PciDevice[]=[];
 for(const address of devices.slice(0,256)) {
  const root=join('/sys/bus/pci/devices',address);
  const [vendor,device,classCode,driver]=await Promise.all([text(join(root,'vendor')),text(join(root,'device')),text(join(root,'class')),readlink(join(root,'driver')).then(basename,()=>null)]);
  if(vendor&&device&&classCode)pci.push({address,vendor,device,classCode,driver});
 }
 const phyNames=(await names('/sys/class/ieee80211')).filter(n=>/^phy[0-9]+$/.test(n)).slice(0,16);
 const iwPath=(await Promise.all(['/usr/sbin/iw','/usr/bin/iw','/sbin/iw'].map(async p=>await exists(p)?p:null))).find(Boolean);
 let iwOutput:string|null=null,iwError:string|null=null;
 if(iwPath && phyNames.length) {
  try {iwOutput=(await exec(iwPath,['phy'],{timeout:3000,maxBuffer:65536,signal,env:{PATH:'/usr/sbin:/usr/bin:/sbin:/bin',LANG:'C'}})).stdout;}
  catch(error) {iwError=(error as NodeJS.ErrnoException).code==='ABORT_ERR'?'aborted':'iw_query_failed';}
 }
 const configuration=kernel?await text(`/usr/src/linux-headers-${kernel}/.config`):null;
 const config:Record<string,string>={};
 for(const key of ['CONFIG_PCI','CONFIG_IWLWIFI','CONFIG_IWLMVM','CONFIG_MAC80211','CONFIG_CFG80211','CONFIG_DEBUG_FS'])config[key]=configuration?.match(new RegExp(`^${key}=(.+)$`,'m'))?.[1]??'unknown';
 return {time:new Date().toISOString(),kernel,architecture:arch(),readOnly:true,...summarize(pci,phyNames,Boolean(iwPath)),pci,config,tools:{iw:iwPath??null,feitcsiPresent:await exists('/usr/local/bin/feitcsi')||await exists('/usr/bin/feitcsi')},advertised:{ap:iwOutput===null?null:/^\s*\* AP\s*$/m.test(iwOutput),monitor:iwOutput===null?null:/^\s*\* monitor\s*$/m.test(iwOutput),ftmResponder:iwOutput===null?null:/FTM_RESPONDER/.test(iwOutput)},iwError,notes:['iw capability advertisements are not CSI samples or successful FTM measurements','Frontend binary presence does not prove a compatible patched driver','No interface mode, channel, firmware, module, or network configuration was changed']};
}
