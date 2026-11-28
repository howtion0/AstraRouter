import {createServer,type Server,type IncomingMessage} from 'node:http';
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {readFile,writeFile,lstat,mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';
export class ApiError extends Error {constructor(message:string,public statusCode=400){super(message);}}
export interface ApiRequest {method:string;path:string;query:Record<string,string>;body:unknown}
export class ControlApi {
 private server?:Server;private token='';private active=0;
 constructor(private tokenPath:string,private execute:(request:ApiRequest)=>Promise<unknown>,private port=18002){}
 async start(){await mkdir(dirname(this.tokenPath),{recursive:true,mode:0o700});try{await writeFile(this.tokenPath,randomBytes(32).toString('hex')+'\n',{flag:'wx',mode:0o600});}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;}const st=await lstat(this.tokenPath);if(!st.isFile()||(st.mode&0o077)||st.size>256)throw Error('invalid_api_credentials');this.token=(await readFile(this.tokenPath,'utf8')).trim();if(!/^[a-f0-9]{64}$/.test(this.token))throw Error('invalid_api_credentials');
  this.server=createServer(async(req,res)=>{const reply=(status:number,value:unknown)=>{if(res.destroyed||res.writableEnded)return;res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));};if(this.active>=16){reply(429,{error:'api_busy'});return;}this.active++;
   try{if(req.url==='/health'&&req.method==='GET'){reply(200,{alive:true});return;}const a=createHash('sha256').update(req.headers.authorization??'').digest(),b=createHash('sha256').update('Bearer '+this.token).digest();if(!timingSafeEqual(a,b)){reply(401,{error:'unauthorized'});return;}
    if((req.url?.length??0)>2048)throw new ApiError('url_too_long',414);const u=new URL(req.url??'/','http://localhost');if(!['GET','POST','PUT','DELETE'].includes(req.method??''))throw new ApiError('method_not_allowed',405);
    const body=['POST','PUT'].includes(req.method!)?await this.body(req):null;
    const value=await this.execute({method:req.method!,path:u.pathname,query:Object.fromEntries(u.searchParams),body});reply(200,value);
   }catch(e){const code=(e as {statusCode?:number}).statusCode;reply(code&&code>=400&&code<=599?code:500,{error:code?(e as Error).message:'internal_error'});}finally{this.active--;}});
  this.server.requestTimeout=10000;this.server.headersTimeout=5000;this.server.timeout=15000;this.server.maxRequestsPerSocket=100;
  await new Promise<void>((resolve,reject)=>{this.server!.once('error',reject);this.server!.listen(this.port,'127.0.0.1',resolve);});return this.server.address();
 }
 private async body(req:IncomingMessage){if(req.headers['content-type']?.split(';')[0]!=='application/json')throw new ApiError('json_required',415);return new Promise<unknown>((resolve,reject)=>{let chunks:Buffer[]=[],bytes=0,done=false;const timer=setTimeout(()=>finish(new ApiError('body_timeout',408)),5000);const finish=(err?:Error,value?:unknown)=>{if(done)return;done=true;clearTimeout(timer);chunks=[];if(err)reject(err);else resolve(value);};req.on('data',(chunk:Buffer)=>{if(done)return;bytes+=chunk.length;if(bytes>16384){finish(new ApiError('body_too_large',413));return;}chunks.push(chunk);});req.on('end',()=>{if(done)return;try{finish(undefined,JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch{finish(new ApiError('invalid_json'));}});req.on('error',()=>finish(new ApiError('request_aborted',400)));req.on('aborted',()=>finish(new ApiError('request_aborted',400)));});}
 async close(){if(!this.server)return;this.server.closeIdleConnections();await new Promise<void>(resolve=>this.server!.close(()=>resolve()));this.token='';}
}
