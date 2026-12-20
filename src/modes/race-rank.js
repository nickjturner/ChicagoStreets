// race-rank.js — the Chicago Street Racer Ranking tuning and helpers, in a small module of their own so
// the Car Selection screen can show the player's rank without loading the Street Race code or its routes.
import { load, remove } from '../save.js';

// Only your last RANK.window races count. Each finish scores by position, the window is added up and clamped to
// RANK.min…RANK.max, and the total maps in a straight line onto a rank: RANK.worst (#25 in Chicago) at the
// bottom, RANK.best (#1 in Chicago) at the top. A clean career reaches #1 in five straight wins (5 × 20 = 100 pts).
// Six results make at most 6 × 20 = 120 raw points, so there is only a small 20-point buffer above #1.
// The #1 crown rule: while your win streak is 0 (any non-win, bust or DNF ended it), the best rank you can
// hold is RANK.crownCap (#2). Win your next race to take #1 back.
export const RANK = {
  window: 6, // races in the rolling window (older results drop off the back)
  points: { 1: 20, 2: 4, 3: -6, 4: -14, busted: -18, dnf: -18 }, // by finishing position, and for a DNF or a bust
  min: 0, // the window's points are clamped between these two…
  max: 100, // …so five straight wins is 100 pts
  worst: 25, // the rank at min points: #25 in Chicago
  best: 1, // …and at max points: #1 in Chicago
  crownCap: 2, // best rank allowed while the win streak is 0 (no #1 without a win streak)
  heat: 8, // how hard the rivals are at #1 (the old winning-streak cap); 0 at #25
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** The points a single finish scores: 1st, 2nd, 3rd, 4th, or 'busted' / 'dnf'. */
export const pointsFor = (place) => RANK.points[place] ?? RANK.points[place >= 4 ? 4 : 'dnf'];
/** The rolling window's total, clamped to RANK.min…RANK.max. */
export const windowPoints = (results) => clamp(results.reduce((sum, p) => sum + pointsFor(p), 0), RANK.min, RANK.max);
/**
 * The Chicago rank the points earn: a straight line from #25 (0 pts) to #1 in Chicago (100 pts).
 * With a win streak of 0 the crown rule caps the rank at RANK.crownCap (#2); a missing streak is treated
 * as a streak of 1, so callers that pass only points still get the uncapped #1 at 100 pts.
 */
export const rankFor = (pts, winStreak = 1) => {
  const rank = Math.round(RANK.worst - ((RANK.worst - RANK.best) * clamp(pts, RANK.min, RANK.max)) / (RANK.max - RANK.min));
  return winStreak === 0 ? Math.max(rank, RANK.crownCap) : rank;
};
/** The rank for a saved career (recentResults + currentStreak), crown rule included. */
export const rankForCareer = (career) => rankFor(windowPoints(career?.recentResults ?? []), career?.currentStreak ?? 0);

/** A career from the two old streak keys (before the ranking, only the streaks were kept). */
export function legacyCareer() {
  const read = (key) => Math.max(0, Number(load(key, 0)) || 0);
  const currentStreak = read('raceOldCurrent');
  return { recentResults: [], currentStreak, bestStreak: Math.max(read('raceOldBest'), currentStreak) };
}
/** The saved career, sanitized the same way the race's career() caches it (no instance needed). */
export function savedCareer() {
  let c = load('race', null);
  if (!c || typeof c !== 'object') c = legacyCareer();
  const out = {
    recentResults: Array.isArray(c.recentResults) ? c.recentResults.slice(-RANK.window) : [],
    currentStreak: Math.max(0, Number(c.currentStreak) || 0),
    bestStreak: Math.max(0, Number(c.bestStreak) || 0),
  };
  out.bestStreak = Math.max(out.bestStreak, out.currentStreak);
  return out;
}
/** Wipe the saved career (the Mode Select card's Reset Career). */
export function resetCareerSave() {
  remove('race');
  remove('raceOldBest');
  remove('raceOldCurrent');
  return { recentResults: [], currentStreak: 0, bestStreak: 0 };
}
