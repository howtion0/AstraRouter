import test from 'node:test';
import assert from 'node:assert/strict';
import {keyShape} from '../sub2api.js';
test('published key metadata masks secrets and retains quota',()=>{const key=keyShape({id:1,name:'Windows',key:'sk-astra-123456789abcdef',quota:5,quota_used:0.1});assert.equal(key.masked,'sk-astr…cdef');assert.equal(key.used,0.1);assert.equal('key' in key,false);});
