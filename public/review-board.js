import {sourceGroup} from './review-samples.js';
import {funnel, needsAttention} from './review-funnel.js';
import {collectWorkStageMethods, methods, STAGE_LABELS} from './methods.js';

const fmt = value => !Number.isFinite(value) ? '—' : value.toLocaleString('zh-CN');
const pct = value => !Number.isFinite(value) ? '—' : Number(value.toFixed(2))+'%';
const time = raw => Number.isFinite(Date.parse(raw)) ? new Date(raw).toLocaleString('zh-CN',{hour12:false}) : '未知';
const labels={eligible:'已纳入',waiting:'观察中',due:'待补采',check:'待核对',unlinked:'待关联',conflict:'有冲突',history:'历史采集',demo:'演示'};
const actions={due:'补采数据',check:'核对数据',unlinked:'关联脚本',conflict:'核对数据'};
const keyFor=r=>JSON.stringify([r.platform,r.snap.account||'']);
const note = r => r.kind==='waiting' ? '请在 '+time(new Date(r.due).toISOString())+' 后补采。' : r.reason;

function overview(rows,example,esc) {
  const stats=funnel(rows.map(r=>r.snap));
  function total(label,stat) {
    return `<div><dt>${label}</dt><dd>${fmt(stat.value)}</dd><small>${stat.n===0?'尚未填写':stat.n+' / '+stats.n+' 条有数据'}</small></div>`;
  }
  function rate(label,stat) {
    return `<div><dt>${label}</dt><dd>${pct(stat.value)}</dd><small>${stat.n ? fmt(stat.top)+' / '+fmt(stat.bottom)+' · '+stat.n+' 条':'缺少成对数据'}</small></div>`;
  }
  if (!stats.n) return `<div class="rb-empty"><div><h3>等待第一条可统计的发布记录</h3>
    <p>关联脚本，填写账号、平台、单一流量来源和播放量。发布满 72 小时后采集的数据才纳入汇总。</p></div></div>`;
  return `<dl class="rb-funnel">${total('播放量',stats.views)}${total('商品点击',stats.clicks)}${total('订单',stats.orders)}
    ${rate('商品点击率',stats.ctr)}${rate('点击后下单率',stats.conversion)}</dl>
    <div class="rb-sources"><table><caption>按流量来源查看</caption>
    <thead><tr><th>来源</th><th>视频</th><th>播放量</th><th>商品点击</th><th>订单</th><th>点击率</th><th>下单率</th></tr></thead><tbody>
    ${stats.sources.map(s=>`<tr><th>${esc(s.name)}</th><td>${s.n}</td><td>${fmt(s.views.value)}</td><td>${fmt(s.clicks.value)}</td><td>${fmt(s.orders.value)}</td><td>${pct(s.ctr.value)}</td><td>${pct(s.conversion.value)}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="rb-hint">${example?'示例仅演示计算，不改变你的推荐。':'每条视频取满 72 小时后的首条合格记录。'} 比率只用两项齐全、分母大于零的记录计算。${stats.sources.length>1?'流量占比不同也会影响整体转化，请先分来源比较。':''}</p>`;
}

function feedback(state,r,esc) {
  if (!r.work || !r.script || !['eligible','waiting','due','history'].includes(r.kind)) return '';
  const stageMethods=collectWorkStageMethods(state,r.work,r.script,r.snap);
  const stages=Object.entries(stageMethods).filter(([,ids])=>ids.length);
  if (!stages.length) return '';
  const id=r.snap.video_id;
  return `<details class="rb-feedback"><summary>评价这版用过的方法</summary><p class="rb-hint">你的判断单独记为人工偏好。再次点击可撤销。</p>
    ${stages.map(([stage,ids])=>`<h4>${esc(STAGE_LABELS[stage]||stage)}</h4>${ids.map(mid=>{
      const method=methods.find(m=>m.id===mid);
      const choice=state.method_feedback?.find(f=>f.method_id===mid && f.work_id===r.work.id && f.video_id===id);
      const mark=(key,label)=>`<button class="btn small" aria-pressed="${choice?.verdict===key}" data-method-fb="${key}" data-method-id="${esc(mid)}" data-method-stage="${esc(stage)}" data-work-id="${esc(r.work.id)}" data-work-title="${esc(r.work.title)}" data-video-id="${esc(id)}">${label}</button>`;
      return `<div class="rb-method"><span>${esc(mid)} · ${esc(method?.title)}</span>${mark('up','适用')}${mark('down','不适用')}</div>`;
    }).join('')}`).join('')}</details>`;
}

function adResults(r) {
  const {snap:s,kind}=r;
  if (!['eligible','demo'].includes(kind) || sourceGroup(s)!=='paid' || !Number.isFinite(s.ad_cost) || s.ad_cost<=0) return '';
  const figures=[];
  if (Number.isFinite(s.gmv) && s.gmv>=0) figures.push('广告投入产出比 '+(s.gmv/s.ad_cost).toFixed(2)+' 倍');
  if (Number.isSafeInteger(s.orders) && s.orders>0) figures.push('每单广告费 '+(s.ad_cost/s.orders).toFixed(2));
  return figures.length?`<p class="rb-hint">${figures.join('　')} · 仅供同币种、同归因窗口对照，未扣除商品等成本。</p>`:'';
}

function corrections(s,esc) {
  if (!Array.isArray(s.prior_captures)) return '';
  const past=s.prior_captures.filter(row=>row && typeof row==='object');
  if (!past.length) return '';
  return `<details class="rb-feedback"><summary>查看修订前的记录 · ${past.length} 次</summary>
    ${past.map(row=>`<p class="rb-hint">${esc([time(row.captured_at),row.account||'未填账号',row.traffic_source||'未填来源',
      '播放 '+fmt(row.views),'点击 '+fmt(row.product_clicks),'订单 '+fmt(row.orders),row.result_id||'未关联脚本'].join(' · '))}</p>`).join('')}</details>`;
}

function record(state,r,esc,icon) {
  const {snap:s,script,work,kind}=r;
  const bound=work && script?.workId===work.id && kind!=='demo';
  const values=[['播放量',fmt(s.views)],['3 秒留存',pct(s.retention_3s)],['完播率',pct(s.completion_rate)],
    ['商品点击',fmt(s.product_clicks)],['订单',fmt(s.orders)],['盲评分',fmt(s.blind_score_v0)]];
  const extras=[['点赞',s.likes],['评论',s.comments],['分享',s.shares],['广告花费',s.ad_cost],['成交额',s.gmv],['平均观看（秒）',s.avg_watch_seconds]].filter(([,n])=>n!=null);
  const meta=[r.platform,s.account,s.traffic_source,s.currency,r.hours!=null?'发布后 '+Math.floor(r.hours*10)/10+' 小时':'',s.captured_at?'采集于 '+time(s.captured_at):''].filter(Boolean).join(' · ');
  return `<article class="metrics rb-record" data-review-row="${kind}">
    <div class="section-top"><div class="rb-name"><span class="token ${needsAttention(r)?'amber':kind==='eligible'?'sage':'gray'}">${labels[kind]}</span>
    <strong>${esc(s.video_id || '未命名视频')}</strong></div>
    ${bound?`<button class="small-link" data-work="${esc(work.id)}">${esc(work.title)} · v${esc(script.revision)} ${icon('right')}</button>`:''}</div>
    <small>${esc(meta)}</small>
    <dl>${values.map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    ${extras.length?`<small>${esc(extras.map(([k,v])=>k+' '+fmt(v)).join('　'))}</small>`:''}
    ${adResults(r)}
    ${kind!=='demo'?`<div class="rb-decision"><span>${esc(note(r))}</span><div>
      ${bound?`<button class="small-link" data-desk="trace" data-owner="${esc(work.id)}">过程与归因</button>`:''}
      ${actions[kind]?`<button class="btn small" data-complete-snap="${esc(s.id)}">${actions[kind]}</button>`:''}
      ${kind==='eligible'?`<button class="btn small" data-diagnose="${esc(s.id)}">建立诊断任务</button>`:''}</div></div>`:''}
    ${corrections(s,esc)}${feedback(state,r,esc)}</article>`;
}

export function reviewBoard(state,rows,view,{esc,icon,workList}) {
  const demo=rows.filter(r=>r.kind==='demo'),real=rows.filter(r=>r.kind!=='demo');
  const example=view.example && demo.length>0;
  const accounts=new Map(real.filter(r=>r.platform && r.snap.account).map(r=>[keyFor(r),r.platform+' · '+r.snap.account]));
  const account=accounts.has(view.account)?view.account:'';
  const scope=example?demo:real.filter(r=>!account||keyFor(r)===account);
  const formal=example?scope:scope.filter(r=>r.kind==='eligible');
  const filters=[['all','全部',()=>true],['attention','待处理',needsAttention],['waiting','观察中',r=>r.kind==='waiting'],['eligible','已纳入',r=>r.kind==='eligible'],['history','历史采集',r=>r.kind==='history']];
  const tab=filters.find(([key])=>key===view.tab)||filters[0];
  const visible=example?scope:scope.filter(tab[2]).sort((a,b)=>Number(needsAttention(b))-Number(needsAttention(a)) || Date.parse(b.snap.captured_at)-Date.parse(a.snap.captured_at));
  const tasks=state.works.filter(w=>['review','ads','shop'].includes(w.module));
  const rules=state.team_rules||[];
  return `<div class="stack rb">
    <section class="surface rb-overview">
    <div class="section-top"><h2>${example?'演示数据':'发布表现'} <span class="counter">${formal.length} 条视频</span></h2><div class="rb-controls">
    ${!example && accounts.size?`<select class="pick" id="review-account" aria-label="筛选平台和账号"><option value="">全部平台和账号</option>${[...accounts].map(([key,label])=>`<option value="${esc(key)}" ${key===account?'selected':''}>${esc(label)}</option>`).join('')}</select>`:''}
    ${demo.length?`<button class="btn small" data-example-mode="${example?'off':'on'}">${example?'返回我的记录':'查看演示数据'}</button>`:''}</div></div>
    ${overview(formal,example,esc)}
    ${!example?`<details class="rb-import"><summary>${icon('join')} 从 TikTok 或 Instagram 链接导入</summary>
    <p class="rb-hint">公开链接可读取的字段取决于平台和服务配置。请从账号后台补充来源、留存、商品点击与订单。外部查询可能消耗额度。</p>
    <div><input id="social-sync-url" type="url" placeholder="粘贴公开视频链接" aria-label="视频链接"><button type="button" class="btn small" data-sync-social>读取公开数据</button></div></details>`:''}
    </section>
    ${scope.length?`<section class="surface rb-records"><div class="section-top"><h2>${example?'演示明细':'发布记录'}</h2>
    ${!example?`<div class="rb-filters">${filters.map(([key,label,fn])=>`<button type="button" data-review-tab="${key}" aria-pressed="${tab[0]===key}">${label} <small>${scope.filter(fn).length}</small></button>`).join('')}</div>`:''}</div>
    ${visible.map(r=>record(state,r,esc,icon)).join('')||'<p class="rb-empty">当前筛选下没有记录。</p>'}</section>`:''}
    ${!example&&tasks.length?`<details class="surface"><summary>复盘任务 · ${tasks.length}</summary>${workList(tasks)}</details>`:''}
    ${!example?`<details class="surface rb-rules"><summary>团队标准与复盘口径 · ${rules.length} 条标准</summary>
    <div class="section-top"><p class="rb-hint">自然流量作为表现参考，广告与其他流量单独观察。盲评不代替成交数据，人工偏好另计。</p>
    <button type="button" class="btn small" data-add-rule-prompt>新增标准</button></div>
    <dl class="rb-definitions">
      <div><dt>从播放到下单</dt><dd>商品点击率 = 商品点击 ÷ 播放量。点击后下单率 = 视频订单 ÷ 商品点击。只填能归到本条视频的订单，无法区分商品卡自然单时留空。</dd></div>
      <div><dt>流量与费用</dt><dd>同一视频的自然与付费流量混在一起时，先标为混合，暂不汇总。广告投入产出比 = 归因成交额 ÷ 广告费。每单广告费 = 广告费 ÷ 归因订单。二者都不能说明增量利润。</dd></div>
      <div><dt>方法推荐</dt><dd>只参考发布版本实际使用的方法。脚本的 3 秒留存达到 35%、完播率达到 25% 时分别记为正向信号。这些是推荐规则，不能证明方法导致了增长。</dd></div>
      <div><dt>采集与补采</dt><dd>早期记录保留供查阅。满 72 小时后重新采集，有多份合格数据时按采集时间取最早一份。账号、版本或发布时间冲突时先核对。</dd></div>
    </dl>
    ${rules.map(r=>`<div class="connection"><div><p>${esc(r.text)}</p><small>来源 · ${esc(r.source_title||'人工记录')}</small></div><button type="button" class="btn small danger" data-del-rule="${esc(r.id)}">移除</button></div>`).join('')}
    </details>`:''}
  </div>`;
}
