'use strict';
const {str,pick}=require('../util');
const {schema,accountIdProp,acctPath}=require('./helpers');
const {enc,safeId,safeName}=require('../security');
module.exports=[
  {name:'cf_queues_list',description:'列出账号下 Queues。',
   inputSchema:schema({account_id:accountIdProp}),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/queues'); const {data}=await ctx.api({path:p});
     return (data||[]).map(q=>pick(q,['queue_id','queue_name','created_on','modified_on'])); }},
  {name:'cf_queue_create',description:'创建 Queue。',
   inputSchema:schema({account_id:accountIdProp,queue_name:{type:'string'}},['queue_name']),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/queues');
     const {data}=await ctx.api({method:'POST',path:p,body:{queue_name:safeName(str(args,'queue_name',{required:true}),'queue_name')}});
     return pick(data,['queue_id','queue_name']); }},
  {name:'cf_queue_delete',description:'删除 Queue（不可恢复）。',
   inputSchema:schema({account_id:accountIdProp,queue_id:{type:'string'}},['queue_id']),
   async handler(args,ctx){ const id=enc(safeId(str(args,'queue_id',{required:true}),'queue_id'));
     const p=await acctPath(args,ctx,`/queues/${id}`);
     await ctx.api({method:'DELETE',path:p});
     return {deleted:true,queue_id:args.queue_id}; }},
];
