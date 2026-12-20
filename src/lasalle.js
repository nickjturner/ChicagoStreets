// lasalle.js — the classical bank fronts down S LaSalle St toward the Board of Trade. They stay ordinary OSM buildings
// (collider, occluder, stand-in, shops elsewhere along them); city.js hands their LaSalle fronts here by OSM id:
//   • 208 S LaSalle (the 1914 Continental and Commercial bank, west side, Adams → Quincy): giant columns all along
//     the LaSalle front between solid corner piers, under a deep entablature, an attic storey and its cornice;
//   • the Federal Reserve Bank (230, west side, Quincy → Jackson) and the Continental Illinois bank (231, east side) —
//     the 1920s pair facing each other across LaSalle in front of the Board of Trade: each a six-column temple front
//     with its pediment, centred on the LaSalle front.
// The columns stand in a loggia set into the footprint (the wall behind them pulled back, tall dark windows between
// them), so the walk, the collider and the street furniture don't move. Also the LaSalle Street Plaza beside the Board
// of Trade (its statues, fountain and planters: buildLaSallePlaza, at the end). Kept very low-poly: open eight-sided shafts,
// box bases and capitals, one prism per pediment — about 300 triangles a front.
import * as THREE from 'three';
import { GEO, place } from './builder.js';
import { inRing } from './mapData.js';
import { WINTER } from './calendar.js';

const SHAFT = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true); // (open: its ends stand on the base, under the capital)
const PEDIMENT = new THREE.CylinderGeometry(1, 1, 1, 3).rotateX(-Math.PI / 2); // prism: apex y 1, base y −0.5, half-base 0.866 in x, 1 deep in z
const COLUMN = '#ece6d8', STONE_SH = '#cfc7b6', HALL = '#363d4b', HALL_LIT = '#c99d5c';

/**
 * By OSM id: face = the world direction the LaSalle front looks; cols = columns; width = a temple front's span (m),
 * or pier = solid corner piers either side of a colonnade along the whole front; depth = how far the wall behind the
 * columns stands back; colTop = the capitals' tops; top = the entablature's top (the base's cornice), attic = a second
 * cornice over an attic storey; pediment = a temple front's gable; wall = the limestone.
 */
export const CLASSIC_FRONTS = new Map([
  [64888193, { face: [1, 0], cols: 8, pier: 6.5, depth: 3, colTop: 16.4, top: 19.4, attic: 26.6, wall: '#ddd5c3' }],
  [64888136, { face: [1, 0], cols: 6, width: 28, depth: 3.4, colTop: 17.2, top: 20, pediment: true, wall: '#dbd5c8' }],
  [64888155, { face: [-1, 0], cols: 6, width: 28, depth: 3.4, colTop: 17.2, top: 20, attic: 27.4, pediment: true, wall: '#d8d0be' }],
]);

/** The ring edge looking most along (dx, dz), furthest out that way: { i, ax, az, tx, tz, nx, nz, L } (t: ring[i] → ring[i + 1]). */
function streetFront(ring, dx, dz) {
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
    if (L < 20) continue;
    const tx = (bx - ax) / L, tz = (bz - az) / L;
    let nx = tz, nz = -tx;
    if (inRing((ax + bx) / 2 + nx * 0.3, (az + bz) / 2 + nz * 0.3, ring)) { nx = -nx; nz = -nz; } // outward
    if (nx * dx + nz * dz < 0.9) continue;
    const reach = ((ax + bx) / 2) * dx + ((az + bz) / 2) * dz;
    if (!best || reach > best.reach) best = { i, ax, az, tx, tz, nx, nz, L, reach };
  }
  return best;
}

/**
 * The base of a LaSalle bank (spec from CLASSIC_FRONTS) on its footprint `ring`: the walls up to the entablature with
 * the loggia set into the LaSalle front, the columns, entablature, cornice(s) and pediment. city.js stands the shaft
 * on top. `grow(ring, d)` = an outward offset of a ring (city.js offsetRing). Returns { y: where the shaft starts,
 * span: the loggia's ends on the street line [[x, z], [x, z]], clear: the walk in front of it (a polygon) }, or null
 * when the footprint has no such front (the caller then draws the building as usual).
 */
export function buildClassicFront(B, ring, spec, wall, facade, roof, grow) {
  const f = streetFront(ring, spec.face[0], spec.face[1]);
  if (!f) return null;
  const { ax, az, tx, tz, nx, nz, L } = f;
  const w = spec.width ? Math.min(spec.width, L - 8) : L - 2 * spec.pier, a0 = (L - w) / 2, a1 = a0 + w;
  const D = spec.depth, rot = Math.atan2(-tz, tx), up = (y0, y1) => (y0 + y1) / 2;
  const P = (a, n) => [ax + tx * a + nx * n, az + tz * a + nz * n]; // a along the front, n out of it
  const box = (a, n, y0, y1, sa, sn, color, opts) => { const [x, z] = P(a, n); B.obox(x, up(y0, y1), z, sa, y1 - y0, sn, rot, color, opts); };
  // the walls, with the loggia cut into the front
  const notched = [...ring.slice(0, f.i + 1), P(a0, 0), P(a0, -D), P(a1, -D), P(a1, 0), ...ring.slice(f.i + 1)];
  B.building({ outer: notched, holes: [] }, 0, spec.top, wall, facade, roof);
  // the loggia: its floor, the columns, tall dark windows in the wall behind them, the entablature over it all
  box((a0 + a1) / 2, -D / 2, 0, 0.7, w, D, STONE_SH, { size: w });
  const r = 0.95, cn = -(r + 0.3), e = w > 20 ? 1.9 : 1.4, step = (w - 2 * e) / (spec.cols - 1);
  for (let k = 0; k < spec.cols; k++) {
    const a = a0 + e + k * step, [x, z] = P(a, cn);
    box(a, cn, 0.7, 1.3, 2.3, 2.3, COLUMN, { size: spec.colTop });
    B.geometry(SHAFT, place(x, up(1.3, spec.colTop - 1), z, r, spec.colTop - 2.3, r), COLUMN);
    box(a, cn, spec.colTop - 1, spec.colTop, 2.6, 2.6, COLUMN, { size: spec.colTop });
    if (k === spec.cols - 1) continue;
    const m = a + step / 2, hw = Math.max(0.6, (step - 2.5) / 2), [px, pz] = P(m - hw, -D + 0.06), [qx, qz] = P(m + hw, -D + 0.06);
    B.face([px, 1.6, pz], [qx, 1.6, qz], [qx, spec.colTop - 2.4, qz], [px, spec.colTop - 2.4, pz], [nx, 0, nz], HALL, { lit: HALL_LIT });
  }
  box((a0 + a1) / 2, (0.45 - D) / 2, spec.colTop, spec.top, w, D + 0.45, wall, { bottom: true, size: w });
  // the cornice round the whole building over it, and an attic storey's
  const band = (y0, y1, d) => { const o = grow(ring, d); if (o) B.extrude({ outer: o, holes: [] }, y0, y1, COLUMN, COLUMN); };
  band(spec.top - 0.3, spec.top + 0.5, 0.8);
  if (spec.attic) band(spec.attic - 0.4, spec.attic + 0.3, 0.5);
  // a temple front's pediment, standing out from the wall over the columns
  if (spec.pediment) {
    const h = 4.6, [x, z] = P((a0 + a1) / 2, 0);
    B.geometry(PEDIMENT, place(x, spec.top + 0.5 + h / 3, z, (w + 0.6) / 1.732, h / 1.5, 2.6, rot), COLUMN);
  }
  const out = 3.2; // (the walk in front: no café tables against the columns)
  return { y: spec.top, span: [P(a0 - 0.6, 0), P(a1 + 0.6, 0)], clear: [P(a0 - 1, 0.05), P(a1 + 1, 0.05), P(a1 + 1, out), P(a0 - 1, out)] };
}

// --- the LaSalle Street Plaza --------------------------------------------------------------------------------------
// The paved gap on Jackson between the Board of Trade's 1930 front and its eastern neighbour, as OSM maps it: the two
// 12 ft granite goddesses that stood over the 1885 Board of Trade's entrance — Agriculture (her cornucopia at her right
// hand, a wheat sheaf at her left, the other hand on her hip) and Industry — on stepped pedestals angled toward each
// other and the street (ways 1189225981 / 1189225982), the 1998 neighbourhood fountain's small octagonal basin with an
// Art Deco stepped centrepiece behind them (way 1035210323), two rows of three square planters at the back
// (1189225975–80), and the plaza's maroon-and-charcoal patterned paving. Built with the Board of Trade (landmarks.js).
const GRANITE = '#6f6369', SANDSTONE = '#cdbb9c', SANDSTONE_LT = '#dccdb0', FIGURE = '#d9cdb6';
const BASIN = '#8d8690', BASIN_TOP = '#a9a2ac', WATER = '#8fe3ef', JET = '#f4fdff', PLANTER = '#a59ea8', SHRUB = '#6f9a5e';
const PAVE_A = '#a3878d', PAVE_B = '#8a8696';
const SKIRT = new THREE.CylinderGeometry(0.36, 0.62, 1, 6, 1, true);
const SHEAF = new THREE.CylinderGeometry(0.3, 0.22, 1, 6, 1, true);
const PLAZA = { x0: -474.2, x1: -453.6, z0: 857.5, z1: 899.5 };
const STATUES = [ // centre, the way the figure faces (from the pedestal's mapped outline), what stands beside her
  { x: -466.4, z: 864.1, face: [0.659, -0.753], kind: 'agriculture' },
  { x: -460.1, z: 864.0, face: [-0.674, -0.738], kind: 'industry' },
];
const FOUNTAIN = { x: -463.1, z: 870.1, r: 1.9 }; // (r: from the octagon's centre to a flat side)
const PLANTERS = [[-458.95, 880.05], [-459.1, 885.95], [-458.9, 891.8], [-466.35, 880.05], [-466.45, 886.05], [-466.45, 892.05]];
const UP = [0, 1, 0];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
/** Matrix standing a unit geometry's +y axis on the segment a → b, r across. */
function along(a, b, r) {
  _a.fromArray(a); _b.fromArray(b);
  const len = _a.distanceTo(_b);
  _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), _b.clone().sub(_a).normalize());
  return _m.compose(_a.add(_b).multiplyScalar(0.5), _q, new THREE.Vector3(r, len, r));
}

/** One goddess on her pedestal at (x, z) facing (fx, fz), the plaza floor at y0. */
function goddess(B, world, { x, z, face: [fx, fz], kind }, y0) {
  const rot = Math.atan2(fx, fz); // local x = (fz, −fx): the figure's left; local z = the way she faces
  const P = (a, f, y) => [x + fz * a + fx * f, y, z - fx * a + fz * f];
  const block = (a, f, y0b, y1b, sa, sf, color) => { const [px, , pz] = P(a, f, 0); B.obox(px, (y0b + y1b) / 2, pz, sa, y1b - y0b, sf, rot, color, { size: 3.4 }); };
  block(0, 0, y0, y0 + 0.45, 3.2, 1.6, GRANITE); // the polished granite plinth
  block(0, 0, y0 + 0.45, y0 + 1.45, 2.9, 1.35, SANDSTONE); // the pedestal
  block(0, 0, y0 + 1.45, y0 + 1.59, 3.1, 1.5, SANDSTONE_LT); // its cornice
  block(0, 0, y0 + 1.59, y0 + 1.81, 2.5, 1.1, FIGURE); // the statue's own base
  world.addPolygon([P(-1.6, -0.8, 0), P(1.6, -0.8, 0), P(1.6, 0.8, 0), P(-1.6, 0.8, 0)].map(([px, , pz]) => [px, pz]));
  // the robed figure: skirt, blouse, head; one arm down to her attribute, the other hand on her hip
  const Y = y0 + 1.81, s = kind === 'agriculture' ? -1 : 1; // (s: the side her lowered arm is on; −1 = her right)
  B.geometry(SKIRT, place(x, Y + 0.95, z, 1, 1.9, 1, rot), FIGURE);
  B.obox(x, Y + 2.3, z, 0.74, 0.8, 0.44, rot, FIGURE, { size: 3.4 });
  B.geometry(GEO.ico, place(x, Y + 3.0, z, 0.22, 0.27, 0.22), FIGURE);
  const sh = (side) => P(side * 0.42, 0, Y + 2.6);
  B.beam(...sh(s), ...P(s * 0.66, 0.08, Y + 1.72), 0.17, FIGURE, { size: 3.4 });
  const elbow = P(-s * 0.74, -0.05, Y + 2.16);
  B.beam(...sh(-s), ...elbow, 0.17, FIGURE, { size: 3.4 });
  B.beam(...elbow, ...P(-s * 0.36, 0.12, Y + 1.95), 0.16, FIGURE, { size: 3.4 });
  if (kind === 'agriculture') {
    B.geometry(GEO.cone6, along(P(-0.95, 0.38, Y + 0.32), P(-0.72, -0.12, Y + 1.85), 0.34), FIGURE); // the cornucopia, mouth down
    B.geometry(GEO.ico, place(...P(-0.98, 0.5, Y + 0.28), 0.34, 0.26, 0.34), FIGURE); // its spill of fruit and corn
    const [wx, , wz] = P(0.86, -0.05, 0);
    B.geometry(SHEAF, place(wx, Y + 0.75, wz, 1, 1.5, 1, rot), FIGURE); // the wheat sheaf, bound
    B.geometry(GEO.cone6, place(wx, Y + 1.72, wz, 0.42, 0.45, 0.42, rot, Math.PI), FIGURE); // its ears splaying out
  } else block(0.86, -0.05, Y, Y + 1.3, 0.62, 0.62, FIGURE); // (a squared stone at her side)
}

export function buildLaSallePlaza({ B, world, surface, keepClear }) {
  const y0 = surface.heightAt(FOUNTAIN.x, FOUNTAIN.z);
  // the paving: maroon and charcoal diamonds on a grid (under snow in winter)
  if (!WINTER) for (let i = 0, x = PLAZA.x0 + 2.2; x < PLAZA.x1 - 1.5; x += 3.9, i++) for (let j = 0, z = PLAZA.z0 + 1.9; z < PLAZA.z1 - 1.2; z += 3.9, j++) {
    if (Math.hypot(x - FOUNTAIN.x, z - FOUNTAIN.z) < FOUNTAIN.r + 1.4 || PLANTERS.some(([px, pz]) => Math.abs(x - px) < 1.6 && Math.abs(z - pz) < 1.6)) continue;
    const y = surface.heightAt(x, z) + 0.012, d = 1.25;
    B.face([x - d, y, z], [x, y, z - d], [x + d, y, z], [x, y, z + d], UP, (i + j) % 2 ? PAVE_A : PAVE_B, { offset: -2 });
  }
  for (const st of STATUES) { goddess(B, world, st, y0); keepClear.push({ x: st.x, z: st.z, r: 3 }); }
  // the fountain: the octagonal basin, its water, the stepped centrepiece and its jet (the water frozen over in winter)
  const { x: fx, z: fz, r } = FOUNTAIN;
  const oct = (ap) => Array.from({ length: 8 }, (_, i) => { const a = Math.PI / 8 + (i * Math.PI) / 4, c = ap / Math.cos(Math.PI / 8); return [fx + Math.cos(a) * c, fz + Math.sin(a) * c]; });
  B.extrude({ outer: oct(r), holes: [oct(r - 0.35)] }, y0, y0 + 0.5, BASIN_TOP, BASIN);
  B.extrude({ outer: oct(r - 0.35), holes: [] }, y0, y0 + 0.36, WINTER ? '#dfe6ee' : WATER, BASIN, { cast: false });
  for (const [h0, h1, w] of [[0.36, 0.86, 1.0], [0.86, 1.42, 0.72], [1.42, 1.9, 0.46], [1.9, 2.02, 0.6]]) B.box(fx - w / 2, y0 + h0, fz - w / 2, fx + w / 2, y0 + h1, fz + w / 2, BASIN_TOP);
  if (!WINTER) {
    B.geometry(GEO.cone6, place(fx, y0 + 2.62, fz, 0.16, 1.2, 0.16), JET, { cast: false, glow: true });
    B.geometry(GEO.cyl8, place(fx, y0 + 0.38, fz, 0.9, 0.03, 0.9), JET, { cast: false, glow: true }); // the splash round its foot
  }
  world.addCircle(fx, fz, r + 0.1);
  keepClear.push({ x: fx, z: fz, r: r + 1.2 });
  // the planters: granite boxes of clipped evergreens
  for (const [px, pz] of PLANTERS) {
    B.box(px - 1.4, y0, pz - 1.36, px + 1.4, y0 + 0.6, pz + 1.36, PLANTER);
    B.box(px - 1.15, y0 + 0.6, pz - 1.1, px + 1.15, y0 + 1.05, pz + 1.1, SHRUB);
    world.addBox(px - 1.4, pz - 1.36, px + 1.4, pz + 1.36);
  }
  keepClear.push({ x0: -468.5, x1: -456.8, z0: 877.9, z1: 894.2 });
}
