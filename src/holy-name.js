// holy-name.js — Holy Name Cathedral (State & Superior, 1875; OSM way 75684994), drawn by id (signature.js) after photos of
// it: buff Lemont limestone; on State the gabled front with its great twelve-petalled rose over a row of lancets and the
// gabled portal, the lower aisle front to the north of it, the square bell tower on the south with its slate spire, and
// the little gabled porch on the Superior corner; behind them the nave with its clerestory over the aisles, the transept
// and the low sacristies. The openings are cut through a skin of stone and the tracery painted (facade-kit.js); walls are
// smooth, as the Art Institute's. The masses stand inside the footprint, whose collider stays.
import * as THREE from 'three';
import { Dress, band, carved, fill, frameOn, lathe, rectPts, wall } from './facade-kit.js';
import { gableRoof, groundFrame, pinnacle, rect, slate, spire } from './churches.js';

const ID = 75684994;
const STONE = '#d9c69c', LIGHT = '#e8dab6', SHADE = '#b39f76', DARK = '#8a7857', SLATE = slate('#4d5563'), COPPER = '#6fae9b', LEAD = '#39404c';
const LINE = 'rgba(82,64,36,0.62)', SOFT = 'rgba(82,64,36,0.3)', DOOR = '#4a2f22';

/** A pointed opening's outline: w wide, its foot at y0, springing at ys, equilateral. */
const lancet = (t, w, y0, ys, n = 6, k = 1) => { // (k: how much the arcs' radius passes the half width)
  const r = (w / 2) * (1 + k), top = Math.sqrt(r * r - (r - w / 2) ** 2), a1 = Math.atan2(top, r - w / 2), R = [], L = [];
  for (let i = 0; i <= n; i++) { const a = (i / n) * a1, x = Math.cos(a) * r - (r - w / 2), y = ys + Math.sin(a) * r; R.push([t + x, y]); if (i < n) L.unshift([t - x, y]); }
  return [[t - w / 2, y0], [t + w / 2, y0], ...R, ...L];
};
const apex = (w, k = 1) => { const r = (w / 2) * (1 + k); return Math.sqrt(r * r - (r - w / 2) ** 2); };
const circle = (t, y, r, n = 24) => Array.from({ length: n }, (_, k) => [t + Math.cos((k / n) * Math.PI * 2) * r, y + Math.sin((k / n) * Math.PI * 2) * r]);

// the front's measures: t runs south along State from the north corner of the front, y up
const NAVE = { c: 12.2, w: 13.2, eave: 19.4, peak: 27.4 }, ROSE = { y: 15.6, r: 3.35 }, PORTAL = { w: 3.9, ys: 3.6 };

const REGION = {
  lo: { x: 4, y: 4, w: 396, h: 660, mw: 6.6, y0: 0, mh: 11 },            // the gabled front, half of it, mirrored: under the rose
  hi: { x: 408, y: 4, w: 330, h: 820, mw: 6.6, y0: 11, mh: 16.4 },       // … and round it
  rose: { x: 746, y: 4, w: 402, h: 402, mw: 6.7, y0: 0, mh: 6.7 },
  portal: { x: 1156, y: 4, w: 234, h: 420, mw: 3.9, y0: 0, mh: 7 },
  side: { x: 1398, y: 4, w: 270, h: 440, mw: 5.4, y0: 0, mh: 8.8 },      // an aisle's bay: a traceried window
  sidewin: { x: 1676, y: 4, w: 132, h: 312, mw: 2.2, y0: 0, mh: 5.2 },
  lights: { x: 1816, y: 4, w: 60, h: 180, mw: 1, y0: 0, mh: 3 },         // one leaded lancet
  belfry: { x: 1884, y: 4, w: 130, h: 325, mw: 2.4, y0: 0, mh: 6 },
  tower: { x: 746, y: 414, w: 222, h: 600, mw: 7.4, y0: 11, mh: 20 },
  porch: { x: 976, y: 432, w: 270, h: 580, mw: 5.4, y0: 0, mh: 11.6 },
  door: { x: 1254, y: 432, w: 144, h: 312, mw: 2.4, y0: 0, mh: 5.2 },
  plain: { x: 1254, y: 752, w: 128, h: 128, mw: 4, y0: 0, mh: 4 },
  clere: { x: 1406, y: 452, w: 270, h: 250, mw: 5.4, y0: 0, mh: 5 },
  gablet: { x: 1406, y: 710, w: 300, h: 300, mw: 6, y0: 0, mh: 6 },
};
const path = (g, P) => { g.beginPath(); P.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
/** A hood round a pointed head: a light roll between dark lines. */
function hood(g, t, w, y0, ys, d, k = 1) { for (const [o, l, c] of [[d / 2, d, LIGHT], [0.03, 0.05, LINE], [d * 0.5, 0.04, SOFT], [d, 0.06, LINE]]) { g.strokeStyle = c; g.lineWidth = l; const P = lancet(t, w + 2 * o, y0, ys, 10, k); g.beginPath(); P.slice(1).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.lineTo(...P[0]); g.stroke(); } }
const course = (g, y, h = 0.22, m = 9) => { fill(g, LIGHT, -1, y, m + 1, h); fill(g, 'rgba(255,248,226,0.7)', -1, y + h - 0.05, m + 1, 0.05); fill(g, LINE, -1, y - 0.04, m + 1, 0.06); };
/** Stained glass: a quarrel of jewel colours, dim by day, lit after dark. */
function stained(g, emit, x, y, w, h, s = 0.24, seed = 1) {
  const C = emit ? ['#e2563a', '#4f7fe0', '#ffca62', '#5fb07c', '#b064c8', '#7fb6ff'] : ['#5a2f33', '#2f3f66', '#6a5a38', '#35524a', '#4d3558', '#41557a'];
  fill(g, emit ? '#20222c' : '#262a36', x - 0.1, y - 0.1, w + 0.2, h + 0.2);
  let i = seed;
  for (let v = y; v < y + h; v += s) for (let u = x; u < x + w; u += s) { i = (i * 16807) % 2147483647; g.fillStyle = C[i % 6]; g.beginPath(); g.moveTo(u + s / 2, v + 0.02); g.lineTo(u + s - 0.02, v + s / 2); g.lineTo(u + s / 2, v + s - 0.02); g.lineTo(u + 0.02, v + s / 2); g.fill(); }
}

const PAINT = {
  plain(g, emit) { if (!emit) fill(g, STONE, -1, -1, 6, 6); },
  lo(g, emit) { // u from the front's middle
    if (emit) return;
    fill(g, STONE, -1, -1, 9, 13); fill(g, SHADE, -1, -1, 9, 1.7); course(g, 0.7);
    course(g, 5.1, 0.24); course(g, 7.5, 0.26); course(g, 10.72, 0.28);
    carved(g, () => { g.beginPath(); g.arc(3.25, 6.55, 0.42, 0, Math.PI * 2); }, 0.05, LIGHT); carved(g, () => { g.beginPath(); g.arc(3.25, 6.55, 0.22, 0, Math.PI * 2); }, 0.03, SHADE);
    { const t = 4.65; g.save(); path(g, lancet(t, 1.0, 1.9, 3.7)); g.fillStyle = SHADE; g.fill(); g.restore(); hood(g, t, 1.0, 1.9, 3.7, 0.26); } // the blind niche beside the door
    for (const t of [1.1, 2.55, 4.0]) hood(g, t, 0.86, 7.95, 9.5, 0.2);
  },
  hi(g, emit) {
    if (emit) return;
    fill(g, STONE, -1, 9, 9, 20);
    for (const [r, w, c] of [[ROSE.r + 0.55, 1.0, LIGHT], [ROSE.r + 0.06, 0.09, LINE], [ROSE.r + 0.42, 0.07, SOFT], [ROSE.r + 0.75, 0.06, SOFT], [ROSE.r + 1.06, 0.09, LINE]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(0, ROSE.y, r, 0, Math.PI * 2); g.stroke(); }
    { const r = 5.0, t = 5.05; g.strokeStyle = LINE; g.lineWidth = 0.07; g.beginPath(); g.moveTo(t, 11); g.lineTo(t, ROSE.y); g.arc(0, ROSE.y, r, 0, Math.PI / 2); g.stroke(); g.strokeStyle = LIGHT; g.lineWidth = 0.2; g.beginPath(); g.moveTo(t + 0.14, 11); g.lineTo(t + 0.14, ROSE.y); g.arc(0, ROSE.y, r + 0.14, 0, Math.PI / 2); g.stroke(); }
    course(g, 21.5, 0.22); carved(g, () => { g.beginPath(); g.arc(0, 23.6, 0.62, 0, Math.PI * 2); }, 0.05, LIGHT); g.fillStyle = '#33302e'; g.beginPath(); g.arc(0, 23.6, 0.36, 0, Math.PI * 2); g.fill();
    for (const [d, w, c] of [[0.75, 0.24, LIGHT], [0.9, 0.05, LINE], [0.6, 0.05, LINE]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(0, NAVE.peak - d * 1.55); g.lineTo(6.6, NAVE.eave - d * 1.55); g.stroke(); }
  },
  rose(g, emit) { // twelve petals about a hub, a ring of small rounds outside
    const c = 3.35, B = emit ? '#000' : '#4c4438', L = emit ? '#000' : '#6b6150';
    stained(g, emit, 0, 0, 6.7, 6.7, 0.26, 77);
    g.save(); g.fillStyle = B; g.beginPath(); g.rect(-1, -1, 9, 9);
    const petal = (a) => { const cs = Math.cos(a), sn = Math.sin(a), P = (r, q) => [c + cs * r - sn * q, c + sn * r + cs * q]; g.moveTo(...P(1.0, 0.16)); g.lineTo(...P(2.25, 0.5)); g.bezierCurveTo(...P(2.95, 0.58), ...P(2.95, -0.58), ...P(2.25, -0.5)); g.lineTo(...P(1.0, -0.16)); g.closePath(); };
    for (let k = 0; k < 12; k++) petal((k / 12) * Math.PI * 2);
    for (let k = 0; k < 12; k++) { const a = ((k + 0.5) / 12) * Math.PI * 2, x = c + Math.cos(a) * 2.98, y = c + Math.sin(a) * 2.98; g.moveTo(x + 0.19, y); g.arc(x, y, 0.19, 0, Math.PI * 2, true); }
    g.moveTo(c + 0.66, c); g.arc(c, c, 0.66, 0, Math.PI * 2, true);
    g.fill('evenodd'); g.restore();
    g.strokeStyle = L; g.lineWidth = 0.1;
    for (const r of [0.8, 3.24]) { g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke(); }
    g.lineWidth = 0.07; for (let k = 0; k < 12; k++) { const a = ((k + 0.5) / 12) * Math.PI * 2; g.beginPath(); g.moveTo(c + Math.cos(a) * 0.85, c + Math.sin(a) * 0.85); g.lineTo(c + Math.cos(a) * 2.72, c + Math.sin(a) * 2.72); g.stroke(); }
  },
  portal(g, emit) { // bronze doors carved with branches, a carved tympanum
    fill(g, emit ? '#000' : DOOR, -1, -1, 6, 9);
    if (emit) { for (const s of [0.35, 2.15]) fill(g, '#3a2410', s, 0.2, 1.4, 3); return; }
    for (const s of [0, 1]) { const x = 0.16 + s * 1.85; g.strokeStyle = '#7a5232'; g.lineWidth = 0.08; g.strokeRect(x, 0.12, 1.72, 3.3); for (let k = 0; k < 9; k++) { g.lineWidth = 0.05; g.strokeStyle = k % 2 ? '#8a6038' : '#6a452b'; g.beginPath(); g.moveTo(x + 0.1 + k * 0.18, 0.2); g.quadraticCurveTo(x + 0.3 + (k % 3) * 0.4, 1.7, x + 0.12 + ((k * 5) % 9) * 0.18, 3.3); g.stroke(); } fill(g, '#c39a52', x + (s ? 0.12 : 1.5), 1.3, 0.09, 0.7); }
    fill(g, LIGHT, -1, 3.5, 6, 0.26); fill(g, LINE, -1, 3.47, 6, 0.05); fill(g, SHADE, -1, 3.76, 6, 4);
    carved(g, () => { g.beginPath(); g.arc(1.95, 4.95, 0.62, 0, Math.PI * 2); }, 0.05, LIGHT); fill(g, DARK, 1.9, 4.5, 0.1, 0.9); fill(g, DARK, 1.6, 4.98, 0.7, 0.1);
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) carved(g, () => { g.beginPath(); g.ellipse(1.95 + s * (0.85 + k * 0.24), 4.25 + (k % 2) * 0.24, 0.17, 0.1, s * 0.6, 0, Math.PI * 2); }, 0.03, LIGHT);
  },
  side(g, emit) { if (emit) return; fill(g, STONE, -1, -1, 8, 11); fill(g, SHADE, -1, -1, 8, 1.7); course(g, 0.7); hood(g, 2.7, 2.2, 1.9, 4.8, 0.3); course(g, 7.3, 0.2); fill(g, LIGHT, -1, 8.3, 8, 0.6); for (let k = 0; k < 9; k++) fill(g, DARK, 0.14 + k * 0.6, 8.0, 0.3, 0.32); },
  clere(g, emit) { if (emit) return; fill(g, STONE, -1, -1, 8, 7); hood(g, 2.7, 1.9, 0.8, 1.9, 0.26); fill(g, LIGHT, -1, 4.4, 8, 0.7); for (let k = 0; k < 9; k++) fill(g, DARK, 0.14 + k * 0.6, 4.1, 0.3, 0.32); },
  sidewin(g, emit) { // two lights and a round over them
    stained(g, emit, 0, 0, 2.2, 5.2, 0.22, 991);
    const B = emit ? '#000' : LIGHT; g.strokeStyle = B; g.lineWidth = 0.14;
    g.beginPath(); g.moveTo(1.1, 0); g.lineTo(1.1, 3); g.stroke();
    for (const x of [0.55, 1.65]) { const P = lancet(x, 1.0, 0, 2.7); g.beginPath(); P.slice(1).forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.lineTo(...P[0]); g.stroke(); }
    g.beginPath(); g.arc(1.1, 3.98, 0.42, 0, Math.PI * 2); g.stroke();
  },
  lights(g, emit) { stained(g, emit, 0, 0, 1, 3, 0.2, 31); g.fillStyle = emit ? '#000' : LEAD; for (const y of [0, 0.75, 1.5, 2.25]) g.fillRect(0, y, 1, 0.05); },
  belfry(g, emit) { fill(g, emit ? '#000' : '#221f22', -1, -1, 5, 8); if (emit) return; for (let y = 0.1; y < 6; y += 0.42) { fill(g, '#6a6256', -1, y, 5, 0.2); fill(g, '#8b8272', -1, y + 0.16, 5, 0.05); } fill(g, SHADE, 1.12, 0, 0.16, 6); },
  tower(g, emit) {
    if (emit) return;
    fill(g, STONE, -1, 9, 10, 24); course(g, 16.9, 0.28, 10); course(g, 21.4, 0.3, 10); course(g, 30.5, 0.4, 10);
    hood(g, 3.7, 2.4, 22.4, 26.2, 0.42); 
    for (const [y, r] of [[19.4, 0.5], [14.9, 0.55]]) { carved(g, () => { g.beginPath(); g.arc(3.7, y, r + 0.22, 0, Math.PI * 2); }, 0.05, LIGHT); g.fillStyle = '#2c2a2c'; for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2; g.beginPath(); g.arc(3.7 + Math.cos(a) * r * 0.42, y + Math.sin(a) * r * 0.42, r * 0.42, 0, Math.PI * 2); g.fill(); } }
    for (let k = 0; k < 12; k++) fill(g, DARK, 0.3 + k * 0.6, 30.1, 0.28, 0.4);
  },
  porch(g, emit) { // a gabled front 5.4 m wide: the door's hood, a round over it
    if (emit) return;
    fill(g, STONE, -1, -1, 8, 14); fill(g, SHADE, -1, -1, 8, 1.7); course(g, 0.7); hood(g, 2.7, 2.4, 0, 3.1, 0.42); course(g, 6.5, 0.22);
    carved(g, () => { g.beginPath(); g.arc(2.7, 7.9, 0.82, 0, Math.PI * 2); }, 0.05, LIGHT); g.fillStyle = '#39465e'; g.beginPath(); g.arc(2.7, 7.9, 0.56, 0, Math.PI * 2); g.fill(); g.strokeStyle = LIGHT; g.lineWidth = 0.08; for (const a of [0.4, 1.45, 2.5]) { g.beginPath(); g.moveTo(2.7 + Math.cos(a) * 0.56, 7.9 + Math.sin(a) * 0.56); g.lineTo(2.7 - Math.cos(a) * 0.56, 7.9 - Math.sin(a) * 0.56); g.stroke(); }
  },
  door(g, emit) { fill(g, emit ? '#2a1a0c' : DOOR, -1, -1, 5, 8); if (emit) return; for (const s of [0, 1]) { const x = 0.1 + s * 1.12; g.strokeStyle = '#7a5232'; g.lineWidth = 0.06; for (const [y, h] of [[0.2, 1.2], [1.6, 1.3]]) g.strokeRect(x + 0.1, y, 0.88, h); fill(g, '#c39a52', x + (s ? 0.08 : 0.9), 1.3, 0.07, 0.5); } fill(g, LIGHT, -1, 3.05, 5, 0.2); stained(g, emit, 0, 3.25, 2.4, 2, 0.2, 5); },
  gablet(g, emit) { if (emit) return; fill(g, STONE, -1, -1, 8, 8); carved(g, () => { g.beginPath(); g.arc(3, 2.1, 1.0, 0, Math.PI * 2); }, 0.05, LIGHT); g.fillStyle = '#2c2a2c'; g.beginPath(); g.arc(3, 2.1, 0.68, 0, Math.PI * 2); g.fill(); g.strokeStyle = SHADE; g.lineWidth = 0.1; for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI; g.beginPath(); g.moveTo(3 + Math.cos(a) * 0.68, 2.1 + Math.sin(a) * 0.68); g.lineTo(3 - Math.cos(a) * 0.68, 2.1 - Math.sin(a) * 0.68); g.stroke(); } },
};

const COLONNETTE = new THREE.CylinderGeometry(0.13, 0.13, 1, 7).translate(0, 0.5, 0), CAP = lathe([[0.13, 0], [0.24, 0.2], [0.24, 0.28]], 7);
const BALL = new THREE.IcosahedronGeometry(0.2, 0);

/** A steep stone gable over an opening: feet at t ± w/2 on y, its peak h up, standing from n0 to n1; crockets and a finial. */
function gable(W, t, w, y, h, n0, n1, color = LIGHT, th = 0.42) {
  const s = h / (w / 2), v = th * Math.hypot(1, s);
  W.slab([[t - w / 2, y], [t - w / 2 + v / s, y], [t, y + h - v], [t + w / 2 - v / s, y], [t + w / 2, y], [t, y + h]], [], n0, n1, color);
  for (const sd of [-1, 1]) for (const k of [0.28, 0.52, 0.76]) W.geo(BALL, t + sd * (w / 2) * (1 - k), y + h * k + 0.12, (n0 + n1) / 2, color, { cast: false });
  W.box(t - 0.12, t + 0.12, y + h - 0.1, y + h + 0.8, (n0 + n1) / 2 - 0.12, (n0 + n1) / 2 + 0.12, color, { cast: false }); W.box(t - 0.34, t + 0.34, y + h + 0.3, y + h + 0.52, (n0 + n1) / 2 - 0.12, (n0 + n1) / 2 + 0.12, color, { cast: false });
}
/** A stepped buttress on the wall at t: w wide, its stages [top, depth]. */
function pier(W, t, w, n, stages, color = STONE) {
  let y = 0;
  for (const [y1, d] of stages) { W.box(t - w / 2, t + w / 2, y, y1, n - 0.2, n + d, color); W.box(t - w / 2 - 0.06, t + w / 2 + 0.06, y1 - 0.16, y1 + 0.1, n - 0.2, n + d + 0.1, LIGHT, { cast: false }); y = y1; }
}

function holyName(B, b, ctx) {
  const G = groundFrame(-143.8, -1148.3, 1, -0.022), dress = new Dress({ name: 'holy-name-dress', W: 2048, H: 1024, regions: REGION, paint: PAINT, glow: 0.5, bg: STONE });
  const line = (a0, b0, a1, b1, ia, ib) => frameOn(G.P(a0, b0), G.P(a1, b1), G.P(ia, ib)), on = (...q) => wall(B, line(...q), dress);
  const block = (a0, a1, b0, b1, y0, y1, roof = SLATE, c = STONE) => B.extrude({ outer: rect(G, a0, a1, b0, b1), holes: [] }, y0, y1, roof, c);
  const lit = (W, region, pts, x, y, n) => W.skin(region, (t, v) => [t - x, v - y], pts, [], null, n);
  B.extrude({ outer: b.o, holes: [] }, 0, 0.3, SHADE); // the plinth, on the footprint
  const c = NAVE.c, h = NAVE.w / 2, b0 = c - h, b1 = c + h, A0 = 1.4; // (the front stands 1.4 m back: the steps are before it)

  // --- the masses: nave, aisles, transept, sacristies ---
  const EAVE = 19.4, RIDGE = 26.6;
  block(A0 + 1.3, 64, b0 + 0.7, b1 - 0.7, 0, EAVE); gableRoof(B, G, A0 + 0.3, 64, b0 + 0.3, b1 - 0.3, EAVE, RIDGE, SLATE, STONE, { ends: [false, true], over: 0.4, overA: 0, crest: COPPER });
  block(2.9, 28, 0.7, b0 + 0.8, 0, 8.8); block(8, 28, b1 - 0.8, 24.4, 0, 8.8);
  for (const [x0, x1, y] of [[0.3, b0 + 0.35, 1], [25, b1 - 0.35, -1]]) { // the aisles' lean-to roofs, up to the clerestory's foot
    const a = y > 0 ? 1.8 : 7.2, P = (u, v, z) => { const [x, w] = G.P(u, v); return [x, z, w]; };
    B.face(P(a, x0, 8.7), P(28, x0, 8.7), P(28, x1, 12.6), P(a, x1, 12.6), [G.vx * -y * 0.6, 0.8, G.vz * -y * 0.6], SLATE, { cast: true });
  }
  block(28.4, 43, -2.4, 27.8, 0, 18.4); // the transept, its ridge across
  const T = groundFrame(...G.P(35.7, 0), G.vx, G.vz); // (its own frame: a along the transept)
  gableRoof(B, T, -2.6, 28, -7.3, 7.3, 18.4, RIDGE - 0.4, SLATE, STONE, { ends: [false, false], over: 0.4, overA: -0.35 });
  block(43, 67, -7.3, b0 + 0.8, 0, 8.6); block(43, 67.4, b1 - 0.8, 27.2, 0, 8.6);
  for (const [p, q] of [[-7.8, b0], [b1, 27.8]]) gableRoof(B, G, 43, 67.2, p, q, 8.6, 12.2, SLATE, STONE, { ends: [false, true], over: 0.3, overA: 0.2 });
  // --- the gabled front on State ---
  const F = on(A0, 0, A0, 31.5, 20, 15), half = (region, y0, y1, pts, holes, n = 0) => { for (const s of [-1, 1]) F.skin(region, (t, y) => [Math.abs(t - c), y], pts(s), holes(s), -1.3, n, STONE); };
  const pa = lancet(c, PORTAL.w, 0.6, PORTAL.ys, 8), mid = 0.6, top = PORTAL.ys + apex(PORTAL.w);
  const arc = (s) => pa.slice(1, 10).map(([t, y]) => [c + (t - c) * s, y]); // the portal's half outline: foot … crown
  half('lo', 0, 11, (s) => [[c, 0], [c + s * h, 0], [c + s * h, 11], [c, 11], [c, top], ...arc(s).slice(0, -1).reverse(), [c, mid]], (s) => [1.1, 2.55, 4.0].map((t) => lancet(c + s * t, 0.86, 7.95, 9.5, 5)));
  const ring = circle(0, ROSE.y, ROSE.r, 32);
  half('hi', 11, 27, (s) => { const hf = Array.from({ length: 17 }, (_, k) => { const a = -Math.PI / 2 + (k / 16) * Math.PI; return [c + s * Math.cos(a) * ROSE.r, ROSE.y + Math.sin(a) * ROSE.r]; }); return [[c, 11], [c + s * h, 11], [c + s * h, NAVE.eave], [c, NAVE.peak], ...hf.reverse()]; }, () => []);
  F.skin('rose', (t, y) => [t - c + 3.35, y - ROSE.y + 3.35], ring.map(([t, y]) => [t + c, y]), [], null, -0.6);
  F.slab(circle(c, ROSE.y, ROSE.r + 0.42, 32), [circle(c, ROSE.y, ROSE.r + 0.02, 32)], 0, 0.24, LIGHT, { cast: false });
  for (const s of [-1, 1]) for (const t of [1.1, 2.55, 4.0]) { const x = c + s * t; lit(F, 'lights', lancet(x, 0.86, 7.95, 9.5, 5), x - 0.5, 7.9, -0.45); for (const e of [-0.6, 0.6]) { F.geo(COLONNETTE, x + e, 7.75, 0.1, LIGHT, { cast: false }, [0.8, 1.5, 0.8]); } }
  F.box(c - h, c + h, 7.5, 7.75, 0, 0.26, LIGHT, { cast: false }); F.box(c - h, c + h, 10.7, 11, 0, 0.3, LIGHT, { cast: false });
  // the portal: three stepped orders with their shafts, the carved gable over them, a lower one either side
  lit(F, 'portal', pa, c - PORTAL.w / 2, 0.6, -1.0);
  for (let k = 0; k < 3; k++) { const o = k * 0.36 + 0.02, n1 = 0.16 + (k === 2 ? 0.44 : k * 0.18); F.slab(lancet(c, PORTAL.w + 2 * o + 0.6, 0.6, PORTAL.ys, 8), [lancet(c, PORTAL.w + 2 * o, 0.61, PORTAL.ys, 8)], k ? 0 : -0.5, n1, k % 2 ? STONE : LIGHT, { cast: false }); for (const s of [-1, 1]) { const x = c + s * (PORTAL.w / 2 + o + 0.16); F.geo(COLONNETTE, x, 0.6, n1 + 0.08, k % 2 ? LIGHT : SHADE, { cast: false }, [1, 2.7, 1]); F.geo(CAP, x, 3.3, n1 + 0.08, LIGHT, { cast: false }); } }
  gable(F, c, 7.4, 4.5, 5.6, 0, 0.62, LIGHT, 0.36);
  for (const s of [-1, 1]) { const x = c + s * 4.65; gable(F, x, 2.3, 4.5, 2.7, 0, 0.42, LIGHT, 0.2); F.box(x - 0.95, x + 0.95, 1.55, 1.8, 0, 0.32, LIGHT, { cast: false }); }
  for (const s of [-1, 1]) { const x = c + s * 3.45; F.box(x - 0.26, x + 0.26, 0, 5.4, 0, 0.6, STONE); const [px, pz] = line(A0, 0, A0, 31.5, 20, 15).at(x, 0.3); pinnacle(B, px, 5.4, pz, 0.5, 2.2, LIGHT, LIGHT, G.rot); }
  // the raking coping, the copper cross, the great buttress and its pinnacle on the north side
  const sl = (NAVE.peak - NAVE.eave) / h, e = h + 0.35;
  F.slab([[c - e, NAVE.eave - 0.35 * sl], [c - e, NAVE.eave - 0.35 * sl + 0.55], [c, NAVE.peak + 0.55], [c + e, NAVE.eave - 0.35 * sl + 0.55], [c + e, NAVE.eave - 0.35 * sl], [c, NAVE.peak]], [], -1.3, 0.34, LIGHT);
  F.box(c - 0.3, c + 0.3, NAVE.peak + 0.3, NAVE.peak + 1.1, -0.6, 0, COPPER); F.box(c - 0.13, c + 0.13, NAVE.peak + 1.1, NAVE.peak + 3.6, -0.43, -0.17, COPPER); F.box(c - 0.8, c + 0.8, NAVE.peak + 2.4, NAVE.peak + 2.68, -0.43, -0.17, COPPER);
  const FR = line(A0, 0, A0, 31.5, 20, 15);
  pier(F, b0 - 0.35, 1.5, 0, [[7.5, 1.1], [13.5, 0.85], [20.4, 0.6]]);
  { const [x, z] = FR.at(b0 - 0.35, 0.1); B.obox(x, 21.6, z, 1.3, 2.4, 1.3, G.rot, LIGHT); B.obox(x, 22.95, z, 1.6, 0.3, 1.6, G.rot, LIGHT); spire(B, x, 23.1, z, 0.85, 2.6, 8, STONE, G.rot); }
  // the steps before the doors, inside the footprint
  for (let k = 0; k < 4; k++) F.box(c - 5.6, c + 5.6, 0, 0.6 - k * 0.15, -0.9, 0.62 + k * 0.24, k % 2 ? LIGHT : STONE);

  // --- the aisle's front to the north: a door under a gable, three lancets, its own gable ---
  const nw = b0 - 1.1, nc = nw / 2;
  const gableFront = (W, t, w, n, { eave = 8.4, peak = 11.6, door = true, back = -1.2 } = {}) => {
    const uv = (x, y) => [2.7 + Math.max(-2.7, Math.min(2.7, x - t)), y], hole = lancet(t, 2.4, 0.3, 3.1, 7), pts = [[t - w / 2, 0], [t + w / 2, 0], [t + w / 2, eave], [t, peak], [t - w / 2, eave]];
    W.skin('porch', uv, pts, door ? [hole] : [], back, n, STONE);
    if (door) lit(W, 'door', hole, t - 1.2, 0.3, n - 0.7);
    const s = (peak - eave) / (w / 2);
    W.slab([[t - w / 2 - 0.2, eave - 0.2 * s], [t - w / 2 - 0.2, eave - 0.2 * s + 0.42], [t, peak + 0.42], [t + w / 2 + 0.2, eave - 0.2 * s + 0.42], [t + w / 2 + 0.2, eave - 0.2 * s], [t, peak]], [], n - 0.8, n + 0.26, LIGHT);
    for (const e2 of [-1.35, 1.35]) W.geo(COLONNETTE, t + e2, 0.3, n + 0.1, LIGHT, { cast: false }, [1, 2.8, 1]);
    gable(W, t, 4.1, 4.0, 2.9, n, n + 0.34, LIGHT, 0.24);
    W.box(t - 0.1, t + 0.1, peak + 0.4, peak + 1.3, n - 0.4, n - 0.2, LIGHT, { cast: false }); W.box(t - 0.32, t + 0.32, peak + 0.85, peak + 1.05, n - 0.4, n - 0.2, LIGHT, { cast: false });
  };
  gableFront(F, nc, nw, 0, { eave: 9.4, peak: 12.6 });
  pier(F, 0.5, 1.0, 0, [[4.6, 0.8], [9.8, 0.5]]); { const [x, z] = FR.at(0.5, 0); pinnacle(B, x, 9.8, z, 0.9, 3.4, LIGHT, STONE, G.rot); }

  // --- the tower ---
  const t0 = b1 + 0.1, t1 = t0 + 7.4, ta0 = 0.2, ta1 = 7.6, TB = 31;
  B.extrude({ outer: rect(G, ta0 + 1, ta1 - 1, t0 + 1, t1 - 1), holes: [] }, 0, TB + 2, LEAD, STONE);
  const faces = [[on(ta0, t0, ta0, t1, 4, 22), true], [on(ta0, t1, ta1, t1, 4, 22), false], [on(ta1, t0, ta1, t1, 4, 22), false], [on(ta0, t0, ta1, t0, 4, 22), false]];
  faces.forEach(([W, west], i) => {
    const bel = lancet(3.7, 2.4, 22.4, 26.2, 7), low = i < 2 ? [2.75, 4.65].map((t) => lancet(t, 1.0, 8.0, 9.7, 5)) : [];
    if (i < 3) {
      W.skin('plain', () => [1, 1], rectPts(3.7, 7.4, 0, 11), i < 2 ? low : [], -1, 0, STONE);
      if (i < 2) for (const [j, t] of [2.75, 4.65].entries()) lit(W, 'lights', low[j], t - 0.5, 7.9, -0.45);
      if (i < 2) { W.box(0, 7.4, 7.4, 7.66, 0, 0.24, LIGHT, { cast: false }); W.box(0, 7.4, 10.86, 11.14, 0, 0.26, LIGHT, { cast: false }); W.box(0, 7.4, 0, 1.2, 0, 0.16, SHADE, { cast: false }); }
    }
    if (west) { W.skin('side', (t, y) => [t - 1, y], rectPts(3.7, 5.0, 1.2, 7.3), [], null, 0.02); lit(W, 'sidewin', lancet(3.7, 2.2, 1.9, 4.8, 6), 2.6, 1.9, 0.04); }
    W.skin('tower', (t, y) => [t, y], rectPts(3.7, 7.4, 11, TB), [bel], -1, 0, STONE);
    lit(W, 'belfry', bel, 2.5, 22.4, -0.6);
    W.box(2.2, 5.2, 22.1, 22.4, 0, 0.34, LIGHT, { cast: false }); W.box(0, 7.4, 21.3, 21.66, 0, 0.24, LIGHT, { cast: false }); W.box(0, 7.4, 16.8, 17.1, 0, 0.2, LIGHT, { cast: false });
    for (const t of [0.55, 6.85]) pier(W, t, 1.1, 0, i < 3 ? [[7.4, 0.62], [17, 0.46], [28.6, 0.3]] : [[28.6, 0.3]]);
    // the gable over each face with its round, between the corner pinnacles
    W.skin('gablet', (t, y) => [t - 0.7, y - TB], [[0.9, TB], [6.5, TB], [3.7, TB + 5]], [], -0.7, 0.1, STONE);
    W.slab([[0.5, TB], [0.5, TB + 0.45], [3.7, TB + 5.9], [6.9, TB + 0.45], [6.9, TB], [3.7, TB + 5.3]], [], -0.7, 0.34, LIGHT);
  });
  band(B, rect(G, ta0, ta1, t0, t1), 0.36, TB - 0.5, TB, LIGHT);
  for (const [a, q] of [[ta0 + 0.55, t0 + 0.55], [ta1 - 0.55, t0 + 0.55], [ta1 - 0.55, t1 - 0.55], [ta0 + 0.55, t1 - 0.55]]) { const [x, z] = G.P(a, q); B.obox(x, TB + 1.2, z, 1.2, 2.4, 1.2, G.rot, STONE); spire(B, x, TB + 2.4, z, 0.85, 2.8, 8, LIGHT, G.rot); }
  { // the slate spire: a splayed foot, the ring of louvred dormers, the long needle and its cross
    const [x, z] = G.P((ta0 + ta1) / 2, (t0 + t1) / 2), g = new THREE.CylinderGeometry(1.95, 3.5, 6, 8).rotateY(Math.PI / 8);
    B.geometry(g, new THREE.Matrix4().makeRotationY(G.rot).setPosition(x, TB + 4.6, z), SLATE); g.dispose();
    for (let k = 0; k < 4; k++) { const a = G.rot + (k * Math.PI) / 2, dx = Math.sin(a), dz = Math.cos(a); B.obox(x + dx * 1.85, TB + 8.9, z + dz * 1.85, 1.1, 2.4, 0.7, a, LEAD); spire(B, x + dx * 1.85, TB + 10.1, z + dz * 1.85, 0.72, 1.6, 4, SLATE, a); }
    spire(B, x, TB + 7.6, z, 2.05, 24.5, 8, SLATE, G.rot);
    B.obox(x, TB + 33, z, 0.22, 3.2, 0.22, G.rot, COPPER); B.obox(x, TB + 33.6, z, 0.22, 0.22, 1.5, G.rot, COPPER);
  }
  // --- the porch on the Superior corner: a gable to each street ---
  const p0 = t1, p1 = 31.1, pm = (p0 + p1) / 2;
  block(1.3, 6.3, p0, p1 - 0.9, 0, 8.2);
  gableFront(wall(B, line(ta0, 0, ta0, 31.5, 20, 15), dress), pm, p1 - p0, 0, { eave: 8.2, peak: 11, back: -0.7 });
  const SF = on(0.2, p1, 7, p1, 4, 20); gableFront(SF, 3.4, 6.2, 0, { eave: 8.2, peak: 11, back: -0.9 });
  gableRoof(B, G, 0.4, 6.4, p0, p1, 8.2, 11, SLATE, STONE, { ends: [false, true], over: 0.1, overA: 0 });
  { const Q = groundFrame(...G.P(3.6, 0), G.vx, G.vz); gableRoof(B, Q, p0, p1 - 0.2, -3.1, 3.1, 8.2, 11, SLATE, STONE, { ends: [false, false], over: 0.1, overA: 0 }); }

  // --- the aisles' and the clerestory's bays, the transept's gables, the sacristies ---
  const bays = (W, a0, a1, y0, region, win, n) => { const k = Math.max(1, Math.round((a1 - a0) / 5.2)), p = (a1 - a0) / k; for (let i = 0; i < k; i++) { const x = a0 + i * p, m = x + p / 2, hole = win(m); W.skin(region, (t, y) => [2.7 + (t - m), y - y0], rectPts(m, p, y0, y0 + (region === 'side' ? 8.8 : 5)), [hole], -0.55, 0, STONE, { edges: false }); lit(W, 'sidewin', hole, m - 1.1, Math.min(...hole.map((q) => q[1])), -0.4); if (n && i) pier(W, x, 0.9, 0, [[4.6, 0.8], [7.6, 0.5]]); } };
  const aisle = (m) => lancet(m, 2.2, 1.9, 4.8, 6);
  const N1 = on(1.8, 0, 28, 0, 15, 12), S1 = on(ta1, 25.1, 28, 25.1, 15, 12);
  bays(N1, 0, 26.2, 0, 'side', aisle, true); bays(S1, 0, 28 - ta1, 0, 'side', aisle, true);
  for (const q of [b0, b1]) { const W = on(A0 + 0.4, q, 28.4, q, 15, 12); bays(W, q === b1 ? 6.4 : 0, 28 - A0 - 0.4, 13.4 + 1, 'clere', (m) => lancet(m, 1.9, 15.2, 16.3, 6), false); W.skin('plain', () => [1, 1], [[0, 12], [26.6, 12], [26.6, 14.4], [0, 14.4]], [], null, 0); W.box(0, 26.6, 19.1, 19.4, -0.3, 0.2, LIGHT, { cast: false });
    const V = on(43, q, 64, q, 50, 12); bays(V, 0, 21, 14.4, 'clere', (m) => lancet(m, 1.9, 15.2, 16.3, 6), false); V.skin('plain', () => [1, 1], [[0, 8], [21, 8], [21, 14.4], [0, 14.4]], [], null, 0); V.box(0, 21, 19.1, 19.4, -0.3, 0.2, LIGHT, { cast: false }); }
  for (const [q, s] of [[-3.1, 'n'], [28.5, 's']]) { // the transept's ends: three tall windows, a round in the gable
    const W = on(28.4, q, 43, q, 35, 12), w = 14.6, holes = [3.6, 7.3, 11].map((t) => lancet(t, 2.2, t === 7.3 ? 5.4 : 4.6, t === 7.3 ? 11 : 9.4, 6));
    W.skin('plain', () => [1, 1], [[0, 0], [w, 0], [w, 18.4], [w / 2, RIDGE], [0, 18.4]], [...holes, circle(w / 2, 17.8, 1.5, 16)], -0.55, 0, STONE);
    holes.forEach((H2, i) => { const y0 = H2[0][1], y1 = Math.max(...H2.map((p) => p[1])); W.skin('sidewin', (t, y) => [t - [3.6, 7.3, 11][i] + 1.1, ((y - y0) / (y1 - y0)) * 4.9], H2, [], null, -0.4); W.slab(lancet([3.6, 7.3, 11][i], 2.9, y0, i === 1 ? 11 : 9.4, 6), [H2.map(([t, y]) => [t, y + (y === y0 ? 0.01 : 0)])], 0, 0.2, LIGHT, { cast: false }); });
    W.skin('rose', (t, y) => [((t - w / 2) / 1.5) * 3.3 + 3.35, ((y - 17.8) / 1.5) * 3.3 + 3.35], circle(w / 2, 17.8, 1.5, 16), [], null, -0.4);
    W.slab(circle(w / 2, 17.8, 1.95, 16), [circle(w / 2, 17.8, 1.52, 16)], 0, 0.2, LIGHT, { cast: false });
    const k = (RIDGE - 18.4) / (w / 2); W.slab([[-0.3, 18.4 - 0.3 * k], [-0.3, 18.95 - 0.3 * k], [w / 2, RIDGE + 0.55], [w + 0.3, 18.95 - 0.3 * k], [w + 0.3, 18.4 - 0.3 * k], [w / 2, RIDGE]], [], -0.6, 0.3, LIGHT);
    for (const t of [0.6, w - 0.6]) pier(W, t, 1.2, 0, [[6, 0.8], [13, 0.55], [19, 0.35]]);
    W.box(0, w, 0, 1.2, 0, 0.18, SHADE, { cast: false }); W.box(w / 2 - 0.12, w / 2 + 0.12, RIDGE + 0.4, RIDGE + 2.2, -0.4, -0.16, COPPER, { cast: false }); W.box(w / 2 - 0.55, w / 2 + 0.55, RIDGE + 1.4, RIDGE + 1.62, -0.4, -0.16, COPPER, { cast: false });
  }
  const S2 = on(43, 28, 67, 28, 50, 12); bays(S2, 0, 24, 0, 'side', aisle, true);
  const N2 = on(50, -8.1, 67, -8.1, 55, 5); bays(N2, 0, 17, 0, 'side', aisle, true);
  ctx.dynamic?.push(dress.build());
  return { top: RIDGE, solid: 8, boxes: [{ ring: rect(G, ta0, ta1, t0, t1), top: TB + 30 }] };
}

export const HOLY_NAME = [[ID, { id: ID, wall: STONE, fam: 'stone', H: 19, noShops: true, build: holyName }]];
