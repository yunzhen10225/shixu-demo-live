import {selectReviewSamples, sourceGroup} from './review-samples.js';
import {funnel} from './review-funnel.js';

const metrics = {orders:'归因订单',profit:'视频贡献利润',share:'视频订单占比',ctr:'商品点击率',conversion:'点击后下单率'};
const ratios = ['ctr','conversion','share'];
const clean = s => typeof s === 'string' ? s.trim() : '';
const amount = v => Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
const integer = v => Number.isSafeInteger(v) && v >= 0;
const round = v => Number(v.toFixed(8)); // avoid binary rounding errors at the budget boundary
const fmt = v => v == null ? '未知' : v.toLocaleString('zh-CN',{maximumFractionDigits:4});
const check = (ok,msg) => {if (!ok) throw new Error(msg);};

function numeric(raw,label) {
  if (raw == null || (typeof raw==='string' && !raw.trim())) return null;
  const v = typeof raw === 'number' ? raw : /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(clean(raw)) ? Number(raw) : NaN;
  check(amount(v),label+'请填写有效的非负数。');
  return v;
}
function date(raw) {
  const s=clean(raw);
  check(/^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0,10)===s,'请填写有效的起止日期。');
  return s;
}
export function validateGoal(raw) {
  const metric=clean(raw?.metric);
  check(Object.hasOwn(metrics,metric),'请选择经营目标。');
  const target=numeric(raw.target,'目标值');
  check(target!=null && (target>0 || metric==='profit'),'请输入正数目标，贡献利润目标可填 0 表示保本。');
  if (metric==='orders') check(integer(target),'订单目标请填写整数。');
  if (ratios.includes(metric)) check(target<=100,'百分比目标不能超过 100%。');
  const start=date(raw.start),end=date(raw.end);
  check(start<=end,'结束日期不能早于开始日期。');
  const traffic=clean(raw.traffic)||'all',currency=clean(raw.currency)||'USD';
  check(['all','organic','paid'].includes(traffic),'请选择全部、自然或付费流量。');
  check(['USD','CNY','EUR'].includes(currency),'请选择美元、人民币或欧元。');
  const account=clean(raw.account),note=clean(raw.note);
  const unitCost=numeric(raw.unitCost,'每单变动成本'),budget=numeric(raw.budget,'广告预算');
  const marketUnits=numeric(raw.marketUnits,'同期市场订单量');
  check(marketUnits==null || (integer(marketUnits) && marketUnits>0),'同期市场订单量请填写正整数，未知时留空。');
  return {metric,target,start,end,traffic,account,currency,unitCost,marketUnits,budget,note,...(raw.timeZone==='Asia/Shanghai'?{timeZone:'Asia/Shanghai'}:{})};
}

function inScope(goal,s) {
  const d=new Date(s.published_at);
  if (!Number.isFinite(d.getTime())) return false;
  const day=goal.timeZone==='Asia/Shanghai'?new Date(+d+8*3600000).toISOString().slice(0,10):[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  return day>=goal.start && day<=goal.end && (!goal.account || clean(s.account)===goal.account)
    && (goal.traffic==='all' || sourceGroup(s)===goal.traffic);
}

// A single changed variable. These are proposals, never inferred causal effects.
const tests={
  opening:{variable:'opening',metric:'retention_3s',hypothesis:'先呈现使用难题，可能让更多人看完前 3 秒。',
    a:'前 3 秒直接展示产品外观',b:'前 3 秒展示使用前遇到的难题'},
  proof:{variable:'proof',metric:'ctr',hypothesis:'同一卖点用实拍过程说明，可能带来更多商品点击。',
    a:'中段口述已核实的卖点',b:'中段用等长实拍演示同一卖点'},
  cta:{variable:'cta',metric:'conversion',hypothesis:'结尾明确适用条件，可能减少不匹配的点击，提高点击后下单率。',
    a:'结尾直接邀请查看商品',b:'结尾先说清适用条件再邀请查看商品'}
};

function advice(goal,stats,profit,rows) {
  if (!rows.length) {
    const key=goal.metric==='ctr'?'proof':goal.metric==='conversion'?'cta':'opening';
    return ['还没有可比较的发布记录','选定脚本版本，记录发布信息，满 72 小时后补采。',key];
  }
  if (goal.metric==='profit' && profit!=null && profit<0) {
    return ['归因成交额未覆盖变动成本和广告费','核对成本、退款与投放明细，先验证每单贡献能否覆盖广告费。','cta'];
  }
  if (stats.clicks.n===stats.n && stats.clicks.value===0) {
    return ['已有播放，尚无商品点击','先核对商品链接和点击埋点，再测试卖点展示方式。','proof'];
  }
  if (stats.conversion.bottom>0 && stats.conversion.top===0 && stats.orders.n===stats.n) {
    return ['已有点击，尚无点击后订单','先查商品页价格、库存和结账流程，再测试结尾表达。','cta'];
  }
  if (goal.metric==='conversion') return ['先核对点击后的购买环节','分来源核对商品页与视频承诺是否一致，再只改结尾。','cta'];
  if (goal.metric==='ctr') return ['先核对观看到商品点击的环节','保持开头和价格一致，只改同一卖点的展示方式。','proof'];
  if (stats.clicks.n<stats.n) return ['点击数据不足以定位流失环节','补齐商品点击和订单后再分解表现。','proof'];
  return ['订单规模还需分环节验证','在同一账号和流量来源下比较开头，观察留存及下游订单。','opening'];
}

function compute(goal,rows,replay) {
  const {metric,target,budget,currency,marketUnits,unitCost}=goal;
  const stats=funnel(rows),n=stats.n;
  const views=stats.views.value,clicks=stats.clicks.value,orders=stats.orders.value;
  const evidence=[],cautions=[],missing=[];
  if (replay) cautions.push('模拟回放仅用于检查计算和流程，不代表实际经营结果。');
  if (n) {
    evidence.push(`${n} 条视频，播放 ${fmt(views)}，商品点击 ${fmt(clicks)}，归因订单 ${fmt(orders)}。`);
    for (const [key,name] of [['views','播放量'],['clicks','点击'],['orders','订单']]) {
      if (stats[key].n<n) cautions.push(`${name}仅有 ${stats[key].n}/${n} 条记录，合计只含已填数据。`);
    }
    if (stats.sources.length>1) cautions.push('含多种流量来源，总体变化可能来自流量占比变化，请分来源比较。');
    if (new Set(rows.map(s=>clean(s.account))).size>1) cautions.push('包含多个账号，实验时请使用同一账号。');
    cautions.push(n===1?'只有一条视频，无法判断改善原因。':'本组数据是观察结果，无法单独证明某项改动有效。');
  }

  // Organic traffic has no ad spend by definition. Only explicit zeroes count elsewhere.
  let known=0,complete=n>0,revenue=0,hasRevenue=n>0;
  for (const s of rows) {
    const sameCurrency=!clean(s.currency) || clean(s.currency).toUpperCase()===currency;
    if (sameCurrency && amount(s.ad_cost)) known+=s.ad_cost;
    else if (sourceGroup(s)!=='organic') complete=false;
    if (sameCurrency && amount(s.gmv)) revenue+=s.gmv;
    else hasRevenue=false;
  }
  known=round(known);
  if((metric==='profit'||budget!=null)&&rows.some(s=>!clean(s.currency)&&(s.gmv!=null||s.ad_cost>0)))
    cautions.push('已有金额未标币种，按目标币种计算，请与原始账单核对。');
  const spend=complete?known:null;
  const stopped=budget!=null && known>0 && known>=budget;
  if (budget!=null && n) {
    evidence.push(`广告费${complete?'':'至少'} ${fmt(known)} / 预算 ${fmt(budget)} ${currency}，仅含本组视频。`);
    if (!complete) missing.push('补齐与预算币种一致的广告花费');
  }
  const hasOrders=n>0 && stats.orders.n===n;
  const profit=hasRevenue && spend!=null && hasOrders && unitCost!=null
    ? round(revenue-orders*unitCost-spend) : null;
  let value=null;
  if (n && ratios.includes(metric) && metric!=='share') {
    const rate=stats[metric];
    if (rate.n) evidence.push(`${metrics[metric]}为 ${fmt(rate.top)} ÷ ${fmt(rate.bottom)}，覆盖 ${rate.n}/${n} 条。`);
    if (!rate.n && metric==='conversion' && stats.clicks.n===n && clicks===0) {
      missing.push('点击为零，暂时无法计算点击后下单率，请先核对商品链接和点击埋点');
    } else if (!rate.n) missing.push(metric==='ctr'?'核对播放量和商品点击':'核对商品点击和归因订单，点击量须大于零');
    else {
      const validZero=s=>metric==='conversion' && s.product_clicks===0 && s.orders===0;
      if (rate.n+rows.filter(validZero).length<n) missing.push('补齐缺失的分子、分母并核对零点击记录');
      else value=round(rate.value);
    }
  } else if (n) {
    if (!hasOrders) missing.push('补齐每条视频的归因订单');
    if (metric==='orders' && hasOrders) value=orders;
    if (metric==='profit') {
      if (unitCost==null) missing.push('填写每单变动成本');
      if (!hasRevenue) missing.push('补齐同币种的归因成交额');
      if (spend==null && budget==null) missing.push('补齐同币种的广告花费');
      value=profit;
      if (profit!=null) evidence.push(`${fmt(revenue)} − ${fmt(orders)} × ${fmt(unitCost)} − ${fmt(spend)} = ${fmt(profit)} ${currency}。`);
      cautions.push('按每单一件估算视频贡献利润，未扣固定成本。金额须同币种，广告费不重复计入变动成本。');
    }
    if (metric==='share') {
      if (marketUnits==null) missing.push('填写同市场、同周期的市场订单量');
      else if (hasOrders && orders>marketUnits) missing.push('归因订单超过市场订单量，请核对分母与周期');
      else if (hasOrders) {
        value=round(orders/marketUnits*100);
        evidence.push(`视频归因订单 ${fmt(orders)} ÷ 同期市场订单 ${fmt(marketUnits)}。`);
      }
    }
  }
  if (metric==='share') cautions.push('仅用视频归因订单占同期市场订单量的比例作参考，不能代表品牌整体市场份额。');
  const gap=value==null?null:Math.max(0,round(target-value));
  const status=stopped?'stopped':value==null || missing.length?'missing':gap===0?'met':'behind';
  let [headline,next,key]=advice(goal,stats,profit,rows);
  if (missing.length) {
    headline='关键数据缺失，暂缓判断达标情况';
    next=missing.join('，')+'。';
  }
  if (status==='met') {
    headline=`${metrics[metric]}已达到目标`;
    next='保持预算和流量来源一致，复测表现能否重复。';
  }
  if (stopped) {
    if (missing.length) cautions.push(missing.join('，')+'。');
    headline='广告费已达到预算上限';
    next='暂停追加投放，核对实际账单和每单贡献后再决定是否继续。';
  }
  return {status,value,gap,spend,n,views,clicks,orders,headline,evidence,cautions,next,
    experiment:{...tests[key]},snapshotIds:rows.map(s=>s.id).filter(Boolean),replay};
}

export function diagnose(state,workId,raw,now=Date.now()) {
  const goal=validateGoal(raw);
  const {rows}=selectReviewSamples(state,now);
  const scoped=state.exampleIds?.includes(workId)?[]:rows.filter(r=>r.kind!=='demo' && r.snap.work_id===workId && inScope(goal,r.snap));
  const result=compute(goal,scoped.filter(r=>r.kind==='eligible').map(r=>r.snap),false);
  const pending=scoped.filter(r=>!['eligible','history'].includes(r.kind));
  if (pending.length) {
    result.cautions.push(`另有 ${pending.length} 条记录未纳入。${pending[0].reason}`);
    if (!result.n) result.next=pending[0].reason;
  }
  return result;
}

// Replay takes an already scoped set. Never append it to state or recommendation history.
export function diagnoseSamples(raw,snapshots) {
  return compute(validateGoal(raw),snapshots,true);
}
