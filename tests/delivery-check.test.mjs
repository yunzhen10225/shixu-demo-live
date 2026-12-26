import test from 'node:test';
import assert from 'node:assert/strict';
import {assessScript,durationFor,requirementsFor} from '../public/delivery-check.js';

const a='Here’s the Challenger louver look.';
const b='How would you clean under these?';
const plan={variable:'opening',a,b};
const req={language:'en-US',max_duration_seconds:15,max_wpm:180,duration_mode:'exact',opening_pair:true};
function draft(){
  const words=[a,'I like the look, but watch this.','Can the cloth reach the glass?',
    'Check the corners, too.','Is the look worth the upkeep?'];
  return {duration_seconds:15,hook_line:a,hook_ab_variants:[{hook_line:a},{hook_line:b}],
    shots:words.map((voiceover,i)=>({id:'S'+(i+1),time_range:(3*i)+'s - '+(3*i+3)+'s',visual:'用布角轻触玻璃。',voiceover}))};
}

test('整稿时长按要求区分固定、上限和近似，型号、首镜和评论不能改变要求',()=>{
  for(const phrase of ['15秒','写满15秒','15s','15 seconds','１５ 秒']){
    const input='新品：后窗百叶板 LYAP-260S-1，开头不超过3秒，再写'+phrase+'英文脚本。';
    assert.equal(durationFor(input),15,input);
    assert.equal(requirementsFor(input).duration_mode,'exact',input);
  }
  for(const phrase of ['不超过15秒','最多 15 秒','15s以内','时长上限为15秒']){
    assert.equal(requirementsFor(phrase).duration_mode,'max',phrase);
  }
  for(const phrase of ['约15秒','大约15秒','15秒左右']){
    assert.equal(requirementsFor(phrase).duration_mode,'approx',phrase);
  }
  for(const input of ['新品 LYAP-260S-1，写个脚本','前3秒抓人','3秒的开头','开头3秒，结尾2秒',
    '首镜 0-3s，先拍产品','先调研再写英文脚本\n评论原文：写满 30 秒，给两个开头',
    '新品：灯，先调研再写脚本。资料：https://example.com/30s 买家要首句对照']){
    assert.deepEqual(requirementsFor(input),{duration_mode:'max',opening_pair:false,...(input.startsWith('首镜 0-3s')?{first_seconds:3}:{})},input);
    assert.equal(durationFor(input),null,input);
  }
});

test('只有明确比较首句才启用双版本检查',()=>{
  for(const text of ['给两个只改首句的版本','首句对照','开头 A/B','两版正文相同，只改第一句','给两种不同开场']){
    assert.equal(requirementsFor(text).opening_pair,true,text);
  }
  for(const text of ['写一条英文脚本','写开头','只改首句','不要首句对照','做结尾 A/B，开头不变','开头展示桌面 table']){
    assert.equal(requirementsFor(text).opening_pair,false,text);
  }
});

test('9秒自洽短稿不能冒充写满15秒，允许上限内的短稿，近似时长给出提醒',()=>{
  const short=draft();
  short.shots.length=3;
  const mismatched=assessScript(short,req);
  assert.equal(mismatched.seconds,9);
  assert.match(mismatched.errors.join(' '),/末镜结束于 9 秒/);
  short.duration_seconds=9;
  assert.match(assessScript(short,req).errors.join(' '),/写满 15 秒/);
  assert.equal(assessScript(short,{...req,duration_mode:'max'}).ok,true);
  const approx=assessScript(short,{...req,duration_mode:'approx'});
  assert.equal(approx.ok,true);
  assert.match(approx.warnings.join(' '),/约 15 秒/);
  assert.equal(assessScript(short,{max_duration_seconds:8}).ok,false);
});

test('首句忽略大小写、引号、标点差异，锁定计划按 A、B 顺序核对，不改写原稿',()=>{
  const s=draft(),copy=structuredClone(s);
  const ok=assessScript(s,{}, {...plan,a:"HERE'S THE CHALLENGER LOUVER LOOK!",b:'“How would you clean under these?”'});
  assert.equal(ok.ok,true);
  assert.equal(ok.alternative,b);
  assert.deepEqual(copy,s);
  assert.equal(assessScript(s,req,{...plan,a:b,b:a}).ok,false);
  assert.equal(assessScript(s,req,{...plan,b:'A different question?'}).ok,false);
  s.hook_ab_variants=[{hook_line:"Here's the Challenger louver look!"}];
  assert.equal(assessScript(s,req).ok,false);
  assert.equal(assessScript(s,{},plan).ok,false);
  assert.equal(assessScript(s,{}, {...plan,closed:true}).ok,true);
  assert.equal(assessScript(s,{}, {...plan,variable:'cta'}).ok,true);
  assert.equal(assessScript(s).ok,true);
});

test('B 句不可写进 A 正文，包括改标点与拆分到相邻两镜',()=>{
  const s=draft();
  s.shots[1].voiceover='How would you clean under these!';
  assert.match(assessScript(s,req).errors.join(' '),/B 句混入正文/);
  s.shots[1].voiceover='How would you';
  s.shots[2].voiceover='clean under these?';
  assert.match(assessScript(s,req).errors.join(' '),/B 句混入正文/);
  s.hook_ab_variants=[];
  assert.match(assessScript(s,{},plan).errors.join(' '),/B 句混入正文/);
});

test('同时检查两版时间、口播速度及未经验证的商品事实',()=>{
  for(const [time,pattern] of [['4s - 6s',/断档/],['2s - 6s',/重叠/],['未知',/无效/]]){
    const s=draft();
    s.shots[1].time_range=time;
    assert.match(assessScript(s,req).errors.join(' '),pattern);
  }
  const s=draft();
  s.hook_ab_variants=[{hook_line:'How exactly would you manage to clean the glass under these?'}];
  assert.match(assessScript(s,req).errors.join(' '),/B 版 .*词\/分/);
  s.hook_ab_variants=[{hook_line:'It holds 200 pounds.'}];
  assert.match(assessScript(s,req).errors.join(' '),/B 版 .*未匹配/);
  s.shots[0].voiceover='无口播';
  assert.match(assessScript(s,req).errors.join(' '),/缺少 A 版口播/);
  assert.equal(assessScript(null,req).ok,false);
});

test('显式首镜与总时长独立，中英文口播和中文画面分开核验',()=>{
 const r={...req,...requirementsFor('首镜 0–3 秒，只改首句的两个版本，整稿写满 15 秒')};
 assert.equal(r.first_seconds,3);
 const bad=draft();
 bad.shots[0].time_range='0–4s';
 bad.shots[1].time_range='4–6s';
 bad.shots[2].voiceover='展示清洁动作';
 const errors=assessScript(bad,r).errors.join('');
 assert.match(errors,/0–3/);
 assert.match(errors,/英文/);
 assert.equal(assessScript(draft(),r).ok,true);
});

test('冲突单位或未验证的性能文案需要补证，不会被格式通过覆盖',async()=>{
 const {evidenceQuestions,advice,draftCheck}=await import('../public/delivery.js');
 const brief='新品，写满15秒英文脚本。不要承诺性能。资料：5.8ft bed，说明 5′8″ bed';
 assert.equal(evidenceQuestions(brief,draft()).length,1);
 assert.equal(evidenceQuestions('5.5ft or 5′6″',draft()).length,0);
 const structured=draft();
 structured.shots[2].voiceover='For easy installation.';
 assert.equal(evidenceQuestions(brief,structured).length,2);
 const item={brief,creative_requirements:req,phase:'done',drafts:[{structured}]};
 assert.ok(draftCheck(item,item.drafts[0]).evidence.length>0);
 assert.equal(advice(item).kind,'evidence');
});
