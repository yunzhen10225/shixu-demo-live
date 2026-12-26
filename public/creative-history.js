// Only these fixed labels may leave the history reader. No source tokens,
// product names, IDs, captions or user-entered strings go into the prompt.
const starts=[
  'Read the','Match your','Does that','What type','Decide if','Take a','Where do','Which market','What changed','Check if','Check your','Check the','Make sure','Stop guessing','Before you','Don’t buy',
  'Watch how','Watch the','Look at','Look twice','Here’s how','Here’s the','This is',
  'This kit','The listing says','The first','You need','You can','See how','See the',
  'Is your','Is this','Does your','Does this','Do you','Did you','Can you','Can this',
  'What if','What’s the','How do','How would','Why does','Which one','Need more',
  'Have you','If you','If your','No marking','Ask the','Want to','Trying to','Avoid','Spot the','Can visual','Why risk','Don’t risk','Worried about','Is it',
  'Find the','Measure your','Compare the','Compare your','Verify the','Verify your',
  'Place the','Line up','Match the','Notice the','Slide the','Hold the','Align the',
  'Check','Compare','Verify','Measure','Find','Watch','Look','Notice','Photograph'
];
const actions=[
  ['询问卖家',/请卖家|询问卖家|找卖家|ask the seller|contact the seller/i],
  ['对照编号',/(?:标识|编号|标记).{0,16}(?:对照|核对|比对)|(?:对照|核对|比对).{0,16}(?:标识|编号|标记)|(?:match|compare|verify).{0,24}(?:number|code)/i],
  ['查找标识',/(?:寻找|找到|查找|特写|指向).{0,12}(?:标识|编号|标记)|(?:find|locate|point to).{0,22}(?:code|number|marking)/i],
  ['圈出限制',/圈出|划出|标出限制|\b(?:circle|highlight)\b/i],
  ['核对清单',/(?:清单|列表).{0,15}(?:清点|核对|留空)|(?:列出|写入|对照|核对).{0,15}清单|checklist|parts list/i],
  ['拍照留存',/拍照|拍摄照片|拍下.{0,12}照片|\bphotograph\b|take a photo/i],
  ['测量尺寸',/测量起止|测量位置|卷尺|尺子|\btape measure\b|\bmeasure (?:the|your)\b/i],
  ['拆开包装',/开箱|(?:拆开|打开).{0,6}(?:盒|包装)|unbox|open the (?:box|package)/i],
  ['拿起实物',/拿起|举起|手持.{0,8}(?:实物|零件|样件|样品)|\bpick(?:s|ing)? up\b/i],
  ['并排比对',/并排|对照|比对|对比|side.by.side|\bcompare\b/i],
  ['对齐位置',/对齐|对准.{0,6}(?:孔|槽|接口)|\balign\b|\bline up\b/i],
  ['指向细节',/手指(?:沿|指|停|移|划)|指向|用手指|\bpoint(?:s|ing)? (?:to|at)\b/i],
  ['插入连接',/插入|插上|接上|卡入|\binsert\b|\bplug in\b/i],
  ['折叠展开',/折叠|合拢|展开|收起|\b(?:un)?fold\b/i],
  ['擦拭表面',/擦拭|抹布|布角|\bwip(?:e|ing)\b/i],
  ['观察表面',/反光|表面纹理|光泽|reflection|texture/i],
  ['拉远看整体',/退回.{0,10}距离|拉远|拉开.{0,6}全景|pull back|zoom out/i]
];

const array=x=>Array.isArray(x)?x:[];
const clean=x=>typeof x==='string'?x.normalize('NFKC').trim():'';
const tokens=v=>clean(v).toLowerCase().replace(/(?<=\p{L})['’](?=\p{L})/gu,'')
  .replace(/(\d)[’′']/g,'$1 ft ').replace(/(\d)["”″]/g,'$1 in ')
  .replace(/(\d)\.(?=\d)/g,'$1 dot ').replace(/(\d)[-–—](?=\d)/g,'$1 to ')
  .replace(/(\p{Script=Han})/gu,' $1 ').match(/[\p{L}\p{N}\p{M}]+|[%+<>=]/gu)||[];
const prefixes=starts.map(label=>[tokens(label).join(' ')+' ',label+'…']);
function voice(value){
  const line=clean(value).replace(/^(?:\[|\()|(?:\]|\))$/g,'').trim();
  if(/^(?:无口播|无旁白|纯画面|无声|无对白|静默|仅环境音|silent|n\/a|none|no voiceover|no vo)$/i.test(line))return '';
  if(/^(?:(?:商品|法定)?(?:资料)?字幕|source caption|on.screen text)\s*:/i.test(line))return '';
  return line;
}

// Strip imposed production directions and legal overlays before comparing
// the depicted action. A shared caption or camera setup is not a reused shot.
function picture(value){
  return clean(value)
    .replace(/(?:商品)?(?:资料|来源|法定)?字幕\s*[:：]?\s*[「“"][^」”"]*[」”"]/g,'')
    .replace(/(?:[。，,；;]\s*)?(?:画面.{0,8})?(?:(?:商品|法定)?(?:资料|来源|叠加)?字幕|文字提示|on[- ]screen text|caption|overlay)\s*[:：].*$/i,'')
    .replace(/样品同框[,，]?\s*保持原状|保持(?:样件)?原状|保持静态|(?:车辆|样车|车)?(?:全程)?(?:停稳|静止)(?:后实拍(?:规划)?)?|停车场景|固定(?:镜头|机位)|(?:镜头)?(?:近景|全景|特写|中景)|(?:展示|拍摄)(?:商品|产品|样品|实物)(?:细节)?|待拍计划|自然光(?:线)?(?:充足)?|光线充足|画面清晰|全程实拍|保持(?:画面|镜头)稳定/g,' ')
    .replace(/\b(?:close[- ]?up(?: of)?|wide shot|fixed camera|static shot|parked (?:car|vehicle)|product shot|natural (?:light|lighting)|stationary (?:car|vehicle))\b/gi,' ');
}

function prior(recent,itemId,now){
  const seen=new Set(),history=[];
  for(const draft of array(recent)){
    const id=draft?.workId;
    if(!array(draft?.structured?.shots).length||draft===now||draft.stale||draft.failed||draft.demo)continue;
    if(id&&(id===itemId||id===now?.workId))continue;
    if(seen.has(draft))continue;
    seen.add(draft);
    history.push({...draft.structured,owner:id||draft});
  }
  return history;
}

export function creativeHistory(recent,itemId){
  const avoid=new Set(),counts=new Map(),body=new Map();
  for(const script of prior(recent,itemId)){
    for(const shot of script.shots.slice(1)){
      const opening=tokens(voice(shot?.voiceover)).join(' ')+' ';
      const label=prefixes.find(([start])=>opening.startsWith(start))?.[1];
      if(label)body.set(label,(body.get(label)||0)+1);
    }
    const lines=[script.shots[0]?.voiceover,...array(script.hook_ab_variants).map(v=>v?.hook_line),
      ...script.shots.slice(1).map(s=>s?.voiceover)];
    for(const line of lines){
      const beginning=tokens(voice(line)).join(' ')+' ';
      const entry=prefixes.find(([start])=>beginning.startsWith(start));
      if(entry)avoid.add(entry[1]);
    }
    const path=[];
    for(const shot of script.shots){
      const visual=picture(shot?.visual);
      const action=actions.find(([,re])=>re.test(visual))?.[0];
      if(action&&path.at(-1)!==action)path.push(action);
    }
    const used=new Set();
    for(let i=0;i<path.length-1;i++){
      used.add(path.slice(i,i+2).join(' → '));
      if(i+2<path.length)used.add(path.slice(i,i+3).join(' → '));
    }
    for(const p of used){if(!counts.has(p))counts.set(p,new Set());counts.get(p).add(script.owner)}
  }
  const paths=[...counts].map(([k,v])=>[k,v.size]).filter(([,n])=>n>=2).sort(([a,m],[b,n])=>n-m||b.length-a.length);
  const patterns=[];
  for(const [p] of paths)if(!patterns.some(long=>long.includes(p)))patterns.push(p);
  const priority=[...body].sort((a,b)=>b[1]-a[1]).map(([key])=>key);
  return {avoid:[...new Set([...priority,...avoid])].slice(0,18),patterns:patterns.slice(0,4)};
}

function phrase(value,visual){
  const words=tokens(value);
  const chinese=/\p{Script=Han}/u.test(value);
  if(words.length<(chinese?4:(visual?3:2)))return null;
  const pairs=new Set(words.slice(1).map((word,i)=>words[i]+' '+word));
  return {line:words.join(' '),length:words.length,pairs};
}

// Compare ordered word pairs (adjacent characters in Chinese), not isolated
// keywords. Require at least three shared pairs and coverage of both lines.
function near(a,b){
  const size=Math.max(a.pairs.size,b.pairs.size);
  if(Math.min(a.length,b.length)<5||Math.min(a.length,b.length)<.7*Math.max(a.length,b.length))return false;
  let overlap=0;
  for(const p of a.pairs)if(b.pairs.has(p))overlap++;
  return overlap>=3&&overlap>=.6*size;
}

function cuts(s){
  const shots=array(s?.shots);
  return {spoken:shots.map(row=>phrase(voice(row?.voiceover),false)).filter(Boolean),
    visuals:shots.map(row=>phrase(picture(row?.visual),true)).filter(Boolean)};
}

export function repeatedCreative(draft,recent,itemId){
  const current=cuts(draft?.structured);
  const exact=new Set(),similar=new Set(),visual=new Set();
  let sequence=false;
  for(const previous of prior(recent,itemId,draft)){
    const old=cuts(previous),nowLines=new Set(),oldLines=new Set();
    for(const [i,line] of current.spoken.entries()){
      for(const other of old.spoken){
        if(line.line===other.line)exact.add(i);
        else if(near(line,other))similar.add(i);
        else continue;
        nowLines.add(line.line);
        oldLines.add(other.line);
      }
    }
    if(nowLines.size>=2&&oldLines.size>=2)sequence=true;
    for(const [i,shot] of current.visuals.entries()){
      if(old.visuals.some(other=>shot.line===other.line||near(shot,other)))visual.add(i);
    }
  }
  for(const i of exact)similar.delete(i);
  return {exact:exact.size,similar:similar.size,visual:visual.size,sequence};
}
