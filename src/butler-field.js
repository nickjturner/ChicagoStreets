// butler-field.js — Butler Field in Grant Park (Columbus Drive to Lake Shore Drive, Monroe to Jackson) and the Petrillo
// Music Shell in its south-west corner: the lawn with its oval walk, the curved paved seating floor in front of the stage,
// belts of trees round the edge, paved corners, a steel sculpture on the Monroe side. Outlines are OpenStreetMap's, the
// looks are from photos. The bake laid one lawn over the whole block: prepButlerField takes it off for the real ones.
// In July the shell is Lollapalooza's stage: park-events.js dresses it (map.butler: where its stage is, the festival's ground).
import { WINTER, MONTH } from './calendar.js';
import { SLAB_H as S, inRing, mulberry32 } from './mapData.js';
import { bench, lamp } from './navy-pier.js';
import { stop, strolls } from './park-crowds.js';
import { treeAt } from './trees.js';

const CREAM = '#ece8db', CREAM_2 = '#dcd7c6', CREAM_3 = '#c9c3b0', PANEL = '#cfd6cb', DARK = '#2c2f36', STEEL = '#3a3e47', CONCRETE = '#c9c5bd', RUST = '#7a4632', HEDGE = '#4f7d3a';

// --- the ground ----------------------------------------------------------------------------------------------------------
// belts of trees: [outline, how far apart the trees stand]
const BELTS = [
  [[[474.6, 766], [490.6, 765.6], [502.9, 746], [502.2, 699.5], [472.9, 699.5]], 9],
  [[[472.8, 694.7], [502.3, 694.4], [501.8, 614.1], [486.5, 598.4], [471.3, 598.7]], 9],
  [[[508.6, 557.3], [509.4, 575], [527.4, 587.5], [575.7, 586.4], [575.4, 557.1]], 9],
  [[[613.4, 556.4], [613.9, 585.7], [654, 585.1], [670.6, 572.8], [670.5, 555.5]], 9],
  [[[710.5, 593], [691.9, 593.4], [680.5, 611.6], [682.8, 745.1], [694.8, 761.9], [713.4, 761.6]], 9],
  [[[675.2, 801.6], [674.8, 784.2], [657.1, 772.6], [617, 773.2], [617.6, 802.3]], 9],
  [[[579.3, 803], [578.5, 773.7], [532.4, 774.9], [512.7, 787.8], [513.1, 803.9]], 9],
];
const SQUARES = [[[583.1, 556.9], [583.3, 586.3], [606.2, 585.9], [605.8, 556.5]], [[610.2, 802.5], [609.3, 776.9], [605.3, 773.2], [590.1, 773.5], [586.4, 777], [587.2, 802.8]]];
// the meadow (its inner edge follows the oval walk), the lawn inside the oval, the crescent between the oval and the seating
const MEADOW = [[668.5, 580.6], [672.3, 580.8], [684.6, 592.5], [684.7, 596.2], [675.9, 609.3], [678.1, 747.3], [686.8, 759.4], [686.7, 764.3], [676.1, 775.4], [671.1, 775.6], [658.5, 767.6], [618, 768], [618.1, 764.7], [613.9, 764.5], [613.5, 752.8], [612.8, 748.5], [613.9, 745.9], [617.6, 742.6], [624, 741.3], [635.6, 741.2], [642.8, 738.7], [648.2, 733.6], [650.7, 726.4], [650.4, 717.9], [646.5, 708.7], [641, 697.5], [633, 683.4], [623.8, 670.7], [611.2, 657.8], [599.7, 648.7], [586, 640.1], [568.6, 631.8], [558.4, 629.1], [547, 628.7], [539.2, 630.7], [533.2, 636.1], [528.8, 643.4], [528.2, 651.7], [530, 658.8], [528.2, 663.3], [522.9, 664.3], [515.2, 663.1], [511.4, 660], [510.5, 608.2], [512.9, 605.5], [521.6, 596.8], [573.3, 595.6], [614.2, 595], [614.2, 590.8], [655.6, 589.9]];
const OVAL = [[537.4, 665.9], [533.6, 659.8], [531.5, 651.7], [532.8, 642.5], [538.5, 635.1], [547.3, 631.8], [560.3, 632.9], [577.6, 639.7], [594.5, 648.8], [605.6, 657.5], [615.6, 666.5], [630.9, 686.2], [642.7, 707.6], [647.8, 721.8], [646.6, 729.7], [641.9, 735.5], [632.1, 738.3], [620.8, 738], [612.1, 735.5], [607.4, 726], [597, 706.4], [586.6, 693.2], [574.4, 682.9], [557.8, 673.2], [543.3, 668.1]];
const CRESCENT = [[523.5, 667.8], [518.6, 670.7], [518.3, 689.3], [522.5, 693.7], [535.9, 697.2], [549.6, 703.6], [562.3, 713.7], [571.9, 724.8], [580.2, 739], [584.6, 753.2], [586.1, 763.9], [590.1, 768.5], [606.7, 768.3], [610.4, 765.1], [609.3, 748.1], [605, 729], [595.4, 710], [582.7, 694.4], [565, 680.7], [544.4, 671.8]];
// the seating floor: its curved edge against the crescent, its two straight sides (railed) running in to the stage
const ARC = [[509.1, 696.9], [523.1, 697.6], [534.4, 700.2], [545.2, 704.9], [555.2, 712.6], [565.3, 721.9], [571.5, 730.8], [577.4, 743.9], [581, 757.2], [582.5, 770]];
const SIDES = [[[507.7, 704.5], [508.4, 744.2]], [[574.4, 768.4], [534.6, 769.3]]];

// --- the shell's own frame: u along its front (from Columbus towards Jackson), n out towards the audience (north-east) ---
const M = [517.95, 760.45], U = [0.7178, 0.6963], N = [0.6963, -0.7178], ROT = Math.atan2(-U[1], U[0]);
const at = (u, n) => [M[0] + U[0] * u + N[0] * n, M[1] + U[1] * u + N[1] * n];
const FLOOR = S + 1.15; // the stage's height
/** The festival's ground in that frame (July, Lollapalooza): the stage and the fan of people before it. */
const FAN = [[-20, 3.5], [20, 3.5], [55, 92], [-55, 92]];

export function prepButlerField(map) {
  const covers = map.parks.filter((p) => (p.name === 'Butler Field' || p.name === 'Grant Park') && inRing(600, 690, p.outer) && inRing(480, 570, p.outer) && !inRing(600, 480, p.outer));
  if (!covers.length) return; // (not this map)
  for (const p of covers) p.phantom = p.asBuilt = true; // (they still take their turn of the tree scatter: city.js buildTrees)
  for (const outer of [...BELTS.map((b) => b[0]), ...SQUARES, MEADOW, OVAL, CRESCENT]) map.parks.push({ outer, holes: [], name: 'Butler Field', bare: true });
  const ring = FAN.map(([u, n]) => at(u, n));
  map.butler = { at, rot: Math.atan2(N[0], N[1]), floor: FLOOR, fan: FAN, ring }; // rot: the way the stage faces
}

export function buildButlerField(ctx) {
  if (!ctx.map.butler) return;
  shell(ctx);
  seating(ctx);
  sculpture(ctx);
  planting(ctx);
  people(ctx);
}

// --- the Petrillo Music Shell ---------------------------------------------------------------------------------------------
function shell({ B, world, overheads, occluders }) {
  const P = (u, y, n) => { const [x, z] = at(u, n); return [x, y, z]; };
  const dir = (u, y, n) => [U[0] * u + N[0] * n, y, U[1] * u + N[1] * n];
  const face = (a, b, c, d, nrm, color, opts) => B.face(P(...a), P(...b), P(...c), P(...d), dir(...nrm), color, opts);
  const box = (u, y0, n, su, h, sn, color, opts) => { const [x, z] = at(u, n); B.obox(x, y0 + h / 2, z, su, h, sn, ROT, color, opts); };
  const W = 14, BW = 10.8, D = 18, TOP = FLOOR + 11.2, BACK = FLOOR + 5.4, OW = 10.1, OH = FLOOR + 7.1, RIM = FLOOR + 9.7;
  // the stage's plinth, with planters along its front
  box(0, S, 1.9, 40, FLOOR - S, 3.8, CONCRETE);
  box(0, FLOOR, 3.35, 33, 0.35, 0.6, WINTER ? '#e9ebf2' : HEDGE, { cast: false });
  B.extrude({ outer: [at(-W, 0), at(W, 0), at(BW, -D), at(-BW, -D)], holes: [] }, S, FLOOR, '#4a4744', CONCRETE);
  // the front wall: pale panels in a dark frame, either side of the opening and above it
  const lit = { lit: '#8f8a6a' };
  for (const s of [-1, 1]) {
    face([s * W, FLOOR, 0], [s * 11.2, FLOOR, 0], [s * 11.2, TOP, 0], [s * W, TOP, 0], [0, 0, 1], PANEL, lit);
    face([s * 11.2, FLOOR, 0.02], [s * OW, FLOOR, 0.02], [s * OW, OH, 0.02], [s * 11.2, OH, 0.02], [0, 0, 1], DARK);
    box(s * W, FLOOR, 0.05, 0.35, 11.2, 0.35, DARK); box(s * 12.5, FLOOR, 0.03, 0.14, 11.2, 0.14, DARK, { cast: false });
    // the side walls, falling away to the back
    face([s * W, S, 0], [s * BW, S, -D], [s * BW, BACK, -D], [s * W, TOP, 0], [s, 0, -0.17], PANEL, lit);
    for (const k of [0.25, 0.5, 0.75]) { const u = s * (W + (BW - W) * k + 0.04), [x, z] = at(u, -D * k), h = TOP + (BACK - TOP) * k; B.beam(x, S, z, x, h, z, 0.14, DARK, { cast: false }); }
  }
  face([-11.2, OH, 0], [11.2, OH, 0], [11.2, TOP, 0], [-11.2, TOP, 0], [0, 0, 1], PANEL, lit);
  for (let u = -9; u <= 9; u += 3) box(u, RIM, 0.03, 0.14, TOP - RIM, 0.14, DARK, { cast: false });
  box(0, TOP - 0.15, 0.05, W * 2 + 0.35, 0.35, 0.35, DARK);
  face([-BW, S, -D], [BW, S, -D], [BW, BACK, -D], [-BW, BACK, -D], [0, 0, -1], CREAM_3);
  B.face(P(-W, TOP, 0), P(W, TOP, 0), P(BW, BACK, -D), P(-BW, BACK, -D), dir(0, 1, -0.32), WINTER ? '#e9ebf2' : '#b9bdb6', { cast: true });
  // the canopy out over the front of the stage, curving up to its edge
  const C = [[0.05, OH], [1.8, OH + 0.75], [3.3, RIM]];
  for (let k = 0; k < 2; k++) face([-W - 0.1 * k, C[k][1], C[k][0]], [W + 0.1 * k, C[k][1], C[k][0]], [W + 0.6 * (k + 1) / 2, C[k + 1][1], C[k + 1][0]], [-W - 0.6 * (k + 1) / 2, C[k + 1][1], C[k + 1][0]], [0, -1, 0.5], CREAM, { lit: '#a8987a' });
  face([-W, RIM + 0.5, 0.05], [W, RIM + 0.5, 0.05], [W + 0.6, RIM + 0.15, 3.3], [-W - 0.6, RIM + 0.15, 3.3], [0, 1, 0.1], WINTER ? '#e9ebf2' : CREAM_2, { cast: true });
  box(0, RIM, 3.3, W * 2 + 1.2, 0.18, 0.12, CREAM_2, { cast: false });
  // inside: three frames stepping in to the back wall
  const F = [[0, OW, OH], [-4, 9, OH - 0.9], [-8, 7.9, OH - 1.8], [-12.5, 6.8, OH - 2.6]], glow = ['#d9c08a', '#e0c690', '#e6cd98'];
  for (let k = 0; k < 3; k++) {
    const [n0, w0, h0] = F[k], [n1, w1, h1] = F[k + 1], c = [CREAM, CREAM_2, CREAM][k], o = { lit: glow[k] };
    for (const s of [-1, 1]) { face([s * w0, FLOOR, n0], [s * w0, FLOOR, n1], [s * w0, h0, n1], [s * w0, h0, n0], [-s, 0, 0], c, o); face([s * w0, FLOOR, n1], [s * w1, FLOOR, n1], [s * w1, h0, n1], [s * w0, h0, n1], [0, 0, 1], CREAM_3, o); }
    face([-w0, h0, n0], [w0, h0, n0], [w0, h0, n1], [-w0, h0, n1], [0, -1, 0], CREAM_2, o);
    face([-w1, h1, n1], [w1, h1, n1], [w1, h0, n1], [-w1, h0, n1], [0, 0, 1], CREAM_3, o);
  }
  face([-6.8, FLOOR, -12.5], [6.8, FLOOR, -12.5], [6.8, OH - 2.6, -12.5], [-6.8, OH - 2.6, -12.5], [0, 0, 1], CREAM, { lit: '#ecd6a4' });
  // the lighting truss in front: two lattice towers and the span between
  const T0 = FLOOR + 12.4, T1 = FLOOR + 14.2, tn = 3.2;
  const rod = (a, b, w) => B.beam(...P(...a), ...P(...b), w, STEEL, { cast: w > 0.14 });
  for (const s of [-1, 1]) {
    for (const u of [17, 18.7]) rod([s * u, S, tn], [s * u, T1, tn], 0.2);
    for (let k = 0; k < 6; k++) { const y0 = S + ((T0 - S) * k) / 6, y1 = S + ((T0 - S) * (k + 1)) / 6; rod([s * (k % 2 ? 17 : 18.7), y0, tn], [s * (k % 2 ? 18.7 : 17), y1, tn], 0.12); }
  }
  for (const y of [T0, T1]) rod([-18.7, y, tn], [18.7, y, tn], 0.18);
  for (let k = 0; k < 14; k++) rod([-17 + (34 * k) / 14, k % 2 ? T1 : T0, tn], [-17 + (34 * (k + 1)) / 14, k % 2 ? T0 : T1, tn], 0.11);
  // solid: the building and its plinth. For the camera three boxes stand in for the turned building
  world.addPolygon([at(-20, 3.8), at(20, 3.8), at(20, 0), at(W, 0), at(BW, -D), at(-BW, -D), at(-W, 0), at(-20, 0)]);
  for (const u of [-9, 0, 9]) for (const n of [-5, -13]) { const [x, z] = at(u, n), h = TOP + (BACK - TOP) * (-n / D); occluders.push({ minX: x - 5, maxX: x + 5, minY: 0, maxY: h, minZ: z - 5, maxZ: z + 5 }); }
}

/** The seating floor's low railings, along its two straight sides, and the curb round its curve. */
function seating({ B, world }) {
  for (const [[ax, az], [bx, bz]] of SIDES) {
    const L = Math.hypot(bx - ax, bz - az), rot = Math.atan2(bx - ax, bz - az);
    B.obox((ax + bx) / 2, S + 0.3, (az + bz) / 2, 0.4, 0.6, L, rot, CONCRETE);
    B.obox((ax + bx) / 2, S + 1.1, (az + bz) / 2, 0.08, 0.08, L, rot, STEEL, { cast: false });
    for (let k = 0, n = Math.round(L / 4); k <= n; k++) B.beam(ax + ((bx - ax) * k) / n, S + 0.6, az + ((bz - az) * k) / n, ax + ((bx - ax) * k) / n, S + 1.1, az + ((bz - az) * k) / n, 0.08, STEEL, { cast: false });
    const nx = ((bz - az) / L) * 0.25, nz = (-(bx - ax) / L) * 0.25;
    world.addPolygon([[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]]);
  }
  B.sweep(ARC.flat(), false, -0.2, 0.2, S, S + 0.06, '#efece4', { cast: false });
  // the floor itself: darker asphalt than the walks round it, curved rows marked on it
  B.extrude({ outer: [...ARC, [574.4, 768.4], at(20, 3.8), at(-20, 3.8), [508.4, 744.2], [507.7, 704.5]], holes: [] }, S, S + 0.03, WINTER ? '#dfe3ec' : '#a3a0a8', '#a3a0a8', { cast: false });
}

/** The steel sculpture on the Monroe side: two tall curved plates of rusted steel standing close. */
function sculpture({ B, world }) {
  const X = 594.6, Z = 571;
  B.box(X - 2.4, S, Z - 2.4, X + 2.4, S + 0.35, Z + 2.4, CONCRETE);
  for (const [a0, h] of [[0.3, 6.2], [3.3, 5.6]]) {
    const pts = []; for (let k = 0; k <= 4; k++) { const a = a0 + k * 0.58; pts.push(X + Math.cos(a) * 1.35, Z + Math.sin(a) * 1.35); }
    B.sweep(pts, false, -0.09, 0.09, S + 0.35, S + h, RUST, {});
  }
  world.addCircle(X, Z, 2.2);
}

// --- trees, lamps, benches ---------------------------------------------------------------------------------------------------
const edge = (x, z, o) => { let d = Infinity; for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const [ax, az] = o[j], dx = o[i][0] - ax, dz = o[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t)); } return d; };
function planting({ B, world, surface }) {
  const rng = mulberry32(1931);
  // (standing in rows, a little loose)
  for (const [O, gap] of BELTS) {
    const xs = O.map((p) => p[0]), zs = O.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const nx = Math.max(1, Math.round((x1 - x0 - 5) / gap)), nz = Math.max(1, Math.round((z1 - z0 - 5) / gap));
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
      const x = x0 + 2.5 + ((x1 - x0 - 5) * i) / nx + (rng() - 0.5) * 1.6, z = z0 + 2.5 + ((z1 - z0 - 5) * j) / nz + (rng() - 0.5) * 1.6;
      if (!inRing(x, z, O) || edge(x, z, O) < 1.6 || world.hits(x, z, 2.6)) continue;
      treeAt(B, x, z, surface.heightAt(x, z), rng, { scale: 0.95 + rng() * 0.3 });
      world.addCircle(x, z, 0.4);
    }
  }
  // tall lamps round the oval walk, and by the ways in
  const ring = [];
  OVAL.forEach(([x, z], i) => { if (i % 3 === 1) ring.push([x + (x - 590) * 0.001, z]); });
  for (const [x, z] of [...ring, [581.3, 580], [608.2, 580], [584.6, 790], [612.2, 790], [506, 720], [506, 640]]) {
    if (world.hits(x, z, 0.8)) continue;
    lamp(B, x, z, surface.heightAt(x, z), 6); world.addCircle(x, z, 0.25);
  }
  for (const [x, z, rot] of [[582, 566, -Math.PI / 2], [607.5, 566, Math.PI / 2], [585.5, 795, -Math.PI / 2], [611.5, 795, Math.PI / 2]]) { bench(B, x, z, rot); world.addCircle(x, z, 0.8); }
}

// --- the people -----------------------------------------------------------------------------------------------------------------
/** Walkers round the lawns (park-crowds.js); in July they leave the festival's ground to its own crowd. */
function people(ctx) {
  const { map, surface } = ctx, fest = MONTH === 7 ? map.butler.ring : null, out = (x, z, pad) => !fest || (!inRing(x, z, fest) && edge(x, z, fest) > pad);
  const grow = (O, d) => { const cx = O.reduce((a, p) => a + p[0], 0) / O.length, cz = O.reduce((a, p) => a + p[1], 0) / O.length; return O.map(([x, z]) => { const l = Math.hypot(x - cx, z - cz); return [x + ((x - cx) / l) * d, z + ((z - cz) / l) * d]; }); };
  const open = (x, z) => surface.heightAt(x, z) >= S - 0.01 && out(x, z, 3);
  strolls(ctx, [grow(OVAL, 1)], 0.3, open);
  strolls(ctx, [grow(CRESCENT, 1.2), [[505.5, 560], [507, 578], [526, 589], [655, 588], [673, 574], [689, 592], [678, 612], [680, 746], [689, 763], [677, 778], [658, 769.8], [584, 770.8], [506, 745], [504.5, 612], [489, 596]]], 0.16, open);
  for (const [x, z, yaw] of [[594.6, 575.5, Math.PI], [590, 571, Math.PI / 2], [548, 655, 2.4], [590, 670, 2.4], [625, 710, 2.4], [535, 735, -2.3], [550, 748, -2.3], [560, 610, 2], [640, 640, 3], [655, 690, 3]]) if (out(x, z, 3)) stop(ctx, x, z, 1.5, yaw, 3);
}
