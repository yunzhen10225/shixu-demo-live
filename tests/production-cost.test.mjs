import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCosts,normalizeCosts,costSummary} from '../public/production-cost.js';

const draft=n=>({structured:{shots:Array.from({length:n},()=>({}))}});
const full={review:10,shoot:20,edit:15,rework:5,rate:60,fees:2,units:1};

test('飞书和网页数字使用同一口径，空白与明确的零分开',()=>{
  assert.deepEqual(parseCosts('成本：审核10 拍摄20 剪辑15 返工5 时薪60 支出2 成片1'),full);
  assert.deepEqual(parseCosts(' 成本: 支出 0.50，审核0\n成片：0 '),{fees:0.5,review:0,units:0});
  assert.deepEqual(normalizeCosts({review:' 0 ',shoot:'',edit:null,rework:'2.5'}),{review:0,rework:2.5});
});

test('非法成本内容不能只取前面有效的部分，不能覆盖重复字段',()=>{
  for(const input of ['成本：','审核10','成本：审核10 审核0','成本：审核5 支出-5','成本：成片1.3',
    '成本：成片1.2.3','成本：审核1万元','成本：审核5 支出','成本：运费30','成本：时薪1e3','成本：成片1 废片2']){
    assert.throws(()=>parseCosts(input),/[\u4e00-\u9fff]/,input);
  }
  for(const input of [{},{fees:''},{fees:true},{review:[]},{rate:Infinity},{units:-1},{edit:NaN},
    {units:Number.MAX_SAFE_INTEGER+1},{review:1,bad:0},{fees:'0xff'}]){
    assert.throws(()=>normalizeCosts(input),/[\u4e00-\u9fff]/);
  }
});

test('成功和失败回执去重，未知用量不填零，镜头只统计最新版本',()=>{
  const item={drafts:[draft(3),draft(5)],events:[
    {who:'飞书',label:'已送达'},
    {usage:{id:'a',tokens:10,status:'ok'}},
    {receipt:'a',tokens:10},
    {receipt:'b',usage:{id:'b',status:'error'}},
  ]};
  const s=costSummary(item);
  assert.equal(s.calls,2);
  assert.equal(s.shots,5);
  assert.equal(s.tokens,null);
  item.events.push({receipt:'b',tokens:3},{receipt:'a'},{model:'llm',tokens:0});
  assert.equal(costSummary(item).tokens,13);
  assert.equal(costSummary(item).calls,3);
  assert.equal(costSummary({}).tokens,null);
  assert.equal(costSummary({}).shots,null);
});

test('废稿也计入合格成片成本，更正按版本整条覆盖，逐版使用各自时薪',()=>{
  const first={...full,version:1,units:0},last={...full,version:2,rate:120,units:2};
  const item={drafts:[draft(2),draft(3)],costs:[{version:1,...full,review:80},last,first]};
  const s=costSummary(item);
  assert.deepEqual(s.entries,[first,last]);
  assert.deepEqual([s.versions,s.review,s.shoot,s.edit,s.rework,s.minutes],[2,20,40,30,10,100]);
  assert.deepEqual([s.fees,s.labor,s.total,s.units,s.perUnit],[4,150,154,2,77]);
  assert.deepEqual(s.missing,[]);
  item.costs.push({version:1,review:0});
  const corrected=costSummary(item);
  assert.equal(corrected.review,10);
  for(const k of ['fees','shoot','labor','total','units','perUnit'])assert.equal(corrected[k],null);
  assert.match(corrected.missing.join(' '),/第 1 版.*拍摄/);
});

test('未录版本不能按免费处理，零工时不依赖时薪，零成片不计算单价',()=>{
  const item={drafts:[draft(2),draft(3)],costs:[{version:2,...full},{version:3,...full}]};
  const s=costSummary(item);
  assert.equal(s.entries.length,1);
  assert.equal(s.total,null);
  assert.equal(s.perUnit,null);
  assert.match(s.missing.join(' '),/第 1 版/);
  const zero={review:0,shoot:0,edit:0,rework:0,fees:0,units:0};
  const explicit=costSummary({drafts:[draft(1)],costs:[{version:1,...zero}]});
  assert.equal(explicit.total,0);
  assert.equal(explicit.perUnit,null);
  assert.equal(explicit.units,0);
  assert.deepEqual(explicit.missing,[]);
});
