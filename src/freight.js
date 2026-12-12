// freight.js — the diorama's edge. Along the west, north and south map edges (the east is the lake) a
// Chicago-style freight corridor runs on a concrete embankment: retaining walls with pilasters and a coping,
// ballast, two tracks, steel through-girder bridges over the river, rounded corners and tunnel portals at
// the lakefront ends. Streets stop short of it — kerbed off and barricaded, the big ones vanishing into dark
// viaduct openings under steel girders — and a low-poly freight train trundles along it. Beyond, a clean
// plinth lip frames the model. All static geometry goes through the shared builder; only the train moves.
import * as THREE from 'three';
import { PALETTE, vehicleMaterial } from './materials.js';
import { SLAB_H, WATER_Y, inRing, FRINGE } from './mapData.js';
import { groundAt } from './terrain.js';
import { Polyline } from './path.js';
import { PartBuilder, LAMP } from './car.js';

// band width, embankment height, inner-corner radius, road set-back from the wall, track offsets from the edge
export const RAIL = { W: 16, H: 4.6, F: 46, PAD: 1.6, tracks: [5, 10.5] };
const C = {
  wall: '#aaa4bb', pilaster: '#9f99b2', coping: '#d3cede', ballast: '#8e869c', bed: '#a09aae', tie: '#5b4b48', rail: '#d2d4de',
  steel: '#4d5468', steel2: '#636b80', pier: '#b3adc3', void: '#16131e', portal: '#bcb6ca', stripeW: '#f5f3f7', stripeR: '#e2552e',
  lip: '#463f6c', lipTop: '#e8e2f3', post: '#d6d2e0',
};
const polyLen = (pts) => { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; };
const ringArea = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); };

/** Sutherland–Hodgman: keep the part of a ring where f(p) ≥ 0 (f linear). */
function clipRing(ring, f) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length], fp = f(p), fq = f(q);
    if (fp >= 0) out.push(p);
    if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  }
  return out;
}

// --- 1. the corridor, and the road network / buildings trimmed back from it (before anything is built) ----
export function prepFreight(map) {
  const b = map.bounds, { W, F, PAD } = RAIL;
  const X0 = b.minX + W, Z0 = b.minZ + W, Z1 = b.maxZ - W;
  const waterAt = (x, z) => map.water.find((p) => inRing(x, z, p.outer));
  /** Land / water runs along a line (2 m steps). */
  const runs = (pt, s0, s1) => {
    const out = [];
    let cur = null;
    for (let s = s0; s <= s1; s += 2) {
      const [x, z] = pt(s), k = waterAt(x, z) ? 'water' : 'land';
      if (!cur || cur.k !== k) { if (cur) out.push(cur); cur = { k, s0: s, s1: s }; }
      cur.s1 = s;
    }
    if (cur) out.push(cur);
    return out;
  };
  // how far the corridor runs along the north and south edges: to the lakefront (the first long stretch of
  // water); shorter water crossings are the river, which it bridges
  const along = (z) => {
    const r = runs((s) => [s, z], b.minX, b.maxX);
    const end = r.find((q) => q.k === 'water' && q.s1 - q.s0 > 150);
    const land = end ? end.s0 - 2 : b.maxX;
    return { land, river: r.filter((q) => q.k === 'water' && q.s0 < land).map((q) => [q.s0 - 1, q.s1 + 1]) };
  };
  const north = along(b.minZ + W / 2), south = along(b.maxZ - W / 2);
  const west = { river: runs((s) => [b.minX + W / 2, s], b.minZ, b.maxZ).filter((q) => q.k === 'water').map((q) => [q.s0 - 1, q.s1 + 1]) };
  const fr = (map.freight = {
    ...RAIL, b, X0, Z0, Z1,
    nLand: north.land, sLand: south.land, // corridor ends (the shore)
    nEnd: north.land - 28, sEnd: south.land - 28, // tunnel portal faces
    river: { west: west.river, north: north.river, south: south.river },
    ends: [], // where streets now stop short of the wall
  });
  /** Is (x, z) in the corridor (pad = extra margin into the city)? */
  fr.inside = (x, z, pad = 0) => {
    if (x < X0 + pad) return true;
    if (z < Z0 + pad && x < fr.nLand) return true;
    if (z > Z1 - pad && x < fr.sLand) return true;
    const cx = X0 + F;
    if (x < cx && z < Z0 + F && Math.hypot(x - cx, z - (Z0 + F)) > F - pad) return true;
    if (x < cx && z > Z1 - F && Math.hypot(x - cx, z - (Z1 - F)) > F - pad) return true;
    return false;
  };

  /** Distance from (x, z) to the embankment's inner face (the wall you drive beside): the camera looks
   *  straight down as you get close to it. */
  fr.wallDist = (x, z) => {
    let d = Infinity;
    const seg = (ax, az, bx, bz) => {
      const ux = bx - ax, uz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz)));
      d = Math.min(d, Math.hypot(x - ax - ux * t, z - az - uz * t));
    };
    seg(X0, Z0 + F, X0, Z1 - F); // west
    seg(X0 + F, Z0, fr.nLand, Z0); // north
    seg(X0 + F, Z1, fr.sLand, Z1); // south
    const cx = X0 + F; // the rounded inner corners
    if (x <= cx && z <= Z0 + F) d = Math.min(d, Math.abs(F - Math.hypot(x - cx, z - (Z0 + F))));
    if (x <= cx && z >= Z1 - F) d = Math.min(d, Math.abs(F - Math.hypot(x - cx, z - (Z1 - F))));
    return d;
  };

  // where real streets crossed the map edge: the city beyond the tracks continues them (merged for dual carriageways)
  fr.crossings = { west: [], north: [], south: [] };
  for (const e of map.edges) {
    if (e.minor || e.w < 6 || e.layer || e.lvl) continue;
    for (const [x, z] of [e.pts[0], e.pts[e.pts.length - 1]]) {
      const side = Math.abs(x - b.minX) < 1.5 ? 'west' : Math.abs(z - b.minZ) < 1.5 ? 'north' : Math.abs(z - b.maxZ) < 1.5 ? 'south' : null;
      if (side) fr.crossings[side].push({ at: side === 'west' ? z : x, w: e.w });
    }
  }
  for (const k of Object.keys(fr.crossings)) {
    const list = fr.crossings[k].sort((p, q) => p.at - q.at), out = [];
    for (const c of list) {
      const last = out[out.length - 1];
      if (last && c.at - c.w / 2 < last.at + last.w / 2 + 10) { const lo = Math.min(last.at - last.w / 2, c.at - c.w / 2), hi = Math.max(last.at + last.w / 2, c.at + c.w / 2); last.at = (lo + hi) / 2; last.w = hi - lo; }
      else out.push({ ...c });
    }
    fr.crossings[k] = out;
  }
  // and how tall the city is along each edge (the median of real buildings near it), for the blocks beyond
  fr.heightNear = (x, z) => {
    const hs = [];
    for (const bd of map.buildings) { const [px, pz] = bd.o[0]; if (Math.abs(px - x) < 260 && Math.abs(pz - z) < 260) hs.push(bd.H); }
    hs.sort((p, q) => p - q);
    return hs.length >= 3 ? hs[hs.length >> 1] : 16;
  };

  // trim every street back to PAD short of the wall; streets wholly inside go
  const keep = (x, z) => !fr.inside(x, z, PAD);
  const cross = (p, q) => { // p kept, q not: the crossing (bisection)
    let lo = 0, hi = 1;
    for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; if (keep(p[0] + (q[0] - p[0]) * m, p[1] + (q[1] - p[1]) * m)) lo = m; else hi = m; }
    return [p[0] + (q[0] - p[0]) * lo, p[1] + (q[1] - p[1]) * lo];
  };
  const nodes = map.nodes, edges = [], remap = new Map(), shift = new Map();
  const deadEnd = ([x, z]) => { const id = nodes.length; nodes.push({ id, x, z, signal: false, boundary: true, degree: 1, clear: 0, major: 0, osm: null, h: 0 }); return id; };
  for (const e of map.edges) {
    const flags = e.pts.map(([x, z]) => keep(x, z));
    if (flags.every(Boolean)) { remap.set(e.id, edges.length); shift.set(e.id, 0); edges.push(e); continue; }
    if (!flags.some(Boolean)) continue;
    let best = null; // the longest run of kept points
    for (let i = 0; i < flags.length;) {
      if (!flags[i]) { i++; continue; }
      let j = i;
      while (j + 1 < flags.length && flags[j + 1]) j++;
      if (!best || j - i > best[1] - best[0]) best = [i, j];
      i = j + 1;
    }
    const [i, j] = best, pts = e.pts.slice(i, j + 1);
    let a = e.a, bb = e.b, cut0 = 0;
    const end = (P, from) => {
      const L = Math.hypot(P[0] - from[0], P[1] - from[1]) || 1;
      fr.ends.push({ x: P[0], z: P[1], dx: (P[0] - from[0]) / L, dz: (P[1] - from[1]) / L, w: e.w, minor: e.minor, name: e.name, flat: !e.layer && !e.lvl && !e.prof && !e.bridge });
    };
    if (i > 0) { const P = cross(e.pts[i], e.pts[i - 1]); cut0 = polyLen(e.pts.slice(0, i)) + Math.hypot(e.pts[i - 1][0] - P[0], e.pts[i - 1][1] - P[1]); pts.unshift(P); a = deadEnd(P); end(P, e.pts[i]); }
    if (j < e.pts.length - 1) { const P = cross(e.pts[j], e.pts[j + 1]); pts.push(P); bb = deadEnd(P); end(P, e.pts[j]); }
    const len = polyLen(pts);
    if (len < 4) continue; // a stub
    const ne = { ...e, a, b: bb, pts, len };
    if (e.prof) { // the deck profile is sampled evenly along the edge: resample over the part kept
      const n = e.prof.length - 1, f0 = cut0 / e.len, f1 = (cut0 + len) / e.len;
      const at = (f) => { const x = Math.max(0, Math.min(n, f * n)), k = Math.min(n - 1, Math.floor(x)); return e.prof[k] + (e.prof[k + 1] - e.prof[k]) * (x - k); };
      ne.prof = Array.from({ length: n + 1 }, (_, k) => Math.round(at(f0 + ((f1 - f0) * k) / n)));
    }
    remap.set(e.id, edges.length); shift.set(e.id, cut0);
    edges.push(ne);
  }
  edges.forEach((e, k) => { e.id = k; });
  map.edges = edges;
  // re-derive adjacency + junction clearances (as mapData.prepareMap does)
  map.adjacency = nodes.map(() => []);
  for (const e of edges) {
    map.adjacency[e.a].push({ edge: e, other: e.b, atStart: true });
    map.adjacency[e.b].push({ edge: e, other: e.a, atStart: false });
  }
  for (const n of nodes) {
    const major = map.adjacency[n.id].filter((x) => !x.edge.minor);
    n.major = major.length;
    n.degree = map.adjacency[n.id].length;
    n.clear = (major.length >= 3 || (n.signal && major.length >= 2)) && !major.some((x) => x.edge.uturn) ? Math.max(...major.map((x) => x.edge.w)) / 2 + 1.5 : 0;
    if (!n.degree) n.signal = false;
  }
  // river bridges are keyed by edge index + arc position
  map.bridges = (map.bridges ?? []).filter((br) => remap.has(br.edge)).map((br) => {
    const d = shift.get(br.edge);
    return { ...br, edge: remap.get(br.edge), s0: br.s0 != null ? br.s0 - d : br.s0, s1: br.s1 != null ? br.s1 - d : br.s1 };
  }).filter((br) => br.s0 == null || (br.s0 >= 0 && br.s1 <= edges[br.edge].len + 0.5));
  // street-parking bays hang off their edge by index (their curb lines are world coordinates: no shift)
  if (map.parking?.bays) map.parking = { ...map.parking, bays: map.parking.bays.filter((b) => remap.has(b.e)).map((b) => ({ ...b, e: remap.get(b.e) })) };

  // buildings: clipped flush to the wall (dropped if they'd reach into a rounded corner, or end up tiny)
  const m = 0.4;
  map.buildings = map.buildings.map((bd) => {
    let o = clipRing(bd.o, (p) => p[0] - (X0 + m));
    o = clipRing(o, (p) => (p[0] > fr.nLand ? 1 : p[1] - (Z0 + m)));
    o = clipRing(o, (p) => (p[0] > fr.sLand ? 1 : Z1 - m - p[1]));
    if (o.length >= 3 && o.some(([x, z]) => fr.inside(x, z, -0.2))) {
      // reaching into a rounded corner: clip along the curve's tangent nearest the building
      const ccx = X0 + F, ccz = o[0][1] < (Z0 + Z1) / 2 ? Z0 + F : Z1 - F;
      const mx = o.reduce((a, p) => a + p[0], 0) / o.length, mz = o.reduce((a, p) => a + p[1], 0) / o.length;
      const th = Math.atan2(mz - ccz, mx - ccx), tx = ccx + Math.cos(th) * (F + 0.4), tz = ccz + Math.sin(th) * (F + 0.4);
      o = clipRing(o, (p) => (p[0] - tx) * (ccx - tx) + (p[1] - tz) * (ccz - tz));
    }
    if (o.length < 3 || ringArea(o) < 25 || o.some(([x, z]) => fr.inside(x, z, -0.8))) return null;
    return o === bd.o ? bd : { ...bd, o };
  }).filter(Boolean);
  return fr;
}

// --- 2. geometry -----------------------------------------------------------------------------------------
/** The centreline of a track `d` metres in from the map edge: north edge → NW curve → west → SW curve → south. */
function trackPath(fr, d) {
  const { b, X0, Z0, Z1, F, W } = fr, r = F + W - d, pts = [];
  const cx = X0 + F, cn = Z0 + F, cs = Z1 - F;
  pts.push([fr.nEnd + 24, b.minZ + d], [cx, b.minZ + d]);
  for (let k = 1; k < 30; k++) { const t = -Math.PI / 2 - (k / 30) * (Math.PI / 2); pts.push([cx + Math.cos(t) * r, cn + Math.sin(t) * r]); }
  pts.push([b.minX + d, cn], [b.minX + d, cs]);
  for (let k = 1; k < 30; k++) { const t = Math.PI - (k / 30) * (Math.PI / 2); pts.push([cx + Math.cos(t) * r, cs + Math.sin(t) * r]); }
  pts.push([cx, b.maxZ - d], [fr.sEnd + 24, b.maxZ - d]);
  return new Polyline(pts.flat());
}

export function buildFreight(ctx) {
  const fr = ctx.map.freight;
  if (!fr) return null;
  const { B, world, keepClear } = ctx;
  const { b, X0, Z0, Z1, W, H, F } = fr;
  const cx = X0 + F;
  const filletN = [[X0, Z0], [X0, Z0 + F]], filletS = [[X0, Z1], [cx, Z1]];
  for (let k = 0; k <= 16; k++) { const t = Math.PI + (k / 16) * (Math.PI / 2); filletN.push([cx + Math.cos(t) * F, Z0 + F + Math.sin(t) * F]); }
  for (let k = 0; k <= 16; k++) { const t = Math.PI / 2 + (k / 16) * (Math.PI / 2); filletS.push([cx + Math.cos(t) * F, Z1 - F + Math.sin(t) * F]); }
  fr.fillets = [filletN, filletS];
  // nothing else may stand in the corridor (trees, lamps, props, beds)
  keepClear.push({ x0: b.minX - 80, x1: X0 + 0.5, z0: b.minZ - 80, z1: b.maxZ + 80 });
  keepClear.push({ x0: b.minX - 80, x1: fr.nLand, z0: b.minZ - 80, z1: Z0 + 0.5 }, { x0: b.minX - 80, x1: fr.sLand, z0: Z1 - 0.5, z1: b.maxZ + 80 });
  keepClear.push({ poly: filletN }, { poly: filletS });

  // the embankment, side by side (no overlaps: the north / south runs start at the west run's inner face),
  // broken where it bridges the river
  const Y0 = -8; // down to the land base (it also closes off any trench running under it)
  const spans = (from, to, river) => { // land intervals between river crossings
    const out = [];
    let s = from;
    for (const [r0, r1] of river.slice().sort((p, q) => p[0] - q[0])) { if (r0 > s) out.push([s, Math.min(r0, to)]); s = Math.max(s, r1); }
    if (s < to) out.push([s, to]);
    return out;
  };
  const wallSegs = []; // inner faces: [x0, z0, x1, z1, nx, nz] for pilasters / coping
  for (const [z0, z1] of spans(b.minZ, b.maxZ, fr.river.west)) {
    B.box(b.minX, Y0, z0, X0, H, z1, C.wall);
    wallSegs.push([X0, Math.max(z0, Z0 + F), X0, Math.min(z1, Z1 - F), 1, 0]);
  }
  for (const [x0, x1] of spans(X0, fr.nLand, fr.river.north)) {
    B.box(x0, Y0, b.minZ, x1, H, Z0, C.wall);
    wallSegs.push([Math.max(x0, cx), Z0, x1, Z0, 0, 1]);
  }
  for (const [x0, x1] of spans(X0, fr.sLand, fr.river.south)) {
    B.box(x0, Y0, Z1, x1, H, b.maxZ, C.wall);
    wallSegs.push([Math.max(x0, cx), Z1, x1, Z1, 0, -1]);
  }
  for (const f of fr.fillets) B.extrude({ outer: f, holes: [] }, Y0, H, C.ballast, C.wall);
  // ballast top, coping and pilasters on the inner face
  const top = (x0, z0, x1, z1) => B.box(x0, H, z0, x1, H + 0.06, z1, C.ballast, { cast: false });
  for (const [z0, z1] of spans(b.minZ, b.maxZ, fr.river.west)) top(b.minX, z0, X0 - 0.6, z1);
  for (const [x0, x1] of spans(X0, fr.nLand, fr.river.north)) top(x0, b.minZ, x1, Z0 - 0.6);
  for (const [x0, x1] of spans(X0, fr.sLand, fr.river.south)) top(x0, Z1 + 0.6, x1, b.maxZ);
  for (const [x0, z0, x1, z1, nx, nz] of wallSegs) {
    if ((x1 - x0) + (z1 - z0) < 1) continue;
    // the coping: 0.9 m back over the embankment, overhanging the wall face by 0.25 m
    if (nx) B.box(x0 - 0.9, H, z0, x0 + 0.25, H + 0.45, z1, C.coping);
    else if (nz > 0) B.box(x0, H, z0 - 0.9, x1, H + 0.45, z0 + 0.25, C.coping);
    else B.box(x0, H, z0 - 0.25, x1, H + 0.45, z0 + 0.9, C.coping);
    const L = Math.hypot(x1 - x0, z1 - z0);
    for (let s = 6; s < L - 3; s += 13) {
      const px = x0 + ((x1 - x0) * s) / L + nx * 0.2, pz = z0 + ((z1 - z0) * s) / L + nz * 0.2;
      B.box(px - (nx ? 0.2 : 0.6), 0, pz - (nz ? 0.2 : 0.6), px + (nx ? 0.2 : 0.6), H - 0.05, pz + (nz ? 0.2 : 0.6), C.pilaster);
    }
  }
  for (const f of fr.fillets) B.sweep(f.slice(2).flat(), false, -0.45, 0.45, H, H + 0.45, C.coping); // coping round the curves

  // colliders: the whole corridor holds you at every level (on a viaduct too)
  const T = 40;
  world.addBox(b.minX - T, b.minZ - T, X0, b.maxZ + T, 'tall');
  world.addBox(b.minX - T, b.minZ - T, fr.nLand, Z0, 'tall');
  world.addBox(b.minX - T, Z1, fr.sLand, b.maxZ + T, 'tall');
  for (const f of fr.fillets) world.addPolygon(f, 'tall');

  // river bridges: steel through-girder spans on concrete piers
  const bridge = (a0, a1, side) => {
    const L = a1 - a0, along = (s, d) => (side === 'west' ? [b.minX + d, a0 + s] : side === 'north' ? [a0 + s, b.minZ + d] : [a0 + s, b.maxZ - d]);
    const box = (s0, s1, d0, d1, y0, y1, c, o) => { const [xa, za] = along(s0, d0), [xb, zb] = along(s1, d1); B.box(Math.min(xa, xb), y0, Math.min(za, zb), Math.max(xa, xb), y1, Math.max(za, zb), c, o); };
    box(0, L, 1.2, W - 1.2, H - 0.9, H, C.steel); // deck
    for (const d of [1.6, W - 1.6]) {
      box(0, L, d - 0.3, d + 0.3, H - 1.1, H + 2.3, C.steel); // plate girders
      for (let s = 1.2; s < L - 0.5; s += 2.6) box(s, s + 0.18, d - 0.42, d + 0.42, H - 1.1, H + 2.3, C.steel2, { cast: false }); // stiffeners
    }
    const n = Math.max(1, Math.round(L / 30));
    for (let k = 1; k < n; k++) box((k * L) / n - 1.3, (k * L) / n + 1.3, 1.6, W - 1.6, WATER_Y - 2, H - 0.9, C.pier);
  };
  for (const [s0, s1] of fr.river.west) bridge(s0, s1, 'west');
  for (const [s0, s1] of fr.river.north) bridge(s0, s1, 'north');
  for (const [s0, s1] of fr.river.south) bridge(s0, s1, 'south');
  const overWater = (x, z) => fr.river.west.some(([a, c]) => x < X0 && z > a && z < c) || fr.river.north.some(([a, c]) => z < Z0 && x > a && x < c) || fr.river.south.some(([a, c]) => z > Z1 && x > a && x < c);

  // two tracks: ballast beds (not on the bridges), sleepers, rails
  const t = {}, t2 = {};
  for (const d of fr.tracks) {
    const path = trackPath(fr, d), L = path.length;
    for (let s = 0; s < L - 0.1; s += 6) {
      path.sample(s, t); path.sample(Math.min(L, s + 6), t2);
      const mx = (t.x + t2.x) / 2, mz = (t.z + t2.z) / 2, rot = Math.atan2(t2.x - t.x, t2.z - t.z), len = Math.hypot(t2.x - t.x, t2.z - t.z);
      if (!overWater(mx, mz)) B.obox(mx, H + 0.2, mz, 3.8, 0.36, len + 0.1, rot, C.bed, { cast: false });
      for (const sd of [-0.72, 0.72]) B.obox(mx + Math.cos(rot) * sd, H + 0.62, mz - Math.sin(rot) * sd, 0.13, 0.15, len + 0.05, rot, C.rail, { cast: false });
    }
    for (let s = 0; s < L; s += 2.2) {
      path.sample(s, t);
      B.obox(t.x, H + 0.47, t.z, 2.7, 0.14, 0.3, Math.atan2(t.dx, t.dz), C.tie, { cast: false });
    }
  }

  // tunnel portals at the lakefront ends: the tracks dive into the "hill" at the model's edge
  for (const [x0, zz0, zz1] of [[fr.nEnd, b.minZ, Z0], [fr.sEnd, Z1, b.maxZ]]) {
    B.box(x0, Y0, zz0, x0 + 26, H + 6.5, zz1, C.portal);
    B.box(x0 - 0.6, H + 6.0, zz0, x0 + 26, H + 6.9, zz1, C.coping); // cornice
    B.face([x0 - 0.02, H, zz0 + 1.6], [x0 - 0.02, H, zz1 - 1.6], [x0 - 0.02, H + 5.4, zz1 - 1.6], [x0 - 0.02, H + 5.4, zz0 + 1.6], [-1, 0, 0], C.void);
    for (const z of [zz0 + 1.2, zz1 - 1.2]) B.box(x0 - 0.7, 0, z - 0.6, x0 + 0.3, H + 6.0, z + 0.6, C.pilaster);
  }

  // a few freight signal masts along the inner side
  const path = trackPath(fr, fr.tracks[1]);
  for (let s = 260; s < path.length - 200; s += 520) {
    path.sample(s, t);
    const x = t.x + t.dz * 2.9, z = t.z - t.dx * 2.9; // left of travel = the city side, between the track and the wall
    if (overWater(x, z)) continue;
    B.box(x - 0.12, H, z - 0.12, x + 0.12, H + 5.2, z + 0.12, '#3d3a4c');
    B.box(x - 0.45, H + 4.2, z - 0.45, x + 0.45, H + 5.6, z + 0.45, '#26232f');
    B.box(x - 0.2, H + 5.05, z - 0.2, x + 0.2, H + 5.35, z + 0.2, '#e8504a', { lit: '#ff5a50', cast: false });
    B.box(x - 0.2, H + 4.5, z - 0.2, x + 0.2, H + 4.8, z + 0.2, '#4ad26a', { lit: '#5aff7a', cast: false });
  }

  // where streets stop: a kerb across the end, a striped barricade, and on the big streets a dark viaduct
  // opening under a steel girder in the wall (the street seems to carry on under the tracks)
  for (const e of fr.ends) {
    if (!e.flat) continue;
    const rot = Math.atan2(e.dx, e.dz), nx = e.dx, nz = e.dz, ax = nz, az = -nx; // ax/az: across the road
    const wR = e.w / 2;
    B.obox(e.x + nx * 0.8, SLAB_H / 2 + 0.01, e.z + nz * 0.8, e.w + 0.4, SLAB_H + 0.02, 1.6, rot, PALETTE.sidewalk); // the kerbed end
    B.obox(e.x + nx * 0.02, SLAB_H / 2 + 0.03, e.z + nz * 0.02, e.w + 0.4, SLAB_H + 0.06, 0.2, rot, PALETTE.curb, { cast: false });
    if (e.minor) continue;
    // Type III barricade: posts, two striped boards, amber lamps
    const bx = e.x - nx * 1.4, bz = e.z - nz * 1.4, half = Math.min(wR - 0.8, 7);
    for (const sd of [-1, 1]) {
      B.box(bx + ax * sd * half - 0.08, 0, bz + az * sd * half - 0.08, bx + ax * sd * half + 0.08, 1.45, bz + az * sd * half + 0.08, C.post);
      B.box(bx + ax * sd * half - 0.13, 1.45, bz + az * sd * half - 0.13, bx + ax * sd * half + 0.13, 1.68, bz + az * sd * half + 0.13, '#f2b33c', { lit: '#ffc24a', cast: false });
    }
    const ns = Math.max(2, Math.round((half * 2) / 0.9));
    for (const y of [0.62, 1.12]) for (let k = 0; k < ns; k++) {
      const s = -half + ((k + 0.5) * half * 2) / ns;
      B.obox(bx + ax * s, y, bz + az * s, 0.06, 0.26, (half * 2) / ns + 0.01, rot + Math.PI / 2, k % 2 ? C.stripeW : C.stripeR, { cast: false });
    }
    world.addPolygon([[bx + ax * half + nx * 0.2, bz + az * half + nz * 0.2], [bx - ax * half + nx * 0.2, bz - az * half + nz * 0.2], [bx - ax * half - nx * 0.2, bz - az * half - nz * 0.2], [bx + ax * half - nx * 0.2, bz + az * half - nz * 0.2]]); // a thin bar across the street
    // the viaduct opening, on the wall face (only on the straight runs, for proper streets)
    if (e.w < 9 || !e.name) continue;
    // where the street would meet the wall plane, and the wall's normal (into the city) / tangent
    let P = null, n = null;
    if (e.x < X0 + RAIL.PAD + 1.5 && e.z > Z0 + F && e.z < Z1 - F && e.dx < -0.5) P = [X0, e.z + e.dz * ((X0 - e.x) / e.dx)], n = [1, 0];
    else if (e.z < Z0 + RAIL.PAD + 1.5 && e.x > cx && e.dz < -0.5) P = [e.x + e.dx * ((Z0 - e.z) / e.dz), Z0], n = [0, 1];
    else if (e.z > Z1 - RAIL.PAD - 1.5 && e.x > cx && e.dz > 0.5) P = [e.x + e.dx * ((Z1 - e.z) / e.dz), Z1], n = [0, -1];
    if (!P) continue;
    const tx = n[1] ? 1 : 0, tz = n[0] ? 1 : 0; // along the wall
    const ow = wR + 3.2;
    const q = (o0, o1, y0, y1, c, push) => {
      const ox = n[0] * push, oz = n[1] * push;
      B.face([P[0] + tx * o0 + ox, y0, P[1] + tz * o0 + oz], [P[0] + tx * o1 + ox, y0, P[1] + tz * o1 + oz], [P[0] + tx * o1 + ox, y1, P[1] + tz * o1 + oz], [P[0] + tx * o0 + ox, y1, P[1] + tz * o0 + oz], [n[0], 0, n[1]], c);
    };
    q(-ow, ow, 0, 3.5, C.void, 0.03); // the dark underpass
    q(-ow - 0.6, ow + 0.6, 3.5, 4.45, C.steel, 0.28); // the girder
    for (let o = -ow; o <= ow + 0.01; o += 1.6) q(o - 0.07, o + 0.07, 3.55, 4.4, C.steel2, 0.3); // its stiffeners
    for (const sd of [-1, 1]) { // abutment piers either side, standing proud of the wall
      const ax0 = P[0] + tx * sd * (ow + 0.7), az0 = P[1] + tz * sd * (ow + 0.7);
      const x0 = Math.min(ax0 - tx * 0.7, ax0 + tx * 0.7 + n[0] * 0.55), x1 = Math.max(ax0 - tx * 0.7, ax0 + tx * 0.7 + n[0] * 0.55);
      const z0 = Math.min(az0 - tz * 0.7, az0 + tz * 0.7 + n[1] * 0.55), z1 = Math.max(az0 - tz * 0.7, az0 + tz * 0.7 + n[1] * 0.55);
      B.box(x0, 0, z0, x1, H - 0.05, z1, C.pilaster);
    }
  }

  buildFringe(ctx);

  // the plinth lip: a clean frame round the whole model (past the blocks beyond the tracks), just proud of the street
  const L = 8, D = FRINGE;
  for (const [x0, z0, x1, z1] of [[b.minX - D - L, b.minZ - D - L, b.maxX + D + L, b.minZ - D], [b.minX - D - L, b.maxZ + D, b.maxX + D + L, b.maxZ + D + L], [b.minX - D - L, b.minZ - D, b.minX - D, b.maxZ + D], [b.maxX + D, b.minZ - D, b.maxX + D + L, b.maxZ + D]]) {
    B.box(x0, -13, z0, x1, 1.4, z1, C.lip, { cast: false });
    B.box(x0 + 0.5, 1.4, z0 + 0.5, x1 - 0.5, 1.65, z1 - 0.5, C.lipTop, { cast: false }); // a crisp cream edge
  }

  // the train
  const train = new FreightTrain(trackPath(fr, fr.tracks[1]), H);
  (ctx.dynamic ??= []).push(train.group);
  (ctx.animated ??= []).push(train);
  ctx.freightTrain = train;
  return fr;
}

// --- the city beyond the tracks ---------------------------------------------------------------------------
export { FRINGE }; // how far the model carries on past the map edge (about a block) — mapData.js

/**
 * About a block of city past the freight line on the west, north and south (the lake on the east): the
 * real streets carry on (through the viaduct openings) between generic blocks of buildings about as tall
 * as their neighbours across the tracks, a frontage road along the embankment and a back street; the river
 * and the lake carry on too. Scenery only (the corridor already holds the car in).
 */
function buildFringe(ctx) {
  const { B, map } = ctx, fr = map.freight, fam = ctx.families, b = fr.b, D = FRINGE;
  if (!fam) return;
  const rnd = mulberry(4242);
  // (a = along the edge, o = outward distance) → world box
  const sides = {
    west: { from: b.minZ, to: b.maxZ, P: (a, o) => [b.minX - o, a], river: fr.river.west },
    north: { from: b.minX - D, to: fr.nLand, P: (a, o) => [a, b.minZ - o], river: [] },
    south: { from: b.minX - D, to: fr.sLand, P: (a, o) => [a, b.maxZ + o], river: fr.river.south },
  };
  const box = (S, a0, a1, o0, o1, y0, y1, c, opts) => {
    const [xa, za] = S.P(a0, o0), [xb, zb] = S.P(a1, o1);
    B.box(Math.min(xa, xb), y0, Math.min(za, zb), Math.max(xa, xb), y1, Math.max(za, zb), c, opts);
  };
  const FRONT = 11, BACK = D - 13; // frontage road along the embankment, back street at the far side
  for (const [name, S] of Object.entries(sides)) {
    // the ground (asphalt), the river carrying on through it
    let a = S.from;
    const wet = S.river.slice().sort((p, q) => p[0] - q[0]);
    for (const [r0, r1] of [...wet, [S.to, S.to]]) {
      if (r0 > a) box(S, a, r0, 0, D, -8, 0, PALETTE.asphalt, { cast: false, surface: 'asphalt' });
      if (r1 > r0) box(S, r0, r1, 0, D, -8, WATER_Y, PALETTE.water, { cast: false });
      a = Math.max(a, r1);
    }
    const isWet = (a0, a1) => wet.some(([r0, r1]) => a1 > r0 && a0 < r1);
    // yellow centre lines on the frontage road and the back street
    for (const o of [FRONT / 2, (BACK + D) / 2]) {
      let s0 = S.from;
      for (const [r0, r1] of [...wet, [S.to, S.to]]) { if (r0 - 2 > s0 + 2) box(S, s0 + 2, r0 - 2, o - 0.12, o + 0.12, 0, 0.03, PALETTE.laneYellow, { cast: false }); s0 = Math.max(s0, r1); }
    }
    // the real streets carry on; between them, blocks of buildings
    const streets = fr.crossings[name].filter((c) => c.at > S.from && c.at < S.to && !isWet(c.at - c.w / 2, c.at + c.w / 2));
    // gaps between the blocks: the streets, and the 'L' legs carrying on overhead (an alley under each)
    const gaps = [...streets.map((c) => [c.at - c.w / 2, c.at + c.w / 2]), ...lGaps(map, name).map((at) => [at - 11, at + 11]), ...(name === 'south' ? railGaps(map) : [])].sort((p, q) => p[0] - q[0]);
    const merged = [];
    for (const g of gaps) { const last = merged[merged.length - 1]; if (last && g[0] <= last[1]) last[1] = Math.max(last[1], g[1]); else merged.push([...g]); }
    const cuts = [S.from - 1e3, ...merged.flat(), S.to + 1e3];
    for (const c of streets) for (let o = 2; o < D - 3; o += 7) box(S, c.at - 0.12, c.at + 0.12, o, o + 3.5, 0, 0.03, PALETTE.laneYellow, { cast: false });
    for (let k = 0; k < cuts.length; k += 2) {
      const a0 = Math.max(S.from + 2, cuts[k]), a1 = Math.min(S.to - 2, cuts[k + 1]);
      if (a1 - a0 < 14) continue;
      // split the block where the river runs through it
      const parts = [];
      let p0 = a0;
      for (const [r0, r1] of wet) if (r1 > a0 && r0 < a1) { if (r0 - 2 > p0) parts.push([p0, r0 - 2]); p0 = Math.max(p0, r1 + 2); }
      if (a1 > p0) parts.push([p0, a1]);
      for (const [q0, q1] of parts) {
        if (q1 - q0 < 14) continue;
        box(S, q0, q1, FRONT, BACK, 0, SLAB_H, PALETTE.sidewalk, { surface: 'paving' }); // the block
        // two rows of buildings (an alley between), lots 16–38 m wide
        for (const [r0, r1] of [[FRONT + 2.5, FRONT + 2.5 + 30 + rnd() * 10], [BACK - 2.5 - 26 - rnd() * 10, BACK - 2.5]]) {
          if (r1 <= r0) continue;
          for (let l0 = q0 + 2.5; l0 < q1 - 2.5 - 8;) {
            const l1 = Math.min(q1 - 2.5, l0 + 16 + rnd() * 22);
            if (l1 - l0 < 8) break;
            const [mx, mz] = S.P((l0 + l1) / 2, 0);
            const near = fr.heightNear(name === 'west' ? mx + 120 : mx, name === 'north' ? mz + 120 : name === 'south' ? mz - 120 : mz);
            const H = Math.max(9, Math.min(160, near * (0.5 + rnd() * 0.8) * (r0 > D / 2 ? 0.75 : 1)));
            const kind = H > 70 && rnd() < 0.7 ? 'tower' : rnd() < 0.5 ? 'brick' : 'stone', f = fam[kind];
            const wall = f.walls[Math.floor(rnd() * f.walls.length)];
            const c0 = S.P(l0, r0), c1 = S.P(l1, r1);
            const ring = [[c0[0], c0[1]], [c1[0], c0[1]], [c1[0], c1[1]], [c0[0], c1[1]]];
            B.building({ outer: ring, holes: [] }, 0, H, wall, { style: f.style === 3 && H < 110 ? 2 : f.style, color: f.glass }, f.roof);
            l0 = l1 + (rnd() < 0.3 ? 3 : 0.4);
          }
        }
      }
    }
  }
  // the lake carries on to the frame (east, and past the corridor's lakefront ends)
  const wl = (x0, z0, x1, z1) => B.box(x0, -8, z0, x1, WATER_Y, z1, PALETTE.lake, { cast: false });
  wl(b.maxX, b.minZ - D, b.maxX + D, b.maxZ + D);
  wl(fr.nLand, b.minZ - D, b.maxX, b.minZ);
  wl(fr.sLand, b.maxZ, b.maxX, b.maxZ + D);
}
/** The x-spans where the Rock Island main line runs off the south edge and on over the blocks beyond (rails.js). */
function railGaps(map) {
  const b = map.bounds, out = [];
  for (const r of map.rails ?? []) {
    if (!r.main || !r.pts.every(([x]) => x > -620 && x < -320)) continue; // (the Rock Island: rails.js isRockIsland)
    const p = r.pts[0][1] > r.pts[r.pts.length - 1][1] ? r.pts.slice().reverse() : r.pts, [ax, az] = p[p.length - 2], [x, z] = p[p.length - 1];
    if (z < b.maxZ - 1) continue;
    const x1 = x + ((x - ax) / Math.max(0.3, z - az)) * FRINGE; // where it reaches the frame
    out.push([Math.min(x, x1) - 10, Math.max(x, x1) + 10]);
  }
  return out;
}
/** Where the 'L' legs cross a map edge ('west' → z, 'north' / 'south' → x). */
function lGaps(map, side) {
  const b = map.bounds, out = [];
  for (const p of map.elevated?.pieces ?? []) {
    if (p.kind !== 'leg') continue;
    for (let i = 1; i < p.pts.length; i++) {
      const [ax, az] = p.pts[i - 1], [bx, bz] = p.pts[i];
      const [va, vb, lim] = side === 'west' ? [ax, bx, b.minX] : side === 'north' ? [az, bz, b.minZ] : [az, bz, b.maxZ];
      if ((va - lim) * (vb - lim) > 0 || va === vb) continue;
      const t = (lim - va) / (vb - va);
      out.push(side === 'west' ? az + (bz - az) * t : ax + (bx - ax) * t);
      break;
    }
  }
  return out;
}

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// --- 3. the freight train -----------------------------------------------------------------------------------
/** A cylinder along z into a PartBuilder (tank cars). */
function tube(pb, cy, r, len, color, seg = 8) {
  const g = new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2).toNonIndexed();
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  g.translate(0, cy, 0);
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), c = new THREE.Color(color);
  for (let i = 0; i < p.count; i++) { pb.pos.push(p.getX(i), p.getY(i), p.getZ(i)); pb.nrm.push(n.getX(i), n.getY(i), n.getZ(i)); pb.col.push(c.r, c.g, c.b); pb.lamp.push(0); }
}
function trucks(pb, L) {
  for (const z of [-L / 2 + 2.6, L / 2 - 2.6]) {
    pb.box(0, 0.55, z, 2.5, 0.5, 3.0, '#2b2a33');
    for (const dz of [-0.85, 0.85]) for (const sx of [-1, 1]) pb.wheel(sx * 0.95, 0.45, z + dz, 0.45, 0.2, '#3a3946');
  }
  pb.box(0, 1.1, 0, 2.9, 0.35, L, '#2b2a33'); // underframe
  for (const s of [-1, 1]) pb.box(0, 1.0, s * (L / 2 + 0.3), 0.4, 0.3, 0.6, '#2b2a33'); // couplers
}
function engine(scheme) {
  const pb = new PartBuilder(), L = 20.5, [body, stripe] = scheme;
  trucks(pb, L);
  pb.box(0, 1.55, 0, 3.05, 0.55, L, '#26252e'); // running board
  pb.box(0, 1.55, 0, 3.08, 0.22, L - 0.2, stripe);
  pb.box(0, 3.15, -2.6, 2.4, 2.7, 12.6, body); // long hood
  for (const z of [-6.5, -3.5, -0.5]) pb.box(0, 4.55, z, 1.2, 0.12, 1.2, '#3a3946'); // radiator fans
  pb.box(0, 4.75, 1.8, 0.5, 0.6, 0.5, '#26252e'); // exhaust stack
  pb.box(0, 3.55, 5.6, 3.0, 3.5, 3.4, body); // cab
  pb.box(0, 5.42, 5.6, 3.15, 0.25, 3.6, '#26252e'); // cab roof
  pb.box(0, 4.3, 7.31, 2.5, 0.85, 0.05, '#3a4a66'); // windscreen
  for (const s of [-1, 1]) pb.box(s * 1.51, 4.3, 5.6, 0.04, 0.85, 2.2, '#3a4a66');
  pb.box(0, 2.65, 8.85, 2.3, 1.75, 2.5, body); // short hood / nose
  pb.box(0, 2.65, 10.11, 2.0, 0.5, 0.04, stripe);
  pb.box(0, 3.3, 10.12, 0.9, 0.28, 0.06, '#fff6d8', LAMP.head); // headlight
  pb.box(0, 4.1, -8.92, 0.9, 0.28, 0.06, '#ff5a50', LAMP.tail);
  for (const s of [-1, 1]) pb.box(s * 1.58, 2.25, 0, 0.05, 0.05, L - 2, '#efe7c8'); // handrails
  pb.box(0, 0.95, 0, 2.4, 0.8, 5.5, '#26252e'); // fuel tank
  return { pb, L };
}
function boxcar(color) {
  const pb = new PartBuilder(), L = 15.5, dark = new THREE.Color(color).multiplyScalar(0.72).getStyle();
  trucks(pb, L);
  pb.box(0, 2.95, 0, 3.0, 3.4, L, color);
  pb.box(0, 4.72, 0, 3.12, 0.16, L + 0.1, dark);
  for (const s of [-1, 1]) {
    pb.box(s * 1.51, 2.85, 0, 0.05, 3.0, 3.2, dark); // sliding door
    for (let z = -L / 2 + 0.9; z < L / 2 - 0.5; z += 1.35) if (Math.abs(z) > 1.8) pb.box(s * 1.52, 2.95, z, 0.05, 3.3, 0.12, dark); // ribs
  }
  return { pb, L };
}
function hopper(color) {
  const pb = new PartBuilder(), L = 15, dark = new THREE.Color(color).multiplyScalar(0.75).getStyle();
  trucks(pb, L);
  pb.box(0, 3.4, 0, 3.0, 2.6, L - 0.6, color);
  for (const z of [-4.2, 0, 4.2]) { // three funnel bays: wide at the top, narrow at the gate
    const c = [];
    for (let i = 0; i < 8; i++) c.push([i & 1 ? 1.45 : -1.45, i & 2 ? 2.15 : 1.25, z + (i & 4 ? 1 : -1) * (i & 2 ? 1.7 : 0.75)]);
    pb.hexa(c, dark);
  }
  pb.box(0, 4.78, 0, 1.0, 0.16, L - 1.2, dark); // roof hatch walk
  for (const s of [-1, 1]) for (let z = -L / 2 + 1; z < L / 2 - 0.5; z += 1.5) pb.box(s * 1.52, 3.4, z, 0.05, 2.5, 0.12, dark);
  return { pb, L };
}
function tankcar(color) {
  const pb = new PartBuilder(), L = 15;
  trucks(pb, L);
  tube(pb, 2.75, 1.45, L - 1, color, 10);
  pb.box(0, 4.3, 0, 1.0, 0.35, 1.0, '#3a3946'); // dome
  pb.box(0, 1.6, 0, 3.0, 0.15, L - 1, '#2b2a33'); // walkway
  return { pb, L };
}
function gondola(color) {
  const pb = new PartBuilder(), L = 14.5, dark = new THREE.Color(color).multiplyScalar(0.72).getStyle();
  trucks(pb, L);
  pb.box(0, 1.45, 0, 3.0, 0.35, L, dark);
  for (const s of [-1, 1]) { pb.box(s * 1.42, 2.3, 0, 0.16, 1.4, L, color); pb.box(0, 2.3, s * (L / 2 - 0.08), 2.7, 1.4, 0.16, color); }
  for (let k = 0; k < 7; k++) pb.box(Math.sin(k * 2.1) * 0.7, 2.5 + (k % 3) * 0.12, -L / 2 + 1.6 + k * 1.9, 1.6, 0.7, 1.6, '#3a3640'); // a load of scrap / coal
  return { pb, L };
}

class FreightTrain {
  constructor(path, H) {
    this.path = path;
    this.len = path.length;
    this.y = H + 0.55; // rail top
    this.group = new THREE.Group();
    this.group.name = 'freight-train';
    const consist = [
      engine(['#7a2232', '#e8d8a6']), engine(['#7a2232', '#e8d8a6']), boxcar('#8c3b2a'), hopper('#b9b6c6'), tankcar('#26252e'),
      boxcar('#3b5a8c'), gondola('#3f6b4a'), hopper('#c4a77a'), boxcar('#c79a3a'), tankcar('#c9ccd6'), boxcar('#6e4a36'),
    ];
    let off = 0;
    this.cars = consist.map(({ pb, L }, i) => {
      const m = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
      m.castShadow = true;
      m.name = i < 2 ? 'freight-engine' : 'freight-car';
      this.group.add(m);
      const car = { m, half: L / 2, off: off + L / 2, flip: i === 1 }; // the second engine runs long-hood forward
      off += L + 1.1;
      return car;
    });
    this.trainLen = off;
    this.dir = 1;
    this.speed = 15;
    this.s = 0.6 * this.len; // somewhere along the run to begin with
    this.wait = 0;
    this.focus = null; // the player's position (set by main.js): the train comes by where you are
    this.check = 0;
    this._a = {}; this._b = {};
    // coarse samples for "nearest point on the line"
    this.samples = [];
    for (let s = 0; s <= this.len; s += 10) { path.sample(s, this._a); this.samples.push([s, this._a.x, this._a.z]); }
    this.update(0);
  }
  nearest() {
    let best = null;
    for (const [s, x, z] of this.samples) { const d = Math.hypot(x - this.focus.x, z - this.focus.z); if (!best || d < best.d) best = { s, d }; }
    return best;
  }
  nearLine() { return !!this.focus && this.nearest().d < 320; }
  at(u, out) { // arc position → point, extrapolated past the ends (into the portals)
    const p = this.path;
    if (u < 0) { p.sample(0, out); out.x += out.dx * u; out.z += out.dz * u; }
    else if (u > this.len) { p.sample(this.len, out); out.x += out.dx * (u - this.len); out.z += out.dz * (u - this.len); }
    else p.sample(u, out);
    return out;
  }
  update(dt) {
    if (this.wait > 0) { this.wait -= dt; this.group.visible = false; if (this.wait > 0 && !this.nearLine()) return; this.wait = 0; }
    this.group.visible = true;
    this.s += this.speed * dt;
    if (this.s > this.len + this.trainLen + 30) { // into the far portal: rest, then come back the other way
      this.s = -30;
      this.dir = -this.dir;
      this.wait = 8 + Math.random() * 14;
    }
    // bring the train past the player: if you're near the line and it's far off, slip it (unseen) into place
    // about 450 m up the line from you
    if ((this.check -= dt) <= 0 && this.focus) {
      this.check = 3;
      const best = this.nearest();
      const head = this.at(this.dir > 0 ? this.s : this.len - this.s, this._a);
      if (best.d < 320 && Math.hypot(head.x - this.focus.x, head.z - this.focus.z) > 900) {
        const u = best.s - this.dir * 450, s = this.dir > 0 ? u : this.len - u;
        if (s > 0 && s < this.len) this.s = s;
      }
    }
    for (const c of this.cars) {
      const sc = this.s - c.off, u = this.dir > 0 ? sc : this.len - sc;
      c.m.visible = u + c.half > 24 && u - c.half < this.len - 24; // some of it out of the portals
      if (!c.m.visible) continue;
      const k = this.dir * (c.half - 2.6);
      const f = this.at(u + k, this._a), r = this.at(u - k, this._b);
      const x = (f.x + r.x) / 2, z = (f.z + r.z) / 2;
      c.m.position.set(x, groundAt(x, z) + this.y, z);
      c.m.rotation.y = Math.atan2(f.x - r.x, f.z - r.z) + (c.flip ? Math.PI : 0);
    }
  }
}
