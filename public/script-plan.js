import {sourceBoundaries,sourceRows} from './source-boundaries.js';

const clean=s=>typeof s==='string'?s.trim():'';
const material=/(?:^|[\r\n。;；，,])\s*(?:商品资料|商品说明|说明节选|用户反馈|用户评论|买家评论|评论原文|参考来源|参考链接|资料来源|资料|证据|卖家标注|卖家说明|商品标题|规格|描述|标题|详情|说明|商品页|产品页|商品链接)[:：]/;
const uniq=values=>[...new Set(values.filter(Boolean))];
const reasons=rows=>uniq(rows.map(x=>x.reason));
export function planSummary({required,withheld,measured}){
  const lines=[];
  if(required.length)lines.push('画面保留资料限定「'+required.map(x=>x.text).join('」「')+'」');
  if(measured.length)lines.push('按 '+measured.length+' 条实测记录写稿');
  if(withheld.length)lines.push(...reasons(withheld).map(s=>s.split('，')[0]+'，先不写入'));
  return lines.join('。');
}
export const previewPlan=item=>planSummary(sourceBoundaries(item));

// Only copy short identity cues to the director. Full source lines stay on the work record.
function details(item){
  const labels=sourceRows(item).filter(r=>r.kind==='seller').map(r=>r.text);
  const cues=/\b(?:(?:19|20)\d{2}\s*[-–—]\s*(?:19|20)\d{2}|[24][- ]door (?:sedan|coupe)|(?:crew|extended|regular)(?:\/extended)? cab|single double din|stake holes|buckles|rivets|harness|antenna|mesh base|bracket|upper (?:and|&) lower|painted (?:dark )?(?:gray|black)|silver|fold-up)\b/gi;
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
  const task=clean(item.brief).split(material,1)[0].replace(/https?:\/\/\S+/ig,'').replace(item.title,()=>remove(item.title));
  const plan={
    title:remove(item.title),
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
    卖家标注仅供核对:p.seller?.cues,
    仅作标签特写不得念出的参考编号:p.seller?.identifiers,
    已核实商品事实:p.measured?.length?p.measured:'没有实测，仅能展示可见细节和核对动作',
    第二镜必须出现的卖家限定字幕:p.subtitle,
    核对动作:p.disputed?'货箱长度有争议，提醒自行核对长度，不出现读数。':undefined,
    锁定首句:work.locked_opening,
    仅供修订的上版草稿:work.prior_draft?.shots?work.prior_draft:undefined
  };
}
export const directingRules=`画面是待拍计划。把商品名当作识别线索，卖家标注仅用于展示资料和提出核对问题。没有实测时，拍静态样品、手指比对和标签，不能编造拆装步骤、内部结构、工具、易用性、性能或适配结论。实测只允许描述记录中的条件和结果，其他细节仍按未实测处理。原件编号只拍不念，不假定样品上印有编号。
第二镜 visual 里写出每条限定字幕，注明来自商品资料。英文市场逐字保留英文，其他语种准确翻译。空数组时跳过。配件限制仅指原文点名的那一个部件，保留颜色、部位和单复数，画面也禁止扩大到整套、全部或其他配件。正文请用一个具体动作解释这条限制会影响什么选择。无字幕时展示本品独有可见细节。年份不代表都能装。若已有指定分镜或锁定正文，在对应证据镜内保留限定，不得改动指定台词。`;

export const pairedScript=`只交一份脚本。一个动作引出一个具体买家疑问，再让观众看到自己可以怎样核对，最后一句给选择依据。节奏自然，用目标市场口语，镜头动作和中文对照用中文。各镜连续衔接，给出景别、运镜、切点、可见结果，结尾不另写备选。
首镜只有 A 一句，hook_line 与第一镜 voiceover 逐字相同。只在 hook_ab_variants 写唯一的 B，不能把 A 也放进去。B 必须不同，能接同一画面、同一正文。英文三秒首句 A 和 B 各写 3–5 个词，最多 7 词，数字和车型各算词。长型号和限制挪到第二镜字幕。若有锁定首句，两句必须逐字保留。末镜 voiceover 与 cta_line 一致。时间和语言以规格为准。
{"kind":"script","language":"","duration_seconds":0,"hook_line":"","hook_line_zh":"","hook_reason":"","hook_ab_variants":[{"label":"B","hook_line":"","hook_line_zh":"","mechanism":"","target_shift":"","recommend_tier":"neutral","reason":""}],"cta_line":"","cta_line_zh":"","cta_reason":"","cta_ab_variants":[],"sab":{"situation":"","product_action":"","user_benefit":""},"shots":[{"id":"S1","sab_layer":"S/A/B三选一","time_range":"0–3s","shot_size":"","camera_move":"","pacing_cue":"","visual":"","voiceover":"","voiceover_zh":"","objection":"","visible_result":"","sfx":""}],"constraints":[]}`;
