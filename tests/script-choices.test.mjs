import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/demo/run-stage.js';
import { active, checks, editScript, experiments, rankScriptEndings, rankScriptOpenings } from '../public/flow.js';
import { renderDesk } from '../public/desk.js';

let seq = 0;
async function runScriptStage(work, modelResult) {
  const saved = { fetch: globalThis.fetch, env: process.env };
  const requests = [];
  const res = {
    setHeader() {},
    status(code) { this.code = code; return this; },
    json(data) { return { code: this.code, data, requests }; }
  };
  try {
    process.env = { ...saved.env, GEMINI_API_KEY: 'stub', LLM_API_KEY: '' };
    globalThis.fetch = async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return Response.json({
        candidates: [{ content: { parts: [{ text: JSON.stringify(modelResult) }] } }]
      });
    };
    return await handler({ method: 'POST', headers: { 'x-forwarded-for': 'script-choice-' + (++seq) }, body: { work, previous_results: [] } }, res);
  } finally {
    globalThis.fetch = saved.fetch;
    process.env = saved.env;
  }
}

test('脚本阶段 Prompt 与归一化：完整支持开头/结尾 AI 推荐备选、分镜设计与双语字段', async () => {
  const modelOut = {
    hook_line: 'Still carrying bulky bowls?',
    hook_line_zh: '还在带占地方的大碗吗？',
    hook_mechanism: '痛点对比',
    hook_reason: '4 词直击户外收纳痛点，3 秒内极易停滑',
    hook_ab_variants: [
      { label: '备选 A', mechanism: '结果悬念', hook_line: 'Watch this disappear flat.', hook_line_zh: '看它一压就扁。', target_shift: '先给视觉结果悬念', recommend_tier: 'recommended', reason: '视觉动作感强，适合测 3s 留存' },
      { label: '对照 B', mechanism: '常规介绍', hook_line: 'Hi guys today I want to show you this nice bowl.', hook_line_zh: '大家好今天我来介绍这款好用的碗。', target_shift: '常规开场对照', recommend_tier: 'avoid', reason: '偏广告介绍且词数偏长，前 3 秒易滑走' }
    ],
    cta_line: 'Tap below to see sizes.',
    cta_line_zh: '点下方看具体尺寸。',
    cta_mechanism: '低门槛动作引导',
    cta_reason: '自然承接便携演示，低阻力看细节',
    cta_ab_variants: [
      { label: '备选结尾 A', mechanism: '顾虑核对', cta_line: 'Check specs linked below.', cta_line_zh: '点下方核对完整规格。', target_shift: '强化犹豫人群核对动作', recommend_tier: 'recommended', reason: '承接实拍证明，适合犹豫型买家' },
      { label: '硬广对照 B', mechanism: '强促单口吻', cta_line: 'Buy it right now!', cta_line_zh: '现在立刻下单买！', target_shift: '强催单对照', recommend_tier: 'avoid', reason: '硬广感偏重，冷启动易跳出' }
    ],
    duration_seconds: 12,
    sab: { situation: '公园遛狗包太满', product_action: '一压折叠放入口袋', user_benefit: '腾出背包空间' },
    shots: [
      { id: 'S1', sab_layer: 'S', time_range: '0.0s - 3.0s', shot_size: '特写', camera_move: '固定俯拍', pacing_cue: '第 2 秒切对比', visual: '普通硬碗塞不进小包', voiceover: 'Still carrying bulky bowls?', voiceover_zh: '还在带占地方的大碗吗？', objection: '占包空间', visible_result: '硬碗卡在包口', sfx: '拉链摩擦声' },
      { id: 'S2', sab_layer: 'A', time_range: '3.0s - 9.0s', shot_size: '近景', camera_move: '手持跟拍手部', pacing_cue: '压扁瞬间停顿 0.5 秒', visual: '双手按压折叠碗变薄', voiceover: 'Press flat and slide it right in.', voiceover_zh: '一压变薄，直接塞进包里。', objection: '好不好折', visible_result: '轻松滑入侧袋', sfx: '硅胶轻弹声' },
      { id: 'S3', sab_layer: 'B', time_range: '9.0s - 12.0s', shot_size: '中景', camera_move: '轻拉收尾', pacing_cue: '手指向下引导', visual: '单手提轻便小包出门', voiceover: 'Tap below to see sizes.', voiceover_zh: '点下方看具体尺寸。', objection: '尺寸是否合适', visible_result: '小包平贴不鼓包', sfx: '轻快脚步声' }
    ]
  };

  const { code, data, requests } = await runScriptStage({ module: 'script', title: '折叠宠物碗' }, modelOut);
  assert.equal(code, 200);
  const sysPrompt = requests[0].systemInstruction.parts[0].text;
  assert.match(sysPrompt, /cta_ab_variants/);
  assert.match(sysPrompt, /recommend_tier/);
  assert.match(sysPrompt, /shot_size/);
  assert.match(sysPrompt, /voiceover_zh/);

  const sc = data.structured;
  assert.equal(sc.hook_mechanism, '痛点对比');
  assert.equal(sc.hook_reason, '4 词直击户外收纳痛点，3 秒内极易停滑');
  assert.equal(sc.hook_ab_variants.length, 2);
  assert.equal(sc.hook_ab_variants[0].recommend_tier, 'rec');
  assert.equal(sc.hook_ab_variants[1].recommend_tier, 'avoid');
  assert.equal(sc.cta_mechanism, '低门槛动作引导');
  assert.equal(sc.cta_ab_variants.length, 2);
  assert.equal(sc.cta_ab_variants[0].cta_line_zh, '点下方核对完整规格。');
  assert.equal(sc.cta_ab_variants[1].recommend_tier, 'avoid');
  assert.equal(sc.shots[0].shot_size, '特写');
  assert.equal(sc.shots[0].voiceover_zh, '还在带占地方的大碗吗？');
  assert.match(data.report, /备选结尾/);
});

test('rankScriptOpenings 与 rankScriptEndings：AI 推荐排行榜分档、旧稿安全兜底且满足 2 秒严苛语速', () => {
  const work = { id: 'w1', title: '折叠碗', strategy: { tier: 'hesitant', pain: '普通碗占空间', proof: '硅胶碗可折叠放入背包' } };
  const legacyScript = {
    kind: 'script',
    language: 'en-US',
    duration_seconds: 10,
    hook_line: 'Still packing bulky bowls?',
    hook_ab_variants: [
      { label: '备选 A', mechanism: '结果悬念', hook_line: 'Watch this fold flat.' },
      { label: '对照 B', mechanism: '常规开场', hook_line: 'Hi guys today I want to show you this really great camping dog bowl.' }
    ],
    cta_line: 'Check it out below.',
    shots: [
      { id: 'S1', time_range: '0-3s', visual: '硬碗占包', voiceover: 'Still packing bulky bowls?', visible_result: '塞不下' },
      { id: 'S2', time_range: '3-8s', visual: '按压折平', voiceover: 'Fold it flat and slip it in.', visible_result: '轻松入袋' },
      { id: 'S3', time_range: '8-10s', visual: '展示小包', voiceover: 'Check it out below.', visible_result: '轻便出行' }
    ]
  };

  const hooks = rankScriptOpenings(legacyScript, work);
  assert.equal(hooks.length, 3);
  assert.equal(hooks[0].tier, 'top');
  assert.match(hooks[0].badge, /优先推荐/);
  assert.equal(hooks.at(-1).tier, 'avoid');
  assert.match(hooks.at(-1).badge, /暂不推荐/);
  assert.ok(hooks.every(h => h.reason && h.reason.length > 0));

  // 旧稿没有 cta_ab_variants 时自动补出安全、零虚构、短词数的兜底结尾排行
  const ctas = rankScriptEndings(legacyScript, work);
  assert.equal(ctas.length, 4);
  assert.equal(ctas[0].tier, 'top');
  assert.equal(ctas[0].isAdopted, true);
  assert.ok(ctas.some(c => c.tier === 'rec' && c.isFallback));
  assert.ok(ctas.some(c => c.tier === 'avoid' && c.isFallback));

  // 验证每个兜底结尾放进 2 秒末镜都能通过 checkScript（不超语速、不触发虚构声明拦截）
  for (const c of ctas.filter(x => x.isFallback)) {
    const testScript = structuredClone(legacyScript);
    testScript.cta_line = c.line;
    testScript.shots[2].voiceover = c.line;
    const report = checks({ works: [work], results: [{ id: 's-tmp', workId: work.id, module: 'script', structured: testScript }], snapshots: [] }, work, 'script');
    assert.equal(report.can_advance, true, `兜底结尾 "${c.line}" 不应触发校验失败: ${report.invalid_reason}`);
  }

  // 中文脚本走中文兜底
  const zhCtas = rankScriptEndings({ language: 'zh-CN', cta_line: '点击下方看看实物。', shots: [{ id: 'S1', voiceover: '开头' }, { id: 'S2', voiceover: '点击下方看看实物。' }] }, work);
  assert.ok(zhCtas.some(c => /点下方链接/.test(c.line)));

  // 空输入不抛错
  assert.deepEqual(rankScriptOpenings({}, {}), []);
  assert.deepEqual(rankScriptEndings({}, {}), []);
});

test('editScript：切换开头同步中文对照与原档位；切换结尾单变量更新末镜、归档下游且不污染开头实验', () => {
  const strategy = { tier: 'hesitant', pain: '收纳占包', scene: '公园', proof: '硅胶可折叠', sources: '实录', marketSignal: '周报', priority: '先对比', decision: '推进', round: '1' };
  const w = { id: 'w-edit', title: '折叠碗', module: 'script', status: 'ready', revision: 1, research_approved: true, strategy };
  const s1 = {
    id: 'r-s1',
    workId: w.id,
    module: 'script',
    revision: 1,
    structured: {
      kind: 'script',
      language: 'en-US',
      duration_seconds: 10,
      hook_line: 'Still carrying bulky bowls?',
      hook_line_zh: '还在带大碗吗？',
      hook_mechanism: '痛点对比',
      hook_reason: '直击收纳痛点',
      hook_ab_variants: [
        { label: '备选 A', mechanism: '结果悬念', hook_line: 'Watch it fold flat.', hook_line_zh: '看它一压就扁。', recommend_tier: 'rec', reason: '视觉动作感强' }
      ],
      cta_line: 'Tap below to see sizes.',
      cta_line_zh: '点下方看尺寸。',
      cta_mechanism: '低门槛动作引导',
      cta_reason: '自然承接演示',
      cta_ab_variants: [
        { label: '备选结尾 A', mechanism: '顾虑核对', cta_line: 'See full specs below.', cta_line_zh: '点下方核对完整规格。', recommend_tier: 'rec', reason: '打消尺寸顾虑' }
      ],
      shots: [
        { id: 'S1', time_range: '0-3s', visual: '硬碗卡包口', voiceover: 'Still carrying bulky bowls?', voiceover_zh: '还在带大碗吗？' },
        { id: 'S2', time_range: '3-7s', visual: '折叠压平', voiceover: 'Fold it flat.', voiceover_zh: '一压折平。', visible_result: '变薄' },
        { id: 'S3', time_range: '7-10s', visual: '展示小包', voiceover: 'Tap below to see sizes.', voiceover_zh: '点下方看尺寸。' }
      ]
    }
  };
  const state = {
    works: [w],
    results: [{ id: 'r-p1', workId: w.id, module: 'production' }, s1],
    snapshots: [],
    assets: [],
    process_events: []
  };

  // 1) 采纳备选开头：同步更新 hook_line_zh 和 shots[0].voiceover_zh，并保留原主开头为 top
  const s2 = editScript(state, w, {
    result_id: s1.id,
    hook_line: 'Watch it fold flat.',
    hook_line_zh: '看它一压就扁。',
    adopted: true
  });
  assert.equal(s2.structured.hook_line, 'Watch it fold flat.');
  assert.equal(s2.structured.hook_line_zh, '看它一压就扁。');
  assert.equal(s2.structured.shots[0].voiceover_zh, '看它一压就扁。');
  assert.equal(s2.structured.shots[2].voiceover, 'Tap below to see sizes.');
  const hooksAfterSwitch = rankScriptOpenings(s2.structured, w);
  assert.equal(hooksAfterSwitch[0].line, 'Still carrying bulky bowls?', '原 Top 1 仍应排第 1 方便回选');
  assert.equal(hooksAfterSwitch[0].isAdopted, false);
  assert.equal(hooksAfterSwitch.find(h => h.line === 'Watch it fold flat.').isAdopted, true);
  assert.equal(experiments(state, w, 'opening-tests')[0].variants.A.result_id, s1.id);

  // 2) 采纳备选结尾：只换末镜 voiceover/voiceover_zh 与 cta_line/cta_line_zh，不改首镜，且归档下游
  state.results.unshift({ id: 'r-p2', workId: w.id, module: 'production' });
  const s3 = editScript(state, w, {
    result_id: s2.id,
    cta_line: 'See full specs below.',
    cta_line_zh: '点下方核对完整规格。',
    adopted: true
  });
  assert.equal(s3.structured.cta_line, 'See full specs below.');
  assert.equal(s3.structured.cta_line_zh, '点下方核对完整规格。');
  assert.equal(s3.structured.shots[2].voiceover, 'See full specs below.');
  assert.equal(s3.structured.shots[2].voiceover_zh, '点下方核对完整规格。');
  assert.equal(s3.structured.shots[0].voiceover, 'Watch it fold flat.', '换结尾不应改动首镜');
  assert.equal(s3.structured.shots[1].voiceover, 'Fold it flat.', '换结尾不应改动正文镜');
  assert.equal(active(state, w, 'production'), undefined, '换结尾应归档旧制作单');
  assert.equal(s3.experiment_id, undefined, '换结尾不应冒充开头对照实验');
  assert.match(state.process_events.at(-1).title, /采用备选结尾/);
  assert.deepEqual(experiments(state, w, 'opening-tests'), [], '换结尾后不再当作纯开头对照实验');

  // 3) 可一键切回原主结尾，中文同步恢复
  const s4 = editScript(state, w, { result_id: s3.id, cta_line: 'Tap below to see sizes.', adopted: true });
  assert.equal(s4.structured.cta_line, 'Tap below to see sizes.');
  assert.equal(s4.structured.cta_line_zh, '点下方看尺寸。');
  assert.equal(s4.structured.shots[2].voiceover_zh, '点下方看尺寸。');

  // 4) 边界拦截：重复结尾、旧版本 ID、单镜脚本
  assert.throws(() => editScript(state, w, { result_id: s4.id, cta_line: 'Tap below to see sizes.' }), /另一个结尾/);
  assert.throws(() => editScript(state, w, { result_id: s1.id, cta_line: 'Other' }), /当前有效版本/);
  const oneShotWork = { id: 'w-one', title: '单镜', module: 'script', status: 'ready', revision: 1, strategy };
  const oneShotRes = { id: 'r-one', workId: oneShotWork.id, module: 'script', revision: 1, structured: { kind: 'script', duration_seconds: 3, hook_line: 'Hi', cta_line: 'Hi', shots: [{ id: 'S1', time_range: '0-3s', voiceover: 'Hi' }] } };
  assert.throws(() => editScript({ works: [oneShotWork], results: [oneShotRes], snapshots: [] }, oneShotWork, { result_id: 'r-one', cta_line: 'Bye' }), /独立分镜/);

  // 5) renderDesk 脚本页包含「只换结尾」按钮
  const deskHtml = renderDesk(state, w, 'script', s4);
  assert.match(deskHtml, /只换首句/);
  assert.match(deskHtml, /只换结尾/);
});

test('边界回归：强烈不推荐不反转、人工硬广标避坑、超速候选降权预警、旧稿兜底保留标记与修订清旧中文', async () => {
  // 1) 后端归一化 + 前端排行：「强烈不推荐」「不推荐，优先避坑」必须归为 avoid，不得误判 top
  const { code, data } = await runScriptStage({ module: 'script', title: '折叠碗' }, {
    hook_line: 'Still carrying bulky bowls?',
    hook_ab_variants: [
      { label: '反例', hook_line: 'Check this out!', recommend_tier: '强烈不推荐', reason: '偏硬广' }
    ],
    cta_line: 'See sizes below.',
    cta_ab_variants: [
      { label: '催单反例', cta_line: 'Grab it now!', recommend_tier: '不推荐，优先避坑', reason: '太生硬' }
    ],
    duration_seconds: 6,
    shots: [
      { id: 'S1', time_range: '0-3s', visual: 'a', voiceover: 'Still carrying bulky bowls?' },
      { id: 'S2', time_range: '3-6s', visual: 'b', voiceover: 'See sizes below.' }
    ]
  });
  assert.equal(code, 200);
  assert.equal(data.structured.hook_ab_variants[0].recommend_tier, 'avoid');
  assert.equal(data.structured.cta_ab_variants[0].recommend_tier, 'avoid');
  assert.equal(rankScriptOpenings(data.structured, {}).find(x => x.label === '反例').tier, 'avoid');
  assert.equal(rankScriptEndings(data.structured, {}).find(x => x.label === '催单反例').tier, 'avoid');

  // 2) 超出末镜 2 秒语速上限（8 词 / 6 词上限）的 CTA 即使标 top 也要降权并给出预警，且 checkScript 发出提醒
  const w = { id: 'w-reg', title: '折叠碗', module: 'script', status: 'ready', revision: 1, strategy: { tier: 'hesitant', pain: '收纳', proof: '硅胶可折平' } };
  const budgetScript = {
    kind: 'script', language: 'en-US', duration_seconds: 10, max_wpm: 180,
    hook_line: 'Still carrying bulky bowls?',
    cta_line: 'Tap the orange shopping cart link right below now.',
    cta_ab_variants: [
      { label: '合规短句', cta_line: 'See sizes below.', recommend_tier: 'rec' },
      { label: '超速推荐', cta_line: 'Click the link below to check all colors.', recommend_tier: 'top' }
    ],
    shots: [
      { id: 'S1', time_range: '0-3s', visual: 'a', voiceover: 'Still carrying bulky bowls?' },
      { id: 'S2', time_range: '3-8s', visual: 'b', voiceover: 'Fold it flat.' },
      { id: 'S3', time_range: '8-10s', visual: 'c', voiceover: 'Tap the orange shopping cart link right below now.' }
    ]
  };
  const rankedCtas = rankScriptEndings(budgetScript, w);
  assert.equal(rankedCtas[0].label, '合规短句', '合规短句应排在超速 CTA 前面');
  const overItem = rankedCtas.find(x => x.label === '超速推荐');
  assert.equal(overItem.overBudget, true);
  assert.match(overItem.reason, /超出末镜 2s 语速上限（8\/6 词）/);
  const cReport = checks({ works: [w], results: [{ id: 'r-b', workId: w.id, module: 'script', structured: budgetScript }], snapshots: [] }, w, 'script');
  assert.ok(cReport.preflight.warnings.some(msg => /超速推荐.*超出末镜 2 秒/.test(msg)));

  // 3) 旧稿缺少 hook_ab_variants 时自动补 3 条零虚构短句兜底（均通过 2 秒首镜校验），且采纳后保留 isFallback 标记与单变量实验归因
  const legacyNoVars = {
    kind: 'script', language: 'en-US', duration_seconds: 6,
    hook_line: 'Still packing bulky bowls?',
    cta_line: 'See sizes below.',
    shots: [
      { id: 'S1', time_range: '0-2s', visual: 'a', voiceover: 'Still packing bulky bowls?' },
      { id: 'S2', time_range: '2-4s', visual: 'b', voiceover: 'Fold flat.', visible_result: '变薄' },
      { id: 'S3', time_range: '4-6s', visual: 'c', voiceover: 'See sizes below.' }
    ]
  };
  const legacyHooks = rankScriptOpenings(legacyNoVars, w);
  assert.equal(legacyHooks.length, 4);
  for (const fb of legacyHooks.filter(x => x.isFallback)) {
    const tmp = structuredClone(legacyNoVars);
    tmp.hook_line = fb.line;
    tmp.shots[0].voiceover = fb.line;
    const rep = checks({ works: [w], results: [{ id: 'r-hfb', workId: w.id, module: 'script', structured: tmp }], snapshots: [] }, w, 'script');
    assert.equal(rep.can_advance, true, `兜底开头 "${fb.line}" 不应触发校验失败: ${rep.invalid_reason}`);
  }

  const wFb = { id: 'w-fb', title: '旧稿', module: 'script', status: 'ready', revision: 1, strategy: w.strategy };
  const rFb1 = { id: 'r-fb1', workId: wFb.id, module: 'script', revision: 1, structured: structuredClone(legacyNoVars) };
  const stFb = { works: [wFb], results: [rFb1], snapshots: [], process_events: [] };
  const ctasLegacy = rankScriptEndings(rFb1.structured, wFb);
  const pickFb = ctasLegacy[1];
  const rFb2 = editScript(stFb, wFb, {
    result_id: rFb1.id, cta_line: pickFb.line, cta_line_zh: pickFb.line_zh, cta_label: pickFb.label,
    recommend_tier: pickFb.ai_tier, is_fallback: true, adopted: true,
    fallback_cta_variants: ctasLegacy.filter((o, i) => i !== 1 && !o.isAdopted).map(o => ({
      label: o.label, mechanism: o.mechanism, cta_line: o.line, cta_line_zh: o.line_zh,
      recommend_tier: o.ai_tier, reason: o.reason, ...(o.isFallback ? { is_fallback: true } : {})
    }))
  });
  assert.equal(rFb2.structured.cta_is_fallback, true);
  assert.equal(rFb2.structured.cta_ab_variants.some(v => v.cta_line && !v.is_fallback), true, '原主结尾保留非兜底标记');
  assert.equal(rankScriptEndings(rFb2.structured, wFb).filter(x => x.isFallback).length, 3, '3 条通用备选仍保留 isFallback');

  // 采纳兜底开头后，仍保留 hook_is_fallback 且不影响开头单变量对照归因
  const hooksLegacy = rankScriptOpenings(rFb2.structured, wFb);
  const pickHookFb = hooksLegacy[1];
  const rFb3 = editScript(stFb, wFb, {
    result_id: rFb2.id, hook_line: pickHookFb.line, hook_line_zh: pickHookFb.line_zh, hook_label: pickHookFb.label,
    recommend_tier: pickHookFb.ai_tier, is_fallback: true, adopted: true,
    fallback_hook_variants: hooksLegacy.filter((o, i) => i !== 1 && !o.isAdopted).map(o => ({
      label: o.label, mechanism: o.mechanism, hook_line: o.line, hook_line_zh: o.line_zh,
      recommend_tier: o.ai_tier, reason: o.reason, ...(o.isFallback ? { is_fallback: true } : {})
    }))
  });
  assert.equal(rFb3.structured.hook_is_fallback, true);
  assert.equal(rankScriptOpenings(rFb3.structured, wFb).filter(x => x.isFallback).length, 3);
  const expGroup = experiments(stFb, wFb, 'opening-tests')[0];
  assert.equal(expGroup.comparisons.B.status, 'awaiting_snapshots', '采纳兜底开头不得误判 multiple_variables');

  // 4) 人工通过「只换结尾 / 只换首句」输入全新硬广催单或弱开场时，标记为 manual 且仍判为 avoid（不得误推为 top/rec）
  const rManualCta = editScript(stFb, wFb, { result_id: rFb3.id, cta_line: 'Order right now, hurry up!' });
  assert.equal(rManualCta.structured.cta_tier, 'manual');
  assert.equal(rankScriptEndings(rManualCta.structured, wFb).find(x => x.line === 'Order right now, hurry up!').tier, 'avoid');
  const rManualHook = editScript(stFb, wFb, { result_id: rManualCta.id, hook_line: 'Hi guys check out this bowl' });
  assert.equal(rManualHook.structured.hook_tier, 'manual');
  assert.equal(rankScriptOpenings(rManualHook.structured, wFb).find(x => x.line === 'Hi guys check out this bowl').tier, 'avoid');

  // 5) 「修改分镜」改写口播后，自动清理过期的中文对照，避免中英错配
  const rEdit = editScript(stFb, wFb, {
    result_id: rManualHook.id,
    seconds: 6,
    shots: [
      { time_range: '0-2s', visual: 'a', voiceover: 'New hook line.', visible_result: '', sfx: '' },
      { time_range: '2-4s', visual: 'b', voiceover: 'Fold flat.', visible_result: '变薄', sfx: '' },
      { time_range: '4-6s', visual: 'c', voiceover: 'Brand new CTA.', visible_result: '', sfx: '' }
    ]
  });
  assert.equal(rEdit.structured.shots[0].voiceover_zh, undefined);
  assert.equal(rEdit.structured.hook_line_zh, undefined);
  assert.equal(rEdit.structured.shots[2].voiceover_zh, undefined);
  assert.equal(rEdit.structured.cta_line_zh, undefined);

  // 6) cta_line 为空时与末镜口播相同也应被判重拦截
  const wDup = { id: 'w-dup', title: '判重', module: 'script', status: 'ready', revision: 1, strategy: {} };
  const rDup = { id: 'r-dup', workId: wDup.id, module: 'script', revision: 1, structured: { kind: 'script', duration_seconds: 6, hook_line: 'Hi.', shots: [{ id: 'S1', time_range: '0-3s', voiceover: 'Hi.' }, { id: 'S2', time_range: '3-6s', voiceover: 'Check below.' }] } };
  assert.throws(() => editScript({ works: [wDup], results: [rDup], snapshots: [] }, wDup, { result_id: rDup.id, cta_line: 'check below.' }), /另一个结尾/);
});
