// reid-murdoch.js — the Reid, Murdoch & Co. building (George Nimmons, 1914; OSM way 117996137), a long red brick warehouse on the
// north bank between LaSalle and Clark, drawn by id (signature.js) after photos: six floors of wide windows between brick
// piers, the top row arched, low gabled pavilions at the ends; the clock tower standing up through the river front, west of its
// middle, a clock on every side, a balcony under it and a green copper roof. Terraces under awnings along the river.
import * as THREE from 'three';
import { Dress, archPts, band, carved, fill, moulding, rectPts, sashes } from './facade-kit.js';
import { ABC, LINE, SOFT, front, grid, lamp, pack, paneR, panes, shopFront } from './loop-kit.js';

const ID = 117996137, BRICK = '#b8705a', LIGHT = '#d09280', DARK = '#93513f', TERRA = '#dfbba4', GREEN = '#6fae9a', GREEN_DK = '#4f8c7b', FRAME = '#34403c', ROOF = '#7d7468';
const Y = { g: 5, f: 3.85, arch: 24.25, top: 31, tower: 50.5 }, FL = [0, 1, 2, 3, 4, 5].map((k) => Y.g + k * Y.f);
const REGION = pack(1024, 1024, {
  street: [5.8, 5, 34], bay: [5.8, 3.85, 34], arch: [5.8, 6.75, 34], pav: [3.4, 3.85, 34], pier: [2, 6, 24], clock: [6.4, 6.4, 46], tower: [11, 19.5, 24, 31], bays: [6, 4, 30],
  ...paneR('w', 4.7, 2.5, 34), ...paneR('n', 2.1, 2.5, 30), ...paneR('a', 4.7, 4.6, 32),
});
const arched = (f) => (g, emit) => { sashes(g, emit, { w: 4.7, h: 4.6, cols: 4, rows: 3, frame: FRAME, bar: 0.12, f }); g.strokeStyle = emit ? '#000' : FRAME; g.lineWidth = 0.2; g.beginPath(); g.ellipse(2.35, 3.0, 2.28, 1.54, 0, 0, Math.PI); g.stroke(); };
const PAINT = {
  street(g, emit) { if (emit) return; fill(g, BRICK, -1, -1, 9, 8); fill(g, TERRA, -1, -1, 9, 1.7); fill(g, LINE, -1, 0.68, 9, 0.05); moulding(g, -1, 7, 4.55, 5, TERRA); },
  bay(g, emit) { if (emit) return; fill(g, BRICK, -1, -1, 9, 7); fill(g, DARK, 0.5, 0.05, 4.8, 0.62); fill(g, LIGHT, 0.75, 0.16, 4.3, 0.38); fill(g, LIGHT, 0.45, 3.42, 4.9, 0.3); fill(g, SOFT, 0.5, 0.65, 0.06, 2.8); },
  arch(g, emit) { if (emit) return; fill(g, BRICK, -1, -1, 9, 10); fill(g, LIGHT, 0.75, 0.16, 4.3, 0.38); g.strokeStyle = LIGHT; g.lineWidth = 0.36; g.beginPath(); g.moveTo(0.36, 2.6); g.lineTo(0.36, 3.7); g.ellipse(2.9, 3.7, 2.54, 1.78, 0, Math.PI, 0, true); g.lineTo(5.44, 2.6); g.stroke(); for (const s of [0, 5.8]) carved(g, () => { g.beginPath(); g.moveTo(s, 5.75); g.lineTo(s + 0.34, 5.2); g.lineTo(s, 4.3); g.lineTo(s - 0.34, 5.2); g.closePath(); }, 0.04, TERRA); moulding(g, -1, 7, 6.2, 6.75, TERRA); },
  pav(g, emit) { if (emit) return; fill(g, BRICK, -1, -1, 7, 7); fill(g, LIGHT, 0.55, 0.36, 2.3, 0.24); fill(g, LIGHT, 0.5, 3.35, 2.4, 0.3); },
  pier(g, emit) { if (!emit) fill(g, BRICK, -1, -1, 4, 8); },
  clock(g, emit) { // a white dial, its marks and hands dark; lit from behind after dark
    const c = 3.2; if (!emit) { fill(g, BRICK, -1, -1, 9, 9); for (const [r, col] of [[3.15, LIGHT], [2.92, DARK]]) { g.fillStyle = col; g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.fill(); } }
    g.fillStyle = emit ? '#fff0cc' : '#f4f1e8'; g.beginPath(); g.arc(c, c, 2.72, 0, Math.PI * 2); g.fill(); g.strokeStyle = g.fillStyle = emit ? '#1a1208' : '#1f2328'; g.lineWidth = 0.09; for (const r of [2.6, 1.72]) { g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke(); }
    const ray = (a, r0, r1, w) => { g.lineWidth = w; g.beginPath(); g.moveTo(c + Math.sin(a) * r0, c + Math.cos(a) * r0); g.lineTo(c + Math.sin(a) * r1, c + Math.cos(a) * r1); g.stroke(); };
    for (let k = 0; k < 60; k++) ray((k / 30) * Math.PI, 2.42, 2.6, 0.05); for (let k = 0; k < 12; k++) for (const d of k % 3 ? [0] : [-0.07, 0.07]) ray((k / 6) * Math.PI + d, 1.8, 2.36, 0.17);
    ray((10.17 / 6) * Math.PI, -0.35, 1.45, 0.26); ray((2 / 6) * Math.PI, -0.5, 2.2, 0.17); g.beginPath(); g.arc(c, c, 0.2, 0, Math.PI * 2); g.fill();
  },
  tower(g, emit) { // the shaft over the roof: a row of windows, panels and drops of terracotta
    fill(g, emit ? '#000' : BRICK, -1, 30, 14, 22); if (!emit) { for (const x of [0.55, 9.2]) { fill(g, DARK, x, 31.5, 1.25, 17); fill(g, BRICK, x + 0.12, 31.6, 1.0, 16.8); carved(g, () => { g.beginPath(); g.moveTo(x + 0.2, 48); g.lineTo(x + 1.04, 48); g.lineTo(x + 1.04, 46.4); g.lineTo(x + 0.62, 45.6); g.lineTo(x + 0.2, 46.4); g.closePath(); }, 0.05, TERRA); } fill(g, TERRA, 2.2, 31.7, 6.6, 0.3); fill(g, TERRA, 2.2, 36.2, 6.6, 0.35); moulding(g, -1, 13, 49.6, 50.5, TERRA); }
    for (let k = 0; k < 4; k++) sashes(g, emit, { x: 2.5 + k * 1.58, y: 32.4, w: 1.25, h: 3.4, rows: 3, frame: FRAME, f: k % 2 ? 0.6 : 0.35 });
  },
  bays(g, emit) { fill(g, emit ? '#000' : BRICK, -1, -1, 9, 7); for (let k = 0; k < 3; k++) sashes(g, emit, { x: 0.35 + k * 1.85, y: 0.8, w: 1.6, h: 2.5, cols: 2, rows: 2, frame: FRAME, f: k === 1 ? 0.6 : 0.2 }); if (!emit) fill(g, LIGHT, 0.2, 0.5, 5.6, 0.25); },
  ...panes('w', { w: 4.7, h: 2.5, cols: 4, rows: 2, frame: FRAME, bar: 0.12 }), ...panes('n', { w: 2.1, h: 2.5, cols: 2, rows: 2, frame: FRAME }),
  aA: arched(0.75), aB: arched(0.15), aC: arched(0.45),
};
/** An elliptical head: an opening w wide from y0, springing at ys, its rise h. */
const low = (c, w, y0, ys, h, n = 10) => archPts(c, w, y0, 0, n).map(([t, y], i) => (i < 2 ? [t, y] : [t, ys + (y / (w / 2)) * h]));
/** n warehouse bays from t0 to t1: the street floor, five floors of wide windows, the arched top floor. */
function bays(B, W, t0, t1, n, { shops = true, seed = 1 } = {}) {
  const p = (t1 - t0) / n, w = p - 1.15;
  grid(W, { t0, t1, n, ys: FL, region: 'bay', wins: [{ d: 0, w, a: 0.68, b: 3.3 }], panes: ABC('w'), wall: BRICK, seed });
  for (let i = 0; i < n; i++) {
    const c = t0 + (i + 0.5) * p, D = rectPts(c, w, 0.001, 3.9), A = low(c, w, Y.arch + 0.68, Y.arch + 3.7, 1.45);
    W.panel('street', c - p / 2, c + p / 2, 0, Y.g, 0, [D], -0.7, BRICK); if (shops) shopFront(B, W, c, w, 0, 3.9, -0.55, { frame: FRAME, door: [1, 0, -1][i % 3] }); else W.pane('wB', D, c, w, 0, 3.9, -0.55);
    W.panel('arch', c - p / 2, c + p / 2, Y.arch, Y.top, 0, [A], -0.55, BRICK); W.pane('a' + 'ABC'[(i * 2 + seed) % 3], A, c, w, Y.arch + 0.68, Y.arch + 5.2);
  }
  for (let i = 0; i <= n; i++) { const t = t0 + i * p; W.box(t - 0.34, t + 0.34, 0, Y.arch + 3.2, 0, 0.3, BRICK); W.box(t - 0.42, t + 0.42, Y.arch + 3.2, Y.arch + 3.6, 0, 0.4, TERRA, { cast: false }); }
}
/** An end pavilion: three narrow windows a floor, a low gable over the parapet. */
function pavilion(W, t0, t1, seed) {
  grid(W, { t0, t1, n: 3, ys: [0, ...FL, Y.arch + Y.f], region: 'pav', wins: [{ d: 0, w: 2, a: 0.7, b: 3.2 }], panes: ABC('n'), wall: BRICK, sill: TERRA, seed }); W.panel('pier', t0, t1, Y.arch + Y.f, Y.top);
  for (const t of [t0 + 0.35, t1 - 0.35]) W.box(t - 0.55, t + 0.55, 0, Y.top, 0, 0.34, BRICK); const c = (t0 + t1) / 2, w = (t1 - t0) / 2; W.slab([[t0, Y.top], [t1, Y.top], [t1, Y.top + 0.5], [c + w * 0.3, Y.top + 2], [c - w * 0.3, Y.top + 2], [t0, Y.top + 0.5]], [], -0.7, 0.36, BRICK);
  W.slab([[t0 - 0.2, Y.top + 0.5], [c - w * 0.3 - 0.1, Y.top + 2], [c + w * 0.3 + 0.1, Y.top + 2], [t1 + 0.2, Y.top + 0.5], [t1 + 0.2, Y.top + 0.9], [c + w * 0.3, Y.top + 2.45], [c - w * 0.3, Y.top + 2.45], [t0 - 0.2, Y.top + 0.9]], [], -0.8, 0.6, TERRA);
}
function reid(B, b, ctx) {
  const o = b.o, inn = [-460, -264], dress = new Dress({ name: 'reid-murdoch-dress', W: 1024, H: 1024, regions: REGION, paint: PAINT, glow: 0.5, bg: BRICK });
  B.extrude({ outer: [[-501.8, -291], [-501.1, -237.9], [-410.7, -234], [-411.1, -245], [-435.4, -245.4], [-436, -289]], holes: [] }, 0, Y.top - 0.3, ROOF, BRICK);
  const S = front(B, dress, o[1], o[2], inn), L = S.len, T0 = 30.4, T1 = 43; // the river front, west to east
  pavilion(S, 0, 10.2, 3); bays(B, S, 10.2, T0, 4, { seed: 5 - 3 }); bays(B, S, T1, L - 10.2, 7, { seed: 4 }); pavilion(S, L - 10.2, L, 6);
  { // --- the tower's foot in the front, and the tower ---
    const c = (T0 + T1) / 2, OUT = 0.7, D = archPts(c, 3.6, 0.001, 2.6, 12);
    S.panel('pier', T0, T1, 0, Y.g + 1, OUT, [D], -0.6, BRICK); shopFront(B, S, c, 3.6, 0, 4.4, -0.3, { frame: FRAME, door: 1 }); S.archivolt(c, 3.6, 2.6, 0.4, OUT, OUT + 0.25, TERRA);
    for (let j = 0; j < 6; j++) { const y = FL[j] + (j ? 0 : 1), y1 = j < 5 ? FL[j + 1] : Y.top, H = [-3.1, -1.03, 1.03, 3.1].map((d) => rectPts(c + d, 1.35, FL[j] + 1.15, FL[j] + 3.35)); S.panel('pier', T0, T1, y, y1, OUT, H, OUT - 0.5, BRICK); H.forEach((h, k) => S.pane('n' + 'ABC'[(j + k * 2) % 3], h, c + [-3.1, -1.03, 1.03, 3.1][k], 1.35, FL[j] + 1.15, FL[j] + 3.35, OUT - 0.4)); S.box(c - 4.1, c + 4.1, FL[j] + 0.85, FL[j] + 1.1, OUT, OUT + 0.18, TERRA, { cast: false }); }
    for (const s of [T0, T1]) S.box(s - 0.02, s + 0.02, 0, Y.top, -0.6, OUT, BRICK); for (const s of [T0 + 0.7, T1 - 0.7]) S.box(s - 0.7, s + 0.7, 0, Y.tower - 1, OUT, OUT + 0.36, BRICK);
    const w = T1 - T0, R = [S.F.at(T0, OUT), S.F.at(T1, OUT), S.F.at(T1, OUT - w), S.F.at(T0, OUT - w)], ti = S.F.at(c, OUT - w / 2);
    B.extrude({ outer: [S.F.at(T0 + 0.5, OUT - 0.5), S.F.at(T1 - 0.5, OUT - 0.5), S.F.at(T1 - 0.5, OUT - w + 0.5), S.F.at(T0 + 0.5, OUT - w + 0.5)], holes: [] }, Y.top - 1, Y.tower, ROOF, BRICK);
    for (let k = 0; k < 4; k++) {
      const W = front(B, dress, R[k], R[(k + 1) % 4], ti), m = W.len / 2, cy = 42.9;
      W.panel('tower', 0, W.len, Y.top, Y.tower); W.panel('clock', m - 3.2, m + 3.2, cy - 3.2, cy + 3.2, 0.12);
      const ring = (r) => Array.from({ length: 25 }, (_, i) => [m + Math.cos((i / 12) * Math.PI) * r, cy + Math.sin((i / 12) * Math.PI) * r]).slice(0, 24); W.slab(ring(3.35), [ring(2.8)], 0.05, 0.42, TERRA, { cast: false });
      W.box(m - 3.7, m + 3.7, 37.5, 37.95, 0, 1.15, TERRA, { bottom: true }); W.dentils(m - 3.4, m + 3.4, 36.8, 37.5, 0, 0.9, 1.5, TERRA); W.box(m - 3.7, m + 3.7, 38.75, 39.0, 0.8, 1.15, TERRA); for (let i = 0; i < 13; i++) W.box(m - 3.5 + i * 0.583 - 0.1, m - 3.5 + i * 0.583 + 0.1, 37.95, 38.75, 0.88, 1.06, TERRA, { cast: false });
      if (k) for (const s of [0.7, W.len - 0.7]) W.box(s - 0.7, s + 0.7, Y.top - 0.4, Y.tower - 1, 0, 0.36, BRICK);
    }
    band(B, R, 0.55, Y.tower - 1, Y.tower - 0.3, TERRA); band(B, R, 1.1, Y.tower - 0.3, Y.tower + 0.2, DARK);
    const E = [[-1.1, 1.1], [w + 1.1, 1.1], [w + 1.1, -w - 1.1], [-1.1, -w - 1.1]].map(([t, n]) => S.F.at(T0 + t, OUT + n)), P = (p) => [p[0], Y.tower + 0.2, p[1]], A = [ti[0], Y.tower + 8, ti[1]];
    for (let k = 0; k < 4; k++) { const p = E[k], q = E[(k + 1) % 4], mx = (p[0] + q[0]) / 2 - ti[0], mz = (p[1] + q[1]) / 2 - ti[1], l = Math.hypot(mx, mz); B.face(P(p), P(q), A, A, [(mx / l) * 0.72, 0.69, (mz / l) * 0.72], GREEN, { cast: true }); }
    B.geometry(new THREE.CylinderGeometry(0.1, 0.5, 2, 8), new THREE.Matrix4().setPosition(A[0], A[1] + 0.8, A[2]), GREEN_DK);
  }
  // --- the other sides: LaSalle, Clark, the back ---
  const fr = (i) => front(B, dress, o[i], o[(i + 1) % 6], inn);
  { const W = fr(0), l = W.len; pavilion(W, 0, 9.4, 7); bays(B, W, 9.4, l - 9.4, 6, { seed: 8 }); pavilion(W, l - 9.4, l, 9); }
  { const W = fr(2); pavilion(W, 0, W.len, 2); }
  { const W = front(B, dress, o[4], o[5], inn), l = W.len; bays(B, W, 0, l, 7, { shops: false, seed: 11 }); }
  for (const [i, n] of [[3, 4], [5, 11]]) { const W = fr(i), p = W.len / n; W.panel('pier', 0, W.len, 0, Y.g); W.panel('pier', 0, W.len, Y.arch + 4, Y.top); for (let a = 0; a < n; a++) for (let j = 0; j < 6; j++) W.panel('bays', a * p, (a + 1) * p, Y.g + (j * (Y.arch + 4 - Y.g)) / 6, Y.g + ((j + 1) * (Y.arch + 4 - Y.g)) / 6); }
  const ring = o; band(B, ring, 0.45, Y.g - 0.4, Y.g, TERRA); band(B, ring, 0.5, Y.top - 0.45, Y.top + 0.1, TERRA);
  { // --- awnings along the river terrace ---
    const p = (T0 - 10.2) / 4; for (const t of [...[0, 1, 2, 3].map((i) => 10.2 + (i + 0.5) * p), ...[0, 1, 2, 3, 4, 5, 6].map((i) => T1 + ((i + 0.5) * (L - 10.2 - T1)) / 7)]) { const a = t - 2.3, z = t + 2.3, V = (s, y, n) => { const q = S.F.at(s, n); return [q[0], y, q[1]]; }, n = [S.F.nx * 0.5, 0.86, S.F.nz * 0.5]; B.face(V(a, 4.4, 0.3), V(z, 4.4, 0.3), V(z, 3.55, 1.9), V(a, 3.55, 1.9), n, '#2f6a58', { cast: true }); B.face(V(a, 4.38, 0.3), V(z, 4.38, 0.3), V(z, 3.53, 1.9), V(a, 3.53, 1.9), n.map((v) => -v), '#2f6a58'); B.face(V(a, 3.55, 1.9), V(z, 3.55, 1.9), V(z, 3.25, 1.9), V(a, 3.25, 1.9), [S.F.nx, 0, S.F.nz], '#f0e4cc'); }
    for (const t of [T0 + 1.6, T1 - 1.6]) lamp(S, t, 3.2, 0.7, 0.26);
  }
  ctx.dynamic?.push(dress.build());
  const R = [S.F.at(T0, 0.7), S.F.at(T1, 0.7), S.F.at(T1, 0.7 - (T1 - T0)), S.F.at(T0, 0.7 - (T1 - T0))];
  return { top: Y.top, solid: 30, boxes: [{ ring: R, top: Y.tower + 7 }] };
}
export const REID = [[ID, { id: ID, wall: BRICK, fam: 'brick', H: Y.top, noShops: true, build: reid }]];
