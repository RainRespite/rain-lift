// Small, purpose-built payloads for AI requests. The full local report is kept
// for manual export; these briefs cap what is re-sent on every question.
const LOAD_LABEL = {external: '外部', bodyweight: '自重', assisted: '辅助', unknown: '未确认'};
const PATTERN = {increasing_recorded_reps: '次数上升', declining_recorded_reps: '次数下降', unchanged_recorded_reps: '次数持平'};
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

function performanceBrief(performance, exercise) {
  const all = Array.isArray(performance?.sets) ? performance.sets : [];
  const working = all.filter(set => !set.performance?.setType || set.performance.setType === 'normal');
  const list = (working.length ? working : all).slice(0, 4);
  if (!list.length) return '无有效组';
  const groups = new Map();
  for (const set of list) {
    const weight = setWeight(set, exercise);
    if (!groups.has(weight)) groups.set(weight, []);
    groups.get(weight).push(set.reps);
  }
  const text = [...groups].map(([weight, reps]) => `${weight}×${reps.join('/')}`).join('、');
  const extra = performance.recordedSetCount - list.length;
  return text + (extra > 0 ? `…另${extra}组` : '');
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

export function buildChatBrief(report, {maxChars = 4000} = {}) {
  const timeZone = report.period.timeZone, training = report.training;
  const lines = [
    '训练数据',
    `期间 ${report.period.firstDate} 至 ${report.period.lastDate}（${timeZone}）；历史 ${training.completedSessionCount} 次 / ${training.recordedSetCount} 组；近 7 天 ${training.recent7.completedSessionCount} 次 / ${training.recent7.recordedSetCount} 组；近 30 天 ${training.recent30.completedSessionCount} 次 / ${training.recent30.recordedSetCount} 组。`,
    '近期动作（30 天）：'
  ];
  const exercises = (training.exercises ?? [])
    .filter(exercise => exercise.latest && exercise.historySummary?.recent30Count > 0)
    .sort((a, b) => String(b.latest.startedAt).localeCompare(String(a.latest.startedAt)));
  const top = exercises.slice(0, 10);
  for (const exercise of top) {
    const pattern = PATTERN[exercise.workingSetComparison?.recentPattern?.observation] ?? '';
    lines.push(`- ${exercise.displayName}［${loadLabel(exercise)}］${dateOf(exercise.latest.startedAt, timeZone)} ${performanceBrief(exercise.latest, exercise)}；近30天 ${exercise.historySummary.recent30Count} 次${pattern ? `；${pattern}` : ''}`);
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
