import {randomUUID,createHash} from 'node:crypto';
import {advice,draftCheck,diffDraft,specs,shotLayout,writingGuide,noteKinds} from '../public/delivery.js';
import {mergeLedger} from '../public/store-ledger.js';
import {parseStore,ledgerView,productScope} from '../public/store-input.js';
import {repeatedCreative} from '../public/creative-history.js';
import {signalReview,researchMaterial} from '../public/buyer-signals.js';
import {purchaseDirection,varyDirection} from '../public/purchase-direction.js';
import {compareCreativeDrafts} from '../public/creative-comparison.js';
import {scriptPlan,outline,reserveCaption} from '../public/script-plan.js';
import {planAngle} from '../public/creative-angle.js';
import {saveRecord,lastRecord} from '../public/product-record.js';
import {costSummary} from '../public/production-cost.js';
import {parseProductRequest} from '../public/product-brief.js';
import {restoreFromPlan,diagnose,stagingIssue,rebuildSetup} from './mission-correction.mjs';

const iso=()=>new Date().toISOString();
const asText=x=>typeof x==='string'?x.trim():'';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const nonempty=x=>Array.isArray(x)&&x.length>0;
export const productLink=id=>'https://shixu-demo-live.vercel.app/?view=assistant&product='+encodeURIComponent(id);
const labels={needs:'调研',script:'脚本'};
const researchPrompt='优先检索目标市场的产品原页、买家评论和反例。将来源性质、具体场景、替代品与适用边界写在调研理由中。';
export const storeRequest='按本店数据重写';
export const rotateRequest='换购买动机。以另一个买家决策重新设计处境、证明动作和结尾。各稿内部仍按原要求做对照。';
export function stagePayload(item,kind,change='',angle,locked=false,recent=[],repair=false,previousSetup){
  const {id,title,brief,market,platform,creative_requirements}=item;
  const prior=item.research;
  const material=researchMaterial(brief);
  const source=material.replace(/([^\n])(商品页|买家评论|用户反馈|商品链接|资料来源)[：:]/g,'$1\n$2：').split('\n').filter(line=>/https?:\/\//.test(line)).join('\n');
  const work={id,title,market,platform,module:kind,creative_requirements,
    brief:material+'\n'+researchPrompt,strategy:{sources:source}};
  const previous_results=[];
  if(kind==='script'){
    if(!prior?.id||prior.workId!==id||!prior.structured)throw Error('缺少本作品的调研，不能写脚本。');
    work.creative_requirements=specs(item);
    const selected=angle||planAngle(item);
    const {plan,task,summary}=scriptPlan(item,selected,locked);
    const r=work.creative_requirements;
    const rotate=change===rotateRequest;
    const past=item.drafts?.at(-1);
    const previous=repair&&!locked?item.drafts.findLast(d=>d.motive):undefined;
    let m=locked?undefined:purchaseDirection(plan,past,rotate);
    if(previous){
      const {basis,basisIndex,...original}=previous.motive;
      const live=basis&&plan.signals.quotes.find(q=>q.source===basis.source&&q.quote===basis.quote&&q.scope===basis.scope);
      if((basis||basisIndex!=null)&&!live)throw Object.assign(Error('stale evidence'),{reason:'原购买问题的证据已变化，请重新核对资料'});
      m={...original,basis:live};
    }else if(!locked)varyDirection(m,plan,recent,id,previousSetup);
    if(m?.basis){
      m.basisIndex=plan.signals.quotes.indexOf(m.basis);
      delete m.basis;
    }
    if(plan.signals.next&&!locked)plan.behavior=plan.signals.next;
    delete plan.signals;
    const direction=m?{...selected,key:m.key,label:m.question,action:m.proof}:selected;
    if(!plan.measured.length&&r.opening_pair&&shotLayout(item,r,locked).compact){
      plan.beats=outline(plan,direction,r.language,m);
      if(plan.beats)plan.focus=plan.beats[0].opening+'。'+plan.beats[2].visual+'。';
    }
    if(m){
      plan.motive=m;
      plan.focus=m.proof;
    }
    const request=reserveCaption(plan,direction,task);
    work.script_plan=plan;
    work.plan_summary=summary;
    work.brief=request+'\n只写供验证的探索稿，保留真实买家问题与具体核对动作。不得冒充买家，不得编造体验、价格、销量或认证。\n'+writingGuide(item,{...direction,starts:[],action:plan.focus},locked);
    const data=prior.structured;
    const scene=data.real_scenes?.[0]?.scene_name;
    const pain=data.pains?.[0]?.tag;
    work.strategy={scene,pain,priority:'先展示实际动作，再解释使用场景，最后给出选择建议。'};
    previous_results.push({id:prior.id,workId:id,module:'needs',revision:prior.revision,structured:data});
    if(rotate){
      work.brief+='\n'+rotateRequest;
    }else if(change&&change!==storeRequest){
      if(repair&&!locked&&plan.beats&&/B 句混入正文/.test(change)){
        work.brief+='\n前版把备选首句重复放进正文。请沿用同一购买问题和底稿，让结尾落到买家能做的核对动作。';
      }else work.prior_draft=item.drafts.at(-1)?.structured||'';
      work.brief+='\n对上版脚本的修改要求：'+change;
    }
  }
  return {work,previous_results};
}

function checked(data,kind){
  const s=data?.structured;
  if(!asText(data?.report)||s?.kind!==kind) return false;
  if(kind==='needs')return nonempty(s.pains)&&s.pains.some(p=>asText(p.tag))&&nonempty(s.real_scenes);
  return nonempty(s.shots)&&s.shots.every(x=>asText(x.time_range)&&asText(x.visual))&&s.shots.some(x=>asText(x.voiceover));
}
const sourceName=via=>via==='feishu'?'飞书私聊':'工作台';
const checkId=value=>typeof value==='string'&&/^[\w-]{6,128}$/.test(value);
const copy=x=>structuredClone(x);
function projectView(value){
  const {owner,thread,requestKey,...item}=value;
  return {...item,events:item.events.map(({msg,actorKey,...e})=>e)};
}
export function productSummary(item){
  return {id:item.id,title:item.title,phase:item.phase,market:item.market,platform:item.platform,
    via:item.via,created_at:item.created_at,updated_at:item.updated_at,number:item.drafts.length,
    stale:!!item.stale,error:item.error,next:item.next};
}

// The work record owns the entire chain. The research is an ordinary needs result.
// An exploratory script is attached to that result and cannot impersonate a human review.
export function createProductFlow(ops,{stage,businessContext,missionAllowed}){
  const active=new Map();
  const read=id=>ops.get('product_run',id);
  const current=item=>{
    const work=ops.get('work',item.id);
    return work&&work.revision===item.revision&&work.module==='needs'&&work.status!=='cancelled'&&
     (ops.results(item.id).find(r=>r.module==='needs'&&!r.stale)?.id===item.research?.id);
  };
  function log(item,who,label,detail='',extra={}){
    item.events.push({at:iso(),who,label,detail,...extra});
    ops.save('product_run',item);
    ops.audit('agent.product',{workId:item.id,label,source:who,revision:item.revision});
  }
  const storeId=(item,s)=>hash([item.platform,item.market,s.shop,s.sku?'sku':'id',s.sku||s.productId]);
  function readStore(item,scope=item.storeScope){
    if(!scope)return;
    const entry=ops.get('store_feed',storeId(item,scope));
    if(entry?.scope.productId&&scope.productId&&entry.scope.productId!==scope.productId)
      throw Error('此 SKU 已关联其他商品 ID，请核对。');
    return entry;
  }
  function storeView(item){
    const entry=readStore(item);
    if(!entry)return;
    return {...ledgerView(entry.scope,entry.records),revision:entry.revision,at:entry.updated_at};
  }
  function importStore({id,version,via,requestId,value,actor}){
    const item=read(id);
    if(!item||!current(item)||!checkId(requestId)||!['feishu','workbench'].includes(via))throw Error('请打开当前作品。');
    if(item.events.some(e=>e.who===sourceName(via)&&e.msg===requestId))return get(id);
    if(active.has(id)||!['done','error'].includes(item.phase)||version!==item.drafts.length)throw Error('版本已变化，请刷新后导入。');
    const batch=parseStore(value,item.storeScope);
    const entry=readStore(item,batch.scope);
    const merged=mergeLedger(entry?.scope||batch.scope,entry?.records||[],batch.records);
    if(!merged.scope.productId)merged.scope.productId=merged.records.find(r=>r.productId)?.productId||'';
    if(JSON.stringify(merged.records).length>340000)throw Error('本商品记录过多，请先缩小范围。');
    const revision=entry&&!merged.added?entry.revision:randomUUID();
    if(merged.added)ops.save('store_feed',{id:storeId(item,merged.scope),scope:merged.scope,records:merged.records,revision});
    item.storeScope=merged.scope;
    log(item,sourceName(via),'导入本店数据','新增 '+merged.added+' 条，重复 '+(merged.duplicates+batch.duplicates)+' 条。原稿和实验不变。',
      {msg:requestId,actorKey:actor?hash(actor):undefined,storeRevision:revision,version,refs:batch.records.map(r=>r.kind+':'+r.ref)});
    return get(id);
  }
  function present(item,full=false){
    const value=projectView({...item,stale:!current(item)});
    const ctx=value.stale?null:businessContext?.(item.id);
    value.drafts=item.drafts.map((d,i)=>!full&&i!==item.drafts.length-1?d:
      {...d,check:draftCheck(item,d),changes:diffDraft(item.drafts[i-1]?.structured,d.structured)});
    if(full){
      value.store=storeView(item);
      value.cost=costSummary(item);
      value.locked=!!(ctx?.opening||ctx?.planId);
      if(ctx?.lockedPlan)value.lockedPlan=ctx.lockedPlan;
    }
    value.businessAt=ctx?.updated;
    value.next=advice(value,ctx);
    if(full){
      value.suggestions=ops.all('product_run').filter(p=>p.id!==item.id&&p.market===item.market&&p.platform===item.platform&&
        p.creative_requirements?.language===item.creative_requirements?.language&&p.notes?.length&&current(p))
        .flatMap(p=>{
          const n=p.notes.at(-1);
          return n.version===p.drafts.length&&['hypothesis','preference'].includes(n.kind)?
            [{id:p.id,title:p.title,version:n.version,reason:n.reason,kind:n.kind,at:n.at}]:[];
        }).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,3);
    }
    return value;
  }
  function get(id){
    const item=read(id);
    return item?present(item,true):null;
  }
  function list(){return ops.all('product_run').map(item=>productSummary(present(item)))}
  function note({id,version,via,requestId,kind,reason,actor,sourceId}){
    const item=read(id),why=asText(reason);
    if(!item||!current(item)||!checkId(requestId)||!['feishu','workbench'].includes(via))throw Error('请打开当前作品。');
    if(item.events.some(e=>e.who===sourceName(via)&&e.msg===requestId))return get(id);
    if(active.has(id)||item.phase!=='done'||version!==item.drafts.length||!version)throw Error('版本已变化，请打开最新一版。');
    const d=item.drafts.at(-1),prev=item.drafts.at(-2),prior=item.notes?.at(-1);
    if(sourceId!==(prior?.id||''))throw Error('记录已变化，请刷新。');
    if(kind==='withdraw'){
      if(!prior||prior.kind==='withdraw')throw Error('没有可撤回的判断。');
    }else if(!Object.hasOwn(noteKinds,kind)||!why||why.length>360)throw Error('请写下判断原因，最多 360 字。');
    const entry={id:randomUUID(),version,at:iso(),kind,via,reason:kind==='withdraw'?'':why,
      draftId:d.id,previous:prev?.id,source:item.research.id,replaces:prior?.id,
      before:prev?.structured?.shots?.[0]?.voiceover||'',after:d.structured.shots?.[0]?.voiceover||'',
      changes:diffDraft(prev?.structured,d.structured)};
    (item.notes??=[]).push(entry);
    log(item,sourceName(via),kind==='withdraw'?'撤回判断':'记录判断 · '+noteKinds[kind],
      '第 '+version+' 版 · '+(entry.reason||'停止引用上条判断，原记录保留。'),
      {msg:requestId,actorKey:actor?hash(actor):undefined,resultId:d.id,basis:[entry.source,prev?.id].filter(Boolean),decisionId:entry.id});
    return get(id);
  }

  function record(input){
    const {id,via,version,requestId,recordId,actor}=input;
    const item=read(id);
    if(!item||!current(item)||!checkId(requestId)||!['feishu','workbench'].includes(via))throw Error('请打开当前作品。');
    if(item.events.some(e=>e.who===sourceName(via)&&e.msg===requestId))return get(id);
    if(active.has(id)||!version||item.phase!=='done'||version!==item.drafts.length||recordId!==lastRecord(item))
      throw Error('版本或记录已变化，请重新查看新品。');
    const meta={id:randomUUID(),via,at:iso()};
    const saved=saveRecord(item,input,meta);
    item.recordId=meta.id;
    const draft=item.drafts[saved.version-1];
    log(item,sourceName(via),saved.label,'第 '+saved.version+' 版 · '+saved.detail,
      {msg:requestId,actorKey:actor?hash(actor):undefined,resultId:draft.id,basis:[item.research.id],recordId:meta.id});
    const next=get(id).next;
    ops.save('work',{...ops.work(id),status:next.kind==='repair'?'waiting_user':'ready',next:next.label+'。'+next.detail});
    return get(id);
  }
  function begin({text,via,requestId,thread,actor,missionId,trial},notify){
    const parsed=typeof text==='string'&&text.length<=1800&&parseProductRequest(text);
    if(!parsed||!checkId(requestId)||!['feishu','workbench'].includes(via))throw Error('请提供新品名称、市场和任务要求。');
    const key=hash([via,requestId]);
    const found=ops.all('product_run').find(i=>i.requestKey===key);
    if(found)return {item:get(found.id),done:active.get(found.id)||Promise.resolve(get(found.id)),duplicate:true};
    const scope=productScope(text);
    if(scope===null)throw Error('请核对本店商品的店铺代号、SKU 和商品 ID。');
    if(scope){readStore(parsed,scope);parsed.storeScope=scope}
    const w=ops.createWork({...parsed,module:'needs',product_workflow:true});
    const item={...parsed,id:w.id,revision:w.revision,phase:'needs',created_at:w.created_at,via,
      requestKey:key,thread,...(missionId?{missionId,trial}:{}),events:[],drafts:[],research:null};
    ops.save('work',{...w,market:parsed.market,platform:parsed.platform,agent_product:true,status:'running',next:'正在调研买家需求。'});
    log(item,missionId?'拾序 Agent':sourceName(via),missionId?'按经营目标建立作品':'提交新品',parsed.brief,{msg:requestId,actorKey:actor?hash(actor):undefined});
    return launch(item,notify,'',missionId);
  }
  function restore(id,missionId,version){
    const item=read(id);
    if(!item||!missionId||item.missionId!==missionId||!missionAllowed?.(missionId,id)||
      !current(item)||active.has(id)||item.phase!=='done'||item.drafts.length!==version)
      throw Error('原作品已变更，停止自动修正。');
    const context=businessContext?.(id),store=storeView(item),last=item.drafts.at(-1);
    if(context?.planId||context?.opening||!last||last.plan||last.storeRevision!==store?.revision||
      JSON.stringify(last.factBasis||[])!==JSON.stringify((item.factNotes||[]).map(n=>n.id)))
      throw Error('原方案已锁定或证据已变化，未自动改稿。');
    const check=draftCheck(item,last);
    if(check.ok)return;
    const change=check.errors.join('；');
    const source=last.motive?last:item.lastRepair&&item.drafts.findLast(d=>d.motive);
    if(!source||source.storeRevision!==last.storeRevision||source.basis?.[0]!==item.research?.id||
      JSON.stringify(source.factBasis)!==JSON.stringify(last.factBasis))return;
    const {work}=stagePayload({...item,store,snapshots:context?.snapshots},'script',change,source.angle,false,[],true);
    const fixed=restoreFromPlan(item,source,work);
    if(!fixed)return;
    return addRevision(item,source,last,context,fixed,source.motive);
  }
  function edition(missionId,job,siblings,apply=false){
    const id=job.workId,item=read(id),source=item?.drafts.at(-1);
    if(!item||!job.planId||!missionId||item.missionId!==missionId||!current(item)||active.has(id)||
      item.phase!=='done'||source?.id!==job.draftId||source.version!==job.version||
      source.correction?.method==='edition'||item.research?.id!==job.researchId||source.basis?.[0]!==job.researchId||
      source.plan||item.notes?.length||item.records?.length||source.status!=='draft')return;
    const cause=stagingIssue(source,siblings,job.actual);
    if(!cause)return;
    const ctx=businessContext(id),store=storeView(item);
    if(ctx?.planId!==job.planId||ctx.lockedPlan?.sourceDraftId!==source.id||ctx.snapshots.length||
       source.storeRevision!==store?.revision||JSON.stringify(source.factBasis||[])!==JSON.stringify((item.factNotes||[]).map(n=>n.id)))return;
    const {work}=stagePayload({...item,store},'script','',source.angle,false,[],false,source);
    const motive=copy(work.script_plan.motive);
    const basis=signalReview({...item,store},[]).quotes[motive?.basisIndex],saved=source.motive.basis;
    if(!basis||!['source','scope','quote','channel'].every(k=>basis[k]===saved[k]))return;
    motive.basis=basis;
    const revised=rebuildSetup(item,source,work,cause);
    if(!revised||stagingIssue({...source,structured:revised.structured,motive},siblings,job.actual))return;
    if(!apply)return {key:job.key,cause,visual:revised.structured.shots[0].visual,proof:motive.proof,
      a:revised.structured.hook_line,b:job.actual==='opening'?revised.structured.hook_ab_variants[0].hook_line:''};
    revised.correction.originalPlan=job.planId;
    revised.variable=job.actual;
    return addRevision(item,source,source,ctx,revised,motive);
  }
  function addRevision(item,source,last,context,fixed,motive){
    const {id}=item,version=item.drafts.length;
    const {structured,report,check:after,correction}=fixed;
    const edited=correction.method==='edition';
    const reason=correction.cause+(edited?'。按原资料重排':'。按原底稿恢复')+correction.fields.join('、')+'，复核通过，未新增模型调用。';
    const draft={...copy(source),id:'result-'+randomUUID(),created_at:iso(),version:version+1,
      source:'shoot_plan',change:reason,structured,report,summary:reason,correction,motive,
      angle:source.angle&&{...source.angle,action:motive.proof},
      requirements:edited?{...source.requirements,trial_variable:fixed.variable}:source.requirements,
      checked:{seconds:after.seconds,errors:after.errors,warnings:after.warnings},
      comparison:compareCreativeDrafts(last,{structured,motive})};
    for(const field of ['receipt','check','model','overlap','changes','revisionNumber'])delete draft[field];
    item.drafts.push(draft);
    log(item,'拾序 Agent',(edited?'按原资料另存分镜':'按原底稿修复')+' · 第 '+draft.version+' 版',reason,
      {resultId:draft.id,basis:[source.id,item.research.id],fromVersion:source.version});
    const next=advice(item,context);
    ops.save('work',{...ops.work(id),status:'ready',next:next.label+'。'+next.detail});
    return get(id);
  }
  function revise({id,change='',via,version,requestId,actor,repair=false,rotate=false,missionId},notify){
    const item=read(id);
    if(!item||!current(item))throw Error('作品或调研已更新，请在原作品中核对。');
    if(!checkId(requestId)||!['feishu','workbench'].includes(via))throw Error('请从原作品继续。');
    if(item.events.some(e=>e.who===(missionId?'拾序 Agent':sourceName(via))&&e.msg===requestId))return {item:get(id),done:active.get(id)||Promise.resolve(get(id)),duplicate:true};
    if(active.has(id)||!['done','error'].includes(item.phase)||item.drafts.length!==version)throw Error('任务状态已变化，请刷新后再操作。');
    change=asText(change);
    if(change===storeRequest){
      const ctx=businessContext?.(id);
      if(item.phase!=='done'||ctx?.opening||ctx?.planId||!storeView(item)?.signals.length)
        throw Error('请先导入本店反馈，并确认当前没有锁定实验。');
    }
    if(rotate){
      const ctx=businessContext?.(id);
      if(item.phase!=='done'||ctx?.opening||ctx?.planId)throw Error('实验已锁定或脚本未完成，暂不能换角度。');
      const prior=item.drafts.at(-1);
      if(prior?.motive&&!purchaseDirection(scriptPlan({...item,store:storeView(item)}).plan,prior,true))throw Error('尚无第二个有依据的购买问题，请先补充产品资料。');
      change=rotateRequest;
    }
    if(repair){
      const draft=item.drafts.at(-1);
      if(item.phase!=='done'||!draft)throw Error('等待当前版本完成。');
      const check=draftCheck(item,draft);
      if(check.ok)throw Error('此版没有可修正的交付问题。');
      change=('仅修正以下检查发现的问题，其余分镜、商品证据与对照条件保持不变。'+check.errors.join('；')).slice(0,1000);
      if(missionId){
        if(item.missionId!==missionId||businessContext?.(id)?.planId||draft.storeRevision!==storeView(item)?.revision)
          throw Error('原方案已锁定或本店反馈已更新，未继续重写。');
        change=('问题为'+diagnose(check)+'。沿用本次购买问题，结尾仅做下一步核实动作。'+change).slice(0,1000);
      }
    }
    if(item.phase==='done'&&(!change||change.length>1000))throw Error('请用 1 至 1000 字描述修改要求。');
    if(item.phase==='error'&&!change){change=item.lastChange||'';repair=!!item.lastRepair}
    item.phase=item.research?'script':'needs';
    delete item.error;
    ops.save('work',{...ops.work(id),status:'running',next:labels[item.phase]+'中'});
    log(item,missionId?'拾序 Agent':sourceName(via),change?'修改脚本要求':'确认接着执行',change||'仅继续未完成的步骤',{msg:requestId,actorKey:actor?hash(actor):undefined});
    return launch(item,notify,change,missionId,repair);
  }
  function launch(item,notify,change='',missionId,repair=false){
    const task=execute(item,notify,change,missionId,repair).finally(()=>active.delete(item.id));
    active.set(item.id,task);
    return {item:get(item.id),done:task,duplicate:false};
  }
  async function execute(item,notify,change,missionId,repair){
    const id=item.id;
    item.lastChange=change;item.lastRepair=repair;
    async function announce(event){
      if(!notify)return;
      try{
        const msg=await notify(event,get(id));
        if(msg)log(item,'飞书','卡片已送达飞书',event==='start'?'任务已建立':event==='research'?'调研摘要':'本轮结果',{msg});
      }catch{log(item,'飞书','通知未送达','结果已保留在工作台。')}
    }
    try{
      await announce('start');
      for(const kind of item.research?['script']:['needs','script']){
        if(missionId&&missionAllowed&&!missionAllowed(missionId,item.id))throw Object.assign(Error('paused'),{reason:'经营任务已暂停'});
        if(!current(item))throw Error('changed');
        item.phase=kind;
        const context=businessContext?.(id);
        const script=kind==='script',rotate=change===rotateRequest;
        const locked=!!(context?.opening||context?.planId)||!!change&&!rotate&&!repair&&change!==storeRequest;
        let angle,recent=[];
        if(script&&!locked){
          recent=ops.all('product_run').filter(p=>p.id!==id&&p.market===item.market&&p.platform===item.platform&&
            p.creative_requirements?.language===item.creative_requirements?.language&&p.drafts?.length&&current(p))
            .flatMap(p=>p.drafts.slice(-2)).sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,32);
          angle=(repair&&item.drafts.findLast(d=>d.motive)?.angle)||planAngle(item,recent,rotate);
        }else if(script&&!context?.opening)angle=item.drafts.at(-1)?.angle;
        const store=script?storeView(item):undefined;
        const input=stagePayload({...item,store,snapshots:context?.snapshots},kind,change,angle,locked,recent,repair);
        if(script&&context?.opening)input.work.locked_opening=context.opening;
        if(context?.brief)input.work.brief+='\n'+context.brief;
        if(script&&missionId&&item.trial?.variable==='proof'){
          input.work.brief+='\n对照实验将共用主首句和正文，备选首句只作草稿备选。证明画面先拍不含叠图的完整底片，后期仅在 B 组加图。';
        }
        if(script&&missionId&&item.trial&&['repeat','change'].includes(item.trial.action)){
          input.work.brief+='\n同款上轮经人工核对，'+(item.trial.action==='repeat'?'这次复测同类变量。':'这次改用另一类变量。')+
            (item.trial.variable==='proof'?'先准备一条共用开场，第二镜留下可叠加核对资料的空间。备选开场只作草稿，不用于本次实验。':
              '两种首句共用同一画面，保持证明动作和结尾完全一致。')+'上一轮表现不能作为商品卖点。';
        }
        const basis=input.previous_results.map(r=>r.id);
        log(item,'工作台','开始'+labels[kind],kind==='needs'?item.market+' · '+item.platform:
          '引用本作品调研，生成 '+item.creative_requirements.max_duration_seconds+' 秒探索稿。',{basis,inputHash:hash(input),goalId:context?.goalId,planId:context?.planId});
        const data=await stage(input);
        if(!checked(data,kind))throw Object.assign(Error('incomplete'),{reason:labels[kind]+'内容不完整',receipt:data?.usageReceipt});
        if(!current(item))throw Object.assign(Error('changed'),{receipt:data.usageReceipt});
        const result={id:'result-'+randomUUID(),workId:id,module:kind,revision:item.revision,created_at:iso(),
          summary:data.summary,report:data.report,structured:copy(data.structured),model:data.model,
          method_ids:data.method_ids||[],queries:data.search_queries||[],warning:data.grounding_warning||'',
          basis,receipt:data.usageReceipt,source:'workspace_agent'};
        if(kind==='needs'){
          for(const scene of result.structured.real_scenes)delete scene.preview_images;
          result.status='ready';
          result.product_handoff={buyer_question:result.structured.pains[0]?.summary_zh||'',
            proof:'',material_notes:'拍摄设想，仍需核对样品和素材',alternative_first_line:''};
          item.research=ops.save('result',result);
          item.phase='script';
        }else{
          const draft={...result,status:'draft',exploratory:true,version:item.drafts.length+1,change,
            requirements:specs(item),plan:context?.opening,angle:angle&&input.work.script_plan.focus?{...angle,action:input.work.script_plan.focus}:angle,
            motive:copy(input.work.script_plan.motive),planSummary:input.work.plan_summary,factBasis:(item.factNotes||[]).map(n=>n.id)};
          draft.signals=signalReview({...item,store},context?.snapshots);
          if(store)draft.storeRevision=store.revision;
          if(draft.motive?.basisIndex!=null)draft.motive.basis=draft.signals.quotes[draft.motive.basisIndex];
          if(recent.length)draft.overlap=repeatedCreative(draft,recent,id);
          if(item.drafts.length)draft.comparison=compareCreativeDrafts(item.drafts.at(-1),draft);
          const check=draftCheck(item,draft);
          draft.checked={seconds:check.seconds,errors:check.errors,warnings:check.warnings};
          item.drafts.push(draft);
          item.phase='done';
        }
        log(item,'模型',kind==='needs'?'调研已保存':'脚本第 '+item.drafts.length+' 版已保存',
          kind==='needs'?(result.structured.stage0_verdict?.decision||'待核实'):
            (item.drafts.at(-1).checked.errors.join('；')||'格式已核对，商品事实与实拍效果待确认。'),{
            resultId:result.id,basis,model:result.model,receipt:result.receipt?.id,tokens:result.receipt?.tokens,usage:result.receipt,methods:result.method_ids
          });
        if(kind==='needs')await announce('research');
      }
      if(current(item)){
        const next=advice(item,businessContext?.(id));
        ops.save('work',{...ops.work(id),status:next.kind==='repair'?'waiting_user':'ready',next:next.label+'。'+next.detail});
      }
    }catch(e){
      const changed=!current(item);
      item.error=changed?'作品已变更，旧任务已停止。':(e.reason||'本轮未取得完整结果')+'。已保留进度，请核对用量后再继续。';
      const label=labels[item.phase];
      item.phase='error';
      if(!changed)ops.save('work',{...ops.work(id),status:item.research?'ready':'draft',next:item.error});
      log(item,'工作台',label+'未完成',item.error,{receipt:e.receipt?.id,model:e.receipt?.model,tokens:e.receipt?.tokens,status:e.receipt?.status,elapsedMs:e.receipt?.elapsedMs,usage:e.receipt});
    }
    await announce('result');
    return get(id);
  }
  function recover(){
    for(const job of ops.all('product_job')){
      if(job.status==='running'&&!active.has(job.workId))ops.save('product_job',{...job,status:'failed'});
    }
    for(const item of ops.all('product_run')){
      if(!['needs','script'].includes(item.phase)||active.has(item.id))continue;
      item.phase='error';item.error='上次运行中断，请核对用量后继续。';
      if(current(item))ops.save('work',{...ops.work(item.id),status:item.research?'ready':'draft',next:item.error});
      log(item,'工作台','运行中断',item.error);
    }
  }
  function storeFor({shop,sku,productId}){
    return storeView({market:'美国',platform:'TikTok',storeScope:{shop,sku,productId}});
  }
  return {begin,revise,restore,edition,note,record,importStore,get,list,recover,storeFor};
}
