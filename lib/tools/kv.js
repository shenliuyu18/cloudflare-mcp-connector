'use strict';
const {str,num,obj,pick}=require('../util');
const {schema,accountIdProp,acctPath,pageQuery,pageProps,withInfo}=require('./helpers');
const {enc,safeId,safeKey,safeName}=require('../security');
async function nsPath(args,ctx,suffix=''){
  const ns=enc(safeId(str(args,'namespace_id',{required:true}),'namespace_id'));
  return acctPath(args,ctx,`/storage/kv/namespaces/${ns}${suffix}`);
}
module.exports=[
  {name:'cf_kv_namespaces_list',description:'列出 KV 命名空间。',
   inputSchema:schema({account_id:accountIdProp,...pageProps}),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/storage/kv/namespaces');
     const r=await ctx.api({path:p,query:pageQuery(args)});
     return withInfo({...r,data:(r.data||[]).map(n=>pick(n,['id','title','supports_url_encoding']))}); }},
  {name:'cf_kv_namespace_create',description:'创建 KV 命名空间。',
   inputSchema:schema({account_id:accountIdProp,title:{type:'string'}},['title']),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/storage/kv/namespaces');
     const {data}=await ctx.api({method:'POST',path:p,body:{title:safeName(str(args,'title',{required:true}),'title')}});
     return pick(data,['id','title']); }},
  {name:'cf_kv_namespace_delete',description:'删除 KV 命名空间（其中全部键值一并删除，不可恢复）。',
   inputSchema:schema({account_id:accountIdProp,namespace_id:{type:'string'}},['namespace_id']),
   async handler(args,ctx){ const p=await nsPath(args,ctx); await ctx.api({method:'DELETE',path:p});
     return {deleted:true,namespace_id:args.namespace_id}; }},
  {name:'cf_kv_keys_list',description:'列出 KV 命名空间中的键（可 prefix 过滤，cursor 分页）。',
   inputSchema:schema({account_id:accountIdProp,namespace_id:{type:'string'},prefix:{type:'string'},cursor:{type:'string'},limit:{type:'integer',description:'最多 1000'}},['namespace_id']),
   async handler(args,ctx){ const p=await nsPath(args,ctx,'/keys');
     const r=await ctx.api({path:p,query:{prefix:str(args,'prefix'),cursor:str(args,'cursor'),limit:num(args,'limit',{min:1,max:1000})}});
     return withInfo(r); }},
  {name:'cf_kv_get',description:'读取 KV 键值（文本返回；二进制内容会乱码，大文件请用 cf_api 自行处理）。',
   inputSchema:schema({account_id:accountIdProp,namespace_id:{type:'string'},key:{type:'string'}},['namespace_id','key']),
   async handler(args,ctx){ const key=enc(safeKey(str(args,'key',{required:true})));
     const p=await nsPath(args,ctx,`/values/${key}`);
     const {data}=await ctx.api({path:p,expect:'text'});
     return {key:args.key,value:data}; }},
  {name:'cf_kv_put',description:'写入 KV 键值。value 为字符串；metadata 可选 JSON 对象；expiration_ttl 秒（最小 60）。',
   inputSchema:schema({account_id:accountIdProp,namespace_id:{type:'string'},key:{type:'string'},value:{type:'string'},
     metadata:{type:'object'},expiration_ttl:{type:'integer'}},['namespace_id','key','value']),
   async handler(args,ctx){ const key=enc(safeKey(str(args,'key',{required:true})));
     const p=await nsPath(args,ctx,`/values/${key}`);
     const metadata=obj(args,'metadata');
     if(metadata){
       const form=new FormData();
       form.append('value',str(args,'value',{required:true,allowEmpty:true}));
       form.append('metadata',JSON.stringify(metadata));
       await ctx.api({method:'PUT',path:p,formData:form,query:{expiration_ttl:num(args,'expiration_ttl',{min:60})}});
     }else{
       await ctx.api({method:'PUT',path:p,rawBody:str(args,'value',{required:true,allowEmpty:true}),contentType:'text/plain',
         query:{expiration_ttl:num(args,'expiration_ttl',{min:60})}});
     }
     return {status:'success',key:args.key}; }},
  {name:'cf_kv_delete',description:'删除 KV 键。',
   inputSchema:schema({account_id:accountIdProp,namespace_id:{type:'string'},key:{type:'string'}},['namespace_id','key']),
   async handler(args,ctx){ const key=enc(safeKey(str(args,'key',{required:true})));
     const p=await nsPath(args,ctx,`/values/${key}`);
     await ctx.api({method:'DELETE',path:p});
     return {deleted:true,key:args.key}; }},
];
