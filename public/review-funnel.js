import {sourceGroup} from './review-samples.js';

const count = n => Number.isSafeInteger(n) && n >= 0;
function ratio(items,top,bottom) {
  // Both sides of a rate must come from the same set of complete rows.
  const pairs = items.filter(x => count(x[top]) && count(x[bottom]) && x[bottom]>0);
  const sum = field => pairs.reduce((n,row)=>n+row[field],0);
  const a = sum(top), b = sum(bottom);
  return {n:pairs.length,top:a,bottom:b,value:b ? a/b*100 : null};
}
export function funnel(items) {
  function measure(list) {
    const total = field => {
      const rows=list.filter(x=>count(x[field]));
      return {n:rows.length,value:rows.length ? rows.reduce((a,x)=>a+x[field],0) : null};
    };
    return {n:list.length,views:total('views'),clicks:total('product_clicks'),orders:total('orders'),
      ctr:ratio(list,'product_clicks','views'),conversion:ratio(list,'orders','product_clicks')};
  }
  const groups = new Map();
  for (const row of items) {
    const source=sourceGroup(row);
    const name=source==='organic'?'自然流量':source==='paid'?'付费流量':row.traffic_source || '其他来源';
    if (!groups.has(name)) groups.set(name,[]);
    groups.get(name).push(row);
  }
  return {...measure(items),sources:[...groups].map(([name,list])=>({name,...measure(list)}))};
}

export function needsAttention(row) {
  return ['unlinked','due','check','conflict'].includes(row.kind);
}
export function reviewCounts(rows) {
  const real=rows.filter(r=>r.kind!=='demo');
  return {total:real.length,attention:real.filter(needsAttention).length,
    waiting:real.filter(r=>r.kind==='waiting').length,eligible:real.filter(r=>r.kind==='eligible').length};
}
