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
const SECRET_KEY=/^(token|api_token|secret|password|client_secret|access_token|refresh_token|authorization|value)$/i;
// 输出脱敏：递归抹掉疑似密钥字段（value 仅在 secret 语境由调用方处理，这里只抹明确密钥名）
function redact(value,depth=0){
  if(depth>8||value===null||typeof value!=='object') return value;
  if(Array.isArray(value)) return value.map(v=>redact(v,depth+1));
  const out={};
  for(const [k,v] of Object.entries(value)){
    if(/^(token|api_token|secret|password|client_secret|access_token|refresh_token|authorization)$/i.test(k)&&typeof v==='string'&&v) out[k]='***redacted***';
    else out[k]=redact(v,depth+1);
  }
  return out;
}
function isLockdown(){ return ['1','true','yes','on'].includes(String(process.env.CLOUDFLARE_LOCKDOWN||'').trim().toLowerCase()); }
function isReadOnly(){ return isLockdown()||['1','true','yes','on'].includes(String(process.env.CLOUDFLARE_READ_ONLY||'').trim().toLowerCase()); }
module.exports={enc,safeId,safeName,safeKey,safeApiPath,redact,isLockdown,isReadOnly};
