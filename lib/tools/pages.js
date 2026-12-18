'use strict';
const {str,obj,pick}=require('../util');
const {schema,accountIdProp,acctPath,pageQuery,pageProps,withInfo}=require('./helpers');
const {enc,safeId,safeName,redact}=require('../security');
const slimProject=p=>pick(p,['id','name','subdomain','domains','production_branch','created_on','latest_deployment']);
async function projectPath(args,ctx,suffix=''){
  const name=enc(safeId(str(args,'project_name',{required:true}),'project_name'));
  return acctPath(args,ctx,`/pages/projects/${name}${suffix}`);
}
module.exports=[
  {name:'cf_pages_list',description:'列出账号下全部 Pages 项目。',
   inputSchema:schema({account_id:accountIdProp,...pageProps}),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/pages/projects');
     const r=await ctx.api({path:p,query:pageQuery(args)});
     return withInfo({...r,data:(r.data||[]).map(slimProject)}); }},
  {name:'cf_pages_get',description:'查看 Pages 项目详情（含 deployment_configs 绑定名与环境变量名；变量值脱敏）。',
   inputSchema:schema({account_id:accountIdProp,project_name:{type:'string'}},['project_name']),
   async handler(args,ctx){ const p=await projectPath(args,ctx); const {data}=await ctx.api({path:p});
     const out=slimProject(data);
     const cfg=(data.deployment_configs&&data.deployment_configs.production)||{};
     out.production={compatibility_date:cfg.compatibility_date,
       kv_namespaces:Object.keys(cfg.kv_namespaces||{}),d1_databases:Object.keys(cfg.d1_databases||{}),
       r2_buckets:Object.keys(cfg.r2_buckets||{}),env_var_names:Object.keys(cfg.env_vars||{})};
     return out; }},
  {name:'cf_pages_deployments_list',description:'列出 Pages 项目的部署记录。',
   inputSchema:schema({account_id:accountIdProp,project_name:{type:'string'},...pageProps},['project_name']),
   async handler(args,ctx){ const p=await projectPath(args,ctx,'/deployments');
     const r=await ctx.api({path:p,query:pageQuery(args)});
     return withInfo({...r,data:(r.data||[]).map(d=>pick(d,['id','short_id','environment','url','created_on','latest_stage','deployment_trigger']))}); }},
  {name:'cf_pages_domains_list',description:'列出 Pages 项目绑定的自定义域名。',
   inputSchema:schema({account_id:accountIdProp,project_name:{type:'string'},...pageProps},['project_name']),
   async handler(args,ctx){ const p=await projectPath(args,ctx,'/domains');
     const r=await ctx.api({path:p,query:pageQuery(args)});
     return withInfo({...r,data:(r.data||[]).map(d=>pick(d,['id','name','status','verification_data','certificate_authority','created_on']))}); }},
  {name:'cf_pages_domain_add',description:'给 Pages 项目绑定自定义域名（DNS 记录需另行指向项目 subdomain）。',
   inputSchema:schema({account_id:accountIdProp,project_name:{type:'string'},domain:{type:'string'}},['project_name','domain']),
   async handler(args,ctx){ const p=await projectPath(args,ctx,'/domains');
     const {data}=await ctx.api({method:'POST',path:p,body:{name:safeName(str(args,'domain',{required:true}),'domain')}});
     return pick(data,['id','name','status','verification_data']); }},
  {name:'cf_pages_domain_delete',description:'解绑 Pages 项目的自定义域名。',
   inputSchema:schema({account_id:accountIdProp,project_name:{type:'string'},domain:{type:'string'}},['project_name','domain']),
   async handler(args,ctx){ const domain=enc(safeName(str(args,'domain',{required:true}),'domain'));
     const p=await projectPath(args,ctx,`/domains/${domain}`);
     await ctx.api({method:'DELETE',path:p});
     return {deleted:true,project_name:args.project_name,domain:args.domain}; }},
  {name:'cf_pages_env_vars_get',description:'读取 Pages 项目环境变量（production 默认）。secret_text 类型值不回显，只标类型。',
   inputSchema:schema({account_id:accountIdProp,project_name:{type:'string'},environment:{type:'string',enum:['production','preview']}},['project_name']),
   async handler(args,ctx){ const p=await projectPath(args,ctx); const {data}=await ctx.api({path:p});
     const env=str(args,'environment',{def:'production'});
     const vars=((data.deployment_configs||{})[env]||{}).env_vars||{};
     const out={};
     for(const [k,v] of Object.entries(vars)) out[k]=v&&v.type==='secret_text'?{type:'secret_text',value:'***redacted***'}:v;
     return {project_name:args.project_name,environment:env,env_vars:out}; }},
  {name:'cf_pages_env_vars_update',description:'更新 Pages 项目环境变量（合并写入：env_vars 为 {NAME:{type:"plain_text"|"secret_text",value:"..."}}，传 null 删除该变量）。需下一次部署生效。',
   inputSchema:schema({account_id:accountIdProp,project_name:{type:'string'},environment:{type:'string',enum:['production','preview']},
     env_vars:{type:'object'}},['project_name','env_vars']),
   async handler(args,ctx){
     const env=str(args,'environment',{def:'production'});
     const vars=obj(args,'env_vars'); if(!vars) throw new Error('缺少 env_vars');
     const p=await projectPath(args,ctx);
     const {data}=await ctx.api({method:'PATCH',path:p,body:{deployment_configs:{[env]:{env_vars:vars}}}});
     const now=(((data.deployment_configs||{})[env]||{}).env_vars)||{};
     return {project_name:args.project_name,environment:env,env_var_names:Object.keys(now),note:'变量将在下一次部署时生效'};
   }},
];
