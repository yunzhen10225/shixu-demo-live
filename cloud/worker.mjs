import {DurableObject} from 'cloudflare:workers';
import {createHash} from 'node:crypto';
import {createPersonalAgent} from '../companion/personal-agent.mjs';
import {createProductFlow} from '../companion/product-workflow.mjs';
import {deliverCard} from '../lib/feishu-transport.mjs';
import {FeishuSocket,asPersonal} from './socket.mjs';
import {cloudStore} from './store.mjs';
import {browserSessions} from './sessions.mjs';
import {businessContext} from './business.mjs';
import {businessRequest} from './business-route.mjs';
import {runStage} from './stage.mjs';
import {createMissions} from './mission.mjs';

const respond=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const sha=x=>createHash('sha256').update(x).digest('hex');
const config=(env)=>({appId:'cli_aa607fe9ce385cb1',secret:env.FEISHU_APP_SECRET});
const failure=()=>respond({error:'云端暂时没有响应，请稍后刷新。'},503);
export class Workspace extends DurableObject {
 constructor(ctx,env){
   super(ctx,env);
   this.ctx=ctx;this.env=env;
   const sql=ctx.storage.sql;
   const {ops,ledger}=cloudStore(sql);
   this.ops=ops;this.ledger=ledger;
   this.sessions=browserSessions(sql);
   this.products=createProductFlow(ops,{missionAllowed:id=>this.missions.allowed(id),businessContext:id=>businessContext(ops,id),stage:payload=>runStage(payload,env)});
   this.products.recover();
   this.socket=new FeishuSocket(config(env),body=>this.enqueue(body));
   this.busy=new Set();
   this.config=config(env);
   this.missions=createMissions({ops,products:this.products,ai:env.AI,transaction:cb=>ctx.storage.transactionSync(cb),waitUntil:p=>ctx.waitUntil(p),
     send:(openId,card,uuid)=>{
       if(!openId||sha(openId)!==env.FEISHU_OWNER_HASH)throw Error('接收人未核对');
       return deliverCard({config:this.config,openId,card,uuid});
     }});
   this.missions.recover();
 }
 enqueue(body){
   const owner=body?.event?.sender?.sender_id?.open_id||body?.event?.operator?.open_id;
   if(!owner||sha(owner)!==this.env.FEISHU_OWNER_HASH)return false;
   const event=asPersonal(body,this.config,owner);
   if(!event||!body.header.event_id)return false;
   if(this.ops.get('mission_contact','owner')?.openId!==owner)this.ops.save('mission_contact',{id:'owner',openId:owner});
   const id=sha(body.header.event_id);
   if(this.ops.get('inbox',id))return false;
   const item=this.ops.save('inbox',{id,event,owner,state:'pending'});
   this.ctx.waitUntil(this.process(item));
   return true;
 }
 async process(item){
   if(this.busy.has(item.id))return;
   this.busy.add(item.id);
   const {owner,event}=item;
   const send=({card,uuid})=>deliverCard({config:this.config,openId:owner,card,uuid});
   try{
     const code=event.type==='im.message.receive_v1'&&event.content.match(/^登录拾序\s*([0-9a-f]{12})$/i)?.[1];
     if(code){
       if(!this.ledger.acceptMessage({owner,messageId:event.message_id}))return;
       const ok=this.sessions.accept(code.toUpperCase());
       await send({uuid:item.id.slice(0,40),card:{schema:'2.0',config:{enable_forward:false},
        header:{template:ok?'green':'orange',title:{tag:'plain_text',content:ok?'拾序 · 登录成功':'拾序 · 登录未完成'}},
        body:{elements:[{tag:'div',text:{tag:'plain_text',content:ok?'浏览器已连接你的云端工作台。可以关闭这张卡片，返回原页面查看作品。':'登录码已用过或已过期，请回到工作台重新获取。'}}]}}});
     }else{
       await createPersonalAgent({owner,ledger:this.ledger,send,products:this.products,missions:this.missions,
         readBusiness:id=>businessContext(this.ops,id).summary,readWorks:()=>this.ops.all('work')}).handle(event);
     }
     this.ctx.waitUntil(this.missions.tick('','飞书记录更新'));
     item.state='complete';
   }catch{item.state='error'}
   finally{
     this.busy.delete(item.id);
     this.ops.save('inbox',{id:item.id,state:item.state==='pending'?'complete':item.state,kind:event.type});
   }
 }
 async wake(){
   for(const entry of this.ops.all('inbox').filter(r=>r.state==='pending'))this.ctx.waitUntil(this.process(entry));
   this.ctx.waitUntil(this.missions.tick());
   await this.socket.ensure();
 }
 async fetch(request){
   try{
     const url=new URL(request.url);
     const op=url.pathname.slice(1);
     const method=request.method;
     if(op==='wake'){await this.wake();return respond({ready:this.socket.state==='connected'})}
     if(op==='health'&&method==='GET'){
       if(this.socket.state!=='connected')await this.wake();
       return respond({ready:this.socket.state==='connected',socket:this.socket.state,cloud:true,engine:this.env.SANDBASE_API_KEY&&this.env.AI?'search-v29':'unconfigured'});
     }
     const token=request.headers.get('X-Shixu-Session')||'';
     if(op==='pair'&&method==='POST'){
       if(this.socket.state!=='connected')await this.socket.ensure();
       if(this.socket.state!=='connected')return respond({error:'飞书连接暂不可用，请稍后重试。'},503);
       const login=this.sessions.create();
       return login?respond(login):respond({error:'登录请求过多，请稍后重试。'},429);
     }
     const signed=this.sessions.allowed(token);
     if(op==='session'&&method==='GET')return respond({signed,ready:this.socket.state==='connected'&&!!this.env.SANDBASE_API_KEY&&!!this.env.AI,engine:'search-v29'});
     if(!signed)return respond({error:'请通过飞书私聊验证身份。'},401);
     if(op==='logout'&&method==='POST'){this.sessions.logout(token);return respond({ok:true})}
     if(op==='stage'&&method==='POST'){
       const raw=await request.text();
       if(new TextEncoder().encode(raw).length>200000)return respond({error:'请缩短本轮资料。'},413);
       try{
         const result=await runStage(JSON.parse(raw),this.env,fetch,{reserve:true});
         return respond(result);
       }catch(e){return respond({error:e.reason||'备用模型未返回完整结果，请稍后再试。',backupUsed:true},502)}
     }
     if(op==='missions')return await this.missions.api(request,respond);
     if(op==='business'){
       const reply=await businessRequest(request,this.ops,this.env,respond);
       if(reply.ok&&method==='POST')this.ctx.waitUntil(this.missions.tick(url.searchParams.get('id'),'经营记录更新'));
       return reply;
     }
     if(op!=='products')return respond({error:'找不到页面。'},404);
     const id=url.searchParams.get('id');
     if(id&&!/^work-[\w-]{6,80}$/.test(id))return respond({error:'作品编号无效。'},400);
     if(method==='GET'){
       const result=id?this.products.get(id):{items:this.products.list()};
       return result?respond(result):respond({error:'找不到这件云端作品。'},404);
     }
     if(method!=='POST')return respond({},405);
     const raw=await request.text();
     if(raw.length>6000)return respond({},413);
     const input=JSON.parse(raw);
     if(input?.confirmed!==true)return respond({error:'请先确认本次任务。'},400);
     const args={via:'workbench',requestId:input.requestId};
     try{
       if(id&&input.action==='store'){
         try{
           const saved=this.products.importStore({...args,id,version:input.version,value:input.value});
           this.ctx.waitUntil(this.missions.tick(id,'本店数据更新'));
           return respond(saved);
         }catch(e){return respond({error:e.message?.match(/^[\u4e00-\u9fff]/)?e.message:'请核对导入列和记录代号。'},400)}
       }
       if(id&&['fact','undoFact','cost'].includes(input.action)){
         const saved=this.products.record({...args,id,version:input.version,recordId:input.recordId,action:input.action,value:input.value,target:input.target});
         return respond(saved);
       }
       if(id&&input.action==='note'){
         const saved=this.products.note({...args,id,version:input.version,kind:input.kind,reason:input.reason,sourceId:input.sourceId});
         return respond(saved);
       }
       const job=id?this.products.revise({...args,id,version:input.version,change:input.change,repair:input.action==='repair',rotate:input.action==='rotate'}):
         this.products.begin({...args,text:input.text});
       this.ctx.waitUntil(job.done);
       return respond(job.item,202);
     }catch{return respond({error:'作品或版本已更新，请刷新后核对。'},409)}
   }catch{return failure()}
 }
}
export default {
 async fetch(request,env){
   const path=new URL(request.url).pathname;
   if(!['/health','/session','/pair','/logout','/products','/business','/missions','/stage'].includes(path))return new Response('Not found',{status:404});
   if(path!=='/health'&&request.headers.get('Origin'))return respond({},403);
   if(Number(request.headers.get('content-length'))>(path==='/stage'?200000:path==='/missions'?65536:16000))return respond({},413);
   return env.DESK.getByName('personal').fetch(request);
 },
 scheduled(event,env,ctx){
   ctx.waitUntil(env.DESK.getByName('personal').fetch('https://internal/wake'));
 }
};
