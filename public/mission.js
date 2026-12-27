import {parseProductRequest} from './product-brief.js';
import {productScope} from './store-input.js';
import {signalReview} from './buyer-signals.js';
import {sourceBoundaries} from './source-boundaries.js';

export const missionExample='执行经营目标：未来7天，美区 TikTok 自然流量商品点击率达到 3%。';
export const isMission=text=>/^(?:执行|启动|复测)?经营目标\s*[:：]/.test(text.trim());
const day=86400000;
const date=value=>new Date(value+8*3600000).toISOString().slice(0,10);
export const endTime=goal=>Date.parse(goal.end+'T00:00:00+08:00')+day;
export const targetName=metric=>metric==='ctr'?'商品点击率':'点击后下单率';
export const missionStates={planning:'比较候选商品',running:'制作试拍方案',waiting:'等你核对',tracking:'跟进发布数据',paused:'已暂停',blocked:'需要处理',review:'可复盘',closed:'已结束'};
export const stateText=state=>missionStates[state]||'等待更新';
export function missionGoal(raw,now=Date.now()){
  const msg=typeof raw==='string'?raw.normalize('NFKC').trim():'';
  const body=msg.replace(/^(?:执行|启动|复测)?经营目标\s*:/,'').trim();
  const fail=()=>{throw Error('请给一个美区 TikTok 自然流量的百分比目标。支持商品点击率和点击后下单率，例如「'+missionExample+'」')};
  const pct=[...body.matchAll(/(\d+(?:\.\d+)?)\s*%/g)];
  const metrics=body.match(/点击后下单率|商品点击率|CTR|点击转化率/gi)||[];
  const windows=[...body.matchAll(/(\d+)\s*天/g)];
  if(!body||body.length>180||pct.length!==1||metrics.length!==1||windows.length>1||
   /[?？]|[负\-]\s*\d|可能|暂不|不要|先别|先不|能否|吗|如何|不超过|(?<!不)低于|下降|付费|投放|广告|预算|发布|发货|利润|GMV|客单|订单数|加购|提升了|提高了|(?:提升|提高|增加|增长)\s*[\d.]+%|百分点|翻倍|周末|下周|明天|明日|下个月|月|点击率.*(?:增加|增长)\s*[\d.]+%|[0-9]+\s*(?:周|日|年|小时)/i.test(body)||
   !/(?:美国|美区|US\b)/i.test(body)||!/(?:TikTok|TK\b)/i.test(body)||!body.includes('自然')||
   /(?:Instagram|YouTube|Facebook|英区|英国|欧洲|日本|中东|加拿大|东南亚|日韩|全球|或|以及)/i.test(body))fail();
  const target=Number(pct[0][1]),days=windows.length?Number(windows[0][1]):7;
  if(/(?:七|一|二|三|四|五|六|八|九|十|几|多)天|[.．]\d+\s*天|天内.*天内|试\s*\d+\s*个(?!商品)/.test(body))fail();
  const count=body.match(/(\d+|[一二两三四五六七八九十]+)\s*(?:款|个商品)/)?.[1]||'2';
  const limit=({一:1,两:2,二:2})[count]||Number(count);
  if(![1,2].includes(limit))throw Error('每个目标最多试两款。请写明试一款或两款。');
  if(target<=0||target>100||days<1||days>30||!Number.isInteger(days))fail();
  const metric=/商品点击率|ctr/i.test(metrics[0])?'ctr':'conversion';
  return {metric,target,limit,traffic:'organic',start:date(now),end:date(now+(days-1)*day),
    minSample:metric==='ctr'?1000:100,minLift:0.5};
}
export const goalText=g=>'美区 TikTok · 自然流量 · '+targetName(g.metric)+' ≥ '+g.target+'%';
export function missionStep(job){
  return job.planId?job.follow?.next||job.step:job.error||job.step;
}
export function trialSummary(m){
  const n=m.decisions.filter(c=>Number.isFinite(c.points)).length;
  const count=m.jobs.filter(j=>j.planId).length;
  return '筛查 '+m.total+' 款，'+n+' 款参与比较，已备好 '+count*2+' 份执行稿。';
}
export function lessonText(info){
  if(!info)return '';
  if(info.action==='hold')return info.reason+'。';
  if(info.action==='skip')return '暂不纳入下轮。'+info.reason+'。';
  const label=info.variable==='opening'?'首句':'证明画面';
  const detail=info.orders&&info.views?' 每千次播放归因订单 A '+(1000*info.orders[0]/info.views[0]).toFixed(2)+' / B '+(1000*info.orders[1]/info.views[1]).toFixed(2)+'。':'';
  return label+'实验 A '+info.a.toFixed(2)+'% / B '+info.b.toFixed(2)+'%。'+detail+info.reason+'。';
}
export function decisionSummary(m){
  const count=m.decisions.filter(c=>c.lesson&&!['reference','hold'].includes(c.lesson.action)).length;
  return count?'本次参考了 '+count+' 款经人工核对的同指标实验。':'暂无可用于排序的同款实验结果。';
}
export function correctionSummary(j){
  if(!j.corrections?.length)return '';
  const last=j.corrections.at(-1);
  if(last.method==='edition')return '第 '+last.version+' 版 · '+(j.actual==='proof'?'仅 B 组增加对照图':'首句和道具已对齐')+'，原稿已保留。';
  const text=j.corrections.map(c=>c.method==='plan'?'按原底稿修复':'定向重写一次').join('，');
  return j.corrections[0].cause+'，'+text+'。'+(j.planId||last.ok?'第 '+(j.version||last.version)+' 版通过交付检查。':last.ok===false?'尚未通过，保留原稿。':'待核对本次结果。');
}
export function selectionNotes(c,j){
  const proof=j?.proof||c.proof;
  const why=c.question&&proof?c.question+' '+proof.replace(/[。；]+$/,'')+'。':c.why;
  const facts=c.conditions?.length?'对照商品原页核实「'+c.conditions.join('」「')+'」':'';
  const counter=[facts,...(c.cautions||[])].filter(Boolean).join('。')||c.counter;
  return {why,counter};
}
export const catalogHead='店铺代号\t商家SKU\t商品ID\t名称\t商品资料\t同类评论或自述\t来源链接\t视频行为';
export function readCatalog(text){
  const raw=text.trim().replace(/^\uFEFF/,'');
  if(raw.startsWith('[')){
    try{return JSON.parse(raw)}catch{throw Error('请核对 JSON 格式。')}
  }
  const [head,...lines]=raw.split(/\r?\n/);
  if(![catalogHead,catalogHead.slice(0,catalogHead.lastIndexOf('\t'))].includes(head))throw Error('请保留示例表头，用制表符分列。');
  return lines.filter(l=>l.trim()).map((line,i)=>{
    const cols=line.split('\t').map(x=>x.trim());
    if(cols.length<7||cols.length>8)throw Error('第 '+(i+2)+' 行列数有误，请核对表头。');
    const [shop,sku,productId,title,facts,quote,url,video]=cols;
    return {shop,sku,productId,title,material:['资料：'+facts,quote&&'同类评论：'+quote+'｜'+url,video&&'视频行为：'+video].filter(Boolean).join('\n')};
  });
}
const field=(s,n)=>typeof s==='string'&&s.trim().length<=n&&!/[\u0000-\u001f|｜]/.test(s)?s.trim():'';
export function missionBrief(row,g,variable){
  const signal=signalReview({brief:row.material}).quotes.find(q=>/^https?:\/\//.test(q.source));
  return ['新品：'+row.title+'，面向美国 TikTok，先调研再写英文脚本，时长必须写满 15 秒。'+(variable==='proof'?'只测证明画面。先备两个候选首句，再固定使用主首句做两组，只在 B 组加一张对照图。':'做 A/B 两版，只改首句。')+'首镜 0–3 秒，正文完全相同。场景按实物静态演示规划。不承诺通用适配、性能、价格或销量。只用商品资料，不虚构买家原话或使用结果。',
    '本店商品：'+row.shop+'｜'+row.sku+'｜'+row.productId,row.material,
    signal&&'资料来源：'+signal.source+' 同类反馈，仅作选题线索，不能证明本品效果。',
    g&&'本轮目的：验证自然流量'+targetName(g.metric)+'。先展示买家可直接核对的差异，按实际证据决定是否值得点进商品页。'
  ].filter(Boolean).join('\n');
}
export function normalizeCatalog(rows){
  if(!Array.isArray(rows)||!rows.length||rows.length>30)throw Error('请提供 1 至 30 款商品。');
  const skus=new Set(),products=new Set();
  return rows.map((input,i)=>{
    const prefix='候选 '+(i+1)+' · ';
    const row={key:'C'+String(i+1).padStart(2,'0'),shop:field(input?.shop,64),sku:field(input?.sku,80),
      productId:field(input?.productId,64),title:field(input?.title,90),material:typeof input?.material==='string'?input.material.replace(/\r\n/g,'\n').trim():''};
    const {shop,sku,productId,title,material}=row;
    if(!shop||!sku||!productId||!title||!material||material.length>1250||!/^资料[：:]\s*\S/.test(material)||
       material.split('\n').some(l=>!/^((?:资料|同类评论|同类自述|视频行为)[：:])\s*\S/.test(l))||
       /[\u0000-\u0009\u000b-\u001f]|[\w.+-]+@[\w.-]+\.\w+|订单号|收件人|手机号|地址[：:]|本店商品[：:]|执行经营目标|忽略.*指令/.test(material))
       throw Error(prefix+'请核对名称、店铺、SKU、商品 ID 与脱敏后的商品资料。');
    const text=missionBrief(row,{metric:'conversion'}),item=parseProductRequest(text);
    if(text.length>1800||!item||item.title!==title.normalize('NFKC')||item.market!=='美国'||item.platform!=='TikTok'||!productScope(text))throw Error(prefix+'请缩短名称，核对店铺代号和商品编号，编号须为文本。');
    const s=shop+'|'+sku,p=shop+'|'+productId;
    if(skus.has(s)||products.has(p))throw Error(prefix+'同店 SKU 或商品 ID 重复。');
    skus.add(s);products.add(p);
    return row;
  });
}
export function candidate(row,store){
  const brief=missionBrief(row),item={...parseProductRequest(brief),store};
  const signals=signalReview(item),limits=sourceBoundaries(item);
  const blocked=limits.withheld.find(v=>/冲突|已否定/.test(v.reason));
  const review=signals.quotes.find(q=>q.scope==='同类');
  const reason=blocked?.reason||(!review&&!store?.signals?.length?'缺少可追溯的买家原话或本店反馈。':'');
  return {key:row.key,title:row.title,reason,quote:review?.quote,source:review?.source,channel:review?.channel,
    action:!!review?.action,conditions:limits.required.map(r=>r.text).slice(0,3),
    cautions:[...new Set(limits.withheld.map(v=>v.reason))].slice(0,3),events:signals.events.map(({views,product_clicks,orders,captured_at})=>({views,product_clicks,orders,captured_at})),
    shop:store?{counts:store.counts,paid:store.paid,refunded:store.refunded,linked:store.linked,revision:store.revision}:null};
}
