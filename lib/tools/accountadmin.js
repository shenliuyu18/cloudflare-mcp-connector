'use strict';
const {pick}=require('../util');
const {schema,accountIdProp,acctPath,pageQuery,pageProps,withInfo}=require('./helpers');
module.exports=[
  {name:'cf_account_members_list',description:'列出账号成员。',
   inputSchema:schema({account_id:accountIdProp,...pageProps}),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/members'); const r=await ctx.api({path:p,query:pageQuery(args)});
     return withInfo({...r,data:(r.data||[]).map(m=>pick(m,['id','user','roles','status']))}); }},
  {name:'cf_account_roles_list',description:'列出账号可分配的角色。',
   inputSchema:schema({account_id:accountIdProp,...pageProps}),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/roles'); const r=await ctx.api({path:p,query:pageQuery(args)});
     return withInfo({...r,data:(r.data||[]).map(x=>pick(x,['id','name','description']))}); }},
  {name:'cf_account_subscription_get',description:'查看账号订阅信息。',
   inputSchema:schema({account_id:accountIdProp}),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/subscriptions'); const {data}=await ctx.api({path:p}); return data; }},
  {name:'cf_account_audit_logs_list',description:'列出账号审计日志（Enterprise 可用）。',
   inputSchema:schema({account_id:accountIdProp,...pageProps}),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/audit_logs'); const r=await ctx.api({path:p,query:pageQuery(args)}); return withInfo(r); }},
  {name:'cf_user_tokens_list',description:'列出当前用户 API Token（只返回元信息，不含 secret）。',
   inputSchema:schema({...pageProps}),
   async handler(args,ctx){ const r=await ctx.api({path:'/user/tokens',query:pageQuery(args)});
     return withInfo({...r,data:(r.data||[]).map(t=>pick(t,['id','name','status','issued_on','modified_on','expires_on']))}); }},
  {name:'cf_user_token_verify',description:'验证当前 API Token 有效性（仅 API Token 登录适用；OAuth 登录请用 cf_status verify）。',
   inputSchema:schema({}),
   async handler(args,ctx){ const {data}=await ctx.api({path:'/user/tokens/verify'}); return data; }},
];
