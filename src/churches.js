// churches.js — the Near North churches, modelled on their OSM footprints (they stay ordinary OSM buildings: the
// bake's collider, the occluder and the far stand-in keep the footprint; city.js buildBuildings hands each one here
// by id, signature.js). Each is laid out in its own frame on the ground (a along the nave, b across it), its masses
// standing inside the footprint on a plinth that follows the footprint itself, so what the car hits is what you see:
//   • Fourth Presbyterian (Michigan Ave at Delaware, 1914): grey limestone; the Michigan front's tall gabled
//     frontispiece with its great window over the portal, the slender bell tower and spire on its south corner, the
//     buttressed nave running back west; the cloister arcade along Michigan in front of the courtyard, and the parish
//     buildings round the courtyard in the same grey stone;
//   • St. James Episcopal Cathedral (Huron & Wabash, 1857/1875): buff Lemont limestone; the square tower on the
//     corner with its dark corner pinnacles, the wide gable on Huron with its great window and two doors, the east
//     wing's gable thrust forward beside it, the stair turret and the low hall behind;
//   • the Chapel of St. James at the old Quigley seminary (Rush & Pearson, 1920, after the Sainte-Chapelle): pale
//     limestone; a tall narrow nave under a very steep slate roof with copper cresting, the great rose over the gabled
//     portal between two octagonal turrets, tall lancets between pinnacled buttresses, the apse and the flèche;
//   • the old Unity Church on Washington Square (Dearborn & Walton, 1867/1873; Renewal Church today): rough buff
//     limestone; the corner tower with its rose, the pierced parapet and copper-capped pinnacles under the tall slate
//     spire and its lucarnes, a smaller pinnacled tower with a rose at the other end of the front, the gabled front
//     between them with its pointed window over the door.
// The windows, doors, roses and belfry louvres are painted by the facade shader (materials.js styles 0.62 / 0.66:
// the stone's grain and coursing, and one opening per quad, its stained glass glowing after dark), so the detail
// costs two triangles an opening; the shapes — gables, buttresses, towers, spires, pinnacles — are geometry. In
// December–February the slate wears a dusting of snow. About 1.5–3k triangles a church. Also the kit the casino
// (casino.js) is built with.
import * as THREE from 'three';
import { GEO, place } from './builder.js';
import { SLAB_H } from './mapData.js';
import { WINTER } from './calendar.js';

export const STONE = 0.62, OPENING = 0.66; // (facade styles: plain coursed stone; one painted opening)
export const LANCET = 0, ROSE = 1, DOOR = 2, BELFRY = 3, LATTICE = 4, ROUND = 5, ARCH = 6, SHOP = 7; // (an opening's kind)
const GLASS = '#3a3f4c';
export const PLINTH = 0.7; // m: the stone base on the whole footprint (the steps up to the doors)
const DUST = '#d7dbe4'; // (snow on the slate)
/** A slate roof's colour this time of year (a dusting of snow in the winter months). */
export const slate = (hex) => {
  if (!WINTER) return hex;
  const c = new THREE.Color(hex).lerp(new THREE.Color(DUST), 0.62);
  return `#${c.getHexString()}`;
};
const CONES = new Map(); // sides → a unit cone (radius 1, height 1, centred), its flats turned to the frame
const cone = (sides) => CONES.get(sides) ?? CONES.set(sides, new THREE.ConeGeometry(1, 1, sides).rotateY(Math.PI / sides)).get(sides);
const CYL8 = new THREE.CylinderGeometry(1, 1, 1, 8).rotateY(Math.PI / 8);

/**
 * A frame on the ground at (ox, oz): a runs along (ux, uz), b along it turned a right angle to the left, (−uz, ux).
 * P(a, b) → [x, z]; rot turns a box's local x onto a (builder obox / place).
 */
export function groundFrame(ox, oz, ux, uz) {
  const L = Math.hypot(ux, uz);
  ux /= L; uz /= L;
  const vx = -uz, vz = ux;
  return { ux, uz, vx, vz, rot: Math.atan2(-uz, ux), P: (a, b) => [ox + ux * a + vx * b, oz + uz * a + vz * b] };
}
/** The world normal of a frame's face: '+a' / '-a' / '+b' / '-b'. */
const faceN = (F, side) => {
  const s = side[0] === '-' ? -1 : 1;
  return side[1] === 'a' ? [F.ux * s, F.uz * s] : [F.vx * s, F.vz * s];
};
/** The rectangle a0..a1 × b0..b1 as a ring. */
export const rect = (F, a0, a1, b0, b1) => [F.P(a0, b0), F.P(a1, b0), F.P(a1, b1), F.P(a0, b1)];
/** A regular n-gon of radius r round (a, b) (a corner first along +a turned by `turn`). */
export const ngon = (F, a, b, r, n, turn = Math.PI / n) => Array.from({ length: n }, (_, i) => {
  const t = turn + (i * 2 * Math.PI) / n;
  return F.P(a + Math.cos(t) * r, b + Math.sin(t) * r);
});

/** A walled mass of coursed stone (or brick) on `ring` from y0 to y1: its grain and joints painted, its top `roof`. */
export function mass(B, ring, y0, y1, wall, roof, style = STONE) {
  B.building({ outer: ring, holes: [] }, y0, y1, wall, { style, color: GLASS }, roof);
}
/** A box in the frame: centre (a, b), y0..y1, size sa × sb. */
export function fbox(B, F, a, b, y0, y1, sa, sb, color, opts) {
  const [x, z] = F.P(a, b);
  B.obox(x, (y0 + y1) / 2, z, sa, y1 - y0, sb, F.rot, color, opts);
}
/**
 * An opening painted on the face `side` of the frame ('+a': the plane a = at, looking along +a; '-b': the plane
 * b = at, looking along −b …): s0..s1 across it (b for an a-face, a for a b-face), y0..y1 up. A hair proud of the
 * wall, in the wall's colour (outside the opening it is the wall).
 */
export function opening(B, F, side, at, s0, s1, y0, y1, kind, wall) {
  const n = faceN(F, side), o = 0.025;
  const [p, q] = side[1] === 'a' ? [F.P(at, s0), F.P(at, s1)] : [F.P(s0, at), F.P(s1, at)];
  B.facadeQuad([p[0] + n[0] * o, p[1] + n[1] * o], [q[0] + n[0] * o, q[1] + n[1] * o], y0, y1, n, OPENING, wall, { z: kind });
}
/** The same, on the wall from p to q ([x, z]) looking along n ([nx, nz]). */
export function openingOn(B, p, q, n, y0, y1, kind, wall) {
  const o = 0.025;
  B.facadeQuad([p[0] + n[0] * o, p[1] + n[1] * o], [q[0] + n[0] * o, q[1] + n[1] * o], y0, y1, n, OPENING, wall, { z: kind });
}

/** Triangles [[x, y, z] × 3] with the stone's facade attributes, wound to face along n (one n for them all). */
export function stoneTris(B, tris, n, wall, style = STONE) {
  const pos = [];
  let y0 = Infinity, y1 = -Infinity, size = 0;
  for (let [a, b, c] of tris) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    if ((uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0) [b, c] = [c, b];
    for (const p of [a, b, c]) { pos.push(p[0], p[1], p[2]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    size = Math.max(size, Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz));
  }
  const g = new THREE.BufferGeometry(), k = pos.length / 3;
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const fa = new Float32Array(k * 4), col = new Float32Array(k * 3), gc = new THREE.Color(GLASS);
  for (let i = 0; i < k; i++) { fa.set([style, y1, y0, 1], i * 4); col.set([gc.r, gc.g, gc.b], i * 3); }
  g.setAttribute('facade', new THREE.BufferAttribute(fa, 4));
  g.setAttribute('facadeColor', new THREE.BufferAttribute(col, 3));
  g.userData.size = size;
  B.bucket(wall, { facade: true }).geos.push(g);
}

/** A flat-shaded quad or triangle (p3 = null) facing along n (any side: wound to face it). */
function plate(B, p0, p1, p2, p3, n, color, opts = {}) {
  B.face(p0, p1, p2, p3 ?? p2, n, color, { cast: true, ...opts });
}
const norm3 = (x, y, z) => { const L = Math.hypot(x, y, z) || 1; return [x / L, y / L, z / L]; };

/**
 * A pitched roof over a0..a1 × b0..b1 of the frame, its ridge along a at the middle of b: two slopes reaching `over`
 * out past the walls (and `overA` past the gable ends), with their undersides; the gable ends' triangles in stone.
 * ends: [a0 end, a1 end] gets a gable triangle. crest: a colour for a cresting strip along the ridge.
 */
export function gableRoof(B, F, a0, a1, b0, b1, eave, ridge, roofC, wall, { over = 0.35, overA = 0.3, ends = [true, true], crest = null } = {}) {
  const bm = (b0 + b1) / 2, half = (b1 - b0) / 2, s = (ridge - eave) / half, yo = eave - s * over;
  const A0 = a0 - overA, A1 = a1 + overA;
  const P3 = (a, b, y) => { const [x, z] = F.P(a, b); return [x, y, z]; };
  for (const sd of [-1, 1]) {
    const be = bm + sd * (half + over);
    const p0 = P3(A0, be, yo), p1 = P3(A1, be, yo), p2 = P3(A1, bm, ridge), p3 = P3(A0, bm, ridge);
    // the slope's normal: out along ±b and up
    const [vx, vz] = [F.vx * sd, F.vz * sd], n = norm3(vx * (ridge - eave), half, vz * (ridge - eave));
    plate(B, p0, p1, p2, p3, n, roofC, { size: Math.max(A1 - A0, half) });
    plate(B, p0, p1, p2, p3, [-n[0], -n[1], -n[2]], roofC, { cast: false, size: Math.max(A1 - A0, half) }); // (its underside, seen from the walk)
  }
  ends.forEach((on, i) => {
    if (!on) return;
    const a = i ? a1 : a0, sg = i ? 1 : -1;
    stoneTris(B, [[P3(a, b0, eave), P3(a, b1, eave), P3(a, bm, ridge)]], [F.ux * sg, 0, F.uz * sg], wall);
  });
  if (crest) fbox(B, F, (a0 + a1) / 2, bm, ridge - 0.05, ridge + 0.35, A1 - A0, 0.3, crest, { size: A1 - A0 });
}

/** A roof of triangles from each edge of the open polyline `pts` ([x, z], at height y) up to `apex` [x, y, z]. */
export function fanRoof(B, pts, y, apex, roofC) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = [pts[i][0], y, pts[i][1]], q = [pts[i + 1][0], y, pts[i + 1][1]];
    const ux = q[0] - p[0], uz = q[2] - p[2], vx = apex[0] - p[0], vy = apex[1] - p[1], vz = apex[2] - p[2];
    let n = norm3(-uz * vy, uz * vx - ux * vz, ux * vy); // (u × v with u level)
    if (n[1] < 0) n = [-n[0], -n[1], -n[2]];
    plate(B, p, q, apex, null, n, roofC);
  }
}

/** A cone (`sides` flats) standing on (x, y0, z), radius r, h tall, turned by rot. */
export function spire(B, x, y0, z, r, h, sides, color, rot = 0) {
  B.geometry(cone(sides), place(x, y0 + h / 2, z, r, h, r, rot), color);
}
/** A pinnacle on (x, y0, z): a square shaft w wide, then its spike; h tall in all. */
export function pinnacle(B, x, y0, z, w, h, color, cap = color, rot = 0) {
  const sh = h * 0.42;
  B.obox(x, y0 + sh / 2, z, w, sh, w, rot, color, { size: h });
  B.geometry(GEO.pyramid, place(x, y0 + sh + (h - sh) / 2, z, w * 1.05, h - sh, w * 1.05, rot), cap);
}
/** An octagonal shaft (coursed stone) round (a, b) of the frame, radius r, y0..y1. */
export function octShaft(B, F, a, b, r, y0, y1, wall, roof) {
  mass(B, ngon(F, a, b, r, 8), y0, y1, wall, roof);
}

/**
 * A buttress against the face `side` of the frame at s along it (the face's plane at `at`): w wide, out d from the
 * wall, its full depth to y1 and a thinner upper stage to y2, a sloped cap; and a pinnacle on it to `pin` metres
 * above y2 (0: none).
 */
export function buttress(B, F, side, at, s, y1, y2, w, d, wall, pin = 0) {
  const n = side[0] === '-' ? -1 : 1, onA = side[1] === 'a';
  const put = (dd, y0, y1_, color) => {
    const off = at + n * dd / 2;
    if (onA) fbox(B, F, off, s, y0, y1_, dd, w, color, { size: y2 });
    else fbox(B, F, s, off, y0, y1_, w, dd, color, { size: y2 });
  };
  put(d, 0, y1, wall);
  put(d * 0.62, y1, y2, wall);
  const [x, z] = onA ? F.P(at + n * d * 0.31, s) : F.P(s, at + n * d * 0.31);
  if (pin > 0) pinnacle(B, x, y2, z, Math.min(w, d * 0.62) * 0.9, pin, wall, wall, F.rot);
  else B.geometry(GEO.pyramid, place(x, y2 + 0.45, z, onA ? d * 0.62 : w, 0.9, onA ? w : d * 0.62, F.rot), wall);
}

/** A crenellated parapet round the rectangle a0..a1 × b0..b1 (its top at y + h): a coping and merlons. */
export function parapet(B, F, a0, a1, b0, b1, y, h, wall, { merlon = 0.9, gap = 0.7, t = 0.45 } = {}) {
  const run = (aA, bA, aB, bB) => {
    const L = Math.hypot(aB - aA, bB - bA), n = Math.max(1, Math.floor((L + gap) / (merlon + gap)));
    const step = L / n;
    for (let k = 0; k < n; k++) {
      const m = (k + 0.5) / n, a = aA + (aB - aA) * m, b = bA + (bB - bA) * m;
      const alongA = Math.abs(aB - aA) > Math.abs(bB - bA);
      fbox(B, F, a, b, y + h * 0.45, y + h, alongA ? step - gap : t, alongA ? t : step - gap, wall, { size: L });
    }
    fbox(B, F, (aA + aB) / 2, (bA + bB) / 2, y, y + h * 0.45, Math.max(Math.abs(aB - aA), t), Math.max(Math.abs(bB - bA), t), wall, { size: L });
  };
  const i = t / 2;
  run(a0, b0 + i, a1, b0 + i); run(a0, b1 - i, a1, b1 - i);
  run(a0 + i, b0 + t, a0 + i, b1 - t); run(a1 - i, b0 + t, a1 - i, b1 - t);
}

/** A cross on (x, y0, z), h tall, facing along the frame's a. */
function cross(B, F, x, y0, z, h, color) {
  B.obox(x, y0 + h / 2, z, 0.22, h, 0.22, F.rot, color, { size: h });
  B.obox(x, y0 + h * 0.68, z, 0.22, 0.22, h * 0.62, F.rot, color, { size: h });
}

// ---------------------------------------------------------------------------------------------------------------
// Fourth Presbyterian Church (OSM way 129575948): a from the Michigan front westward, b from the south (courtyard)
// wall northward to Delaware Pl. The porch's frontispiece projects 3.6 m onto Michigan, the tower takes the
// south-east corner (a, b 0–6.3), a stair block the north-east corner.
const FOURTH = { id: 129575948, wall: '#a9a395', roof: '#575e6b', H: 26 };
function fourth(B, b) {
  const F = groundFrame(149.7, -1460.3, -43.8, 0.7);
  const W = FOURTH.wall, R = slate(FOURTH.roof);
  const EAVE = 14.5, RIDGE = 25.5, N0 = 1.9, N1 = 20.0;
  mass(B, b.o, 0, PLINTH, W, W); // the plinth, on the footprint itself: the steps up to the doors, the buttresses' bases
  // the nave and its roof (the east gable stands behind the frontispiece; the west one over the chancel)
  mass(B, rect(F, 0.4, 49.6, N0, N1), PLINTH - 0.1, EAVE, W, R);
  gableRoof(B, F, 0.4, 49.6, N0, N1, EAVE, RIDGE, R, W, { ends: [true, true] });
  mass(B, rect(F, 49.4, 51.6, 6.4, 21.5), PLINTH - 0.1, 10, W, R); // the chancel's end
  mass(B, rect(F, 51.5, 56.5, 16.1, 21.5), PLINTH - 0.1, 9, W, R);
  mass(B, rect(F, -0.3, 6.6, 17.8, 22.0), PLINTH - 0.1, 12.5, W, R); // the stair block on the Delaware corner
  parapet(B, F, -0.3, 6.6, 17.8, 22.0, 12.5, 1.0, W);
  // side windows between the buttresses (both sides), the buttresses stepped and capped
  for (let k = 0; k < 9; k++) {
    const a = 11.4 + k * 5.1;
    if (a < 48) for (const [side, at] of [['-b', N0], ['+b', N1]]) buttress(B, F, side, at, a, 8.5, 12.8, 1.2, 1.3, W);
    const wa = a - 2.55;
    if (wa > 7.2 && wa < 48.5) {
      opening(B, F, '-b', N0, wa - 1.3, wa + 1.3, 4.2, 12.4, LANCET, W);
      opening(B, F, '+b', N1, wa - 1.3, wa + 1.3, 4.2, 12.4, LANCET, W);
    }
  }
  // the frontispiece on Michigan: walls to 17 m, its own gable to the nave's ridge line, the great window over the
  // portal, pinnacled corner buttresses, a cross on the apex
  const FA0 = -3.6, FA1 = 0.6, FB0 = 3.8, FB1 = 17.6, FE = 17, FR = 24, fm = (FB0 + FB1) / 2;
  mass(B, rect(F, FA0, FA1, FB0, FB1), PLINTH - 0.1, FE, W, R);
  gableRoof(B, F, FA0, FA1, FB0, FB1, FE, FR, R, W, { ends: [true, false], overA: 0.15, over: 0.25 });
  opening(B, F, '-a', FA0, fm - 3.2, fm + 3.2, 7.2, 19.5, LANCET, W);
  opening(B, F, '-a', FA0, fm - 1.7, fm + 1.7, PLINTH, 6.3, DOOR, W);
  fbox(B, F, FA0 - 0.25, fm, 6.3, 6.9, 0.5, 4.4, W); // (the hood over the door)
  for (const bb of [FB0 + 0.6, FB1 - 0.6]) {
    fbox(B, F, FA0 + 0.5, bb, 0, 19.5, 1.3, 1.2, W, { size: 20 });
    const [x, z] = F.P(FA0 + 0.5, bb);
    pinnacle(B, x, 19.5, z, 1.0, 5.5, W, W, F.rot);
  }
  const [cx, cz] = F.P(FA0, fm);
  cross(B, F, cx, FR - 0.2, cz, 2.2, W);
  // the bell tower on the south-east corner: its shaft, a lancet, corner buttresses, the louvred belfry, corner
  // pinnacles and the tall octagonal spire
  const T0 = 0, T1 = 6.3, tm = (T0 + T1) / 2, TS = 28, TB = 35;
  mass(B, rect(F, T0, T1, T0, T1), 0, TB, W, W);
  // (its east face shows only south of the frontispiece, b 0–3.8, up to the frontispiece's eaves)
  opening(B, F, '-a', T0, 1.25, 2.55, 11, 16.5, LANCET, W);
  opening(B, F, '-b', T0, tm - 0.65, tm + 0.65, 13, 20.5, LANCET, W);
  for (const side of ['-a', '-b']) {
    for (const s of [tm - 1.35, tm + 1.35]) opening(B, F, side, T0, s - 0.6, s + 0.6, TS + 0.8, TB - 1.2, BELFRY, W);
    buttress(B, F, side, T0, T0 + 0.45, 18, 26, 0.9, 0.8, W);
  }
  buttress(B, F, '-b', T0, T1 - 0.45, 18, 26, 0.9, 0.8, W);
  fbox(B, F, tm, tm, TS - 0.5, TS, T1 - T0 + 0.6, T1 - T0 + 0.6, W); // (the belfry's sill course)
  fbox(B, F, tm, tm, TB, TB + 0.9, T1 - T0 + 0.5, T1 - T0 + 0.5, W); // (and its cornice)
  for (const [pa, pb] of [[T0 + 0.5, T0 + 0.5], [T1 - 0.5, T0 + 0.5], [T1 - 0.5, T1 - 0.5], [T0 + 0.5, T1 - 0.5]]) {
    const [x, z] = F.P(pa, pb);
    pinnacle(B, x, TB + 0.9, z, 0.75, 6.5, W, W, F.rot);
  }
  const [sx, sz] = F.P(tm, tm);
  spire(B, sx, TB + 0.9, sz, 2.5, 22, 8, W, F.rot);
  cross(B, F, sx, TB + 22.5, sz, 1.6, W);
  return { top: RIDGE, solid: EAVE, boxes: [{ ring: rect(F, T0, T1, T0, T1), top: TB + 24 }] };
}

// The cloister walk along Michigan in front of Fourth Presbyterian's courtyard, and its north side under the church
// (OSM way 1283045486): a low stone arcade, open arches on every long face, a flat roof behind a coping.
const CLOISTER = { id: 1283045486, wall: '#a9a395', roof: '#a9a395', H: 6 };
function cloister(B, b) {
  const W = CLOISTER.wall, ring = b.o, top = 5.4;
  mass(B, ring, 0, top, W, WINTER ? '#e9ebf2' : '#8f8a80');
  arcadeFaces(B, ring, SLAB_H, 3.9, 3.1, ARCH, W);
  return { top, solid: top };
}
/** Openings of `kind` along every long outward face of a ring, about `bay` m apart, y0..y1 up. */
export function arcadeFaces(B, ring, y0, y1, bay, kind, wall, minLen = 7, fill = 0.66) {
  let area = 0;
  for (let i = 0; i < ring.length; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length]; area += ax * bz - bx * az; }
  const s = area > 0 ? 1 : -1;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
    if (L < minLen) continue;
    const tx = (bx - ax) / L, tz = (bz - az) / L, n = [s * tz, -s * tx]; // (outward)
    const k = Math.max(1, Math.round((L - 1.5) / bay)), step = (L - 1.5) / k, w = step * fill;
    for (let j = 0; j < k; j++) {
      const t = 0.75 + step * (j + 0.5);
      openingOn(B, [ax + tx * (t - w / 2), az + tz * (t - w / 2)], [ax + tx * (t + w / 2), az + tz * (t + w / 2)], n, y0, y1, kind, wall);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// St. James Episcopal Cathedral (OSM way 1424905322): a east from the tower's west face on Wabash, b south from its
// Huron front. The tower a 0–7.1, b 0–6.1; the great gable a 7.2–31.2 on b 4.6; the east wing a 31.3–48.6 brought
// forward to b −1; the stair turret on its east side; the hall behind (a 46–61, b 24–43).
const STJAMES = { id: 1424905322, wall: '#c9b48b', roof: '#5d6866', H: 27 };
function stJames(B, b) {
  const F = groundFrame(-36.1, -1004.8, 1, 0);
  const W = STJAMES.wall, R = slate(STJAMES.roof), DARK = '#514c47';
  mass(B, b.o, 0, PLINTH, W, W);
  // the nave under the great gable, and the east wing's gable beside it (their ridges run north–south: G is the frame
  // turned so its a runs south, its b west)
  const G = groundFrame(...F.P(0, 0), F.vx, F.vz);
  const NA0 = 1.7, NA1 = 31.2, NB0 = 5.7, NB1 = 26.2, NE = 12.5, NR = 27;
  mass(B, rect(F, NA0, NA1, NB0, NB1), PLINTH - 0.1, NE, W, R);
  gableRoof(B, G, NB0, NB1, -NA1, -NA0, NE, NR, R, W);
  const EA0 = 31.3, EA1 = 48.6, EB0 = -0.1, EB1 = 31.5, EE = 12, ER = 21.5;
  mass(B, rect(F, EA0, EA1, EB0, EB1), PLINTH - 0.1, EE, W, R);
  gableRoof(B, G, EB0, EB1, -EA1, -EA0, EE, ER, R, W);
  // the great window over the two doors on Huron; the east wing's window over its door
  const gm = (7.2 + NA1) / 2;
  opening(B, F, '-b', NB0, gm - 4.0, gm + 4.0, 6.0, 21.4, LANCET, W);
  for (const a of [gm - 4.6, gm + 4.6]) opening(B, F, '-b', NB0, a - 1.2, a + 1.2, PLINTH, 4.8, DOOR, W);
  const em = (EA0 + EA1) / 2;
  opening(B, F, '-b', EB0, em - 2.2, em + 2.2, 5.2, 16.2, LANCET, W);
  opening(B, F, '-b', EB0, em - 1.0, em + 1.0, PLINTH, 4.4, DOOR, W);
  // pinnacled buttresses at the gables' corners
  buttress(B, F, '-b', NB0, NA1 - 0.7, 12, 19, 1.3, 1.1, W, 5);
  for (const a of [EA0 + 0.7, EA1 - 0.7]) buttress(B, F, '-b', EB0, a, 11, 16.5, 1.3, 0.9, W, 4.5);
  // the west wall's lancets on Wabash between its buttresses
  for (const bb of [10.4, 15.8, 21.2]) buttress(B, F, '-a', NA0, bb, 7, 10.5, 1.0, 1.0, W);
  for (const bb of [7.8, 13.1, 18.5, 23.6]) opening(B, F, '-a', NA0, bb - 1.05, bb + 1.05, 3.6, 10.6, LANCET, W);
  for (const bb of [6, 12, 18, 24]) opening(B, F, '+a', EA1, bb - 1.0, bb + 1.0, 3.6, 10.2, LANCET, W);
  // the stair turret on the east side, and the hall behind
  octShaft(B, F, 49.6, 14.8, 3.0, PLINTH - 0.1, 17, W, W);
  const [tx, tz] = F.P(49.6, 14.8);
  spire(B, tx, 17, tz, 3.25, 6.5, 8, R);
  mass(B, [F.P(46.1, 31.6), F.P(49.6, 24.3), F.P(56.8, 23.9), F.P(56.9, 27.9), F.P(59.5, 27.8), F.P(59.9, 40.1), F.P(60.8, 40.1), F.P(60.8, 42.8), F.P(46.7, 42.7)], PLINTH - 0.1, 10, W, WINTER ? '#e9ebf2' : '#8d8576');
  // the tower: a door, a lancet, belfry louvres, corner buttresses; a dark battlemented top, dark corner pinnacles
  const T1 = 7.1, T2 = 6.1, TT = 27;
  mass(B, rect(F, 0, T1, 0, T2), 0, TT, W, W);
  opening(B, F, '-b', 0, T1 / 2 - 0.95, T1 / 2 + 0.95, PLINTH, 4.3, DOOR, W);
  for (const [side, at, w] of [['-b', 0, T1], ['-a', 0, T2]]) {
    opening(B, F, side, at, w / 2 - 0.75, w / 2 + 0.75, 7.2, 13.2, LANCET, W);
    for (const s of [w / 2 - 1.25, w / 2 + 1.25]) opening(B, F, side, at, s - 0.62, s + 0.62, 18.2, 25.2, BELFRY, W);
  }
  for (const s of [0.45, T1 - 0.45]) buttress(B, F, '-b', 0, s, 14, 22, 0.9, 0.9, W);
  for (const s of [0.45, T2 - 0.45]) buttress(B, F, '-a', 0, s, 14, 22, 0.9, 0.9, W);
  fbox(B, F, T1 / 2, T2 / 2, TT - 0.6, TT, T1 + 0.5, T2 + 0.5, W);
  parapet(B, F, -0.2, T1 + 0.2, -0.2, T2 + 0.2, TT, 1.3, DARK, { merlon: 0.7, gap: 0.55, t: 0.4 });
  for (const [pa, pb] of [[0.1, 0.1], [T1 - 0.1, 0.1], [T1 - 0.1, T2 - 0.1], [0.1, T2 - 0.1]]) {
    const [x, z] = F.P(pa, pb);
    B.geometry(CYL8, place(x, TT + 2, z, 0.5, 4, 0.5), DARK);
    spire(B, x, TT + 4, z, 0.55, 3.4, 8, DARK);
  }
  return { top: NR, solid: NE, boxes: [{ ring: rect(F, 0, T1, 0, T2), top: TT + 8 }] };
}

// ---------------------------------------------------------------------------------------------------------------
// The Chapel of St. James (OSM relation 17595281): a east from the Rush St front, b south toward Pearson. The nave
// a 2–33 between b −6.6 and 6, its west gable carrying the rose; the gabled portal projecting to a 0; octagonal
// turrets on the front corners; the apse round the east end.
const CHAPEL = { id: 17595281, wall: '#cdc5b1', roof: '#56606d', H: 30 };
const COPPER = '#7fae98';
function chapel(B, b) {
  const F = groundFrame(25.6, -1332, 1, 0);
  const W = CHAPEL.wall, R = slate(CHAPEL.roof);
  mass(B, b.o, 0, PLINTH, W, W);
  const A0 = 2.0, A1 = 33.0, B0 = -6.6, B1 = 6.0, E = 20, RD = 29.5, bm = (B0 + B1) / 2;
  mass(B, rect(F, A0, A1, B0, B1), PLINTH - 0.1, E, W, R);
  gableRoof(B, F, A0, A1, B0, B1, E, RD, R, W, { ends: [true, false], overA: 0.2, crest: COPPER });
  // the west front: the rose under a row of little lancets in the gable, over the portal
  opening(B, F, '-a', A0, bm - 4.3, bm + 4.3, 12.8, 21.4, ROSE, W);
  for (let k = -2; k <= 2; k++) opening(B, F, '-a', A0, bm + k * 1.15 - 0.38, bm + k * 1.15 + 0.38, 22.6, 25.2 - Math.abs(k) * 0.55, LANCET, W);
  fbox(B, F, A0 - 0.25, bm, 21.6, 22.2, 0.5, B1 - B0 - 1, W); // (the gallery's sill)
  const PB0 = -2.6, PB1 = 3.0;
  mass(B, rect(F, 0, A0 + 0.1, PB0, PB1), PLINTH - 0.1, 9, W, R);
  gableRoof(B, F, 0, A0 + 0.1, PB0, PB1, 9, 12.6, R, W, { ends: [true, false], over: 0.2, overA: 0.15 });
  opening(B, F, '-a', 0, (PB0 + PB1) / 2 - 1.6, (PB0 + PB1) / 2 + 1.6, PLINTH, 7.6, DOOR, W);
  for (const bb of [-6.85, 6.2]) {
    octShaft(B, F, 2.9, bb, 1.7, PLINTH - 0.1, 27, W, W);
    const [x, z] = F.P(2.9, bb);
    spire(B, x, 27, z, 1.8, 8, 8, W, F.rot);
  }
  // the long sides: tall lancets between pinnacled buttresses
  const bays = [7.05, 11.7, 16.25, 20.85, 25.65, 30.15];
  for (const [side, at] of [['-b', B0], ['+b', B1]]) {
    for (const a of bays) buttress(B, F, side, at, a, 13, 19.5, 1.1, 1.6, W, 5.5);
    for (let k = 0; k < bays.length; k++) {
      const a = k ? (bays[k - 1] + bays[k]) / 2 : 4.8;
      opening(B, F, side, at, a - 1.3, a + 1.3, 4.6, 18.6, LANCET, W);
    }
    opening(B, F, side, at, 31.6 - 0.6, 31.6 + 0.6, 4.6, 18.6, LANCET, W);
  }
  // the apse: five faces round the east end, a lancet in each, its roof fanned up to the ridge's end
  const apse = [[33, -6.7], [36, -5.4], [37.9, -2.3], [37.9, 1.1], [36.2, 4.3], [33, 5.9]].map(([a, bb]) => F.P(a, bb));
  mass(B, [...apse], PLINTH - 0.1, E, W, R);
  for (let i = 0; i + 1 < apse.length; i++) {
    const [ax, az] = apse[i], [bx, bz] = apse[i + 1], L = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / L, tz = (bz - az) / L;
    const n = [tz, -tx], mx = (ax + bx) / 2, mz = (az + bz) / 2, w = Math.min(1.9, L * 0.55);
    const [cx, cz] = F.P(33, bm), out = (mx - cx) * n[0] + (mz - cz) * n[1] > 0 ? 1 : -1;
    openingOn(B, [mx - tx * w / 2, mz - tz * w / 2], [mx + tx * w / 2, mz + tz * w / 2], [n[0] * out, n[1] * out], 4.6, 18, LANCET, W);
  }
  const [ax, az] = F.P(33, bm);
  fanRoof(B, apse, E, [ax, RD, az], R);
  // the flèche over the east end of the ridge
  const [fx, fz] = F.P(27.5, bm);
  B.geometry(CYL8, place(fx, RD + 1.8, fz, 1.1, 4, 1.1, F.rot), COPPER);
  spire(B, fx, RD + 3.8, fz, 1.15, 11, 8, COPPER, F.rot);
  return { top: RD, solid: E, boxes: [{ ring: rect(F, 26, 29, bm - 1.5, bm + 1.5), top: RD + 15 }] };
}

// ---------------------------------------------------------------------------------------------------------------
// The old Unity Church on Washington Square (OSM way 210717495): a east from the Dearborn front, b south from Walton.
// The spire tower on the corner (a, b 0–8), the gabled front b 8–16.6, the porch set back (a 4.3) and the little tower
// (b 21.4–26.7) at the south end of the front; the nave behind, a 8–42.5.
const UNITY = { id: 210717495, wall: '#ceba92', roof: '#5c606b', H: 22 };
function unity(B, b) {
  const F = groundFrame(-282.7, -1560.8, 1, 0);
  const W = UNITY.wall, R = slate(UNITY.roof), SPIRE = slate('#4b4e58'), CU = '#83b9a6';
  mass(B, b.o, 0, PLINTH, W, W);
  const NA0 = 7.9, NA1 = 42.4, NB0 = 0.9, NB1 = 25.0, NE = 11, NR = 22.5;
  mass(B, rect(F, NA0, NA1, NB0, NB1), PLINTH - 0.1, NE, W, R);
  gableRoof(B, F, NA0, NA1, NB0, NB1, NE, NR, R, W);
  for (let a = 11; a < 41; a += 5.6) buttress(B, F, '-b', NB0, a, 6.5, 9.5, 1.0, 1.0, W);
  for (let a = 13.8; a < 41; a += 5.6) opening(B, F, '-b', NB0, a - 1.1, a + 1.1, 3.4, 9.6, LANCET, W);
  // the gabled front with its pointed window over the door, and the porch beside it
  const GB0 = 8.0, GB1 = 16.6, gm = (GB0 + GB1) / 2;
  mass(B, rect(F, 0.05, NA0 + 0.2, GB0, GB1), PLINTH - 0.1, 13, W, R);
  gableRoof(B, F, 0.05, NA0 + 0.2, GB0, GB1, 13, 19, R, W, { ends: [true, false], over: 0.25, overA: 0.2 });
  opening(B, F, '-a', 0.05, gm - 2.2, gm + 2.2, 5.0, 15.4, LANCET, W);
  opening(B, F, '-a', 0.05, gm - 1.2, gm + 1.2, PLINTH, 4.6, DOOR, W);
  mass(B, rect(F, 4.4, NA0 + 0.2, GB1 - 0.1, 21.5), PLINTH - 0.1, 9, W, R);
  opening(B, F, '-a', 4.4, 17.8, 20.2, PLINTH, 4.4, DOOR, W);
  // the little tower: a rose high on its front, a parapet and copper-capped pinnacles
  const LA0 = 0.4, LA1 = 7.7, LB0 = 21.4, LB1 = 26.6, LT = 19;
  mass(B, rect(F, LA0, LA1, LB0, LB1), 0, LT, W, W);
  opening(B, F, '-a', LA0, (LB0 + LB1) / 2 - 1.7, (LB0 + LB1) / 2 + 1.7, 11.4, 14.8, ROSE, W);
  opening(B, F, '-a', LA0, (LB0 + LB1) / 2 - 0.7, (LB0 + LB1) / 2 + 0.7, 4.5, 9.5, LANCET, W);
  parapet(B, F, LA0 - 0.2, LA1 + 0.2, LB0 - 0.2, LB1 + 0.2, LT, 1.1, W, { merlon: 0.6, gap: 0.45, t: 0.35 });
  for (const [pa, pb] of [[LA0, LB0], [LA1, LB0], [LA1, LB1], [LA0, LB1]]) {
    const [x, z] = F.P(pa, pb);
    B.obox(x, LT + 1.6, z, 0.8, 3.2, 0.8, F.rot, W);
    B.geometry(GEO.pyramid, place(x, LT + 4.0, z, 0.95, 1.6, 0.95, F.rot), CU);
  }
  // the spire tower: lancet, three quatrefoils, the rose; the pierced parapet, copper-capped pinnacles; the slate
  // spire with a lucarne on each face
  const S = 8.0, sm = S / 2, ST = 26;
  mass(B, rect(F, 0, S, 0, S), 0, ST, W, W);
  for (const [side, at] of [['-a', 0], ['-b', 0]]) {
    opening(B, F, side, at, sm - 0.8, sm + 0.8, 6.5, 12.5, LANCET, W);
    for (const s of [-1.6, 0, 1.6]) opening(B, F, side, at, sm + s - 0.55, sm + s + 0.55, 14.2, 15.3, ROSE, W);
    opening(B, F, side, at, sm - 2.0, sm + 2.0, 17.3, 21.3, ROSE, W);
  }
  for (const [side, at] of [['-a', 0], ['-b', 0]]) for (const s of [0.45, S - 0.45]) buttress(B, F, side, at, s, 12, 20, 0.9, 0.8, W);
  fbox(B, F, sm, sm, ST - 0.4, ST + 0.2, S + 0.7, S + 0.7, W);
  parapet(B, F, -0.3, S + 0.3, -0.3, S + 0.3, ST + 0.2, 1.4, W, { merlon: 0.45, gap: 0.5, t: 0.4 });
  for (const [pa, pb] of [[0, 0], [S, 0], [S, S], [0, S]]) {
    const [x, z] = F.P(pa, pb);
    B.obox(x, ST + 2.1, z, 1.0, 4.2, 1.0, F.rot, W);
    B.geometry(GEO.pyramid, place(x, ST + 5.2, z, 1.15, 2.0, 1.15, F.rot), CU);
  }
  const [sx, sz] = F.P(sm, sm), SB = ST + 0.6, SH = 24;
  spire(B, sx, SB, sz, sm * 0.86, SH, 8, SPIRE, F.rot);
  for (const [side, da, db] of [['-a', -1, 0], ['-b', 0, -1], ['+a', 1, 0], ['+b', 0, 1]]) {
    // a lucarne: a little gabled box out of the spire's face, copper trim, louvred
    const off = sm * 0.86 * 0.62, la = sm + da * off, lb = sm + db * off, y0 = SB + 3.2;
    const alongA = da === 0;
    fbox(B, F, la, lb, y0, y0 + 2.6, alongA ? 1.5 : 1.8, alongA ? 1.8 : 1.5, SPIRE);
    const [lx, lz] = F.P(la + da * 0.5, lb + db * 0.5);
    B.geometry(GEO.pyramid, place(lx, y0 + 3.3, lz, alongA ? 1.7 : 1.0, 1.4, alongA ? 1.0 : 1.7, F.rot), CU);
    opening(B, F, side, side[1] === 'a' ? la + da * 0.9 : lb + db * 0.9, (alongA ? la : lb) - 0.5, (alongA ? la : lb) + 0.5, y0 + 0.2, y0 + 2.3, BELFRY, W);
  }
  cross(B, F, sx, SB + SH - 0.3, sz, 1.8, CU);
  return { top: NR, solid: NE, boxes: [{ ring: rect(F, 0, S, 0, S), top: SB + SH + 2 }] };
}

// The old Quigley seminary round the chapel (OSM way 144015992) and Fourth Presbyterian's parish house round the
// courtyard (143771528): ordinary buildings, in their own grey stone and their real height (city.js draws them).
const SEMINARY = { id: 144015992, wall: '#c9c1ad', H: 17 };
const PARISH = { id: 143771528, wall: '#a9a395', H: 15 };

/** By OSM id: { wall, roof, H (the height the city uses for it), noShops, build(B, b) → { top, boxes } }. */
export const CHURCHES = new Map([
  [FOURTH.id, { ...FOURTH, noShops: true, build: fourth }],
  [CLOISTER.id, { ...CLOISTER, noShops: true, build: cloister }],
  [STJAMES.id, { ...STJAMES, noShops: true, build: stJames }],
  [CHAPEL.id, { ...CHAPEL, noShops: true, build: chapel }],
  [UNITY.id, { ...UNITY, noShops: true, build: unity }],
  [SEMINARY.id, { ...SEMINARY, noShops: true }],
  [PARISH.id, { ...PARISH, noShops: true }],
]);
