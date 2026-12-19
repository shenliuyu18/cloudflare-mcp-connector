'use strict';
const {str,obj}=require('../util');
const {schema}=require('./helpers');
const {saveAuth,clearAuth,loadAuth}=require('../auth');
const oauth=require('../oauth');
const {saveConfig,loadConfig}=require('../config');
const {safeApiPath,redact,isLockdown,isReadOnly}=require('../security');
const {UserError}=require('../util');
module.exports=[
  {name:'cf_status',description:'查看登录状态：是否已配置 API Token、默认账号、可见账号列表、只读/Lockdown 模式。不回显 token。',
   inputSchema:schema({verify:{type:'boolean',description:'true 时实际调用 /user/tokens/verify 验证 token 有效性'}}),
   async handler(args,ctx){
     const auth=ctx.auth;
     const out={logged_in:Boolean(auth&&auth.token),auth_method:auth?auth.authMethod:null,
       default_account_id:(auth&&auth.accountId)||loadConfig().default_account_id||null,
       accounts:(auth&&auth.accounts)||loadConfig().accounts||null,
       read_only:isReadOnly(),lockdown:isLockdown(),tools:ctx.toolCount};
     if(auth&&auth.authMethod==='oauth'){
       out.token_expires_at=auth.expiresAt?new Date(auth.expiresAt).toISOString():null;
       out.token_expired=auth.expiresAt?Date.now()>=auth.expiresAt:null;
       out.has_refresh_token=Boolean(auth.refreshToken);
     }
     if(args.verify){
       if(!auth||!auth.token) out.token_valid=false;
       else if(auth.authMethod==='oauth'){ try{ await ctx.api({path:'/accounts',query:{per_page:1}}); out.token_valid=true; out.token_status='oauth-active'; }
              catch(e){ out.token_valid=false; out.verify_error=e.message; } }
       else { try{ const {data}=await ctx.api({path:'/user/tokens/verify'}); out.token_valid=data&&data.status==='active'; out.token_status=data&&data.status; }
              catch(e){ out.token_valid=false; out.verify_error=e.message; } }
     }
     return out;
   }},
  {name:'cf_login_oauth',description:'OAuth 授权登录（推荐，免配置）：打开浏览器到 Cloudflare 授权页，用户同意后自动拿 token 并加密存本地，过期自动续期。public client + PKCE，无需 API Token。',
   inputSchema:schema({account_id:{type:'string',description:'默认账号 ID（省略取第一个可见账号）'}}),
   async handler(args,ctx){
     const tokens=await oauth.startOAuthFlow();
     let accounts=[];
     try{ const r=await ctx.rawApi({token:tokens.access_token,path:'/accounts',query:{per_page:50}});
       accounts=(r.data||[]).map(a=>({id:a.id,name:a.name})); }catch{}
     const accountId=str(args,'account_id')||(accounts[0]&&accounts[0].id)||null;
     const record=oauth.recordFromTokens(tokens,{accountId,accounts});
     saveAuth(record);
     saveConfig({default_account_id:accountId,accounts});
     return {status:'success',auth_method:'oauth',default_account_id:accountId,accounts,
       token_expires_at:record.expiresAt?new Date(record.expiresAt).toISOString():null,
       has_refresh_token:Boolean(record.refreshToken)};
   }},
  {name:'cf_login_token',description:'用 Cloudflare API Token 登录：验证 token、记录可见账号，token AES-256-GCM 加密存本地（不落明文）。Token 在 dash.cloudflare.com → My Profile → API Tokens 创建。',
   inputSchema:schema({token:{type:'string',description:'Cloudflare API Token'},account_id:{type:'string',description:'默认账号 ID（省略取第一个可见账号）'}},['token']),
   async handler(args,ctx){
     const token=str(args,'token',{required:true}).trim();
     const verify=await ctx.rawApi({token,path:'/user/tokens/verify'});
     if(!verify.data||verify.data.status!=='active') throw new UserError(`Token 状态不是 active（${verify.data&&verify.data.status}），未保存`);
     let accounts=[];
     try{ const r=await ctx.rawApi({token,path:'/accounts',query:{per_page:50}}); accounts=(r.data||[]).map(a=>({id:a.id,name:a.name})); }catch{}
     const accountId=str(args,'account_id')||(accounts[0]&&accounts[0].id)||null;
     saveAuth({token,authMethod:'api-token',accountId,accounts,createdAt:new Date().toISOString()});
     saveConfig({default_account_id:accountId,accounts});
     return {status:'success',token_status:'active',default_account_id:accountId,accounts};
   }},
  {name:'cf_logout',description:'删除本地保存的凭证；OAuth 登录会先调 revoke 端点撤销 token（环境变量 CLOUDFLARE_API_TOKEN 不受影响）。',
   inputSchema:schema({}),
   async handler(){
     const auth=loadAuth(); let revoked=false,revokeError=null;
     if(auth&&auth.authMethod==='oauth'){
       try{ revoked=await oauth.revokeAuth(auth); }catch(e){ revokeError=e.message; }
     }
     clearAuth();
     return {status:'logged_out',revoked,...(revokeError?{revoke_error:revokeError}:{})};
   }},
  {name:'cf_api',description:'通用逃生口：调用任意 Cloudflare API v4 路径（host 锁定 api.cloudflare.com）。path 如 /zones、/accounts/{id}/workers/scripts；body 为 JSON 对象。Lockdown/只读模式下仅允许 GET。',
   inputSchema:schema({method:{type:'string',description:'HTTP 方法，默认 GET',enum:['GET','POST','PUT','PATCH','DELETE']},
     path:{type:'string',description:'相对路径，如 /zones?name=example.com'},body:{type:'object',description:'JSON 请求体'}},['path']),
   async handler(args,ctx){
     const method=(str(args,'method',{def:'GET'})||'GET').toUpperCase();
     if(!['GET','POST','PUT','PATCH','DELETE'].includes(method)) throw new UserError(`不支持的方法 ${method}`);
     if(isReadOnly()&&method!=='GET') throw new UserError('只读/Lockdown 模式下 cf_api 仅允许 GET');
     const path=safeApiPath(str(args,'path',{required:true}));
     const body=obj(args,'body');
     const res=await ctx.api({method,path,body});
     // tokens 路径创建 API token 时 result.value 是新 token 明文，必须脱敏；
     // 其他路径的 value 多为普通数据（KV/DNS/设置值），不抹以免误伤。
     const redactValue=path.split('?')[0].split('/').includes('tokens');
     return redact(res.resultInfo?{result:res.data,result_info:res.resultInfo}:res.data,{redactValue});
   }},
  {name:'cf_graphql',description:'Cloudflare GraphQL Analytics：POST /graphql，body 为 {query, variables}，用于 ZONES/HTTP 请求等时序分析。',
   inputSchema:schema({query:{type:'string'},variables:{type:'object'}},['query']),
   async handler(args,ctx){ const q=str(args,'query',{required:true}); const variables=obj(args,'variables');
     const res=await ctx.api({method:'POST',path:'/graphql',body:variables?{query:q,variables}:{query:q}});
     return redact(res.data!==undefined?res.data:res); }},
];
