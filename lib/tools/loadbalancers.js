'use strict';
const {str,pick}=require('../util');
const {schema,zoneIdProp,accountIdProp,acctPath}=require('./helpers');
const {enc,safeId,safeName}=require('../security');
function lbPath(args,ctx,suffix=''){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id')); return `/zones/${zid}/load_balancers${suffix}`; }
module.exports=[
  {name:'cf_pools_list',description:'列出账号下的 Load Balancer 池（pools）。',
   inputSchema:schema({account_id:accountIdProp}),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/load_balancers/pools'); const {data}=await ctx.api({path:p});
     return (data||[]).map(x=>pick(x,['id','name','enabled','healthy','monitor','origin_steering'])); }},
  {name:'cf_load_balancers_list',description:'列出 Zone 的 Load Balancer。',
   inputSchema:schema({zone_id:zoneIdProp},['zone_id']),
   async handler(args,ctx){ const {data}=await ctx.api({path:lbPath(args,ctx)});
     return (data||[]).map(x=>pick(x,['id','name','enabled','proxied','description','pools','default_pools','fallback_pool'])); }},
  {name:'cf_load_balancer_get',description:'查看单个 Load Balancer。',
   inputSchema:schema({zone_id:zoneIdProp,load_balancer_id:{type:'string'}},['zone_id','load_balancer_id']),
   async handler(args,ctx){ const id=enc(safeId(str(args,'load_balancer_id',{required:true}),'load_balancer_id'));
     const {data}=await ctx.api({path:lbPath(args,ctx,`/${id}`)}); return data; }},
  {name:'cf_load_balancer_create',description:'创建 Load Balancer。name 为对外域名，fallback_pool 备用池 ID，default_pools 为池 ID 数组。',
   inputSchema:schema({zone_id:zoneIdProp,name:{type:'string'},fallback_pool:{type:'string'},default_pools:{type:'array'},pools:{type:'array'},proxied:{type:'boolean'}},['zone_id','name','fallback_pool','default_pools']),
   async handler(args,ctx){ const body={name:safeName(str(args,'name',{required:true}),'name'),fallback_pool:str(args,'fallback_pool',{required:true}),default_pools:args.default_pools};
     if(Array.isArray(args.pools)) body.pools=args.pools;
     if(args.proxied!==undefined) body.proxied=args.proxied;
     const {data}=await ctx.api({method:'POST',path:lbPath(args,ctx),body}); return data; }},
  {name:'cf_load_balancer_delete',description:'删除 Load Balancer。',
   inputSchema:schema({zone_id:zoneIdProp,load_balancer_id:{type:'string'}},['zone_id','load_balancer_id']),
   async handler(args,ctx){ const id=enc(safeId(str(args,'load_balancer_id',{required:true}),'load_balancer_id'));
     await ctx.api({method:'DELETE',path:lbPath(args,ctx,`/${id}`)});
     return {deleted:true,load_balancer_id:args.load_balancer_id}; }},
];
