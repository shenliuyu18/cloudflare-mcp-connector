'use strict';
const {str,num,bool,obj,arr,pick,UserError}=require('../util');
const {schema,zoneIdProp,pageQuery,pageProps,withInfo}=require('./helpers');
const {enc,safeId}=require('../security');
const slim=r=>pick(r,['id','type','name','content','proxied','ttl','priority','comment','created_on','modified_on','data']);
function recordBody(args){
  const body={};
  for(const k of ['type','name','content','comment']) { const v=str(args,k); if(v!==undefined) body[k]=v; }
  const ttl=num(args,'ttl'); if(ttl!==undefined) body.ttl=ttl;
  const proxied=bool(args,'proxied'); if(proxied!==undefined) body.proxied=proxied;
  const priority=num(args,'priority'); if(priority!==undefined) body.priority=priority;
  const data=obj(args,'data'); if(data!==undefined) body.data=data;
  const tags=args.tags; if(Array.isArray(tags)) body.tags=tags;
  return body;
}
const recProps={type:{type:'string',description:'A/AAAA/CNAME/TXT/MX/...'},name:{type:'string'},content:{type:'string'},
  ttl:{type:'integer',description:'1=自动'},proxied:{type:'boolean'},priority:{type:'integer'},comment:{type:'string'},
  data:{type:'object',description:'SRV/CAA 等结构化数据'}};
module.exports=[
  {name:'cf_dns_list',description:'列出 Zone 的 DNS 记录，可按 type/name/content 过滤。',
   inputSchema:schema({zone_id:zoneIdProp,...pageProps,type:{type:'string'},name:{type:'string'},content:{type:'string'},proxied:{type:'boolean'}},['zone_id']),
   async handler(args,ctx){
     const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const r=await ctx.api({path:`/zones/${zid}/dns_records`,query:{...pageQuery(args),type:str(args,'type'),name:str(args,'name'),content:str(args,'content'),proxied:bool(args,'proxied')}});
     return withInfo({...r,data:(r.data||[]).map(slim)});
   }},
  {name:'cf_dns_create',description:'创建 DNS 记录。',
   inputSchema:schema({zone_id:zoneIdProp,...recProps},['zone_id','type','name','content']),
   async handler(args,ctx){
     const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const {data}=await ctx.api({method:'POST',path:`/zones/${zid}/dns_records`,body:recordBody(args)});
     return slim(data);
   }},
  {name:'cf_dns_update',description:'更新 DNS 记录（PATCH，只传要改的字段；overwrite=true 时 PUT 全量替换）。',
   inputSchema:schema({zone_id:zoneIdProp,record_id:{type:'string'},overwrite:{type:'boolean'},...recProps},['zone_id','record_id']),
   async handler(args,ctx){
     const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const rid=enc(safeId(str(args,'record_id',{required:true}),'record_id'));
     const {data}=await ctx.api({method:bool(args,'overwrite')?'PUT':'PATCH',path:`/zones/${zid}/dns_records/${rid}`,body:recordBody(args)});
     return slim(data);
   }},
  {name:'cf_dns_delete',description:'删除 DNS 记录。',
   inputSchema:schema({zone_id:zoneIdProp,record_id:{type:'string'}},['zone_id','record_id']),
   async handler(args,ctx){
     const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const rid=enc(safeId(str(args,'record_id',{required:true}),'record_id'));
     const {data}=await ctx.api({method:'DELETE',path:`/zones/${zid}/dns_records/${rid}`});
     return {deleted:true,id:(data&&data.id)||args.record_id};
   }},
  {name:'cf_dns_batch',description:'批量变更 DNS 记录（一次请求组合 deletes/patches/posts/puts）。deletes:[{id}]、patches:[{id,...改动}]、posts:[新记录]、puts:[整条替换]。',
   inputSchema:schema({zone_id:zoneIdProp,deletes:{type:'array'},patches:{type:'array'},posts:{type:'array'},puts:{type:'array'}},['zone_id']),
   async handler(args,ctx){
     const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const body={};
     for(const k of ['deletes','patches','posts','puts']){ const v=arr(args,k); if(v&&v.length) body[k]=v; }
     if(!Object.keys(body).length) throw new UserError('请提供 deletes/patches/posts/puts 至少一项');
     const {data}=await ctx.api({method:'POST',path:`/zones/${zid}/dns_records/batch`,body});
     return data;
   }},
  {name:'cf_dns_record_get',description:'查看单条 DNS 记录。',
   inputSchema:schema({zone_id:zoneIdProp,record_id:{type:'string'}},['zone_id','record_id']),
   async handler(args,ctx){
     const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const rid=enc(safeId(str(args,'record_id',{required:true}),'record_id'));
     const {data}=await ctx.api({path:`/zones/${zid}/dns_records/${rid}`}); return slim(data);
   }},
  {name:'cf_dns_export',description:'导出 Zone 全部 DNS 记录为 BIND 区域文件文本。',
   inputSchema:schema({zone_id:zoneIdProp},['zone_id']),
   async handler(args,ctx){
     const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const {data}=await ctx.api({path:`/zones/${zid}/dns_records/export`,expect:'text'});
     return {format:'BIND',content:data};
   }},
];
