'use strict';
const assert=require('node:assert');
const {safeApiPath,safeId,safeKey,redact}=require('../lib/security');
const {encryptRecord,decryptRecord}=require('../lib/auth');
process.env.CLOUDFLARE_CONNECTOR_DIR=require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'cf-sec-'));
// cf_api 路径校验
assert.strictEqual(safeApiPath('/zones'),'/zones');
assert.strictEqual(safeApiPath('zones?name=x'),'/zones?name=x');
for(const bad of ['https://evil.com/x','//evil.com/x','/zones/../accounts','/zones\\..\\x','/zones/\nx','javascript:alert(1)'])
  assert.throws(()=>safeApiPath(bad),undefined,`应拒绝 ${bad}`);
// ID 校验
assert.strictEqual(safeId('abc123'),'abc123');
for(const bad of ['../etc','a/b','a b','..','']) assert.throws(()=>safeId(bad));
assert.strictEqual(safeKey('dir/file.txt'),'dir/file.txt');
assert.throws(()=>safeKey('a/../b'));
// 脱敏
const red=redact({token:'abc',nested:{secret:'xyz',name:'keep'},list:[{password:'p'}]});
assert.strictEqual(red.token,'***redacted***');
assert.strictEqual(red.nested.secret,'***redacted***');
assert.strictEqual(red.nested.name,'keep');
assert.strictEqual(red.list[0].password,'***redacted***');
// revealSecret 仅顶层放行，嵌套同名字段仍脱敏；其他 secret 字段不受白名单影响
const rev=redact({token:'tok',secret:'sec',nested:{token:'inner'}},{revealSecret:['token']});
assert.strictEqual(rev.token,'tok');
assert.strictEqual(rev.secret,'***redacted***');
assert.strictEqual(rev.nested.token,'***redacted***');
// value 默认不抹（KV/DNS/设置值），redactValue 开启时才抹（cf_api tokens 路径）
assert.strictEqual(redact({value:'world'}).value,'world');
assert.strictEqual(redact({result:{value:'new-token'}},{redactValue:true}).result.value,'***redacted***');
// 加密往返且密文不含明文
const blob=encryptRecord({token:'super-secret-token'});
assert(!JSON.stringify(blob).includes('super-secret-token'));
assert.strictEqual(decryptRecord(blob).token,'super-secret-token');
// apiBase host 锁定
delete process.env.CLOUDFLARE_API_BASE;
assert.strictEqual(require('../lib/config').apiBase(),'https://api.cloudflare.com/client/v4');
process.env.CLOUDFLARE_API_BASE='https://evil.example.com/client/v4';
assert.throws(()=>require('../lib/config').apiBase());
delete process.env.CLOUDFLARE_API_BASE;
console.log('security ok: path/id/key validation, redact, AES-GCM, host lock');
