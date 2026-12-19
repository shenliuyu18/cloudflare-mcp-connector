'use strict';
/**
 * 工具注册表：toolset + 只读/破坏性/幂等元数据集中维护，decorate() 生成四注解。
 * 环境变量：CLOUDFLARE_TOOLSETS / CLOUDFLARE_EXCLUDE_TOOLS / CLOUDFLARE_READ_ONLY / CLOUDFLARE_LOCKDOWN
 */
const core=require('./core'); const zones=require('./zones'); const dns=require('./dns');
const workers=require('./workers'); const pages=require('./pages'); const kv=require('./kv'); const r2=require('./r2');
const d1=require('./d1'); const pagerules=require('./pagerules'); const rulesets=require('./rulesets');
const queues=require('./queues'); const tunnels=require('./tunnels');
const loadbalancers=require('./loadbalancers'); const ssl=require('./ssl'); const emailrouting=require('./emailrouting');
const turnstile=require('./turnstile'); const workerscron=require('./workerscron');
const accountadmin=require('./accountadmin');
const {isReadOnly,isLockdown}=require('../security');
const raw=[...core,...zones,...dns,...workers,...pages,...kv,...r2,...d1,...pagerules,...rulesets,...queues,...tunnels,...loadbalancers,...ssl,...emailrouting,...turnstile,...workerscron,...accountadmin];
const META={
  cf_status:{toolset:'context',readOnly:true},
  cf_login_oauth:{toolset:'context',readOnly:false,idempotent:true},
  cf_login_token:{toolset:'context',readOnly:false,idempotent:true},
  cf_logout:{toolset:'context',readOnly:false,destructive:true,idempotent:true},
  cf_api:{toolset:'core',readOnly:false,destructive:true},
  cf_list_accounts:{toolset:'accounts',readOnly:true},
  cf_list_zones:{toolset:'zones',readOnly:true},
  cf_get_zone:{toolset:'zones',readOnly:true},
  cf_zone_settings_get:{toolset:'zones',readOnly:true},
  cf_zone_settings_update:{toolset:'zones',readOnly:false,idempotent:true},
  cf_zone_purge_cache:{toolset:'zones',readOnly:false,destructive:true},
  cf_dns_list:{toolset:'dns',readOnly:true},
  cf_dns_create:{toolset:'dns',readOnly:false},
  cf_dns_update:{toolset:'dns',readOnly:false,idempotent:true},
  cf_dns_delete:{toolset:'dns',readOnly:false,destructive:true,idempotent:true},
  cf_dns_batch:{toolset:'dns',readOnly:false,destructive:true},
  cf_workers_list:{toolset:'workers',readOnly:true},
  cf_worker_get_script:{toolset:'workers',readOnly:true},
  cf_worker_deploy:{toolset:'workers',readOnly:false,destructive:true,idempotent:true},
  cf_worker_delete:{toolset:'workers',readOnly:false,destructive:true,idempotent:true},
  cf_worker_routes_list:{toolset:'workers',readOnly:true},
  cf_worker_route_create:{toolset:'workers',readOnly:false},
  cf_worker_route_delete:{toolset:'workers',readOnly:false,destructive:true,idempotent:true},
  cf_worker_domains_list:{toolset:'workers',readOnly:true},
  cf_worker_secrets_list:{toolset:'workers',readOnly:true},
  cf_worker_secret_put:{toolset:'workers',readOnly:false,idempotent:true},
  cf_worker_secret_delete:{toolset:'workers',readOnly:false,destructive:true,idempotent:true},
  cf_pages_list:{toolset:'pages',readOnly:true},
  cf_pages_get:{toolset:'pages',readOnly:true},
  cf_pages_deployments_list:{toolset:'pages',readOnly:true},
  cf_pages_domains_list:{toolset:'pages',readOnly:true},
  cf_pages_domain_add:{toolset:'pages',readOnly:false},
  cf_pages_domain_delete:{toolset:'pages',readOnly:false,destructive:true,idempotent:true},
  cf_pages_env_vars_get:{toolset:'pages',readOnly:true},
  cf_pages_env_vars_update:{toolset:'pages',readOnly:false,idempotent:true},
  cf_pages_project_create:{toolset:'pages',readOnly:false},
  cf_pages_project_delete:{toolset:'pages',readOnly:false,destructive:true,idempotent:true},
  cf_pages_deployment_retry:{toolset:'pages',readOnly:false},
  cf_pages_deployment_delete:{toolset:'pages',readOnly:false,destructive:true,idempotent:true},
  cf_pages_deploy:{toolset:'pages',readOnly:false},
  cf_kv_namespaces_list:{toolset:'kv',readOnly:true},
  cf_kv_namespace_create:{toolset:'kv',readOnly:false},
  cf_kv_namespace_delete:{toolset:'kv',readOnly:false,destructive:true,idempotent:true},
  cf_kv_keys_list:{toolset:'kv',readOnly:true},
  cf_kv_get:{toolset:'kv',readOnly:true},
  cf_kv_put:{toolset:'kv',readOnly:false,idempotent:true},
  cf_kv_delete:{toolset:'kv',readOnly:false,destructive:true,idempotent:true},
  cf_r2_buckets_list:{toolset:'r2',readOnly:true},
  cf_r2_bucket_create:{toolset:'r2',readOnly:false},
  cf_r2_bucket_delete:{toolset:'r2',readOnly:false,destructive:true,idempotent:true},
  cf_r2_objects_list:{toolset:'r2',readOnly:true},
  cf_r2_object_get:{toolset:'r2',readOnly:true},
  cf_r2_object_put:{toolset:'r2',readOnly:false,destructive:true,idempotent:true},
  cf_r2_object_delete:{toolset:'r2',readOnly:false,destructive:true,idempotent:true},
  cf_r2_objects_delete:{toolset:'r2',readOnly:false,destructive:true,idempotent:true},
  cf_d1_databases_list:{toolset:'d1',readOnly:true},
  cf_d1_database_get:{toolset:'d1',readOnly:true},
  cf_d1_database_create:{toolset:'d1',readOnly:false},
  cf_d1_database_delete:{toolset:'d1',readOnly:false,destructive:true,idempotent:true},
  cf_d1_query:{toolset:'d1',readOnly:false,destructive:true},
  cf_page_rules_list:{toolset:'pagerules',readOnly:true},
  cf_page_rule_create:{toolset:'pagerules',readOnly:false},
  cf_page_rule_delete:{toolset:'pagerules',readOnly:false,destructive:true,idempotent:true},
  cf_rulesets_list:{toolset:'rulesets',readOnly:true},
  cf_ruleset_get:{toolset:'rulesets',readOnly:true},
  cf_ruleset_update:{toolset:'rulesets',readOnly:false,destructive:true,idempotent:true},
  cf_queues_list:{toolset:'queues',readOnly:true},
  cf_queue_create:{toolset:'queues',readOnly:false},
  cf_queue_delete:{toolset:'queues',readOnly:false,destructive:true,idempotent:true},
  cf_tunnels_list:{toolset:'tunnels',readOnly:true},
  cf_tunnel_create:{toolset:'tunnels',readOnly:false,revealSecret:['token']},
  cf_tunnel_delete:{toolset:'tunnels',readOnly:false,destructive:true,idempotent:true},
  cf_graphql:{toolset:'core',readOnly:false},
  cf_pools_list:{toolset:'loadbalancers',readOnly:true},
  cf_load_balancers_list:{toolset:'loadbalancers',readOnly:true},
  cf_load_balancer_get:{toolset:'loadbalancers',readOnly:true},
  cf_load_balancer_create:{toolset:'loadbalancers',readOnly:false},
  cf_load_balancer_delete:{toolset:'loadbalancers',readOnly:false,destructive:true,idempotent:true},
  cf_ssl_certificate_packs_list:{toolset:'ssl',readOnly:true},
  cf_email_routing_rules_list:{toolset:'emailrouting',readOnly:true},
  cf_email_routing_rule_create:{toolset:'emailrouting',readOnly:false},
  cf_email_routing_rule_delete:{toolset:'emailrouting',readOnly:false,destructive:true,idempotent:true},
  cf_turnstile_widgets_list:{toolset:'turnstile',readOnly:true},
  cf_turnstile_widget_get:{toolset:'turnstile',readOnly:true,revealSecret:['secret'],lockdownExclude:true},
  cf_turnstile_widget_create:{toolset:'turnstile',readOnly:false,revealSecret:['secret']},
  cf_turnstile_widget_delete:{toolset:'turnstile',readOnly:false,destructive:true,idempotent:true},
  cf_worker_subdomain_get:{toolset:'workers',readOnly:true},
  cf_worker_schedules_get:{toolset:'workers',readOnly:true},
  cf_worker_schedules_update:{toolset:'workers',readOnly:false,destructive:true,idempotent:true},
  cf_zone_create:{toolset:'zones',readOnly:false},
  cf_zone_delete:{toolset:'zones',readOnly:false,destructive:true,idempotent:true},
  cf_dns_record_get:{toolset:'dns',readOnly:true},
  cf_dns_export:{toolset:'dns',readOnly:true},
  cf_waf_entrypoint_get:{toolset:'rulesets',readOnly:true},
  cf_cache_ruleset_get:{toolset:'rulesets',readOnly:true},
  cf_worker_subdomain_update:{toolset:'workers',readOnly:false,destructive:true,idempotent:true},
  cf_durable_objects_list:{toolset:'workers',readOnly:true},
  cf_account_members_list:{toolset:'accounts',readOnly:true},
  cf_account_roles_list:{toolset:'accounts',readOnly:true},
  cf_account_subscription_get:{toolset:'accounts',readOnly:true},
  cf_account_audit_logs_list:{toolset:'accounts',readOnly:true},
  cf_user_tokens_list:{toolset:'accounts',readOnly:true},
  cf_user_token_verify:{toolset:'accounts',readOnly:true},
};
function parseList(v){ return v?String(v).split(',').map(s=>s.trim()).filter(Boolean):[]; }
const config={
  requestedToolsets:parseList(process.env.CLOUDFLARE_TOOLSETS),
  excludeTools:parseList(process.env.CLOUDFLARE_EXCLUDE_TOOLS),
  readOnlyMode:isReadOnly(),
  lockdown:isLockdown(),
};
function decorate(tool){
  const m=META[tool.name];
  if(!m) throw new Error(`工具 ${tool.name} 缺少 META 元数据`);
  const readOnly=m.readOnly===true;
  return {...tool,toolset:m.toolset,readOnly,destructive:m.destructive===true,
    revealSecret:Array.isArray(m.revealSecret)?m.revealSecret:null,
    lockdownExclude:m.lockdownExclude===true,
    annotations:{readOnlyHint:readOnly,destructiveHint:m.destructive===true,
      idempotentHint:readOnly||m.idempotent===true,openWorldHint:true}};
}
const all=raw.map(decorate);
const seen=new Set();
for(const t of all){
  if(!t.name||typeof t.handler!=='function'||!t.inputSchema) throw new Error(`工具定义非法：${t.name}`);
  if(seen.has(t.name)) throw new Error(`重复的工具名：${t.name}`);
  seen.add(t.name);
}
for(const name of Object.keys(META)) if(!seen.has(name)) throw new Error(`META 中有未实现的工具：${name}`);
const excludeSet=new Set(config.excludeTools);
const enabled=all.filter(t=>{
  if(excludeSet.has(t.name)) return false;
  if(config.requestedToolsets.length&&!config.requestedToolsets.includes(t.toolset)) return false;
  if(config.readOnlyMode&&!t.readOnly) return false;
  if(config.lockdown&&t.lockdownExclude) return false;
  return true;
});
module.exports=enabled;
module.exports.all=all;
module.exports.config=config;
module.exports.getTool=n=>all.find(t=>t.name===n)||null;
module.exports.toolsets=()=>[...new Set(all.map(t=>t.toolset))].sort();
