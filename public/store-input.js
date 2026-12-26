import {mergeLedger,summarizeLedger} from './store-ledger.js';
export const storeDataInput=value=>/(?:^|\n)\s*(?:(?:本店记录|导入本店数据)[：:]|(?:店铺|shop)[,|｜\t](?:SKU|sku)[,|｜\t]|[^\n,｜|\t]+[,|｜\t][^\n,｜|\t]*[,|｜\t][^\n,｜|\t]*[,|｜\t](?:评论|咨询|退货|成交|review|sale|inquiry|return)[,|｜\t])/i.test(value);
const types={评论:'review',咨询:'inquiry',客服咨询:'inquiry',退货:'return',退货原因:'return',成交:'sale',订单:'sale'};
const states={已付款:'paid',已支付:'paid',已完成:'completed',已取消:'cancelled',已退款:'refunded'};
export const channels={review:'本店评论',inquiry:'客服咨询',return:'退货原因',sale:'订单'};
const result={paid:'已付款',completed:'已完成',cancelled:'已取消',refunded:'已退款'};
export const storeHeader='店铺,SKU,商品ID,类型,来源代号,订单代号,状态,日期,内容';
const names=['shop','sku','productId','kind','ref','order','status','at','text'];
const keys=new Map([...storeHeader.split(',').map((x,i)=>[x,names[i]]),...names.map(x=>[x,x]),
 ['Product ID','productId'],['Seller SKU','sku'],['商家SKU','sku'],['店铺代号','shop'],['反馈','text']]);
function columns(line,sep){
 const fields=[];let quoted=false,value='';
 for(let i=0;i<line.length;i++){
   const c=line[i];
   if(c==='"'&&quoted&&line[i+1]==='"'){value+='"';i++}
   else if(c==='"'&&(quoted||!value))quoted=!quoted;
   else if(c===sep&&!quoted){fields.push(value.trim());value=''}
   else value+=c;
 }
 if(quoted)throw Error('请将每条记录放在一行，并检查引号。');
 return [...fields,value.trim()];
}
export function parseStore(text,bound){
 if(typeof text!=='string'||text.length>5000)throw Error('每批最多 5000 字，请分批导入。');
 const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(s=>s.trim());
 if(!lines.length)throw Error('请粘贴本店记录。');
 const sep=['\t','｜','|',','].find(c=>lines[0].includes(c));
 if(!sep)throw Error('请按模板分列。');
 const header=columns(lines[0],sep).map(s=>keys.get(s));
 const hasHeader=header.includes('kind')||header.includes('ref');
 if(hasHeader){
   if(header.includes(undefined)||new Set(header).size!==header.length)throw Error('请按模板核对列名，移除其他列。');
   lines.shift();
 }
 if(!lines.length||lines.length>50)throw Error('请一次提交同款的 1 至 50 条记录。');
 const records=lines.map((line,i)=>{
   const fields=columns(line,sep),columnsInUse=hasHeader?header:names;
   if(fields.length!==columnsInUse.length)throw Error('第 '+(i+1)+' 条列数不对，空列也要保留分隔符。');
   const r=Object.fromEntries(columnsInUse.map((key,i)=>[key,fields[i]]));
   r.kind=Object.hasOwn(types,r.kind)?types[r.kind]:r.kind;
   r.status=Object.hasOwn(states,r.status)?states[r.status]:r.status;
   if(r.kind!=='sale'&&r.status)throw Error('第 '+(i+1)+' 条请将订单状态单独记为一行成交。');
   if(r.kind==='sale'&&r.text)throw Error('第 '+(i+1)+' 条成交只填订单代号、状态和日期，内容留空。');
   return r;
 });
 const {shop,sku,productId}=records[0];
 return mergeLedger(bound||{shop,sku,productId},[],records);
}
export function productScope(brief){
 const hit=brief.match(/^\s*本店商品[：:]([^\n]+)/m);
 if(!hit)return;
 const [shop,sku,productId='']=hit[1].split(/[|｜]/).map(s=>s.trim());
 try{return mergeLedger({shop,sku,productId},[],[]).scope}catch{return null}
}
export function ledgerView(scope,records){
 return {scope,...summarizeLedger(scope,records)};
}
export function storeLines(view){
 if(!view)return ['未导入本店记录，成交与退货情况未知。'];
 const {scope:s,counts:c,paid,refunded,cancelled,linked}=view;
 const n=x=>x||'未导入';
 return [s.shop+' · '+[s.sku,s.productId].filter(Boolean).join(' / '),
   '评论 '+n(c.review)+'　咨询 '+n(c.inquiry)+'　退货 '+n(c.return),
   paid==null?'未导入订单，成交未知。':'已付或完成 '+paid+' 单　退款 '+refunded+' 单　取消 '+cancelled+' 单　其中关联反馈 '+linked+' 单',
   '仅统计导入范围，不能归因到视频。'];
}
export function historyLines(view){
 if(!view)return [];
 const {journeys,signals}=view;
 return [...journeys.filter(j=>j.refs.length).map(j=>'订单代号 '+j.order+' · '+result[j.status]+'　关联 '+j.refs.join('、')),
  ...signals.map(r=>channels[r.kind]+' '+r.ref+' · '+(r.status?result[r.status]:'未关联订单')+'　'+r.text)];
}
export function storeQuotes(view){
 return (view?.signals||[]).map(row=>({scope:'店铺',quote:row.text,source:channels[row.kind]+' '+row.ref,
   channel:row.status?'同单'+result[row.status]:'未关联订单',action:!!row.status,kind:row.kind}));
}