// opera-house.js — the Civic Opera House (20 N Wacker; Graham, Anderson, Probst & White, 1929), after photos and a postcard of
// its year. On Wacker the covered walk runs the length of the block behind octagonal columns with plain scrolled capitals; at each
// end stands a portal, two tall columns between plain piers hung with red banners, under a round-headed pediment where two
// robed figures lean on a great cartouche over the masks of comedy and tragedy (the opera's to the south, the theatre's to the
// north). Under the ceiling: bronze lanterns, and a wall of bronze and glass, the offices' windows and in the middle
// their doors (no shops: the user's choice, and little carving). Above: narrow window bays between plain piers. The side streets have tall hooded
// doorways, lanterns and (Madison) the bronze blade sign; the river side is a great blank wall under tall ribs and a
// round-topped centre bay. The openings, columns and carving near the street are shapes, the rest is painted (facade-kit.js).
// Walls smooth; signs say only OPERA, THEATRE and the address.
import * as THREE from 'three';
import { Dress, carved, fill, moulding, rectPts, sashes } from './facade-kit.js';
import { LAMP, front, hash, pack } from './loop-kit.js';

const STONE = '#e3d8c1', LIGHT = '#f0e7d3', DARK = '#b9ab8e', DEEP = '#8f8269', ROOF = '#b5ab96', TILE = '#8a7d68';
const BRONZE = '#8c6f42', BRONZE_DK = '#4d3d28', GILT = '#c9a35a', WOOD = '#9a5a34', PANEL = '#6e4a3c', RED = '#b3232f', BLACK = '#1b1d22', CREAM = '#f4ecd8', FRAME = '#59636c';
const Y = { ceil: 12, ent: 14.2, cor: 14.95, belt: 15, shaft: 21.4 }, FL4 = 15.6, BAY = 5.2; // (four floors to a painted panel)
const WALL = -5, PORTAL = 15.2, PIER = 3.25, OPEN = PORTAL - 2 * PIER; // the wall behind the walk; a portal, its piers, its opening

// --- the paint -------------------------------------------------------------------------------------------------------------
const REGION = pack(2048, 1024, {
  bayA: [BAY, FL4, 22], bayB: [BAY, FL4, 22], bayC: [BAY, FL4, 22], crown: [BAY, FL4, 22], fly: [BAY, 24, 18], beltA: [BAY, 6.4, 36], beltB: [BAY, 6.4, 36], ent: [BAY, 2.2, 44], pier: [PIER, 14.2, 34],
  frieze: [OPEN, 2.2, 46], tymp: [16, 4.6, 32], grand: [9, 12, 38], bron: [4.2, 7.6, 40], lobby: [4.2, 4.3, 46], office: [4.2, 4.3, 40], banner: [1.6, 4.9, 54], opera: [5.2, 1.7, 50], theatre: [5.2, 1.7, 50],
  blade: [4.4, 2.1, 50], address: [3.8, 0.8, 54], figure: [5.6, 3.3, 56], comedy: [1.1, 1.5, 70], tragedy: [1.1, 1.5, 70], cap: [1.3, 1.5, 60], sdoor: [2.7, 8, 34],
});
/** A plain sunk panel over x0 … x1, y0 … y1. */
const sunk = (g, x0, x1, y0, y1) => { fill(g, DARK, x0, y0, x1 - x0, y1 - y0); fill(g, STONE, x0 + 0.08, y0, x1 - x0 - 0.08, y1 - y0 - 0.08); };
/** Capitals h m tall, centred on (x, y), the right way up. */
function text(g, s, x, y, h, color, gap = '0.08em') { g.save(); g.translate(x, y); g.scale(h / 72, -h / 72); g.font = '700 100px Futura, "Century Gothic", "Avenir Next", sans-serif'; g.letterSpacing = gap; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color; g.fillText(s, 0, 4); g.restore(); }
/** Four floors of a bay: two windows a floor in a sunk strip, ribbed panels between the floors, plain stone either side. */
const bay = (seed) => (g, emit) => {
  if (!emit) { fill(g, STONE, -1, -1, 8, 18); fill(g, DEEP, 0.78, -1, 3.64, 18); fill(g, STONE, 0.9, -1, 3.4, 18); fill(g, LIGHT, 2.44, -1, 0.32, 18); }
  for (let j = 0; j < 4; j++) for (let i = 0; i < 2; i++) {
    const x = i ? 2.82 : 1.0, y = j * 3.9 + 1.5, r = hash(i + 3 * j, seed, 4);
    sashes(g, emit, { x, y, w: 1.38, h: 2.3, rows: 2, frame: FRAME, bar: 0.1, f: r < 0.4 ? 0.8 : r < 0.6 ? 0.35 : 0.06, blind: r > 0.7 ? 0.45 : 0 });
    if (!emit) { sunk(g, x + 0.08, x + 1.3, y - 1.3, y - 0.3); fill(g, LIGHT, x - 0.06, y - 0.14, 1.5, 0.14); }
  }
};
function sign(word, w, h, size) {
  return (g, emit) => {
    const rim = emit ? '#4a3816' : GILT;
    fill(g, rim, -1, -1, w + 2, h + 2); fill(g, emit ? '#0a0a0c' : BRONZE_DK, 0.12, 0.12, w - 0.24, h - 0.24); fill(g, emit ? '#08080a' : BLACK, 0.18, 0.18, w - 0.36, h - 0.36);
    text(g, word, w / 2, h / 2, size, emit ? '#fff0c8' : CREAM);
  };
}
/** A mask of the stage, its mouth turned up or down. */
const mask = (glad) => (g, emit) => {
  if (emit) return;
  fill(g, LIGHT, -1, -1, 4, 4); const c = 0.55; g.fillStyle = DEEP; g.strokeStyle = DEEP;
  for (let k = -3; k <= 3; k++) { g.lineWidth = 0.05; g.beginPath(); g.moveTo(c + k * 0.14, 1.5); g.lineTo(c + k * 0.12, 1.22); g.stroke(); }
  for (const s of [-1, 1]) { g.save(); g.translate(c + s * 0.23, 0.88); g.rotate(s * (glad ? -0.25 : 0.35)); g.beginPath(); g.ellipse(0, 0, 0.13, 0.075, 0, 0, Math.PI * 2); g.fill(); g.restore(); g.lineWidth = 0.06; g.beginPath(); g.moveTo(c + s * 0.1, 1.04 + (glad ? 0.0 : 0.08)); g.lineTo(c + s * 0.4, 1.04 + (glad ? 0.05 : -0.06)); g.stroke(); }
  g.beginPath(); g.moveTo(c, 0.95); g.lineTo(c + 0.1, 0.62); g.lineTo(c - 0.1, 0.62); g.closePath(); g.fillStyle = DARK; g.fill(); g.fillStyle = '#4e4638';
  g.beginPath(); if (glad) { g.moveTo(c - 0.3, 0.52); g.quadraticCurveTo(c, 0.36, c + 0.3, 0.52); g.quadraticCurveTo(c, -0.02, c - 0.3, 0.52); } else { g.moveTo(c - 0.27, 0.18); g.quadraticCurveTo(c, 0.8, c + 0.27, 0.18); g.quadraticCurveTo(c, 0.36, c - 0.27, 0.18); } g.fill();
};
/** The floor over the walk: a pair of windows in plain stone between two string courses. */
const storey = (seed) => (g, emit) => {
  if (!emit) { fill(g, STONE, -1, -1, 8, 9); moulding(g, -1, 7, 1.45, 1.7, LIGHT); moulding(g, -1, 7, 4.7, 4.95, LIGHT); }
  for (const i of [0, 1]) sashes(g, emit, { x: BAY / 2 + (i ? 0.41 : -1.71), y: 2, w: 1.3, h: 2.3, rows: 2, frame: FRAME, bar: 0.1, f: hash(i, seed, 3) < 0.5 ? 0.75 : 0.1, blind: hash(i, seed, 5) < 0.4 ? 0.4 : 0 });
};
const PAINT = {
  bayA: bay(1), bayB: bay(2), bayC: bay(5),
  crown(g, emit) { // the top floors of the wings: tall dark slots between ribs, a pointed head to each
    if (!emit) { fill(g, STONE, -1, -1, 8, 18); }
    for (const x of [0.95, 2.85]) { fill(g, emit ? '#2c2112' : '#3b4350', x, 2.1, 1.4, 10); for (let k = 0; k < 3; k++) { sashes(g, emit, { x, y: 2.3 + k * 3.3, w: 1.4, h: 2.5, rows: 2, frame: FRAME, f: hash(x, k, 2) < 0.5 ? 0.6 : 0.1 }); if (!emit) fill(g, BRONZE_DK, x, 4.85 + k * 3.3, 1.4, 0.72); } }
    if (!emit) { fill(g, LIGHT, 2.44, 1.9, 0.32, 11); moulding(g, -1, 7, 14.7, 15.6, LIGHT); }
  },
  fly(g, emit) { // the river side's ribs, a tall narrow slot between each pair
    if (!emit) { fill(g, STONE, -1, -1, 8, 27); for (const x of [0.55, 1.95, 3.35, 4.55]) fill(g, LIGHT, x, 0, 0.2, 24); }
    for (const x of [0.95, 2.35, 3.75]) { fill(g, emit ? '#000' : '#39404b', x - 0.1, 1.4, 0.95, 19); for (let k = 0; k < 6; k++) { fill(g, emit ? (hash(x, k, 9) < 0.35 ? '#c79858' : '#0c0b0a') : '#596879', x, 1.7 + k * 3.2, 0.75, 1.9); if (!emit) fill(g, DARK, x - 0.1, 3.75 + k * 3.2, 0.95, 0.95); } }
    if (!emit) { moulding(g, -1, 7, 22.9, 24, LIGHT); }
  },
  beltA: storey(1), beltB: storey(3),
  ent(g, emit) { if (emit) return; fill(g, STONE, -1, -1, 8, 5); moulding(g, -1, 7, 0, 0.34, LIGHT); carved(g, () => { g.beginPath(); g.arc(BAY / 2, 1.2, 0.36, 0, Math.PI * 2); }, 0.04); }, // (a plain disc over each column)
  pier(g, emit) { // a portal's pier: its foot, a plain tablet at the top
    if (emit) return;
    fill(g, STONE, -1, -1, 6, 17); fill(g, DARK, -1, -1, 6, 1.35); moulding(g, -1, 5, 0.35, 0.6, LIGHT);
    carved(g, () => { g.beginPath(); g.rect(PIER / 2 - 0.85, 11.2, 1.7, 2.1); }, 0.05);
  },
  frieze(g, emit) { if (emit) return; fill(g, STONE, -1, -1, 12, 5); moulding(g, -1, 11, 0, 0.3, LIGHT); },
  tymp(g, emit) { if (!emit) fill(g, DARK, -1, -1, 18, 7); },
  grand(g, emit) { // a portal's own wall: three pairs of wooden doors under gilded crests, tall dark red panels, lattice windows
    const w = 9, G = emit ? '#000' : GILT;
    fill(g, emit ? '#0c0705' : PANEL, -1, -1, 12, 14); if (!emit) { const q = g.createLinearGradient(0, 4, 0, 12); q.addColorStop(0, 'rgba(20,10,8,0)'); q.addColorStop(1, 'rgba(20,10,8,0.5)'); fill(g, q, 0, 4, w, 8); }
    for (let k = 0; k < 4; k++) { const c = 1.35 + k * 2.1; if (k === 0 || k === 3) sashes(g, emit, { x: c - 0.75, y: 0.3, w: 1.5, h: 2.7, cols: 1, rows: 1, frame: BRONZE, f: 0.7 }); sashes(g, emit, { x: c - 0.6, y: 8.4, w: 1.2, h: 2.7, cols: 2, rows: 2, frame: BRONZE, bar: 0.08, f: 0.45 }); }
    for (let k = 0; k < 3; k++) {
      const c = 2.4 + k * 2.1; fill(g, emit ? '#000' : BRONZE_DK, c - 0.98, 0, 1.96, 3.1);
      for (const s of [-1, 1]) { fill(g, emit ? '#1c0c05' : WOOD, c + (s < 0 ? -0.88 : 0.03), 0.06, 0.85, 2.75); fill(g, emit ? '#ffcf86' : '#3c4350', c + (s < 0 ? -0.72 : 0.19), 0.55, 0.53, 1.95); fill(g, emit ? '#000' : WOOD, c + (s < 0 ? -0.72 : 0.19), 1.45, 0.53, 0.07); fill(g, G, c + s * 0.1 - 0.035, 0.95, 0.07, 0.7); fill(g, G, c + (s < 0 ? -0.88 : 0.03), 0.06, 0.85, 0.2); }
      fill(g, G, c - 0.98, 3.0, 1.96, 0.62); fill(g, emit ? '#6b4a1c' : BRONZE_DK, c - 0.72, 3.14, 1.44, 0.32);
      if (!emit) carved(g, () => { g.beginPath(); g.moveTo(c - 0.98, 3.64); g.lineTo(c, 4.15); g.lineTo(c + 0.98, 3.64); g.closePath(); }, 0.05, GILT);
    }
    for (let k = 0; k <= 4; k++) { const x = 0.3 + k * 2.1; fill(g, G, x - 0.07, 0, 0.14, 12); if (!emit) fill(g, '#efd08a', x - 0.07, 0, 0.04, 12); } fill(g, G, 0, 7.7, w, 0.16); fill(g, G, 0, 11.5, w, 0.5);
  },
  bron(g, emit) { // the bronze wall over the offices' windows: panels, then tall windows between ribs
    fill(g, emit ? '#000' : BRONZE, -1, -1, 7, 10);
    for (let i = 0; i < 3; i++) { const x = 0.2 + i * 1.3; if (!emit) { fill(g, BRONZE_DK, x, 0.35, 1.2, 1.0); fill(g, PANEL, x + 0.1, 0.45, 1.0, 0.8); }
      sashes(g, emit, { x, y: 1.6, w: 1.2, h: 2.5, rows: 2, frame: BRONZE_DK, bar: 0.08, f: 0.65 }); sashes(g, emit, { x, y: 4.9, w: 1.2, h: 2.4, rows: 2, frame: BRONZE_DK, bar: 0.08, f: i === 1 ? 0.5 : 0.25 }); }
    for (const x of [0.02, 1.4, 2.7, 4.06]) fill(g, emit ? '#000' : GILT, x, 0, 0.1, 7.6); fill(g, emit ? '#000' : GILT, -1, 0, 7, 0.2);
  },
  lobby(g, emit) { // the offices' doors
    fill(g, emit ? '#000' : BRONZE, -1, -1, 7, 7); sashes(g, emit, { x: 0.3, y: 3.0, w: 3.6, h: 1.1, cols: 6, rows: 1, frame: BRONZE_DK, f: 0.9 });
    for (let k = 0; k < 4; k++) { sashes(g, emit, { x: 0.3 + k * 0.9, y: 0.12, w: 0.88, h: 2.65, rows: 1, frame: BRONZE_DK, bar: 0.12, f: 1 }); fill(g, emit ? '#000' : GILT, 0.3 + k * 0.9 + (k % 2 ? 0.16 : 0.66), 0.95, 0.06, 0.7); }
  },
  office(g, emit) { // a street-floor window of the offices: three tall lights over a bronze sill, a transom
    fill(g, emit ? '#000' : BRONZE, -1, -1, 7, 7); for (let k = 0; k < 3; k++) { sashes(g, emit, { x: 0.2 + k * 1.3, y: 0.75, w: 1.2, h: 2.3, rows: 1, frame: BRONZE_DK, bar: 0.08, f: k === 1 ? 0.7 : 0.55 }); sashes(g, emit, { x: 0.2 + k * 1.3, y: 3.15, w: 1.2, h: 0.95, rows: 1, frame: BRONZE_DK, bar: 0.08, f: 0.6 }); }
  },
  banner(g, emit) { // red, the two masks on it
    const k = (c) => (emit ? `#${new THREE.Color(c).multiplyScalar(0.3).getHexString()}` : c); fill(g, k(RED), -1, -1, 4, 7); fill(g, k('#8f1722'), -1, 0, 4, 0.22); fill(g, k('#8f1722'), -1, 4.68, 4, 0.22);
    for (const [x, y, glad, a] of [[0.98, 2.85, 1, -0.16], [0.6, 1.75, 0, 0.16]]) {
      g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = k(CREAM); g.beginPath(); g.moveTo(-0.46, 0.52); g.quadraticCurveTo(0, 0.7, 0.46, 0.52); g.quadraticCurveTo(0.56, -0.35, 0, -0.68); g.quadraticCurveTo(-0.56, -0.35, -0.46, 0.52); g.fill();
      g.fillStyle = k(RED); for (const s of [-1, 1]) { g.beginPath(); g.ellipse(s * 0.2, 0.16, 0.12, 0.065, s * (glad ? -0.3 : 0.4), 0, Math.PI * 2); g.fill(); } g.beginPath(); if (glad) { g.moveTo(-0.27, -0.12); g.quadraticCurveTo(0, -0.26, 0.27, -0.12); g.quadraticCurveTo(0, -0.62, -0.27, -0.12); } else { g.moveTo(-0.2, -0.4); g.quadraticCurveTo(0, 0.08, 0.2, -0.4); g.quadraticCurveTo(0, -0.22, -0.2, -0.4); } g.fill(); g.restore();
    }
    fill(g, k(CREAM), 0.3, 0.62, 1.0, 0.05); fill(g, k(CREAM), 0.3, 4.05, 1.0, 0.05);
  },
  opera: sign('OPERA', 5.2, 1.7, 0.82), theatre: sign('THEATRE', 5.2, 1.7, 0.6), blade: sign('OPERA', 4.4, 2.1, 0.72), address: sign('20 N WACKER', 3.8, 0.8, 0.27),
  figure(g, emit) { // a robed figure: far to near, each part with its shadow
    if (emit) return;
    fill(g, STONE, -1, -1, 8, 6); const S = (P, k = LIGHT) => carved(g, () => { const Q = smooth(P, 5); g.beginPath(); Q.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q))); g.closePath(); }, 0.06, k);
    const folds = (L) => { g.strokeStyle = 'rgba(96,82,58,0.75)'; g.lineWidth = 0.045; for (const [a, b, c] of L) { g.beginPath(); g.moveTo(...a); g.quadraticCurveTo(...b, ...c); g.stroke(); } };
    S([[1.5, 0.05], [1.7, 0.9], [2.5, 0.9], [3.4, 0.75], [4.4, 0.35], [4.2, 0.05]], STONE); // the robe under them
    S([[1.55, 0.75], [2.3, 1.6], [3.05, 1.84], [3.36, 1.62], [3.2, 1.3], [2.5, 0.95], [2.0, 0.4]]); S([[3.02, 1.66], [3.4, 1.6], [3.5, 1.05], [3.78, 0.4], [4.1, 0.12], [3.5, 0.06], [3.3, 0.6], [3.08, 1.1]]); // the raised knee
    S([[1.3, 0.62], [2.4, 0.82], [3.5, 0.6], [4.5, 0.44], [5.1, 0.42], [5.36, 0.2], [5.0, 0.06], [3.6, 0.08], [2.2, 0.06], [1.35, 0.1]]); // the leg stretched out
    S([[0.62, 2.12], [1.0, 2.3], [1.45, 2.14], [1.75, 1.4], [2.0, 0.7], [1.7, 0.2], [0.95, 0.2], [0.8, 0.9], [0.62, 1.5]]); // the body in its robe
    folds([[[0.8, 1.85], [1.2, 1.35], [1.65, 1.4]], [[1.0, 0.95], [1.4, 0.75], [1.9, 0.8]], [[1.8, 0.45], [2.6, 0.42], [3.4, 0.28]]]);
    S([[1.3, 2.18], [1.62, 2.12], [2.1, 1.72], [2.7, 1.74], [3.0, 1.9], [3.04, 1.72], [2.6, 1.54], [2.05, 1.46], [1.55, 1.75]]); S([[0.52, 2.12], [0.78, 2.1], [0.62, 1.5], [0.42, 0.95], [0.6, 0.6], [0.3, 0.5], [0.12, 0.85], [0.26, 1.55]]); // the arms
    S([[0.84, 2.45], [1.12, 2.45], [1.16, 2.2], [0.8, 2.2]]); fill(g, DARK, 0.6, 2.5, 0.75, 0.75);
  },
  comedy: mask(true), tragedy: mask(false),
  cap(g, emit) { if (emit) return; fill(g, STONE, -1, -1, 4, 4); for (let k = 0; k < 3; k++) fill(g, DARK, 0.3 + k * 0.28, 0.12, 0.13, 1.1); },
  sdoor(g, emit) { // a side doorway: bronze doors, a tall lattice over them
    sashes(g, emit, { w: 2.7, h: 8, cols: 2, rows: 4, frame: BRONZE, bar: 0.13, f: 0.6 }); fill(g, emit ? '#000' : BRONZE, 0, 2.6, 2.7, 0.6);
    for (let k = 0; k < 2; k++) { fill(g, emit ? '#000' : BRONZE, 0.1 + k * 1.27, 0, 1.23, 2.6); fill(g, emit ? '#ffd28c' : '#414a56', 0.3 + k * 1.27, 0.5, 0.83, 1.9); } fill(g, emit ? '#000' : GILT, 1.16, 1.0, 0.06, 0.7); fill(g, emit ? '#000' : GILT, 1.48, 1.0, 0.06, 0.7);
  },
};

/** A figure's outline (u out from the cartouche, v up): the arm on the mask, the head, the back, the raised knee, the leg stretched out. */
const FIGURE = [[0.12, 0], [0.06, 0.8], [0.24, 1.6], [0.46, 2.16], [0.74, 2.38], [0.64, 2.7], [0.72, 3.04], [0.98, 3.16], [1.26, 3.0], [1.3, 2.7], [1.2, 2.42], [1.56, 2.24], [1.9, 1.92], [2.35, 1.74], [2.8, 1.84], [3.14, 1.86], [3.4, 1.62], [3.52, 1.1], [3.72, 0.66], [4.3, 0.54], [4.9, 0.36], [5.24, 0.44], [5.4, 0.2], [5.3, 0]];
/** A closed curve through points, three steps to each. */
const smooth = (P, k = 3) => P.flatMap((b, i) => { const [a, c, d] = [P.at(i - 1), P[(i + 1) % P.length], P[(i + 2) % P.length]]; return Array.from({ length: k }, (_, j) => { const t = j / k; return [0, 1].map((q) => Math.max(q ? 0 : -9, 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t ** 3))); }); });

// --- the shapes ------------------------------------------------------------------------------------------------------------
// (lean, for the cameras: the chase is ~10 m off, the helicopter looks down from over the roofs. Nothing under ~0.2 m deep
// is a shape, nothing is drawn where a wall or the ceiling hides it)
const eight = (r0, r1, h, half) => new THREE.CylinderGeometry(r1, r0, h, half ? 4 : 8, 1, true, half ? -Math.PI / 2 : Math.PI / 8, half ? Math.PI : Math.PI * 2).translate(0, h / 2, 0);
const SHAFT = eight(1, 0.96, 1), FOOT = eight(1.26, 0.99, 0.75), NECK = eight(1.02, 1.12, 0.16), HALF = eight(1, 0.96, 1, true), HALF_FOOT = eight(1.26, 0.99, 0.75, true);
const VOLUTE = new THREE.CylinderGeometry(1, 1, 1, 6).rotateX(Math.PI / 2), HEAD = new THREE.DodecahedronGeometry(1);
const GLASS6 = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true), LID = new THREE.ConeGeometry(1, 1, 6, 1, true).translate(0, 0.5, 0), PAN = LID.clone().rotateX(Math.PI);
const o = { cast: false };
const CAGE = (() => { // a lantern's six upright bars, a face each
  const P = []; for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2, at = (d) => [Math.sin(a + d) * 1.06, Math.cos(a + d) * 1.06], u = at(-0.13), w = at(0.13); P.push(u[0], 0, u[1], w[0], 0, w[1], w[0], 1, w[1], u[0], 0, u[1], w[0], 1, w[1], u[0], 1, u[1]); }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
})();
/** An upright strip standing d out of a wall: its face and two sides (its ends are never seen). */
const rib = (W, a, z, y0, y1, d, color, n = 0) => W.slab(rectPts((a + z) / 2, z - a, y0, y1), [], n, d, color, { ends: false });

/** An octagonal column at t, its middle n out, r its radius: foot, banded neck, scrolled capital. `half`: one against the wall, plainer. */
function column(W, t, n, y1, r, half = false) {
  const cy = y1 - 1.85, w = r * 0.93;
  W.geo(half ? HALF_FOOT : FOOT, t, 0, n, LIGHT, undefined, [r, 1, r]); W.geo(half ? HALF : SHAFT, t, 0.6, n, STONE, undefined, [r, cy - 0.6, r]);
  W.box(t - w, t + w, cy, y1 - 0.2, half ? n : n - w, n + w, STONE); W.panel('cap', t - w, t + w, cy + 0.06, y1 - 0.3, n + w + 0.03);
  W.box(t - w - 0.2, t + w + 0.2, y1 - 0.24, y1, half ? n : n - w - 0.14, n + w + 0.14, LIGHT, { cast: false, bottom: true });
  if (half) return;
  W.geo(NECK, t, cy - 0.08, n, LIGHT, o, [r, 1, r]); for (const s of [-1, 1]) W.geo(VOLUTE, t + s * (w + 0.06), y1 - 0.52, n, LIGHT, o, [0.27, 0.27, 2 * w + 0.22]);
}
/** A robed figure lying back against the cartouche, on the side s of t = c, its seat at y: a relief cut to its outline, the head in the round. */
function figure(W, c, y, n, s) {
  const X = (u) => c + s * (1.35 + u * 0.9), V = (v) => y + v * 0.93;
  W.skin('figure', (t, v) => [(s * (t - c) - 1.35) / 0.9, (v - y) / 0.93], smooth(FIGURE, 2).map(([u, v]) => [X(u), V(v)]), [], n - 0.7, n + 0.35, LIGHT);
  W.geo(HEAD, X(0.95), V(2.78), n + 0.25, LIGHT, o, [0.31, 0.38, 0.33]);
}
/** A lantern of bronze and lit glass hung or stood at (t, y foot, n): r its radius, h its height. */
function lantern(W, t, y, n, r, h) {
  W.geo(GLASS6, t, y + h / 2, n, '#f6e6bd', { cast: false, lit: LAMP }, [r, h, r]); W.geo(LID, t, y + h, n, BRONZE, o, [r * 1.25, r * 0.9, r * 1.25]); W.geo(PAN, t, y, n, BRONZE, o, [r * 1.2, r * 0.7, r * 1.2]);
  W.geo(CAGE, t, y, n, BRONZE, o, [r, h, r]);
}
const arcPts = (c, y, half, rise, d, k = 14) => { // the points of a round head over c ± half, `rise` tall, d further out
  const R = (half * half + rise * rise) / (2 * rise), cy = y + rise - R, a = Math.asin(half / R);
  return Array.from({ length: k + 1 }, (_, i) => { const v = -a + (2 * a * i) / k; return [c + Math.sin(v) * (R + d), cy + Math.cos(v) * (R + d)]; });
};

/** A portal about t = c: piers, columns, doors, sign, pediment. */
function portal(W, c, word, ctx) {
  const h = OPEN / 2, e = PORTAL / 2, P = 14.75, bronze = { cast: false };
  for (const s of [-1, 1]) {
    const m = c + s * (h + PIER / 2), a = m - PIER / 2, z = m + PIER / 2, b = 0.8;
    W.box(a, z, 0, Y.ent, -1.7, 0.2, STONE); W.panel('pier', a, z, 0, Y.ent, 0.24); W.box(a - 0.1, z + 0.1, 0, 0.55, -1.8, 0.4, LIGHT);
    W.panel('banner', m - b, m + b, 4.7, 9.6, 0.52); W.box(m - b, m + b, 4.7, 9.6, 0.44, 0.5, '#8f1722'); // the banner on its gilt rods
    for (const y of [4.45, 9.62]) { W.box(m - b - 0.22, m + b + 0.22, y, y + 0.12, 0.2, 0.54, GILT, bronze); }
    column(W, c + s * (h - 0.8), -0.62, Y.ceil, 0.74);
    const [x0, z0] = W.F.at(a, -1.8), [x1, z1] = W.F.at(z, -1.8), [x2, z2] = W.F.at(z, 0.4), [x3, z3] = W.F.at(a, 0.4); ctx.world.addPolygon([[x0, z0], [x1, z1], [x2, z2], [x3, z3]]);
    const [px, pz] = W.F.at(c + s * (h - 0.8), -0.62); ctx.world.addCircle(px, pz, 0.85);
  }
  W.panel('grand', c - 4.5, c + 4.5, 0, Y.ceil, WALL + 0.3); W.box(c - 4.7, c + 4.7, 0, Y.ceil, WALL - 0.2, WALL + 0.24, BRONZE_DK, o);
  for (const s of [-1, 1]) lantern(W, c + s * 3.05, 5.2, WALL + 0.75, 0.24, 1.3); lantern(W, c, 7.6, -3.1, 0.5, 1.9); W.box(c - 0.04, c + 0.04, 9.6, Y.ceil, -3.14, -3.06, BRONZE, o);
  // the sign between the columns, its fluted crown, its scrolls
  W.panel(word, c - 2.55, c + 2.55, 9.55, 11.25, 0.22); W.box(c - 2.6, c + 2.6, 9.5, 11.3, -0.3, 0.17, GILT, { cast: false, bottom: true });
  // the frieze and the cornice on its brackets
  W.panel('frieze', c - h, c + h, Y.ceil, Y.ent, 0.14); W.box(c - h, c + h, Y.ceil, Y.ent, -1.7, 0.1, STONE, { bottom: true });
  W.box(c - e - 0.45, c + e + 0.45, Y.ent + 0.18, P, WALL - 0.7, 1.35, LIGHT, { bottom: true });
  // the pediment: its round head run back to the wall, the carved field, brackets under the curve
  const half = e + 0.45, rise = 4.1, out = arcPts(c, P, half, rise, 0), inr = arcPts(c, P, half - 1.0, rise - 0.72, 0);
  W.slab([...out, ...inr.slice().reverse()], [], WALL - 0.7, 1.35, LIGHT);
  W.skin('tymp', (t, y) => [t - c + 8, y - P], [[c - half + 1.0, P], [c + half - 1.0, P], ...inr.slice(1, -1).reverse()], [], null, 0.12);
  // the cartouche: a swelling shield in a plain frame, a block over the curve
  const cy = P + 1.75, ell = (a, b, k = 16) => Array.from({ length: k }, (_, i) => [c + Math.cos((i / k) * Math.PI * 2) * a, cy + Math.sin((i / k) * Math.PI * 2) * b]);
  W.slab(ell(1.42, 2.02), [ell(1.02, 1.56)], 0.1, 1.45, LIGHT); W.slab(ell(1.06, 1.6), [], 0.1, 1.12, STONE, { cast: false, edges: false });
  W.box(c - 0.7, c + 0.7, P + rise - 0.25, P + rise + 0.8, -0.8, 1.55, LIGHT);
  for (const s of [-1, 1]) {
    figure(W, c, P + 0.02, 0.62, s);
    const t = c + s * 1.75, y = P + 0.02, oval = Array.from({ length: 10 }, (_, k) => [t + Math.cos((k / 10) * Math.PI * 2) * 0.52, y + 0.72 + Math.sin((k / 10) * Math.PI * 2) * 0.72]);
    W.skin(s < 0 ? 'tragedy' : 'comedy', (x, v) => [x - t + 0.55, v - y + 0.03], oval, [], 0.9, 1.6, LIGHT, o);
    W.geo(VOLUTE, c + s * (half - 0.1), P + 0.42, 0.5, LIGHT, o, [0.4, 0.4, 1.5]); // the scrolls at its feet
  }
}

/** The covered walk on Wacker: W's plane is the columns' front, t from its south end. */
function colonnade(B, W, ctx) {
  const L = W.len, a = PORTAL + 0.2, z = L - PORTAL - 0.2, n = 16, p = (z - a) / n, r = 0.66;
  // the wall behind, the ceiling with its mouldings, the entablature, the parapet along the top
  W.box(0, L, 0, Y.ceil, WALL - 0.95, WALL, STONE); W.box(0, L, Y.ceil, Y.ent, WALL - 0.95, -0.02, STONE, { bottom: true });
  for (const [n0, n1] of [[-1.75, -1.3], [WALL + 0.95, WALL + 1.4]]) { W.box(0, L, Y.ceil - 0.22, Y.ceil, n0, n1, LIGHT, { cast: false, bottom: true }); }
  for (let i = 0; i <= n; i++) { const c = a + i * p; if (i && i < n) W.panel('ent', c - p / 2, c + p / 2, Y.ceil, Y.ent, 0.06); }
  W.panel('ent', a - p / 2, a + p / 2, Y.ceil, Y.ent, 0.06); W.panel('ent', z - p / 2, z + p / 2, Y.ceil, Y.ent, 0.06);
  W.box(a, z, Y.ent + 0.24, Y.cor, WALL - 0.95, 1.0, LIGHT, { bottom: true });
  W.box(a, z, Y.cor, Y.cor + 0.7, 0.2, 0.7, STONE, o); W.box(0, L, Y.ent, Y.cor - 0.1, WALL - 0.95, -0.1, ROOF, o);
  for (let i = 0; i <= n; i++) {
    const t = a + i * p;
    column(W, t, WALL + 0.12, Y.ceil, 0.5, true);
    lantern(W, t, 3.7, WALL + 0.8, 0.2, 1.3);
    if (i && i < n) { column(W, t, -r - 0.02, Y.ceil, r); const [x, y] = W.F.at(t, -r); ctx.world.addCircle(x, y, 0.8); }
    if (i === n) continue;
    const c = t + p / 2, w = p - 1.05, mid = i === 7 || i === 8;
    W.panel('bron', c - w / 2, c + w / 2, 4.3, 11.9, WALL + 0.12);
    if (mid) W.panel('lobby', c - w / 2, c + w / 2, 0, 4.3, WALL + 0.12); else W.panel('office', c - w / 2, c + w / 2, 0, 4.3, WALL + 0.12);
    lantern(W, c, 8.0, -2.9, 0.42, 1.7); W.box(c - 0.04, c + 0.04, 9.8, Y.ceil, -2.94, -2.86, BRONZE, o);
    const [x, y] = W.F.at(c, -2.9); B.geometry(POOL, new THREE.Matrix4().makeScale(2.5, 1, 2.5).setPosition(x, 0.18, y), '#251c0e', { pool: true });
  }
  // the offices' canopy, across the walk to the columns
  const c = L / 2, w = 2.0; W.box(c - w, c + w, 5.3, 5.62, WALL + 0.2, -1.3, BRONZE, { bottom: true }); W.box(c - w - 0.12, c + w + 0.12, 5.6, 5.75, WALL + 0.2, -1.2, GILT);
  const Q = [[c - w - 0.2, 1], [c + w + 0.2, -1]].map(([t, s]) => { const near = W.F.at(t, WALL + 0.55), far = W.F.at(t, -1.35), inn = W.F.at(t + s * 2, -3); return s > 0 ? [near, far, inn] : [far, near, inn]; });
  for (const [u, v, inn] of Q) { const S = front(B, W.dress, u, v, inn); S.box(0.1, S.len - 0.1, 5.7, 6.5, -0.12, 0, GILT); S.panel('address', 0.1, S.len - 0.1, 5.7, 6.5, 0.04); } // (one each way along the walk)
  portal(W, PORTAL / 2 + 0.2, 'opera', ctx); portal(W, L - PORTAL / 2 - 0.2, 'theatre', ctx);
}
const POOL = new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2);

/** The window bays of a wall from y0 to y1, plain ribs between them standing out; `crown`: its last panel is the wings' top floors. */
function clad(W, y0, y1, { t0 = 0, t1 = W.len, crown = false, seed = 1, ribs = true } = {}) {
  const n = Math.max(1, Math.round((t1 - t0) / BAY)), p = (t1 - t0) / n, m = Math.max(1, Math.round((y1 - y0) / FL4)), h = (y1 - y0) / m;
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) W.panel(crown && j === m - 1 ? 'crown' : 'bay' + 'ABC'[Math.floor(hash(i, j, seed) * 3)], t0 + i * p, t0 + (i + 1) * p, y0 + j * h, y0 + (j + 1) * h, 0.12);
  if (ribs) for (let i = 0; i <= n; i++) { const t = t0 + i * p, a = Math.max(t0, t - 0.62), z = Math.min(t1, t + 0.62); rib(W, a, z, y0, y1 + (crown ? 1.1 : 0), 0.42, STONE); }
}
/** The storey over the base, painted: too high and too shallow to be worth cutting its windows in. */
function belt(W, t0, t1) {
  const n = Math.max(1, Math.round((t1 - t0) / BAY)), p = (t1 - t0) / n;
  for (let i = 0; i < n; i++) W.panel(hash(i, 1, 7) < 0.5 ? 'beltA' : 'beltB', t0 + i * p, t0 + (i + 1) * p, Y.belt, Y.shaft, 0.15);
  W.box(t0, t1, Y.belt - 0.35, Y.belt + 0.05, 0, 0.55, LIGHT); W.box(t0, t1, Y.shaft - 0.12, Y.shaft + 0.14, 0, 0.6, LIGHT);
}
/** A side street's base: tall doorways under bracketed hoods (`doors`: their t), a lantern on an arm by each; `plain` (the river ends): the doorway alone. */
function sideBase(W, doors, plain) {
  W.box(0, W.len, 0, 0.9, 0, 0.32, LIGHT);
  for (const c of doors) {
    W.panel('sdoor', c - 1.35, c + 1.35, 0.05, 8, 0.1);
    W.slab([[c - 1.95, 0], [c - 1.35, 0], [c - 1.35, 8], [c + 1.35, 8], [c + 1.35, 0], [c + 1.95, 0], [c + 1.95, 8.6], [c - 1.95, 8.6]], [], 0, 0.5, STONE);
    if (plain) continue;
    for (const s of [-1, 1]) { W.slab([[c + s * 1.72 - 0.2, 8.1], [c + s * 1.72 + 0.2, 8.1], [c + s * 1.72 + 0.2, 9.35], [c + s * 1.72 - 0.2, 9.35]], [], 0.3, 0.95, LIGHT, o); }
    W.slab([[c - 2.25, 9.3], [c + 2.25, 9.3], [c + 2.25, 9.6], [c, 10.55], [c - 2.25, 9.6]], [], 0, 1.15, LIGHT);
  }
  if (!plain) doors.forEach((c, i) => { const t = c + (i % 2 ? 1 : -1) * 2.75; if (t < 0.6 || t > W.len - 0.6) return; W.box(t - 0.07, t + 0.07, 5.6, 5.74, 0, 1.3, BRONZE_DK, o); lantern(W, t, 4.85, 1.5, 0.3, 1.5); });
}
/** The bronze blade sign off a side wall at t: a lettered face each way, a scrolled bracket under it, chains to the wall. */
function blade(B, W, t, y, ctx) {
  const n0 = 0.9, n1 = 5.3, w = 0.35;
  W.box(t - w, t + w, y, y + 2.1, n0, n1, GILT, { bottom: true }); W.box(t - w - 0.1, t + w + 0.1, y + 2.1, y + 2.3, n0 - 0.2, n1 + 0.15, BRONZE); W.box(t - w - 0.1, t + w + 0.1, y - 0.3, y, n0 - 0.4, n1 + 0.15, BRONZE, { bottom: true }); W.box(t - w, t + w, y - 1.7, y + 2.3, 0, n0, BRONZE);
  for (let k = 0; k < 2; k++) W.box(t - 0.2, t + 0.2, y - 1.3 + k * 0.5, y - 0.3, n0 + k * 0.55, n0 + (k + 1) * 0.55, BRONZE, o); // (the bracket, in two steps)
  for (const [s, turn] of [[-1, 1], [1, -1]]) {
    const near = W.F.at(t + s * w, n0), far = W.F.at(t + s * w, n1), inn = W.F.at(t, 3), S = front(B, W.dress, s < 0 ? near : far, s < 0 ? far : near, inn); if (turn) S.panel('blade', 0, S.len, y, y + 2.1, 0.05);
    const A = W.F.at(t + s * 0.2, n1 - 0.6), C = W.F.at(t + s * 1.6, 0.1); B.beam(A[0], y + 2.3, A[1], C[0], y + 5.6, C[1], 0.12, BRONZE, o);
  }
  const P = [W.F.at(t - 0.5, 0), W.F.at(t + 0.5, n1 + 0.2)]; ctx.overheads?.push({ minX: Math.min(P[0][0], P[1][0]), maxX: Math.max(P[0][0], P[1][0]), minY: y - 1.7, maxY: y + 2.3, minZ: Math.min(P[0][1], P[1][1]), maxZ: Math.max(P[0][1], P[1][1]) });
}

/** The river side: blank stone up to `y`, then ribs and slots to the top, a round-topped bay standing out in the middle. */
function riverSide(B, dress, S, C, N, inn, top) { // (the wall bends at C; the viewer on the river has N on the left)
  const y = 27, H = top - 0.6;
  for (const [p, q] of [[N, C], [C, S]]) {
    const W = front(B, dress, p, q, inn), n = Math.round(W.len / BAY), d = W.len / n;
    W.box(0, W.len, 0, 1.6, 0, 0.4, LIGHT); W.box(0, W.len, y - 0.7, y, 0, 0.7, LIGHT, { bottom: true });
    for (let i = 0; i < n; i++) W.panel('fly', i * d, (i + 1) * d, y, H, 0.15);
    for (let i = 0; i <= n; i++) { const t = Math.min(W.len - 0.45, Math.max(0.45, i * d)); rib(W, t - 0.45, t + 0.45, y, H, 0.6, STONE); }
  }
  const dir = [S[0] - N[0], S[1] - N[1]], l = Math.hypot(...dir), u = [dir[0] / l, dir[1] / l], W = front(B, dress, [C[0] - u[0] * 5, C[1] - u[1] * 5], [C[0] + u[0] * 5, C[1] + u[1] * 5], inn), c = 5, y0 = y - 3.5; // the centre bay
  W.slab([[c - 4.6, y0], [c + 4.6, y0], [c + 4.6, H], ...arcPts(c, H, 4.6, 3.2, 0, 8).reverse().slice(1, -1), [c - 4.6, H]], [], -6, 1.5, STONE); W.box(c - 4.9, c + 4.9, y0 - 0.7, y0, 0, 1.9, LIGHT, { bottom: true });
  for (const [a, b] of [[c - 4.0, c], [c, c + 4.0]]) W.panel('fly', a, b, y0 + 0.4, H - 1.2, 1.58); for (const t of [-4.2, 0, 4.2]) rib(W, c + t - 0.4, c + t + 0.4, y0, H - 0.4, 2.0, LIGHT, 1.5);
}

/** The landmark `lm` (landmarks.js), its masses and the strip over the walk as the bake's `parts` give them. */
export function operaHouse(ctx, lm) {
  const { B, occluders, overheads } = ctx, parts = lm.parts ?? [], solid = parts.filter((p) => p.H > 0), strip = parts.find((p) => !(p.H > 0) && p.m > 0);
  const plain = { style: 0, color: '#6c7890' }, dress = new Dress({ name: 'opera-dress', W: 2048, H: 1024, regions: REGION, paint: PAINT, glow: 0.5, bg: STONE });
  const box = (r, y0, y1) => { const xs = r.map((q) => q[0]), zs = r.map((q) => q[1]); return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: y0, maxY: y1, minZ: Math.min(...zs), maxZ: Math.max(...zs) }; };
  if (solid.length !== 4 || !strip) { // (a bake without the parts: the plain block)
    for (const r of lm.outlines) { B.building({ outer: r, holes: [] }, 0, 85, STONE, { ...plain, style: 1 }, ROOF); occluders.push({ ...box(r, 0, 85), rings: lm.outlines }); }
    return;
  }
  const mid = (r) => r.reduce((m, p) => [m[0] + p[0] / r.length, m[1] + p[1] / r.length], [0, 0]), wall = (p, q, inn) => { const W = front(B, dress, p, q, inn); W.dress = dress; return W; };
  const tower = solid.reduce((a, p) => (p.H > a.H ? p : a)), seat = solid.reduce((a, p) => (p.H < a.H ? p : a)), wings = solid.filter((p) => p !== tower && p !== seat), WING = wings[0].H, SEAT = seat.H;
  const all = mid(lm.outlines[0]), body = (r, y0, y1, c = ROOF) => B.building({ outer: r, holes: [] }, y0, y1, STONE, plain, c);
  for (const p of solid) occluders.push(box(p.o, 0, p.H));
  // --- the masses: the wings, the seat, the tower stepping back to its hipped roof ---
  for (const p of [...wings, seat]) body(p.o, 0, p.H);
  const roofH = tower.roof?.h ?? 12, eaves = tower.H - roofH, cut = eaves * 0.88, tm = mid(tower.o), shrink = (k) => { const b = box(tower.o, 0, 0); return [[b.minX + k + 0.6, b.minZ + k], [b.maxX - k - 0.6, b.minZ + k], [b.maxX - k - 0.6, b.maxZ - k], [b.minX + k + 0.6, b.maxZ - k]]; };
  body(tower.o, 0, cut); for (const [a, b, k] of [[cut, eaves - 5, 2.8], [eaves - 5, eaves, 4.6]]) B.building({ outer: shrink(k), holes: [] }, a, b, STONE, { ...plain, style: 1 }, ROOF); B.roof(shrink(4.6), eaves, roofH, TILE);

  // --- the outer walls, from the outline's corners: north on Washington, south on Madison, east over the walk, west on the river ---
  const V = lm.outlines[0], pick = (f) => V.reduce((a, p) => (f(p) > f(a) ? p : a)), NE = wings.flatMap((p) => p.o).reduce((a, p) => (p[0] - p[1] > a[0] - a[1] ? p : a)), SE = wings.flatMap((p) => p.o).reduce((a, p) => (p[0] + p[1] > a[0] + a[1] ? p : a));
  const NW = pick((p) => -p[0] - p[1] * 1.2), SW = pick((p) => p[1] - p[0]), W0 = seat.o.filter((p) => p[0] < -950).sort((a, b) => a[1] - b[1]); // (the seat's river corners, from the north)
  const E = wall(SE, NE, all), n = Math.round(E.len / BAY), p = E.len / n, along = (q) => Math.round(((q[0] - E.F.x) * E.F.tx + (q[1] - E.F.z) * E.F.tz) / p) * p;
  const ts = tower.o.filter((q) => Math.abs((q[0] - E.F.x) * E.F.nx + (q[1] - E.F.z) * E.F.nz) < 1.5).map(along), a = Math.min(...ts), z = Math.max(...ts), WT = Y.shaft + 4 * FL4;
  belt(E, 0, E.len); clad(E, Y.shaft, WT, { t0: 0, t1: a, crown: true, seed: 2 }); clad(E, Y.shaft, WT, { t0: z, t1: E.len, crown: true, seed: 3 }); clad(E, Y.shaft, WT, { t0: a, t1: z, seed: 4 }); clad(E, WT, cut, { t0: a, t1: z, seed: 5 });
  const side = (P, Q, doors, seed, river = false) => { const W = wall(P, Q, all); belt(W, 0, W.len); clad(W, Y.shaft, WT, { crown: true, seed, ribs: !river }); sideBase(W, doors(W.len), river); return W; };
  const three = (c) => [c - 5.4, c, c + 5.4];
  const M = side(SW, SE, (l) => [...three(l * 0.27), ...three(l * 0.73)], 6); blade(B, M, M.len * 0.5, 11.6, ctx);
  const NB = V.filter((q) => q[0] < NE[0] - 8 && q[0] > NW[0] + 8 && q[1] < all[1] - 40)[0]; // (the wall bends a little on the way)
  if (NB) { side(NE, NB, (l) => three(l * 0.5), 7); side(NB, NW, (l) => three(l * 0.5), 12); } else side(NE, NW, (l) => [...three(l * 0.27), ...three(l * 0.73)], 7);
  // the wings' river ends
  for (const [P, Q, seed] of [[NW, W0[0], 8], [W0[2], SW, 9]]) side(P, Q, (l) => [l / 2], seed, true);
  riverSide(B, dress, W0[2], W0[1], W0[0], all, SEAT);
  // over the seat: the wings' inner walls and the tower's back and flanks
  for (const w of wings) { const r = w.o, c = mid(r); r.forEach((q, i) => { const s = r[(i + 1) % r.length]; if (Math.abs(s[0] - q[0]) < 18 || Math.abs(q[1] - all[1]) > 48 || Math.abs(s[1] - all[1]) > 48) return; const f = wall(q, s, c); if (Math.abs(f.F.nz) > 0.9 && f.F.nz * (all[1] - c[1]) > 0 && Math.min(q[0], s[0]) < -935) clad(f, SEAT, WT, { crown: true, seed: 10, ribs: false }); }); // (and the short wall facing the river beside the tower)
    r.forEach((q, i) => { const s = r[(i + 1) % r.length]; if (Math.abs(q[0] - s[0]) < 1 && Math.abs(q[1] - s[1]) > 8 && q[0] > -935 && q[0] < -920) { const f = wall(q, s, [c[0] + 30, (q[1] + s[1]) / 2]); clad(f, SEAT, WT, { crown: true, seed: 13, ribs: false }); } }); }
  tower.o.forEach((q, i) => { const s = tower.o[(i + 1) % tower.o.length], l = Math.hypot(s[0] - q[0], s[1] - q[1]); if (l < 5 || (q[0] > tm[0] && s[0] > tm[0])) return; const f = wall(q, s, tm); clad(f, Math.abs(f.F.nx) > 0.7 ? SEAT : WING, cut, { seed: 11 + i, ribs: false }); });

  // --- the walk on Wacker ---
  const cs = strip.o.slice().sort((u, v) => v[0] - u[0]).slice(0, 2).sort((u, v) => v[1] - u[1]); // its corners at the kerb: south, north
  colonnade(B, wall(cs[0], cs[1], all), ctx);
  overheads.push(box(strip.o, Y.ceil - 0.7, 15.8)); // (open beneath: driving under shows the car's outline)
  (ctx.dynamic ??= []).push(dress.build());
}
