// hilton.js — the big hotel on S Michigan at Balbo (the Stevens, now the Hilton Chicago; Holabird & Roche, 1927), after photos
// and an old postcard. On a pale stone base stand red-brown brick towers with stone tops: four of them on Michigan, the outer two
// broad and the inner two slim, deep light courts between; more along the side streets; a columned pavilion on the roof. The
// base has tall ballroom windows, in the middle between pairs of half columns, an attic over a cornice, a balustrade, and a long
// dark canopy over the doors. The towers and mouldings, the columns, the canopy and the ground floor's windows are shapes, the
// rest is paint (facade-kit.js). No shops, no name: the canopy says only HOTEL. The alley side is plain.
import * as THREE from 'three';
import { Dress, band, fill, moulding, rectPts, ringOut, sashes } from './facade-kit.js';
import { front, hash, pack } from './loop-kit.js';

const BRICK = '#a27a6a', BRICK_DK = '#8a6354', STONE = '#d9d0bd', LIGHT = '#eae3d3', DARK = '#b8ad97', DEEP = '#93886f', ROOF = '#8d857a', FRAME = '#e4dfd2', BRONZE = '#8a6a3c', PALE = '#f4eee1', BACK = '#c6bca6', PLUM = '#33293f', GILT = '#c6a25a';
const X0 = 40, X1 = 150, Z0 = 1408, Z1 = 1534, ZM = 1471; // the block
const Y = { low: 5.4, cor: 14.4, att: 15.6, base: 19.8, stone: 72, eave: 86.6, top: 88.6, roof: 103 };
const BAY = 8.2, N = 7, C0 = (Z1 - Z0 - N * BAY) / 2, WING = C0 / 4; // the middle's bays, between its columns; four to each side of it

// --- the paint -------------------------------------------------------------------------------------------------------------
const T = 12.9, FL = (Y.stone - Y.base) / 15, CAP = Y.top - Y.stone, TEM = Y.roof - Y.top;
const REGION = pack(1024, 1024, {
  brA: [T, FL * 5, 16], brB: [T, FL * 5, 16], cap: [T, CAP, 18], tem: [T, TEM, 14], wing: [8.4, Y.base, 24], hall: [BAY, Y.cor - Y.low, 28], att: [BAY, Y.base - Y.att, 28],
  lobby: [BAY, 5, 28], low: [3.6, 2.7, 34], glas: [T, 4, 12], sign: [7, 2.4, 34], us: [3, 1.8, 26], city: [3, 1.8, 26],
});
/** Five floors of brick, three windows wide: pale frames and sills, as they read from the street. */
const brick = (seed) => (g, emit) => {
  if (!emit) fill(g, BRICK, -1, -1, T + 2, FL * 5 + 2);
  for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) {
    const x = (i + 0.5) * (T / 3) - 0.85, y = j * FL + 1, r = hash(i + 3 * j, seed, 6); if (!emit) { fill(g, BRICK_DK, x - 0.1, y, 1.9, 2); fill(g, STONE, x - 0.15, y - 0.2, 2, 0.22); }
    sashes(g, emit, { x, y, w: 1.7, h: 1.85, rows: 2, frame: FRAME, bar: 0.12, f: r < 0.45 ? 0.8 : r < 0.6 ? 0.35 : 0.04, blind: r > 0.55 ? 0.5 : 0 });
  }
};
/** A balustrade's piers and its turned posts, as light on shade. */
const balustrade = (g, x0, x1, y0, y1) => { fill(g, DEEP, x0, y0, x1 - x0, y1 - y0); for (let x = x0; x < x1; x += 0.42) fill(g, LIGHT, x, y0, 0.2, y1 - y0); fill(g, LIGHT, x0, y1 - 0.28, x1 - x0, 0.3); fill(g, LIGHT, x0, y0, x1 - x0, 0.18); };
const column = (g, x, w, y0, y1) => { fill(g, DEEP, x + w / 2, y0, 0.18, y1 - y0); fill(g, LIGHT, x - w / 2, y0, w, y1 - y0); fill(g, LIGHT, x - w * 0.75, y1 - 0.45, w * 1.5, 0.45); fill(g, LIGHT, x - w * 0.7, y0, w * 1.4, 0.3); };
const tall = (g, emit, c, w, y, h, f = 0.8) => { if (!emit) { fill(g, DARK, c - w / 2 - 0.25, y - 0.2, w + 0.5, h + 0.45); fill(g, LIGHT, c - w / 2 - 0.35, y - 0.35, w + 0.7, 0.25); } sashes(g, emit, { x: c - w / 2, y, w, h, cols: 4, rows: 6, frame: emit ? '#000' : FRAME, bar: 0.12, f }); };
const flag = (draw) => (g, emit) => { if (!emit) draw(g); };
const PAINT = {
  brA: brick(1), brB: brick(4),
  cap(g, emit) { // a tower's stone top: a row of windows, two floors behind columns, the cornice's shade, a balustrade
    const e = Y.eave - Y.stone; if (!emit) { fill(g, STONE, -1, -1, T + 2, CAP + 2); moulding(g, -1, T + 1, 0, 0.5, LIGHT); moulding(g, -1, T + 1, 3.9, 4.4, LIGHT); fill(g, DARK, 1.5, 4.6, T - 3, 8.2); }
    for (let i = 0; i < 3; i++) { const x = (i + 0.5) * (T / 3) - 0.85; for (const [k, y, h] of [[0, 1.4, 1.9], [1, 5, 2.6], [2, 8.9, 2.6]]) sashes(g, emit, { x: k ? T / 2 + (i - 1) * 3.2 - 0.9 : x, y, w: k ? 1.8 : 1.7, h, rows: 2, frame: FRAME, bar: 0.12, f: hash(i, k, 8) }); }
    if (!emit) { for (let i = 0; i < 4; i++) column(g, T / 2 + (i - 1.5) * 3.2, 0.75, 4.6, 12.8); fill(g, DARK, -1, e - 0.6, T + 2, 0.6); balustrade(g, -1, T + 1, e + 0.5, CAP); }
  },
  tem(g, emit) { // the pavilion on the roof: round-headed windows between columns
    if (!emit) fill(g, STONE, -1, -1, T + 2, TEM + 2);
    for (let i = 0; i < 3; i++) { const c = T / 2 + (i - 1) * 3.7; g.fillStyle = emit ? '#8a6c40' : '#58626c'; g.beginPath(); g.rect(c - 1, 2.6, 2, 5); g.arc(c, 7.6, 1, 0, Math.PI * 2); g.fill(); if (!emit) { fill(g, FRAME, c - 0.06, 2.6, 0.12, 5.9); fill(g, FRAME, c - 1, 5, 2, 0.14); } }
    if (!emit) { for (let i = 0; i < 4; i++) column(g, T / 2 + (i - 1.5) * 3.7, 0.85, 1.4, 10.6); fill(g, DARK, -1, 11.1, T + 2, 0.5); balustrade(g, -1, T + 1, TEM - 1.7, TEM); }
  },
  wing(g, emit) { // a plain bay of the base: a low window, a ballroom window, two in the attic
    const c = 4.2; if (!emit) { fill(g, STONE, -1, -1, 11, 22); fill(g, DARK, -1, -1, 11, 1.7); moulding(g, -1, 10, Y.low - 0.5, Y.low, LIGHT); for (const y of [2.6, 3.8]) fill(g, DARK, -1, y, 11, 0.07); fill(g, DARK, c - 1.95, 1, 3.9, 3); }
    sashes(g, emit, { x: c - 1.8, y: 1.15, w: 3.6, h: 2.7, cols: 3, rows: 2, frame: BRONZE, bar: 0.12, f: 0.7 }); tall(g, emit, c, 3.2, 6.5, 6);
    if (!emit) { fill(g, DARK, -1, Y.cor - 0.5, 11, 0.5); }
    attic(g, emit, 8.4, Y.att);
  },
  hall(g, emit) { const c = BAY / 2; if (!emit) { fill(g, BACK, -1, -1, 11, 12); fill(g, STONE, c - 2.1, -1, 4.2, 12); fill(g, LIGHT, c - 1.4, 7.6, 2.8, 0.95); fill(g, DARK, c - 1.25, 7.72, 2.5, 0.7); fill(g, LIGHT, c - 0.9, 7.98, 1.8, 0.16); g.fillStyle = LIGHT; g.beginPath(); g.arc(c, 8.06, 0.27, 0, Math.PI * 2); g.fill(); } tall(g, emit, c, 2.9, 0.8, 6.2, 0.95); },
  att(g, emit) { attic(g, emit, BAY, 0); },
  lobby(g, emit) { // glass and bronze under the canopy
    fill(g, emit ? '#000' : BRONZE, -1, -1, 11, 7); for (let k = 0; k < 4; k++) { const x = 0.55 + k * 1.82; sashes(g, emit, { x, y: 0.3, w: 1.6, h: 2.5, cols: 1, rows: 1, frame: BRONZE, bar: 0.14, f: 1 }); sashes(g, emit, { x, y: 3, w: 1.6, h: 1.5, cols: 2, rows: 1, frame: BRONZE, bar: 0.1, f: 0.9 }); if (!emit) fill(g, GILT, x + (k % 2 ? 0.22 : 1.3), 1.1, 0.08, 0.8); }
  },
  low(g, emit) { sashes(g, emit, { w: 3.6, h: 2.7, cols: 3, rows: 2, frame: BRONZE, bar: 0.12, f: 0.75 }); },
  glas(g, emit) { if (!emit) fill(g, '#dfe3e2', -1, -1, T + 2, 6); for (let i = 0; i < 8; i++) sashes(g, emit, { x: 0.5 + i * 1.5, y: 1, w: 1.4, h: 2, rows: 1, frame: '#dfe3e2', bar: 0.08, f: 0.5, top: '#4f7276', foot: '#86aaa8' }); },
  sign(g, emit) { // the canopy's round-topped middle: HOTEL in plain capitals
    const ink = emit ? '#ffe2a0' : GILT, bg = emit ? '#0b0810' : PLUM; fill(g, bg, -1, -1, 9, 5); if (!emit) { g.strokeStyle = GILT; g.lineWidth = 0.1; g.beginPath(); g.moveTo(0, 1.17); g.quadraticCurveTo(1.2, 1.17, 1.7, 1.75); g.quadraticCurveTo(3.5, 2.85, 5.3, 1.75); g.quadraticCurveTo(5.8, 1.17, 7, 1.17); g.stroke(); }
    const y = 0.42, h = 1, s = 0.17, w = 0.66, R = (x, a, b, c) => fill(g, ink, x, y + a, b, c), X = (i) => 1.2 + i * 0.98;
    R(X(0), 0, s, h); R(X(0) + w - s, 0, s, h); R(X(0), h / 2 - s / 2, w, s);
    g.strokeStyle = ink; g.lineWidth = s; g.beginPath(); g.ellipse(X(1) + w / 2, y + h / 2, w / 2 - s / 3, h / 2 - s / 2, 0, 0, Math.PI * 2); g.stroke();
    R(X(2) + w / 2 - s / 2, 0, s, h); R(X(2), h - s, w, s); R(X(3), 0, s, h); for (const a of [0, h / 2 - s / 2, h - s]) R(X(3), a, w * 0.92, s); R(X(4), 0, s, h); R(X(4), 0, w * 0.92, s);
  },
  us: flag((g) => { for (let k = 0; k < 13; k++) fill(g, k % 2 ? '#f3f0ea' : '#b5333b', -1, (k * 1.8) / 13, 5, 1.8 / 13 + 0.01); fill(g, '#34416f', -1, 0.83, 2.2, 2); for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) fill(g, '#f3f0ea', 0.1 + i * 0.29, 0.94 + j * 0.3, 0.1, 0.1); }),
  city: flag((g) => { fill(g, '#f3f0ea', -1, -1, 5, 4); for (const y of [0.3, 1.2]) fill(g, '#7fbfe6', -1, y, 5, 0.3); g.fillStyle = '#d5262d'; for (let k = 0; k < 4; k++) { g.beginPath(); for (let a = 0; a < 12; a++) { const r = a % 2 ? 0.1 : 0.22, q = (a * Math.PI) / 6; g.lineTo(0.6 + k * 0.6 + Math.sin(q) * r, 0.9 + Math.cos(q) * r); } g.fill(); } }),
};
/** The base's attic floor and its balustrade from y up: a pair of windows between plain piers. */
function attic(g, emit, w, y) {
  if (!emit) { fill(g, STONE, -1, y, w + 2, 6); for (const x of [0.2, w - 0.9]) { fill(g, DARK, x + 0.1, y + 0.4, 0.6, 2.1); fill(g, LIGHT, x, y + 0.5, 0.6, 2.1); } fill(g, DARK, 1.3, y + 0.45, w - 2.6, 2.25); }
  for (const s of [-1, 1]) sashes(g, emit, { x: w / 2 + s * 1.35 - 1, y: y + 0.6, w: 2, h: 1.95, rows: 2, frame: FRAME, bar: 0.12, f: s > 0 ? 0.7 : 0.2 });
  if (!emit) balustrade(g, -1, w + 1, y + 3, Y.base - Y.att + y);
}

// --- the shapes ------------------------------------------------------------------------------------------------------------
const o = { cast: false }, plain = { style: 0, color: STONE }, SHAFT = new THREE.CylinderGeometry(0.86, 1, 1, 6, 1, true, -Math.PI / 2, Math.PI).translate(0, 0.5, 0);
/** The front of a ring's edge p → q, as seen from outside with p on the left (the rings here run that way round). */
const edge = (B, dress, p, q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return front(B, dress, p, q, [(p[0] + q[0]) / 2 + (q[1] - p[1]) / l, (p[1] + q[1]) / 2 - (q[0] - p[0]) / l]); };
/** A wall painted with n of a region side by side, about `len` m each. */
const tiled = (W, region, y0, y1, len = T) => { const n = Math.max(1, Math.round(W.len / len)); for (let i = 0; i < n; i++) W.panel(typeof region === 'string' ? region : region(i), (i * W.len) / n, ((i + 1) * W.len) / n, y0, y1); };
const box = (x0, x1, z0, z1) => [[x0, z1], [x1, z1], [x1, z0], [x0, z0]];

/** The brick towers' plan, one ring: along 8th St, up Michigan, back along Balbo. */
const PLAN = (() => {
  const w = X0 + 2, f = X1 - 2, s = Z1 - 1.2, n = Z0 + 1.2, court = 114, d = 12;
  const side = [[w, 64], [78, 98], [112, f]], half = [[7, 22.5], [32.5, s - ZM]]; // the towers' spans, west to east, and north of the middle
  const S = side.flatMap(([a, b], i) => [...(i ? [[a, s - d]] : []), [a, s], [b, s], ...(i < 2 ? [[b, s - d]] : [])]);
  const at = [[ZM + half[1][0], ZM + half[0][1]], [ZM + half[0][0], ZM - half[0][0]], [ZM - half[0][1], ZM - half[1][0]]], E = at.flatMap(([a, b]) => [[f, a], [court, a], [court, b], [f, b]]);
  return [...S, ...E, ...S.map(([x, z]) => [x, z === s ? n : n + d]).reverse()];
})();

function towers(B, dress) {
  B.building({ outer: ringOut(PLAN, -0.1), holes: [] }, Y.base - 0.3, Y.stone, BRICK, { style: 1, color: '#59616c' }, ROOF);
  B.building({ outer: ringOut(PLAN, -0.1), holes: [] }, Y.stone, Y.top - 0.1, STONE, plain, ROOF);
  const west = PLAN.length - 1; // (the alley's wall: left to the plain building shader)
  PLAN.forEach((p, i) => {
    if (i === west) return;
    const W = edge(B, dress, p, PLAN[(i + 1) % PLAN.length]);
    for (let j = 0; j < 3; j++) tiled(W, (k) => ((i + j + k) % 2 ? 'brA' : 'brB'), Y.base + j * FL * 5, Y.base + (j + 1) * FL * 5);
    tiled(W, 'cap', Y.stone, Y.top);
  });
  band(B, PLAN, 0.9, Y.eave - 0.1, Y.eave + 0.45, LIGHT, { skip: [west], cast: false });
  // the pavilion on the roof, the glass rooms on the two slim towers
  const R = box(70, 106, ZM - 19, ZM + 19); B.building({ outer: ringOut(R, -0.1), holes: [] }, Y.top - 0.1, Y.roof - 0.1, STONE, plain, ROOF); band(B, R, 0.7, Y.top + 11.6, Y.top + 12.2, LIGHT, o);
  for (let i = 0; i < 4; i++) tiled(edge(B, dress, R[i], R[(i + 1) % 4]), 'tem', Y.top, Y.roof);
  for (const s of [-1, 1]) { const G = box(122, X1 - 2.6, ZM + s * 14.75 - 7, ZM + s * 14.75 + 7); B.building({ outer: ringOut(G, -0.1), holes: [] }, Y.top - 0.1, Y.top + 3.9, '#dfe3e2', { style: 0, color: '#dfe3e2' }, '#cfd3d2'); for (let i = 0; i < 3; i++) tiled(edge(B, dress, G[i], G[i + 1]), 'glas', Y.top, Y.top + 4); }
}

function michigan(B, W, ctx) {
  const c = W.len / 2, e = W.len - C0;
  // either side: four bays, the ground floor's windows cut
  for (const a of [0, e]) for (let i = 0; i < 4; i++) {
    const t = a + (i + 0.5) * WING, k = WING / 8.4, hole = rectPts(t, 3.6 * k, 1.15, 3.85); W.panel('wing', t - WING / 2, t + WING / 2, 0, Y.base, 0, [hole], -0.4, STONE); W.pane('low', hole, t, 3.6 * k, 1.15, 3.85, -0.35);
  }
  // the middle: the doors under the canopy, windows between paired half columns, the attic
  for (let i = 0; i < N; i++) { const t = C0 + i * BAY; W.panel('lobby', t, t + BAY, 0.25, Y.low - 0.4); W.panel('hall', t, t + BAY, Y.low, Y.cor); W.panel('att', t, t + BAY, Y.att, Y.base, 0.5); }
  for (let i = 0; i <= N; i++) for (const s of [-1, 1]) {
    const t = C0 + i * BAY + s * 0.78; W.geo(SHAFT, t, Y.low + 0.5, 0, PALE, undefined, [0.56, Y.cor - Y.low - 1.2, 0.62]); W.rib(t - 0.72, t + 0.72, Y.cor - 0.75, Y.cor, 0, 0.8, PALE, o); W.rib(t - 0.68, t + 0.68, Y.low, Y.low + 0.5, 0, 0.8, LIGHT, o);
  }
  W.box(C0 - 1.6, e + 1.6, Y.low - 0.5, Y.low, 0, 0.9, LIGHT, o); W.box(C0 - 1.6, e + 1.6, Y.cor, Y.att, 0, 1.0, STONE, o); W.box(C0 - 1.6, e + 1.6, Y.att - 0.4, Y.att, 0.9, 1.5, LIGHT, o);
  for (const t of [C0, e]) W.box(t - 1.6, t + 1.6, 0, Y.low - 0.5, 0, 0.7, STONE, o); for (const t of [C0 - 0.8, e + 0.8]) W.box(t - 0.8, t + 0.8, Y.att, Y.base, 0, 0.5, STONE, o);
  // the canopy, its lit soffit, the round-topped sign
  const w = 18.5, n1 = 4.6, y = 4; W.box(c - w, c + w, y, y + 1.1, 0.1, n1, PLUM); W.strips([[c - w, c + w, y + 0.95, y + 1.1, n1 + 0.03], [c - w, c + w, y, y + 0.12, n1 + 0.03]], GILT);
  for (let i = 0; i < 9; i++) { const t = c + (i - 4) * 4; B.face(W.at(t - 1.2, y - 0.02, 1), W.at(t + 1.2, y - 0.02, 1), W.at(t + 1.2, y - 0.02, n1 - 0.6), W.at(t - 1.2, y - 0.02, n1 - 0.6), [0, -1, 0], '#f4ecd8', { cast: false, lit: '#fff1cf' }); }
  const top = [[c - 3.5, y], [c + 3.5, y], [c + 3.5, y + 1.2], [c + 1.8, y + 1.8], [c + 0.9, y + 2.2], [c, y + 2.35], [c - 0.9, y + 2.2], [c - 1.8, y + 1.8], [c - 3.5, y + 1.2]]; W.skin('sign', (t, v) => [t - c + 3.5, v - y], top, [], n1 - 0.4, n1 + 0.12, PLUM, o);
  for (const t of [-12.3, -4.1, 4.1, 12.3]) B.beam(...W.at(c + t, Y.low + 5.2, 0.7), ...W.at(c + t, y + 1.1, n1 - 0.4), 0.09, LIGHT, o);
  ctx.keepClear?.push({ x0: X1, x1: X1 + n1 + 0.8, z0: ZM - w - 1, z1: ZM + w + 1 }); // (no lamp or prop under it)
  // three flags on the balustrade
  for (const [t, r] of [[-BAY, 'us'], [0, 'city'], [BAY, 'us']]) {
    const P = [c + t, Y.base - 0.5, 0.6], E = [c + t, Y.base + 6, 3.4]; B.beam(...W.at(...P), ...W.at(...E), 0.13, LIGHT, o);
    const q = [[0, -2, 0], [3, -2.2, 0.2], [3, -0.4, 0.2], [0, -0.2, 0]].map(([a, b, d]) => W.at(E[0] + a, E[1] + b, E[2] + d)), U = [[0, 0], [3, 0], [3, 1.8], [0, 1.8]];
    for (const [s, F] of [[1, [[0, 1, 2], [0, 2, 3]]], [-1, [[0, 2, 1], [0, 3, 2]]]]) for (const f of F) W.dress.tri(f.map((j) => q[j]), [W.F.nx * s, 0, W.F.nz * s], r, f.map((j) => U[j]));
  }
}

export function hilton(ctx) {
  const { B, world, occluders } = ctx, R = box(X0, X1, Z0, Z1), dress = new Dress({ name: 'hilton-dress', W: 1024, H: 1024, regions: REGION, paint: PAINT, glow: 0.5, bg: STONE });
  // the base, drawn in behind its painted walls (more on Michigan, whose windows are cut)
  B.building({ outer: box(X0, X1 - 0.5, Z0 + 0.1, Z1 - 0.1), holes: [] }, 0, Y.base - 0.1, STONE, { style: 1, color: '#59616c' }, ROOF);
  const E = edge(B, dress, R[1], R[2]); E.dress = dress; michigan(B, E, ctx); E.box(0, E.len, Y.base - 0.3, Y.base, -0.6, 0.12, LIGHT, o);
  for (const i of [0, 2]) tiled(edge(B, dress, R[i], R[(i + 1) % 4]), 'wing', 0, Y.base, 8.4);
  band(B, R, 0.6, Y.cor, Y.att - 0.4, LIGHT, { skip: [3], cast: false });
  towers(B, dress);
  world.addBox(X0, Z0, X1, Z1);
  occluders.push({ minX: X0, maxX: X1, minY: 0, maxY: Y.top, minZ: Z0, maxZ: Z1 });
  (ctx.dynamic ??= []).push(dress.build());
}
