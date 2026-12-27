import {signalReview,signalSummary} from './buyer-signals.js';
import {purchaseDirection} from './purchase-direction.js';
import {sourceBoundaries,sourceRows} from './source-boundaries.js';

const clean=s=>typeof s==='string'?s.trim():'';
const material=/(?:^|[\r\n。;；，,])\s*(?:本店商品|本品评论|同类评论|同类自述|本品行为|买家行为|视频行为|商品资料|商品说明|说明节选|用户反馈|用户评论|买家评论|评论原文|参考来源|参考链接|资料来源|资料|证据|卖家标注|卖家说明|商品标题|规格|描述|标题|详情|说明|商品页|产品页|商品链接)[:：]/;
export const requestText=brief=>clean(brief).split(material,1)[0];
const uniq=values=>[...new Set(values.filter(Boolean))];
const reasons=rows=>uniq(rows.map(x=>x.reason));
export function planSummary({required,withheld,measured}){
  const lines=[];
  if(required.length)lines.push('画面保留资料限定「'+required.map(x=>x.text).join('」「')+'」');
  if(measured.length)lines.push('按 '+measured.length+' 条实测记录写稿');
  if(withheld.length)lines.push(...reasons(withheld).map(s=>s.split('，')[0]+'，先不写入'));
  return lines.join('。');
}
export function previewMotive(item){
  const {plan}=scriptPlan(item);
  const m=purchaseDirection(plan);
  return [m?'准备验证 · '+m.question:'',signalSummary(plan.signals),m?.basis?'只借用购买问题，不把经历当作商品事实。':''].filter(Boolean).join('　');
}
export const previewPlan=item=>planSummary(sourceBoundaries(item));

// Only copy short identity cues to the director. Full source lines stay on the work record.
function details(item){
  const labels=sourceRows(item).filter(r=>r.kind==='seller').map(r=>r.text);
  const cues=/\b(?:(?:19|20)\d{2}\s*[-–—]\s*(?:19|20)\d{2}|[24][- ]door (?:sedan|coupe)|(?:crew|extended|regular)(?:\/extended)? cab|single double din|stake holes|kit|buckles|rivets|harness|antenna|mesh base|bracket|upper (?:and|&) lower|painted (?:dark )?(?:gray|black)|silver|fold-up)\b/gi;
  const ids=/(?:replacement for (?:part )?|replaces |O\.?E\.?\s*)([A-Z]?\d[\d-]{4,}\d)\b/gi;
  const named=/^(?:颜色|外观|款式|可见部件|部件名称|color|finish|style|part name)\s*[:：]\s*([^\d，。；,;:：\n]{1,32})$/i;
  const names=[],codes=[];
  for(const line of labels){
    for(const part of line.split(/[,;，；。]|\.(?!\d)/)){
      if(/except|does not|without|not |excluded|不适|不含|不带|另购|待核/i.test(part))continue;
      const field=part.trim().match(named);
      if(field)names.push(field[1]);
      else names.push(...part.match(cues)||[]);
      for(const m of part.matchAll(ids))codes.push(m[1]);
    }
  }
  return {names:uniq(names),codes:uniq(codes)};
}
export function scriptPlan(item,angle,locked){
  const {required,withheld,measured}=sourceBoundaries(item);
  const disputed=withheld.some(w=>w.reason.includes('货箱'));
  const untested=measured.length===0;
  const remove=v=>{
    let text=clean(v).replace(/https?:\/\/\S+/ig,'');
    for(const {quote} of withheld)text=text.replaceAll(new RegExp(quote.replace(/[.*+?^{}$()|[\]\\]/g,'\\$&'),'giu'),'');
    return text.replace(/\s+/g,' ').trim();
  };
  const {names,codes}=details(item);
  const research=item.research?.structured;
  const cues=names.map(remove).filter(Boolean);
  const subtitle=required.map(r=>r.text);
  let action=angle?.action;
  if(untested&&angle?.key==='action')action='拍未安装样件的静态局部和连接位置，手指沿轮廓移动，下一镜对照车辆或使用空间。';
  if(disputed)action='从车型例外切入，再沿货箱指明长度的起止位置，提醒买家核对自己的货箱长度。全程不露读数。';
  const task=requestText(item.brief).replace(/https?:\/\/\S+/ig,'').replace(item.title,()=>remove(item.title));
  const plan={
    title:remove(item.title),signals:signalReview(item,item.snapshots),
    buyer:{question:remove(research?.pains?.[0]?.tag),scene:remove(research?.real_scenes?.[0]?.scene_name)},
    seller:{cues,identifiers:codes.map(remove).filter(Boolean)},
    measured:measured.map(r=>r.text),
    focus:locked?undefined:action,subtitle,disputed
  };
  return {plan,task,summary:planSummary({required,withheld,measured})};
}

// Keep the same projection for native, cloud and public providers.
export function directorInput(work){
  const p=work.script_plan;
  return {
    商品:p.title,任务:work.brief,市场:work.market,平台:work.platform,规格:work.creative_requirements,
    待验证的购买问题和场景:p.buyer,
    卖家标注仅供核对:p.motive?.key==='trace'?undefined:p.seller?.cues,
    仅作标签特写不得念出的参考编号:p.seller?.identifiers,
    已核实商品事实:p.measured?.length?p.measured:'没有实测，仅能展示可见细节和核对动作',
    第二镜必须出现的卖家限定字幕:p.subtitle,
    核对动作:p.disputed?'货箱长度有争议，提醒自行核对长度，不出现读数。':undefined,
    拍摄底稿:p.beats,
    线索边界:p.motive?.basisIndex!=null?'评论仅用于选择问题，不能移植体验或替买家作证。':undefined,
    近期其他商品用过的句式和动作:p.history?.avoid?.length||p.history?.patterns?.length?p.history:undefined,
    本轮行为线索:p.behavior,
    拍摄素材:p.beats&&p.motive?'一件未安装的静态样件、商品原页截图和底稿点名的照片或道具。没有包装标签、说明书、第二款实物或内部结构资料。资料文字一律只在商品原页或字幕展示。':undefined,
    本轮购买动机假设:p.motive&&{买家决策:p.motive.question,当下处境:p.motive.trigger,关键证明:p.motive.proof,看完后做什么:p.motive.decision,
      首句A:p.motive.a,首句B:p.motive.b},
    锁定首句:work.locked_opening,
    仅供修订的上版草稿:work.prior_draft?.shots?work.prior_draft:undefined
  };
}
export const directingRules=`避开近期旧稿的惯用开头、正文、收尾和镜头顺序。让商品特有的部位与情境决定动作。固定资料字幕和人工锁定内容不变。当有购买动机假设时，用具体处境引出犹豫，用样件与现有资料让人看到取舍，最后给出和本次选择直接相关的动作。必须保持这个购买目的贯穿。写出具体商品部位，避免换件产品仍原封不动。字幕负责保留限制，不能让整个故事都只说核对适配。第二镜从具体细节或取舍说起，空白台词不套 Compare the、Compare your、The listing says。用户明确指定的场景和动作优先于示例。假设不能当成真实买家原话或实绩。外观对比只能邀请观察，不得说两者相符、不符、看不出差别或已经装好。画面是待拍计划。把商品名当作识别线索，卖家标注仅用于展示资料和提出核对问题。没有实测时，拍静态样品、手指比对和标签，不能编造拆装步骤、内部结构、工具、易用性、性能或适配结论。实测只允许描述记录中的条件和结果，其他细节仍按未实测处理。原件编号只拍不念，不假定样品上印有编号。
第二镜 visual 里写出每条限定字幕，注明来自商品资料。英文市场逐字保留英文，其他语种准确翻译。空数组时跳过。配件限制仅指原文点名的那一个部件，保留颜色、部位和单复数，画面也禁止扩大到整套、全部或其他配件。正文请用一个具体动作解释这条限制会影响什么选择。无字幕时展示本品独有可见细节。年份不代表都能装。若已有指定分镜或锁定正文，在对应证据镜内保留限定，不得改动指定台词。`;

export const pairedScript=`给中文拍摄团队交一份脚本。只有 voiceover、hook_line、cta_line 和画面内字幕使用目标语言。visual、景别、运镜、剪辑点、中文翻译和 constraints 一律写简体中文。
底稿首镜有 alternative 时，voiceover 与 alternative 分别是已定的 A 和 B，原样写进首镜、hook_line 和唯一的 B，说明各自在同一画面上的切入点。没有指定台词时，英文从这件商品独有的部位或取舍切入，绕开近期惯用句式。标为 planned 的镜头已按可用实物、照片和原页确定，逐字保留中英文口播、镜头动作和可见细节，不能另行生成适配规律、安装效果或虚构图示、标签。有拍摄底稿时，每镜 visual 都用中文书写，即使有英文口播和英文资料字幕也不改变运镜与动作的中文。逐镜采用拍摄底稿的 visual 和已给的 visible_result，不要替换素材或推断结果。填入景别、中文运镜和空缺台词。沿用每段的时间和已经给定的台词。产品保持原状，不能另加安装、拆解、搬动机构、接线或演示成功的镜头。缺什么只说缺什么，不能推导其余包装清单、获取方式、应复用旧件或是否必需。结尾引导对照眼前这个局部，别重复核对年份。
A 用简短陈述、近景揭示、动作或反差起句，不用问句。B 用一个需要作选择的具体疑问切入同一动机，不能把 A 改成反问句，不能切到另一个卖点。开口就点出独特细节，别用 Check / Verify / Count / Make sure 之类的笼统命令句。两条首句都能自然接到第二镜。若首句提出取舍，第二镜就展示依据或核对动作。若第二镜会揭示缺件或排除项，首句只呈现买家开工前的处境，不能提前念答案。缺少某张照片时只拍索取照片的动作。一个动作引出一个具体买家疑问，再让观众看到自己可以怎样核对，最后一句给选择依据。节奏自然，用目标市场口语，镜头动作和中文对照用中文。各镜连续衔接，给出景别、运镜、切点、可见结果，结尾不另写备选。
B 优先按本轮首句B的具体取舍提出短问题，不要套 Avoid、Don’t、Stop、Why risk 一类恐吓句式。英文 B 用三至五词，长配件名留给原页字幕。已有首句原样用。首镜只有 A 一句，hook_line 与第一镜 voiceover 逐字相同。只在 hook_ab_variants 写唯一的 B，不能把 A 也放进去。B 必须不同，能接同一画面、同一正文。英文三秒首句 A 和 B 各写 3–5 个词，最多 7 词，数字和车型各算词。长型号和限制挪到第二镜字幕。若有锁定首句，两句必须逐字保留。B 句只放在备选开头。共用的正文和结尾不能重复或改述 B 的问题。末镜用具体动作完成取舍，voiceover 与 cta_line 一致。时间和语言以规格为准。
{"kind":"script","language":"","duration_seconds":0,"hook_line":"","hook_line_zh":"","hook_reason":"","hook_ab_variants":[{"label":"B","hook_line":"","hook_line_zh":"","mechanism":"","target_shift":"","recommend_tier":"neutral","reason":""}],"cta_line":"","cta_line_zh":"","cta_reason":"","cta_ab_variants":[],"sab":{"situation":"","product_action":"","user_benefit":""},"shots":[{"id":"S1","sab_layer":"S/A/B三选一","time_range":"0–3s","shot_size":"","camera_move":"","pacing_cue":"中文切点","visual":"用中文写出镜头动作、实物状态和资料字幕","voiceover":"","voiceover_zh":"这句口播的中文对照","objection":"中文顾虑","visible_result":"中文可见细节","sfx":""}],"constraints":[]}`;

// These are production decisions, made before requesting any dialogue.
// A label can establish an omission. It cannot establish a replacement procedure.
// Finish is a choice for the buyer. Start with an observation task, never a claimed match.
function finishOpening(title){
  if(/格栅|grille/i.test(title))return 'Follow the grille outline.';
  if(/灯壳|灯罩|尾灯|tail light/i.test(title))return 'Look along the lens edge.';
  if(/盖板|拖钩盖|cover/i.test(title))return 'Watch the light on this cover.';
  if(/侧裙|side skirt/i.test(title))return 'Trace the lower edge.';
  return 'Watch the light along this edge.';
}
function openingLine(plan,motive){
  if(!motive)return;
  const {title,subtitle,seller}=plan;
  switch(motive.key){
    case 'finish': return finishOpening(title);
    case 'trace': return 'Find the old part number.';
    case 'space': if(/旅行包/.test(motive.trigger)&&/收纳箱/.test(motive.trigger)&&/篮|basket/i.test(title))return 'A bag, a bin, one basket.';break;
    case 'drive': return 'Find your drivetrain before ordering.';
    case 'market': return 'Same name, different markets.';
    case 'missing': {
      const part=subtitle.find(t=>/not included|sold separately/i.test(t))?.match(/^([a-z]+(?: [a-z]+){0,3}?) (?:is |are )?(?:not included|sold separately)/i)?.[1];
      if(part)return part.split(' ').length>2?'One item needs a closer look.':'Plan for this: '+part+'.';
      break;
    }
    case 'exclude': {
      const model=subtitle.find(t=>/^not for /i.test(t))?.match(/^not for (.{1,28})$/i)?.[1];
      if(model&&model.split(/\s+/).length<=3)return 'Look twice: '+model+'.';
      break;
    }
    case 'position':
      if(/upper (?:&|and) lower/i.test(seller.cues.join(' ')))return 'Upper arm or lower arm?';
      if(/尾灯/.test(title)&&/倒车灯/.test(title))return 'Tail light or backup light housing?';
  }
}
// Keep the restriction on screen. A decision about a specific item can be
// narrated without reading the same introductory phrase on every listing.
function proofLine(plan,motive,kind,port){
  const [raw]=plan.subtitle;
  if(kind==='drive')return motive?.basisIndex!=null?
    'Does that drivetrain requirement still match your setup?':'Start with the drivetrain on your build sheet.';
  if(port||plan.subtitle.length!==1||!/^[a-z0-9 "'×.-]+$/i.test(raw)||raw.split(/\s+/).length>8)return;
  const label=raw.replace(/\.$/,'');
  if(motive?.key==='exclude'&&/^not for /i.test(label)){
    const version=label.slice(8);
    return plan.disputed?'Before measuring, rule out the '+version+'.':'Cross '+version+' off the list.';
  }
  if(motive?.key==='market')return 'Which market was yours originally sold in?';
  if(motive?.key==='missing'&&/not included/i.test(label)){
    return label[0].toUpperCase()+label.slice(1)+'.';
  }
  return 'The listing says: '+label+'.';
}
// Only use assets that are actually in the plan. These are observation tasks,
// not testimonials or claims about a particular vehicle or installation.
// A short observation and a buying question must work over the very same frame.
// For a new product let the writer explore when this exact setup was used recently.
function planOpening(plan,m,first){
  const pair=(a,zh,b,bzh)=>{
    Object.assign(first,{voiceover:a,voiceover_zh:zh,alternative:{hook_line:b,hook_line_zh:bzh}});
  };
  const fullyPlanned=(result,cue)=>{
    first.visible_result=result;
    first.pacing_cue=cue;
  };
  if(m.key==='space'&&/运输方式/.test(m.trigger)&&/旅行包的占地/.test(m.proof)){
    if(/包带/.test(m.trigger))pair('This is the whole haul.','这趟就这么多东西。','A trailer for one bag?','一个包也要挂拖车吗？');
    else pair('Picture a one-bag trip.','设想这趟只带一个包。','Worth taking a trailer?','值得为它带上拖车吗？');
    fullyPlanned('旅行包、拖车选择卡和静置的空篮同框，未装载','手指停下时切到旅行包边缘');
  }else if(m.key==='identity'&&/车型与年份/.test(m.proof)&&/遮住/.test(m.trigger)&&/旧件照片/.test(m.trigger)){
    const cover=/拖钩盖|hitch cover/i.test(plan.title);
    if(/左侧/.test(m.trigger))pair(cover?'Hitch covers can look alike.':'Different versions can look alike.',
      cover?'拖钩盖可能看起来很像。':'不同款式看起来可能很像。','Would you order by shape?','只看外形你就会下单吗？');
    else pair('Shape is only one clue.','外形只是一条线索。','Which version is yours?','你的车是哪一款？');
    fullyPlanned('旧件照片和候选样件同框，车型信息尚未揭开','沿轮廓看到样件后再揭开车型栏');
  }else if(m.freshOpening)return;
  else if(m.key==='geometry'&&/开口中心/.test(m.trigger)){
    pair('Start at the first opening.','先找第一个开口。','Which opening might you miss?','哪个开口容易被漏看？');
  }else if(m.key==='exclude'&&/选择表/.test(m.trigger)&&plan.subtitle.some(x=>/^not for (?:2[- ]door )?coupes?$/i.test(x))){
    pair('Flag the coupe exception.','先标出轿跑款的例外条件。','Which body style is yours?','你的车是哪种车身形式？');
  }else if(m.key==='market'&&/销售地区记录/.test(m.proof)){
    pair('Same name, different markets.','同名也可能分市场版本。','Where was yours first sold?','你的车最初在哪个市场出售？');
  }else if(m.key==='position'&&/上臂与下臂/.test(m.trigger)){
    pair('Locate the arm before ordering.','先看摆臂的位置。','Upper arm or lower arm?','要换上臂还是下臂？');
  }else if(m.key==='missing'&&/备件清单/.test(m.trigger)&&/not included|sold separately/i.test(m.proof)){
    pair('One line is still blank.','备件清单上有一行还空着。','What might you need separately?','什么可能需要另备？');
  }else if(m.key==='finish'&&/亮面/.test(m.trigger)){
    pair('Pick a shiny section.','先挑一处亮面。','Which trim would you keep?','你想保留哪处饰面？');
  }else if(m.key==='finish'&&/原件照片/.test(m.proof)&&/还原/.test(m.question)){
    pair('Restoration starts with small details.','还原原貌先看细节。','Everyday use or full restoration?','日常替换还是尽量还原原貌？');
  }
}

function sourceActions(plan,motive,beats){
  if(!motive)return;
  const {key,proof,inset=''}=motive;
  planOpening(plan,motive,beats[0]);
  const used=plan.history?.avoid||[];
  const choose=options=>(motive.freshOpening?[...options].reverse():options).find(([s])=>!used.some(v=>s.toLowerCase().startsWith(v.slice(0,-1).toLowerCase()+' ')))||options.at(-1);
  const fix=(i,options,result)=>{
    const [voiceover,voiceover_zh]=choose(options);
    beats[i]={...beats[i],voiceover,voiceover_zh,visible_result:result,planned:true};
  };
  if(key==='geometry'&&/开口/.test(proof)&&/开口中心/.test(motive.trigger)){
    fix(1,[['Where do your openings sit along this edge?','沿着这条边，你的开口在哪里？'],['Trace each opening from the same end.','从同一端逐个找出开口。']],'照片和样件朝向一致，仅展示开口位置');
    fix(2,[['Measure the actual length separately before ordering.','下单前还要另量实际长度。'],['Length needs a separate measurement.','长度需要单独测量。']],'测量起止点可见，不展示读数');
  }else if(key==='geometry'&&/转折|转角/.test(proof+inset+motive.trigger)){
    if(/侧面照片/.test(proof)){
      fix(1,[['Follow that curve down to the bend.','沿着这条曲线看到转折处。'],['How does the edge turn here?','这道边缘在这里怎么转折？']],'侧面照片和样件的轮廓转折可见');
      if(/补拍/.test(motive.decision))
        fix(2,[['Ask for this exact angle.','请卖家按这个角度补拍。'],['Request a close-up from this side.','请卖家从这一侧补一张近照。']],'买家照片旁只有待发送的补拍请求');
    }else if(/转角/.test(motive.trigger)){
      fix(1,[['Reveal the corner in the photo next.','接着露出照片中的转角。'],['Now uncover the other corner.','现在露出另一侧的转角。']],'仅显示照片和样件转角，不推断贴合程度');
    }
  }else if(key==='position'&&/位置照片/.test(proof)){
    fix(1,[['Circle the part in your photo.','在照片上圈出要换的部位。'],['Mark the spot you need replaced.','标出需要更换的位置。']],'原位置照片上圈出待确认部位，纸条只标注名称');
  }else if(key==='finish'&&/亮面/.test(motive.trigger)){
    fix(1,[['Trace the trim you already have.','沿照片标出车上已有的饰面。'],['Which sections catch the light here?','这里哪些区域会反光？']],'照片和未安装的样件分开放置');
    fix(2,[['Circle what you want to keep.','圈出你想保留的部分。'],['What would you leave untouched?','哪些部分你想保持原样？']],'原车照片保留圈注，样件未安装');
  }else if(key==='finish'&&/原件照片/.test(proof)){
    fix(1,[['Up close, which details matter for restoration?','近看时，复原最在意哪些细节？'],['Look closer at the original finish.','再近看原件的表面。']],'原件照片与样件的轮廓同框');
  }else if(key==='finish'&&/反光/.test(proof)){
    fix(2,[['Would you keep this finish?','你会选这种表面效果吗？'],['Step back to judge the finish.','退后看一看表面效果。']],'同一光线下展示未安装样件');
  }else if(key==='identity'&&/车型与年份/.test(proof)&&/照片/.test(motive.decision)){
    fix(1,[['Find your model and year in the listing.','在商品页上找出你的车型和年份。'],['Look for your exact model and year on the listing.','在商品页上找与你的车对应的具体车型和年份。']],'展示商品页上的车型和年份，未确认适配');
    fix(2,[['Still unsure? Send the seller a photo.','拿不准就把照片交给卖家核对。'],['Unsure? Show the seller a photo of your old part.','还拿不准？用旧件照片向卖家询问。']],'仅展示待确认的照片和问题，不展示回复或适配结论');
    beats[2].visual='把脱敏后的旧件照片移到询问框旁，写下待核对的款式。停在草稿，不发送。';
  }else if(key==='space'&&/旅行包的占地/.test(proof)){
    if(/包带/.test(motive.trigger)){
      const follow='俯拍空篮和旅行包的占地，让旅行包留在空篮旁，手指依次比划包底长边和短边，标出要量的两处。全程不装载，不推断承重';
      beats[1].visual=beats[1].visual.replace(proof,follow);
      motive.proof=follow;
    }
    fix(1,[['How much room would that bag need?','这个包需要多大空间？'],['Start with the length and width of that bag.','先看这个包的长和宽。']],'只能看到占地轮廓，长宽与载重仍待核实');
    // Close the decision with a measurable action, not another version of the opening question.
    fix(2,[['Check the listed dimensions against your bag.','把商品页尺寸和旅行包的长宽对照。'],/receiver|方口/i.test([plan.title,...plan.subtitle].join(' '))?['See the listing for basket dimensions and hitch requirements.','到商品页核对载物篮尺寸和拖车接口要求。']:['Look up the dimensions before packing that bag.','装包前先到商品页核对尺寸。']],'只展示待核对的长宽，不给出装载、适配或承重结论');
    beats[2].visual=/包带/.test(motive.trigger)?
      '镜头转到空篮旁的商品页，把包底的长宽记录逐项移到尺寸栏旁。缺项留空待问，接口条件另核，不下装载结论。':
      '把旅行包的长宽记录放到商品页旁，逐项找对应尺寸，缺项标注为待询问。样品静置，仍需另核车辆条件。';
  }else if(key==='missing'&&/备件清单/.test(motive.trigger)&&/待确认清单/.test(motive.decision)){
    fix(2,[['Mark that one item for a separate check.','把这一件标出来，单独核对是否需要。'],['Decide whether you need that item separately.','确认这一件是否需要另备。']],'待确认清单只增加原页明确点名的那一件');
  }else if(key==='drive'&&/改动记录/.test(motive.decision)){
    fix(2,[['Have a professional review those changes first.','先请专业人员核对这些改动。'],['Bring both records to a professional.','把两份记录一起交给专业人员核对。']],'改动项仍待专业人员确认');
  }else if(key==='market'){
    if(/销售地区记录/.test(proof))
      fix(1,[['Read both regions side by side.','把两处销售地区并排核对。'],['Underline the region on each document.','分别在两份资料上划出销售地区。']],'商品原页的限定和买家原销售记录分别标记，不作适配结论');
    fix(2,[['Use the original sales region to narrow it down.','用原销售地区缩小选择范围。'],['Your sales record is the place to start.','先从销售记录查起。']],'销售地区仅来自版本记录');
  }else if(key==='contents'&&/线束/.test(proof)){
    fix(1,[['Would this require cutting any factory wires?','这是否需要剪动原车线路？'],['Any changes needed to the original wiring?','原车线路需要改动吗？']],'车主照片旁写下待核实的接线问题');
  }
}

export function outline(plan,angle,language,motive){
  if(!/^en/.test(language))return;
  const limits=plan.subtitle;
  const missing=limits.find(t=>/not included|sold separately|without|不含|不附送|另购/i.test(t));
  const port=limits.find(t=>/receiver|socket|connector|thread|adapter|接口/i.test(t));
  const excluded=limits.find(t=>/not for|except|excluding|不适/i.test(t));
  const only=limits.find(t=>/only|仅适用|仅限/i.test(t));
  const drive=limits.find(t=>/^(?:4[x×]4|[24]WD|AWD|FWD|RWD)$/i.test(t));
  const id=plan.seller.identifiers[0];
  const kind=missing?'packing':port?'port':excluded?'exclude':only?'scope':drive?'drive':angle.key;
  if(!motive&&!limits.length&&!['trace','surface','action'].includes(kind))return;
  const shots={
    packing:['从最容易误会的那个配件发问','将样件放在商品清单旁，手指划到缺件原文，停住','停在清单对应行，请观众对照自己需要的部件。其他附件、能否沿用旧件均未知'],
    port:['让买家找自己那一侧的接口','固定样件不动，手指从连接端移到资料中的接口条件，数值只出现于资料字幕，供买家核对，样件尺寸未知，口播只问接口类型','移到买家一侧的接口，建议拍下接口标识对照。保持样件原状'],
    exclude:['直接点出例外车型或款式，问买家是哪一种','将资料里的排除项与买家款式并排，指向不同之处',plan.disputed?'沿货箱侧沿标出测量起止位置，不给读数，请买家自行核对长度':'退回全景，从实物上指出区分两种款式的可见线索'],
    scope:['哪一市场的版本容易认错','从样品移向商品资料中的市场或版本限定','请买家找出自己产品或车辆的市场版本，拿来对照'],
    drive:['从驱动形式提问','镜头掠过静置样件，停在商品资料列出的驱动形式','请车主对照自己车辆的驱动形式，配件保持未安装'],
    trace:['旧件标识在哪里','把旧件标识与商品资料中的参考编号并列'+(id?'，仅资料侧标注 '+id:''),'定格两边需要逐位核对的位置，请买家拍下旧件编号'],
    surface:['拉近到一条边缘，让观众猜全貌','保持样件未安装，平移展示局部轮廓与邻近表面','拉远，将两者放在同一光线下，请买家判断外观搭配'],
    action:['从空间或连接位置提出疑问','手指沿静置样件轮廓移动，停在使用空间旁','保留全景，展示买家需要预留和核对的位置']
  };
  const lead=motive?.lead||(motive?.basisIndex==null&&!motive?.freshOpening?openingLine(plan,motive):undefined);
  const [opening,proof,ending]=motive?[motive.trigger,motive.proof,motive.decision]:shots[kind]||['从可见细节提问',plan.focus,'请观众对照与自己有关的那个细节'];
  const literal=proofLine(plan,motive,kind,port);
  const beats=[
    {time_range:'0–3s',opening,...(lead?{voiceover:lead}:{}),visual:motive?opening+'。样品同框，保持原状。':'样品局部特写。先露出与首句相关的细节，保持原状。'},
    {time_range:'3–9s',visual:proof+(limits.length?'。资料字幕「'+limits.join('」「')+'」':''),...(motive?.key==='missing'&&missing?{visible_result:'商品原页写明「'+missing+'」'}:{}),voiceover:!motive||['missing','exclude','market','drive'].includes(motive.key)?literal:undefined},
    {time_range:'9–15s',visual:ending,...(motive?.close?{voiceover:motive.close}:motive?.key==='connector'?{voiceover:'Photograph your connector before you order.'}:
       motive?.key==='trace'?{voiceover:'No marking? Ask the seller first.'}:
       motive?.key==='geometry'&&plan.disputed?{voiceover:'Measure your actual bed length before ordering.'}:{})}
  ];
  sourceActions(plan,motive,beats);
  return beats;
}

// Reserve the display copy before prompting. The writer only gets the action,
// not the number to pronounce or a size it can turn into a measurement.
const portSize=/\b\d+(?:\.\d+)?\s*(?:"|″|inch(?:es)?\b|mm\b|cm\b|英寸|毫米|厘米)/gi;
const portLine=s=>/receiver|socket|connector|thread|adapter|接口/i.test(s)&&s.match(portSize);
export function reserveCaption(plan,angle,task){
  if(!plan.beats||/读出|逐字念|念出|口播.{0,8}(?:编号|零件号|尺寸)/.test(task))return task;
  const label=plan.subtitle.filter(portLine);
  const code=angle.key==='trace'&&!label.length?plan.seller.identifiers[0]:'';
  if(!label.length&&!code){
    if(plan.motive)plan.seller.identifiers=[];
    return task;
  }
  const caption=[...label,code?'Reference: '+code:''].filter(Boolean).join(' · ');
  plan.caption=caption;
  plan.subtitle=plan.subtitle.filter(s=>!label.includes(s));
  const identifiers=plan.seller.identifiers;
  const redact=s=>{
    let text=s;
    for(const k of identifiers)text=text.replaceAll(k,'参考编号');
    if(label.length)text=text.replace(portSize,'');
    return text.trim();
  };
  plan.title=redact(plan.title);
  plan.buyer={question:redact(plan.buyer.question),scene:redact(plan.buyer.scene)};
  plan.seller.identifiers=[];
  if(plan.motive&& !['connector','trace'].includes(plan.motive.key)){
    plan.beats[1].visual=plan.motive.proof+(plan.subtitle.length?'。资料字幕「'+plan.subtitle.join('」「')+'」':'');
    return redact(task);
  }
  if(angle.key==='trace'&&plan.motive?.close){
    plan.beats[1].voiceover='Read each character against the original label.';
    return redact(task);
  }
  plan.beats[1].visual=label.length?
    '将静置样件放在商品原页截图旁，圈出原页的接口要求。资料字幕由工作台另排，不展示插接结果。':
    '拍旧件标识与资料编号的核对位置，参考编号由工作台加在资料一侧。';
  if(plan.subtitle.length)plan.beats[1].visual+='。资料字幕「'+plan.subtitle.join('」「')+'」';
  plan.beats[1].voiceover=label.length?'What type of connector does your setup require?':'Read the two numbers side by side.';
  if(label.length&&plan.motive?.key==='connector'){
    Object.assign(plan.beats[1],{planned:true,voiceover_zh:'你现有的设备需要哪种接口？',visible_result:'只在商品原页截图上圈出接口条件，未实测适配'});
  }
  return redact(task);
}

export function placeCaption(work,script){
  const {caption,beats}=work.script_plan||{};
  const shot=script?.shots?.[1];
  // These fields were already authored in the shooting plan, before inference.
  // A generated translation cannot broaden the scope of an omitted accessory.
  if(Array.isArray(beats)&&beats.length===3&&script?.shots?.length===3){
    for(const [i,beat] of beats.entries()){
      const scene=script.shots[i];
      if(!scene||typeof scene.visual!=='string'||!scene.visual.trim())continue;
      if(i>0&&beat?.planned===true&&[beat.visual,beat.voiceover,beat.voiceover_zh,beat.visible_result].every(x=>typeof x==='string'&&x.trim())){
        const {visual,voiceover,voiceover_zh,visible_result}=beat;
        Object.assign(scene,{visual,voiceover,voiceover_zh,visible_result});
        if(i===2)Object.assign(script,{cta_line:voiceover,cta_line_zh:voiceover_zh});
      }
      if(typeof beat?.visual==='string'&&/[一-龥]/.test(beat.visual)&&!/[一-龥]/.test(scene.visual))scene.visual=beat.visual;
    }
    const lead=beats[0],alternate=script.hook_ab_variants?.[0],opening=script.shots[0];
    if(!work.locked_opening&&!work.prior_draft&&opening&&alternate&&lead?.alternative&&
        [lead.voiceover,lead.voiceover_zh,lead.alternative.hook_line,lead.alternative.hook_line_zh].every(x=>typeof x==='string'&&x.trim())){
      const {voiceover,voiceover_zh}=lead;
      Object.assign(opening,{voiceover,voiceover_zh,visual:lead.visual});
      if(lead.visible_result&&lead.pacing_cue){
        const m=work.script_plan.motive;
        Object.assign(opening,{visible_result:lead.visible_result,pacing_cue:lead.pacing_cue,shot_size:'近景',camera_move:'固定机位'});
        if(m){
          Object.assign(script,{hook_reason:m.question,cta_reason:m.decision,sab:{situation:m.question,product_action:m.proof,user_benefit:m.decision}});
          Object.assign(alternate,{mechanism:m.b,reason:m.question,target_shift:m.decision});
        }
      }
      Object.assign(script,{hook_line:voiceover,hook_line_zh:voiceover_zh});
      Object.assign(alternate,{hook_line:lead.alternative.hook_line,hook_line_zh:lead.alternative.hook_line_zh});
    }
    // Production uses the first and last spoken lines. Derive their report labels from
    // those same shots so a translated summary or extra prefix cannot become a second instruction.
    if(!work.locked_opening&&!work.prior_draft&&work.creative_requirements?.opening_pair){
      for(const [name,scene] of [['hook_line',opening],['cta_line',script.shots[2]]]){
        if(clean(scene?.voiceover))script[name]=scene.voiceover;
        if(clean(scene?.voiceover_zh))script[name+'_zh']=scene.voiceover_zh;
      }
    }
    const label=beats[1]?.visible_result;
    if(shot&&typeof label==='string'&&work.script_plan.subtitle?.some(s=>label==='商品原页写明「'+s+'」'&&shot.visual?.includes(s)))shot.visible_result=label;
  }
  if(typeof caption!=='string'||!caption||typeof shot?.visual!=='string'||!shot.visual.trim())return;
  shot.source_caption=caption;
  shot.visual+='　商品资料字幕「'+caption+'」';
}
