// navy-pier.js — Navy Pier rebuilt from reference photos: its ground works (the timber boardwalks along the South and
// North Docks, the new lake crescent round the east end, railings, lamps and benches), the Centennial Wheel and its
// plaza, the carousel, the terrace on the plinth roof (the louvered wave wall and the grand stair), the east plaza with its anchor and flags, the gateway fountain plaza on
// the city side, and the people who fill them: designed walk lines and linger spots for the sidewalk crowd
// (sidewalk-crowd.js). The buildings are navy-pier-buildings.js and navy-pier-east.js (signature.js). No brand names.
import * as THREE from 'three';
import { C, S, TERRACE, GEO, place, atlas, fill, label, glassGrad, archWindow, south, north, west, east, rectPts, circleRing, rectRing, Dress, wall } from './navy-pier-kit.js';
import { PALETTE, toon, getGradientMap } from './materials.js';
import { treeAt, treeRng } from './trees.js';
import { groundAt } from './terrain.js';
import { buildFountainWater } from './fountain-water.js';
import { NAVY_PIER_WEST } from './navy-pier-buildings.js';
import { NAVY_PIER_EAST } from './navy-pier-east.js';

export const NAVY_PIER = new Map([...NAVY_PIER_WEST, ...NAVY_PIER_EAST]);

// --- the pier's shore lines and street centre lines (from the bake's block 475 and the lake shore) ------------------------
const SHORE_S = [[1360, -585.2], [1384.8, -585.5], [1429.1, -586.5], [1444.8, -586.8], [1463.4, -587.2], [1501, -588.0], [1513.1, -588.2], [1606.5, -590.2], [1812.9, -594.6], [1895.5, -596.4], [1977.6, -598.1], [2090.8, -599.8], [2104.1, -599.9]];
const SHORE_N = [[1366, -719.4], [1369.5, -719.5], [1665.9, -725.7], [1743.8, -727.2], [1779.5, -728.1], [2101.6, -734.9]];
const DOCK_C = [[1360, -596], [1497, -599], [1559, -600], [1779, -604], [2075, -610]];
const GRAND_C = [[1361, -710], [1483, -712], [1512, -713], [1557, -714], [1756, -719], [1776, -719], [2038, -725], [2073, -725], [2114, -726]];
const LOOP_C = [[2145, -637.7], [2200, -638.4], [2240, -639], [2251, -643], [2259, -649], [2266, -657], [2271, -668], [2272, -679], [2270, -691], [2266, -700], [2258, -708], [2248, -713], [2237, -716], [2190, -715.4], [2123, -714]];
const CRESCENT_OUT = [[2129.0, -719.7], [2200, -722.4], [2296.5, -723.8], [2298.2, -702], [2298.2, -652], [2295.6, -635.7], [2280, -634.1], [2240, -632.5], [2200, -631.2], [2145, -630.9]];
// the pier block as a raised platform: the whole block inside its perimeter roads (N Streeter, E Grand, the loop road
// and Dock Street), levelled at 0 m by terrain.js; the perimeter roads keep their own grade, easing up from each kerb
// over 3 m (the wavy stair on the Dock Street side climbs that bank)
const PIER_ZONE = [
  [1355.2, -595.5], [1366.6, -595.8], [1497, -598.6], [1559.4, -600.4], [1778.7, -604], [2075.3, -609.6],
  [2102.5, -632.6], [2115.9, -633], [2127.1, -636.8], [2240.1, -639], [2251, -643.2], [2258.9, -648.9], [2266.3, -657], [2270.7, -667.6], [2271.8, -678.8], [2270.1, -690.5], [2265.7, -700.2], [2257.6, -707.9], [2247.8, -713.1], [2236.9, -715.6], [2122.7, -713.6], [2113.9, -725.9],
  [2084.3, -725.4], [2073.3, -725.2], [2067.1, -725.1], [2037.5, -724.6], [1776.4, -718.6], [1755.7, -718.5], [1557.4, -714.1], [1549.1, -713.8], [1511.6, -712.8], [1482.6, -712.3], [1375.3, -710], [1361.2, -709.6], [1344.2, -708.4], [1355.2, -709.0],
];
const PIER_Y = 0; // the raised platform's ground level (m)
const DOCK_KERB = [[1366.6, -595.8], [1497, -598.6], [1559.4, -600.4], [1778.7, -604]]; // Dock Street's north kerb line
/** z of a west→east polyline at x. */
function zAt(pts, x) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [x0, z0] = pts[i - 1], [x1, z1] = pts[i]; return z0 + ((z1 - z0) * (x - x0)) / (x1 - x0); }
  return pts[pts.length - 1][1];
}
const sampleX = (x0, x1, step, f) => { const out = []; for (let x = x0; x < x1; x += step) out.push(f(x)); out.push(f(x1)); return out; };
function offsetLine(pts, d) { // left of travel (−dz, dx) by d
  const L = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let nx = -(b[1] - a[1]), nz = b[0] - a[0]; const l = Math.hypot(nx, nz) || 1;
    L.push([pts[i][0] + (nx / l) * d, pts[i][1] + (nz / l) * d]);
  }
  return L;
}
const area2 = (r) => r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
/** The South Dock boardwalk: between Dock Street's south kerb and the lake, bulging south round the shore café and the
 *  three lake pavilions that stand across it. */
// The deck's road edge follows the base city slab's kerb along Dock Street (the bake's block ring, read in prepNavyPier
// before the pier is built), held DECK_BEHIND_KERB behind its edge so the slab's kerb face and pale concrete cap (the
// city's 0.02–0.34 m ribbon on the slab, city.js buildStreetDetails) show the whole way; past the road's east end
// (x ≈ 2075) it eases back to the old centre-line offset where the deck meets the loop road and the crescent.
const DECK_BEHIND_KERB = 0.38; // kerb cap 0.34 m + 0.04 m of slab
let dockKerbS = null; // [[x, z]…] west→east, the slab's south kerb along Dock Street (set by prepNavyPier)
const southIn = (x) => {
  const edge = (dockKerbS ? zAt(dockKerbS, x) : zAt(DOCK_C, x) + 3.5) + DECK_BEHIND_KERB;
  const old = zAt(DOCK_C, x) + 3.65;
  if (x <= 2076) return edge;
  return edge + (old - edge) * Math.min(1, (x - 2076) / 18);
};
const southBase = (x) => zAt(SHORE_S, x) + 1.75;
const SOUTH_BULGES = [
  { x0: 1421, x1: 1453, z: -583.7 }, // the shore café (kiosk 427537798)
  { x0: 1810, x1: 1831, z: -591.4 }, // lake pavilion 741948232
  { x0: 1892, x1: 1913, z: -593.2 }, // lake pavilion 741948230
  { x0: 1974, x1: 1996, z: -594.95 }, // lake pavilion 741948225
];
function southBulge(x) {
  let d = 0;
  for (const b of SOUTH_BULGES) {
    if (x <= b.x0 || x >= b.x1) continue;
    const t = Math.min(1, Math.min(x - b.x0, b.x1 - x) / 4), w = t * t * (3 - 2 * t);
    const need = b.z - southBase(x);
    if (need > 0) d = Math.max(d, need * w);
  }
  return d;
}
const southOut = (x) => southBase(x) + southBulge(x);
const southDeckMid = (x) => { const o = southOut(x); return southBulge(x) > 0.05 ? o - 0.9 : (southIn(x) + o) / 2; };
/** The North Dock boardwalk: between Grand Avenue's north kerb and the lake. */
const northIn = (x) => zAt(GRAND_C, x) - 5.15, northOut = (x) => zAt(SHORE_N, x) - 1.55, northDeckMid = (x) => (northIn(x) + northOut(x)) / 2;
/** The lake crescent off the loop road at the east end: inside edge = the loop's outer kerb, outside = the shore. */
const crescentRing = () => [...offsetLine(LOOP_C, 3.72), [2126.0, -718.9], ...CRESCENT_OUT, [2145, -630.9]].map((p) => [p[0], p[1]]);

// --- before anything is built: clear the generic OSM parks, gardens, basins and plazas where the pier is designed ----
export function prepNavyPier(map) {
  const cx = (o) => o.reduce((s, p) => s + p[0], 0) / o.length, cz = (o) => o.reduce((s, p) => s + p[1], 0) / o.length;
  const inBox = (x, z, a, b, c, d) => x > a && x < b && z > c && z < d;
  const clipSouth = (ring, zCut) => { // the part of a ring with z >= zCut
    const out = [];
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i + 1) % ring.length], ip = p[1] >= zCut, iq = q[1] >= zCut;
      if (ip) out.push(p);
      if (ip !== iq) { const t = (zCut - p[1]) / (q[1] - p[1]); out.push([p[0] + (q[0] - p[0]) * t, zCut]); }
    }
    return out;
  };
  // parks: the lawn on the stage side (453), the gateway lawn (452); the big lakefront park (572) is cut back to the
  // south of the gateway plaza so its southern gardens stay
  const keepParks = [];
  for (const p of map.parks ?? []) {
    const x = cx(p.outer), z = cz(p.outer), xs = p.outer.map((q) => q[0]), zs = p.outer.map((q) => q[1]);
    if (inBox(x, z, 1345, 2310, -752, -580)) continue; // (all on the pier itself, rebuilt below)
    if (inBox(x, z, 1262, 1342, -698, -640)) continue;
    if (Math.min(...xs) > 1255 && Math.max(...xs) < 1345 && Math.min(...zs) < -640 && Math.max(...zs) > -700 && p.outer.length > 60) {
      const cut = clipSouth(p.outer, -636); // (Polk Bros Park: keep its south part)
      if (cut.length >= 3 && Math.abs(area2(cut)) > 120) keepParks.push({ ...p, outer: cut, holes: [] });
      continue;
    }
    keepParks.push(p);
  }
  map.parks = keepParks;
  map.gardens = (map.gardens ?? []).filter((p) => { const x = cx(p.outer), z = cz(p.outer); return !(inBox(x, z, 1345, 2310, -752, -580) || inBox(x, z, 1262, 1342, -698, -640)); });
  map.plazas = (map.plazas ?? []).filter((p) => { const x = cx(p.outer), z = cz(p.outer); return !inBox(x, z, 1345, 2310, -752, -580) && !inBox(x, z, 1262, 1342, -698, -640); });
  map.basins = (map.basins ?? []).filter((p) => { const x = cx(p.outer), z = cz(p.outer); return !inBox(x, z, 1280, 1322, -675, -640); });
  // the OSM extract supplies collider rings drawn round the OLD footprints (one merged ring for the pier-head blocks,
  // one for the Headhouse and Crystal Gardens, the old kiosks and lake pavilions); drop every ring inside the rebuilt
  // pier: each pier building adds a collider that follows its own footprint as built (navy-pier-*.js)
  const cb = map.colliders?.buildings;
  if (cb) map.colliders.buildings = cb.filter((r) => {
    const x0 = Math.min(...r.map((p) => p[0])), x1 = Math.max(...r.map((p) => p[0])), z0 = Math.min(...r.map((p) => p[1])), z1 = Math.max(...r.map((p) => p[1]));
    return !(x0 > 1350 && x1 < 2302 && z0 > -736 && z1 < -584);
  });
  // the raised platform: pier block levelled at PIER_Y inside its perimeter roads; each road is 'soft' so its own grade
  // stays and the ground eases up to the platform over 3 m from its kerb
  const soft = [];
  for (const e of map.edges ?? []) {
    if (!e?.pts || e.pts.length < 2 || (e.w ?? 0) < 7 || e.cls === 'service') continue;
    if (!e.pts.some(([x, z]) => x > 1340 && x < 2305 && z > -740 && z < -585)) continue;
    soft.push({ pts: e.pts.map(([x, z]) => [x, z]), half: e.w / 2 });
  }
  map.flats = [...(map.flats ?? []).filter((f) => f.name !== 'Navy Pier'), { name: 'Navy Pier', outer: PIER_ZONE, y: PIER_Y, blend: 3, soft }];
  // the slab's south kerb along Dock Street: the block ring's points beside the road's south edge (block 475 is north of
  // the road; the mainland block's ring runs along the south kerb and turns north at the loop road's west corner)
  dockKerbS = null;
  let best = [];
  for (const blk of map.blocks ?? []) for (const ring of [blk.outer, ...(blk.holes ?? [])]) {
    const pts = (ring ?? []).filter(([x, z]) => x > 1358 && x < 2078 && Math.abs(z - (zAt(DOCK_C, x) + 3.5)) < 0.9);
    if (pts.length > best.length) best = pts;
  }
  if (best.length > 3) {
    best.sort((a, b) => a[0] - b[0]);
    const line = [];
    for (const [x, z] of best) if (!line.length || x - line[line.length - 1][0] > 0.2) line.push([x, z]);
    if (line[line.length - 1][0] - line[0][0] > 600) dockKerbS = line; // (a full-frontage line; else the road line is used)
  }
  map.navyPier = {
    gateway: { x0: 1264, x1: 1338, z0: -696, z1: -641, fx: 1300.5, fz: -657.5, r: 10.4, ring: 13.8 },
    pier: { x0: 1352, x1: 2299.6, z0: -735, z1: -585 },
  };
  return map.navyPier;
}

// --- shared small props -----------------------------------------------------------------------------------------------------
const steel = '#dfe4ea', iron = '#2e3640', wood = '#a67c54', woodD = '#7c5a3d', navy = '#22395c', gold = '#e2b24a';
function bench(B, x, z, rot, y = S) { // a slatted bench, its seat facing +z in its own frame
  const cs = Math.cos(rot), sn = Math.sin(rot), P = (a, b) => [x + a * cs + b * sn, z - a * sn + b * cs];
  for (const a of [-0.75, 0.75]) { const [px, pz] = P(a, 0); B.obox(px, y + 0.22, pz, 0.1, 0.44, 0.52, rot, iron); }
  for (let k = 0; k < 3; k++) { const [px, pz] = P(0, -0.16 + k * 0.16); B.obox(px, y + 0.47, pz, 1.75, 0.06, 0.13, rot, wood); }
  for (let k = 0; k < 2; k++) { const [px, pz] = P(0, -0.27); B.obox(px, y + 0.68 + k * 0.16, pz, 1.75, 0.12, 0.06, rot, woodD); }
}
function lamp(B, x, z, y = S, h = 4.4) {
  B.box(x - 0.09, y, z - 0.09, x + 0.09, y + h, z + 0.09, iron);
  B.box(x - 0.2, y, z - 0.2, x + 0.2, y + 0.32, z + 0.2, iron);
  B.geometry(GEO.ico, place(x, y + h + 0.26, z, 0.34, 0.38, 0.34), PALETTE.lampHead ?? '#ffe6b0', { lit: true, cast: false });
  B.box(x - 0.24, y + h + 0.56, z - 0.24, x + 0.24, y + h + 0.64, z + 0.24, iron, { cast: false });
}
function railing(B, world, pts, y = S, h = 1.12, col = '#e8e2d4') {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.5) continue;
    const n = Math.max(1, Math.round(L / 3.2));
    for (let k = 0; k <= n; k++) { const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t; if (k === n && i + 2 < pts.length) continue; B.box(x - 0.06, y, z - 0.06, x + 0.06, y + h, z + 0.06, col, { cast: false }); }
    B.beam(ax, y + h, az, bx, y + h, bz, 0.11, col, { cast: false });
    B.beam(ax, y + h * 0.55, az, bx, y + h * 0.55, bz, 0.06, col, { cast: false });
  }
}
// A flag on a straight flagpole: the Stars and Stripes or the Chicago flag, drawn the way the Art Institute's flags are
// (landmarks.js artFlag): flat quads on both faces, the same colours and layouts, hung from the top of the pole and
// flying south. kind: 'usa' | 'chicago'.
function flag(B, x, z, kind, y = S, h = 8.2) {
  B.box(x - 0.07, y, z - 0.07, x + 0.07, y + h, z + 0.07, steel, { cast: false });
  B.geometry(GEO.ico, place(x, y + h + 0.12, z, 0.14, 0.14, 0.14), gold, { cast: false });
  const H = 2.3, L = 3.8, y1 = y + h - 0.25, y0 = y1 - H; // (hoist height, fly length)
  const quad = (u0, u1, v0, v1, color, k) => { // u up the hoist, v along the fly (out from the pole)
    for (const side of [1, -1]) {
      const ox = side * (0.02 + k * 0.006);
      const pt = (u, v) => [x + ox, y0 + H * u, z + L * v];
      B.face(pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1), [side, 0, 0], color, { cast: false });
    }
  };
  if (kind === 'usa') {
    quad(0, 1, 0, 1, '#f4f2ec', 0);
    for (let i = 0; i < 7; i += 2) quad(i / 7, (i + 1) / 7, 0, 1, '#c8323c', 1); // stripes across the hoist
    quad(3 / 7, 1, 0, 0.4, '#2a3f8f', 2); // canton: the top of the hoist, against the pole
    for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) quad(0.5 + i * 0.24, 0.58 + i * 0.24, 0.06 + j * 0.11, 0.1 + j * 0.11, '#f4f2ec', 3);
  } else {
    quad(0, 1, 0, 1, '#f7f7f4', 0);
    for (const u of [1 / 6, 2 / 3]) quad(u, u + 1 / 6, 0, 1, '#7fc4e8', 1); // two blue bars along the fly
    for (let i = 0; i < 4; i++) { // four red stars in the middle band
      const v = 0.3 + i * 0.13;
      quad(0.44, 0.56, v - 0.04, v + 0.04, '#d8343a', 2);
    }
  }
}
/** Merge geometries into one: positions and normals (the wheel's steel and the carousel's poles). */
function mergeGeos(list) {
  const geos = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3);
  let o = 0;
  for (const g of geos) {
    const cnt = g.attributes.position.count;
    if (!g.attributes.normal) g.computeVertexNormals();
    pos.set(g.attributes.position.array, o * 3); nrm.set(g.attributes.normal.array, o * 3);
    o += cnt;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return out;
}

// ===========================================================================================================================
// The Centennial Wheel (landmarks.js BUILDERS.wheel → buildPierWheel): a white steel wheel of 42 navy gondolas on six
// white legs, its boarding platform under a white canopy, ticket kiosk, queue rails, turf panels and a funnel-cake cart.
// ===========================================================================================================================
export function buildPierWheel(ctx, lm) {
  const { B, world } = ctx, x = lm.x, z = lm.z, y0 = S, white = '#f3f5f9', R = 28.2, HUB = y0 + 0.4 + 31.2;
  const mark = B.mark(); // (everything below is lifted onto the terrace)
  // --- boarding platform, steps and its canopy ---
  B.box(x - 6.5, y0, z - 9, x + 6.5, y0 + 0.35, z + 9, '#cfc2aa', { surface: 'paving' });
  B.box(x - 6.68, y0 + 0.3, z - 9.18, x + 6.68, y0 + 0.42, z + 9.18, white);
  for (const s of [-1, 1]) B.box(x - 4.2, y0, z + s * 9, x + 4.2, y0 + 0.18, z + s * 9.7, '#d8ccb6');
  world.addBox(x - 6.5, z - 9, x + 6.5, z + 9);
  for (const px of [-6.0, -2.0, 2.0, 6.0]) for (const pz of [-8.6, -3.0, 3.0, 8.6]) if (!(px === 2.0 && Math.abs(pz) === 3.0)) B.box(x + px - 0.09, y0 + 0.42, z + pz - 0.09, x + px + 0.09, y0 + 5.15, z + pz + 0.09, white);
  for (const s of [-1, 1]) B.mbox(new THREE.Matrix4().makeRotationZ(s * -0.135).setPosition(x + s * 3.3, y0 + 5.52, z), 6.85, 0.15, 17.9, white);
  B.box(x - 0.18, y0 + 5.86, z - 9.0, x + 0.18, y0 + 6.0, z + 9.0, white, { cast: false });
  for (const s of [-1, 1]) B.box(x + s * 6.55, y0 + 4.92, z - 8.95, x + s * 6.74, y0 + 5.22, z + 8.95, navy, { cast: false });
  for (let k = -7; k <= 7; k++) B.box(x - 0.1, y0 + 5.22, z + k * 1.15 - 0.1, x + 0.1, y0 + 5.3, z + k * 1.15 + 0.1, '#ffe3a6', { cast: false, lit: '#ffdf9e' });
  for (const s of [-1, 1]) { // the platform's low side rails, open at the middle of each side
    for (const [a, b] of [[-8.8, -1.8], [1.8, 8.8]]) { B.box(x + s * 6.35 - 0.04, y0 + 1.42, z + a, x + s * 6.35 + 0.04, y0 + 1.48, z + b, white, { cast: false }); for (let k = 0; k <= 4; k++) B.box(x + s * 6.35 - 0.04, y0 + 0.42, z + a + ((b - a) * k) / 4 - 0.04, x + s * 6.35 + 0.04, y0 + 1.42, z + a + ((b - a) * k) / 4 + 0.04, white, { cast: false }); } }
  // --- the white A-frame legs either side of the wheel, with ties and back rakes ---
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      B.beam(x + sx * 6.3, y0, z + sz * 14.6, x + sx * 3.3, HUB, z, 1.15, white);
      B.beam(x + sx * 11.2, y0 + 0.25, z + sz * 3.3, x + sx * 3.3, HUB - 0.6, z + sz * 1.3, 0.72, white);
      world.addCircle(x + sx * 6.3, z + sz * 14.6, 0.95);
      world.addCircle(x + sx * 11.2, z + sz * 3.3, 0.7);
      B.box(x + sx * 11.2 - 0.7, y0, z + sz * 3.3 - 0.7, x + sx * 11.2 + 0.7, y0 + 0.35, z + sz * 3.3 + 0.7, C.stone);
    }
    for (const y of [10.4, 19.4]) {
      const t = (y - y0) / (HUB - y0), xx = x + sx * (6.3 + (3.3 - 6.3) * t), hz = 14.6 * (1 - t);
      B.beam(xx, y, z - hz, xx, y, z + hz, 0.62, white);
    }
  }
  B.beam(x - 3.4, HUB, z, x + 3.4, HUB, z, 1.5, white);
  for (const s of [-1, 1]) { // hub medallions: steel rim, navy disc, gold boss
    B.geometry(GEO.cyl16, place(x + s * 3.15, HUB, z, 2.85, 0.34, 2.85, 0, 0, Math.PI / 2), white);
    B.geometry(GEO.cyl16, place(x + s * 3.36, HUB, z, 2.1, 0.16, 2.1, 0, 0, Math.PI / 2), navy, { cast: false });
    B.geometry(GEO.cyl16, place(x + s * 3.47, HUB, z, 1.15, 0.1, 1.15, 0, 0, Math.PI / 2), gold, { cast: false });
  }
  // --- the turning wheel: twin rims, inner rings, 21 pairs of spokes, hub, and 42 navy gondolas hanging level ---
  const group = new THREE.Group(); group.name = 'pier-wheel'; group.position.set(x, HUB + groundAt(x, z) + TERRACE, z); // (the static steel is draped by groundAt; the turning parts must sit at the same height)
  const matW = toon(white), rotor = new THREE.Group();
  const parts = [];
  for (const sx of [-1, 1]) {
    parts.push(new THREE.TorusGeometry(R, 0.44, 6, 80).rotateY(Math.PI / 2).translate(sx * 2.0, 0, 0));
    parts.push(new THREE.TorusGeometry(R - 1.1, 0.16, 5, 70).rotateY(Math.PI / 2).translate(sx * 2.0, 0, 0));
  }
  for (let i = 0; i < 21; i++) { const a = (i / 21) * Math.PI * 2; for (const sx of [-1, 1]) parts.push(new THREE.CylinderGeometry(0.11, 0.11, R - 1.0, 4).translate(0, (R - 1.0) / 2 + 0.7, 0).rotateX(a).translate(sx * 1.2, 0, 0)); }
  parts.push(new THREE.CylinderGeometry(1.45, 1.45, 4.8, 14).rotateZ(Math.PI / 2));
  rotor.add(new THREE.Mesh(mergeGeos(parts), matW));
  for (const m of rotor.children) m.castShadow = true;
  group.add(rotor);
  const N = 42, hull = mergeGeos([new THREE.BoxGeometry(2.2, 1.9, 2.7).translate(0, -1.65, 0)]);
  const band = mergeGeos([new THREE.BoxGeometry(2.27, 0.72, 2.77).translate(0, -1.28, 0)]);
  const top = mergeGeos([new THREE.BoxGeometry(2.42, 0.2, 2.92).translate(0, -0.62, 0), new THREE.BoxGeometry(0.16, 0.86, 0.16).translate(0, -0.12, 0)]);
  const gHull = new THREE.InstancedMesh(hull, toon('#243d63'), N), gBand = new THREE.InstancedMesh(band, toon('#9cc6dd'), N), gTop = new THREE.InstancedMesh(top, toon(white), N);
  for (const m of [gHull, gBand, gTop]) { m.frustumCulled = false; m.castShadow = true; group.add(m); }
  const M = new THREE.Matrix4();
  let angle = 0.35;
  const update = (dt) => {
    angle += dt * 0.052;
    rotor.rotation.x = angle;
    for (let i = 0; i < N; i++) { const a = angle + (i / N) * Math.PI * 2; M.makeTranslation(0, Math.cos(a) * (R + 0.5), Math.sin(a) * (R + 0.5)); gHull.setMatrixAt(i, M); gBand.setMatrixAt(i, M); gTop.setMatrixAt(i, M); }
    gHull.instanceMatrix.needsUpdate = gBand.instanceMatrix.needsUpdate = gTop.instanceMatrix.needsUpdate = true;
  };
  update(0);
  ctx.dynamic.push(group); (ctx.animated ??= []).push({ update });

  // --- ticket kiosk east of the platform, with its painted sign and lit counter ---
  const kx0 = x + 11.8, kx1 = x + 16.8, kz0 = z - 3.6, kz1 = z + 1.6;
  B.box(kx0, y0, kz0, kx1, 3.2, kz1, C.cream); B.box(kx0 - 0.12, y0, kz0 - 0.12, kx1 + 0.12, y0 + 1.0, kz1 + 0.12, C.stone);
  B.roof(rectRing(kx0 - 0.35, kz0 - 0.35, kx1 + 0.35, kz1 + 0.35), 3.2, 1.45, navy);
  B.box(kx0 - 0.16, 1.05, kz0 + 1.0, kx0 + 0.06, 2.15, kz1 - 1.0, '#39525f', { cast: false, lit: '#ffd38c' });
  const dress = new Dress({
    name: 'wheel-tickets', W: 512, H: 128, glow: 0.5, bg: navy,
    regions: atlas(512, 128, [['s', 4.4, 0.92, 2.2, 24]]),
    paint: { s(g, emit) { if (emit) { label(g, 'TICKETS', 2.2, 2.66, 0.6, '#ffe9b8', { spacing: 0.16 }); return; } fill(g, navy, 0, 2.2, 4.4, 0.92); fill(g, gold, 0, 2.2, 4.4, 0.05); fill(g, gold, 0, 3.07, 4.4, 0.05); label(g, 'TICKETS', 2.2, 2.67, 0.58, C.cream, { spacing: 0.16 }); } },
  });
  B.box(kx0 - 0.14, 2.2, kz0 + 0.6, kx0 + 0.02, 3.12, kz1 - 0.6, navy);
  const Fk = west(kx0 - 0.14, kz0 + 0.6, kz1 - 0.6, kx0 + 1), Wk = wall(B, Fk, dress);
  Wk.skin('s', (t, y) => [t * (4.4 / 4.0), y - 2.2], rectPts(2.0, 4.0, 2.2, 3.12), [], -0.06, 0.03, navy);
  world.addBox(kx0, kz0, kx1, kz1);
  for (let i = 1; i < dress.pos.length; i += 3) dress.pos[i] += TERRACE;
  ctx.dynamic.push(dress.build());
  // --- queue rails between the platform and the ticket window ---
  for (const qz of [-3.3, -1.5, 0.3]) {
    const ax = x + 6.95, bx = x + 11.0;
    B.beam(ax, y0 + 0.94, z + qz, bx, y0 + 0.94, z + qz, 0.08, steel, { cast: false });
    for (const px of [ax, (ax + bx) / 2, bx]) B.box(px - 0.05, y0, z + qz - 0.05, px + 0.05, y0 + 0.95, z + qz + 0.05, steel, { cast: false });
  }
  // --- low white fence round the wheel, open east and west; two turf panels inside it ---
  for (const [a0, a1] of [[0.32, Math.PI - 0.32], [Math.PI + 0.32, Math.PI * 2 - 0.32]]) {
    const n = Math.round(((a1 - a0) * 19.6) / 2.4);
    for (let k = 0; k <= n; k++) { const a = a0 + ((a1 - a0) * k) / n, fx = x + Math.cos(a) * 19.6, fz = z + Math.sin(a) * 19.6; B.box(fx - 0.06, y0, fz - 0.06, fx + 0.06, y0 + 1.0, fz + 0.06, white, { cast: false }); if (k < n) { const b = a + (a1 - a0) / n; B.beam(fx, y0 + 0.92, fz, x + Math.cos(b) * 19.6, y0 + 0.92, z + Math.sin(b) * 19.6, 0.09, white, { cast: false }); B.beam(fx, y0 + 0.5, fz, x + Math.cos(b) * 19.6, y0 + 0.5, z + Math.sin(b) * 19.6, 0.05, white, { cast: false }); } }
  }
  for (const [tz0, tz1] of [[z - 16.6, z - 11.2], [z + 11.2, z + 16.6]]) {
    B.box(x - 8.2, y0, tz0, x + 6.2, y0 + 0.09, tz1, PALETTE.grass ?? '#6d9a55', { cast: false, surface: 'lawn' });
    B.box(x - 8.3, y0, tz0 - 0.1, x + 6.3, y0 + 0.13, tz0 + 0.02, C.stone, { cast: false }); B.box(x - 8.3, y0, tz1 - 0.02, x + 6.3, y0 + 0.13, tz1 + 0.1, C.stone, { cast: false });
  }
  // --- a funnel-cake cart under a yellow and red umbrella, west of the platform ---
  const cx = x - 13.0, cz = z + 7.4;
  B.box(cx - 0.8, y0 + 0.5, cz - 0.6, cx + 0.8, y0 + 1.5, cz + 0.6, '#f4efe2'); B.box(cx - 0.82, y0 + 1.1, cz - 0.62, cx + 0.82, y0 + 1.32, cz + 0.62, C.red, { cast: false });
  B.box(cx - 0.84, y0 + 1.46, cz - 0.64, cx + 0.84, y0 + 1.54, cz + 0.64, gold, { cast: false });
  for (const s of [-1, 1]) B.geometry(GEO.cyl16, place(cx + s * 0.82, y0 + 0.28, cz, 0.28, 0.12, 0.28, 0, 0, Math.PI / 2), iron, { cast: false });
  B.beam(cx, y0 + 1.5, cz, cx, y0 + 2.85, cz, 0.08, iron, { cast: false });
  B.geometry(GEO.cone12, place(cx, y0 + 2.95, cz, 2.0, 0.72, 2.0), gold);
  B.geometry(GEO.cyl16, place(cx, y0 + 2.56, cz, 2.0, 0.1, 2.0), C.red, { cast: false });
  B.geometry(GEO.ico, place(cx, y0 + 3.34, cz, 0.12, 0.12, 0.12), C.red, { cast: false });
  world.addCircle(cx, cz, 1.15);
  B.shiftSince(mark, TERRACE); // (the wheel, its kiosk and queue stand on the terrace)
}

// ===========================================================================================================================
// The timber boardwalks (South Dock, North Dock) and the lake crescent off the loop road at the east end.
// ===========================================================================================================================
function buildDecks({ B, surface, world, keepClear }) {
  const top = S + 0.06, deckCol = '#b38f66', deckSide = '#876746', paveCol = '#d3c8b4', paveSide = '#b3a892';
  const mk = (outer, col, side) => { B.extrude({ outer, holes: [] }, 0, top, col, side, { cast: false, surface: 'paving' }, { cast: false }); surface.addPolygon({ outer, holes: [] }, top); };
  // South Dock: between Dock Street's south kerb and the lake shore
  mk([...sampleX(1362, 2100, 3, (x) => [x, southIn(x)]), ...sampleX(1362, 2100, 3, (x) => [x, southOut(x)]).reverse()], deckCol, deckSide);
  // North Dock: between Grand Avenue's north kerb and the lake shore
  mk([...sampleX(1368, 2100, 12, (x) => [x, northIn(x)]), ...sampleX(1368, 2100, 12, (x) => [x, northOut(x)]).reverse()], '#b08c64', '#856544');
  // the east crescent: the new lake plaza round the loop road's east end
  const cres = crescentRing(); mk(cres, paveCol, paveSide);
  // edge boards and hand rails along the water
  const southEdge = sampleX(1362, 2100, 3, (x) => [x, southOut(x) - 0.28]);
  railing(B, world, southEdge, top, 1.08, '#ece6d8');
  const northEdge = sampleX(1368, 2100, 12, (x) => [x, northOut(x) + 0.28]);
  railing(B, world, northEdge, top, 1.08, '#ece6d8');
  railing(B, world, CRESCENT_OUT.map(([x, z]) => [x + (x > 2290 ? -0.4 : 0), z + (z > -700 ? 0.4 : -0.4)]), top, 1.05, '#ece6d8');
}

// ===========================================================================================================================
// The carousel on the terrace, south of the Crystal Gardens.
// ===========================================================================================================================
// --- the carousel horses: painted boards on the turning frame -------------------------------------------------------
// Seen from the terrace railing or the promenade below, never up close, the horses read best as painted cut-outs: a
// board HORSE_T thick on each brass pole, the pole running through the middle of the board (behind the painted body,
// clear above the saddle and below the belly), drawn with flat colours, one shade step and an ink line — the cel-shaded
// look of the rest of the city. Each silhouette is traced from its own paint's alpha mask and extruded, so the cut edge
// follows the horse exactly; it is wood-brown, so a board seen edge-on still reads as painted wood. One 2 × 2 atlas
// holds four coats (two horses of each); the atlas and the boards are made at build (a canvas is needed), and the
// atlas is let go once it is on the graphics card.
const HORSE_CELL = 512, HORSE_M = 2.4, HORSE_T = 0.3; // (atlas cell px, board side and thickness m)
const HORSE_INK = '#2a2531', HORSE_WOOD = '#8a6a4e'; // (painted outline and board cut-edge colours)
const HORSE_COATS = [
  { coat: '#f4efe2', shade: '#d2c4a8', light: '#fffdf7', mane: '#5c4a3c', blanket: '#b8383c', trim: '#efc364', leather: '#553a2b', hoof: '#3c332b' }, // grey-white
  { coat: '#a56b42', shade: '#7a4a2a', light: '#c48a5c', mane: '#34261e', blanket: '#22395c', trim: '#efc364', leather: '#3a2a21', hoof: '#2c2622' }, // bay
  { coat: '#343a44', shade: '#1e2229', light: '#565e6c', mane: '#e9dfc8', blanket: '#2f8086', trim: '#f1e6cc', leather: '#2a2420', hoof: '#23252a' }, // black
  { coat: '#dcb887', shade: '#b58c58', light: '#f2d8ae', mane: '#f5eedc', blanket: '#d99a35', trim: '#b8383c', leather: '#5a3c2a', hoof: '#4a3a2a' }, // palomino
];
/** One carousel horse in its own painted space: metres about the panel's centre, x toward the head (+x), y up. */
function paintHorse(g, v) {
  const LW = 0.045;
  const ink = (lw = LW) => { g.strokeStyle = HORSE_INK; g.lineWidth = lw; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke(); };
  /** A tapered limb, tail or mane lock through `pts` at widths `ws`: a Catmull-Rom centre line with rounded ink edge. */
  const ribbon = (pts, ws, fill) => {
    const n = pts.length, P = [], W = [], cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
    for (let i = 0; i < n - 1; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[i + 1], d = pts[Math.min(n - 1, i + 2)];
      const wa = ws[Math.max(0, i - 1)], wb = ws[i], wc = ws[i + 1], wd = ws[Math.min(n - 1, i + 2)];
      for (let s = 0; s < 8; s++) {
        const t = s / 8;
        P.push([cr(a[0], b[0], c[0], d[0], t), cr(a[1], b[1], c[1], d[1], t)]);
        W.push(Math.max(0.014, cr(wa, wb, wc, wd, t)));
      }
    }
    P.push(pts[n - 1]); W.push(Math.max(0.014, ws[n - 1]));
    const A = [], B = [];
    for (let i = 0; i < P.length; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, w = W[i] / 2;
      A.push([P[i][0] - (dy / l) * w, P[i][1] + (dx / l) * w]); B.push([P[i][0] + (dy / l) * w, P[i][1] - (dx / l) * w]);
    }
    g.beginPath(); g.moveTo(A[0][0], A[0][1]);
    for (let i = 1; i < A.length; i++) g.lineTo(A[i][0], A[i][1]);
    for (const p of B.reverse()) g.lineTo(p[0], p[1]);
    g.closePath(); g.fillStyle = fill; g.fill(); ink();
  };
  /** A dark hoof under the fetlock at (x, y), turned by `ang` (toe forward when positive). */
  const hoof = (x, y, ang) => {
    g.save(); g.translate(x, y); g.rotate(ang);
    g.beginPath(); g.moveTo(-0.065, 0.04); g.lineTo(-0.072, -0.06);
    g.quadraticCurveTo(-0.072, -0.145, 0.02, -0.15); g.quadraticCurveTo(0.115, -0.15, 0.155, -0.105);
    g.lineTo(0.085, 0.04); g.closePath(); g.fillStyle = v.hoof; g.fill(); ink();
    g.restore();
  };
  /** The body, arched neck and head as one outline: withers, back, rump, belly, chest, throat, jaw, muzzle, brow, poll. */
  const body = () => {
    g.beginPath(); g.moveTo(0.30, 0.36);
    g.bezierCurveTo(0.14, 0.325, -0.08, 0.32, -0.26, 0.335);
    g.bezierCurveTo(-0.40, 0.345, -0.50, 0.39, -0.56, 0.36);
    g.bezierCurveTo(-0.69, 0.30, -0.71, 0.07, -0.60, -0.08);
    g.bezierCurveTo(-0.50, -0.22, -0.28, -0.285, -0.05, -0.292);
    g.bezierCurveTo(0.14, -0.297, 0.34, -0.27, 0.45, -0.18);
    g.bezierCurveTo(0.52, -0.12, 0.57, -0.02, 0.55, 0.08);
    g.bezierCurveTo(0.54, 0.16, 0.61, 0.27, 0.70, 0.38);
    g.bezierCurveTo(0.74, 0.435, 0.80, 0.445, 0.86, 0.435);
    g.bezierCurveTo(0.93, 0.422, 1.00, 0.43, 1.045, 0.455);
    g.bezierCurveTo(1.085, 0.475, 1.105, 0.54, 1.06, 0.58);
    g.bezierCurveTo(1.02, 0.62, 0.94, 0.66, 0.88, 0.73);
    g.bezierCurveTo(0.84, 0.78, 0.82, 0.84, 0.78, 0.87);
    g.bezierCurveTo(0.74, 0.90, 0.66, 0.90, 0.59, 0.86);
    g.bezierCurveTo(0.50, 0.79, 0.40, 0.58, 0.30, 0.36);
    g.closePath();
  };
  const blanket = () => {
    g.beginPath(); g.moveTo(-0.31, 0.365);
    g.bezierCurveTo(-0.12, 0.385, 0.12, 0.385, 0.31, 0.375);
    g.lineTo(0.35, 0.115);
    g.bezierCurveTo(0.24, 0.035, 0.06, 0.045, -0.02, 0.085);
    g.bezierCurveTo(-0.12, 0.04, -0.26, 0.05, -0.345, 0.115);
    g.closePath();
  };
  // ears (behind the head), the far one in shade
  g.beginPath(); g.moveTo(0.68, 0.86); g.lineTo(0.735, 0.995); g.lineTo(0.775, 0.86); g.closePath(); g.fillStyle = v.shade; g.fill(); ink();
  g.beginPath(); g.moveTo(0.565, 0.845); g.lineTo(0.595, 1.04); g.lineTo(0.685, 0.875); g.closePath(); g.fillStyle = v.coat; g.fill(); ink();
  // far legs (in shade, behind the body)
  ribbon([[-0.30, 0.04], [-0.36, -0.16], [-0.34, -0.34], [-0.22, -0.46], [-0.12, -0.55]], [0.24, 0.19, 0.125, 0.10, 0.08], v.shade);
  hoof(-0.12, -0.54, 0.15);
  ribbon([[0.40, 0.02], [0.48, -0.20], [0.60, -0.46], [0.71, -0.67], [0.80, -0.82]], [0.24, 0.19, 0.125, 0.095, 0.08], v.shade);
  hoof(0.80, -0.82, -0.10);
  // tail, with two strands
  ribbon([[-0.50, 0.26], [-0.68, 0.35], [-0.86, 0.31], [-1.00, 0.15], [-1.07, -0.10], [-1.06, -0.32], [-0.97, -0.49]], [0.14, 0.17, 0.16, 0.13, 0.10, 0.06, 0.015], v.mane);
  g.save(); g.strokeStyle = HORSE_INK; g.lineWidth = 0.024; g.lineCap = 'round';
  g.beginPath(); g.moveTo(-0.70, 0.29); g.bezierCurveTo(-0.86, 0.27, -0.95, 0.15, -1.01, -0.04); g.stroke();
  g.beginPath(); g.moveTo(-0.72, 0.23); g.bezierCurveTo(-0.86, 0.20, -0.96, 0.06, -1.01, -0.16); g.stroke();
  g.restore();
  // near legs: the hind stretched back, the foreleg tucked up — the prancing pose
  ribbon([[-0.44, 0.08], [-0.50, -0.10], [-0.62, -0.34], [-0.72, -0.58], [-0.80, -0.79]], [0.30, 0.24, 0.15, 0.105, 0.08], v.coat);
  hoof(-0.80, -0.78, -0.18);
  ribbon([[0.32, 0.02], [0.46, -0.16], [0.63, -0.30], [0.55, -0.45], [0.50, -0.52]], [0.26, 0.20, 0.13, 0.10, 0.08], v.coat);
  hoof(0.50, -0.52, 0.42);
  // body, neck and head: coat, one flat shade step (belly, rump, neck underside and jaw), one highlight along back and crest
  body(); g.fillStyle = v.coat; g.fill();
  g.save(); body(); g.clip();
  g.beginPath(); g.moveTo(-0.62, -0.02); g.bezierCurveTo(-0.46, -0.16, -0.25, -0.215, -0.05, -0.22);
  g.bezierCurveTo(0.14, -0.225, 0.32, -0.20, 0.45, -0.11); g.lineTo(0.50, -0.32); g.lineTo(-0.66, -0.32); g.closePath();
  g.fillStyle = v.shade; g.fill();
  g.beginPath(); g.moveTo(-0.55, 0.33); g.bezierCurveTo(-0.68, 0.25, -0.68, 0.05, -0.58, -0.06);
  g.lineTo(-0.66, -0.10); g.lineTo(-0.78, 0.02); g.lineTo(-0.72, 0.38); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(0.50, 0.10); g.bezierCurveTo(0.55, 0.22, 0.62, 0.34, 0.72, 0.44);
  g.lineTo(0.90, 0.445); g.lineTo(0.98, 0.50); g.lineTo(0.92, 0.56); g.bezierCurveTo(0.82, 0.55, 0.74, 0.49, 0.67, 0.41);
  g.bezierCurveTo(0.58, 0.30, 0.52, 0.18, 0.47, 0.04); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(-0.40, 0.355); g.bezierCurveTo(-0.18, 0.325, 0.10, 0.33, 0.30, 0.365);
  g.lineTo(0.38, 0.52); g.bezierCurveTo(0.44, 0.66, 0.51, 0.78, 0.59, 0.845);
  g.lineTo(0.545, 0.80); g.bezierCurveTo(0.47, 0.70, 0.41, 0.55, 0.35, 0.42);
  g.bezierCurveTo(0.16, 0.38, -0.14, 0.375, -0.42, 0.40); g.closePath(); g.fillStyle = v.light; g.fill();
  g.restore();
  body(); ink();
  // mane down the crest with two strands, and the forelock over the brow
  g.beginPath(); g.moveTo(0.62, 0.93);
  g.bezierCurveTo(0.50, 0.985, 0.42, 0.90, 0.405, 0.80);
  g.bezierCurveTo(0.345, 0.80, 0.30, 0.72, 0.295, 0.63);
  g.bezierCurveTo(0.235, 0.62, 0.20, 0.54, 0.205, 0.45);
  g.bezierCurveTo(0.145, 0.43, 0.125, 0.36, 0.155, 0.30);
  g.bezierCurveTo(0.215, 0.355, 0.255, 0.42, 0.30, 0.48);
  g.bezierCurveTo(0.35, 0.55, 0.40, 0.63, 0.45, 0.70);
  g.bezierCurveTo(0.51, 0.78, 0.57, 0.84, 0.62, 0.93);
  g.closePath(); g.fillStyle = v.mane; g.fill(); ink();
  g.save(); g.strokeStyle = HORSE_INK; g.lineWidth = 0.024; g.lineCap = 'round';
  g.beginPath(); g.moveTo(0.52, 0.88); g.bezierCurveTo(0.45, 0.82, 0.40, 0.74, 0.37, 0.66); g.stroke();
  g.beginPath(); g.moveTo(0.42, 0.70); g.bezierCurveTo(0.36, 0.64, 0.31, 0.56, 0.29, 0.48); g.stroke();
  g.restore();
  g.beginPath(); g.moveTo(0.66, 0.91); g.bezierCurveTo(0.74, 0.93, 0.82, 0.89, 0.86, 0.83);
  g.bezierCurveTo(0.79, 0.84, 0.74, 0.845, 0.69, 0.86); g.closePath(); g.fillStyle = v.mane; g.fill(); ink(0.035);
  // eye, nostril and mouth
  g.beginPath(); g.ellipse(0.855, 0.725, 0.042, 0.05, 0, 0, Math.PI * 2); g.fillStyle = '#1f1b24'; g.fill();
  g.beginPath(); g.arc(0.866, 0.742, 0.014, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  g.beginPath(); g.ellipse(1.045, 0.555, 0.022, 0.03, 0.5, 0, Math.PI * 2); g.fillStyle = '#3a2f2a'; g.fill();
  g.beginPath(); g.moveTo(1.05, 0.475); g.quadraticCurveTo(1.0, 0.49, 0.95, 0.475); g.strokeStyle = HORSE_INK; g.lineWidth = 0.028; g.lineCap = 'round'; g.stroke();
  // saddle blanket with its trim band, saddle, stirrup, bridle and reins
  blanket(); g.fillStyle = v.blanket; g.fill();
  g.save(); blanket(); g.clip();
  g.beginPath(); g.moveTo(-0.36, 0.19); g.bezierCurveTo(-0.24, 0.115, -0.10, 0.12, -0.02, 0.155);
  g.bezierCurveTo(0.08, 0.12, 0.24, 0.11, 0.36, 0.19);
  g.strokeStyle = v.trim; g.lineWidth = 0.05; g.stroke();
  g.restore();
  blanket(); ink();
  g.beginPath(); g.moveTo(-0.21, 0.35);
  g.bezierCurveTo(-0.26, 0.42, -0.24, 0.49, -0.16, 0.48);
  g.bezierCurveTo(-0.06, 0.435, 0.06, 0.435, 0.14, 0.46);
  g.bezierCurveTo(0.21, 0.48, 0.25, 0.44, 0.22, 0.375);
  g.lineTo(0.17, 0.355); g.bezierCurveTo(0.06, 0.40, -0.06, 0.40, -0.17, 0.35);
  g.closePath(); g.fillStyle = v.leather; g.fill(); ink();
  g.beginPath(); g.moveTo(-0.17, 0.365); g.bezierCurveTo(-0.06, 0.415, 0.06, 0.415, 0.17, 0.37);
  g.strokeStyle = v.trim; g.lineWidth = 0.032; g.lineCap = 'round'; g.stroke();
  g.beginPath(); g.moveTo(0.085, 0.36); g.lineTo(0.085, 0.02); g.strokeStyle = v.leather; g.lineWidth = 0.045; g.lineCap = 'round'; g.stroke();
  g.beginPath(); g.arc(0.085, -0.055, 0.075, -0.2 * Math.PI, 1.2 * Math.PI); g.strokeStyle = '#3b3a3e'; g.lineWidth = 0.04; g.lineCap = 'round'; g.stroke();
  g.strokeStyle = v.leather; g.lineWidth = 0.05; g.lineCap = 'round';
  g.beginPath(); g.moveTo(0.715, 0.865); g.quadraticCurveTo(0.75, 0.68, 0.935, 0.485); g.stroke();
  g.beginPath(); g.moveTo(0.875, 0.705); g.lineTo(0.945, 0.50); g.stroke();
  g.beginPath(); g.moveTo(0.935, 0.49); g.bezierCurveTo(0.80, 0.28, 0.48, 0.22, 0.16, 0.375);
  g.strokeStyle = '#4a3428'; g.lineWidth = 0.03; g.stroke();
  g.beginPath(); g.arc(0.80, 0.675, 0.048, 0, Math.PI * 2); g.fillStyle = v.trim; g.fill(); ink(0.025);
}
/** The 2 × 2 horse atlas canvas (four coats), or null without a canvas (headless build). */
function paintHorseAtlas() {
  if (typeof document === 'undefined') return null;
  const probe = document.createElement('canvas')?.getContext?.('2d');
  if (!probe) return null;
  const cv = document.createElement('canvas'); cv.width = cv.height = HORSE_CELL * 2;
  const g = cv.getContext('2d'), k = HORSE_CELL / HORSE_M;
  for (let i = 0; i < 4; i++) {
    g.save(); g.translate((i % 2) * HORSE_CELL + HORSE_CELL / 2, Math.floor(i / 2) * HORSE_CELL + HORSE_CELL / 2); g.scale(k, -k);
    paintHorse(g, HORSE_COATS[i]);
    g.restore();
  }
  return cv;
}
const HORSE_GRID = 512; // (silhouette samples across a cell: one per painted pixel)
/** Ramer–Douglas–Peucker on a closed loop: split at the point farthest from the first, then simplify both halves. */
function rdpLoop(pts, eps) {
  let far = 1, dmax = -1;
  for (let i = 1; i < pts.length; i++) { const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2; if (d > dmax) { dmax = d; far = i; } }
  const cut = (a) => {
    const keep = new Uint8Array(a.length); keep[0] = keep[a.length - 1] = 1;
    const stack = [[0, a.length - 1]];
    while (stack.length) {
      const [i, j] = stack.pop(); if (j - i < 2) continue;
      const [ax, ay] = a[i], [bx, by] = a[j], dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1;
      let m = eps, mi = -1;
      for (let k = i + 1; k < j; k++) { const d = Math.abs((a[k][0] - ax) * dy - (a[k][1] - ay) * dx) / l; if (d > m) { m = d; mi = k; } }
      if (mi >= 0) { keep[mi] = 1; stack.push([i, mi], [mi, j]); }
    }
    return a.filter((_, k) => keep[k]);
  };
  const A = cut(pts.slice(0, far + 1)), B = cut([...pts.slice(far), pts[0]]);
  return [...A.slice(0, -1), ...B.slice(0, -1)];
}
/** A painted cell's alpha mask as silhouette loops in metres about the board's centre (y up): sample the mask, march
 *  round every filled cell, chain the boundary edges into loops and simplify each loop (4.5 mm). */
function horseLoops(alpha, size, ox, oy) {
  const N = HORSE_GRID, S = HORSE_CELL / N, mask = new Uint8Array(N * N);
  for (let r = 0; r < N; r++) {
    const y = (oy + (r + 0.5) * S) | 0;
    for (let c = 0; c < N; c++) mask[r * N + c] = alpha[(y * size + ((ox + (c + 0.5) * S) | 0)) * 4 + 3] > 127 ? 1 : 0;
  }
  const at = (c, r) => c >= 0 && r >= 0 && c < N && r < N && mask[r * N + c];
  const out = new Map();
  const add = (c0, r0, c1, r1) => { const k = r0 * (N + 1) + c0; (out.get(k) ?? out.set(k, []).get(k)).push(r1 * (N + 1) + c1); };
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    if (!at(c, r)) continue;
    if (!at(c, r - 1)) add(c, r, c + 1, r);
    if (!at(c + 1, r)) add(c + 1, r, c + 1, r + 1);
    if (!at(c, r + 1)) add(c + 1, r + 1, c, r + 1);
    if (!at(c - 1, r)) add(c, r + 1, c, r);
  }
  const loops = [];
  for (const [start, ends] of out) while (ends.length) {
    const loop = [start]; let cur = ends.pop();
    while (cur !== start && loop.length < 20000) { loop.push(cur); const next = out.get(cur); if (!next?.length) break; cur = next.pop(); }
    if (cur !== start || loop.length < 8) continue;
    const pts = loop.map((k) => { const c = k % (N + 1); return [((c / N) - 0.5) * HORSE_M, (0.5 - ((k - c) / (N + 1)) / N) * HORSE_M]; });
    loops.push(rdpLoop(pts, 0.0045));
  }
  return loops;
}
/** The traced loops as THREE.Shape(s): the outer silhouette and any hole inside it (the gap the forelegs enclose). */
function horseShapes(loops) {
  const inside = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c; } return c; };
  const areas = loops.map(area2), keep = loops.map((p, i) => Math.abs(areas[i]) > 2e-4); // (doubled area in m²; drops specks under 1 cm²)
  const big = areas.reduce((m, a, i) => (Math.abs(a) > Math.abs(areas[m]) ? i : m), 0), sign = Math.sign(areas[big]) || 1;
  const outers = loops.filter((_, i) => keep[i] && Math.sign(areas[i]) === sign);
  const holes = loops.filter((_, i) => keep[i] && Math.sign(areas[i]) !== sign);
  return outers.map((outer) => {
    const sh = new THREE.Shape(outer.map(([x, y]) => new THREE.Vector2(x, y)));
    for (const h of holes) if (inside(h[0], outer)) sh.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
    return sh;
  });
}
/** The four horse boards from the painted atlas: each silhouette extruded to a board HORSE_T thick, centred on the pole
 *  (the pole runs through its middle, hidden behind the painted body), painted on both faces and wood-brown along its
 *  cut edge. Returns null without a canvas (headless build). */
function horseBoards() {
  const cv = paintHorseAtlas(); if (!cv) return null;
  const alpha = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
  const tex = new THREE.Texture(); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  tex.onUpdate = () => { const c = tex.image; tex.image = null; if (c) { c.width = c.height = 0; } };
  tex.image = cv; tex.needsUpdate = true;
  if (typeof window !== 'undefined') window.addEventListener('webglcontextrestored', () => { // (the uploaded canvas was freed: paint it again before the next frame)
    if (!tex.image) { const c2 = paintHorseAtlas(); if (c2) { tex.image = c2; tex.needsUpdate = true; } }
  }, true);
  const face = new THREE.MeshToonMaterial({ map: tex, gradientMap: getGradientMap(), alphaTest: 0.5 });
  const edge = new THREE.MeshToonMaterial({ color: HORSE_WOOD, gradientMap: getGradientMap() });
  const boards = [];
  for (let i = 0; i < 4; i++) {
    const ox = (i % 2) * HORSE_CELL, oy = Math.floor(i / 2) * HORSE_CELL, u0 = (i % 2) / 2, v0 = i < 2 ? 0.5 : 0;
    const geo = new THREE.ExtrudeGeometry(horseShapes(horseLoops(alpha, cv.width, ox, oy)), { depth: HORSE_T, steps: 1, bevelEnabled: false, curveSegments: 1 });
    geo.translate(0, 0, -HORSE_T / 2); // (the pole at z = 0 runs through the middle of the board)
    const uv = geo.attributes.uv;
    for (let j = 0; j < uv.count; j++) uv.setXY(j, u0 + (uv.getX(j) / HORSE_M + 0.5) / 2, v0 + (uv.getY(j) / HORSE_M + 0.5) / 2); // (cap metres → the coat's cell)
    boards.push(geo);
  }
  return { tex, face, edge, boards };
}
function buildCarousel(ctx) {
  const { B, world } = ctx;
  const mark = B.mark();
  const cx = 1522, cz = -633.5, y = S, RED = C.red, AMBER = '#e8a33d', GOLD = '#efc364';
  B.geometry(GEO.cyl16, place(cx, y + 0.09, cz, 8.3, 0.18, 8.3), '#d9cdb6');
  B.geometry(GEO.cyl16, place(cx, y + 0.6, cz, 6.2, 0.86, 6.2), C.cream);
  B.geometry(GEO.cyl16, place(cx, y + 1.05, cz, 6.42, 0.16, 6.42), GOLD);
  B.geometry(GEO.cyl16, place(cx, y + 1.19, cz, 6.32, 0.14, 6.32), RED);
  for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; B.obox(cx + Math.cos(a) * 6.22, y + 0.62, cz + Math.sin(a) * 6.22, 0.5, 0.62, 0.1, -a + Math.PI / 2, RED, { cast: false }); }
  B.geometry(GEO.cyl16, place(cx, y + 2.9, cz, 1.2, 3.6, 1.2), C.cream);
  B.geometry(GEO.cyl16, place(cx, y + 2.05, cz, 1.7, 1.0, 1.7), GOLD, { cast: false });
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; B.obox(cx + Math.cos(a) * 1.72, y + 2.05, cz + Math.sin(a) * 1.72, 0.42, 0.82, 0.08, -a + Math.PI / 2, '#8fb6c4', { cast: false }); }
  // the entablature under the roof: red fascia, gold beads, and a red-and-amber valance hung with bulbs
  B.geometry(GEO.cyl16, place(cx, y + 4.72, cz, 7.15, 0.46, 7.15), RED);
  B.geometry(GEO.cyl16, place(cx, y + 5.0, cz, 7.32, 0.14, 7.32), GOLD, { cast: false });
  B.geometry(GEO.cyl16, place(cx, y + 4.4, cz, 7.22, 0.1, 7.22), GOLD, { cast: false });
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, px = cx + Math.cos(a) * 7.22, pz = cz + Math.sin(a) * 7.22;
    B.obox(px, y + 4.66, pz, 1.25, 0.4, 0.1, -a + Math.PI / 2, k % 2 ? RED : AMBER, { cast: false });
  }
  // the roof: sixteen red and amber stripes from the eave to the finial, gold ribs on every seam
  const NS = 16, rEave = 7.25, yEave = y + 5.04, yApex = y + 7.72, rTop = 0.14;
  const apex = (k) => { const a = (k / NS) * Math.PI * 2; return [cx + Math.cos(a) * rTop, yApex, cz + Math.sin(a) * rTop]; };
  const eave = (k) => { const a = (k / NS) * Math.PI * 2; return [cx + Math.cos(a) * rEave, yEave, cz + Math.sin(a) * rEave]; };
  const hR = yApex - yEave, RR = rEave - rTop, nl = Math.hypot(hR, RR); // (the cone's slant normal)
  for (let k = 0; k < NS; k++) {
    const am = ((k + 0.5) / NS) * Math.PI * 2, n = [(Math.cos(am) * hR) / nl, RR / nl, (Math.sin(am) * hR) / nl];
    B.face(apex(k), apex(k + 1), eave(k + 1), eave(k), n, k % 2 ? AMBER : RED);
    const p = apex(k + 1), q = eave(k + 1);
    B.beam(p[0], p[1] + 0.05, p[2], q[0], q[1] + 0.05, q[2], 0.1, GOLD, { cast: false, depth: 0.07 });
  }
  B.geometry(GEO.cyl16, place(cx, y + 7.74, cz, 0.34, 0.3, 0.34), GOLD);
  B.geometry(GEO.ico, place(cx, y + 7.98, cz, 0.26, 0.26, 0.26), GOLD, { cast: false });
  B.beam(cx, y + 8.05, cz, cx, y + 9.1, cz, 0.06, GOLD, { cast: false });
  B.box(cx - 0.34, y + 8.7, cz - 0.02, cx + 0.34, y + 9.02, cz + 0.02, RED, { cast: false });
  for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; B.box(cx + Math.cos(a) * 7.26 - 0.07, y + 4.16, cz + Math.sin(a) * 7.26 - 0.07, cx + Math.cos(a) * 7.26 + 0.07, y + 4.32, cz + Math.sin(a) * 7.26 + 0.07, '#ffe3a6', { cast: false, lit: '#ffdf9e' }); }
  // eight painted horse boards on brass poles, evenly spaced round the drum (half the old number), as a moving part: the
  // poles are fixed to the turning frame (y + 1.08 … y + 4.6) and the boards slide up and down them as the frame turns.
  // Each board faces out of the ride, its coat from the 2 × 2 atlas, and the pole runs through the middle of its 30 cm
  // thickness (hidden behind the painted body, clear above the saddle and below the belly). The boards are cut from the
  // atlas at build (none without a canvas); the atlas is let go once it is on the card, and painted again if lost
  const rotor = new THREE.Group(); rotor.name = 'carousel-horses';
  rotor.position.set(cx, groundAt(cx, cz) + TERRACE, cz);
  const poleParts = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    poleParts.push(new THREE.BoxGeometry(0.065, 3.52, 0.065).translate(Math.cos(a) * 4.9, y + 2.84, Math.sin(a) * 4.9));
  }
  rotor.add(new THREE.Mesh(mergeGeos(poleParts), toon(GOLD)));
  const kit = horseBoards();
  const horses = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2, h = new THREE.Group(), c = k % 4;
    h.position.set(Math.cos(a) * 4.9, y + 2.45 + (k % 3 === 0 ? 0.55 : 0), Math.sin(a) * 4.9);
    h.rotation.y = Math.PI / 2 - a; // (each board faces out of the ride, its horse looking the way the frame turns)
    const mesh = new THREE.Mesh(kit ? kit.boards[c] : new THREE.BufferGeometry(), kit ? [kit.face, kit.edge] : []);
    mesh.castShadow = true; mesh.receiveShadow = true;
    h.add(mesh); rotor.add(h); horses.push(h);
  }
  (ctx.dynamic ??= []).push(rotor);
  const SPIN = 0.32, RISE = SPIN * 4, BOB = 0.22; // turn (rad/s), rise rate (four rises a turn), lift either side of rest (m)
  let turn = 0, clock = 0;
  const update = (dt) => {
    turn += dt * SPIN; clock += dt;
    rotor.rotation.y = turn;
    horses.forEach((h, k) => { h.position.y = y + 2.45 + (k % 3 === 0 ? 0.55 : 0) + Math.sin(clock * RISE + k * Math.PI) * BOB; }); // (neighbours rise and fall in turn)
  };
  update(0);
  (ctx.animated ??= []).push({ update });
  world.addCircle(cx, cz, 7.8);
  B.shiftSince(mark, TERRACE); // (the carousel stands on the terrace)
}

// ===========================================================================================================================
// The upper terrace (Pier Park) on the roof of the plinth building: the wheel, carousel, stage, grill and arcade stand on
// the second storey, 4.6 m over Dock Street, reached by the grand stair (42 broad timber steps, 76 m wide, its edges bowed
// in plan and its west side wrapped by the louvered wave wall that curves round the prow); the plinth's ground storey is
// the retail below, the lower promenade in front of it, and a broad flight of twelve stone steps from Dock Street up to that promenade.
// ===========================================================================================================================
const TERRACE_TOP = TERRACE + S; // absolute height of the terrace floor (m)
const T_X0 = 1498.5, T_X1 = 1669.2; // west and east edges of the plinth
const SX0 = 1540, SX1 = 1616, STEPS = 42, FOOT_Y = S + 0.05; // the grand stair: its x span, risers, the lower promenade level (just over the pier platform paving)
const kerbNorth = (x) => zAt(DOCK_KERB, x) - 3.5; // Dock Street's north kerb
const FLIGHT_N = 12, FLIGHT_X1 = 1621.4; // the promenade's stone steps down to Dock Street: risers, and the plinth frontage's east end
let _promEdge = null;
/** The promenade's road edge: just north of the southernmost line across the frontage where the ground is already at the pier platform level (read from the terrain, so a rebake moves it with the bank). */
function promEdgeZ() {
  if (_promEdge != null) return _promEdge;
  let z = -612;
  for (; z < -596; z += 0.05) {
    let level = true;
    for (let x = T_X0; x <= FLIGHT_X1 + 0.01; x += 4) if (Math.abs(groundAt(x, z)) > 0.005) { level = false; break; }
    if (!level) break;
  }
  return (_promEdge = z - 0.1);
}
const stairRun = (x) => 20.5 + 0.9 * Math.sin(((x - SX0) / (SX1 - SX0)) * Math.PI * 2); // run in plan (m)
const stairTop = (x) => kerbNorth(x) - 0.85 - stairRun(x); // z of the stair's top edge = the terrace's south edge
const stairFoot = (x) => { const t = Math.min(1, Math.max(0, (x - SX0) / (SX1 - SX0))); return promEdgeZ() - 1.15 + 0.4 * Math.sin(Math.PI * t); }; // its bowed foot, on the level promenade above the stone steps
const WAVE_PROW = -613.4; // z of the wave wall's rounded west prow
// the wave wall's bowed plan: from the prow, hugging the stair's west corner
const waveZ = (x) => { const s = Math.min(1, Math.max(0, (x - T_X0) / (SX0 - T_X0))); return WAVE_PROW + (stairTop(SX0) - WAVE_PROW) * (0.35 * s + 0.65 * Math.pow(s, 2.2)); };
// the plinth's footprint (clockwise from the north-west): its south-east face is the arcade's bent front set 0.7 m proud
const AC_FRONT = [[1616.2, -628.3], [1620.7, -631.4], [1628.0, -634.1], [1633.8, -635.0], [1640.6, -634.4], [1646.9, -632.5], [1654.4, -629.0], [1667.0, -621.9], [T_X1, -622.9]];
const TERRACE_ZONE = (() => {
  const z = [[T_X0, -691.8], [1648.0, -691.8], [1648.0, -676.0], [T_X1, -676.0], ...AC_FRONT.slice(0, -1).reverse()];
  for (let x = SX1; x > SX0; x -= 2) z.push([x, stairTop(x)]);
  z.push([SX0, stairTop(SX0)]);
  for (let i = 1; i < 25; i++) { const x = SX0 - ((SX0 - T_X0) * i) / 25; z.push([x, waveZ(x)]); }
  z.push([T_X0, waveZ(T_X0)]);
  return z;
})();
const _ID4 = new THREE.Matrix4();
// boxes at absolute heights: their vertices are lowered by the local ground lift, so the drape puts them back at y
function absBox(B, x0, y0, z0, x1, y1, z1, col, opts) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - groundAt(p.getX(i), p.getZ(i)));
  B.geometry(g, _ID4, col, opts); g.dispose();
}
// a rotated box at absolute heights (its local x runs along the wall, z across it)
function absObox(B, cx, cy, cz, sx, sy, sz, rot, col, opts) {
  const g = new THREE.BoxGeometry(sx, sy, sz).applyMatrix4(new THREE.Matrix4().makeRotationY(rot).setPosition(cx, cy, cz));
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - groundAt(p.getX(i), p.getZ(i)));
  B.geometry(g, _ID4, col, opts); g.dispose();
}
// a quad at absolute heights (each corner lowered by the local ground lift, so the drape puts it back at y)
function absFace(B, p0, p1, p2, p3, n, col, opts) {
  const fix = (p) => [p[0], p[1] - groundAt(p[0], p[2]), p[2]];
  B.face(fix(p0), fix(p1), fix(p2), fix(p3), n, col, opts);
}
// an extruded deck at absolute heights: a flat top cap (triangulated, upward) over boxes on every edge
function absExtrude(B, outer, y0, y1, capCol, sideCol, capOpts, sideOpts) {
  const tris = THREE.ShapeUtils.triangulateShape(outer.map(([x, z]) => new THREE.Vector2(x, z)), []);
  const pos = [];
  for (const [a, b, c] of tris) {
    const A = outer[a], Bq = outer[b], Cq = outer[c];
    const i0 = (Bq[1] - A[1]) * (Cq[0] - A[0]) - (Bq[0] - A[0]) * (Cq[1] - A[1]) < 0 ? [a, c, b] : [a, b, c];
    for (const i of i0) { const [x, z] = outer[i]; pos.push(x, y1 - groundAt(x, z), z); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  B.geometry(g, _ID4, capCol, capOpts); g.dispose();
  for (let i = 0; i < outer.length; i++) {
    const [ax, az] = outer[i], [bx, bz] = outer[(i + 1) % outer.length], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    if (L > 0.04) absObox(B, (ax + bx) / 2, (y0 + y1 - 0.02) / 2, (az + bz) / 2, L + 0.05, y1 - 0.02 - y0, 0.3, Math.atan2(-dz, dx), sideCol, sideOpts); // (its top just under the cap: no coplanar faces)
  }
}

function buildTerrace({ B, world, surface, keepClear }) {
  const top = TERRACE_TOP, rise = (top - FOOT_Y) / STEPS, FZ = promEdgeZ();
  keepClear?.push({ x0: T_X0 - 2, x1: T_X1 + 3, z0: -693, z1: -600 }); // (no street furniture or trees on the plinth, the wall or the stair)
  // --- the lower promenade at the foot of the wall and the stair: a stone deck from the top of the bank up to the plinth
  const promFront = []; for (let x = T_X0; x < FLIGHT_X1 - 0.01; x += 6) promFront.push([x, FZ]); promFront.push([FLIGHT_X1, FZ]);
  const lowPts = [...promFront, [FLIGHT_X1, -631.2], [1620.7, -631.45], [1616.2, -628.35]];
  for (let x = SX1; x > SX0; x -= 2) lowPts.push([x, stairFoot(x)]);
  lowPts.push([SX0, stairFoot(SX0)]);
  for (let i = 1; i < 25; i++) { const x = SX0 - ((SX0 - T_X0) * i) / 25; lowPts.push([x, waveZ(x) + 0.32]); }
  lowPts.push([T_X0, waveZ(T_X0) + 0.32]);
  absExtrude(B, lowPts, -2.4, FOOT_Y, '#d4cbb8', '#bdb39f', { cast: false, surface: 'paving' }, { cast: false });
  surface.addPolygon({ outer: lowPts, holes: [] }, FOOT_Y);
  // --- the plinth: the building under the terrace (retail on the ground storey, the park on its roof)
  B.extrude({ outer: TERRACE_ZONE, holes: [] }, -2.4, top - 0.22, '#e8e0ce', '#e2d8c2');
  B.extrude({ outer: TERRACE_ZONE, holes: [] }, top - 0.22, top, '#d8cfbd', '#c9c0ad', { cast: false, surface: 'paving' });
  surface.addPolygon({ outer: TERRACE_ZONE, holes: [] }, top);
  // every edge of the plinth, the stair mouth and the promenade edge are closed to cars (the terrace floor stays open for the crowd)
  for (let i = 0; i < TERRACE_ZONE.length; i++) {
    const a = TERRACE_ZONE[i], b = TERRACE_ZONE[(i + 1) % TERRACE_ZONE.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
    const nx = (-dz / L) * 0.22, nz = (dx / L) * 0.22;
    world.addPolygon([[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]], 'tall');
  }
  const foot = [];
  for (let x = SX0; x <= SX1 + 0.01; x += 4) foot.push([x, stairFoot(Math.min(x, SX1)) - 0.2]);
  world.addPolygon([...foot, ...foot.slice().reverse().map(([x, z]) => [x, z - 0.65])], 'tall'); // the stair mouth, at the first step
  world.addPolygon([[1621.4, kerbNorth(1621.4)], [1621.9, kerbNorth(1621.4)], [1621.9, -631.2], [1621.4, -631.2]], 'tall'); // the promenade's east edge
  world.addPolygon([[T_X0 - 0.5, kerbNorth(T_X0)], [T_X0, kerbNorth(T_X0)], [T_X0, waveZ(T_X0) + 0.3], [T_X0 - 0.5, waveZ(T_X0) + 0.3]], 'tall'); // its west edge
  const toeLine = (off) => { const p = []; for (let x = T_X0; x < FLIGHT_X1 - 0.01; x += 6) p.push([x, kerbNorth(x) + off]); p.push([FLIGHT_X1, kerbNorth(FLIGHT_X1) + off]); return p; };
  world.addPolygon([...toeLine(0.30), ...toeLine(-0.55).reverse()], 'tall'); // the foot of the stone steps (with their kerb), closed to cars
  // --- the stone steps from Dock Street up to the promenade: twelve broad stone risers along the whole road frontage,
  // each column sized to the bank under it (the road lies about 2 m below the pier platform, and the ground rises from
  // the kerb to the promenade edge), so the steps cover the bank and the bottom step meets the pavement at the kerb
  {
    const NF = 60, fw = (FLIGHT_X1 - T_X0) / NF, treadA = '#e7e0d1', treadB = '#dfd7c6', riserC = '#c8bfac', noseC = '#f5f1e6', sideC = '#d0c8b5';
    const colAt = (x) => { // step boundaries (z) and tread tops (y) of one column: the top strip is flush with the promenade, each step just over the pavement at its back edge, the last riser drops to the kerb
      const zK = kerbNorth(x) + 0.04, yB = groundAt(x, zK) + S, go = (zK - FZ) / FLIGHT_N;
      const z = [], y = [FOOT_Y];
      for (let j = 0; j <= FLIGHT_N; j++) z.push(FZ + j * go);
      for (let j = 1; j <= FLIGHT_N; j++) y.push(j === 1 ? FOOT_Y : groundAt(x, z[j - 1]) + S + 0.05);
      return { yB, go, z, y };
    };
    const prof = []; for (let i = 0; i <= NF; i++) prof.push(colAt(T_X0 + i * fw));
    for (let i = 0; i < NF; i++) {
      const A = prof[i], D = prof[i + 1], xa = T_X0 + i * fw, xb = xa + fw;
      for (let j = 1; j <= FLIGHT_N; j++) {
        const ya = A.y[j], yd = D.y[j], yla = j < FLIGHT_N ? A.y[j + 1] - 0.02 : A.yB - 0.1, yld = j < FLIGHT_N ? D.y[j + 1] - 0.02 : D.yB - 0.1;
        absFace(B, [xa, ya, A.z[j - 1]], [xb, yd, D.z[j - 1]], [xb, yd, D.z[j]], [xa, ya, A.z[j]], [0, 1, 0], j === 1 ? '#dcd4c3' : (j % 2 ? treadA : treadB), { cast: false }); // tread
        absFace(B, [xa, yla, A.z[j]], [xb, yld, D.z[j]], [xb, yd, D.z[j]], [xa, ya, A.z[j]], [0, 0, 1], riserC, { cast: false }); // riser
        const ea = Math.min(0.1, A.go * 0.3), eb = Math.min(0.1, D.go * 0.3); // lighter nosing along the front edge
        absFace(B, [xa, ya + 0.014, A.z[j] - ea], [xb, yd + 0.014, D.z[j] - eb], [xb, yd + 0.014, D.z[j]], [xa, ya + 0.014, A.z[j]], [0, 1, 0], noseC, { cast: false });
      }
    }
    for (const [x, P, nx] of [[T_X0, prof[0], -1], [FLIGHT_X1, prof[NF], 1]]) {
      for (let j = 1; j <= FLIGHT_N; j++) absFace(B, [x, P.yB - 0.1, P.z[j - 1]], [x, P.yB - 0.1, P.z[j]], [x, P.y[j], P.z[j]], [x, P.y[j], P.z[j - 1]], [nx, 0, 0], sideC, { cast: false }); // the closed end
    }
    // the low stone kerb along the road edge in front of the steps, carrying the city's kerb line across the whole frontage
    {
      const kTop = '#ece7dc', kFace = '#d8d2c3';
      const zA = (x) => kerbNorth(x), zB = (x) => kerbNorth(x) + 0.24;
      for (let i = 0; i < NF; i++) {
        const xa = T_X0 + i * fw, xb = xa + fw;
        const ta = groundAt(xa, zB(xa)) + S + 0.03, tb = groundAt(xb, zB(xb)) + S + 0.03, fa = groundAt(xa, zB(xa)) - 0.15, fb = groundAt(xb, zB(xb)) - 0.15;
        absFace(B, [xa, ta, zA(xa)], [xb, tb, zA(xb)], [xb, tb, zB(xb)], [xa, ta, zB(xa)], [0, 1, 0], kTop, { cast: false }); // the kerb top
        absFace(B, [xa, fa, zB(xa)], [xb, fb, zB(xb)], [xb, tb, zB(xb)], [xa, ta, zB(xa)], [0, 0, 1], kFace, { cast: false }); // its face to the road
      }
      for (const [x, nx] of [[T_X0, -1], [FLIGHT_X1, 1]]) { const z0 = kerbNorth(x) + 0.04, z1 = zB(x), t = groundAt(x, z1) + S + 0.03, f = groundAt(x, z1) - 0.15; absFace(B, [x, f, z0], [x, f, z1], [x, t, z1], [x, t, z0], [nx, 0, 0], kFace, { cast: false }); } // (starts at the bottom riser: no overlap with the steps' own end face)
    }
  }
  // a ribbon (wall, coping, railing) along a run of plan points at absolute heights
  const ribbon = (pts, y0, y1, thick, col, opts) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
      if (L > 0.04) absObox(B, (ax + bx) / 2, (y0 + y1) / 2, (az + bz) / 2, L + 0.05, y1 - y0, thick, Math.atan2(-dz, dx), col, opts);
    }
  };
  // a retail front: dark glazing between cream piers, a fascia and a coping (the shopfronts of the plinth)
  const shopFront = (pts, bay = 4.4) => {
    ribbon(pts, 0.42, 3.25, 0.3, '#33526c', { cast: false });
    ribbon(pts, 0, 0.46, 0.46, C.stone);
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
      const n = Math.max(1, Math.round(L / (bay / 2)));
      for (let j = i === 0 ? 0 : 1; j <= n; j++) {
        const x = ax + (dx * j) / n, z = az + (dz * j) / n;
        if (j % 2 === 0) { absBox(B, x - 0.32, 0.1, z - 0.32, x + 0.32, 3.5, z + 0.32, C.cream); absBox(B, x - 0.42, 3.45, z - 0.42, x + 0.42, 3.62, z + 0.42, C.light, { cast: false }); }
        else absBox(B, x - 0.07, 0.46, z - 0.19, x + 0.07, 3.26, z + 0.19, '#c5ced6', { cast: false });
      }
    }
    ribbon(pts, 3.25, 3.36, 0.42, '#c9bda6', { cast: false });
    ribbon(pts, 3.36, 3.94, 0.58, '#f2ecdd');
    ribbon(pts, top - 0.14, top + 0.04, 0.74, '#f5f1e7');
  };
  shopFront([[T_X0, waveZ(T_X0)], [T_X0, -691.8]]);
  shopFront([[T_X0, -691.8], [1648.0, -691.8]]);
  shopFront([[T_X1, -676.0], [T_X1, -622.9]]);
  shopFront(AC_FRONT);
  // --- the wave wall: the curved louvered prow west of the stair, with a glass balustrade and grasses above
  const wsp = []; for (let i = 0; i <= 32; i++) { const x = T_X0 + ((SX0 - T_X0) * i) / 32; wsp.push([x, waveZ(x)]); }
  const wOut = wsp.map((p, i) => { // the outward (promenade-side) normal of the open curve, to the right of travel
    const a = wsp[Math.max(0, i - 1)], b = wsp[Math.min(wsp.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
    return [-dz / L, dx / L];
  });
  const wRot = wsp.map((p, i) => { const a = wsp[Math.max(0, i - 1)], b = wsp[Math.min(wsp.length - 1, i + 1)]; return Math.atan2(-(b[1] - a[1]), b[0] - a[0]); });
  // the dark louver bed, set just proud of the plinth wall, and sixteen pale wavy slats in front of it
  for (let i = 0; i + 1 < wsp.length; i++) {
    const a = wsp[i], b = wsp[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
    const nx = (wOut[i][0] + wOut[i + 1][0]) / 2, nz = (wOut[i][1] + wOut[i + 1][1]) / 2;
    absObox(B, (a[0] + b[0]) / 2 + nx * 0.26, (0.25 + top) / 2, (a[1] + b[1]) / 2 + nz * 0.26, L + 0.08, top - 0.25, 0.2, Math.atan2(-dz, dx), '#2c4054', { cast: false });
  }
  for (let k = 0; k < 16; k++) {
    const y = 0.6 + k * 0.27;
    for (let i = 0; i + 1 < wsp.length; i++) {
      const off = 0.44 + 0.09 * Math.sin(i * 0.62 + k * 1.9), a = wsp[i], b = wsp[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
      const nx = (wOut[i][0] + wOut[i + 1][0]) / 2, nz = (wOut[i][1] + wOut[i + 1][1]) / 2;
      absObox(B, (a[0] + b[0]) / 2 + nx * off, y, (a[1] + b[1]) / 2 + nz * off, L + 0.07, 0.12, 0.4, Math.atan2(-dz, dx), k % 2 ? '#eef1f3' : '#b6c2cc', { cast: false });
    }
  }
  // pale posts standing proud of the slats, on the boundary line
  for (let i = 0; i <= 32; i += 4) {
    const [x, z] = wsp[i];
    absObox(B, x + wOut[i][0] * 0.34, (0.1 + top) / 2, z + wOut[i][1] * 0.34, 0.3, top - 0.1, 0.46, wRot[i], '#e9edf0');
  }
  // parapet, coping, glass balustrade with steel posts and rails on top of the wall
  ribbon(wsp, top - 0.04, top + 0.56, 0.52, '#ebedf0');
  ribbon(wsp, top + 0.56, top + 0.64, 0.68, '#f7f8f9', { cast: false });
  const wp2 = []; for (let i = 0; i <= 32; i += 2) wp2.push(wsp[i]);
  ribbon(wsp, top + 0.66, top + 1.55, 0.05, '#c9e3e9', { cast: false }); // (on the wall's own segments, so the glass and rails follow the curved coping exactly)
  for (const [x, z] of wp2) absBox(B, x - 0.045, top + 0.6, z - 0.045, x + 0.045, top + 1.67, z + 0.045, '#dfe5ea', { cast: false });
  for (let i = 0; i + 1 < wsp.length; i++) { const a = wsp[i], b = wsp[i + 1]; for (const [h, w, col] of [[1.69, 0.075, '#eef1f4'], [1.03, 0.05, '#dfe5ea']]) B.beam(a[0], top + h, a[1], b[0], top + h, b[1], w, col, { cast: false }); }
  // planter troughs of grasses along the inside of the balustrade
  for (const [px, w] of [[1505.5, 3.6], [1521.5, 3.4], [1535.0, 2.8]]) {
    const pz = waveZ(px) - 1.95;
    absBox(B, px - w / 2, top, pz - 0.55, px + w / 2, top + 0.62, pz + 0.55, C.stone);
    absBox(B, px - w / 2 + 0.12, top + 0.62, pz - 0.43, px + w / 2 - 0.12, top + 0.7, pz + 0.43, '#5a4634', { cast: false });
    for (let k = 0; k < Math.round(w / 0.55); k++) {
      const gx = px - w / 2 + 0.42 + k * 0.55, gz = pz + ((k % 2) - 0.5) * 0.3;
      B.geometry(GEO.ico, place(gx, top + 0.96 + (k % 3) * 0.12, gz, 0.36, 0.34, 0.36), k % 2 ? '#6f9a55' : '#5f8a4a', { cast: false, mass: true });
      B.beam(gx, top + 0.7, gz, gx + Math.sin(k * 1.7) * 0.4, top + 1.5 + (k % 3) * 0.14, gz + Math.cos(k * 1.3) * 0.3, 0.05, '#7aa35e', { cast: false });
    }
    world.addBox(px - w / 2, pz - 0.55, px + w / 2, pz + 0.55);
  }
  // parapets round the west, north and east edges and along the arcade's front
  absBox(B, T_X0 - 0.22, top - 0.02, -691.8, T_X0 + 0.28, top + 0.66, waveZ(T_X0), '#eae6da');
  absBox(B, T_X0 - 0.22, top - 0.02, -692.06, 1648.22, top + 0.66, -691.56, '#eae6da');
  absBox(B, 1647.76, top - 0.02, -691.8, 1648.26, top + 0.66, -676.0, '#eae6da');
  absBox(B, T_X1 - 0.26, top - 0.02, -676.0, T_X1 + 0.24, top + 0.66, -622.9, '#eae6da');
  ribbon(AC_FRONT, top - 0.02, top + 0.5, 0.46, '#eae6da');
  // --- the grand stair: 42 timber treads whose edges bow in plan, pale risers, lighter nosings, two wide bench treads
  const uAt = (k) => (k + (k >= 12 ? 0.95 : 0) + (k >= 28 ? 0.95 : 0)) / (STEPS + 1.9);
  const edgeZ = (k, x) => { const u = k >= STEPS ? 1 : uAt(k); return stairTop(x) + (stairFoot(x) - stairTop(x)) * u; };
  const stepY = (k) => top - (k + 1) * rise; // top of the tread between edge k and edge k + 1
  const surfY = (hx, z) => { // the tread a point on the stair stands on
    const u = (z - stairTop(hx)) / (stairFoot(hx) - stairTop(hx));
    let k = 0; while (k < STEPS - 1 && u > uAt(k + 1)) k++;
    return stepY(k);
  };
  const COL = 38, seg = (SX1 - SX0) / COL;
  for (let k = 0; k < STEPS; k++) {
    const y = stepY(k), yR = top - k * rise, wood = k % 2 ? '#b2875d' : '#a97e55', nose = k % 2 ? '#c69b6c' : '#bd9163';
    for (let i = 0; i < COL; i++) {
      const xa = SX0 + i * seg, xb = xa + seg;
      const zNa = edgeZ(k, xa), zNb = edgeZ(k, xb), zSa = edgeZ(k + 1, xa), zSb = edgeZ(k + 1, xb);
      B.face([xa, y, zNa], [xb, y, zNb], [xb, yR, zNb], [xa, yR, zNa], [0, 0, 1], k % 2 ? '#d7dce0' : '#cfd6db'); // the pale riser
      B.face([xa, y, zNa], [xb, y, zNb], [xb, y, zSb], [xa, y, zSa], [0, 1, 0], wood); // the timber tread
      const e = Math.min(0.16, (zSa - zNa) * 0.3); // the lighter nosing along its front edge
      B.face([xa, y + 0.018, zSa - e], [xb, y + 0.018, zSb - e], [xb, y + 0.018, zSb], [xa, y + 0.018, zSa], [0, 1, 0], nose);
    }
  }
  // --- the stair's west flank: the louvered wall wrapping round from the wave wall, its top running down with the stair
  const zN = stairTop(SX0), zF = stairFoot(SX0);
  const flankTop = (z) => top - (top - 1.0) * Math.min(1, Math.max(0, (z - zN) / (zF - zN)));
  const NFS = 20;
  for (let i = 0; i < NFS; i++) {
    const za = zN + ((zF - zN) * i) / NFS, zb = zN + ((zF - zN) * (i + 1)) / NFS, ta = flankTop(za), tb = flankTop(zb);
    B.face([SX0 - 0.3, 0.05, za], [SX0 - 0.3, ta - 0.06, za], [SX0 - 0.3, tb - 0.06, zb], [SX0 - 0.3, 0.05, zb], [-1, 0, 0], '#2c4054'); // dark louver bed
    B.face([SX0, 0.05, za], [SX0, ta, za], [SX0, tb, zb], [SX0, 0.05, zb], [1, 0, 0], '#e6e2d8'); // inner face
    B.face([SX0 - 0.42, ta, za], [SX0 + 0.04, ta, za], [SX0 + 0.04, tb, zb], [SX0 - 0.42, tb, zb], [0, 1, 0], '#f4f1e8'); // coping
    B.face([SX0 - 0.42, ta - 0.12, za], [SX0 - 0.42, ta, za], [SX0 - 0.42, tb, zb], [SX0 - 0.42, tb - 0.12, zb], [-1, 0, 0], '#eae6dc'); // its lip
  }
  B.face([SX0 - 0.42, 0.05, zF], [SX0, 0.05, zF], [SX0, flankTop(zF), zF], [SX0 - 0.42, flankTop(zF), zF], [0, 0, 1], '#e9e6dc'); // the south end
  const slSlope = (FOOT_Y + 0.62 - (top - 0.52)) / (zF - zN); // the bands run parallel to the stair pitch
  for (let b = 0; b < 13; b++) {
    const yb = top - 0.52 - b * 0.3, zEnd = Math.min(zF, zN + (yb - 0.45) / -slSlope), nSeg = 4;
    for (let j = 0; j < nSeg; j++) {
      const z1 = zN + ((zEnd - zN) * j) / nSeg, z2 = zN + ((zEnd - zN) * (j + 1)) / nSeg;
      B.beam(SX0 - 0.42, yb + slSlope * (z1 - zN), z1, SX0 - 0.42, yb + slSlope * (z2 - zN), z2, 0.36, b % 2 ? '#eef1f3' : '#b6c2cc', { cast: false, depth: 0.13 });
    }
  }
  const wallZ = (t) => zN + (zF - zN) * t; // (a point along the flank wall, 0 at the stair's top corner and 1 at its foot, so no post ever leaves the wall)
  for (const z of [0.03, 0.27, 0.53, 0.79, 0.98].map(wallZ)) {
    const ty = flankTop(z);
    absBox(B, SX0 - 0.67, 0.08, z - 0.16, SX0 - 0.27, ty + 0.02, z + 0.16, '#e9edf0'); // pale posts
  }
  // the steel handrail along the flank top: slim posts, top rail and mid rail following the pitch
  for (const z of [0.03, 0.33, 0.64, 0.95, 0.97].map(wallZ)) B.box(SX0 - 0.32, flankTop(z) - 0.1, z - 0.035, SX0 - 0.25, flankTop(z) + 1.02, z + 0.035, '#dfe5ea', { cast: false });
  for (const [h, w, col] of [[1.02, 0.07, '#eef1f4'], [0.56, 0.05, '#dfe5ea']]) B.beam(SX0 - 0.285, flankTop(zN) + h, zN, SX0 - 0.285, flankTop(zF) + h, zF, w, col, { cast: false });
  world.addPolygon([[SX0 - 0.55, zN], [SX0 + 0.05, zN], [SX0 + 0.05, zF], [SX0 - 0.55, zF]], 'tall'); // the flank wall
  // --- the east cheek: a slim curved pale wall whose top follows the stair, with a broad pale coping
  const zcN = stairTop(SX1), zcF = stairFoot(SX1);
  const cheekTop = (z) => { const t = Math.min(1, Math.max(0, (z - zcN) / (zcF - zcN))); return top + 0.95 - (top - FOOT_Y) * t; };
  const cx0 = SX1, cx1 = SX1 + 0.4, NCS = 12;
  for (let i = 0; i < NCS; i++) {
    const za = zcN + ((zcF - zcN) * i) / NCS, zb = zcN + ((zcF - zcN) * (i + 1)) / NCS, ta = cheekTop(za), tb = cheekTop(zb);
    B.face([cx0, 0.02, za], [cx0, ta - 0.12, za], [cx0, tb - 0.12, zb], [cx0, 0.02, zb], [-1, 0, 0], '#e9e3d5');
    B.face([cx1, 0.02, za], [cx1, ta - 0.12, za], [cx1, tb - 0.12, zb], [cx1, 0.02, zb], [1, 0, 0], '#efe9dc');
    B.face([cx0 - 0.06, ta, za], [cx1 + 0.06, ta, za], [cx1 + 0.06, tb, zb], [cx0 - 0.06, tb, zb], [0, 1, 0], '#f8f5ec');
    B.face([cx0 - 0.06, ta - 0.12, za], [cx0 - 0.06, ta, za], [cx0 - 0.06, tb, zb], [cx0 - 0.06, tb - 0.12, zb], [-1, 0, 0], '#f1ede2');
    B.face([cx1 + 0.06, ta - 0.12, za], [cx1 + 0.06, ta, za], [cx1 + 0.06, tb, zb], [cx1 + 0.06, tb - 0.12, zb], [1, 0, 0], '#f1ede2');
  }
  B.face([cx0, 0.02, zcN], [cx1, 0.02, zcN], [cx1, cheekTop(zcN), zcN], [cx0, cheekTop(zcN), zcN], [0, 0, -1], '#e9e3d5');
  B.face([cx0, 0.02, zcF], [cx1, 0.02, zcF], [cx1, cheekTop(zcF), zcF], [cx0, cheekTop(zcF), zcF], [0, 0, 1], '#e9e3d5');
  world.addPolygon([[cx0, zcN], [cx1 + 0.1, zcN], [cx1 + 0.1, zcF], [cx0, zcF]], 'tall'); // the cheek wall
  // --- four slim steel handrails down the stair: posts on the treads, top rail and mid rail following the pitch
  for (const hx of [1552, 1571, 1590, 1610]) {
    const zt = stairTop(hx), zb = stairFoot(hx), n = 12;
    const lineY = (z) => top + (FOOT_Y - top) * ((z - zt) / (zb - zt));
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const t = (i + 0.4) / (n + 0.8), z = zt + (zb - zt) * t, yb = surfY(hx, z), yr = lineY(z);
      B.box(hx - 0.04, yb, z - 0.04, hx + 0.04, yr + 1.02, z + 0.04, '#dde3e8', { cast: false });
      const cur = [hx, z, yr];
      if (prev) for (const [h, w, col] of [[1.02, 0.075, '#eef1f4'], [0.56, 0.05, '#dfe5ea']]) B.beam(prev[0], prev[2] + h, prev[1], cur[0], cur[2] + h, cur[1], w, col, { cast: false });
      prev = cur;
    }
  }
}

// ===========================================================================================================================
// The east plaza: the anchor, flagpoles, telescopes, benches, planters and lamps on the lake crescent.
// ===========================================================================================================================
function buildEastPlaza({ B, world, keepClear }) {
  const y = S + 0.06, dark = '#3b4a5c';
  // the great anchor on its stone plinth
  const ax = 2272, az = -646;
  B.geometry(GEO.cyl16, place(ax, S + 0.24, az, 2.5, 0.48, 2.5), C.stone);
  B.geometry(GEO.cyl16, place(ax, S + 0.52, az, 2.7, 0.1, 2.7), C.cream);
  B.box(ax - 1.2, S + 0.55, az + 1.65, ax + 1.2, S + 1.25, az + 1.72, gold, { cast: false }); // plaque
  B.beam(ax, S + 0.6, az, ax, S + 5.5, az, 0.36, dark);
  B.geometry(GEO.torus, place(ax, S + 5.9, az, 0.62, 0.62, 0.62, 0, 0, 0), dark);
  B.beam(ax - 1.75, S + 4.6, az, ax + 1.75, S + 4.6, az, 0.25, dark);
  for (const s of [-1, 1]) B.box(ax + s * 1.75 - 0.3, S + 4.3, az - 0.3, ax + s * 1.75 + 0.3, S + 4.9, az + 0.3, dark);
  const arm = [[-2.35, 2.45], [-2.1, 1.55], [-1.45, 0.9], [-0.55, 0.62], [0, 0.58], [0.55, 0.62], [1.45, 0.9], [2.1, 1.55], [2.35, 2.45]];
  for (let i = 0; i + 1 < arm.length; i++) B.beam(ax + arm[i][0], S + arm[i][1], az, ax + arm[i + 1][0], S + arm[i + 1][1], az, 0.32, dark);
  for (const s of [-1, 1]) B.obox(ax + s * 2.42, S + 2.72, az, 0.9, 0.58, 0.16, s * 0.55, dark);
  world.addCircle(ax, az, 2.6);
  // flagpoles along the lake edge of the fan: the Stars and Stripes and the Chicago flag, alternating
  const kinds = ['usa', 'chicago', 'usa', 'chicago', 'usa'];
  [[2295.5, -645], [2295.5, -652.5], [2295.5, -676.5], [2295.5, -692.5], [2295.5, -707.5]].forEach(([x, z], i) => { flag(B, x, z, kinds[i], y); world.addCircle(x, z, 0.34); });
  // telescopes looking out over the lake
  for (const [x, z] of [[2293.2, -658.5], [2293.2, -670], [2292.0, -688], [2289.8, -702.5]]) {
    B.box(x - 0.14, y, z - 0.14, x + 0.14, y + 1.05, z + 0.14, '#4a5a6a'); B.box(x - 0.26, y - 0.02, z - 0.26, x + 0.26, y + 0.08, z + 0.26, '#4a5a6a');
    B.beam(x - 0.55, y + 1.42, z, x + 0.62, y + 1.52, z, 0.24, '#53708a');
    B.box(x + 0.52, y + 1.38, z - 0.16, x + 0.72, y + 1.66, z + 0.16, '#35506a', { cast: false });
    world.addCircle(x, z, 0.45);
  }
  // benches facing the lake, planters, lamps
  bench(B, 2290.8, -663.5, Math.PI / 2, y); bench(B, 2290.8, -681.5, Math.PI / 2, y); bench(B, 2289.2, -695.5, 1.35, y);
  for (const [px, pz] of [[2278, -657], [2278.6, -677.5], [2276.5, -696]]) {
    B.box(px - 1.0, y, pz - 1.0, px + 1.0, y + 0.62, pz + 1.0, C.stone); B.box(px - 0.86, y + 0.62, pz - 0.86, px + 0.86, y + 0.7, pz + 0.86, '#5a4634', { cast: false });
    B.geometry(GEO.cyl8, place(px, y + 1.4, pz, 0.14, 1.5, 0.14), C.woodD, { cast: false });
    for (let k = 0; k < 5; k++) B.geometry(GEO.ico, place(px + Math.cos(k * 1.26) * 0.5, y + 2.35 + (k % 2) * 0.25, pz + Math.sin(k * 1.26) * 0.5, 0.72, 0.62, 0.72), k % 2 ? '#6f9a55' : '#5f8a4a', { cast: false, mass: true });
    world.addCircle(px, pz, 1.25);
  }
  for (const [x, z] of [[2293.8, -667.2], [2293.2, -684.6], [2290.6, -699.6], [2291.5, -650.2]]) { lamp(B, x, z, y, 4.2); world.addCircle(x, z, 0.2); }
}

// ===========================================================================================================================
// The gateway plaza on the city side: the fountain with its ring walk, the NAVY PIER gateway sign, the info tower, trees.
// ===========================================================================================================================
function buildGateway(ctx) {
  const { B, world, surface } = ctx, g = ctx.map.navyPier?.gateway ?? { x0: 1264, x1: 1338, z0: -696, z1: -641, fx: 1300.5, fz: -657.5, r: 10.4, ring: 13.8 };
  const { x0, x1, z0, z1, fx, fz } = g, y = S + 0.05, deep = PALETTE.water ?? '#3f8fb0';
  // pale stone paving over the plaza, and the lighter ring walk round the fountain
  B.extrude({ outer: rectRing(x0, z0, x1, z1), holes: [] }, S - 0.02, y, '#d9ccb5', '#c7baa3', { cast: false, surface: 'paving' }, { cast: false });
  surface.addPolygon({ outer: rectRing(x0, z0, x1, z1), holes: [] }, y);
  const ringW = circleRing(fx, fz, 14.2, 40), ringH = circleRing(fx, fz, 12.6, 40);
  B.extrude({ outer: ringW, holes: [ringH] }, y, y + 0.03, '#efe3cc', '#d9ccb5', { cast: false, surface: 'paving' }, { cast: false });
  surface.addPolygon({ outer: ringW, holes: [ringH] }, y + 0.03);
  for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; B.obox(fx + Math.cos(a) * 13.4, y + 0.02, fz + Math.sin(a) * 13.4, 1.6, 0.02, 0.14, -a, '#c9bba2', { cast: false }); }
  // the fountain basin: cream stone coping, water, two bowls and a jet
  B.geometry(GEO.cyl16, place(fx, S + 0.33, fz, 10.5, 0.66, 10.5), C.cream);
  B.geometry(GEO.cyl16, place(fx, S + 0.70, fz, 10.74, 0.14, 10.74), C.stone);
  B.geometry(GEO.cyl16, place(fx, S + 0.60, fz, 9.35, 0.06, 9.35), deep, { cast: false });
  B.geometry(GEO.cyl16, place(fx, S + 1.0, fz, 2.2, 0.8, 2.2), C.stone);
  B.geometry(GEO.cyl16, place(fx, S + 1.56, fz, 3.58, 0.26, 3.58), C.cream);
  B.geometry(GEO.cyl16, place(fx, S + 1.79, fz, 3.74, 0.12, 3.74), C.gold, { cast: false });
  B.geometry(GEO.cyl16, place(fx, S + 2.0, fz, 3.3, 0.05, 3.3), deep, { cast: false });
  B.geometry(GEO.cyl16, place(fx, S + 2.8, fz, 0.42, 1.6, 0.42), C.stone);
  B.geometry(GEO.cyl16, place(fx, S + 3.86, fz, 1.15, 0.24, 1.15), C.cream);
  B.geometry(GEO.cyl16, place(fx, S + 4.0, fz, 1.28, 0.1, 1.28), C.gold, { cast: false });
  const gy = groundAt(fx, fz), yw = gy + S + 0.66, yb = gy + S + 2.03; // (the basin is draped by groundAt; the water is a dynamic mesh)
  const arcs = [], pools = [{ x: fx, z: fz, r: 9.3, y: yw }, { x: fx, z: fz, r: 3.3, y: yb }];
  for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); arcs.push({ ax: fx + c * 8.4, ay: yw, az: fz + s * 8.4, bx: fx + c * 6.2, by: yw, bz: fz + s * 6.2, peak: 2.0, w: 0.16 }); }
  for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2 + 0.1, c = Math.cos(a), s = Math.sin(a); arcs.push({ ax: fx + c * 3.65, ay: yb, az: fz + s * 3.65, bx: fx + c * 5.3, by: yw, bz: fz + s * 5.3, peak: 0.32, w: 0.14 }); }
  const spots = [{ x: fx, y: yb, z: fz, r: 1.2 }, ...arcs.map((a) => ({ x: a.bx, y: a.by, z: a.bz, r: 0.75 }))];
  buildFountainWater(ctx, { x: fx, z: fz, jet: { y0: gy + S + 3.95, h: 8.4, r0: 0.38, r1: 0.8 }, arcs, spots, pools: [...pools, { x: fx, z: fz, r: 10.4, y: yw }], ground: gy + y + 0.02 });
  B.geometry(GEO.ico, place(fx, gy + S + 4.3, fz, 0.3, 0.28, 0.3), C.gold, { cast: false });
  world.addCircle(fx, fz, 10.9);
  // the gateway sign: two stone pylons and the lintel across the walk, lettered on both sides
  const gx = 1336.4, gz0 = -669.5, gz1 = -645.5;
  for (const pz of [gz0, gz1]) {
    B.box(gx - 0.75, S, pz - 0.75, gx + 0.75, S + 6.5, pz + 0.75, C.cream); B.box(gx - 0.95, S + 6.5, pz - 0.95, gx + 0.95, S + 6.95, pz + 0.95, C.stone);
    B.box(gx - 0.86, S, pz - 0.86, gx + 0.86, S + 1.0, pz + 0.86, C.stone);
    B.geometry(GEO.ico, place(gx, S + 7.22, pz, 0.26, 0.3, 0.26), PALETTE.lampHead ?? '#ffe6b0', { lit: true, cast: false });
    world.addBox(gx - 0.75, pz - 0.75, gx + 0.75, pz + 0.75);
  }
  B.box(gx - 1.05, S + 5.15, gz0, gx + 1.05, S + 6.95, gz1, C.cream);
  B.box(gx - 1.25, S + 6.95, gz0 - 0.25, gx + 1.25, S + 7.22, gz1 + 0.25, C.stone);
  const gd = new Dress({
    name: 'gateway-sign', W: 1024, H: 128, glow: 0.5, bg: C.cream, regions: atlas(1024, 128, [['s', 24, 1.8, 0, 36]]),
    paint: { s(gp, emit) { if (emit) { label(gp, 'NAVY PIER', 12, 0.95, 1.2, '#fff0c4', { spacing: 0.26 }); return; } fill(gp, C.cream, 0, 0, 24, 1.8); fill(gp, C.shade, 0, 0, 24, 0.14); fill(gp, C.shade, 0, 1.66, 24, 0.14); gp.strokeStyle = C.brickD; gp.lineWidth = 0.07; gp.strokeRect(0.22, 0.24, 23.56, 1.32); label(gp, 'NAVY PIER', 12, 0.95, 1.18, C.navy, { spacing: 0.26 }); } },
  });
  const Fgw = west(gx - 1.05, gz0, gz1, gx + 1), Wgw = wall(B, Fgw, gd);
  Wgw.skin('s', (t, yy) => [t, yy - (S + 5.15)], rectPts(12, 24, S + 5.15, S + 6.95), [], -0.1, 0.04, C.cream);
  const Fge = east(gx + 1.05, gz0, gz1, gx - 1), Wge = wall(B, Fge, gd);
  Wge.skin('s', (t, yy) => [t, yy - (S + 5.15)], rectPts(12, 24, S + 5.15, S + 6.95), [], -0.1, 0.04, C.cream);
  ctx.dynamic.push(gd.build());
  // the info tower at the plaza's north-east corner, its blue beacon lit after dark
  const ix = 1338.6, iz = -690.5;
  B.geometry(GEO.cyl16, place(ix, S + 0.25, iz, 1.75, 0.5, 1.75), C.stone);
  B.geometry(GEO.cyl16, place(ix, S + 3.85, iz, 1.25, 6.8, 1.25), '#d7dde3');
  B.geometry(GEO.cyl16, place(ix, S + 4.55, iz, 1.32, 2.5, 1.32), '#4f7b8e', { cast: false, lit: '#ffd38c' });
  B.geometry(GEO.cyl16, place(ix, S + 7.42, iz, 1.95, 0.34, 1.95), navy);
  B.geometry(GEO.cyl16, place(ix, S + 7.85, iz, 0.42, 0.7, 0.42), '#cfd6dc');
  B.geometry(GEO.ico, place(ix, S + 8.45, iz, 0.42, 0.42, 0.42), '#57c8ff', { lit: '#63d0ff', cast: false });
  B.beam(ix, S + 8.7, iz, ix, S + 9.7, iz, 0.05, steel, { cast: false });
  world.addCircle(ix, iz, 1.55);
  B.box(ix - 1.4, S + 2.85, iz - 1.2, ix - 1.18, S + 3.6, iz + 1.2, navy);
  const id = new Dress({ name: 'info-sign', W: 256, H: 64, glow: 0.5, bg: navy, regions: atlas(256, 64, [['s', 2.4, 0.7, 0, 40]]), paint: { s(gp, emit) { if (emit) { label(gp, 'INFO', 1.2, 0.36, 0.44, '#ffe9b8', { spacing: 0.14 }); return; } fill(gp, navy, 0, 0, 2.4, 0.7); label(gp, 'INFO', 1.2, 0.36, 0.42, C.cream, { spacing: 0.14 }); } } });
  const Fi = west(ix - 1.4, iz - 1.2, iz + 1.2, ix), Wi = wall(B, Fi, id);
  Wi.skin('s', (t, yy) => [t, yy - (S + 2.9)], rectPts(1.2, 2.4, S + 2.9, S + 3.6), [], -0.06, 0.03, navy);
  ctx.dynamic.push(id.build());
  // trees, flower beds, lamps and benches round the ring
  const tr = [[1270, -692], [1270, -646], [1329, -644], [1269, -668], [1331, -676], [1326, -687]];
  tr.forEach(([tx, tz], i) => { treeAt(B, tx, tz, S + 0.04, treeRng(i + 31), { scale: 1.12 }); world.addCircle(tx, tz, 0.5); });
  for (const [bx, bz] of [[1280, -688.5], [1320, -688.5], [1280, -645.5], [1320.5, -645.5]]) {
    B.box(bx - 2.2, S + 0.04, bz - 1.6, bx + 2.2, S + 0.56, bz + 1.6, C.stone); B.box(bx - 2.0, S + 0.56, bz - 1.4, bx + 2.0, S + 0.64, bz + 1.4, '#5a4634', { cast: false });
    for (let k = 0; k < 14; k++) B.geometry(GEO.ico, place(bx - 1.7 + (k % 7) * 0.56, S + 0.86, bz - 0.8 + Math.floor(k / 7) * 1.5, 0.3, 0.24, 0.3), ['#e04a6a', '#f2c94c', '#f4f0f6', '#ff8a4c'][k % 4], { cast: false, mass: true });
    world.addBox(bx - 2.2, bz - 1.6, bx + 2.2, bz + 1.6);
  }
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + Math.PI / 8, lx = fx + Math.cos(a) * 15.7, lz = fz + Math.sin(a) * 15.7, ll = Math.abs(Math.sin(a)) > 0.93 || Math.abs(Math.cos(a)) > 0.93 ? 0.86 : 1; if (lz > z1 - 0.6) continue; lamp(B, lx, lz, S + 0.05, 4.1); world.addCircle(lx, lz, 0.2); }
  for (const a of [40, 140, 220, 320]) { const r = (a * Math.PI) / 180, bxx = fx + Math.cos(r) * 15.5, bzz = fz + Math.sin(r) * 15.5; bench(B, bxx, bzz, Math.atan2(fx - bxx, fz - bzz), S + 0.05); world.addCircle(bxx, bzz, 0.6); }
}

// ===========================================================================================================================
// Lamps and benches along the two boardwalks.
// ================================================================================================---------------------------
function buildDockFurniture({ B, world }) {
  const y = S + 0.06;
  for (const x of [1400, 1495, 1590, 1690, 1790, 1860, 1945, 2060]) { const z = southOut(x) - 0.82; lamp(B, x, z, y, 4.1); world.addCircle(x, z, 0.2); }
  for (const x of [1462, 1640, 1760, 1875, 2040]) { const z = southOut(x) - 1.05; bench(B, x, z, 0, y); world.addCircle(x, z, 0.6); }
  for (const x of [1425, 1525, 1625, 1725, 1825, 1925, 2025, 2082]) { const z = northOut(x) + 0.82; lamp(B, x, z, y, 4.1); world.addCircle(x, z, 0.2); }
  for (const x of [1470, 1670, 1860, 1975]) { const z = northOut(x) + 1.05; bench(B, x, z, Math.PI, y); world.addCircle(x, z, 0.6); }
  // a line of low planters along the north walk between the theatre and the garage
  for (const x of [1752, 1772, 1792]) B.box(x - 1.4, y, northIn(x) - 1.1, x + 1.4, y + 0.55, northIn(x) - 0.1, C.stone, { cast: false });
}

// ===========================================================================================================================
// The pier's ground works, its props and its people (executed after the landmarks, before the crowd is built).
// ===========================================================================================================================
/** How busy the pier is at a spot, against a busy shopping street (1): that on the south side from the city to the grand
 *  stair, some people up on the terrace and at the gateway, few along the north side and further out. */
function pierBusy(x, z) {
  const FEW = 0.2, BUSY = 1.4; // (Dock Street's one boardwalk carries about what a street's two sidewalks do)
  if (x < 1346) return 0.5; // the gateway plaza
  if (z > zAt(DOCK_C, x) - 14) return BUSY - (BUSY - FEW) * Math.min(1, Math.max(0, (x - SX1) / 60)); // Dock Street, thinning out past the stair
  if (x > T_X0 && x < T_X1 && z > -692) return 0.4; // the terrace
  return FEW;
}

export function buildNavyPier(ctx) {
  ctx.pierBusy = pierBusy;
  ctx.onTerrace = (x, z, r = 0.45) => x > T_X0 && x < T_X1 && z > -692 && z < -612 && ctx.surface.heightAt(x, z) > TERRACE_TOP - 0.01 && !ctx.world.hits(x, z, r);
  buildDecks(ctx);
  buildCarousel(ctx);
  buildTerrace(ctx);
  buildEastPlaza(ctx);
  buildGateway(ctx);
  buildDockFurniture(ctx);
  const { map } = ctx, g = map.navyPier?.gateway ?? { fx: 1300.5, fz: -657.5 };
  // --- designed walk lines for the sidewalk crowd (how busy each is: pierBusy) ---
  ctx.crowdWalks = [
    { pts: sampleX(1372, 2096, 6, (x) => [x, southDeckMid(x)]), closed: false }, // South Dock boardwalk
    { pts: sampleX(1374, 2096, 14, (x) => [x, northDeckMid(x)]), closed: false }, // North Dock boardwalk
    { pts: circleRing(1558.7, -662, 22.0, 44), closed: true }, // the wheel plaza
    { pts: [[2134, -718.8], [2150, -719.4], [2185, -720.4], [2215, -721.0], [2245, -720.0], [2265, -716.0], [2280, -705.0], [2286.5, -690.0], [2286.5, -670.0], [2281.0, -652.0], [2270.0, -642.0], [2252.0, -635.8], [2200.0, -632.9], [2142.0, -632.3]], closed: false }, // the east crescent
    { pts: circleRing(g.fx, g.fz, 13.8, 36), closed: true }, // the gateway fountain ring
    { pts: [[g.fx + 13.6, g.fz], [1318, g.fz], [1341.5, g.fz]], closed: false }, // east spur to N Streeter Dr
    { pts: [[g.fx - 13.6, g.fz], [1270, g.fz]], closed: false }, // west spur
    { pts: [[g.fx, g.fz - 13.6], [g.fx, -688], [1310, -690], [1338, -690]], closed: false }, // north spur to the info tower
    { pts: [[g.fx, g.fz + 13.6], [g.fx + 0.5, -636], [g.fx + 3, -626]], closed: false }, // south spur into the gardens
  ];
  // --- linger spots ([x, z, radius, facing yaw, people at full flow, hour curve, season]) ---
  const DAY = [[0, 0.03], [6, 0.04], [8, 0.18], [10, 0.5], [12.5, 0.85], [15, 0.8], [17.5, 0.7], [19, 0.55], [20.5, 0.4], [22, 0.18], [23.5, 0.05], [24, 0.03]];
  const EVE = [[0, 0.08], [5, 0.05], [8, 0.1], [11, 0.3], [14, 0.55], [17, 0.65], [18.5, 0.85], [19.5, 1], [20.5, 0.8], [22, 0.9], [23, 0.55], [24, 0.08]];
  const FOUNT = [[0, 0.04], [6, 0.04], [8, 0.2], [10, 0.5], [12.5, 0.8], [15, 0.75], [18, 0.85], [20.2, 1], [21.5, 0.7], [23, 0.2], [24, 0.04]];
  const SHOW = [[0, 0.03], [10, 0.04], [16.5, 0.1], [18.25, 0.55], [19.25, 0.95], [20.25, 1], [21.25, 0.7], [22.25, 0.35], [23.25, 0.08], [24, 0.03]];
  const BAR = [[0, 0.1], [1.5, 0.05], [6, 0.03], [11, 0.15], [12.5, 0.5], [15, 0.75], [17.5, 0.9], [19.5, 1], [21, 0.85], [22.5, 0.6], [23.5, 0.3], [24, 0.1]];
  const fx = g.fx, fz = g.fz, P2 = Math.PI / 2;
  // (past the terrace, half as many at each)
  const sp = (x, z, r, yaw, cap, curve, season = null) => ({ x, z, r, yaw, cap: x > T_X1 ? Math.ceil(cap / 2) : cap, curve, season, w: [0.3, 0, 0.55, 0, 0, 1] });
  ctx.crowdSpots = [
    // the wheel: queue at the ticket window, photographs and the funnel-cake cart
    sp(1567.6, -662.2, 1.15, P2, 8, EVE, 'summer'), sp(1567.6, -664.0, 1.0, P2, 5, DAY, 'summer'),
    sp(1548.3, -670.4, 2.0, 0.75, 5, DAY), sp(1546.0, -650.6, 1.7, 0.55, 4, DAY, 'summer'),
    // the carousel
    sp(1528.6, -643.0, 1.5, -0.6, 5, DAY), sp(1514.4, -644.2, 1.3, 0.62, 4, DAY),
    // the gateway fountain ring: four groups looking at the water, the sign and the info tower
    ...[[45, 5], [135, 5], [225, 5], [315, 5]].map(([deg, cap]) => { const a = (deg * Math.PI) / 180, x = fx + Math.cos(a) * 12.9, z = fz + Math.sin(a) * 12.9; return sp(x, z, 1.25, Math.atan2(fx - x, fz - z), cap, FOUNT); }),
    sp(1332.4, -657.5, 1.2, P2, 3, DAY), sp(1336.2, -689.8, 1.15, P2, 3, DAY),
    // the family pavilion doors, the glass house doors, the stage after the show
    sp(1408.3, -611.2, 2.3, Math.PI, 6, DAY), sp(1466, -627.2, 1.7, Math.PI, 5, DAY),
    sp(1620, -636.9, 2.4, Math.PI, 7, SHOW, 'summer'),
    // the South Dock: the shore cafe, the skyline views by the rail
    sp(1450, -589, 1.0, Math.atan2(1437 - 1450, 0.5), 4, DAY, 'summer'), // the shore cafe's tables, on the boardwalk east of it
    sp(1500, -587.4, 1.15, 0, 4, DAY, 'summer'), sp(1720, -592.05, 1.15, 0, 4, EVE, 'summer'), sp(1930, -596.6, 1.15, 0, 4, DAY), sp(2060, -603.0, 1.1, 0, 4, EVE),
    // the beer garden and ballroom doors by Lakeview Terrace, the gable steps
    sp(2127, -655, 3.0, null, 9, BAR, 'summer'), sp(2142, -651, 2.8, null, 8, BAR, 'summer'), sp(2156, -656, 2.4, null, 6, BAR, 'summer'), sp(2136, -643.5, 1.9, null, 5, DAY, 'summer'),
    sp(2184, -642.2, 2.0, Math.PI, 5, DAY), sp(2217, -646.0, 2.2, Math.PI, 8, SHOW),
    // the east plaza: the anchor, the telescopes, the lake views
    sp(2277.3, -650.2, 1.5, Math.atan2(2272 - 2277.3, -646 + 650.2), 5, DAY),
    sp(2291.3, -658.5, 0.6, P2, 2, EVE), sp(2291.3, -670, 0.6, P2, 2, EVE), sp(2290.0, -688, 0.6, P2, 2, EVE),
    sp(2282, -663.5, 1.5, P2, 4, DAY, 'summer'), sp(2268, -720.2, 1.5, 2.35, 5, EVE),
  ];
}


