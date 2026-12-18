// boats.js — two fleets on the river, passing under the bascule bridges: four architecture tour boats
// (three on the main river — the open navy/red one from the CJS2 bridge shot and two saloon cruisers — and
// a cruiser up the North Branch) and four yellow-and-black water taxis calling at the Riverwalk stops — plus two
// more out on the lake, shuttling between the Navy Pier stop and the Museum Campus stop by the Adler (round the
// harbour breakwaters, a little quicker on open water). The taxis keep to the Chicago clock
// shown in the sky (main.js hands over the hour): they run 07:00–21:00; after that each finishes its
// run to a free stop and ties up there for the night (no wake), and any without a berth slips away
// out of sight, so the river is quiet in the small hours. Morning: they cast off one by one.
import * as THREE from 'three';
import { PartBuilder, assembleVehicle } from './car.js';
import { vehicleMaterial } from './materials.js';
import { Polyline, offsetPolyline } from './path.js';
import { fleet } from './boat-traffic.js';
import { WATER_Y, mulberry32, inPoly } from './mapData.js';
import { groundAt } from './terrain.js';

const HULL = '#3f3f6e', STRIPE = '#d54751', DECK = '#d69547', WHITE = '#f4f2f6', GLASS = '#a9c9ec', FOAM = '#effdff';
const PEOPLE = ['#ef5b2e', '#ffd23f', '#4f7fd8', '#3fae6b', '#e85a8a', '#f4f2f6', '#9b6fd6'];

/** Thin skewed slab from p0→p1 in the XZ plane (used for the V-shaped wake). */
function slab(pb, x0, z0, x1, z1, width, y0, y1, color) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const fx = (x1 - x0) / len, fz = (z1 - z0) / len;
  const lx = fz * width * 0.5, lz = -fx * width * 0.5; // (lateral, up, forward) right-handed like (x, y, z)
  const c = [];
  for (let i = 0; i < 8; i++) {
    const [bx, bz] = i & 4 ? [x1, z1] : [x0, z0];
    const s = i & 1 ? 1 : -1;
    c.push([bx + lx * s, i & 2 ? y1 : y0, bz + lz * s]);
  }
  pb.hexa(c, color);
}

function buildBoat(rng) {
  const pb = new PartBuilder();
  const L = 20, W = 5.6;
  const stern = -L / 2, bowStart = L / 2 - 4, bowTip = L / 2 + 1.2;
  const mid = (stern + bowStart) / 2, len = bowStart - stern;
  pb.box(0, 0.3, mid, W, 1.6, len, HULL);
  const bow = [];
  for (let i = 0; i < 8; i++) {
    const front = i & 4;
    const half = front ? 0.35 : W / 2;
    bow.push([i & 1 ? half : -half, i & 2 ? 1.1 : -0.5, front ? bowTip : bowStart]);
  }
  pb.hexa(bow, HULL);
  pb.box(0, 0.85, mid, W + 0.06, 0.32, len - 0.2, STRIPE);
  pb.box(0, 1.16, mid + 0.6, W - 0.5, 0.12, len - 1.2, DECK);
  // stern cabin
  pb.box(0, 1.85, -5.2, W - 1.2, 1.3, 7.5, WHITE);
  pb.box(0, 1.95, -5.2, W - 1.14, 0.55, 7.2, GLASS);
  pb.box(0, 2.58, -5.2, W - 1.0, 0.16, 7.9, WHITE);
  // passengers on the open foredeck
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 4; i++) {
      if (rng() < 0.3) continue;
      const x = -1.8 + i * 1.2, z = 0.6 + row * 2.2;
      pb.box(x, 1.67, z, 0.45, 0.9, 0.4, PEOPLE[Math.floor(rng() * PEOPLE.length)]);
      pb.box(x, 2.27, z, 0.32, 0.3, 0.3, '#f2c9a8');
    }
  // V-shaped foam wake trailing the stern
  for (const s of [-1, 1]) slab(pb, s * (W / 2 - 0.3), stern, s * (W / 2 + 3.2), stern - 9, 0.55, 0.01, 0.04, FOAM);
  slab(pb, 0, stern, 0, stern - 6, 1.6, 0.01, 0.04, FOAM);
  return pb.build();
}

/** Architecture cruise boat (Chicago's First Lady / Wendella style): enclosed saloon, crowded top deck. */
function buildCruiser(rng, { hull, band, canopy }) {
  const pb = new PartBuilder();
  const L = 24, W = 6.2;
  const stern = -L / 2, bowStart = L / 2 - 4.5, bowTip = L / 2 + 1.4;
  const mid = (stern + bowStart) / 2, len = bowStart - stern;
  pb.box(0, 0.35, mid, W, 1.7, len, hull);
  const bow = [];
  for (let i = 0; i < 8; i++) {
    const front = i & 4;
    const half = front ? 0.4 : W / 2;
    bow.push([i & 1 ? half : -half, i & 2 ? 1.2 : -0.5, front ? bowTip : bowStart]);
  }
  pb.hexa(bow, hull);
  pb.box(0, 0.75, mid, W + 0.06, 0.34, len - 0.2, band);
  // enclosed lower saloon with a continuous window band
  pb.box(0, 1.95, mid - 0.6, W - 0.5, 1.7, len - 2.5, WHITE);
  pb.box(0, 2.1, mid - 0.6, W - 0.44, 0.75, len - 3, '#3a4a70');
  // open upper deck: railing, rows of seated passengers, canopy over the stern third
  pb.box(0, 2.86, mid - 0.6, W - 0.3, 0.12, len - 2.2, DECK);
  pb.box(0, 3.25, mid - 0.6, W - 0.2, 0.7, 0.08, WHITE);
  for (const sx of [-1, 1]) pb.box(sx * (W / 2 - 0.15), 3.25, mid - 0.6, 0.08, 0.7, len - 2.2, WHITE);
  for (let row = 0; row < 6; row++)
    for (let i = 0; i < 4; i++) {
      if (rng() < 0.25) continue;
      const x = -2 + i * 1.33, z = mid - 6.5 + row * 2.1;
      pb.box(x, 3.3, z, 0.45, 0.8, 0.4, PEOPLE[Math.floor(rng() * PEOPLE.length)]);
      pb.box(x, 3.85, z, 0.32, 0.3, 0.3, '#f2c9a8');
    }
  pb.box(0, 4.7, stern + 4, W - 0.2, 0.14, 7, canopy);
  for (const sx of [-1, 1]) for (const sz of [stern + 1, stern + 7]) pb.box(sx * (W / 2 - 0.4), 3.75, sz, 0.12, 1.8, 0.12, '#d8d6e4');
  for (const sd of [-1, 1]) slab(pb, sd * (W / 2 - 0.3), stern, sd * (W / 2 + 3.6), stern - 10, 0.6, 0.01, 0.04, FOAM);
  slab(pb, 0, stern, 0, stern - 7, 1.8, 0.01, 0.04, FOAM);
  return pb.build();
}

/** River water taxi in the iconic yellow and black: yellow hull and cabin, black rub band, windows and roof. */
function buildTaxi({ hull, band, roof, cabin = hull }) {
  const pb = new PartBuilder();
  const L = 14, W = 4.4;
  const stern = -L / 2, bowStart = L / 2 - 3, bowTip = L / 2 + 0.9;
  const mid = (stern + bowStart) / 2, len = bowStart - stern;
  pb.box(0, 0.3, mid, W, 1.5, len, hull);
  const bow = [];
  for (let i = 0; i < 8; i++) {
    const front = i & 4;
    const half = front ? 0.3 : W / 2;
    bow.push([i & 1 ? half : -half, i & 2 ? 1.05 : -0.45, front ? bowTip : bowStart]);
  }
  pb.hexa(bow, hull);
  pb.box(0, 0.0, mid, W + 0.05, 0.4, len - 0.2, band);
  // cabin with wraparound windows and a flat roof; small open stern deck with a rail
  pb.box(0, 1.75, mid + 0.6, W - 0.5, 1.5, len - 3.6, cabin);
  pb.box(0, 1.95, mid + 0.6, W - 0.44, 0.7, len - 4, '#1c2030'); // dark window band
  pb.box(0, 2.58, mid + 0.6, W - 0.3, 0.18, len - 3.2, roof);
  pb.box(0, 1.6, stern + 1.4, W - 0.4, 0.08, 0.08, band);
  const wake = new PartBuilder(); // its own mesh: gone while the taxi sits at a stop
  for (const sd of [-1, 1]) slab(wake, sd * (W / 2 - 0.2), stern, sd * (W / 2 + 2.6), stern - 7, 0.45, 0.01, 0.04, FOAM);
  return { ...pb.build(), wake: wake.build() };
}
const RUNS = [7, 21]; // water-taxi service hours (Chicago time)
// the lake run: from the pontoon on Navy Pier's south face, east between the pier and the harbour breakwaters,
// round their end, down the open lake and in to the pontoon on the causeway by the Adler (checked clear of land)
const LAKE_RUN = [[1560, -568], [1700, -528], [1900, -515], [2030, -470], [2075, -330], [2070, 0], [1980, 420], [1720, 850], [1520, 1150], [1440, 1340], [1420, 1432]];
// the North Branch basin west of Wolf Point: a short architecture-tour loop that runs under the Orleans
// St bridge (the only crossing no main-river loop reaches). Points checked against the water polygons.
// (its east turn stands well clear of the main loops' west turn, so the two never swing through each other)
const NORTH_BRANCH_RUN = [[-715, -204.3], [-800, -198], [-856, -192], [-872, -180], [-856, -168], [-800, -172], [-715, -178.4]];
const LAKE_DOCKS = [{ x: 1561, z: -586, along: 'x', land: -1 }, { x: 1420, z: 1450, along: 'x', land: 1 }]; // pontoon centres; land = the shore side (±z)

/** The two lake-run stops: a pontoon with fenders, piles and a stair up the wall, a yellow ticket booth and sign. */
function buildLakeDocks() {
  const pb = new PartBuilder(), Y = WATER_Y, deckTop = Y + 0.6;
  for (const d of LAKE_DOCKS) {
    const { x, z, land } = d;
    pb.box(x, Y + 0.3, z, 22, 0.6, 4, '#d9d3c6'); // the deck
    pb.box(x, Y + 0.12, z - land * 2.05, 22, 0.24, 0.3, '#1a1c24'); // fender strip (water side)
    pb.box(x, Y + 0.62, z - land * 1.85, 22, 0.06, 0.25, '#ffcc12'); // yellow edge
    for (const dx of [-10, 0, 10]) pb.box(x + dx, Y + 0.6, z - land * 2.3, 0.45, 3.2, 0.45, '#4a4652'); // piles
    // the stair up the wall: ten steps from the deck to the quay, grounded at the top, with sloped handrails
    const nStair = 10, sw = 0.8, stairZ = z + land * 2.2;
    const stairTop = groundAt(x - 11.2 - nStair * sw, stairZ);
    const stepH = Math.max(0.2, (stairTop - deckTop) / nStair);
    for (let k = 0; k < nStair; k++) {
      const cx = x - 11.2 - k * sw, top = deckTop + (k + 1) * stepH;
      pb.box(cx, top - (stepH + 0.06) / 2, stairZ, sw, stepH + 0.06, 1.6, '#c9c3b6');
    }
    for (const dz of [-0.85, 0.85]) {
      const cz = stairZ + dz, x0 = x - 11.2 - nStair * sw, x1 = x - 11.2;
      const y0 = deckTop + stepH + 0.85, y1 = stairTop + 0.85, c = [];
      for (let i = 0; i < 8; i++) {
        const bx = i & 1 ? x1 : x0, by = i & 1 ? y1 : y0;
        c.push([bx, by + (i & 2 ? 0.08 : 0), cz + (i & 4 ? 0.04 : -0.04)]);
      }
      pb.hexa(c, '#2a2a34');
    }
    // on the quay: the ticket booth (yellow, black roof) and the sign, each standing on the ground
    const qz = z + land * 6.5, by = groundAt(x + 4, qz), sy = groundAt(x - 4, qz);
    pb.box(x + 4, by + 1.3, qz, 2.6, 2.6, 2.2, '#ffcc12');
    pb.box(x + 4, by + 2.725, qz, 3.2, 0.25, 2.8, '#1a1c24');
    pb.box(x + 4, by + 1.5, qz - land * 1.12, 1.6, 0.9, 0.05, '#2a3350'); // its window
    pb.box(x - 4, sy + 1.5, qz, 0.18, 3, 0.18, '#2a2a34');
    pb.box(x - 4, sy + 3.2, qz, 2.4, 0.9, 0.12, '#ffcc12');
    pb.box(x - 4, sy + 3.2, qz, 1.8, 0.3, 0.14, '#1a1c24');
  }
  const m = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
  m.name = 'lake-taxi-docks';
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
const OUT_OF_SIGHT = 260; // m from the player before a berthless taxi may vanish (or come back)

const lengthOf = (pts) => pts.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);
/** Drop `d` metres from both ends of a polyline. */
function trim(pts, d) {
  const L = lengthOf(pts);
  if (L < 2 * d + 20) return pts;
  const out = [];
  let acc = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i) acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (acc >= d && acc <= L - d) out.push(pts[i]);
  }
  return out.length >= 2 ? out : pts;
}
/** Chaikin smoothing so the boats glide instead of zig-zagging along the scanned centreline. */
function smooth(pts, iterations) {
  for (let k = 0; k < iterations; k++) {
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      out.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}
/** Closed loop: up one side of the channel, round the end, back down the other side. */
function loopAround(pts, lane) {
  const fwd = offsetPolyline(pts, lane), back = offsetPolyline(pts, -lane).reverse();
  const cap = (p, q) => {
    const L = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1;
    return [p[0] + ((p[0] - q[0]) / L) * lane * 0.8, p[1] + ((p[1] - q[1]) / L) * lane * 0.8];
  };
  const n = pts.length;
  return [...fwd, cap(pts[n - 1], pts[n - 2]), ...back, cap(pts[0], pts[1])].flat();
}

export class Boats {
  constructor(scene, map, seed = 77, docks = []) {
    const rng = mulberry32(seed);
    // keep each route on the longest stretch of centreline that is open water with room either side
    // (the scanned Main Branch line runs on past the river mouth into the lock area)
    const wet = (x, z) => map.water.some((w) => inPoly(x, z, w));
    const onWater = (pts) => {
      let best = [], cur = [];
      for (let i = 0; i < pts.length; i++) {
        const [x, z] = pts[i], [nx, nz] = pts[Math.min(pts.length - 1, i + 1)], [px, pz] = pts[Math.max(0, i - 1)];
        const L = Math.hypot(nx - px, nz - pz) || 1, rx = -(nz - pz) / L, rz = (nx - px) / L;
        const ok = [-17, 0, 17].every((l) => wet(x + rx * l, z + rz * l));
        if (ok) cur.push(pts[i]);
        else { if (cur.length > best.length) best = cur; cur = []; }
      }
      return cur.length > best.length ? cur : best;
    };
    const lines = [map.river.main, map.river.branch].filter((l) => l && l.length >= 2).map((l) => smooth(trim(onWater(smooth(l, 2)), 20), 2)).filter((p) => lengthOf(p) >= 120);
    // the Main Branch loops turn round short of Wolf Point: the flotilla swings into the South Branch there, and
    // the North Branch run (below) has the water by Orleans St
    if (lines[0] && map.river.main?.length) {
      const [wx, wz] = map.river.main.reduce((a, q) => (q[0] < a[0] ? q : a));
      const west = Math.hypot(lines[0][0][0] - wx, lines[0][0][1] - wz) < Math.hypot(lines[0].at(-1)[0] - wx, lines[0].at(-1)[1] - wz);
      const pts = west ? lines[0] : lines[0].slice().reverse();
      let acc = 0, i = 1;
      while (i < pts.length - 2 && acc < 70) { acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); i++; }
      lines[0] = west ? pts.slice(i - 1) : pts.slice(i - 1).reverse();
    }
    // (keep-right lanes, far enough apart that a taxi overtakes a tour boat with water between them; the
    // flotilla takes the middle of the channel)
    const tourLoops = lines.map((pts) => new Polyline(loopAround(pts, 8), true));
    const taxiLoops = lines.map((pts) => new Polyline(loopAround(pts, 15), true));
    const make = (built, name) => {
      const g = assembleVehicle(built);
      g.name = name;
      if (built.wake) { const w = new THREE.Mesh(built.wake.geometry, vehicleMaterial()); w.name = 'wake'; g.add(w); g.userData.wake = w; }
      scene.add(g);
      return g;
    };
    // two fleets: four architecture tours and four yellow-and-black water taxis
    const CRUISE = [
      { hull: WHITE, band: '#22305c', canopy: '#22305c' }, // white and navy
      { hull: '#2f63c9', band: WHITE, canopy: '#2f63c9' }, // blue
      { hull: WHITE, band: '#1f7a5a', canopy: '#1f7a5a' }, // white and green
    ];
    const TAXI = { hull: '#ffcc12', band: '#1a1c24', roof: '#1a1c24' };
    this.boats = [];
    // (each on the river's fleet, boat-traffic.js: its footprint, so nothing sails through it, and where its
    // loop takes it next, so other boats can look ahead along it)
    const add = (path, s, speed, group, taxi = false) => {
      const b = {
        path, s, speed, cruise: speed, group, taxi, dwell: 0, phase: this.boats.length * 1.7, lastStop: -1, berth: null, moored: false, hidden: false, off: 0,
        ship: fleet.add({ id: group.name, rank: taxi ? 1 : 2, ...(taxi ? { hl: 7.2, hw: 2.3 } : /tour-0/.test(group.name) ? { hl: 10.2, hw: 2.9 } : { hl: 12.2, hw: 3.2 }) }),
      };
      const q = {};
      b.ship.at = (t, out) => {
        b.path.sample(b.s + b.speed * t, q);
        out.x = q.x - q.dz * b.off; out.z = q.z + q.dx * b.off; out.hx = q.dx; out.hz = q.dz;
      };
      this.boats.push(b);
    };
    const main = tourLoops[0], branch = tourLoops[1];
    if (main) {
      const L = main.length;
      add(main, 40, 4.2, make(buildBoat(rng), 'architecture-tour-0'));
      add(main, 40 + L / 3, 4.2, make(buildCruiser(rng, CRUISE[0]), 'architecture-tour-1'));
      add(main, 40 + (2 * L) / 3, 4.2, make(buildCruiser(rng, CRUISE[1]), 'architecture-tour-2'));
    }
    if (branch) add(branch, 30, 3.8, make(buildCruiser(rng, CRUISE[2]), 'architecture-tour-3'));
    // the North Branch run: keeps a tour boat crossing under Orleans St for the bridge egg to meet
    const north = new Polyline(loopAround(NORTH_BRANCH_RUN, 6), true);
    add(north, 70, 4.2, make(buildCruiser(rng, CRUISE[1]), 'architecture-tour-4'));
    const taxiMain = taxiLoops[0], taxiBranch = taxiLoops[1];
    if (taxiMain) {
      const L = taxiMain.length;
      for (let k = 0; k < 3; k++) add(taxiMain, 10 + (k * L) / 3, 6.5, make(buildTaxi(TAXI), `water-taxi-${k}`), true);
    }
    if (taxiBranch) add(taxiBranch, 20, 6.2, make(buildTaxi(TAXI), 'water-taxi-3'), true);
    // the lake run (once the Museum Campus is on the map): two taxis, one starting at each stop
    if (map.landmarks?.some((l) => l.kind === 'adler')) {
      const lake = new Polyline(loopAround(smooth(LAKE_RUN, 2), 10), true), q = {};
      lake.stops = LAKE_DOCKS.map((d) => {
        let best = 0, bd = Infinity;
        for (let s = 0; s < lake.length; s += 1) { lake.sample(s, q); const dd = (q.x - d.x) ** 2 + (q.z - d.z) ** 2; if (dd < bd) { bd = dd; best = s; } }
        return best;
      });
      add(lake, lake.stops[0], 8.5, make(buildTaxi(TAXI), 'water-taxi-4'), true);
      add(lake, lake.stops[1], 8.5, make(buildTaxi(TAXI), 'water-taxi-5'), true);
      this.lakeLoop = lake;
      scene.add(buildLakeDocks());
    }
    // taxi stops: Riverwalk pontoons + the north-bank stop by Michigan Ave
    const stops = [...docks];
    const mainLine = map.river.main;
    if (mainLine?.length) {
      const near = mainLine.reduce((b, q) => (Math.abs(q[0] - 170) < Math.abs(b[0] - 170) ? q : b));
      stops.push({ x: near[0] + 25, z: near[1] - 14 });
    }
    const tmp = {};
    for (const loop of [taxiMain, taxiBranch].filter(Boolean)) {
      loop.stops = [];
      for (const d of stops) {
        let best = 0, bd = Infinity;
        for (let s = 0; s < loop.length; s += 2) { loop.sample(s, tmp); const dd = (tmp.x - d.x) ** 2 + (tmp.z - d.z) ** 2; if (dd < bd) { bd = dd; best = s; } }
        if (bd < 22 * 22) loop.stops.push(best);
      }
    }
    this.t = 0;
    this._p = {};
    this.fleet = fleet; // (the river's rules of the road: for the inspector)
    this.update(0);
  }

  /** `hour` = Chicago hour being shown (fractional; taxis run all day without it); `player` = for out-of-sight moves. */
  update(dt, { hour = null, player = null } = {}) {
    this.t += dt;
    const p = this._p;
    const running = hour == null || (hour >= RUNS[0] && hour < RUNS[1]);
    const far = (b) => !player || Math.hypot(b.group.position.x - player.x, b.group.position.z - player.z) > OUT_OF_SIGHT;
    let launch = 0;
    if (hour != null && !this.clocked) { // first look at the clock: loading at night finds them already tied up
      this.clocked = true;
      if (!running) for (const b of this.boats) {
        if (!b.taxi) continue;
        const taken = new Set(this.boats.filter((o) => o !== b && o.path === b.path && o.berth != null).map((o) => o.berth));
        const st = (b.path.stops ?? []).find((q) => !taken.has(q));
        if (st != null) { b.berth = st; b.s = st; b.moored = true; b.speed = 0; } else { b.hidden = true; b.group.visible = false; }
      }
    }
    for (const b of this.boats) {
      if (!b.taxi) continue;
      if (running) {
        if (b.hidden && far(b)) { b.hidden = false; b.group.visible = true; } // back on the water, unseen
        if (b.moored) { b.moored = false; b.lastStop = b.berth; b.berth = null; b.dwell = 3 + launch++ * 7; } // cast off, staggered
      } else if (!b.moored && !b.hidden && b.berth == null) {
        // closing time: the next stop ahead that no other taxi has claimed; none free → slip away unseen
        const P = b.path.length, taken = new Set(this.boats.filter((o) => o !== b && o.path === b.path && o.berth != null).map((o) => o.berth));
        const free = (b.path.stops ?? []).filter((st) => !taken.has(st)).sort((x, y) => (((x - b.s) % P) + P) % P - ((((y - b.s) % P) + P) % P));
        if (free.length) b.berth = free[0];
        else if (far(b)) { b.hidden = true; b.group.visible = false; }
      }
    }
    for (const b of this.boats) {
      b.ship.active = !b.hidden;
      if (b.hidden) continue;
      const P = b.path.length;
      // keep station behind the boat ahead on the same loop
      let gap = Infinity;
      for (const o of this.boats) if (o !== b && o.path === b.path && !o.hidden) gap = Math.min(gap, (((o.s - b.s) % P) + P) % P);
      let target = b.cruise;
      if (gap < 45) target = Math.min(target, Math.max(0, (gap - 25) * 0.25));
      if (b.taxi && !running && b.berth != null) { // heading in to tie up for the night
        const d = (((b.berth - b.s) % P) + P) % P;
        if (b.moored || d < 0.6) { b.moored = true; target = 0; b.speed = 0; }
        else if (d < 35) target = Math.min(target, Math.max(0.4, Math.sqrt(2 * 0.6 * d)));
      } else if (b.taxi && b.path.stops) { // water taxis call at their stops
        if (b.dwell > 0) { b.dwell -= dt; target = 0; }
        else for (const st of b.path.stops) {
          const d = (((st - b.s) % P) + P) % P;
          if (d < 35 && st !== b.lastStop) target = Math.min(target, Math.max(0.4, Math.sqrt(2 * 0.6 * d)));
          if (d < 0.6 && st !== b.lastStop) { b.dwell = 6; b.lastStop = st; b.speed = 0; }
        }
      }
      target = fleet.limit(b.ship, target); // nothing in the water ahead
      // and nothing that outranks it coming through the water its own path swings across in the next moments
      if (target > 0) {
        const ahead = this._ahead ?? (this._ahead = Array.from({ length: 10 }, () => ({}))), v = Math.max(b.speed, 2);
        for (let i = 0; i < ahead.length; i++) {
          const t = (i + 1) * 0.6;
          b.path.sample(b.s + v * t, p);
          Object.assign(ahead[i], { x: p.x - p.dz * b.off, z: p.z + p.dx * b.off, hx: p.dx, hz: p.dz, t });
        }
        const tc = fleet.conflict(b.ship, ahead);
        if (tc < Infinity) target = Math.min(target, Math.max(0, (tc - 1.5) * 0.8));
      }
      b.speed += Math.max(-1.5, Math.min(0.8, target - b.speed)) * dt * 2;
      b.speed = Math.max(0, Math.min(b.speed, target + 0.3));
      b.s += b.speed * dt;
      b.path.sample(b.s, p);
      // standing off the lane to let a boat by (and easing back once it's past)
      const off = b.moored || b.dwell > 0 ? 0 : fleet.dodge(b.ship, b.off);
      b.off += Math.max(-1.6 * dt, Math.min(1.6 * dt, off - b.off));
      p.x += -p.dz * b.off;
      p.z += p.dx * b.off;
      Object.assign(b.ship, { x: p.x, z: p.z, hx: p.dx, hz: p.dz, speed: b.speed, active: true });
      const g = b.group;
      if (g.userData.wake) g.userData.wake.visible = b.speed > 0.6;
      g.position.set(p.x, WATER_Y, p.z);
      g.rotation.set(Math.sin(this.t * 0.8 + b.phase) * 0.012, Math.atan2(p.dx, p.dz), Math.sin(this.t * 1.1 + b.phase) * 0.02);
    }
  }

  positions() {
    return this.boats.map((b) => b.group.position);
  }
}
