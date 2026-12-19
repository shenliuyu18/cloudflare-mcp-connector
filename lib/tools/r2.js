'use strict';
const {str,num,arr,pick,UserError}=require('../util');
const {schema,accountIdProp,acctPath}=require('./helpers');
const {enc,safeId,safeKey}=require('../security');
function bucket(args){ return enc(safeId(str(args,'bucket',{required:true}),'bucket')); }
function objectPath(key){ return safeKey(key).split('/').map(enc).join('/'); }
module.exports=[
  {name:'cf_r2_buckets_list',description:'列出 R2 存储桶。',
   inputSchema:schema({account_id:accountIdProp}),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/r2/buckets'); const {data}=await ctx.api({path:p});
     const buckets=(data&&data.buckets)||data||[];
     return buckets.map(b=>pick(b,['name','creation_date','location','storage_class'])); }},
  {name:'cf_r2_bucket_create',description:'创建 R2 存储桶（location_hint 如 APAC/ENAM/WEUR，可选）。',
   inputSchema:schema({account_id:accountIdProp,name:{type:'string'},location_hint:{type:'string'},storage_class:{type:'string',enum:['Standard','InfrequentAccess']}},['name']),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/r2/buckets');
     const body={name:safeId(str(args,'name',{required:true}),'name')};
     const loc=str(args,'location_hint'); if(loc) body.locationHint=loc;
     const sc=str(args,'storage_class'); if(sc) body.storageClass=sc;
     const {data}=await ctx.api({method:'POST',path:p,body});
     return pick(data,['name','creation_date','location','storage_class']); }},
  {name:'cf_r2_bucket_delete',description:'删除 R2 存储桶（须为空桶）。',
   inputSchema:schema({account_id:accountIdProp,bucket:{type:'string'}},['bucket']),
   async handler(args,ctx){ const p=await acctPath(args,ctx,`/r2/buckets/${bucket(args)}`);
     await ctx.api({method:'DELETE',path:p});
     return {deleted:true,bucket:args.bucket}; }},
  {name:'cf_r2_objects_list',description:'列出 R2 桶内对象（prefix/delimiter/cursor 分页，per_page 默认 100）。',
   inputSchema:schema({account_id:accountIdProp,bucket:{type:'string'},prefix:{type:'string'},delimiter:{type:'string'},
     cursor:{type:'string'},per_page:{type:'integer'}},['bucket']),
   async handler(args,ctx){ const p=await acctPath(args,ctx,`/r2/buckets/${bucket(args)}/objects`);
     const r=await ctx.api({path:p,query:{prefix:str(args,'prefix'),delimiter:str(args,'delimiter'),
       cursor:str(args,'cursor'),per_page:num(args,'per_page',{min:1,max:1000})}});
     return r.resultInfo?{result:r.data,result_info:r.resultInfo}:r.data; }},
  {name:'cf_r2_object_get',description:'读取 R2 对象（文本返回；二进制以 base64 返回并标 encoding）。',
   inputSchema:schema({account_id:accountIdProp,bucket:{type:'string'},key:{type:'string'}},['bucket','key']),
   async handler(args,ctx){ const p=await acctPath(args,ctx,`/r2/buckets/${bucket(args)}/objects/${objectPath(str(args,'key',{required:true}))}`);
     const {data,headers}=await ctx.api({path:p,expect:'buffer'});
     const ct=headers.get('content-type')||'';
     if(/^(text\/|application\/(json|xml|javascript))/.test(ct)) return {key:args.key,content_type:ct,encoding:'utf8',content:data.toString('utf8')};
     return {key:args.key,content_type:ct,encoding:'base64',size:data.length,content:data.toString('base64')}; }},
  {name:'cf_r2_object_put',description:'写入 R2 对象。content 为文本，或 encoding=base64 时为 base64；content_type 可选。',
   inputSchema:schema({account_id:accountIdProp,bucket:{type:'string'},key:{type:'string'},content:{type:'string'},
     encoding:{type:'string',enum:['utf8','base64']},content_type:{type:'string'}},['bucket','key','content']),
   async handler(args,ctx){ const p=await acctPath(args,ctx,`/r2/buckets/${bucket(args)}/objects/${objectPath(str(args,'key',{required:true}))}`);
     const raw=str(args,'content',{required:true,allowEmpty:true});
     const body=str(args,'encoding',{def:'utf8'})==='base64'?Buffer.from(raw,'base64'):raw;
     const {data}=await ctx.api({method:'PUT',path:p,rawBody:body,contentType:str(args,'content_type',{def:'application/octet-stream'})});
     return {status:'success',bucket:args.bucket,key:args.key,etag:data&&data.etag,size:Buffer.isBuffer(body)?body.length:Buffer.byteLength(body)}; }},
  {name:'cf_r2_object_delete',description:'删除 R2 对象。',
   inputSchema:schema({account_id:accountIdProp,bucket:{type:'string'},key:{type:'string'}},['bucket','key']),
   async handler(args,ctx){ const p=await acctPath(args,ctx,`/r2/buckets/${bucket(args)}/objects/${objectPath(str(args,'key',{required:true}))}`);
     await ctx.api({method:'DELETE',path:p});
     return {deleted:true,bucket:args.bucket,key:args.key}; }},
  {name:'cf_r2_objects_delete',description:'批量删除 R2 对象（一次最多 1000 个 key）。',
   inputSchema:schema({account_id:accountIdProp,bucket:{type:'string'},keys:{type:'array',description:'要删除的对象 key 列表'}},['bucket','keys']),
   async handler(args,ctx){ const p=await acctPath(args,ctx,`/r2/buckets/${bucket(args)}/objects`);
     const keys=arr(args,'keys');
     if(!Array.isArray(keys)||!keys.length) throw new UserError('缺少 keys（对象 key 列表）');
     if(keys.length>1000) throw new UserError('keys 数量超过 1000 上限');
     const {data}=await ctx.api({method:'DELETE',path:p,body:{keys}});
     return {deleted:true,bucket:args.bucket,count:keys.length,result:data}; }},
];
