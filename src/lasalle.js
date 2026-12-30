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
const GRANITE = '#6f6369', SANDSTONE = '#cdbb9c', SANDSTONE_LT = '#dccdb0';
const BASIN = '#8d8690', BASIN_TOP = '#a9a2ac', WATER = '#8fe3ef', JET = '#f4fdff', PLANTER = '#a59ea8', SHRUB = '#6f9a5e';
const PAVE_A = '#a3878d', PAVE_B = '#8a8696';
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

// --- the goddesses' sculpted forms --------------------------------------------------------------------------------
const FIGURE = '#d9cdb6', FIGURE_SH = '#c9bca2', FIGURE_DK = '#b4a68b', PED_SH = '#b9a584', PED_LT = '#cfc0a0';
const LIMB = new THREE.CylinderGeometry(0.85, 1, 1, 8, 1, false); // a tapered limb, wide at its base
const RING = new THREE.TorusGeometry(1, 0.14, 6, 18).rotateX(Math.PI / 2); // a band round the vertical (belt, wreath, fillet)
const RIM = new THREE.TorusGeometry(1, 0.14, 6, 18); // a ring facing forward (a horn's mouth, a pedestal's wreath)
/** The robed body: a lathe from the hem to the shoulders with deep drapery folds cut into it. */
const ROBE = (() => {
  const prof = [[0.62, 0], [0.6, 0.1], [0.54, 0.32], [0.49, 0.62], [0.45, 0.98], [0.41, 1.34], [0.36, 1.66], [0.295, 1.86], [0.32, 2.02], [0.385, 2.18], [0.42, 2.32], [0.4, 2.44], [0.29, 2.52], [0.16, 2.56]];
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 22), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z), th = Math.atan2(x, z);
    const fall = Math.max(0, Math.min(1, (2.05 - y) / 2.05)), amp = 0.062 * Math.pow(fall, 0.7) * (0.72 + 0.28 * Math.sin(y * 3.1 + 0.6));
    const nr = r + amp * (Math.sin(th * 7 + y * 1.5) + 0.55 * Math.sin(th * 12 - y * 2.2 + 0.7));
    p.setX(i, Math.sin(th) * nr); p.setZ(i, Math.cos(th) * nr);
  }
  return g;
})();
/** Industry's cogwheel: a 14-tooth gear, extruded with its face in the XY plane. */
const COG = (() => {
  const N = 14, ro = 0.68, rr = 0.565, sh = new THREE.Shape();
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, w = (Math.PI / N) * 0.52;
    [[rr, a - w], [ro, a - w * 0.62], [ro, a + w * 0.62], [rr, a + w]].forEach(([r, ang], k) => { const px = Math.cos(ang) * r, py = Math.sin(ang) * r; if (!i && !k) sh.moveTo(px, py); else sh.lineTo(px, py); });
  }
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.14, bevelEnabled: false, curveSegments: 1 });
  return g.translate(0, 0, -0.07);
})();
/** A smooth tapered tube through the points `pts` with radii `radii` (the cornucopia's horn, a draped sash). */
function tubeGeo(pts, radii, seg = 10, steps = 12) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), fr = curve.computeFrenetFrames(steps, false), pos = [], idx = [];
  const R = (t) => { const f = t * (radii.length - 1), i = Math.min(radii.length - 2, Math.floor(f)); return radii[i] + (radii[i + 1] - radii[i]) * (f - i); };
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, c = curve.getPointAt(t), n = fr.normals[i], b = fr.binormals[i], r = R(t);
    for (let k = 0; k < seg; k++) { const a = (k / seg) * Math.PI * 2, ca = Math.cos(a) * r, sa = Math.sin(a) * r; pos.push(c.x + n.x * ca + b.x * sa, c.y + n.y * ca + b.y * sa, c.z + n.z * ca + b.z * sa); }
  }
  for (let i = 0; i < steps; i++) for (let k = 0; k < seg; k++) { const a = i * seg + k, b = i * seg + ((k + 1) % seg), c = a + seg, d = b + seg; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}
/** A bound wheat sheaf, its stalks rising and splaying into ears. */
function wheat(put, limb, ball, wx, wz) {
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + 0.3, sp = 0.1 + (k % 2) * 0.05, c = Math.cos(a), sn = Math.sin(a);
    const b0 = [wx + c * sp * 0.7, 0.12, wz + sn * sp * 0.7], m = [wx + c * sp * 0.25, 1.04, wz + sn * sp * 0.25], tp = [wx + c * sp * 1.9, 1.62 + (k % 3) * 0.07, wz + sn * sp * 1.9];
    limb(b0, m, 0.028, FIGURE_SH); limb(m, tp, 0.022, FIGURE_SH);
    ball(tp[0] + c * 0.05, tp[1] + 0.12, tp[2] + sn * 0.05, 0.065, 0.17, 0.065, FIGURE, 0, 0, -c * 0.28);
  }
  put(RING, place(wx, 1.04, wz, 0.145, 0.6, 0.145), FIGURE_SH);
}

/** One goddess on her pedestal at (x, z) facing (fx, fz), the plaza floor at y0. */
function goddess(B, world, { x, z, face: [fx, fz], kind }, y0) {
  const rot = Math.atan2(fx, fz); // local x = (fz, −fx): the figure's left; local z = the way she faces
  const P = (a, f, y) => [x + fz * a + fx * f, y, z - fx * a + fz * f];
  const block = (a, f, y0b, y1b, sa, sf, color) => { const [px, , pz] = P(a, f, 0); B.obox(px, (y0b + y1b) / 2, pz, sa, y1b - y0b, sf, rot, color, { size: 3.4 }); };
  block(0, 0, y0, y0 + 0.45, 3.2, 1.6, GRANITE); // the polished granite plinth
  block(0, 0, y0 + 0.45, y0 + 1.45, 2.9, 1.35, SANDSTONE); // the pedestal
  block(0, 0, y0 + 0.62, y0 + 0.72, 3.02, 1.44, SANDSTONE_LT); // its foot moulding
  block(0, 0, y0 + 1.45, y0 + 1.59, 3.1, 1.5, SANDSTONE_LT); // its cornice
  block(0, 0, y0 + 1.59, y0 + 1.81, 2.5, 1.1, FIGURE); // the statue's own base
  // a recessed panel and a carved wreath on the pedestal's face
  block(0, 0.675, y0 + 0.78, y0 + 1.36, 2.05, 0.03, PED_SH);
  block(0, 0.69, y0 + 0.83, y0 + 1.31, 1.82, 0.025, PED_LT);
  { const [wx, , wz] = P(0, 0.725, 0); B.geometry(RIM, place(wx, y0 + 1.07, wz, 0.12, 0.12, 0.12, rot), SANDSTONE_LT); }
  world.addPolygon([P(-1.6, -0.8, 0), P(1.6, -0.8, 0), P(1.6, 0.8, 0), P(-1.6, 0.8, 0)].map(([px, , pz]) => [px, pz]));

  // the figure in her own frame: x to her left, y up from its base, z the way she faces
  const Y = y0 + 1.81, s = kind === 'agriculture' ? -1 : 1; // (s: the side her lowered arm is on; −1 = her right)
  const fig = new THREE.Matrix4().makeRotationY(rot).setPosition(x, Y, z);
  const put = (geo, m, color = FIGURE, opts) => B.geometry(geo, fig.clone().multiply(m), color, opts);
  const at = (px, py, pz, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) => place(px, py, pz, sx, sy, sz, ry, rx, rz);
  const ball = (px, py, pz, sx, sy, sz, color = FIGURE, ry = 0, rx = 0, rz = 0) => put(GEO.ico2, at(px, py, pz, sx, sy, sz, ry, rx, rz), color);
  const limb = (a, b, r, color = FIGURE) => put(LIMB, along(a, b, r), color);

  // the robed body: one lathe with the folds cut in, a little flattened front to back; her feet under the hem
  put(ROBE, at(0, 0, 0, 1, 1, 0.84));
  ball(-0.19, 0.09, 0.4, 0.13, 0.075, 0.23); ball(0.2, 0.09, 0.38, 0.13, 0.075, 0.22);
  // the belt, the sash across the bodice and the folded neckline
  put(RING, at(0, 1.87, 0, 0.3, 0.42, 0.255), FIGURE_SH);
  put(tubeGeo([[0.27, 2.46, 0.22], [0.16, 2.3, 0.34], [-0.02, 2.14, 0.35], [-0.2, 1.99, 0.31], [-0.28, 1.9, 0.26]], [0.09, 0.085, 0.075, 0.07, 0.055]), new THREE.Matrix4(), FIGURE_SH);
  put(RING, at(0, 2.54, 0.005, 0.22, 0.5, 0.185), FIGURE_SH);
  // neck and head: a small nose and chin, the hair parted and gathered in a bun, a fillet round it
  put(GEO.cyl8, at(0, 2.61, 0, 0.12, 0.26, 0.12));
  ball(0, 2.89, 0.02, 0.198, 0.255, 0.215);
  ball(0, 2.78, 0.09, 0.125, 0.115, 0.14);
  put(GEO.cone6, at(0, 2.865, 0.19, 0.042, 0.12, 0.042, 0, Math.PI / 2));
  ball(0, 2.94, -0.04, 0.225, 0.235, 0.23, FIGURE_SH); // the hair
  ball(0, 3.02, 0.1, 0.17, 0.075, 0.13, FIGURE_SH); // the parted fringe
  ball(0, 2.95, -0.235, 0.135, 0.145, 0.13, FIGURE_SH); // the bun
  ball(-0.175, 2.82, -0.02, 0.085, 0.16, 0.11, FIGURE_SH); ball(0.175, 2.82, -0.02, 0.085, 0.16, 0.11, FIGURE_SH); // the side waves
  put(RING, at(0, 2.985, -0.01, 0.238, 0.7, 0.228), FIGURE_DK); // the fillet

  // the arms: the lowered one reaches her attribute, the other is bent with her hand on her hip
  const h = -s;
  const Wl = kind === 'agriculture' ? [s * 0.64, 1.6, 0.19] : [s * 0.74, 1.58, 0.13];
  const Hd = kind === 'agriculture' ? [s * 0.67, 1.45, 0.25] : [s * 0.84, 1.43, 0.12];
  const S = [s * 0.41, 2.42, 0.01], E = [s * 0.55, 1.99, 0];
  limb(S, E, 0.158); ball(...E, 0.145, 0.145, 0.145); limb(E, Wl, 0.13); ball(...Hd, 0.085, 0.13, 0.105, FIGURE, 0, 0.35); ball(...S, 0.165, 0.16, 0.165);
  const S2 = [h * 0.41, 2.42, 0.01], E2 = [h * 0.79, 2.02, -0.03], W2 = [h * 0.47, 1.87, 0.1];
  limb(S2, E2, 0.158); ball(...E2, 0.145, 0.145, 0.145); limb(E2, W2, 0.13); ball(h * 0.36, 1.85, 0.155, 0.11, 0.13, 0.1); ball(...S2, 0.165, 0.16, 0.165);

  if (kind === 'agriculture') {
    // the cornucopia in her lowered hand: a horn curving up from a curled tip at her feet, its mouth full of fruit
    put(tubeGeo([[-0.74, 0.34, 0.08], [-0.92, 0.58, 0.14], [-0.88, 0.95, 0.19], [-0.77, 1.28, 0.23], [-0.69, 1.56, 0.26], [-0.67, 1.82, 0.27]], [0.045, 0.09, 0.15, 0.22, 0.29, 0.355]), new THREE.Matrix4());
    { // the rolled rim of the mouth, tilted up and a little outward
      const m = new THREE.Matrix4().compose(new THREE.Vector3(-0.665, 1.83, 0.27), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0.1, 1, 0.06).normalize()), new THREE.Vector3(0.355, 0.355, 0.355));
      put(RIM, m, FIGURE_SH);
    }
    for (const [px, py, pz, r, c] of [[-0.79, 1.93, 0.26, 0.14, FIGURE], [-0.56, 1.99, 0.29, 0.15, FIGURE], [-0.68, 2.1, 0.21, 0.13, FIGURE], [-0.49, 1.87, 0.36, 0.11, FIGURE_SH], [-0.86, 2.02, 0.32, 0.1, FIGURE_DK], [-0.67, 1.95, 0.4, 0.1, FIGURE_SH], [-0.44, 2.03, 0.33, 0.085, FIGURE_DK]]) ball(px, py, pz, r, r * 0.95, r, c);
    // the wheat sheaf at her other side, bound at the waist and splaying above
    wheat(put, limb, ball, 0.86, -0.04);
  } else {
    // the cogwheel at her lowered side: a toothed gear for Industry, resting on the base under her hand
    const gy = 0.68, gx = s * 0.86, gz = 0.08, ry = s * 0.35, nx = Math.sin(ry), nz = Math.cos(ry);
    put(COG, at(gx, gy, gz, 1, 1, 1, ry));
    put(GEO.cyl8, at(gx + nx * 0.085, gy, gz + nz * 0.085, 0.36, 0.02, 0.36, ry, Math.PI / 2), FIGURE_DK); // the recessed web
    put(GEO.cyl8, at(gx + nx * 0.14, gy, gz + nz * 0.14, 0.13, 0.12, 0.13, ry, Math.PI / 2), FIGURE_SH); // the hub
    for (let k = 0; k < 4; k++) { // its spokes
      const a = (k / 4) * Math.PI * 2 + 0.4, px = Math.cos(a) * 0.3, py = Math.sin(a) * 0.3;
      put(new THREE.BoxGeometry(1, 1, 1), at(gx + px * Math.cos(ry) + nx * 0.095, gy + py, gz - px * Math.sin(ry) + nz * 0.095, 0.09, 0.42, 0.03, ry, 0, a), FIGURE);
    }
  }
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
