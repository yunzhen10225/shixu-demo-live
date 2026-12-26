import {assessScript} from './delivery-check.js';
import {creativeGoal} from './business.js';
import {checkScript, checkProduction} from './checks.js';
import {methods,recommendMethods,recommendStageSlots,computeMethodStats,STAGE_METHOD_GROUPS} from './methods.js';
import {demo as isDemoSample,observation,compareOpenings} from './attribution.js';
import {logScript,record} from './process-log.js';

export const tiers = {high_intent:'主动找品', hesitant:'犹豫待解', latent:'潜在需求'};
export const kinds = {voice:'情绪与原话',proof:'动作与证明',opening:'开头心理',staging:'置景与道具'};
export const active = (state,w,module) => state.results.find(r => r.workId === w.id && r.module === module && !r.stale && !r.failed && !r.id.startsWith('res-err-'));
const clean = v=>String(v??'').trim();
const normLineKey = v=>clean(v).toLowerCase().replace(/\s+/g,' ');
const normAiTier = v=>{
  const s=clean(v).toLowerCase();
  if(s==='manual')return 'manual';
  if(['avoid','not_recommended','bad','warn'].includes(s)||/不推荐|避坑|避免/.test(s))return 'avoid';
  if(['top','primary','best','priority'].includes(s)||/优先|强烈/.test(s))return 'top';
  if(['rec','recommended','good'].includes(s)||/推荐/.test(s))return 'rec';
  if(s==='neutral'||/备选/.test(s))return 'neutral';
  return '';
};
const enWordCount = line=>{
  const txt=clean(line);
  if(!txt||/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(txt))return null;
  return (txt.match(/\d+(?:[.,]\d+)*|[A-Za-z]+(?:['’][A-Za-z]+)*/g)||[]).length;
};
const shotWordBudget = (script,work)=>{
  if(!Array.isArray(script?.shots)||!script.shots.length)return {firstSec:0,firstMaxWords:null,lastSec:0,lastMaxWords:null};
  const checked=checkScript(script,{...(work?.creative_requirements||{}),proof:work?.strategy?.proof||'',focus:work?.strategy?.pain||''});
  const limit=checked.limit;
  const firstSec=checked.shots[0]?.seconds||0;
  const lastSec=checked.shots.at(-1)?.seconds||0;
  const firstMaxWords=limit&&firstSec>0?Math.floor(Math.min(3,firstSec)*limit/60+1e-7):null;
  const lastMaxWords=limit&&lastSec>0?Math.floor(lastSec*limit/60+1e-7):null;
  return {firstSec:Math.min(3,firstSec)||firstSec,firstMaxWords,lastSec,lastMaxWords};
};
export function rankScriptOpenings(script={},work={}){
  const activeHook=clean(script?.hook_line)||clean(script?.shots?.[0]?.voiceover);
  const activeKey=normLineKey(activeHook);
  const isZh=/^zh/i.test(clean(script?.language));
  const {firstSec,firstMaxWords}=shotWordBudget(script,work);
  const seen=new Set();
  const raw=[];
  if(activeHook){
    seen.add(activeKey);
    raw.push({
      key:'main',
      source:'ai_main',
      label:clean(script?.hook_label)||'本版主开头',
      mechanism:clean(script?.hook_mechanism)||'主推开头',
      line:activeHook,
      line_zh:clean(script?.hook_line_zh)||clean(script?.shots?.[0]?.voiceover_zh),
      target_shift:'',
      ai_tier:normAiTier(script?.hook_tier)||'top',
      reason:clean(script?.hook_reason),
      isAdopted:true,
      isFallback:Boolean(script?.hook_is_fallback),
      order:0
    });
  }
  const variants=Array.isArray(script?.hook_ab_variants)?script.hook_ab_variants:[];
  let aiVariantCount=0;
  let storedFallbackCount=0;
  variants.forEach((v,idx)=>{
    const line=clean(v?.hook_line);
    const k=normLineKey(line);
    if(!line||seen.has(k))return;
    seen.add(k);
    const isFallback=Boolean(v?.is_fallback);
    if(isFallback)storedFallbackCount++; else aiVariantCount++;
    raw.push({
      key:`var-${idx}`,
      variantIndex:idx,
      source:isFallback?'fallback':'ai_variant',
      label:clean(v?.label)||`备选开头 ${String.fromCharCode(65+idx)}`,
      mechanism:clean(v?.mechanism)||'A/B 单变量开头',
      line,
      line_zh:clean(v?.hook_line_zh),
      target_shift:clean(v?.target_shift),
      ai_tier:normAiTier(v?.recommend_tier||v?.tier),
      reason:clean(v?.reason),
      isAdopted:k===activeKey,
      isFallback,
      order:raw.length
    });
  });
  if(aiVariantCount===0&&storedFallbackCount===0&&activeHook){
    const fallbacks=isZh?[
      {label:'视觉悬念开场',mechanism:'结果悬念',line:'先看这一步的变化。',line_zh:'先看这一步的变化。',target_shift:'用动作结果制造停滑悬念',ai_tier:'rec',reason:'短句直指画面变化，前 3 秒停滑更直接'},
      {label:'痛点直问开场',mechanism:'处境提问',line:'你是不是也常遇到这麻烦？',line_zh:'你是不是也常遇到这麻烦？',target_shift:'用共鸣提问切入真实使用处境',ai_tier:'neutral',reason:'共鸣提问切入，自然承接首镜痛点画面'},
      {label:'常规介绍对照',mechanism:'常规开场',line:'大家好今天给大家介绍一款好物。',line_zh:'大家好今天给大家介绍一款好物。',target_shift:'常规介绍口吻（对照项）',ai_tier:'avoid',reason:'偏常规介绍或广告感开场，前 3 秒冷启动易滑走（对照项，仍可自选）'}
    ]:[
      {label:'视觉悬念开场',mechanism:'结果悬念',line:'Watch what happens next.',line_zh:'看接下来发生了什么。',target_shift:'用视觉动作制造停滑悬念',ai_tier:'rec',reason:'4 词极简悬念钩子，直接把注意力引向首镜实拍动作'},
      {label:'痛点直问开场',mechanism:'处境提问',line:'Still dealing with this?',line_zh:'还在被这个问题折腾吗？',target_shift:'用共鸣提问切入真实困扰处境',ai_tier:'neutral',reason:'4 词共鸣提问，自然带出首镜痛点画面'},
      {label:'常规介绍对照',mechanism:'常规开场',line:'Hi guys check out this item.',line_zh:'大家好来看看这个好物。',target_shift:'常规介绍口吻（对照项）',ai_tier:'avoid',reason:'偏常规介绍或广告感开场，前 3 秒冷启动易滑走（对照项，仍可自选）'}
    ];
    fallbacks.forEach((fb,idx)=>{
      const k=normLineKey(fb.line);
      if(seen.has(k))return;
      seen.add(k);
      raw.push({key:`hfb-${idx}`,source:'fallback',...fb,isAdopted:false,isFallback:true,order:raw.length});
    });
  }
  const audTier=clean(work?.strategy?.tier||work?.user_choices?.tier_key);
  const scored=raw.map(item=>{
    let score=item.ai_tier==='top'?8:item.ai_tier==='rec'?5:(item.ai_tier==='neutral'||item.ai_tier==='manual')?2:item.ai_tier==='avoid'?-8:(item.order===0?6:item.order===1?4:item.order===2?2:0);
    const words=enWordCount(item.line);
    const weakOpener=/^(?:hi|hey|hello)\s+(?:guys|everyone)|check out this|today i want to|in this video|大家好|今天给大家介绍|给大家推荐/i.test(item.line);
    const overBudget=words!=null&&firstMaxWords!=null&&words>firstMaxWords;
    if(weakOpener){
      score-=10;
    }else if(overBudget){
      score-=7;
    }else if(words!=null){
      if(words<=7)score+=2.5;
      else if(words<=9)score+=0.5;
      else if(words>=11)score-=3.5;
    }
    const hay=`${item.mechanism} ${item.target_shift} ${item.line} ${item.line_zh}`;
    let tierHit=false;
    if(!weakOpener&&!overBudget){
      if(audTier==='hesitant'&&/顾虑|怀疑|质疑|反常识|对比|实测|真的|怕|worth|really|actually|still|\?/i.test(hay)){score+=2;tierHit=true;}
      else if(audTier==='high_intent'&&/对比|痛点|直给|改善|教程|省事|省空间|compare|stop|fit|better|space/i.test(hay)){score+=2;tierHit=true;}
      else if(audTier==='latent'&&/悬念|场景|情景|反转|麻烦|ever|hate|tired|pain/i.test(hay)){score+=2;tierHit=true;}
    }
    let reason=item.reason;
    if(!reason){
      if(weakOpener||item.ai_tier==='avoid'){
        reason='偏常规介绍或广告感开场，前 3 秒冷启动易滑走';
      }else{
        const parts=[
          words!=null&&words<=7&&!overBudget?`3 秒内精炼（${words} 词）`:words!=null&&words>=11&&!overBudget?`词数偏长（${words} 词，易超 3 秒）`:'',
          tierHit&&tiers[audTier]?`贴合「${tiers[audTier]}」人群`:'',
          item.target_shift||(item.ai_tier==='manual'?'人工自定义开头，可结合首镜画面试读验证':item.order===0?'紧扣当前购买动机直给画面冲突，停滑更稳':'同一动机换角度表达，适合做 3s 留存对照')
        ].filter(Boolean);
        reason=parts.join(' · ');
      }
    }
    if(overBudget){
      const budgetNote=`超出首镜 ${firstSec}s 语速上限（${words}/${firstMaxWords} 词），采用后需精简字数或加长首镜`;
      reason=reason?`${budgetNote} · ${reason}`:budgetNote;
    }
    return {...item,words,overBudget,weakOpener,score:Math.round(score*10)/10,reason};
  }).sort((a,b)=>b.score-a.score||a.order-b.order);
  return scored.map((item,idx,arr)=>{
    const isAvoid=item.ai_tier==='avoid'||item.weakOpener||item.score<=-2||(arr.length>=4&&idx===arr.length-1&&item.score<=2);
    const tier=isAvoid?'avoid':idx===0?'top':(idx===1&&item.score>=3)?'rec':'neutral';
    const badge=tier==='top'?'🔥 优先推荐':tier==='rec'?'✨ 推荐备选':tier==='avoid'?'⚠️ 暂不推荐':'普通备选';
    return {...item,rank:idx+1,tier,badge};
  });
}
export function rankScriptEndings(script={},work={}){
  const activeCta=clean(script?.cta_line)||clean(script?.shots?.at(-1)?.voiceover);
  const activeKey=normLineKey(activeCta);
  const isZh=/^zh/i.test(clean(script?.language));
  const {lastSec,lastMaxWords}=shotWordBudget(script,work);
  const seen=new Set();
  const raw=[];
  if(activeCta){
    seen.add(activeKey);
    raw.push({
      key:'main',
      source:'ai_main',
      label:clean(script?.cta_label)||'本版主结尾',
      mechanism:clean(script?.cta_mechanism)||'主推收口',
      line:activeCta,
      line_zh:clean(script?.cta_line_zh)||clean(script?.shots?.at(-1)?.voiceover_zh),
      target_shift:'',
      ai_tier:normAiTier(script?.cta_tier)||'top',
      reason:clean(script?.cta_reason),
      isAdopted:true,
      isFallback:Boolean(script?.cta_is_fallback),
      order:0
    });
  }
  const variants=Array.isArray(script?.cta_ab_variants)?script.cta_ab_variants:[];
  let aiVariantCount=0;
  let storedFallbackCount=0;
  variants.forEach((v,idx)=>{
    const line=clean(v?.cta_line);
    const k=normLineKey(line);
    if(!line||seen.has(k))return;
    seen.add(k);
    const isFallback=Boolean(v?.is_fallback);
    if(isFallback)storedFallbackCount++; else aiVariantCount++;
    raw.push({
      key:`cta-${idx}`,
      variantIndex:idx,
      source:isFallback?'fallback':'ai_variant',
      label:clean(v?.label)||`备选结尾 ${String.fromCharCode(65+idx)}`,
      mechanism:clean(v?.mechanism)||'A/B 单变量结尾',
      line,
      line_zh:clean(v?.cta_line_zh),
      target_shift:clean(v?.target_shift),
      ai_tier:normAiTier(v?.recommend_tier||v?.tier),
      reason:clean(v?.reason),
      isAdopted:k===activeKey,
      isFallback,
      order:raw.length
    });
  });
  if(aiVariantCount===0&&storedFallbackCount===0&&activeCta){
    const fallbacks=isZh?[
      {label:'轻动作引导',mechanism:'低门槛动作引导',line:'点下方链接看看实物细节。',line_zh:'点下方链接看看实物细节。',target_shift:'降低下单门槛，先带进商品详情看细节',ai_tier:'rec',reason:'低门槛看细节引导，承接前文实拍证据，点击阻力更小'},
      {label:'顾虑核对收口',mechanism:'核实规格引导',line:'点下方链接核对完整规格和用法。',line_zh:'点下方链接核对完整规格和用法。',target_shift:'把注意力引向核对尺寸与用法，适合犹豫型买家',ai_tier:'neutral',reason:'用核对规格承接实拍证明，帮助犹豫人群迈出下一步'},
      {label:'硬广催单对照',mechanism:'强促单口吻',line:'现在立刻下单买它！',line_zh:'现在立刻下单买它！',target_shift:'强促单催买口吻（对照项）',ai_tier:'avoid',reason:'硬广催单感偏重，冷启动易引发反感跳出（对照项，仍可自选）'}
    ]:[
      {label:'轻动作引导',mechanism:'低门槛动作引导',line:'Check the details below.',line_zh:'点下方查看实物细节。',target_shift:'降低下单门槛，先带进商品卡看细节',ai_tier:'rec',reason:'低门槛看细节引导（4 词），承接前文实拍证据，点击阻力更小'},
      {label:'顾虑核对收口',mechanism:'核实规格引导',line:'See full specs linked below.',line_zh:'点下方链接核对完整规格。',target_shift:'适合犹豫型买家核对尺寸与细节',ai_tier:'neutral',reason:'用核对规格承接实拍证明（5 词），帮助犹豫人群进一步确认'},
      {label:'硬广催单对照',mechanism:'强促单口吻',line:'Buy this right now!',line_zh:'现在立刻下单买它！',target_shift:'强促单口吻（对照项）',ai_tier:'avoid',reason:'硬广催单感偏重，冷启动易引发反感跳出（对照项，仍可自选）'}
    ];
    fallbacks.forEach((fb,idx)=>{
      const k=normLineKey(fb.line);
      if(seen.has(k))return;
      seen.add(k);
      raw.push({key:`fb-${idx}`,source:'fallback',...fb,isAdopted:false,isFallback:true,order:raw.length});
    });
  }
  const scored=raw.map(item=>{
    let score=item.ai_tier==='top'?8:item.ai_tier==='rec'?5:(item.ai_tier==='neutral'||item.ai_tier==='manual')?2:item.ai_tier==='avoid'?-8:(item.order===0?6:item.order===1?4:item.order===2?2:0);
    const words=enWordCount(item.line);
    const hardSell=/buy (?:it |this )?right now|order right now|hurry up|don'?t wait|立刻下单|赶紧抢|错过后悔|马上买/i.test(item.line);
    const overBudget=words!=null&&lastMaxWords!=null&&words>lastMaxWords;
    if(hardSell){
      score-=10;
    }else if(overBudget){
      score-=7;
    }else if(words!=null){
      if(words<=8)score+=1.5;
      else if(words>=14)score-=2.5;
    }
    const lowFriction=/check|details|link|specs|see|try|点下方|查看|核对|了解|看看/i.test(`${item.line} ${item.line_zh}`);
    if(lowFriction&&!hardSell&&!overBudget)score+=1.5;
    let reason=item.reason;
    if(!reason){
      if(hardSell||item.ai_tier==='avoid')reason='硬广催单感偏重，冷启动易引发反感跳出';
      else if(item.ai_tier==='manual')reason='人工自定义结尾，可结合末镜时长试读验证';
      else if(item.order===0)reason='自然承接前文可见结果，低阻力引导点击核查';
      else reason=item.target_shift||'同场景换一种收口语气，可按转化目标自选';
    }
    if(overBudget){
      const budgetNote=`超出末镜 ${lastSec}s 语速上限（${words}/${lastMaxWords} 词），采用后需精简字数或加长末镜`;
      reason=reason?`${budgetNote} · ${reason}`:budgetNote;
    }
    return {...item,words,overBudget,hardSell,score:Math.round(score*10)/10,reason};
  }).sort((a,b)=>b.score-a.score||a.order-b.order);
  return scored.map((item,idx,arr)=>{
    const isAvoid=item.ai_tier==='avoid'||item.hardSell||item.score<=-2||(arr.length>=4&&idx===arr.length-1&&item.score<=2);
    const tier=isAvoid?'avoid':idx===0?'top':(idx===1&&item.score>=3)?'rec':'neutral';
    const badge=tier==='top'?'🔥 优先推荐':tier==='rec'?'✨ 推荐备选':tier==='avoid'?'⚠️ 暂不推荐':'普通备选';
    return {...item,rank:idx+1,tier,badge};
  });
}
const uid = type => type+'-'+crypto.randomUUID();
const now = ()=>new Date().toISOString();
const requireValue = (ok,msg)=>{if(!ok)throw new Error(msg);};
const chain = ['needs','script','production','review'];
const filled = v=>!!clean(v) && !/^(?:无|暂无|缺失|不详|未提供|未确认|没有|待定|待补.*|待核.*|未知|[—-]+|n\/?a|none|unknown)$/i.test(clean(v));
export const readyEvidence = s=>[s.pain,s.scene,s.priority,s.proof,s.marketSignal,s.sources].every(filled);
export function buildAutoStrategyFromNeeds(w, needsStruct, chosen = {}, methodIds = [], opts = {}) {
  const prior = w?.strategy || {};
  const pain = chosen?.selected_pains?.[0] || null;
  const scene = chosen?.selected_scene || null;
  const angle = chosen?.selected_angle || null;
  const sab = needsStruct?.sab || {};
  const stage = needsStruct?.stage0_verdict || null;
  const r3 = needsStruct?.audience?.readiness_3q || {};
  const tier = tiers[chosen?.tier_key] ? chosen.tier_key : (tiers[prior.tier] ? prior.tier : 'high_intent');
  const painText = clean(pain?.summary_zh) || clean(pain?.tag) || clean(prior.pain);
  const sceneText = clean(scene?.scene_name) || clean(prior.scene) || (filled(sab.situation) ? clean(sab.situation).slice(0, 80) : '');
  const painChanged = Boolean(clean(prior.pain) && painText && clean(prior.pain) !== painText);

  let priority = clean(angle?.priority);
  if (!priority && filled(prior.priority) && !painChanged) priority = clean(prior.priority);
  if (!priority) {
    const sabParts = [
      filled(sab.situation) ? `先拍${clean(sab.situation)}` : '',
      filled(sab.product_action) ? `再亮${clean(sab.product_action)}` : '',
      filled(sab.user_benefit) ? `最后给${clean(sab.user_benefit)}` : ''
    ].filter(Boolean);
    if (sabParts.length) priority = sabParts.join('，');
  }
  if (!priority && painText) priority = `先回应「${painText.slice(0, 28)}」，再实拍演示核心使用动作与结果`;

  let sources = (!painChanged && filled(prior.sources)) ? clean(prior.sources) : '';
  if (!sources) {
    const lines = [];
    if (clean(pain?.quote_original)) {
      const directUrl = pain.source_url && !pain.source_is_search ? ` ${clean(pain.source_url)}` : '';
      lines.push(`${clean(pain.quote_original)}${directUrl}`);
    } else if (pain?.source_url && !pain.source_is_search) {
      lines.push(`${clean(pain.tag) || clean(pain.summary_zh) || '调研来源'} ${clean(pain.source_url)}`);
    }
    if (!lines.length && Array.isArray(needsStruct?.grounded_sources)) {
      for (const src of needsStruct.grounded_sources.slice(0, 2)) {
        if (clean(src?.url)) lines.push(`${clean(src.title) || '调研来源'} ${clean(src.url)}`);
      }
    }
    if (!lines.length && filled(prior.sources)) lines.push(clean(prior.sources));
    if (!lines.length && painText) {
      lines.push(`调研线索（待复核）：${clean(pain?.source_platform) ? clean(pain.source_platform) + ' · ' : ''}${painText}`);
    }
    sources = lines.join('\n');
  }

  let proof = filled(prior.proof) ? clean(prior.proof) : '';
  if (!proof && filled(r3.how_prove)) proof = clean(r3.how_prove);
  if (!proof && filled(sab.product_action)) proof = clean(sab.product_action);
  if (!proof && filled(w?.brief)) proof = clean(w.brief).slice(0, 240);
  if (!proof && filled(scene?.usage_context || scene?.visual_details)) {
    proof = `待实拍验证动作：${clean(scene.usage_context || scene.visual_details).slice(0, 180)}`;
  }
  if (!proof && (clean(w?.title) || painText)) {
    proof = `围绕「${clean(w?.title) || '当前商品'}」实拍展示核心动作（具体效果以实拍为准）`;
  }

  let marketSignal = filled(prior.marketSignal) ? clean(prior.marketSignal) : '';
  if (!marketSignal && stage) {
    const parts = [
      filled(stage.competitor_stage) ? `竞品阶段：${clean(stage.competitor_stage)}` : '',
      filled(stage.dividend_type) ? `机会：${clean(stage.dividend_type)}` : '',
      filled(stage.rationale) ? clean(stage.rationale) : ''
    ].filter(Boolean);
    if (parts.length) marketSignal = parts.join(' · ').slice(0, 220);
  }
  if (!marketSignal) {
    const meta = [clean(needsStruct?.routing?.category), clean(w?.market), clean(w?.platform)].filter(Boolean).join(' · ');
    marketSignal = meta ? `${meta} 探索期试测（待补竞品与渠道数据）` : '探索期试测（待补竞品阶段与渠道数据）';
  }

  const needsAllowed = STAGE_METHOD_GROUPS.needs;
  const cleanMethods = [...new Set(Array.isArray(methodIds) ? methodIds : [])]
    .filter(id => { const m = methods.find(x => x.id === id); return m && needsAllowed.includes(m.group); })
    .slice(0, 5);
  const decision = opts.approve
    ? '推进'
    : (clean(prior.decision) || (stage?.decision === '推进' ? '推进' : '待补证'));

  return {
    ...prior,
    round: String(prior.round || 1),
    tier,
    pain: painText,
    scene: sceneText,
    priority,
    sources,
    proof,
    marketSignal,
    metric: filled(prior.metric) ? clean(prior.metric) : '同渠道 72 小时商品点击率与 3 秒留存',
    decision,
    ...(cleanMethods.length ? { methodIds: cleanMethods } : {})
  };
}
const options = w => ({...w.creative_requirements, proof:w.strategy?.proof||'', focus:w.strategy?.pain||''});
export function invalidate(state,w,from) {
  const steps = chain.slice(Math.max(0,chain.indexOf(from)));
  for(const r of state.results) if(r.workId===w.id && steps.includes(r.module)) r.stale=true;
  if(steps.includes('script') && w.strategy){
    delete w.strategy.reviewEvidence;
    delete w.strategy.reviewNotes;
    delete w.strategy.reviewSnapshot;
  }
  if(from==='needs') {w.research_approved=false; delete w.user_choices;}
}

export function chooseMethods(w,module=w.module,state=null,limit=5) {
  const s=w.strategy||{};
  const stats=state?computeMethodStats(state):null;
  const strictStage=Object.hasOwn(STAGE_METHOD_GROUPS,module);
  const stagePicked=Array.isArray(s.stageMethods?.[module])?s.stageMethods[module]:null;
  const ids=stagePicked&&stagePicked.length?stagePicked:(s.methodIds||[]);
  return recommendMethods({title:w.title,brief:w.brief,module,tier:s.tier,pain:s.pain,scene:s.scene,ids,strictStage},limit,stats);
}
export function stagePickedMethods(w,module=w.module,state=null) {
  const s=w.strategy||{};
  const allowed=STAGE_METHOD_GROUPS[module];
  if (allowed) {
    const rawSaved=Array.isArray(s.stageMethods?.[module])&&s.stageMethods[module].length
      ? s.stageMethods[module]
      : (Array.isArray(s.methodIds)?s.methodIds:[]);
    const saved=[...new Set(rawSaved)].filter(id=>{const m=methods.find(x=>x.id===id);return m&&allowed.includes(m.group);}).slice(0,5);
    if (saved.length) return saved;
    const stats=state?computeMethodStats(state):null;
    const slots=recommendStageSlots({title:w.title,brief:w.brief,module,tier:s.tier,pain:s.pain,scene:s.scene},stats,3);
    const defaults=[...new Set(slots.map(sl=>sl.candidates[0]?.method?.id).filter(Boolean))];
    if (defaults.length) return defaults;
    return chooseMethods(w,module,state,2).map(m=>m.id);
  }
  return chooseMethods(w,module,state,5).map(m=>m.id);
}
export function matched(state,w,result) {
  return state.snapshots.filter(x=>x.work_id===w.id && x.result_id && x.result_id===result?.id && !isDemoSample(x))
    .sort((a,b)=>Date.parse(b.captured_at)-Date.parse(a.captured_at));
}
export function reviewSnapshot(state,w,script=active(state,w,'script')){
  const rows=matched(state,w,script);
  const pick=w.strategy?.reviewSnapshot;
  if(pick!==undefined)return rows.find(s=>s.id===pick)||null;
  return rows.length===1?rows[0]:null;
}
export function checks(state,w,module=w.module){
  const r=active(state,w,module);
  const script=active(state,w,'script');
  const errors=[], warnings=[];
  const s=w.strategy||{};
  let metrics;
  if(module==='needs'){
    if(!w.research_approved || !s.pain || !s.scene || !s.priority || !s.tier) errors.push('先选定一个购买动机，确认场景和卖点顺序。');
    if(s.decision!=='推进'||!readyEvidence(s)) errors.push('补齐渠道判断、需求出处与商品事实后再选择推进。');
  }else if(module==='script'||module==='production'){
    if(!script?.structured) errors.push('需要当前方向的分镜脚本。');
    else{
      metrics=assessScript(script.structured,options(w));
      errors.push(...metrics.errors);warnings.push(...metrics.warnings);
      if(module==='production'){
        if(!r?.structured) errors.push('当前脚本还没有制作单。');
        else{
          const p=checkProduction(r.structured,script.structured,options(w));
          errors.push(...p.errors); warnings.push(...p.warnings);
          if(r.script_id && r.script_id!==script.id) errors.push('脚本版本已变，需更新制作单。');
        }
      }
    }
  } else if(!r) errors.push('请先完成当前阶段。');
  const criteria = {
    needs:['需求原文和出处已核对','同款商品动作有依据','已选人群、触发情境和卖点顺序'],
    script:['首句与购买动机一致','动作与证明能在对应镜头完成','已按时长试读口播'],
    production:['制作单与脚本逐镜一致','实拍证明与 AI 示意已区分'],
    review:['核对了发布版本、原片和数据窗口','已区分执行偏差与内容假设']
  };
  const requirements=(criteria[module]||['已核实来源与适用范围']).map((label,i)=>({id:module+'-'+i,label}));
  return {can_advance:!errors.length,invalid_reason:errors[0]||'',metrics,preflight:{issues:[...new Set(errors)],warnings:[...new Set(warnings)],requirements:w.creative_requirements},requirements,receipt:null,fingerprint:[w.id,module,r?.id||w.revision].join("/")};
}
export function runIssue(state,w,target) {
  if(target==='script' && (w.product_workflow||w.strategy?.tier||active(state,w,'needs'))) return checks(state,w,'needs').invalid_reason;
  if(target==='production') return checks(state,w,'script').invalid_reason;
  return '';
}
export function prepare(state,w){
  const refs=(state.assets||[]).filter(a=>(w.asset_ids?.includes(a.id)||Object.values(w.creative_reference_plan||{}).some(x=>x?.reference_id===a.id))&&a.status!=='rejected'&&a.use_status!=='rejected'&&!a.rejected_at)
    .map(a=>({title:a.title,note:String(a.note||'').slice(0,1000),source_url:/^https?:\/\//i.test(a.source_url)?a.source_url:''}));
  const strictStage=Object.hasOwn(STAGE_METHOD_GROUPS,w.module);
  const strategy={...w.strategy,methodIds:stagePickedMethods(w,w.module,state),strictStage};
  if(w.module==='review')strategy.feedback=[strategy.feedback,strategy.reviewNotes].filter(Boolean).join('\n');
  const script=active(state,w,'script');
  const list=['needs','script','production','breakdown','review','ads','shop']
    .filter(m=>m!==w.module).map(m=>active(state,w,m)).filter(Boolean);
  const previous_results=list.filter(r=>r.module==='review'||!chain.includes(w.module)||chain.indexOf(r.module)<chain.indexOf(w.module))
    .map(({id,module,structured,report,summary,revision})=>({id,module,structured,report,summary,revision}));
  const {generated_frames,review_log,comparisonVideos,...safe}=w;
  const prior=state.results.find(r=>r.id===w.previous_id&&r.workId===w.parent_id&&!r.failed&&r.module===w.module);
  if(prior)safe.prior_draft=String(prior.report||prior.summary||'').slice(0,6000);
  const creative=creativeGoal(state,w.id);
  if(creative)safe.brief=[safe.brief,creative].filter(Boolean).join('\n');
  const snap=reviewSnapshot(state,w,script);
  if(w.module==='review'){
    const note=snap?observation(snap):null;
    safe.brief=(safe.brief||'')+(snap?'\n本版发布记录（空值未知）：'+JSON.stringify(snap, (key,value) => key === 'prior_captures' ? undefined : value):'')+
      '\n'+(note?.ready?'仅作该版本的描述性观察。':note?.reason||'未选定唯一发布快照，不作数据归因。')+
      '请区分人工核片、实际指标和推测，列出其他可能解释，不得把建议写成已验证的原因。';
  }
  return {work:{...safe,strategy,references:refs},previous_results};
}

function addResult(state,w,module,data){
  invalidate(state,w,module);
  w.module=module; w.status='ready';w.revision++;
  const r={...data,workId:w.id,id:uid('res-edit'),module,revision:w.revision,status:'ready',stale:false,created_at:now(),strategy:structuredClone(w.strategy||{})};
  state.results.unshift(r);
  return r;
}
function scriptText(sc){
  return ['## 当前分镜 · '+sc.duration_seconds+' 秒',...sc.shots.map(sh=>[sh.id,sh.time_range,sh.visual,sh.voiceover,sh.visible_result,sh.sfx].filter(Boolean).join(' · ')),...(sc.constraints||[])].join('\n\n');
}
export function editScript(state,w,body) {
  const old=active(state,w,'script');
  requireValue(old?.structured?.shots?.length && old.id===body.result_id,'请从当前有效版本修改脚本。');
  const sc=structuredClone(old.structured);
  const isHook=body.hook_line!=null;
  const isCta=!isHook && body.cta_line!=null;
  if(isHook){
    const hook=clean(body.hook_line);
    const base=clean(sc.hook_line);
    requireValue(hook && normLineKey(hook)!==normLineKey(base),'请选择另一个开头。');
    requireValue(clean(sc.shots[0].voiceover)===base && base,'请先把首镜口播和开头统一。');
    const oldHookZh=clean(sc.hook_line_zh)||clean(sc.shots[0]?.voiceover_zh);
    const extraHookFallbacks=Array.isArray(body.fallback_hook_variants)?body.fallback_hook_variants:[];
    const hookPool=[...(Array.isArray(sc.hook_ab_variants)?sc.hook_ab_variants:[]),...extraHookFallbacks];
    const pickedVar=hookPool.find(v=>normLineKey(v?.hook_line)===normLineKey(hook));
    const prevEntry={
      label:clean(sc.hook_label)||'原主开头',
      mechanism:clean(sc.hook_mechanism)||'原版主开头',
      hook_line:base,
      ...(oldHookZh?{hook_line_zh:oldHookZh}:{}),
      ...(clean(sc.hook_reason)?{reason:clean(sc.hook_reason)}:{}),
      ...(sc.hook_is_fallback?{is_fallback:true}:{}),
      recommend_tier:normAiTier(sc.hook_tier)||'top'
    };
    sc.shots[0].voiceover=hook;
    const nextZh=clean(body.hook_line_zh)||clean(pickedVar?.hook_line_zh);
    if(nextZh){sc.hook_line_zh=nextZh;sc.shots[0].voiceover_zh=nextZh;}
    else{delete sc.hook_line_zh;delete sc.shots[0].voiceover_zh;}
    const isCustomHook=!pickedVar&&!body.adopted&&!clean(body.recommend_tier);
    sc.hook_label=clean(body.hook_label)||clean(pickedVar?.label)||(isCustomHook?'自定义开头':'');
    sc.hook_mechanism=clean(body.hook_mechanism)||clean(pickedVar?.mechanism)||(isCustomHook?'人工定制':'');
    sc.hook_reason=clean(body.hook_reason)||clean(pickedVar?.reason)||'';
    sc.hook_tier=normAiTier(body.recommend_tier||pickedVar?.recommend_tier)||(isCustomHook?'manual':'');
    if(body.is_fallback||pickedVar?.is_fallback)sc.hook_is_fallback=true; else delete sc.hook_is_fallback;
    const seenH=new Set([normLineKey(hook),normLineKey(base)]);
    const restH=[];
    for(const v of hookPool){
      const k=normLineKey(v?.hook_line);
      if(!k||seenH.has(k))continue;
      seenH.add(k);
      restH.push({
        label:clean(v.label)||'备选开头',
        mechanism:clean(v.mechanism)||'单变量开头',
        hook_line:clean(v.hook_line),
        ...(clean(v.hook_line_zh)?{hook_line_zh:clean(v.hook_line_zh)}:{}),
        ...(clean(v.target_shift)?{target_shift:clean(v.target_shift)}:{}),
        ...(clean(v.reason)?{reason:clean(v.reason)}:{}),
        ...(v.is_fallback?{is_fallback:true}:{}),
        recommend_tier:normAiTier(v.recommend_tier||v.tier)
      });
    }
    sc.hook_ab_variants=[prevEntry,...restH].slice(0,5);
  } else if(isCta){
    const cta=clean(body.cta_line);
    requireValue(sc.shots.length>1,'请先把开头与结尾拆成独立分镜。');
    const lastIdx=sc.shots.length-1;
    const baseCta=clean(sc.cta_line)||clean(sc.shots[lastIdx]?.voiceover);
    requireValue(cta && normLineKey(cta)!==normLineKey(baseCta),'请选择另一个结尾引导。');
    const oldCtaZh=clean(sc.cta_line_zh)||clean(sc.shots[lastIdx]?.voiceover_zh);
    const extraFallbacks=Array.isArray(body.fallback_cta_variants)?body.fallback_cta_variants:[];
    const pool=[...(Array.isArray(sc.cta_ab_variants)?sc.cta_ab_variants:[]),...extraFallbacks];
    const pickedCta=pool.find(v=>normLineKey(v?.cta_line)===normLineKey(cta));
    const prevEntry=baseCta?{
      label:clean(sc.cta_label)||'原主结尾',
      mechanism:clean(sc.cta_mechanism)||'原版主结尾',
      cta_line:baseCta,
      ...(oldCtaZh?{cta_line_zh:oldCtaZh}:{}),
      ...(clean(sc.cta_reason)?{reason:clean(sc.cta_reason)}:{}),
      ...(sc.cta_is_fallback?{is_fallback:true}:{}),
      recommend_tier:normAiTier(sc.cta_tier)||'top'
    }:null;
    sc.cta_line=cta;
    sc.shots[lastIdx].voiceover=cta;
    const nextCtaZh=clean(body.cta_line_zh)||clean(pickedCta?.cta_line_zh);
    if(nextCtaZh){sc.cta_line_zh=nextCtaZh;sc.shots[lastIdx].voiceover_zh=nextCtaZh;}
    else{delete sc.cta_line_zh;delete sc.shots[lastIdx].voiceover_zh;}
    const isCustomCta=!pickedCta&&!body.adopted&&!clean(body.recommend_tier);
    sc.cta_label=clean(body.cta_label)||clean(pickedCta?.label)||(isCustomCta?'自定义结尾':'');
    sc.cta_mechanism=clean(body.cta_mechanism)||clean(pickedCta?.mechanism)||(isCustomCta?'人工定制':'');
    sc.cta_reason=clean(body.cta_reason)||clean(pickedCta?.reason)||'';
    sc.cta_tier=normAiTier(body.recommend_tier||pickedCta?.recommend_tier)||(isCustomCta?'manual':'');
    if(body.is_fallback||pickedCta?.is_fallback)sc.cta_is_fallback=true; else delete sc.cta_is_fallback;
    const seen=new Set([normLineKey(cta),...(baseCta?[normLineKey(baseCta)]:[])]);
    const rest=[];
    for(const v of pool){
      const k=normLineKey(v?.cta_line);
      if(!k||seen.has(k))continue;
      seen.add(k);
      rest.push({
        label:clean(v.label)||'备选结尾',
        mechanism:clean(v.mechanism)||'单变量结尾',
        cta_line:clean(v.cta_line),
        ...(clean(v.cta_line_zh)?{cta_line_zh:clean(v.cta_line_zh)}:{}),
        ...(clean(v.target_shift)?{target_shift:clean(v.target_shift)}:{}),
        ...(clean(v.reason)?{reason:clean(v.reason)}:{}),
        ...(v.is_fallback?{is_fallback:true}:{}),
        recommend_tier:normAiTier(v.recommend_tier||v.tier)
      });
    }
    sc.cta_ab_variants=[...(prevEntry?[prevEntry]:[]),...rest].slice(0,5);
  } else {
    requireValue(body.shots?.length===sc.shots.length,'分镜数量已变，请重新打开。');
    const lastIdx=sc.shots.length-1;
    sc.shots=sc.shots.map((sh,i)=>{
      const patch=body.shots[i]||{};
      const next={...sh,...patch};
      const voChanged=patch.voiceover!=null&&clean(patch.voiceover)!==clean(sh.voiceover);
      if(voChanged&&!clean(patch.voiceover_zh)){
        delete next.voiceover_zh;
        if(i===0){delete sc.hook_line_zh;delete sc.hook_tier;delete sc.hook_label;delete sc.hook_reason;delete sc.hook_is_fallback;}
        if(i===lastIdx){delete sc.cta_line_zh;delete sc.cta_tier;delete sc.cta_label;delete sc.cta_reason;delete sc.cta_is_fallback;}
      }
      return next;
    });
    requireValue(Number.isFinite(Number(body.seconds))&&Number(body.seconds)>0,'请填写正确的总时长。');
    sc.duration_seconds=Number(body.seconds);
    delete sc.sab;
    sc.cta_line=sc.shots.at(-1).voiceover;
  }
  sc.hook_line=sc.shots[0].voiceover;
  delete sc.director_check_60;
  if(isHook){
    requireValue(sc.shots.length>1,'请先把首句与正文拆成独立分镜。');
    const first=checkScript(sc,options(w)).shots[0];
    requireValue(first?.seconds>0 && first.seconds<=3,'首镜需独立控制在 3 秒内，先调整分镜时间。');
  }
  const r=addResult(state,w,'script',{structured:sc,method_ids:old.method_ids,mode:'manual',parent_id:old.id,
    summary:(isHook?'新开头':isCta?'新结尾':'修订脚本')+' · '+(isCta?sc.cta_line:sc.hook_line),report:scriptText(sc),experiment_id:isHook?(old.experiment_id||old.id):undefined});
  logScript(state,w,old,r,body);
  return r;
}

export function updateDesk(state,body){
  const w=state.works.find(x=>x.id===body.id);
  const bank=state.materials ||= [];
  if(body.action==='study')return saveStudy(state,w,body);
  if(body.action==='pickVideo'){
    const r=state.results.find(x=>x.workId===w?.id&&x.id===body.result_id&&x.module==='script');
    requireValue(r&&matched(state,w,r).some(s=>s.video_id===body.video_id),'请选择这个版本已记录的发布视频。');
    const selected=w.comparisonVideos??={};
    const before=selected[r.id];
    if(body.video_id!==before){
      selected[r.id]=body.video_id;
      record(state,w,'人工','指定对照视频 · v'+r.revision,[before?before+' → '+body.video_id:body.video_id],{result_id:r.id});
    }
    return w;
  }
  if(body.action==='observe'){
    requireValue(w,'请先打开对应作品。');
    const {fact,source,hypothesis,alternative,next}=body;
    requireValue([fact,source,next].every(filled),'请写清观察、来源和下一步要做的事。');
    const script=active(state,w,'script');
    requireValue((body.result_id||'')===(script?.id||''),'脚本已更新，请从新版本重新记录。');
    const snap=body.snapshot_id&&matched(state,w,script).find(s=>s.id===body.snapshot_id);
    requireValue(!body.snapshot_id||snap,'这条数据不属于当前版本。');
    return record(state,w,'人工','观察与下一步'+(script?' · v'+script.revision:''),[
      '观察 · '+fact,'来源 · '+source,'假设 · '+(hypothesis||'暂不归因'),
      '其他解释 · '+(alternative||'尚未排除'),'下一步 · '+next
    ],{kind:'observation',next,result_id:script?.id,snapshot_id:snap?.id});
  }
  if(body.action==='collect'){
    const {kind,title,text,when,source,exception}=body;
    requireValue((kinds[kind]||kind==='lesson')&&[title,text,when,source].every(v=>clean(v)),'填好来源、内容和适用情境。');
    if(kind==='lesson'){
      const review=w&&active(state,w,'review');
      requireValue(review?.structured?.lesson?.text && review.strategy?.reviewEvidence?.footage && body.result_id===review.id,'请先核对当前版本的原片和待验证做法。');
      requireValue(filled(exception),'请注明不适用的情况。');
    }
    if(body.result_id)requireValue(active(state,w,kind==='lesson'?'review':'breakdown')?.id===body.result_id,'只能从当前版本确认。');
    const item={id:uid('material'),kind,title,text,when,source,exception,work_id:w?.id,result_id:body.result_id,approved_at:now()};
    if(kind==='lesson'){
      const review=active(state,w,'review');
      item.evidence='hypothesis';
      item.script_id=review.script_id;
      item.snapshot_id=review.basis?.snapshot_id;
    }
    bank.unshift(item);return item;
  }
  requireValue(w && !['running','queued'].includes(w.status),'请先等当前任务运行完。');
  if(body.action==='edit')return editScript(state,w,body);
  if(body.action==='stageMethods'){
    const stage=clean(body.stage);
    const allowed=STAGE_METHOD_GROUPS[stage];
    requireValue(allowed,'请选择有效的阶段。');
    const ids=[...new Set(Array.isArray(body.methodIds)?body.methodIds:[])].filter(v=>typeof v==='string'&&v.trim());
    requireValue(ids.length>=1,'每个阶段至少保留 1 张方法卡。');
    requireValue(ids.length<=5,'每个阶段最多选择 5 张方法卡。');
    requireValue(ids.every(id=>{const m=methods.find(x=>x.id===id);return m&&allowed.includes(m.group);}),'所选方法卡不属于当前阶段的方法库。');
    w.strategy={...(w.strategy||{}),stageMethods:{...(w.strategy?.stageMethods||{}),[stage]:ids}};
    w.updated_at=now();
    return w;
  }
  if(body.action==='syncNeedsChoice'){
    const uc=body.user_choices;
    requireValue(uc && typeof uc==='object','缺少调研选择数据。');
    w.user_choices=uc;
    if(!active(state,w,'script') && body.strategy && typeof body.strategy==='object'){
      const prevStageMethods=w.strategy?.stageMethods?structuredClone(w.strategy.stageMethods):{};
      const next={...(w.strategy||{}),...body.strategy};
      if(Object.keys(prevStageMethods).length)next.stageMethods=prevStageMethods;
      w.strategy=next;
    }
    w.updated_at=now();
    return w;
  }
  if(body.action==='feedback'){
    const r=active(state,w,'script');
    requireValue(r&&r.id===body.result_id,'请关联当前脚本。');
    const rows=matched(state,w,r);
    const snap=body.snapshot_id!=null?rows.find(s=>s.id===body.snapshot_id):reviewSnapshot(state,w,r);
    requireValue(!body.snapshot_id||snap,'数据与当前脚本版本不符，请重新选择。');
    requireValue(snap||filled(body.feedback)||filled(body.reviewEvidence?.footage),'请提供评论、实拍偏差或本版发布数据。');
    w.strategy={...w.strategy,reviewSnapshot:snap?.id||null,reviewEvidence:body.reviewEvidence,reviewNotes:body.feedback};
    w.module='review';w.status='draft';
    // Keep the prior review active until its replacement has actually succeeded.
  }else{
    const s=body.strategy;
    requireValue(s&&tiers[s.tier]&&s.pain,'选定人群并写下一个购买动机。');
    const selected=bank.filter(b=>body.materialIds?.includes(b.id));
    s.components=selected.filter(x=>kinds[x.kind]).slice(0,4).map(({kind,title,text,when})=>({kind,title,text,when}));
    s.lessons=selected.filter(x=>x.kind==='lesson').slice(0,3).map(x=>({
      text:x.text,when:x.when,exception:x.exception,source:x.source,
      status:x.evidence==='comparison'?(x.verdict+' · '+x.observed+'，仅为观察差异'):'待复测，不能作为已验证依据'
    }));
    requireValue(selected.length===s.components.length+s.lessons.length,'一次最多复用 4 份素材、3 条标准。');
    requireValue(s.methodIds?.length<=5 && s.methodIds.every(id=>methods.some(m=>m.id===id)),'最多选择 5 张方法卡。');
    const branch=body.action==='branch';
    const parent=active(state,w,'needs');
    const round=Number(s.round);
    if(round>1)requireValue(filled(s.feedback),'先记录上一轮观察和本轮要验证的问题。');
    if(round===3)requireValue(filled(s.stableOrders),'扩人群前请写清连续出单的时间、订单和渠道依据。');
    if(s.decision==='推进')requireValue(readyEvidence(s),'推进前请补齐依据，资料不够可选择待补证。');
    let target=w;
    if(branch){
      requireValue(s.pain!==w.strategy?.pain || s.tier!==w.strategy?.tier || round!==Number(w.strategy?.round||1) || (round>1 && clean(s.feedback)!==clean(w.strategy?.feedback)),'相同动机和人群请直接改开头，或调整本轮问题。');
      const {market,platform,asset_ids,creative_requirements,brief}=w;
      const base=w.product_name||w.title;
      target={id:uid('work-live'),product_id:w.product_id||w.id,product_name:base,title:base+' · '+s.pain.slice(0,28),
        parent_id:w.id,market,platform,asset_ids,creative_requirements,brief,module:'needs',status:'draft',revision:0,product_workflow:true};
      state.works.unshift(target);
      if(parent && round===Number(w.strategy?.round||1)){
        const research=addResult(state,target,'needs',{...structuredClone(parent),inherited_from:parent.id});
        research.strategy=parent.strategy;
      }
    }else{
      const changed=['tier','pain','scene','proof','priority','sources','decision','marketSignal','round','metric','feedback','methodIds','components','lessons'].some(k=>JSON.stringify(w.strategy?.[k])!==JSON.stringify(s[k]));
      if(changed){
        invalidate(state,w,'script');
        w.module='needs';w.status=parent?'ready':'draft';
      }
    }
    if(!branch && active(state,w,'script')){
      s.reviewSnapshot=w.strategy?.reviewSnapshot;
      s.reviewNotes=w.strategy?.reviewNotes;
      s.reviewEvidence=w.strategy?.reviewEvidence;
    }
    const prevStageMethods=!branch&&w.strategy?.stageMethods?structuredClone(w.strategy.stageMethods):{};
    const needsAllowed=STAGE_METHOD_GROUPS.needs;
    const needsPicks=(s.methodIds||[]).filter(id=>{const m=methods.find(x=>x.id===id);return m&&needsAllowed.includes(m.group);});
    if(needsPicks.length)prevStageMethods.needs=needsPicks.slice(0,5);
    s.stageMethods=prevStageMethods;
    target.strategy=s;target.materialIds=body.materialIds;
    target.research_approved=s.decision==='推进';
    const keptAngle=body.angle||(!branch&&clean(w.user_choices?.selected_angle?.priority)===clean(s.priority)?w.user_choices?.selected_angle:undefined);
    target.user_choices={
      tier_key:s.tier,
      tier_label:tiers[s.tier],
      selected_pains:[body.pain||{summary_zh:s.pain,tag:s.pain,source:s.sources,evidence_level:'人工提供'}],
      selected_scene:body.scene||{scene_name:s.scene},
      ...(keptAngle?{selected_angle:keptAngle}:{})
    };
    target.updated_at=now();
    return target;
  }
  w.updated_at=now();return w;
}

export function snapshot(state,body) {
  const r=state.results.find(x=>x.id===body.result_id && x.module==='script' && !x.failed);
  const raw={...body,video_id:clean(body.video_id)};
  if(isDemoSample(raw))raw.source='demo';
  requireValue(!state.snapshots.some(x=>x.demo && x.video_id===raw.video_id),'这是演示视频 ID，请填真实发布记录。');
  requireValue(raw.video_id && raw.captured_at && Number.isFinite(Date.parse(raw.captured_at)),'请填写发布视频 ID 和采集时间。');
  if(body.result_id)requireValue(r,'请选择有效脚本版本。');
  const prev=state.snapshots.find(x=>x.video_id===raw.video_id && x.result_id && x.result_id!==r?.id);
  requireValue(!prev,'这个发布 ID 已关联其他版本，请核对。');
  const hours=raw.published_at?(Date.parse(raw.captured_at)-Date.parse(raw.published_at))/36e5:null;
  requireValue(hours===null||Number.isFinite(hours)&&hours>=0,'发布时间须早于采集时间。');
  for(const key of ['views','retention_3s','completion_rate','avg_watch_seconds','product_clicks','orders','gmv','ad_cost','blind_score_v0']){
    const v=raw[key];
    if(v==null||v===''){raw[key]=null;continue;}
    if(['views','product_clicks','orders'].includes(key)){
      const label={views:'播放量',product_clicks:'商品点击数',orders:'视频归因订单数'}[key];
      requireValue(Number.isSafeInteger(v)&&v>=0,label+'请填非负整数，缺失时留空。');
    }
    requireValue(typeof v==='number' && v>=0 && Number.isFinite(v) && (!['retention_3s','completion_rate','blind_score_v0'].includes(key)||v<=100),'请检查 '+key+'，使用非负数，百分比填 0 至 100。');
  }
  const work=state.works?.find(x=>x.id===r?.workId);
  const platform=clean(r?.basis?.platform||work?.platform);
  const supplied=clean(raw.platform);
  requireValue(!platform||!supplied||platform.toLowerCase()===supplied.toLowerCase(),'发布平台与脚本记录不一致，请核对所选版本。');
  return {...raw,id:uid('snap'),demo:!!isDemoSample(raw),work_id:r?.workId||null,result_id:r?.id||null,platform:platform||supplied||null,window_hours:hours};
}
export function experiments(state,w,kind){
  const script=active(state,w,'script');
  if(kind==='product-tests'||!script?.experiment_id)return [];
  const id=script.experiment_id;
  const list=state.results.filter(r=>r.workId===w.id&&(r.experiment_id===id||r.id===id)).reverse();
  const variants={};
  list.forEach((r,i)=>{
    const rows=matched(state,w,r),videos=[...new Set(rows.map(s=>s.video_id))];
    const chosen=w.comparisonVideos?.[r.id];
    const snaps=chosen?rows.filter(s=>s.video_id===chosen):rows;
    variants[String.fromCharCode(65+i)]={work_id:w.id,platform:r.basis?.platform||snaps[0]?.platform||w.platform,script:r.structured,result_id:r.id,version_code:'v'+r.revision,label:'首句',opening_segment:r.structured.hook_line,
      videos,chosen,reference_ids:[],publication:snaps.length&&(chosen||videos.length===1)?{platform:snaps[0].platform||w.platform,video_id:snaps[0].video_id}:null,snapshots:snaps};
  });
  const comparisons=compareOpenings(variants);
  for(const v of Object.values(variants))delete v.script;
  return [{id,work_id:w.id,mode:'opening_segment',revision:script.revision,is_current:true,opening_end_seconds:checkScript(script.structured,options(w)).shots[0]?.seconds,
    shared_body:script.structured.shots.slice(1).map(s=>s.voiceover||s.visual).join(' '),shared_reference_ids:[],variants,comparisons}];
}

export function pairText(c){
  if(c?.status!=='matched_window')return c?.reason||'等待可比较的发布记录。';
  const {views,product_clicks,orders,retention_3s}=c.metrics;
  const rate=k=>(100*product_clicks[k]/views[k]).toFixed(2)+'%';
  const row=k=>rate(k)+'（'+product_clicks[k]+'/'+views[k]+'）';
  return [c.window_hours+' 小时 · 商品点击 / 播放 '+row('A')+' → '+row('B'),
    (retention_3s.A!=null||retention_3s.B!=null)&&'3 秒留存 '+[retention_3s.A,retention_3s.B].map(v=>v==null?'未知':v+'%').join(' → '),
    (orders.A!=null||orders.B!=null)&&'订单 '+(orders.A??'未知')+' → '+(orders.B??'未知')].filter(Boolean).join(' · ');
}
function saveStudy(state,w,body){
  requireValue(w&&!['running','queued'].includes(w.status),'请等当前任务结束。');
  const g=experiments(state,w,'opening-tests')[0];
  const c=g?.comparisons[body.side];
  requireValue(c?.status==='matched_window'&&g.variants[body.side].result_id===body.result_id&&
    c.snapshot_ids.join('/')===body.pair,'对照依据已变化，请重新打开这一组记录。');
  const {title,text,when,exception,source,verdict}=body;
  requireValue([title,text,when,exception,source].every(filled),'请写清核片依据、适用条件、其他解释和下一步动作。');
  requireValue(['与预期一致','与预期相反','无法判断'].includes(verdict),'请记录与预期的关系。');
  const plan=state.process_events?.find(e=>e.work_id===w.id&&e.output_id===body.result_id&&e.hypothesis);
  requireValue(verdict==='无法判断'||plan,'这版没有记录改稿预期，请选「无法判断」，保留实际差异。');
  requireValue(!state.materials.some(m=>m.work_id===w.id&&m.snapshot_ids?.join('/')===body.pair),'这组快照已有复测记录。');
  const item={id:uid('material'),kind:'lesson',evidence:'comparison',title,text,when,source,exception,verdict,
    plan_id:plan?.id,hypothesis:plan?.hypothesis,metric:plan?.metric,
    work_id:w.id,result_id:body.result_id,baseline_id:g.variants.A.result_id,
    snapshot_ids:[...c.snapshot_ids],observed:pairText(c),approved_at:now()};
  state.materials.unshift(item);
  return item;
}
