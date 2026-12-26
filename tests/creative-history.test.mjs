import test from 'node:test';
import assert from 'node:assert/strict';
import {creativeHistory,repeatedCreative} from '../public/creative-history.js';

const none={exact:0,similar:0,visual:0,sequence:false};
const draft=(workId,lines,visuals=[],alternate='')=>({workId,structured:{
  shots:lines.map((voiceover,i)=>({voiceover,visual:visuals[i],time_range:i*3+'-'+(i+1)*3+'s'})),
  hook_ab_variants:alternate?[{hook_line:alternate}]:[]
}});

test('无历史、空结构、同一作品旧稿或重复输入不构成跨商品复用',()=>{
  const current=draft('x',['Find the original serial plate.']);
  assert.deepEqual(creativeHistory(),{avoid:[],patterns:[]});
  assert.deepEqual(repeatedCreative(null,[{}]),none);
  assert.deepEqual(repeatedCreative(current,[]),none);
  assert.deepEqual(repeatedCreative(current,[structuredClone(current),{},null]),none);
  assert.deepEqual(creativeHistory([current],'x'),{avoid:[],patterns:[]});
  assert.deepEqual(repeatedCreative(current,[{...current,workId:'other',stale:true}]),none);
});

test('提示只使用固定句式和重复的动作路径，不透露专名、编号、联系方式和原稿',()=>{
  const lines=['Check if PolarOrchid 5739 fits Nora.', 'Compare your photo with nora@example.com.'];
  const scenes=['拿起 PolarOrchid 样品，旁边放 Nora 的卡片。','将样件对齐连接器，商品资料字幕「Nora 5739」。'];
  const a=draft('first',lines,scenes,'Make sure my number is 13912345678.');
  const b=draft('second',['Zelantis please call me.', 'Verify your order details.'],scenes);
  const original=structuredClone([a,b]);
  const result=creativeHistory([a,b]);
  assert.ok(result.avoid.includes('Check if…'));
  assert.ok(result.avoid.includes('Make sure…'));
  assert.deepEqual(result.patterns,['拿起实物 → 对齐位置']);
  assert.doesNotMatch(JSON.stringify(result),/polarorchid|zelantis|nora|example|@|\d|样件|连接器|fits/i);
  assert.deepEqual(original,[a,b]);
  assert.deepEqual(creativeHistory([a,a,{...b,workId:a.workId}]).patterns,[]);
});

test('按本稿口播计数，多份历史命中只记一次；精确重用优先于近似',()=>{
  const now=draft('new',['Look at the crease under this seam.','Compare the original number with the listing.']);
  const old=draft('a',['LOOK AT THE CREASE under this seam!', 'Compare the original number with your listing.']);
  const also=draft('b',['Compare the original number with the listing.']);
  assert.deepEqual(repeatedCreative(now,[old]),{...none,exact:1,similar:1,sequence:true});
  assert.deepEqual(repeatedCreative(now,[also,old]),{...none,exact:2,sequence:true});
});

test('两条口播必须同一份历史稿命中，不能拼接不同商品或重复数同一句',()=>{
  const lines=['Find the old part number.', 'Compare the original number with the listing.'];
  const now=draft('current',lines);
  const a=draft('a',lines.slice(0,1)),b=draft('b',lines.slice(1));
  assert.deepEqual(repeatedCreative(now,[a,b]),{...none,exact:2});
  const echo=draft('z',[lines[0],lines[0]]);
  assert.equal(repeatedCreative(echo,[a]).sequence,false);
  assert.deepEqual(repeatedCreative(now,[draft('a',['A different angle.'],[],lines[0])]),none);
});

test('不因关键词相同或法定字幕和摄制要求相同就命中',()=>{
  const shared='车辆停稳，固定机位，样品同框，保持原状。商品资料字幕「Not for 2014 Classic」';
  const a=draft('one',['Check the water level before use.'],[shared]);
  const b=draft('two',['Check whether the valve drips near the seam.'],[shared]);
  a.structured.shots[0].source_caption=b.structured.shots[0].source_caption='Sustain pedal sold separately.';
  assert.deepEqual(repeatedCreative(a,[b]),none);
  assert.deepEqual(creativeHistory([a,b]).patterns,[]);
  const boilerplate='保持镜头稳定，样车停稳后实拍，光线充足。商品资料字幕：限制仅适用示例。';
  assert.deepEqual(repeatedCreative(draft('one',['[仅环境音]'],[boilerplate]),
    [draft('two',['[仅环境音]'],[boilerplate])]),none);
});

test('相同动作仅更换资料字幕仍算复用，重复路径需要在两件商品出现',()=>{
  const make=(id,name)=>draft(id,['Find the old part number.','Compare the original number with the listing.','No marking? Ask the seller first.'],
    ['特写旧件上的标识位置，引导找到编号。样品同框，保持原状。',
      '拍旧件标识与资料编号的核对位置。商品资料字幕「'+name+'」',
      '停在旧件标识位置，若看不清或找不到，先请卖家确认。']);
  const a=make('one','Motor not included'),b=make('two','Reference 1920');
  assert.deepEqual(repeatedCreative(a,[b]),{exact:3,similar:0,visual:3,sequence:true});
  assert.deepEqual(creativeHistory([a,b]).patterns,['查找标识 → 对照编号 → 询问卖家']);
  assert.deepEqual(creativeHistory([a]).patterns,[]);
});
