// story-config.js — lightweight Story Mode data model (no dialogue or SMS UI, no mission logic).
//
// Models Week 1 ("The Diamond Heist") and leaves hooks for:
//   • future weeks      — add entries to WEEKS (see WEEK_TEMPLATE / .hooks.futureWeeks)
//   • recurring cast    — CAST entries point at prefabs in ./characters/
//   • Dev Mode unlocking — normal play unlocks weeks in order; Dev Mode opens every week
//
// All helpers are pure: pass in a progress object, get back a new one. Save it under STORY_CONFIG.saveKey
// with save.js when Story Mode is wired up.

/**
 * @typedef {'idleWalk'|'knockedDown'|'crouch'|'sprint'} RobState
 * @typedef {'rob'|string} CharacterId
 * @typedef {Object} CastMember
 * @property {CharacterId} id
 * @property {string} name
 * @property {'player'|'recurring'|'guest'} role
 * @property {string} prefab          path to the character module, relative to src/story
 * @property {RobState[]} [states]    placeholder states the character supports
 * @property {string} [notes]
 * @typedef {Object} StoryDay
 * @property {string} id
 * @property {number} index           1-based day number inside the week
 * @property {string} title
 * @property {string} [beat]          short placeholder summary (not dialogue)
 * @property {string} [vehicle]       vehicle label shown on the episode card
 * @property {string} [mission]       playable mission key (Day 1: 'day1'); absent = greybox click-complete
 * @property {CharacterId[]} cast
 * @property {RobState[]} [poses]     Rob states this day needs
 * @property {boolean} placeholder    true until real content replaces the stub
 * @typedef {Object} StoryWeek
 * @property {string} id
 * @property {number} number
 * @property {string} title
 * @property {string} summary
 * @property {CharacterId[]} cast
 * @property {StoryDay[]} days
 * @property {string[]} [hooks]       ids of later weeks / features this week can lead into
 * @property {boolean} placeholder
 * @typedef {Object} StoryProgress
 * @property {string[]} completedWeeks  week ids finished, in order
 * @property {string|null} currentWeek  week id in progress, or null
 * @typedef {Object} StoryHooks
 * @property {string[]} futureWeeks     week ids reserved for later
 * @property {null} dialogue            reserved: dialogue data hook
 * @property {null} sms                 reserved: SMS data hook
 */

/** Recurring cast. Add future characters here (and a prefab in ./characters/). */
/** @type {Record<CharacterId, CastMember>} */
export const CAST = {
  rob: {
    id: 'rob',
    name: 'Rob',
    role: 'player',
    prefab: 'characters/rob.js',
    states: ['idleWalk', 'knockedDown', 'crouch', 'sprint'],
    notes: 'Black-and-white striped shirt, black beanie. Reusable across every week.',
  },
  lawson: {
    id: 'lawson',
    name: 'Officer Lawson',
    role: 'recurring',
    prefab: 'characters/lawson.js',
    notes: 'CPD navy uniform and peaked cap, dark skin. Day 2 phone sender and Day 4 crash-site officer.',
  },
  dwayne: {
    id: 'dwayne',
    name: 'Dwayne Nelson',
    role: 'recurring',
    prefab: 'characters/dwayne.js',
    states: ['idleWalk', 'knockedDown'],
    notes: 'Young dark-skinned rookie football player. Casual hoodie variant (Day 4 Taxi, profile avatar) and navy/orange jersey variant (Day 5 Ambulance).',
  },
};

/** All four placeholder states Rob supports (mirrors ROB_STATES in characters/rob.js). */
export const ROB_POSES = Object.freeze(['idleWalk', 'knockedDown', 'crouch', 'sprint']);

/** @type {StoryDay[]} */
const WEEK_ONE_DAYS = [
  { id: 'w1-d1', index: 1, title: 'Day 1', beat: 'Intro placeholder', vehicle: 'Yellow Cab', mission: 'day1', cast: ['rob'], poses: ['idleWalk'], placeholder: true },
  { id: 'w1-d2', index: 2, title: 'Day 2', beat: 'Casing placeholder', vehicle: 'Police Squad Car', mission: 'day2', cast: ['rob'], poses: ['crouch'], placeholder: true },
  { id: 'w1-d3', index: 3, title: 'Day 3', beat: 'Escape placeholder', vehicle: 'Fire Engine', mission: 'day3', cast: ['rob'], poses: ['sprint'], placeholder: true },
  { id: 'w1-d4', index: 4, title: 'Day 4', beat: 'Crash recovery', vehicle: 'Ambulance', mission: 'day4', cast: ['rob'], poses: ['knockedDown'], placeholder: true },
  { id: 'w1-d5', index: 5, title: 'Day 5', beat: 'Escape', vehicle: 'Import Tuner', mission: 'day5', cast: ['rob'], poses: ['idleWalk'], placeholder: true },
];

/** @type {StoryWeek} */
export const WEEK_ONE = {
  id: 'week-1',
  number: 1,
  title: 'The Diamond Heist',
  summary: '',
  cast: ['rob'],
  days: WEEK_ONE_DAYS,
  hooks: ['week-2'],
  placeholder: true,
};

/** Week 2: The Rookie — five playable days following Dwayne Nelson's rookie debut. */
/** @type {StoryDay[]} */
const WEEK_TWO_DAYS = [
  { id: 'w2-d1', index: 1, title: 'Day 1', beat: 'Game-Day Fan Shuttle', vehicle: 'Tour Bus', mission: 'w2d1', mode: 'storyWeek2Day1', cast: ['dwayne'], placeholder: false },
  { id: 'w2-d2', index: 2, title: 'Day 2', beat: 'Tailgate Parking Lot Fire', vehicle: 'Fire Engine', mission: 'w2d2', mode: 'storyWeek2Day2', cast: ['dwayne'], placeholder: false },
  { id: 'w2-d3', index: 3, title: 'Day 3', beat: 'Rival Fan Suspect Pursuit', vehicle: 'Police Squad Car', mission: 'w2d3', mode: 'storyWeek2Day3', cast: ['lawson', 'dwayne'], placeholder: false },
  { id: 'w2-d4', index: 4, title: 'Day 4', beat: "VIP Run to the Players' Entrance", vehicle: 'Taxi', mission: 'w2d4', mode: 'storyWeek2Day4', cast: ['dwayne'], placeholder: false },
  { id: 'w2-d5', index: 5, title: 'Day 5', beat: 'Medical Bay Stretcher Transport', vehicle: 'Ambulance', mission: 'w2d5', mode: 'storyWeek2Day5', cast: ['dwayne'], placeholder: false },
];

/** @type {StoryWeek} */
export const WEEK_TWO = {
  id: 'week-2',
  number: 2,
  title: 'The Rookie',
  summary: "Dwayne Nelson's rookie debut: shuttle the fans, put out the tailgate fire, chase down the suspect, get Dwayne to the stadium and rush him to the ER.",
  cast: ['dwayne', 'lawson'],
  days: WEEK_TWO_DAYS,
  hooks: [],
  placeholder: false,
};

/** Every modelled week, in play order. Append future weeks here. @type {StoryWeek[]} */
export const WEEKS = [WEEK_ONE, WEEK_TWO];

/** Shape for a future week — copy, fill in, and add to WEEKS. */
export const WEEK_TEMPLATE = Object.freeze({
  id: 'week-N', number: 0, title: '', summary: '', cast: [], days: [], hooks: [], placeholder: true,
});

/** Dev Mode / unlocking rules. */
export const DEV_MODE = Object.freeze({
  /** When Dev Mode is on, every week is unlocked and can be jumped to in any order. */
  unlockAll: true,
  /** Normal play: a week unlocks only after the week before it is completed. */
  sequential: true,
  /** Optional fixed order when a week has no `number`-based predecessor. */
  order: WEEKS.map((w) => w.id),
});

/** @type {StoryHooks} */
const HOOKS = { futureWeeks: [], dialogue: null, sms: null };

export const STORY_CONFIG = Object.freeze({
  title: 'Story Mode',
  saveKey: 'story', // save.js key for StoryProgress
  weeks: WEEKS,
  cast: CAST,
  devMode: DEV_MODE,
  hooks: HOOKS,
});

/** Find a week by id. */
export function getWeek(id) {
  return WEEKS.find((w) => w.id === id) ?? null;
}

/** Empty progress record. @returns {StoryProgress} */
export function emptyProgress() {
  return { completedWeeks: [], currentWeek: null };
}

/** Normalise a saved progress record (keeps only known week ids). @returns {StoryProgress} */
export function normalizeProgress(raw) {
  const known = new Set(WEEKS.map((w) => w.id));
  const completed = Array.isArray(raw?.completedWeeks) ? raw.completedWeeks.filter((id) => known.has(id)) : [];
  const completedWeeks = [...new Set(completed)];
  const currentWeek = known.has(raw?.currentWeek) ? raw.currentWeek : null;
  return { completedWeeks, currentWeek };
}

/**
 * Week ids unlocked right now, in order.
 * Dev Mode (opts.devMode = true) unlocks every modelled week; otherwise weeks unlock one after another.
 * @param {StoryProgress} progress
 * @param {{ devMode?: boolean, devUnlockAll?: boolean }} [opts]
 * @returns {string[]}
 */
export function unlockedWeekIds(progress = emptyProgress(), { devMode = false, devUnlockAll = DEV_MODE.unlockAll } = {}) {
  const order = DEV_MODE.order;
  if (devMode && devUnlockAll) return [...order];
  const done = new Set(progress?.completedWeeks ?? []);
  const out = [];
  for (const id of order) {
    out.push(id);
    if (!done.has(id)) break; // this week is the current frontier: later weeks stay locked
  }
  return out;
}

/** Is a week unlocked? @param {string} weekId */
export function isWeekUnlocked(weekId, progress = emptyProgress(), opts) {
  return unlockedWeekIds(progress, opts).includes(weekId);
}

/** The next week to play after the completed set (or null when all are done). */
export function nextWeekId(progress = emptyProgress()) {
  const done = new Set(progress?.completedWeeks ?? []);
  return DEV_MODE.order.find((id) => !done.has(id)) ?? null;
}

/**
 * Mark a week complete (pure). Sequential unlocking falls out of unlockedWeekIds().
 * @param {StoryProgress} progress
 * @param {string} weekId
 * @returns {StoryProgress}
 */
export function completeWeek(progress, weekId) {
  const p = normalizeProgress(progress);
  if (!getWeek(weekId)) return p;
  if (!p.completedWeeks.includes(weekId)) p.completedWeeks.push(weekId);
  p.currentWeek = nextWeekId(p);
  return p;
}

/** Record the week being played (pure). @returns {StoryProgress} */
export function setCurrentWeek(progress, weekId) {
  const p = normalizeProgress(progress);
  p.currentWeek = weekId === null || getWeek(weekId) ? weekId : p.currentWeek;
  return p;
}

/** Dev Mode helper: jump straight to any modelled week (ignores locks). Returns new progress or null. */
export function devJumpToWeek(progress, weekId) {
  if (!getWeek(weekId)) return null;
  const p = normalizeProgress(progress);
  p.currentWeek = weekId;
  return p;
}
