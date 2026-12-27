import {cloudBusiness} from './business.mjs';
import {measure,sessionDiagnosis} from '../public/business.js';
import {openingExperiment,proofExperiment} from '../public/purchase-direction.js';
import {selectReviewSamples,sourceGroup} from '../public/review-samples.js';
import {targetName,endTime,lessonText} from '../public/mission.js';
import {readOutcome} from './mission-learning.mjs';

const check=(ok,message)=>{if(!ok)throw Error(message)};
const act=(ops,id,body,token)=>cloudBusiness(ops,id,{kind:'business',body:{...body,token}},'拾序 Agent').state.business[0];
export function setGoal(ops,workId,g){
  check(!ops.get('business_workspace',workId)?.business?.length,'该作品已有经营目标，未覆盖。');
  return act(ops,workId,{action:'goal',goal:{metric:g.metric,target:g.target,start:g.start,end:g.end,traffic:'organic',
    note:'美区 TikTok · 每款独立核对，不合并两款的试拍数据。'}},'').id;
}
export function makePair(ops,item,job,g,previousPlanId){
  const id=item.id,draft=item.drafts.at(-1);
  check(item.phase==='done'&&!item.stale&&draft?.check?.ok&&!draft.checked?.errors?.length,'探索稿还有需要核对的地方，未建立对照。');
  const {state}=cloudBusiness(ops,id);
  let session=state.business[0];
  check(session?.id===job.goalId,'经营目标已更新，未覆盖新目标。');
  const existing=session.plans[0];
  if(previousPlanId)check(existing?.id===previousPlanId&&job.planId===previousPlanId&&existing.sourceDraftId===job.draftId&&
    existing.scripts?.a===job.scripts.a&&existing.scripts?.b===job.scripts.b,'实验版本已变化，未改动原记录。');
  else{
    if(existing?.id&&job.planId===existing.id&&existing.scripts)return existing;
    check(!existing,'已有人工实验，未改动原记录。');
  }
  const proof=proofExperiment(draft),opening=openingExperiment(draft);
  const proposal=previousPlanId?(job.actual==='proof'?proof:opening):job.variable==='proof'?proof||opening:opening||proof;
  check(proposal,'没有可核验的单变量方案，先检查分镜。');
  check(!job.variableFromReview||proposal.variable===job.variable,'原复盘要求的变量缺少证据，未替换为其他实验。');
  const {metric,minSample,minLift}=g;
  const hypothesis=proposal.hypothesis.replace('商品点击率',targetName(metric));
  session=act(ops,id,{action:'plan',sourceDraftId:draft.id,previousPlanId,plan:{...proposal,hypothesis,metric,minSample,minLift}},session.token);
  const p=session.plans[0];
  session=act(ops,id,{action:'scripts',planId:p.id,before:proposal.before,after:proposal.after,evidence:proposal.evidence},session.token);
  return session.plans[0];
}
const seventyTwo=72*3600*1000;
export function observe(state,job,g,now){
  const session=state.business[0],plan=session?.plans[0];
  const waiting=(kind,next,extra={})=>({kind,next,...extra});
  if(!session||session.id!==job.goalId||!plan||plan.id!==job.planId||!plan.scripts)
    return waiting('changed','已切换目标或实验。原试拍任务停止跟进，保留历史记录。');
  if(plan.closed){
    const outcome=readOutcome(state,job,g,now);
    return waiting('closed','已记录人工决定。'+plan.closed.note+' '+lessonText(outcome),{outcome});
  }
  const ids=[plan.scripts.a,plan.scripts.b];
  const selected=state.snapshots.filter(s=>s.work_id===job.workId&&ids.includes(s.result_id));
  const expired=now>=endTime(g);
  if(!selected.length)return expired?waiting('expired','目标窗口已结束，尚未登记对应 A/B 成片。结果未知。'):
    waiting('shoot','核实样品与执行稿，发布后分别登记 A、B 视频和发布时间。');
  const scoped={...state,snapshots:selected};
  const {rows}=selectReviewSamples(scoped,now);
  const report=sessionDiagnosis(scoped,session,now);
  if(plan.aId&&plan.bId){
    const comparison=measure(scoped,session,plan,report,now);
    return waiting(['blocked','waiting'].includes(comparison.status)?'check':'review',
      comparison.headline+'。'+comparison.next,{comparison,measure:{value:report.value,gap:report.gap,status:report.status,count:report.n}});
  }
  const groups=ids.map(id=>selected.filter(s=>s.result_id===id));
  const valid=groups.map(list=>list.filter(s=>s.published_at&&Number.isFinite(Date.parse(s.published_at))&&
    Date.parse(s.published_at)>=Date.parse(g.start+'T00:00:00+08:00')&&Date.parse(s.published_at)<endTime(g)&&
    sourceGroup(s)==='organic'));
  const counted=valid.map(list=>list.some(s=>report.snapshotIds.includes(s.id)));
  if(counted.every(Boolean))return waiting('confirm','两组已有可用记录。请在经营页确认成片只改变了计划中的变量，再比较。');
  if(groups.some((list,i)=>list.length&&!valid[i].length))return waiting('check','核对成片的发布时间、自然流量来源和目标日期。未自动计入。');
  const pending=valid.flatMap((list,i)=>counted[i]?[]:list.filter(s=>!rows.some(r=>r.snap.id===s.id&&r.kind==='history')));
  const due=pending.filter(s=>now>=Date.parse(s.published_at)+seventyTwo);
  if(due.length){
    const needs=due.some(s=>Date.parse(s.captured_at)<Date.parse(s.published_at)+seventyTwo);
    return needs?waiting('due','已满 72 小时，补采本轮视频的播放、商品点击与归因订单。原快照不当作正式结果。'):
      waiting('check','已有满 72 小时的记录，请核对经营页的来源、版本与数据缺项。');
  }
  const left=groups.map((list,i)=>list.length?'':i?'B':'A').filter(Boolean).join('、');
  const at=pending.length?Math.min(...pending.map(s=>Date.parse(s.published_at)+seventyTwo)):null;
  if(left&&expired&&!at)return waiting('expired','目标窗口已结束，缺少 '+left+' 组成片，不能进行对照。');
  return waiting('tracking',[(left?'待登记 '+left+' 组。':''),at?'按实际发布时间满 72 小时再取数。':'等待另一组成片。'].join(''),{at});
}
export function follow(ops,m,now){
  for(const job of m.jobs){
    if(!job.planId)continue;
    const {state}=cloudBusiness(ops,job.workId);
    job.follow=observe(state,job,m.goal,now);
    if(job.follow.kind!=='changed')delete job.error;
    const data=ops.get('product_run',job.workId);
    if(data?.drafts?.at(-1)?.id!==job.draftId)job.follow.revised=true;
  }
  const kinds=m.jobs.map(j=>j.follow?.kind);
  if(kinds.some(k=>!k))return 'blocked';
  const done=['closed','changed','expired'];
  if(kinds.every(k=>done.includes(k)))return 'closed';
  if(kinds.every(k=>[...done,'review'].includes(k)))return 'review';
  if(kinds.some(k=>['due','check','confirm','shoot'].includes(k)))return 'waiting';
  return 'tracking';
}
