// Deterministic day-plan evidence: recent working sets per planned exercise,
// plus a conservative next-session suggestion the AI may only nudge.
import {identityConflict} from './data.js?v=2.4.1';
import {getExerciseLoadType} from './exercise-meta.js?v=2.4.1';
import {isWorkingSet,performanceDetails} from './performance.js?v=2.4.1';

export const EVIDENCE_LOOKBACK_DAYS = 120;
export const EVIDENCE_SESSIONS = 5;
const DAY = 86400000;
const validWeight = value => Number.isFinite(value) && value >= 0 && value <= 10000;
const validReps = value => Number.isInteger(value) && value >= 1 && value <= 999;
const validDate = value => Number.isFinite(value) && value > 0;
const clampSets = value => Math.max(1, Math.min(6, Number.isInteger(value) && value > 0 ? value : 3));
// Legacy sets predate set types; unclassified sets are treated as working so
// older history still contributes evidence. Explicit warm-up/drop sets never do.
const isEvidenceSet = set => isWorkingSet(set) || !set?.performance;
const dateText = value => new Date(value).toISOString().slice(0, 10);
const weightOf = set => validWeight(set?.weight) ? set.weight : null;
const extraOf = set => validWeight(set?.load?.extraWeightKg) ? set.load.extraWeightKg : null;

function modeOf(sets) {
  const modes = new Set(sets.map(set => set.load?.mode ?? 'legacy'));
  return modes.size === 1 ? [...modes][0] : 'mixed';
}

function usableSet(set, now) {
  return !!set && validDate(set.date) && set.date <= now && validWeight(set.weight) && validReps(set.reps);
}

function compactSets(sets, mode) {
  return sets.filter(isEvidenceSet).slice(0, 6).map(set => ({
    weight: mode === 'bodyweight_plus_extra' ? extraOf(set) : weightOf(set),
    reps: set.reps
  }));
}

function detailSet(set, mode) {
  const performance = set.performance, effort = performance?.effort,
    recordedType = performance?.setType,
    type = recordedType === 'normal' ? (performance?.toFailure ? 'failure' : 'working') : recordedType ?? 'working';
  return {
    type,
    weight: mode === 'bodyweight_plus_extra' ? extraOf(set) : weightOf(set),
    reps: set.reps,
    rpe: effort && Number.isFinite(effort.rpe) ? effort.rpe : null,
    rest: Number.isFinite(set.rest) ? set.rest : null
  };
}

// Full per-set history for the day planner: up to five recent sessions per
// exercise with set type, weight, reps, RPE and recorded rest.
export function buildDayDetail(training, exercises, {now = Date.now(), lookbackDays = EVIDENCE_LOOKBACK_DAYS} = {}) {
  const result = {};
  if (!Array.isArray(exercises) || !validDate(now)) return result;
  const history = [...(training?.history ?? [])]
    .filter(session => session.ended != null && validDate(session.ended) && session.ended <= now && session.ended >= now - lookbackDays * DAY)
    .sort((a, b) => b.started - a.started || b.ended - a.ended);
  for (const exercise of exercises) {
    if (!exercise || typeof exercise.id !== 'string') continue;
    const recent = [];
    for (const session of history) {
      if (recent.length >= EVIDENCE_SESSIONS) break;
      for (const movement of session.movements ?? []) {
        if (movement.exercise?.id !== exercise.id || movement.exercise.unit !== exercise.unit || !Array.isArray(movement.sets)) continue;
        const sets = movement.sets.filter(set => usableSet(set, now));
        if (!sets.length) continue;
        const mode = modeOf(sets);
        recent.push({date: dateText(session.started), loadMode: mode, setCount: sets.filter(isEvidenceSet).length, sets: sets.map(set => detailSet(set, mode))});
        break;
      }
    }
    const last = history.find(session => (session.movements ?? []).some(movement => movement.exercise?.id === exercise.id));
    result[exercise.id] = {
      recent,
      lastTrainedHoursAgo: last ? Math.max(0, Math.round((now - last.started) / 3600000)) : null
    };
  }
  return result;
}

function fallbackFor(exercise, basis) {
  return {sets: clampSets(exercise.target), weight: exercise.weight, reps: [...exercise.reps], basis: basis || '无可用历史，沿用计划'};
}

function suggestionFor(training, exercise, recent, metadata) {
  if (identityConflict(training, exercise.id)) return fallbackFor(exercise, '动作归属待整理，沿用计划');
  const latest = recent.find(row => row.working.length);
  if (!latest) return fallbackFor(exercise, '无近期工作组，沿用计划');
  const work = latest.working;
  const loadType = getExerciseLoadType(training, exercise, metadata);
  const mode = latest.mode === 'legacy' ? (loadType === 'external' ? 'external' : loadType) : latest.mode;
  const unit = exercise.unit;
  const baseWeight = mode === 'external' ? weightOf(work.at(-1)) : mode === 'bodyweight_plus_extra' ? extraOf(work.at(-1)) : null;
  if (baseWeight === null) {
    const basis = loadType === 'unknown' ? '负重类型未确认，沿用计划重量' : '该动作非外部负重，沿用计划重量';
    return {...fallbackFor(exercise, basis), sets: clampSets(work.length)};
  }
  const sameWeight = work.every(set => (mode === 'external' ? weightOf(set) : extraOf(set)) === baseWeight);
  const maxReps = exercise.progression?.enabled ? exercise.progression.maxReps : Math.max(...exercise.reps);
  const minReps = exercise.progression?.enabled ? exercise.progression.minReps : Math.min(...exercise.reps);
  const allAtTop = work.every(set => set.reps >= maxReps);
  const nearFailure = work.some(set => {
    const mark = performanceDetails(set);
    if (mark?.toFailure) return true;
    const effort = mark?.effort;
    return !!effort && (effort.kind === 'exact' || effort.kind === 'at_most') && effort.rpe > 8;
  });
  const step = Number.isFinite(exercise.step) && exercise.step >= .01 && exercise.step <= 1000 ? exercise.step : null;
  const repsText = work.map(set => set.reps).join('/');
  let weight = baseWeight, basis;
  if (!sameWeight) {
    basis = `最近 ${latest.date} 多重量，按最近一组 ${baseWeight}${unit} 保持`;
  } else if (nearFailure) {
    basis = `最近 ${latest.date} ${baseWeight}${unit}×${repsText}；接近力竭，保持`;
  } else if (allAtTop && step !== null) {
    const next = Math.round((baseWeight + step) * 100) / 100;
    if (next <= 10000) { weight = next; basis = `最近 ${latest.date} ${baseWeight}${unit}×${repsText}；加 ${step}${unit}`; }
    else basis = `最近 ${latest.date} ${baseWeight}${unit}×${repsText}；已到上限，保持`;
  } else if (!allAtTop) {
    basis = `最近 ${latest.date} ${baseWeight}${unit}×${repsText}；未到次数上限，保持`;
  } else {
    basis = `最近 ${latest.date} ${baseWeight}${unit}×${repsText}；无步进，保持`;
  }
  return {sets: clampSets(work.length), weight, reps: [...exercise.reps], basis, baseWeight, step, mode, minReps, maxReps};
}

export function buildDayEvidence(training, plan, {now = Date.now(), lookbackDays = EVIDENCE_LOOKBACK_DAYS, metadata = null} = {}) {
  const result = {};
  if (!plan || !Array.isArray(plan.exercises) || !validDate(now)) return result;
  const history = [...(training?.history ?? [])]
    .filter(session => session.ended != null && validDate(session.ended) && session.ended <= now && session.ended >= now - lookbackDays * DAY)
    .sort((a, b) => b.started - a.started || b.ended - a.ended);
  for (const exercise of plan.exercises) {
    if (!exercise || typeof exercise.id !== 'string') continue;
    const recent = [];
    for (const session of history) {
      if (recent.length >= EVIDENCE_SESSIONS) break;
      for (const movement of session.movements ?? []) {
        if (movement.exercise?.id !== exercise.id || movement.exercise.unit !== exercise.unit || !Array.isArray(movement.sets)) continue;
        const sets = movement.sets.filter(set => usableSet(set, now));
        if (!sets.length) continue;
        const mode = modeOf(sets);
        recent.push({date: dateText(session.started), unit: exercise.unit, mode, sets: compactSets(sets, mode), working: sets.filter(isEvidenceSet)});
        break;
      }
    }
    const loadType = getExerciseLoadType(training, exercise, metadata);
    result[exercise.id] = {
      recent: recent.map(row => ({date: row.date, unit: row.unit, mode: row.mode === 'legacy' && loadType === 'external' ? 'external' : row.mode, setCount: row.working.length, sets: row.sets})),
      suggest: suggestionFor(training, exercise, recent, metadata)
    };
  }
  return result;
}
