import {normalizeCosts,parseCosts} from './production-cost.js';
export const sourceKinds={seller:'卖家标注',measured:'样品实测',rejected:'已否定'};
export const costLabels={review:'审核',shoot:'拍摄',edit:'剪辑',rework:'返工',rate:'时薪',fees:'支出',units:'成片'};
export const costExample='成本：审核10 拍摄20 剪辑15 返工5 时薪60 支出2 成片1';
export const lastRecord=item=>item?.recordId||'';
export function cleanFact(note){
  const claim=typeof note?.claim==='string'?note.claim.trim():'';
  const source=typeof note?.source==='string'?note.source.trim():'';
  if(typeof note?.kind!=='string'||!Object.hasOwn(sourceKinds,note.kind)||!claim||!source||claim.length>240||source.length>200)
    throw Error('请分别写明事实（240 字内）和对应来源（200 字内）。');
  return {kind:note.kind,claim,source};
}
export function readRecord(text){
  const cost=text.match(/^(?:第\s*(\d+)\s*版)?(成本\s*[:：][\s\S]*)$/);
  if(cost)return {action:'cost',target:cost[1]?Number(cost[1]):undefined,value:parseCosts(cost[2])};
  if(text==='撤回证据')return {action:'undoFact'};
  const m=text.match(/^(实测|样品实测|标注|卖家标注|否定|已否定)\s*[:：]([^|｜]+)[｜|](.+)$/s);
  if(!m)throw Error('按「标注：事实｜来源」填写，可用实测、标注或否定。');
  return {action:'fact',value:cleanFact({claim:m[2],source:m[3],kind:m[1].endsWith('实测')?'measured':m[1].endsWith('标注')?'seller':'rejected'})};
}
export function costLine(values){
  return Object.keys(costLabels).filter(k=>values[k]!=null).map(k=>costLabels[k]+values[k]).join(' ');
}
export function formatSummary(c){
  const amount=n=>'¥'+n.toFixed(2);
  const known=[c.minutes!=null?c.minutes+' 分钟':'',c.total!=null?'合计 '+amount(c.total):'',c.units!=null?'验收 '+c.units+' 条':''].filter(Boolean);
  return [...known,c.perUnit!=null?'每条 '+amount(c.perUnit):c.units===0?'尚无合格成片':'单条成本待补'].join(' · ');
}
export function saveRecord(item,input,meta){
  const {action,value}=input;
  if(action==='cost'){
    const version=input.target??input.version;
    if(!Number.isSafeInteger(version)||version<1||version>item.drafts.length)throw Error('没有这个版本，请确认版号。');
    const last=item.costs?.findLast(x=>x.version===version);
    const fields=normalizeCosts(value);
    const existing=Object.fromEntries(Object.keys(costLabels).filter(k=>last?.[k]!=null).map(k=>[k,last[k]]));
    const entry={...meta,version,...existing,...fields};
    (item.costs??=[]).push(entry);
    return {version,label:'登记制作成本',detail:costLine(entry)};
  }
  const version=input.version;
  if(action==='fact'){
    const n=cleanFact(value);
    (item.factNotes??=[]).push({...meta,...n,version});
    return {version,label:'补充商品证据 · '+sourceKinds[n.kind],detail:n.claim+'（'+n.source+'）'};
  }
  const prev=item.factNotes?.at(-1);
  if(action!=='undoFact'||!prev)throw Error('没有可撤回的证据。');
  item.factNotes=item.factNotes.slice(0,-1);
  return {version,label:'撤回上条证据',detail:prev.claim+'（'+prev.source+'）'};
}
