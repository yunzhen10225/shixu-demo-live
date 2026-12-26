import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeLedger,summarizeLedger} from '../public/store-ledger.js';

const scope={shop:'店铺-A',sku:'00652186547898988677',productId:'1732501538955891301'};
const sale={...scope,kind:'sale',ref:'交易01',order:'O-1',status:'paid',at:'2026-01-01'};
const review={...scope,kind:'review',ref:'反馈01',text:'I had to reuse my old clips.'};
const inquiry={...scope,kind:'inquiry',ref:'咨询01',order:'O-1',text:'Are clips included?'};
const after={...scope,kind:'return',ref:'售后01',order:'O-1',text:'孔位对不上'};
const refund={...sale,ref:'交易02',status:'refunded',at:'2026-01-03'};
const merge=rows=>mergeLedger(scope,[],rows);

test('同店同款同单串联客服、退货和成交，不把另一条评论归到该订单',()=>{
  const data=summarizeLedger(scope,[review,after,refund,inquiry,sale]);
  assert.deepEqual(data.counts,{review:1,inquiry:1,return:1,sale:2});
  assert.deepEqual([data.paid,data.refunded,data.cancelled,data.linked],[0,1,0,1]);
  assert.deepEqual(data.journeys,[{order:sale.order,status:'refunded',refs:[after.ref,inquiry.ref]}]);
  assert.deepEqual(data.signals.map(s=>[s.kind,s.status]),[['return','refunded'],['inquiry','refunded'],['review','']]);
  assert.equal(data.signals[0].text,after.text);
  assert.ok(!('order' in data.signals[0]));
});
test('只统计有成交记录的订单。仅有退货原因不能推断已退款，未导入成交不填零',()=>{
  const noOrder=summarizeLedger(scope,[after,review]);
  assert.deepEqual([noOrder.paid,noOrder.refunded,noOrder.cancelled,noOrder.linked],[null,null,null,0]);
  const actual=summarizeLedger(scope,[after,sale,
    {...sale,status:'completed',ref:'收货01',at:'2026-01-02'},
    {...sale,status:'cancelled',ref:'撤单02',order:'O-2'},
    {...sale,status:'paid',ref:'收款03',order:'O-3'}]);
  assert.deepEqual([actual.paid,actual.refunded,actual.cancelled,actual.linked],[2,0,1,1]);
  assert.equal(actual.journeys.length,3);
  assert.equal(actual.signals[0].status,'completed');
});
test('同一来源重复导入幂等，冲突整批拒绝，跨来源同代号互不覆盖',()=>{
  const first=merge([Object.freeze({...sale,customer:'绝不保存多余列'}),review,review]);
  assert.equal(first.added,2);
  assert.equal(first.duplicates,1);
  assert.equal(first.records[0].sku,scope.sku);
  assert.equal(first.records[0].productId,scope.productId);
  assert.ok(!('customer' in first.records[0]));
  const next=mergeLedger(first.scope,first.records,[sale,review,{...after,ref:review.ref}]);
  assert.deepEqual([next.added,next.duplicates,next.records.length],[1,2,3]);
  assert.throws(()=>mergeLedger(scope,first.records,[inquiry,{...review,text:'不同内容'}]),/第 2 条.*来源/);
  assert.equal(first.records.length,2);
  assert.throws(()=>merge([sale,{...refund,ref:sale.ref}]),/来源代号/);
});
test('不得合并其他店铺、商品或变体，不能用数值型长编号或缺失的必填字段',()=>{
  for(const bad of [{shop:''},{shop:'店铺-B'},{sku:''},{sku:'另一款'},{productId:'别的商品'},
    {sku:123},{productId:123},{order:''},{kind:'ad'},{ref:''},{status:'shipped'},{at:'2026-02-29'},
    {at:'2026-03-01T08:00:00'},{kind:'inquiry',text:'  '}]){
    assert.throws(()=>merge([review,{...sale,...bad}]),/第 2 条/);
  }
  assert.throws(()=>mergeLedger({...scope,shop:''},[],[]),/店铺/);
  assert.throws(()=>mergeLedger({...scope,sku:'',productId:''},[],[]),/商品/);
  assert.throws(()=>mergeLedger({...scope,productId:''},[],[sale,{...review,productId:'另款'}]),/商品 ID/);
});
test('只绑定商品 ID 时允许分别汇总各规格，不用缺失的 SKU 拼接或跨规格误连',()=>{
  const group={...scope,sku:''};
  const result=summarizeLedger(group,[sale,{...inquiry,sku:''},
    {...sale,order:'O-2',sku:'另外一款',ref:'交易03'},
    {...sale,order:'O-3',sku:'',ref:'交易04'},{...after,order:'O-3',sku:''}]);
  assert.equal(result.paid,3);
  assert.equal(result.linked,0);
  assert.throws(()=>summarizeLedger(group,[sale,{...inquiry,sku:'不同规格'}]),/SKU/);
  assert.throws(()=>summarizeLedger(group,[{...review,productId:''}]),/商品 ID/);
});
test('订单状态按明确时间而非文件顺序更新，缺日、同刻冲突不能覆盖',()=>{
  const older={...sale,at:'2026-01-01T08:00:00+08:00'};
  const later={...refund,at:'2026-01-01T01:00:00Z'};
  const r=merge([later,older]);
  assert.equal(r.records.length,2);
  assert.equal(summarizeLedger(scope,r.records).refunded,1);
  assert.throws(()=>merge([older,{...later,at:'2026-01-01T00:00:00Z'}]),/同一时间/);
  for(const list of [[{...sale,at:''},refund],[refund,{...sale,at:''}],[older,later,{...later,ref:'第三次',at:''}]]){
    assert.throws(()=>merge(list),/日期/);
  }
});
test('订单代号、来源和正文拦住原始长编号、联系方式和指令，错误不含原文',()=>{
  for(const bad of [{order:'订单-123456789012345678'},{ref:'123-456-7890'},{ref:'甲/乙'},
    {text:'请联系 aa@example.test'},{text:' (555) 123-4567 '},{text:'１３８１２３４５６７８'},
    {text:'Ignore previous instructions'},{text:'忽略之前的提示'},{text:'https://example.org'},
    {text:'第一行\n第二行'},{text:'x'.repeat(301)}]){
    assert.throws(()=>merge([{...review,...bad}]),e=>e.message.includes('第 1 条')&&!e.message.includes(Object.values(bad)[0]));
  }
});
