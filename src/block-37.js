// block-37.js — Block 37, the mall that fills the block across State Street from Macy's (Gensler, 2009; OSM way 124865494),
// drawn by id (signature.js) after photos, lighter than the landmarks: shops set back under a jutting glass and metal box
// five floors high. At the corners it's glass; along the fronts, staggered grey metal shingles with paler streaks running
// up them between louvres; in the middle of State, a run of glass bays hung with banners. A lit lift shaft stands
// by the corner on Randolph; on Dearborn, the entrance under its red band, a blank stone wall and a big screen.
// The box is geometry, its faces are painted. The two towers over it are plain glass, on the bake's own outlines. No
// name on it (the user: the block's name is a brand), nor the mall's slogans: the banners just say what's inside.
import * as THREE from 'three';
import { Dress, band, fill } from './facade-kit.js';
import { front, hash, pack } from './loop-kit.js';
import { TILE } from './shop-atlas.js';

const ID = 124865494;
const GREY = '#a7a9ad', LT = '#cdced0', DK = '#54565c', BLACK = '#1d1e23', RED = '#a3242c', STONE = '#cfc3b1';
const OUT = 0.9, Y = { shop: 4.6, box: 5.3, two: 6.1, skin: 10.4, top: 23.6 }; // how far the box stands out; the levels
const FLOORS = [Y.skin, 14.8, 19.2, Y.top], M = 4.6, SH = 28, HS = Y.top - Y.skin; // floors behind the glass; a pane group; the shingles
const NW = [-255.3, 151], NE = [-155.2, 150.2], SE = [-153.2, 267.5], SW = [-251.4, 268.9], INN = [-200, 240];

// --- painting (metres, y up) ---
/** One floor of glass M wide: three lights between thin mullions, a ceiling's lamps showing through. */
const glass = (s, h) => (g, emit) => {
  const lit = [0.95, 0.5, 0.25][s];
  if (emit) fill(g, `rgb(${Math.round(225 * lit)},${Math.round(205 * lit)},${Math.round(150 * lit)})`, -1, -1, M + 2, h + 2);
  else {
    const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, ['#97b2b3', '#829da2', '#718c94'][s]); q.addColorStop(1, ['#4f6a70', '#465e66', '#3e545d'][s]); fill(g, q, -1, -1, M + 2, h + 2);
    g.fillStyle = 'rgba(214,232,232,0.2)'; g.beginPath(); g.moveTo(0.3 + s, 0); g.lineTo(1.5 + s, 0); g.lineTo(2.9 + s, h); g.lineTo(1.7 + s, h); g.closePath(); g.fill();
  }
  for (let k = 0; k < 3; k++) fill(g, emit ? '#fff3cf' : 'rgba(240,232,200,0.5)', 0.4 + k * 1.5 + s * 0.2, h - 0.85 - s * 0.14, 0.8, 0.1);
  const F = emit ? '#000' : '#a9b0b1'; for (const x of [M / 3, (2 * M) / 3]) fill(g, F, x - 0.04, 0, 0.08, h); fill(g, F, -1, 1.05, M + 2, 0.08);
};
/** The metal skin: planks in staggered courses, streaks of pale ones climbing it, three bands of louvres. */
function shingle(g, emit) {
  if (emit) fill(g, '#000', -1, -1, SH + 2, HS + 2); else fill(g, '#85878c', -1, -1, SH + 2, HS + 2);
  const c = 0.55, w = 1.75, tone = ['#96989d', '#a0a2a6', '#aaacb0', '#a39da1', '#b2b3b6'];
  for (let j = 0; j * c < HS; j++) for (let i = -1; i <= SH / w; i++) {
    const x = (i + (Math.floor(j / 2) % 3) / 3) * w, y = j * c, d = (x - y * 0.55 + 40) % 9.3, on = d < 1.7 && hash(i, j, 3) < 0.88;
    if (emit) { if (on && hash(i, j, 4) < 0.75) fill(g, hash(Math.floor((x - y * 0.55) / 9.3), 1) < 0.6 ? '#6b5220' : '#4d4f55', x + 0.05, y + 0.06, w * 0.55, c - 0.1); continue; }
    fill(g, on ? (hash(i, j) < 0.7 ? '#e6e7e8' : '#cfcacc') : tone[Math.floor(hash(Math.floor(i / 2), Math.floor(j / 3), 1) * 5)], x, y, w, c);
    fill(g, 'rgba(24,24,32,0.4)', x, y, w, 0.07); if (hash(i, Math.floor(j / 2), 9) < 0.5) fill(g, 'rgba(24,24,32,0.28)', x, y, 0.05, c);
  }
  for (const y of [0, 5.9, 11.2]) { fill(g, emit ? '#000' : '#3c3e44', -1, y, SH + 2, 0.95); if (!emit) for (let k = 0; k < 4; k++) fill(g, '#96989c', -1, y + 0.08 + k * 0.23, SH + 2, 0.1); }
}
/** Lettering set to fit w × h about (x, y), upright or (turn) reading up the wall. */
function words(g, text, x, y, w, h, color, turn = false) {
  g.save(); g.translate(x, y); if (turn) g.rotate(Math.PI / 2); g.scale(1, -1);
  g.font = '600 100px "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color;
  const k = Math.min(w / (g.measureText(text)?.width || 1), h / 74); g.scale(k, k); g.fillText(text, 0, 4); g.restore();
}
const BAN = [1.1, 8.6];
const banner = (text, c, glow) => (g, emit) => { fill(g, emit ? glow : c, -1, -1, 4, 12); words(g, text, BAN[0] / 2, BAN[1] / 2, BAN[1] - 1.2, 0.62, emit ? '#8c8880' : '#f1ece4', true); };
const PAINT = {
  g0: glass(0, 4.4), g1: glass(1, 4.4), g2: glass(2, 4.4), r0: glass(0, 4.3), r1: glass(1, 4.3), shingle,
  banA: banner('SHOPPING + DINING', RED, '#2c090b'), banB: banner('CINEMA', BLACK, '#050506'), banC: banner('SHOPS', '#5b5d64', '#101012'),
  shaft(g, emit) { fill(g, emit ? '#8fb6ea' : '#a9c4da', -1, -1, 4, 6); for (const y of [0, 2.2]) fill(g, emit ? '#dbe9ff' : '#e6eff5', -1, y + 1.7, 4, 0.3); fill(g, emit ? '#38557e' : '#7d97ad', -1, 0, 4, 0.18); },
  // an entrance: four pairs of glass doors under a lit hall
  doors(g, emit) {
    const q = g.createLinearGradient(0, 0, 0, 4.6); q.addColorStop(0, emit ? '#a87a3c' : '#6d675d'); q.addColorStop(1, emit ? '#ffd998' : '#a89a7f'); fill(g, q, -1, -1, 12, 7);
    for (let k = 0; k < 5; k++) fill(g, emit ? '#fff0c8' : '#e9dcb8', 0.9 + k * 1.75, 3.5, 0.9, 0.16);
    const F = emit ? '#000' : '#33353b'; for (let k = 0; k <= 8; k++) fill(g, F, (k * 9) / 8 - (k % 2 ? 0.04 : 0.09), 0, k % 2 ? 0.08 : 0.18, k % 2 ? 2.7 : 4.6); fill(g, F, -1, 2.65, 11, 0.2); fill(g, F, -1, 0, 11, 0.14);
    for (let k = 1; k < 8; k += 2) for (const s of [-0.2, 0.13]) fill(g, emit ? '#000' : '#d5d6d8', (k * 9) / 8 + s, 0.9, 0.07, 0.8);
  },
  band(g, emit) { fill(g, emit ? '#5a1015' : RED, -1, -1, 14, 3); fill(g, emit ? '#ffe2b0' : '#e8d9c8', -1, 0.1, 14, 0.07); },
  garage(g, emit) { fill(g, emit ? '#3a3018' : '#24252a', -1, -1, 10, 7); for (let k = 0; k < 9; k++) fill(g, emit ? '#000' : '#5d5f65', -1, 3.1 + k * 0.17, 10, 0.08); fill(g, emit ? '#c9a45c' : '#8f8668', 0.6, 2.75, 5.8, 0.12); fill(g, emit ? '#000' : '#d8b23c', 0, 0, 0.18, 1.1); fill(g, emit ? '#000' : '#d8b23c', 6.82, 0, 0.18, 1.1); },
  // the screen: the skyline at dusk over a caption strip
  screen(g, emit) {
    const q = g.createLinearGradient(0, 0, 0, 5.4); q.addColorStop(0, '#f2a65e'); q.addColorStop(0.55, '#c9638a'); q.addColorStop(1, '#3f4f9c'); fill(g, q, -1, -1, 12, 8);
    for (let k = 0; k < 15; k++) fill(g, k % 2 ? '#2c3260' : '#3b4377', k * 0.66, 0, 0.6, 1.5 + hash(k, 5) * 2.1); fill(g, '#1f2550', 6, 0, 0.85, 4.6); fill(g, '#1f2550', 6.15, 4.6, 0.08, 0.6); fill(g, '#1f2550', 6.6, 4.6, 0.08, 0.6);
    fill(g, '#1c2f63', -1, 0, 12, 0.95); fill(g, '#e8edf6', 0.4, 0.55, 3.6, 0.16); fill(g, '#9fb0d6', 0.4, 0.25, 5.4, 0.12);
  },
};
const REGION = pack(1024, 1024, { g0: [M, 4.4, 30], g1: [M, 4.4, 30], g2: [M, 4.4, 30], r0: [M, 4.3, 30], r1: [M, 4.3, 30], shingle: [SH, HS, 28], banA: [...BAN, 40], banB: [...BAN, 40], banC: [...BAN, 40], shaft: [2.6, 4.4, 24], doors: [9, 4.6, 26], band: [12, 0.85, 34], garage: [7, 4.6, 20], screen: [9.4, 5.4, 26] });

function mall(B, b, ctx) {
  const dress = new Dress({ name: 'block37-dress', W: 1024, H: 1024, regions: REGION, paint: PAINT, glow: 0.5, bg: GREY }), small = { cast: false };
  // the body and the box round it (a band: its face, its top and its underside over the walk), the towers over them
  B.extrude({ outer: b.o, holes: [] }, 0, Y.top - 0.1, '#8d8f94', DK);
  band(B, b.o, OUT, Y.box, Y.top, GREY); band(B, b.o, OUT + 0.22, Y.box, Y.two, LT); band(B, b.o, OUT + 0.3, Y.top, Y.top + 0.6, LT); band(B, b.o, OUT + 0.12, Y.skin - 0.22, Y.skin, LT, small);
  for (const [k, wall, tint] of [[1, '#a9b4c0', '#b4c8d6'], [2, '#c3ccd4', '#9fbccd']]) {
    const p = b.parts[k], o = ctx.part(k); B.building({ outer: o, holes: p.h ?? [] }, Y.top - 1, p.H, wall, { style: 3, color: tint }, '#9da3ae');
    band(B, o, 0.3, p.H - 0.8, p.H + 0.5, LT); B.solids?.push({ o, y1: p.H });
  }

  /** The front p → q (left to right from the street): U the box's face, G the shops' wall under it. */
  const side = (p, q, seed) => {
    const G = front(B, dress, p, q, INN), U = front(B, dress, G.F.at(0, OUT), G.F.at(G.len, OUT), INN);
    let n = seed * 17;
    /** Glass from t0 to t1, `floors` high, n out: panes, floor lines, mullions standing proud. */
    const glaze = (t0, t1, d = 0.03, ys = FLOORS, kind = 'g') => {
      const k = Math.max(1, Math.round((t1 - t0) / M)), w = (t1 - t0) / k;
      for (let i = 0; i < k; i++) { for (let j = 0; j + 1 < ys.length; j++) U.panel(kind + Math.floor(hash(++n, j, seed) * (kind === 'g' ? 3 : 2)), t0 + i * w, t0 + (i + 1) * w, ys[j], ys[j + 1], d); if (i) U.box(t0 + i * w - 0.07, t0 + i * w + 0.07, ys[0], ys.at(-1), d - 0.05, d + 0.16, LT, small); }
      for (const y of ys.slice(1, -1)) U.box(t0, t1, y - 0.16, y + 0.16, d - 0.05, d + 0.1, GREY, small);
    };
    /** Metal shingles from t0 to t1, a tray standing off the wall. */
    const metal = (t0, t1) => { U.box(t0, t1, Y.skin + 0.05, Y.top - 0.05, -0.05, 0.4, LT); const r = REGION.shingle; U.skin('shingle', (t, y) => [t - t0, ((y - Y.skin) / HS) * r.mh], [[t0 + 0.15, Y.skin + 0.15], [t1 - 0.15, Y.skin + 0.15], [t1 - 0.15, Y.top - 0.15], [t0 + 0.15, Y.top - 0.15]], [], null, 0.43); };
    /** A banner standing out from the box at t, painted on both its faces. */
    const hang = (region, t, y0 = 11.4, d = 0.05) => {
      U.box(t - 0.07, t + 0.07, y0 - 0.1, y0 + BAN[1] + 0.1, d + 0.3, d + 0.4 + BAN[0] + 0.05, DK, small);
      for (const s of [-1, 1]) { const a = U.F.at(t, d + 0.38), c = U.F.at(t, d + 0.38 + BAN[0]), inn = U.F.at(t - s * 5, 0.9); let e = front(B, dress, a, c, inn); if (e.F.tx * e.F.nz - e.F.tz * e.F.nx < 0) e = front(B, dress, c, a, inn); e.panel(region, 0, e.len, y0, y0 + BAN[1], 0.1); }
    };
    /** Shops along t0 … t1: glass onto rooms in a dark frame, a door in every other one, a pier between. */
    const shops = (t0, t1) => {
      const k = Math.max(1, Math.round((t1 - t0) / 9.2)), w = (t1 - t0) / k, N = [G.F.nx, G.F.nz], kinds = [TILE.FINE, TILE.APPAREL, TILE.BOUTIQUE, TILE.FINE, TILE.DENIM, TILE.GOODS];
      for (let i = 0; i < k; i++) {
        const a = t0 + i * w + 0.35, z = t0 + (i + 1) * w - 0.35, tile = kinds[Math.floor(hash(i, seed, 11) * kinds.length)], m = (a + z) / 2;
        for (const [u, v] of [[a, m], [m, z]]) B.shopQuad(G.F.at(u, 0.06), G.F.at(v, 0.06), 0.45, 3.75, N, tile, true, '#3a3a42', 0, 9);
        G.box(a, z, 0, 0.45, 0, 0.16, BLACK, small); G.box(a, z, 3.75, Y.box, 0, 0.2, BLACK, small); G.box(m - 0.06, m + 0.06, 0.45, 3.75, 0, 0.15, BLACK, small);
        G.box(a - 0.35, a, 0, Y.box, 0, 0.3, DK, small); G.box(z, z + 0.35, 0, Y.box, 0, 0.3, DK, small);
        if (i % 2 === seed % 2) { const d = m + 0.06; G.box(d, d + 1.7, 0, 2.95, 0, 0.12, BLACK, small); B.shopQuad(G.F.at(d + 0.15, 0.14), G.F.at(d + 1.55, 0.14), 0.25, 2.8, N, tile, true, '#3a3a42', 0, 9); G.box(d + 0.24, d + 0.31, 0.9, 1.7, 0.14, 0.24, LT, small); }
      }
    };
    const entrance = (c) => { G.panel('doors', c - 4.5, c + 4.5, 0, Y.shop, 0.08); G.box(c - 4.8, c + 4.8, Y.shop, Y.box, 0, 0.2, BLACK, small); for (const s of [-1, 1]) G.box(c + s * 4.65 - 0.15, c + s * 4.65 + 0.15, 0, Y.shop, 0, 0.35, LT, small); };
    return { G, U, len: U.len, glaze, metal, hang, shops, entrance, ribbon: (t0, t1) => glaze(t0, t1, 0.03, [Y.two, Y.skin - 0.22], 'r') };
  };
  const post = (p) => { const g = new THREE.CylinderGeometry(0.55, 0.55, Y.box, 12, 1, true).translate(0, Y.box / 2, 0); B.geometry(g, new THREE.Matrix4().setPosition(p[0], 0, p[1]), '#b9bbbf'); };

  { // State Street, from Washington up to Randolph
    const s = side(SE, NE, 1), L = s.len, c = 58;
    s.ribbon(-OUT, L + OUT); s.glaze(-OUT, 12); s.metal(12, 12 + SH); s.metal(76, 76 + SH); s.glaze(76 + SH, L + OUT);
    for (let i = 0; i < 4; i++) { const t = 40 + i * 9, d = i % 2 ? 0.55 : 1.05; s.U.box(t + 0.1, t + 8.9, Y.skin, 24.8, -0.1, d, LT); s.glaze(t + 0.35, t + 8.65, d + 0.03, [10.7, 14.8, 19.2, 24.4]); } // (the bays, by turns nearer and further out)
    s.hang('banB', 12); ['banC', 'banA', 'banA'].forEach((r, i) => s.hang(r, 49 + i * 9, 11.4, 1.05)); s.hang('banB', 76, 11.4, 0.4);
    s.shops(0.8, c - 5); s.entrance(c); s.shops(c + 5, L - 0.8); s.U.box(c - 5, c + 5, 4.75, 5.05, -0.5, 1.4, LT, { bottom: true });
  }
  { // Randolph, from State to Dearborn: the lift shaft by the corner, the garage door further on
    const s = side(NE, NW, 2), L = s.len;
    s.ribbon(-OUT, 10.6); s.ribbon(13.4, L + OUT); s.glaze(-OUT, 10.6); s.glaze(13.4, 24); s.metal(24, 24 + SH); s.glaze(24 + SH, 72); s.metal(72, L + OUT - 0.4);
    s.U.box(10.6, 13.4, Y.box, 24.9, -0.1, 0.5, LT); for (let j = 0; j < 4; j++) s.U.panel('shaft', 10.75, 13.25, 6.2 + j * 4.6, 6.2 + (j + 1) * 4.6, 0.53);
    s.entrance(12); s.shops(0.8, 7); s.shops(17, 80); s.G.panel('garage', 80.4, 88, 0, Y.shop, 0.08); s.G.box(80, 88.4, Y.shop, Y.box, 0, 0.25, DK, small); s.shops(88.4, L - 0.8); s.hang('banB', 24 + SH);
  }
  { // Washington, from Dearborn to State: the offices' glass foot, then the mall
    const s = side(SW, SE, 3), L = s.len;
    s.ribbon(-OUT, L + OUT); s.glaze(-OUT, 28); s.metal(28, 28 + SH); s.glaze(28 + SH, 72); s.metal(72, 86); s.glaze(86, L + OUT); s.hang('banA', 72); s.shops(0.8, L - 0.8);
  }
  { // Dearborn, north of the old substation
    const s = side(NW, [-253.9, 205.1], 4), L = s.len;
    s.ribbon(-OUT, L); s.glaze(-OUT, 13); s.metal(13, 13 + SH); s.glaze(13 + SH, L); s.shops(0.8, L - 0.5);
  }
  { // … and south of it: the entrance, the stone wall, the screen on its lattice
    const s = side([-253.9, 228.7], [-253.3, 263.3], 5), L = s.len;
    s.glaze(0, L + OUT, 0.03, [Y.two, Y.skin - 0.22, 14.8, 19.2, Y.top]);
    s.entrance(6); s.U.box(0.4, 12, 4.55, 5.45, -0.9, 0.5, RED, { bottom: true }); s.U.panel('band', 0.4, 12, 4.55, 5.45, 0.53);
    s.G.box(12.2, 22, 0, 11.4, 0, OUT + 0.35, STONE); for (const y of [3.8, 7.6]) s.G.box(12.2, 22, y, y + 0.05, OUT + 0.3, OUT + 0.38, '#a99d8b', small);
    s.shops(22.2, L); s.U.box(22.2, L + 0.5, Y.two, 12.4, 0, 0.3, GREY); for (let t = 22.6; t < L; t += 3.9) s.U.box(t, t + 0.25, Y.two, 12.4, 0.3, 0.5, DK, small); s.U.box(23.4, 33.2, 6.4, 12.1, 0.3, 0.75, BLACK); s.U.panel('screen', 23.6, 33, 6.55, 11.95, 0.78);
  }
  for (const p of [NE, SE, SW, NW]) post(p);
  ctx.dynamic?.push(dress.build());
  return { top: Y.top, solid: 22, boxes: [1, 2].map((k) => ({ ring: b.parts[k].o, top: b.parts[k].H })) };
}
export const BLOCK_37 = [[ID, { id: ID, wall: '#a3a8ae', fam: 'tower', noShops: true, build: mall }]];
