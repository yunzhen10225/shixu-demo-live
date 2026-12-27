import {randomUUID,createHash} from 'node:crypto';
import {missionGoal,isMission,normalizeCatalog,missionBrief,endTime,goalText} from '../public/mission.js';
import {choose,candidates,rankChoices} from './mission-planner.mjs';
import {missionCard,missionHint} from './mission-cards.mjs';
import {setGoal,makePair,follow} from './mission-review.mjs';
import {learnFromHistory} from './mission-learning.mjs';
import {diagnose} from '../companion/mission-correction.mjs';

const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const inFlight=m=>['planning','running'].includes(m.state);
const check=(value,msg)=>{if(!value)throw Error(msg)};
const label=e=>/^[\u4e00-\u9fff]/.test(e?.message||'')?e.message:'暂时无法完成，请查看最近一步后再继续。';
const validKey=v=>typeof v==='string'&&/^[\w-]{6,128}$/.test(v);
const controls=/^(经营进度|查看经营任务|暂停经营任务|继续经营任务)(?:\s+([a-f0-9]{6}))?$/i;
const summary=m=>({id:m.id,state:m.state,via:m.via,goal:m.goal,total:m.total,created_at:m.created_at,updated_at:m.updated_at});
function visible(m){
  if(!m)return null;
  const {rows,requestKey,contact,notified,attempt,...display}=m;
  return display;
}

// Use the frozen catalog, never the current shop, past decisions or reviewed experiments.
export function blindRows(rows){
  return normalizeCatalog(rows.map(({title,material})=>{
    const clean=material.split(/\r?\n/).filter(s=>/^(资料|同类评论|同类自述)[：:]/.test(s)).join('\n');
    check(!/(?:点击率|播放量|商品点击|归因订单|订单数|视频行为|\b(?:views?|clicks?|orders?|ctr|cvr|gmv)\s*[:=]?\s*\d)/i.test(title+'\n'+clean),
      '资料中可能包含历史表现，先隔离结果再回测。');
    return {title,clean,sort:createHash('sha256').update('shixu-backtest-1\n'+clean).digest('hex')};
  }).sort((a,b)=>a.sort.localeCompare(b.sort)||a.title.localeCompare(b.title))
    .map(({title,clean},i)=>({shop:'testpool',sku:'item-'+(i+1),productId:String(9000010000+i),title,material:clean})));
}

export function createMissions({ops,products,ai,send,transaction,clock=Date.now,waitUntil=()=>{},plan=choose}){
  const active=new Map();
  const now=()=>new Date(clock()).toISOString();
  const read=id=>ops.get('mission',id);
  const catalog=()=>ops.get('mission_catalog','current');
  const evidenceKey=options=>hash(options.map(c=>[c.key,c.lesson?.planId,c.lesson?.action,c.shop?.revision]));
  const save=m=>{m.version=randomUUID();return ops.save('mission',m)};
  function log(m,action,detail='',actor='拾序 Agent'){
    m.history.push({at:now(),action,detail,actor});
    save(m);
    ops.audit('agent.mission',{missionId:m.id,action,actor});
    return m;
  }
  function editions(m){
    if(!transaction||m?.state!=='waiting'||!m.jobs.length||clock()>=endTime(m.goal)||
       m.jobs.some(j=>!j.planId||j.follow?.kind!=='shoot'||j.follow?.revised||j.follow?.newStore))return [];
    const drafts=m.jobs.map(j=>ops.get('product_run',j.workId)?.drafts?.at(-1));
    if(drafts.some((d,i)=>!d||d.id!==m.jobs[i].draftId||d.correction?.method==='edition'))return [];
    const revisions=[];
    for(const [i,j] of m.jobs.entries()){
      const doc=ops.get('business_workspace',j.workId),s=doc?.business?.[0],p=s?.plans?.[0];
      if(doc?.snapshots?.length||s?.id!==j.goalId||p?.id!==j.planId||p.confirmed||p.aId||p.bId||p.closed||p.pairs.length||
        p.sourceDraftId!==j.draftId||p.scripts?.a!==j.scripts.a||p.scripts?.b!==j.scripts.b)return [];
      const siblings=drafts.filter((_,n)=>n!==i);
      const preview=products.edition(m.id,j,siblings);
      if(preview)revisions.push({job:j,siblings,preview});
    }
    return revisions;
  }
  function reframe(id,version,accepted){
    check(transaction,'当前服务暂不支持另存试拍稿。');
    const updated=transaction(()=>{
      const m=read(id);
      check(m&&m.version===version&&!active.has(id),'任务已变化，请刷新后核对。');
      const items=editions(m);
      check(items.length&&accepted===hash(items.map(r=>r.preview)),'可修订内容已变化，请刷新后核对。');
      if(m.delivery){
        (m.previousDeliveries??=[]).push(m.delivery);
        delete m.delivery;
      }
      log(m,'另存试拍稿',items.map(r=>r.preview.key).join('、')+' 继续使用原调研和选品结果。原对照留档，不再调用模型。','工作台');
      for(const {job,siblings,preview} of items){
        const item=products.edition(m.id,job,siblings,true);
        check(item,'分镜依据已变化，请重新核对。');
        const draft=item.drafts.at(-1);
        (job.corrections??=[]).push({...draft.correction,version:draft.version,ok:true});
        savePair(m,job,item,job.planId);
        log(m,job.key+' · 第 '+draft.version+' 版',preview.cause+'。已按原资料修正。');
      }
      m.state=follow(ops,m,clock());
      check(m.state==='waiting','实验状态已变化，未另存分镜。');
      return log(m,'已更新试拍稿','原稿和对照保留在版本记录中。未确认、发布或投放。');
    });
    waitUntil(notify(updated,'edition'));
  }
  const board=id=>{
    const list=ops.all('mission'),batch=catalog(),m=id?read(id):list[0];
    if(id&&!m)throw Error('未找到该经营任务，请打开最近的任务。');
    const current=visible(m);
    if(id&&m.state==='waiting'){
      const list=editions(m).map(r=>r.preview);
      if(list.length)current.edition={list,revision:hash(list)};
    }
    return {current,items:list.slice(0,30).map(summary),catalog:{revision:batch?.revision||'',
      items:(batch?.rows||[]).map(({key,title})=>({key,title})),updated_at:batch?.updated_at}};
  };
  function replace(rows,revision){
    const batch=catalog();
    const clean=normalizeCatalog(rows);
    if(batch?.revision===hash(clean))return board();
    check((batch?.revision||'')===(revision||''),'候选表已变化，请刷新后再导入。');
    candidates(clean,products);
    ops.save('mission_catalog',{id:'current',rows:clean,revision:hash(clean)});
    ops.audit('agent.catalog',{size:clean.length});
    return board();
  }
  async function notify(m,why){
    if(!m.contact||!send)return;
    const key=hash([m.id,why,m.state,m.history.at(-1)?.at]).slice(0,40);
    if(m.notified===key)return;
    m.notified=key;
    ops.save('mission',m);
    try{
      const ref=await send(m.contact,missionCard(m),key);
      const latest=read(m.id);
      if(!latest||latest.notified!==key)return;
      latest.delivery={at:now(),ok:!!ref};
      ops.save('mission',latest);
    }catch{
      const latest=read(m.id);
      if(latest?.notified===key){
        latest.delivery={at:now(),ok:false};
        ops.save('mission',latest);
      }
    }
  }
  function schedule(m){
    if(active.has(m.id))return active.get(m.id);
    const task=Promise.resolve().then(()=>run(m.id)).catch(async e=>{
      const current=read(m.id);
      if(!inFlight(current))return;
      current.state='blocked';current.error=label(e);
      if(e.receipt)current.usage.push(e.receipt);
      log(current,'任务已停在当前步骤',current.error);
      await notify(current,'blocked');
    }).finally(()=>active.delete(m.id));
    active.set(m.id,task);
    waitUntil(task);
    return task;
  }
  function start({text,requestId,via,contact,revision}){
    check(validKey(requestId)&&['feishu','workbench'].includes(via),'请从飞书私聊或云端工作台提交。');
    const key=hash([via,requestId]),all=ops.all('mission');
    const prev=all.find(m=>m.requestKey===key);
    if(prev)return prev;
    const goal=missionGoal(text,clock()),batch=catalog();
    check(batch?.rows?.length>=goal.limit,'候选商品不足，请在工作台导入个人候选表。');
    if(via==='workbench')check(revision===batch.revision,'候选表已变化，请刷新后确认。');
    const same=all.find(m=>m.state!=='closed'&&m.revision===batch.revision&&hash(m.goal)===hash(goal));
    const revisit=/^复测经营目标/.test(text.trim());
    if(same&&(!revisit||inFlight(same)))return same;
    const lessons=learnFromHistory(ops,all,batch.rows,goal,clock());
    const options=candidates(batch.rows,products,lessons);
    const basis=evidenceKey(options);
    if(same?.basis===basis)return same;
    check(!all.some(inFlight),'正在执行另一个选品任务。请等本轮结束后再发新目标。');
    const m={id:'work-'+randomUUID(),requestKey:key,contact,via,text:text.trim(),goal,revision:batch.revision,
      state:'planning',basis,rows:batch.rows,total:batch.rows.length,decisions:options,history:[],jobs:[],usage:[],attempt:1};
    log(m,'收到经营目标',goalText(goal)+' · 候选 '+m.total+' 款 · 最多试 '+goal.limit+' 款',via==='feishu'?'飞书私聊':'工作台');
    schedule(m);
    return m;
  }
  function change(id,action,version,via){
    const m=read(id);
    check(m&&m.version===version,'任务已变化，请刷新进度后操作。');
    const actor=via==='feishu'?'飞书私聊':'工作台';
    if(action==='pause'){
      check(!['closed','paused'].includes(m.state),'任务已停止。');
      m.prior=m.state;m.state='paused';
      return log(m,'暂停任务','已发出的请求可能产生用量。保留已返回结果，暂停下一步。',actor);
    }
    check(action==='resume'&&['blocked','paused'].includes(m.state),'只能继续暂停或需要处理的任务。');
    check(!m.ambiguous,m.tieNote);
    check(!active.has(id),'当前请求正在收尾，请稍后继续。');
    check(!ops.all('mission').some(x=>x.id!==m.id&&inFlight(x)),'请先等待其他选品任务结束。');
    delete m.error;
    if(!m.jobs.length){
      delete m.pendingPlan;
      const lessons=learnFromHistory(ops,ops.all('mission'),m.rows,m.goal,clock());
      m.decisions=candidates(m.rows,products,lessons);
      m.basis=evidenceKey(m.decisions);
    }
    m.attempt++;
    m.state=m.jobs.length?'running':'planning';
    log(m,'继续原任务',m.jobs.some(j=>!j.planId&&j.repaired&&j.error)?'只对未通过的作品再修正一次，已建立的对照不变。':'只处理尚未完成的步骤。',actor);
    schedule(m);
    return m;
  }
  function savePair(m,j,item,previousPlanId){
    const p=makePair(ops,item,j,m.goal,previousPlanId);
    const draft=item.drafts.at(-1);
    delete j.error;
    j.draftId=draft.id;j.version=draft.version;j.researchId=item.research.id;
    j.planId=p.id;j.actual=p.variable;j.hypothesis=p.hypothesis;j.scripts=p.scripts;
    j.a=p.a;j.b=p.b;j.motive=draft.motive?.question;j.proof=draft.motive?.proof;
    j.warning=item.research.warning||'';j.check=draft.check;
    j.step='已备好 A/B 执行稿';
    log(m,j.key+' · '+j.step,(j.actual!==j.variable?'原变量缺少可用素材，改用另一种单变量对照。':'')+p.hypothesis);
  }
  async function run(id){
    let m=read(id);
    if(!inFlight(m))return;
    if(!m.jobs.length){
      check(clock()<endTime(m.goal),'本轮时间已过，请开新目标。');
      check(!m.pendingPlan,'比较请求被中断，请先核对用量。');
      m.pendingPlan=true;
      log(m,'核对候选资料','排除 '+m.decisions.filter(c=>c.reason).length+' 款资料冲突或缺证据的商品，比较其余商品的试拍价值。');
      let picked;
      try{picked=await plan({goal:m.goal,options:m.decisions,rows:m.rows,ai})}
      catch(e){m=read(id);delete m.pendingPlan;save(m);throw e}
      m=read(id);
      delete m.pendingPlan;
      m.decisions=picked.decisions;m.weights=picked.weights;m.usage.push(picked.receipt);
      m.tieNote=picked.tieNote||'';m.ambiguous=!!picked.ambiguous;
      m.test=picked.test||'';m.decisionMethod='buyer-evidence';
      const learned=m.decisions.filter(c=>c.lesson);
      log(m,'复核同款历史结果',learned.length?learned.map(c=>c.key+' '+c.lesson.reason).join('。'):'无可用的同款同指标结论。未将历史播放量或评论当作成交。');
      const picks=m.decisions.filter(c=>c.selected);
      if(picks.length<m.goal.limit){
        m.state='blocked';m.error=m.ambiguous?m.tieNote:'能安全试拍的商品不足。请先核对风险或更新候选表，不用低质量商品补位。';
        m.decisions.forEach(c=>{c.selected=false});
        log(m,'暂缓选品',m.error);
        await notify(m,'blocked');
        return;
      }
      check(picks.length===m.goal.limit&&new Set(picks.map(p=>p.key)).size===picks.length&&
        picks.every(p=>!p.reason&&m.rows.some(r=>r.key===p.key)),'候选编号未通过核验，未新建作品。');
      m.jobs=picks.map(c=>({key:c.key,title:c.title,variable:c.variable,variableFromReview:['change','repeat'].includes(c.lesson?.action),step:'等待调研'}));
      if(m.state!=='paused')m.state='running';
      log(m,'确定试拍顺序',m.jobs.map(j=>j.key+' '+j.title).join(' → '));
      if(m.state==='paused')return;
    }else if(m.tieNote===undefined){
      // Re-evaluate a legacy selection from its frozen ratings, without making another model call.
      const reviewed=rankChoices(m.decisions,m.goal.limit,m.goal.metric);
      const keys=reviewed.decisions.filter(c=>c.selected).map(c=>c.key);
      check(keys.length===m.jobs.length&&keys.every(k=>m.jobs.some(j=>j.key===k)),
        '旧任务的入选商品无法按原证据复核。保留原实验，请更新候选表后重新比较。');
      m.decisions=reviewed.decisions;m.tieNote=reviewed.tieNote;
      log(m,'按原评分复核同分商品','保留原始模型判断。未重抽或替换商品。'+m.tieNote);
    }
    for(let i=0;i<m.jobs.length;i++){
      m=read(id);
      if(!inFlight(m))return;
      let j=m.jobs[i];
      if(j.planId)continue;
      try{
        check(clock()<endTime(m.goal),'目标窗口已结束。没有调用后续模型。');
        let resumeRepair=j.repaired&&j.error&&m.attempt>(j.repairedAtAttempt||1);
        delete j.error;
        const row=m.rows.find(c=>c.key===j.key);
        const args={via:m.via,thread:m.id,missionId:m.id,requestId:m.id+'-'+j.key};
        const decision=m.decisions.find(c=>c.key===j.key);
        check(products.storeFor?.(row)?.revision===decision.shop?.revision,'选品后本店依据已变化，请按最新依据复测。');
        let item=j.workId&&products.get(j.workId);
        if(!item){
          check(!j.workId,'原作品不可用，未新建重复作品。');
          const result=products.begin({...args,text:missionBrief(row,m.goal,j.variable),trial:{action:decision.lesson?.action,variable:j.variable}});
          j.workId=result.item.id;
          j.goalId=setGoal(ops,j.workId,m.goal);
          j.step='调研买家需求，准备分镜';
          log(m,j.key+' · 调用工作台',j.title+' · 新建作品并关联目标。');
          item=await result.done;
        }else if(item.phase==='error'){
          resumeRepair=false;
          check(item.missionId===id&&!item.stale,'作品已变更，停止执行。');
          const result=products.revise({...args,id:item.id,version:item.drafts.length,requestId:args.requestId+'-resume-'+m.attempt});
          log(m,j.key+' · 从中断处继续',item.research?'复用原调研。':'重新获取调研。');
          item=await result.done;
        }
        m=read(id);j=m.jobs[i];
        if(!inFlight(m))return;
        check(item?.missionId===id&&!item.stale,'作品已变更，停止执行。');
        function restoreIfPossible(){
          const source=item?.drafts?.at(-1);
          if(item?.phase!=='done'||source?.check?.ok||!source)return;
          check(!item.locked&&!item.stale&&item.missionId===id,'原实验已锁定或作品已变更，未改写。');
          const fixed=products.restore(item.id,id,item.drafts.length);
          if(!fixed)return;
          item=fixed;
          const draft=item.drafts.at(-1);
          (j.corrections??=[]).push({...draft.correction,version:draft.version,ok:true});
          log(m,j.key+' · 按底稿自动修复',draft.change);
        }
        restoreIfPossible();
        if(item.phase==='done'&&!item.drafts.at(-1)?.check?.ok&&(!j.repaired||resumeRepair)){
          check(!item.locked,'实验已锁定，未自动重写稿件。');
          delete j.error;
          j.repaired=true;j.repairedAtAttempt=m.attempt;j.step=resumeRepair?'继续修正未通过的分镜':'按交付问题修正一次';
          const draft=item.drafts.at(-1);
          const cause=diagnose(draft.check);
          (j.corrections??=[]).push({cause,method:'model',source:draft.id,version:draft.version+1});
          log(m,j.key+' · '+j.step,cause+'。'+draft.check.errors.join('；'));
          const result=products.revise({...args,id:item.id,version:item.drafts.length,requestId:args.requestId+'-repair-'+m.attempt,repair:true});
          item=await result.done;
          m=read(id);j=m.jobs[i];
          if(!inFlight(m))return;
          check(item?.missionId===id&&!item.stale,'原作品已变更，停止执行。');
          j.corrections.at(-1).ok=!!item.drafts.at(-1)?.check?.ok;
          restoreIfPossible();
        }
        check(item.phase==='done',item.error||'工作台仍在运行。');
        check(products.storeFor?.(row)?.revision===decision.shop?.revision,'本店依据已变化，保留本次草稿。请按最新依据复测。');
        const errors=item.drafts.at(-1)?.check?.errors||[];
        check(!errors.length,'分镜仍需核对。'+errors.join('；'));
        savePair(m,j,item);
      }catch(e){
        m=read(id);if(!inFlight(m))return;
        j=m.jobs[i];j.error=label(e);j.step='需要核对';
        log(m,j.key+' · 保留进度',j.error);
      }
    }
    m=read(id);
    if(!inFlight(m))return;
    m.state=follow(ops,m,clock());
    const count=m.jobs.filter(j=>j.planId).length;
    log(m,count===m.jobs.length?'等待实拍与人工核对':'需要处理未完成的作品',
      '已准备 '+count+' 款，共 '+count*2+' 份执行稿。未确认商品事实，未发布或投放。');
    await notify(m,'result');
  }

  function recover(){
    for(const m of ops.all('mission')){
      if(!inFlight(m)||active.has(m.id))continue;
      const uncertain=m.pendingPlan||m.jobs.some(j=>j.workId&&!j.planId&&ops.get('product_run',j.workId)?.phase==='error');
      if(uncertain){
        delete m.pendingPlan;
        m.state='blocked';m.error='上次请求中断，已保留作品。请核对用量后继续。';
        log(m,'等待确认是否继续',m.error);
      }
    }
  }
  async function tick(workId='',reason='时间检查'){
    for(const m of ops.all('mission')){
      if(workId&&!m.jobs.some(j=>j.workId===workId))continue;
      if(active.has(m.id)||['closed','paused'].includes(m.state))continue;
      if(inFlight(m)){schedule(m);continue}
      if(!m.jobs.some(j=>j.planId))continue;
      const before=hash(m.jobs);
      const priorIssues=m.jobs.filter(j=>j.planId&&j.error);
      try{
        const next=follow(ops,m,clock());
        for(const j of m.jobs){
          if(!j.planId)continue;
          const revision=products.storeFor?.(m.rows.find(r=>r.key===j.key))?.revision;
          const prior=m.decisions.find(d=>d.key===j.key).shop?.revision;
          if(revision&&revision!==prior)j.follow.newStore=true;
        }
        if(next===m.state&&before===hash(m.jobs))continue;
        m.state=next;
        const detail=m.jobs.filter(j=>j.follow).map(j=>j.key+' '+j.follow.next+(j.follow.newStore?' 本店反馈已更新，锁定方案保持原样。':'')).join(' ');
        const resolved=priorIssues.filter(j=>!j.error).map(j=>j.key+' 第 '+j.version+' 版');
        if(resolved.length)log(m,'已同步对照结果',resolved.join('、')+' 已建立对照，先前的异常只保留在历史记录中。');
        else log(m,reason,detail);
      }catch{
        if(m.state==='blocked')continue;
        m.state='blocked';m.error='原作品或经营数据已变化。请核对版本，未改写实验。';
        log(m,reason,m.error);
      }
      await notify(m,'update');
    }
  }
  async function message({text,owner,requestId,reply}){
    const cmd=text.trim().match(controls);
    if(!isMission(text)&&!cmd)return false;
    const respond=card=>reply({card,uuid:hash([requestId,'mission']).slice(0,40)});
    let card;
    try{
      if(cmd){
        const list=ops.all('mission').filter(m=>!cmd[2]||m.id.endsWith(cmd[2].toLowerCase()));
        check(list.length&&(!cmd[2]||list.length===1),'请在原卡片核对经营任务编号。');
        let m=list[0];
        if(/暂停|继续/.test(cmd[1])){
          check(cmd[2]||list.length===1,'请在「暂停经营任务」或「继续经营任务」后附上卡片里的六位编号。');
          m=change(m.id,cmd[1].includes('暂停')?'pause':'resume',m.version,'feishu');
        }
        card=missionCard(m);
      }else if(!/^(?:启动|执行|复测)经营目标/.test(text)){
        const g=missionGoal(text,clock());
        card=missionHint(goalText(g)+' · 最多试 '+g.limit+' 款。尚未执行。要启动，请在原消息前加「执行」。');
      }else{
        const m=start({text,requestId,via:'feishu',contact:owner});
        card=missionCard(m);
      }
    }catch(e){card=missionHint(label(e))}
    await respond(card);
    return true;
  }
  async function blind(id,{version,requestDigest}){
    const m=read(id);
    check(m&&m.version===version,'任务已变化，请刷新进度后操作。');
    check(!inFlight(m)&&/^[0-9a-f]{64}$/.test(requestDigest||''),'请先等原任务完成并锁定回测输入。');
    const rows=blindRows(m.rows);
    const {metric,target,limit}=m.goal;
    let digest;
    try{
      const result=await choose({rows,goal:{metric,target,limit},options:candidates(rows,{}),ai:{
        run(model,payload){
          digest=hash({model,payload});
          if(digest!==requestDigest)throw Error();
          return ai.run(model,payload);
        }
      }});
      return {requestDigest:digest,version,...result};
    }catch(error){
      check(!digest||digest===requestDigest,'回测输入已变化，未调用模型。请重新核对封存的资料和目标。');
      throw error;
    }
  }
  async function api(request,respond){
    const id=new URL(request.url).searchParams.get('id')||'';
    if(id&&!/^work-[\w-]{6,80}$/.test(id))return respond({error:'请核对任务编号。'},400);
    try{
      if(request.method==='GET')return respond(board(id));
      if(request.method!=='POST')return respond({},405);
      const raw=await request.text();
      if(new TextEncoder().encode(raw).length>65536)return respond({error:'候选资料过长，请分批缩短。'},413);
      const body=JSON.parse(raw);
      check(body?.confirmed===true,'请先确认本次任务。');
      if(!id&&body.action==='catalog')return respond(replace(body.rows,body.revision));
      if(!id&&body.action==='start'){
        const m=start({via:'workbench',text:body.text,requestId:body.requestId,revision:body.revision,contact:ops.get('mission_contact','owner')?.openId});
        return respond(board(m.id),202);
      }
      if(id&&body.action==='blind')return respond(await blind(id,body));
      if(id&&body.action==='edition'){
        reframe(id,body.version,body.revision);
        return respond(board(id),200);
      }
      if(id&&['resume','pause'].includes(body.action)){
        change(id,body.action,body.version,'workbench');
        return respond(board(id),202);
      }
      return respond({error:'该操作不在经营任务的授权范围内。'},400);
    }catch(e){return respond({error:label(e)},/已变化/.test(e.message)?409:400)}
  }
  return {api,board,tick,recover,message,allowed:id=>read(id)?.state==='running'};
}
