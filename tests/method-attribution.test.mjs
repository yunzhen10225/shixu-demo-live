import test from 'node:test';
import assert from 'node:assert/strict';
import {methods, computeMethodStats, collectWorkStageMethods, recommendStageSlots} from '../public/methods.js';

const card = g => methods.filter(m => m.group === g).map(m => m.id);
const [script, otherScript] = card('04'), [needs, otherNeeds] = card('02');
const [production, otherProduction] = card('05'), [review] = card('07');
const work = {id:'w', platform:'TikTok'};
const results = [
  {id:'n', workId:'w', module:'needs', method_ids:[needs]},
  {id:'s', workId:'w', module:'script', method_ids:[script], basis:{inputs:['n']}},
  {id:'p', workId:'w', module:'production', method_ids:[production], script_id:'s'},
  {id:'r', workId:'w', module:'review', method_ids:[review], script_id:'s'}
];
const snap = {id:'s72', video_id:'v1', work_id:'w', result_id:'s', platform:'TikTok', account:'shop',
  published_at:'2025-01-01T00:00:00Z', captured_at:'2025-01-04T00:00:00Z',
  traffic_source:'自然', views:1000, product_clicks:40, orders:2, retention_3s:45, completion_rate:30};
const vote = {work_id:'w', video_id:'v1', method_id:script, verdict:'up'};
const stats = (snapshots, extra={}) => computeMethodStats({works:[work], results, snapshots, ...extra});

test('同一视频多次采集，仅最接近 72 小时的完整记录贡献一次，不跨快照拼字段', () => {
  const early = {...snap, id:'s24', captured_at:'2025-01-02T00:00:00Z', retention_3s:3};
  const late = {...snap, id:'s96', captured_at:'2025-01-05T00:00:00Z', orders:8};
  const official = {...snap, completion_rate:null};
  for (const rows of [[early,official,late],[late,official,early]]) {
    const map = stats(rows);
    assert.deepEqual(map,stats([official]));
    assert.equal(map.get(script).observations,1);
    assert.equal(map.get(production).observations,0);
    assert.equal(map.get(needs).ordersSum,2);
    assert.equal(map.get(review).delta,0);
    assert.match(map.get(script).badge,/自然/);
    assert.doesNotMatch(map.get(script).badge,/实测有效|曾踩坑/);
  }
  assert.equal(stats([early]).get(script).delta,0);
});

test('付费、混合、不明来源、冲突数据、演示与测试记录均不改变自动推荐', () => {
  for (const patch of [{traffic_source:'付费'}, {traffic_source:'混合'}, {traffic_source:'未知'},
    {traffic_source:'广告',ad_cost:20}, {ad_cost:1}, {demo:true}, {source:'test'}, {source:'模拟'},
    {result_id:'missing'}, {account:''}, {views:0}]) {
    assert.deepEqual(stats([{...snap, ...patch}]),stats([]), JSON.stringify(patch));
  }
  assert.deepEqual(stats([snap,{...snap, id:'conflict', account:'other'}]),stats([]));
});

test('缺数据与真实零值分开，只有盲评时不增加实绩计数或推荐分', () => {
  const lack = {...snap,retention_3s:null,completion_rate:null,product_clicks:null,orders:null,blind_score_v0:99};
  for (const row of stats([lack]).values()) {
    assert.equal(row.observations,0);
    assert.equal(row.delta,0);
    assert.equal(row.uses,1);
    assert.equal(row.avgScore,99);
  }
  const zero = stats([{...lack,retention_3s:0,product_clicks:0,orders:0}]);
  assert.equal(zero.get(script).avgRetention3s,0);
  assert.equal(zero.get(needs).ordersCount,1);
  assert.match(zero.get(needs).badge,/订单 0/);
  assert.equal(zero.get(production).avgCompletion,null);
  assert.ok(zero.get(script).delta<0);
});

test('人工选择独立于自动表现，撤销后不残留，重复导入采用最后一次有效判断', () => {
  const paid = [{...snap,traffic_source:'付费',ad_cost:1}];
  const down = {...vote, verdict:'down', updated_at:'2025-01-06T00:00:00Z'};
  const up = {...vote, created_at:'2025-01-05T00:00:00Z'};
  for (const votes of [[down,up,up],[up,up,down]]) {
    const map = stats(paid,{method_feedback:votes}), row=map.get(script);
    assert.deepEqual([row.up,row.down,row.observations,row.delta],[0,1,0,-3.5]);
    assert.match(row.badge,/人工/);
    const reason = recommendStageSlots({module:'script'},map).flatMap(s=>s.ranked).find(r=>r.method.id===script).reason;
    assert.doesNotMatch(reason,/实测|踩坑/);
  }
  assert.equal(stats(paid).get(script).delta,0);
  assert.equal(stats([{...snap,captured_at:'2025-01-02T00:00:00Z'}],{method_feedback:[vote]}).get(script).delta,3);
  for(const patch of [{demo:true},{source:'模拟'},{source:'test'},{result_id:'missing'}]){
    assert.equal(stats([{...snap,...patch}],{method_feedback:[vote]}).get(script).up,0);
  }
  const invalid = [{...vote,demo:true},{...vote,method_id:otherScript},{...vote,video_id:'orphan'},
    {...vote,work_id:'other'},{...vote,result_id:'other'}];
  assert.deepEqual(stats(paid,{method_feedback:invalid}),stats(paid));
});

test('旧稿和手改稿沿用录入时的调研，不借用其他版本的制作、复盘或当前预选', () => {
  const changed = {...work,strategy:{stageMethods:{needs:[otherNeeds],script:[otherScript],production:[otherProduction]}}};
  const manual = {id:'s2',workId:'w',module:'script',mode:'manual',parent_id:'s',method_ids:[script]};
  const state = {works:[changed], results:[
    {...results[0],id:'n2',method_ids:[otherNeeds]}, {...results[2],id:'p2',script_id:'s3',method_ids:[otherProduction]},
    {...results[3],id:'r2',script_id:'s3'}, manual, ...results.slice(0,2)
  ], snapshots:[{...snap,result_id:'s2'}]};
  const expected = {needs:[needs],script:[script],production:[],review:[]};
  assert.deepEqual(collectWorkStageMethods(state,changed,manual),expected);
  assert.deepEqual(collectWorkStageMethods(state,changed,results[1]),expected);
  const map=computeMethodStats(state);
  assert.ok(map.get(needs).delta>0);
  assert.equal(map.get(otherNeeds).delta,0);
  assert.equal(map.get(otherProduction).delta,0);
  assert.equal(map.has(otherScript),false);
  const old = {...results[1],method_ids:[],basis:{inputs:['missing']}};
  assert.deepEqual(collectWorkStageMethods(state,changed,old),{needs:[],script:[],production:[],review:[]});
});

test('同稿多次独立发布按视频观察，用过一张卡不等于一条有效样本', () => {
  const others = Array.from({length:5}, (_,i)=>({...snap, id:'other-'+i, video_id:'vv'+i}));
  const map = stats([snap,...others]);
  const row = map.get(script);
  assert.deepEqual([row.uses,row.observations,row.retentionCount,row.delta], [1,6,6,9]);
  assert.equal(map.get(needs).ordersSum,12);
});

test('复盘记录必须指向当前快照，发布后追加的制作方法不分享既有表现', () => {
  const [n,s,p,r] = results;
  const wrongReview = {...r,basis:{snapshot_id:'different'}};
  const afterPublish = {...p,created_at:'2025-01-02T00:00:00Z'};
  const map = stats([snap],{results:[n,s,afterPublish,wrongReview]});
  assert.equal(map.get(production).delta,0);
  assert.equal(map.get(review).observations,0);
  const exact = {...r,id:'r-exact',basis:{snapshot_id:snap.id,inputs:['p']}};
  const other = {...p,id:'p2',method_ids:[otherProduction]};
  const same = stats([snap],{results:[n,s,other,p,wrongReview,exact]});
  assert.equal(same.get(review).observations,1);
  assert.equal(same.get(production).observations,1);
  assert.equal(same.get(otherProduction).observations,0);
});
