// landmarks.js — hand-modelled Chicago heroes and public art at their real coordinates, in the
// same outline-free flat toon style as everything else. Positions / OSM footprints come from the
// bake (data/chicago-loop.json → landmarks[]), which has already removed any generic OSM
// building that overlapped them, so nothing clips.
//
// Colliders: big bases (buildings, fountain basins, stage, tower blocks, Chagall's wall) collide;
// plaza sculptures only collide where their feet / pedestal actually touch the ground.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GEO, place } from './builder.js';
import { PALETTE, toon } from './materials.js';
import { groundAt } from './terrain.js';
import { HEIGHT_SCALE, SLAB_H } from './mapData.js';
import { TILE } from './shop-atlas.js';
import { MACYS_LOOKS, macysFaces, macysBays } from './macys.js';
import { VIEW_CEILING } from './cameraRig.js';
import { CAMPUS_BUILDERS } from './museum-campus.js';
import { SOUTH_LOOP_BUILDERS } from './south-loop.js';
import { RIVER_NORTH_BUILDERS } from './river-north.js';
import { pritzkerBowl } from './millennium.js';
import { buildLaSallePlaza } from './lasalle.js';
import { buildChasePlaza } from './chase-plaza.js';
import { theatreSign } from './theatre-sign.js';
import { aicLions } from './aic-lions.js';
import { LIB, libraryBays, libraryDress } from './library-dress.js';
import * as gothic from './churches.js';
import { WINTER } from './calendar.js';

const UP = [0, 1, 0];

/**
 * One of Macy's (Marshall Field's) great bronze clocks over a State Street corner at (x, z): a scrolled bracket out
 * of the corner, the clock hung under its end on a rod — a square case with corner pilasters, a moulded base and
 * cornice, a domed top with an urn finial and a pendant drop below — and a dial on each side (gilt bezel, cream face,
 * hour marks, hands at ten past ten). Verdigris bronze, squared to the building; drawn with the full Tier 1 ink.
 */
function fieldClock(B, x, z, ob, outlines, bronze, dial) {
  const dx = x - ob.cx, dz = z - ob.cz, L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L;
  const cx = x + ux * 2.2, cz = z + uz * 2.2, cy = 6.2, GILT = '#b8955a', INK = '#1d1f24', T1 = { tier1: true };
  // where the wall really is, back along the diagonal from the clock (the box's corner can stand out past a cut corner)
  let reach = 2.2;
  for (const ring of outlines) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j], [bx, bz] = ring[i], ex = bx - ax, ez = bz - az, den = -ux * ez + uz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - cx) * ez - (az - cz) * ex) / den, u = ((ax - cx) * -uz + (az - cz) * ux) / den; // (cx, cz) − t·(ux, uz) = a + u·e
    if (t > 0.3 && u >= 0 && u <= 1) reach = Math.min(reach, t);
  }
  const at = new THREE.Matrix4().makeRotationY(ob.rot).setPosition(cx, cy, cz); // (clock space: y up from its centre)
  const put = (g, color, opts = T1) => { B.geometry(g, at, color, opts); g.dispose(); };
  const lathe = (pts, segs = 20) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs);
  const rbox = (w, h, d, r, y, color, x0 = 0, z0 = 0) => put(new RoundedBoxGeometry(w, h, d, 1, r).translate(x0, y, z0), color);
  // the case, its pilasters, base and cornice
  rbox(1.46, 1.86, 1.46, 0.06, 0, bronze);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) rbox(0.2, 1.9, 0.2, 0.05, 0, bronze, sx * 0.73, sz * 0.73);
  rbox(1.72, 0.14, 1.72, 0.05, -1.0, bronze);
  rbox(1.62, 0.08, 1.62, 0.03, -1.1, GILT);
  rbox(1.78, 0.16, 1.78, 0.06, 1.0, bronze);
  rbox(1.66, 0.06, 1.66, 0.025, 0.9, GILT);
  // the domed top and its urn finial; the pendant drop under the base
  put(lathe([[0.84, 1.07], [0.8, 1.16], [0.6, 1.3], [0.4, 1.42], [0.2, 1.5], [0.001, 1.52]], 4).rotateY(Math.PI / 4), bronze); // (a square dome: 4 sides)
  put(lathe([[0.001, 1.5], [0.12, 1.52], [0.16, 1.6], [0.1, 1.68], [0.13, 1.78], [0.08, 1.86], [0.001, 1.88]], 14), GILT);
  put(lathe([[0.001, -1.14], [0.32, -1.14], [0.28, -1.22], [0.18, -1.32], [0.1, -1.46], [0.04, -1.58], [0.001, -1.64]], 14), bronze);
  put(new THREE.SphereGeometry(0.07, 10, 6).translate(0, -1.66, 0), GILT);
  // the rod it hangs from, under the bracket's end
  put(new THREE.CylinderGeometry(0.05, 0.05, 0.42, 8).translate(0, 2.08, 0), bronze);
  // the dials
  for (let k = 0; k < 4; k++) {
    const face = new THREE.Matrix4().makeRotationY((k * Math.PI) / 2).multiply(new THREE.Matrix4().makeTranslation(0, 0.05, 0.735));
    const on = (g, color) => put(g.applyMatrix4(face), color);
    on(new THREE.TorusGeometry(0.55, 0.05, 6, 28), GILT); // the bezel (clear of the corner pilasters)
    on(new THREE.CircleGeometry(0.53, 28).translate(0, 0, 0.012), dial);
    for (let h = 0; h < 12; h++) { // hour marks, the quarters heavier
      const a = (h / 12) * Math.PI * 2, big = h % 3 === 0;
      on(new THREE.BoxGeometry(big ? 0.05 : 0.03, big ? 0.13 : 0.08, 0.012).translate(0, 0.43, 0.022).applyMatrix4(new THREE.Matrix4().makeRotationZ(-a)), INK);
    }
    on(new THREE.BoxGeometry(0.045, 0.27, 0.014).translate(0, 0.12, 0.034).applyMatrix4(new THREE.Matrix4().makeRotationZ((Math.PI * 2 * 10) / 12 * -1 + Math.PI * 2)), INK); // hour hand at ten
    on(new THREE.BoxGeometry(0.032, 0.4, 0.014).translate(0, 0.18, 0.04).applyMatrix4(new THREE.Matrix4().makeRotationZ((-Math.PI * 2 * 2) / 12)), INK); // minute hand at two (ten past)
    on(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 10).rotateX(Math.PI / 2).translate(0, 0, 0.045), GILT);
  }
  // the bracket, bolted into the corner: a heavy wall plate, a thick arm out over the clock with a curl at its end, and a
  // scrolled brace under it from lower down the wall (both start inside the wall, so it never looks hung in the air)
  const wx = cx - ux * reach, wz = cz - uz * reach, top = cy + 2.3; // (the wall, on the diagonal)
  const curve = (pts, r, color) => {
    const c = new THREE.CatmullRomCurve3(pts.map(([a, y]) => new THREE.Vector3(wx + ux * a, y, wz + uz * a)));
    const g = new THREE.TubeGeometry(c, 24, r, 8, false);
    B.geometry(g, new THREE.Matrix4(), color, T1);
    g.dispose();
  };
  const r = reach;
  curve([[-0.4, top], [0.4, top + 0.04], [r * 0.6, top + 0.03], [r - 0.12, top], [r + 0.05, top - 0.12], [r - 0.06, top - 0.24], [r - 0.16, top - 0.14]], 0.12, bronze);
  curve([[-0.3, cy + 0.75], [0.25, cy + 1.05], [r * 0.38, cy + 1.6], [r * 0.62, top - 0.08]], 0.085, bronze);
  curve([[0.25, cy + 1.05], [0.48, cy + 0.86], [0.36, cy + 0.72], [0.24, cy + 0.82], [0.32, cy + 0.92]], 0.06, bronze); // the brace's lower curl
  const plate = new RoundedBoxGeometry(0.6, 2.0, 0.6, 1, 0.08);
  B.geometry(plate, new THREE.Matrix4().makeRotationY(Math.atan2(ux, uz)).setPosition(wx - ux * 0.12, cy + 1.45, wz - uz * 0.12), bronze, T1); // the wall plate
  plate.dispose();
}

// --- frame helpers ---------------------------------------------------------------------------
/** Local frame of an oriented box {cx, cz, rot, hw, hd}: a along local x, b along local z. */
function frame(o) {
  const ux = Math.cos(o.rot), uz = -Math.sin(o.rot), vx = Math.sin(o.rot), vz = Math.cos(o.rot);
  return {
    at: (a, b) => [o.cx + a * ux + b * vx, o.cz + a * uz + b * vz],
    /** Face whose outward normal points most along world direction (dx, dz). */
    face(dx, dz) {
      const du = ux * dx + uz * dz, dv = vx * dx + vz * dz;
      if (Math.abs(du) >= Math.abs(dv)) {
        const s = Math.sign(du) || 1;
        return { a: s * o.hw, b: 0, nx: ux * s, nz: uz * s, tx: vx, tz: vz, half: o.hd, depth: o.hw };
      }
      const s = Math.sign(dv) || 1;
      return { a: 0, b: s * o.hd, nx: vx * s, nz: vz * s, tx: ux, tz: uz, half: o.hw, depth: o.hd };
    },
    corners: () => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sa, sb]) => [o.cx + sa * o.hw * ux + sb * o.hd * vx, o.cz + sa * o.hw * uz + sb * o.hd * vz]),
  };
}
const rectRing = (cx, cz, w, d, rot) => {
  const o = { cx, cz, rot, hw: w / 2, hd: d / 2 };
  return frame(o).corners();
};
/** Matrix whose local x = tangent (tx,tz), y = up, z = outward normal (nx,nz), origin (x,y,z). */
function faceMatrix(x, y, z, tx, tz, nx, nz) {
  // keep the basis right-handed (tangent × up = normal): a mirrored frame turns boxes inside out and
  // their faces get culled (frontEdge's frames are mirrored; the box itself is symmetric, so flip t)
  if (-tz * nx + tx * nz < 0) { tx = -tx; tz = -tz; }
  return new THREE.Matrix4().makeBasis(new THREE.Vector3(tx, 0, tz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx, 0, nz)).setPosition(x, y, z);
}
/** Box given in a face frame: offset (t, y, n) from the face origin, size (st, sy, sn). */
function faceBox(B, F, t, y, n, st, sy, sn, color, opts) {
  const m = faceMatrix(F.x + F.tx * t + F.nx * n, y, F.z + F.tz * t + F.nz * n, F.tx, F.tz, F.nx, F.nz);
  B.mbox(m, st, sy, sn, color, opts);
}
/**
 * Footprint of a skybridge `w` wide between two neighbouring buildings: from ring a's wall facing ring b
 * straight across the gap into b, `fromEast` metres in from the eastern end of a's wall. Null if the
 * walls don't face each other across a short gap.
 */
function gapSpan(a, b, w, fromEast) {
  const cen = (r) => r.reduce((m, p) => [m[0] + p[0] / r.length, m[1] + p[1] / r.length], [0, 0]);
  const [ax, az] = cen(a), [bx, bz] = cen(b);
  let best = null;
  for (let i = 0; i < a.length; i++) {
    const p = a[i], q = a[(i + 1) % a.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (L < w + 4) continue;
    const tx = (q[0] - p[0]) / L, tz = (q[1] - p[1]) / L;
    let nx = tz, nz = -tx;
    if ((p[0] + q[0]) / 2 * nx + (p[1] + q[1]) / 2 * nz < ax * nx + az * nz) { nx = -nx; nz = -nz; } // outward
    const facing = ((bx - ax) * nx + (bz - az) * nz) / Math.hypot(bx - ax, bz - az);
    if (facing > 0.6 && (!best || facing > best.facing)) best = { p, q, L, tx, tz, nx, nz, facing };
  }
  if (!best) return null;
  const { p, q, L, tx, tz, nx, nz } = best;
  const east = q[0] > p[0] ? 1 : 0; // walk in from the eastern end
  const t = Math.max(w / 2 + 1, Math.min(L - w / 2 - 1, east ? L - fromEast : fromEast));
  const ox = p[0] + tx * t, oz = p[1] + tz * t;
  // distance across the gap to b's wall along the normal
  let D = Infinity;
  for (let i = 0; i < b.length; i++) {
    const [cx, cz] = b[i], [dx, dz] = b[(i + 1) % b.length], ex = dx - cx, ez = dz - cz;
    const den = nx * ez - nz * ex;
    if (Math.abs(den) < 1e-6) continue;
    const s1 = ((cx - ox) * ez - (cz - oz) * ex) / den, u = ((cx - ox) * nz - (cz - oz) * nx) / den;
    if (s1 > 0 && u >= 0 && u <= 1) D = Math.min(D, s1);
  }
  if (!(D < 40)) return null;
  const h = w / 2, in0 = -0.6, in1 = D + 0.6; // tucked into both walls
  return [[ox - tx * h + nx * in0, oz - tz * h + nz * in0], [ox + tx * h + nx * in0, oz + tz * h + nz * in0],
    [ox + tx * h + nx * in1, oz + tz * h + nz * in1], [ox - tx * h + nx * in1, oz - tz * h + nz * in1]];
}
/**
 * A flag on a pole raked out from a facade at 45° (frame F, at tangent offset t, height y, out n),
 * hanging below the outer part of the pole; drawn on both faces. kind: 'usa' | 'chicago'.
 */
function artFlag(B, F, t, y, n, kind) {
  const L = 4.6, c = Math.SQRT1_2;
  const P = (s, drop = 0, side = 0) => [F.x + F.tx * (t + side) + F.nx * (n + s * c), y + s * c - drop, F.z + F.tz * (t + side) + F.nz * (n + s * c)];
  B.beam(...P(0), ...P(L), 0.09, '#d8d2c2');
  B.geometry(GEO.ico, place(...P(L + 0.12), 0.14, 0.14, 0.14), '#d6b35a'); // finial
  // hung by its short (hoist) edge along the outer end of the pole, the long side hanging down
  const s0 = L - 1.85, s1 = L - 0.15, H = 2.8;
  const quad = (u0, u1, v0, v1, color, k) => { // u along the hoist (pole base → tip), v down the flag's length
    for (const side of [1, -1]) {
      const off = side * (0.02 + k * 0.006);
      const pt = (u, v) => P(s0 + (s1 - s0) * u, H * v, off);
      B.face(pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1), [F.tx * side, 0, F.tz * side], color, { cast: false });
    }
  };
  if (kind === 'usa') {
    quad(0, 1, 0, 1, '#f4f2ec', 0);
    for (let i = 0; i < 7; i += 2) quad(i / 7, (i + 1) / 7, 0, 1, '#c8323c', 1); // stripes run down the length
    quad(3 / 7, 1, 0, 0.4, '#2a3f8f', 2); // canton: the top of the hoist (towards the pole tip)
    for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) quad(0.5 + i * 0.24, 0.58 + i * 0.24, 0.06 + j * 0.11, 0.1 + j * 0.11, '#f4f2ec', 3);
  } else {
    quad(0, 1, 0, 1, '#f7f7f4', 0);
    for (const u of [1 / 6, 2 / 3]) quad(u, u + 1 / 6, 0, 1, '#7fc4e8', 1); // the two blue bars, down the length
    for (let i = 0; i < 4; i++) { // four red stars (diamonds) down the middle band
      const v = 0.3 + i * 0.13;
      quad(0.44, 0.56, v - 0.04, v + 0.04, '#d8343a', 2);
    }
  }
}

function occlude(occluders, rings, top) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const r of rings) for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  occluders.push({ minX: x0, maxX: x1, minY: 0, maxY: top, minZ: z0, maxZ: z1, rings });
}
const stone = (glass = '#7d8aa3') => ({ style: 1, color: glass });
const POOL_DISC = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2); // a lamp's light pool on the ground (night only)
const DISC8 = new THREE.CircleGeometry(1, 8), DISC16 = new THREE.CircleGeometry(1, 16); // flat discs facing +z (medallions, clock faces)
const PLANE1 = new THREE.PlaneGeometry(1, 1); // a unit quad facing +z (bars, spokes)

/**
 * The real street frontage of a footprint: among edges whose outward normal faces (dx, dz), the one
 * furthest out in that direction (e.g. the Chicago Theatre's State St front, not an inner wall).
 */
function inside(x, z, ring) {
  let s = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) s = !s;
  }
  return s;
}
function frontEdge(ring, dx, dz) {
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 6) continue;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    let nx = (bz - az) / L, nz = -(bx - ax) / L;
    if (inside(mx + nx * 0.5, mz + nz * 0.5, ring)) { nx = -nx; nz = -nz; } // make it point outward
    if (nx * dx + nz * dz < 0.85) continue;
    const reach = mx * dx + mz * dz;
    if (!best || reach > best.reach + 0.5) best = { x: mx, z: mz, nx, nz, tx: -nz, tz: nx, half: L / 2, reach };
  }
  return best;
}

/** Long edges of a footprint with outward normals: [{x, z, nx, nz, tx, tz, half}]. */
function outerEdges(ring, minLen = 10) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < minLen) continue;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    let nx = (bz - az) / L, nz = -(bx - ax) / L;
    if (inside(mx + nx * 0.5, mz + nz * 0.5, ring)) { nx = -nx; nz = -nz; }
    out.push({ x: mx, z: mz, nx, nz, tx: -nz, tz: nx, half: L / 2 });
  }
  return out;
}
/** Footprint shrunk inward by d (mitred; fine for the blocky landmark outlines). */
function insetRing(ring, d) {
  let a2 = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a2 += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  const n = ring.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = ring[(i - 1 + n) % n], c = ring[i], q = ring[(i + 1) % n];
    const n1 = [-(c[1] - p[1]), c[0] - p[0]], n2 = [-(q[1] - c[1]), q[0] - c[0]];
    const l1 = Math.hypot(...n1) || 1, l2 = Math.hypot(...n2) || 1;
    let mx = n1[0] / l1 + n2[0] / l2, mz = n1[1] / l1 + n2[1] / l2;
    const ml = Math.hypot(mx, mz) || 1;
    mx /= ml; mz /= ml;
    const cos = Math.max(0.35, mx * (n1[0] / l1) + mz * (n1[1] / l1));
    const s = (a2 > 0 ? -1 : 1) * (d / cos);
    out.push([c[0] + mx * s, c[1] + mz * s]);
  }
  // make sure we went inward (flip if the probe says otherwise)
  const [cx, cz] = out[0];
  return inside(cx, cz, ring) ? out : insetRing.flip(ring, d);
}
insetRing.flip = (ring, d) => insetRing(ring.slice().reverse(), d);
/** Footprint grown outward by d: insetRing's mitred corners mirrored through the originals. */
const outsetRing = (ring, d) => insetRing(ring, d).map(([x, z], i) => [2 * ring[i][0] - x, 2 * ring[i][1] - z]);

let petalGeo = null, petalOpenGeo = null;
/**
 * Marina City's scalloped "corncob" balcony slab (outer radius 10.4, inner cusp 8.3): 16 scallops of 4 points
 * (252 triangles; 6 points made 380 and the extra facets never read; 3 turns the scallops into a zig-zag).
 * `open`: the same slab without its top face (190), for slabs above VIEW_CEILING: the camera is always below them,
 * so a top face there only ever faces away (and the sun's shadow pass draws the undersides, not the tops).
 */
function petalGeometry(open = false) {
  if (!petalGeo) {
    const shape = new THREE.Shape();
    const N = 16, K = 4;
    for (let i = 0; i < N * K; i++) {
      const a = (i / (N * K)) * Math.PI * 2;
      const rad = 8.3 + 2.1 * Math.sqrt(Math.sin(((i % K) / K) * Math.PI));
      if (i === 0) shape.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else shape.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    shape.closePath();
    const D = 0.34;
    petalGeo = new THREE.ExtrudeGeometry(shape, { depth: D, bevelEnabled: false, curveSegments: 1 }).rotateX(-Math.PI / 2); // depth → +y
    petalGeo.clearGroups();
    const pos = petalGeo.getAttribute('position').array, keep = [];
    for (let t = 0; t < pos.length; t += 9) if (!(pos[t + 1] > D - 1e-3 && pos[t + 4] > D - 1e-3 && pos[t + 7] > D - 1e-3)) for (let k = 0; k < 9; k++) keep.push(pos[t + k]);
    petalOpenGeo = new THREE.BufferGeometry();
    petalOpenGeo.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
  }
  return open ? petalOpenGeo : petalGeo;
}

// --- blocky low-poly lettering (geometry, no textures) ------------------------------------------
export const FONT = { // (also the Jewelers Center sign's: jewelers.js)
  C: ['.###', '#...', '#...', '#...', '.###'],
  H: ['#..#', '#..#', '####', '#..#', '#..#'],
  I: ['###', '.#.', '.#.', '.#.', '###'],
  A: ['.##.', '#..#', '####', '#..#', '#..#'],
  G: ['.###', '#...', '#.##', '#..#', '.###'],
  O: ['.##.', '#..#', '#..#', '#..#', '.##.'],
  E: ['####', '#...', '###.', '#...', '####'],
  N: ['#..#', '##.#', '#.##', '#..#', '#..#'],
  F: ['####', '#...', '###.', '#...', '#...'],
  D: ['###.', '#..#', '#..#', '#..#', '###.'],
  J: ['...#', '...#', '...#', '#..#', '.##.'],
  L: ['#...', '#...', '#...', '#...', '####'],
  R: ['###.', '#..#', '###.', '#.#.', '#..#'],
  S: ['.###', '#...', '.##.', '...#', '###.'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'],
  W: ['#...#', '#...#', '#.#.#', '#.#.#', '.#.#.'],
  1: ['.#.', '##.', '.#.', '.#.', '###'],
  2: ['###.', '...#', '.##.', '#...', '####'],
  3: ['###.', '...#', '.##.', '...#', '###.'],
  4: ['#..#', '#..#', '####', '...#', '...#'],
  5: ['####', '#...', '###.', '...#', '###.'],
  6: ['.##.', '#...', '###.', '#..#', '.##.'],
  7: ['####', '...#', '..#.', '.#..', '.#..'],
  8: ['.##.', '#..#', '.##.', '#..#', '.##.'],
  9: ['.##.', '#..#', '.###', '...#', '.##.'],
  0: ['.##.', '#..#', '#..#', '#..#', '.##.'],
};
/**
 * One glyph as flat quads on a vertical plane. (cx, cy, cz) = glyph centre, (nx, nz) = the face's
 * outward normal; columns run to the viewer's right, which for that face is (nz, -nx).
 */
function glyph(B, ch, cx, cy, cz, nx, nz, cell, color, opts) {
  const rows = FONT[ch];
  if (!rows) return;
  const rx = nz, rz = -nx, w = rows[0].length;
  rows.forEach((row, r) => {
    for (let c = 0; c < w; c++) {
      if (row[c] !== '#') continue;
      let e = c;
      while (e + 1 < w && row[e + 1] === '#') e++;
      const a0 = (c - w / 2) * cell, a1 = (e + 1 - w / 2) * cell;
      const y1 = cy + (rows.length / 2 - r) * cell, y0 = y1 - cell;
      B.face([cx + rx * a0, y0, cz + rz * a0], [cx + rx * a1, y0, cz + rz * a1], [cx + rx * a1, y1, cz + rz * a1], [cx + rx * a0, y1, cz + rz * a0], [nx, 0, nz], color, opts);
      c = e;
    }
  });
}
const HALO = '#6b3a12'; // warm additive bloom around lit lettering (night only)

/** Night-only halo behind a glyph: each stroke run padded by `pad`, drawn as an additive light pool. */
function glyphHalo(B, ch, cx, cy, cz, nx, nz, cell, pad) {
  const rows = FONT[ch];
  if (!rows) return;
  const rx = nz, rz = -nx, w = rows[0].length;
  rows.forEach((row, r) => {
    for (let c = 0; c < w; c++) {
      if (row[c] !== '#') continue;
      let e = c;
      while (e + 1 < w && row[e + 1] === '#') e++;
      const a0 = (c - w / 2) * cell - pad, a1 = (e + 1 - w / 2) * cell + pad;
      const y1 = cy + (rows.length / 2 - r) * cell + pad, y0 = y1 - cell - pad * 2;
      B.face([cx + rx * a0, y0, cz + rz * a0], [cx + rx * a1, y0, cz + rz * a1], [cx + rx * a1, y1, cz + rz * a1], [cx + rx * a0, y1, cz + rz * a0], [nx, 0, nz], HALO, { pool: true });
      c = e;
    }
  });
}

/**
 * The Chicago Stock Exchange Arch (Adler & Sullivan, 1893): the Exchange's LaSalle St entrance, saved when the building
 * came down in 1972 and standing since 1977 in the Art Institute's garden at Monroe & Columbus, now beside the Modern
 * Wing. It stands on OSM way 283892909 (the hole the bake cut in the garden bed, x 414.6–427.8, z 562.4–565.1). Sullivan's
 * carved face looks south into the garden: a round-headed opening in a ring of rusticated voussoirs, a roundel in each
 * spandrel, the inscribed frieze under a deep cornice. The back on Monroe is plain limestone with a raised arch ring,
 * and a plain pier stands at the east end. The jambs are solid; the opening (6.4 m) is open to drive through.
 */
function stockExchangeArch(B, world) {
  const y0 = SLAB_H, cx = 420.7, W = 12.2, zF = 565.05; // opening centre, carved frame width, carved face
  const RI = 3.2, SPRING = 1.9, N = 8; // the opening: radius, springing height, segments of its half-circle
  const sand = '#c4a37a', carved = '#9c7b56', vouss = '#d9c29c', lime = '#d0c9b9';
  const arc = (r, a0, a1) => Array.from({ length: N - 1 }, (_, i) => { const a = a0 + ((a1 - a0) * (i + 1)) / N; return [r * Math.cos(a), SPRING + r * Math.sin(a)]; });
  const extrudeXY = (pts, z0, z1, color) => {
    const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    B.geometry(new THREE.ExtrudeGeometry(s, { depth: z1 - z0, bevelEnabled: false }), new THREE.Matrix4().makeTranslation(cx, y0, z0), color);
  };
  // a wall w wide and h tall with the opening through it
  const slab = (w, h, z0, z1, color) =>
    extrudeXY([[-w / 2, 0], [-RI, 0], [-RI, SPRING], ...arc(RI, Math.PI, 0), [RI, SPRING], [RI, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]], z0, z1, color);
  // the ring between radii r0 and r1 round the opening, its legs running down to the ground
  const band = (r0, r1, z0, z1, color) =>
    extrudeXY([[-r1, 0], [-r1, SPRING], ...arc(r1, Math.PI, 0), [r1, SPRING], [r1, 0], [r0, 0], [r0, SPRING], ...arc(r0, 0, Math.PI), [-r0, SPRING], [-r0, 0]], z0, z1, color);
  // the same ring as flat carving laid on the south face
  const S = [0, 0, 1];
  const ringFace = (r0, r1, z, color) => {
    const P = (r, a) => [cx + r * Math.cos(a), y0 + SPRING + r * Math.sin(a), z];
    for (let i = 0; i < N; i++) B.face(P(r0, (Math.PI * i) / N), P(r1, (Math.PI * i) / N), P(r1, (Math.PI * (i + 1)) / N), P(r0, (Math.PI * (i + 1)) / N), S, color);
    for (const sd of [-1, 1]) B.face([cx + sd * r0, y0, z], [cx + sd * r1, y0, z], [cx + sd * r1, y0 + SPRING, z], [cx + sd * r0, y0 + SPRING, z], S, color);
  };
  // a stone threshold over the garden bed's hole (the bed stands 0.42 m): the path through the arch
  B.box(414.5, y0, 562.35, 427.9, y0 + 0.45, 565.2, '#cbc4b4');
  slab(W, 9.3, 564.55, zF, sand); // the carved sandstone face
  slab(W, 10.4, 563.6, 564.55, lime); // its limestone backing, plain up to the top (the back on Monroe)
  slab(10.8, 8.2, 563.05, 563.6, '#d6d0c2'); // the raised panel on the back
  band(RI, 4.4, 562.45, 563.05, '#c9c2b2'); // and the arch ring on it
  B.box(426.8, y0, 563.45, 427.8, y0 + 10.45, 564.9, lime); // the plain pier at the east end
  B.box(cx - W / 2 - 0.2, y0 + 9.3, 564.55, cx + W / 2 + 0.25, y0 + 10.4, zF + 0.4, '#b8966b'); // the cornice, on the carved face only
  B.face([cx - W / 2 - 0.2, y0 + 9.5, zF + 0.42], [cx + W / 2 + 0.25, y0 + 9.5, zF + 0.42], [cx + W / 2 + 0.25, y0 + 9.8, zF + 0.42], [cx - W / 2 - 0.2, y0 + 9.8, zF + 0.42], S, '#86694a'); // its egg-and-dart
  // the opening's carved archivolt, the rusticated voussoirs (in relief) and the carved border round them
  ringFace(RI, 3.8, zF + 0.03, carved);
  band(3.8, 5.3, zF, zF + 0.12, vouss);
  ringFace(5.3, 5.65, zF + 0.03, carved);
  // a carved roundel in each spandrel
  for (const sd of [-1, 1]) {
    const rx = cx + sd * 4.5, ry = y0 + 7.3;
    B.geometry(GEO.cyl8, place(rx, ry, zF + 0.06, 1.0, 0.12, 1.0, 0, Math.PI / 2), carved);
    const o = Array.from({ length: 8 }, (_, i) => [rx + 0.7 * Math.cos((i * Math.PI) / 4), ry + 0.7 * Math.sin((i * Math.PI) / 4), zF + 0.125]);
    for (let i = 0; i < 8; i += 2) B.face([rx, ry, zF + 0.125], o[i], o[i + 1], o[(i + 2) % 8], S, '#d4bc96');
  }
  // the frieze under the cornice and its inscription: the building's name in carved capitals (one block a letter)
  B.face([cx - 5.9, y0 + 8.55, zF + 0.03], [cx + 5.9, y0 + 8.55, zF + 0.03], [cx + 5.9, y0 + 9.25, zF + 0.03], [cx - 5.9, y0 + 9.25, zF + 0.03], S, '#b1906a');
  const words = [7, 5, 8, 8], L = 0.24, GAP = 0.34, span = words.reduce((a, n) => a + n * L, 0) + GAP * (words.length - 1);
  let lx = cx - span / 2;
  for (const n of words) {
    for (let k = 0; k < n; k++, lx += L) B.face([lx + 0.04, y0 + 8.74, zF + 0.05], [lx + L - 0.04, y0 + 8.74, zF + 0.05], [lx + L - 0.04, y0 + 9.06, zF + 0.05], [lx + 0.04, y0 + 9.06, zF + 0.05], S, '#5c4834');
    lx += GAP;
  }
  // solid jambs either side of the opening
  for (const [x0, x1] of [[414.5, cx - RI], [cx + RI, 427.9]]) world.addPolygon([[x0, 562.4], [x1, 562.4], [x1, 565.5], [x0, 565.5]]);
}

function arch(B, ax, az, bx, bz, y0, h, w, color) {
  let px = ax, py = y0, pz = az;
  for (let i = 1; i <= 9; i++) {
    const t = i / 9;
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = y0 + 4 * h * t * (1 - t);
    B.beam(px, py, pz, x, y, z, w, color);
    px = x; py = y; pz = z;
  }
}

// =================================================================================================
// the Wrigley Building's clock tower and the south building round it, as OSM's building:parts have them (ways 686197567
// and 686197572): the tower's square on the river face (its first edge is that face), the block with it cut out
const WRIGLEY_TOWER = [[120, -408.3], [126.9, -418.4], [117, -425.1], [110.1, -415]];
const WRIGLEY_BLOCK = [[120, -408.3], [118.3, -405.8], [114.6, -400.3], [111.8, -396.1], [88.9, -392.9], [88.8, -395.4], [88, -420.1],
  [113.4, -426.4], [114.7, -426.8], [115.8, -427], [128, -429.7], [130.8, -430.4], [132.9, -430.8], [133.9, -431], [134.7, -430.1],
  [126.9, -418.4], [117, -425.1], [110.1, -415]];
const LONDON_CUPOLA = [103.0, -252.5]; // (the London Guarantee's round part, OSM way 443449381)
/** A spray of patina leaves fanning up and out from (x, y, z), s its scale, turned to face `ang` (the Library's acroteria). */
function leafSpray(B, x, y, z, s, ang) {
  for (let k = -2; k <= 2; k++) {
    const tilt = k * 0.48, h = (4.2 - Math.abs(k) * 0.55) * s;
    const M = new THREE.Matrix4().makeRotationY(ang).multiply(new THREE.Matrix4().makeRotationZ(-tilt)).multiply(new THREE.Matrix4().makeRotationX(-0.18));
    M.setPosition(x, y, z);
    M.multiply(new THREE.Matrix4().makeTranslation(0, h / 2, 0)).multiply(new THREE.Matrix4().makeScale(0.7 * s, h, 0.16 * s));
    B.geometry(GEO.cone6, M, k % 2 ? '#5e9c85' : '#4f8a74');
  }
}
/** A stylised owl perched at (x, y, z) looking along `ang`, seen only from afar: body, head, ear tufts, folded wings. */
const ICO1 = new THREE.IcosahedronGeometry(1, 1);
function owl(B, x, y, z, ang, c, cDk) {
  const fx = Math.sin(ang), fz = Math.cos(ang);
  B.geometry(ICO1, place(x, y + 1.6, z, 1.15, 1.6, 1.0, ang), c);
  B.geometry(ICO1, place(x + fx * 0.15, y + 3.4, z + fz * 0.15, 0.95, 0.85, 0.9, ang), c);
  for (const sd of [-1, 1]) {
    const rx = Math.cos(ang) * sd, rz = -Math.sin(ang) * sd;
    B.geometry(GEO.cone6, place(x + rx * 0.55, y + 4.35, z + rz * 0.55, 0.22, 0.7, 0.22), cDk);
    B.geometry(GEO.ico, place(x + rx * 0.85, y + 1.5, z + rz * 0.85, 0.45, 1.35, 0.85, ang), cDk); // (a folded wing)
  }
}
const BUILDERS = {
  // Willis Tower: nine bundled square tubes stepping back at floors 50 / 66 / 90 / 108.
  willis(ctx, w) {
    // nine bundled tubes in black aluminium and bronze glass (the facade shader's curtain wall: mullions, the lobby
    // glass at street level), the dark mechanical bands at the 29th, 65th, 88th and 104th floors; at street level the
    // arched glass entrance pavilion on Wacker and a canopy over the Franklin doors
    const { B, world, occluders, keepClear } = ctx;
    const T = w.size / 3, FL = (442 / 108) * HEIGHT_SCALE, rot = w.rot ?? 0;
    const F = frame({ cx: w.x, cz: w.z, rot, hw: w.size / 2, hd: w.size / 2 });
    const WALL = '#34323f', GLASS_W = '#474b62', BAND = '#22212b';
    const floors = [[50, 90, 66], [108, 108, 90], [66, 90, 50]];
    for (let row = 0; row < 3; row++)
      for (let col = 0; col < 3; col++) {
        const h = floors[row][col] * FL;
        const [cx, cz] = F.at((col - 1) * T, (row - 1) * T);
        const tube = frame({ cx, cz, rot, hw: T / 2, hd: T / 2 }).corners();
        B.building({ outer: tube, holes: [] }, 0, h, WALL, { style: 3, color: GLASS_W }, '#2b2a33');
        for (const f of [29, 65, 88, 104]) if ((f + 2) * FL < h) B.obox(cx, (f + 1) * FL, cz, T + 0.3, 2 * FL, T + 0.3, rot, BAND, { cast: false });
        B.obox(cx, h + 0.4, cz, T + 0.3, 0.8, T + 0.3, rot, BAND, { cast: false }); // (each tube's parapet)
      }
    const topY = 108 * FL;
    for (const lx of [-T / 2 - 6, -T / 2 + 6]) {
      const [bx, bz] = F.at(lx, 0);
      B.box(bx - 0.7, topY, bz - 0.7, bx + 0.7, topY + 50, bz + 0.7, '#f1f1f1');
      B.box(bx - 0.9, topY + 48, bz - 0.9, bx + 0.9, topY + 51, bz + 0.9, '#ef5a48');
    }
    // the Wacker entrance: a glass barrel vault on a low glass box, out from the west face's middle
    const hw = w.size / 2, PD = 8, PW = 18, PH = 6.5;
    {
      const [px, pz] = F.at(-hw - PD / 2, 0);
      B.obox(px, PH / 2, pz, PD, PH, PW, rot, '#8fa6ba', { lit: '#e9d3a3' });
      for (const t of [-PW / 2, -PW / 6, PW / 6, PW / 2]) { const [mx, mz] = F.at(-hw - PD, t); B.obox(mx, PH / 2, mz, 0.3, PH, 0.3, rot, '#2b2a33'); }
      const vault = new THREE.CylinderGeometry(PW / 2, PW / 2, PD, 18, 1, true, 0, Math.PI); // (its axis turned out of the face, the half that rises)
      B.geometry(vault, place(px, PH, pz, 0.55, 1, 1, rot, 0, Math.PI / 2), '#a6bccd', { lit: '#f0dcae' });
      for (const k of [-1, 0, 1]) { const [rx, rz] = F.at(-hw - PD / 2 + k * (PD / 2 - 0.2), 0); B.geometry(new THREE.TorusGeometry(PW / 2, 0.18, 4, 18, Math.PI), place(rx, PH, rz, 1, 0.55, 1, rot + Math.PI / 2), '#2b2a33'); }
      const pr = [F.at(-hw - PD, -PW / 2), F.at(-hw, -PW / 2), F.at(-hw, PW / 2), F.at(-hw - PD, PW / 2)];
      world.addPolygon(pr);
      keepClear.push({ poly: [F.at(-hw - PD - 2, -PW / 2 - 2), F.at(-hw, -PW / 2 - 2), F.at(-hw, PW / 2 + 2), F.at(-hw - PD - 2, PW / 2 + 2)] });
    }
    // the Franklin doors: a dark canopy over a run of lit glass
    {
      const [cx, cz] = F.at(hw + 1.8, 0);
      B.obox(cx, 5.2, cz, 3.6, 0.5, 20, rot, BAND);
      const [ax, az] = F.at(hw + 0.04, -9), [bx, bz] = F.at(hw + 0.04, 9);
      B.face([ax, SLAB_H, az], [bx, SLAB_H, bz], [bx, 4.6, bz], [ax, 4.6, az], [Math.cos(rot), 0, -Math.sin(rot)], '#3b4150', { lit: '#f2d9a6' });
    }
    const ring = F.corners();
    world.addPolygon(ring);
    occlude(occluders, [ring], topY);
  },

  // Marina City: twin corncobs — 19 floors of open parking spiral, then scalloped balconies.
  marina({ B, world, occluders }, m) {
    const H = 179 * HEIGHT_SCALE, FH = H / 61, s = m.r / 10.4;
    const g0 = groundAt(m.x, m.z);
    B.geometry(GEO.cyl16, place(m.x, H / 2, m.z, 6.4 * s, H, 6.4 * s), '#d8d0e6');
    for (let f = 0; f < 19; f++) B.geometry(GEO.cyl16, place(m.x, (f + 1) * FH - 0.2, m.z, 9.4 * s, 0.4, 9.4 * s), '#c2bcd8');
    for (let f = 19; f < 60; f++) B.geometry(petalGeometry(g0 + (f + 1) * FH > VIEW_CEILING), place(m.x, (f + 1) * FH - 0.55, m.z, s, 0.55 / 0.34, s), '#faf6fb');
    B.geometry(GEO.cyl16, place(m.x, H + 0.5, m.z, 9 * s, 1, 9 * s), '#faf6fb');
    B.box(m.x - 2.5 * s, H + 1, m.z - 2.5 * s, m.x + 2.5 * s, H + 3, m.z + 2.5 * s, PALETTE.hvac2);
    world.addCircle(m.x, m.z, m.r);
    occluders.push({ minX: m.x - m.r, maxX: m.x + m.r, minY: 0, maxY: H + 3, minZ: m.z - m.r, maxZ: m.z + m.r });
  },

  // Marina City's theatre, now the music hall (Goldberg, 1963–68), on Dearborn north of the west tower. It is a saddle
  // shell clad in dark lead: a tall round-topped arch on Dearborn between two square stepped pylons, sagging east
  // toward the towers almost to head height at its sides, then curling up into a lower arch on the plaza, with a thick
  // cream concrete lip all round. Very low poly (about 700 triangles): the shell is one 6 × 9 grid, the walls follow
  // its underside and the lip is a band of quads. The blue blade sign on the south-west pylon has plain light bars
  // instead of lettering (no real branding).
  musichall({ B, world, occluders, map }, lm) {
    const ring0 = lm.outlines?.[0];
    if (!ring0) return;
    const LEAD = '#5d6273', ROOF = '#666b7d', LIP = '#e6ddc6', SOFFIT = '#cfc6b0', PYLON = '#727889', LOUVRE = '#30343f';
    // square to the footprint's own walls (their length-weighted direction, mod 90°: the bake's least-area box leans
    // 5° off Dearborn here); u runs east from the Dearborn end (0 … L), v across with +v to the south (the river side)
    let c4 = 0, s4 = 0;
    ring0.forEach(([x0, z0], i) => {
      const [x1, z1] = ring0[(i + 1) % ring0.length], l = Math.hypot(x1 - x0, z1 - z0), a = Math.atan2(z1 - z0, x1 - x0);
      c4 += l * Math.cos(4 * a); s4 += l * Math.sin(4 * a);
    });
    const th = Math.atan2(s4, c4) / 4;
    const span = (dx, dz) => { let lo = Infinity, hi = -Infinity; for (const [x, z] of ring0) { const p = x * dx + z * dz; lo = Math.min(lo, p); hi = Math.max(hi, p); } return [lo, hi]; };
    const [a0, a1] = span(Math.cos(th), Math.sin(th)), [b0, b1] = span(-Math.sin(th), Math.cos(th));
    let [Ux, Uz] = a1 - a0 >= b1 - b0 ? [Math.cos(th), Math.sin(th)] : [-Math.sin(th), Math.cos(th)];
    if (Ux < 0) { Ux = -Ux; Uz = -Uz; }
    let Vx = -Uz, Vz = Ux;
    if (Vz < 0) { Vx = -Vx; Vz = -Vz; }
    const [ua, ub] = span(Ux, Uz), [va, vb] = span(Vx, Vz), vm = (va + vb) / 2;
    const L = ub - ua, ox = Ux * ua + Vx * vm, oz = Uz * ua + Vz * vm; // (origin: the middle of the Dearborn end)
    const P = (u, v, y) => [ox + Ux * u + Vx * v, y, oz + Uz * u + Vz * v];
    const rot = Math.atan2(-Uz, Ux);
    const box = (u0, u1, v0, v1, y0, y1, color, opts) => {
      const [cx, , cz] = P((u0 + u1) / 2, (v0 + v1) / 2, 0);
      B.obox(cx, (y0 + y1) / 2, cz, u1 - u0, y1 - y0, v1 - v0, rot, color, opts);
    };
    // the shell keeps clear of the towers' parking decks (radius 9.4 / 10.4 of the tower's): the west tower stands
    // right against its south side
    let vN = va - vm, vS = vb - vm, uE = L;
    for (const m of map.landmarks ?? []) {
      if (m.kind !== 'marina') continue;
      const dx = m.x - ox, dz = m.z - oz, mu = dx * Ux + dz * Uz, mv = dx * Vx + dz * Vz, keep = (m.r * 9.4) / 10.4 + 1.8;
      if (mu > -keep && mu < L + keep) {
        if (mv > 0) vS = Math.min(vS, mv - keep);
        else vN = Math.max(vN, mv + keep);
      } else if (mu >= L + keep - 1e-6 && Math.abs(mv) < vS + keep) uE = Math.min(uE, mu - keep);
    }
    const vc = (vN + vS) / 2, hD = (vS - vN) / 2;
    // the saddle: ridge R high over Dearborn, lowest ~70% of the way east, a little up again at the plaza end; the
    // sides S droop lower still; across, the profile is a round-topped arch (|t|^2.2) from side to ridge
    const u0 = 0.8, u1 = uE - 0.4, IN = 1.0; // shell edges; walls stand IN under them
    const Y = (u, t) => {
      const s = (u - u0) / (u1 - u0), R = 12.5 + 22.2 * (s - 0.72) ** 2, S = 4.2 + 13.8 * (s - 0.62) ** 2;
      return S + (R - S) * (1 - Math.abs(t) ** 2.2);
    };
    const T = [-1, -0.93, -0.75, -0.48, -0.17, 0.17, 0.48, 0.75, 0.93, 1]; // closer near the steep sides, flat on top
    const NU = 6, US = Array.from({ length: NU + 1 }, (_, i) => u0 + ((u1 - u0) * i) / NU);
    const at = (u, t) => P(u, vc + t * hD, Y(u, t));
    const solid = { cast: true };
    const quad = (a, b, c, d, color, up) => { // normal from the diagonals, turned to `up` (−1: underneath)
      const ex = c[0] - a[0], ey = c[1] - a[1], ez = c[2] - a[2], fx = d[0] - b[0], fy = d[1] - b[1], fz = d[2] - b[2];
      let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx;
      const l = Math.hypot(nx, ny, nz) || 1, s = Math.sign(ny * up) || 1;
      B.face(a, b, c, d, [(nx / l) * s, (ny / l) * s, (nz / l) * s], color, solid);
    };
    // roof: lead on top, cream concrete underneath (seen under the low eaves)
    for (let i = 0; i < NU; i++) {
      for (let k = 0; k < T.length - 1; k++) {
        const a = at(US[i], T[k]), b = at(US[i + 1], T[k]), c = at(US[i + 1], T[k + 1]), d = at(US[i], T[k + 1]);
        quad(a, b, c, d, ROOF, 1);
        quad(a, b, c, d, SOFFIT, -1);
      }
    }
    // walls under the shell, IN from its edges, their tops on its underside
    const tw = (hD - IN) / hD, uw = u0 + IN, ue = u1 - IN;
    for (const [u, s] of [[uw, -1], [ue, 1]]) { // the Dearborn arch and the plaza arch
      for (let k = 0; k < T.length - 1; k++) {
        const t0 = T[k] * tw, t1 = T[k + 1] * tw;
        B.face(P(u, vc + t0 * hD, -0.3), P(u, vc + t1 * hD, -0.3), P(u, vc + t1 * hD, Y(u, t1)), P(u, vc + t0 * hD, Y(u, t0)), [Ux * s, 0, Uz * s], LEAD, solid);
      }
    }
    for (const s of [-1, 1]) { // the long sides
      for (let i = 0; i < NU; i++) {
        const wa = Math.max(uw, US[i]), wb = Math.min(ue, US[i + 1]), v = vc + s * tw * hD;
        B.face(P(wa, v, -0.3), P(wb, v, -0.3), P(wb, v, Y(wb, s * tw)), P(wa, v, Y(wa, s * tw)), [Vx * s, 0, Vz * s], LEAD, solid);
      }
    }
    // the lip: a band round each edge of the shell — across the ends it stands out of the arch's plane (O) and is
    // thick in it (N); along the sides it sticks out sideways and stands up
    const lip = (pts, O, end) => {
      const sec = pts.map((p, i) => {
        const q = pts[Math.min(i + 1, pts.length - 1)], r = pts[Math.max(i - 1, 0)];
        const tx = q[0] - r[0], ty = q[1] - r[1], tz = q[2] - r[2];
        let nx = ty * O[2] - tz * O[1], ny = tz * O[0] - tx * O[2], nz = tx * O[1] - ty * O[0]; // T × O
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        // away from the shell: out from the foot of the arch's middle across the ends, up along the sides
        const away = end ? (nx * Vx + nz * Vz) * ((p[0] - ox) * Vx + (p[2] - oz) * Vz - vc) + ny * p[1] : ny;
        if (away < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const c = (o, n) => [p[0] + O[0] * o + nx * n, p[1] + O[1] * o + ny * n, p[2] + O[2] * o + nz * n];
        return [c(-0.7, -0.35), c(0.7, -0.35), c(0.7, 0.85), c(-0.7, 0.85)];
      });
      for (let i = 0; i < sec.length - 1; i++) {
        const a = sec[i], b = sec[i + 1];
        for (let f = 0; f < 4; f++) {
          const g = (f + 1) % 4, mid = [(a[f][0] + a[g][0]) / 2, (a[f][1] + a[g][1]) / 2, (a[f][2] + a[g][2]) / 2];
          const ctr = [(a[0][0] + a[2][0]) / 2, (a[0][1] + a[2][1]) / 2, (a[0][2] + a[2][2]) / 2];
          let n = [mid[0] - ctr[0], mid[1] - ctr[1], mid[2] - ctr[2]];
          const l = Math.hypot(...n) || 1;
          n = n.map((x) => x / l);
          B.face(a[f], a[g], b[g], b[f], n, LIP, solid);
        }
      }
      for (const [s, nb] of [[sec[0], sec[1]], [sec[sec.length - 1], sec[sec.length - 2]]]) { // end caps
        const ctr = (q) => [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2, (q[0][2] + q[2][2]) / 2];
        const c0 = ctr(s), c1 = ctr(nb), n = [c0[0] - c1[0], c0[1] - c1[1], c0[2] - c1[2]], l = Math.hypot(...n) || 1;
        B.face(s[0], s[1], s[2], s[3], n.map((x) => x / l), LIP, solid);
      }
    };
    lip(T.map((t) => at(u0, t)), [-Ux, 0, -Uz], true);
    lip(T.map((t) => at(u1, t)), [Ux, 0, Uz], true);
    for (const s of [-1, 1]) lip(US.map((u) => at(u, s)), [Vx * s, 0, Vz * s], false);
    // dark louvre bands across the Dearborn arch
    for (const [y0, y1, w] of [[15.9, 16.6, 4.2], [12.7, 13.4, 5.2], [0.6, 1.8, 7.2]]) {
      B.face(P(uw - 0.06, vc - w, y0), P(uw - 0.06, vc + w, y0), P(uw - 0.06, vc + w, y1), P(uw - 0.06, vc - w, y1), [-Ux, 0, -Uz], LOUVRE);
    }
    // the two square pylons on the Dearborn corners, stepped ribs under a narrower cap
    const PW = 4.6;
    for (const [p0, p1] of [[vN, vN + PW], [vS - PW, vS]]) {
      box(0, PW, p0, p1, -0.3, 15.4, PYLON, solid);
      box(-0.2, PW + 0.2, p0 - 0.2, p1 + 0.2, 15.4, 15.9, PYLON, solid);
      box(0, PW, p0, p1, 15.9, 16.6, PYLON, solid);
      box(-0.15, PW + 0.15, p0 - 0.15, p1 + 0.15, 16.6, 16.9, PYLON, solid);
      box(0.35, PW - 0.35, p0 + 0.35, p1 - 0.35, 16.9, 17.6, PYLON, solid);
    }
    // the main door at the foot of the south-west pylon, and above it the blue blade sign standing out over Dearborn
    // on the pylon's corner, light bars stacked down both faces (5, 2, 5: three words' worth, no letters)
    B.face(P(-0.06, vS - 3.6, 0), P(-0.06, vS - 1.0, 0), P(-0.06, vS - 1.0, 3.0), P(-0.06, vS - 3.6, 3.0), [-Ux, 0, -Uz], '#2c2630', { lit: '#ffcf7a' });
    box(-1.4, 0, vS - 3.9, vS - 0.7, 3.2, 3.45, LIP, solid);
    const sx = (-Ux + Vx) * Math.SQRT1_2, sz = (-Uz + Vz) * Math.SQRT1_2; // out from the corner, south-west
    const [kx, , kz] = P(0, vS, 0), cx = kx + sx * 0.9, cz = kz + sz * 0.9, srot = Math.atan2(sx, sz);
    B.obox(cx, 10.4, cz, 0.4, 11.6, 1.9, srot, '#2f58b8', solid);
    const tx = -sz, tz = sx; // across the sign's faces
    let y = 15.6;
    for (const [n, gap] of [[5, 0.9], [2, 0.9], [5, 0]]) {
      for (let k = 0; k < n; k++, y -= 0.78) {
        for (const side of [-1, 1]) {
          const fx = cx + tx * side * 0.22, fz = cz + tz * side * 0.22;
          B.face([fx - sx * 0.55, y - 0.5, fz - sz * 0.55], [fx + sx * 0.55, y - 0.5, fz + sz * 0.55], [fx + sx * 0.55, y, fz + sz * 0.55], [fx - sx * 0.55, y, fz - sz * 0.55], [tx * side, 0, tz * side], '#b8dcff', { lit: '#8fc8ff' });
        }
      }
      y -= gap;
    }
    // the whole shell collides (the bake's footprint has notches round its edges) and blocks the camera
    const ring = [P(0, vN, 0), P(uE, vN, 0), P(uE, vS, 0), P(0, vS, 0)].map(([x, , z]) => [x, z]);
    world.addPolygon(ring);
    occlude(occluders, [ring], Y(u0, 0) + 1);
  },

  // Macy's on State (Marshall Field's): full-block store on a granite base with its show windows all round, cornice
  // and the two great bronze clocks hanging over the State Street corners.
  macys({ B, occluders }, lm) {
    const H = (lm.H ?? 50) * HEIGHT_SCALE;
    const wall = '#d9cdb6', bronze = '#3f5f52', face = '#f4ecd6';
    for (const o of lm.outlines) B.building({ outer: o, holes: [] }, 0, H, wall, stone('#6d7a92'), '#c9bfa9');
    const ob = lm.obb ?? lm.obbs.reduce((a, b) => (a.hw * a.hd > b.hw * b.hd ? a : b));
    B.obox(ob.cx, H - 0.7, ob.cz, ob.hw * 2 + 1.4, 1.4, ob.hd * 2 + 1.4, ob.rot, '#cbbf9f'); // cornice
    // the granite base all round, and in it the show windows in their bronze frames, looking in on dressed stages
    // (shop-atlas.js: their backdrops in the old store's green, burgundy, navy, gold and plum)
    B.obox(ob.cx, (SLAB_H + 3.75) / 2, ob.cz, ob.hw * 2 + 0.2, 3.75 - SLAB_H, ob.hd * 2 + 0.2, ob.rot, '#9a9184');
    let w = 0;
    for (const { n, dist, half } of macysFaces(ob)) {
      const t = [n[1], -n[0]], c = (x, out) => [ob.cx + n[0] * (dist + out) + t[0] * x, ob.cz + n[1] * (dist + out) + t[1] * x];
      for (const x of macysBays(half)) {
        const [ax, az] = c(x - 2.35, 0.14), [bx, bz] = c(x + 2.35, 0.14);
        B.face([ax, 0.45, az], [bx, 0.45, bz], [bx, 3.55, bz], [ax, 3.55, az], [n[0], 0, n[1]], bronze);
        B.shopQuad(c(x - 2.15, 0.17), c(x + 2.15, 0.17), 0.65, 3.4, n, TILE.SHOW, true, MACYS_LOOKS[w++ % MACYS_LOOKS.length]);
      }
    }
    B.obox(ob.cx, 3.85, ob.cz, ob.hw * 2 + 1.6, 0.25, ob.hd * 2 + 1.6, ob.rot, '#4d7464', { cast: false }); // awning line
    const corners = frame(ob).corners().sort((a, b) => a[0] - b[0]).slice(0, 2); // State St = west side
    for (const [x, z] of corners) fieldClock(B, x, z, ob, lm.outlines, bronze, face);
    occlude(occluders, lm.outlines, H + 1);
  },

  // The Chicago Theatre (Rapp & Rapp, 1921), after the user's photo of its State St front: cream terracotta, the great
  // central arch round its arched window with the round rose window in its head, an ornate pier either side (a tall
  // panel under an oval cartouche), the frieze over a dentil cornice, the attic's small windows and the crested top
  // cornice, all wrapping one bay round onto the south side (its tall arched window there); the vertical sign over the
  // north pier — red, bulb-lettered on both faces, bulbs down its street edge, crowned with gold and a pointed red cap —
  // standing on the marquee's canopy, bulbs along its fascia and the name in bulbs on its crest. The real sign and
  // marquee read CHICAGO and carry the shows and a sponsor: here the name is THEATRE (the real one is the theatre's
  // mark) and the show boards are left off. (State St is the frame's −n side: t runs north, the viewer's left.)
  theatre(ctx, lm) {
    const { B, occluders } = ctx;
    const H = Math.max(24, (lm.H ?? 24) * HEIGHT_SCALE);
    const wall = '#ecdfc3', orn = '#dcc9a0', deep = '#c4ad84', red = '#d8343a', gold = '#f2c14e', glass = '#2f3a4b';
    const wallLit = { lit: '#8a6f4c' }, ornLit = { lit: '#97795a' }; // (floodlit after dark, warm, as the photo's)
    for (const o of lm.outlines) B.building({ outer: o, holes: [] }, 0, H, '#cdb38c', stone(), '#cdbf9f'); // (the auditorium's tan brick; the fronts are laid over it)
    const ring = lm.outlines.reduce((a, b) => (b.length > a.length ? b : a));
    const ob = lm.obb ?? lm.obbs[0];
    const fe = lm.outlines.map((o) => frontEdge(o, -1, 0)).filter(Boolean).sort((a, b) => b.reach - a.reach)[0];
    const F = fe ?? (() => {
      const fr = frame(ob), q = fr.face(-1, 0), [x, z] = fr.at(q.a, q.b);
      return { x, z, nx: q.nx, nz: q.nz, tx: q.tx, tz: q.tz, half: q.half };
    })();
    const W = Math.min(F.half ?? 9, 9.5);
    // one face's frame: (t along it, n out of it) → world; a flat quad on it; a matrix on it (local x along t — or against
    // it, `sx`: faceMatrix keeps its basis right-handed — y up, z out)
    const on = (E) => ({
      ...E, // (faceBox reads the frame itself)
      sx: -E.tz * E.nx + E.tx * E.nz < 0 ? -1 : 1,
      P: (t, n) => [E.x + E.tx * t + E.nx * n, E.z + E.tz * t + E.nz * n],
      quad(t0, t1, y0, y1, n, color, opts) {
        const [ax, az] = this.P(t0, n), [bx, bz] = this.P(t1, n);
        B.face([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], [E.nx, 0, E.nz], color, { cast: false, ...opts });
      },
      M(t, y, n, sx = 1, sy = 1, sz = 1) { const [x, z] = this.P(t, n); return faceMatrix(x, y, z, E.tx, E.tz, E.nx, E.nz).multiply(new THREE.Matrix4().makeScale(sx, sy, sz)); },
    });
    const S = on(F);
    // shapes on a face (local x, y in metres), extruded out of it; round bosses (medallions, rosettes, the rose window's hub)
    const rectP = (p, x0, y0, x1, y1) => { p.moveTo(x0, y0); p.lineTo(x1, y0); p.lineTo(x1, y1); p.lineTo(x0, y1); p.closePath(); return p; };
    const archP = (p, cx, hw, y0, legs) => { p.moveTo(cx - hw, y0); p.lineTo(cx + hw, y0); p.lineTo(cx + hw, y0 + legs); p.absarc(cx, y0 + legs, hw, 0, Math.PI, false); p.closePath(); return p; };
    const ext = (shape, d) => new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false, curveSegments: 12 });
    const solid = (E, t, n, d, shape, color, opts) => B.geometry(ext(shape, d), E.M(t, 0, n), color, { cast: false, ...opts });
    const ringOf = (outer, inner) => { const s = outer(new THREE.Shape()); s.holes.push(inner(new THREE.Path())); return s; };
    const boss = (E, t, y, n, rx, ry, h, color, opts) => B.geometry(new THREE.CylinderGeometry(1, 1, h, 18).rotateX(Math.PI / 2).translate(0, 0, h / 2), E.M(t, y, n, rx, ry, 1), color, { cast: false, ...opts });
    const glassArch = (E, t, hw, y0, legs, n, lit) => solid(E, t, n, 0.02, archP(new THREE.Shape(), 0, hw, y0, legs), glass, { lit });
    // the terracotta skin over the upper storeys, D deep off the wall: its attic windows, the arch and the panels sunk
    // into it (`holes`, given the face's t → local x), the ornament standing on it; below the canopy line, the wall itself
    const D = 0.5;
    const skin = (E, t0, t1, holes = []) => {
      const mid = (t0 + t1) / 2, hl = (t1 - t0) / 2, lx = (t) => E.sx * (t - mid);
      const s = rectP(new THREE.Shape(), -hl, 6.4, hl, H - 0.45), nw = Math.max(1, Math.round((t1 - t0) / 2.3)), attic = [];
      for (let i = 0; i < nw; i++) attic.push(t0 + ((t1 - t0) * (i + 0.5)) / nw);
      for (const c of attic) s.holes.push(rectP(new THREE.Path(), lx(c) - 0.42, 21.4, lx(c) + 0.42, 22.6));
      for (const h of holes) s.holes.push(h(new THREE.Path(), lx));
      solid(E, mid, 0, D, s, wall, wallLit);
      for (const c of attic) { E.quad(c - 0.42, c + 0.42, 21.4, 22.6, 0.15, glass, { lit: '#d9b475' }); faceBox(B, E, c, 21.32, D + 0.06, 1.0, 0.12, 0.18, orn, ornLit); }
      E.quad(t0, t1, 0, 6.45, 0.05, wall, wallLit); // (over the generic window grid)
      faceBox(B, E, mid, 6.5, D / 2 + 0.06, t1 - t0 + 0.2, 0.28, D + 0.12, orn, ornLit); // the belt course on the canopy line
      return mid;
    };
    // the entablature and crested cornice along a face from t0 to t1, standing out from the skin
    const crown = (E, t0, t1) => {
      const mid = (t0 + t1) / 2, len = t1 - t0;
      faceBox(B, E, mid, 19.9, D + 0.06, len, 1.0, 0.12, orn, ornLit); // the frieze
      for (let t = t0 + 0.45; t < t1 - 0.3; t += 0.85) faceBox(B, E, t, 19.9, D + 0.15, 0.36, 0.6, 0.08, deep); // its carved blocks
      faceBox(B, E, mid, 20.65, D + 0.25, len + 0.3, 0.5, 0.5, orn, ornLit); // the dentil cornice
      for (let t = t0 + 0.2; t < t1 - 0.1; t += 0.3) E.quad(t - 0.07, t + 0.07, 20.45, 20.62, D + 0.52, deep);
      faceBox(B, E, mid, H - 0.6, D + 0.15, len + 0.4, 0.3, 0.3, orn, ornLit); // the top cornice, stepping out
      faceBox(B, E, mid, H - 0.1, D + 0.4, len + 0.8, 0.7, 0.8, orn, ornLit);
      for (let t = t0 + 0.15; t < t1 - 0.05; t += 0.45) faceBox(B, E, t, H - 0.5, D + 0.62, 0.16, 0.2, 0.16, deep); // its modillions
      faceBox(B, E, mid, H + 0.45, D + 0.45, len + 0.5, 0.4, 0.3, orn, ornLit); // its cresting: a low carved band, finials along it
      for (let t = t0 + 0.6; t < t1 - 0.4; t += 1.2) { const [x, z] = E.P(t, D + 0.45); B.geometry(GEO.ico, place(x, H + 0.86, z, 0.16, 0.22, 0.16), orn); }
    };
    // --- the State St front ---
    const PIER = (4.55 + W) / 2;
    skin(S, -W, W, [
      (p, lx) => archP(p, lx(0), 3.3, 7.0, 7.2), // the great arch
      ...[-1, 1].map((sx) => (p, lx) => rectP(p, lx(sx * PIER) - 0.85, 8.25, lx(sx * PIER) + 0.85, 17.05)), // the piers' panels
    ]);
    S.quad(-W, W, 0, 0.9, 0.08, '#b9a98a'); // the granite plinth
    // street level: the doors and their transom under the canopy, the poster cases on the piers (no shows on them)
    for (let i = 0; i < 6; i++) {
      const c = -3.3 + i * 1.32;
      S.quad(c - 0.58, c + 0.58, 0.25, 3.1, 0.09, '#5a4a32');
      S.quad(c - 0.48, c + 0.48, 0.3, 3.0, 0.12, '#3a4252', { lit: '#f1d9a6' });
    }
    S.quad(-3.95, 3.95, 3.3, 4.7, 0.09, '#5a4a32');
    S.quad(-3.85, 3.85, 3.4, 4.6, 0.12, glass, { lit: '#e6c58c' });
    for (const c of [-7.6, -5.6, 5.6, 7.6]) {
      S.quad(c - 0.62, c + 0.62, 1.0, 3.2, 0.09, '#4a3b28');
      S.quad(c - 0.5, c + 0.5, 1.12, 3.08, 0.12, c > 0 ? '#b8574a' : '#4d6a8f', { lit: '#e8c890' });
    }
    // the great arch, sunk the skin's depth: the arched window (lit warm after dark) and its mullions, the rose window in
    // its head; round it the carved archivolt standing out from the skin, the keystone, a rosette in each spandrel, the
    // bay's pilasters
    glassArch(S, 0, 3.3, 7.0, 7.2, 0.08, '#e3a95e');
    for (const t of [-2.2, -1.1, 0, 1.1, 2.2]) faceBox(B, S, t, 10.3, 0.14, 0.14, 6.4, 0.1, '#eadcc0');
    for (const y of [9.6, 11.7, 13.5]) faceBox(B, S, 0, y, 0.14, 6.6, 0.14, 0.1, '#eadcc0');
    solid(S, 0, 0.1, 0.14, ringOf((p) => p.absarc(0, 15.5, 1.85, 0, Math.PI * 2, false), (p) => p.absarc(0, 15.5, 1.6, 0, Math.PI * 2, true)), orn, ornLit);
    boss(S, 0, 15.5, 0.1, 1.6, 1.6, 0.03, '#7a4a26', { lit: '#ffc56a' });
    for (let k = 0; k < 8; k++) B.geometry(PLANE1, S.M(0, 15.5, 0.15).multiply(new THREE.Matrix4().makeRotationZ((k * Math.PI) / 8)).multiply(new THREE.Matrix4().makeScale(3.2, 0.1, 1)), '#eadcc0', { cast: false });
    boss(S, 0, 15.5, 0.1, 0.5, 0.5, 0.16, orn, ornLit);
    solid(S, 0, D, 0.24, ringOf((p) => archP(p, 0, 4.1, 7.0, 7.2), (p) => archP(p, 0, 3.3, 7.0, 7.2)), orn, ornLit);
    solid(S, 0, D + 0.24, 0.08, ringOf((p) => archP(p, 0, 3.75, 7.0, 7.2), (p) => archP(p, 0, 3.5, 7.0, 7.2)), deep); // (a carved bead round it)
    faceBox(B, S, 0, 18.1, D + 0.3, 0.95, 1.4, 0.6, deep); // the keystone
    for (const sx of [-1, 1]) {
      boss(S, sx * 3.6, 18.7, D, 0.5, 0.5, 0.14, deep);
      boss(S, sx * 3.6, 18.7, D + 0.14, 0.24, 0.24, 0.08, orn);
      faceBox(B, S, sx * 4.35, 12.9, D + 0.12, 0.42, 12.6, 0.24, orn, ornLit); // the pilaster
      faceBox(B, S, sx * 4.35, 19.15, D + 0.18, 0.6, 0.4, 0.36, orn, ornLit); // its capital
    }
    // the piers: a tall carved panel each, sunk in a framed recess, an oval cartouche over it
    for (const sx of [-1, 1]) {
      const c = sx * PIER;
      solid(S, c, D, 0.1, ringOf((p) => rectP(p, -1.1, 8.0, 1.1, 17.3), (p) => rectP(p, -0.85, 8.25, 0.85, 17.05)), orn, ornLit);
      S.quad(c - 0.85, c + 0.85, 8.25, 17.05, 0.22, wall, wallLit);
      faceBox(B, S, c, 12.55, 0.3, 0.6, 7.9, 0.16, deep); // its carved upright
      boss(S, c, 18.35, D, 0.85, 1.05, 0.2, orn, ornLit);
      boss(S, c, 18.35, D + 0.2, 0.58, 0.78, 0.08, deep);
    }
    crown(S, -W, W);
    faceBox(B, S, 0, H + 1.2, D + 0.5, 3.4, 1.7, 0.3, orn); // the cartouche crowning the arch, scrolls either side
    boss(S, 0, H + 1.2, D + 0.65, 0.7, 0.7, 0.1, deep);
    for (const sx of [-1, 1]) faceBox(B, S, sx * 2.05, H + 0.75, D + 0.5, 0.7, 0.8, 0.26, orn);
    // --- one bay round the corner on the south side: the same skin and crown, its tall arched window ---
    const se = lm.outlines.map((o) => frontEdge(o, 0, 1)).filter(Boolean).sort((a, b) => b.reach - a.reach)[0];
    if (se) {
      const C = on(se), sign = se.tx * F.nx + se.tz * F.nz > 0 ? 1 : -1; // (+sign·t runs toward the State St corner)
      const end = sign * se.half, from = end - sign * Math.min(10, se.half);
      const [t0, t1] = [Math.min(from, end), Math.max(from, end)], mw = end - sign * 4.6;
      skin(C, t0, t1, [(p, lx) => archP(p, lx(mw), 1.15, 7.4, 5.2)]);
      C.quad(t0, t1, 0, 0.9, 0.08, '#b9a98a');
      glassArch(C, mw, 1.15, 7.4, 5.2, 0.08, '#d9a560');
      faceBox(B, C, mw, 10.0, 0.14, 0.1, 5.2, 0.1, '#eadcc0');
      for (const y of [9.1, 10.8, 12.6]) faceBox(B, C, mw, y, 0.14, 2.3, 0.1, 0.1, '#eadcc0');
      solid(C, mw, D, 0.2, ringOf((p) => archP(p, 0, 1.6, 7.4, 5.2), (p) => archP(p, 0, 1.15, 7.4, 5.2)), orn, ornLit);
      faceBox(B, C, mw, 14.55, D + 0.2, 3.8, 0.35, 0.45, orn, ornLit); // its hood
      boss(C, mw, 16.8, D, 0.75, 0.95, 0.18, orn, ornLit);
      boss(C, mw, 16.8, D + 0.18, 0.5, 0.68, 0.07, deep);
      crown(C, t0, t1);
    }
    // --- the vertical sign over the north pier, and the medallion at its foot on the marquee's crest: their own meshes,
    // shaped and painted as the real ones are (theatre-sign.js); here only its brackets off the wall ---
    const goldLit = { cast: false, lit: '#c8912a' };
    const tc = W - 2.6, T = on({ ...F, x: F.x + F.tx * tc, z: F.z + F.tz * tc });
    for (const y of [14.4, 25.2]) faceBox(B, T, 0, y, 0.8, 0.3, 0.3, 1.6, '#3b3839'); // (out to the sign, which stands clear of the cornice and 2.4 m higher: theatre-sign.js)
    // the marquee's canopy over the sidewalk: its lit fascia, gold edges and cresting (no show boards, no sponsor); the
    // bulbs along it, round its ends and under it come with the sign, baked into a few strips (theatre-sign.js), as do
    // the medallion and the name on its crest (the name centred on it, the medallion in the middle, the swirls behind)
    const cy = 5.9, cd = 4.6, tA = -W + 0.3, tB = W - 0.3, cc = (tA + tB) / 2, cw = tB - tA;
    faceBox(B, S, cc, cy, cd / 2, cw, 1.0, cd, '#f4ecda', { lit: '#c9b58a' });
    for (const dy of [0.55, -0.55]) faceBox(B, S, cc, cy + dy, cd - 0.03, cw + 0.1, 0.12, 0.12, gold, goldLit); // (gold edges along its fascia)
    for (const te of [tA, tB]) for (const dy of [0.55, -0.55]) faceBox(B, S, te, cy + dy, cd / 2, 0.12, 0.12, cd + 0.02, gold, goldLit); // (and round its ends)
    (ctx.dynamic ??= []).push(theatreSign({ x: T.x, z: T.z, nx: F.nx, nz: F.nz }, {
      logoAt: cc - tc, crest: { y: cy + 0.55, x: cd - 0.35 }, swirlHalf: cw / 2 - 0.1, ends: { north: tB - tc, south: tA - tc, n0: 0.5, n1: cd - 0.3 },
      canopy: { y: cy, d: cd, south: tA - tc, north: tB - tc },
    }));
    occlude(occluders, lm.outlines, H + 1);
  },

  // Chicago Board of Trade (1930): pale limestone Art Deco closing the vista down LaSalle. The 1930 block's Jackson Blvd
  // front (the outline's north edge, centred on LaSalle): a smooth base with seven three-storey trading-hall windows,
  // the carved name band between two medallions and the clock with its two hooded figures on the parapet; two wings
  // rising flush from its front corners; between and behind them the tower, its recessed spine of dark window strips
  // running to the eave, the sides stepping in near the top under the low pyramid roof and Ceres. The 1980 annex rises
  // behind it; the rest of the block is base. (~450 triangles; the base front is laid over the facade shader's grid.)
  cbot(ctx, lm) {
    const { B, occluders } = ctx;
    buildLaSallePlaza(ctx); // the plaza beside it on Jackson: the 1885 building's two goddesses, the fountain (lasalle.js)
    const H = (lm.H ?? 184) * HEIGHT_SCALE, k = H / 184;
    const wall = '#d6cfc0', trim = '#e4ded1', band = '#b9b09e', roofC = '#aeb3ba', statue = '#cfd3da';
    const facade = stone('#6f7b91'), roofTop = '#c3bba8';
    const BASE = 38 * k, WING = 100 * k, EAVE = 163 * k;
    for (const o of lm.outlines) B.building({ outer: o, holes: [] }, 0, BASE, wall, facade, roofTop);
    occlude(occluders, lm.outlines, H);
    const ring = lm.outlines.reduce((a, b) => (b.length > a.length ? b : a));
    const E = frontEdge(ring, 0, -1); // the Jackson Blvd front (t eastward, n out of it, toward LaSalle)
    if (!E) return;
    const W = E.half, F = E;
    const P = (t, n) => [E.x + E.tx * t + E.nx * n, E.z + E.tz * t + E.nz * n];
    const rect = (t0, t1, n0, n1) => [P(t0, n0), P(t1, n0), P(t1, n1), P(t0, n1)];
    const quad = (t0, t1, y0, y1, n, color, opts) => {
      const [ax, az] = P(t0, n), [bx, bz] = P(t1, n);
      B.face([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], [E.nx, 0, E.nz], color, opts);
    };
    const disc = (geo, t, y, n, r, color) => { const [x, z] = P(t, n); B.geometry(geo, place(x, y, z, r, r, 1, Math.atan2(E.nx, E.nz)), color); };
    // two wings flush with the base front at its corners, 17 m wide; the tower 4 m behind them, stepping in near the top
    const WW = Math.min(17, W * 0.66), gap = W - WW;
    for (const s of [-1, 1]) {
      B.building({ outer: rect(s * W, s * gap, 0, -14), holes: [] }, BASE, WING, wall, facade, roofTop);
      // (Art Deco ribs up the wing's front)
      for (let j = 0; j <= 5; j++) faceBox(B, F, s * (gap + ((W - gap) * j) / 5), (BASE + WING) / 2, 0.25, 0.7, WING - BASE, 0.5, trim);
    }
    let top = null;
    for (const [y0, y1, hw, back] of [[BASE, 124 * k, 22, 40], [124 * k, 140 * k, 20, 38], [140 * k, 152 * k, 17.5, 36], [152 * k, EAVE, 15, 34]]) {
      top = rect(-Math.min(hw, W - 3), Math.min(hw, W - 3), -4, -back);
      B.building({ outer: top, holes: [] }, y0, y1, wall, facade, roofTop);
    }
    // the spine between the wings: dark window strips between limestone piers, from over the clock to the eave
    const sw = gap - 1;
    faceBox(B, F, 0, (BASE + EAVE - 2) / 2, -3.5, 2 * sw, EAVE - 2 - BASE, 1, wall);
    for (let i = 0; i < 6; i++) { const c = -sw + (2 * sw * (i + 0.5)) / 6; quad(c - 0.75, c + 0.75, BASE + 9 * k, EAVE - 6 * k, -2.88, '#4d576d'); }
    // the base front: smooth stone over the window grid (the lobby band at street level left showing), the seven
    // trading-hall windows, the central entrance, the name band and its medallions, the parapet's string course
    quad(-W, W, 5.2, BASE, 0.06, wall);
    const ww = 3.6, pitch = (2 * W - 9 - ww) / 6;
    for (let i = 0; i < 7; i++) { const c = -W + 4.5 + ww / 2 + i * pitch; quad(c - ww / 2, c + ww / 2, 10.5 * k, 28.5 * k, 0.12, '#39414f', { lit: '#c99d5c' }); }
    for (let i = 0; i < 7; i++) { // (stone piers between the windows, two mullions and a transom in each)
      const c = -W + 4.5 + ww / 2 + i * pitch;
      for (const d of [-ww / 6, ww / 6]) faceBox(B, F, c + d, (10.5 * k + 28.5 * k) / 2, 0.2, 0.22, 18 * k, 0.18, trim, { cast: false });
      faceBox(B, F, c, 21 * k, 0.2, ww, 0.3, 0.18, trim, { cast: false });
      if (i < 6) faceBox(B, F, c + pitch / 2, (9.5 * k + 30 * k) / 2, 0.35, pitch - ww - 0.4, 20.5 * k, 0.7, trim);
    }
    // the entrance: a deep stone surround over the doors
    faceBox(B, F, 0, 5.1, 0.55, 11.2, 0.9, 1.1, trim); // (its lintel)
    for (const s of [-1, 1]) faceBox(B, F, s * 5.2, 2.6, 0.55, 0.8, 5.2, 1.1, trim);
    for (const c of [-3, 0, 3]) quad(c - 1.1, c + 1.1, 0.3, 4.6, 0.12, '#454b59', { lit: '#e2d2ad' }); // (the doors)
    quad(-15, 15, 31.9 * k, 32.9 * k, 0.12, band);
    for (const s of [-1, 1]) disc(DISC8, s * 19.5, 32.4 * k, 0.14, 1.4, band);
    faceBox(B, F, 0, BASE - 0.5, 0.3, 2 * W + 0.6, 1, 0.6, trim);
    // the clock on the parapet, in its stone frame, a hooded figure either side
    faceBox(B, F, 0, BASE + 2.6, -1.9, 9.6, 6.4, 2.2, trim);
    disc(DISC16, 0, BASE + 3, -0.72, 2.2, '#f2eee4');
    const [cx, cz] = P(0, -0.66), y0 = BASE + 3;
    B.beam(cx, y0, cz, cx, y0 + 1.7, cz, 0.2, '#2b2b2e', { cast: false, depth: 0.08 });
    B.beam(cx, y0, cz, cx + E.tx * 1.2, y0 - 0.5, cz + E.tz * 1.2, 0.22, '#2b2b2e', { cast: false, depth: 0.08 });
    for (const s of [-1, 1]) { const [x, z] = P(s * 3.7, -0.4); B.geometry(GEO.cone6, place(x, BASE + 2.4, z, 0.85, 5, 0.85), trim); }
    // the low pyramid roof, the platform and Ceres
    B.roof(top, EAVE, 7 * k, roofC);
    const [sx, sz] = P(0, -19), apex = EAVE + 7 * k;
    B.box(sx - 1.7, apex - 0.8, sz - 1.7, sx + 1.7, apex + 1.4, sz + 1.7, '#b9b6a8');
    B.geometry(GEO.cone6, place(sx, apex + 1.4 + 3.6, sz, 1, 7.2, 1), statue);
    B.geometry(GEO.ico, place(sx, apex + 1.4 + 7.8, sz, 0.6, 0.7, 0.6), statue);
    // the 1980 annex behind (its top, like every top up there, is out of the camera's reach)
    const annex = rect(-27, 21, -60, -110);
    if (annex.every(([x, z]) => inside(x, z, ring))) B.building({ outer: annex, holes: [] }, BASE, 88 * k, '#cfc8ba', { style: 3, color: '#9fb0c4' }, roofTop);
  },

  // Wrigley Building: glazed white terracotta twins and the clock tower facing the river. The mesh is
  // built from the canonical OSM outlines/obbs; lm.frontage and lm.raceAnchor carry the N Michigan Ave
  // frontage anchors (see data/chicago-loop.json and src/landmark-anchor.js). The clock tower stands where OSM's
  // building:parts put it — a 12 m square set into the middle of the south building's river face, looking out over
  // the bridge — rising from the street flush with that face: the square shaft with its four clock faces and corner
  // piers above the roof, a cornice, a smaller square stage with urns on its corners, the round colonnade, then a
  // drum, a little dome, its lantern and the spike. The twins' roofs carry a cornice and a parapet.
  wrigley({ B, occluders }, lm) {
    const white = '#f6f3ec', trim = '#e6e0d4', shade = '#e8e3d8';
    const H = (lm.H ?? 100) * HEIGHT_SCALE;
    const roofY = H * 0.8;
    const T = WRIGLEY_TOWER, [tcx, tcz] = T.reduce((a, [x, z]) => [a[0] + x / 4, a[1] + z / 4], [0, 0]);
    const south = lm.outlines.find((o) => inside(tcx, tcz, o));
    const rim = (ring, y) => {
      // the cornice under the roof's edge and the parapet round it, a beam along each wall
      for (let i = 0; i < ring.length; i++) {
        const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
        if (Math.hypot(bx - ax, bz - az) < 0.8) continue;
        B.beam(ax, y - 0.8, az, bx, y - 0.8, bz, 0.9, trim, { depth: 1.0, size: 30 });
        B.beam(ax, y + 0.55, az, bx, y + 0.55, bz, 0.35, white, { depth: 1.1, size: 30 });
      }
    };
    for (const o of lm.outlines) {
      const ring = o === south ? WRIGLEY_BLOCK : o; // (the south building with the tower's square cut out of it)
      B.building({ outer: ring, holes: [] }, 0, roofY, white, stone('#7d8aa3'), '#e6e0d4');
      rim(ring, roofY);
    }
    if (south) {
      // the tower's frame: u along its river face, v into the building
      const [p0, p1] = [T[0], T[1]], L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), S = L;
      const ux = (p1[0] - p0[0]) / L, uz = (p1[1] - p0[1]) / L;
      const rot = Math.atan2(-uz, ux); // (a box's local x along u)
      const shaftTop = roofY + 23, stage2 = shaftTop + 1.2, stage2Top = stage2 + 7.3;
      B.building({ outer: T, holes: [] }, 0, shaftTop, white, stone('#7d8aa3'), trim);
      const box = (y0, y1, w, color) => B.obox(tcx, (y0 + y1) / 2, tcz, w, y1 - y0, w, rot, color, { size: w });
      // the corner piers up the shaft over the roof, and its cornice
      const half = S / 2, axis = (a, b) => [tcx + ux * a - uz * b, tcz + uz * a + ux * b];
      for (const [sa, sb] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const [x, z] = axis(sa * (half - 0.35), sb * (half - 0.35));
        B.obox(x, (roofY + shaftTop) / 2, z, 1.2, shaftTop - roofY, 1.2, rot, shade, { size: 20 });
      }
      box(shaftTop, stage2, S + 1.4, trim);
      // four clock faces high on the shaft: a dark rim, the dial, two hands
      const cy = shaftTop - 6.2;
      for (let k = 0; k < 4; k++) {
        const a = rot + (k * Math.PI) / 2, fx = Math.cos(a), fz = -Math.sin(a), nx = -fz, nz = fx; // (each face's outward normal)
        const ox = tcx + nx * (half + 0.62), oz = tcz + nz * (half + 0.62);
        const turn = Math.atan2(nx, nz);
        B.geometry(GEO.cyl16, place(ox, cy, oz, 3.0, 0.1, 3.0, turn, Math.PI / 2), '#2f3138');
        B.geometry(GEO.cyl16, place(ox + nx * 0.06, cy, oz + nz * 0.06, 2.75, 0.1, 2.75, turn, Math.PI / 2), '#fbf8ee');
        B.beam(ox + nx * 0.14, cy, oz + nz * 0.14, ox + nx * 0.14, cy + 2.1, oz + nz * 0.14, 0.2, '#25262b', { cast: false });
        B.beam(ox + nx * 0.14, cy, oz + nz * 0.14, ox + nx * 0.14 + fx * 1.4, cy - 0.5, oz + nz * 0.14 + fz * 1.4, 0.2, '#25262b', { cast: false });
      }
      // the second stage, its urns, the colonnade, the drum, the dome and the spike
      box(stage2, stage2Top, S * 0.78, white);
      box(stage2Top, stage2Top + 0.9, S * 0.78 + 0.8, trim);
      for (const [sa, sb] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const [x, z] = axis(sa * (S * 0.39 - 0.2), sb * (S * 0.39 - 0.2));
        B.geometry(GEO.cyl8, place(x, stage2Top + 1.5, z, 0.45, 1.2, 0.45), white);
        B.geometry(GEO.cone6, place(x, stage2Top + 2.6, z, 0.35, 1.0, 0.35), white);
      }
      const c0 = stage2Top + 0.9, c1 = c0 + 7, R = S * 0.31;
      B.geometry(GEO.cyl16, place(tcx, (c0 + c1) / 2, tcz, R * 0.74, c1 - c0, R * 0.74), shade);
      for (let i = 0; i < 8; i++) {
        const t = (i / 8) * Math.PI * 2 + Math.PI / 8, x = tcx + Math.cos(t) * R, z = tcz + Math.sin(t) * R;
        B.beam(x, c0, z, x, c1, z, 0.5, white, { size: 8 });
      }
      B.geometry(GEO.cyl16, place(tcx, c1 + 0.5, tcz, R + 0.45, 1.0, R + 0.45), trim);
      B.geometry(GEO.cyl16, place(tcx, c1 + 2.5, tcz, R * 0.7, 3.0, R * 0.7), white);
      B.geometry(GEO.dome, place(tcx, c1 + 4.0, tcz, R * 0.74, R * 0.62, R * 0.74), white);
      B.geometry(GEO.cyl8, place(tcx, c1 + 4.0 + R * 0.62 + 0.7, tcz, 0.55, 1.4, 0.55), white);
      B.geometry(GEO.cone6, place(tcx, c1 + 4.0 + R * 0.62 + 2.9, tcz, 0.4, 3.0, 0.4), '#e7c46a');
      occlude(occluders, [T], c1 + 10);
    }
    // the enclosed skybridges joining the twins across the plaza: 3rd floor (1924) and 14th (1931)
    const ob = lm.obbs.reduce((a, b) => (a.cz > b.cz ? a : b)); // southern (river-side) building
    const southRing = lm.outlines[lm.obbs.indexOf(ob)], north = lm.outlines.find((o) => o !== southRing);
    const span = southRing && north && gapSpan(southRing, north, 6, 9);
    if (span) for (const [y0, h] of [[8.6, 4.2], [roofY * 0.62, 4.4]]) {
      B.building({ outer: span, holes: [] }, y0, y0 + h, white, stone('#7d8aa3'), '#e6e0d4');
    }
    occlude(occluders, lm.outlines, roofY + 2);
  },

  // London Guarantee Building (360 N Michigan, now the LondonHouse hotel): limestone, its concave front on the river
  // corner. The top storeys stand behind a colonnade of tall columns under a heavy cornice, a parapet round the roof,
  // and the domed tempietto where OSM's round building:part has it — over the middle of the curved Wacker front,
  // set well back from the edge: a plinth, a ring of columns round its core, the entablature, the dome and lantern.
  london({ B, occluders }, lm) {
    const lime = '#e3d7bf', limeSh = '#d2c5aa', dome = '#cbc6b6';
    const H = (lm.H ?? 97) * HEIGHT_SCALE;
    const roofY = H - 15;
    for (const o of lm.outlines) B.building({ outer: o, holes: [] }, 0, roofY, lime, stone(), '#cfc4ad');
    const ring = lm.outlines[0];
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
      if (L < 0.8) continue;
      B.beam(ax, roofY - 1.0, az, bx, roofY - 1.0, bz, 1.2, limeSh, { depth: 1.3, size: 30 }); // the cornice
      B.beam(ax, roofY + 0.55, az, bx, roofY + 0.55, bz, 0.35, lime, { depth: 1.1, size: 30 }); // the parapet
      // the colonnade over the street fronts (not the walls against the hotel's new tower behind)
      let nx = (bz - az) / L, nz = -(bx - ax) / L;
      if (inside((ax + bx) / 2 + nx * 0.5, (az + bz) / 2 + nz * 0.5, ring)) { nx = -nx; nz = -nz; }
      if (L < 4 || nz > 0.4) continue;
      const n = Math.max(1, Math.round(L / 3.2));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, x = ax + (bx - ax) * t + nx * 0.4, z = az + (bz - az) * t + nz * 0.4;
        B.beam(x, roofY - 12.5, z, x, roofY - 1.6, z, 0.75, lime, { size: 11 });
      }
    }
    // the tempietto: on OSM's round part (its centre 103.0, −252.5, r 4.4), else 9 m in from the front's middle
    let [cx, cz] = LONDON_CUPOLA;
    if (!inside(cx, cz, ring)) {
      const f = frontEdge(ring, 0, -1) ?? { x: lm.obb.cx, z: lm.obb.cz, nx: 0, nz: 0 };
      cx = f.x - f.nx * 9; cz = f.z - f.nz * 9;
    }
    const R = 4.3, y0 = roofY + 0.2;
    B.geometry(GEO.cyl16, place(cx, y0 + 1.2, cz, R + 0.8, 2.4, R + 0.8), lime);
    B.geometry(GEO.cyl16, place(cx, y0 + 5.6, cz, R * 0.78, 6.4, R * 0.78), limeSh);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      B.beam(cx + Math.cos(a) * R, y0 + 2.4, cz + Math.sin(a) * R, cx + Math.cos(a) * R, y0 + 8.8, cz + Math.sin(a) * R, 0.5, '#f2ece0', { size: 7 });
    }
    B.geometry(GEO.cyl16, place(cx, y0 + 9.35, cz, R + 0.5, 1.1, R + 0.5), lime);
    B.geometry(GEO.cyl16, place(cx, y0 + 10.3, cz, R - 0.1, 0.8, R - 0.1), limeSh);
    B.geometry(GEO.dome, place(cx, y0 + 10.7, cz, R - 0.1, 3.4, R - 0.1), dome);
    B.geometry(GEO.cyl8, place(cx, y0 + 14.9, cz, 0.9, 1.6, 0.9), lime);
    B.geometry(GEO.cone6, place(cx, y0 + 16.4, cz, 0.45, 1.4, 0.45), dome);
    occlude(occluders, lm.outlines, roofY + 18);
  },

  // Merchandise Mart: the Art Deco limestone riverside colossus — a wide 18-storey block with corner
  // pavilions, a set-back attic storey and the central tower rising over the river frontage.
  mart(ctx, lm) {
    const { B, occluders, world, keepClear } = ctx;
    // OSM's height is the 18-storey main block; the central tower tops out at 105 m (343 ft)
    const blockH = (lm.H && lm.H > 40 && lm.H < 95 ? lm.H : 70) * HEIGHT_SCALE, H = 105 * HEIGHT_SCALE, k = blockH / 70;
    const lime = '#dccaa6', limeDark = '#c4b18c', roofC = '#cbbd9f';
    const ob = lm.obb;
    const fr = frame(ob);
    const BASE = 6 * k, MAIN = blockH - 5 * k, ATTIC = blockH + 3 * k;
    for (const o of lm.outlines) {
      B.building({ outer: o, holes: [] }, 0, BASE, limeDark, stone('#5f6a80'), limeDark);
      B.building({ outer: o, holes: [] }, BASE, MAIN, lime, stone('#6f7b91'), roofC);
    }
    // vertical Art Deco piers + cornice band along the real street / river walls
    const ring = lm.outlines.reduce((a, b) => (b.length > a.length ? b : a));
    for (const E of outerEdges(ring, 12)) {
      for (let t = -E.half + 3; t <= E.half - 3; t += 6.5) faceBox(B, E, t, (BASE + MAIN) / 2, 0.35, 0.9, MAIN - BASE, 0.7, lime);
      faceBox(B, E, 0, MAIN + 0.6, 0.5, E.half * 2 + 1, 1.2, 1.0, limeDark);
    }
    // set-back attic storey + stepped corner pavilions (only where they stand on the block)
    const ok = (x, z) => inside(x, z, ring);
    B.building({ outer: insetRing(ring, 5), holes: [] }, MAIN, ATTIC, lime, stone('#6f7b91'), roofC);
    for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const [cx, cz] = fr.at(sa * (ob.hw - 9), sb * (ob.hd - 9));
      if (!ok(cx, cz) || !ok(cx + 6, cz + 6) || !ok(cx - 6, cz - 6) || !ok(cx + 6, cz - 6) || !ok(cx - 6, cz + 6)) continue;
      let y = MAIN, w = 12;
      for (const [h, sc] of [[ATTIC + 6 * k - MAIN, 1], [4 * k, 0.75], [3 * k, 0.5]]) {
        B.building({ outer: rectRing(cx, cz, w * sc, w * sc, ob.rot), holes: [] }, y, y + h, lime, stone('#6f7b91'), roofC);
        y += h;
      }
    }
    // central tower over the river frontage
    const river = fr.face(0, 1);
    let [rx, rz] = fr.at(river.a * 0.3, river.b * 0.3);
    if (!ok(rx, rz)) [rx, rz] = fr.at(0, 0);
    const TW = Math.min(46, river.half * 0.42), TD = Math.min(30, river.depth * 0.55);
    let y = ATTIC;
    for (const [h, sc] of [[(H - 12 * k) - ATTIC, 1], [6 * k, 0.8], [4 * k, 0.62], [2 * k, 0.4]]) {
      B.building({ outer: rectRing(rx, rz, TW * sc, TD * sc, ob.rot), holes: [] }, y, y + h, lime, { style: 2, color: '#6f7b91' }, roofC);
      y += h;
    }
    // the river entrance under the tower: a tall stone surround, lit glass doors, a dark transom
    {
      const RF = fr.face(0, 1), [ex, ez] = fr.at(RF.a * 0.3, RF.b), F = { x: ex, z: ez, nx: RF.nx, nz: RF.nz, tx: RF.tx, tz: RF.tz };
      if (ok(ex - RF.nx * 1, ez - RF.nz * 1)) {
        faceBox(B, F, 0, 5, 0.5, 14, 10, 1.0, limeDark);
        const q = (t0, t1, y0, y1, n, color, opts) => { const [ax, az] = [ex + RF.tx * t0 + RF.nx * n, ez + RF.tz * t0 + RF.nz * n], [bx, bz] = [ex + RF.tx * t1 + RF.nx * n, ez + RF.tz * t1 + RF.nz * n]; B.face([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], [RF.nx, 0, RF.nz], color, opts); };
        q(-5.5, 5.5, SLAB_H, 4.4, 1.02, '#3b4150', { lit: '#f2d9a6' });
        q(-5.5, 5.5, 4.8, 8.6, 1.02, '#2f3544', { lit: '#c9a66b' });
        for (const t of [-5.5, -2.75, 0, 2.75, 5.5]) faceBox(B, F, t, 4.5, 1.05, 0.22, 8.6, 0.1, '#3b3a3f', { cast: false });
      }
    }
    // the Merchants Hall of Fame: eight bronze busts on tall granite pillars in a row along the river walk across
    // Merchandise Mart Plaza (the drive at z −247, the river's edge at −233), facing the building
    const PZ = -238.2, GRANITE = '#8d8580', GRANITE_DK = '#77706b', BRONZE = '#4f4a3b';
    for (let k = 0; k < 8; k++) {
      const x = -810 + k * 12.6, y0 = SLAB_H;
      B.box(x - 0.75, y0, PZ - 0.75, x + 0.75, y0 + 0.5, PZ + 0.75, GRANITE_DK);
      B.box(x - 0.5, y0 + 0.5, PZ - 0.5, x + 0.5, y0 + 3.5, PZ + 0.5, GRANITE);
      B.box(x - 0.65, y0 + 3.5, PZ - 0.65, x + 0.65, y0 + 3.85, PZ + 0.65, GRANITE_DK);
      // the bust: shoulders and chest, the neck, the head, facing north to the Mart
      const yb = y0 + 3.85;
      B.geometry(GEO.ico2, place(x, yb + 0.28, PZ, 0.55, 0.34, 0.33), BRONZE);
      B.geometry(GEO.cyl8, place(x, yb + 0.62, PZ, 0.13, 0.22, 0.13), BRONZE);
      B.geometry(GEO.ico2, place(x, yb + 0.92, PZ - 0.02, 0.19, 0.25, 0.22), BRONZE);
      B.geometry(GEO.ico, place(x, yb + 0.86, PZ - 0.22, 0.05, 0.07, 0.06), BRONZE); // (the nose: it looks to the building)
      world.addBox(x - 0.75, PZ - 0.75, x + 0.75, PZ + 0.75);
      keepClear.push({ x0: x - 1.6, x1: x + 1.6, z0: PZ - 1.6, z1: PZ + 1.6 });
    }
    occlude(occluders, lm.outlines, H);
  },

  // Civic Opera House (20 N Wacker): Insull's "armchair", facing west over the river — the 45-storey office tower
  // is the chair's back, standing along Wacker Drive; the 22-storey wings at the Washington and Madison ends are its
  // arms; the lower opera house between them, out to the river, is its seat (all from the OSM building:parts). Street
  // level on Upper Wacker is the block-long colonnade: 40 ft square limestone piers with gilded capitals at the kerb,
  // the sidewalk running under its coffered ceiling, solid pylons crowned by pediments at either end, and the bronze
  // doors of the opera's grand foyer in the middle of the wall behind.
  opera({ B, world, occluders, overheads }, lm) {
    const lime = '#e3d8c1', trim = '#cdbf9f', roofC = '#d2c7ae', glass = '#6c7890';
    const rot = lm.obb.rot, ux = Math.cos(rot), uz = -Math.sin(rot), vx = Math.sin(rot), vz = Math.cos(rot); // u ≈ east, v ≈ south
    const parts = lm.parts ?? [];
    const masses = parts.filter((p) => p.H > 0);
    if (!masses.length) { // (an older bake without the parts: the plain block)
      for (const o of lm.outlines) B.building({ outer: o, holes: [] }, 0, 85 * HEIGHT_SCALE, lime, stone(glass), roofC);
      occlude(occluders, lm.outlines, 85 * HEIGHT_SCALE);
      return;
    }
    /** Box of a ring in the building's own axes: a across (east +), b along Wacker (south +). */
    const span = (ring) => {
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const [x, z] of ring) {
        const a = x * ux + z * uz, b = x * vx + z * vz;
        a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
      }
      return { a0, a1, b0, b1 };
    };
    const P = (a, b) => [a * ux + b * vx, a * uz + b * vz];
    const rect = (a0, a1, b0, b1) => [P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1)];

    // --- the massing: wings, seat and tower as mapped, the tower stepping back to its hipped roof
    for (const p of masses) {
      const top = p.H * HEIGHT_SCALE, roofH = (p.roof?.h ?? 0) * HEIGHT_SCALE, y0 = (p.m ?? 0) * HEIGHT_SCALE;
      if (top > 120) {
        const s = span(p.o), wall = top - roofH, cut = wall * 0.88;
        B.building({ outer: p.o, holes: [] }, y0, cut, lime, stone(glass), roofC);
        let ring = null;
        for (const [ya, yb, inset] of [[cut, wall - 5, 2.8], [wall - 5, wall, 4.6]]) { // (clear of the notch in its west wall)
          ring = rect(s.a0 + inset, s.a1 - inset, s.b0 + inset, s.b1 - inset);
          B.building({ outer: ring, holes: [] }, ya, yb, lime, stone(glass), roofC);
        }
        B.roof(ring, wall, Math.max(4, roofH), '#8a7d68'); // the hipped tile roof
      } else {
        B.building({ outer: p.o, holes: [] }, y0, top, lime, stone(glass), roofC);
      }
      // one occluder per part, so the colonnade in front stays clear for the camera
      const xs = p.o.map((q) => q[0]), zs = p.o.map((q) => q[1]);
      occluders.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: y0, maxY: top, minZ: Math.min(...zs), maxZ: Math.max(...zs) });
    }

    // --- the Wacker colonnade, over the mapped roof-only strip (open underneath: the bake leaves it out of the collider)
    const strip = parts.find((p) => !(p.H > 0) && p.m > 0);
    if (!strip) return;
    const s = span(strip.o), ca = (s.a0 + s.a1) / 2;
    // the wall line is the easternmost point of the back edge (so the dressing always stands proud of the
    // building's own wall), the front the westernmost point of the kerb-side edge
    let aWall = -Infinity, aFront = Infinity;
    for (const [x, z] of strip.o) {
      const a = x * ux + z * uz;
      if (a < ca) aWall = Math.max(aWall, a); else aFront = Math.min(aFront, a);
    }
    const D = aFront - aWall, L = s.b1 - s.b0, bm = (s.b0 + s.b1) / 2;
    const [fx, fz] = P(aFront, bm);
    const F = { x: fx, z: fz, nx: ux, nz: uz, tx: vx, tz: vz }; // t along Wacker (south +), n out to the street
    const at = (t, n) => [fx + vx * t + ux * n, fz + vz * t + uz * n];
    const gold = '#d9b45a', wallC = '#d6cab0', ceil = '#ddd0b3', coffer = '#c9b994', bronze = '#5a4630', relief = '#efe6d2';
    const glassLo = '#4b5468', glassHi = '#5d6880', warm = '#e3b26a';
    const CAP = 11, TOP = 12, CORN = 14.8, PARA = 15.8; // capital foot, ceiling, cornice top, parapet top

    // entablature: one slab from the wall to the piers' faces (its underside is the ceiling), architrave, frieze,
    // a projecting cornice and a parapet; the roof a darker deck
    faceBox(B, F, 0, (TOP + CORN) / 2, -D / 2, L, CORN - TOP, D, ceil);
    faceBox(B, F, 0, TOP + 0.5, 0.08, L, 1.0, 0.16, lime);
    faceBox(B, F, 0, TOP + 1.5, 0.04, L, 1.0, 0.08, trim, { cast: false });
    faceBox(B, F, 0, CORN - 0.4, 0.3, L + 0.9, 0.8, 0.9, trim);
    faceBox(B, F, 0, CORN + 0.5, 0.15, L, PARA - CORN, 0.5, lime);
    for (const e of [-1, 1]) faceBox(B, F, e * (L / 2 - 0.25), CORN + 0.5, -D / 2, 0.5, PARA - CORN, D, lime);
    const [r0x, r0z] = at(-L / 2 + 0.5, -D + 0.05), [r1x, r1z] = at(L / 2 - 0.5, -D + 0.05), [r2x, r2z] = at(L / 2 - 0.5, -0.1), [r3x, r3z] = at(-L / 2 + 0.5, -0.1);
    B.face([r0x, CORN + 0.02, r0z], [r1x, CORN + 0.02, r1z], [r2x, CORN + 0.02, r2z], [r3x, CORN + 0.02, r3z], [0, 1, 0], roofC);
    // the wall behind, dressed in stone over the building's own window grid
    faceBox(B, F, 0, TOP / 2, -D + 0.05, L, TOP, 0.1, wallC, { cast: false });

    // bays: a solid pylon at each end, an odd number of open bays between (the middle one on the foyer doors)
    const PY = 3.2, PYD = 1.8, PW = 1.3, inner = L - 2 * PY;
    const nb = Math.max(3, Math.round(inner / 5.6) | 1), pitch = inner / nb;
    const pierT = (i) => -L / 2 + PY + i * pitch; // i = 1 … nb − 1
    const bayT = (j) => -L / 2 + PY + (j + 0.5) * pitch; // j = 0 … nb − 1
    const mid = (nb - 1) / 2;
    for (let i = 1; i < nb; i++) {
      const t = pierT(i);
      faceBox(B, F, t, CAP / 2, -PW / 2, PW, CAP, PW, lime);
      faceBox(B, F, t, 0.45, -PW / 2, PW + 0.3, 0.9, PW + 0.3, trim); // base
      faceBox(B, F, t, (CAP + TOP) / 2, -PW / 2, PW + 0.34, TOP - CAP, PW + 0.34, gold); // gilded capital
      faceBox(B, F, t, TOP / 2, -D + 0.3, 1.0, TOP, 0.4, lime); // its pilaster on the wall
      faceBox(B, F, t, TOP - 0.35, -D / 2, 0.9, 0.7, D - 0.2, lime); // the soffit beam between them
      // the opera's red banners on the piers either side of the foyer
      if (Math.abs(i - nb / 2) < 4) {
        faceBox(B, F, t, 7.2, 0.05, 0.95, 5.2, 0.06, '#a3202c', { cast: false });
        faceBox(B, F, t, 9.9, 0.08, 1.0, 0.3, 0.06, gold, { cast: false });
      }
      const [px, pz] = at(t, -PW / 2);
      world.addPolygon(rectRing(px, pz, PW + 0.3, PW + 0.3, rot));
    }
    for (const e of [-1, 1]) {
      const t = e * (L / 2 - PY / 2);
      faceBox(B, F, t, TOP / 2, -PYD / 2, PY, TOP, PYD, lime);
      faceBox(B, F, t, 0.45, -PYD / 2, PY + 0.3, 0.9, PYD + 0.3, trim);
      faceBox(B, F, t, 7.4, 0.04, PY - 1.0, 5.2, 0.08, relief, { cast: false }); // carved panel …
      const [mx, mz] = at(t, 0.16);
      B.geometry(GEO.ico, place(mx, 7.6, mz, 0.2, 0.8, 0.62, rot), lime); // … and its mask
      const [px, pz] = at(t, -PYD / 2);
      world.addPolygon(rectRing(px, pz, PYD + 0.3, PY + 0.3, rot));
      // the pediment over it, on the cornice
      const w = PY + 2.4, h = 2.1, n0 = -1.4, n1 = 0.45;
      const q = (tt, y, n) => { const [x, z] = at(t + tt, n); return [x, y, z]; };
      B.face(q(-w / 2, CORN, n1), q(w / 2, CORN, n1), q(0, CORN + h, n1), q(0, CORN + h, n1), [ux, 0, uz], lime);
      B.face(q(-w / 2 + 0.7, CORN + 0.3, n1 + 0.02), q(w / 2 - 0.7, CORN + 0.3, n1 + 0.02), q(0, CORN + h - 0.4, n1 + 0.02), q(0, CORN + h - 0.4, n1 + 0.02), [ux, 0, uz], relief);
      B.face(q(-w / 2, CORN, n0), q(w / 2, CORN, n0), q(0, CORN + h, n0), q(0, CORN + h, n0), [-ux, 0, -uz], lime);
      const sl = Math.hypot(w / 2, h), sy = (w / 2) / sl, st = h / sl;
      B.face(q(-w / 2 - 0.2, CORN - 0.05, n0), q(-w / 2 - 0.2, CORN - 0.05, n1 + 0.2), q(0, CORN + h + 0.12, n1 + 0.2), q(0, CORN + h + 0.12, n0), [-st * vx, sy, -st * vz], trim);
      B.face(q(w / 2 + 0.2, CORN - 0.05, n0), q(w / 2 + 0.2, CORN - 0.05, n1 + 0.2), q(0, CORN + h + 0.12, n1 + 0.2), q(0, CORN + h + 0.12, n0), [st * vx, sy, st * vz], trim);
    }

    // the bays: coffered ceiling, a lantern in each, and the wall behind — the foyer's bronze doors in the middle
    // three, shop and lobby windows under tall mezzanine windows in the rest
    for (let j = 0; j < nb; j++) {
      const t = bayT(j), foyer = Math.abs(j - mid) <= 1;
      faceBox(B, F, t, TOP - 0.03, -D / 2, pitch - 1.6, 0.06, D - 1.4, coffer, { cast: false });
      const [lx, lz] = at(t, -D / 2);
      B.beam(lx, TOP, lz, lx, 10.6, lz, 0.07, bronze, { cast: false });
      B.geometry(GEO.pyramid, place(lx, 10.55, lz, 0.75, 0.35, 0.75, rot), bronze, { cast: false });
      B.obox(lx, 9.95, lz, 0.5, 0.85, 0.5, rot, '#f3e3b8', { cast: false, lit: '#ffd27a' });
      B.geometry(POOL_DISC, place(lx, SLAB_H + 0.03, lz, 2.6, 1, 2.6), '#251c0e', { pool: true });
      if (foyer) {
        faceBox(B, F, t, 2.5, -D + 0.14, 3.8, 5.0, 0.14, bronze);
        for (const d of [-0.95, 0.95]) faceBox(B, F, t + d, 2.3, -D + 0.22, 1.5, 4.2, 0.04, '#3b3f4f', { cast: false, lit: warm });
        faceBox(B, F, t, 5.5, -D + 0.16, 3.8, 0.9, 0.1, gold, { cast: false }); // gilded grille over the doors
        faceBox(B, F, t, 7.7, -D + 0.14, 3.6, 2.8, 0.12, relief, { cast: false }); // the carved relief
        const [mx, mz] = at(t, -D + 0.25);
        B.geometry(GEO.ico, place(mx, 7.7, mz, 0.18, 0.7, 0.55, rot), lime);
        faceBox(B, F, t, 10.2, -D + 0.14, 2.6, 1.4, 0.1, glassHi, { cast: false, lit: '#d9a85e' });
      } else {
        faceBox(B, F, t, 2.3, -D + 0.12, pitch - 2.0, 4.0, 0.12, bronze);
        faceBox(B, F, t, 2.2, -D + 0.2, pitch - 2.5, 3.5, 0.04, glassLo, { cast: false, lit: warm });
        faceBox(B, F, t, 7.7, -D + 0.12, pitch - 2.8, 4.8, 0.1, glassHi, { cast: false });
        faceBox(B, F, t, 7.7, -D + 0.18, 0.18, 4.8, 0.06, lime, { cast: false }); // mullion
      }
    }

    // open beneath: driving under shows the car's outline (like a gas-station canopy); not a camera occluder
    const xs = strip.o.map((q) => q[0]), zs = strip.o.map((q) => q[1]);
    overheads.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: TOP - 0.7, maxY: PARA, minZ: Math.min(...zs), maxZ: Math.max(...zs) });
  },

  // Harold Washington Library (1991, after the user's photos). Its walls are painted panels with real cuts for the
  // great windows and the doorways (library-dress.js: the granite base and arched entrances, plain brick above, the
  // green steel windows); here the parts that stand off them: the recessed wall behind the cuts, the band's moulding,
  // the base's cornice band, the sills, the deep green cornice, the glazed attic and its roof, a glass pediment on each
  // face, and the great patina owls on leaf sprays at the corners. Above the base it is seen only from afar (chase and
  // heli cameras): bold shapes, no fine detail (user, 2026-12-30).
  library(ctx, lm) {
    const { B, occluders } = ctx, { BASE, TOP, FR1, HO, Y0, NU, BACK, PW } = LIB;
    const GRANITE_LT = '#cb9480', STEEL = '#3f6356', STEEL_LT = '#5a8574', PATINA = '#5e9c85', PATINA_DK = '#467866', GLASS = '#86a9a8';
    const R0 = 50, outline = lm.outlines[0];
    // the wall at the back of the cuts (the panels stand on the footprint's edge, ~1 m in front of it)
    B.building({ outer: insetRing(outline, -BACK), holes: [] }, 0, TOP, '#7f3c2c', { style: gothic.STONE, color: '#3a3f4c' }, '#7f3c2c');
    const faces = outerEdges(outline, 10), dress = [];
    for (const F of faces) {
      const L = F.half * 2, main = F.nx > 0.7, { n: nW, pitch, mids } = libraryBays(L), k = pitch / PW;
      dress.push({ x: F.x, z: F.z, nx: F.nx, nz: F.nz, L, main });
      // (faceBox's t runs the other way from the dress's u: the bays are symmetric, so their middles are the same)
      faceBox(B, F, 0, BASE, 0.03, L + 0.7, 0.6, 0.66, GRANITE_LT); // (the base's cornice band, over the step back to the brick)
      let from = -L / 2 - 0.3; // the frieze's top moulding, stopped at each doorway's surround
      for (const [i, c] of mids.entries()) {
        const D = main && i === (nW - 1) / 2 ? LIB.big : LIB.small, e = (D.w / 2 + D.band) * k + 0.25;
        faceBox(B, F, (from + c - e) / 2, FR1 + 0.06, 0.12, c - e - from, 0.14, 0.24, GRANITE_LT);
        from = c + e;
        faceBox(B, F, c, Y0 - 0.175, (NU + 0.3) / 2, 2 * HO * k + 0.5, 0.35, 0.3 - NU, GRANITE_LT); // (the window's sill)
      }
      faceBox(B, F, (from + L / 2 + 0.3) / 2, FR1 + 0.06, 0.12, L / 2 + 0.3 - from, 0.14, 0.24, GRANITE_LT);
      // the green cornice: a deep fascia under its overhanging cap
      faceBox(B, F, 0, TOP - 0.4, (BACK + 2.3) / 2, L + 4.6, 2.0, 2.3 - BACK, STEEL);
      faceBox(B, F, 0, TOP + 0.75, 0.1, L + 5.2, 0.3, 5.0, STEEL_LT);
      // the glass pediment on the cornice, in front of the glass attic, crowned by a leaf spray
      const pw = Math.min(L * 0.46, 30), ph = Math.min(11, pw * 0.36), PN = -1.0, PY = TOP + 0.9;
      const P = (t, y, n) => [F.x + F.tx * t + F.nx * n, y, F.z + F.tz * t + F.nz * n];
      B.face(P(-pw / 2, PY, PN), P(pw / 2, PY, PN), P(0, PY + ph, PN), P(0, PY + ph, PN), [F.nx, 0, F.nz], GLASS, { cast: false });
      B.face(P(pw / 2, PY, PN - 0.3), P(-pw / 2, PY, PN - 0.3), P(0, PY + ph, PN - 0.3), P(0, PY + ph, PN - 0.3), [-F.nx, 0, -F.nz], STEEL);
      for (const s of [-1, 1]) B.beam(...P(s * pw / 2, PY, PN + 0.1), ...P(0, PY + ph, PN + 0.1), 0.45, STEEL);
      leafSpray(B, ...P(0, PY + ph - 0.4, PN), 1.1, Math.atan2(F.nx, F.nz));
    }
    (ctx.dynamic ??= []).push(libraryDress(dress));
    // the glazed attic and its sloping glass roof, set back behind the cornice
    const [ccx, ccz] = outline.reduce((m, q) => [m[0] + q[0] / outline.length, m[1] + q[1] / outline.length], [0, 0]);
    B.building({ outer: insetRing(outline, 1.2), holes: [] }, TOP + 0.9, R0, GLASS, { style: 3, color: '#a9c3c7' }, GLASS);
    const roofRing = insetRing(outline, 2.4);
    B.roof(roofRing, R0, 7, GLASS);
    for (const [x, z] of roofRing) B.beam(x, R0 + 0.1, z, ccx, R0 + 7.1, ccz, 0.3, STEEL); // (the hips' steel ribs)
    // the great owls on the cornice's corners, each on a leaf spray
    for (const [ax, az] of outline) {
      const ang = Math.atan2(ax - ccx, az - ccz), ox = ax + Math.sin(ang) * 1.6, oz = az + Math.cos(ang) * 1.6;
      leafSpray(B, ox, TOP + 0.9, oz, 1.6, ang);
      owl(B, ox, TOP + 1.9, oz, ang, PATINA, PATINA_DK);
    }
    occlude(occluders, lm.outlines, R0 + 7);
  },

  // Jay Pritzker Pavilion: the stage house fills the OSM pavilion strip on the north side (backed by
  // the Harris Theater) and faces SOUTH — raised stage inside a silver proscenium, stainless ribbons
  // bursting off the frame, red fixed seating sunk below the lawn, then the steel trellis vaulting south over
  // the Great Lawn.
  pritzker({ B, world, surface, overheads, keepClear, map }, lm) {
    let x0 = lm.x - 46, x1 = lm.x + 46, z0 = lm.z - 11, z1 = lm.z + 11;
    if (lm.outlines?.length) {
      const pts = lm.outlines.flat();
      x0 = Math.min(...pts.map((p) => p[0])); x1 = Math.max(...pts.map((p) => p[0]));
      z0 = Math.min(...pts.map((p) => p[1])); z1 = Math.max(...pts.map((p) => p[1]));
    }
    const cx = (x0 + x1) / 2, FZ = z1; // proscenium plane = the footprint's south face
    const bowl = pritzkerBowl(lm); // the seating's hole in the terrace (millennium.js)
    const y0 = surface.heightAt(cx, bowl.z1 + 6); // the lawn's level, just behind the seating
    const steel = '#d6dbe4', concrete = '#bfc3cc', house = '#aeb4c0', wood = '#b08458';
    const OPEN = 15, FRAME = 18.5, TOP = y0 + 21, HOUSE = y0 + 16;
    const BACK = Math.max(z0 + 2, FZ - 11); // back wall of the open stage box
    // backstage wings fill the rest of the footprint; the fly tower sits in the middle
    B.box(x0, y0, z0, cx - 19, y0 + 8, z1, house);
    B.box(cx + 19, y0, z0, x1, y0 + 8, z1, house);
    B.box(cx - 19, y0, z0, cx + 19, HOUSE, BACK, house);
    for (const sx of [-1, 1]) B.box(Math.min(cx + sx * OPEN, cx + sx * 19), y0, BACK, Math.max(cx + sx * OPEN, cx + sx * 19), HOUSE, FZ - 1, house);
    B.box(cx - OPEN, HOUSE - 1, BACK, cx + OPEN, HOUSE, FZ - 1, house); // stage-box ceiling
    // wood acoustic shell lining the stage box
    B.box(cx - OPEN, y0 + 1.6, BACK, cx + OPEN, HOUSE - 1, BACK + 0.4, wood, { cast: false });
    for (const sx of [-1, 1]) B.box(Math.min(cx + sx * (OPEN - 0.4), cx + sx * OPEN), y0 + 1.6, BACK, Math.max(cx + sx * (OPEN - 0.4), cx + sx * OPEN), HOUSE - 1, FZ - 1, wood, { cast: false });
    // proscenium frame: two pillars + header
    for (const sx of [-1, 1]) B.box(Math.min(cx + sx * OPEN, cx + sx * FRAME), y0, FZ - 3, Math.max(cx + sx * OPEN, cx + sx * FRAME), TOP, FZ + 1, steel);
    B.box(cx - FRAME, HOUSE, FZ - 3, cx + FRAME, TOP, FZ + 1, steel);
    // raised stage from the shell out toward the audience
    const APRON = bowl.z0;
    B.box(cx - OPEN, y0, BACK, cx + OPEN, y0 + 1.6, APRON, '#6f7586');
    B.box(cx - OPEN + 0.4, y0 + 1.6, BACK + 0.4, cx + OPEN - 0.4, y0 + 1.75, APRON - 0.4, '#c29a6a', { cast: false });
    // headdress: big brushed-stainless ribbons rooted on the frame, peeling outward and curling
    // back over the stage house (every third one leans forward toward the lawn)
    const ribbon = '#eef1f6';
    const roots = [];
    for (let i = 0; i <= 8; i++) roots.push({ x: cx - FRAME + (i / 8) * FRAME * 2, y: TOP - 1.5, ox: ((i - 4) / 4) * 0.9, oy: 1 });
    for (const sx of [-1, 1]) for (const [y, oy] of [[TOP - 5, 0.55], [TOP - 10, 0.2], [TOP - 15, -0.1]]) roots.push({ x: cx + sx * (FRAME - 0.5), y, ox: sx, oy });
    roots.forEach((r, i) => {
      let px = r.x, py = r.y, pz = FZ + (i % 2 ? 0.6 : -1.6);
      const ol = Math.hypot(r.ox, r.oy) || 1;
      const ox = r.ox / ol, oy = r.oy / ol;
      const len = [13, 17, 14.5, 18.5, 12.5, 16][i % 6];
      const curl = i % 3 === 1 ? 1 : -1; // +z = toward the audience, −z = back over the stage house
      const width = 5.2 - (i % 2) * 1.2;
      const across = new THREE.Vector3(oy, -ox, 0).normalize();
      for (let k = 0; k < 4; k++) {
        const phi = 0.12 + k * 0.34 + (i % 4) * 0.05;
        const along = new THREE.Vector3(ox * Math.cos(phi), oy * Math.cos(phi), curl * Math.sin(phi)).normalize();
        const seg = len * [0.32, 0.27, 0.23, 0.18][k];
        const ex = px + along.x * seg, ey = Math.max(py + along.y * seg, y0 + 4), ez = pz + along.z * seg;
        const normal = new THREE.Vector3().crossVectors(across, along).normalize();
        const m = new THREE.Matrix4().makeBasis(across, along, normal).setPosition((px + ex) / 2, (py + ey) / 2, (pz + ez) / 2);
        B.mbox(m, width * (1 - k * 0.16), seg + 0.4, 0.4, ribbon);
        px = ex; py = ey; pz = ez;
      }
    });
    // fixed seating, sunk below the lawn: a standing pit at the foot of the stage, then concrete tiers stepping
    // up to the lawn's level, two rows of red seats on each, split into four sections by three aisles; a low
    // parapet runs round the rim. (Off the map's Millennium deck there is no hole: the tiers lie flat.)
    const floor = surface.heightAt(cx, bowl.z0 + bowl.pit / 2), rise = (y0 - floor) / bowl.tiers;
    const T0 = bowl.z0 + bowl.pit, AISLES = [-13.5, 0, 13.5], AW = 0.8; // aisle centres (from cx) and half-width
    const sections = [];
    let sx = bowl.x0 + 0.6;
    for (const a of AISLES) { sections.push([sx, cx + a - AW]); sx = cx + a + AW; }
    sections.push([sx, bowl.x1 - 0.6]);
    const stand = []; // where people stand, just in front of each row of seats (park-events.js)
    B.box(cx - OPEN, floor, APRON - 0.1, cx + OPEN, y0, APRON + 0.15, '#6f7586'); // the stage front, down to the pit
    for (let r = 0; r < bowl.tiers; r++) {
      const za = T0 + r * bowl.tier, zb = za + bowl.tier, top = floor + (r + 1) * rise;
      B.box(bowl.x0, floor, za, bowl.x1, top, zb, r % 2 ? '#c4bfd2' : '#d0cbdd');
      surface.addRect(bowl.x0, za, bowl.x1, zb, top);
      for (let k = 0; k < 2; k++) {
        const zs = za + 0.9 + k * (bowl.tier / 2); // the seat's front edge
        for (const [a, b] of sections) {
          B.box(a, top, zs, b, top + 0.45, zs + 0.5, '#b2262f', { cast: false }); // seats
          B.box(a, top, zs + 0.5, b, top + 0.95, zs + 0.64, '#d23a40'); // backs
        }
        stand.push({ z: zs - 0.45, y: top });
      }
    }
    const coping = '#e2ddeb', PH = 0.6;
    B.box(bowl.x0 - 0.4, y0, bowl.z0, bowl.x0, y0 + PH, bowl.z1 + 0.4, coping);
    B.box(bowl.x1, y0, bowl.z0, bowl.x1 + 0.4, y0 + PH, bowl.z1 + 0.4, coping);
    B.box(bowl.x0, y0, bowl.z1, bowl.x1, y0 + PH, bowl.z1 + 0.4, coping);
    for (const s of [-1, 1]) B.box(Math.min(cx + s * OPEN, cx + s * 27.4), y0, bowl.z0 - 0.4, Math.max(cx + s * OPEN, cx + s * 27.4), y0 + PH, bowl.z0, coping);
    world.addBox(cx - 19, FZ - 1, cx + 19, APRON); // stage (the footprint itself already collides)
    world.addBox(bowl.x0 - 0.4, bowl.z0 - 0.4, bowl.x1 + 0.4, bowl.z1 + 0.4); // the seating and its parapet
    const lawnZ0 = bowl.z1 + 3;
    // trellis: crisscrossing steel pipes vaulted over the seats and an oval Great Lawn, springing from the
    // frame top. Footprint = an ellipse narrowing to the frame at the stage end; the vault sags towards
    // the rim and the far end.
    const L0 = FZ + 1, W = 48, ZC = L0 + 80, RB = 86, L1 = ZC + RB; // ellipse centre / half-length (z)
    const hwAt = (pz) => W * Math.sqrt(Math.max(0, 1 - ((pz - ZC) / RB) ** 2));
    const crest = (pz) => TOP - 1 + 3 * Math.sin((Math.PI * (pz - L0)) / (L1 - L0)) - 4 * ((pz - L0) / (L1 - L0));
    const yAt = (px, pz) => crest(pz) - 4.5 * Math.min(1, ((px - cx) / W) ** 2 + ((pz - ZC) / RB) ** 2); // sags smoothly to the rim
    const inside = (px, pz) => pz >= L0 && pz <= L1 && Math.abs(px - cx) <= hwAt(pz);
    const pipe = '#c9ced8';
    for (const dir of [1, -1]) {
      for (let c = -W - (L1 - L0); c <= W + (L1 - L0); c += 13) {
        let prev = null;
        for (let pz = L0; pz <= L1 + 6.6; pz += 6.5) {
          const px = cx + dir * (pz - L0) + c, inNow = inside(px, pz);
          if (prev && (inNow || prev.in)) {
            // run each pipe right out to the oval rim (bisect the crossing)
            let ax = prev.x, az = prev.z, bx = px, bz = pz;
            if (inNow !== prev.in) {
              let lo = 0, hi = 1;
              for (let it = 0; it < 12; it++) { const m = (lo + hi) / 2; (inside(ax + (bx - ax) * m, az + (bz - az) * m) === prev.in ? (lo = m) : (hi = m)); }
              const ex = ax + (bx - ax) * lo, ez = az + (bz - az) * lo;
              if (prev.in) { bx = ex; bz = ez; } else { ax = ex; az = ez; }
            }
            B.beam(ax, yAt(ax, az), az, bx, yAt(bx, bz), bz, 0.42, pipe, { cast: false });
          }
          prev = { x: px, z: pz, in: inNow };
        }
      }
    }
    // the oval ring beam, tied onto the frame header, on slim concrete pylons
    const ring = [];
    for (let k = 0; k <= 48; k++) {
      const t = -Math.PI / 2 + (k / 48) * Math.PI * 2, pz = ZC + Math.sin(t) * RB;
      if (pz < L0) continue;
      ring.push([cx + Math.cos(t) * W, pz]);
    }
    ring.sort((p, q) => Math.atan2(p[1] - ZC, p[0] - cx) - Math.atan2(q[1] - ZC, q[0] - cx));
    for (let k = 0; k < ring.length; k++) {
      const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % ring.length];
      if (az < L0 + 3 && bz < L0 + 3) continue; // (the open stage end)
      B.beam(ax, yAt(ax, az) - 0.2, az, bx, yAt(bx, bz) - 0.2, bz, 0.6, pipe);
      if (k % 3 === 0 && az > L0 + 16) {
        B.beam(ax, y0, az, ax, yAt(ax, az) - 0.5, az, 1.0, concrete);
        world.addCircle(ax, az, 0.75);
      }
    }
    // the Great Lawn: an oval of turf inside a paved walkway ring, framed by low planter beds
    const lawn = [];
    for (let k = 0; k < 40; k++) {
      const t = (k / 40) * Math.PI * 2, pz = ZC + 6 + Math.sin(t) * (RB - 12), px = cx + Math.cos(t) * (W - 6);
      lawn.push([px, Math.max(lawnZ0, pz)]);
    }
    B.extrude({ outer: lawn, holes: [] }, y0, y0 + 0.06, PALETTE.grass, PALETTE.grass, { cast: false, surface: 'lawn' }, { cast: false });
    map?.parks.push({ outer: lawn, holes: [], deck: true }); // green on the minimap
    for (const [px, pz] of [[cx - W - 4, ZC - 30], [cx + W + 4, ZC - 30], [cx - W - 4, ZC + 40], [cx + W + 4, ZC + 40]]) {
      if (!surface || surface.heightAt(px, pz) < y0 - 0.2) continue; // only where the deck reaches
      B.box(px - 2, y0, pz - 9, px + 2, y0 + 0.55, pz + 9, '#cfc6b2');
      B.box(px - 1.7, y0 + 0.55, pz - 8.7, px + 1.7, y0 + 1.25, pz + 8.7, '#4f7f36');
      world.addBox(px - 2, pz - 9, px + 2, pz + 9); // concrete planter base stays solid
    }
    overheads.push({ minX: cx - W, maxX: cx + W, minY: y0 + 14, maxY: TOP + 3, minZ: L0, maxZ: L1 });
    keepClear.push({ x0: cx - W - 2, x1: cx + W + 2, z0: z0 - 2, z1: L1 + 2 }); // the Great Lawn stays open
    // for the park events (park-events.js): the stage opening, its height, the seating and the lawn (stage faces +z)
    const seats = { x0: bowl.x0, x1: bowl.x1, sections, aisles: AISLES.map((a) => cx + a), rows: stand, pit: { z0: APRON + 0.6, z1: T0 - 0.4, y: floor } };
    if (map) map.pritzker = { cx, FZ, y0, OPEN, HOUSE, APRON, seats, lawn, lawnZ0, ZC, RB, W };
  },

  // Buckingham Fountain: tiered pink Georgia-marble fountain in Grant Park.
  buckingham({ B, world, surface, keepClear, map }, lm) {
    if (map.buckingham) return; // rebuilt with its plaza and gardens (buckingham.js)
    const { x, z } = lm;
    keepClear.push({ x, z, r: 23 });
    let y = surface.heightAt(x, z);
    for (const [rad, h] of [[20, 0.9], [8.5, 2.4], [5, 1.8], [2.6, 1.5]]) {
      B.geometry(GEO.cyl16, place(x, y + h / 2, z, rad, h, rad), '#f0c9b4');
      B.geometry(GEO.cyl16, place(x, y + h + 0.02, z, rad * 0.9, 0.04, rad * 0.9), PALETTE.water, { cast: false });
      y += h;
    }
    B.geometry(GEO.cyl8, place(x, y + 6, z, 0.5, 12, 0.5), PALETTE.glint);
    B.geometry(GEO.ico, place(x, y + 12.5, z, 1.6, 1.6, 1.6), PALETTE.glint);
    world.addCircle(x, z, 20.3); // the basin rim
  },

  // Calder's Flamingo (Federal Plaza): vermilion steel arches — collide only at the feet.
  flamingo({ B, world, surface, keepClear }, lm) {
    const { x, z } = lm, y0 = surface.heightAt(x, z), red = '#e5502f';
    keepClear.push({ x, z, r: 11 });
    const legs = [[-8, 5, 7, 7, 16], [-5, -8, 2, 8, 18], [1, -6, 8, -1, 10]];
    for (const [ax, az, bx, bz, h] of legs) {
      arch(B, x + ax, z + az, x + bx, z + bz, y0, h, 1, red);
      world.addCircle(x + ax, z + az, 0.7);
      world.addCircle(x + bx, z + bz, 0.7);
    }
  },

  // The Chicago Picasso (Daley Plaza): angular Cor-ten figure on a low granite pedestal.
  picasso({ B, world, surface, keepClear }, lm) {
    const { x: px, z: pz } = lm, y0 = surface.heightAt(px, pz), rust = '#6b4a36';
    keepClear.push({ x: px, z: pz, r: 7 });
    B.box(px - 3, y0, pz - 2.2, px + 3, y0 + 1, pz + 2.2, '#b4aed0');
    B.mbox(place(px, y0 + 8.5, pz - 0.2, 1, 1, 1, 0.35, -0.25), 5.5, 8, 0.4, rust);
    B.mbox(place(px - 2.8, y0 + 6.5, pz + 1.1, 1, 1, 1, -0.5, 0.1, 0.15), 0.35, 8.5, 3.2, rust);
    B.mbox(place(px + 2.8, y0 + 6.5, pz + 1.1, 1, 1, 1, 0.5, 0.1, -0.15), 0.35, 8.5, 3.2, rust);
    B.beam(px - 1.5, y0 + 1, pz + 1.5, px - 0.4, y0 + 5.5, pz + 0.2, 0.55, rust);
    B.beam(px + 1.5, y0 + 1, pz + 1.5, px + 0.4, y0 + 5.5, pz + 0.2, 0.55, rust);
    world.addBox(px - 3, pz - 2.2, px + 3, pz + 2.2); // the pedestal, nothing more
  },

  // Chagall's "Four Seasons" under its canopy, and the sunken plaza in front of Chase Tower round it (chase-plaza.js)
  chagall(ctx) {
    buildChasePlaza(ctx);
  },

  // Plensa's Crown Fountain: two glass-block towers (with their giant faces) either end of a
  // shallow black-granite reflecting pool you can splash straight through.
  crown({ B, world, surface, keepClear, map }, lm) {
    if (map.millennium) return; // rebuilt on the real pool, on the park deck (millennium.js)
    const { x, z } = lm, y0 = surface.heightAt(x, z);
    const half = 35;
    keepClear.push({ x0: x - 10, x1: x + 10, z0: z - half - 7, z1: z + half + 7 });
    B.box(x - 7.5, y0, z - half, x + 7.5, y0 + 0.06, z + half, '#3a3a44', { cast: false });
    B.box(x - 7.1, y0 + 0.06, z - half + 0.4, x + 7.1, y0 + 0.09, z + half - 0.4, PALETTE.water, { cast: false });
    for (const s of [-1, 1]) {
      const tz = z + s * (half + 2.6);
      B.box(x - 3.5, y0, tz - 2.45, x + 3.5, y0 + 15.2, tz + 2.45, '#e4ecf3');
      const fz = tz - s * 2.48, n = [0, 0, -s];
      const q = (x0, y1, x1, y2, c) => B.face([x + x0, y0 + y1, fz], [x + x1, y0 + y1, fz], [x + x1, y0 + y2, fz], [x + x0, y0 + y2, fz], n, c);
      q(-2.9, 3, 2.9, 13.6, '#e8b893'); // the face on the screen
      q(-1.6, 10, -0.7, 10.8, '#2b2b2e');
      q(0.7, 10, 1.6, 10.8, '#2b2b2e');
      q(-1.1, 5.6, 1.1, 6.6, '#c2504a');
      world.addBox(x - 3.5, tz - 2.45, x + 3.5, tz + 2.45);
    }
  },

  // The Art Institute of Chicago: the 1893 Beaux-Arts Allerton Building on Michigan Ave — limestone,
  // arched windows, a columned entrance pavilion up a flight of steps between the two bronze lions —
  // with the galleries behind and Renzo Piano's Modern Wing under its floating "flying carpet" roof.
  artinst(ctx, lm) {
    const { B, world, occluders } = ctx;
    const lime = '#ddd4c0', limeDark = '#c7bda7', roofC = '#cfc5b0', banner = ['#c8323c', '#e0782f', '#c8323c'];
    const ring = lm.outlines.reduce((a, b) => (b.length > a.length ? b : a));
    for (const o of lm.outlines) B.building({ outer: o, holes: [] }, 0, 13, lime, stone('#6d7890'), roofC);
    // the Michigan Ave front: OSM maps the central entrance pavilion as a short wall jutting out a few
    // metres from the long Allerton facade; find both
    const f = frontEdge(ring, -1, 0);
    if (f) {
      const F = { x: f.x, z: f.z, nx: f.nx, nz: f.nz, tx: f.tx, tz: f.tz };
      const tOf = (x, z) => (x - f.x) * f.tx + (z - f.z) * f.tz, nOf = (x, z) => (x - f.x) * f.nx + (z - f.z) * f.nz;
      const facade = outerEdges(ring, 12).filter((e) => e.nx * f.nx + e.nz * f.nz > 0.9 && nOf(e.x, e.z) < -1.5 && nOf(e.x, e.z) > -10);
      const dep = facade.length ? -facade.reduce((s2, e) => s2 + nOf(e.x, e.z), 0) / facade.length : 0; // pavilion projection
      let t0 = -f.half, t1 = f.half;
      for (const e of facade) { const tc = tOf(e.x, e.z); t0 = Math.min(t0, tc - e.half); t1 = Math.max(t1, tc + e.half); }
      const W = Math.min(t1 - t0, 110), tc = (t0 + t1) / 2, D = 46, PW = f.half * 2;
      const rot = Math.atan2(f.tx, f.tz), nrot = Math.atan2(f.nx, f.nz);
      // the Allerton building (1893): the taller limestone block along the whole Michigan Ave front
      const [ax, az] = [f.x + f.tx * tc - f.nx * (dep + D / 2 - 0.2), f.z + f.tz * tc - f.nz * (dep + D / 2 - 0.2)];
      B.building({ outer: rectRing(ax, az, W, D, nrot), holes: [] }, 0, 20, lime, stone('#5e6a80'), roofC);
      faceBox(B, F, tc, 20.6, -dep + 0.5, W + 1.2, 1.2, 1.4, limeDark); // cornice
      faceBox(B, F, tc, 1.6, -dep + 0.35, W, 3.2, 0.5, limeDark); // rusticated base
      for (let t = t0 + 5; t <= t1 - 5; t += 5.2) { // arched windows of the piano nobile
        if (Math.abs(t) < f.half + 1.5) continue;
        faceBox(B, F, t, 11.5, -dep + 0.26, 2.6, 6, 0.1, '#46506a', { cast: false });
        faceBox(B, F, t, 14.8, -dep + 0.26, 1.8, 0.7, 0.1, '#46506a', { cast: false });
      }
      // the entrance pavilion (OSM's own projection), rising above the block with an attic
      faceBox(B, F, 0, 11.75, (0.3 - dep) / 2, PW, 23.5, dep + 0.3, lime);
      faceBox(B, F, 0, 23.9, 0.1, PW + 1, 1.2, 1.4, limeDark); // its cornice
      faceBox(B, F, 0, 25.6, -1.2, PW - 6, 2.4, 2.6, lime); // attic
      faceBox(B, F, 0, 18.4, 0.75, PW + 0.4, 1.3, 1.2, limeDark); // entablature, on the columns
      // engaged Corinthian columns across the upper storey, the exhibition banners hung between them
      const cols = [-3, -1, 1, 3].map((k) => (k * PW) / 8);
      for (const t of cols) {
        const x = f.x + f.tx * t + f.nx * 0.75, z = f.z + f.tz * t + f.nz * 0.75;
        B.geometry(GEO.cyl8, place(x, 12.4, z, 0.6, 10.8, 0.6), '#ece5d4');
        B.obox(x, 17.5, z, 1.6, 0.6, 1.6, rot, limeDark); // capital
        B.obox(x, 6.85, z, 1.5, 0.5, 1.5, rot, limeDark); // base
      }
      faceBox(B, F, 0, 6.3, 0.6, PW + 0.4, 0.6, 1.0, limeDark); // belt course the columns stand on
      for (let i = 0; i < 3; i++) faceBox(B, F, (cols[i] + cols[i + 1]) / 2, 12.2, 0.42, 1.9, 6.6, 0.06, banner[i % 3], { cast: false });
      // three arched doorways at the top of the stair
      for (const t of [-PW / 4, 0, PW / 4]) {
        faceBox(B, F, t, 3.2, 0.31, 3.4, 4.4, 0.06, '#2f2a38', { cast: false });
        faceBox(B, F, t, 5.7, 0.31, 2.4, 0.6, 0.06, '#2f2a38', { cast: false });
      }
      // flags on 45° poles over the outer doorways: the Stars and Stripes and the Chicago flag
      for (const [t, kind] of [[-PW / 4, 'usa'], [PW / 4, 'chicago']]) artFlag(B, F, t, 7.2, 0.9, kind);
      // the broad granite stair down to the Michigan Ave sidewalk (each step a little shorter), lions at its foot
      // (the forecourt lawns stand 0.35 m proud of the street, so the stair rises from a plinth at that height)
      const SW = PW + 6, L0 = 6.2, steps = 5, base = 0.42, rise = 0.24;
      faceBox(B, F, 0, base / 2, L0 / 2 + 0.3, SW + 0.6, base, L0 + 0.6, '#cfc7b4');
      for (let k = 0; k < steps; k++) {
        const Lk = L0 - k * (L0 / steps), top = base + (k + 1) * rise;
        faceBox(B, F, 0, top / 2, Lk / 2, SW - k * 0.8, top, Lk, k % 2 ? '#e4ddcc' : '#d9d1bf');
      }
      world.addPolygon(rectRing(f.x + f.nx * (L0 / 2), f.z + f.nz * (L0 / 2), SW, L0, nrot));
      // Kemeys's bronze lions on their granite pedestals, either side of the stair's foot, facing the avenue: the
      // north one roaring, the south one on the prowl, both wreathed in December (aic-lions.js); the pedestal a plain
      // shaft between a moulded base and cap, its long side along the lion
      const granite = '#9e998f', graniteDark = '#908b81', lions = [];
      for (const sd of [-1, 1]) {
        const t = sd * (SW / 2 + 1.6), n = L0 - 1.3, px = f.x + f.tx * t + f.nx * n, pz = f.z + f.tz * t + f.nz * n;
        faceBox(B, F, t, 0.16, n, 2.25, 0.32, 4.05, graniteDark); // the base block
        faceBox(B, F, t, 0.38, n, 2.07, 0.12, 3.87, granite); // its moulding
        faceBox(B, F, t, 1.05, n, 1.9, 1.22, 3.7, granite); // the shaft
        faceBox(B, F, t, 1.73, n, 2.06, 0.14, 3.86, graniteDark); // the cap
        faceBox(B, F, t, 1.83, n, 1.98, 0.06, 3.78, granite);
        world.addPolygon(rectRing(px, pz, 2.25, 4.05, nrot));
        lions.push({ x: px + f.nx * 0.18, z: pz + f.nz * 0.18, top: 1.86, nx: f.nx, nz: f.nz, pose: sd > 0 ? 'roar' : 'prowl', bow: sd }); // (bows on the outer flanks)
      }
      (ctx.dynamic ??= []).push(aicLions(lions));
    }
    // Modern Wing: white glass pavilions under a thin floating sunshade roof on slender columns
    const wing = lm.parts?.find((q) => /modern wing/i.test(q.name));
    if (wing) {
      // its north and east walls are the complex's outline too: stood 0.2 m proud, so the glass never fights the stone
      B.building({ outer: outsetRing(wing.o, 0.2), holes: [] }, 0, 15, '#eef1f4', { style: 3, color: '#9fb4c6' }, '#f4f6f8');
      const xs = wing.o.map((p) => p[0]), zs = wing.o.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      B.box(x0 - 3, 19.2, z0 - 3, x1 + 3, 19.6, z1 + 3, '#f7f8fa');
      for (let x = x0 - 2.5; x <= x1 + 2.6; x += 3) B.box(x - 0.05, 19.0, z0 - 3, x + 0.05, 19.2, z1 + 3, '#dfe3e8', { cast: false }); // louvres
      for (const [cx, cz] of [[x0 + 2, z0 + 2], [x1 - 2, z0 + 2], [x0 + 2, z1 - 2], [x1 - 2, z1 - 2]]) B.box(cx - 0.15, 15, cz - 0.15, cx + 0.15, 19.2, cz + 0.15, '#e9ecf0');
    }
    stockExchangeArch(B, world); // in the garden off the Modern Wing's north-east corner
    occlude(occluders, lm.outlines, 26);
  },

  // Tribune Tower (1925): the Gothic limestone tower stands on its own block at the north-west corner of the site, its
  // west face on Michigan Ave (OSM's footprint: the tower block x 197–223, the court notch south of it, the WGN wing
  // and the annex behind). Buttress ribs up every face from the street, pinnacled corner towers over the shaft, the
  // octagonal lantern held by flying buttresses, a crown of pinnacles. At street level the carved entrance screen on
  // Michigan: buttresses with pinnacles either side of a three-storey pointed arch (its tracery painted: style 0.66)
  // over the doors, a string course over the ground floor. The rest of the site is the six-storey base behind.
  tribune({ B, occluders }, lm) {
    const lime = '#ddd6c6', limeDark = '#c4bcaa', roofC = '#cbc3b2';
    const H = 141 * HEIGHT_SCALE;
    for (const o of lm.outlines) B.building({ outer: o, holes: [] }, 0, 22, lime, stone('#66718a'), roofC);
    // the tower's block (its street faces 0.3 m proud of the base's walls), turned square to the outline
    const TB = { x0: 196.7, x1: 223.3, z0: -529.8, z1: -499.2 }, rot = 0.03;
    const cx = (TB.x0 + TB.x1) / 2, cz = (TB.z0 + TB.z1) / 2, TW = TB.x1 - TB.x0, TD = TB.z1 - TB.z0;
    const shaftTop = H * 0.74, lanternTop = H * 0.9;
    const fr = frame({ cx, cz, rot, hw: TW / 2, hd: TD / 2 });
    const ring = fr.corners();
    B.building({ outer: ring, holes: [] }, 0, shaftTop, lime, stone('#56607a'), roofC);
    // buttress ribs up every face (Gothic piers), the setback band
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const q = fr.face(dx, dz), [fx, fz] = fr.at(q.a, q.b), Lq = q.half * 2;
      const F = { x: fx, z: fz, nx: q.nx, nz: q.nz, tx: q.tx, tz: q.tz };
      for (let t = -Lq / 2 + 1.0; t <= Lq / 2 - 0.9; t += (Lq - 2.0) / 7) faceBox(B, F, t, (8 + shaftTop) / 2, 0.35, 0.8, shaftTop - 8, 0.7, limeDark);
      faceBox(B, F, 0, shaftTop - 0.6, 0.6, Lq + 1.2, 1.2, 1.2, limeDark);
      faceBox(B, F, 0, 7.6, 0.4, Lq + 0.6, 0.8, 0.8, limeDark); // (the string course over the ground floor)
    }
    // the entrance screen on Michigan: buttresses and pinnacles either side of the great pointed arch over the doors
    {
      const q = fr.face(-1, 0), [fx, fz] = fr.at(q.a, q.b), F = { x: fx, z: fz, nx: q.nx, nz: q.nz, tx: q.tx, tz: q.tz };
      for (const t of [-5.2, 5.2]) {
        faceBox(B, F, t, 9, 0.9, 1.5, 18, 1.8, lime);
        const px = fx + q.tx * t + q.nx * 0.9, pz = fz + q.tz * t + q.nz * 0.9;
        B.geometry(GEO.cone6, place(px, 21, pz, 0.9, 6, 0.9), limeDark);
      }
      faceBox(B, F, 0, 16.4, 0.35, 9, 1.0, 0.7, limeDark); // (the hood over the arch)
      const P = (t, y0, y1, w, d, kind) => {
        const ax = fx + q.tx * (t - w / 2) + q.nx * d, az = fz + q.tz * (t - w / 2) + q.nz * d, bx = fx + q.tx * (t + w / 2) + q.nx * d, bz = fz + q.tz * (t + w / 2) + q.nz * d;
        B.facadeQuad([ax, az], [bx, bz], y0, y1, [q.nx, q.nz], 0.66, lime, { z: kind });
      };
      P(0, 7.0, 16.2, 7.2, 0.05, 0); // the great window in the arch
      for (const t of [-2.4, 0, 2.4]) P(t, SLAB_H, 5.2, 1.9, 0.05, 2); // the doors under it
      for (const t of [-9.5, 9.5]) P(t, 9, 15, 1.6, 0.05, 0); // (lancets either side)
    }
    // corner piers continue up as pinnacled buttress towers
    const corners = ring;
    for (const [px, pz] of corners) {
      B.box(px - 1.4, shaftTop, pz - 1.4, px + 1.4, shaftTop + 14, pz + 1.4, lime);
      B.geometry(GEO.cone6, place(px, shaftTop + 17, pz, 1.2, 6, 1.2), limeDark);
    }
    // octagonal lantern + crown, with flying buttresses springing from the corner towers
    const R = Math.min(TW, TD) * 0.3;
    B.geometry(new THREE.CylinderGeometry(R, R, lanternTop - shaftTop, 8), place(cx, (shaftTop + lanternTop) / 2, cz, 1, 1, 1, rot + Math.PI / 8), lime);
    for (let i = 0; i < 8; i++) {
      const a = rot + Math.PI / 8 + (i * Math.PI) / 4;
      const ox = cx + Math.sin(a) * R, oz = cz + Math.cos(a) * R;
      B.beam(ox, shaftTop + 2, oz, ox, lanternTop + 3, oz, 0.7, limeDark); // lantern ribs
      B.geometry(GEO.cone6, place(ox, lanternTop + 5, oz, 0.6, 4, 0.6), limeDark); // crown pinnacles
    }
    for (const [px, pz] of corners) {
      const dx = cx - px, dz = cz - pz, L = Math.hypot(dx, dz) || 1;
      const ex = cx - (dx / L) * R, ez = cz - (dz / L) * R;
      let ax = px, ay = shaftTop + 12, az = pz;
      for (let k = 1; k <= 5; k++) {
        const t = k / 5, x = px + (ex - px) * t, z = pz + (ez - pz) * t, y = shaftTop + 12 + (lanternTop - 4 - shaftTop - 12) * t + Math.sin(t * Math.PI) * 2.5;
        B.beam(ax, ay, az, x, y, z, 0.8, lime);
        ax = x; ay = y; az = z;
      }
    }
    B.geometry(new THREE.CylinderGeometry(R * 0.82, R, 3, 8), place(cx, lanternTop + 1.5, cz, 1, 1, 1, rot + Math.PI / 8), limeDark);
    occlude(occluders, [ring], lanternTop + 8);
  },

  // 875 N Michigan (the John Hancock Center): a 100-storey tapered black tower, its walls leaning in
  // from about 50 × 80 m to 30 × 49 m, wrapped in five stacked X-braces per face, twin masts on top.
  hancock(ctx, lm) {
    const { B, occluders, world, keepClear } = ctx;
    const ob = lm.obb;
    const H = 344 * HEIGHT_SCALE, K = 0.6, body = '#3b4050', steel = '#1d2029', glass = '#58637d';
    const hw0 = ob.hw, hd0 = ob.hd;
    B.taperedBuilding(ob.cx, ob.cz, ob.rot, hw0, hd0, hw0 * K, hd0 * K, 0, H, body, { style: 3, color: glass }, '#2a2d38');
    const ux = Math.cos(ob.rot), uz = -Math.sin(ob.rot), vx = Math.sin(ob.rot), vz = Math.cos(ob.rot);
    const t = (y) => 1 - (1 - K) * (y / H);
    // point on the tapered skin: a, b in −1…1 across the footprint, nudged `out` metres off the face
    const P = (a, b, y, out = 0.45) => {
      const hw = hw0 * t(y) + (Math.abs(a) === 1 ? out : 0), hd = hd0 * t(y) + (Math.abs(b) === 1 ? out : 0);
      return [ob.cx + a * hw * ux + b * hd * vx, y, ob.cz + a * hw * uz + b * hd * vz];
    };
    const beam = (p, q, w) => B.beam(p[0], p[1], p[2], q[0], q[1], q[2], w, steel);
    const Y0 = 6, N = 5;
    const faces = [(s) => [1, s], (s) => [-1, s], (s) => [s, 1], (s) => [s, -1]]; // the four faces, s along each
    for (const f of faces) {
      for (let k = 0; k < N; k++) {
        const ya = Y0 + ((H - Y0) * k) / N, yb = Y0 + ((H - Y0) * (k + 1)) / N;
        beam(P(...f(-1), ya), P(...f(1), yb), 1.5);
        beam(P(...f(1), ya), P(...f(-1), yb), 1.5);
        beam(P(...f(-1), ya), P(...f(1), ya), 1.3); // tie at the foot of each X
      }
      beam(P(...f(-1), H - 0.6), P(...f(1), H - 0.6), 1.3);
    }
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) beam(P(a, b, 0, 0.5), P(a, b, H, 0.5), 1.6); // corner columns
    // twin broadcast masts on the roof
    for (const s of [-0.45, 0.45]) {
      const [x, , z] = P(0, s, H, 0);
      B.geometry(GEO.cyl8, place(x, H + 2.5, z, 2.2, 5, 2.2), '#d9dbe3');
      B.geometry(GEO.cyl8, place(x, H + 55, z, 0.9, 100, 0.9), '#eceef3');
    }
    // the plaza on Michigan: planters of shrubs (snow on them in winter) with granite benches along them, and the
    // entrance canopy on the west face (the lobby glass behind it is the facade shader's)
    {
      const wx = ob.cx - hw0, cz0 = ob.cz, GRAN = '#b9b2a6', GRAN_DK = '#9d968b', GREEN = WINTER ? '#e6e9f1' : '#4f7f36';
      for (const [dz, len] of [[-17, 9], [-5.5, 7], [5.5, 7], [17, 9]]) {
        const x0 = wx - 22, x1 = wx - 22 + 3.2, z0 = cz0 + dz - len / 2, z1 = cz0 + dz + len / 2;
        B.box(x0, SLAB_H, z0, x1, SLAB_H + 0.75, z1, GRAN);
        B.box(x0 + 0.2, SLAB_H + 0.75, z0 + 0.2, x1 - 0.2, SLAB_H + 0.8, z1 - 0.2, GREEN, { cast: false });
        for (let z = z0 + 1; z < z1 - 0.5; z += 1.6) B.geometry(GEO.ico, place((x0 + x1) / 2, SLAB_H + 1.15, z, 0.75, 0.55, 0.7, z), WINTER ? '#c9d3c0' : '#3f6b2e');
        B.box(x1 + 0.6, SLAB_H, z0 + 0.8, x1 + 1.3, SLAB_H + 0.45, z1 - 0.8, GRAN_DK); // (a bench along it)
        world.addBox(x0, z0, x1 + 1.3, z1);
        keepClear.push({ x0: x0 - 1, x1: x1 + 2.3, z0: z0 - 1, z1: z1 + 1 });
      }
      // the canopy over the doors
      const cy = 4.8;
      B.box(wx - 3.4, cy, cz0 - 8, wx, cy + 0.6, cz0 + 8, steel);
      for (let z = cz0 - 6.5; z <= cz0 + 6.6; z += 2.6) B.face([wx - 3, cy - 0.01, z - 0.4], [wx - 0.4, cy - 0.01, z - 0.4], [wx - 0.4, cy - 0.01, z + 0.4], [wx - 3, cy - 0.01, z + 0.4], [0, -1, 0], '#f4ecd8', { cast: false, lit: '#fff1cf' });
      for (const z of [cz0 - 7.5, cz0 + 7.5]) B.box(wx - 3.3, SLAB_H, z - 0.15, wx - 3.0, cy, z + 0.15, steel);
      keepClear.push({ x0: wx - 4.5, x1: wx, z0: cz0 - 9, z1: cz0 + 9 });
    }
    occlude(occluders, [[P(-1, -1, 0, 0), P(1, -1, 0, 0), P(1, 1, 0, 0), P(-1, 1, 0, 0)].map(([x, , z]) => [x, z])], H);
  },

  // The Chicago Water Tower (1869): castellated yellow Joliet limestone — a square base with
  // crenellated corner turrets, a slim battlemented shaft and an octagonal lantern under a small cupola.
  watertower({ B, occluders }, lm) {
    // (OSM's footprint runs to within a metre and a half of Michigan's kerb: the tower stands 0.8 m back from it, so
    // the walk in front stays a walk)
    const ob = lm.obb, rot = ob.rot, cx = ob.cx - 0.8 * Math.cos(rot), cz = ob.cz + 0.8 * Math.sin(rot);
    const LIME = '#e2cf9c', LIME_DK = '#c9b37c', ROOF = '#8f8b7d', CAP = '#7e9a8c';
    const G = gothic.groundFrame(cx, cz, Math.cos(rot), -Math.sin(rot));
    // the base square, its corner turrets (TR) standing within the footprint: nothing out over the walk or the kerb
    const TR = 1.6, h = Math.max(5.5, Math.min(ob.hw, ob.hd) - TR * 0.75 - 0.4), S = h * 2;
    const BASE_H = 11, T = S * 0.48, t2 = T / 2, SHAFT_TOP = 33, LR = T * 0.36, LANT_TOP = 40;
    const SIDES = [['-a', -h], ['+a', h], ['-b', -h], ['+b', h]];
    // the base: rough-faced Joliet stone, a cornice, battlements; on every face a pointed doorway in a gabled frame,
    // tall arched windows either side, little ones over the door
    gothic.mass(B, gothic.rect(G, -h, h, -h, h), 0, BASE_H, LIME, ROOF);
    gothic.fbox(B, G, 0, 0, BASE_H - 0.5, BASE_H + 0.15, S + 0.7, S + 0.7, LIME_DK);
    gothic.parapet(B, G, -h - 0.25, h + 0.25, -h - 0.25, h + 0.25, BASE_H + 0.15, 1.3, LIME, { merlon: 0.75, gap: 0.6, t: 0.5 });
    for (const [side, at] of SIDES) {
      const out = side[0] === '-' ? -1 : 1, onA = side[1] === 'a';
      const box = (s, d0, d1, y0, y1, len, color) => (onA ? gothic.fbox(B, G, at + out * (d0 + d1) / 2, s, y0, y1, d1 - d0, len, color) : gothic.fbox(B, G, s, at + out * (d0 + d1) / 2, y0, y1, len, d1 - d0, color));
      box(0, 0, 0.45, 0, 7.4, 4.0, LIME); // the doorway's frame
      const [gx, gz] = onA ? G.P(at + out * 0.22, 0) : G.P(0, at + out * 0.22);
      B.geometry(GEO.pyramid, place(gx, 8.4, gz, onA ? 0.45 : 4.4, 2.4, onA ? 4.4 : 0.45, rot), LIME_DK); // (its gable)
      gothic.opening(B, G, side, at + out * 0.45, -1.15, 1.15, SLAB_H, 5.4, gothic.DOOR, LIME);
      for (const s of [-S * 0.3, S * 0.3]) gothic.opening(B, G, side, at, s - 0.55, s + 0.55, 2.6, 8.6, gothic.ARCH, LIME);
    }
    // corner turrets: octagonal, taller than the base, crenellated, a pinnacle each
    for (const [pa, pb] of [[-h, -h], [h, -h], [h, h], [-h, h]]) {
      gothic.octShaft(B, G, pa, pb, TR, 0, BASE_H + 4, LIME, ROOF);
      const [px, pz] = G.P(pa, pb);
      for (let i = 0; i < 8; i++) { const a = rot + (i * Math.PI) / 4; B.obox(px + Math.sin(a) * TR * 0.88, BASE_H + 4.4, pz + Math.cos(a) * TR * 0.88, 0.55, 0.8, 0.55, a, LIME); }
      B.geometry(GEO.cone6, place(px, BASE_H + 6.4, pz, TR * 0.5, 3.6, TR * 0.5), LIME_DK);
    }
    // the slim central shaft: string courses, arched windows up each face, its own corner turrets and battlements
    gothic.mass(B, gothic.rect(G, -t2, t2, -t2, t2), BASE_H, SHAFT_TOP, LIME, ROOF);
    for (const y of [18, 26]) gothic.fbox(B, G, 0, 0, y - 0.25, y + 0.25, T + 0.5, T + 0.5, LIME_DK);
    for (const [side] of SIDES) {
      const at = side[0] === '-' ? -t2 : t2;
      for (const [y0, y1] of [[13.4, 17.2], [20.4, 24.8], [27.8, 31.6]]) gothic.opening(B, G, side, at, -0.45, 0.45, y0, y1, gothic.ARCH, LIME);
    }
    for (const [pa, pb] of [[-t2, -t2], [t2, -t2], [t2, t2], [-t2, t2]]) {
      gothic.octShaft(B, G, pa, pb, 0.8, BASE_H, SHAFT_TOP + 2, LIME, LIME_DK);
      const [px, pz] = G.P(pa, pb);
      B.geometry(GEO.cone6, place(px, SHAFT_TOP + 3.8, pz, 0.5, 3.6, 0.5), LIME_DK);
    }
    gothic.parapet(B, G, -t2 - 0.15, t2 + 0.15, -t2 - 0.15, t2 + 0.15, SHAFT_TOP, 1.0, LIME, { merlon: 0.55, gap: 0.45, t: 0.4 });
    // the octagonal lantern with its tall arched lights, then the cupola and finial
    gothic.octShaft(B, G, 0, 0, LR, SHAFT_TOP, LANT_TOP, LIME, ROOF);
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4; // (the middle of each face: octShaft's corners sit π/8 either side of these)
      const n = [G.ux * Math.cos(ang) + G.vx * Math.sin(ang), G.uz * Math.cos(ang) + G.vz * Math.sin(ang)], t = [-n[1], n[0]];
      const fx = cx + n[0] * LR * 0.924, fz = cz + n[1] * LR * 0.924;
      gothic.openingOn(B, [fx - t[0] * 0.35, fz - t[1] * 0.35], [fx + t[0] * 0.35, fz + t[1] * 0.35], n, SHAFT_TOP + 1.6, LANT_TOP - 1.2, gothic.ARCH, LIME);
    }
    B.geometry(new THREE.CylinderGeometry(LR * 1.1, LR * 1.1, 0.5, 8), place(cx, LANT_TOP + 0.25, cz, 1, 1, 1, rot + Math.PI / 8), LIME_DK);
    B.geometry(new THREE.CylinderGeometry(0.25, LR * 0.95, 5.5, 8), place(cx, LANT_TOP + 3.2, cz, 1, 1, 1, rot + Math.PI / 8), CAP);
    B.geometry(GEO.cone6, place(cx, LANT_TOP + 7, cz, 0.3, 2.2, 0.3), LIME_DK);
    occlude(occluders, [gothic.rect(G, -h, h, -h, h)], LANT_TOP + 7);
  },

  // Chicago Fire Department firehouse: red brick, limestone trim, big red bay doors onto the street
  // with the company lettered above, the CFD Maltese cross, and an engine parked out front.
  firehouse(ctx, lm) {
    const { B, world, occluders, map } = ctx;
    // Engine 98 (beside the Water Tower) is castellated Joliet limestone to match it; the rest are red brick
    const castle = lm.id === 'cfd-engine-98';
    const brick = castle ? '#e4d3a2' : '#a9493b', trim = castle ? '#c9b37c' : '#ddd2bd', door = '#cc2f37', red = '#d7363c';
    const ring = lm.outlines[0];
    const H = Math.min(13, Math.max(9, lm.H && lm.H < 20 ? lm.H : 11));
    B.building({ outer: ring, holes: [] }, 0, H, brick, stone('#3c4558'), castle ? '#c9b37c' : '#8c4a3e');
    // the street front: the long wall whose outward side is closest to a real street
    const near = (x, z) => Math.min(...map.edges.filter((e) => !e.minor).map((e) => {
      let best = Infinity;
      for (let i = 1; i < e.pts.length; i++) {
        const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], dx = bx - ax, dz = bz - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t) - e.w / 2);
      }
      return best;
    }));
    const edges = outerEdges(ring, 6);
    const f = edges.map((e) => ({ e, d: near(e.x + e.nx * 4, e.z + e.nz * 4) })).sort((a, b) => a.d - b.d)[0]?.e;
    if (f) {
      const F = { x: f.x, z: f.z, nx: f.nx, nz: f.nz, tx: f.tx, tz: f.tz };
      const W = f.half * 2;
      lm.front = { ...F, w: W, h: H }; // Fire Dispatch: spawn point, refill bay and dispatch lights
      faceBox(B, F, 0, H - 0.5, 0.25, W + 0.6, 1.0, 0.8, trim); // cornice
      if (castle) for (let t = -W / 2 + 0.5; t <= W / 2 - 0.4; t += 1.5) faceBox(B, F, t, H + 0.45, 0.25, 0.8, 0.9, 0.8, brick); // battlements
      faceBox(B, F, 0, 5.1, 0.12, W, 0.5, 0.4, trim); // stone belt course over the doors
      const bays = Math.max(1, Math.min(3, Math.floor((W - 2) / 5.2)));
      const pitch = Math.min(5.6, (W - 2) / bays);
      for (let i = 0; i < bays; i++) {
        const t = (i - (bays - 1) / 2) * pitch;
        faceBox(B, F, t, 2.25, 0.04, 4.4, 4.5, 0.12, '#2c2a33', { cast: false }); // frame
        faceBox(B, F, t, 2.2, 0.1, 4.0, 4.3, 0.1, door, { cast: false });
        for (let y = 0.7; y < 4.3; y += 0.72) faceBox(B, F, t, y, 0.16, 3.9, 0.06, 0.04, '#f0e4e0', { cast: false }); // door panels
        faceBox(B, F, t, 3.5, 0.17, 3.2, 0.5, 0.03, '#9fc2d8', { cast: false }); // glazed panel row
      }
      // company lettering on a white band + the Maltese cross
      const label = (lm.name ?? 'CFD').replace(/\s+/g, ' ');
      const cell = Math.min(0.15, (W - 1.6) / (label.length * 5)), glyphW = 5 * cell; // shrink to fit narrow fronts
      faceBox(B, F, 0, 6.15, 0.18, Math.min(W - 0.2, label.length * glyphW + 1.2), 1.2, 0.08, '#f4efe4', { cast: false });
      const right = [f.nz, -f.nx]; // viewer's right facing the front
      [...label].forEach((ch, i) => {
        const off = (i - (label.length - 1) / 2) * glyphW;
        glyph(B, ch, f.x + f.nx * 0.24 + right[0] * off, 6.15, f.z + f.nz * 0.24 + right[1] * off, f.nx, f.nz, cell, red, { cast: false });
      });
      // the Maltese cross sits between the lettering band and the cornice, shrinking to fit short fronts
      const cr = Math.min(1.0, (H - 1.05 - 6.85) / 2), cy = 6.85 + cr;
      const ex = f.x + f.nx * 0.2, ez = f.z + f.nz * 0.2;
      B.geometry(GEO.cyl16, place(ex, cy, ez, cr, 0.1, cr, Math.atan2(f.nx, f.nz), Math.PI / 2), '#f6f2ea', { cast: false });
      faceBox(B, F, 0, cy, 0.32, 1.5 * cr, 0.42 * cr, 0.06, red, { cast: false }); // two broad bars
      faceBox(B, F, 0, cy, 0.32, 0.42 * cr, 1.5 * cr, 0.06, red, { cast: false });
      // apron + a red engine nosed out of the first bay towards the street
      const ax = f.x + f.nx * 3.5, az = f.z + f.nz * 3.5;
      B.obox(ax, SLAB_H + 0.012, az, 6, 0.02, W - 1, Math.atan2(f.tx, f.tz), '#d8d4cc', { cast: false, offset: -2 });
      // the engine noses out of the first bay — only where the apron really is sidewalk (never in the street)
      const t0 = bays > 1 ? -((bays - 1) / 2) * pitch : 0;
      for (const out of [3.4, 2.4, 1.4]) {
        const tx = f.x + f.tx * t0 + f.nx * out, tz = f.z + f.tz * t0 + f.nz * out;
        const nose = [tx + f.nx * 4.8, tz + f.nz * 4.8];
        if (ctx.surface.heightAt(nose[0], nose[1]) < SLAB_H - 0.01) continue;
        fireEngine(B, tx, SLAB_H, tz, f.nx, f.nz);
        world.addPolygon(rectRing(tx, tz, 2.6, 9.6, Math.atan2(f.nx, f.nz)));
        break;
      }
    }
    occlude(occluders, [ring], H);
  },

  // Navy Pier's Centennial Wheel: two white A-frame legs carry the axle; the rim, spokes and 42
  // gondolas turn slowly (animated), gondolas hanging level.
  wheel(ctx, lm) {
    const { B, world } = ctx;
    const white = '#f3f5f9';
    const R = 27, HUB = 31, gy = groundAt(lm.x, lm.z);
    // boarding platform + A-frame legs either side of the wheel plane (axle runs east–west)
    B.box(lm.x - 6, SLAB_H, lm.z - 9, lm.x + 6, SLAB_H + 1.2, lm.z + 9, '#d9dde6');
    for (const sx of [-3.2, 3.2]) {
      for (const sz of [-15, 15]) B.beam(lm.x + sx * 2.2, SLAB_H, lm.z + sz, lm.x + sx, HUB, lm.z, 1.3, white);
      B.beam(lm.x + sx * 1.7, 12, lm.z - 9.6, lm.x + sx * 1.7, 12, lm.z + 9.6, 0.8, white); // cross brace
      for (const sz of [-15, 15]) world.addCircle(lm.x + sx * 2.2, lm.z + sz, 1.0);
    }
    world.addBox(lm.x - 6, lm.z - 9, lm.x + 6, lm.z + 9);
    const group = new THREE.Group();
    group.position.set(lm.x, gy + HUB, lm.z);
    const mat = toon(white);
    const rotor = new THREE.Group();
    for (const sx of [-1.6, 1.6]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.45, 6, 72).rotateY(Math.PI / 2).translate(sx, 0, 0), mat);
      rotor.add(rim);
    }
    const spokes = [];
    for (let i = 0; i < 21; i++) {
      const a = (i / 21) * Math.PI * 2;
      for (const sx of [-1.6, 1.6]) {
        const g = new THREE.CylinderGeometry(0.12, 0.12, R, 4).translate(0, R / 2, 0).rotateX(a).translate(sx * 0.4, 0, 0);
        spokes.push(g);
      }
    }
    const hub = new THREE.CylinderGeometry(1.4, 1.4, 4.2, 12).rotateZ(Math.PI / 2);
    const merged = mergeGeos([...spokes, hub]);
    rotor.add(new THREE.Mesh(merged, mat));
    group.add(rotor);
    // gondolas: instanced, re-placed each frame so they hang level as the wheel turns
    const N = 42;
    const cabin = mergeGeos([
      new THREE.BoxGeometry(2.2, 2.0, 2.6).translate(0, -1.4, 0),
      new THREE.BoxGeometry(2.4, 0.3, 2.8).translate(0, -0.25, 0),
      new THREE.BoxGeometry(0.2, 0.6, 0.2).translate(0, 0.1, 0),
    ]);
    const gond = new THREE.InstancedMesh(cabin, toon('#8cc3e3'), N);
    gond.frustumCulled = false;
    group.add(gond);
    for (const m of group.children) { m.castShadow = true; }
    const M = new THREE.Matrix4();
    let angle = 0;
    const update = (dt) => {
      angle += dt * 0.07; // one turn every ~90 s
      rotor.rotation.x = angle;
      for (let i = 0; i < N; i++) {
        const a = angle + (i / N) * Math.PI * 2;
        M.makeTranslation(0, Math.cos(a) * (R + 0.4), Math.sin(a) * (R + 0.4));
        gond.setMatrixAt(i, M);
      }
      gond.instanceMatrix.needsUpdate = true;
    };
    update(0);
    (ctx.dynamic ??= []).push(group);
    (ctx.animated ??= []).push({ update });
  },
};

/** A CFD engine parked at (x, y, z), nose pointing along (nx, nz): red body, white band, chrome, ladder. */
function fireEngine(B, x, y, z, nx, nz) {
  const rot = Math.atan2(nx, nz), rx = nz, rz = -nx;
  const at = (a, l, h) => [x + nx * a + rx * l, y + h, z + nz * a + rz * l];
  const box = (a, l, h, sx, sy, sz, c, o) => { const [px, py, pz] = at(a, l, h); B.obox(px, py, pz, sx, sy, sz, rot, c, o); };
  box(3.3, 0, 1.75, 2.45, 2.3, 2.2, '#d7363c'); // cab
  box(4.45, 0, 2.15, 2.3, 0.9, 0.06, '#9fc2d8', { cast: false }); // windscreen
  box(-1.0, 0, 1.6, 2.45, 2.0, 6.4, '#d7363c'); // body
  box(-1.0, 0, 1.25, 2.5, 0.25, 9.3, '#f4f1ea', { cast: false }); // white band
  box(4.45, 0, 0.8, 2.3, 0.5, 0.2, '#c9ccd6'); // chrome bumper
  box(-1.4, 0, 3.0, 1.2, 0.18, 7.6, '#c9ccd6'); // ladder rails
  for (let a = -4.8; a <= 2.2; a += 0.6) box(a, 0, 3.12, 1.2, 0.08, 0.1, '#c9ccd6', { cast: false });
  box(3.3, 0, 3.0, 1.2, 0.2, 0.4, '#e83a3a', { glow: true, cast: false }); // light bar
  for (const a of [3.2, -0.8, -2.6]) for (const l of [-1.1, 1.1]) {
    const [px, py, pz] = at(a, l, 0.55);
    B.geometry(GEO.cyl8, place(px, py, pz, 0.55, 0.4, 0.55, rot + Math.PI / 2, 0, Math.PI / 2), '#2a2c36');
  }
}

function mergeGeos(list) {
  const geos = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3);
  let o = 0;
  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    pos.set(g.attributes.position.array, o * 3);
    nrm.set(g.attributes.normal.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return out;
}

export function buildLandmarks(ctx) {
  for (const lm of ctx.map.landmarks ?? []) (BUILDERS[lm.kind] ?? CAMPUS_BUILDERS[lm.kind] ?? SOUTH_LOOP_BUILDERS[lm.kind] ?? RIVER_NORTH_BUILDERS[lm.kind])?.(ctx, lm);
}

