'use strict';
const os=require('node:os'); const path=require('node:path'); const fs=require('node:fs'); const crypto=require('node:crypto');
const DATA_DIR=process.env.CLOUDFLARE_CONNECTOR_DIR||path.join(os.homedir(),'.codearts','mcp','cloudflare-connector');
const CONFIG_FILE=path.join(DATA_DIR,'config.json');
const AUTH_FILE=path.join(DATA_DIR,'auth.json');
const SALT_FILE=path.join(DATA_DIR,'auth.salt');
const USER_AGENT='cloudflare-mcp-connector/1.0.0';
const API_BASE_DEFAULT='https://api.cloudflare.com/client/v4';
function apiBase(){
  const raw=process.env.CLOUDFLARE_API_BASE||API_BASE_DEFAULT;
  const u=new URL(raw);
  const local=['localhost','127.0.0.1','::1'].includes(u.hostname.toLowerCase());
  if(u.hostname.toLowerCase()!=='api.cloudflare.com'&&!local) throw new Error('CLOUDFLARE_API_BASE 只允许 api.cloudflare.com（localhost 仅供测试 mock）');
  if(u.protocol!=='https:'&&!local) throw new Error('CLOUDFLARE_API_BASE 必须使用 https');
  return raw.replace(/\/+$/,'');
}
function ensureDir(){ fs.mkdirSync(DATA_DIR,{recursive:true,mode:0o700}); try{fs.chmodSync(DATA_DIR,0o700);}catch{} }
function readJson(file,fallback){ try{ return JSON.parse(fs.readFileSync(file,'utf8')); }catch{ return fallback; } }
function writeJson(file,value,mode=0o600){
  ensureDir();
  const tmp=`${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const fd=fs.openSync(tmp,'wx',mode);
  try{ fs.writeSync(fd,JSON.stringify(value,null,2)); fs.closeSync(fd); }
  catch(e){ try{fs.closeSync(fd);}catch{} try{fs.unlinkSync(tmp);}catch{} throw e; }
  fs.renameSync(tmp,file);
}
function loadConfig(){ return readJson(CONFIG_FILE,{}); }
function saveConfig(patch){ const next={...loadConfig(),...patch}; writeJson(CONFIG_FILE,next); return next; }
module.exports={DATA_DIR,CONFIG_FILE,AUTH_FILE,SALT_FILE,USER_AGENT,apiBase,ensureDir,readJson,writeJson,loadConfig,saveConfig};
