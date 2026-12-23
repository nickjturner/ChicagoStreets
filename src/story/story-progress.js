// story-progress.js — Story Mode day progress, progressive locking and Dev Mode hooks.
//
// Day 1 is always unlocked. Finishing Day N unlocks Day N+1:
//   • Dev Mode on  — Day N+1 unlocks at once (sequential, same as completing a day in the debug flow).
//   • Dev Mode off — Day N+1 must pass the midnight weekday gate. That gate is STUBBED to always open
//                    for now (midnightWeekdayGate); replace its body when the real weekday schedule lands.
//
// Progress is pure data and saved under STORY_CONFIG.saveKey through save.js.
// Shape: { completedDays: string[], completedAt: { [dayId]: ms }, devUnlockAll: boolean }
import { STORY_CONFIG, WEEK_ONE } from './story-config.js';
import { load, remove, save } from '../save.js';

export const STORY_WEEK = WEEK_ONE;
export const STORY_DAYS = WEEK_ONE.days;
const DAY_IDS = new Set(STORY_DAYS.map((d) => d.id));

/** Empty day progress. */
export function emptyDayProgress() {
  return { completedDays: [], completedAt: {}, devUnlockAll: false };
}

/** Keep only known day ids and finite completion times. */
export function normalizeDayProgress(raw) {
  const completed = Array.isArray(raw?.completedDays) ? raw.completedDays.filter((id) => DAY_IDS.has(id)) : [];
  const completedDays = [...new Set(completed)];
  const completedAt = {};
  for (const id of completedDays) {
    const t = raw?.completedAt?.[id];
    if (Number.isFinite(t)) completedAt[id] = t;
  }
  return { completedDays, completedAt, devUnlockAll: !!raw?.devUnlockAll };
}

/** Load saved progress (or a fresh record). */
export function loadDayProgress() {
  return normalizeDayProgress(load(STORY_CONFIG.saveKey, null));
}

/** Save progress and return the normalized copy. */
export function storeDayProgress(progress) {
  const p = normalizeDayProgress(progress);
  save(STORY_CONFIG.saveKey, p);
  return p;
}

/** Clear saved progress. */
export function resetDayProgress() {
  remove(STORY_CONFIG.saveKey);
  return emptyDayProgress();
}

/** Mark a day complete (pure). Unlocking of the next day follows from unlockedDayIds. */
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

/**
 * Day ids unlocked right now, in order.
 * @param {ReturnType<typeof emptyDayProgress>} progress
 * @param {{ devMode?: boolean, now?: number }} [opts]
 * @returns {string[]}
 */
export function unlockedDayIds(progress = emptyDayProgress(), { devMode = false, now = Date.now() } = {}) {
  const p = normalizeDayProgress(progress);
  const unlockAll = devMode && p.devUnlockAll; // (the debug unlock-all action only applies in Dev Mode)
  if (unlockAll) return STORY_DAYS.map((d) => d.id);
  const out = [];
  for (let i = 0; i < STORY_DAYS.length; i++) {
    const day = STORY_DAYS[i];
    if (i === 0) { out.push(day.id); continue; }
    const prev = STORY_DAYS[i - 1];
    if (!p.completedDays.includes(prev.id)) break;
    if (!devMode) {
      const gate = midnightWeekdayGate({ completedAt: p.completedAt[prev.id] ?? null, now });
      if (!gate.open) break;
    }
    out.push(day.id);
  }
  return out;
}

/** Is one day unlocked? */
export function isDayUnlocked(dayId, progress, opts) {
  return unlockedDayIds(progress, opts).includes(dayId);
}

/** Is one day complete? */
export function isDayComplete(dayId, progress) {
  return normalizeDayProgress(progress).completedDays.includes(dayId);
}

/** The next day to play (first not complete), or null when the week is done. */
export function nextDayId(progress) {
  const p = normalizeDayProgress(progress);
  return STORY_DAYS.find((d) => !p.completedDays.includes(d.id))?.id ?? null;
}
