const origin='https://shixu-demo-live.vercel.app';
const service='https://shixu-agent.ssanir929.workers.dev';
const cookie='__Host-shixu-workspace';
const sessionValue=raw=>String(raw||'').split(';').map(x=>x.trim()).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1);
// Only the owner may use the existing private workspace's model balance.
export async function reserveStage(req,request=fetch){
  const token=sessionValue(req.headers.cookie);
  if(!/^[a-f0-9]{64}$/.test(token||'')||req.headers.origin!==origin||
     req.headers['sec-fetch-site']!=='same-origin'||
     Object.keys(req.headers).some(k=>k.startsWith('x-byok-')&&req.headers[k]))return;
  const body=JSON.stringify(req.body);
  if(!body||Buffer.byteLength(body)>200000)return;
  try{
    const response=await request(service+'/stage',{method:'POST',body,redirect:'error',cache:'no-store',
      headers:{'Content-Type':'application/json','X-Shixu-Session':token},signal:AbortSignal.timeout(180000)});
    if(response.status===401||response.status===404)return;
    const data=await response.json();
    return {code:response.status,data:{...data,backupUsed:true}};
  }catch{return {code:502,data:{backupUsed:true,error:'未收到云端备用模型的结果，请先查看用量再重试。'}}}
}
export function cloudApi(request=fetch){
 return async function agent(req,res){
   res.setHeader('Cache-Control','private, no-store');
   res.setHeader('X-Content-Type-Options','nosniff');
   const fail=(code,error)=>res.status(code).json({error});
   const {op,id}=req.query;
   if(!['session','products','pair','logout','business','missions'].includes(op))return fail(404,'找不到这个操作。');
   if(req.headers['x-shixu']!=='1'||(req.headers.origin&&req.headers.origin!==origin)||
      (req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))return fail(403,'请从拾序工作台进入。');
   if(!['GET','POST'].includes(req.method)||(req.method==='GET'&&['pair','logout'].includes(op))||
     (req.method==='POST'&&(req.headers.origin!==origin||op==='session')))return fail(405,'请核对操作。');
   if(id!==undefined&&(typeof id!=='string'||!/^work-[\w-]{6,80}$/.test(id)))return fail(400,'请核对作品编号。');
   const token=sessionValue(req.headers.cookie);
   const valid=/^[a-f0-9]{64}$/.test(token||'');
   if(op==='business'&&!id)return fail(400,'请指定云端作品。');
   if(!valid&&['products','business','missions'].includes(op))return fail(401,'请先通过飞书登录。');
   const body=req.method==='POST'?JSON.stringify(['products','business','missions'].includes(op)?req.body||{}:{}):undefined;
   if(op==='missions'?Buffer.byteLength(body||'')>65536:body?.length>6000)return fail(413,'请缩短任务说明。');
   try{
     const response=await request(service+'/'+op+(id?'?id='+encodeURIComponent(id):''),{
       method:req.method,body,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(op==='missions'&&req.body?.action==='blind'?55000:op==='business'?34000:17000),
       headers:{'Content-Type':'application/json',...(valid?{'X-Shixu-Session':token}:{})}
     });
     const data=await response.json();
     if(op==='pair'&&response.ok){
       if(!/^[a-f0-9]{64}$/.test(data.id)||!/^[A-F0-9]{12}$/.test(data.code))throw Error();
       res.setHeader('Set-Cookie',cookie+'='+data.id+'; Max-Age=604800; Path=/; Secure; SameSite=Lax; HttpOnly');
       return res.status(200).json({code:data.code,expires:data.expires});
     }
     if(op==='logout')res.setHeader('Set-Cookie',cookie+'=; Max-Age=0; Path=/; Secure; SameSite=Lax; HttpOnly');
     return res.status(response.status).json(data);
   }catch{return fail(503,'暂时无法连接云端工作台，请稍后刷新。')}
 };
}
export default cloudApi();
