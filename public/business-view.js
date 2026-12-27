import {proofExperiment} from './purchase-direction.js';
import {cloudPanel} from './cloud-business.js';
import {diagnoseSamples} from './business-engine.js';
import {comparePair} from './business-experiment.js';
import {sessionDiagnosis,alignedDiagnosis,current,sessions,metrics,tests,variables,channels,decisions,measure,describeGoal,num,amount,candidateRows,prettyPlan,scriptLabel} from './business.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const stamp=at=>new Date(at).toLocaleString('zh-CN',{hour12:false});
const statuses={missing:'待补数据',behind:'未达目标',met:'已达目标',stopped:'触及预算'};
const pct=v=>v==null?'—':num(v)+'%';
const delta=v=>v==null?'—':(v>0?'+':'')+num(v)+' 个百分点';
const gap=(g,v)=>['ctr','conversion','share'].includes(g.metric)&&v!=null?num(v)+' 个百分点':amount(g,v);
const list=items=>`<ul>${items.filter(Boolean).map(v=>`<li>${esc(v)}</li>`).join('')}</ul>`;
const option=(value,label,selected)=>`<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(label)}</option>`;
const select=(name,label,choices,value)=>`<label class="field">${label}<select name="${name}">${Object.entries(choices).map(([k,l])=>option(k,l,value)).join('')}</select></label>`;
const field=(key,label,value='',type='text',extra='')=>`<label class="field"><span>${label}</span><input type="${type}" name="${key}" value="${esc(value)}" ${extra}></label>`;
const text=(key,label,value,required=true)=>`<label class="field">${label}<textarea rows="2" maxlength="500" name="${key}" ${required?'required':''}>${esc(value)}</textarea></label>`;
const button=(key,title,primary=false)=>`<button type="button" class="btn small${primary?' primary':''}" data-biz="${key}">${title}</button>`;
const jump=(id,title,primary=false)=>`<button type="button" class="btn small${primary?' primary':''}" data-route="business" data-focus-work="${esc(id)}">${title}</button>`;
const footer=label=>`<p role="alert" class="biz-error"></p><div class="form-foot"><button class="btn" data-close type="button">取消</button><button type="submit" class="btn primary">${label}</button></div>`;
const dt=(name,value)=>`<div><dt>${name}</dt><dd>${esc(value)}</dd></div>`;
const isoDate=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const personal=state=>state.works.filter(w=>!state.exampleIds?.includes(w.id)&&!w.demo&&!w.source_snapshot);
export function resolveWork(state,id){
  const works=personal(state);
  return works.find(w=>w.id===id)||works.find(w=>w.id===state.business?.[0]?.workId)||works[0];
}
export function businessLink(state,work) {
  if(!work||state.exampleIds?.includes(work.id)||work.demo||work.source_snapshot)return '';
  const s=current(state,work.id);
  if(!s)return jump(work.id,'设经营目标');
  const d=sessionDiagnosis(state,s);
  return jump(work.id,esc(metrics[s.goal.metric])+' · '+(d.value==null?'待补数据':esc(amount(s.goal,d.value))+' / '+esc(amount(s.goal,s.goal.target))));
}

export function goalForm(g,cloud=false){
  const today=new Date(), month=new Date(today);
  month.setDate(today.getDate()+29);
  const v=g||{metric:'orders',start:isoDate(today),end:isoDate(month),traffic:'all',currency:'USD'};
  return `<form class="biz-form" data-business-form="goal">
    <div class="form-grid">${select('metric','本轮主目标',metrics,v.metric)}${field('target','目标值',v.target,'number','required min="0" step="any"')}
    ${field('start','发布起始日',v.start,'date','required')}${field('end','发布截止日',v.end,'date','required')}
    ${select('traffic','流量范围',channels,v.traffic)}${field('account','发布账号',v.account,'text','maxlength="80" placeholder="留空包含全部账号"')}
    ${select('currency','金额币种',{USD:'美元 USD',CNY:'人民币 CNY',EUR:'欧元 EUR'},v.currency)}${field('budget','广告预算上限',v.budget,'number','min="0" step="any" placeholder="可选"')}</div>
    <div data-goal-extra="profit">${field('unitCost','每单变动成本（不含广告费）',v.unitCost,'number','min="0" step="any" placeholder="缺失时暂不判断利润"')}</div>
    <div data-goal-extra="share">${field('marketUnits','同期市场订单量',v.marketUnits,'number','min="1" placeholder="请按同一市场和周期填写"')}</div>
    <p class="hint" id="goal-help"></p>
    ${text('note','决策背景与数据来源（选填）',v.note,false)}
    <p class="hint">${cloud?'按北京时间统计发布日。云端改稿会参考目标方向和实验文案，不会发送预算、成本和备注。':'按本机时区统计发布日。目标方向和已锁定的实验文案会用于后续生成，预算、成本和备注只保存在此浏览器。'}${g?'修改会建立新版本，原目标和实验仍可查阅。':''}</p>
    ${footer(g?'保存新版本':'保存目标')}</form>`;
}
function syncGoal(form){
  const m=form.elements.metric.value;
  for(const el of form.querySelectorAll('[data-goal-extra]')){
    el.hidden=el.dataset.goalExtra!==m;el.querySelector('input').disabled=el.hidden;
  }
  form.elements.target.closest('label').querySelector('span').textContent=m==='profit'?'目标金额':m==='orders'?'目标订单数':'目标百分比（%）';
  form.querySelector('#goal-help').textContent=({
    profit:'贡献利润 = 视频归因成交额 − 每单变动成本 × 订单 − 广告费。请使用同一币种，未扣固定费用。',
    share:'以本品视频订单 ÷ 同期市场总订单估算占比，无法代替全渠道份额。请在下方注明分母来源。',
    orders:'只计入能够归到该视频的订单。',ctr:'商品点击 ÷ 播放量。目标 3% 填 3。',conversion:'视频订单 ÷ 商品点击。目标 5% 填 5。'
  })[m];
}
function planForm(d,proposal){
  const p=proposal||d.experiment;
  return `<form class="biz-form" data-business-form="plan">
    <p class="hint">${proposal?'来自当前脚本的证明画面对照。'+esc(proposal.fixed):'拾序根据本轮诊断起草，可修改后锁定。'}计划保存前发布的视频只能回看。</p>
    <div class="form-grid">${select('variable','唯一改动',variables,p.variable)}${select('metric','实验主指标',tests,p.metric)}</div>
    ${text('hypothesis','为什么值得试',p.hypothesis)}
    <div class="form-grid">${text('a','A · 对照',p.a)}${text('b','B · 变体',p.b)}
    ${field('minSample','每组最低样本量',p.metric==='conversion'?100:1000,'number','required min="1" max="1000000000"')}
    ${field('minLift','最小差异（百分点）',0.5,'number','required min="0.001" max="100" step="any"')}</div>
    <p class="hint">下单率按点击数计样本，其余按播放量。默认门槛可改，达到门槛只提示复测方向。</p>
    ${footer('锁定实验计划')}</form>`;
}
function scriptsForm(p,proposal){
  const block=(name,label)=>`<label class="field">${label}<textarea rows="3" maxlength="4000" name="${name}" placeholder="写下两版共用的镜头、动作或口播">${esc(proposal?.[name])}</textarea></label>`;
  return `<form class="biz-form" data-business-form="scripts">
    <p class="hint">两份稿只替换「${variables[p.variable]}」。保存后各自拥有一个脚本版本，便于关联视频。无需调用模型，也不会替换已有创作稿。</p>
    ${block('before',p.variable==='opening'?'开头的共用画面或拍摄说明（可选）':'变量之前的共用内容')}
    <div class="biz"><div class="biz-pair"><p><b>A</b> ${esc(p.a)}</p><p><b>B</b> ${esc(p.b)}</p></div></div>
    ${block('after',p.variable==='cta'?'结尾后的共用说明（可选）':'变量之后的共用内容')}
    ${text('evidence','商品证据、调研出处和未核实事项（选填）',proposal?.evidence||'',false)}
    ${footer('保存两版执行稿')}</form>`;
}
function scriptPair(state,p,active){
  if(!p?.scripts)return '';
  const scripts=['a','b'].map(k=>state.results.find(r=>r.id===p.scripts[k]));
  return `<div class="biz-scripts">${scripts.map((r,i)=>r?`<div><details><summary>查看${esc(scriptLabel(state,r))}执行稿</summary><p>${esc(r.report)}</p></details>
    ${active?button(i?'recordB':'recordA','记录 '+(i?'B':'A')+' 组数据'):''}</div>`:'').join('')}</div>
    ${p.scripts.evidence?`<details><summary>商品与调研依据</summary><p>${esc(p.scripts.evidence)}</p></details>`:''}`;
}
function bindForm(state,rows,p){
  const choices=which=>`<label class="field">${which.toUpperCase()} · ${esc(p[which])}<select name="${which}Id" required><option value="">选择本组视频</option>${rows.filter(r=>!p.scripts||r.script.id===p.scripts[which]).map(({snap:s,script:r})=>option(s.id,[s.video_id,scriptLabel(state,r),s.account,s.traffic_source,stamp(s.published_at)].join(' · '),p[which+'Id'])).join('')}</select></label>`;
  return `<form class="biz-form" data-business-form="bind">${choices('a')}${choices('b')}
    <p class="hint">仅列出目标范围内满 72 小时的合格记录。两组应同平台、同账号、同来源，观察时长相差不足 1 小时。付费实验需同币种、等额投放。</p>
    <label class="biz-check"><input type="checkbox" name="confirmed" required>我已核对两条成片，仅改变了「${variables[p.variable]}」，其余内容和投放条件一致。</label>
    ${footer('核对并比较')}</form>`;
}
function closeForm(p,cloud){
  return `<form class="biz-form" data-business-form="close">
    ${select('decision','下一步',p.aId?decisions:{pause:decisions.pause},p.aId?'repeat':'pause')}
    ${text('note','判断依据、其他可能解释或反例','')}
    <p class="hint">${cloud?'由经营目标发起的试拍，核对两组发布记录并记录决定后，可用于同店同款的下一轮选品。没有归因订单数据不加分。更换假设时将改测另一种变量。':'本轮记录会保留在作品中，结论不会自动改变方法推荐。'}</p>${footer('记录决定并结束本轮')}</form>`;
}
function score(g,d){
  const progress=d.value!=null&&g.target>0?Math.min(100,Math.max(0,d.value/g.target*100)):null;
  return `<section class="surface biz-goal">
    <div class="between"><h2>${metrics[g.metric]}</h2><span class="token ${d.status==='met'?'sage':'amber'}">${statuses[d.status]}</span></div>
    <div class="biz-number"><b>${d.value==null?'—':esc(amount(g,d.value))}</b><span>目标 ${esc(amount(g,g.target))}</span></div>
    ${progress==null?'':`<progress max="100" value="${progress}" aria-label="目标达成进度"></progress>`}
    <p>${d.gap==null?'缺失数据不按零计算':d.gap?'距离目标还差 '+esc(gap(g,d.gap)):'目标差额为零'} · ${d.n} 条视频</p>
    <dl class="biz-counts">${dt('播放量',num(d.views))}${dt('商品点击',num(d.clicks))}${dt('归因订单',num(d.orders))}</dl>
    <small>${g.start} 至 ${g.end}　${channels[g.traffic]} · ${esc(g.account||'全部账号')}</small>
    ${g.budget!=null||d.spend>0?`<p>已纳入视频广告费 ${num(d.spend)}${g.budget!=null?' / '+num(g.budget):''} ${g.currency}</p>`:''}
    ${g.metric==='profit'?`<p>每单变动成本 ${num(g.unitCost)} ${g.currency} · 未扣固定成本</p>`:''}
    ${g.metric==='share'?`<p>同期市场订单量 ${num(g.marketUnits)} · 仅看本品视频渠道</p>`:''}
    ${g.note?`<p>${esc(g.note)}</p>`:''}</section>`;
}
function insight(d,actions=''){
  return `<section class="surface biz-agent"><h2>拾序 Agent <small>经营诊断</small></h2>
    <h3>${esc(d.headline)}</h3>${list(d.evidence)}<p class="biz-next">${esc(d.next)}</p>
    ${d.cautions.length?`<details><summary>判断边界 · ${d.cautions.length}</summary>${list(d.cautions)}</details>`:''}
    <div class="actions">${actions}</div></section>`;
}
function compareView(p,c){
  return `<div class="biz-result" data-outcome="${c.status}"><h3>${esc(c.headline)}</h3>
    ${c.a==null&&c.b==null?'':`<dl class="biz-counts">${dt('A · '+tests[p.metric],pct(c.a))}${dt('B · '+tests[p.metric],pct(c.b))}${dt('差异 B − A',delta(c.delta))}</dl>
    <small>A 组 ${num(c.baseA)} · B 组 ${num(c.baseB)} ${p.metric==='conversion'?'次点击':'次播放'}</small>`}
    ${list(c.reasons)}<p>${esc(c.next)}</p></div>`;
}
function planDetails(p){
  return `<p>${variables[p.variable]} · ${esc(p.hypothesis)}</p><div class="biz-pair"><p><b>A</b> ${esc(p.a)}</p><p><b>B</b> ${esc(p.b)}</p></div>
    <small>${esc(prettyPlan(p)[3])}</small>`;
}
function historyView(state,id){
  return `<details class="surface biz-history"><summary>目标版本、诊断与实验记录</summary>
    ${sessions(state,id).map(s=>`<section><h3>目标第 ${s.version} 版 · ${esc(describeGoal(s.goal))}</h3>
    <small>${stamp(s.at)}　${s.goal.budget!=null?'预算 '+num(s.goal.budget)+' '+s.goal.currency:''} ${esc(s.goal.note)}</small>
    ${s.plans.map(p=>`<details><summary>${stamp(p.createdAt)}　${p.closed?decisions[p.closed.decision]:s.plans.some(v=>v.previousPlanId===p.id)?'原试拍稿 · 已留档':p.previousPlanId?'修订版 · 锁定实验':'锁定实验'}</summary>
      ${planDetails(p)}${scriptPair(state,p,false)}${p.pairs.map(pair=>`<div>${stamp(pair.at)} · ${pair.records.map(r=>esc(r.video_id)).join(' / ')}${compareView(p,pair.outcome)}</div>`).join('')}
      ${p.closed?`<p>${stamp(p.closed.at)} · ${esc(p.closed.note)}</p>`:''}</details>`).join('')}
    ${s.reports.map(r=>`<details><summary>${stamp(r.at)}　${esc(r.report.headline)}</summary>
    ${list([...r.report.evidence,...r.report.cautions,r.report.next])}${r.evidence.map(row=>`<p>${esc(row.video_id)} · ${esc(row.result_id)} · ${stamp(row.captured_at)} · 播放 ${num(row.views)} / 点击 ${num(row.product_clicks)} / 订单 ${num(row.orders)}</p>`).join('')}</details>`).join('')}
    </section>`).join('')}</details>`;
}


const demoButton='<button type="button" class="btn small" data-route="business" data-sample="1">试跑量杯案例</button>';
const start='<button type="button" class="btn primary" data-new-product>新建产品</button>';
function demoPage(mode){
  const goal={metric:'ctr',target:3,start:'2026-01-01',end:'2026-01-31',traffic:'organic',currency:'USD'};
  const snap=(id,views,product_clicks,orders)=>({id,account:'演示账号',traffic_source:'自然推荐',views,product_clicks,orders,demo:true});
  const a=snap('a',5000,100,5),b=mode==='small'?snap('b',500,18,1):mode==='flat'?snap('b',5000,110,6):snap('b',5000,180,9);
  const p={variable:'opening',metric:'ctr',hypothesis:'从弯腰看刻度的麻烦切入，能否让更多人点击商品？',
    a:'先介绍产品。“This is my four-cup measuring cup.”',b:'先提问题。“Still bending down to check the line?”',minSample:1000,minLift:0.5};
  const d=diagnoseSamples(goal,[a,b]);
  const c=comparePair(p,a,b);
  return `<div class="biz stack">
    <section class="surface"><div class="between"><h2>OXO 斜刻度量杯 · 4 Cup</h2><span class="token amber">模拟演练</span></div>
    <p><a href="https://www.oxo.com/4-cup-angled-measuring-cup.html" target="_blank" rel="noopener noreferrer">核对商品资料 ↗</a>　两版都俯拍倒水，展示从上方读取刻度。只替换前 3 秒口播。</p>
    <div class="between"><small>同一账号 · 自然流量 · 发布满 72 小时 · 数字为模拟，不写入作品或推荐。</small>
    <div class="biz-segment">${[['default','足量对照'],['small','样本不足'],['flat','差异过小']].map(([k,l])=>`<button aria-pressed="${k===mode}" data-case="${k}">${l}</button>`).join('')}</div></div></section>
    <div class="biz-columns">${score(goal,d)}${insight(alignedDiagnosis(d,p,c))}</div>
    <section class="surface"><h2>单变量实验 · 模拟</h2>${planDetails(p)}
    <p>A 组 ${num(a.product_clicks)} 次点击 / ${num(a.views)} 次播放　　B 组 ${num(b.product_clicks)} 次点击 / ${num(b.views)} 次播放</p>
    ${compareView(p,c)}
    <details class="biz-sample-scripts"><summary>查看两版 15 秒执行稿和调研依据</summary>
      <p>前 3 秒固定俯拍，杯子放平台面，水壶进入画面。只替换上方的 A、B 两句开场口播。</p>
      <p>3–9 秒 · 缓慢倒水，接近 2 杯刻度时停下。<br>“Watch the water reach the two-cup mark, right from above.”</p>
      <p>9–15 秒 · 镜头停在刻度，再转向杯身规格。<br>“Check the four-cup size before you pick one.”</p>
      <p>厂商说明支持俯视读数。<a href="https://www.target.com/p/-/A-13567790" target="_blank" rel="noopener noreferrer">同款买家评价 ↗</a> 中也有人提及内侧斜刻度。购买意愿仍需验证，不宣称读数更精准。拍摄前核对实物刻度和反光。</p>
    </details></section></div>`;
}
export function createBusiness({getState,view,api,modal,toast,refresh,render,snapshotForm,pageTitle}){
  const live=()=>resolveWork(getState(),view.id);
  function page(){
    const state=getState(),w=live();
    if(view.example)return pageTitle('经营目标与实验','<button class="btn" data-route="business">返回我的目标</button>','案例回放')+demoPage(view.mode);
    const picker=w?`<select class="pick" id="biz-work" aria-label="选择作品">${personal(state).map(item=>option(item.id,item.title,w.id)).join('')}</select>`:'';
    const head=view.cloud?pageTitle('经营目标与实验',`<a class="btn" href="?view=business">切换作品</a>`,'云端同步 · 仅本人可见'):
      pageTitle('经营目标与实验',picker+demoButton,'按作品跟踪 · 保存在当前浏览器')+'<div class="pf" data-cloud-links></div>';
    const panel=view.cloud?cloudPanel(state):'';
    if(!w)return head+`<section class="surface biz biz-intro"><h2>先选一个要验证的新品</h2><p>新建产品后，设定目标、查看经营诊断，再锁定一轮对照实验。已有示例不会混入你的数据。</p><div class="actions">${start}</div></section>`;
    view.id=w.id;
    const s=current(state,w.id);
    const back=view.cloud?`<a class="btn small" href="?view=assistant&product=${esc(w.id)}">返回云端作品</a>`:`<button class="btn small" data-work="${esc(w.id)}">打开作品</button>`;
    const bench=`<div class="between biz-top"><h2>${esc(w.title)} <small>${esc(w.platform)}</small></h2>
     <div class="actions">${back}${view.cloud?'<a class="small-link" href="#cloud-records">视频数据与归因</a>':`<button class="btn small" data-desk="trace" data-owner="${esc(w.id)}">过程与归因</button>`}${s?button('goal','调整目标'):''}</div></div>`;
    if(!s)return head+`<section class="surface biz biz-intro">${bench}<h3>这轮最想改善哪个指标？</h3>
      <p>先选一个主目标。即使还没发布，也可以提前定好 A、B 两版的比较方法。</p>${button('goal','设定经营目标',true)}</section>`+panel;
    const d=sessionDiagnosis(state,s),p=s.plans[0],active=p&&!p.closed,rows=candidateRows(state,s,d);
    const source=view.cloud&&!active&&state.results.find(r=>r.workId===w.id&&r.module==='script'&&!r.failed&&!r.stale&&!r.planId&&!r.checked?.errors?.length&&proofExperiment(r));
    const suggestion=source&&proofExperiment(source);
    const script=state.results.find(r=>r.module==='script'&&r.workId===w.id&&!r.failed&&!r.stale);
    const data=active&&p.scripts?'':script?button('record','记录发布数据'):'';
    const pairReady=active&&(p.scripts?['a','b'].every(k=>rows.some(r=>r.script.id===p.scripts[k])):rows.length>=2);
    const reportActions=button('diagnose','保存诊断')+(view.cloud?'':'<button class="btn small" data-ask-agent>追问拾序</button>');
    const c=active&&p.aId?measure(state,s,p,d):null;
    return head+`<div class="biz stack">${bench}
      <div class="biz-columns">${score(s.goal,d)}${insight(d,reportActions)}</div>
      <section class="surface" id="biz-test"><div class="between"><h2>单变量实验 <small>${active?'计划已锁定 · '+stamp(p.createdAt):'建议方案'}</small></h2>
      <div class="actions">${active?button('close','记录决定'):(source?`<button type="button" class="btn small primary" data-biz="plan" data-source-draft="${esc(source.id)}">用第 ${esc(source.version)} 版做证明画面对照</button>`:'')+button('plan',source?'按诊断制定实验':p?'计划下一轮':'制定实验',!source)}</div></div>
      ${active?planDetails(p)+scriptPair(state,p,true):`<p>${esc(suggestion?.hypothesis||d.experiment.hypothesis)}</p>${p?.closed?`<small>上轮决定 · ${decisions[p.closed.decision]}　${esc(p.closed.note)}</small>`:''}`}
      ${c?`<p>${['a','b'].map(k=>k.toUpperCase()+' · '+esc(p.pairs[0].records[k==='a'?0:1].video_id)).join('　　 ')}</p>${compareView(p,c)}`:''}
      ${active&&!c?`<p>${pairReady?'请核对 A、B 两组实际使用的成片。':!script&&!p.scripts?'可从作品生成脚本，也可以将现有正文和锁定的两组方案组合成执行稿。':'请录入两组独立视频，发布满 72 小时后再比较。'}</p>`:''}
      <div class="actions">${active&&!p.scripts&&!p.pairs.length?button('scripts','组合两版执行稿',!script):''}${pairReady?button('bind',p.aId?'重新核对两组':'选择 A / B 视频',!c):''}${data}
        ${view.cloud?'<a class="small-link" href="#cloud-records">查看发布记录</a>':'<button class="small-link" data-route="diagnosis">查看发布记录</button>'}</div></section>
      <details class="surface"><summary>本轮数据依据 · ${rows.length} 条</summary><p>按发布时间筛选，每条视频取满 72 小时后的首份合格记录。广告费只反映这些记录，不代表账户实时消耗。</p>
      ${rows.map(({snap:r,script})=>`<p>${esc(r.video_id)} · ${esc(scriptLabel(state,script))} · ${esc(r.account)} · ${esc(r.traffic_source)} · 采集于 ${stamp(r.captured_at)}<br>播放 ${num(r.views)}　点击 ${num(r.product_clicks)}　归因订单 ${num(r.orders)}　成交额 ${num(r.gmv)}　广告费 ${num(r.ad_cost)} ${esc(r.currency||'未标币种')}</p>`).join('')}</details>
      ${panel}${historyView(state,w.id)}</div>`;
  }
  document.addEventListener('change',e=>{
    if(e.target.id==='biz-work'){view.id=e.target.value;render()}
    if(e.target.matches('[data-business-form="goal"] [name=metric]'))syncGoal(e.target.form);
  });
  const messages={scripts:'两组执行稿已登记，可分别记录发布数据',goal:'经营目标已保存',diagnose:'诊断依据已保存到过程记录',plan:'实验已锁定，发布后再核对数据',bind:'已记录本次比较',close:'已保留本轮结论'};
  async function save(request){
    const result=await api('/business','POST',request);
    document.querySelector('#dialog').close();
    await refresh();
    toast(result.persisted===false?'存储空间有限，请导出记录核对。':messages[request.action]);
    if(['plan','scripts','bind','close'].includes(request.action))document.querySelector('#biz-test')?.scrollIntoView({block:'nearest'});
  }
  document.addEventListener('click',async e=>{
    const el=e.target.closest('[data-biz],[data-case]');
    if(!el)return;
    if(el.dataset.case){view.mode=el.dataset.case;render();document.querySelector('[data-case][aria-pressed=true]')?.focus({preventScroll:true});return}
    const state=getState(),w=live(),key=el.dataset.biz;
    if(!w||view.example)return;
    const s=current(state,w.id),p=s?.plans[0],d=s&&sessionDiagnosis(state,s);
    const params={action:key,workId:w.id,token:s?.token||'',planId:p?.id};
    if(key==='recordA'||key==='recordB'){
      const id=p.scripts[key==='recordA'?'a':'b'];
      snapshotForm(id);
      const form=document.getElementById('snapshot-form');
      for(const option of form.elements.result_id.options)option.disabled=option.value!==id;
      form.elements.result_id.value=id;
      form.elements.account.value=s.goal.account;
      form.elements.currency.value=s.goal.currency;
      form.elements.traffic_source.placeholder='按发布后台核实，未知可留空';
      return;
    }
    if(key==='record')return snapshotForm(state.results.find(r=>r.module==='script'&&r.workId===w.id&&!r.stale&&!r.failed)?.id);
    if(key==='diagnose'){
      el.disabled=true;
      try{await save(params)}catch(err){toast(err.message)}finally{el.disabled=false}return;
    }
    const title={scripts:'组合两版执行稿',goal:'设定经营目标',plan:'制定单变量实验',bind:'核对两组发布视频',close:'结束本轮实验'}[key];
    if(!title)return;
    const selectedId=key==='scripts'?p?.sourceDraftId:el.dataset.sourceDraft;
    const draft=selectedId&&state.results.find(r=>r.workId===w.id&&r.id===selectedId&&r.module==='script'&&(key==='scripts'||!r.stale));
    const proposal=proofExperiment(draft);
    if(key==='plan'&&selectedId&&!proposal){toast('脚本已更新，请从最新分镜重新打开实验设计。');return}
    modal(title,key==='scripts'?scriptsForm(p,proposal):key==='goal'?goalForm(s?.goal,!!view.cloud):key==='plan'?planForm(d,proposal):key==='bind'?bindForm(state,candidateRows(state,s,d),p):closeForm(p,!!view.cloud));
    const form=document.querySelector('#dialog [data-business-form]');
    if(key==='goal')syncGoal(form);
    form.onsubmit=async ev=>{
      ev.preventDefault();
      const data=Object.fromEntries(new FormData(form));
      const body=key==='goal'||key==='plan'?{[key]:data}:key==='bind'?{...data,confirmed:data.confirmed==='on'}:data;
      if(key==='plan'&&proposal&&['variable','a','b'].every(k=>data[k]===proposal[k]))body.sourceDraftId=draft.id;
      const submit=form.querySelector('[type=submit]');
      submit.disabled=true;
      try{await save({...params,...body})}
      catch(err){form.querySelector('[role=alert]').textContent=err.message;submit.disabled=false}
    };
  });
  return page;
}


export function homeBusiness(state){
  const work=resolveWork(state,''),session=work&&current(state,work.id);
  if(!session)return '';
  const d=sessionDiagnosis(state,session);
  return `<section class="surface"><div class="section-top"><h2>经营目标</h2>${jump(work.id,'看诊断')}</div><div class="biz-summary"><div><strong>${esc(work.title)}</strong>
    <small>${metrics[session.goal.metric]}　${amount(session.goal,d.value)} / ${amount(session.goal,session.goal.target)}</small></div><span class="token ${d.status==='met'?'sage':'amber'}">${statuses[d.status]}</span></div></section>`;
}
export const businessAsk=question=>/经营诊断|诊断一下经营|经营目标|达标|目标差|离目标|还差多少|预算|贡献利润|市场份额|下一轮实验|单变量|实验结果|实验计划|实验建议|业务瓶颈|转化瓶颈|经营瓶颈|该测什么|瓶颈在哪|哪个版本好/.test(question);
export function businessReply(state,id,question){
  const owned=personal(state),specified=owned.filter(w=>w.title&&question.includes(w.title));
  const configured=owned.filter(w=>current(state,w.id));
  const w=specified.length===1?specified[0]:specified.length?null:owned.find(w=>w.id===id)||(!id&&configured.length===1?configured[0]:null);
  const card=html=>`<div class="fa-ask">${esc(question)}</div><section class="fa-card" data-business-answer>${html}</section>`;
  if(!w)return card(`<h3>选择一件作品查看经营目标</h3><div class="actions">${configured.slice(0,8).map(x=>jump(x.id,esc(x.title))).join('')}<button class="btn" data-route="business">经营目标与实验</button></div>`);
  const s=current(state,w.id);
  if(!s)return card(`<h3>${esc(w.title)}</h3><p>先设主目标和发布周期，我才能核对目前的差距。</p>${jump(w.id,'设经营目标')}`);
  const g=s.goal,d=sessionDiagnosis(state,s),p=s.plans[0];
  const summary=`<h3>${esc(w.title)} · ${statuses[d.status]}</h3><p>${metrics[g.metric]} ${amount(g,d.value)}，目标 ${amount(g,g.target)}。${d.gap==null?'数据不足，暂时无法计算差距。':d.gap?'还差 '+gap(g,d.gap)+'。':'已达目标值。'}</p>`;
  let reply=d.headline+'。'+d.next;
  if(/预算/.test(question)){
    reply=g.budget==null?'尚未设置广告预算。':d.spend==null?'暂时没有同币种、费用齐全的完整记录。':
      '已用 '+num(d.spend)+' / '+num(g.budget)+' '+g.currency+'，'+(d.spend>g.budget?'超出 '+num(d.spend-g.budget):'剩余 '+num(g.budget-d.spend))+' '+g.currency+'。只含已纳入的发布记录，不代表账户实时消耗。';
  }else if(/实验|测什么|单变量|哪个版本/.test(question)){
    if(!p||p.closed)reply='下一轮可测试'+variables[d.experiment.variable]+'。'+d.experiment.hypothesis+' A · '+d.experiment.a+'。B · '+d.experiment.b+'。';
    else if(!p.aId)reply=prettyPlan(p).join('　')+'。待关联两条视频。';
    else {const c=measure(state,s,p,d);reply=[c.headline,c.delta!=null?'B − A '+delta(c.delta):'',...c.reasons,c.next].filter(Boolean).join(' ')}
  }else if(d.status==='behind'&&g.metric==='ctr'&&d.views>0&&d.clicks!=null){
    reply+=' 以当前播放量为基数，还需要 '+num(Math.max(0,Math.ceil(g.target*d.views/100-1e-9)-d.clicks))+' 次商品点击。';
  }
  return card(summary+`<p>${esc(reply)}</p><details><summary>核对依据</summary>${list([...d.evidence,...d.cautions])}</details><div class="actions">${jump(w.id,'打开经营目标与实验',true)}</div>`);
}
