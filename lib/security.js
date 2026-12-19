'use strict';
const {UserError}=require('./util');
function enc(v){ return encodeURIComponent(String(v)); }
// CF 资源 ID：32 位 hex 为主，也兼容 UUID 与脚本名等；拒绝路径分隔与控制字符
function safeId(value,label='id'){
  const s=String(value||'').trim();
  if(!s||s.length>200||/[\/\\\s\x00-\x1f\x7f]/.test(s)||s==='..'||s==='.') throw new UserError(`参数 "${label}" 不合法`);
  return s;
}
function safeName(value,label='name'){
  const s=String(value||'').trim();
  if(!s||s.length>255||/[\x00-\x1f\x7f]/.test(s)) throw new UserError(`参数 "${label}" 不合法`);
  return s;
}
// 对象 key / KV key：允许斜杠分层，但禁 .. 段与控制字符
function safeKey(value,label='key'){
  const s=String(value||'');
  if(!s||s.length>1024||/[\x00-\x1f\x7f]/.test(s)||s.split('/').includes('..')) throw new UserError(`参数 "${label}" 不合法`);
  return s;
}
// cf_api 路径：必须相对路径，禁绝对 URL、协议相对、..、反斜杠、换行
function safeApiPath(value){
  let s=String(value||'').trim();
  if(/^[a-z][a-z0-9+.-]*:/i.test(s)) throw new UserError('cf_api path 必须是相对路径，不得带协议');
  if(!s.startsWith('/')) s='/'+s;
  if(/^\/\//.test(s)||/^[a-z][a-z0-9+.-]*:/i.test(s)||s.includes('\\')||/[\x00-\x20\x7f]/.test(s)) throw new UserError('cf_api path 必须是 api.cloudflare.com 下的相对路径，如 /zones');
  const [pathname]=s.split('?');
  if(pathname.split('/').some(seg=>{ try{return decodeURIComponent(seg)==='..';}catch{return seg==='..';} })) throw new UserError('cf_api path 不得包含 ..');
  return s;
}
const SECRET_KEY=/^(token|api_token|secret|password|client_secret|access_token|refresh_token|authorization)$/i;
// 输出脱敏：递归抹掉疑似密钥字段。
// opts.revealSecret: 字段名数组，仅顶层放行（tunnel token / turnstile secret 这类
//   工具明确要返回给用户配置的凭证，由 META 标记，见 lib/tools/index.js）；
//   嵌套同名字段仍脱敏，避免白名单工具顺带泄漏其他 secret。
// opts.redactValue: 额外抹 value 字段。value 太通用（KV 值、DNS/Zone 设置值、
//   Page Rule 约束值都是 value），全局抹会误伤普通工具；仅 cf_api 调用 tokens
//   路径（创建 API token 返回 result.value 明文）时由调用方开启。
function redact(value,opts={},depth=0){
  if(depth>8||value===null||typeof value!=='object') return value;
  if(Array.isArray(value)) return value.map(v=>redact(v,opts,depth+1));
  const reveal=depth===0&&Array.isArray(opts.revealSecret)
    ?new Set(opts.revealSecret.map(k=>String(k).toLowerCase())):null;
  const out={};
  for(const [k,v] of Object.entries(value)){
    const secretField=SECRET_KEY.test(k)||(opts.redactValue&&/^value$/i.test(k));
    if(secretField&&typeof v==='string'&&v&&!(reveal&&reveal.has(k.toLowerCase()))) out[k]='***redacted***';
    else out[k]=redact(v,opts,depth+1);
  }
  return out;
}
function isLockdown(){ return ['1','true','yes','on'].includes(String(process.env.CLOUDFLARE_LOCKDOWN||'').trim().toLowerCase()); }
function isReadOnly(){ return isLockdown()||['1','true','yes','on'].includes(String(process.env.CLOUDFLARE_READ_ONLY||'').trim().toLowerCase()); }
module.exports={enc,safeId,safeName,safeKey,safeApiPath,redact,isLockdown,isReadOnly};
