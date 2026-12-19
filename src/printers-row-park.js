// printers-row-park.js — Printers Row Park (700 S Dearborn, the gap on Dearborn's west side between the Transportation
// Building and the Rowe Building): the narrow pocket park the Park District lists as a passive green space round a
// fountain (one of the city's 1999 neighbourhood fountains). Laid out from OSM's footways (user, 2026-12-19: "put in the
// park in the middle opening"): at the north end a round lawn under its shade tree, ringed by a walk with a spoke out to
// the Dearborn corner and one to Federal; a diagonal walk down to the fountain plaza at the south end, with spurs out to
// Dearborn and Federal; all brick-paved like the lofts round it. Benches, black acorn lamps (washington-square.js's),
// a few more trees. Static geometry through the shared builder (no new meshes); benches, lamps, the basin and the trees
// are solid.
//
// The round lawn's tree is the one city.js's park scatter already plants there: nothing here stands in its way (no
// keep-clear, nothing solid within its 2.2 m), and this park's own trees grow from their own random stream, so the
// scatter's shared stream — and every other park's trees after this one — come out exactly as before.
import { GEO, place } from './builder.js';
import { SLAB_H, inRing, mulberry32 } from './mapData.js';
import { WINTER } from './calendar.js';
import { treeAt } from './trees.js';
import { bench, lamp } from './washington-square.js';

const NAME = 'Printers Row Park';
const BRICK = '#c08672', BRICK_EDGE = '#9f6b5a', STONE = '#ece5d3', STONE_DK = '#d8cfba', WATER = '#8fe3ef', JET = '#f4fdff';
const TURF = SLAB_H + 0.1; // the lawn's top
const WALK_HW = 0.9, EDGE_W = 0.2; // the walks: 1.8 m of brick inside a darker soldier course
const RING_R = 5.8, PLAZA_R = 6.0, BASIN_R = 2.5;

const centroid = (ring) => ring.reduce((a, q) => [a[0] + q[0] / ring.length, a[1] + q[1] / ring.length], [0, 0]);
const ngon = (cx, cz, r, n = 36, a0 = 0) => Array.from({ length: n }, (_, i) => { const a = a0 + (i / n) * Math.PI * 2; return [cx + Math.cos(a) * r, cz + Math.sin(a) * r]; });
const dir = (deg) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];

/** The park's own lawn stays; OSM's small round grass bed on top of it goes (the ring walk is built round it here). */
export function prepPrintersRowPark(map) {
  const area = (map.parkAreas ?? []).find((p) => p.name === NAME);
  if (!area) return null;
  const lawn = (map.parks ?? []).filter((p) => p.name === NAME && inRing(...centroid(p.outer), area.outer))
    .sort((a, b) => b.outer.length - a.outer.length)[0];
  if (!lawn) return null;
  // (the bed is under 250 m², which the park tree scatter skips without a draw: dropping it moves no tree)
  map.parks = map.parks.filter((p) => p === lawn || p.name || !inRing(...centroid(p.outer), area.outer));
  map.printersRowPark = { lawn };
  return map.printersRowPark;
}

export function buildPrintersRowPark(ctx) {
  const P = ctx.map.printersRowPark;
  if (!P) return 0;
  const { B, world } = ctx;
  const ring = P.lawn.outer;
  const inside = (x, z) => inRing(x, z, ring);
  // the lawn's west and east edges at a given z (the park runs north–south between Federal and Dearborn)
  const span = (z) => {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, az] = ring[j], [bx, bz] = ring[i];
      if ((az <= z) === (bz <= z)) continue;
      const x = ax + ((z - az) / (bz - az)) * (bx - ax);
      lo = Math.min(lo, x); hi = Math.max(hi, x);
    }
    return [lo, hi];
  };
  const mid = (z) => { const [a, b] = span(z); return (a + b) / 2; };
  // from inside the lawn along (ux, uz) to just past its edge (the walk laps the edging onto the sidewalk)
  const exit = (x, z, ux, uz) => {
    let t = 0;
    while (t < 40 && inside(x + ux * t, z + uz * t)) t += 0.1;
    return [x + ux * (t + 0.35), z + uz * (t + 0.35)];
  };
  const zs = ring.map((q) => q[1]), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const R = [mid(z0 + 13.1), z0 + 13.1]; // the round lawn
  const F = [mid(z1 - 16), z1 - 16]; // the fountain plaza
  const at = (c, deg, r) => { const [ux, uz] = dir(deg); return [c[0] + ux * r, c[1] + uz * r]; };
  const paths = []; // every walk's centreline (to keep the trees off them)
  let pieces = 0;

  const walk = (pts, lift) => {
    const flat = pts.flat();
    B.sweep(flat, false, -WALK_HW - EDGE_W, WALK_HW + EDGE_W, TURF + 0.02, TURF + 0.02, BRICK_EDGE, { cast: false, sides: false });
    B.sweep(flat, false, -WALK_HW, WALK_HW, TURF + lift, TURF + lift, BRICK, { cast: false, sides: false });
    paths.push(pts);
  };
  const spoke = (c, r, deg, lift = 0.04) => { const a = at(c, deg, r); walk([a, exit(a[0], a[1], ...dir(deg))], lift); };

  // --- the north end: the ring walk round the round lawn (its tree is the scatter's), spokes to Dearborn and Federal --
  B.extrude({ outer: ngon(R[0], R[1], RING_R + WALK_HW + EDGE_W), holes: [ngon(R[0], R[1], RING_R - WALK_HW - EDGE_W)] }, TURF - 0.01, TURF + 0.02, BRICK_EDGE, BRICK_EDGE, { cast: false }, { cast: false });
  B.extrude({ outer: ngon(R[0], R[1], RING_R + WALK_HW), holes: [ngon(R[0], R[1], RING_R - WALK_HW)] }, TURF + 0.02, TURF + 0.035, BRICK, BRICK, { cast: false }, { cast: false });
  spoke(R, RING_R, -40); // out to the corner of Dearborn
  spoke(R, RING_R, 180); // out to Federal
  for (const deg of [220, 255, 290]) { // benches on the lawn behind the ring's north arc, facing the tree
    const [x, z] = at(R, deg, RING_R + WALK_HW + EDGE_W + 0.55);
    bench(B, x, z, Math.atan2(R[0] - x, R[1] - z));
    world.addCircle(x, z, 0.7);
    pieces++;
  }

  // --- the diagonal: off the ring's south-east, down to a fork — on to the plaza, and a branch out to Federal ---------
  const a = at(R, 63, RING_R);
  const J = [mid(z0 + 30.3) - 3, z0 + 30.3];
  const toF = Math.hypot(F[0] - J[0], F[1] - J[1]), fx = (F[0] - J[0]) / toF, fz = (F[1] - J[1]) / toF;
  walk([a, J, [F[0] - fx * (PLAZA_R - 0.5), F[1] - fz * (PLAZA_R - 0.5)]], 0.045);
  walk([J, exit(J[0], J[1], -0.6, 0.8)], 0.04);

  // --- the south end: the fountain plaza, spurs out to Dearborn and to Federal -----------------------------------------
  B.extrude({ outer: ngon(F[0], F[1], PLAZA_R + 0.3), holes: [] }, SLAB_H, TURF + 0.035, BRICK_EDGE, BRICK_EDGE, { cast: false }, { cast: false });
  B.extrude({ outer: ngon(F[0], F[1], PLAZA_R), holes: [] }, TURF + 0.035, TURF + 0.06, BRICK, BRICK, { cast: false, surface: 'paving' }, { cast: false });
  spoke(F, PLAZA_R - 0.5, 0);
  spoke(F, PLAZA_R - 0.5, 141);
  for (const deg of [50, 95, 197, 305]) { // benches round the rim, facing the fountain
    const [x, z] = at(F, deg, PLAZA_R - 0.8);
    bench(B, x, z, Math.atan2(F[0] - x, F[1] - z));
    world.addCircle(x, z, 0.7);
    pieces++;
  }

  // --- lamps: either side of the ring, and round the plaza by the walk mouths -------------------------------------------
  for (const [x, z] of [at(R, 0, RING_R + WALK_HW + EDGE_W + 0.2), at(R, 160, RING_R + WALK_HW + EDGE_W + 0.2), at(F, 22, PLAZA_R - 0.35), at(F, 160, PLAZA_R - 0.35), at(F, 275, PLAZA_R - 0.35)]) {
    lamp(B, x, z, { cast: true }); // (casting: the globes join the lit mesh already in this part of town)
    world.addCircle(x, z, 0.25);
    pieces++;
  }

  // --- the fountain: an octagonal stone basin, a pedestal with two bowls, and the jet ----------------------------------
  const [cx, cz] = F, y = TURF + 0.06, oct = (r) => ngon(cx, cz, r, 8, Math.PI / 8);
  B.extrude({ outer: oct(BASIN_R + 0.45), holes: [oct(BASIN_R)] }, y, y + 0.5, STONE, STONE_DK);
  B.extrude({ outer: oct(BASIN_R), holes: [] }, y, y + 0.34, WINTER ? '#dfe6ee' : WATER, STONE_DK, { cast: false }); // (frozen over, snowy, in winter)
  B.geometry(GEO.cyl8, place(cx, y + 0.8, cz, 0.42, 1.0, 0.42), STONE_DK);
  B.geometry(GEO.cyl8, place(cx, y + 1.38, cz, 1.3, 0.2, 1.3), STONE);
  B.geometry(GEO.cyl8, place(cx, y + 1.85, cz, 0.2, 0.8, 0.2), STONE_DK);
  B.geometry(GEO.cyl8, place(cx, y + 2.3, cz, 0.7, 0.14, 0.7), STONE);
  B.geometry(GEO.cyl8, place(cx, y + 2.52, cz, 0.12, 0.3, 0.12), STONE_DK);
  if (!WINTER) {
    B.geometry(GEO.cyl8, place(cx, y + 1.49, cz, 1.18, 0.04, 1.18), WATER, { cast: false });
    B.geometry(GEO.cyl8, place(cx, y + 2.38, cz, 0.6, 0.04, 0.6), WATER, { cast: false });
    B.geometry(GEO.cone6, place(cx, y + 3.4, cz, 0.2, 1.5, 0.2), JET, { cast: false }); // (no glow, like the city's other small fountains: no new mesh)
    B.geometry(GEO.cyl8, place(cx, y + 1.9, cz, 0.78, 0.8, 0.78), JET, { cast: false }); // the top bowl's spill
    B.geometry(GEO.cyl8, place(cx, y + 0.86, cz, 1.45, 1.0, 1.45), JET, { cast: false }); // the lower bowl's spill
    B.geometry(GEO.cyl8, place(cx, y + 0.36, cz, 2.1, 0.03, 2.1), JET, { cast: false }); // its splash ring
  }
  world.addCircle(cx, cz, BASIN_R + 0.45);
  pieces++;

  // --- trees: the north corners, either side of the diagonal, and the south lawn behind the plaza ---------------------
  const offPath = (x, z) => paths.every((pts) => pts.every((p, i) => {
    if (!i) return true;
    const [ax, az] = pts[i - 1], dx = p[0] - ax, dz = p[1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t) > 3;
  })) && Math.abs(Math.hypot(x - R[0], z - R[1]) - RING_R) > 3 && Math.hypot(x - F[0], z - F[1]) > PLAZA_R + 2;
  const [w1, e1] = span(z0 + 3.2), [w2] = span(z0 + 23.3), [, e3] = span(z0 + 27.3), [, e4] = span(z0 + 34.3), [w5, e5] = span(z1 - 4);
  const spots = [[e1 - 2.4, z0 + 3.2], [w1 + 2.6, z0 + 3.2], [e3 - 2.6, z0 + 27.3], [w2 + 2.4, z0 + 23.3], [e4 - 3, z0 + 34.3], [e5 - 3.1, z1 - 4.3], [w5 + 3, z1 - 3.9]];
  const rng = mulberry32(0x5072);
  let trees = 0;
  for (const [x, z] of spots) {
    if (!inside(x, z) || !offPath(x, z) || world.hits(x, z, 1.2)) continue;
    treeAt(B, x, z, ctx.surface.heightAt(x, z), rng);
    world.addCircle(x, z, 0.4);
    trees++;
  }
  return { pieces, trees };
}
