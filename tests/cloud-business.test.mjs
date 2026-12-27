import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {cloudStore} from '../cloud/store.mjs';
import {cloudBusiness} from '../cloud/business.mjs';
import {createProductFlow} from '../companion/product-workflow.mjs';
import {sessionDiagnosis} from '../public/business.js';

const goal={metric:'ctr',target:2,start:'2025-01-01',end:'2025-01-31',traffic:'organic'};
const plan={variable:'opening',metric:'ctr',hypothesis:'首句效果',a:'A',b:'B',minSample:100,minLift:1};
const publication={video_id:'123',published_at:'2025-01-05T10:00:00Z',captured_at:'2025-01-08T10:00:00Z',
  account:'@test',traffic_source:'自然推荐',views:200,product_clicks:10};
const reference={video_id:'456',url:'https://www.tiktok.com/@store/video/456',
  captured_at:'2025-01-08T10:00:00Z',views:0,likes:0,mode:'sandbase_live',platform:'tiktok'};

async function setup(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const open=()=>cloudStore({exec:(query,...args)=>db.prepare(query).all(...args)}).ops;
  const flow=createProductFlow(open(),{stage:async ({work})=>work.module==='needs'?
    {report:'测试调研',structured:{kind:'needs',pains:[{tag:'收纳'}],real_scenes:[{scene_name:'出门'}]}}:
    {report:'测试脚本',structured:{kind:'script',shots:[{time_range:'0–3s',visual:'拿起',voiceover:'A'}]}}});
  const create=async requestId=>(await flow.begin({via:'feishu',requestId,actor:'private',thread:'conversation',
    text:'新品：折叠水碗，面向美国 TikTok，先调研再写 15 秒英文脚本'}).done);
  const {id,drafts}=await create('first-message');
  const read=()=>cloudBusiness(open(),id).state;
  const post=(kind,body)=>cloudBusiness(open(),id,{kind,body});
  const action=body=>post('business',{workId:id,token:read().business[0]?.token,...body});
  return {open,create,flow,id,read,post,action,result_id:drafts[0].id};
}

test('飞书同一作品持久化目标、实验脚本和过程，不覆盖主档和后续改稿',async t=>{
  const {open,id,flow,action,read,post}=await setup(t);
  const first=action({action:'goal',goal});
  assert.equal(first.result.persisted,true);
  const saved=action({action:'plan',plan}).state.business[0];
  assert.throws(()=>post('business',{token:first.state.business[0].token,action:'diagnose'}),/更新/);
  action({action:'scripts',planId:saved.plans[0].id,before:'拿起杯子',after:'展开水碗'});
  const s=read();
  assert.equal(s.business[0].plans[0].scripts.a,s.results.find(r=>r.group==='a').id);
  assert.equal(s.results.filter(r=>r.mode==='experiment').length,2);
  assert.ok(s.process_events.some(e=>e.title.includes('锁定单变量实验')));
  assert.equal(open().work(id).revision,1);
  assert.equal(flow.get(id).stale,false);
  await flow.revise({id,via:'feishu',requestId:'update-message',version:1,change:'修改首句'}).done;
  const scripts=read().results.filter(r=>r.module==='script');
  assert.equal(scripts.length,4);
  assert.equal(new Set(scripts.map(r=>r.revision)).size,4);
  assert.equal(scripts[0].version,2);
  assert.equal(flow.get(id).drafts.length,2);
  assert.doesNotMatch(JSON.stringify(read()),/conversation|requestKey|actorKey/);
});

test('视频链接只提供当前实验的两组稿和最新独立稿，分镜版号与组别跨入口一致',async()=>{
  const {scriptLabel,publicationScripts}=await import('../public/business.js');
  const {cloudPanel}=await import('../public/cloud-business.js');
  const {versionSelect}=await import('../public/desk.js');
  const workId='one';
  const draft={id:'d2',workId,module:'script',revision:4,exploratory:true,version:2};
  const a={id:'a',workId,planId:'p',module:'script',mode:'experiment',group:'a',revision:5,stale:true};
  const b={...a,id:'b',group:'b',revision:6};
  const plan={id:'p',sourceVersion:2,sourceDraftId:draft.id,scripts:{a:a.id,b:b.id}};
  const old={...a,id:'old',planId:'before',revision:2};
  const d1={...draft,id:'d1',version:1,revision:1,stale:true};
  const state={works:[{id:workId,title:'示例'}],results:[draft,d1,old,b,a,{...a,id:'wrong',workId:'other',stale:false}],
    business:[{workId,plans:[plan,{id:'before',sourceDraftId:d1.id,sourceVersion:1,scripts:{a:'old'}}]}],
    snapshots:[{result_id:b.id,video_id:'demo'}],references:[],process_events:[]};
  const options=()=>publicationScripts(state,workId).map(r=>r.id);
  assert.deepEqual(options(),['a','b','d2']);
  assert.equal(scriptLabel(state,a),'分镜第 2 版 · A 组');
  assert.equal(scriptLabel(state,b),'分镜第 2 版 · B 组');
  assert.equal(scriptLabel(state,old),'分镜第 1 版 · A 组');
  assert.match(versionSelect('a',state,true),/value="a" selected>示例 · 分镜第 2 版 · A 组/);
  assert.match(cloudPanel(state),/分镜第 2 版 · B 组 · demo/);
  assert.doesNotMatch(scriptLabel(state,{...a,id:'wrong'}),/分镜第 2 版/);
  b.failed=true;assert.deepEqual(options(),['a','d2']);
  plan.closed={decision:'pause'};assert.deepEqual(options(),['d2']);
});

test('公开链接读到的播放量只归到选中的执行稿，不继承目标来源，不补造点击与订单',async t=>{
  const {businessRequest}=await import('../cloud/business-route.mjs');
  const {publicationScripts}=await import('../public/business.js');
  const {open,id,read,action}=await setup(t);
  action({action:'goal',goal});
  const saved=action({action:'plan',plan}).state.business[0];
  action({action:'scripts',planId:saved.plans[0].id,before:'准备好样品',after:'放下水碗'});
  const [a,b]=publicationScripts(read(),id);
  const submit=async(r,traffic_source)=>{
    const now=new Date().toISOString();
    const url='https://www.tiktok.com/@store/video/'+(r.group==='a'?'123456789011':'123456789012');
    const body={kind:'social',body:{url,use:'publication',result_id:r.id,traffic_source}};
    const request=new Request('https://example.org/agent?id='+id,{method:'POST',body:JSON.stringify(body)});
    return businessRequest(request,open(),{},x=>x,async link=>({url:link,video_id:link.split('/').pop(),author:'store',
      platform:'TikTok',mode:'tiktok_public',views:500,posted_at:now,published_at:now,captured_at:now}));
  };
  const first=await submit(a,'');
  assert.equal(first.result?.result_id,a.id,first.error);
  assert.equal(first.result.traffic_source,'未知');
  assert.equal(first.result.views,500);
  assert.ok(first.result.product_clicks==null&&first.result.orders==null);
  const second=await submit(b,'自然推荐');
  assert.equal(second.result?.result_id,b.id,second.error);
  assert.equal(second.result.traffic_source,'自然推荐');
  assert.equal(read().snapshots.length,2);
});

test('历史观察保留缺项与真实零值，不能成为实验样本或写入归因字段',async t=>{
  const {read,post,action,result_id}=await setup(t);
  action({action:'goal',goal});
  const {result}=post('reference',{...reference,orders:82,result_id});
  assert.equal(result.likes,0);
  assert.equal(result.comments,null);
  assert.equal(result.shares,null);
  assert.equal(result.published_at,null);
  assert.equal(result.orders,undefined);
  assert.equal(result.result_id,undefined);
  assert.throws(()=>post('reference',reference),/已保存/);
  for(const invalid of [{views:null},{views:-1},{likes:-1},{demo:true},{url:'javascript:alert(1)'}])
    assert.throws(()=>post('reference',{...reference,...invalid}));
  const s=read();
  assert.equal(s.references.length,1);
  assert.equal(s.snapshots.length,0);
  assert.equal(sessionDiagnosis(s,s.business[0]).n,0);
  assert.throws(()=>post('snapshot',{result_id,video_id:'456',captured_at:new Date().toISOString(),views:3}),/历史参考/);
});

test('手填数据按实际版本复盘，禁止串作品、伪造来源或用过去的视频填入新稿',async t=>{
  const {read,post,action,create,open,id,result_id,flow}=await setup(t);
  const other=await create('other-message');
  const body={...publication,result_id};
  assert.throws(()=>post('snapshot',body),/早于脚本/);
  assert.throws(()=>post('snapshot',{...body,result_id:other.drafts[0].id}),/本作品/);
  assert.throws(()=>post('business',{workId:other.id,action:'goal',goal}),/作品编号/);
  assert.throws(()=>post('snapshot',{...body,source:'sandbase_live'}),/手填/);
  assert.throws(()=>post('snapshot',{...body,demo:true}));
  assert.throws(()=>cloudBusiness(open(),open().createWork({title:'没有云端任务'}).id));
  const run=open().get('product_run',id);
  run.drafts[0].created_at='2025-01-01T00:00:00Z';
  open().save('product_run',run);
  action({action:'goal',goal});
  const {result}=post('snapshot',{...body,prior_captures:[{views:999}],id:'forged'});
  assert.equal(result.work_id,id);
  assert.equal(result.source,'manual');
  assert.equal(result.prior_captures,undefined);
  assert.equal(result.orders,null);
  assert.notEqual(result.id,'forged');
  assert.throws(()=>post('snapshot',body),/已保存/);
  const s=action({action:'diagnose'}).state;
  assert.equal(s.business[0].reports[0].report.value,5);
  assert.equal(s.business[0].reports[0].evidence[0].id,result.id);
  assert.equal(read().snapshots.length,1);
  assert.equal(flow.get(id).drafts[0].status,'draft');
  assert.deepEqual(cloudBusiness(open(),other.id).state.snapshots,[]);
});
