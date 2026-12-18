'use strict';
const fs=require('node:fs'); const os=require('node:os'); const crypto=require('node:crypto');
const {AUTH_FILE,SALT_FILE,ensureDir,loadConfig}=require('./config');
function readSalt(){
  ensureDir();
  if(fs.existsSync(SALT_FILE)) return fs.readFileSync(SALT_FILE);
  const salt=crypto.randomBytes(32);
  fs.writeFileSync(SALT_FILE,salt,{mode:0o600});
  return salt;
}
function deriveKey(){
  const secret=`${os.hostname()}|${os.userInfo().username}|cloudflare-mcp-connector-v1`;
  return crypto.scryptSync(secret,readSalt(),32);
}
function encryptRecord(record){
  const iv=crypto.randomBytes(12);
  const cipher=crypto.createCipheriv('aes-256-gcm',deriveKey(),iv);
  const data=Buffer.concat([cipher.update(Buffer.from(JSON.stringify(record),'utf8')),cipher.final()]);
  return {v:1,alg:'aes-256-gcm',iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')};
}
function decryptRecord(blob){
  if(!blob||blob.v!==1) throw new Error('未知的凭证格式');
  const decipher=crypto.createDecipheriv('aes-256-gcm',deriveKey(),Buffer.from(blob.iv,'base64'));
  decipher.setAuthTag(Buffer.from(blob.tag,'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(blob.data,'base64')),decipher.final()]).toString('utf8'));
}
function saveAuth(record){
  ensureDir();
  const tmp=`${AUTH_FILE}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const fd=fs.openSync(tmp,'wx',0o600);
  try{ fs.writeSync(fd,JSON.stringify(encryptRecord(record))); fs.closeSync(fd); }
  catch(e){ try{fs.closeSync(fd);}catch{} try{fs.unlinkSync(tmp);}catch{} throw e; }
  fs.renameSync(tmp,AUTH_FILE);
}
function envAuth(){
  const token=process.env.CLOUDFLARE_API_TOKEN;
  if(!token||!String(token).trim()) return null;
  const cfg=loadConfig();
  return {token:String(token).trim(),authMethod:'env',accountId:process.env.CLOUDFLARE_ACCOUNT_ID||cfg.default_account_id||null,accounts:cfg.accounts||null,createdAt:null};
}
function loadAuth(){
  const fromEnv=envAuth(); if(fromEnv) return fromEnv;
  try{ if(!fs.existsSync(AUTH_FILE)) return null; return decryptRecord(JSON.parse(fs.readFileSync(AUTH_FILE,'utf8'))); }
  catch{ return null; }
}
function clearAuth(){ try{ if(fs.existsSync(AUTH_FILE)) fs.unlinkSync(AUTH_FILE); }catch{} }
module.exports={saveAuth,loadAuth,clearAuth,encryptRecord,decryptRecord};
