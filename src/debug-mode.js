// debug-mode.js — the hidden debug mode: tap the HUD clock five times to turn it on or off. While it's on, the frame
// readout shows (on a phone too), and the pause menu shows a debug panel in place of the controls list: perf test
// modes, time of day, the calendar month and the comic filter (pause-menu.js). Its settings are kept on the device
// and only apply while it's on; turning it off clears them, so a player can never be left in a test setup.
// (Read once at start: the month and the perf mode are applied by reloading.)
const KEY = 'cs-debug';

/** Perf test modes: '' normal, 'noocc' (what the buildings hide drawn again: occlusion.js off), 'shadows' (no sun
 *  shadows), 'short' (a 120 m phone shadow box, not 190 m). */
export const PERF_MODES = ['', 'noocc', 'shadows', 'short'];
export const PERF_LABELS = { '': 'NORMAL', noocc: 'NO OCCLUSION', shadows: 'NO SHADOWS', short: 'SHORT SHADOWS' };
/** Comic filter levels (comic.js FILTERS), as the debug panel names them. */
export const FILTER_LABELS = { 0: 'OFF', 1: 'INK', 2: 'SEMI-CEL', 3: 'OUTLINE TIERS' };
export const MONTH_LABELS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const OFF = Object.freeze({ on: false, perf: '', month: 0, filter: null });

function normalize(d) {
  return {
    on: !!d?.on,
    perf: PERF_MODES.includes(d?.perf) ? d.perf : '',
    month: Number.isInteger(d?.month) && d.month >= 1 && d.month <= 12 ? d.month : 0, // 0: the real month
    filter: [0, 1, 2, 3].includes(d?.filter) ? d.filter : null, // null: the default look
  };
}

function load() {
  try {
    if (typeof localStorage === 'undefined') return { ...OFF };
    localStorage.removeItem('cs-perf-test'); // (the earlier PERF TEST row's key)
    return normalize(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return { ...OFF };
  }
}

/** The debug settings as the game started with them (what this session runs on). */
export const DEBUG = load();
/** The ones in effect: nothing while debug mode is off. */
export const ACTIVE = DEBUG.on ? DEBUG : OFF;

/** Store `d` (merged over what's saved) for the next start; returns the stored settings. */
export function saveDebug(d) {
  const next = normalize({ ...readSaved(), ...d });
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode: this session only */ }
  return next;
}

/** What's saved now (it changes during the session: the panel and the clock write it). */
export function readSaved() {
  try { return normalize(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return { ...DEBUG }; }
}
