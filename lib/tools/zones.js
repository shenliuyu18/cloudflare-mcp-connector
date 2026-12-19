'use strict';
const {str,num,bool,obj,arr,pick,UserError}=require('../util');
const {schema,zoneIdProp,pageQuery,pageProps,withInfo,resolveAccountId}=require('./helpers');
const {enc,safeId,safeName}=require('../security');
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
  {name:'cf_zone_purge_cache',description:'清除 Zone 缓存：purge_everything=true 清全部；或用 files(URL 列表)/tags/hosts/prefixes 定向清除。',
   inputSchema:schema({zone_id:zoneIdProp,purge_everything:{type:'boolean'},
     files:{type:'array',description:'要清除的完整 URL 列表（单次最多 30 个）'},
     tags:{type:'array',description:'Cache-Tag 列表'},hosts:{type:'array',description:'主机名列表'},
     prefixes:{type:'array',description:'URL 前缀列表'}},['zone_id']),
   async handler(args,ctx){
     const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const body={};
     if(bool(args,'purge_everything')===true){ body.purge_everything=true; }
     else{
       for(const k of ['files','tags','hosts','prefixes']){ const v=arr(args,k); if(v&&v.length) body[k]=v; }
       if(!Object.keys(body).length) throw new UserError('请提供 purge_everything=true，或 files/tags/hosts/prefixes 之一');
     }
     const {data}=await ctx.api({method:'POST',path:`/zones/${zid}/purge_cache`,body});
     return data;
   }},
  {name:'cf_zone_create',description:'创建 Zone（把域名添加到账号）。name 为域名；account_id 省略用默认账号。',
   inputSchema:schema({name:{type:'string'},account_id:{type:'string'},jump_start:{type:'boolean'},type:{type:'string',enum:['full','partial','secondary']}},['name']),
   async handler(args,ctx){ const accountId=await resolveAccountId(args,ctx);
     const body={name:safeName(str(args,'name',{required:true}),'name'),account:{id:accountId}};
     if(args.jump_start!==undefined) body.jump_start=args.jump_start;
     if(args.type) body.type=args.type;
     const {data}=await ctx.api({method:'POST',path:'/zones',body}); return slimZone(data); }},
  {name:'cf_zone_delete',description:'删除 Zone（不可恢复）。',
   inputSchema:schema({zone_id:zoneIdProp},['zone_id']),
   async handler(args,ctx){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const {data}=await ctx.api({method:'DELETE',path:`/zones/${zid}`});
     return {deleted:true,id:(data&&data.id)||args.zone_id}; }},
];
