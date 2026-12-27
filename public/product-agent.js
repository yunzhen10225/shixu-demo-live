import {parseStore,ledgerView,storeHeader,storeLines,historyLines} from './store-input.js';
import {cleanFact,costLine,formatSummary,lastRecord,sourceKinds,costLabels} from './product-record.js';
import {costSummary,normalizeCosts} from './production-cost.js';
import {signalLines,signalSummary} from './buyer-signals.js';
import {proofExperiment} from './purchase-direction.js';
import {factReview,sourceLinks} from './product-facts.js';
import {describeSpecs,noteKinds,specs,draftCheck} from './delivery.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const minute=t=>new Date(t).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const time=t=>new Date(t).toLocaleTimeString('zh-CN',{hour12:false});
const origin=i=>i.via==='feishu'?'飞书私聊':'工作台';
const phase=i=>i.stale?'已存档':i.next?.kind==='repair'?'脚本待修正':({needs:'正在调研',script:'正在写稿',error:'需处理',done:'脚本已生成'})[i.phase];
const labels={needs:'买家调研',script:'分镜脚本',facts:'商品证据',store:'本店数据',cost:'制作成本',trace:'过程与归因'};
const entry='?view=assistant';
export const projectUrl=id=>entry+'&product='+encodeURIComponent(id);
const bot='https://applink.feishu.cn/client/bot/open?appId=cli_aa607fe9ce385cb1';
const modelName=id=>id==='codex-default'?'Codex':id;
export async function cloudRequest(op,id='',input){
  let response;
  try{
    response=await fetch('/api/agent?op='+op+(id?'&id='+encodeURIComponent(id):''),{
      method:input?'POST':'GET',credentials:'same-origin',redirect:'error',cache:'no-store',
      headers:{'x-shixu':'1',...(input?{'content-type':'application/json'}:{})},
      ...(input?{body:JSON.stringify(input)}:{}),signal:AbortSignal.timeout(op==='business'?38000:20000)
    });
  }catch{throw Error('暂时无法连接云端，请检查网络。')}
  const data=await response.json().catch(()=>null);
  if(!data)throw Error('暂时无法读取云端作品。浏览器里的草稿仍可使用。');
  if(!response.ok)throw Object.assign(Error(data.error||'云端工作台暂时无法响应。'),{status:response.status});
  return data;
}
const productRequest=(id='',input)=>cloudRequest('products',id,input);
export const workHtml=id=>'<div class="pf" data-product-view="'+esc(id)+'" aria-busy="true">正在读取作品…</div>';
export const queueHtml=(mode='compact')=>'<div class="pf" data-product-queue="'+mode+'"></div>';
const safeLink=(url,text)=>{
  try{
    const u=new URL(url);
    if(/^https?:$/.test(u.protocol))return `<a target="_blank" rel="noopener noreferrer" href="${esc(u.href)}">${esc(text||u.hostname)} ↗</a>`;
  }catch{}
  return '';
};
function unavailable(msg){
  return `<div class="pf-fail"><span role="alert">${esc(msg)}</span></div>`;
}
function row(i){
  return `<a class="pf-row" href="${projectUrl(i.id)}"><span><b>${esc(i.title)}</b><small>${origin(i)} · ${minute(i.updated_at)}</small>${i.next&&i.phase==='done'?'<small>下一步 · '+esc(i.next.label)+'</small>':''}</span>
  <span class="pf-state ${i.phase==='error'?'pf-warn':''}">${phase(i)} ›</span></a>`;
}
export function signIn(node,done){
  node.innerHTML=`<section class="pf-connect"><div class="pf-line"><h2>云端作品</h2><button type="button" class="btn small" data-pf-pair>用飞书登录</button></div>
    <p class="pf-note">登录后可在这里查看飞书发起的调研和脚本。关掉电脑后，任务也会继续。</p>
    <div data-pf-login aria-live="polite"></div></section>`;
  const button=node.querySelector('[data-pf-pair]'),box=node.querySelector('[data-pf-login]');
  const fail=e=>{box.textContent=e.message;button.disabled=false;button.textContent='重新获取'};
  button.onclick=async()=>{
    button.disabled=true;
    try{
      const pair=await cloudRequest('pair','',{});
      const text='登录拾序 '+pair.code;
      box.innerHTML=`<p>把下面这句话发给你的拾序机器人，5 分钟内有效。只发送自己申请的登录码。</p>
        <div class="pf-pair"><code>${esc(text)}</code><button type="button" class="small-link" data-copy-code>复制</button></div>
        <a href="${bot}" target="_blank" rel="noopener noreferrer">打开飞书机器人 ↗</a>`;
      box.querySelector('button').onclick=async e=>{
        const b=e.currentTarget;
        try{await navigator.clipboard.writeText(text);b.textContent='已复制'}catch{b.textContent='请选中复制'}
      };
      button.textContent='等待验证';
      const poll=async()=>{
        if(!box.isConnected)return;
        if(Date.now()>pair.expires)return fail(Error('登录码已过期。'));
        try{if((await cloudRequest('session')).signed){if(box.isConnected)done();return}}
        catch(e){return fail(e)}
        setTimeout(poll,3500);
      };
      setTimeout(poll,2300);
    }catch(e){fail(e)}
  };
}
export async function mountProducts(node){
  if(!node||node.querySelector('[data-pf-pair]:disabled'))return;
  const side=node.dataset.productQueue==='compact';
  const bar=`<div class="pf-line"><h2>云端作品</h2><div class="pf-actions"><button class="small-link" type="button" data-pf-load>刷新</button><button type="button" class="small-link" data-pf-exit>退出</button></div></div>`;
  if(!node.innerHTML)node.textContent='正在读取云端作品…';
  try{
    const {items}=await productRequest();
    if(!node.isConnected)return;
    node.innerHTML=bar+(items.length?(side?items.slice(0,4):items).map(row).join(''):'<p class="pf-note">还没有云端作品。可以在这里或飞书私聊提交新品。</p>')+
      (side&&items.length>4?'<a href="?view=tasks">查看全部云端作品 →</a>':'');
    if(items.some(x=>!x.stale))node.insertAdjacentHTML('beforeend',`<details class="pf-import-links"><summary>导入本店数据</summary>${items.filter(x=>!x.stale).map(x=>`<a href="${esc(projectUrl(x.id))}&amp;pane=store">${esc(x.title)} · ${minute(x.created_at)} ↗</a>`).join('')}</details>`);
    const refresh=node.querySelector('[data-pf-load]');
    refresh.onclick=()=>mountProducts(node);
    node.querySelector('[data-pf-exit]').onclick=async()=>{
      try{await cloudRequest('logout','',{});location.reload()}catch(e){node.innerHTML=unavailable(e.message)}
    };
    setTimeout(()=>{if(refresh.isConnected&&!document.hidden)void mountProducts(node)},items.some(i=>['needs','script'].includes(i.phase))?4500:20000);
  }catch(e){
    if(e.status===401)return signIn(node,()=>{node.innerHTML='';void mountProducts(node)});
    node.innerHTML=unavailable(e.message);
  }
}
export function researchWarning(warning){
 return String(warning||'').replace('没有可逐字核对的引文，需求仅作假设。','调研模型未提取到可核对的引文，推测仍需验证。');
}
export function trialMotive(item){
 const p=item.lockedPlan;
 const draft=p?item.drafts.find(d=>d.id===p.sourceDraftId):item.drafts.at(-1);
 return !item.stale&&draft?.motive?.basis?.quote?draft.motive:null;
}
function research(item){
 const r=item.research;
 if(!r)return '<p class="pf-empty">调研完成后，这里会列出买家问题、场景和资料来源。</p>';
 const s=r.structured;
 const chosen=trialMotive(item);
 const basis=chosen?.basis;
 const label=basis?.scope==='同类'?'同类反馈，仅作选题线索':basis?.scope==='店铺'?'本店反馈，不能直接归因':'买家线索，来源待核实';
 const supplied=item.brief.replace(/([^\n])(商品页|买家评论|用户反馈|商品链接|资料来源)[：:]/g,'$1\n$2：').split('\n').filter(x=>x.includes('http')).map(line=>{
  const url=line.match(/https?:\/\/[^\s，。]+/)?.[0];
  return url?`<p>${esc(line.replace(url,'').trim())} ${safeLink(url)}</p>`:'';
 }).join('');
 const sourced=(s.grounded_sources||[]).map(x=>safeLink(x.url,x.title)).filter(Boolean);
 return `${chosen?`<div class="pf-motive" data-research-choice><small>${item.lockedPlan?'本轮实验采用的买家问题':'最新脚本采用的买家问题'} · ${label}</small>
    <h4>${esc(chosen.question)}</h4><p>“${esc(basis.quote)}”　${safeLink(basis.source,'核对原文')||esc(basis.channel)}</p>
    <p>${esc(chosen.proof)}</p></div>`:''}
   <h3>${chosen?'调研模型提出的问题':'购买动机'}</h3><p>${esc(s.audience?.core_persona||'人群待核实')}</p>
   <ol class="pf-pains">${s.pains.map(p=>`<li><b>${esc(p.tag)}</b><small>${esc(p.evidence_level||'待验证')}</small>
      <p>${esc(p.summary_zh||p.quote_original)}</p>${p.quote_original&&p.summary_zh?`<p>“${esc(p.quote_original)}”</p>`:''}${!p.source_is_search?safeLink(p.source_url):''}</li>`).join('')}</ol>
   <h3>使用场景</h3>${s.real_scenes.map(s=>`<p><b>${esc(s.scene_name)}</b>　${esc(s.usage_context||s.visual_details)}</p>`).join('')}
   <h3>证据与限制</h3><p>${esc(s.stage0_verdict?.rationale||'未验证市场阶段。')}</p>
   ${r.warning?`<p class="pf-fail">${esc(researchWarning(r.warning))}</p>`:''}
   ${r.queries?.length?`<details><summary>检索记录 · ${r.queries.length} 条</summary>${r.queries.map(q=>'<p>'+esc(q)+'</p>').join('')}</details>`:''}
   ${supplied?`<h4>随需求提交的资料</h4>${supplied}`:''}
   ${sourced.length?`<details><summary>检索来源 · ${sourced.length} 条待核实</summary><div class="pf-sources">${sourced.join('')}</div></details>`:'<p class="pf-note">本轮没有额外网页出处。</p>'}
   <details><summary>完整调研报告</summary><pre>${esc(r.report)}</pre></details>`;
}
function issues(check){
 if(!check)return '';
 const more=[...check.errors,...check.warnings];
 const heading=check.errors.length?'需修正 '+check.errors.length+' 项':'格式已核对';
 return `<div class="pf-assess ${check.ok?'':'pf-attention'}"><b>${heading}</b>${check.warnings.length?'　'+check.warnings.length+' 项待核实':''}
   ${more.length?'<ul>'+more.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':''}
   <small>未核实实物与成片，不能据此判定可发布。</small></div>`;
}
function decisionPane(item){
 const latest=item.notes?.at(-1), n=item.drafts.length;
 const saved=latest&&latest.kind!=='withdraw';
 const suggestions=item.suggestions||[];
 return `<section class="pf-decide">
  <h3>判断与经验</h3>
  ${saved?`<p><b>第 ${latest.version} 版 · ${noteKinds[latest.kind]}</b></p><p>${esc(latest.reason)}</p>`:''}
  <details ${n>1&&!saved?'open':''}><summary>${saved?'更新或撤回判断':'记录第 '+n+' 版的判断'}</summary>
  <form data-note><label>判断原因<textarea maxlength="360" name="reason" rows="2" placeholder="例如，展示清洁动作能回应顾虑，效果还需验证"></textarea></label>
   <div class="pf-line"><select name="kind" aria-label="判断适用范围">${Object.entries(noteKinds).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select>
   <button type="submit" class="btn small">保存判断</button></div>
   <small>仅本次不会在其他作品出现。偏好和假设只供参考，不会自动改稿。</small>
   ${saved?'<button class="small-link" type="button" data-withdraw>撤回上条判断</button>':''}
   <p role="alert"></p></form></details>
   ${suggestions.length?`<details><summary>同市场参考 · ${suggestions.length}</summary>${suggestions.map((v,i)=>`<p><a href="${projectUrl(v.id)}">${esc(v.title)} · 第 ${v.version} 版</a></p><p>${noteKinds[v.kind]} · ${esc(v.reason)}</p><button type="button" class="small-link" data-quote="${i}">引用到修改要求</button>`).join('')}</details>`:''}</section>`;
}
function nextStep(item,viewing,index){
 const n=item.next;
 if(!n||item.stale)return '';
 const viewingOld=viewing==='script'&&index>=0&&index<item.drafts.length-1;
 const action= n.kind==='repair'?'修正问题 · 1 次生成':n.kind==='business'?'去经营实验':n.kind==='evidence'?(item.drafts.at(-1)?.check?.flags?.length?'核对商品证据':'查看调研依据'):n.kind==='review'?'查看分镜':'';
 return `<section class="pf-next ${n.kind==='repair'?'pf-attention':''}"><small>下一步${viewingOld?' · 针对最新一版':''}</small><h3>${esc(n.label)}</h3>
 <p>${esc(n.detail)}</p>
 ${action&&!(n.kind==='review'&&viewing==='script'&&!viewingOld)&&!(n.kind==='evidence'&&viewing==='needs')?
   `<button class="btn small" type="button" data-next="${n.kind}">${viewingOld?'回到最新一版':action}</button>`:''}
 <p role="alert"></p></section>`;
}

function factsPane(item){
 const draft=item.drafts.at(-1);
 const {sources,flags}=factReview(item,draft?.structured);
 const note=item.factNotes?.at(-1);
 return `<div class="pf-line"><h3>商品证据</h3><small>${draft?'核对第 '+item.drafts.length+' 版':'等待脚本'}</small></div>
 ${flags.map(f=>`<div class="pf-assess pf-attention"><b>${f.level==='block'?'需修正':'待确认'}</b>　${esc(f.message)}<small>${esc(f.source)}　${esc(f.quote)}</small></div>`).join('')}
 ${!flags.length?'<p class="pf-note">未发现已知冲突。适配和实际效果仍需核对同款样品。</p>':''}
 ${item.phase==='done'&&!item.stale?`<form data-record="fact" class="pf-entry">
 <div class="pf-line"><h4>补充证据</h4><select aria-label="证据类型" name="kind">${Object.entries(sourceKinds).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}</select></div>
 <label>具体说法<input name="claim" required maxlength="240" placeholder="规格、适用范围或需要停用的原话"></label>
 <label>依据<input name="source" required maxlength="200" placeholder="如包装清单第 2 页、样车编号和测量日期"></label>
 <div class="pf-line"><button type="submit" class="btn small">保存并核对脚本</button><small>仅本商品，不自动改稿</small></div>
 ${note?`<p>上条补证 · ${esc(note.claim)}</p><button type="button" class="small-link" data-undo>撤回上条补证</button>`:''}
 <p role="alert"></p></form>`:''}
 ${draft?`<details><summary>逐句对照来源</summary><small>按相同的连续字词定位原文。相同用词不能证明结论正确。</small>
 ${sourceLinks(sources,draft.structured).map(s=>`<div class="pf-source"><b>${esc(s.at)}</b>　${esc(s.line)}
 ${s.match?`<small>${esc(s.match.label)} · 共同用词 “${esc(s.match.match)}”</small><p>${esc(s.match.text)}</p>`:'<small>未定位到相同字词，请核对原文或补充依据。</small>'}</div>`).join('')}</details>`:''}
 <h4>来源原文</h4>${sources.map(s=>`<div class="pf-source"><b>${esc(s.label)}</b><p>${esc(s.text)}</p></div>`).join('')}
 <small>实测由提交人登记。调研引文仅作线索，资料以当前作品收到的内容为准。</small>`;
}
function costsPane(item,selected){
 const c=item.cost||costSummary(item),v=selected||item.drafts.length;
 const current=c.entries.find(e=>e.version===v)||{};
 return `<h3>制作成本</h3><div class="pf-assess"><b>${esc(formatSummary(c))}</b>
 <small>共 ${c.versions} 版 · 最新 ${c.shots??'—'} 镜 · ${c.calls} 次模型调用 · ${c.tokens??'用量待补'}${c.tokens!=null?' Token':''}</small>
 ${c.missing.length?`<p>${esc(c.missing.join('。'))}</p>`:''}</div>
 <small>所有版本的人工与支出合计，除以验收通过的成片总数。废稿也计成本，同一成片只记一次。</small>
 ${!v||item.phase!=='done'||item.stale?'':`<form data-record="cost" class="pf-entry">
 <div class="pf-line"><h4>本版累计</h4><select name="target" aria-label="成本对应版本">${item.drafts.map((d,i)=>`<option value="${i+1}" ${i+1===v?'selected':''}>第 ${i+1} 版</option>`).join('')}</select></div>
 <div class="pf-cost-grid">${Object.entries(costLabels).map(([k,label])=>`<label>${k==='units'?'合格成片（条）':k==='fees'?'非人工支出（元）':k==='rate'?'平均时薪（元）':label+'（分）'}<input type="number" name="${k}" min="0" step="${k==='units'?'1':'any'}" value="${current[k]??''}" placeholder="待补"></label>`).join('')}</div>
 <small>返工单列，其他工时不重复计入。模型、素材等按账单折合人民币，每笔只记一次。空白保留原值，实际为零请填 0。</small>
 <button class="btn small" type="submit">保存本版成本</button><p role="alert"></p></form>`}
 ${c.entries.map(r=>`<p>第 ${r.version} 版 · ${esc(costLine(r))}</p>`).join('')}`;
}
function storePane(item){
 const v=item.store,scope=v?.scope||item.storeScope;
 const recent=item.drafts.at(-1);
 const template='data:text/csv;charset=utf-8,'+encodeURIComponent('\uFEFF'+storeHeader+'\r\n');
 const status=v?recent?.storeRevision===v.revision?'最新一稿已读取这批记录':'导入不会改写已有脚本':'导入后按同店、同款和订单代号关联。';
 return `<div class="pf-line"><h3>本店数据</h3><small>店铺 API · 未连接</small></div>
   <div class="pf-store">
   ${scope?`<p><b>${esc(scope.shop)}　${esc(scope.sku||scope.productId)}</b>${scope.sku&&scope.productId?'　'+esc(scope.productId):''}</p>`:''}
   <div class="pf-counts">${[['review','评论'],['inquiry','咨询'],['return','退货原因'],['sale','有效订单']].map(([k,label])=>`<div><small>${label}</small><strong>${k==='sale'?v?.paid??'—':v?.counts[k]||'—'}</strong></div>`).join('')}</div>
   ${v?`<p>${esc(storeLines(v)[2])}</p><small>仅统计已导入记录。有效订单含已付款和已完成，不计为视频成交。</small>
     <details><summary>查看订单关联和反馈原文</summary>${historyLines(v).map(x=>`<p>${esc(x)}</p>`).join('')||'<p>暂无可关联的反馈。</p>'}</details>`:'<small>未导入的项目显示横线。</small>'}
   <p>${status}</p>
   ${item.phase==='done'&&!item.stale&&v?.signals.length&&!item.locked?'<div><button class="btn small" type="button" data-store-rewrite>按本店数据重写 · 1 次生成</button><p role="alert"></p></div>':''}
   </div>
   ${item.stale||!['done','error'].includes(item.phase)?'':`<form data-record="store" class="pf-entry">
     <div class="pf-line"><h4>导入到这件商品</h4><a href="${template}" download="拾序本店数据.csv">下载 CSV 模板</a></div>
     <label>选择 UTF-8 文件或粘贴表格<input type="file" accept=".csv,.tsv,.txt" data-store-file></label>
     <textarea name="table" rows="5" required maxlength="5000" aria-label="本店数据表格" placeholder="${esc(storeHeader)}"></textarea>
     <small>每批同一商品，最多 50 行。只填脱敏代号，请移除姓名、地址和联系方式。</small>
     <details><summary>填写方法和示例</summary><p>列顺序如下，表头可保留。评论、咨询、退货填写内容，成交填写状态。更新状态时换一个来源代号，并填写日期。</p><pre>${esc(storeHeader)}
店A,S01,,咨询,Q1,D1,,2026-01-01,需要剪线吗
店A,S01,,成交,P1,D1,已付款,2026-01-02,
店A,S01,,评论,R1,D1,,2026-01-05,接口对不上
店A,S01,,退货,T1,D1,,2026-01-06,误选版本</pre>
     <p>状态可填已付款、已完成、已取消、已退款。没有订单代号的反馈仅按商品保留。商品 ID 和 SKU 至少填一项，缺 SKU 不连订单。下次提交同款新品可另起一行写「本店商品：店铺代号｜SKU｜商品ID」。</p></details>
     <p data-store-preview role="status"></p><button class="btn primary" type="submit" disabled>确认导入</button><p role="alert"></p>
   </form>`}
   <details><summary>店铺 API 接入</summary><p>自动同步尚未连接。待店铺授权并核实各项接口可读范围后，按相同规则合并。手动导入可独立使用。</p></details>`;
}
function setupImport(form,item,send){
 const field=form.elements.table,file=form.querySelector('[data-store-file]');
 const preview=form.querySelector('[data-store-preview]'),alert=form.querySelector('[role=alert]'),submit=form.querySelector('[type=submit]');
 function check(){
   submit.disabled=true;preview.textContent=alert.textContent='';
   if(!field.value.trim())return;
   try{
     const {scope,records,duplicates}=parseStore(field.value,item.storeScope);
     const view=ledgerView(scope,records);
     preview.textContent='本批 · '+storeLines(view).slice(0,3).join('　')+(duplicates?'　批内重复 '+duplicates+' 条':'')+'。请确认店铺、规格和当前作品一致。';
     submit.disabled=false;
   }catch(e){alert.textContent=e.message}
 }
 field.oninput=check;
 file.onchange=async()=>{
   const chosen=file.files[0];if(!chosen)return;
   field.value='';check();
   if(chosen.size>20000){alert.textContent='请按商品拆分，单次最多 5000 字。';return}
   try{
     const raw=new TextDecoder('utf-8',{fatal:true}).decode(await chosen.arrayBuffer());
     if(file.files[0]!==chosen)return;
     field.value=raw;check();
   }catch{alert.textContent='无法读取，请另存为 UTF-8 CSV 或直接粘贴表格。'}
 };
 form.onsubmit=e=>{
   e.preventDefault();check();
   if(!submit.disabled)return send(form,'store',{value:field.value});
 };
}
function buyerPanel(draft){
 const s=draft.signals;
 if(!s)return '';
 const flavor=signalSummary(s);
 const sources=[];
 const lines=signalLines(draft,true,url=>{
   if(!/^https?:\/\//.test(url))return url;
   if(!sources.includes(url))sources.push(url);
   return '原文 '+(sources.indexOf(url)+1);
 });
 const repeat=draft.overlap;
 const finding=repeat?.sequence?'多句沿用同一旧稿':repeat?.exact?'跨商品重复 '+repeat.exact+' 句':'';
 return `<details data-buyer-panel><summary>买家依据${flavor?' · '+esc(flavor):''}${finding?' · '+esc(finding):''}</summary>
    ${lines.map(line=>`<p>${esc(line)}</p>`).join('')}
    ${sources.map((url,i)=>`<a target="_blank" rel="noopener noreferrer" href="${esc(url)}">查看原文 ${i+1} ↗</a>`).join('　')}
    ${!s.quotes.length?'<p>提交新品时可另起一行写「本品评论：原话｜原帖链接」。其他店铺的评价请用「同类评论」。</p>':''}
 </details>`;
}
function motivePanel(item,draft,index){
 const m=draft.motive;
 if(!m)return buyerPanel(draft)+(draft.angle?`<p><b>${esc(draft.angle.label)}</b>　${esc(draft.angle.action)}</p>`:'');
 const e=item.locked?null:proofExperiment(draft);
 const active=index===item.drafts.length-1&&!item.stale&&!item.locked&&item.phase==='done';
 return `<section class="pf-motive">
   <small>${m.basis?m.basis.scope==='同类'?'同类反馈启发 · 本品待验证':'买家线索 · 待验证':'购买动机假设'}</small><h4>${esc(m.question)}</h4>
   <p>${esc(m.trigger)}。${esc(m.proof)}。</p>
   <p><b>看完后</b>　${esc(m.decision)}</p>
   ${buyerPanel(draft)}
   ${draft.comparison?`<small>与上一版相比　${esc(draft.comparison.explanation)}</small>`:''}
   ${e?`<details data-proof-design><summary>实验设计 · 只改证明画面</summary>
     <p>${esc(e.hypothesis)}</p><div class="pf-openings"><p><b>A</b> ${esc(e.a)}</p><p><b>B</b> ${esc(e.b)}</p></div>
     <p>${esc(e.evidence)}</p><small>${esc(e.guard)}</small>
     ${active&&draft.check?.ok?`<a href="?view=business&cloud=${esc(item.id)}">去经营目标核对草案 →</a>`:''}
     ${item.locked?'<small>已有锁定实验，仍按原计划执行。</small>':''}
   </details>`:''}
   ${active&&m.next?`<small>换购买动机后将重写整稿　·　${esc(m.next)}</small>`:''}
 </section>`;
}
function script(item,index){
 const draft=item.drafts[index];
 if(!draft)return '<p class="pf-empty">分镜脚本会在调研后生成。</p>';
 const s=draft.structured;
 const p=item.lockedPlan;
 const check=draft.check||draftCheck(item,draft);
 return `<div class="pf-line"><h3>${check.seconds?esc(check.seconds)+' 秒分镜':'分镜时间待核实'}</h3>
   <div class="pf-actions">${item.drafts.length>1?`<select aria-label="脚本版本" data-version>${item.drafts.map((d,i)=>`<option value="${i}" ${i===index?'selected':''}>第 ${i+1} 版</option>`).join('')}</select>`:''}
   <button type="button" class="small-link" data-pf-copy>${check.ok?'复制脚本':'复制待改稿'}</button></div></div>
   <small>任务要求 · ${esc(describeSpecs(specs(item,draft)))}</small>
   ${issues(check)}
   ${draft.planSummary?`<p><b>本版写稿依据</b>　${esc(draft.planSummary)}</p>`:''}
   ${p?`<div class="pf-motive"><b>已锁定 · ${esc(p.hypothesis)}</b>
     <div class="pf-openings"><p><b>A</b> ${esc(p.a)}</p><p><b>B</b> ${esc(p.b)}</p></div>
     <small>${p.sourceDraftId&&p.sourceDraftId!==draft.id?'本次实验绑定第 '+esc(p.sourceVersion)+' 版，当前查看的是另一版。':esc(p.evidence||'仅更换上述变量。')}</small>
     <a href="?view=business&cloud=${esc(item.id)}">查看实验与执行稿 →</a></div>`:''}
   ${motivePanel(item,draft,index)}
   <div class="pf-tools">
     <button type="button" class="small-link" data-detail="facts">核对依据</button>
     <button type="button" class="small-link" data-detail="cost">${s.shots.length} 镜 · 制作成本</button>
     ${item.phase==='done'&&!item.stale&&!item.locked&&(!draft.motive||draft.motive.next)&&index===item.drafts.length-1?'<button type="button" class="small-link" data-rotate>换购买动机 · 生成 1 次</button>':''}
     <span role="alert"></span>
   </div>
   ${draft.change?`<details><summary>第 ${index+1} 版改了什么</summary><p>${esc(draft.changes?.join('、')||'未发现时间、画面或口播变化')}</p><pre>${esc(draft.change)}</pre></details>`:''}
   ${!p&&check.alternative?`<div class="pf-openings"><p><b>A</b> ${esc(s.shots[0]?.voiceover)}</p><p><b>B</b> ${esc(check.alternative)}</p></div>`:''}
   <div class="pf-shots">${s.shots.map(x=>`<article><time>${esc(x.time_range)}</time><div><b>${esc(x.voiceover||'无口播')}</b><p>${esc(x.visual)}</p>${x.sfx?`<small>声音　${esc(x.sfx)}</small>`:''}</div></article>`).join('')}</div>

   ${!p&&s.hook_ab_variants?.some(x=>x.hook_line!==check.alternative)?`<details><summary>其他备选开场</summary>${s.hook_ab_variants.filter(x=>x.hook_line!==check.alternative).map(x=>`<p>${esc(x.hook_line)}</p>`).join('')}</details>`:''}
   <details><summary>${p?'探索稿原文 · 试拍请使用锁定的执行稿':'查看完整脚本'}</summary><pre>${esc(draft.report)}</pre></details>`;
}
function trace(item){
 return `<h3>执行记录</h3><p class="pf-note">${item.research?`已保存 1 份调研${item.drafts.length?'和 '+item.drafts.length+' 版脚本':''}。${item.drafts.length>1?'各版沿用同一份调研。':''}`:'按发生时间记录提交、执行与回传。'}</p><ol class="pf-log">${item.events.map(e=>`<li><time>${time(e.at)}</time><div><b>${esc(e.label)}</b> · ${esc(e.who)}
   ${e.detail?`<p>${esc(e.detail)}</p>`:''}
   ${e.model?`<small>${esc(modelName(e.model))} · ${e.tokens==null?'用量未返回':esc(e.tokens)+' Token'}</small>`:''}
   ${e.receipt||e.resultId||e.basis?.length?'<details class="pf-proof"><summary>查看依据与回执</summary>':''}
   ${e.receipt?`<small>调用回执　${esc(e.receipt)}</small>`:''}
   ${e.usage?.search?`<small>网页检索　${esc(e.usage.search.model)} · ${e.usage.search.count==null?'未取得结果':e.usage.search.count+' 条线索'}${e.usage.search.id?' · '+esc(e.usage.search.id):''}</small>`:''}
   ${e.usage?.upstream?`<small>服务商回执　${esc(e.usage.upstream)}</small>`:''}
   ${e.usage?.provider?`<small>${esc(e.usage.provider)}　${typeof e.usage.cost==='number'?'文字调用 $'+esc(e.usage.cost):'金额以服务商账单为准'}</small>`:''}
   ${e.resultId?`<small>结果编号　${esc(e.resultId)}</small>`:''}
   ${e.basis?.length?`<small>引用调研　${esc(e.basis.join('、'))}</small>`:''}
   ${e.methods?.length?`<small>方法卡　${esc(e.methods.join('、'))}</small>`:''}
   ${e.receipt||e.resultId||e.basis?.length?'</details>':''}
   </div></li>`).join('')}</ol><small>作品编号　${esc(item.id)}</small>`;
}
export function mountProduct(root){
 if(!root||root.dataset.started)return;
 root.dataset.started='1';
 const id=root.dataset.productView;
 let timer,loading=false,item,tab='',index=-1,updating=false,costVersion=0,notice='';
 const locationState=new URL(location.href);
 if(locationState.searchParams.get('pane')==='store'){
   tab='store';locationState.searchParams.delete('pane');history.replaceState(null,'',locationState.href);
 }
 const dirty=()=>root.querySelector('[data-record][data-edited]');
 const protect=()=>{
   if(!dirty())return false;
   dirty().querySelector('[role=alert]').textContent='请先保存当前填写的内容，或取消填写。';
   return true;
 };
 const fail=e=>{root.innerHTML=unavailable(e.message,id);root.removeAttribute('aria-busy')};
 function draw(){
   const written=root.querySelector('.pf-change textarea')?.value;
   const memo=root.querySelector('[data-note] textarea')?.value;
   const kind=root.querySelector('[data-note] select')?.value;
   const active=!item.stale&&['script','needs'].includes(item.phase);
   const version=item.drafts.length;
   const result=item.drafts.at(-1);
   const viewing=tab||(result?'script':item.research?'needs':'trace');
   const researchItem=item.research?.structured;
   const adopted=trialMotive(item);
   const pain=adopted?.question||researchItem?.pains?.[0]?.tag;
   const scene=adopted?.trigger||researchItem?.real_scenes?.[0]?.scene_name;
   document.title=item.title+' · 拾序';
   root.removeAttribute('aria-busy');
   root.innerHTML=`<header class="pf-line pf-header"><div>
     <a href="${entry}">← 拾序 Agent</a>${item.missionId?'　<a href="?view=assistant&mission='+encodeURIComponent(item.missionId)+'">返回选品任务 →</a>':''}
     <h1>${esc(item.title)}</h1><small>云端作品 · ${origin(item)} · ${esc(item.market)} · ${esc(item.platform)} · ${minute(item.created_at)}</small></div>
     <span class="pf-state ${item.phase==='error'?'pf-warn':''}">${phase(item)}${version?' · 第 '+version+' 版':''}</span></header>
     ${item.stale?'<p class="pf-fail">原作品已变动。这里只展示当时留存的版本。</p>':''}
     <div class="pf-grid">
       <section class="pf-sheet"><div class="pf-tabs" role="group" aria-label="作品内容">
       ${Object.entries(labels).map(([k,label])=>`<button type="button" data-pane="${k}" aria-pressed="${viewing===k}">${label}</button>`).join('')}</div>
       ${notice?`<p class="pf-note" role="status">${esc(notice)}</p>`:''}
        ${viewing==='needs'?research(item):viewing==='script'?script(item,index<0?version-1:index):viewing==='facts'?factsPane(item):viewing==='store'?storePane(item):viewing==='cost'?costsPane(item,costVersion):trace(item)}
       </section>
       <aside class="pf-sheet">
        ${nextStep(item,viewing,index)}
        <h3>任务进度</h3>
        <ol class="pf-steps">${[['提交新品',true,origin(item)],['买家调研',item.research,pain],['分镜脚本',result&&result.check?.ok!==false,version?'第 '+version+' 版 · '+(result.check?.ok===false?'需修正':'待核实'):'']].map(([label,ok,sub],i)=>`<li class="${ok?'pf-ok':''}"><i>${ok?'✓':i+1}</i><span><b>${label}</b><small>${esc(sub||(i===2&&!item.research?'等待调研':phase(item)))}</small></span></li>`).join('')}</ol>
        ${item.stale?'':`<p><a class="btn" href="?view=business&cloud=${esc(item.id)}">经营目标与视频数据 →</a></p>`}
        ${item.error&&!item.next?`<p class="pf-fail">${esc(item.error)}</p>`:''}
        ${scene?`<p><small>选用场景</small>${esc(scene)}</p>`:''}
        ${!item.stale&&!active?`<form class="pf-change">
          ${item.error?'':'<label>修改最新一版脚本<textarea name="change" required rows="3" maxlength="1000" placeholder="例如，先展示拿出碗的动作，再解释原因"></textarea></label>'}
          <button class="btn primary" type="submit">${item.error?'继续未完成的步骤':'确认生成第 '+(version+1)+' 版'}</button>
          <small>${item.research?'1 次文字调用':'1 次检索、调研和写稿各 1 次'} · 主模型受限时改用 Cloudflare AI，按实际用量计费</small><p role="alert"></p></form>`:''}
        ${!item.stale&&item.phase==='done'&&version?decisionPane(item):''}
        <details><summary>原始需求</summary><pre>${esc(item.brief)}</pre></details>
       </aside>
     </div>`;
   notice='';
   root.querySelectorAll('[data-pane],[data-detail]').forEach(b=>b.onclick=()=>{
     if(updating||protect())return;
     tab=b.dataset.pane||b.dataset.detail;
     if(tab==='cost')costVersion=index>=0?index+1:version;
     draw()
   });
   const selector=root.querySelector('[data-version]');
   if(selector)selector.onchange=()=>{index=Number(selector.value);draw()};
   const button=root.querySelector('[data-pf-copy]');
   if(button)button.onclick=async()=>{
     const d=item.drafts[index<0?version-1:index];
     const checked=d.check||draftCheck(item,d);
     const rows=d.structured.shots.map(s=>[s.time_range,s.visual,s.voiceover].join('\n'));
     if(d.motive)rows.unshift('购买动机假设 · '+d.motive.question);
     const p=item.lockedPlan;
     if(p&&(!p.sourceDraftId||p.sourceDraftId===d.id))rows.unshift(['唯一实验变量 · '+p.hypothesis,'A · '+p.a,'B · '+p.b,p.evidence].filter(Boolean).join('\n'));
     else if(p)rows.unshift('本稿未用于当前锁定的对照，请核对执行稿。');
     else if(checked.alternative)rows.unshift('备选 B · 仅替换首句\n'+checked.alternative);
     if(checked.warnings.length)rows.unshift('待核对 · '+checked.warnings.join('；'));
      if(!checked.ok)rows.unshift('待修正 · '+checked.errors.join('；'));
     try{await navigator.clipboard.writeText(rows.join('\n\n'));button.textContent='已复制'}
     catch{button.textContent='请选中脚本复制'}
   };
   const form=root.querySelector('form.pf-change');
   const note=root.querySelector('[data-note]');
   const next=root.querySelector('[data-next]');
   const send=async (box,action,fields={})=>{
     if(updating)return;
     const controls=[...box.querySelectorAll('button')];
     updating=true;controls.forEach(b=>b.disabled=true);
     const target=box.querySelector('[role=alert]');
     target.textContent='正在提交…';
     try{
       const requestId=crypto.randomUUID();
       item=await productRequest(id,{confirmed:true,requestId,version,action,...fields});
       if(action==='store'){notice=item.events.at(-1)?.detail||'已导入本店数据。';tab='store'}
       else if(['cost','fact','undoFact'].includes(action)){
          notice=action==='cost'?'本版累计数已保存。':action==='fact'?'已保存，所有版本都已重新核对。':'已撤回，原记录保留在过程与归因。';
        }else if(action==='note'){note.reset();tab='trace'}
       else{tab='';index=-1;if(form)form.reset()}
       draw();
     }catch(e){target.textContent=e.message;controls.forEach(b=>b.disabled=false)}
     finally{updating=false;watch()}
   };
   const edit=root.querySelector('[data-record]');
   if(edit){
     const alert=edit.querySelector('[role=alert]');
     const cancel=document.createElement('button');
     cancel.type='button';cancel.textContent='取消填写';cancel.className='small-link';cancel.hidden=true;
     cancel.onclick=()=>draw();edit.append(cancel);
     edit.oninput=e=>{
       if(e.target.name==='target')return;
       edit.dataset.edited='1';cancel.hidden=false;
     };
     const which=edit.querySelector('[name=target]');
     if(which)which.onchange=()=>{
       if(protect()){which.value=String(costVersion||version);return}
       costVersion=Number(which.value);draw();
     };
     const undo=edit.querySelector('[data-undo]');
     if(undo)undo.onclick=()=>{if(!protect())return send(edit,'undoFact',{recordId:lastRecord(item)})};
     edit.onsubmit=e=>{
       e.preventDefault();
       const action=edit.dataset.record;
       try{
         const {target,...input}=Object.fromEntries(new FormData(edit));
         const value=action==='fact'?cleanFact(input):normalizeCosts(input);
         return send(edit,action,{recordId:lastRecord(item),target:target?Number(target):undefined,value});
       }catch(e){alert.textContent=e.message}
     };
   }
   if(edit?.dataset.record==='store')setupImport(edit,item,send);
   const rewrite=root.querySelector('[data-store-rewrite]');
   if(rewrite)rewrite.onclick=()=>{
     if(protect())return;
     if(form?.elements.change?.value.trim()||note?.elements.reason.value.trim()){rewrite.parentNode.querySelector('[role=alert]').textContent='请先保存判断或提交改稿。';return}
     return send(rewrite.parentNode,'rewrite',{change:'按本店数据重写'});
   };
   const rotate=root.querySelector('[data-rotate]');
   if(rotate)rotate.onclick=()=>{
     if(form?.elements.change?.value.trim()||note?.elements.reason.value.trim()){
       rotate.parentNode.querySelector('[role=alert]').textContent='请先保存判断或提交改稿。';return;
     }
     return send(rotate.parentNode,'rotate');
   };
   if(next)next.onclick=()=>{
     if(protect())return;
     if(viewing==='script'&&index>=0&&index<version-1){index=-1;draw();return}
     if(next.dataset.next==='business'){location.href='?view=business&cloud='+encodeURIComponent(id);return}
     if(next.dataset.next==='repair'){
       if(form?.elements.change?.value.trim()||note?.elements.reason.value.trim()){
         next.parentNode.querySelector('[role=alert]').textContent='请先保存判断或提交已填写的修改要求。';return;
       }
       return send(next.parentNode,'repair');
     }
     tab=next.dataset.next==='review'?'script':result?.check?.flags?.length?'facts':'needs';index=-1;draw();
   };
   if(note){
     if(memo)note.elements.reason.value=memo;
     if(kind)note.elements.kind.value=kind;
     const save=(key,reason)=>!protect()&&send(note,'note',{kind:key,reason,sourceId:item.notes?.at(-1)?.id||''});
     note.onsubmit=e=>{
       e.preventDefault();const why=note.elements.reason.value.trim();
       if(!why){note.querySelector('[role=alert]').textContent='请填写判断原因。';return}
       return save(note.elements.kind.value,why);
     };
     const withdraw=note.querySelector('[data-withdraw]');
     if(withdraw)withdraw.onclick=()=>save('withdraw','');
     root.querySelectorAll('[data-quote]').forEach(b=>b.onclick=()=>{
       const ref=item.suggestions[Number(b.dataset.quote)];
       const f=form.elements.change;
       const v=[f.value,'参考「'+ref.title+'」第 '+ref.version+' 版的'+noteKinds[ref.kind]+'（非商品事实）：'+ref.reason].filter(Boolean).join('\n');
       if(v.length>1000){b.textContent='修改要求超出 1000 字，请先精简';return}
       f.value=v;f.focus();
     });
   }
   if(form?.elements.change&&written)form.elements.change.value=written;
   if(form)form.onsubmit=async e=>{
     e.preventDefault();
     if(updating||protect())return;
     const change=form.elements.change?.value.trim()||'';
     if(!item.error&&!change)return;
     if(note?.elements.reason.value.trim()){form.querySelector('[role=alert]').textContent='请先保存这一版的判断。';return}
     updating=true;form.querySelector('button').disabled=true;
     const requestId=form.dataset.requestId||=crypto.randomUUID();
     try{
       item=await productRequest(id,{confirmed:true,requestId,version,change});
       tab='';index=-1;form.reset();draw();
     }catch(e){form.querySelector('[role=alert]').textContent=e.message;form.querySelector('button').disabled=false}
     finally{updating=false;watch()}
   };
 }
 function watch(){
   clearTimeout(timer);
   if(!root.isConnected||item.stale)return;
   const busy=['needs','script'].includes(item.phase);
   timer=setTimeout(()=>{
     if(!root.isConnected)return;
     if(document.hidden||updating||dirty()||root.querySelector('[data-note] textarea')?.value||root.querySelector('.pf-change textarea')?.value)watch();
     else void update();
   },busy?3000:12000);
 }
 async function update(){
   if(loading||updating)return;
   loading=true;
   try{
     const next=await productRequest(id);
     if(!root.isConnected||updating||dirty())return;
     if(next.updated_at!==item?.updated_at||next.stale!==item?.stale||next.businessAt!==item?.businessAt||next.store?.revision!==item?.store?.revision||JSON.stringify(next.suggestions)!==JSON.stringify(item?.suggestions)){
       if(root.querySelector('[data-note] textarea')?.value||root.querySelector('.pf-change textarea')?.value)return;
       if(item&&next.drafts.length!==item.drafts.length)index=-1;
       item=next;
       draw();
     }
   }catch(e){
     if(e.status===401){
       root.removeAttribute('aria-busy');
       item=null;
       signIn(root,()=>void update());
     }else if(!item)fail(e);
     else if(!root.querySelector('.pf-offline'))root.insertAdjacentHTML('afterbegin','<p class="pf-fail pf-offline" role="status">连接已中断，当前为上次读取的内容。请稍后刷新。</p>');
   }finally{loading=false;if(item&&!root.querySelector('.pf-offline'))watch()}
 }
 void update();
}
