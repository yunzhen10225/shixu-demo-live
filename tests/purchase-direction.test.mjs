import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {cloudStore} from '../cloud/store.mjs';
import {cloudBusiness,businessContext} from '../cloud/business.mjs';
import {createProductFlow,stagePayload,rotateRequest} from '../companion/product-workflow.mjs';
import {parseProductRequest} from '../public/product-brief.js';
import {proofExperiment,experimentLines} from '../public/purchase-direction.js';
import {buildContext,readStrategy} from '../lib/stage.mjs';

const text='新品：英规电子琴套件，面向英国 TikTok，先调研再写满15秒英文脚本，A/B只换首句。\n卖家说明：UK models only. Sustain pedal is not included.';
const needs={kind:'needs',pains:[{tag:'缺少配件'}],real_scenes:[{scene_name:'练琴前'}]};
const script=m=>({kind:'script',hook_line:'Missing something?',duration_seconds:15,
  hook_ab_variants:[{hook_line:'Where is the pedal?'}],
  shots:['0–3s','3–9s','9–15s'].map((time_range,i)=>({time_range,visual:[m.trigger,m.proof,m.decision][i],voiceover:['Missing something?',m.key==='missing'?'Read the parts list.':'Look at the version.','Compare your options.'][i]}))});

test('同一调研可以探索两种购买决定，资料例外始终相同，旧稿和下个动机不进入模型',()=>{
 const item={id:'work-piano',...parseProductRequest(text),research:{id:'r',workId:'work-piano',structured:needs},drafts:[]};
 const first=stagePayload(item,'script');
 const a=first.work.script_plan.motive;
 item.drafts.push({motive:a,structured:script(a)});
 const second=stagePayload(item,'script',rotateRequest);
 const b=second.work.script_plan.motive;
 assert.equal(a.next,b.question);
 for(const k of ['key','proof','decision'])assert.notEqual(a[k],b[k]);
 assert.deepEqual(first.work.script_plan.subtitle,second.work.script_plan.subtitle);
 assert.equal(second.work.prior_draft,undefined);
 const msg=buildContext(first,readStrategy(first.work),[],{}).userPrompt;
 assert.ok(!msg.includes(a.next));
 assert.ok(msg.includes(a.proof));
 const edit=stagePayload(item,'script','改最后一句',undefined,true);
 assert.equal(edit.work.script_plan.motive,undefined);
 assert.deepEqual(edit.work.prior_draft,script(a));
});
test('证明画面实验从作品带入，一处有差别，未发布不判胜，锁定后禁止换动机',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const {ops}=cloudStore({exec:(query,...args)=>db.prepare(query).all(...args)});
 const flow=createProductFlow(ops,{stage:async ({work})=>({structured:work.module==='needs'?needs:script(work.script_plan.motive),report:'测试'}),businessContext:id=>businessContext(ops,id)});
 const item=await flow.begin({via:'workbench',requestId:'music-fixture',text}).done;
 const {id}=item,d=item.drafts[0],e=proofExperiment(d);
 assert.match(experimentLines(d).join(' '),/72 小时/);
 const read=()=>cloudBusiness(ops,id).state;
 const action=b=>cloudBusiness(ops,id,{kind:'business',body:{...b,token:read().business[0]?.token}}).state;
 action({action:'goal',goal:{metric:'ctr',traffic:'organic',target:4,start:'2025-01-01',end:'2025-01-31'}});
 const body={action:'plan',sourceDraftId:d.id,plan:{...e,minLift:0.3,minSample:1000}};
 assert.throws(()=>action({...body,sourceDraftId:'other'}),/引用/);
 const p=action(body).business[0].plans[0];
 assert.equal(p.sourceDraftId,d.id);
 assert.equal(p.sourceVersion,1);
 assert.ok(flow.get(id).locked);
 assert.throws(()=>flow.revise({id,version:1,rotate:true,via:'workbench',requestId:'music-rotate'}),/锁定/);
 const state=action({action:'scripts',planId:p.id,before:e.before,after:e.after,evidence:e.evidence});
 const pair=state.results.filter(r=>r.planId===p.id);
 assert.equal(pair.length,2);
 for(const g of pair){
   assert.deepEqual(g.basis.inputs,[d.id]);
   assert.equal(g.report,[e.before,p[g.group],e.after].join('\n\n'));
   assert.equal(g.status,'ready');
 }
 assert.deepEqual(state.business[0].plans[0].pairs,[]);
 assert.equal(state.snapshots.length,0);
});

test('没有实测的外观对比以观察任务开场，不能预设搭配结果',async()=>{
 const {outline}=await import('../public/script-plan.js');
 const motive={key:'finish',trigger:'样件同框',proof:'比较光泽',decision:'观察远景'};
 const work={title:'车门盖板',subtitle:[],seller:{identifiers:[],cues:[]}};
 const build=language=>outline(work,{key:'finish'},language,motive);
 assert.match(build('en-US')[0].voiceover,/^Watch /);
 assert.doesNotMatch(build('en-US')[0].voiceover,/match|same|blend/i);
});

test('缺件限定从商品原页完整进入证明镜和结果，首句留在时长内',()=>{
 const item={id:'work-piano',...parseProductRequest(text),research:{id:'r',workId:'work-piano',structured:needs},drafts:[]};
 const input=stagePayload(item,'script'),plan=input.work.script_plan;
 assert.equal(plan.motive.key,'missing');
 assert.ok(plan.beats[0].voiceover.split(/\s+/).length<=7);
 assert.match(plan.beats[1].visual,/商品原页/);
 assert.ok(plan.beats[1].visible_result.includes(plan.subtitle.find(s=>s.includes('not included'))));
});

test('核对编号和接口的结尾给出下一步，不重复第二镜的比对指令',async()=>{
 const {outline}=await import('../public/script-plan.js');
 for(const key of ['trace','connector']){
  const plan={subtitle:[],seller:{identifiers:[],cues:[]}};
  const beats=outline(plan,{key},'en-US',{key,trigger:'定位',proof:'对照',decision:'下一步'});
  if(key==='trace')assert.ok(beats[0].voiceover.split(' ').length<=7);
  assert.match(beats[2].voiceover,key==='trace'?/seller/:/Photograph/);
 }
});
