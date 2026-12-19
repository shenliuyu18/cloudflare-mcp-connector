'use strict';
const {str,obj,pick,UserError}=require('../util');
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
  {name:'cf_pages_project_create',description:'创建 Pages 项目（可后续接入 Git 或直接上传部署）。',
   inputSchema:schema({account_id:accountIdProp,name:{type:'string'},production_branch:{type:'string'}},['name']),
   async handler(args,ctx){ const p=await acctPath(args,ctx,'/pages/projects');
     const body={name:safeId(str(args,'name',{required:true}),'name')};
     const pb=str(args,'production_branch'); if(pb) body.production_branch=pb;
     const {data}=await ctx.api({method:'POST',path:p,body});
     return slimProject(data); }},
  {name:'cf_pages_project_delete',description:'删除 Pages 项目（连同部署与域名绑定，不可恢复）。',
   inputSchema:schema({account_id:accountIdProp,project_name:{type:'string'}},['project_name']),
   async handler(args,ctx){ await ctx.api({method:'DELETE',path:await projectPath(args,ctx)});
     return {deleted:true,project_name:args.project_name}; }},
  {name:'cf_pages_deployment_retry',description:'重试一次 Pages 部署。',
   inputSchema:schema({account_id:accountIdProp,project_name:{type:'string'},deployment_id:{type:'string'}},['project_name','deployment_id']),
   async handler(args,ctx){ const did=enc(safeId(str(args,'deployment_id',{required:true}),'deployment_id'));
     const p=await projectPath(args,ctx,`/deployments/${did}/retries`);
     const {data}=await ctx.api({method:'POST',path:p});
     return pick(data,['id','short_id','environment','url','created_on','latest_stage']); }},
  {name:'cf_pages_deployment_delete',description:'删除一次 Pages 部署。',
   inputSchema:schema({account_id:accountIdProp,project_name:{type:'string'},deployment_id:{type:'string'}},['project_name','deployment_id']),
   async handler(args,ctx){ const did=enc(safeId(str(args,'deployment_id',{required:true}),'deployment_id'));
     const p=await projectPath(args,ctx,`/deployments/${did}`);
     await ctx.api({method:'DELETE',path:p});
     return {deleted:true,project_name:args.project_name,deployment_id:args.deployment_id}; }},
  {name:'cf_pages_deploy',description:'直接上传静态资源部署到 Pages 项目（Direct Upload）。files 为 {路径:内容} 或 [{path,content,encoding}]（encoding 可为 base64，默认文本）；branch 省略时用项目 production_branch（查不到回退 production）。文件数上限 2000、总大小上限 100MB。',
   inputSchema:schema({account_id:accountIdProp,project_name:{type:'string'},branch:{type:'string',description:'省略则用项目 production_branch'},
     files:{oneOf:[{type:'object',description:'{路径:内容}'},{type:'array',items:{type:'object',properties:{path:{type:'string'},content:{type:'string'},encoding:{type:'string',enum:['base64','text']}},required:['path']}}],
       description:'{路径:内容} 或 [{path,content,encoding}]'}},['project_name','files']),
   async handler(args,ctx){
     const files=args.files;
     if(!files||typeof files!=='object') throw new UserError('缺少 files（{路径:内容} 或 [{path,content}]）');
     const entries=Array.isArray(files)?files:Object.entries(files).map(([path,content])=>({path,content}));
     if(!entries.length) throw new UserError('files 为空');
     if(entries.length>2000) throw new UserError(`文件数 ${entries.length} 超过上限 2000`);
     const mime=p=>{const e=(p.split('.').pop()||'').toLowerCase();return ({html:'text/html',htm:'text/html',css:'text/css',js:'text/javascript',mjs:'text/javascript',json:'application/json',txt:'text/plain',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',ico:'image/x-icon',xml:'application/xml',map:'application/json'})[e]||'application/octet-stream';};
     const seen=new Set(); let total=0; const prepared=[];
     for(const f of entries){
       const rawPath=String((f&&f.path)||'');
       if(rawPath.includes('\\')) throw new UserError(`文件路径不合法（含反斜杠）: ${rawPath}`);
       const p=rawPath.replace(/^\/+/, '');
       if(!p) throw new UserError('文件路径不合法（为空）');
       if(p.split('/').includes('..')) throw new UserError(`文件路径不合法（含 .. 段）: ${rawPath}`);
       if(seen.has(p)) throw new UserError(`文件路径重复: ${p}`);
       seen.add(p);
       const raw=(f.content===undefined||f.content===null)?'':String(f.content);
       const body=f.encoding==='base64'?Buffer.from(raw,'base64'):Buffer.from(raw);
       total+=body.length;
       if(total>100*1024*1024) throw new UserError('文件总大小超过上限 100MB');
       prepared.push({p,body});
     }
     let branch=str(args,'branch');
     if(!branch){
       try{ const {data}=await ctx.api({path:await projectPath(args,ctx)}); branch=(data&&data.production_branch)||'production'; }
       catch{ branch='production'; }
     }
     const form=new FormData();
     form.append('branch',branch);
     for(const {p,body} of prepared) form.append(p,new Blob([body],{type:mime(p)}),p);
     const path=await projectPath(args,ctx,'/deployments');
     const {data}=await ctx.api({method:'POST',path,formData:form});
     return pick(data,['id','short_id','environment','url','created_on','latest_stage']);
   }},
];
