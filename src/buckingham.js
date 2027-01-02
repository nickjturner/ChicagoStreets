// buckingham.js — Buckingham Fountain and its plaza in Grant Park, rebuilt from reference: a great pink
// granite plaza (long north–south, its corners chamfered into planted groves) between Columbus Drive and
// Lake Shore Drive, and in its middle the quatrefoil basin — water inside a cream stone coping, ringed by a
// lawn with points at the diagonals — with the three-tier pink "wedding cake" fountain, its tall central
// jet and four pairs of bronze sea horses spouting arcs toward it. Round it: hedged flower beds along the
// drives, four little statue fountains (Crane Girl, Fisher Boy, Turtle Boy, Dove Girl), green-roofed
// pavilions on the corners, lamp posts, and the circular rose gardens north of the plaza.
//
// The stone, bronze and planting are merged static geometry in the toon palette (lamp heads glow at night); the
// water that moves — the central jet, every arc, the foam and spray where it comes down — is fountain-water.js.
import { GEO, place } from './builder.js';
import { treeAt, treeRng } from './trees.js';
import { PALETTE } from './materials.js';
import { SLAB_H } from './mapData.js';
import { buildFountainWater } from './fountain-water.js';

const PINK = '#e6b6a6', PINK_EDGE = '#d29c8b', MARBLE = '#f0c2b0', MARBLE_DARK = '#d9a28f', CREAM = '#f1e5cf';
const HEDGE = '#4f7d3a', BRONZE = '#4f8a76', ROOF = '#3f8a72', PATH = '#e3d6c6';
const FLOWERS = ['#e04a6a', '#f2c94c', '#f4f0f6', '#b45cd6', '#ff8a4c'];
const Y0 = SLAB_H; // everything stands on the park's sidewalk slab

/** Generic park lawns / plazas / beds in the fountain's block make way for the designed layout. */
export function prepBuckingham(map) {
  const lm = map.landmarks?.find((l) => l.id === 'buckingham');
  if (!lm) return null;
  const blk = map.blocks.find((b) => b.outer.length > 8 && inside(lm.x, lm.z, b.outer));
  if (!blk) return null;
  const xs = blk.outer.map((p) => p[0]), zs = blk.outer.map((p) => p[1]);
  const wallZ = map.freight ? map.freight.Z1 - 4 : Infinity;
  const area = { x0: Math.min(...xs) + 9, x1: Math.max(...xs) - 5, z0: Math.min(...zs) + 4, z1: Math.min(Math.max(...zs) - 4, wallZ) };
  // the block isn't a rectangle any more (Lake Shore Drive swings west at Balbo): working south from the fountain,
  // stop where the block's east side (measured, not assumed straight — the Drive's old line leans a little) cuts in
  const eastEdge = (z) => {
    let e = -Infinity;
    const r = blk.outer;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [ax, az] = r[j], [bx, bz] = r[i];
      if ((az > z) !== (bz > z)) e = Math.max(e, ax + ((bx - ax) * (z - az)) / (bz - az));
    }
    return e;
  };
  for (let z = lm.z; z <= area.z1; z += 2) if (eastEdge(z) < area.x1 - 1) { area.z1 = z - 6; break; }
  const centroidIn = (o) => {
    const cx = o.reduce((s, p) => s + p[0], 0) / o.length, cz = o.reduce((s, p) => s + p[1], 0) / o.length;
    return cx > area.x0 - 6 && cx < area.x1 + 6 && cz > area.z0 - 6 && cz < area.z1 + 6;
  };
  // lawns reaching on south past the designed layout keep their southern part (the block below the plaza and Balbo)
  const zCut = area.z1 + 3;
  const south = (map.parks ?? []).filter((p) => centroidIn(p.outer) && p.outer.some(([, z]) => z > zCut + 10))
    .map((p) => ({ ...p, outer: clipSouth(p.outer, zCut), holes: [] })).filter((p) => p.outer.length >= 3 && ringArea(p.outer) > 60);
  for (const k of ['parks', 'gardens', 'plazas', 'basins']) if (map[k]) map[k] = map[k].filter((p) => !centroidIn(p.outer));
  if (map.parks) map.parks.push(...south);
  map.buckingham = { x: lm.x, z: lm.z, area };
  return map.buckingham;
}

/** The part of a ring with z ≥ zCut (Sutherland–Hodgman against one horizontal line). */
function clipSouth(ring, zCut) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i], q = ring[(i + 1) % ring.length], ip = p[1] >= zCut, iq = q[1] >= zCut;
    if (ip) out.push(p);
    if (ip !== iq) { const t = (zCut - p[1]) / (q[1] - p[1]); out.push([p[0] + (q[0] - p[0]) * t, zCut]); }
  }
  return out;
}
const ringArea = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); };

function inside(x, z, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

const circle = (cx, cz, r, n = 32) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [cx + Math.cos(a) * r, cz + Math.sin(a) * r]; });
const rect = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

export function buildBuckingham(ctx) {
  const { map, B, world, surface, keepClear } = ctx;
  const bk = map.buckingham;
  if (!bk) return;
  const { x: fx, z: fz, area: A } = bk;
  keepClear.push({ x0: A.x0 - 2, x1: A.x1 + 2, z0: A.z0 - 2, z1: A.z1 + 2 }); // no generic trees, lamps or props

  // --- the basin outline: a quatrefoil (four overlapping circles), lobes north / south / east / west ---------
  const LOBE_A = 18, LOBE_R = 25, N = 96;
  const rWater = (t) => {
    const ux = Math.cos(t), uz = Math.sin(t);
    let best = 0;
    for (let k = 0; k < 4; k++) {
      const cx = Math.cos((k * Math.PI) / 2) * LOBE_A, cz = Math.sin((k * Math.PI) / 2) * LOBE_A, d = ux * cx + uz * cz;
      best = Math.max(best, d + Math.sqrt(LOBE_R * LOBE_R - LOBE_A * LOBE_A + d * d));
    }
    return best;
  };
  const ring = (f) => Array.from({ length: N }, (_, i) => { const t = (i / N) * Math.PI * 2, r = f(t); return [fx + Math.cos(t) * r, fz + Math.sin(t) * r]; });
  const water = ring(rWater);
  const coping = ring((t) => rWater(t) + 1.0);
  const lawnIn = ring((t) => rWater(t) + 1.6); // the stone kerb between coping and lawn
  const tips = (t) => Math.max(0, Math.cos(4 * (t - Math.PI / 4))) ** 6; // points at the diagonals
  const lawnOut = ring((t) => rWater(t) + 9 + 8 * tips(t));
  const lawnEdge = ring((t) => rWater(t) + 9.8 + 8 * tips(t));

  // --- the plaza: long north–south, chamfered corners -------------------------------------------------------
  const PX = Math.min(100, (A.x1 - A.x0) / 2 - 12), PZ0 = Math.max(A.z0 + 120, fz - 120), PZ1 = Math.min(A.z1 - 4, fz + 120), C = 50;
  const px0 = fx - PX, px1 = fx + PX;
  // the street race's finish (race.js): on the paving right beside the fountain's lawn, on the axis of the
  // east–west walk in from Columbus Drive — racers come off the drive and up the walk to it
  const lawnW = rWater(Math.PI) + 9.8;
  bk.finish = { x: fx - lawnW - 9.5, z: fz, y: Y0 + 0.09, ux: 1, uz: 0, half: 8, entry: { x: A.x0, z: fz }, walk: 7 };
  const plaza = [[px0 + C, PZ0], [px1 - C, PZ0], [px1, PZ0 + C], [px1, PZ1 - C], [px1 - C, PZ1], [px0 + C, PZ1], [px0, PZ1 - C], [px0, PZ0 + C]];

  Object.assign(bk, { rim: lawnEdge, plaza }); // (the people's walks: park-crowds.js)

  // ground: lawn everywhere round the plaza (paths on top), the pink plaza, the fountain's lawn, the kerb,
  // the raised coping and the water
  const areaRing = rect(A.x0, A.z0, A.x1, A.z1);
  B.extrude({ outer: areaRing, holes: [plaza] }, Y0, Y0 + 0.08, PALETTE.grass, PALETTE.grass, { cast: false, surface: 'lawn' }, { cast: false });
  surface.addPolygon({ outer: areaRing, holes: [] }, Y0 + 0.08);
  B.extrude({ outer: plaza, holes: [lawnEdge] }, Y0, Y0 + 0.09, PINK, PINK_EDGE, { cast: false, surface: 'paving' }, { cast: false });
  B.sweep(plaza.flat(), true, -1.4, 0, Y0 + 0.095, Y0 + 0.095, PINK_EDGE, { cast: false, sides: false, offset: -1 }); // border band
  B.extrude({ outer: lawnEdge, holes: [lawnOut] }, Y0, Y0 + 0.16, CREAM, CREAM, { cast: false });
  B.extrude({ outer: lawnOut, holes: [lawnIn] }, Y0, Y0 + 0.14, PALETTE.grass, PALETTE.grass, { cast: false, surface: 'lawn' }, { cast: false });
  B.extrude({ outer: lawnIn, holes: [coping] }, Y0, Y0 + 0.18, CREAM, CREAM, { cast: false });
  B.extrude({ outer: coping, holes: [water] }, Y0, Y0 + 0.75, CREAM, MARBLE_DARK);
  B.extrude({ outer: water, holes: [] }, Y0, Y0 + 0.45, PALETTE.water, PALETTE.water, { cast: false });
  surface.addPolygon({ outer: lawnEdge, holes: [] }, Y0 + 0.16);
  world.addPolygon(coping); // the basin's stone rim: no driving into the pool

  // --- the fountain: three pink marble tiers, a column and the great central jet --------------------------
  const yw = Y0 + 0.45;
  const tier = (r, y0, y1, lip = 0.5) => {
    B.geometry(GEO.cyl16, place(fx, (y0 + y1) / 2, fz, r, y1 - y0, r), MARBLE);
    B.geometry(GEO.cyl16, place(fx, y1 - 0.12, fz, r + lip, 0.24, r + lip), MARBLE_DARK); // carved lip
    B.geometry(GEO.cyl16, place(fx, y1 + 0.01, fz, r - 0.3, 0.04, r - 0.3), PALETTE.water, { cast: false });
  };
  tier(15.7, yw - 0.2, yw + 1.4, 0.6); // lower basin (103 ft across)
  B.geometry(GEO.cyl16, place(fx, yw + 2.4, fz, 4.2, 2.2, 4.2), MARBLE); // pedestal
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; B.geometry(GEO.cyl8, place(fx + Math.cos(a) * 3.7, yw + 2.5, fz + Math.sin(a) * 3.7, 0.55, 2.2, 0.55), MARBLE_DARK); }
  tier(9, yw + 3.4, yw + 4.3);
  B.geometry(GEO.cyl16, place(fx, yw + 5.3, fz, 2.3, 2.0, 2.3), MARBLE);
  tier(3.8, yw + 6.2, yw + 6.9, 0.35);
  B.geometry(GEO.cyl8, place(fx, yw + 7.9, fz, 1.1, 2.0, 1.1), MARBLE);
  B.geometry(GEO.ico, place(fx, yw + 9.1, fz, 0.9, 0.7, 0.9), MARBLE_DARK);
  world.addCircle(fx, fz, 16.4);
  // the water (fountain-water.js): the great central jet, the falls off every tier, the ring of jets, the sea
  // horses' and the statues' spouts, with foam where each comes down. Collected here, built once the layout is done.
  const top = yw + 9.2;
  const arcs = [];
  const arc = (ax, ay, az, bx, by, bz, peak, w = 0.32) => arcs.push({ ax, ay, az, bx, by, bz, peak, w });
  const pools = [ // the water surfaces drops come down on (the first that holds a point wins)
    { x: fx, z: fz, r: 3.5, y: yw + 6.91 }, { x: fx, z: fz, r: 8.7, y: yw + 4.31 }, { x: fx, z: fz, r: 15.4, y: yw + 1.41 },
  ];
  for (let k = 0; k < 16; k++) { // the upper tiers spill outward
    const a = (k / 16) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    if (k % 2 === 0) arc(fx + c * 9.3, yw + 4.3, fz + s * 9.3, fx + c * 12.5, yw + 1.4, fz + s * 12.5, 0.8, 0.26);
    arc(fx + c * 3.9, yw + 6.9, fz + s * 3.9, fx + c * 7.2, yw + 4.3, fz + s * 7.2, 0.6, 0.22);
  }
  for (let k = 0; k < 12; k++) { // a ring of jets round the lower basin, arching in
    const a = (k / 12) * Math.PI * 2 + 0.26, c = Math.cos(a), s = Math.sin(a);
    arc(fx + c * 19, yw, fz + s * 19, fx + c * 16.2, yw + 1.4, fz + s * 16.2, 3.2, 0.24);
  }
  // four pairs of sea horses on the diagonals (one per state on Lake Michigan), spouting toward the fountain
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
    const cx = fx + c * 27, cz = fz + s * 27;
    B.geometry(GEO.cyl8, place(cx, yw + 0.3, cz, 3.2, 1.0, 3.2), MARBLE_DARK); // rock plinth
    for (const side of [-1, 1]) {
      const ta = a + Math.PI + side * 0.35; // facing in, splayed
      const hx = cx - Math.sin(side) * 0 + Math.cos(a + Math.PI / 2) * side * 1.3, hz = cz + Math.sin(a + Math.PI / 2) * side * 1.3;
      seahorse(B, hx, yw + 0.8, hz, ta);
      const mx = hx + Math.cos(ta) * 1.6, mz = hz + Math.sin(ta) * 1.6;
      arc(mx, yw + 4.1, mz, fx + c * 17, yw + 1.4, fz + s * 17, 5, 0.3);
    }
    world.addCircle(cx, cz, 3.4);
  }

  // --- paths through the lawns: east–west from the drives into the plaza, north through the rose gardens ---
  const path = (poly, y = Y0 + 0.1) => B.extrude({ outer: poly, holes: [] }, Y0, y, PATH, PATH, { cast: false, surface: 'paving' }, { cast: false });
  path(rect(A.x0, fz - 7, px0 + 1, fz + 7));
  path(rect(px1 - 1, fz - 7, A.x1, fz + 7));
  path(rect(fx - 9, A.z0, fx + 9, PZ0 + 1));
  // the rose gardens: round beds with a ring walk and four radial paths, one either side of the north walk
  const roseZ = (A.z0 + PZ0) / 2, roseR = Math.max(12, Math.min(24, (PZ0 - A.z0) / 2 - 10));
  for (const rx of [fx - (PX * 0.62), fx + (PX * 0.62)]) {
    B.extrude({ outer: circle(rx, roseZ, roseR + 2.2, 28), holes: [circle(rx, roseZ, roseR - 1.2, 28)] }, Y0, Y0 + 0.1, PATH, PATH, { cast: false, surface: 'paving' }, { cast: false });
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + Math.PI / 4, c = Math.cos(a), s = Math.sin(a), w = 1.6;
      const p0 = [rx + c * 3.2, roseZ + s * 3.2], p1 = [rx + c * (roseR + 12), roseZ + s * (roseR + 12)];
      path([[p0[0] - s * w, p0[1] + c * w], [p1[0] - s * w, p1[1] + c * w], [p1[0] + s * w, p1[1] - c * w], [p0[0] + s * w, p0[1] - c * w]]);
    }
    // rose beds in the quadrants between the radial paths, and a round bed in the middle
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a), d = roseR * 0.58;
      flowerBed(B, rx + c * d, roseZ + s * d, roseR * 0.42, k);
    }
    B.geometry(GEO.cyl16, place(rx, Y0 + 0.25, roseZ, 2.8, 0.5, 2.8), CREAM);
    B.geometry(GEO.cyl8, place(rx, Y0 + 0.9, roseZ, 0.5, 1.2, 0.5), BRONZE); // a sundial post
    world.addCircle(rx, roseZ, 2.9);
  }

  // --- hedged flower beds along the drives (outside the plaza's long sides), with gaps for the paths -------
  const beds = (x0, x1) => {
    for (let z = A.z0 + 14; z < A.z1 - 12; z += 26) {
      const z1 = Math.min(z + 20, A.z1 - 12);
      if (Math.abs((z + z1) / 2 - fz) < 18 || z1 - z < 8) continue; // the east–west walk
      if ((z + z1) / 2 < PZ0 - 4 && x0 > fx - PX * 0.62 - roseR - 14 && x1 < fx + PX * 0.62 + roseR + 14) continue;
      hedgeRect(B, world, x0, z, x1, z1);
      flowerFill(B, x0 + 0.9, z + 0.9, x1 - 0.9, z1 - 0.9, Math.round(z));
    }
  };
  const westW = px0 - A.x0, eastW = A.x1 - px1;
  if (westW > 12) beds(A.x0 + westW * 0.3, A.x0 + westW * 0.3 + Math.min(9, westW * 0.4));
  if (eastW > 9) beds(px1 + eastW * 0.3, px1 + eastW * 0.3 + Math.min(6, eastW * 0.45));
  // low hedges framing the plaza's north and south ends either side of the walks
  for (const zz of [PZ0 - 3.5, PZ1 + 3.5]) {
    if (zz > A.z1 - 1.5) continue;
    for (const [a, b] of [[px0 + C + 6, fx - 14], [fx + 14, px1 - C - 6]]) hedgeLine(B, world, a, zz, b, zz);
  }

  // --- corner groves, tree rows along the drives, trees round the rose gardens ----------------------------
  const trees = [];
  const grove = (cx, cz, n, spread, seed) => {
    for (let i = 0; i < n; i++) {
      const a = seed * 2.3 + i * 2.39996, r = spread * Math.sqrt((i + 0.5) / n);
      trees.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
  };
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const cx = fx + sx * (PX - C * 0.32), cz = (sz < 0 ? PZ0 : PZ1) - sz * C * 0.32;
    if (cz > A.z1 - 6) continue;
    // the grove sits in the chamfer's corner, just outside the plaza
    grove(cx + sx * 6, cz + sz * 6, 7, 9, sx + 2 * sz);
  }
  for (let z = A.z0 + 6; z < A.z1 - 4; z += 15) {
    if (Math.abs(z - fz) < 14) continue;
    trees.push([A.x0 + 3.5, z]);
    if (eastW > 9) trees.push([A.x1 - 2.5, z + 7]);
  }
  for (let z = A.z0 + 10; z < PZ0 - 6; z += 13) trees.push([fx - 13.5, z], [fx + 13.5, z]); // an avenue up the north walk
  for (const sx of [-1, 1]) { // groves on the north lawns: by the drive corners and between the rose gardens and the plaza
    grove(fx + sx * (PX * 0.62), A.z0 + 12, 9, 11, 7 + sx);
    grove(fx + sx * (PX * 0.3), PZ0 - 20, 6, 8, 11 + sx);
    grove(fx + sx * (PX + 4), (A.z0 + PZ0) / 2, 5, 7, 13 + sx);
  }
  for (const rx of [fx - PX * 0.62, fx + PX * 0.62]) for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.2;
    trees.push([rx + Math.cos(a) * (roseR + 8), roseZ + Math.sin(a) * (roseR + 8)]);
  }
  const clearOfPaths = ([x, z]) =>
    !(Math.abs(z - fz) < 9 && (x < px0 + 2 || x > px1 - 2)) && !(Math.abs(x - fx) < 11 && z < PZ0 + 2) && !inside(x, z, plaza) &&
    x > A.x0 + 1.5 && x < A.x1 - 1.5 && z > A.z0 + 1.5 && z < A.z1 - 1.5;
  trees.filter(clearOfPaths).forEach(([x, z], i) => {
    treeAt(B, x, z, Y0, treeRng(i + 1), { scale: 1.2 }); // (the fountain's grounds carry the larger trees)
    world.addCircle(x, z, 0.45);
  });

  // --- statue fountains on the four corners and green-roofed pavilions -----------------------------------
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  corners.forEach(([sx, sz], k) => {
    const zEdge = sz < 0 ? PZ0 : PZ1;
    // the chamfer's midpoint, and its inward normal
    const mx = fx + sx * (PX - C / 2), mz = zEdge - sz * (C / 2), nx = -sx * Math.SQRT1_2, nz = -sz * Math.SQRT1_2;
    // a little statue fountain on the plaza just inside the chamfer
    const sxp = mx + nx * 7, szp = mz + nz * 7;
    if (szp < A.z1 - 4) {
      B.geometry(GEO.cyl16, place(sxp, Y0 + 0.35, szp, 3.2, 0.6, 3.2), CREAM);
      B.geometry(GEO.cyl16, place(sxp, Y0 + 0.66, szp, 2.8, 0.04, 2.8), PALETTE.water, { cast: false });
      B.geometry(GEO.cyl8, place(sxp, Y0 + 1.0, szp, 0.6, 0.8, 0.6), MARBLE_DARK);
      B.box(sxp - 0.25, Y0 + 1.4, szp - 0.25, sxp + 0.25, Y0 + 2.6, szp + 0.25, BRONZE); // the child
      B.geometry(GEO.ico, place(sxp, Y0 + 2.85, szp, 0.3, 0.3, 0.3), BRONZE);
      B.beam(sxp + 0.2, Y0 + 2.3, szp, sxp + 0.7, Y0 + 3.0, szp + 0.3, 0.12, BRONZE); // (the bird / fish / turtle held up)
      arc(sxp, Y0 + 2.9, szp, sxp + nx * 2.2, Y0 + 0.7, szp + nz * 2.2, 0.8, 0.14);
      pools.push({ x: sxp, z: szp, r: 2.8, y: Y0 + 0.66 });
      world.addCircle(sxp, szp, 3.3);
    }
    // the pavilion: across the plaza corner from the statue
    const pxp = mx + nx * 19 + (k % 2 ? -1 : 1) * 0, pzp = mz + nz * 19;
    if (pzp < A.z1 - 6 && !(Math.hypot(pxp - fx, pzp - fz) < 56)) {
      B.geometry(GEO.cyl8, place(pxp, Y0 + 1.5, pzp, 2.7, 3.0, 2.7), CREAM);
      B.geometry(GEO.cyl8, place(pxp, Y0 + 1.9, pzp, 2.75, 1.0, 2.75), '#3c4660', { lit: true }); // service windows
      B.geometry(GEO.cone6, place(pxp, Y0 + 4.0, pzp, 3.6, 2.0, 3.6), ROOF);
      B.geometry(GEO.ico, place(pxp, Y0 + 5.15, pzp, 0.3, 0.4, 0.3), ROOF);
      world.addCircle(pxp, pzp, 2.9);
    }
  });

  // --- lamp posts round the plaza ---------------------------------------------------------------------------
  const per = [];
  for (let i = 0; i < plaza.length; i++) {
    const [ax, az] = plaza[i], [bx, bz] = plaza[(i + 1) % plaza.length], L = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(L / 24));
    for (let k = 0; k < n; k++) per.push([ax + ((bx - ax) * (k + 0.5)) / n, az + ((bz - az) * (k + 0.5)) / n]);
  }
  for (const [x0, z0] of per) {
    const dx = fx - x0, dz = fz - z0, l = Math.hypot(dx, dz) || 1, x = x0 + (dx / l) * 2.2, z = z0 + (dz / l) * 2.2;
    if (z > A.z1 - 2 || Math.abs(z - fz) < 9 || Math.abs(x - fx) < 11) continue; // never in the walks
    B.box(x - 0.09, Y0, z - 0.09, x + 0.09, Y0 + 4.6, z + 0.09, '#3f4a5c');
    B.geometry(GEO.ico, place(x, Y0 + 4.85, z, 0.4, 0.45, 0.4), PALETTE.lampHead, { lit: true });
    world.addCircle(x, z, 0.22);
  }

  // the minimap: lawns green, the plaza paving
  map.parks.push({ outer: areaRing, holes: [plaza] }, { outer: lawnOut, holes: [lawnIn] });
  (map.plazas ??= []).push({ outer: plaza, holes: [lawnEdge] });

  // the moving water: the central jet, every arc, foam where each comes down (on whichever pool is under it)
  const poolY = (x, z) => pools.find((p) => (x - p.x) ** 2 + (z - p.z) ** 2 < p.r * p.r)?.y ?? yw;
  const spots = [
    { x: fx, y: yw + 6.91, z: fz, r: 2.6 }, // (the top bowl, under the central jet's rain)
    ...arcs.map((a) => ({ x: a.bx, y: poolY(a.bx, a.bz), z: a.bz, r: Math.min(2.2, Math.max(1.0, a.w * 7)) })),
  ];
  buildFountainWater(ctx, {
    x: fx, z: fz, jet: { y0: top, h: 22, r0: 0.75, r1: 1.5 }, arcs, spots,
    pools: [...pools, { x: fx, z: fz, r: 44, y: yw }], ground: Y0 + 0.1,
  });
}

/** A bronze sea horse rearing up, ~4 m tall, facing `yaw` (radians, in the xz plane). */
function seahorse(B, x, y, z, yaw) {
  const fx = Math.cos(yaw), fz = Math.sin(yaw);
  const P = (along, up, side = 0) => [x + fx * along - fz * side, y + up, z + fz * along + fx * side];
  const seg = (a, b, w) => B.beam(...a, ...b, w, BRONZE);
  // curled tail → body → arched neck → head with its long snout
  const pts = [P(-0.9, 0.2), P(-1.2, 0.7), P(-0.8, 1.1), P(-0.3, 1.0), P(-0.2, 1.9), P(0, 2.8), P(0.5, 3.5), P(1.1, 3.7)];
  const ws = [0.35, 0.45, 0.5, 0.75, 0.85, 0.7, 0.6];
  for (let i = 1; i < pts.length; i++) seg(pts[i - 1], pts[i], ws[i - 1]);
  seg(P(1.1, 3.7), P(1.7, 3.55), 0.28); // snout
  for (const sd of [-1, 1]) seg(P(-0.4, 2.2, sd * 0.2), P(-0.9, 2.6, sd * 0.55), 0.2); // fins
  seg(P(0.4, 3.9), P(0.1, 4.25), 0.22); // crest
}

/** A round bed of roses: dark soil disc, low clipped edge, flower clumps. */
function flowerBed(B, x, z, r, seed) {
  B.geometry(GEO.cyl16, place(x, Y0 + 0.14, z, r, 0.12, r), '#4d7a35', { cast: false }); // clipped rose bushes
  B.geometry(GEO.cyl16, place(x, Y0 + 0.24, z, r + 0.25, 0.16, r + 0.25), HEDGE, { cast: false }); // box edging
  B.geometry(GEO.cyl16, place(x, Y0 + 0.3, z, r - 0.5, 0.2, r - 0.5), '#4d7a35', { cast: false });
  const n = Math.round(r * r * 0.9);
  for (let i = 0; i < n; i++) {
    const a = seed * 1.7 + i * 2.39996, d = (r - 0.9) * Math.sqrt((i + 0.5) / n);
    B.geometry(GEO.ico, place(x + Math.cos(a) * d, Y0 + 0.55, z + Math.sin(a) * d, 0.55, 0.38, 0.55), FLOWERS[(i * 7 + seed) % FLOWERS.length], { cast: false, mass: true });
  }
}

function hedgeRect(B, world, x0, z0, x1, z1) {
  hedgeLine(B, world, x0, z0, x1, z0);
  hedgeLine(B, world, x0, z1, x1, z1);
  hedgeLine(B, world, x0, z0, x0, z1);
  hedgeLine(B, world, x1, z0, x1, z1);
}

function hedgeLine(B, world, ax, az, bx, bz) {
  const w = 0.9;
  const x0 = Math.min(ax, bx) - w / 2, x1 = Math.max(ax, bx) + w / 2, z0 = Math.min(az, bz) - w / 2, z1 = Math.max(az, bz) + w / 2;
  B.box(x0, Y0, z0, x1, Y0 + 1.0, z1, HEDGE);
  world.addBox(x0, z0, x1, z1); // hedge blocks the car
}

/** Massed flowers inside a hedge: soil, then a grid of coloured clumps. */
function flowerFill(B, x0, z0, x1, z1, seed) {
  B.box(x0, Y0, z0, x1, Y0 + 0.16, z1, '#6a4e3c', { cast: false });
  let k = seed;
  for (let x = x0 + 0.9; x < x1 - 0.5; x += 1.6)
    for (let z = z0 + 0.9; z < z1 - 0.5; z += 1.6) {
      k = (Math.imul(k, 1103515245) + 12345) >>> 0;
      B.geometry(GEO.ico, place(x, Y0 + 0.42, z, 0.62, 0.4, 0.62), FLOWERS[(k >>> 16) % FLOWERS.length], { cast: false, mass: true });
    }
}
