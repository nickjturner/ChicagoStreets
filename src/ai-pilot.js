// ai-pilot.js — a driver for the street race's rivals and squad cars that isn't bound to the lanes. It drives a
// free car body (the physics a car knocked loose has in traffic.js: buildings, walls, kerbs and other cars all
// push back, and a hit really shoves it) with its own throttle, brakes and steering on the tyres' grip, and
// finds its way on the real street grid without keeping to it: it aims for the furthest junction along the
// quickest route that it has a clear run to, so it cuts every corner it can — across a sidewalk, a plaza, a
// park — and when its target is in plain sight (a rival's next checkpoint, a squad car's quarry) it goes
// straight at it. One-way streets it takes either way. Whiskers fanned out ahead feel for buildings, poles,
// the river, a ramp too low to pass under and the traffic (where each car will be by the time it gets
// there); it takes the gap nearest its line and brakes only for what it can't get round. Bridges, raised
// roads and trenches it takes on the rails (a lane), switching back to free driving on the street beyond.
// Wedged, it backs out; stuck over and over out of sight, it's put back on the nearest lane — and if it's
// getting nowhere at all (circling some awkward spot for seconds on end), it takes the lanes for a while.
// Used by the street race (its rivals and squad cars) and Police Pursuit (the fleeing suspect, free only
// while it's being chased, swerving as it goes). One shared Pilot: mode-manager.js makes it.
const CELL = 3; // m: the blocked-ground raster (the river, the riverwalk, a ramp too low to drive under)
const NAV_T = 0.2; // s between looks at the route
const LOOK_T = 0.066; // s between whisker sweeps
const SEE = 140; // m: how far it looks for a clear run (to a junction, or to its target)
const STALL_T = 7, STALL_D = 30; // s without getting this many m from where it was: it's going nowhere

// --- handling, cornering and stability: every number a driver is tuned by ----------------------------------
// A boosted car (rubber-banding now, NOS later) carries `speedMul`; its brakes, side grip and steering scale
// with it, so the turning radius it could always take is the radius it still takes at 1.4× the speed.
const TUNING = {
  latGrip: 19.5, // m/s² of side grip at stock speed (1.3× the 15 it cornered on: real momentum through a 90°)
  gripMul: 1, // (side grip and brakes scale with the speed multiplier by this much: 1 = in proportion)
  steerGain: 3.2, // rad/s of yaw asked for per rad of heading error
  steerRate: 8, // 1/s: how fast the yaw follows the wheel
  yawMax: 2.8, // rad/s: the hardest it swings its nose round
  slipDamp: 7, // 1/s: sideways speed bleeding away
  fishtail: 1.6, // 1/s of extra damping per m/s of slide (anti-fishtail: a kerb or a nudge never becomes a spin)
  yawRecover: 1.8, // 1/s: a sliding nose gathers itself back toward its line
  cornerBrake: 0.8, // share of its braking used to make a corner (a personality scales it: late or early)
  lookaheadBase: 12, // m: where it turns in for a junction at a standstill …
  lookaheadSpeed: 0.75, // … plus this many m for every m/s it is going
};
// a driving personality (a rival's colour, race.js): line = how hard it holds the ideal line, inside = m it
// shifts to the inside of a corner, wide/wideMax = how often and how far it runs wide, brake = corner braking
// margin, contact = how close it will run and touch, steer = steering smoothness
const STYLE = { line: 0, inside: 0, wide: 0, wideMax: 3, brake: 1, contact: 0, steer: 1 };
const FANS = [0, 0.2, -0.2, 0.42, -0.42, 0.68, -0.68, 0.98, -0.98, 1.35, -1.35]; // rad either side of its line
const BODY = 1.35; // m: the half-width it keeps clear on a whisker
const RUN = 1.7; // m: … and on a clear run it'll commit to (room for the body to swing through a corner)
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Pilot {
  constructor({ traffic, city, map, tuning = null }) {
    Object.assign(this, { traffic, city, map });
    this.tune = { ...TUNING, ...(tuning ?? {}) }; // (a mode may retune its drivers)
    this.world = city.world;
    this.res = {};
    this.obs = [];
    this.v = {};
    const decks = city.decks;
    // the streets only the rails take: bridges over the river, raised roads, trenches
    this.rails = new Set();
    for (const e of map.edges) if (e.bridge || decks?.byEdge?.get(e)) this.rails.add(e);
    for (const b of map.bridges ?? []) if (map.edges[b.edge]) this.rails.add(map.edges[b.edge]);
    // junctions up on a deck or down in a trench: free driving can't get to them
    const offGrade = new Uint8Array(map.nodes.length);
    for (const d of decks?.list ?? []) {
      if (Math.abs(d.prof[0]) > 0.5) offGrade[d.edge.a] = 1;
      if (Math.abs(d.prof[d.prof.length - 1]) > 0.5) offGrade[d.edge.b] = 1;
    }
    // the streets into each junction (for the run onto a bridge), and the reversed graph for shortest paths
    // back from a goal (both ways down one-way streets)
    this.into = new Map();
    this.rev = new Map();
    for (const d of traffic.directedAll) {
      if (!this.into.has(d.to)) this.into.set(d.to, []);
      this.into.get(d.to).push(d);
      if (!this.rev.has(d.to)) this.rev.set(d.to, []);
      this.rev.get(d.to).push({ from: d.dir > 0 ? d.edge.a : d.edge.b, edge: d.edge });
    }
    // the junctions it can drive to, by 60 m cell
    this.cells = new Map();
    for (const n of map.nodes) {
      if (offGrade[n.id] || !traffic.outAll[n.id]?.length) continue;
      const key = `${Math.floor(n.x / 60)},${Math.floor(n.z / 60)}`;
      if (!this.cells.has(key)) this.cells.set(key, []);
      this.cells.get(key).push(n);
    }
    this.raster = null; // (built the first time it's needed)
  }

  /**
   * Give `car` a driver; `target(car)` says where it's going: { x, z, dist } (dist: road distances to its goal).
   * Options: `wantFree(car)` — drive free only while this holds (on the lanes otherwise); `swerve` — metres it
   * wanders either side of its line now and then (a desperate driver); `style` — its driving personality;
   * `spline(x, z, ahead)` — a point `ahead` m along its ideal line, which it bends onto as far as `lineBias`.
   */
  attach(car, target, { wantFree = null, swerve = 0, style = null, spline = null } = {}) {
    car.style = style ?? car.style ?? null;
    car.ai = {
      pilot: this, target, wantFree, swerve, style: car.style, spline, lineBias: car.style?.line ?? 0, lineBase: car.style?.line ?? 0,
      trafficRelief: 0, bypass: 0, wideOff: 0, cornerKey: null, splS: null,
      swerveOff: 0, swerveT: 0, navT: 0, lookT: 0, ax: car.pos.x, az: car.pos.z, head: null, clear: 99, side: 1, cornerA: 0, cornerD: 99, stuck: 0, rev: 0, revs: 0, railHold: 0, moving: 0,
    };
  }

  /**
   * Shortest road distance from every junction to `goal` (Dijkstra on the reversed graph, either way down a
   * one-way). `cost(edge)`, if given, is what a street costs instead of its length (a detour round trouble).
   */
  distancesTo(goal, cost = null) {
    const dist = {}, heap = [];
    const push = (item) => { heap.push(item); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    dist[goal] = 0;
    push([0, goal]);
    while (heap.length) {
      const [d, n] = pop();
      if (d > dist[n]) continue;
      for (const { from, edge } of this.rev.get(n) ?? []) {
        if (edge.closed) continue;
        const nd = d + (cost ? cost(edge) : edge.len);
        if (nd < (dist[from] ?? Infinity)) { dist[from] = nd; push([nd, from]); }
      }
    }
    return dist;
  }

  // --- where the ground is blocked ------------------------------------------------------------------------
  /** The river, the riverwalk below the street, the beaches, and ramps too low to pass under, on a 3 m raster. */
  blocked() {
    if (this.raster) return this.raster;
    const { minX, maxX, minZ, maxZ } = this.map.bounds;
    const W = Math.ceil((maxX - minX) / CELL) + 1, H = Math.ceil((maxZ - minZ) / CELL) + 1, R = new Uint8Array(W * H);
    const fill = (rings) => { // even-odd scanline fill (an outline and its holes)
      let z0 = Infinity, z1 = -Infinity;
      for (const r of rings) for (const p of r) { z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
      const xs = [];
      for (let j = Math.max(0, Math.floor((z0 - minZ) / CELL)); j <= Math.min(H - 1, Math.ceil((z1 - minZ) / CELL)); j++) {
        const z = minZ + (j + 0.5) * CELL;
        xs.length = 0;
        for (const r of rings) for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
          const [xa, za] = r[a], [xb, zb] = r[b];
          if (za > z !== zb > z) xs.push(xa + ((z - za) * (xb - xa)) / (zb - za));
        }
        xs.sort((p, q) => p - q);
        for (let i = 0; i + 1 < xs.length; i += 2) {
          const i0 = Math.max(0, Math.round((xs[i] - minX) / CELL)), i1 = Math.min(W - 1, Math.round((xs[i + 1] - minX) / CELL) - 1);
          for (let c = i0; c <= i1; c++) R[j * W + c] = 1;
        }
      }
    };
    for (const p of this.map.water ?? []) fill([p.outer, ...(p.holes ?? [])]);
    for (const p of this.map.riverwalk?.polys ?? []) fill([p.outer, ...(p.holes ?? [])]);
    for (const b of this.map.beaches ?? []) fill([[...b.shore, ...b.back.slice().reverse()]]); // the sand behind its wall
    const decks = this.city.decks;
    for (const d of decks?.list ?? []) { // a deck between knee and roof height is a ramp's solid body
      for (let s = 0; s <= d.len; s += 2) {
        const y = decks.heightAt(d, s);
        if (y < 0.35 || y > 3.2) continue;
        let i = 1;
        while (i < d.cum.length - 1 && d.cum[i] < s) i++;
        const [ax, az] = d.pts[i - 1], [bx, bz] = d.pts[i], t = clamp01((s - d.cum[i - 1]) / Math.max(1e-3, d.cum[i] - d.cum[i - 1]));
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t, r = d.w / 2 + 0.5;
        for (let cz = Math.floor((z - r - minZ) / CELL); cz <= Math.floor((z + r - minZ) / CELL); cz++)
          for (let cx = Math.floor((x - r - minX) / CELL); cx <= Math.floor((x + r - minX) / CELL); cx++)
            if (cx >= 0 && cz >= 0 && cx < W && cz < H) R[cz * W + cx] = 1;
      }
    }
    return (this.raster = { R, W, H, minX, minZ });
  }

  wet(x, z) {
    const B = this.raster ?? this.blocked(), cx = Math.floor((x - B.minX) / CELL), cz = Math.floor((z - B.minZ) / CELL);
    return cx < 0 || cz < 0 || cx >= B.W || cz >= B.H || B.R[cz * B.W + cx] === 1;
  }

  /** A clear run from a to b for a car: nothing solid (a building, a pole, a bench), no water, no low ramp. */
  clearLine(ax, az, bx, bz, r = RUN) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2.5);
    for (let i = 1; i < n; i++) {
      const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      if (this.wet(x, z) || this.world.resolveCircle(x, z, r, this.res).hit) return false;
    }
    return true;
  }

  // --- the route -----------------------------------------------------------------------------------------
  /** The quickest street on from junction `id` toward the goal of distance map `dist` (either way down a one-way). */
  bestOut(id, dist) {
    let best = null, bc = Infinity;
    for (const o of this.traffic.outAll[id] ?? []) {
      if (o.edge.closed || dist[o.to] == null) continue;
      const c = o.edge.len + dist[o.to];
      if (c < bc) { bc = c; best = o; }
    }
    return best;
  }

  /**
   * Where to steer for: the target itself when there's a clear run to it; otherwise the furthest junction along
   * the quickest route it can see a clear run to, turning in early onto the street beyond. Near a bridge, a
   * raised road or a trench on the route, it goes onto the rails.
   */
  navigate(car, ai, k) {
    const x = k.x, z = k.z, v = Math.hypot(k.vx, k.vz);
    if (ai.wantFree && !ai.wantFree(car)) { this.toRail(car, k, 1); return; } // (its owner wants it back on the lanes)
    const tg = ai.target?.(car);
    // going nowhere (circling some awkward spot): the lanes know the way through, so take them for a while —
    // unless it is on a one-way bypass (`ai.bypass`, tow-rope.js), where the lanes are the long way round itself
    const an = ai.anchor ?? (ai.anchor = { x, z, t: 0 });
    an.t += NAV_T;
    if (Math.hypot(x - an.x, z - an.z) > STALL_D || car.finished || car.hold || (car.cruise ?? 0) < 6) Object.assign(an, { x, z, t: 0 });
    else if (an.t > STALL_T) {
      Object.assign(an, { x, z, t: 0 });
      if (!(ai.bypass > 0)) { this.toRail(car, k, 8); if (!car.knock) return; }
    }
    // … or a rival no closer to its checkpoint for a good while (round and round it): the same
    if (tg && !car.cop && !car.finished) {
      const dT = Math.hypot(tg.x - x, tg.z - z), key = `${Math.round(tg.x)},${Math.round(tg.z)}`;
      if (ai.tgKey !== key || dT < ai.bestT - 10) { ai.tgKey = key; ai.bestT = dT; ai.progT = 0; }
      else if ((ai.progT += NAV_T) > 10) {
        ai.bestT = dT; ai.progT = 0;
        if (!(ai.bypass > 0)) { this.toRail(car, k, 8); if (!car.knock) return; }
      }
    }
    ai.cornerA = 0;
    ai.cornerD = 99;
    if (!tg) { ai.ax = x + Math.sin(k.yaw) * 30; ai.az = z + Math.cos(k.yaw) * 30; return; }
    const dT = Math.hypot(tg.x - x, tg.z - z);
    if (dT < SEE && this.clearLine(x, z, tg.x, tg.z)) {
      ai.ax = tg.x; ai.az = tg.z; ai.direct = true;
      this.lineAim(ai, x, z, Math.min(dT, 30));
      this.swerveAim(ai);
      return;
    }
    ai.direct = false;
    const dist = tg.dist;
    if (!dist) { ai.ax = tg.x; ai.az = tg.z; return; }
    const cands = [];
    const c0x = Math.floor((x - SEE) / 60), c1x = Math.floor((x + SEE) / 60), c0z = Math.floor((z - SEE) / 60), c1z = Math.floor((z + SEE) / 60);
    for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
      for (const n of this.cells.get(`${cx},${cz}`) ?? []) {
        const d = Math.hypot(n.x - x, n.z - z), rd = dist[n.id];
        if (d < SEE && rd != null) cands.push({ n, d, c: d + rd });
      }
    }
    if (!cands.length) { ai.ax = tg.x; ai.az = tg.z; return; }
    cands.sort((a, b) => a.c - b.c);
    let pick = null;
    for (const cd of cands.slice(0, 14)) if (this.clearLine(x, z, cd.n.x, cd.n.z)) { pick = cd; break; }
    if (!pick) pick = cands.reduce((a, b) => (b.d < a.d ? b : a)); // nothing in clear view: the nearest junction
    const n1 = pick.n, d1 = pick.d, step = this.bestOut(n1.id, dist);
    // a bridge, a raised road or a trench next: onto the rails for it — the street's own lane up to it, or
    // the bridge's itself once it's at the junction
    if (step && this.rails.has(step.edge) && d1 < 45 + v * 0.8 && this.railTo(car, k, n1, step, d1)) return;
    // steer for the junction, turning in early onto the street beyond it (the lookahead): every corner cut.
    // The lookahead grows with speed — at 40 m/s it turns in for a junction 40 m off, not 10 — so a fast car
    // starts its turn early and smoothly instead of arriving at the corner pointing the wrong way.
    const L = this.tune.lookaheadBase + v * this.tune.lookaheadSpeed + v * (car.pursuit?.look ?? 0);
    ai.ax = n1.x;
    ai.az = n1.z;
    let ox = 0, oz = 0;
    if (step) {
      const pts = step.dir > 0 ? step.edge.pts : step.edge.pts.slice().reverse();
      // the street's heading out of the junction, a dozen metres on
      for (let i = 1; i < pts.length; i++) { ox = pts[i][0] - n1.x; oz = pts[i][1] - n1.z; if (Math.hypot(ox, oz) > 12) break; }
      const ol = Math.hypot(ox, oz) || 1;
      if (d1 > 1) ai.cornerA = Math.acos(Math.max(-1, Math.min(1, ((n1.x - x) * ox + (n1.z - z) * oz) / (d1 * ol))));
      ai.cornerD = d1;
      if (d1 < L) { // (only if that line is clear too: never across a building's corner)
        const k2 = L - d1, tx = n1.x + (ox / ol) * k2, tz = n1.z + (oz / ol) * k2;
        if (this.clearLine(x, z, tx, tz)) { ai.ax = tx; ai.az = tz; }
      }
    }
    this.lineAim(ai, x, z, L); // (a distant catch-up run bends gently onto its ideal line)
    if (step) this.cornerLine(ai, n1, x, z, ox, oz); // (the bruiser's inside line, the wildcard running wide)
    this.swerveAim(ai);
  }

  /**
   * Bend the aim toward its ideal line (its owner's course spline) by `lineBias` — gently, and only where the
   * bent line is still clear. Nothing happens without a spline or a bias (cops, a plain driver).
   */
  lineAim(ai, x, z, ahead) {
    const bias = ai.lineBias ?? 0;
    if (!(bias > 0.02) || !ai.spline) return;
    const p = ai.spline(x, z, ahead);
    if (!p) return;
    const ax = ai.ax + (p.x - ai.ax) * bias, az = ai.az + (p.z - ai.az) * bias;
    if (this.clearLine(x, z, ax, az)) { ai.ax = ax; ai.az = az; }
  }

  /**
   * A personality's line through the corner ahead: the bruiser shifts to the inside (to defend it), the wildcard
   * now and then runs wide (late and loose). The shift is small, outward-safe and only taken where it's clear.
   */
  cornerLine(ai, n1, x, z, ox, oz) {
    const S = ai.style;
    if (!S || !(S.inside || S.wide)) return;
    const cross = (n1.x - x) * oz - (n1.z - z) * ox; // (the way the turn goes)
    const s = Math.abs(cross) > 1e-3 ? Math.sign(cross) : 0;
    if (!s) return;
    if (ai.cornerKey !== n1.id) { // a fresh corner: the wildcard rolls for a wide one
      ai.cornerKey = n1.id;
      ai.wideOff = S.wide > 0 && ai.cornerA > 0.35 && Math.random() < S.wide ? (S.wideMax ?? 3) : 0;
    }
    const off = s * ((S.inside ?? 0) - (ai.wideOff ?? 0));
    if (!off) return;
    const l = Math.hypot(ai.ax - x, ai.az - z) || 1, nx = (ai.ax - x) / l, nz = (ai.az - z) / l;
    const tx = ai.ax - nz * off, tz = ai.az + nx * off;
    if (this.clearLine(x, z, tx, tz)) { ai.ax = tx; ai.az = tz; }
  }

  /**
   * A desperate driver wanders off its line now and then: a few metres to one side, then back (it bends the
   * whiskers' line, not where it's going, so it never slows for a swerve as if it were a corner).
   */
  swerveAim(ai) {
    if (!ai.swerve) return;
    if ((ai.swerveT -= NAV_T) <= 0) { ai.swerveT = 0.8 + Math.random() * 1.6; ai.swerveTo = (Math.random() * 2 - 1) * ai.swerve; }
    ai.swerveOff += ((ai.swerveTo ?? 0) - ai.swerveOff) * 0.35;
  }

  // --- the whiskers ----------------------------------------------------------------------------------------
  /** Fan out from its line: the first heading (nearest the line) with a clear run, else the clearest. */
  look(car, ai, k) {
    const T = this.traffic, x = k.x, z = k.z, v = Math.hypot(k.vx, k.vz), elev = car.elev ?? 0;
    const toAim = Math.hypot(ai.ax - x, ai.az - z), want = Math.atan2(ai.ax - x, ai.az - z) + (ai.swerveOff ? Math.atan2(ai.swerveOff, Math.max(15, toAim)) : 0);
    const R = Math.min(60, Math.max(14, 10 + v * 1.1)), need = Math.min(R, toAim + 3);
    const obs = this.obs;
    obs.length = 0;
    for (const o of T.cars) {
      if (o === car || !(o.path || o.parked) || Math.abs((o.elev ?? 0) - elev) > 2) continue;
      const dx = o.pos.x - x, dz = o.pos.z - z;
      if (dx * dx + dz * dz > (R + 16) ** 2) continue;
      T.velocityOf(o, this.v);
      if (!Number.isFinite(this.v.x + this.v.z + dx + dz)) continue; // (never let a bad number in)
      // far back and out of shot it doesn't brake for slow traffic: it goes round it or shoves it aside
      if ((ai.trafficRelief ?? 0) > 0.5 && !o.racer && !o.cop && !o.parked && Math.hypot(this.v.x, this.v.z) < 12) continue;
      obs.push({ x: dx, z: dz, vx: this.v.x, vz: this.v.z, r: (o.half ?? 2.2) > 3 ? 3 : 2.4 });
    }
    // a squad car after the player never sees the player as an obstacle: it drives right at them, and brakes
    // only for what it can't get round (a building, a civilian, a roadblock)
    const P = T.player, hunting = car.cop && car.hunting;
    if (P && !hunting && Math.abs((P.elev ?? 0) - elev) < 2) obs.push({ x: P.pos.x - x, z: P.pos.z - z, vx: P.vel.x, vz: P.vel.y, r: 2.4 });
    let best = null;
    const side = ai.side || 1; // (the side it went round last is tried first: no dithering)
    // a bruiser runs closer than the rest; a distant catch-up run ignores a little more of what's ahead
    const pad = 1.2 * Math.min(1, (ai.style?.contact ?? 0) + (ai.trafficRelief ?? 0));
    for (const f of FANS) {
      const off = f * side, th = want + off, free = this.ray(x, z, th, need, v, pad);
      if (free >= need - 0.5) { best = { th, free, off }; break; }
      const score = free - Math.abs(off) * 7;
      if (!best || score > best.score) best = { th, free, off, score };
    }
    ai.head = best.th;
    ai.clear = best.free;
    if (Math.abs(best.off) > 0.05) ai.side = Math.sign(best.off);
    // and straight off its nose, the way it's actually going while it swings round
    ai.nose = Math.abs(wrap(best.th - k.yaw)) < 0.1 ? best.free : this.ray(x, z, k.yaw, Math.min(R, 30), v, pad);
  }

  /** How far a car can get along heading `th` (out to R) before something's in the way. */
  ray(x, z, th, R, v, pad = 0) {
    const dx = Math.sin(th), dz = Math.cos(th);
    const gap = 3 - Math.min(2, pad); // m short of the car ahead: closer for a driver willing to lean on it
    let lim = R;
    for (const o of this.obs) { // a car, where it will be by the time we're there
      const t = Math.min(1.5, Math.hypot(o.x, o.z) / Math.max(6, v)), px = o.x + o.vx * t, pz = o.z + o.vz * t;
      const along = px * dx + pz * dz;
      if (along < -1 || along > lim + 3 || Math.abs(px * dz - pz * dx) > o.r) continue;
      lim = Math.min(lim, Math.max(0, along - gap));
    }
    for (let s = 2.5; s <= lim; s += 2.5) {
      const px = x + dx * s, pz = z + dz * s;
      if (this.wet(px, pz) || this.world.resolveCircle(px, pz, BODY, this.res).hit) return s - 2.5;
    }
    return lim;
  }

  // --- the driving ---------------------------------------------------------------------------------------------
  /** Per frame, for a car driving free (traffic.updateKnocked): throttle, brakes, steering, grip. */
  drive(car, k, dt) {
    const ai = car.ai;
    if (!Number.isFinite(k.x + k.z + k.vx + k.vz + k.yaw + k.w)) { // (a bad number got in: put it right where it's drawn)
      const r = car.model.root.position;
      Object.assign(k, { x: r.x, z: r.z, vx: 0, vz: 0, w: 0, yaw: Number.isFinite(k.yaw) ? k.yaw : car.yaw ?? 0 });
      ai.head = null;
    }
    if ((ai.navT -= dt) <= 0) {
      ai.navT = NAV_T;
      this.navigate(car, ai, k);
      if (!car.knock) return; // (onto the rails)
    }
    if ((ai.lookT -= dt) <= 0 || ai.head == null) { ai.lookT = LOOK_T; this.look(car, ai, k); }
    const fx = Math.sin(k.yaw), fz = Math.cos(k.yaw), rx = -fz, rz = fx;
    let vF = k.vx * fx + k.vz * fz, vL = k.vx * rx + k.vz * rz;
    if (k.stun > 0) { // a big hit: a moment sliding before it gathers itself
      k.stun -= dt;
      const sp = Math.hypot(k.vx, k.vz), dec = Math.min(sp, 7.4 * dt);
      if (sp > 1e-4) { k.vx -= (k.vx / sp) * dec; k.vz -= (k.vz / sp) * dec; }
      k.w *= Math.exp(-1.6 * dt);
      return;
    }
    const top = Math.max(0, car.cruise ?? 20), ram = !!car.ramming; // (a cruiser committed to a strike)
    // a pursuit with a clear run at its quarry is not cornering: it goes straight at the car, and does not slow to
    // a turn radius for a point that is right there beside it (race-police.js)
    const chase = ram || !!(car.cop && car.hunting && ai.direct);
    // pursuit launch: a cruiser off a stakeout pulls harder for the first few seconds (race-police.js)
    const A = (car.accel ?? 20) * (car.launch > 0 ? (car.launchMul ?? 1) : 1);
    // a boosted car carries its speed multiplier: brakes, side grip and steering scale with it, so the turn it
    // could make at its own pace is the turn it makes at 1.4×, and it never overshoots a corner it could hold
    const mul = Math.max(0.85, Math.min(1.5, car.speedMul ?? (car.base ? (car.cruise ?? car.base) / car.base : 1)));
    // a pursuit cruiser is set up for a chase: the faster it runs, the harder it leans on its brakes, steering
    // and side grip (car.pursuit, race-police.js), so it holds a tight line at speed instead of running wide
    const pf = car.pursuit, fast = pf ? clamp01((Math.abs(vF) - pf.from) / pf.span) : 0;
    const B = (car.brakeRate ?? 28) * mul * (1 + fast * (pf?.brake ?? 0));
    const LAT = this.tune.latGrip * this.tune.gripMul * mul * (1 + fast * (pf?.grip ?? 0)), S = ai.style ?? STYLE;
    let want = car.finished || car.hold ? 0 : top;
    // the corner at the junction ahead: down to its corner speed in time (a late braker keeps less margin)
    if (!chase && ai.cornerA > 0.25) {
      const vc = top + ((car.turnV ?? 18) - top) * clamp01((ai.cornerA - 0.25) / 1.2);
      want = Math.min(want, Math.sqrt(vc * vc + 2 * B * this.tune.cornerBrake * (S.brake ?? 1) * Math.max(0, ai.cornerD - 5)));
    }
    // what's in the way on the line it picked and off its nose (stopping short of it), and off the gas while it
    // swings round
    want = Math.min(want, Math.sqrt(2 * B * 0.85 * Math.max(0, Math.min(ai.clear, (ai.nose ?? 99) + 1) - 2.5)) + 2);
    const dh = wrap(ai.head - k.yaw);
    // a strike keeps its throttle down through the contact: it steers at your quarter panel, it does not lift off it
    want *= 1 - (ram ? 0.2 : 0.55) * clamp01((Math.abs(dh) - 0.3) / 1.2);
    // slow enough to turn onto what it's steering for, so it never ends up circling round it: the radius that
    // reaches a point d ahead at bearing b is d / (2 sin b)
    const ta = Math.abs(wrap(Math.atan2(ai.ax - k.x, ai.az - k.z) - k.yaw)), da = Math.hypot(ai.ax - k.x, ai.az - k.z);
    // (not on a strike: it is not turning onto a corner, it is driving into your quarter panel, and it keeps
    // its foot down into the contact rather than easing off just before it)
    if (!chase && ta > 0.12) want = Math.min(want, Math.max(5, Math.sqrt(LAT * 0.85 * Math.max(1.5, da / (2 * Math.sin(Math.min(ta, Math.PI / 2)))))));
    // nose up to something and its line well round to the side: a three-point turn, now
    if (!(ai.rev > 0) && (ai.nose ?? 99) < 3 && Math.abs(dh) > 0.9 && Math.abs(vF) < 3 && want > 0) { ai.rev = 0.9; ai.stuck = 0; }
    // wedged (a wall, a car it can't shift): back out, swinging round, then go again
    if (ai.rev > 0) {
      ai.rev -= dt;
      want = -6;
    } else if (want > 4 && Math.abs(vF) < 1.2) {
      if ((ai.stuck += dt) > 0.8) { ai.stuck = 0; ai.rev = 1.1; ai.revs++; }
    } else if (vF > 4) ai.stuck = 0;
    ai.moving = vF > 6 ? ai.moving + dt : 0;
    if (ai.moving > 3) ai.revs = 0;
    if (ai.revs > 3 && !this.traffic.sight?.sees(k.x, k.z, { r: 3 })) { ai.revs = 0; this.toRail(car, k); return; } // hopeless, out of sight: back on a lane
    if (vF < want) vF = Math.min(want, vF + (want < 0 ? B : A * Math.max(0.25, 1 - (vF / Math.max(top, 8)) ** 2)) * dt);
    else vF = Math.max(want, vF - B * dt);
    // anti-fishtail: a sideways slide bleeds away faster the harder it slides, so a kerb, a wall graze or a nudge
    // in the side sorts itself out in a fraction of a second instead of turning into a spin
    const slip = Math.abs(vL);
    vL *= Math.exp(-(this.tune.slipDamp + this.tune.fishtail * Math.min(2, slip / 6)) * (1 + fast * (pf?.damp ?? 0)) * dt);
    // steer for its line, as hard as the grip allows at this speed (and a car barely moving barely turns)
    const sp = Math.abs(vF), wMax = Math.min(this.tune.yawMax, LAT / Math.max(4, sp), sp / 3.5 + 0.05);
    const wT = Math.max(-wMax, Math.min(wMax, dh * this.tune.steerGain * mul * (1 + fast * (pf?.steer ?? 0)) * (S.steer ?? 1))); // (backing out, the nose still swings toward its line)
    k.w += (wT - k.w) * Math.min(1, dt * this.tune.steerRate);
    if (slip > 2) k.w *= Math.exp(-this.tune.yawRecover * Math.min(1, slip / 6) * dt); // (a sliding nose gathers back in)
    k.vx = fx * vF + rx * vL;
    k.vz = fz * vF + rz * vL;
    car.model.brake.visible = (vF > 1 && want < vF - 0.5) || sp < 0.3;
  }

  // --- rails ↔ free ------------------------------------------------------------------------------------------
  /**
   * Onto the rails for the bridge / raised road / trench `step` out of junction `n1`: its own lane when it's at
   * the junction, else the lane of the street it's coming in on (the one passing nearest, its way). False if
   * it isn't lined up with one yet (it drives on free and looks again).
   */
  railTo(car, k, n1, step, d1) {
    const T = this.traffic, a = {}, fx = Math.sin(k.yaw), fz = Math.cos(k.yaw);
    if (d1 < 18) {
      const lanes = T.lanesFor(step.edge).length;
      this.railOnto(car, k, step.edge, step.dir, Math.min(lanes - 1, 1), 0);
      return true;
    }
    let best = null, bd = 9;
    for (const d of this.into.get(n1.id) ?? []) {
      if (d.edge.closed) continue;
      const lanes = T.lanesFor(d.edge).length;
      for (let lane = 0; lane < lanes; lane++) {
        const path = T.lanePath(d.edge, d.dir, lane);
        for (let s = Math.max(0, path.length - 90); s <= path.length - 4; s += 2) {
          path.sample(s, a);
          const dd = Math.hypot(a.x - k.x, a.z - k.z);
          if (dd < bd && a.dx * fx + a.dz * fz > 0.3) { bd = dd; best = { d, lane, s }; }
        }
      }
    }
    if (!best) return false;
    this.railOnto(car, k, best.d.edge, best.d.dir, best.lane, best.s);
    return true;
  }

  /** Put a free car on a lane, eased across from where it is (never a jump), keeping its speed and heading. */
  railOnto(car, k, edge, dir, lane, s) {
    const T = this.traffic, r = car.model.root, x = r.position.x, z = r.position.z, v = Math.hypot(k.vx, k.vz);
    car.knock = null;
    car.weave = car.weaveV = car.weaveT = 0;
    T.enterEdge(car, edge, dir, lane, s);
    car.path.sample(car.s, car.pos);
    car.bump.x = x - car.pos.x;
    car.bump.z = z - car.pos.z;
    car.bump.vx = car.bump.vz = 0;
    car.soft = 1.2;
    car.speed = Math.min(v, car.cruise ?? v);
    car.yaw = k.yaw;
    car.turnIn = 0.8;
    T.place(car);
    car.ai.railHold = 2;
  }

  /** Onto the nearest lane its way (eased on, never a jump in shot), keeping its speed, for at least `hold` s. */
  toRail(car, k, hold = 1.5) {
    const v = Math.hypot(k.vx, k.vz);
    this.traffic.recoverAgile(car, k.x, k.z);
    if (car.knock) return;
    car.speed = Math.max(car.speed, Math.min(v, car.cruise ?? v));
    car.ai.railHold = hold;
  }

  /** A car on the rails, per frame: off them again once it's on an ordinary street with none ahead. */
  onRails(car, dt) {
    const ai = car.ai;
    ai.railHold = Math.max(0, ai.railHold - dt);
    if ((ai.wantFree && !ai.wantFree(car)) || car.hold || ai.railHold > 0 || car.mode !== 'edge' || car.s < 3 || car.next?.finale) return false;
    if (this.rails.has(car.edge) || (car.next?.edge && this.rails.has(car.next.edge) && car.path.length - car.s < 70)) return false;
    const r = car.model.root, yaw = car.yaw ?? Math.atan2(car.pos.dx, car.pos.dz);
    car.knock = { x: r.position.x, z: r.position.z, yaw, vx: Math.sin(yaw) * car.speed, vz: Math.cos(yaw) * car.speed, w: 0, t: 0, still: 0, roll: 0, drive: true };
    car.bump.x = car.bump.z = car.bump.vx = car.bump.vz = 0;
    car.weave = car.weaveV = car.weaveT = 0;
    car.speed = 0;
    ai.navT = ai.lookT = 0;
    ai.head = null;
    return true;
  }
}
