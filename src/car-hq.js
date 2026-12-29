// car-hq.js — the street cars rebuilt from code in high detail. No modelling software
// and no imported meshes. Each body is a side profile extruded across the car (ExtrudeGeometry, beveled so its edges
// round over), then bent into shape: the nose and tail curve back in plan, the sides tuck under, the glasshouse leans
// in. Tyres are LatheGeometry; rims are extruded spoke faces in a lathed barrel; brake discs and calipers sit behind
// them; the cabin is glass you can see into (seats, dash, wheel); lamp lenses light after dark as the old models' do.
// `?hq=0` brings back the old low-poly cars.
//
// Materials: cel-shaded like the rest of the city (the classic cars' 3-step toon ramp), with no reflections on any
// surface: flat toon paint, a dark tinted glass, and one vertex-coloured toon material for everything else (rubber,
// chrome, alloy, plastic, lenses, the cabin). Every part is tagged Tier 1 for the comic filter's crisp vehicle line.
//
// Every kind's geometry is built once per detail level and shared by every car of that kind: 'hero' (the player's
// car), 'traffic', 'parked' (street-parking.js's batches, glass opaque) and 'lod' (a parked car down the street).
import * as THREE from 'three';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { lampLevels, parkedHazard, parkedHead, getCarGradientMap } from './materials.js';

const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
/** The high-detail cars are on unless the address says ?hq=0. */
export const HQ_ON = params?.get('hq') !== '0';
const HQ_KINDS = new Set(['sport', 'police', 'sedan', 'taxi', 'suv', 'pickup', 'import', 'tuner']);
/** Is this vehicle kind built by car-hq.js? */
export const isHQ = (kind) => HQ_ON && HQ_KINDS.has(kind);
/** A kind's hood panel, for a breakdown's raised hood (ambient.js): its hinge at the windscreen's foot (z0, y0), its
 *  front edge at the nose (z1, y1), its half-width across the bay; null for a kind without one here. */
export const hoodOf = (kind) => (isHQ(kind) ? SPECS[kind]?.hood ?? null : null);

// lamp tags: car.js LAMP's values, plus 9 = an amber indicator (dark on the road; a parked car's hazard lamp)
const TAG = { none: 0, head: 1, tail: 2, sign: 3, policeR: 4, policeB: 5, topper: 7, amber: 8, ind: 9 };

// curve / bevel / steps: the body's rounding (segments per rounded corner, bevel rings, divisions across the car);
// pc / pb: the same for the small parts (lamps, plates, trim); tess: how finely a part laid on a curved panel is cut
// to follow it; body: how finely the body is cut so it bends round its section (makeWarp). Budgets (triangles): hero ~60k, traffic ~12k, parked ~5k, lod ~1.5k.
const DETAIL = {
  hero: { name: 'hero', curve: 8, bevel: 3, steps: 10, arch: 24, lathe: 40, rim: 36, pc: 3, pb: 2, tess: 0.1, body: 0.16, inside: true, fine: true, seals: true },
  traffic: { name: 'traffic', curve: 4, bevel: 2, steps: 5, arch: 12, lathe: 22, rim: 18, pc: 1, pb: 1, tess: 0.22, body: 0.3, inside: true, fine: false, seals: true },
  parked: { name: 'parked', curve: 2, bevel: 1, steps: 3, arch: 8, lathe: 14, rim: 12, pc: 1, pb: 1, tess: 0.3, body: 0.4, inside: false, fine: false, seals: false, min: true },
  lod: { name: 'lod', curve: 1, bevel: 0, steps: 1, arch: 5, lathe: 8, rim: 6, pc: 1, pb: 0, tess: 0, body: 0.6, inside: false, fine: false, seals: false, min: true, bare: true },
};
// The lean kits (a spec with `lean: true`: the sedan family). A cel-shaded car needs its silhouette, its big shapes and
// its graphics, not modelled detail: no cabin (the glass is dark and solid), no seals, plates without bevels, livery and
// shut lines as single faces, and the body cut only where it bends (leanCuts: `body` = the step between levels down the
// flank under the shoulder line, `end` = across and along the ends, `round` = levels through the rounded top edges). Budgets (triangles, wheels in):
// hero ~10k, traffic ~5k, parked ~3k, lod ~1k.
const LEAN = {
  hero: { name: 'hero', curve: 4, bevel: 2, steps: 1, arch: 14, lathe: 28, rim: 20, pc: 2, pb: 1, tess: 0.25, body: 0.16, end: 0.3, zstep: 0.12, round: 4, win: 10, inside: false, fine: true, seals: false },
  traffic: { name: 'traffic', curve: 3, bevel: 1, steps: 1, arch: 8, lathe: 16, rim: 12, pc: 1, pb: 0, tess: 0.3, body: 0.22, end: 0.5, zstep: 0.2, round: 3, win: 8, inside: false, fine: false, seals: false },
  parked: { name: 'parked', curve: 2, bevel: 1, steps: 1, arch: 6, lathe: 12, rim: 8, pc: 1, pb: 0, tess: 0.4, body: 0.66, end: 0.7, zstep: 0.3, round: 2, win: 5, inside: false, fine: false, seals: false, min: true },
  lod: { name: 'lod', curve: 1, bevel: 0, steps: 1, arch: 5, lathe: 8, rim: 6, pc: 1, pb: 0, tess: 0, body: 0.66, end: 1.05, zstep: 0.5, round: 1, win: 3, inside: false, fine: false, seals: false, min: true, bare: true },
};
const detailOf = (spec, name) => (spec.lean ? LEAN : DETAIL)[name];

// finishes for the vertex-coloured parts material: colour, roughness, metalness (clear: a parked car's clearcoat)
const FIN = {
  chrome: { color: '#c3c8d0', rough: 0.06, metal: 1 }, // (cel-shaded: a light silver, so it reads as metal, not white)
  alloy: { color: '#c9ced6', rough: 0.2, metal: 1 },
  darkAlloy: { color: '#3c3f47', rough: 0.28, metal: 1 },
  barrel: { color: '#8d9198', rough: 0.35, metal: 1 },
  steel: { color: '#16171b', rough: 0.35, metal: 0.4 },
  black: { color: '#131316', rough: 0.55, metal: 0 },
  gloss: { color: '#0c0c0f', rough: 0.1, metal: 0, clear: 1 },
  rubber: { color: '#151517', rough: 0.85, metal: 0 },
  tyre: { color: '#1b1b1e', rough: 0.8, metal: 0 },
  liner: { color: '#101012', rough: 0.95, metal: 0 },
  interior: { color: '#232328', rough: 0.9, metal: 0 },
  seat: { color: '#2d2c32', rough: 0.92, metal: 0 },
  dash: { color: '#19191d', rough: 0.7, metal: 0 },
  head: { color: '#eef2f6', rough: 0.04, metal: 0, lamp: TAG.head, clear: 1 },
  drl: { color: '#fbfdff', rough: 0.04, metal: 0, lamp: TAG.head, clear: 1 }, // (a modern car's LED running-light strip)
  bowl: { color: '#cdd2da', rough: 0.12, metal: 1, lamp: TAG.head }, // (the projector: lit after dark with the lens round it)
  tail: { color: '#d92b1d', rough: 0.06, metal: 0, lamp: TAG.tail, clear: 1 }, // (the icon's red-orange, on every car)
  tailDark: { color: '#3d070c', rough: 0.08, metal: 0, clear: 1 },
  tailHero: { color: '#e2321d', rough: 0.06, metal: 0, lamp: TAG.tail, clear: 1 }, // (the icon's glowing red-orange bars)
  tailCore: { color: '#ff7a3a', rough: 0.06, metal: 0, lamp: TAG.tail, clear: 1 },
  reverse: { color: '#e4e6ec', rough: 0.05, metal: 0, clear: 1 },
  ind: { color: '#e08a1c', rough: 0.06, metal: 0, lamp: TAG.ind, clear: 1 },
  marker: { color: '#d26a12', rough: 0.08, metal: 0, clear: 1 },
  plate: { color: '#efede6', rough: 0.4, metal: 0.15 },
  plateInk: { color: '#1d2a52', rough: 0.5, metal: 0 },
  plateDark: { color: '#1c1e25', rough: 0.5, metal: 0 },
  disc: { color: '#8a8c92', rough: 0.32, metal: 0.95 },
  mirror: { color: '#b7c1cb', rough: 0.02, metal: 1 },
  exhaust: { color: '#d3d5da', rough: 0.14, metal: 1 },
  white: { color: '#f1f1ee', rough: 0.4, metal: 0 },
  cover: { color: '#e2e4e9', rough: 0.3, metal: 0 }, // (a modern sedan's flat disc wheel cover, near white: the user's reference)
  coverDark: { color: '#33363d', rough: 0.35, metal: 0 }, // (the cruiser's, in dark steel grey)
  ink: { color: '#141418', rough: 0.45, metal: 0 },
};
const CALIPER = { red: '#b81b20', grey: '#5a5d64', black: '#18181c', gold: '#b88a2a' };

// --- geometry helpers ------------------------------------------------------------------------------------------
/** Non-indexed, position only (normals and the rest are added at the end). */
function clean(g) {
  if (g.index) { const n = g.toNonIndexed(); g.dispose(); g = n; }
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  g.clearGroups();
  return g;
}
/** A closed outline [[x, y, r], …] traced into a path, each corner rounded over r (a quadratic, clamped to the edges). */
function tracePath(path, pts) {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x, y, r = 0] = pts[i], p = pts[(i + n - 1) % n], q = pts[(i + 1) % n];
    const d0 = Math.hypot(p[0] - x, p[1] - y) || 1, d1 = Math.hypot(q[0] - x, q[1] - y) || 1;
    const rr = Math.min(r, d0 * 0.45, d1 * 0.45);
    if (rr < 1e-4) { if (i) path.lineTo(x, y); else path.moveTo(x, y); continue; }
    const ax = x + ((p[0] - x) * rr) / d0, ay = y + ((p[1] - y) * rr) / d0;
    if (i) path.lineTo(ax, ay); else path.moveTo(ax, ay);
    path.quadraticCurveTo(x, y, x + ((q[0] - x) * rr) / d1, y + ((q[1] - y) * rr) / d1);
  }
  path.closePath();
  return path;
}
function shapeOf(pts, holes = []) {
  const s = tracePath(new THREE.Shape(), pts);
  for (const h of holes) if (h) s.holes.push(h instanceof THREE.Path ? h : tracePath(new THREE.Path(), h));
  return s;
}
/**
 * A shape extruded along +z, z ∈ [0, depth], its edges rounded over `bevel` in `segs` rings. `capTess`: cut the two
 * faces (not the thin walls round them) into triangles no longer than that, so a plate laid on a curved panel follows it.
 */
function extrude(shape, depth, bevel, d, steps = 1, curve = d.curve, segs = d.bevel, capTess = 0, zip = false, drop = 0) {
  const bt = segs > 0 ? Math.min(bevel, depth * 0.45) : 0;
  let g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(1e-4, depth - 2 * bt), steps: Math.max(1, steps), curveSegments: Math.max(1, curve),
    bevelEnabled: bt > 1e-5, bevelThickness: bt, bevelSize: bt, bevelOffset: -bt, bevelSegments: Math.max(1, segs),
  });
  g.translate(0, 0, bt);
  if (zip) g = zipLids(g);
  if (drop) g = dropLid(g, drop === 1 ? 0 : depth); // (a plate's face buried in the body: never seen)
  const lids = typeof capTess === 'function' || capTess > 0 ? g.groups.find((gr) => gr.materialIndex === 0) : null; // (ExtrudeGeometry: lids first, then the walls)
  if (!lids) return clean(g);
  const a = g.getAttribute('position').array, cut = lids.count * 3;
  const caps = new THREE.BufferGeometry();
  caps.setAttribute('position', new THREE.Float32BufferAttribute(a.slice(lids.start * 3, lids.start * 3 + cut), 3));
  const fine = (typeof capTess === 'function' ? capTess(caps) : tessellate(caps, capTess)).getAttribute('position').array, rest = a.slice(lids.start * 3 + cut);
  const out = new THREE.BufferGeometry(), all = new Float32Array(fine.length + rest.length);
  all.set(fine);
  all.set(rest, fine.length);
  out.setAttribute('position', new THREE.BufferAttribute(all, 3));
  g.dispose();
  return out;
}
/** A side profile (shape x = car z, y up) extruded across the car from x0 to x1. */
function extrudeAcross(shape, x0, x1, bevel, d, steps = 1, curve = d.curve, segs = d.bevel, capTess = 0, zip = false, drop = 0) {
  const g = extrude(shape, x1 - x0, bevel, d, steps, curve, segs, capTess, zip, drop);
  g.rotateY(-Math.PI / 2); // x' = -z, z' = x
  g.translate(x1, 0, 0);
  return g;
}
/**
 * Re-triangulate an extrusion's two lids — a profile that only runs one way along x (each vertical line crosses it once) —
 * as a zipper between its upper and lower edges, so every triangle spans only from one edge point to the next along x:
 * none of earcut's long slivers across the whole shape (which a bend then creases). The lids' own boundary points are
 * kept, so they still meet the walls. A lid that doubles back on itself is left as it was.
 */
function zipLids(g) {
  const lids = g.groups.find((gr) => gr.materialIndex === 0);
  if (!lids) return g;
  const a = g.getAttribute('position').array, s0 = lids.start * 3, s1 = s0 + lids.count * 3, sides = new Map();
  for (let i = s0; i < s1; i += 9) { const k = Math.round(a[i + 2] * 1e4); (sides.get(k) ?? sides.set(k, []).get(k)).push(i); }
  const lidOut = [];
  for (const tris of sides.values()) {
    const z = a[tris[0] + 2], key = (i) => `${a[i].toFixed(5)},${a[i + 1].toFixed(5)}`, at = new Map(), edges = new Map();
    let facing = 0;
    for (const i of tris) {
      const ids = [i, i + 3, i + 6].map((j) => { const k = key(j); at.set(k, [a[j], a[j + 1]]); return k; });
      facing += (a[i + 3] - a[i]) * (a[i + 7] - a[i + 1]) - (a[i + 4] - a[i + 1]) * (a[i + 6] - a[i]);
      for (let e = 0; e < 3; e++) { const p = ids[e], q = ids[(e + 1) % 3], k = p < q ? `${p}|${q}` : `${q}|${p}`; edges.set(k, (edges.get(k) ?? 0) + 1); }
    }
    const nb = new Map();
    for (const [k, n] of edges) if (n === 1) { const [p, q] = k.split('|'); (nb.get(p) ?? nb.set(p, []).get(p)).push(q); (nb.get(q) ?? nb.set(q, []).get(q)).push(p); }
    const fail = () => { for (const i of tris) lidOut.push(...a.slice(i, i + 9)); };
    if ([...nb.values()].some((v) => v.length !== 2)) { fail(); continue; }
    const loop = [nb.keys().next().value];
    for (let prev = null, cur = loop[0]; ;) { const nx = nb.get(cur).find((q) => q !== prev); if (nx === loop[0] || loop.length > nb.size) break; loop.push(nx); prev = cur; cur = nx; }
    if (loop.length !== nb.size) { fail(); continue; }
    const P = loop.map((k) => at.get(k)), n = P.length;
    let lo = 0, hi = 0;
    for (let i = 1; i < n; i++) { if (P[i][0] < P[lo][0]) lo = i; if (P[i][0] > P[hi][0]) hi = i; }
    const walk = (dir) => { const out = [P[lo]]; for (let i = lo; i !== hi;) { i = (i + dir + n) % n; out.push(P[i]); } return out; };
    let A = walk(1), B = walk(-1);
    const mono = (c) => c.every((p, i) => i === 0 || p[0] >= c[i - 1][0] - 1e-6);
    if (!mono(A) || !mono(B)) { fail(); continue; }
    if (A.reduce((t, p) => t + p[1], 0) / A.length < B.reduce((t, p) => t + p[1], 0) / B.length) [A, B] = [B, A];
    const put = (p, q, r) => {
      const ar = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      if (Math.abs(ar) < 1e-10) return;
      if (ar > 0 === facing > 0) lidOut.push(p[0], p[1], z, q[0], q[1], z, r[0], r[1], z); else lidOut.push(p[0], p[1], z, r[0], r[1], z, q[0], q[1], z);
    };
    for (let i = 0, j = 0; i < A.length - 1 || j < B.length - 1;) {
      if (j === B.length - 1 || (i < A.length - 1 && A[i + 1][0] <= B[j + 1][0])) { put(A[i], A[i + 1], B[j]); i++; } else { put(A[i], B[j + 1], B[j]); j++; }
    }
  }
  const rest = [...a.slice(0, s0), ...a.slice(s1)], out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute([...lidOut, ...rest], 3));
  out.addGroup(0, lidOut.length / 3, 0);
  out.addGroup(lidOut.length / 3, rest.length / 3, 1);
  g.dispose();
  return out;
}
/** An extrusion without its lid at z (its groups kept: lids, then walls). */
function dropLid(g, z) {
  const lids = g.groups.find((gr) => gr.materialIndex === 0);
  if (!lids) return g;
  const a = g.getAttribute('position').array, s0 = lids.start * 3, s1 = s0 + lids.count * 3, keepL = [];
  for (let i = s0; i < s1; i += 9) if (Math.abs(a[i + 2] - z) > 1e-4 || Math.abs(a[i + 5] - z) > 1e-4 || Math.abs(a[i + 8] - z) > 1e-4) keepL.push(...a.slice(i, i + 9));
  const rest = [...a.slice(0, s0), ...a.slice(s1)], out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute([...keepL, ...rest], 3));
  out.addGroup(0, keepL.length / 3, 0);
  out.addGroup(keepL.length / 3, rest.length / 3, 1);
  g.dispose();
  return out;
}
function flipWinding(g) {
  const a = g.getAttribute('position').array;
  for (let i = 0; i < a.length; i += 9) for (let k = 0; k < 3; k++) { const t = a[i + 3 + k]; a[i + 3 + k] = a[i + 6 + k]; a[i + 6 + k] = t; }
  return g;
}
/** Turn a flat piece (all its faces one way) to face +axis (0 = x, 1 = y, 2 = z). */
function faceOut(g, axis) {
  const a = g.getAttribute('position').array;
  for (let i = 0; i < a.length; i += 9) {
    const u = [a[i + 3] - a[i], a[i + 4] - a[i + 1], a[i + 5] - a[i + 2]], v = [a[i + 6] - a[i], a[i + 7] - a[i + 1], a[i + 8] - a[i + 2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]][axis];
    if (Math.abs(n) > 1e-9) return n < 0 ? flipWinding(g) : g;
  }
  return g;
}
function mirrorX(g) {
  const a = g.getAttribute('position').array;
  for (let i = 0; i < a.length; i += 3) a[i] = -a[i];
  return flipWinding(g);
}
/**
 * Split triangles until no edge is longer than maxLen (so a flat plate or a flank can follow a curved panel). Conforming:
 * whether an edge is halved depends only on that edge, so the two triangles that share it always split it at the same
 * point — no T-junctions, so nothing cracks open when the result is bent.
 */
function tessellate(g, maxLen) {
  if (!maxLen) return g;
  const m2 = maxLen * maxLen;
  return splitEdges(g, (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 > m2);
}
// --- the lean kits' shape: a rounded section -----------------------------------------------------------------------------
// A lean body (the sedan family) is still its side profile extruded across the car, but then bent into a rounded section
// (leanBodyWarp): its top edge — over the hood, the doors' shoulders, the trunk — rolled over a big radius (round.endR over
// the hood and trunk, round.cabR along the cabin, where the glass rises out of it), the flanks bulging out at the shoulder
// line and rolling in under it to the sills, the nose and tail narrowing (pinch) and curving back (endK) in plan. The
// glasshouse (leanGlassWarp) rolls its roof into the side glass the same way (round.glass) and leans in (th). Every cut
// these bends need is made by sliceFields (leanCuts), and no others.
/** A table of a line y(z) for quick lookups, every 2 cm from z0 to z1 (clamped past them). */
function lineTable(fn, z0, z1, step = 0.02) {
  const n = Math.ceil((z1 - z0) / step), v = new Float32Array(n + 1);
  for (let i = 0; i <= n; i++) v[i] = fn(z0 + i * step);
  return (z) => { const t = Math.max(0, Math.min(n, (z - z0) / step)), i = Math.min(n - 1, Math.floor(t)); return v[i] + (v[i + 1] - v[i]) * (t - i); };
}
/**
 * Round a box's edge in its section: a point (ax = |x|, y) inside the square R in from the side face (x = cx + R) and the
 * top (y = cy + R) is pushed out along the ray from its centre (cx, cy) so that the box's own corner — rounded over b in
 * `segs` flat steps, as ExtrudeGeometry bevels it — lands on the circle of radius R. Outside the square: unchanged.
 */
function roundCorner(ax, y, cx, cy, R, b, segs) {
  if (ax <= cx || y <= cy) return [ax, y];
  const dx = ax - cx, dy = y - cy, t = Math.hypot(dx, dy), c = dx / t, sn = dy / t;
  const pts = [[R, 0]]; // the square's boundary: up the side, round the bevel, along the top
  if (b > 0 && segs > 0) for (let j = 0; j <= segs; j++) { const q = ((j / segs) * Math.PI) / 2; pts.push([R - b + b * Math.cos(q), R - b + b * Math.sin(q)]); }
  else pts.push([R, R]);
  pts.push([0, R]);
  let tb = t;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [px, py] = pts[i], ex = pts[i + 1][0] - px, ey = pts[i + 1][1] - py, det = ex * sn - c * ey;
    if (Math.abs(det) < 1e-12) continue;
    const hit = (ex * py - px * ey) / det, u = (c * py - sn * px) / det;
    if (u >= -1e-9 && u <= 1 + 1e-9 && hit > 0) { tb = hit; break; }
  }
  const k = R / tb;
  return [cx + dx * k, cy + dy * k];
}
const smooth01 = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
/** The lean body's bend (see above). */
function leanBodyWarp(kit) {
  const s = kit.s, zs = s.L / 2 - s.endLen, S = s.shoulder, H = s.haunch;
  return (g) => {
    const { top, R, nose, tail } = kit.leanBody(), a = g.getAttribute('position').array, segs = kit.d.bevel;
    for (let i = 0; i < a.length; i += 3) {
      const x = a[i], y0 = a[i + 1], z0 = a[i + 2], r0 = R(z0);
      // the nose's and tail's corners rounded in plan (over the hood's and trunk's radius), then the top edge in section.
      // (Everything after the first rounding goes by where a point was rounded to, not where it began: a flank's point
      // and a face's point that meet at a rounded corner started 7 cm apart, and must be bent alike there, or it folds.)
      let ax = Math.abs(x), z = z0;
      if (z0 > 0) [ax, z] = roundCorner(ax, z0, s.hw - r0, nose(y0) - r0, r0, s.bevel, segs);
      else { let m; [ax, m] = roundCorner(ax, -z0, s.hw - r0, -tail(y0) - r0, r0, s.bevel, segs); z = -m; }
      const T = top(z), r = R(z), u = ax / s.hw; // (u: the curve back in plan goes by this, not by height: no shear up the flank)
      let y;
      [ax, y] = roundCorner(ax, y0, s.hw - r, T - r, r, s.bevel, segs);
      let k = 1;
      if (y < S) k -= s.roll * (1 - Math.max(0, (y - s.yB) / (S - s.yB))) ** 2; // (rolling in to the sills)
      else k -= s.lean * Math.min(1, (y - S) / Math.max(0.05, T - S)) ** 2; // (and a little over the shoulder)
      const E = z < 0 ? s.rearEnd ?? s : s, f = Math.max(0, Math.min(1, (Math.abs(z) - zs) / s.endLen)), f2 = f * f;
      k *= 1 - E.pinch * f2;
      if (H) { // the haunches: the flank swelling out over each wheel, from over the arch's foot up through the shoulder
        const t = Math.min(1, Math.abs(Math.abs(z) - s.wheelZ) / H.w);
        k *= 1 + H.b * (0.5 + 0.5 * Math.cos(Math.PI * t)) * smooth01((y - s.yB - 0.12) / 0.45);
      }
      a[i] = Math.sign(x) * ax * k;
      a[i + 1] = y;
      a[i + 2] = z - Math.sign(z) * E.endK * f2 * Math.min(1.5, u * u);
    }
  };
}
/** The lean glasshouse's bend: the roof rolled into the side glass, the glass leaning in, the ends' plan as the body's. */
function leanGlassWarp(kit) {
  const s = kit.s, zs = s.L / 2 - s.endLen, r = s.round.glass;
  return (g) => {
    const { gtop } = kit.leanGlass(), a = g.getAttribute('position').array, segs = kit.d.bevel;
    for (let i = 0; i < a.length; i += 3) {
      const x = a[i], z = a[i + 2], T = gtop(z);
      const [ax, y] = roundCorner(Math.abs(x), a[i + 1], s.ghHW - r, T - r, r, 0.045, segs), u = ax / s.hw;
      const E = z < 0 ? s.rearEnd ?? s : s, f = Math.max(0, Math.min(1, (Math.abs(z) - zs) / s.endLen)), f2 = f * f;
      const k = (1 - s.th * Math.max(0, Math.min(1, (y - s.belt) / (s.roof - s.belt)))) * (1 - E.pinch * f2);
      a[i] = Math.sign(x) * ax * k;
      a[i + 1] = y;
      a[i + 2] = z - Math.sign(z) * E.endK * f2 * Math.min(1.5, u * u);
    }
  };
}
/**
 * The lean kits' cuts, for sliceFields: the body ({ body }) at levels down the flank under the shoulder line (d.body
 * apart), through the rounded top edge (d.round levels, both ways), and across and along the ends (d.end apart); the
 * glasshouse ({ glass }) through its rounded roof edge and the ends. `body.across(g, z)`: a plate built flat for the
 * nose (z > 0) or tail, cut through the rounding there and across the car.
 */
function leanCuts(kit) {
  const s = kit.s, d = kit.d, zs = s.L / 2 - s.endLen, S = s.shoulder;
  const ys = [S], ny = Math.max(1, Math.ceil((S - s.yB) / d.body));
  for (let k = 1; k < ny; k++) ys.push(S - ((S - s.yB) * k) / ny);
  const zl = [], nz = Math.max(1, Math.ceil(s.endLen / d.end));
  for (let k = 0; k < nz; k++) { const z = zs + (s.endLen * k) / nz; zl.push(z, -z); }
  const span = (a, b, n) => { for (let k = 0; k <= n; k++) zl.push(a + ((b - a) * k) / n); };
  const r = s.round, nr = Math.max(1, Math.round(r.ramp / (d.end / 3)));
  span(r.cab[1], r.cab[1] + r.ramp, nr); // (through the top edge's radius growing from the cabin's to the hood's and trunk's)
  span(r.cab[0] - r.ramp, r.cab[0], nr);
  if (s.haunch) for (const zw of [-s.wheelZ, s.wheelZ]) span(zw - s.haunch.w, zw + s.haunch.w, 2 * Math.max(1, Math.round(s.haunch.w / d.end)));
  zl.sort((p, q) => p - q);
  for (let k = zl.length - 1; k > 0; k--) if (zl[k] - zl[k - 1] < 0.03) zl.splice(k, 1); // (planes all but on top of each other: one)
  const xl = [], nx = Math.max(2, Math.round((2 * s.hw) / d.end));
  for (let k = 1; k < nx; k++) xl.push(-s.hw + (2 * s.hw * k) / nx);
  const band = Array.from({ length: d.round }, (_, k) => (k + 1) / d.round);
  // (the curve in plan across the ends: not under the car, where nobody looks)
  const inEnd = (poly) => (Math.abs(poly.reduce((t, p) => t + p[2], 0) / poly.length) > zs && poly.reduce((t, p) => t + p[1], 0) / poly.length > s.yB + 0.06 ? [[(p) => p[0], xl]] : []);
  // (the cuts across a rounded top edge only where it rounds: 4 cm under it, the field runs away so no level is met)
  const edge = (hw, T, r, p, sx) => (hw - sx * p[0]) / r + 8 * Math.max(0, T - r - 0.04 - p[1]);
  const body = (g) => {
    const { top, R, nose, tail } = kit.leanBody(), f = (sx) => (p) => edge(s.hw, top(p[2]), R(p[2]), p, sx);
    return sliceFields(g, [[(p) => p[1], ys], [(p) => (top(p[2]) - p[1]) / R(p[2]), band], [f(1), band], [f(-1), band],
      [(p) => (nose(p[1]) - p[2]) / R(p[2]), band], [(p) => (p[2] - tail(p[1])) / R(p[2]), band], [(p) => p[2], zl]], inEnd);
  };
  body.across = (g, z) => { // (on a nose or tail face the corners round in plan at every height: cut through them all the way down)
    const { top, R } = kit.leanBody(), T = top(z), r = R(z);
    return sliceFields(g, [[(p) => (T - p[1]) / r, band], [(p) => (s.hw - p[0]) / r, band], [(p) => (s.hw + p[0]) / r, band], [(p) => p[0], xl]]);
  };
  const glass = (g) => {
    const { gtop } = kit.leanGlass(), r = s.round.glass, f = (sx) => (p) => edge(s.ghHW, gtop(p[2]), r, p, sx);
    return sliceFields(g, [[(p) => (gtop(p[2]) - p[1]) / r, band], [f(1), band], [f(-1), band], [(p) => p[2], zl]], inEnd);
  };
  return { body, glass };
}
/** A closed outline [[z, y]…] (counter-clockwise) moved in by d, each corner along its bisector (a mitre, held to 3d). */
function insetPoly(P, d) {
  const n = P.length;
  return P.map((p, i) => {
    const a = P[(i + n - 1) % n], c = P[(i + 1) % n];
    const e0 = [p[0] - a[0], p[1] - a[1]], e1 = [c[0] - p[0], c[1] - p[1]], l0 = Math.hypot(...e0) || 1, l1 = Math.hypot(...e1) || 1;
    const n0 = [-e0[1] / l0, e0[0] / l0], n1 = [-e1[1] / l1, e1[0] / l1]; // (inward: left of a counter-clockwise run)
    let mx = n0[0] + n1[0], my = n0[1] + n1[1];
    const ml = Math.hypot(mx, my) || 1;
    mx /= ml; my /= ml;
    const k = d / Math.max(1 / 3, mx * n0[0] + my * n0[1]);
    return [p[0] + mx * k, p[1] + my * k];
  });
}
/** Triangles between two runs of points ordered along `ax` (0 = z of [z, y], or an index into [x, y, z]), each step the
 *  shorter: a zipper. Both runs start together and end together. */
function zipRuns(A, C, ax, out) {
  for (let i = 0, j = 0; i < A.length - 1 || j < C.length - 1;) {
    if (j === C.length - 1 || (i < A.length - 1 && A[i + 1][ax] <= C[j + 1][ax])) { out.push([A[i], A[i + 1], C[j]]); i++; } else { out.push([A[i], C[j + 1], C[j]]); j++; }
  }
}
/**
 * A lean kit's extruded profile built as a grid, with vertices only where the bend needs them (the extrusion
 * ExtrudeGeometry would make, cut up, has them everywhere): the outline [[z, y]…] (closed; it must run one way along z,
 * each vertical line crossing it once) extruded across the car from −hw to hw, its edges rounded over b in `segs` steps
 * as ExtrudeGeometry bevels them. Each flank is stations (along z: `stations`, and the outline's own points within
 * `keep` of either end) × rows (`rows(z, bot, top)`: the same number of heights at every station), its edges following
 * the outline point by point; each wall (the outline's run, across the car) has `cols(z, y)` x's besides the bevel's, and
 * `skip(z, y)` leaves one out (a floor nobody sees). Returns [{ t: [[x, y, z] ×3], cap: ±1 } | { t, wall: true }], every
 * triangle facing out.
 */
function gridProfile(outline, { hw, b, segs, stations = [], keep = 0, rows, cols, skip = () => false }) {
  let P = outline.map((p) => [p[0], p[1]]);
  let area = 0;
  for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; area += p[0] * q[1] - q[0] * p[1]; }
  if (area < 0) P.reverse();
  const n = P.length, nr = b > 0 && segs > 0 ? segs : 0, rings = [];
  for (let k = 0; k <= nr; k++) { const th = nr ? ((k / nr) * Math.PI) / 2 : Math.PI / 2; rings.push({ x: nr ? hw - b + b * Math.cos(th) : hw, pts: nr ? insetPoly(P, b * (1 - Math.sin(th))) : P }); }
  const C = rings[0].pts; // the flanks' edge
  let i0 = 0, i1 = 0;
  for (let i = 1; i < n; i++) { if (C[i][0] < C[i0][0]) i0 = i; if (C[i][0] > C[i1][0]) i1 = i; }
  const z0 = C[i0][0], z1 = C[i1][0];
  // (counter-clockwise: the lower run goes forward from the back tip, the upper one comes back over the top)
  const runL = [], runU = [];
  for (let i = i0; ; i = (i + 1) % n) { runL.push(i); if (i === i1) break; }
  for (let i = i1; ; i = (i + 1) % n) { runU.push(i); if (i === i0) break; }
  for (const run of [runL, runU]) for (let k = 1; k < run.length; k++) {
    const dz = C[run[k]][0] - C[run[k - 1]][0];
    if (run === runL ? dz < -1e-6 : dz > 1e-6) { console.warn('gridProfile: the outline doubles back near', C[run[k]]); break; }
  }
  const Z = new Set([z0, z1]), near = (z) => C.some((p) => Math.abs(p[0] - z) < 3e-3); // (a station a hair off a point of the outline: slivers)
  for (const z of stations) if (z > z0 + 1e-4 && z < z1 - 1e-4 && !near(z)) Z.add(z);
  for (const i of [...runL, ...runU]) if (C[i][0] < z0 + keep || C[i][0] > z1 - keep) Z.add(C[i][0]);
  const hit = (run, z) => { // (both runs are in the outline's own order: each step is the edge from run[k])
    for (let k = 0; k + 1 < run.length; k++) {
      const a = run[k], c = run[k + 1], za = C[a][0], zc = C[c][0];
      if ((z - za) * (z - zc) > 0 || za === zc) continue;
      const t = (z - za) / (zc - za); // (a hair from a point of the outline: that point, not a sliver beside it)
      return t < 1e-4 ? { e: a, t: 0 } : t > 1 - 1e-4 ? { e: c, t: 0 } : { e: a, t };
    }
    const i = z <= z0 + 1e-9 ? i0 : i1;
    return { e: i, t: 0 };
  };
  const on = (r, { e, t }) => { const a = rings[r].pts[e], c = rings[r].pts[(e + 1) % n]; return [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t]; };
  const key = ({ e, t }) => (t >= 1 - 1e-7 ? `${(e + 1) % n}:${(0).toFixed(7)}` : `${e}:${t.toFixed(7)}`);
  let samples, capTris;
  // (built, then checked: where the outline between two stations strays past the nearest row — an arch rising through
  // the lowest, a nose dropping through the highest — the offending point becomes a station too, and it's built again)
  for (let pass = 0; pass < 8; pass++) {
    const st = [...Z].sort((p, q) => p - q).filter((z, k, a) => k === 0 || z - a[k - 1] > 1e-5);
    const H = st.map((z) => ({ z, L: hit(runL, z), U: hit(runU, z) }));
    const cuts = Array.from({ length: n }, () => [0]);
    for (const h of H) for (const { e, t } of [h.L, h.U]) if (t > 1e-7 && t < 1 - 1e-7) cuts[e].push(t);
    samples = [];
    for (let e = 0; e < n; e++) for (const t of [...new Set(cuts[e])].sort((p, q) => p - q)) samples.push({ e, t });
    const at = new Map(samples.map((sm, k) => [key(sm), k]));
    const runBetween = (ka, kb) => {
      if (ka === undefined || kb === undefined) throw new Error('gridProfile: a station missed the outline');
      const r = [];
      for (let k = ka; ; k = (k + 1) % samples.length) { r.push(on(0, samples[k])); if (k === kb || r.length > samples.length) break; }
      return r;
    };
    capTris = [];
    const stray = [];
    for (let k = 0; k + 1 < H.length; k++) {
      const A = H[k], B = H[k + 1];
      const bA = on(0, A.L), tA = on(0, A.U), bB = on(0, B.L), tB = on(0, B.U);
      // (each station's rows: those clear of its edges by 5 mm, at least one; a tip, where the edges meet, is its own row)
      const rowsAt = (z, b, t) => {
        if (t[1] - b[1] < 0.012) return [[z, (b[1] + t[1]) / 2]];
        const ys = rows(z, b[1], t[1]).filter((y) => y > b[1] + 0.005 && y < t[1] - 0.005).sort((p, q) => p - q).filter((y, k, a) => k === 0 || y - a[k - 1] > 0.005);
        return (ys.length ? ys : [(b[1] + t[1]) / 2]).map((y) => [z, y]);
      };
      const rA = rowsAt(A.z, bA, tA), rB = rowsAt(B.z, bB, tB);
      const low = runBetween(at.get(key(A.L)), at.get(key(B.L))); // (forward along the lower run: z rising)
      const high = runBetween(at.get(key(B.U)), at.get(key(A.U))).reverse();
      const cell = [], ladder = [];
      zipRuns(low, [rA[0], rB[0]], 0, cell);
      zipRuns([rA[rA.length - 1], rB[rB.length - 1]], high, 0, cell);
      zipRuns(rA, rB, 1, ladder); // (the rows between the two stations, rung by rung up the heights: always sound)
      // (every triangle against the edges turns counter-clockwise in (z, y) in a sound cell; one that turns back means the
      // outline strayed past a row or bent in towards them — an arch — between these stations: its points become stations)
      if (cell.some(([p, q, r]) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) < -1e-9)) for (const v of [...low.slice(1, -1), ...high.slice(1, -1)]) stray.push(v[0]);
      cell.push(...ladder);
      capTris.push(...cell);
    }
    if (!stray.length) break;
    for (const z of stray) Z.add(z);
  }
  const out = [];
  for (const [p, q, r] of capTris) {
    const ar = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    if (Math.abs(ar) < 2e-5) continue; // (under 0.1 cm²: a sliver, whose facing a bend can flip)
    for (const sx of [-1, 1]) { // (seen from +x, z runs left to right: counter-clockwise in (z, y) faces −x)
      const T = [p, q, r].map((v) => [sx * hw, v[1], v[0]]);
      out.push({ t: (ar > 0) === (sx < 0) ? T : [T[0], T[2], T[1]], cap: sx });
    }
  }
  // the walls: the outline's run, across the car from one flank's edge round the bevel to the other's
  const across = (s, k) => { // (cols gets the run's outward normal's y there: a wall facing down — a wheel well's roof, under a bumper — needs none)
    const m = on(nr, s), pv = on(nr, samples[(k + samples.length - 1) % samples.length]), nx = on(nr, samples[(k + 1) % samples.length]);
    const ez = nx[0] - pv[0], ey = nx[1] - pv[1], up = -ez / (Math.hypot(ez, ey) || 1);
    const xs = cols(m[0], m[1], up).filter((x) => Math.abs(x) < rings[nr].x - 1e-4).sort((p, q) => p - q), list = [];
    for (let r = 0; r <= nr; r++) { const v = on(r, s); list.push([-rings[r].x, v[1], v[0]]); }
    for (const x of xs) list.push([x, m[1], m[0]]);
    for (let r = nr; r >= 0; r--) { const v = on(r, s); list.push([rings[r].x, v[1], v[0]]); }
    return list;
  };
  const lists = samples.map((sm, k) => across(sm, k));
  for (let k = 0; k < samples.length; k++) {
    const A = lists[k], B = lists[(k + 1) % samples.length], a = on(nr, samples[k]), c = on(nr, samples[(k + 1) % samples.length]);
    if (skip((a[0] + c[0]) / 2, (a[1] + c[1]) / 2)) continue;
    const oy = -(c[0] - a[0]), oz = c[1] - a[1], tris = []; // (outward: right of a counter-clockwise run, in (y, z))
    zipRuns(A, B, 0, tris);
    // (a zipper winds every triangle of its strip the same way: which way is settled once, by the strip as a whole)
    let dot = 0;
    const ok = tris.filter(([p, q, r]) => {
      const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
      dot += ny * oy + nz * oz;
      return nx * nx + ny * ny + nz * nz > 1e-16;
    });
    for (const [p, q, r] of ok) out.push({ t: dot >= 0 ? [p, q, r] : [p, r, q], wall: true });
  }
  return out;
}
/** Triangles from gridProfile (or any [{ t }]) as a position-only geometry. */
function trisGeometry(list) {
  const pos = new Float32Array(list.length * 9);
  list.forEach(({ t }, i) => { for (let k = 0; k < 3; k++) pos.set(t[k], i * 9 + k * 3); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return g;
}
/** Is a quad [a, b, c, d] flat (its two halves' normals agree) and convex (every corner turns the same way)? */
function flatConvex(q) {
  const nrm = (p, r, t) => { const u = [r[0] - p[0], r[1] - p[1], r[2] - p[2]], v = [t[0] - p[0], t[1] - p[1], t[2] - p[2]]; return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; };
  const ns = [0, 1, 2, 3].map((k) => nrm(q[k], q[(k + 1) % 4], q[(k + 3) % 4]));
  const len = (n) => Math.hypot(n[0], n[1], n[2]);
  for (let k = 1; k < 4; k++) {
    const l = len(ns[0]) * len(ns[k]);
    if (l < 1e-14 || (ns[0][0] * ns[k][0] + ns[0][1] * ns[k][1] + ns[0][2] * ns[k][2]) / l < 0.9995) return false;
  }
  return true;
}
/**
 * Cut every triangle along level sets of scalar fields — `fields`: [[f(p), levels], …] — then each piece along `more(piece)`
 * (fields of position alone). A field is taken as linear across each triangle (its corners' values, interpolated), so every
 * piece stays convex, and an edge two faces share is cut at the same points from both sides (no cracks). A wall quad (two
 * triangles abd, bcd whose a, d and b, c differ only in x, as ExtrudeGeometry's across-the-car walls) is cut whole.
 */
function sliceFields(g, fields, more = () => []) {
  const a = g.getAttribute('position').array, out = [], nf = fields.length;
  const less = (p, q) => p[0] < q[0] || (p[0] === q[0] && (p[1] < q[1] || (p[1] === q[1] && p[2] < q[2])));
  const split = (poly, val, lv) => {
    let below = false, above = false;
    for (const P of poly) { const v = val(P); if (v < lv - 1e-7) below = true; else if (v > lv + 1e-7) above = true; }
    if (!below || !above) return [poly];
    const lo = [], hi = [];
    for (let i = 0; i < poly.length; i++) {
      const P = poly[i], Q = poly[(i + 1) % poly.length], dp = val(P) - lv, dq = val(Q) - lv;
      if (dp <= 1e-7) lo.push(P);
      if (dp >= -1e-7) hi.push(P);
      if ((dp < -1e-7 && dq > 1e-7) || (dp > 1e-7 && dq < -1e-7)) {
        const [U, W] = less(P.p, Q.p) ? [P, Q] : [Q, P], vu = val(U), t = (lv - vu) / (val(W) - vu); // (from the same end on both sides)
        const M = { p: [0, 1, 2].map((k) => U.p[k] + (W.p[k] - U.p[k]) * t), v: U.v.map((x, k) => x + (W.v[k] - x) * t) };
        lo.push(M);
        hi.push(M);
      }
    }
    return [lo, hi].filter((x) => x.length >= 3);
  };
  const mk = (i) => { const p = [a[i], a[i + 1], a[i + 2]]; return { p, v: fields.map(([f]) => f(p)) }; };
  const same = (i, j) => a[i] === a[j] && a[i + 1] === a[j + 1] && a[i + 2] === a[j + 2];
  const yz = (i, j) => Math.abs(a[i + 1] - a[j + 1]) < 1e-6 && Math.abs(a[i + 2] - a[j + 2]) < 1e-6;
  for (let i = 0; i < a.length; i += 9) {
    let poly = [mk(i), mk(i + 3), mk(i + 6)];
    if (i + 17 < a.length && same(i + 9, i + 3) && same(i + 15, i + 6) && yz(i, i + 6) && yz(i + 3, i + 12)) {
      const q = [mk(i), mk(i + 3), mk(i + 12), mk(i + 6)];
      if (flatConvex(q.map((P) => P.p))) { poly = q; i += 9; }
    }
    let polys = [poly];
    for (let f = 0; f < nf; f++) for (const lv of fields[f][1]) polys = polys.flatMap((P) => split(P, (Q) => Q.v[f], lv));
    for (let P of polys) {
      let pieces = [P];
      for (const [f, lvs] of more(P.map((Q) => Q.p))) for (const lv of lvs) pieces = pieces.flatMap((Q) => split(Q, (V) => f(V.p), lv));
      for (const poly2 of pieces) for (let k = 1; k + 1 < poly2.length; k++) {
        const p = poly2[0].p, q = poly2[k].p, r = poly2[k + 1].p;
        const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
        if ((uy * vz - uz * vy) ** 2 + (uz * vx - ux * vz) ** 2 + (ux * vy - uy * vx) ** 2 < 1e-14) continue;
        out.push(...p, ...q, ...r);
      }
    }
  }
  const n = new THREE.BufferGeometry();
  n.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return n;
}
/** Split triangles in half along every edge `long(p, q)` says is too long (conforming: it looks at the edge alone). */
function splitEdges(g, long) {
  const a = g.getAttribute('position').array, out = [];
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
  const rec = (p, q, r, depth) => {
    const sa = long(p, q), sb = long(q, r), sc = long(r, p);
    if ((!sa && !sb && !sc) || depth >= 9) { out.push(p[0], p[1], p[2], q[0], q[1], q[2], r[0], r[1], r[2]); return; }
    const ab = sa && mid(p, q), bc = sb && mid(q, r), ca = sc && mid(r, p), d = depth + 1;
    if (sa && sb && sc) { rec(p, ab, ca, d); rec(ab, q, bc, d); rec(ca, bc, r, d); rec(ab, bc, ca, d); }
    else if (sa && sb) { rec(p, ab, r, d); rec(ab, bc, r, d); rec(ab, q, bc, d); }
    else if (sb && sc) { rec(p, q, ca, d); rec(q, bc, ca, d); rec(ca, bc, r, d); }
    else if (sc && sa) { rec(p, ab, ca, d); rec(ab, q, r, d); rec(ab, r, ca, d); }
    else if (sa) { rec(p, ab, r, d); rec(ab, q, r, d); }
    else if (sb) { rec(p, q, bc, d); rec(p, bc, r, d); }
    else { rec(p, q, ca, d); rec(q, r, ca, d); }
  };
  for (let i = 0; i < a.length; i += 9) rec([a[i], a[i + 1], a[i + 2]], [a[i + 3], a[i + 4], a[i + 5]], [a[i + 6], a[i + 7], a[i + 8]], 0);
  const n = new THREE.BufferGeometry();
  n.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return n;
}
/**
 * Normals smooth across edges gentler than `crease` (radians), each face weighted by its area — so a sliver (a bent
 * grid's thin pieces, whose facing means nothing) counts for nothing; toCreasedNormals counts every face alike.
 */
function areaNormals(g, crease) {
  const a = g.getAttribute('position').array, n = a.length / 9, fn = new Float32Array(n * 3), unit = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) {
    const i = t * 9, ux = a[i + 3] - a[i], uy = a[i + 4] - a[i + 1], uz = a[i + 5] - a[i + 2], vx = a[i + 6] - a[i], vy = a[i + 7] - a[i + 1], vz = a[i + 8] - a[i + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
    fn.set([x, y, z], t * 3);
    unit.set([x / l, y / l, z / l], t * 3);
  }
  const key = (i) => `${Math.round(a[i] * 1e4)},${Math.round(a[i + 1] * 1e4)},${Math.round(a[i + 2] * 1e4)}`, at = new Map();
  for (let v = 0; v < n * 3; v++) { const k = key(v * 3); (at.get(k) ?? at.set(k, []).get(k)).push(Math.floor(v / 3)); }
  // (a sliver's own facing is noise: it takes its reference from the sound faces round the point instead)
  const sound = new Uint8Array(n);
  for (let t = 0; t < n; t++) {
    const i = t * 9, e = (p, q) => (a[i + q] - a[i + p]) ** 2 + (a[i + q + 1] - a[i + p + 1]) ** 2 + (a[i + q + 2] - a[i + p + 2]) ** 2;
    sound[t] = (2 * Math.sqrt(3) * Math.hypot(fn[t * 3], fn[t * 3 + 1], fn[t * 3 + 2])) / (e(0, 3) + e(3, 6) + e(6, 0) || 1) > 0.05 ? 1 : 0;
  }
  const out = new Float32Array(n * 9), dot = Math.cos(crease);
  for (let v = 0; v < n * 3; v++) {
    const t = Math.floor(v / 3), near = at.get(key(v * 3));
    let rx = unit[t * 3], ry = unit[t * 3 + 1], rz = unit[t * 3 + 2];
    if (!sound[t]) {
      let sx = 0, sy = 0, sz = 0;
      for (const o of near) if (sound[o]) { sx += fn[o * 3]; sy += fn[o * 3 + 1]; sz += fn[o * 3 + 2]; }
      const l = Math.hypot(sx, sy, sz);
      if (l > 1e-12) { rx = sx / l; ry = sy / l; rz = sz / l; }
    }
    let x = 0, y = 0, z = 0;
    for (const o of near) {
      if (unit[o * 3] * rx + unit[o * 3 + 1] * ry + unit[o * 3 + 2] * rz < dot) continue;
      x += fn[o * 3]; y += fn[o * 3 + 1]; z += fn[o * 3 + 2];
    }
    const l = Math.hypot(x, y, z);
    if (l > 1e-12) out.set([x / l, y / l, z / l], v * 3); else out.set(unit.subarray(t * 3, t * 3 + 3), v * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return g;
}
/** Normals: smooth across edges gentler than `crease` (radians), else faceted. */
function withNormals(g, crease = 0) {
  if (crease > 0) return toCreasedNormals(g.scale(10, 10, 10), crease).scale(0.1, 0.1, 0.1); // (its vertex hash is 1/100 of a unit: in mm, not cm)
  g.computeVertexNormals();
  return g;
}
/** The parts material's per-vertex attributes for one finish. */
function colorize(g, fin) {
  const n = g.getAttribute('position').count, c = new THREE.Color(fin.color);
  const col = new Float32Array(n * 3), pbr = new Float32Array(n * 3), lamp = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    pbr[i * 3] = fin.rough; pbr[i * 3 + 1] = fin.metal; pbr[i * 3 + 2] = fin.clear ?? 0;
    lamp[i] = fin.lamp ?? 0;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('pbr', new THREE.BufferAttribute(pbr, 3));
  g.setAttribute('lamp', new THREE.BufferAttribute(lamp, 1));
  return g;
}
/** Shared geometry lives as long as the page: a car's owner disposing its parts mustn't free them for every other car. */
function keep(g) {
  g.computeBoundingSphere();
  g.computeBoundingBox();
  g.dispose = () => {};
  return g;
}
/** Offset a closed outline [[x, y, r]…] outward by d (a window seal round its glass). */
function offsetPoly(pts, d) {
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  const s = area > 0 ? 1 : -1;
  const nrm = (p, q) => { const ex = q[0] - p[0], ey = q[1] - p[1], l = Math.hypot(ex, ey) || 1; return [(s * ey) / l, (-s * ex) / l]; };
  return pts.map((p, i) => {
    const a = nrm(pts[(i + n - 1) % n], p), b = nrm(p, pts[(i + 1) % n]);
    let mx = a[0] + b[0], my = a[1] + b[1];
    const l = Math.hypot(mx, my) || 1;
    mx /= l; my /= l;
    const k = d / Math.max(0.35, mx * a[0] + my * a[1]);
    return [p[0] + mx * k, p[1] + my * k, (p[2] ?? 0) + d];
  });
}
/** Points round a wheel arch (car z, y) from its back foot over the top to its front foot, on the floor line yB. `upright`:
 *  under the axle its sides drop straight (a hair outward) to the floor instead of curving back in under the wheel — so
 *  the outline runs one way along z (gridProfile). */
function archPts(zc, yc, R, yB, segs, upright = false) {
  const a0 = Math.asin(Math.max(-1, Math.min(1, (yB - yc) / R))), out = [];
  for (let i = 0; i <= segs; i++) {
    const a = Math.PI - a0 - ((Math.PI - 2 * a0) * i) / segs, y = yc + R * Math.sin(a);
    out.push([upright && y < yc ? zc + Math.sign(Math.cos(a)) * (R + 1e-3 * (yc - y)) : zc + R * Math.cos(a), y, 0]);
  }
  return out;
}

/** A closed side profile, sampled: where its front / rear surface is at a height, where its top is at a z. */
class Outline {
  constructor(shape, div = 16) {
    this.p = shape.getPoints(div).map((v) => [v.x, v.y]);
  }
  zAt(y, front = true) {
    let best = front ? -Infinity : Infinity;
    const p = this.p;
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      if ((a[1] - y) * (b[1] - y) > 0 || a[1] === b[1]) continue;
      const z = a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
      best = front ? Math.max(best, z) : Math.min(best, z);
    }
    return Number.isFinite(best) ? best : 0;
  }
  yAt(z, top = true) {
    let best = top ? -Infinity : Infinity;
    const p = this.p;
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      if ((a[0] - z) * (b[0] - z) > 0 || a[0] === b[0]) continue;
      const y = a[1] + ((z - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
      best = top ? Math.max(best, y) : Math.min(best, y);
    }
    return Number.isFinite(best) ? best : 0;
  }
}

/** A side window's daylight opening: the glasshouse's top line `fw` down, from z0 to z1 above the sill yb. */
function windowPoly(gh, z0, z1, yb, fw, n) {
  const tops = [];
  for (let i = 0; i <= n; i++) {
    const z = z0 + ((z1 - z0) * i) / n, t = gh.yAt(z, true) - fw;
    if (t > yb + 0.05) tops.push([z, t, 0]);
  }
  if (tops.length < 2) return null;
  const f = tops[0], r = tops[tops.length - 1];
  const up = tops.reverse().map((p, i, a) => [p[0], p[1], i === 0 ? 0.03 : i === a.length - 1 ? 0.015 : 0]);
  return [[f[0], yb, 0.02], [r[0], yb, 0.03], ...up];
}

// --- the kit: one kind's parts, sorted into what they're drawn with -------------------------------------------------
class Kit {
  constructor(spec, d) {
    this.s = spec;
    this.d = d;
    this.paintB = new Map(); // paint key ('body' or a fixed colour) → geometries
    this.glassB = new Map();
    this.partsB = [];
    this.tails = [];
    this.heads = [];
    this.warpFn = spec.lean ? leanBodyWarp(this) : makeWarp(spec);
    this.ghWarpFn = spec.lean ? leanGlassWarp(this) : this.warpFn; // (the glasshouse: glass, frames, roof panel)
    const cuts = spec.lean ? leanCuts(this) : null; // (a lean kit's body, glasshouse and plates: cut only where they bend)
    this.cut = cuts?.body ?? null;
    this.ghCut = cuts?.glass ?? null;
  }
  /** A lean kit's body lines, once the profile's built: its top line, and the radius its top edge rounds over at a z. */
  leanBody() {
    if (this._lb) return this._lb;
    const s = this.s, r = s.round, [ta, tb] = s.topZ, body = this.body;
    const top = lineTable((z) => body.yAt(Math.max(ta, Math.min(tb, z)), true), -s.L / 2 - 0.3, s.L / 2 + 0.3); // (past topZ the nose and tail fall away: not 'top')
    const R = (z) => r.cabR + (r.endR - r.cabR) * smooth01((z > r.cab[1] ? z - r.cab[1] : z < r.cab[0] ? r.cab[0] - z : 0) / r.ramp);
    // the nose's and tail's faces, z at a height (held from faceY up: over it is the hood or the trunk, not a face)
    // (one line each, the nose's and tail's furthest points: a corner that rounded about a face sloping with height
    // would shear the flank up and down it, and fold its thin pieces over)
    const zf = Math.max(...s.body.map((p) => p[0])), zr = Math.min(...s.body.map((p) => p[0]));
    const nose = () => zf, tail = () => zr;
    return (this._lb = { top, R, nose, tail });
  }
  /** …and its glasshouse's top line. */
  leanGlass() {
    if (this._lg) return this._lg;
    const zs = this.s.gh.map((p) => p[0]), z0 = Math.min(...zs) + 1e-3, z1 = Math.max(...zs) - 1e-3, gh = this.gh;
    return (this._lg = { gtop: lineTable((z) => gh.yAt(Math.max(z0, Math.min(z1, z)), true), z0 - 0.3, z1 + 0.3) });
  }
  shape(g, { warp = true, tess = 0, crease = 0 } = {}) {
    if (tess) g = typeof tess === 'function' ? tess(g) : tessellate(g, tess);
    if (warp === 'gh') this.ghWarpFn(g); else if (warp) this.warpFn(g);
    if (this.stats) { // (kitStats: triangles by the function that made them)
      const at = new Error().stack.split('\n').slice(3).find((l) => !/ (Kit\.|tessellate|colorize)/.test(l)) ?? '?';
      const k = at.trim().split(' ')[1] ?? '?';
      this.stats[k] = (this.stats[k] ?? 0) + g.getAttribute('position').count / 3;
    }
    return this.s.lean && crease > 0 ? areaNormals(g, crease) : withNormals(g, crease); // (a lean kit's bent grids have slivers)
  }
  paint(g, key = 'body', o = {}) {
    g = this.shape(g, { crease: 0.7, ...o });
    (this.paintB.get(key) ?? this.paintB.set(key, []).get(key)).push(g);
    return g;
  }
  glass(g, key = 'clear', o = {}) {
    g = this.shape(g, { crease: 0.9, warp: 'gh', tess: this.ghCut ?? 0, ...o });
    (this.glassB.get(key) ?? this.glassB.set(key, []).get(key)).push(g);
    return g;
  }
  part(g, fin, o = {}) {
    g = colorize(this.shape(g, o), fin);
    this.partsB.push(g);
    if (fin.lamp === TAG.tail) this.tails.push(g);
    if (fin.lamp === TAG.head) this.heads.push(g);
    return g;
  }
  /** A plate on the nose: outline [[x, y, r]…] in the car's (x, y), `t` thick, set `inset` into the front surface. */
  front(pts, t, fin, { inset = 0, bevel = 0.004, holes = [], key = null, both = true, crease = 0.6 } = {}) {
    for (const sx of both ? [-1, 1] : [1]) {
      const P = sx < 0 ? pts.map(([x, y, r]) => [-x, y, r]) : pts, H = sx < 0 ? holes.map((h) => h.map(([x, y, r]) => [-x, y, r])) : holes;
      const g = extrude(shapeOf(P, H), t, bevel, this.d, 1, this.d.pc, this.d.pb, this.cut ? (c) => this.cut.across(c, (this.s.L / 2 - 0.05)) : this.d.tess || 0.4, false, this.cut ? 1 : 0), a = g.getAttribute('position').array;
      for (let i = 0; i < a.length; i += 3) a[i + 2] = this.body.zAt(a[i + 1], true) - inset + a[i + 2];
      if (key) this.paint(g, key, { crease }); else this.part(g, fin, { crease });
    }
  }
  /** The same on the tail (its outline seen from behind, x as the car's). */
  rear(pts, t, fin, { inset = 0, bevel = 0.004, holes = [], key = null, both = true, crease = 0.6 } = {}) {
    for (const sx of both ? [-1, 1] : [1]) {
      const P = sx < 0 ? pts.map(([x, y, r]) => [-x, y, r]) : pts, H = sx < 0 ? holes.map((h) => h.map(([x, y, r]) => [-x, y, r])) : holes;
      const g = extrude(shapeOf(P, H), t, bevel, this.d, 1, this.d.pc, this.d.pb, this.cut ? (c) => this.cut.across(c, -(this.s.L / 2 - 0.05)) : this.d.tess || 0.4, false, this.cut ? 1 : 0), a = g.getAttribute('position').array;
      for (let i = 0; i < a.length; i += 3) a[i + 2] = this.body.zAt(a[i + 1], false) + inset - a[i + 2];
      flipWinding(g);
      if (key) this.paint(g, key, { crease }); else this.part(g, fin, { crease });
    }
  }
  /** A plate on both flanks: outline [[z, y, r]…], from x0 to x1 outside the body's side (hw). */
  side(pts, x0, x1, fin, { bevel = 0.004, holes = [], key = null, crease = 0.6, warp = true, both = true, only = 1, fine = false } = {}) {
    for (const sx of both ? [-1, 1] : [only]) {
      const lean = this.cut && warp; // (a lean kit's plate: its outer face cut where the flank bends, its inner one left out)
      const g = extrudeAcross(shapeOf(pts, holes), this.s.hw + x0, this.s.hw + x1, bevel, this.d, 1, this.d.pc, this.d.pb, lean ? this.cut : 0, false, lean ? 2 : 0);
      if (sx < 0) mirrorX(g);
      // (a tall plate is cut fine, so it bends with the flank's rolled section: flat, its middle sank inside the door; a
      // small one, or any on a parked car, stays as it is)
      // (`fine`: a long band, cut fine along it too, so it follows the flank's curve in towards nose and tail)
      const ys = pts.map((p) => p[1]), tall = Math.max(...ys) - Math.min(...ys) > 0.2;
      const tess = !warp || this.cut ? 0 : (tall || fine) && !this.d.min ? Math.min(this.d.body ?? 0.3, 0.15) : 0;
      if (key) this.paint(g, key, { crease, warp, tess }); else this.part(g, fin, { crease, warp, tess });
    }
  }
  /**
   * A flat decal on both flanks (or on `only` one): outline [[z, y, r]…] `off` outside the side, one face and no
   * thickness (livery, lettering, shut lines), cut where the flank bends (lean kits). `glass`: on the side glass instead.
   */
  decal(pts, fin, { off = 0.004, both = true, only = 1, key = null, glass = false } = {}) {
    const x = (glass ? this.s.ghHW : this.s.hw) + off;
    for (const sx of both ? [-1, 1] : [only]) {
      const g = clean(new THREE.ShapeGeometry(shapeOf(pts), this.d.pc)), a = g.getAttribute('position').array;
      for (let i = 0; i < a.length; i += 3) { a[i + 2] = a[i]; a[i] = x; } // (the outline's x is the car's z)
      faceOut(g, 0);
      if (sx < 0) mirrorX(g);
      const o = glass ? { crease: 0.6, warp: 'gh', tess: this.ghCut ?? 0 } : { crease: 0.6, tess: this.cut ?? 0 };
      if (key) this.paint(g, key, o); else this.part(g, fin, o);
    }
  }
  /** A part lying on the body's top: profile [[z, y, r]…] (y up from the panel), across x ∈ ±hx. */
  top(pts, hx, fin, { bevel = 0.02, key = null, outline = this.body, steps = 2 } = {}) {
    const g = extrudeAcross(shapeOf(pts), -hx, hx, bevel, this.d, steps, this.d.pc + 1, this.d.pb, this.d.tess || 0.4), a = g.getAttribute('position').array;
    for (let i = 0; i < a.length; i += 3) a[i + 1] += outline.yAt(a[i + 2], true);
    if (key) this.paint(g, key); else this.part(g, fin);
  }
  /** Any geometry as a part, unwarped (cabin trim, mirrors, wheels' kit…). */
  raw(g, fin, crease = 0.6) { return this.part(clean(g), fin, { warp: false, crease }); }
}

/**
 * The body's bend: nose and tail curve back at their corners (in plan), the glasshouse leans in, and the flanks roll in
 * from the shoulder line to the sills (`roll`; the flank caps are cut fine for it, so they bend without streaks). (`pinch`
 * and `tuck` would narrow the flanks towards the ends and under the sills: the kinds keep both at 0.)
 */
function makeWarp(s) {
  const zs = s.L / 2 - s.endLen;
  // the flanks' section: full width at the shoulder line, rolling in below it to the sills (a slab side reads as a toy's)
  const sh = s.shoulder ?? s.belt - 0.12, roll = s.roll ?? 0.07, lean = s.lean ?? 0.035;
  return (g) => {
    const a = g.getAttribute('position').array;
    for (let i = 0; i < a.length; i += 3) {
      const x = a[i], y = a[i + 1], z = a[i + 2];
      const R = z < 0 ? s.rearEnd ?? s : s;
      const f = Math.max(0, Math.min(1, (Math.abs(z) - zs) / s.endLen)), f2 = f * f, u = x / s.hw;
      let k = 1 - R.pinch * f2;
      if (y > s.belt) k *= 1 - s.th * Math.min(1, (y - s.belt) / (s.roof - s.belt));
      if (y < s.sill) k *= 1 - s.tuck * Math.min(1, (s.sill - y) / (s.sill - s.yB));
      if (y < sh) k *= 1 - roll * (1 - Math.max(0, (y - s.yB) / (sh - s.yB))) ** 2;
      else if (lean) k *= 1 - lean * Math.min(1, (y - sh) / (s.belt - sh)); // (over the shoulder line the flank leans in: it catches the light)
      a[i] = x * k;
      a[i + 2] = z - Math.sign(z) * R.endK * f2 * Math.min(1.5, u * u);
    }
  };
}
/** The glass's half-width at a height (after the lean-in). */
const glassHW = (s, y, hw = s.ghHW) => hw * (1 - s.th * Math.max(0, Math.min(1, (y - s.belt) / (s.roof - s.belt))));

// --- the shell: lower body, glasshouse, roof, frames ------------------------------------------------------------------
function buildShell(kit) {
  const s = kit.s, d = kit.d;
  // the lower body: the profile's top run, then the floor line with its two arches
  const arches = [-s.wheelZ, s.wheelZ].map((zc) => archPts(zc, s.wheelR, s.archR, s.yB, d.arch, !!s.lean));
  const outline = [...s.body, ...arches[0], ...arches[1]];
  const bodyShape = shapeOf(outline);
  kit.body = new Outline(bodyShape);
  kit.arches = arches;
  if (s.lean) return buildLeanShell(kit, bodyShape, arches);
  // (cut fine all over — flanks, rounded edges and walls alike, by the one conforming rule — so it bends round the
  // section without streaks or cracks where a fine flank meets its coarser edge: makeWarp)
  kit.paint(extrudeAcross(bodyShape, -s.hw, s.hw, s.bevel ?? 0.06, d, d.steps), 'body', { crease: 0.7, tess: d.body });
  // the glasshouse: one closed glass shell, its roof and pillars covered by painted panels
  const ghShape = shapeOf(s.gh);
  kit.gh = new Outline(ghShape);
  kit.glass(extrudeAcross(ghShape, -s.ghHW, s.ghHW, 0.045, d, Math.max(1, d.steps >> 1)), s.glassKey ?? 'clear');
  const wins = s.windows.map(([z0, z1]) => windowPoly(kit.gh, z0, z1, s.yb, s.fw, d.win ?? (d.fine ? 28 : d.bare ? 4 : 12))).filter(Boolean);
  kit.wins = wins;
  const frame = shapeOf(s.gh, wins);
  for (const sx of [-1, 1]) {
    const g = extrudeAcross(frame, s.ghHW + 0.004, s.ghHW + 0.026, 0.008, d, 1, d.pc + 1, d.pb);
    if (sx < 0) mirrorX(g);
    kit.paint(g, s.pillarKey ?? 'body', { crease: 0.7, warp: 'gh', tess: kit.ghCut ?? 0 });
  }
  if (d.seals) for (const w of wins) for (const sx of [-1, 1]) { // black rubber round each window
    const g = extrudeAcross(shapeOf(offsetPoly(w, 0.016), [w]), s.ghHW + 0.025, s.ghHW + 0.031, 0.002, d, 1, d.pc, 0);
    if (sx < 0) mirrorX(g);
    kit.part(g, FIN.rubber, { crease: 0.6 });
  }
  // the roof panel over the glass, from the windscreen's header to the back window's
  const [z0, z1] = s.roofZ, n = Math.max(4, d.curve * 3), top = [], bot = [];
  for (let i = 0; i <= n; i++) { const z = z0 + ((z1 - z0) * i) / n, y = kit.gh.yAt(z, true); top.push([z, y + 0.007, 0]); bot.push([z, y - 0.045, 0]); }
  kit.paint(extrudeAcross(shapeOf([...top, ...bot.reverse()]), -(s.ghHW + 0.034), s.ghHW + 0.034, 0.022, d, d.steps), s.roofKey ?? 'body', { crease: 0.7, warp: 'gh', tess: kit.ghCut ?? 0 });
  kit.roofAt = (z) => kit.gh.yAt(z, true) + 0.007;
  wheelWells(kit, arches);
}
/** The wheel wells: a black wall inboard and a black lining over the tyre (no body colour inside an arch). */
function wheelWells(kit, arches) {
  const s = kit.s, d = kit.d;
  const linerX = s.linerX ?? s.wheelX - 0.38;
  for (const pts of arches) {
    const wall = shapeOf(pts);
    for (const sx of [-1, 1]) {
      const g = extrudeAcross(wall, linerX - 0.02, linerX, 0.002, d, 1, 1, 0);
      if (sx < 0) mirrorX(g);
      kit.part(g, FIN.liner);
    }
    if (!(s.lean && d.bare)) for (const sx of [-1, 1]) kit.part(archLining(pts, sx * linerX, sx * (s.hw - 0.012), s.wheelZ * Math.sign(pts[0][0] + pts[pts.length - 1][0]), s.wheelR, 0.006), FIN.liner);
  }
}
/**
 * A lean kit's shell (the sedan family), as grids (gridProfile) bent by leanBodyWarp / leanGlassWarp: the body with rows
 * only where its section bends (the roll to the sills, the shoulder line, through the rounded top edge) and columns
 * across only through its rounded edges and over the ends' curve in plan; no floor. The glasshouse in one grid too, each
 * cell painted or glazed where it lies: the side glass between the sill line (yb) and a frame's width (fw) under the
 * roof line, from the windscreen's pillar back to the C-pillar; the B-pillar and the quarter light's divider gloss black;
 * the roof and the pillars in the paint; the windscreen and back glass glazed, the pillars rolling round their sides.
 */
function buildLeanShell(kit, bodyShape, arches) {
  const s = kit.s, d = kit.d, zs = s.L / 2 - s.endLen, S = s.shoulder, n = d.round;
  const pts = (shape) => { const p = shape.extractPoints(d.curve).shape.map((v) => [v.x, v.y]), a = p[0], b = p[p.length - 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) p.pop(); return p; };
  const planes = [];
  for (let k = 0, nz = Math.max(1, Math.ceil(s.endLen / d.end)); k < nz; k++) { const z = zs + (s.endLen * k) / nz; planes.push(z, -z); }
  const xl = [];
  for (let k = 1, nx = Math.max(2, Math.round((2 * s.hw) / d.end)); k < nx; k++) xl.push(-s.hw + (2 * s.hw * k) / nx);
  const span = (list, a, b, m) => { for (let k = 0; k <= m; k++) list.push(a + ((b - a) * k) / m); };
  // the body
  const { top, R, nose, tail } = kit.leanBody(), r = s.round, ny = Math.max(1, Math.ceil((S - s.yB) / d.body));
  // (stations: one even run over each end, d.zstep apart, from where the first bend starts — a haunch, the top edge's
  // radius growing, the curve in plan — to the tip; none along the middle, where nothing bends along the car)
  const bodySt = [];
  const from = Math.min(zs, r.cab[1], s.haunch ? s.wheelZ - s.haunch.w : zs), till = s.L / 2;
  const m = Math.max(1, Math.round((till - from) / d.zstep));
  span(bodySt, from, till, m);
  const fromR = Math.min(zs, -r.cab[0], s.haunch ? s.wheelZ - s.haunch.w : zs);
  span(bodySt, -till, -fromR, Math.max(1, Math.round((till - fromR) / d.zstep)));
  // (and through the nose's and tail's corners, which round in plan over endR back from their faces)
  for (let j = 1; j <= n; j++) bodySt.push(nose() - (r.endR * j) / n, tail() + (r.endR * j) / n);
  const bodyRows = (z) => {
    const T = top(z), rr = R(z), out = [S];
    for (let k = 1; k < ny; k++) out.push(S - ((S - s.yB) * k) / ny);
    for (let j = 1; j <= n; j++) out.push(T - (rr * j) / n);
    return out.sort((p, q) => p - q);
  };
  const bodyCols = (z, y, up) => {
    const out = [], rr = R(z);
    if (up < -0.3) return out; // (facing down: a wheel well's roof, the underside of a bumper)
    if (y > top(z) - rr - 0.04 || nose(y) - z < rr || z - tail(y) < rr) for (let j = 1; j <= n; j++) out.push(s.hw - (rr * j) / n, -(s.hw - (rr * j) / n));
    if (Math.abs(z) > zs && y > s.yB + 0.06) out.push(...xl);
    out.sort((p, q) => p - q);
    return out.filter((x, k) => k === 0 || x - out[k - 1] > 0.03);
  };
  // (no station at each point of the near-vertical nose and tail faces: they lie millimetres apart, and the flank between
  // would be full-height slivers; the faces bulge outward, so the cells hold without them — and get one where not)
  const body = gridProfile(pts(bodyShape), { hw: s.hw, b: s.bevel, segs: d.bevel, stations: bodySt, rows: bodyRows, cols: bodyCols, skip: (z, y) => y < s.yB + 0.005 });
  kit.paint(trisGeometry(body), 'body', { crease: 0.86 }); // (smooth across the bevels' 45° steps: they're curves, not edges)
  // the glasshouse
  const ghShape = shapeOf(s.gh);
  kit.gh = new Outline(ghShape);
  const { gtop } = kit.leanGlass(), rg = r.glass, base = Math.min(...s.gh.map((p) => p[1]));
  const ghSt = [...planes, s.windows[0][0], s.windows[0][1], ...s.roofZ, ...s.pillars.flat()];
  const ghRows = (z) => { const T = gtop(z), out = [s.yb, T - s.fw]; for (let j = 1; j <= n; j++) out.push(T - (rg * j) / n); return out.sort((p, q) => p - q); };
  const ghCols = (z, y) => {
    const out = [];
    if (y > gtop(z) - rg - 0.04) for (let j = 1; j <= n; j++) out.push(s.ghHW - (rg * j) / n, -(s.ghHW - (rg * j) / n));
    if (Math.abs(z) > zs) out.push(...xl);
    out.sort((p, q) => p - q);
    return out.filter((x, k) => k === 0 || x - out[k - 1] > 0.03);
  };
  const gh = gridProfile(pts(ghShape), { hw: s.ghHW, b: 0.045, segs: d.bevel, stations: ghSt, rows: ghRows, cols: ghCols, skip: (z, y) => y < base + 0.005 });
  const paint = [], glass = [], black = [], [w0, w1] = s.windows[0], [r0, r1] = s.roofZ;
  for (const tri of gh) {
    const z = (tri.t[0][2] + tri.t[1][2] + tri.t[2][2]) / 3, y = (tri.t[0][1] + tri.t[1][1] + tri.t[2][1]) / 3, x = Math.abs(tri.t[0][0] + tri.t[1][0] + tri.t[2][0]) / 3;
    if (tri.cap) {
      if (y < s.yb - 1e-4 || y > gtop(z) - s.fw + 1e-4 || z < w1 || z > w0) paint.push(tri);
      else if (s.pillars.some(([a, b]) => z < a && z > b)) black.push(tri);
      else glass.push(tri);
    } else if ((z < r0 && z > r1) || x > s.ghHW - rg / n - 1e-4) paint.push(tri);
    else glass.push(tri);
  }
  kit.paint(trisGeometry(paint), s.pillarKey ?? 'body', { crease: 0.86, warp: 'gh' });
  kit.glass(trisGeometry(glass), s.glassKey ?? 'clear', { tess: 0 });
  if (black.length) kit.part(trisGeometry(black), FIN.gloss, { warp: 'gh', crease: 0.6 });
  kit.roofAt = (z) => gtop(z);
  wheelWells(kit, arches);
}
/** The inside of an arch: a strip along its curve from x0 to x1, faced towards the wheel, `inset` inside the cut. */
function archLining(pts, x0, x1, zc, yc, inset) {
  const out = [];
  const at = (p) => { const dz = p[0] - zc, dy = p[1] - yc, l = Math.hypot(dz, dy) || 1; return [zc + dz * (1 - inset / l), yc + dy * (1 - inset / l)]; };
  for (let i = 0; i + 1 < pts.length; i++) {
    const [za, ya] = at(pts[i]), [zb, yb] = at(pts[i + 1]);
    out.push(x0, ya, za, x1, ya, za, x1, yb, zb, x0, ya, za, x1, yb, zb, x0, yb, zb);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  // face it towards the axle: flip if the first triangle's normal points away
  const a = out, ux = a[3] - a[0], uy = a[4] - a[1], uz = a[5] - a[2], vx = a[6] - a[0], vy = a[7] - a[1], vz = a[8] - a[2];
  const ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, cy = (a[1] + a[7]) / 2 - yc, cz = (a[2] + a[8]) / 2 - zc;
  if (ny * cy + nz * cz > 0) flipWinding(g);
  return g;
}

// --- the cabin --------------------------------------------------------------------------------------------------------
function buildInterior(kit) {
  const s = kit.s, d = kit.d, I = s.cabin, gh = kit.gh, floor = I.floor;
  const box = (w, h, dz, x, y, z, fin, r = 0) => {
    const g = r > 0 && !d.bare ? new RoundedBoxGeometry(w, h, dz, d.fine ? 2 : 1, r) : new THREE.BoxGeometry(w, h, dz);
    return kit.raw(g.translate(x, y, z), fin, 0.7);
  };
  // the floor: dark over the body's top inside the glass (and the parcel shelf behind the back seat)
  const fw = glassHW(s, floor) - 0.05;
  box(2 * fw, 0.04, I.z0 - I.z1, 0, floor - 0.02, (I.z0 + I.z1) / 2, FIN.interior);
  // the dash: under the windscreen, its top following the glass back to the instrument hood
  const ws = (y) => gh.zAt(y, true) - 0.035, y1 = floor + I.dashH;
  const dash = shapeOf([[ws(floor), floor, 0], [ws(y1 - 0.01), y1 - 0.01, 0.03], [I.dashZ, y1, 0.04], [I.dashZ - 0.06, floor + 0.04, 0.04], [I.dashZ - 0.06, floor, 0]]);
  kit.part(extrudeAcross(dash, -(glassHW(s, y1) - 0.06), glassHW(s, y1) - 0.06, 0.02, d, 1), FIN.dash, { warp: false, crease: 0.6 });
  // the steering wheel, on the driver's side (+x is the car's left): rim, boss, spokes and the column into the dash, its
  // top leaning towards the windscreen as a real one's does. The cabin floor here is the body's top (the sill line), so
  // the wheel stands low, its lower half down in the body as a real one's is below the sill, and then it moves back
  // until everything of it that shows above the floor is 5 cm inside the windscreen (these windscreens are raked).
  const R = 0.16, tilt = 0.5, sw = [
    new THREE.TorusGeometry(R, 0.02, d.fine ? 8 : 5, d.fine ? 28 : 14),
    new THREE.CylinderGeometry(0.055, 0.055, 0.05, d.fine ? 12 : 6).rotateX(Math.PI / 2), // the boss
    new THREE.BoxGeometry(2 * R, 0.035, 0.016), // the spokes: across, and down
    new THREE.BoxGeometry(0.035, R, 0.016).translate(0, -R / 2, 0),
    new THREE.CylinderGeometry(0.03, 0.035, 0.32, 6).translate(0, 0.16, 0).rotateX(Math.PI / 2), // the column, forward
  ];
  const wheel = mergeGeometries(sw).rotateX(tilt).translate(I.driverX, floor + 0.03, I.wheelZ);
  for (const g of sw) g.dispose();
  const wa = wheel.getAttribute('position').array;
  let push = 0;
  for (let i = 0; i < wa.length; i += 3) if (wa[i + 1] > floor - 0.03) push = Math.max(push, wa[i + 2] + 0.05 - gh.zAt(wa[i + 1], true));
  wheel.translate(0, 0, -push);
  let wheelBack = Infinity; // its rearmost point above the seat cushions' bottom: the driver's cushion stops short of it
  for (let i = 0; i < wa.length; i += 3) if (wa[i + 1] > floor - 0.06) wheelBack = Math.min(wheelBack, wa[i + 2]);
  kit.raw(wheel, FIN.dash, 0.8);
  // seats: buckets in front, a bench behind; each back leaning, headrests clear of the roof
  const lean = 0.22;
  for (const row of I.rows) {
    const roof = gh.yAt(row.z - 0.05, true), room = roof - floor - 0.09; // headroom above the floor
    const hb = Math.min(row.back, room - row.head - 0.02), hh = Math.min(row.head, room - hb - 0.02);
    if (hb < 0.05) continue;
    for (const x of row.xs) {
      const w = row.w ?? 0.5, yb = floor + hb / 2, zb = row.z - Math.sin(lean) * hb / 2;
      const back = new RoundedBoxGeometry(w, hb, 0.14, d.fine ? 2 : 1, 0.05).rotateX(-lean).translate(x, yb, zb);
      kit.raw(back, FIN.seat, 0.7);
      if (hh > 0.06) for (const hx of row.heads ?? [x]) box(0.26, hh, 0.1, hx, floor + hb + hh / 2 + 0.02, row.z - Math.sin(lean) * hb - 0.02, FIN.seat, 0.04);
      if (row.cushion) {
        const z0 = row.z + 0.04, z1 = Math.abs(x - I.driverX) < 0.05 ? Math.min(row.z + 0.46, wheelBack - 0.03) : row.z + 0.46;
        if (z1 - z0 > 0.12) box(w, 0.12, z1 - z0, x, floor + 0.0, (z0 + z1) / 2, FIN.seat, 0.04);
      }
    }
  }
  // the mirror under the windscreen's top
  const mz = gh.zAt(s.roof - 0.1, true) - 0.06;
  box(0.24, 0.07, 0.03, 0, s.roof - 0.13, mz, FIN.dash, 0.015);
  if (d.fine) {
    box(0.2, 0.12, 0.4, 0, floor + 0.05, I.dashZ - 0.35, FIN.dash, 0.03); // the console between the front seats
    // the headliner under the roof panel, following the roof's curve
    const [r0, r1] = [s.roofZ[0] - 0.03, s.roofZ[1] + 0.03], n = Math.max(4, d.curve * 3), top = [], bot = [], hx = glassHW(s, s.roof) - 0.06;
    for (let i = 0; i <= n; i++) { const z = r0 + ((r1 - r0) * i) / n, y = gh.yAt(z, true); top.push([z, y - 0.05, 0]); bot.push([z, y - 0.065, 0]); }
    kit.part(extrudeAcross(shapeOf([...top, ...bot.reverse()]), -hx, hx, 0.005, d, 1, 1, 1), { color: '#8a8780', rough: 0.95, metal: 0 }, { warp: false, crease: 0.6 });
  }
}

// --- wheels -------------------------------------------------------------------------------------------------------------
/** One wheel, its axle along x, the face out at +x: a lathed tyre, a spoked face in a lathed rim, a centre cap. */
function buildWheel(s, d) {
  if (s.rim === 'aero') return aeroWheel(s, d);
  const R = s.wheelR, w = s.tyreW, h = w / 2, rr = R * s.rimFrac, parts = [];
  const lathe = (pts, segs, fin) => {
    const g = new THREE.LatheGeometry(pts.map(([r, a]) => new THREE.Vector2(r, a)), segs).rotateZ(-Math.PI / 2);
    const c = clean(g);
    parts.push(colorize(withNormals(c, 0.75), fin));
  };
  // the tyre: bead, bulging sidewall, rounded shoulder, a tread with two grooves
  const tread = !d.fine ? [[R, -h + 0.05], [R, h - 0.05]]
    : [[R, -h + 0.05], [R, -0.05], [R - 0.009, -0.045], [R - 0.009, -0.032], [R, -0.027], [R, 0.027], [R - 0.009, 0.032], [R - 0.009, 0.045], [R, 0.05], [R, h - 0.05]];
  const wall = (sgn) => d.fine ? [[rr - 0.004, sgn * (h - 0.03)], [rr + 0.014, sgn * (h - 0.004)], [rr + 0.06, sgn * (h + 0.006)], [R - 0.05, sgn * (h + 0.008)], [R - 0.02, sgn * (h - 0.006)], [R - 0.005, sgn * (h - 0.026)]]
    : d.bare ? [[rr, sgn * (h - 0.02)], [R - 0.03, sgn * h]] : [[rr - 0.004, sgn * (h - 0.03)], [rr + 0.04, sgn * (h + 0.004)], [R - 0.04, sgn * (h + 0.008)], [R - 0.01, sgn * (h - 0.015)]];
  lathe([...wall(-1), ...tread, ...wall(1).reverse()], d.lathe, FIN.tyre);
  if (d.bare) { // a parked car far down the street: a flat face is enough
    lathe([[rr, h - 0.03], [0.001, h - 0.04]], d.lathe, FIN[s.rimFin]);
    return finishWheel(parts);
  }
  const faceX = h - 0.028, dish = s.dish ?? 0.025, t = 0.022;
  // the lip and the barrel behind the spokes
  lathe([[rr + 0.012, faceX - 0.012], [rr + 0.006, faceX + 0.003], [rr - 0.004, faceX + 0.005], [rr - 0.014, faceX - 0.004]], d.lathe, s.rimFin === 'steel' ? FIN.steel : FIN.chrome);
  lathe([[rr - 0.014, faceX - 0.004], [rr - 0.014, -h + 0.03]], d.lathe, FIN.barrel);
  // the face: a disc with the spaces between its spokes cut out, dished in towards the hub
  const ring = [];
  for (let i = 0; i < d.rim; i++) { const a = (i / d.rim) * Math.PI * 2; ring.push([Math.cos(a) * (rr - 0.012), Math.sin(a) * (rr - 0.012), 0]); }
  const face = shapeOf(ring, rimHoles(s.rim, rr, d));
  let g = extrude(face, t, 0.005, d, 1, 1, d.fine ? 2 : 1);
  g.rotateY(Math.PI / 2); // extrusion (z) → x
  g.translate(faceX - t, 0, 0);
  if (d.fine) g = tessellate(g, 0.06);
  const a = g.getAttribute('position').array;
  for (let i = 0; i < a.length; i += 3) a[i] -= dish * (1 - Math.min(1, Math.hypot(a[i + 1], a[i + 2]) / rr)) ** 1.5;
  parts.push(colorize(withNormals(g, 0.6), FIN[s.rimFin]));
  // the centre cap and (close up) the wheel nuts
  const hub = faceX - dish + 0.004;
  lathe([[rr * 0.24, hub], [rr * 0.2, hub + 0.012], [rr * 0.08, hub + 0.02], [0.001, hub + 0.022]], Math.max(8, d.lathe >> 1), s.capFin ? FIN[s.capFin] : FIN.chrome);
  if (d.fine) for (let k = 0; k < 5; k++) {
    const ang = (k / 5) * Math.PI * 2, nut = new THREE.CylinderGeometry(0.011, 0.011, 0.02, 6).rotateZ(Math.PI / 2).translate(hub - 0.002, Math.sin(ang) * rr * 0.34, Math.cos(ang) * rr * 0.34);
    parts.push(colorize(withNormals(clean(nut), 0.5), FIN.chrome));
  }
  return finishWheel(parts);
}
/**
 * A modern car's wheel under a flat disc cover (the sedan family, after the user's reference photo): a plain tyre, the
 * disc dished gently in to a small cap, a ring of dark slots near its edge; a dark cover over the inner side. Nothing
 * behind it (no barrel, no brakes: the disc hides them).
 */
function aeroWheel(s, d) {
  const R = s.wheelR, h = s.tyreW / 2, rr = R * s.rimFrac, parts = [], n = d.lathe;
  const lathe = (pts, segs, fin) => parts.push(colorize(withNormals(clean(new THREE.LatheGeometry(pts.map(([r, a]) => new THREE.Vector2(r, a)), segs).rotateZ(-Math.PI / 2)), 0.75), fin));
  // (each profile runs round the tyre's section the same way — in at the inner side, over the tread, out at the face —
  // so every lathe faces outward)
  const wall = (sgn) => d.fine ? [[rr, sgn * (h - 0.025)], [rr + 0.03, sgn * h], [R - 0.035, sgn * h]] : [[rr, sgn * (h - 0.02)], [R - 0.03, sgn * h]];
  lathe([[0.001, -h + 0.03], [rr, -h + 0.03]], n, FIN.liner); // the inner side, closed
  lathe([...wall(-1), [R, -h + 0.045], [R, h - 0.045], ...wall(1).reverse()], n, FIN.tyre);
  const disc = d.bare ? [[rr + 0.004, h - 0.02], [0.001, h - 0.03]]
    : [[rr + 0.004, h - 0.02], [rr - 0.012, h - 0.004], [rr * 0.6, h - 0.018], [rr * 0.24, h - 0.012], [0.001, h - 0.01]];
  lathe(disc, n, FIN[s.rimFin]);
  if (d.bare) return finishWheel(parts);
  lathe([[rr * 0.24, h - 0.012], [rr * 0.17, h + 0.002], [0.001, h + 0.004]], Math.max(8, n >> 1), s.capFin ? FIN[s.capFin] : FIN.chrome);
  if (!d.min) { // the slots: flat dark arcs just proud of the dish (its face is linear between the profile's points)
    const faceAt = (r) => { for (let i = 1; i < disc.length; i++) { const [r0, x0] = disc[i - 1], [r1, x1] = disc[i]; if (r <= r0 && r >= r1) return x0 + ((x1 - x0) * (r0 - r)) / (r0 - r1); } return h - 0.01; };
    const out = [], N = 5, half = 0.2, r0 = rr * 0.66, r1 = rr * 0.86, k = d.fine ? 4 : 2;
    for (let j = 0; j < N; j++) {
      const c = (j / N) * Math.PI * 2, P = (r, t) => { const a = c - half + (2 * half * t) / k; return [faceAt(r) + 0.003, Math.sin(a) * r, Math.cos(a) * r]; };
      for (let t = 0; t < k; t++) out.push(...P(r0, t), ...P(r1, t), ...P(r1, t + 1), ...P(r0, t), ...P(r1, t + 1), ...P(r0, t + 1));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
    parts.push(colorize(withNormals(faceOut(g, 0), 0.6), FIN.liner));
  }
  return finishWheel(parts);
}
function finishWheel(parts) {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return keep(g);
}
/** The spaces between a rim's spokes (or a steel wheel's holes, a hubcap's slots), as paths in the face's plane. */
function rimHoles(style, rr, d) {
  const holes = [], k = d.fine ? 8 : 3;
  const windows = (N, spokeW, ri, ro, rot = 0) => {
    for (let i = 0; i < N; i++) {
      const c0 = rot + (i / N) * Math.PI * 2, c1 = rot + ((i + 1) / N) * Math.PI * 2;
      const ho = spokeW / 2 / ro, hi = spokeW / 2 / ri, pts = [];
      const kr = Math.max(1, k >> 1), rc = d.fine ? 0.01 : 0; // (rounded window corners close up only)
      for (let j = 0; j <= k; j++) { const a = c0 + ho + ((c1 - c0 - 2 * ho) * j) / k; pts.push([Math.cos(a) * ro, Math.sin(a) * ro, j === 0 || j === k ? rc : 0]); }
      for (let j = 0; j <= kr; j++) { const a = c1 - hi - ((c1 - c0 - 2 * hi) * j) / kr; pts.push([Math.cos(a) * ri, Math.sin(a) * ri, j === 0 || j === kr ? rc : 0]); }
      holes.push(tracePath(new THREE.Path(), pts));
    }
  };
  if (style === 'mag5') windows(5, rr * 0.36, rr * 0.46, rr * 0.8, Math.PI / 2);
  else if (style === 'split10') windows(10, rr * 0.1, rr * 0.36, rr * 0.86, Math.PI / 2);
  else if (style === 'six') windows(6, rr * 0.2, rr * 0.38, rr * 0.86, Math.PI / 2);
  else if (style === 'steel') for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, n = d.fine ? 10 : 6, pts = [];
    for (let j = 0; j < n; j++) { const b = (j / n) * Math.PI * 2; pts.push([Math.cos(a) * rr * 0.6 + Math.cos(b) * rr * 0.075, Math.sin(a) * rr * 0.6 + Math.sin(b) * rr * 0.075, 0]); }
    holes.push(tracePath(new THREE.Path(), pts));
  }
  else if (style === 'cover') windows(12, rr * 0.16, rr * 0.7, rr * 0.88, 0);
  return holes;
}
/** What stays still behind a wheel: the brake disc and, on top, the caliper (both sides alike, so one geometry serves). */
function buildHardware(s, d) {
  const rr = s.wheelR * s.rimFrac, parts = [];
  if (d.bare || s.rim === 'aero') return null; // (a disc cover hides the brakes)
  const disc = new THREE.LatheGeometry([[rr * 0.32, -0.036], [rr * 0.8, -0.036], [rr * 0.8, -0.01], [rr * 0.32, -0.01], [rr * 0.32, 0.015], [0.04, 0.015]].map(([r, a]) => new THREE.Vector2(r, a)), Math.max(10, d.lathe >> 1)).rotateZ(-Math.PI / 2);
  parts.push(colorize(withNormals(clean(disc), 0.7), FIN.disc));
  const span = 0.42, pts = [];
  for (let j = 0; j <= 6; j++) { const a = Math.PI / 2 - span + (2 * span * j) / 6; pts.push([Math.cos(a) * rr * 0.88, Math.sin(a) * rr * 0.88, j === 0 || j === 6 ? 0.012 : 0]); }
  for (let j = 0; j <= 4; j++) { const a = Math.PI / 2 + span - (2 * span * j) / 4; pts.push([Math.cos(a) * rr * 0.58, Math.sin(a) * rr * 0.58, j === 0 || j === 4 ? 0.01 : 0]); }
  const cal = extrude(shapeOf(pts), 0.1, 0.014, d, 1, d.pc, d.pb).rotateY(Math.PI / 2).translate(-0.062, 0, 0);
  parts.push(colorize(withNormals(cal, 0.6), { color: CALIPER[s.caliper ?? 'grey'], rough: 0.3, metal: 0.2, clear: 1 }));
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return keep(g);
}

// --- the kinds ------------------------------------------------------------------------------------------------------------
// A modern family sedan, after the user's reference photo (2026-12-29: a yellow cab on a smooth, rounded body): a low
// rounded nose under a hood that slopes down to it, swept lamps on its corners, a trapezoid grille over a wide lower
// intake; a long raked windscreen and one arched roofline running into the back glass and a short trunk with a lip;
// tall flanks rolling in under a shoulder line through the handles; dark glass with a black B-pillar; flat disc wheel
// covers. Lean (LEAN): no cabin behind the dark glass, only the triangles a cel-shaded car shows.
const SEDAN = {
  lean: true, glassKey: 'solid',
  L: 4.85, W: 2.3, hw: 1.05, yB: 0.2, wheelR: 0.36, wheelZ: 1.45, wheelX: 0.84, tyreW: 0.28, rimFrac: 0.74, archR: 0.415, bevel: 0.07,
  // (every outward corner rounded at least as much as the bevel (0.07): a tighter one folds over when the flank is set in)
  body: [[2.18, 0.21, 0.08], [2.36, 0.28, 0.1], [2.43, 0.46, 0.14], [2.425, 0.72, 0.1], [2.37, 0.94, 0.2], [1.85, 1.0, 0.35], [1.15, 1.015, 0.12],
    [-1.5, 1.07, 0.2], [-2.15, 1.1, 0.12], [-2.38, 1.115, 0.08], [-2.45, 0.98, 0.08], [-2.46, 0.6, 0.14], [-2.36, 0.22, 0.08]],
  belt: 1.04, roof: 1.54, th: 0.28, endK: 0.22, pinch: 0.1, endLen: 1.0, tuck: 0, sill: 0.42, shoulder: 0.86, roll: 0.15, lean: 0.02,
  haunch: { w: 0.7, b: 0.035 }, // (the flank swelling 3.5 cm over each wheel, fading out 0.7 m either side)
  rearEnd: { endK: 0.1, pinch: 0.07 },
  // (the rounded section: the top edge over endR at the hood and trunk, cabR along the cabin (z in `cab`, blending over
  // `ramp`), the roof into the side glass over `glass`; topZ: where the top line ends and the nose and tail fall away)
  round: { endR: 0.22, cabR: 0.14, cab: [-1.85, 1.2], ramp: 0.45, glass: 0.18 }, topZ: [-2.37, 2.33],
  gh: [[1.22, 0.96, 0], [0.22, 1.47, 0.3], [-0.42, 1.54, 0.5], [-1.1, 1.47, 0.35], [-1.86, 1.07, 0.08], [-1.88, 0.96, 0]],
  ghHW: 0.9, windows: [[0.8, -1.45]], pillars: [[-0.33, -0.42], [-1.08, -1.115]], fw: 0.05, yb: 1.06, roofZ: [0.17, -1.03],
  rim: 'aero', rimFin: 'cover', capFin: 'chrome',
  mirror: { z: 0.96, y: 1.0 }, handles: [0.2, -0.78], doors: [[1.0, 0.27], [-0.375, 0.26], [-1.1, 0.6]],
  hood: { z0: 1.16, y0: 1.02, z1: 2.24, y1: 0.97, hw: 0.8 }, // (its panel on the body above, for a breakdown's raised hood: hoodOf)
};
// The hero: the game icon's late-'60s muscle coupe — a blunt grille face and a long, nearly flat hood, a short roof, the
// rear glass sloping down to a short flat trunk deck that kicks up in a ducktail, and big, fat wheels under the haunches.
const SPORT = {
  L: 5.0, W: 2.4, hw: 1.08, yB: 0.2, wheelR: 0.41, wheelZ: 1.55, wheelX: 0.9, tyreW: 0.33, rimFrac: 0.6, archR: 0.5,
  body: [[2.38, 0.2, 0.03], [2.48, 0.3, 0.05], [2.5, 0.5, 0.03], [2.5, 0.86, 0.03], [2.42, 0.93, 0.07], [0.62, 0.97, 0.14],
    [-1.6, 0.98, 0.1], [-2.32, 1.04, 0.03], [-2.46, 1.0, 0.03], [-2.5, 0.64, 0.04], [-2.48, 0.34, 0.05], [-2.36, 0.2, 0.05]], // (that last corner kept wide: tighter, earcut bridged the rear arch)
  belt: 0.96, roof: 1.37, th: 0.09, endK: 0.06, pinch: 0, endLen: 1.0, tuck: 0, sill: 0.42, // (the cabin wide on the shoulders, little tumblehome: no bubble)
  gh: [[0.72, 0.88, 0], [-0.12, 1.35, 0.14], [-0.72, 1.37, 0.26], [-1.62, 0.99, 0.06], [-1.62, 0.88, 0]],
  ghHW: 1.01, windows: [[0.84, -0.78], [-0.86, -1.36]], fw: 0.058, yb: 0.99, roofZ: [-0.06, -0.94],
  rim: 'mag5', rimFin: 'alloy', caliper: 'red', dish: 0.03,
  cabin: { floor: 1.0, z0: 0.44, z1: -1.4, dashZ: 0.26, dashH: 0.12, driverX: 0.4, wheelZ: 0.18,
    rows: [{ z: -0.34, xs: [-0.4, 0.4], back: 0.32, head: 0.12, cushion: true }, { z: -1.06, xs: [0], w: 1.3, back: 0.18, head: 0, heads: [] }] },
  mirror: { z: 0.5, y: 1.04 }, handles: [-0.44], doors: [0.92, -0.84],
};
const SUV = {
  L: 5.0, W: 2.35, hw: 1.06, yB: 0.25, wheelR: 0.42, wheelZ: 1.55, wheelX: 0.88, tyreW: 0.3, rimFrac: 0.6, archR: 0.5,
  body: [[2.32, 0.25, 0.03], [2.46, 0.36, 0.08], [2.5, 0.62, 0.12], [2.46, 0.95, 0.1], [2.26, 1.04, 0.25], [0.98, 1.13, 0.1],
    [-2.36, 1.17, 0.07], [-2.47, 1.06, 0.07], [-2.5, 0.62, 0.1], [-2.4, 0.25, 0.03]],
  belt: 1.14, roof: 1.76, th: 0.2, endK: 0.1, pinch: 0, endLen: 1.0, tuck: 0, sill: 0.55,
  gh: [[1.1, 1.06, 0], [0.18, 1.7, 0.16], [-2.18, 1.76, 0.14], [-2.37, 1.22, 0.05], [-2.38, 1.06, 0]],
  ghHW: 0.94, windows: [[1.2, -0.3], [-0.4, -1.28], [-1.36, -2.5]], fw: 0.07, yb: 1.17, roofZ: [0.22, -2.14],
  rim: 'six', rimFin: 'darkAlloy', caliper: 'black',
  cabin: { floor: 1.18, z0: 0.78, z1: -2.2, dashZ: 0.58, dashH: 0.12, driverX: 0.42, wheelZ: 0.5,
    rows: [{ z: 0.0, xs: [-0.42, 0.42], back: 0.36, head: 0.14, cushion: true }, { z: -0.95, xs: [0], w: 1.55, back: 0.34, head: 0.12, heads: [-0.5, 0, 0.5] }] },
  mirror: { z: 0.9, y: 1.22 }, handles: [0.36, -0.68], doors: [1.03, -0.36, -1.08],
};
const PICKUP = {
  L: 5.5, W: 2.35, hw: 1.08, yB: 0.28, wheelR: 0.43, wheelZ: 1.75, wheelX: 0.9, tyreW: 0.31, rimFrac: 0.6, archR: 0.51,
  body: [[2.62, 0.28, 0.03], [2.74, 0.4, 0.06], [2.76, 0.7, 0.05], [2.74, 1.12, 0.06], [2.58, 1.19, 0.12], [1.1, 1.25, 0.08],
    [-0.8, 1.27, 0.03], [-0.82, 0.97, 0], [-2.74, 0.97, 0], [-2.76, 0.28, 0.02]],
  belt: 1.25, roof: 1.9, th: 0.17, endK: 0.07, pinch: 0, endLen: 0.9, tuck: 0, sill: 0.55, rearEnd: { endK: 0.015, pinch: 0 }, bevel: 0.025, // (a tight edge: the bed floor runs just over the rear arches)
  gh: [[1.2, 1.18, 0], [0.32, 1.86, 0.12], [-0.7, 1.9, 0.08], [-0.79, 1.82, 0.03], [-0.8, 1.18, 0]],
  ghHW: 0.96, windows: [[1.3, -0.04], [-0.12, -0.71]], fw: 0.07, yb: 1.29, roofZ: [0.34, -0.66],
  rim: 'six', rimFin: 'chrome', caliper: 'black',
  cabin: { floor: 1.3, z0: 0.9, z1: -0.76, dashZ: 0.72, dashH: 0.12, driverX: 0.43, wheelZ: 0.62,
    rows: [{ z: 0.18, xs: [-0.43, 0.43], back: 0.34, head: 0.14, cushion: true }, { z: -0.62, xs: [0], w: 1.6, back: 0.32, head: 0.12, heads: [-0.52, 0, 0.52] }] },
  mirror: { z: 1.02, y: 1.36, tow: true }, handles: [0.5, -0.5], doors: [1.18, -0.1, -0.76],
};
// The street racers ('90s import coupes, no real makes): low, wide-bodied, big rims on thin tyres. 'import' is the
// player's (a bubble fastback), the rivals' are tuner0 (a boxy notchback), tuner1 (a fastback with a ducktail) and tuner2
// (a coupe under a tall wing). (car.js: buildCarModel('tuner', c, { variant }) → tuner{variant % 3}.)
const TUNER = {
  L: 4.6, W: 2.3, hw: 1.03, yB: 0.16, wheelR: 0.35, wheelZ: 1.42, wheelX: 0.84, tyreW: 0.31, rimFrac: 0.7, archR: 0.4,
  belt: 0.86, roof: 1.28, th: 0.28, endK: 0.1, pinch: 0, endLen: 0.9, tuck: 0, sill: 0.36, bevel: 0.03, // (tight: the arches run close under the hood)
  ghHW: 0.87, fw: 0.06, yb: 0.86, rim: 'split10', rimFin: 'alloy', caliper: 'red', dish: 0.02,
  cabin: { floor: 0.88, z0: 0.55, z1: -1.32, dashZ: 0.36, dashH: 0.11, driverX: 0.38, wheelZ: 0.24,
    rows: [{ z: -0.22, xs: [-0.38, 0.38], back: 0.3, head: 0.1, cushion: true }, { z: -1.0, xs: [0], w: 1.2, back: 0.14, head: 0, heads: [] }] },
  mirror: { z: 0.62, y: 0.94 }, handles: [-0.32], doors: [0.95, -0.62],
};
const TUNERS = {
  import: { ...TUNER,
    body: [[2.15, 0.16, 0.03], [2.27, 0.25, 0.05], [2.29, 0.46, 0.08], [2.08, 0.74, 0.2], [0.9, 0.86, 0.18], [-1.3, 0.88, 0.25],
      [-2.08, 0.92, 0.06], [-2.27, 0.86, 0.06], [-2.29, 0.5, 0.08], [-2.2, 0.16, 0.04]],
    gh: [[0.95, 0.8, 0], [0.12, 1.24, 0.28], [-0.5, 1.28, 0.35], [-1.6, 0.9, 0.12], [-1.62, 0.8, 0]],
    windows: [[0.95, -0.5], [-0.58, -1.38]], roofZ: [0.02, -0.92], look: { graphic: '#8fe23a', wing: 'hoop' } },
  tuner0: { ...TUNER, L: 4.74, wheelZ: 1.5, belt: 0.9, roof: 1.38, th: 0.24, endK: 0.06, sill: 0.38, yb: 0.92, rim: 'mag5', rimFin: 'chrome',
    body: [[2.22, 0.16, 0.03], [2.35, 0.25, 0.04], [2.37, 0.52, 0.05], [2.3, 0.74, 0.08], [0.85, 0.88, 0.06], [-1.45, 0.92, 0.04],
      [-2.28, 0.95, 0.04], [-2.37, 0.88, 0.04], [-2.37, 0.48, 0.05], [-2.26, 0.16, 0.03]],
    gh: [[0.85, 0.84, 0], [0.2, 1.36, 0.06], [-0.92, 1.38, 0.08], [-1.46, 0.93, 0.03], [-1.47, 0.84, 0]],
    windows: [[0.88, -0.36], [-0.44, -1.36]], roofZ: [0.14, -1.0],
    cabin: { ...TUNER.cabin, floor: 0.92, z0: 0.5, z1: -1.4, dashZ: 0.32, wheelZ: 0.2,
      rows: [{ z: -0.2, xs: [-0.38, 0.38], back: 0.32, head: 0.11, cushion: true }, { z: -1.05, xs: [0], w: 1.25, back: 0.22, head: 0.08, heads: [-0.4, 0.4] }] },
    mirror: { z: 0.6, y: 0.98 }, handles: [-0.3], doors: [0.86, -0.55], look: { stripes: '#f4f4f0', wing: 'low' } },
  tuner1: { ...TUNER, rim: 'six', rimFin: 'darkAlloy', caliper: 'gold',
    body: [[2.15, 0.16, 0.03], [2.27, 0.25, 0.05], [2.29, 0.46, 0.08], [2.08, 0.74, 0.2], [0.9, 0.86, 0.16], [-1.6, 0.88, 0.2],
      [-2.17, 0.98, 0.03], [-2.29, 0.93, 0.04], [-2.3, 0.5, 0.08], [-2.2, 0.16, 0.04]],
    gh: [[0.92, 0.8, 0], [0.12, 1.26, 0.22], [-0.45, 1.29, 0.3], [-1.78, 0.9, 0.06], [-1.79, 0.8, 0]],
    windows: [[0.92, -0.45], [-0.52, -1.3]], roof: 1.29, roofZ: [0.04, -0.86], look: { graphic: '#1d1d24' } },
  tuner2: { ...TUNER, rim: 'mag5', rimFin: 'chrome', caliper: 'gold',
    body: [[2.15, 0.16, 0.03], [2.27, 0.25, 0.05], [2.29, 0.48, 0.1], [2.08, 0.74, 0.22], [0.9, 0.86, 0.16], [-1.45, 0.89, 0.12],
      [-2.18, 0.93, 0.05], [-2.29, 0.85, 0.05], [-2.3, 0.48, 0.08], [-2.2, 0.16, 0.04]],
    gh: [[0.92, 0.8, 0], [0.15, 1.29, 0.18], [-0.75, 1.32, 0.22], [-1.5, 0.91, 0.06], [-1.51, 0.8, 0]],
    windows: [[0.92, -0.4], [-0.48, -1.32]], roof: 1.32, roofZ: [0.06, -0.98], look: { graphic: '#e8b21f', wing: 'tall' } },
};
const SPECS = {
  ...TUNERS,
  sedan: SEDAN,
  police: { ...SEDAN, rimFin: 'coverDark', finish: 'solid', paint: '#f3f4f1' }, // (Chicago's: white, whatever paint it's given; dark wheel covers)
  taxi: { ...SEDAN, finish: 'solid' }, // (the reference photo's cab: light disc covers)
  sport: SPORT,
  suv: SUV,
  pickup: PICKUP,
};

// --- dressing: lamps, grilles, bumpers, mirrors … -------------------------------------------------------------------------
const rect = (x0, y0, x1, y1, r = 0) => [[x0, y0, r], [x1, y0, r], [x1, y1, r], [x0, y1, r]];
/** A round lamp (headlamp, fog lamp): a chrome bezel ring and a lens dome, laid on the nose at (x, y). */
function roundLamp(kit, x, y, r, fin, { rear = false, both = true, lift = 0 } = {}) {
  const ring = [], lens = [], n = kit.d.fine ? 24 : kit.d.min ? 8 : 12;
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; ring.push([x + Math.cos(a) * (r + 0.018), y + Math.sin(a) * (r + 0.018), 0]); lens.push([x + Math.cos(a) * r, y + Math.sin(a) * r, 0]); }
  const put = rear ? kit.rear.bind(kit) : kit.front.bind(kit);
  put(ring, 0.022, FIN.chrome, { inset: 0.012 - lift, both, holes: [lens] });
  put(lens, 0.016, fin, { inset: 0.012 - lift, both });
}
function plate(kit, y, { rear = false, w = 0.33, h = 0.165, inset = 0.006, dark = true } = {}) { // (dark, as on the icon)
  if (kit.d.bare) return;
  const put = rear ? kit.rear.bind(kit) : kit.front.bind(kit);
  put(rect(-w / 2 - 0.01, y - h / 2 - 0.01, w / 2 + 0.01, y + h / 2 + 0.01, 0.012), 0.012, FIN.black, { inset, both: false });
  put(rect(-w / 2, y - h / 2, w / 2, y + h / 2, 0.01), 0.008, dark ? FIN.plateDark : FIN.plate, { inset: inset - 0.008, both: false });
  if (kit.d.fine) for (let i = 0; i < 6; i++) { // its characters, as blocks (no real registration)
    const cx = -w / 2 + 0.045 + i * ((w - 0.09) / 5) + (i > 2 ? 0.012 : 0);
    put(rect(cx - 0.016, y - 0.036, cx + 0.016, y + 0.036, 0.004), 0.004, dark ? FIN.plate : FIN.plateInk, { inset: inset - 0.014, both: false });
  }
}
function mirrors(kit, color = 'body') {
  const s = kit.s, { z, y, tow } = s.mirror, d = kit.d, out = s.hw + (tow ? 0.13 : 0.08);
  for (const sx of [-1, 1]) {
    const hx = tow ? 0.13 : 0.1, hy = tow ? 0.13 : 0.075, hz = 0.055;
    const housing = (d.bare ? new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2) : new RoundedBoxGeometry(hx * 2, hy * 2, hz * 2, d.fine ? 3 : 1, 0.035)).translate(sx * out, y + 0.06, z);
    if (color === 'body') kit.paint(clean(housing), 'body', { warp: false, crease: 0.8 }); else kit.raw(housing, color, 0.8);
    if (!d.min) kit.raw(new THREE.BoxGeometry(hx * 1.7, hy * 1.6, 0.01).translate(sx * out, y + 0.06, z - hz - 0.002), FIN.mirror, 0.3);
    kit.raw(new THREE.BoxGeometry(0.12, 0.05, 0.08).translate(sx * (s.hw - 0.02 + 0.05), y, z + 0.01), FIN.black, 0.3);
  }
}
/** Door shut lines, handles and the black sill strip along each side. */
function flanks(kit, { skirt = FIN.black, handle = FIN.chrome, skirtTop = 0.31 } = {}) {
  const s = kit.s, d = kit.d, zf = s.wheelZ - s.archR - 0.02, zr = -s.wheelZ + s.archR + 0.02;
  kit.side(rect(zr, s.yB + 0.012, zf, skirtTop, 0.02), -0.006, 0.012, skirt, { bevel: 0.004 });
  if (d.min) return;
  const hy = s.belt - 0.11;
  for (const z of s.handles) kit.side(rect(z - 0.11, hy, z + 0.04, hy + 0.035, 0.015), -0.002, 0.014, handle, { bevel: 0.005 });
  if (d.fine) for (const z of s.doors) kit.side(rect(z - 0.004, s.yB + 0.13, z + 0.004, s.belt - 0.06, 0), -0.002, 0.0015, FIN.liner, { bevel: 0 });
}
function wipers(kit) {
  const s = kit.s, gh = kit.gh;
  if (kit.d.min) return;
  const y = s.yb + 0.02, z = gh.zAt(y, true) + 0.005, ang = Math.atan2(gh.yAt(z - 0.2, true) - y, 0.2);
  for (const x of [-0.05, -0.62]) kit.raw(new THREE.BoxGeometry(0.62, 0.016, 0.03).translate(0.29, 0, 0).rotateY(-0.12).rotateX(-ang).translate(x, y + 0.012, z - 0.03), FIN.black, 0.3);
}
function antenna(kit, z) {
  if (kit.s.lean ? kit.d.min : !kit.d.inside) return;
  const fin = shapeOf([[0.08, 0, 0], [0.02, 0.055, 0.02], [-0.07, 0.06, 0.02], [-0.08, 0, 0]]);
  const g = extrudeAcross(fin, -0.025, 0.025, 0.008, kit.d, 1);
  const a = g.getAttribute('position').array;
  for (let i = 0; i < a.length; i += 3) { a[i + 2] += z; a[i + 1] += kit.roofAt(z) - 0.004; }
  kit.part(g, FIN.gloss, { warp: false, crease: 0.6 });
}
function exhaust(kit, xs, y, r = 0.034) {
  if (kit.d.min) return;
  for (const x of xs) {
    const z = kit.body.zAt(y, false) + 0.02;
    kit.part(clean(new THREE.CylinderGeometry(r, r * 0.92, 0.12, kit.d.fine ? 18 : 10, 1, true).rotateX(Math.PI / 2).translate(x, y, z)), FIN.exhaust, { crease: 0.8 });
    kit.part(clean(new THREE.CircleGeometry(r * 0.85, 10).rotateY(Math.PI).translate(x, y, z - 0.02)), FIN.liner);
  }
}

/**
 * The sedan family's nose and tail (sedan, police cruiser, cab), after the user's reference photo: swept lamps on the
 * nose's corners (a gloss-black housing, the lens, a dark inner strip, the flasher at the outer foot); a trapezoid grille
 * in a silver surround with three silver bars and a plain oval badge; a wide lower intake with a bar, silver-barred vents
 * at its corners, a black chin. The tail keeps the icon's graphic: a gloss-black band right across, big lamps at its ends
 * wrapping onto the flanks, the light bar between them; the flashers and reversing lamps under them, a black lower bumper,
 * the dark plate. (No front plate: the reference has none.)
 */
function sedanEnds(kit) {
  const min = kit.d.min;
  const head = [[0.36, 0.672, 0.012], [0.68, 0.642, 0.04], [0.97, 0.618, 0.05], [1.0, 0.772, 0.05], [0.64, 0.758, 0.04], [0.37, 0.722, 0.012]];
  kit.front(offsetPoly(head, 0.014), 0.014, FIN.gloss, { inset: 0.006 });
  kit.front(head, 0.012, FIN.head, { inset: 0.002 });
  const bare = kit.d.bare; // (a parked car down the street: the lamps, the grille and the tail band, nothing finer)
  if (!min) kit.front([[0.56, 0.682, 0.012], [0.9, 0.656, 0.012], [0.905, 0.696, 0.012], [0.57, 0.718, 0.012]], 0.006, FIN.darkAlloy, { inset: -0.008 });
  kit.front([[0.84, 0.626, 0.006], [0.965, 0.62, 0.006], [0.968, 0.656, 0.006], [0.846, 0.66, 0.006]], 0.006, FIN.ind, { inset: -0.008 });
  const grille = [[-0.28, 0.5, 0.05], [0.28, 0.5, 0.05], [0.35, 0.71, 0.03], [-0.35, 0.71, 0.03]];
  if (!bare) kit.front(offsetPoly(grille, 0.016), 0.012, FIN.chrome, { inset: 0.006, both: false });
  kit.front(grille, 0.012, FIN.gloss, { inset: 0.002, both: false });
  if (!min) {
    for (let i = 0; i < 3; i++) { const y = 0.545 + i * 0.055, x = 0.285 + i * 0.019; kit.front(rect(-x, y, x, y + 0.014, 0.004), 0.006, FIN.chrome, { inset: -0.008, both: false }); }
    const oval = Array.from({ length: 10 }, (_, i) => { const t = (i / 10) * Math.PI * 2; return [Math.cos(t) * 0.065, 0.607 + Math.sin(t) * 0.04, 0]; });
    kit.front(oval, 0.008, FIN.chrome, { inset: -0.014, both: false }); // (a plain badge: no maker's mark)
  }
  kit.front([[-0.52, 0.3, 0.04], [0.52, 0.3, 0.04], [0.48, 0.44, 0.04], [-0.48, 0.44, 0.04]], 0.012, FIN.gloss, { inset: 0.006, both: false }); // (clear of where the bumper tucks under)
  if (!min) kit.front(rect(-0.47, 0.345, 0.47, 0.36, 0.004), 0.006, FIN.darkAlloy, { inset: -0.006, both: false });
  // (the corner vents kept in from the corners, which round away in plan under them)
  if (!bare) kit.front([[0.56, 0.31, 0.02], [0.76, 0.32, 0.03], [0.8, 0.44, 0.03], [0.6, 0.44, 0.02]], 0.012, FIN.gloss, { inset: 0.006 });
  if (!min) for (const y of [0.36, 0.395]) kit.front(rect(0.61, y, 0.77, y + 0.013, 0.004), 0.006, FIN.chrome, { inset: -0.006 });
  // the tail
  kit.rear(rect(-0.99, 0.8, 0.99, 0.99, 0.05), 0.012, FIN.gloss, { inset: 0.008, both: false });
  kit.rear([[0.4, 0.815, 0.03], [0.985, 0.805, 0.05], [1.0, 0.975, 0.05], [0.43, 0.98, 0.03]], 0.014, FIN.tail, { inset: 0.004 });
  kit.rear(rect(-0.4, 0.88, 0.4, 0.915, 0.012), 0.012, FIN.tail, { inset: 0.004, both: false });
  if (!min) kit.rear(rect(0.46, 0.875, 0.94, 0.915, 0.008), 0.006, FIN.tailCore, { inset: -0.008 });
  if (!bare) kit.decal(rect(-2.4, 0.81, -2.12, 0.98, 0.03), FIN.gloss, { off: 0.004 }); // the wrap onto each flank (painted on:
  kit.decal(rect(-2.38, 0.83, -2.16, 0.96, 0.02), FIN.tail, { off: 0.008 }); // a plate's walls can't follow the corner's curve)
  kit.rear(rect(0.66, 0.7, 0.94, 0.76, 0.01), 0.012, FIN.ind, { inset: 0.004 });
  if (!min) kit.rear(rect(0.46, 0.7, 0.62, 0.76, 0.01), 0.012, FIN.reverse, { inset: 0.004 });
  if (!bare) kit.rear(rect(-0.9, 0.22, 0.9, 0.36, 0.03), 0.012, FIN.black, { inset: 0.008, both: false });
  plate(kit, 0.56, { rear: true });
}
/** The flanks: the doors' shut lines (flat dark decals), handles in the body colour on the shoulder line. */
function sedanFlanks(kit) {
  const s = kit.s, d = kit.d; // (the B-pillar and the quarter light's divider: cells of the glasshouse, buildLeanShell)
  if (d.min) return;
  for (const [z, y0] of s.doors) kit.decal(rect(z - 0.004, y0, z + 0.004, s.yb - 0.025, 0), FIN.liner, { off: 0.0055 });
  const hy = s.shoulder + 0.02;
  for (const z of s.handles) kit.side(rect(z - 0.1, hy, z + 0.04, hy + 0.032, 0.014), -0.002, 0.01, null, { key: 'body' });
}
/** Gloss-black door mirrors on short stalks, at the front of the side glass. */
function sedanMirrors(kit) {
  const s = kit.s, d = kit.d, { z, y } = s.mirror;
  const cap = shapeOf([[z - 0.06, y + 0.02, 0.02], [z + 0.06, y + 0.025, 0.045], [z + 0.05, y + 0.13, 0.035], [z - 0.06, y + 0.12, 0.02]]);
  for (const sx of [-1, 1]) { // (close in by the glass, as on a modern car: no long arm out from the door)
    const g = extrudeAcross(cap, s.hw - 0.01, s.hw + 0.12, 0.02, d, 1, d.min ? 1 : 2, d.fine ? 1 : 0);
    if (sx < 0) mirrorX(g);
    kit.part(g, FIN.gloss, { warp: false, crease: 0.7 });
    if (!d.bare) kit.raw(new THREE.BoxGeometry(0.16, 0.06, 0.06).translate(sx * (s.ghHW + 0.06), y + 0.045, z - 0.01), FIN.gloss, 0.3);
  }
}

function dressSedan(kit, kind) {
  const s = kit.s, d = kit.d;
  sedanEnds(kit);
  sedanFlanks(kit);
  sedanMirrors(kit); // (no wipers: a modern car's park under the hood's edge, as in the reference)
  if (kind !== 'taxi') antenna(kit, -0.85);
  if (kind === 'police') {
    // Chicago's: white all over, a blue band along each flank at the handles, a blue-and-white checker block where it
    // ends on the rear quarter, CHICAGO and POLICE in red on the doors under it (no emblem, no motto: no real branding);
    // the lightbar and an A-pillar spotlight. The livery is painted on (decals), not plates.
    const BLUE = { color: '#1d5fc6', rough: 0.35, metal: 0 }, RED = { color: '#cf2027', rough: 0.35, metal: 0 };
    const y0 = 0.785, y1 = 0.905; // (a broad band: from just over the arches' tops to under the shoulder)
    kit.decal(rect(-1.74, y0, 2.0, y1, 0), BLUE);
    const cols = 9, rows = 3, cz0 = -2.18, cz1 = -1.74, cy0 = 0.77, cy1 = 0.92;
    kit.decal(rect(cz0, cy0, cz1, cy1, 0), BLUE);
    if (!d.bare) for (let i = 0; i < cols; i++) for (let r = 0; r < rows; r++) {
      if ((i + r) % 2) continue;
      const za = cz0 + ((cz1 - cz0) * i) / cols, zb = cz0 + ((cz1 - cz0) * (i + 1)) / cols, ya = cy0 + ((cy1 - cy0) * r) / rows, yb = cy0 + ((cy1 - cy0) * (r + 1)) / rows;
      kit.decal(rect(za, ya, zb, yb, 0), FIN.white, { off: 0.005 });
    }
    if (!d.min) {
      // (CHICAGO POLICE as each side reads, left to right: on the right flank CHICAGO is on the front door, on the left on the rear)
      sideText(kit, 'CHICAGO', [0.29, -0.71], 0.655, 0.02, RED);
      sideText(kit, 'POLICE', [-0.71, 0.29], 0.655, 0.02, RED);
    }
    const zb = -0.32, yb = kit.roofAt(zb);
    kit.raw(new THREE.BoxGeometry(0.06, 0.05, 0.22).translate(-0.5, yb + 0.02, zb), FIN.black);
    kit.raw(new THREE.BoxGeometry(0.06, 0.05, 0.22).translate(0.5, yb + 0.02, zb), FIN.black);
    const bar = (w, h, dz, x, y, z, fin) => kit.raw(d.fine ? new RoundedBoxGeometry(w, h, dz, 2, Math.min(h, dz) * 0.35).translate(x, y, z) : new THREE.BoxGeometry(w, h, dz).translate(x, y, z), fin, 0.8);
    bar(1.3, 0.06, 0.3, 0, yb + 0.07, zb, FIN.gloss);
    bar(0.56, 0.09, 0.27, 0.34, yb + 0.14, zb, { color: '#d81f2a', rough: 0.08, metal: 0, lamp: TAG.policeR, clear: 1 });
    bar(0.56, 0.09, 0.27, -0.34, yb + 0.14, zb, { color: '#2350d8', rough: 0.08, metal: 0, lamp: TAG.policeB, clear: 1 });
    bar(0.11, 0.08, 0.25, 0, yb + 0.135, zb, FIN.reverse);
    kit.bar = { y: yb + 0.14, z: zb };
    if (!d.min) kit.raw(new THREE.CylinderGeometry(0.05, 0.05, 0.11, d.fine ? 12 : 8).rotateX(Math.PI / 2).translate(0.86, s.yb + 0.09, s.mirror.z + 0.1), FIN.chrome, 0.8); // A-pillar spotlight
  }
  if (kind === 'taxi') {
    // Chicago's cab: plain yellow (no checker band: that's New York's look), its cab number in black on each rear door
    // under the window (no company emblem or phone number: no real branding), and the roof sign (lit for hire on the
    // player's cab: taxi.js) — a rounded wedge, as in the reference photo
    if (!d.min) {
      sideText(kit, '2417', -0.71, 0.705, 0.029, FIN.ink); // (big, as the medallion number is painted; under the handle)
      // a plain round badge under it (black, CAB in the cab's yellow: a generic mark, not a company's)
      const nd = d.fine ? 24 : 14, disc = Array.from({ length: nd }, (_, i) => { const t = (i / nd) * Math.PI * 2; return [-0.71 + Math.cos(t) * 0.115, 0.545 + Math.sin(t) * 0.115, 0]; });
      kit.decal(disc, FIN.ink);
      sideText(kit, 'CAB', -0.71, 0.5, 0.018, { color: '#f7c51e', rough: 0.4, metal: 0 }, 0.0055);
    }
    const zt = -0.36, yt = kit.roofAt(zt), lo = yt + 0.04, hi = yt + 0.25, db = 0.15, dt = 0.105;
    kit.raw(new THREE.BoxGeometry(0.46, 0.05, 0.2).translate(0, yt + 0.02, zt), FIN.black);
    const sign = { color: '#fff1bd', rough: 0.3, metal: 0, lamp: kit.steerable ? TAG.topper : TAG.sign };
    const wedge = shapeOf([[zt + db, lo, 0.015], [zt + dt, hi, 0.04], [zt - dt, hi, 0.04], [zt - db, lo, 0.015]]);
    kit.part(extrudeAcross(wedge, -0.4, 0.4, 0.03, d, 1, d.min ? 1 : 2, d.bare ? 0 : 1), sign, { warp: false, crease: 0.8 }); // (a modest topper: the user found a bigger one too big)
    if (!d.bare) taxiLetters(kit, (lo + hi) / 2, zt, (y) => db + ((dt - db) * (y - lo)) / (hi - lo) + 0.004, 0.028);
  }
}
const TAXI_FONT = { T: ['###', '.#.', '.#.', '.#.', '.#.'], A: ['.#.', '#.#', '###', '#.#', '#.#'], X: ['#.#', '#.#', '.#.', '#.#', '#.#'], I: ['###', '.#.', '.#.', '.#.', '###'] };
/** TAXI on the topper's front and back faces (`off(y)`: how far each face stands from its centre zc at a height), each
 *  row's touching pixels as one flat quad; the back's mirrored so it reads from behind. */
function taxiLetters(kit, cy, zc, off, px = 0.034) {
  const cols = 15, pos = [];
  [...'TAXI'].forEach((ch, li) => TAXI_FONT[ch].forEach((row, ry) => {
    for (let rx = 0; rx < 3; rx++) {
      if (row[rx] !== '#' || (rx && row[rx - 1] === '#')) continue;
      let n = 1;
      while (rx + n < 3 && row[rx + n] === '#') n++;
      const x0 = (-cols / 2 + li * 4 + rx) * px, x1 = x0 + n * px, y0 = cy + (2 - ry) * px - px / 2, y1 = y0 + px;
      for (const sg of [1, -1]) { // (mirroring x for the back turns its winding round too: both face out)
        const P = (x, y) => [sg * x, y, zc + sg * off(y)];
        pos.push(...P(x0, y0), ...P(x1, y0), ...P(x1, y1), ...P(x0, y0), ...P(x1, y1), ...P(x0, y1));
      }
    }
  }));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  kit.raw(g, FIN.ink, 0.3);
}

// A blocky 3 × 5 face for the lettering on the cars' flanks (sideText)
const SIDE_FONT = {
  A: ['.#.', '#.#', '###', '#.#', '#.#'], B: ['##.', '#.#', '##.', '#.#', '##.'], C: ['###', '#..', '#..', '#..', '###'], E: ['###', '#..', '##.', '#..', '###'],
  G: ['###', '#..', '#.#', '#.#', '###'], H: ['#.#', '#.#', '###', '#.#', '#.#'], I: ['###', '.#.', '.#.', '.#.', '###'],
  L: ['#..', '#..', '#..', '#..', '###'], O: ['###', '#.#', '#.#', '#.#', '###'], P: ['###', '#.#', '###', '#..', '#..'],
  0: ['###', '#.#', '#.#', '#.#', '###'], 1: ['.#.', '##.', '.#.', '.#.', '###'], 2: ['###', '..#', '###', '#..', '###'],
  3: ['###', '..#', '.##', '..#', '###'], 4: ['#.#', '#.#', '###', '..#', '..#'], 5: ['###', '#..', '###', '..#', '###'],
  6: ['###', '#..', '###', '#.#', '###'], 7: ['###', '..#', '.#.', '.#.', '.#.'], 8: ['###', '#.#', '###', '#.#', '###'],
  9: ['###', '#.#', '###', '..#', '###'],
};
/** Lettering painted on both flanks (decals), centred on z = zc (or [right flank's, left's]) with its foot at y0 (pixels
 *  px m), reading front to back on the right flank and back to front on the left, as each is seen; a row's touching
 *  pixels as one quad. */
function sideText(kit, text, at, y0, px, fin, off = 0.0045) {
  const w = text.length * 4 - 1;
  for (const sx of [1, -1]) {
    const dir = sx > 0 ? -1 : 1, zc = Array.isArray(at) ? at[sx > 0 ? 0 : 1] : at; // (along z, the way it reads from that side)
    [...text].forEach((ch, li) => (SIDE_FONT[ch] ?? []).forEach((row, ry) => {
      for (let rx = 0; rx < 3; rx++) {
        if (row[rx] !== '#' || (rx && row[rx - 1] === '#')) continue;
        let n = 1;
        while (rx + n < 3 && row[rx + n] === '#') n++;
        const a = zc + dir * ((li * 4 + rx - w / 2) * px), b = a + dir * n * px, y = y0 + (4 - ry) * px;
        kit.decal(rect(Math.min(a, b), y, Math.max(a, b), y + px, 0), fin, { off, both: false, only: sx });
      }
    }));
  }
}

function dressSport(kit) {
  const s = kit.s, d = kit.d;
  // the hood's power bulge
  kit.top([[2.05, -0.03, 0], [1.75, 0.032, 0.3], [0.95, 0.05, 0.08], [0.86, -0.03, 0]], 0.4, null, { key: 'body', bevel: 0.03 });
  // the nose: a black grille across it, quad round headlamps, a chrome bumper blade
  kit.front(rect(-0.95, 0.5, 0.95, 0.78, 0.04), 0.012, FIN.gloss, { inset: 0.006, both: false });
  if (!d.min) for (let i = 0; i < 3; i++) kit.front(rect(-0.25, 0.55 + i * 0.075, 0.25, 0.565 + i * 0.075, 0.005), 0.008, FIN.chrome, { inset: -0.005, both: false });
  for (const x of [0.41, 0.74]) roundLamp(kit, x, 0.64, 0.1, FIN.head, { lift: 0.004 });
  bumperBlade(kit, 0.36, 0.5, 1.07, true);
  plate(kit, 0.27);
  kit.front(rect(0.87, 0.53, 0.94, 0.6, 0.01), 0.01, FIN.ind, { inset: -0.004 });
  // the tail, as on the icon: a black panel, two wide solid lamps with a hot core, a silver bumper blade, a dark plate
  // under it, twin pipes
  kit.rear(rect(-0.98, 0.66, 0.98, 0.94, 0.04), 0.012, FIN.gloss, { inset: 0.006, both: false });
  kit.rear(rect(0.1, 0.69, 0.93, 0.91, 0.03), 0.012, FIN.tailHero, { inset: 0.0 });
  if (!d.min) kit.rear(rect(0.18, 0.765, 0.85, 0.835, 0.02), 0.006, FIN.tailCore, { inset: -0.008 });
  bumperBlade(kit, 0.44, 0.6, 1.08, false);
  plate(kit, 0.33, { rear: true, inset: 0.0, dark: true });
  exhaust(kit, [-0.62, 0.62], 0.23, 0.04);
  flanks(kit, { handle: FIN.chrome, skirtTop: 0.27 });
  mirrors(kit, FIN.chrome);
  wipers(kit);
  if (!d.min) for (const [z, fin] of [[1.95, FIN.marker], [-2.05, FIN.tail]]) kit.side(rect(z - 0.07, 0.6, z + 0.07, 0.64, 0.015), -0.003, 0.008, fin, { bevel: 0.003 });
}
/** A chrome bumper blade across the nose or tail, from y0 to y1, standing proud of the panel. */
function bumperBlade(kit, y0, y1, hx, front) {
  const d = kit.d, sgn = front ? 1 : -1, zs = (y) => kit.body.zAt(y, front);
  const zm = front ? Math.max(zs(y0), zs(y1)) : Math.min(zs(y0), zs(y1));
  const prof = [[zm - sgn * 0.03, y0, 0.01], [zm + sgn * 0.07, y0 + 0.01, 0.03], [zm + sgn * 0.075, y1 - 0.012, 0.03], [zm - sgn * 0.03, y1, 0.01]];
  kit.part(extrudeAcross(shapeOf(prof), -hx, hx, 0.03, d, d.steps), FIN.chrome, { crease: 0.7 });
}

function dressSuv(kit) {
  const s = kit.s, d = kit.d;
  // nose: tall lamps either side of a wide dark grille, a chrome bar across it, a skid plate
  const head = [[0.46, 0.82, 0.03], [0.95, 0.8, 0.05], [0.965, 1.01, 0.04], [0.5, 1.02, 0.03]];
  kit.front(offsetPoly(head, 0.016), 0.016, FIN.gloss, { inset: 0.008 });
  kit.front(head, 0.014, FIN.head, { inset: 0.004 });
  if (!d.min) kit.front([[0.5, 0.975, 0.004], [0.94, 0.965, 0.004], [0.945, 0.985, 0.004], [0.51, 0.995, 0.004]], 0.006, FIN.drl, { inset: -0.006 });
  for (const x of [0.62, 0.8]) roundLamp(kit, x, 0.895, 0.05, FIN.bowl, { lift: 0.008 });
  kit.front([[0.88, 0.82, 0.01], [0.95, 0.815, 0.01], [0.955, 0.86, 0.01], [0.88, 0.865, 0.01]], 0.01, FIN.ind, { inset: -0.01 });
  kit.side(rect(2.2, 0.84, 2.38, 0.88, 0.015), -0.004, 0.012, FIN.ind, { bevel: 0.003 }); // the amber side marker
  kit.front(rect(-0.44, 0.6, 0.44, 0.92, 0.05), 0.012, FIN.gloss, { inset: 0.006, both: false });
  if (!d.min) for (let i = 0; i < 4; i++) kit.front(rect(-0.4, 0.635 + i * 0.07, 0.4, 0.65 + i * 0.07, 0.005), 0.008, FIN.chrome, { inset: -0.005, both: false });
  kit.front(rect(-0.75, 0.3, 0.75, 0.46, 0.04), 0.012, FIN.black, { inset: 0.008, both: false });
  kit.front(rect(-0.4, 0.28, 0.4, 0.33, 0.02), 0.012, FIN.alloy, { inset: 0.0, both: false });
  plate(kit, 0.505);
  // tail: tall lamps up the rear corners joined by a light bar across the tailgate on a gloss-black band (the icon's
  // glowing bars, modern), a hot core in each lamp, the flasher under them, a black lower bumper with a silver plate
  const tail = [[0.58, 0.82, 0.03], [0.96, 0.8, 0.05], [0.975, 1.15, 0.04], [0.66, 1.16, 0.03]];
  kit.rear(offsetPoly(tail, 0.01), 0.014, FIN.gloss, { inset: 0.008 });
  kit.rear(rect(-0.82, 1.025, 0.82, 1.1, 0.03), 0.012, FIN.gloss, { inset: 0.008, both: false });
  kit.rear(tail, 0.014, FIN.tail, { inset: 0.004 });
  kit.rear(rect(-0.72, 1.05, 0.72, 1.075, 0.01), 0.012, FIN.tail, { inset: 0.004, both: false });
  if (!d.min) kit.rear([[0.68, 0.87, 0.006], [0.9, 0.86, 0.006], [0.91, 1.1, 0.006], [0.84, 1.11, 0.006]], 0.006, FIN.tailCore, { inset: -0.008 });
  kit.side(rect(-2.46, 0.84, -2.2, 1.12, 0.03), -0.004, 0.012, FIN.gloss, { bevel: 0.004 });
  kit.side(rect(-2.44, 0.86, -2.24, 1.1, 0.02), -0.004, 0.018, FIN.tail, { bevel: 0.004 });
  kit.rear(rect(0.72, 0.68, 0.94, 0.75, 0.01), 0.012, FIN.ind, { inset: 0.004 });
  kit.rear(rect(-1.0, 0.26, 1.0, 0.46, 0.04), 0.014, FIN.black, { inset: 0.008, both: false });
  kit.rear(rect(-0.4, 0.27, 0.4, 0.31, 0.015), 0.012, FIN.alloy, { inset: 0.0, both: false });
  plate(kit, 0.86, { rear: true });
  exhaust(kit, [-0.62], 0.33);
  // black cladding: arch flares and the lower doors, roof rails, a spoiler over the tailgate glass
  for (const pts of kit.arches) {
    const outer = pts.map(([z, y]) => { const zc = (pts[0][0] + pts[pts.length - 1][0]) / 2, dz = z - zc, dy = y - s.wheelR, l = Math.hypot(dz, dy) || 1; return [zc + (dz * (l + 0.075)) / l, s.wheelR + (dy * (l + 0.075)) / l, 0]; });
    kit.side([...outer, ...pts.slice().reverse()], -0.012, 0.022, FIN.black, { bevel: 0.006 });
  }
  flanks(kit, { skirtTop: 0.44 });
  mirrors(kit);
  wipers(kit);
  antenna(kit, -1.9);
  if (!d.bare) for (const sx of [-1, 1]) {
    const x = sx * glassHW(s, s.roof) * 0.82;
    for (const z of [0.0, -1.95]) kit.raw(new THREE.BoxGeometry(0.05, 0.05, 0.1).translate(x, kit.roofAt(z) + 0.02, z), FIN.black);
    const y = (kit.roofAt(0) + kit.roofAt(-1.95)) / 2 + 0.055;
    kit.raw(new THREE.CylinderGeometry(0.018, 0.018, 2.05, 8).rotateX(Math.PI / 2).translate(x, y, -0.97), FIN.black, 0.8);
  }
  const zs = s.roofZ[1] + 0.02;
  kit.raw(new THREE.BoxGeometry(glassHW(s, s.roof) * 1.8, 0.04, 0.24).translate(0, kit.roofAt(zs) + 0.005, zs - 0.07), FIN.gloss);
}

function dressPickup(kit) {
  const s = kit.s, d = kit.d, bed0 = -2.76, bed1 = -0.86, rail = 1.3, wall = 0.072, floor = 0.97;
  // the bed: painted sides (cut round the rear wheels), front wall and tailgate, a black liner floor, rail caps
  const sidePts = [[bed1, rail, 0.02], [bed0, rail, 0.02], [bed0, s.yB, 0], ...archPts(-s.wheelZ, s.wheelR, s.archR, s.yB, d.arch), [bed1, s.yB, 0]];
  kit.side(sidePts, -wall, 0.004, null, { key: 'body', bevel: 0.012, crease: 0.7 });
  kit.paint(extrudeAcross(shapeOf(rect(bed1 - 0.07, floor - 0.01, bed1, rail, 0.01)), -(s.hw - wall), s.hw - wall, 0.008, d, 1), 'body');
  kit.paint(extrudeAcross(shapeOf(rect(bed0 - 0.005, floor - 0.02, bed0 + 0.07, rail, 0.012)), -(s.hw - wall - 0.002), s.hw - wall - 0.002, 0.01, d, d.steps), 'body');
  kit.raw(new THREE.BoxGeometry(2 * (s.hw - wall), 0.016, bed1 - bed0 - 0.14).translate(0, floor + 0.008, (bed0 + bed1) / 2), FIN.liner);
  kit.side(rect(bed0 + 0.01, rail - 0.002, bed1 - 0.01, rail + 0.022, 0.006), -wall - 0.004, 0.008, FIN.black, { bevel: 0.004 });
  if (!d.min) kit.raw(new THREE.BoxGeometry(0.34, 0.06, 0.02).translate(0, rail - 0.1, bed0 - 0.012), FIN.black);
  // the nose: a big chrome-framed grille between square lamps, a chrome bumper, a skid plate
  const head = [[0.6, 0.83, 0.03], [0.99, 0.83, 0.04], [0.99, 1.09, 0.03], [0.6, 1.09, 0.03]];
  kit.front(offsetPoly(head, 0.012), 0.016, FIN.chrome, { inset: 0.008 });
  kit.front(head, 0.014, FIN.head, { inset: 0.004 });
  if (!d.min) { // the C of LED running light round each lamp's outer side
    kit.front(rect(0.63, 1.06, 0.97, 1.075, 0.004), 0.006, FIN.drl, { inset: -0.006 });
    kit.front(rect(0.63, 0.845, 0.97, 0.86, 0.004), 0.006, FIN.drl, { inset: -0.006 });
    kit.front(rect(0.955, 0.845, 0.97, 1.075, 0.004), 0.006, FIN.drl, { inset: -0.006 });
  }
  for (const x of [0.7, 0.86]) roundLamp(kit, x, 0.96, 0.055, FIN.bowl, { lift: 0.008 });
  kit.front(rect(0.84, 0.72, 0.98, 0.8, 0.01), 0.012, FIN.ind, { inset: 0.004 });
  kit.front(rect(-0.56, 0.66, 0.56, 1.1, 0.05), 0.016, FIN.chrome, { inset: 0.01, both: false });
  kit.front(rect(-0.5, 0.7, 0.5, 1.06, 0.03), 0.012, FIN.gloss, { inset: 0.004, both: false });
  if (!d.min) for (let i = 0; i < 2; i++) kit.front(rect(-0.5, 0.81 + i * 0.12, 0.5, 0.835 + i * 0.12, 0.005), 0.01, FIN.chrome, { inset: -0.006, both: false });
  bumperBlade(kit, 0.36, 0.62, 1.1, true);
  plate(kit, 0.49, { inset: -0.075 });
  // the tail: lamps up the bed's rear corners, a chrome step bumper, the plate in it
  for (const sx of [-1, 1]) {
    kit.raw(new THREE.BoxGeometry(0.2, 0.56, 0.034).translate(sx * (s.hw - 0.09), 1.0, bed0 - 0.018), FIN.gloss);
    kit.raw(new THREE.BoxGeometry(0.17, 0.36, 0.03).translate(sx * (s.hw - 0.09), 1.08, bed0 - 0.03), FIN.tail);
    if (!d.min) kit.raw(new THREE.BoxGeometry(0.06, 0.3, 0.012).translate(sx * (s.hw - 0.09), 1.08, bed0 - 0.048), FIN.tailCore);
    kit.raw(new THREE.BoxGeometry(0.17, 0.07, 0.03).translate(sx * (s.hw - 0.09), 0.85, bed0 - 0.03), FIN.ind);
    kit.raw(new THREE.BoxGeometry(0.17, 0.06, 0.03).translate(sx * (s.hw - 0.09), 0.77, bed0 - 0.03), FIN.reverse);
    kit.raw(new THREE.BoxGeometry(0.03, 0.36, 0.14).translate(sx * (s.hw + 0.006), 1.08, bed0 + 0.08), FIN.tail); // the wrap round the bed's corner
  }
  bumperBlade(kit, 0.4, 0.6, 1.08, false);
  plate(kit, 0.5, { rear: true, inset: -0.08 });
  exhaust(kit, [0.66], 0.34);
  // flanks: arches flared, a running board under the cab, tow mirrors, roof marker lamps
  for (const pts of kit.arches) {
    const zc = (pts[0][0] + pts[pts.length - 1][0]) / 2;
    const outer = pts.map(([z, y]) => { const dz = z - zc, dy = y - s.wheelR, l = Math.hypot(dz, dy) || 1; return [zc + (dz * (l + 0.06)) / l, s.wheelR + (dy * (l + 0.06)) / l, 0]; });
    kit.side([...outer, ...pts.slice().reverse()], -0.008, 0.02, null, { key: 'body', bevel: 0.008 });
  }
  flanks(kit, { skirtTop: 0.42 });
  kit.side(rect(-0.74, 0.38, 1.2, 0.43, 0.02), 0.0, 0.11, FIN.black, { bevel: 0.01, warp: false });
  mirrors(kit, FIN.black);
  wipers(kit);
  if (!d.min) for (let i = -1; i <= 1; i++) kit.raw(new THREE.BoxGeometry(0.1, 0.03, 0.05).translate(i * 0.3, kit.roofAt(0.28) + 0.01, 0.28), FIN.marker);
}

/**
 * The street racers in the icon's language, '90s-import style: a black air dam and a wide intake under slim LED lamps;
 * the black tail band with the wide red-orange lamps joined by a full-width bar, a diffuser with a silver lip and a
 * big exhaust; wide-body flares, black side skirts. Then each one's own look (s.look): side graphics, racing stripes
 * over the hood, roof and deck, a wing.
 */
function dressTuner(kit) {
  const s = kit.s, d = kit.d, min = d.min, look = s.look ?? {};
  // the nose
  kit.front(rect(-0.98, 0.17, 0.98, 0.3, 0.04), 0.016, FIN.black, { inset: 0.0, both: false });
  kit.front(rect(-0.52, 0.29, 0.52, 0.46, 0.06), 0.012, FIN.gloss, { inset: 0.006, both: false });
  if (!min) for (let i = 0; i < 3; i++) kit.front(rect(-0.47, 0.32 + i * 0.045, 0.47, 0.332 + i * 0.045, 0.004), 0.008, FIN.darkAlloy, { inset: -0.004, both: false });
  const head = [[0.42, 0.5, 0.02], [0.94, 0.47, 0.03], [0.965, 0.64, 0.03], [0.5, 0.69, 0.02]];
  kit.front(offsetPoly(head, 0.016), 0.016, FIN.gloss, { inset: 0.008 });
  kit.front(head, 0.014, FIN.head, { inset: 0.004 });
  for (const x of [0.58, 0.78]) roundLamp(kit, x, 0.58, 0.045, FIN.bowl, { lift: 0.008 });
  if (!min) kit.front([[0.5, 0.655, 0.004], [0.94, 0.615, 0.004], [0.945, 0.63, 0.004], [0.51, 0.67, 0.004]], 0.006, FIN.drl, { inset: -0.006 });
  kit.front(rect(0.8, 0.36, 0.95, 0.42, 0.01), 0.01, FIN.ind, { inset: 0.002 });
  // the tail
  kit.rear(rect(-0.98, 0.57, 0.98, 0.83, 0.04), 0.012, FIN.gloss, { inset: 0.008, both: false });
  kit.rear(rect(0.4, 0.59, 0.96, 0.81, 0.03), 0.014, FIN.tail, { inset: 0.004 });
  kit.rear(rect(-0.42, 0.68, 0.42, 0.72, 0.01), 0.012, FIN.tail, { inset: 0.004, both: false });
  if (!min) { kit.rear(rect(0.46, 0.68, 0.9, 0.72, 0.008), 0.006, FIN.tailCore, { inset: -0.008 }); kit.rear(rect(0.86, 0.62, 0.9, 0.78, 0.008), 0.006, FIN.tailCore, { inset: -0.008 }); }
  kit.side(rect(-s.L / 2 + 0.06, 0.6, -s.L / 2 + 0.3, 0.8, 0.03), -0.004, 0.012, FIN.gloss, { bevel: 0.004 });
  kit.side(rect(-s.L / 2 + 0.08, 0.62, -s.L / 2 + 0.28, 0.78, 0.02), -0.004, 0.018, FIN.tail, { bevel: 0.004 });
  kit.rear(rect(-0.92, 0.17, 0.92, 0.34, 0.03), 0.014, FIN.black, { inset: 0.006, both: false });
  kit.rear(rect(-0.6, 0.165, 0.6, 0.18, 0.005), 0.01, FIN.chrome, { inset: 0.0, both: false });
  plate(kit, 0.45, { rear: true });
  exhaust(kit, [-0.58, 0.58], 0.26, 0.05);
  // wide-body flares round the arches, black skirts between them
  for (const pts of kit.arches) {
    const zc = (pts[0][0] + pts[pts.length - 1][0]) / 2;
    const outer = pts.map(([z, y]) => { const dz = z - zc, dy = y - s.wheelR, l = Math.hypot(dz, dy) || 1; return [zc + (dz * (l + 0.07)) / l, s.wheelR + (dy * (l + 0.07)) / l, 0]; });
    kit.side([...outer, ...pts.slice().reverse()], -0.008, 0.03, null, { key: 'body', bevel: 0.01 });
  }
  flanks(kit, { skirt: FIN.black, skirtTop: 0.3 });
  mirrors(kit);
  wipers(kit);
  // the look: angular graphics along the doors, stripes, a wing
  if (look.graphic && !d.bare) for (const [z0, z1, y0, y1] of [[0.85, 0.3, 0.42, 0.56], [0.48, -0.2, 0.38, 0.62], [0.08, -0.7, 0.4, 0.66]]) {
    kit.side([[z0, y0, 0.01], [z0 - 0.22, y1, 0.01], [z1 - 0.25, y1 - 0.08, 0.01], [z1, y0 + 0.04, 0.01]], -0.002, 0.004, null, { key: look.graphic, bevel: 0.001 });
  }
  if (look.stripes && !d.bare) for (const x of [-0.28, 0.12]) {
    const along = (outline, z0, z1, lift) => {
      const n = 16, top = [], bot = [];
      for (let i = 0; i <= n; i++) { const z = z0 + ((z1 - z0) * i) / n, y = outline(z) + lift; top.push([z, y + 0.006, 0]); bot.push([z, y, 0]); }
      kit.paint(extrudeAcross(shapeOf([...top, ...bot.reverse()]), x, x + 0.16, 0.002, d, 2), look.stripes, { crease: 0.7 });
    };
    along((z) => kit.body.yAt(z, true), s.L / 2 - 0.1, 0.95, 0.002); // over the hood
    along(kit.roofAt, s.roofZ[0] - 0.04, s.roofZ[1] + 0.04, 0.002); // the roof
    along((z) => kit.body.yAt(z, true), -1.5, -s.L / 2 + 0.06, 0.002); // the deck
  }
  if (look.wing && !d.bare) {
    const tall = look.wing === 'tall', hoop = look.wing === 'hoop', z = -s.L / 2 + 0.34, deck = kit.body.yAt(z, true);
    const y = deck + (tall ? 0.42 : hoop ? 0.38 : 0.16), chord = tall ? 0.34 : 0.3, span = s.hw - 0.04;
    const fin = hoop ? FIN.alloy : FIN.gloss;
    const prof = [[z + chord / 2, y, 0.02], [z - chord / 2, y + 0.035, 0.01], [z - chord / 2, y + 0.07, 0.01], [z + chord / 2, y + 0.04, 0.03]];
    kit.part(extrudeAcross(shapeOf(prof), -span, span, 0.012, d, 1), fin, { warp: false, crease: 0.7 });
    for (const sx of [-1, 1]) {
      kit.raw(new THREE.BoxGeometry(0.02, 0.2, chord + 0.08).translate(sx * (span + 0.01), y + 0.03, z), FIN.gloss); // end plates
      const px = sx * (span - 0.28), h = y - deck + 0.02;
      kit.raw((d.min ? new THREE.BoxGeometry(0.05, h, 0.12) : new RoundedBoxGeometry(0.05, h, 0.12, 1, 0.02)).translate(px, deck + h / 2 - 0.01, z + 0.02), fin, 0.8);
    }
  }
}

const DRESS = { sedan: dressSedan, police: dressSedan, taxi: dressSedan, sport: dressSport, suv: dressSuv, pickup: dressPickup, import: dressTuner, tuner0: dressTuner, tuner1: dressTuner, tuner2: dressTuner };

// --- building and caching a kind's kit --------------------------------------------------------------------------------------
const KITS = new Map();
/** Dev: build a kind's kit afresh and say which functions its triangles come from. */
export function kitStats(kind, detail) {
  const kit = new Kit(SPECS[kind], detailOf(SPECS[kind], detail));
  kit.stats = {};
  kit.steerable = detail === 'hero';
  buildShell(kit);
  if (kit.d.inside) buildInterior(kit);
  DRESS[kind](kit, kind);
  return Object.fromEntries(Object.entries(kit.stats).map(([k, v]) => [k, Math.round(v)]).sort((a, b) => b[1] - a[1]));
}
function kitFor(kind, detail) {
  const key = `${kind}|${detail}`;
  if (KITS.has(key)) return KITS.get(key);
  const spec = SPECS[kind], d = detailOf(spec, detail), kit = new Kit(spec, d);
  kit.steerable = detail === 'hero';
  buildShell(kit);
  if (d.inside) buildInterior(kit);
  DRESS[kind](kit, kind);
  const merge = (list) => { const g = mergeGeometries(list); for (const p of list) p.dispose(); return keep(g); };
  const out = {
    spec, detail,
    paint: new Map([...kit.paintB].map(([k, l]) => [k, merge(l)])),
    glass: new Map([...kit.glassB].map(([k, l]) => [k, merge(l)])),
    parts: null,
    brake: kit.tails.length ? keep(outward(mergeGeometries(kit.tails.map((g) => g.clone())), 0.004)) : null,
    lenses: lensCentres(kit.heads, spec),
    wheel: buildWheel(spec, d),
    hardware: buildHardware(spec, d),
    bar: kit.bar ?? null,
  };
  out.parts = merge(kit.partsB);
  // the silhouette the x-ray outline is drawn from: the body and the glass
  out.silhouette = keep(mergeGeometries([...out.paint.values(), ...out.glass.values()].map((g) => { const c = new THREE.BufferGeometry(); c.setAttribute('position', g.getAttribute('position')); return c; })));
  KITS.set(key, out);
  return out;
}
/** A copy of the tail lenses pushed out along their normals: the brake lights' overlay. */
function outward(g, t) {
  const p = g.getAttribute('position').array, n = g.getAttribute('normal').array;
  for (let i = 0; i < p.length; i++) p[i] += n[i] * t;
  for (const k of ['color', 'pbr', 'lamp']) g.deleteAttribute(k);
  return g;
}
function lensCentres(heads, s) {
  const acc = [{ n: 0, x: 0, y: 0, z: 0 }, { n: 0, x: 0, y: 0, z: 0 }];
  for (const g of heads) {
    const a = g.getAttribute('position').array;
    for (let i = 0; i < a.length; i += 3) { const c = acc[a[i] < 0 ? 0 : 1]; c.n++; c.x += a[i]; c.y += a[i + 1]; c.z += a[i + 2]; }
  }
  return acc.map((c, i) => (c.n ? { x: c.x / c.n, y: c.y / c.n, z: c.z / c.n } : { x: (i ? 1 : -1) * s.hw * 0.7, y: 0.7, z: s.L / 2 }));
}
const wheelSpots = (s) => [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sz]) => ({ x: sx * s.wheelX, z: sz * s.wheelZ, front: sz > 0, flip: sx < 0 }));

// --- materials ------------------------------------------------------------------------------------------------------------
// Cel-shaded, like the rest of the city: the same 3-step toon ramp as the classic cars (materials.js), no reflections
// of any kind (no env map, no clearcoat, no metal), and every opaque part tagged Tier 1 in the colour target's alpha so
// the comic filter gives the cars their full, crisp vehicle line. The finishes' roughness / metalness / clearcoat
// (the `pbr` attribute) are no longer read.
const ENV_MATS = new Set(); // (kept for withStudioEnv: with no env map it has nothing to swap)
let ENV = null;
const TIER1 = 'gl_FragColor.a = 0.94; // (comic.js: Tier 1, the full crisp vehicle line)';
/** Patch a vehicle material: the Tier 1 tag, plus `extra` (shader edits), under its own program key. */
function vehiclePatch(m, key, extra = null, { tag = true } = {}) {
  if (tag && !m.transparent) m.blending = THREE.NoBlending; // (the tier tag in the alpha lands as written)
  m.onBeforeCompile = (sh) => {
    if (tag) sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>\n\t${TIER1}`);
    extra?.(sh);
  };
  m.customProgramCacheKey = () => key;
  return m;
}
const toonOf = (params) => new THREE.MeshToonMaterial({ gradientMap: getCarGradientMap(), ...params }); // (the cars' own soft-edged ramp: materials.js)
const paintMats = new Map();
/** Car paint: flat cel-shaded colour (the finish argument is kept for callers; it no longer changes the look). */
export function paintMaterial(color, finish = 'metallic') {
  const key = `${color}|${finish}`;
  if (paintMats.has(key)) return paintMats.get(key);
  const m = vehiclePatch(toonOf({ color }), 'hq-paint-toon-2t', (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_toon_fragment>', twoTone()); });
  m.name = `hq-paint-${color}`;
  paintMats.set(key, m);
  return m;
}
const glassMats = new Map();
const GLASS_TINT = '#1b2029', GLASS_OPACITY = 0.8, GLASS_SOLID = '#262a33';
/**
 * Car glass: a dark tint you see the cabin faintly through, cel-shaded, no reflections. Blended by a constant (its
 * opacity), so the alpha channel can still carry the Tier 1 tag: the glass outlines with the body.
 */
export function glassMaterial(key = 'clear') {
  if (glassMats.has(key)) return glassMats.get(key);
  if (key === 'solid') { // (the lean kits' dark glass, as the reference photo's: nothing seen through it, so no blending)
    const m = vehiclePatch(toonOf({ color: GLASS_SOLID }), 'hq-glass-solid');
    m.name = 'hq-glass-solid';
    glassMats.set(key, m);
    return m;
  }
  const m = vehiclePatch(toonOf({ color: key === 'clear' ? GLASS_TINT : key, transparent: true }), 'hq-glass-toon');
  m.blending = THREE.CustomBlending;
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.ConstantAlphaFactor;
  m.blendDst = THREE.OneMinusConstantAlphaFactor;
  m.blendSrcAlpha = THREE.OneFactor;
  m.blendDstAlpha = THREE.ZeroFactor;
  m.blendAlpha = GLASS_OPACITY;
  m.name = `hq-glass-${key}`;
  glassMats.set(key, m);
  return m;
}
const LAMP_GLSL = `
  float isHead = 1.0 - step( 0.5, abs( vLamp - 1.0 ) ), isTail = 1.0 - step( 0.5, abs( vLamp - 2.0 ) );
  float isSign = 1.0 - step( 0.5, abs( vLamp - 3.0 ) );
  float isPolR = 1.0 - step( 0.5, abs( vLamp - 4.0 ) ), isPolB = 1.0 - step( 0.5, abs( vLamp - 5.0 ) ), isPolW = 1.0 - step( 0.5, abs( vLamp - 6.0 ) );
  float isTop = 1.0 - step( 0.5, abs( vLamp - 7.0 ) ), isAmber = 1.0 - step( 0.5, abs( vLamp - 8.0 ) );
  totalEmissiveRadiance += isHead * uHead * vec3( 1.0, 0.93, 0.72 ) + isTail * uTail * vec3( 0.95, 0.1, 0.14 )
    + isSign * uHead * vec3( 1.0, 0.66, 0.22 )
    + isPolR * uPolR * vec3( 1.6, 0.12, 0.14 ) + isPolB * uPolB * vec3( 0.2, 0.45, 1.8 ) + isPolW * uPolW * vec3( 1.5, 1.45, 1.35 )
    + isTop * uTop * vec3( 1.0, 0.78, 0.22 ) + isAmber * uAmber * vec3( 1.7, 0.85, 0.12 );`;
const LAMP_UNIFORMS = 'uniform float uHead;\nuniform float uTail;\nuniform float uPolR;\nuniform float uPolB;\nuniform float uPolW;\nuniform float uTop;\nuniform float uAmber;\nvarying float vLamp;';
/** The lamp lenses' glow (the `lamp` attribute, as car.js's classic cars), and for parked cars the batch colour on `paint`. */
// The paint's comic two-tone: a panel turned from the sky (the lower doors under the shoulder line, the nose and the tail)
// takes a crisp darker tone, while the hood, the roof and the band over the shoulder (makeWarp's lean) stay bright — the
// cel ramp alone gives a low sun across a car's side one tone from sill to window, and it reads as a flat slab.
const PAINT_SHADE = 0.76;
const twoTone = (only = '') => `{
    vec3 wn = inverseTransformDirection( normal, viewMatrix );
    float up = smoothstep( 0.07, 0.15, wn.y );
    diffuseColor.rgb *= mix( 1.0, mix( ${PAINT_SHADE.toFixed(2)}, 1.0, up ), ${only || '1.0'} );
  }
  #include <lights_toon_fragment>`;
function lampShader(sh, { head = lampLevels.head, amber = lampLevels.amber, parked = false } = {}) {
  Object.assign(sh.uniforms, { uHead: head, uTail: parked ? { value: 0 } : lampLevels.tail, uPolR: lampLevels.polR, uPolB: lampLevels.polB, uPolW: lampLevels.polW, uTop: lampLevels.top, uAmber: amber });
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>\nattribute float lamp;\nvarying float vLamp;${parked ? '\nattribute float paint;' : ''}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${parked ? `#ifdef USE_BATCHING_COLOR
      vLamp = lamp * step( 0.5, getBatchingColor( getIndirectIndex( gl_DrawID ) ).a );
    #else
      vLamp = lamp;
    #endif` : 'vLamp = lamp;'}`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>\n${LAMP_UNIFORMS}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${LAMP_GLSL}`);
  if (parked) { // (a parked car's paint is its `paint` vertices: they take the two-tone)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vPaint;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = paint;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPaint;').replace('#include <lights_toon_fragment>', twoTone('vPaint'));
    sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', `
      #if defined( USE_COLOR ) || defined( USE_BATCHING_COLOR )
        vColor = vec4( 1.0 );
      #endif
      #ifdef USE_COLOR
        vColor.rgb *= color;
      #endif
      #ifdef USE_BATCHING_COLOR
        vColor.rgb *= mix( vec3( 1.0 ), getBatchingColor( getIndirectIndex( gl_DrawID ) ).rgb, paint );
      #endif`);
  }
}
let partsMat = null;
/** Everything that isn't paint or glass, in one draw: colour per vertex; lamp lenses glow. */
export function partsMaterial() {
  return (partsMat ??= vehiclePatch(toonOf({ vertexColors: true }), 'hq-parts-toon', (sh) => lampShader(sh)));
}
let parkedMat = null;
/**
 * Parked cars (street-parking.js's BatchedMeshes) in the same finish: one toon material, paint taken from the batch
 * colour on the `paint` vertices, glass dark (no cabin), the hazards and (after dark) headlights flashing with an
 * alarm (the batch colour's alpha, as parkedCarMaterial).
 */
export function parkedHQMaterial() {
  return (parkedMat ??= vehiclePatch(toonOf({ vertexColors: true }), 'hq-parked-toon-2t', (sh) => lampShader(sh, { head: parkedHead, amber: parkedHazard, parked: true })));
}

// --- a car, put together -----------------------------------------------------------------------------------------------------
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
/**
 * Build a car of `kind` the way car.js buildCarModel returns one. `api`: car.js's contact shadow, lamps and brake
 * material (passed in, so this module needn't import car.js). The front wheels steer and every wheel turns: the player's
 * through model.setWheels(steer, frontSpin, rearSpin) from its physics, everyone else's from how the car really moved.
 */
export function buildHQModel(kind, color, { steerable = false, variant = 0 } = {}, api) {
  const key = kind === 'tuner' ? `tuner${variant % 3}` : kind; // (the rival racers: three bodies)
  const k = kitFor(key, steerable ? 'hero' : 'traffic'), s = k.spec;
  const root = new THREE.Group();
  root.name = `car-${kind}`;
  const body = new THREE.Group();
  body.name = 'body';
  body.position.y = s.wheelR; // the body leans round axle height; the wheels stay planted
  const shell = new THREE.Group();
  shell.position.y = -s.wheelR;
  body.add(shell);
  root.add(body);
  const add = (geo, mat, name, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.castShadow = cast;
    m.receiveShadow = true;
    shell.add(m);
    return m;
  };
  for (const [key, geo] of k.paint) add(geo, paintMaterial(key === 'body' ? s.paint ?? color : key, s.finish ?? 'metallic'), 'hq-paint');
  add(k.parts, partsMaterial(), 'hq-parts');
  for (const [key, geo] of k.glass) add(geo, glassMaterial(key), 'hq-glass');
  const brake = new THREE.Mesh(k.brake ?? new THREE.BufferGeometry(), api.brakeMaterial);
  brake.visible = false;
  brake.name = 'brake-lights';
  shell.add(brake);
  // wheels (and the discs and calipers that stay still behind them): one instanced draw each
  const spots = wheelSpots(s);
  const wheels = new THREE.InstancedMesh(k.wheel, partsMaterial(), spots.length);
  wheels.name = 'hq-wheels';
  const hard = k.hardware ? new THREE.InstancedMesh(k.hardware, partsMaterial(), spots.length) : null;
  if (hard) hard.name = 'hq-brakes';
  for (const m of [wheels, hard]) if (m) { m.castShadow = true; m.receiveShadow = true; root.add(m); }
  const state = { steer: 0, f: 0, r: 0 };
  const setWheels = (steer = 0, f = 0, r = f) => {
    state.steer = steer; state.f = f; state.r = r;
    spots.forEach((w, i) => {
      const yaw = (w.front ? steer : 0) + (w.flip ? Math.PI : 0), spin = (w.front ? f : r) * (w.flip ? -1 : 1);
      _p.set(w.x, s.wheelR, w.z);
      wheels.setMatrixAt(i, _m4.compose(_p, _q.setFromEuler(_e.set(spin, yaw, 0, 'YXZ')), _one));
      if (hard) hard.setMatrixAt(i, _m4.compose(_p, _q.setFromEuler(_e.set(0, yaw, 0, 'YXZ')), _one));
    });
    wheels.instanceMatrix.needsUpdate = true;
    if (hard) hard.instanceMatrix.needsUpdate = true;
  };
  setWheels(0, 0, 0);
  wheels.computeBoundingSphere();
  hard?.computeBoundingSphere();
  if (!steerable) autoWheels(root, wheels, state, setWheels, s);
  root.add(api.contactShadow(s.L - 0.1, 2 * s.hw - 0.05));
  const { beam, headlights, headGlows } = api.attachLamps(root, { steerable, lenses: k.lenses, length: s.L, width: s.W });
  return {
    root, body, shell, built: { geometry: kitFor(key, 'lod').silhouette, shellCount: kitFor(key, 'lod').silhouette.getAttribute('position').count },
    frontWheels: [], length: s.L, width: s.W, wheelX: s.wheelX, wheelZ: s.wheelZ, wheelR: s.wheelR,
    brake, beam, headlights, headGlows, turret: null, nozzle: null, doors: null, seats: null, setWheels, hq: true, bar: k.bar,
    hazards: hazardSpots(k),
  };
}
/**
 * Where a kit's own amber indicators are, for a stopped car's blinking hazards (ambient.js hazardLights): the box round
 * each corner's indicator lamp ({ x, y, z, w, h, d, sz }), the flank markers left out; cached on the kit. A corner with
 * none is missing from the list.
 */
function hazardSpots(k) {
  if (k.hazardSpots) return k.hazardSpots;
  const pos = k.parts.getAttribute('position').array, lamp = k.parts.getAttribute('lamp')?.array, edge = k.spec.hw - 0.05, box = new Map();
  if (lamp) for (let i = 0; i < lamp.length; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (lamp[i] !== TAG.ind || Math.abs(x) > edge) continue;
    const key = `${Math.sign(x)},${Math.sign(z)}`, b = box.get(key) ?? { lo: [x, y, z], hi: [x, y, z], sz: Math.sign(z) };
    for (const [j, v] of [x, y, z].entries()) { b.lo[j] = Math.min(b.lo[j], v); b.hi[j] = Math.max(b.hi[j], v); }
    box.set(key, b);
  }
  return (k.hazardSpots = [...box.values()].map(({ lo, hi, sz }) => ({
    x: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2, z: (lo[2] + hi[2]) / 2, w: hi[0] - lo[0], h: hi[1] - lo[1], d: hi[2] - lo[2], sz,
  })));
}
/**
 * The wheels of a car the physics doesn't drive wheel by wheel (traffic, parked wrecks, mission cars): before each
 * render, they roll by how far the car went along its nose since the last one, and the fronts steer to the curve it's
 * on (the yaw it turned per metre, through the wheelbase). A jump of more than 8 m (a recycled car) just resets.
 */
function autoWheels(root, wheels, state, setWheels, s) {
  let px = null, pz = 0, ph = 0, steer = 0;
  const base = wheels.updateMatrixWorld.bind(wheels), wb = 2 * s.wheelZ;
  wheels.updateMatrixWorld = (force) => {
    const e = root.matrixWorld.elements, x = e[12], z = e[14], fx = e[8], fz = e[10], h = Math.atan2(fx, fz);
    if (px !== null) {
      const dx = x - px, dz = z - pz, l = Math.hypot(fx, fz) || 1;
      if (Math.abs(dx) + Math.abs(dz) < 8) {
        const ds = (dx * fx + dz * fz) / l;
        let dh = h - ph;
        dh -= Math.round(dh / (2 * Math.PI)) * 2 * Math.PI;
        if (Math.abs(ds) > 0.02) steer += (Math.max(-0.5, Math.min(0.5, Math.atan((dh / ds) * wb))) - steer) * 0.35;
        else if (Math.abs(ds) < 1e-4) steer *= 0.98;
        if (Math.abs(ds) > 1e-5 || Math.abs(steer - state.steer) > 1e-3) {
          const a = state.f + ds / s.wheelR;
          setWheels(steer, a % (Math.PI * 2), a % (Math.PI * 2));
        }
      }
    }
    px = x; pz = z; ph = h;
    base(force);
  };
}

// --- parked cars ---------------------------------------------------------------------------------------------------------------
/**
 * A parked car of `kind` as one geometry for street-parking.js's batches (car space, white paint): body, opaque dark
 * glass, parts and all four wheels, with `paint` (1 = take the batch colour), `pbr` (roughness, metalness, clearcoat)
 * and `lamp` (headlights; the indicators as hazards) per vertex. `lod`: the cut-down one for down the street.
 */
export function hqParkedGeometry(kind, lod = false) {
  const k = kitFor(kind, lod ? 'lod' : 'parked'), s = k.spec, parts = [];
  const tag = (g, color, pbr, paint) => {
    const c = g.clone(), n = c.getAttribute('position').count, col = new THREE.Color(color);
    for (const a of ['color', 'pbr', 'lamp']) c.deleteAttribute(a);
    const ca = new Float32Array(n * 3), pa = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { ca[i * 3] = col.r; ca[i * 3 + 1] = col.g; ca[i * 3 + 2] = col.b; pa[i * 3] = pbr[0]; pa[i * 3 + 1] = pbr[1]; pa[i * 3 + 2] = pbr[2]; }
    c.setAttribute('color', new THREE.BufferAttribute(ca, 3));
    c.setAttribute('pbr', new THREE.BufferAttribute(pa, 3));
    c.setAttribute('lamp', new THREE.BufferAttribute(new Float32Array(n), 1));
    c.setAttribute('paint', new THREE.BufferAttribute(new Float32Array(n).fill(paint), 1));
    return c;
  };
  for (const [key, g] of k.paint) parts.push(key === 'body' ? tag(g, '#ffffff', [0.4, 0.5, 1], 1) : tag(g, key, [0.32, 0.02, 1], 0));
  for (const g of k.glass.values()) parts.push(tag(g, '#1c2228', [0.04, 0, 1], 0));
  const withPaint = (g) => {
    const c = g.clone(), lamp = c.getAttribute('lamp').array;
    for (let i = 0; i < lamp.length; i++) lamp[i] = lamp[i] === TAG.head ? TAG.head : lamp[i] === TAG.ind ? TAG.amber : 0; // (headlights flash, indicators are the hazards)
    c.setAttribute('paint', new THREE.BufferAttribute(new Float32Array(c.getAttribute('position').count), 1));
    return c;
  };
  parts.push(withPaint(k.parts));
  for (const w of wheelSpots(s)) {
    _m4.compose(_p.set(w.x, s.wheelR, w.z), _q.setFromEuler(_e.set(0, w.flip ? Math.PI : 0, 0, 'YXZ')), _one);
    parts.push(withPaint(k.wheel).applyMatrix4(_m4));
  }
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

/**
 * A parked car's geometry made small for the batches (street-parking.js keeps a copy of each kind in every 400 m
 * square's BatchedMesh, ~50 of them): shared vertices welded (indexed), normals as bytes, colour / pbr / paint as
 * normalised bytes, the lamp tag as a byte — ~23 bytes a vertex against 56, and about a third of the vertices.
 */
export function packParked(geo) {
  const g = mergeVertices(geo, 1e-4);
  geo.dispose();
  const pack = (name, Type, scale, normalized) => {
    const a = g.getAttribute(name);
    if (!a) return;
    const out = new Type(a.count * a.itemSize), lo = Type === Int8Array ? -127 : 0, hi = Type === Int8Array ? 127 : 255;
    for (let i = 0; i < out.length; i++) out[i] = Math.max(lo, Math.min(hi, Math.round(a.array[i] * scale)));
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize, normalized));
  };
  pack('normal', Int8Array, 127, true);
  pack('color', Uint8Array, 255, true);
  pack('pbr', Uint8Array, 255, true);
  pack('paint', Uint8Array, 255, true);
  pack('lamp', Uint8Array, 1, false);
  return g;
}

// --- the reflections' sky ----------------------------------------------------------------------------------------------------
let pmrem = null, envScene = null, envSky = null, envCity = null, envGlow = null, envRT = null, envKey = null, envClock = 0;
const _hz = new THREE.Color(), _zn = new THREE.Color(), _gd = new THREE.Color(), _c = new THREE.Color();
/**
 * The cars' reflections: a small scene (a sky dome in the time of day's own horizon and zenith colours, the ground,
 * a ring of city blocks round the horizon, a band of warm street light after dark) baked into a PMREM env map,
 * and re-baked when the sky changes. Call once with the renderer, before the first car is built.
 */
export function initVehicleEnv(renderer) {
  pmrem = new THREE.PMREMGenerator(renderer);
  envScene = new THREE.Scene();
  const sky = new THREE.SphereGeometry(60, 48, 24);
  sky.setAttribute('color', new THREE.BufferAttribute(new Float32Array(sky.getAttribute('position').count * 3), 3));
  envSky = new THREE.Mesh(sky, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false, fog: false }));
  envScene.add(envSky);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const blocks = [];
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2 + rnd() * 0.08, r = 30 + rnd() * 14, h = 4 + rnd() * rnd() * 30, w = 5 + rnd() * 6;
    blocks.push(new THREE.BoxGeometry(w, h, w).translate(0, h / 2 - 1.6, 0).rotateY(-a).translate(Math.sin(a) * r, 0, Math.cos(a) * r));
  }
  envCity = new THREE.Mesh(mergeGeometries(blocks), new THREE.MeshBasicMaterial({ color: '#555', fog: false }));
  envScene.add(envCity);
  envGlow = new THREE.Mesh(new THREE.CylinderGeometry(26, 26, 2.4, 48, 1, true).translate(0, -0.3, 0), new THREE.MeshBasicMaterial({ color: '#000', side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  envScene.add(envGlow);
  bakeEnv(_hz.set('#e4dcef'), _zn.set('#a9b0e6'), _gd.set('#58587a'), 0);
}
// The sky in the reflections is brighter than the one on screen (a real sky outshines the paint lit by it), so the
// clearcoat's few per cent of it still reads, and the street and the blocks below the skyline stay dark: that's what
// draws the bright-over-dark horizon line along a car's flanks.
const SKY_GAIN = 2.1, GROUND_GAIN = 0.55;
function bakeEnv(horizon, zenith, ground, night) {
  const pos = envSky.geometry.getAttribute('position'), col = envSky.geometry.getAttribute('color');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 60;
    if (y >= 0) { const t = Math.min(1, y * 2.2); _c.copy(horizon).lerp(zenith, t * t * (3 - 2 * t)).multiplyScalar(SKY_GAIN * (1 - 0.25 * t)); }
    else _c.copy(horizon).multiplyScalar(0.35).lerp(ground, Math.min(1, -y * 8)).multiplyScalar(GROUND_GAIN);
    col.setXYZ(i, _c.r, _c.g, _c.b);
  }
  col.needsUpdate = true;
  envCity.material.color.copy(horizon).multiplyScalar(0.3).lerp(ground, 0.4);
  envGlow.material.color.setRGB(1.0, 0.72, 0.42).multiplyScalar(0.9 * night);
  const rt = pmrem.fromScene(envScene, 0.015, 0.1, 200, { size: 128 });
  ENV = rt.texture;
  useEnv(ENV);
  envRT?.dispose();
  envRT = rt;
}
function useEnv(tex) {
  for (const m of ENV_MATS) {
    if (!m.envMap) m.needsUpdate = true;
    m.envMap = tex;
  }
}
let studio = null;
/**
 * Run `fn` (a car portrait for the selection cards: car-select.js) with every car reflecting a fixed noon sky, so the
 * cards look the same at any time of day; the live sky's reflections come back after.
 */
export function withStudioEnv(fn) {
  if (!pmrem) return fn();
  if (!studio) {
    const live = ENV, liveRT = envRT;
    envRT = null; // (keep the live one: bakeEnv disposes the one before it)
    bakeEnv(new THREE.Color('#e4dcef'), new THREE.Color('#a9b0e6'), new THREE.Color('#58587a').multiplyScalar(0.45), 0);
    studio = ENV;
    ENV = live;
    envRT = liveRT;
  }
  useEnv(studio);
  try { return fn(); } finally { useEnv(ENV); }
}
/**
 * Once a frame: re-bake the reflections when the sky's colours have moved (dawn, dusk, a time-lapse), at most every
 * 0.3 s. `sky`: the sky dome (its horizon / zenith uniforms, drawn as display colours), `hemi`: the hemisphere light.
 */
export function updateVehicleEnv(sky, hemi, night, dt) {
  if (!pmrem) return;
  envClock += dt;
  const u = sky?.material?.uniforms;
  if (!u?.horizon) return;
  _hz.copy(u.horizon.value);
  _zn.copy(u.zenith.value);
  _gd.copy(hemi.groundColor).multiplyScalar(0.32 * Math.min(1.4, hemi.intensity));
  const key = [_hz.r, _hz.g, _hz.b, _zn.r, _zn.g, _zn.b, _gd.r, _gd.g, _gd.b, night];
  if (envKey && envClock < 0.3) return;
  if (envKey && key.every((v, i) => Math.abs(v - envKey[i]) < 0.006)) return;
  envKey = key;
  envClock = 0;
  bakeEnv(_hz, _zn, _gd, night);
}
