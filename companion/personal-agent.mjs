import {createHash,randomUUID} from 'node:crypto';
import {parseProductRequest} from '../public/product-brief.js';
import {costExample,costLine,formatSummary,lastRecord,readRecord,sourceKinds} from '../public/product-record.js';
import {signalLines,signalSummary} from '../public/buyer-signals.js';
import {experimentLines,motiveLines} from '../public/purchase-direction.js';
import {previewPlan,previewMotive} from '../public/script-plan.js';
import {factReview,sourceLinks} from '../public/product-facts.js';
import {describeSpecs,noteKinds,specs} from '../public/delivery.js';
import {storeDataInput,storeHeader,storeLines,historyLines} from '../public/store-input.js';
import {productLink,storeRequest} from './product-workflow.mjs';
import {intent,parseBrief,tasks} from '../public/brief.js';

const valid=x=>typeof x==='string'&&Boolean(x.trim());
const json=x=>{try{return typeof x==='string'?JSON.parse(x):x}catch{return null}};
const plain=content=>({tag:'plain_text',content});
const block=text=>({tag:'div',text:plain(text)});
const name='shixu_personal';
const ttl=30*60*1000;
const id=(...values)=>createHash('sha256').update(JSON.stringify(values)).digest('hex').slice(0,40);
const linkTo=item=>({tag:'markdown',content:'[打开云端工作台 · 查看全过程]('+productLink(item.id)+')'});
function guidance(item){
  const draft=item.drafts.at(-1),check=draft?.check,next=item.next;
  const lines=[];
  if(check)lines.push((check.seconds?'分镜共 '+check.seconds+' 秒':'时间待核对')+' · 要求'+describeSpecs(specs(item,draft))+' · '+(check.ok?'格式已核对，实物待核实':'暂不用于制作'));
  if(item.lockedPlan)lines.push('按当前锁定的 A/B 方案试拍，输入「看实验设计」可查两组差异。');
  if(next)lines.push('下一步 · '+next.label+'。'+next.detail+(next.kind==='repair'?' 输入「修正问题」生成一次新版。':''));
  if(draft?.planSummary)lines.push('本版写稿依据 · '+draft.planSummary);
  if(draft?.motive){
    lines.push(...motiveLines(draft));
    if(draft.signals){
      lines.push(...signalLines(draft));
      lines.push('输入「看买家依据」查看出处和跨商品重复情况。');
    }
    if(!item.locked&&draft.motive.next)lines.push('另一条思路 · '+draft.motive.next);
    if(!item.locked&&experimentLines(draft).length)lines.push('输入「看实验设计」查看只改证明画面的方案，不消耗模型额度。');
  }else if(draft?.angle)lines.push('切入点 · '+draft.angle.label+'。'+draft.angle.action);
  if(check?.flags?.length)lines.push('商品核对 · '+check.flags[0].message+'（'+check.flags[0].source.slice(0,72)+'）');
  const pace=check?.warnings?.filter(w=>w.includes('7 词的写作目标'));
  if(pace?.length)lines.push('开场试读 · '+pace.map(w=>w.split('，')[0]).join('、')+'。建议各缩至 7 词内。');
  if(item.cost&&draft)lines.push('制作 · '+item.cost.shots+' 镜 · '+formatSummary(item.cost));
  if(draft?.comparison)lines.push('与上一版相比 · '+draft.comparison.explanation);
  else if(draft?.changes?.length)lines.push('本次变化 · '+draft.changes.join('，').slice(0,250));
  const note=item.notes?.at(-1);
  if(note&&noteKinds[note.kind])lines.push('第 '+note.version+' 版 · '+noteKinds[note.kind]+' · '+note.reason);
  if(item.phase==='done'){
    lines.push('「看本店数据」可查订单关联、补录评论、咨询、退货和成交。');
    lines.push('「查看证据」或「查看成本」可查明细和填写方法。记录判断用「仅本次：原因」「个人偏好：原因」「待验证假设：原因」。');
    lines.push('生成新版会调用 1 次模型。输入「改稿：具体要求」'+(item.locked?'，当前已有锁定实验。':draft?.motive&&!draft.motive.next?'。':'或「换购买动机」。'));
    if(note&&noteKinds[note.kind])lines.push('输入「撤回经验」停止引用。');
    const n=item.suggestions?.[0];
    if(n)lines.push('同市场参考 · '+n.title+'（'+noteKinds[n.kind]+'）'+n.reason+'。不自动采用。');
  }
  return lines;
}
const shortcuts=['查看任务','只看草稿','只看待确认'];
const inputCard=(heading,lines,token,button,placeholder,required)=>{
  function action(label,extra={},style='default'){
    return {tag:'button',type:style,text:plain(label),behaviors:[{type:'callback',value:{shixu_personal:token,...extra}}]};
  }
  const form={tag:'form',name:'shixu_form',elements:[
    {tag:'input',name:'question',required:true,placeholder:plain(placeholder),max_length:1000},
    {...action(button,{},'primary'),name,form_action_type:'submit'}
  ]};
  const quick={tag:'column_set',flex_mode:'none',columns:shortcuts.map(label=>({
    tag:'column',width:'weighted',weight:1,elements:[action(label,{shortcut:label})]
  }))};
  return {
    schema:'2.0',config:{update_multi:true,enable_forward:false},
    header:{template:'green',title:plain('拾序  ·  '+heading)},
    body:{elements:[...lines.filter(Boolean).map(block),{tag:'hr'},
      ...(required?[quick,form]:[action(button,{},'primary')])]}
  };
};

export function toPersonalEvent(raw,owner){
  if(!raw||!/^ou_[a-zA-Z0-9_-]+$/.test(owner)||!valid(raw.message_id))return null;
  const messageId=raw.message_id;
  if(raw.type==='im.message.receive_v1'){
    if(raw.chat_type!=='p2p'||raw.sender_type!=='user'||raw.sender_id!==owner||
       raw.message_type!=='text'||!valid(raw.content))return null;
    return {kind:'message',messageId,text:raw.content.trim()};
  }
  if(raw.type!=='card.action.trigger'||raw.operator_id!==owner||raw.action_tag!=='button'||
      (raw.host&&raw.host!=='im_message')||(raw.action_name&&raw.action_name!==name))return null;
  const value=json(raw.action_value);
  const token=value?.shixu_personal;
  const key=value?.shortcut;
  if(key!=null&&!shortcuts.includes(key))return null;
  const fields=json(raw.form_value||'{}');
  if(!valid(token)||!/^[a-f0-9-]{36}$/.test(token)||!fields||Array.isArray(fields)||typeof fields!=='object'||
     (fields.question!=null&&typeof fields.question!=='string'))return null;
  return {kind:'submit',messageId,token,text:key||(fields.question||'').trim()};
}

export function personalWork(question,history){
  const conversation=history.filter(h=>h.step==='已答复').slice(-2).flatMap(h=>[
    {role:'user',text:h.detail.question},{role:'assistant',text:h.detail.answer.slice(0,1800)}
  ]);
  if(!conversation.length){
    const kind=intent(question);
    if(['script','breakdown','needs'].includes(kind))return parseBrief(question,kind);
  }
  return {module:'dialogue',brief:question,conversation};
}

export async function runPersonalModel(work,request=fetch){
  const res=await request('https://shixu-demo-live.vercel.app/api/demo/run-stage',{
    method:'POST',headers:{'content-type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(90000),
    body:JSON.stringify({work})
  });
  const data=await res.json();
  if(!res.ok)throw new Error('文字模型没有返回结果。',{cause:{code:res.status,receipt:data.usageReceipt?.id}});
  const sc=data.structured;
  const answer=work.module==='dialogue'?data.answer:work.module==='script'&&sc?.shots?.length
    ?sc.shots.map((s,i)=>[s.time_range||'镜头 '+(i+1),s.visual,s.voiceover&&'口播　'+s.voiceover].filter(Boolean).join('\n')).join('\n\n')
    :data.report;
  if(!valid(answer))throw new Error('结果为空。');
  return {answer:answer.trim(),model:data.model,receipt:data.usageReceipt?.id,tokens:data.usageReceipt?.tokens};
}

// Only approved personal events enter this function. A message by itself never triggers a model call.
export function createPersonalAgent({readBusiness,owner,ledger,send,run=runPersonalModel,clock=Date.now,readWorks,products,missions}){
  if(!/^ou_[a-zA-Z0-9_-]+$/.test(owner))throw Error('请先确认云端工作台的飞书接收人。');
  const log=(thread,step,detail)=>ledger.log({owner,thread,step,detail});
  async function offer(thread,round,heading,lines,question='',again=false,item=null){
    const token=randomUUID();
    const card=inputCard(heading,[...lines,'30 分钟内限用一次。只查你的云端作品。新品由云端工作台执行，普通提问使用云端对话。'],
      token,question?'确认提交':again?'继续提问':'发给拾序',again?'输入你的追问':'输入问题，比如这条视频怎么复盘？',!question);
    if(item){
      card.body.elements.splice(-2,1,linkTo(item));
      card.body.elements.at(-1).elements.at(-1).text=plain(item.error?'继续任务':'提交操作');
      card.body.elements.at(-1).elements[0].placeholder=plain(item.error?'输入「继续」':'改稿：… 或 仅本次：…');
    }
    const messageId=await send({owner,card,uuid:id(thread,round,token)});
    if(!valid(messageId))throw Error('飞书没有返回卡片编号。');
    ledger.issue({owner,messageId,token,context:{thread,round,question,workId:item?.id,version:item?.drafts.length,sourceId:item?.notes?.at(-1)?.id||'',recordId:lastRecord(item)},expiresAt:clock()+ttl});
    log(thread,'飞书已接收卡片',{messageId,round,heading});
    return {messageId,thread,round};
  }
  const welcome=()=>offer(randomUUID(),1,'个人试用',['点下方按钮查看云端作品，也可以在私聊里发问题。'+(missions?' 发「经营进度」查看最近目标，或从个人候选表选品。':'')]);
  async function handle(raw){
    const event=toPersonalEvent(raw,owner);
    if(!event)return null;
    if(event.kind==='message'){
      if(!ledger.acceptMessage({owner,messageId:event.messageId}))return null;
      const thread=randomUUID();
      const ask=event.text.length<=1000&&!/^(开始|新对话|你好|帮助|拾序)$/.test(event.text)?event.text:'';
      log(thread,'收到私聊',{messageId:event.messageId});
      if(missions&&await missions.message({text:ask,owner,requestId:event.messageId,reply:send}))return {thread,mission:true};
      if(products&&/^(?:查看|打开|继续)(?:上次|最近|最新)?新品(?:任务)?$/.test(ask)){
        const found=products.list().filter(p=>!p.stale)[0];
        if(!found)return offer(thread,1,'最近新品',['还没有新品。输入「新品：」加产品名试试。']);
        const item=products.get(found.id);
        return offer(thread,1,'最近新品',[item.title,...guidance(item),...(readBusiness?.(item.id)||[]),item.error||(item.phase==='done'?'脚本第 '+item.drafts.length+' 版 · '+(item.drafts.at(-1)?.structured?.hook_line||'已保存'):'工作台正在处理。'),
          item.error?'在此卡片输入「继续」，由云端工作台接着执行。':''],'',true,item);
      }
      if(storeDataInput(ask)||/^(?:导入本店数据|本店记录|看本店数据|按本店数据重写)/.test(ask)){
        return offer(thread,1,'本店数据',['在对应作品卡片里输入「看本店数据」。发送「查看最近新品」可取回卡片。批量导入请在公开版打开云端作品。']);
      }
      const parsed=products&&parseProductRequest(ask);
      if(parsed)return offer(thread,1,'新品 · 确认计划',[
        parsed.title,parsed.market+' · '+parsed.platform+' · '+describeSpecs(parsed.creative_requirements),
        ...[previewMotive(parsed),previewPlan(parsed)].filter(Boolean),
        '调研买家需求 → 写分镜脚本 → 保存到同一件作品。检索 1 次，调研和写稿各生成 1 次。主模型限额或繁忙时改用 Cloudflare AI，按实际用量计费。只生成探索稿。',ask
      ],ask);
      return offer(thread,1,ask?'核对问题':'新对话',[ask||'试试「新品：产品名，面向美国 TikTok，调研后写 15 秒英文脚本」。'],ask);
    }
    const context=ledger.claim({owner,messageId:event.messageId,token:event.token,now:clock()});
    if(!context)return null;
    const {thread,round}=context;
    const question=[context.question,event.text].filter(Boolean).join('\n');
    if(!question||question.length>1800||event.text.length>1000)return offer(thread,round,'重新输入',['请填入 1 至 1000 字的问题。本轮没有调用模型。']);
    if(missions&&!context.workId&&await missions.message({text:question,owner,requestId:event.messageId,reply:send}))return {thread,mission:true};
    const local=question.replace(/[，。！？?\s]/g,'');
    const storeInput=question.match(/^(?:导入本店数据|本店记录)[：:\s]+([\s\S]+)$/);
    if(storeInput||/^(?:查看|看|导入)?本店数据$/.test(local)){
      let item=context.workId&&products?.get(context.workId);
      if(!item)return offer(thread,round,'请先选作品',['请从对应作品的卡片打开本店数据。']);
      let info='';
      if(storeInput){
        try{
          item=products.importStore({id:item.id,version:context.version,via:'feishu',actor:owner,requestId:event.messageId,value:storeInput[1]});
          info=item.events.at(-1).detail;
        }catch(e){return offer(thread,round,'未导入',[item.title,e.message,'请核对脱敏代号和列顺序。'],'',true,item)}
      }
      return offer(thread,round+1,'本店数据 · 店铺 API 未连接',[
        item.title,info,...storeLines(item.store),...historyLines(item.store).slice(0,6),
        '输入「本店记录：」后按下列顺序填写，保留空列。仅限脱敏代号，批量文件可在工作台导入。',storeHeader,
        '成交状态填已付款、已完成、已退款或已取消。反馈填写内容，订单代号可留空。',
        item.store?.signals.length&&!item.locked?'输入「按本店数据重写」生成一版，调用 1 次模型。':'查看和导入不会调用模型。'
      ],'',true,item);
    }
    if(storeDataInput(question))return offer(thread,round,'请单独导入本店数据',['在对应作品卡片中以「本店记录：」开头录入，或在公开工作台选择文件。'],'',true,context.workId&&products?.get(context.workId));
    if(readWorks&&/^(?:帮我|请)?(?:查看任务|查任务|查我的任务|我的任务|我的作品|查看作品|查看草稿|只看草稿|草稿|只看待确认|待确认任务)$/.test(local)){
      const all=readWorks().filter(w=>!w.system_check);
      const filter=local.includes('草稿')?'draft':local.includes('待确认')?'waiting_user':'';
      const list=all.filter(w=>!filter||w.status===filter).slice().sort((a,b)=>String(b.updated_at||'').localeCompare(String(a.updated_at||'')));
      const labels={ready:'已有结果',queued:'排队中',running:'生成中',draft:'草稿',waiting_user:'待确认',cancelled:'已暂停',failed:'未完成'};
      const shown=list.slice(0,6);
      log(thread,'查询云端作品',{round,question,total:list.length,workIds:shown.map(w=>w.id)});
      return offer(thread,round+1,'云端作品 · 第 '+round+' 轮',[
        (filter?labels[filter]:'全部作品')+'共 '+list.length+' 条'+(list.length>6?'，显示最近 6 条':'')+'。',
        shown.map((w,i)=>(i+1)+'. '+String(w.title||'未命名').slice(0,80)+' · '+(labels[w.status]||'状态待核对')).join('\n'),
        '可以继续输入「只看草稿」「只看待确认」或「查看任务」。本次未调用模型。'
      ],'',true);
    }
    if(context.workId&&products&&/^(?:查看|看)?买家依据$/.test(local)){
      const item=products.get(context.workId),draft=item?.drafts?.at(-1);
      if(!draft||item.stale||draft.version!==context.version)return offer(thread,round,'请重新查看新品',['脚本版本已变化，请打开最新作品。'],'',true,item);
      const info=signalSummary(draft.signals);
      return offer(thread,round+1,'买家依据 · 第 '+draft.version+' 版',[item.title,info||'本版没有可追溯的买家记录。',...signalLines(draft,true),
        '新品另起一行写「本品评论：原话｜链接」或「同类评论：原话｜链接」。同类反馈仅用于提出假设。'],'',true,item);
    }
    if(context.workId&&products&&/^(?:查看|看)?实验设计$/.test(local)){
      const item=products.get(context.workId),draft=item?.drafts?.at(-1);
      if(!draft||item.stale||draft.version!==context.version)return offer(thread,round,'请重新查看新品',['脚本版本已变化，请打开最新作品。'], '',true,item);
      const lines=item.locked?['当前已有锁定实验，请按原计划执行。',...(readBusiness?.(item.id)||[])]:
        !draft.check?.ok?['这版还有未解决的交付问题，请先修正。']:experimentLines(draft);
      return offer(thread,round+1,'实验设计 · 第 '+draft.version+' 版',[item.title,...motiveLines(draft),
        ...(lines.length?lines:['请先确定要核对的购买问题与证明镜头。']),
        '到工作台「经营目标与视频数据」核对计划。此次查看不锁定实验，不调用模型。'],'',true,item);
    }
    if(context.workId&&products&&/^(?:查看成本|查看证据|撤回证据|(?:第\s*\d+\s*版)?成本\s*[:：]|(?:实测|样品实测|卖家标注|标注|已否定|否定)\s*[:：])/.test(question)){
      let item=products.get(context.workId);
      if(!item||item.stale)return offer(thread,round,'请重新查看新品',['原任务已变动，未保存。']);
      const details=question==='查看成本'||question==='查看证据';
      const costs=question.includes('成本')&&/^(查看|第\s*\d+\s*版)?成本/.test(question);
      if(!details){
        let record;
        try{record=readRecord(question)}catch(e){return offer(thread,round,'未保存',[e.message],'',true,item)}
        try{
          item=products.record({...record,via:'feishu',id:item.id,version:context.version,requestId:event.messageId,actor:owner,recordId:context.recordId||''});
        }catch{return offer(thread,round,'未保存',['请核对版本、最新记录和可撤回的证据，使用这张新卡重新提交。'],'',true,item)}
      }
      const lines=[item.title+' · 第 '+item.drafts.length+' 版'];
      if(costs){
        const c=item.cost;
        lines.push(formatSummary(c),c.calls+' 次模型调用 · '+(c.tokens??'未知')+' Token。模型费按账单折合人民币计入支出。');
        for(const e of c.entries.slice(-4))lines.push('第 '+e.version+' 版 · '+costLine(e));
        lines.push(c.missing.slice(0,3).join('。'),'填写本版累计值，工时按分钟，费用按元。废稿填成片0，只算验收通过的成片。示例',costExample,'可只补部分字段。旧稿用「第1版成本：审核12」。');
      }else{
        const facts=factReview(item,item.drafts.at(-1)?.structured);
        lines.push(...facts.flags.slice(0,3).map(f=>f.message+'（'+f.source.slice(0,72)+'）'));
        if(!facts.flags.length)lines.push('未发现已知冲突，样品与拍摄条件仍需核对。');
        const links=sourceLinks(facts.sources,item.drafts.at(-1)?.structured||{}).filter(x=>x.match);
        if(links.length)lines.push('原文定位（仍需核对） · '+links.slice(0,3).map(x=>x.at+' “'+x.match.match+'” '+x.match.label.slice(0,44)).join('，'));
        lines.push(...facts.sources.slice(-4).map(x=>x.label.slice(0,80)+' · '+x.text.slice(0,150)));
        lines.push('补证填「标注：事实｜来源」「实测：结果｜记录」或「否定：不能用的原话｜依据」。'+(item.factNotes?.length?'「撤回证据」会撤回最后一条补证。':''));
      }
      lines.push('下一步 · '+item.next.label+'。'+item.next.detail,'本次未调用模型。');
      return offer(thread,round+1,(costs?'制作成本':'商品证据')+(details?'':' · 已更新'),lines,'',true,item);
    }
    const product=products&&parseProductRequest(question);
    if(product&&!context.question)return offer(thread,round,'新品 · 确认计划',[
      product.title,product.market+' · '+product.platform+' · '+describeSpecs(product.creative_requirements),
      ...[previewMotive(product),previewPlan(product)].filter(Boolean),
      '工作台会保存原始要求、调研依据和脚本探索稿。检索 1 次，调研和写稿各生成 1 次。主模型限额或繁忙时改用 Cloudflare AI，按实际用量计费。'
    ],question);
    if(product||context.workId&&products){
      const edit=!product&&(question===storeRequest?[null,storeRequest]:question.match(/^(?:改稿|修改脚本|重写脚本)[：:\s]+([\s\S]+)/));
      const resume=!product&&/^继续(执行|任务)?[。！]?$/.test(question);
      const rotate=!product&&context.workId&&/^(?:换个角度|换购买动机|换个购买动机)[。！]?$/.test(question);
      if(rotate&&products.get(context.workId)?.locked)return offer(thread,round,'暂不能换角度',['实验已锁定，请保留对照条件。本次未调用模型。'],'',true,products.get(context.workId));
      const repair=!product&&context.workId&&/^修正问题[。！]?$/.test(question);
      const remember=!product&&context.workId&&question.match(/^(仅本次|个人偏好|待验证假设)[：:]\s*([\s\S]{1,360})$/);
      if(!product&&context.workId&&(remember||question==='撤回经验')){
        const kind=remember?({'仅本次':'once','个人偏好':'preference','待验证假设':'hypothesis'})[remember[1]]:'withdraw';
        let saved;
        try{
          saved=products.note({via:'feishu',requestId:event.messageId,actor:owner,id:context.workId,version:context.version,
            kind,reason:remember?.[2],sourceId:context.sourceId});
        }catch{
          const latest=products.get(context.workId);
          return offer(thread,round,'判断未保存',['记录或版本有变化，请核对最新一版后提交。'],'',true,latest);
        }
        return offer(thread,round+1,remember?'判断已保存':'判断已撤回',[saved.title,...guidance(saved)],'',true,saved);
      }
      if(!product&&!edit&&!resume&&!repair&&!rotate&&context.workId){
        const item=products.get(context.workId);
        if(item)return offer(thread,round,'请核对操作',[item.title,...guidance(item),item.error?'请在下方输入「继续」。':'修改脚本请以「改稿：」开头，普通问题可以直接发私聊。','本次没有调用模型。'],'',true,item);
      }
      const info={via:'feishu',thread,requestId:event.messageId,actor:owner};
      if(product||edit||resume||repair||rotate){
        const relay=async(which,item)=>{
          if(which==='result'){
            const draft=item.drafts.at(-1);
            const lines=item.error?[item.title,item.error,'输入「继续」可以从未完成的步骤接着执行。']:[
              item.title+' · 探索稿',...guidance(item),
              ...draft.structured.shots.slice(0,10).map(s=>[s.time_range,s.visual,s.voiceover].filter(Boolean).join('  ').slice(0,350)),
              !item.locked&&draft.check?.alternative?'备选首句 · '+draft.check.alternative:''
            ];
            const response=await offer(thread,round+1,item.error?'任务未完成':'脚本第 '+item.drafts.length+' 版',lines,'',true,item);
            return response.messageId;
          }
          const research=item.research?.structured;
          const lines=which==='start'?[item.title,item.research?'正在沿用原调研修改脚本。':resume?'正在原作品上继续调研。':'已在工作台建档，正在调研买家需求。']:
            [item.title,'待验证的需求 · '+research.pains[0].tag,'候选场景 · '+research.real_scenes[0].scene_name,
             '调研已保存。正在起草分镜，待核实内容不作为商品承诺。'];
          const card={schema:'2.0',config:{update_multi:true,enable_forward:false},
            header:{template:'green',title:plain('拾序  ·  '+(which==='start'?'任务已接收':'调研完成'))},
            body:{elements:[...lines.map(block),linkTo(item)]}};
          const messageId=await send({owner,card,uuid:id(thread,round,which,event.messageId)});
          log(thread,'工作台进度',{workId:item.id,messageId,which});
          return messageId;
        };
        try{
          const job=product?products.begin({...info,text:question},relay):
            products.revise({...info,id:context.workId,version:context.version,repair:!!repair,rotate:!!rotate,change:edit?.[1]||''},relay);
          log(thread,'工作台已接手',{workId:job.item.id,messageId:event.messageId,round});
          await job.done;
          return null;
        }catch{
          return offer(thread,round,'请核对原作品',['任务或版本已变化，请在工作台查看最新结果。']);
        }
      }
    }
    const history=ledger.history(owner,thread);
    let work;
    try{work=personalWork(question,history)}catch{return offer(thread,round,'重新输入',['请补充产品和任务要求。本轮没有调用模型。'])}
    log(thread,'本人确认',{round,messageId:event.messageId,question,module:work.module});
    let result;
    try{
      result=await run(work);
      if(!valid(result?.answer))throw Error('空答复');
    }catch(error){
      const code=error.cause?.code;
      log(thread,'回答未完成',{round,code,receipt:error.cause?.receipt});
      const reason=code===429?'文字模型额度不足。':code===503?'文字模型暂时不可用。':'未取得完整回答。';
      return offer(thread,round,'回答未完成',[reason+'没有自动重试，请先核对用量。可以重新输入问题。']);
    }
    const {answer,model,tokens,receipt}=result;
    log(thread,'已答复',{round,question,answer,model,tokens,receipt});
    // Keep output within the card limit. Split long reports without cutting a Unicode character.
    const chunks=Array.from(answer);
    const lines=[];
    for(let i=0;i<chunks.length;i+=850)lines.push(chunks.slice(i,i+850).join(''));
    const title=tasks[work.module]||'答复';
    let page=1;
    while(lines.length>4){
      const card={config:{wide_screen_mode:true},header:{title:plain('拾序  ·  '+title+'  ·  '+page)},elements:lines.splice(0,4).map(block)};
      const messageId=await send({owner,card,uuid:id(thread,round,page++)});
      log(thread,'飞书已接收正文',{round,messageId});
    }
    return offer(thread,round+1,title+'  ·  第 '+round+' 轮',[...lines,[model,tokens!=null&&tokens+' Token'].filter(Boolean).join(' · ')],'',true);
  }
  return {welcome,handle};
}
