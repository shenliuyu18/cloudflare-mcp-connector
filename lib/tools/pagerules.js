'use strict';
const {str}=require('../util');
const {schema,zoneIdProp}=require('./helpers');
const {enc,safeId}=require('../security');
module.exports=[
  {name:'cf_page_rules_list',description:'列出 Zone 的 Page Rules（旧版页面规则）。',
   inputSchema:schema({zone_id:zoneIdProp},['zone_id']),
   async handler(args,ctx){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const {data}=await ctx.api({path:`/zones/${zid}/pagerules`}); return data; }},
  {name:'cf_page_rule_create',description:'创建 Page Rule。targets 如 [{target:"url",constraint:{operator:"matches",value:"example.com/*"}}]；actions 如 [{id:"always_use_https"}]。',
   inputSchema:schema({zone_id:zoneIdProp,targets:{type:'array'},actions:{type:'array'},priority:{type:'integer'},status:{type:'string',enum:['active','disabled']}},['zone_id','targets','actions']),
   async handler(args,ctx){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const body={targets:args.targets,actions:args.actions};
     if(args.priority!==undefined) body.priority=args.priority;
     if(args.status) body.status=args.status;
     const {data}=await ctx.api({method:'POST',path:`/zones/${zid}/pagerules`,body}); return data; }},
  {name:'cf_page_rule_delete',description:'删除 Page Rule。',
   inputSchema:schema({zone_id:zoneIdProp,rule_id:{type:'string'}},['zone_id','rule_id']),
   async handler(args,ctx){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const rid=enc(safeId(str(args,'rule_id',{required:true}),'rule_id'));
     await ctx.api({method:'DELETE',path:`/zones/${zid}/pagerules/${rid}`});
     return {deleted:true,rule_id:args.rule_id}; }},
];
