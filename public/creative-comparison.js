// Compare the actual cuts. Plans and unselected alternatives cannot prove
// that a different action or claim appears on screen.
const text=v=>typeof v==='string'?v.normalize('NFKC').trim():'';
const key=v=>text(v).toLowerCase()
  .replace(/(?<=\p{L})['’](?=\p{L})/gu,'')
  .replace(/(\d)[’′']/g,'$1 ft ').replace(/(\d)["”″]/g,'$1 in ')
  .replace(/(\d)\.(?=\d)/g,'$1 dot ').replace(/(\d)[-–—](?=\d)/g,'$1 to ')
  .replace(/[^\p{L}\p{M}\p{N}%+<>=]+/gu,' ').replace(/(\p{Script=Han})/gu,' $1 ')
  .replace(/\s+/g,' ').trim();
const fields=(obj,names)=>names.map(n=>key(obj?.[n])).join('|');
const alternatives=s=>[...new Set((Array.isArray(s.hook_ab_variants)?s.hook_ab_variants:[])
  .map(v=>key(v?.hook_line)).filter(Boolean))].sort().join('|');

function timeMs(input){
  const t=input.replace(/(?:秒|s(?:ec(?:onds?)?)?)$/i,'').trim().replace(',','.');
  if(!/^(?:\d+:){0,2}\d+(?:\.\d{1,3})?$/.test(t))return NaN;
  const numbers=t.split(':').map(Number);
  if(numbers.slice(1).some(n=>n>=60))return NaN;
  return Math.round(numbers.reduce((a,b)=>a*60+b,0)*1000);
}

function cut(draft){
  const s=draft?.structured,shots=s?.shots;
  if(!Array.isArray(shots)||!shots.length)return null;
  const ends=[];
  for(const shot of shots){
    if(!text(shot?.visual)||typeof shot.voiceover!=='string')return null;
    const times=text(shot.time_range).replace(/^\[|\]$/g,'').split(/\s*(?:-->|[-–—~至到]|\bto\b)\s*/i);
    if(times.length!==2)return null;
    const [start,end]=times.map(timeMs);
    if(start!==(ends.at(-1)??0)||!Number.isSafeInteger(end)||end<=start)return null;
    ends.push(end);
  }
  const opening=key(shots[0].voiceover);
  const aligned=(!key(s.hook_line)||key(s.hook_line)===opening)
    &&(s.duration_seconds==null||Math.round(Number(s.duration_seconds)*1000)===ends.at(-1));
  return {s,shots,opening,ends,aligned};
}

export function compareCreativeDrafts(left,right){
  const a=cut(left),b=cut(right);
  const changed=[];
  const prior=left?.motive,current=right?.motive;
  const differs=n=>key(prior?.[n])!==key(current?.[n]);
  const switched=n=>Boolean(key(prior?.[n])&&key(current?.[n])&&differs(n));
  const decisionChanged=switched('decision')||switched('question')||switched('key');
  const planChanged=['key','question','proof','decision'].some(differs);
  const result=(kind,explanation)=>({kind,changed,evidenceChanged,bodyChanged,decisionChanged,explanation});
  let evidenceChanged=false,bodyChanged=false;
  if(!a||!b)return result('unknown','缺少完整分镜或时间不连续，暂时无法比较。');
  if(left.workId&&right.workId&&left.workId!==right.workId){
    return result('unknown','两版来自不同作品，不能按同一作品的首句实验比较。');
  }
  const differsAt=(i,names)=>fields(a.shots[i],names)!==fields(b.shots[i],names);
  const indices=Array.from({length:Math.max(a.shots.length,b.shots.length)},(_,i)=>i);
  const any=(...names)=>indices.some(i=>differsAt(i,names));
  const openingChanged=a.opening!==b.opening;
  const endingChanged=key(a.s.cta_line||a.shots.at(-1).voiceover)!==key(b.s.cta_line||b.shots.at(-1).voiceover);
  const middle=indices.slice(1,indices.length===2?2:-1);
  const proofInBody=middle.some(i=>differsAt(i,['visual','visible_result']));
  const interior=middle.some(i=>differsAt(i,['voiceover']));
  bodyChanged=indices.some(i=>i>0&&differsAt(i,['voiceover']));
  evidenceChanged=any('visual','visible_result','source_caption');
  if(openingChanged)changed.push('首句口播');
  if(interior||bodyChanged&&!endingChanged)changed.push('正文口播');
  if(endingChanged)changed.push('结尾口播');
  if(any('visual'))changed.push('画面动作');
  if(any('visible_result'))changed.push('可见结果');
  if(any('source_caption'))changed.push('证据字幕');
  if(any('subtitle','caption','on_screen_text','overlay_text'))changed.push('画面文字');
  if(any('shot_size','camera_move','pacing_cue'))changed.push('拍摄方式');
  if(any('sfx'))changed.push('音效');
  if(a.ends.join()!==b.ends.join())changed.push('分镜时间');
  if(!a.aligned||!b.aligned){
    return result('unknown','首句或总时长标注与分镜不符，先核对实际执行稿。');
  }
  const cutChanges=changed.length;
  if(alternatives(a.s)!==alternatives(b.s))changed.push('备选首句');
  if(planChanged)changed.push('购买动机计划');
  if(!cutChanges){
    if(planChanged)return result('same','计划已调整，实际分镜和口播未变。');
    if(changed.length)return result('same','只改了备选首句，两版执行稿相同。');
    return result('same','两版分镜和口播相同。');
  }
  if(openingChanged&&cutChanges===1&&!planChanged&&a.opening&&b.opening&&a.shots.length>1){
    return result('opening','执行稿只换了首句。发布前请核对两条成片的其他内容是否一致。');
  }
  if(decisionChanged&&proofInBody&&interior){
    return result('exploration','购买动机、证明镜头和正文均有调整。只能比较整套方案，不能把效果归给单个因素。');
  }
  return result('mixed',planChanged?'计划和执行内容都变了，不能只比较首句。':'改动超出首句范围，不能将效果归给首句。');
}
