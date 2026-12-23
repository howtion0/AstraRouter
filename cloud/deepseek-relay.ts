import {createServer,connect} from "node:net";
/** The enrolled board can reach only the fixed DeepSeek TLS endpoint. */
export function startDeepSeekRelay(){
  const server=createServer(socket=>{
    if(socket.remoteAddress!=="10.88.0.2"){socket.destroy();return;}
    const upstream=connect({host:"api.deepseek.com",port:443});
    socket.setTimeout(60000);upstream.setTimeout(60000);
    const close=()=>{socket.destroy();upstream.destroy();};
    socket.on("error",close);upstream.on("error",close);
    socket.on("timeout",close);upstream.on("timeout",close);
    socket.on("close",()=>upstream.destroy());upstream.on("close",()=>socket.destroy());
    socket.pipe(upstream);upstream.pipe(socket);
  });
  server.maxConnections=4;
  server.listen(18443,"10.88.0.1",()=>console.log("DeepSeek private TLS relay ready"));
  return server;
}
