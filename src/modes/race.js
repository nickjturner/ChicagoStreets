// race.js — Street Race: the player's orange import tuner lines up with three rival tuners at a Loop
// intersection, a 3-2-1-GO countdown holds the throttle, then it's a run across the Loop to a finish
// box at another intersection or landmark. Rivals follow the quickest route on the real road graph — a
// shortest-path tree grown back from the finish, one-way streets taken either way (they're street
// racers) — weave through traffic and crash like the stolen cars do, with a little rubber-banding to keep
// it close. Your position on the HUD, the rivals as dots in their own colours on the minimap; the whole
// finish junction is a checkered box, the checks running right out to glowing checkered posts on the
// sidewalk corners (you can arrive from any direction) — except at Buckingham Fountain, where the box sits
// on the plaza beside the fountain and the racers come off Columbus Drive up the walk to it. Rivals over
// the line roll on through the box and pull up past it (at Buckingham: at the back of it), leaving the way
// in clear. The next race sets itself up a few seconds after the line, never starting or finishing where
// the last one did.
//   • The rivals are quick (higher cruise, acceleration and cornering speed), with mild, smooth rubber-banding
//     that keeps the pack tight without making it a procession. In Race 1 they launch off the grid a touch
//     softer than your own car can for the first few seconds, so a clean start gets you away in front.
//   • Hold a drift and you come out of it accelerating extra hard; tuck in behind another car and the
//     slipstream gives you stronger acceleration and a little more top speed. Nothing on screen — you feel it.
//   • One NOS shot per race (Shift / N, or the touch NOS button): a blue flame out of the exhausts and a hard
//     shove for nearly four seconds. It doesn't come back until the next race.
//   • A winning streak: every 1st place adds one, anything else ends it; the best streak is kept. Each win
//     makes the next race harder — quicker, sharper rivals who get less help from the rubber-banding.
import * as THREE from 'three';
import { BOUNDARY_CLEAR } from '../traffic.js';
import { PartBuilder, LAMP, setUnderglowNight, PHYS } from '../car.js';
import { vehicleMaterial, lampLevels } from '../materials.js';
import { groundAt } from '../terrain.js';
import { Polyline } from '../path.js';

// curated race points: intersections (start or finish) and landmarks (finish, at the nearest junction)
const CROSSINGS = [
  ['State & Madison', 'State', 'Madison'], ['State & Lake', 'State', 'Lake'], ['State & Jackson', 'State', 'Jackson'],
  ['Michigan & Randolph', 'Michigan', 'Randolph'], ['Michigan & Jackson', 'Michigan', 'Jackson'], ['Wacker & Wells', 'Wacker', 'Wells'],
  ['LaSalle & Jackson', 'LaSalle', 'Jackson'], ['Dearborn & Washington', 'Dearborn', 'Washington'], ['Clark & Monroe', 'Clark', 'Monroe'],
  ['Wabash & Van Buren', 'Wabash', 'Van Buren'], ['Franklin & Adams', 'Franklin', 'Adams'], ['Wells & Lake', 'Wells', 'Lake'],
  ['Clark & Lake', 'Clark', 'Lake'], ['LaSalle & Madison', 'LaSalle', 'Madison'], ['Wabash & Randolph', 'Wabash', 'Randolph'],
  ['Union Station', 'Canal', 'Adams'],
];
const LANDMARKS = [
  ['Daley Plaza', 'picasso'], ['Millennium Park', 'bean'], ['Willis Tower', 'willis'], ['the Art Institute', 'artinst'],
  ['the Chicago Theatre', 'theatre'], ['Buckingham Fountain', 'buckingham'], ['the Merchandise Mart', 'mart'],
  ['the Board of Trade', 'cbot'], ['Harold Washington Library', 'library'], ['the Civic Opera House', 'opera'],
];
const RIVALS = [
  { variant: 0, color: '#3f6fe0', cruise: 43, accel: 24, turnV: 22, wander: 0.18, name: 'BLUE' }, // blue boxy coupe, racing stripes
  { variant: 1, color: '#e5283a', cruise: 45, accel: 25, turnV: 22.5, wander: 0.1, name: 'RED' }, // red fastback, shard graphics
  { variant: 2, color: '#34cf6a', cruise: 47, accel: 26, turnV: 23, wander: 0.22, name: 'GREEN' }, // green winged coupe, purple graphics
];
const STREAK_KEY = 'cs-race-streak'; // the best winning streak
/** How hard a race is at a given winning streak (0 = the first race). */
const level = (n) => ({
  cruise: Math.min(10, n * 1.6), // m/s on the rivals' cruise
  accel: Math.min(6, n * 0.9),
  turn: Math.min(4.5, n * 0.7), // m/s through corners
  push: 6 + Math.min(4, n * 0.6), // the most a trailing rival is pushed on
  ease: Math.max(0, 5 - n * 0.8), // the most a leading rival eases off for you
  wander: Math.max(0.35, 1 - n * 0.12), // rivals take the best line more often
  launch: n ? 0 : 0.85, // Race 1: off the grid the rivals accelerate at this share of what your car can (0 = their own full pace)
});
const LAUNCH_T = 5, LAUNCH_FADE = 2; // s after GO the softer launch holds, then s it takes to come up to full pace
const NOS_T = 3.9; // s of NOS
const MIN_DIST = 650; // m, start to finish as the crow flies
const POST_OUT = 1.6; // m the corner posts (and the checks) reach past the junction, out on the sidewalk corners
const FRESH = 60; // m: a new race starts and finishes at least this far from the last one's start and finish
const LANE_OFF = { 'racer-0': -4, 'racer-1': 0, 'racer-2': 4 }; // up an off-road finish walk side by side
const ORD = (n) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;
const smoothstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const _p = {};

/** The NOS flame: twin blue cones out of the exhausts (unlit, additive), pointing back (−z) from z = 0. */
function makeFlame() {
  const g = new THREE.Group();
  g.name = 'nos-flame';
  const outer = new THREE.MeshBasicMaterial({ color: '#3d8bff', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  const inner = new THREE.MeshBasicMaterial({ color: '#e6f4ff', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const sx of [-0.42, 0.42]) {
    const pipe = new THREE.Group();
    pipe.position.x = sx;
    pipe.add(new THREE.Mesh(new THREE.ConeGeometry(0.26, 1.7, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.85), outer));
    pipe.add(new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.95, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.47), inner));
    g.add(pipe);
  }
  g.visible = false;
  return g;
}

export class StreetRace {
  constructor({ traffic, hud, map, scene, player, camera, rig, input }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera, rig, input });
    this.hud.onNos = (down) => { this.input.touch.nos = down; if (down) this.input.touch.nosTap = true; }; // (latched: a tap between frames still counts)
    this.active = false;
    this.siren = false;
    this.state = 'idle';
    this.rivals = [];
    this.gate = null;
    this.spots = this.resolveSpots();
    // reverse road graph once, for shortest paths back from any finish (both ways down one-way streets)
    this.rev = new Map();
    for (const d of traffic.directedAll) {
      const from = d.dir > 0 ? d.edge.a : d.edge.b;
      if (!this.rev.has(d.to)) this.rev.set(d.to, []);
      this.rev.get(d.to).push({ from, edge: d.edge });
    }
  }

  // --- race points --------------------------------------------------------------------------------------
  resolveSpots() {
    const { map, traffic } = this, spots = [];
    const junction = (a, b) => {
      const ra = new RegExp(`\\b${a}\\b`, 'i'), rb = new RegExp(`\\b${b}\\b`, 'i');
      const ids = new Set(map.edges.filter((e) => !e.minor && ra.test(e.name ?? '')).flatMap((e) => [e.a, e.b]));
      for (const e of map.edges) {
        if (e.minor || !rb.test(e.name ?? '')) continue;
        for (const i of [e.a, e.b]) if (ids.has(i) && traffic.out[i]?.length) return map.nodes[i];
      }
      return null;
    };
    for (const [label, a, b] of CROSSINGS) { const node = junction(a, b); if (node) spots.push({ label, node, landmark: false }); }
    const hubs = map.nodes.filter((n) => traffic.out[n.id]?.length >= 2 && (map.adjacency[n.id] ?? []).filter((x) => !x.edge.minor).length >= 3);
    for (const [label, kind] of LANDMARKS) {
      const l = map.landmarks.find((q) => q.kind === kind || q.id === kind);
      if (!l) continue;
      const fin = kind === 'buckingham' ? map.buckingham?.finish : null;
      if (fin) { // a finish on the plaza by the fountain: race to the junction at the walk, then up it
        let best = null, bd = 60;
        for (const n of hubs) { const d = Math.hypot(n.x - fin.entry.x, n.z - fin.entry.z); if (d < bd) { bd = d; best = n; } }
        if (best) { spots.push({ label, node: best, landmark: true, at: fin }); continue; }
      }
      const lx = l.x ?? l.obb?.cx ?? l.outlines?.[0]?.[0]?.[0], lz = l.z ?? l.obb?.cz ?? l.outlines?.[0]?.[0]?.[1];
      if (lx == null) continue;
      let best = null, bd = 220;
      for (const n of hubs) { const d = Math.hypot(n.x - lx, n.z - lz); if (d < bd) { bd = d; best = n; } }
      if (best) spots.push({ label, node: best, landmark: true });
    }
    // starts and finishes stay at least a block from the boundary freight track (Union Station sits right on it)
    const wall = map.freight?.wallDist;
    return wall ? spots.filter((s) => wall(s.node.x, s.node.z) >= BOUNDARY_CLEAR) : spots;
  }

  /** Shortest road distance from every node to `goal` (Dijkstra on the reversed one-way graph). */
  distancesTo(goal) {
    const dist = {}, heap = [[0, goal]];
    dist[goal] = 0;
    const push = (item) => { heap.push(item); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    heap.length = 0;
    push([0, goal]);
    while (heap.length) {
      const [d, n] = pop();
      if (d > dist[n]) continue;
      for (const { from, edge } of this.rev.get(n) ?? []) {
        if (edge.closed) continue;
        const nd = d + edge.len;
        if (nd < (dist[from] ?? Infinity)) { dist[from] = nd; push([nd, from]); }
      }
    }
    return dist;
  }

  // --- lifecycle ------------------------------------------------------------------------------------------
  start() {
    this.active = true;
    this.streak = 0; // a fresh streak each time you take the tuner out
    this.setupRace();
  }

  stop() {
    this.active = false;
    this.state = 'idle';
    this.clearRace();
    this.input.throttleLock = false;
    this.calm();
    this.hud.showNos(false);
    this.hud.toast(null);
    this.hud.card(null);
    this.hud.setMission(null);
  }

  /** Back to plain driving: no drift-exit kick, no slipstream, no NOS, no flame. */
  calm() {
    const P = this.player;
    P.accelMul = 1; P.topBoost = 0; P.nos = false;
    if (this.flameMesh) this.flameMesh.visible = false;
    this.input.touch.nos = false;
    this.input.touch.nosTap = false;
  }

  clearRace() {
    for (const r of this.rivals) this.traffic.removeSuspect(r);
    this.rivals = [];
    if (this.gate) { this.scene.remove(this.gate); this.gate.geometry.dispose(); this.gate = null; }
  }

  /** New race (optionally a given start / finish by label, for testing). */
  setupRace(force = null) {
    this.clearRace();
    const starts = this.spots.filter((s) => !s.landmark);
    let start = force ? starts.find((s) => s.label === force.start) : null, fin = force ? this.spots.find((s) => s.label === force.finish) : null;
    // never where the last race started or finished (landmarks can share a junction with a crossing,
    // so it's by place, not by name)
    const last = this.lastRace ?? [];
    const fresh = (s) => !last.some((p) => [s.node, s.at].some((q) => q && Math.hypot(q.x - p.x, q.z - p.z) < FRESH));
    for (const strict of [true, false]) {
      for (let k = 0; k < 120 && !fin; k++) {
        const s = starts[Math.floor(Math.random() * starts.length)];
        const f = this.spots[Math.floor(Math.random() * this.spots.length)];
        if (f.node === s.node || Math.hypot(f.node.x - s.node.x, f.node.z - s.node.z) < MIN_DIST) continue;
        if (strict && (!fresh(s) || !fresh(f))) continue;
        start = s; fin = f;
      }
      if (fin) break;
    }
    if (!fin) { start = starts[0]; fin = this.spots[this.spots.length - 1]; }
    this.lastRace = [start.node, fin.node, ...(fin.at ? [fin.at] : [])];
    const dist = this.distancesTo(fin.node.id);
    const at = fin.at ?? fin.node; // where the finish line really is
    // the grid: on the street out of the start junction that heads best towards the finish
    const T = this.traffic;
    // grid candidates: each street out of the start junction long enough for the grid — or, where the first
    // street is only a short link (to the far carriageway of a boulevard), the street that carries on from it
    const ok = (q) => !q.edge.closed && dist[q.to] != null;
    const opts = [];
    for (const q of T.outAll[start.node.id] ?? []) {
      if (!ok(q)) continue;
      if (q.edge.len > 40) { opts.push({ o: q, from: start.node, cost: q.edge.len + dist[q.to] }); continue; }
      for (const q2 of T.outAll[q.to] ?? []) if (ok(q2) && q2.to !== start.node.id && q2.edge.len > 40) opts.push({ o: q2, from: this.map.nodes[q.to], cost: q.edge.len + q2.edge.len + dist[q2.to] });
    }
    if (!opts.length) { this.state = 'done'; this.next = 0.5; return; }
    // of those about as short as the best route, start on the one that faces the finish (so the grid isn't
    // pointing away from the objective with everyone turning round at GO)
    const best = Math.min(...opts.map((c) => c.cost));
    const bx = at.x - start.node.x, bz = at.z - start.node.z, bl = Math.hypot(bx, bz) || 1;
    const facing = (c) => {
      const path = T.lanePath(c.o.edge, c.o.dir, 0);
      path.sample(Math.min(path.length, 40), _p);
      const dx = _p.x - start.node.x, dz = _p.z - start.node.z, l = Math.hypot(dx, dz) || 1;
      return (dx * bx + dz * bz) / (l * bl);
    };
    const near = opts.filter((c) => c.cost <= best * 1.15 + 60);
    near.sort((a, b) => facing(b) - facing(a) || a.cost - b.cost);
    const o = near[0].o, lanes = T.lanesFor(o.edge).length, s0 = (near[0].from.clear ?? 8) + 6;
    const slots = lanes >= 2
      ? [[0, s0 + 9], [1, s0 + 9], [0, s0], [1, s0]] // two rows of two, the player front left
      : [[0, s0 + 24], [0, s0 + 16], [0, s0 + 8], [0, s0]];
    const [pl, ps] = slots[0];
    T.lanePath(o.edge, o.dir, pl).sample(ps, _p);
    this.player.reset(_p.x, _p.z, Math.atan2(_p.dx, _p.dz));
    this.player.vel.set(0, 0);
    this.goal = { node: fin.node, dist, at, finale: fin.at ? this.finale(fin.node, fin.at) : null };
    const L = (this.lv = level(this.streak ?? 0));
    this.rivals = RIVALS.map((r, i) => T.addRacer({ ...r, cruise: r.cruise + L.cruise, accel: r.accel + L.accel, turnV: r.turnV + L.turn, wander: r.wander * L.wander, edge: o.edge, dir: o.dir, lane: slots[i + 1][0], s: slots[i + 1][1], goal: this.goal }));
    for (const r of this.rivals) r.fullAccel = r.accel; // (Race 1's soft launch eases them up to it)
    this.launching = L.launch > 0;
    // clear ordinary traffic off the grid
    for (const c of T.cars) if (!c.agile && c.path && Math.hypot(c.pos.x - _p.x, c.pos.z - _p.z) < 70) T.spawnNear(c, _p.x, _p.z, 120, 220);
    this.rig?.snap(this.player);
    this.buildGate(fin.at ? this.plazaBox(fin.at) : this.junctionBox(fin.node));
    this.label = `${start.label} to ${fin.label}`;
    if (!this.streak) this.recordBefore = this.best(); // the record this streak is out to beat
    const n = (this.streak ?? 0) + 1;
    this.hud.toast(`RACE ${n}${n > 1 ? ` · STREAK ${n - 1}` : ''}: ${this.label}`, 3600, 'dispatch');
    // a full NOS bottle (held keys don't fire it on the grid)
    this.extras = { drift: 0, exit: 0, draft: false, nos: 0, nosUsed: false, nosHeld: true, clock: 0 };
    this.calm();
    this.hud.showNos(true);
    this.state = 'grid';
    this.timer = 4.2; // banner, then 3 · 2 · 1 · GO!
    this.lastCount = null;
    this.input.throttleLock = true;
    this.finishers = [];
    this.playerPlace = 0;
    this.position = 1; // on the grid: the front row, the player's slot first
    this.elapsed = 0;
    this.rankClock = 0;
    this.ranks = [];
  }

  /**
   * An off-road finish: from the junction at the foot of the walk, each racer's own line up the walk into the
   * checkered box, ending side by side inside it (traffic.js drives it as the racer's last leg).
   */
  finale(node, f) {
    const rx = -f.uz, rz = f.ux; // across the walk
    return {
      node: node.id,
      path: (car) => {
        const o = Math.max(-f.walk + 2, Math.min(f.walk - 2, LANE_OFF[car.id] ?? 0)), at = (along, lat) => [f.x + f.ux * along + rx * lat, f.z + f.uz * along + rz * lat];
        const back = (f.x - node.x) * f.ux + (f.z - node.z) * f.uz; // the junction, measured back down the walk
        return new Polyline([...at(-back + 7, o), ...at(-back + 16, o), ...at(-f.half, o * 0.9), ...at(f.half - 1, o * 0.9)]); // (pulled up at the back of the box)
      },
    };
  }

  /** The finish box on the plaza: square on the paving, lined up with the walk. */
  plazaBox(f) {
    return { x: f.x, z: f.z, y: f.y ?? 0, ux: f.ux, uz: f.uz, hx: f.half, hz: f.half };
  }

  /** The finish box at a junction: the whole junction, lined up with its widest street. */
  junctionBox(node) {
    const adj = (this.map.adjacency[node.id] ?? []).filter((a) => !a.edge.minor);
    const e = adj.reduce((a, b) => (b.edge.w > a.edge.w ? b : a), adj[0])?.edge;
    let ux = 0, uz = 1;
    if (e) {
      const pts = e.a === node.id ? e.pts : e.pts.slice().reverse();
      const L = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) || 1;
      ux = (pts[1][0] - pts[0][0]) / L; uz = (pts[1][1] - pts[0][1]) / L;
    }
    // box size: the junction itself — the widest street one way, the widest crossing street the other
    let along = 10, across = 10;
    for (const a of adj) {
      const pts = a.edge.a === node.id ? a.edge.pts : a.edge.pts.slice().reverse();
      const L = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) || 1;
      const par = Math.abs(((pts[1][0] - pts[0][0]) * ux + (pts[1][1] - pts[0][1]) * uz) / L);
      if (par > 0.7) across = Math.max(across, a.edge.w); else along = Math.max(along, a.edge.w);
    }
    return { x: node.x, z: node.z, y: 0, ux, uz, hx: across / 2 + 0.5, hz: along / 2 + 0.5 };
  }

  /**
   * The finish: a checkered box with glowing checkered posts on its four corners — the posts stand out on the
   * sidewalk corners and the checks run right out to them (across each street mouth, from post to post).
   */
  buildGate({ x: gx, z: gz, y: gy, ux, uz, hx: bx, hz: bz }) {
    const sq = 1.6, hx = bx + POST_OUT, hz = bz + POST_OUT;
    const pb = new PartBuilder();
    const nx = Math.max(4, Math.round((hx * 2) / sq)), nz = Math.max(4, Math.round((hz * 2) / sq));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      pb.box(-hx + (i + 0.5) * ((hx * 2) / nx), 0.035, -hz + (j + 0.5) * ((hz * 2) / nz), (hx * 2) / nx, 0.05, (hz * 2) / nz, (i + j) % 2 ? '#f4f4f0' : '#1d1d24');
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { // corner posts, on the checks' corners
      const x = sx * hx, z = sz * hz;
      for (let k = 0; k < 5; k++) pb.box(x, 0.5 + k * 0.95, z, 0.7, 0.95, 0.7, k % 2 ? '#f4f4f0' : '#1d1d24');
      pb.box(x, 5.2, z, 0.9, 0.5, 0.9, '#ffe14a', LAMP.sign); // glowing cap
    }
    const mesh = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
    mesh.name = 'race-finish';
    mesh.position.set(gx, groundAt(gx, gz) + gy, gz);
    mesh.rotation.y = Math.atan2(ux, uz);
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.gate = mesh;
    this.box = { x: gx, z: gz, ux, uz, hx, hz }; // reaching the checks counts
  }

  /** (x, z) in the box's own frame: `a` across it, `l` along it. */
  local(x, z) {
    const B = this.box, dx = x - B.x, dz = z - B.z;
    return { a: dx * B.uz - dz * B.ux, l: dx * B.ux + dz * B.uz };
  }

  /** On the checks (within `m` m of them — a car's nose over the edge counts). */
  inBox(x, z, m = 1) {
    const B = this.box, p = this.local(x, z);
    return Math.abs(p.a) <= B.hx + m && Math.abs(p.l) <= B.hz + m;
  }

  /**
   * A rival over the line rolls straight on through the box and pulls up past its far side, clear of it, so
   * the way into the box stays open — the first one over the furthest on, so the later ones stop short of it.
   */
  rollOn(r) {
    const B = this.box, p = this.local(r.pos.x, r.pos.z);
    const ha = r.pos.dx * B.uz - r.pos.dz * B.ux, hl = r.pos.dx * B.ux + r.pos.dz * B.uz; // heading, box frame
    const exit = (q, h, H) => (h > 1e-3 ? (H - q) / h : h < -1e-3 ? (-H - q) / h : Infinity);
    const through = Math.max(0, Math.min(exit(p.a, ha, B.hx), exit(p.l, hl, B.hz), 60));
    const ahead = this.finishers.filter((f) => f !== 'player').length; // rivals already over
    return through + (r.half ?? 2.2) + 2 + 8 * Math.max(0, 2 - ahead);
  }

  // --- per frame ------------------------------------------------------------------------------------------
  update(dt) {
    if (!this.active) return;
    setUnderglowNight(lampLevels.head.value); // faint by day, glowing after dark
    const P = this.player;
    if (this.state === 'grid') {
      this.timer -= dt;
      P.vel.multiplyScalar(Math.max(0, 1 - dt * 6)); // stay on the line
      const count = this.timer > 3 ? null : this.timer > 2 ? '3' : this.timer > 1 ? '2' : this.timer > 0 ? '1' : 'GO!';
      if (count && count !== this.lastCount) { this.hud.toast(count, count === 'GO!' ? 900 : 800, 'caught'); this.lastCount = count; }
      if (this.timer <= 0) {
        this.state = 'race';
        this.input.throttleLock = false;
        for (const r of this.rivals) { r.hold = false; r.speed = this.launching ? 0 : 2; }
        this.launch();
      }
      this.showPlace();
      return;
    }
    if (this.state === 'race' || this.state === 'done') {
      if (this.state === 'race') { this.elapsed += dt; this.launch(); }
      // finishers
      for (const r of this.rivals) {
        if (r.finished || !r.path || !this.inBox(r.pos.x, r.pos.z)) continue;
        if (!this.goal.finale) r.rollOn = this.rollOn(r); // (up the walk to Buckingham, the finale path parks them)
        r.finished = true;
        this.finishers.push(r);
      }
      if (this.state === 'race') this.raceExtras(dt);
      if (this.state === 'race' && this.inBox(P.pos.x, P.pos.z)) {
        this.finishers.push('player');
        this.playerPlace = this.finishers.length;
        this.hud.cue('chime'); // (the result is on the card, no banner)
        this.state = 'done';
        this.next = 7;
        this.endRace(this.playerPlace);
      }
      // the rivals have all crossed and the player's nowhere near: call it
      if (this.state === 'race' && this.finishers.length >= 3) {
        this.lateFor = (this.lateFor ?? 0) + dt;
        if (this.lateFor > 40) { this.hud.cue('fail'); this.state = 'done'; this.next = 5; this.playerPlace = 4; this.endRace(4); }
      } else this.lateFor = 0;
      // positions and a little rubber-banding
      if ((this.rankClock -= dt) <= 0) {
        this.rankClock = 0.25;
        const rem = (x, z) => {
          let best = Infinity;
          for (const n of this.map.nodes) {
            const dx = n.x - x, dz = n.z - z;
            if (Math.abs(dx) > 90 || Math.abs(dz) > 90) continue;
            const dd = this.goal.dist[n.id];
            if (dd != null) best = Math.min(best, Math.hypot(dx, dz) + dd);
          }
          return best;
        };
        const field = [{ who: 'player', rem: rem(P.pos.x, P.pos.z) }, ...this.rivals.map((r) => ({ who: r, rem: r.path ? rem(r.pos.x, r.pos.z) : Infinity }))];
        const playerRem = field[0].rem;
        for (const f of field) if (f.who !== 'player' && !f.who.finished) {
          const lead = playerRem - f.rem; // >0: the rival is ahead
          const band = Math.max(-(this.lv?.ease ?? 5), Math.min(this.lv?.push ?? 6, -lead * 0.022)); // mild and smooth: ease off when well ahead, push when behind (less help the longer your streak)
          f.who.cruise = Math.min(56, f.who.base + band);
          f.who.turnV = (f.who.baseTurn ?? 20) + Math.max(0, band) * 0.3;
        }
        field.sort((a, b) => {
          const fa = this.finishers.indexOf(a.who), fb = this.finishers.indexOf(b.who);
          if (fa >= 0 || fb >= 0) return (fa < 0 ? 99 : fa) - (fb < 0 ? 99 : fb);
          return a.rem - b.rem;
        });
        this.position = field.findIndex((f) => f.who === 'player') + 1;
      }
      this.showPlace();
      if (this.state === 'done' && (this.next -= dt) <= 0) this.setupRace();
    }
  }

  /** The top pill: just where you're running (or where you finished) — 1ST, 2ND, 3RD or 4TH. */
  showPlace() {
    this.hud.setMission({ tank: ORD(this.playerPlace || this.position || 1).toUpperCase(), place: true });
  }

  /**
   * Race 1's launch: for the first few seconds after GO each rival accelerates at a share of what the
   * player's own car manages at the rival's speed (its power curve, rolling resistance and drag), then
   * eases up to its full pace — so they can't out-drag you off the line.
   */
  launch() {
    if (!this.launching) return;
    const k = this.lv.launch, P = this.player.phys ?? PHYS;
    const f = smoothstep(LAUNCH_T, LAUNCH_T + LAUNCH_FADE, this.elapsed);
    for (const r of this.rivals) {
      const v = Math.max(0, r.speed);
      const you = P.accel * Math.max(0, 1 - (v / P.maxSpeed) ** 2) - P.rolling - P.drag * v * v;
      const soft = Math.max(1.5, k * you); // (never quite nothing: a rival still creeps on at your top speed)
      r.accel = soft + (r.fullAccel - soft) * f;
    }
    if (f >= 1) this.launching = false;
  }

  /** Drift exits, the slipstream and the NOS shot, fed into the car's physics. */
  raceExtras(dt) {
    const P = this.player, X = this.extras, sp = Math.abs(P.speed);
    X.clock += dt;
    // a held drift (≥ 0.4 s) pays out as a hard exit when you straighten up — longer drift, longer kick
    if (Math.abs(P.slip) > 3 && sp > 9) X.drift += dt;
    else { if (X.drift > 0.4) X.exit = Math.min(2.6, 0.7 + X.drift * 0.7); X.drift = 0; }
    X.exit = Math.max(0, X.exit - dt);
    // the slipstream: tucked in right behind a car going our way
    X.draft = false;
    if (sp > 14) {
      const fx = Math.sin(P.heading), fz = Math.cos(P.heading);
      for (const c of this.traffic.cars) {
        if (!c.path || !c.model.root.visible || c.speed < 8) continue;
        const dx = c.pos.x - P.pos.x, dz = c.pos.z - P.pos.z, along = dx * fx + dz * fz;
        if (along < 4 || along > 24 || Math.abs(dx * fz - dz * fx) > 2.2 || c.pos.dx * fx + c.pos.dz * fz < 0.85) continue;
        X.draft = true;
        break;
      }
    }
    // the one NOS shot of the race (a fresh press, not a key held down since the grid)
    const press = this.input.nos, tap = !!this.input.touch.nosTap;
    this.input.touch.nosTap = false;
    if (((press && !X.nosHeld) || tap) && !X.nosUsed) {
      X.nosUsed = true;
      X.nos = NOS_T;
      this.hud.cue('nos', NOS_T);
      this.hud.showNos(false);
      this.rig?.addShake?.(0.5);
    }
    X.nosHeld = press;
    X.nos = Math.max(0, X.nos - dt);
    // into the car
    let mul = 1, top = 0;
    if (X.exit > 0) { mul = Math.max(mul, 1.55); top = Math.max(top, 3); }
    if (X.draft) { mul = Math.max(mul, 1.35); top = Math.max(top, 4); }
    if (X.nos > 0) { mul = 2.1; top = 15; }
    P.accelMul = mul; P.topBoost = top; P.nos = X.nos > 0;
    this.flame(X.nos);
  }

  /** The blue NOS flame out of the exhausts, flickering, fading as the bottle empties. */
  flame(t) {
    const P = this.player;
    if (!this.flameMesh) this.flameMesh = makeFlame();
    const f = this.flameMesh, root = P.model?.root;
    if (!(t > 0) || !root) { f.visible = false; return; }
    if (f.parent !== root) root.add(f);
    f.position.set(0, 0.42, -(P.half ?? 2.2) + 0.05);
    f.visible = true;
    const fade = Math.min(1, t / 0.5);
    for (const pipe of f.children) pipe.scale.set(0.8 + fade * 0.2, 0.8 + fade * 0.2, (0.75 + Math.random() * 0.5) * (0.35 + fade * 0.65));
  }

  /**
   * The streak: a win extends it (and the next race is harder), anything else ends it; the best is kept.
   * One card says how it went (no banner as well):
   *   a win — WIN · STREAK n / Record: best
   *   a loss — 2ND PLACE / Streak lost at n / New record! (or Record: best) / Win a race to start a new streak
   */
  endRace(place) {
    this.calm();
    this.hud.showNos(false);
    const was = this.streak ?? 0, best0 = this.best();
    if (place === 1) {
      this.streak = was + 1;
      if (this.streak > best0) try { localStorage.setItem(STREAK_KEY, String(this.streak)); } catch { /* private mode */ }
      this.hud.card(`WIN · STREAK ${this.streak}`, [`Record: ${Math.max(best0, this.streak)}`], 6000);
    } else {
      this.streak = 0;
      // the streak just lost was itself the record if it beat the best there was when it began (it's already
      // saved: the record is kept win by win)
      const record = was > (this.recordBefore ?? best0);
      this.hud.card(`${ORD(place).toUpperCase()} PLACE`, [
        ...(was ? [`Streak lost at ${was}`] : []), // (no streak to lose on Race 1)
        record ? 'New record!' : `Record: ${best0}`,
        'Win a race to start a new streak',
      ], 6000);
    }
  }

  best() {
    try { return Number(localStorage.getItem(STREAK_KEY)) || 0; } catch { return 0; }
  }

  /** Minimap objective: the finish line. */
  target() {
    if (!this.active || !this.goal || this.state === 'done') return null;
    return { x: this.goal.at.x, z: this.goal.at.z, kind: 'finish' };
  }
}
