import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseProductRequest} from '../public/product-brief.js';
import {stagePayload} from '../companion/product-workflow.mjs';
import {stagePrompt} from '../companion/product-stage.mjs';
import {buildContext,readStrategy} from '../lib/stage.mjs';
import {previewPlan,placeCaption} from '../public/script-plan.js';

function fixture(extra,task='写满15秒英文脚本，A/B 只改首句'){
  const req=parseProductRequest('新品：车用置物架，面向美国 TikTok，先调研再'+task+'。\n'+extra);
  return {...req,id:'work-fixture',drafts:[],research:{workId:'work-fixture',id:'r1',revision:1,structured:{
    pains:[{tag:'会挡住后门吗',summary_zh:'不能带入的推论'}],real_scenes:[{scene_name:'停车后'}],
    stage0_verdict:{rationale:'安装只需5秒，承重9999kg，不能带入'}
  }}};
}
const context=p=>buildContext(p,readStrategy(p.work),[],{max_duration_seconds:15});
test('原资料保存在作品和调研，不会通过旧报告、标签或通用模板绕回写稿',()=>{
  const item=fixture('卖家标注：Waterproof, 777lbs capacity, 0-6" Adjustable. Not compatible with 2018 Sport.');
  const p=stagePayload(item,'script');
  assert.match(p.previous_results[0].structured.stage0_verdict.rationale,/9999/);
  assert.match(item.brief,/777/);
  const {systemPrompt,userPrompt}=context(p);
  assert.doesNotMatch(systemPrompt,/2–3 个不同备选/);
  assert.match(systemPrompt,/唯一的 B/);
  for(const input of [userPrompt,stagePrompt(p,{text:'方法'})]){
    assert.doesNotMatch(input,/777|Waterproof|9999|0-6|不能带入/i);
    assert.match(input,/Not for 2018 Sport/);
    assert.match(input,/停车后/);
    assert.match(input,/会挡住后门吗/);
  }
  assert.equal(p.work.plan_summary,previewPlan(item));
  assert.deepEqual(JSON.parse(userPrompt).第二镜必须出现的卖家限定字幕,['Not for 2018 Sport']);
});
test('无实测就不要求机械演示，补证后仅取有出处的实测，拒绝项不从旧标签回流',()=>{
  const item=fixture('商品说明：Fold-up carrier, 550lbs capacity, US Domestic Vehicles Only.');
  const angle={key:'action',action:'按下锁销',label:'活动空间'};
  assert.doesNotMatch(context(stagePayload(item,'script','',angle)).userPrompt,/按下锁销|550/);
  item.factNotes=[{kind:'measured',claim:'样车停稳后后门可打开',source:'视频1'},
    {kind:'measured',claim:'可以飞'}, {kind:'rejected',claim:'550lbs',source:'样车记录'}];
  const {userPrompt}=context(stagePayload(item,'script','',angle));
  assert.match(userPrompt,/样车停稳后后门可打开/);
  assert.doesNotMatch(userPrompt,/可以飞|550lbs/);
});
test('改稿保留指定镜头、锁定台词和上版，常规创作仍有多开头和结尾',()=>{
  const item=fixture('卖家标注：No motor included.','写满15秒英文脚本，固定四个镜头');
  item.drafts.push({structured:{shots:[{voiceover:'Original voice'}]}});
  const p=stagePayload(item,'script','只换结尾',undefined,true);
  p.work.locked_opening={a:'Before packing?',b:'Open it?'};
  const {userPrompt,systemPrompt}=context(p);
  assert.match(userPrompt,/Before packing/);
  assert.match(userPrompt,/Original voice/);
  assert.match(userPrompt,/只换结尾/);
  assert.doesNotMatch(userPrompt,/三个连贯镜头/);
  assert.doesNotMatch(systemPrompt,/2–3 个不同备选/);
  assert.match(context({work:{module:'script',title:'普通创作'}}).systemPrompt,/2–3 个不同备选/);
});

test('先写定资料镜头和缺件原句，不从缺件推断旧件复用，也不让接口尺寸变成实测',()=>{
  const kit=fixture('商品资料：Charger sold separately.');
  const [start,proof,end]=stagePayload(kit,'script').work.script_plan.beats;
  assert.equal(start.time_range,'0–3s');
  assert.equal(proof.voiceover,'The listing says: Charger sold separately.');
  assert.match(end.visual,/均未知/);
  const rack=fixture('商品资料：Folding rack for 2" receiver.');
  const beats=stagePayload(rack,'script').work.script_plan.beats;
  assert.match(beats[1].visual,/资料字幕由工作台另排/);
  assert.match(beats[2].visual,/原状/);
  for(const item of [{...kit,brief:kit.brief.replace('先调研','固定四个镜头，先调研')},
    {...kit,factNotes:[{kind:'measured',claim:'已拍摄实物',source:'同款视频'}]}]){
    assert.equal(stagePayload(item,'script').work.script_plan.beats,undefined);
  }
  assert.equal(stagePayload(kit,'script','改稿',undefined,true).work.script_plan.beats,undefined);
});

test('资料字幕先分离，模型收不到尺寸和替换编号，也不改动生成的口播与实物结果',()=>{
  for(const [line,angle,pattern] of [
    ['商品说明：Outdoor rack for 3" receiver.', 'action',/3"/],
    ['卖家说明：Replacement for Part M12-34567-001.', 'trace',/M12-34567-001/]
  ]){
    const item=fixture(line);
    if(angle==='action'){
      item.title='3 英寸方口收纳架';
      item.brief=item.brief.replace('车用置物架',item.title);
    }
    if(angle==='trace'){
      item.title='M12-34567-001 置物架';
      item.brief=item.brief.replace('车用置物架',item.title);
    }
    const p=stagePayload(item,'script','',{key:angle,label:'核对',action:'手指比对'});
    for(const msg of [context(p).userPrompt,stagePrompt(p,{text:'方法'})])
      assert.doesNotMatch(msg,/3 英寸|3\\"|M12-34567-001/);
    assert.match(p.work.script_plan.caption,pattern);
    const shot={visual:'指向资料',voiceover:'Look here.',visible_result:'位置可见'};
    placeCaption(p.work,{shots:[{},shot]});
    assert.match(shot.visual,pattern);
    assert.equal(shot.source_caption,p.work.script_plan.caption);
    assert.equal(shot.visible_result,'位置可见');
    assert.equal(shot.voiceover,'Look here.');
    assert.equal(stagePayload(item,'script','只改开场',undefined,true).work.script_plan.caption,undefined);
  }
});

test('第二镜按顾虑做决定，限定保留原词，不能把缺少一个配件扩大到整类',async()=>{
  const {outline}=await import('../public/script-plan.js');
  const build=(key,limit,disputed=false)=>{
    const plan={subtitle:[limit],seller:{identifiers:[],cues:[]},disputed};
    const m={key,trigger:'拍清单',proof:'核对配件',decision:'询问卖家'};
    plan.beats=outline(plan,{key},'en',m);
    assert.ok(plan.beats[1].visual.includes(limit));
    return plan;
  };
  const plan=build('missing','red tail light bulb is not included');
  const cases=[plan,build('exclude','Not for two doors'),build('exclude','Not for early models',true),build('market','US market only')];
  assert.equal(new Set(cases.map(p=>p.beats[1].voiceover.split(' ',2).join(' '))).size,4);
  const shot={visual:plan.beats[1].visual,visible_result:'不含灯泡'};
  const script={shots:[{visual:'Picture of the list'},shot,{visual:'原中文收尾'}]};
  placeCaption({script_plan:plan},script);
  assert.equal(shot.visible_result,'商品原页写明「red tail light bulb is not included」');
  assert.match(script.shots[0].visual,/清单/);
  assert.equal(script.shots[2].visual,'原中文收尾');
  shot.visual='没有拍到资料';shot.visible_result='机位有遮挡';
  placeCaption({script_plan:plan},script);
  assert.equal(shot.visible_result,'机位有遮挡');
});

test('有开口照片时，底稿先定同一画面上的短首句与取舍，锁定稿及重复情境不套用',async()=>{
  const {outline}=await import('../public/script-plan.js');
  const {varyDirection}=await import('../public/purchase-direction.js');
  const plan={subtitle:[],seller:{identifiers:[],cues:[]}};
  const m={key:'geometry',question:'检查开口位置',trigger:'标出开口中心',proof:'同方向展示开口',decision:'实测长度'};
  const beats=outline(plan,m,'en',m),work={script_plan:{...plan,beats}};
  const input={shots:[{voiceover:'Keep this.',visual:'原图'},{visual:'图'},{visual:'图'}],hook_ab_variants:[{hook_line:'Is this yours?'}]};
  const s=structuredClone(input);
  placeCaption(work,s);
  assert.equal(s.hook_line,s.shots[0].voiceover);
  assert.equal(s.hook_line_zh,s.shots[0].voiceover_zh);
  assert.match(s.hook_line,/opening\.$/);
  assert.match(s.hook_ab_variants[0].hook_line,/opening.+\?$/);
  for(const line of [s.hook_line,s.hook_ab_variants[0].hook_line])assert.ok(line.split(' ').length<=7);
  for(const key of ['locked_opening','prior_draft']){
    const copy=structuredClone(input);
    placeCaption({...work,[key]:{}},copy);
    assert.deepEqual(copy.shots[0],input.shots[0]);
    assert.deepEqual(copy.hook_ab_variants,input.hook_ab_variants);
  }
  varyDirection(m,plan,[{workId:'other',motive:{...m}}],'current');
  assert.equal(outline(plan,m,'en',m)[0].alternative,undefined);
  assert.equal(outline(plan,m,'es',m),undefined);
});

test('首镜留出决策问题，第二镜才揭示商品限定，补拍请求不能变成已收到的照片',async()=>{
  const {outline}=await import('../public/script-plan.js');
  const beats=(key,trigger,proof,decision,subtitle=[])=>outline({subtitle,seller:{identifiers:[],cues:[]}},{key},'en',{key,trigger,proof,decision});
  const market=beats('market','销售记录','销售地区记录对照原页','核对销售版本',['US market only']);
  assert.match(market[0].alternative.hook_line,/\?$/);
  assert.doesNotMatch(market[1].voiceover,/\?/);
  assert.ok(market[1].planned);
  const missing=beats('missing','备件清单','查看 Clip not included','先确认',['Clip not included']);
  assert.doesNotMatch(missing[0].voiceover,/not included|missing/i);
  assert.match(missing[1].voiceover,/Clip not included/);
  const shape=beats('geometry','看边缘','沿侧面照片看转折','纸条写下补拍请求');
  assert.ok(shape[2].planned);
  assert.match(shape[2].visible_result,/请求/);
});

test('接口条件只展示商品原页，不能要求未提供的纸质说明书。配件另备问题独立于开工提醒',async()=>{
  const {outline,reserveCaption}=await import('../public/script-plan.js');
  const plan={title:'收纳篮',subtitle:['Check for a 2" Receiver'],seller:{cues:[],identifiers:[]},buyer:{question:'',scene:''},motive:{key:'connector',trigger:'看接口',proof:'读接口条件',decision:'拍下接口'}};
  plan.beats=outline(plan,plan.motive,'en',plan.motive);
  reserveCaption(plan,plan.motive,'英文短视频');
  assert.equal(plan.beats[1].planned,true);
  const script={shots:[{},{visual:'手持说明书展示实测结果'},{}]};
  placeCaption({script_plan:plan},script);
  assert.match(script.shots[1].visual,/原页截图.*Receiver/);
  assert.doesNotMatch(script.shots[1].visual,/说明书/);
  const m={key:'missing',trigger:'备件清单',proof:'Clip not included',decision:'记入待确认清单'};
  const cuts=outline({...plan,subtitle:[m.proof]},m,'en',m);
  assert.match(cuts[0].alternative.hook_line,/separately/);
  assert.ok(cuts[2].planned);
  assert.match(cuts[2].visible_result,/一件/);
});

test('修正备选首句泄漏时沿用原购买问题与原始出处，结尾改为可验证的核对动作',()=>{
  const item=fixture('资料：Hitch cargo basket. Check for a 2" Receiver.\n同类评论：I used this instead of taking my trailer.｜https://example.org/review/small-trip');
  item.title='车用载物篮';
  item.brief=item.brief.replace('车用置物架',item.title);
  const plan=stagePayload(item,'script').work.script_plan;
  assert.equal(plan.motive.key,'space');
  const quote='I used this instead of taking my trailer.';
  const structured={shots:[{visual:'出发'},{visual:'俯拍'},{visual:'收尾',voiceover:'Is this worth taking a trailer?'}],hook_ab_variants:[{hook_line:'Worth taking a trailer?'}]};
  const basis={quote,source:'https://example.org/review/small-trip',scope:'同类'};
  item.drafts=[{structured,motive:{...plan.motive,basis}},{structured}];
  const {work}=stagePayload(item,'script','B 句混入正文',undefined,false,[],true);
  assert.equal(work.prior_draft,undefined);
  assert.equal(work.script_plan.motive.question,plan.motive.question);
  assert.equal(work.script_plan.motive.basisIndex,0);
  assert.doesNotMatch(JSON.stringify(work),/I used this instead/);
  const out=structuredClone(structured);
  placeCaption(work,out);
  assert.match(out.hook_ab_variants[0].hook_line,/trailer\?/);
  assert.match(out.cta_line,/dimensions/);
  assert.equal(out.cta_line,out.shots[2].voiceover);
  assert.match(out.shots[2].visual,/商品页/);
  assert.doesNotMatch(out.cta_line,/trailer|\?/);
  assert.match(out.shots[1].visual,/Receiver/);
  const lock=stagePayload(item,'script','B 句混入正文',undefined,true,[],true);
  assert.deepEqual(lock.work.prior_draft,structured);
  assert.equal(lock.work.script_plan.motive,undefined);
  item.brief=item.brief.replace(quote,'No quote.');
  assert.throws(()=>stagePayload(item,'script','B 句混入正文',undefined,false,[],true),/stale evidence/);
});

test('对照脚本报告按实际首尾口播取值，不让模型摘要替换台词或改动旧实验',()=>{
 const raw={hook_line:':Take a look.',cta_line:'核对尺寸',hook_ab_variants:[{hook_line:'What would you choose?'}],
  shots:[{voiceover:'Take a look.',voiceover_zh:'看这里。',visual:'首镜'},{visual:'中景'},
         {voiceover:'Find the dimensions.',voiceover_zh:'找到尺寸。',visual:'末镜'}]};
 const work={creative_requirements:{opening_pair:true},script_plan:{beats:[{},{},{}]}};
 const value=structuredClone(raw);
 placeCaption(work,value);
 assert.equal(value.hook_line,value.shots[0].voiceover);assert.equal(value.cta_line,value.shots[2].voiceover);
 assert.equal(value.cta_line_zh,value.shots[2].voiceover_zh);
 assert.deepEqual(value.hook_ab_variants,raw.hook_ab_variants);assert.deepEqual(value.shots,raw.shots);
 const locked=structuredClone(raw);
 placeCaption({...work,locked_opening:{}},locked);assert.deepEqual(locked,raw);
});

test('重复购买问题按实际物件改镜头，旅行包不引入收纳箱，车型证明只在 B 叠加',async()=>{
  const {proofExperiment,openingExperiment}=await import('../public/purchase-direction.js');
  const lines=[];
  for (const [title,material,quote] of [
    ['2 英寸方口载物篮','Hitch cargo basket. Check for a 2" Receiver.','I used the basket instead of a small trailer.'],
    ['旅行车拖钩盖','Replacement hitch cover.','I ordered by the part number.']
  ]){
    const item=fixture('资料：'+material+'\n同类评论：'+quote+'｜https://example.org/motives');
    item.title=title;item.brief=item.brief.replace('车用置物架',title);
    const base=stagePayload(item,'script').work.script_plan;
    const old={workId:'prev',motive:base.motive,structured:{shots:base.beats}};
    const {work}=stagePayload(item,'script','',undefined,false,[old]);
    const p=work.script_plan,lead=p.beats[0];
    assert.notEqual(p.motive.trigger,base.motive.trigger);
    assert.notEqual(lead.voiceover,base.beats[0].voiceover);
    assert.ok(lead.alternative&&lead.visible_result);
    assert.doesNotMatch(JSON.stringify(p.beats),/待办清单|买家已有的旧物|再切到英寸方口|收纳箱|\bbin\b/i);
    const s={shots:p.beats.map(b=>({time_range:b.time_range,visual:'旧镜头',voiceover:'Old line.'})),hook_ab_variants:[{hook_line:'Old question?'}]};
    placeCaption(work,s);
    assert.equal(s.shots[0].visible_result,lead.visible_result);
    const draft={motive:p.motive,structured:s,version:1};
    const open=openingExperiment(draft),proof=proofExperiment(draft);
    if(p.motive.key==='space'){
      assert.match(open.b,/trailer/i);assert.match(open.before,/旅行包/);assert.match(open.after,/2" Receiver/);
    }else{
      assert.equal(p.motive.key,'identity');assert.match(proof.b,/车主记录/);
      assert.doesNotMatch(proof.a+proof.before+proof.after,/原车记录|车主记录/);
      assert.match(proof.before,/车型与年份/);
    }
    lines.push(lead.visual,open.a,open.b);
  }
  assert.equal(new Set(lines).size,6);
});

test('行李空间线索不能借用拖车取舍或双件行李的现成开场',()=>{
  const item=fixture('资料：Cargo basket.\n同类评论：No room in my trunk.｜https://example.org/room');
  item.title='旅行载物篮';
  const p=stagePayload(item,'script').work.script_plan;
  assert.equal(p.motive.key,'space');
  const r=stagePayload(item,'script','',undefined,false,[{workId:'other',motive:p.motive}]).work.script_plan;
  for(const ctx of [p,r])assert.doesNotMatch(JSON.stringify(ctx.beats),/trailer|收纳箱|\bbin\b|拖车/i);
});
