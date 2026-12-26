import {factReview} from './product-facts.js';

const clean=v=>typeof v==='string'?v.trim():'';
const key=v=>clean(v).normalize('NFKC').toLowerCase().replace(/[’′]/g,"'").replace(/[”″]/g,'"')
  .replace(/\s+/g,' ').replace(/[。.！!]+$/,'').trim();
const unknown=/[?？]|待确认|待核|传闻|据说|可能|未经证实|\b(?:unconfirmed|unknown|possibly|unsure)\b/i;

export function sourceRows(item){
  // Do not let a title, an instruction or a quoted review establish a spec.
  const {sources}=factReview({...item,title:'',research:null,factNotes:[]});
  const rows=sources.filter(s=>/^(?:卖家|商品资料|商品说明|商品标题|商品页|说明节选|规格|资料$)/.test(s.label))
    .map(s=>({kind:'seller',text:s.text,source:s.label}));
  for(const n of Array.isArray(item.factNotes)?item.factNotes:[]){
    if(!['seller','measured','rejected'].includes(n?.kind)||!clean(n.claim)||!clean(n.source))continue;
    rows.push({kind:n.kind,text:clean(n.claim),source:clean(n.source)});
  }
  return rows;
}

// Keep the object of an exclusion intact (e.g. "red tail light bulb").
// A partial match must never turn an accessory restriction into a general one.
function limitations(text){
  const out=[];
  const capture=(re,render=m=>m[0],positive=false)=>{
    for(const m of text.matchAll(re)){
      if(positive&&/(?:not (?:for|compatible with)|does not fit|incompatible with|except|excluding|不适配|不适用于)[^,.;。，；()（）\n]*$/i.test(text.slice(0,m.index)))continue;
      const value=render(m);
      if(value)out.push({text:value,quote:m[0].trim()});
    }
  };
  capture(/(?:\b(?:not compatible with|does not fit|doesn't fit|not for|incompatible with)|不适配|不适用于)\s*([^,.;。，；()（）\n]+)/gi,
    m=>/^不/.test(m[0])?m[0]:'Not for '+m[1].trim());
  capture(/\b(?:except|excluding)\s+[^,.;。，；()（）\n]+/gi);
  capture(/\b(?:US|USA|U\.S\.|UK|EU|Canada|Canadian|Japan|Japanese|Australia|Australian|North America)(?:[- ](?:domestic|spec|market|vehicles?|models?|versions?|plugs?)){0,3} only\b/gi);
  capture(/(?:不含|不附送|不包含|不提供)(?!电机|红色尾灯泡)[^,.;，。；()（）\n]{1,22}/g);
  capture(/仅(?:适用于|限|适配)?美规(?:车(?:型)?)?/g,()=> 'US-spec models only');
  capture(/\b(?:4[x×][24]|[24]WD|AWD|FWD|RWD)\b/gi,undefined,true);
  capture(/四驱|四轮驱动/g,()=> '4WD',true);
  capture(/\b(?:motorless|without (?:a |the )?motor|no motor(?: included)?|motor (?:is )?not included)\b|无电机|不(?:含|带|配|包括)电机/gi,()=> 'Motor not included');
  capture(/(?:不含红色尾灯泡|红色尾灯泡(?:需另购|不含|不包括在内))/g,()=> 'Red tail light bulb not included');
  capture(/\b(\d+(?:\.\d+)?\s*(?:"|″|[- ]?inch(?:es)?|mm|cm)\s*(?:receiver|socket|connector|mount|thread|port|adapter))\b/gi,
    m=>'Check for a '+m[1],true);
  for(const raw of text.split(/[,.，;；。:：\n（）()]/)){
    const part=raw.trim();
    if(/^(?:motor (?:is )?not included|no motor|without (?:a |the )?motor)\b/i.test(part))continue;
    if(/^(?:[\w-]+\s+){1,8}(?:(?:is |are )?not included|(?:is |are )?sold separately|must be purchased separately)\b/i.test(part)){
      out.push({quote:part,text:part.replace(/\s+and must be purchased separately$/i,'')});
    }else if(!out.some(l=>part.includes(l.quote))&&/^(?:no [\w -]+ included|without [\w -]+|[\w -]+ (?:use|models?|versions?|devices?|adults|children) only|adults only)$/i.test(part)){
      out.push({quote:part,text:part});
    }
  }
  return out;
}

const quantities=/\d+(?:\.\d+)?(?:\s*(?:-|–|—|~|to|至)\s*\d+(?:\.\d+)?)?\s*(?:(?:ft\b|feet\b|英尺|['’′])(?:\s*\d+(?:\.\d+)?\s*(?:["”″]|inch(?:es)?\b|英寸)?)?|["”″]|%|(?:inches|inch|in|lbs?|pounds?|kg|g|cm|mm|ml|liters?|oz|watts?|w|volts?|v|hours?|minutes?|seconds?|mah)\b|英寸|公斤|千克|磅|厘米|毫米|毫升|瓦|小时|分钟|秒)/gi;
const effect=/\b(?:weatherproof|waterproof|rain protection|fuel[- ]saving|easy[- ](?:install(?:ation)?|to install)|airflow aid|universal fit|perfect fit|guaranteed fit|leakproof|non[- ]slip|scratch[- ]proof|saves? (?:fuel|energy)|improves? (?:airflow|visibility|performance)|noise cancel(?:ing|lation)|antibacterial)\b|防水|省油|节油|易安装|通用适配|抗菌|防滑|防漏|隔热|降噪/gi;
function bedSize(v){
  const m=key(v).match(/^(\d+(?:\.\d+)?)\s*(ft|feet|英尺|'|"|inch(?:es)?|英寸)\s*(\d+(?:\.\d+)?)?/);
  if(!m)return null;
  return Math.round((Number(m[1])*(/^(?:ft|feet|英尺|')$/.test(m[2])?12:1)+Number(m[3]||0))*1000);
}

export function sourceBoundaries(item={}){
  const rows=sourceRows(item||{});
  const required=[],withheld=[],measured=[];
  const rejected=rows.filter(r=>r.kind==='rejected');
  const denied=text=>rejected.some(r=>key(r.text)&&key(text).includes(key(r.text)));
  function hold(row,reason,quote=row.text){
    if(!withheld.some(w=>w.source===row.source&&w.quote===quote))withheld.push({reason,quote,source:row.source});
  }
  for(const row of rejected)hold(row,'已否定，不得作为卖点');
  const active=rows.filter(r=>r.kind!=='rejected'&&!unknown.test(r.text));
  const observations=active.filter(r=>r.kind==='measured'&&!denied(r.text));
  const values=active.flatMap(row=>Array.from(row.text.matchAll(quantities),m=>{
    const nearby=row.text.slice(Math.max(0,m.index-18),m.index+m[0].length+20);
    return {row,quote:m[0],bed:/\bbed\b|车斗|货箱/i.test(nearby)?bedSize(m[0]):null};
  }));
  const beds=values.filter(v=>v.bed!==null);
  const conflict=new Set(beds.map(v=>v.bed)).size>1;
  const disputed=new Set();
  if(conflict)for(const {row,quote} of beds){
    hold(row,'货箱长度存在冲突，需核对后再写',quote);
    disputed.add(row);
  }
  const limits=[];
  for(const row of active){
    if(row.kind!=='seller')continue;
    for(const result of limitations(row.text)){
      if(denied(result.quote)||denied(result.text))continue;
      limits.push({...result,source:row.source});
    }
  }
  for(const limit of limits){
    const accessory=limit.text.match(/^(.*?) (?:is |are )?(?:not included|sold separately)$/i)?.[1];
    if(accessory){
      const name=key(accessory).replace(/^the /,'');
      const opposite=active.filter(r=>{
        const value=key(r.text);
        if(value.includes('no '+name)||value.includes('does not include '+name))return false;
        return value.includes(name+' included')||value.includes(name+' is included')||value.includes(name+' are included')
          ||value.includes('includes '+name)||value.includes('with a '+name)||value.includes('自带电机')&&name==='motor';
      });
      if(opposite.length){
        hold(limit,'是否随附的资料冲突，先核对包装',limit.quote);
        for(const r of opposite){disputed.add(r);hold(r,'是否随附的资料冲突，先核对包装');}
        continue;
      }
    }
    if(!required.some(r=>key(r.text)===key(limit.text)))required.push(limit);
  }
  for(const r of observations){
    if(!disputed.has(r))measured.push({text:r.text,source:r.source});
  }
  const proven=quote=>measured.some(m=>key(m.text)===key(quote));
  for(const {row,quote} of values){
    if(row.kind!=='seller'||proven(row.text)||required.some(r=>r.source===row.source&&r.quote.includes(quote)))continue;
    const range=/\d\s*(?:[-–—~]|to|至)\s*\d/.test(quote);
    hold(row,range?'范围的含义和实测条件待核实':'卖家数值未经实测，勿承诺结果',quote);
  }
  for(const row of active){
    if(row.kind!=='seller'||proven(row.text))continue;
    for(const m of row.text.matchAll(effect)){
      if(!proven(m[0]))hold(row,'卖家功效未经实测，勿转成承诺',m[0]);
    }
  }
  return {required,withheld,measured};
}
