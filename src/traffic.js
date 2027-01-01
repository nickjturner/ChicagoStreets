// traffic.js — synchronized traffic signals + AI cars (cabs, sedans, delivery vans) driving the
// real OSM street graph: lane-following on actual street polylines, one-way rules, stops at the
// real signalised junctions, queueing behind each other / the player, and recycling around the
// player so the streets always feel busy: a pool whose size follows the road the player is on, the
// passed cars brought back out ahead of them (never in shot), a lighter step for the far ones.
import { SEE_FAR } from './sight.js';
import { buildCarModel } from './car.js';
import { carRanges } from './car-hq.js';
import { mulberry32 } from './mapData.js';
import { groundAt } from './terrain.js';
import { Polyline, quadBezier, cubicBezier, offsetPolyline } from './path.js';

const TALL_ONLY = (it) => it.tag === 'tall';
const NO_CUT = (it) => !it.tag?.cut;
import { showSignal } from './materials.js';

export class Signals {
  constructor() {
    this.phases = [
      { NS: 'G', EW: 'R', t: 9 },
      { NS: 'Y', EW: 'R', t: 2 },
      { NS: 'R', EW: 'R', t: 1.2 },
      { NS: 'R', EW: 'G', t: 9 },
      { NS: 'R', EW: 'Y', t: 2 },
      { NS: 'R', EW: 'R', t: 1.2 },
    ];
    this.i = 0;
    this.t = 0;
    this.apply();
  }
  update(dt) {
    this.t += dt;
    while (this.t >= this.phases[this.i].t) {
      this.t -= this.phases[this.i].t;
      this.i = (this.i + 1) % this.phases.length;
      this.apply();
    }
  }
  apply() {
    const p = this.phases[this.i];
    showSignal('NS', p.NS);
    showSignal('EW', p.EW);
  }
  state(axis) {
    return this.phases[this.i][axis];
  }
}

// missions start and end at least a block from the boundary freight track (user): chases steer clear of it
export const BOUNDARY_CLEAR = 120; // m (a Chicago block is ~100 m)

// --- the traffic pool -----------------------------------------------------------------------------
// Ordinary traffic is one pool of vehicles, and how many of them are out on the streets follows the road the
// player is on (TrafficSystem.zone): a quiet side street keeps ZONE_CARS.side about, the Loop / Michigan / Wacker
// more, Lake Shore Drive and the big boulevards the most (× `density`: phones run fewer). The pool is listed in the
// order it comes out — the side-street mix first, then the downtown extras, then the arteries' commuters — so
// whatever the count, the mix holds (and the ambulance is always among the first out).
// Saturated toy paints: they pop against the lavender asphalt and pastel blocks (but car colours: no purples or pinks).
export const ZONE_CARS = { side: 16, downtown: 30, artery: 45 };
const ZONES = ['side', 'downtown', 'artery']; // by road tier (tierOf)
const TAXI = { kind: 'taxi', color: '#ffcc12' }, BUS = { kind: 'bus', color: '#f4f6fa' };
const SEDAN = ['#21b864', '#3a74ff', '#f7f4fb', '#b8323f', '#2b2d38', '#14c4e8'].map((color) => ({ kind: 'sedan', color }));
const VAN = ['#ff8414', '#3a68ff', '#d0462f'].map((color) => ({ kind: 'van', color }));
const SUV = ['#e5483d', '#1fae9c', '#f2f0f6', '#2d6fd6'].map((color) => ({ kind: 'suv', color }));
const PICKUP = ['#c8323c', '#1f9e5a', '#2d6fd6'].map((color) => ({ kind: 'pickup', color }));
// a CFD ambulance going about the city between calls (no lights): ambulances are regulars on the streets
const AMBULANCE = { kind: 'ambulance', color: '#f4f4f0' };
const FLEET = [
  // side streets (16): cabs, sedans, SUVs, a pickup, delivery vans, the ambulance and two CTA buses on the bus-stop avenues
  TAXI, SUV[0], VAN[0], SEDAN[1], TAXI, BUS, PICKUP[0], AMBULANCE, TAXI, VAN[1], SEDAN[3], SUV[1], TAXI, BUS, VAN[2], SEDAN[5],
  // downtown (+14): more cabs and buses
  TAXI, SEDAN[0], BUS, SUV[2], VAN[0], TAXI, SEDAN[2], PICKUP[1], TAXI, BUS, SEDAN[4], VAN[1], TAXI, SUV[3],
  // arteries (+18): the commuters
  SEDAN[0], SUV[1], TAXI, SEDAN[2], VAN[2], PICKUP[2], BUS, TAXI, SUV[0], SEDAN[5], SEDAN[1], TAXI, VAN[0], SUV[2], BUS, PICKUP[0], TAXI, SEDAN[3],
];
// (the winter salt / plow truck is not in the pool: plow-patrol.js puts one out on the main routes, on the same
// schedule as the flatbed pipe truck)
const BUS_ROADS = new Set(['primary', 'secondary', 'tertiary', 'trunk']);

// Road tiers: 2 = an artery (Lake Shore Drive and its ramps, the big boulevards), 1 = a downtown avenue (Michigan,
// Wacker, the wide primary / secondary streets), 0 = a side street. The player's zone is the highest tier within
// ZONE_REACH of them (anywhere in the Loop counts as downtown).
const ARTERY_CLS = new Set(['trunk', 'trunk_link', 'motorway', 'motorway_link']);
const ARTERY_NAME = /Lake Shore|Columbus Dr|Ida B\. Wells|Congress Pkwy|Roosevelt Rd/;
const AVENUE_NAME = /Michigan Ave|Wacker/;
const ZONE_REACH = 16; // m
const ZONE_UP = 1, ZONE_DOWN = 3.5; // s a new zone has to hold before the count follows it (up quickly, down slowly)
// Where recycled traffic comes back (m from the player): mostly out ahead in the direction of travel, the rest
// anywhere round about. Where the view ahead is open (Lake Shore Drive, Michigan by Grant Park) the near band is
// all in plain sight, so the cars come in at the far end of the road instead, just past where sight.js stops
// counting anything as seen, and are kept while the road brings them in.
const SPAWN = {
  ahead: 0.8, near: [110, 190], cone: Math.cos((65 * Math.PI) / 180), ring: [110, 200],
  far: [SEE_FAR + 15, SEE_FAR + 140], farCone: Math.cos((30 * Math.PI) / 180), keep: SEE_FAR + 160,
  // the far band takes a car only where nothing going its way is within `space` m along that carriageway (`side`
  // m across): passed cars come back one by one as the road brings the band in, so the open road ahead fills
  // evenly to the horizon instead of in blocks with bare road between (user, 2026-12-21)
  space: 45, side: 25,
  behind: 175, gone: 230, // recycled once this far behind (out of sight), or this far off any other way
  // the player's own road out ahead past the near band: out of frame until the open-road tilt brings the horizon in
  // (slower, turning onto it), so cars put there are already on the road when it shows
  mid: [190, 600], midCone: Math.cos((35 * Math.PI) / 180),
  keepCone: Math.cos((35 * Math.PI) / 180), // kept out ahead (not recycled) inside this cone, to `keep` m
  perTick: 4, // cars put out a pass at most (the rest wait, out of sight, for the next: no bursts)
  margin: 0.03, // rad: the sight test's slack (the last frame's camera has moved since: plus twice its last swing,
  //               sight.js): a spot this near the edge of the frame, or of a building, counts as seen
};
const SPOT_STEP = 12; // m between candidate spots along a street
const CELL = 50; // m: the spatial index's squares
const FAR = 110; // m: past this (or hidden behind the buildings) a car only looks out for its own street's traffic
const TICK = 0.5; // s between the pool's bookkeeping passes
// per player zone: how strongly each road tier draws the cars (× the lanes it has); the player's own road (by name,
// whichever way it's signed) draws CORRIDOR × more, so its hidden stretches and far end fill first
const TIER_PULL = [[1, 1.5, 1.5], [1, 4, 3], [0.4, 2, 10]];
const CORRIDOR = 3;
const roadKey = (name) => (name ?? '').replace(/^[NSEW] /, '').replace(/.*Lake Shore.*/, 'Lake Shore');
const OUTRUN = 13; // m/s: the player going faster than this outruns the traffic: nothing comes back out behind them
// the multi-lane arteries keep moving: a touch quicker, a brisker launch, and an amber is run if it can be
const ARTERY_CRUISE = 1.1, ARTERY_LAUNCH = 1.25;
// Following distance (user, 2026-12-21: "in real life cars give 2–5 m gap when stopped and this increases for moving
// cars"): each car keeps its own bumper gap when stopped (m) plus its own time gap while moving (s), and brakes for
// it at a comfortable rate (m/s²) — never the 1.4 m nose-to-tail of before.
const FOLLOW = { gap: [2, 4.5], headway: [1.1, 1.6], brake: 6 };
// Nobody ever squeezes through another car (user, 2026-12-21: "don't let cars ghost through. If the car at the front is
// deadlocked, then the ones behind should wait and honk" — the pool clears it all away once the player has gone):
// held up this long with a jam at the front of its queue (not the lights, a bus stop, a lifting bridge), a car honks
// every so often — and leans on it more the longer it's been stuck (user, 2026-12-21: "honks get longer and more
// frequent the longer a car is stuck, from polite toots to a 5-second blast", then "reduce the first toot to 2s, and
// the longer starts at 10s"): a polite toot at `after` s, the gaps closing to `gapFurious` and the honks lengthening
// to long blasts, then from `furious` s mostly `blast`-s blasts. Its temper (car.jamT) keeps counting while the queue
// creeps forward and only cools once it's driving freely. No more than `blasts` long blasts sound at once. A car
// held at the junction itself (giving way, no room past it) counts as a jam after `waitJam` s.
const HONK = { after: 2, furious: 10, gap: [1.5, 3.5], gapFurious: [0.5, 1.6], blast: 5, blasts: 2, waitJam: 8, range: 110, spacing: 0.35 };

/** Flat point list of a polyline between arc lengths s0..s1. */
function subPolyline(pl, s0, s1) {
  const a = {}, out = [];
  pl.sample(s0, a);
  out.push(a.x, a.z);
  for (let i = 1; i < pl.n - 1; i++) if (pl.cum[i] > s0 + 0.05 && pl.cum[i] < s1 - 0.05) out.push(pl.p[i * 2], pl.p[i * 2 + 1]);
  pl.sample(s1, a);
  out.push(a.x, a.z);
  return out;
}

export class TrafficSystem {
  /** `density`: the share of ZONE_CARS to put out (phones run fewer: main.js). */
  constructor(scene, map, signals, seed = 4242, { density = 1 } = {}) {
    this.scene = scene;
    this.map = map;
    this.nodes = map.nodes;
    this.signals = signals;
    this.wallDist = map.freight?.wallDist ?? null; // metres to the boundary track (suspects keep away from it)
    this.rng = mulberry32(seed);
    // directed AI graph: out[node] = [{edge, dir, to}]
    this.out = map.nodes.map(() => []);
    this.directed = [];
    // street racers ignore one-way signs: outAll / directedAll carry both directions of every street
    this.outAll = map.nodes.map(() => []);
    this.directedAll = [];
    for (const e of map.edges) {
      if (!e.ai || e.len < 8) continue;
      for (const dir of [1, -1]) {
        const from = dir > 0 ? e.a : e.b, to = dir > 0 ? e.b : e.a;
        const d = { edge: e, dir, to };
        this.outAll[from].push(d);
        this.directedAll.push(d);
        if ((dir === 1 && e.one === -1) || (dir === -1 && e.one === 1)) continue;
        this.out[from].push(d);
        this.directed.push(d);
      }
    }
    this.markTraps();
    this.laneCache = new Map();
    this.obstacles = []; // { x, z, ux, uz, hw, hd, y?, ix?, iz? }: roadblocks (the crane's pipe drop, a lifting bridge's
    // gates: those only for cars heading in along ix / iz) that ordinary cars stop at — and emergency vehicles at a bridge
    this.closures = []; // { edge, test(x, z) }: closed stretches of a street that ambient traffic never enters or spawns in
    this.density = Math.max(0, Math.min(1.5, density));
    const poolSize = Math.min(FLEET.length, Math.round(FLEET.length * this.density));
    this.cars = FLEET.slice(0, poolSize).map((spec, i) => {
      const model = buildCarModel(spec.kind, spec.color);
      model.root.visible = false;
      model.root.userData.ownLayers = true; // (cull sets its meshes' layers: draw-distance.js's watch leaves them be)
      scene.add(model.root);
      const van = spec.kind === 'van', bus = spec.kind === 'bus', plow = spec.kind === 'plow', amb = spec.kind === 'ambulance';
      const suv = spec.kind === 'suv', pickup = spec.kind === 'pickup';
      const offsets = bus ? [4.5, 1.5, -1.5, -4.5] : plow ? [3.0, 1.0, -1.0, -3.0] : amb ? [2.0, 0.65, -0.65, -2.0] : van ? [1.6, -0.2, -1.9]
        : suv ? [1.55, 0, -1.55] : pickup ? [1.65, -0.1, -1.75] : [1.45, 0, -1.45];
      const meshes = [];
      model.root.traverse((o) => { if (o.isMesh) { meshes.push(o); o.userData.casts = o.castShadow; } }); // (cull: back to its own once near again)
      return {
        id: i,
        pool: true, // ordinary traffic: the pool's to put out, recycle and stand down (the rest belong to their owners)
        meshes, // (drawn / shadow only / not at all: cull)
        standIn: false, // wearing the stand-in (car-hq.js setFar), and
        casting: true, // casting a shadow: both by the distance from the camera (cull)
        tall: bus || plow || amb ? 3.6 : van ? 2.6 : suv ? 2.3 : pickup ? 2.1 : 1.8,
        kind: spec.kind,
        bus,
        plow,
        model,
        half: model.length / 2,
        offsets,
        cruise: bus ? 8.5 + this.rng() * 1.5 : plow ? 9 + this.rng() : (spec.kind === 'taxi' ? 14 : van || amb ? 11.5 : 12.5) + this.rng() * 2.5,
        accel: bus || plow ? 3.2 : 6.5,
        mass: bus ? 5 : plow ? 4 : amb ? 2 : van || pickup ? 1.6 : suv ? 1.5 : 1,
        gap0: FOLLOW.gap[0] + this.rng() * (FOLLOW.gap[1] - FOLLOW.gap[0]) + (bus || plow ? 1 : 0), // m: its gap when stopped
        headway: FOLLOW.headway[0] + this.rng() * (FOLLOW.headway[1] - FOLLOW.headway[0]) + (bus || plow ? 0.3 : 0), // s: and when moving
        knock: null, // set while a hard hit has the car sliding free of its lane
        soft: 0,     // seconds of gentle spring while it eases back into its lane
        pull: 0,
        dwell: 0,
        served: null,
        pos: { x: 0, z: 0, dx: 0, dz: 1 },
        bump: { x: 0, z: 0, vx: 0, vz: 0 },
        circles: offsets.map(() => ({ x: 0, z: 0, r: bus ? 1.38 : plow ? 1.3 : van || amb ? 1.2 : pickup ? 1.18 : suv ? 1.16 : 1.12 })),
        speed: 0,
        stuck: 0,
        ghost: 0,
        path: null,
      };
    });
    this.pool = this.cars.slice();
    this.respawnClock = 0;
    this.clock = 0;
    this.sirenCars = []; // ambient emergency vehicles with their sirens going this frame
    this.kerbStops = []; // … and the ones standing at the kerb (kerbPass)
    this.recoveryZones = []; // crane-recovery scenes: blocked kerb lanes and the open lane to merge into
    this.byEdge = new Map(); // this step: the cars on each street (the far cars' lighter look-out)
    this.statics = []; // … and everything standing or sliding loose (parked, knocked)
    this._near = [];
    this._a = {};
    this._b = {};
    // the pool's bookkeeping: the player's road zone, how many cars it wants out, what the spawner has been doing
    this.zone = 0;
    this.zoneName = ZONES[0];
    this.zoneHold = 0;
    this.road = ''; // the player's street (roadKey): its stretches draw the cars (CORRIDOR)
    this.activeTarget = 0;
    this.openUntil = -1; // the view ahead is open (the near band all in sight) until then: the far band is in use
    this.honks = []; // traffic horns this step, for main.js to sound: { x, z, y, pitch, notes: [[start, length] s…] }
    this.lastHonk = -1;
    this.stats = { honks: 0, ahead: 0, mid: 0, far: 0, ring: 0, pack: 0, failed: 0, inSight: 0, waiting: 0, recycled: 0, out: 0, back: 0 };
    this.buildIndex();
  }

  // --- the spatial index: road tiers, candidate spots, street segments ------------------------------
  /** A street's name as a road (roadKey): N / S Michigan Ave are one road, as is every stretch of Lake Shore Drive. */
  roadOf(e) {
    let k = this.roadKeys.get(e);
    if (k == null) this.roadKeys.set(e, (k = roadKey(e.name)));
    return k;
  }

  /** Tier of a street: 2 artery, 1 downtown avenue, 0 side street (see ARTERY_CLS / AVENUE_NAME). */
  tierOf(e) {
    let t = this.tiers.get(e);
    if (t != null) return t;
    const name = e.name ?? '', two = !e.one;
    if (ARTERY_CLS.has(e.cls) || ARTERY_NAME.test(name)) t = 2;
    else if (AVENUE_NAME.test(name) || ((e.cls === 'primary' || e.cls === 'secondary') && e.lanes >= (two ? 4 : 3))) t = 1;
    else t = 0;
    this.tiers.set(e, t);
    return t;
  }

  /**
   * File every directed street's candidate spawn spots (each SPOT_STEP m along its first 80 %, where a car may be
   * put: clear of the queue at the far junction) and every street segment (the zone test) by CELL m square.
   */
  buildIndex() {
    this.tiers = new Map();
    this.roadKeys = new Map();
    this.spots = new Map();
    this.segs = new Map();
    const key = (i, j) => (i + 2048) * 4096 + (j + 2048);
    this.cellKey = key;
    const file = (grid, i, j, v) => { const k = key(i, j); let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(v); };
    const centre = new Map(), c = {};
    for (const d of this.directed) {
      const e = d.edge;
      if (d.trap || e.len < 12) continue;
      let pl = centre.get(e);
      if (!pl) centre.set(e, (pl = new Polyline(e.pts.flat())));
      const tier = this.tierOf(e), lanes = this.lanesFor(e).length;
      const n = Math.max(1, Math.round((e.len * 0.8) / SPOT_STEP));
      for (let k = 0; k < n; k++) {
        const f = ((k + 0.5) / n) * 0.8; // share of the lane's length, from its start (the way it's driven)
        pl.sample((d.dir > 0 ? f : 1 - f) * pl.length, c);
        file(this.spots, Math.floor(c.x / CELL), Math.floor(c.z / CELL), { d, f, x: c.x, z: c.z, tier, lanes, road: roadKey(e.name) });
      }
    }
    for (const e of this.map.edges) {
      if (!e.ai || e.len < 8) continue;
      const tier = this.tierOf(e);
      for (let k = 1; k < e.pts.length; k++) {
        const [x0, z0] = e.pts[k - 1], [x1, z1] = e.pts[k], s = { x0, z0, x1, z1, tier, road: roadKey(e.name) };
        const i0 = Math.floor((Math.min(x0, x1) - ZONE_REACH) / CELL), i1 = Math.floor((Math.max(x0, x1) + ZONE_REACH) / CELL);
        const j0 = Math.floor((Math.min(z0, z1) - ZONE_REACH) / CELL), j1 = Math.floor((Math.max(z0, z1) + ZONE_REACH) / CELL);
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) file(this.segs, i, j, s);
      }
    }
    this._cand = [];
    this._cum = [];
  }

  /**
   * The tier of the busiest street within ZONE_REACH of (x, z) — and anywhere in the Loop is downtown at least.
   * Also notes the nearest street's name (`this._road`).
   */
  zoneAt(x, z) {
    let tier = 0, best = ZONE_REACH;
    this._road = '';
    for (const s of this.segs.get(this.cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      const dx = s.x1 - s.x0, dz = s.z1 - s.z0, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - s.x0) * dx + (z - s.z0) * dz) / L2));
      const d = Math.hypot(s.x0 + dx * t - x, s.z0 + dz * t - z);
      if (d >= ZONE_REACH) continue;
      if (s.tier > tier) tier = s.tier;
      if (d < best) { best = d; this._road = s.road; }
    }
    if (tier < 1 && this.map.regionAt?.(x, z) === 'THE LOOP') tier = 1;
    return tier;
  }

  // --- lanes ----------------------------------------------------------------------------------
  lanesFor(e) {
    if (e.one) {
      const n = Math.max(1, e.lanes), lw = Math.min(3.7, e.w / n);
      return Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * lw);
    }
    const per = Math.max(1, Math.floor(e.lanes / 2)), lw = Math.min(3.7, e.w / 2 / per);
    return Array.from({ length: per }, (_, i) => (i + 0.5) * lw);
  }

  /** Usable stretch [s0, s1] of an edge between its junction clearances. */
  laneSpan(e, dir, len) {
    const start = this.nodes[dir > 0 ? e.a : e.b], end = this.nodes[dir > 0 ? e.b : e.a];
    let s0 = start.clear ? start.clear + 3.5 : 0.4;
    let s1 = len - (end.clear ? end.clear + 6 : 0.4);
    if (s1 - s0 < 2) {
      s0 = len * 0.35;
      s1 = len * 0.65;
    }
    return [s0, s1];
  }

  lanePath(e, dir, lane) {
    const key = `${e.id}|${dir}|${lane}`;
    let p = this.laneCache.get(key);
    if (p) return p;
    const pts = dir > 0 ? e.pts : e.pts.slice().reverse();
    const pl = new Polyline(offsetPolyline(pts, this.lanesFor(e)[lane]).flat());
    const [s0, s1] = this.laneSpan(e, dir, pl.length);
    p = new Polyline(subPolyline(pl, s0, s1));
    this.laneCache.set(key, p);
    return p;
  }

  /**
   * Lane change by veering: start the edge at lateral offset `fromOff` (the lane we arrived in) and
   * ease across to `lane` over a stretch of road — never a sideways hop at the node.
   */
  veerPath(e, dir, fromOff, lane) {
    const key = `${e.id}|${dir}|${lane}|v${fromOff.toFixed(2)}`;
    let p = this.laneCache.get(key);
    if (p) return p;
    const pts = dir > 0 ? e.pts : e.pts.slice().reverse();
    const centre = new Polyline(pts.flat());
    const toOff = this.lanesFor(e)[lane];
    const [s0, s1] = this.laneSpan(e, dir, centre.length);
    const Lc = Math.max(8, Math.min(28, (s1 - s0) * 0.6));
    const c = {}, out = [];
    const ease = (t) => t * t * (3 - 2 * t);
    const n = Math.max(2, Math.ceil((s1 - s0) / 2));
    for (let i = 0; i <= n; i++) {
      const sc = s0 + ((s1 - s0) * i) / n;
      centre.sample(sc, c);
      const off = fromOff + (toOff - fromOff) * ease(Math.min(1, (sc - s0) / Lc));
      out.push(c.x - c.dz * off, c.z + c.dx * off);
    }
    p = new Polyline(out);
    this.laneCache.set(key, p);
    return p;
  }

  turnPath(inPath, outPath) {
    const a = this._a, b = this._b;
    inPath.sample(inPath.length, a);
    outPath.sample(0, b);
    const dot = a.dx * b.dx + a.dz * b.dz;
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const kind = dot > 0.7 ? 'straight' : dot < -0.5 ? 'uturn' : 'turn';
    if (dist < 0.2) return { kind, path: new Polyline([a.x, a.z, a.x + a.dx * 0.2, a.z + a.dz * 0.2]) };
    const lateral = Math.abs((b.x - a.x) * -a.dz + (b.z - a.z) * a.dx);
    if (dot > 0.97 && lateral < 0.05) return { kind, path: new Polyline([a.x, a.z, b.x, b.z]) };
    if (dot > 0.97) {
      const h = dist * 0.4; // gentle S between slightly offset lanes
      return { kind, path: new Polyline(cubicBezier(a.x, a.z, a.x + a.dx * h, a.z + a.dz * h, b.x - b.dx * h, b.z - b.dz * h, b.x, b.z, 10)) };
    }
    const det = a.dx * b.dz - b.dx * a.dz;
    if (Math.abs(det) > 0.08) {
      const t = ((b.x - a.x) * b.dz - b.dx * (b.z - a.z)) / det;
      if (t > 0.5 && t < dist * 1.6) return { kind, path: new Polyline(quadBezier(a.x, a.z, a.x + a.dx * t, a.z + a.dz * t, b.x, b.z, 10)) };
    }
    // control arms scale with the gap so short connectors can never overshoot into a loop
    const h = Math.max(0.3, Math.min(dist * 0.45, 12));
    return { kind, path: new Polyline(cubicBezier(a.x, a.z, a.x + a.dx * h, a.z + a.dz * h, b.x - b.dx * h, b.z - b.dz * h, b.x, b.z, 14)) };
  }

  /**
   * A directed street is a trap if every way on from its far end (short of a U-turn) is a dead end — the
   * streets now stopping at the freight line, cul-de-sacs, one-way pockets. Ordinary traffic never takes
   * one (unless there's no other choice) and never spawns on one.
   */
  markTraps() {
    const rev = (d) => this.out[d.to].filter((o) => !(o.edge === d.edge && o.dir === -d.dir));
    for (const d of this.directed) d.trap = false;
    let changed = true;
    for (let pass = 0; changed && pass < 60; pass++) {
      changed = false;
      for (const d of this.directed) {
        if (d.trap) continue;
        if (!rev(d).some((o) => !o.trap)) { d.trap = true; changed = true; }
      }
    }
    this.trapCount = this.directed.filter((d) => d.trap).length;
  }

  chooseNext(edge, dir, node, curLane = null, fromPath = null, car = null) {
    const out = car?.racer ? this.outAll : this.out; // racers take one-ways either way
    // (closed = a parade block or a closed stretch; a bridge that's lifting is no way through either)
    const shut = (o) => o.edge.closed || this.dirClosed(o.edge, o.dir) || (o.edge.lifting && (car?.agile || car?.dest));
    let opts = out[node].filter((o) => !(o.edge === edge && o.dir === -dir) && !shut(o));
    // no dead ends while there's another way on: a fleeing car that took one would have to U-turn back
    // into the cruiser (racers route by their own distance table instead)
    if (!car?.racer) { const open = opts.filter((o) => !o.trap); if (open.length) opts = open; }
    if (!opts.length && car?.agile) opts = out[node].filter((o) => !shut(o)); // a fleeing car / racer U-turns
    // a pursuer on its quarry's tail takes the very street the quarry took (it never loses the scent)
    const step = car?.follow && opts.length ? this.followStep(car, edge, dir, node) : null;
    if (step) return this.laneOnto(step, edge, dir, curLane, fromPath, car);
    // a race's squad car after the player: the quickest way to where the player's headed (race-police.js keeps
    // that map fresh), either way down a one-way; once it's there, the street that ends nearest them
    if (car?.cop && car.goal && opts.length) {
      const P = this.player?.pos, g = car.goal.dist, at = node === car.goal.node;
      const score = (o) => (at || g[o.to] == null) && P ? Math.hypot(this.nodes[o.to].x - P.x, this.nodes[o.to].z - P.z) : o.edge.len + g[o.to];
      const pick = opts.reduce((p, o) => (score(o) < score(p) ? o : p));
      return this.laneOnto(pick, edge, dir, curLane, fromPath, car);
    }
    // an ambient run (an ambulance or fire engine bound somewhere): the quickest way there, one-ways and all
    if (car?.dest && opts.length) {
      if (node === car.dest.node) car.dest = null; // there: whoever owns it says where next
      else {
        const g = car.dest.dist, score = (o) => o.edge.len + (g[o.to] ?? Infinity);
        const pick = opts.reduce((p, o) => (score(o) < score(p) ? o : p));
        if (Number.isFinite(score(pick))) return this.laneOnto(pick, edge, dir, curLane, fromPath, car);
      }
    }
    if (car?.racer && car.goal && opts.length && (car.finished || node === car.goal.node)) { // over the line: straight on through it
      const a = this._a, b = this._b;
      this.lanePath(edge, dir, 0).sample(Infinity, a);
      const dot = (o) => { this.lanePath(o.edge, o.dir, 0).sample(0, b); return a.dx * b.dx + a.dz * b.dz; };
      const pick = opts.reduce((p, o) => (dot(o) > dot(p) ? o : p));
      const lanes = this.lanesFor(pick.edge);
      return { edge: pick.edge, dir: pick.dir, lane: Math.min(curLane ?? 0, lanes.length - 1) };
    }
    if (car?.racer && car.goal && opts.length) { // street race: the quickest way to the finish (now and then the next-best)
      const g = car.goal.dist, score = (o) => o.edge.len + (g[o.to] ?? Infinity);
      const ranked = opts.slice().sort((a, b) => score(a) - score(b));
      const pick = ranked.length > 1 && score(ranked[1]) < score(ranked[0]) * 1.08 && this.rng() < car.wander ? ranked[1] : ranked[0];
      const lanes = this.lanesFor(pick.edge);
      return { edge: pick.edge, dir: pick.dir, lane: Math.floor(this.rng() * lanes.length) };
    }
    if (car?.bus || car?.plow) { // buses keep to their routes, plows to the main roads
      const onRoute = opts.filter((o) => BUS_ROADS.has(o.edge.cls));
      if (onRoute.length) opts = onRoute;
    }
    if (!opts.length) return null;
    const a = this._a, b = this._b;
    this.lanePath(edge, dir, 0).sample(Infinity, a);
    const chasing = car?.chase?.pos ?? null; // an AI pursuer hunts this car
    // a fleeing car runs from its pursuer: the player's cruiser (Police Pursuit) or the lead squad car of an
    // ambient chase (which also steers clear of the player, if the player is right there)
    const P = car?.suspect ? (car.fleeFrom?.pos ? car.fleeFrom : this.player) : null, p = P?.pos ?? null;
    const pfx = p ? (P.heading != null ? Math.sin(P.heading) : P.pos.dx) : 0, pfz = p ? (P.heading != null ? Math.cos(P.heading) : P.pos.dz) : 0; // where the cruiser points
    const jn = p ? this.nodes[node] : null; // the junction it is leaving
    const me = p && P !== this.player ? this.player?.pos : null; // (an ambient chase: the player's car)
    const meAt = me ? Math.hypot(me.x - jn.x, me.z - jn.z) || 1 : 0;
    const weights = opts.map((o) => {
      this.lanePath(o.edge, o.dir, 0).sample(0, b);
      const dot = a.dx * b.dx + a.dz * b.dz;
      if (chasing) { // a pursuer: the street whose far end is nearest its quarry wins (a U-turn is allowed)
        const n = this.nodes[o.to], d = Math.hypot(n.x - chasing.x, n.z - chasing.z);
        return ((0.5 + 0.5 * (dot + 1) * 0.5) * (0.85 + this.rng() * 0.3)) / (10 + d * 0.6);
      }
      if (p) {
        // The suspect flees: streets whose far end is well away from the cruiser win, and it prefers
        // one out behind the cruiser's nose to one straight down it. Never flee out toward the boundary track.
        const n = this.nodes[o.to], d = Math.hypot(n.x - p.x, n.z - p.z);
        const nose = Math.max(-1, Math.min(1, ((n.x - p.x) * pfx + (n.z - p.z) * pfz) / (d || 1))); // + = out ahead of it
        const offNose = 0.55 + 0.9 * (1 - (nose + 1) / 2); // ×1.45 behind the cruiser, ×0.55 out in front
        const at = Math.hypot(p.x - jn.x, p.z - jn.z) || 1;
        const closing = ((p.x - jn.x) * b.dx + (p.z - jn.z) * b.dz) / at; // + = this street runs at the cruiser
        // a street that runs at the cruiser, or ends nearer it than here, is all but never the way out
        const toward = (closing > 0.5 ? 0.04 : closing > 0.2 ? 0.45 : 1) * (d < at ? 0.35 : 1);
        // an ambient chase doesn't drive at the player either, when the player is just down that street
        const meClosing = me && meAt < o.edge.len + 40 ? ((me.x - jn.x) * b.dx + (me.z - jn.z) * b.dz) / meAt : 0;
        const wall = this.wallDist && this.wallDist(n.x, n.z) < BOUNDARY_CLEAR ? 0.04 : 1;
        return (0.15 + (d / 120) ** 2) * (0.75 + this.rng() * 0.5) * offNose * toward * (meClosing > 0.6 ? 0.15 : 1) * (dot > -0.3 ? 1 : 0.3) * wall;
      }
      return dot > 0.8 ? (car?.bus ? 6 : 2.4) : dot > -0.3 ? 1 : 0.05;
    });
    let r = this.rng() * weights.reduce((s, w) => s + w, 0);
    let pick = opts[opts.length - 1];
    for (let i = 0; i < opts.length; i++) {
      r -= weights[i];
      if (r <= 0) { pick = opts[i]; break; }
    }
    return this.laneOnto(pick, edge, dir, curLane, fromPath, car);
  }

  /**
   * Where a pursuer's quarry went on from `node`, leaving street (edge, dir): the next entry of its trail
   * after this street, or — the quarry still on this street — its plan. Null when the trail has gone cold
   * (it was put back on a lane somewhere else, or the pursuer is on a street it never took).
   */
  followStep(car, edge, dir, node) {
    const L = car.follow, tr = L?.trail;
    if (!tr?.length || !L.model.root.parent) return null;
    for (let i = tr.length - 1; i >= 0; i--) {
      if (tr[i].edge !== edge || tr[i].dir !== dir) continue;
      const nx = tr[i + 1] ?? (L.edge === edge && L.dir === dir && L.next?.edge ? L.next : null);
      if (!nx || nx.edge.closed || (nx.dir > 0 ? nx.edge.a : nx.edge.b) !== node) return null;
      return this.out[node].find((o) => o.edge === nx.edge && o.dir === nx.dir) ? { edge: nx.edge, dir: nx.dir } : null;
    }
    return null;
  }

  /** The lane to take on street `pick` coming off (edge, dir): a straight-on car veers there gradually. */
  laneOnto(pick, edge, dir, curLane, fromPath, car) {
    const a = this._a, b = this._b;
    this.lanePath(edge, dir, 0).sample(Infinity, a);
    const lanes = this.lanesFor(pick.edge);
    this.lanePath(pick.edge, pick.dir, 0).sample(0, b);
    const straight = a.dx * b.dx + a.dz * b.dz > 0.7;
    // a turn keeps its place across the road (left lane into the left lane, kerb into kerb, in proportion), so cars
    // turning side by side never cut across each other; from a one-lane street, any lane
    const from = this.lanesFor(edge).length;
    let lane = car?.bus ? lanes.length - 1
      : curLane != null && from > 1 ? Math.round((Math.min(curLane, from - 1) / (from - 1)) * (lanes.length - 1))
      : Math.floor(this.rng() * lanes.length);
    if (straight && curLane != null) {
      // where the car really is, measured from the next street's centreline (lanes of consecutive
      // segments don't always line up: widths change, carriageways jog) — the car carries on from
      // there and veers to its lane down the road instead of hopping sideways at the node
      const end = this._c ?? (this._c = {}), c0 = this._d ?? (this._d = {});
      (fromPath ?? this.lanePath(edge, dir, curLane)).sample(Infinity, end);
      const cpts = pick.dir > 0 ? pick.edge.pts : pick.edge.pts.slice().reverse();
      new Polyline(cpts.flat()).sample(0, c0);
      const fromOff = (end.x - c0.x) * -c0.dz + (end.z - c0.z) * c0.dx;
      // mostly stay in lane; otherwise drift one lane over, gradually
      const same = lanes.reduce((best, o, i) => (Math.abs(o - fromOff) < Math.abs(lanes[best] - fromOff) ? i : best), 0);
      lane = car?.bus ? lanes.length - 1 : this.rng() < 0.8 ? same : Math.max(0, Math.min(lanes.length - 1, same + (this.rng() < 0.5 ? -1 : 1)));
      const lo = Math.min(...lanes), hi = Math.max(...lanes);
      const start = Math.max(lo - 0.5, Math.min(hi + 0.5, fromOff));
      // (`same` / `start`: the lane it's in and where it really is — if the drift's lane is taken when it gets there,
      // it keeps to its own: updateCar)
      const at = Math.round(start * 4) / 4;
      // (`hop`: how far sideways it would have to jump across the join, the next street being narrower or its line
      // jogging across: mergeOut eases it over down the end of this one instead)
      if (Math.abs(start - lanes[lane]) > 0.2) return { edge: pick.edge, dir: pick.dir, lane, path: this.veerPath(pick.edge, pick.dir, at, lane), same, start: at, hop: at - fromOff };
    }
    return { edge: pick.edge, dir: pick.dir, lane };
  }

  enterEdge(car, edge, dir, lane, s, path = null) {
    car.edge = edge;
    car.dir = dir;
    car.lane = lane;
    car.mode = 'edge';
    car.path = car.basePath = path ?? this.lanePath(edge, dir, lane); // (basePath: its lane before any mergeOut)
    car.mergeAt = Infinity;
    car.s = Math.min(s, car.path.length);
    car.back1 = car.back2 = null; // the paths it came along (wayAt): unknown here, unless it drove on in (update)
    car.nextFresh = false; // a suspect may look again as it nears the junction
    if (car.trail) { // a chased car leaves the streets it took for its pursuers to follow (followStep)
      car.trail.push({ edge, dir });
      if (car.trail.length > 24) car.trail.shift();
    }
    const endNode = dir > 0 ? edge.b : edge.a;
    car.next = this.chooseNext(edge, dir, endNode, lane, car.path, car);
    // a racer reaching the junction at the foot of an off-road finish (Buckingham's plaza): its last leg is
    // its own line up the walk into the checkered box (race.js builds it)
    if (car.racer && car.goal?.finale && endNode === car.goal.finale.node) car.next = { finale: car.goal.finale.path(car) };
    this.mergeOut(car);
    if (car.next) {
      const t = this.turnPath(car.path, car.next.finale ?? car.next.path ?? this.lanePath(car.next.edge, car.next.dir, car.next.lane));
      car.turn = t.path;
      car.turnKind = t.kind;
    } else {
      car.turn = null;
      car.turnKind = 'end';
    }
    car.path.sample(car.path.length, this._a);
    car.axis = Math.abs(this._a.dz) > Math.abs(this._a.dx) ? 'NS' : 'EW';
    car.signalized = this.nodes[endNode].signal;
  }

  /** Half the body's wheelbase as bodyAt steers it (at least 2.2 m). */
  axleOf(car) {
    return (car.axle ??= Math.max(2.2, car.model.wheelZ ?? 1.5));
  }

  /** Already partway through easing over to the next street's lanes (mergeOut), front axle and all? */
  merging(car) {
    return car.mode === 'edge' && car.path !== car.basePath && car.s + this.axleOf(car) + 0.5 > car.mergeAt;
  }

  /** The path to choose the way on from: its own lane, unless it's already easing over (mergeOut). */
  wayFrom(car) {
    return car.mode !== 'edge' || !car.basePath || this.merging(car) ? car.path : car.basePath;
  }

  /**
   * Straight on over a plain join (no junction) where the next street's lanes sit off to one side of this one —
   * it narrows by a lane or two, or its line jogs across: the car eases over down the last stretch of this street,
   * the way a driver merges, instead of hopping sideways across the join in a metre (user, 2026-12-30: "vehicles turn
   * instantly to 45°"). Call with car.next just chosen, before its turn is built from car.path.
   */
  mergeOut(car) {
    if (car.mode !== 'edge' || !car.basePath || this.merging(car)) return; // (already easing over: it carries on)
    const base = car.basePath, nx = car.next, hop = nx?.hop ?? 0;
    car.path = base;
    car.mergeAt = Infinity;
    if (Math.abs(hop) < 0.5 || this.nodes[car.dir > 0 ? car.edge.b : car.edge.a].clear) return; // (a junction's turn is long enough to take it)
    const E = base.sample(base.length, this._mE ??= {});
    const pts = nx.edge.pts, k = nx.dir > 0 ? 0 : pts.length - 1, j = nx.dir > 0 ? 1 : pts.length - 2;
    const tx = pts[j][0] - pts[k][0], tz = pts[j][1] - pts[k][1];
    const shift = (hop * (tx * E.dx + tz * E.dz)) / (Math.hypot(tx, tz) || 1); // (the hop, across this street's end)
    const Lm = Math.min(base.length - car.s - this.axleOf(car) - 0.5, Math.max(10, Math.min(30, Math.abs(shift) * 8)));
    if (Lm < 6) return; // no room left: it takes the join as it comes
    car.path = this.mergePath(base, shift, Lm);
    car.mergeAt = base.length - Lm;
  }

  /** `base` with its last `Lm` m eased `shift` m across (+ = right of travel), for mergeOut. */
  mergePath(base, shift, Lm) {
    const out = [], c = {}, sA = base.length - Lm, p = base.p;
    for (let i = 0; i < base.n && base.cum[i] < sA - 0.05; i++) out.push(p[i * 2], p[i * 2 + 1]);
    const m = Math.max(4, Math.ceil(Lm / 2));
    for (let i = 0; i <= m; i++) {
      const t = i / m, off = shift * t * t * (3 - 2 * t);
      base.sample(sA + Lm * t, c);
      out.push(c.x - c.dz * off, c.z + c.dx * off);
    }
    return new Polyline(out);
  }

  // --- spawning -----------------------------------------------------------------------------
  /** Police Pursuit: a fleeing car of `color`, leaving intersection `nodeId` along a random street. */
  addSuspect(color, nodeId) {
    const opts = (this.out[nodeId] ?? []).filter((o) => !o.edge.closed && o.edge.len > 20);
    if (!opts.length) return null;
    const model = buildCarModel('sedan', color);
    this.scene.add(model.root);
    const offsets = [1.45, 0, -1.45];
    const car = {
      id: 'suspect', kind: 'sedan', suspect: true, agile: true, bus: false, model, half: model.length / 2, offsets,
      cruise: 15, accel: 7, mass: 1.35, chased: false, // police.js raises cruise / accel while it's being chased
      knock: null, soft: 0, pull: 0, dwell: 0, served: null, caught: false,
      pos: { x: 0, z: 0, dx: 0, dz: 1 }, bump: { x: 0, z: 0, vx: 0, vz: 0 },
      circles: offsets.map(() => ({ x: 0, z: 0, r: 1.12 })), speed: 0, stuck: 0, ghost: 0, path: null,
      weave: 0, weaveV: 0, weaveT: 0, boxed: 0, ram: 0, // swerving round traffic (metres right of its lane)
    };
    let o = opts[Math.floor(this.rng() * opts.length)];
    const p = this.player?.pos;
    if (p) { // set off away from the cruiser, not straight at it: only the streets leading away are in the draw
      const far = (x) => { const n = this.nodes[x.to]; return Math.hypot(n.x - p.x, n.z - p.z); };
      const away = opts.filter((x) => far(x) >= far(o));
      if (away.length) o = away[Math.floor(this.rng() * away.length)];
    }
    this.enterEdge(car, o.edge, o.dir, Math.floor(this.rng() * this.lanesFor(o.edge).length), 4);
    car.path.sample(car.s, car.pos);
    car.speed = 8;
    this.place(car);
    model.root.visible = true;
    this.cars.push(car);
    return car;
  }

  /**
   * Ambient city traffic: an agile emergency vehicle leaving `nodeId` — an ambulance, a fleeing suspect,
   * or a police cruiser sent after `chase` (chooseNext then weighs every street by how close its far end
   * is to that car). It follows the lanes, ignores the signals and weaves round the traffic (steerSuspect).
   * `at` = { edge, dir, lane, s } puts it on an exact spot instead (a chase starts nose to tail); `extra`
   * is copied onto the car (follow / pace / gapWant for a pursuer, trail for its quarry, siren …).
   * Owned by whoever asked for it: nothing here recycles it.
   */
  addAmbientVehicle(kind, color, nodeId, { cruise = 18, accel = 8, mass = 1.3, chase = null, suspect = false, chased = false, at = null, offsets = [1.45, 0, -1.45], r = 1.12, speed = null, ...extra } = {}) {
    let o = at;
    if (!o) {
      const opts = (this.out[nodeId] ?? []).filter((d) => !d.edge.closed && d.edge.len > 20);
      if (!opts.length) return null;
      const d = opts[Math.floor(this.rng() * opts.length)];
      o = { edge: d.edge, dir: d.dir, lane: Math.floor(this.rng() * this.lanesFor(d.edge).length), s: 3 + this.rng() * 7 };
    }
    const model = buildCarModel(kind, color);
    this.scene.add(model.root);
    const car = {
      id: `ambient-${kind}`, kind, suspect, chase, agile: true, ambient: true, bus: false, model, half: model.length / 2, offsets,
      cruise, accel, mass, chased, caution: 0, yieldT: 0, waiting: false,
      knock: null, soft: 0, pull: 0, dwell: 0, served: null, caught: false,
      pos: { x: 0, z: 0, dx: 0, dz: 1 }, bump: { x: 0, z: 0, vx: 0, vz: 0 },
      circles: offsets.map(() => ({ x: 0, z: 0, r })), speed: 0, stuck: 0, ghost: 0, path: null,
      weave: 0, weaveV: 0, weaveT: 0, boxed: 0, ram: 0,
      ...extra,
    };
    this.enterEdge(car, o.edge, o.dir, o.lane, o.s);
    car.path.sample(car.s, car.pos);
    car.speed = speed ?? car.cruise * 0.5;
    this.place(car);
    model.root.visible = true;
    this.cars.push(car);
    return car;
  }

  /**
   * Street race: a rival tuner on the grid — edge / dir / lane / s given — holding until the start.
   * `goal` = { node, dist } (shortest distances to the finish), shared by every racer.
   */
  addRacer({ variant, color, edge, dir, lane, s, goal, cruise, wander, accel = 20, turnV = 20, path = null }) {
    const model = buildCarModel('tuner', color, { variant });
    this.scene.add(model.root);
    const offsets = [1.45, 0, -1.45];
    const car = {
      id: `racer-${variant}`, kind: 'tuner', racer: true, agile: true, bus: false, model, half: model.length / 2, offsets, color, // (its minimap dot)
      cruise, base: cruise, accel, brakeRate: 30, turnV, baseTurn: turnV, mass: 1.2, goal, wander, hold: true, finished: false,
      knock: null, soft: 0, pull: 0, dwell: 0, served: null, caught: false,
      pos: { x: 0, z: 0, dx: 0, dz: 1 }, bump: { x: 0, z: 0, vx: 0, vz: 0 },
      circles: offsets.map(() => ({ x: 0, z: 0, r: 1.1 })), speed: 0, stuck: 0, ghost: 0, path: null,
      weave: 0, weaveV: 0, weaveT: 0, boxed: 0, ram: 0,
    };
    this.enterEdge(car, edge, dir, lane, s, path);
    car.path.sample(car.s, car.pos);
    car.yaw = null;
    this.place(car);
    model.root.visible = true;
    this.cars.push(car);
    return car;
  }

  /**
   * Put a suspect / racer straight back on the nearest usable lane (racers: one with a way to the finish)
   * — never hidden, unlike spawnNear, which may find no spot out of the player's sight.
   */
  recoverAgile(car, x, z) {
    const a = this._a, r = car.model.root;
    // the way it's facing now: it drives off that way if a lane runs so, rather than flipping round
    const yaw = car.yaw ?? Math.atan2(car.pos.dx, car.pos.dz), fx = Math.sin(yaw), fz = Math.cos(yaw);
    // a fleeing car never comes back out at the cruiser that's right on it
    const P = car.suspect && !car.ambient ? this.player?.pos : null;
    let best = null, bd = Infinity;
    for (const d of car.racer ? this.directedAll : this.directed) {
      const e = d.edge;
      if (e.closed || e.len < 12) continue;
      if (car.goal && car.goal.dist[d.to] == null) continue;
      const [x0, z0] = e.pts[0], [x1, z1] = e.pts[e.pts.length - 1];
      if (Math.min(Math.hypot(x0 - x, z0 - z), Math.hypot(x1 - x, z1 - z)) > e.len + 60) continue;
      const lanes = this.lanesFor(e).length;
      for (let lane = 0; lane < lanes; lane++) {
        const path = this.lanePath(e, d.dir, lane);
        for (let s2 = 2; s2 <= path.length - 6; s2 += 3) {
          path.sample(s2, a);
          const dist = Math.hypot(a.x - x, a.z - z);
          if (dist > bd || dist > 40) continue;
          let score = dist + (a.dx * fx + a.dz * fz < 0.2 ? 7 : 0); // turning round costs it
          if (P) {
            const px = P.x - a.x, pz = P.z - a.z, pd = Math.hypot(px, pz) || 1;
            if (pd < 90 && (px * a.dx + pz * a.dz) / pd > 0.5) score += 12;
          }
          if (score < bd) { bd = score; best = { e, dir: d.dir, lane, s: s2 }; }
        }
      }
    }
    if (!best) { if (!this.sight?.sees(x, z)) this.spawnNear(car, x, z, 0, 150, false); return; }
    // the body stays where it is and eases onto the lane (a soft spring), swinging round smoothly — never
    // a jump or a snap in shot
    const was = { x: r.position.x, z: r.position.z }, inShot = !!this.sight?.sees(was.x, was.z);
    car.knock = null;
    car.weave = car.weaveV = car.weaveT = 0;
    this.enterEdge(car, best.e, best.dir, best.lane, best.s);
    car.path.sample(car.s, car.pos);
    car.bump.x = inShot ? was.x - car.pos.x : 0; car.bump.z = inShot ? was.z - car.pos.z : 0; car.bump.vx = car.bump.vz = 0;
    car.soft = inShot ? 2.5 : 0;
    car.speed = car.racer ? 6 : Math.min(car.speed, 6);
    car.pinned = 0;
    car.turnIn = inShot ? 1.2 : 0; // seconds of a slower swing onto the lane's heading
    if (!inShot) car.yaw = null; // (out of shot it may simply be put right)
    this.place(car);
    if (inShot) { car.yaw = yaw; r.rotation.y = yaw; }
  }

  /** Take a suspect or racer out of the traffic (any agile car). */
  removeSuspect(car) {
    const i = this.cars.indexOf(car);
    if (i >= 0) this.cars.splice(i, 1);
    this.scene.remove(car.model.root);
    car.model.built.geometry.dispose();
    car.path = null;
  }

  /**
   * A blocked road (the crane's pipe drop, a lifting bridge's gates) is a solid band across the carriageway: brake
   * for it, then stop dead at it. `blocked` also marks the wait as no jam (no honking at it: jammed). A bridge's
   * gates only stop cars heading onto it, never one driving off; `gatesOnly`: just those (emergency vehicles).
   */
  /** Is (x, z) inside a closed stretch of `edge`? */
  pointClosed(edge, x, z) {
    for (const c of this.closures) if (c.edge === edge && c.test(x, z)) return true;
    return false;
  }

  /** Does traffic heading `dir` onto `edge` enter straight into a closed stretch? */
  dirClosed(edge, dir) {
    for (const c of this.closures) {
      if (c.edge !== edge) continue;
      const p = dir > 0 ? edge.pts[0] : edge.pts[edge.pts.length - 1];
      if (c.test(p[0], p[1])) return true;
    }
    return false;
  }

  /**
   * Close a stretch of one street to ambient traffic (a story road block): `test(x, z)` marks points
   * inside the closed stretch. Returns a handle for `openStretch`. Pool cars already in it are moved out.
   */
  closeStretch(edge, test, at = null) {
    const cl = { edge, test };
    this.closures.push(cl);
    this.recycleStretch(cl, at);
    return cl;
  }

  openStretch(cl) {
    const i = this.closures.indexOf(cl);
    if (i >= 0) this.closures.splice(i, 1);
  }

  /** Move pool traffic off a just-closed stretch, or turn it away from entering the closed end. */
  recycleStretch(cl, at = null) {
    const p = this.player?.pos ?? at ?? { x: 0, z: 0 };
    for (const car of this.cars) {
      if (!car.path || car.agile || !car.pool) continue;
      if (car.edge === cl.edge && cl.test(car.pos.x, car.pos.z)) { this.spawnNear(car, p.x, p.z, 110, 220); continue; }
      const nx = car.next;
      if (nx?.edge !== cl.edge) continue;
      const p0 = nx.dir > 0 ? nx.edge.pts[0] : nx.edge.pts[nx.edge.pts.length - 1];
      if (!cl.test(p0[0], p0[1])) continue;
      const endNode = car.dir > 0 ? car.edge.b : car.edge.a;
      car.next = this.chooseNext(car.edge, car.dir, endNode, car.lane, this.wayFrom(car), car);
      this.mergeOut(car);
      if (car.next) {
        const t = this.turnPath(car.path, car.next.finale ?? car.next.path ?? this.lanePath(car.next.edge, car.next.dir, car.next.lane));
        car.turn = t.path;
        car.turnKind = t.kind;
      } else { car.turn = null; car.turnKind = 'end'; }
    }
  }

  /**
   * How far along its way from its middle to the first of `list` ({ x, z }: the people out on a crosswalk) standing in
   * it, within `reach`: down the rest of its lane, round its turn and on into the lane beyond, a metre at a time, `hw`
   * either side of its line. Null: none in its way.
   */
  wayAhead(car, reach, hw, list) {
    const near = this._near ??= [];
    near.length = 0;
    for (const w of list) if (Math.abs(w.x - car.pos.x) < reach + 3 && Math.abs(w.z - car.pos.z) < reach + 3) near.push(w);
    if (!near.length) return null;
    const P = (this._cxP ??= {});
    let path = car.path, s = car.s + Math.max(0, car.half - 0.5), d = s - car.s, stage = car.mode === 'edge' ? 0 : car.mode === 'turn' ? 1 : 2;
    while (d <= reach) {
      while (s > path.length) { // (on to the turn, then the lane after it)
        const nx = stage === 0 ? car.turn : stage === 1 && car.next && !car.next.finale ? car.next.path ?? this.lanePath(car.next.edge, car.next.dir, car.next.lane) : null;
        if (!nx) return null;
        s -= path.length; path = nx; stage++;
      }
      path.sample(s, P);
      for (const w of near) if ((w.x - P.x) ** 2 + (w.z - P.z) ** 2 < hw * hw) return d;
      s += 1; d += 1;
    }
    return null;
  }

  stopForObstacles(car, target, fx, fz, gatesOnly = false) {
    for (const o of this.obstacles) {
      if (gatesOnly && o.ix == null) continue;
      if (o.y != null && Math.abs((car.elev ?? 0) - o.y) > 2) continue; // up on a deck (or under one): not ours
      if (o.ix != null && fx * o.ix + fz * o.iz < 0.2) continue; // leaving the bridge, not heading onto it
      const rx = o.x - car.pos.x, rz = o.z - car.pos.z;
      const ahead = rx * fx + rz * fz; // is it in front of us at all
      if (ahead <= 0 || ahead > 30) continue;
      if (Math.abs(rx * -o.uz + rz * o.ux) > o.hw + 1.2) continue; // not in our part of the road
      car.blocked = true; // queued at a blocked road (a wait, not a jam)
      const gap = ahead - car.half - o.hd - 0.8; // our nose to the near face of the block
      target = Math.min(target, Math.sqrt(2 * 8 * Math.max(0, gap)));
      if (gap < 0.4) { target = 0; car.speed = 0; }
    }
    return target;
  }

  /**
   * A street block just closed (a parade): recycle every car on it or about to turn into it. `keepAgile`: leave
   * the emergency vehicles and chases be (a lifting bridge waits for them to get across instead).
   */
  clearEdges(edges, { keepAgile = false } = {}) {
    const set = new Set(edges), p = this.player?.pos ?? { x: 0, z: 0 };
    for (const car of this.cars) {
      if (!car.path || car.knock || (keepAgile && car.agile)) continue;
      if (set.has(car.edge) || set.has(car.next?.edge)) this.spawnNear(car, p.x, p.z, 110, 220);
    }
  }

  /**
   * Put `car` on a random lane dMin–dMax m from (px, pz), somewhere the camera can't see (main.js sets
   * `sight`), so it never pops into shot; `unseen` false to allow anywhere. No spot found: hidden for now.
   * (Any direction, drawn to the busy streets of the player's zone: the pool's own respawns use `respawn`.)
   */
  spawnNear(car, px, pz, dMin, dMax, unseen = true) {
    const spot = this.findSpot(car, px, pz, dMin, dMax, { unseen });
    if (spot) { this.placeOn(car, spot); return true; }
    this.standDown(car);
    return false;
  }

  /** Off the streets for now: hidden, out of the traffic (the pool puts it back out when it wants it). */
  standDown(car) {
    car.path = null;
    car.model.root.visible = false;
  }

  /** Can nobody see (x, z) — out of shot, past sight's reach, or behind the buildings (the height-map test)? */
  unseenAt(x, z, y = null, h = 2) {
    const c = this.sight?.camera?.position, d = c ? Math.hypot(x - c.x, z - c.z) : 0;
    const slack = SPAWN.margin + 2 * Math.min(0.1, this.sight?.swing ?? 0);
    return !this.sight?.sees(x, z, { y, h, r: Math.max(4, d * slack), strict: true });
  }

  /** … and the car itself (at its body's height: up on a deck, down in a trench). */
  unseenCar(car) {
    const r = car.model.root.position;
    return this.unseenAt(r.x, r.z, r.y, car.tall ?? 2);
  }

  /** A lane's height over the ground at (x, z) on street `e` (a deck's, else 0). */
  laneElev(e, x, z) {
    const dk = this.decks?.byEdge.get(e);
    return dk ? this.decks.heightAt(dk, this.decks.nearest(dk, x, z, this._dn ?? (this._dn = {})).s) : 0;
  }

  /** Is the lane point (x, z) heading (dx, dz) clear of every other car: nobody in that lane close ahead or behind? */
  roomAt(x, z, dx, dz, car, along = 20) {
    for (const o of this.cars) {
      if (o === car || !(o.path || o.parked)) continue;
      const rx = o.pos.x - x, rz = o.pos.z - z;
      if (Math.abs(rx) > 40 || Math.abs(rz) > 40) continue;
      const a = rx * dx + rz * dz, l = rx * -dz + rz * dx;
      if (Math.abs(a) < along && Math.abs(l) < 2.8) return false; // in our lane, too close
      if (a * a + l * l < 36) return false;
    }
    return true;
  }

  /** Is nothing going the way (dx, dz) within `space` m along of (x, z), on the same carriageway (SPAWN.side)? */
  spacedAt(x, z, dx, dz, car, space) {
    for (const o of this.cars) {
      if (o === car || !o.path || o.pos.dx * dx + o.pos.dz * dz < 0.3) continue;
      const rx = o.pos.x - x, rz = o.pos.z - z, a = rx * dx + rz * dz;
      if (Math.abs(a) < space && Math.abs(rx * -dz + rz * dx) < SPAWN.side) return false;
    }
    return true;
  }

  /**
   * A spot for `car`: a lane point dMin–dMax m from (px, pz) — inside the cone round (fx, fz) whose half-angle has
   * cosine `cos`, if given — drawn to the busier streets of the player's zone (TIER_PULL × lanes), clear of the
   * other cars (and, `space`, spaced out from the traffic going its way: spacedAt) and (`unseen`) out of the
   * camera's sight. Returns { d, lane, s } or null; `this._spotSeen` / `_spotCrowded` say whether spots were turned
   * down for being in sight (the view is open there) / too close behind or ahead of other traffic.
   */
  findSpot(car, px, pz, dMin, dMax, { fx = 0, fz = 1, cos = -2, unseen = true, space = 0, road = null } = {}) {
    this._spotSeen = false;
    this._spotCrowded = false;
    const pull = TIER_PULL[this.zone], cand = this._cand, cum = this._cum;
    let n = 0, total = 0;
    // the squares the annulus (or its sector) can reach
    let x0 = px - dMax, x1 = px + dMax, z0 = pz - dMax, z1 = pz + dMax;
    if (cos > -1) {
      const half = Math.acos(cos), yaw = Math.atan2(fx, fz);
      x0 = z0 = Infinity; x1 = z1 = -Infinity;
      const take = (a, r) => { const x = px + Math.sin(a) * r, z = pz + Math.cos(a) * r; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); };
      for (const a of [yaw - half, yaw + half]) { take(a, dMin); take(a, dMax); }
      for (let q = -4; q <= 4; q++) { // the arc's extremes (the four compass points inside it)
        const a = (q * Math.PI) / 2;
        if (Math.abs(Math.atan2(Math.sin(a - yaw), Math.cos(a - yaw))) < half) take(a, dMax);
      }
    }
    const lo = Math.max(0, dMin - 15) ** 2, hi = (dMax + 15) ** 2; // (spots are on the centreline: a lane is off it)
    for (let i = Math.floor((x0 - 15) / CELL), i1 = Math.floor((x1 + 15) / CELL); i <= i1; i++) {
      for (let j = Math.floor((z0 - 15) / CELL), j1 = Math.floor((z1 + 15) / CELL); j <= j1; j++) {
        const list = this.spots.get(this.cellKey(i, j));
        if (!list) continue;
        for (const sp of list) {
          const dx = sp.x - px, dz = sp.z - pz, d2 = dx * dx + dz * dz;
          if (d2 < lo || d2 > hi) continue;
          if (cos > -1 && dx * fx + dz * fz < cos * Math.sqrt(d2)) continue;
          const e = sp.d.edge;
          if (e.closed || this.pointClosed(e, sp.x, sp.z) || ((car.bus || car.plow) && !BUS_ROADS.has(e.cls)) || (road && sp.road !== road)) continue;
          total += pull[sp.tier] * sp.lanes * (sp.road === this.road ? CORRIDOR : 1);
          cand[n] = sp;
          cum[n++] = total;
        }
      }
    }
    if (!n) return null;
    let looks = 0; // (the sight test is the costly part: only so many a call)
    const a = this._a;
    for (let tries = 0; tries < 30; tries++) {
      const r = this.rng() * total;
      let l = 0, h = n - 1;
      while (l < h) { const m = (l + h) >> 1; if (cum[m] < r) l = m + 1; else h = m; }
      const sp = cand[l], { edge, dir } = sp.d;
      const nLanes = this.lanesFor(edge).length;
      const lane = car.bus ? nLanes - 1 : Math.floor(this.rng() * nLanes); // buses keep to the curb lane
      const path = this.lanePath(edge, dir, lane);
      if (path.length < 8) continue;
      const s = Math.max(0, Math.min(path.length * 0.8, (sp.f + (this.rng() - 0.5) * (SPOT_STEP / Math.max(SPOT_STEP, edge.len))) * path.length));
      path.sample(s, a);
      const ddx = a.x - px, ddz = a.z - pz, dist = Math.hypot(ddx, ddz);
      if (dist < dMin || dist > dMax || (cos > -1 && ddx * fx + ddz * fz < cos * dist)) continue;
      if (!this.roomAt(a.x, a.z, a.dx, a.dz, car)) continue;
      if (space && !this.spacedAt(a.x, a.z, a.dx, a.dz, car, space)) { this._spotCrowded = true; continue; }
      if (unseen && this.sight) {
        if (++looks > 16) break;
        if (!this.unseenAt(a.x, a.z, groundAt(a.x, a.z) + this.laneElev(edge, a.x, a.z), car.tall ?? 2)) { this._spotSeen = true; continue; }
      }
      return { d: sp.d, lane, s };
    }
    return null;
  }

  /** Put `car` on `spot` ({ d, lane, s }) and set it going, fresh. */
  placeOn(car, { d, lane, s }) {
    this.enterEdge(car, d.edge, d.dir, lane, s);
    car.path.sample(car.s, car.pos);
    car.speed = car.cruise * 0.6;
    car.stuck = 0;
    car.dwell = 0;
    car.pull = 0;
    car.passOff = car.passV = 0;
    car.knock = null;
    car.soft = 0;
    car.yaw = null; // (faces its lane straight away)
    car.far = false; // (and takes the grade where it is now: place)
    car.bump.x = car.bump.z = car.bump.vx = car.bump.vz = 0;
    if (car.agile) car.weave = car.weaveV = car.weaveT = 0;
    this.place(car);
  }

  /** Which way the player is going: the way they're moving at speed, else the way they face. */
  heading(player) {
    const vx = player.vel?.x ?? 0, vz = player.vel?.y ?? 0, v = Math.hypot(vx, vz);
    if (v > 3) return { fx: vx / v, fz: vz / v };
    return { fx: Math.sin(player.heading ?? 0), fz: Math.cos(player.heading ?? 0) };
  }

  /**
   * A pool car back out (respawned, or newly out): SPAWN.ahead of them into the band out ahead of the player,
   * the rest anywhere round about — never in shot. Where the near band ahead is all in plain sight, the far
   * band past sight's reach instead. Returns the spot it went to, or null (stood down).
   */
  respawn(car, player, fwd = this.heading(player)) {
    const px = player.pos.x, pz = player.pos.z;
    let spot = null;
    if (this.rng() < SPAWN.ahead) {
      // the near band ahead, or (half the time first) further up the player's own road while that's out of frame
      let seen = false;
      for (const band of this.road && this.rng() < 0.5 ? ['mid', 'near'] : ['near', 'mid']) {
        if (band === 'near') spot = this.findSpot(car, px, pz, SPAWN.near[0], SPAWN.near[1], { ...fwd, cos: SPAWN.cone });
        else if (this.road) spot = this.findSpot(car, px, pz, SPAWN.mid[0], SPAWN.mid[1], { ...fwd, cos: SPAWN.midCone, space: SPAWN.space, road: this.road });
        if (spot) { this.stats[band === 'near' ? 'ahead' : 'mid']++; break; }
        if (band === 'near') seen = this._spotSeen;
      }
      if (!spot && seen) {
        this.stats.inSight++;
        this.openUntil = this.clock + 5; // an open view ahead: the far band, and keep what's out there
        spot = this.findSpot(car, px, pz, SPAWN.far[0], SPAWN.far[1], { ...fwd, cos: SPAWN.farCone, space: SPAWN.space });
        if (spot) { this.stats.far++; spot.far = true; }
        // (the far band has no room yet: wait for the next pass rather than go anywhere else)
        else if (this._spotCrowded) { this.stats.waiting++; this.standDown(car); return null; }
      }
    }
    // (round about: but not behind a player outrunning the traffic — anything put there is only left behind)
    const fast = Math.hypot(player.vel?.x ?? 0, player.vel?.y ?? 0) > OUTRUN;
    if (!spot && (spot = this.findSpot(car, px, pz, SPAWN.ring[0], SPAWN.ring[1], fast ? { ...fwd, cos: -0.15 } : {}))) this.stats.ring++;
    if (spot) this.placeOn(car, spot);
    else { this.stats.failed++; this.standDown(car); }
    return spot;
  }

  /**
   * Put `list` (pool cars) back out ahead of the player, together: on a street with lanes to spare, the next one
   * or two come out as a staggered pack alongside the one before (a few lengths up or back, in another lane), so
   * a multi-lane avenue gets traffic to weave through rather than a single file.
   */
  placeBatch(list, player, leads = Infinity) {
    const fwd = this.heading(player), packP = [0.15, 0.4, 0.7][this.zone];
    while (list.length && leads-- > 0) {
      const lead = list.shift(), out = !!lead.path;
      if (out && (lead.knock || !this.unseenCar(lead))) continue; // (came into shot while it waited: it stays)
      const spot = this.respawn(lead, player, fwd);
      // nowhere for it: the others waiting to come out would find nowhere either — they wait for the next pass
      if (!spot) { for (let i = list.length - 1; i >= 0; i--) if (!list[i].path) list.splice(i, 1); continue; }
      if (spot.far) continue; // (out past the horizon they come one by one, spaced: no packs)
      const lanes = this.lanesFor(spot.d.edge).length;
      if (lanes < 2 || lead.bus) continue;
      const path = this.lanePath(spot.d.edge, spot.d.dir, spot.lane);
      let size = 0, used = [spot.lane];
      while (list.length && size < Math.min(2, lanes - 1) && this.rng() < packP) {
        const car = list[0];
        if (car.bus) break;
        const free = Array.from({ length: lanes }, (_, i) => i).filter((i) => !used.includes(i));
        const lane = free[Math.floor(this.rng() * free.length)];
        const p = this.lanePath(spot.d.edge, spot.d.dir, lane);
        const s = Math.max(0, Math.min(p.length * 0.85, (spot.s / (path.length || 1)) * p.length + (this.rng() < 0.5 ? -1 : 1) * (8 + this.rng() * 14)));
        p.sample(s, this._b);
        const b = this._b;
        if (!this.roomAt(b.x, b.z, b.dx, b.dz, car, 9) || !this.unseenAt(b.x, b.z, groundAt(b.x, b.z) + this.laneElev(spot.d.edge, b.x, b.z), car.tall)) break;
        list.shift();
        this.placeOn(car, { d: spot.d, lane, s });
        car.speed = lead.speed * (0.9 + this.rng() * 0.2);
        used.push(lane);
        size++;
        this.stats.pack++;
      }
    }
  }

  /** Bus stops (from the city build): key `${edgeId}|${dir}` → distance along the travel direction. */
  setBusStops(list) {
    this.stops = new Map();
    for (const b of list ?? []) if (b.edge != null) this.stops.set(`${b.edge}|${b.dir}`, b.s);
  }

  init(player) {
    this.zone = this.zoneAt(player.pos.x, player.pos.z);
    this.road = this._road;
    this.zoneName = ZONES[this.zone];
    this.activeTarget = this.targetFor(this.zone);
    for (const car of this.pool) this.standDown(car);
    for (const car of this.pool.slice(0, this.activeTarget)) this.spawnNear(car, player.pos.x, player.pos.z, 22, 170);
  }

  /** How many pool cars a zone wants out. */
  targetFor(zone) {
    return Math.min(this.pool.length, Math.round(ZONE_CARS[ZONES[zone]] * this.density));
  }

  /**
   * The pool's bookkeeping (every TICK s): follow the player's zone; bring the cars they've left behind back out
   * ahead of them; stand cars down (out of shot) while there are more out than the zone wants, or put more out
   * while there are fewer — a couple a pass, so the count eases up and down as the roads change.
   */
  tickPool(player) {
    const px = player.pos.x, pz = player.pos.z;
    const z = this.zoneAt(px, pz);
    if (this._road) this.road = this._road; // (between streets, at a junction: the one they were on)
    if (z !== this.zone) {
      this.zoneHold += TICK;
      if (this.zoneHold >= (z > this.zone ? ZONE_UP : ZONE_DOWN)) { this.zone = z; this.zoneName = ZONES[z]; this.zoneHold = 0; }
    } else this.zoneHold = 0;
    this.activeTarget = this.targetFor(this.zone);
    const { fx, fz } = this.heading(player), open = this.clock < this.openUntil;
    let active = 0;
    const due = [];
    for (const car of this.pool) {
      if (!car.path) continue;
      active++;
      if (car.knock) continue; // (a knocked car sorts itself out: updateKnocked)
      const dx = car.pos.x - px, dz = car.pos.z - pz, d = Math.hypot(dx, dz), along = dx * fx + dz * fz;
      // passed: well behind; or well off anywhere else — unless it's out ahead down an open road or the player's
      // own road, on its way in
      const kept = d < SPAWN.keep && along > SPAWN.keepCone * d && (open || this.roadOf(car.edge) === this.road);
      if ((d > SPAWN.behind && along < 0) || (d > SPAWN.gone && !kept)) {
        if (this.unseenCar(car)) due.push(car);
      }
    }
    // more out than wanted: stand the passed ones down first, then any other well out of shot (the latest out first)
    let over = active - this.activeTarget;
    due.sort((a, b) => b.id - a.id);
    while (over > 0 && due.length) { this.standDown(due.shift()); over--; this.stats.out++; }
    for (let i = this.pool.length - 1, n = 0; over > 0 && n < 2 && i >= 0; i--) {
      const car = this.pool[i];
      if (!car.path || car.knock || due.includes(car)) continue;
      if (Math.hypot(car.pos.x - px, car.pos.z - pz) < 60 || !this.unseenCar(car)) continue;
      this.standDown(car);
      over--; n++;
      this.stats.out++;
    }
    // fewer out than wanted: a couple more (the first in the pool's order first), with the passed ones — at most
    // SPAWN.perTick a pass: the rest of the passed ones stay where they are (out of sight) until the next
    due.length = Math.min(due.length, SPAWN.perTick);
    const more = [];
    for (let i = 0; over < 0 && more.length < 2 && due.length + more.length < SPAWN.perTick && i < this.pool.length; i++) if (!this.pool[i].path) { more.push(this.pool[i]); over++; }
    this.stats.recycled += due.length;
    this.stats.back += more.length;
    // (put out one a step, not all at once: update — a pass's work is spread over its first few steps)
    this.queue = [...due, ...more];
  }

  /**
   * Is there no room for `car` on the far side of the junction it's coming up to: a car standing (or crawling) in
   * its lane just past the junction, closer than its length and gap?
   */
  boxFull(car) {
    const nx = car.next, list = this.byEdge.get(nx.edge);
    if (!list?.length) return false;
    const e = this._box2 ?? (this._box2 = {});
    (nx.path ?? this.lanePath(nx.edge, nx.dir, nx.lane)).sample(0, e);
    const need = car.half * 2 + (car.gap0 ?? 3);
    for (const o of list) {
      if (o === car || o.dir !== nx.dir || o.speed > 2.5 || o.mode !== 'edge') continue;
      const rx = o.pos.x - e.x, rz = o.pos.z - e.z, a = rx * e.dx + rz * e.dz;
      if (a > -o.half && a < o.half + need && Math.abs(rx * -e.dz + rz * e.dx) < 2) return true;
    }
    return false;
  }

  /**
   * Must `car` (`remain` m short of its junction) let another go first? Anyone already crossing the same junction
   * whose way across meets its own (the two ways cross, or come out into the same lane or the lane beside it from
   * another street), or anyone coming up to it, on the move, with a way across that meets its own and due there
   * first (by time, at their speeds; a tie: the lower id). Cars held at a red light don't count: they aren't going yet.
   */
  giveWay(car, remain) {
    const node = car.dir > 0 ? car.edge.b : car.edge.a, mine = car.turn, nx = car.next;
    if (!mine) return false;
    const eta = remain / Math.max(car.speed, 2); // s to the junction (so a fast car settles who's first early enough)
    for (const o of this.cars) {
      if (o === car || o.agile || !o.path || o.knock || !o.next?.edge || !o.edge) continue;
      if ((o.dir > 0 ? o.edge.b : o.edge.a) !== node) continue; // (another junction)
      const inBox = o.mode === 'turn';
      if (!inBox) {
        if (o.mode !== 'edge' || o.waiting || o.speed < 0.5) continue;
        const oe = (o.path.length - o.s) / Math.max(o.speed, 2);
        if (oe > 3 || !(oe < eta - 0.3 || (Math.abs(oe - eta) <= 0.3 && String(o.id) < String(car.id)))) continue;
      } else if (Math.hypot(o.pos.x - car.pos.x, o.pos.z - car.pos.z) > 40) continue;
      const sameWay = o.edge === car.edge && o.dir === car.dir;
      if (sameWay && o.lane === car.lane) continue; // (the one ahead in its own lane: just following)
      const on = o.next;
      const merge = on.edge === nx.edge && on.dir === nx.dir && Math.abs(on.lane - nx.lane) <= (sameWay ? 0 : 1);
      if (merge) return { o, way: null };
      const way = inBox ? o.path : o.turn;
      if (this.crosses(mine, way)) return { o, way };
    }
    return null;
  }

  /**
   * How far along its lane `car` can pull up and still be clear of `way` (another car's way across the junction,
   * with room for its body): at an awkward junction the end of the lane can reach into another street's way across.
   */
  clearOf(car, way) {
    const L = car.path.length, a = this._co ?? (this._co = {}), p = way.p, reach = car.half + 1.4 + 1.3;
    for (let s = L - 0.3; s > car.s; s -= 1) {
      car.path.sample(s, a);
      const nx = a.x + a.dx * car.half, nz = a.z + a.dz * car.half; // (its nose there)
      let clear = true;
      for (let i = 0; i < p.length && clear; i += 2) {
        const dx = p[i] - (a.x + nx) / 2, dz = p[i + 1] - (a.z + nz) / 2;
        if (dx * dx + dz * dz < reach * reach) clear = false;
      }
      if (clear) return s;
    }
    return car.s;
  }

  /**
   * The lane point `ds` m from `car`'s place on its way (ahead +, behind −), into `out` (x, z, dx, dz): ahead round its
   * turn and on into the lane after it, behind back through the paths it came along (back1: the last, back2: the one
   * before); past what's known, straight on from the last end.
   */
  wayAt(car, ds, out) {
    let p = car.path, s = car.s + ds;
    if (s > p.length) {
      const nx = car.next;
      if (car.mode === 'edge' && car.turn) { s -= p.length; p = car.turn; }
      if (s > p.length && car.mode !== 'finale' && nx) {
        const after = nx.finale ?? nx.path ?? (nx.edge ? this.lanePath(nx.edge, nx.dir, nx.lane) : null);
        if (after) { s -= p.length; p = after; }
      }
      if (s > p.length) {
        p.sample(p.length, out);
        out.x += out.dx * (s - p.length); out.z += out.dz * (s - p.length);
        return out;
      }
    } else if (s < 0) {
      if (car.back1) { p = car.back1; s += p.length; }
      if (s < 0 && car.back2) { p = car.back2; s += p.length; }
      if (s < 0) {
        p.sample(0, out);
        out.x += out.dx * s; out.z += out.dz * s;
        return out;
      }
    }
    return p.sample(s, out);
  }

  /**
   * The body's pose with its middle `ds` m on along the way, like a real vehicle's: front and rear axles both on the
   * lane line, `car.axle` m either side of the middle (its half wheelbase, at least 2.2 m), so it only turns as it rolls
   * forward — over its whole wheelbase, a bus slowest of all — and never swings round on the spot at a kink in the lane
   * (user, 2026-12-30: "vehicles, especially buses, turn instantly to 45° instead of turning like a normal car where you
   * have to move forward to turn"). Into `out`: x, z its middle (cutting a little inside a bend), fx, fz its heading.
   */
  bodyAt(car, ds, out) {
    const h = this.axleOf(car);
    const F = this.wayAt(car, ds + h, this._axF ??= {}), R = this.wayAt(car, ds - h, this._axR ??= {});
    const fx = F.x - R.x, fz = F.z - R.z, L = Math.hypot(fx, fz);
    out.x = (F.x + R.x) / 2;
    out.z = (F.z + R.z) / 2;
    if (L > 1e-3) { out.fx = fx / L; out.fz = fz / L; } else { out.fx = F.dx; out.fz = F.dz; }
    return out;
  }

  /**
   * Would `car`, `ds` m further on, be deeper into another car's body than it is now? (A pair already overlapping —
   * lanes squeezed together on a narrow street — may carry on, but never push further in.)
   */
  wouldHit(car, ds) {
    const r = car.model.root.position;
    // its body now and `ds` on (bodyAt), carried with the same knock / pull-in offset it has now
    const b0 = this.bodyAt(car, 0, this._wb0 ??= {}), q = this.bodyAt(car, ds, this._q ??= {});
    const px = q.x + r.x - b0.x, pz = q.z + r.z - b0.z, elev = car.elev ?? 0;
    for (const o of this.cars) { // (everyone close, far off or not: crossing traffic comes from other streets)
      if (o === car || !(o.path || o.parked) || !o.circles || Math.abs((o.elev ?? 0) - elev) > 2) continue;
      const dx = o.pos.x - r.x, dz = o.pos.z - r.z;
      if (dx * dx + dz * dz > 196) continue;
      let now = -Infinity, then = -Infinity;
      for (let i = 0; i < car.offsets.length; i++) {
        const c = car.circles[i], bx = px + q.fx * car.offsets[i], bz = pz + q.fz * car.offsets[i];
        for (const oc of o.circles) {
          const rs = c.r + oc.r;
          now = Math.max(now, rs - Math.hypot(c.x - oc.x, c.z - oc.z));
          then = Math.max(then, rs - Math.hypot(bx - oc.x, bz - oc.z));
        }
      }
      if (then > 0.15 && then > now + 0.02) return true;
    }
    return false;
  }

  /**
   * Is the front of `car`'s queue a jam — not someone at a red light, at a bus stop, held at a lifting bridge or
   * waiting a moment for a gap? Follows what each car's held behind (car.lead) to the front: a wreck or a car left
   * in the lane, a ring of cars each waiting on the next (a deadlock), or the player sat in the way (not at the lights).
   */
  jammed(car, player) {
    const seen = this._jam ?? (this._jam = new Set());
    seen.clear();
    let c = car;
    for (let k = 0; k < 24; k++) {
      seen.add(c);
      const L = c.lead;
      if (!L) return !(c.atRed || c.dwell > 0 || c.blocked || c.yieldT > 0 || (c.waiting && (c.waitT ?? 0) < HONK.waitJam));
      if (L === player) { // (the player sat in the way — unless they're waiting at the lights themselves)
        const toLine = c.mode === 'edge' ? c.path.length - c.s : Infinity;
        return !(toLine < 35 && c.signalized && this.signals.state(c.axis) !== 'G');
      }
      if (L.parked) return true;
      if (seen.has(L)) return true; // (round in a ring)
      if (L.speed > 0.5) return false; // (it's moving: only slow)
      c = L;
    }
    return true;
  }

  /** How fed up `car` is, 0 (just started honking) … 1 (stuck a minute: HONK.furious). */
  temper(car) {
    return Math.max(0, Math.min(1, ((car.jamT ?? 0) - HONK.after) / (HONK.furious - HONK.after)));
  }

  /**
   * `car` sounds its horn, as fed up as it is (temper), if the player's near enough to hear it: main.js takes the
   * honks (takeHonks) and plays them. Returns how long it lasts (s), 0 if it didn't.
   */
  honk(car, player) {
    if (this.clock - this.lastHonk < HONK.spacing) return 0;
    if (Math.hypot(car.pos.x - player.pos.x, car.pos.z - player.pos.z) > HONK.range) return 0;
    const a = this.temper(car), r = this.rng(), q = () => this.rng();
    // the pattern: [start s, length s] for each press of the horn
    let notes;
    if (car.jamT >= HONK.furious && r < 0.65) notes = [[0, HONK.blast]]; // leaning on it
    else if (a > 0.6) notes = r < 0.5 ? [[0, 1.5 + q() * 1.5]] : [[0, 0.22], [0.34, 0.22], [0.68, 1.3 + q()]]; // toot-toot-blaaast
    else if (a > 0.25) notes = r < 0.5 ? [[0, 0.6 + q() * 0.6]] : [[0, 0.18], [0.28, 0.18], [0.56, 0.18]];
    else notes = r < 0.35 ? [[0, 0.15], [0.3, 0.15]] : [[0, 0.3 + q() * 0.25]]; // a polite toot (or two)
    // only so many long blasts at once: the rest press shorter for now
    this.blastEnds = (this.blastEnds ?? []).filter((t) => t > this.clock);
    const long = notes.some(([, l]) => l >= 1.5);
    if (long && this.blastEnds.length >= HONK.blasts) notes = [[0, 0.6 + q() * 0.4]];
    const len = Math.max(...notes.map(([t, l]) => t + l));
    if (notes.some(([, l]) => l >= 1.5)) this.blastEnds.push(this.clock + len);
    this.lastHonk = this.clock;
    car.hornPitch ??= car.bus || car.plow ? 0.78 : car.kind === 'van' ? 0.9 : car.kind === 'suv' || car.kind === 'pickup' ? 0.86 + this.rng() * 0.12 : 0.95 + this.rng() * 0.2;
    this.honks.push({ x: car.pos.x, z: car.pos.z, y: car.model.root.position.y, pitch: car.hornPitch, notes });
    this.stats.honks++;
    if (len >= HONK.blast) this.stats.blasts = (this.stats.blasts ?? 0) + 1;
    return len;
  }

  /** The horns since last asked (main.js, once a frame). */
  takeHonks() {
    if (!this.honks.length) return this.honks;
    const out = this.honks;
    this.honks = [];
    return out;
  }

  /** Do two ways across a junction (polylines) cross — away from where they start together? */
  crosses(A, B) {
    if (!A || !B) return false;
    const a = A.p, b = B.p;
    let ax0 = Infinity, ax1 = -Infinity, az0 = Infinity, az1 = -Infinity;
    for (let i = 0; i < a.length; i += 2) { ax0 = Math.min(ax0, a[i]); ax1 = Math.max(ax1, a[i]); az0 = Math.min(az0, a[i + 1]); az1 = Math.max(az1, a[i + 1]); }
    let hit = false;
    for (let j = 0; j < b.length && !hit; j += 2) hit = b[j] > ax0 - 2 && b[j] < ax1 + 2 && b[j + 1] > az0 - 2 && b[j + 1] < az1 + 2;
    if (!hit) return false;
    const near = (x, z, p) => Math.hypot(x - p[0], z - p[1]) < 1.5;
    const a0 = [a[0], a[1]], b0 = [b[0], b[1]];
    for (let i = 0; i + 3 < a.length; i += 2) {
      const x1 = a[i], z1 = a[i + 1], x2 = a[i + 2], z2 = a[i + 3];
      for (let j = 0; j + 3 < b.length; j += 2) {
        const x3 = b[j], z3 = b[j + 1], x4 = b[j + 2], z4 = b[j + 3];
        const d = (x2 - x1) * (z4 - z3) - (z2 - z1) * (x4 - x3);
        if (Math.abs(d) < 1e-9) continue;
        const t = ((x3 - x1) * (z4 - z3) - (z3 - z1) * (x4 - x3)) / d, u = ((x3 - x1) * (z2 - z1) - (z3 - z1) * (x2 - x1)) / d;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const x = x1 + (x2 - x1) * t, z = z1 + (z2 - z1) * t;
        if (near(x, z, a0) && near(x, z, b0)) continue; // (side by side off the same line)
        return true;
      }
    }
    return false;
  }

  /** Is lane `lane` of (edge, dir) taken near its start — a car in it there, or one about to come out into it? */
  laneTaken(car, edge, dir, lane) {
    for (const o of this.byEdge.get(edge) ?? []) {
      if (o !== car && o.dir === dir && o.lane === lane && o.mode === 'edge' && o.s < car.half + o.half + 12) return true;
    }
    for (const o of this.cars) {
      if (o === car || !o.path || o.next?.edge !== edge || o.next.dir !== dir || o.next.lane !== lane) continue;
      if (Math.hypot(o.pos.x - car.pos.x, o.pos.z - car.pos.z) < car.half + o.half + 10) return true;
    }
    return false;
  }

  /**
   * The cars a far one looks out for (FAR): the traffic on its own street and the one it's turning into, and
   * whatever stands or slides loose — not the whole city's.
   */
  nearList(car) {
    const out = this._near;
    out.length = 0;
    for (const o of this.byEdge.get(car.edge) ?? []) out.push(o);
    const nx = car.next?.edge;
    if (nx && nx !== car.edge) for (const o of this.byEdge.get(nx) ?? []) out.push(o);
    for (const o of this.statics) out.push(o);
    return out;
  }

  /**
   * Once a frame, after the camera has moved: a pool car far off wears its stand-in (car-hq.js's 'lod' kit, past
   * carRanges().trafficLod) and past trafficShadow casts no shadow (its contact patch stays under it); one the buildings
   * hide (occlusion.js) keeps only its shadow, or nothing past the shadow line; one under a pixel isn't drawn at all —
   * like the static city (draw-distance.js), and by the same layers, so nothing that can be seen changes. `minAngle`:
   * radians a pixel spans.
   */
  cull(camera, minAngle, occlusion) {
    const c = camera.position, box = this._box ?? (this._box = {}), R = carRanges();
    for (const car of this.pool) {
      if (!car.path) continue;
      const p = car.model.root.position, d = Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z);
      const standIn = car.standIn ? d > R.trafficLod[1] : d > R.trafficLod[0]; // (each with its gap: no flicker on the line)
      if (standIn !== car.standIn) { car.standIn = standIn; car.model.setFar?.(standIn); }
      const cast = car.casting ? d < R.trafficShadow[0] : d < R.trafficShadow[1];
      if (cast !== car.casting) { car.casting = cast; for (const m of car.meshes) if (m.userData.casts) m.castShadow = cast; }
      let mask = 1; // drawn
      if (d > 40) {
        if (car.tall / d < minAngle) mask = 0;
        else if (occlusion?.ready) {
          const r = car.half + 0.6;
          box.x0 = p.x - r; box.x1 = p.x + r; box.z0 = p.z - r; box.z1 = p.z + r; box.y1 = p.y + car.tall;
          if (occlusion.hidden(box)) mask = cast ? 2 : 0; // (layer 1: the sun's shadow camera still draws it — while it casts)
        }
      }
      car.culled = mask !== 1;
      if (car.mask === mask) continue;
      car.mask = mask;
      for (const m of car.meshes) m.layers.mask = mask;
    }
  }

  bump(car, ix, iz) {
    car.bump.vx += Math.max(-8, Math.min(8, ix));
    car.bump.vz += Math.max(-8, Math.min(8, iz));
    car.speed *= 0.6;
  }

  // --- collisions: momentum exchange, cars knocked free of their lanes -------------------------------
  /** Current velocity of a traffic car (lane motion, or its free slide when knocked). */
  velocityOf(car, out) {
    if (car.knock) { out.x = car.knock.vx; out.z = car.knock.vz; return out; }
    out.x = car.pos.dx * car.speed + car.bump.vx;
    out.z = car.pos.dz * car.speed + car.bump.vz;
    return out;
  }

  /**
   * Apply a velocity change (ivx, ivz) to a traffic car at contact point (px, pz). Taps just jostle it on
   * its springs; a real hit knocks it loose: it slides and spins across the street on scrubbing tyres,
   * bounces off walls and other cars, then pulls itself back into a lane (or is quietly recycled).
   */
  impulse(car, ivx, ivz, px, pz, hit = 0) {
    const mag = Math.hypot(ivx, ivz);
    car.onHit?.(mag); // (a parked car's alarm)
    if (hit > 0) car.onImpact?.(hit, px, pz); // (the closing speed of the hit, before it is solved)
    if (car.fixed) return; // (a loaded garbage truck at the kerb, or a spilled flatbed: it never moves)
    if (!car.knock && mag < 2.2) { if (!car.parked) this.bump(car, ivx * 0.8, ivz * 0.8); return; } // (a parked car just takes a tap)
    if (!car.knock) {
      const r = car.model.root;
      car.passOff = car.passV = 0; // (knocked out of a pass round a kerb stop: it comes back on a lane, not beside it)
      car.skidTrail = null;
      car.knock = { x: r.position.x, z: r.position.z, yaw: car.yaw ?? Math.atan2(car.pos.dx, car.pos.dz), vx: car.pos.dx * car.speed, vz: car.pos.dz * car.speed, w: 0, t: 0, still: 0, roll: 0 };
      car.bump.x = car.bump.z = car.bump.vx = car.bump.vz = 0;
      car.speed = 0;
      car.model.brake.visible = false;
      if (car.agile) car.weave = car.weaveV = car.weaveT = 0;
    }
    const k = car.knock;
    k.vx += ivx;
    k.vz += ivz;
    if (k.drive && mag > 6) k.stun = Math.min(1.2, mag / 12); // a free driver hit hard: a moment out of control
    // spin from an off-centre hit (yaw: +z turning towards +x); long, heavy bodies spin less
    const rx = px - k.x, rz = pz - k.z, Lc = car.half * 2;
    k.w += Math.max(-4, Math.min(4, (6 / (Lc * Lc)) * (rz * ivx - rx * ivz)));
    k.still = 0;
  }

  updateKnocked(car, dt, player) {
    const k = car.knock;
    k.t += dt;
    if (k.drive) { // a car with its own driver (ai-pilot.js): throttle, brakes, steering and grip, not a slide
      car.ai.pilot.drive(car, k, dt);
      if (car.knock !== k) return; // (it went onto the rails)
    } else {
      if (car.agile && k.t > 6) { this.recoverAgile(car, k.x, k.z); return; } // pinned / still sliding: back in it
      // sliding tyres scrub the motion off fast (a bus less so); the spin decays as the car digs in
      const sp = Math.hypot(k.vx, k.vz);
      if (sp > 1e-4) {
        const dec = Math.min(sp, (car.bus ? 6.5 : car.mass > 1.4 ? 10 : 12.5) * dt);
        k.vx -= (k.vx / sp) * dec;
        k.vz -= (k.vz / sp) * dec;
      }
      k.w *= Math.exp(-(sp > 2 ? 1.6 : 4) * dt);
    }
    k.x += k.vx * dt;
    k.z += k.vz * dt;
    k.yaw += k.w * dt;
    let fx = Math.sin(k.yaw), fz = Math.cos(k.yaw);
    // walls, buildings, piers (level-aware like the player)
    const world = this.city?.world, res = this._res ?? (this._res = {});
    const elev = car.elev ?? 0;
    const filter = elev > 0.5 ? TALL_ONLY : null;
    for (let i = 0; i < car.offsets.length; i++) {
      const c = car.circles[i];
      const cx = k.x + fx * car.offsets[i], cz = k.z + fz * car.offsets[i];
      const hitWorld = (w, f) => {
        w.resolveCircle(cx, cz, c.r, res, f);
        if (!res.hit) return;
        k.x += res.x - cx;
        k.z += res.z - cz;
        const vn = k.vx * res.nx + k.vz * res.nz;
        if (vn < 0) { k.vx -= res.nx * vn * 1.3; k.vz -= res.nz * vn * 1.3; k.w *= 0.7; }
      };
      if (world) hitWorld(world, filter);
      if (this.decks && elev > 0.5) hitWorld(this.decks.world, this.decks.atLevel(elev));
      if (this.decks) hitWorld(this.decks.levelWorld, this.decks.atLevel(elev)); // a lid's railings / the tunnel walls under it
    }
    // chain reactions: a sliding car shunts the traffic it slides into (and the parked cars and wrecks)
    const va = this._va ?? (this._va = {}), vb = this._vb ?? (this._vb = {});
    for (const o of this.cars) {
      if (o === car || !(o.path || o.parked) || Math.abs((o.elev ?? 0) - elev) > 2) continue;
      const ddx = o.pos.x - k.x, ddz = o.pos.z - k.z;
      if (ddx * ddx + ddz * ddz > 196) continue;
      for (let i = 0; i < car.offsets.length; i++) {
        const ax = k.x + fx * car.offsets[i], az = k.z + fz * car.offsets[i], ar = car.circles[i].r;
        for (const oc of o.circles) {
          const dx = ax - oc.x, dz = az - oc.z, rs = ar + oc.r, d2 = dx * dx + dz * dz;
          if (d2 >= rs * rs) continue;
          const d = Math.sqrt(d2) || 1e-4, nx = dx / d, nz = dz / d, depth = rs - d;
          this.velocityOf(car, va);
          this.velocityOf(o, vb);
          const rel = (va.x - vb.x) * nx + (va.z - vb.z) * nz;
          const share = o.knock ? o.mass / (o.mass + car.mass) : 1;
          k.x += nx * depth * share;
          k.z += nz * depth * share;
          if (o.knock) { o.knock.x -= nx * depth * (1 - share); o.knock.z -= nz * depth * (1 - share); }
          if (rel >= 0) continue;
          const J = (-(1.3) * rel) / (1 / car.mass + 1 / o.mass);
          k.vx += (J / car.mass) * nx;
          k.vz += (J / car.mass) * nz;
          this.impulse(o, (-J / o.mass) * nx, (-J / o.mass) * nz, oc.x, oc.z, -rel);
        }
      }
    }
    fx = Math.sin(k.yaw); fz = Math.cos(k.yaw);
    // level: stay on the deck we were on (parapets keep us there), else the street / a dip below it
    if (this.decks && elev > 0.3) {
      const q = this.decks.query(k.x, k.z, this._dq ?? (this._dq = []));
      let best = null, bd = 1.5;
      for (const c of q) { const dd = Math.abs(c.y - elev); if (dd < bd) { bd = dd; best = c.y; } }
      car.elev = best ?? Math.max(0, elev - 14 * dt);
    } else {
      const below = elev < -1.5; // down in a sunk street's trench or tunnel: its floor, not the cover over it
      const f = this.city?.surface ? this.city.surface.heightAt(k.x, k.z, below) : 0;
      // up at street level on a flat lid over a sunk street (Wabash over Hubbard), we ride the lid, not the floor below
      const lid = this.decks && !below ? this.decks.query(k.x, k.z, this._dq ?? (this._dq = [])).find((c) => c.deck.lid) : null;
      car.elev = lid ? lid.y : f < -0.05 ? f : 0;
      k.curb = f > 0 && f < 0.5 ? f : 0; // up on the sidewalk
    }
    // the rest of the traffic sees where we really are
    car.pos.x = k.x; car.pos.z = k.z; car.pos.dx = fx; car.pos.dz = fz;
    const r = car.model.root;
    r.visible = true;
    r.position.set(k.x, groundAt(k.x, k.z) + car.elev + (k.curb ?? 0), k.z);
    r.rotation.order = 'YXZ';
    r.rotation.y = k.yaw;
    const lateral = k.vx * fz - k.vz * fx; // sideways slide leans the body out
    k.roll += (Math.max(-0.12, Math.min(0.12, -lateral * 0.012)) - k.roll) * Math.min(1, dt * 10);
    r.rotation.z = k.roll;
    r.rotation.x = -Math.atan2(groundAt(k.x + fx * 1.6, k.z + fz * 1.6) - groundAt(k.x - fx * 1.6, k.z - fz * 1.6), 3.2);
    car.yaw = k.yaw;
    for (let i = 0; i < car.offsets.length; i++) {
      car.circles[i].x = k.x + fx * car.offsets[i];
      car.circles[i].z = k.z + fz * car.offsets[i];
    }
    if (k.drive) return; // (its driver sorts itself out)
    // scrubbing sideways: each rear wheel lays a dark mark along its path
    const skidSp = Math.hypot(k.vx, k.vz);
    if (skidSp > 2.5 && this.effects?.skids) {
      const m = car.model, y = r.position.y + 0.03, cos = Math.cos(k.yaw), sin = Math.sin(k.yaw);
      const trails = car.skidTrail ?? (car.skidTrail = [null, null]);
      for (let i = 0; i < 2; i++) {
        const s = i === 0 ? -1 : 1;
        const x = k.x + cos * m.wheelX * s - sin * m.wheelZ, z = k.z - sin * m.wheelX * s - cos * m.wheelZ;
        const t = trails[i];
        if (t && Math.hypot(x - t.x, z - t.z) > 0.25) {
          this.effects.skids.add(t.x, t.z, x, z, y, 0.3);
          trails[i] = { x, z };
        } else if (!t) trails[i] = { x, z };
      }
    } else car.skidTrail = null;
    // come to rest → pull back into a lane, or get recycled once the player has moved on
    if (Math.hypot(k.vx, k.vz) < 0.4 && Math.abs(k.w) < 0.25) k.still += dt;
    else k.still = 0;
    if (car.agile) {
      // a fleeing car / racer spun out pulls away again as soon as it has come to rest — straight off the lane
      // it's sitting in if that runs its way, else eased onto the nearest one that does (recoverAgile), never
      // left sitting there for long
      const P = car.suspect && !car.ambient ? this.player?.pos : null; // (the Police Pursuit suspect)
      const px = P ? P.x - k.x : 0, pz = P ? P.z - k.z : 0, pd = Math.hypot(px, pz) || 1;
      const atCruiser = P && pd < 90 && (px * fx + pz * fz) / pd > 0.5; // it spun round to face the cruiser
      if (!car.racer && !atCruiser && k.still > 0.5 && Math.floor(k.still / 0.5) !== Math.floor((k.still - dt) / 0.5) && this.tryRejoin(car)) return;
      if (k.still > 0.5 && k.t > 2.5) this.recoverAgile(car, k.x, k.z);
      return;
    }
    // (never a parked car — a kerb car or an event's wreck: it has no driver, and put on a lane with no cruise
    // speed it would drive off at NaN m/s, and the NaN spreads through every car it touches, the player's too)
    if (!car.parked && k.still > 1.6 && k.still - dt <= 1.6) this.tryRejoin(car);
    if (car.knock && k.still > 1.6) {
      const far = Math.hypot(k.x - player.pos.x, k.z - player.pos.z);
      if (car.parked) { /* a parked wreck: it stops where the hit left it (its own event clears it) */ }
      else if ((far > 55 || k.t > 30) && (car.pool ? this.unseenCar(car) : !this.sight?.sees(k.x, k.z))) { // (not in shot)
        if (car.pool) { car.knock = null; this.placeBatch([car], player); } else this.spawnNear(car, player.pos.x, player.pos.z, 110, 200);
      }
      else if (Math.floor(k.still) !== Math.floor(k.still - dt)) this.tryRejoin(car);
    }
  }

  /** Find a lane we're sitting in (or right beside) heading our way and drive off along it. */
  tryRejoin(car) {
    const k = car.knock;
    const fx = Math.sin(k.yaw), fz = Math.cos(k.yaw), a = this._a;
    let best = null, bd = 3.2;
    for (const d of this.directed) {
      const e = d.edge;
      const [x0, z0] = e.pts[0];
      if (Math.abs(x0 - k.x) > e.len + 20 || Math.abs(z0 - k.z) > e.len + 20) continue;
      const lanes = this.lanesFor(e);
      for (let lane = 0; lane < lanes.length; lane++) {
        if (car.bus && lane !== lanes.length - 1) continue;
        const path = this.lanePath(e, d.dir, lane);
        // nearest point on this lane (coarse 2 m scan is plenty)
        for (let s = 0; s <= path.length; s += 2) {
          path.sample(s, a);
          const dist = Math.hypot(a.x - k.x, a.z - k.z);
          if (dist >= bd || a.dx * fx + a.dz * fz < 0.75) continue;
          bd = dist;
          best = { e, dir: d.dir, lane, s, x: a.x, z: a.z };
        }
      }
    }
    if (!best || best.s > this.lanePath(best.e, best.dir, best.lane).length - 4) return false;
    // only a lane at our own level (not the viaduct overhead or the street under it)
    const dk = this.decks?.byEdge.get(best.e);
    const laneY = dk ? this.decks.heightAt(dk, this.decks.nearest(dk, best.x, best.z, this._dn ?? (this._dn = {})).s) : 0;
    if (Math.abs(laneY - (car.elev ?? 0)) > 1.2) return false;
    const yaw = k.yaw;
    car.knock = null;
    this.enterEdge(car, best.e, best.dir, best.lane, best.s);
    car.path.sample(car.s, car.pos);
    // ease the body from where it came to rest onto the lane (soft spring) and set off again
    car.bump.x = k.x - best.x; car.bump.z = k.z - best.z; car.bump.vx = car.bump.vz = 0;
    car.soft = 2.5;
    car.yaw = yaw;
    car.speed = 0;
    car.stuck = 0;
    return true;
  }

  // --- simulation ---------------------------------------------------------------------------
  update(dt, player) {
    // ambient emergency vehicles running their sirens: the traffic ahead of them pulls over
    this.sirenCars.length = 0;
    for (const car of this.cars) if (car.siren && car.sirenOn && car.path && !car.knock) this.sirenCars.push(car);
    // vehicles standing at the kerb (an ambient event's): the traffic eases out round them (kerbPass)
    this.kerbStops.length = 0;
    for (const car of this.cars) if (car.kerb && car.parked && !car.knock) this.kerbStops.push(car);
    // who's on which street this step (a far car looks out only for its own street's traffic: nearList)
    this.clock += dt;
    for (const list of this.byEdge.values()) list.length = 0;
    this.statics.length = 0;
    const px = player.pos.x, pz = player.pos.z;
    for (const car of this.cars) {
      if (car.parked || car.knock) { this.statics.push(car); continue; }
      if (!car.path) continue;
      let list = this.byEdge.get(car.edge);
      if (!list) this.byEdge.set(car.edge, (list = []));
      list.push(car);
      if (car.pool) car.far = car.culled || (car.pos.x - px) ** 2 + (car.pos.z - pz) ** 2 > FAR * FAR;
    }
    for (const car of this.cars) if (car.path) this.updateCar(car, dt, player);
    for (const car of this.cars) if (car.parked && car.knock) this.updateKnocked(car, dt, player); // a wreck shoved by a hit
    if (this.queue?.length) this.placeBatch(this.queue, player, 1); // the pool's cars due back out: one a step
    this.respawnClock -= dt;
    if (this.respawnClock <= 0) {
      this.respawnClock = TICK;
      this.tickPool(player);
      for (const car of this.cars) {
        if (car.pool || car.agile || car.parked) continue; // the pursuit / race / an ambient event owns these
        const d = car.path ? Math.hypot(car.pos.x - player.pos.x, car.pos.z - player.pos.z) : Infinity;
        // anyone else's car left behind on the lanes is moved on to a street near the player — but not while it's
        // still in shot (down a long straight road the camera can see it a long way off)
        if (d > 230 && !(car.path && this.sight?.sees(car.pos.x, car.pos.z, { y: car.pos.y }))) this.spawnNear(car, player.pos.x, player.pos.z, 110, 200);
      }
    }
  }

  updateCar(car, dt, player) {
    if (car.knock?.drive) { this.updateKnocked(car, dt, player); return; } // driving free (ai-pilot.js): its own driver
    if (car.caught || car.hold || (car.finished && car.mode !== 'finale' && !(car.rollOn > 0))) { car.speed = 0; car.model.brake.visible = true; return; } // pulled over / on the grid / parked past the line (an off-road finish rolls on to its spot)
    if (car.knock) { this.updateKnocked(car, dt, player); return; }
    if (car.ai?.pilot.onRails(car, dt)) { this.updateKnocked(car, dt, player); return; } // off the rails, free again
    // A fleeing suspect keeps its escape plan live: as it nears the junction it looks again at where the
    // cruiser is and which way it points, so a stale plan never turns it back into the cruiser. A pursuer
    // bound for a moving quarry looks again the same way, and so does a run whose destination has moved on.
    if ((car.suspect || car.chase || car.dest || (car.cop && car.goal)) && car.mode === 'edge' && !car.nextFresh && car.next && car.path.length - car.s < 35) {
      car.nextFresh = true;
      const endNode = car.dir > 0 ? car.edge.b : car.edge.a;
      const next = this.chooseNext(car.edge, car.dir, endNode, car.lane, this.wayFrom(car), car);
      if (next) {
        car.next = next;
        this.mergeOut(car);
        const t = this.turnPath(car.path, next.path ?? this.lanePath(next.edge, next.dir, next.lane));
        car.turn = t.path;
        car.turnKind = t.kind;
      }
    }
    // … and one pinned at a corner (a pile-up, the cruiser holding it) goes back onto the nearest open
    // lane instead of sitting there
    if (car.suspect) {
      car.pinned = car.speed < 0.8 ? (car.pinned ?? 0) + dt : 0;
      if (car.pinned > 3) { car.pinned = 0; this.recoverAgile(car, car.pos.x, car.pos.z); car.ram = 1.5; return; } // (and shove out)
    }
    // ordinary traffic on a multi-lane artery keeps it moving (ARTERY_*): a touch quicker, runs an amber it can make
    const artery = !car.agile && car.edge && this.tierOf(car.edge) === 2;
    let target = car.cruise * (artery ? ARTERY_CRUISE : 1);
    car.waiting = false;
    car.atRed = false;
    car.lead = null;
    if (car.rollOn > 0) target = Math.min(target, Math.sqrt(2 * 9 * Math.max(0, car.rollOn - 0.3))); // over the line: on through the box, pulling up past it
    if (car.mode === 'finale') {
      target = Math.min(target, car.finished ? 9 : 22, Math.sqrt(2 * 6 * Math.max(0, car.path.length - car.s - 0.3))); // across the park, then pull up in the box
    } else if (car.mode === 'turn') {
      if (car.turnKind !== 'straight') target = Math.min(target, car.agile ? (car.racer ? car.turnV : car.chased ? 15 : 9) : 7);
    } else {
      const remain = car.path.length - car.s;
      if (car.turnKind === 'end') target = Math.min(target, Math.sqrt(2 * 6 * Math.max(0, remain - 0.3)));
      else if (car.turnKind !== 'straight') target = Math.min(target, car.racer ? Math.sqrt(car.turnV * car.turnV + 2 * 17 * remain) : car.agile && car.chased ? Math.sqrt(225 + 2 * 11 * remain) : Math.sqrt(49 + 2 * 5 * remain)); // racers and chased suspects brake late and hard
      if (car.signalized && !car.agile) {
        const st = this.signals.state(car.axis);
        // (a long one — a bus, a flatbed — pulls up by its nose, not its middle: short of the crosswalk, not over it)
        const line = remain - Math.min(Math.max(0, car.half - 2.4), Math.max(0, car.path.length - car.half - 1));
        const mustStop = st === 'R' || (st === 'Y' && (artery ? line > car.speed * 1.8 + 4 : line > car.speed * 1.1 + 1.5));
        if (mustStop) {
          target = Math.min(target, Math.sqrt(2 * 6.5 * Math.max(0, line - 0.3)));
          car.waiting = car.atRed = line < 4;
        }
      }
    }

    // a pursuer keeps station behind its quarry: closes in fast when it falls back, never runs into it
    if (car.follow) target = Math.min(target, this.followSpeed(car));

    // lights on the way (police / fire on a call — the player's, or an ambient one with its siren going), from
    // behind or head-on down the other lanes: pull over to the curb and slow right down until it's by
    if (!car.agile && car.mode === 'edge') {
      if (this.emergency || this.rush) this.yieldTo(car, player.pos.x, player.pos.z, Math.sin(player.heading), Math.cos(player.heading), !this.emergency && !!this.rush);
      for (const e of this.sirenCars) this.yieldTo(car, e.pos.x, e.pos.z, e.pos.dx, e.pos.dz);
    }
    if (car.yieldT > 0) {
      car.yieldT -= dt;
      const lanes = this.lanesFor(car.edge), curb = car.mode === 'edge' && car.lane === lanes.length - 1;
      target = Math.min(target, curb ? 1.5 : 4);
      car.yieldRoom = car.mode === 'edge' ? (curb ? Math.max(0, Math.min(2.0, car.edge.w / 2 - (lanes[car.lane] ?? 0) - 1.1)) : 0.6) : 0;
    } else car.yieldRoom = 0;
    car.yieldPull = (car.yieldPull ?? 0) + ((car.yieldRoom ?? 0) - (car.yieldPull ?? 0)) * Math.min(1, dt * 2);

    // CTA buses: brake for the stop on this block, pull in to the curb, dwell, pull away
    if (car.bus) {
      const key = `${car.edge?.id}|${car.dir}`;
      const sStop = car.mode === 'edge' && this.stops?.get(key);
      if (car.dwell > 0) {
        car.dwell -= dt;
        target = 0;
        car.waiting = true;
      } else if (sStop && car.served !== key) {
        const [s0] = this.laneSpan(car.edge, car.dir, car.edge.len);
        const remain = sStop - s0 - car.s;
        if (remain > -1) {
          target = Math.min(target, Math.sqrt(2 * 2.2 * Math.max(0, remain - 0.2)) + 0.2);
          if (remain < 0.8 && car.speed < 1.2) { car.dwell = 4.5; car.served = key; car.speed = 0; }
        }
        car.pullTarget = remain < 26 && remain > -1 ? 1 : 0;
      } else car.pullTarget = car.dwell > 0 ? 1 : 0;
      car.pull += ((car.pullTarget ?? 0) - car.pull) * Math.min(1, dt * 1.5);
    }

    if (car.racer) { // failsafe: wedged for 3 s (pressed into a car that won't move) → a moment to push through
      car.wedged = car.speed < 1 ? (car.wedged ?? 0) + dt : 0;
      if (car.wedged > 3) { car.phase = 1.2; car.wedged = 0; }
      if (car.phase > 0) car.phase -= dt;
    }
    car.blocked = false;
    car.passWant = 0;
    if (car.agile && !(car.phase > 0)) {
      target = this.steerSuspect(car, target, dt, player);
      // not even a siren gets a car over a bridge that's lifting: it pulls up at the gates
      target = this.stopForObstacles(car, target, car.pos.dx, car.pos.dz, true);
    } else if (car.ghost <= 0) {
      const fx = car.pos.dx, fz = car.pos.dz;
      // its own following distance: a bumper gap when stopped, a time gap while moving (FOLLOW)
      const s0 = car.gap0 ?? 3, T = car.headway ?? 1.3;
      const look = car.mode === 'turn' ? 14 : Math.max(28, 12 + car.speed * (T + 1));
      const selfOff = car.passOff ?? 0; // a car shifted into another lane sees obstacles from where it really is
      const sx = car.pos.x - fz * selfOff, sz = car.pos.z + fx * selfOff;
      let lead = null; // what it's held behind
      const consider = (ox, oz, half, oe = 0, who = null) => {
        if (Math.abs(oe - (car.elev ?? 0)) > 2.5) return; // over / under us
        const rx = ox - sx, rz = oz - sz;
        const ahead = rx * fx + rz * fz;
        if (ahead <= 0 || ahead > look) return;
        if (Math.abs(rx * -fz + rz * fx) > 2.3) return;
        const room = Math.max(0, ahead - car.half - half - s0); // past the gap it keeps
        const v = Math.min(Math.sqrt(2 * FOLLOW.brake * room), room / T);
        if (v < target) { target = v; lead = who; }
      };
      // a vehicle standing at the kerb ahead: out round it when the way beside it is clear, else wait for a gap
      const gapWait = this.kerbPass(car, player);
      // (a far pool car — FAR off, or hidden behind the buildings — looks out only for its own street's traffic)
      for (const o of car.far ? this.nearList(car) : this.cars) {
        if (o === car || !(o.path || o.parked)) continue;
        if (o.kerb && this.goesBy(car, o)) continue; // eased out far enough to go by it
        if (o.recoveryZone && this.recoveryGoesBy(car, o)) continue; // merged into an open lane beside the crane scene
        const latOff = o.zoneMerge ? (o.passOff ?? 0) : 0; // a merging car is seen where it is actually shifting
        consider(o.pos.x - o.pos.dz * latOff, o.pos.z + o.pos.dx * latOff, o.half, o.elev ?? 0, o);
      }
      // a pursuing cruiser on the lanes for a moment never counts the player as an obstacle: it is lining
      // them up to ram, not queueing behind them (ai-pilot.js does the same on its whiskers)
      if (!(car.cop && car.hunting)) consider(player.pos.x, player.pos.z, player.half, player.elev ?? 0, player);
      // people out on a crosswalk in its way (sidewalk-crowd.js sets `crossers`) — down the lane, or round its turn into
      // the street they're crossing: it waits for them, short of them — a wait, not a jam
      if (this.crossers?.length && Math.abs(car.elev ?? 0) < 2.5) { // (not one up on a deck over them)
        const d = this.wayAhead(car, car.half + 4 + car.speed * 1.5, (car.model?.width ?? 2.2) / 2 + 0.6, this.crossers);
        if (d != null) {
          const room = Math.max(0, d - car.half - 1.2), v = Math.min(Math.sqrt(2 * FOLLOW.brake * room), room / T);
          if (v < target) { target = v; if (car.speed < 0.5) car.waiting = true; }
        }
      }
      car.lead = lead; // (what it's held behind: a jam's front is found by following these — jammed)
      // don't block the box: no room on the far side of the junction for it, it waits at the line — and it waits
      // its turn there for a car already crossing into its lane, or one level with it that would cut across it
      if (car.pool && car.mode === 'edge' && car.next?.edge && car.turnKind !== 'end') {
        const remain = car.path.length - car.s;
        if (remain < Math.max(20, car.speed * 2.5)) {
          const give = remain < Math.max(12, car.speed * 2.5) ? this.giveWay(car, remain) : null;
          if (give || this.boxFull(car)) {
            // (giving way to one crossing: it pulls up short of that one's way across, not on top of it)
            const stop = give?.way ? this.clearOf(car, give.way) : car.path.length - 0.3;
            target = Math.min(target, Math.sqrt(2 * 6.5 * Math.max(0, stop - car.s)));
            if (stop - car.s < 4 || car.speed < 0.5) car.waiting = true;
          }
        }
      }
      if (gapWait != null) { // held for a gap a few metres back (room to pull out): a wait, not a jam
        target = Math.min(target, Math.sqrt(2 * 6 * Math.max(0, gapWait - 9)));
        if (car.speed < 0.5) car.waiting = true;
      }
      if (Math.abs(car.passOff ?? 0) > 0.3) target = Math.min(target, 8); // going round it at a crawl
      target = this.stopForObstacles(car, target, fx, fz);
    } else car.ghost -= dt;

    const po = car.passOff ?? 0, rate = Math.min(1.6, Math.max(0.25 + car.speed * 0.4, car.zoneMerge ? 1.1 : 0)); // (merging round a crane scene keeps shifting even when held to a crawl)
    const pn = po + (car.passWant - po) * Math.min(1, dt * rate);
    car.passV = dt > 0 ? (pn - po) / dt : 0; // (sideways speed: the body turns into the move)
    car.passOff = Math.abs(pn) < 0.01 && !car.passWant ? 0 : pn;

    const was = car.speed;
    // a pursuit launch (a cruiser off its stakeout, race-police.js) pulls harder for its first few seconds
    const acc = (car.accel ?? 6.5) * (car.launch > 0 ? (car.launchMul ?? 1) : 1) * (artery && car.speed < 6 ? ARTERY_LAUNCH : 1);
    if (car.speed < target) car.speed = Math.min(target, car.speed + acc * dt);
    else car.speed = Math.max(target, car.speed - (car.brakeRate ?? 18) * dt);
    // brake lights while slowing or held at a stop (queues at red lights glow red after dark)
    car.model.brake.visible = car.speed < was - 1e-3 || car.speed < 0.3;

    // never into another car: if the next bit of its way would push it into one, it stops there and waits
    if (!car.agile && car.speed > 0 && car.mode !== 'finale' && this.wouldHit(car, car.speed * dt + 0.6)) {
      car.speed = 0;
      car.model.brake.visible = true;
    }
    // held up: it waits (it never squeezes through) — and with a jam at the front of its queue, it honks (HONK)
    if (!car.agile && car.speed < 0.2) {
      car.waitT = car.waiting ? (car.waitT ?? 0) + dt : 0;
      car.held = !car.waiting && !car.blocked && car.turnKind !== 'end' ? (car.held ?? 0) + dt : 0;
    } else car.held = car.waitT = 0;
    if (!car.agile) { // its temper: stuck time, kept while the queue creeps, cooling once it's driving freely
      if (car.held > 0) car.jamT = (car.jamT ?? 0) + dt;
      else if (car.speed > 5 && car.jamT) car.jamT = Math.max(0, car.jamT - 10 * dt);
    }
    if ((car.held > HONK.after || (car.jamT > HONK.after && car.held > 1)) && (car.honkT = (car.honkT ?? this.rng()) - dt) <= 0) {
      const len = this.jammed(car, player) ? this.honk(car, player) : 0, a = this.temper(car);
      const [g0, g1] = [HONK.gap[0] + (HONK.gapFurious[0] - HONK.gap[0]) * a, HONK.gap[1] + (HONK.gapFurious[1] - HONK.gap[1]) * a];
      car.honkT = len + g0 + this.rng() * (g1 - g0);
    }

    car.s += car.speed * dt;
    if (car.rollOn > 0 && (car.rollOn -= car.speed * dt) < 0.5) car.rollOn = 0; // pulled up: parked from here on
    let guard = 0;
    while (car.s > car.path.length && guard++ < 8) {
      if (car.mode === 'finale') { car.s = car.path.length; break; } // parked in the box
      if (car.mode === 'edge') {
        if (!car.next) {
          // dead end (barricaded exit): recycle this car somewhere near the player (the suspect nearby)
          if (car.agile) { this.recoverAgile(car, car.pos.x, car.pos.z); return; }
          if (car.pool ? this.unseenCar(car) : !this.sight?.sees(car.pos.x, car.pos.z)) {
            if (car.pool) this.placeBatch([car], player); else this.spawnNear(car, player.pos.x, player.pos.z, 90, 200);
            return;
          }
          car.s = car.path.length; car.speed = 0; // in shot: it waits at the barricade until nobody's looking
          break;
        }
        car.s -= car.path.length;
        car.mode = 'turn';
        car.back2 = car.back1; car.back1 = car.path;
        car.path = car.turn;
      } else if (car.next.finale) {
        car.s -= car.path.length;
        car.mode = 'finale';
        car.back2 = car.back1; car.back1 = car.path;
        car.path = car.next.finale;
        car.turnKind = 'end';
        car.next = null;
      } else {
        car.s -= car.path.length;
        const nx = car.next;
        // drifting a lane over on the way through: only if that lane's free alongside, else it keeps its own
        if (nx.same != null && nx.lane !== nx.same && this.laneTaken(car, nx.edge, nx.dir, nx.lane)) {
          const off = this.lanesFor(nx.edge)[nx.same];
          nx.path = Math.abs(nx.start - off) > 0.2 ? this.veerPath(nx.edge, nx.dir, nx.start, nx.same) : null;
          nx.lane = nx.same;
        }
        const b1 = car.path, b2 = car.back1;
        this.enterEdge(car, nx.edge, nx.dir, nx.lane, car.s, nx.path);
        car.back1 = b1; car.back2 = b2; // (driven on into it: its tail is still back round the turn)
      }
    }
    car.path.sample(car.s, car.pos);
    if (car.agile) { // swerve: everyone (traffic, minimap, pursuit) sees where it really is
      car.pos.x -= car.pos.dz * car.weave;
      car.pos.z += car.pos.dx * car.weave;
    }

    const b = car.bump;
    const K = car.soft > 0 ? 5 : 36, C = car.soft > 0 ? 4.5 : 7; // after a knock: drift back in gently
    car.soft = Math.max(0, car.soft - dt);
    if (b.x || b.z || b.vx || b.vz) { // (a body at rest on its springs stays put)
      b.vx += (-b.x * K - b.vx * C) * dt;
      b.vz += (-b.z * K - b.vz * C) * dt;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      if (!car.soft && Math.abs(b.x) + Math.abs(b.z) + Math.abs(b.vx) + Math.abs(b.vz) < 1e-3) b.x = b.z = b.vx = b.vz = 0;
    }
    this.place(car, dt);
    if (car.agile && !(car.phase > 0)) this.suspectContacts(car);
  }

  // --- round a kerb stop ------------------------------------------------------------------------
  /**
   * A vehicle standing at the kerb ahead in our lane (an ambient event's: a breakdown, a garbage truck …): sets
   * car.passWant, the sideways shift (m, + right) that takes us past its street side, when the road is wide
   * enough and the strip we'd drive along is free — the next lane alongside and ahead, or, on a two-way street,
   * the oncoming lane far enough ahead that nothing meets us there. Once we're most of the way out we carry on
   * round. While we're held behind it for a gap, returns the room (m) from our nose to its tail — we wait a few
   * lengths back, so there's road to pull out on — else null (no room to go round at all, or nothing there).
   */
  kerbPass(car, player) {
    car.passWant = 0;
    if (car.mode !== 'edge') { car.zoneMerge = false; return null; }
    const zWait = this.recoveryZonePass(car, player);
    if (!this.kerbStops.length) return zWait;
    const zoneWant = car.passWant ?? 0;
    const fx = car.pos.dx, fz = car.pos.dz, hw = (car.model.width ?? 2.3) / 2;
    let kWant = 0, end = 0, room = Infinity;
    for (const o of this.kerbStops) {
      if (Math.abs((o.elev ?? 0) - (car.elev ?? 0)) > 2) continue;
      const rx = o.pos.x - car.pos.x, rz = o.pos.z - car.pos.z, ahead = rx * fx + rz * fz;
      if (ahead > 40 || ahead < -(o.half + car.half + 1)) continue; // (until our tail is past its nose)
      const lat = rx * -fz + rz * fx, clear = (o.halfW ?? 1.2) + hw + 0.4;
      if (Math.abs(lat) >= clear) continue; // not in our way
      const w = lat > 0 ? lat - clear : lat + clear; // out past its street side
      if (Math.abs(w) > Math.abs(kWant)) kWant = w;
      end = Math.max(end, ahead + o.half);
      room = Math.min(room, ahead - o.half - car.half);
    }
    if (!kWant) return zWait;
    const want = Math.abs(kWant) > Math.abs(zoneWant) ? kWant : zoneWant || kWant;
    const off = this.lanesFor(car.edge)[car.lane] ?? 0;
    if (Math.abs(off + want) > car.edge.w / 2 - hw - 0.15) return zWait; // the street's too narrow: it waits (and in the end edges by)
    if (Math.abs(car.passOff ?? 0) < Math.abs(want) * 0.5) { // not out yet: only into a free strip
      const v = this._pv ?? (this._pv = {});
      const inStrip = (qx, qz, vx, vz) => {
        const dx = qx - car.pos.x, dz = qz - car.pos.z, a = dx * fx + dz * fz, l = dx * -fz + dz * fx;
        if (Math.abs(l - want) > 2.4 || Math.abs(l) < 0.9) return false; // (the queue in our own lane isn't in the way)
        return a > -7 && a < end + 8 + (vx * fx + vz * fz < -1 ? 45 : 0); // coming the other way: it needs a long gap
      };
      for (const q of this.cars) {
        if (q === car || q.kerb || !(q.path || q.parked) || Math.abs((q.elev ?? 0) - (car.elev ?? 0)) > 2) continue;
        this.velocityOf(q, v);
        if (inStrip(q.pos.x, q.pos.z, v.x, v.z)) return zWait != null ? Math.min(zWait, room) : room;
      }
      if (Math.abs((player.elev ?? 0) - (car.elev ?? 0)) < 2 && inStrip(player.pos.x, player.pos.z, player.vel.x, player.vel.y)) return zWait != null ? Math.min(zWait, room) : room;
    }
    car.passWant = want;
    return zWait;
  }

  /**
   * Crane-recovery merge: a car on the scene's edge and direction begins shifting into the nearest
   * same-side open lane well before the blocked kerb strip, and stays there until its tail is past.
   * Holds a few lengths back if the open lane has no safe gap; returns that gap-hold distance (or null).
   */
  recoveryZonePass(car, player) {
    car.zoneMerge = false;
    const zones = this.recoveryZones;
    if (!zones?.length) return null;
    const lanes = this.lanesFor(car.edge), laneBase = lanes[car.lane] ?? 0;
    const off = car.passOff ?? 0;
    for (const z of zones) {
      if (car.edge !== z.edge || car.dir !== z.dir) continue;
      const dx = car.pos.x - z.x, dz = car.pos.z - z.z, along = dx * z.dx + dz * z.dz;
      if (along < -z.ahead || along > z.behind) continue;
      if (laneBase > z.openLat + 0.15) { // in a lane the recovery scene blocks
        const want = z.openLat - laneBase;
        const merged = off <= want + 0.45;
        const started = off < -0.35; // already easing out: finish the shift rather than stalling mid-way
        if (merged || started || this.zoneMergeClear(car, z, want, player)) {
          car.passWant = want;
          car.zoneMerge = true;
          return null;
        }
        return -along - z.halfLen - car.half; // room (m) from our nose to the scene's near face: hold a few lengths back for a gap
      }
      car.passWant = 0;
      return null; // already in an open lane
    }
    return null;
  }

  /** Is a gap open across the lanes between the car's current offset and `want` (plus the open lane ahead/behind)? */
  zoneMergeClear(car, zone, want, player) {
    const fx = car.pos.dx, fz = car.pos.dz, rx = -fz, rz = fx;
    const hw = (car.model.width ?? 2.3) / 2, cur = car.passOff ?? 0;
    const v = this._zv ?? (this._zv = {});
    const inSweep = (qx, qz, vx, vz, qhalf, qhw) => {
      const dx = qx - car.pos.x, dz = qz - car.pos.z;
      const a = dx * fx + dz * fz, l = dx * rx + dz * rz;
      const margin = hw + qhw + 0.5;
      // sweep only the lane(s) left of us: our own lane centre (and anything right of it) is the car-following
      // queue's business, so a queue in the kerb lanes does not block itself from merging one by one
      if (l < Math.min(cur, want) - margin || l > cur - 0.6) return false;
      const va = vx * fx + vz * fz;
      const behind = qhalf + car.half + 10 + Math.max(0, va - car.speed) * 1.2;
      const ahead = qhalf + car.half + 6 + Math.max(0, car.speed - va) * 0.5;
      return a > -behind && a < ahead;
    };
    for (const q of this.cars) {
      if (q === car || q.recoveryZone === zone || !(q.path || q.parked) || Math.abs((q.elev ?? 0) - (car.elev ?? 0)) > 2) continue;
      this.velocityOf(q, v);
      const qOff = q.zoneMerge ? (q.passOff ?? 0) : 0;
      const qx = q.pos.x - q.pos.dz * qOff, qz = q.pos.z + q.pos.dx * qOff;
      if (inSweep(qx, qz, v.x, v.z, q.half, (q.model?.width ?? 2.3) / 2)) return false;
    }
    if (player && Math.abs((player.elev ?? 0) - (car.elev ?? 0)) < 2) {
      if (inSweep(player.pos.x, player.pos.z, player.vel.x, player.vel.y, player.half ?? 2.2, (player.model?.width ?? 2.3) / 2)) return false;
    }
    return true;
  }

  /** Has a car merged far enough into the open lane to pass a recovery-scene obstacle? */
  recoveryGoesBy(car, o) {
    const zone = o.recoveryZone;
    if (!zone || car.edge !== zone.edge || car.dir !== zone.dir) return false;
    const laneBase = this.lanesFor(car.edge)[car.lane] ?? 0;
    return laneBase + (car.passOff ?? 0) <= zone.openLat + 0.45;
  }

  /** Are we out far enough (car.passOff) to go by kerb stop `o` without touching it? */
  goesBy(car, o) {
    const fx = car.pos.dx, fz = car.pos.dz, lat = (o.pos.x - car.pos.x) * -fz + (o.pos.z - car.pos.z) * fx;
    return Math.abs(lat - (car.passOff ?? 0)) >= (o.halfW ?? 1.2) + (car.model.width ?? 2.3) / 2 + 0.15;
  }

  // --- the fleeing suspect -----------------------------------------------------------------------
  /**
   * Weave round slower traffic and the police car: into the next lane, or out into the oncoming lanes
   * of a two-way street. Brakes only when boxed in, and soon gives up waiting and shoves its way through.
   * Returns the speed target.
   */
  steerSuspect(car, target, dt, player) {
    const fx = car.pos.dx, fz = car.pos.dz, rx = -fz, rz = fx; // right of travel (lane offsets are +right)
    const look = 14 + car.speed * 1.6;
    const obs = this._obs ?? (this._obs = []), v = this._sv ?? (this._sv = {});
    obs.length = 0;
    const add = (ox, oz, vx, vz, half, oe, cop = false, quarry = false) => {
      if (Math.abs(oe - (car.elev ?? 0)) > 2.5) return;
      const dx = ox - car.pos.x, dz = oz - car.pos.z, ahead = dx * fx + dz * fz;
      if (ahead < -9 || ahead > look + 25) return;
      const lat = dx * rx + dz * rz;
      if (Math.abs(lat) < 14) obs.push({ ahead, lat, along: vx * fx + vz * fz, vlat: vx * rx + vz * rz, half, cop, quarry });
    };
    for (const o of this.cars) if (o !== car && (o.path || o.parked)) { this.velocityOf(o, v); add(o.pos.x, o.pos.z, v.x, v.z, o.half, o.elev ?? 0, false, o === car.follow || o === car.pace); }
    // the player: to the Police Pursuit suspect, the cruiser it dodges and shoves past; to a race's squad car
    // hunting them, not in the way at all but what it's after; to everyone else (an ambient chase, an
    // ambulance, a racer) just another car in the way
    const hunting = car.cop && car.hunting;
    if (!hunting) add(player.pos.x, player.pos.z, player.vel.x, player.vel.y, player.half, player.elev ?? 0, car.suspect && !car.ambient);
    // would heading `rel` metres sideways run into something in the next second and a half? Judged where the
    // other car will be by the time we get there: one crossing our path that will be clear of it by then is
    // no reason to stamp on the brakes (that read as the chase stopping dead at every junction)
    const nearest = (rel) => {
      let best = null;
      for (const o of obs) {
        const gap = o.ahead - car.half - o.half - 1;
        if (o.ahead < -(car.half + o.half + 0.5)) continue; // already behind us
        const close = Math.max(0, car.speed - o.along);
        if (gap > close * 1.5 + 3) continue; // pulling away or far enough
        const t = Math.min(1.5, Math.max(0, gap) / Math.max(1, close));
        const there = Math.abs(o.lat + o.vlat * t - rel) <= 2.4 + Math.abs(o.vlat) * 0.2;
        if (!there && !(Math.abs(o.lat - rel) <= 2.4 && gap < 2.5)) continue;
        if (!best || gap < best.gap) best = { gap, along: o.along, cop: o.cop, quarry: o.quarry };
      }
      return best;
    };
    const onEdge = car.mode === 'edge';
    const laneOff = onEdge ? this.lanesFor(car.edge)[car.lane] ?? 0 : 0;
    const halfW = onEdge ? car.edge.w / 2 - 1.3 : Infinity;
    const lo = -halfW - laneOff, hi = halfW - laneOff; // weave limits: stay on the carriageway
    car.weaveT = Math.max(lo, Math.min(hi, car.weaveT));
    // a squad car closing on the player lines up on them, to ram
    if (hunting && Math.abs((player.elev ?? 0) - (car.elev ?? 0)) < 2.5) {
      const dx = player.pos.x - car.pos.x, dz = player.pos.z - car.pos.z, ahead = dx * fx + dz * fz, lat = dx * rx + dz * rz;
      if (ahead > 0 && ahead < 45 && Math.abs(lat) < 9) {
        const aim = Math.max(lo, Math.min(hi, car.weave + lat));
        if (!nearest(aim - car.weave)) { car.weaveT = aim; car.swerveHold = 0.3; } // (traffic in that line: round it first)
      }
    }
    let block = nearest(car.weaveT - car.weave);
    // an erratic driver (the ambient chase's stolen car) lurches from lane to lane even on a clear road,
    // now and then out across the centre line, holding each swerve a second or two
    if (car.erratic && onEdge && !block && (car.swerveT = (car.swerveT ?? 1) - dt) <= 0) {
      car.swerveT = 0.9 + this.rng() * 1.6;
      const w = car.weaveT + (this.rng() < 0.5 ? -1 : 1) * (2.2 + this.rng() * 2.4);
      if (w >= lo && w <= hi && !nearest(w - car.weave)) { car.weaveT = w; car.swerveHold = car.swerveT; }
    }
    if (car.swerveHold > 0) car.swerveHold -= dt;
    if (!block && car.weaveT !== 0 && !(car.swerveHold > 0) && !nearest(-car.weave)) car.weaveT = 0; // back into its own lane when clear
    else if (block && onEdge && !block.quarry) { // (a squad car sits in behind its quarry, never round it)
      // try a lane either side: normally the nearer one, but to shake the cruiser it takes the side it is not on
      const dodge = car.suspect && block.cop;
      const copLat = dodge ? (player.pos.x - car.pos.x) * rx + (player.pos.z - car.pos.z) * rz : 0;
      const off = (w) => (dodge ? -Math.abs(w - copLat) : Math.abs(w)); // biggest = furthest from the cruiser
      const opts = [car.weaveT + 3.4, car.weaveT - 3.4].filter((w) => w >= lo && w <= hi).sort((u, w) => off(w) - off(u));
      const free = opts.find((w) => !nearest(w - car.weave));
      if (free != null) { car.weaveT = free; block = null; }
    }
    if (block) {
      if (car.ram > 0) car.ram -= dt; // shoving through
      else if (car.suspect && block.cop) {
        // the cruiser itself in its lane: never stop for it — keep rolling and shove past
        car.boxed = car.speed < 4 ? car.boxed + dt : 0;
        if (car.boxed > 0.6) { car.ram = 1.5; car.boxed = 0; }
      } else {
        target = Math.min(target, Math.max(0, block.along) + Math.sqrt(2 * 9 * Math.max(0, block.gap)));
        car.boxed = car.speed < 3 && !block.quarry ? car.boxed + dt : 0; // (a squad car never shoves its quarry)
        if (car.boxed > 1.6) { car.ram = 1.5; car.boxed = 0; }
      }
    } else car.boxed = 0;
    // ease across (critically damped), at most 6 m/s sideways
    const K = 7;
    car.weaveV += ((car.weaveT - car.weave) * K - car.weaveV * 2 * Math.sqrt(K)) * dt;
    car.weaveV = Math.max(-6, Math.min(6, car.weaveV));
    car.weave += car.weaveV * dt;
    return target;
  }

  /**
   * Pull over if the lights at (x, z), heading (fx, fz), are coming up on `car`: behind it in its own direction,
   * or head-on down the oncoming lanes — both directions of traffic give way to a siren. `car` must be on an
   * edge (it pulls into its own curb lane either way).
   */
  yieldTo(car, x, z, fx, fz, anyDir = false) {
    const rx = car.pos.x - x, rz = car.pos.z - z, ahead = rx * fx + rz * fz; // how far it is ahead of the lights
    const side = Math.abs(rx * -fz + rz * fx), facing = car.pos.dx * fx + car.pos.dz * fz;
    const range = Math.max(7, (car.edge?.w ?? 14) / 2); // its own lanes, and the oncoming ones across the road
    // in front of the lights and in their path — behind them in our own direction, or head-on down the other lanes
    // (a Kids Control rush clears the whole road ahead, cross traffic included)
    if (ahead > 2 && ahead < 60 && side < range && (anyDir || Math.abs(facing) > 0.5)) car.yieldT = 1.6;
  }

  /**
   * A pursuer's speed: its quarry's speed plus a pull towards a set gap (`gapWant` m bumper to bumper)
   * behind it — or behind the squad car ahead of it (`pace`), while that one is on the quarry's tail. Flat
   * out when it has dropped well back, held back if it ever gets alongside or past.
   */
  followSpeed(car) {
    const Q = car.follow;
    if (!Q?.model.root.parent) return car.cruise; // the quarry is gone: just drive
    const pc = car.pace, paceOk = pc && pc !== Q && pc.path && !pc.knock && Math.hypot(pc.pos.x - car.pos.x, pc.pos.z - car.pos.z) < 40;
    const L = paceOk ? pc : Q;
    const dx = L.pos.x - car.pos.x, dz = L.pos.z - car.pos.z, d = Math.hypot(dx, dz);
    if (d > 70) return car.cruise;
    const v = this.velocityOf(L, this._fv ?? (this._fv = {}));
    const ahead = dx * car.pos.dx + dz * car.pos.dz;
    // its speed, not just the part along our heading: round a corner it's still going, only another way
    const along = ahead >= 0 ? Math.hypot(v.x, v.z) : Math.max(0, v.x * car.pos.dx + v.z * car.pos.dz);
    const gap = (ahead >= 0 ? d : -d) - car.half - L.half;
    const t = along + (gap - (car.gapWant ?? 9)) * 0.75;
    return Math.max(ahead >= 0 ? 0 : 5, Math.min(car.cruise, t));
  }

  /** The suspect really hits what it runs into: momentum shared like the player's crashes. */
  suspectContacts(car) {
    const va = this._va ?? (this._va = {}), vb = this._vb ?? (this._vb = {});
    for (const o of this.cars) {
      if (o === car || !o.path || car.knock || Math.abs((o.elev ?? 0) - (car.elev ?? 0)) > 2) continue;
      const ddx = o.pos.x - car.pos.x, ddz = o.pos.z - car.pos.z;
      if (ddx * ddx + ddz * ddz > 196) continue;
      let hit = null, depth = 0;
      for (const ac of car.circles) for (const oc of o.circles) {
        const dx = ac.x - oc.x, dz = ac.z - oc.z, rs = ac.r + oc.r, d2 = dx * dx + dz * dz;
        if (d2 >= rs * rs) continue;
        const d = Math.sqrt(d2) || 1e-4;
        if (rs - d > depth) { depth = rs - d; hit = { nx: dx / d, nz: dz / d, x: oc.x, z: oc.z }; }
      }
      if (!hit) continue;
      const { nx, nz } = hit; // from the other car towards the suspect
      const share = o.mass / (o.mass + car.mass);
      if (o.knock) { o.knock.x -= nx * depth * share; o.knock.z -= nz * depth * share; }
      else { o.bump.x -= nx * depth * share; o.bump.z -= nz * depth * share; }
      car.bump.x += nx * depth * (1 - share);
      car.bump.z += nz * depth * (1 - share);
      this.velocityOf(car, va);
      this.velocityOf(o, vb);
      const rel = (va.x - vb.x) * nx + (va.z - vb.z) * nz;
      if (rel >= 0) continue;
      const J = (-1.35 * rel) / (1 / car.mass + 1 / o.mass);
      this.impulse(o, (-J / o.mass) * nx, (-J / o.mass) * nz, hit.x, hit.z, -rel);
      const ix = (J / car.mass) * nx, iz = (J / car.mass) * nz;
      const along = ix * car.pos.dx + iz * car.pos.dz, sx = ix - along * car.pos.dx, sz = iz - along * car.pos.dz;
      if (Math.hypot(ix, iz) > 12 || Math.hypot(sx, sz) > 7) { this.impulse(car, ix, iz, hit.x, hit.z, -rel); return; } // a big one spins it out
      car.speed = Math.max(0, car.speed + along); // a shunt costs it speed
      car.bump.vx += sx;
      car.bump.vz += sz;
    }
  }

  place(car, dt = 0) {
    const { x, z } = car.pos;
    let dx = car.pos.dx, dz = car.pos.dz, cx = 0, cz = 0;
    if (car.path) { // the body on its axles (bodyAt): its heading, and how far its middle cuts inside the lane's bend
      const B = this.bodyAt(car, 0, this._pb ??= {}), L = this.wayAt(car, 0, this._pl ??= {});
      dx = B.fx; dz = B.fz; cx = B.x - L.x; cz = B.z - L.z;
    }
    const r = car.model.root;
    r.visible = true;
    const pullIn = (car.bus ? car.pull * 0.8 : 0) + (car.yieldPull ?? 0) + (car.passOff ?? 0); // ease towards the curb (bus stop, or letting lights by), or out round a kerb stop
    const px = x + cx + car.bump.x - dz * pullIn, pz = z + cz + car.bump.z + dx * pullIn;
    // level: follow the deck we're on (entered at its ramp foot), else street grade
    car.elev ??= 0;
    if (this.decks) {
      if (car.mode === 'edge') {
        // on an edge: its own height profile (0 for streets at grade, incl. those passing underneath)
        const d = this.decks.byEdge.get(car.edge);
        car.elev = d ? this.decks.heightAt(d, this.decks.nearest(d, px, pz, this._dn ?? (this._dn = {})).s) : 0;
      } else if (car.mode === 'finale') {
        // off the road (up a park walk): ride the curb and the paving like the player's car does
        const h = this.city?.surface?.heightAt(px, pz) ?? 0;
        car.elev += (h - car.elev) * Math.min(1, dt * 14 || 1);
      } else {
        // junction connector: carry on at whichever surface (deck, street, or a sunk street's floor) is nearest our height
        const q = this.decks.query(px, pz, this._dq ?? (this._dq = []));
        let best = 0, bd = Math.abs(car.elev);
        const fl = this.city?.surface?.heightAt(px, pz, true) ?? 0; // (a node down in a trench or tunnel: its floor)
        if (fl < -0.05 && Math.abs(fl - car.elev) < bd) { best = fl; bd = Math.abs(fl - car.elev); }
        for (const c of q) { const dd = Math.abs(c.y - car.elev); if (dd < bd) { bd = dd; best = c.y; } }
        car.elev = best;
      }
    }
    r.position.set(px, groundAt(px, pz) + car.elev, pz);
    r.rotation.order = 'YXZ';
    // steer smoothly onto the body's heading (no single-frame snaps where its way changes)
    const latV = (car.weaveV ?? 0) + (car.passV ?? 0); // sideways: a weave, or easing out round a kerb stop
    const target = latV && car.speed > 1 ? Math.atan2(dx * car.speed - dz * latV, dz * car.speed + dx * latV) : Math.atan2(dx, dz);
    if (car.yaw == null || dt === 0) car.yaw = target;
    else {
      // just put back on a lane after a spin (recoverAgile): it swings round as it pulls away, not on the spot
      const rate = car.turnIn > 0 ? 0.35 * Math.max(1.5, car.speed) : 10;
      if (car.turnIn > 0) car.turnIn -= dt;
      car.yaw += Math.atan2(Math.sin(target - car.yaw), Math.cos(target - car.yaw)) * Math.min(1, dt * rate);
    }
    r.rotation.y = car.yaw + (car.bump.vx * dz - car.bump.vz * dx) * 0.02;
    // follow the grade (a far car keeps the pitch it had: a few degrees can't be made out from there)
    if (!car.far) r.rotation.x = -Math.atan2(groundAt(px + dx * 1.6, pz + dz * 1.6) - groundAt(px - dx * 1.6, pz - dz * 1.6), 3.2);
    for (let i = 0; i < car.offsets.length; i++) {
      car.circles[i].x = r.position.x + dx * car.offsets[i];
      car.circles[i].z = r.position.z + dz * car.offsets[i];
    }
  }
}
