'use strict';
const {str,num}=require('../util');
const {enc,safeId}=require('../security');
const accountIdProp={type:'string',description:'Cloudflare 账号 ID（省略则用默认账号）'};
const zoneIdProp={type:'string',description:'Zone ID'};
function schema(properties,required=[]){ return {type:'object',properties,required,additionalProperties:true}; }
async function resolveAccountId(args,ctx){
  const explicit=str(args,'account_id');
  if(explicit) return safeId(explicit,'account_id');
  if(ctx.auth&&ctx.auth.accountId) return ctx.auth.accountId;
  const {data}=await ctx.api({path:'/accounts',query:{per_page:50}});
  if(!Array.isArray(data)||!data.length) throw new Error('当前 token 看不到任何账号，请显式传 account_id');
  ctx.auth.accountId=data[0].id;
  return data[0].id;
}
async function acctPath(args,ctx,suffix){
  const id=await resolveAccountId(args,ctx);
  return `/accounts/${enc(id)}${suffix}`;
}
function pageQuery(args){
  return {page:num(args,'page',{min:1}),per_page:num(args,'per_page',{min:1,max:1000})};
}
const pageProps={page:{type:'integer',description:'页码'},per_page:{type:'integer',description:'每页条数'}};
function withInfo(res){
  if(res.resultInfo) return {result:res.data,result_info:res.resultInfo};
  return res.data;
}
module.exports={schema,accountIdProp,zoneIdProp,resolveAccountId,acctPath,pageQuery,pageProps,withInfo};
