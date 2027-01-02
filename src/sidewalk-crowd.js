// sidewalk-crowd.js — the people on the sidewalks: walkers going about their day round the block, more where the city
// is busy (the shops, the offices, the theatres) and at the hours it's busy (the rushes, lunch, the shows), fewer down
// the quiet side streets and all but none at 3 am.
//
// Built on the event crowds' figures (people.js crowdCut, crowd.js's wardrobe) and their shader (materials.js
// crowdMaterial: per-vertex limb ids, per-instance colours and stride): one InstancedMesh per outfit cut, refilled every
// frame with only the walkers on screen and not behind the buildings (occlusion.js) — nearest first, so the sun's shadow
// pass draws just the near ones (count cut to them for that pass), and the far ones stand still in the shader (no limb
// math); further off than people.js CROWD_FEAT spans in a pixel, each cut's far build (a second mesh a cut, no shadow).
// The CPU moves one point and one heading a walker; nothing per limb.
//
// Where they walk: round each block (map.blocks: the raised sidewalk slab), a line 2.1 m in from the kerb with five lanes
// across it (0.9–3.3 m from the kerb), each lane sampled against the sidewalk (ctx.onSidewalk: the slab, no colliders —
// lamp posts, hydrants, stairwells — no arcades) so they weave round the street furniture. Built lazily, a few blocks a
// frame, round wherever the player is.
//
// What kind of street it is, from the map: shops (OSM shop / POI points: goods, apparel), places to eat, bars and the
// theatres (the Chicago Theatre, the Civic Opera, House of Blues), the tall office blocks, and the transit (subway
// entrances, L stations, bus stops). Each spot of the walk line weighs those, and its density through the day is the
// zones' curves (CURVES) mixed by those weights; who's out is the hour's mix of commuters, shoppers, the evening crowd
// and the late-night stragglers (ARCH).
//
// Crossing the street (crosswalks.js): at the lights, a walker coming to a corner now and then turns off to cross —
// on the WALK they go straight over; otherwise they join the group waiting behind the kerb, facing the road, and when
// their way gets the green (and the box is clear) they step off a beat apart, front row first, keeping to the right
// half of the zebra, round a car left standing on it, hurrying once the light's turned. On the far side, back on the
// walk lines. The traffic waits for anyone on the zebra in front of it (traffic.js: `crossers`).
//
// Cars: the player's car (or one knocked loose) is foreseen a second or so ahead — round its turn when it's up on the
// sidewalk — and whoever it will reach gets out of its way in time: a step aside, a sprint, or a leap clear (legs flung
// apart, a stumbling landing) when only that will do, whichever way clears it most. One it reaches anyway is eased off its nearest
// side, never jumped across it. Walkers see it standing on the sidewalk ahead and go round it, or back. Out on a
// crosswalk the same (any car's: the traffic's too), the kerb a draw. Nothing here adds a collider.
import * as THREE from 'three';
import { crowdCut, CROWD_FEAT, CLOSE_FEAT } from './people.js';
import { crowdMaterial } from './materials.js';
import { WARDROBE, gaitStep, gaitAttr, strideScale, GAIT_APART, STRIDE_MAX } from './crowd.js';
import { groundAt } from './terrain.js';
import { MONTH, WINTER, SUMMER } from './calendar.js';
import { mulberry32, SLAB_H } from './mapData.js';
import { buildLStairs } from './l-stairs.js';
import { Crosswalks } from './crosswalks.js';

// --- budgets (desktop / phone) ----------------------------------------------------------------------------------------
// active: walkers out at once at most (the busiest street at the busiest hour); radius: how far round the player they're
// kept (m); spawn: new ones a bookkeeping tick at most; shadowR: within this a walker casts (m from the camera); animR:
// past this one stands still in the shader; group: the most waiting at one kerb to cross.
const BUDGET = {
  desktop: { active: 400, radius: 130, spawn: 12, shadowR: 38, animR: 50, buildMs: 3, group: 10, close: 28 },
  phone: { active: 200, radius: 95, spawn: 8, shadowR: 34, animR: 45, buildMs: 2, group: 6, close: 12 },
};
const CROSS_P = 0.6; // the chance a walker going by a crossing's kerb turns off to cross
const isPhone = () => typeof document !== 'undefined' && !!document.documentElement?.classList.contains('touch-device');
const PIER_WINTER = WINTER || MONTH === 11 || MONTH === 3; // (the pier's winter wardrobe runs November–March)

// --- the day ------------------------------------------------------------------------------------------------------------
// Each zone's density through the day (Chicago hour → 0…1): the office core fills for the morning and evening rushes and
// lunch, the shops from late morning to the evening, the theatre district before and after the shows (~7:30 pm, ~10:30
// pm) and the bars after; the quiet streets a little all day. Between 1 and 5 am next to nobody.
const CURVES = {
  office: [[0, 0.02], [5, 0.02], [6.5, 0.2], [7.75, 1], [9.25, 0.85], [10.5, 0.4], [12.25, 0.8], [13.5, 0.45], [16, 0.45], [17.25, 1], [18.5, 0.55], [20, 0.15], [22, 0.06], [24, 0.02]],
  retail: [[0, 0.03], [5, 0.02], [7, 0.12], [9, 0.3], [11, 0.75], [13, 1], [16, 0.95], [18, 0.8], [20, 0.5], [22, 0.18], [24, 0.03]],
  night: [[0, 0.3], [2, 0.18], [3, 0.04], [5, 0.02], [8, 0.18], [12, 0.35], [17, 0.45], [18.75, 0.95], [19.5, 1], [20.25, 0.55], [22.25, 0.95], [23, 0.65], [24, 0.3]],
  quiet: [[0, 0.03], [5, 0.01], [7, 0.18], [8, 0.32], [12, 0.28], [17.5, 0.38], [20, 0.18], [22, 0.07], [24, 0.03]],
  transit: [[0, 0.05], [5, 0.05], [7, 0.55], [8, 1], [9.5, 0.35], [16.5, 0.5], [17.5, 1], [19, 0.35], [22.5, 0.45], [24, 0.05]],
  pier: [[0, 0.05], [5, 0.04], [7, 0.12], [9, 0.4], [11, 0.75], [13, 1], [16, 0.95], [18.5, 0.85], [20.5, 0.7], [22, 0.4], [23.5, 0.14], [24, 0.05]],
};
const ZONES = ['retail', 'office', 'night', 'quiet'];
// walkers a metre of walk line at a zone's full flow (curve 1); the transit boost near a station or stop; the pier's own crowd (a
// shopping street's, where it's busiest: navy-pier.js's pierBusy says how busy each part of it is)
const BASE = { retail: 0.26, office: 0.22, night: 0.28, quiet: 0.055, transit: 0.16, pier: 0.26 };
const curve = (K, h) => {
  h = ((h % 24) + 24) % 24;
  for (let i = 1; i < K.length; i++) if (h <= K[i][0]) { const [h0, v0] = K[i - 1], [h1, v1] = K[i]; return v0 + ((v1 - v0) * (h - h0)) / (h1 - h0); }
  return K[K.length - 1][1];
};
// Who's out: speed (m/s), the chance a second of stopping (to look in a window, to wait for a friend), how long, and their
// clothes' tops (dark ones for the office crowd).
const ARCH = {
  commuter: { speed: [1.4, 1.7], stop: 0.01, idle: [1, 3], dark: 0.7 },
  shopper: { speed: [0.95, 1.2], stop: 0.1, idle: [2, 6], dark: 0.2 },
  evening: { speed: [1.0, 1.25], stop: 0.06, idle: [4, 12], dark: 0.35 },
  straggler: { speed: [0.75, 0.95], stop: 0.05, idle: [2, 7], dark: 0.45 },
};
const ARCHS = Object.keys(ARCH);
/** The hour's mix of who's out on a spot with zone weights w (retail, office, night, quiet): shares of ARCHS. */
function mixAt(h, w) {
  const rush = Math.max(curve(CURVES.office, h) - 0.3, 0) * 1.4, late = h >= 0.5 && h < 5.5 ? 1 : 0;
  const cp = w[5] > 0 ? curve(CURVES.pier, h) : 0; // (the pier: strollers in the evening, a few shoppers by day)
  const m = [(w[1] + 0.3 * w[3]) * (0.15 + rush) + 0.05, w[0] * curve(CURVES.retail, h) + 0.05 * w[3] + cp * 0.35,
    w[2] * curve(CURVES.night, h) * (h > 16 || h < 3 ? 1 : 0.3) + cp * 0.85, late * 1.5 + 0.02];
  const s = m[0] + m[1] + m[2] + m[3];
  return m.map((v) => v / s);
}

// --- the walk lines -----------------------------------------------------------------------------------------------------
const STEP = 1.5; // m between samples along a walk line
const WCH = 6; // weights a sample carries: retail, office, night, quiet, transit, pier
const SLICE = 32; // samples a block's build lays out between checks of the time budget (Walkways.ensure)
const OFF = 2.1; // m in from the kerb (the block's edge) to the middle lane
const LANES = [-1.2, -0.6, 0, 0.6, 1.2]; // m across the line (− towards the kerb)
// out of a car's way: its next HORIZON tenths of a second foreseen; a walker's BODY radius (m); and the ways to go — a
// step, a sprint, a leap (m/s, and the s before they're off)
const HORIZON = 13, BODY = 0.3, SPEEDS = [[1.8, 0.2], [4.2, 0.15], [6.5, 0.1]];
// how far ahead (s) a walker looks for the player's car standing (or creeping) in their way on the sidewalk
const CAR_AHEAD = [0, 0.6, 1.4, 2.4];
const CELL = 25; // m: the samples' index squares (spawning, the population's sums)
const BLOCK_CELL = 200; // m: the blocks' index squares
const KEY = (i, j) => (i + 4096) * 8192 + (j + 4096);

/** A closed outline moved in by d (each corner along its bisector, the mitre held to 3d). */
function inset(P, d) {
  let area = 0;
  for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; area += p[0] * q[1] - q[0] * p[1]; }
  const s = area > 0 ? 1 : -1, n = P.length; // (inward is to the left of a counter-clockwise run)
  return P.map((p, i) => {
    const a = P[(i + n - 1) % n], c = P[(i + 1) % n];
    const e0 = [p[0] - a[0], p[1] - a[1]], e1 = [c[0] - p[0], c[1] - p[1]], l0 = Math.hypot(...e0) || 1, l1 = Math.hypot(...e1) || 1;
    const n0 = [(-e0[1] / l0) * s, (e0[0] / l0) * s], n1 = [(-e1[1] / l1) * s, (e1[0] / l1) * s];
    let mx = n0[0] + n1[0], my = n0[1] + n1[1];
    const ml = Math.hypot(mx, my) || 1;
    mx /= ml; my /= ml;
    const k = d / Math.max(1 / 3, mx * n0[0] + my * n0[1]);
    return [p[0] + mx * k, p[1] + my * k];
  });
}

class Walkways {
  constructor(ctx, zoneOf) {
    this.ctx = ctx;
    this.zoneOf = zoneOf;
    this.blocks = [];
    this.byCell = new Map();
    // (the buildings' middles, to tell a block from a divider: map.blocks also has every kerbed median and island)
    const bg = new Map();
    for (const b of ctx.map.buildings ?? []) {
      let x = 0, z = 0;
      for (const [a, c] of b.o) { x += a / b.o.length; z += c / b.o.length; }
      const k = KEY(Math.floor(x / 50), Math.floor(z / 50));
      (bg.get(k) ?? bg.set(k, []).get(k)).push([x, z]);
    }
    const inRing = (P, x, z) => { let s = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) s = !s; } return s; };
    for (const b of ctx.map.blocks ?? []) {
      const P = b.outer;
      if (!P || P.length < 3) continue;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, per = 0, area = 0;
      for (let i = 0; i < P.length; i++) { const [x, z] = P[i], [qx, qz] = P[(i + 1) % P.length]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); per += Math.hypot(qx - x, qz - z); area += x * qz - qx * z; }
      if (per < 40 || per > 6000) continue; // (a sliver, or the whole lakefront)
      // no walkers down a road's central divider or round a traffic island (user): a slab with no building on it that's
      // under 12 m across (its width: twice its area over its perimeter), or long and thin, isn't a block's sidewalk
      const width = Math.abs(area) / per;
      let built = false;
      for (let i = Math.floor(x0 / 50); i <= Math.floor(x1 / 50) && !built; i++) for (let j = Math.floor(z0 / 50); j <= Math.floor(z1 / 50) && !built; j++) {
        for (const [x, z] of bg.get(KEY(i, j)) ?? []) if (inRing(P, x, z)) { built = true; break; }
      }
      if (!built && (width < 12 || (width < 22 && per / 2 > 6 * width))) continue;
      const blk = { P, x0, x1, z0, z1, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2, built: false };
      this.blocks.push(blk);
      for (let i = Math.floor(x0 / BLOCK_CELL); i <= Math.floor(x1 / BLOCK_CELL); i++) for (let j = Math.floor(z0 / BLOCK_CELL); j <= Math.floor(z1 / BLOCK_CELL); j++) {
        const k = KEY(i, j);
        (this.byCell.get(k) ?? this.byCell.set(k, []).get(k)).push(blk);
      }
    }
    this.runs = [];
    this.cells = new Map(); // CELL squares → { refs: [run, i]…, w: Σ zone weights (+ transit, + pier) }
    this.queue = [];
    this.cross = new Crosswalks(ctx);
    this.buildCustom(); // (the Navy Pier's designed walk lines: ctx.crowdWalks)
  }
  /** The walk lines given ready-made (ctx.crowdWalks: { pts, closed, busy } — the pier's boardwalks, plazas and loops, Maggie Daley Park's walks), filed as runs. */
  buildCustom() {
    const { walkable, surface, pierBusy } = this.ctx;
    for (const cw of this.ctx.crowdWalks ?? []) {
      const P = cw.pts;
      if (!P || P.length < 2) continue;
      const closed = !!cw.closed, nP = P.length, segs = closed ? nP : nP - 1, Ls = [];
      let total = 0;
      for (let e = 0; e < segs; e++) { const p = P[e], q = P[(e + 1) % nP], l = Math.hypot(q[0] - p[0], q[1] - p[1]); Ls.push(l); total += l; }
      if (total < 12) continue;
      const n = Math.round(total / STEP);
      if (n < 8) continue;
      const run = { n, closed, x: new Float32Array(n), z: new Float32Array(n), y: new Float32Array(n), tx: new Float32Array(n), tz: new Float32Array(n),
        nx: new Float32Array(n), nz: new Float32Array(n), mask: new Uint8Array(n), w: new Float32Array(n * WCH) };
      let any = false;
      for (let k = 0; k < n; k++) {
        let s = (k * total) / n, e = 0;
        while (e < segs - 1 && s > Ls[e]) { s -= Ls[e]; e++; }
        const p = P[e], q = P[(e + 1) % nP], l = Ls[e] || 1, f = Math.min(1, Math.max(0, s / l));
        const x = p[0] + (q[0] - p[0]) * f, z = p[1] + (q[1] - p[1]) * f, tx = (q[0] - p[0]) / l, tz = (q[1] - p[1]) / l, nx = -tz, nz = tx;
        run.x[k] = x; run.z[k] = z; run.tx[k] = tx; run.tz[k] = tz; run.nx[k] = nx; run.nz[k] = nz;
        run.y[k] = groundAt(x, z) + (surface?.heightAt?.(x, z) ?? 0);
        let mask = 0;
        for (let j = 0; j < LANES.length; j++) if (!walkable || walkable(x + nx * LANES[j], z + nz * LANES[j], 0.3)) mask |= 1 << j;
        run.mask[k] = mask; if (mask) any = true;
        run.w[k * WCH + 5] = cw.busy ?? pierBusy?.(x, z) ?? 1;
      }
      if (!any) continue;
      for (let k = 0; k < n; k++) {
        const ck = KEY(Math.floor(run.x[k] / CELL), Math.floor(run.z[k] / CELL));
        let c = this.cells.get(ck);
        if (!c) this.cells.set(ck, (c = { refs: [], w: new Float32Array(WCH), cx: (Math.floor(run.x[k] / CELL) + 0.5) * CELL, cz: (Math.floor(run.z[k] / CELL) + 0.5) * CELL }));
        c.refs.push(run, k);
        c.w[5] += run.w[k * WCH + 5];
      }
      this.runs.push(run);
    }
  }
  /** Build the blocks round (x, z) out to r, nearest first, for at most `ms` (all of them if ms is Infinity). A block is
   *  laid out a slice at a time (build yields): a big one (Grant Park's, Millennium Park's) took 10–40 ms in one go, a
   *  long frame on a phone, so the one under way carries on at the next call. Returns the blocks still to do. */
  ensure(x, z, r, ms) {
    const t0 = performance.now(), want = [];
    for (let i = Math.floor((x - r) / BLOCK_CELL); i <= Math.floor((x + r) / BLOCK_CELL); i++) for (let j = Math.floor((z - r) / BLOCK_CELL); j <= Math.floor((z + r) / BLOCK_CELL); j++) {
      for (const b of this.byCell.get(KEY(i, j)) ?? []) if (!b.built && !b.queued && Math.hypot(b.cx - x, b.cz - z) - b.r < r) { b.queued = true; want.push(b); }
    }
    if (want.length) { this.queue.push(...want); this.queue.sort((a, b) => Math.hypot(a.cx - x, a.cz - z) - Math.hypot(b.cx - x, b.cz - z)); }
    while ((this.cur || this.queue.length) && performance.now() - t0 < ms) {
      const job = this.cur ?? (this.cur = this.build(this.queue.shift()));
      if (job.next().done) this.cur = null;
    }
    return this.pending;
  }
  /** Blocks queued or under way. */
  get pending() { return this.queue.length + (this.cur ? 1 : 0); }
  /** One block's walk lines (a generator: it yields every SLICE samples, see ensure). */
  *build(b) {
    b.built = true;
    const { walkable, surface } = this.ctx, Q = inset(b.P, OFF);
    let area = 0;
    for (let i = 0; i < b.P.length; i++) { const p = b.P[i], q = b.P[(i + 1) % b.P.length]; area += p[0] * q[1] - q[0] * p[1]; }
    const wind = area > 0 ? 1 : -1; // (inward: to the left of the run for a positive winding, as inset())
    // the inset line, sampled every STEP, each lane tried against the sidewalk
    const S = [];
    for (let e = 0; e < Q.length; e++) {
      const [ax, az] = Q[e], [bx, bz] = Q[(e + 1) % Q.length], len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-3) continue;
      const tx = (bx - ax) / len, tz = (bz - az) / len;
      const nx = -tz * wind, nz = tx * wind; // inward, towards the buildings
      for (let s = 0; s < len; s += STEP) {
        const x = ax + tx * s, z = az + tz * s;
        let mask = 0;
        for (let k = 0; k < LANES.length; k++) if (walkable(x + nx * LANES[k], z + nz * LANES[k], 0.3)) mask |= 1 << k;
        S.push({ x, z, tx, tz, nx, nz, mask });
        if (S.length % SLICE === 0) yield;
      }
    }
    if (S.length < 8) return;
    // runs: the stretches with a lane free all along (the whole ring, if nothing breaks it)
    const breaks = S.map((s) => s.mask === 0);
    const firstBreak = breaks.indexOf(true);
    const spans = [];
    if (firstBreak < 0) spans.push({ from: 0, n: S.length, closed: true });
    else {
      let start = -1;
      for (let k = 1; k <= S.length; k++) {
        const i = (firstBreak + k) % S.length;
        if (!breaks[i] && start < 0) start = k;
        if ((breaks[i] || k === S.length) && start >= 0) { const end = breaks[i] ? k : k + 1; spans.push({ from: (firstBreak + start) % S.length, n: end - start, closed: false }); start = -1; }
      }
    }
    const made = [];
    for (const sp of spans) {
      if (sp.n < 8) continue; // (under 12 m: a nook, not a walk)
      const n = sp.n, run = { n, closed: sp.closed, x: new Float32Array(n), z: new Float32Array(n), y: new Float32Array(n), tx: new Float32Array(n), tz: new Float32Array(n),
        nx: new Float32Array(n), nz: new Float32Array(n), mask: new Uint8Array(n), w: new Float32Array(n * WCH) };
      const ws = new Array(n);
      for (let k = 0; k < n; k++) {
        const s = S[(sp.from + k) % S.length];
        run.x[k] = s.x; run.z[k] = s.z; run.tx[k] = s.tx; run.tz[k] = s.tz; run.nx[k] = s.nx; run.nz[k] = s.nz; run.mask[k] = s.mask;
        run.y[k] = groundAt(s.x, s.z) + (surface?.heightAt?.(s.x, s.z) ?? 0);
        run.w.set((ws[k] = this.zoneOf(s.x, s.z)), k * WCH);
        if (k % (SLICE * 4) === SLICE * 4 - 1) yield; // (the ground and zone lookups: cheaper than the five lane tests)
      }
      // (filed for spawning only once it's whole: no one is put on a run that's half laid out)
      for (let k = 0; k < n; k++) {
        const w = ws[k], s = S[(sp.from + k) % S.length], ck = KEY(Math.floor(s.x / CELL), Math.floor(s.z / CELL));
        let c = this.cells.get(ck);
        if (!c) this.cells.set(ck, (c = { refs: [], w: new Float32Array(WCH), cx: (Math.floor(s.x / CELL) + 0.5) * CELL, cz: (Math.floor(s.z / CELL) + 0.5) * CELL }));
        c.refs.push(run, k);
        for (let q = 0; q < WCH; q++) c.w[q] += w[q];
      }
      this.runs.push(run);
      made.push(run);
    }
    // the crossings at this block's corners: each kerb end hooked onto the walk line's nearest sample to its waiting
    // spots (run.hooks: sample → ends), where someone going by may turn off to cross
    if (made.length) for (const E of this.cross.endsIn(b.x0 - 8, b.z0 - 8, b.x1 + 8, b.z1 + 8)) {
      const tx = E.kx - E.ox * 1.6, tz = E.kz - E.oz * 1.6;
      for (const run of made) {
        let bk = -1, bd = 5;
        for (let k = 0; k < run.n; k++) { const d = Math.hypot(run.x[k] - tx, run.z[k] - tz); if (d < bd) { bd = d; bk = k; } }
        if (bk < 0) continue;
        run.hooks ??= new Map();
        (run.hooks.get(bk) ?? run.hooks.set(bk, []).get(bk)).push(E);
        E.runs.push(run);
        E.w ??= run.w.subarray(bk * WCH, bk * WCH + WCH); // (how busy a corner it is, and with whom)
      }
    }
  }
}

/** The zone weights of a spot: [retail, office, night, quiet, transit, pier], each 0…1 (the first four summing to 1; on the pier 0). */
function zoneWeights(ctx) {
  const map = ctx.map, R = 30, G = 30, grid = new Map();
  const put = (x, z, kind) => { const k = KEY(Math.floor(x / G), Math.floor(z / G)); (grid.get(k) ?? grid.set(k, []).get(k)).push([x, z, kind]); };
  const KIND = { goods: 'shop', apparel: 'shop', retail: 'shop', eat: 'food', cafe: 'food', diner: 'food', grill: 'food', bar: 'bar' };
  for (const b of map.buildings ?? []) {
    for (const p of b.pois ?? []) if (KIND[p[2]]) put(p[0], p[1], KIND[p[2]]);
    if (b.shop && KIND[b.shop] || b.H >= 70) {
      let cx = 0, cz = 0;
      for (const [x, z] of b.o) { cx += x / b.o.length; cz += z / b.o.length; }
      if (b.shop && KIND[b.shop]) put(cx, cz, KIND[b.shop]);
      if (b.H >= 70) {
        // (a tower: a mark at each corner of its outline as well as the middle, so a long frontage counts all along)
        put(cx, cz, 'tower');
        for (let i = 0; i < b.o.length; i += Math.max(1, Math.floor(b.o.length / 6))) put(b.o[i][0], b.o[i][1], 'tower');
      }
    }
  }
  const THEATRES = new Set(['chicago-theatre', 'civic-opera', 'house-of-blues']);
  const anchors = (map.landmarks ?? []).filter((l) => THEATRES.has(l.id)).map((l) => [l.x, l.z]);
  const transit = [...(map.subway ?? []).map((s) => [s.x, s.z, 40]), ...(map.elevated?.stations ?? []).map((s) => [s.x, s.z, 55]), ...(ctx.busStops ?? []).map((s) => [s.x, s.z, 22])];
  return (x, z) => {
    let shop = 0, food = 0, bar = 0, tower = 0;
    for (let i = Math.floor((x - R) / G); i <= Math.floor((x + R) / G); i++) for (let j = Math.floor((z - R) / G); j <= Math.floor((z + R) / G); j++) {
      for (const [px, pz, k] of grid.get(KEY(i, j)) ?? []) {
        if (Math.hypot(px - x, pz - z) > R) continue;
        if (k === 'shop') shop++; else if (k === 'food') food++; else if (k === 'bar') bar++; else tower++;
      }
    }
    let theatre = 0;
    for (const [ax, az] of anchors) theatre = Math.max(theatre, 1 - Math.hypot(ax - x, az - z) / 140);
    let tr = 0;
    for (const [tx, tz, r] of transit) tr = Math.max(tr, 1 - Math.hypot(tx - x, tz - z) / r);
    const retail = Math.min(1, (shop + 0.5 * food) / 4), office = Math.min(1, tower / 4), night = Math.min(1, bar / 3 + Math.max(0, theatre) * 1.6);
    let quiet = Math.max(0, 1 - retail - office - night);
    const s = retail + office + night + quiet;
    // (Navy Pier: the pier slab and the gateway block are a crowd of their own all day, whatever the shops say)
    const p = (x > 1335 && x < 2303 && z > -736 && z < -583) || (x > 1258 && x < 1346 && z > -701 && z < -584) ? ctx.pierBusy?.(x, z) ?? 1 : 0, k = p ? 0 : 1;
    return [(k * retail) / s, (k * office) / s, (k * night) / s, (k * quiet) / s, Math.max(0, tr), p];
  };
}

// --- the crowd ----------------------------------------------------------------------------------------------------------
const _e = new THREE.Euler(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0), _c = new THREE.Color();
const _fr = new THREE.Frustum(), _vp = new THREE.Matrix4(), _box = { x0: 0, x1: 0, z0: 0, z1: 0, y1: 0 };
const turn = (a, b, max) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + Math.max(-max, Math.min(max, d)); };
const TICK = 0.5; // s between the population's bookkeeping passes
const AHEAD = 50; // m: the population's middle, out ahead of the car (the side streets ahead are filled before you're there)
const NONE = [];
const SPECK = 3; // px: a walker shorter than this on screen may come and go in view (none taller ever pops in or out)

export class SidewalkCrowd {
  constructor(ctx) {
    this.B = isPhone() ? BUDGET.phone : BUDGET.desktop;
    this.rng = mulberry32(7342);
    this.walkways = new Walkways(ctx, zoneWeights(ctx));
    this.season = PIER_WINTER ? 'winter' : 'summer';
    this.cuts = WARDROBE.CUTS[this.season];
    const mat = crowdMaterial(), cap = this.B.active;
    this.group = new THREE.Group();
    this.group.name = 'sidewalk-crowd';
    const make = (cn, tier) => {
      const far = tier === true, close = tier === 'close';
      const geo = crowdCut(cn, 'stand', tier).clone(), attr = (k) => new THREE.InstancedBufferAttribute(new Float32Array(cap * k), k).setUsage(THREE.DynamicDrawUsage);
      const A = { iTop: attr(3), iBot: attr(3), iSkin: attr(3), iHair: attr(3), iAnim: attr(4) };
      for (const [k, a] of Object.entries(A)) geo.setAttribute(k, a);
      const m = new THREE.InstancedMesh(geo, mat, cap);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.name = far ? 'sidewalk-walkers-far' : close ? 'sidewalk-walkers-close' : 'sidewalk-walkers';
      m.count = 0;
      m.frustumCulled = false; // (each walker is culled on its own: cull)
      m.castShadow = !far;
      m.receiveShadow = true;
      m.userData.A = A;
      m.userData.attrs = [A.iTop, A.iBot, A.iSkin, A.iHair, A.iAnim];
      m.userData.near = 0;
      // the sun's shadow pass draws only the near ones: they're first in the list (cull)
      if (!far && !close) { m.onBeforeShadow = function () { this.userData.all = this.count; this.count = this.userData.near; }; m.onAfterShadow = function () { this.count = this.userData.all; }; }
      this.group.add(m);
      return m;
    };
    this.meshes = this.cuts.map((cn) => make(cn, false));
    this.farMeshes = this.cuts.map((cn) => make(cn, true)); // (the far builds: cull)
    this.closeMeshes = this.cuts.map((cn) => make(cn, 'close')); // (the close builds, the nearest few: cull)
    this.walkers = [];
    this.free = []; // (walker objects kept for reuse)
    this.clock = 0;
    this.filled = false;
    this.hour = 12;
    this.stats = { active: 0, target: 0, visible: 0, casting: 0, runs: 0, blocksQueued: 0, crossing: 0, waitingToCross: 0 };
    this.refs = null;
    this.time = 0;
    this.crossActive = new Set(); // kerb ends with someone waiting
    this.inRoad = []; // walkers out on a crosswalk (or stepping off for one): the traffic waits for them
    // the linger spots (ctx.crowdSpots: the wheel queue, the fountain ring, the beer garden …) and who stands at each
    this.lingers = (ctx.crowdSpots ?? []).map((s) => ({ ...s, people: [], w: s.w ?? [0, 0, 0, 0, 0, 1], t: 0 }));
  }

  /** The game's pieces (main.js): the player's car, the traffic (its knocked cars; its sight test), the clock. */
  attach({ player, traffic, tod }) {
    this.refs = { player, traffic, tod };
    if (traffic) traffic.crossers = this.inRoad; // (traffic.js: held for anyone on the zebra in front)
    this.hour = tod?.hour ?? 12;
    const pl = player.pos;
    this.walkways.ensure(pl.x, pl.z, this.B.radius + 40, Infinity); // (while the game loads: the streets round the start)
    this.lastX = pl.x; this.lastZ = pl.z;
    this.census(this.centre());
  }
  /** The population's middle: AHEAD m out in front of the player's car (its heading). */
  centre() {
    const p = this.refs.player, h = p.heading ?? 0, c = this._centre ?? (this._centre = { x: 0, z: 0 });
    c.x = p.pos.x + Math.sin(h) * AHEAD; c.z = p.pos.z + Math.cos(h) * AHEAD;
    return c;
  }
  /**
   * Could a walker at (x, y, z) be seen popping in or out? Over SPECK px, and either in view past the buildings (sight.js,
   * strict) or one cull() would draw — on screen (the last frame's view, a little wider) and not behind the skyline
   * (occlusion.js): the two tests don't always agree, and a walker either would show is a walker seen.
   */
  noticed(x, y, z) {
    const sight = this.refs.traffic?.sight, cam = sight?.camera?.position;
    if (!sight || !cam) return false;
    const d = Math.hypot(x - cam.x, y + 0.9 - cam.y, z - cam.z), px = (this.minAngle ?? 0.001) * SPECK;
    if (d > 0 && 1.75 / d < px) return false;
    if (sight.sees(x, z, { y: y + 0.2, h: 1.8, r: 0.8, strict: true })) return true;
    if (!this.culled) return false;
    const P = _fr.planes;
    for (let k = 0; k < 6; k++) if (P[k].normal.x * x + P[k].normal.y * (y + 0.9) + P[k].normal.z * z + P[k].constant < -2.0) return false;
    if (this._occ && d > 25) { _box.x0 = x - 0.45; _box.x1 = x + 0.45; _box.z0 = z - 0.45; _box.z1 = z + 0.45; _box.y1 = y + 1.8; if (this._occ.hidden(_box)) return false; }
    return true;
  }

  // --- who's out ---------------------------------------------------------------------------------------------------------
  density(c, h) { // walkers a sample in cell c at hour h (its samples' zone weights, summed)
    let d = 0;
    for (let z = 0; z < 4; z++) d += c.w[z] * BASE[ZONES[z]] * curve(CURVES[ZONES[z]], h);
    // (the pier: a summer crowd, a thinner winter one)
    const sp = SUMMER ? 1 : WINTER ? 0.55 : 0.8; // (the calendar's summer and winter months; the shoulder months in between)
    return (d + c.w[4] * BASE.transit * curve(CURVES.transit, h) + c.w[5] * BASE.pier * curve(CURVES.pier, h) * sp) * STEP;
  }
  spawn(px, pz, R, inSight) {
    const W = this.walkways, h = this.hour, cells = [];
    let total = 0;
    for (let i = Math.floor((px - R) / CELL); i <= Math.floor((px + R) / CELL); i++) for (let j = Math.floor((pz - R) / CELL); j <= Math.floor((pz + R) / CELL); j++) {
      const c = W.cells.get(KEY(i, j));
      if (!c || Math.hypot(c.cx - px, c.cz - pz) > R) continue;
      const d = this.density(c, h);
      if (d <= 0) continue;
      total += d;
      cells.push(c, total);
    }
    if (!total) return false;
    const r = this.rng;
    for (let tries = 0; tries < 8; tries++) {
      const u = r() * total;
      let c = cells[0];
      for (let k = 1; k < cells.length; k += 2) if (cells[k] >= u) { c = cells[k - 1]; break; }
      const q = Math.floor(r() * (c.refs.length / 2)) * 2, run = c.refs[q], i = c.refs[q + 1];
      const lanes = []; for (let k = 0; k < LANES.length; k++) if (run.mask[i] & (1 << k)) lanes.push(k);
      if (!lanes.length) continue;
      const lane = LANES[lanes[Math.floor(r() * lanes.length)]], x = run.x[i] + run.nx[i] * lane, z = run.z[i] + run.nz[i] * lane, y = run.y[i];
      if (!inSight && this.noticed(x, y, z)) continue; // (never popping up in view: user, 2026-12-29)
      this.add(run, i, lane, run.w.subarray(i * WCH, i * WCH + WCH));
      return true;
    }
    return false;
  }
  add(run, i, lane, w) {
    const p = this.dress(this.free.pop() ?? {}, w);
    Object.assign(p, { run, i, dir: this.rng() < 0.5 ? 1 : -1, lane, laneT: lane, x: run.x[i], y: run.y[i], z: run.z[i] });
    this.place(p);
    p.yaw = Math.atan2(run.tx[i] * p.dir, run.tz[i] * p.dir);
    this.walkers.push(p);
    return p;
  }
  /** A walker off the walk lines (waiting at a stop, coming up a stairwell): `state` 'wait' or 'path'. */
  addFree(x, y, z, yaw, w, state = 'wait') {
    const p = this.dress(this.free.pop() ?? {}, w);
    Object.assign(p, { run: null, i: 0, dir: 1, lane: 0, laneT: 0, x, y, z, yaw, state, spot: { x, z } });
    this.walkers.push(p);
    return p;
  }
  /** Who they are (the hour's mix on a spot with zone weights w) and what they wear. */
  dress(p, w) {
    const r = this.rng, mix = mixAt(this.hour, w), u = r();
    let a = 0; for (let acc = mix[0]; a < 3 && u > acc; acc += mix[++a]);
    const arch = ARCH[ARCHS[a]], P = WARDROBE, pick = (L) => L[Math.floor(r() * L.length) % L.length];
    const cut = Math.floor(r() * this.cuts.length) % this.cuts.length, [cn, look] = this.cuts[cut].split(':');
    const darks = ['#24242c', '#2f3d5c', '#3a3b44', '#2a2d38', '#1f4f7a', '#5a5f6e'];
    Object.assign(p, {
      arch, archName: ARCHS[a], cut, transit: null, linger: null, path: null, then: null, resume: null, faceYaw: null, gone: false,
      cross: null, hk: -1, lastCross: null, crossedAt: -1e9, lean: 0, hop: 0, laneQuick: false,
      speed: arch.speed[0] + r() * (arch.speed[1] - arch.speed[0]), v: 0, state: 'walk', t: 0, flee: null,
      phase: r() * 6.283, amp: 0, off: r() * 6.283, yaw: 0, gv: 0, sl: 1.44,
      top: r() < arch.dark ? pick(darks) : pick(this.season === 'winter' ? P.WINTER_TOPS : P.SUMMER_TOPS),
      bot: cn === 'tank' ? pick(P.SHORTS) : look === 'f' && cn === 'tee' ? pick(P.SKIRTS) : pick(P.BOTTOMS), skin: pick(P.SKIN), hair: cn === 'puffer' || look === 'cap' ? pick(P.HATS) : pick(P.HAIR),
    });
    p.col = [p.top, p.bot, p.skin, p.hair].map((c) => { _c.set(c); return [_c.r, _c.g, _c.b]; });
    p.gk = strideScale(p.off, look === 'f' && cn === 'tee'); // (their own stride; a skirt's shorter)
    return p;
  }
  remove(k) {
    const p = this.walkers[k]; this.walkers[k] = this.walkers[this.walkers.length - 1]; this.walkers.pop(); p.run = null;
    if (p.linger) { const L = p.linger.people, i = L.indexOf(p); if (i >= 0) L.splice(i, 1); p.linger = null; }
    this.free.push(p);
  }

  /** Where a walker on its run stands: the line at its (fractional) sample, out by its lane. */
  place(p) {
    const R = p.run, n = R.n, f = Math.floor(p.i), t = p.i - f, a = ((f % n) + n) % n, b = R.closed ? (a + 1) % n : Math.min(n - 1, a + 1);
    const nx = R.nx[a] + (R.nx[b] - R.nx[a]) * t, nz = R.nz[a] + (R.nz[b] - R.nz[a]) * t;
    p.x = R.x[a] + (R.x[b] - R.x[a]) * t + nx * p.lane;
    p.z = R.z[a] + (R.z[b] - R.z[a]) * t + nz * p.lane;
    p.y = R.y[a] + (R.y[b] - R.y[a]) * t;
  }

  /** Per simulation step: the population (every TICK), then everyone's walk, and out of the cars' way. */
  update(dt) {
    const refs = this.refs;
    if (!refs || dt <= 0) return;
    const pl = refs.player.pos, B = this.B;
    this.hour = refs.tod?.hour ?? 12;
    // the walk lines round the player: a few blocks a frame (all of them at the start, or after a jump)
    // (a jump — a teleport, a mission's start — fills the new streets afresh, in view too: it's a new scene)
    if (Math.hypot(pl.x - this.lastX, pl.z - this.lastZ) > 150) this.filled = false;
    this.lastX = pl.x; this.lastZ = pl.z;
    const C = this.centre();
    // (the budget is a drawn frame's, shared by its steps — cull starts the next — so a slow frame that runs more steps
    // doesn't build more and slow the next one too; with no renderer culling, each step gets the lot)
    const budget = (this.filled ? B.buildMs : B.buildMs * 4) - (this.culled ? this.buildSpent ?? 0 : 0), t = performance.now();
    this.stats.blocksQueued = this.walkways.ensure(C.x, C.z, B.radius + 40, Math.max(0, budget));
    this.buildSpent = (this.buildSpent ?? 0) + performance.now() - t;
    this.time += dt;
    if ((this.clock -= dt) <= 0 || !this.filled) { const first = !this.filled; this.clock = TICK; this.census(C); this.linger(first); }
    this.transit(Math.min(dt, 0.1), C);
    this.crossings(Math.min(dt, 0.1));
    // (the player's car this step: walkers see it standing in their way, and step round it)
    const P = refs.player;
    this.car = P?.model && this.onFoot(P) ? Object.assign(this._car ?? (this._car = {}), {
      x: P.pos.x, z: P.pos.z, fx: Math.sin(P.heading), fz: Math.cos(P.heading), hl: (P.model.length ?? 4.8) / 2, hw: (P.model.width ?? 2.2) / 2, vx: P.vel.x, vz: P.vel.y,
    }) : null;
    this.move(Math.min(dt, 0.1));
    this.dodge(refs, Math.min(dt, 0.1));
    for (let k = this.walkers.length - 1; k >= 0; k--) if (this.walkers[k].gone) this.remove(k); // (stepped into a bus, a station)
  }
  census(pl) {
    const B = this.B, W = this.walkways, R = B.radius, h = this.hour;
    let target = 0;
    for (let i = Math.floor((pl.x - R) / CELL); i <= Math.floor((pl.x + R) / CELL); i++) for (let j = Math.floor((pl.z - R) / CELL); j <= Math.floor((pl.z + R) / CELL); j++) {
      const c = W.cells.get(KEY(i, j));
      if (c && Math.hypot(c.cx - pl.x, c.cz - pl.z) <= R) target += this.density(c, h);
    }
    for (const sp of this.lingers) target += sp.people.length; // (those standing at a spot are on top of the walkers)
    target = Math.min(B.active, Math.round(target));
    // gone: past the edge, and the surplus when the street empties out — only where nobody would see them go
    for (let k = this.walkers.length - 1; k >= 0; k--) {
      const p = this.walkers[k], d = Math.hypot(p.x - pl.x, p.z - pl.z);
      if (p.state === 'flee' || p.transit || p.cross || p.linger) continue; // (a stop's, a station's, a crossing's or a spot's: theirs to send off)
      if (d > R + 15 && !this.noticed(p.x, p.y, p.z)) this.remove(k);
    }
    let over = this.walkers.length - target - 6;
    if (over > 0) for (let k = this.walkers.length - 1; k >= 0 && over > 0; k--) {
      const p = this.walkers[k];
      if (p.state !== 'flee' && !p.transit && !p.cross && !p.linger && !this.noticed(p.x, p.y, p.z)) { this.remove(k); over--; }
    }
    // new: out of sight (at the start everywhere: the first frame shows them already out)
    const first = !this.filled;
    let n = first ? target : B.spawn;
    while (this.walkers.length < target && n-- > 0) if (!this.spawn(pl.x, pl.z, R, first)) break;
    if (first && this.walkways.pending === 0) this.filled = true;
    this.crossFill(pl, first);
    this.stats.target = target;
    this.stats.active = this.walkers.length;
    this.stats.runs = W.runs.length;
  }
  move(dt) {
    const grid = this._grid ?? (this._grid = new Map()), G = 2;
    grid.clear();
    for (const p of this.walkers) { const k = KEY(Math.floor(p.x / G), Math.floor(p.z / G)); (grid.get(k) ?? grid.set(k, []).get(k)).push(p); }
    const r = this.rng;
    for (const p of this.walkers) {
      if (p.state === 'flee') { this.fleeStep(p, dt); continue; }
      if (p.state === 'path') { this.pathStep(p, dt); continue; }
      if (p.state === 'wait') { this.waitStep(p, dt); continue; }
      if (p.state === 'crosswait') { this.crossWaitStep(p, dt); continue; }
      const R = p.run, k = ((Math.round(p.i) % R.n) + R.n) % R.n;
      if (p.state === 'idle') {
        p.amp = Math.max(0, p.amp - dt * 3);
        if (p.faceYaw != null) p.yaw = turn(p.yaw, p.faceYaw, dt * 2.5);
        if ((p.t -= dt) <= 0) { p.state = 'walk'; p.faceYaw = null; }
        continue;
      }
      // ahead: someone in the way (the same lane, a metre on) — coming towards them: both bear right; going their way and
      // slower: keep behind, or pass where a lane is free
      const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
      let block = null, bd = Infinity;
      const gx = Math.floor(p.x / G), gz = Math.floor(p.z / G);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of grid.get(KEY(gx + i, gz + j)) ?? []) {
        if (q === p) continue;
        const dx = q.x - p.x, dz = q.z - p.z, ahead = dx * fx + dz * fz, side = dx * fz - dz * fx;
        if (ahead > 0.1 && ahead < 1.4 && Math.abs(side) < 0.55 && ahead < bd) { bd = ahead; block = q; }
      }
      const right = p.dir * (R.tx[k] * R.nz[k] - R.tz[k] * R.nx[k]) >= 0 ? 1 : -1; // (+1: the lanes rise to the walker's right; they keep right)
      let want = p.speed;
      if (block) {
        const toward = Math.sin(block.yaw) * fx + Math.cos(block.yaw) * fz < 0;
        if (toward || block.state === 'idle') p.laneT = this.freeLane(R, k, p.lane + right * 0.6, right);
        else if (block.v < p.speed) { const alt = this.freeLane(R, k, p.lane - right * 0.6, -right); if (alt !== p.lane) p.laneT = alt; else want = Math.min(want, block.v); }
      }
      // a lane blocked further on (a lamp post, a stairwell): move over in good time (an open run's far end: no further
      // on than that — not round to its start); and one blocked right here, over now
      const k2 = R.closed ? ((k + p.dir * 2) % R.n + R.n) % R.n : Math.max(0, Math.min(R.n - 1, k + p.dir * 2));
      if (!(R.mask[k2] & (1 << this.laneIndex(p.laneT)))) p.laneT = this.freeLane(R, k2, p.laneT, right);
      if (!(R.mask[k] & (1 << this.laneIndex(p.laneT)))) p.laneT = this.freeLane(R, k, p.laneT, right);
      // the player's car standing (or creeping) on the sidewalk ahead: over to a lane clear of it in good time, else back
      // the way they came (one coming faster: dodge sees to that)
      const car = this.car;
      if (car && car.vx * car.vx + car.vz * car.vz < 9 && Math.abs(p.x - car.x) < car.hl + 7 && Math.abs(p.z - car.z) < car.hl + 7) {
        const pt = this._rp ?? (this._rp = {}), go = (p.dir * Math.max(p.v, 0.6)) / STEP;
        const inWay = (L) => { for (const t of CAR_AHEAD) { this.runPoint(R, p.i + go * t, L, pt); if (this.carOn(pt.x, pt.z, t, 0.5)) return true; } return false; };
        if (inWay(p.laneT)) {
          let alt = null;
          for (const L of LANES) if (L !== p.laneT && (R.mask[k2] & (1 << this.laneIndex(L))) && (alt == null || Math.abs(L - p.lane) < Math.abs(alt - p.lane)) && !inWay(L)) alt = L;
          if (alt != null) { p.laneT = alt; p.laneQuick = true; }
          else { p.dir = -p.dir; p.state = 'idle'; p.t = 0.3 + r() * 0.6; p.v = 0; p.faceYaw = null; continue; }
        }
      }
      const lr = p.laneQuick ? 1.8 : 0.9;
      p.lane += Math.max(-dt * lr, Math.min(dt * lr, p.laneT - p.lane));
      if (p.laneQuick && Math.abs(p.laneT - p.lane) < 0.02) p.laneQuick = false;
      p.v += Math.max(-dt * 2.5, Math.min(dt * 1.5, want - p.v));
      const ds = p.v * dt;
      p.i += (p.dir * ds) / STEP;
      if (!R.closed && (p.i <= 0 || p.i >= R.n - 1)) { p.i = Math.max(0, Math.min(R.n - 1, p.i)); p.dir = -p.dir; p.state = 'idle'; p.t = 0.5 + r() * 1.2; p.v = 0; continue; }
      if (R.closed) p.i = ((p.i % R.n) + R.n) % R.n;
      const ox = p.x, oz = p.z;
      this.place(p);
      const mx = p.x - ox, mz = p.z - oz;
      if (mx * mx + mz * mz > 1e-6) p.yaw = turn(p.yaw, Math.atan2(mx, mz), dt * 5);
      gaitStep(p, ds, dt);
      p.amp = Math.min(1, p.amp + dt * 3);
      // a crossing's kerb here: now and then they turn off to cross (crossWant)
      const hk = ((Math.round(p.i) % R.n) + R.n) % R.n;
      // (the pier: where it gets quieter ahead, some turn back, so the busy end stays the busy end)
      const b0 = R.w[k * WCH + 5], b1 = R.w[hk * WCH + 5];
      if (b1 > 0 && b1 < b0 && r() > b1 / b0) { p.i = k; p.dir = -p.dir; p.state = 'idle'; p.t = 0.5 + r() * 1.2; p.v = 0; p.faceYaw = null; continue; }
      if (hk !== p.hk) { p.hk = hk; const H = R.hooks?.get(hk); if (H && this.crossWant(p, H)) continue; }
      // a moment's stop: a shop window (facing in), a friend, a phone
      const w = R.w[k * WCH];
      if (r() < p.arch.stop * dt * (p.archName === 'shopper' ? 0.3 + w * 1.4 : 1)) {
        p.state = 'idle';
        p.t = p.arch.idle[0] + r() * (p.arch.idle[1] - p.arch.idle[0]);
        p.faceYaw = p.archName === 'shopper' && w > 0.3 ? Math.atan2(R.nx[k], R.nz[k]) : null;
        p.v = 0;
      }
    }
  }
  laneIndex(l) { return Math.max(0, Math.min(LANES.length - 1, Math.round(l / 0.6) + 2)); }
  /** The free lane at sample k nearest `want`, trying the `pref` side first. */
  freeLane(R, k, want, pref) {
    const m = R.mask[k], w = this.laneIndex(want);
    for (let d = 0; d < LANES.length; d++) for (const s of d ? [pref >= 0 ? 1 : -1, pref >= 0 ? -1 : 1] : [0]) {
      const j = w + s * d;
      if (j >= 0 && j < LANES.length && m & (1 << j)) return LANES[j];
    }
    return LANES[w];
  }

  // --- out of the cars' way -------------------------------------------------------------------------------------------
  /** Is the player's car where people walk: at street level (not on a deck, in a tunnel), or down on a terrace (lowGrounds)? */
  onFoot(car) { return Math.abs(car.elev ?? 0) < 2 || (car.elev < 0 && !!this.walkways.ctx.lowGrounds?.some((f) => f(car.pos.x, car.pos.z))); }
  /**
   * Per step: whoever a moving car will reach gets out of its way in time, as a person would. Each car's next 1.2 s is
   * foreseen (threat: straight on, or — the player's, up on the sidewalk — round the turn it's making), and a walker it
   * will reach picks the way out that clears it most (evade): a step aside when there's time, a sprint when there isn't,
   * a leap clear when even that won't do. One it reaches anyway is eased off its nearest side (shove), never jumped across it.
   */
  dodge(refs, dt) {
    const threats = this._threats ?? (this._threats = []), pool = this._tpool ?? (this._tpool = []);
    threats.length = 0;
    const pl = refs.player, take = () => pool[threats.length] ?? (pool[threats.length] = { P: new Float32Array(HORIZON * 4) });
    // (the player's turn rate, smoothed: where a car up on the sidewalk is going round to)
    if (pl) {
      let d = this._ph == null ? 0 : pl.heading - this._ph;
      d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
      this._ph = pl.heading;
      this._pw = (this._pw ?? 0) + ((dt > 0 ? d / dt : 0) - (this._pw ?? 0)) * Math.min(1, dt * 8);
    }
    for (const c of refs.traffic?.cars ?? []) {
      const k = c.knock;
      if (!k || Math.hypot(k.vx, k.vz) < 0.8) continue;
      threats.push(this.threat(take(), k.x, k.z, c.model?.root?.position?.y ?? null, k.vx, k.vz, k.yaw, 0, c.half ?? 2.4, (c.model?.width ?? 2.2) / 2));
    }
    // (out on a crosswalk, the traffic's cars too: one that's late braking, one that ignores the lights)
    if (this.inRoad.length) for (const c of refs.traffic?.cars ?? []) {
      if (c.knock || !c.path || !(c.speed > 3) || !c.model?.root?.visible) continue;
      const B = c.model.root.position; // (its body: on a bend it sits a little inside its lane line, turned along it: traffic.bodyAt)
      const T = this.threat(take(), B.x, B.z, B.y, c.pos.dx * c.speed, c.pos.dz * c.speed, c.yaw ?? Math.atan2(c.pos.dx, c.pos.dz), 0, c.half ?? 2.4, (c.model.width ?? 2.2) / 2);
      T.roadOnly = true; T.car = c;
      threats.push(T);
    }
    const surf = this.walkways.ctx.surface, low = this.walkways.ctx.lowGrounds;
    const slab = (x, z) => (surf?.heightAt?.(x, z) ?? 0) >= SLAB_H - 0.05 || !!low?.some((f) => f(x, z)); // (up on the sidewalk, or down on a terrace below the street: riverfront-store.js)
    // (the player's car last: whoever another car's sent its way is eased clear of it all the same)
    if (pl?.model && this.onFoot(pl)) {
      const up = slab(pl.pos.x, pl.pos.z); // (in the road it's taken as going straight on: a lane change scares nobody)
      const T = this.threat(take(), pl.pos.x, pl.pos.z, pl.pos.y, pl.vel.x, pl.vel.y, pl.heading, up ? Math.max(-1.2, Math.min(1.2, this._pw)) : 0, (pl.model.length ?? 4.8) / 2, (pl.model.width ?? 2.2) / 2);
      T.up = up;
      threats.push(T);
    }
    if (!threats.length) return;
    let plans = 0; // (a few ways out worked out a step: the rest a step later — a person takes that long to react anyway)
    for (const T of threats) {
      const reach = T.sp * HORIZON * 0.1 + T.hl + T.hw + 2;
      for (const p of T.roadOnly ? this.inRoad : this.walkers) {
        if (T.roadOnly && !p.cross?.go) continue; // (over and back on the sidewalk since the list was made)
        const dx = p.x - T.x, dz = p.z - T.z;
        if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
        if (T.y != null && Math.abs(p.y - T.y) > 1.8) continue; // (up on a stair or a platform, down a stairwell: out of its reach)
        if (this.gap(T, 0, p.x, p.z) < BODY) this.shove(p, T); // (it got to them: off its side, then out of its way as below)
        if (T.sp < 0.3) continue;
        const F = p.state === 'flee' ? p.flee : null;
        if (F && !F.back) { // (off already: they look again now and then, and go another way if this one won't do)
          if ((F.chk -= dt) > 0) continue;
          F.chk = 0.15;
          if (this.clears(T, p.x, p.z, F.ax, F.az, p.v, F.max - F.gone, 0) >= 0.15) continue;
        }
        const j = this.firstHit(T, p.x, p.z, BODY + 0.15);
        if (j < 0) continue;
        // only a car coming up onto the sidewalk where they are (a car changing lanes in the road never is: user, they
        // took one for a car coming at them) — out on a crosswalk, any car — and one of the traffic's on its own way (round
        // its turn), not down the line it points along mid-turn
        if (!p.cross?.go && !T.up && !this.nearSide(T, j, p.x, p.z, slab)) continue;
        if (T.car && !T.car.agile && this.refs.traffic.wayAhead && this.refs.traffic.wayAhead(T.car, T.hl + T.sp * 1.2, T.hw + 0.8, (this._one ??= [null]).fill(p)) == null) continue;
        if (++plans > 6) continue;
        this.evade(p, T, j, 0);
      }
    }
  }
  /** A car's next HORIZON tenths of a second (into T.P: x, z and its heading's sin / cos each), turning at w rad/s. */
  threat(T, x, z, y, vx, vz, yaw, w, hl, hw) {
    const sp = Math.hypot(vx, vz), P = T.P;
    let mv = sp > 0.1 ? Math.atan2(vx, vz) : yaw, h = yaw;
    for (let j = 0; j < HORIZON; j++) {
      P[j * 4] = x; P[j * 4 + 1] = z; P[j * 4 + 2] = Math.sin(h); P[j * 4 + 3] = Math.cos(h);
      x += Math.sin(mv) * sp * 0.1; z += Math.cos(mv) * sp * 0.1; mv += w * 0.1; h += w * 0.1;
    }
    Object.assign(T, { x: P[0], z: P[1], y, sp, hl, hw, roadOnly: false, car: null, up: false });
    return T;
  }
  /** How far (x, z) is outside the car's body at foreseen step j (−: inside it). */
  gap(T, j, x, z) {
    const P = T.P, dx = x - P[j * 4], dz = z - P[j * 4 + 1], fx = P[j * 4 + 2], fz = P[j * 4 + 3];
    const ax = Math.abs(dx * fz - dz * fx) - T.hw, az = Math.abs(dx * fx + dz * fz) - T.hl;
    return ax > 0 || az > 0 ? Math.hypot(Math.max(ax, 0), Math.max(az, 0)) : Math.max(ax, az);
  }
  /** The first foreseen step at which the car comes within m of (x, z); −1: it doesn't. */
  firstHit(T, x, z, m) {
    for (let j = 0; j < HORIZON; j++) if (this.gap(T, j, x, z) < m) return j;
    return -1;
  }
  /**
   * The least room between the car and someone setting off from (x, z) along (ax, az) at v (after r s; at most D m), from
   * the next tenth of a second on (where they are now is past helping: shove's).
   */
  clears(T, x, z, ax, az, v, D, r) {
    let c = Infinity;
    for (let j = 1; j < HORIZON; j++) {
      const s = Math.min(D, v * Math.max(0, j * 0.1 - r));
      c = Math.min(c, this.gap(T, j, x + ax * s, z + az * s) - BODY);
    }
    return c;
  }
  /** Is the car's near side, where it'll pass (x, z) at step j, up on the sidewalk? */
  nearSide(T, j, x, z, slab) {
    const P = T.P, cx = P[j * 4], cz = P[j * 4 + 1], fx = P[j * 4 + 2], fz = P[j * 4 + 3], dx = x - cx, dz = z - cz;
    const lz = Math.max(-T.hl, Math.min(T.hl, dx * fx + dz * fz)), s = dx * fz - dz * fx >= 0 ? T.hw : -T.hw;
    return slab(cx + fx * lz + fz * s, cz + fz * lz - fx * s);
  }
  /**
   * Out of the car's way: every way round (each as far as it's clear to go — the sidewalk, never the road; out on a
   * crosswalk anywhere off the posts), at a step, a sprint or a leap (from `tier`): the gentlest that clears it with room
   * to spare, else whatever clears it most. Out on a crosswalk: the kerb's a draw, and on over.
   */
  evade(p, T, j, tier) {
    const ctx = this.walkways.ctx, crossing = !!p.cross?.go, E = crossing ? p.cross.E : null, surf = ctx.surface;
    const best = this._eb ?? (this._eb = SPEEDS.map(() => ({ c: -Infinity, s: -Infinity, ax: 0, az: 0, D: 0 })));
    for (const b of best) { b.c = -Infinity; b.s = -Infinity; }
    for (let a = 0; a < 16; a++) {
      const ax = Math.sin((a * Math.PI) / 8), az = Math.cos((a * Math.PI) / 8);
      let D = 0;
      for (let s = 0.5; s < 3.05; s += 0.5) {
        const x = p.x + ax * s, z = p.z + az * s;
        if (crossing ? ctx.world.hits(x, z, 0.25) : !ctx.walkable(x, z, 0.25)) break;
        D = s;
      }
      if (!D) continue;
      const kerb = crossing && (surf?.heightAt?.(p.x + ax * D, p.z + az * D) ?? 0) >= SLAB_H - 0.05;
      const bonus = crossing ? (kerb ? 0.5 : 0) + (ax * E.ox + az * E.oz > 0.7 ? 0.15 : 0) : 0;
      for (let k = tier; k < SPEEDS.length; k++) {
        const c = this.clears(T, p.x, p.z, ax, az, SPEEDS[k][0], D, SPEEDS[k][1]), b = best[k];
        if (c + bonus > b.s) Object.assign(b, { c, s: c + bonus, ax, az, D });
      }
    }
    // (the gentlest that clears it with room; none: the best try, a harder one only if it's clearly better — and nobody
    // leaps from a car at a crawl)
    const top = T.sp < 2.5 ? SPEEDS.length - 1 : SPEEDS.length;
    let k = -1;
    for (let q = tier; q < top && k < 0; q++) if (best[q].c >= 0.3) k = q;
    if (k < 0) { k = Math.min(tier, top - 1); for (let q = k + 1; q < top; q++) if (best[q].c > best[k].c + 0.1) k = q; }
    const b = best[k];
    if (b.c === -Infinity) { // (nowhere to go at all: they stand their ground)
      if (!crossing && p.state !== 'flee') p.resume = { state: p.state, x: p.x, z: p.z };
      p.state = 'flee'; p.flee = { ax: 0, az: 0, t: 0.8, back: false, max: 0, gone: 0, chk: 0.15, dive: -1, cross: crossing, fwd: 0 }; p.v = 0;
      return;
    }
    if (!crossing && p.state !== 'flee') p.resume = { state: p.state, x: p.x, z: p.z };
    p.state = 'flee';
    p.flee = {
      ax: b.ax, az: b.az, t: Math.max(0.7, j * 0.1 + 0.6), back: false, max: b.D, gone: 0, chk: 0.15,
      dive: k === SPEEDS.length - 1 ? 0 : -1, cross: crossing,
      fwd: crossing ? (b.ax * E.ox + b.az * E.oz > 0.5 ? 1 : b.ax * E.ox + b.az * E.oz < -0.5 ? -1 : 0) : 0,
    };
    p.v = SPEEDS[k][0];
    p.amp = 1;
  }
  /** The car's got to them (it turned into them, came off a knock, they walked into it): eased off its nearest side. */
  shove(p, T) {
    const P = T.P, fx = P[2], fz = P[3], dx = p.x - P[0], dz = p.z - P[1], lx = dx * fz - dz * fx, lz = dx * fx + dz * fz;
    const side = T.hw + BODY + 0.02 - Math.abs(lx), end = T.hl + BODY + 0.02 - Math.abs(lz);
    // (off a side — off an end only when it's much the nearer: a step of a few centimetres a frame, never across it)
    if (side <= end + 0.4) { const s = lx >= 0 ? side : -side; p.x += fz * s; p.z -= fx * s; }
    else { const s = lz >= 0 ? end : -end; p.x += fx * s; p.z += fz * s; }
  }
  fleeStep(p, dt) {
    const F = p.flee, ctx = this.walkways.ctx;
    if (!F.back) {
      F.t -= dt;
      let v = p.v;
      const leap = F.dive >= 0 && F.dive + dt < 0.35;
      if (F.dive >= 0) { // a leap clear: off the ground for 0.35 s, legs flung apart, leaning into it; down, a stumbling step or two
        const d = (F.dive += dt);
        v = d < 0.35 ? p.v : Math.max(0, p.v * (1 - (d - 0.35) / 0.3));
        p.hop = d < 0.35 ? 0.32 * Math.sin((Math.PI * d) / 0.35) : 0;
        p.lean = d < 0.35 ? 0.32 * Math.min(1, d / 0.1) : Math.max(0, 0.32 - (d - 0.35) * 0.8);
        p.amp = 1;
        F.t = Math.max(F.t, 0.75 - d); // (not off again till they've their feet under them)
      } else p.lean = (p.lean ?? 0) + ((v > 3 ? 0.18 : v > 1 ? 0.06 : 0) - (p.lean ?? 0)) * Math.min(1, dt * 8); // (into the sprint)
      const ds = Math.min(v * dt, Math.max(0, F.max - F.gone)), nx = p.x + F.ax * ds, nz = p.z + F.az * ds;
      if (F.cross ? !ctx.world.hits(nx, nz, 0.25) : ctx.walkable(nx, nz, 0.25)) { p.x = nx; p.z = nz; F.gone += ds; }
      if (F.ax || F.az) p.yaw = turn(p.yaw, Math.atan2(F.ax, F.az), dt * (F.dive >= 0 ? 14 : 9));
      if (leap) { p.phase = GAIT_APART; p.sl = STRIDE_MAX; } else gaitStep(p, ds, dt); // (mid-leap: legs flung apart, no stride)
      p.y = groundAt(p.x, p.z) + (ctx.surface?.heightAt?.(p.x, p.z) ?? 0) + (p.hop ?? 0);
      if (F.t <= 0) {
        p.lean = 0; p.hop = 0;
        if (F.cross) { this.crossResume(p); return; } // (out on a crosswalk: then on over, or back to the kerb)
        F.back = true; p.v = 1.1;
      }
      return;
    }
    if (!p.run) { // (a rider: back to their spot, then as they were — waiting, or on their way)
      const H = p.resume, dx = H.x - p.x, dz = H.z - p.z, d = Math.hypot(dx, dz);
      if (d < 0.15) { p.state = H.state === 'flee' ? 'wait' : H.state; p.flee = null; p.from = null; return; }
      const ds = Math.min(d, 1.2 * dt);
      p.x += (dx / d) * ds; p.z += (dz / d) * ds;
      p.yaw = turn(p.yaw, Math.atan2(dx, dz), dt * 5);
      gaitStep(p, ds, dt);
      p.y = groundAt(p.x, p.z) + (this.walkways.ctx.surface?.heightAt?.(p.x, p.z) ?? 0);
      return;
    }
    // back to where they were on the walk line, then on their way — or, the car standing there now, to the nearest spot on
    // the line clear of it, and on away from it
    const R = p.run;
    if (!F.home) {
      F.home = { i: p.i, lane: p.lane };
      const car = this.car, pt = this._rp ?? (this._rp = {});
      if (car && this.carOn(this.runPoint(R, p.i, p.lane, pt).x, pt.z, 0, 0.5)) {
        let found = null;
        for (const di of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
          const i = R.closed ? (((p.i + di) % R.n) + R.n) % R.n : p.i + di;
          if (i < 0 || i > R.n - 1) continue;
          const k = ((Math.round(i) % R.n) + R.n) % R.n;
          for (const L of LANES) if ((R.mask[k] & (1 << this.laneIndex(L))) && !this.carOn(this.runPoint(R, i, L, pt).x, pt.z, 0, 0.5)) { if (!found || Math.abs(L - p.lane) < Math.abs(found.lane - p.lane)) found = { i, lane: L, di }; }
          if (found) break;
        }
        if (!found) { p.state = 'idle'; p.t = 0.6; p.flee = null; p.faceYaw = null; return; }
        F.home = found;
        if (found.di) { const ax = (car.x - pt.x) * R.tx[Math.round(found.i) % R.n] + (car.z - pt.z) * R.tz[Math.round(found.i) % R.n]; p.dir = ax > 0 ? -1 : 1; }
      }
    }
    const pt = this.runPoint(R, F.home.i, F.home.lane, this._rp ?? (this._rp = {}));
    const dx = pt.x - p.x, dz = pt.z - p.z, d = Math.hypot(dx, dz);
    if (d < 0.15) { p.i = F.home.i; p.lane = p.laneT = F.home.lane; p.state = 'walk'; p.flee = null; this.place(p); return; }
    const ds = Math.min(d, 1.2 * dt);
    p.x += (dx / d) * ds; p.z += (dz / d) * ds;
    p.yaw = turn(p.yaw, Math.atan2(dx, dz), dt * 5);
    gaitStep(p, ds, dt);
    p.amp = Math.min(1, p.amp + dt * 3);
    p.y = groundAt(p.x, p.z) + (this.walkways.ctx.surface?.heightAt?.(p.x, p.z) ?? 0);
  }
  /** A spot on a walk line: at (fractional) sample i, out by lane (into out: x, z). */
  runPoint(R, i, lane, out) {
    const n = R.n, f = Math.floor(i), t = i - f, a = ((f % n) + n) % n, b = R.closed ? (a + 1) % n : Math.min(n - 1, a + 1);
    out.x = R.x[a] + (R.x[b] - R.x[a]) * t + (R.nx[a] + (R.nx[b] - R.nx[a]) * t) * lane;
    out.z = R.z[a] + (R.z[b] - R.z[a]) * t + (R.nz[a] + (R.nz[b] - R.nz[a]) * t) * lane;
    return out;
  }
  /** Is (x, z) within m of the player's car where it'll be in t s (this.car: this step's)? */
  carOn(x, z, t, m) {
    const c = this.car;
    if (!c) return false;
    const dx = x - c.x - c.vx * t, dz = z - c.z - c.vz * t;
    return Math.abs(dx * c.fz - dz * c.fx) < c.hw + m && Math.abs(dx * c.fx + dz * c.fz) < c.hl + m;
  }

  // --- off the walk lines: waiting, and going somewhere ----------------------------------------------------------------
  /** Waiting (at a stop): standing, now and then shifting a step on the spot, facing `faceYaw`. */
  waitStep(p, dt) {
    p.amp = Math.max(0, p.amp - dt * 3);
    if (p.faceYaw != null) p.yaw = turn(p.yaw, p.faceYaw, dt * 2);
    if ((p.t -= dt) > 0) return;
    p.t = 4 + this.rng() * 8;
    const a = this.rng() * Math.PI * 2, d = 0.15 + this.rng() * 0.2, x = p.spot.x + Math.sin(a) * d, z = p.spot.z + Math.cos(a) * d;
    if (this.walkways.ctx.walkable(x, z, 0.25)) { p.path = [{ x, z }]; p.then = 'wait'; p.state = 'path'; p.pi = 0; p.v = 0.5; p.from = null; }
  }
  /** Going somewhere: along `path` [{ x, z, y? }…] (a y given: that height — a stair's — eased to between points), then `then`. */
  sendOff(p, path, then, speed = null) {
    p.path = path; p.pi = 0; p.then = then; p.state = 'path'; p.from = null;
    if (speed) p.v = speed; else p.v = p.speed;
  }
  pathStep(p, dt) {
    const T = p.path[p.pi];
    if (!p.from) p.from = { x: p.x, z: p.z, y: p.y, d: Math.hypot(T.x - p.x, T.z - p.z) || 1e-3 };
    const dx = T.x - p.x, dz = T.z - p.z, d = Math.hypot(dx, dz), ds = Math.min(d, p.v * dt);
    if (d > 1e-4) { p.x += (dx / d) * ds; p.z += (dz / d) * ds; p.yaw = turn(p.yaw, Math.atan2(dx, dz), dt * 6); }
    const f = Math.max(0, Math.min(1, 1 - (d - ds) / p.from.d));
    p.y = T.y != null && p.from.y != null ? p.from.y + (T.y - p.from.y) * f : groundAt(p.x, p.z) + (this.walkways.ctx.surface?.heightAt?.(p.x, p.z) ?? 0);
    gaitStep(p, ds, dt); // (a slow shuffle: its own short stride)
    p.amp = Math.min(1, p.amp + dt * 3);
    if (d - ds > 0.05) return;
    p.from = { x: p.x, z: p.z, y: T.y ?? p.y, d: 0 };
    if (++p.pi < p.path.length) { const N = p.path[p.pi]; p.from.d = Math.hypot(N.x - p.x, N.z - p.z) || 1e-3; return; }
    const then = p.then;
    p.path = null; p.then = null;
    if (then === 'despawn') { p.gone = true; return; }
    if (then === 'wait') { p.state = 'wait'; p.t = 3 + this.rng() * 6; return; }
    if (then === 'join') { this.join(p); return; }
    if (typeof then === 'function') then(p);
  }
  /** Back onto the nearest walk line (a free lane there), and on their way like everyone else; nowhere near one: gone. */
  join(p) {
    const W = this.walkways, cand = [];
    for (let i = Math.floor((p.x - 12) / CELL); i <= Math.floor((p.x + 12) / CELL); i++) for (let j = Math.floor((p.z - 12) / CELL); j <= Math.floor((p.z + 12) / CELL); j++) {
      const c = W.cells.get(KEY(i, j));
      if (!c) continue;
      for (let q = 0; q < c.refs.length; q += 2) {
        const R = c.refs[q], k = c.refs[q + 1], d = Math.hypot(R.x[k] - p.x, R.z[k] - p.z);
        if (d < 12 && R.mask[k]) cand.push([d, R, k]);
      }
    }
    // (the nearest they can walk to along the sidewalk — never one over the road — else the nearest)
    cand.sort((a, b) => a[0] - b[0]);
    let best = cand.length ? [cand[0][1], cand[0][2]] : null;
    for (let t = 0; t < Math.min(4, cand.length); t++) { const [, R, k] = cand[t]; if (this.clearLine(p.x, p.z, R.x[k], R.z[k])) { best = [R, k]; break; } }
    p.transit = null;
    if (!best) { p.gone = true; return; }
    const [R, k] = best, l = (p.x - R.x[k]) * R.nx[k] + (p.z - R.z[k]) * R.nz[k];
    Object.assign(p, { run: R, i: k, dir: this.rng() < 0.5 ? 1 : -1, state: 'walk', v: p.speed * 0.6 });
    p.lane = p.laneT = this.freeLane(R, k, l, 1);
    const ox = p.x, oz = p.z;
    this.place(p);
    p.x = ox; p.z = oz; // (eased onto the lane by the walk itself: no jump)
    p.state = 'path'; p.path = [{ x: R.x[k] + R.nx[k] * p.lane, z: R.z[k] + R.nz[k] * p.lane }]; p.pi = 0; p.from = null; p.then = (q) => { q.state = 'walk'; this.place(q); };
  }
  /** A walker on the walk lines near (x, z) — someone to send to a stop or a station — or null. */
  nearbyWalker(x, z, r) {
    let best = null, bd = r;
    for (const p of this.walkers) {
      if (p.state !== 'walk' || p.transit || !p.run) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd && this.clearLine(p.x, p.z, x, z)) { bd = d; best = p; }
    }
    return best;
  }
  /** Sidewalk all the way from (ax, az) to (bx, bz)? (Nobody's sent across a road to get somewhere.) */
  clearLine(ax, az, bx, bz) {
    const ctx = this.walkways.ctx, d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / 1.5));
    for (let k = 1; k < n; k++) { const t = k / n; if (!ctx.walkable(ax + (bx - ax) * t, az + (bz - az) * t, 0.2)) return false; }
    return true;
  }

  // --- crossing the street (crosswalks.js) -----------------------------------------------------------------------------
  /** Does this crossing walk now — its road's traffic held at red while the cross street has the green — with time to get over? */
  walkOpen(C, S) {
    const other = C.axis === 'NS' ? 'EW' : 'NS';
    if (S.state(other) !== 'G' || S.state(C.axis) !== 'R') return false;
    // (the WALK: long enough into the green to get over before the road's own green, at their crossing pace)
    C.goT ??= Math.max(1.5, 11 - C.len / this.crossPace(C));
    return S.t < C.goT;
  }
  // (one pace for everyone on a crossing — nobody walks through the one in front — brisker the wider it is)
  crossPace(C) { return Math.max(1.3, Math.min(2.0, C.len / 7.5)); }
  /** A walker going by a crossing's kerb (ends H): now and then they turn off to cross — over now on the WALK, else to wait. */
  crossWant(p, H) {
    if (p.transit || this.time - p.crossedAt < 10) return false;
    const S = this.refs.traffic?.signals;
    if (!S) return false;
    for (const E of H) {
      const C = E.crossing;
      if (C === p.lastCross || !E.other.runs.length || this.rng() > CROSS_P) continue; // (the far side's walk lines not built: not over there)
      if (this.walkOpen(C, S) && S.t < C.goT - 1) {
        if (!this.clearLine(p.x, p.z, E.kx - E.ox * 0.4, E.kz - E.oz * 0.4)) continue;
        p.run = null; p.cross = { E, slot: null, go: false, goT: null };
        this.crossGo(p);
        return true;
      }
      if (E.waiters.length >= this.B.group) continue;
      let slot = null, bv = Infinity;
      for (const q of E.slots) { if (q.taken) continue; const v = Math.hypot(q.x - p.x, q.z - p.z) + q.row * 0.9; if (v < bv) { bv = v; slot = q; } }
      if (!slot || !this.clearLine(p.x, p.z, slot.x, slot.z)) continue;
      p.run = null; p.cross = { E, slot, go: false, goT: null };
      slot.taken = p; E.waiters.push(p); this.crossActive.add(E);
      this.sendOff(p, [{ x: slot.x, z: slot.z }], (q) => { q.state = 'crosswait'; q.faceYaw = E.face + (this.rng() - 0.5) * 0.5; });
      return true;
    }
    return false;
  }
  /**
   * The groups at the kerbs (every census tick): a busy corner at a busy hour has a crowd waiting for the light, more than
   * the few going by would gather — so, as at the bus stops, the rest turn up out of sight (never where they'd be seen
   * arriving): up to ~80% of `group` where the flow's heaviest, none in the small hours.
   */
  crossFill(c, first) {
    const S = this.refs.traffic?.signals;
    if (!S) return;
    const R2 = this.B.radius * this.B.radius, h = this.hour, cap = this.stats.target + 8;
    let n = first ? 40 : 2;
    for (const C of this.walkways.cross.list) {
      if ((C.x - c.x) ** 2 + (C.z - c.z) ** 2 > R2 || this.walkOpen(C, S)) continue; // (on the WALK they'd be going, not waiting)
      for (const E of C.ends) {
        if (!E.w || !E.other.runs.length) continue;
        let d = E.w[4] * BASE.transit * curve(CURVES.transit, h);
        for (let z = 0; z < 4; z++) d += E.w[z] * BASE[ZONES[z]] * curve(CURVES[ZONES[z]], h);
        const want = Math.min(E.slots.length, Math.round(this.B.group * 0.8 * Math.min(1, d / 0.22) - 0.3));
        while (E.waiters.length < want && n > 0 && this.walkers.length < cap) {
          let slot = null;
          for (const q of E.slots) if (!q.taken && (!slot || q.row < slot.row)) slot = q;
          const y = groundAt(slot.x, slot.z) + (this.walkways.ctx.surface?.heightAt?.(slot.x, slot.z) ?? 0);
          if (!first && this.noticed(slot.x, y, slot.z)) break;
          const p = this.addFree(slot.x, y, slot.z, E.face, E.w, 'crosswait');
          p.cross = { E, slot, go: false, goT: null };
          p.faceYaw = E.face + (this.rng() - 0.5) * 0.5;
          p.yaw = p.faceYaw;
          slot.taken = p; E.waiters.push(p); this.crossActive.add(E);
          n--;
        }
      }
    }
  }
  /** Waiting at the kerb, facing over: when the way's open, off they go a beat apart, the front row first. */
  crossWaitStep(p, dt) {
    const X = p.cross;
    p.amp = Math.max(0, p.amp - dt * 3);
    if (p.faceYaw != null) p.yaw = turn(p.yaw, p.faceYaw, dt * 2.5);
    if (!X.E.go) { X.goT = null; return; }
    if (X.goT == null) { // (row by row, the middle of each row a beat behind its ends: a loose zig-zag, not a wall)
      const S = X.slot, C = X.E.crossing, mid = S && Math.abs((S.x - X.E.kx) * C.rx + (S.z - X.E.kz) * C.rz) < 0.7;
      X.goT = 0.2 + (S?.row ?? 0) * 0.55 + (mid ? 0.3 : 0) + this.rng() * 0.2;
    }
    if ((X.goT -= dt) <= 0) this.crossGo(p);
  }
  /**
   * Per frame: which waiting groups may go; who's out on a crosswalk (for the traffic), hurrying them once it's turned,
   * and round a car pulled up across their way since they set off.
   */
  crossings(dt) {
    const S = this.refs.traffic?.signals;
    for (const E of this.crossActive) {
      if (!E.waiters.length) { E.go = false; this.crossActive.delete(E); continue; }
      // (the WALK, and nothing still coming through the box: one that ran the amber)
      E.go = !!S && this.walkOpen(E.crossing, S) && (E.go || this.boxClear(E.crossing));
    }
    this.inRoad.length = 0;
    let waiting = 0;
    for (const p of this.walkers) {
      if (!p.cross) continue;
      if (!p.cross.go) { waiting++; continue; }
      this.inRoad.push(p);
      if (p.state === 'path' && (p.cross.chk = (p.cross.chk ?? this.rng() * 0.3) - dt) <= 0) { p.cross.chk = 0.3; this.crossRound(p); }
      if (S && p.state === 'path') { // (the light's turned: a brisk walk; the road's green: a run)
        const C = p.cross.E.crossing, other = C.axis === 'NS' ? 'EW' : 'NS';
        if (S.state(C.axis) === 'G') p.v = Math.max(p.v, 2.4);
        else if (S.state(other) !== 'G') p.v = Math.max(p.v, 1.85);
      }
    }
    this.stats.crossing = this.inRoad.length;
    this.stats.waitingToCross = waiting;
  }
  /** Nothing moving through crossing C's stretch of road (the traffic, the player)? */
  boxClear(C) {
    const hx = C.len / 2 + 1.5, inBox = (x, z, hr) => {
      const dx = x - C.x, dz = z - C.z;
      return Math.abs(dx * C.rx + dz * C.rz) < hr && Math.abs(-dx * C.rz + dz * C.rx) < hx;
    };
    for (const c of this.refs.traffic?.cars ?? []) if (c.path && c.speed > 1 && c.model?.root?.visible && inBox(c.pos.x, c.pos.z, 5)) return false;
    const pl = this.refs.player, v = Math.hypot(pl.vel?.x ?? 0, pl.vel?.y ?? 0);
    return !(v > 1.5 && inBox(pl.pos.x, pl.pos.z, 5 + v * 1.2));
  }
  /**
   * Off over the road: from the kerb to the far side, then back on the walk lines. A group goes over as it stood — each
   * in their place across it, kept to their right (a 1.5 m band: the other way's group passes on the other side) — on a
   * line clear of the posts (an 'L' column at the kerb, a light pole); none clear on the right: the left.
   */
  crossGo(p) {
    const X = p.cross, E = X.E, F = E.other, C = E.crossing;
    const from = X.slot ?? p, us = Math.max(-1.1, Math.min(1.1, (from.x - E.kx) * C.rx + (from.z - E.kz) * C.rz));
    if (X.slot) { X.slot.taken = null; X.slot = null; }
    const i = E.waiters.indexOf(p);
    if (i >= 0) E.waiters.splice(i, 1);
    // (their right going over: (−oz, ox); their place across the group, measured that way, kept in order in the band)
    const right = -E.oz * C.rx + E.ox * C.rz >= 0 ? 1 : -1, u0 = 0.15 + ((right * us + 1.1) / 2.2) * 1.5 + (this.rng() - 0.5) * 0.16;
    const world = this.walkways.ctx.world, free = (P, Q) => {
      const n = Math.max(1, Math.ceil(Math.hypot(Q.x - P.x, Q.z - P.z) / 0.5));
      for (let k = 1; k <= n; k++) if (world.hits(P.x + ((Q.x - P.x) * k) / n, P.z + ((Q.z - P.z) * k) / n, 0.25)) return false;
      return true;
    };
    let a = null, b = null;
    for (const u of [u0, u0 + 0.45, u0 - 0.45, 0.9, 1.5, 0.3, -0.6, -1.2].map((v) => v * right)) {
      const ta = { x: E.kx + C.rx * u - E.ox * 0.35, z: E.kz + C.rz * u - E.oz * 0.35 }, tb = { x: F.kx + C.rx * u - F.ox * 1.1, z: F.kz + C.rz * u - F.oz * 1.1 };
      if (free(p, ta) && free(ta, tb)) { a = ta; b = tb; X.u = u; break; }
    }
    if (!a) { X.u = u0 * right; a = { x: E.kx + C.rx * X.u - E.ox * 0.35, z: E.kz + C.rz * X.u - E.oz * 0.35 }; b = { x: F.kx + C.rx * X.u - F.ox * 1.1, z: F.kz + C.rz * X.u - F.oz * 1.1 }; }
    X.go = true;
    this.sendOff(p, this.crossLine([a, b]), (q) => this.crossDone(q), this.crossPace(C) * (0.97 + this.rng() * 0.06));
  }
  /** A car stopped across the next couple of metres of their way over (it pulled up after they set off): a new way, round it. */
  crossRound(p) {
    const T = p.path?.[p.pi], end = p.path?.[p.path.length - 1];
    if (!T) return;
    const dx = T.x - p.x, dz = T.z - p.z, d = Math.hypot(dx, dz);
    if (d < 0.05) return;
    const n = Math.ceil(Math.min(d, 2.5) / 0.25), ux = dx / d, uz = dz / d, cars = [];
    const pl = this.refs.player;
    if (pl?.model && Math.hypot(pl.vel?.x ?? 0, pl.vel?.y ?? 0) < 1) cars.push([pl.pos.x, pl.pos.z, Math.sin(pl.heading), Math.cos(pl.heading), (pl.model.length ?? 4.8) / 2, (pl.model.width ?? 2.2) / 2]);
    for (const c of this.refs.traffic?.cars ?? []) {
      if (!c.path || c.speed >= 1 || !c.model?.root?.visible || Math.abs(c.pos.x - p.x) > 12 || Math.abs(c.pos.z - p.z) > 12) continue;
      cars.push([c.pos.x, c.pos.z, c.pos.dx, c.pos.dz, c.half ?? 2.4, (c.model.width ?? 2.2) / 2]);
    }
    for (const [cx, cz, fx, fz, hl, hw] of cars) {
      for (let k = 1; k <= n; k++) {
        const x = p.x + ux * 0.25 * k - cx, z = p.z + uz * 0.25 * k - cz;
        if (Math.abs(x * fx + z * fz) < hl + 0.35 && Math.abs(x * fz - z * fx) < hw + 0.35) {
          this.sendOff(p, this.crossLine([{ x: p.x, z: p.z }, end]), p.then, p.v);
          return;
        }
      }
    }
  }
  crossDone(q) {
    q.lastCross = q.cross.E.crossing; q.crossedAt = this.time; q.cross = null;
    this.join(q);
  }
  /**
   * A way over (control points [a, …, b]) as path points with their heights: round any car standing across it (the
   * player's, one left in the box), a point every ~3 m and either side of each step (the kerbs, a median) so a stair's
   * worth of y is eased over half a metre, not snapped.
   */
  crossLine(ctl) {
    const ctx = this.walkways.ctx, hAt = (x, z) => groundAt(x, z) + (ctx.surface?.heightAt?.(x, z) ?? 0);
    const a = ctl[0], b = ctl[ctl.length - 1];
    if (ctl.length === 2) ctl = [a, ...this.detour(a, b), b];
    const S = [];
    for (let k = 0; k + 1 < ctl.length; k++) {
      const P = ctl[k], Q = ctl[k + 1], n = Math.max(1, Math.ceil(Math.hypot(Q.x - P.x, Q.z - P.z) / 0.5));
      for (let j = k ? 1 : 0; j <= n; j++) { const x = P.x + ((Q.x - P.x) * j) / n, z = P.z + ((Q.z - P.z) * j) / n; S.push({ x, z, y: hAt(x, z), ctl: j === n }); }
    }
    const out = [S[0]];
    let since = 0;
    for (let k = 1; k < S.length; k++) {
      since += Math.hypot(S[k].x - S[k - 1].x, S[k].z - S[k - 1].z);
      if (Math.abs(S[k].y - S[k - 1].y) > 0.06 && out[out.length - 1] !== S[k - 1]) out.push(S[k - 1]);
      if (Math.abs(S[k].y - S[k - 1].y) > 0.06 || since >= 3 || S[k].ctl || k === S.length - 1) { out.push(S[k]); since = 0; }
    }
    return out.map(({ x, z, y }) => ({ x, z, y }));
  }
  /** Round whatever car is standing across the line a → b (the player's, the traffic's): two points past its nearer side. */
  detour(a, b) {
    const L = Math.hypot(b.x - a.x, b.z - a.z) || 1, ux = (b.x - a.x) / L, uz = (b.z - a.z) / L, vx = -uz, vz = ux;
    let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity, hit = false;
    const box = (x, z, yaw, hl, hw) => {
      const mx = x - (a.x + b.x) / 2, mz = z - (a.z + b.z) / 2;
      if (mx * mx + mz * mz > (L / 2 + hl + 2) ** 2) return;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      let q0 = Infinity, q1 = -Infinity, w0 = Infinity, w1 = -Infinity;
      for (const [l, w] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const cx = x + fx * l * (hl + 0.6) + fz * w * (hw + 0.6), cz = z + fz * l * (hl + 0.6) - fx * w * (hw + 0.6);
        const s = (cx - a.x) * ux + (cz - a.z) * uz, t = (cx - a.x) * vx + (cz - a.z) * vz;
        q0 = Math.min(q0, s); q1 = Math.max(q1, s); w0 = Math.min(w0, t); w1 = Math.max(w1, t);
      }
      if (w0 > 0 || w1 < 0 || q1 < 0 || q0 > L) return; // (clear of the line)
      hit = true; s0 = Math.min(s0, q0); s1 = Math.max(s1, q1); t0 = Math.min(t0, w0); t1 = Math.max(t1, w1);
    };
    const pl = this.refs.player;
    if (pl?.model && Math.hypot(pl.vel?.x ?? 0, pl.vel?.y ?? 0) < 1) box(pl.pos.x, pl.pos.z, pl.heading, (pl.model.length ?? 4.8) / 2, (pl.model.width ?? 2.2) / 2);
    for (const c of this.refs.traffic?.cars ?? []) if (c.path && c.speed < 1 && c.model?.root?.visible) box(c.model.root.position.x, c.model.root.position.z, c.yaw ?? Math.atan2(c.pos.dx, c.pos.dz), c.half ?? 2.4, (c.model.width ?? 2.2) / 2);
    if (!hit) return [];
    const t = -t0 < t1 ? t0 - 0.1 : t1 + 0.1, sa = Math.max(0.3, s0), sb = Math.min(L - 0.3, s1);
    return [{ x: a.x + ux * sa + vx * t, z: a.z + uz * sa + vz * t }, { x: a.x + ux * sb + vx * t, z: a.z + uz * sb + vz * t }];
  }
  /** After running from a car on the crosswalk: on over if they're over halfway (or ran that way, or are nearly over), else back to wait. */
  crossResume(p) {
    const X = p.cross, E = X.E, F = E.other, C = E.crossing, fwd = p.flee.fwd;
    p.flee = null;
    const over = ((p.x - E.kx) * E.ox + (p.z - E.kz) * E.oz) / C.len;
    const here = { x: p.x, z: p.z }, u = X.u ?? 0;
    if (fwd > 0 || (fwd === 0 && over > 0.5) || over > 0.7) { // (nearly over: never all the way back)
      const b = { x: F.kx + C.rx * u - F.ox * 1.1, z: F.kz + C.rz * u - F.oz * 1.1 };
      this.sendOff(p, this.crossLine([here, b]), (q) => this.crossDone(q), Math.max(1.8, this.crossPace(C)));
      return;
    }
    const a = { x: E.kx + C.rx * u - E.ox * 0.6, z: E.kz + C.rz * u - E.oz * 0.6 };
    this.sendOff(p, this.crossLine([here, a]), (q) => {
      q.cross.go = false;
      const slot = E.waiters.length < this.B.group ? E.slots.find((s) => !s.taken) : null;
      if (!slot) { q.cross = null; q.crossedAt = this.time; this.join(q); return; }
      slot.taken = q; q.cross.slot = slot; q.cross.goT = null; E.waiters.push(q); this.crossActive.add(E);
      this.sendOff(q, [{ x: slot.x, z: slot.z }], (r) => { r.state = 'crosswait'; r.faceYaw = E.face; });
    }, 1.8);
  }

  // --- transit: bus stops, subway stairwells ---------------------------------------------------------------------------
  transitSetup() {
    const ctx = this.walkways.ctx;
    // a stop's queue spots: along the kerb where a bus's front door comes to rest (~4.7 m past the sign: traffic.js
    // stops a bus with its middle there), 1.3–1.9 m in from the kerb, facing the street
    this.stops = (ctx.busStops ?? []).map((s) => {
      const rx = -s.dz, rz = s.dx, spots = [];
      for (let j = 0; j < 6; j++) {
        const a = 2.0 + j * 0.95, l = 0.55 + (j % 2) * 0.55, x = s.x + s.dx * a + rx * l, z = s.z + s.dz * a + rz * l;
        if (ctx.walkable(x, z, 0.3)) spots.push({ x, z, taken: null });
      }
      return { x: s.x, z: s.z, dx: s.dx, dz: s.dz, rx, rz, key: `${s.edge}|${s.dir}`, spots, waiting: [], ev: null, t: Math.random() * 2, face: Math.atan2(-rx * 0.8 - s.dx * 0.6, -rz * 0.8 - s.dz * 0.6) };
    }).filter((s) => s.spots.length >= 2);
    // a stairwell: its mouth at a = −3.7 (the open end), twelve steps of 0.28 m down to the landing at a ≈ 2.3, the doorway
    // at a = 3.5 (props.js subwayEntrance: 7.4 m × 2.5 m); riders keep right going down and coming up
    this.entrances = (ctx.map.subway ?? []).map((s) => {
      const ux = s.ux, uz = s.uz, rx = -uz, rz = ux, at = (a, l, y) => { const x = s.x + ux * a + rx * l, z = s.z + uz * a + rz * l; return { x, z, y: y == null ? null : groundAt(x, z) + y }; };
      return {
        x: s.x, z: s.z, sx: s.x, sz: s.z, ux, uz,
        down: [at(-5.4, 0.5), at(-3.7, 0.5, SLAB_H), at(2.3, 0.5, SLAB_H - 3.36), at(3.4, 0.3, SLAB_H - 3.35)],
        up: [at(2.3, -0.5, SLAB_H - 3.36), at(-3.7, -0.5, SLAB_H), at(-5.6, -0.5)], door: at(3.4, -0.3, SLAB_H - 3.35),
        tIn: Math.random() * 5, tOut: Math.random() * 5, out: 0,
      };
    });
    // the 'L' stations' stairs (l-stairs.js): up from the sidewalk to wait under the canopy for a train, and down
    const abs = (q) => ({ x: q.x, z: q.z, y: q.y == null ? null : groundAt(q.x, q.z) + q.y });
    this.lStairs = (ctx.lStairs ?? []).map((a) => ({
      x: a.foot.x, z: a.foot.z, foot: a.foot, up: a.up.map(abs), down: a.down.map(abs), platform: abs(a.platform),
      tIn: Math.random() * 5, tOut: Math.random() * 5, out: 0, waiting: [],
    }));
  }
  transit(dt, C) {
    if (!this.stops) this.transitSetup();
    const R = this.B.radius + 10, h = this.hour, tr = curve(CURVES.transit, h), late = h >= 1 && h < 5 ? 0.15 : 1;
    const phone = this.B === BUDGET.phone, maxWait = phone ? 3 : 5, W5 = [0.25, 0.25, 0.25, 0.25, 1, 0];
    for (const st of this.stops) {
      const near = Math.hypot(st.x - C.x, st.z - C.z) < R;
      if (st.ev) { this.busEvent(st, dt); continue; }
      if (!near) { // out of range: the queue drifts off, out of sight
        for (let k = st.waiting.length - 1; k >= 0; k--) { const p = st.waiting[k]; if (!this.noticed(p.x, p.y, p.z)) { p.gone = true; st.waiting.splice(k, 1); this.freeSpot(st, p); } }
        continue;
      }
      // the queue: more at the rush hours, a few at most at night
      const want = Math.min(st.spots.length, Math.round(maxWait * (0.15 + 0.85 * tr) * late));
      if ((st.t -= dt) <= 0) {
        st.t = 1.2 + this.rng() * 1.5;
        const spot = st.spots.find((q) => !q.taken);
        if (st.waiting.length < want && spot) {
          // someone walking by joins the queue; nobody near: one turns up out of sight
          const q = this.nearbyWalker(spot.x, spot.z, 25);
          let p = null;
          if (q) { p = q; p.run = null; this.sendOff(p, [{ x: spot.x, z: spot.z }], 'wait'); }
          else if (!this.noticed(spot.x, groundAt(spot.x, spot.z) + SLAB_H, spot.z)) p = this.addFree(spot.x, groundAt(spot.x, spot.z) + SLAB_H, spot.z, st.face, W5);
          if (p) { p.transit = st; p.spot = spot; p.faceYaw = st.face; spot.taken = p; st.waiting.push(p); }
        } else if (st.waiting.length > want) { // (fewer wait now: one walks off)
          const p = st.waiting.pop();
          this.freeSpot(st, p);
          this.sendOff(p, [{ x: p.x - st.rx * 0.8, z: p.z - st.rz * 0.8 }], 'join');
        }
      }
      // a bus pulling in to this stop
      for (const car of this.refs.traffic?.cars ?? []) {
        if (!car.bus || !(car.dwell > 0) || car.served !== st.key) continue;
        const r = car.model.root;
        if (Math.hypot(r.position.x - st.x, r.position.z - st.z) > 20) continue;
        // (only a bus in at the kerb: its front door ~3.4 m out from the sign. One stopped out in a further lane gets
        // nobody — they'd be walking across a lane of traffic to it — and its riders wait for the next)
        const yaw = r.rotation.y, hw = (car.model.width ?? 2.6) / 2, fx = r.position.x + Math.cos(yaw) * (-hw - 0.45) + Math.sin(yaw) * 5.06, fz = r.position.z - Math.sin(yaw) * (-hw - 0.45) + Math.cos(yaw) * 5.06;
        if ((fx - st.x) * st.rx + (fz - st.z) * st.rz < -4.8) continue;
        car.passengers ??= 6 + Math.floor(this.rng() * 20);
        const nAlight = Math.min(3, car.passengers, Math.max(1, Math.round((0.5 + tr * 2.5) * late * this.rng())));
        st.ev = { bus: car, t: 0, x: r.position.x, z: r.position.z, boarding: [], started: 0, boarded: 0, nBoard: Math.min(4, st.waiting.length), nAlight, alighted: 0 };
        break;
      }
    }
    // the subway: riders down the stairs (from the sidewalk flow) and up out of them, by the hour
    for (const e of this.entrances) {
      if (Math.hypot(e.x - C.x, e.z - C.z) > R) continue;
      const rate = 0.3 * (0.08 + 0.92 * tr) * late; // riders a second each way at the rush
      if ((e.tOut -= dt) <= 0) {
        e.tOut = -Math.log(1 - this.rng() * 0.999) / rate;
        if (e.out < 4 && !this.downStairs(e)) {
          const p = this.addFree(e.door.x, e.door.y, e.door.z, 0, W5, 'path');
          p.transit = e; e.out++;
          this.sendOff(p, e.up.map((q) => ({ ...q })), (q) => { e.out--; q.transit = null; this.join(q); });
        }
      }
      if ((e.tIn -= dt) <= 0) {
        e.tIn = -Math.log(1 - this.rng() * 0.999) / rate;
        const p = this.nearbyWalker(e.down[0].x, e.down[0].z, 22);
        if (p) { p.run = null; p.transit = e; this.sendOff(p, e.down.map((q) => ({ ...q })), 'despawn'); }
      }
    }
    // the 'L': up the stairs to the platform (they wait under the canopy, and are gone once nobody sees them), and down
    for (const L of this.lStairs) {
      for (let k = L.waiting.length - 1; k >= 0; k--) { const p = L.waiting[k]; if (!this.noticed(p.x, p.y, p.z)) { p.gone = true; L.waiting.splice(k, 1); } }
      if (Math.hypot(L.x - C.x, L.z - C.z) > R) continue;
      const rate = 0.22 * (0.08 + 0.92 * tr) * late;
      if ((L.tOut -= dt) <= 0) {
        L.tOut = -Math.log(1 - this.rng() * 0.999) / rate;
        const pf = L.platform;
        if (L.out < 3 && !this.noticed(pf.x, pf.y, pf.z)) {
          const p = this.addFree(pf.x, pf.y, pf.z, 0, W5, 'path');
          p.transit = L; L.out++;
          this.sendOff(p, L.down.map((q) => ({ ...q })), (q) => { L.out--; q.transit = null; this.join(q); });
        }
      }
      if ((L.tIn -= dt) <= 0) {
        L.tIn = -Math.log(1 - this.rng() * 0.999) / rate;
        const p = L.waiting.length < 6 ? this.nearbyWalker(L.foot.x, L.foot.z, 22) : null;
        if (p) {
          p.run = null; p.transit = L;
          this.sendOff(p, L.up.map((q) => ({ ...q })), (q) => { q.state = 'wait'; q.t = 1e9; q.spot = { x: q.x, z: q.z }; q.faceYaw = null; L.waiting.push(q); });
        }
      }
    }
  }
  freeSpot(st, p) { for (const q of st.spots) if (q.taken === p) q.taken = null; }
  /**
   * Could someone at a stairwell's door (down at its foot) be seen — through its open top? The walls and the street hide
   * it otherwise: the line from the camera to their head has to come down through the opening (props.js subwayEntrance:
   * 7.4 × 2.5 m) to reach them.
   */
  downStairs(e) {
    const d = e.door, cam = this.refs.traffic?.sight?.camera?.position;
    if (!cam || !this.noticed(d.x, d.y, d.z)) return false;
    const top = d.y + 3.35, hy = d.y + 1.6;
    if (cam.y <= top) return false;
    const t = (cam.y - top) / (cam.y - hy), x = cam.x + (d.x - cam.x) * t, z = cam.z + (d.z - cam.z) * t;
    const a = (x - e.sx) * e.ux + (z - e.sz) * e.uz, l = (x - e.sx) * -e.uz + (z - e.sz) * e.ux;
    return a > -4.2 && a < 4.3 && Math.abs(l) < 1.6;
  }
  /** A bus at the stop: riders out of its middle door onto the sidewalk, the queue in at its front door; off it goes. */
  busEvent(st, dt) {
    const E = st.ev, bus = E.bus, r = bus.model.root, yaw = r.rotation.y, c = Math.cos(yaw), s = Math.sin(yaw);
    const at = (lx, lz) => ({ x: r.position.x + c * lx + s * lz, z: r.position.z - s * lx + c * lz }); // (the bus's −x side: the kerb)
    const hw = (bus.model.width ?? 2.6) / 2, front = at(-hw - 0.45, 5.06);
    const gone = !(bus.dwell > 0) || !r.visible || Math.hypot(r.position.x - E.x, r.position.z - E.z) > 1.5 || !this.refs.traffic.cars.includes(bus);
    if (gone) { // pulled away (or gone): whoever's at the door gets on, the rest go back to the queue
      for (const p of E.boarding) { // (only the ones still on their way: each leaves the list as it gets on)
        if (Math.hypot(p.x - front.x, p.z - front.z) < 0.6) { p.gone = true; bus.passengers = (bus.passengers ?? 0) + 1; continue; }
        const spot = st.spots.find((q) => !q.taken);
        if (spot) { spot.taken = p; p.spot = spot; st.waiting.push(p); this.sendOff(p, [{ x: spot.x, z: spot.z }], 'wait'); }
        else { p.transit = null; this.sendOff(p, [{ x: p.x - st.rx * 0.8, z: p.z - st.rz * 0.8 }], 'join'); }
      }
      st.ev = null;
      return;
    }
    E.t += dt;
    // (the bus waits for its riders, as a driver does: on and off, up to 12 s at the stop)
    const busy = E.boarding.length > 0 || (E.started < E.nBoard && st.waiting.length > 0) || E.alighted < E.nAlight;
    if (busy && E.t < 12) bus.dwell = Math.max(bus.dwell, 0.3);
    // on: one after another, the nearest of the queue first
    if (E.started < E.nBoard && E.t > 0.2 + 0.55 * E.started && st.waiting.length) {
      st.waiting.sort((a, b) => Math.hypot(a.x - front.x, a.z - front.z) - Math.hypot(b.x - front.x, b.z - front.z));
      const p = st.waiting.shift();
      this.freeSpot(st, p);
      E.boarding.push(p);
      E.started++;
      this.sendOff(p, [front], (q) => {
        q.gone = true; bus.passengers = (bus.passengers ?? 0) + 1; E.boarded++;
        const i = E.boarding.indexOf(q); if (i >= 0) E.boarding.splice(i, 1); // (on: no longer this stop's to look after — its object goes back to the pool)
      }, Math.max(1.35, p.speed));
    }
    // off: out of the middle door, a step away from the bus, into the sidewalk and on their way
    if (E.alighted < E.nAlight && E.t > 0.35 + 0.7 * E.alighted) {
      const door = at(-hw - 0.05, -0.25), out = at(-hw - 1.2, -0.25 + (this.rng() - 0.5)), on = at(-hw - 3.2, -0.25 + (this.rng() - 0.5) * 3);
      const p = this.addFree(door.x, groundAt(door.x, door.z) + (this.walkways.ctx.surface?.heightAt?.(door.x, door.z) ?? 0), door.z, yaw - Math.PI / 2, [0.25, 0.25, 0.25, 0.25, 1, 0], 'path');
      p.transit = st;
      this.sendOff(p, [out, on], (q) => { q.transit = null; this.join(q); });
      E.alighted++;
      bus.passengers = Math.max(0, (bus.passengers ?? 0) - 1);
    }
  }

  /**
   * The linger spots (ctx.crowdSpots: the wheel queue, the fountain ring, the beer garden …): who stands there by the hour and
   * the season. A few walk over from the nearest walk line, the rest turn up out of sight where they stand; when the hour
   * turns, they walk off back to the walk lines. Called each bookkeeping tick (first: the opening fill, whole at once).
   */
  linger(first) {
    const L = this.lingers, r = this.rng, h = this.hour, late = h >= 0.5 && h < 5.5 ? 0.15 : 1, pl = this.refs?.player?.pos, R = this.B.radius + 15;
    if (!L.length) return;
    for (const sp of L) {
      for (let k = sp.people.length - 1; k >= 0; k--) { const p = sp.people[k]; if (p.gone || p.linger !== sp) sp.people.splice(k, 1); }
      const want = Math.round(sp.cap * curve(sp.curve, h) * (sp.season == null ? 1 : sp.season === this.season ? 1 : 0.12) * late);
      // (far out of the way: they drift off, once nobody sees them go)
      if (pl && Math.hypot(sp.x - pl.x, sp.z - pl.z) > R) {
        for (let k = sp.people.length - 1; k >= 0; k--) { const p = sp.people[k]; if (!this.noticed(p.x, p.y, p.z)) { p.linger = null; p.gone = true; sp.people.splice(k, 1); } }
        continue;
      }
      for (let k = sp.people.length - 1, over = sp.people.length - want; k >= 0 && over > 0; k--) {
        const p = sp.people[k];
        if (p.state === 'flee') continue;
        sp.people.splice(k, 1); p.linger = null; this.sendOff(p, [{ x: p.x, z: p.z }], 'join'); over--; // (back on the walk lines)
      }
      if (sp.people.length >= want) continue;
      if (first) { for (let n = 0; n < 20 && sp.people.length < want; n++) if (!this.lingerOne(sp)) break; }
      else if ((sp.t -= TICK) <= 0) { sp.t = 0.9 + r() * 1.8; this.lingerOne(sp); if (sp.people.length < want && r() < 0.5) this.lingerOne(sp); }
    }
  }
  /** One more at a spot: someone walking near is sent over, or one turns up out of sight at a free place in its ring. */
  lingerOne(sp) {
    const r = this.rng, ctx = this.walkways.ctx;
    for (let tries = 0; tries < 4; tries++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * sp.r, x = sp.x + Math.cos(a) * d, z = sp.z + Math.sin(a) * d;
      if (ctx.walkable && !ctx.walkable(x, z, 0.25)) continue;
      let p = this.nearbyWalker(sp.x, sp.z, 28);
      if (p && !this.clearLine(p.x, p.z, x, z)) p = null;
      if (p) { p.run = null; p.transit = null; this.sendOff(p, [{ x, z }], 'wait'); }
      else { // (one turning up out of sight: never in view)
        const y = groundAt(x, z) + (ctx.surface?.heightAt?.(x, z) ?? 0);
        if (this.noticed(x, y, z)) continue;
        p = this.addFree(x, y, z, sp.yaw ?? 0, sp.w, 'wait');
      }
      p.linger = sp; p.spot = { x, z };
      p.faceYaw = sp.yaw == null ? null : sp.yaw + (r() - 0.5) * 0.6;
      if (p.faceYaw != null && !p.run) p.yaw = p.faceYaw;
      sp.people.push(p);
      return true;
    }
    return false;
  }

  // --- drawn ------------------------------------------------------------------------------------------------------------
  /**
   * Once a frame, after the camera has moved: each cut's instances refilled with its walkers on screen, over a pixel and
   * not behind the buildings — the ones inside shadowR first (the shadow pass draws only those), the ones past animR
   * standing still (temperament −1: the shader leaves them as built).
   */
  cull(camera, view = null) {
    const B = this.B, cam = camera.position, occ = view?.occlusion?.ready ? view.occlusion : null, minAngle = view?.minAngle ?? 0;
    this.minAngle = minAngle || this.minAngle; // (for noticed(), with this frame's view and skyline)
    this._occ = occ;
    this.culled = true;
    this.buildSpent = 0; // (a new frame: the walk lines' build budget starts afresh, see update)
    _fr.setFromProjectionMatrix(_vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const P = _fr.planes, lists = this._lists ?? (this._lists = this.meshes.map(() => ({ close: [], near: [], far: [], lod: [] })));
    for (const L of lists) { L.close.length = 0; L.near.length = 0; L.far.length = 0; L.lod.length = 0; }
    const lodR = Math.max(B.shadowR, minAngle > 0 ? CROWD_FEAT / minAngle : Infinity); // (the far build: past this, never casting)
    const closeR = Math.min(B.shadowR, minAngle > 0 ? CLOSE_FEAT / minAngle : 0), closeList = this._close ?? (this._close = []); // (the close build: the painted face over a pixel)
    closeList.length = 0;
    let vis = 0, cast = 0;
    for (const p of this.walkers) {
      const dx = p.x - cam.x, dy = p.y + 0.9 - cam.y, dz = p.z - cam.z, d = Math.hypot(dx, dy, dz);
      if (d > 0 && 1.75 / d < minAngle) continue;
      let inView = true;
      for (let k = 0; k < 6 && inView; k++) inView = P[k].normal.x * p.x + P[k].normal.y * (p.y + 0.9) + P[k].normal.z * p.z + P[k].constant >= -1.0;
      if (!inView) continue;
      if (occ && d > 25) {
        _box.x0 = p.x - 0.45; _box.x1 = p.x + 0.45; _box.z0 = p.z - 0.45; _box.z1 = p.z + 0.45; _box.y1 = p.y + 1.8;
        if (occ.hidden(_box)) continue;
      }
      p.d = d;
      if (d < closeR) closeList.push(p);
      else (d < B.shadowR ? lists[p.cut].near : d > lodR ? lists[p.cut].lod : lists[p.cut].far).push(p);
      vis++;
    }
    // the nearest B.close in their close build; any more (a packed corner) in the everyday one, still casting
    if (closeList.length > B.close) closeList.sort((a, b) => a.d - b.d);
    closeList.forEach((p, i) => (i < B.close ? lists[p.cut].close : lists[p.cut].near).push(p));
    const fill = (m, first, then = null) => {
      const A = m.userData.A;
      let n = 0;
      for (let k = 0; k < 2; k++) for (const p of k ? then ?? NONE : first) {
        m.setMatrixAt(n, _m.compose(_p.set(p.x, p.y, p.z), (p.lean ? _q.setFromEuler(_e.set(p.lean, p.yaw, 0, 'YXZ')) : _q.setFromAxisAngle(_up, p.yaw)), _s));
        A.iTop.setXYZ(n, ...p.col[0]); A.iBot.setXYZ(n, ...p.col[1]); A.iSkin.setXYZ(n, ...p.col[2]); A.iHair.setXYZ(n, ...p.col[3]);
        A.iAnim.setXYZW(n, p.phase, gaitAttr(p), p.off, p.d > B.animR ? -1 : 0);
        n++;
      }
      m.count = n;
      m.visible = n > 0;
      if (n) {
        m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, n * 16); m.instanceMatrix.needsUpdate = true;
        for (const a of m.userData.attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
      }
    };
    this.meshes.forEach((m, ci) => {
      const L = lists[ci];
      fill(m, L.near, L.far);
      m.userData.near = L.near.length;
      m.castShadow = L.near.length > 0; // (no near ones in this cut: no shadow draw at all)
      cast += L.near.length;
      fill(this.farMeshes[ci], L.lod);
      fill(this.closeMeshes[ci], L.close);
      this.closeMeshes[ci].castShadow = L.close.length > 0;
      cast += L.close.length;
    });
    this.stats.visible = vis;
    this.stats.casting = cast;
  }
}

/** The sidewalk crowd (city.js): its meshes go into ctx.dynamic; main.js attaches the player, traffic and clock. */
export function buildSidewalkCrowd(ctx) {
  ctx.lStairs = buildLStairs(ctx); // (the 'L' stations' stairs first: solid, so the walk lines go round them)
  // where people may stand: the sidewalks, and Navy Pier's terrace (kept clear of lamps and trees, but not of people)
  ctx.walkable = (x, z, r) => ctx.onSidewalk(x, z, r) || !!ctx.onTerrace?.(x, z, r) || !!ctx.crowdGrounds?.some((f) => f(x, z, r)); // (crowdGrounds: park-crowds.js)
  const crowd = new SidewalkCrowd(ctx);
  (ctx.dynamic ??= []).push(crowd.group);
  return crowd;
}
