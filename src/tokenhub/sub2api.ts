import {randomBytes} from 'node:crypto';
import {request} from 'node:http';

export type Json = Record<string, any>;
const base = 'http://127.0.0.1:18085/api/v1';
export const GROUP = 'AstraRouter DeepSeek';
export const MODEL_IDS = ['deepseek-flash','deepseek-v4-pro','deepseek-chat','deepseek-reasoner'];
const accountShape = (a:Json) => ({id:a.id,name:a.name,platform:a.platform,status:a.status,configured:true,concurrency:a.concurrency});
export const keyShape = (k:Json) => ({id:k.id,name:k.name,masked:typeof k.key==='string'?k.key.slice(0,7)+'…'+k.key.slice(-4):'—',status:k.status,quota:k.quota,used:k.quota_used,lastUsed:k.last_used_at,dailyLimit:k.rate_limit_1d,dailyUsed:k.usage_1d});
function rows(value:any):Json[]{return Array.isArray(value)?value:Array.isArray(value?.items)?value.items:[];}
function string(value:unknown,max=100){if(typeof value!=='string'||!value.trim()||value.length>max)throw new Error('invalid_input');return value.trim();}
function id(value:unknown){const n=Number(value);if(!Number.isSafeInteger(n)||n<1)throw new Error('invalid_id');return n;}
function limit(value:unknown){const n=Number(value);if(!Number.isFinite(n)||n<0||n>1000)throw new Error('invalid_limit');return n;}
export function httpJson(url:string,method='GET',payload?:unknown,token?:string,timeout=12000):Promise<{status:number;data:Json}>{
  return new Promise((resolve,reject)=>{
    const body=payload===undefined?undefined:JSON.stringify(payload);
    const req=request(url,{method,signal:AbortSignal.timeout(timeout),headers:{...(token?{Authorization:`Bearer ${token}`}:{}) ,...(body===undefined?{}:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)})}},res=>{
      const chunks:Buffer[]=[];let size=0;res.on('data',chunk=>{size+=chunk.length;if(size>2*1024*1024){req.destroy(Error('response_too_large'));return;}chunks.push(chunk);});
      res.on('error',reject);res.on('end',()=>{try{resolve({status:res.statusCode??502,data:JSON.parse(Buffer.concat(chunks).toString())});}catch(e){reject(e);}});
    });req.on('error',reject);req.end(body);
  });
}
export class Sub2Api {
  private jwt='';
  private loginPromise?:Promise<string>;
  constructor(private credentials:{email:string;password:string}){}
  private async raw(path:string,method='GET',payload?:unknown,token?:string){
    const {status,data}=await httpJson(base+path,method,payload,token);
    if(status!==200&&status!==201||data.code!==0)throw new Error('sub2api_'+status);
    return data.data;
  }
  private async login(){if(!this.loginPromise){this.loginPromise=this.raw('/auth/login','POST',this.credentials).then(d=>{if(typeof d?.access_token!=='string')throw Error('sub2api_auth');return this.jwt=d.access_token;}).finally(()=>{this.loginPromise=undefined;});}return this.loginPromise;}
  async call(path:string,method='GET',payload?:unknown){
    const token=this.jwt||await this.login();
    try{return await this.raw(path,method,payload,token);}catch(e){if((e as Error).message!=='sub2api_401')throw e;this.jwt='';return this.raw(path,method,payload,await this.login());}
  }
  async group(){const groups=rows(await this.call('/admin/groups/all'));const current=groups.find(g=>g.name===GROUP&&g.platform==='deepseek');if(current)return current.id as number;
    return id((await this.call('/admin/groups','POST',{name:GROUP,platform:'deepseek',rate_multiplier:1,subscription_type:'standard',is_exclusive:false})).id);}
  async accounts(){return rows(await this.call('/admin/accounts?page=1&page_size=100')).filter(a=>a.platform==='deepseek');}
  async keys(){return rows(await this.call('/keys?page=1&page_size=100'));}
  async summary(){
    const [accounts,keys,usage,stats,profile,trend,models]=await Promise.all([this.accounts(),this.keys(),this.call('/usage?page=1&page_size=50'),this.call('/usage/dashboard/stats'),this.call('/auth/me'),this.call('/usage/dashboard/trend'),this.call('/usage/dashboard/models')]);
    const batches=keys.length?await this.call('/usage/dashboard/api-keys-usage','POST',{api_key_ids:keys.map(k=>k.id)}):{stats:{}};
    return {backend:'Sub2API',version:'0.2.32',accounts:accounts.map(accountShape),keys:keys.map(k=>({...keyShape(k),stats:batches?.stats?.[String(k.id)]??null})),
      stats,balance:profile.balance,trend:trend?.trend??trend,modelStats:models?.models??models,usage:rows(usage).map(u=>({id:u.id,keyId:u.api_key_id,model:u.model,input:u.input_tokens,output:u.output_tokens,cacheRead:u.cache_read_tokens,cost:u.actual_cost,at:u.created_at,stream:u.stream,duration:u.duration_ms})),models:MODEL_IDS};
  }
  async action(data:Json){
    switch(data.action){
      case 'upstream.save':{const name=string(data.name),key=string(data.key,300);if(!key.startsWith('sk-'))throw Error('invalid_key');const group=await this.group();const credentials={api_protocol:'chat_completions',api_key:key,base_url:'https://api.deepseek.com',model_mapping:Object.fromEntries(MODEL_IDS.map(m=>[m,m]))};
        if(data.id!==undefined){const accountId=id(data.id);if(!(await this.accounts()).some(a=>a.id===accountId))throw Error('unknown_account');return accountShape(await this.call('/admin/accounts/'+accountId,'PUT',{name,credentials,group_ids:[group],status:'active'}));}
        return accountShape(await this.call('/admin/accounts','POST',{name,platform:'deepseek',type:'apikey',credentials,group_ids:[group],concurrency:2,priority:1,rate_multiplier:1}));}
      case 'upstream.delete':{const accountId=id(data.id);if(!(await this.accounts()).some(a=>a.id===accountId))throw Error('unknown_account');await this.call('/admin/accounts/'+accountId,'DELETE');return {ok:true};}
      case 'budget.set':{const profile=await this.call('/auth/me');const balance=limit(data.balance);if(balance<=0)throw Error('positive_budget_required');await this.call('/admin/users/'+id(profile.id)+'/balance','POST',{balance,operation:'set',notes:'AstraRouter TokenHub internal usage budget'});return {ok:true};}
      case 'key.create':{const group=await this.group();const quota=limit(data.quota??5);const daily=limit(data.daily??1);if(quota<=0||daily<=0)throw Error('positive_budget_required');const key=await this.call('/keys','POST',{name:string(data.name),group_id:group,custom_key:'sk-astra-'+randomBytes(24).toString('hex'),quota,rate_limit_1d:daily});return {...keyShape(key),key:key.key};}
      case 'key.update':{const keyId=id(data.id);const body:Json={};if(data.name!==undefined)body.name=string(data.name);if(data.status!==undefined){if(!['active','inactive'].includes(data.status))throw Error('invalid_status');body.status=data.status;}if(data.quota!==undefined)body.quota=limit(data.quota);if(data.daily!==undefined)body.rate_limit_1d=limit(data.daily);return keyShape(await this.call('/keys/'+keyId,'PUT',body));}
      case 'key.delete':await this.call('/keys/'+id(data.id),'DELETE');return {ok:true};
      default:throw Error('unknown_action');
    }
  }
}
