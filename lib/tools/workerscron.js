'use strict';
const {str}=require('../util');
const {schema,accountIdProp,acctPath}=require('./helpers');
const {enc,safeId}=require('../security');
module.exports=[
  {name:'cf_worker_subdomain_get',description:'查看账号 Workers 子域（workers.dev）。',
   inputSchema:schema({account_id:accountIdProp}),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/workers/subdomain'); const {data}=await ctx.api({path:p}); return data; }},
  {name:'cf_worker_schedules_get',description:'查看 Worker 的 Cron 触发器（schedules）。',
   inputSchema:schema({account_id:accountIdProp,script_name:{type:'string'}},['script_name']),
   async handler(args,ctx){ const name=enc(safeId(str(args,'script_name',{required:true}),'script_name'));
     const p=await acctPath(args,ctx,`/workers/scripts/${name}/schedules`);
     const {data}=await ctx.api({path:p}); return data; }},
  {name:'cf_worker_schedules_update',description:'更新 Worker 的 Cron 触发器（schedules 为 [{cron:"..."}] 数组，整体替换）。',
   inputSchema:schema({account_id:accountIdProp,script_name:{type:'string'},schedules:{type:'array'}},['script_name','schedules']),
   async handler(args,ctx){ const name=enc(safeId(str(args,'script_name',{required:true}),'script_name'));
     const p=await acctPath(args,ctx,`/workers/scripts/${name}/schedules`);
     const {data}=await ctx.api({method:'PUT',path:p,body:Array.isArray(args.schedules)?args.schedules:[]}); return data; }},
];
