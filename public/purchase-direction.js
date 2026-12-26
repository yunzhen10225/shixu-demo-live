// The buyer's job determines the story. A listing can constrain the story,
// but it cannot prove demand or that a physical action has already worked.
const routes=[
 // key, evidence, customer decision, trigger, proof shot, next action, lead, contrast
 ['missing',/不含|无电机|not included|sold separately|motorless|without/i,
  '下单后还要另备哪一件？','开工前对着备件清单挑出拿不准的一项','样件放在商品说明旁，手指只圈出原文明确不附的那个配件','把这一件单独列入待核清单，其他配件和旧件能否沿用均未知','具体配件名起句，点出清单上的空位','从准备开工的时刻切入，问同一件东西是否随附'],
 ['exclude',/not for |does not fit|except |excluding |不适配|不适用/i,
  '同名款里，哪一款要排除？','对着两种容易混淆的版本准备选购','把商品排除项和自己的版本标识放在同一画面，圈出决定性的字样','指出应先核对的具体款式，属于例外就不要按大范围选购','直接点名容易混淆的款式，留一句悬念','让买家在相似版本中做选择，仍指同一例外'],
 ['drive',/4[x×]4|\b[24]wd\b|四驱/i,
  '我的驱动形式在标注范围内吗？','找配件时两台同名车的配置不同','静置样件，指向商品资料与车辆配置单中各自的驱动形式','让车主先找出自己配置单的驱动一栏','点名具体驱动形式，开门见山','用同一款车的配置选择题切入'],
 ['market',/\b(?:domestic|models?|vehicles?|versions?|plugs?) only|美规|英规|仅限/i,
  '同名产品在我的地区版本上能用吗？','零件外形很像，但购买市场可能不同','并置商品说明中的地区限定和买家自己产品的市场版本信息，不假定包装有标签','让买家先确认销售地区版本再取舍','从容易忽略的市场限定切入','从同名不同地区的反差切入'],
 ['connector',/receiver|socket|connector|接口|方口/i,
  '现有接口能不能接这件配件？','准备下单时发现自己一侧的接头还没核对','样品静置，先拍连接端轮廓，再指向商品说明里的接口要求，不展示插接结果','保持样件原状，拍下自己一侧的接口标识与资料核对','从接头形状或局部细节起句','从手边现有的接口提问，仍只谈连接条件'],
 ['trace',/替换编号|零件号|reference code/i,
  '怎么从相似的替换件里找到同款？','手持旧件翻找识别标记，先不展示编号','将旧件标识位置与商品说明中的参考编号并列，编号只在资料字幕出现','拍下旧件标识逐位核对，若找不到就向卖家确认','直接给出寻找旧件标记的具体动作','追问凭外观能否认出同一件，答案仍指向标识'],
 ['contents',/harness|antenna|buckles|rivets|kit|套件|配件清单|套装/i,
  '买整套还是只找其中一件？','摆出这次要换的部位照片，列出手头已有的东西','指向商品资料中点名的部件，按用途分开标出需要核对的那一项，不推断到货清单','让买家从自己的需求清单划出要单独确认的那件','以列清单时的一个具体动作起句','从已经有的那一件反问还缺什么'],
 ['finish',/painted|grille|finish|漆面|格栅|饰面|颜色|外观|面板|盖板|拖钩盖|侧裙|灯壳|壳套件/i,
  '这个外观和旁边的材质放在一起，我喜欢吗？','在同一束光下把样件边缘移近相邻表面，保持未安装','镜头从样件边缘慢移到旁边的表面，让观众自己看反光、纹理或轮廓','退回平时观看的距离，让买家判断是否喜欢整体搭配','用短祈使句把视线引向具体部位，颜色和搭配尚无结论','从担心外观不协调的顾虑进入同一处细节'],
 ['position',/upper|lower|左右|上[下部]|尾灯|倒车灯|前后|安装位置|灯壳|饰板|灯罩/i,
  '这次实际要换的是哪个位置？','先指向照片中准备处理的局部，暂不露出答案','将商品说明的部位名称与自己要换的位置逐个对应，样件只作轮廓参照','拍下需要替换的位置和名称，按部位缩小候选范围','用两个容易弄错的部位做短选择题','从指出旧件具体位置的动作切入同一个选择'],
 ['geometry',/stake holes|grille|格栅|孔位|货箱|货斗|盖板|车身|支架|外壳|托架|外形|形状/i,
  '现有轮廓和开口位置是否值得进一步核对？','拿着原位置的照片找边缘转折点','对照样件边缘与原位置照片，沿外轮廓找对应点，不推断孔位、卡扣或装配成功','保留一张正对轮廓的照片，核对位置再决定','从边角或开口这个局部开始','从整张照片里容易漏看的同一位置反问'],
 ['space',/rack|basket|fold|mesh base|载物|折叠|收纳|伸缩|置物|存放|收起/i,
  '日常要带的东西，摆放空间合适吗？','出发前把准备携带的物品放在样件旁','俯拍样件静置轮廓和要携带的物品，手指沿占用范围移动，不做承重或机械演示','让买家记下要预留的空间，再考虑是否值得带上','从出门时手里的具体物品切入','把同一空间难题改成一个直观的取舍'],
 ['identity',/(?:19|20)\d{2}[-–](?:19|20)\d{2}|版本|型号|规格/i,
  '该按哪个版本去找这一件？','准备下单却只记得商品名，先找自己的版本记录','将商品页上的年份或型号与自己的版本记录分区展示，保留例外，不写保证适配','请买家记下完整版本，按原页限定排除不合适的候选','先点名买家容易漏掉的型号细节','从只记得名称的局限进入同一选择']
];

function possible(plan){
  const labels=[plan.title,...plan.seller.cues,...plan.subtitle,plan.seller.identifiers.length?'reference code':''].join(' ');
  const options=routes.filter(([,pattern])=>pattern.test(labels));
  const hints=(plan.buyer.question+' '+plan.buyer.scene).trim();
  // Prefer the supplied buyer's question when the listing can actually support it.
  const priority=/upper (?:&|and) lower/i.test(labels)?['drive','position']:/倒车灯|尾灯/.test(labels)?['missing','position']:
    /stake holes/i.test(labels)?['exclude','geometry']:
    /载物|收纳|折叠/.test(labels)?['space','connector']:
    /拖钩盖|盖板/.test(labels)?['finish','contents']: [];
  const weight=r=>priority.includes(r[0])?priority.indexOf(r[0]):priority.length;
  return options.sort((a,b)=>Number(b[1].test(hints))-Number(a[1].test(hints))||weight(a)-weight(b));
}
function makeDirection(row,plan){
  const [key,,question,trigger,proof,decision,a,b]=row;
  const label=plan.subtitle.find(t=>row[1].test(t))||'';
  const subject=key==='missing'?label.replace(/\s+(?:is |are )?(?:not included|sold separately).*$/i,''):label;
  const focus=key==='missing'&&subject?question.replace('哪一件','「'+subject+'」'):
      key==='exclude'&&subject?'选择同名款时，如何识别「'+subject+'」这条例外？':question;
  const seller=plan.seller.cues.join(' ');
  const ref=plan.title;
  const context={key,question:focus,trigger,proof,decision,a,b};
  if(key==='missing'&&subject){
    context.trigger='开工前，把备件清单上的「'+subject+'」这一项留空，样件在旁边';
    context.proof='在商品原页的截图片段上，圈出「'+label+'」整行，样件只作背景';
    context.decision='只把「'+subject+'」写入待确认清单，先弄清这件是否需要另备。其他配件和旧件能否沿用均未知';
  }else if(key==='exclude'&&subject){
    context.trigger='选购前，手指停在买家自己的车型或款式记录上，样件放在一旁';
    context.proof='并排拍买家的版本记录与商品原页截图，只圈出「'+label+'」';
    if(plan.disputed)context.decision='属于例外先排除，其他款仍需量货箱长度，展示测量的起止点，不给读数';
  }else if(key==='trace'){
    context.trigger='特写旧件上的标识位置。引导找到编号，先不展示读数';
    context.a='用短句让买家找出旧件编号，逐字沿用首镜已写好的台词';
    context.decision='停在旧件标识位置，若看不清或找不到，先请卖家确认';
  }else if(key==='connector'){
    context.decision='保持样件原状。镜头切到买家手中手机，为自己一侧的接口拍一张正面照，方便下单前核对';
  }else if(key==='geometry'&&plan.disputed){
    context.decision='照片仅用于核对开口。回到实际货箱指明测量起止点，长度要实测，不给读数';
  }else if(key==='position'){
    const positions=/upper (?:&|and) lower/i.test(seller)?'上臂与下臂':/尾灯/.test(ref)&&/倒车灯/.test(ref)?'尾灯壳与倒车灯壳':'';
    if(positions){
      context.question=positions+'，我打算换的是哪一个？';
      context.trigger='拿起需要维修位置的正面照片，先指出要换的位置，只区分'+positions;
      context.proof='将原位置照片与商品页标出的'+positions+'逐一对照，不假设其他位置或到货件数';
      context.decision='拍下要换的位置，把对应的部位名称写在照片旁再选购';
    }
  }else if(key==='space'&&/篮|basket/i.test(ref)){
    context.trigger='出发前，一只旅行包和一只收纳箱摆在空篮旁，准备取舍';
    context.proof='固定俯拍，沿篮底和两件行李的外轮廓比划占地，不装车、不试承重';
    context.decision='记下行李占地和要留的空隙，决定带哪件，容量还需实测';
  }
  return context;
}
export function purchaseDirection(plan,previous,rotate=false){
  const options=possible(plan);
  if(!options.length)return;
  const prior=previous?.motive?.key;
  const idx=options.findIndex(x=>x[0]===prior);
  const alternative=options.length>1?options[(idx+1)%options.length]:undefined;
  const chosen=rotate?(prior?alternative:options[1]):options[0];
  if(!chosen)return;
  const next=options.length>1?options[(options.indexOf(chosen)+1)%options.length]:undefined;
  return {...makeDirection(chosen,plan),next:next?makeDirection(next,plan).question:''};
}

const evidence={
  missing:'商品原页中注明缺件的那一行',exclude:'原页标明例外款式的那一行',drive:'原车配置单的驱动形式栏',
  market:'商品原页的地区或版本限定',connector:'买家侧接口标识的正面照片',trace:'商品资料中替换编号的原文',
  contents:'商品页中对应部件的清单节选',finish:'样件与相邻表面同光线的边缘近照',position:'原位置的正面局部照片',
  geometry:'原件同角度的边缘轮廓近照',space:'待携物与样件同框的俯拍照片',identity:'原页中列出版本范围的原文'
};
export function proofExperiment(draft){
  const m=draft?.motive,s=draft?.structured?.shots;
  if(!m||!Object.hasOwn(evidence,m.key)||!Array.isArray(s)||s.length<3||!s[1].visual?.trim())return;
  const inset=evidence[m.key],range=s[1].time_range;
  const line=x=>[x.time_range,x.visual,x.voiceover].filter(Boolean).join('　');
  const fixed='两组同一首句、原片、字幕、口播、结尾、商品、账号与流量来源。';
  return {variable:'proof',metric:'ctr',hypothesis:'围绕「'+m.question+'」，加上'+inset+'能否提高商品点击率？',
    a:range+'　使用原镜头，不加对照图。',b:range+'　只叠加'+inset+'，不遮字幕，保持相同时长。',
    before:[line(s[0]),'第二镜共用 · '+line(s[1])].join('\n'),after:s.slice(2).map(line).join('\n'),
    evidence:'第 '+draft.version+' 版 · '+fixed+'先核验'+inset+'，没有对应原件先补拍。',fixed,
    guard:'发布前确定每组最低播放量和最小差异。满 72 小时看商品点击率，同时核对每千次播放的归因订单。缺数据或订单率下降，先不放大。'};
}
export function experimentLines(draft){
  const p=proofExperiment(draft);
  return p?[p.hypothesis,'A · '+p.a,'B · '+p.b,p.evidence,p.guard]:[];
}
export function motiveLines(draft){
  const m=draft?.motive;
  return m?['购买动机假设 · '+m.question,'怎么拍 · '+m.proof,'引导选择 · '+m.decision]:[];
}
