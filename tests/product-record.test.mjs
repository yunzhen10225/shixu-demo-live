import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {cloudStore} from '../cloud/store.mjs';
import {createProductFlow} from '../companion/product-workflow.mjs';
import {createPersonalAgent} from '../companion/personal-agent.mjs';
import {planAngle} from '../public/creative-angle.js';
import {writingGuide} from '../public/delivery.js';
import {parseProductRequest} from '../public/product-brief.js';
import {readRecord} from '../public/product-record.js';
const text='新品：折叠支架，面向美国 TikTok，先调研再写满15秒英文脚本，A/B只换首句。';
const data={kind:'script',hook_line:'Need more space?',duration_seconds:15,hook_ab_variants:[{hook_line:'Does it fold?'}],shots:[
  ['0-3s','Need more space?'],['3-9s','Look at the hinge.'],['9-15s','Here is the side view.']
].map(([time_range,voiceover])=>({time_range,visual:'从侧面核对',voiceover}))};
async function setup(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const sql={exec:(query,...args)=>db.prepare(query).all(...args)};
 const {ops,ledger}=cloudStore(sql);
 const calls=[],cards=[],owner='ou_fixture';
 const stage=async p=>{
   calls.push(p);
   const structured=p.work.module==='script'?data:{kind:'needs',pains:[{tag:'收纳'}],real_scenes:[{scene_name:'核对样品'}]};
   return {structured,report:'回放',usageReceipt:{id:'receipt-'+calls.length,tokens:45}};
 };
 const context={};
 const flow=createProductFlow(ops,{stage,businessContext:()=>context});
 const item=await flow.begin({via:'workbench',requestId:'new-item',text}).done;
 const agent=createPersonalAgent({owner,ledger,products:flow,send:async({card})=>{cards.push(card);return 'msg-card-'+cards.length}});
 await agent.handle({type:'im.message.receive_v1',chat_type:'p2p',sender_type:'user',sender_id:owner,message_type:'text',content:'查看新品',message_id:'msg-read-1'});
 const submit=question=>agent.handle({type:'card.action.trigger',operator_id:owner,host:'im_message',message_id:'msg-card-'+cards.length,action_tag:'button',action_name:'shixu_personal',form_value:{question},action_value:cards.at(-1).body.elements.at(-1).elements.at(-1).behaviors[0].value});
 const read=()=>createProductFlow(cloudStore(sql).ops,{stage}).get(item.id);
 return {read,flow,submit,cards,calls,context,id:item.id};
}
test('飞书补充证据后网页检查生效，撤回保留记录，陈旧卡片不能覆盖',async t=>{
 const {read,flow,submit,cards,id,calls}=await setup(t);
 await submit('否定：Look at the hinge.｜样件核对表');
 const stored=read();assert.equal(stored.next.kind,'repair');
 assert.equal(stored.factNotes.length,1);assert.match(stored.drafts[0].check.errors.join(''),/否定/);
 const action={via:'workbench',id,version:1,recordId:stored.recordId,requestId:'undo-web',action:'undoFact'};
 flow.record(action);flow.record(action);
 assert.equal(read().factNotes.length,0);assert.equal(read().drafts[0].check.ok,true);
 assert.ok(read().events.some(e=>e.label.includes('撤回上条证据')));
 await submit('标注：铝合金｜包装');assert.match(JSON.stringify(cards.at(-1)),/未保存/);
 assert.equal(read().factNotes.length,0);assert.equal(calls.length,2);
});
test('卡片核算废稿、网页补录、本版更正与旧版本回填均有对应记录',async t=>{
 const {read,submit,cards,flow,id,calls}=await setup(t);
 await submit('查看成本');
 await submit('成本：审核5 拍摄0 剪辑0 返工0 支出1 时薪60 成片0');
 assert.equal(read().cost.perUnit,null);
 assert.equal(read().cost.total,6);
 await submit('换个角度');
 assert.equal(read().drafts.length,2);
 assert.notEqual(read().drafts[0].angle.key,read().drafts[1].angle.key);
 await submit('第1版成本：审核10');
 assert.equal(read().cost.entries[0].review,10);
 assert.equal(read().cost.entries[0].fees,1);
 assert.equal(read().cost.total,null);
 const x={id,via:'workbench',version:2,recordId:read().recordId,requestId:'web-submit',...readRecord('成本：审核5 拍摄10 剪辑5 返工2 支出1 时薪60 成片2')};
 flow.record(x);flow.record(x);assert.equal(read().cost.perUnit,17);assert.equal(read().cost.tokens,135);
 assert.equal(read().costs.length,3);assert.equal(calls.length,3);
 assert.throws(()=>flow.record({...x,requestId:'old-msg'}),/记录/);
 assert.throws(()=>flow.record({...x,requestId:'invalid-cost',recordId:read().recordId,target:9}),/版号/);
 assert.match(JSON.stringify(cards.at(-1)),/制作成本/);
});
test('更换切入点必须保留目标和明确分镜，锁定首句后拒绝额外生成',async t=>{
 const {context,flow,id,calls,submit}=await setup(t);
 const item=parseProductRequest(text);
 assert.match(writingGuide(item),/三个连贯镜头/);
 assert.doesNotMatch(writingGuide({...item,brief:text+'固定四个镜头'}),/三个连贯镜头|逐镜写全/);
 const initial=planAngle(item);assert.equal(initial.key,'action');
 assert.notEqual(initial.key,planAngle(item,[{angle:initial}]).key);
 context.opening={variable:'opening',a:'Need more space?',b:'Does it fold?'};
 assert.throws(()=>flow.revise({via:'workbench',version:1,id,requestId:'web-rotate',rotate:true}),/锁定/);
 await submit('换个角度');assert.equal(calls.length,2);
});

test('飞书可查看实验设计并换动机，重复的成稿不能算新创意',async t=>{
 const {read,submit,cards,calls}=await setup(t);
 await submit('看实验设计');
 assert.match(JSON.stringify(cards.at(-1)),/商品点击率/);
 assert.equal(calls.length,2);
 await submit('换购买动机');
 assert.equal(calls.length,3);
 const [a,b]=read().drafts;
 assert.notEqual(a.motive.key,b.motive.key);
 assert.equal(b.comparison.kind,'same');
});
