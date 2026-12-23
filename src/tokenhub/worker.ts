import {parentPort} from 'node:worker_threads';
import {createServer,request,type IncomingMessage,type ServerResponse} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {timingSafeEqual} from 'node:crypto';
import {Sub2Api,httpJson,type Json} from './sub2api.js';

const configPath='/etc/astrarouter-tokenhub/worker.json';
const file=await stat(configPath);if(file.mode&0o077)throw Error('unsafe_tokenhub_config');
const config=JSON.parse(await readFile(configPath,'utf8')) as {email:string;password:string;relaySecret:string};
if(!config.email||!config.password||!/^\w{64}$/.test(config.relaySecret))throw Error('invalid_tokenhub_config');
const hub=new Sub2Api({email:config.email,password:config.password});
let active=0,requests=0,failures=0,memoryBlocked=false;
let runtimeStatus:Json={backend:"sub2api",healthy:false};
function json(res:ServerResponse,status:number,value:unknown){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));}
function address(req:IncomingMessage){return (req.socket.remoteAddress??'').replace(/^::ffff:/,'');}
export function allowedClient(ip:string){return ip==='127.0.0.1'||/^10\.(77\.0|42\.76|88\.0)\.\d{1,3}$/.test(ip)||/^192\.168\.(1|101|137)\.\d{1,3}$/.test(ip);}
function auth(req:IncomingMessage){const provided=Buffer.from(req.headers.authorization??'');const expected=Buffer.from('Bearer '+config.relaySecret);return ['127.0.0.1','10.88.0.1'].includes(address(req))&&provided.length===expected.length&&timingSafeEqual(provided,expected);}
async function body(req:IncomingMessage){const chunks:Buffer[]=[];let n=0;for await(const c of req){n+=c.length;if(n>8192)throw Error('body_too_large');chunks.push(c);}return JSON.parse(Buffer.concat(chunks).toString()) as Json;}
const admin=createServer(async(req,res)=>{if(!auth(req)){json(res,403,{error:'forbidden'});return;}try{if(req.url!=='/tokenhub'){json(res,404,{error:'not_found'});return;}if(req.method==='GET')json(res,200,{...await hub.summary(),runtime:runtimeStatus});else if(req.method==='POST')json(res,200,await hub.action(await body(req)));else json(res,405,{error:'method_not_allowed'});}catch(e){json(res,400,{error:(e as Error).message.startsWith('sub2api_')?(e as Error).message:'invalid_or_unavailable'});}});
const data=createServer((req,res)=>{
  if(!allowedClient(address(req))){json(res,403,{error:'local_network_only'});return;}
  if(!((req.method==='GET'&&req.url==='/v1/models')||(req.method==='POST'&&['/v1/chat/completions','/v1/responses'].includes(req.url??'')))){json(res,404,{error:'not_found'});return;}
  if(!req.headers.authorization?.startsWith('Bearer sk-astra-')){json(res,401,{error:'astra_key_required'});return;}
  if(memoryBlocked){json(res,503,{error:"board_memory_pressure"});return;}
  if(active>=4||Number(req.headers['content-length']??0)>1024*1024){json(res,429,{error:'capacity_limit'});return;}
  active++;requests++;let finished=false;const end=()=>{if(!finished){finished=true;active--;}};
  const headers:Record<string,string>={authorization:req.headers.authorization,'content-type':String(req.headers['content-type']??'application/json')};
  if(req.headers['content-length'])headers['content-length']=String(req.headers['content-length']);
  const upstream=request({hostname:'127.0.0.1',port:18085,path:req.url,method:req.method,headers,timeout:120000},reply=>{res.writeHead(reply.statusCode??502,{'Content-Type':reply.headers['content-type']??'application/json','Cache-Control':'no-store','X-Accel-Buffering':'no'});reply.pipe(res);});
  upstream.on('timeout',()=>upstream.destroy(Error('timeout')));upstream.on('error',()=>{failures++;if(!res.headersSent)json(res,502,{error:'tokenhub_upstream_unavailable'});else res.destroy();end();});
  let bytes=0;req.on('data',c=>{bytes+=c.length;if(bytes>1024*1024){upstream.destroy();req.destroy();}});req.pipe(upstream);res.on('close',()=>{upstream.destroy();end();});res.on('finish',end);
});
for(const server of [data,admin]){server.requestTimeout=15000;server.headersTimeout=5000;server.maxConnections=24;}
await Promise.all([new Promise<void>((resolve,reject)=>{admin.once('error',reject);admin.listen(18083,'0.0.0.0',resolve);}),new Promise<void>((resolve,reject)=>{data.once('error',reject);data.listen(18084,'0.0.0.0',resolve);})]);
async function report(id?:string){let healthy=false;try{healthy=(await httpJson('http://127.0.0.1:18085/health','GET',undefined,undefined,2500)).status===200;}catch{}const memory=await readFile('/sys/fs/cgroup/astra.slice/astra-tokenhub.slice/memory.current','utf8').then(Number).catch(()=>null);const available=await readFile('/proc/meminfo','utf8').then(v=>Number(/MemAvailable:\s+(\d+)/.exec(v)?.[1]??0)*1024).catch(()=>0);memoryBlocked=available>0&&available<1024**3;runtimeStatus={backend:'sub2api',healthy,active,requests,failures,port:18084,memoryBytes:memory,memoryBlocked};parentPort?.postMessage({type:'status',id,data:runtimeStatus});}
parentPort?.postMessage({type:'ready',module:'tokenhub',backend:'sub2api',port:18084});void report();const monitor=setInterval(()=>void report(),10000);monitor.unref();
parentPort?.on('message',m=>{if(m.type==='status')void report(m.id);if(m.type==='shutdown'){clearInterval(monitor);data.closeAllConnections();admin.closeAllConnections();data.close();admin.close();parentPort?.close();}});
