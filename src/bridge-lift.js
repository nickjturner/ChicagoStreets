// bridge-lift.js — the Sailboat Flotilla: a Chicago River world event.
//
//   • On a real-time schedule: after a 2-minute grace period, one configurable chance roll (default
//     32%) runs every 3 minutes of active play, and only while no flotilla is already out. The event is
//     not guaranteed in a short session. Each wave runs either in from Lake Michigan or out toward it
//     (alternating by default).
//   • The river bridges are ordered geographically, from the river mouth inland. A flotilla of 3–5
//     sailboats and yachts runs the channel: as the lead boat comes on, each bridge warns (flashing red
//     lamps, the bell ringing), the two leaves swing up, the boats pass, and the leaves come
//     back down once the last boat is clear of its span. So the wave walks down the river in order.
//   • The boats move briskly and adjacent bridge triggers overlap slightly, so the wave crosses the Loop
//     bridges in about 4 minutes. Each individual lift is still slow, and the leaves pause at a jumpable
//     ramp angle on the way up and again on the way down (a 10–14 s window around 20°–45°): a fast car
//     can take the ramp and fly the gap (a Blues Brothers bridge jump). Fall short — or drive into the
//     open gap — and the river takes the car.
//   • Civilian traffic brakes and queues behind the red warning posts at each approach.
//
// Live tuning: `bridgeLift.tuning` in the console. Preview: ?flotilla=1 starts a wave a few seconds in,
// ?flotillaChance=0.5 sets another chance, ?flotillaDir=in|out|random forces a direction (also
// ?flotillaBoats=5).
import * as THREE from 'three';
import { PartBuilder } from './car.js';
import { vehicleMaterial, tagTier1 } from './materials.js';
import { liftableBridges } from './bridges.js';
import { WATER_Y, inPoly, mulberry32 } from './mapData.js';
import { groundAt } from './terrain.js';
import { beam } from './easter-eggs.js';
import { logEvent } from './event-log.js';

const DEG = Math.PI / 180;
const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const numArg = (k) => (Number.isFinite(Number.parseFloat(params.get(k))) ? Number.parseFloat(params.get(k)) : null);
const FORCED = params.has('flotilla') || params.get('bridge') === '1' || params.get('bridgelift') === '1';

/**
 * Every tuning value, live in the inspector (`bridgeLift.tuning`). Angles in radians, times in seconds,
 * distances in metres, `chance` in 0–1.
 */
export const FLOTILLA = {
  chance: 0.32, // real-time roll chance after each interval (about 1 in 3)
  gracePeriod: 120, // s of active play before the first roll (2-minute grace period)
  rollInterval: 180, // s of active play between rolls (every 3 minutes)
  direction: 'alternate', // 'alternate' | 'random' | 'in' | 'out'
  boats: [3, 5], // how many sail in a wave
  boatSpeed: 11, // m/s of the flotilla (crosses the central bridges in about 4 minutes)
  boatGap: 27, // m between the boats
  leadSeconds: 16, // s of lead before the lead boat reaches a span: how early a bridge warns
  waveOverlap: 1.5, // s each adjacent bridge in the wave starts its warning earlier (slight overlap)
  warn: 5, // s of flashing lamps and bell before the leaves move
  rampUp: 9, // s: closed deck → the jumpable ramp angle (~11.3 s jumpable window with rampHold/raise)
  rampHold: 5, // s held at the ramp angle on the way up
  raise: 8, // s: ramp angle → fully up
  lower: 16, // s: fully up → deck (slow, so the ramp reads; ~11 s jumpable window on the way down)
  lowerPause: 4.5, // s held at the ramp angle on the way down
  holdAfter: 1.5, // s after the last boat clears before the leaves come down
  clearPast: 26, // m past a span before the last boat counts as clear
  rampTilt: 42 * DEG, // the jumpable ramp angle the leaves pause at
  maxTilt: 68 * DEG, // a bascule leaf never stands right up
  driveMax: 30 * DEG, // steeper than this the leaf is a wall, not a ramp
  bellGap: 2.1, // s between the warning bell's rings
  hornGap: 8, // s between the flotilla's distant horn blasts
  hornRange: 900, // m the horns carry
  boostMph: 50, // mph: a faster hit on a rising leaf gets the launch boost
  boostGain: 0.35, // how much extra launch climb (0.35 = +35%)
};

const DECK_Y = 0.04; // top of the grated deck (bridges.js)
const WALK = 3; // m: walkway either side, as bridges.js builds them
const GATE_BACK = 7; // m: how far off the trunnion the warning posts (and the traffic queue) stand
const LAMP_GEO = new THREE.BoxGeometry(0.34, 0.34, 0.34);
const POST_GEO = (() => {
  const pb = new PartBuilder();
  pb.box(0, 0.12, 0, 0.5, 0.24, 0.5, '#3a3a44'); // foot
  pb.box(0, 1.7, 0, 0.3, 3.2, 0.3, '#f1eee6'); // post
  pb.box(0, 3.3, 0, 0.5, 0.12, 0.5, '#3a3a44'); // cap
  return pb.build().geometry;
})();

const rectRing = (x, z, rot, hx, hz) => {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]);
};
const smooth01 = (t) => {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
};
const lengthOf = (pts) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);

/** A thin plate through four corners (p00, p10, p01, p11), `t` thick along `n`. A sail is a triangle. */
function plate(pb, q, n, t, color) {
  const c = new Array(8);
  for (let i = 0; i < 8; i++) {
    const p = q[(i & 1) + ((i >> 1) & 1) * 2], o = i & 4 ? t : 0;
    c[i] = [p[0] + n[0] * o, p[1] + n[1] * o, p[2] + n[2] * o];
  }
  pb.hexa(c, color);
}

// --- the river bridges, in geographic order -------------------------------------------------------
const wetAt = (map, x, z) => (map.water ?? []).some((w) => inPoly(x, z, w));

/** Break a polyline into cumulative arc lengths for projection and sampling. */
function arcLine(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, total: cum[cum.length - 1] };
}

/** Arc position of (x, z) along a line, with its distance off it. */
function arcOf(line, x, z) {
  let best = { s: 0, d: Infinity };
  const { pts, cum } = line;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best.d) best = { s: cum[i - 1] + Math.sqrt(L2) * t, d };
  }
  return best;
}

/** The part of a line between two arc positions (with interpolated ends). */
function cutLine(line, s0, s1) {
  const { pts, cum } = line;
  const at = (s) => {
    let i = 1;
    while (i < cum.length - 1 && cum[i] < s) i++;
    const seg = Math.max(1e-6, cum[i] - cum[i - 1]), k = (s - cum[i - 1]) / seg;
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k];
  };
  const out = [at(s0)];
  for (let i = 1; i < pts.length - 1; i++) if (cum[i] > s0 && cum[i] < s1) out.push(pts[i]);
  out.push(at(s1));
  return out;
}

/** Is the straight line a → b entirely on water? (sampled every few metres) */
function wetLine(map, a, b, step = 5) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(L / step));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (!wetAt(map, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) return false;
  }
  return true;
}

/**
 * A wet line from a to b, with b last: the straight chord, else a bend out to either side round a point of
 * land (the river turns at Wolf Point, so its two baked centrelines need a curve to meet on the water).
 */
function wetConnect(map, a, b) {
  if (wetLine(map, a, b)) return [b];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
  for (const bend of [70, 110, 150, 190, 230, 280]) for (const sgn of [1, -1]) {
    const mx = (a[0] + b[0]) / 2 + nx * bend * sgn, mz = (a[1] + b[1]) / 2 + nz * bend * sgn;
    const curve = [];
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      curve.push([(1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * mx + t * t * b[0], (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * mz + t * t * b[1]]);
    }
    let ok = true;
    for (let i = 0; i < curve.length && ok; i++) ok = wetLine(map, i ? curve[i - 1] : a, curve[i]);
    if (ok) return curve;
  }
  return [b]; // (no way round: take the chord)
}

function lakeCenter(map) {
  let cx = 0, cz = 0, n = 0;
  for (const w of map.water ?? []) {
    if (w.kind !== 'lake') continue;
    for (let i = 0; i < w.outer.length; i += 7) { cx += w.outer[i][0]; cz += w.outer[i][1]; n++; }
  }
  return n ? { x: cx / n, z: cz / n } : null;
}

/**
 * The line the river runs along: the Main Branch from Lake Michigan inward, then the branch channel
 * inland. Bridges are ordered by their arc position on it, and the flotilla runs along it, so the wave
 * always walks the real channel.
 */
function riverSpine(map) {
  const lake = lakeCenter(map);
  const cx = lake?.x ?? 0, cz = lake?.z ?? 0;
  const main = map.river?.main ?? [];
  if (main.length < 2) return null;
  const near = (p) => Math.hypot(p[0] - cx, p[1] - cz);
  const forward = near(main[0]) > near(main[main.length - 1]) ? main.slice().reverse() : main.slice(); // lake end first
  const branch = map.river?.branch ?? [];
  let chain = forward;
  if (branch.length > 1) {
    const tail = chain[chain.length - 1];
    const head = branch[0], foot = branch[branch.length - 1];
    const b = Math.hypot(head[0] - tail[0], head[1] - tail[1]) < Math.hypot(foot[0] - tail[0], foot[1] - tail[1]) ? branch.slice() : branch.slice().reverse();
    // meet at Wolf Point on the water, not with a chord over the point of land
    chain = [...forward, ...wetConnect(map, tail, b[0]), ...b.slice(1)];
  }
  // the baked centreline carries the odd spike out into the lock at the river mouth: drop head points
  // until the first legs really run on water
  while (chain.length > 3 && !(wetLine(map, chain[0], chain[1]) && wetLine(map, chain[1], chain[2]))) chain.shift();
  return arcLine(chain);
}

/** The crossings that can lift, ordered from the river mouth (Lake Michigan) inland. */
function orderedBridges(map) {
  const spine = riverSpine(map);
  const list = liftableBridges(map).map((br, i) => {
    const pts = br.pts;
    const [x0, z0] = pts[0], [x1, z1] = pts[pts.length - 1];
    const len = Math.hypot(x1 - x0, z1 - z0) || 1;
    const ux = (x1 - x0) / len, uz = (z1 - z0) / len;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    return {
      i,
      edge: map.edges[br.edge],
      name: br.name ?? '',
      x0, z0, len, ux, uz, cx, cz,
      // the deck is level over the water: its height is the mean of the two abutments, so the street
      // meets it with no more than a road-iron lip where the approach grades up to it
      deckY: (groundAt(x0 + ux * (len * 0.12), z0 + uz * (len * 0.12)) + groundAt(x0 + ux * (len * 0.88), z0 + uz * (len * 0.88))) / 2,
      rot: Math.atan2(ux, uz),
      hw: br.w / 2,
      outer: br.w / 2 + WALK,
      hinge: [len * 0.12, len * 0.88],
      leafLen: len * 0.38,
      steel: ['#8b929c', '#58705f', '#9a5040'][i % 3],
      s: spine ? arcOf(spine, cx, cz).s : -cx, // (no spine: order west-to-east by x)
    };
  });
  return list.sort((a, b) => a.s - b.s);
}

// --- one bascule leaf's deck ----------------------------------------------------------------------
function leafGeom(len, hw, outer, steel) {
  const pb = new PartBuilder();
  const w = outer * 2;
  pb.box(0, -0.72, len / 2, w, 1.36, len, '#5f6772');
  pb.box(0, -0.02, len / 2, w - 0.08, 0.1, len - 0.08, '#77808e');
  for (let x = -hw + 0.4; x < hw - 0.25; x += 0.55) pb.box(x, 0.035, len / 2, 0.14, 0.02, len - 0.6, '#9aa3b2'); // grating ribs
  for (const s of [-1, 1]) {
    pb.box((s * (hw + outer)) / 2, 0.0, len / 2, outer - hw - 0.25, 0.24, len - 0.2, '#c3bda9'); // walkway
    pb.box(s * (hw + 0.08), 0.3, len / 2, 0.14, 0.4, len - 0.2, '#8b929c'); // kerb rail
  }
  // side trusses: deep at the trunnion, shallow where the leaves meet
  const top = (z) => 6.2 - 4.8 * (z / len);
  for (const s of [-1, 1]) {
    const l = s * (outer + 0.4);
    beam(pb, [l, 0.45, 0], [l, 0.45, len], 0.5, steel);
    beam(pb, [l, top(0), 0], [l, top(len), len], 0.55, steel);
    const n = Math.max(3, Math.round(len / 5.5));
    for (let i = 0; i <= n; i++) {
      const z = (len * i) / n;
      beam(pb, [l, 0.45, z], [l, top(z), z], 0.3, steel);
      if (i === n) break;
      const z2 = (len * (i + 1)) / n;
      if (i < n / 2) beam(pb, [l, 0.45, z], [l, top(z2), z2], 0.24, steel);
      else beam(pb, [l, 0.45, z2], [l, top(z), z], 0.24, steel);
    }
  }
  return pb.build().geometry;
}

// --- sailboats ------------------------------------------------------------------------------------
const SAILS = ['#faf7ee', '#f2ecdd', '#eef2f6'];
const HULLS = ['#f6f3ea', '#e8eef5', '#2f4f7a', '#e7d9c4'];

/** A sailboat's hull, cabin and wake; the rig comes from sailboatRig(). */
function sailboatHull(seed) {
  const rng = mulberry32(seed);
  const pb = new PartBuilder();
  const L = 16, W = 4.6;
  const stern = -L / 2, bowStart = L / 2 - 4, bowTip = L / 2 + 1.3;
  const mid = (stern + bowStart) / 2, len = bowStart - stern;
  const hull = HULLS[Math.floor(rng() * HULLS.length)];
  pb.box(0, 0.45, mid, W, 1.5, len, hull);
  const bow = [];
  for (let i = 0; i < 8; i++) {
    const front = i & 4, half = front ? 0.3 : W / 2;
    bow.push([i & 1 ? half : -half, i & 2 ? 1.2 : -0.3, front ? bowTip : bowStart]);
  }
  pb.hexa(bow, hull);
  pb.box(0, 0.14, mid, W + 0.08, 0.26, len - 0.4, '#2a3550'); // boot stripe at the waterline
  pb.box(0, 1.22, mid + 0.3, W - 0.9, 0.12, len - 1.6, '#d8b483'); // teak deck
  pb.box(0, 2.1, mid - 1.4, W - 1.5, 1.15, 4.8, '#f4f1e6'); // cabin
  pb.box(0, 2.26, mid - 1.4, W - 1.56, 0.36, 4.3, '#2b3a55'); // cabin windows
  pb.box(0, 2.72, mid - 1.4, W - 1.3, 0.12, 5.2, '#eae6da'); // cabin top
  // the V of foam trailing the stern
  const foam = '#f2fdff';
  plate(pb, [[-W / 2, 0.02, stern], [-W / 2 - 2.8, 0.02, stern - 7], [-W / 2 + 0.6, 0.02, stern], [-W / 2 + 0.6, 0.02, stern - 7]], [0, 1, 0], 0.03, foam);
  plate(pb, [[W / 2, 0.02, stern], [W / 2 + 2.8, 0.02, stern - 7], [W / 2 - 0.6, 0.02, stern], [W / 2 - 0.6, 0.02, stern - 7]], [0, 1, 0], 0.03, foam);
  return pb.build().geometry;
}

/** The rig, in its own frame with the mast foot at the origin, so it can fold to clear a low bridge. */
function sailboatRig(seed) {
  const pb = new PartBuilder();
  const sail = SAILS[seed % SAILS.length];
  const mastTop = 7.6;
  pb.box(0, mastTop / 2, 0, 0.16, mastTop, 0.16, '#e6e2d6'); // mast
  pb.box(0, 2.65, -1.2, 0.13, 0.13, 2.6, '#e6e2d6'); // boom
  // mainsail: head at the masthead, tack at the gooseneck, clew at the boom end
  plate(pb, [[0.06, mastTop - 0.35, -0.06], [0.06, 2.72, -2.5], [0.06, 2.72, -0.06], [0.06, 2.72, -0.06]], [0.05, 0, 0], 0.1, sail);
  // jib: from two thirds up the mast to the stem
  plate(pb, [[0.06, 5.7, 0.1], [0.06, 1.45, 5.5], [0.06, 1.5, 0.7], [0.06, 1.5, 0.7]], [0.05, 0, 0], 0.09, sail);
  // a pennant at the masthead
  plate(pb, [[0.05, mastTop, -0.05], [0.05, mastTop - 0.4, -1.5], [0.05, mastTop - 0.7, -0.05], [0.05, mastTop - 0.7, -0.05]], [0.04, 0, 0], 0.06, '#d8343a');
  return pb.build().geometry;
}

// --- the event ------------------------------------------------------------------------------------
export class BridgeLift {
  constructor({ map, city, traffic, effects, player, canFire, rng = Math.random } = {}) {
    this.map = map;
    this.city = city;
    this.traffic = traffic ?? null;
    this.effects = effects ?? null;
    this.player = player ?? null;
    this.canFire = canFire ?? null; // may a wave start now? (the main loop says when)
    this.avoidOf = null;
    this.stats = null;
    this.rng = rng;
    this.tuning = { ...FLOTILLA };
    const chance = numArg('flotillaChance');
    if (chance != null) this.tuning.chance = Math.max(0, Math.min(1, chance));
    const dir = params.get('flotillaDir');
    if (dir === 'in' || dir === 'out' || dir === 'random') this.tuning.direction = dir;
    const boats = numArg('flotillaBoats');
    if (boats != null) this.tuning.boats = [Math.max(1, boats), Math.max(1, boats)];

    this.group = new THREE.Group();
    this.group.name = 'sailboat-flotilla';
    this.boatGroup = new THREE.Group();
    this.boatGroup.name = 'flotilla-boats';
    this.group.add(this.boatGroup);

    this.cands = orderedBridges(map); // geographic order, river mouth first
    this.list = this.cands.map((c) => this.make(c));

    this.wave = null; // { dir, route, boats, travel, next, hornT, fate }
    this.rollT = 0; // s of active play counted toward the real-time schedule
    this.nextRoll = 0; // s on rollT of the next probability roll
    this.lastDir = 'out'; // so the first alternate wave runs Lake-to-River ('in')
    this.startIn = FORCED ? 4 : Infinity; // s: the debug trigger
    this.splashCool = 0;
    this.air = null;
    this.wasFlying = false;
    this.clock = 0;
    if (player) {
      // the car rides the live leaves, and the river gap takes it (car.js asks these every frame)
      player.rampAt = (x, z) => this.leafAt(x, z);
      player.onWater = (x, z) => this.wet(x, z);
      player.splash = () => this.splash();
      player.rampBoost = () => this.boost(); // a fast hit on a rising leaf launches a little higher
    }
  }

  // --- scheduling ---------------------------------------------------------------------------------
  /**
   * Real-time probability schedule: after `gracePeriod` s of active play, one chance roll every
   * `rollInterval` s. Active play pauses while a flotilla is out or when the mode cannot fire a wave.
   */
  stepSchedule(dt) {
    if (this.wave) return; // a flotilla is already out: no roll (and the clock pauses)
    if (!this.canFire?.()) return; // not during a race or a menu
    const T = this.tuning;
    this.rollT += dt;
    if (this.rollT < T.gracePeriod || this.rollT < this.nextRoll) return;
    this.nextRoll = this.rollT + T.rollInterval;
    if (this.rng() < T.chance) this.trigger();
  }

  /** Start a wave now. `dir` = 'in' (Lake-to-River) or 'out' (River-to-Lake); default from tuning. */
  trigger(dir = null) {
    if (this.wave) return false;
    const T = this.tuning;
    let d = dir === 'in' || dir === 'out' ? dir : T.direction;
    if (d === 'random') d = this.rng() < 0.5 ? 'in' : 'out';
    else if (d === 'alternate') d = this.lastDir === 'in' ? 'out' : 'in';
    this.lastDir = d;
    return this.startWave(d);
  }

  /** The direction the next wave would take (for the inspector / the debug handle). */
  nextDirection() {
    const d = this.tuning.direction;
    if (d === 'in' || d === 'out') return d;
    if (d === 'random') return this.rng() < 0.5 ? 'in' : 'out';
    return this.lastDir === 'in' ? 'out' : 'in';
  }

  startWave(dir) {
    const T = this.tuning;
    const route = this.buildRoute(dir);
    if (!route) return false;
    // clear whatever a previous wave left behind
    this.clearWave();
    for (const e of this.list) this.resetBridge(e);
    const [b0, b1] = T.boats;
    const n = Math.max(1, Math.min(b1, b0 + Math.floor(this.rng() * (b1 - b0 + 1))));
    const boats = [];
    for (let i = 0; i < n; i++) boats.push(this.makeBoat(i, -i * T.boatGap - this.rng() * 5));
    const travel = this.list
      .map((e) => ({ e, s: arcOf(route, e.c.cx, e.c.cz).s }))
      .sort((a, b) => a.s - b.s);
    // a wave is only worth running if the flotilla really reaches the bridges
    if (!travel.length) { this.clearWave(); return false; }
    this.wave = { dir, route, boats, travel, next: 0, hornT: 0, fate: 'run', fixed: this.fixedSpans(route) };
    logEvent('spawn', 'flotilla', { dir: dir === 'in' ? 'lake→river' : 'river→lake', boats: n, dist: this.player ? Math.hypot(route.pts[route.pts.length - 1][0] - this.player.pos.x, route.pts[route.pts.length - 1][1] - this.player.pos.z) : null });
    return true;
  }

  /**
   * The line the flotilla runs: along the river channel from the mouth (out of Lake Michigan) to a little
   * way past the last lifting span, or the same line the other way for River-to-Lake.
   */
  buildRoute(dir) {
    const spine = riverSpine(this.map);
    if (!spine) return null;
    const endArc = Math.max(...this.cands.map((c) => c.s)) + 150;
    let pts = cutLine(spine, 0, endArc);
    // a little way out into Lake Michigan, so the flotilla comes in from open water (while the water allows)
    const lake = lakeCenter(this.map);
    if (lake) {
      const a = pts[0], dx = lake.x - a[0], dz = lake.z - a[1], L = Math.hypot(dx, dz) || 1;
      const ext = [];
      let prev = a;
      for (let d = 20; d <= 220; d += 20) {
        const p = [a[0] + (dx / L) * d, a[1] + (dz / L) * d];
        if (!wetLine(this.map, prev, p)) break;
        ext.unshift(p);
        prev = p;
      }
      pts = [...ext, ...pts];
    }
    const route = arcLine(pts); // (the channel centreline is already smooth: no corner-cutting here)
    if (dir === 'out') {
      route.pts.reverse();
      const cum = [0];
      for (let i = 1; i < route.pts.length; i++) cum.push(cum[i - 1] + Math.hypot(route.pts[i][0] - route.pts[i - 1][0], route.pts[i][1] - route.pts[i - 1][1]));
      route.cum = cum;
      route.total = cum[cum.length - 1];
    }
    return route;
  }

  /**
   * The crossings on the route that never lift (DuSable, Wabash, State …): the boats fold their rigs to
   * pass under them, the way a Chicago sailor does for a low bridge.
   */
  fixedSpans(route) {
    const out = [];
    const liftEdges = new Set(this.cands.map((c) => c.edge));
    for (const b of this.map.bridges ?? []) {
      if (liftEdges.has(this.map.edges[b.edge])) continue;
      if (b.h != null) continue;
      const pts = b.pts ?? [];
      if (pts.length < 2) continue;
      const cx = (pts[0][0] + pts[pts.length - 1][0]) / 2, cz = (pts[0][1] + pts[pts.length - 1][1]) / 2;
      const { s, d } = arcOf(route, cx, cz);
      if (d > 28) continue;
      out.push({ s, half: Math.hypot(pts[pts.length - 1][0] - pts[0][0], pts[pts.length - 1][1] - pts[0][1]) / 2 + 3 });
    }
    return out;
  }

  /** Take the flotilla's boats out of the scene (and free their geometry). */
  disposeBoats(w) {
    for (const b of w?.boats ?? []) {
      this.boatGroup.remove(b.group);
      b.group.traverse((o) => { if (o.geometry) o.geometry.dispose?.(); });
    }
    this.boatGroup.clear();
  }

  clearWave() {
    this.disposeBoats(this.wave);
    this.wave = null;
  }

  resetBridge(e) {
    e.phase = 'closed';
    e.t = 0;
    e.angle = 0;
    e.cleared = false;
    e.holdT = 0;
    e.age = 0;
    e.bell = 0;
    this.setVisual(e);
    this.dropObstacles(e);
  }

  // --- building one crossing ----------------------------------------------------------------------
  make(c) {
    const e = {
      c, tilt: [], wall: [], posts: [], obstacles: null, lampMat: null,
      phase: 'closed', t: 0, angle: 0, cleared: false, holdT: 0, age: 0, bell: 0, blinkT: 0,
    };
    const node = new THREE.Group();
    node.name = `bridge-leaves-${c.i}`;
    const geo = leafGeom(c.leafLen, c.hw, c.outer, c.steel);
    for (const s of [0, 1]) {
      const along = c.hinge[s];
      const pivot = new THREE.Group();
      pivot.name = `bridge-leaf-${c.i}-${s}`;
      pivot.position.set(c.x0 + c.ux * along, c.deckY, c.z0 + c.uz * along);
      pivot.rotation.y = c.rot + (s ? Math.PI : 0); // local +z always runs up the leaf toward mid-river
      const tilt = new THREE.Group();
      const mesh = new THREE.Mesh(geo, vehicleMaterial());
      mesh.name = `bridge-leaf-mesh-${c.i}-${s}`;
      mesh.castShadow = mesh.receiveShadow = true;
      tilt.add(mesh);
      pivot.add(tilt);
      e.node = node;
      node.add(pivot);
      e.tilt.push(tilt);
      // a raised leaf is a wall, not a ramp: switched on once it stands up steeply
      const wall = this.city.world.addPolygon(rectRing(pivot.position.x, pivot.position.z, c.rot, c.outer + 0.6, 0.5));
      if (wall) wall.off = true;
      e.wall.push(wall);
    }
    this.group.add(node);

    // a red warning lamp on a post either side of the roadway at both approaches (no gate arms: the
    // lamps and the bell do the warning, and civilian traffic slows to a stop behind them)
    e.lampMat = tagTier1(new THREE.MeshBasicMaterial({ color: 0x51110d })); // (the movable bridge's warning lamps: Tier 1)
    for (const s of [0, 1]) {
      const along = s === 0 ? c.hinge[0] - GATE_BACK : c.hinge[1] + GATE_BACK;
      const rot = c.rot + (s ? Math.PI : 0);
      for (const l of [-1, 1]) {
        const g = new THREE.Group();
        g.position.set(c.x0 + c.ux * along - c.uz * l * (c.outer + 0.5), c.deckY, c.z0 + c.uz * along + c.ux * l * (c.outer + 0.5));
        g.rotation.y = rot;
        const post = new THREE.Mesh(POST_GEO, vehicleMaterial());
        post.castShadow = true;
        const lamp = new THREE.Mesh(LAMP_GEO, e.lampMat);
        lamp.position.set(0, 3.45, 0);
        g.add(post, lamp);
        this.group.add(g);
        e.posts.push(g);
      }
    }
    return e;
  }

  makeBoat(i, s) {
    const rng = mulberry32(900 + i * 131);
    const group = new THREE.Group();
    const node = new THREE.Group();
    const hull = new THREE.Mesh(sailboatHull(900 + i * 37), vehicleMaterial());
    hull.castShadow = hull.receiveShadow = true;
    const rig = new THREE.Mesh(sailboatRig(i), vehicleMaterial());
    rig.position.y = 1.24; // the mast foot on the deck
    rig.castShadow = true;
    node.add(hull, rig);
    const k = 0.85 + rng() * 0.35;
    node.scale.setScalar(k);
    group.add(node);
    group.visible = false;
    this.boatGroup.add(group);
    return { group, node, rig, s, speed: this.tuning.boatSpeed * (0.97 + rng() * 0.05), fold: 0, phase: rng() * 6 };
  }

  // --- per frame ----------------------------------------------------------------------------------
  update(dt, player) {
    this.player = player ?? this.player;
    this.clock += dt;
    if (this.splashCool > 0) this.splashCool -= dt;
    this.stepSchedule(dt);
    if ((this.startIn -= dt) <= 0) {
      this.startIn = Infinity;
      this.trigger();
    }
    if (this.wave) this.stepWave(dt);
    for (const e of this.list) this.stepBridge(e, dt);
    if (player) this.track(player);
    this.horns(dt);
  }

  /** Move the flotilla, warn the bridge the lead boat is coming on, and retire finished bridges. */
  stepWave(dt) {
    const w = this.wave, T = this.tuning;
    let lead = -Infinity, tail = Infinity;
    for (const b of w.boats) {
      b.s += b.speed * dt;
      const p = sampleRoute(w.route, b.s);
      b.group.position.set(p.x, WATER_Y + Math.sin(this.clock * 1.1 + b.phase) * 0.07, p.z);
      b.group.rotation.y = Math.atan2(p.dx, p.dz);
      b.group.rotation.z = Math.sin(this.clock * 1.4 + b.phase) * 0.012;
      b.group.visible = b.s > 8 && b.s < w.route.total - 6;
      // fold the rig for a crossing that never lifts
      let folded = false;
      for (const f of w.fixed) if (Math.abs(b.s - f.s) < f.half + 10) { folded = true; break; }
      b.fold += ((folded ? -1.32 : 0) - b.fold) * Math.min(1, dt * 2.2);
      b.rig.rotation.x = b.fold;
      lead = Math.max(lead, b.s);
      tail = Math.min(tail, b.s);
    }
    // the wave walks the river in order: warn each span as the lead boat comes on, with each later
    // bridge starting slightly earlier so adjacent warning/lift triggers overlap
    while (w.next < w.travel.length) {
      const leadDist = (T.leadSeconds + T.waveOverlap * w.next) * T.boatSpeed;
      if (lead < w.travel[w.next].s - leadDist) break;
      this.warnBridge(w.travel[w.next].e);
      w.next++;
    }
    // the leaves stay up until the last boat is well past the span
    for (const t of w.travel) if (!t.e.cleared && tail > t.s + T.clearPast) t.e.cleared = true;
    // the flotilla is away: drop the boats once the tail boat is out of the channel, and let the last
    // bridge finish its descent before the event is over
    if (w.fate === 'run' && tail > w.route.total + 24) {
      w.fate = 'away';
      this.disposeBoats(w);
      w.boats = [];
      logEvent('clear', 'flotilla', { dir: w.dir === 'in' ? 'lake→river' : 'river→lake' });
      // every span already back down? then the event is over (else the last closeBridge ends it)
      if (this.list.every((e) => e.phase === 'closed')) this.wave = null;
    }
  }

  /** The nearest lamp-ringing / leaf-moving spans to the player: the warning bells, panned by distance. */
  horns(dt) {
    if (!this.wave || this.wave.fate !== 'run') return;
    if ((this.wave.hornT -= dt) > 0) return;
    const T = this.tuning, p = this.player?.pos;
    this.wave.hornT = T.hornGap;
    if (!p || !this.audio?.sfx?.boatHorn) return;
    let d = Infinity;
    for (const b of this.wave.boats) if (b.group.visible) d = Math.min(d, Math.hypot(b.group.position.x - p.x, b.group.position.z - p.z));
    if (d < T.hornRange) this.audio.sfx.boatHorn(d);
  }

  warnBridge(e) {
    if (e.phase !== 'closed') return;
    e.phase = 'warn';
    e.t = 0;
    e.age = 0;
    e.bell = 0;
    e.cleared = false;
    e.holdT = 0;
    const c = e.c;
    // civilian traffic brakes and queues at both bridge entrances (the gates are scenery: the player goes through)
    e.obstacles = [0, 1].map((s) => {
      const along = s === 0 ? c.hinge[0] - GATE_BACK - 2 : c.hinge[1] + GATE_BACK + 2;
      return { x: c.x0 + c.ux * along, z: c.z0 + c.uz * along, ux: c.ux, uz: c.uz, hw: c.outer + 1.5, hd: 1.2 };
    });
    this.traffic?.obstacles?.push(...e.obstacles);
    this.traffic?.clearEdges?.([c.edge]); // nothing left standing on the leaves
    this.ring(e);
    const p = this.player?.pos;
    logEvent('spawn', 'bridge', { street: c.edge?.name, dist: p ? Math.hypot(c.cx - p.x, c.cz - p.z) : null });
  }

  /** One bridge's cycle: warn, ramp, open, wait for the boats, ease back down. */
  stepBridge(e, dt) {
    if (e.phase === 'closed') return;
    const T = this.tuning;
    e.t += dt;
    e.age += dt;
    e.blinkT += dt;
    // the bell: a ring every BELL_GAP while the leaves are still on their way up
    if (e.phase === 'warn' || e.phase === 'raise' || e.phase === 'rampHold') {
      if ((e.bell -= dt) <= 0) { e.bell = T.bellGap; this.ring(e); }
    }
    switch (e.phase) {
      case 'warn':
        if (e.t >= T.warn) { e.phase = 'raise'; e.t = 0; }
        break;
      case 'raise':
        e.angle = T.rampTilt * smooth01(e.t / T.rampUp);
        if (e.t >= T.rampUp) { e.phase = 'rampHold'; e.t = 0; e.angle = T.rampTilt; }
        break;
      case 'rampHold':
        e.angle = T.rampTilt; // the jumpable window: the leaves stand at the stunt angle
        if (e.t >= T.rampHold) { e.phase = 'raiseUp'; e.t = 0; }
        break;
      case 'raiseUp':
        e.angle = T.rampTilt + (T.maxTilt - T.rampTilt) * smooth01(e.t / T.raise);
        if (e.t >= T.raise) { e.phase = 'open'; e.t = 0; e.angle = T.maxTilt; }
        break;
      case 'open':
        e.angle = T.maxTilt;
        if (e.cleared && (e.holdT += dt) >= T.holdAfter) { e.phase = 'lower'; e.t = 0; }
        break;
      case 'lower':
        e.angle = T.maxTilt - (T.maxTilt - T.rampTilt) * smooth01(e.t / (T.lower * 0.35));
        if (e.t >= T.lower * 0.35) { e.phase = 'lowerHold'; e.t = 0; e.angle = T.rampTilt; }
        break;
      case 'lowerHold':
        e.angle = T.rampTilt; // a second look at the ramp on the way down
        if (e.t >= T.lowerPause) { e.phase = 'lowerDown'; e.t = 0; }
        break;
      case 'lowerDown':
        e.angle = T.rampTilt * (1 - smooth01(e.t / (T.lower * 0.65)));
        if (e.t >= T.lower * 0.65) {
          e.angle = 0;
          this.closeBridge(e);
          return;
        }
        break;
      default:
        break;
    }
    this.setVisual(e);
  }

  /** Leaves, walls and warning lamps, from the current leaf angle and phase. */
  setVisual(e) {
    const a = e.angle;
    e.tilt[0].rotation.x = -a;
    e.tilt[1].rotation.x = -a;
    const walled = a > this.tuning.driveMax;
    for (const w of e.wall) if (w) w.off = !walled;
    // red lamps: flashing while the warning is up, off once the deck is back
    if (e.lampMat) {
      const active = e.phase !== 'closed';
      const on = active && (e.blinkT % 0.9) < 0.45;
      e.lampMat.color.setHex(on ? 0xff2a20 : active ? 0x3a0c09 : 0x51110d);
    }
  }

  closeBridge(e) {
    if (e.c) logEvent('clear', 'bridge', { street: e.c.edge?.name, age: Math.round(e.age) });
    e.phase = 'closed';
    e.t = 0;
    e.angle = 0;
    e.cleared = false;
    e.holdT = 0;
    this.setVisual(e);
    this.dropObstacles(e);
    // a wave whose boats are long gone ends here, once the last bridge is back down
    if (this.wave?.fate === 'away' && this.list.every((x) => x.phase === 'closed')) {
      this.wave = null;
    }
  }

  dropObstacles(e) {
    for (const o of e.obstacles ?? []) {
      const i = this.traffic?.obstacles?.indexOf(o) ?? -1;
      if (i >= 0) this.traffic.obstacles.splice(i, 1);
    }
    e.obstacles = null;
  }

  /** The warning bell, quieter the further the player is from it. */
  ring(e) {
    const p = this.player?.pos, c = e?.c;
    if (!c || !p || !this.audio?.sfx?.bridgeBell) return;
    const d = Math.hypot(c.cx - p.x, c.cz - p.z);
    if (d < 320) this.audio.sfx.bridgeBell(d);
  }

  // --- what the maps and the panels read ------------------------------------------------------------
  /** Every bridge that is warning, lifting or open right now (the minimap marks show each phase). */
  markers() {
    const out = [];
    for (const e of this.list) {
      if (e.phase === 'closed') continue;
      const c = e.c;
      const kind = e.phase === 'warn' ? 'bridgeWarn' : e.angle >= this.tuning.maxTilt - 0.02 ? 'bridgeOpen' : 'bridgeLift';
      out.push({ kind, x: c.cx, z: c.cz, street: c.edge?.name, age: e.age, phase: e.phase });
    }
    return out;
  }

  /** The flotilla's boats, for the minimap's white dots. */
  boatPositions() {
    if (!this.wave) return [];
    return this.wave.boats.filter((b) => b.group.visible).map((b) => b.group.position);
  }

  /** The event panel's marker: the bridge nearest the river or the flotilla itself. */
  marker() {
    const m = this.markers();
    return m.length ? m[0] : null;
  }

  // --- the deck the car rides ----------------------------------------------------------------------
  /**
   * The height of a live leaf at (x, z): the closed deck, the leaf's rise up its slope, or the open gap
   * between the tips (no floor at all); null anywhere off a lifting bridge.
   */
  leafAt(x, z) {
    for (const e of this.list) {
      const y = this.leafHeight(e, x, z);
      if (y != null) return y;
    }
    return null;
  }

  leafHeight(e, x, z) {
    const c = e.c;
    const dx = x - c.x0, dz = z - c.z0;
    const t = dx * c.ux + dz * c.uz; // m along the span
    if (t < c.hinge[0] || t > c.hinge[1]) return null; // the fixed approach slabs have the street surface
    if (Math.abs(dx * -c.uz + dz * c.ux) > c.outer + 0.5) return null;
    const base = c.deckY + DECK_Y;
    const a = e.angle;
    if (a < 0.004) return base;
    const reach = c.leafLen * Math.cos(a);
    const rise = (s) => s * Math.tan(a);
    const alongA = t - c.hinge[0], alongB = c.hinge[1] - t;
    // a smooth road-to-bridge hinge: the leaf's rise eases in over its first metre instead of stepping
    const hinge = (s) => base + rise(s) * smooth01(s / 1.1);
    const g = groundAt(x, z) + DECK_Y; // the street at the hinge: never a lip the tyres catch on
    const at = (s) => {
      const rise0 = hinge(s);
      if (s < 1.1) return g + (rise0 - base);
      return rise0;
    };
    const onA = alongA >= 0 && alongA <= reach, onB = alongB >= 0 && alongB <= reach;
    if (onA && onB) return base + Math.min(rise(alongA), rise(alongB));
    if (onA) return at(alongA);
    if (onB) return at(alongB);
    return WATER_Y - 1.4; // the gap: the river is below, and nothing holds the car up
  }

  /** t along a bridge's span (0…1) for a point on it, or null when the point is off that bridge. */
  spanT(c, x, z) {
    const dx = x - c.x0, dz = z - c.z0;
    const t = (dx * c.ux + dz * c.uz) / c.len;
    if (t < -0.02 || t > 1.02) return null;
    if (Math.abs(dx * -c.uz + dz * c.ux) > c.outer + 2) return null;
    return Math.max(0, Math.min(1, t));
  }

  /** The bridge a point is on, and where along its span. */
  spanUnder(x, z) {
    for (const e of this.list) {
      const t = this.spanT(e.c, x, z);
      if (t != null) return { e, t };
    }
    return null;
  }

  wet(x, z) {
    return (this.map.water ?? []).some((w) => inPoly(x, z, w));
  }

  /** car.js asks this as the car leaves a leaf: a fast hit on a rising leaf launches a little higher. */
  boost() {
    const p = this.player;
    if (!p) return 0;
    if (Math.abs(p.speed) * 2.237 < this.tuning.boostMph) return 0;
    const hit = this.spanUnder(p.pos.x, p.pos.z);
    if (!hit) return 0;
    const a = hit.e.angle;
    if (a < 0.12 || a > this.tuning.driveMax) return 0;
    return this.tuning.boostGain;
  }

  // --- the jump ------------------------------------------------------------------------------------
  /** Watch for the car leaving a leaf and coming down: a landing across the span is a jump. */
  track(player) {
    const flying = !!player.flying;
    if (flying && !this.wasFlying) {
      const hit = this.spanUnder(player.pos.x, player.pos.z);
      this.air = hit && hit.t > 0.02 && hit.t < 0.98 ? { c: hit.e.c, side: hit.t < 0.5 ? 0 : 1 } : null;
    } else if (!flying && this.wasFlying && this.air) {
      const t = this.spanT(this.air.c, player.pos.x, player.pos.z);
      const made = t == null ? false : this.air.side === 0 ? t > 0.5 : t < 0.5;
      if (made) this.stats?.markBridgeJump?.(); // Free Drive's Bridge jumps stat
      this.air = null;
    }
    this.wasFlying = flying;
  }

  /** The car is going into the river: a splash, then back on the road on the bank it jumped from. */
  splash() {
    if (this.splashCool > 0) return;
    this.splashCool = 2.5;
    const player = this.player;
    const x = player.pos.x, z = player.pos.z;
    this.audio?.sfx?.splash?.();
    for (let i = 0; i < 16; i++) { // spray thrown up where it went in
      const a = (i / 16) * Math.PI * 2 + Math.random() * 0.35, sp = 2.5 + Math.random() * 5;
      this.effects?.smoke?.spawn(
        x + Math.cos(a) * 1.3, WATER_Y + 0.7, z + Math.sin(a) * 1.3,
        Math.cos(a) * sp, 4 + Math.random() * 7, Math.sin(a) * sp, 0.8 + Math.random() * 0.9
      );
    }
    const c = this.air?.c ?? this.spanUnder(x, z)?.e.c;
    const side = this.air?.side ?? (c ? (this.spanT(c, x, z) ?? 0.5) < 0.5 ? 0 : 1 : null);
    this.air = null;
    if (!c || side == null) {
      player.resetToRoad(this.map);
      return;
    }
    // the road by the river, on the bank the car came from, facing the bridge again
    const heading = side === 0 ? Math.atan2(c.ux, c.uz) : Math.atan2(-c.ux, -c.uz);
    const along = side === 0 ? c.hinge[0] - 9 : c.hinge[1] + 9;
    player.placeOnRoad(this.map, c.x0 + c.ux * along, c.z0 + c.uz * along, heading);
  }
}

/** A point along a route, with the direction of travel there. */
function sampleRoute(route, s) {
  const { pts, cum, total } = route;
  const t = Math.max(0, Math.min(total, s));
  let i = 1;
  while (i < cum.length - 1 && cum[i] < t) i++;
  const seg = Math.max(1e-6, cum[i] - cum[i - 1]);
  const k = (t - cum[i - 1]) / seg;
  const a = pts[i - 1], b = pts[Math.min(i, pts.length - 1)];
  return { x: a[0] + (b[0] - a[0]) * k, z: a[1] + (b[1] - a[1]) * k, dx: b[0] - a[0], dz: b[1] - a[1] };
}
