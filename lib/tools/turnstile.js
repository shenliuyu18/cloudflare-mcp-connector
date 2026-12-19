'use strict';
const {str,pick}=require('../util');
const {schema,accountIdProp,acctPath}=require('./helpers');
const {enc,safeId,safeName}=require('../security');
module.exports=[
  {name:'cf_turnstile_widgets_list',description:'列出账号下 Turnstile 小部件。',
   inputSchema:schema({account_id:accountIdProp}),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/challenges/widgets'); const {data}=await ctx.api({path:p});
     return (data||[]).map(w=>pick(w,['sitekey','name','mode','domains','created_on','modified_on'])); }},
  {name:'cf_turnstile_widget_get',description:'查看 Turnstile 小部件详情（含 secret）。',
   inputSchema:schema({account_id:accountIdProp,sitekey:{type:'string'}},['sitekey']),
   async handler(args,ctx){ const sk=enc(safeId(str(args,'sitekey',{required:true}),'sitekey'));
     const p=await acctPath(args,ctx,`/challenges/widgets/${sk}`);
     const {data}=await ctx.api({path:p}); return pick(data,['sitekey','secret','name','mode','domains','created_on']); }},
  {name:'cf_turnstile_widget_create',description:'创建 Turnstile 小部件。mode 如 managed/non-interactive/invisible。',
   inputSchema:schema({account_id:accountIdProp,name:{type:'string'},domains:{type:'array'},mode:{type:'string',enum:['managed','non-interactive','invisible']}},['name','domains']),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/challenges/widgets');
     const body={name:safeName(str(args,'name',{required:true}),'name'),domains:args.domains};
     if(args.mode) body.mode=args.mode;
     const {data}=await ctx.api({method:'POST',path:p,body}); return pick(data,['sitekey','secret','name','mode','domains']); }},
  {name:'cf_turnstile_widget_delete',description:'删除 Turnstile 小部件。',
   inputSchema:schema({account_id:accountIdProp,sitekey:{type:'string'}},['sitekey']),
   async handler(args,ctx){ const sk=enc(safeId(str(args,'sitekey',{required:true}),'sitekey'));
     const p=await acctPath(args,ctx,`/challenges/widgets/${sk}`);
     await ctx.api({method:'DELETE',path:p});
     return {deleted:true,sitekey:args.sitekey}; }},
];
