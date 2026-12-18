'use strict';
const {apiBase,USER_AGENT}=require('./config');
const {UserError}=require('./util');
const MAX_RESPONSE_BYTES=32*1024*1024;
function buildQuery(query){
  if(!query) return '';
  const p=new URLSearchParams();
  for(const [k,v] of Object.entries(query)){
    if(v===undefined||v===null||v==='') continue;
    if(Array.isArray(v)) v.forEach(x=>p.append(k,String(x))); else p.append(k,String(v));
  }
  const s=p.toString(); return s?`?${s}`:'';
}
/**
 * CF API 请求。opts: {token, method, path, query, body(JSON), rawBody(Buffer|string),
 * contentType, formData(FormData), expect:'json'|'text'|'buffer'|'envelope'}
 * 返回 {data, resultInfo, status, headers}
 */
async function cfRequest(opts){
  const method=String(opts.method||'GET').toUpperCase();
  const url=apiBase()+opts.path+buildQuery(opts.query);
  const headers={'User-Agent':USER_AGENT,Accept:'application/json'};
  if(opts.token) headers.Authorization=`Bearer ${opts.token}`;
  let body;
  if(opts.formData){ body=opts.formData; }
  else if(opts.rawBody!==undefined){ body=opts.rawBody; headers['Content-Type']=opts.contentType||'application/octet-stream'; }
  else if(opts.body!==undefined){ body=JSON.stringify(opts.body); headers['Content-Type']='application/json'; }
  let res;
  try{
    res=await fetch(url,{method,headers,body,redirect:'manual',signal:AbortSignal.timeout(opts.timeoutMs||60000)});
  }catch(e){
    throw new UserError(`请求 Cloudflare API 失败（${method} ${opts.path}）：${e.message}`);
  }
  if(res.status>=300&&res.status<400) throw new UserError(`Cloudflare API 返回重定向 ${res.status}，已拒绝跟随（防凭证外泄）：${method} ${opts.path}`);
  const buf=Buffer.from(await res.arrayBuffer());
  if(buf.length>MAX_RESPONSE_BYTES) throw new UserError(`响应过大（${buf.length} 字节），请缩小查询范围`);
  const text=buf.toString('utf8');
  const expect=opts.expect||'json';
  if(expect==='buffer'){
    if(!res.ok) throw cfError(res.status,text,method,opts.path);
    return {data:buf,status:res.status,headers:res.headers};
  }
  if(expect==='text'){
    if(!res.ok) throw cfError(res.status,text,method,opts.path);
    return {data:text,status:res.status,headers:res.headers};
  }
  let json=null;
  try{ json=text?JSON.parse(text):null; }catch{}
  if(json&&typeof json==='object'&&'success' in json){
    if(!json.success||!res.ok) throw cfError(res.status,text,method,opts.path,json);
    return {data:json.result,resultInfo:json.result_info||null,messages:json.messages||[],status:res.status,headers:res.headers};
  }
  if(!res.ok) throw cfError(res.status,text,method,opts.path,json);
  return {data:json!==null?json:text,status:res.status,headers:res.headers};
}
function cfError(status,text,method,path,json){
  let detail='';
  if(json&&Array.isArray(json.errors)&&json.errors.length) detail=json.errors.map(e=>`[${e.code}] ${e.message}`).join('；');
  else detail=text.slice(0,500);
  const err=new UserError(`Cloudflare API 错误 ${status}（${method} ${path}）：${detail}`);
  err.status=status; err.cfErrors=json&&json.errors;
  return err;
}
module.exports={cfRequest,buildQuery};
