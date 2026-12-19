'use strict';
const assert=require('node:assert');
const fs=require('node:fs'); const os=require('node:os'); const path=require('node:path');
const {spawn}=require('node:child_process');
const {startMock}=require('./mock');
async function run(extraEnv){
  const mock=await startMock();
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'cf-lock-'));
  const env={...process.env,CLOUDFLARE_API_BASE:mock.base,CLOUDFLARE_CONNECTOR_DIR:dataDir,
    CLOUDFLARE_API_TOKEN:'mock-token-123',...extraEnv};
  const child=spawn(process.execPath,[path.join(__dirname,'..','index.js')],{env,stdio:['pipe','pipe','pipe']});
  let buf=''; const pending=new Map(); let seq=0;
  child.stdout.on('data',d=>{ buf+=d; let i; while((i=buf.indexOf('\n'))>=0){ const line=buf.slice(0,i); buf=buf.slice(i+1);
    if(!line.trim()) continue; const m=JSON.parse(line); const p=pending.get(m.id); if(p){pending.delete(m.id);p(m);} } });
  const rpc=(method,params)=>new Promise(r=>{ const id=++seq; pending.set(id,r);
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n'); });
  const list=await rpc('tools/list');
  const names=list.result.tools.map(t=>t.name);
  const call=async(name,args={})=>(await rpc('tools/call',{name,arguments:args})).result;
  const out={names,call,mock};
  out.close=()=>{ child.kill(); mock.server.close(); };
  return out;
}
(async()=>{
  // Lockdown：只暴露只读工具，写工具不可见，cf_api 写方法被拒
  let s=await run({CLOUDFLARE_LOCKDOWN:'1'});
  assert(s.names.includes('cf_list_zones'));
  assert(!s.names.includes('cf_dns_create'),'Lockdown 不应暴露写工具');
  assert(!s.names.includes('cf_login_token'),'Lockdown 不应暴露登录工具');
  assert(!s.names.includes('cf_api'),'Lockdown 不应暴露 cf_api（非只读）');
  let r=await s.call('cf_list_zones'); assert.strictEqual(r.isError,false);
  // 全量断言：Lockdown 暴露集 == 只读集 - lockdownExclude 集
  const expected=require('../lib/tools').all
    .filter(t=>t.readOnly&&!t.lockdownExclude).map(t=>t.name).sort();
  assert.deepStrictEqual([...s.names].sort(),expected,'Lockdown 暴露集应为只读集减排除标记');
  assert(!s.names.includes('cf_turnstile_widget_get'),'Lockdown 不应暴露返回 secret 的 turnstile get');
  assert(!s.names.includes('cf_graphql'),'Lockdown 下 cf_graphql 不可用（非只读）');
  r=await s.call('cf_turnstile_widget_get',{sitekey:'sk1'});
  assert.strictEqual(r.isError,true,'Lockdown 调用层应拦截 turnstile get');
  assert(!JSON.stringify(r).includes('sec1'),'Lockdown 不得泄漏 turnstile secret');
  s.close();
  // 工具集过滤
  s=await run({CLOUDFLARE_TOOLSETS:'dns,zones'});
  assert(s.names.every(n=>n.startsWith('cf_dns')||n.includes('zone')));
  assert(!s.names.includes('cf_workers_list'));
  s.close();
  // 排除工具
  s=await run({CLOUDFLARE_EXCLUDE_TOOLS:'cf_api,cf_dns_delete'});
  assert(!s.names.includes('cf_api')&&!s.names.includes('cf_dns_delete'));
  assert.strictEqual(s.names.length,101);
  s.close();
  console.log('lockdown ok: full read-only set minus lockdownExclude, secret tool blocked, toolsets, exclude');
})().catch(e=>{ console.error(e); process.exit(1); });
