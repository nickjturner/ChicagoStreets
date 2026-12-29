// route-baker.js — dual-bake Out-and-Back route baker for the Approved Routes List.
//
// Every approved course stores two baked route sets:
//   • legalGpsRoute (rank > 10): seeded on the legal directed road graph (one-way street flags obeyed, no
//     wrong-way turns) with heading-aware turn penalties, then tuned.
//   • outlawDirectRoute (rank <= 10): seeded on pure physical road geometry (one-way flags ignored) with the
//     same heading-aware turn penalties, then tuned.
// Both seeds minimize turns: straight continuations cost no extra, sweeping curves a small amount, 90°
// intersection turns ~220 m of road, and mid-route hairpins are prohibited, so routes hold long avenues.
//
// Given a prepared map (loadChicagoMap / prepareMap) and two landmark ids, a bake pass:
//   1. resolves the in-bounds Start/Finish and Turnaround landmark junctions,
//   2. builds the quickest outbound and return seed paths for the selected route set,
//   3. runs 400–500 fast-forwarded Out-and-Back simulations (Outbound Leg -> Turnaround Loop -> Return
//      Leg with varied corner entry speeds, apex offsets, corner cuts and branch choices),
//   4. rejects any trial with a wall collision, stall, off-route drift or out-of-bounds flag,
//   5. returns the fastest clean spline for that route set.
//
// bakeDualRoute() runs both passes and returns the full Approved Routes List entry (id, landmark ids,
// approved: true, legalGpsRoute and outlawDirectRoute, each with distanceMeters, bestCleanTimeSec and
// three waypoint legs). Pure JS (no DOM / renderer): runs headless in Node via scripts/bake-route.js and
// in the browser via window.__chicago.bakeRoute(startId, turnaroundId, trials).
import { CollisionWorld } from './collision.js';
import { Polyline } from './path.js';
import { mulberry32 } from './mapData.js';
import { resolveLandmarkSpot } from './landmark-anchor.js';

export const ROUTE_SET_DEFS = {
  legalGpsRoute: {
    routeSet: 'legalGpsRoute',
    rankRule: 'rank > 10',
    seedMode: 'legal-gps',
    onewayRule: 'obey',
    turnRule: 'legal',
  },
  outlawDirectRoute: {
    routeSet: 'outlawDirectRoute',
    rankRule: 'rank <= 10',
    seedMode: 'outlaw-direct',
    onewayRule: 'ignore',
    turnRule: 'ignore',
  },
};

export const BAKER = {
  iterations: 450, // default optimization runs per route set (must stay in 400–500)
  minIterations: 400,
  maxIterations: 500,
  minDistanceMeters: 600,
  minOneWayMeters: 600, // legal GPS detours can shorten one leg (e.g. Art Institute → Daley Plaza)
  maxOneWayMeters: 2300, // legal one-way detours can lengthen a leg (Buckingham Fountain → Civic Opera House)
  wpStep: 12, // m between baked waypoints
  vMax: 44, // m/s straight-line profile cap: matches the player's import tuner top speed (car.js TUNER.maxSpeed)
  cornerGrip: 20, // m/s² base curvature ceiling (arcade corner floors override the 90° turns)
  brakeMax: 30, // m/s² planned braking in the speed profile (Pilot brakes at 30)
  accelMax: 27, // m/s² planned acceleration in the speed profile (matches the tuner-class pull)
  turnInset: 12, // m of outbound/return trimmed either side of the turnaround junction
  // aggressive apex / min-max search bounds (per 100-trial bake)
  apexMin: 3.5, // m: minimum lateral out-in-out offset from the road centreline
  apexMax: 6.5, // m: maximum lateral offset up to the curb / clear-sidewalk apex line
  lateBrakeMin: 8, // m: shortest late-braking window before a 90° corner (8–14 m range)
  lateBrakeMax: 14, // m: longest late-braking window before a 90° corner
  // Multi-segment curvature look-ahead for the speed profile: full straight-line speed whenever the
  // cumulative turn over the next 90 m stays under 18°, and braking reserved for genuine corners (> 40°).
  curvLookM: 90, // m: cumulative turn-angle look-ahead window
  straightCumDeg: 18, // °: below this over the look-ahead the profile stays at full straight speed
  cornerTurnDeg: 40, // °: minimum cumulative turn for a genuine corner that may require braking
  cornerLocalDeg: 15, // °: local (±10 m) turn that marks a candidate corner zone
  cornerFloorMin: 0.75, // × top speed: lowest arcade cornering speed floor explored
  cornerFloorMax: 0.98, // × top speed: highest arcade cornering speed floor explored
  exploreShare: 0.6, // share of trials spent exploring randomly before mutating the top 5
  mutateTop: 5, // fastest clean runs kept for genetic refinement
  // Hazard isolation: optimization runs use static geometry + solid street props only. Random police
  // roadblocks and dynamic traffic are never added to the bake world; they are validated separately.
  hazards: { policeRoadblocks: false, dynamicTraffic: false, staticProps: true },
  // Corridor adherence: straight sprints stay on the primary road corridor (no side-street detours),
  // while corners may use full out-in-out apex cuts and clear-sidewalk apex lines.
  corridorLock: true,
  corridorMax: 14, // m: max lateral distance from the primary branch outside the turnaround loop
  // Heading-aware turn penalties for the route search, in metres of extra road. The turn angle is
  // measured between the arrival tangent of the incoming edge and the departure tangent of the next edge.
  turnPenalty: {
    straightDeg: 20, // < 20°: collinear straight continuation, zero penalty
    curveDeg: 55, // 20–55°: sweeping curve, small penalty so avenues flow smoothly
    hairpinDeg: 135, // 55–135°: intersection turn; > 135°: mid-route U-turn
    curveMeters: 35,
    turnMeters: 220, // ~180–250 m equivalent: beats a one-block staircase detour
    hairpinMeters: Infinity, // prohibitive outside the designated turnaround checkpoint
    narrowWidth: 9.5, // m: side streets narrower than this pay a small per-metre factor
    narrowFactor: 1.1, // favours long, wide, high-speed avenue corridors
  },
  // fast-forward vehicle used to validate trials (same handling envelope as ai-pilot.js rivals;
  // route racers use an arcade lateral-grip multiplier to hold the baked apex speeds cleanly)
  sim: {
    dt: 1 / 24,
    maxTime: 180,
    latGrip: 192, // arcade lateral grip that holds the 0.75–0.98× top corner-speed floors
    accel: 24.5,
    brake: 30,
    steerGain: 4.5, // strong arcade turn-in so high apex speeds follow the line
    steerRate: 8,
    yawMax: 4.8, // arcade turn-in rate needed for tight city apexes at speed
    minTurnRadius: 3.5, // m: matches ai-pilot.js's low-speed cap (sp / 3.5), so baked loops stay drivable
    maxOff: 3.5, // m: a clean trial must actually hold the line, not slide wide through corners
    pace: 1.04, // × baked target speed: validate at top-rank Technician pace so rivals hold the line
    top: 44,
    lookBase: 3,
    lookSpeed: 0.35,
    lookMin: 4,
    lookMax: 30,
    radius: 1.15,
    offsets: [-1.4, 0, 1.4],
  },
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
const polyLen = (pts) => {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
};
/** Distance from (x, z) to the nearest segment of an [[x,z]…] polyline. */
function distToPts(x, z, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) best = d;
  }
  return best;
}

const worldCache = new WeakMap();
/**
 * Static collision world for a map: building and water footprints from the baked map, plus optional solid
 * street-prop circles (lamps, traffic lights, poles). No police roadblocks or dynamic hazards are added.
 */
export function bakeWorld(map, staticProps = null) {
  let entry = worldCache.get(map);
  if (!entry) { entry = {}; worldCache.set(map, entry); }
  const key = staticProps ? 'props' : 'base';
  if (entry[key] && (!staticProps || entry.propsRef === staticProps)) return entry[key];
  const w = new CollisionWorld(24);
  for (const ring of map.colliders?.buildings ?? []) w.addPolygon(ring, 'tall');
  for (const ring of map.colliders?.water ?? []) w.addPolygon(ring);
  if (staticProps) {
    for (const p of staticProps) {
      if (!Number.isFinite(p.x + p.z)) continue;
      w.addCircle(p.x, p.z, p.r ?? 0.3, { staticProp: p.kind ?? 'pole' });
    }
  }
  entry[key] = w;
  if (staticProps) entry.propsRef = staticProps;
  return w;
}

/** The playable map bounds for baking (inside the freight corridor edge). */
export function bakeInBounds(map, x, z) {
  const b = map.bounds;
  if (map.freight?.wallDist) return map.freight.wallDist(x, z) >= 18;
  return x > b.minX + 18 && x < b.maxX - 18 && z > b.minZ + 18 && z < b.maxZ - 18;
}

/** Resolve a landmark id (kind or id) to its in-bounds race junction, as race.js resolveSpots does. */
export function resolveBakeSpot(map, landmarkId) {
  const spot = resolveLandmarkSpot(map, landmarkId, { wallDist: map.freight?.wallDist, minWall: 120 });
  return spot ? { landmarkId, node: spot.node, label: spot.label, anchor: spot.anchor } : null;
}

/**
 * Directed seed graph. Outlaw mode takes both ways down every street (one-way flags and turn restrictions
 * ignored). Legal mode obeys one-way flags (legal civilian GPS directions) and keeps short ai connector
 * edges (>= 0.2 m) so legal paths can pass through tight junction links.
 */
export function bakeGraph(map, { legal = false, closedEdges = null } = {}) {
  const out = map.nodes.map(() => []);
  const rev = map.nodes.map(() => []);
  for (const e of map.edges) {
    if (!e.ai || e.closed || e.len < 0.2 || closedEdges?.has(e.id)) continue;
    for (const dir of [1, -1]) {
      if (legal && ((dir === 1 && e.one === -1) || (dir === -1 && e.one === 1))) continue;
      const from = dir > 0 ? e.a : e.b, to = dir > 0 ? e.b : e.a;
      const o = { edge: e, dir, from, to, len: e.len };
      out[from].push(o);
      rev[to].push(o);
    }
  }
  return { out, rev };
}

/** Dijkstra on the reversed graph: shortest (weighted) road distance from every node to `goal`. */
function distancesTo(rev, goal, cost) {
  const dist = new Float64Array(rev.length).fill(Infinity);
  const heap = [];
  const push = (it) => {
    heap.push(it);
    let i = heap.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  dist[goal] = 0;
  push([0, goal]);
  while (heap.length) {
    const [d, n] = pop();
    if (d > dist[n]) continue;
    for (const o of rev[n]) {
      const nd = d + cost(o.edge, o.dir);
      if (nd < dist[o.from]) { dist[o.from] = nd; push([nd, o.from]); }
    }
  }
  return dist;
}

/** Reconstruct the weighted quickest path from `from` to `goal` using its distance table. */
function pathSteps(graph, map, from, goal, dist, cost) {
  const steps = [];
  const seen = new Set([from]);
  let n = from;
  while (n !== goal && steps.length < 5000) {
    let best = null, bc = Infinity;
    for (const o of graph.out[n]) {
      const c = cost(o.edge, o.dir) + dist[o.to];
      if (c < bc) { bc = c; best = o; }
    }
    if (!best || seen.has(best.to) || !Number.isFinite(bc)) break;
    seen.add(best.to);
    steps.push(best);
    n = best.to;
  }
  if (n !== goal) return null;
  return steps;
}

/** Direction of travel leaving the start of a directed edge, measured `reach` m along its polyline. */
function edgeStartTangent(edge, dir, reach = 8) {
  const q = dir > 0 ? edge.pts : edge.pts.slice().reverse();
  let acc = 0, px = q[0][0], pz = q[0][1];
  for (let i = 1; i < q.length; i++) {
    const dx = q[i][0] - q[i - 1][0], dz = q[i][1] - q[i - 1][1], seg = Math.hypot(dx, dz);
    if (seg < 1e-6) continue;
    if (acc + seg >= reach) { const t = (reach - acc) / seg; px = q[i - 1][0] + dx * t; pz = q[i - 1][1] + dz * t; break; }
    acc += seg; px = q[i][0]; pz = q[i][1];
  }
  const dx = px - q[0][0], dz = pz - q[0][1], l = Math.hypot(dx, dz) || 1;
  return [dx / l, dz / l];
}

/** Direction of travel arriving at the end of a directed edge, measured `reach` m back from the end. */
function edgeEndTangent(edge, dir, reach = 8) {
  const q = dir > 0 ? edge.pts : edge.pts.slice().reverse();
  const n = q.length;
  let acc = 0, px = q[n - 1][0], pz = q[n - 1][1];
  for (let i = n - 2; i >= 0; i--) {
    const dx = q[i + 1][0] - q[i][0], dz = q[i + 1][1] - q[i][1], seg = Math.hypot(dx, dz);
    if (seg < 1e-6) continue;
    if (acc + seg >= reach) { const t = (reach - acc) / seg; px = q[i + 1][0] - dx * t; pz = q[i + 1][1] - dz * t; break; }
    acc += seg; px = q[i][0]; pz = q[i][1];
  }
  const dx = q[n - 1][0] - px, dz = q[n - 1][1] - pz, l = Math.hypot(dx, dz) || 1;
  return [dx / l, dz / l];
}

const DEG = Math.PI / 180;
/** Turn angle (degrees, 0–180) between two unit travel tangents. */
export function headingDeltaDeg(a, b) {
  const d = clamp(a[0] * b[0] + a[1] * b[1], -1, 1);
  return Math.acos(d) / DEG;
}

/** Distance-equivalent turn cost in metres for a heading change of `deg` degrees. */
export function turnPenaltyMeters(deg) {
  const T = BAKER.turnPenalty;
  if (deg < T.straightDeg) return 0;
  if (deg <= T.curveDeg) return T.curveMeters;
  if (deg <= T.hairpinDeg) return T.turnMeters;
  return T.hairpinMeters;
}

/** Per-metre road cost: wide avenues cost base distance, narrow side streets pay a small premium. */
function roadCost(edge) {
  const T = BAKER.turnPenalty;
  return edge.len * (edge.w < T.narrowWidth ? T.narrowFactor : 1);
}

/**
 * Heading-aware seeding path (edge-state Dijkstra over (nodeId, incomingEdge) states). The graph already
 * obeys one-way flags in legal mode; here every transition pays the turn penalty for the angle between the
 * incoming edge's arrival tangent and the outgoing edge's departure tangent:
 *   < 20° straight continuation: 0 m
 *   20–55° sweeping curve: small penalty (35 m)
 *   55–135° intersection turn: high penalty (220 m) so the solver holds a straight avenue instead of
 *          staircase-zigzagging across grid blocks
 *   > 135° mid-route U-turn / hairpin: prohibitive (only the designated turnaround checkpoint ends a leg)
 * Returns the directed steps from `fromId` to `toId` or null when no route exists.
 */
export function turnAwarePathSteps(graph, fromId, toId) {
  if (fromId === toId) return [];
  const best = new Map();
  const prev = new Map();
  const heap = [];
  const push = (it) => {
    heap.push(it);
    let i = heap.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  for (const s of graph.out[fromId] ?? []) {
    const c = roadCost(s.edge);
    best.set(s, c); prev.set(s, null); push([c, s]);
  }
  let endStep = null;
  while (heap.length) {
    const [d, o] = pop();
    if (d > (best.get(o) ?? Infinity)) continue;
    if (o.to === toId) { endStep = o; break; }
    const inTan = edgeEndTangent(o.edge, o.dir);
    for (const nx of graph.out[o.to] ?? []) {
      if (nx.edge === o.edge && nx.dir === -o.dir) continue; // no immediate reversal back down the street
      const deg = headingDeltaDeg(inTan, edgeStartTangent(nx.edge, nx.dir));
      const pen = turnPenaltyMeters(deg);
      if (!Number.isFinite(pen)) continue; // mid-route hairpin: only the turnaround checkpoint ends a leg
      const c = d + pen + roadCost(nx.edge);
      if (c < (best.get(nx) ?? Infinity)) { best.set(nx, c); prev.set(nx, o); push([c, nx]); }
    }
  }
  if (!endStep) return null;
  const steps = [];
  const seen = new Set();
  let cur = endStep;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    steps.push(cur);
    cur = prev.get(cur) ?? null;
  }
  steps.reverse();
  return steps.length ? steps : null;
}

/** Turn metrics for a directed step list: major corners (55–135°), sweeping curves (20–55°), hairpins. */
export function stepTurnMetrics(steps) {
  const m = { straight: 0, curve: 0, major: 0, hairpin: 0, total: 0, angles: [] };
  if (!steps || steps.length < 2) return m;
  const T = BAKER.turnPenalty;
  for (let i = 1; i < steps.length; i++) {
    const p = steps[i - 1], o = steps[i];
    const deg = headingDeltaDeg(edgeEndTangent(p.edge, p.dir), edgeStartTangent(o.edge, o.dir));
    if (deg < T.straightDeg) m.straight++;
    else {
      m.total++;
      m.angles.push(+deg.toFixed(1));
      if (deg <= T.curveDeg) m.curve++;
      else if (deg <= T.hairpinDeg) m.major++;
      else m.hairpin++;
    }
  }
  return m;
}

export function stepsToPts(map, fromNode, steps) {
  const pts = [[fromNode.x, fromNode.z]];
  const push = (q) => {
    const last = pts[pts.length - 1];
    if (Math.hypot(q[0] - last[0], q[1] - last[1]) > 0.75) pts.push([q[0], q[1]]);
  };
  for (const st of steps) {
    const e = st.edge, seq = st.dir > 0 ? e.pts : e.pts.slice().reverse();
    for (const q of seq) push(q);
  }
  const end = map.nodes[steps[steps.length - 1].to];
  push([end.x, end.z]);
  return pts;
}

/** A baked branch: its steps, raw polyline and length. */
function makeBranch(map, fromNode, steps, tag) {
  const pts = stepsToPts(map, fromNode, steps);
  return { tag, steps, pts, len: polyLen(pts) };
}

/** True when a road-centerline polyline is clear of buildings/water and stays in bounds. */
function branchClear(map, world, pts) {
  const res = {};
  const line = new Polyline(pts.flat());
  for (let s = 0; s <= line.length; s += 4) {
    line.sample(s, res);
    if (!Number.isFinite(res.x + res.z) || !bakeInBounds(map, res.x, res.z)) return false;
    if (world.resolveCircle(res.x, res.z, 1.5, res).hit) return false;
  }
  return true;
}

/** Valid alternate branches (alley / side-street shortcuts or detours) near the quickest path. */
function buildVariants(map, graph, world, fromNode, toNode, base, seed) {
  const variants = [{ ...base, tag: 'base' }];
  if (BAKER.corridorLock) return variants; // straight sprints stay on the primary road corridor
  const baseKey = base.steps.map((s) => `${s.edge.id}:${s.dir}`).join('|');
  const baseEdges = new Set(base.steps.map((s) => s.edge.id));
  const sigs = new Set([baseKey]);
  const hash = (id, salt) => {
    let x = (Math.imul(id + 1, 2654435761) ^ Math.imul(salt + 1, 40503)) >>> 0;
    x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13;
    return 0.86 + 0.28 * ((x >>> 0) / 4294967296);
  };
  for (let attempt = 0; attempt < 12 && variants.length < 4; attempt++) {
    const penalty = 0.9 + attempt * 0.35;
    const salt = seed + attempt * 131;
    const cost = (edge, dir) => edge.len * (baseEdges.has(edge.id) ? 1 + penalty : 1) * hash(edge.id * 2 + (dir > 0 ? 0 : 1), salt);
    const dist = distancesTo(graph.rev, toNode.id, cost);
    if (!Number.isFinite(dist[fromNode.id])) continue;
    const steps = pathSteps(graph, map, fromNode.id, toNode.id, dist, cost);
    if (!steps || steps.length < 2) continue;
    const key = steps.map((s) => `${s.edge.id}:${s.dir}`).join('|');
    if (sigs.has(key)) continue;
    const cand = makeBranch(map, fromNode, steps, 'branch');
    if (cand.len > base.len * 1.24 + 90 || cand.len < 120) continue;
    if (!branchClear(map, world, cand.pts)) continue;
    sigs.add(key);
    const usesNarrow = steps.some((s) => s.edge.w <= 8.5 || s.edge.cls === 'service' || s.edge.minor);
    // classify: shorter or clearly narrow-street = shortcut, otherwise side-street branch
    cand.tag = cand.len < base.len * 1.01 ? 'shortcut' : usesNarrow ? 'alley' : 'branch';
    variants.push(cand);
  }
  return variants;
}

// --- geometry: corner cutting, trimming, resampling, smoothing ---------------------------------------------
/** A point-clearance test for the baked collision world (buildings, water, map bounds). */
function makeClear(map, world, radius = 1.7) {
  const res = {};
  return (x, z) => {
    if (!Number.isFinite(x + z) || !bakeInBounds(map, x, z)) return false;
    return !world.resolveCircle(x, z, radius, res).hit;
  };
}

/** True when every sample along a polyline is clear of walls/water and inside the map bounds. */
function lineClear(line, clear, step = 2.5) {
  const p = {};
  for (let s = 0; s <= line.length; s += step) {
    line.sample(s, p);
    if (!clear(p.x, p.z)) return false;
  }
  return true;
}

/**
 * Out-In-Out corner cutting: round every junction with a cubic pulled toward the corner vertex, then shift the
 * entry/exit outside and the apex inside by `outsideLat` / `apexLat` metres (up to the curb). `cut` sets how
 * much straight is given up to the corner. When `clear` is given, the cut and lateral offsets are reduced until
 * the curve stays off walls.
 */
function cutCorners(pts, cut, outsideLat, apexLat, clear = null) {
  if (pts.length < 3) return pts.map((p) => [p[0], p[1]]);
  const out = [[pts[0][0], pts[0][1]]];
  const factors = [1, 0.8, 0.62, 0.46, 0.32, 0.2, 0.1, 0.04, 0];
  const latScales = [1, 0.78, 0.55, 0.32, 0.12, 0];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], p = pts[i], b = pts[i + 1];
    let ux = p[0] - a[0], uz = p[1] - a[1], vx = b[0] - p[0], vz = b[1] - p[1];
    const lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz);
    if (lu < 1 || lv < 1) { out.push([p[0], p[1]]); continue; }
    ux /= lu; uz /= lu; vx /= lv; vz /= lv;
    const cross = ux * vz - uz * vx, dot = ux * vx + uz * vz;
    const theta = Math.atan2(Math.abs(cross), clamp(dot, -1, 1));
    if (theta < 0.09) { out.push([p[0], p[1]]); continue; }
    const tMax = Math.min(cut, 0.42 * lu, 0.42 * lv);
    if (tMax < 1) { out.push([p[0], p[1]]); continue; }
    const sgn = Math.sign(cross) || 1; // +1 right turn, -1 left turn
    const nU = [-uz, ux], nV = [-vz, vx]; // right-of-travel normals on entry / exit
    // only real corners (≥ ~25°) get the wide Out-In-Out sweep; gentle street bends stay on the centreline
    // so the line does not zig-zag between per-vertex offsets
    const sweep = theta >= 0.44;
    const outL = sweep ? outsideLat : 0, apexL = sweep ? apexLat : 0;
    const k = clamp(0.55 + (apexL / 4.8) * 0.28, 0.45, 0.9); // toward the vertex = tighter inside line
    const n = Math.max(8, Math.ceil((theta / Math.PI) * 18));
    let chosen = null;
    for (const f of factors) {
      const t = tMax * f;
      if (t < 1) { chosen = { empty: true }; break; } // no cut: keep the corner vertex
      const A0 = [p[0] - ux * t, p[1] - uz * t], B0 = [p[0] + vx * t, p[1] + vz * t];
      const c1 = [A0[0] + ux * t * k, A0[1] + uz * t * k];
      const c2 = [B0[0] - vx * t * k, B0[1] - vz * t * k];
      for (const ls of (sweep ? latScales : [0])) {
        const curve = [];
        let ok = true;
        for (let j = 0; j <= n; j++) {
          const tt = j / n, u = 1 - tt;
          const bx = u * u * u * A0[0] + 3 * u * u * tt * c1[0] + 3 * u * tt * tt * c2[0] + tt * tt * tt * B0[0];
          const bz = u * u * u * A0[1] + 3 * u * u * tt * c1[1] + 3 * u * tt * tt * c2[1] + tt * tt * tt * B0[1];
          let nx = u * nU[0] + tt * nV[0], nz = u * nU[1] + tt * nV[1];
          const nl = Math.hypot(nx, nz) || 1;
          nx /= nl; nz /= nl;
          // out-in-out sweep that starts and ends exactly on the road centreline (so an exit offset can
          // never drag the line diagonally onto the sidewalk along the next long straight)
          const outShape = 2.2 * Math.sin(Math.PI * tt) * Math.cos(Math.PI * tt) ** 2;
          const lat = sgn * ls * (apexL * Math.sin(Math.PI * tt) - outL * outShape);
          const q = [bx + nx * lat, bz + nz * lat];
          if (clear && !clear(q[0], q[1])) { ok = false; break; }
          curve.push(q);
        }
        if (ok) { chosen = { curve }; break; }
      }
      if (chosen) break;
    }
    if (!chosen || chosen.empty || !chosen.curve?.length) { out.push([p[0], p[1]]); continue; }
    for (const q of chosen.curve) {
      const last = out[out.length - 1];
      if (Math.hypot(q[0] - last[0], q[1] - last[1]) > 0.3) out.push(q);
    }
  }
  out.push([pts[pts.length - 1][0], pts[pts.length - 1][1]]);
  return dedupe(out, 0.25);
}

function dedupe(pts, minD) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const last = out[out.length - 1];
    if (Math.hypot(pts[i][0] - last[0], pts[i][1] - last[1]) >= minD) out.push(pts[i]);
  }
  const lastIn = pts[pts.length - 1], last = out[out.length - 1];
  if (last !== lastIn && Math.hypot(lastIn[0] - last[0], lastIn[1] - last[1]) > 1e-4) out.push(lastIn);
  return out;
}

/** Point and unit tangent at arc length s along an [[x,z]…] polyline. */
function pointAt(pts, s) {
  const total = polyLen(pts);
  const t = clamp(s, 0, total);
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1][0], az = pts[i - 1][1], bx = pts[i][0], bz = pts[i][1];
    const seg = Math.hypot(bx - ax, bz - az);
    if (seg < 1e-6) continue;
    if (acc + seg >= t || i === pts.length - 1) {
      const u = clamp((t - acc) / seg, 0, 1);
      return { x: ax + (bx - ax) * u, z: az + (bz - az) * u, dx: (bx - ax) / seg, dz: (bz - az) / seg };
    }
    acc += seg;
  }
  const n = pts.length;
  const dx = pts[n - 1][0] - pts[n - 2][0], dz = pts[n - 1][1] - pts[n - 2][1], l = Math.hypot(dx, dz) || 1;
  return { x: pts[n - 1][0], z: pts[n - 1][1], dx: dx / l, dz: dz / l };
}

/** The part of [[x,z]…] between arc lengths dStart and dEnd. */
function trimPolyline(pts, dStart, dEnd) {
  const total = polyLen(pts);
  const a = clamp(dStart, 0, total), b = clamp(dEnd, a, total);
  const out = [];
  const p0 = pointAt(pts, a);
  out.push([p0.x, p0.z]);
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1][0], az = pts[i - 1][1], bx = pts[i][0], bz = pts[i][1];
    const seg = Math.hypot(bx - ax, bz - az);
    if (seg < 1e-6) continue;
    acc += seg;
    if (acc > a + 0.05 && acc < b - 0.05) {
      const last = out[out.length - 1];
      if (Math.hypot(bx - last[0], bz - last[1]) > 0.15) out.push([bx, bz]);
    }
  }
  const p1 = pointAt(pts, b);
  const last = out[out.length - 1];
  if (Math.hypot(p1.x - last[0], p1.z - last[1]) > 0.05) out.push([p1.x, p1.z]);
  return out;
}

/** Uniform arc-length resample of a polyline. */
function resamplePts(pts, step) {
  const out = [[pts[0][0], pts[0][1]]];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1][0], az = pts[i - 1][1], bx = pts[i][0], bz = pts[i][1];
    const seg = Math.hypot(bx - ax, bz - az);
    if (seg < 1e-6) continue;
    let d = step - acc;
    while (d <= seg) {
      const u = d / seg;
      out.push([ax + (bx - ax) * u, az + (bz - az) * u]);
      d += step;
    }
    acc = seg - (d - step);
  }
  const last = pts[pts.length - 1], end = out[out.length - 1];
  if (Math.hypot(last[0] - end[0], last[1] - end[1]) > step * 0.25) out.push([last[0], last[1]]);
  else { out[out.length - 1][0] = last[0]; out[out.length - 1][1] = last[1]; }
  return out;
}

/** Light window smoothing on a dense resampled polyline (keeps endpoints). */
function smoothPts(pts, passes) {
  let cur = pts;
  for (let k = 0; k < passes; k++) {
    const next = cur.map((p) => [p[0], p[1]]);
    for (let i = 1; i < cur.length - 1; i++) {
      next[i][0] = cur[i - 1][0] * 0.25 + cur[i][0] * 0.5 + cur[i + 1][0] * 0.25;
      next[i][1] = cur[i - 1][1] * 0.25 + cur[i][1] * 0.5 + cur[i + 1][1] * 0.25;
    }
    cur = next;
  }
  return cur;
}

/** Smooth cubic connector between two points with matching end tangents (different return streets). */
function turnCubic(pin, uin, pout, uout, r) {
  const d = Math.hypot(pout.x - pin.x, pout.z - pin.z) || 1;
  const k = Math.max(r * 0.9, d * 0.42);
  const c1 = [pin.x + uin.x * k, pin.z + uin.z * k];
  const c2 = [pout.x - uout.x * k, pout.z - uout.z * k];
  const out = [];
  const n = 26;
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([
      u * u * u * pin.x + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * pout.x,
      u * u * u * pin.z + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * pout.z,
    ]);
  }
  return out;
}

/**
 * Same-street U-turn: a tangent-continuous semicircle (radius R, to one side) followed by a smooth
 * lateral merge back onto the return leg. Returns the connector points and how far along the return
 * leg the connector ends.
 */
function uTurnMerge(outPts, retPts, outLen, r, R, side) {
  const A = pointAt(outPts, outLen - r);
  const uin = { x: A.dx, z: A.dz };
  const sx = -uin.z * side, sz = uin.x * side; // the side the car swings out to first
  const ease = (u) => u * u * (3 - 2 * u);
  const pts = [[A.x, A.z]];
  // Out-In-Out U-turn: swing out to the outside lane, turn a semicircle of radius R centred on the road
  // centreline, then merge back. The car swings R + 2.55 m either side of the centreline (not 2R + 2.55 m),
  // so the turn fits inside the street width between kerb poles and the radius can stay drivable.
  const lead = clamp(R * 2.2, 6, 12);
  const nLead = Math.max(5, Math.ceil(lead / 1.5));
  for (let i = 1; i <= nLead; i++) {
    const u = i / nLead, e = ease(u);
    pts.push([A.x + uin.x * lead * u + sx * R * e, A.z + uin.z * lead * u + sz * R * e]);
  }
  const Cx = A.x + uin.x * lead, Cz = A.z + uin.z * lead; // semicircle centre on the outbound line
  const arcN = Math.max(12, Math.ceil((Math.PI * R) / 1.5));
  for (let i = 1; i <= arcN; i++) {
    const th = (Math.PI * i) / arcN, ct = Math.cos(th), st = Math.sin(th);
    pts.push([Cx + R * (ct * sx - st * sz), Cz + R * (st * sx + ct * sz)]);
  }
  const B = pts[pts.length - 1];
  // merge back onto the return leg from the point nearest the loop exit
  const retLen = polyLen(retPts);
  let sRet = clamp(r - lead, 0, Math.max(0, retLen - 8)), bd = Infinity;
  for (let s = Math.max(0, sRet - 10); s <= Math.min(retLen - 4, sRet + 10); s += 0.5) {
    const p = pointAt(retPts, s);
    const d = (p.x - B[0]) ** 2 + (p.z - B[1]) ** 2;
    if (d < bd) { bd = d; sRet = s; }
  }
  const mergeLen = clamp(R * 4, 12, 26);
  const endArc = Math.min(retLen - 4, sRet + mergeLen);
  const span = Math.max(4, endArc - sRet);
  const nMerge = Math.max(6, Math.ceil(span / 1.5));
  for (let i = 0; i <= nMerge; i++) {
    const u = i / nMerge;
    const b = pointAt(retPts, sRet + span * u);
    const off = -R * (1 - ease(u));
    const q = [b.x + sx * off, b.z + sz * off];
    const last = pts[pts.length - 1];
    if (Math.hypot(q[0] - last[0], q[1] - last[1]) > 0.15) pts.push(q);
  }
  return { pts, retStartArc: endArc };
}

/**
 * Build one trial's continuous Out-and-Back spline: outbound leg, turnaround loop, return leg.
 * Returns the dense polyline, waypoint split boundaries and raw waypoint arrays.
 */
function buildTrack(map, world, outBranch, retBranch, params) {
  const cut = params.cut, outsideLat = params.outsideLat, apexLat = params.apexLat;
  const clear = makeClear(map, world, 1.8); // (body circle clearance along the out-in-out line)
  // Turnaround loop clearance: the simulated car body reaches S.offsets max (1.4 m) + S.radius (1.15 m) = 2.55 m from the line,
  // plus 0.35 m for a signal pole, plus a little margin for the pilot's line tracking.
  const loopClear = makeClear(map, world, 3.1);
  const outPts = cutCorners(outBranch.pts, cut, outsideLat, apexLat, clear);
  const retPts = cutCorners(retBranch.pts, cut, outsideLat, apexLat, clear);
  const outLen = polyLen(outPts), retLen = polyLen(retPts);
  const endOut = pointAt(outPts, outLen);
  const startRet = pointAt(retPts, 0);
  const node = { x: endOut.x, z: endOut.z };
  const uin = { x: endOut.dx, z: endOut.dz };
  const uout = { x: startRet.dx, z: startRet.dz };
  const sameStreet = uin.x * uout.x + uin.z * uout.z < -0.7;
  // Try the requested turnaround radius first; if the loop clips a wall, shrink it and (on a same-street
  // U-turn) try the other side. A route with no clear turnaround at all is rejected as a wall trial.
  const scales = [1, 0.75, 0.55, 0.4, 0.28];
  const sides = sameStreet ? [params.turnSide, -params.turnSide] : [params.turnSide];
  // Same-street U-turns try the coupled radius (0.4 × the loop placement) first, then wider loops at the
  // same placement, so a loop can stay clear of corner poles and still be drivable.
  const specs = [];
  for (const scale of scales) {
    for (const side of sides) {
      const r = Math.min(params.turnRadius * scale, outLen * 0.25, retLen * 0.25);
      if (r < 3) continue;
      if (sameStreet) {
        const R0 = clamp(params.turnRadius * scale * 0.4, 1.8, 7.5);
        const minR = (BAKER.sim.minTurnRadius ?? 3.5) + 0.1;
        const radii = [];
        for (const Rc of [R0, 4.0, 4.8, 3.6, 5.6, 6.4]) if (Rc >= minR && Rc <= 7.5 && !radii.some((x) => Math.abs(x - Rc) < 0.05)) radii.push(Rc);
        for (const R of radii) specs.push({ r, side, R });
      } else {
        specs.push({ r, side, R: 0 });
      }
    }
  }
  for (const spec of specs) {
    const { r, side } = spec;
    let loopPts, retStartArc, pin, pout;
    const outTrim = trimPolyline(outPts, 0, outLen - r);
    pin = pointAt(outPts, outLen - r);
    if (sameStreet) {
      const turn = uTurnMerge(outPts, retPts, outLen, r, spec.R, side);
      loopPts = turn.pts;
      retStartArc = turn.retStartArc;
      pout = pointAt(retPts, retStartArc);
    } else {
      pout = pointAt(retPts, r);
      loopPts = turnCubic(pin, uin, pout, uout, r);
      retStartArc = r;
    }
      if (!loopPts.every(([x, z]) => loopClear(x, z))) continue;
      const retTrim = trimPolyline(retPts, retStartArc, retLen);
      // Resample each section separately and keep its boundary index, so the outbound / turnaround /
      // return split stays attached to the exact pin and pout points after smoothing (a whole-line
      // length ratio drifts when corners are smoothed and shifts the turnaround speed profile).
      const raw = [...resamplePts(outTrim, 2.5)];
      const outBoundary = raw.length - 1;
      for (const q of resamplePts(loopPts, 2.5).slice(1)) {
        const last = raw[raw.length - 1];
        if (Math.hypot(q[0] - last[0], q[1] - last[1]) > 0.12) raw.push(q);
      }
      const loopBoundary = raw.length - 1;
      for (const q of resamplePts(retTrim, 2.5).slice(1)) {
        const last = raw[raw.length - 1];
        if (Math.hypot(q[0] - last[0], q[1] - last[1]) > 0.12) raw.push(q);
      }
      const dense = smoothPts(raw, 2);
      const flat = [];
      for (const p of dense) flat.push(p[0], p[1]);
      const line = new Polyline(flat);
      if (!lineClear(line, clear)) continue;
      const arcTo = (end) => {
        let acc = 0;
        for (let i = 1; i <= end; i++) acc += Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]);
        return acc;
      };
      const sPin = arcTo(outBoundary);
      const sPout = Math.min(line.length - 0.5, arcTo(loopBoundary));
      // Corridor adherence: outside the turnaround loop, the line must stay near the primary branch.
      // Corners may use the full out-in-out apex cut / clear-sidewalk line; straights stay centred.
      if (BAKER.corridorLock) {
        const p = {};
        let ok = true;
        for (let s = 0; s <= line.length && ok; s += 2.5) {
          if (s > sPin - 1 && s < sPout + 1) continue; // turnaround loop may swing wide
          line.sample(s, p);
          const base = s <= sPin ? outBranch.pts : retBranch.pts;
          if (distToPts(p.x, p.z, base) > BAKER.corridorMax) ok = false;
        }
        if (!ok) continue;
      }
      return { line, dense, sPin, sPout, pin, pout, node, params };
  }
  return null;
}

/** Signed curvature (1/m) of `line` at arc length s, measured over ±d metres. */
function kappaAt(line, s, total, d = 5) {
  const s0 = Math.max(0, s - d), s1 = Math.min(total, s + d);
  if (s1 - s0 < 0.5) return 0;
  const a = {}, b = {};
  line.sample(s0, a); line.sample(s1, b);
  return wrap(Math.atan2(b.dx, b.dz) - Math.atan2(a.dx, a.dz)) / (s1 - s0);
}

/**
 * Sample curvature (adaptive spacing) and build the aggressive speed profile. Multi-segment curvature
 * look-ahead keeps 100% straight-line speed when cumulative turn over the next 90 m stays under 18°,
 * so minor lane/node jogs never cause false braking. Arcade corner speed floors (0.75–0.98× top speed)
 * and late braking 8–14 m apply only to genuine corners (> 40° cumulative turn).
 */
function buildWaypoints(track, params) {
  const { line } = track;
  const total = line.length;
  const S = BAKER;
  const sPin = track.sPin ?? 0, sPout = track.sPout ?? total;
  const svals = [];
  let s = 0;
  while (s < total - 0.8) {
    svals.push(s);
    // Denser waypoints through corners and the turnaround loop, 12 m apart on straights. The game drives
    // the straight chords between exported waypoints, so keep the heading change per chord small
    // (step ≈ 0.2 × radius) to stop a smooth corner becoming an angular kink at racing speed.
    const kNear = Math.max(
      Math.abs(kappaAt(line, s, total)), Math.abs(kappaAt(line, Math.min(total, s + 4), total)),
      Math.abs(kappaAt(line, Math.min(total, s + 8), total)), Math.abs(kappaAt(line, Math.min(total, s + 12), total)),
    );
    const R = 1 / Math.max(kNear, 1e-4);
    let step = clamp(R * 0.2, 1.5, S.wpStep);
    if (s >= sPin - 2 && s <= sPout + 2) step = Math.min(step, 2.2); // tight turnaround loop stays finely sampled
    s = Math.min(total, s + step);
  }
  if (total - svals[svals.length - 1] < 1.5 && svals.length > 1) svals[svals.length - 1] = total;
  else svals.push(total);
  const n = svals.length;
  const a = {}, b = {}, p = {};
  const kappas = new Float64Array(n);
  const d = 6;
  for (let i = 0; i < n; i++) {
    const s0 = Math.max(0, svals[i] - d), s1 = Math.min(total, svals[i] + d);
    if (s1 - s0 < 0.5) { kappas[i] = 0; continue; }
    line.sample(s0, a); line.sample(s1, b);
    kappas[i] = wrap(Math.atan2(b.dx, b.dz) - Math.atan2(a.dx, a.dz)) / (s1 - s0);
  }
  // smooth curvature slightly so single-sample noise cannot pinch the speed profile
  const ks = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const l = kappas[Math.max(0, i - 1)], c = kappas[i], r = kappas[Math.min(n - 1, i + 1)];
    ks[i] = (l + 2 * c + r) / 4;
  }
  const vMax = clamp(params.vMax ?? S.vMax, 30, S.vMax);
  const lateBrake = clamp(params.lateBrake ?? 11, S.lateBrakeMin, S.lateBrakeMax);
  const cornerFloor = clamp(params.cornerFloor ?? 0.85, S.cornerFloorMin, S.cornerFloorMax);
  const floorV = cornerFloor * vMax;
  const inTurn = (q) => q >= sPin - 1.5 && q <= sPout + 1.5;
  const hp = {};
  const headingAt = (q) => { line.sample(clamp(q, 0, total), hp); return Math.atan2(hp.dx, hp.dz); };
  // Multi-segment curvature look-ahead: cumulative absolute turn over the next 90 m (6 m steps).
  const cumTurnDeg = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let cum = 0, prev = headingAt(svals[i]);
    for (let q = svals[i] + 6; q <= Math.min(total, svals[i] + S.curvLookM) + 0.01; q += 6) {
      const h = headingAt(q);
      cum += Math.abs(wrap(h - prev));
      prev = h;
    }
    cumTurnDeg[i] = (cum * 180) / Math.PI;
  }
  // Candidate corner zones from local (±10 m) turn — never from a single node-seam curvature spike.
  const cornerPt = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (inTurn(svals[i])) continue;
    const loc = Math.abs(wrap(headingAt(svals[i] + 10) - headingAt(svals[i] - 10))) * 180 / Math.PI;
    if (loc >= S.cornerLocalDeg) cornerPt[i] = 1;
  }
  const groups = [];
  let cur = null;
  for (let i = 0; i < n; i++) {
    if (cornerPt[i]) {
      if (!cur) { cur = { i0: i, i1: i, peak: 0 }; groups.push(cur); }
      cur.i1 = i; cur.peak = Math.max(cur.peak, Math.abs(ks[i]));
    } else cur = null;
  }
  // A group is a genuine corner only when its total cumulative turn reaches 40°: gentler bends and
  // node seams keep full straight-line speed (no false braking).
  const cornerMark = new Uint8Array(n);
  const corners = [];
  for (const g of groups) {
    const q0 = Math.max(0, svals[g.i0] - 10), q1 = Math.min(total, svals[g.i1] + 10);
    let turn = 0, prev = headingAt(q0);
    for (let q = q0 + 3; q <= q1 + 0.01; q += 3) {
      const h = headingAt(q);
      turn += Math.abs(wrap(h - prev));
      prev = h;
    }
    g.turnDeg = (turn * 180) / Math.PI;
    if (g.turnDeg < S.cornerTurnDeg) continue;
    corners.push(g);
    for (let i = g.i0; i <= g.i1; i++) cornerMark[i] = 1;
  }
  const grip = S.cornerGrip;
  const v = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (inTurn(svals[i])) {
      // Measure the loop curvature over a short window: a tight turnaround loop is shorter than the ±6 m
      // corner window, which would average the U-turn heading change back to zero.
      const kap = Math.abs(kappaAt(line, svals[i], total, 1.5));
      // turnaround stays grip- and yaw-rate-limited, so the car can hold the loop radius
      v[i] = Math.min(vMax, Math.sqrt(grip / Math.max(kap, 1e-4) + 25), (S.sim.yawMax * 0.9) / Math.max(kap, 1e-4));
    } else if (cornerMark[i] && cumTurnDeg[i] >= S.straightCumDeg) {
      const kap = Math.abs(ks[i]);
      const lim = Math.min(vMax, Math.sqrt(grip / Math.max(kap, 1e-4) + 25));
      // Tight corners also obey the yaw-rate limit measured over a short window: the arcade corner floor
      // must not push a tight bend or 180° one-way turn faster than the car can turn in.
      const kapShort = Math.abs(kappaAt(line, svals[i], total, 1.5));
      const yawCap = (S.sim.yawMax * 0.9) / Math.max(kapShort, 1e-4);
      v[i] = Math.min(Math.max(lim, floorV), yawCap);
    } else {
      // Straightaways and sub-40° bends: full straight-line speed; the late braking ramp below sets entry speed.
      v[i] = vMax;
    }
  }
  // Slow zone into the turnaround: the car must already be at the loop speed before the tight loop starts
  // (the pure-pursuit car cannot brake late enough once the loop begins).
  let turnCap = vMax;
  for (let i = 0; i < n; i++) if (inTurn(svals[i])) turnCap = Math.min(turnCap, v[i]);
  for (let i = 0; i < n; i++) {
    if (svals[i] >= sPin - 10 && svals[i] <= sPout + 2 && v[i] > turnCap) v[i] = turnCap;
  }
  // late-braking ramps: hold straight-line speed, then brake over lateBrake m into the corner entry speed
  for (const g of corners) {
    const sEntry = svals[g.i0], entryV = v[g.i0];
    if (sEntry < 1 || entryV >= vMax - 0.05) continue;
    const decel = clamp((vMax * vMax - entryV * entryV) / (2 * lateBrake), 2, S.brakeMax);
    for (let i = g.i0 - 1; i >= 0; i--) {
      const dist = sEntry - svals[i];
      if (dist > lateBrake) break;
      const cap = Math.sqrt(entryV * entryV + 2 * decel * dist);
      if (cap < v[i]) v[i] = cap;
    }
  }
  // latest possible braking, then acceleration, keeps the profile physically followable by the 30 m/s² cars
  for (let i = n - 2; i >= 0; i--) {
    const ds = svals[i + 1] - svals[i];
    v[i] = Math.min(v[i], Math.sqrt(v[i + 1] * v[i + 1] + 2 * S.brakeMax * ds));
  }
  for (let i = 1; i < n; i++) {
    const ds = svals[i] - svals[i - 1];
    v[i] = Math.min(v[i], Math.sqrt(v[i - 1] * v[i - 1] + 2 * S.accelMax * ds));
  }
  const wps = [];
  for (let i = 0; i < n; i++) {
    const s = svals[i];
    line.sample(s, p);
    const ds = i + 1 < n ? svals[i + 1] - s : 0;
    const brake = ds > 0 && v[i] > v[i + 1] ? Math.max(0, (v[i] * v[i] - v[i + 1] * v[i + 1]) / (2 * ds)) : 0;
    const kap = Math.abs(ks[i]) < 0.006 ? 0 : ks[i];
    wps.push({ s, x: p.x, z: p.z, targetSpeed: v[i], brake, apex: kap });
  }
  return { wps, svals, vs: v, corners: corners.length };
}

/** Split the track's waypoints into the three Approved Routes List legs. */
function splitLegs(track, profile) {
  const { sPin, sPout } = track;
  const out = [], turn = [], ret = [];
  const total = track.line.length;
  const row = (w) => ({ x: +w.x.toFixed(2), z: +w.z.toFixed(2), targetSpeed: +w.targetSpeed.toFixed(2), brake: +w.brake.toFixed(2), apex: +w.apex.toFixed(4) });
  for (const w of profile.wps) {
    const r = row(w);
    if (w.s <= sPin + 0.5) out.push(r);
    else if (w.s < sPout - 0.5) turn.push(r);
    else ret.push(r);
  }
  // guarantee every leg has at least two waypoints even on a very short loop
  const at = (s) => {
    const p = track.line.sample(clamp(s, 0, total), {});
    return { x: +p.x.toFixed(2), z: +p.z.toFixed(2), targetSpeed: +speedAt(profile, s).toFixed(2), brake: 0, apex: 0 };
  };
  if (out.length < 2) out.push(at(sPin));
  if (turn.length < 2) turn.push(at((sPin + sPout) / 2));
  if (ret.length < 2) ret.push(at(total));
  return { outboundWaypoints: out, turnaroundWaypoints: turn, returnWaypoints: ret };
}

/** Interpolated target speed along a waypoint speed profile. */
function speedAt(profile, s) {
  const { svals, vs } = profile;
  const n = svals.length;
  if (s <= svals[0]) return vs[0];
  if (s >= svals[n - 1]) return vs[n - 1];
  let lo = 0, hi = n - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (svals[mid] <= s) lo = mid; else hi = mid;
  }
  const u = (s - svals[lo]) / (svals[hi] - svals[lo] || 1);
  return vs[lo] + (vs[hi] - vs[lo]) * u;
}

/** Fast-forward one trial along its baked spline; flags wall collisions, stalls, off-route and out-of-bounds. */
function simulateTrial(map, world, track, profile, pace = BAKER.sim.pace ?? 1) {
  const S = BAKER.sim;
  const line = track.line, total = line.length;
  const res = {}, samp = {};
  const dt = S.dt;
  const start = line.sample(0, {});
  let x = start.x, z = start.z;
  let yaw = Math.atan2(start.dx, start.dz);
  let v = 0, w = 0, s = 0, t = 0;
  let lastProgressT = 0, lastProgressS = 0;
  const flags = { wall: false, stall: false, oob: false, offRoute: false, timeout: false };
  const circles = S.offsets;
  let minDist = 0;
  while (t < BAKER.sim.maxTime) {
    t += dt;
    if (s >= total - 2) break;
    // target speed from the baked profile at the current arc position (x pace for top-rank validation)
    const vt = speedAt(profile, s) * pace;
    if (v < vt) v = Math.min(vt, v + S.accel * Math.max(0.25, 1 - (v / S.top) ** 2) * dt);
    else v = Math.max(vt, v - S.brake * dt);
    // pure-pursuit lookahead along the spline (same smooth lookahead as ai-pilot.js routes)
    const look = clamp(S.lookBase + v * S.lookSpeed, S.lookMin, S.lookMax);
    let ax, az;
    if (s + look <= total) {
      line.sample(s + look, samp);
      ax = samp.x; az = samp.z;
    } else {
      line.sample(total, samp);
      const extra = s + look - total;
      ax = samp.x + samp.dx * extra; az = samp.z + samp.dz * extra;
    }
    const wantYaw = Math.atan2(ax - x, az - z);
    const dh = wrap(wantYaw - yaw);
    const wMax = Math.min(S.yawMax, S.latGrip / Math.max(4, Math.abs(v)), Math.abs(v) / (S.minTurnRadius ?? 3.5) + 0.05);
    const wT = clamp(dh * S.steerGain, -wMax, wMax);
    w += (wT - w) * Math.min(1, dt * S.steerRate);
    yaw += w * dt;
    x += Math.sin(yaw) * v * dt;
    z += Math.cos(yaw) * v * dt;
    // progress: nearest point on the spline in a forward window
    const hi = Math.min(total, s + Math.max(10, v * dt * 3 + 6));
    let bestS = s, bd = Infinity;
    for (let q = Math.max(0, s - 3); q <= hi; q += 2) {
      line.sample(q, samp);
      const dq = (samp.x - x) ** 2 + (samp.z - z) ** 2;
      if (dq < bd) { bd = dq; bestS = q; }
    }
    for (let q = Math.max(0, bestS - 2); q <= Math.min(total, bestS + 2); q += 0.25) {
      line.sample(q, samp);
      const dq = (samp.x - x) ** 2 + (samp.z - z) ** 2;
      if (dq < bd) { bd = dq; bestS = q; }
    }
    if (bestS > s) s = bestS;
    minDist = Math.sqrt(bd);
    if (minDist > (S.maxOff ?? 16)) flags.offRoute = true;
    // bounds
    if (!bakeInBounds(map, x, z)) { flags.oob = true; break; }
    // wall collisions (three body circles, like traffic.js)
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    for (const off of circles) {
      if (world.resolveCircle(x + fx * off, z + fz * off, S.radius, res).hit) { flags.wall = true; flags.wallAt = { t: +t.toFixed(2), s: +s.toFixed(1), x: +x.toFixed(1), z: +z.toFixed(1) }; break; }
    }
    if (flags.wall) break;
    // stall: no forward progress for 2.6 s, or still slow after launch
    if (s > lastProgressS + 2.5) { lastProgressS = s; lastProgressT = t; }
    else if (t - lastProgressT > 2.6) { flags.stall = true; break; }
    if (t > 3 && v < 0.6) { flags.stall = true; break; }
    if (t > BAKER.sim.maxTime - 1e-6) flags.timeout = true;
  }
  const clean = !flags.wall && !flags.stall && !flags.oob && !flags.offRoute && !flags.timeout && s >= total - 2.5;
  if (!clean && !flags.timeout && s < total - 2.5 && !flags.wall && !flags.stall && !flags.oob && !flags.offRoute) flags.timeout = true;
  return { clean, time: clean ? t : Infinity, flags, endS: s, dist: minDist };
}

/** Deterministic hash of a route set and landmark pair for the bake seed. */
function seedFor(startId, turnId, routeSet = 'legalGpsRoute') {
  let h = 2166136261 >>> 0;
  for (const ch of `bake:${routeSet}:${startId}->${turnId}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

/** Normalize static prop colliders from an array or a built city (city.poles.list). */
function normalizeStaticProps(opts) {
  if (Array.isArray(opts.staticProps)) return opts.staticProps;
  if (opts.city?.poles?.list) {
    return opts.city.poles.list.map((p) => ({
      x: p.x, z: p.z,
      r: p.col?.r ?? (p.kind === 'signal' ? 0.35 : 0.3),
      kind: p.kind,
    }));
  }
  return null;
}

/**
 * Bake one Out-and-Back route set: run 400–500 fast-forwarded simulations and return the fastest clean
 * spline for the selected seed mode (legalGpsRoute or outlawDirectRoute) plus trial statistics.
 *
 * Legal seeding follows the civilian GPS directed road graph (one-way flags obeyed, no illegal immediate
 * U-turn). Outlaw seeding uses pure physical road geometry (one-way flags and turn restrictions ignored).
 * Optimization is hazard-isolated: the bake world contains static map geometry and solid street-prop
 * colliders (lamps, traffic lights, poles) only. Random police roadblocks and dynamic traffic are never
 * added during optimization; they are exercised by the separate multi-session validation pass.
 *
 * @param {object} map prepared map (loadChicagoMap in the browser, prepareMap in Node)
 * @param {string} startId Start/Finish landmark id (map.landmarks kind or id)
 * @param {string} turnId Turnaround landmark id
 * @param {{ trials?: number, seed?: number, routeSet?: 'legalGpsRoute' | 'outlawDirectRoute', staticProps?: Array<{x:number,z:number,r?:number,kind?:string}>, city?: object }} [opts]
 */
export function bakeRoute(map, startId, turnId, opts = {}) {
  const routeSet = opts.routeSet ?? 'legalGpsRoute';
  const def = ROUTE_SET_DEFS[routeSet];
  if (!def) throw new Error(`Unknown route set: ${routeSet}`);
  const legal = routeSet === 'legalGpsRoute';
  const trials = clamp(Math.floor(opts.trials ?? BAKER.iterations), BAKER.minIterations, BAKER.maxIterations);
  const a = resolveBakeSpot(map, startId);
  const b = resolveBakeSpot(map, turnId);
  if (!a) throw new Error(`Unknown or out-of-bounds start landmark: ${startId}`);
  if (!b) throw new Error(`Unknown or out-of-bounds turnaround landmark: ${turnId}`);
  if (a.node.id === b.node.id) throw new Error(`Start and turnaround landmarks share a junction: ${startId} / ${turnId}`);
  const graph = bakeGraph(map, { legal });
  const staticProps = normalizeStaticProps(opts);
  const world = bakeWorld(map, staticProps);
  const seedSteps = (fromNode, toNode, label) => {
    // Heading-aware search: both route sets use the same turn-penalised edge-state Dijkstra. Legal mode's
    // graph already obeys one-way flags; outlaw mode takes both ways down each street but still refuses
    // mid-route U-turns and staircase ziggzags through the turn penalties.
    const steps = turnAwarePathSteps(graph, fromNode.id, toNode.id);
    if (!steps) throw new Error(`No ${legal ? 'legal ' : ''}road route ${label} (${startId} -> ${turnId})`);
    return steps;
  };
  const outSteps = seedSteps(a.node, b.node, 'outbound');
  const outBase = makeBranch(map, a.node, outSteps, 'base');
  const retSteps = seedSteps(b.node, a.node, 'return');
  const retBase = makeBranch(map, b.node, retSteps, 'base');
  const baseLen = outBase.len + retBase.len;
  if (baseLen < BAKER.minDistanceMeters) {
    throw new Error(`Route ${startId} -> ${turnId} is ${Math.round(baseLen)} m total out-and-back, under the ${BAKER.minDistanceMeters} m minimum`);
  }
  for (const [legName, legLen] of [['outbound', outBase.len], ['return', retBase.len]]) {
    if (legLen < BAKER.minOneWayMeters) {
      throw new Error(`Route ${startId} -> ${turnId} ${legName} base leg is ${Math.round(legLen)} m, under the ${BAKER.minOneWayMeters} m one-way minimum`);
    }
  }
  const seed = opts.seed ?? seedFor(startId, turnId, routeSet);
  const cornerFloorMax = opts.cornerFloorMax ?? BAKER.cornerFloorMax;
  const outVariants = buildVariants(map, graph, world, a.node, b.node, outBase, seed);
  const retVariants = buildVariants(map, graph, world, b.node, a.node, retBase, seed + 7919);
  const rng = mulberry32(seed ^ 0x51ed270b);
  const stats = {
    routeSet, seedMode: def.seedMode, iterations: trials,
    onewayRule: def.onewayRule, turnRule: def.turnRule,
    seedLegs: { outboundMeters: Math.round(outBase.len * 10) / 10, returnMeters: Math.round(retBase.len * 10) / 10 },
    turnMetrics: { outbound: stepTurnMetrics(outSteps), return: stepTurnMetrics(retSteps) },
    turnPenalty: { ...BAKER.turnPenalty },
    trials: 0, clean: 0, wall: 0, wallBuild: 0, wallSim: 0, stall: 0, oob: 0, offRoute: 0, timeout: 0, oneWay: 0,
    exploreTrials: 0, mutateTrials: 0, mutateTop: BAKER.mutateTop,
    outVariants: outVariants.map((v) => v.tag), retVariants: retVariants.map((v) => v.tag), cleanTimes: [],
    hazardIsolation: {
      policeRoadblocks: false,
      dynamicTraffic: false,
      staticProps: !!staticProps,
      staticPropCount: staticProps?.length ?? 0,
      corridorLock: BAKER.corridorLock,
    },
  };
  let best = null;
  const elites = []; // fastest clean runs, sorted fastest first; the top 5 seed the mutation stage
  const exploreN = Math.min(trials, Math.max(20, Math.round(trials * BAKER.exploreShare)));
  const randomParams = () => ({
    // out-in-out lateral search across the full drivable width, up to the curb / apex
    outsideLat: BAKER.apexMin + rng() * (BAKER.apexMax - BAKER.apexMin),
    apexLat: BAKER.apexMin + rng() * (BAKER.apexMax - BAKER.apexMin),
    lateBrake: BAKER.lateBrakeMin + rng() * (BAKER.lateBrakeMax - BAKER.lateBrakeMin),
    cornerFloor: BAKER.cornerFloorMin + rng() * (cornerFloorMax - BAKER.cornerFloorMin),
    cut: 10 + rng() * 11, // 10–21 m corner giveaway
    turnRadius: 9 + rng() * 13, // 9–22 m turnaround loop placement
    turnSide: rng() < 0.5 ? 1 : -1,
    vMax: 43.0 + rng() * 1.0, // 43–44 m/s straight-line target (tuner-class top speed)
  });
  const pickBranch = (variants) => (variants.length > 1 ? variants[1 + ((rng() * (variants.length - 1)) | 0)] : variants[0]);
  const mutate = (parent) => {
    const p = { ...parent.params };
    const nMut = 1 + ((rng() * 3) | 0);
    for (let k = 0; k < nMut; k++) {
      switch ((rng() * 8) | 0) {
        case 0: p.outsideLat = clamp(p.outsideLat + (rng() * 2 - 1) * 0.5, BAKER.apexMin, BAKER.apexMax); break;
        case 1: p.apexLat = clamp(p.apexLat + (rng() * 2 - 1) * 0.5, BAKER.apexMin, BAKER.apexMax); break;
        case 2: p.lateBrake = clamp(p.lateBrake + (rng() * 2 - 1) * 3, BAKER.lateBrakeMin, BAKER.lateBrakeMax); break;
        case 3: p.cornerFloor = clamp(p.cornerFloor + (rng() * 2 - 1) * 0.05, BAKER.cornerFloorMin, cornerFloorMax); break;
        case 4: p.cut = clamp(p.cut + (rng() * 2 - 1) * 2.5, 8, 23); break;
        case 5: p.turnRadius = clamp(p.turnRadius + (rng() * 2 - 1) * 2.2, 8, 22); break;
        case 6: p.turnSide = rng() < 0.5 ? p.turnSide : -p.turnSide; break;
        default: p.vMax = clamp(p.vMax + (rng() * 2 - 1) * 0.4, 42.8, 44); break;
      }
    }
    return {
      params: p,
      outBranch: rng() < 0.15 ? pickBranch(outVariants) : parent.outBranch,
      retBranch: rng() < 0.15 ? pickBranch(retVariants) : parent.retBranch,
    };
  };
  const runTrial = (params, outBranch, retBranch, source) => {
    stats.trials++;
    let track, profile;
    try {
      track = buildTrack(map, world, outBranch, retBranch, params);
      if (!track) { stats.wall++; stats.wallBuild++; return; }
      profile = buildWaypoints(track, params);
    } catch {
      stats.oob++;
      return;
    }
    const sim = simulateTrial(map, world, track, profile);
    if (!sim.clean) {
      if (sim.flags.wall) { stats.wall++; stats.wallSim++; if (!stats.wallAt) stats.wallAt = sim.flags.wallAt; }
      else if (sim.flags.stall) stats.stall++;
      else if (sim.flags.oob) stats.oob++;
      else if (sim.flags.offRoute) stats.offRoute++;
      else stats.timeout++;
      return;
    }
    // One-way distance band is checked on the baked racing line (corner cuts can shorten the base street
    // path by 15–20%, so the pre-bake base leg length is not the manifest one-way distance).
    // Match audit-routes.js: the one-way band applies to the outbound leg and to half the total distance
    // (the return leg can be a little shorter when one-way streets route the trip back differently).
    const trialLegs = splitLegs(track, profile);
    const outLen = polyLen(trialLegs.outboundWaypoints.map((w) => [w.x, w.z]));
    const halfLen = polyLen([...trialLegs.outboundWaypoints, ...trialLegs.turnaroundWaypoints, ...trialLegs.returnWaypoints].map((w) => [w.x, w.z])) / 2;
    if (outLen < BAKER.minOneWayMeters || outLen > BAKER.maxOneWayMeters || halfLen < BAKER.minOneWayMeters || halfLen > BAKER.maxOneWayMeters) {
      stats.oneWay++;
      return;
    }
    stats.clean++;
    stats.cleanTimes.push(sim.time);
    const rec = {
      time: sim.time, track, profile, params, outBranch, retBranch, source,
      outBranchTag: outBranch.tag, retBranchTag: retBranch.tag,
    };
    if (!best || sim.time < best.time) best = rec;
    // keep the top 5 fastest clean runs (deterministic order, no duplicates)
    let at = elites.length;
    while (at > 0 && elites[at - 1].time > rec.time) at--;
    elites.splice(at, 0, rec);
    if (elites.length > BAKER.mutateTop) elites.length = BAKER.mutateTop;
  };
  for (let ti = 0; ti < trials; ti++) {
    if (ti < exploreN || !elites.length) {
      stats.exploreTrials++;
      // distribute branch choices: enough base/base trials to guarantee cleanliness, then mix in branches
      const useBranch = ti >= Math.min(20, Math.floor(trials * 0.35));
      const outBranch = useBranch ? pickBranch(outVariants) : outVariants[0];
      const retBranch = useBranch ? pickBranch(retVariants) : retVariants[0];
      runTrial(randomParams(), outBranch, retBranch, 'explore');
    } else {
      stats.mutateTrials++;
      // mutate the top 5 fastest clean runs (rank-biased) for the remaining trials
      const idx = Math.min(elites.length - 1, Math.floor(rng() * rng() * elites.length));
      const m = mutate(elites[idx]);
      runTrial(m.params, m.outBranch, m.retBranch, 'mutate');
    }
  }
  if (!best) {
    throw new Error(`No clean trial in ${trials} runs for ${routeSet} ${startId} -> ${turnId} (wall ${stats.wall} [build ${stats.wallBuild}, sim ${stats.wallSim}${stats.wallAt ? ` at ${JSON.stringify(stats.wallAt)}` : ''}], stall ${stats.stall}, oob ${stats.oob}, off-route ${stats.offRoute}, one-way ${stats.oneWay}, timeout ${stats.timeout})`);
  }
  // The manifest benchmark is the clean time at the base 1.00× target speed (not the 1.04× validation pace).
  const bench = simulateTrial(map, world, best.track, best.profile, 1);
  const bestCleanTime = bench.clean ? bench.time : best.time / (BAKER.sim.pace ?? 1);
  const legs = splitLegs(best.track, best.profile);
  const entry = {
    ...def,
    iterations: trials,
    distanceMeters: Math.round(best.track.line.length * 10) / 10,
    bestCleanTimeSec: Math.round(bestCleanTime * 100) / 100,
    outboundWaypoints: legs.outboundWaypoints,
    turnaroundWaypoints: legs.turnaroundWaypoints,
    returnWaypoints: legs.returnWaypoints,
  };
  stats.bestTime = entry.bestCleanTimeSec;
  stats.distanceMeters = entry.distanceMeters;
  stats.winning = { source: best.source, outBranch: best.outBranchTag, retBranch: best.retBranchTag, ...best.params };
  stats.corners = best.profile.corners ?? 0;
  stats.elites = elites.map((e) => ({ time: +e.time.toFixed(2), source: e.source, params: e.params }));
  stats.cleanTimes.sort((p, q) => p - q);
  return { entry, stats, startAnchor: { x: +a.anchor.x.toFixed(2), z: +a.anchor.z.toFixed(2) }, turnaroundAnchor: { x: +b.anchor.x.toFixed(2), z: +b.anchor.z.toFixed(2) } };
}

// --- point-to-point route bake (Story Mode getaway routes) -----------------------------------------------
/** Nearest point on an [[x,z]…] polyline to (x,z), with its arc length from pts[0]. */
function projectOnPts(pts, x, z) {
  let best = null, acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, len = Math.sqrt(l2);
    const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
    const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
    if (!best || d < best.d) best = { x: px, z: pz, d, s: acc + len * t };
    acc += len;
  }
  return best;
}

/** Points of `pts` from arc length s0 along it to the end. */
function trimPtsFrom(pts, s0) {
  if (s0 <= 0.01) return pts.map((p) => [p[0], p[1]]);
  return trimPolyline(pts, s0, polyLen(pts));
}

/** Part of `edge` from one endpoint (edge.a when fromA, else edge.b) to the point nearest (tx, tz). */
function edgePtsToTarget(edge, fromA, tx, tz) {
  const pts = fromA ? edge.pts : edge.pts.slice().reverse();
  const proj = projectOnPts(pts, tx, tz);
  const out = [[pts[0][0], pts[0][1]]];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const seg = Math.hypot(bx - ax, bz - az);
    if (seg < 1e-6) continue;
    if (acc + seg >= proj.s - 0.05) {
      const t = clamp((proj.s - acc) / seg, 0, 1);
      out.push([ax + (bx - ax) * t, az + (bz - az) * t]);
      break;
    }
    out.push([bx, bz]);
    acc += seg;
  }
  return out;
}

/**
 * Bake a one-way point-to-point route `from` → `to` (world points `{x,z}`) with the same hazard-isolated
 * route-baking algorithm as the approved race courses: heading-aware seed path on the bake graph, Out-In-Out
 * corner cutting, smoothing, curvature-based speed profile and fast-forwarded validation trials.
 * Used by Story Mode's getaway car; it needs no landmark ids and keeps the exact target point as the end.
 */
export function bakePointRoute(map, from, to, opts = {}) {
  const trials = clamp(Math.floor(opts.trials ?? 160), 20, BAKER.maxIterations);
  const legal = opts.legal ?? false; // outlaw seed: a fleeing suspect ignores one-ways and turn bans
  const closedEdges = opts.closedEdges ?? null; // roads closed by an active roadblock (not used as transit edges)
  const blockedPoint = opts.blockedPoint ?? null; // point test for the closed stretch on the target street
  const graph = bakeGraph(map, { legal, closedEdges });
  const staticProps = normalizeStaticProps(opts);
  const world = bakeWorld(map, staticProps);
  const clear = makeClear(map, world, 1.8);
  const clearJoin = makeClear(map, world, 1.4);

  // nearest drivable street edge to the target point
  let targetEdge = null;
  for (const e of map.edges) {
    if (e.minor || e.closed || !e.ai || e.len < 8) continue;
    const proj = projectOnPts(e.pts, to.x, to.z);
    if (!targetEdge || proj.d < targetEdge.d) targetEdge = { edge: e, d: proj.d };
  }
  if (!targetEdge) throw new Error('bakePointRoute: no drivable street near the target');
  const tEdge = targetEdge.edge;

  // start nodes near `from`; try both ends of the target street and keep the shortest clean seed.
  const startNodes = map.nodes
    .filter((n) => graph.out[n.id]?.length)
    .map((n) => ({ n, d: Math.hypot(n.x - from.x, n.z - from.z) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 4)
    .map((q) => q.n);
  let seed = null;
  for (const startNode of startNodes) {
    for (const fromA of [true, false]) {
      const steps = turnAwarePathSteps(graph, startNode.id, fromA ? tEdge.a : tEdge.b);
      if (!steps) continue;
      const base = stepsToPts(map, startNode, steps);
      const approach = edgePtsToTarget(tEdge, fromA, to.x, to.z);
      // Reject an approach that would cross the active roadblock on the target street.
      if (blockedPoint && approach.some(([x, z]) => blockedPoint(x, z))) continue;
      for (const q of approach) {
        const last = base[base.length - 1];
        if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 0.4) base.push(q);
      }
      const pj = projectOnPts(base, from.x, from.z);
      if (!pj || pj.d > 50 || pj.s > polyLen(base) * 0.6) continue;
      const trimmed = trimPtsFrom(base, pj.s);
      const pts = [];
      const add = (x, z) => {
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(x - last[0], z - last[1]) > 0.4) pts.push([x, z]);
      };
      // start exactly at `from` when a short clear join can reach the seed line
      const first = trimmed[0];
      if (pj.d <= 0.3) { add(from.x, from.z); }
      else {
        let joinClear = true;
        const n = Math.ceil(pj.d / 1.5);
        for (let i = 0; i < n; i++) {
          const t = i / Math.max(1, n);
          if (!clearJoin(from.x + (first[0] - from.x) * t, from.z + (first[1] - from.z) * t)) { joinClear = false; break; }
        }
        if (joinClear) add(from.x, from.z);
      }
      for (const q of trimmed) add(q[0], q[1]);
      add(to.x, to.z); // end exactly on the mission's target transform
      const len = polyLen(pts);
      if (len < 60) continue;
      if (!seed || len < seed.len) seed = { pts, len, startNode };
    }
  }
  if (!seed) throw new Error('bakePointRoute: no road route between the start and target points');

  // optimization trials (same hazard-isolated search as the approved-route baker)
  const seedNum = opts.seed ?? (() => {
    let h = 2166136261 >>> 0;
    for (const ch of `pt:${from.x.toFixed(1)},${from.z.toFixed(1)}->${to.x.toFixed(1)},${to.z.toFixed(1)}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  })();
  const rng = mulberry32(seedNum ^ 0x51ed270b);
  const randomParams = () => ({
    outsideLat: BAKER.apexMin + rng() * (BAKER.apexMax - BAKER.apexMin),
    apexLat: BAKER.apexMin + rng() * (BAKER.apexMax - BAKER.apexMin),
    lateBrake: BAKER.lateBrakeMin + rng() * (BAKER.lateBrakeMax - BAKER.lateBrakeMin),
    cornerFloor: BAKER.cornerFloorMin + rng() * (BAKER.cornerFloorMax - BAKER.cornerFloorMin),
    cut: 10 + rng() * 11,
    vMax: 43.0 + rng() * 1.0,
  });
  const mutate = (p) => {
    const q = { ...p }, n = 1 + ((rng() * 3) | 0);
    for (let k = 0; k < n; k++) {
      switch ((rng() * 6) | 0) {
        case 0: q.outsideLat = clamp(q.outsideLat + (rng() * 2 - 1) * 0.5, BAKER.apexMin, BAKER.apexMax); break;
        case 1: q.apexLat = clamp(q.apexLat + (rng() * 2 - 1) * 0.5, BAKER.apexMin, BAKER.apexMax); break;
        case 2: q.lateBrake = clamp(q.lateBrake + (rng() * 2 - 1) * 3, BAKER.lateBrakeMin, BAKER.lateBrakeMax); break;
        case 3: q.cornerFloor = clamp(q.cornerFloor + (rng() * 2 - 1) * 0.05, BAKER.cornerFloorMin, BAKER.cornerFloorMax); break;
        case 4: q.cut = clamp(q.cut + (rng() * 2 - 1) * 2.5, 8, 23); break;
        default: q.vMax = clamp(q.vMax + (rng() * 2 - 1) * 0.4, 42.8, 44); break;
      }
    }
    return q;
  };
  const stats = { trials: 0, clean: 0, wall: 0, stall: 0, offRoute: 0, timeout: 0, seedLength: Math.round(seed.len), waypoints: 0 };
  let best = null;
  const elites = [];
  const runTrial = (params) => {
    stats.trials++;
    let line, dense, profile, track;
    try {
      const cut = cutCorners(seed.pts, params.cut, params.outsideLat, params.apexLat, clear);
      dense = smoothPts(resamplePts(cut, 2.5), 2);
      const flat = [];
      for (const p of dense) flat.push(p[0], p[1]);
      line = new Polyline(flat);
      if (!lineClear(line, clear)) { stats.wall++; return; }
      if (BAKER.corridorLock) {
        const p = {};
        for (let s = 0; s <= line.length; s += 2.5) {
          line.sample(s, p);
          if (distToPts(p.x, p.z, seed.pts) > BAKER.corridorMax + 4) { stats.offRoute++; return; }
        }
      }
      track = { line, dense, sPin: -100, sPout: -100, pin: null, pout: null, node: { x: to.x, z: to.z }, params };
      profile = buildWaypoints(track, params);
    } catch { stats.wall++; return; }
    const sim = simulateTrial(map, world, track, profile);
    if (!sim.clean) {
      if (sim.flags.wall) stats.wall++;
      else if (sim.flags.stall) stats.stall++;
      else if (sim.flags.offRoute) stats.offRoute++;
      else stats.timeout++;
      return;
    }
    stats.clean++;
    const rec = { time: sim.time, track, profile, params };
    if (!best || sim.time < best.time) best = rec;
    let at = elites.length;
    while (at > 0 && elites[at - 1].time > rec.time) at--;
    elites.splice(at, 0, rec);
    if (elites.length > BAKER.mutateTop) elites.length = BAKER.mutateTop;
  };
  const exploreN = Math.max(20, Math.round(trials * BAKER.exploreShare));
  for (let ti = 0; ti < trials; ti++) {
    if (ti < exploreN || !elites.length) runTrial(randomParams());
    else runTrial(mutate(elites[Math.min(elites.length - 1, Math.floor(rng() * rng() * elites.length))].params));
  }
  if (!best) {
    // fall back to the uncut seed line with the default profile so the mission always has a route
    const dense = smoothPts(resamplePts(seed.pts, 2.5), 2);
    const flat = [];
    for (const p of dense) flat.push(p[0], p[1]);
    const line = new Polyline(flat);
    const params = { outsideLat: 5, apexLat: 5, lateBrake: 11, cornerFloor: 0.85, cut: 10, vMax: 43 };
    const track = { line, dense, sPin: -100, sPout: -100, pin: null, pout: null, node: { x: to.x, z: to.z }, params };
    best = { time: Infinity, track, profile: buildWaypoints(track, params), params };
  }
  const { line } = best.track;
  const waypoints = best.profile.wps.map((w) => ({
    x: +w.x.toFixed(2), z: +w.z.toFixed(2), targetSpeed: +w.targetSpeed.toFixed(2),
    brake: +w.brake.toFixed(2), apex: +w.apex.toFixed(4),
  }));
  stats.waypoints = waypoints.length;
  return {
    waypoints,
    distanceMeters: Math.round(line.length * 10) / 10,
    bestCleanTimeSec: Number.isFinite(best.time) ? Math.round(best.time * 100) / 100 : null,
    seedStartNode: seed.startNode.id,
    stats,
  };
}

/**
 * Dual bake one approved course: 400–500 iterations for legalGpsRoute and 400–500 iterations for
 * outlawDirectRoute, returned as one Approved Routes List entry holding both route sets.
 */
export function bakeDualRoute(map, startId, turnId, opts = {}) {
  const trials = clamp(Math.floor(opts.trials ?? BAKER.iterations), BAKER.minIterations, BAKER.maxIterations);
  const legal = bakeRoute(map, startId, turnId, { ...opts, trials, routeSet: 'legalGpsRoute' });
  const outlaw = bakeRoute(map, startId, turnId, { ...opts, trials, routeSet: 'outlawDirectRoute' });
  const entry = {
    id: `${startId}-to-${turnId}`,
    startLandmarkId: startId,
    turnaroundLandmarkId: turnId,
    startAnchor: legal.startAnchor,
    turnaroundAnchor: legal.turnaroundAnchor,
    approved: true,
    legalGpsRoute: legal.entry,
    outlawDirectRoute: outlaw.entry,
  };
  return {
    entry,
    stats: {
      trials,
      iterations: trials,
      legalGpsRoute: legal.stats,
      outlawDirectRoute: outlaw.stats,
    },
  };
}
