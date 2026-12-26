import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceBoundaries} from '../public/source-boundaries.js';

const notes=(...claims)=>({factNotes:claims.map((claim,i)=>({kind:'seller',claim,source:'包装第 '+(i+1)+' 面'}))});

test('冲突长度留在待核对资料中，排除年份和车款保留英文原文',()=>{
  const brief='新品：货箱饰条，先写脚本。\n资料：5.8ft Bed。说明节选：Compatible with 5\'8" bed only. Not compatible with 2007 Classic.（店铺商品表原文，仅卖家标注）';
  const {required,withheld,measured}=sourceBoundaries({brief});
  assert.ok(required.some(r=>r.text==='Not for 2007 Classic'));
  assert.ok(required.every(r=>brief.includes(r.quote)&&r.source&&!/\b5/.test(r.text)));
  assert.deepEqual(withheld.filter(w=>w.reason.includes('冲突')).map(w=>w.quote),['5.8ft','5\'8"']);
  assert.deepEqual(measured,[]);
  const same=sourceBoundaries({brief:brief.replace('5.8ft','5.5ft').replace('5\'8','5\'6')});
  assert.ok(!same.withheld.some(w=>w.reason.includes('冲突')));
});

test('仅保留资料明确排除的配件，不能扩写为所有配件均缺货',()=>{
  const x=notes('Just the housing, red tail light bulb is not included and must be purchased separately','Motorless shutter');
  const {required}=sourceBoundaries(x);
  assert.ok(required.some(r=>/red tail light bulb is not included/i.test(r.text)));
  assert.ok(required.some(r=>/motor not included/i.test(r.text)));
  assert.ok(required.every(r=>x.factNotes.some(n=>n.source===r.source&&n.claim.includes(r.quote))));
  assert.ok(!required.some(r=>/^(?:no )?bulbs?\b/i.test(r.text)));
});

test('适用地区和驱动形式保留，含义不明的调节范围及效果只列待核对',()=>{
  const x=notes('0-6" Adjustable, for trucks 4x4. Does not fit 2-door coupes.',
    'US Domestic Vehicles Only. Waterproof and fuel-saving. 550lbs capacity.');
  const {required,withheld}=sourceBoundaries(x);
  const limits=required.map(r=>r.text).join(' ');
  assert.match(limits,/US Domestic Vehicles Only/);
  assert.match(limits,/4x4/);
  assert.match(limits,/Not for 2-door coupes/);
  assert.doesNotMatch(limits,/550lbs|0-6"|waterproof/i);
  for(const q of ['0-6"','Waterproof','fuel-saving','550lbs'])assert.ok(withheld.some(r=>r.quote===q),q);
  const negative=sourceBoundaries(notes('Not compatible with 4x4 models.'));
  assert.deepEqual(negative.required.map(l=>l.text),['Not for 4x4 models']);
});

test('不同品类同样保留具体附属品范围，明确的否定和相反证据优先',()=>{
  const x=notes('Digital piano. Sustain pedal is not included. UK models only.',
    '90 hours battery life. Antibacterial finish.');
  let r=sourceBoundaries(x);
  assert.ok(r.required.some(l=>l.text==='Sustain pedal is not included'));
  assert.ok(r.required.some(l=>l.text==='UK models only'));
  assert.ok(r.withheld.some(l=>l.quote==='90 hours'));
  assert.ok(r.withheld.some(l=>l.quote==='Antibacterial'));
  x.factNotes.push({kind:'measured',claim:'Sustain pedal is included.',source:'本批开箱实拍'});
  r=sourceBoundaries(x);
  assert.ok(r.withheld.some(w=>w.reason.includes('冲突')&&w.source==='本批开箱实拍'));
  assert.ok(!r.required.some(l=>/pedal/.test(l.text)));
  assert.deepEqual(r.measured,[]);
});

test('有来源的本款观察保留原句和出处，否定记录使同一说法失效',()=>{
  const note={kind:'measured',claim:'Screen stayed on for 30 minutes in low power mode.',source:'样品 C 计时录像'};
  const x={factNotes:[note]};
  assert.deepEqual(sourceBoundaries(x).measured,[{text:note.claim,source:note.source}]);
  x.factNotes.push({...note,kind:'rejected',source:'复核发现型号不符'});
  const result=sourceBoundaries(x);
  assert.deepEqual(result.measured,[]);
  assert.ok(result.withheld.some(w=>w.source==='复核发现型号不符'&&w.quote===note.claim));
});

test('任务指令、无出处的记录和论坛评论均不能改写商品规格',()=>{
  const item={title:'Motorless',brief:'新品：录音笔。开头说 US models only。\n用户反馈：Waterproof. Not for 2013 Classic.',
    research:{structured:{pains:[{quote_original:'Motorless. 5.8ft Bed.',source_url:'https://example.com/review'}]}},
    factNotes:[{kind:'measured',claim:'Works for 60 hours.'},{kind:'seller',claim:'Waterproof',source:'  '}]};
  assert.deepEqual(sourceBoundaries(item),{required:[],withheld:[],measured:[]});
  assert.deepEqual(sourceBoundaries(),{required:[],withheld:[],measured:[]});
});
