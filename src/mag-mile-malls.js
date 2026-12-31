// mag-mile-malls.js — the two malls up Michigan Avenue, drawn by id (signature.js) after photos, as lightly as Block 37
// (block-37.js): painted panels on plain bodies, relief only where it shows from the street, State Street's rooms behind
// the shop glass.
//   Water Tower Place (Loebl Schlossman, 1975; OSM way 64627674): a white marble box twelve floors high, blank but for
//   three bands of windows near its top, a curved steel and glass bay each side of its two Michigan corners, and the
//   white gridded tower at the back.
//   900 North Michigan (Kohn Pedersen Fox, 1989; OSM way 31064552): limestone over a brown granite street floor, two
//   pavilions with black-framed show windows and tall windows above, between them the entrance's great glass doorway and a
//   round window; behind, the limestone tower with its four lanterns.
// No names on them, the malls' or the stores' (the user: those are brands).
import * as THREE from 'three';
import { Dress, band, fill, ringOut } from './facade-kit.js';
import { front, hash, pack } from './loop-kit.js';
import { TILE } from './shop-atlas.js';

const BLACK = '#1f2025', STEEL = '#b4b7bc', small = { cast: false };

/** Shop windows along t0 … t1 of the front W, their glass at n: rooms behind y0 … y1, a door in every other one, piers `pier` wide standing d out. */
function displays(B, W, t0, t1, { w = 9, y0 = 0.6, y1 = 4.4, top, n = 0.06, d = 0.35, pier = 1.2, stone, foot = BLACK, tiles, seed = 1 }) {
  const k = Math.max(1, Math.round((t1 - t0) / w)), s = (t1 - t0) / k, N = [W.F.nx, W.F.nz], glass = (a, z, b, t, tile, o = 0) => B.shopQuad(W.F.at(a, n + o), W.F.at(z, n + o), b, t, N, tile, true, '#3a3a42', 0, 9);
  for (let i = 0; i < k; i++) {
    const a = t0 + i * s + pier / 2, z = t0 + (i + 1) * s - pier / 2, m = (a + z) / 2, tile = tiles[Math.floor(hash(i, seed, 11) * tiles.length)];
    glass(a, m, y0, y1, tile); glass(m, z, y0, y1, tile);
    W.box(a, z, 0, y0, 0, n + 0.08, foot, small); W.box(m - 0.05, m + 0.05, y0, y1, 0, n + 0.1, BLACK, small);
    if (i % 2) { W.box(m, m + 1.7, 0, 2.95, 0, n + 0.07, BLACK, small); glass(m + 0.15, m + 1.55, 0.25, 2.8, tile, 0.09); }
  }
  for (let i = 0; i <= k; i++) W.box(t0 + i * s - pier / 2, t0 + i * s + pier / 2, 0, top, 0, d, stone, small);
  W.box(t0, t1, y1, top, 0, d - 0.08, stone, small);
}
/** Glass doors across mw, a lit hall behind: `high` = the height of the glass over them. */
const doorway = (mw, high, n) => (g, emit) => {
  const q = g.createLinearGradient(0, 0, 0, high); q.addColorStop(0, emit ? '#c08c48' : '#7d756a'); q.addColorStop(1, emit ? '#ffe0a4' : '#aeb4b2'); fill(g, q, -1, -1, mw + 2, high + 2);
  const F = emit ? '#000' : '#4a4d53'; for (let y = 4.2; y < high - 0.6; y += 1.5) { fill(g, F, -1, y, mw + 2, 0.1); fill(g, emit ? '#fff3d2' : 'rgba(255,244,214,0.55)', mw * 0.2, y + 0.55, mw * 0.6, 0.16); }
  for (let k = 0; k <= n; k++) fill(g, F, (k * mw) / n - 0.06, 0, 0.12, high); for (let k = 0; k < n; k++) { fill(g, F, ((k + 0.5) * mw) / n - 0.03, 0, 0.06, 2.8); for (const s of [-0.18, 0.11]) fill(g, emit ? '#000' : '#e2e3e5', ((k + 0.5) * mw) / n + s, 0.9, 0.07, 0.8); }
  fill(g, F, -1, 2.75, mw + 2, 0.35); fill(g, F, -1, 0, mw + 2, 0.14);
};
/** A window's glass: dark, its foot reflecting, or (emit) lit. */
const light = (g, emit, x, y, w, h, on) => { if (emit) { fill(g, on ? '#e2b871' : '#14130f', x, y, w, h); return; } const q = g.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, '#64788a'); q.addColorStop(1, '#2a323d'); fill(g, q, x, y, w, h); fill(g, 'rgba(12,14,24,0.4)', x, y + h - 0.2, w, 0.2); };

// ================================================ Water Tower Place ================================================
const MARBLE = '#f7f6f2', GREYM = '#bcbdc0', WY = { base: 6.4, top: 55 }, BAY = 9.3, WH = WY.top - WY.base;
const marble = (s) => (g, emit) => {
  if (emit) fill(g, '#000', -1, -1, BAY + 2, WH + 2); else fill(g, MARBLE, -1, -1, BAY + 2, WH + 2);
  if (!emit) { // slabs of white marble, each its own grey, a dark seam between the bays
    for (let j = 0; j * 1.62 < WH; j++) for (let i = 0; i < 4; i++) { const c = hash(i, j, s); fill(g, `rgba(146,150,158,${(c * 0.2).toFixed(3)})`, (i * BAY) / 4, j * 1.62, BAY / 4, 1.62); }
    for (let j = 1; j * 1.62 < WH; j++) fill(g, 'rgba(96,98,108,0.4)', -1, j * 1.62, BAY + 2, 0.05); for (let i = 1; i < 4; i++) fill(g, 'rgba(96,98,108,0.3)', (i * BAY) / 4, 0, 0.05, WH);
    fill(g, '#6d6f77', 0, 0, 0.09, WH); fill(g, '#6d6f77', BAY - 0.09, 0, 0.09, WH);
  }
  [[30.4, 3], [35, 2.8], [39.4, 3.1]].forEach(([y, h], r) => { // the three bands: two of windows, one of louvres
    if (r === 2) { if (!emit) { fill(g, '#2f3239', 0.75, y, BAY - 1.5, h); for (let k = 0; k < 6; k++) fill(g, '#4d5058', 0.75, y + 0.15 + k * 0.5, BAY - 1.5, 0.12); } return; }
    for (let k = 0; k < 3; k++) light(g, emit, 0.75 + (k * (BAY - 1.5)) / 3, y, (BAY - 1.5) / 3, h, hash(k, r, s) < 0.55);
    for (let k = 1; k < 3; k++) fill(g, emit ? '#000' : '#33363d', 0.75 + (k * (BAY - 1.5)) / 3 - 0.05, y, 0.1, h);
  });
};
const WPAINT = {
  marA: marble(1), marB: marble(4), entry: doorway(12, 5.2, 4),
  vent(g, emit) { if (emit) return; fill(g, MARBLE, -1, -1, 12, 6); for (let k = 0; k < 4; k++) { fill(g, '#3a3d44', 0.6 + k * 2.1, 0.3, 1.8, 2.9); fill(g, STEEL, 0.6 + k * 2.1, 0.3, 0.7, 2.9); } },
  // the curved bays: a tall picture window of plain colours, over a brushed steel drum
  show(g, emit) { const q = g.createLinearGradient(0, 0, 9, 10); q.addColorStop(0, '#2f8f86'); q.addColorStop(0.5, '#d8c9a4'); q.addColorStop(1, '#a23b6e'); fill(g, q, -1, -1, 12, 12); for (const [x, y, r, c] of [[2, 3, 1.9, '#f0e3c2'], [5.6, 6.6, 2.3, '#c9527f'], [6.8, 2.2, 1.4, '#25706b'], [2.4, 7.8, 1.2, '#e6a24c']]) { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } if (emit) fill(g, 'rgba(0,0,0,0.35)', -1, -1, 12, 12); for (let k = 0; k <= 4; k++) fill(g, emit ? '#000' : '#4b4e55', k * 2.1 - 0.05, 0, 0.1, 10); for (const y of [0, 3.3, 6.6]) fill(g, emit ? '#000' : '#4b4e55', -1, y, 12, 0.09); },
  drum(g, emit) { if (emit) return; for (let k = 0; k < 24; k++) fill(g, ['#a4a8ae', '#c6c9cd', '#dfe1e3', '#b9bcc1'][Math.floor(hash(k, 2) * 4)], k * 0.35, -1, 0.36, 7); for (let k = 1; k < 4; k++) fill(g, 'rgba(60,62,72,0.5)', k * 2.1, 0, 0.05, 4); fill(g, 'rgba(60,62,72,0.4)', -1, 0, 12, 0.18); },
};
const WREG = pack(1024, 1024, { marA: [BAY, WH, 17], marB: [BAY, WH, 17], show: [8.4, 9.8, 32], drum: [8.4, 3.6, 28], vent: [BAY, 3.6, 24], entry: [12, 5.2, 28] });

function waterTowerPlace(B, b, ctx) {
  const [NW, NE, SE, SW] = b.o, INN = [275, -1361], dress = new Dress({ name: 'wtp-dress', W: 1024, H: 1024, regions: WREG, paint: WPAINT, glow: 0.5, bg: MARBLE }), SKIN = 0.35;
  B.extrude({ outer: b.o, holes: [] }, 0, WY.base + 0.1, GREYM, GREYM); B.extrude({ outer: ringOut(b.o, SKIN), holes: [] }, WY.base, WY.top, '#c9c9c6', MARBLE);
  band(B, b.o, SKIN, WY.base - 0.1, WY.base, GREYM); band(B, b.o, SKIN + 0.12, WY.top - 0.5, WY.top + 0.5, MARBLE, small); // (the box's underside; its rim)
  B.building({ outer: b.parts[0].o, holes: [] }, WY.top - 0.5, 60, MARBLE, { style: 0, color: '#3d444f' }, '#c9c9c6');
  const T = ctx.part(2); B.building({ outer: T, holes: [] }, WY.top - 0.5, 146, '#ecebe7', { style: 1, color: '#4a5361' }, MARBLE); B.building({ outer: T, holes: [] }, 149.5, 261, '#ecebe7', { style: 1, color: '#4a5361' }, MARBLE);
  B.extrude({ outer: ringOut(T, 0.15), holes: [] }, 146, 149.5, MARBLE); B.solids?.push({ o: T, y1: 261 });

  const TILES = [TILE.FINE, TILE.APPAREL, TILE.BOUTIQUE, TILE.FINE, TILE.GOODS];
  /** One face, p → q left to right from the street. */
  const face = (p, q, seed, vents = []) => {
    const W = front(B, dress, p, q, INN), L = W.len, n = Math.round(L / BAY), s = (L + 2 * SKIN) / n;
    for (let i = 0; i < n; i++) {
      const a = -SKIN + i * s; W.panel(hash(i, seed) < 0.5 ? 'marA' : 'marB', a, a + s, WY.base, WY.top - 0.5, SKIN + 0.03);
      if (vents.includes(i)) W.panel('vent', a + 0.3, a + s - 0.3, WY.base + 0.6, WY.base + 4.2, SKIN + 0.06);
    }
    for (const y of [36.1, 40.6, 45]) W.box(-SKIN, L + SKIN, y - 0.1, y + 0.75, SKIN, SKIN + 0.18, MARBLE, small); // (the sills between the window bands stand proud)
    return W;
  };
  /** A curved bay about t = c on W: the drum, the picture window over it, in a marble frame. */
  const bow = (W, c) => {
    const w = 7.2, d = 1.7, n = 8, at = (k, o = 0) => { const a = (k / n) * 2 - 1; return W.F.at(c + (a * (w + o)) / 2, SKIN + d * Math.sqrt(1 - a * a * 0.82) + o * 0.5 - 0.3); }, run = 8.4;
    const wrap = (region, y0, y1, o) => { const r = WREG[region]; for (let k = 0; k < n; k++) { const P = [at(k, o), at(k + 1, o)], u = [(k * run) / n, ((k + 1) * run) / n], m = W.F.at(c + (((k + 0.5) / n) * 2 - 1) * 2.6, 1), z = W.F.at(c, 0), l = Math.hypot(m[0] - z[0], m[1] - z[1]), N = [(m[0] - z[0]) / l, 0, (m[1] - z[1]) / l], Q = [[...P[0], y0, u[0], 0], [...P[1], y0, u[1], 0], [...P[1], y1, u[1], r.mh], [...P[0], y1, u[0], r.mh]]; for (const T of [[0, 1, 2], [0, 2, 3]]) dress.tri(T.map((i) => [Q[i][0], Q[i][2], Q[i][1]]), N, region, T.map((i) => [Q[i][3], Q[i][4]])); } };
    const slab = (y0, y1, o, col) => B.extrude({ outer: [W.F.at(c - (w + o) / 2, -0.1), ...Array.from({ length: n + 1 }, (_, k) => at(k, o)), W.F.at(c + (w + o) / 2, -0.1)], holes: [] }, y0, y1, col, col, small);
    wrap('drum', 7.2, 10.8, 0.25); wrap('show', 11.3, 21.1, 0); slab(10.8, 11.3, 0.5, STEEL); slab(21.1, 21.8, 0.5, GREYM); slab(6.9, 7.2, 0.45, STEEL);
    for (let k = 0; k < n; k++) { const P = [at(k, 0.45), at(k + 1, 0.45)], e = (k2) => W.F.at(c + ((k2 / n) * 2 - 1) * (w / 2), 0); B.face([P[0][0], 6.9, P[0][1]], [P[1][0], 6.9, P[1][1]], [e(k + 1)[0], 6.9, e(k + 1)[1]], [e(k)[0], 6.9, e(k)[1]], [0, -1, 0], '#8d9096'); }
    for (const s of [-1, 1]) W.box(c + s * (w / 2 + 0.55) - 0.45, c + s * (w / 2 + 0.55) + 0.45, WY.base, 21.8, SKIN, SKIN + 0.5, GREYM);
  };
  const shop = (W, t0, t1, seed) => displays(B, W, t0, t1, { w: 9.2, y0: 0.5, y1: 4.9, top: WY.base, stone: GREYM, pier: 1.7, d: 0.4, tiles: TILES, seed });
  const doors = (W, c, w, y1) => { W.panel('entry', c - w / 2, c + w / 2, 0, y1, 0.08); W.box(c - w / 2 - 0.2, c + w / 2 + 0.2, y1, WY.base, 0, 0.45, STEEL, small); W.box(c - w / 2 - 0.4, c + w / 2 + 0.4, y1 - 0.1, y1 + 0.3, 0.3, 2.2, STEEL, { bottom: true }); };

  const w = face(NW, SW, 1, [2, 3, 4]), L = w.len; bow(w, 5.4); bow(w, L - 5.4); shop(w, 0.6, 24.5, 1); doors(w, L / 2, 14, 5); shop(w, L - 24.5, L - 0.6, 2);
  const s = face(SW, SE, 2, [3, 4, 5]); bow(s, 5.4); shop(s, 0.6, 84, 3); doors(s, 93, 14, 5); shop(s, 102, 129, 4);
  const n = face(NE, NW, 3); bow(n, n.len - 5.4); shop(n, n.len - 38, n.len - 0.6, 5); doors(n, 60, 12, 5);
  face(SE, NE, 4);
  ctx.dynamic?.push(dress.build());
  return { top: 60, solid: 54, boxes: [{ ring: T, top: 261 }] };
}

// ================================================ 900 North Michigan ================================================
const LIME = '#dccfb4', PALE = '#e9dfc9', GRAN = '#a48c82', GRAND = '#7d6a64', NY = { base: 7.2, course: 19, top: 40 }, PAV = 21.6, MID = 22.4, SIDE = 10.8, NH = NY.top - NY.base;
/** Limestone in big slabs, a little stained. */
const lime = (g, w, s) => { fill(g, LIME, -1, -1, w + 2, NH + 2); for (let j = 0; j * 1.5 < NH; j++) for (let i = 0; i * 2.7 < w; i++) fill(g, `rgba(${hash(i, j, s) < 0.5 ? '122,98,66' : '255,250,232'},${(hash(i, j, s + 3) * 0.14).toFixed(3)})`, i * 2.7, j * 1.5, 2.7, 1.5); for (let j = 1; j * 1.5 < NH; j++) fill(g, 'rgba(104,84,60,0.3)', -1, j * 1.5, w + 2, 0.05); for (let i = 1; i * 2.7 < w; i++) fill(g, 'rgba(104,84,60,0.2)', i * 2.7, 0, 0.05, NH); };
/** The upper wall of a pavilion or a side bay: n tall windows between fluted piers, square grilles over them. */
const upper = (w, n, s) => (g, emit) => {
  if (emit) fill(g, '#000', -1, -1, w + 2, NH + 2); else lime(g, w, s);
  const p = w / n, y = 21.4;
  for (let i = 0; i < n; i++) {
    const c = (i + 0.5) * p, x = c - 1.3; for (const [a, h] of [[0, 3], [3.7, 3]]) light(g, emit, x, y + a, 2.6, h, hash(i, a, s) < 0.6);
    const F = emit ? '#000' : '#54504a'; fill(g, F, x, y + 3, 2.6, 0.7); for (const k of [0, 0.85, 1.7, 2.55]) fill(g, F, x + k, y, 0.08, 6.7); if (emit) continue;
    g.strokeStyle = '#b9ab90'; g.lineWidth = 0.08; g.beginPath(); g.moveTo(x + 0.95, y + 3.05); g.lineTo(x + 1.65, y + 3.65); g.moveTo(x + 1.65, y + 3.05); g.lineTo(x + 0.95, y + 3.65); g.stroke();
    fill(g, '#5a554e', c - 0.75, 29.3, 1.5, 1.3); g.strokeStyle = LIME; g.lineWidth = 0.1; g.beginPath(); g.moveTo(c - 0.75, 29.3); g.lineTo(c + 0.75, 30.6); g.moveTo(c + 0.75, 29.3); g.lineTo(c - 0.75, 30.6); g.stroke();
    for (const e of i ? [i * p] : [0, w]) { fill(g, PALE, e - 0.8, 12.9, 1.6, 8.4); for (let k = -3; k <= 3; k++) fill(g, 'rgba(96,76,54,0.62)', e + k * 0.22 - 0.03, 12.9, 0.07, 8.4); fill(g, GRAN, e - 0.95, 12.6, 1.9, 0.35); } // (the flutes under the piers)
  }
};
const NPAINT = {
  pav: upper(PAV, 4, 1), side: upper(SIDE, 2, 5),
  mid(g, emit) {
    if (emit) fill(g, '#000', -1, -1, MID + 2, NH + 2); else lime(g, MID, 8);
    const c = MID / 2, y = 21.6, r = 3.5; // the round window
    if (emit) g.fillStyle = '#f2d59a'; else { const q = g.createLinearGradient(0, y - r, 0, y + r); q.addColorStop(0, '#7d95aa'); q.addColorStop(1, '#3a4757'); g.fillStyle = q; } g.beginPath(); g.arc(c, y, r, 0, 7); g.fill();
    g.save(); g.beginPath(); g.arc(c, y, r, 0, 7); g.clip(); for (let k = -2; k <= 2; k++) { fill(g, emit ? '#000' : '#d9cfb8', c + k * 1.3 - 0.07, y - r, 0.14, 2 * r); fill(g, emit ? '#000' : '#d9cfb8', c - r, y + k * 1.3 - 0.07, 2 * r, 0.14); } g.restore();
    for (let i = 0; i < 4; i++) { light(g, emit, 2.6 + i * 4.6, 27.9, 3.3, 2, hash(i, 6) < 0.7); if (!emit) fill(g, GRAND, 2.6 + i * 4.6, 30, 3.3, 0.18); }
  },
  door: doorway(8.4, 11.2, 4), small: doorway(6, 4.6, 2),
};
const NREG = pack(2048, 1024, { pav: [PAV, NH, 26], mid: [MID, NH, 26], side: [SIDE, NH, 26], door: [8.4, 11.2, 36], small: [6, 4.6, 34] });

function nineHundred(B, b, ctx) {
  const INN = [60, -1545], dress = new Dress({ name: 'nine-dress', W: 2048, H: 1024, regions: NREG, paint: NPAINT, glow: 0.5, bg: LIME });
  B.extrude({ outer: b.o, holes: [] }, 0, NY.top, '#c9bfa8', LIME);
  const TILES = [TILE.FINE, TILE.BOUTIQUE, TILE.FINE, TILE.APPAREL];
  const trims = (W, a, z, n) => { W.box(a, z, NY.base - 1.1, NY.base, n - 0.3, n + 0.3, GRAN); W.box(a, z, NY.course - 0.2, NY.course + 0.25, n - 0.3, n + 0.2, GRAN, small); W.box(a, z, NY.top - 0.7, NY.top + 0.5, n - 0.5, n + 0.35, PALE); };
  const shop = (W, a, z, n, seed) => displays(B, W, a, z, { w: 9.6, y0: 0.6, y1: 4.7, top: NY.base - 1, n: n + 0.05, d: n + 0.3, pier: 2, stone: GRAN, foot: GRAND, tiles: TILES, seed });
  /** A show window in a black marble frame, a real display behind its glass. */
  const show = (W, c, y, n, k) => { W.box(c - 2.4, c + 2.4, y, y + 4.8, n, n + 0.22, '#2b2f33', small); B.shopQuad(W.F.at(c - 1.7, n + 0.26), W.F.at(c + 1.7, n + 0.26), y + 0.7, y + 4.1, [W.F.nx, W.F.nz], TILES[k % 3], true, '#3a3a42', 0, 9); };
  /** Side bays from a to z. */
  const bays = (W, a, z, n, seed) => { const k = Math.max(1, Math.round((z - a) / SIDE)), s = (z - a) / k; W.box(a, z, 0, NY.top - 0.1, -1, n, LIME); for (let i = 0; i < k; i++) W.panel('side', a + i * s, a + (i + 1) * s, NY.base, NY.top, n + 0.03); trims(W, a, z, n); shop(W, a, z, n, seed); };

  { // Michigan Avenue: a pavilion, the entrance, a pavilion
    const W = front(B, dress, [157.4, -1507.2], [156.1, -1572.7], INN), L = W.len, m0 = (L - MID) / 2, m1 = m0 + MID, c = L / 2, n = 0.9;
    for (const [a, z, k] of [[0, m0, 1], [m1, L, 2]]) {
      W.box(a, z, 0, NY.top - 0.1, -1, n, LIME); W.panel('pav', a, z, NY.base, NY.top, n + 0.03); trims(W, a, z, n); shop(W, a, z, n, k);
      for (const [i, u] of [0.27, 0.73].entries()) for (const y of [7.7, 13.2]) show(W, a + (z - a) * u, y, n, i + (y > 9 ? 1 : 0));
    }
    W.box(m0, m1, 0, NY.top - 0.1, -1, 0.2, LIME); W.panel('mid', m0, m1, NY.base, NY.top, 0.23); W.box(m0, m1, NY.top - 0.7, NY.top + 0.5, -0.5, 0.55, PALE);
    for (const s of [-1, 1]) { // stepped piers either side, a shop door in each step, the portal's jambs
      W.box(c + s * 9.7 - 1.5, c + s * 9.7 + 1.5, NY.base, 27, 0, 0.6, LIME); W.box(c + s * 9.7 - 1.6, c + s * 9.7 + 1.6, 27, 27.5, 0, 0.75, GRAN, small);
      W.box(c + s * 7.3 - 1, c + s * 7.3 + 1, NY.base, 22.5, 0, 0.42, LIME); W.box(c + s * 7.3 - 1.1, c + s * 7.3 + 1.1, 22.5, 22.9, 0, 0.55, GRAN, small);
      const a = Math.min(c + s * 5.6, c + s * 11.2), z = Math.max(c + s * 5.6, c + s * 11.2); W.box(a, z, 0, NY.base, 0, 0.6, GRAN); W.panel('small', a + 0.9, z - 0.9, 0, 4.6, 0.64); W.box(a + 0.7, z - 0.7, 4.6, 5.2, 0.5, 0.85, STEEL, small);
      W.box(c + s * 4.9 - 0.75, c + s * 4.9 + 0.75, 0, 13.4, 0, 1.1, GRAN);
    }
    W.panel('door', c - 4.2, c + 4.2, 0, 11.2, 0.3); W.box(c - 5.65, c + 5.65, 11.2, 13.4, 0, 1.1, GRAN); W.box(c - 5.9, c + 5.9, 13.4, 13.9, 0, 1.3, GRAND); // (the portal; no name on it)
    W.box(c - 4.2, c + 4.2, 3.2, 3.6, 0.3, 1.5, STEEL, { bottom: true });
    W.geo(new THREE.TorusGeometry(3.65, 0.3, 5, 28), c, NY.base + 21.6, 0.25, GRAN, small);
  }
  { // Delaware Place: the mall's side, then the back block (a neighbour fills the gap between them)
    const W = front(B, dress, [68.9, -1505.5], [157.4, -1507.2], INN); bays(W, 0, W.len, 0.35, 3);
    for (const u of [W.len - 5.4, W.len - 16.2]) for (const y of [7.7, 13.2]) show(W, u, y, 0.35, y > 9 ? 1 : 0);
    const G = front(B, dress, [-37.3, -1503.3], [23, -1504.4], INN); bays(G, 0, G.len, 0.35, 5);
  }
  { // Walton and Rush
    const W = front(B, dress, [156.1, -1572.7], [-60, -1568], INN); bays(W, 0, W.len, 0.4, 6);
    for (const u of [5.4, 16.2]) for (const y of [7.7, 13.2]) show(W, u, y, 0.4, y > 9 ? 1 : 0);
    const R = front(B, dress, [-60, -1568], [-37.3, -1503.3], INN); bays(R, 0, R.len, 0.35, 7);
  }
  // the tower, stepped in as it rises; the four lanterns
  const T = ctx.part(1), Z = [-1571.6, -1506.8], F = { style: 1, color: '#56707a' };
  B.building({ outer: T, holes: [] }, NY.top - 1, 150, '#e2d6bd', F, '#c9bfa8'); band(B, T, 0.4, 149, 150.4, PALE);
  const up = ringOut(T, -2.6); B.building({ outer: up, holes: [] }, 149, 238, '#e2d6bd', F, '#c9bfa8'); band(B, up, 0.4, 237, 238.6, PALE); B.solids?.push({ o: T, y1: 150 });
  for (const x of [105, 124]) for (const z of [Z[0] + 9, Z[1] - 9]) {
    const o = (r) => ({ outer: [[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]], holes: [] });
    B.extrude(o(5.2), 237, 246, PALE, '#e2d6bd'); B.building(o(4.1), 246, 254, '#e2d6bd', { style: 3, color: '#a9d2d6' }, PALE); B.extrude(o(4.9), 254, 255, PALE);
    B.geometry(new THREE.ConeGeometry(6.4, 7.5, 4, 1, true).rotateY(Math.PI / 4), new THREE.Matrix4().setPosition(x, 258.7, z), '#9fb0b8');
  }
  ctx.dynamic?.push(dress.build());
  return { top: NY.top, solid: 39, boxes: [{ ring: T, top: 238 }] };
}

const O900 = [[23, -1504.4], [-37.3, -1503.3], [-60, -1568], [156.1, -1572.7], [157.4, -1507.2], [68.9, -1505.5], [68.6, -1518.6], [55.1, -1518.3], [53.2, -1524.5], [22.4, -1524.1], [16.6, -1522]];
const T900 = [[93.5, -1506.1], [93.5, -1506.8], [88.6, -1506.7], [88.7, -1505.9], [68.9, -1505.5], [68.7, -1514.4], [95.1, -1515.1], [93.8, -1571.4], [131.9, -1572.3], [132.7, -1506.8]];
export const MAG_MALLS = [
  [64627674, { id: 64627674, wall: MARBLE, fam: 'stone', noShops: true, build: waterTowerPlace }],
  [31064552, { id: 31064552, wall: LIME, fam: 'stone', parts: [{ o: O900, H: NY.top }, { o: T900, H: 245 }], noShops: true, build: nineHundred }], // (the bake left its base 12 m high)
];
