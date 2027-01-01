// contemporary-art.js — the Museum of Contemporary Art (220 E Chicago; Josef Paul Kleihues, 1996), after photos and OSM's outline.
// A plain square block of grey-brown cast-aluminium panels on a one-storey limestone base, under a thin flat roof edge. Its west
// front steps back twice to a tall wall of glass, and a broad flight of steps climbs to it from the plaza between two plinths.
// Behind, toward the park, its sculpture garden: a raised lawn. The steps, plinths, glass wall's grid, door canopy and roof edge
// are shapes; the panels, seams and the other windows are paint (facade-kit.js). No name, no real artworks: the banners and the
// sculptures are made up. The north side and the roof lights are guesses (no photo).
// The bake has no building here, only Lake Shore Park's lawn over the whole block: prepContemporaryArt cuts it back.
import { Dress, band, fill, rectPts, ringOut, sashes } from './facade-kit.js';
import { front, hash, pack } from './loop-kit.js';
import { SLAB_H, inRing, mulberry32 } from './mapData.js';
import { PALETTE } from './materials.js';
import { treeAt } from './trees.js';

const ALU = '#c4b9a7', SEAM = '#a3978a', LIME = '#d8ccb6', LIME_DK = '#b9ac95', STEP = '#d0cac0', RISER = '#968f86', EDGE = '#5d564f', FRAME = '#8f867c', IRON = '#35333a', ROOF = '#a7a19a';
const H = 22.4, BASE = 5; // the roof, the limestone storey (and the top of the steps)
// the outline, from the north-west corner down the front, then round (each edge left to right as seen from outside)
const RING = [[387.5, -1302.4], [387.6, -1293.4], [396.2, -1293.5], [396.3, -1286.1], [404, -1286.2], [404.2, -1263.7], [396.6, -1263.6], [396.7, -1256.3], [387.9, -1256.2], [388, -1246], [446.1, -1247.1], [445.1, -1303.1]];
const PLINTHS = [[[387.6, -1293.5], [396.4, -1293.6], [396.4, -1286.1], [387.6, -1286]], [[387.9, -1263.7], [396.8, -1263.6], [396.8, -1256.2], [387.9, -1256.1]]];
const STEPS = [[387.5, -1286.1], [404.1, -1286.2], [404.2, -1263.7], [387.8, -1263.6]];
const GARDEN = [[449.5, -1301], [499, -1301.8], [499.8, -1249], [450.4, -1248.2]], PARK_X = 503; // the garden; where the public park starts

// --- the paint -------------------------------------------------------------------------------------------------------------
const UP = H - BASE, ROW = UP / 4;
const REGION = pack(512, 1024, { alu: [7.5, UP, 16], ribbon: [7.5, UP, 16], glA: [3.74, UP, 24], glB: [3.74, UP, 24], doors: [7.48, ROW, 28], shop: [8, 3.6, 28], base: [7.5, BASE, 16], banA: [5.6, 3, 28], banB: [5.6, 3, 28] });
/** The panels: big squares between pairs of thin seams. */
function panels(g) {
  fill(g, ALU, -1, -1, 10, UP + 2);
  for (let x = 0; x <= 7.5; x += 3.75) for (const d of [-0.26, 0.2]) fill(g, SEAM, x + d, -1, 0.07, UP + 2);
  for (let j = 0; j <= 4; j++) for (const d of [-0.26, 0.2]) fill(g, SEAM, -1, j * ROW + d, 10, 0.07);
}
const glass = (seed) => (g, emit) => { for (let j = 0; j < 4; j++) sashes(g, emit, { y: j * ROW, w: 3.74, h: ROW, cols: 2, rows: 2, frame: FRAME, bar: 0.1, f: hash(j, seed, 3) < 0.7 ? 0.8 : 0.35, top: '#33485c', foot: '#7d9bb0' }); };
const PAINT = {
  alu(g, emit) { if (!emit) panels(g); },
  ribbon(g, emit) { if (!emit) panels(g); for (const x of [0.4, 4.15]) sashes(g, emit, { x, y: 3 * ROW + 0.5, w: 2.95, h: ROW - 1.1, cols: 2, rows: 2, frame: FRAME, bar: 0.1, f: 0.5 }); },
  glA: glass(1), glB: glass(5),
  doors(g, emit) { for (let k = 0; k < 4; k++) sashes(g, emit, { x: k * 1.87, w: 1.87, h: ROW, cols: 1, rows: 1, frame: '#c3c1bd', bar: 0.16, f: 1, top: '#3d4550', foot: '#5f6d78' }); if (!emit) fill(g, '#c3c1bd', 0, 2.7, 7.48, 0.2); },
  shop(g, emit) { sashes(g, emit, { w: 8, h: 3.6, cols: 4, rows: 1, frame: '#6d675f', bar: 0.12, f: 0.95 }); if (!emit) fill(g, '#6d675f', 0, 2.75, 8, 0.12); },
  base(g, emit) { if (emit) return; fill(g, LIME, -1, -1, 10, 7); for (const y of [1.66, 3.33]) fill(g, LIME_DK, -1, y, 10, 0.05); for (const x of [0, 3.75]) fill(g, LIME_DK, x, -1, 0.05, 7); },
  // two banners for shows that never were: flat shapes
  banA(g, emit) { fill(g, emit ? '#000' : '#e9553c', 0, 0, 5.6, 3); if (emit) return; g.fillStyle = '#f6efe0'; g.beginPath(); g.arc(1.8, 1.5, 1.1, 0, Math.PI * 2); g.fill(); fill(g, '#232a45', 1.8, 0.4, 1.1, 2.2); fill(g, '#f4c13d', 3.6, 0, 0.8, 3); fill(g, '#f6efe0', 4.4, 1.5, 1.2, 1.5); },
  banB(g, emit) { fill(g, emit ? '#000' : '#f4c13d', 0, 0, 5.6, 3); if (emit) return; for (let k = 0; k < 3; k++) { g.fillStyle = ['#232a45', '#e9553c', '#2f8f8a'][k]; g.beginPath(); g.arc(1.1 + k * 1.7, 0.7, 1.05, 0, Math.PI); g.fill(); } fill(g, '#f6efe0', 0, 2.2, 5.6, 0.35); },
};

/** The part of a ring east of x. */
const eastOf = (ring, x) => ring.flatMap((p, i) => { const q = ring[(i + 1) % ring.length], a = p[0] >= x, b = q[0] >= x, m = [x, p[1] + ((q[1] - p[1]) * (x - p[0])) / (q[0] - p[0] || 1)]; return a ? (b ? [p] : [p, m]) : b ? [m] : []; });
const middle = (o) => [o.reduce((s, p) => s + p[0], 0) / o.length, o.reduce((s, p) => s + p[1], 0) / o.length];

/** Before the build: the lawn stops at the park (city.js buildTrees still deals its trees as it did, planting those left
 *  standing on it), the bake's flower bed and lawn on the garden go, and the museum joins the landmarks. */
export function prepContemporaryArt(map) {
  const lawn = map.parks?.find((p) => inRing(...middle(RING), p.outer) && p.name === 'Lake Shore Park');
  if (!lawn) return null; // (not this map)
  const outer = eastOf(lawn.outer, PARK_X);
  for (const p of map.parks) if (p !== lawn && (inRing(...middle(p.outer), GARDEN) || inRing(525, -1276, p.outer))) p.phantom = true; // (and the lawn on the tennis courts: lake-shore-park.js)
  for (const g of map.gardens ?? []) if (inRing(...middle(g.outer), GARDEN)) g.phantom = true;
  lawn.phantom = true; lawn.standing = outer;
  map.parks.push({ outer, holes: [], name: lawn.name, bare: true });
  const lm = { id: 'contemporary-art', kind: 'contemporaryart', name: 'Museum of Contemporary Art', x: 417, z: -1275, outlines: [RING], H };
  (map.landmarks ??= []).push(lm);
  return lm;
}

const o = { cast: false }, plain = { style: 0, color: ALU };
export function buildContemporaryArt(ctx) {
  const { B, world, occluders, keepClear } = ctx, dress = new Dress({ name: 'contemporary-art-dress', W: 512, H: 1024, regions: REGION, paint: PAINT, glow: 0.5, bg: ALU });
  const edge = (i) => { const p = RING[i], q = RING[(i + 1) % RING.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); return front(B, dress, p, q, [(p[0] + q[0]) / 2 + (q[1] - p[1]) / l, (p[1] + q[1]) / 2 - (q[0] - p[0]) / l]); };
  const tiled = (W, region, t0, t1, y0, y1) => { const n = Math.max(1, Math.round((t1 - t0) / 7.5)), s = (t1 - t0) / n; for (let k = 0; k < n; k++) W.panel(typeof region === 'string' ? region : region(k), t0 + k * s, t0 + (k + 1) * s, y0, y1); };
  B.building({ outer: ringOut(RING, -0.6), holes: [] }, 0, H - 0.1, ALU, plain, ROOF);
  band(B, RING, 0.85, H - 0.35, H, EDGE, o);
  B.extrude({ outer: RING, holes: [] }, H - 0.12, H - 0.01, ROOF, EDGE, o);

  /** The limestone storey over t0 … t1, with glass in it at `at` (its middle), w wide. */
  const base = (W, t0, t1, at = [], w = 7.4) => { const holes = at.map((c) => rectPts(c, w, SLAB_H, 3.7)); W.panel('base', t0, t1, 0, BASE, 0, holes, -0.5, LIME); at.forEach((c, k) => W.pane('shop', holes[k], c, w, SLAB_H, 3.7, -0.45)); };
  /** A wall of glass, six by four, between t0 and t1: the grid stands out from it. */
  const glazed = (W, t0, t1) => {
    const s = (t1 - t0) / 6; for (let k = 0; k < 6; k++) W.panel(k % 2 ? 'glB' : 'glA', t0 + k * s, t0 + (k + 1) * s, BASE, H);
    for (let k = 0; k <= 6; k++) W.rib(Math.max(t0, t0 + k * s - 0.3), Math.min(t1, t0 + k * s + 0.3), BASE, H, 0, 0.35, ALU, o);
    for (let j = 1; j <= 4; j++) W.sill(t0, t1, BASE + j * ROW - (j === 4 ? 0.8 : 0.35), BASE + j * ROW + (j === 4 ? 0 : 0.35), 0, 0.3, ALU);
  };
  // the front: the outer blocks with glass at the street, the two steps back, the glass wall with its doors
  for (const i of [0, 8]) { const W = edge(i); base(W, 0, W.len, [W.len / 2]); W.panel('alu', 0, W.len, BASE, H); }
  for (const i of [1, 2, 3, 5, 6, 7]) { const W = edge(i); W.panel('alu', 0, W.len, BASE, H); }
  const F = edge(4), c = F.len / 2; glazed(F, 0, F.len);
  F.panel('doors', c - 3.44, c + 3.44, BASE, BASE + ROW - 0.35, 0.36); F.box(c - 4.3, c + 4.3, BASE + ROW - 0.4, BASE + ROW - 0.1, 0.3, 1.9, FRAME, { bottom: true });
  // the sides: high windows toward the back; the garden side has a wall of glass in its middle
  const S = edge(9), N = edge(11), E = edge(10), g0 = (E.len - 22.4) / 2;
  base(S, 0, 14.6, [4.4]); tiled(S, 'base', 14.6, S.len, 0, BASE); tiled(S, (k) => (k > 2 ? 'ribbon' : 'alu'), 0, S.len, BASE, H);
  tiled(N, 'base', 0, N.len, 0, BASE); tiled(N, (k) => (k < 5 ? 'ribbon' : 'alu'), 0, N.len, BASE, H);
  tiled(E, 'base', 0, g0, 0, BASE); tiled(E, 'base', g0 + 22.4, E.len, 0, BASE); base(E, g0, g0 + 22.4, [g0 + 3.9, g0 + 11.2, g0 + 18.5], 6.6);
  tiled(E, 'alu', 0, g0, BASE, H); tiled(E, 'alu', g0 + 22.4, E.len, BASE, H); glazed(E, g0, g0 + 22.4);

  // the plinths with a banner each, the steps between them, the rails
  PLINTHS.forEach((outer, k) => {
    B.extrude({ outer, holes: [] }, 0, BASE, STEP, LIME);
    const W = front(B, dress, k ? outer[0] : outer[0], k ? outer[3] : outer[3], outer[1]); W.panel(k ? 'banB' : 'banA', W.len / 2 - 2.8, W.len / 2 + 2.8, 1.1, 4.1, 0.08);
    const rail = [outer[0], outer[3]].map(([x, z], i) => [x + 0.3, z + (i ? -0.3 : 0.3)]);
    B.beam(rail[0][0], BASE + 1, rail[0][1], rail[1][0], BASE + 1, rail[1][1], 0.08, IRON, o);
    for (let i = 0; i <= 4; i++) { const f = i / 4; B.beam(rail[0][0], BASE, rail[0][1] + (rail[1][1] - rail[0][1]) * f, rail[0][0], BASE + 1, rail[0][1] + (rail[1][1] - rail[0][1]) * f, 0.06, IRON, o); }
  });
  const n0 = 5.4, n1 = 16.4, K = 20, L = F.len, rise = (BASE - SLAB_H) / K, run = (n1 - n0) / (K - 1), tread = [], riser = [], up = [0, 1, 0], out = [0, 0, 1];
  const quad = (T, a, b, c, d, m) => T.push([a, b, c, m], [a, c, d, m]);
  quad(tread, [0, BASE, 0], [L, BASE, 0], [L, BASE, n0], [0, BASE, n0], up);
  for (let k = 0; k < K; k++) {
    const y = BASE - k * rise, n = n0 + k * run; quad(riser, [0, y - rise, n], [L, y - rise, n], [L, y, n], [0, y, n], out);
    if (k < K - 1) quad(tread, [0, y - rise, n], [L, y - rise, n], [L, y - rise, n + run], [0, y - rise, n + run], up);
  }
  F.soup(tread, STEP, o); F.soup(riser, RISER, o);
  for (const t of [L / 3, (2 * L) / 3]) {
    B.beam(...F.at(t, BASE + 0.95, n0), ...F.at(t, SLAB_H + 1.1, n1), 0.09, IRON, o);
    for (let i = 0; i <= 4; i++) { const f = i / 4, n = n0 + (n1 - n0) * f, y = BASE + (SLAB_H - BASE) * f; B.beam(...F.at(t, y, n), ...F.at(t, y + 1, n), 0.07, IRON, o); }
  }
  // four long roof lights over the top galleries
  for (const z of [-1296, -1289, -1260, -1253]) {
    const a = 408, b = 438, w = 1.7, y = H, r = y + 1.3;
    for (const s of [-1, 1]) B.face([a, y, z + s * w], [b, y, z + s * w], [b, r, z], [a, r, z], [0, 0.8, s * 0.6], '#cfd8dc', o);
    for (const [x, s] of [[a, -1], [b, 1]]) B.face([x, y, z - w], [x, y, z + w], [x, r, z], [x, r, z], [s, 0, 0], FRAME, o);
  }

  // the garden: a raised lawn in a low limestone wall, two abstract pieces on it, trees round it and along Chicago Ave
  B.extrude({ outer: GARDEN, holes: [] }, 0, SLAB_H + 0.5, LIME, LIME, o); const lawn = ringOut(GARDEN, -0.5);
  B.extrude({ outer: lawn, holes: [] }, SLAB_H + 0.45, SLAB_H + 0.56, PALETTE.grass, PALETTE.grass, { cast: false, surface: 'lawn' }, o);
  const y = SLAB_H + 0.5; B.box(466, y, -1284, 467.4, y + 4.6, -1282.6, '#c8452f'); B.box(466, y + 3.4, -1282.6, 467.4, y + 4.6, -1278.2, '#c8452f'); B.box(466, y, -1279.4, 467.4, y + 3.4, -1278.2, '#c8452f');
  for (const [x, z, h] of [[483, -1266, 3.2], [485.2, -1264.4, 2.2], [481.6, -1263.4, 1.3]]) B.box(x - 0.8, y, z - 0.8, x + 0.8, y + h, z + 0.8, '#4d5560');
  const rng = mulberry32(220);
  for (const [x, z, h] of [[455, -1296, y], [470, -1297, y], [486, -1296.5, y], [494, -1284, y], [495, -1254, y], [478, -1253, y], [457, -1254, y], [402, -1240.6, SLAB_H], [415, -1240.4, SLAB_H], [428, -1240.2, SLAB_H], [441, -1240, SLAB_H], [381.5, -1249, SLAB_H], [381.3, -1300, SLAB_H]]) { treeAt(B, x, z, h, rng); world.addCircle(x, z, 0.4); }

  for (const p of [RING, ...PLINTHS, STEPS, GARDEN]) { world.addPolygon(p); keepClear.push({ poly: p }); }
  occluders.push({ minX: 387, maxX: 446.5, minY: 0, maxY: H, minZ: -1303.5, maxZ: -1246 });
  (ctx.dynamic ??= []).push(dress.build());
}
