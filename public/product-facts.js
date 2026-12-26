// Seller statements, sample observations and research excerpts retain their
// provenance. Only explicit, sourced sample notes can support a test claim.
const clean=v=>typeof v==='string'?v.trim():'';
const array=v=>Array.isArray(v)?v:[];
const norm=v=>clean(v).normalize('NFKC').toLowerCase().replace(/[’′]/g,"'").replace(/[”″]/g,'"').replace(/\s+/g,' ');
const key=v=>norm(v).replace(/[^\p{L}\p{N}]/gu,'');
const labels={seller:'卖家标注',measured:'样品实测',rejected:'已否定'};
const uncertain=/[?？]|待(?:核|测|验证)|不(?:承诺|保证|宣称|确定)|未(?:验证|实测|核实)|是否|能否|有争议|待确认|未经|不应|无法确认|不可宣称|冲突|unverified|conflict|not tested|not verified|no proof|do not claim|check (?:if|whether)|verify whether/i;
const claim=v=>!uncertain.test(v);

function evidence(item){
  const rows=[];
  function add(kind,label,value,source=''){
    const text=clean(value);
    if(text&&!rows.some(x=>x.kind===kind&&x.text===text&&x.source===source))rows.push({kind,label,text,source});
  }
  add('title','商品名',item.title);
  const lines=clean(item.brief).split(/\n|(?<=[。；;])\s*(?=(?:商品资料|商品说明|说明节选|用户反馈|资料|卖家标注|卖家说明|商品标题|规格|描述|标题|详情|说明)[:：])/);
  for(const line of lines){
    if(/^(?:本店商品|本品评论|同类评论|同类自述|本品行为|买家行为|视频行为|评论原文)[:：]/.test(line.trim()))continue;
    const m=line.trim().match(/^(商品资料|商品说明|说明节选|用户反馈|用户评论|买家评论|参考链接|资料|卖家标注|卖家说明|商品标题|规格|描述|标题|详情|说明|商品页|商品链接)[:：]\s*(.+)$/);
    if(m){
      const research=/反馈|评论|参考/.test(m[1]);
      const seller=!research&&(/卖家/.test(m[1])||/卖家标注|店铺商品表/.test(item.brief));
      add(research?'research':seller?'seller':'brief',seller&&!/卖家/.test(m[1])?'卖家标注 · '+m[1]:m[1],m[2]);
    }
    else if(!/新品[:：]|调研|脚本|口播|分镜|只改首句/.test(line))add('brief','提交资料',line);
  }
  for(const n of array(item.factNotes)){
    if(!Object.hasOwn(labels,n?.kind)||!clean(n?.source))continue;
    add(n.kind,labels[n.kind]+' · '+n.source,n.claim,n.source);
  }
  for(const p of array(item.research?.structured?.pains)){
    if(!p?.source_is_search&&clean(p?.source_url))add('research','调研原话 · '+p.source_url,p.quote_original);
  }
  return rows;
}

function scriptLines(script){
  const lines=[];
  const add=(name,value)=>{
    const text=clean(value);
    if(text)lines.push({name,text});
  };
  array(script.shots).forEach((s,i)=>{
    const id='第 '+(i+1)+' 镜';
    add(id+'口播',s?.voiceover);
    add(id+'画面',s?.visual);
    for(const field of ['subtitle','caption','on_screen_text','overlay_text'])add(id+'字幕',s?.[field]);
    add(id+'结果',s?.visible_result);
  });
  if(!lines.some(l=>l.text===script.hook_line))add('A 句',script.hook_line);
  array(script.hook_ab_variants).forEach((v,i)=>add(i?'备选首句 '+(i+1):'B 句',v?.hook_line));
  if(!lines.some(l=>l.text===script.cta_line))add('结尾',script.cta_line);
  return lines;
}

function bedLengths(rows){
  const sizes=[];
  for(const row of rows){
    const text=norm(row.text);
    for(const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(?:ft\b|feet\b|英尺|')\s*(?:(\d+(?:\.\d+)?)\s*(?:in(?:ches)?\b|英寸|")?)?/g)){
      if(!/(?:\bbed\b|货箱|车斗)/.test(text.slice(Math.max(0,m.index-20),m.index+m[0].length+24)))continue;
      sizes.push({row,raw:m[0].trim(),inches:Math.round((Number(m[1])*12+Number(m[2]||0))*1000)/1000});
    }
  }
  return sizes;
}

const motorless=/motorless|(?:without|no|excluding)\s+(?:a\s+)?motor|motor\s+(?:is\s+)?not included|无电机|不(?:含|带|包括|配)电机/i;
const redBulb=/(?:red (?:tail[ -]?light |tail lamp )?bulbs?.{0,22}(?:not included|sold separately|separate purchase)|(?:without|no|excludes?) red (?:tail[ -]?light )?bulbs?|(?:红色?|红光)(?:尾灯|尾)?灯?泡.{0,10}(?:不含|不包括|另购)|不含红色?(?:尾灯|尾)?灯?泡)/i;
const allBulbs=/(?:\b(?:no|without|excludes?) (?:any )?bulbs?\b|\bbulbs? (?:are |is )?(?:not included|sold separately|separate\b|excluded|not provided)|\b(?:lights?|housings?) (?:arrive|come)(?:s)? empty\b|不含(?:任何|所有|全部)?灯泡|(?:所有|全部)?灯泡(?:均|都)?(?:不含|另购|不包含))/i;
const effects=[
  [/\b(?:easy[- ](?:to install|install(?:ation)?)|installs? in minutes)\b|安装简单|即装即用/i,'易安装'],
  [/fuel[- ]sav|sav(?:e|es|ing) (?:you )?(?:gas|fuel)|improv\w* (?:gas mileage|fuel economy)|省油|节油|降低油耗/i,'节油'],
  [/waterproof|keeps? .{0,18}dry|prevents? leaks?|防水|不漏水/i,'防水'],
  [/improv\w* (?:airflow|cooling|visibility|performance)|boosts? .{0,14}(?:airflow|cooling|performance)|(?:提升|改善)(?:散热|气流|视野|性能)|隔热/i,'性能提升'],
  [/\bfits? (?:all|every|any)\b|universal fit|guaranteed fit|通用适配|适配所有|百分百适配/i,'通用适配'],
  [/\b(?:holds?|supports?|capacity of|rated for)\s*(?:up to )?\d+\s*(?:lb|pound|kg)|承重.{0,8}\d/i,'承重']
];

export function factReview(item={},script={}){
  const rows=evidence(item||{}),lines=scriptLines(script||{});
  const sources=rows.map(({label,text})=>({label,text}));
  const facts=rows.filter(r=>r.kind!=='research'&&r.kind!=='rejected');
  const measured=facts.filter(r=>r.kind==='measured');
  const flags=[],rules=new Set();
  const add=(level,message,row,quote=row?.text||'')=>{
    if(!flags.some(f=>f.message===message))flags.push({level,message,source:row?.label||'未提供对应证据',quote});
  };
  const find=re=>facts.find(r=>re.test(r.text));
  const stated=re=>lines.find(l=>claim(l.text)&&re.test(l.text));
  const present=re=>lines.some(l=>re.test(l.text));
  const sizes=bedLengths(facts);
  const first=sizes[0],other=sizes.find(s=>s.row!==first.row&&s.inches!==first.inches);
  if(other){
    const diff=first.raw+' 与 '+other.raw+' 的货箱长度不一致';
    rules.add(diff+'，不要选用其中一个。请提示核实货箱长度。');
    const used=stated(/\d+(?:\.\d+)?\s*(?:ft\b|feet\b|英尺|['′’]\s*\d+)/i);
    add(used?'block':'ask',(used?used.name+'采用了有争议的尺寸。':'')+diff+'，请核对原表或实测。',
      {label:first.row.label+' / '+other.row.label},first.raw+' / '+other.raw);
  }
  function condition(row,rule,ok,contradiction){
    if(!row)return;
    rules.add(rule);
    if(contradiction)add('block',contradiction.name+'与资料不符。'+rule,row);
    else if(lines.length&&!ok)add('ask','遗漏适用条件。'+rule,row);
  }
  function excludedPart(name,missing,included,rule,broad){
    const no=find(missing);
    if(!no)return;
    const saysYes=l=>claim(l.text)&&!missing.test(l.text)&&included.test(l.text);
    const yes=facts.find(saysYes);
    const contradiction=lines.find(l=>saysYes(l)||(broad&&claim(l.text)&&!missing.test(l.text)&&broad.test(l.text)));
    if(!yes)return condition(no,rule,present(missing),contradiction);
    const message=name+'是否随附的记录冲突，请先核对同款包装清单。';
    rules.add(message);
    const used=contradiction||stated(missing);
    add(used?'block':'ask',(used?used.name+'引用争议资料。':'')+message,{label:no.label+' / '+yes.label},no.text+' / '+yes.text);
  }
  excludedPart('红色尾灯泡',redBulb,/includes? (?:the )?red .{0,16}bulb|red .{0,16}bulb (?:is )?included|含红色尾灯泡/i,
    '仅确认红色尾灯泡须另购，不能扩大为全部灯泡。',allBulbs);
  excludedPart('电机',motorless,/includes? (?:a |the )?motor|with (?:a |the )?motor\b|motor (?:is )?included|自带电机|含电机/i,
    '明确说明不含电机。');
  condition(find(/US domestic vehicles only|US[- ]spec (?:models )?only|仅(?:适用|限)美规/i),'保留仅适用于美规车型的限制。',present(/US[- ](?:domestic|spec|models)|美规|美国本土/i));
  const drive=/(?:\b4[x×]4\b|\b4wd\b|四驱)/i;
  condition(find(drive),'请标明商品资料所列的四驱车型，其他驱动形式待核对。',present(drive));
  const exclusion=/(?:not (?:compatible with|fit|for)|不适配|不适用(?:于)?)\s*([^,.;，。；\n]{2,46})/i;
  for(const row of facts){
    const omitted=row.text.match(exclusion)?.[1]?.trim();
    if(!omitted)continue;
    const subject=omitted.toLowerCase().replace(/s$/,'');
    const matches=l=>norm(l.text).includes(subject)||(/coupe/.test(subject)&&/coupe|双门|两门|2门/i.test(l.text));
    const negative=l=>/not\b|except|exclude|won't|doesn.t|不适|不含|除外|排除/i.test(l.text);
    const mentions=lines.some(l=>matches(l)&&negative(l));
    const excludedYear=subject.match(/\b(?:19|20)\d\d\b/)?.[0];
    const broadYear=excludedYear&&!mentions&&lines.find(l=>{
      if(!claim(l.text)||negative(l)||!/(?:fits?|compatible|适配|适用)/i.test(l.text))return false;
      const range=l.text.match(/\b((?:19|20)\d\d)\s*(?:to|through|[-–—至到])\s*((?:19|20)\d\d)\b/i);
      return range&&range[1]<=excludedYear&&range[2]>=excludedYear;
    });
    condition(row,'明确排除 '+omitted+'。',mentions,broadYear||
      lines.find(l=>claim(l.text)&&matches(l)&&!negative(l)&&/fits?|compatible|适配|适用/i.test(l.text)));
  }
  for(const n of rows.filter(x=>x.source)){
    rules.add(n.label.split(' · ')[0]+'「'+n.text.slice(0,78)+'」'+(n.kind==='rejected'?'，禁止作为卖点。':'。'));
    if(n.kind!=='rejected')continue;
    const line=lines.find(l=>claim(l.text)&&key(n.text)&&key(l.text).includes(key(n.text)));
    if(line)add('block',line.name+'使用已否定的说法，请撤下并核对。',n);
    if(measured.some(r=>key(r.text)===key(n.text)))add('ask','同一说法既有实测又被否定，请核对样品、条件和记录日期。',n);
  }
  const ease=stated(/\b(?:one (?:simple|easy) (?:step|movement|move)|effortless(?:ly)?|in seconds|perfect fit)\b|一步轻松|轻松一步|完美适配/i);
  if(ease&&!measured.some(x=>key(x.text)===key(ease.text)))add('ask',ease.name+'含有操作难度或适配程度的判断。请改成可观察步骤，或核实同款样品。',null,ease.text);
  for(const [pattern,topic] of effects){
    if(topic==='易安装'&&!find(pattern))continue;
    const row=find(pattern);
    if(row&&!measured.some(m=>pattern.test(m.text)))rules.add(topic+'仅有标注，勿承诺实际效果。');
    const line=lines.find(l=>claim(l.text)&&pattern.test(l.text)
      &&!(row&&/(?:seller|listing|advertised|卖家|商家|标注|标称)/i.test(l.text))
      &&!measured.some(m=>key(m.text)===key(l.text)));
    if(line)add('block',line.name+'承诺'+topic+'，缺少对应实测。请改为核对动作或补证。',row,row?.text||line.text);
  }
  const tested=lines.find(l=>claim(l.text)&&/实测(?:证明|确认|通过|显示)|已经验证|亲测|we tested|tested and proven|verified by us/i.test(l.text)
    &&!measured.some(m=>key(m.text)===key(l.text)));
  if(tested)add(measured.length?'ask':'block',tested.name+'声称已实测，请核对本句对应的样品测试记录。',null,tested.text);
  const guide=['商品参数仅作卖家资料，未实测时数字留给核对动作，不作承诺。调研不能证明效果。',...rules].join(' ').slice(0,700);
  return {sources,flags,guide};
}

// Wording links are only a way to locate a passage. A partial overlap is never a verified fact.
export function sourceLinks(sources,script){
  const terms=t=>norm(t).match(/[a-z0-9]+(?:[-.][a-z0-9]+)*|[\u4e00-\u9fff]{2,}/g)||[];
  const passages=sources.map(s=>({...s,words:terms(s.text)}));
  return scriptLines(script).filter(l=>!/画面|结果|字幕/.test(l.name)).map(line=>{
    const words=terms(line.text);
    let best;
    for(const p of passages){
      let overlap='';
      for(let i=0;i<words.length;i++){
        for(let j=0;j<p.words.length;j++){
          if(p.words[j]!==words[i])continue;
          let n=1;
          while(i+n<words.length&&words[i+n]===p.words[j+n])n++;
          const match=words.slice(i,i+n).join(' ');
          if(match.length>overlap.length&&((n>=2&&match.length>=7)||(/\d/.test(match)&&match.length>=4)||(/[\u4e00-\u9fff]/.test(match)&&match.length>=4)))overlap=match;
        }
      }
      if(overlap&&(!best||best.match.length<overlap.length))best={match:overlap,label:p.label,text:p.text};
    }
    return {at:line.name,line:line.text,match:best};
  });
}
