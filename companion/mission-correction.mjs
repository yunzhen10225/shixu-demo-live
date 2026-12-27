import {draftCheck} from '../public/delivery.js';
import {placeCaption} from '../public/script-plan.js';
import {renderMarkdownReport} from '../lib/engine.mjs';

// Restore only fields for which the original shoot plan has an unambiguous answer.
// The same tests as model output must pass. This cannot approve a product fact.
export function diagnose(check){
  if(check.flags?.some(f=>f.level==='block'))return '商品证据冲突';
  const text=check.errors.join(' ');
  if(/B 句混入正文/.test(text))return '备选首句重复进正文';
  if(/锁定/.test(text))return '已锁定内容不一致';
  if(/首镜|备选开头|主开头|B 句/.test(text))return '开场与分镜不一致';
  if(/时长|断档|时间|镜号重复|末镜结束|重叠|首镜应从/.test(text))return '镜头时间或编号不一致';
  if(/词\/分|口播/.test(text))return '口播语言或语速不符';
  return '分镜未通过交付检查';
}

export function restoreFromPlan(item,draft,work){
  const before=draftCheck(item,draft);
  if(before.ok||before.flags?.some(v=>v.level==='block')||draft.plan||work.locked_opening)return;
  const {beats,motive,caption}=work.script_plan||{};
  if(!motive||!draft.motive||draft.motive.key!==motive.key||draft.motive.question!==motive.question||
    !Array.isArray(beats)||beats.length!==3||draft.structured?.shots?.length!==3||
    draft.requirements?.duration_mode!=='exact'||draft.requirements?.max_duration_seconds!==15)return;
  const s=structuredClone(draft.structured);
  const fixes=[];
  const revise=(obj,field,value,label)=>{
    if(value!=null&&value!==''&&obj[field]!==value){obj[field]=value;fixes.push(label)}
  };
  const errors=before.errors.join(' ');
  if(/秒|时长|断档|时间|重叠|镜号重复/.test(errors)){
    revise(s,'duration_seconds',15,'总时长');
    for(const [i,shot] of s.shots.entries()){
      if(!shot.visual?.trim()||!shot.voiceover?.trim())return;
      revise(shot,'time_range',beats[i].time_range,'镜头起止');
      if(shot.duration_seconds!=null)revise(shot,'duration_seconds',i===0?3:6,'分镜时长');
      if(/镜号重复/.test(errors))revise(shot,'id','S'+(i+1),'镜号');
    }
  }
  const first=s.shots[0],last=s.shots[2];
  if(/首镜|主开头|备选开头|B 句|口播|词\/分/.test(errors)){
    const lead=beats[0];
    if(/缺少|缺一条|请补一条|词\/分|改为英文|英文口播/.test(errors)&&lead.alternative?.hook_line&&lead.voiceover){
      for(const field of ['voiceover','voiceover_zh','visual'])revise(first,field,lead[field],'已定首镜');
      s.hook_ab_variants=[{...lead.alternative,label:'B'}];
      fixes.push('已定备选首句');
    }
    revise(s,'hook_line',first.voiceover,'开头标签');
    revise(s,'hook_line_zh',first.voiceover_zh,'开头翻译');
    if(/B 句混入正文|口播|词\/分/.test(errors)){
      for(const i of [1,2]){
        const beat=beats[i],shot=s.shots[i];
        if(!beat.planned||!beat.voiceover||!beat.voiceover_zh||!beat.visible_result||!beat.visual)continue;
        const label=i===2?'结尾核对动作':'共用证明镜头';
        for(const field of ['voiceover','voiceover_zh','visible_result'])revise(shot,field,beat[field],label);
        revise(shot,'visual',beat.visual+(i===1&&caption?'　商品资料字幕「'+caption+'」':''),label);
      }
    }
    revise(s,'cta_line',last.voiceover,'收尾标签');
    revise(s,'cta_line_zh',last.voiceover_zh,'收尾翻译');
  }
  if(!fixes.length)return;
  if(!s.sab)s.sab={};
  Object.assign(s.sab,{situation:motive.question,product_action:motive.proof,user_benefit:motive.decision});
  s.constraints??=[];
  const check=draftCheck(item,{...draft,structured:s});
  if(!check.ok)return;
  const cause=diagnose(before);
  return {structured:s,report:renderMarkdownReport(s,'',[]),check,
    correction:{cause,source:draft.id,fields:[...new Set(fixes)],method:'plan'}};
}

// An existing experiment keeps its exact scripts. Offer a new edition only for
// a concrete staging conflict and only when all three beats can be reconstructed.
export function stagingIssue(source,siblings,variable){
  const shots=source?.structured?.shots;
  if(!source?.motive?.basis||shots?.length!==3)return '';
  const lead=shots[0],prefix=String(lead.visual||'').split(/[，。；,;]/)[0].trim();
  const reasons=[];
  if(prefix.length>=7&&siblings.some(d=>d?.structured?.shots?.[0]?.visual?.trim().startsWith(prefix)))reasons.push('两款开场用了相同的动作');
  if(source.motive.key==='space'&&/\bbin\b|收纳箱/i.test([lead.voiceover,source.structured.hook_ab_variants?.[0]?.hook_line].join(' '))&&
      !/收纳箱|箱子|\bbin\b/i.test(lead.visual))reasons.push('首句提到画面里没有的收纳箱');
  if(variable==='proof'&&/车辆的版本记录|车主记录/.test(source.motive.inset)&&/原车记录|车主记录/.test(shots[1].visual))
    reasons.push('共用底片已出现 B 组要增加的车主记录');
  return reasons.join('，');
}

export function rebuildSetup(item,source,work,cause){
  const {motive,beats}=work.script_plan||{},original=source.motive;
  if(!cause||!motive||!original?.basis||motive.question!==original.question||
    motive.key!==original.key||!beats?.[0]?.alternative||!beats[0].visible_result||
    !beats.slice(1).every(b=>b.planned&&b.visible_result&&b.voiceover&&b.voiceover_zh&&b.visual))return;
  const s=structuredClone(source.structured);
  if(!Array.isArray(s.hook_ab_variants)||s.hook_ab_variants.length!==1||!s.hook_ab_variants[0]||!s.shots.every((shot,i)=>typeof shot?.time_range==='string'&&shot.time_range.replace(/[-–—]/g,'–')===beats[i].time_range))return;
  s.constraints??=[];
  s.hook_ab_variants[0].label='B';
  placeCaption(work,s);
  if(!s.sab||!Array.isArray(s.constraints))return;
  const check=draftCheck(item,{...source,structured:s,motive});
  if(!check.ok||check.seconds!==15)return;
  return {structured:s,report:renderMarkdownReport(s,'',[]),check,
    correction:{cause,method:'edition',source:source.id,fields:['开场动作','口播与字幕','证明画面']}};
}
