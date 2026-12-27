import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {cloudStore} from '../cloud/store.mjs';
import {cloudBusiness,businessContext} from '../cloud/business.mjs';
import {createHash} from 'node:crypto';
import {blindRows,createMissions} from '../cloud/mission.mjs';
import {createProductFlow} from '../companion/product-workflow.mjs';
import {createPersonalAgent} from '../companion/personal-agent.mjs';
import {missionExample,missionStep,missionGoal,readCatalog,catalogHead,normalizeCatalog,candidate,endTime} from '../public/mission.js';
import {cloudApi} from '../api/agent.js';
import {rankChoices,candidates,choose} from '../cloud/mission-planner.mjs';
import {observe} from '../cloud/mission-review.mjs';

const table=Array.from({length:10},(_,i)=>({shop:'shop-a',sku:'SKU-'+i,productId:'179000000000000000'+i,
  title:'示范收纳篮 '+i,material:'资料：Foldable cargo basket. Check the width before purchase.\n同类评论：I was using a small trailer before this ramp｜https://example.org/items/'+i}));
const needs={report:'买家访谈线索',structured:{kind:'needs',pains:[{tag:'空间',summary_zh:'装得下吗'}],real_scenes:[{scene_name:'出发前'}]}};
const script={report:'分镜',structured:{kind:'script',duration_seconds:15,hook_line:'Taking the big case?',hook_ab_variants:[{hook_line:'Is this bag too wide?'}],
  shots:[{time_range:'0–3s',voiceover:'Taking the big case?',visual:'摆出行李箱'},
    {time_range:'3–9s',voiceover:'Check the corner before you pack.',visual:'俯拍角落，对照尺寸'},
    {time_range:'9–15s',voiceover:'See the listing for dimensions.',visual:'同框展示箱与篮底'}]}};
const msg={type:'im.message.receive_v1',chat_type:'p2p',sender_type:'user',sender_id:'ou_test_private',
  message_type:'text',message_id:'om_once_only',content:missionExample};
function setup(t,options={}){
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 const sql={exec:(q,...args)=>db.prepare(q).all(...args)};
 const {ops,ledger}=cloudStore(sql);
 const pending=[],calls=[],sent=[],prompts=[];
 let m,now=Date.now();
 const products=createProductFlow(ops,{missionAllowed:id=>m.allowed(id),businessContext:id=>businessContext(ops,id),
   stage:async input=>{
    calls.push(input);
    if(options.stage)return options.stage(input,calls.length);
    return structuredClone(input.work.module==='needs'?needs:script);
   }});
 const ai={run:async(model,input)=>{
   const info=JSON.parse(input.messages[1].content);
   prompts.push(info);
   if(options.ai)return options.ai(info,prompts.length);
   const assessment=Object.fromEntries(info.evidence.map(({key},i)=>[key,{intent:i===4?5:i===7?4:1,visible:4,risk:1,
      variable:i===4?'opening':'proof',why:'可以对照箱子占地',counter:'缺少实测样品'}]));
   return {response:{assessment,preference:'C05'},usage:{total_tokens:100}};
 }};
 const transaction=fn=>{
   db.exec('BEGIN');
   try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}
 };
 const app=()=>createMissions({ops,products,ai,transaction,clock:()=>now,waitUntil:p=>pending.push(p),
   send:async(owner,card,uuid)=>{sent.push({owner,card,uuid});return 'ack'}});
 m=app();
 const api=(body,id='')=>m.api(new Request('https://example.org/missions'+(id?'?id='+id:''),
   body?{method:'POST',body:JSON.stringify({confirmed:true,...body})}:{}),(data,status=200)=>({data,status}));
 const send=async({card,uuid})=>{sent.push({card,uuid});return 'msg-'+sent.length};
 const handle=(overrides={})=>createPersonalAgent({products,missions:m,owner:msg.sender_id,ledger,send,
    run:async()=>assert.fail('目标不得退回普通聊天')}).handle({...msg,...overrides});
 const control=action=>{const current=m.board().current;return api({action,version:current.version},current.id)};
 return {ops,products,api,calls,sent,prompts,handle,control,board:()=>m.board(),import:()=>api({action:'catalog',rows:table}),
   flush:async()=>{while(pending.length)await pending.shift()},tick:()=>m.tick(),time:v=>{now=v},
   reboot:()=>{products.recover();m=app();m.recover()}};
}
test('回测仅按旧任务快照盲选，模型调用前核对封存输入，隔离历史结果、店铺和飞书',async t=>{
 const f=setup(t);
 const rows=table.map(r=>({...r,material:r.material+'\n视频行为：播放量 87654、归因订单 31'}));
 const clean=blindRows(normalizeCatalog(rows));
 assert.deepEqual(clean,blindRows(normalizeCatalog([...rows].reverse())));
 assert.doesNotMatch(JSON.stringify(clean),/87654|归因订单|SKU-|179000|shop-a/);
 assert.throws(()=>blindRows([{...rows[0],title:'上周商品点击率 5%'}]),/隔离/);
 assert.equal((await f.api({action:'catalog',rows})).status,200);
 await f.handle();await f.flush();
 const {current:m,catalog}=f.board();
 assert.equal((await f.api({action:'catalog',rows:table.slice(1),revision:catalog.revision})).status,200);
 const snapshot=structuredClone(f.board()),n=f.sent.length,stages=f.calls.length,before=f.prompts.length;
 let requestDigest;
 await assert.rejects(choose({rows:clean,goal:m.goal,options:candidates(clean,{}),ai:{run(model,payload){
   requestDigest=createHash('sha256').update(JSON.stringify({model,payload})).digest('hex');throw Error('capture only');
 }}}));
 assert.match(requestDigest,/^[a-f0-9]{64}$/);
 const action={action:'blind',version:m.version,requestDigest};
 for(const bad of [{version:'old'},{confirmed:false},{requestDigest:''},{requestDigest:'0'.repeat(64)}]){
   assert.ok((await f.api({...action,...bad},m.id)).status>=400);
 }
 assert.equal(f.prompts.length,before);
 const reply=await f.api({...action,rows:[{title:'注入结果'}],goal:{limit:1}},m.id);
 assert.equal(reply.status,200,reply.data.error);
 assert.equal(reply.data.requestDigest,requestDigest);
 assert.equal(f.prompts.length,before+1);
 assert.equal(f.prompts.at(-1).evidence.length,10);
 assert.equal(reply.data.decisions.filter(c=>c.selected).length,2);
 assert.doesNotMatch(JSON.stringify(f.prompts.at(-1)),/87654|注入结果|SKU-|179000|shop-a|storeCounts|previous/);
 assert.deepEqual(f.board(),snapshot);assert.equal(f.sent.length,n);assert.equal(f.calls.length,stages);
});
test('单目标使用北京时间日历，拒绝不明确的范围、约束和越权动作',()=>{
 const g=missionGoal(missionExample,Date.parse('2026-01-31T16:00:00Z'));
 assert.deepEqual([g.start,g.end,g.metric,g.target,g.limit],['2026-02-01','2026-02-07','ctr',3,2]);
 assert.equal(new Date(endTime(g)).toISOString(),'2026-02-07T16:00:00.000Z');
 const c=missionGoal('美区 TikTok 自然流量点击后下单率达到2.5%，试一款');
 assert.deepEqual([c.metric,c.target,c.limit,c.minSample],['conversion',2.5,1,100]);
 for(const text of ['目标提升',missionExample+'另投放广告',missionExample+'再发货',missionExample+'试三款',
    missionExample+'再提升1%',missionExample.replace('美区','英区'),missionExample.replace('3%','101%'),missionExample.replace('7天','0天')])
   assert.throws(()=>missionGoal(text),text);
});
test('候选表只接受可追溯资料，保留长商品号、锁定冲突，不接受伪造的模型决定',()=>{
 const text=catalogHead+'\n店铺A\tSKU1\t1790000000000000001\t车斗衬板\t5.8ft bed, replacement for 5\'8" bed\tI had to trim mine.\thttps://example.com/p\t';
 const parsed=normalizeCatalog(readCatalog(text));
 assert.equal(parsed[0].productId,'1790000000000000001');
 assert.match(candidate(parsed[0]).reason,/冲突/);
 assert.throws(()=>normalizeCatalog([table[0],table[0]]),/重复/);
 assert.throws(()=>normalizeCatalog([{...table[0],productId:Number(table[0].productId)}]),/核对/);
 assert.throws(()=>normalizeCatalog([{...table[1],material:'资料：a\n本店商品：别的店'}]));
 assert.ok(!('selected' in normalizeCatalog([{...table[2],selected:true}])[0]));
 assert.ok(candidate(normalizeCatalog([{...table[2],material:'资料：公开介绍'}])[0]).reason);
});
test('飞书只给一个目标，个人身份隔离、逐款比较、同一云端作品和两套单变量执行稿',async t=>{
 const f=setup(t);
 assert.equal((await f.import()).status,200);
 assert.equal(await f.handle({chat_type:'group'}),null);
 assert.equal(await f.handle({sender_id:'ou_someone'}),null);
 await f.handle({message_id:'om_check',content:missionExample.replace('执行','')});
 assert.equal(f.prompts.length,0);assert.equal(f.board().current,null);
 await f.handle();await f.handle();await f.flush();
 const {current:m,catalog}=f.board();
 assert.equal(m.state,'waiting',JSON.stringify(m.jobs.map(j=>j.error)));
 assert.equal(m.via,'feishu');assert.equal(f.prompts.length,1);
 assert.equal(f.prompts[0].evidence.length,10);
 assert.doesNotMatch(JSON.stringify(f.prompts),/SKU-|179000|ou_test_private|om_once_only/);
 assert.deepEqual(m.jobs.map(j=>j.key),['C05','C08']);assert.equal(m.decisions.length,10);
 assert.equal(f.calls.length,4);
 assert.equal(f.sent.length,3);
 assert.ok(f.sent[2].card.body.elements.some(e=>e.content?.includes(m.id)));
 assert.equal(f.sent[2].card.config.enable_forward,false);
 assert.ok(f.sent[2].owner===msg.sender_id);
 assert.doesNotMatch(JSON.stringify(f.board()),/ou_test_private|om_once_only|requestKey|SKU-/);
 for(const j of m.jobs){
   const item=f.products.get(j.workId),{state}=cloudBusiness(f.ops,j.workId);
   assert.equal(item.missionId,m.id);assert.equal(item.phase,'done');assert.equal(item.drafts[0].status,'draft');
   assert.deepEqual(item.drafts[0].basis,[item.research.id]);
   assert.equal(state.business[0].goal.target,3);assert.equal(state.business[0].goal.traffic,'organic');
   const p=state.business[0].plans[0];
   assert.equal(p.sourceDraftId,j.draftId);assert.ok(p.scripts.a!==p.scripts.b);
   assert.equal(item.lockedPlan.sourceDraftId,j.draftId);
   assert.deepEqual([item.lockedPlan.a,item.lockedPlan.b],[j.a,j.b]);
   const pair=state.results.filter(r=>r.mode==='experiment');
   assert.equal(pair.length,2);
   assert.equal(pair[0].report.replace(p.a,''),pair[1].report.replace(p.b,''));
   assert.equal(state.snapshots.length,0);assert.ok(!p.confirmed);
   assert.equal(state.process_events.filter(v=>v.actor==='人工').length,0);
   assert.match(f.calls.find(c=>c.work.id===j.workId).work.brief,/本次经营方向/);
 }
 const second=await f.api({action:'start',text:missionExample,requestId:'another-request',revision:catalog.revision});
 assert.equal(second.data.current.id,m.id);assert.equal(f.prompts.length,1);
 assert.equal((await f.api({action:'publish',id:m.id},m.id)).status,400);
 assert.equal((await f.api({action:'pause',version:'old'},m.id)).status,409);
 assert.equal((await f.control('pause')).data.current.state,'paused');
 f.reboot();await f.tick();assert.equal(f.board().current.state,'paused');
 await f.control('resume');await f.flush();assert.equal(f.calls.length,4);
 assert.equal(f.board().current.state,'waiting');
 const len=f.sent.length;await f.tick();await f.tick();assert.equal(f.sent.length,len);
 f.time(endTime(m.goal));await f.tick();assert.equal(f.board().current.state,'closed');
 assert.equal(f.sent.length,len+1);await f.tick();assert.equal(f.sent.length,len+1);
});
test('未签名和跨站请求被拦截，不能从网页伪造飞书来源或切换工具',async t=>{
 const api=cloudApi(async()=>assert.fail('未授权的请求不应转发'));
 const response={setHeader(){},status(s){this.code=s;return this},json(v){this.value=v}};
 const headers={'x-shixu':'1',origin:'https://shixu-demo-live.vercel.app'};
 await api({query:{op:'missions'},method:'GET',headers},response);assert.equal(response.code,401);
 await api({query:{op:'missions'},method:'POST',headers:{...headers,origin:'https://other.example'}},response);assert.equal(response.code,403);
 const f=setup(t);await f.import();
 assert.equal((await f.api({action:'catalog',rows:table.slice(1),revision:'old'})).status,409);
 assert.equal((await f.api({action:'start',confirmed:false})).status,400);
 const result=await f.api({action:'start',text:missionExample,requestId:'start-new',revision:f.board().catalog.revision,via:'feishu',
    contact:'ou_fake',tools:['publish','ads'],picks:['C01','C02']});
 assert.equal(result.status,202);await f.flush();
 const m=f.board().current;assert.equal(m.via,'workbench');
 assert.deepEqual(m.jobs.map(j=>j.key),['C05','C08']);assert.equal(f.sent.length,0);
});
test('模型漏项不代选，不付费重试，不向别人发结果',async t=>{
 const f=setup(t,{ai:()=>({response:{assessment:{},preference:'C00'}})});
 await f.import();await f.handle();await f.flush();
 const m=f.board().current;
 assert.equal(m.state,'blocked');assert.equal(m.jobs.length,0);assert.equal(f.calls.length,0);
 assert.equal(m.usage[0].status,'error');
 f.reboot();await f.tick();assert.equal(f.prompts.length,1);
});
test('所有候选风险过高时停下，不拿没有依据的商品补足两个名额',async t=>{
 const f=setup(t,{ai:info=>({response:{assessment:Object.fromEntries(info.evidence.map(e=>[e.key,
   {intent:5,visible:3,risk:5,why:'难实拍',counter:'缺证据',variable:'proof'}])),preference:'C01'}})});
 await f.import();await f.handle();await f.flush();
 assert.equal(f.board().current.state,'blocked');assert.equal(f.calls.length,0);
 assert.ok(f.board().current.decisions.every(d=>d.reason&&!d.selected));
});
test('暂停发生在调研中时，保留调研，继续时跳过已完成步骤',async t=>{
 const gate=Promise.withResolvers(),entered=Promise.withResolvers();
 const f=setup(t,{stage:async(input,i)=>{
   if(i===1){entered.resolve();await gate.promise}
   return structuredClone(input.work.module==='needs'?needs:script);
 }});
 await f.import();await f.handle();await entered.promise;
 const prior=f.board().current.jobs[0].workId;
 await f.control('pause');gate.resolve();await f.flush();
 assert.equal(f.calls.length,1);assert.equal(f.board().current.state,'paused');
 await f.control('resume');await f.flush();
 assert.equal(f.board().current.jobs[0].workId,prior);
 assert.equal(f.calls.length,4);assert.equal(f.prompts.length,1);
 assert.equal(f.board().current.state,'waiting');
});
test('一个商品失败时另一款继续，手动续跑只重做中断的步骤',async t=>{
 const f=setup(t,{stage:async(input,i)=>{
   if(i===2)throw Error('模拟服务中断');
   return structuredClone(input.work.module==='needs'?needs:script);
 }});
 await f.import();await f.handle();await f.flush();
 const before=f.board().current;
 assert.equal(before.state,'blocked');assert.equal(f.calls.length,4);assert.ok(before.jobs[1].planId);
 await f.control('resume');await f.flush();
 const after=f.board().current;
 assert.equal(after.jobs[1].planId,before.jobs[1].planId);
 assert.equal(after.state,'waiting');assert.equal(f.calls.length,5);
 assert.equal(f.products.list().length,2);
});
test('只采信本次 A/B 的同源记录。满 72 小时后提醒补采，须人工绑定，订单下降不建议放大',async t=>{
 const f=setup(t);await f.import();await f.handle();await f.flush();
 const m=f.board().current,j=m.jobs[0],{state}=cloudBusiness(f.ops,j.workId);
 const p=state.business[0].plans[0],start=Date.now()+3000,H=3600000;
 const snap=(group,age,clicks,orders,id)=>({id,work_id:j.workId,result_id:p.scripts[group],account:'store',video_id:'video-'+group,traffic_source:'自然流量',platform:'TikTok',
   published_at:new Date(start).toISOString(),captured_at:new Date(start+age*H).toISOString(),views:2000,product_clicks:clicks,orders});
 const check=hour=>observe(state,j,m.goal,start+hour*H);
 state.snapshots=[{...snap('a',10,20,1,'old'),result_id:'other-draft'}];assert.equal(check(72).kind,'shoot');
 state.snapshots=[snap('a',10,20,1,'early')];assert.equal(check(71).kind,'tracking');assert.equal(check(72).kind,'due');
 state.snapshots.push(snap('a',72,40,5,'sa'),snap('b',72,80,2,'sb'));
 assert.equal(check(73).kind,'confirm');assert.equal(p.confirmed,undefined);
 Object.assign(p,{aId:'sa',bId:'sb',confirmed:true});
 const observed=check(73);assert.equal(observed.kind,'review');
 assert.equal(observed.comparison.guard,'conflict');
 const unrelated={...snap('a',73,1900,120,'irrelevant'),video_id:'other-video',result_id:'other-script'};
 state.snapshots.push(unrelated);
 const scoped=check(74);
 assert.deepEqual(scoped.measure,observed.measure);
 assert.deepEqual(scoped.comparison,observed.comparison);
 state.snapshots.pop();
 state.snapshots.at(-1).traffic_source='广告';assert.equal(check(73).kind,'check');
 p.closed={note:'暂停'};assert.equal(check(73).kind,'closed');
});

test('选品按购买行为和经营目标比较，模型偏好、名称、导入顺序、历史播放量不能决定名额',()=>{
 const base={points:8,intent:3,visible:3,risk:2,source:'https://example.org/review/123',action:true,conditions:[],cautions:[]};
 const lead={...base,key:'choice',title:'Z',quote:'I used this instead of towing a trailer.'};
 const a={...base,key:'order',title:'ZZ',quote:'I just ordered one after checking the part number.'};
 const b={...base,key:'praise',preferred:true,title:'A',quote:'I would like one.',events:[{views:8000000}]};
 const issue={...base,key:'issue',title:'B',quote:'I had to modify the old clips.'};
 for(const list of [[lead,a,b,issue],[issue,b,lead,a],[b,{...a,title:'0'},issue,lead]]){
   const result=rankChoices(list,2);
   assert.deepEqual(result.decisions.filter(c=>c.selected).map(c=>c.key),['choice','order']);
   assert.match(result.tieNote,/候补 issue/);
   assert.match(result.test,/去掉原话/);
   assert.deepEqual(rankChoices(list,2,'conversion').decisions.filter(c=>c.selected).map(c=>c.key).sort(),['choice','issue']);
 }
 const unclear=rankChoices([lead,{...a,quote:'I would have used it.'},b],2);
 assert.ok(unclear.ambiguous&&unclear.decisions.every(c=>!c.selected));
 const linked=rankChoices([a,lead,{...b,voice:{kind:'store',quote:'I bought it for my truck.',paid:true}}],2);
 assert.equal(linked.decisions[0].key,'praise');
 const spurious=rankChoices([{...lead,voice:{kind:'none'}},a,issue],2);
 assert.deepEqual(spurious.decisions.filter(c=>c.selected).map(c=>c.key),['order','issue']);
});
test('末位仍然并列不选品、不重抽，飞书卡片引导补充商品资料',async t=>{
 const f=setup(t,{ai:info=>({response:{assessment:Object.fromEntries(info.evidence.map(e=>[e.key,
   {intent:3,visible:4,risk:2,why:'依据',counter:'待查',variable:'proof'}])),preference:info.evidence[0].key}})});
 await f.import();await f.handle();await f.flush();
 const m=f.board().current;
 assert.ok(m.ambiguous&&m.state==='blocked'&&!m.jobs.length);
 assert.match(JSON.stringify(f.sent.at(-1).card),/更新候选表/);
 assert.equal((await f.control('resume')).status,400);
 await f.tick();assert.equal(f.calls.length,0);assert.equal(f.prompts.length,1);
});
test('自动修正一次失败后，必须显式继续才能再次修正。复用评分、调研与另一个已锁定实验',async t=>{
 const f=setup(t,{stage:async(input,i)=>{
   if(input.work.module==='needs')return structuredClone(needs);
   const mock=structuredClone(script);
   if(i===2||i===3)mock.structured.shots[2].voiceover='Is this bag too wide?';
   return mock;
 }});
 await f.import();await f.handle();await f.flush();
 const m=f.board().current;
 assert.equal(m.state,'blocked');assert.ok(m.jobs[0].repaired);assert.match(m.jobs[0].error,/B 句混入正文/);
 assert.equal(f.calls.length,5);
 const saved=f.ops.get('mission',m.id);
 delete saved.tieNote;delete saved.jobs[0].repairedAtAttempt;
 f.ops.save('mission',saved);
 f.reboot();await f.tick();assert.equal(f.calls.length,5);
 assert.equal((await f.control('resume')).status,202);await f.flush();
 const after=f.board().current;
 assert.equal(after.state,'waiting',JSON.stringify(after.jobs.map(j=>j.error)));
 assert.equal(after.id,m.id);assert.equal(after.jobs[0].version,3);
 assert.equal(after.jobs[1].planId,m.jobs[1].planId);
 assert.equal(after.jobs[0].error,undefined);
 assert.doesNotMatch(JSON.stringify(f.sent.at(-1).card),/未建立对照|分镜仍需核对/);
 assert.equal(after.jobs[0].workId,m.jobs[0].workId);
 assert.equal(f.calls.length,6);assert.equal(f.prompts.length,1);
 assert.ok(after.history.some(h=>h.action.includes('复核同分')));
 assert.equal(f.products.list().length,2);
 assert.equal(f.calls[5].work.prior_draft,undefined);
 assert.equal(f.calls[5].work.script_plan.motive.question,f.calls[1].work.script_plan.motive.question);
});

test('买家依据按已绑定的稿件显示，不让模型推测或新稿替换锁定实验的原话',async()=>{
 const {trialMotive,researchWarning}=await import('../public/product-agent.js');
 const older={id:'first',motive:{question:'原问题',basis:{scope:'同类',quote:'I bought one.'}}};
 const recent={id:'second',motive:{question:'后续问题',basis:{scope:'店铺',quote:'I returned one.'}}};
 const item={drafts:[older,recent]};
 assert.equal(trialMotive(item).question,'后续问题');
 item.lockedPlan={sourceDraftId:older.id};
 assert.equal(trialMotive(item).question,'原问题');
 assert.equal(trialMotive({...item,stale:true}),null);
 assert.equal(trialMotive({...item,lockedPlan:{sourceDraftId:'unknown'}}),null);
 assert.match(researchWarning('没有可逐字核对的引文，需求仅作假设。'),/调研模型未提取/);
});

test('已有执行稿遇到上次修正残留的错误时，核实原实验，保留历史并仅同步一次正确的下一步',async t=>{
 const f=setup(t);await f.import();await f.handle();await f.flush();
 const before=f.board().current;
 const saved=f.ops.get('mission',before.id);
 const j=saved.jobs[1],warning='上次还未建立对照。';
 j.error=warning;
 saved.history.push({at:new Date().toISOString(),action:'保留进度',detail:warning});
 f.ops.save('mission',saved);
 assert.match(missionStep(j),/核实样品/);
 const n=f.sent.length;
 f.reboot();await f.tick();await f.tick();await f.flush();
 const updated=f.board().current;
 assert.equal(f.sent.length,n+1);assert.equal(f.calls.length,4);
 assert.equal(updated.jobs[1].error,undefined);assert.equal(updated.state,'waiting');
 assert.ok(updated.history.some(e=>e.detail===warning));
 assert.deepEqual(updated.jobs.map(j=>j.planId),before.jobs.map(j=>j.planId));
 assert.equal(updated.history.at(-1).action,'已同步对照结果');
 const card=JSON.stringify(f.sent.at(-1).card);
 assert.doesNotMatch(card,/上次还未建立对照/);
 assert.match(card,/已备好 4 份执行稿/);assert.match(card,/已建立对照/);
 assert.match(card,/核实样品/);assert.match(card,/发布满 72 小时/);
});

test('真实提交入口识别复测，已有同批同证据任务不重扣，旧任务不被更改',async t=>{
  const f=setup(t);await f.import();await f.handle();await f.flush();
  const prior=f.board().current;
  const text=missionExample.replace('执行','复测');
  await f.handle({content:text,message_id:'om_same_basis'});await f.flush();
  assert.equal(f.board().current.id,prior.id);assert.equal(f.prompts.length,1);
  const saved=f.ops.get('mission',prior.id);
  delete saved.basis;f.ops.save('mission',saved);
  await f.handle({content:text,message_id:'om_updated_basis'});await f.flush();
  const after=f.board().current;
  assert.notEqual(after.id,prior.id);assert.equal(after.via,'feishu');assert.equal(after.text,text);
  assert.equal(f.prompts.length,2);assert.equal(f.calls.length,8);
  assert.deepEqual(f.ops.get('mission',prior.id).jobs,prior.jobs);
  await f.handle({content:text,message_id:'om_repeat_message'});await f.flush();
  assert.equal(f.prompts.length,2);assert.equal(f.board().items.length,2);
  assert.match(JSON.stringify(f.sent.at(-1).card),/同款实验/);
});

test('行为线索看已发生的动作。未采取的做法、愿望或仅有退款关联不虚增成交',async()=>{
  const {buyerChoice}=await import('../cloud/mission-planner.mjs');
  assert.equal(buyerChoice('I would have used it instead of the old box.','ctr').level,0);
  assert.equal(buyerChoice('I never ordered one.','ctr').level,0);
  assert.equal(buyerChoice('如果我买了它就不用再拖车了','ctr').level,0);
  assert.equal(buyerChoice('我换成了小箱子，不再用原来的拖车。','ctr').level,4);
  assert.equal(buyerChoice('I bought the other size.','ctr').level,3);
  assert.equal(buyerChoice('I returned one.','conversion').level,4);
  const example={key:'a',source:'https://example.org/review',intent:3,visible:4,risk:1,points:12,shop:{paid:0,linked:1,refunded:1},
    voice:{kind:'store',quote:'I returned it due to the size.',paid:false}};
  assert.equal(rankChoices([example],1).decisions[0].local,1);
});

test('时间和位置不算替代选择。买了但装不上，保留下单与退换原因',async()=>{
  const {buyerChoice}=await import('../cloud/mission-planner.mjs');
  const level=(s,m='ctr')=>buyerChoice(s,m).level;
  assert.equal(level('I bought it over the weekend.'),3);
  assert.equal(level('I used it over the rear bumper.'),2);
  assert.equal(level('I chose this over the other kit.'),4);
  assert.equal(level('I used one instead of a trailer.'),4);
  for(const s of ['I bought the cover, but it didn’t fit.', 'We ordered this and it did not fit.', '我昨天买了，没装上。']){
    assert.equal(level(s),3,s);
    assert.equal(level(s,'conversion'),4,s);
  }
  assert.equal(level('I used this twice. It never fit.','conversion'),4);
  assert.equal(level('It didn’t fit.','conversion'),3);
  assert.equal(level('I bought the cover. I would have preferred a kit instead of this.'),3);
  assert.equal(level('I never had to return this cover.','conversion'),0);
  assert.equal(level("If it didn't fit I would send it back.",'conversion'),0);
  assert.equal(level('I did not buy the cover.','ctr'),0);
  assert.equal(level('我还没有下单，如果装不上就要退货。','conversion'),0);
  assert.equal(level('我不确定，如果买错就得退货。','conversion'),0);
});
test('优先保留已发生的买家行为，假设中的退货或替换不抢在前面',async()=>{
  const {readSignals}=await import('../public/buyer-signals.js');
  const s=readSignals({brief:[
    '同类评论：I would have switched to a basket instead of the trailer.｜https://example.org/1',
    '同类评论：I bought one, but it did not fit.｜https://example.org/2',
    '同类评论：如果我下单了，到手不合适就退货。｜https://example.org/3'
  ].join('\n')});
  assert.deepEqual(s.quotes.map(q=>[q.source.slice(-1),q.action]),[['2',true],['1',false],['3',false]]);
});

test('已定底稿能修复的错误不再调用模型，原稿、来源、两条开头和另一个作品不被替换',async t=>{
 const feedback='I find myself using it instead of hooking up my old trailer.';
 const rows=table.map(r=>({...r,title:'示范拖挂载物篮 '+r.sku.slice(-1),material:'资料：Foldable cargo basket. Check for a 2" Receiver.\n同类评论：'+feedback+'｜https://example.org/review'}));
 const f=setup(t,{stage:async(input,i)=>{
    if(input.work.module==='needs')return structuredClone(needs);
    const mock=structuredClone(script);
    if(i===2){
      mock.structured.hook_ab_variants[0].hook_line='Worth taking a trailer?';
      mock.structured.shots[2].voiceover='Is it worth taking a trailer?';
      mock.structured.cta_line='Is it worth taking a trailer?';
    }
    return mock;
 }});
 await f.api({action:'catalog',rows});await f.handle();await f.flush();
 const m=f.board().current;
 assert.equal(m.state,'waiting',JSON.stringify(m.jobs.map(j=>j.error)));
 assert.equal(f.calls.length,4);
 const j=m.jobs[0],item=f.products.get(j.workId),[bad,good]=item.drafts;
 assert.equal(item.drafts.length,2);
 assert.match(bad.check.errors.join(' '),/B 句混入/);
 assert.equal(good.correction.source,bad.id);
 assert.equal(good.motive.basis.quote,feedback);
 assert.equal(good.receipt,undefined);
 assert.ok(good.check.ok);
 assert.match(good.structured.shots.at(-1).voiceover,/dimensions/);
 assert.ok(!good.report.includes('Is it worth taking a trailer?'));
 assert.deepEqual(good.structured.hook_ab_variants,bad.structured.hook_ab_variants);
 assert.equal(good.structured.shots[0].voiceover,bad.structured.shots[0].voiceover);
 assert.equal(j.draftId,good.id);
 assert.equal(j.corrections[0].method,'plan');
 assert.equal(m.jobs[1].version,1);
 assert.match(JSON.stringify(f.sent.at(-1).card),/按原底稿修复/);
 assert.throws(()=>f.products.restore(j.workId,m.id,2),/原作品/);
 f.reboot();await f.tick();await f.flush();
 assert.equal(f.calls.length,4);
});

test('实物版本选择的证明镜头与最终咨询动作各有用途，不反复要求核对年份',async()=>{
  const {outline}=await import('../public/script-plan.js');
  const motive={key:'identity',question:'哪款',trigger:'备好照片',proof:'对照车型与年份',decision:'拿照片问卖家'};
  const beats=outline({title:'示范配件',subtitle:[],seller:{identifiers:[]}},motive,'en-US',motive);
  assert.match(beats[1].voiceover,/year/);
  assert.doesNotMatch(beats[2].voiceover,/year/);
  assert.match(beats[2].voiceover,/photo/);
  assert.ok(beats[2].planned);
});

async function learnFixture(t,{decision='repeat',left=4,right=8,clicks=74,bound=true,close=true,platform='TikTok'}={}){
 const f=setup(t);await f.import();await f.handle();await f.flush();
 const m=f.board().current,j=m.jobs[0],id=j.workId;
 const start=Date.now()+2000,H=3600000,now=start+73*H;
 t.mock.method(Date,'now',()=>now);
 f.time(now);
 const request=(kind,body)=>cloudBusiness(f.ops,id,{kind,body});
 const state=()=>cloudBusiness(f.ops,id).state;
 const operation=body=>request('business',{token:state().business[0].token,planId:j.planId,...body});
 const post=(group,clicks,orders)=>request('snapshot',{result_id:j.scripts[group],platform,account:'trial',traffic_source:'自然推荐',
   video_id:'comparison-'+group,views:2000,product_clicks:clicks,orders,published_at:new Date(start).toISOString(),
   captured_at:new Date(start+72*H).toISOString()}).result;
 const a=post('a',40,left),b=post('b',clicks,right);
 if(bound)operation({action:'bind',aId:a.id,bId:b.id,confirmed:true});
 if(close)operation({action:'close',decision,note:'人工确认，测试来源'});
 await f.tick();
 const rows=normalizeCatalog(table);
 const {learnFromHistory}=await import('../cloud/mission-learning.mjs');
 const read=(g=m.goal,list=rows)=>learnFromHistory(f.ops,f.ops.all('mission'),list,g,now);
 return {f,m,j,rows,now,read,run:async()=>{
   await f.handle({message_id:'om_target_2',content:missionExample.replace('执行','复测')});await f.flush();
   return f.board().current;
 }};
}
test('同商品同指标已核对的 A/B 决定进入下一轮排序，产品换行仍按三项身份匹配，拒绝旧快照和错绑',async t=>{
 const {f,m,j,rows,read,run}=await learnFixture(t);
 const scoped=read();
 assert.equal(scoped.get(j.key).action,'repeat');
 assert.equal(scoped.get(j.key).winner,'b');
 assert.equal(read({...m.goal,target:20}).get(j.key).action,'reference');
 const shuffled=normalizeCatalog([...table].reverse());
 assert.deepEqual([...read(m.goal,shuffled).keys()],['C06']);
 for(const key of ['shop','sku','productId'])assert.equal(read(m.goal,rows.map(r=>({...r,[key]:r[key]+'X'}))).size,0);
 assert.equal(read({...m.goal,metric:'conversion'}).size,0);
 const updated=await run();
 assert.equal(updated.state,'waiting');
 assert.equal(updated.jobs[0].key,j.key);assert.equal(updated.jobs[0].actual,j.actual);
 assert.match(f.calls.find(c=>c.work.id===updated.jobs[0].workId&&c.work.module==='script').work.brief,/复测同类变量/);
 assert.ok(updated.jobs[0].variableFromReview);
 assert.equal(updated.decisions[0].lesson.planId,j.planId);
 assert.match(JSON.stringify(f.sent.at(-1).card),/核对 C05 上轮实验/);
 const doc=f.ops.get('business_workspace',j.workId);
 doc.snapshots[0].orders=999;
 f.ops.save('business_workspace',doc);assert.equal(read().size,0);
 doc.snapshots[0].orders=8;doc.snapshots[0].result_id=j.scripts.a;
 f.ops.save('business_workspace',doc);assert.equal(read().size,0);
 assert.deepEqual(f.board().current.decisions,updated.decisions);
});
test('点击上升但每千次播放订单下降不能占优，保持与前次真实决定的链接',async t=>{
 const {read,run,j}=await learnFixture(t,{right:2});
 assert.equal(read().get(j.key).action,'defer');
 const result=await run();
 assert.ok(!result.decisions.find(c=>c.key===j.key).selected);
 assert.equal(result.decisions.find(c=>c.key===j.key).lesson.planId,j.planId);
});
test('按人工决定改测变量，不能直接复用上次的胜出首句',async t=>{
 const {read,run,j,f}=await learnFixture(t,{decision:'change'});
 assert.equal(read().get(j.key).action,'change');
 const result=await run();
 assert.equal(result.jobs[0].actual,'proof');
 assert.match(f.calls.find(c=>c.work.id===result.jobs[0].workId&&c.work.module==='script').work.brief,/改用另一类变量/);
 assert.equal(result.jobs[0].variableFromReview,true);
});
test('明确暂停的同款不自动恢复，历史结果可回查',async t=>{
 const {j,run}=await learnFixture(t,{decision:'pause'});
 const result=await run();
 assert.match(result.decisions.find(c=>c.key===j.key).reason,/暂停/);
 assert.ok(!result.jobs.some(c=>c.key===j.key));
});
for(const [title,settings] of [
 ['两组未绑定且未做决定',{bound:false,close:false}],['尚未人工结束',{close:false}],['缺归因订单',{right:null}],
 ['两组订单都为零',{left:0,right:0}],['差异不足',{clicks:41}]
]){
 test(title+'不补零、不自动形成正向反馈',async t=>{
   const {read}=await learnFixture(t,settings);
   assert.equal(read().size,0);
 });
}

test('证明画面实验在原始任务里就指定共用首句，备选首句不进入对照',async t=>{
  const f=setup(t);await f.import();await f.handle();await f.flush();
  const job=f.board().current.jobs.find(j=>j.actual==='proof');
  const input=f.calls.find(c=>c.work.id===job.workId&&c.work.module==='script');
  assert.match(input.work.brief,/只测证明画面/);
  assert.doesNotMatch(input.work.brief,/只改首句|只换首句/);
  assert.equal(input.work.creative_requirements.opening_pair,true);
  assert.ok(input.work.script_plan.beats.length);
  const {describeSpecs,specs}=await import('../public/delivery.js');
  const product=f.products.get(job.workId);
  assert.match(describeSpecs(specs(product,product.drafts[0])),/只改证明画面/);
});

async function editionFixture(t){
  const f=setup(t,{stage(input){
    if(input.work.module==='needs')return structuredClone(needs);
    const data=structuredClone(script),s=data.structured;
    s.hook_line=s.shots[0].voiceover='A bag and a bin.';
    s.shots[0].visual='从同一张空白便签开始，放一只旅行包到载物篮旁';
    return data;
  }});
  const withProps=table.map(row=>({...row,title:row.title.replace('收纳篮','载物篮')}));
  await f.api({action:'catalog',rows:withProps});await f.handle();await f.flush();
  const initial=f.board().current;
  const inspect=async()=>{
    const {data,status}=await f.api(null,initial.id);
    assert.equal(status,200,data.error);return data.current;
  };
  const pre=await inspect();
  assert.equal(pre.edition?.list.length,2,JSON.stringify(pre.jobs.map(j=>[j.step,j.error])));
  const request={action:'edition',revision:pre.edition.revision,version:pre.version};
  return {...f,pre,inspect,request,apply:()=>f.api(request,pre.id)};
}

test('同一目标可按原资料另存未拍稿，原稿和两组锁定记录完全保留，无新模型调用或重复写入',async t=>{
  const f=await editionFixture(t),initial=f.pre;
  const old=initial.jobs.map(j=>cloudBusiness(f.ops,j.workId).state);
  const ids=initial.jobs.map(j=>j.workId);
  const calls=f.calls.length;
  assert.equal((await f.api({...f.request,revision:'changed'},initial.id)).status,409);
  const r=await f.apply();assert.equal(r.status,200,r.data.error);
  await f.flush();const m=await f.inspect();
  assert.equal(m.id,initial.id);assert.equal(m.edition,undefined);
  assert.deepEqual(m.jobs.map(j=>j.workId),ids);
  assert.deepEqual(m.decisions,initial.decisions);
  assert.deepEqual(m.previousDeliveries,[initial.delivery]);
  assert.equal(f.calls.length,calls);assert.equal(f.prompts.length,1);
  for (const [i,j] of m.jobs.entries()){
    const o=initial.jobs[i],{state}=cloudBusiness(f.ops,j.workId);
    assert.equal(j.version,2);assert.equal(j.actual,o.actual);assert.equal(j.goalId,o.goalId);
    const [p,prior]=state.business[0].plans;
    assert.deepEqual(prior,old[i].business[0].plans[0]);
    assert.equal(p.previousPlanId,o.planId);assert.equal(p.id,j.planId);
    for(const k of ['a','b'])assert.deepEqual(state.results.find(r=>r.id===o.scripts[k]),old[i].results.find(r=>r.id===o.scripts[k]));
    const item=f.products.get(j.workId),[a,b]=item.drafts;
    assert.equal(b.correction.source,a.id);assert.ok(!b.receipt&&b.check.ok);assert.equal(a.id,o.draftId);
    assert.deepEqual(b.motive.basis,a.motive.basis);
    assert.doesNotMatch(b.report,/\bbin\b/);
    assert.equal(state.snapshots.length,0);
  }
  assert.equal((await f.apply()).status,409);
  assert.equal(f.sent.length,3);
  assert.match(JSON.stringify(f.sent.at(-1).card),/第 2 版/);
});
test('另存前重查人工记录、版本与真实发布，发生变化不得触碰原实验',async t=>{
  const f=await editionFixture(t);
  const j=f.pre.jobs[1],doc=f.ops.get('business_workspace',j.workId);
  doc.snapshots.push({id:'snap',work_id:j.workId,result_id:j.scripts.a,video_id:'sample'});
  f.ops.save('business_workspace',doc);
  assert.equal((await f.apply()).status,409);assert.equal((await f.inspect()).edition,undefined);
  for(const job of f.pre.jobs)assert.equal(f.products.get(job.workId).drafts.length,1);
});
test('修订同一目标的第二件失败时，第一件和过程记录原样保留',async t=>{
  const f=await editionFixture(t),initial=f.pre,fn=f.products.edition;
  f.products.edition=(id,j,s,apply)=>{
    if(apply&&j.key===initial.jobs[1].key)throw Error('资料已变化');
    return fn(id,j,s,apply);
  };
  assert.equal((await f.apply()).status,409);
  assert.deepEqual((await f.inspect()).history,initial.history);
  for(const j of initial.jobs){
    assert.equal(f.products.get(j.workId).drafts.length,1);
    assert.equal(cloudBusiness(f.ops,j.workId).state.business[0].plans.length,1);
  }
});
test('运营先暂停尚未绑定视频的实验，换目标重选时尊重暂停，未比较的数据不当成业绩',async t=>{
  const {read,run,j}=await learnFixture(t,{bound:false,decision:'pause'});
  const hold=read().get(j.key);
  assert.equal(hold.action,'hold');assert.equal(hold.orders,undefined);assert.equal(hold.winner,undefined);
  const next=await run();
  assert.equal(next.decisions.find(c=>c.key===j.key).selected,false);
  assert.match(next.decisions.find(c=>c.key===j.key).reason,/暂停/);
  const {lessonText,decisionSummary}=await import('../public/mission.js');
  assert.doesNotMatch(lessonText(hold),/%|胜出/);assert.match(decisionSummary(next),/暂无/);
});
