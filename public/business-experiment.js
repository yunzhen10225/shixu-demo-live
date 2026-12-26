import {selectReviewSamples, sourceGroup} from './review-samples.js';

const text = value => typeof value === 'string' ? value.trim() : '';
const key = value => text(value).toLowerCase().replace(/\s+/g,' ');
const count = value => Number.isSafeInteger(value) && value >= 0;
function decimal(value) {
  if (typeof value === 'number') return value;
  return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text(value)) ? Number(value) : NaN;
}

// Only editable fields belong here. Publication IDs and timestamps are bound separately.
export function validatePlan(raw) {
  const variable=text(raw?.variable), metric=text(raw?.metric), hypothesis=text(raw?.hypothesis);
  const a=text(raw?.a), b=text(raw?.b);
  const minSample=decimal(raw?.minSample), minLift=decimal(raw?.minLift);
  if (!['opening','proof','cta'].includes(variable)) throw Error('请选择本轮唯一要改变的内容。');
  if (!hypothesis) throw Error('请写下预期哪项指标会改变，以及为什么。');
  if (!a || !b || key(a)===key(b)) throw Error('请分别填写两种不同的 A、B 方案。');
  if (!['ctr','conversion','retention_3s'].includes(metric)) throw Error('请选择要比较的主指标。');
  if (!count(minSample) || !minSample) throw Error('每组最低样本量请填正整数。');
  if (!(minLift>0 && minLift<=100)) throw Error('最低提升请填大于 0、不超过 100 的百分点数。');
  return {variable,hypothesis,a,b,metric,minSample,minLift};
}

function measurement(metric,snap) {
  const base=metric==='conversion' ? snap.product_clicks : snap.views;
  const top=metric==='conversion' ? snap.orders : snap.product_clicks;
  if (!count(base) || !base) return {base:count(base)?base:null,value:null};
  const value=metric==='retention_3s' ? snap.retention_3s : count(top) ? top/base*100 : null;
  return {base,value:Number.isFinite(value) && value>=0 && value<=100 ? value : null};
}

function result(status, headline, reasons, next, values={}, winner=null) {
  return {status,headline,reasons,next,a:null,b:null,delta:null,baseA:null,baseB:null,...values,winner};
}

function valuesFor(metric,left,right) {
  const {value:a,base:baseA}=measurement(metric,left);
  const {value:b,base:baseB}=measurement(metric,right);
  // E.g. 2.8% minus 2.5% should meet a 0.3 percentage point threshold.
  const delta=a==null || b==null ? null : Number((b-a).toFixed(12));
  return {a,b,delta,baseA,baseB};
}

// Pure calculation for a pre-screened pair, also used by the isolated simulation.
// No inference of statistical significance from views on just two videos.
export function comparePair(plan,snapA,snapB) {
  if (!snapA || !snapB) return waiting();
  const {metric,minSample,minLift}=validatePlan(plan);
  const values=valuesFor(metric,snapA,snapB);
  const {delta,baseA,baseB}=values;
  const unit=metric==='conversion'?'次商品点击':'次播放';
  if (delta==null) return result('insufficient','两组指标还不能计算',
    ['请检查缺失数据、分母为零或比率超出 0% 至 100% 的情况。'],
    '核对两组原始数据，未采集的指标留空。',values);
  if (baseA<minSample || baseB<minSample) return result('insufficient','尚未达到每组最低样本量',
    ['每组至少需要 '+minSample+' '+unit+'，A 组有 '+baseA+'，B 组有 '+baseB+'。'],
    '补足两组同一观察时长的数据，再进行比较。',values);
  if (Math.abs(delta)<minLift) return result('flat','差异未达到预设门槛',
    ['两组相差不足 '+minLift+' 个百分点，不能据此认定两种方案等效。'],
    '保持原方案，检查假设后再安排下一轮。',values);
  const winner=delta>0?'b':'a';
  const lead=winner==='a'?snapA:snapB,other=lead===snapA?snapB:snapA;
  // Compare downstream rates on the same denominator. Unequal reach can reverse
  // the ordering of counts without any change to post-click behaviour.
  const risks=[],missing=[];
  for(const [field,label] of metric==='retention_3s'?[['product_clicks','商品点击率'],['orders','每千次播放归因订单']]:
    metric==='ctr'?[['orders','每千次播放归因订单']]:[]){
    if(!count(lead[field])||!count(other[field])){missing.push(label);continue}
    if(lead[field]*other.views<other[field]*lead.views)risks.push(label);
  }
  if(risks.length)return result('directional',winner.toUpperCase()+' 组主指标较高，但'+risks.join('、')+'较低',
    ['主指标与后续表现方向不一致。只有一对视频，暂不能归因。',...missing.map(k=>k+'待补数据。')],
    '先核对流量人群与商品承接，暂缓放大。',{...values,guard:'conflict'},winner);
  if(missing.length)return result('directional',winner.toUpperCase()+' 组主指标较高，经营效果待核实',
    ['只有一对视频，时段、人群和推荐分发都可能影响结果。'],
    '先补齐'+missing.join('、')+'，再决定是否复测。',{...values,guard:'unknown'},winner);
  return result('directional',winner.toUpperCase()+' 组较高，建议复测',
    ['差异达到 '+minLift+' 个百分点。仅有一对视频，无法排除时段、人群和推荐分发等因素。'],
    '在相近的投放条件下交换发布时间，重复测试同一变量。',values,winner);
}

function waiting() {
  return result('waiting','等待两组发布记录',[],'分别选择 A、B 组满 72 小时的发布记录。');
}

function validTime(value) {
  const raw=text(value), ms=Date.parse(raw);
  if (!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d/.test(raw) || !Number.isFinite(ms)) return false;
  const day=raw.slice(0,10);
  return new Date(day+'T00:00:00Z').toISOString().slice(0,10)===day;
}

export function compareExperiment(state,workId,plan,now=Date.now()) {
  const leftId=text(plan?.aId), rightId=text(plan?.bId);
  if (!leftId || !rightId) return waiting();
  const {rows}=selectReviewSamples(state,now);
  const paired=[leftId,rightId].map(id=>rows.filter(r=>r.snap.id===id));
  if (!text(workId) || paired.some(matches=>matches.length!==1 || matches[0].snap.work_id!==workId)) {
    return result('blocked','记录与当前作品不匹配',['记录可能缺失、编号重复或属于其他作品。'],'请重新选择本作品的两条发布记录。');
  }
  const [[left],[right]]=paired;
  const invalid=[left,right].filter(r=>r.kind!=='eligible');
  if (invalid.length) {
    const pending=invalid.every(r=>['waiting','due'].includes(r.kind));
    return result(pending?'waiting':'blocked','存在尚未纳入复盘的记录',invalid.map(r=>r.reason),
      pending?'到期后补采并选择新记录。':'请改选已纳入复盘的两条独立发布记录。');
  }

  const a=left.snap, b=right.snap;
  const problems=[];
  if (text(a.video_id)===text(b.video_id)) problems.push('同一条视频不能同时作为 A、B 两组。');
  if (key(left.platform)!==key(right.platform)) problems.push('两组发布平台不一致。');
  if (text(a.account)!==text(b.account)) problems.push('两组发布账号不一致。');
  const source=sourceGroup(a);
  if (source==='other' || source!==sourceGroup(b)) problems.push('请选择同为自然流量或同为付费流量的记录。');
  else if (source==='paid' && key(a.currency)!==key(b.currency)) {
    problems.push('广告费币种不一致或一组缺少币种，请先核对。');
  }
  else if (source==='paid' && (!Number.isFinite(a.ad_cost) || a.ad_cost<=0 || a.ad_cost!==b.ad_cost)) {
    problems.push('付费对照需要核对同币种、相同且大于零的实际广告花费。');
  }
  if (Math.abs(left.hours-right.hours)>=1) problems.push('两组从发布到采集的时长相差须小于 1 小时。');
  if (problems.length) return result('blocked','两组暂不可比',problems,'重新选择相同条件下的两条发布记录。');

  const {metric}=validatePlan(plan);
  const retrospective=!validTime(plan.createdAt) || [a,b].some(s=>Date.parse(s.published_at)<Date.parse(plan.createdAt));
  if (retrospective) problems.push('缺少可核实的计划时间，或已有视频在计划创建前发布。');
  if (plan.confirmed!==true) problems.push('尚未人工核实两组只改变了计划中的变量。');
  if (problems.length) return result('blocked','仅可回看两组数据',problems,
    retrospective?'下次先保存实验计划，再发布两组视频。':'请逐项核实两版成片与发布条件，再确认单变量。',valuesFor(metric,a,b));
  return comparePair(plan,a,b);
}
