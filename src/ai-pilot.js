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
// A boosted car (NOS, pursuit, or gentle rival rubber-banding) carries `speedMul`; its brakes, side grip and
// steering scale with it, so the turning radius it could always take is the radius it still takes at 1.4× speed.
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
// Smooth lookahead steering and lateral lane-offset avoidance for rival racers on a pre-approved baked
// Out-and-Back spline (race.js builds the route from the Approved Routes List).
const ROUTE = {
  navT: 0.03, // s between aim updates on a route (smoother at racing speed)
  lookBase: 3, // m: pure-pursuit lookahead at a standstill (short enough for tight turnaround loops)
  lookSpeed: 0.35, // … plus this many m for every m/s
  lookMin: 4, lookMax: 30,
  laneRate: 5.0, // m/s smooth lateral lane shift
  maxLaneOff: 5.2, // m either side of the baked spline
  avoidAhead: 22, // m: base scan ahead for slower cars / wrecks / events
  avoidSpeed: 1.15, // … plus this many m for every m/s
  avoidMin: 24, avoidMax: 76,
  rejoinDist: 26, // m off the baked spline: slow down and prepare to rejoin
  rejoinT: 1.1, // s off the spline before taking the lane network back toward the goal
  rejoinSpeed: 16, // m/s cap while well off the spline (so it can turn back on)
  rejoinHold: 6, // s on the lanes before trying the spline again
  launchHold: 90, // m from the start line: hold the grid lane and follow the car ahead instead of diving across lanes
  turnHold: 45, // m before/through the turnaround loop: centre on the baked line and follow single file
  straightMargin: 1.5, // m kept between the car side and the kerb on a straight corridor (car half-width + margin)
  straightLead: 40, // m before a straight corridor where direct corridor steering replaces the whisker fan
  straightLookBase: 3, // m: tight lookahead at a standstill on a straight corridor
  straightLookSpeed: 0.26, // … plus this many m for every m/s
  straightLookMin: 4, straightLookMax: 18,
  straightLaneTol: 0.4, // m: lane-centring deadband on straights (minor offsets are left alone)
  straightSteerDeadband: 0.014, // rad: heading corrections smaller than this are ignored on straights
  curvLook: 90, // m: multi-segment cumulative curvature look-ahead (75–100 m)
  curvStep: 6, // m between tangent samples in the look-ahead
  straightFullThrottleDeg: 18, // °: cumulative turn under this keeps 100% throttle
  cornerTurnDeg: 40, // °: cumulative turn that marks a genuine corner worth braking for
  cornerZoneDeg: 15, // °: local (±10 m) turn that marks a corner zone for the corner-speed lookup
  cornerSeenDeg: 30, // °: local (±10 m) turn that confirms a genuine tight corner (e.g. mid-turnaround)
  lateBrakeMargin: 2.0, // m: sharper late-braking threshold (brakes later than the baked ramp)
  planDecel: 0.96, // share of brake force used to place the corner braking point
  recoverOff: 6.5, // m off the baked spline: knocked loose, recover straight to a forward intercept
  recoverExit: 4.2, // m: close enough to the spline to hand steering back to the normal route line
  interceptMin: 25, // m down-route from the nearest spline point: minimum forward recovery intercept
  interceptMax: 35, // m down-route from the nearest spline point: maximum forward recovery intercept
  interceptPastBlock: 15, // m: a recovery intercept must be at least this far past any active roadblock
  roadblockDist: 50, // m from a roadblock gap: steer straight for the gap centre at full throttle
  paceMul: 1, // rival pace is set by race difficulty tier in race.js (0.90×–1.00× player top speed)
  arcadeGrip: 10.4, // route racer lateral-grip multiplier (~+6% from 9.8 to hold baked apexes at +5% pace)
  arcadeYaw: 5.2, // rad/s: route racer arcade turn-in rate (matches the baker's high apex-speed lines, with margin for top-rank pace up to 1.08×)
  arcadeSteer: 1.5, // route racer steering-gain scale so every personality tracks its apex
  routeBrake: 1.07, // route racer braking-force multiplier (+7% to hold the baked braking zones at +5% pace)
  topGripBoost: 0.35, // extra lateral-grip margin at top rank (pace 1.00 -> 1.08) so it never slides wide
  slipGrip: 28, // 1/s: arcade tyre grip aligns velocity to the nose while preserving speed through apexes
  recoverNodeSpeed: 28, // m/s cap while routing via a forward road node toward the intercept
};
const FANS = [0, 0.2, -0.2, 0.42, -0.42, 0.68, -0.68, 0.98, -0.98, 1.35, -1.35]; // rad either side of its line
const BODY = 1.35; // m: the half-width it keeps clear on a whisker
const RUN = 1.7; // m: … and on a clear run it'll commit to (room for the body to swing through a corner)
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const _sp = {}; // (scratch sample point for route spline lookups)

export class Pilot {
  constructor({ traffic, city, map, tuning = null }) {
    Object.assign(this, { traffic, city, map });
    this.tune = { ...TUNING, ...(tuning ?? {}) }; // (a mode may retune its drivers)
    this.world = city.world;
    this.res = {};
    this.obs = [];
    this.v = {};
    this.roadblocks = []; // active police roadblocks (race-police.js sets this; gaps are breakable sawhorses)
    this._solidFilter = (it) => !(it?.tag?.isBreakable); // breakable sawhorses/cones never count as solid walls
    const decks = city.decks;
    // the streets only the rails take: bridges over the river, raised roads, trenches
    this.rails = new Set();
    for (const e of map.edges) if (e.bridge || decks?.byEdge?.get(e)) this.rails.add(e);
    for (const b of map.bridges ?? []) if (map.edges[b.edge]) this.rails.add(map.edges[b.edge]);
    // junctions up on a deck or down in a trench: free driving can't get to them
    const offGrade = new Uint8Array(map.nodes.length);
    for (const d of decks?.list ?? []) {
      if (!d.edge) continue; // (a footbridge, not a street: roads.js addPath)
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
   * `spline(x, z, ahead)` — a point `ahead` m along its ideal line, which it bends onto as far as `lineBias`;
   * `route` — a pre-baked racing spline `{ line, turnEnd, speedAt(s), ... }` to follow autonomously;
   * `pace` — target-speed multiplier (rivals: 0.90–1.00× by difficulty tier, police use null).
   */
  attach(car, target, { wantFree = null, swerve = 0, style = null, spline = null, route = null, pace = 1, laneHome = 0, laneStart = laneHome } = {}) {
    car.style = style ?? car.style ?? null;
    car.ai = {
      pilot: this, target, wantFree, swerve, style: car.style, spline, lineBias: car.style?.line ?? 0, lineBase: car.style?.line ?? 0,
      route: route ?? null, pace: pace ?? 1, routeSpeed: null, axBase: car.pos.x, azBase: car.pos.z, nx: 0, nz: 1,
      avoidT: 0, laneOff: 0, laneWant: laneHome ?? 0, laneHome: laneHome ?? 0, laneStart: laneStart ?? 0, followCap: null, threats: 0, sideThreats: 0, routeRoll: 0, offRouteT: 0,
      trafficRelief: 0, bypass: 0, wideOff: 0, cornerKey: null, splS: null, splLeg: null,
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
        if (edge.closed || edge.lifting) continue; // (a river bridge that's lifting: no way over)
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
    // Bridge decks carry the street over the river / riverwalk at grade: clear the deck corridor again so
    // the wet raster does not wall off a bridge (route racers cross N Michigan Ave to reach Wrigley).
    for (const b of this.map.bridges ?? []) {
      const pts = b.pts;
      if (!pts || pts.length < 2) continue;
      const r = (b.w ?? 10) / 2 + 1.5;
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
        const z0 = Math.max(0, Math.floor((Math.min(az, bz) - r - minZ) / CELL));
        const z1 = Math.min(H - 1, Math.floor((Math.max(az, bz) + r - minZ) / CELL));
        const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - r - minX) / CELL));
        const x1 = Math.min(W - 1, Math.floor((Math.max(ax, bx) + r - minX) / CELL));
        for (let cz = z0; cz <= z1; cz++) {
          const z = minZ + (cz + 0.5) * CELL;
          for (let cx = x0; cx <= x1; cx++) {
            const x = minX + (cx + 0.5) * CELL;
            const t = clamp01(((x - ax) * dx + (z - az) * dz) / L2);
            if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= r) R[cz * W + cx] = 0;
          }
        }
      }
    }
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

  /** True when (x, z) touches water, blocked ground, or a solid collider (breakable sawhorses are ignored). */
  solid(x, z, r) {
    if (this.wet(x, z)) return true;
    return this.world.resolveCircle(x, z, r, this.res, this._solidFilter).hit;
  }

  /** A clear run from a to b for a car: nothing solid (a building, a pole, a bench), no water, no low ramp. */
  clearLine(ax, az, bx, bz, r = RUN) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2.5);
    for (let i = 1; i < n; i++) {
      const t = i / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      if (this.solid(x, z, r)) return false;
    }
    return true;
  }

  /** The straight-corridor run containing arc length `s` (including its steering approach), or null. */
  straightAt(R, s) {
    for (const seg of R.straights ?? []) if (s >= seg.s0 - ROUTE.straightLead && s <= seg.s1) return seg;
    return null;
  }

  /** Maximum lateral lane offset that keeps a racer inside the straight street's width. */
  corridorLane(seg) {
    return Math.max(1.1, Math.min(ROUTE.maxLaneOff, (seg?.halfWidth ?? 5.6) - ROUTE.straightMargin));
  }

  /** Local street half-width on the route at arc length `s`, or null when no width profile exists. */
  corridorHalfAt(R, s) {
    const W = R?.widths;
    if (!W || !W.length) return null;
    if (s <= W[0].s) return W[0].half;
    const last = W[W.length - 1];
    if (s >= last.s) return last.half;
    let lo = 0, hi = W.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (W[mid].s <= s) lo = mid; else hi = mid;
    }
    const ha = W[lo].half, hb = W[hi].half;
    if (ha == null) return hb;
    if (hb == null) return ha;
    return Math.min(ha, hb);
  }

  /** Widest safe lane offset at route arc length `s`: straight-corridor width or local road width. */
  maxLaneAt(R, s, straight) {
    const half = this.corridorHalfAt(R, s);
    let off = straight ? this.corridorLane(straight) : ROUTE.maxLaneOff;
    if (half != null) off = Math.min(off, this.corridorLane({ halfWidth: half }));
    return off;
  }

  /** Nearest arc length on a spline leg to (x, z): coarse scan then half-metre refinement. */
  splineNearest(L, x, z, lo, hi, step = 5) {
    let bd = Infinity, best = lo;
    for (let q = lo; q <= hi; q += step) {
      L.sample(q, _sp);
      const d = (_sp.x - x) ** 2 + (_sp.z - z) ** 2;
      if (d < bd) { bd = d; best = q; }
    }
    L.sample(hi, _sp);
    let d = (_sp.x - x) ** 2 + (_sp.z - z) ** 2;
    if (d < bd) { bd = d; best = hi; }
    const a0 = Math.max(lo, best - step), a1 = Math.min(hi, best + step);
    for (let q = a0; q <= a1; q += 0.5) {
      L.sample(q, _sp);
      const dd = (_sp.x - x) ** 2 + (_sp.z - z) ** 2;
      if (dd < bd) { bd = dd; best = q; }
    }
    return { s: best, d: Math.sqrt(bd) };
  }

  /**
   * The shortest forward road junction toward a recovery intercept. Used only when a building or solid
   * wall blocks the direct line back to the spline: the car follows a road node ahead rather than circling
   * backward to the old waypoint it left from.
   */
  forwardNodeToward(x, z, tx, tz, tanX, tanZ) {
    let target = null, td = Infinity;
    for (const n of this.map.nodes) {
      if (!this.traffic.outAll[n.id]?.length) continue;
      const d = Math.hypot(n.x - tx, n.z - tz);
      if (d < td) { td = d; target = n; }
    }
    if (!target) return null;
    const cache = this._nodeGoals ?? (this._nodeGoals = new Map());
    let dist = cache.get(target.id);
    if (!dist) {
      dist = this.distancesTo(target.id);
      cache.set(target.id, dist);
      if (cache.size > 24) cache.delete(cache.keys().next().value);
    }
    let best = null, bs = Infinity, fb = null, fbs = Infinity;
    for (const n of this.map.nodes) {
      if (!this.traffic.outAll[n.id]?.length) continue;
      const dx = n.x - x, dz = n.z - z, d = Math.hypot(dx, dz);
      if (d > 180) continue;
      const along = dx * tanX + dz * tanZ;
      if (along < -1) continue; // strictly forward of the car on the route: never circle backward
      const clear = d <= 115 ? this.clearLine(x, z, n.x, n.z, 1.4) : false;
      const rd = dist[n.id];
      if (d <= 115 && rd != null && Number.isFinite(rd)) {
        const score = d + rd + (clear ? 0 : 90);
        if (score < bs) { bs = score; best = n; }
      }
      // Defensive fallback when no reachable route node is in range: still pick a forward junction, preferring
      // a clear line and one near the intercept, rather than ever aiming through a wall or behind the car.
      const fScore = d + (clear ? 0 : 60) + Math.hypot(n.x - tx, n.z - tz) * 0.25;
      if (fScore < fbs) { fbs = fScore; fb = n; }
    }
    return best ?? fb;
  }

  // --- the route -----------------------------------------------------------------------------------------
  /** The quickest street on from junction `id` toward the goal of distance map `dist` (either way down a one-way). */
  bestOut(id, dist) {
    let best = null, bc = Infinity;
    for (const o of this.traffic.outAll[id] ?? []) {
      if (o.edge.closed || o.edge.lifting || dist[o.to] == null) continue;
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
    if (ai.route) { this.routeNavigate(car, ai, k); return; }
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

  // --- rival racers: autonomous pre-baked spline following + lateral lane-offset avoidance --------------
  /**
   * Where a route racer steers: a smooth lookahead point along the pre-approved baked Out-and-Back spline,
   * plus its current lateral lane offset. No shortest-path navigator and no corner-speed throttle: the baked
   * speed profile (targetSpeed/brake metadata) sets the target pace and the car's own physics does the rest.
   */
  routeNavigate(car, ai, k) {
    const x = k.x, z = k.z, v = Math.hypot(k.vx, k.vz), R = ai.route, L = R.line;
    // wedged / going nowhere for a long time: back onto the lanes for a moment to get moving again
    const an = ai.anchor ?? (ai.anchor = { x, z, t: 0 });
    an.t += ROUTE.navT;
    if (Math.hypot(x - an.x, z - an.z) > STALL_D || car.finished || car.hold || (car.cruise ?? 0) < 6) Object.assign(an, { x, z, t: 0 });
    else if (an.t > STALL_T) {
      Object.assign(an, { x, z, t: 0 });
      this.toRail(car, k, 8);
      if (!car.knock) return;
    }
    ai.cornerA = 0; ai.cornerD = 99; ai.direct = true;
    const leg = Math.min(car.leg ?? 0, 1);
    const lo = leg >= 1 && R.turnEnd != null ? Math.max(0, R.turnEnd - 2) : 0;
    const hi = leg >= 1 ? L.length : Math.min(L.length, R.turnEnd ?? L.length);
    let s = ai.splS;
    let coarse = s == null || s < lo - 10 || s > hi + 10;
    if (!coarse) {
      L.sample(s, _sp);
      if ((_sp.x - x) ** 2 + (_sp.z - z) ** 2 > 26 * 26) coarse = true; // knocked far off the line: re-find progress
    }
    if (coarse) {
      let bd = Infinity;
      s = lo;
      for (let q = lo; q <= hi; q += 8) {
        L.sample(q, _sp);
        const d = (_sp.x - x) ** 2 + (_sp.z - z) ** 2;
        if (d < bd) { bd = d; s = q; }
      }
      // Always test the leg boundary itself: a 2.5 m scan grid can otherwise stop just short of
      // `turnEnd` and never trip the outbound -> return leg flip.
      L.sample(hi, _sp);
      if ((_sp.x - x) ** 2 + (_sp.z - z) ** 2 < bd) s = hi;
      ai.splS = s;
    } else {
      // Progress only over a short forward window (like the baker): a wide window would let a car that
      // cuts inside a corner snap its arc position 15 m ahead, aim off the exit and swing wide.
      let bd = Infinity, best = s;
      const a0 = Math.max(lo, s - 4), a1 = Math.min(hi, s + Math.max(10, v * 0.1 + 6));
      for (let q = a0; q <= a1; q += 2) {
        L.sample(q, _sp);
        const d = (_sp.x - x) ** 2 + (_sp.z - z) ** 2;
        if (d < bd) { bd = d; best = q; }
      }
      for (let q = Math.max(a0, best - 2); q <= Math.min(a1, best + 2); q += 0.5) {
        L.sample(q, _sp);
        const d = (_sp.x - x) ** 2 + (_sp.z - z) ** 2;
        if (d < bd) { bd = d; best = q; }
      }
      L.sample(a1, _sp); // (include the boundary: lets progress reach `turnEnd` / the finish exactly)
      if ((_sp.x - x) ** 2 + (_sp.z - z) ** 2 < bd) best = a1;
      s = Math.max(ai.splS - 4, best); // progress never snaps far back on a nudge
      ai.splS = s;
    }
    L.sample(s, _sp);
    let off = Math.hypot(_sp.x - x, _sp.z - z);
    // Knocked clearly off the line: discard the old progress index and use the true nearest point on the
    // spline to this car's current position, then advance forward for a diagonal intercept.
    if (off > ROUTE.recoverOff || (ai.recoverMode && off > ROUTE.recoverExit)) {
      const near = this.splineNearest(L, x, z, lo, hi, 4);
      s = near.s;
      off = near.d;
      ai.splS = s;
      L.sample(s, _sp);
    }
    const straight = this.straightAt(R, s);
    ai.straight = straight;
    const maxLane = this.maxLaneAt(R, s, straight);
    ai.laneWant = Math.max(-maxLane, Math.min(maxLane, ai.laneWant));
    const wantRecover = off > ROUTE.recoverOff || (ai.recoverMode && off > ROUTE.recoverExit);
    if (wantRecover) {
      const adv = ROUTE.interceptMin + (ROUTE.interceptMax - ROUTE.interceptMin) * clamp01((off - ROUTE.recoverOff) / 14);
      let targetS = Math.min(hi, s + adv);
      // Keep the intercept at least 15 m past any active roadblock ahead of the nearest spline point.
      for (const b of this.roadblocks ?? []) {
        const gx = b.gapCenter?.x ?? b.x, gz = b.gapCenter?.z ?? b.z;
        if (Math.hypot(gx - x, gz - z) > 120) continue;
        const bp = this.splineNearest(L, gx, gz, lo, hi, 5);
        if (bp.s >= s - 4 && bp.s <= targetS + 10) targetS = Math.min(hi, Math.max(targetS, bp.s + ROUTE.interceptPastBlock));
      }
      // On a straight corridor, keep the recovery intercept inside the corridor and NEVER fall back to
      // the road-graph detour through forwardNodeToward (it can snap the car onto a perpendicular street).
      if (straight) targetS = Math.min(targetS, Math.max(s + 8, Math.min(hi, straight.s1)));
      L.sample(targetS, _sp);
      let tx = _sp.x, tz = _sp.z;
      let clear = this.clearLine(x, z, tx, tz, 1.4);
      if (straight && !clear) {
        // Find the nearest clear point on the corridor; never route through the road graph here.
        for (const ds of [10, 16, 24, 32, 40, 6, 0, -8]) {
          const q = Math.max(0, Math.min(hi, s + ds));
          L.sample(q, _sp);
          if (this.clearLine(x, z, _sp.x, _sp.z, 1.4)) { targetS = q; tx = _sp.x; tz = _sp.z; clear = true; break; }
        }
        if (!clear) { L.sample(s, _sp); tx = _sp.x; tz = _sp.z; targetS = s; }
      }
      ai.recoverMode = true; ai.recoverS = targetS; ai.recoverX = tx; ai.recoverZ = tz;
      ai.followCap = null;
      if (clear) {
        // Direct diagonal intercept to the forward corridor line at full throttle (no road-graph detour).
        ai.recoverDirect = true; ai.recoverBlocked = false; ai.recoverNode = null;
        ai.directAim = true; ai.fullThrottle = true; ai.blast = false;
        ai.ax = tx; ai.az = tz; ai.axBase = null; ai.routeSpeed = car.cruise ?? 42;
        return;
      }
      if (straight) {
        // Blocked on a straight corridor: no road-graph detour and no full-throttle wall pin. Ease back
        // toward the nearest corridor point with wall-aware whiskers steering at reduced speed.
        ai.recoverDirect = false; ai.recoverBlocked = true; ai.recoverNode = null;
        ai.directAim = false; ai.fullThrottle = false; ai.blast = false;
        ai.ax = tx; ai.az = tz; ai.axBase = null; ai.routeSpeed = Math.min(car.cruise ?? 42, ROUTE.recoverNodeSpeed);
        return;
      }
      // Building / solid wall in the way (off a straight corridor): take the shortest forward road node.
      const node = this.forwardNodeToward(x, z, tx, tz, _sp.dx, _sp.dz);
      ai.recoverDirect = false; ai.recoverBlocked = true; ai.recoverNode = node ? node.id : null;
      ai.directAim = false; ai.fullThrottle = false; ai.blast = false;
      ai.ax = node ? node.x : tx; ai.az = node ? node.z : tz;
      ai.axBase = null; ai.routeSpeed = Math.min(car.cruise ?? 42, ROUTE.recoverNodeSpeed);
      return;
    }
    ai.recoverMode = false; ai.recoverDirect = false; ai.recoverBlocked = false; ai.recoverNode = null;
    // Roadblock smash-through: within 50 m of an active roadblock, line up on the sawhorse gap centre
    // and hold full throttle straight through it.
    for (const b of this.roadblocks ?? []) {
      const gx = b.gapCenter?.x ?? b.x, gz = b.gapCenter?.z ?? b.z;
      const dx = gx - x, dz = gz - z, d = Math.hypot(dx, dz);
      if (d > ROUTE.roadblockDist) continue;
      if (dx * _sp.dx + dz * _sp.dz < -4) continue; // already passed it
      // Only blast once the car is on the block's straight: a roadblock on a shared out-and-back street
      // can be within 50 m while the car is still turning onto that street, and aiming straight at the
      // gap from the turn cuts the corner off the route line. Wait until the spline tangent agrees with
      // the street and the block is actually ahead on this leg of the Course spline.
      if (b.ux != null && b.uz != null && Math.abs(_sp.dx * b.ux + _sp.dz * b.uz) < 0.9) continue;
      const bp = this.splineNearest(L, gx, gz, lo, hi, 5);
      if (bp.s < s - 4 || bp.s > Math.min(hi, s + ROUTE.roadblockDist + 12)) continue;
      ai.blast = true; ai.blastBlock = b; ai.directAim = true; ai.fullThrottle = true; ai.followCap = null;
      ai.ax = gx; ai.az = gz; ai.axBase = null; ai.routeSpeed = car.cruise ?? 42;
      return;
    }
    ai.blast = false; ai.directAim = false; ai.fullThrottle = false; ai.recoverNode = null;
    // Multi-segment curvature look-ahead: stay at 100% throttle whenever cumulative turn over the next
    // 90 m stays under 18°, and brake only for genuine corners (> 40° cumulative turn) using late-braking
    // thresholds. Dynamic hazards still cap via followCap below.
    ai.routeSpeed = this.routeSpeedPlan(car, ai, s, hi);
    // dynamic lateral lane-offset avoidance (looks ahead for slower cars, traffic, wrecks and active events)
    if ((ai.avoidT -= ROUTE.navT) <= 0) {
      ai.avoidT = 0.08;
      this.routeAvoid(car, ai, k, s, v);
    }
    // Through the turnaround, ease the line sideways off any pole/kerb collider sitting on the loop
    // (the baker cannot know runtime streetlight poles), using a generous body margin so it clears.
    if (R.outEnd != null && s >= R.outEnd - ROUTE.turnHold && s <= R.turnEnd) {
      const q = this._qT ?? (this._qT = {});
      let pick = null;
      // Fine 1.5 m steps so a thin pole collider cannot slip between samples; prefer a solid 1.6 m shift
      // inside/outside if the centre line is obstructed, with a generous 2.0 m body margin.
      for (const cand of [0, 1.6, -1.6, 0.9, -0.9, 2.4, -2.4]) {
        let ok = true;
        for (let d = 0; d <= 24 && ok; d += 1.5) {
          L.sample(Math.min(L.length, s + d), q);
          if (this.solid(q.x - q.dz * cand, q.z + q.dx * cand, 2.0)) ok = false;
        }
        if (ok) { pick = cand; break; }
      }
      if (pick != null) ai.laneWant = pick;
    }
    ai.laneWant = Math.max(-maxLane, Math.min(maxLane, ai.laneWant));
    // smooth lookahead point along the spline; lateral offset is applied every frame in drive().
    // On the straight itself the lookahead is shorter so lateral tracking stays tight to the road;
    // through the lead-in corner keep the normal lookahead so the car turns in early enough.
    const look = straight && s >= straight.s0
      ? Math.max(ROUTE.straightLookMin, Math.min(ROUTE.straightLookMax, ROUTE.straightLookBase + v * ROUTE.straightLookSpeed))
      : Math.max(ROUTE.lookMin, Math.min(ROUTE.lookMax, ROUTE.lookBase + v * ROUTE.lookSpeed));
    const targetS = s + look;
    if (targetS <= L.length) L.sample(targetS, _sp);
    else {
      L.sample(L.length, _sp);
      const extra = targetS - L.length;
      _sp.x += _sp.dx * extra; _sp.z += _sp.dz * extra;
    }
    ai.axBase = _sp.x; ai.azBase = _sp.z; ai.nx = -_sp.dz; ai.nz = _sp.dx;
    ai.ax = ai.axBase + ai.nx * ai.laneOff;
    ai.az = ai.azBase + ai.nz * ai.laneOff;
  }

  /**
   * Speed/braking planner for route racers from cumulative curvature over the next 75–100 m of spline.
   * Straightaways and sub-40° bends get the car's full straight-line speed (zero false braking from
   * intersection node seams); genuine corners get a late-braking envelope into the baked corner speed.
   */
  routeSpeedPlan(car, ai, s, hi) {
    const R = ai.route, L = R.line, pace = Math.max(0.1, ai.pace ?? 1);
    const stockTop = (car.cruise ?? 20) / pace; // tuner-class base top speed (44 m/s)
    const end = Math.min(hi, s + ROUTE.curvLook);
    if (end - s < ROUTE.curvStep) { ai.curvDeg = 0; ai.openStraight = true; return stockTop; }
    const p0 = this._planP0 ?? (this._planP0 = {});
    const p1 = this._planP1 ?? (this._planP1 = {});
    const p2 = this._planP2 ?? (this._planP2 = {});
    L.sample(s, p0);
    let prevH = Math.atan2(p0.dx, p0.dz), cum = 0;
    const k = pace * ROUTE.paceMul;
    const decel = ((car.brakeRate ?? 28) * ROUTE.routeBrake * ROUTE.planDecel) / (k * k);
    const inLoop = R.outEnd != null && s >= R.outEnd - ROUTE.turnHold && s <= R.turnEnd;
    let env = stockTop, cornerSeen = inLoop;
    for (let d = 0; d <= end - s + 0.01; d += ROUTE.curvStep) {
      const q = s + d;
      if (d > 0) {
        L.sample(q, p1);
        const h = Math.atan2(p1.dx, p1.dz);
        cum += Math.abs(wrap(h - prevH));
        prevH = h;
        if ((cum * 180) / Math.PI >= ROUTE.cornerTurnDeg) cornerSeen = true;
      }
      // Corner zone from local ±10 m turn: a single node seam cannot trigger braking. The d=0
      // sample enforces the corner speed limit at the car's current arc position too.
      L.sample(Math.max(0, q - 10), p0);
      L.sample(Math.min(L.length, q + 10), p2);
      const local = (Math.abs(wrap(Math.atan2(p2.dx, p2.dz) - Math.atan2(p0.dx, p0.dz))) * 180) / Math.PI;
      if (local < ROUTE.cornerZoneDeg) continue;
      if (local >= ROUTE.cornerSeenDeg) cornerSeen = true;
      const vt = typeof R.speedAt === 'function' ? R.speedAt(q) : stockTop;
      const req = Math.sqrt(vt * vt + 2 * decel * Math.max(0, d - ROUTE.lateBrakeMargin));
      if (req < env) env = req;
    }
    ai.curvDeg = (cum * 180) / Math.PI;
    if (ai.curvDeg < ROUTE.straightFullThrottleDeg || !cornerSeen) { ai.openStraight = true; return stockTop; }
    ai.openStraight = false;
    return Math.min(stockTop, env);
  }

  /** Smoothly apply the lane offset to the current lookahead aim (called every frame for route racers). */
  routeApplyOffset(ai, dt) {
    const d = ai.laneWant - ai.laneOff;
    const tol = ai.straight && !ai.recoverMode ? ROUTE.straightLaneTol : 0;
    if (Math.abs(d) > tol) {
      const move = d > 0 ? d - tol : d + tol;
      const maxMove = ROUTE.laneRate * dt;
      ai.laneOff += Math.max(-maxMove, Math.min(maxMove, move));
    }
    if (ai.axBase != null) {
      ai.ax = ai.axBase + ai.nx * ai.laneOff;
      ai.az = ai.azBase + ai.nz * ai.laneOff;
    }
  }

  /**
   * Pick a lateral offset that passes slower cars, civilian traffic, player wrecks/spins and active city
   * events cleanly at speed: obstacles on the baked line are projected onto the spline ahead; candidate
   * lanes are tested for room (static walls and moving cars) and the car eases across without stamping on
   * the brakes. Only when every lane is blocked does it follow at a soft closing speed.
   */
  routeAvoid(car, ai, k, s0, v) {
    const R = ai.route, L = R.line, T = this.traffic;
    const aheadMax = Math.max(ROUTE.avoidMin, Math.min(ROUTE.avoidMax, ROUTE.avoidAhead + v * ROUTE.avoidSpeed));
    const obs = this._routeObs ?? (this._routeObs = []);
    obs.length = 0;
    const vel = this.v;
    for (const o of T.cars) {
      // Roadblocks are handled by the gap-blast logic in routeNavigate: stay on the clean line and let it
      // line up on the sawhorse gap, instead of steering round the block early (which runs wide at corners).
      if (o === car || o.roadblock || o.noAvoid || !(o.path || o.parked)) continue;
      if (Math.abs((o.elev ?? 0) - (car.elev ?? 0)) > 2) continue;
      T.velocityOf(o, vel);
      const hw = o.halfW ?? (o.model?.width ?? 2.2) / 2;
      obs.push({ x: o.pos.x, z: o.pos.z, vx: vel.x, vz: vel.z, half: o.half ?? 2.2, halfW: hw, fixed: !!(o.parked || o.kerb), kind: o.parked ? 'parked' : 'car', racer: !!o.racer, want: o.ai?.laneWant, off: o.ai?.laneOff });
    }
    const P = T.player;
    if (P && P !== car && Math.abs((P.elev ?? 0) - (car.elev ?? 0)) < 2) {
      obs.push({ x: P.pos.x, z: P.pos.z, vx: P.vel.x, vz: P.vel.y, half: P.half ?? 2.2, halfW: (P.model?.width ?? 2.0) / 2, fixed: false, kind: 'player', racer: false });
    }
    for (const ob of T.obstacles ?? []) {
      if (ob.isBreakable || ob.tag?.isBreakable) continue; // ignore breakable sawhorses / cones
      obs.push({ x: ob.x, z: ob.z, vx: 0, vz: 0, half: ob.hd ?? 2, halfW: ob.hw ?? 2, fixed: true, kind: 'barrier', racer: false });
    }
    const threats = this._routeThreats ?? (this._routeThreats = []);
    threats.length = 0;
    const sideThreats = this._routeSide ?? (this._routeSide = []);
    sideThreats.length = 0;
    const samp = this._rSample ?? (this._rSample = {});
    for (const o of obs) {
      const dx = o.x - k.x, dz = o.z - k.z;
      if (dx * dx + dz * dz > (aheadMax + 20) ** 2) continue;
      let hit = null;
      for (let q = 0; q <= aheadMax; q += 5) {
        const ss = Math.min(L.length, s0 + q);
        L.sample(ss, samp);
        const rx = o.x - samp.x, rz = o.z - samp.z;
        const along = rx * samp.dx + rz * samp.dz;
        const lat = rx * -samp.dz + rz * samp.dx; // + = right of travel
        if (along > -8 && along < 8 && Math.abs(lat) < 9) {
          const sObs = Math.min(L.length, Math.max(0, ss + along));
          const gap = sObs - s0 - (car.half ?? 2.2) - o.half;
          const alongV = o.vx * samp.dx + o.vz * samp.dz;
          hit = { gap, lat, alongV, closing: v - alongV, halfW: o.halfW, fixed: o.fixed, racer: o.racer, player: o.kind === 'player', want: o.want, off: o.off };
          break;
        }
      }
      if (!hit) continue;
      // Side-by-side rivals (and the player) are kept clear even when alongside or just behind: this is
      // what stops the pack converging on the same racing line and trading paint off the grid.
      if ((hit.racer || hit.player) && hit.gap > -5 && hit.gap < 4 && Math.abs(hit.lat) < 7) sideThreats.push(hit);
      if (hit.gap < -1.5 || hit.gap > aheadMax) continue;
      // ignore a faster car pulling away; keep slower / stopped / parked cars and wrecks
      if (!hit.fixed && !(Math.abs(hit.alongV) < 4) && hit.closing < -2 && hit.gap > hit.closing * 1.5 + 6) continue;
      if (!hit.fixed && hit.alongV >= v - 1 && hit.gap > 10) continue;
      threats.push(hit);
    }
    ai.threats = threats.length;
    ai.sideThreats = sideThreats.length;
    const myHalfW = (car.model?.width ?? 2.2) / 2;
    L.sample(Math.min(L.length, s0), samp);
    const selfLat = (k.x - samp.x) * -samp.dz + (k.z - samp.z) * samp.dx; // (actual lateral position, not the aim)
    const needGap = (t) => myHalfW + t.halfW + 1.45; // (clear side-by-side margin: no paint trading)
    const inLane = (cand, t) => Math.abs(cand - t.lat) < needGap(t);
    const straight = this.straightAt(R, s0) ?? ai.straight;
    // Limit lateral offset away from straights and through the turnaround so avoidance can never
    // chase a wide lane around a tight bend and pin the car against the kerb.
    const turnZone = R.outEnd != null && s0 >= R.outEnd - ROUTE.turnHold && s0 <= R.turnEnd;
    // Off a long straight the pass still has to be able to reach the next lane across (roads are usually 10–14 m
    // wide): keep the offset inside the road's own half-width, only limiting it through the tight turnaround.
    const maxOff = Math.min(this.maxLaneAt(R, s0, straight), turnZone ? 1.8 : ROUTE.maxLaneOff);
    const offsetClear = (cand) => {
      const q = this._qA ?? (this._qA = {});
      // Fine 1.5 m steps and a generous body margin so thin streetlight poles on the baked line
      // cannot slip between samples and clip a racer at speed.
      for (let d = 2; d <= Math.min(aheadMax, 48); d += 1.5) {
        L.sample(Math.min(L.length, s0 + d), q);
        const nx = -q.dz, nz = q.dx;
        const px = q.x + nx * cand, pz = q.z + nz * cand;
        if (this.solid(px, pz, 1.2)) return false;
      }
      return true;
    };
    const home = Math.max(-maxOff, Math.min(maxOff, ai.laneHome ?? 0));
    const defaultLane = () => {
      if (offsetClear(home)) return home;
      const fallback = [0, 1.4, -1.4, 2.7, -2.7, 3.8, -3.8, 4.4, -4.4, maxOff, -maxOff];
      for (const raw of fallback) {
        const cand = Math.max(-maxOff, Math.min(maxOff, raw));
        if (offsetClear(cand)) return cand;
      }
      return home; // nothing clear: stay on the validated baked line, never chase a wall
    };
    if (!threats.length && !sideThreats.length) {
      ai.followCap = null;
      ai.laneWant = defaultLane();
      return;
    }
    // Keep close nose-to-tail cars in `near` (candidate blocking skips gap < 1.5) so the boxed-in fallback
    // can still match their speed and brake instead of leaving followCap empty and rear-ending them.
    const near = threats.filter((t) => t.gap > -1.5 && (t.fixed || t.gap < 40 || t.closing > 0.5));
    const side = sideThreats.filter((t) => t.gap > -5 && t.gap < 4);
    if (!near.length && !side.length) {
      ai.followCap = null;
      ai.laneWant = defaultLane();
      return;
    }
    const followLim = (t) => {
      const base = Math.max(4, t.alongV), gap = Math.max(0, t.gap);
      return gap < 5 ? Math.max(0, base - (5 - gap) * 2) : base + Math.sqrt(2 * 6 * (gap - 5));
    };
    // Safety net against rear-ending or clipping while changing lanes: brake for any car close ahead in the
    // car's actual lane corridor, even when a lane-change candidate is open (the body can lag the aim).
    let safety = null;
    for (const t of threats) {
      if (t.gap < -1.5 || t.gap > 14) continue;
      if (Math.abs(selfLat - t.lat) > myHalfW + t.halfW + 1.0) continue;
      if (!t.fixed && t.alongV >= v - 0.5 && t.gap > 6) continue;
      const lim = followLim(t);
      safety = safety == null ? lim : Math.min(safety, lim);
    }
    // Hold a lane (grid launch lane, or the baked line through the tight turnaround) and follow the car
    // ahead when it is moving. Only a stopped or crawling obstacle in the lane triggers a lane change,
    // so the pack launches cleanly instead of all diving across the road for the same line at GO.
    const holdLane = (lan) => {
      lan = Math.max(-maxOff, Math.min(maxOff, lan));
      const own = near.filter((t) => t.gap > -1.5 && t.gap < 14 && Math.abs(selfLat - t.lat) < myHalfW + t.halfW + 0.4);
      const hazard = own.some((t) => t.fixed || Math.abs(t.alongV) < 4);
      if (hazard) return false;
      ai.laneWant = offsetClear(lan) ? lan : defaultLane();
      let cap = safety;
      for (const t of own) {
        const lim = followLim(t);
        cap = cap == null ? lim : Math.min(cap, lim);
      }
      ai.followCap = cap;
      return true;
    };
    if (s0 < ROUTE.launchHold && holdLane(ai.laneStart ?? home)) return;
    if (R.outEnd != null && s0 >= R.outEnd - ROUTE.turnHold && s0 <= R.turnEnd && holdLane(0)) return;
    const cands = [0, 2.7, -2.7, 3.8, -3.8, 1.4, -1.4, 4.4, -4.4, maxOff, -maxOff];
    let bestOff = null, bestScore = Infinity;
    for (const raw of cands) {
      const cand = Math.max(-maxOff, Math.min(maxOff, raw));
      let blocked = false;
      for (const t of near) {
        if (t.gap < 1.5) continue; // already alongside: don't twitch a pass
        if (inLane(cand, t)) { blocked = true; break; }
      }
      if (!blocked) for (const t of side) {
        if (inLane(cand, t)) { blocked = true; break; }
        // Do not pick the same lane another nearby rival is already moving into: the pack splits into
        // separate lanes instead of all diving for one line.
        if (t.racer && t.want != null && Math.abs(cand - t.want) < needGap(t) * 0.9) { blocked = true; break; }
      }
      if (blocked || !offsetClear(cand)) continue;
      const score = Math.abs(cand - ai.laneOff) + Math.abs(cand - home) * 0.45 + Math.abs(cand) * 0.05;
      if (score < bestScore) { bestScore = score; bestOff = cand; }
    }
    if (bestOff != null) {
      ai.laneWant = bestOff;
      ai.followCap = safety;
    } else {
      // boxed in: keep the lane and ease to a soft follow speed behind the blocking car (never a slam)
      let cap = safety;
      for (const t of near) {
        if (Math.abs(selfLat - t.lat) > myHalfW + t.halfW + 0.8) continue;
        const lim = followLim(t);
        cap = cap == null ? lim : Math.min(cap, lim);
      }
      ai.followCap = cap;
      ai.laneWant = Math.max(-maxOff, Math.min(maxOff, ai.laneOff));
    }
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
    const toAim = Math.hypot(ai.ax - x, ai.az - z), directWant = Math.atan2(ai.ax - x, ai.az - z);
    if (ai.directAim) {
      // Direct recovery intercept or roadblock gap centre: steer straight at it at full throttle.
      ai.head = directWant; ai.clear = 99; ai.nose = 99;
      return;
    }
    const want = directWant + (ai.swerveOff ? Math.atan2(ai.swerveOff, Math.max(15, toAim)) : 0);
    const R = Math.min(60, Math.max(14, 10 + v * 1.1)), need = Math.min(R, toAim + 3);
    const obs = this.obs;
    obs.length = 0;
    for (const o of T.cars) {
      if (o === car || o.noAvoid || !(o.path || o.parked) || Math.abs((o.elev ?? 0) - elev) > 2) continue;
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
    const turnZone = !!ai.route && !ai.recoverMode && ai.splS != null && ai.route.outEnd != null && ai.splS >= ai.route.outEnd - ROUTE.turnHold && ai.splS <= ai.route.turnEnd;
    const corridorLock = !!ai.straight && !ai.recoverMode;
    if (turnZone || corridorLock) {
      // Inside the tight turnaround or on a straight corridor, follow the baked line directly (pure
      // pursuit). Do not fan the whiskers off the road: that cross-street capture bleed made rivals peel
      // off a straight sprint. Lane-offset avoidance handles traffic/poles inside the same street width.
      ai.head = want;
      ai.clear = this.ray(x, z, want, need, v, 0, true);
      ai.nose = this.ray(x, z, k.yaw, Math.min(R, 30), v, 0, true);
      return;
    }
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
  ray(x, z, th, R, v, pad = 0, noWalls = false, body = BODY) {
    const dx = Math.sin(th), dz = Math.cos(th);
    const gap = 3 - Math.min(2, pad); // m short of the car ahead: closer for a driver willing to lean on it
    let lim = R;
    for (const o of this.obs) { // a car, where it will be by the time we're there
      const t = Math.min(1.5, Math.hypot(o.x, o.z) / Math.max(6, v)), px = o.x + o.vx * t, pz = o.z + o.vz * t;
      const along = px * dx + pz * dz;
      if (along < -1 || along > lim + 3 || Math.abs(px * dz - pz * dx) > o.r) continue;
      lim = Math.min(lim, Math.max(0, along - gap));
    }
    if (noWalls) return lim;
    for (let s = 2.5; s <= lim; s += 2.5) {
      const px = x + dx * s, pz = z + dz * s;
      if (this.solid(px, pz, body)) return s - 2.5;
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
    const routeAI = !!ai.route;
    if ((ai.navT -= dt) <= 0) {
      ai.navT = routeAI ? ROUTE.navT : NAV_T;
      this.navigate(car, ai, k);
      if (!car.knock) return; // (onto the rails)
    }
    if (routeAI && ai.axBase != null) this.routeApplyOffset(ai, dt);
    if (routeAI || (ai.lookT -= dt) <= 0 || ai.head == null) { ai.lookT = LOOK_T; this.look(car, ai, k); }
    const fx = Math.sin(k.yaw), fz = Math.cos(k.yaw), rx = -fz, rz = fx;
    let vF = k.vx * fx + k.vz * fz, vL = k.vx * rx + k.vz * rz;
    if (k.stun > 0) { // a big hit: a moment sliding before it gathers itself
      k.stun -= dt;
      const sp = Math.hypot(k.vx, k.vz), dec = Math.min(sp, 7.4 * dt);
      if (sp > 1e-4) { k.vx -= (k.vx / sp) * dec; k.vz -= (k.vz / sp) * dec; }
      k.w *= Math.exp(-1.6 * dt);
      return;
    }
    const baseTop = Math.max(0, car.cruise ?? 20), ram = !!car.ramming; // (a cruiser committed to a strike)
    const top = baseTop * (routeAI ? ROUTE.paceMul : 1); // (rivals: +5% global pace across every rank)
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
    const B = (car.brakeRate ?? 28) * mul * (routeAI ? ROUTE.routeBrake : 1) * (1 + fast * (pf?.brake ?? 0));
    // Route racers carry an arcade lateral-grip budget sized for the baker's high apex-speed floors; top-rank
    // pace (up to 1.08×) gets grip scaled with pace squared so it holds the same apexes without sliding wide.
    const pace = Math.max(1, ai.pace ?? 1);
    const topBoost = 1 + ROUTE.topGripBoost * clamp01((pace - 1) / 0.08);
    const routeGrip = routeAI ? ROUTE.arcadeGrip * pace * pace * topBoost : 1;
    const LAT = this.tune.latGrip * this.tune.gripMul * mul * (1 + fast * (pf?.grip ?? 0)) * routeGrip, S = ai.style ?? STYLE;
    const dh = wrap(ai.head - k.yaw);
    // On a straight corridor ignore sub-degree steering corrections: minor lateral drift does not scrub
    // speed through tyre friction or make the car wiggle at top speed.
    const steerErr = routeAI && ai.straight && !ai.recoverMode && !ai.fullThrottle && Math.abs(dh) < ROUTE.straightSteerDeadband ? 0 : dh;
    let want;
    if (routeAI) {
      // Rival racer on the pre-approved baked spline: full autonomous pace from the curvature-planned target
      // speed × the racer's current pace (difficulty tier + gentle rubber-banding, 0.90–1.00× base). Real
      // acceleration/braking and lateral grip do the rest — no artificial corner-speed throttle or off-gas cut.
      if (car.hold) want = 0;
      else if (car.finished) {
        const rolled = (car.routeRoll = (car.routeRoll ?? 0) + Math.max(0, vF) * dt);
        want = rolled < (car.rollOn ?? 0) ? Math.min(top, 13) : 0; // roll through the box, pull up past it
      } else if (ai.fullThrottle) {
        want = top; // direct intercept / roadblock smash-through: full throttle, no lift
      } else {
        // Trust the baked spline's target speed when no dynamic hazard is ahead (no double-braking).
        want = Math.min(top, Math.max(0, ai.routeSpeed ?? baseTop) * (ai.pace ?? 1) * ROUTE.paceMul);
        if (ai.followCap != null) want = Math.min(want, Math.max(4, ai.followCap));
      }
    } else {
      want = car.finished || car.hold ? 0 : top;
      // the corner at the junction ahead: down to its corner speed in time (a late braker keeps less margin)
      if (!chase && ai.cornerA > 0.25) {
        const vc = top + ((car.turnV ?? 18) - top) * clamp01((ai.cornerA - 0.25) / 1.2);
        want = Math.min(want, Math.sqrt(vc * vc + 2 * B * this.tune.cornerBrake * (S.brake ?? 1) * Math.max(0, ai.cornerD - 5)));
      }
      // what's in the way on the line it picked and off its nose (stopping short of it), and off the gas while it
      // swings round
      want = Math.min(want, Math.sqrt(2 * B * 0.85 * Math.max(0, Math.min(ai.clear, (ai.nose ?? 99) + 1) - 2.5)) + 2);
      // a strike keeps its throttle down through the contact: it steers at your quarter panel, it does not lift off it
      want *= 1 - (ram ? 0.2 : 0.55) * clamp01((Math.abs(dh) - 0.3) / 1.2);
      // slow enough to turn onto what it's steering for, so it never ends up circling round it: the radius that
      // reaches a point d ahead at bearing b is d / (2 sin b)
      const ta = Math.abs(wrap(Math.atan2(ai.ax - k.x, ai.az - k.z) - k.yaw)), da = Math.hypot(ai.ax - k.x, ai.az - k.z);
      // (not on a strike: it is not turning onto a corner, it is driving into your quarter panel, and it keeps
      // its foot down into the contact rather than easing off just before it)
      if (!chase && ta > 0.12) want = Math.min(want, Math.max(5, Math.sqrt(LAT * 0.85 * Math.max(1.5, da / (2 * Math.sin(Math.min(ta, Math.PI / 2)))))));
    }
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
    const arcadeSpeed = routeAI ? Math.hypot(vF, vL) : 0;
    vL *= Math.exp(-(this.tune.slipDamp + this.tune.fishtail * Math.min(2, slip / 6)) * (1 + fast * (pf?.damp ?? 0)) * dt);
    if (routeAI) {
      // Arcade lateral grip on the racing line: align velocity with the nose fast while keeping the car's
      // speed, so high apex speeds hold without scrubbing sideways or sliding wide. Stronger at higher rank.
      vL *= Math.exp(-ROUTE.slipGrip * pace * topBoost * dt);
      const keep = Math.sqrt(Math.max(0, arcadeSpeed * arcadeSpeed - vL * vL));
      vF = vF >= 0 ? keep : -keep;
    }
    // steer for its line, as hard as the grip allows at this speed (and a car barely moving barely turns)
    const sp = Math.abs(vF), yawLimit = routeAI ? ROUTE.arcadeYaw : this.tune.yawMax;
    const wMax = Math.min(yawLimit, LAT / Math.max(4, sp), sp / 3.5 + 0.05);
    const steerGain = this.tune.steerGain * (routeAI ? ROUTE.arcadeSteer : 1);
    const wT = Math.max(-wMax, Math.min(wMax, steerErr * steerGain * mul * (1 + fast * (pf?.steer ?? 0)) * (S.steer ?? 1))); // (backing out, the nose still swings toward its line)
    k.w += (wT - k.w) * Math.min(1, dt * this.tune.steerRate);
    if (slip > 2) k.w *= Math.exp(-this.tune.yawRecover * Math.min(1, slip / 6) * dt); // (a sliding nose gathers back in)
    k.vx = fx * vF + rx * vL;
    k.vz = fz * vF + rz * vL;
    // One-way police catch-up assist (race-police.js): push the pursuing cruiser smoothly toward the
    // player intercept point and add lateral grip there, never above its own target speed. Never touches
    // the player car.
    const cu = car.cop && car.hunting ? car.catchUp : null;
    if (cu?.accel > 0) {
      const tx = cu.tx, tz = cu.tz, lx = -tz, lz = tx;
      const along = Math.max(0, tx * fx + tz * fz); // only push the way its nose points
      const fwd0 = k.vx * tx + k.vz * tz, lat0 = k.vx * lx + k.vz * lz;
      let fwd = fwd0 + cu.accel * along * dt;
      let lat = lat0 * (1 - (1 - Math.exp(-(cu.grip ?? 0) * dt)));
      const cap = Math.max(Math.hypot(k.vx, k.vz), Math.max(0, top));
      const sp2 = Math.hypot(fwd, lat);
      if (sp2 > cap && sp2 > 1e-4) { const q = cap / sp2; fwd *= q; lat *= q; }
      k.vx = tx * fwd + lx * lat;
      k.vz = tz * fwd + lz * lat;
    }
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
