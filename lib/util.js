'use strict';
class UserError extends Error { constructor(m){ super(m); this.name='UserError'; } }
function str(args,key,{required=false,def,allowEmpty=false}={}){
  const v=args?args[key]:undefined;
  if(v===undefined||v===null||(v===''&&!allowEmpty)){ if(required) throw new UserError(`缺少必填参数 "${key}"`); return def; }
  if(typeof v==='number'||typeof v==='boolean') return String(v);
  if(typeof v!=='string') throw new UserError(`参数 "${key}" 必须是字符串`);
  return v;
}
function num(args,key,{required=false,def,min,max}={}){
  const v=args?args[key]:undefined;
  if(v===undefined||v===null||v===''){ if(required) throw new UserError(`缺少必填参数 "${key}"`); return def; }
  const n=typeof v==='number'?v:Number(v);
  if(!Number.isFinite(n)) throw new UserError(`参数 "${key}" 必须是数字`);
  if(min!==undefined&&n<min) throw new UserError(`参数 "${key}" 不能小于 ${min}`);
  if(max!==undefined&&n>max) throw new UserError(`参数 "${key}" 不能大于 ${max}`);
  return n;
}
function bool(args,key,def){
  const v=args?args[key]:undefined;
  if(v===undefined||v===null||v==='') return def;
  if(typeof v==='boolean') return v;
  if(v==='true'||v==='1'||v===1) return true;
  if(v==='false'||v==='0'||v===0) return false;
  throw new UserError(`参数 "${key}" 必须是布尔值`);
}
function obj(args,key){
  const v=args?args[key]:undefined;
  if(v===undefined||v===null) return undefined;
  if(typeof v==='object'&&!Array.isArray(v)) return v;
  if(typeof v==='string'){ try{ const p=JSON.parse(v); if(p&&typeof p==='object') return p; }catch{} }
  throw new UserError(`参数 "${key}" 必须是 JSON 对象`);
}
function arr(args,key){
  const v=args?args[key]:undefined;
  if(v===undefined||v===null) return undefined;
  if(Array.isArray(v)) return v;
  if(typeof v==='string'){ try{ const p=JSON.parse(v); if(Array.isArray(p)) return p; }catch{} return v.split(',').map(s=>s.trim()).filter(Boolean); }
  throw new UserError(`参数 "${key}" 必须是数组`);
}
const MAX_OUTPUT_CHARS=60000;
function toText(value){
  let text;
  if(typeof value==='string') text=value;
  else { try{ text=JSON.stringify(value,null,2); }catch{ text=String(value); } }
  if(text===undefined) text='null';
  if(text.length>MAX_OUTPUT_CHARS) text=text.slice(0,MAX_OUTPUT_CHARS)+`\n\n...（输出已截断：完整内容 ${text.length} 字符。请缩小查询范围或分页）`;
  return text;
}
function pick(source,keys){ const out={}; for(const k of keys){ if(source&&source[k]!==undefined) out[k]=source[k]; } return out; }
module.exports={UserError,str,num,bool,obj,arr,toText,pick,MAX_OUTPUT_CHARS};
