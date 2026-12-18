// free-stats.js — Free Drive's lifetime stats, kept between visits in localStorage and shown by the
// trophy button on the Car Selection Screen (car-select.js).
//
//   • Miles driven, and the longest crash-free drive (a Major hit at 15 mph or more starts it again; a
//     Minor hit under 15 mph, or a Bump against a bike rack or a bus stop, does not).
//   • The share of the city's road segments and of its landmarks the car has reached.
//   • Bridge jumps (only a real jump off a lifting bridge counts, not a plain crossing), bike racks
//     scattered and bus stops smashed.
//   • The radio station played the longest.
//
// Only Free Drive feeds these (main.js passes `active: modes.id === 'free'`). The road and landmark
// proximity checks are throttled and run off a small spatial grid, so they cost almost nothing per frame.
import { IMPACT_MAJOR } from './collisions.js';
import { load, save, savedAt } from '../save.js';

const ROAD_TICK = 0.35; // s between road-segment checks
const LANDMARK_TICK = 0.9; // s between landmark checks
const LANDMARK_R = 70; // m: close enough to a landmark to have seen it
const GRID = 60; // m: the road grid's cell size
const M_PER_MILE = 1609.34;

/** Distance from (x, z) to the segment a→b. */
function distToSeg(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

const miles = (m) => (m < 10 ? m.toFixed(2) : m.toFixed(1));

/** A clean saved record (miles, not metres): missing or bad fields fall back to zero / empty. */
function cleanRecord(s) {
  if (!s || typeof s !== 'object') return { miles: 0, streak: 0, best: 0, roads: [], sights: [], jumps: 0, bikes: 0, buses: 0, radio: {} };
  return {
    miles: Number(s.miles) || 0,
    streak: Number(s.streak) || 0,
    best: Number(s.best) || 0,
    roads: Array.isArray(s.roads) ? s.roads : [],
    sights: Array.isArray(s.sights) ? s.sights : [],
    jumps: Number(s.jumps) || 0,
    bikes: Number(s.bikes) || 0,
    buses: Number(s.buses) || 0,
    radio: s.radio && typeof s.radio === 'object' ? s.radio : {},
  };
}

/**
 * Two tabs drove: `latest` is the record another tab saved, `mine` this tab's, `base` what this tab last
 * loaded or saved. This tab's progress since `base` goes on top of `latest`, so neither tab's driving is
 * lost: the totals add this tab's gain, the bests keep the higher, and the roads and sights reached join up.
 */
export function mergeFreeDrive(latest, mine, base) {
  const gain = (k) => Math.max(0, mine[k] - base[k]);
  const radio = { ...latest.radio };
  for (const [name, secs] of Object.entries(mine.radio)) radio[name] = (radio[name] ?? 0) + Math.max(0, secs - (base.radio[name] ?? 0));
  return {
    miles: latest.miles + gain('miles'),
    streak: mine.streak, // (the crash-free drive in progress is this tab's own)
    best: Math.max(latest.best, mine.best),
    roads: [...new Set([...latest.roads, ...mine.roads])],
    sights: [...new Set([...latest.sights, ...mine.sights])],
    jumps: latest.jumps + gain('jumps'),
    bikes: latest.bikes + gain('bikes'),
    buses: latest.buses + gain('buses'),
    radio,
  };
}

export class FreeDriveStats {
  constructor({ map }) {
    this.map = map;
    this.saved = this.load(); // the record as this tab last loaded or saved it (and this.since: its save time)
    this.adopt(this.saved);

    this.buildRoads();
    this.buildLandmarks();

    this.bikeMark = 0; // the props' running counts, as last seen
    this.busMark = 0;
    this.roadIn = 0;
    this.landIn = 0;
    this.saveIn = 5;
  }

  // --- persistence ---------------------------------------------------------------------------------
  load() {
    this.since = savedAt('freeDrive');
    return cleanRecord(load('freeDrive', null));
  }

  /** Take up a saved record as the running totals (metres for the distances). */
  adopt(r) {
    this.dist = r.miles * M_PER_MILE; // metres, the running total
    this.streak = r.streak * M_PER_MILE;
    this.best = r.best * M_PER_MILE;
    this.jumps = r.jumps;
    this.bikes = r.bikes;
    this.buses = r.buses;
    this.radio = { ...r.radio };
    this.roads = new Set(r.roads);
    this.sights = new Set(r.sights);
  }

  /**
   * Save the totals. If another tab saved Free Drive since this tab last loaded or saved it, the two are
   * merged (mergeFreeDrive) instead of this tab's copy replacing the other's, and this tab carries on
   * from the merged totals.
   */
  save() {
    this.saveIn = 5;
    this.best = Math.max(this.best, this.streak);
    const mine = {
      miles: this.dist / M_PER_MILE,
      streak: this.streak / M_PER_MILE,
      best: this.best / M_PER_MILE,
      roads: [...this.roads],
      sights: [...this.sights],
      jumps: this.jumps,
      bikes: this.bikes,
      buses: this.buses,
      radio: { ...this.radio }, // (a copy: the live one keeps counting, and this is the next save's base)
    };
    const base = this.saved;
    const out = save('freeDrive', mine, { since: this.since, merge: (latest) => mergeFreeDrive(cleanRecord(latest), mine, base) });
    this.since = out.savedAt;
    this.saved = out.value;
    if (out.value !== mine) this.adopt(out.value);
  }

  // --- spatial indexes --------------------------------------------------------------------------
  /** Every drivable road segment, bucketed into GRID-metre cells along its length. */
  buildRoads() {
    this.roadSegs = [];
    this.roadGrid = new Map();
    for (const e of this.map.edges ?? []) {
      if (e.closed || e.minor) continue;
      const tol = e.w / 2 + 3;
      for (let i = 1; i < e.pts.length; i++) {
        const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i];
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 4) continue;
        const idx = this.roadSegs.length;
        this.roadSegs.push({ key: `${e.id}:${i}`, ax, az, bx, bz, tol });
        const n = Math.max(1, Math.ceil(L / (GRID * 0.6)));
        for (let k = 0; k <= n; k++) {
          const t = k / n, cx = ax + (bx - ax) * t, cz = az + (bz - az) * t;
          const key = `${Math.floor(cx / GRID)},${Math.floor(cz / GRID)}`;
          (this.roadGrid.get(key) ?? this.roadGrid.set(key, []).get(key)).push(idx);
        }
      }
    }
    this.roadTotal = this.roadSegs.length;
  }

  buildLandmarks() {
    this.landmarkList = (this.map.landmarks ?? []).map((lm) => ({
      key: `${lm.kind}:${Math.round(lm.x)}:${Math.round(lm.z)}`,
      x: lm.x,
      z: lm.z,
    }));
  }

  /** The road segment under the car (the nearest within its own width), marked as driven. */
  checkRoad(x, z) {
    const ix = Math.floor(x / GRID), iz = Math.floor(z / GRID);
    let best = -1, bestD = Infinity;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const cell = this.roadGrid.get(`${ix + a},${iz + b}`);
      if (!cell) continue;
      for (const idx of cell) {
        const s = this.roadSegs[idx], d = distToSeg(x, z, s.ax, s.az, s.bx, s.bz);
        if (d < bestD) { bestD = d; best = idx; }
      }
    }
    if (best < 0) return;
    const s = this.roadSegs[best];
    if (bestD <= s.tol && !this.roads.has(s.key)) this.roads.add(s.key);
  }

  checkLandmarks(x, z) {
    for (const lm of this.landmarkList) {
      if (this.sights.has(lm.key)) continue;
      if (Math.hypot(lm.x - x, lm.z - z) <= LANDMARK_R) this.sights.add(lm.key);
    }
  }

  /**
   * A made jump off a lifting bridge (bridge-lift.js) counts once. A plain crossing does not count: the
   * Bridge jumps stat is for real jumps only.
   */
  markBridgeJump() {
    this.jumps++;
    this.save();
  }

  // --- per frame --------------------------------------------------------------------------------
  /**
   * @param {number} dt seconds
   * @param {{ active: boolean, player: object, bikeHits?: number, busHits?: number,
   *   radio?: { index: number, name: string } }} s
   */
  update(dt, s) {
    if ((this.saveIn -= dt) <= 0) this.save();
    if (!s.active) return;
    const P = s.player;
    const speed = Math.hypot(P.vel.x, P.vel.y);
    const d = speed * dt;
    this.dist += d;
    this.streak += d;
    // a Major hit (15 mph or more) ends the crash-free drive; a Minor one under 15 mph, or a Bump, does not
    if (P.impact >= IMPACT_MAJOR) {
      this.best = Math.max(this.best, this.streak);
      this.streak = 0;
    }
    if (this.streak > this.best) this.best = this.streak;

    if (s.bikeHits != null && s.bikeHits !== this.bikeMark) {
      this.bikes += s.bikeHits - this.bikeMark;
      this.bikeMark = s.bikeHits;
    }
    if (s.busHits != null && s.busHits !== this.busMark) {
      this.buses += s.busHits - this.busMark;
      this.busMark = s.busHits;
    }
    const r = s.radio;
    if (r && r.index >= 0 && r.name) this.radio[r.name] = (this.radio[r.name] ?? 0) + dt;

    if ((this.roadIn -= dt) <= 0) { this.roadIn = ROAD_TICK; this.checkRoad(P.pos.x, P.pos.z); }
    if ((this.landIn -= dt) <= 0) { this.landIn = LANDMARK_TICK; this.checkLandmarks(P.pos.x, P.pos.z); }
  }

  /** The radio station played the longest, or null. */
  get favorite() {
    let best = null, t = 0;
    for (const [name, secs] of Object.entries(this.radio)) if (secs > t) { t = secs; best = name; }
    return best;
  }

  /** The eight stats, ready for the trophy panel: [label, value] pairs. */
  summary() {
    const pct = (a, b) => {
      if (!b || !a) return '0%';
      const v = (a / b) * 100;
      return v < 10 ? `${v.toFixed(1)}%` : `${Math.round(v)}%`; // a decimal while it is small, so early driving still shows
    };
    return [
      ['Miles driven', `${miles(this.dist / M_PER_MILE)} mi`],
      ['Longest crash-free drive', `${miles(this.best / M_PER_MILE)} mi`],
      ['Roads driven', pct(this.roads.size, this.roadTotal)],
      ['Landmarks seen', pct(this.sights.size, this.landmarkList.length)],
      ['Bridge jumps', String(this.jumps)],
      ['Bike racks knocked over', String(this.bikes)],
      ['Bus stops smashed', String(this.buses)],
      ['Favorite radio station', this.favorite ?? '—'],
    ];
  }
}
