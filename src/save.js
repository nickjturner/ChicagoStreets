// save.js — one versioned save store for all persistent game data.
//
// localStorage key `chicago-streets-save` holds { version, savedAt, data }:
//   data: { freeDrive, taxi, fire, police, medevac, race, radio, settings, … }
//   savedAt: { freeDrive: ms, taxi: ms, … } — when each item was last written (ms since 1970). A time
//     with no item in `data` means the item was removed then.
// Modes read and write through load(key, fallback) / save(key, value, opts) / remove(key).
// On first run the old per-mode keys (cs-police, chicago-streets-taxi, …) are moved into the
// store and removed once the new store has been written. If localStorage is blocked (private mode),
// the store still works in memory for the session.
//
// Two tabs: every load / save / remove first takes up the stored copy, item by item, wherever its save
// time is later than this tab's (another tab saved that item since). So saving one item never wipes an
// item another tab saved. For the item being saved, the owner can pass `since` (the item's save time when
// its copy was read, from savedAt()): if the stored item has been saved since then, it was changed in
// another tab, and `merge(latest, value)` decides what is written. Without `merge`, or without `since`,
// this tab's value wins (right for settings like the volumes and the radio station).

export const SAVE_VERSION = 1;
export const STORE_KEY = 'chicago-streets-save';

// [new key, old localStorage key, how the old string is read]
const LEGACY_KEYS = [
  ['freeDrive', 'cs-free-drive-stats', 'json'],
  ['taxi', 'chicago-streets-taxi', 'json'],
  ['fire', 'cs-fire-best', 'number'],
  ['police', 'cs-police', 'json'],
  ['medevac', 'cs-medevac', 'json'],
  ['race', 'cs-race-career', 'json'],
  ['radio', 'cs-radio', 'number'],
  // old race streak keys (before the ranking): kept for the race's carry-over
  ['raceOldBest', 'cs-race-streak', 'number'],
  ['raceOldCurrent', 'cs-race-current', 'number'],
];

let store = null; // { version, savedAt, data } — this tab's copy

const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function decode(kind, raw) {
  if (raw == null) return undefined;
  if (kind === 'number') {
    const n = Number(raw);
    return Number.isFinite(n) ? n : undefined;
  }
  try {
    const v = JSON.parse(raw);
    return v == null ? undefined : v;
  } catch {
    return undefined; // corrupt old record: leave it out
  }
}

/** Move the old per-mode keys into a fresh data object. Stops quietly if storage is blocked. */
function readLegacy() {
  const data = {};
  let found = false;
  for (const [key, oldKey, kind] of LEGACY_KEYS) {
    let raw;
    try { raw = localStorage.getItem(oldKey); } catch { return { data, found: false }; }
    const value = decode(kind, raw);
    if (value !== undefined) { data[key] = value; found = true; }
  }
  return { data, found };
}

function removeLegacy() {
  for (const [, oldKey] of LEGACY_KEYS) {
    try { localStorage.removeItem(oldKey); } catch { /* private mode */ }
  }
}

/**
 * The stored copy, checked: { version, savedAt, data }, or null when there is none or it is broken
 * (and also when storage is blocked). Bad save times are dropped (a store from before them has none).
 */
function readStore() {
  let raw = null;
  try { raw = localStorage.getItem(STORE_KEY); } catch { return null; } // private mode: memory only
  if (raw == null) return null;
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch { return null; } // corrupt store: start over from the legacy keys
  if (!isMap(parsed) || !isMap(parsed.data)) return null;
  const version = Number(parsed.version);
  const savedAt = {};
  if (isMap(parsed.savedAt)) {
    for (const [key, t] of Object.entries(parsed.savedAt)) if (Number.isFinite(t) && t > 0) savedAt[key] = t;
  }
  return { version: Number.isFinite(version) ? version : 0, savedAt, data: parsed.data };
}

function persist() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); return true; } catch { return false; }
}

/** Stamp `key` with a save time later than any it had, and write the store. Returns the new time. */
function stampAndWrite(key) {
  const t = Math.max(Date.now(), (store.savedAt[key] ?? 0) + 1);
  store.savedAt[key] = t; // (kept in memory even if the write fails: sync never swaps it for an older copy)
  persist();
  return t;
}

/** Take up what another tab saved since: item by item, the later save time wins. */
function sync() {
  const stored = readStore();
  if (!stored) return store; // none, broken or blocked: keep this tab's copy (the next save writes it back)
  if (stored.version > store.version) store.version = stored.version;
  for (const [key, theirs] of Object.entries(stored.savedAt)) {
    if (theirs <= (store.savedAt[key] ?? 0)) continue;
    store.savedAt[key] = theirs;
    if (has(stored.data, key)) store.data[key] = stored.data[key];
    else delete store.data[key]; // removed in the other tab
  }
  return store;
}

function ensure() {
  if (store) return sync();
  const stored = readStore();
  const legacy = readLegacy();
  if (stored && stored.version >= SAVE_VERSION) {
    // current or newer: keep its data as it is (a legacy key left behind by an earlier partial run is
    // folded in; the store's own data wins)
    store = legacy.found ? { ...stored, data: { ...legacy.data, ...stored.data } } : stored;
    if (legacy.found && persist()) removeLegacy();
    return store;
  }
  if (stored) { // an older store: bring it up to this version, with any legacy keys folded in
    store = { version: SAVE_VERSION, savedAt: stored.savedAt, data: { ...legacy.data, ...stored.data } };
    if (persist()) removeLegacy();
    return store;
  }
  store = { version: SAVE_VERSION, savedAt: {}, data: legacy.data };
  if (legacy.found && persist()) removeLegacy(); // only remove the old keys once the new store is written
  return store;
}

/** Read the latest saved value by key, or `fallback` when it is not there. */
export function load(key, fallback) {
  const s = ensure();
  return has(s.data, key) ? s.data[key] : fallback;
}

/** When `key` was last saved (ms since 1970, from any tab), or 0 if it never has been. */
export function savedAt(key) {
  return ensure().savedAt[key] ?? 0;
}

/**
 * Write a JSON-serializable value under `key`. With `since` (the item's savedAt() when this copy was
 * read) and `merge`, an item another tab has saved since then is merged: `merge(latest, value)` is
 * written instead. Returns { value, savedAt }: what was written (merged or not) and its new save time.
 */
export function save(key, value, { since, merge } = {}) {
  const s = ensure();
  const changed = since !== undefined && (s.savedAt[key] ?? 0) !== since && has(s.data, key);
  if (changed && merge) value = merge(s.data[key], value);
  if (value === undefined) delete s.data[key];
  else s.data[key] = value;
  return { value, savedAt: stampAndWrite(key) };
}

/** Delete a saved value by key (other tabs drop it too: the removal has its own save time). */
export function remove(key) {
  const s = ensure();
  if (!has(s.data, key)) return;
  delete s.data[key];
  stampAndWrite(key);
}
