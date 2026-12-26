import test from 'node:test';
import assert from 'node:assert/strict';
import {factReview} from '../public/product-facts.js';

const script=(voiceover,visual='')=>({shots:[{voiceover,visual}]});
const blocked=r=>r.flags.some(f=>f.level==='block');
const asks=r=>r.flags.some(f=>f.level==='ask');

test('不同货箱尺寸不得自动选用。等价英尺英寸写法和未提供资料不制造冲突',()=>{
  const x={brief:'新品：货箱盖，写脚本。\n资料：5.8ft Bed。说明节选：5\'8" bed only.'};
  const result=factReview(x,script('Designed for 5.8ft bed models only.'));
  assert.equal(blocked(result),true);
  assert.match(result.guide,/5\.8ft.*5'8"/);
  assert.equal(asks(factReview(x,script('Check your bed size.'))),true);
  assert.deepEqual(factReview({brief:x.brief.replace('5.8ft','5.5ft').replace('5\'8','5\'6')}).flags,[]);
  assert.deepEqual(factReview({},script('Check your bed size.')).flags,[]);
});

test('红色尾灯泡不能泛化成全套灯泡，检查 A/B 以及画面',()=>{
  const item={brief:'资料：The red tail light bulb is not included and must be purchased separately'};
  const good=script('The red tail light bulb is sold separately.');
  assert.deepEqual(factReview(item,good).flags,[]);
  for(const line of ['Note: no bulbs included.','Just the housing; bulbs are not included.','不含灯泡']){
    assert.equal(blocked(factReview(item,script(line))),true,line);
    assert.equal(blocked(factReview(item,{...good,hook_ab_variants:[{hook_line:line}]})),true);
    assert.equal(blocked(factReview(item,script('Check your car.',line))),true);
  }
});

test('车型排除、地区和不带电机等限制提供可追溯提醒',()=>{
  const x={title:'Motorless shutter',brief:'资料：US Domestic Vehicles Only. Does not fit 2-door coupes.'};
  const gap=factReview(x,script('Check your model.'));
  assert.equal(gap.flags.filter(f=>f.level==='ask').length,3);
  assert.ok(gap.flags.every(f=>f.source&&f.quote));
  assert.deepEqual(factReview(x,script('Motorless. US domestic vehicles only.','字幕 Not for 2-door coupes.')).flags,[]);
  assert.equal(blocked(factReview(x,script('Motor included.'))),true);
  assert.equal(blocked(factReview(x,script('Fits 2-door coupes.'))),true);
});

test('卖家、买家与实测来源分开，问题句不构成绩效保证',()=>{
  const x={brief:'资料：Fuel-saving part',research:{structured:{pains:[{source_url:'https://example.com',quote_original:'Saves fuel.'}]}}};
  assert.equal(blocked(factReview(x,script('Saves fuel.'))),true);
  assert.equal(blocked(factReview(x,script('Does it save fuel?'))),false);
  assert.equal(blocked(factReview(x,script('We tested this part.'))),true);
  const ok={kind:'measured',claim:'Saves fuel.',source:'样车记录'};
  x.factNotes=[ok];
  assert.equal(blocked(factReview(x,script('Saves fuel.'))),false);
  assert.equal(blocked(factReview(x,script('Saves fuel on every trip.'))),true);
  x.factNotes.push({...ok,kind:'rejected',source:'复核单'});
  const conflict=factReview(x,script('Saves fuel.'));
  assert.equal(asks(conflict),true);
  assert.equal(blocked(conflict),true);
  assert.ok(conflict.sources.some(s=>s.label.includes('样车记录')));
});

test('卖家与实物记录矛盾时，生成指引保留争议，不能擅自采信任一方',()=>{
  const x={brief:'卖家标注：Motorless shutter.',factNotes:[{kind:'measured',source:'开箱照片',claim:'Motor included.'}]};
  const report=factReview(x);
  assert.equal(asks(report),true);
  assert.match(report.guide,/记录冲突/);
  assert.doesNotMatch(report.guide,/明确说明不含电机/);
  assert.equal(blocked(factReview(x,script('Motorless shutter.'))),true);
  assert.equal(blocked(factReview(x,script('Motor included.'))),true);
  assert.equal(blocked(factReview(x,script('Check the parts list.'))),false);
});

test('跨越被排除年份的适配承诺必须注明例外，字幕也可提供限制',()=>{
  const item={brief:'资料：Not compatible with 2016 Limited.'};
  const s=script('Fits 2015 to 2019 models.');
  assert.ok(blocked(factReview(item,s)));
  s.shots[0].on_screen_text='Not for 2016 Limited.';
  assert.deepEqual(factReview(item,s).flags,[]);
});
test('逐句原文定位保留引文身份，未定位时不归因',async()=>{
  const {sourceLinks}=await import('../public/product-facts.js');
  const rows=sourceLinks([{label:'包装',text:'Includes the rear bracket'}],{shots:[{voiceover:'Here is the rear bracket.'}],hook_ab_variants:[{hook_line:'Which color?'}]});
  assert.equal(rows[0].match.label,'包装');assert.equal(rows[1].match,undefined);
});

test('未加红色限定的灯泡陈述即使换到后半句也应拦下，难度描述提示核对',()=>{
  const x={brief:'资料：The red tail light bulb is sold separately.'};
  for(const line of ['These lights arrive empty.', 'Fits this model, but bulbs are separate.']){
    assert.ok(blocked(factReview(x,script(line))));
  }
  assert.ok(asks(factReview({},script('It takes one simple movement.'))));
});
test('三秒开场的七词目标分别提示 A 和 B，保留原始稿和语速上限',async()=>{
  const {draftCheck}=await import('../public/delivery.js');
  const requirements={opening_pair:true,language:'en-US',max_duration_seconds:3,max_wpm:180};
  const structured={...script('This is a short line of eight words.','展示'),hook_ab_variants:[{hook_line:'Here is a short line of eight words.'}]};
  structured.duration_seconds=3;structured.shots[0].time_range='0–3s';
  const result=draftCheck({},{structured,requirements});
  assert.equal(result.warnings.filter(w=>w.includes('7 词的写作目标')).length,2);
  assert.equal(result.ok,true);
});
