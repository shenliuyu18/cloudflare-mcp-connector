'use strict';
const {str,num,bool,obj,pick}=require('../util');
const {schema,zoneIdProp,pageQuery,pageProps,withInfo}=require('./helpers');
const {enc,safeId}=require('../security');
const slimZone=z=>pick(z,['id','name','status','paused','type','name_servers','original_name_servers','account','plan','created_on','modified_on']);
module.exports=[
  {name:'cf_list_accounts',description:'列出当前 token 可见的 Cloudflare 账号。',
   inputSchema:schema({...pageProps,name:{type:'string',description:'按名称过滤'}}),
   async handler(args,ctx){ const r=await ctx.api({path:'/accounts',query:{...pageQuery(args),name:str(args,'name')}});
     return withInfo({...r,data:(r.data||[]).map(a=>pick(a,['id','name','type','created_on']))}); }},
  {name:'cf_list_zones',description:'列出 Zone（域名），可按 name/status/account_id 过滤。',
   inputSchema:schema({...pageProps,name:{type:'string'},status:{type:'string',description:'active/pending/...'},account_id:{type:'string'}}),
   async handler(args,ctx){ const r=await ctx.api({path:'/zones',query:{...pageQuery(args),name:str(args,'name'),status:str(args,'status'),'account.id':str(args,'account_id')}});
     return withInfo({...r,data:(r.data||[]).map(slimZone)}); }},
  {name:'cf_get_zone',description:'查看单个 Zone 详情。',
   inputSchema:schema({zone_id:zoneIdProp},['zone_id']),
   async handler(args,ctx){ const {data}=await ctx.api({path:`/zones/${enc(safeId(str(args,'zone_id',{required:true}),'zone_id'))}`}); return slimZone(data); }},
  {name:'cf_zone_settings_get',description:'读取 Zone 全部设置（SSL 模式、Always Use HTTPS、HSTS、最低 TLS 等）。可传 setting 只读一项。',
   inputSchema:schema({zone_id:zoneIdProp,setting:{type:'string',description:'单项设置 ID，如 always_use_https、security_header、ssl、min_tls_version'}},['zone_id']),
   async handler(args,ctx){
     const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const setting=str(args,'setting');
     if(setting){ const {data}=await ctx.api({path:`/zones/${zid}/settings/${enc(safeId(setting,'setting'))}`}); return data; }
     const {data}=await ctx.api({path:`/zones/${zid}/settings`});
     return (data||[]).map(s=>pick(s,['id','value','editable','modified_on']));
   }},
  {name:'cf_zone_settings_update',description:'更新 Zone 设置。setting 如 always_use_https（value:"on"/"off"）、ssl（value:"full"）、security_header（value 为 HSTS 对象）。',
   inputSchema:schema({zone_id:zoneIdProp,setting:{type:'string'},value:{description:'设置值（字符串/布尔/对象，依设置而定）'}},['zone_id','setting','value']),
   async handler(args,ctx){
     const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const setting=enc(safeId(str(args,'setting',{required:true}),'setting'));
     if(args.value===undefined) throw new Error('缺少 value');
     const {data}=await ctx.api({method:'PATCH',path:`/zones/${zid}/settings/${setting}`,body:{value:args.value}});
     return data;
   }},
];
