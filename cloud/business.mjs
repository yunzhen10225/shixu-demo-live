import {randomUUID} from 'node:crypto';
import {scriptLabel,businessAction,creativeGoal,describeGoal,sessionDiagnosis} from '../public/business.js';
import {snapshot} from '../public/flow.js';
import {parseMetrics} from '../public/metric-input.js';
import {demo} from '../public/attribution.js';
import {selectReviewSamples} from '../public/review-samples.js';
import {record,snapshotNotes} from '../public/process-log.js';

const check=(ok,message)=>{if(!ok)throw Error(message)};
const clean=v=>typeof v==='string'?v.trim():'';
const count=n=>Number.isSafeInteger(n)&&n>=0;
const sameVideo=(a,b)=>a.platform?.toLowerCase()===b.platform?.toLowerCase()&&a.video_id===b.video_id;

function observation(body){
  const {video_id,platform,published_at,captured_at,views}=parseMetrics({
    video_id:body.video_id,platform:body.platform,published_at:body.published_at,
    captured_at:body.captured_at,views:body.views
  });
  const url=clean(body.url),mode=clean(body.mode);
  check(/^https:\/\//i.test(url)&&new URL(url).hostname&&mode&&platform,'请核对视频链接、平台与数据来源。');
  check(count(views)&&Date.parse(captured_at)<=Date.now(),'请核对播放量和采集时间。');
  const item={id:'ref-'+randomUUID(),video_id,platform,url,author:clean(body.author)||null,
    title:clean(body.title)||null,published_at,captured_at,views,mode};
  for(const k of ['likes','comments','shares']){
    check(body[k]==null||count(body[k]),'视频互动数据无效，缺失项请留空。');
    item[k]=body[k]??null;
  }
  if(mode==='manual_archive'){
    const data=parseMetrics({...item,completion_rate:body.completion_rate,avg_watch_seconds:body.avg_watch_seconds});
    item.completion_rate=data.completion_rate;
    item.avg_watch_seconds=data.avg_watch_seconds;
    item.origin=clean(body.origin).slice(0,200);
    check(item.origin,'请标明历史数据来源。');
  }
  return item;
}

function addSnapshot(state,work,body,platformData=false){
  check(platformData||!body.source||body.source==='manual','请使用手填记录，平台数据须由工作台读取。');
  const fields=parseMetrics({...body,source:platformData?body.mode:'manual'});
  if(platformData)check(body.published_at,'平台未提供发布时间，请先核实发布记录。');
  const script=state.results.find(r=>r.id===fields.result_id&&r.module==='script'&&r.workId===work.id&&!r.failed);
  check(script,'请选择本作品实际发布的脚本版本。');
  check(Date.parse(fields.captured_at)<=Date.now(),'采集时间不能在未来。');
  check(Date.parse(fields.captured_at)>=Date.parse(script.created_at)&&
    (!fields.published_at||Date.parse(fields.published_at)>=Date.parse(script.created_at)),
    '该视频早于脚本建档，请作为历史参考保存。');
  const replace=body.replace_id;
  const old=replace&&selectReviewSamples(state).rows.find(r=>r.snap.id===replace);
  if(replace){
    check(old&&['check','unlinked','conflict'].includes(old.kind)&&old.snap.video_id===fields.video_id&&
      old.snap.result_id===fields.result_id,'请刷新页面并核对待补充的发布记录。');
  }
  const other=state.snapshots.filter(s=>s!==old?.snap);
  let next=snapshot({...state,snapshots:other},fields);
  if(platformData)Object.assign(next,{source:body.mode,source_url:body.url});
  check(!state.references.some(r=>sameVideo(r,next)),'历史参考视频不能归到本次脚本。');
  check(!other.some(s=>sameVideo(s,next)&&s.captured_at===next.captured_at),'这次采集已保存，请刷新后核对。');
  if(replace){
    const {prior_captures=[],...original}=old.snap;
    next={...original,...next,id:replace,prior_captures:[...prior_captures,original]};
  }
  state.snapshots=[next,...other];
  markPublication(script,state);
  record(state,work,platformData?'拾序 Agent':'人工',platformData?'读取发布数据 · '+scriptLabel(state,script):(replace?'补充发布数据 · ':'录入发布数据 · ')+scriptLabel(state,script),
    snapshotNotes(next),{result_id:script.id,import_id:next.id,snapshot_id:next.id});
  if(state.business[0])state.business[0].token=randomUUID();
  return next;
}

// The product workflow owns the work revision and all AI drafts. Assign stable
// display numbers to interleaved A/B versions without invalidating Feishu edits.
function read(ops,id){
  const run=ops.get('product_run',id),work=ops.get('work',id);
  check(run?.id===id&&work?.id===id&&work.agent_product&&work.product_workflow&&!demo(work)&&!demo(run),
    '请先打开真实的云端新品作品。');
  const results=ops.results(id);
  check(work.revision===run.revision&&work.module==='needs'&&work.status!=='cancelled'&&
    results.find(r=>r.module==='needs'&&!r.stale)?.id===run.research?.id,'作品版本已更新，请刷新后核对。');
  const {business=[],snapshots=[],process_events=[],references=[],scripts=[],numbers={}}=ops.get('business_workspace',id)||{};
  let revision=Math.max(0,...Object.values(numbers),...scripts.map(s=>s.revision));
  const drafts=run.drafts.map((draft,index)=>{
    check(draft.workId===id&&draft.module==='script'&&!demo(draft),'脚本版本与作品不匹配。');
    numbers[draft.id]??=++revision;
    return {...draft,revision:numbers[draft.id],stale:index!==run.drafts.length-1};
  });
  const state={works:[{...work,revision:Math.max(work.revision,revision)}],
    results:[...drafts.reverse(),...scripts,...results],business,snapshots,process_events,references};
  state.results.forEach(r=>markPublication(r,state));
  return {state,numbers};
}

// Only a server-side platform lookup may construct a reference command.
// The browser can supply a URL, never a provider's counts or identity.
export function cloudBusiness(ops,id,command=null,actor='人工'){
  const {state,numbers}=read(ops,id);
  const work=state.works[0];
  let result=null;
  if(command!==null){
    const {kind,body}=command;
    check(body&&typeof body==='object'&&!Array.isArray(body)&&!demo(body),'请核对真实业务记录。');
    check([body.workId,body.work_id].every(v=>v==null||v===id),'请核对作品编号。');
    if(kind==='business'){
      if(body.action==='goal')body.goal={...body.goal,timeZone:'Asia/Shanghai'};
      const session=businessAction(state,{...body,workId:id},Date.now(),actor);
      result={id:session.id,persisted:true};
    }else if(kind==='snapshot'||kind==='publication'){
      result=addSnapshot(state,work,body,kind==='publication');
    }else if(kind==='reference'){
      result=observation(body);
      check(!state.snapshots.some(s=>sameVideo(s,result)),'这条视频已关联实际发布记录，请核对来源。');
      check(!state.references.some(r=>sameVideo(r,result)&&r.captured_at===result.captured_at),
        '这次历史观察已保存。');
      state.references.unshift(result);
      record(state,work,'拾序 Agent','保存历史视频参考',
        [result.platform+' · '+result.video_id,result.url,'采集于 '+result.captured_at,
          '播放 '+result.views+'，仅作参考，不计入本次脚本效果。'],{reference_id:result.id});
    }else throw Error('暂不支持这个操作。');
    // One synchronous save per mutation. Do not persist or rewrite product drafts.
    const {business,snapshots,process_events,references}=state;
    const scripts=state.results.filter(r=>r.mode==='experiment');
    ops.save('business_workspace',{id,workId:id,numbers,business,snapshots,process_events,references,scripts});
  }
  return {state,result};
}

// A human-linked publication can be reviewed. It never approves the source draft.
function markPublication(r,state){
  if(r.exploratory&&r.status==='draft'&&state.snapshots.some(s=>s.result_id===r.id)){
    r.source_status=r.status;
    r.status='ready';
  }
}

export function businessContext(ops,id){
  const doc=ops.get('business_workspace',id);
  if(!doc)return {summary:[]};
  const s=doc.business[0],plan=s?.plans[0];
  const refs=doc.references,summary=[];
  if(s)summary.push('本轮目标 · '+describeGoal(s.goal));
  if(plan&&!plan.closed)summary.push('实验中 · '+plan.hypothesis);
  summary.push('本次发布记录 '+doc.snapshots.length+' 条，历史参考 '+refs.length+' 条。');
  if(refs.length)summary.push('最近保存的历史参考 · '+refs[0].platform+' '+refs[0].video_id+'，播放 '+refs[0].views+'，不计入本轮。');
  const active=plan&&!plan.closed?plan:null;
  const lockedPlan=active?{id:active.id,sourceDraftId:active.sourceDraftId,sourceVersion:active.sourceVersion,
    variable:active.variable,hypothesis:active.hypothesis,a:active.a,b:active.b,evidence:active.scripts?.evidence}:undefined;
  if(lockedPlan?.sourceDraftId)summary.push('A · '+lockedPlan.a,'B · '+lockedPlan.b);
  const opening=active?.variable==='opening'?{variable:'opening',a:active.a,b:active.b,id:active.id}:undefined;
  let next;
  if(s&&doc.snapshots.length){
    const {state}=read(ops,id);
    const d=sessionDiagnosis(state,s);
    next={kind:'business',label:d.headline,detail:d.next};
  }else if(active?.scripts){
    next={kind:'business',label:'核对两组执行稿',detail:'逐镜核实实物证据，确认只改了计划变量。发布后分别关联视频，满 72 小时再比较。'};
  }else if(active){
    next={kind:'business',label:'核对实验变量',detail:'核实卖点和实拍条件后，在经营目标中组合两版执行稿。'};
  }
  return {summary,lockedPlan,snapshots:doc.snapshots.filter(s=>!s.demo).map(s=>({...s,workId:id})),brief:creativeGoal(doc,id),goalId:s?.id,planId:active?.id,opening,next,updated:doc.updated_at};
}
