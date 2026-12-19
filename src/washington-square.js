// washington-square.js — Washington Square ("Bughouse Square", Clark / Walton / Dearborn / Delaware, across from the
// Newberry Library), styled a little (user, 2026-12-12: "a bit better, but don't go full on"): four diagonal walks
// from the corners of the lawn to a round paved plaza with the fountain in its middle (a stone basin, a pedestal bowl
// and its jet), benches round the plaza and along the walks, black acorn lamps, and rows of trees along the walks
// (planted by city.js's park trees, which keep off the paving). The generic bed round the fountain makes way.
// Static geometry through the shared builder; lamp globes glow after dark, the jet stays white. No lights.
import { GEO, place } from './builder.js';
import { SLAB_H, inRing } from './mapData.js';
import { WINTER } from './calendar.js';

const PAVE = '#e2d7c2', PAVE_EDGE = '#cbbfa6', STONE = '#ece5d3', STONE_DK = '#d8cfba', WATER = '#8fe3ef', JET = '#f4fdff';
const IRON = '#23262e', GLOBE = '#f6f2e6', GLOBE_LIT = '#ffe7b0', WOOD = '#9a6a45';
const TURF = SLAB_H + 0.1; // the lawn's top
const PLAZA_R = 13, BASIN_R = 5.2, WALK_HW = 1.8;

const centroid = (ring) => ring.reduce((a, q) => [a[0] + q[0] / ring.length, a[1] + q[1] / ring.length], [0, 0]);
const circle = (cx, cz, r, n = 36) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [cx + Math.cos(a) * r, cz + Math.sin(a) * r]; });

/** The square's own lawn stays; the bed, pool and inner lawn round the fountain go (built from scratch here). */
export function prepWashingtonSquare(map) {
  const area = (map.parkAreas ?? []).find((p) => p.name === 'Washington Square');
  if (!area) return null;
  const lawn = (map.parks ?? []).filter((p) => p.name === 'Washington Square' && inRing(...centroid(p.outer), area.outer))
    .sort((a, b) => b.outer.length - a.outer.length)[0];
  if (!lawn) return null;
  const xs = lawn.outer.map((p) => p[0]), zs = lawn.outer.map((p) => p[1]);
  const box = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  const cx = (box.x0 + box.x1) / 2, cz = (box.z0 + box.z1) / 2;
  const middle = (o) => { const [x, z] = centroid(o); return Math.hypot(x - cx, z - cz) < PLAZA_R + 4; };
  for (const k of ['gardens', 'basins']) if (map[k]) map[k] = map[k].filter((p) => !middle(p.outer));
  map.parks = map.parks.filter((p) => p === lawn || !middle(p.outer));
  // the lawn's corners: the outline's points furthest out along each diagonal
  const corner = (sx, sz) => lawn.outer.reduce((best, q) => (q[0] * sx + q[1] * sz > best[0] * sx + best[1] * sz ? q : best));
  map.washingtonSquare = { cx, cz, lawn, box, corners: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)] };
  return map.washingtonSquare;
}

export function buildWashingtonSquare(ctx) {
  const W = ctx.map.washingtonSquare;
  if (!W) return 0;
  const { B, world, keepClear } = ctx;
  const { cx, cz } = W;
  const treeSpots = (ctx.treeSpots ??= []);
  let pieces = 0;

  // --- the plaza: a disc of paving with a darker stone edge, just proud of the turf ---------------------------------
  B.extrude({ outer: circle(cx, cz, PLAZA_R + 0.35), holes: [] }, SLAB_H, TURF + 0.035, PAVE_EDGE, PAVE_EDGE, { cast: false }, { cast: false });
  B.extrude({ outer: circle(cx, cz, PLAZA_R), holes: [] }, TURF + 0.035, TURF + 0.05, PAVE, PAVE, { cast: false, surface: 'paving' }, { cast: false });
  keepClear.push({ x: cx, z: cz, r: PLAZA_R + 2.5 });

  // --- the walks: from each corner of the lawn (onto the framing sidewalk) in to the plaza ---------------------------
  for (const [x0, z0] of W.corners) {
    const dx = cx - x0, dz = cz - z0, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    const ax = x0 - ux * 1.5, az = z0 - uz * 1.5, bx = cx - ux * (PLAZA_R - 0.5), bz = cz - uz * (PLAZA_R - 0.5);
    B.sweep([ax, az, bx, bz], false, -WALK_HW - 0.25, WALK_HW + 0.25, TURF + 0.02, TURF + 0.02, PAVE_EDGE, { cast: false, sides: false });
    B.sweep([ax, az, bx, bz], false, -WALK_HW, WALK_HW, TURF + 0.035, TURF + 0.035, PAVE, { cast: false, sides: false });
    const len = Math.hypot(bx - ax, bz - az), nx = -uz, nz = ux, rot = Math.atan2(ux, uz);
    keepClear.push({ poly: [[ax + nx * 3, az + nz * 3], [bx + nx * 3, bz + nz * 3], [bx - nx * 3, bz - nz * 3], [ax - nx * 3, az - nz * 3]] });
    // benches facing the walk, staggered either side; a lamp at each end of the bench run; trees in rows behind
    let side = 1;
    for (let s = 7; s < len - 5; s += 9, side = -side) {
      const x = ax + ux * s + nx * side * (WALK_HW + 0.8), z = az + uz * s + nz * side * (WALK_HW + 0.8);
      bench(B, x, z, rot + (side > 0 ? Math.PI / 2 : -Math.PI / 2)); // (facing the walk)
      world.addCircle(x, z, 0.7);
      pieces++;
    }
    for (const s of [2.5, 11.5 + 9 * Math.max(0, Math.round((len / 2 - 11.5) / 9))]) { // (at the corner, and halfway: between two benches)
      const x = ax + ux * s + nx * (WALK_HW + 0.7), z = az + uz * s + nz * (WALK_HW + 0.7);
      lamp(B, x, z);
      world.addCircle(x, z, 0.25);
      pieces++;
    }
    for (let s = 9; s < len - 4; s += 12) for (const sd of [-1, 1]) treeSpots.push([ax + ux * s + nx * sd * 6.5, az + uz * s + nz * sd * 6.5]);
  }

  // --- benches round the plaza (between the walks, facing the fountain) and four lamps at the walk mouths -------------
  for (let i = 0; i < 4; i++) {
    const a0 = Math.atan2(W.corners[i][1] - cz, W.corners[i][0] - cx), a1 = Math.atan2(W.corners[(i + 1) % 4][1] - cz, W.corners[(i + 1) % 4][0] - cx);
    let span = a1 - a0;
    while (span < 0) span += Math.PI * 2;
    for (const f of [0.33, 0.67]) {
      const a = a0 + span * f, x = cx + Math.cos(a) * (PLAZA_R - 1.3), z = cz + Math.sin(a) * (PLAZA_R - 1.3);
      bench(B, x, z, Math.atan2(cx - x, cz - z));
      world.addCircle(x, z, 0.7);
      pieces++;
    }
    const x = cx + Math.cos(a0) * (PLAZA_R + 1.2) + Math.cos(a0 + Math.PI / 2) * (WALK_HW + 0.9), z = cz + Math.sin(a0) * (PLAZA_R + 1.2) + Math.sin(a0 + Math.PI / 2) * (WALK_HW + 0.9);
    lamp(B, x, z);
    world.addCircle(x, z, 0.25);
    pieces++;
  }

  // --- the fountain: a round stone basin, a pedestal with a bowl, and the jet --------------------------------------
  const y = TURF + 0.05;
  B.extrude({ outer: circle(cx, cz, BASIN_R + 0.5, 28), holes: [circle(cx, cz, BASIN_R, 28)] }, y, y + 0.55, STONE, STONE_DK);
  B.extrude({ outer: circle(cx, cz, BASIN_R, 28), holes: [] }, y, y + 0.38, WINTER ? '#dfe6ee' : WATER, STONE_DK, { cast: false }); // (frozen over, snowy, in winter)
  B.geometry(GEO.cyl8, place(cx, y + 0.9, cz, 0.55, 1.1, 0.55), STONE_DK);
  B.geometry(GEO.cyl8, place(cx, y + 1.55, cz, 1.7, 0.22, 1.7), STONE);
  B.geometry(GEO.cyl8, place(cx, y + 1.9, cz, 0.3, 0.5, 0.3), STONE_DK);
  if (!WINTER) {
    B.geometry(GEO.cyl8, place(cx, y + 1.67, cz, 1.55, 0.04, 1.55), WATER, { cast: false });
    B.geometry(GEO.cone6, place(cx, y + 3.1, cz, 0.28, 2.0, 0.28), JET, { cast: false, glow: true });
    B.geometry(GEO.cyl8, place(cx, y + 0.95, cz, 1.85, 1.0, 1.85), JET, { cast: false, glow: true }); // the bowl's spill falling all round
    B.geometry(GEO.cyl8, place(cx, y + 0.4, cz, 2.6, 0.03, 2.6), JET, { cast: false, glow: true }); // its splash ring
  }
  world.addCircle(cx, cz, BASIN_R + 0.5);
  return pieces;
}

/** A park bench: slatted seat and back on black iron ends, its back toward local −z (`rot` faces it +z). */
export function bench(B, x, z, rot) {
  const s = Math.sin(rot), c = Math.cos(rot), at = (l, f) => [x + c * l + s * f, z - s * l + c * f];
  const y = SLAB_H + 0.1;
  B.obox(x, y + 0.45, z, 1.9, 0.08, 0.48, rot, WOOD);
  const [bx, bz] = at(0, -0.24);
  B.obox(bx, y + 0.78, bz, 1.9, 0.38, 0.06, rot, WOOD);
  for (const l of [-0.85, 0.85]) {
    const [px, pz] = at(l, -0.02);
    B.obox(px, y + 0.42, pz, 0.07, 0.84, 0.52, rot, IRON);
  }
}

/** A black acorn lamp: fluted post, a white globe that glows after dark (`cast`: the globe joins the shadow casters). */
export function lamp(B, x, z, { cast = false } = {}) {
  const y = SLAB_H + 0.1;
  B.geometry(GEO.cyl8, place(x, y + 0.25, z, 0.22, 0.5, 0.22), IRON);
  B.box(x - 0.07, y, z - 0.07, x + 0.07, y + 3.5, z + 0.07, IRON);
  B.geometry(GEO.cyl8, place(x, y + 3.55, z, 0.17, 0.12, 0.17), IRON);
  B.geometry(GEO.ico, place(x, y + 3.95, z, 0.3, 0.42, 0.3), GLOBE, { cast, lit: GLOBE_LIT });
  B.geometry(GEO.cone6, place(x, y + 4.45, z, 0.14, 0.25, 0.14), IRON);
}
