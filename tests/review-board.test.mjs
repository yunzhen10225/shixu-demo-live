import {followups} from '../public/followup-data.js';
import {reviewBoard} from '../public/review-board.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selectReviewSamples,isOrganicSnapshot} from '../public/review-samples.js';
import {funnel,reviewCounts} from '../public/review-funnel.js';
import {snapshot} from '../public/flow.js';

const now=Date.parse('2026-01-07T00:00:00Z');
const time=h=>new Date(now+(h-120)*3600000).toISOString();
const data=snapshots=>({works:[{id:'w',platform:'TikTok'}],results:[{id:'r',module:'script',workId:'w',stale:true},{id:'s',module:'script',workId:'w'}],snapshots});
const row=(id,h=72,extra={})=>({id,work_id:'w',result_id:'r',account:'test-account',video_id:'10002',
  traffic_source:'自然推荐',published_at:time(0),captured_at:time(h),window_hours:999,views:100, ...extra});
const pick=rows=>selectReviewSamples(data(rows),now);

test('同一视频按实际采集时刻只选一次，不把历史补采当多条发布',()=>{
 const all=[row('later',110,{orders:4}),row('early',12),row('first',72,{orders:null})];
 const before=structuredClone(all);
 const result=pick(all);
 assert.deepEqual(result.eligible,[all[2]]);
 assert.equal(funnel(result.eligible).orders.value,null);
 assert.deepEqual(result.rows.map(r=>r.kind),['history','history','eligible']);
 assert.deepEqual(all,before);
 assert.equal(pick([row('early',11)]).rows[0].kind,'due');
 assert.equal(pick([row('future',121)]).rows[0].kind,'check');
 assert.equal(selectReviewSamples(data([row('a',20)]),Date.parse(time(40))).rows[0].kind,'waiting');
});
test('不接纳缺口、模拟记录与矛盾来源，保留付费数据单独观察',()=>{
 for(const change of [{source:'测试数据'},{source:'Test_record'},{demo:true},{test:true},{source:'模拟数据'},
   {result_id:null},{work_id:'x'},{account:''},{traffic_source:'自然+广告'},{traffic_source:'非自然'},{traffic_source:'TikTok 公开回流'},
   {traffic_source:'自然流量',ad_cost:21},{views:null},{views:0},{platform:'其他平台'}]){
   assert.equal(pick([row('a',72,change)]).eligible.length,0,JSON.stringify(change));
 }
 for(const change of [{result_id:'s'},{account:'b'},{published_at:time(1)},{traffic_source:'广告'}]){
   const r=pick([row('a',72),row('b',78,change)]);
   assert.deepEqual(r.rows.map(x=>x.kind),['conflict','conflict']);
 }
 const paid=row('a',74,{traffic_source:'付费广告',ad_cost:300});
 assert.equal(pick([paid]).eligible.length,1);
 assert.equal(isOrganicSnapshot(paid),false);
 for(const name of ['views','product_clicks','orders']){
   assert.throws(()=>snapshot(data([]),{...row('x'),[name]:1.5}),/非负整数/);
 }
 const imported=snapshot(data([]),{...row('x'),source:'test'});
 assert.equal(imported.demo,true);
});
test('汇总点击率是同批有效点击总数除以播放总数，零值与缺失分开',()=>{
 const result=funnel([
   {views:100,product_clicks:0,orders:0,traffic_source:'自然'},
   {views:900,product_clicks:20,orders:1,traffic_source:'自然'},
   {views:400,product_clicks:null,orders:null,traffic_source:'广告'},
   {views:100,product_clicks:10,orders:null,traffic_source:'广告'}
 ]);
 assert.deepEqual(result.views,{n:4,value:1500});
 assert.equal(result.sources[0].ctr.value,2);
 assert.equal(result.ctr.bottom,1100);
 assert.equal(result.conversion.bottom,20);
 assert.equal(result.conversion.value,5);
 assert.equal(result.sources[1].conversion.value,null);
 assert.deepEqual(funnel([{views:100,product_clicks:0}]).ctr.value,0);
 assert.equal(funnel([]).ctr.value,null);
});
test('自然和广告各自转化不变，整体转化仍可能随结构变化',()=>{
 const month=n=>funnel([{views:6000000,product_clicks:150000,orders:7800,traffic_source:'自然流量'},
  {views:4000000,product_clicks:n,orders:n/100,traffic_source:'广告'}]);
 const a=month(60000),b=month(70000);
 assert.deepEqual(a.sources.map(s=>s.conversion.value),b.sources.map(s=>s.conversion.value));
 assert.equal(a.conversion.value,4);
 assert.equal(b.conversion.value.toFixed(2),'3.86');
 assert.deepEqual(reviewCounts(pick([row('a'),row('test',72,{source:'模拟'}),row('b',73)]).rows),{total:2,eligible:1,attention:0,waiting:0});
});

test('跟进和复盘使用一致的冲突判定',()=>{
  for(const snapshots of [[row('a'),row('b',75,{traffic_source:'广告'})],[row('a',74,{ad_cost:30})]]){
    assert.equal(followups(data(snapshots),now)[0].status,'check');
    assert.equal(pick(snapshots).eligible.length,0);
  }
});
test('按单条广告记录计算投入产出比和每单广告费，缺失数据不估算',()=>{
  const html = fields => {
    const state=data([row('ad',72,{traffic_source:'付费广告',...fields})]);
    return reviewBoard(state,selectReviewSamples(state,now).rows,{},{esc:x=>x,icon:()=>'',workList:()=>''});
  };
  const ok=html({orders:2,gmv:850,ad_cost:200});
  assert.match(ok,/广告投入产出比 4\.25 倍/);
  assert.match(ok,/每单广告费 100\.00/);
  assert.doesNotMatch(html({orders:0,ad_cost:50}),/每单广告费 \d|广告投入产出比 \d|Infinity|NaN/);
  assert.doesNotMatch(html({orders:2,ad_cost:0,gmv:100}),/每单广告费 \d|广告投入产出比 \d|Infinity|NaN/);
});
