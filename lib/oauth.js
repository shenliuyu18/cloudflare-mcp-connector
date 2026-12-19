'use strict';
/**
 * Cloudflare OAuth 登录（Authorization Code + PKCE，public client，无 secret）
 * 端点：dash.cloudflare.com/oauth2/{auth,token,revoke}（官方 OIDC discovery 核实）
 * Scope id 为点分 kebab 格式（如 zone.read、dns.write、workers-kv-storage.write，
 * 官方文档与实测文章核实）；offline_access 用于拿 refresh_token。
 * 默认 53 个 required scope + offline_access（共 54 个）：原 31 个经真实授权
 * 端点逐个探测放行（2026-12-19），新增 22 个（D1/Queues/Tunnels 等新工具域）
 * 已在后台 OAuth client 注册。Cache Rules / Billing / API Tokens 后台无对应
 * OAuth scope，未注册，不要加进默认列表（会 invalid_scope）。
 * 如与官方不一致，可用环境变量 CLOUDFLARE_OAUTH_SCOPES（空格分隔）整体覆盖。
 */
const http=require('node:http');
const crypto=require('node:crypto');
const {execFile}=require('node:child_process');
const {UserError}=require('./util');
const {saveAuth,loadAuth}=require('./auth');
const {saveConfig,USER_AGENT}=require('./config');

const DEFAULT_CLIENT_ID='1e67609da7dc60b5390d4d07c1229b4f';
const REDIRECT_URI='http://127.0.0.1:8787/callback';
const CALLBACK_PORT=8787;
const DEFAULT_SCOPES=[
  'offline_access',
  'account-dns-settings.read','account-dns-settings.write',
  'dns.read','dns.write',
  'dns-firewall.read','dns-firewall.write',
  'dns-view.read','dns-view.write',
  'zone.read','zone.write',
  'zone-settings.read','zone-settings.write',
  'zone-dns-settings.read','zone-dns-settings.write',
  'page.read','page.write',
  'workers-scripts.admin','workers-scripts.edit',
  'workers-scripts.content_read','workers-scripts.metadata_read',
  'workers-kv-storage.read','workers-kv-storage.write',
  'workers-r2.read','workers-r2.write',
  'workers-r2-bucket-item.read','workers-r2-bucket-item.write',
  'r2-catalog.read','r2-catalog.write',
  'r2-catalog-sql.read',
  'workers-routes.read','workers-routes.write',
  'cache.purge',
  'd1.read','d1.write',
  'page-rules.read','page-rules.write',
  'zone-waf.read','zone-waf.write',
  'queues.read','queues.write',
  'argotunnel.read','argotunnel.write',
  'load-balancers.read','load-balancers.write',
  'load-balancing-monitors-and-pools.read',
  'ssl-and-certificates.read',
  'email-routing-rule.read','email-routing-rule.write',
  'challenge-widgets.read','challenge-widgets.write',
  'analytics.read','account-analytics.read',
  'account-settings.read',
];
function clientId(){ return process.env.CLOUDFLARE_OAUTH_CLIENT_ID||DEFAULT_CLIENT_ID; }
function scopes(){
  const raw=process.env.CLOUDFLARE_OAUTH_SCOPES;
  return raw?raw.split(/\s+/).filter(Boolean):DEFAULT_SCOPES;
}
function endpoint(envName,fallback){
  const raw=process.env[envName]||fallback;
  const u=new URL(raw);
  const local=['localhost','127.0.0.1','::1'].includes(u.hostname.toLowerCase());
  if(u.hostname.toLowerCase()!=='dash.cloudflare.com'&&!local)
    throw new UserError(`${envName} 只允许 dash.cloudflare.com（localhost 仅供测试 mock）`);
  if(u.protocol!=='https:'&&!local) throw new UserError(`${envName} 必须使用 https`);
  return raw;
}
const authUrl=()=>endpoint('CLOUDFLARE_OAUTH_AUTH_URL','https://dash.cloudflare.com/oauth2/auth');
const tokenUrl=()=>endpoint('CLOUDFLARE_OAUTH_TOKEN_URL','https://dash.cloudflare.com/oauth2/token');
const revokeUrl=()=>endpoint('CLOUDFLARE_OAUTH_REVOKE_URL','https://dash.cloudflare.com/oauth2/revoke');

const b64url=b=>b.toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function createPkce(){
  const verifier=b64url(crypto.randomBytes(48));
  const challenge=b64url(crypto.createHash('sha256').update(verifier).digest());
  return {verifier,challenge};
}
function buildAuthUrl({state,challenge}){
  const p=new URLSearchParams({response_type:'code',client_id:clientId(),redirect_uri:REDIRECT_URI,
    scope:scopes().join(' '),state,code_challenge:challenge,code_challenge_method:'S256'});
  return `${authUrl()}?${p}`;
}
function timingSafeEq(a,b){
  const ba=Buffer.from(String(a||'')),bb=Buffer.from(String(b||''));
  return ba.length===bb.length&&crypto.timingSafeEqual(ba,bb);
}
async function postForm(url,params){
  let res;
  try{
    res=await fetch(url,{method:'POST',redirect:'manual',
      headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json','User-Agent':USER_AGENT},
      body:new URLSearchParams(params).toString(),signal:AbortSignal.timeout(30000)});
  }catch(e){ throw new UserError(`请求 Cloudflare OAuth 端点失败：${e.message}`); }
  const text=await res.text();
  let json=null; try{ json=text?JSON.parse(text):null; }catch{}
  if(!res.ok) throw new UserError(`Cloudflare OAuth 错误 ${res.status}：${(json&&(json.error_description||json.error))||text.slice(0,300)}`);
  return json||{};
}
function openBrowser(url){
  const cmd=process.platform==='win32'?'rundll32':process.platform==='darwin'?'open':'xdg-open';
  const args=process.platform==='win32'?['url.dll,FileProtocolHandler',url]:[url];
  try{ execFile(cmd,args,()=>{}); }catch{}
}
/**
 * 完整授权流程。opts 可注入（测试用）：{openBrowser,timeoutMs,port}
 * 返回 token 响应 {access_token,refresh_token,expires_in,scope}
 */
function startOAuthFlow(opts={}){
  const {verifier,challenge}=createPkce();
  const state=b64url(crypto.randomBytes(24));
  const url=buildAuthUrl({state,challenge});
  const timeoutMs=opts.timeoutMs||300000;
  const port=opts.port||CALLBACK_PORT;
  return new Promise((resolve,reject)=>{
    let settled=false;
    const server=http.createServer(async(req,res)=>{
      const reply=(status,msg)=>{ res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
        res.end(`<!doctype html><meta charset="utf-8"><title>Cloudflare 登录</title><p>${msg}</p>`); };
      let u; try{ u=new URL(req.url,'http://127.0.0.1'); }catch{ reply(400,'请求无效'); return; }
      if(u.pathname!=='/callback'){ reply(404,'Not Found'); return; }
      const finish=(err,val)=>{ if(settled) return; settled=true; clearTimeout(timer);
        try{server.close();}catch{} err?reject(err):resolve(val); };
      if(!timingSafeEq(u.searchParams.get('state'),state)){
        reply(400,'state 校验失败，已拒绝。请回到 agent 重新调用 cf_login_oauth。');
        finish(new UserError('OAuth state 不匹配，已拒绝（可能的 CSRF 或过期回调）')); return;
      }
      const err=u.searchParams.get('error');
      if(err){ reply(400,'授权被拒绝或出错，可关闭此页。');
        finish(new UserError(`Cloudflare 授权失败：${err} ${u.searchParams.get('error_description')||''}`.trim())); return; }
      const code=u.searchParams.get('code');
      if(!code){ reply(400,'缺少 code。'); finish(new UserError('OAuth 回调缺少 code')); return; }
      try{
        const tokens=await postForm(tokenUrl(),{grant_type:'authorization_code',code,
          redirect_uri:REDIRECT_URI,client_id:clientId(),code_verifier:verifier});
        if(!tokens.access_token) throw new UserError('Token 端点未返回 access_token');
        reply(200,'登录成功，可以关闭此页回到 agent。');
        finish(null,tokens);
      }catch(e){ reply(502,'换取 token 失败，可关闭此页。'); finish(e); }
    });
    const timer=setTimeout(()=>{ if(settled) return; settled=true; try{server.close();}catch{}
      reject(new UserError(`OAuth 授权超时（${Math.round(timeoutMs/1000)} 秒未完成），请重新调用 cf_login_oauth`)); },timeoutMs);
    server.on('error',e=>{ if(settled) return; settled=true; clearTimeout(timer);
      reject(new UserError(e.code==='EADDRINUSE'
        ?`本地端口 ${port} 被占用，无法接收 OAuth 回调；关掉占用程序后重试`:`回调服务器启动失败：${e.message}`)); });
    server.listen(port,'127.0.0.1',()=>{ (opts.openBrowser||openBrowser)(url); });
  });
}
function recordFromTokens(tokens,prev={}){
  return {...prev,token:tokens.access_token,
    refreshToken:tokens.refresh_token||prev.refreshToken||null,
    expiresAt:tokens.expires_in?Date.now()+Number(tokens.expires_in)*1000:null,
    scope:tokens.scope||prev.scope||null,authMethod:'oauth',
    createdAt:prev.createdAt||new Date().toISOString()};
}
/** access_token 过期（提前 60 秒）则用 refresh_token 刷新并回写；返回最新 auth */
async function ensureFreshAuth(){
  const auth=loadAuth();
  if(!auth||auth.authMethod!=='oauth'||!auth.expiresAt) return auth;
  if(Date.now()<auth.expiresAt-60000) return auth;
  if(!auth.refreshToken) throw new UserError('OAuth access_token 已过期且无 refresh_token，请重新调用 cf_login_oauth 登录');
  const tokens=await postForm(tokenUrl(),{grant_type:'refresh_token',
    refresh_token:auth.refreshToken,client_id:clientId()});
  if(!tokens.access_token) throw new UserError('刷新 OAuth token 失败：未返回 access_token，请重新 cf_login_oauth');
  const next=recordFromTokens(tokens,auth);
  saveAuth(next);
  return next;
}
async function revokeAuth(auth){
  if(!auth||auth.authMethod!=='oauth') return false;
  const token=auth.refreshToken||auth.token;
  if(!token) return false;
  await postForm(revokeUrl(),{token,client_id:clientId(),
    token_type_hint:auth.refreshToken?'refresh_token':'access_token'});
  return true;
}
module.exports={DEFAULT_CLIENT_ID,REDIRECT_URI,DEFAULT_SCOPES,clientId,scopes,
  createPkce,buildAuthUrl,startOAuthFlow,recordFromTokens,ensureFreshAuth,revokeAuth,timingSafeEq};
