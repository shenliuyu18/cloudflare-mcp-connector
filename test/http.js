'use strict';
const assert=require('node:assert');
const fs=require('node:fs'); const os=require('node:os'); const path=require('node:path');
const {spawn}=require('node:child_process');
const {startMock}=require('./mock');
(async()=>{
  const mock=await startMock();
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'cf-conn-http-'));
  const port=18789;
  const env={...process.env,CLOUDFLARE_API_BASE:mock.base,CLOUDFLARE_CONNECTOR_DIR:dataDir,
    CLOUDFLARE_MCP_TRANSPORT:'http',CLOUDFLARE_MCP_HTTP_PORT:String(port),CLOUDFLARE_MCP_HTTP_TOKEN:'test-http-token',
    CLOUDFLARE_API_TOKEN:'mock-token-123'};
  const child=spawn(process.execPath,[path.join(__dirname,'..','index.js')],{env,stdio:['ignore','pipe','pipe']});
  const base=`http://127.0.0.1:${port}`;
  for(let i=0;i<50;i++){ try{ const r=await fetch(base+'/health',{headers:{Authorization:'Bearer test-http-token'}}); if(r.ok) break; }catch{} await new Promise(r=>setTimeout(r,100)); }
  // 无 token 401
  let r=await fetch(base+'/health'); assert.strictEqual(r.status,401);
  r=await fetch(base+'/health',{headers:{Authorization:'Bearer wrong'}}); assert.strictEqual(r.status,401);
  // 恶意 Origin 403
  r=await fetch(base+'/health',{headers:{Authorization:'Bearer test-http-token',Origin:'https://evil.example.com'}});
  assert.strictEqual(r.status,403);
  // 正常 initialize + tools/call
  r=await fetch(base+'/mcp',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer test-http-token'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18'}})});
  assert.strictEqual(r.status,200);
  assert(r.headers.get('mcp-session-id'),'应返回 session id');
  const init=await r.json(); assert.strictEqual(init.result.serverInfo.name,'cloudflare-mcp-connector');
  r=await fetch(base+'/mcp',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer test-http-token'},
    body:JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'cf_list_zones',arguments:{}}})});
  const callRes=await r.json(); assert(callRes.result.content[0].text.includes('example.com'));
  // SSE 建流
  const ac=new AbortController();
  r=await fetch(base+'/sse',{headers:{Authorization:'Bearer test-http-token'},signal:ac.signal});
  assert.strictEqual(r.status,200);
  const reader=r.body.getReader(); const chunk=await reader.read();
  assert(new TextDecoder().decode(chunk.value).includes('/messages?sessionId='));
  ac.abort();
  child.kill(); mock.server.close();
  console.log('http ok: 401/403, /mcp, /sse, session');
})().catch(e=>{ console.error(e); process.exit(1); });
