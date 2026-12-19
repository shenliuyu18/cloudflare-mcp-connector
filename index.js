#!/usr/bin/env node
'use strict';
/**
 * Cloudflare MCP 连接器（stdio + Streamable HTTP/SSE）
 * - OAuth 授权登录（PKCE，推荐）/ API Token 登录，AES-256-GCM 加密保存；环境变量 CLOUDFLARE_API_TOKEN 优先
 * - 102 个全域语义工具（DNS/Workers/Pages/KV/R2/D1/Queues/Tunnels/LB/Email Routing/Turnstile 等）+ cf_api 万能透传
 * - 工具集过滤、只读模式、Lockdown、工具四注解、结构化输出
 * - 传输：默认 stdio；CLOUDFLARE_MCP_TRANSPORT=http|both 或 CLOUDFLARE_MCP_HTTP_PORT 启用 HTTP
 */
const http=require('node:http');
const crypto=require('node:crypto');
const {loadAuth}=require('./lib/auth');
const {ensureFreshAuth}=require('./lib/oauth');
const {cfRequest}=require('./lib/api');
const {UserError,toText}=require('./lib/util');
const {isLockdown,isReadOnly,redact}=require('./lib/security');
const tools=require('./lib/tools');

const SERVER_NAME=process.env.CLOUDFLARE_MCP_SERVER_NAME||'cloudflare-mcp-connector';
const SERVER_VERSION='1.0.0';
const SUPPORTED_PROTOCOLS=['2025-06-18','2025-03-26','2024-11-05'];
const STRUCTURED_CONTENT=!['0','false','no','off'].includes(String(process.env.CLOUDFLARE_STRUCTURED_CONTENT===undefined?'1':process.env.CLOUDFLARE_STRUCTURED_CONTENT).trim().toLowerCase());
const toolByName=new Map(tools.map(t=>[t.name,t]));
function log(...a){ process.stderr.write(`[cloudflare-connector] ${a.join(' ')}\n`); }

function createContext(){
  const auth=loadAuth();
  const ctx={
    auth,toolCount:tools.length,
    requireAuth(){ if(!ctx.auth||!ctx.auth.token) throw new UserError('尚未登录 Cloudflare。请先调用 cf_login_oauth 授权登录（推荐），或 cf_login_token 传入 API Token，或设置环境变量 CLOUDFLARE_API_TOKEN。'); },
    async api(opts){ ctx.auth=await ensureFreshAuth(); ctx.requireAuth(); return cfRequest({token:ctx.auth.token,...opts}); },
    async rawApi(opts){ return cfRequest(opts); },
  };
  return ctx;
}
function rpcOk(id,result){ return {jsonrpc:'2.0',id,result}; }
function rpcError(id,code,message){ return {jsonrpc:'2.0',id,error:{code,message}}; }

async function dispatch(msg){
  const {id,method,params}=msg||{};
  const isNotification=id===undefined||id===null;
  try{
    switch(method){
      case 'initialize':{
        const requested=params&&params.protocolVersion;
        const protocolVersion=SUPPORTED_PROTOCOLS.includes(requested)?requested:SUPPORTED_PROTOCOLS[0];
        const notes=[];
        if(isLockdown()) notes.push('Lockdown 只读');
        else if(tools.config.readOnlyMode) notes.push('只读模式');
        if(tools.config.requestedToolsets.length) notes.push(`工具集=${tools.config.requestedToolsets.join(',')}`);
        return rpcOk(id,{protocolVersion,
          capabilities:{tools:{listChanged:false},logging:{}},
          serverInfo:{name:SERVER_NAME,version:SERVER_VERSION,title:'Cloudflare'},
          instructions:`Cloudflare 已接入（已加载 ${tools.length} 个工具${notes.length?`；${notes.join('，')}`:''}）。`+
            '登录：cf_login_oauth 浏览器授权（推荐，免配置）；备选 cf_login_token 传入 API Token 或环境变量 CLOUDFLARE_API_TOKEN。凭证加密存本地。'+
            '覆盖 DNS/Workers/Pages/KV/R2/D1/Queues/Tunnels/Load Balancer/Email Routing/Turnstile 等全域；cf_api 可调用任意 API v4 路径。'+
            '删除类操作不可恢复，执行前请与用户确认目标。'});
      }
      case 'notifications/initialized': case 'initialized': return null;
      case 'ping': return rpcOk(id,{});
      case 'tools/list':
        return rpcOk(id,{tools:tools.map(t=>({name:t.name,description:t.description,inputSchema:t.inputSchema,annotations:t.annotations}))});
      case 'tools/call':{
        const name=params&&params.name;
        const args=(params&&params.arguments)||{};
        const tool=toolByName.get(name);
        if(!tool){
          const known=tools.getTool(name);
          if(known&&isLockdown()&&known.lockdownExclude)
            return rpcOk(id,{content:[{type:'text',text:`错误：Lockdown 模式下禁止调用 ${name}（返回 secret）`}],isError:true});
          if(known) return rpcError(id,-32602,`工具 ${name} 已被配置禁用（只读/Lockdown 或工具集过滤），其 toolset 为 ${known.toolset}`);
          return rpcError(id,-32602,`未知工具：${name}`);
        }
        // 调用层只读拦截（双保险：即使工具被暴露，写操作也挡下）
        if(isLockdown()&&tool.lockdownExclude)
          return rpcOk(id,{content:[{type:'text',text:`错误：Lockdown 模式下禁止调用 ${name}（返回 secret）`}],isError:true});
        if(isReadOnly()&&!tool.readOnly&&name!=='cf_api')
          return rpcOk(id,{content:[{type:'text',text:'错误：只读/Lockdown 模式下禁止写操作'}],isError:true});
        const ctx=createContext();
        try{
          const value=redact(await tool.handler(args,ctx),{revealSecret:tool.revealSecret});
          const result={content:[{type:'text',text:toText(value)}],isError:false};
          if(STRUCTURED_CONTENT&&value&&typeof value==='object'){
            const structured=Array.isArray(value)?{items:value}:value;
            let serialized=''; try{serialized=JSON.stringify(structured);}catch{}
            result.structuredContent=serialized.length>60000
              ?{truncated:true,note:`structuredContent 超过 60000 字符已截断（完整 ${serialized.length} 字符）`,preview:serialized.slice(0,60000)}
              :structured;
          }
          return rpcOk(id,result);
        }catch(error){
          if(error instanceof UserError) return rpcOk(id,{content:[{type:'text',text:`错误：${error.message}`}],isError:true});
          log('tool error:',name,(error&&error.stack)||error);
          return rpcOk(id,{content:[{type:'text',text:`工具执行异常：${(error&&error.message)||error}`}],isError:true});
        }
      }
      case 'logging/setLevel': return isNotification?null:rpcOk(id,{});
      default:
        if(isNotification) return null;
        return rpcError(id,-32601,`未实现的方法：${method}`);
    }
  }catch(error){
    log('request error:',method,(error&&error.stack)||error);
    return isNotification?null:rpcError(id,-32603,(error&&error.message)||'内部错误');
  }
}
async function dispatchMessage(msg){
  if(Array.isArray(msg)){
    if(msg.length>50) return [rpcError(null,-32600,'批量请求超过上限 50')];
    const responses=[]; let index=0;
    const workers=Array.from({length:Math.min(8,msg.length)},async()=>{
      while(index<msg.length){ const cur=index; index+=1; responses[cur]=await dispatch(msg[cur]); }
    });
    await Promise.all(workers);
    return responses.filter(Boolean);
  }
  const r=await dispatch(msg);
  return r?[r]:[];
}
// ---------- stdio ----------
function send(m){ process.stdout.write(`${JSON.stringify(m)}\n`); }
async function handleStdioLine(line){
  const text=line.trim(); if(!text) return;
  let msg;
  try{ msg=JSON.parse(text); }catch{ send(rpcError(null,-32700,'Parse error')); return; }
  for(const r of await dispatchMessage(msg)) send(r);
}
let buffer=Buffer.alloc(0);
const MAX_STDIO_BUFFER=16*1024*1024;
function processBuffer(){
  if(buffer.length>MAX_STDIO_BUFFER){ buffer=Buffer.alloc(0); send(rpcError(null,-32700,'消息过大')); return; }
  for(;;){
    if(buffer.length===0) return;
    const head=buffer.slice(0,Math.min(buffer.length,20)).toString('ascii');
    if(head.startsWith('Content-Length')){
      const headerEnd=buffer.indexOf('\r\n\r\n'); if(headerEnd===-1) return;
      const match=/Content-Length:\s*(\d+)/i.exec(buffer.slice(0,headerEnd).toString('ascii'));
      if(!match){ buffer=buffer.slice(headerEnd+4); continue; }
      const length=Number(match[1]);
      if(!Number.isFinite(length)||length>MAX_STDIO_BUFFER){ buffer=Buffer.alloc(0); send(rpcError(null,-32700,'消息过大')); return; }
      const bodyStart=headerEnd+4;
      if(buffer.length<bodyStart+length) return;
      const body=buffer.slice(bodyStart,bodyStart+length).toString('utf8');
      buffer=buffer.slice(bodyStart+length);
      handleStdioLine(body); continue;
    }
    const nl=buffer.indexOf('\n'); if(nl===-1) return;
    const line=buffer.slice(0,nl).toString('utf8');
    buffer=buffer.slice(nl+1);
    handleStdioLine(line);
  }
}
function startStdio(){
  process.stdin.on('data',chunk=>{ buffer=Buffer.concat([buffer,chunk]); processBuffer(); });
  process.stdin.on('end',()=>process.exit(0));
  log(`${SERVER_NAME} v${SERVER_VERSION} 已启动（stdio），工具数：${tools.length}${isReadOnly()?'（只读）':''}`);
}
// ---------- HTTP ----------
function jsonResponse(res,status,body,extra={}){
  const text=JSON.stringify(body);
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(text),...extra});
  res.end(text);
}
function readBody(req,limit=16*1024*1024){
  return new Promise((resolve,reject)=>{
    let raw='',size=0;
    req.on('data',c=>{ size+=c.length; if(size>limit){ reject(new Error('请求体过大')); req.destroy(); return; } raw+=c.toString(); });
    req.on('end',()=>resolve(raw)); req.on('error',reject);
  });
}
function isLoopbackName(name){
  const h=String(name||'').toLowerCase().replace(/^\[|\]$/g,'');
  return h==='localhost'||h==='127.0.0.1'||h==='::1';
}
function startHttp(){
  const host=process.env.CLOUDFLARE_MCP_HTTP_HOST||'127.0.0.1';
  const rawPort=process.env.CLOUDFLARE_MCP_HTTP_PORT;
  const port=rawPort!==undefined&&rawPort!==''?Number(rawPort):8789;
  let token=process.env.CLOUDFLARE_MCP_HTTP_TOKEN||'';
  if(!token){
    token=crypto.randomBytes(24).toString('base64url');
    log(`未设置 CLOUDFLARE_MCP_HTTP_TOKEN，已自动生成本次 HTTP 访问令牌：${token}`);
  }
  const sessions=new Map();
  const SESSION_TTL_MS=30*60*1000;
  const purge=()=>{ const now=Date.now();
    for(const [id,s] of sessions) if(s.created&&now-s.created>SESSION_TTL_MS) sessions.delete(id);
    while(sessions.size>100) sessions.delete(sessions.keys().next().value); };
  const bindLoopback=isLoopbackName(host);
  const server=http.createServer(async(req,res)=>{
    const hostName=String(req.headers.host||'').replace(/:\d+$/,'');
    const origin=req.headers.origin;
    let originOk=true;
    if(origin){ try{ originOk=isLoopbackName(new URL(origin).hostname); }catch{ originOk=false; } }
    if(bindLoopback&&!isLoopbackName(hostName)){ res.writeHead(403); res.end('Forbidden Host'); return; }
    if(origin&&!originOk){ res.writeHead(403); res.end('Forbidden Origin'); return; }
    if(origin&&originOk){
      res.setHeader('Access-Control-Allow-Origin',origin);
      res.setHeader('Vary','Origin');
      res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization, Mcp-Session-Id, Accept, Last-Event-ID');
      res.setHeader('Access-Control-Expose-Headers','Mcp-Session-Id');
      res.setHeader('Access-Control-Allow-Methods','GET, POST, DELETE, OPTIONS');
    }
    if(req.method==='OPTIONS'){ res.writeHead(204); res.end(); return; }
    const authz=Buffer.from(String(req.headers.authorization||''));
    const expected=Buffer.from(`Bearer ${token}`);
    if(!(authz.length===expected.length&&crypto.timingSafeEqual(authz,expected))){
      res.writeHead(401,{'WWW-Authenticate':'Bearer'}); res.end('Unauthorized'); return;
    }
    let url;
    try{ url=new URL(req.url,`http://${req.headers.host||'localhost'}`); }
    catch{ res.writeHead(400); res.end('Bad Request'); return; }
    if(url.pathname==='/health'){ jsonResponse(res,200,{ok:true,name:SERVER_NAME,version:SERVER_VERSION,tools:tools.length}); return; }
    if(url.pathname==='/sse'&&req.method==='GET'){
      const sessionId=crypto.randomUUID();
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform',Connection:'keep-alive'});
      res.write(`event: endpoint\ndata: /messages?sessionId=${sessionId}\n\n`);
      const timer=setInterval(()=>{ try{res.write(': ping\n\n');}catch{} },25000);
      purge(); sessions.set(sessionId,{res,timer,created:Date.now()});
      req.on('close',()=>{ clearInterval(timer); sessions.delete(sessionId); });
      return;
    }
    if(url.pathname==='/messages'&&req.method==='POST'){
      const session=sessions.get(url.searchParams.get('sessionId'));
      if(!session||!session.res){ res.writeHead(404); res.end('Unknown session'); return; }
      try{
        const parsed=JSON.parse(await readBody(req));
        for(const r of await dispatchMessage(parsed)) session.res.write(`event: message\ndata: ${JSON.stringify(r)}\n\n`);
        res.writeHead(202); res.end('Accepted');
      }catch(e){ jsonResponse(res,400,rpcError(null,-32700,'Parse error')); }
      return;
    }
    if(url.pathname==='/mcp'){
      if(req.method==='DELETE'){ res.writeHead(204); res.end(); return; }
      if(req.method!=='POST'){ res.writeHead(405,{Allow:'POST, DELETE'}); res.end('Method Not Allowed'); return; }
      try{
        const parsed=JSON.parse(await readBody(req));
        const isInit=parsed&&parsed.method==='initialize';
        const sessionId=req.headers['mcp-session-id']||(isInit?crypto.randomUUID():null);
        const headers=sessionId?{'Mcp-Session-Id':sessionId}:{};
        if(sessionId&&isInit){ purge(); sessions.set(sessionId,{created:Date.now()}); }
        const responses=await dispatchMessage(parsed);
        if(!responses.length){ res.writeHead(202,headers); res.end(); return; }
        const payload=Array.isArray(parsed)?responses:responses[0];
        if(String(req.headers.accept||'').includes('text/event-stream')){
          res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform',...headers});
          res.write(`event: message\ndata: ${JSON.stringify(payload)}\n\n`); res.end(); return;
        }
        jsonResponse(res,200,payload,headers);
      }catch(e){ jsonResponse(res,400,rpcError(null,-32700,'Parse error')); }
      return;
    }
    res.writeHead(404); res.end('Not Found');
  });
  server.on('error',e=>{ log('HTTP server error:',(e&&e.stack)||e); process.exit(1); });
  server.listen(port,host,()=>log(`HTTP 传输已启动：http://${host}:${server.address().port}/mcp（/health，Legacy SSE /sse）`));
  return server;
}
const TRANSPORT=String(process.env.CLOUDFLARE_MCP_TRANSPORT||'').toLowerCase();
const HTTP_ENABLED=TRANSPORT==='http'||TRANSPORT==='both'||Boolean(process.env.CLOUDFLARE_MCP_HTTP_PORT);
if(HTTP_ENABLED) startHttp();
if(TRANSPORT!=='http') startStdio();
process.on('uncaughtException',e=>log('uncaughtException:',(e&&e.stack)||e));
process.on('unhandledRejection',e=>log('unhandledRejection:',(e&&e.stack)||e));
module.exports={dispatch,dispatchMessage};
