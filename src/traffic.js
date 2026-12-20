// traffic.js — synchronized traffic signals + AI cars (cabs, sedans, delivery vans) driving the
// real OSM street graph: lane-following on actual street polylines, one-way rules, stops at the
// real signalised junctions, queueing behind each other / the player, and recycling around the
// player so the streets always feel busy.
import { WINTER } from './calendar.js';
import { buildCarModel } from './car.js';
import { mulberry32 } from './mapData.js';
import { groundAt } from './terrain.js';
import { Polyline, quadBezier, cubicBezier, offsetPolyline } from './path.js';

const TALL_ONLY = (it) => it.tag === 'tall';
const NO_CUT = (it) => !it.tag?.cut;
import { SIGNAL_COLORS, signalMaterials } from './materials.js';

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
    signalMaterials.NS.color.set(SIGNAL_COLORS[p.NS]);
    signalMaterials.EW.color.set(SIGNAL_COLORS[p.EW]);
  }
  state(axis) {
    return this.phases[this.i][axis];
  }
}

// missions start and end at least a block from the boundary freight track (user): chases steer clear of it
export const BOUNDARY_CLEAR = 120; // m (a Chicago block is ~100 m)

const FLEET = [
  // saturated toy paints: they pop against the lavender asphalt and pastel blocks
  { kind: 'taxi', color: '#ffcc12' },
  { kind: 'taxi', color: '#ffcc12' },
  { kind: 'taxi', color: '#ffcc12' },
  { kind: 'taxi', color: '#ffcc12' },
  { kind: 'taxi', color: '#ffcc12' },
  { kind: 'sedan', color: '#21b864' },
  { kind: 'sedan', color: '#3a74ff' },
  { kind: 'sedan', color: '#f7f4fb' },
  { kind: 'sedan', color: '#9c4dff' },
  { kind: 'sedan', color: '#ff3f7f' },
  { kind: 'sedan', color: '#14c4e8' },
  { kind: 'van', color: '#ff8414' },
  { kind: 'van', color: '#3a68ff' },
  { kind: 'van', color: '#d0462f' },
  // a CFD ambulance going about the city between calls (no lights): ambulances are regulars on the streets
  { kind: 'ambulance', color: '#f4f4f0' },
  // CTA buses working the bus-stop avenues
  { kind: 'bus', color: '#f4f6fa' },
  { kind: 'bus', color: '#f4f6fa' },
  { kind: 'bus', color: '#f4f6fa' },
  { kind: 'bus', color: '#f4f6fa' },
];
// December–February: two Streets & Sanitation salt / plow trucks work the main routes (in place of two sedans)
if (WINTER) FLEET.splice(FLEET.findIndex((s) => s.kind === 'sedan'), 2, { kind: 'plow', color: '#f07a1a' }, { kind: 'plow', color: '#f07a1a' });
const BUS_ROADS = new Set(['primary', 'secondary', 'tertiary', 'trunk']);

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
  constructor(scene, map, signals, seed = 4242) {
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
    this.cars = FLEET.map((spec, i) => {
      const model = buildCarModel(spec.kind, spec.color);
      model.root.visible = false;
      scene.add(model.root);
      const van = spec.kind === 'van', bus = spec.kind === 'bus', plow = spec.kind === 'plow', amb = spec.kind === 'ambulance';
      const offsets = bus ? [4.5, 1.5, -1.5, -4.5] : plow ? [3.0, 1.0, -1.0, -3.0] : amb ? [2.0, 0.65, -0.65, -2.0] : van ? [1.6, -0.2, -1.9] : [1.45, 0, -1.45];
      return {
        id: i,
        kind: spec.kind,
        bus,
        plow,
        model,
        half: model.length / 2,
        offsets,
        cruise: bus ? 8.5 + this.rng() * 1.5 : plow ? 9 + this.rng() : (spec.kind === 'taxi' ? 14 : van || amb ? 11.5 : 12.5) + this.rng() * 2.5,
        accel: bus || plow ? 3.2 : 6.5,
        mass: bus ? 5 : plow ? 4 : amb ? 2 : van ? 1.6 : 1,
        knock: null, // set while a hard hit has the car sliding free of its lane
        soft: 0,     // seconds of gentle spring while it eases back into its lane
        pull: 0,
        dwell: 0,
        served: null,
        pos: { x: 0, z: 0, dx: 0, dz: 1 },
        bump: { x: 0, z: 0, vx: 0, vz: 0 },
        circles: offsets.map(() => ({ x: 0, z: 0, r: bus ? 1.38 : plow ? 1.3 : van || amb ? 1.2 : 1.12 })),
        speed: 0,
        stuck: 0,
        ghost: 0,
        path: null,
      };
    });
    this.respawnClock = 0;
    this.sirenCars = []; // ambient emergency vehicles with their sirens going this frame
    this.kerbStops = []; // … and the ones standing at the kerb (kerbPass)
    this.recoveryZones = []; // crane-recovery scenes: blocked kerb lanes and the open lane to merge into
    this._a = {};
    this._b = {};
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
    // (closed = a parade block; a bridge that's lifting is no way through for a run, a chase or a racer either)
    const shut = (o) => o.edge.closed || (o.edge.lifting && (car?.agile || car?.dest));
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
    let lane = car?.bus ? lanes.length - 1 : Math.floor(this.rng() * lanes.length);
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
      if (Math.abs(start - lanes[lane]) > 0.2) return { edge: pick.edge, dir: pick.dir, lane, path: this.veerPath(pick.edge, pick.dir, Math.round(start * 4) / 4, lane) };
    }
    return { edge: pick.edge, dir: pick.dir, lane };
  }

  enterEdge(car, edge, dir, lane, s, path = null) {
    car.edge = edge;
    car.dir = dir;
    car.lane = lane;
    car.mode = 'edge';
    car.path = path ?? this.lanePath(edge, dir, lane);
    car.s = Math.min(s, car.path.length);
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
   * for it, then stop dead at it. `blocked` also keeps the "wedged" fallback from ghosting a car through. A bridge's
   * gates only stop cars heading onto it, never one driving off; `gatesOnly`: just those (emergency vehicles).
   */
  stopForObstacles(car, target, fx, fz, gatesOnly = false) {
    for (const o of this.obstacles) {
      if (gatesOnly && o.ix == null) continue;
      if (o.y != null && Math.abs((car.elev ?? 0) - o.y) > 2) continue; // up on a deck (or under one): not ours
      if (o.ix != null && fx * o.ix + fz * o.iz < 0.2) continue; // leaving the bridge, not heading onto it
      const rx = o.x - car.pos.x, rz = o.z - car.pos.z;
      const ahead = rx * fx + rz * fz; // is it in front of us at all
      if (ahead <= 0 || ahead > 30) continue;
      if (Math.abs(rx * -o.uz + rz * o.ux) > o.hw + 1.2) continue; // not in our part of the road
      car.blocked = true; // queued at a blocked road: never ghost through it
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
   */
  spawnNear(car, px, pz, dMin, dMax, unseen = true) {
    let looks = 0; // (the building test is the costly part: only a few per call)
    for (let tries = 0; tries < 100; tries++) {
      const d = this.directed[Math.floor(this.rng() * this.directed.length)];
      if (!d) break;
      if (d.edge.closed || d.trap || ((car.bus || car.plow) && !BUS_ROADS.has(d.edge.cls))) continue;
      const nLanes = this.lanesFor(d.edge).length;
      const lane = car.bus ? nLanes - 1 : Math.floor(this.rng() * nLanes); // buses keep to the curb lane
      const path = this.lanePath(d.edge, d.dir, lane);
      if (path.length < 8) continue;
      const s = this.rng() * path.length * 0.8;
      path.sample(s, this._a);
      const dist = Math.hypot(this._a.x - px, this._a.z - pz);
      if (dist < dMin || dist > dMax) continue;
      if (this.cars.some((o) => o !== car && o.path && Math.hypot(o.pos.x - this._a.x, o.pos.z - this._a.z) < 16)) continue;
      if (unseen && this.sight?.sees(this._a.x, this._a.z, { occlusion: false })) {
        // in the view: still fine round a corner, behind a building
        if (++looks > 12 || this.sight.sees(this._a.x, this._a.z)) continue;
      }
      this.enterEdge(car, d.edge, d.dir, lane, s);
      car.path.sample(car.s, car.pos);
      car.speed = car.cruise * 0.6;
      car.stuck = 0;
      car.dwell = 0;
      car.pull = 0;
      car.passOff = car.passV = 0;
      car.knock = null;
      car.soft = 0;
      car.bump.x = car.bump.z = car.bump.vx = car.bump.vz = 0;
      if (car.agile) car.weave = car.weaveV = car.weaveT = 0;
      this.place(car);
      return true;
    }
    car.path = null;
    car.model.root.visible = false;
    return false;
  }

  /** Bus stops (from the city build): key `${edgeId}|${dir}` → distance along the travel direction. */
  setBusStops(list) {
    this.stops = new Map();
    for (const b of list ?? []) if (b.edge != null) this.stops.set(`${b.edge}|${b.dir}`, b.s);
  }

  init(player) {
    for (const car of this.cars) car.path = null;
    for (const car of this.cars) this.spawnNear(car, player.pos.x, player.pos.z, 22, 170);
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
      else if ((far > 55 || k.t > 30) && !this.sight?.sees(k.x, k.z)) this.spawnNear(car, player.pos.x, player.pos.z, 110, 200); // (not in shot)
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
    for (const car of this.cars) if (car.path) this.updateCar(car, dt, player);
    for (const car of this.cars) if (car.parked && car.knock) this.updateKnocked(car, dt, player); // a wreck shoved by a hit
    this.respawnClock -= dt;
    if (this.respawnClock <= 0) {
      this.respawnClock = 0.5;
      for (const car of this.cars) {
        if (car.agile || car.parked) continue; // the pursuit / race / an ambient event owns these
        const d = car.path ? Math.hypot(car.pos.x - player.pos.x, car.pos.z - player.pos.z) : Infinity;
        // a car left behind is moved on to a street near the player — but not while it's still in shot
        // (down a long straight road the camera can see it a long way off)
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
      const next = this.chooseNext(car.edge, car.dir, endNode, car.lane, car.path, car);
      if (next) {
        const t = this.turnPath(car.path, next.path ?? this.lanePath(next.edge, next.dir, next.lane));
        car.next = next;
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
    let target = car.cruise;
    car.waiting = false;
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
        const mustStop = st === 'R' || (st === 'Y' && remain > car.speed * 1.1 + 1.5);
        if (mustStop) {
          target = Math.min(target, Math.sqrt(2 * 6.5 * Math.max(0, remain - 0.3)));
          car.waiting = remain < 4;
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
      const look = car.mode === 'turn' ? 11 : 28;
      const selfOff = car.passOff ?? 0; // a car shifted into another lane sees obstacles from where it really is
      const sx = car.pos.x - fz * selfOff, sz = car.pos.z + fx * selfOff;
      const consider = (ox, oz, half, oe = 0) => {
        if (Math.abs(oe - (car.elev ?? 0)) > 2.5) return; // over / under us
        const rx = ox - sx, rz = oz - sz;
        const ahead = rx * fx + rz * fz;
        if (ahead <= 0 || ahead > look) return;
        if (Math.abs(rx * -fz + rz * fx) > 2.3) return;
        const gap = ahead - car.half - half - 1.4;
        target = Math.min(target, Math.sqrt(2 * 8 * Math.max(0, gap)));
      };
      // a vehicle standing at the kerb ahead: out round it when the way beside it is clear, else wait for a gap
      const gapWait = this.kerbPass(car, player);
      for (const o of this.cars) {
        if (o === car || !(o.path || o.parked)) continue;
        if (o.kerb && this.goesBy(car, o)) continue; // eased out far enough to go by it
        if (o.recoveryZone && this.recoveryGoesBy(car, o)) continue; // merged into an open lane beside the crane scene
        const latOff = o.zoneMerge ? (o.passOff ?? 0) : 0; // a merging car is seen where it is actually shifting
        consider(o.pos.x - o.pos.dz * latOff, o.pos.z + o.pos.dx * latOff, o.half, o.elev ?? 0);
      }
      // a pursuing cruiser on the lanes for a moment never counts the player as an obstacle: it is lining
      // them up to ram, not queueing behind them (ai-pilot.js does the same on its whiskers)
      if (!(car.cop && car.hunting)) consider(player.pos.x, player.pos.z, player.half, player.elev ?? 0);
      if (gapWait != null) { // held for a gap a few metres back (room to pull out), not stuck: it never ghosts through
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
    const acc = (car.accel ?? 6.5) * (car.launch > 0 ? (car.launchMul ?? 1) : 1);
    if (car.speed < target) car.speed = Math.min(target, car.speed + acc * dt);
    else car.speed = Math.max(target, car.speed - (car.brakeRate ?? 18) * dt);
    // brake lights while slowing or held at a stop (queues at red lights glow red after dark)
    car.model.brake.visible = car.speed < was - 1e-3 || car.speed < 0.3;

    if (car.speed < 0.2 && !car.waiting && car.turnKind !== 'end' && !car.agile && !car.blocked) {
      car.stuck += dt;
      if (car.stuck > 6) {
        car.ghost = 2;
        car.stuck = 0;
      }
    } else car.stuck = 0;

    car.s += car.speed * dt;
    if (car.rollOn > 0 && (car.rollOn -= car.speed * dt) < 0.5) car.rollOn = 0; // pulled up: parked from here on
    let guard = 0;
    while (car.s > car.path.length && guard++ < 8) {
      if (car.mode === 'finale') { car.s = car.path.length; break; } // parked in the box
      if (car.mode === 'edge') {
        if (!car.next) {
          // dead end (barricaded exit): recycle this car somewhere near the player (the suspect nearby)
          if (car.agile) { this.recoverAgile(car, car.pos.x, car.pos.z); return; }
          if (!this.sight?.sees(car.pos.x, car.pos.z)) { this.spawnNear(car, player.pos.x, player.pos.z, 90, 200); return; }
          car.s = car.path.length; car.speed = 0; // in shot: it waits at the barricade until nobody's looking
          break;
        }
        car.s -= car.path.length;
        car.mode = 'turn';
        car.path = car.turn;
      } else if (car.next.finale) {
        car.s -= car.path.length;
        car.mode = 'finale';
        car.path = car.next.finale;
        car.turnKind = 'end';
        car.next = null;
      } else {
        car.s -= car.path.length;
        this.enterEdge(car, car.next.edge, car.next.dir, car.next.lane, car.s, car.next.path);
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
    b.vx += (-b.x * K - b.vx * C) * dt;
    b.vz += (-b.z * K - b.vz * C) * dt;
    b.x += b.vx * dt;
    b.z += b.vz * dt;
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
    const { x, z, dx, dz } = car.pos;
    const r = car.model.root;
    r.visible = true;
    const pullIn = (car.bus ? car.pull * 0.8 : 0) + (car.yieldPull ?? 0) + (car.passOff ?? 0); // ease towards the curb (bus stop, or letting lights by), or out round a kerb stop
    const px = x + car.bump.x - dz * pullIn, pz = z + car.bump.z + dx * pullIn;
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
    // steer smoothly onto the path heading (no single-frame snaps at segment joins)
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
    r.rotation.x = -Math.atan2(groundAt(px + dx * 1.6, pz + dz * 1.6) - groundAt(px - dx * 1.6, pz - dz * 1.6), 3.2); // follow the grade
    for (let i = 0; i < car.offsets.length; i++) {
      car.circles[i].x = r.position.x + dx * car.offsets[i];
      car.circles[i].z = r.position.z + dz * car.offsets[i];
    }
  }
}
