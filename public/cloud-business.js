import {publicationScripts,scriptLabel} from './business.js';
import {cloudRequest,signIn,projectUrl} from './product-agent.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const stamp=v=>new Date(v).toLocaleString('zh-CN',{hour12:false});
const num=n=>n==null?'未知':n.toLocaleString('zh-CN');
const url=id=>'?view=business&cloud='+encodeURIComponent(id);
const attr=(key,label,extra='')=>`<label class="field">${label}<input name="${key}" ${extra}></label>`;

export function cloudPanel(state){
  const {references,process_events,snapshots}=state;
  const version=id=>scriptLabel(state,state.results.find(r=>r.id===id));
  const title=e=>e.result_id&&e.title?.startsWith('登记实验执行稿 · ')?'登记实验执行稿 · '+version(e.result_id):e.title;
  return `<section class="surface biz stack" id="cloud-records">
    <div class="between"><h2>视频数据</h2><div class="actions">
    <button type="button" class="btn small" data-import="archive">录入历史数据</button>
    <button type="button" class="btn small primary" data-import="social">从视频链接读取</button></div></div>
    <div><h3>本次发布 · ${snapshots.length} 条记录</h3>
    ${snapshots.map((r,i)=>`<p><b>${esc(version(r.result_id))} · ${esc(r.video_id)}</b>　${esc(r.source==='manual'?'手动录入':'平台读取')} · ${stamp(r.captured_at)}<br>播放 ${num(r.views)}　商品点击 ${num(r.product_clicks)}　视频归因订单 ${num(r.orders)}
      <button type="button" class="small-link" data-more="${i}">补采数据</button></p>`).join('')||'<p>发布后选择对应的脚本版本。公开链接通常不提供商品点击和订单。</p>'}</div>
    <div><h3>历史参考 · ${references.length} 条记录</h3><small>不计入新品目标和实验结果。</small>
     ${references.map(r=>`<p><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.title||r.video_id)} ↗</a>　${esc(r.platform)} · ${stamp(r.captured_at)}<br>
       播放 ${num(r.views)}　${r.avg_watch_seconds!=null?'平均观看 '+num(r.avg_watch_seconds)+' 秒　':''}${r.completion_rate!=null?'完播率 '+num(r.completion_rate)+'%　':''}${r.likes!=null?'赞 '+num(r.likes)+'　':''}${r.comments!=null?'评论 '+num(r.comments)+'　':''}${r.shares!=null?'分享 '+num(r.shares)+'　':''}
       <small>${r.mode==='manual_archive'?'手动录入 · '+esc(r.origin):r.mode==='tiktok_public'?'TikTok 公开页':'SandBase 公开数据'}</small></p>`).join('')}</div>
    <details id="cloud-log"><summary>经营过程与归因 · ${process_events.length} 条</summary>
    ${[...process_events].reverse().map(e=>`<p><b>${esc(title(e))}</b>　${esc(e.actor)} · ${stamp(e.at)}<br>${e.notes.map(esc).join('<br>')}</p>`).join('')}</details>
  </section>`;
}

export function cloudDesk({view,modal,render,toast,snapshotForm}){
  let data;
  const valid=()=>view.cloud&&data?.works[0]?.id===view.cloud;
  const reset=()=>{data=null};
  async function load(node){
    const id=view.cloud;
    try{
      const response=await cloudRequest('business',id);
      if(!node.isConnected||id!==view.cloud)return;
      data=response.state;
      if(!valid())throw Error('未能匹配云端作品。');
      render();
    }catch(e){
      if(!node.isConnected)return;
      if(e.status===401)return signIn(node,()=>load(node));
      node.innerHTML=`<p role="alert">${esc(e.message)}</p><a href="${url(id)}">重新读取</a>　<a href="${projectUrl(id)}">返回云端作品</a>`;
    }
  }
  async function save(kind,body){
    if(!valid())throw Error('请重新打开这件云端作品。');
    const id=view.cloud;
    const next=await cloudRequest('business',id,{kind,body});
    if(id!==view.cloud||next.state?.works[0]?.id!==id)throw Error('当前作品已更换，请重新查看。');
    data=next.state;
    return next.result;
  }
  async function mount(){
    const loading=document.querySelector('[data-cloud-pending]');
    if(loading)return load(loading);
    const nav=document.querySelector('[data-cloud-links]');
    if(nav){
      try{
        const {items}=await cloudRequest('products');
        if(nav.isConnected)nav.innerHTML=items.filter(x=>!x.stale).map(x=>`<a class="pf-row" href="${url(x.id)}">${esc(x.title)}<small>云端作品 ›</small></a>`).join('');
      }catch(e){if(e.status===401&&nav.isConnected)signIn(nav,mount)}
    }
    if(!valid())return;
    for(const button of document.querySelectorAll('[data-more]')){
      button.onclick=()=>{
        const snap=data.snapshots[Number(button.dataset.more)];
        snapshotForm(snap.result_id,{kind:'due',snap,script:data.results.find(r=>r.id===snap.result_id)});
      };
    }
    for(const button of document.querySelectorAll('[data-import]'))button.onclick=()=>open(button.dataset.import);
  }
  function open(kind){
    const archived=kind==='archive';
    const scripts=publicationScripts(data,view.cloud);
    modal(archived?'录入历史数据':'读取公开视频',`<form id="cloud-source">
      ${attr('url','TikTok 或 Instagram 视频链接','type="url" required placeholder="https://…"')}
      ${archived?`${attr('title','视频名称','required maxlength="110"')}${attr('origin','数据来源','required maxlength="180" placeholder="例如，账号后台导出表和行号"')}
        <div class="form-grid">${attr('captured_at','实际采集时间','type="datetime-local" step="1" required')}${attr('views','播放量','type="number" min="0" required')}
        ${attr('avg_watch_seconds','平均观看（秒）','type="number" min="0" step="any"')}${attr('completion_rate','完播率（%）','type="number" min="0" max="100" step="any"')}</div>
        <p class="hint">仅作历史参考，缺失指标请留空。</p>`:
        `<label class="field">数据用途<select name="result_id"><option value="">历史参考，不计入本次脚本</option>
        ${scripts.map(r=>`<option value="${esc(r.id)}">本次发布 · ${esc(scriptLabel(data,r))} ${esc((r.structured?.hook_line||'').slice(0,35))}</option>`).join('')}</select></label>
        <label class="field" data-source-field hidden>流量来源（按后台核实）<select name="traffic_source" disabled>
          <option value="">未核实，暂不归因</option><option>自然推荐</option><option>广告</option></select></label>
        <p class="hint">按实际成片选组。公开链接通常没有点击和订单，需另行补录。读取可能消耗一次平台查询额度。</p>`}
      <p role="alert" class="biz-error"></p><div class="form-foot"><button type="button" data-close class="btn">取消</button>
      <button class="btn primary" type="submit">${archived?'保存历史参考':'读取并保存'}</button></div></form>`);
    const form=document.getElementById('cloud-source');
    if(!archived){
      const {result_id,traffic_source}=form.elements;
      result_id.onchange=()=>{
        form.querySelector('[data-source-field]').hidden=traffic_source.disabled=!result_id.value;
        traffic_source.value='';
      };
    }
    form.onsubmit=async e=>{
      e.preventDefault();
      const btn=form.querySelector('[type=submit]');btn.disabled=true;
      try{
        const body=Object.fromEntries(new FormData(form));
        if(archived)body.captured_at=new Date(body.captured_at).toISOString();
        else body.use=body.result_id?'publication':'reference';
        await save(kind,body);
        document.getElementById('dialog').close();render();
        document.getElementById('cloud-records')?.scrollIntoView({block:'nearest'});
        toast(body.result_id?'已关联发布记录':'已保存历史参考，不计入本轮结果');
      }catch(err){form.querySelector('[role=alert]').textContent=err.message;btn.disabled=false}
    };
  }
  return {mount,save,reset,valid,get:()=>data};
}
