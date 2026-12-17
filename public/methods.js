import {entries, groupNames, videoIndex} from './knowledge.js';

export const methods = entries;
export {videoIndex};
const groups = groupNames.map((title, i) => {
  const id = String(i+1).padStart(2,'0');
  const items = methods.filter(m => m.group === id);
  const opening = items.filter(m => m.sourceKind === 'opening').length;
  return {id,title,videos:videoIndex.filter(v => v.group === id).length,cards:items.length,opening,direction:items.length-opening};
});
export const coverage = {
  videos:videoIndex.length, cards:methods.length, groups,
  sourceVideos:videoIndex.filter(v => v.methods.length).length,
  opening:groups.reduce((n,g)=>n+g.opening,0),
  direction:groups.reduce((n,g)=>n+g.direction,0),
  verified:false, note:'按主题整理的创作建议，尚未验证经营效果。'
};

const scenes = {
  needs:['02 01','proof testing direction','洞察 测品 顾虑 分层','M013 M066 M007 M012'],
  topic:['02 03','direction testing proof','洞察 竞品 创意 分层','M020 M021 M012 M004'],
  script:['03 04','opening proof direction voice pacing','脚本 分镜 表达','M085 M056 M013 M014'],
  breakdown:['03 07','direction testing voice staging','拆解 复盘 分镜','M016 M057 M068 M021'],
  production:['05 08','staging proof direction pacing voice','实物 机位 样片','M040 M045 M074 M043'],
  editing:['05 03','pacing voice direction','剪辑 配音 修改','M044 M046 M073 M039'],
  review:['07 06','testing proof direction','复盘 对照 渠道','M059 M057 M008 M058'],
  launch:['06 07','testing direction proof','渠道 对照 测品','M008 M009 M006 M058'],
  opening:['04','opening voice pacing','开头','M085 M093 M086'],
  general:['02 03','direction proof testing opening','顾虑 场景','M013 M020 M009 M085']
};
const aliases = {research:'needs',topics:'topic',analysis:'breakdown',rea:'breakdown',shoot:'production',shooting:'production',production_prep:'production',media:'production',video:'production',edit:'editing',publish:'launch',testing:'review',performance:'review',experiment:'review',hook:'opening'};
const stages = {
  high_intent:['备选 实物 价格 对比 适配','M093 M013 M082 M002'],
  hesitant:['顾虑 对比 新手 预防','M086 M013 M020 M052'],
  latent:['场景 分层 洞察 预防','M108 M054 M012 M010']
};
const topics = {
  顾虑:/担心|犹豫|质疑|怕|顾虑|不敢|不放心|疑虑|麻烦|风险/,
  价格:/价格|比价|价差|成本|优惠|预算|便宜|贵|溢价|客单|划算|price|cost/i,
  备选:/备选|替代|旧款|怎么选|挑选|选择|下单|选购|买错/,
  竞品:/竞品|跟卖|同款|同行|对手/, 对比:/对比|比较|前后|参照|差异|差别|vs\b/i,
  收纳:/折叠|占地|收纳|尺寸|整理|便携|打包|装箱|塞进|体积|占空间|放不下/,
  适配:/适配|合适|装不下|装不上|开孔|匹配|兼容|车型|合不合|合身/,
  操作:/调节|操作|安装|拆装|拆卸|步骤|卡扣|开扣|用法|怎么用|展开|上手/,
  省力:/省时|简化|省力|费力|费时|太累|反复|重复|繁琐|麻烦/,
  新手:/不会|第一次|初次|上手|新手|太难|复杂|入门|小白|教程/,
  质感:/材质|触感|手感|做工|质感|面料|柔软|缝线|细节|反光|耐用/,
  实物:/实物|实测|样品|证据|证明|演示|真品|功能|测量|实拍/,
  场景:/场景|日常|通勤|露营|户外|出门|出行|上班|室内|生活/,
  出行:/通勤|地铁|公交|旅途|旅行|出行/, 室内:/卧室|家居|厨房|清洁|家务|客厅/,
  道具:/置景|布景|道具|广告感|真实感|原生感/,
  机位:/角度|近景|遮挡|看不清|机位|俯拍|特写|构图/,
  光线:/光线|补光|曝光|打光|灯光|反光|亮度/,
  审美:/审美|首饰|饰品|风格|穿搭|搭配|服装|外观/,
  表达:/本地化|地道|语言|表达|口播|英语|英文|文案|台词/,
  配音:/声线|音色|配音|重音|语气|气口|语速|朗读|旁白/,
  对照:/测试|复测|对照|分组|变量|变体|a\s*\/?\s*b\b/i,
  渠道:/渠道|订单|归因|投放|消耗|商品卡|自然流|roi|gmv/i,
  复盘:/复盘|数据|排查|留存|流失|完播|点击|转化/,
  节奏:/节奏|拖沓|拖慢|无聊|时长|太慢|太快|冗长/,
  剪辑:/节奏|剪辑|粗剪|卡点|切换|转场|切镜|信息密度/,
  生成:/生成|合成|提示词|模型|\bai\b/i,
  分镜:/分镜|运镜|机位|画面|镜头|动作/, 分层:/人群|受众|谁买|画像|意向/,
  洞察:/需求|洞察|评价|原话|评论|反馈|调研/, 测品:/新品|测品|选品|冷启动/,
  协作:/协作|多人|交付|团队|交接|分工|外包|返工/,
  拆解:/拆解|对标|参考片|复用|同质化|跨品类|拆片/, 创意:/灵感|创意|原创|同质/,
  样片:/试拍|小样|样片|批量|验收/, 预防:/预防|忘记|遗漏|万一|没想到/,
  耗材:/耗材|滤芯|替换装/, 礼物:/送礼|礼物/, 套装:/套装|几件|套件|赠品/
};
const byId = new Map(methods.map(m => [m.id, m]));
const provenance = new Map(videoIndex.flatMap(v => v.methods.map(id => [id,v.tags])));

function asText(value) {
  if (Array.isArray(value)) return value.map(asText).join(' ');
  if (value && typeof value === 'object') return Object.values(value).map(asText).join(' ');
  return String(value ?? '');
}
function tokens(value) {
  const text = asText(value);
  return Object.keys(topics).filter(tag => topics[tag].test(text));
}
const has = (list,value) => list.split(' ').includes(value);

export function computeMethodStats(state) {
  const map = new Map();
  if (!state || typeof state !== 'object') return map;
  const ensure = id => {
    let row = map.get(id);
    if (!row) {
      row = {
        id, uses: 0, wins: 0, losses: 0, up: 0, down: 0,
        retentionSum: 0, retentionCount: 0, scoreSum: 0, scoreCount: 0,
        avgRetention3s: null, avgScore: null, delta: 0, badge: '', tone: 'neutral'
      };
      map.set(id, row);
    }
    return row;
  };

  const works = Array.isArray(state.works) ? state.works : [];
  const results = Array.isArray(state.results) ? state.results : [];
  const snapshots = Array.isArray(state.snapshots) ? state.snapshots.filter(s => !s.demo) : [];
  const feedbacks = Array.isArray(state.method_feedback) ? state.method_feedback : [];

  const workById = new Map(works.map(w => [w.id, w]));
  const resultById = new Map(results.map(r => [r.id, r]));

  // 1) 统计真实脚本/作品中方法卡使用次数
  const countedWorkMethods = new Set();
  for (const r of results) {
    if (r.failed) continue;
    const ids = Array.isArray(r.method_ids) && r.method_ids.length
      ? r.method_ids
      : (r.strategy?.methodIds || workById.get(r.workId)?.strategy?.methodIds || []);
    for (const id of ids) {
      if (!byId.has(id)) continue;
      const key = `${r.workId || r.id}:${id}`;
      if (countedWorkMethods.has(key)) continue;
      countedWorkMethods.add(key);
      ensure(id).uses += 1;
    }
  }

  // 2) 绑定真实视频发布快照数据（3s留存、盲评分）
  for (const s of snapshots) {
    const res = s.result_id ? resultById.get(s.result_id) : null;
    const work = (res && workById.get(res.workId)) || (s.work_id ? workById.get(s.work_id) : null);
    const ids = (Array.isArray(res?.method_ids) && res.method_ids.length
      ? res.method_ids
      : (res?.strategy?.methodIds || work?.strategy?.methodIds || [])).filter(id => byId.has(id));
    if (!ids.length) continue;

    const r3 = s.retention_3s != null && Number.isFinite(Number(s.retention_3s)) ? Number(s.retention_3s) : null;
    const sc = s.blind_score_v0 != null && Number.isFinite(Number(s.blind_score_v0)) ? Number(s.blind_score_v0) : null;

    for (const id of new Set(ids)) {
      const row = ensure(id);
      if (r3 != null) {
        row.retentionSum += r3;
        row.retentionCount += 1;
        if (r3 >= 35) row.wins += 1;
        else if (r3 < 25) row.losses += 1;
      }
      if (sc != null) {
        row.scoreSum += sc;
        row.scoreCount += 1;
        if (r3 == null) {
          if (sc >= 80) row.wins += 1;
          else if (sc < 75) row.losses += 1;
        }
      }
    }
  }

  // 3) 累加人工复盘反馈（👍 有效 / 👎 不适用）
  for (const fb of feedbacks) {
    if (!fb || !byId.has(fb.method_id)) continue;
    const row = ensure(fb.method_id);
    if (fb.verdict === 'up') row.up += 1;
    else if (fb.verdict === 'down') row.down += 1;
  }

  // 4) 汇总均值、推荐调权值 delta 与展示徽章
  for (const row of map.values()) {
    if (row.retentionCount > 0) row.avgRetention3s = Math.round((row.retentionSum / row.retentionCount) * 10) / 10;
    if (row.scoreCount > 0) row.avgScore = Math.round((row.scoreSum / row.scoreCount) * 10) / 10;
    const rawDelta = row.wins * 2.5 - row.losses * 2.5 + row.up * 3.0 - row.down * 3.5;
    row.delta = Math.max(-9, Math.min(9, Math.round(rawDelta * 10) / 10));
    const parts = [];
    if (row.avgRetention3s != null) parts.push(`均3s留存 ${row.avgRetention3s}%`);
    else if (row.avgScore != null) parts.push(`均盲评 ${row.avgScore}分`);
    if (row.up > 0 || row.down > 0) parts.push(`👍${row.up}${row.down > 0 ? `/👎${row.down}` : ''}`);
    if (!parts.length && row.uses > 0) parts.push(`已用 ${row.uses} 次`);
    if (row.delta > 0) {
      row.tone = 'good';
      row.badge = `⭐ 实测有效${parts.length ? ' · ' + parts.join(' · ') : ''}`;
    } else if (row.delta < 0) {
      row.tone = 'warn';
      row.badge = `⚠️ 曾踩坑${parts.length ? ' · ' + parts.join(' · ') : ''}`;
    } else if (parts.length) {
      row.tone = 'neutral';
      row.badge = parts.join(' · ');
    }
  }
  return map;
}

// 按输入与方法的适用条件排序；传入真实视频反馈统计时叠加实测调权。
export function recommendMethods(input={},limit=5,feedbackStats=null) {
  const {module='',title,brief,tier,pain,scene,ids=[]}=input ?? {};
  const n=Number.isFinite(limit) ? Math.min(methods.length, Math.max(0, Math.floor(limit))) : 5;
  const selected=[...new Set(Array.isArray(ids)?ids:[ids])].map(id=>byId.get(id)).filter(Boolean).slice(0,n);
  if (selected.length>=n) return selected;
  const key=String(module).toLowerCase();
  const topicKey=Object.hasOwn(aliases,key) ? aliases[key] : Object.hasOwn(scenes,key) ? key : 'general';
  const [focus,roles,priority,defaults] = scenes[topicKey];
  const [stageTags,stageIds] = Object.hasOwn(stages,tier) ? stages[tier] : ['',''];
  const weights=new Map();
  for (const [field,weight] of [[brief,2],[title,3],[scene,6],[pain,7]]) {
    for (const tag of tokens(field)) weights.set(tag,Math.max(weight,weights.get(tag)||0));
  }
  const text=[title,brief,scene,pain].map(asText).join(' ');
  const noSample=/(?:没[有拿到过]*|缺少|缺|尚无|无|未[拿获]?[取到]?)(?:实物|样品|样机|实拍)|只有.{0,5}(?:图片|商品图|白底图)/.test(text);
  const rank=(list,id)=>{
    const index=list.split(' ').indexOf(id);
    return index<0 ? 0 : Math.max(0,4-index);
  };
  const pool=methods.filter(m=>!selected.includes(m)).map(m=>{
    let score=Number(has(focus,m.group))*2 + Number(has(roles,m.role))*4;
    score+=rank(defaults,m.id)*1.2 + rank(stageIds,m.id)*(key==='script'||key==='opening'?1.7:0.5);
    for (const tag of m.tags) score+=(weights.get(tag)||0)+Number(has(priority,tag))*2+Number(has(stageTags,tag))*1.6;
    for (const tag of provenance.get(m.id)||[]) if (weights.has(tag)) score+=0.4;
    if (topicKey==='review'&&m.role==='testing') score+=4;
    if (topicKey==='opening') score+=m.role==='opening'?8:0;
    if (weights.has('节奏')&&m.role==='pacing') score+=5;
    if (weights.has('配音')&&m.role==='voice') score+=5;
    if (weights.has('适配')&&['M013','M093','M094','M045'].includes(m.id)) score+=5;
    if (noSample) {
      if (m.id==='M066') score+=25;
      else if (['M003','M013','M005','M020'].includes(m.id)) score+=16;
      else if (['proof','staging'].includes(m.role)) score-=12;
    }
    if (feedbackStats && typeof feedbackStats.get === 'function') {
      const st = feedbackStats.get(m.id);
      if (st && Number.isFinite(st.delta)) score += st.delta;
    }
    return {m,score};
  });
  while (selected.length<n && pool.length) {
    let best=0,highest=-Infinity;
    pool.forEach(({m,score},i)=>{
      for (const other of selected) {
        if (other.role===m.role) score-=2.5;
        if (other.group===m.group) score-=0.7;
        if (other.tags.every(t=>m.tags.includes(t))) score-=3;
      }
      if (score>highest) { highest=score; best=i; }
    });
    selected.push(pool.splice(best,1)[0].m);
  }
  return selected;
}
