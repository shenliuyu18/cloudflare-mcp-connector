'use strict';
const {str,bool,obj,arr,pick,UserError}=require('../util');
const {schema,accountIdProp,zoneIdProp,acctPath,pageQuery,pageProps,withInfo}=require('./helpers');
const {enc,safeId,safeName}=require('../security');
module.exports=[
  {name:'cf_workers_list',description:'列出账号下全部 Worker 脚本。',
   inputSchema:schema({account_id:accountIdProp}),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/workers/scripts'); const {data}=await ctx.api({path:p});
     return (data||[]).map(s=>pick(s,['id','created_on','modified_on','etag','usage_model','last_deployed_from'])); }},
  {name:'cf_worker_get_script',description:'读取 Worker 脚本源码（模块脚本返回 multipart 原文，可能较长会被截断）。',
   inputSchema:schema({account_id:accountIdProp,script_name:{type:'string'}},['script_name']),
   async handler(args,ctx){
     const name=enc(safeId(str(args,'script_name',{required:true}),'script_name'));
     const p=await acctPath(args,ctx,`/workers/scripts/${name}`);
     const {data}=await ctx.api({path:p,expect:'text'});
     return {script_name:args.script_name,content:data};
   }},
  {name:'cf_worker_deploy',description:'部署/更新 Worker 脚本。script 为 JS 源码字符串；module=true 按 ES module 上传（默认），false 按 service worker 格式。bindings 为绑定数组（如 [{type:"kv_namespace",name:"KV",namespace_id:"..."}]），compatibility_date 默认 2025-06-01。注意：部署会覆盖现有脚本，bindings 未传时按空绑定处理（可能清掉原绑定），改现有 Worker 前先 cf_worker_get_script 并确认绑定。',
   inputSchema:schema({account_id:accountIdProp,script_name:{type:'string'},script:{type:'string',description:'Worker JS 源码'},
     module:{type:'boolean'},compatibility_date:{type:'string'},bindings:{type:'array'},keep_bindings:{type:'array',description:'保留的绑定类型，如 ["kv_namespace","secret_text"]'}},['script_name','script']),
   async handler(args,ctx){
     const name=enc(safeId(str(args,'script_name',{required:true}),'script_name'));
     const script=str(args,'script',{required:true});
     const isModule=bool(args,'module',true);
     const metadata={main_module:isModule?'index.js':undefined,compatibility_date:str(args,'compatibility_date',{def:'2025-06-01'}),
       bindings:arr(args,'bindings')||[],keep_bindings:arr(args,'keep_bindings')};
     if(!isModule) delete metadata.main_module;
     const form=new FormData();
     form.append('metadata',new Blob([JSON.stringify(metadata)],{type:'application/json'}));
     form.append(isModule?'index.js':'script',new Blob([script],{type:'application/javascript+module'}),isModule?'index.js':'script.js');
     const p=await acctPath(args,ctx,`/workers/scripts/${name}`);
     const {data}=await ctx.api({method:'PUT',path:p,formData:form});
     return {deployed:true,script_name:args.script_name,id:data&&data.id,modified_on:data&&data.modified_on};
   }},
  {name:'cf_worker_delete',description:'删除 Worker 脚本（force=true 时连带删除其路由/域名绑定关系）。',
   inputSchema:schema({account_id:accountIdProp,script_name:{type:'string'},force:{type:'boolean'}},['script_name']),
   async handler(args,ctx){
     const name=enc(safeId(str(args,'script_name',{required:true}),'script_name'));
     const p=await acctPath(args,ctx,`/workers/scripts/${name}`);
     await ctx.api({method:'DELETE',path:p,query:{force:bool(args,'force')?'true':undefined}});
     return {deleted:true,script_name:args.script_name};
   }},
  {name:'cf_worker_routes_list',description:'列出 Zone 的 Workers Routes。',
   inputSchema:schema({zone_id:zoneIdProp},['zone_id']),
   async handler(args,ctx){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const {data}=await ctx.api({path:`/zones/${zid}/workers/routes`}); return data; }},
  {name:'cf_worker_route_create',description:'为 Zone 创建 Workers Route（pattern 如 example.com/api/*，script 为 Worker 名）。',
   inputSchema:schema({zone_id:zoneIdProp,pattern:{type:'string'},script:{type:'string'}},['zone_id','pattern','script']),
   async handler(args,ctx){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const {data}=await ctx.api({method:'POST',path:`/zones/${zid}/workers/routes`,
       body:{pattern:safeName(str(args,'pattern',{required:true}),'pattern'),script:safeId(str(args,'script',{required:true}),'script')}});
     return data; }},
  {name:'cf_worker_route_delete',description:'删除 Workers Route。',
   inputSchema:schema({zone_id:zoneIdProp,route_id:{type:'string'}},['zone_id','route_id']),
   async handler(args,ctx){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const rid=enc(safeId(str(args,'route_id',{required:true}),'route_id'));
     const {data}=await ctx.api({method:'DELETE',path:`/zones/${zid}/workers/routes/${rid}`});
     return {deleted:true,id:(data&&data.id)||args.route_id}; }},
  {name:'cf_worker_domains_list',description:'列出账号下 Worker 自定义域名绑定，可按 hostname/service 过滤。',
   inputSchema:schema({account_id:accountIdProp,hostname:{type:'string'},service:{type:'string'}}),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/workers/domains');
     const {data}=await ctx.api({path:p,query:{hostname:str(args,'hostname'),service:str(args,'service')}});
     return (data||[]).map(d=>pick(d,['id','hostname','service','environment','zone_id','zone_name'])); }},
  {name:'cf_worker_secrets_list',description:'列出 Worker 的 Secret 名字（只返回名字，永不返回值）。',
   inputSchema:schema({account_id:accountIdProp,script_name:{type:'string'}},['script_name']),
   async handler(args,ctx){ const name=enc(safeId(str(args,'script_name',{required:true}),'script_name'));
     const p=await acctPath(args,ctx,`/workers/scripts/${name}/secrets`);
     const {data}=await ctx.api({path:p});
     return (data||[]).map(s=>({name:s.name,type:s.type})); }},
  {name:'cf_worker_secret_put',description:'设置/更新 Worker Secret（值只发往 Cloudflare，不回显、不落本地）。',
   inputSchema:schema({account_id:accountIdProp,script_name:{type:'string'},name:{type:'string'},value:{type:'string'}},['script_name','name','value']),
   async handler(args,ctx){ const name=enc(safeId(str(args,'script_name',{required:true}),'script_name'));
     const p=await acctPath(args,ctx,`/workers/scripts/${name}/secrets`);
     await ctx.api({method:'PUT',path:p,body:{name:safeId(str(args,'name',{required:true}),'name'),text:str(args,'value',{required:true,allowEmpty:true}),type:'secret_text'}});
     return {status:'success',script_name:args.script_name,secret_name:args.name}; }},
  {name:'cf_worker_secret_delete',description:'删除 Worker Secret。',
   inputSchema:schema({account_id:accountIdProp,script_name:{type:'string'},name:{type:'string'}},['script_name','name']),
   async handler(args,ctx){ const name=enc(safeId(str(args,'script_name',{required:true}),'script_name'));
     const secret=enc(safeId(str(args,'name',{required:true}),'name'));
     const p=await acctPath(args,ctx,`/workers/scripts/${name}/secrets/${secret}`);
     await ctx.api({method:'DELETE',path:p});
     return {deleted:true,script_name:args.script_name,secret_name:args.name}; }},
];
