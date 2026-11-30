// Small, purpose-built payloads for AI requests. The full local report is kept
// for manual export; these briefs cap what is re-sent on every question.
const LOAD_LABEL = {external: '外部', bodyweight: '自重', assisted: '辅助', unknown: '未确认'};
const dateOf = (instant, timeZone) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(new Date(instant)).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};
const shiftDate = (date, days) => { const next = new Date(date + 'T12:00:00Z'); next.setUTCDate(next.getUTCDate() + days); return next.toISOString().slice(0, 10); };
const number = value => Number(value).toLocaleString('zh-CN', {maximumFractionDigits: 1});
const sourceText = source => String(source ?? '').slice(0, 24);

function loadLabel(exercise) {
  if (exercise.recordMode === 'bodyweight_plus_extra') return '自重+额外';
  return LOAD_LABEL[exercise.loadType] ?? LOAD_LABEL.unknown;
}

function setWeight(set, exercise) {
  if (exercise.recordMode === 'bodyweight_plus_extra' && set.loadBreakdown?.status === 'confirmed') return `${number(set.loadBreakdown.extraWeight)}${exercise.unit}`;
  if (exercise.loadType === 'bodyweight' && set.loadBreakdown?.status === 'confirmed') return `${number(set.loadBreakdown.bodyWeight)}+${number(set.loadBreakdown.extraWeight)}${exercise.unit}`;
  return `${number(set.weight)}${exercise.unit}`;
}

function setTag(set) {
  const tags = [];
  if (set.performance?.setType === 'warmup') tags.push('热');
  if (set.performance?.setType === 'drop') tags.push('递');
  if (set.performance?.toFailure) tags.push('力');
  return tags.length ? `（${tags.join('+')}）` : '';
}

function performanceBrief(performance, exercise) {
  const sets = Array.isArray(performance?.sets) ? performance.sets : [];
  if (!sets.length) return '无有效组';
  const groups = new Map();
  for (const set of sets) {
    const weight = setWeight(set, exercise);
    if (!groups.has(weight)) groups.set(weight, []);
    groups.get(weight).push(set.reps + setTag(set));
  }
  return [...groups].map(([weight, reps]) => `${weight}×${reps.join('/')}`).join('、');
}

function healthBrief(health) {
  if (!health?.hasUsableData) return '无可用数据';
  const parts = [];
  for (const [type, label] of [['sleep', '睡眠'], ['hrv', 'HRV'], ['resting_heart_rate', '静息心率']]) {
    const groups = (health.trends ?? []).filter(group => group.type === type && group.values.length);
    if (!groups.length) continue;
    const group = groups.sort((a, b) => b.values.at(-1).date.localeCompare(a.values.at(-1).date))[0];
    const recent = group.values.filter(row => row.date >= shiftDate(health.period.lastDate, -6));
    const values = recent.length ? recent : group.values.slice(-3);
    const avg = values.reduce((sum, row) => sum + row.value, 0) / values.length;
    const shown = type === 'sleep' ? `${(avg / 60).toFixed(1)} 小时` : type === 'hrv' ? `${number(avg)} ms` : `${number(avg)} 次/分`;
    parts.push(`${label} ${shown}［${sourceText(group.source)}］${recent.length ? '' : '（较早）'}`);
  }
  return parts.length ? parts.join('；') : '无可用指标';
}

function cap(lines, maxChars, cutNote) {
  const text = lines.join('\n');
  if (text.length <= maxChars) return {text, charCount: text.length, truncated: false};
  let cut = text.slice(0, Math.max(200, maxChars - 80));
  const at = cut.lastIndexOf('\n');
  if (at > maxChars * 0.6) cut = cut.slice(0, at);
  cut += `\n${cutNote}`;
  return {text: cut, charCount: cut.length, truncated: true};
}

export function buildChatBrief(report, {maxChars = 4000, training = null} = {}) {
  const timeZone = report.period.timeZone, data = report.training;
  const sessionNames = new Map((training?.history ?? []).map(session => [session.id, session.name]));
  const lines = [
    '训练数据',
    `期间 ${report.period.firstDate} 至 ${report.period.lastDate}（${timeZone}）；历史 ${data.completedSessionCount} 次 / ${data.recordedSetCount} 组；近 7 天 ${data.recent7.completedSessionCount} 次 / ${data.recent7.recordedSetCount} 组；近 30 天 ${data.recent30.completedSessionCount} 次 / ${data.recent30.recordedSetCount} 组。`,
    '近期动作（30 天，最近三次）：'
  ];
  const exercises = (data.exercises ?? [])
    .filter(exercise => exercise.latest && exercise.historySummary?.recent30Count > 0)
    .sort((a, b) => String(b.latest.startedAt).localeCompare(String(a.latest.startedAt)));
  const top = exercises.slice(0, 10);
  for (const exercise of top) {
    const recent = (exercise.performances ?? []).slice(-3).reverse();
    const plan = recent.map(row => sessionNames.get(row.sessionID)).find(Boolean) ?? '';
    lines.push(`- ${plan ? plan + ' · ' : ''}${exercise.displayName}［${loadLabel(exercise)}］`);
    for (const session of recent) {
      const date = dateOf(session.sessionStartedAt, timeZone);
      const sessionPlan = sessionNames.get(session.sessionID) ?? '';
      const planTag = sessionPlan && sessionPlan !== plan ? `${sessionPlan} · ` : '';
      lines.push(`  ${(session.sets ?? []).length}组：${performanceBrief(session, exercise)} · ${planTag}${date}`);
    }
  }
  if (!top.length) lines.push('- 无');
  const health = healthBrief(report.health);
  if (health !== '无可用数据') lines.push(`健康（近 7 天均值）：${health}`);
  return cap(lines, Math.max(400, maxChars), '（已截断）');
}

export function buildDayBrief(report, {maxChars = 1200} = {}) {
  const training = report.training;
  const lines = [
    '训练频率',
    `历史 ${training.completedSessionCount} 次 / ${training.recordedSetCount} 组；近 7 天 ${training.recent7.completedSessionCount} 次 / ${training.recent7.recordedSetCount} 组；近 30 天 ${training.recent30.completedSessionCount} 次 / ${training.recent30.recordedSetCount} 组。`
  ];
  return cap(lines, Math.max(400, maxChars), '（已截断）');
}
