// mode-stats.js — saved-stat lines for the Car Selection cards. Kept free of the heavy mission modules
// so mode-manager can show every card's stats at startup without loading mission code (each mission
// module is its own chunk, loaded only when that vehicle is chosen) or constructing a mission.
import { load } from '../save.js';
import { savedCareer, rankFor, windowPoints, resetCareerSave } from './race-rank.js';

const TAXI_HISTORY = 20; // the permanent rating: the rolling average of the last 20 rides
const pts = (n) => n.toLocaleString('en-US');
const money = (v) => `$${v.toFixed(2)}`;

/** Saved Fire Dispatch high score, read without constructing the mission. */
export const readFireBest = () => {
  const v = Number(load('fire', 0));
  return Number.isFinite(v) ? v : 0;
};
export const fireLine = () => {
  const b = readFireBest();
  return b > 0 ? `HIGH SCORE ${pts(b)} PTS` : 'NO SHIFTS YET';
};

/** Saved Medevac shift stats (sanitized), read without constructing the mission. */
export const medevacStats = () => {
  const s = load('medevac', null);
  if (s && s.saved >= 0) return { saved: s.saved, lost: s.lost ?? 0, bestShift: s.bestShift ?? 0 };
  return { saved: 0, lost: 0, bestShift: 0 };
};
export const medevacLine = () => {
  const { bestShift } = medevacStats();
  return bestShift > 0 ? `BEST SHIFT ${bestShift.toLocaleString('en-US')} PTS` : 'NO SHIFTS YET';
};

/** Saved Police Pursuit shift stats (sanitized), read without constructing the mission. */
export const policeStats = () => {
  const s = load('police', null);
  if (s && s.record >= 0) return { record: s.record, bestBust: s.bestBust ?? 0, busts: s.busts ?? 0, bestShift: s.bestShift ?? 0 };
  return { record: 0, bestBust: 0, busts: 0, bestShift: 0 };
};
export const policeLine = () => {
  const { record, bestShift } = policeStats();
  if (!(bestShift > 0)) return 'NO SHIFTS YET';
  return `BEST SHIFT - ${pts(bestShift)} points\nRECORD ARRESTS - ${record}`;
};

/** Saved Taxi Driver stats (sanitized), read without constructing the mission. */
export const taxiStats = () => {
  const s = load('taxi', null);
  if (s && s.fares >= 0) {
    const history = Array.isArray(s.history) ? s.history.filter((v) => v >= 1 && v <= 5).slice(-TAXI_HISTORY) : [];
    return { fares: s.fares, earned: s.earned ?? 0, history, bestShift: s.bestShift ?? 0 };
  }
  return { fares: 0, earned: 0, history: [], bestShift: 0 };
};
export const taxiRating = (s) => (s.history.length ? s.history.reduce((a, b) => a + b, 0) / s.history.length : 5);
export const taxiLine = (s) => {
  if (!s.history.length && !(s.bestShift > 0) && !s.fares) return 'NO SHIFTS YET';
  return `DRIVER ★${taxiRating(s).toFixed(2)}\nBEST SHIFT ${money(s.bestShift)}`;
};

export const tourLine = () => 'NO TOURS YET';

export const raceLine = () => {
  const c = savedCareer();
  return `#${rankFor(windowPoints(c.recentResults))} in Chicago\nBest Win Streak - ${c.bestStreak}`;
};

export { TAXI_HISTORY, resetCareerSave };

/** Mode Select card line per mission key. */
export const MODE_STATS = {
  fire: fireLine,
  medevac: medevacLine,
  police: policeLine,
  race: raceLine,
  taxi: () => taxiLine(taxiStats()),
  tour: tourLine,
};

/** Saved-stat reset per mission key (only Street Race keeps a resettable career). */
export const MODE_RESET = {
  race: resetCareerSave,
};
