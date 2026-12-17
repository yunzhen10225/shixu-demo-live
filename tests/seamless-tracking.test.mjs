import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  active,
  buildAutoStrategyFromNeeds,
  checks,
  readyEvidence,
  runIssue,
  stagePickedMethods,
  updateDesk
} from '../public/flow.js';
import { logDesk } from '../public/process-log.js';
import { renderDesk } from '../public/desk.js';
import { methods, STAGE_METHOD_GROUPS } from '../public/methods.js';

test('buildAutoStrategyFromNeeds: 从完整调研结果自动拼装可推进策略并直接通过脚本准入校验', () => {
  const demo = JSON.parse(fs.readFileSync(new URL('../public/demo-state.json', import.meta.url), 'utf8'));
  const kurgo = structuredClone(demo.works.find(w => w.id === 'work-da1715cb-e3b4-4cfb-b06c-116852f14de0'));
  const needsRes = structuredClone(demo.results.find(r => r.workId === kurgo.id && r.module === 'needs'));
  const state = { works: [kurgo], results: [needsRes], snapshots: [], assets: [], materials: [], process_events: [] };

  const chosen = {
    tier_key: 'hesitant',
    tier_label: '有购买顾虑',
    selected_pains: [needsRes.structured.pains[1]],
    selected_scene: needsRes.structured.real_scenes[1],
    selected_angle: {
      key: 'proof_first',
      label: '打消顾虑证明切入',
      priority: '先回应收折顾虑，再近景实拍双手均匀下压，最后呈现平整收纳'
    }
  };
  const needsMethods = stagePickedMethods(kurgo, 'needs', state);
  const strat = buildAutoStrategyFromNeeds(kurgo, needsRes.structured, chosen, needsMethods, { approve: true });

  assert.equal(strat.decision, '推进');
  assert.equal(strat.tier, 'hesitant');
  assert.equal(strat.scene, needsRes.structured.real_scenes[1].scene_name);
  assert.equal(strat.priority, chosen.selected_angle.priority);
  assert.ok(readyEvidence(strat), '自动组装的策略应满足 readyEvidence');
  assert.match(strat.sources, /fold a bit funky/);

  const updated = updateDesk(state, {
    action: 'plan',
    id: kurgo.id,
    strategy: strat,
    materialIds: [],
    pain: chosen.selected_pains[0],
    scene: chosen.selected_scene,
    angle: chosen.selected_angle
  });
  assert.equal(updated.research_approved, true);
  assert.equal(updated.user_choices.selected_angle.key, 'proof_first');
  assert.equal(checks(state, updated, 'needs').can_advance, true);
  assert.equal(runIssue(state, updated, 'script'), '');
});

test('buildAutoStrategyFromNeeds: 调研字段被标记待补证或缺少外链时仍能优雅组装且不崩溃', () => {
  const w = {
    id: 'w-sparse',
    title: '便携折叠杯',
    brief: '食品级硅胶折叠，可放进通勤帆布包',
    market: '美国 (US)',
    platform: 'TikTok',
    module: 'needs',
    status: 'ready',
    product_workflow: true,
    strategy: {}
  };
  const sparseNeeds = {
    kind: 'needs',
    stage0_verdict: { decision: '待补证', competitor_stage: '待补证', dividend_type: '待补证', rationale: '待补证' },
    audience: { readiness_3q: { who: '待补证', why_now: '待补证', how_prove: '待补证' } },
    sab: { situation: '通勤带杯占包', product_action: '待补证', user_benefit: '待补证' },
    pains: [{ tag: '普通保温杯太占包', summary_zh: '通勤包塞不下大水杯', source_platform: 'Reddit', quote_original: '', source_url: '' }],
    real_scenes: [{ scene_name: '地铁口掏包喝水', usage_context: '单手展开硅胶杯接水' }],
    grounded_sources: []
  };
  const state = { works: [w], results: [{ id: 'r-sparse', workId: w.id, module: 'needs', structured: sparseNeeds }], snapshots: [], assets: [], materials: [] };
  const chosen = {
    tier_key: 'high_intent',
    selected_pains: [sparseNeeds.pains[0]],
    selected_scene: sparseNeeds.real_scenes[0],
    selected_angle: { key: 'compare', label: '痛点对比切入', priority: '先拍大水杯塞不进包，再拍折叠杯一压入袋' }
  };

  const strat = buildAutoStrategyFromNeeds(w, sparseNeeds, chosen, stagePickedMethods(w, 'needs', state), { approve: true });
  assert.equal(strat.decision, '推进');
  assert.ok(readyEvidence(strat));
  assert.match(strat.proof, /食品级硅胶折叠/);
  assert.match(strat.sources, /Reddit/);

  updateDesk(state, { action: 'plan', id: w.id, strategy: strat, materialIds: [], pain: chosen.selected_pains[0], scene: chosen.selected_scene, angle: chosen.selected_angle });
  assert.equal(runIssue(state, w, 'script'), '');

  // 空输入不抛错
  const emptyStrat = buildAutoStrategyFromNeeds({ title: '测试' }, null, {}, [], { approve: false });
  assert.equal(emptyStrat.tier, 'high_intent');
  assert.equal(emptyStrat.round, '1');
});

test('syncNeedsChoice: 后台无感记录选择，不写噪音日志，且不破坏已有脚本的 strategy 一致性', () => {
  const needsCard = methods.find(m => STAGE_METHOD_GROUPS.needs.includes(m.group)).id;
  const w = {
    id: 'w-sync',
    title: '折叠椅',
    module: 'needs',
    status: 'ready',
    strategy: { stageMethods: { needs: [needsCard] } }
  };
  const state = { works: [w], results: [], snapshots: [], assets: [], materials: [], process_events: [] };

  const uc1 = {
    tier_key: 'latent',
    tier_label: '潜在人群',
    selected_pains: [{ tag: '收纳太麻烦', summary_zh: '撤营塞不进原袋' }],
    selected_scene: { scene_name: '雨后后备箱旁' },
    selected_angle: { key: 'scene_demo', label: '真实场景实测切入', priority: '先拍雨后撤营现场' }
  };
  const res1 = updateDesk(state, {
    action: 'syncNeedsChoice',
    id: w.id,
    user_choices: uc1,
    strategy: { tier: 'latent', pain: '撤营塞不进原袋', scene: '雨后后备箱旁', priority: '先拍雨后撤营现场' }
  });
  logDesk(state, { action: 'syncNeedsChoice', id: w.id }, res1);

  assert.equal(w.user_choices.tier_key, 'latent');
  assert.equal(w.user_choices.selected_angle.key, 'scene_demo');
  assert.equal(w.strategy.pain, '撤营塞不进原袋');
  assert.deepEqual(w.strategy.stageMethods.needs, [needsCard]);
  assert.equal(state.process_events.length, 0, '静默留痕不应刷屏过程日志');

  // 一旦下游已有有效脚本，再在调研页点选卡片时，只同步 user_choices，不覆盖已有脚本绑定的 strategy 且不失效脚本
  const scriptRes = { id: 's-active', workId: w.id, module: 'script', stale: false, failed: false, structured: { kind: 'script', shots: [] } };
  state.results.push(scriptRes);
  w.module = 'script';
  const uc2 = { ...uc1, tier_key: 'high_intent', selected_pains: [{ tag: '新痛点', summary_zh: '换一个痛点看看' }] };
  updateDesk(state, {
    action: 'syncNeedsChoice',
    id: w.id,
    user_choices: uc2,
    strategy: { tier: 'high_intent', pain: '换一个痛点看看' }
  });
  assert.equal(w.user_choices.tier_key, 'high_intent');
  assert.equal(w.strategy.pain, '撤营塞不进原袋', '不应破坏下游已有脚本对应的 strategy.pain');
  assert.equal(active(state, w, 'script')?.id, 's-active', '不应静默作废已有脚本');

  // 运行中禁止静默修改，缺少 user_choices 报错
  w.status = 'running';
  assert.throws(() => updateDesk(state, { action: 'syncNeedsChoice', id: w.id, user_choices: uc2 }), /运行完/);
  w.status = 'ready';
  assert.throws(() => updateDesk(state, { action: 'syncNeedsChoice', id: w.id }), /缺少调研选择/);
});

test('renderDesk 视图：结构化调研页不重复渲染方向卡，下游无 strategy 时展示自动记录方向，拆解部件支持一键收藏', () => {
  const w = {
    id: 'w-view',
    title: '折叠宠物碗',
    brief: '遛狗便携',
    module: 'needs',
    status: 'ready',
    strategy: { tier: 'high_intent', pain: '普通碗占空间', scene: '公园遛狗', decision: '推进', round: '1' }
  };
  const rNeeds = {
    id: 'r-n',
    workId: w.id,
    module: 'needs',
    structured: {
      kind: 'needs',
      pains: [{ tag: '收纳难', summary_zh: '普通碗占空间' }],
      real_scenes: [{ scene_name: '公园遛狗' }]
    }
  };
  const state = { works: [w], results: [rNeeds], snapshots: [], assets: [], materials: [], method_feedback: [] };

  const needsHtml = renderDesk(state, w, 'needs', rNeeds);
  assert.doesNotMatch(needsHtml, /保存方向|修改方向|按此方向写脚本/);
  assert.match(needsHtml, /点选即自动记录/);

  // 未点选任何卡片直接切到第 2 步：不出现矛盾的「尚未在需求调研确认方向」，展示已自动记录的方向摘要
  const wUntouched = { id: 'w-auto', title: '折叠宠物碗', brief: '遛狗便携', module: 'needs', status: 'ready', strategy: {} };
  const rAutoNeeds = { ...rNeeds, id: 'r-auto', workId: wUntouched.id };
  const scriptHtml = renderDesk({ ...state, works: [wUntouched], results: [rAutoNeeds] }, wUntouched, 'script', null);
  assert.doesNotMatch(scriptHtml, /尚未在「需求调研」确认方向/);
  assert.match(scriptHtml, /当前方向（已自动记录）：.*收纳难.*公园遛狗/);

  // breakdown 拆解部件：未收藏显示「一键收藏」，已收藏显示「✓ 已收藏」
  const rBreak = {
    id: 'r-b',
    workId: w.id,
    module: 'breakdown',
    revision: 1,
    structured: {
      kind: 'breakdown',
      components: [
        { kind: 'opening', title: '反常识首句', text: '先抛出对比质疑', when: '替代品常见时' },
        { kind: 'proof', title: '同包对照', text: '并排放入小包', when: '主打便携时' }
      ]
    }
  };
  state.results.push(rBreak);
  state.materials.push({ id: 'mat-1', work_id: w.id, result_id: rBreak.id, kind: 'opening', title: '反常识首句', text: '先抛出对比质疑', when: '替代品常见时', source: '折叠宠物碗 v1' });

  const breakHtml = renderDesk(state, w, 'breakdown', rBreak);
  assert.match(breakHtml, /✓ 已收藏/);
  assert.match(breakHtml, /一键收藏/);
});

test('branch 第 2 轮回查：同动机人群更新本轮验证问题时允许建新轮次，空场景时自动回退 sab.situation', () => {
  const w = {
    id: 'w-r2',
    title: '露营椅',
    brief: '单手收折',
    module: 'review',
    status: 'ready',
    strategy: {
      round: '2',
      tier: 'hesitant',
      pain: '撤营塞不回收纳袋',
      scene: '后备箱旁',
      priority: '先拍入袋',
      sources: '实地记录',
      proof: '同款收纳袋实测',
      marketSignal: '同类演示记录',
      feedback: '第一轮点击高但转化低',
      decision: '推进',
      methodIds: []
    }
  };
  const state = { works: [w], results: [], snapshots: [], assets: [], materials: [] };
  const nextRound = updateDesk(state, {
    action: 'branch',
    id: w.id,
    strategy: { ...w.strategy, round: '2', feedback: '第二轮复查买家对承重的顾虑', decision: '待补证', methodIds: [] },
    materialIds: []
  });
  assert.notEqual(nextRound.id, w.id);
  assert.equal(nextRound.strategy.feedback, '第二轮复查买家对承重的顾虑');

  const sparseNoScene = {
    kind: 'needs',
    sab: { situation: '雨后营地收装备', product_action: '一拉折叠入袋', user_benefit: '不沾泥快速装车' },
    pains: [{ tag: '收纳难', summary_zh: '湿椅子装袋费劲' }],
    real_scenes: []
  };
  const autoStrat = buildAutoStrategyFromNeeds(
    { id: 'w-ns', title: '露营椅', brief: '单手折叠', strategy: {} },
    sparseNoScene,
    { tier_key: 'high_intent', selected_pains: [sparseNoScene.pains[0]], selected_scene: null },
    [],
    { approve: true }
  );
  assert.equal(autoStrat.scene, '雨后营地收装备');
  assert.ok(readyEvidence(autoStrat));
});

test('前端代码静态校验：已全面移除冗余保存文案、主按钮回车优先、暗色兼容与免登录一键启停', () => {
  const deskSrc = fs.readFileSync(new URL('../public/desk.js', import.meta.url), 'utf8');
  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const mcSrc = fs.readFileSync(new URL('../public/model-center.js', import.meta.url), 'utf8');
  const pwSrc = fs.readFileSync(new URL('../public/product-workflow.js', import.meta.url), 'utf8');

  assert.doesNotMatch(deskSrc, /保存方向|保存并写脚本/);
  assert.doesNotMatch(appSrc, /保存方向|保存并写脚本/);
  assert.doesNotMatch(mcSrc, /保存 Key 并立即生效|style="color:#246340"/);
  assert.match(appSrc, /data-needs-advance/);
  assert.match(appSrc, /syncNeedsChoice/);
  assert.match(appSrc, /customPain/);
  assert.match(mcSrc, /syncByokForm/);
  assert.match(mcSrc, /toggle-/);
  assert.ok(pwSrc.indexOf('value="run"') < pwSrc.indexOf('value="draft"'), '新建产品表单主按钮「创建并调研」应排在回车默认提交位');
});
