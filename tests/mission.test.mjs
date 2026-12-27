import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {cloudStore} from '../cloud/store.mjs';
import {cloudBusiness,businessContext} from '../cloud/business.mjs';
import {createMissions} from '../cloud/mission.mjs';
import {createProductFlow} from '../companion/product-workflow.mjs';
import {createPersonalAgent} from '../companion/personal-agent.mjs';
import {missionExample,missionStep,missionGoal,readCatalog,catalogHead,normalizeCatalog,candidate,endTime} from '../public/mission.js';
import {cloudApi} from '../api/agent.js';
import {rankChoices} from '../cloud/mission-planner.mjs';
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
 const app=()=>createMissions({ops,products,ai,clock:()=>now,waitUntil:p=>pending.push(p),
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

test('同分与名称、导入顺序和播放量无关。保留模型的明确选择并揭示反事实候补',()=>{
 const base={points:8,intent:3,visible:3,risk:2,source:'https://example.org/review/123',action:true,conditions:[],cautions:[]};
 const lead={...base,key:'lead',intent:4,risk:3,preferred:true,title:'Z',quote:'An observation.'};
 const a={...base,key:'use',title:'ZZ',quote:'I used this for short trips.'};
 const b={...base,key:'praise',title:'A',quote:'I would like one.',events:[{views:8000000}]};
 for(const options of [[lead,a,b],[b,lead,a],[b,{...a,title:'0'},lead]]){
   const out=rankChoices(options,2);
   assert.deepEqual(out.decisions.filter(c=>c.selected).map(c=>c.key),['lead','use']);
   assert.match(out.tieNote,/praise 将替代 lead/);
   assert.match(out.tieNote,/同类原话/);
 }
 const unclear=rankChoices([lead,{...a,quote:'I would have used it.'},b],2);
 assert.ok(unclear.ambiguous&&unclear.decisions.every(c=>!c.selected));
 const linked=rankChoices([a,lead,{...b,shop:{linked:1}}],2);
 assert.equal(linked.decisions[1].key,'praise');
 const irrelevant=rankChoices([{...lead,points:2},b,a],2);
 assert.deepEqual(irrelevant.decisions.filter(c=>c.selected).map(c=>c.key),['use','praise']);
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
