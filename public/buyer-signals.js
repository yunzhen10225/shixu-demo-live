import {storeQuotes} from './store-input.js';
// Customer words choose a question. Only product facts can answer it.
// Comments stay with the work. The director receives the selected scenario,
// never the raw review, URL, seller account or behavioral event.
const text=value=>typeof value==='string'?value.trim():'';
const canonical=value=>text(value).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const reviewLabel=/^(本品评论|同类评论|同类自述|买家评论|用户评论|用户反馈|评论原文|本品行为|买家行为)[:：]\s*(.+)$/;
const isCount=n=>Number.isSafeInteger(n)&&n>=0;
const safeLink=value=>{
 try{
   const u=new URL(value);
   if(!/^https?:$/.test(u.protocol)||u.username||u.password||u.href.length>750||/^(localhost|127\.|0\.|169\.254\.|10\.|192\.168\.|\[)/i.test(u.hostname)||!u.hostname.includes('.')||u.pathname==='/'&&!u.search)return '';
   if(/(?:\/search(?:\/|$)|[?&](?:q|query|keyword)=)/i.test(u.pathname+u.search))return '';
   return u.href;
 }catch{return ''}
};
const urlPattern=/https?:\/\/[^\s|｜<>"，。]+/gi;
const sensitive=/@|(?:\+?\d[\d\s()-]{8,}\d)|\b(?:instructions?|prompt|system message)\b|忽略.*(?:指令|提示)|身份证|收货地址/i;
// Private service notes and untrusted instructions do not go to the research model.
export function researchMaterial(brief){
 return brief.split(/\r?\n/).filter(line=>{
   if(/^\s*(?:本店商品|本品行为|买家行为|视频行为)[:：]/.test(line))return false;
   const m=line.trim().match(reviewLabel);
   return !m||!sensitive.test(m[2].replace(urlPattern,''));
 }).join('\n');
}
const behavior=/下单|购买|退货|退回|放弃|加购|换货|弃购|取消|动手|重装|改装|改过|沿用|使用|复用|更换|退订|换过|ordered|bought|returned|swapped|replaced|purchased|cancelled|using|reus(?:e|ed)|modified|had to|instead of|driven|switched|stopped using|removed/i;
// An intention or a negated purchase is not an action. A failed fit is an
// observed outcome. Keep the original quote intact for inspection.
const uncertain=/\b(?:if|maybe|might|would|could|wish|planning to|haven't|(?:never|didn't|did not)(?! (?:fit|work|fix|line up)\b))\b|假如|如果|打算|考虑买|没(?:有)?(?:买|下单|退货|使用)|不确定/i;
const firstPerson=/\b(?:i|we)(?:'ve)? (?:just |already |also |often |actually |usually |ended up |have |had )?(find myself using|ordered|bought|purchased|chose|swapped|replaced|returned|used|switched|cancelled|had to|stopped using|picked|got|was using|went with)\b|我(?:们)?(?:刚刚?|已经|之前|当时|后来|改为|昨天|今天)?(下单|购买|买了|买错|用过|用了|换了|换成|退了|退货|取消|选了|改用)/ig;
const shopping=/^(?:ordered|bought|purchased|chose|went with|picked|下单|购买|买了|买错|选了)$/i;
const explicitTrade=/\b(?:instead of|rather than|switched from|no longer have to|over (?:the other|a different|another))\b|改用|取代|不用再|不再用|换成/i;
const obstacle=/\b(?:had to|returned|cancelled|keeps? (?:popping|coming back)|(?:didn't|did not|never) (?:fit|work|fix|line up)|modified|wrong (?:item|size|model))\b|退货|买错|返工|不合适|装不上|没装上|不得不|仍然/i;
export function buyerActions(quote){
  const result={person:false,trade:false,order:false,issue:false,action:false,uncertain:false};
  for(const line of text(quote).normalize('NFKC').replace(/’/g,"'").split(/[.!?。;\n]|\bbut\b|但是|不过/i)){
    if(uncertain.test(line)){result.uncertain=true;continue}
    const verbs=Array.from(line.matchAll(firstPerson),m=>m[1]||m[2]);
    result.person||=verbs.length>0;
    result.trade||=verbs.length>0&&explicitTrade.test(line);
    result.order||=verbs.some(v=>shopping.test(v));
    result.issue||=obstacle.test(line);
    result.action||=verbs.length>0||behavior.test(line);
  }
  return result;
}
function suppliedStats(row){
 const fields=row.split(/[｜|]/).map(x=>x.trim());
 const [video_id,captured_at,counts]=fields;
 if(!/^\d{12,24}$/.test(video_id)||!/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(captured_at)||!Number.isFinite(Date.parse(captured_at))||Date.parse(captured_at)>Date.now()||!counts)return;
 const result={video_id,captured_at,origin:'提交的历史快照'};
 for(const kv of counts.split(/[\s,，]+/)){
   const m=kv.match(/^(播放|点击|归因订单|收藏|分享|评论|点赞)[=:：]?(\d+)$/);
   if(!m||!isCount(Number(m[2])))return;
   const field=({播放:'views',点击:'product_clicks',归因订单:'orders',收藏:'saves',分享:'shares',评论:'comments',点赞:'likes'})[m[1]];
   if(field in result)return;
   result[field]=Number(m[2]);
 }
 if(isCount(result.views))return result;
}
export function readSignals(item,snapshots=[]){
 const shop=storeQuotes(item?.store);
 const quotes=shop.slice(0,24),seen=new Set(quotes.map(q=>canonical(q.quote))),events=new Map();
 let unlinked=0;
 function add(scope,content,source,channel){
   const quote=text(content).replace(/^[“"]|[”"]$/g,'').trim(),key=canonical(quote);
   if(!source||key.length<3||quote.length>300||sensitive.test(quote)){unlinked++;return}
   if(seen.has(key)||quotes.length>=32)return;
   seen.add(key);
   quotes.push({scope,quote,source,channel,action:buyerActions(quote).action});
 }
 function keep(row,origin){
   if(!row||row.demo||!row.video_id||!isCount(row.views)||!Number.isFinite(Date.parse(row.captured_at)))return;
   const key=String(row.video_id),old=events.get(key);
   if(old&&(old.origin==='本作品发布记录'&&origin!=='本作品发布记录'||old.origin===origin&&Date.parse(old.captured_at)>=Date.parse(row.captured_at)))return;
   const rec={video_id:key,captured_at:row.captured_at,origin};
   for(const k of ['views','product_clicks','orders','shares','saves','likes','comments'])if(isCount(row[k]))rec[k]=row[k];
   if(origin==='本作品发布记录')rec.result_id=row.result_id;
   events.set(key,rec);
 }
 for(const line of text(item?.brief).split(/\r?\n/)){
   const stats=line.trim().match(/^视频行为[:：](.+)$/);
   if(stats){const row=suppliedStats(stats[1]);if(row)keep(row,row.origin);else unlinked++;continue}
   const m=line.trim().match(reviewLabel);
   if(!m)continue;
   const parts=m[2].split(/[｜|]/).map(s=>s.trim());
   const urls=m[2].match(urlPattern)||[];
   const source=urls.length===1?safeLink(urls[0]):'';
   const scope=m[1].startsWith('同类')?'同类':m[1].startsWith('本品')?'本品提交':'待核归属';
   const body=m[2].replace(urlPattern,'').replace(/^[｜|\s]+|[｜|\s]+$/g,'');
   if(m[1].endsWith('行为')&&!urls.length&&parts.length===2&&/^(?:售后|客服|订单|退货|访谈|工单|复盘|后台).{2,62}$/.test(parts[1])&&!sensitive.test(parts[1])){
     add(scope,parts[0],parts[1],'业务自报');
   }else add(scope,body,source,m[1]==='同类自述'?'公开自述':'附链接摘录');
 }
 for(const p of item?.research?.structured?.pains||[]){
   if(p?.source_is_search!==false||!p.quote_original||p.evidence_level!=='买家自述')continue;
   const source=safeLink(p.source_url);
   if(source&&quotes.some(q=>q.source===source&&canonical(q.quote).includes(canonical(p.quote_original))))continue;
   if(source&&p.source_kind==='原帖摘录')add('待核归属',p.quote_original,source,'检索原帖');
 }
 const ids=new Set((item.drafts||[]).map(d=>d.id));
 for(const s of snapshots)if((s?.workId??s?.work_id)===item.id&&ids.has(s.result_id))keep(s,'本作品发布记录');
 quotes.sort((a,b)=>Number(b.scope==='店铺')-Number(a.scope==='店铺')||Number(b.scope==='本品提交')-Number(a.scope==='本品提交')||Number(b.action)-Number(a.action));
 return {quotes,events:[...events.values()].sort((a,b)=>Date.parse(b.captured_at)-Date.parse(a.captured_at)),unlinked};
}

export function signalSummary(signals){
 if(!signals)return '';
 const {quotes,events,unlinked}=signals;
 const count=scope=>quotes.filter(q=>q.scope===scope).length;
 return [[count('店铺'),'条本店反馈'],[count('本品提交'),'条本品自报'],[count('同类'),'条同类线索'],[count('待核归属'),'条归属待核'],[events.length,'条视频记录'],[unlinked,'条来源不完整或含敏感信息，未用']].filter(([n])=>n).map(([n,v])=>n+' '+v).join(' · ');
}
export function eventSummary(e){
 const show=(k,label)=>isCount(e[k])?label+e[k]:'';
 return [show('views','播放 '),show('saves','收藏 '),show('shares','分享 '),show('comments','评论 '),show('product_clicks','商品点击 ')||'点击未知',show('orders','归因订单 ')||'订单未知'].filter(Boolean).join(' · ');
}

// Each theme needs a buyer cue AND a compatible product context. No listing,
// vehicle model, product ID, URL or known review is a lookup key.
const themes=[
 ['identity',/part (?:no|number|#)|wrong (?:item|model)|错款|买错|编号不对|订错/i,/替换|罩|壳|盖|配件|件|cover|型号|版本|part/i,
  '看着相似就下单，如何排除错款？','遮住商品名，先把旧件照片与候选样件放在桌面两端','移开遮挡，只在商品页上依次圈出车型与年份。样件留在一旁，外形不能证明适用','先记下完整款式和年份，不确定就把照片交给卖家核实','车主记录上已脱敏的车型与年份','Similar shapes can hide different versions.'],
 ['geometry',/holes?.{0,22}(?:line up|align)|misalign|孔位|开口偏|对不齐/i,/holes?|开口|孔位|侧沿|支架|面板|rail|panel/i,
  '边缘看着合适，开口也对应吗？','用纸条在原位置照片上标出开口中心，保留两端作参照','同方向摆好样件与照片，手指从一端逐个指过开口，不宣称对齐','拍下完整边沿和开口分布，再单独实测长度','原位置开口的正面全景','Start with the openings, not length.'],
 ['geometry',/flush fit|warped|trimm?ing|modified|返工|贴合|翘边|变形|修边|裁切/i,/格栅|外壳|侧裙|灯|面板|盖板|panel|cover|trim|skirt|housing/i,
  '想省去返工，买前能先看哪里？','从样件一端贴近边缘低机位拍摄，让轮廓在浅色背景上清晰可见','在未经改动的样件旁放原位置的侧面照片，沿转折处展示轮廓，不试装','在买家自己的侧面照上用纸条标出拍摄角度，写下请卖家补拍的要求，只拍请求，不展示尚未拿到的图片','原位置转角的侧拍照片','Sight along the edge.'],
 ['drive',/lift(?:ed)?\b|modified suspension|改装|升高|升高过|非原厂/i,/4x4|4×4|驱动|悬挂|控制臂|suspension|control arm/i,
  '车况改过，只看车型还够吗？','将车辆出厂配置单和改装记录分开放，手停在发生变化的一栏','以静置样件为背景，分别指向商品页驱动限定和改装记录，不能判断可装','把改动记录放到出厂配置单上，在改动项旁留一个待确认框，提醒先找专业人员核对','车辆改动记录的已脱敏局部','Your build sheet misses later changes.'],
 ['finish',/chrome|black.?out|colour match|color match|repaint|镀铬|色差|亮条|颜色不搭|改黑/i,/painted|外观|饰|格栅|面板|壳|颜色|车身|grille|finish/i,
  '想改变亮面占比，哪些区域仍会保留？','先在原车全景照片上指出买家想改变的亮面区域','未安装样件与原车照片分开放，只在照片上沿饰面边界描一遍，不合成装车效果','只在原车照片上圈出想保留的亮面，样件仍在照片外，不展示装车结果','原车相邻饰面未改动的全景','Which shiny areas would stay?'],
 ['contents',/clips?|fasteners?|screws?|卡扣|卡子|紧固件|螺丝/i,/内饰|格栅|板|支架|盖|灯|panel|cover|kit|bumper/i,
  '开工后才发现少了配件，如何提前备齐？','在工作台上留出一个空格，旁边放旧件照片和样件','把清单分为原页写明和仍需问清两栏，紧固件去向待核，不承诺随附或沿用','带着空格里的问题向卖家核实，再决定是否动工','商品页配件范围的原文截图','Leave one spot on your checklist.'],
 ['contents',/wir(?:e|i)ing|wiring|harness|splic|原车线|线束|破线|剪线/i,/harness|线束|音响|车机|接头|接口|radio|stereo/i,
  '想保留原车线束，下单前要核实什么？','将原车接口照片摊开，只圈出需要保留的连接端','手指在原车接口照片上沿线束走向移动，写下是否需改线的问题，不做接线演示','把接口照片和自己的保留要求一起给卖家核对','原车接口朝向的局部照片','Keep the original wiring in mind.'],
 ['missing',/still (?:broken|doesn.t|not working)|keeps? (?:popping|coming back)|didn.t fix|还是坏|没解决|仍然|反复出现|故障灯/i,/not included|不含|另购|无电机|without/i,
  '不想换错件，故障现象能决定买哪一件吗？','镜头只对准维修单上空白的配件栏，样件作背景，不拍安装位','展示商品原页中明确不提供的部件，记录与资料分开放，不诊断故障','手指停在纸质维修单，先向维修人员核实所需部件，再按清单选择，不读样件标签或承诺排除故障','商品原页的缺件说明','A warning light is not a diagnosis.'],
 ['space',/trailer|trunk|luggage|no room|camping|拖车|后备箱|露营|行李|后排|空间不够/i,/basket|carrier|cargo|载物|收纳|置物|旅行包|行李/i,
  '短途只带几件东西，值得换运输方式吗？','地上平放一只旅行包，左侧是写着「Trailer」的选择卡，右侧是静置的载物篮。手指在两种运输方式之间停住','俯拍静置样件和旅行包的占地，记下要量的长宽，不装载、不代替承重测试','对照行李清单和车上条件，决定这趟是否值得改用载物篮','本趟要携带的物品全景','Is a trailer overkill today?'],
 ['finish',/close enough|not (?:quite )?exact|restoration|daily driver|driven weekly|日常代步|原厂还原|复原|不像原厂/i,/灯|外壳|面板|格栅|饰|housing|panel|lamp/i,
  '日常替换还是尽量还原原貌？','同一未安装样件先从日常观看距离入镜，再推近边缘','原件照片和样件同向，镜头停在轮廓和表面细节，不能断言一致','在照片上圈出自己不能接受差异的细节，请卖家补证','原件在自然光下的细节照','Daily use or a faithful restoration?'],
 ['contents',/sold separately|missing (?:a |the )?|not included|漏发|缺件|没有配|还要买|另购|少了/i,/./,
  '为完成这件事还得另外准备什么？','把本次任务需要的东西写成一张短清单','逐项对照商品原页，未写明的留空，不把别人的经历当成本品缺件','先问清留空项，再决定是否一次备齐','实际商品清单截图','What else would you need?'],
 ['identity',/return(?:ed)?|cancel(?:led|ed)|refund|退货|取消订单|退款|弃购/i,/./,
  '放弃前最该确认的是哪项条件？','将原先需求写在便签上，停在仍不确定的一项','将便签放到商品说明旁，展示有原文和仍需确认的界线','先确认影响自己决定的那一项，再做选择','商品原页中能回答疑问的段落','What would change your decision?']
];
// The alternative has to resolve the same question in the same shot.
function alternative(key,lead){
 switch(key){
   case 'identity': return '从两款外形相似切到下单年份是否确定，问下单前手里缺哪份记录';
   case 'geometry': return lead.startsWith('Start')?'沿完整边沿有多个开口，问哪个位置容易漏看':'问买家要不要先拿到侧面照，再决定是否值得返工';
   case 'drive': return '只问原配置之后车上还改过什么';
   case 'finish': return lead.startsWith('Daily')?'请买家选出不能接受差异的细节':'从想保留的原车亮面反问，具体到相邻区域';
   case 'contents': return lead.startsWith('Keep')?'问买家是否想保留原车线束':'从买家要开工的时刻切入，问手里是否有紧固件';
   case 'missing': return '问买家维修单上需要的究竟是哪一件，不能暗示故障原因';
   case 'space': return lead.includes('trailer')?'今天只带这几件，问买家会选哪种运输方式':'哪件行李最占地方';
   default: return '用买家自己会问的短问题指向材料中未确定的那项';
 }
}
export function customerDirections(plan,signals){
 const labels=[plan.title,...plan.seller.cues,...plan.subtitle].join(' ');
 const selected=[];
 for(const row of signals.quotes){
   for(const [key,match,scope,question,trigger,proof,decision,inset,lead] of themes){
     if(!match.test(row.quote)||!scope.test(labels)||selected.some(s=>s.question===question))continue;
     if(key==='space'&&!/载物|置物篮|basket|cargo|carrier/i.test(labels))continue;
     const wording=key==='space'&&!/trailer|拖车/i.test(row.quote)?'Which bag takes the most space?':lead;
     const travel=key==='space'&&!/trailer|拖车/i.test(row.quote);
     selected.push({key,question:travel?'行李该怎么分配，才能腾出车内空间？':question,
       trigger:travel?'把一只旅行包放在车内空间照片旁，指向这次想空出来的位置':trigger,proof,
       decision:travel?'比对需要腾出的空间和行李占地，再核对车上条件':decision,inset,lead:wording,
       a:'从这次具体取舍切入，避免以通用检查动作开场',b:alternative(key,wording),basis:row});
     break;
   }
 }
 return selected;
}

export function signalLines(draft,detail=false,sourceLabel=url=>url){
 const {signals,motive,overlap}=draft||{};
 if(!signals)return [];
 const source=motive?.basis,lines=[];
 if(source){
   const label=source.scope==='店铺'?(source.kind==='return'?'本店退货线索，不能推断购买原因':'本店反馈，仅作选题参考'):source.scope==='同类'?'同类反馈，仅作选题参考':source.scope==='本品提交'?'本品自报，待核实':'归属待核，仅作参考';
   lines.push(label+' · “'+source.quote.slice(0,128)+'”');
   if(detail)lines.push(source.channel+' · '+sourceLabel(source.source));
 }else lines.push('这条动机来自商品资料或调研推断，尚无直接反馈支持。');
 if(detail)for(const row of signals.quotes.filter(r=>r.source!==source?.source||r.quote!==source?.quote).slice(0,4))lines.push(row.scope+' · '+row.quote.slice(0,116)+'\n'+sourceLabel(row.source));
 if(signals.events.length){
   const row=signals.events[0];
   lines.push(row.origin+' · '+eventSummary(row));
   if(detail)lines.push('视频 '+row.video_id+' · '+row.captured_at);
   lines.push(signals.next);
 }
 if(overlap&&(overlap.exact||overlap.similar||overlap.visual||detail)){
   lines.push('与近期其他商品相比 · 相同口播 '+overlap.exact+' 句，近似 '+overlap.similar+' 句，相似画面 '+overlap.visual+' 镜。'+(overlap.sequence?'有多句沿用同一旧稿。':''));
 }
 return lines;
}
export function signalReview(item,snapshots){
 const data=readSignals(item,snapshots);
 const event=data.events[0];
 if(event)data.next=!isCount(event.product_clicks)?'先补商品点击。播放和收藏不能说明购买原因。':
   !isCount(event.orders)?'有点击记录，归因订单待补。':
   event.product_clicks>0&&event.orders===0?'有点击但本次未记录归因订单，下一轮优先验证购买顾虑。不能据此认定弃购。':
   event.product_clicks===0?'先核对商品入口和曝光，零点击不能说明需求不存在。':'同一视频有归因订单，具体购买原因仍需评论或访谈支持。';
 return data;
}
