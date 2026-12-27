import {customerDirections} from './buyer-signals.js';
import {creativeHistory} from './creative-history.js';

// Different buyer jobs can still converge on the same shots. Change the
// point of view and the physical decision when a route was already used.
const secondSet={
 trace:['从商品页遮住编号的局部开始，保留一张空白便签','先看商品页参考编号，再在旧件照片里找相同标识，不按外形下结论','没找到编码时带着两张照片请卖家查证','Shape alone can mislead.','Send both photos if the code is missing.'],
 finish:['用原位置的全景照片作背景，样件先放在画面外','保持光线不变，镜头固定在常用视角，手持静置样件与原照片同框，不模拟安装','让买家在远景中指出最在意的颜色或轮廓差异','Start from three steps back.','Pick the detail that matters from here.'],
 geometry:['用一张纸遮住原位置照片，只在样件转角处留出观察范围','翻开照片，以相同方向指向两个边角，照片不能用于测量尺寸或证明适配','请卖家补拍正对边缘的细节图','One corner tells you where to look.','Request a straight-on photo of that corner.'],
 contents:['先摊开买家已有物品的清单，折起不需要的部分','只露出这次想补的名称，用商品原页逐字对照，不推断到货清单','圈出仍缺的一项，向卖家确认能否单独购买','What do you already own?','Ask about just the piece you need.'],
 position:['从需要更换的位置照片开始，在便签上写下位置名称','让商品原页和原位置的照片分列两侧，手指依次点出名称与位置','把照片和需要的部位名称一并保存','Name the spot before shopping.','Save that label with the photo.']
};
// A repeat starts with a new physical choice in this scene. Never splice an
// abbreviated product title, a generic prop or a second setup into a 3s shot.
const nextSetup=[
  [/旧件照片与候选样件/,'左侧放脱敏的旧件照片，右侧是未安装的样件。手指沿照片轮廓滑到样件旁，暂时遮住商品页的车型栏','把旧件照片放进询问草稿，附上自己的车型和年份，请卖家核对款式'],
  [/开口中心/,'压住原位置照片的一端，沿纸边滑到最近的开口中心，保留另一端作参照','在原位置全景上留住开口标记，长度另行实测'],
  [/低机位/,'从样件转角顺着边缘拍，让轮廓在浅色背景上显出来，不做试装','用纸条在原位置照片上标出转折，请卖家补拍同一角度，不展示尚未拿到的图片'],
  [/出厂配置单/,'先摊开改装记录，在发生改动的那一栏停住，出厂配置单放在旁边','带着改动记录与原车配置单请专业人员核对，不作适配判断'],
  [/亮面/,'从原车照片中相邻的暗面移到亮面，在买家想改变的分界处停住','只在原车照片标出想留下的亮面，样件保持原状'],
  [/空格/,'把旧件照片压在一张留有配件空格的纸上，指向没有填名称的一格','拍下空格对应的部位，先向卖家问清紧固件是否随附'],
  [/原车接口/,'手指沿原车接口照片上的线束移动，到想保留的连接端停住','把原车接口照片附进待询问草稿，写明希望保留的线束'],
  [/维修单/,'特写维修单，笔尖在空白配件栏上方停住，不写故障结论','保留维修单空栏，等维修人员确认要换的件后再选购'],
  [/运输方式/,'俯拍一只旅行包和旁边的空载物篮。手把写着「Trailer?」的选择卡搁在包带旁，停在两种运输方式之间','把旅行包的长宽记录放到商品页旁，同时核对载物篮尺寸和车上接口要求'],
  [/车内空间照片/,'从车内空间照片上指向想腾空的位置，再把照片移到旅行包旁','回到车内空间照片，标出要空出来的位置，出发前另核车上条件'],
  [/日常观看距离/,'从桌上样件的表面细节退到日常观看距离，样件保持未安装','用原件照片指出不能接受差异的一处，向卖家要同角度的细节图'],
  [/短清单/,'把手里的短清单折到还没备齐的那一行，样件留在桌上','将清单上仍空着的那一行写入给卖家的问题'],
  [/需求写在便签/,'手指停在便签上尚未核实的条件，商品原页暂时扣在桌上','翻开商品原页，把便签停在找不到依据的那一行，先咨询再决定']
];
export function varyDirection(m,plan,recent,id,previousSetup){
 if(!m)return;
 const history=creativeHistory(recent,id);
 plan.history=history;
 const last=previousSetup||recent.find(r=>r.workId!==id&&!r.stale&&!r.failed&&!r.demo&&r.motive?.key===m.key&&r.motive.question===m.question);
 if(last)m.freshOpening=true;
 if(m.basis){
   if(last){
     const [,trigger,decision]=nextSetup.find(([pattern])=>pattern.test(m.trigger))||[];
     if(trigger&&last.motive.trigger!==trigger)Object.assign(m,{trigger,decision});
     m.a='围绕首镜已有的实物和买家的实际取舍起句，不能增加新道具。';
     delete m.lead;
   }
   return;
 }
  if(m.key==='exclude'&&recent.some(r=>r.motive?.key==='exclude')){
    m.trigger='在选择表上将最容易混淆的两个款式分在不同列，先露出待选款式';
    m.proof='翻开商品原页，从排除项画线到不能选的一栏，只依据原文排除';
    m.lead='Cross out the wrong version first.';
    m.b='买家在两个候选中做选择，首句只问其车身形式';
    if(!plan.disputed)m.decision='把剩下的款式名称和车主记录逐字核对，仍不能保证适配';
  }
 const old=recent.filter(d=>d.workId!==id&&d.motive?.key===m.key);
 const alternative=secondSet[m.key];
 if(!old.length||!alternative||old[0].motive.trigger===alternative[0])return;
 const [trigger,proof,decision,lead,close]=alternative;
  if(m.key==='trace')m.b='从手边没有识别码的困境提问，问卖家需要哪张照片，不再询问外观能否判断';
 Object.assign(m,{trigger,proof,lead});
 if(!plan.disputed)Object.assign(m,{decision,close});
}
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
  if(key==='market'){
    context.trigger='将买家的原销售记录折到地区栏，先用手遮住地名，样件静置在旁';
    context.proof='展开买家的销售地区记录，和商品原页的市场限定同框，沿两处地区文字分别划线，不按外观判断版本';
    context.decision='只在买家的版本记录上标出原销售地区，不指向包装或标签';
  }else if(key==='missing'&&subject){
    context.b='问开工前是否已另备该件，只提配件的核心名词，具体单复数和部位按正文。英文不超过五词';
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
      context.proof='只在买家的位置照片上圈出要换的部位，旁边用纸条写下待确认的名称，不依赖卖家图示';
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
  const fromBuyer=plan.signals?customerDirections(plan,plan.signals):[];
  const ranked=[...fromBuyer,...possible(plan).map(row=>makeDirection(row,plan))];
  const options=ranked.filter((d,i)=>ranked.findIndex(o=>o.key===d.key)===i);
  if(!options.length)return;
  const prior=previous?.motive?.key;
  if(rotate&&options.length===1&&(!prior||options[0].key===prior))return;
  const index=rotate?(prior?options.findIndex(d=>d.key===prior)+1:1)%options.length:0;
  const chosen=options[index];
  const next=options.length>1?options[(index+1)%options.length]:undefined;
  return {...chosen,next:next?.question||''};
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
  const inset=m.inset||evidence[m.key],range=s[1].time_range;
  const line=x=>[x.time_range,x.visual,x.voiceover].filter(Boolean).join('　');
  const fixed='两组同一首句、原片、字幕、口播、结尾、商品、账号与流量来源。';
  return {variable:'proof',metric:'ctr',hypothesis:'围绕「'+m.question+'」，加上'+inset+'能否提高商品点击率？',
    a:range+'　使用原镜头，不加对照图。',b:range+'　只叠加'+inset+'，不遮字幕，保持相同时长。',
    before:[line(s[0]),'第二镜共用 · '+line(s[1])].join('\n'),after:s.slice(2).map(line).join('\n'),
    evidence:'第 '+draft.version+' 版 · '+fixed+'先核验'+inset+'，没有对应原件先补拍。',fixed,
    guard:'发布前确定每组最低播放量和最小差异。满 72 小时看商品点击率，同时核对每千次播放的归因订单。缺数据或订单率下降，先不放大。'};
}
export function openingExperiment(draft){
  const data=draft?.structured,shots=data?.shots;
  const a=shots?.[0]?.voiceover?.trim();
  const b=data?.hook_ab_variants?.map(v=>v?.hook_line?.trim()).find(v=>v&&v.toLowerCase()!==a?.toLowerCase());
  if(!a||!b||a.toLowerCase()===b.toLowerCase()||shots.length<2)return;
  return {variable:'opening',a,b,hypothesis:'保持首镜画面和后续分镜一致，更换首句能否提高商品点击率？',
    before:shots[0].time_range+'　'+shots[0].visual+'　首句口播与对应字幕',
    after:shots.slice(1).map(s=>[s.time_range,s.visual,s.voiceover].filter(Boolean).join('　')).join('\n'),
    evidence:'第 '+draft.version+' 版 · 仅换第一句及对应字幕。其余画面、语速、商品、账号与流量来源保持一致，拍摄前核验实物。'};
}
export function experimentLines(draft){
  const p=proofExperiment(draft);
  return p?[p.hypothesis,'A · '+p.a,'B · '+p.b,p.evidence,p.guard]:[];
}
export function motiveLines(draft){
  const m=draft?.motive;
  return m?['购买动机假设 · '+m.question,'怎么拍 · '+m.proof,'引导选择 · '+m.decision]:[];
}
