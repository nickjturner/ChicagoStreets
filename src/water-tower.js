// water-tower.js — the Chicago Water Tower (1869), of the same yellow Joliet limestone as the pumping station across
// Michigan and drawn with its turrets, doorway and stonework (pumping-station.js), after photos: a low battlemented base with
// a gabled doorway in every side and a tall turret at each corner; two more square stages stepped in above it, the first with
// a tall window under a steep gable, the second with turrets corbelled out from its corners; the slender eight-sided shaft,
// tapering; its crown of little turrets; and the glazed copper cupola, domed. Openings are cut, detail painted (facade-kit.js).
import * as THREE from 'three';
import { Dress, archPts, carved, fill, frameOn, lathe, rectPts, wall } from './facade-kit.js';
import { DARK, LIGHT, LIME, LINE, PAINT as STATION, corbels, doorBay, label, leaded, stone, turret } from './pumping-station.js';

const ROOF = '#8f8b7d', COPPER = '#8db0b0', COPPER_DK = '#648688';
const T1 = 7.6, T2 = 16, T3 = 21.6, SHAFT = 43.6, R0 = 2.75, R1 = 2.25, STAGE = (SHAFT - T3) / 3; // heights; the shaft's radius, foot and head
const HW2 = 4.3, HW3 = 3.45, SIDE = 2.2; // the upper stages' half widths; a base window's place from the corner
const REGION = {
  side: { x: 4, y: 4, w: 228, h: 456, mw: 3.8, y0: 0, mh: 7.6 },
  gable: { x: 240, y: 4, w: 240, h: 636, mw: 4, y0: 0, mh: 10.6 },
  mid: { x: 488, y: 4, w: 430, h: 400, mw: HW2 * 2, y0: 8, mh: 8 },
  upper: { x: 488, y: 412, w: 350, h: 280, mw: HW3 * 2, y0: T2, mh: T3 - T2 },
  door: { x: 848, y: 412, w: 170, h: 250, mw: 2.4, y0: 0, mh: 3.6 },
  slit: { x: 928, y: 4, w: 72, h: 216, mw: 1.1, y0: 0, mh: 3.3 },
  tall: { x: 928, y: 228, w: 84, h: 176, mw: 1.4, y0: 0, mh: 3.6 },
  shaft: { x: 4, y: 468, w: 180, h: 440, mw: 2.4, y0: 0, mh: STAGE },
  sash: { x: 488, y: 700, w: 88, h: 150, mw: 1.3, y0: 0, mh: 2.2 },
  light: { x: 584, y: 700, w: 104, h: 176, mw: 1.3, y0: 0, mh: 2.2 },
};
const line = (g, y, w, h = 0.24) => { fill(g, LIGHT, -1, y, w + 2, h); fill(g, LINE, -1, y - 0.03, w + 2, 0.04); };
const PAINT = {
  gable: STATION.gable, door: STATION.door, slit: STATION.slit, sash: STATION.sash,
  side(g, emit) { if (emit) return; stone(g, 3.8, 0, T1); fill(g, DARK, -1, -1, 6, 2); line(g, 1, 3.8, 0.2); label(g, SIDE, 0.95, 4.95); corbels(g, 3.8, 6.25, 0.8, 6); },
  mid(g, emit) { // a steep gable's field, a trefoil in it
    if (emit) return; stone(g, HW2 * 2, 8, T2); line(g, 10.2, HW2 * 2); corbels(g, HW2 * 2, 14.7, 0.75, 13);
    g.fillStyle = LIME; g.beginPath(); g.moveTo(HW2 - 1.8, 12.6); g.lineTo(HW2, 16); g.lineTo(HW2 + 1.8, 12.6); g.closePath(); g.fill();
    carved(g, () => { g.beginPath(); for (const [x, y] of [[0, 14.95], [-0.2, 14.62], [0.2, 14.62]]) { g.moveTo(HW2 + x + 0.2, y); g.arc(HW2 + x, y, 0.2, 0, Math.PI * 2); } }, 0.04, DARK);
  },
  upper(g, emit) { if (emit) return; const w = HW3 * 2; stone(g, w, T2, T3); line(g, T2 + 0.9, w, 0.2); for (const s of [-0.95, 0.95]) label(g, HW3 + s, 0.75, 19); corbels(g, w, 20.1, 0.8, 11); },
  tall(g, emit) { leaded(g, emit, 1.4, 3.6, 0.9); },
  shaft(g, emit) { if (!emit) stone(g, 2.4, 0, STAGE); },
  light(g, emit) { fill(g, emit ? '#ffcf86' : '#46586a', -1, -1, 4, 5); g.fillStyle = emit ? '#000' : COPPER_DK; for (const x of [0, 0.6, 1.2]) g.fillRect(x, 0, 0.1, 2.2); for (const y of [0, 1.05, 2.08]) g.fillRect(0, y, 1.3, 0.12); },
};
const DRUM = new THREE.CylinderGeometry(1, 1, 1, 8).rotateY(Math.PI / 8).translate(0, 0.5, 0), CORBEL = new THREE.CylinderGeometry(1, 0.25, 1, 8).rotateY(Math.PI / 8).translate(0, 0.5, 0);
const FLARE = new THREE.CylinderGeometry(1.2, 1, 1, 8).rotateY(Math.PI / 8).translate(0, 0.5, 0), SPIKE = new THREE.CylinderGeometry(0.05, 1, 1, 8).translate(0, 0.5, 0);
const DOME = lathe([[1.12, 0], [1.1, 0.22], [1.0, 0.72], [0.8, 1.22], [0.5, 1.62], [0.2, 1.86], [0.16, 2.2]], 8).rotateY(Math.PI / 8);

/** The tower about (cx, cz), turned by the frame G (churches.js groundFrame), its base's walls h from the middle. Returns the painted mesh. */
export function waterTower(B, G, cx, cz, h, rot) {
  const dress = new Dress({ name: 'water-tower-dress', W: 1024, H: 1024, regions: REGION, paint: PAINT, glow: 0.5, bg: LIME });
  const put = (g, x, y, z, r, tall, c, opts) => B.geometry(g, new THREE.Matrix4().makeRotationY(rot).scale(new THREE.Vector3(r, tall, r)).setPosition(x, y, z), c, opts);
  const ring = (a) => [[-a, -a], [a, -a], [a, a], [-a, a]].map(([u, v]) => G.P(u, v));
  const sides = (a) => { const r = ring(a); return r.map((p, i) => { const F = frameOn(p, r[(i + 1) % 4], [cx, cz]), W = wall(B, F, dress); W.len = F.len; return W; }); };
  const body = (a, y0, y1) => B.extrude({ outer: ring(a), holes: [] }, y0, y1, ROOF, LIME);
  /** A cut window: its painted glass in the reveal, scaled to the region. */
  const glass = (W, region, hole, c, w, y0, y1) => W.skin(region, (t, y) => [((t - c) / w + 0.5) * REGION[region].mw, ((y - y0) / (y1 - y0)) * REGION[region].mh], hole, [], null, -0.45);
  /** The corbel table's teeth, the cornice and the battlements along a wall's top. */
  const crown = (W, y, t0, t1, d = 0.36) => {
    W.dentils(t0, t1, y - 1.25, y - 0.5, 0, d - 0.1, 0.62, LIGHT); W.box(t0, t1, y - 0.5, y, -0.6, d, LIGHT);
    const m = Math.max(1, Math.round((t1 - t0) / 1.15)), s = (t1 - t0) / m; for (let i = 0; i < m; i++) W.box(t0 + s * (i + 0.2), t0 + s * (i + 0.8), y, y + 0.75, -0.12, d, LIME);
  };
  // --- the base: a gabled doorway in every side between two windows, a tall two-stage turret at every corner ---
  body(h - 0.7, 0, T1 - 0.2);
  for (const W of sides(h)) {
    const L = W.len, mid = L / 2;
    for (const s of [0, 1]) {
      const T = (t) => (s ? L - t : t), c = T(SIDE), hole = rectPts(c, 0.95, 1.9, 4.95);
      W.skin('side', (t, y) => [T(t), y], [[T(0), 0], [T(3.8), 0], [T(3.8), T1], [T(0), T1]], [hole], -0.6, 0, LIME, { edges: false });
      glass(W, 'slit', hole, c, 0.95, 1.9, 4.95);
      W.box(c - 0.62, c + 0.62, 1.68, 1.9, 0, 0.18, LIGHT, { cast: false }); W.box(c - 0.72, c + 0.72, 5.02, 5.28, 0, 0.18, LIGHT, { cast: false });
      const [a, b] = [T(1), T(mid - 2)].sort((p, q) => p - q);
      W.box(a, b, 0, 0.95, 0, 0.18, DARK, { cast: false }); crown(W, T1, a, b);
      const [x, , z] = W.at(mid + (s ? 2.3 : -2.3), 0, 0.05); turret(B, x, z, 0.4, 10.9);
    }
    doorBay(W, mid);
  }
  for (const [x, z] of ring(h)) { turret(B, x, z, 1.22, 9.2); turret(B, x, z, 0.86, 13.4, false, 8.6); }
  // --- the second stage: a tall window under a steep gable, turrets at the corners ---
  body(HW2 - 0.7, T1 - 0.4, T2 - 0.2);
  for (const W of sides(HW2)) {
    const c = W.len / 2, hole = archPts(c, 1.3, 10.6, 13.2, 10);
    W.skin('mid', (t, y) => [t, y], rectPts(c, W.len, T1 - 0.4, T2), [hole], -0.6, 0, LIME, { edges: false }); glass(W, 'tall', hole, c, 1.3, 10.6, 13.85);
    W.archivolt(c, 1.3, 13.2, 0.24, 0, 0.2, LIGHT, 10); W.box(c - 0.9, c + 0.9, 10.36, 10.6, 0, 0.24, LIGHT, { cast: false });
    W.slab([[c - 2.1, 12.3], [c - 1.72, 12.3], [c, 15.75], [c + 1.72, 12.3], [c + 2.1, 12.3], [c, 16.55]], [], -0.3, 0.52, LIGHT); W.box(c - 0.1, c + 0.1, 16.4, 17.3, 0.02, 0.3, LIGHT, { cast: false });
    crown(W, T2, 0.7, c - 1.6); crown(W, T2, c + 1.6, W.len - 0.7);
  }
  for (const [x, z] of ring(HW2)) turret(B, x, z, 0.74, 17.6, false, T1 - 0.4);
  // --- the third: small windows in pairs, turrets corbelled out from the corners ---
  body(HW3 - 0.7, T2 - 0.4, T3 - 0.2);
  for (const W of sides(HW3)) {
    const c = W.len / 2, H = [-0.95, 0.95].map((d) => rectPts(c + d, 0.75, 17.3, 19));
    W.skin('upper', (t, y) => [t, y], rectPts(c, W.len, T2 - 0.4, T3), H, -0.6, 0, LIME, { edges: false }); H.forEach((q, i) => glass(W, 'sash', q, c + (i ? 0.95 : -0.95), 0.75, 17.3, 19));
    crown(W, T3, 0.6, W.len - 0.6, 0.42);
  }
  for (const [x, z] of ring(HW3)) { put(CORBEL, x, 17.7, z, 0.82, 1.5, DARK); turret(B, x, z, 0.8, 23.3, false, 19.2); }
  // --- the shaft: eight faces drawn in, a slot of a window in every other face of each stage, by turns ---
  const rad = (y) => R0 + ((R1 - R0) * (y - T3)) / (SHAFT - T3), oct = (r, i) => { const a = (i - 0.5) * (Math.PI / 4); return G.P(Math.cos(a) * r, Math.sin(a) * r); };
  for (let i = 0; i < 8; i++) for (let k = 0; k < 3; k++) {
    const y0 = T3 - (k ? 0 : 0.4) + k * STAGE, y1 = T3 + (k + 1) * STAGE, [p, q, u, v] = [oct(rad(y0), i), oct(rad(y0), i + 1), oct(rad(y1), i + 1), oct(rad(y1), i)], F = frameOn(p, q, [cx, cz]);
    const P = [[p[0], y0, p[1]], [q[0], y0, q[1]], [u[0], y1, u[1]], [v[0], y1, v[1]]], U = [[0, 0], [2.4, 0], [2.3, STAGE], [0.1, STAGE]], n = [F.nx, 0, F.nz];
    const cw = (a, b, c) => (b[2] - a[2]) * (c[1] - a[1]) * -F.nx + (b[0] - a[0]) * (c[1] - a[1]) * F.nz - (b[1] - a[1]) * (c[0] - a[0]) * F.nz + (b[1] - a[1]) * (c[2] - a[2]) * F.nx; // (its winding against the way it faces)
    for (const T of [[0, 1, 2], [0, 2, 3]]) { const Q = cw(...T.map((j) => P[j])) > 0 ? T : [T[0], T[2], T[1]]; dress.tri(Q.map((j) => P[j]), n, 'shaft', Q.map((j) => U[j])); }
    if ((i + k) % 2) continue;
    const y = y0 + STAGE * 0.42, W = wall(B, frameOn(oct(rad(y + 0.9), i), oct(rad(y + 0.9), i + 1), [cx, cz]), dress), c = rad(y + 0.9) * Math.sin(Math.PI / 8);
    W.skin('sash', (t, yy) => [((t - c) / 0.62 + 0.5) * 1.3, ((yy - y) / 1.8) * 2.2], rectPts(c, 0.62, y, y + 1.8), [], null, 0.08);
    for (const s of [-1, 1]) W.box(c + s * 0.31, c + s * 0.47, y, y + 1.8, -0.2, 0.2, LIGHT, { cast: false }); W.box(c - 0.56, c + 0.56, y + 1.8, y + 2.08, -0.2, 0.28, LIGHT); W.box(c - 0.52, c + 0.52, y - 0.22, y, -0.2, 0.28, LIGHT, { cast: false });
  }
  put(DRUM, cx, T3 - 0.4, cz, R0 + 0.22, 0.9, DARK);
  // --- its crown: a corbelled walk, a little turret on every corner, battlements between ---
  put(DRUM, cx, SHAFT - 1.9, cz, R1 + 0.2, 0.26, LIGHT, { cast: false }); put(FLARE, cx, SHAFT - 0.6, cz, R1, 0.9, DARK); put(DRUM, cx, SHAFT + 0.3, cz, R1 * 1.2, 1.1, LIME); put(DRUM, cx, SHAFT + 1.4, cz, R1 * 1.26, 0.26, LIGHT);
  for (let i = 0; i < 8; i++) {
    const [x, z] = oct(R1 * 1.2, i), [mx, mz] = G.P(Math.cos(i * Math.PI / 4) * R1 * 1.08, Math.sin(i * Math.PI / 4) * R1 * 1.08);
    put(CORBEL, x, SHAFT - 1.2, z, 0.46, 1.2, DARK); put(DRUM, x, SHAFT, z, 0.44, 2.3, LIME); put(FLARE, x, SHAFT + 2.3, z, 0.44, 0.34, LIGHT); put(DRUM, x, SHAFT + 2.64, z, 0.36, 0.4, LIME, { cast: false });
    B.obox(mx, SHAFT + 2.0, mz, 0.6, 0.7, 0.36, rot + Math.PI / 2 - i * Math.PI / 4 + Math.PI, LIME);
  }
  // --- the cupola: glazed all round, a ribbed copper dome, its lantern and spike ---
  const D0 = SHAFT + 1.6, D1 = D0 + 4, RC = 1.78;
  put(DRUM, cx, D0, cz, RC, 4, COPPER);
  for (let i = 0; i < 8; i++) { const W = wall(B, frameOn(oct(RC, i), oct(RC, i + 1), [cx, cz]), dress), c = RC * Math.sin(Math.PI / 8); W.skin('light', (t, y) => [((t - c) / 0.96 + 0.5) * 1.3, ((y - D0 - 1.5) / 2.3) * 2.2], rectPts(c, 0.96, D0 + 1.5, D1 - 0.2), [], 0, 0.1, COPPER_DK); }
  put(DRUM, cx, D1, cz, RC * 1.2, 0.32, COPPER_DK); put(DOME, cx, D1 + 0.32, cz, RC, 1.35, COPPER);
  const top = D1 + 0.32 + 2.2 * 1.35; put(DRUM, cx, top - 0.1, cz, 0.42, 0.3, COPPER_DK); put(DRUM, cx, top + 0.2, cz, 0.24, 0.6, COPPER); put(SPIKE, cx, top + 0.8, cz, 0.3, 2.0, COPPER_DK);
  return { mesh: dress.build(), tiers: [[ring(h), T1], [ring(HW2), T2], [ring(HW3), T3], [Array.from({ length: 8 }, (_, i) => oct(R1, i)), top]] };
}
