import {demo, observation} from './attribution.js';

const clean = x => typeof x === 'string' ? x.trim() : '';
const key = x => clean(x).toLowerCase().replace(/\s+/g,' ');
const present = x => key(x) && !/^(?:-+|—|未知|暂无|未填|未提供|待补充?|不详|未确认|无|unknown|null|none|n\/?a)$/i.test(key(x));
const HOUR = 3600000;
const organic = /自然|免费|推荐流|for\s*you|\bfyp\b|\borganic\b/i;
const paid = /广告|投流|投放|付费|推广|加热|千川|dou\+|gmv\s*max|\b(?:paid|ads?|promoted|sponsored)\b/i;
export function isOrganicSnapshot(s) {
  return organic.test(s.traffic_source) && !paid.test(s.traffic_source) && (s.ad_cost == null || s.ad_cost === 0);
}
export function sourceGroup(s) {
  if (isOrganicSnapshot(s)) return 'organic';
  return paid.test(s.traffic_source) && !organic.test(s.traffic_source) ? 'paid' : 'other';
}

// One observation per publication. Older captures are retained as evidence, never added together.
// The script that was actually published may have been superseded since then.
export function selectReviewSamples(state = {}, now = Date.now()) {
  const works = new Map((state.works || []).filter(Boolean).map(w => [w.id,w]));
  const scripts = new Map((state.results || []).filter(r => r?.module === 'script').map(r => [r.id,r]));
  const rows = [], groups = new Map(), ids = new Map();
  for (const snap of state.snapshots || []) {
    if (!snap) continue;
    const script = scripts.get(snap.result_id), work = works.get(snap.work_id);
    const platform = [snap.platform,script?.basis?.platform,work?.platform].find(present) || '';
    const row = {snap,script,work,platform,kind:'check',reason:'',hours:null};
    rows.push(row);
    if (demo(snap) || demo(work) || demo(script)) {
      row.kind = 'demo'; row.reason = '演示数据不参与复盘统计。'; continue;
    }
    if (!clean(snap.id) || !present(snap.video_id)) {
      row.reason = '缺少发布记录或视频编号。'; continue;
    }
    ids.set(snap.id,(ids.get(snap.id) || 0) + 1);
    if (!work || !script || script.failed || script.workId !== work.id || script.id.startsWith('res-err-') ||
        (script.status && script.status !== 'ready')) {
      row.kind = 'unlinked'; row.reason = '请关联到实际发布的作品和脚本版本。'; continue;
    }
    if (!platform) {row.reason = '请补充发布平台。'; continue;}
    const groupKey = JSON.stringify([key(platform),clean(snap.video_id)]);
    if (!groups.has(groupKey)) groups.set(groupKey,[]);
    groups.get(groupKey).push(row);
  }
  for (const group of groups.values()) {
    const distinct = fn => new Set(group.map(fn).filter(x => x != null && x !== '')).size > 1;
    const conflict =
      group.some(r => ids.get(r.snap.id) > 1) ? '采集记录编号重复。' :
      distinct(r => r.script.id) ? '同一视频关联了不同脚本，请核对版本。' :
      group.some(r => {const p=r.script.basis?.platform || r.work.platform; return present(p) && key(p)!==key(r.platform);}) ? '视频平台与脚本不一致。' :
      distinct(r => present(r.snap.account) ? clean(r.snap.account) : '') ? '同一视频的发布账号不一致。' :
      distinct(r => Number.isFinite(Date.parse(r.snap.published_at)) ? Date.parse(r.snap.published_at) : null) ? '同一视频的发布时间不一致。' : '';
    const valid = [];
    for (const r of group) {
      const s = r.snap, sample = observation(s);
      r.hours = sample.hours;
      if (conflict) {r.kind='conflict';r.reason=conflict;continue;}
      if (Date.parse(s.captured_at)>now) {r.reason='采集时间在未来，请核对时区。';continue;}
      if (sample.hours == null) {r.reason=sample.reason;continue;}
      if (sample.hours < 72) {
        r.due = Date.parse(s.published_at)+72*HOUR;
        r.kind = now >= r.due ? 'due' : 'waiting';
        r.reason = r.kind==='due' ? '早期数据已留存，请补采满 72 小时的数据。' : '发布未满 72 小时，暂不计算表现。';
        continue;
      }
      if (!sample.ready) {r.reason=sample.reason;continue;}
      if (organic.test(s.traffic_source) && s.ad_cost>0 && !paid.test(s.traffic_source)) {
        r.reason='标记为自然流量但有广告花费，请核对来源。';continue;
      }
      valid.push(r);
    }
    if (!valid.length) continue;
    if (new Set(valid.map(r => sourceGroup(r.snap)==='other' ? key(r.snap.traffic_source) : sourceGroup(r.snap))).size>1) {
      for (const r of valid) {r.kind='conflict';r.reason='同一视频存在不同来源，请先核对流量口径。';}
      continue;
    }
    // The first eligible capture is closest to the 72h checkpoint. Newest saved correction wins an exact tie.
    valid.sort((a,b) => a.hours-b.hours);
    for (const r of group) {
      if (r === valid[0]) {
        r.kind='eligible';
        r.reason=isOrganicSnapshot(r.snap) ? '自然流量，已记录的表现可作为方法推荐参考。' : '单独观察，不自动调整方法推荐。';
      } else if ((r.kind==='check' && !r.reason) || r.kind==='due' || r.kind==='waiting') {
        r.kind='history';r.reason='已选用同一视频最接近 72 小时的合格记录。';
      }
    }
  }
  return {rows,eligible:rows.filter(r => r.kind==='eligible').map(r => r.snap)};
}
