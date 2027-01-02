// riverfront-store.js — the glass store on the river at Michigan Avenue (OSM way 685480593) and the river walk it stands on,
// after photos, the USGS aerial and OSM's outlines. From the plaza it is one tall glass storey under a thin silver roof that
// reaches well out past the walls; on the river side it is two, standing on a terrace a storey down. A flight of steps comes
// down its west side, narrow at the plaza and twice as wide at the foot (its west wall follows the avenue's sidewalk), a
// straight one down its east side. The walk (DuSable Founder's Way) runs from the Michigan Avenue bridge's tower on the west
// to just short of the Columbus Drive bridge on the east (user, 2027-01-02): below the plaza in front of the Equitable
// Building, arches in its wall; out into a planted plaza, rows of trees in beds round a compass rose, with a stair up to the
// street; and on below the car park. Nothing goes under the Michigan Avenue bridge, and the Wrigley Building across it stands
// straight on the river. The real walk is roofed by the plaza at the Equitable Building: open here. All of it can be driven.
// Shapes: the roof, the steps, the walls, piers and rails. Paint (facade-kit.js): the glass, in the same muted panes as the
// other landmarks', nothing to be made out behind it (user: see-through panes only showed an empty box). Just the shell, no
// name or sign. The bake had a 33 m block on a level bank, and the planted plaza as a lawn at street level: prepRiverfront
// cuts the walk and steps out of the land and its sidewalk slab (`cut`, drawn by city.js buildTerrain / buildBlocks).
// Everything down there is `sunk`.
import * as THREE from 'three';
import { Dress, fill } from './facade-kit.js';
import { front, pack } from './loop-kit.js';
import { WINTER } from './calendar.js';
import { SLAB_H as S, WATER_Y, mulberry32 } from './mapData.js';
import { stop, strolls } from './park-crowds.js';
import { inRing } from './ring.js';
import { drapeY, groundAt } from './terrain.js';
import { treeAt } from './trees.js';

const ID = 685480593, LOW = -2.8, CEIL = 5, LIP = 5.3, H = 6.3; // the terrace (the ground falls 1.6 m towards the car park: any lower and it floods there); the ceiling; the roof's edge (underside), its top
const SNOW = '#e9ebf2', SILVER = WINTER ? SNOW : '#c6cbd0', EDGE = '#dde1e4', WOOD = '#d9c6a4', PAVE = WINTER ? SNOW : '#d9cdb5';
const TREAD = WINTER ? '#e2e2e6' : '#d8cfbe', RISER = WINTER ? '#c9c6c6' : '#c8bda9', STONE = '#cbbfa8', CAP = '#e0d6c1', IRON = '#35363f', BENCH = '#a98158', ARCH = '#8f8676', GREEN = WINTER ? SNOW : '#6b9a40', LANTERN = '#fff2c6';
const X0 = 212.7, X1 = 240.9, Z0 = -421.2, Z1 = -397, IN = 0.7; // the glass walls (the land's cut runs IN inside them)
const EAST = 245.9, HEAD_Z = -419.5, FOOT_Z = -402.6, E_HEAD = -419, E_FOOT = -404;
// the wall on the land side: west, from the head of the west steps round behind the bridge tower to the water; east, from the head of the east steps along to the walk's end
const WEST = [[202.2, HEAD_Z], [199.6, -412.5], [196.2, -406.6], [191.8, -402], [186, -398], [182.8, -392], [182.3, -383.4], [189.6, -382]];
const WALL = [[EAST, E_HEAD], [EAST, -397.6], [252, -396.6], [281, -390.6], [296, -387.6], [307, -388.3], [328, -389.3], [346, -390.3], [389.5, -391]];
const WALL2 = [[395.5, -391], [395.5, -366.6], [397.9, -366.4], [446, -360.9], [446, -351.28]];
// the water's edge, west to east
const QUAY = [[189.6, -382], [201.4, -388.2], [205.3, -389.9], [210.4, -391.5], [216.4, -392.7], [222.7, -393.4], [229.5, -393.4], [234.6, -393.1], [244.3, -391.7], [247.4, -391.2], [280.5, -383.8], [294.1, -380.7], [309.8, -377], [327.7, -372.2], [383.6, -358.5], [396.6, -356.9], [407.5, -355.6], [446, -351.28]];
const S_FOOT = [[389.5, -375], [395.5, -375]], S_HEAD = [[389.5, -391], [395.5, -391]]; // the stair up from the planted plaza
const INNER = [[X1 - IN, Z1 - IN], [X0 + IN, Z1 - IN]]; // (under the store)
const NOTCH = [...[...WALL2].reverse(), ...[...WALL].reverse(), [X1 - IN, E_HEAD], ...INNER, [X0 + IN, HEAD_Z], ...WEST];
const westAt = (z) => { let i = 1; while (i < WEST.length - 1 && WEST[i][1] < z) i++; const [a, b] = [WEST[i - 1], WEST[i]]; return a[0] + ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]); };
const FLOOR = [[X0 + IN, FOOT_Z], [westAt(FOOT_Z), FOOT_Z], ...WEST.slice(4), ...QUAY.slice(1), ...[...WALL2].reverse().slice(1, -1), S_FOOT[1], S_FOOT[0], ...[...WALL].reverse().slice(0, -1), [EAST, E_FOOT], [X1 - IN, E_FOOT], ...INNER];
// the beds of the planted plaza (after OSM, the two rows of four drawn as three), x0, z0, x1, z1, and its compass rose
const BEDS = [[324, -386, 337, -382], [342, -387, 346, -379.5], [355, -386.5, 361, -383], [365, -386.5, 371, -383], [375, -386.5, 381, -383], [355, -381.5, 361, -378], [365, -381.5, 371, -378], [375, -381.5, 381, -378]];
const ROSE = [372, -373.5, 2.6];
/** Is (x, z) down on the walk or its steps? */
const downHere = (x, z) => inRing(x, z, NOTCH_ALL);
const NOTCH_ALL = [...NOTCH, ...QUAY.slice(1, -1)];
const IDENT = new THREE.Matrix4(), UP = [0, 1, 0], sunk = { sunk: true, cast: false };

/** A line `d` m to the left of its run on the map (north is up): the land side of one running east, the river's of one running west. */
function offset(p, d) {
  const n = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; };
  return p.map((q, i) => { const a = n(p[Math.max(0, i - 1)], p[Math.max(1, i)]), b = n(p[Math.min(i, p.length - 2)], p[Math.min(i + 1, p.length - 1)]), k = d / (1 + a[0] * b[0] + a[1] * b[1]); return [q[0] + (a[0] + b[0]) * k, q[1] + (a[1] + b[1]) * k]; });
}
/** pts with a point at least every `d` m, so a long run follows the ground under it. */
const dense = (pts, d) => pts.flatMap((a, i) => { const b = pts[i + 1]; if (!b) return [a]; const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / d); return Array.from({ length: n }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); });
/** Before the ground is built: the bank's outline with the walk and the steps cut out of it, and the railing along it stopped
 *  either side. The map's own rings stay whole (the minimap, the sidewalk's height). */
export function prepRiverfront(map) {
  if (!map.buildings.some((b) => b.id === ID)) return; // (not this map)
  const river = ([x, z]) => z > -394.5 && z < -340 && x > 170 && x < 460, x0 = WEST.at(-1)[0], x1 = QUAY.at(-1)[0];
  for (const p of [...map.land, ...map.blocks]) { // (along the river these rings run east to west)
    const o = p.outer, n = o.length, i = o.findIndex((q, k) => { const e = o[(k + 1) % n]; return river(q) && river(e) && q[0] >= x1 && e[0] < x1; });
    if (i < 0) continue;
    const ring = [...o.slice(i + 1), ...o.slice(0, i + 1)];
    while (ring[0][0] > x0 - 0.01) ring.shift();
    p.cut = { outer: [...ring, ...[...WALL2].reverse(), ...NOTCH.slice(WALL2.length)], holes: p.holes };
  }
  for (const p of map.plazas ?? []) { // (the paving by the Equitable Building, and by the avenue: back to the wall's top)
    const o = p.outer, i = o.findIndex((q) => inRing(...q, NOTCH_ALL)); if (i < 0) continue;
    const ring = [...o.slice(i), ...o.slice(0, i)].filter((q) => !inRing(...q, NOTCH_ALL));
    p.cut = { outer: [...ring, ...(o[i][0] > EAST ? [[346.7, WALL[7][1]], ...WALL.slice(1, 8).reverse()] : [...WEST.slice(4, 6), [182.5, -386.6]])], holes: p.holes };
  }
  map.railings = map.railings.flatMap((p) => {
    if (!p.outer.some(([x, z]) => river([x, z]) && x > x0 && x < x1)) return [p];
    const n = p.outer.length, side = (west) => { // the ring clipped to one side of the cut
      const X = west ? x0 : x1, keep = ([x]) => (west ? x <= X : x >= X), out = [];
      for (let i = 0; i < n; i++) { const a = p.outer[i], b = p.outer[(i + 1) % n]; if (keep(a)) out.push(a); if (keep(a) !== keep(b)) out.push([X, a[1] + ((b[1] - a[1]) * (X - a[0])) / (b[0] - a[0])]); }
      return { ...p, outer: out, holes: [] };
    };
    return [side(true), side(false)].filter((q) => q.outer.length > 2);
  });
  for (const p of map.parks) if (inRing(375, -370, p.outer)) p.phantom = p.asBuilt = true; // (the plaza's lawn: it still takes its turn of the tree scatter, city.js buildTrees)
}

// --- the glass: painted like the other landmarks' (block-37.js, chase-tower.js) -----------------------------------------------
const PANE = 3.1, BAY = PANE * 2, TALL = CEIL - LOW, SHORT = CEIL - S;
const REGION = pack(512, 512, { tall: [BAY, TALL, 26], tallCol: [BAY, TALL, 26], tallDoor: [BAY, TALL, 26], short: [BAY, SHORT, 26], shortDoor: [BAY, SHORT, 26], corner: [0.7, TALL, 26] });
const glass = (h, { col = false, door = false, w = BAY } = {}) => (g, emit) => {
  const q = g.createLinearGradient(0, 0, 0, h), deck = h > SHORT + 1 ? S - LOW : 0; // (where the plaza's floor meets the glass, on the two-storey side)
  for (const [k, c] of emit ? [[0, '#b88a4e'], [1, '#6f5233']] : [[0, '#566b74'], [1, '#8ba4ab']]) q.addColorStop(k, c);
  fill(g, q, -1, -1, w + 2, h + 2);
  if (col) fill(g, emit ? '#4f3c27' : '#9aadb2', w * 0.25 - 0.26, 0, 0.52, h); // one of the steel columns
  if (!emit && w > 1) { g.fillStyle = 'rgba(214,232,232,0.13)'; g.beginPath(); g.moveTo(1.2, 0); g.lineTo(2.6, 0); g.lineTo(2.6 + h * 0.34, h); g.lineTo(1.2 + h * 0.34, h); g.closePath(); g.fill(); }
  if (deck) { fill(g, emit ? '#2e2419' : '#b1baba', -1, deck - 0.4, w + 2, 0.4); fill(g, emit ? '#6a4e30' : 'rgba(24,32,42,0.26)', -1, deck - 0.95, w + 2, 0.55); }
  if (w > 1) for (const y of deck ? [deck - 0.75, h - 0.95] : [h - 0.95]) for (let k = 0; k < 4; k++) fill(g, emit ? '#ffe9b8' : 'rgba(240,232,200,0.5)', 0.45 + k * 1.55, y, 0.75, 0.1); // ceiling lamps
  if (!emit) fill(g, 'rgba(20,26,38,0.3)', -1, h - 0.5, w + 2, 1); // the roof's shade
  const F = emit ? '#000' : '#a3adb0';
  if (w > 1) for (const x of [0, PANE, BAY]) fill(g, F, x - 0.035, 0, 0.07, h);
  fill(g, F, -1, 0, w + 2, 0.12);
  if (door) for (const x of [0.1, PANE + 0.1]) { // a pair of doors in a steel frame
    const d = PANE - 0.2; fill(g, emit ? '#000' : '#c5cbcd', x, 0, d, 3); for (let k = 0; k < 2; k++) fill(g, emit ? '#d9a860' : '#5c717a', x + 0.14 + (k * (d - 0.14)) / 2, 0.14, (d - 0.14) / 2 - 0.14, 2.7);
  }
};
const PAINT = { tall: glass(TALL), tallCol: glass(TALL, { col: true }), tallDoor: glass(TALL, { door: true }), short: glass(SHORT), shortDoor: glass(SHORT, { door: true }), corner: glass(TALL, { w: 0.7 }) };

// --- shapes ------------------------------------------------------------------------------------------------------------------------
function rounded(x0, x1, z0, z1, r, k) {
  const out = [];
  for (const [cx, cz, a0] of [[x1 - r, z1 - r, 0], [x0 + r, z1 - r, 1], [x0 + r, z0 + r, 2], [x1 - r, z0 + r, 3]]) for (let i = 0; i <= k; i++) { const a = ((a0 + i / k) * Math.PI) / 2; out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
  return out;
}
/** The ring `o` drawn in towards its middle through [scale, height] steps; up: seen from above. */
function dish(o, steps, up) {
  const cx = o.reduce((a, p) => a + p[0], 0) / o.length, cz = o.reduce((a, p) => a + p[1], 0) / o.length, v = [];
  const P = ([s, y], i) => { const p = o[i % o.length]; return [cx + (p[0] - cx) * s, y, cz + (p[1] - cz) * s]; };
  const tri = (a, b, c) => v.push(...a, ...(up ? [...c, ...b] : [...b, ...c]));
  for (let i = 0; i < o.length; i++) for (let k = 0; k + 1 < steps.length; k++) { const a = P(steps[k], i), b = P(steps[k], i + 1), c = P(steps[k + 1], i + 1), d = P(steps[k + 1], i); tri(a, b, c); if (steps[k + 1][0] > 0) tri(a, c, d); }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3));
}

/** The store (signature.js). */
function store(B, b, { overheads, dynamic }) {
  const dress = new Dress({ name: 'riverfront-store', W: 512, H: 512, regions: REGION, paint: PAINT, glow: 0.5, bg: '#5d727b' });
  const C = [(X0 + X1) / 2, (Z0 + Z1) / 2], R = 0.7;
  const side = (p, q, y0, bays) => { const W = front(B, dress, p, q, C), w = W.len / bays.length; bays.forEach((r, k) => W.panel(r, k * w, (k + 1) * w, y0, CEIL)); };
  side([X0 + R, Z1], [X1 - R, Z1], LOW, ['tallCol', 'tall', 'tallDoor', 'tall', 'tallCol']); // the river
  side([X1 - R, Z0], [X0 + R, Z0], S, ['short', 'shortDoor', 'short', 'shortDoor', 'short']); // the plaza
  side([X0, Z0 + R], [X0, Z1 - R], LOW, ['tall', 'tallCol', 'tall', 'tallCol']); // over the steps, which hide its foot
  side([X1, Z1 - R], [X1, Z0 + R], LOW, ['tallCol', 'tall', 'tallCol', 'tall']);
  for (const [p, q] of [[[X0, Z1 - R], [X0 + R, Z1]], [[X1 - R, Z1], [X1, Z1 - R]], [[X1, Z0 + R], [X1 - R, Z0]], [[X0 + R, Z0], [X0, Z0 + R]]]) side(p, q, LOW, ['corner']);
  dynamic.push(dress.build());
  const roof = rounded(209.7, 243.6, -423.9, -394, 4.5, 4);
  B.geometry(dish(roof, [[1, LIP + 0.22], [0.85, LIP + 0.6], [0.55, H - 0.08], [0, H]], true), IDENT, SILVER);
  B.geometry(dish(roof, [[1, LIP], [1, LIP + 0.22]], true), IDENT, EDGE, { cast: false });
  B.geometry(dish(roof, [[1, LIP], [0.84, CEIL], [0.76, CEIL]], false), IDENT, WOOD, { cast: false, lit: '#7d5f39' });
  overheads.push({ minX: 209.7, maxX: 243.6, minY: CEIL - 0.1, maxY: H, minZ: -423.9, maxZ: -394 });
  return { top: H, solid: CEIL - 0.5 };
}
export const RIVERFRONT_STORE = [[ID, { id: ID, H, wall: '#7d979f', fam: 'stone', noShops: true, build: store }]];

/** n risers from the terrace up to the plaza: L(s), R(s) the flight's two sides, s from 0 at its foot to 1 at its head; and the slope for the cars. */
function steps(B, surface, L, R, n, a, b) {
  const h = (S - LOW) / n, V = (P, s, y) => { const [x, z] = P(s); return [x, y, z]; }, l = Math.hypot(b[0] - a[0], b[1] - a[1]), out = [(a[0] - b[0]) / l, 0, (a[1] - b[1]) / l], o = { ...sunk, size: 20 };
  B.face(V(L, 0, LOW), V(R, 0, LOW), V(R, 0.5 / n, LOW), V(L, 0.5 / n, LOW), UP, TREAD, o);
  for (let k = 0; k < n; k++) {
    const s0 = (k + 0.5) / n, s1 = Math.min(1, (k + 1.5) / n), y = LOW + k * h, t = y + h - (k === n - 1 ? 0.03 : 0); // (so a car's slope runs through the middle of each riser; the last tread a hair under the plaza, clear of its kerb line)
    B.face(V(L, s0, y), V(R, s0, y), V(R, s0, y + h), V(L, s0, y + h), out, RISER, o);
    B.face(V(L, s0, t), V(R, s0, t), V(R, s1, t), V(L, s1, t), UP, TREAD, o);
  }
  const side = (P) => Array.from({ length: n + 1 }, (_, k) => P(k / n));
  surface.addSlope(...a, ...b, 40, LOW, S, [...side(L), ...side(R).reverse()]);
}
/** An iron railing along pts, its foot at y: a top rail, and a thin middle rail and posts that are flat strips (two faces each, no ends). */
function rail(B, pts, y, gap = 8.5) {
  B.sweep(pts.flat(), false, -0.045, 0.045, y + 0.94, y + 1.04, IRON, sunk);
  let run = gap;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i], pts[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
    const strip = (t0, t1, y0, y1) => { for (const e of [-1, 1]) { const nx = -uz * e, nz = ux * e, P = (t, h) => [a[0] + ux * t + nx * 0.03, h, a[1] + uz * t + nz * 0.03]; B.face(P(t0, y0), P(t1, y0), P(t1, y1), P(t0, y1), [nx, 0, nz], IRON, sunk); } };
    strip(0, l, y + 0.44, y + 0.55);
    for (let t = gap - run; t < l; t += gap) { strip(Math.max(0, t - 0.05), Math.min(l, t + 0.05), y, y + 0.95); run = -t; }
    run += l;
  }
}
const pier = (B, x, z, y, h = 1.15) => { B.box(x - 0.42, y, z - 0.42, x + 0.42, y + h, z + 0.42, STONE, sunk); B.box(x - 0.52, y + h, z - 0.52, x + 0.52, y + h + 0.16, z + 0.52, CAP, sunk); };
/** The height to build at, so what isn't `sunk` still stands at y over its own ground once draped. */
const settle = (x, y, z) => { let h = y; for (let k = 0; k < 6; k++) h += y + groundAt(x, z) - drapeY(x, h, z); return h; };

/** The terrace, the steps, the walk, its walls, and who and what stands there. */
export function buildRiverfront(ctx) {
  const { map, B, world, surface, keepClear, occluders } = ctx;
  if (!map.buildings.some((b) => b.id === ID)) return;
  const shape = new THREE.Shape(FLOOR.map(([x, z]) => new THREE.Vector2(x, -z)));
  B.geometry(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(0, LOW, 0), IDENT, PAVE, { ...sunk, surface: 'paving' });
  surface.addSlope(170, -380, 460, -380, 60, LOW, LOW, FLOOR);
  const line = (a, b) => (s) => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s], mid = ([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const zAt = (s) => FOOT_Z + (HEAD_Z - FOOT_Z) * s;
  steps(B, surface, (s) => [westAt(zAt(s)), zAt(s)], (s) => [X0, zAt(s)], 12, [X0, FOOT_Z], [X0, HEAD_Z]);
  steps(B, surface, line([X1, E_FOOT], [X1, E_HEAD]), line([EAST, E_FOOT], [EAST, E_HEAD]), 12, [243.4, E_FOOT], [243.4, E_HEAD]);
  steps(B, surface, line(S_FOOT[0], S_HEAD[0]), line(S_FOOT[1], S_HEAD[1]), 12, mid(S_FOOT), mid(S_HEAD));

  const solid = (pts) => { for (let i = 0; i + 1 < pts.length; i++) { const [a, b] = [pts[i], pts[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = (-(b[1] - a[1]) / l) * 0.2, nz = ((b[0] - a[0]) / l) * 0.2; world.addPolygon([[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]]); } };
  const box = (x, z, q) => world.addBox(x - q, z - q, x + q, z + q);

  // the land side: a wall, a coping, an iron rail between piers up on the plaza (dir: which side of the line the walk is)
  const face = (a, b, dir, o, y0, y1, c, opts = sunk) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = ((b[1] - a[1]) / l) * dir, nz = (-(b[0] - a[0]) / l) * dir; B.face([a[0] + nx * o, y0, a[1] + nz * o], [b[0] + nx * o, y0, b[1] + nz * o], [b[0] + nx * o, y1, b[1] + nz * o], [a[0] + nx * o, y1, a[1] + nz * o], [nx, 0, nz], c, opts); };
  for (const [pts, dir] of [[WEST, 1], [WALL, -1], [WALL2, -1]]) {
    const l = offset(pts, 0.06 * dir); for (let i = 0; i + 1 < l.length; i++) face(l[i], l[i + 1], dir, 0, LOW - 0.3, S, STONE); // (mitred)
    B.sweep(pts.flat(), false, -0.22, 0.22, S - 0.25, S + 0.12, CAP, sunk); rail(B, pts, S + 0.12); solid(pts);
    let run = 99;
    pts.forEach(([x, z], i) => { if (i) run += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]); if (run > 40 || i === pts.length - 1) { pier(B, x, z, S); run = 0; } });
  }
  { // the plaza stair's west side stands free, under a sloping rail
    const x = S_HEAD[0][0];
    const n = 12, h = (S - LOW) / n, d = (S_FOOT[0][1] - S_HEAD[0][1]) / n;
    for (let k = 0; k < n; k++) { const z1 = S_FOOT[0][1] - (k + 0.5) * d, z0 = Math.max(S_HEAD[0][1], z1 - d); B.face([x, LOW, z0], [x, LOW, z1], [x, LOW + (k + 1) * h, z1], [x, LOW + (k + 1) * h, z0], [-1, 0, 0], STONE, sunk); }
    for (const y of [0.55, 1]) B.beam(x, LOW + y, S_FOOT[0][1], x, S + y, S_HEAD[0][1], 0.07, IRON, sunk);
    for (let k = 0; k <= 2; k++) { const t = k / 2, y = LOW + (S - LOW) * t, z = S_FOOT[0][1] + (S_HEAD[0][1] - S_FOOT[0][1]) * t; B.box(x - 0.05, y - 0.2, z - 0.05, x + 0.05, y + 1, z + 0.05, IRON, sunk); }
    solid([S_FOOT[0], S_HEAD[0]]);
  }
  // the arches in the wall below the Equitable Building's plaza (flat: they lead nowhere)
  for (const t of [0.14, 0.38, 0.62, 0.86]) {
    const [a, b] = [WALL[2], WALL[3]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), P = (u) => [a[0] + (b[0] - a[0]) * (t + u / l), a[1] + (b[1] - a[1]) * (t + u / l)], dark = { ...sunk, lit: '#7d5f39' };
    face(P(-2.6), P(2.6), -1, 0.12, LOW, LOW + 1.9, ARCH, dark);
    for (const [u, v, h] of [[2.6, 2.1, 0.45], [2.1, 1.2, 0.3]]) { const y = LOW + 1.9 + (u < 2.5 ? 0.45 : 0); const nx = -(b[1] - a[1]) / l * 0.12, nz = ((b[0] - a[0]) / l) * 0.12, q = (w, yy) => { const [x, z] = P(w); return [x + nx, yy, z + nz]; }; B.face(q(-u, y), q(u, y), q(v, y + h), q(-v, y + h), [nx / 0.12, 0, nz / 0.12], ARCH, dark); }
  }
  // along the water: the wall down into it, a coping, an iron rail between stone piers
  const edge = dense(QUAY, 20), foot = offset(edge, -0.06);
  for (let i = 0; i + 1 < foot.length; i++) face(foot[i], foot[i + 1], -1, 0, WATER_Y - 1, LOW, STONE);
  B.sweep(edge.flat(), false, -0.3, 0.3, LOW - 0.3, LOW + 0.1, CAP, sunk);
  rail(B, edge, LOW + 0.1); solid(QUAY);
  let run = 99;
  QUAY.forEach(([x, z], i) => { if (i) run += Math.hypot(x - QUAY[i - 1][0], z - QUAY[i - 1][1]); if (run > 38 || i === QUAY.length - 1) { pier(B, x, z, LOW); run = 0; } });

  // trees on the terrace, in the plaza's beds and below the car park; lanterns; timber seats on the steps and along the walls
  const rng = mulberry32(401);
  const tree = (x, z, y = LOW + 0.1, scale = 0.8) => { treeAt(B, x, z, settle(x, y, z), rng, { scale }); };
  const flat = (x0, z0, x1, z1, y, c) => B.face([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], UP, c, sunk);
  const lamp = (x, z) => {
    B.box(x - 0.07, LOW, z - 0.07, x + 0.07, LOW + 3.4, z + 0.07, IRON, sunk); B.box(x - 0.2, LOW + 3.4, z - 0.2, x + 0.2, LOW + 3.85, z + 0.2, LANTERN, { ...sunk, glow: true });
    box(x, z, 0.2);
  };
  for (const [x, z] of [[195, -393.5], [205, -396], [403, -363.4], [421, -361.3], [439, -359.3]]) { tree(x, z); box(x, z, 0.4); }
  for (const [x0, z0, x1, z1] of BEDS) {
    B.box(x0, LOW, z0, x1, LOW + 0.45, z1, CAP, sunk); flat(x0 + 0.3, z0 + 0.3, x1 - 0.3, z1 - 0.3, LOW + 0.48, GREEN); world.addBox(x0, z0, x1, z1);
    for (let k = 0, n = Math.max(1, Math.round((x1 - x0) / 9)); k < n; k++) tree(x0 + ((k + 0.5) * (x1 - x0)) / n, (z0 + z1) / 2, LOW + 0.5, 0.75);
  }
  { const [x, z, q] = ROSE, P = (a, d) => [x + Math.sin(a) * d, LOW + 0.04, z - Math.cos(a) * d]; // the compass rose: four points
    for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2, d = q; for (const e of [-1, 1]) B.face(P(0, 0), P(a + (e * Math.PI) / 8, q * 0.32), P(a, d), P(a, d), UP, e < 0 ? RISER : IRON, sunk); } }
  for (const [x, z] of [[199, -389.6], [243.6, -393.6], [267, -392.2], [292, -387.2], [316, -387.4], [350, -374], [386, -372], [408, -363.6], [434.5, -360.5]]) lamp(x, z);
  for (const [x, k] of [[197.5, 2], [203.5, 3], [204.6, 7]]) { const s = (k + 1.1) / 12; B.box(x - 1.3, LOW + ((k + 1) * (S - LOW)) / 12, zAt(s) - 0.25, x + 1.3, LOW + ((k + 1) * (S - LOW)) / 12 + 0.42, zAt(s) + 0.25, BENCH, sunk); }
  for (const [x, z] of [[304, -386.5], [358, -376.4], [378, -376.4], [413, -362.9]]) { B.box(x - 1.2, LOW, z - 0.25, x + 1.2, LOW + 0.48, z + 0.25, BENCH, sunk); world.addBox(x - 1.2, z - 0.25, x + 1.2, z + 0.25); }
  keepClear.push({ poly: NOTCH_ALL }, { poly: [[388.5, -395], [396.5, -395], [396.5, -390], [388.5, -390]] }, { poly: [[209, -424.5], [244.5, -424.5], [244.5, -393], [209, -393]] });
  for (const [pts, d] of [[WEST, -9], [WALL, 9], [WALL2.slice(1, 4), 9]]) { // the land behind the walls, for the camera (flat: city.js lifts these onto the ground)
    const back = offset(pts, d);
    for (let i = 0; i + 1 < pts.length; i++) { const q = [pts[i], pts[i + 1], back[i + 1], back[i]], xs = q.map((p) => p[0]), zs = q.map((p) => p[1]); occluders.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: LOW, maxY: -0.1, minZ: Math.min(...zs), maxZ: Math.max(...zs), rings: [q] }); }
  }

  // people along the water and stopping by the rail and at the doors (park-crowds.js); cars are theirs to dodge down here too
  const clear = (x, z) => Math.abs(surface.heightAt(x, z) - LOW) < 0.05;
  const along = QUAY.slice(9, -1), loop = [...offset(along, 1.9), ...offset(along, 4.3).reverse()];
  strolls(ctx, [[[194, -387], [199.5, -390.6], [205, -392.6], [211, -394], [217, -395], [229, -395.6], [238, -395.1], [242.6, -394.3], [242.4, -395.2], [238, -396], [229, -396.1], [217, -396], [211, -395.6], [205, -394.4], [199.3, -392.4], [193, -389]], loop, [[349, -388.6], [352.8, -388.6], [352.8, -376], [349, -376]]], 0.3, clear);
  for (const [x, z, yaw] of [[206.5, -392.3, 0], [214, -394.3, 0], [224, -423.8, Math.PI], [233, -424.6, 0], [272, -387.2, 0.2], [332, -373.2, 0.2], [378, -361.8, 0.2], [432, -354.6, 0.1]]) stop(ctx, x, z, 1.1, yaw, 3);
  (ctx.crowdGrounds ??= []).push((x, z, r) => inRing(x, z, FLOOR) && clear(x, z) && !world.hits(x, z, r));
  (ctx.lowGrounds ??= []).push(downHere);
}
