// Choose a shootable buyer question. The choice is a plan, never a claim that buyers asked it.
const angles=[
 ['limits','避免买错',/does not fit|not compatible|不适用|不兼容|不适配|仅限/i,'把容易混淆的两种款式并排或指向区分处，先点出不适用的一种。'],
 ['box','缺件与另购',/motorless|not included|sold separately|不含|另购|无电机|不带/i,'用实物清点或预留空位揭示需要另备什么，精确限定缺少的部件。'],
 ['trace','替换件识别',/part\s*(?:number|[A-Z]*\d)|O\.?E\.?\s*\d|零件号|替换编号/i,'从旧件上的识别标记切入，镜头带到两个标记并排核对。编号留给近景，不逐位念。'],
 ['action','实际操作',/fold|adjustable|hinge|slide|折叠|伸缩|调节/i,'先拍手把部件从一种状态切到另一种，指出要留意的活动空间或连接点。'],
 ['surface','外观取舍',/painted|grille|finish|cover|饰面|外观|格栅|百叶/i,'先给一个局部缺口或颜色差异，再把镜头拉开看整体，观众自己判断外观取舍。'],
 ['kit','安装前清点',/kit|harness|antenna|套件|清单|配件/i,'先摆出这次要用的零件，再指向连接处。让观众知道动手前需要核对哪一件。'],
 ['size','尺寸选择',/size|length|inch|bed|尺寸|测量|长宽/i,'从尺子的起点切入，展示测量位置，避免朗读未确认的数值。'],
 ['scope','使用范围',/\bonly\b|适用|限定|限制/i,'围绕谁用不了，先展示可识别的适用条件，再给选择依据。'],
 ['detail','容易忽略的细节',/./,'把一个容易漏掉的细节拍成近景，再展示这个细节如何影响选择。'],
 ['problem','日常困扰',/./,'以买家使用时会碰到的具体麻烦开场，再示范可亲自核对的动作。']
];
const prefix=text=>String(text||'').toLowerCase().match(/[\p{L}\d]+/u)?.[0]?.slice(0,15)||'';
export function planAngle(item,recent=[],rotate=false){
 const t=[item.title,...String(item.brief||'').split('\n').slice(1),item.research?.structured?.pains?.[0]?.tag].filter(Boolean).join(' ');
 const past=item.drafts?.at(-1);
 const candidates=angles.filter(a=>a[2].test(t));
 const history=recent.slice(0,6);
 const score=([key],i)=>i+history.filter(d=>d.angle?.key===key).length*2+(rotate&&past?.angle?.key===key?100:0);
 const [key,label,,action]=candidates.reduce((best,v,i)=>score(v,i)<score(best,candidates.indexOf(best))?v:best);
 const starts=[...new Set([past,...history].filter(Boolean).map(d=>prefix(d.structured?.shots?.[0]?.voiceover)).filter(Boolean))].slice(0,4);
 return {key,label,action,starts};
}
export function angleGuide(angle){
 return '本次拍摄切入点（服从用户指定动作、已锁定首句和实验）：“'+angle.label+'”。'+angle.action+
 ' A/B 围绕同一镜头，A 从具体动作或物件切入，B 对同一购买决定给出不同的切入理由。避免以 Check、Stop guessing、Make sure 等通用提醒起句。'+
 (angle.starts?.length?'近期已用首词 '+angle.starts.join('、')+'，如无指定台词，请换一种叙述和画面。':'');
}
export function openingWarning(angle,script){
 const word=prefix(script?.shots?.[0]?.voiceover);
 return word&&angle?.starts?.includes(word)?'首词与近期同类脚本重复。先对比买家问题和首镜动作，必要时换角度。':'';
}
