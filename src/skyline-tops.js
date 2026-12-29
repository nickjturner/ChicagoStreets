// skyline-tops.js — two towers whose tops are their signature, drawn by OSM id (signature.js) on the bake's own
// building:parts (they stay ordinary OSM buildings: collider, occluder, stand-in, shop fronts):
//   • 35 East Wacker, the old Jewelers' Building (1926): cream terracotta. The 24-storey base, a round domed
//     tempietto on each corner of its roof; the tower over it to the 40th floor, small domed turrets on its corners,
//     and on top the big drum ringed with columns under the ribbed dome and its lantern (the OSM round part);
//   • 150 N Michigan (1984): white bands and dark ribbon windows on a square split corner to corner (OSM's two
//     halves and the slot between them), its top sliced off by one plane sloping from the north-west corner down to
//     the south-east one, so from Millennium Park the top reads as the big glass diamond, a cleft down its middle.
// Both tops stand far above the chase camera (they're never seen from above), so they're kept to their silhouettes
// and big lit shapes: about 1.8k and 0.6k triangles.
import * as THREE from 'three';
import { GEO, place } from './builder.js';
import { WINTER } from './calendar.js';
import { STONE as STONE_STYLE, OPENING as OPENING_STYLE } from './churches.js';

const CYL12 = new THREE.CylinderGeometry(1, 1, 1, 12), CYL16 = new THREE.CylinderGeometry(1, 1, 1, 16);
const DOME = new THREE.SphereGeometry(1, 16, 5, 0, Math.PI * 2, 0, Math.PI / 2);
const ring = (cx, cz, r, n, turn = 0) => Array.from({ length: n }, (_, i) => [cx + Math.cos(turn + (i * 2 * Math.PI) / n) * r, cz + Math.sin(turn + (i * 2 * Math.PI) / n) * r]);
const centroid = (o) => o.reduce((a, [x, z]) => [a[0] + x / o.length, a[1] + z / o.length], [0, 0]);

// --- 35 East Wacker -----------------------------------------------------------------------------------------------
export const JEWELERS_BLDG = 124865488;
const TERRA = '#e2d4b6', TERRA_SH = '#d1c19f', GLASS = '#5d6779';

/** A round domed tempietto on (x, y, z): r its colonnade, h the columns' height. */
function tempietto(B, x, y, z, r, h, wall) {
  B.geometry(CYL12, place(x, y + 0.7, z, r + 0.6, 1.4, r + 0.6), wall); // (its base)
  B.geometry(CYL12, place(x, y + 1.4 + h / 2, z, r * 0.62, h, r * 0.62), '#6f6a62'); // (the dark cella behind)
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * Math.PI * 2, cx = x + Math.cos(t) * r, cz = z + Math.sin(t) * r;
    B.box(cx - 0.2, y + 1.4, cz - 0.2, cx + 0.2, y + 1.4 + h, cz + 0.2, wall, { size: h });
  }
  B.geometry(CYL12, place(x, y + 1.4 + h + 0.4, z, r + 0.35, 0.8, r + 0.35), wall);
  B.geometry(DOME, place(x, y + 2.2 + h, z, r + 0.1, r * 0.95, r + 0.1), TERRA_SH);
  B.geometry(GEO.cone6, place(x, y + 2.2 + h + r * 0.95 + 0.5, z, 0.25, 1.0, 0.25), wall);
}

function jewelers(B, b, { part }) {
  const base = b.parts?.[2]?.o ?? b.o, tower = b.parts?.[0]?.o, round = b.parts?.[1]?.o;
  if (!tower || !round) return null;
  const BASE = 88.4, SHAFT = 137, facade = { style: 1, color: GLASS }, roof = WINTER ? '#e9ebf2' : '#bfb196';
  B.building({ outer: part(2) ?? base, holes: [] }, 0, BASE, TERRA, facade, roof);
  // the base's cornice and the balustrade round its roof
  const [bx0, bx1, bz0, bz1] = [Math.min(...base.map((p) => p[0])), Math.max(...base.map((p) => p[0])), Math.min(...base.map((p) => p[1])), Math.max(...base.map((p) => p[1]))];
  B.box(bx0 - 0.7, BASE - 1.6, bz0 - 0.7, bx1 + 0.7, BASE - 0.5, bz1 + 0.7, TERRA_SH, { size: 50 });
  for (const [x0, z0, x1, z1] of [[bx0, bz0, bx1, bz0 + 0.5], [bx0, bz1 - 0.5, bx1, bz1], [bx0, bz0, bx0 + 0.5, bz1], [bx1 - 0.5, bz0, bx1, bz1]]) B.box(x0, BASE, z0, x1, BASE + 1.3, z1, TERRA, { size: 50 });
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const x = sx > 0 ? bx1 - 5.2 : bx0 + 5.2, z = sz > 0 ? bz1 - 5.2 : bz0 + 5.2;
    tempietto(B, x, BASE, z, 2.9, 7.4, TERRA);
  }
  // the tower to the 40th floor, its cornice, the turrets on its corners
  B.building({ outer: part(0) ?? tower, holes: [] }, BASE, SHAFT, TERRA, facade, roof);
  const [tx0, tx1, tz0, tz1] = [Math.min(...tower.map((p) => p[0])), Math.max(...tower.map((p) => p[0])), Math.min(...tower.map((p) => p[1])), Math.max(...tower.map((p) => p[1]))];
  B.box(tx0 - 0.6, SHAFT - 1.4, tz0 - 0.6, tx1 + 0.6, SHAFT - 0.3, tz1 + 0.6, TERRA_SH, { size: 30 });
  for (const x of [tx0 + 1.5, tx1 - 1.5]) for (const z of [tz0 + 1.5, tz1 - 1.5]) {
    B.box(x - 1.4, SHAFT, z - 1.4, x + 1.4, SHAFT + 8.5, z + 1.4, TERRA, { size: 10 });
    B.geometry(CYL12, place(x, SHAFT + 9.1, z, 1.1, 1.2, 1.1), TERRA_SH);
    B.geometry(DOME, place(x, SHAFT + 9.7, z, 1.1, 1.3, 1.1), TERRA_SH);
    B.geometry(GEO.cone6, place(x, SHAFT + 11.4, z, 0.22, 1.0, 0.22), TERRA);
  }
  // the crowning drum (the OSM round part): windows between engaged columns, the entablature, the dome, its lantern
  const [cx, cz] = centroid(round);
  // (the OSM part is the drum's core; the colonnade round it stands wider, as wide as the tower allows)
  const R = Math.min(Math.max(...round.map(([x, z]) => Math.hypot(x - cx, z - cz))) + 1.4, (tx1 - tx0) / 2 - 3.2, (tz1 - tz0) / 2 - 3.2);
  const D0 = SHAFT + 0.6, D1 = 149.6, drumRing = ring(cx, cz, R - 0.7, 16, Math.PI / 16);
  B.box(cx - R - 0.8, SHAFT, cz - R - 0.8, cx + R + 0.8, D0, cz + R + 0.8, TERRA_SH, { size: 16 }); // (its podium)
  B.building({ outer: drumRing, holes: [] }, D0, D1, TERRA, { style: STONE_STYLE, color: GLASS }, roof);
  for (let i = 0; i < 16; i++) { // a tall arched window in every face of the drum, a column on every joint
    const [ax, az] = drumRing[i], [bx, bz] = drumRing[(i + 1) % 16], mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const L = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / L, tz = (bz - az) / L, nx = (mx - cx) / Math.hypot(mx - cx, mz - cz), nz = (mz - cz) / Math.hypot(mx - cx, mz - cz);
    if (i % 2 === 0) B.facadeQuad([mx - tx * 0.62 + nx * 0.03, mz - tz * 0.62 + nz * 0.03], [mx + tx * 0.62 + nx * 0.03, mz + tz * 0.62 + nz * 0.03], D0 + 2.2, D1 - 2.6, [nx, nz], OPENING_STYLE, TERRA, { z: 5 });
    const t = (i / 16) * Math.PI * 2, x = cx + Math.cos(t) * (R - 0.1), z = cz + Math.sin(t) * (R - 0.1);
    B.box(x - 0.4, D0, z - 0.4, x + 0.4, D1 - 0.3, z + 0.4, TERRA_SH, { size: 12 });
  }
  B.geometry(CYL16, place(cx, D1 + 0.7, cz, R + 0.5, 1.4, R + 0.5), TERRA_SH);
  B.geometry(CYL16, place(cx, D1 + 2.0, cz, R - 0.3, 1.2, R - 0.3), TERRA);
  B.geometry(DOME, place(cx, D1 + 2.6, cz, R - 0.35, 6.8, R - 0.35), TERRA_SH);
  B.geometry(CYL12, place(cx, D1 + 9.5, cz, 1.3, 1.4, 1.3), TERRA);
  B.geometry(GEO.cone6, place(cx, D1 + 10.7, cz, 0.5, 1.0, 0.5), TERRA_SH);
  return { top: D1 + 11.2, solid: BASE };
}

// --- 150 N Michigan -------------------------------------------------------------------------------------------------
export const DIAMOND_BLDG = 210671717;
const WHITE = '#eceef1', BAND = '#39414f', DIAMOND = '#8d9cb0', FRAME = '#f3f4f6';
const NW = [86.8, 80.1], SE = [125.8, 125.1], TOP = 177.4, DROP = 62; // the plane: highest at the NW corner, DROP lower at the SE one
// (about 46° — steeper than the camera looks up from Millennium Park, so the diamond faces it, as it does in life)

/** Walls of `ring` from 0 up to h(x, z) (a sloped top), with the facade's ribbon windows, and the sloped roof. */
function slicedPrism(B, o, h, top) {
  const pos = [], fac = [], col = [], gc = new THREE.Color(BAND);
  let area = 0;
  for (let i = 0; i < o.length; i++) { const [ax, az] = o[i], [bx, bz] = o[(i + 1) % o.length]; area += ax * bz - bx * az; }
  const s = area > 0 ? 1 : -1;
  const tri = (a, b, c) => { for (const p of [a, b, c]) { pos.push(...p); fac.push(2, top, 0, 0); col.push(gc.r, gc.g, gc.b); } };
  for (let i = 0; i < o.length; i++) {
    const [ax, az] = o[i], [bx, bz] = o[(i + 1) % o.length];
    if (Math.hypot(bx - ax, bz - az) < 0.05) continue;
    const ha = h(ax, az), hb = h(bx, bz);
    // wound to face outward: (b − a) × up points along (−dz, dx) · s
    const p0 = [ax, 0, az], p1 = [bx, 0, bz], p2 = [bx, hb, bz], p3 = [ax, ha, az];
    if (s > 0) { tri(p0, p2, p1); tri(p0, p3, p2); } else { tri(p0, p1, p2); tri(p0, p2, p3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.setAttribute('facade', new THREE.Float32BufferAttribute(fac, 4));
  g.setAttribute('facadeColor', new THREE.Float32BufferAttribute(col, 3));
  g.userData.size = top;
  B.bucket(WHITE, { facade: true }).geos.push(g);
  // the sloped top: the ring lifted onto the plane, in the diamond's glass, its edges framed in white
  const tris = THREE.ShapeUtils.triangulateShape(o.map(([x, z]) => new THREE.Vector2(x, z)), []);
  for (const [a, b, c] of tris) {
    const P = (k) => [o[k][0], h(o[k][0], o[k][1]), o[k][1]];
    const A = P(a), Bv = P(b), C = P(c);
    const ux = Bv[0] - A[0], uy = Bv[1] - A[1], uz = Bv[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    let n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const L = Math.hypot(...n) || 1;
    n = n.map((q) => q / L);
    if (n[1] < 0) n = n.map((q) => -q);
    B.face(A, Bv, C, C, n, DIAMOND, { cast: true });
  }
  for (let i = 0; i < o.length; i++) {
    const [ax, az] = o[i], [bx, bz] = o[(i + 1) % o.length];
    if (Math.hypot(bx - ax, bz - az) < 1) continue;
    B.beam(ax, h(ax, az) + 0.15, az, bx, h(bx, bz) + 0.15, bz, 0.55, FRAME, { size: 40 });
  }
  // the glass's level mullions, floor by floor: where each level crosses the slope, from edge to edge
  const hs = o.map(([x, z]) => h(x, z)), lo = Math.min(...hs), hi = Math.max(...hs);
  for (let y = Math.ceil((lo + 1) / 4.2) * 4.2; y < hi - 1; y += 4.2) {
    const cut = [];
    for (let i = 0; i < o.length; i++) {
      const j = (i + 1) % o.length, ha = hs[i], hb = hs[j];
      if ((ha - y) * (hb - y) >= 0) continue;
      const t = (y - ha) / (hb - ha);
      cut.push([o[i][0] + (o[j][0] - o[i][0]) * t, o[i][1] + (o[j][1] - o[i][1]) * t]);
    }
    if (cut.length === 2) B.beam(cut[0][0], y + 0.12, cut[0][1], cut[1][0], y + 0.12, cut[1][1], 0.28, FRAME, { size: 40, depth: 0.12 });
  }
}

function diamond(B, b, { part }) {
  const [A, Bh, C] = b.parts ?? [];
  if (!A || !Bh || !C) return null;
  const dx = SE[0] - NW[0], dz = SE[1] - NW[1], L = Math.hypot(dx, dz);
  const plane = (lower) => (x, z) => TOP - lower - (DROP * ((x - NW[0]) * dx + (z - NW[1]) * dz)) / (L * L);
  // the slot between the halves at the north-west corner: a lower block (its top flat, out of sight in the cleft)
  B.building({ outer: part(0) ?? A.o, holes: [] }, 0, A.H, WHITE, { style: 2, color: BAND }, '#b9bec7');
  slicedPrism(B, part(1) ?? Bh.o, plane(2.6), TOP); // (the south-west half's top a little under the other's: the cleft)
  slicedPrism(B, part(2) ?? C.o, plane(0), TOP);
  return { top: TOP, solid: TOP - DROP };
}

export const SKYLINE = new Map([
  [JEWELERS_BLDG, { id: JEWELERS_BLDG, wall: TERRA, fam: 'stone', build: jewelers }],
  [DIAMOND_BLDG, { id: DIAMOND_BLDG, wall: WHITE, fam: 'tower', build: diamond }],
]);
