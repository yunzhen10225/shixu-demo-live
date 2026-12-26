import test from 'node:test';
import assert from 'node:assert/strict';
import {
  methods, STAGE_METHOD_GROUPS, STAGE_SLOTS, recommendMethods, recommendStageSlots, computeMethodStats, collectWorkStageMethods, stageOfMethod
} from '../public/methods.js';
import { chooseMethods, stagePickedMethods, prepare, updateDesk } from '../public/flow.js';
import { renderDesk } from '../public/desk.js';

test('四阶段方法库严格隔离：推荐和手选过滤均不跨阶段串台', () => {
  const needsCard = methods.find(m => m.group === '02').id;
  const scriptCard = methods.find(m => m.group === '04').id;
  const prodCard = methods.find(m => m.group === '05').id;
  const reviewCard = methods.find(m => m.group === '07').id;

  for (const [stage, allowed] of Object.entries(STAGE_METHOD_GROUPS)) {
    const picked = recommendMethods({
      module: stage,
      title: '折叠宠物碗',
      brief: '户外遛狗便携折叠碗',
      pain: '普通碗占空间',
      scene: '公园遛狗',
      ids: [needsCard, scriptCard, prodCard, reviewCard],
      strictStage: true
    }, 5);
    assert.equal(picked.length, 5);
    for (const m of picked) {
      assert.ok(allowed.includes(m.group), `${stage} 不应包含 ${m.id}(group ${m.group})`);
    }
  }
});

test('每个阶段运行前均有各槽位默认 Top 1（共 2 张）且支持独立持久化、禁止跨阶段与超限', () => {
  const w = {
    id: 'w-1', title: '折叠宠物碗', brief: '遛狗便携', module: 'needs',
    status: 'draft', revision: 0, strategy: {}
  };
  const state = { works: [w], results: [], snapshots: [], assets: [], method_feedback: [] };

  // 默认每个阶段都自动产出各槽位 Top 1 本阶段方法卡（script 3 槽位=3张，其余 2 槽位=2张），永不 0 张
  for (const [stage, expectedSlots] of [['needs', 2], ['script', 3], ['production', 2], ['review', 2]]) {
    const picked = stagePickedMethods(w, stage, state);
    assert.equal(picked.length, expectedSlots);
    for (const id of picked) {
      assert.equal(stageOfMethod(id), stage);
    }
    const slots = recommendStageSlots({ title: w.title, brief: w.brief, module: stage, pain: '收纳占空间', scene: '公园遛狗', tier: 'hesitant' }, null, 3);
    assert.equal(slots.length, expectedSlots);
    for (const sl of slots) {
      assert.equal(sl.candidates.length, 3);
      for (const c of sl.candidates) {
        assert.ok(sl.groups.includes(c.method.group), `${sl.key} 不应出现跨组卡 ${c.method.id}`);
        assert.ok(c.reason && c.reason.length > 0, `${sl.key} 必须输出明牌推荐理由`);
      }
    }
  }
  assert.ok(STAGE_SLOTS.script[0].title.includes('0–3s 开头'));
  assert.ok(STAGE_SLOTS.script[2].title.includes('分镜设计'));
  assert.deepEqual(STAGE_METHOD_GROUPS.production, ['05', '08']);

  // 独立持久化 script 与 production 阶段方法卡
  const scriptCards = methods.filter(m => STAGE_METHOD_GROUPS.script.includes(m.group)).slice(0, 4).map(m => m.id);
  const prodCards = methods.filter(m => STAGE_METHOD_GROUPS.production.includes(m.group)).slice(0, 2).map(m => m.id);
  const needsCard = methods.find(m => STAGE_METHOD_GROUPS.needs.includes(m.group)).id;

  updateDesk(state, { action: 'stageMethods', id: w.id, stage: 'script', methodIds: scriptCards });
  updateDesk(state, { action: 'stageMethods', id: w.id, stage: 'production', methodIds: prodCards });

  assert.deepEqual(stagePickedMethods(w, 'script', state), scriptCards);
  assert.deepEqual(stagePickedMethods(w, 'production', state), prodCards);

  // prepare() 带入本阶段所选方法卡并标记 strictStage
  w.module = 'script';
  const prepScript = prepare(state, w);
  assert.deepEqual(prepScript.work.strategy.methodIds, scriptCards);
  assert.equal(prepScript.work.strategy.strictStage, true);

  w.module = 'production';
  const prepProd = prepare(state, w);
  assert.deepEqual(prepProd.work.strategy.methodIds, prodCards);
  assert.equal(prepProd.work.strategy.strictStage, true);

  // 拒绝空列表、跨阶段卡片与超过 5 张
  assert.throws(() => updateDesk(state, { action: 'stageMethods', id: w.id, stage: 'script', methodIds: [] }), /至少保留 1 张/);
  assert.throws(() => updateDesk(state, { action: 'stageMethods', id: w.id, stage: 'script', methodIds: [needsCard] }), /不属于当前阶段/);
  const sixScript = methods.filter(m => STAGE_METHOD_GROUPS.script.includes(m.group)).slice(0, 6).map(m => m.id);
  assert.throws(() => updateDesk(state, { action: 'stageMethods', id: w.id, stage: 'script', methodIds: sixScript }), /最多选择 5 张/);
});

const publication = {
  video_id: 'v1', account: 'shop', platform: 'TikTok', traffic_source: '自然',
  published_at: '2025-02-01T00:00:00Z', captured_at: '2025-02-04T00:00:00Z', views: 1000
};

test('按阶段记录自然流量：3s留存归脚本、完播归制作+脚本、点击/订单归需求，demo 快照不参与', () => {
  const needsId = methods.find(m => m.group === '01').id;
  const scriptId = methods.find(m => m.group === '04').id;
  const prodId = methods.find(m => m.group === '05').id;
  const reviewId = methods.find(m => m.group === '07').id;

  const w = { id: 'w-2', title: '折叠椅', strategy: { stageMethods: { needs: [needsId], script: [scriptId], production: [prodId], review: [reviewId] } } };
  const results = [
    { id: 'r-needs', workId: 'w-2', module: 'needs', method_ids: [needsId] },
    { id: 'r-script', workId: 'w-2', module: 'script', method_ids: [scriptId] },
    { id: 'r-prod', workId: 'w-2', module: 'production', script_id: 'r-script', method_ids: [prodId] },
    { id: 'r-rev', workId: 'w-2', module: 'review', script_id: 'r-script', method_ids: [reviewId] }
  ];

  // 场景 A：只有 3s 留存高（42%），无完播、无点击/订单 -> 仅脚本提权，需求/制作不受影响
  const stateA = {
    works: [w], results,
    snapshots: [
      { ...publication, id: 's-real', demo: false, work_id: 'w-2', result_id: 'r-script', retention_3s: 42 },
      { id: 's-demo', demo: true, work_id: 'w-2', result_id: 'r-script', retention_3s: 5, completion_rate: 2, orders: 0, views: 5000 }
    ],
    method_feedback: []
  };
  const statsA = computeMethodStats(stateA);
  assert.ok(statsA.get(scriptId).delta > 0);
  assert.equal(statsA.get(scriptId).avgRetention3s, 42);
  assert.equal(statsA.get(prodId).delta, 0);
  assert.equal(statsA.get(needsId).delta, 0);

  // 场景 B：完播高（30%）且订单 3、点击 50/1000 -> 制作提权、需求提权、脚本也受益、复盘展示订单徽章
  const stateB = {
    works: [w], results,
    snapshots: [{ ...publication, id: 's-real-2', demo: false, work_id: 'w-2', result_id: 'r-script', views: 1000, completion_rate: 30, product_clicks: 50, orders: 3 }],
    method_feedback: []
  };
  const statsB = computeMethodStats(stateB);
  assert.ok(statsB.get(prodId).delta > 0);
  assert.equal(statsB.get(prodId).avgCompletion, 30);
  assert.ok(statsB.get(needsId).delta > 0);
  assert.equal(statsB.get(needsId).ordersSum, 3);
  assert.ok(statsB.get(scriptId).delta > 0);
  assert.match(statsB.get(reviewId).badge, /订单 3/);

  // 场景 C：人工反馈 👍/👎 立即影响对应阶段权重
  const stateC = {
    works: [w], results, snapshots: [{ ...publication, id: 's-vote', result_id: 'r-script', work_id: w.id }],
    method_feedback: [
      { method_id: reviewId, verdict: 'up', work_id: 'w-2', video_id: 'v1' },
      { method_id: prodId, verdict: 'down', work_id: 'w-2', video_id: 'v1' }
    ]
  };
  const statsC = computeMethodStats(stateC);
  assert.ok(statsC.get(reviewId).delta > 0);
  assert.ok(statsC.get(prodId).delta < 0);

  // collectWorkStageMethods 正确按 4 阶段分组，且不被后续预选或未运行阶段污染
  const grouped = collectWorkStageMethods(stateB, w, results[1]);
  assert.deepEqual(grouped, { needs: [needsId], script: [scriptId], production: [prodId], review: [reviewId] });

  const scriptId2 = methods.find(m => m.group === '03' && m.id !== scriptId).id;
  const prodId2 = methods.find(m => m.group === '05' && m.id !== prodId).id;
  const wPolluted = {
    id: 'w-pollute', title: '防污染测试',
    strategy: { stageMethods: { script: [scriptId2], production: [prodId2] } }
  };
  const statePolluted = {
    works: [wPolluted],
    results: [
      { id: 'r-n', workId: 'w-pollute', module: 'needs', method_ids: [needsId] },
      { id: 'r-s-v1', workId: 'w-pollute', module: 'script', method_ids: [scriptId] }
    ],
    snapshots: [{ ...publication, id: 's-v1', demo: false, work_id: 'w-pollute', result_id: 'r-s-v1', retention_3s: 45, completion_rate: 35 }],
    method_feedback: []
  };
  const groupedClean = collectWorkStageMethods(statePolluted, wPolluted, statePolluted.results[1]);
  assert.deepEqual(groupedClean, { needs: [needsId], script: [scriptId], production: [], review: [] });
  const statsClean = computeMethodStats(statePolluted);
  assert.ok(statsClean.get(scriptId).delta > 0);
  assert.equal(statsClean.get(scriptId2), undefined);
  assert.equal(statsClean.get(prodId2), undefined);
});

test('盲评与发布效果分开：仅有盲评不改变制作方法推荐', () => {
  const prodId = methods.find(m => m.group === '05').id;
  const w = { id: 'w-3', title: '桌垫', strategy: { stageMethods: { production: [prodId] } } };
  const state = {
    works: [w],
    results: [{ id: 'r-s', workId: 'w-3', module: 'script' }, { id: 'r-p', workId: 'w-3', module: 'production', script_id: 'r-s', method_ids: [prodId] }],
    snapshots: [{ ...publication, id: 's-b', demo: false, work_id: 'w-3', result_id: 'r-s', blind_score_v0: 86 }],
    method_feedback: []
  };
  const stats = computeMethodStats(state);
  assert.equal(stats.get(prodId).delta, 0);
  assert.equal(stats.get(prodId).avgScore, 86);
});

test('renderDesk 视图校验：需求调研去掉空购买方向卡，下游三阶段仅留一行只读摘要，且每阶段均有专属方法卡', () => {
  const wEmpty = { id: 'w-ui-1', title: '折叠宠物碗', brief: '遛狗便携', module: 'needs', status: 'ready', revision: 1, strategy: {} };
  const state = { works: [wEmpty], results: [], snapshots: [], assets: [], method_feedback: [] };

  // 1) needs 未定方向时：不出现「购买方向」和「手动填写方向」，出现展开的需求调研方法卡（双槽位，各默认勾选 Top 1 共 2 张 + 明牌推荐理由）
  const needsHtml = renderDesk(state, wEmpty, 'needs', null);
  assert.doesNotMatch(needsHtml, /购买方向|手动填写方向/);
  assert.match(needsHtml, /需求调研方法卡/);
  assert.match(needsHtml, /01 经营判断 · 02 人群与选品/);
  assert.match(needsHtml, /立项与市场判断/);
  assert.match(needsHtml, /人群分层与痛点深挖/);
  assert.match(needsHtml, /💡 推荐理由：/);
  assert.doesNotMatch(needsHtml, /·\s*0 张/);
  assert.match(needsHtml, /🔥 Top 1 强烈推荐/);
  assert.match(needsHtml, /展开更多选择/);
  assert.equal((needsHtml.match(/checked/g) || []).length, 2);

  // 2) script / production / review：无购买方向决策 UI，只有一行只读摘要 + 回第 1 步链接 + 各自双槽位专属方法卡
  const wConfirmed = {
    id: 'w-ui-2', title: '折叠宠物碗', brief: '遛狗便携', module: 'script', status: 'ready', revision: 2,
    strategy: { tier: 'hesitant', pain: '普通碗占空间', scene: '公园遛狗', decision: '推进', round: '1' }
  };
  const state2 = { works: [wConfirmed], results: [], snapshots: [], assets: [], method_feedback: [] };

  for (const [stage, expectedTitle, expectedGroups, expectedSlot, expectedChecked] of [
    ['script', '脚本分镜方法卡', '04 开头钩子 · 03 正文口播 · 分镜画面设计', '分镜设计与画面节拍', 3],
    ['production', '制作准备方法卡', '05 布景与实拍 · 08 样片与AI控制', '样片验收与 AI 生成控制', 2],
    ['review', '发布复盘方法卡', '07 效果复盘 · 06 渠道与投放', '数据诊断与归因复测', 2]
  ]) {
    const html = renderDesk(state2, wConfirmed, stage, null);
    assert.doesNotMatch(html, /手动填写方向|调整方向|修改方向|另开购买动机/);
    assert.match(html, /desk-direction-bar/);
    assert.match(html, /当前方向：犹豫待解 · 普通碗占空间 · 公园遛狗/);
    assert.match(html, /data-step-stage="needs"/);
    assert.match(html, new RegExp(expectedTitle));
    assert.match(html, new RegExp(expectedGroups));
    assert.match(html, new RegExp(expectedSlot));
    assert.match(html, /💡 推荐理由：/);
    assert.doesNotMatch(html, /·\s*0 张/);
    assert.match(html, /🔥 Top 1 强烈推荐/);
    assert.match(html, /展开更多选择/);
    assert.equal((html.match(/checked/g) || []).length, expectedChecked);
    assert.match(html, new RegExp(`data-stage-panel="w-ui-2:${stage}"`));
  }

  // 3) 已有结果时修改本阶段预选方法卡，摘要同步提示「本轮已用 X 张 · 下轮已选 Y/5 张」
  const sIds = methods.filter(m => STAGE_METHOD_GROUPS.script.includes(m.group)).slice(0, 4).map(m => m.id);
  const wWithDiff = {
    ...wConfirmed,
    strategy: { ...wConfirmed.strategy, stageMethods: { script: sIds } }
  };
  const rScript = { id: 'r-sc-1', workId: wWithDiff.id, module: 'script', method_ids: sIds.slice(0, 2) };
  const htmlDiff = renderDesk({ ...state2, works: [wWithDiff], results: [rScript] }, wWithDiff, 'script', rScript);
  assert.match(htmlDiff, /本轮已用 2 张 · 下轮已选 4\/5 张/);
});
