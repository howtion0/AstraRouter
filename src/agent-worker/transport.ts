import nodeFetch from 'node-fetch';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { Readable } from 'node:stream';
import { Agent as HttpsAgent } from 'node:https';
import { connect, checkServerIdentity } from 'node:tls';

/** An explicit private SSH forward only; never inherit global proxy configuration. */
export function validateProxy(value: string): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('Invalid private DeepSeek proxy'); }
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || Number(url.port)<1024 || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('DeepSeek proxy must be an uncredentialed loopback HTTP port');
  return url;
}

export function validateForwardPort(value: string): number {
  if (!/^[0-9]{4,5}$/.test(value) || Number(value)<1024 || Number(value)>65535) throw new Error('DeepSeek TLS forward requires a loopback high port');
  return Number(value);
}

class LocalTlsAgent extends HttpsAgent {
  constructor(private readonly forwardPort: number, private readonly forwardHost: string) { super({keepAlive:false}); }
  override createConnection() {
    return connect({host:this.forwardHost,port:this.forwardPort,servername:'api.deepseek.com',rejectUnauthorized:true,checkServerIdentity:(_hostname,cert)=>checkServerIdentity('api.deepseek.com',cert),ALPNProtocols:['http/1.1']});
  }
}

export function createTransport(proxy = process.env.ASTRA_DEEPSEEK_PROXY_URL, tlsPort = process.env.ASTRA_DEEPSEEK_TLS_FORWARD_PORT, tlsHost = process.env.ASTRA_DEEPSEEK_TLS_FORWARD_HOST ?? "127.0.0.1"): { fetch: typeof fetch; close: () => void } {
  if (proxy && tlsPort) throw new Error('Choose either CONNECT proxy or TLS forward, not both');
  if (!proxy && !tlsPort) return {fetch:globalThis.fetch,close:()=>{}};
  if(tlsPort&&!["127.0.0.1","10.88.0.1"].includes(tlsHost))throw new Error("DeepSeek TLS forward host must be loopback or the enrolled WireGuard hub");
  const agent = tlsPort ? new LocalTlsAgent(validateForwardPort(tlsPort),tlsHost) : new HttpsProxyAgent(validateProxy(proxy!), {keepAlive:false});
  const scopedFetch: typeof fetch = async (input, init) => {
    const request = new Request(input,init), target = new URL(request.url);
    if (target.origin !== 'https://api.deepseek.com' || target.username || target.password) throw new Error('Transport only permits the DeepSeek API origin');
    const data = ['GET','HEAD'].includes(request.method) ? undefined : Buffer.from(await request.arrayBuffer());
    if (data && data.length > 131072) throw new Error('Provider request too large');
    const headers = Object.fromEntries(request.headers);
    headers['accept-encoding']='identity';
    headers.host='api.deepseek.com';
    const response = await nodeFetch(request.url,{method:request.method,headers,body:data,signal:request.signal,agent,redirect:'error',compress:false,size:2*1024*1024});
    // Pi/OpenAI consume a WHATWG stream; node-fetch's Node stream is adapted here.
    const body = request.method === 'HEAD' || [204,205,304].includes(response.status) ? null : Readable.toWeb(response.body as Readable) as ReadableStream<Uint8Array>;
    return new Response(body,{status:response.status,statusText:response.statusText,headers:Object.fromEntries(response.headers)});
  };
  return {fetch:scopedFetch,close:()=>agent.destroy()};
}
