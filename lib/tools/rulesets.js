'use strict';
const {str}=require('../util');
const {schema,zoneIdProp}=require('./helpers');
const {enc,safeId}=require('../security');
module.exports=[
  {name:'cf_rulesets_list',description:'列出 Zone 的 Rulesets（WAF/转换/缓存等规则集）。',
   inputSchema:schema({zone_id:zoneIdProp},['zone_id']),
   async handler(args,ctx){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const {data}=await ctx.api({path:`/zones/${zid}/rulesets`}); return data; }},
  {name:'cf_ruleset_get',description:'查看单个 Ruleset（含规则列表）。',
   inputSchema:schema({zone_id:zoneIdProp,ruleset_id:{type:'string'}},['zone_id','ruleset_id']),
   async handler(args,ctx){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const id=enc(safeId(str(args,'ruleset_id',{required:true}),'ruleset_id'));
     const {data}=await ctx.api({path:`/zones/${zid}/rulesets/${id}`}); return data; }},
  {name:'cf_ruleset_update',description:'更新 Ruleset 的规则列表（rules 为完整规则数组，整体替换）。',
   inputSchema:schema({zone_id:zoneIdProp,ruleset_id:{type:'string'},rules:{type:'array'},description:{type:'string'}},['zone_id','ruleset_id','rules']),
   async handler(args,ctx){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const id=enc(safeId(str(args,'ruleset_id',{required:true}),'ruleset_id'));
     const body={rules:args.rules}; if(args.description) body.description=args.description;
     const {data}=await ctx.api({method:'PUT',path:`/zones/${zid}/rulesets/${id}`,body}); return data; }},
  {name:'cf_waf_entrypoint_get',description:'获取 Zone 的 WAF 自定义规则入口规则集（phase http_request_firewall_custom）。',
   inputSchema:schema({zone_id:zoneIdProp},['zone_id']),
   async handler(args,ctx){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const {data}=await ctx.api({path:`/zones/${zid}/rulesets/phases/http_request_firewall_custom/entrypoint`}); return data; }},
  {name:'cf_cache_ruleset_get',description:'获取 Zone 的 Cache Rules 入口规则集（phase http_request_cache_settings）。',
   inputSchema:schema({zone_id:zoneIdProp},['zone_id']),
   async handler(args,ctx){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const {data}=await ctx.api({path:`/zones/${zid}/rulesets/phases/http_request_cache_settings/entrypoint`}); return data; }},
];
