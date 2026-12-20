// chase-plaza.js — Chase Tower Plaza (the First National Plaza, 1973) on the south half of the Chase Tower block
// (Madison / Dearborn / Monroe / Clark). In front of the tower's south face the lower plaza sits a storey down: the big
// square fountain in its stepped bowl, a flight up at each end along the tower and a wide one up to Monroe, the lower
// lobby's tall glass in the bays between the tower's granite piers, a glass shopfront under the west terrace. Up on the
// street level Chagall's "Four Seasons" (1974) stands north–south under its glass canopy (1996), railed round.
// Positions from OSM: the planters round the rim (ways 1175822352/53), the steps, the basin (1175822370) and the
// canopy (1175822386). The planters stay generic garden beds (city.js buildGardens) and are made solid here, so the
// rim is closed but for the stair heads; the stairs are drivable ramps under their steps. The pit is a hole in the
// block's sidewalk slab and the land body under it (map.pits, cut in buildBlocks / buildTerrain); everything in it is
// `sunk` (it rides the ground fully). Kept low-poly: about 800 triangles in all, the mosaic's 168 among them.
import * as THREE from 'three';
import { GEO, place } from './builder.js';
import { PALETTE } from './materials.js';
import { SLAB_H } from './mapData.js';
import { inRing } from './ring.js';
import { WINTER } from './calendar.js';

const PIT_Y = -3.5; // the lower plaza's floor (m, from street grade; the upper plaza is the sidewalk slab at SLAB_H)
const STEPS = 12; // per flight (0.31 m risers)
// the tower's south face across the pit, west → east: its three bays (recessed between the piers) are the lower lobby
const TOWER = [[-353.3, 489.0], [-340.1, 489.1], [-340.1, 486.3], [-329.2, 486.2], [-329.2, 488.9], [-327.9, 488.9], [-327.9, 486.2],
  [-317.3, 486.0], [-317.3, 488.9], [-315.7, 488.8], [-315.7, 485.9], [-305.2, 485.7], [-305.1, 488.9], [-304.1, 488.84], [-291.1, 488.1]];
// the rim from the east stair's head round to the west stair's head (the planters' inner edges)
const RIM = [[-291.1, 498.0], [-304.1, 498.2], [-304.1, 503.3], [-303.7, 526.8], [-327.7, 527.1], [-327.6, 538.7],
  [-340.1, 539.2], [-340.1, 527.3], [-340.5, 504.0], [-340.6, 499.1], [-353.3, 499.2]];
const PIT = [...TOWER, ...RIM];
// the hole in the slab: along the tower it runs inside the footprint, so no slab edge stands on the tower's face
const HOLE = [[-353.3, 485.4], [-291.1, 485.4], ...RIM];
// the flights: [foot edge (on the floor), head edge (street level)], each edge listed in the same order across
const FLIGHTS = [
  [[[-340.1, 489.1], [-340.6, 499.1]], [[-353.3, 489.0], [-353.3, 499.2]]], // west, along the tower
  [[[-304.1, 488.84], [-304.1, 498.2]], [[-291.1, 488.1], [-291.1, 498.0]]], // east, along the tower
  [[[-340.1, 527.3], [-327.7, 527.1]], [[-340.1, 539.2], [-327.6, 538.7]]], // south, up to Monroe
];
// the floor: the pit without its flights
const FLOOR = [...TOWER.slice(1, 14), [-304.1, 498.2], [-304.1, 503.3], [-303.7, 526.8], [-327.7, 527.1], [-340.1, 527.3], [-340.5, 504.0], [-340.6, 499.1]];
// the fountain: the basin (half-width RB) in a bowl stepping down D from the floor (outer half-width RO to RI)
const FX = -322.2, FZ = 510.6, RO = 9.6, RI = 7.1, RB = 5.25, BOWL = 0.5;
// the canopy over the mosaic (its OSM outline's corners, NW, NE, SE, SW)
const CANOPY = [[-298.07, 503.9], [-290.01, 503.74], [-289.49, 530.25], [-297.56, 530.41]];
// the planters round the rim: a point inside each (they're found among map.gardens and made solid)
const PLANTERS = [[-341.5, 520], [-302.7, 515]];

const FLOOR_C = PALETTE.plaza, WALL = '#b9b2c4', TREAD = '#d2cce0', RISER = '#a7a0b8', PIER = '#cdc7d6';
const GLASS = '#363d4b', GLASS_LIT = '#c99d5c', BRONZE = '#4f4338', WATER = WINTER ? '#dfe6ee' : PALETTE.water, JET = '#f4fdff';
const UP = [0, 1, 0];
const IDENT = new THREE.Matrix4();

/** The ring grown outward by d (mitred). */
function grow(ring, d) {
  let a2 = 0;
  for (let i = 0; i < ring.length; i++) { const [x0, z0] = ring[i], [x1, z1] = ring[(i + 1) % ring.length]; a2 += x0 * z1 - x1 * z0; }
  const sg = a2 > 0 ? 1 : -1, n = ring.map((p, i) => { // each edge's outward normal
    const q = ring[(i + 1) % ring.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [(sg * (q[1] - p[1])) / L, (-sg * (q[0] - p[0])) / L];
  });
  return ring.map(([x, z], i) => {
    const a = n[(i + ring.length - 1) % ring.length], b = n[i], mx = a[0] + b[0], mz = a[1] + b[1], ml = Math.hypot(mx, mz) || 1;
    const k = d / Math.max(0.5, (mx / ml) * b[0] + (mz / ml) * b[1]);
    return [x + (mx / ml) * k, z + (mz / ml) * k];
  });
}

/**
 * Before the ground is built: the pit is a hole in its block's sidewalk slab and in the land body under it (city.js
 * buildBlocks / buildTerrain; map.land itself is left whole for the minimap). The land's hole is a little wider, so its
 * cut faces stand behind the pit's walls.
 */
export function prepChasePlaza(map) {
  if (!map.landmarks?.some((l) => l.kind === 'chagall')) return;
  (map.pits ??= []).push({ slab: HOLE, land: grow(HOLE, 0.3) });
}

/** A flat polygon (holes allowed) facing up at height y: just its top, no sides. */
function flat(B, outer, holes, y, color, opts) {
  const shape = new THREE.Shape(outer.map(([x, z]) => new THREE.Vector2(x, -z)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
  B.geometry(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(0, y, 0), IDENT, color, opts); // (shape y = −z, so it faces up)
}

/** The normal of segment p → q pointing into the pit. */
function inward(p, q) {
  const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  let nx = -(q[1] - p[1]) / L, nz = (q[0] - p[0]) / L;
  if (!inRing((p[0] + q[0]) / 2 + nx * 0.3, (p[1] + q[1]) / 2 + nz * 0.3, PIT)) { nx = -nx; nz = -nz; }
  return [nx, 0, nz];
}

/** A wall face on segment p → q between heights y0 (at p: y0p, at q: y0q) and y1, facing into the pit. */
function wall(B, p, q, y0p, y0q, y1, color, opts) {
  B.face([p[0], y0p, p[1]], [q[0], y0q, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], inward(p, q), color, { sunk: true, ...opts });
}

/**
 * One flight from its foot edge (a0–a1, on the floor) up to its head edge (b0–b1, street level): treads and risers,
 * the granite walls either side (from under the treads up to street grade) and its ramp on the surface map, so the
 * car rides the slope through the middle of every riser.
 */
function flight(B, surface, [a0, a1], [b0, b1]) {
  const y0 = PIT_Y, y1 = SLAB_H, h = (y1 - y0) / STEPS;
  const P = (u, s) => {
    const x0 = a0[0] + (a1[0] - a0[0]) * u, z0 = a0[1] + (a1[1] - a0[1]) * u, x1 = b0[0] + (b1[0] - b0[0]) * u, z1 = b0[1] + (b1[1] - b0[1]) * u;
    return [x0 + (x1 - x0) * s, z0 + (z1 - z0) * s];
  };
  const V = (u, s, y) => { const [x, z] = P(u, s); return [x, y, z]; };
  const [mx0, mz0] = P(0.5, 0), [mx1, mz1] = P(0.5, 1), L = Math.hypot(mx1 - mx0, mz1 - mz0), down = [-(mx1 - mx0) / L, 0, -(mz1 - mz0) / L];
  for (let k = 0, s0 = 0, y = y0; k <= STEPS; k++) {
    const s1 = k < STEPS ? (k + 0.5) / STEPS : 1;
    B.face(V(0, s0, y), V(1, s0, y), V(1, s1, y), V(0, s1, y), UP, TREAD, { sunk: true, size: L });
    if (k === STEPS) break;
    B.face(V(0, s1, y), V(1, s1, y), V(1, s1, y + h), V(0, s1, y + h), down, RISER, { sunk: true, size: L });
    s0 = s1;
    y += h;
  }
  for (const u of [0, 1]) wall(B, P(u, 0), P(u, 1), y0 - h, y1 - h, 0, WALL, { cast: true });
  const hw = Math.max(Math.hypot(a1[0] - a0[0], a1[1] - a0[1]), Math.hypot(b1[0] - b0[0], b1[1] - b0[1])) / 2 + 0.5;
  surface.addSlope(mx0, mz0, mx1, mz1, hw, y0, y1, [a0, a1, b1, b0]);
}

/** A square frame (half-widths ro → ri round the fountain) facing up at y. */
function frame(B, ro, ri, y, color, opts) {
  for (const [sx, sz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const tx = -sz, tz = sx; // along the side
    const c = (r, t) => [FX + sx * r + tx * t * r, y, FZ + sz * r + tz * t * r];
    B.face(c(ro, -1), c(ro, 1), c(ri, 1), c(ri, -1), UP, color, opts);
  }
}

/** The four inner faces of a square (half-width r round the fountain) from y0 up to y1; out = face outward instead. */
function sides(B, r, y0, y1, color, opts, out = false) {
  for (const [sx, sz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const tx = -sz, tz = sx, x = FX + sx * r, z = FZ + sz * r;
    B.face([x - tx * r, y0, z - tz * r], [x + tx * r, y0, z + tz * r], [x + tx * r, y1, z + tz * r], [x - tx * r, y1, z - tz * r], out ? [sx, 0, sz] : [-sx, 0, -sz], color, opts);
  }
}

/** The surface map's floor: flat strips over the floor round the bowl, the bowl's four sloping sides and its bottom. */
function floorSurface(surface) {
  const rect = (x0, x1, z0, z1, y, ring) => surface.addSlope(x0, (z0 + z1) / 2, x1, (z0 + z1) / 2, (z1 - z0) / 2, y, y, ring);
  const X0 = -340.8, X1 = -303.5, Z0 = 485.4, Z1 = 527.5;
  rect(X0, X1, Z0, FZ - RO, PIT_Y, FLOOR);
  rect(X0, X1, FZ + RO, Z1, PIT_Y, FLOOR);
  rect(X0, FX - RO, FZ - RO, FZ + RO, PIT_Y, FLOOR);
  rect(FX + RO, X1, FZ - RO, FZ + RO, PIT_Y, FLOOR);
  for (const [sx, sz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const tx = -sz, tz = sx, c = (r, t) => [FX + sx * r + tx * t * r, FZ + sz * r + tz * t * r];
    surface.addSlope(FX + sx * RO, FZ + sz * RO, FX + sx * RI, FZ + sz * RI, RO, PIT_Y, PIT_Y - BOWL, [c(RO, -1), c(RO, 1), c(RI, 1), c(RI, -1)]);
  }
  rect(FX - RI, FX + RI, FZ - RI, FZ + RI, PIT_Y - BOWL, null);
}

/** The lower plaza: the pit, its fountain, the lobby glass and the shopfront; the rim made solid. */
function buildLowerPlaza({ map, B, world, surface }) {
  // the floor (paved granite), round the fountain's bowl
  const r0 = RO - (RO - RI) / 6; // the bowl's first riser
  flat(B, FLOOR, [[[FX - r0, FZ - r0], [FX + r0, FZ - r0], [FX + r0, FZ + r0], [FX - r0, FZ + r0]]], PIT_Y, FLOOR_C, { sunk: true, cast: false, surface: 'paving' });
  floorSurface(surface);
  // the retaining walls under the planters (the slab's own edge and the planters carry on above street grade)
  for (const [i, j] of [[1, 4], [7, 9]]) for (let k = i; k < j; k++) wall(B, RIM[k], RIM[k + 1], PIT_Y, PIT_Y, 0, WALL, { cast: true });
  // the shopfront under the west terrace: dark glass (lit after dark) behind slim granite mullions
  {
    const p = RIM[8], q = RIM[7], n = inward(p, q), at = (t, o) => [p[0] + (q[0] - p[0]) * t + n[0] * o, p[1] + (q[1] - p[1]) * t + n[2] * o];
    const pane = (t0, t1, o, y0, y1, color, opts) => { const [ax, az] = at(t0, o), [bx, bz] = at(t1, o); B.face([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], n, color, { sunk: true, ...opts }); };
    pane(0.06, 0.94, 0.04, PIT_Y + 0.12, PIT_Y + 2.9, GLASS, { lit: GLASS_LIT });
    for (let m = 1; m < 5; m++) pane(m / 5 - 0.006, m / 5 + 0.006, 0.07, PIT_Y + 0.12, PIT_Y + 2.9, PIER);
  }
  // the tower's lower storey: tall glass at the back of each bay under a granite band, granite on the piers
  for (let k = 1; k < 13; k++) {
    const p = TOWER[k], q = TOWER[k + 1];
    if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 5) {
      wall(B, p, q, PIT_Y, PIT_Y, -0.75, GLASS, { lit: GLASS_LIT });
      wall(B, p, q, -0.75, -0.75, 0, PIER, { cast: true });
    } else wall(B, p, q, PIT_Y, PIT_Y, 0, PIER, { cast: true });
  }
  for (const [foot, head] of FLIGHTS) flight(B, surface, foot, head);
  // the fountain: its bowl's steps down, the bronze-rimmed basin, the jets (the water frozen over and still in winter)
  const d = BOWL / 3, w = (RO - RI) / 3;
  for (let j = 0; j < 3; j++) {
    const r = RO - (j + 0.5) * w;
    sides(B, r, PIT_Y - (j + 1) * d, PIT_Y - j * d, RISER, { sunk: true });
    frame(B, r, j < 2 ? r - w : RB, PIT_Y - (j + 1) * d, TREAD, { sunk: true });
  }
  const yb = PIT_Y - BOWL, top = yb + 0.45, water = yb + 0.22;
  sides(B, RB, yb, top, BRONZE, { sunk: true, cast: true }, true);
  frame(B, RB, RB - 0.3, top, BRONZE, { sunk: true });
  sides(B, RB - 0.3, water, top, BRONZE, { sunk: true });
  B.face([FX - RB, water, FZ - RB], [FX + RB, water, FZ - RB], [FX + RB, water, FZ + RB], [FX - RB, water, FZ + RB], UP, WATER, { sunk: true, cast: false });
  if (!WINTER) {
    // a crown of jets: a tall plume in the middle, a ring of shorter ones, the foam where they fall
    B.geometry(GEO.cone6, place(FX, water + 2.3, FZ, 1.0, 4.6, 1.0), JET, { cast: false, glow: true, sunk: true });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, hj = i % 2 ? 2.0 : 2.8;
      B.geometry(GEO.cone6, place(FX + Math.cos(a) * 2.5, water + hj / 2, FZ + Math.sin(a) * 2.5, 0.7, hj, 0.7, a), JET, { cast: false, glow: true, sunk: true });
    }
    B.geometry(GEO.cyl8, place(FX, water + 0.06, FZ, 3.3, 0.12, 3.3, Math.PI / 8), JET, { cast: false, glow: true, sunk: true }); // the foam where they fall
  }
  world.addPolygon([[FX - RB, FZ - RB], [FX + RB, FZ - RB], [FX + RB, FZ + RB], [FX - RB, FZ + RB]]);
  // the planters round the rim are solid (a parapet up top, the wall's head down in the pit); a plain wall line
  // stands in for any the map no longer has
  for (const [px, pz] of PLANTERS) {
    const g = (map.gardens ?? []).find((p) => inRing(px, pz, p.outer));
    if (g) world.addPolygon(g.outer);
  }
  if (PLANTERS.some(([px, pz]) => !(map.gardens ?? []).some((p) => inRing(px, pz, p.outer))))
    for (let k = 0; k < RIM.length - 1; k++) {
      const p = RIM[k], q = RIM[k + 1], [nx, , nz] = inward(p, q);
      world.addPolygon([p, q, [q[0] - nx * 0.4, q[1] - nz * 0.4], [p[0] - nx * 0.4, p[1] - nz * 0.4]]);
    }
}

// Chagall's mosaic, 12 tiles along each long face and 2 across each end, 3 high: soft fields of colour on a pale sky
// and cream ground (the sun's yellows and ochres, figures in blues, greens and rose along the foot), not the picture
const TILE = { s: '#c9d3e2', p: '#e9e2d3', b: '#8aa5d2', d: '#4f6aa6', y: '#e6cf73', o: '#dcae6e', r: '#d98d8c', g: '#8fb07c', v: '#a897c9' };
const FACES = {
  west: ['sspsyyospsbs', 'psbsoyypsgsp', 'dgrsbgsrbgdb'],
  east: ['spsbsppsysps', 'bsgvrypsgsbs', 'dbgrsbdgsrgd'],
  north: ['ps', 'by', 'gd'],
  south: ['sp', 'yr', 'db'],
};

/** Chagall's "Four Seasons": the mosaic box on its granite base, railed round, under the glass canopy on bronze posts. */
function buildChagall({ B, world, surface, keepClear, overheads }) {
  const cx = CANOPY.reduce((s, p) => s + p[0] / 4, 0), cz = CANOPY.reduce((s, p) => s + p[1] / 4, 0);
  const ul = Math.hypot(CANOPY[2][0] - CANOPY[1][0], CANOPY[2][1] - CANOPY[1][1]), ux = (CANOPY[2][0] - CANOPY[1][0]) / ul, uz = (CANOPY[2][1] - CANOPY[1][1]) / ul; // along (south)
  const vx = uz, vz = -ux; // across (east)
  const rot = Math.atan2(ux, uz), y0 = surface.heightAt(cx, cz);
  const F = (a, b, y) => [cx + ux * a + vx * b, y, cz + uz * a + vz * b];
  const L = 21.3, D = 3, H = 4.3, yb = y0 + 0.45; // 70 × 10 × 14 ft
  B.obox(cx, y0 + 0.225, cz, D + 0.8, 0.45, L + 0.8, rot, '#8d8a96'); // the granite base
  const tile = (p0, p1, p2, p3, n, c) => B.face(p0, p1, p2, p3, n, TILE[c], { size: L });
  for (const s of [-1, 1]) {
    const rows = s < 0 ? FACES.west : FACES.east, b = (s * D) / 2, n = [vx * s, 0, vz * s];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 12; c++) {
      const a0 = -L / 2 + (c * L) / 12, a1 = a0 + L / 12, y1 = yb + H - (r * H) / 3, y2 = y1 - H / 3;
      tile(F(a0, b, y2), F(a1, b, y2), F(a1, b, y1), F(a0, b, y1), n, rows[r][c]);
    }
    const ends = s < 0 ? FACES.north : FACES.south, a = (s * L) / 2, m = [ux * s, 0, uz * s];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) {
      const b0 = -D / 2 + (c * D) / 2, b1 = b0 + D / 2, y1 = yb + H - (r * H) / 3, y2 = y1 - H / 3;
      tile(F(a, b0, y2), F(a, b1, y2), F(a, b1, y1), F(a, b0, y1), m, ends[r][c]);
    }
  }
  B.obox(cx, yb + H + 0.15, cz, D + 0.3, 0.3, L + 0.3, rot, '#8d8a96'); // its cap
  // the low black railing round it (a rail on four corner posts) — the collider
  const ra = L / 2 + 1.6, rb = D / 2 + 1.6, corners = [[-ra, -rb], [ra, -rb], [ra, rb], [-ra, rb]].map(([a, b]) => F(a, b, 0));
  B.sweep(corners.flatMap(([x, , z]) => [x, z]), true, -0.04, 0.04, y0 + 0.84, y0 + 0.92, '#2b2b30');
  for (const [x, , z] of corners) B.obox(x, y0 + 0.46, z, 0.08, 0.92, 0.08, rot, '#2b2b30', { size: L });
  world.addPolygon(corners.map(([x, , z]) => [x, z]));
  // the canopy: a glass roof in a bronze frame on four posts
  const ca = ul / 2, cb = Math.hypot(CANOPY[1][0] - CANOPY[0][0], CANOPY[1][1] - CANOPY[0][1]) / 2, hy = y0 + 6.6;
  for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const [x, , z] = F(sa * (ca - 0.35), sb * (cb - 0.35), 0);
    B.obox(x, (y0 + hy) / 2, z, 0.4, hy - y0, 0.4, rot, BRONZE, { size: hy - y0 });
    world.addCircle(x, z, 0.3);
  }
  for (const s of [-1, 1]) {
    const [x, , z] = F(0, s * (cb - 0.15), 0), [ex, , ez] = F(s * (ca - 0.15), 0, 0);
    B.obox(x, hy + 0.2, z, 0.3, 0.45, ul, rot, BRONZE, { size: ul });
    B.obox(ex, hy + 0.2, ez, cb * 2, 0.45, 0.3, rot, BRONZE, { size: ul });
  }
  const glass = (y, n) => B.face(F(-ca + 0.3, -cb + 0.3, y), F(ca - 0.3, -cb + 0.3, y), F(ca - 0.3, cb - 0.3, y), F(-ca + 0.3, cb - 0.3, y), n, '#e2edf2', { cast: false, size: ul });
  glass(hy + 0.38, UP);
  glass(hy + 0.02, [0, -1, 0]);
  keepClear.push({ poly: CANOPY });
  const xs = CANOPY.map((p) => p[0]), zs = CANOPY.map((p) => p[1]);
  overheads.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: hy - 0.2, maxY: hy + 0.6, minZ: Math.min(...zs), maxZ: Math.max(...zs) });
}

/** The whole plaza (built with the Chagall landmark: landmarks.js). */
export function buildChasePlaza(ctx) {
  if (ctx.map.pits?.some((p) => p.slab === HOLE)) buildLowerPlaza(ctx);
  buildChagall(ctx);
}
