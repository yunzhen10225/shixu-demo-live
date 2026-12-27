import {cloudBusiness} from './business.mjs';
import {measure,sessionDiagnosis} from '../public/business.js';
import {sourceGroup} from '../public/review-samples.js';
import {endTime} from '../public/mission.js';

const sameItem=(a,b)=>!!a&&!!b&&['shop','sku','productId'].every(k=>a[k]&&a[k]===b[k]);
const sumFields=['id','video_id','result_id','platform','account','traffic_source','published_at','captured_at','views','product_clicks','orders'];
const instant=s=>Date.parse(s||'');
const count=v=>Number.isSafeInteger(v)&&v>=0;

// Recompute from the original pair and the two records a person actually accepted.
// Neither an archived claim nor a model score can supply a missing measurement.
export function readOutcome(state,job,goal,now){
  const session=state.business.find(s=>s.id===job.goalId&&s.workId===job.workId);
  const plan=session?.plans.find(p=>p.id===job.planId);
  const saved=plan?.closed, pair=plan?.pairs?.[0];
  const skip=reason=>({action:'skip',reason});
  if(!saved)return skip('尚无人工结论');
  if(!['pause','change','repeat'].includes(saved.decision)||
    !plan.scripts||plan.sourceDraftId!==job.draftId||plan.variable!==job.actual||
    !['proof','opening'].includes(plan.variable)||session.goal.traffic!=='organic'||
    plan.metric!==goal.metric||session.goal.metric!==goal.metric||
    !['start','end','target'].every(k=>session.goal[k]===goal[k])||
    plan.minSample<goal.minSample||plan.minLift<goal.minLift)return skip('实验条件或版本未核实');
  // A stop instruction is effective without footage. Never invent figures
  // to make that instruction look like a measured outcome.
  const stopped=saved.decision==='pause'&&instant(plan.scripts.at)<=instant(saved.at)&&instant(saved.at)<=now&&
    ['a','b'].every(k=>plan.scripts[k]&&plan.scripts[k]===job.scripts?.[k]);
  const missing=reason=>stopped?{action:'hold',decision:'pause',variable:plan.variable,at:saved.at,
    workId:job.workId,planId:plan.id,reason:'上轮已人工暂停，没有可用的对照结果，本轮不自动重启'}:skip(reason);
  if(!plan.confirmed||!pair)return missing('尚未绑定两组实际成片');
  const ids=[plan.aId,plan.bId];
  const snaps=ids.map(id=>state.snapshots.find(s=>s.id===id));
  const ok=snaps.every((s,i)=>{
    const group=i?'b':'a',script=state.results.find(r=>r.id===s?.result_id);
    const bound=pair.records?.[i];
    return s&&s.id&&s.work_id===job.workId&&s.result_id===plan.scripts[group]&&s.result_id===job.scripts?.[group]&&
      script?.group===group&&script.planId===plan.id&&script.basis?.inputs?.[0]===job.draftId&&
      bound&&sumFields.every(k=>(bound[k]??null)===(s[k]??null))&&
      /^tiktok$/i.test(s.platform)&&sourceGroup(s)==='organic'&&
      instant(s.published_at)>=Math.max(instant(plan.scripts.at),instant(goal.start+'T00:00:00+08:00'))&&
      instant(s.published_at)<endTime(goal)&&instant(s.captured_at)<=instant(pair.at)&&
      instant(pair.at)<=instant(saved.at)&&instant(saved.at)<=now&&
      [s.product_clicks,s.views].every(count)&&s.product_clicks<=s.views&&
      (s.orders==null||count(s.orders)&&s.orders<=s.product_clicks);
  });
  if(!ok)return missing('发布记录与锁定版本或采集窗口不符');
  const report=sessionDiagnosis(state,session,now);
  const result=measure(state,session,plan,report,now);
  if(!['flat','directional'].includes(result.status))return missing(result.headline);
  if(![saved.result,pair.outcome].every(v=>v&&['a','b','baseA','baseB','status','winner','guard'].every(k=>v[k]===result[k])))
    return missing('数据与人工结论不再一致');
  if(snaps.some(s=>!count(s.orders)))return missing('缺少视频归因订单');
  const {a,b,baseA,baseB,delta,winner}=result;
  const summary={at:saved.at,decision:saved.decision,variable:plan.variable,planId:plan.id,workId:job.workId,
    a,b,baseA,baseB,delta,winner,orders:snaps.map(s=>s.orders),views:snaps.map(s=>s.views)};
  const outcome=(action,reason)=>({...summary,action,reason});
  if(result.guard==='conflict')return outcome('defer','点击较高的一组每千次播放归因订单更低，先查流量与商品承接');
  if(saved.decision==='pause')return outcome('defer','人工决定暂停，先核对上轮原因');
  if(saved.decision==='change')return outcome('change','人工决定调整假设，本轮改测另一个变量');
  if(!winner)return skip('差异未达预设门槛，未判定胜负');
  if(!snaps.some(s=>s.orders>0))return skip('两组归因订单均为零，不能作为加分依据');
  return outcome('repeat','人工选择复测，沿用该变量核实方向');
}

// Catalog positions change on import. Resolve the original store, SKU, product,
// experiment and exact draft instead. Skip repeats with overlapping publications.
export function learnFromHistory(ops,missions,rows,goal,now){
  const learned=new Map(),seen=new Map(),samples=[];
  const key=r=>JSON.stringify([r.shop,r.sku,r.productId]);
  const lookup=new Map(rows.map(r=>[key(r),r]));
  for(const prior of missions){
    if(prior.goal?.metric!==goal.metric||prior.goal.traffic!=='organic')continue;
    for(const job of prior.jobs||[]){
      if(!job.planId||!job.workId)continue;
      const old=prior.rows?.find(r=>r.key===job.key);
      const row=old&&lookup.get(key(old));
      if(!sameItem(row,old))continue;
      const doc=ops.get('business_workspace',job.workId);
      const lock=doc?.business?.find(s=>s.id===job.goalId)?.plans?.find(p=>p.id===job.planId);
      if(!lock?.closed)continue;
      try{
        const product=ops.get('product_run',job.workId);
        if(product?.missionId!==prior.id||!sameItem(row,product.storeScope)||product.market!=='美国'||product.platform!=='TikTok')continue;
        const {state}=cloudBusiness(ops,job.workId);
        const info=readOutcome(state,job,prior.goal,now);
        if(info.action==='skip')continue;
        const videos=info.action==='hold'?[]:[lock.aId,lock.bId].map(id=>state.snapshots.find(s=>s.id===id).video_id);
        for(const video of videos)seen.set(video,(seen.get(video)||0)+1);
        samples.push({info,row,videos});
      }catch{ /* An archived work with an invalid revision is not evidence. */ }
    }
  }
  samples.sort((a,b)=>instant(b.info.at)-instant(a.info.at));
  for(const {row,info,videos} of samples){
    if(learned.has(row.key)||videos.some(id=>seen.get(id)!==1))continue;
    const result={...info};
    if(result.action==='repeat'&&Math.max(result.a,result.b)<goal.target)
      Object.assign(result,{action:'reference',reason:'上轮较高一组仍低于本次目标，保留为参考'});
    learned.set(row.key,result);
  }
  return learned;
}
