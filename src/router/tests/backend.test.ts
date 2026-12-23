import test from 'node:test';
import assert from 'node:assert/strict';
import {apIsReady} from '../backend.js';
test('AP state requires actual configured beacon channel and SSID',()=>{
  assert.equal(apIsReady('Interface wlan0\n\ttype AP\n\ttxpower 22.00 dBm','AstraRouter-Test'),false);
  assert.equal(apIsReady('Interface wlan0\n\tssid AstraRouter-Test\n\ttype AP\n\tchannel 6 (2437 MHz), width: 20 MHz','AstraRouter-Test'),true);
  assert.equal(apIsReady('Interface wlan0\n\tssid Other\n\ttype AP\n\tchannel 6 (2437 MHz)','AstraRouter-Test'),false);
});
