import {requestText} from './script-plan.js';
import {factReview} from './product-facts.js';
import {openingWarning,planAngle,angleGuide} from './creative-angle.js';
import {assessScript,requirementsFor} from './delivery-check.js';

export function specs(item,draft){
  const r=draft?.requirements||{...requirementsFor(item.brief||''),...item.creative_requirements};
  const variable=item.lockedPlan?.variable||item.trial?.variable;
  return variable?{...r,trial_variable:variable}:r;
}
export function describeSpecs(r){
  const time=({max:'最长 ',approx:'约 ',exact:'写满 '})[r.duration_mode]||'最长 ';
  return time+r.max_duration_seconds+' 秒'+(r.trial_variable==='proof'?' · 只改证明画面':r.opening_pair?' · 只换首句':'');
}
export function shotLayout(item,r,locked){
  const n=r.max_duration_seconds;
  const specified=/指定分镜|分镜表|每镜|按以下|按下列|[一二三四五六七八九十\d]+\s*(?:个)?(?:分镜|镜头|镜)|一镜到底|[3-9]\s*[-–—~至到]\s*\d+/.test(requestText(item.brief).replace(item.title||'', ''));
  const compact=n===15&&r.duration_mode==='exact'&&(!r.first_seconds||r.first_seconds===3)&&!locked&&!specified;
  return {compact,specified};
}
export function writingGuide(item,angle=planAngle(item),locked=false){
  const r=specs(item),n=r.max_duration_seconds;
  const {compact,specified}=shotLayout(item,r,locked);
  const times=compact?'用 0–3s、3–9s、9–15s 三个连贯镜头。可在同镜内连续做动作，沿用机位与样件。首镜 3 秒，后两镜每镜英文不超过 11 词。重要演示不能删，确有需要可加镜。':
    !locked&&!specified&&(!r.first_seconds||r.first_seconds===3)&&r.duration_mode==='exact'&&n>=6&&n<=30&&n%3===0&&!/指定分镜|每镜|按以下|按下列|共\s*[一二三四五六七八九十\d]+\s*镜/.test(item.brief)?
    '请按 '+Array.from({length:n/3},(_,i)=>i*3+'–'+(i+1)*3+'s').join('、')+' 逐镜写全，每个时间段各占 shots 的一项。':'';
  const budget=/^en/.test(r.language)?'英文首句每版上限 '+Math.min(7,Math.floor((r.first_seconds||3)*r.max_wpm/60))+' 词，每镜词数不得超过镜头秒数 × '+r.max_wpm+' ÷ 60。':'';
  return [locked?'优先保持已指定的开头、正文与动作，切勿为换角度改动对照。':angleGuide(angle),'交付要求：'+describeSpecs(r)+'。时间从0开始连续覆盖，duration_seconds 必须等于末镜结束秒数。',times,budget,
    r.opening_pair?'只写一份共同正文。A 是 hook_line，必须原样放在首镜。B 是一句不同的开场，仅放在 hook_ab_variants 的 hook_line。B 不得进入任何一镜的正文。两句都要能与相同的第二镜自然衔接。':'',
    '逐镜写可拍动作，口播使用指定语言。只用已有资料；商品信息若相互矛盾，避开争议点，先说明需要核对的内容。'].filter(Boolean).join('\n');
}
const text=x=>String(x||'').trim();
export function diffDraft(before,now){
  if(!before||!now)return [];
  const a=before.shots||[],b=now.shots||[],diff=[];
  for(let i=0;i<Math.max(a.length,b.length);i++){
    const changes=[['time_range','时间'],['voiceover','口播'],['visual','画面']].filter(([k])=>text(a[i]?.[k])!==text(b[i]?.[k])).map(([,v])=>v);
    if(changes.length)diff.push('第 '+(i+1)+' 镜'+(!a[i]?'新增':!b[i]?'移除':'调整'+changes.join('、')));
  }
  const hooks=s=>(s.hook_ab_variants||[]).map(v=>v.hook_line).join('\n');
  if(hooks(before)!==hooks(now))diff.push('备选开场调整');
  return diff;
}
export const noteKinds={once:'仅本次',preference:'个人偏好',hypothesis:'待验证假设'};
// A seller's measurements can have incompatible notations even when the
// same digits appear. Flag a possible conflict rather than choosing a value.
export function evidenceQuestions(brief,script){
  const notes=[];
  const source=String(brief||'').normalize('NFKC').replaceAll('′′','″');
  const decimal=[...source.matchAll(/\b(\d+\.\d+)\s*(?:ft\.?\b|feet\b|英尺)/gi)];
  const mixed=[...source.matchAll(/\b(\d+)\s*['′’]\s*(\d+(?:\.\d+)?)\s*["″”]/g)];
  if(decimal.length===1&&mixed.length===1&&Number(mixed[0][2])<12&&
    Math.abs(Number(decimal[0][1])*12-Number(mixed[0][1])*12-Number(mixed[0][2]))>0.01){
    notes.push('资料中有 '+decimal[0][0]+' 和 '+mixed[0][0]+' 两种尺寸，换算不一致。先核对测量对象和规格，再决定是否写入口播。');
  }
  if(/(?:不要|严禁|不能|禁止|不得)[^。\n]{0,36}性能/.test(source)&&
    /easy (?:to install|install(?:ation)?)|improve[sd]? (?:airflow|efficiency)|save[sd]? fuel|fuel[- ]saving|waterproof|universal fit|安装简单|即装即用|提升气流|省油/i.test((script?.shots||[]).map(s=>s.voiceover).join(' '))){
    notes.push('口播出现安装难度或性能描述。按本次限制，改成可观察动作，先核对实物。');
  }
  return notes;
}
export function draftCheck(item,draft){
  const r=specs(item,draft);
  const proof=(item.factNotes||[]).filter(x=>x.kind==='measured'&&x.source).map(x=>x.claim).join('\n');
  const check=assessScript(draft.structured,{...r,proof},draft.plan);
  const facts=factReview(item,draft.structured);
  const stopped=facts.flags.filter(x=>x.level==='block');
  const errors=[...check.errors,...stopped.map(x=>x.message)];
  const pace=[];
  if(!draft.plan&&r.opening_pair&&/^en/.test(r.language)&&check.shots[0]?.seconds===3){
    for(const [name,line] of [['A',draft.structured.shots[0]?.voiceover],['B',check.alternative]]){
      const count=String(line||'').match(/[A-Za-z0-9]+(?:['’\-][a-zA-Z0-9]+)*/g)?.length||0;
      if(count>7)pace.push(name+' 句有 '+count+' 词，超过 3 秒 7 词的写作目标。保留商品限定，用正常语速试读或缩短。');
    }
  }
  const repeat=draft.plan?null:openingWarning(draft.angle,draft.structured);
  const evidence=[...facts.flags.filter(x=>x.level==='ask').map(x=>x.message),...evidenceQuestions(item.brief,draft.structured).filter(x=>!x.includes('两种尺寸')||!facts.flags.some(v=>v.message.includes('货箱长度')))];
  return {ok:errors.length===0,seconds:check.seconds,alternative:check.alternative,errors,warnings:[...evidence,...pace,...check.warnings,...(repeat?[repeat]:[])],evidence,flags:facts.flags};
}
export function advice(item,ctx={}){
  const d=item.drafts.at(-1);
  const step=(kind,label,detail)=>({kind,label,detail});
  if(item.stale)return step('archived','已存档','原任务已变动，请打开当前版本。');
  if(item.error)return step('resume','继续未完成的步骤',item.error);
  if(item.phase!=='done'||!d)return step('running',item.phase==='script'?'正在写稿':'正在调研','结果会保存在这件作品中。');
  const check=d.check||draftCheck(item,d);
  if(!check.ok)return step('repair','修正 '+check.errors.length+' 项问题',check.errors[0]);
  if(check.evidence?.length)return step('evidence','先核对商品资料',check.evidence[0]);
  if(ctx.next)return ctx.next;
  const gap=item.research?.structured?.missing_materials?.find(x=>typeof x==='string'&&x.trim());
  if(check.warnings.length)return step('review','核对脚本',check.warnings[0]);
  if(gap)return step('evidence','补充实物证据',gap.slice(0,200));
  return step('review','核对实拍条件','按分镜试拍关键动作，确认商品事实和画面相符。');
}
