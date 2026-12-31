// cultural-center.js — the Chicago Cultural Center (the old Public Library of 1897; OSM way 15899437), the block of Michigan
// Avenue from Washington to Randolph, drawn by id (signature.js) after photos of it: a low base of small windows with
// flower boxes, a storey of great round arches with discs between them, a colonnade of tall Ionic columns between piers,
// a frieze of garlands and lions' masks and a deep bracketed cornice with a cresting. The ends of each front stand forward
// as pavilions; the great coffered entrance arch and its balcony are on Washington, a Doric porch on Randolph, a plain
// wall on the alley. Openings are cut through a skin of stone, the carving painted (facade-kit.js). The frieze has
// garlands all along, where the real one carries the library's name; the banners are plain colours and shapes.
import * as THREE from 'three';
import { Dress, archPts, band, brackets, carved, eggs, fan, fill, frameOn, garland, moulding, rectPts, sashes, wall } from './facade-kit.js';
import { WINTER } from './calendar.js';

const ID = 15899437;
const STONE = '#ddd6c4', LIGHT = '#eee8d9', SHADE = '#b5ac98', DARK = '#8d8472', ROOF = '#8b8780', BRONZE = '#4a443c', GREEN = '#47685a', BRASS = '#c99d4d';
const LINE = 'rgba(84,74,58,0.6)', SOFT = 'rgba(84,74,58,0.3)';

/** Heights and widths (m). */
const BAY = 7.9, Y = { base: 6.2, floor: 16.6, cap: 24.9, frieze: 27.2, bed: 28.1, corona: 28.9, top: 29.8 };
const ARCH = { w: 4.4, y0: 7.1, ys: 12.4 }, SMALL = { w: 1.4, y0: 2.3, y1: 4.5, d: 1.3 };

const REGION = {
  dent: { x: 1652, y: 622, w: 264, h: 26, mw: 6.6, y0: 0, mh: 0.42 },
  base: { x: 4, y: 4, w: 474, h: 372, mw: BAY, y0: 0, mh: Y.base },
  arch: { x: 4, y: 384, w: 474, h: 624, mw: BAY, y0: Y.base, mh: Y.floor - Y.base },
  doors: { x: 486, y: 4, w: 474, h: 372, mw: BAY, y0: 0, mh: Y.base },
  frieze: { x: 486, y: 384, w: 632, h: 184, mw: BAY, y0: Y.cap, mh: Y.frieze - Y.cap },
  bed: { x: 486, y: 576, w: 474, h: 54, mw: BAY, y0: Y.frieze, mh: 0.9 },
  crest: { x: 486, y: 638, w: 474, h: 54, mw: BAY, y0: Y.corona, mh: 0.9 },
  pier: { x: 486, y: 700, w: 216, h: 308, mw: 3.6, y0: Y.floor, mh: Y.cap - Y.floor },
  small: { x: 710, y: 700, w: 112, h: 176, mw: SMALL.w, y0: 0, mh: 2.2 },
  plain: { x: 710, y: 890, w: 112, h: 118, mw: 2, y0: 0, mh: 2 },
  banner: { x: 830, y: 700, w: 104, h: 308, mw: 1.3, y0: 0, mh: 3.85 },
  banner2: { x: 942, y: 700, w: 104, h: 308, mw: 1.3, y0: 0, mh: 3.85 },
  tall: { x: 1130, y: 4, w: 210, h: 420, mw: 3.6, y0: 0, mh: 7.4 },
  archwin: { x: 1130, y: 432, w: 280, h: 480, mw: ARCH.w, y0: ARCH.y0, mh: 7.5 },
  entry: { x: 1420, y: 4, w: 380, h: 606, mw: 10.4, y0: 0, mh: Y.floor },
  portal: { x: 1420, y: 618, w: 220, h: 392, mw: 5.6, y0: 0, mh: 10 },
};

/** A lion's mask, r m across its mane. */
function lion(g, x, y, r) {
  for (let k = 0; k < 14; k++) { const a = (k / 14) * Math.PI * 2; carved(g, () => { g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.72, y + Math.sin(a) * r * 0.72, r * 0.34, r * 0.17, a, 0, Math.PI * 2); }, 0.04, LIGHT); }
  carved(g, () => { g.beginPath(); g.ellipse(x, y, r * 0.52, r * 0.62, 0, 0, Math.PI * 2); }, 0.04, STONE);
  g.fillStyle = '#5d523f';
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(x + s * r * 0.2, y + r * 0.16, r * 0.09, r * 0.06, 0, 0, Math.PI * 2); g.fill(); }
  g.beginPath(); g.moveTo(x - r * 0.14, y - r * 0.08); g.lineTo(x + r * 0.14, y - r * 0.08); g.lineTo(x, y - r * 0.24); g.closePath(); g.fill();
  g.beginPath(); g.ellipse(x, y - r * 0.4, r * 0.2, r * 0.1, 0, 0, Math.PI * 2); g.fill();
}
/** A palmette h tall standing on (x, y). */
function palmette(g, x, y, h) {
  for (let k = -3; k <= 3; k++) { const a = k * 0.36; carved(g, () => { g.beginPath(); g.ellipse(x + Math.sin(a) * h * 0.52, y + Math.cos(a) * h * 0.52, h * 0.1, h * 0.42, -a, 0, Math.PI * 2); }, 0.02, LIGHT); }
}

const PAINT = {
  dent: brackets(5, 6.6, 0.42, LIGHT, '#c6b89d'),
  base(g, emit) {
    if (emit) return;
    fill(g, STONE, -1, -1, BAY + 2, 9); fill(g, SHADE, -1, -1, BAY + 2, 1.9); moulding(g, -1, BAY + 1, 0.9, 1.08, LIGHT);
    for (const s of [-1, 1]) { const x = BAY / 2 + s * SMALL.d; fill(g, SOFT, x - SMALL.w / 2 - 0.26, SMALL.y0 - 0.2, SMALL.w + 0.52, 2.72); fill(g, LIGHT, x - SMALL.w / 2 - 0.2, SMALL.y0 - 0.16, SMALL.w + 0.4, 2.56); }
    moulding(g, -1, BAY + 1, 5.55, 5.72, LIGHT);
  },
  doors(g, emit) { // two pairs of bronze doors under the porch
    fill(g, emit ? '#000' : STONE, -1, -1, BAY + 2, 9);
    if (!emit) { fill(g, SHADE, -1, -1, BAY + 2, 1.9); moulding(g, -1, BAY + 1, 5.55, 5.72, LIGHT); }
    for (const s of [-1, 1]) {
      const x = BAY / 2 + s * 1.95;
      if (!emit) { fill(g, LINE, x - 1.42, 0, 2.84, 4.62); fill(g, LIGHT, x - 1.36, 0, 2.72, 4.55); }
      sashes(g, emit, { x: x - 1.05, y: 0, w: 2.1, h: 2.9, cols: 2, rows: 1, frame: BRASS, bar: 0.16, f: 0.9 });
      sashes(g, emit, { x: x - 1.05, y: 3.05, w: 2.1, h: 1.15, cols: 4, rows: 1, frame: GREEN, bar: 0.09, f: 0.9 });
      if (!emit) fill(g, GREEN, x - 1.05, 2.86, 2.1, 0.22);
    }
  },
  arch(g, emit) {
    if (emit) return;
    const c = BAY / 2, r = ARCH.w / 2;
    fill(g, STONE, -1, Y.base - 1, BAY + 2, 13);
    fill(g, LIGHT, -1, 6.2, BAY + 2, 0.62); fill(g, LINE, -1, 6.8, BAY + 2, 0.05);
    for (const [d, w, col] of [[0.42, 0.8, LIGHT], [0.05, 0.06, LINE], [0.3, 0.05, SOFT], [0.56, 0.05, SOFT], [0.86, 0.07, LINE]]) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.arc(c, ARCH.ys, r + d, 0, Math.PI); g.stroke(); }
    for (let k = 0; k < 25; k++) { const a = ((k + 0.5) / 25) * Math.PI; carved(g, () => { g.beginPath(); g.arc(c + Math.cos(a) * (r + 0.7), ARCH.ys + Math.sin(a) * (r + 0.7), 0.1, 0, Math.PI * 2); }, 0.03, STONE); } // beads round the head
    for (const s of [-1, 1]) { const x = s < 0 ? -1 : c + r, w = c - r + 1; fill(g, LIGHT, x, 11.95, w, 0.5); eggs(g, s < 0 ? 0 : c + r, s < 0 ? c - r : BAY, 12.12, 12.3, 0.2); }
    moulding(g, -1, BAY + 1, 15.9, 16.08, LIGHT); eggs(g, 0, BAY, 16.12, 16.36, 0.247); moulding(g, -1, BAY + 1, 16.38, 16.6, LIGHT);
  },
  pier(g, emit) { // a pier's face, its cap of palmettes
    if (emit) return;
    fill(g, STONE, -1, Y.floor - 1, 6, 11); fill(g, LIGHT, -1, Y.floor, 6, 0.55); fill(g, LINE, -1, Y.floor + 0.55, 6, 0.04);
    fill(g, SHADE, -1, 23.6, 6, 0.75); for (let k = 0; k < 6; k++) palmette(g, 0.3 + k * 0.6, 23.66, 0.62);
    eggs(g, 0, 3.6, 24.36, 24.58, 0.2); moulding(g, -1, 5, 24.6, 24.9, LIGHT); fill(g, LINE, -1, 23.55, 6, 0.05);
  },
  frieze(g, emit) {
    if (emit) return;
    fill(g, STONE, -1, Y.cap - 1, BAY + 2, 5);
    fill(g, SOFT, -1, 25.22, BAY + 2, 0.05); fill(g, SOFT, -1, 25.5, BAY + 2, 0.05); eggs(g, 0, BAY, 25.52, 25.68, 0.158);
    fill(g, '#c5bca6', -1, 25.7, BAY + 2, 1.5);
    for (const x of [0, BAY / 2, BAY]) lion(g, x, 26.5, 0.55);
    for (const x of [BAY / 4, (3 * BAY) / 4]) { garland(g, x - 1.25, x + 1.25, 26.85, 0.62, 0.15, LIGHT); carved(g, () => { g.beginPath(); g.arc(x, 26.82, 0.2, 0, Math.PI * 2); }, 0.04, LIGHT); for (const s of [-1, 1]) carved(g, () => { g.beginPath(); g.ellipse(x + s * 0.55, 26.85, 0.36, 0.1, s * 0.3, 0, Math.PI * 2); }, 0.03, LIGHT); }
  },
  bed(g, emit) { // under the cornice: dentils and eggs
    if (emit) return;
    fill(g, DARK, -1, 27, BAY + 2, 2);
    for (let k = 0; k < 26; k++) fill(g, LIGHT, (k * BAY) / 26 + 0.05, 27.22, 0.19, 0.3);
    eggs(g, 0, BAY, 27.56, 27.82, 0.263); moulding(g, -1, BAY + 1, 27.84, 28.1, STONE); fill(g, LIGHT, -1, 27.1, BAY + 2, 0.12);
  },
  crest(g, emit) { if (emit) return; fill(g, SHADE, -1, 28, BAY + 2, 3); moulding(g, -1, BAY + 1, 28.9, 29.06, LIGHT); for (let k = 0; k < 10; k++) { palmette(g, (k + 0.5) * (BAY / 10), 29.08, 0.62); } },
  plain(g, emit) { if (!emit) fill(g, STONE, -1, -1, 4, 4); },
  small(g, emit) {
    sashes(g, emit, { w: SMALL.w, h: 2.2, cols: 2, rows: 1, frame: BRONZE, f: 0.75 });
    if (emit) return;
    for (let k = 0; k < 40; k++) { const x = (k * 0.618) % 1, y = (k * 0.381) % 1; g.fillStyle = WINTER ? ['#35543c', '#41664a', '#b8322c'][k % 7 === 0 ? 2 : k % 2] : ['#4b7a3a', '#6b9a45', '#d6457a', '#f0a03c'][k % 4]; g.beginPath(); g.arc(0.08 + x * 1.24, 0.12 + y * 0.42, 0.11, 0, Math.PI * 2); g.fill(); }
  },
  tall(g, emit) { sashes(g, emit, { w: 3.6, h: 7.4, cols: 3, rows: 5, frame: BRONZE, bar: 0.12, f: 0.62 }); if (!emit) { fill(g, BRONZE, 0, 0, 3.6, 0.7); fill(g, 'rgba(10,12,22,0.35)', 0, 6.3, 3.6, 1.1); } },
  archwin(g, emit) {
    const c = ARCH.w / 2;
    sashes(g, emit, { y: ARCH.y0, w: ARCH.w, h: 7.5, cols: 1, rows: 1, frame: BRONZE, f: 0.95 });
    g.fillStyle = emit ? '#000' : BRONZE;
    for (const x of [ARCH.w * 0.27, ARCH.w * 0.73]) g.fillRect(x - 0.08, ARCH.y0, 0.16, 5.6);
    for (const y of [8.7, 10.5, 12.3]) g.fillRect(0, y - 0.07, ARCH.w, 0.14);
    g.fillRect(0, ARCH.y0, ARCH.w, 0.3); g.strokeStyle = emit ? '#000' : BRONZE; g.lineWidth = 0.2; g.beginPath(); g.arc(c, ARCH.ys, c - 0.08, 0, Math.PI); g.stroke();
    g.lineWidth = 0.14; for (const x of [ARCH.w * 0.27, ARCH.w * 0.73]) { g.beginPath(); g.moveTo(x, 12.3); g.lineTo(x, 14.4); g.stroke(); }
  },
  entry(g, emit) { // the wall round the great arch on Washington: a mosaic-like band, carved spandrels, bronze plaques
    if (emit) return;
    fill(g, STONE, -1, -1, 13, 19); fill(g, SHADE, -1, -1, 13, 1.9); moulding(g, -1, 12, 0.9, 1.08, LIGHT);
    for (const [d, w, col] of [[0.45, 0.85, LIGHT], [0.05, 0.06, LINE], [0.32, 0.05, SOFT], [0.9, 0.08, LINE]]) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(5.2 - 2.8 - d, 0); g.lineTo(5.2 - 2.8 - d, 7); g.arc(5.2, 7, 2.8 + d, Math.PI, 0, true); g.lineTo(5.2 + 2.8 + d, 0); g.stroke(); }
    for (let k = 0; k < 29; k++) { const a = ((k + 0.5) / 29) * Math.PI; carved(g, () => { g.beginPath(); g.arc(5.2 + Math.cos(a) * 3.52, 7 + Math.sin(a) * 3.52, 0.11, 0, Math.PI * 2); }, 0.03, STONE); }
    for (const x of [1.0, 9.4]) { carved(g, () => { g.beginPath(); g.arc(x, 10.6, 0.5, 0, Math.PI * 2); }, 0.06, LIGHT); carved(g, () => { g.beginPath(); g.arc(x, 10.6, 0.3, 0, Math.PI * 2); }, 0.04, STONE); fill(g, '#6b4a32', x - 0.32, 2.3, 0.64, 0.9); fill(g, BRASS, x - 0.26, 2.36, 0.52, 0.04); for (const y of [2.55, 2.7, 2.85, 3.0]) fill(g, BRASS, x - 0.2, y, 0.4, 0.04); }
    garland(g, 1.4, 9.0, 12.7, 0.35, 0.16, LIGHT); moulding(g, -1, 12, 13.1, 13.3, LIGHT); eggs(g, 0, 10.4, 13.34, 13.6, 0.26);
    moulding(g, -1, 12, 16.3, 16.6, LIGHT);
  },
  portal(g, emit) { // green bronze: four brass doors, a panelled transom, the arched light over them
    const w = 5.6, c = w / 2, fr = emit ? '#000' : GREEN;
    sashes(g, emit, { w, h: 10, cols: 1, rows: 1, frame: GREEN, f: 1 });
    fill(g, fr, 0, 3.1, w, 0.5); fill(g, fr, 0, 4.7, w, 0.7); if (!emit) { eggs(g, 0, w, 4.9, 5.15, 0.28); for (let k = 0; k < 14; k++) { g.fillStyle = '#6f9483'; g.beginPath(); g.moveTo(k * 0.4 + 0.04, 3.6); g.lineTo(k * 0.4 + 0.2, 3.92); g.lineTo(k * 0.4 + 0.36, 3.6); g.fill(); } }
    for (let k = 0; k <= 4; k++) { fill(g, fr, (k * w) / 4 - 0.14, 0, 0.28, 5); }
    for (let k = 0; k < 4; k++) { const x = 0.14 + (k * w) / 4; if (!emit) { g.strokeStyle = BRASS; g.lineWidth = 0.13; g.strokeRect(x + 0.07, 0.07, w / 4 - 0.42, 2.96); fill(g, BRASS, x, 0, w / 4 - 0.28, 0.4); fill(g, BRASS, x + (k % 2 ? 0.16 : w / 4 - 0.5), 1.1, 0.06, 0.8); } }
    for (const y of [6.1, 7.0, 8.0]) fill(g, fr, 0, y - 0.05, w, 0.1);
    for (const x of [1.0, 1.9, 2.8, 3.7, 4.6]) fill(g, fr, x - 0.05, 5.3, 0.1, 5);
    g.strokeStyle = fr; g.lineWidth = 0.24; g.beginPath(); g.arc(c, 7, c - 0.1, 0, Math.PI); g.stroke();
  },
  banner(g, emit) { const k = emit ? 0.25 : 1, c = (h) => `#${new THREE.Color(h).multiplyScalar(k).getHexString()}`; fill(g, c('#1b98a6'), -1, -1, 4, 6); g.fillStyle = c('#f4efe2'); for (const [x, y, r] of [[0.65, 2.7, 0.42], [0.4, 1.7, 0.2], [0.92, 1.35, 0.26]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } fill(g, c('#f2b63c'), -1, 0.3, 4, 0.36); },
  banner2(g, emit) { const k = emit ? 0.25 : 1, c = (h) => `#${new THREE.Color(h).multiplyScalar(k).getHexString()}`; fill(g, c('#e2622b'), -1, -1, 4, 6); g.fillStyle = c('#f7d25a'); for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(0, 0.2 + i * 1.0, 0.75, -Math.PI / 2, Math.PI / 2); g.fill(); } g.fillStyle = c('#7d2350'); for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(1.3, 0.7 + i * 1.0, 0.5, Math.PI / 2, -Math.PI / 2); g.fill(); } },
};

// (a column's back, to the wall, is never seen: only the part of it that faces the street)
const ARC = [-Math.PI * 0.6, Math.PI * 1.2];
const SHAFT = (() => { const k = 14, g = new THREE.CylinderGeometry(0.42, 0.5, 1, k, 1, true, ...ARC), p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) if ((i % (k + 1)) % 2) { p.setX(i, p.getX(i) * 0.88); p.setZ(i, p.getZ(i) * 0.88); } return g.translate(0, 0.5, 0); })();
const FOOT = new THREE.LatheGeometry([[0.68, 0], [0.66, 0.24], [0.5, 0.5]].map(([r, y]) => new THREE.Vector2(r, y)), 6, ...ARC);
const DISC = new THREE.CircleGeometry(1, 12), CAP = new THREE.CylinderGeometry(1, 1.12, 1, 12).rotateX(Math.PI / 2);
const SCROLL = (() => { const r = 0.27, n = 7, P = [], at = (k, z) => [Math.sin((k / n) * 2 * Math.PI) * r, Math.cos((k / n) * 2 * Math.PI) * r, z]; for (let k = 0; k < n; k++) { const a = at(k, 0.5), b = at(k + 1, 0.5), c = at(k, -0.5), d = at(k + 1, -0.5); P.push(0, 0, 0.5, ...b, ...a, ...a, ...b, ...c, ...b, ...d, ...c); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); return g; })(); // (a drum, its face to the street)

/** A fluted column on (t, n) from y0 to y1; ionic: its scrolls (else a plain Doric cap). */
function column(W, t, n, y0, y1, r = 1, ionic = true) {
  W.geo(FOOT, t, y0, n, LIGHT, undefined, [r, r, r]);
  W.geo(SHAFT, t, y0 + 0.5 * r, n, LIGHT, undefined, [r, y1 - y0 - 0.5 * r - 0.62, r]);
  if (ionic) { for (const s of [-1, 1]) W.geo(SCROLL, t + s * 0.46 * r, y1 - 0.42, n, LIGHT, { cast: false }, [r, r, 1.04 * r]); W.rib(t - 0.5 * r, t + 0.5 * r, y1 - 0.62, y1 - 0.24, n - 0.5 * r, n + 0.44 * r, STONE, { cast: false }); }
  else W.geo(CAP, t, y1 - 0.4, n, LIGHT, { cast: false }, [0.6 * r, 0.2, 1.1 * r]);
  W.rib(t - 0.64 * r, t + 0.64 * r, y1 - 0.24, y1, n - 0.6 * r, n + 0.6 * r, LIGHT, { cast: false });
}
function balustrade(W, t0, t1, y, n) {
  W.box(t0, t1, y, y + 0.16, n - 0.34, n, LIGHT, { cast: false }); W.box(t0, t1, y + 0.9, y + 1.1, n - 0.38, n + 0.04, LIGHT);
  const k = Math.round((t1 - t0) / 0.5);
  for (let i = 0; i < k; i++) { const x = t0 + ((i + 0.5) * (t1 - t0)) / k; W.rib(x - 0.1, x + 0.1, y + 0.16, y + 0.9, n - 0.26, n - 0.08, STONE, { cast: false }); }
}

/** The arched floors from t0 to t1, k arches, the wall's face at n (m0, m1: plain margins at its ends). */
function arches(W, t0, t1, n, k, { m0 = 0, m1 = 0, doors = false } = {}) {
  const a = t0 + m0, p = (t1 - m1 - a) / k, back = n - 1.4;
  for (const [x0, x1] of [[t0, a], [t1 - m1, t1]]) if (x1 - x0 > 0.01) for (const r of ['base', 'arch']) W.skin(r, (t, y) => [Math.abs(t - x0) * 0.2, y], rectPts((x0 + x1) / 2, x1 - x0, r === 'base' ? 0 : Y.base, r === 'base' ? Y.base : Y.floor), [], null, n);
  for (let i = 0; i < k; i++) {
    const x = a + i * p, c = x + p / 2, uv = (t, y) => [((t - x) / p) * BAY, y], ends = { edges: false };
    if (doors) W.skin('doors', uv, rectPts(c, p, 0, Y.base), [], null, n);
    else {
      const holes = [-1, 1].map((s) => rectPts(c + s * SMALL.d, SMALL.w, SMALL.y0, SMALL.y1));
      W.skin('base', uv, rectPts(c, p, 0, Y.base), holes, n - 0.6, n, STONE, ends);
      for (const s of [-1, 1]) { const e = c + s * SMALL.d; W.skin('small', (t, y) => [t - e + SMALL.w / 2, y - SMALL.y0], holes[s < 0 ? 0 : 1], [], null, n - 0.45); W.sill(e - 0.78, e + 0.78, SMALL.y0 - 0.34, SMALL.y0 + 0.04, n, n + 0.34, '#4f4a42'); }
    }
    const head = archPts(c, ARCH.w, ARCH.y0, ARCH.ys, 10);
    W.skin('arch', uv, rectPts(c, p, Y.base, Y.floor), [head], back, n, STONE, ends);
    W.skin('archwin', (t, y) => [t - c + ARCH.w / 2, y], head, [], null, n - 0.85);
    W.archivolt(c, ARCH.w, ARCH.ys, 0.3, n, n + 0.22, LIGHT, 10, true);
    W.sill(c - ARCH.w / 2 - 0.15, c + ARCH.w / 2 + 0.15, ARCH.y0 - 0.28, ARCH.y0, n, n + 0.3, LIGHT);
    W.slab([[c - 0.22, 14.75], [c + 0.22, 14.75], [c + 0.34, 15.75], [c - 0.34, 15.75]], [], n, n + 0.36, LIGHT, { cast: false });
    for (const e of i ? [x] : m0 ? [x] : []) disc(W, e, n);
    if (i === k - 1 && m1) disc(W, x + p, n);
  }
}
const disc = (W, t, n) => { W.geo(DISC, t, 14.3, n + 0.06, LIGHT, { cast: false }, [0.64, 0.64, 1]); W.geo(DISC, t, 14.3, n + 0.1, SHADE, { cast: false }, [0.42, 0.42, 1]); };
/** The colonnade from t0 to t1: `per` windows between two half piers pw wide, columns between the windows. */
function colonnade(W, t0, t1, n, per, pw) {
  const a = t0 + pw, w = (t1 - pw - a) / per;
  for (const [x0, x1] of [[t0, a], [t1 - pw, t1]]) { W.skin('pier', (t, y) => [t - x0 + 0.2, y], rectPts((x0 + x1) / 2, x1 - x0, Y.floor, Y.cap), [], n - 1.5, n, STONE); }
  for (let i = 0; i < per; i++) { const x = a + i * w; W.skin('tall', (t, y) => [((t - x) / w) * 3.6, y - Y.floor - 0.7], rectPts(x + w / 2, w, Y.floor + 0.7, Y.floor + 8.1), [], null, n - 1.3); if (i) column(W, x, n - 0.55, Y.floor + 0.3, Y.cap); }
  W.box(a, t1 - pw, Y.floor, Y.floor + 0.3, n - 1.5, n, LIGHT); W.box(a, t1 - pw, Y.floor + 0.3, Y.floor + 0.7, n - 1.5, n - 1.15, STONE, { cast: false });
  W.box(a, t1 - pw, Y.cap - 0.2, Y.cap, n - 1.5, n - 0.05, SHADE, { cast: false });
}
/** Frieze, bed moulding and cresting along t0 … t1 (the mouldings between them run round the whole plan). */
function crown(W, t0, t1, n) {
  const k = Math.max(1, Math.round((t1 - t0) / BAY)), p = (t1 - t0) / k;
  for (let i = 0; i < k; i++) {
    const x = t0 + i * p, run = (r, y0, y1, m, e0 = 0, e1 = 0) => W.skin(r, (t, y) => [((t - x) / p) * BAY, y], [[x - (i ? 0 : e0), y0], [x + p + (i < k - 1 ? 0 : e1), y0], [x + p + (i < k - 1 ? 0 : e1), y1], [x - (i ? 0 : e0), y1]], [], null, m);
    run('frieze', Y.cap, Y.frieze, n); run('bed', Y.frieze, Y.bed, n + 0.22, 0.22, 0.22);
  }
  W.cove('dent', t0, t1, Y.bed - 0.42, Y.bed, n + 0.25, n + 1.1, 6.6);
}

function culturalCenter(B, b, ctx) {
  const NE = [127.4, 154], SE = [129, 263.2], SW = [82.6, 263.8], NW = [81, 154.6], inn = [105, 208], SET = -0.7;
  const dress = new Dress({ name: 'cultural-dress', W: 2048, H: 1024, regions: REGION, paint: PAINT, glow: 0.5, bg: STONE });
  const fE = frameOn(SE, NE, inn), fS = frameOn(SW, SE, inn), fN = frameOn(NE, NW, inn);
  const E = wall(B, fE, dress), S = wall(B, fS, dress), N = wall(B, fN, dress), LE = fE.len, LS = fS.len, LN = fN.len;
  // the block behind the fronts (the plain walls on the alley side are its own)
  const back = [fE.at(1.5, -2.3), fE.at(LE - 1.5, -2.3), fN.at(2.2, -1.6), fN.at(LN, -1.6), [81.5, 189], [83.6, 189], [84.1, 228.7], [82.1, 228.7], fS.at(0, -3.4), fS.at(LS - 2.4, -3.4)];
  B.building({ outer: back, holes: b.h ?? [] }, 1.2, Y.bed, STONE, { style: 1, color: '#4b5260' }, ROOF);
  B.extrude({ outer: back, holes: b.h ?? [] }, 0, 1.2, SHADE);
  for (const [W, t, d] of [[S, 0, 3.6], [N, LN, 1.8]]) W.box(t ? t - 0.3 : 0, t || 0.3, 0, Y.bed, -d, -0.02, STONE); // (the fronts' ends on the alley)
  // (the pavilions' sides, where they step forward of the walls between them)
  const side = (W, t, d, dir) => W.box(t, t + dir * 0.4, 0, Y.bed, d - 0.4, -0.03, STONE);
  // --- Michigan Avenue: a pavilion at each end, ten arches and five groups of columns between ---
  const PE = 17;
  arches(E, 0, PE, 0, 2, { m0: 0.8, m1: 0.8 }); arches(E, LE - PE, LE, 0, 2, { m0: 0.8, m1: 0.8 }); arches(E, PE, LE - PE, SET, 10);
  colonnade(E, 0, PE, 0, 4, 1.7); colonnade(E, LE - PE, LE, 0, 4, 1.7);
  side(E, PE, SET, -1); side(E, LE - PE, SET, 1);
  const gw = (LE - 2 * PE) / 5;
  for (let i = 0; i < 5; i++) colonnade(E, PE + i * gw, PE + (i + 1) * gw, SET, 3, 1.45);
  crown(E, 0, PE, 0); crown(E, LE - PE, LE, 0); crown(E, PE, LE - PE, SET);
  // --- Washington Street: the entrance between two pavilions ---
  const s0 = 18, s1 = 28.4, sc = (s0 + s1) / 2, R = -1.7;
  arches(S, 0, s0, 0, 2, { m0: 1, m1: 1 }); arches(S, s1, LS, 0, 2, { m0: 1, m1: 1 }); colonnade(S, 0, s0, 0, 4, 1.8); colonnade(S, s1, LS, 0, 4, 1.8);
  side(S, s0, R, -1); side(S, s1, R, 1);
  const door = archPts(sc, 5.6, 0.001, 7, 16);
  S.skin('entry', (t, y) => [t - s0, y], rectPts(sc, s1 - s0, 0, Y.floor), [door], R - 1.6, R, STONE);
  S.skin('portal', (t, y) => [t - sc + 2.8, y - 0.45], archPts(sc, 5.6, 0.45, 7, 16), [], null, R - 1.4);
  S.archivolt(sc, 5.6, 7, 0.34, R, R + 0.28, LIGHT, 16);
  for (const s of [-1, 1]) for (let k = 0; k < 7; k++) { const a = ((k + 0.5) / 14) * Math.PI, r = 2.74, x = sc + s * Math.cos(a) * r, y = 7 + Math.sin(a) * r; S.box(x - 0.09, x + 0.09, y - 0.22, y + 0.22, R - 1.2, R - 0.35, SHADE, { cast: false }); } // the coffers in the arch
  for (let k = 0; k < 3; k++) S.box(sc - 3.6, sc + 3.6, 0, 0.45 - k * 0.15, R - 1.5, R + 0.5 + k * 0.4, k % 2 ? LIGHT : STONE); // the steps, inside the recess
  S.box(s0, s1, 13.6, 14, R, -0.1, LIGHT); balustrade(S, s0, s1, 14, -0.15); // the balcony on its brackets
  S.dentils(s0 + 0.3, s1 - 0.3, 12.9, 13.6, R, -0.5, 1.6, LIGHT);
  colonnade(S, s0, s1, R, 3, 0.9); crown(S, 0, s0, 0); crown(S, s1, LS, 0); crown(S, s0, s1, R);
  // --- Randolph Street: the Doric porch between two pavilions ---
  const n0 = 15.7, n1 = 30.6, out = 2.4;
  arches(N, 0, n0, 0, 2); arches(N, n1, LN, 0, 2); arches(N, n0, n1, 0, 2, { doors: true });
  colonnade(N, 0, n0, 0, 4, 1.6); colonnade(N, n1, LN, 0, 4, 1.6); colonnade(N, n0, n1, 0, 3, 1.4); crown(N, 0, LN, 0);
  N.box(n0, n1, 0, 0.3, 0, out + 0.1, SHADE);
  for (const t of [n0 + 0.9, n0 + 5.2, n1 - 5.2, n1 - 0.9]) column(N, t, out - 0.75, 0.3, 5.9, 1.25, false);
  N.box(n0, n1, 5.9, 6.9, 0, out, LIGHT); N.box(n0 - 0.15, n1 + 0.15, 6.9, 7.15, 0, out + 0.25, LIGHT); balustrade(N, n0, n1, 7.15, out);
  // --- the mouldings right round: plinth, the course over the arches, architrave, cornice and cresting ---
  const P = (F, t, n) => F.at(t, n);
  const plan = [P(fE, 0, 0), P(fE, PE, 0), P(fE, PE, SET), P(fE, LE - PE, SET), P(fE, LE - PE, 0), P(fE, LE, 0), P(fN, LN, 0), P(fS, 0, 0), P(fS, s0, 0), P(fS, s0, R), P(fS, s1, R), P(fS, s1, 0)], ALLEY = { skip: [6] };
  band(B, plan, 0.16, 0, 0.9, SHADE, { skip: [6, 5, 9] });
  band(B, plan, 0.3, Y.base - 0.3, Y.base + 0.2, LIGHT, { skip: [5, 6, 9] });
  band(B, plan, 0.34, Y.floor - 0.25, Y.floor + 0.12, LIGHT, ALLEY);
  band(B, plan, 0.18, Y.cap - 0.02, Y.cap + 0.3, LIGHT, ALLEY);
  band(B, plan, 0.4, Y.frieze - 0.12, Y.frieze + 0.06, LIGHT, ALLEY);
  band(B, plan, 1.25, Y.bed, Y.corona, LIGHT, ALLEY);
  band(B, plan, 1.43, Y.corona, Y.top, SHADE, ALLEY); // (the cresting's own block; its palmettes are painted on the face)
  const o = 1.45, k = (F, W, t0, t1, n, a, z) => { const c = Math.round((t1 - t0) / BAY) || 1, p = (t1 - t0 + a + z) / c; for (let i = 0; i < c; i++) { const x = t0 - a + i * p; W.skin('crest', (t, y) => [((t - x) / p) * BAY, y], [[x, Y.corona], [x + p, Y.corona], [x + p, Y.top], [x, Y.top]], [], null, n + o); } };
  k(fE, E, 0, PE, 0, o, o); k(fE, E, LE - PE, LE, 0, o, o); k(fE, E, PE, LE - PE, SET, -o, -o);
  k(fS, S, 0, s0, 0, 0, o); k(fS, S, s1, LS, 0, o, o); k(fS, S, s0, s1, R, -o, -o); k(fN, N, 0, LN, 0, o, 0);
  // --- banners between the arches on Michigan ---
  [[PE / 2, 0], [PE + gw, SET], [PE + 2 * gw, SET], [PE + 3 * gw, SET], [PE + 4 * gw, SET], [LE - PE / 2, 0]].forEach(([t, n], i) => {
    E.skin(i % 2 ? 'banner2' : 'banner', (x, y) => [x - t + 0.65, y - 7.9], rectPts(t, 1.3, 7.9, 11.75), [], n + 0.35, n + 0.42, '#444', { cast: false });
    for (const y of [7.8, 11.75]) E.box(t - 0.72, t + 0.72, y, y + 0.1, n + 0.32, n + 0.45, BRONZE, { cast: false });
    for (const y of [7.8, 11.75]) E.box(t - 0.05, t + 0.05, y, y + 0.1, n, n + 0.4, BRONZE, { cast: false });
  });
  ctx.dynamic?.push(dress.build());
  return { top: Y.top, solid: Y.frieze };
}

export const CULTURAL = [[ID, { id: ID, wall: STONE, fam: 'stone', H: Y.corona, noShops: true, build: culturalCenter }]];
