'use strict';
const assert=require('node:assert');
const fs=require('node:fs'); const os=require('node:os'); const path=require('node:path');
const {spawn}=require('node:child_process');
const {startMock}=require('./mock');
(async()=>{
  const mock=await startMock();
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'cf-conn-'));
  const env={...process.env,CLOUDFLARE_API_BASE:mock.base,CLOUDFLARE_CONNECTOR_DIR:dataDir};
  delete env.CLOUDFLARE_API_TOKEN;
  const child=spawn(process.execPath,[path.join(__dirname,'..','index.js')],{env,stdio:['pipe','pipe','pipe']});
  let buf=''; const pending=new Map(); let seq=0;
  child.stdout.on('data',d=>{ buf+=d; let i; while((i=buf.indexOf('\n'))>=0){ const line=buf.slice(0,i); buf=buf.slice(i+1);
    if(!line.trim()) continue; const msg=JSON.parse(line); const p=pending.get(msg.id); if(p){pending.delete(msg.id);p(msg);} } });
  const rpc=(method,params)=>new Promise(r=>{ const id=++seq; pending.set(id,r);
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n'); });
  const call=async(name,args={})=>{ const r=await rpc('tools/call',{name,arguments:args});
    assert(!r.error,JSON.stringify(r.error)); return r.result; };
  const text=r=>r.content[0].text;

  const init=await rpc('initialize',{protocolVersion:'2025-06-18'});
  assert.strictEqual(init.result.serverInfo.name,'cloudflare-mcp-connector');
  const list=await rpc('tools/list');
  assert.strictEqual(list.result.tools.length,103,'工具总数应为 103');
  for(const t of list.result.tools){
    for(const h of ['readOnlyHint','destructiveHint','idempotentHint','openWorldHint'])
      assert.strictEqual(typeof t.annotations[h],'boolean',`${t.name} 缺 ${h}`);
    if(t.annotations.readOnlyHint) assert.strictEqual(t.annotations.idempotentHint,true);
  }
  const ann=Object.fromEntries(list.result.tools.map(t=>[t.name,t.annotations]));
  for(const n of ['cf_ruleset_update','cf_worker_subdomain_update','cf_worker_schedules_update'])
    assert.strictEqual(ann[n].destructiveHint,true,`${n} 应标 destructive`);
  assert.strictEqual(ann.cf_pages_deployment_retry.idempotentHint,false,'retry 每次生成新部署，不幂等');
  assert.strictEqual(ann.cf_graphql.readOnlyHint,false,'cf_graphql 保守标非只读');
  // 未登录状态
  let r=await call('cf_status'); assert.strictEqual(JSON.parse(text(r)).logged_in,false);
  r=await call('cf_list_zones'); assert.strictEqual(r.isError,true,'未登录应报错');
  // 登录（mock token）
  r=await call('cf_login_token',{token:'mock-token-123'});
  assert.strictEqual(JSON.parse(text(r)).status,'success');
  assert(!text(r).includes('mock-token-123'),'登录结果不得回显 token');
  const authRaw=fs.readFileSync(path.join(dataDir,'auth.json'),'utf8');
  assert(!authRaw.includes('mock-token-123'),'auth.json 不得含明文 token');
  r=await call('cf_status',{verify:true});
  const st=JSON.parse(text(r)); assert.strictEqual(st.logged_in,true); assert.strictEqual(st.token_valid,true);
  assert.strictEqual(st.default_account_id,'acc123');
  // 各域工具
  r=await call('cf_list_zones'); assert(text(r).includes('example.com'));
  r=await call('cf_dns_list',{zone_id:'zone123'}); assert(text(r).includes('1.2.3.4'));
  r=await call('cf_dns_create',{zone_id:'zone123',type:'TXT',name:'_x',content:'v=1'}); assert(text(r).includes('rec2'));
  r=await call('cf_dns_delete',{zone_id:'zone123',record_id:'rec1'}); assert.strictEqual(JSON.parse(text(r)).deleted,true);
  r=await call('cf_zone_settings_update',{zone_id:'zone123',setting:'always_use_https',value:'on'});
  assert.strictEqual(JSON.parse(text(r)).value,'on');
  r=await call('cf_workers_list'); assert(text(r).includes('my-worker'));
  r=await call('cf_worker_deploy',{script_name:'my-worker',script:'export default{fetch(){return new Response("hi")}}'});
  assert.strictEqual(JSON.parse(text(r)).deployed,true);
  const deployCall=mock.calls.find(c=>c.method==='PUT'&&c.path.endsWith('/workers/scripts/my-worker'));
  assert(deployCall.contentType.includes('multipart/form-data'),'Worker 部署应 multipart');
  assert(deployCall.body.includes('main_module'),'metadata 应含 main_module');
  r=await call('cf_worker_secrets_list',{script_name:'my-worker'});
  assert(text(r).includes('API_KEY'));
  r=await call('cf_pages_list'); assert(text(r).includes('site.pages.dev'));
  r=await call('cf_pages_env_vars_get',{project_name:'site'});
  assert(!text(r).includes('should-not-leak'),'secret env var 不得回显');
  assert(text(r).includes('hello'));
  r=await call('cf_kv_get',{namespace_id:'ns1',key:'hello'}); assert.strictEqual(JSON.parse(text(r)).value,'world');
  r=await call('cf_kv_put',{namespace_id:'ns1',key:'k2',value:'v2'}); assert.strictEqual(JSON.parse(text(r)).status,'success');
  r=await call('cf_r2_buckets_list'); assert(text(r).includes('my-bucket'));
  r=await call('cf_r2_object_get',{bucket:'my-bucket',key:'a.txt'}); assert.strictEqual(JSON.parse(text(r)).content,'hello');
  r=await call('cf_r2_object_put',{bucket:'my-bucket',key:'b.txt',content:'data'}); assert.strictEqual(JSON.parse(text(r)).status,'success');
  // 新增补齐工具
  r=await call('cf_zone_purge_cache',{zone_id:'zone123',purge_everything:true}); assert.strictEqual(JSON.parse(text(r)).id,'purge1');
  r=await call('cf_dns_batch',{zone_id:'zone123',posts:[{type:'TXT',name:'_b',content:'x'}]}); assert(text(r).includes('rec9'));
  r=await call('cf_r2_objects_delete',{bucket:'my-bucket',keys:['a.txt','b.txt']}); assert.strictEqual(JSON.parse(text(r)).count,2);
  r=await call('cf_pages_project_create',{name:'newsite'}); assert(text(r).includes('newsite'));
  r=await call('cf_pages_project_delete',{project_name:'site'}); assert.strictEqual(JSON.parse(text(r)).deleted,true);
  r=await call('cf_pages_deployment_retry',{project_name:'site',deployment_id:'dep1'}); assert(text(r).includes('dep2'));
  r=await call('cf_pages_deployment_delete',{project_name:'site',deployment_id:'dep2'}); assert.strictEqual(JSON.parse(text(r)).deleted,true);
  // 第二批补齐：D1 / PageRules / Rulesets / Queues / Tunnels
  r=await call('cf_d1_databases_list'); assert(text(r).includes('mydb'));
  r=await call('cf_d1_database_get',{database_id:'db1'}); assert(text(r).includes('db1'));
  r=await call('cf_d1_database_create',{name:'newdb'}); assert(text(r).includes('newdb'));
  r=await call('cf_d1_query',{database_id:'db1',sql:'select 1'}); assert(text(r).includes('results'));
  r=await call('cf_d1_database_delete',{database_id:'db2'}); assert.strictEqual(JSON.parse(text(r)).deleted,true);
  r=await call('cf_page_rules_list',{zone_id:'zone123'}); assert(text(r).includes('pr1'));
  r=await call('cf_page_rule_create',{zone_id:'zone123',targets:[{target:'url',constraint:{operator:'matches',value:'example.com/*'}}],actions:[{id:'always_use_https'}]}); assert(text(r).includes('pr2'));
  r=await call('cf_page_rule_delete',{zone_id:'zone123',rule_id:'pr2'}); assert.strictEqual(JSON.parse(text(r)).deleted,true);
  r=await call('cf_rulesets_list',{zone_id:'zone123'}); assert(text(r).includes('rs1'));
  r=await call('cf_ruleset_get',{zone_id:'zone123',ruleset_id:'rs1'}); assert(text(r).includes('r1'));
  r=await call('cf_ruleset_update',{zone_id:'zone123',ruleset_id:'rs1',rules:[{id:'r2'}]}); assert(text(r).includes('r2'));
  r=await call('cf_queues_list'); assert(text(r).includes('myq'));
  r=await call('cf_queue_create',{queue_name:'newq'}); assert(text(r).includes('newq'));
  r=await call('cf_queue_delete',{queue_id:'q2'}); assert.strictEqual(JSON.parse(text(r)).deleted,true);
  r=await call('cf_tunnels_list'); assert(text(r).includes('mytunnel'));
  r=await call('cf_tunnel_create',{name:'newtunnel'}); assert(text(r).includes('newtunnel'));
  assert.strictEqual(JSON.parse(text(r)).token,'tok','tunnel token 应放行（revealSecret 白名单）');
  r=await call('cf_tunnel_delete',{tunnel_id:'t2'}); assert.strictEqual(JSON.parse(text(r)).deleted,true);
  // 第三批：LoadBalancer / SSL / EmailRouting / Turnstile / WorkersCron / GraphQL
  r=await call('cf_pools_list'); assert(text(r).includes('my-pool'));
  r=await call('cf_load_balancers_list',{zone_id:'zone123'}); assert(text(r).includes('lb1'));
  r=await call('cf_load_balancer_get',{zone_id:'zone123',load_balancer_id:'lb1'}); assert(text(r).includes('lb.example.com'));
  r=await call('cf_load_balancer_create',{zone_id:'zone123',name:'lb2.example.com',fallback_pool:'pool1',default_pools:['pool1']}); assert(text(r).includes('lb2'));
  r=await call('cf_load_balancer_delete',{zone_id:'zone123',load_balancer_id:'lb2'}); assert.strictEqual(JSON.parse(text(r)).deleted,true);
  r=await call('cf_ssl_certificate_packs_list',{zone_id:'zone123'}); assert(text(r).includes('cp1'));
  r=await call('cf_email_routing_rules_list',{zone_id:'zone123'}); assert(text(r).includes('er1'));
  r=await call('cf_email_routing_rule_create',{zone_id:'zone123',matchers:[{type:'literal',field:'to',value:'a@x'}],actions:[{type:'forward',value:['b@y']}]}); assert(text(r).includes('er2'));
  r=await call('cf_email_routing_rule_delete',{zone_id:'zone123',rule_id:'er2'}); assert.strictEqual(JSON.parse(text(r)).deleted,true);
  r=await call('cf_turnstile_widgets_list'); assert(text(r).includes('w1'));
  r=await call('cf_turnstile_widget_get',{sitekey:'sk1'}); assert(text(r).includes('sk1'));
  assert.strictEqual(JSON.parse(text(r)).secret,'sec1','turnstile secret 应放行（revealSecret 白名单）');
  r=await call('cf_turnstile_widget_create',{name:'w2',domains:['example.com']}); assert(text(r).includes('sk2'));
  assert.strictEqual(JSON.parse(text(r)).secret,'sec2','turnstile create secret 应放行');
  r=await call('cf_turnstile_widget_delete',{sitekey:'sk2'}); assert.strictEqual(JSON.parse(text(r)).deleted,true);
  r=await call('cf_worker_subdomain_get'); assert(text(r).includes('mysub'));
  r=await call('cf_worker_schedules_get',{script_name:'my-worker'}); assert(text(r).includes('cron'));
  r=await call('cf_worker_schedules_update',{script_name:'my-worker',schedules:[{cron:'0 * * * *'}]}); assert(text(r).includes('cron'));
  r=await call('cf_graphql',{query:'{viewer{email}}'}); assert(text(r).includes('viewer'));
  // 第四批：Zone lifecycle / Account admin / DNS export / Rulesets entry / Workers
  r=await call('cf_zone_create',{name:'newzone.com',jump_start:false}); assert(text(r).includes('zone999'));
  r=await call('cf_zone_delete',{zone_id:'zone999'}); assert.strictEqual(JSON.parse(text(r)).deleted,true);
  r=await call('cf_dns_record_get',{zone_id:'zone123',record_id:'rec1'}); assert(text(r).includes('1.2.3.4'));
  r=await call('cf_dns_export',{zone_id:'zone123'}); assert(text(r).includes('IN A'));
  r=await call('cf_waf_entrypoint_get',{zone_id:'zone123'}); assert(text(r).includes('waf1'));
  r=await call('cf_cache_ruleset_get',{zone_id:'zone123'}); assert(text(r).includes('cache1'));
  r=await call('cf_worker_subdomain_update',{subdomain:'newsub'}); assert(text(r).includes('newsub'));
  r=await call('cf_durable_objects_list'); assert(text(r).includes('do1'));
  r=await call('cf_account_members_list'); assert(text(r).includes('m1'));
  r=await call('cf_account_roles_list'); assert(text(r).includes('role1'));
  r=await call('cf_account_subscription_get'); assert(text(r).includes('sub1'));
  r=await call('cf_account_audit_logs_list'); assert(!r.isError);
  r=await call('cf_user_tokens_list'); assert(text(r).includes('tok1'));
  r=await call('cf_user_token_verify'); assert(text(r).includes('active'));
  // Pages Direct Upload 部署
  r=await call('cf_pages_deploy',{project_name:'site',branch:'production',files:{'index.html':'<h1>hi</h1>','assets/app.js':'console.log(1)'}}); assert(text(r).includes('dep3'));
  // 省略 branch 时应查项目 production_branch（mock 为 main）
  r=await call('cf_pages_deploy',{project_name:'site',files:[{path:'index.html',content:'<h1>hi</h1>'}]}); assert(text(r).includes('dep3'));
  const depCalls=mock.calls.filter(c=>c.method==='POST'&&c.path.endsWith('/pages/projects/site/deployments'));
  assert(depCalls[depCalls.length-1].body.includes('name="branch"')&&depCalls[depCalls.length-1].body.includes('main'),'省略 branch 应使用 production_branch=main');
  // 路径校验：.. 段 / 反斜杠 / 空路径 / 重复路径
  for(const bad of [[{path:'../evil.txt',content:'x'}],[{path:'a\\b.txt',content:'x'}],[{path:'',content:'x'}],[{path:'a.txt',content:'1'},{path:'/a.txt',content:'2'}]]){
    r=await call('cf_pages_deploy',{project_name:'site',files:bad}); assert.strictEqual(r.isError,true,'非法路径应报错: '+JSON.stringify(bad));
  }
  // 超限：文件数 >2000
  const many={}; for(let i=0;i<2001;i++) many['f'+i+'.txt']='x';
  r=await call('cf_pages_deploy',{project_name:'site',files:many}); assert.strictEqual(r.isError,true); assert(text(r).includes('2000'));
  // 超限：总大小 >100MB（直接调 handler，避免 100MB 走 RPC）
  const deployTool=require('../lib/tools/pages').find(t=>t.name==='cf_pages_deploy');
  await assert.rejects(()=>deployTool.handler({project_name:'site',files:{'big.bin':'x'.repeat(100*1024*1024+1)}},{}),/100MB/);
  // cf_api 逃生口 + 错误信封
  r=await call('cf_api',{path:'/zones'}); assert(text(r).includes('example.com'));
  r=await call('cf_api',{method:'POST',path:'/user/tokens',body:{name:'new'}});
  assert(!text(r).includes('new-token-secret-value'),'cf_api tokens 路径的 value 明文必须脱敏');
  assert(text(r).includes('***redacted***'));
  r=await call('cf_api',{path:'/fail'}); assert.strictEqual(r.isError,true); assert(text(r).includes('1000'));
  // 所有请求带 Bearer 且只打 mock host
  assert(mock.calls.every(c=>c.auth==='Bearer mock-token-123'),'请求应带 Bearer token');
  // 登出
  r=await call('cf_logout'); assert.strictEqual(JSON.parse(text(r)).status,'logged_out');
  assert(!fs.existsSync(path.join(dataDir,'auth.json')));
  child.kill(); mock.server.close();
  console.log('e2e ok: 103 tools across dns/workers/pages(+direct upload)/kv/r2/d1/pagerules/rulesets/queues/tunnels/loadbalancers/ssl/emailrouting/turnstile/accountadmin/graphql');
})().catch(e=>{ console.error(e); process.exit(1); });
