'use strict';
const {str,pick}=require('../util');
const {schema,accountIdProp,acctPath}=require('./helpers');
const {enc,safeId,safeName}=require('../security');
function dbPath(args,ctx,suffix=''){ return acctPath(args,ctx,`/d1/database/${enc(safeId(str(args,'database_id',{required:true}),'database_id'))}${suffix}`); }
module.exports=[
  {name:'cf_d1_databases_list',description:'列出 D1 数据库。',
   inputSchema:schema({account_id:accountIdProp}),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/d1/database'); const {data}=await ctx.api({path:p});
     return (data||[]).map(d=>pick(d,['uuid','name','created_at','version','num_tables','file_size'])); }},
  {name:'cf_d1_database_get',description:'查看单个 D1 数据库详情。',
   inputSchema:schema({account_id:accountIdProp,database_id:{type:'string'}},['database_id']),
   async handler(args,ctx){ const {data}=await ctx.api({path:await dbPath(args,ctx)}); return pick(data,['uuid','name','created_at','version','num_tables','file_size']); }},
  {name:'cf_d1_database_create',description:'创建 D1 数据库。',
   inputSchema:schema({account_id:accountIdProp,name:{type:'string'}},['name']),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/d1/database');
     const {data}=await ctx.api({method:'POST',path:p,body:{name:safeName(str(args,'name',{required:true}),'name')}});
     return pick(data,['uuid','name','created_at']); }},
  {name:'cf_d1_database_delete',description:'删除 D1 数据库（不可恢复）。',
   inputSchema:schema({account_id:accountIdProp,database_id:{type:'string'}},['database_id']),
   async handler(args,ctx){ await ctx.api({method:'DELETE',path:await dbPath(args,ctx)});
     return {deleted:true,database_id:args.database_id}; }},
  {name:'cf_d1_query',description:'在 D1 数据库执行 SQL（可带参数化 params 数组）。',
   inputSchema:schema({account_id:accountIdProp,database_id:{type:'string'},sql:{type:'string'},params:{type:'array'}},['database_id','sql']),
   async handler(args,ctx){ const sql=str(args,'sql',{required:true}); const params=Array.isArray(args.params)?args.params:undefined;
     const body=params?{sql,params}:{sql};
     const {data}=await ctx.api({method:'POST',path:await dbPath(args,ctx,'/query'),body}); return data; }},
];
