'use strict';
// OAuth PKCE 流程测试：mock token/revoke 端点 + 本地回调
const assert=require('node:assert');
const http=require('node:http');
const fs=require('node:fs'); const os=require('node:os'); const path=require('node:path');
const crypto=require('node:crypto');

const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'cf-oauth-'));
process.env.CLOUDFLARE_CONNECTOR_DIR=dataDir;
delete process.env.CLOUDFLARE_API_TOKEN;

const tokenCalls=[];
let refreshCount=0;
const mock=http.createServer((req,res)=>{
  let raw=''; req.on('data',c=>raw+=c); req.on('end',()=>{
    const params=Object.fromEntries(new URLSearchParams(raw));
    tokenCalls.push({path:req.url,params});
    const send=(o,s=200)=>{res.writeHead(s,{'Content-Type':'application/json'});res.end(JSON.stringify(o));};
    if(req.url==='/oauth2/token'){
      if(params.grant_type==='authorization_code'){
        assert.strictEqual(params.code,'mock-code');
        assert.strictEqual(params.redirect_uri,'http://127.0.0.1:8787/callback');
        assert(params.code_verifier&&params.code_verifier.length>=43,'应带 PKCE verifier');
        return send({access_token:'oauth-access-1',refresh_token:'oauth-refresh-1',expires_in:57600,scope:'zone.read dns.write offline_access',token_type:'bearer'});
      }
      if(params.grant_type==='refresh_token'){
        refreshCount++;
        assert.strictEqual(params.refresh_token,'oauth-refresh-1');
        return send({access_token:'oauth-access-2',refresh_token:'oauth-refresh-2',expires_in:57600,token_type:'bearer'});
      }
      return send({error:'unsupported_grant_type'},400);
    }
    if(req.url==='/oauth2/revoke') return send({});
    return send({error:'not_found'},404);
  });
});

(async()=>{
  await new Promise(r=>mock.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${mock.address().port}`;
  process.env.CLOUDFLARE_OAUTH_TOKEN_URL=`${base}/oauth2/token`;
  process.env.CLOUDFLARE_OAUTH_REVOKE_URL=`${base}/oauth2/revoke`;
  process.env.CLOUDFLARE_OAUTH_AUTH_URL='https://dash.cloudflare.com/oauth2/auth';
  const oauth=require('../lib/oauth');
  const {saveAuth,loadAuth}=require('../lib/auth');

  // PKCE 生成
  const {verifier,challenge}=oauth.createPkce();
  const expect=crypto.createHash('sha256').update(verifier).digest('base64')
    .replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  assert.strictEqual(challenge,expect,'S256 challenge 应为 verifier 的 sha256 base64url');
  assert(/^[A-Za-z0-9\-_]+$/.test(verifier));

  // 授权 URL
  const url=new URL(oauth.buildAuthUrl({state:'st1',challenge}));
  assert.strictEqual(url.searchParams.get('response_type'),'code');
  assert.strictEqual(url.searchParams.get('client_id'),oauth.DEFAULT_CLIENT_ID);
  assert.strictEqual(url.searchParams.get('code_challenge_method'),'S256');
  assert(url.searchParams.get('scope').includes('offline_access'));
  assert(url.searchParams.get('scope').includes('dns.write'));
  const scopeList=url.searchParams.get('scope').split(' ');
  assert.strictEqual(scopeList.length,54,'默认 scope 应为 53 required + offline_access');
  assert.strictEqual(new Set(scopeList).size,54,'scope 不得重复');
  for(const s of ['cache.purge','d1.write','argotunnel.write','challenge-widgets.write','account-settings.read'])
    assert(scopeList.includes(s),`默认 scope 应含 ${s}`);
  for(const s of ['cache-rules.read','billing.read','api-tokens.read'])
    assert(!scopeList.includes(s),`未注册 scope 不得加入默认列表：${s}`);

  // 完整回调换 token（模拟浏览器跳转回 127.0.0.1:8787）
  const tokens=await oauth.startOAuthFlow({timeoutMs:10000,openBrowser:authUrl=>{
    const u=new URL(authUrl);
    const cb=`http://127.0.0.1:8787/callback?code=mock-code&state=${u.searchParams.get('state')}`;
    setTimeout(()=>fetch(cb).then(r=>r.text()),50);
  }});
  assert.strictEqual(tokens.access_token,'oauth-access-1');
  assert.strictEqual(tokens.refresh_token,'oauth-refresh-1');

  // state 不匹配拒绝
  await assert.rejects(oauth.startOAuthFlow({timeoutMs:10000,openBrowser:()=>{
    setTimeout(()=>fetch('http://127.0.0.1:8787/callback?code=mock-code&state=wrong-state').then(r=>r.text()),50);
  }}),/state 不匹配/);

  // 过期自动刷新并回写
  saveAuth(oauth.recordFromTokens(
    {access_token:'oauth-access-1',refresh_token:'oauth-refresh-1',expires_in:-10,scope:'zone.read'},
    {accountId:'acc123',accounts:[{id:'acc123',name:'Test'}]}));
  const fresh=await oauth.ensureFreshAuth();
  assert.strictEqual(fresh.token,'oauth-access-2');
  assert.strictEqual(fresh.refreshToken,'oauth-refresh-2');
  assert.strictEqual(loadAuth().token,'oauth-access-2','刷新后应回写加密 config');
  assert(!fs.readFileSync(path.join(dataDir,'auth.json'),'utf8').includes('oauth-access-2'),'auth.json 不得含明文');
  // 未过期不刷新
  await oauth.ensureFreshAuth();
  assert.strictEqual(refreshCount,1,'未过期不应重复刷新');

  // revoke
  assert.strictEqual(await oauth.revokeAuth(loadAuth()),true);
  const revokeCall=tokenCalls.find(c=>c.path==='/oauth2/revoke');
  assert.strictEqual(revokeCall.params.token,'oauth-refresh-2');
  assert.strictEqual(revokeCall.params.token_type_hint,'refresh_token');

  mock.close();
  console.log('oauth ok: PKCE, callback exchange, state reject, auto-refresh, revoke');
})().catch(e=>{ console.error(e); process.exit(1); });
