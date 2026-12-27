import {validateGoal,diagnose} from './business-engine.js';
import {proofExperiment,openingExperiment} from './purchase-direction.js';
import {compareExperiment,validatePlan} from './business-experiment.js';
import {record,version} from './process-log.js';
import {selectReviewSamples} from './review-samples.js';

export const metrics={orders:'视频归因订单',profit:'贡献利润',ctr:'商品点击率',conversion:'点击后下单率',share:'市场订单占比估算'};
export const tests={ctr:'商品点击率',conversion:'点击后下单率',retention_3s:'3 秒留存率'};
export const variables={opening:'开头',proof:'卖点演示',cta:'行动引导'};
export const channels={all:'全部来源',organic:'自然流量',paid:'付费流量'};
export const decisions={repeat:'按原方案复测',change:'修改假设再测',pause:'暂停实验'};
export const num=v=>Number.isFinite(v)?v.toLocaleString('zh-CN',{maximumFractionDigits:3}):'—';
export const unit=g=>g.metric==='profit'?' '+g.currency:g.metric==='orders'?' 单':'%';
export const amount=(g,v)=>v==null?'未知':num(v)+unit(g);
export const sessions=(state,id)=>(state.business||[]).filter(x=>x.workId===id);
export const current=(state,id)=>sessions(state,id)[0];
// A and B have distinct result IDs but use the same numbered storyboard.
export function scriptLabel(state,r){
  if(r?.mode==='experiment'&&['a','b'].includes(r.group)){
    const plan=sessions(state,r.workId).flatMap(s=>s.plans||[]).find(p=>p.id===r.planId&&p.scripts?.[r.group]===r.id);
    const source=plan?.sourceDraftId&&Number.isSafeInteger(plan.sourceVersion)&&plan.sourceVersion>0?
      '分镜第 '+plan.sourceVersion+' 版':version(r);
    return source+' · '+r.group.toUpperCase()+' 组';
  }
  return r?.exploratory&&Number.isSafeInteger(r.version)?'分镜第 '+r.version+' 版 · 探索稿':version(r);
}
export function publicationScripts(state,id){
  const plan=current(state,id)?.plans?.[0];
  const scripts=state.results.filter(r=>r.workId===id&&r.module==='script'&&!r.failed);
  // Trial outputs are deliberately stale for generation. Their locked IDs
  // are still the correct attribution targets until the experiment closes.
  const pair=plan?.scripts&&!plan.closed?['a','b'].map(group=>scripts.find(r=>r.mode==='experiment'&&
    r.planId===plan.id&&r.group===group&&r.id===plan.scripts[group])).filter(Boolean):[];
  return [...pair,...scripts.filter(r=>!r.stale&&r.mode!=='experiment')];
}
export const describeGoal=g=>metrics[g.metric]+' '+amount(g,g.target)+' · '+g.start+' 至 '+g.end+' · '+channels[g.traffic]+(g.account?' · '+g.account:'');
export const prettyPlan=p=>[variables[p.variable]+' · '+p.hypothesis,'A · '+p.a,'B · '+p.b,
  tests[p.metric]+' · 每组至少 '+num(p.minSample)+(p.metric==='conversion'?' 次点击':' 次播放')+' · 最小差异 '+num(p.minLift)+' 个百分点'];
const requireOk=(ok,message)=>{if(!ok)throw Error(message)};
const uid=()=>crypto.randomUUID();
const time=now=>new Date(now).toISOString();
export function measure(state,session,plan,report,now=Date.now()){
  if([plan.aId,plan.bId].some(id=>id&&!report.snapshotIds.includes(id))){
    return {status:'blocked',headline:'数据已变化，请重新核对两组来源',reasons:['所选记录已不在当前目标的可用数据中。'],next:'按目标范围重选两条有效记录。',winner:null};
  }
  return compareExperiment(state,session.workId,plan,now);
}
export function rowLabel(s) {
  return s.video_id+' · '+s.account+' · '+s.traffic_source+' · '+s.captured_at;
}
export function alignedDiagnosis(report,plan,comparison){
  if(!plan||plan.closed||['stopped','missing'].includes(report.status))return report;
  const next=comparison?comparison.headline+'。'+comparison.next:
    '已锁定「'+variables[plan.variable]+'」实验，请先核对两组数据，其余条件保持一致。';
  return {...report,next};
}
export function sessionDiagnosis(state,session,now=Date.now()){
  const report=diagnose(state,session.workId,session.goal,now),p=session.plans[0];
  const comparison=p?.aId&&!p.closed?measure(state,session,p,report,now):null;
  return alignedDiagnosis(report,p,comparison);
}
function observations(state,ids){
  return ids.map(id=>state.snapshots.find(s=>s.id===id)).filter(Boolean).map(s=>({
    id:s.id,currency:s.currency,video_id:s.video_id,result_id:s.result_id,platform:s.platform,account:s.account,
    traffic_source:s.traffic_source,published_at:s.published_at,captured_at:s.captured_at,
    views:s.views,product_clicks:s.product_clicks,orders:s.orders,retention_3s:s.retention_3s,gmv:s.gmv,ad_cost:s.ad_cost
  }));
}
function comparisonNotes(c){
  return [c.headline,c.delta==null?'没有可比结果':'B − A · '+num(c.delta)+' 个百分点',...c.reasons,c.next];
}

// Each edit creates a goal version. Plans and signed-off results stay with their original goal.
export function businessAction(state,body,now=Date.now(),operator='人工'){
  const w=state.works.find(x=>x.id===body.workId);
  requireOk(w,'找不到这件作品。');
  const previous=current(state,w.id);
  requireOk((previous?.token||'')===(body.token||''),'经营记录已更新，请刷新后核对。');
  const at=time(now), action=body.action;
  const log=(title,notes,actor=operator)=>record(state,w,actor,title,notes);
  let session=previous && structuredClone(previous);
  if(action==='goal'){
    const goal=validateGoal(body.goal);
    requireOk(!previous||JSON.stringify(goal)!==JSON.stringify(previous.goal),'目标没有变化。');
    session={id:uid(),workId:w.id,goal,at,version:(previous?.version||0)+1,plans:[],reports:[]};
    log('保存经营目标 · 第 '+session.version+' 版',[describeGoal(goal),goal.budget==null?'未设置广告预算':'预算 '+goal.budget+' '+goal.currency,
      goal.metric==='profit'?'每单变动成本 '+num(goal.unitCost)+' '+goal.currency:'',
      goal.metric==='share'?'同期市场订单 '+num(goal.marketUnits):'',goal.note,previous?'原目标和实验已保留。':'']);
  }else{
    requireOk(session,'请先设定经营目标。');
    const report=sessionDiagnosis(state,session,now);
    const plan=session.plans[0];
    if(action==='diagnose'||action==='plan'){
      const saved={id:uid(),at,report,evidence:observations(state,report.snapshotIds)};
      if(action==='plan'){
        const revised=!!body.previousPlanId;
        if(revised){
          requireOk(operator==='拾序 Agent'&&plan?.id===body.previousPlanId&&plan.scripts&&plan.sourceDraftId&&
            body.sourceDraftId&&!plan.closed&&!plan.confirmed&&!plan.aId&&!plan.bId&&!plan.pairs.length&&
            !state.snapshots.some(s=>s.work_id===w.id)&&
            ['variable','metric','minSample','minLift'].every(k=>body.plan[k]===plan[k]),
            '已有实验记录或对照条件已变化，原计划保留。');
        }else requireOk(!plan||plan.closed,'已有实验在进行，请先记录本轮决定。');
        const next={...validatePlan(body.plan),id:uid(),createdAt:at,reportId:saved.id,pairs:[]};
        if(body.sourceDraftId){
          const draft=state.results.find(r=>r.id===body.sourceDraftId&&r.workId===w.id&&r.module==='script'&&!r.stale&&!r.failed&&!r.checked?.errors?.length);
          const proposal=next.variable==='opening'?openingExperiment(draft):proofExperiment(draft);
          requireOk(proposal&&['variable','a','b'].every(k=>proposal[k]===next[k]),'引用的脚本或证明镜头已更新，请重新打开实验设计。');
          if(revised){
            requireOk(draft.correction?.method==='edition'&&draft.correction.originalPlan===plan.id&&
              draft.correction.source===plan.sourceDraftId,'请从原实验创建未拍稿的修订版。');
            next.previousPlanId=plan.id;
          }
          next.sourceDraftId=draft.id;
          next.sourceVersion=draft.version;
        }
        session.plans.unshift(next);
        saved.report=alignedDiagnosis(report,next,null);
      }
      session.reports.unshift(saved);
      log('保存经营诊断 · 目标 v'+session.version,[describeGoal(session.goal),saved.report.headline,...report.evidence,
        ...report.cautions,saved.report.next,...saved.evidence.map(rowLabel)],'拾序 Agent');
      if(action==='plan') log('锁定单变量实验',prettyPlan(session.plans[0]));
    }else{
      requireOk(plan && plan.id===body.planId && !plan.closed,'本轮实验已变更，请刷新。');
      if(action==='scripts'){
        requireOk(!plan.scripts&&!plan.pairs.length,'本轮已经有执行稿或对照记录，请在新一轮调整。');
        const before=String(body.before||'').trim(),after=String(body.after||'').trim();
        const evidence=String(body.evidence||'').trim();
        requireOk(before.length+after.length>0 && before.length<=4000 && after.length<=4000 && evidence.length<=1200,'请填写两组共用的脚本内容。');
        requireOk(!['queued','running'].includes(w.status),'请等待本次生成结束后再保存。');
        const versions=['a','b'].map((group,i)=>({
          id:'res-pair-'+uid(),workId:w.id,module:'script',status:'ready',created_at:at,
          revision:(w.revision||0)+i+1,mode:'experiment',stale:true,planId:plan.id,group,
          summary:group.toUpperCase()+' 组执行稿 · '+variables[plan.variable]+' · '+plan[group].slice(0,42),
          report:[before,plan[group],after].filter(Boolean).join('\n\n'),
          basis:{platform:w.platform,inputs:plan.sourceDraftId?[plan.sourceDraftId]:[]},method_ids:[]
        }));
        // Reference versions are selectable for actual publications without approving a generation stage.
        plan.scripts={a:versions[0].id,b:versions[1].id,evidence,at};
        state.results.unshift(...versions);
        w.revision=versions[1].revision;
        w.updated_at=at;
        for(const r of versions)record(state,w,operator,'登记实验执行稿 · '+scriptLabel({business:[session]},r),
          [r.report,evidence,'经营实验用稿，未运行生成或通过制作检查。'],{result_id:r.id,output_id:r.id});
      }else if(action==='bind'){
        const {aId,bId,confirmed}=body;
        requireOk(aId&&bId&&aId!==bId&&[aId,bId].every(id=>report.snapshotIds.includes(id)),'请从本目标范围内选择两条不同的发布记录。');
        requireOk(confirmed===true,'请先核对两条成片是否只改变了计划变量。');
        if(plan.scripts){
          for(const [id,group] of [[aId,'a'],[bId,'b']]){
            const s=state.snapshots.find(s=>s.id===id);
            requireOk(s?.result_id===plan.scripts[group],'这条视频与 '+group.toUpperCase()+' 组执行稿不匹配，请核对脚本版本。');
          }
        }
        const changed={...plan,aId,bId,confirmed:true};
        const outcome=measure(state,session,changed,report,now);
        const records=observations(state,[aId,bId]);
        requireOk(records.length===2,'请重新核对发布记录。');
        Object.assign(plan,{aId,bId,confirmed:true});
        plan.pairs.unshift({at,records,outcome});
        log('核对实验 A / B',[...records.map((r,i)=>(i?'B':'A')+' · '+rowLabel(r)+' · '+r.result_id),...comparisonNotes(outcome)]);
      }else if(action==='close'){
        const note=String(body.note||'').trim();
        requireOk(Object.hasOwn(decisions,body.decision)&&note.length>0&&note.length<=500,'请填写本轮依据，最多 500 字。');
        requireOk(plan.aId||body.decision==='pause','尚未绑定两组数据，可以先暂停并注明原因。');
        const result=plan.aId?measure(state,session,plan,report,now):null;
        plan.closed={at,decision:body.decision,note,result};
        log('实验决定 · '+decisions[body.decision],[note,...(result?comparisonNotes(result):['尚无对照数据。'])]);
      }else throw Error('暂不支持这个操作。');
    }
  }
  session.token=uid();
  state.business=[session,...(state.business||[]).filter(x=>x.id!==session.id)];
  return session;
}

// Keep financial inputs and publication history local. Only creative constraints enter a model request.
export function creativeGoal(state,workId){
  const session=current(state,workId);
  if(!session)return '';
  const {goal,plans}=session, plan=plans[0];
  return ['本次经营方向：'+metrics[goal.metric]+'，面向'+channels[goal.traffic]+'。请围绕该目标选择商品证据和行动引导，不要把目标写成真实效果。',
    plan&&!plan.closed?'已锁定单变量对照。其余元素保持一致，分别呈现以下两个版本。'+prettyPlan(plan).slice(0,3).join('；'):''].filter(Boolean).join('\n');
}
export function candidateRows(state,session,report){
  const ids=new Set(report.snapshotIds);
  return selectReviewSamples(state).rows.filter(r=>r.kind==='eligible'&&ids.has(r.snap.id)&&r.work?.id===session.workId);
}
