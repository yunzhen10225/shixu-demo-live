import {cloudRequest,projectUrl,signIn,researchWarning} from './product-agent.js';
import {lessonText,decisionSummary,correctionSummary,selectionNotes,missionStep,stateText,goalText,targetName,missionExample,missionGoal,catalogHead,readCatalog,normalizeCatalog,candidate} from './mission.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const link=id=>'?view=assistant&mission='+encodeURIComponent(id);
const home=link('manage');
const time=t=>new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const reminder='仅保存试拍方案，样品核验、发布和投放由人决定。';
const request=(id='',body)=>cloudRequest('missions',id,body);
const action=(label,name,primary=false)=>`<button type="button" data-ms="${name}" class="btn small ${primary?'primary':''}">${label}</button>`;
const title=(label,side='')=>`<div class="ms-line"><h2>${label}</h2>${side}</div>`;

export function openMission(input){
  missionGoal(input);
  try{sessionStorage.setItem('shixu-goal-preview',input)}catch{}
  location.assign(home);
}
export async function missionTile(node){
  if(!node)return;
  node.innerHTML=`<a href="${home}"><b>按经营目标选品</b><span>选择试拍商品，准备对照实验 →</span></a>`;
  try{
    const {current:m,catalog}=await request();
    if(!node.isConnected)return;
    node.innerHTML=m?`<a href="${link(m.id)}"><b>${esc(goalText(m.goal))}</b><span>${stateText(m.state)} · ${m.jobs.filter(j=>j.planId).length} / ${m.goal.limit} 款已备稿 →</span></a><a href="${home}">新目标</a>`:
     `<a href="${home}"><b>按经营目标选品</b><span>${catalog.items.length?'从 '+catalog.items.length+' 款中选出试拍商品':'导入候选商品，准备对照实验'} →</span></a>`;
  }catch{}
}
function nav(data,id){
  return `<header class="ms-line"><a href="?view=assistant">← 拾序 Agent</a><div class="actions">
    ${id?`<a href="${home}">管理商品与目标</a>`:''}
    ${data.items.length?`<select data-ms-history aria-label="历史经营任务"><option value="">切换任务</option>${data.items.map(m=>`<option value="${esc(m.id)}" ${id===m.id?'selected':''}>${esc(m.goal.start)} · ${targetName(m.goal.metric)} ${m.goal.target}% · ${stateText(m.state)} · ${esc(m.id.slice(-6))}</option>`).join('')}</select>`:''}</div></header>`;
}
function trace(m){
  return `<details class="surface ms-details"><summary>执行记录与用量 · ${m.history.length} 步</summary>
    <p>${esc(m.text)}</p><small>${m.via==='feishu'?'飞书私聊':'公开版工作台'}发起 · 任务 ${esc(m.id.slice(-6))} · 北京时间${m.delivery?' · '+(m.delivery.ok?'已发至飞书':'飞书回执未送达'):''}</small>
    ${(m.previousDeliveries||[]).map(d=>`<small>上版卡片 · ${time(d.at)} · ${d.ok?'已送达飞书':'未送达'}</small>`).join('')}
    <ol class="ms-timeline">${m.history.map(e=>`<li><time>${time(e.at)}</time><div><b>${esc(e.actor)} · ${esc(e.action)}</b><p>${esc(e.detail)}</p></div></li>`).join('')}</ol>
    ${m.usage.map(r=>`<small>选品 · ${esc(r.provider)} · ${esc(r.model)} · ${r.status==='ok'?'已返回':'未完成'} · ${r.tokens==null?'用量未返回':r.tokens+' tokens'}</small>`).join('')}
    <small>调研、脚本和修正逐次记录在各作品的「过程与归因」。</small></details>`;
}
function lesson(info){
  if(!info)return '';
  const link=info.workId?' <a href="?view=business&cloud='+encodeURIComponent(info.workId)+'">核对原记录 →</a>':'';
  return `<small class="ms-lesson">${esc(lessonText(info))}${link}</small>`;
}
function decision(m){
  if(!m.decisionMethod||!m.jobs.length)return m.tieNote&&!m.ambiguous?`<p>${esc(m.tieNote)}</p>`:'';
  return `<div class="ms-reason"><b>名额怎么分</b><div><p>${esc(m.tieNote||'已按现有证据安排试拍。')}</p>
    <small>${esc(m.test)} ${esc(decisionSummary(m))}</small></div></div>`;
}
function choices(m){
  const w=m.weights;
  return `<details class="surface ms-details" data-decisions><summary>查看全部 ${m.total} 款的取舍</summary>
    ${w?`<p>${m.decisionMethod?'先排除证据冲突与高风险，再看同款实验、匹配购买问题的店内反馈、买家实际选择及两款能否测出不同的问题。只有条件相当才比较模型评分。末位仍并列，先补资料。':'历史任务保留当时的评分和选择。'}</p>
    <small>模型参考分 = 目标相关性 × ${w[0]} + 演示直观度 × ${w[1]} − 风险 × ${w[2]}。每项 0–5 分。播放量不加分，评分不预测销量。</small>`:'<p>正在核对商品证据。</p>'}
    ${m.decisions.map(c=>`<article class="ms-row"><div><small>${esc(c.key)} · ${c.selected?'入选':c.reason?'待核实':c.rank?'候补':'待比较'}</small><h3>${esc(c.title)}</h3>
      ${c.rank?`<b>${c.rank} · ${esc(c.provenance||"原始记录")}</b><small>参考 ${c.points} 分</small><small>相关 ${c.intent} · 演示 ${c.visible} · 风险 ${c.risk}</small>`:''}</div>
      <div>${c.tradeoff?`<b>${esc(c.tradeoff)}</b>`:''}${lesson(c.lesson)}
      <p>${esc(c.reason||selectionNotes(c).why||c.question)}</p>
      ${c.indicator?`<small>${esc(c.indicator)}</small>`:''}${c.why&&c.question?`<small>模型初判 · ${esc(c.why)}</small>`:''}${c.counter?`<small>模型提出的限制 · ${esc(c.counter)}</small>`:''}
      ${c.source&&/^https?:\/\//.test(c.source)?`<p><a href="${esc(c.source)}" target="_blank" rel="noreferrer noopener">同类${c.channel==='公开自述'?'自述':'评论'} ↗</a>　${esc(c.quote)}</p>`:''}
      <small>${c.shop?'本店记录已关联':'本店数据未导入'}${c.events?.length?' · '+c.events.length+' 条历史视频记录，仅作参考':''}${c.cautions?.length?' · '+esc(c.cautions.join('、')):''}</small></div></article>`).join('')}</details>`;
}
function result(j,m){
  const c=m.decisions.find(d=>d.key===j.key),f=j.follow;
  const {why,counter}=selectionNotes(c,j);
  const warning=j.warning?`<small>${esc(researchWarning(j.warning))}</small>`:'';
  return `<section class="surface ms-job"><div class="ms-line"><small>${esc(j.key)} · 试拍 ${c.rank}</small>
    <span class="pf-state">${j.actual==='proof'?'只改证明画面':j.actual==='opening'?'只改首句':esc(j.step)}</span></div>
    <h2>${esc(j.title)}</h2>
    ${c.indicator?`<div class="ms-evidence">${esc(c.provenance)} · ${esc(c.indicator)}</div>`:''}
    ${lesson(c.lesson)}
    <p>${esc(why)}</p><small>还要核实 · ${esc(counter)}</small>
    ${j.planId?`<div class="ms-experiment"><b>${esc(j.hypothesis)}</b><p><strong>A</strong> ${esc(j.a)}</p><p><strong>B</strong> ${esc(j.b)}</p></div>`:''}
    ${c.voice?.kind==='store'?`<details class="ms-proof"><summary>对应的本店反馈</summary><p>“${esc(c.voice.quote)}”</p></details>`:''}
    ${c.quote&&/^https?:\/\//.test(c.source)?`<details class="ms-proof"><summary>同类买家原话${c.shop?'与调研限制':' · 暂无本店数据'}</summary><p>“${esc(c.quote)}”　<a href="${esc(c.source)}" target="_blank" rel="noreferrer noopener">核对原文 ↗</a></p>${warning}</details>`:warning}
    ${j.corrections?.length?`<small class="ms-correction">${esc(correctionSummary(j))}</small>`:''}
    <div class="ms-next"><b>${f?.measure?.value!=null?'实际 '+f.measure.value.toFixed(2)+'%':'下一步'}</b>
      <p>${esc(missionStep(j))}${f?.at?' '+time(f.at)+'（北京时间）':''}</p>
      ${f?.newStore?'<small>本店数据已有更新，锁定实验未改动。</small>':''}
      ${f?.revised?`<small>原稿有更新，对照仍绑定第 ${j.version} 版。</small>`:''}
    </div><div class="actions">
    ${j.workId?`<a href="${projectUrl(j.workId)}">调研与分镜 →</a>`:''}
    ${j.planId?`<a href="?view=business&cloud=${esc(j.workId)}">执行稿与数据 →</a>`:''}
    </div></section>`;
}
function detail(m){
  const done=m.jobs.filter(j=>j.planId).length,g=m.goal;
  return `<section class="ms-header"><div class="ms-line"><h1>${esc(goalText(g))}</h1><div class="actions">${action('刷新','reload')}
    ${m.state==='closed'||m.ambiguous?'':m.state==='paused'||m.state==='blocked'?action('继续任务','resume',true):action('暂停','pause')}</div></div>
    <small>${esc(g.start)} 至 ${esc(g.end)} · 北京时间 · ${m.via==='feishu'?'飞书私聊':'工作台'}发起</small>
    <div class="ms-progress" role="status"><b>${stateText(m.state)}</b><span>${m.total} 款候选　→　${m.jobs.length} 款入选　→　${done*2} 份执行稿</span></div>
    <p>每款分别测试。每组至少 ${g.minSample} 次${g.metric==='ctr'?'播放':'商品点击'}，差异门槛 ${g.minLift} 个百分点。正式比较需满 72 小时。</p>
    ${decision(m)}
    ${m.edition?`<details class="ms-experiment" data-reframe><summary>有 ${m.edition.list.length} 款试拍稿需要核对画面</summary>
    ${m.edition.list.map(p=>`<p><b>${esc(p.key)} · ${esc(p.cause)}</b></p><p>${esc(p.visual)} ${esc(p.proof)}</p><p>${esc(p.a)}${p.b?' / '+esc(p.b):''}</p>`).join('')}
    <p>若还没拍摄，可沿用原资料另存分镜和对照。原稿留档，不再调用模型。</p>${action('另存修订版并更新飞书','edition',true)}</details>`:''}
    ${m.error?`<p class="pf-fail">${esc(m.error)}</p>`:''}${m.state==='paused'?'<p>已暂停下一步，已发出的请求可能产生用量。</p>':''}
    ${m.state==='blocked'&&!m.ambiguous?'<small>继续只处理未完成的步骤。未通过的分镜会再修正一次，按实际用量计费。</small>':''}
    </section>
    <div class="ms-grid">${m.jobs.map(j=>result(j,m)).join('')}</div>
    ${choices(m)}${trace(m)}`;
}
function manager(data){
  const {catalog,current}=data;
  return `<h1>按经营目标选品</h1>
    <div class="ms-grid ms-manage"><section class="surface"><h2>本轮想验证什么？</h2>
      <form data-ms-submit><label for="ms-ask">美区 TikTok · 自然流量</label>
      <textarea id="ms-ask" rows="3" required maxlength="180" placeholder="${esc(missionExample)}"></textarea>
      <div class="ms-line">${action('填入示例','example')}<button class="btn primary" type="submit">核对计划</button></div></form>
      <div data-ms-plan aria-live="polite"></div>
      <small>支持商品点击率、点击后下单率。默认 7 天、试两款。${reminder}</small>
      ${current?`<div class="ms-actions"><a class="ms-last" href="${link(current.id)}">最近 · ${esc(goalText(current.goal))} · ${stateText(current.state)} →</a>${['planning','running'].includes(current.state)?'':action('用最新依据复测','revisit')}</div>`:''}</section>
    <section class="surface">${title('我的候选商品 · '+catalog.items.length+' 款',action('更新候选表','edit'))}
      <small>只在你的云端空间使用。更新后，已启动的任务仍保留原批次。</small>
      <div data-ms-editor ${catalog.items.length?'hidden':''}>
        <p>从表格复制含表头的列，或选择 UTF-8 制表符文件。商品 ID 按文本保存，只用公开资料与脱敏摘录。</p>
        <textarea data-ms-raw aria-label="候选表" rows="5" spellcheck="false">${catalogHead}
</textarea>
        <input type="file" data-ms-file accept=".tsv,.txt,.json" aria-label="上传候选表">
        <div class="ms-line"><small>每次 1–30 款</small>${action('预览导入','preview')}</div><div data-ms-preview></div>
      </div>
      <ol class="ms-products">${catalog.items.map(c=>`<li>${esc(c.key)}　${esc(c.title)}</li>`).join('')}</ol></section></div>`;
}
export async function mountMission(node,route){
  const id=route==='manage'?'':route;
  node.className='pf ms';
  let data,rows,launch,busy=false;
  const find=k=>node.querySelector('[data-ms-'+k+']');
  const fail=e=>{if(find('error')){find('error').textContent=e.message;find('error').scrollIntoView({block:'nearest'})}};
  function draw(){
    if(!node.isConnected)return;
    const open=Array.from(node.querySelectorAll('details:not([data-reframe])')).map(d=>d.open);
    document.title=(id?targetName(data.current.goal.metric)+' · '+stateText(data.current.state):'按经营目标选品')+' · 拾序';
    node.innerHTML=nav(data,id)+'<div data-ms-error role="alert"></div>'+(id?detail(data.current):manager(data));
    node.querySelectorAll('details:not([data-reframe])').forEach((d,i)=>d.open=!!open[i]);
    if(find('history'))find('history').onchange=e=>{if(e.target.value)location.assign(link(e.target.value))};
    if(id)return;
    const input=node.querySelector('#ms-ask');
    const clear=()=>{launch=null;find('plan').replaceChildren()};
    input.oninput=clear;
    find('submit').onsubmit=e=>{
      e.preventDefault();clear();find('error').textContent='';
      try{
        const text=input.value.trim(),g=missionGoal(text);
        if(data.catalog.items.length<g.limit)throw Error('请先导入至少 '+g.limit+' 款候选商品。');
        launch={text,requestId:crypto.randomUUID(),revision:data.catalog.revision};
        find('plan').innerHTML=`<div class="ms-experiment"><b>${esc(goalText(g))}</b><p>${g.start} 至 ${g.end} · 从 ${data.catalog.items.length} 款中选 ${g.limit} 款。${/^复测经营目标/.test(text)?'按最新证据复测。依据未变时复用未结束的同一目标。':''}比较一次，每款检索、调研、写稿，优先按原底稿纠错，必要时最多重写一次。按实际用量计费。</p>${action('确认并执行','start',true)}</div>`;
      }catch(e){fail(e)}
    };
    try{
      const text=sessionStorage.getItem('shixu-goal-preview');
      if(text){input.value=text;sessionStorage.removeItem('shixu-goal-preview');find('submit').requestSubmit()}
    }catch{}
    find('raw').oninput=()=>{rows=null;find('preview').replaceChildren()};
    find('file').onchange=async e=>{
      const file=e.target.files?.[0];if(!file)return;
      find('raw').oninput();
      try{
        if(file.size>65536)throw Error('文件大于 64 KB，请缩短资料。');
        find('raw').value=await file.text();
      }catch(e){fail(e)}
    };
  }
  node.onclick=async e=>{
    const b=e.target.closest('button[data-ms]');if(!b||busy)return;
    const key=b.dataset.ms;
    busy=true;b.disabled=true;find('error').textContent='';
    try{
      if(key==='reload')data=await request(id);
      else if(key==='edit'){find('editor').hidden=!find('editor').hidden;return}
      else if(key==='revisit'){
        const form=node.querySelector('#ms-ask');
        const g=data.current.goal;
        const days=1+Math.round((Date.parse(g.end)-Date.parse(g.start))/86400000);
        form.value='复测经营目标：未来'+days+'天，美区 TikTok 自然流量'+targetName(g.metric)+'达到 '+g.target+'%。'+(g.limit===1?'试一款。':'');
        find('submit').requestSubmit();
        return;
      }else if(key==='example'){
        const input=node.querySelector('#ms-ask');input.value=missionExample;input.oninput();input.focus();return;
      }else if(key==='preview'){
        rows=normalizeCatalog(readCatalog(find('raw').value));
        find('preview').innerHTML=`<div class="ms-experiment"><b>核对本次 ${rows.length} 款</b>${rows.map(r=>`<p>${esc(r.title)} · ${esc(candidate(r).reason||'可继续核对')}</p>`).join('')}${action('确认更新候选表','catalog',true)}</div>`;return;
      }else if(key==='catalog'&&rows){
        const old=node.querySelector('#ms-ask').value;
        data=await request('',{action:'catalog',confirmed:true,rows,revision:data.catalog.revision});
        draw();node.querySelector('#ms-ask').value=old;rows=null;return;
      }else if(key==='start'&&launch){
        const result=await request('',{action:'start',confirmed:true,...launch});
        location.assign(link(result.current.id));return;
      }else if(key==='edition'&&data.current.edition){
        data=await request(id,{action:key,confirmed:true,version:data.current.version,revision:data.current.edition.revision});
      }else if(['pause','resume'].includes(key))data=await request(id,{action:key,confirmed:true,version:data.current.version});
      else return;
      draw();
    }catch(e){fail(e)}finally{busy=false;b.disabled=false}
  };
  async function poll(){
    if(!node.isConnected||!id||data.current.state==='closed')return;
    if(!busy&&!document.hidden){
      const version=data.current.version;
      try{
        const next=await request(id);
        if(!busy&&version===data.current.version&&(version!==next.current.version||next.current.delivery?.at!==data.current.delivery?.at)){
          data=next;draw();
        }
      }catch(e){fail(e)}
    }
    if(node.isConnected)setTimeout(poll,['planning','running'].includes(data.current.state)?3600:45000);
  }
  try{
    data=await request(id);draw();
    if(id)setTimeout(poll,3500);
  }catch(e){
    if(e.status===401)return signIn(node,()=>location.reload());
    node.innerHTML=`<a href="?view=assistant">← 拾序 Agent</a><div class="pf-fail">${esc(e.message)} <a href="${home}">查看经营目标</a></div>`;
  }
}
