'use strict';
const {str,pick}=require('../util');
const {schema,accountIdProp,acctPath}=require('./helpers');
const {enc,safeId,safeName}=require('../security');
module.exports=[
  {name:'cf_tunnels_list',description:'列出账号下 Cloudflare Tunnel (cloudflared)。',
   inputSchema:schema({account_id:accountIdProp}),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/cfd_tunnel');
     const {data}=await ctx.api({path:p,query:{is_deleted:'false'}});
     return (data||[]).map(t=>pick(t,['id','name','status','created_at','connections'])); }},
  {name:'cf_tunnel_create',description:'创建 Cloudflare Tunnel（返回含 token）。',
   inputSchema:schema({account_id:accountIdProp,name:{type:'string'}},['name']),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/cfd_tunnel');
     const {data}=await ctx.api({method:'POST',path:p,body:{name:safeName(str(args,'name',{required:true}),'name')}});
     return pick(data,['id','name','token','created_at']); }},
  {name:'cf_tunnel_delete',description:'删除 Cloudflare Tunnel。',
   inputSchema:schema({account_id:accountIdProp,tunnel_id:{type:'string'}},['tunnel_id']),
   async handler(args,ctx){ const id=enc(safeId(str(args,'tunnel_id',{required:true}),'tunnel_id'));
     const p=await acctPath(args,ctx,`/cfd_tunnel/${id}`);
     await ctx.api({method:'DELETE',path:p,query:{cascade:'true'}});
     return {deleted:true,tunnel_id:args.tunnel_id}; }},
];
