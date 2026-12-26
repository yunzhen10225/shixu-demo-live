import test from 'node:test';
import assert from 'node:assert/strict';
import {compareCreativeDrafts as compare} from '../public/creative-comparison.js';

const hook='Where’s your sustain pedal?';
const other='Does this keyboard include a pedal?';
function piano(){
  return {workId:'keyboard',motive:{key:'box',question:'需要另配踏板吗？',proof:'核对包装清单',decision:'确认是否另购'},
    structured:{duration_seconds:12,hook_line:hook,hook_ab_variants:[{label:'B',hook_line:other}],cta_line:'Check the parts list.',
      shots:[
        {time_range:'0–3s',voiceover:hook,visual:'手打开包装。'},
        {time_range:'3–9s',voiceover:'Here is the packing list.',visual:'沿清单逐项核对。',visible_result:'清单标出踏板另购。',source_caption:'Sustain pedal sold separately.'},
        {time_range:'9–12s',voiceover:'Check the parts list.',visual:'清单与产品同框。',sfx:'纸张声'}
      ]}};
}
function changeHook(b,line=other){
  b.structured.hook_line=b.structured.shots[0].voiceover=line;
}

test('未选中的备选、格式及版本标签不能证明成稿发生变化',()=>{
  const a=piano(),b=piano();
  changeHook(b,"WHERE'S your sustain pedal!");
  b.structured.shots[0].time_range='[00:00.0 --> 00:03.0]';
  b.structured.shots[1].visual='沿清单，逐项核对';
  b.structured.hook_ab_variants[0].label='新标签';
  b.motive.label='新标签';
  assert.deepEqual(compare(a,b).changed,[]);
  assert.equal(compare(a,b).kind,'same');
  b.structured.hook_ab_variants[0].hook_line='What comes in the box?';
  assert.equal(compare(a,b).kind,'same');
  assert.match(compare(a,b).explanation,/备选/);
});

test('只有实际首句口播不同才可单独对照，换首词不能证明换了创意',()=>{
  const a=piano(),b=piano(),before=structuredClone(a);
  changeHook(b,'Here’s your sustain pedal.');
  const report=compare(a,b);
  assert.equal(report.kind,'opening');
  assert.deepEqual(report.changed,['首句口播']);
  assert.equal(report.evidenceChanged,false);
  assert.equal(report.bodyChanged,false);
  assert.equal(report.decisionChanged,false);
  assert.deepEqual(a,before);
});

test('画面、结果、字幕、音效、正文、时间或结尾不同，均不能当作首句单变量',()=>{
  const a=piano();
  for(const mutate of [
    s=>{s.shots[0].visual='手指向踏板插孔。';},
    s=>{s.shots[1].voiceover='Compare these pedals.';},
    s=>{s.shots[1].visible_result='踏板另装一包。';},
    s=>{s.shots[1].source_caption='Pedal included.';},
    s=>{s.shots[2].sfx='按键声';},
    s=>{s.shots[1].camera_move='拉近';},
    s=>{s.shots[1].time_range='3–8s';s.shots[2].time_range='8–12s';},
    s=>{s.shots[2].voiceover=s.cta_line='Check the pedal jack.';},
    s=>{s.cta_line='Read the specs.';}
  ]){
    const b=piano();changeHook(b);mutate(b.structured);
    assert.equal(compare(a,b).kind,'mixed');
  }
});

test('只换购买动机计划仍是同一份稿，改计划和首句也不能归因',()=>{
  const a=piano(),b=piano();
  b.motive={key:'space',question:'桌面能放下吗？',proof:'在桌上测量琴身',decision:'测量桌面宽度'};
  const same=compare(a,b);
  assert.equal(same.kind,'same');
  assert.equal(same.decisionChanged,true);
  assert.equal(same.evidenceChanged,false);
  assert.match(same.explanation,/计划.*未变/);
  changeHook(b);
  assert.equal(compare(a,b).kind,'mixed');
  b.structured.shots[1].voiceover='Measure your desk first.';
  assert.equal(compare(a,b).kind,'mixed');
  b.structured.shots[1].source_caption='Check your desk size.';
  assert.equal(compare(a,b).kind,'mixed');
  b.structured.shots[1].visual='尺子从琴身一侧拉到另一侧。';
  b.structured.shots[1].visible_result='同时看见尺子和琴身两端。';
  const result=compare(a,b);
  assert.equal(result.kind,'exploration');
  assert.ok(result.bodyChanged&&result.evidenceChanged&&result.decisionChanged);
  assert.match(result.explanation,/不能.*单个因素/);
});

test('数字、小数点和单位不同不能按标点变化忽略',()=>{
  const a=piano(),b=piano();
  a.structured.shots[1].source_caption='Width: 5.8 ft';
  b.structured.shots[1].source_caption='Width: 5 8 ft';
  assert.equal(compare(a,b).kind,'mixed');
  b.structured.shots[1].source_caption='Width: 5’8”';
  assert.equal(compare(a,b).kind,'mixed');
});

test('缺稿、稿件不完整、作品不一致或时间断档都不能推断对照成立',()=>{
  const a=piano();
  for(const b of [null,{}, {structured:{shots:[]}},{...piano(),workId:'other'}]){
    assert.equal(compare(a,b).kind,'unknown');
  }
  const b=piano();
  b.structured.shots[1].time_range='5–9s';
  assert.equal(compare(a,b).kind,'unknown');
  b.structured.shots[1].time_range='3–9s';
  b.structured.shots[0].voiceover='Does this fit your desk?';
  assert.equal(compare(a,b).kind,'unknown');
});
