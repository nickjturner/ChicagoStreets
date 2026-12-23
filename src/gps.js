// gps.js — mode-aware GPS guidance, on the maps only. Missions say where guidance points (their `gps()`
// method returns the objective, or null when the line should stay off); this finds the quickest legal
// route there on the real road graph (one-way streets included) and hands the maps a polyline that starts
// at the car and runs on ahead — never back down the road behind it. The line is rebuilt only when the
// objective moves, every few seconds, or when the car leaves the route, so it stays steady.
const RECALC = 5; // s between fresh routes while driving
const RETARGET = 50; // m the objective must move before the path is rebuilt at once
const OFF_ROUTE = 45; // m the car may stray from the route before it is rebuilt
const MIN_W = 6, MAX_W = 16; // m: the drawn width (the narrowest street the route uses)

export class GpsRoute {
  constructor({ map, traffic }) {
    Object.assign(this, { map, traffic });
    this.points = []; // [[x, z]…] the car → objective stretch still ahead (for the maps)
    this.route = []; // the whole route as last built
    this.target = null;
    this.width = 9; // m: the narrowest road on the route
    this.clock = 0;
    this.lastBuild = -Infinity;
    this.offRoute = Infinity;
    this.cache = null; // { node, dist } — Dijkstra back from the objective's junction
    // reverse street graph: the quickest legal route back from any junction
    this.rev = new Map();
    for (let from = 0; from < traffic.out.length; from++) {
      for (const d of traffic.out[from]) {
        if (!this.rev.has(d.to)) this.rev.set(d.to, []);
        this.rev.get(d.to).push({ from, edge: d.edge, dir: d.dir });
      }
    }
    // junctions the route can actually use (a few map nodes carry no drivable street)
    this.onGraph = map.nodes.filter((n) => traffic.out[n.id]?.length);
  }

  /** Hide the line (mode change, or the mission has nothing to guide to). */
  clear() {
    this.points = [];
    this.route = [];
    this.target = null;
    this.cache = null;
    this.offRoute = Infinity;
  }

  /** The drivable junction nearest a point (the route's end). */
  nearestNode(x, z) {
    let best = null, bd = Infinity;
    for (const n of this.onGraph) {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  /** Shortest road distance from every junction to `goal` (Dijkstra on the reversed street graph). */
  distancesTo(goal) {
    const dist = new Array(this.map.nodes.length).fill(Infinity);
    const heap = [[0, goal]];
    dist[goal] = 0;
    const push = (item) => { heap.push(item); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    while (heap.length) {
      const [d, n] = pop();
      if (d > dist[n]) continue;
      for (const { from, edge, dir } of this.rev.get(n) ?? []) {
        if (edge.closed || this.traffic.dirClosed?.(edge, dir)) continue;
        const nd = d + edge.len;
        if (nd < dist[from]) { dist[from] = nd; push([nd, from]); }
      }
    }
    return dist;
  }

  /** The street the car is on: the nearest point, going the way the car faces, on a street that can reach the goal. */
  snap(x, z, heading, dist) {
    const fx = Math.sin(heading), fz = Math.cos(heading);
    let best = null, bc = Infinity;
    for (let from = 0; from < this.traffic.out.length; from++) {
      for (const d of this.traffic.out[from]) {
        if (d.edge.closed || this.traffic.dirClosed?.(d.edge, d.dir)) continue;
        const pts = d.dir > 0 ? d.edge.pts : d.edge.pts.slice().reverse();
        for (let i = 1; i < pts.length; i++) {
          const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
          const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
          const px = ax + dx * t, pz = az + dz * t;
          const dd = Math.hypot(x - px, z - pz);
          if (dd > 60) continue; // (nothing near: don't scan every street's points)
          const L = Math.sqrt(L2);
          const dot = (dx * fx + dz * fz) / L;
          // near, and going the way the car faces (a reverse lay-by is a poor start)
          let cost = dd + (1 - Math.max(-1, Math.min(1, dot))) * 30;
          if (dist[d.to] === Infinity) cost += 1e6; // a street that cannot reach the objective
          if (cost < bc) { bc = cost; best = { d, pts, i, t }; }
        }
      }
    }
    return best;
  }

  /** Follow the shortest route on from `fromId`, adding each street's points to `out`. */
  walkFrom(fromId, endId, dist, out, width) {
    let nid = fromId;
    const seen = new Set([nid]);
    while (nid !== endId && out.length < 4000) {
      let best = null, bc = Infinity;
      for (const d of this.traffic.out[nid] ?? []) {
        if (d.edge.closed || this.traffic.dirClosed?.(d.edge, d.dir)) continue;
        const c = d.edge.len + (dist[d.to] ?? Infinity);
        if (c < bc) { bc = c; best = d; }
      }
      if (!best || seen.has(best.to)) break;
      seen.add(best.to);
      const pts = best.dir > 0 ? best.edge.pts : best.edge.pts.slice().reverse();
      for (let i = 1; i < pts.length; i++) pushPoint(out, pts[i]);
      width(best.edge.w ?? 10);
      nid = best.to;
    }
  }

  /** Rebuild the route from the car (forward along its street) to the objective. */
  rebuild(player, target) {
    const p = player.pos ?? player;
    const end = this.nearestNode(target.x, target.z);
    if (!end) return this.clear();
    if (!this.cache || this.cache.node !== end.id) this.cache = { node: end.id, dist: this.distancesTo(end.id) };
    const dist = this.cache.dist;
    const out = [[p.x, p.z]];
    let w = Infinity;
    const width = (v) => { w = Math.min(w, v); };
    const snap = this.snap(p.x, p.z, player.heading ?? 0, dist);
    if (snap) {
      const { d, pts, i, t } = snap;
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      pushPoint(out, [ax + (bx - ax) * t, az + (bz - az) * t]); // the car's spot on the street
      for (let k = i; k < pts.length; k++) pushPoint(out, pts[k]); // the rest of this street, ahead
      width(d.edge.w ?? 10);
      this.walkFrom(d.to, end.id, dist, out, width);
    } else {
      // no street at all under the car: start at the nearest reachable junction
      let start = null, bd = Infinity;
      for (const n of this.onGraph) {
        if (dist[n.id] === Infinity) continue;
        const dd = Math.hypot(n.x - p.x, n.z - p.z);
        if (dd < bd) { bd = dd; start = n; }
      }
      if (!start) return this.clear();
      pushPoint(out, [start.x, start.z]);
      this.walkFrom(start.id, end.id, dist, out, width);
    }
    pushPoint(out, [target.x, target.z]);
    this.route = out;
    this.width = Math.max(MIN_W, Math.min(MAX_W, Number.isFinite(w) ? w : 9));
  }

  /**
   * The part of the route still ahead: from the car, at its nearest point on the line, on to the
   * objective. Points already driven are dropped.
   */
  ahead(p) {
    const r = this.route, n = r.length;
    if (n < 2) { this.offRoute = Infinity; return []; }
    let bi = 0, bt = 0, bd = Infinity;
    for (let i = 1; i < n; i++) {
      const [ax, az] = r[i - 1], [bx, bz] = r[i];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / L2));
      const d = Math.hypot(p.x - (ax + dx * t), p.z - (az + dz * t));
      if (d < bd) { bd = d; bi = i; bt = t; }
    }
    this.offRoute = bd;
    const out = [[p.x, p.z]];
    for (let i = bi; i < n; i++) {
      const q = i === bi
        ? [r[i - 1][0] + (r[i][0] - r[i - 1][0]) * bt, r[i - 1][1] + (r[i][1] - r[i - 1][1]) * bt]
        : r[i];
      pushPoint(out, q);
    }
    return out;
  }

  /**
   * Per frame: `target` is the objective ({ x, z }) or null when the line should stay off. The route is
   * kept steady — rebuilt only when the objective moves, every few seconds, or when the car leaves it.
   */
  update(dt, player, target) {
    this.clock += dt;
    if (!target) { if (this.target || this.points.length) this.clear(); return; }
    const p = player.pos ?? player;
    const moved = !this.target || Math.hypot(target.x - this.target.x, target.z - this.target.z) > RETARGET;
    this.target = { x: target.x, z: target.z };
    if (!this.route.length || moved || this.offRoute > OFF_ROUTE || this.clock - this.lastBuild > RECALC) {
      this.lastBuild = this.clock;
      this.rebuild(player, target);
    }
    this.points = this.ahead(p);
  }
}

/** Add a point to a flat [[x, z]…] polyline, skipping ones already there. */
function pushPoint(out, q) {
  const last = out[out.length - 1];
  if (last && Math.hypot(q[0] - last[0], q[1] - last[1]) < 1) return;
  out.push([q[0], q[1]]);
}
