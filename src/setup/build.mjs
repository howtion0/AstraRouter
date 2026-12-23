#!/usr/bin/env node
// Offline orchestration only: never installs dependencies or starts services.
import {readFileSync,readdirSync,existsSync,realpathSync} from 'node:fs';
import {resolve,dirname,relative,isAbsolute,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const command=process.argv[2]??'test';
if(process.argv.length>3||!['build','test','list','help'].includes(command)){
  console.error('Usage: node src/setup/build.mjs [build|test|list|help]');process.exit(2);
}
if(command==='help'){console.log('build: compile all registered TypeScript modules; test: build then run local tests; list: print module paths. No downloads, installs, model calls, or service changes.');process.exit(0);}
function local(path){
  if(typeof path!=='string'||isAbsolute(path)||path.split(/[\\/]/).includes('..'))throw Error('Invalid manifest path');
  const full=resolve(root,path);if(relative(root,full).startsWith('..'))throw Error('Path outside repository');
  if(existsSync(full)&&relative(root,realpathSync(full)).startsWith('..'))throw Error('Symlink escapes repository');
  return full;
}
const manifest=JSON.parse(readFileSync(join(root,'src/setup/modules.json'),'utf8'));
if(manifest.schemaVersion!==1||!Array.isArray(manifest.modules)||manifest.modules.length===0||manifest.modules.length>32)throw Error('Invalid module manifest');
const modules=manifest.modules,names=new Set();
for(const m of modules){
  if(!/^[a-z][a-z0-9-]*$/.test(m.name)||names.has(m.name))throw Error('Invalid module name');names.add(m.name);
  for(const key of ['config','tests','output','entry'])local(m[key]);
}
if(command==='list'){for(const m of modules)console.log(`${m.name}\t${m.config}\t${m.output}\t${m.entry}`);process.exit(0);}
if(Number(process.versions.node.split('.')[0])<24)throw Error('Node.js >=24 required');
const compiler=join(root,'node_modules/typescript/bin/tsc');
if(!existsSync(compiler))throw Error('Dependencies missing: prepare root package-lock.json with npm ci before building (offline cache may be used).');
function run(args){
  const result=spawnSync(process.execPath,args,{cwd:root,stdio:'inherit',env:{...process.env,MAKEFLAGS:'-j1'}});
  if(result.error){console.error(result.error.message);process.exit(1);}
  if(result.status!==0){console.error(`Build/test failed${result.signal?' ('+result.signal+')':''}`);process.exit(result.status??1);}
}
for(const m of modules){console.log(`Building ${m.name}`);run([compiler,'-p',local(m.config)]);}
if(command==='test'){
  const tests=[];
  for(const m of modules){
    const files=readdirSync(local(m.tests)).filter(name=>name.endsWith('.test.js')).sort();
    if(!files.length)throw Error(`No compiled tests for ${m.name}`);
    tests.push(...files.map(name=>join(local(m.tests),name)));
  }
  run(['--test','--test-concurrency=1',...tests]);
}
