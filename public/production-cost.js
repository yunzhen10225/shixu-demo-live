const labels={review:'审核',shoot:'拍摄',edit:'剪辑',rework:'返工',rate:'时薪',fees:'支出',units:'成片'};
const times=['review','shoot','edit','rework'];
const byLabel=new Map(Object.entries(labels).map(([key,label])=>[label,key]));
const example='请输入成本，例如“成本：审核10 拍摄20 剪辑15 返工5 时薪60 支出2 成片1”。';

export function normalizeCosts(input){
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error(example);
  const out={};
  for(const [key,value] of Object.entries(input)){
    if(!Object.hasOwn(labels,key))throw Error('请只填写审核、拍摄、剪辑、返工、时薪、支出和成片。');
    const raw=typeof value==='string'?value.trim():value;
    if(raw==null||raw==='')continue;
    const n=typeof raw==='number'?raw:typeof raw==='string'&&/^\d+(?:\.\d+)?$/.test(raw)?Number(raw):NaN;
    if(!Number.isFinite(n)||n<0||n>Number.MAX_SAFE_INTEGER)throw Error(labels[key]+'请填有效的非负数字。');
    if(key==='units'&&!Number.isSafeInteger(n))throw Error('成片数量请填非负整数。');
    out[key]=n;
  }
  if(!Object.keys(out).length)throw Error(example);
  return out;
}

export function parseCosts(text){
  if(typeof text!=='string'||!/^成本\s*[:：]/u.test(text.trim()))throw Error(example);
  const body=text.trim().replace(/^成本\s*[:：]\s*/u,'');
  const fields={};
  const token=/([\u4e00-\u9fff]+)\s*[:：=]?\s*(\d+(?:\.\d+)?)/uy;
  const separator=/[\s,，、;；]*/uy;
  let cursor=0;
  while(cursor<body.length){
    token.lastIndex=cursor;
    const match=token.exec(body);
    if(!match||!byLabel.has(match[1]))throw Error(example);
    const key=byLabel.get(match[1]);
    if(Object.hasOwn(fields,key))throw Error(match[1]+'重复，请填写本版累计数值一次。');
    fields[key]=match[2];
    separator.lastIndex=token.lastIndex;
    separator.exec(body);
    cursor=separator.lastIndex;
  }
  return normalizeCosts(fields);
}

function modelUsage(events){
  const calls=new Map();
  for(const event of events){
    const id=event.usage?.id||event.receipt;
    if(!id&&!event.usage&&!event.model&&event.tokens==null)continue;
    const tokens=event.usage?.tokens??event.tokens;
    const key=id||Symbol();
    if(Number.isSafeInteger(tokens)&&tokens>=0)calls.set(key,tokens);
    else if(!calls.has(key))calls.set(key,null);
  }
  return {calls:calls.size,tokens:sum([...calls.values()])};
}

const sum=values=>values.length&&values.every(Number.isFinite)?values.reduce((a,b)=>a+b,0):null;
const yuan=n=>n==null?null:Math.round((n+Number.EPSILON)*100)/100;

// Each correction replaces the entire version. Missing figures must not be
// copied from earlier submissions, even when they previously had a value.
export function costSummary(item){
  const drafts=item.drafts||[],versions=drafts.length;
  const shots=drafts.at(-1)?.structured?.shots;
  const {calls,tokens}=modelUsage(item.events||[]);
  const latest=new Map();
  for(const entry of item.costs||[]){
    if(!Number.isSafeInteger(entry.version)||entry.version<1||entry.version>versions)continue;
    latest.set(entry.version,entry);
  }
  const rows=drafts.map((_,i)=>latest.get(i+1));
  const entries=rows.filter(Boolean);
  const missing=[];
  if(calls&&tokens==null)missing.push('部分模型用量未返回');
  const duration=row=>sum(times.map(k=>row?.[k]));
  const wages=rows.map((row,i)=>{
    const m=duration(row);
    const prefix='第 '+(i+1)+' 版';
    if(!row)missing.push(prefix+'未录入成本');
    else{
      const absent=Object.keys(labels).filter(k=>!(k==='rate'&&m===0)&&!Number.isFinite(row[k]));
      if(absent.length)missing.push(prefix+'缺少'+absent.map(k=>labels[k]).join('、'));
    }
    if(m===0)return 0;
    return m!=null&&Number.isFinite(row.rate)?m*row.rate/60:null;
  });
  const amounts=Object.fromEntries([...times,'fees','units'].map(k=>[k,sum(rows.map(row=>row?.[k]))]));
  const minutes=sum(rows.map(duration)),labor=sum(wages),total=sum([labor,amounts.fees]);
  const perUnit=total!=null&&amounts.units>0?yuan(total/amounts.units):null;
  return {tokens,calls,shots:Array.isArray(shots)?shots.length:null,versions,...amounts,
    minutes,fees:yuan(amounts.fees),labor:yuan(labor),total:yuan(total),perUnit,missing,entries};
}
