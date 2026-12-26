import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validatePlan,comparePair,compareExperiment} from '../public/business-experiment.js';

const fields={
  variable:'opening',hypothesis:'直接展示使用场景能提高点击率。',a:'从包装开始',b:'从使用场景开始',
  metric:'ctr',minSample:1000,minLift:0.3
};
const plan={...fields,createdAt:'2026-08-01T08:00Z',confirmed:true,aId:'a',bId:'b'};
const now=Date.parse('2026-08-10T00:00Z');
const a={
  id:'a',work_id:'w',result_id:'r',video_id:'videoA',account:'@a',traffic_source:'自然推荐',
  published_at:'2026-08-02T12:00Z',captured_at:'2026-08-05T12:00Z',views:1000,product_clicks:25,
  orders:1,retention_3s:40
};
const b={
  ...a,id:'b',video_id:'videoB',published_at:'2026-08-03T12:00Z',captured_at:'2026-08-06T12:30Z',
  product_clicks:28,orders:0,retention_3s:35
};
const state=(snapshots=[a,b])=>({
  works:[{id:'w',platform:'TikTok'},{id:'else',platform:'TikTok'}],
  results:[{id:'r',workId:'w',module:'script'},{id:'second',workId:'w',module:'script'},
    {id:'third',workId:'else',module:'script'}],snapshots
});
const run=(patch={},snapshots)=>compareExperiment(state(snapshots),'w',{...plan,...patch},now);

test('表单去除绑定字段并规范数字，拒绝无效实验条件',()=>{
  assert.deepEqual(validatePlan({...plan,a:' 从包装开始 ',minSample:'1000',minLift:'.3'}),fields);
  for (const patch of [{variable:'other'},{metric:'orders'},{a:' '},{hypothesis:''},{a:'a  b',b:'A B'},
    {minSample:0},{minSample:1.1},{minSample:Infinity},{minSample:'0x10'},{minSample:true},
    {minLift:0},{minLift:null},{minLift:101},{minLift:' '},{minLift:'NaN'}]) {
    assert.throws(()=>validatePlan({...plan,...patch}));
  }
});

test('不同剪辑可以共用一个脚本版本，平台缺失时继承作品，差值按 B 减 A 的百分点计算',()=>{
  const input=state(), before=structuredClone(input);
  const r=compareExperiment(input,'w',plan,now);
  assert.deepEqual(input,before);
  assert.deepEqual([r.status,r.winner,r.delta,r.baseA,r.baseB],['directional','b',0.3,1000,1000]);
  assert.match(r.reasons.join(''),/一对视频/);
  assert.equal(run({minLift:0.31}).status,'flat');
  assert.equal(run({minLift:0.31}).winner,null);
  assert.equal(run({},[a,{...b,result_id:'second'}]).winner,'b');
  assert.equal(run({aId:'b',bId:'a'}).delta,-0.3);
  assert.equal(run({metric:'retention_3s'}).winner,'a');
});

test('转化率分母用商品点击而非播放，真实零订单保留，样本不足不判胜',()=>{
  const conversion={...fields,metric:'conversion'};
  const small=comparePair(conversion,a,b);
  assert.deepEqual([small.a,small.b,small.baseA,small.baseB,small.status,small.winner],[4,0,25,28,'insufficient',null]);
  const ready=comparePair({...conversion,minSample:25},a,b);
  assert.equal(ready.winner,'a');
  assert.equal(ready.delta,-4);
  for(const patch of [{orders:null},{orders:1.5},{product_clicks:0},{product_clicks:NaN},{orders:1000}]) {
    const r=comparePair({...conversion,minSample:1},a,{...b,...patch});
    assert.deepEqual([r.b,r.delta,r.status,r.winner],[null,null,'insufficient',null]);
  }
  assert.equal(comparePair({...fields,metric:'retention_3s'},a,{...b,retention_3s:101}).winner,null);
  assert.equal(comparePair(fields,a,null).status,'waiting');
});

test('只接受该作品的独立合格记录，历史、演示、其他作品不能被替代或借用',()=>{
  assert.equal(run({aId:''}).status,'waiting');
  assert.equal(run({aId:'unknown'}).status,'blocked');
  assert.equal(run({aId:'b'}).status,'blocked');
  assert.equal(run({},[a,b,{...b,id:'earlier',captured_at:'2026-08-06T12:00Z'}]).status,'blocked');
  assert.equal(run({},[a,{...b,captured_at:'2026-08-04T12:00Z'}]).status,'waiting');
  for(const patch of [{work_id:'else',result_id:'third'},{demo:true},{source:'test'},
    {result_id:null},{video_id:a.video_id},{captured_at:'2026-08-11T12:00Z'}]) {
    const r=run({},[a,{...b,...patch}]);
    assert.deepEqual([r.status,r.winner,r.b],['blocked',null,null]);
  }
});

test('来源、账号、采集时长和花费对齐，沿用小于一小时的时长差',()=>{
  for(const patch of [{traffic_source:'广告'},{platform:'Instagram'},{account:'@other'},
    {captured_at:'2026-08-06T13:00Z'}]) {
    assert.equal(run({},[a,{...b,...patch}]).status,'blocked');
  }
  const paid=[a,b].map(s=>({...s,traffic_source:'广告',ad_cost:50}));
  assert.equal(run({},paid).status,'directional');
  for(const ad_cost of [undefined,49,0]) assert.equal(run({},[paid[0],{...paid[1],ad_cost}]).winner,null);
  assert.equal(run({},[a,b].map(s=>({...s,traffic_source:'直播'}))).status,'blocked');
});

test('事后建计划、未确认单变量时能查看数值但没有胜负结论',()=>{
  for(const patch of [{createdAt:'2026-08-02T12:00:01Z'},{createdAt:null},{createdAt:'2026-02-30T00:00Z'},
    {confirmed:false},{confirmed:'true'}]) {
    const r=run(patch);
    assert.deepEqual([r.status,r.winner,r.delta],['blocked',null,0.3]);
    assert.match(r.headline,/回看/);
  }
});

test('留存与下游指标相反时先核对，缺失不填零，按比例比较',()=>{
  const p={...fields,metric:'retention_3s'};
  const left={views:1000,retention_3s:30,product_clicks:50,orders:2};
  const right={views:1000,retention_3s:35,product_clicks:20,orders:1};
  const conflict=comparePair(p,left,right);
  assert.equal(conflict.guard,'conflict');
  assert.match(conflict.headline,/商品点击率/);
  assert.match(conflict.next,/暂缓放大/);
  assert.equal(comparePair(p,right,left).guard,'conflict');
  assert.equal(comparePair(p,left,{...right,product_clicks:60,orders:null}).guard,'unknown');
  assert.equal(comparePair(p,{...left,views:3000},{...right,product_clicks:25}).guard,undefined);
  assert.equal(comparePair(p,left,{...right,views:20}).status,'insufficient');
});
