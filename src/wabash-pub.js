// wabash-pub.js — the old pub at the north end of the limestone building on Wabash at Adams (OSM way 147489621), drawn
// by id (signature.js) after photos: a rubble-stone foot, brown small-paned windows, three half-timbered gables in green
// and cream under a skirt of wooden shingles, coach lamps, a dark green tiled entrance, and out over the walk a green sign
// in red neon with a round martini-glass sign on top. The sign says PUB and nothing else (user, 2026-12-31). The rest
// of the building is plain limestone; its corner shop on Adams stays a planned shop front (shopfronts.js).
import * as THREE from 'three';
import { Dress, band, fill, moulding, rng } from './facade-kit.js';
import { front, pack } from './loop-kit.js';

const ID = 147489621, H = 46.6, LIME = '#cfc4ae', LIGHT = '#ded5c2';
const GREEN = '#2f6b52', DEEP = '#17382f', SIGN = '#0f7a45', NEON = '#ff3b2e', CREAM = '#eadbb4', WOOD = '#5d4130', STONE = '#b89a72', LEDGE = '#a89478', SHINGLE = '#7d6f5c', IRONWORK = '#33423d', AMBER = '#ffcf85';
const LEN = 18.6, GABLE = 4.6, G0 = 0.3, ENTRY = 14.3; // (m, from the pub's south end: its length; a gable's width; the first one's start; the entrance's)
const Y = { ledge: 1.25, eave: 3.2, ridge: 4.75, skirt: 5.6, frieze: 6.1 };
const REGION = pack(1024, 512, { shingle: [6, 2.5, 40], stone: [6, 1.25, 50], win: [5.2, 1.8, 60], gable: [GABLE, 1.55, 56], door: [1.7, 2.6, 70], entry: [4.3, 4.6, 54], sign: [3.2, 2, 120], round: [1.2, 1.2, 120] });

/** A martini glass with its olive, about (x, y), s high. */
function martini(g, x, y, s, color, w) {
  g.strokeStyle = color; g.lineWidth = w; g.lineJoin = 'round'; g.beginPath();
  g.moveTo(x - s * 0.42, y + s * 0.5); g.lineTo(x + s * 0.42, y + s * 0.5); g.lineTo(x, y + s * 0.02); g.closePath();
  g.moveTo(x, y + s * 0.02); g.lineTo(x, y - s * 0.46); g.moveTo(x - s * 0.24, y - s * 0.48); g.lineTo(x + s * 0.24, y - s * 0.48); g.stroke();
}
/** The sign's letters, after the real one's: tall stems flaring to fishtailed feet, a spur at the waist. PUB, h high from (x, y), grown by `grow`. */
const STEMS = [[0.2, 0, 1], [0.89, 0.3, 1], [1.31, 0.3, 1], [1.79, 0, 1]], BOWLS = [[0.2, 0.44, 0.93, 0.33], [1.79, 0.5, 0.93, 0.27], [1.79, 0.07, 0.5, 0.33]]; // (in heights: x, foot, top; x, foot, top, reach)
const bowl = (g, [x, a, b, w]) => { const m = (b - a) / 2; g.moveTo(x, b); g.lineTo(x + w - m * 0.9, b); g.bezierCurveTo(x + w + m * 0.3, b, x + w + m * 0.3, a, x + w - m * 0.9, a); g.lineTo(x, a); };
const cup = (g) => { g.moveTo(0.89, 0.32); g.bezierCurveTo(0.89, -0.02, 1.31, -0.02, 1.31, 0.32); };
function saloon(g, x, y, h, color, grow) {
  g.save(); g.translate(x, y); g.scale(h, h); g.fillStyle = g.strokeStyle = color; g.lineJoin = 'round';
  for (const [c, y0, y1] of STEMS) {
    const w = 0.1, f = 0.19, d = 0.13; g.beginPath(); // (half the stem, half its flared end, the flare's height)
    if (y0) { g.moveTo(c - w, y0); g.lineTo(c + w, y0); } else { g.moveTo(c - f, 0); g.quadraticCurveTo(c - f * 0.4, 0.015, c, 0.06); g.quadraticCurveTo(c + f * 0.4, 0.015, c + f, 0); g.quadraticCurveTo(c + w, 0.03, c + w, d); }
    g.lineTo(c + w, 0.52); g.lineTo(c + w + 0.035, 0.56); g.lineTo(c + w, 0.6); g.lineTo(c + w, y1 - d); g.quadraticCurveTo(c + w, y1 - 0.03, c + f, y1); g.quadraticCurveTo(c + f * 0.4, y1 - 0.015, c, y1 - 0.06); g.quadraticCurveTo(c - f * 0.4, y1 - 0.015, c - f, y1); g.quadraticCurveTo(c - w, y1 - 0.03, c - w, y1 - d);
    g.lineTo(c - w, 0.6); g.lineTo(c - w - 0.035, 0.56); g.lineTo(c - w, 0.52); g.closePath(); g.fill(); if (grow) { g.lineWidth = grow * 2; g.stroke(); }
  }
  g.lineWidth = 0.15 + grow * 2; for (const b of BOWLS) { g.beginPath(); bowl(g, b); g.stroke(); }
  g.lineWidth = 0.2 + grow * 2; g.beginPath(); cup(g); g.stroke(); g.restore();
}
/** The neon tube down the middle of each stroke. */
function tubes(g, x, y, h, color, w) {
  g.save(); g.translate(x, y); g.scale(h, h); g.strokeStyle = color; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath();
  for (const [c, y0, y1] of STEMS) { g.moveTo(c, y0 || 0.11); g.lineTo(c, y1 - 0.11); }
  for (const b of BOWLS) bowl(g, b); cup(g); g.stroke(); g.restore();
}
const PAINT = {
  shingle(g, emit) {
    if (emit) return; const r = rng(7); fill(g, SHINGLE, -1, -1, 8, 5);
    for (let j = 0; j < 7; j++) for (let x = -0.3; x < 6.3;) { const w = 0.22 + r() * 0.2, y = j * 0.36; fill(g, ['#93826a', '#7a6b57', '#877861', '#6f6a52'][Math.floor(r() * 4)], x, y, w, 0.36); fill(g, 'rgba(30,26,24,0.45)', x, y, w, 0.05); fill(g, 'rgba(30,26,24,0.35)', x, y, 0.025, 0.36); x += w; }
  },
  stone(g, emit) {
    if (emit) return; const r = rng(3); fill(g, '#8a7355', -1, -1, 8, 4);
    for (let j = 0; j < 6; j++) for (let x = -0.4; x < 6.4;) { const w = 0.35 + r() * 0.6; fill(g, ['#c7a981', '#b08e68', '#d0b893', '#a88a70', '#bd9c74'][Math.floor(r() * 5)], x + 0.015, j * 0.21 + 0.015, w - 0.03, 0.18); x += w; }
  },
  win(g, emit) { // small panes over a dark warm room: red curtains drawn aside, hanging lamps, a neon glass
    fill(g, emit ? '#a8632a' : '#33241f', -1, -1, 8, 4);
    for (const [x, w] of [[0, 0.7], [4.5, 0.7]]) fill(g, emit ? '#6e1c14' : '#6b2420', x, 0, w, 1.8);
    for (const x of [1.4, 2.6, 3.8]) { g.fillStyle = emit ? '#ffe0a0' : '#f0b45e'; g.beginPath(); g.arc(x, 1.3, 0.13, 0, Math.PI * 2); g.fill(); }
    martini(g, 2.02, 0.62, 0.52, emit ? '#ff5a40' : NEON, 0.055);
    const F = emit ? '#000' : WOOD; for (let k = 0; k <= 5; k++) fill(g, F, k * 1.04 - 0.05 + (k ? 0 : 0.05) - (k === 5 ? 0.05 : 0), 0, 0.1, 1.8);
    for (const y of [0, 0.86, 1.7]) fill(g, F, 0, y, 5.2, 0.1);
  },
  gable(g, emit) { // cream plaster, green studs
    if (emit) { fill(g, '#4a3a20', -1, -1, 8, 4); return; }
    fill(g, CREAM, -1, -1, 8, 4); fill(g, GREEN, -1, -1, 8, 1.16);
    for (const x of [1.1, 2.3, 3.5]) fill(g, GREEN, x - 0.08, 0, 0.16, 1.55);
  },
  door(g, emit) { // a wooden door, its upper half glazed
    fill(g, emit ? '#000' : '#4a3226', -1, -1, 4, 5); fill(g, emit ? '#d08a40' : '#3a2c2a', 0.35, 1.15, 1.0, 1.05);
    if (!emit) { fill(g, '#6a4a36', 0.35, 0.25, 1.0, 0.7); fill(g, '#c39a52', 0.2, 1.0, 0.07, 0.3); } fill(g, emit ? '#000' : '#4a3226', 0.82, 1.15, 0.06, 1.05);
  },
  entry(g, emit) { // dark green tiles round a pair of doors; a gilded panel at the side
    fill(g, emit ? '#000' : DEEP, -1, -1, 7, 7);
    if (!emit) { for (let k = 0; k < 9; k++) fill(g, 'rgba(120,170,150,0.16)', -1, k * 0.55, 7, 0.03); for (let k = 0; k < 9; k++) fill(g, 'rgba(120,170,150,0.16)', k * 0.55, -1, 0.03, 7); moulding(g, -1, 6, 4.2, 4.6, GREEN); }
    fill(g, emit ? '#000' : WOOD, 0.55, 0, 2.3, 2.95); // the doors
    for (const x of [0.72, 1.78]) { fill(g, emit ? '#f0b060' : '#4a3a30', x, 0.75, 0.9, 1.5); if (!emit) fill(g, '#c39a52', x === 0.72 ? 1.52 : 1.82, 1.0, 0.06, 0.45); }
    fill(g, emit ? '#f0b060' : '#57463a', 0.72, 2.42, 1.96, 0.4);
    if (!emit) fill(g, '#c39a52', 3.3, 0.7, 0.62, 2.5);
    for (let k = 0; k < 5; k++) { g.fillStyle = emit ? '#7a5520' : ['#7a2a22', '#2f6b52'][k % 2]; g.beginPath(); g.ellipse(3.61, 0.98 + k * 0.48, 0.2, 0.19, 0, 0, Math.PI * 2); g.fill(); }
  },
  sign(g, emit) { // red neon round the edge, its corners scooped; PUB in the old saloon letters
    fill(g, emit ? '#04301a' : SIGN, -1, -1, 6, 4);
    const e = 0.14, r = 0.26, X = 3.2, Z = 2; g.lineJoin = 'round';
    for (const [w, color] of [[0.13, emit ? '#b81a10' : '#c4201a'], [0.035, emit ? '#ff8a60' : '#ff7a4a']]) {
      g.strokeStyle = color; g.lineWidth = w; g.beginPath();
      g.arc(e, e, r, Math.PI / 2, 0, true); g.arc(X - e, e, r, Math.PI, Math.PI / 2, true); g.arc(X - e, Z - e, r, -Math.PI / 2, -Math.PI, true); g.arc(e, Z - e, r, 0, -Math.PI / 2, true); g.closePath(); g.stroke();
    }
    const x = 0.43, y = 0.47, h = 1.06;
    if (!emit) saloon(g, x + 0.035, y - 0.025, h, '#f6efe6', 0.05); // (the letters stand off the board: a white edge, lit from the left)
    saloon(g, x, y, h, emit ? '#7a120c' : '#7d1713', 0.045); saloon(g, x, y, h, emit ? '#e02a1c' : '#dc2a20', 0);
    tubes(g, x, y, h, emit ? '#ffb07a' : '#ff9a5a', 0.035);
  },
  round(g, emit) {
    fill(g, emit ? '#04301a' : SIGN, -1, -1, 4, 4); g.strokeStyle = emit ? '#ff6a55' : NEON; g.lineWidth = 0.07; g.beginPath(); g.arc(0.6, 0.6, 0.5, 0, Math.PI * 2); g.stroke();
    g.save(); g.translate(0.6, 0.6); g.rotate(-0.36); // (tipped to the right, a stick in it)
    const c = emit ? '#eafff0' : '#f4fff4'; martini(g, 0, 0, 0.66, c, 0.055); g.lineWidth = 0.035; g.beginPath(); g.moveTo(-0.02, 0.12); g.lineTo(-0.14, 0.43); g.stroke(); g.restore();
  },
};

/** The sign: a green box square to the wall at t, its two faces painted, a round one standing on its outer end. */
function sign(B, dress, W, t) {
  const n0 = 0.75, n1 = 3.95, y0 = 3.95, y1 = 5.95, w = 0.24, R = 0.6, cy = y1 + R - 0.06, cn = n1 - R - 0.25;
  W.box(t - w, t + w, y0, y1, n0, n1, SIGN, { bottom: true });
  W.box(t - 0.06, t + 0.06, y1 - 0.5, y1 - 0.35, 0, n0, IRONWORK, { cast: false }); W.box(t - 0.06, t + 0.06, y0 + 0.3, y0 + 0.45, 0, n0, IRONWORK, { cast: false });
  W.geo(new THREE.CylinderGeometry(R, R, 0.36, 12, 1, true).rotateZ(Math.PI / 2), t, cy, cn, SIGN);
  for (const s of [-1, 1]) { // (each read left to right by who faces it)
    const a = W.F.at(t + s * w, s < 0 ? n0 : n1), b = W.F.at(t + s * w, s < 0 ? n1 : n0), f = front(B, dress, a, b, W.F.at(t - s * 5, 2));
    f.panel('sign', 0, f.len, y0, y1, 0.02);
    const c = s < 0 ? cn - n0 : n1 - cn, disc = Array.from({ length: 12 }, (_, k) => [c + Math.cos((k / 12) * Math.PI * 2) * R, cy + Math.sin((k / 12) * Math.PI * 2) * R]);
    f.skin('round', (x, y) => [x - c + 0.6, y - cy + 0.6], disc, [], null, -w + 0.2);
  }
  const [x, z] = W.F.at(t, (n0 + n1) / 2);
  return { x, z, r: 2.4 };
}

function pub(B, b, ctx) {
  B.building({ outer: ctx.ring, holes: b.h ?? [] }, 0, H, LIME, { style: 1, color: '#5b6472' }, '#7a746a');
  band(B, ctx.ring, 0.5, H - 1.3, H + 0.2, LIGHT, { cast: false });
  const dress = new Dress({ name: 'pub-dress', W: 1024, H: 512, regions: REGION, paint: PAINT, glow: 0.5, bg: DEEP });
  const N = b.o[1], C = b.o[2], L = Math.hypot(C[0] - N[0], C[1] - N[1]), at = (d) => [N[0] + ((C[0] - N[0]) * d) / L, N[1] + ((C[1] - N[1]) * d) / L];
  const W = front(B, dress, at(LEN), N, [-25, 660]), DOOR = [6.35, 8.15], LIGHTS = [[0.75, DOOR[0] - 0.4], [DOOR[1] + 0.4, ENTRY - 0.4]];
  // the wall under the gables: stone to the ledge, plaster posts, the windows and the side door
  for (const [a, z] of [[0, DOOR[0]], [DOOR[1], ENTRY]]) { W.panel('stone', a, z, 0, Y.ledge, 0.42); W.sill(a, z, Y.ledge, Y.ledge + 0.12, 0.2, 0.52, LEDGE); }
  W.strips([[0, ENTRY, Y.ledge, Y.eave, 0.2]], CREAM);
  for (const [a, z] of LIGHTS) W.panel('win', a, z, Y.ledge + 0.1, Y.eave - 0.12, 0.26);
  W.panel('door', ...DOOR, 0, 2.6, 0.24);
  W.soup([[0, -1], [DOOR[0], 1], [DOOR[1], -1], [ENTRY, 1]].flatMap(([t, s]) => [[[t, 0, 0], [t, 0, 0.42], [t, Y.ledge, 0.42], [s, 0, 0]], [[t, 0, 0], [t, Y.ledge, 0.42], [t, Y.ledge, 0], [s, 0, 0]]]), STONE, { cast: false });
  for (const t of [0.2, DOOR[0] - 0.2, DOOR[1] + 0.2, ENTRY - 0.2]) W.rib(t - 0.13, t + 0.13, Y.ledge + 0.1, Y.eave, 0.2, 0.36, GREEN, { cast: false });
  { const [a, z] = [DOOR[0] - 0.1, DOOR[1] + 0.1], P = [[a, 2.95, 0.3], [z, 2.95, 0.3], [z, 2.45, 1.25], [a, 2.45, 1.25]]; // a little canvas hood over the side door
    W.soup([[P[0], P[1], P[2], [0, 1, 0.5]], [P[0], P[2], P[3], [0, 1, 0.5]], [P[0], P[1], P[2], [0, -1, -0.5]], [P[0], P[2], P[3], [0, -1, -0.5]], [P[0], P[3], [a, 2.45, 0.3], [-1, 0, 0]], [P[1], P[2], [z, 2.45, 0.3], [1, 0, 0]]], GREEN); }
  // the shingled skirt, the gables standing out of it, their barge boards; a soffit under them
  const front0 = 1.05, lean = (y) => 0.68 - ((y - Y.eave) / (Y.skirt - Y.eave)) * 0.24, n = [W.F.nx * 0.98, 0.17, W.F.nz * 0.98];
  const paint = (region, P, U) => { for (const T of [[0, 1, 2], [0, 2, 3]]) { const A = T.map((i) => { const q = W.F.at(P[i][0], P[i][2]); return [q[0], P[i][1], q[1]]; }), u = A[1].map((v, i) => v - A[0][i]), v = A[2].map((w, i) => w - A[0][i]), up = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2] > 0, Q = up ? [0, 1, 2] : [0, 2, 1]; dress.tri(Q.map((i) => A[i]), n, region, Q.map((i) => U[T[i]])); } };
  for (let k = 0; k < 3; k++) { const a = (k * LEN) / 3, z = a + LEN / 3; paint('shingle', [[a, Y.eave, lean(Y.eave)], [z, Y.eave, lean(Y.eave)], [z, Y.skirt, lean(Y.skirt)], [a, Y.skirt, lean(Y.skirt)]], [[0, 0], [6, 0], [6, 2.5], [0, 2.5]]); }
  const T = [];
  for (let k = 0; k < 3; k++) {
    const a = G0 + k * GABLE, c = a + GABLE / 2, z = a + GABLE;
    W.skin('gable', (t, y) => [t - a, y - Y.eave], [[a, Y.eave], [z, Y.eave], [c, Y.ridge]], [], null, front0 - 0.1);
    for (const [e, s] of [[a, -1], [z, 1]]) {
      const E = [e + s * 0.12, Y.eave - 0.1], R = [c, Y.ridge], w = 0.24;
      W.slab([E, R, [c, Y.ridge + w], [e + s * 0.12, Y.eave - 0.1 + w]], [], front0 - 0.1, front0 + 0.06, GREEN, { cast: false }); // the barge board
      const m = [s * 0.55, 0.83, 0], up = w + 0.01; T.push([[E[0], E[1] + up, front0 + 0.05], [c, Y.ridge + up, front0 + 0.05], [c, Y.ridge + up, 0.15], m], [[E[0], E[1] + up, front0 + 0.05], [c, Y.ridge + up, 0.15], [E[0], E[1] + up, 0.15], m]); // its roof
    }
    W.rib(c - 0.13, c + 0.13, Y.eave + 0.42, Y.eave + 0.8, front0 - 0.1, front0 + 0.2, AMBER, { cast: false, glow: true }); W.sill(c - 0.18, c + 0.18, Y.eave + 0.8, Y.eave + 0.9, front0 - 0.1, front0 + 0.26, IRONWORK); // a coach lamp
  }
  W.soup(T, SHINGLE);
  W.soup([[[0, Y.eave, 0.2], [ENTRY, Y.eave, 0.2], [ENTRY, Y.eave, front0 - 0.1], [0, -1, 0]], [[0, Y.eave, 0.2], [ENTRY, Y.eave, front0 - 0.1], [0, Y.eave, front0 - 0.1], [0, -1, 0]]], DEEP, { cast: false });
  for (const t of [0, LEN]) W.soup([[[t, Y.eave, 0], [t, Y.eave, lean(Y.eave)], [t, Y.skirt, lean(Y.skirt)], [t ? 1 : -1, 0, 0]], [[t, Y.eave, 0], [t, Y.skirt, lean(Y.skirt)], [t, Y.skirt, 0], [t ? 1 : -1, 0, 0]]], SHINGLE); // (the skirt's ends)
  // the tiled entrance under the sign, and the building's iron frieze over it all
  W.panel('entry', ENTRY, LEN, 0, Y.eave + 0.06, 0.3); W.soup([[[LEN, 0, 0], [LEN, 0, 0.3], [LEN, Y.eave, 0.3], [1, 0, 0]], [[LEN, 0, 0], [LEN, Y.eave, 0.3], [LEN, Y.eave, 0], [1, 0, 0]]], DEEP, { cast: false });
  W.box(0, LEN, Y.skirt, Y.frieze, -0.1, 0.52, IRONWORK, { bottom: true }); W.box(0, LEN, Y.frieze, Y.frieze + 0.14, -0.1, 0.66, IRONWORK, { bottom: true });
  const over = sign(B, dress, W, ENTRY + 0.35);
  ctx.dynamic?.push(dress.build());
  return { top: H, solid: H, overhangs: [over] };
}
export const WABASH_PUB = [[ID, { id: ID, wall: LIME, fam: 'stone', ownFront: 'bar', build: pub }]];
