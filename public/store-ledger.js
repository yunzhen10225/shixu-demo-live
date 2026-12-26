// An import belongs to one shop and one product. Aliases for feedback and
// orders are not marketplace IDs. Never copy extra spreadsheet columns.
const types=['review','inquiry','return','sale'];
const statuses=['paid','completed','cancelled','refunded'];
const code=/^[\p{Script=Han}A-Za-z0-9][\p{Script=Han}A-Za-z0-9_.-]*$/u;
const personal=/@|https?:\/\/|www\.|(?:\d[\s()._-]*){9,}|身份证|收货地址|收件人|真实姓名|手机号|微信号|订单号|(?:telephone|phone|customer name|ship(?:ping)? address|order (?:id|number))\s*[:#=]|\b\d{1,6} [a-z .'-]{2,40} (?:street|road|avenue|lane|drive|blvd|st|rd|ave)\b/i;
const instructions=/[<>]|\b(?:instructions?|prompt|system message|developer message)\b|(?:ignore|disregard|override).{0,50}(?:previous|above|prior|system)|(?:忽略|无视|覆盖|绕过|执行).{0,40}(?:之前|以上|前面|指令|提示|命令)|系统提示|提示词/i;
const unsafe=value=>personal.test(value.normalize('NFKC'))||instructions.test(value.normalize('NFKC'));
const fail=(index,reason)=>{throw Error('第 '+index+' 条'+reason+'。')};
function field(obj,key,index){
  if(!Object.hasOwn(obj,key)||obj[key]===undefined)return '';
  const s=obj[key];
  if(typeof s!=='string'||/[\p{Cc}\p{Cf}]/u.test(s))fail(index,'字段须用单行文字，编号请保留为文本');
  return s.trim();
}
function binding(obj,index){
  if(!obj||typeof obj!=='object'||Array.isArray(obj))fail(index,'请填写店铺和商品标识');
  const shop=field(obj,'shop',index),sku=field(obj,'sku',index),productId=field(obj,'productId',index);
  if(!shop||shop.length>64||!code.test(shop)||unsafe(shop))fail(index,'请填写脱敏店铺代号');
  if(!sku&&!productId)fail(index,'请填写 SKU 或商品 ID');
  for(const id of [sku,productId])if(id&&(id.length>128||!code.test(id)))fail(index,'商品 ID 或 SKU 格式有误');
  return {shop,sku,productId};
}
function validateDate(at,index){
  if(!at)return;
  const iso=/^\d{4}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d))?$/;
  const day=at.slice(0,10);
  if(!iso.test(at)||!Number.isFinite(Date.parse(at))||new Date(day).toISOString().slice(0,10)!==day)
    fail(index,'请填写有效日期或带时区的时间');
}
function normalize(row,scope,index){
  const ids=binding(row,index);
  if(scope.shop!==ids.shop)fail(index,'店铺不一致，请分开导入');
  if(scope.sku&&scope.sku!==ids.sku)fail(index,'SKU 不一致，请核对规格');
  if(scope.productId&&(!scope.sku||ids.productId)&&scope.productId!==ids.productId)
    fail(index,'商品 ID 不一致，请核对商品');
  const kind=field(row,'kind',index),ref=field(row,'ref',index),order=field(row,'order',index);
  const text=field(row,'text',index),status=field(row,'status',index),at=field(row,'at',index);
  if(!types.includes(kind))fail(index,'请指定评论、咨询、退货或成交');
  if(!ref||(!order&&kind==='sale'))fail(index,'缺少来源代号或成交所需的订单代号');
  for(const alias of [ref,order,status]){
    if(alias&&(!code.test(alias)||alias.length>64||unsafe(alias)))fail(index,'请使用短代号，勿填原始订单号或个人信息');
  }
  if(kind==='sale'&&!statuses.includes(status))fail(index,'成交状态须为已付款、已完成、已取消或已退款');
  if(kind!=='sale'&&!text)fail(index,'缺少脱敏反馈正文');
  if(text.length>300||unsafe(text))fail(index,'请去掉个人信息、链接或指令，保留 300 字以内的脱敏内容');
  validateDate(at,index);
  return {kind,...ids,ref,order,text,status,at};
}

// Keep all dated transitions. Two different states at the same instant, or
// differing states without dates, cannot be resolved by file/import order.
function track(orders,row,index){
  if(!row.order)return;
  let group=orders.get(row.order);
  if(!group){
    group={dated:new Map(),latest:null,sku:''};
    orders.set(row.order,group);
  }
  if(row.sku&&group.sku&&row.sku!==group.sku)fail(index,'同一订单代号对应多个 SKU，请分开商品行代号');
  if(row.sku)group.sku=row.sku;
  if(row.kind!=='sale')return;
  const t=row.at?Date.parse(row.at):null;
  if((t===null||group.dated.has(null))&&group.latest&&group.latest.status!==row.status||
     (t===null&&[...group.dated.values()].some(s=>s!==row.status)))
    fail(index,'订单状态有变化，请补齐每次状态的日期');
  if(group.dated.has(t)&&group.dated.get(t)!==row.status)fail(index,'同一时间存在不同订单状态，请核实时间');
  group.dated.set(t,row.status);
  if(!group.latest||t!==null&&(!group.latest.at||Date.parse(group.latest.at)<t))group.latest=row;
}
function collect(input,existing,rows){
  const scope=binding(input,1);
  if(!Array.isArray(existing)||!Array.isArray(rows))fail(1,'请按行导入记录');
  const byRef=new Map(),orders=new Map();
  let productId=scope.productId,added=0,duplicates=0;
  for(const [prior,batch] of [[true,existing],[false,rows]]){
    for(const [offset,raw] of batch.entries()){
      const i=offset+1,row=normalize(raw,scope,i);
      if(row.productId&&productId&&row.productId!==productId)fail(i,'同一 SKU 对应不同商品 ID，请先核对');
      productId||=row.productId;
      const key=row.kind+':'+row.ref,old=byRef.get(key);
      if(old){
        if(Object.keys(old).some(k=>old[k]!==row[k]))fail(i,'来源代号已有不同内容，更新状态请用新代号并注明日期');
        if(!prior)duplicates++;
        continue;
      }
      track(orders,row,i);
      byRef.set(key,row);
      if(!prior)added++;
    }
  }
  return {scope,records:[...byRef.values()],added,duplicates,orders};
}
export function mergeLedger(scope,existing,records){
  const data=collect(scope,existing,records);
  return {scope:data.scope,records:data.records,added:data.added,duplicates:data.duplicates};
}
export function summarizeLedger(scope,records){
  const data=collect(scope,[],records);
  const counts={review:0,inquiry:0,return:0,sale:0},sales=new Map(),signals=[];
  let paid=0,cancelled=0,refunded=0;
  for(const [order,{latest}] of data.orders){
    if(!latest)continue;
    const status=latest.status;
    if(status==='cancelled')cancelled++;
    else if(status==='refunded')refunded++;
    else paid++;
    sales.set(order,{order,status,refs:[]});
  }
  for(const {kind,order,sku,text,ref} of data.records){
    counts[kind]++;
    if(kind==='sale')continue;
    // Product-level aggregates may cover several variants. Never infer that
    // two unspecified variants are the same one, even with a shared alias.
    const sale=sku&&data.orders.get(order)?.latest?.sku===sku?sales.get(order):undefined;
    if(sale)sale.refs.push(ref);
    signals.push({kind,text,ref,status:sale?.status||''});
  }
  signals.sort((a,b)=>Number(!!b.status)-Number(!!a.status));
  const journeys=[...sales.values()],linked=journeys.filter(j=>j.refs.length).length;
  return {counts,paid:sales.size?paid:null,refunded:sales.size?refunded:null,cancelled:sales.size?cancelled:null,
    linked,journeys,signals};
}
