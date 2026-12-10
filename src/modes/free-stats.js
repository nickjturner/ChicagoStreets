// free-stats.js — Free Drive's lifetime stats, kept between visits in localStorage and shown by the
// trophy button on the Car Selection Screen (car-select.js).
//
//   • Miles driven, and the longest crash-free drive (a Major collision starts it again; a minor one —
//     a bike rack, a bus stop — does not).
//   • The share of the city's road segments and of its landmarks the car has reached.
//   • Bridge jumps, bike racks scattered and bus stops smashed.
//   • The radio station played the longest.
//
// Only Free Drive feeds these (main.js passes `active: modes.id === 'free'`). The road and landmark
// proximity checks are throttled and run off a small spatial grid, so they cost almost nothing per frame.
import { IMPACT_MAJOR } from './collisions.js';

const STORE = 'cs-free-drive-stats';
const ROAD_TICK = 0.35; // s between road-segment checks
const LANDMARK_TICK = 0.9; // s between landmark checks
const LANDMARK_R = 70; // m: close enough to a landmark to have seen it
const BRIDGE_TICK = 0.15; // s between bridge checks
const BRIDGE_SPEED = 9; // m/s (~20 mph): a crossing slower than this is not a jump
const GRID = 60; // m: the road grid's cell size
const M_PER_MILE = 1609.34;

/** Distance from (x, z) to the segment a→b. */
function distToSeg(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

const miles = (m) => (m < 10 ? m.toFixed(2) : m.toFixed(1));

export class FreeDriveStats {
  constructor({ map }) {
    this.map = map;
    this.saved = this.load();
    this.dist = this.saved.miles * M_PER_MILE; // metres, the running total
    this.streak = this.saved.streak * M_PER_MILE;
    this.best = this.saved.best * M_PER_MILE;
    this.jumps = this.saved.jumps;
    this.bikes = this.saved.bikes;
    this.buses = this.saved.buses;
    this.radio = { ...this.saved.radio };
    this.roads = new Set(this.saved.roads);
    this.sights = new Set(this.saved.sights);

    this.buildRoads();
    this.buildLandmarks();
    this.buildBridges();

    this.bikeMark = 0; // the props' running counts, as last seen
    this.busMark = 0;
    this.bridgeState = null;
    this.roadIn = 0;
    this.landIn = 0;
    this.bridgeIn = 0;
    this.saveIn = 5;
  }

  // --- persistence ---------------------------------------------------------------------------------
  load() {
    const base = { miles: 0, streak: 0, best: 0, roads: [], sights: [], jumps: 0, bikes: 0, buses: 0, radio: {} };
    try {
      const s = JSON.parse(localStorage.getItem(STORE));
      if (!s || typeof s !== 'object') return base;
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
    } catch {
      return base; // private mode / a broken record: this session only
    }
  }

  save() {
    this.saveIn = 5;
    this.best = Math.max(this.best, this.streak);
    try {
      localStorage.setItem(STORE, JSON.stringify({
        miles: this.dist / M_PER_MILE,
        streak: this.streak / M_PER_MILE,
        best: this.best / M_PER_MILE,
        roads: [...this.roads],
        sights: [...this.sights],
        jumps: this.jumps,
        bikes: this.bikes,
        buses: this.buses,
        radio: this.radio,
      }));
    } catch { /* private mode: this session only */ }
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

  buildBridges() {
    this.bridgeList = (this.map.bridges ?? []).map((b, i) => {
      const [ax, az] = b.pts[0], [ex, ez] = b.pts[b.pts.length - 1];
      const len = Math.hypot(ex - ax, ez - az) || 1;
      return {
        i, ax, az,
        ux: (ex - ax) / len, uz: (ez - az) / len,
        len,
        half: b.w / 2 + 5,
        minX: Math.min(ax, ex), maxX: Math.max(ax, ex),
        minZ: Math.min(az, ez), maxZ: Math.max(az, ez),
      };
    });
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

  /** The bridge the car stands on, as { i, t } with t along its span (0…1), or null. */
  bridgeAt(x, z) {
    for (const b of this.bridgeList) {
      const pad = b.half;
      if (x < b.minX - pad || x > b.maxX + pad || z < b.minZ - pad || z > b.maxZ + pad) continue;
      const dx = x - b.ax, dz = z - b.az;
      const t = (dx * b.ux + dz * b.uz) / b.len;
      if (t < -0.05 || t > 1.05) continue;
      if (Math.abs(dx * -b.uz + dz * b.ux) > b.half) continue;
      return { i: b.i, t: Math.max(0, Math.min(1, t)) };
    }
    return null;
  }

  /** A bridge crossing counts once the car has gone most of the way across it at speed. */
  checkBridge(x, z, speed) {
    const cur = this.bridgeAt(x, z);
    const st = this.bridgeState;
    if (!cur) { this.bridgeState = null; return; }
    if (!st || st.i !== cur.i) {
      this.bridgeState = { i: cur.i, t0: cur.t, fast: speed > BRIDGE_SPEED, counted: false };
      return;
    }
    if (!st.counted && st.fast && Math.abs(cur.t - st.t0) > 0.45) {
      st.counted = true;
      this.jumps++;
      this.save();
    }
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
    // a Major collision ends the crash-free drive; a minor knock (a bike rack, a bus stop) does not
    if (P.impact > IMPACT_MAJOR) {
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
    if ((this.bridgeIn -= dt) <= 0) { this.bridgeIn = BRIDGE_TICK; this.checkBridge(P.pos.x, P.pos.z, speed); }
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
