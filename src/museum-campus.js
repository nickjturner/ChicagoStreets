// museum-campus.js — the Museum Campus, moved up to just south of Balbo Dr (scripts/fetch-chicago.js makes
// the land out of the south end of Monroe Harbor; each museum keeps its real east–west position):
//   • the Field Museum: long white-marble Greek-revival hall, Ionic porticoes north and south up grand steps
//     with a tall blue dinosaur banner either side of each, the skylit central hall rising above the wings
//   • the Shedd Aquarium, north-east of it on its own peninsula: Greek-cross plan round an octagonal hall under a
//     stepped pyramidal roof and lantern, a Doric portico facing west onto the forecourt it shares with the Field
//     Museum's north steps, and the curved glass Oceanarium on the lake side
//   • the Adler Planetarium: twelve-sided rosy-granite drum with corner piers under a dark copper dome, the
//     glass Sky Pavilion wrapped round its lake side
//   • Northerly Island: lakefront path loop, a sandy beach on the open-lake side, and the summer amphitheater
//     (white tent-peak roof over the stage, a fan of seating and a lawn)
//   • Soldier Field, south of the Field Museum: the neoclassical stone base east and west with the Doric
//     colonnade on top and the glass-and-steel stands rising behind it (the taller west one cantilevered out
//     over its colonnade), the seating bowl, the field with its yard lines and goalposts, a paved apron round
//     it — and the grounds tying the campus together: the shared
//     forecourt (terraces, parterres, a round garden, allées), the tree-lined lakefront trail from Grant Park
//     round the Shedd and out to the Adler with its branch down the harbour past the stadium, the promenade
//     from the Field Museum's south steps, and the walks between
// All static geometry through the shared builder — no lights, no new materials, a handful of colour buckets.
import * as THREE from 'three';
import { GEO, place } from './builder.js';
import { PALETTE } from './materials.js';
import { SLAB_H } from './mapData.js';
import { Polyline } from './path.js';
import { beachDepthNear } from './beaches.js';
import { openingOn, STONE, ROUND, DOOR } from './churches.js';
import { brachiosaurus, brachioFeet } from './brachiosaurus.js';

const MARBLE = '#f1ece2', MARBLE_SH = '#ddd6ca', MARBLE_DK = '#c9c1b4', ROOF = '#b9b3c4', SKY = '#c7dbe8', GLASS = '#9fc8dc';
const GRANITE = '#c79c9a', GRANITE_DK = '#a77e80', COPPER = '#5f8f84', STEP = '#e3ddd2';

// local shapes: triangular prism (pediments: apex up at y 1, base at y −0.5, half-base 0.866 in x, 1 deep in z),
// 12-sided drum, frustum roofs
const TRI = new THREE.CylinderGeometry(1, 1, 1, 3).rotateX(-Math.PI / 2);
const CYL12 = new THREE.CylinderGeometry(1, 1, 1, 12);
const FRUSTUM8 = new THREE.CylinderGeometry(0.42, 1, 1, 8);
const COL = GEO.cyl8;

/** A row of columns between (x0, z0) and (x1, z1) (n of them), standing y0 → y1. */
function colonnade(B, x0, z0, x1, z1, n, y0, y1, r, color) {
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1), x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
    B.geometry(COL, place(x, (y0 + y1) / 2, z, r, y1 - y0, r), MARBLE);
    B.box(x - r * 1.35, y1 - 0.5, z - r * 1.35, x + r * 1.35, y1, z + r * 1.35, MARBLE_SH, { cast: false }); // capital
  }
}

/** A pediment: base width w at height yb, rising h, d deep, centred on (x, z) (rotY π/2 for an east/west front). */
function pediment(B, x, yb, z, w, h, d, rotY, color) {
  B.geometry(TRI, place(x, yb + h / 3, z, w / 1.732, h / 1.5, d, rotY), color);
}

/** Grand steps: `n` treads down from y0 to ground, facing (nx, nz) from the line centred at (x, z) of width w. */
function steps(B, x, z, nx, nz, w, y0, n, tread) {
  const rot = Math.atan2(nx, nz);
  for (let k = 0; k < n; k++) {
    const h = y0 * (1 - k / n), d = tread * (k + 0.5);
    B.obox(x + nx * d, h / 2, z + nz * d, w, h, tread * 1.02, rot, STEP, { cast: false });
  }
}

/** A portico: columns, entablature and a pediment, on the facade line z = zf facing nz (±1), centred on x. */
function portico(B, x, zf, nz, w, depth, y0, colH, nCols) {
  const zc = zf + nz * depth;
  colonnade(B, x - w / 2 + 1.5, zc - nz * 1.2, x + w / 2 - 1.5, zc - nz * 1.2, nCols, y0, y0 + colH, 0.85, MARBLE);
  const yE = y0 + colH;
  B.box(x - w / 2, yE, Math.min(zf, zc) - 0.4, x + w / 2, yE + 2.4, Math.max(zf, zc) + 0.4, MARBLE); // entablature
  B.box(x - w / 2 - 0.4, yE + 2.4, Math.min(zf, zc) - 0.8, x + w / 2 + 0.4, yE + 2.9, Math.max(zf, zc) + 0.8, MARBLE_SH, { cast: false }); // cornice
  pediment(B, x, yE + 2.9, (zf + zc) / 2, w + 0.6, 4.8, Math.abs(zc - zf) + 1.2, 0, MARBLE);
  B.box(x - w / 2, y0 - 0.2, Math.min(zf, zc), x + w / 2, y0, Math.max(zf, zc), MARBLE_SH, { cast: false }); // portico floor
}

// The Field Museum's banners: blue cloth, white bones, the far legs in pale blue behind the near ones
const BANNER = '#2443c0', BANNER_INK = '#f6f5f2', BANNER_FAR = '#9fb0ee', IRON = '#3b3a44';

/**
 * A tall blue banner hung off the wall z = zf (facing nz = ±1) on a rod and two brackets, centred on x, from y0 up
 * to y1, w wide, like an exhibition banner: a T. rex skeleton rearing up the cloth in white (the old upright museum
 * pose, tail on the ground), the exhibition's title in two bars under it. It faces right, or left if `flip`.
 */
function museumBanner(B, x, zf, nz, y0, y1, w, flip) {
  const zb = zf + nz * 0.8, zl = zf + nz * 0.85; // the cloth's face; the picture just proud of it
  B.box(x - w / 2, y0, zf + nz * 0.74, x + w / 2, y1, zb, BANNER, { cast: false });
  B.box(x - w / 2 - 0.25, y1, zf + nz * 0.7, x + w / 2 + 0.25, y1 + 0.16, zf + nz * 0.9, IRON, { cast: false }); // the rod
  B.box(x - w / 2 - 0.1, y0 - 0.14, zf + nz * 0.72, x + w / 2 + 0.1, y0, zf + nz * 0.84, IRON, { cast: false }); // its weight bar
  for (const s of [-1, 1]) {
    const xb = x + s * (w / 2 + 0.1);
    B.box(xb - 0.07, y1 + 0.02, zf, xb + 0.07, y1 + 0.14, zf + nz * 0.8, IRON, { cast: false }); // a bracket off the wall
  }
  // drawn in banner widths: u rightward from the left edge, v down from the top, as you face the wall (rightward is
  // along x · nz); dz lifts a patch off the cloth (the skull's openings sit on the bone, the far legs under it)
  const at = ([u, v], dz) => [x + nz * ((flip ? 1 - u : u) - 0.5) * w, y1 - v * w, zl + nz * dz];
  const patch = (pts, color = BANNER_INK, dz = 0) => {
    const P = pts.map((p) => at(p, dz));
    B.face(P[0], P[1], P[2], P[3] ?? P[2], [0, 0, nz], color);
  };
  const seg = (a, b, ta, tb, color, dz) => { // a bone from a to b, ta thick at a and tb at b
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), nu = -(b[1] - a[1]) / L / 2, nv = (b[0] - a[0]) / L / 2;
    patch([[a[0] + nu * ta, a[1] + nv * ta], [b[0] + nu * tb, b[1] + nv * tb], [b[0] - nu * tb, b[1] - nv * tb], [a[0] - nu * ta, a[1] - nv * ta]], color, dz);
  };
  const limb = (pts, t, color = BANNER_INK, dz = 0) => { // bones end to end, a knob at each joint
    for (let i = 0; i + 1 < pts.length; i++) seg(pts[i], pts[i + 1], t[i], t[i + 1] ?? t[i], color, dz);
    for (let i = 1; i + 1 < pts.length; i++) {
      const [u, v] = pts[i], r = t[i] * 0.7;
      patch([[u - r, v], [u, v - r], [u + r, v], [u, v + r]], color, dz);
    }
  };
  // a backbone along the polyline pts: n vertebrae with gaps between, t0 thick at the start tapering to t1
  const spine = (pts, n, t0, t1) => {
    const lens = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1])), total = lens.reduce((a, b) => a + b, 0);
    const along = (s) => {
      for (let i = 0; i < lens.length; i++) {
        if (s <= lens[i] || i === lens.length - 1) {
          const k = Math.min(1, s / lens[i]);
          return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k];
        }
        s -= lens[i];
      }
    };
    const step = total / n;
    for (let k = 0; k < n; k++) seg(along(k * step), along((k + 0.8) * step), t0 + (t1 - t0) * (k / n), t0 + (t1 - t0) * ((k + 0.8) / n));
    return along;
  };
  // the far legs, under the near ones
  limb([[0.24, 1.27], [0.38, 1.56], [0.28, 1.88], [0.33, 2.05], [0.47, 2.08]], [0.07, 0.06, 0.045, 0.03], BANNER_FAR, -0.015);
  // the skull: cranium and snout, the lower jaw, teeth between, the openings in blue
  patch([[0.54, 0.22], [0.96, 0.31], [0.96, 0.39], [0.54, 0.41]]);
  patch([[0.56, 0.44], [0.94, 0.42], [0.92, 0.46], [0.6, 0.52]]);
  for (let u = 0.64; u < 0.94; u += 0.065) patch([[u - 0.013, 0.39], [u + 0.013, 0.39], [u, 0.432]]);
  patch([[0.62, 0.26], [0.675, 0.27], [0.675, 0.325], [0.62, 0.32]], BANNER, 0.02); // the eye socket
  patch([[0.71, 0.29], [0.84, 0.315], [0.83, 0.36], [0.71, 0.365]], BANNER, 0.02); // the opening in front of it
  patch([[0.64, 0.46], [0.72, 0.45], [0.705, 0.475], [0.65, 0.485]], BANNER, 0.02); // the jaw's
  // the S of the neck, the back leaning down to the hips, spines up off it, ribs hanging under it
  spine([[0.57, 0.39], [0.51, 0.47], [0.5, 0.57], [0.55, 0.66], [0.6, 0.72]], 6, 0.07, 0.085);
  const back = spine([[0.6, 0.74], [0.47, 0.92], [0.34, 1.08], [0.24, 1.22]], 8, 0.09, 0.08);
  for (let k = 0; k < 6; k++) {
    const [u, v] = back(0.06 + k * 0.08);
    seg([u, v], [u - 0.056, v - 0.042], 0.03, 0.02); // a neural spine
    const len = [0.26, 0.3, 0.3, 0.27, 0.22, 0.16][k], m = [u + 0.024 + 0.59 * len * 0.55, v + 0.018 + 0.8 * len * 0.55];
    limb([[u + 0.024, v + 0.018], m, [m[0] + 0.2 * len * 0.45, m[1] + 0.98 * len * 0.45]], [0.032, 0.03, 0.022]); // a rib
  }
  // the little arms, out in front of the ribs
  limb([[0.62, 0.74], [0.74, 0.8], [0.79, 0.75]], [0.035, 0.032, 0.025]);
  seg([0.79, 0.75], [0.82, 0.73], 0.02, 0.012);
  seg([0.79, 0.75], [0.825, 0.765], 0.02, 0.012);
  // the hips: the blade along the backbone, the pubis forward with its boot, the ischium back
  seg([0.32, 1.1], [0.18, 1.3], 0.12, 0.1);
  limb([[0.26, 1.24], [0.42, 1.4], [0.49, 1.41]], [0.045, 0.05, 0.04]);
  seg([0.24, 1.27], [0.18, 1.42], 0.045, 0.03);
  // the tail, down to the ground and round under the feet
  spine([[0.24, 1.24], [0.15, 1.42], [0.09, 1.64], [0.08, 1.86], [0.12, 2.01], [0.21, 2.09], [0.3, 2.11]], 16, 0.075, 0.022);
  // the near leg: thigh, shin, foot, toes
  limb([[0.26, 1.25], [0.47, 1.52], [0.38, 1.86], [0.46, 2.05], [0.62, 2.08]], [0.085, 0.07, 0.055, 0.035]);
  seg([0.45, 2.05], [0.38, 2.085], 0.03, 0.02);
  // the exhibition's title
  patch([[0.18, 2.2], [0.82, 2.2], [0.82, 2.265], [0.18, 2.265]]);
  patch([[0.3, 2.3], [0.7, 2.3], [0.7, 2.33], [0.3, 2.33]]);
}

/** A walled block of coursed stone (the facade shader's grain and bed joints) from (x0, y0, z0) to (x1, y1, z1). */
function stoneBox(B, x0, y0, z0, x1, y1, z1, color, roof = color) {
  B.building({ outer: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], holes: [] }, y0, y1, color, { style: STONE, color: '#3a3f4c' }, roof);
}
/** Painted openings of `kind` on the wall z = zf (looking along nz), at each x, w wide, y0..y1. */
function openingsZ(B, xs, zf, nz, w, y0, y1, kind, color) {
  for (const x of xs) openingOn(B, [x - w / 2, zf], [x + w / 2, zf], [0, nz], y0, y1, kind, color);
}
/** …and on the wall x = xf (looking along nx), at each z. */
function openingsX(B, zs, xf, nx, w, y0, y1, kind, color) {
  for (const z of zs) openingOn(B, [xf, z - w / 2], [xf, z + w / 2], [nx, 0], y0, y1, kind, color);
}
/** Pilaster strips along a long facade z = zf from x0 to x1 (every `gap` m), y0 → y1, standing out 0.6 m; none
 *  where `skip(x)` says so. */
function pilasters(B, x0, x1, zf, nz, y0, y1, gap, color, skip = null) {
  for (let x = x0 + gap / 2; x < x1; x += gap) if (!skip?.(x)) B.box(x - 0.7, y0, Math.min(zf, zf + nz * 0.6), x + 0.7, y1, Math.max(zf, zf + nz * 0.6), color, { cast: false });
}

/** A rounded-square ring (a squircle) round (cx, cz): n points, the same parameter on every ring, so two rings of
 *  different sizes pair up vertex for vertex (stadium tiers). */
function squircle(cx, cz, hx, hz, n = 48) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const t = (k / n) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    out.push([cx + hx * Math.sign(c) * Math.abs(c) ** 0.5, cz + hz * Math.sign(s) * Math.abs(s) ** 0.5]);
  }
  return out;
}

/** Faces joining ring A at height yA to ring B at yB (closed): 'up' = a rake / roof, 'in' / 'out' = a wall facing
 *  the centre (cx, cz) or away from it. */
function band(B, A, R, yA, yB, color, facing, cx, cz, opts = {}) {
  for (let k = 0; k < A.length; k++) {
    const j = (k + 1) % A.length;
    const p0 = [A[k][0], yA, A[k][1]], p1 = [A[j][0], yA, A[j][1]], p2 = [R[j][0], yB, R[j][1]], p3 = [R[k][0], yB, R[k][1]];
    const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2], vx = p3[0] - p0[0], vy = p3[1] - p0[1], vz = p3[2] - p0[2];
    let n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const L = Math.hypot(...n) || 1;
    n = n.map((v) => v / L);
    const ox = (p0[0] + p2[0]) / 2 - cx, oz = (p0[2] + p2[2]) / 2 - cz;
    const flip = facing === 'up' ? n[1] < 0 : (n[0] * ox + n[2] * oz > 0) !== (facing === 'out');
    if (flip) n = n.map((v) => -v);
    B.face(p0, p1, p2, p3, n, color, opts);
  }
}

/** Northerly Island's pavilion stage (park-events.js puts the summer band on it): deck front edge faces +x. */
export const pavilionStage = (lm) => ({ x: 1532, z: lm.z - 70, deck: 1.6 });

/** An axis-aligned rectangle as a ring [[x, z]…]. */
const rect = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

export const CAMPUS_BUILDERS = {
  // The Field Museum (x 656–896, z 1430–1567): north front up the steps toward Balbo.
  field({ B, world, occluders, keepClear }, lm) {
    const cx = lm.x, cz = lm.z, HW = 120, HD = 68.5, x0 = cx - HW, x1 = cx + HW, z0 = cz - HD, z1 = cz + HD;
    const POD = 3.2, H = 19, MID = 24, PORT_W = 62; // (PORT_W: the porticoes' width)
    B.box(x0 - 2, 0, z0 - 2, x1 + 2, POD, z1 + 2, MARBLE_DK); // the podium
    // wings and the central pavilion; the long galleries between sit a touch lower and further back
    for (const [a, b, h, inset] of [[x0, x0 + 58, H, 0], [x1 - 58, x1, H, 0], [x0 + 58, cx - 46, H - 2, 5], [cx + 46, x1 - 58, H - 2, 5], [cx - 46, cx + 46, MID, 0]]) {
      stoneBox(B, a, POD, z0 + inset, b, POD + h, z1 - inset, MARBLE, ROOF);
      B.box(a - 0.6, POD + h - 1.2, z0 + inset - 0.6, b + 0.6, POD + h, z1 - inset + 0.6, MARBLE_SH, { cast: false }); // cornice
      B.box(a + 1, POD + h, z0 + inset + 1, b - 1, POD + h + 0.8, z1 - inset - 1, ROOF, { cast: false }); // roof
      for (const [zf, nz] of [[z0 + inset, -1], [z1 - inset, 1]]) {
        pilasters(B, a, b, zf, nz, POD + 1.5, POD + h - 1.5, 7, MARBLE_SH, (x) => Math.abs(x - cx) < PORT_W / 2 + 0.7); // (none behind the porticoes: they ran through the doors)
        // tall round-headed windows between the pilasters (not behind the porticoes)
        const xs = [];
        for (let x = a + 7; x < b - 3.4; x += 7) if (Math.abs(x - cx) > 33) xs.push(x);
        openingsZ(B, xs, zf, nz, 2.2, POD + 3.5, POD + h - 3.2, ROUND, MARBLE);
      }
    }
    // the skylit central hall (Stanley Field Hall) above the pavilion, and its attic
    B.box(cx - 34, POD + MID, z0 + 22, cx + 34, POD + MID + 5, z1 - 22, MARBLE_SH);
    B.box(cx - 30, POD + MID + 5, z0 + 26, cx + 30, POD + MID + 6.5, z1 - 26, SKY, { cast: false });
    // porticoes north (the front) and south, up grand steps
    for (const [zf, nz] of [[z0, -1], [z1, 1]]) {
      portico(B, cx, zf, nz, PORT_W, 8, POD, 15, 8);
      // a pilaster on the wall behind each column, floor to entablature (they fall between the three doors)
      for (let i = 0; i < 8; i++) { const x = cx - PORT_W / 2 + 1.5 + (i * (PORT_W - 3)) / 7; B.box(x - 0.7, POD, Math.min(zf, zf + nz * 0.6), x + 0.7, POD + 15, Math.max(zf, zf + nz * 0.6), MARBLE_SH, { cast: false }); }
      steps(B, cx, zf + nz * 8, 0, nz, 70, POD, 6, 2.2);
      // the big blue banners on the pavilion wall either side of the portico, clear of its end columns
      for (const s of [-1, 1]) museumBanner(B, cx + s * 37.5, zf, nz, POD + 2.4, POD + 14.2, 4.8, s * nz > 0); // (facing the door)
      openingsZ(B, [cx - 7, cx, cx + 7], zf, nz, 3.0, POD, POD + 7.5, DOOR, MARBLE); // the bronze doors behind the columns
    }
    // the corner pavilions' porches on the end walls: bronze doors in a stone surround
    for (const [xf, nx] of [[x0, -1], [x1, 1]]) {
      B.box(Math.min(xf, xf + nx * 0.8), POD, cz - 8, Math.max(xf, xf + nx * 0.8), POD + 10, cz + 8, MARBLE_SH);
      openingsX(B, [cz - 3.6, cz + 3.6], xf + nx * 0.8, nx, 3.0, POD, POD + 7.5, DOOR, MARBLE_SH);
    }
    world.addBox(x0 - 2, z0 - 2, x1 + 2, z1 + 2);
    world.addBox(cx - 35, z0 - 22, cx + 35, z0); // the steps up the front
    world.addBox(cx - 35, z1, cx + 35, z1 + 22);
    occluders.push({ minX: x0 - 2, maxX: x1 + 2, minY: 0, maxY: POD + MID + 6.5, minZ: z0 - 10, maxZ: z1 + 10 });
    keepClear.push({ x0: x0 - 8, x1: x1 + 8, z0: z0 - 28, z1: z1 + 28 });
    lm.footprint = [rect(x0, z0, x1, z1)]; // (its walls, for a 5-alarm fire: fire.js)
    lm.footH = POD + H;
  },

  // The Shedd Aquarium (x 941–1120, lm.z ± 52): Greek cross round the octagon, portico west onto the forecourt it
  // shares with the Field Museum's north steps, the Oceanarium east on the round end of its peninsula.
  shedd({ B, world, occluders, keepClear }, lm) {
    const ox = 1012, oz = lm.z, POD = 2.2, H = 15, N0 = oz - 50, N1 = oz + 50;
    B.box(962 - 2, 0, N0, 1080, POD, N1, MARBLE_DK);
    // the four arms
    for (const [a0, a1, b0, b1] of [[962, 1062, oz - 15, oz + 15], [ox - 15, ox + 15, N0, N1]]) {
      stoneBox(B, a0, POD, b0, a1, POD + H, b1, MARBLE, ROOF);
      B.box(a0 - 0.6, POD + H - 1, b0 - 0.6, a1 + 0.6, POD + H, b1 + 0.6, MARBLE_SH, { cast: false });
      B.box(a0 + 1, POD + H, b0 + 1, a1 - 1, POD + H + 0.7, b1 - 1, ROOF, { cast: false });
    }
    // the corner pavilions filling the cross's crooks (lower)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) stoneBox(B, Math.min(ox + sx * 15, ox + sx * 40), POD, Math.min(oz + sz * 15, oz + sz * 40), Math.max(ox + sx * 15, ox + sx * 40), POD + H - 4, Math.max(oz + sz * 15, oz + sz * 40), MARBLE_SH, ROOF);
    // windows: three tall ones in each of the north and south arms' end walls, pairs in the pavilions' west walls;
    // the bronze doors under the portico
    openingsZ(B, [ox - 7, ox, ox + 7], N0, -1, 2.2, POD + 3, POD + H - 3, ROUND, MARBLE);
    openingsZ(B, [ox - 7, ox, ox + 7], N1, 1, 2.2, POD + 3, POD + H - 3, ROUND, MARBLE);
    for (const sz of [-1, 1]) openingsX(B, [oz + sz * 22, oz + sz * 33], ox - 40, -1, 2.0, POD + 2.5, POD + H - 6.5, ROUND, MARBLE_SH);
    openingsX(B, [oz - 6, oz, oz + 6], 962, -1, 2.6, POD, POD + 7.5, DOOR, MARBLE);
    // the octagonal central hall, its stepped pyramidal roof and the lantern
    B.geometry(GEO.cyl8, place(ox, POD + H + 3, oz, 21, 6, 21, Math.PI / 8), MARBLE);
    B.geometry(FRUSTUM8, place(ox, POD + H + 6 + 4, oz, 20, 8, 20, Math.PI / 8), '#cfc8bd');
    B.geometry(GEO.cyl8, place(ox, POD + H + 14 + 1.8, oz, 6.5, 3.6, 6.5, Math.PI / 8), MARBLE);
    B.geometry(FRUSTUM8, place(ox, POD + H + 17.6 + 1.6, oz, 6.8, 3.2, 6.8, Math.PI / 8), '#cfc8bd');
    // the Doric portico facing west (onto the forecourt) and its steps
    colonnade(B, 955, oz - 12, 955, oz + 12, 6, POD, POD + 11, 0.95, MARBLE);
    B.box(951, POD + 11, oz - 15, 962, POD + 13.4, oz + 15, MARBLE);
    pediment(B, 956.5, POD + 13.4, oz, 30.5, 4.4, 12, Math.PI / 2, MARBLE);
    steps(B, 951, oz, -1, 0, 32, POD, 5, 2);
    // the Oceanarium: a curved glass wall on the lake side under a flat white roof
    const arc = [];
    for (let k = 0; k <= 14; k++) { const a = -Math.PI / 2 + (k / 14) * Math.PI; arc.push(1062 + Math.cos(a) * 58, oz + Math.sin(a) * 50); }
    B.sweep(arc, false, 0, 30, POD, POD + 12, GLASS, { cast: false }); // (the arc runs anticlockwise: +l is inward)
    for (let k = 0; k <= 14; k += 2) { const a = -Math.PI / 2 + (k / 14) * Math.PI; B.box(1062 + Math.cos(a) * 58 - 0.5, POD, oz + Math.sin(a) * 50 - 0.5, 1062 + Math.cos(a) * 58 + 0.5, POD + 12, oz + Math.sin(a) * 50 + 0.5, '#f4f4f6', { cast: false }); }
    B.sweep(arc, false, -1, 31, POD + 12, POD + 13.2, '#f4f4f6');
    B.box(1040, 0, oz - 52, 1064, POD + 12, oz + 52, MARBLE_SH); // where the glass meets the old building
    world.addBox(941, oz - 16, 1062, oz + 16); // (the portico and its steps)
    world.addBox(ox - 41, N0 - 1, ox + 41, N1 + 1);
    world.addCircle(1072, oz, 48);
    occluders.push({ minX: 950, maxX: 1121, minY: 0, maxY: POD + H + 21, minZ: N0 - 2, maxZ: N1 + 2 });
    // (hugging the building, so the lakefront trail's trees can line its peninsula)
    keepClear.push({ x0: 936, x1: 1066, z0: oz - 56, z1: oz + 56 }, { x: 1062, z: oz, r: 64 });
    // its walls, for a 5-alarm fire (fire.js): the cross with its filled crooks, the west arm, the north and
    // south arms, and the Oceanarium's glass half-round on the lake side
    const ocean = [];
    for (let k = 0; k <= 14; k++) { const a = Math.PI / 2 - (k / 14) * Math.PI; ocean.push([1062 + Math.cos(a) * 58, oz + Math.sin(a) * 50]); }
    lm.footprint = [rect(ox - 40, oz - 40, 1062, oz + 40), rect(962, oz - 15, ox - 40, oz + 15), rect(ox - 15, N0, ox + 15, oz - 40), rect(ox - 15, oz + 40, ox + 15, N1), ocean];
    lm.footH = POD + H;
  },

  // The Adler Planetarium (x 1591–1666, z 1430–1534): twelve-sided drum, copper dome, glass Sky Pavilion.
  adler({ B, world, occluders, keepClear }, lm) {
    const cx = 1612, cz = lm.z, R = 24, H = 13;
    B.geometry(CYL12, place(cx, 0.8, cz, R + 4, 1.6, R + 4, Math.PI / 12), STEP); // the terrace
    const ring12 = Array.from({ length: 12 }, (_, k) => [cx + Math.cos((k / 12) * Math.PI * 2) * R, cz + Math.sin((k / 12) * Math.PI * 2) * R]);
    B.building({ outer: ring12, holes: [] }, 1.6, 1.6 + H, GRANITE, { style: STONE, color: '#3a3f4c' }, GRANITE_DK);
    // a bronze zodiac plaque high on each face; the bronze doors on the west (causeway) faces
    for (let k = 0; k < 12; k++) {
      const a = ((k + 0.5) / 12) * Math.PI * 2, rr = R * Math.cos(Math.PI / 12) + 0.06, x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
      B.geometry(GEO.cyl16, place(x, 1.6 + H * 0.68, z, 1.5, 0.12, 1.5, Math.atan2(Math.cos(a), Math.sin(a)), Math.PI / 2), '#7a6440');
      if (Math.cos(a) < -0.8) {
        const [ax, az] = ring12[k], [bx, bz] = ring12[(k + 1) % 12], mx = (ax + bx) / 2, mz = (az + bz) / 2, L = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / L, tz = (bz - az) / L;
        openingOn(B, [mx - tx * 1.5, mz - tz * 1.5], [mx + tx * 1.5, mz + tz * 1.5], [Math.cos(a), Math.sin(a)], 1.6, 6.4, DOOR, GRANITE);
      }
    }
    for (let k = 0; k < 12; k++) { // corner piers, standing proud, a touch taller
      const a = (k / 12) * Math.PI * 2, x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R;
      B.obox(x, 1.6 + (H + 1.4) / 2, z, 2.2, H + 1.4, 2.2, -a, GRANITE_DK);
    }
    B.geometry(CYL12, place(cx, 1.6 + H + 0.6, cz, R + 0.6, 1.2, R + 0.6, Math.PI / 12), GRANITE_DK); // the cornice
    B.geometry(CYL12, place(cx, 1.6 + H + 1.2 + 1.6, cz, 15.5, 3.2, 15.5, Math.PI / 12), GRANITE); // the drum
    B.geometry(GEO.dome, place(cx, 1.6 + H + 4.4, cz, 14.5, 11, 14.5), COPPER);
    B.geometry(GEO.cyl8, place(cx, 1.6 + H + 15.6, cz, 1.4, 1.2, 1.4), COPPER);
    // the Sky Pavilion: a low glass crescent round the lake (east) side, a white rim on top
    const arc = [];
    for (let k = 0; k <= 16; k++) { const a = -Math.PI * 0.55 + (k / 16) * Math.PI * 1.1; arc.push(cx + Math.cos(a) * 46, cz + Math.sin(a) * 46); }
    B.sweep(arc, false, 0, 18, 0, 9, GLASS, { cast: false });
    B.sweep(arc, false, -0.6, 19, 9, 10, '#f4f4f6');
    // the entrance steps, west toward the causeway
    steps(B, cx - R - 4, cz, -1, 0, 18, 1.6, 3, 1.6);
    world.addCircle(cx, cz, R + 4);
    world.addCircle(cx + 18, cz, 30);
    occluders.push({ minX: cx - R - 4, maxX: cx + 47, minY: 0, maxY: 1.6 + H + 16, minZ: cz - 47, maxZ: cz + 47 });
    keepClear.push({ x: cx + 10, z: cz, r: 58 });
    lm.footprint = [Array.from({ length: 12 }, (_, k) => [cx + Math.cos((k / 12) * Math.PI * 2) * R, cz + Math.sin((k / 12) * Math.PI * 2) * R])]; // the drum, for a 5-alarm fire (fire.js)
    lm.footH = 1.6 + H;
  },

  // Northerly Island: the lakefront path loop and the summer amphitheater (its beach is beaches.js's).
  northerly({ B, world, occluders, keepClear, map, beaches }, lm) {
    const isle = largest((map.parkAreas ?? []).filter((p) => p.name === 'Northerly Island'));
    if (isle) {
      // the path: the shoreline pulled in ~13 m toward the island's middle, and in behind 12th Street Beach's wall
      // where the sand runs (the pull eased along the shore so the path bends round the beach, no kinks)
      const ring = [], src = isle.outer;
      for (let i = 0; i < src.length; i++) {
        const [ax, az] = src[i], [bx, bz] = src[(i + 1) % src.length], n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 6));
        for (let k = 0; k < n; k++) ring.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
      }
      const n = ring.length;
      let mx = 0, mz = 0;
      for (const [x, z] of ring) { mx += x; mz += z; }
      mx /= n; mz /= n;
      let pull = ring.map(([x, z]) => Math.max(13, beachDepthNear(beaches, x, z, 8) + 6));
      for (let pass = 0; pass < 4; pass++) pull = pull.map((v, i) => Math.max(v, (pull[(i - 1 + n) % n] + pull[(i + 1) % n]) / 2 - 1.5));
      const path = [];
      ring.forEach(([x, z], i) => { const d = Math.hypot(x - mx, z - mz) || 1, k = Math.max(0, d - pull[i]) / d; path.push(mx + (x - mx) * k, mz + (z - mz) * k); });
      B.sweep(path, true, -2.5, 2.5, 0.37, 0.37, PALETTE.path, { cast: false, sides: false }); // (just over the turf; the lakefront trail joins it)
    }
    // the amphitheater: stage on the west side facing east across a seating fan and a lawn
    const { x: sx, z: sz } = pavilionStage(lm);
    B.box(sx - 9, 0, sz - 16, sx + 7, 1.6, sz + 16, '#8f8aa0'); // the stage deck
    B.box(sx - 11, 0, sz - 18, sx - 8, 9, sz + 18, '#5d5870'); // the back wall
    for (const s of [-1, 1]) B.box(sx - 11, 0, sz + s * 18 - 1.5, sx + 8, 12, sz + s * 18 + 1.5, '#e9e6ef'); // the towers
    for (const [dz, h] of [[-11, 15], [0, 17], [11, 15]]) { // the white tent peaks over the stage
      B.geometry(GEO.cone6, place(sx - 1, 12 + (h - 12) / 2, sz + dz, 9.5, h - 12, 7.5), '#f6f5fa');
      B.geometry(GEO.cyl8, place(sx - 1, (h + 0.8) / 2, sz + dz, 0.25, h + 0.8, 0.25), '#d6d2e0');
    }
    for (let r = 0; r < 7; r++) { // the seating fan: concentric rising terraces
      const rad = 22 + r * 5, arc = [];
      for (let k = 0; k <= 10; k++) { const a = -Math.PI * 0.42 + (k / 10) * Math.PI * 0.84; arc.push(sx + Math.cos(a) * rad, sz + Math.sin(a) * rad); }
      B.sweep(arc, false, -2.4, 2.4, 0, 0.35 + r * 0.32, r % 2 ? '#c9c3d6' : '#bdb6cc');
    }
    world.addBox(sx - 11, sz - 19.5, sx + 8, sz + 19.5);
    occluders.push({ minX: sx - 11, maxX: sx + 8, minY: 0, maxY: 17, minZ: sz - 20, maxZ: sz + 20 });
    keepClear.push({ x: sx + 30, z: sz, r: 62 });
  },

  // Soldier Field (x 701–883, z 1638–1974): the field runs north–south between the colonnades.
  soldierfield(ctx, lm) {
    const { B, world, occluders, keepClear, surface } = ctx;
    const cx = lm.x, cz = lm.z, Y = 0.42; // the apron's top: just proud of the lawn
    const SEAT = '#46578a', CONC = '#cfc9d9', CONC_DK = '#b5aec4', STEEL = '#8f97a6', GLASSW = '#93a9c2', TURF = '#5f9a34', TURF2 = '#57902f';
    const STONE = '#ddd5c6', TILE = '#b4573e', SOFFIT = '#aab3c1';
    // the paved apron round the whole stadium
    const apron = squircle(cx, cz, 100, 168, 40);
    B.extrude({ outer: apron, holes: [] }, SLAB_H, Y, PALETTE.plaza, CONC_DK, { cast: false, surface: 'paving' }, { cast: false });
    surface.addPolygon({ outer: apron, holes: [] }, Y);
    // the field: turf with mowing stripes every 10 yards, darker end zones, white lines, yellow goalposts
    const FW = 24.4, FL = 54.9; // half-width, half-length of the field of play (end zones included)
    B.box(cx - 30, Y - 0.02, cz - 63, cx + 30, Y + 0.06, cz + 63, TURF, { cast: false });
    for (let k = -5; k < 5; k += 2) B.box(cx - FW, Y + 0.06, cz + k * 9.14, cx + FW, Y + 0.07, cz + (k + 1) * 9.14, TURF2, { cast: false });
    for (const s of [-1, 1]) B.box(cx - FW, Y + 0.06, cz + s * 45.7, cx + FW, Y + 0.075, cz + s * FL, '#2f4f86', { cast: false }); // the end zones
    for (let k = -5; k <= 5; k++) B.box(cx - FW, Y + 0.08, cz + k * 9.14 - 0.12, cx + FW, Y + 0.09, cz + k * 9.14 + 0.12, '#f4f3ee', { cast: false });
    for (const s of [-1, 1]) {
      B.box(cx + s * FW - 0.15, Y + 0.08, cz - FL, cx + s * FW + 0.15, Y + 0.09, cz + FL, '#f4f3ee', { cast: false }); // sidelines
      B.box(cx - FW, Y + 0.08, cz + s * FL - 0.15, cx + FW, Y + 0.09, cz + s * FL + 0.15, '#f4f3ee', { cast: false }); // end lines
      const gz = cz + s * (FL + 0.5); // the goalposts: a gooseneck post, the crossbar, two uprights
      B.box(cx - 0.15, Y, gz - 0.15 + s * 1.2, cx + 0.15, Y + 3.05, gz + 0.15 + s * 1.2, '#f2c43c');
      B.box(cx - 0.12, Y + 2.9, gz - 0.12, cx + 0.12, Y + 3.15, gz + 1.32 * s, '#f2c43c');
      B.box(cx - 2.85, Y + 2.95, gz - 0.1, cx + 2.85, Y + 3.15, gz + 0.1, '#f2c43c');
      for (const u of [-1, 1]) B.box(cx + u * 2.85 - 0.1, Y + 3.05, gz - 0.1, cx + u * 2.85 + 0.1, Y + 12, gz + 0.1, '#f2c43c', { cast: false });
    }
    // the bowl: a front wall round the field, the lower rake up to the concourse, the stone outer wall down to the
    // apron (it shows at the north and south ends; along the sides the base stands in front of it)
    const R0 = squircle(cx, cz, 31, 64), R1 = squircle(cx, cz, 55, 90), R2 = squircle(cx, cz, 58, 93);
    band(B, R0, R0, Y, 2.4, '#3d3a4c', 'in', cx, cz);
    band(B, R0, R1, 2.4, 14, SEAT, 'up', cx, cz);
    band(B, R1, R2, 14, 14.2, CONC, 'up', cx, cz, { cast: false });
    band(B, R2, R2, 14.2, Y, STONE, 'out', cx, cz);
    world.addPolygon(R2);
    occluders.push({ minX: cx - 58, maxX: cx + 58, minY: 0, maxY: 14.2, minZ: cz - 93, maxZ: cz + 93 });
    // East and west, one building each, as the stadium reads from the street: the 1924 neoclassical base (a long
    // stone block, a row of windows over its gates); the Doric colonnade standing on it (paired columns in front of a
    // shaded loggia wall under the entablature, a pavilion at either end with two columns between corner piers, a
    // pediment facing out and a red tile hip roof); and the 2003 stand set into it behind the colonnade, rising off
    // the base: a glass wall, the seating raked up to it from the bowl's concourse. The east stand stops at a rim;
    // the taller west one cantilevers out over its colonnade on a sloping steel soffit (the "spaceship" over Lake
    // Shore Drive). What collides is the base, solid to the ground, and nothing reaches past its street front.
    // (u: metres out from the centre line, east or west; dz: metres south of the centre)
    const HB = 10, UO = 90, ZB = 80; // the base: its top, its street front, its half-length
    const ZP = 68, UG = 74, UB = 80, ZS = 62; // the pavilions from ZP out; the stand's glass from UG to UB, out to ZS
    const edge = (hx, dz) => hx * Math.max(0, 1 - (dz / 93) ** 4) ** 0.25; // the bowl's outline (R2's shape) at dz
    const footprint = [R2];
    for (const sd of [-1, 1]) {
      const X = (u) => cx + sd * u, P = (u, y, dz) => [X(u), y, cz + dz];
      const occlude = (u0, u1, y1, zh) => occluders.push({ minX: Math.min(X(u0), X(u1)), maxX: Math.max(X(u0), X(u1)), minY: 0, maxY: y1, minZ: cz - zh, maxZ: cz + zh });
      // the base: from just inside the bowl's outer wall (under its concourse) out to the street front
      const base = [[X(UO), cz - ZB], [X(UO), cz + ZB]];
      for (let k = 0; k <= 12; k++) { const dz = ZB - (2 * ZB * k) / 12; base.push([X(edge(56, dz)), cz + dz]); }
      B.building({ outer: base, holes: [] }, 0, HB, STONE, { style: 1, color: '#55627a' }, CONC);
      world.addPolygon(base);
      footprint.push(base);
      // the colonnade: the loggia's back wall (lit warm after dark), a low stylobate, the paired columns, the
      // entablature and its cornice — its roof runs back to the stand's glass
      B.box(X(78), HB, cz - ZP, X(84), 22, cz + ZP, MARBLE_SH, { lit: '#f2d6a2' });
      B.box(X(84), HB, cz - ZP, X(UO + 0.6), HB + 0.6, cz + ZP, MARBLE_DK, { cast: false });
      for (const u of [85.9, 88.9]) colonnade(B, X(u), cz - ZP + 3.4, X(u), cz + ZP - 3.4, 22, HB + 0.6, 22, 0.95, MARBLE);
      B.box(X(78), 22, cz - ZP, X(UO + 0.6), 24.4, cz + ZP, MARBLE);
      B.box(X(78), 24.4, cz - ZP - 0.4, X(UO + 1.1), 25, cz + ZP + 0.4, MARBLE_SH, { cast: false });
      // the pavilions at its ends: a porch on the street front and another on the end, each two columns between
      // corner piers, under one entablature
      for (const s of [-1, 1]) {
        const Z = (dz) => cz + s * dz, UP = UO + 0.6; // (dz here: out from the centre, toward the stadium's end)
        B.box(X(78), HB, Z(ZP), X(87.6), 26, Z(ZB - 3), MARBLE); // its body
        B.box(X(87.6), HB, Z(ZP), X(UP), 23, Z(ZP + 2.4), MARBLE); // the piers: one by the colonnade,
        B.box(X(87.6), HB, Z(ZB - 3), X(UP), 23, Z(ZB), MARBLE); // one on the outer corner (both porches share it),
        B.box(X(78), HB, Z(ZB - 3), X(80.4), 23, Z(ZB), MARBLE); // one at the inner end of the end porch
        colonnade(B, X(89.1), Z(ZP + 4.4), X(89.1), Z(ZB - 5.6), 2, HB + 0.6, 23, 0.8, MARBLE);
        colonnade(B, X(82.6), Z(ZB - 1.5), X(85.4), Z(ZB - 1.5), 2, HB + 0.6, 23, 0.8, MARBLE);
        const lo = Math.min(s * ZP, s * ZB), hi = Math.max(s * ZP, s * ZB);
        B.box(X(78), 23, cz + lo, X(UP), 26, cz + hi, MARBLE); // the entablature
        B.box(X(77.6), 26, cz + lo - 0.4, X(UO + 1.1), 26.6, cz + hi + 0.4, MARBLE_SH, { cast: false }); // the cornice
        pediment(B, X(89.6), 26.6, cz + (lo + hi) / 2, hi - lo + 0.8, 3.2, 3, Math.PI / 2, MARBLE);
        B.roof([[X(77.6), cz + lo - 0.4], [X(UO + 1.1), cz + lo - 0.4], [X(UO + 1.1), cz + hi + 0.4], [X(77.6), cz + hi + 0.4]], 26.6, 3.4, TILE);
      }
      occlude(46, UO + 1.1, 26.6, ZB + 0.4);
      // the stand: the glass wall off the base, the seating raked up to its top from a lip on the bowl's concourse
      const west = sd < 0, top = west ? 46 : 36, UT = west ? 89 : UG, glassTop = west ? 30 : top + 0.4;
      B.building({ outer: rect(X(UG), cz - ZS, X(UB), cz + ZS), holes: [] }, HB, glassTop, STEEL, { style: 3, color: '#7b9aba' }, '#dfe3ea');
      const uF = (dz) => edge(57.5, dz), yR = (u, dz) => 16 + ((u - uF(dz)) / (UT - uF(dz))) * (top - 16);
      const run = UT - uF(0), rise = top - 16, L = Math.hypot(run, rise);
      for (let k = 0; k < 8; k++) {
        const a = -ZS + (2 * ZS * k) / 8, b = -ZS + (2 * ZS * (k + 1)) / 8;
        B.face(P(uF(a), 16, a), P(uF(b), 16, b), P(UT, top, b), P(UT, top, a), [(-sd * rise) / L, run / L, 0], SEAT); // the rake
        B.face(P(uF(a), HB, a), P(uF(b), HB, b), P(uF(b), 16, b), P(uF(a), 16, a), [-sd, 0, 0], CONC); // its front lip
      }
      for (const e of [-ZS, ZS]) { // its ends
        const n = [0, 0, Math.sign(e)];
        B.face(P(uF(e), HB, e), P(uF(e), 16, e), P(UG, yR(UG, e), e), P(UG, HB, e), n, GLASSW);
        if (west) {
          B.face(P(UG, glassTop, e), P(UG, yR(UG, e), e), P(UB, yR(UB, e), e), P(UB, glassTop, e), n, GLASSW);
          B.face(P(UB, glassTop, e), P(UB, yR(UB, e), e), P(UT, top, e), P(UT, top - 2.6, e), n, STEEL);
        }
      }
      if (west) {
        // the soffit sloping out over the colonnade from the top of the glass, its lit fascia, the struts under it
        const yS = top - 2.6, su = UT - UB, sy = yS - glassTop, sl = Math.hypot(su, sy);
        B.face(P(UB, glassTop, -ZS), P(UB, glassTop, ZS), P(UT, yS, ZS), P(UT, yS, -ZS), [(sd * sy) / sl, -su / sl, 0], SOFFIT);
        B.face(P(UT, yS, -ZS), P(UT, yS, ZS), P(UT, top, ZS), P(UT, top, -ZS), [sd, 0, 0], '#e9eef6', { lit: '#fff6d8' });
        for (let dz = -ZS + 7; dz <= ZS - 7; dz += 16) B.beam(X(83.4), 25, cz + dz, X(86.8), glassTop + ((86.8 - UB) / su) * sy, cz + dz, 0.7, STEEL);
      } else {
        B.box(X(UG - 0.6), top, cz - ZS, X(UG + 0.2), top + 1.1, cz + ZS, '#dfe3ea', { cast: false }); // the rim's parapet
      }
      occlude(54, UT, top, ZS);
    }
    // the scoreboards over the end stands
    for (const [s, w] of [[-1, 20], [1, 13]]) {
      const z = cz + s * 92;
      for (const u of [-1, 1]) B.box(cx + u * w * 0.6 - 0.5, 14, z - 0.5, cx + u * w * 0.6 + 0.5, 18, z + 0.5, STEEL);
      B.box(cx - w, 18, z - 0.8, cx + w, 27, z + 0.8, '#26252e');
      B.box(cx - w + 0.8, 18.8, z - s * 0.85, cx + w - 0.8, 26.2, z - s * 0.8, '#3a5f9a', { lit: '#7fb2ff', cast: false });
    }
    keepClear.push({ poly: apron });
    lm.footprint = footprint; // (its walls: a 5-alarm fire, should a mode ever send one here)
    lm.footH = HB;
    campusGrounds(ctx, lm);
  },
};

/** Chaikin-smoothed open polyline [[x, z]…] (ends kept): the walks curve instead of kinking. */
function smooth(pts, passes = 2) {
  let p = pts;
  for (let k = 0; k < passes; k++) {
    const out = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, az] = p[i], [bx, bz] = p[i + 1];
      if (i > 0) out.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25]);
      if (i < p.length - 2) out.push([ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
    }
    out.push(p[p.length - 1]);
    p = out;
  }
  return p;
}
/** Points round (cx, cz) at radius r from angle a0 to a1 (degrees; +z is 90°, so rising angles run clockwise on the map). */
const arcPts = (cx, cz, r, a0, a1, step) => {
  const out = [];
  for (let a = a0; a <= a1 + 1e-6; a += step) out.push([cx + Math.cos((a * Math.PI) / 180) * r, cz + Math.sin((a * Math.PI) / 180) * r]);
  return out;
};

/**
 * The grounds that tie the campus together:
 *  • the forecourt the Field Museum's north steps and the Shedd's west portico both open onto: a raised stone
 *    terrace in front of each, the Field Museum's two hedged parterres, a round garden where its axis crosses
 *    the Shedd's, tree-lined walks between them and open lawn;
 *  • the lakefront trail: on from Grant Park's along the Shedd's peninsula, round the Oceanarium's end, out
 *    along the causeway's north shore and round the Adler to Northerly Island's path, trees all along it — and
 *    its branch over Solidarity Dr, down the harbour shore past Soldier Field to the south lawn;
 *  • the promenade from the Field Museum's south steps to the stadium, walks from its east door and the
 *    forecourt down to the stadium and Solidarity Dr's bend, one in from the harbour to the stadium's east
 *    side, hedges, beds and the ring of trees round the stadium.
 */
function campusGrounds(ctx, sf) {
  const { B, world, map, surface, keepClear } = ctx;
  const field = map.landmarks.find((l) => l.kind === 'field'), shedd = map.landmarks.find((l) => l.kind === 'shedd');
  const spots = (ctx.treeSpots ??= []);
  const Y = SLAB_H + 0.12, TY = SLAB_H + 0.35, HEDGE = '#4f7d3a', SOIL = '#6a4e3c', WOOD = '#a0714a', IRON = '#4a4a58';
  const BLOOM = ['#e85a8a', '#f2c94c', '#f4f1ea', '#b56fd6'];
  /** A walk just over the turf, and a band keeping the park's scattered trees off it (in short pieces). */
  const walk = (pts, w) => {
    B.sweep(pts.flat(), false, -w / 2, w / 2, Y - 0.04, Y, PALETTE.path, { cast: false, sides: false });
    const half = w / 2 + 1.5;
    for (let i = 0; i < pts.length - 1; i += 6) {
      const seg = pts.slice(i, Math.min(pts.length, i + 7)), L = [], R = [];
      seg.forEach(([x, z], k) => {
        const [ax, az] = seg[Math.max(0, k - 1)], [bx, bz] = seg[Math.min(seg.length - 1, k + 1)];
        const d = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / d, nz = (bx - ax) / d;
        L.push([x - nx * half, z - nz * half]);
        R.push([x + nx * half, z + nz * half]);
      });
      keepClear.push({ poly: [...L, ...R.reverse()] });
    }
  };
  /** Trees every `gap` m, `off` m to the right of travel (negative: the left), from `start` m in. */
  const row = (pts, gap, off, start = gap / 2) => {
    const t = {}, pl = new Polyline(pts.flat());
    for (let s = start; s < pl.length; s += gap) { pl.sample(s, t); spots.push([t.x - t.dz * off, t.z + t.dx * off]); }
  };
  /** A park bench at (x, z) facing (fx, fz): a slatted seat and back on two iron ends. */
  const bench = (x, z, fx, fz) => {
    const rot = Math.atan2(fx, fz), y = surface.heightAt(x, z);
    B.obox(x, y + 0.42, z, 1.8, 0.07, 0.48, rot, WOOD, { cast: false });
    B.obox(x - fx * 0.24, y + 0.72, z - fz * 0.24, 1.8, 0.4, 0.06, rot, WOOD, { cast: false });
    for (const u of [-0.8, 0.8]) B.obox(x + fz * u, y + 0.21, z - fx * u, 0.07, 0.42, 0.46, rot, IRON, { cast: false });
    world.addPolygon(rotRect(x, z, 0.95, 0.3, rot));
  };
  const benchesAlong = (pts, gap, off, start, faceLake) => { // facing the walk (or, faceLake, away from it)
    const t = {}, pl = new Polyline(pts.flat());
    for (let s = start; s < pl.length; s += gap) {
      pl.sample(s, t);
      const sd = Math.sign(off), nx = -t.dz * sd, nz = t.dx * sd; // (from the walk toward the bench)
      bench(t.x + nx * Math.abs(off), t.z + nz * Math.abs(off), faceLake ? nx : -nx, faceLake ? nz : -nz);
    }
  };
  const hedge = (x0, z0, x1, z1, h = 0.85) => {
    B.box(x0, Y, z0, x1, Y + h, z1, HEDGE);
    world.addBox(x0, z0, x1, z1); // hedge blocks the car
  };
  const bed = (x0, z0, x1, z1, grid = 2) => { // raised soil, a few low blooms
    B.box(x0, Y, z0, x1, Y + 0.16, z1, SOIL, { cast: false });
    for (let x = x0 + grid / 2; x < x1 - 0.4; x += grid)
      for (let z = z0 + grid / 2; z < z1 - 0.4; z += grid) B.geometry(GEO.ico, place(x, Y + 0.42, z, 0.62, 0.4, 0.62), BLOOM[Math.floor(Math.abs(x * 3 + z * 7)) % 4], { cast: false, mass: true });
  };
  const rowsBed = (x0, z0, x1, z1, k) => { // a formal bed: soil planted in bands of colour along its length
    B.box(x0, Y, z0, x1, Y + 0.16, z1, SOIL, { cast: false });
    for (let z = z0 + 0.5, i = k; z < z1 - 0.9; z += 1.45, i++) B.box(x0 + 0.5, Y + 0.16, z, x1 - 0.5, Y + 0.44, z + 0.85, BLOOM[i % 4], { cast: false, mass: true });
  };
  /** A parterre: a clipped hedge border open mid-way along each side onto a gravel cross, four planted beds
   *  and a clipped cone at each inner corner. */
  const parterre = (x0, z0, x1, z1, k) => {
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    for (const [a, b] of [[x0, mx - 1.6], [mx + 1.6, x1]]) { hedge(a, z0, b, z0 + 0.6); hedge(a, z1 - 0.6, b, z1); }
    for (const [a, b] of [[z0 + 0.6, mz - 1.4], [mz + 1.4, z1 - 0.6]]) { hedge(x0, a, x0 + 0.6, b); hedge(x1 - 0.6, a, x1, b); }
    B.box(x0 + 0.6, SLAB_H, mz - 1.1, x1 - 0.6, Y + 0.01, mz + 1.1, PALETTE.path, { cast: false });
    B.box(mx - 1.1, SLAB_H, z0 + 0.6, mx + 1.1, Y + 0.01, z1 - 0.6, PALETTE.path, { cast: false });
    let i = k;
    for (const [a, b] of [[x0 + 1.6, mx - 2.1], [mx + 2.1, x1 - 1.6]]) for (const [c, d] of [[z0 + 1.6, mz - 2.1], [mz + 2.1, z1 - 1.6]]) rowsBed(a, c, b, d, i++);
    for (const tx of [mx - 3, mx + 3]) for (const tz of [mz - 3, mz + 3]) topiary(tx, tz);
    keepClear.push({ x0: x0 - 2, x1: x1 + 2, z0: z0 - 2, z1: z1 + 2 });
  };
  const topiary = (x, z, y = Y) => {
    B.geometry(GEO.cone6, place(x, y + 1.1, z, 0.9, 2.2, 0.9), HEDGE);
    world.addCircle(x, z, 0.6); // topiary blocks the car
  };
  const balustrade = (x0, z0, x1, z1) => { // a stone parapet along a terrace edge
    B.box(x0, TY, z0, x1, TY + 0.8, z1, MARBLE_SH);
    B.box(x0 - 0.12, TY + 0.8, z0 - 0.12, x1 + 0.12, TY + 0.95, z1 + 0.12, MARBLE, { cast: false });
    world.addBox(x0, z0, x1, z1);
  };
  const planter = (x, z) => {
    B.geometry(GEO.cyl8, place(x, TY + 0.4, z, 1.5, 0.8, 1.5, Math.PI / 8), MARBLE_DK);
    B.geometry(GEO.ico, place(x, TY + 1.4, z, 1.35, 1.1, 1.35), PALETTE.leaf2);
    world.addCircle(x, z, 1.6);
  };
  /** A raised terrace's paving and kerb (cars ride up onto it). */
  const terrace = (x0, z0, x1, z1) => {
    B.box(x0, SLAB_H, z0, x1, TY, z1, STEP, { surface: 'paving' });
    surface.addRect(x0, z0, x1, z1, TY);
  };
  /** Solidarity Dr's carriageway edges at x (where it runs east–west), for the crossings. */
  const sol = map.edges.filter((e) => /Solidarity/.test(e.name ?? ''));
  const roadAt = (x) => {
    for (const e of sol) for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i];
      if ((x - ax) * (x - bx) > 0 || Math.abs(bx - ax) < Math.abs(bz - az)) continue;
      const z = az + ((bz - az) * (x - ax)) / (bx - ax || 1);
      return [z - e.w / 2, z + e.w / 2];
    }
    return null;
  };
  const zebra = (x, hw) => { // bars along the traffic, across the walk
    const r = roadAt(x);
    if (!r) return null;
    for (let z = r[0] + 1.2; z < r[1] - 0.8; z += 1.4) B.box(x - hw, 0.01, z - 0.35, x + hw, 0.03, z + 0.35, '#eceaf4', { cast: false });
    return r;
  };

  // --- the forecourt -------------------------------------------------------------------------------------
  const fx = field ? field.x : sf.x, fzN = field ? field.z - 68.5 : sf.z - 300, oz = shedd ? shedd.z : fzN - 88;
  const zTer = fzN - 21.2, zTerN = zTer - 22.5; // the Field Museum's steps come down to zTer; its terrace runs north to zTerN
  if (field && shedd) {
    // the Field Museum's terrace: a parapet along its north edge, open in the middle onto a short stair
    terrace(fx - 72, zTerN, fx + 72, zTer + 0.3);
    balustrade(fx - 72, zTerN, fx - 12, zTerN + 0.5);
    balustrade(fx + 12, zTerN, fx + 72, zTerN + 0.5);
    for (const [k, dz] of [[1, 1.5], [2, 3]]) B.box(fx - 12, SLAB_H, zTerN - dz, fx + 12, TY - k * 0.12, zTerN - dz + 1.5, STEP, { cast: false });
    for (const dx of [-56, -30, 30, 56]) planter(fx + dx, zTerN + 10);
    for (const dx of [-43, 43]) for (const dz of [5, 15]) bench(fx + dx, zTerN + dz, 0, dz < 10 ? 1 : -1);
    // the axis walk north from its stair to the round garden, the parterres either side
    const zG = oz + 15; // the round garden's south rim
    B.box(fx - 6, SLAB_H, zG - 1, fx + 6, Y + 0.02, zTerN - 3, PALETTE.path, { cast: false, surface: 'paving' });
    surface.addRect(fx - 6, zG - 1, fx + 6, zTerN - 3, Y + 0.02);
    // three parterres: two either side of the axis in front of the terrace, one north of the Shedd's walk
    const pz0 = zG + 3, pz1 = zTerN - 5;
    parterre(fx - 66, pz0, fx - 12, pz1, 0);
    parterre(fx + 12, pz0, fx + 66, pz1, 2);
    parterre(fx + 12, oz - 42, fx + 66, oz - 21, 1);
    keepClear.push({ x0: fx - 76, x1: fx + 76, z0: zTerN - 4, z1: zTer + 2 });
    // the round garden where the axes cross: paving, a stone-rimmed bed of flowers round a clipped cone,
    // benches facing in
    const disc = Array.from({ length: 16 }, (_, k) => [fx + Math.cos((k / 16) * Math.PI * 2) * 15, oz + Math.sin((k / 16) * Math.PI * 2) * 15]);
    B.extrude({ outer: disc, holes: [] }, SLAB_H, Y + 0.02, PALETTE.path, PALETTE.path, { cast: false, surface: 'paving' }, { cast: false });
    surface.addPolygon({ outer: disc, holes: [] }, Y + 0.02);
    B.geometry(CYL12, place(fx, Y + 0.25, oz, 6.6, 0.5, 6.6, Math.PI / 12), MARBLE_DK);
    B.geometry(CYL12, place(fx, Y + 0.52, oz, 6, 0.06, 6, Math.PI / 12), SOIL, { cast: false });
    for (let k = 0; k < 18; k++) { const a = (k / 18) * Math.PI * 2, r = k % 2 ? 4.6 : 3.2; B.geometry(GEO.ico, place(fx + Math.cos(a) * r, Y + 0.78, oz + Math.sin(a) * r, 0.7, 0.45, 0.7), BLOOM[k % 4], { cast: false, mass: true }); }
    topiary(fx, oz, Y + 0.55);
    world.addCircle(fx, oz, 6.7); // stone-rimmed round garden stays solid
    for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + (k * Math.PI) / 2; bench(fx + Math.cos(a) * 11, oz + Math.sin(a) * 11, -Math.cos(a), -Math.sin(a)); }
    keepClear.push({ x: fx, z: oz, r: 17 });
    // the Shedd's terrace before its steps, parapets on three sides, open to the walk from the round garden
    const sx0 = 896, sx1 = 941;
    terrace(sx0, oz - 30, sx1, oz + 30);
    balustrade(sx0, oz - 30, sx0 + 0.5, oz - 7);
    balustrade(sx0, oz + 7, sx0 + 0.5, oz + 30);
    for (const sd of [-1, 1]) balustrade(sx0, sd < 0 ? oz - 30 : oz + 29.5, sx1 - 4, sd < 0 ? oz - 29.5 : oz + 30);
    for (const [k, dx] of [[1, 1.5], [2, 3]]) B.box(sx0 - dx, SLAB_H, oz - 7, sx0 - dx + 1.5, TY - k * 0.12, oz + 7, STEP, { cast: false });
    for (const dz of [-22, -11, 11, 22]) planter(sx0 + 12, oz + dz);
    for (const dz of [-17, 17]) bench(sx0 + 26, oz + dz, 0, -Math.sign(dz));
    keepClear.push({ x0: sx0 - 5, x1: sx1, z0: oz - 32, z1: oz + 32 });
    // the walk between them, an allée either side and benches under it
    const w2 = [[fx + 15, oz], [sx0 - 3, oz]];
    walk(w2, 9);
    for (const sd of [-1, 1]) row(w2, 12, sd * 10.5, 8);
    benchesAlong(w2, 24, 6.2, 14, false);
    benchesAlong(w2, 24, -6.2, 14, false);
    // the axis walk on north to the lakefront trail, between its own allée
    const w5 = smooth([[fx, oz - 15], [fx, oz - 44], [fx + 8, oz - 66], [fx + 26, oz - 82], [fx + 50, oz - 90], [fx + 64, oz - 92]]);
    walk(w5, 7);
    row([[fx, oz - 18], [fx, oz - 46]], 9, -8.5); // (the third parterre lines its east side)
    // diagonal walks off the Field Museum's terrace: to the Shedd's, and round the museum's north-east corner
    // past the Shedd's south front to Solidarity Dr's bend (where the cabs pull in)
    walk(smooth([[fx + 70, zTerN + 4], [fx + 100, zTerN - 4], [sx0 + 2, oz + 28]], 1), 5);
    const w4 = smooth([[fx + 72, zTer - 4], [fx + 129, zTer - 3], [962, zTer + 12], [1012, zTer + 38], [1046, zTer + 63], [1068, zTer + 79]]);
    walk(w4, 5);
    row(w4.slice(4), 14, 6);
    nwTerrace(ctx, { fx, fzN, zTer, zTerN, TY, terraceRim: balustrade, HEDGE });
  }

  // --- the lakefront trail ---------------------------------------------------------------------------------
  // (Grant Park's lakefront path ends at the forecourt's edge: this carries it on)
  const sh = { x: 1064, z: oz }, ad = { x: 1628, z: 1484 }; // the round ends of the Shedd's and the Adler's peninsulas (the bake's land)
  // the trailhead on Grant Park's shore: a round landing under a flat timber canopy on slender posts with a
  // snack kiosk (the Chicago Horizon pavilion stands where the real trail turns toward the Shedd), benches facing
  // the harbour
  const hx = 819, hz = 1194; // (Grant Park's shore wall is at x ≈ 833)
  const landing = Array.from({ length: 16 }, (_, k) => [hx + Math.cos((k / 16) * Math.PI * 2) * 11, hz + Math.sin((k / 16) * Math.PI * 2) * 11]);
  B.extrude({ outer: landing, holes: [] }, SLAB_H, Y + 0.02, PALETTE.path, PALETTE.path, { cast: false, surface: 'paving' }, { cast: false });
  surface.addPolygon({ outer: landing, holes: [] }, Y + 0.02);
  B.box(hx - 7, Y + 4.4, hz - 7, hx + 7, Y + 4.85, hz + 7, '#c8a87a');
  B.box(hx - 7.15, Y + 4.25, hz - 7.15, hx + 7.15, Y + 4.4, hz + 7.15, '#a98a5e', { cast: false });
  for (const [dx, dz] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) {
    B.box(hx + dx - 0.12, Y, hz + dz - 0.12, hx + dx + 0.12, Y + 4.3, hz + dz + 0.12, '#3c3a48', { cast: false });
    world.addCircle(hx + dx, hz + dz, 0.25);
  }
  B.box(hx - 4.5, Y, hz - 2, hx - 1, Y + 2.8, hz + 2, '#f4f1ea'); // the kiosk, its hatch onto the landing
  B.box(hx - 1.02, Y + 1.1, hz - 1.3, hx - 0.98, Y + 2.1, hz + 1.3, '#2e6f8e', { cast: false });
  world.addBox(hx - 4.5, hz - 2, hx - 1, hz + 2);
  for (const dz of [-4, 4]) bench(hx + 7.5, hz + dz, 1, 0);
  keepClear.push({ x: hx, z: hz, r: 13 });
  const tA = [[hx, hz + 11], [827, 1214], [829, 1230], [836, 1246], [850, 1258], [880, 1264], [950, 1266], [1000, 1266], [sh.x - 24, sh.z - 76]];
  const tS = [...arcPts(sh.x, sh.z, 76, -90, 40, 10), [1128, sh.z + 74], [1138, sh.z + 98], [1156, sh.z + 116], [1185, 1464]];
  const tC = [[1230, 1463], [1300, 1463], [1400, 1463], [1440, 1463], [1478, 1461], [1512, 1452], [1540, 1442]];
  const tD = arcPts(ad.x, ad.z, 80, -148, 50, 9);
  const trail = smooth([...tA, ...tS, ...tC, ...tD]);
  walk(trail, 6);
  row(trail, 13, 6.8); // the inland side all the way
  row(smooth(tA.slice(3)), 15, -7.2, 6); // the lake side, where the shore leaves room
  row(tD, 14, -7.5, 5);
  benchesAlong(smooth(tA.slice(3)), 36, -4.6, 20, true); // facing the lake
  benchesAlong(tC, 42, -4.4, 24, true);
  benchesAlong(tD, 40, -4.6, 20, true);

  // the branch: from the trail's turn onto the causeway across Solidarity Dr, then down the harbour shore past
  // Soldier Field and round to the stadium's south apron
  const xH = 1140, cross = zebra(xH, 3);
  if (cross) walk([[xH, sh.z + 100], [xH, cross[0]]], 5);
  const z0H = cross ? cross[1] : 1495;
  const harbour = smooth([[xH, z0H], [1142, z0H + 17], [1149, 1535], [1155, 1570], [1160, 1620], [1164, 1700], [1165, 1760], [1162, 1830], [1155, 1890], [1144, 1918], [1124, 1940], [1096, 1958], [1060, 1975], [1010, 1984], [940, 1982], [880, 1976], [sf.x + 40, sf.z + 164]]);
  walk(harbour, 5);
  const shore = smooth([[xH, z0H + 20], [1149, 1535], [1155, 1570], [1160, 1620], [1164, 1700], [1165, 1760], [1162, 1830], [1155, 1890], [1144, 1918]]);
  row(shore, 14, 6.4);
  row(shore, 14, -6.8, 10);
  row(smooth([[1124, 1940], [1096, 1958], [1060, 1975], [1010, 1984], [940, 1982], [880, 1976], [sf.x + 40, sf.z + 164]]), 14, 4.8);
  benchesAlong(shore, 45, -4.2, 30, true);
  // in from the harbour to the stadium's east side
  const east = [[1160, 1800], [1060, 1802], [960, 1805], [sf.x + 101, sf.z]];
  walk(east, 4);
  row(east, 16, -5, 12);

  // --- the promenade, Field Museum → Soldier Field's north apron, with a zebra across Solidarity Dr -----------
  const px = fx, zSteps = field ? field.z + 68.5 + 22 : sf.z - 230, zApron = sf.z - 166;
  const road = roadAt(px), zRoadN = road ? road[0] : zSteps + 15, zRoadS = road ? road[1] : zRoadN + 11;
  for (const [z0, z1] of [[zSteps, zRoadN], [zRoadS, zApron]]) if (z1 - z0 > 2) {
    B.box(px - 6, SLAB_H, z0, px + 6, Y + 0.02, z1, PALETTE.path, { cast: false, surface: 'paving' });
    surface.addRect(px - 6, z0, px + 6, z1, Y + 0.02);
  }
  zebra(px, 5);
  // low hedges and two beds either side of the promenade on the museum's south lawn
  for (const sd of [-1, 1]) {
    const hx = px + sd * 9;
    if (zRoadN - zSteps > 6) hedge(hx - 0.45, zSteps + 1.5, hx + 0.45, zRoadN - 2.5, 0.95);
    const bx0 = px + sd * 14, bx1 = px + sd * 40, z0 = zRoadS + 5, z1 = zApron - 4;
    if (z1 - z0 > 6) bed(Math.min(bx0, bx1), z0, Math.max(bx0, bx1), z1, 1.7);
  }
  // from the forecourt down the Field Museum's east side (a spur to its east door), over Solidarity Dr and on
  // to the stadium's north-east apron
  if (field) {
    const xE = field.x + 120 + 18, crossE = zebra(xE, 2.5);
    walk([[xE, zTer - 3], [xE, field.z], [xE, crossE ? crossE[0] : 1606]], 4);
    walk([[field.x + 120 + 2, field.z], [xE, field.z]], 4);
    const down = smooth([[xE, crossE ? crossE[1] : 1618], [xE - 4, 1650], [xE - 18, 1675], [sf.x + 94, sf.z - 116]], 1);
    walk(down, 4);
    row([[xE, zTer + 8], [xE, crossE ? crossE[0] - 4 : 1600]], 14, -5);
  }
  // a ring of trees just off the stadium's apron
  for (const [x, z] of squircle(sf.x, sf.z, 108, 176, 36)) spots.push([x, z]);
}

// (the Northerly Island path) the island's own outline — OSM also names a sliver of it at the map's south edge
const largest = (areas) => areas.reduce((best, p) => {
  let a = 0;
  for (let i = 0, j = p.outer.length - 1; i < p.outer.length; j = i++) a += p.outer[j][0] * p.outer[i][1] - p.outer[i][0] * p.outer[j][1];
  return !best || Math.abs(a) > best.a ? { p, a: Math.abs(a) } : best;
}, null)?.p;

// --- Grant Park South: softball diamonds and courts ----------------------------------------------------------
const FAN = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false, -Math.PI / 4, Math.PI / 2); // a quarter wedge round +z
const DIRT = '#c9a27a', BASE = '#f7f5ee', LINE = '#f4f3ee', FENCE = '#8b8899', COURT = '#6d9cc0', COURT_RIM = '#8fb47c', HARD = '#c98a5e', PICKLE = '#4f8fb8';

/** A softball diamond: home plate at (x, z), the outfield toward heading `rot` (0 = +z). */
function diamond(B, world, keepClear, x, z, rot, y0) {
  const fx = Math.sin(rot), fz = Math.cos(rot), rx = fz, rz = -fx, at = (f, r) => [x + fx * f + rx * r, z + fz * f + rz * r];
  B.geometry(FAN, place(x, y0 + 0.02, z, 26, 0.04, 26, rot), DIRT, { cast: false }); // the skinned infield
  const [mx, mz] = at(9.5, 0);
  B.obox(mx, y0 + 0.05, mz, 11.5, 0.03, 11.5, rot + Math.PI / 4, PALETTE.grass, { cast: false }); // the infield grass
  B.geometry(GEO.cyl8, place(mx, y0 + 0.07, mz, 2.2, 0.06, 2.2), DIRT, { cast: false }); // the circle
  for (const [f, r] of [[0, 0], [9.6, 9.6], [19.2, 0], [9.6, -9.6]]) { const [bx, bz] = at(f, r); B.obox(bx, y0 + 0.08, bz, 0.6, 0.08, 0.6, rot + Math.PI / 4, BASE, { cast: false }); }
  for (const s of [-1, 1]) { // the foul lines out to the fence
    const [ax, az] = at(0, 0), [bx, bz] = at(42, s * 42);
    B.beam(ax, y0 + 0.05, az, bx, y0 + 0.05, bz, 0.14, LINE, { cast: false });
  }
  // the backstop: a few posts and a mesh band behind home
  for (let k = -2; k <= 2; k++) {
    const a = rot + Math.PI + k * 0.38, px = x + Math.sin(a) * 7, pz = z + Math.cos(a) * 7;
    B.box(px - 0.08, 0, pz - 0.08, px + 0.08, 4.6, pz + 0.08, FENCE);
    if (k < 2) {
      const a2 = a + 0.38, qx = x + Math.sin(a2) * 7, qz = z + Math.cos(a2) * 7;
      B.beam(px, 2.4, pz, qx, 2.4, qz, 0.06, FENCE, { cast: false });
      B.beam(px, 4.5, pz, qx, 4.5, qz, 0.06, FENCE, { cast: false });
      world.addCircle(px, pz, 0.3);
    }
  }
  for (const s of [-1, 1]) { // team benches
    const [bx, bz] = at(4, s * 12);
    B.obox(bx, 0.45, bz, 0.5, 0.9, 6, rot + s * Math.PI / 4, '#7a6a5c');
  }
  keepClear.push({ x: mx, z: mz, r: 30 });
}

/** A court (tennis, pickleball or basketball), long axis along heading `rot`; `pad` false: its surround is drawn already. */
export function court(B, world, keepClear, x, z, rot, kind, y0, pad = true) {
  const L = { tennis: 23.8, pickleball: 13.4, basket: 28 }[kind], W = { tennis: 11, pickleball: 6.1, basket: 15 }[kind];
  const rim = kind === 'pickleball' ? 2 : 3; // the run-off round the lines
  if (pad) B.obox(x, y0 + 0.02, z, W + rim * 2, 0.04, L + rim * 2 + (kind === 'pickleball' ? 0 : 2), rot, COURT_RIM, { cast: false });
  B.obox(x, y0 + 0.05, z, W, 0.04, L, rot, kind === 'basket' ? HARD : kind === 'pickleball' ? PICKLE : COURT, { cast: false });
  const fx = Math.sin(rot), fz = Math.cos(rot), rx = fz, rz = -fx;
  const line = (f0, r0, f1, r1) => B.beam(x + fx * f0 + rx * r0, y0 + 0.08, z + fz * f0 + rz * r0, x + fx * f1 + rx * r1, y0 + 0.08, z + fz * f1 + rz * r1, 0.1, LINE, { cast: false });
  for (const s of [-1, 1]) { line(-L / 2, s * W / 2, L / 2, s * W / 2); line(s * L / 2, -W / 2, s * L / 2, W / 2); }
  if (kind === 'tennis') {
    line(0, -W / 2 - 0.9, 0, W / 2 + 0.9);
    B.obox(x, y0 + 0.5, z, W + 1.8, 0.9, 0.06, rot, '#3c3a48', { cast: false }); // the net
    for (const s of [-1, 1]) line(s * 6.4, -4.1, s * 6.4, 4.1);
    line(-6.4, 0, 6.4, 0);
  } else if (kind === 'pickleball') {
    for (const s of [-1, 1]) { line(s * 2.13, -W / 2, s * 2.13, W / 2); line(s * 2.13, 0, s * L / 2, 0); } // the kitchen lines, the centre lines
    B.obox(x, y0 + 0.47, z, W + 0.6, 0.84, 0.05, rot, '#3c3a48', { cast: false }); // the net
  } else {
    line(0, -W / 2, 0, W / 2);
    for (const s of [-1, 1]) { // the hoops
      const hx = x + fx * s * (L / 2 + 0.6), hz = z + fz * s * (L / 2 + 0.6);
      B.box(hx - 0.12, 0, hz - 0.12, hx + 0.12, 3.6, hz + 0.12, '#4a4a58');
      B.obox(hx - fx * s * 0.5, 3.5, hz - fz * s * 0.5, 1.8, 1.1, 0.08, rot, '#f4f3ee');
      B.geometry(GEO.torus, place(hx - fx * s * 1.1, 3.1, hz - fz * s * 1.1, 0.36, 0.36, 0.36, 0, Math.PI / 2), '#e2552e', { cast: false });
      world.addCircle(hx, hz, 0.25);
    }
  }
  keepClear.push({ x, z, r: Math.hypot(L, W) / 2 + 4 });
}

/** A chain-link fence (posts and rails: the mesh reads as see-through) round a rotated rectangle — centre,
 *  half-sizes, heading — with a gate gap on its +x side. */
export function courtFence(B, world, x, z, hw, hd, rot, y0) {
  const fx = Math.sin(rot), fz = Math.cos(rot), rx = fz, rz = -fx, P = (a, f) => [x + rx * a + fx * f, z + rz * a + fz * f];
  const sides = [[[-hw, -hd], [hw, -hd]], [[hw, -hd], [hw, -2.2]], [[hw, 2.2], [hw, hd]], [[hw, hd], [-hw, hd]], [[-hw, hd], [-hw, -hd]]];
  for (const [[a0, f0], [a1, f1]] of sides) {
    const [ax, az] = P(a0, f0), [bx, bz] = P(a1, f1), L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 3.5));
    for (let k = 0; k <= n; k++) { const t = k / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t; B.box(px - 0.05, y0, pz - 0.05, px + 0.05, y0 + 3.2, pz + 0.05, FENCE, { cast: false }); }
    for (const y of [y0 + 1.6, y0 + 3.1]) B.beam(ax, y, az, bx, y, bz, 0.06, FENCE, { cast: false });
    const nx = -(bz - az) / (L || 1) * 0.12, nz = (bx - ax) / (L || 1) * 0.12;
    world.addPolygon([[ax - nx, az - nz], [bx - nx, bz - nz], [bx + nx, bz + nz], [ax + nx, az + nz]]);
  }
}

// (home plate / court centre, heading of the outfield / long axis)
// The diamonds face south-east: their foul lines run off away from Balbo Dr, which is only 45 m north of the
// top two home plates, so facing north-east threw a foul line straight across the road.
export const GRANT_PARK_SOUTH = [
  { kind: 'diamond', x: 365, z: 1440, rot: Math.PI * 0.25 },
  { kind: 'diamond', x: 505, z: 1460, rot: Math.PI * 0.25 },
  { kind: 'diamond', x: 505, z: 1640, rot: Math.PI * 0.25 },
  { kind: 'basket', x: 560, z: 1818, rot: 0 },
];

// Tennis and pickleball at their real places (OpenStreetMap leisure=pitch, projected): Grant Park's courts by
// 9th St between the Metra cut and Columbus Dr (six tennis, sixteen pickleball), the six tennis courts in
// Grant Park by Randolph and the Drive, and Roosevelt Park's pair of each by Roosevelt Rd, inside Dearborn Park.
const row = (kind, xs, z, rot = 0) => xs.map((x) => ({ kind, x, z, rot }));
export const COURTS = [
  ...row('tennis', [363, 377.2, 391.4, 405.5, 419.8, 434.2], 1639),
  ...row('pickleball', [359.5, 369.3, 381.5, 391.6, 403.8, 413.7, 425.7, 435.7], 1589.4),
  ...row('pickleball', [359.9, 370, 382.1, 392, 404, 413.9, 426, 435.7], 1607.8),
  { kind: 'fence', x: 398.7, z: 1639, hw: 44, hd: 13.6, rot: 0 },
  { kind: 'fence', x: 397.6, z: 1598.6, hw: 43.5, hd: 18.2, rot: 0 },
  ...[[818, 204.6], [832.5, 203.1], [847.2, 201.4], [861.5, 199.9], [876.2, 198.5], [890.9, 196.9]].map(([x, z]) => ({ kind: 'tennis', x, z, rot: 0.101 })),
  { kind: 'fence', x: 854.5, z: 200.7, hw: 44.5, hd: 13.6, rot: 0.101 },
  { kind: 'tennis', x: -308.8, z: 1995.8, rot: 0.025 },
  { kind: 'tennis', x: -294.2, z: 1995.5, rot: 0.025 },
  { kind: 'pickleball', x: -323.4, z: 2005.1, rot: 0.01 },
  { kind: 'pickleball', x: -323.6, z: 1987, rot: 0.01 },
  { kind: 'fence', x: -308.6, z: 1996, hw: 22.6, hd: 18.6, rot: 0.02 },
];

/** Grant Park's south fields (softball diamonds between the Metra cut and Columbus Dr and on Hutchinson Field, a
 *  basketball court by Roosevelt and Columbus) and the real tennis / pickleball courts (COURTS), fences round them. */
export function buildGrantParkSouth(ctx, spots) {
  const { B, world, keepClear, surface } = ctx;
  let n = 0;
  for (const s of spots) {
    const y0 = surface.heightAt(s.x, s.z); // on the lawn (0.35 m: slab + turf)
    if (s.kind === 'diamond') diamond(B, world, keepClear, s.x, s.z, s.rot, y0);
    else if (s.kind === 'fence') { courtFence(B, world, s.x, s.z, s.hw, s.hd, s.rot, y0); keepClear.push({ poly: rotRect(s.x, s.z, s.hw + 1.5, s.hd + 1.5, s.rot) }); }
    else court(B, world, keepClear, s.x, s.z, s.rot, s.kind, y0);
    n++;
  }
  return n;
}
/**
 * The Field Museum's north-west terrace: paving from the main terrace west to the museum's corner and back along its
 * front to the steps, a balustrade round its outer edges (piers at the corners, a short stair open onto the lawn), a
 * clipped hedge along the museum's foot — and on it the bronze Brachiosaurus (brachiosaurus.js), facing north-west
 * toward the Drive. Its north edge stays well off the scatter's two trees there (city.js buildTrees: blocking one would
 * reshuffle every later park's trees).
 */
function nwTerrace(ctx, { fx, fzN, zTer, zTerN, TY, terraceRim, HEDGE }) {
  const { B, world, surface, keepClear } = ctx;
  const W0 = fx - 119, E0 = fx - 35, S0 = fzN - 2, N0 = zTerN + 11.7, T0 = fx - 72; // (west end, the steps' side, the podium's face, north edge, the main terrace's west edge)
  const zT = zTer + 0.3; // (the main terrace's south edge)
  const plaza = [[E0, zT], [E0, S0], [W0, S0], [W0, N0 + 13], [W0 + 8, N0], [T0, N0], [T0, zT]];
  B.extrude({ outer: plaza, holes: [] }, SLAB_H, TY, STEP, STEP, { cast: false, surface: 'paving' }, { cast: false });
  surface.addPolygon({ outer: plaza, holes: [] }, TY);
  keepClear.push({ poly: plaza });
  // the balustrade: the north run either side of the stair, the cut corner along the Drive, the west run to the podium
  const s0 = fx - 98, s1 = fx - 90; // (the stair's opening)
  terraceRim(W0 + 8, N0, s0, N0 + 0.5);
  terraceRim(s1, N0, T0, N0 + 0.5);
  terraceRim(W0, N0 + 13, W0 + 0.5, S0);
  {
    const [ax, az] = [W0 + 8, N0], [bx, bz] = [W0, N0 + 13], len = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / len, dz = (bz - az) / len, nx = dz, nz = -dx, rot = Math.atan2(dx, dz); // (n: into the terrace)
    const cx = (ax + bx) / 2 + nx * 0.25, cz = (az + bz) / 2 + nz * 0.25;
    B.obox(cx, TY + 0.4, cz, 0.5, 0.8, len, rot, MARBLE_SH);
    B.obox(cx, TY + 0.875, cz, 0.74, 0.15, len, rot, MARBLE, { cast: false });
    world.addPolygon(rotRect(cx, cz, 0.25, len / 2, rot));
  }
  for (const [px, pz] of [[W0 + 8.1, N0 + 0.25], [s0, N0 + 0.25], [s1, N0 + 0.25], [T0, N0 + 0.25], [W0 + 0.25, N0 + 13.1]]) {
    B.box(px - 0.45, TY, pz - 0.45, px + 0.45, TY + 1.05, pz + 0.45, MARBLE);
    B.box(px - 0.55, TY + 1.05, pz - 0.55, px + 0.55, TY + 1.2, pz + 0.55, MARBLE_SH, { cast: false });
    world.addBox(px - 0.45, pz - 0.45, px + 0.45, pz + 0.45);
  }
  for (const [k, dz] of [[1, 1.5], [2, 3]]) B.box(s0 + 0.45, SLAB_H, N0 - dz, s1 - 0.45, TY - k * 0.12, N0 - dz + 1.5, STEP, { cast: false });
  // the clipped hedge along the museum's foot
  B.box(W0 + 1.5, TY, S0 - 1.8, E0 - 2, TY + 0.95, S0, HEDGE);
  world.addBox(W0 + 1.5, S0 - 1.8, E0 - 2, S0);
  // the Brachiosaurus, nose to tail across the terrace's middle, facing north-west
  const dino = { x: fx - 95, z: fzN - 18, nx: -1, nz: -1, top: TY };
  for (const [x, z, r] of brachioFeet(dino)) world.addCircle(x, z, r);
  (ctx.dynamic ??= []).push(brachiosaurus(dino));
}

const rotRect = (x, z, hw, hd, rot) => {
  const fx = Math.sin(rot), fz = Math.cos(rot), rx = fz, rz = -fx;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([a, f]) => [x + rx * a + fx * f, z + rz * a + fz * f]);
};
