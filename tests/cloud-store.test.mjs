import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {cloudStore} from '../cloud/store.mjs';
import {createProductFlow} from '../companion/product-workflow.mjs';
import {createPersonalAgent} from '../companion/personal-agent.mjs';

function memory(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const sql={exec:(query,...args)=>db.prepare(query).all(...args)};
  return {open:()=>cloudStore(sql),sql};
}
const owner='ou_fixture';
const request={via:'feishu',requestId:'msg-product-1',actor:owner,thread:'test-thread',
  text:'新品：折叠水碗，面向美国 TikTok，先调研再写 15 秒英文脚本'};
const research={report:'买家调研样例',structured:{kind:'needs',pains:[{tag:'收纳'}],real_scenes:[{scene_name:'遛狗'}]}};
const script={report:'脚本样例',structured:{kind:'script',shots:[{time_range:'0–3s',visual:'展开碗',voiceover:'Need a bowl?'}]}};

test('云端记录同名编号按类型区分，更新保持建档时间，按作品读取最新结果',t=>{
  const {open}=memory(t);
  const {ops}=open();
  const w=ops.createWork({title:'样例',status:'ready',revision:9,id:'untrusted'});
  assert.match(w.id,/^work-[0-9a-f-]{36}$/);
  assert.equal(w.status,'draft');
  assert.equal(w.revision,1);
  const date='2025-12-01T00:00:00Z';
  ops.save('result',{id:w.id,workId:w.id,created_at:date,report:'旧稿'});
  ops.save('result',{id:'other',workId:'work-other',report:'其他作品'});
  ops.save('result',{id:'second',workId:w.id,created_at:date,report:'新稿'});
  const updated=ops.save('result',{id:w.id,workId:w.id,report:'已核对'});
  assert.equal(updated.created_at,date);
  assert.ok(Number.isFinite(Date.parse(updated.updated_at)));
  updated.report='未保存改动';
  const next=open().ops;
  assert.deepEqual(next.work(w.id),w);
  assert.deepEqual(next.results(w.id).map(r=>r.report),['新稿','已核对']);
  assert.equal(next.all('result')[0].id,'other');
  assert.equal(next.get('result','missing'),null);
});

test('云端飞书回调按本人、原消息、有效期领取一次，重建实例仍可去重',t=>{
  const {open,sql}=memory(t);
  const card={owner,token:'opaque-fixture',messageId:'om_card',expiresAt:2000,context:{round:1,notes:[0,false,null]}};
  const a=open().ledger;
  a.issue(card);
  const b=open().ledger;
  assert.notEqual(sql.exec('SELECT token_digest FROM sx_agent_cards')[0].token_digest,card.token);
  assert.throws(()=>b.issue({...card,owner:'ou_other'}),/重复/);
  for(const bad of [{owner:'ou_other'},{messageId:'wrong'},{token:'wrong'},{now:NaN},{now:2000}])
    assert.equal(b.claim({...card,now:1000,...bad}),null);
  assert.deepEqual(a.claim({...card,now:1999}),card.context);
  assert.equal(b.claim({...card,now:1999}),null);
  assert.equal(a.acceptMessage(card),true);
  assert.equal(b.acceptMessage(card),false);
  assert.equal(b.acceptMessage({...card,owner:'ou_other'}),true);
  assert.equal(b.acceptMessage({...card,owner:''}),false);
  a.log({owner,thread:'a',step:'提交',detail:card.context});
  a.log({owner,thread:'b',step:'另一轮',detail:false});
  a.log({owner:'ou_other',thread:'a',step:'其他用户',detail:null});
  b.log({owner,thread:'a',step:'完成',detail:0});
  const c=open().ledger;
  assert.deepEqual(c.history(owner,'a').map(r=>[r.step,r.detail]),[['提交',card.context],['完成',0]]);
  assert.deepEqual(c.history(owner,'b').map(r=>r.detail),[false]);
  assert.deepEqual(c.history('ou_other','a').map(r=>r.detail),[null]);
});

test('飞书确认、云端调研与脚本、网页改稿共用一件作品，重放不新增调用',async t=>{
  const {open}=memory(t);
  const cards=[],calls=[];
  const stage=async input=>{
    calls.push(input);
    return input.work.module==='needs'?research:script;
  };
  const connect=()=>{
    const {ops,ledger}=open();
    const products=createProductFlow(ops,{stage});
    const agent=createPersonalAgent({owner,ledger,products,send:async({card})=>{
      cards.push(card);return 'msg-card-'+cards.length;
    },run:async()=>{throw Error('新品不应进入普通问答');}});
    return {products,agent,ops};
  };
  const first=connect();
  const msg={type:'im.message.receive_v1',chat_type:'p2p',sender_type:'user',sender_id:owner,
    message_type:'text',content:request.text,message_id:request.requestId};
  await first.agent.handle(msg);
  assert.equal(await connect().agent.handle(msg),null);
  assert.equal(cards.length,1);
  assert.equal(calls.length,0);
  const button=cards[0].body.elements.at(-1);
  const action={type:'card.action.trigger',operator_id:owner,host:'im_message',message_id:'msg-card-1',
    action_tag:'button',action_name:'shixu_personal',form_value:'{}',action_value:button.behaviors[0].value};
  await Promise.all([first.agent.handle(action),connect().agent.handle(action)]);
  const page=connect();
  const list=page.products.list();
  assert.equal(list.length,1);
  const id=list[0].id;
  const item=page.products.get(id);
  assert.equal(item.phase,'done');
  assert.deepEqual(item.drafts[0].basis,[item.research.id]);
  assert.equal(page.ops.results(id).length,1);
  // This fixture supplies only a three-second fragment of the requested 15s.
  assert.equal(page.ops.work(id).status,'waiting_user');
  assert.equal(item.next.kind,'repair');
  assert.match(item.drafts[0].check.errors.join(' '),/15 秒/);
  assert.doesNotMatch(JSON.stringify(item),/ou_fixture|msg-card-|actorKey|requestKey/);
  const edit={id,via:'workbench',requestId:'web-edit-1',version:1,change:'首句改短'};
  await page.products.revise(edit).done;
  const reopened=connect();
  assert.equal(reopened.products.revise(edit).duplicate,true);
  const final=reopened.products.get(id);
  assert.deepEqual(final.drafts.map(d=>d.version),[1,2]);
  assert.deepEqual(final.drafts[1].basis,[item.research.id]);
  assert.deepEqual(calls.map(c=>c.work.module),['needs','script','script']);
  assert.equal(calls[2].previous_results[0].id,item.research.id);
  assert.equal(reopened.ops.all('activity').length,final.events.length);
});

test('调研完成后进程中断，新实例恢复时保留原证据，仅在确认后继续写稿',async t=>{
  const {open}=memory(t);
  const {ops}=open();
  let entered;
  const waiting=new Promise(resolve=>{entered=resolve});
  const initial=createProductFlow(ops,{stage:async input=>{
    if(input.work.module==='needs')return research;
    entered();return new Promise(()=>{});
  }});
  const initialJob=initial.begin(request);
  await waiting;
  const id=initialJob.item.id;
  const before=initial.get(id);
  assert.equal(before.phase,'script');
  const calls=[];
  const flow=createProductFlow(open().ops,{stage:async input=>{calls.push(input);return script}});
  flow.recover();
  assert.equal(flow.get(id).phase,'error');
  assert.equal(flow.begin(request).duplicate,true);
  assert.equal(calls.length,0);
  const done=await flow.revise({id,via:'feishu',requestId:'msg-resume',version:0}).done;
  assert.deepEqual(calls.map(c=>c.work.module),['script']);
  assert.equal(done.phase,'done');
  assert.deepEqual(done.drafts[0].basis,[before.research.id]);
});

test('同一脚本的飞书修正、网页版判断、撤回和旧卡保护均可跨会话复用',async t=>{
  const {open}=memory(t);
  const {ops,ledger}=open();
  const cards=[],calls=[];
  const draft={kind:'script',hook_line:'Want a bowl?',duration_seconds:15,
    hook_ab_variants:[{hook_line:'Water break?'}],
    shots:['Want a bowl?','Watch this.','It opens.','Check the rim.','Choose your size.'].map((voiceover,i)=>({
      visual:'展示实物',time_range:(3*i)+'–'+(3*i+3)+'s',voiceover}))};
  const stage=async input=>{
    calls.push(input);
    if(input.work.module==='needs')return research;
    return {report:'待核对',structured:calls.length===2?{...draft,duration_seconds:9,shots:draft.shots.slice(0,3)}:draft};
  };
  const flow=createProductFlow(ops,{stage});
  const initial=await flow.begin({...request,text:request.text+'，两版只改首句'}).done;
  assert.equal(initial.next.kind,'repair');
  const id=initial.id;
  const client=createPersonalAgent({owner,ledger,products:flow,send:async({card})=>{cards.push(card);return 'card-test-'+cards.length}});
  await client.handle({type:'im.message.receive_v1',chat_type:'p2p',sender_type:'user',sender_id:owner,
    message_type:'text',content:'查看新品',message_id:'msg-read-1'});
  const submit=(n,question)=>client.handle({type:'card.action.trigger',operator_id:owner,host:'im_message',
    message_id:'card-test-'+n,action_tag:'button',action_name:'shixu_personal',
    form_value:{question},action_value:cards[n-1].body.elements.at(-1).elements.at(-1).behaviors[0].value});
  assert.match(JSON.stringify(cards[0]),/分镜共 9 秒/);
  await submit(1,'修正问题');
  assert.equal(calls.length,3);
  assert.match(calls.at(-1).work.brief,/9 秒/);
  const updated=flow.get(id);
  assert.equal(updated.drafts.length,2);
  assert.equal(updated.drafts[0].check.ok,false);
  assert.equal(updated.drafts[1].check.ok,true);
  assert.ok(updated.drafts[1].changes.includes('第 4 镜新增'));
  assert.equal(updated.next.kind,'review');
  assert.match(JSON.stringify(cards.at(-1)),/Water break/);
  const latestCard=cards.length;
  await submit(latestCard,'待验证假设：试验先展示碗沿的开头');
  await submit(latestCard,'待验证假设：重复操作');
  const fresh=createProductFlow(open().ops,{stage});
  const entry=fresh.get(id).notes[0];
  assert.equal(entry.via,'feishu');
  assert.equal(entry.kind,'hypothesis');
  assert.equal(entry.previous,initial.drafts[0].id);
  assert.equal(entry.draftId,updated.drafts[1].id);
  assert.equal(fresh.get(id).notes.length,1);
  assert.equal(calls.length,3);
  const other=await fresh.begin({...request,requestId:'second-product'}).done;
  assert.equal(other.suggestions[0].id,id);
  assert.doesNotMatch(JSON.stringify(calls),/试验先展示/);
  const staleCard=cards.length;
  const act={id,version:2,requestId:'note-workbench',via:'workbench',kind:'withdraw',sourceId:entry.id};
  assert.throws(()=>fresh.note({...act,version:1}),/版本/);
  fresh.note(act);
  fresh.note(act);
  assert.equal(flow.get(other.id).suggestions.length,0);
  assert.equal(flow.get(id).notes.length,2);
  await submit(staleCard,'个人偏好：旧卡不能覆盖新决定');
  assert.equal(flow.get(id).notes.length,2);
  assert.match(JSON.stringify(cards.at(-1)),/判断未保存/);
  const once={...act,kind:'once',sourceId:fresh.get(id).notes.at(-1).id,reason:'只用于本件',requestId:'note-once'};
  fresh.note(once);
  assert.equal(flow.get(other.id).suggestions.length,0);
  assert.equal(calls.length,5);
});

test('旧作品缺少时长类型和首句标记时，飞书卡片与网页检查使用同一份需求',async t=>{
  const {ops,ledger}=memory(t).open();
  const flow=createProductFlow(ops,{stage:async input=>input.work.module==='needs'?research:script});
  const item=await flow.begin({...request,text:request.text+'，给两个只改首句的版本'}).done;
  const saved=ops.get('product_run',item.id);
  delete saved.creative_requirements.duration_mode;
  delete saved.creative_requirements.opening_pair;
  delete saved.drafts[0].requirements;
  ops.save('product_run',saved);
  assert.match(flow.get(item.id).drafts[0].check.errors.join(' '),/写满 15 秒/);
  const cards=[];
  const client=createPersonalAgent({owner,ledger,products:flow,send:async({card})=>{cards.push(card);return 'card-legacy'}});
  await client.handle({type:'im.message.receive_v1',chat_type:'p2p',sender_type:'user',sender_id:owner,
    message_type:'text',content:'查看新品',message_id:'msg-legacy'});
  assert.match(JSON.stringify(cards[0]),/要求写满 15 秒 · 只换首句/);
});
