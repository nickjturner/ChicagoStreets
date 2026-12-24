// story-progress.js — Story Mode day progress, progressive locking and Dev Mode hooks.
//
// Day 1 is always unlocked. Finishing Day N unlocks Day N+1:
//   • Dev Mode on  — Day N+1 unlocks at once (sequential, same as completing a day in the debug flow).
//   • Dev Mode off — Day N+1 must pass the midnight weekday gate. That gate is STUBBED to always open
//                    for now (midnightWeekdayGate); replace its body when the real weekday schedule lands.
//
// Week 1 keeps its original save key (STORY_CONFIG.saveKey). Each other week gets its own key
// (`story:week-2`), so Week 1 data and APIs are untouched. Week-aware helpers take a weekId and
// default to the Week 1 behaviour when it is omitted where applicable.
//
// Progress is pure data and saved under STORY_CONFIG.saveKey through save.js.
// Shape: { completedDays: string[], completedAt: { [dayId]: ms }, devUnlockAll: boolean }
import { STORY_CONFIG, WEEK_ONE, WEEKS, getWeek } from './story-config.js';
import { load, remove, save } from '../save.js';

export const STORY_WEEK = WEEK_ONE;
export const STORY_DAYS = WEEK_ONE.days;
const DAY_IDS = new Set(STORY_DAYS.map((d) => d.id));

const WEEK_BY_ID = new Map(WEEKS.map((w) => [w.id, w]));
const DAY_IDS_BY_WEEK = new Map(WEEKS.map((w) => [w.id, new Set(w.days.map((d) => d.id))]));

/** Save key for a week: Week 1 keeps the original `story` key. */
export function weekSaveKey(weekId = WEEK_ONE.id) {
  return weekId === WEEK_ONE.id ? STORY_CONFIG.saveKey : `${STORY_CONFIG.saveKey}:${weekId}`;
}

/** Empty day progress. */
export function emptyDayProgress() {
  return { completedDays: [], completedAt: {}, devUnlockAll: false };
}

/** Normalise raw progress against a set of known day ids. */
function normalizeFor(raw, ids) {
  const completed = Array.isArray(raw?.completedDays) ? raw.completedDays.filter((id) => ids.has(id)) : [];
  const completedDays = [...new Set(completed)];
  const completedAt = {};
  for (const id of completedDays) {
    const t = raw?.completedAt?.[id];
    if (Number.isFinite(t)) completedAt[id] = t;
  }
  return { completedDays, completedAt, devUnlockAll: !!raw?.devUnlockAll };
}

/** Keep only known day ids and finite completion times (Week 1). */
export function normalizeDayProgress(raw) {
  return normalizeFor(raw, DAY_IDS);
}

/** Keep only known day ids and finite completion times for a given week. */
export function normalizeWeekDayProgress(raw, weekId = WEEK_ONE.id) {
  return normalizeFor(raw, DAY_IDS_BY_WEEK.get(weekId) ?? DAY_IDS);
}

/** Load saved progress (or a fresh record) for Week 1. */
export function loadDayProgress() {
  return normalizeDayProgress(load(STORY_CONFIG.saveKey, null));
}

/** Save progress and return the normalized copy for Week 1. */
export function storeDayProgress(progress) {
  const p = normalizeDayProgress(progress);
  save(STORY_CONFIG.saveKey, p);
  return p;
}

/** Clear saved progress for Week 1. */
export function resetDayProgress() {
  remove(STORY_CONFIG.saveKey);
  return emptyDayProgress();
}

/** Mark a day complete (pure) for Week 1. */
export function completeDay(progress, dayId, now = Date.now()) {
  const p = normalizeDayProgress(progress);
  if (!DAY_IDS.has(dayId)) return p;
  if (!p.completedDays.includes(dayId)) {
    p.completedDays.push(dayId);
    p.completedAt[dayId] = now;
  }
  return p;
}

/** Dev Mode debug action: open every day of the week without marking any of them complete. */
export function unlockAllDays(progress) {
  const p = normalizeDayProgress(progress);
  p.devUnlockAll = true;
  return p;
}

/**
 * Midnight weekday gate for normal play (Dev Mode off).
 * STUB: normal play is meant to hold Day N+1 until the next weekday's midnight (Chicago time).
 * For now it always reports open, so the unlock chain works end to end while the schedule is undecided.
 * @param {{ completedAt?: number, now?: number }} [opts]
 * @returns {{ open: boolean, reason: string }}
 */
export function midnightWeekdayGate({ completedAt = null, now = Date.now() } = {}) {
  void completedAt;
  void now;
  return { open: true, reason: 'stub' };
}

/** Unlocking helper shared by every week. */
function unlockedFor(week, p, { devMode = false, now = Date.now() } = {}) {
  const days = week?.days ?? [];
  const unlockAll = devMode && p.devUnlockAll;
  if (unlockAll) return days.map((d) => d.id);
  const out = [];
  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    if (i === 0) { out.push(day.id); continue; }
    const prev = days[i - 1];
    if (!p.completedDays.includes(prev.id)) break;
    if (!devMode) {
      const gate = midnightWeekdayGate({ completedAt: p.completedAt[prev.id] ?? null, now });
      if (!gate.open) break;
    }
    out.push(day.id);
  }
  return out;
}

/**
 * Day ids unlocked right now, in order for Week 1.
 * @param {ReturnType<typeof emptyDayProgress>} progress
 * @param {{ devMode?: boolean, now?: number }} [opts]
 * @returns {string[]}
 */
export function unlockedDayIds(progress = emptyDayProgress(), opts) {
  return unlockedFor(WEEK_ONE, normalizeDayProgress(progress), opts);
}

/** Is one Week 1 day unlocked? */
export function isDayUnlocked(dayId, progress, opts) {
  return unlockedDayIds(progress, opts).includes(dayId);
}

/** Is one Week 1 day complete? */
export function isDayComplete(dayId, progress) {
  return normalizeDayProgress(progress).completedDays.includes(dayId);
}

/** The next Week 1 day to play (first not complete), or null when the week is done. */
export function nextDayId(progress) {
  const p = normalizeDayProgress(progress);
  return STORY_DAYS.find((d) => !p.completedDays.includes(d.id))?.id ?? null;
}

// --- week-aware API (used by StoryScreen for every week) ------------------------------------------------

/** Load saved day progress for a week. */
export function loadWeekDayProgress(weekId = WEEK_ONE.id) {
  if (weekId === WEEK_ONE.id) return loadDayProgress();
  return normalizeWeekDayProgress(load(weekSaveKey(weekId), null), weekId);
}

/** Save day progress for a week and return the normalized copy. */
export function storeWeekDayProgress(weekId, progress) {
  if (weekId === WEEK_ONE.id) return storeDayProgress(progress);
  const p = normalizeWeekDayProgress(progress, weekId);
  save(weekSaveKey(weekId), p);
  return p;
}

/** Clear saved day progress for a week. */
export function resetWeekDayProgress(weekId = WEEK_ONE.id) {
  if (weekId === WEEK_ONE.id) return resetDayProgress();
  remove(weekSaveKey(weekId));
  return emptyDayProgress();
}

/** Mark a day complete (pure) in a week. */
export function completeWeekDay(progress, weekId, dayId, now = Date.now()) {
  const p = normalizeWeekDayProgress(progress, weekId);
  if (!DAY_IDS_BY_WEEK.get(weekId)?.has(dayId)) return p;
  if (!p.completedDays.includes(dayId)) {
    p.completedDays.push(dayId);
    p.completedAt[dayId] = now;
  }
  return p;
}

/** Dev Mode debug action: open every day of a week. */
export function unlockAllWeekDays(progress, weekId = WEEK_ONE.id) {
  const p = normalizeWeekDayProgress(progress, weekId);
  p.devUnlockAll = true;
  return p;
}

/** Day ids unlocked right now, in order for any modelled week. */
export function unlockedWeekDayIds(progress, weekId = WEEK_ONE.id, opts) {
  const week = WEEK_BY_ID.get(weekId) ?? WEEK_ONE;
  return unlockedFor(week, normalizeWeekDayProgress(progress, weekId), opts);
}

/** Is one day unlocked in a week? */
export function isWeekDayUnlocked(weekId, dayId, progress, opts) {
  return unlockedWeekDayIds(progress, weekId, opts).includes(dayId);
}

/** Is one day complete in a week? */
export function isWeekDayComplete(weekId, dayId, progress) {
  return normalizeWeekDayProgress(progress, weekId).completedDays.includes(dayId);
}

/** True when every day of a week is complete. */
export function isWeekComplete(progress, weekId = WEEK_ONE.id) {
  const week = getWeek(weekId);
  if (!week?.days?.length) return false;
  const p = normalizeWeekDayProgress(progress, weekId);
  return week.days.every((d) => p.completedDays.includes(d.id));
}

/** The next day to play in a week (first not complete), or null when the week is done. */
export function nextWeekDayId(progress, weekId = WEEK_ONE.id) {
  const week = WEEK_BY_ID.get(weekId) ?? WEEK_ONE;
  const p = normalizeWeekDayProgress(progress, weekId);
  return week.days.find((d) => !p.completedDays.includes(d.id))?.id ?? null;
}
