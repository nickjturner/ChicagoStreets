// symphony.js — Symphony Center (Orchestra Hall, 220 S Michigan, 1904; OSM way 145493030), an ordinary OSM building drawn by
// id (signature.js) after the user's photo of it: the limestone street floor with its three red doors, over them the
// great arched windows with their balustrades between pedimented ones, the composers' names along the frieze, four floors
// of brick with stone edges, a stone attic floor hung with garlands under the deep bracketed cornice and its balustrade;
// a slim brick bay to the south of it, and the narrow rose-coloured annex with its oriels to the north. Down the middle
// hangs the tall red-and-black banner: a stave across it with a treble clef (the user's choice, in place of the hall's
// own emblem and lettering). Walls are smooth: no brick or block joints (the user's choice, 2026-12-30, as the Art
// Institute's). The openings are cut through a skin of wall and the detail painted (facade-kit.js).
import * as THREE from 'three';
import { Dress, archPts, carved, eggs, lathe, moulding, rectPts, wall } from './facade-kit.js';

const ID = 145493030;
const BRICK = '#9c6a56', STONE = '#ebe3cf', LIGHT = '#f7f1e2', SHADE = '#b3a894', ROSE = '#a78480', ROSE_LT = '#c0a29c', ROOF = '#8b8580', GREEN = '#5d7d4c';
const LINE = 'rgba(82,70,54,0.6)', RED = '#e23a2c', BLACK = '#17171c', INK = '#f6f2e8';

/** The front's measures (m): t runs to the viewer's right (north) from the middle of the hall's own front. */
const M = {
  H0: -14.95, H1: 14.95, S: -18.45, N: 18.45, // the hall; the brick bay's end; the annex's
  G: 4.8, F1: 14.2, F2: 29.7, F3: 32.2, C: 34.3, // tops: the street floor, the stone floor, the brick, the attic floor, the cornice
  ARCH: { c: [-5.5, 0, 5.5], w: 3.5, y0: 6.1, ys: 9.7 }, SIDE: { c: [-11.1, 11.1], w: 1.8, y0: 6.1, y1: 9.0 },
  DOOR: { c: [-5.5, 0, 5.5], w: 3.5, h: 3.55 }, SHOP: { c: [-11.1, 11.1], w: 3.4, y0: 0.8, y1: 3.55 },
  BAY: 2.75, ROWS: [14.95, 18.65, 22.35, 26.05], WIN: { w: 1.5, h: 2.35 }, // the brick floors: nine windows, four rows (their sills)
  FLAG: { w: 5.4, y0: 15.6, y1: 30.6 },
};

// --- the paint: metres, y up ------------------------------------------------------------------------------------------------
const REGION = {
  stone: { x: 4, y: 4, w: 1196, h: 376, mw: 29.9, y0: M.G, mh: M.F1 - M.G },
  street: { x: 4, y: 388, w: 1196, h: 192, mw: 29.9, y0: 0, mh: M.G },
  attic: { x: 4, y: 588, w: 1196, h: 100, mw: 29.9, y0: M.F2, mh: M.F3 - M.F2 },
  cornice: { x: 4, y: 696, w: 598, h: 60, mw: 5.98, y0: 33.6, mh: 0.7 },
  shop: { x: 4, y: 764, w: 272, h: 220, mw: 3.4, y0: 0.8, mh: 2.75 },
  poster: { x: 284, y: 764, w: 110, h: 206, mw: 0.8, y0: 0, mh: 1.5 },
  brick: { x: 402, y: 764, w: 165, h: 222, mw: M.BAY, y0: 0, mh: 3.7 },
  rose: { x: 575, y: 764, w: 165, h: 222, mw: 3.5, y0: 0, mh: 4.7 },
  oriel: { x: 748, y: 764, w: 210, h: 222, mw: 2.4, y0: 0, mh: 2.55 },
  flag: { x: 1210, y: 4, w: 364, h: 1012, mw: M.FLAG.w, y0: M.FLAG.y0, mh: M.FLAG.y1 - M.FLAG.y0 },
  arch: { x: 1584, y: 4, w: 280, h: 428, mw: 3.5, y0: 6.1, mh: 5.35 },
  door: { x: 1584, y: 440, w: 280, h: 284, mw: 3.5, y0: 0, mh: 3.55 },
  sash: { x: 1874, y: 4, w: 150, h: 235, mw: 1.5, y0: 0, mh: 2.35 },
  side: { x: 1874, y: 248, w: 150, h: 242, mw: 1.8, y0: 6.1, mh: 2.9 },
};
const fill = (g, c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
function glass(g, emit, w, y0, h, f = 1) {
  if (emit) { fill(g, '#ffd28c', -1, y0 - 1, w + 2, h + 2); fill(g, `rgba(0,0,0,${1 - f})`, -1, y0 - 1, w + 2, h + 2); return; }
  const q = g.createLinearGradient(0, y0, 0, y0 + h); q.addColorStop(0, '#2b333f'); q.addColorStop(1, '#5d7086');
  fill(g, q, -1, y0 - 1, w + 2, h + 2);
}
/** Lettering h m tall, centred at (x, y): the canvas's own type, stood the right way up. */
function carvedText(g, text, x, y, h, gap = '0.18em') {
  for (const [d, c] of [[0.03, HI_TXT], [0, '#7d705a']]) { g.save(); g.translate(x + d, y - d); g.scale(h / 72, -h / 72); g.font = '600 100px Georgia, "Times New Roman", serif'; g.letterSpacing = gap; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = c; g.fillText(text, 0, 4); g.restore(); }
}
const HI_TXT = 'rgba(255,252,240,0.85)';

/**
 * A treble clef: its G curl round (x, y), `s` m to a stave space. A pen line of changing width, as an engraver cuts it:
 * out of the curl, round the bowl, up and over the loop at the top, down the long stem to the hook and its ball.
 */
const CLEF = [[0.12, -0.52, 0.1], [-0.42, -0.3, 0.15], [-0.52, 0.25, 0.2], [-0.12, 0.76, 0.27], [0.52, 0.68, 0.33], [0.95, 0.1, 0.33], [0.78, -0.62, 0.27], [0.12, -1.0, 0.2], [-0.72, -0.86, 0.27], [-1.34, -0.2, 0.4], [-1.4, 0.75, 0.46], [-0.92, 1.7, 0.42], [-0.18, 2.55, 0.36], [0.44, 3.4, 0.34], [0.62, 4.3, 0.3], [0.42, 5.05, 0.2], [0.1, 5.2, 0.12], [-0.22, 4.7, 0.16], [-0.3, 3.8, 0.19], [-0.12, 2.4, 0.19], [0.18, 0.6, 0.19], [0.46, -1.3, 0.19], [0.44, -2.1, 0.19], [0.08, -2.62, 0.17], [-0.42, -2.56, 0.15], [-0.62, -2.2, 0.2]];
function trebleClef(g, x, y, s, color) {
  const at = (i) => CLEF[Math.max(0, Math.min(CLEF.length - 1, i))], L = [], R = [];
  const P = [];
  for (let i = 0; i + 1 < CLEF.length; i++) for (let k = 0; k < 10; k++) { // (a Catmull-Rom curve through the points, widths and all)
    const t = k / 10, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    P.push([0, 1, 2].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3)));
  }
  P.forEach((p, i) => {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
    L.push([p[0] + (nx * p[2]) / 2, p[1] + (ny * p[2]) / 2]); R.push([p[0] - (nx * p[2]) / 2, p[1] - (ny * p[2]) / 2]);
  });
  const X = ([u, v]) => [x + u * s, y + v * s];
  g.fillStyle = color;
  for (let i = 0; i + 1 < P.length; i++) { g.beginPath(); g.moveTo(...X(L[i])); g.lineTo(...X(L[i + 1])); g.lineTo(...X(R[i + 1])); g.lineTo(...X(R[i])); g.closePath(); g.fill(); }
  for (const p of P) { g.beginPath(); g.arc(...X(p), (p[2] / 2) * s, 0, Math.PI * 2); g.fill(); }
  g.beginPath(); g.arc(...X([-0.42, -2.08]), 0.34 * s, 0, Math.PI * 2); g.fill(); // the ball
}

const PAINT = {
  stone(g, emit) { // the great windows' floor, u from the hall's south end
    if (emit) return;
    const c = 14.95, { ARCH, SIDE, G, F1 } = M;
    fill(g, STONE, -1, G - 1, 32, F1 - G + 2);
    const brick = (x, y0, y1, w) => { fill(g, 'rgba(82,70,54,0.45)', x - w / 2 - 0.05, y0 - 0.05, w + 0.1, y1 - y0 + 0.1); fill(g, BRICK, x - w / 2, y0, w, y1 - y0); };
    for (const [x, w] of [...ARCH.c.map((x) => [x, 4.1]), ...SIDE.c.map((x) => [x, 2.4])]) fill(g, '#8f846f', c + x - w / 2, 5.05, w, 0.95); // (the shade behind the balusters)
    for (const s of SIDE.c) {
      brick(c + s, 10.5, 12.6, 5.0);
      carved(g, () => { g.beginPath(); g.rect(c + s - 1.15, 11.2, 2.3, 0.9); }, 0.05); g.strokeStyle = LINE; g.lineWidth = 0.03; g.strokeRect(c + s - 1.03, 11.32, 2.06, 0.66); // a tablet
      for (const d of [-1.98, 1.98]) brick(c + s + d, 6.3, 9.3, 1.05);
      g.strokeStyle = LINE; g.lineWidth = 0.04; g.strokeRect(c + s - 1.2, 5.6, 2.4, 3.7);
    }
    for (const x of [-2.75, 2.75]) { brick(c + x, 6.3, 9.2, 0.6); }
    for (const x of [-8.25, -2.75, 2.75, 8.25]) { carved(g, () => { g.beginPath(); g.arc(c + x, 11.75, 0.24, 0, Math.PI * 2); }, 0.05, '#4c5a4c'); } // the bronze discs
    for (const x of ARCH.c) { // the mouldings round each arch, its imposts
      const r = ARCH.w / 2;
      for (const [d, w, col] of [[0.34, 0.62, LIGHT], [0.12, 0.05, LINE], [0.36, 0.05, LINE], [0.68, 0.06, LINE]]) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(c + x - r - d, ARCH.y0); g.lineTo(c + x - r - d, ARCH.ys); g.arc(c + x, ARCH.ys, r + d, Math.PI, 0, true); g.lineTo(c + x + r + d, ARCH.y0); g.stroke(); }
      for (const s of [-1, 1]) eggs(g, c + x + s * (r + 0.36) - 0.36, c + x + s * (r + 0.36) + 0.36, ARCH.ys - 0.34, ARCH.ys - 0.12, 0.16);
    }
    moulding(g, -1, 31, 12.72, 12.86); // the frieze, the composers' names cut in it
    ['BACH', 'MOZART', 'BEETHOVEN', 'SCHUBERT', 'WAGNER'].forEach((n, i) => carvedText(g, n, c + [-11.4, -6, 0, 6, 11.4][i], 13.32, 0.42, '0.1em'));
    eggs(g, -1, 31, 13.74, 13.98, 0.22);
  },
  street(g, emit) {
    if (emit) return;
    const c = 14.95;
    fill(g, STONE, -1, -1, 32, 7); fill(g, SHADE, -1, -1, 32, 1.45); moulding(g, -1, 31, 0.42, 0.52);
    for (const [list, w, y1] of [[M.DOOR.c, M.DOOR.w, M.DOOR.h], [M.SHOP.c, M.SHOP.w, M.SHOP.y1]]) for (const x of list) { g.strokeStyle = LINE; g.lineWidth = 0.05; g.strokeRect(c + x - w / 2 - 0.24, -1, w + 0.48, y1 + 1.24); fill(g, LIGHT, c + x - w / 2 - 0.2, y1, w + 0.4, 0.2); }
    moulding(g, -1, 31, 4.2, 4.34); eggs(g, -1, 31, 4.5, 4.7, 0.2);
  },
  attic(g, emit) {
    if (emit) return;
    const c = 14.95;
    fill(g, STONE, -1, M.F2 - 1, 32, 5); moulding(g, -1, 31, M.F2 - 0.05, M.F2 + 0.16);
    for (let k = -4; k <= 3; k++) { // a bronze-green ornament on each pier
      const x = c + (k + 0.5) * M.BAY;
      g.fillStyle = '#5b5147'; g.beginPath(); g.moveTo(x, 31.75); g.lineTo(x + 0.17, 31.45); g.lineTo(x + 0.4, 31.2); g.lineTo(x + 0.17, 30.95); g.lineTo(x + 0.14, 30.6); g.lineTo(x + 0.32, 30.3); g.lineTo(x - 0.32, 30.3); g.lineTo(x - 0.14, 30.6); g.lineTo(x - 0.17, 30.95); g.lineTo(x - 0.4, 31.2); g.lineTo(x - 0.17, 31.45); g.closePath(); g.fill();
    }
    for (const s of [-1, 1]) { // garlands at the ends
      const x = c + s * 13.4;
      for (const [w, col] of [[0.34, 'rgba(82,70,54,0.65)'], [0.24, LIGHT]]) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x - 0.95, 31.45); g.quadraticCurveTo(x, 30.05, x + 0.95, 31.45); g.stroke(); }
      for (let k = 1; k < 9; k++) { const t = k / 9; carved(g, () => { g.beginPath(); g.arc(x - 0.95 + 1.9 * t, 31.45 - 2.8 * t * (1 - t), 0.1, 0, Math.PI * 2); }, 0.02); }
      for (const e of [-0.95, 0, 0.95]) carved(g, () => { g.beginPath(); g.arc(x + e, 31.5, 0.16, 0, Math.PI * 2); }, 0.03);
    }
    eggs(g, -1, 31, 32.0, 32.3, 0.22);
  },
  cornice(g, emit) {
    if (emit) return;
    fill(g, STONE, -1, 33, 9, 3); eggs(g, 0, 5.98, 33.6, 33.8, 0.2); moulding(g, -1, 8, 33.8, 33.88);
    for (let k = 0; k < 6; k++) carved(g, () => { g.beginPath(); g.arc((k + 0.5) * (5.98 / 6), 34.04, 0.1, 0, Math.PI * 2); }, 0.02);
    moulding(g, -1, 8, 34.2, 34.4);
  },
  brick(g, emit) { // one bay of the brick floors: the window's stone lintel and sill
    if (emit) return;
    const c = M.BAY / 2, w = M.WIN.w / 2, y = 0.75, t = y + M.WIN.h;
    fill(g, BRICK, -1, -1, 5, 6);
    g.fillStyle = STONE; g.beginPath(); g.moveTo(c - w - 0.12, t); g.lineTo(c + w + 0.12, t); g.lineTo(c + w + 0.34, t + 0.42); g.lineTo(c + 0.2, t + 0.42); g.lineTo(c + 0.24, t + 0.54); g.lineTo(c - 0.24, t + 0.54); g.lineTo(c - 0.2, t + 0.42); g.lineTo(c - w - 0.34, t + 0.42); g.closePath(); g.fill();
    g.strokeStyle = LINE; g.lineWidth = 0.03; g.stroke();
    fill(g, 'rgba(40,20,12,0.35)', c - w - 0.18, y - 0.26, 2 * w + 0.36, 0.08); fill(g, LIGHT, c - w - 0.18, y - 0.18, 2 * w + 0.36, 0.18);
  },
  rose(g, emit) { if (!emit) { fill(g, ROSE, -1, -1, 6, 8); fill(g, 'rgba(70,40,38,0.35)', -1, 0, 6, 0.06); fill(g, ROSE_LT, -1, 0.06, 6, 0.16); } },
  sash(g, emit) { // a white sash: small panes over one large
    const { w, h } = M.WIN, F = emit ? '#000' : '#eef0ee';
    glass(g, emit, w, 0, h, 0.55);
    if (!emit) fill(g, 'rgba(226,232,236,0.5)', 0, h * 0.62, w, h * 0.38); // the blind half down
    for (const [x, y, a, b] of [[0, 0, 0.1, h], [w - 0.1, 0, 0.1, h], [0, 0, w, 0.12], [0, h - 0.1, w, 0.1], [0, h * 0.5 - 0.05, w, 0.1]]) fill(g, F, x, y, a, b);
    for (const k of [1, 2, 3]) fill(g, F, (k * w) / 4 - 0.02, h * 0.5, 0.04, h * 0.5);
    fill(g, F, 0, h * 0.75 - 0.02, w, 0.04);
  },
  arch(g, emit) { // a great window: tall panes, the inner arch and its fan
    const { w, y0, ys } = M.ARCH, c = w / 2, F = emit ? '#000' : '#e4e8e6';
    glass(g, emit, w, y0, 5.4, 1);
    g.strokeStyle = F; g.fillStyle = F;
    for (const x of [0.06, 0.62, w - 0.62, w - 0.06]) g.fillRect(x - 0.06, y0, 0.12, ys - y0);
    for (const x of [1.18, 1.75, 2.32]) g.fillRect(x - 0.03, y0, 0.06, ys - y0 - 0.3);
    for (let y = y0 + 0.72; y < ys - 0.4; y += 0.72) g.fillRect(0, y - 0.025, w, 0.05);
    g.fillRect(0, ys - 0.36, w, 0.16); g.fillRect(0, ys - 0.06, w, 0.12); g.fillRect(0, y0, w, 0.14);
    g.lineWidth = 0.13; for (const r of [0.62, 1.13, c - 0.06]) { g.beginPath(); g.arc(c, ys, r, 0, Math.PI); g.stroke(); }
    g.lineWidth = 0.06; for (let k = 1; k < 8; k++) { const a = (k / 8) * Math.PI; g.beginPath(); g.moveTo(c + Math.cos(a) * 0.62, ys + Math.sin(a) * 0.62); g.lineTo(c + Math.cos(a) * c, ys + Math.sin(a) * c); g.stroke(); }
  },
  side(g, emit) {
    const { w, y0, y1 } = M.SIDE, F = emit ? '#000' : '#e4e8e6';
    glass(g, emit, w, y0, y1 - y0, 0.8);
    for (const x of [0.05, w / 4, w / 2, (3 * w) / 4, w - 0.05]) fill(g, F, x - 0.04, y0, 0.08, 4);
    for (let k = 0; k <= 4; k++) fill(g, F, 0, y0 + (k * (y1 - y0)) / 4 - 0.04, w, 0.08);
  },
  door(g, emit) { // three pairs of red doors under a dark transom, brass on them
    const { w, h } = M.DOOR, B = emit ? '#000' : '#8e2a1d', B2 = emit ? '#000' : '#b5432e', brass = emit ? '#000' : '#d9ab55';
    glass(g, emit, w, 0, h, 1);
    if (!emit) fill(g, 'rgba(15,12,14,0.45)', 0, 0, w, h);
    fill(g, B, 0, 2.5, w, 0.24); fill(g, B2, 0, 2.7, w, 0.04); fill(g, B, 0, h - 0.12, w, 0.12);
    for (let k = 0; k <= 4; k++) { const x = (k * w) / 4; fill(g, B, x - 0.13, 0, 0.26, 2.6); fill(g, B2, x - 0.13, 0, 0.05, 2.6); fill(g, B, x - 0.04, 2.6, 0.08, 1); }
    fill(g, B, 0, 0, w, 0.42); fill(g, brass, 0, 0, w, 0.14);
    for (const x of [w / 4 - 0.2, w / 4 + 0.16, (3 * w) / 4 - 0.2, (3 * w) / 4 + 0.16]) fill(g, brass, x, 0.95, 0.05, 0.7);
  },
  shop(g, emit) {
    const w = M.SHOP.w, y0 = 0.8, F = emit ? '#000' : '#3a342e';
    glass(g, emit, w, y0, 2.75, 0.6);
    for (const x of [0.05, w / 3, (2 * w) / 3, w - 0.05]) fill(g, F, x - 0.05, y0, 0.1, 3);
    fill(g, F, 0, y0, w, 0.1); fill(g, F, 0, 2.85, w, 0.08); fill(g, F, 0, 3.45, w, 0.1);
  },
  poster(g, emit) { // a concert bill in a brass frame: a stave of notes on red
    fill(g, emit ? '#2a2010' : '#c39a4e', -1, -1, 3, 4); fill(g, emit ? '#d8c8a0' : '#f3ecdc', 0.07, 0.07, 0.66, 1.36); fill(g, emit ? '#a02018' : RED, 0.07, 0.62, 0.66, 0.81);
    for (let k = 0; k < 5; k++) fill(g, INK, 0.1, 0.86 + k * 0.075, 0.6, 0.014);
    for (const [x, y] of [[0.22, 0.9], [0.4, 1.0], [0.58, 0.94]]) { g.fillStyle = INK; g.beginPath(); g.ellipse(x, y, 0.05, 0.036, 0.4, 0, Math.PI * 2); g.fill(); g.fillRect(x + 0.034, y, 0.016, 0.28); }
    for (const [y, w] of [[0.48, 0.5], [0.38, 0.36], [0.24, 0.44], [0.17, 0.3]]) fill(g, emit ? '#554' : '#4a443c', 0.4 - w / 2, y, w, 0.035);
  },
  oriel(g, emit) {
    const F = emit ? '#000' : '#efe9e2';
    glass(g, emit, 2.4, 0, 2.55, 0.6);
    for (const x of [0.06, 0.6, 1.8, 2.34]) fill(g, F, x - 0.06, 0, 0.12, 3);
    fill(g, F, 0, 0, 3, 0.14); fill(g, F, 0, 1.2, 3, 0.1); fill(g, F, 0, 2.41, 3, 0.14);
  },
  flag(g, emit) { // red over black, the stave right across, the clef on it
    const { w, y0, y1 } = M.FLAG, k = (c) => (emit ? `#${new THREE.Color(c).multiplyScalar(0.35).getHexString()}` : c), split = y0 + (y1 - y0) * 0.69;
    fill(g, k(BLACK), -1, y0 - 1, w + 2, 30); fill(g, k(RED), -1, split, w + 2, 30);
    const s = 1.18, G = y0 + 6.1; // (a stave space, and the G line: the clef's curl is on it)
    for (let i = -1; i <= 3; i++) fill(g, k(INK), -1, G + i * s - 0.055, w + 2, 0.11);
    trebleClef(g, w / 2 + 0.16, G, s, k(INK));
  },
};

const BOWL = lathe([[0.001, 0], [0.55, 0], [0.72, 0.3], [0.95, 0.72], [1.02, 0.78], [1.02, 0.9], [0.001, 0.9]], 14), BUSH = new THREE.IcosahedronGeometry(1, 1), LAMP = new THREE.CylinderGeometry(0.16, 0.1, 0.5, 6);
const BRACKET = new THREE.CylinderGeometry(0.03, 0.03, 0.5, 5);

/** The building on its footprint b. Returns { top, solid, overhangs }; its painted faces go on ctx.dynamic. */
function symphony(B, b, ctx) {
  // the Michigan Avenue wall runs from b.o[0] (south) to b.o[1] (north): t along it, n out over the walk (east)
  const [[ax, az], [bx, bz]] = b.o, L = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / L, tz = (bz - az) / L;
  const F = { x: (ax + bx) / 2, z: (az + bz) / 2, tx, tz, nx: -tz, nz: tx }, at = (t, n) => [F.x + tx * t + F.nx * n, F.z + tz * t + F.nz * n];
  const dress = new Dress({ name: 'symphony-dress', W: 2048, H: 1024, regions: REGION, paint: PAINT, glow: 0.5 }), W = wall(B, F, dress);
  const { H0, H1, G, F1, F2, F3, C, ARCH, SIDE, DOOR, SHOP, BAY, ROWS, WIN, FLAG } = M, S = -L / 2, N = L / 2, hall = (t, y) => [t - H0, y];
  // the building behind, its street wall kept back of the front's cuts
  const back = [at(S, -0.7), at(N, -0.7), ...b.o.slice(2)];
  B.building({ outer: back, holes: [] }, 0, 33.4, BRICK, { style: 1, color: '#7d8aa3' }, ROOF);
  const window = (t, y, n) => W.skin('sash', (x, v) => [x - t + WIN.w / 2, v - y], rectPts(t, WIN.w, y, y + WIN.h), [], null, n - 0.3);
  // --- the street floor: three doorways, a wide window either side, bills and lanterns between ---
  W.skin('street', hall, rectPts(0, H1 - H0, 0, G), [...DOOR.c.map((t) => rectPts(t, DOOR.w, 0.001, DOOR.h)), ...SHOP.c.map((t) => rectPts(t, SHOP.w, SHOP.y0, SHOP.y1))], -0.7, 0.15, STONE);
  for (const t of DOOR.c) { W.skin('door', (x, y) => [x - t + DOOR.w / 2, y], rectPts(t, DOOR.w, 0, DOOR.h), [], null, -0.55); W.slab([[t - 0.2, DOOR.h], [t + 0.2, DOOR.h], [t + 0.3, 4.2], [t - 0.3, 4.2]], [], 0.15, 0.32, LIGHT, { cast: false }); }
  for (const t of SHOP.c) { W.skin('shop', (x, y) => [x - t + SHOP.w / 2, y], rectPts(t, SHOP.w, SHOP.y0, SHOP.y1), [], null, -0.25); W.box(t - SHOP.w / 2 - 0.15, t + SHOP.w / 2 + 0.15, SHOP.y0 - 0.16, SHOP.y0, 0, 0.32, LIGHT, { cast: false }); }
  for (const t of [-8.25, -2.75, 2.75, 8.25]) {
    W.skin('poster', (x, y) => [x - t + 0.4, y - 1.35], rectPts(t, 0.8, 1.35, 2.85), [], 0.15, 0.27, '#8a6a34', { cast: false });
    W.box(t - 0.05, t + 0.05, 3.3, 3.75, 0.15, 0.3, '#2c3330', { cast: false }); // the lantern on its bracket
    W.geo(BRACKET, t, 3.72, 0.4, '#2c3330', { cast: false }, [1, 0.3, 1]);
    W.geo(LAMP, t, 3.42, 0.46, '#f3ead2', { cast: false, lit: '#ffdf9e' });
    W.box(t - 0.2, t + 0.2, 3.66, 3.74, 0.27, 0.65, '#2c3330', { cast: false });
  }
  W.box(H0 - 0.1, H1 + 0.1, G, 5.05, -0.7, 0.55, LIGHT); // the string course: the balconies stand on it
  // --- the great windows' floor ---
  const sideHead = (t) => rectPts(t, SIDE.w, SIDE.y0, SIDE.y1);
  W.skin('stone', hall, rectPts(0, H1 - H0, G, F1), [...ARCH.c.map((t) => archPts(t, ARCH.w, ARCH.y0, ARCH.ys, 16)), ...SIDE.c.map(sideHead)], -0.7, 0, STONE);
  const balusters = (t, w, y0, y1, n1) => {
    W.box(t - w / 2, t + w / 2, y1 - 0.17, y1, n1 - 0.3, n1, LIGHT, { cast: false });
    for (const s of [-1, 1]) W.box(t + s * (w / 2 - 0.13) - 0.13, t + s * (w / 2 - 0.13) + 0.13, y0, y1 - 0.17, n1 - 0.3, n1, LIGHT, { cast: false });
    const k = Math.max(2, Math.round((w - 0.6) / 0.3));
    for (let i = 0; i < k; i++) { const x = t - w / 2 + 0.3 + ((i + 0.5) * (w - 0.6)) / k; W.box(x - 0.07, x + 0.07, y0, y1 - 0.17, n1 - 0.22, n1 - 0.08, STONE, { cast: false }); }
  };
  for (const t of ARCH.c) {
    W.skin('arch', (x, y) => [x - t + ARCH.w / 2, y], archPts(t, ARCH.w, ARCH.y0, ARCH.ys, 16), [], null, -0.5);
    W.archivolt(t, ARCH.w, ARCH.ys, 0.4, 0, 0.18, LIGHT, 16);
    W.slab([[t - 0.2, 11.35], [t + 0.2, 11.35], [t + 0.32, 12.5], [t - 0.32, 12.5]], [], 0, 0.36, LIGHT, { cast: false }); // the keystone
    for (const s of [-1, 1]) W.box(t + s * (ARCH.w / 2 + 0.36) - 0.4, t + s * (ARCH.w / 2 + 0.36) + 0.4, 9.58, 9.8, 0, 0.24, LIGHT, { cast: false }); // the imposts
    balusters(t, 4.1, 5.05, 6.1, 0.42);
  }
  for (const t of SIDE.c) {
    W.skin('side', (x, y) => [x - t + SIDE.w / 2, y], sideHead(t), [], null, -0.4);
    for (const s of [-1, 1]) W.box(t + s * 1.08 - 0.17, t + s * 1.08 + 0.17, 6.1, 9.0, 0, 0.17, LIGHT, { cast: false });
    W.box(t - 1.5, t + 1.5, 9.0, 9.36, 0, 0.36, LIGHT, { cast: false }); // the pediment over it
    W.slab([[t - 1.65, 9.36], [t + 1.65, 9.36], [t + 1.65, 9.5], [t, 10.25], [t - 1.65, 9.5]], [[[t - 1.05, 9.55], [t + 1.05, 9.55], [t, 9.98]]], 0, 0.42, LIGHT, { cast: false });
    W.slab([[t - 1.05, 9.55], [t + 1.05, 9.55], [t, 9.98]], [], 0, 0.2, SHADE, { cast: false, edges: false });
    balusters(t, 2.4, 5.05, 6.1, 0.42);
  }
  W.box(H0 - 0.1, H1 + 0.1, F1 - 0.2, F1 + 0.15, -0.7, 0.5, LIGHT); // the course under the brick
  // --- the brick floors: nine windows by four, plain stone edges; little iron balconies under every other one ---
  const e = H1 - 4.5 * BAY; // (the edge's width)
  for (const s of [-1, 1]) W.box(s < 0 ? H0 : H1 - e + 0.6, s < 0 ? H0 + e - 0.6 : H1, F1, F2, -0.7, 0.16, STONE); // (smooth: no toothed blocks)
  for (const s of [-1, 1]) W.box(s < 0 ? H0 + e - 0.6 : H1 - e, s < 0 ? H0 + e : H1 - e + 0.6, F1, F2, -0.7, 0, BRICK, { cast: false });
  for (let i = 0; i < 9; i++) for (let r = 0; r < 4; r++) {
    const t = (i - 4) * BAY, y = ROWS[r], y0 = r ? y - 0.75 : F1, y1 = y + 2.95;
    W.skin('brick', (x, v) => [x - t + BAY / 2, v - y + 0.75], rectPts(t, BAY, y0, y1), [rectPts(t, WIN.w, y, y + WIN.h)], -0.3, 0, BRICK);
    window(t, y, 0);
    W.box(t - 0.9, t + 0.9, y - 0.17, y, 0, 0.18, LIGHT, { cast: false }); // the sill
    if (!r && i % 2 === 0) { W.box(t - 0.95, t + 0.95, 15.6, 15.68, 0.4, 0.46, '#24262b', { cast: false }); for (let k = 0; k < 9; k++) W.box(t - 0.92 + k * 0.23 - 0.02, t - 0.92 + k * 0.23 + 0.02, 14.35, 15.6, 0.41, 0.45, '#24262b', { cast: false }); }
  }
  W.skin('brick', () => [0.1, 0.2], rectPts(0, 9 * BAY, ROWS[3] + 2.95, F2), [], -0.3, 0, BRICK);
  // --- the attic floor, the cornice on its brackets, the balustrade, the set-back storey on the roof ---
  W.skin('attic', hall, rectPts(0, H1 - H0, F2, F3), Array.from({ length: 9 }, (_, i) => rectPts((i - 4) * BAY, WIN.w, 30.05, 31.85)), -0.7, 0.1, STONE);
  for (let i = 0; i < 9; i++) { const t = (i - 4) * BAY; W.skin('sash', (x, v) => [x - t + WIN.w / 2, ((v - 30.05) / 1.8) * WIN.h], rectPts(t, WIN.w, 30.05, 31.85), [], null, -0.25); }
  W.box(H0 - 0.05, H1 + 0.05, F2 - 0.15, F2 + 0.1, -0.7, 0.35, LIGHT);
  W.box(H0 - 0.1, H1 + 0.1, F3, 33.6, -0.7, 0.4, STONE);
  W.dentils(H0, H1, 32.45, 32.7, 0.4, 0.62, 0.42, LIGHT);
  W.dentils(H0 - 0.3, H1 + 0.3, 33.1, 33.6, 0.4, 1.25, 0.98, LIGHT);
  const cw = (H1 - H0 + 2) / 5;
  for (let k = 0; k < 5; k++) { const x = H0 - 1 + k * cw; W.skin('cornice', (t, y) => [((t - x) / cw) * 5.98, y], [[x, 33.6], [x + cw, 33.6], [x + cw, C], [x, C]], [], null, 1.55); }
  W.slab([[H0 - 1, 33.6], [H1 + 1, 33.6], [H1 + 1, C], [H0 - 1, C]], [], -1.2, 1.55, LIGHT, { front: false });
  W.box(H0, H1, C, C + 0.25, -0.5, 0.2, LIGHT);
  W.box(H0, H1, C + 1.2, C + 1.42, -0.42, 0.2, LIGHT);
  for (let i = 0; i <= 9; i++) { const t = (i - 4.5) * BAY, a = i ? t - 0.42 : H0, z = i < 9 ? t + 0.42 : H1; W.box(a, z, C + 0.25, C + 1.2, -0.42, 0.18, STONE); if (i < 9) for (let k = 0; k < 6; k++) { const x = t + 0.42 + ((k + 0.5) * (BAY - 0.84)) / 6; W.box(x - 0.08, x + 0.08, C + 0.25, C + 1.2, -0.25, -0.08, LIGHT, { cast: false }); } }
  W.box(H0 + 2, H1 - 1, 33.3, 37.6, -15, -3.4, '#6f5348');
  for (let i = 0; i < 9; i++) { const t = (i - 4) * BAY + 0.5; W.box(t - 0.8, t + 0.8, 35.4, 36.9, -3.5, -3.3, '#46536a', { cast: false }); }
  W.box(H0 + 1.4, H1 - 0.4, 37.6, 38.5, -15.6, -2.7, '#c9c5be');
  // --- the slim brick bay to the south, a storey taller; the rose annex to the north, its oriels ---
  const sT = (S + H0) / 2, sW = H0 - S, top = 38.6;
  W.box(S, H0, 33.3, top, -9, -0.85, BRICK);
  for (let r = 0; r < 9; r++) {
    const y = r < 2 ? [6.2, 10.4][r] : r < 6 ? ROWS[r - 2] : [29.75, 32.7, 36.0][r - 6], y0 = r ? (r < 2 ? 9.6 : [14.2, 17.9, 21.6, 25.3, 29.0, 32.3, 35.25][r - 2]) : G, y1 = r === 8 ? top : [9.6, 14.2, 17.9, 21.6, 25.3, 29.0, 32.3, 35.25][r];
    W.skin('brick', (x) => [0.05 + Math.abs(((x - S) / sW) * 0.4), 0.2], rectPts(sT, sW, y0, y1), [rectPts(sT, WIN.w, y, y + WIN.h)], -0.6, -0.3, BRICK);
    window(sT, y, -0.3);
    W.box(sT - 0.9, sT + 0.9, y - 0.17, y, -0.3, -0.1, LIGHT, { cast: false });
  }
  W.box(S, H0, 28.9, 29.5, -0.6, 0.0, LIGHT); W.box(S - 0.1, H0, top, top + 0.7, -9, 0.2, LIGHT);
  W.box(S, H0, 0, G, -0.7, -0.1, STONE); W.box(S, H0, G - 0.25, G + 0.2, -0.7, 0.1, LIGHT);
  W.skin('shop', (x, y) => [((x - sT) / 2.6 + 0.5) * SHOP.w, y], rectPts(sT, 2.6, SHOP.y0, SHOP.y1), [], null, -0.02);
  const nT = (H1 + N) / 2, nW = N - H1, R = 28;
  W.box(H1, N, R, 33.4, -0.7, -0.45, BRICK);
  const floors = [0, 4.8, 13.9, 17.6, 21.3, 25.0, R];
  for (let r = 0; r + 1 < floors.length; r++) W.skin('rose', (x, y) => [x - H1, Math.min(4.6, y - floors[r])], rectPts(nT, nW, floors[r], floors[r + 1]), r ? [] : [rectPts(nT, 1.9, 0.001, 3.3)], -0.7, -0.1, ROSE);
  W.skin('door', (x, y) => [((x - nT) / 1.9 + 0.5) * 1.75, y], rectPts(nT, 1.9, 0, 3.3), [], null, -0.5);
  const oriel = (y0, y1, rows) => {
    const w = 2.4, n0 = -0.1, n1 = 0.5;
    for (let k = 0; k < rows; k++) { const a = y0 + (k * (y1 - y0)) / rows, h = (y1 - y0) / rows; W.skin('oriel', (x, y) => [x - nT + w / 2, ((y - a) / h) * 2.55], rectPts(nT, w, a, a + h), [], n0, n1, '#8fa0b0', { cast: false }); }
    W.box(nT - w / 2 - 0.12, nT + w / 2 + 0.12, y0 - 0.35, y0, n0, n1 + 0.14, LIGHT, { bottom: true }); W.box(nT - w / 2 - 0.12, nT + w / 2 + 0.12, y1, y1 + 0.3, n0, n1 + 0.14, LIGHT);
  };
  oriel(5.6, 12.6, 3); for (const y of [14.5, 18.2, 21.9]) oriel(y, y + 2.55, 1);
  W.box(H1, N, R, R + 0.45, -0.7, 0.15, LIGHT);
  for (const [a, z, n0, n1] of [[-1.2, 1.2, -1.4, 0.4]]) { W.box(nT + a, nT + z, R + 0.45, R + 0.75, n0, n1, LIGHT); for (const x of [a + 0.15, 0, z - 0.15]) W.box(nT + x - 0.1, nT + x + 0.1, R + 0.75, R + 2.1, n1 - 0.25, n1 - 0.05, LIGHT, { cast: false }); W.box(nT + a + 0.1, nT + z - 0.1, R + 0.75, R + 2.1, n0, n1 - 0.4, '#5a6470'); W.box(nT + a - 0.15, nT + z + 0.15, R + 2.1, R + 2.5, n0, n1 + 0.15, LIGHT); } // the little lantern on its roof
  // --- the banner: off the wall on a rod and brackets, a weight bar at its foot ---
  const fw = FLAG.w / 2, iron = '#2a2a30';
  W.skin('flag', (x, y) => [x + fw, y], rectPts(0, FLAG.w, FLAG.y0, FLAG.y1), [], 0.62, 0.7, BLACK);
  W.box(-fw - 0.2, fw + 0.2, FLAG.y1, FLAG.y1 + 0.16, 0.56, 0.76, iron); W.box(-fw - 0.08, fw + 0.08, FLAG.y0 - 0.14, FLAG.y0, 0.58, 0.74, iron);
  for (const s of [-1, 1]) for (const y of [FLAG.y0 - 0.12, FLAG.y1 + 0.02]) W.box(s * (fw - 0.1) - 0.06, s * (fw - 0.1) + 0.06, y, y + 0.12, 0, 0.6, iron, { cast: false });
  // --- the big planters along the front, clear of the doors ---
  for (const t of [-13.4, -8.25, 8.25, 13.4]) {
    W.geo(BOWL, t, 0, 1.55, '#8d8a80');
    [[0, 1.15, 0, 0.72], [-0.5, 1.0, 0.2, 0.5], [0.5, 1.02, -0.1, 0.52], [0.1, 1.0, 0.5, 0.45]].forEach(([u, y, n, r], i) => W.geo(BUSH, t + u, y, 1.55 + n, i % 2 ? '#6f8f58' : GREEN, i ? { cast: false } : undefined, [r, r * 0.8, r]));
    const c = at(t, 1.55);
    ctx.world?.addPolygon?.(Array.from({ length: 8 }, (_, k) => [c[0] + Math.cos((k / 8) * Math.PI * 2) * 0.95, c[1] + Math.sin((k / 8) * Math.PI * 2) * 0.95]));
  }
  // nothing else on the walk along the front; no scaffold up through the banner
  ctx.keepClear?.push({ poly: [at(S, -0.1), at(N, -0.1), at(N, 2.7), at(S, 2.7)] });
  ctx.dynamic?.push(dress.build());
  const [ox, oz] = at(0, 0.6);
  return { top: 38.5, solid: 33, overhangs: [{ x: ox, z: oz, r: fw + 1 }] };
}

export const SYMPHONY = new Map([[ID, { id: ID, wall: BRICK, fam: 'brick', H: 35.2, noShops: true, build: symphony }]]);
