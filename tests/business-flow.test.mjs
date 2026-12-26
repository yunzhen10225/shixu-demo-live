import {test} from 'node:test';
import assert from 'node:assert/strict';
import {businessAction,sessionDiagnosis,current,measure,creativeGoal,sessions} from '../public/business.js';
import {diagnose} from '../public/business-engine.js';
import {businessReply,businessLink,homeBusiness} from '../public/business-view.js';
import {prepare} from '../public/flow.js';

const when=Date.parse('2026-01-15T07:00:00Z');
const now=when+6*86400000;
const goal={metric:'ctr',target:3,start:'2026-01-01',end:'2026-01-31',traffic:'organic',note:'商业备注保密',account:'@test',budget:12347};
const plan={variable:'opening',metric:'ctr',hypothesis:'只换首句会提高商品点击率吗？',a:'This is my four-cup measuring cup.',b:'Still bending down to check the line?',minSample:1000,minLift:0.5};
const state=()=>({works:[{id:'w',title:'OXO 量杯',module:'needs',platform:'TikTok',brief:'俯拍读数',strategy:{}},{id:'another',title:'其他商品'}],
 results:[{id:'r',workId:'w',module:'script',status:'ready',basis:{platform:'TikTok'}}],assets:[],snapshots:[]});
const action=(s,b,t=when)=>businessAction(s,{workId:'w',token:current(s,'w')?.token,planId:current(s,'w')?.plans[0]?.id,...b},t);
function fixture(){
 const s=state();
 action(s,{action:'goal',goal});action(s,{action:'plan',plan});
 const snap=(id,h,clicks,extra={})=>({id,work_id:'w',video_id:id,result_id:'r',published_at:new Date(when+3600000).toISOString(),
  captured_at:new Date(when+3600000*(h+1)).toISOString(),views:5000,product_clicks:clicks,orders:clicks/20,traffic_source:'自然推荐',account:'@test',...extra});
 s.snapshots=[snap('a',72,100),snap('b',72,180),snap('early',24,8,{video_id:'a'}),snap('outside',72,100,{account:'@other'})];
 return s;
}
const bind={action:'bind',aId:'a',bId:'b',confirmed:true};
test('新品目标、单变量、满窗采集、对照、决定和目标版本彼此关联',()=>{
 const s=fixture(),before=current(s,'w');
 const d=diagnose(s,'w',before.goal,now);
 assert.equal(d.n,2);assert.equal(d.value,2.8);assert.equal(d.gap,.2);
 const after=action(s,bind,now);
 assert.equal(after.plans[0].pairs[0].outcome.delta,1.6);
 assert.equal(after.plans[0].pairs[0].outcome.status,'directional');
 assert.match(businessReply(s,'w','还差多少'),/20 次商品点击/);
 assert.match(businessReply(s,'w','实验结果'),/复测/);
 action(s,{action:'close',note:'需要交换时段',decision:'repeat'},now);
 action(s,{action:'goal',goal:{...goal,metric:'profit',unitCost:11}},now);
 assert.equal(sessions(s,'w').length,2);
 assert.equal(current(s,'w').plans.length,0);
 assert.equal(s.business[1].plans[0].closed.result.winner,'b');
 assert.equal(s.business[1].plans[0].pairs[0].records[1].result_id,'r');
 assert.ok(s.process_events.some(e=>e.work_id==='w'&&e.title.includes('实验决定')));
 assert.equal(current(s,'another'),undefined);
});
test('防止异账号、重复绑定、未核片和过期表单覆盖，保存结果不随采集修改',()=>{
 const s=fixture();
 for(const patch of [{aId:'outside'},{bId:'a'},{confirmed:false},{token:'old'}]){
   const prev=structuredClone(s);assert.throws(()=>action(s,{...bind,...patch},now));assert.deepEqual(s,prev);
 }
 assert.throws(()=>action(s,{action:'plan',plan},now));
 const v=action(s,bind,now);
 s.snapshots[1].account='@unrelated';
 assert.equal(measure(s,v,v.plans[0],diagnose(s,'w',goal,now),now).status,'blocked');
 assert.equal(v.plans[0].pairs[0].records[1].account,'@test');
});
test('生成只收到经营方向和实验文案，不携带预算、账号或历史数据',()=>{
 const s=fixture();
 const packet=JSON.stringify(prepare(s,s.works[0]));
 assert.match(packet,/本次经营方向/);assert.match(packet,/Still bending/);
 assert.doesNotMatch(packet,/商业备注保密|12347|@test|@other/);
 assert.equal(creativeGoal(s,'another'),'');
 action(s,{action:'close',decision:'pause',note:'缺少样本'},now);
 assert.doesNotMatch(creativeGoal(s,'w'),/Still bending/);
});
test('事后回看展示差异但不判优，跨作品提问不泄漏记录',()=>{
 const s=fixture();
 s.business[0].plans[0].createdAt=new Date(now).toISOString();
 const v=action(s,bind,now);
 assert.equal(v.plans[0].pairs[0].outcome.winner,null);
 assert.match(businessReply(s,'another','我的经营目标'),/先设/);
});

test('首页、作品入口和助手共用锁定方案，不给出改动其他变量的建议',()=>{
 const s=fixture();
 assert.match(homeBusiness(s),/经营目标/);
 assert.match(businessLink(s,s.works[0]),/商品点击率/);
 assert.match(sessionDiagnosis(s,current(s,'w'),now).next,/已锁定「开头」/);
 const active=action(s,bind,now);
 assert.match(sessionDiagnosis(s,active,now).next,/复测/);
});

test('已有正文组合成两版实验稿，不能互换 A/B、不能在计划中偷改变量，不覆盖创作稿',()=>{
  const s=fixture();
  const before=s.results[0].id;
  s.works[0].revision=3;
  const body={action:'scripts',before:'同一俯拍画面',after:'0–3 秒以后正文一致',evidence:'官网商品页可核对'};
  const v=action(s,body);
  const p=v.plans[0];
  const [a,b]=s.results;
  assert.equal(a.revision,4);assert.equal(b.revision,5);
  assert.equal(a.report.replace(plan.a,'变量'),b.report.replace(plan.b,'变量'));
  assert.equal(a.id,p.scripts.a);assert.equal(b.id,p.scripts.b);
  assert.equal(s.results.find(r=>!r.stale).id,before);
  assert.throws(()=>action(s,body));
  s.snapshots[0].result_id=b.id;s.snapshots[1].result_id=a.id;
  s.snapshots=s.snapshots.filter(r=>r.id==='a'||r.id==='b');
  assert.throws(()=>action(s,bind,now),/不匹配/);
  s.snapshots[0].result_id=a.id;s.snapshots[1].result_id=b.id;
  const compared=action(s,bind,now);
  assert.equal(compared.plans[0].pairs[0].outcome.delta,1.6);
});
test('预算到顶时不推荐继续投放，不同币种不能直接比较广告费',()=>{
  const s=fixture();
  s.business[0].goal={...s.business[0].goal,traffic:'paid',currency:'USD',budget:5};
  s.snapshots=s.snapshots.slice(0,2).map((r,i)=>({...r,ad_cost:5,traffic_source:'广告',currency:i?'EUR':'USD'}));
  const v=action(s,bind,now);
  assert.equal(v.plans[0].pairs[0].outcome.status,'blocked');
  assert.match(sessionDiagnosis(s,v,now).next,/暂停/);
});
