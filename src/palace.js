// palace.js — the Palace theatre on Randolph (Rapp & Rapp, 1926; OSM way 210671541), in the foot of a tall brick office block and
// hotel, drawn by id (signature.js) after photos: limestone street floors, brick over them, and the theatre's marquee at
// its LaSalle end: a square box over the walk, one low wide arch of red lattice along its front over a gold band, a tall
// framed board on either end, lights underneath — and the blade sign over its middle, tapering down to a point, a round head
// on it and a navy strip down its street side. It says THEATRE, the same way round on both faces: no names, no sponsor.
import * as THREE from 'three';
import { Dress, band, carved, eggs, fill, garland, moulding, rectPts, sashes } from './facade-kit.js';
import { ABC, SOFT, doors, front, grid, lamp, pack, paneR, panes, shopFront } from './loop-kit.js';

const ID = 210671541, LIME = '#d6ccb8', LIGHT = '#e8e0cf', DARK = '#aba08a', BRICK = '#b0705c', FRAME = '#2d3130', TEAL = '#2f7468', GOLD = '#d9a94a', RED = '#b23048', NAVY = '#1f3a6e';
const Y = { g: 5.2, lime: 17.6, brick: 66, top: 73.2 };
const REGION = pack(1024, 1536, {
  street: [5.4, 5.2, 32], floor: [5.4, 4.13, 34], brick: [5.4, 3.72, 34], field: [15, 3.2, 52], end: [3.8, 4.9, 48], gold: [15, 1.2, 52], soffit: [15, 3.8, 26], bladeA: [3, 23, 40], bladeB: [3, 23, 40], disc: [3.8, 3.8, 36], door: [3.6, 3.4, 40], dark: [2, 2, 10], ...paneR('w', 1.7, 2.6, 30),
});
const bulbs = (g, emit, pts, r = 0.055) => { g.fillStyle = emit ? '#fff0c0' : '#fbe7ae'; for (const [x, y] of pts) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); } };
const dim = (hex, k) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;
const lattice = (g, emit, w, h, s) => { fill(g, emit ? dim(RED, 0.45) : RED, -1, -1, w + 2, h + 2); g.strokeStyle = emit ? dim(GOLD, 0.6) : GOLD; g.lineWidth = 0.08; for (let k = -Math.ceil(h / s) - 1; k < w / s + h / s + 1; k++) for (const d of [-1, 1]) { g.beginPath(); g.moveTo(k * s, d > 0 ? 0 : h); g.lineTo(k * s + h, d > 0 ? h : 0); g.stroke(); } };
/** A sign capital, h tall, its middle at (x, y); flip: drawn mirrored, for a face whose metres run right to left. */
const capital = (g, ch, x, y, h, c, flip) => { g.save(); g.translate(x, y); g.scale((flip ? -h : h) / 72, -h / 72); g.fillStyle = c; g.font = '700 100px Georgia, "Times New Roman", serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, 0, 4); g.restore(); };
// the blade: d m out from its wall edge, y m over its point; the red panel's street edge leans in to the point
const BH = 23, lean = (y) => 0.3 + (2.7 * y) / BH, STRIP = { d: 2.35, y: 2.2 };
const STRIP_TOP = ((STRIP.d - 0.3) * BH) / 2.7, PANEL = [[0, 0], [0.3, 0], [3, BH], [0, BH]], NAVY_P = [[lean(STRIP.y), STRIP.y], [STRIP.d, STRIP.y], [STRIP.d, STRIP_TOP]];
const blade = (flip) => (g, emit) => {
  const path = (P) => { g.beginPath(); P.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath(); }, edge = (P, c, w) => { g.save(); path(P); g.clip(); path(P); g.strokeStyle = c; g.lineWidth = w; g.stroke(); g.restore(); };
  fill(g, emit ? dim(NAVY, 0.6) : NAVY, -1, -1, 6, 26); edge(NAVY_P, emit ? dim(RED, 0.8) : RED, 0.2);
  g.save(); path(PANEL); g.clip(); lattice(g, emit, 3, BH, 1.05); g.restore(); edge(PANEL, emit ? '#d9a94a' : '#e0b45a', 0.34);
  let y = BH - 1.75; for (const ch of 'THEATRE') { const w = lean(y); capital(g, ch, w / 2, y, w * 0.86, emit ? '#fff3d2' : '#fbf3df', flip); y -= w * 1.26; }
};
const PAINT = {
  dark(g, emit) { if (!emit) fill(g, FRAME, -1, -1, 4, 4); },
  street(g, emit) { if (emit) return; fill(g, LIME, -1, -1, 8, 8); fill(g, '#5b5148', -1, -1, 8, 1.6); moulding(g, -1, 7, 4.6, 5.2, LIGHT); eggs(g, 0, 5.4, 4.74, 5.02, 0.3); },
  floor(g, emit) { if (emit) return; fill(g, LIME, -1, -1, 8, 7); for (const c of [1.45, 3.95]) { fill(g, SOFT, c - 1.05, 0.6, 2.1, 3); fill(g, LIGHT, c - 1.0, 0.62, 2, 0.22); fill(g, LIGHT, c - 1.0, 3.42, 2, 0.26); } fill(g, SOFT, -1, 4.06, 8, 0.07); },
  brick(g, emit) { fill(g, emit ? '#000' : BRICK, -1, -1, 8, 6); for (const [c, f] of [[1.45, 0.6], [3.95, 0.15]]) { if (!emit) { fill(g, LIGHT, c - 0.8, 0.55, 1.6, 0.2); fill(g, 'rgba(50,18,10,0.35)', c - 0.75, 0.75, 1.55, 2.4); } sashes(g, emit, { x: c - 0.7, y: 0.75, w: 1.4, h: 2.3, rows: 2, frame: '#d9d2c2', f, blind: f < 0.3 ? 0.4 : 0 }); } },
  field(g, emit) { lattice(g, emit, 15, 3.2, 0.75); [...'THEATRE'].forEach((ch, i) => capital(g, ch, 7.5 + (i - 3) * 1.12, 1.3, 1.15, emit ? '#fff3d2' : '#fbf3df')); },
  gold(g, emit) { fill(g, emit ? dim(GOLD, 0.5) : GOLD, -1, -1, 17, 4); fill(g, emit ? dim(RED, 0.5) : RED, 0.5, 0.52, 14, 0.14); },
  end(g, emit) { fill(g, emit ? '#0a1f1b' : TEAL, -1, -1, 6, 7); g.save(); g.beginPath(); g.rect(0.35, 3.6, 3.1, 0.95); g.clip(); lattice(g, emit, 4, 5, 0.55); g.restore(); fill(g, emit ? dim(GOLD, 0.5) : GOLD, 0.35, 2.8, 3.1, 0.6); fill(g, emit ? '#4f86cf' : '#2f78c4', 0.35, 0.4, 3.1, 2.15); g.strokeStyle = emit ? '#cfe2ff' : '#dbe9fb'; g.lineWidth = 0.05; g.strokeRect(0.55, 0.6, 2.7, 1.75); },
  soffit(g, emit) { fill(g, emit ? '#a3711f' : '#c98f38', -1, -1, 17, 6); const P = []; for (let i = 0; i < 25; i++) for (let j = 0; j < 6; j++) P.push([0.3 + i * 0.6, 0.4 + j * 0.6]); bulbs(g, emit, P, 0.09); },
  disc(g, emit) { fill(g, emit ? dim(NAVY, 0.6) : NAVY, -1, -1, 6, 6); g.strokeStyle = emit ? '#d9a94a' : '#e0b45a'; g.lineWidth = 0.14; g.beginPath(); g.arc(1.9, 1.9, 1.72, 0, Math.PI * 2); g.stroke(); },
  bladeA: blade(false), bladeB: blade(true),
  door(g, emit) { doors(g, emit, 3.6, 3.4, 4, '#a07a36'); },
  ...panes('w', { w: 1.7, h: 2.6, cols: 1, rows: 2, frame: '#4a453c' }),
};
function side(B, W, n, skipBays = []) {
  const L = W.len, p = L / n, wins = [{ d: -1.25, w: 1.7, a: 0.82, b: 3.42 }, { d: 1.25, w: 1.7, a: 0.82, b: 3.42 }];
  for (let i = 0; i < n; i++) if (!skipBays.includes(i)) grid(W, { t0: i * p, t1: (i + 1) * p, n: 1, ys: [0, Y.g], region: 'street', wins: [{ d: 0, w: 4.2, a: 0.001, b: 4.1 }], glass: (c, w, y0, y1, d) => shopFront(B, W, c, w, 0, y1, d, { frame: FRAME, door: [1, 0, -1][i % 3] }), wall: LIME, depth: 0.5 });
  grid(W, { t0: 0, t1: L, n, ys: [Y.g, Y.g + 4.13, Y.g + 8.27, Y.lime], region: 'floor', wins, panes: ABC('w'), wall: LIME, seed: n });
  for (let i = 0; i < n; i++) for (let j = 0; j < 13; j++) W.panel('brick', i * p, (i + 1) * p, Y.lime + (j * (Y.brick - Y.lime)) / 13, Y.lime + ((j + 1) * (Y.brick - Y.lime)) / 13);
  W.panel('street', 0, 0.02, 0, 0.02); W.box(0, L, Y.brick, Y.top, -0.8, 0.02, LIME); W.dentils(0.3, L - 0.3, Y.top - 2, Y.top - 1.2, 0, 0.9, 1.4, LIGHT);
}
function palace(B, b, ctx) {
  const NW = [-623, 153.95], NE = [-547.4, 153.15], SW = [-622.6, 192.6], inn = [-590, 172], dress = new Dress({ name: 'palace-dress', W: 1024, H: 1536, regions: REGION, paint: PAINT, glow: 0.5, bg: LIME });
  B.extrude({ outer: b.o.map(([x, z]) => [x < -622 ? x + 0.8 : x, z < 155 ? z + 0.8 : z]), holes: [] }, 0, Y.top - 0.4, '#7d766b', BRICK);
  const N = front(B, dress, NE, NW, inn), W = front(B, dress, NW, SW, inn), n = 14, p = N.len / n; // (N runs west: t from its east end)
  side(B, N, n, [0, 1, 2]); side(B, W, 7);
  for (const [F, a] of [[N, 0], [W, W.len - 0.3]]) { F.box(a, a + 0.3, 0, Y.lime, -1.2, -0.03, LIME); F.box(a, a + 0.3, Y.lime, Y.brick, -1.2, -0.03, BRICK); } // (the ends)
  const walls = [NE, NW, SW], skip = [2]; for (const [d, a, z, c] of [[0.3, Y.g - 0.35, Y.g, LIGHT], [0.45, Y.lime - 0.4, Y.lime + 0.15, LIGHT], [0.4, Y.brick - 0.2, Y.brick + 0.25, LIGHT], [1.2, Y.top - 1.2, Y.top - 0.6, LIGHT], [0.3, Y.top - 0.6, Y.top, LIME]]) band(B, walls, d, a, z, c, { skip });
  // small pointed gables over the second row of stone windows
  for (const [F, k] of [[N, n], [W, 7]]) for (let i = 0; i < k; i++) for (const d of [-1.25, 1.25]) { const x = ((i + 0.5) * F.len) / k + d, y = Y.g + 4.13 + 3.72; F.slab([[x - 0.95, y], [x + 0.95, y], [x + 0.12, y + 0.8], [x + 0.12, y + 1.1], [x - 0.12, y + 1.1], [x - 0.12, y + 0.8]], [], 0, 0.28, LIGHT, { cast: false }); }
  // --- the theatre's doors ---
  const F = N.F, a = 0, z = 3 * p, c = (a + z) / 2, dw = (z - a - 1) / 4, H = rectPts(c, z - a - 1, 0.001, 4);
  N.panel('street', a, z, 0, Y.g, 0, [H], -0.95, LIME); for (let i = 0; i < 4; i++) N.panel('door', a + 0.5 + i * dw, a + 0.5 + (i + 1) * dw, 0, 3.4, -0.85); N.box(a + 0.5, z - 0.5, 3.4, 4, -0.95, -0.7, '#a07a36'); for (let i = 1; i < 4; i++) N.box(a + 0.5 + i * dw - 0.14, a + 0.5 + i * dw + 0.14, 0, 4, -0.95, -0.6, '#a07a36');
  // --- the marquee: a box over the walk, the arch along its front, a tall board on each end ---
  const m0 = 1.5, m1 = 16.5, OUT = 3.8, y0 = 4.35, LM = m1 - m0, mid = (m0 + m1) / 2, yG = y0 + 0.35, yR = yG + 1.2, top = y0 + 4.9, T = 0.5;
  N.box(m0 + 0.1, m1 - 0.1, y0, yR, 0, OUT - T, '#9a8f80');
  const arch = Array.from({ length: 25 }, (_, k) => { const u = Math.PI * (1 - k / 24); return [mid + Math.cos(u) * (LM / 2 - T), yR + 0.45 + Math.sin(u) * 2.3]; }), hi = arch.map(([t, y], k) => { const u = Math.PI * (1 - k / 24); return [t + Math.cos(u) * 0.12, y + 0.42 * Math.max(0.35, Math.sin(u))]; });
  const e0 = m0 + T, e1 = m1 - T, field = [[e0, yR + 0.15], [e1, yR + 0.15], ...arch.slice().reverse()];
  N.slab([[e0, y0], [e1, y0], ...hi.slice().reverse()], [], OUT - T, OUT, TEAL); // (the front, its frame and back)
  N.skin('gold', (t, y) => [((t - m0) / LM) * 15, y - yG], rectPts(mid, e1 - e0 - 0.3, yG, yR), [], null, OUT + 0.06);
  N.skin('field', (t, y) => [((t - m0) / LM) * 15, y - yR], field.map(([t, y]) => [mid + (t - mid) * 0.98, y]), [], null, OUT + 0.06);
  for (let k = 0; k < 24; k++) { const [q, r] = [arch[k], arch[k + 1]]; N.geo(BULB, (q[0] + r[0]) / 2, (q[1] + r[1]) / 2 + 0.2, OUT + 0.1, '#ffe9b0', { cast: false, lit: '#ffe9b0' }); }
  for (let k = 0; k < 24; k++) N.geo(BULB, e0 + ((k + 0.5) * (e1 - e0)) / 24, y0 + 0.17, OUT + 0.1, '#ffe9b0', { cast: false, lit: '#ffe9b0' });
  for (const g of [0, 1]) { // the ends
    const x0 = g ? m1 - T : m0, x1 = x0 + T; N.box(x0, x1, y0, top, 0, OUT + 0.12, TEAL); N.box(x0 - 0.1, x1 + 0.1, top, top + 0.25, 0, OUT + 0.22, TEAL);
    const M = front(B, dress, F.at(g ? m1 : m0, 0), F.at(g ? m1 : m0, OUT), F.at(mid, OUT / 2)); M.panel('end', 0, M.len, y0, top, 0.08);
  }
  { const V = [[m0, 0], [m1, 0], [m1, OUT], [m0, OUT]], w = V.map(([t, d]) => { const q = F.at(t, d); return [q[0], y0 - 0.04, q[1]]; }); for (const A of [[0, 1, 2], [0, 2, 3]]) { const [i, j, k] = A.map((v) => w[v]), up = (j[2] - i[2]) * (k[0] - i[0]) - (j[0] - i[0]) * (k[2] - i[2]) > 0, Q = up ? [A[0], A[2], A[1]] : A; dress.tri(Q.map((v) => w[v]), [0, -1, 0], 'soffit', Q.map((v) => [((V[v][0] - m0) / LM) * 15, V[v][1]])); } }
  // --- the blade over the marquee's middle (the real one stands at its LaSalle end), square to the wall ---
  const bt = mid, b0 = 10, d0 = 0.75, HT2 = 0.26, up = (P) => P.map(([d, y]) => [d, y + b0]), ring = Array.from({ length: 28 }, (_, k) => [1.5 + Math.cos((k / 14) * Math.PI) * 1.9, BH + 0.5 + Math.sin((k / 14) * Math.PI) * 1.9]);
  for (const g of [-1, 1]) {
    const M = front(B, dress, F.at(bt, d0), F.at(bt, d0 + 3), F.at(bt - g * 3, d0 + 1.5)), reads = M.F.tx * M.F.nz - M.F.tz * M.F.nx > 0, uv = (d, y) => [d, y - b0];
    M.slab(up(PANEL), [], 0, HT2, '#c9973f'); M.skin(reads ? 'bladeA' : 'bladeB', uv, up(PANEL), [], null, HT2 + 0.05);
    M.slab(up(NAVY_P), [], 0, 0.14, NAVY); M.skin(reads ? 'bladeA' : 'bladeB', uv, up(NAVY_P), [], null, 0.19);
    M.slab(up(ring), [], 0, 0.14, NAVY); M.skin('disc', (d, y) => [d + 0.4, y - b0 - BH + 1.4], up(ring), [], null, 0.19);
  }
  for (const y of [13, 19, 25, 31]) N.box(bt - 0.08, bt + 0.08, y, y + 0.18, 0, d0, FRAME, { cast: false });
  for (const t of [4 * p, 7 * p, 10 * p, 13 * p]) lamp(N, t, 3.4, 0, 0.24);
  const M4 = [[m0, 0], [m1, 0], [m1, OUT], [m0, OUT]].map((q) => F.at(...q)), xs = M4.map((q) => q[0]), zs = M4.map((q) => q[1]); ctx.overheads?.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: y0, maxY: top + 0.3, minZ: Math.min(...zs), maxZ: Math.max(...zs) });
  ctx.dynamic?.push(dress.build()); const at = F.at(mid, 2);
  return { top: Y.top, solid: 70, overhangs: [{ x: at[0], z: at[1], r: 10 }] };
}
const BULB = new THREE.IcosahedronGeometry(0.11, 0);
/** The theatre's house behind the block (OSM way 210671540, whose outline runs under the Randolph front): plain brick, lower than the offices. */
const HOUSE = 210671540, HT = 34;
function house(B) { const P = [[-547.3, 169], [-547, 180.2], [-549.4, 180.2], [-549.1, 208.7], [-602.1, 209.2], [-602.2, 195.6], [-599.7, 195.6], [-599.7, 192.1], [-601.3, 192.1], [-601.5, 173.2], [-584, 173.1], [-584, 169.3]]; B.extrude({ outer: P, holes: [] }, 0, HT, '#7d766b', BRICK); for (const [d, y0, y1] of [[0.3, 5, 5.5], [0.4, HT - 1, HT]]) band(B, [P[3], P[4], P[8]], d, y0, y1, LIME, { skip: [1, 2] }); return { top: HT, solid: HT }; }
export const PALACE = [[HOUSE, { id: HOUSE, wall: BRICK, fam: 'brick', H: HT, noShops: true, build: house }], [ID, { id: ID, wall: BRICK, fam: 'brick', H: Y.top, noShops: true, build: palace }]];
