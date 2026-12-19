'use strict';
const {str}=require('../util');
const {schema,zoneIdProp}=require('./helpers');
const {enc,safeId,safeName}=require('../security');
module.exports=[
  {name:'cf_email_routing_rules_list',description:'列出 Zone 的 Email Routing 规则。',
   inputSchema:schema({zone_id:zoneIdProp},['zone_id']),
   async handler(args,ctx){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const {data}=await ctx.api({path:`/zones/${zid}/email/routing/rules`}); return data; }},
  {name:'cf_email_routing_rule_create',description:'创建 Email Routing 规则。matchers/actions 为数组（如 matchers:[{type:"literal",field:"to",value:"a@x"}]，actions:[{type:"forward",value:["b@y"]}]）。',
   inputSchema:schema({zone_id:zoneIdProp,name:{type:'string'},enabled:{type:'boolean'},matchers:{type:'array'},actions:{type:'array'},priority:{type:'integer'}},['zone_id','matchers','actions']),
   async handler(args,ctx){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const body={matchers:args.matchers,actions:args.actions};
     if(args.name) body.name=safeName(args.name,'name');
     if(args.enabled!==undefined) body.enabled=args.enabled;
     if(args.priority!==undefined) body.priority=args.priority;
     const {data}=await ctx.api({method:'POST',path:`/zones/${zid}/email/routing/rules`,body}); return data; }},
  {name:'cf_email_routing_rule_delete',description:'删除 Email Routing 规则。',
   inputSchema:schema({zone_id:zoneIdProp,rule_id:{type:'string'}},['zone_id','rule_id']),
   async handler(args,ctx){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const rid=enc(safeId(str(args,'rule_id',{required:true}),'rule_id'));
     await ctx.api({method:'DELETE',path:`/zones/${zid}/email/routing/rules/${rid}`});
     return {deleted:true,rule_id:args.rule_id}; }},
];
