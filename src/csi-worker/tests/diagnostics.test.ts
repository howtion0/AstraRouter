import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {Worker} from 'node:worker_threads';
import {summarize} from '../diagnostics.js';
const device={address:'0000:01:00.0',vendor:'0x8086',device:'0x2725',classCode:'0x028000',driver:'iwlwifi'};
test('no PCI card is distinct from missing Wi-Fi PHY/tool',()=>{
 assert.equal(summarize([],[],false).state,'awaiting_pci_device');
 assert.equal(summarize([device],[],false).state,'awaiting_wireless_phy');
 assert.equal(summarize([device],['phy0'],false).state,'awaiting_iw_tool');
});
test('normal driver and PHY do not imply CSI or AP concurrency success',()=>{
 const data=summarize([device],['phy0'],true);
 assert.equal(data.state,'backend_not_validated');assert.equal(data.csi.collecting,false);assert.equal(data.csi.framesReceived,0);assert.equal(data.csi.dataKind,'none');assert.equal(Object.hasOwn(data,'ftm'),false);assert.equal(data.apConcurrentCsiVerified,false);
});
test('Intel non-wireless PCI devices do not count as wireless hardware',()=>assert.equal(summarize([{...device,classCode:'0x020000'}],[],true).state,'awaiting_pci_device'));
test('worker rejects capture commands and exits cleanly', {timeout:5000},async()=>{
 const w=new Worker(new URL('../worker.js',import.meta.url));
 try {
  assert.equal((await once(w,'message'))[0].captureImplemented,false);
  let response=once(w,'message');w.postMessage({type:'capture',id:'test'});assert.equal((await response)[0].error,'csi_capture_not_implemented');
  response=once(w,'message');w.postMessage({type:'ftm',id:'removed'});assert.equal((await response)[0].error,'csi_capture_not_implemented');
  const exited=once(w,'exit');response=once(w,'message');w.postMessage({type:'shutdown'});assert.equal((await response)[0].ok,true);assert.equal((await exited)[0],0);
 } finally {await w.terminate();}
});
