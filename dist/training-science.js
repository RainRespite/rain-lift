// Conservative, transparent training-volume and readiness rules for the day
// planner. These are general healthy-adult heuristics, not medical advice.
import {healthSummary} from './health.js?v=2.3.4';
import {isWorkingSet} from './performance.js?v=2.3.4';
import {buildDayEvidence} from './ai-plan.js?v=2.3.4';

export const VOLUME_LIMITS = {
  胸: {min: 10, max: 20},
  背: {min: 10, max: 20},
  腿: {min: 10, max: 20},
  肩: {min: 8, max: 18},
  手臂: {min: 6, max: 14},
  核心: {min: 6, max: 16}
};
const DEFAULT_LIMIT = {min: 8, max: 18};
const DAY = 86400000;
const validTime = value => Number.isFinite(value) && value > 0;
const finite = value => typeof value === 'number' && Number.isFinite(value);
const isEvidenceSet = set => isWorkingSet(set) || !set?.performance;
const limitsFor = group => VOLUME_LIMITS[group] ?? DEFAULT_LIMIT;
const groupOf = exercise => typeof exercise?.group === 'string' && exercise.group.trim() ? exercise.group.trim().slice(0, 30) : null;

export function weeklyVolume(training, {now = Date.now(), days = 7} = {}) {
  const start = now - days * DAY, groups = {};
  let ungroupedSets = 0;
  for (const session of training?.history ?? []) {
    if (session.ended == null || !validTime(session.ended) || session.ended > now) continue;
    for (const movement of session.movements ?? []) {
      const group = groupOf(movement.exercise);
      for (const set of movement.sets ?? []) {
        if (!validTime(set.date) || set.date < start || set.date > now || !isEvidenceSet(set)) continue;
        if (!group) { ungroupedSets++; continue; }
        groups[group] ??= {sets: 0, sessions: new Set(), lastTrainedAt: 0};
        groups[group].sets++;
        groups[group].sessions.add(session.id);
        groups[group].lastTrainedAt = Math.max(groups[group].lastTrainedAt, set.date);
      }
    }
  }
  for (const group of Object.values(groups)) {
    group.sessions = group.sessions.size;
    group.lastTrainedAt = group.lastTrainedAt || null;
  }
  return {days, groups, ungroupedSets};
}

function valuesFor(days, type) {
  const bySource = new Map();
  for (const day of days) {
    for (const metric of day.metrics) {
      if (metric.type !== type || !finite(metric.value)) continue;
      if (!bySource.has(metric.source)) bySource.set(metric.source, []);
      bySource.get(metric.source).push({date: day.date, value: metric.value});
    }
  }
  return [...bySource.entries()].map(([source, values]) => ({source, values}));
}

const average = values => values.reduce((sum, row) => sum + row.value, 0) / values.length;

export function readinessFromDays(days) {
  if (!Array.isArray(days) || !days.length) return {status: 'unknown', reasons: ['没有可用的近期健康数据'], signals: {}};
  const recent = days.slice(-3), baseline = days.slice(-17, -3), signals = {}, reasons = [];
  let usable = false, strongLow = false;
  const sleepRows = valuesFor(recent, 'sleep').filter(row => row.values.length >= 2);
  if (sleepRows.length) {
    usable = true;
    const row = sleepRows.sort((a, b) => b.values.at(-1).date.localeCompare(a.values.at(-1).date))[0];
    const avg = average(row.values);
    signals.sleep = {status: avg < 360 ? 'low' : 'normal', average: Math.round(avg), source: row.source};
    if (avg < 360) reasons.push(`近期睡眠约 ${(avg / 60).toFixed(1)} 小时`);
    if (avg < 300) strongLow = true;
  }
  for (const [type, label, test] of [
    ['hrv', 'HRV', (recentAvg, baseAvg) => recentAvg < baseAvg * .85],
    ['resting_heart_rate', '静息心率', (recentAvg, baseAvg) => recentAvg > baseAvg + 5]
  ]) {
    const rows = valuesFor(recent, type).map(row => ({
      ...row,
      base: valuesFor(baseline, type).find(base => base.source === row.source)?.values ?? []
    })).filter(row => row.values.length >= 2 && row.base.length >= 4);
    if (!rows.length) continue;
    usable = true;
    const row = rows.sort((a, b) => b.values.at(-1).date.localeCompare(a.values.at(-1).date))[0];
    const recentAvg = average(row.values), baseAvg = average(row.base);
    const low = test(recentAvg, baseAvg);
    signals[type] = {status: low ? 'low' : 'normal', recent: Math.round(recentAvg * 10) / 10, baseline: Math.round(baseAvg * 10) / 10, source: row.source};
    if (low) reasons.push(`${label}较基线${type === 'hrv' ? '偏低' : '偏高'}（${Math.round(recentAvg * 10) / 10} vs ${Math.round(baseAvg * 10) / 10}）`);
  }
  const lowCount = Object.values(signals).filter(signal => signal.status === 'low').length;
  const status = strongLow || lowCount >= 2 ? 'low' : lowCount === 1 ? 'watch' : usable ? 'normal' : 'unknown';
  if (!reasons.length) reasons.push(usable ? '睡眠、HRV 与静息心率没有明显异常' : '健康数据不足，按训练表现安排');
  return {status, reasons, signals};
}

export function readiness(health, {now = Date.now()} = {}) {
  try {
    if (!health?.records?.length) return readinessFromDays([]);
    const summary = healthSummary(health, {now, days: 17, timeZone: health.timeZone});
    return readinessFromDays(summary.days);
  } catch { return {status: 'unknown', reasons: ['健康数据无法读取，按训练表现安排'], signals: {}}; }
}

export function buildDayScience(training, plan, {now = Date.now(), health = null, metadata = null} = {}) {
  const evidence = buildDayEvidence(training, plan, {now, metadata});
  const volume = weeklyVolume(training, {now});
  const readinessInfo = readiness(health, {now});
  const groups = {};
  let ungrouped = 0;
  for (const exercise of plan?.exercises ?? []) {
    const group = groupOf(exercise);
    if (!group) { ungrouped++; continue; }
    const limits = limitsFor(group), prior = volume.groups[group];
    groups[group] ??= {
      group, weeklySets: prior?.sets ?? 0, sessions: prior?.sessions ?? 0,
      lastTrainedAt: prior?.lastTrainedAt ?? null, min: limits.min, max: limits.max,
      fixedToday: 0, optional: []
    };
    if (exercise.optional) groups[group].optional.push({id: exercise.id, name: exercise.name, target: exercise.target});
    else groups[group].fixedToday += exercise.target;
  }
  for (const group of Object.values(groups)) {
    group.remainingToMax = Math.max(0, group.max - group.weeklySets - group.fixedToday);
    group.hoursSinceLast = group.lastTrainedAt ? Math.round((now - group.lastTrainedAt) / 3600000) : null;
    group.recentlyTrained = group.hoursSinceLast !== null && group.hoursSinceLast < 48;
  }
  const notes = [];
  for (const group of Object.values(groups)) {
    if (group.weeklySets >= group.max) notes.push(`${group.group}本周已 ${group.weeklySets} 组，达到上限，今天不再加可选动作`);
    else if (group.weeklySets < group.min && group.optional.length) notes.push(`${group.group}本周仅 ${group.weeklySets} 组，低于 ${group.min}，可选动作优先补${group.group}`);
  }
  if (readinessInfo.status === 'low') notes.push('恢复信号偏低：不加重，可选动作各减 1 组');
  else if (readinessInfo.status === 'watch') notes.push('恢复信号一般：保持重量，不追加强度');
  if (ungrouped) notes.push(`${ungrouped} 个动作未设置主类，不参与周组数约束`);
  return {evidence, volume, readiness: readinessInfo, groups, notes: notes.slice(0, 4)};
}

// Enforce the rules after the model answers: optional volume yields first to
// the weekly cap, fixed plan rows are preserved, and a low readiness day
// never increases load.
export function applyDayScience(draft, science, plan, {now = Date.now()} = {}) {
  if (!draft || !science) return draft;
  const groupByID = new Map((plan?.exercises ?? []).map(exercise => [exercise.id, groupOf(exercise)]));
  const rows = draft.exercises.map(row => ({...row}));
  const notes = [...(science.notes ?? [])];
  if (science.readiness?.status === 'low') {
    let changed = false;
    for (const row of rows) {
      if (row.fixed === false && row.include === false) continue;
      const suggestion = science.evidence?.[row.id]?.suggest;
      if (row.fixed === false && row.sets > 1) { row.sets--; changed = true; }
      if (suggestion?.baseWeight != null && row.weight > suggestion.baseWeight) {
        row.weight = suggestion.baseWeight;
        row.why = (suggestion.basis || row.why).slice(0, 40);
        changed = true;
      }
    }
    if (changed) notes.push('恢复偏低：今天不加重，可选动作减 1 组');
  }
  for (const group of Object.values(science.groups ?? {})) {
    if (!group.recentlyTrained || group.weeklySets < group.min) continue;
    const candidates = rows.filter(row => row.fixed === false && row.include !== false && groupByID.get(row.id) === group.group);
    if (!candidates.length) continue;
    for (const row of candidates) row.include = false;
    notes.push(`${group.group} 48 小时内已练，今天不加可选动作`);
  }
  const projected = {};
  for (const row of rows) {
    if (row.fixed === false && row.include === false) continue;
    const group = groupByID.get(row.id);
    if (group) projected[group] = (projected[group] ?? 0) + row.sets;
  }
  for (const group of Object.values(science.groups ?? {})) {
    let total = (projected[group.group] ?? 0) + group.weeklySets;
    if (total <= group.max) continue;
    const candidates = rows.filter(row => row.fixed === false && row.include !== false && groupByID.get(row.id) === group.group)
      .sort((a, b) => b.sets - a.sets);
    if (!candidates.length) continue;
    for (const row of candidates) {
      if (total <= group.max) break;
      const cut = Math.min(row.sets - 1, total - group.max);
      if (cut > 0) { row.sets -= cut; total -= cut; }
      if (total > group.max && row.sets <= 1) { row.include = false; total -= 1; }
    }
    const todayTotal = Math.max(0, total - group.weeklySets);
    notes.push(`${group.group}本周 ${group.weeklySets} 组，今天合计压到 ${todayTotal} 组（上限 ${group.max}）`);
  }
  draft.exercises = rows;
  draft.notes = [...new Set([...(draft.notes ?? []), ...notes])].slice(0, 4);
  return draft;
}
