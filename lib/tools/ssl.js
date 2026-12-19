'use strict';
const {str,pick}=require('../util');
const {schema,zoneIdProp}=require('./helpers');
const {enc,safeId}=require('../security');
module.exports=[
  {name:'cf_ssl_certificate_packs_list',description:'列出 Zone 的 SSL/TLS 证书包（可传 status 过滤，如 active/pending_validation）。',
   inputSchema:schema({zone_id:zoneIdProp,status:{type:'string'}},['zone_id']),
   async handler(args,ctx){ const zid=enc(safeId(str(args,'zone_id',{required:true}),'zone_id'));
     const {data}=await ctx.api({path:`/zones/${zid}/ssl/certificate_packs`,query:{status:str(args,'status')}});
     return (data||[]).map(c=>pick(c,['id','type','hosts','status','certificate_authority','validity_days','certificates'])); }},
];
