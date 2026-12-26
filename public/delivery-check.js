import {checkScript} from './checks.js';

const clean=value=>typeof value==='string'?value.normalize('NFKC').trim():'';
const instruction=text=>clean(text)
  .split(/(?:^|[\r\n。;,])\s*(?:商品页|产品页|商品链接|用户反馈|用户评论|买家评论|评论原文|评论|参考来源|参考链接|资料来源|证据|资料)\s*[:\s]/i,1)[0]
  .replace(/https?:\/\/\S+/gi,'');

// Only the duration of the whole piece can set the delivery requirement.
function duration(input){
  for(const m of input.matchAll(/(?<![\w.\-–—~])(\d+)\s*(?:秒|s(?:ec(?:onds?)?)?\b(?![.\-]\w))/gi)){
    const before=input.slice(0,m.index).trimEnd(),after=input.slice(m.index+m[0].length).trimStart();
    if(/(?:前|第|首镜|开头|开场|首句|钩子|片头|结尾|片尾|末镜|镜头|每段|每镜|停留|停顿|倒数|\d\s*[-~–—至到])(?:时长|控制在|限制在|最多|不超过|约|为|:|≤|\s)*$/u.test(before))continue;
    if(/^(?:以内|之内|左右)?\s*的?\s*(?:开头|开场|首句|钩子|片头|结尾|片尾|首镜|末镜|留存|完播率|停顿)/u.test(after))continue;
    const max=/(?:不超过|不得超过|不能超过|不超|至多|最多|上限|限制在|控制在|≤|<=|at most|max(?:imum)?)\s*(?:为|是|:)?$/i.test(before)
      ||/^(?:以内|之内|内|封顶|上限|为限|max\b)/i.test(after);
    const approx=/(?:约|大概|大致|差不多|about|around|roughly|≈)$/i.test(before)||/^(?:左右|上下|前后)/.test(after);
    return {seconds:Number(m[1]),mode:max?'max':approx?'approx':'exact'};
  }
  return {seconds:null,mode:'max'};
}

export function durationFor(text){
  return duration(instruction(text)).seconds;
}

function wantsOpeningPair(input){
  const hook=/首句|第一句|开头|开场|片头|钩子|\bhooks?\b/i;
  const pair=/(?<![a-z])a\s*(?:[\/、和与&-]\s*)?b(?![a-z])|[两二2]\s*(?:个|种|条|套|句|版|组)|双版本/i;
  const contrast=/(?:首句|第一句|开头|开场|片头|钩子)\s*(?:做|进行|的)?(?:对照|对比|比较)|(?:对照|对比|比较)\s*(?:首句|第一句|开头|开场|片头|钩子)/;
  const clauses=input.split(/[\n,。;!?]/).filter(Boolean);
  return clauses.some(line=>{
    if(!hook.test(line)||/(?:不需要|不做|不要|不用|无需|取消|不必|不改|不换)|(?:开头|首句|第一句|开场)\s*(?:相同|一致|不变)/.test(line))return false;
    return pair.test(line)||contrast.test(line)||(/(?:只|仅|唯一)(?:允许|需要|需)?(?:更换|改动|改变|改|替换|换|变|调整)|(?:首句|第一句|开头|开场)不同/.test(line)&&pair.test(input));
  });
}

export function requirementsFor(text){
  const input=instruction(text);
  const first=input.match(/(?:首镜|开头|首句)\s*[:为]?\s*0(?:\.0+)?s?\s*[-–—到至]\s*(\d+(?:\.\d+)?)\s*(?:秒|s\b)/i);
  return {duration_mode:duration(input).mode,opening_pair:wantsOpeningPair(input),...(first?{first_seconds:Number(first[1])}:{})};
}

// Treat punctuation and typographic apostrophes as formatting. Keep word
// boundaries so a short English line cannot match the middle of a word.
const key=value=>clean(value).toLowerCase().replace(/['’‘]/g,'')
  .replace(/[^\p{L}\p{N}]+/gu,' ').replace(/(\p{Script=Han})/gu,' $1 ').replace(/\s+/g,' ').trim();
const spoken=value=>/^(?:无口播|无旁白|无对白|无|静默|纯画面|仅环境音|无声|none|silent|novo(?:iceover)?|na)$/.test(key(value).replaceAll(' ',''))?'':clean(value);
const contains=(line,phrase)=>(' '+key(line)+' ').includes(' '+phrase+' ');

export function assessScript(script,requirements={},plan=null){
  const req=requirements||{},goal=Number(req.max_duration_seconds);
  const options=req.duration_mode==='approx'?{...req,max_duration_seconds:null}:req;
  const report=checkScript(script,options);
  const {seconds,errors,warnings}=report;
  const first=report.shots[0];
  if(req.first_seconds&&first?.seconds!==req.first_seconds)errors.push('首镜需覆盖 0–'+req.first_seconds+' 秒，请检查第一镜起止时间。');
  if(/^en\b/i.test(req.language||'')&&(script?.shots||[]).some(x=>/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Hangul}]/u.test(spoken(x?.voiceover))))errors.push('任务要求英文口播，请将中文动作说明移到画面栏。');
  if(seconds>0&&goal>0&&seconds!==goal){
    if(req.duration_mode==='exact')errors.push(`任务要求写满 ${goal} 秒，分镜结束于 ${seconds} 秒。请按要求调整时间和内容。`);
    if(req.duration_mode==='approx')warnings.push(`要求约 ${goal} 秒，分镜结束于 ${seconds} 秒。请核对节奏是否合适。`);
  }
  const locked=plan?.variable==='opening'&&!plan.closed;
  let alternative='';
  if(locked||req.opening_pair===true){
    const shots=Array.isArray(script?.shots)?script.shots:[];
    const a=key(spoken(shots[0]?.voiceover));
    const choices=Array.isArray(script?.hook_ab_variants)?script.hook_ab_variants:[];
    const wanted=locked?key(plan.b):'';
    alternative=choices.map(v=>spoken(v?.hook_line)).find(s=>key(s)&&key(s)!==a&&(!locked||key(s)===wanted))||'';
    if(!a)errors.push('首镜缺少 A 版口播，请在首镜写出完整首句。');
    if(a&&key(script.hook_line)&&a!==key(script.hook_line))errors.push('首镜只保留 A 句。请将其他口播移到正文，备选句放进备选开头。');
    if(locked&&(!key(plan.a)||!wanted||key(plan.a)===wanted))errors.push('请核对已锁定的 A、B 两句，必须完整且不同。');
    if(locked&&a!==key(plan.a))errors.push('首镜与锁定的 A 句不一致，请将 A 句原样放入首镜。');
    if(alternative&&/^en\b/i.test(req.language||'')&&/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Hangul}]/u.test(alternative))errors.push('请将 B 句改为英文口播。');
    if(!alternative)errors.push(locked?'备选开头缺少锁定的 B 句，请按原文补齐。':'请补一条与首镜不同的 B 句，单独放进备选开头。');
    const b=wanted||key(alternative);
    if(b){
      const body=shots.slice(1).map(s=>spoken(s?.voiceover));
      if(contains(body.join(' '),b)||contains(script?.cta_line,b)){
        errors.push('B 句混入正文，请移到备选开头，保留两版共用的正文。');
      }
    }
    if(alternative&&a){
      // An alternate line is part of the deliverable here, so apply the
      // same timing, speech rate and product fact checks as for the A cut.
      const other=checkScript({...script,hook_line:alternative,hook_ab_variants:[],
        shots:[{...shots[0],voiceover:alternative},...shots.slice(1)]},options);
      for(const e of other.errors)if(!errors.includes(e))errors.push('B 版 · '+e);
      for(const w of other.warnings)if(!warnings.includes(w))warnings.push('B 版 · '+w);
    }
  }
  return {...report,ok:errors.length===0,seconds,errors,warnings,alternative};
}
