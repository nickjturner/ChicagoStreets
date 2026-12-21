// kids-control.js — the Kids Control assist. With it on the car drives itself:
//   • Free Drive (no mission): it holds about 50 mph; the player steers.
//   • A mission target on the map: it rushes to it along the real streets (one-way streets included): it
//     runs the traffic lights, passes slower traffic, corners hard, and stops at the target when the
//     mission wants a stop (a fire, a fare, a patient, a tour stop, a hydrant). Race checkpoints and a
//     moving suspect are driven through / chased.
//   • A mission with nothing to head for (waiting for the next call, a cutscene): the car holds still.
// The player can take over at any time: steering, the throttle and the brake override the assist
// while they are used (input.js merges the assist values under the player's own controls).
import { angleDiff } from './path.js';

const CRUISE = 50 / 2.2369363; // m/s: the assist's cruising speed (50 mph)
const LANE = 1.5; // m right of the street centreline: the traffic lane
const KERB = 1.7; // m kept in from the kerb when pulling up beside a target
const DECEL = 6; // m/s² planned braking for corners and stops (gentle: keeps fares calm)
const THROTTLE_GAIN = 0.4; // throttle per m/s of speed error
const STEER_GAIN = 2.0; // steer per rad of heading error
const LOOK_BASE = 3.5, LOOK_SPEED = 0.5, LOOK_MIN = 4.5, LOOK_MAX = 11; // m ahead along the lane line to aim for
const RECALC = 3; // s between fresh routes while driving
const RETARGET = 20; // m the target must move before the route is rebuilt at once
const OFF_ROUTE = 10; // m the car may stray from the lane line before the route is rebuilt
const APPROACH = 22; // m before the target where the lane line moves across to the target's side
const ARRIVE = 0.8; // m left on the route: there
const FOLLOW_DECEL = 4; // m/s² planned braking to follow the traffic ahead
// rushing to a mission target: run the lights, pass slower traffic, corner harder, drive faster
const RUSH_CRUISE = 33; // m/s (~74 mph), capped by the car's own top speed
const RUSH_A_LAT = 8.5; // m/s² cornering
const RUSH_DECEL = 8.5; // m/s² planned braking for corners and stops
const RUSH_FOLLOW = 7; // m/s² planned braking behind traffic
const PASS_OFF = 2.9; // m of side clearance kept when passing a slower car
// mission targets that want the car to stop at them (the fire waits for the truck to stop within 25 m;
// fares board under 5 mph; patients load when stopped; hydrants refill under 15 mph; a bus stop is a ring)
const STOP_KINDS = new Set(['fire', 'water', 'fare', 'dropoff', 'medical', 'hospital', 'sight', 'depot']);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const pushPoint = (out, q) => { const l = out[out.length - 1]; if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) >= 1) out.push([q[0], q[1]]); };

export class KidsControl {
  constructor({ map, traffic, player, modes, input }) {
    Object.assign(this, { map, traffic, player, modes, input });
    this.enabled = false;
    // the legal street graph: every AI traffic street both ways where two-way (one-way signs kept),
    // including the short links traffic.out leaves out — so no junction is a dead end for the route
    this.out = map.nodes.map(() => []);
    this.rev = new Map();
    // the same streets ignoring one-way signs: a fallback when the car sits in a spot the legal graph
    // cannot leave toward the target (a one-way trap), so it can turn round instead of cutting across blocks
    this.outAny = map.nodes.map(() => []);
    this.revAny = new Map();
    // drivable roads the AI traffic does not use (ramps, expressway links, service roads): allowed as the
    // last leg to a kerb-side target (a taxi fare can hail there), but not for driving through the city.
    // `wide` is the last-resort graph that includes them when only they can leave or reach the spot.
    this.extra = [];
    this.outWide = map.nodes.map(() => []);
    this.revWide = new Map();
    for (const e of map.edges) {
      if (e.minor || !e.pts || e.pts.length < 2) continue;
      for (const dir of [1, -1]) {
        const from = dir > 0 ? e.a : e.b, to = dir > 0 ? e.b : e.a;
        const pts = dir > 0 ? e.pts : e.pts.slice().reverse();
        const legal = !((dir === 1 && e.one === -1) || (dir === -1 && e.one === 1));
        const d = { edge: e, dir, from, to, pts };
        if (e.ai) {
          if (legal) {
            this.out[from].push(d);
            let list = this.rev.get(to);
            if (!list) this.rev.set(to, (list = []));
            list.push({ from, edge: e });
          }
          this.outAny[from].push(d);
          let la = this.revAny.get(to);
          if (!la) this.revAny.set(to, (la = []));
          la.push({ from, edge: e });
        } else this.extra.push(d);
        this.outWide[from].push(d);
        let lw = this.revWide.get(to);
        if (!lw) this.revWide.set(to, (lw = []));
        lw.push({ from, edge: e });
      }
    }
    this.signalNodes = map.nodes.filter((n) => n.signal);
    this.clock = 0;
    this.lastBuild = -Infinity;
    this.route = null; // { pts, cum, len, corners, s, off, stop }
    this.target = null; // { x, z, kind } the route was built for
    this.spot = null; // the street point chosen for the target (kept while the target stays put)
    this.arrived = false; // stopped at a stop target: hold there until the target changes
    this.cache = null; // { node, dist } Dijkstra back from the target's junction
    this.stuckT = 0;
    this.revT = 0;
    this.revSteer = 0;
    this.rush = false; // rushing to a mission target
    this.cruise = CRUISE;
    this.aLat = 5.5;
    this.decel = DECEL;
    this.followDecel = FOLLOW_DECEL;
    this.passOff = 0; // m to the left of the lane line while passing a slower car
    this.passCar = null; // the car being passed (not braked for while alongside)
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (!this.enabled) {
      this.input.assist = null;
      this.rush = false;
      this.traffic.rush = false;
      this.route = null;
      this.target = null;
      this.spot = null;
      this.arrived = false;
      this.passOff = 0;
      this.passCar = null;
    }
  }

  // --- the road graph ------------------------------------------------------------------------------------
  /** Shortest road distance from every junction to `goal` (either legal direction; shut roads and lifting bridges skipped). */
  distancesTo(goal, graph = 'legal') {
    const dist = new Array(this.map.nodes.length).fill(Infinity);
    const rev = graph === 'wide' ? this.revWide : graph === 'any' ? this.revAny : this.rev;
    const heap = [[0, goal]];
    dist[goal] = 0;
    const push = (item) => { heap.push(item); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    while (heap.length) {
      const [d, n] = pop();
      if (d > dist[n]) continue;
      for (const { from, edge } of rev.get(n) ?? []) {
        if (edge.closed || edge.lifting) continue;
        const nd = d + edge.len;
        if (nd < dist[from]) { dist[from] = nd; push([nd, from]); }
      }
    }
    return dist;
  }

  /** The nearest point on the legal streets to (x, z) — the spot the car can get closest to the target. */
  spotOnStreet(x, z, p) {
    const vx = x - p.x, vz = z - p.z, vl = Math.hypot(vx, vz) || 1;
    let best = null;
    for (const list of [...this.out, this.extra]) {
      for (const d of list) {
        const edge = d.edge;
        if (edge.closed || edge.lifting) continue;
        const pts = d.pts;
        for (let i = 1; i < pts.length; i++) {
          const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
          const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
          const t = clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1);
          const px = ax + dx * t, pz = az + dz * t;
          const gap = Math.hypot(x - px, z - pz);
          // how close the car can stop in the kerb lane beside the target on this street, not just the centre line
          const L = Math.sqrt(L2), tx = dx / L, tz = dz / L;
          const along = (x - px) * tx + (z - pz) * tz, lat = (x - px) * -tz + (z - pz) * tx;
          const maxOff = Math.max(0.6, (edge.w ?? 10) / 2 - KERB);
          const reach = Math.hypot(along, lat - clamp(lat, -maxOff, maxOff));
          // prefer the travel direction that heads toward the target from the car (two-way streets)
          const dot = (dx * vx + dz * vz) / (L * vl);
          const cost = reach + (1 - dot) * 1.5;
          if (!best || cost < best.cost) best = { cost, gap, from: d.from, d, edge, pts, i, t, x: px, z: pz };
        }
      }
    }
    return best;
  }

  /** The street the car is on: the nearest point, going the way the car faces, that can reach the goal junction. */
  snapStart(x, z, heading, dist, graph = 'legal') {
    const fx = Math.sin(heading), fz = Math.cos(heading);
    const out = graph === 'wide' ? this.outWide : graph === 'any' ? this.outAny : this.out;
    let best = null, bc = Infinity;
    for (let from = 0; from < out.length; from++) {
      for (const d of out[from]) {
        const edge = d.edge;
        if (edge.closed || edge.lifting) continue;
        const pts = d.pts;
        for (let i = 1; i < pts.length; i++) {
          const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
          const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
          const t = clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1);
          const px = ax + dx * t, pz = az + dz * t;
          const dd = Math.hypot(x - px, z - pz);
          if (dd > 60) continue;
          const L = Math.sqrt(L2), dot = (dx * fx + dz * fz) / L;
          let cost = dd + (1 - clamp(dot, -1, 1)) * 30; // near, and going the way the car faces
          if (dist[d.to] === Infinity) cost += 1e6; // a street that cannot reach the target
          if (cost < bc) { bc = cost; best = { from, d, edge, pts, i, t, px, pz }; }
        }
      }
    }
    return best;
  }

  /** Add the quickest streets from junction `from` to `goal`, each to `out`. Returns true when it gets there. */
  walk(from, goal, dist, out, graph = 'legal') {
    const edges = graph === 'wide' ? this.outWide : graph === 'any' ? this.outAny : this.out;
    let nid = from;
    const seen = new Set([nid]);
    while (nid !== goal && out.length < 4000) {
      let best = null, bc = Infinity;
      for (const d of edges[nid] ?? []) {
        if (d.edge.closed || d.edge.lifting) continue;
        const c = d.edge.len + dist[d.to];
        if (c < bc) { bc = c; best = d; }
      }
      if (!best || seen.has(best.to) || bc === Infinity) break;
      seen.add(best.to);
      const pts = best.pts;
      for (let i = 1; i < pts.length; i++) pushPoint(out, pts[i]);
      nid = best.to;
    }
    return nid === goal;
  }

  /** Distance along a directed edge's points from its start to every point. */
  edgeCum(pts) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return cum;
  }

  /** Shift the centre line sideways by a per-point offset (positive = right of travel). */
  offsetPath(center, offsets) {
    const n = center.length, out = [];
    for (let i = 0; i < n; i++) {
      let nx = 0, nz = 0;
      for (const [a, b] of [[i - 1, i], [i, i + 1]]) {
        if (a < 0 || b >= n) continue;
        const dx = center[b][0] - center[a][0], dz = center[b][1] - center[a][1], L = Math.hypot(dx, dz) || 1;
        nx += -dz / L;
        nz += dx / L;
      }
      const L = Math.hypot(nx, nz) || 1;
      nx /= L; nz /= L;
      let scale = 1;
      if (i > 0 && i < n - 1) {
        const dx = center[i + 1][0] - center[i][0], dz = center[i + 1][1] - center[i][1], Ls = Math.hypot(dx, dz) || 1;
        scale = 1 / Math.max(0.4, nx * (-dz / Ls) + nz * (dx / Ls));
      }
      out.push([center[i][0] + nx * offsets[i] * scale, center[i][1] + nz * offsets[i] * scale]);
    }
    return out;
  }

  // --- the route -----------------------------------------------------------------------------------------
  /** Build a route along the streets to the nearest street point of `target`. */
  build(player, target, reuseSpot = false) {
    const p = player.pos;
    // the same target keeps the same street point, so a re-route never flips to the far side of a junction
    const tp = reuseSpot && this.spot && Math.hypot(this.spot.x - target.x, this.spot.z - target.z) < 30 ? this.spot : this.spotOnStreet(target.x, target.z, p);
    this.spot = tp;
    if (!tp) { this.route = null; return; }
    const goalNode = tp.from; // (the start of the target's directed street: walk there, then along it to tp)
    if (!this.cache || this.cache.node !== goalNode) this.cache = { node: goalNode, dist: this.distancesTo(goalNode) };
    let dist = this.cache.dist, graph = 'legal';
    let start = this.snapStart(p.x, p.z, player.heading ?? 0, dist);
    let cost = this.startCost(start, dist);
    // the streets both ways: a shortcut the wrong way down a one-way when the legal way round is much longer
    // (a one-way loop); the mission deadlines are set from the undirected road distance, so this keeps us fair
    if (!this.cacheAny || this.cacheAny.node !== goalNode) this.cacheAny = { node: goalNode, dist: this.distancesTo(goalNode, 'any') };
    const distAny = this.cacheAny.dist;
    const startAny = this.snapStart(p.x, p.z, player.heading ?? 0, distAny, 'any');
    const costAny = this.startCost(startAny, distAny);
    if (cost === Infinity || costAny < cost - 150 || costAny < cost * 0.55) {
      graph = 'any';
      dist = distAny;
      start = startAny;
      cost = costAny;
    }
    if (cost === Infinity) {
      // only a road outside the AI streets (a ramp or service road) can reach or leave the spot
      graph = 'wide';
      if (!this.cacheWide || this.cacheWide.node !== goalNode) this.cacheWide = { node: goalNode, dist: this.distancesTo(goalNode, 'wide') };
      dist = this.cacheWide.dist;
      start = this.snapStart(p.x, p.z, player.heading ?? 0, dist, 'wide');
      cost = this.startCost(start, dist);
    }
    if (!start || cost === Infinity) { this.route = null; return; }
    const center = [];
    const sameEdge = start.edge === tp.edge && start.d.dir === tp.d.dir;
    let aheadOnEdge = false;
    if (sameEdge) {
      const ec = this.edgeCum(start.pts);
      const sC = ec[start.i - 1] + start.t * (ec[start.i] - ec[start.i - 1]);
      const sT = this.edgeLengthTo(tp.pts, tp, ec);
      if (sT >= sC - 0.5) {
        aheadOnEdge = true;
        pushPoint(center, [start.px, start.pz]);
        for (let k = start.i; k < start.pts.length && ec[k] <= sT + 1e-6; k++) pushPoint(center, start.pts[k]);
        pushPoint(center, [tp.x, tp.z]);
      }
    }
    if (!aheadOnEdge) {
      pushPoint(center, [start.px, start.pz]);
      for (let k = start.i; k < start.pts.length; k++) pushPoint(center, start.pts[k]);
      if (!this.walk(start.d.to, goalNode, dist, center, graph)) { this.route = null; return; }
      const ec = this.edgeCum(tp.pts), sT = this.edgeLengthTo(tp.pts, tp, ec);
      for (let k = 1; k < tp.pts.length && ec[k] <= sT + 1e-6; k++) pushPoint(center, tp.pts[k]);
      pushPoint(center, [tp.x, tp.z]);
    }
    if (center.length < 2) { this.route = null; return; }
    // lane line: the traffic lane on the way, moving over to the target's side of the street at the end
    const stop = STOP_KINDS.has(target.kind);
    const cumC = [0];
    for (let i = 1; i < center.length; i++) cumC[i] = cumC[i - 1] + Math.hypot(center[i][0] - center[i - 1][0], center[i][1] - center[i - 1][1]);
    const lenC = cumC[cumC.length - 1];
    let endOff = LANE;
    if (stop) {
      const a = center[center.length - 2], b = center[center.length - 1];
      const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
      const nx = -dz / L, nz = dx / L; // right of travel
      const lateral = (target.x - b[0]) * nx + (target.z - b[1]) * nz;
      const maxOff = Math.max(0.6, (tp.edge.w ?? 10) / 2 - KERB);
      endOff = clamp(lateral, -maxOff, maxOff);
    }
    const offsets = center.map((_, i) => {
      if (!stop) return LANE;
      // the traffic lane all the way, easing across to the target's side over the last few metres only
      const t = clamp((cumC[i] - (lenC - APPROACH)) / APPROACH, 0, 1);
      return LANE + (endOff - LANE) * t;
    });
    const pts = this.offsetPath(center, offsets);
    // a taxi drop-off set back from the road (the Wrigley layby): roll the last few metres straight to it
    if (stop && target.kind === 'dropoff' && tp.gap > 5 && tp.gap < 25) pushPoint(pts, [target.x, target.z]);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const len = cum[cum.length - 1];
    // corner speeds: measure the turn over a few metres either side (so a smooth bend made of
    // many small points counts too) and hold a lateral acceleration the car can easily make
    const corners = [];
    const test = { pts, cum, len };
    const W = 5, cruise = this.cruise, minV = this.rush ? 5.5 : 3.8;
    for (let i = 1; i < pts.length - 1; i++) {
      if (cum[i] < W || cum[i] > len - W) continue;
      const a = this.pointAt(test, cum[i] - W), b = this.pointAt(test, cum[i] + W);
      const ux = pts[i][0] - a[0], uz = pts[i][1] - a[1];
      const vx = b[0] - pts[i][0], vz = b[1] - pts[i][1];
      const lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz);
      if (lu < 0.3 || lv < 0.3) continue;
      const turn = Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz));
      if (turn < 0.04) continue;
      const radius = (lu + lv) / turn;
      const v = clamp(Math.sqrt(this.aLat * radius), minV, cruise);
      if (v >= cruise - 0.05) continue;
      const last = corners[corners.length - 1];
      if (last && cum[i] - last.s < 4) { if (v < last.v) corners[corners.length - 1] = { s: cum[i], v }; continue; }
      corners.push({ s: cum[i], v });
    }
    this.graph = graph; // 'legal', 'any' (a wrong-way shortcut) or 'wide'
    this.route = { pts, cum, len, corners, s: 0, off: 0, stop };
  }

  edgeLengthTo(pts, tp, ec) {
    return ec[tp.i - 1] + tp.t * (ec[tp.i] - ec[tp.i - 1]);
  }

  /** Route length estimate from a start snap: the rest of its street, then the distance on to the goal. */
  startCost(start, dist) {
    if (!start || dist[start.d.to] === Infinity) return Infinity;
    const ec = this.edgeCum(start.pts);
    const sC = ec[start.i - 1] + start.t * (ec[start.i] - ec[start.i - 1]);
    return (ec[ec.length - 1] - sC) + dist[start.d.to];
  }

  /** The point at arc length `s` along the route. */
  pointAt(R, s) {
    const pts = R.pts, cum = R.cum, n = pts.length;
    if (s <= 0) return pts[0];
    if (s >= R.len) return pts[n - 1];
    let lo = 0, hi = n - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid; else hi = mid;
    }
    const t = (s - cum[lo]) / Math.max(1e-6, cum[hi] - cum[lo]);
    return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t];
  }

  /** Where the car is along the route (s) and how far off the lane line it is (off). */
  progress(pos) {
    const R = this.route, pts = R.pts, n = pts.length;
    let bd = Infinity, bs = 0;
    for (let i = 1; i < n; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = clamp(((pos.x - ax) * dx + (pos.z - az) * dz) / L2, 0, 1);
      const d = Math.hypot(pos.x - (ax + dx * t), pos.z - (az + dz * t));
      if (d < bd) { bd = d; bs = R.cum[i - 1] + t * (R.cum[i] - R.cum[i - 1]); }
    }
    R.s = bs;
    R.off = bd;
  }

  /** Speed cap for the traffic ahead in our lane: brake to follow a slower or stopped car, never rear-end it. */
  trafficAhead(fx, fz) {
    const P = this.player, p = P.pos, rx = -fz, rz = fx;
    let cap = this.cruise;
    const followDecel = this.followDecel, minGap = this.rush ? 0.3 : 0.8;
    const vel = this._vel ?? (this._vel = {});
    for (const o of this.traffic.cars) {
      if (o === P || o.prop || (o.pool && !o.path)) continue; // (the pool's stood-down cars: hidden, off the streets)
      if (o === this.passCar && Math.abs(this.passOff) > 0.4) continue; // being passed: keep the speed up
      if (Math.abs((o.elev ?? 0) - (P.elev ?? 0)) > 2) continue;
      const dx = o.pos.x - p.x, dz = o.pos.z - p.z;
      const along = dx * fx + dz * fz;
      if (along < 2 || along > 52) continue;
      const lat = dx * rx + dz * rz;
      if (Math.abs(lat) > 2.6) continue;
      this.traffic.velocityOf(o, vel);
      const vs = vel.x * fx + vel.z * fz;
      const gap = along - (P.half ?? 2.2) - (o.half ?? (o.model?.length ?? 4.2) / 2) - minGap;
      const allow = Math.max(0, vs) + Math.sqrt(2 * followDecel * Math.max(0, gap));
      if (allow < cap) cap = allow;
    }
    return cap;
  }

  /** Throttle and brake to hold `targetSpeed`. */
  driveTo(targetSpeed, speed) {
    const err = targetSpeed - speed;
    if (err > 0.25) return { throttle: clamp(err * THROTTLE_GAIN, 0, 1), brake: 0 };
    if (err < -0.4) return { throttle: 0, brake: clamp(-err * 0.18, 0.08, 1) };
    return { throttle: 0, brake: 0 };
  }

  /** One fixed simulation step: work out the assist steering, throttle and brake for input.js to merge. */
  update(dt) {
    const input = this.input, P = this.player;
    this.clock += dt;
    // menus, cutscenes (boarding, loading), the race countdown, or the fire truck's stabilisers down: no assist
    if (!this.enabled || input.blocked || input.throttleLock || P.locked) {
      input.assist = null;
      this.rush = false;
      this.traffic.rush = false;
      this.route = null;
      this.target = null;
      this.spot = null;
      this.arrived = false;
      return;
    }
    const target = this.modes.target;
    const mission = this.modes.mission;
    let steer = 0, throttle = 0, brake = 0;
    if (target) {
      // rush to mission targets: faster, harder cornering, run the lights, pass slower traffic
      this.rush = this.modes.id !== 'free';
      this.traffic.rush = this.rush; // traffic ahead pulls over to let us past
      this.cruise = this.rush ? Math.min(RUSH_CRUISE, (P.phys?.maxSpeed ?? 44) * 0.95) : CRUISE;
      this.aLat = this.rush ? RUSH_A_LAT : 5.5;
      this.decel = this.rush ? RUSH_DECEL : DECEL;
      this.followDecel = this.rush ? RUSH_FOLLOW : FOLLOW_DECEL;
      const moved = !this.target || target.kind !== this.target.kind || Math.hypot(target.x - this.target.x, target.z - this.target.z) > RETARGET;
      const strayed = this.route && this.route.off > OFF_ROUTE && this.clock - this.lastBuild > 0.8;
      // (stopped at the target: hold there, never re-route away until the mission gives a new target)
      if (!this.route || moved || (!this.arrived && (strayed || this.clock - this.lastBuild > RECALC))) {
        this.lastBuild = this.clock;
        const same = !moved;
        this.target = { x: target.x, z: target.z, kind: target.kind };
        this.arrived = false;
        this.build(P, target, same);
      }
      const R = this.route;
      if (R) {
        this.progress(P.pos);
        const speed = P.speed;
        if (R.stop && R.len - R.s <= 1.2) this.arrived = true;
        if (this.arrived) {
          // at the target: stop and hold (a fare climbs in, a patient is loaded, the turret sets down)
          const d = this.driveTo(0, speed);
          throttle = d.throttle;
          brake = d.brake;
          this.passOff = 0;
          this.passCar = null;
          input.assist = { steer: 0, throttle, brake };
          return;
        }
        const fx = Math.sin(P.heading), fz = Math.cos(P.heading), rx = -fz, rz = fx;
        let vLim = this.cruise;
        for (const c of R.corners) {
          if (c.s < R.s - 0.5) continue;
          const d = c.s - R.s;
          if (d > 150) break;
          vLim = Math.min(vLim, Math.sqrt(c.v * c.v + 2 * this.decel * Math.max(0, d - 0.5)));
        }
        // a refill at a hydrant holds the truck until the tank is full
        if (mission?.refilling) vLim = 0;
        else if (R.stop) vLim = Math.min(vLim, Math.sqrt(2 * this.decel * Math.max(0, R.len - R.s - 0.3)));
        // rushing: pass a slower or stopped car ahead on its left when that side is clear
        let over = 0;
        this.passCar = null;
        if (this.rush) {
          const vel = this._vel ?? (this._vel = {});
          let block = null, bAlong = Infinity, bLat = 0;
          const want = Math.min(vLim, this.cruise);
          for (const o of this.traffic.cars) {
            if (o === P || o.prop || (o.pool && !o.path)) continue;
            if (Math.abs((o.elev ?? 0) - (P.elev ?? 0)) > 2) continue;
            const dx = o.pos.x - P.pos.x, dz = o.pos.z - P.pos.z;
            const along = dx * fx + dz * fz;
            if (along < 2 || along > 26) continue;
            const lat = dx * rx + dz * rz;
            if (Math.abs(lat) > 2.8) continue;
            this.traffic.velocityOf(o, vel);
            const vs = vel.x * fx + vel.z * fz;
            if (vs > want - 2.5) continue; // not holding us back
            if (along < bAlong) { bAlong = along; block = o; bLat = lat; }
          }
          if (block) {
            const shift = clamp(bLat - PASS_OFF, -3.0, -1.2); // m left of the lane line to clear the car
            let clear = true;
            for (const o of this.traffic.cars) {
              if (o === P || o === block || o.prop || (o.pool && !o.path)) continue;
              if (Math.abs((o.elev ?? 0) - (P.elev ?? 0)) > 2) continue;
              const dx = o.pos.x - P.pos.x, dz = o.pos.z - P.pos.z;
              const along = dx * fx + dz * fz;
              const lat = dx * rx + dz * rz;
              if (lat < shift - 2.2 || lat > shift + 2.2) continue; // not in the passing corridor
              if (along > -7 && along < 9) { clear = false; break; } // beside us
              if (along >= 9 && along < 32) {
                this.traffic.velocityOf(o, vel);
                const vs = vel.x * fx + vel.z * fz;
                if (vs < 0.5 || along < 15 + Math.max(0, speed - vs) * 1.1) { clear = false; break; }
              }
            }
            if (clear) { over = shift; this.passCar = block; }
          }
        }
        const rate = 7 * dt;
        this.passOff += clamp(over - this.passOff, -rate, rate);
        // steer for a point a little way ahead on the lane line (shifted left while overtaking)
        const look = clamp(LOOK_BASE + Math.abs(speed) * LOOK_SPEED, LOOK_MIN, LOOK_MAX);
        const aim0 = this.pointAt(R, R.s + look);
        const aim = [aim0[0] + rx * this.passOff, aim0[1] + rz * this.passOff];
        const want = Math.atan2(aim[0] - P.pos.x, aim[1] - P.pos.z);
        const err = angleDiff(P.heading, want);
        steer = clamp(err * STEER_GAIN, -1, 1);
        // facing the wrong way (a U-turn, or knocked askew): slow right down until the nose is on the line
        if (Math.abs(err) > 0.25) vLim = Math.min(vLim, clamp(this.cruise * (1 - Math.min(1, (Math.abs(err) - 0.15) / 1.1) * 0.82), 3.2, this.cruise));
        vLim = Math.min(vLim, this.trafficAhead(fx, fz));
        const d = this.driveTo(vLim, speed);
        throttle = d.throttle;
        brake = d.brake;
        // wedged against something: back out for a moment, then try again
        if (this.revT > 0) {
          this.revT -= dt;
          throttle = 0;
          brake = 0.75; // (reverses below walking pace)
          steer = this.revSteer;
        } else if (d.throttle > 0.2 && Math.abs(speed) < 0.4) {
          // trying to move but not moving (not braking for a light, target or traffic ahead)
          this.stuckT += dt;
          if (this.stuckT > 1.6) {
            this.stuckT = 0;
            this.revT = 1.2;
            this.revSteer = err >= 0 ? -1 : 1;
          }
        } else this.stuckT = 0;
      }
    } else {
      this.route = null;
      this.target = null;
      this.stuckT = 0;
      this.passOff = 0;
      this.passCar = null;
      this.rush = false;
      this.traffic.rush = false;
      // out of a mission (Free Drive): hold about 50 mph, the player steers; in a mission with nothing to
      // head for yet (waiting for the next call): hold still
      const d = this.driveTo(this.modes.id === 'free' ? CRUISE : 0, P.speed);
      throttle = d.throttle;
      brake = d.brake;
    }
    input.assist = { steer, throttle, brake };
  }
}
