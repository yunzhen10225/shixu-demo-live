import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diagnose,diagnoseSamples,validateGoal} from '../public/business-engine.js';

const base={metric:'orders',target:3,start:'2026-02-01',end:'2026-02-28',traffic:'all',currency:'USD'};
const now=Date.parse('2026-03-20T12:00:00Z');
const row=(id,fields={})=>({id,work_id:'w',result_id:'r',video_id:'video-'+id,account:'@test',platform:'TikTok',
  traffic_source:'自然',published_at:'2026-02-08T03:00',captured_at:'2026-02-11T03:00',
  views:1000,product_clicks:50,orders:2,gmv:120,...fields});
const state=snapshots=>({snapshots,works:[{id:'w',platform:'TikTok'},{id:'other',platform:'TikTok'}],
  results:[{id:'r',module:'script',workId:'w',stale:true},{id:'z',module:'script',workId:'other'}]});
const run=(goal,rows=[row('a')])=>diagnose(state(rows),'w',{...base,...goal},now);
const ad=(id,extra)=>row(id,{traffic_source:'广告',...extra});

test('目标从表单规范化，保留 0，拒绝无效日历、错误类型和不合适的目标值',()=>{
  assert.deepEqual(validateGoal({...base,target:' 3 ',note:' SKU  ',unitCost:'',budget:'0',marketUnits:'100'}),
    {...base,note:'SKU',account:'',unitCost:null,budget:0,marketUnits:100});
  for (const change of [{start:'2026-02-29'},{end:'2026-01-31'},{marketUnits:0},{unitCost:'Infinity'},{budget:-5},
    {target:0},{target:0.2},{target:false},{target:''},{metric:'share',target:101},{metric:'foo'},{traffic:'both'},{currency:'GBP'}]) {
    assert.throws(()=>validateGoal({...base,...change}),/[一-龥]/,JSON.stringify(change));
  }
  assert.equal(validateGoal({...base,metric:'profit',target:'0'}).target,0);
});

test('按作品、账号、来源和本地发布日筛选，保留历史版本，排除示例、早期记录和重复采集',()=>{
  const rows=[
    row('before',{published_at:'2026-01-31T23:59'}),
    row('a',{published_at:'2026-02-01T00:00'}),row('last',{published_at:'2026-02-28T23:59',captured_at:'2026-03-05T00:00'}),
    row('after',{published_at:'2026-03-01T00:00',captured_at:'2026-03-05T00:00'}),
    row('b'),row('duplicate',{video_id:'video-b',captured_at:'2026-02-12T03:00',orders:999}),
    row('demo',{demo:true}),row('qa',{source:'test_data'}),row('wrong',{result_id:'z',work_id:'other'}),
    row('other-account',{account:'@other'}),ad('paid',{ad_cost:9}),row('early',{captured_at:'2026-02-09T03:00'})
  ];
  const original=structuredClone(rows);
  const r=run({traffic:'organic',account:'@test'},rows);
  assert.deepEqual(r.snapshotIds,['a','last','b']);
  assert.equal(r.n,3);assert.equal(r.value,6);assert.equal(r.status,'met');assert.equal(r.gap,0);
  assert.equal(run({traffic:'paid'},rows).spend,9);
  assert.deepEqual(rows,original);
  assert.equal(run({},[rows.at(-1)]).status,'missing');
  assert.match(run({},[rows.at(-1)]).next,/补采/);
  assert.equal(run({account:'@absent'},rows).value,null);
});

test('到账订单和贡献利润各自独立，预算可触发停止，缺失或跨币种费用不算零',()=>{
  const rows=[row('a'),ad('b',{ad_cost:30.65})];
  const goal={metric:'profit',unitCost:'35.25',target:75};
  const r=run(goal,rows);
  assert.equal(r.value,68.35);assert.equal(r.gap,6.65);assert.equal(r.status,'behind');
  assert.equal(run({...goal,budget:30.65},rows).status,'stopped');
  assert.equal(run({...goal,budget:0},[row('a')]).status,'behind');
  assert.equal(run({...goal,budget:0},rows).status,'stopped');
  const missing=[...rows,ad('c')];
  assert.equal(run(goal,missing).value,null);assert.equal(run(goal,missing).spend,null);
  assert.equal(run({...goal,budget:20},missing).status,'stopped');
  assert.equal(run({budget:60},missing).status,'missing');
  for (const fields of [{currency:'EUR'},{orders:null},{gmv:null}]) assert.equal(run(goal,[row('a',fields)]).value,null);
  assert.equal(run({metric:'profit'}).status,'missing');
  const loss=run({...goal,unitCost:90});
  assert.equal(loss.value,-60);assert.match(loss.next,/成本/);
});

test('份额代理只用同期订单，无分母或分母冲突时保留未知',()=>{
  const share={metric:'share',marketUnits:200};
  const r=run(share);
  assert.equal(r.value,1);assert.equal(r.gap,2);assert.match(r.cautions.join(''),/整体市场份额/);
  assert.equal(run({...share,marketUnits:1}).value,null);
  assert.equal(run({...share,marketUnits:''}).value,null);
  assert.equal(run(share,[row('a'),row('b',{orders:null})]).value,null);
});

test('点击率和点击后下单率按同批分母加权，零点击不等于零转化',()=>{
  const rows=[row('a'),row('b',{views:9000,product_clicks:50,orders:1})];
  assert.equal(run({metric:'ctr'},rows).value,1);
  assert.equal(run({metric:'conversion'},rows).value,3);
  const noClick=[row('a',{product_clicks:0,orders:0})];
  const noOrder=[row('a',{orders:0})];
  assert.equal(run({metric:'ctr'},noClick).value,0);
  assert.equal(run({metric:'conversion'},noClick).value,null);
  assert.equal(run({},noClick).experiment.variable,'proof');
  assert.equal(run({},noOrder).experiment.variable,'cta');
  assert.equal(run({metric:'conversion'},noOrder).value,0);
  for(const metric of ['orders','ctr','conversion']) {
    assert.equal(run({metric},[...rows,row('c',{orders:null,product_clicks:null})]).status,'missing');
  }
});

test('新品无历史数据仍可设计开头实验，模拟回放标明来源且不污染后续诊断',()=>{
  const r=run({},[]);
  assert.equal(r.value,null);assert.equal(r.spend,null);assert.equal(r.status,'missing');assert.equal(r.experiment.variable,'opening');
  const sample=Object.freeze(row('a',{demo:true}));
  const replay=diagnoseSamples(base,[sample]);
  assert.equal(replay.value,2);assert.equal(replay.replay,true);assert.match(replay.cautions.join(''),/模拟/);
  replay.experiment.a='无效';
  assert.notEqual(run({}).experiment.a,'无效');
  assert.equal(run({},[sample]).value,null);
  assert.equal(diagnose({...state([row('a')]),exampleIds:['w']},'w',base,now).n,0);
  assert.equal(run({metric:'ctr'},[]).experiment.metric,'ctr');
  assert.equal(run({metric:'conversion'},[]).experiment.metric,'conversion');
});
