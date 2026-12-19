'use strict';
// 本地 mock Cloudflare API：记录请求，按路径返回信封响应
const http=require('node:http');
function startMock(){
  const calls=[];
  const server=http.createServer((req,res)=>{
    let raw=''; req.on('data',c=>raw+=c); req.on('end',()=>{
      const url=new URL(req.url,'http://localhost');
      calls.push({method:req.method,path:url.pathname,query:Object.fromEntries(url.searchParams),
        auth:req.headers.authorization||null,contentType:req.headers['content-type']||'',body:raw});
      const send=(obj,status=200,ct='application/json')=>{ res.writeHead(status,{'Content-Type':ct}); res.end(typeof obj==='string'?obj:JSON.stringify(obj)); };
      const env=(result,info)=>({success:true,errors:[],messages:[],result,...(info?{result_info:info}:{})});
      const p=url.pathname;
      if(p==='/client/v4/user/tokens/verify') return send(env({id:'tok1',status:'active'}));
      if(p==='/client/v4/accounts'&&req.method==='GET') return send(env([{id:'acc123',name:'Test Account'}],{page:1,per_page:50,total_count:1}));
      if(p==='/client/v4/zones'&&req.method==='GET') return send(env([{id:'zone123',name:'example.com',status:'active',account:{id:'acc123'}}],{page:1,total_count:1}));
      if(p==='/client/v4/zones/zone123/settings/always_use_https'&&req.method==='PATCH') return send(env({id:'always_use_https',value:JSON.parse(raw).value}));
      if(p==='/client/v4/zones/zone123/dns_records'&&req.method==='GET') return send(env([{id:'rec1',type:'A',name:'example.com',content:'1.2.3.4',proxied:true,ttl:1}]));
      if(p==='/client/v4/zones/zone123/dns_records'&&req.method==='POST') return send(env({id:'rec2',...JSON.parse(raw)}));
      if(p.startsWith('/client/v4/zones/zone123/dns_records/')&&req.method==='DELETE') return send(env({id:p.split('/').pop()}));
      if(p==='/client/v4/accounts/acc123/workers/scripts'&&req.method==='GET') return send(env([{id:'my-worker',modified_on:'2026-01-01'}]));
      if(p==='/client/v4/accounts/acc123/workers/scripts/my-worker'&&req.method==='PUT') return send(env({id:'my-worker',modified_on:'2026-01-02'}));
      if(p==='/client/v4/accounts/acc123/workers/scripts/my-worker/secrets'&&req.method==='GET') return send(env([{name:'API_KEY',type:'secret_text'}]));
      if(p==='/client/v4/accounts/acc123/pages/projects'&&req.method==='GET') return send(env([{id:'p1',name:'site',subdomain:'site.pages.dev',domains:['example.com']}]));
      if(p==='/client/v4/accounts/acc123/pages/projects/site'&&req.method==='GET') return send(env({id:'p1',name:'site',subdomain:'site.pages.dev',
        deployment_configs:{production:{compatibility_date:'2025-06-01',kv_namespaces:{KV:{namespace_id:'ns1'}},env_vars:{PLAIN:{type:'plain_text',value:'hello'},SECRET:{type:'secret_text',value:'should-not-leak'}}}}}));
      if(p==='/client/v4/accounts/acc123/storage/kv/namespaces'&&req.method==='GET') return send(env([{id:'ns1',title:'my-kv'}]));
      if(p==='/client/v4/accounts/acc123/storage/kv/namespaces/ns1/values/hello'&&req.method==='GET') return send('world',200,'text/plain');
      if(p.startsWith('/client/v4/accounts/acc123/storage/kv/namespaces/ns1/values/')&&req.method==='PUT') return send(env(null));
      if(p==='/client/v4/accounts/acc123/r2/buckets'&&req.method==='GET') return send(env({buckets:[{name:'my-bucket',creation_date:'2026-01-01'}]}));
      if(p==='/client/v4/accounts/acc123/r2/buckets/my-bucket/objects'&&req.method==='GET') return send(env([{key:'a.txt',size:5,etag:'e1'}],{cursor:''}));
      if(p==='/client/v4/accounts/acc123/r2/buckets/my-bucket/objects/a.txt'&&req.method==='GET') return send('hello',200,'text/plain');
      if(p.startsWith('/client/v4/accounts/acc123/r2/buckets/my-bucket/objects/')&&req.method==='PUT') return send(env({key:'x',etag:'e2'}));
      if(p==='/client/v4/fail') return send({success:false,errors:[{code:1000,message:'mock failure'}],messages:[],result:null},400);
      if(p==='/client/v4/zones/zone123/purge_cache'&&req.method==='POST') return send(env({id:'purge1',...JSON.parse(raw)}));
      if(p==='/client/v4/zones/zone123/dns_records/batch'&&req.method==='POST') return send(env({deletes:[],posts:[{id:'rec9'}],patches:[],puts:[]}));
      if(p==='/client/v4/accounts/acc123/r2/buckets/my-bucket/objects'&&req.method==='DELETE') return send(env([{key:'a.txt'},{key:'b.txt'}]));
      if(p==='/client/v4/accounts/acc123/pages/projects'&&req.method==='POST') return send(env({id:'p2',name:'newsite',subdomain:'newsite.pages.dev'}));
      if(p==='/client/v4/accounts/acc123/pages/projects/site'&&req.method==='DELETE') return send(env({id:'p1'}));
      if(p==='/client/v4/accounts/acc123/pages/projects/site/deployments/dep1/retries'&&req.method==='POST') return send(env({id:'dep2',short_id:'dep2',environment:'production',url:'https://newsite.pages.dev',created_on:'2026-01-02'}));
      if(p==='/client/v4/accounts/acc123/pages/projects/site/deployments/dep2'&&req.method==='DELETE') return send(env({id:'dep2'}));
      if(p==='/client/v4/accounts/acc123/d1/database'&&req.method==='GET') return send(env([{uuid:'db1',name:'mydb',created_at:'2026-01-01',num_tables:2}]));
      if(p==='/client/v4/accounts/acc123/d1/database'&&req.method==='POST') return send(env({uuid:'db2',name:'newdb',created_at:'2026-01-02'}));
      if(p==='/client/v4/accounts/acc123/d1/database/db1'&&req.method==='GET') return send(env({uuid:'db1',name:'mydb',num_tables:2}));
      if(p==='/client/v4/accounts/acc123/d1/database/db2'&&req.method==='DELETE') return send(env({uuid:'db2'}));
      if(p==='/client/v4/accounts/acc123/d1/database/db1/query'&&req.method==='POST') return send(env([{results:[{x:1}],success:true,meta:{}}]));
      if(p==='/client/v4/zones/zone123/pagerules'&&req.method==='GET') return send(env([{id:'pr1',status:'active',targets:[],actions:[]}]));
      if(p==='/client/v4/zones/zone123/pagerules'&&req.method==='POST') return send(env({id:'pr2',status:'active'}));
      if(p==='/client/v4/zones/zone123/pagerules/pr2'&&req.method==='DELETE') return send(env({id:'pr2'}));
      if(p==='/client/v4/zones/zone123/rulesets'&&req.method==='GET') return send(env([{id:'rs1',name:'cf',kind:'zone',phase:'http_request_firewall_custom'}]));
      if(p==='/client/v4/zones/zone123/rulesets/rs1'&&req.method==='GET') return send(env({id:'rs1',rules:[{id:'r1'}]}));
      if(p==='/client/v4/zones/zone123/rulesets/rs1'&&req.method==='PUT') return send(env({id:'rs1',rules:[{id:'r2'}]}));
      if(p==='/client/v4/accounts/acc123/queues'&&req.method==='GET') return send(env([{queue_id:'q1',queue_name:'myq'}]));
      if(p==='/client/v4/accounts/acc123/queues'&&req.method==='POST') return send(env({queue_id:'q2',queue_name:'newq'}));
      if(p==='/client/v4/accounts/acc123/queues/q2'&&req.method==='DELETE') return send(env({queue_id:'q2'}));
      if(p==='/client/v4/accounts/acc123/cfd_tunnel'&&req.method==='GET') return send(env([{id:'t1',name:'mytunnel',status:'healthy'}]));
      if(p==='/client/v4/accounts/acc123/cfd_tunnel'&&req.method==='POST') return send(env({id:'t2',name:'newtunnel',token:'tok'}));
      if(p==='/client/v4/accounts/acc123/cfd_tunnel/t2'&&req.method==='DELETE') return send(env({id:'t2'}));
      if(p==='/client/v4/accounts/acc123/load_balancers/pools'&&req.method==='GET') return send(env([{id:'pool1',name:'my-pool',enabled:true,healthy:true}]));
      if(p==='/client/v4/zones/zone123/load_balancers'&&req.method==='GET') return send(env([{id:'lb1',name:'lb.example.com',fallback_pool:'pool1',default_pools:['pool1']}]));
      if(p==='/client/v4/zones/zone123/load_balancers'&&req.method==='POST') return send(env({id:'lb2',name:'lb2.example.com'}));
      if(p==='/client/v4/zones/zone123/load_balancers/lb1'&&req.method==='GET') return send(env({id:'lb1',name:'lb.example.com'}));
      if(p==='/client/v4/zones/zone123/load_balancers/lb2'&&req.method==='DELETE') return send(env({id:'lb2'}));
      if(p==='/client/v4/zones/zone123/ssl/certificate_packs'&&req.method==='GET') return send(env([{id:'cp1',type:'advanced',hosts:['example.com'],status:'active'}]));
      if(p==='/client/v4/zones/zone123/email/routing/rules'&&req.method==='GET') return send(env([{id:'er1',name:'rule1'}]));
      if(p==='/client/v4/zones/zone123/email/routing/rules'&&req.method==='POST') return send(env({id:'er2',name:'rule2'}));
      if(p==='/client/v4/zones/zone123/email/routing/rules/er2'&&req.method==='DELETE') return send(env({id:'er2'}));
      if(p==='/client/v4/accounts/acc123/challenges/widgets'&&req.method==='GET') return send(env([{sitekey:'sk1',name:'w1'}]));
      if(p==='/client/v4/accounts/acc123/challenges/widgets'&&req.method==='POST') return send(env({sitekey:'sk2',name:'w2',secret:'sec2'}));
      if(p==='/client/v4/accounts/acc123/challenges/widgets/sk1'&&req.method==='GET') return send(env({sitekey:'sk1',name:'w1',secret:'sec1'}));
      if(p==='/client/v4/accounts/acc123/challenges/widgets/sk2'&&req.method==='DELETE') return send(env({sitekey:'sk2'}));
      if(p==='/client/v4/accounts/acc123/workers/subdomain'&&req.method==='GET') return send(env({subdomain:'mysub'}));
      if(p==='/client/v4/accounts/acc123/workers/scripts/my-worker/schedules'&&req.method==='GET') return send(env([{cron:'*/5 * * * *'}]));
      if(p==='/client/v4/accounts/acc123/workers/scripts/my-worker/schedules'&&req.method==='PUT') return send(env([{cron:'0 * * * *'}]));
      if(p==='/client/v4/graphql'&&req.method==='POST') return send(env({viewer:{zones:[{x:1}]}}));
      return send(env({echo:p,method:req.method}));
    });
  });
  return new Promise(resolve=>server.listen(0,'127.0.0.1',()=>{
    resolve({server,calls,base:`http://127.0.0.1:${server.address().port}/client/v4`});
  }));
}
module.exports={startMock};
