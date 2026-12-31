// palmer-house.js — the Palmer House (Holabird & Roche, 1925; OSM way 147489619), State Street through to Wabash along Monroe,
// drawn by id (signature.js) after photos: limestone for its first seven floors, flat and finely cut — bronze shop windows at
// the street, a tall floor of arched windows over them, pilasters, a cornice — then the brick wings of the hotel with their
// light courts (the bake's own parts), their tops trimmed in pale terracotta. Gilded canopies over the State, Monroe and
// Wabash doors. No name on them.
import { Dress, brackets, archPts, band, carved, eggs, fan, fill, garland, moulding, rectPts, sashes } from './facade-kit.js';
import { ABC, GOLD, SOFT, doors, front, grid, lamp, pack, paneR, panes, shopFront } from './loop-kit.js';

const ID = 147489619, BRICK = '#a86a57', LIME = '#d5cbb7', LIGHT = '#e9e1d0', DARK = '#a79c87', BRZ = '#5a452c', FRAME = '#38352f';
const Y = { g: 5.4, two: 11.6, top: 27.6 }, OUT = 0.6;
const REGION = pack(1024, 1024, { dent: [4, 0.45, 40], street: [5.6, 5.4, 34], two: [5.6, 6.2, 34], floor: [5.6, 4, 34], frieze: [5.6, 1.6, 34], arch: [3, 4.9, 38], door: [4.4, 4.4, 38], canopy: [4, 1, 60], soffit: [4, 2, 36], ...paneR('w', 1.5, 2.6, 34) });
const PAINT = {
  dent: brackets(5, 4, 0.45, LIGHT, '#c3b89f'),
  street(g, emit) { if (emit) return; fill(g, LIME, -1, -1, 8, 8); fill(g, '#4a4039', -1, -1, 8, 1.55); moulding(g, -1, 7, 4.75, 5.4, LIGHT); eggs(g, 0, 5.6, 4.9, 5.2, 0.32); },
  two(g, emit) { if (emit) return; fill(g, LIME, -1, -1, 8, 9); for (const x of [0.36, 5.24]) { fill(g, DARK, x - 0.3, 0.3, 0.6, 5.1); fill(g, LIGHT, x - 0.24, 0.36, 0.48, 4.98); } g.strokeStyle = LIGHT; g.lineWidth = 0.34; g.beginPath(); g.moveTo(1.14, 0.4); g.lineTo(1.14, 3.9); g.arc(2.8, 3.9, 1.66, Math.PI, 0, true); g.lineTo(4.46, 0.4); g.stroke(); for (const s of [1.05, 4.55]) carved(g, () => { g.beginPath(); g.arc(s, 5.25, 0.24, 0, Math.PI * 2); }, 0.04, LIGHT); moulding(g, -1, 7, 5.75, 6.2, LIGHT); },
  floor(g, emit) { if (emit) return; fill(g, LIME, -1, -1, 8, 7); for (const c of [1.75, 3.85]) { fill(g, SOFT, c - 0.92, 0.5, 1.84, 3.05); fill(g, LIGHT, c - 0.92, 0.5, 1.84, 0.22); fill(g, LIGHT, c - 0.92, 3.36, 1.84, 0.24); } for (const x of [0.36, 5.24]) fill(g, LIGHT, x - 0.24, 0, 0.48, 4); },
  frieze(g, emit) { if (emit) return; fill(g, LIME, -1, -1, 8, 4); garland(g, 0.6, 2.6, 1.15, 0.35, 0.11, LIGHT); garland(g, 3.0, 5.0, 1.15, 0.35, 0.11, LIGHT); moulding(g, -1, 7, 1.35, 1.6, LIGHT); },
  arch(g, emit) { sashes(g, emit, { w: 3, h: 4.9, cols: 3, rows: 1, frame: FRAME, bar: 0.11, f: 0.9 }); for (const y of [1.6, 3.35]) fill(g, emit ? '#000' : FRAME, 0, y, 3, 0.1); fan(g, emit, 1.5, 3.4, 1.5, 6, FRAME); },
  door(g, emit) { doors(g, emit, 4.4, 4.4, 4, '#a07a36'); },
  canopy(g, emit) { fill(g, emit ? '#3a2a10' : '#2f2a24', -1, -1, 6, 3); for (const y of [0.04, 0.84]) fill(g, emit ? '#a37a30' : GOLD, -1, y, 6, 0.12); for (let k = 0; k < 8; k++) { g.strokeStyle = emit ? '#a37a30' : GOLD; g.lineWidth = 0.05; g.beginPath(); g.arc(0.25 + k * 0.5, 0.5, 0.2, 0, Math.PI * 2); g.stroke(); fill(g, emit ? '#ffe2a0' : '#f6dfa2', 0.21 + k * 0.5, 0.46, 0.08, 0.08); } },
  soffit(g, emit) { fill(g, emit ? '#8a6428' : '#b88f4a', -1, -1, 6, 4); g.fillStyle = emit ? '#fff0c4' : '#fbeabf'; for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) { g.beginPath(); g.arc(0.25 + i * 0.5, 0.25 + j * 0.5, 0.09, 0, Math.PI * 2); g.fill(); } },
  ...panes('w', { w: 1.5, h: 2.6, cols: 1, rows: 2, frame: FRAME }),
};
/** The limestone floors on one street, standing just forward of the bake's walls; `door`: the bay with the canopied entrance. */
function base(B, dress, p, q, inn, n, door, wide = 3) {
  const W = front(B, dress, p, q, inn), L = W.len, bp = L / n;
  for (let i = 0; i < n; i++) {
    const x = i * bp, c = x + bp / 2, d = i === door, D = rectPts(c, 4.4, 0.001, 4.4), A = archPts(c, 3, Y.g + 0.45, Y.g + 3.9, 8);
    W.panel('street', x, x + bp, 0, Y.g, OUT, [D], 0.05, LIME); if (d) W.pane('door', D, c, 4.4, 0, 4.4, 0.16); else shopFront(B, W, c, 4.4, 0, 4.4, 0.16, { frame: BRZ, door: [1, 0, -1][i % 3] });
    W.panel('two', x, x + bp, Y.g, Y.two, OUT, [A], 0.05, LIME); W.pane('arch', A, c, 3, Y.g + 0.45, Y.g + 5.4, 0.16); W.archivolt(c, 3, Y.g + 3.9, 0.28, OUT, OUT + 0.18, LIGHT, 8, true); W.sill(c - 1.7, c + 1.7, Y.g + 0.2, Y.g + 0.45, OUT, OUT + 0.3, LIGHT);
    W.panel('frieze', x, x + bp, Y.top - 2.4, Y.top - 0.8, OUT);
    if (i) { W.rib(x - 0.3, x + 0.3, Y.two + 0.2, Y.top - 2.5, OUT, OUT + 0.24, LIGHT); W.rib(x - 0.4, x + 0.4, Y.top - 3.1, Y.top - 2.5, OUT, OUT + 0.36, LIGHT, { cast: false }); }
  }
  for (const s of [0, L - 0.4]) W.box(s, s + 0.4, 0, Y.top - 0.4, -0.2, OUT - 0.03, LIME); // (its ends)
  const f = (Y.top - 2.4 - Y.two) / 3; grid(W, { t0: 0, t1: L, n, ys: [0, 1, 2, 3].map((k) => Y.two + k * f), region: 'floor', wins: [{ d: -1.05, w: 1.5, a: 0.72, b: 3.4 }, { d: 1.05, w: 1.5, a: 0.72, b: 3.4 }], panes: ABC('w'), wall: LIME, at: OUT, depth: 0.42, seed: n, flat: Y.two });
  W.cove('dent', 0, L, Y.top - 0.8, Y.top - 0.35, OUT + 0.03, OUT + 0.7, 4);
  if (door !== null) { // the canopy: a gilded bronze box out over the walk, lights under it
    const c = (door + 0.5) * bp, a = c - 4, z = c + 4, y = 4.5, o = OUT + wide; W.box(a, z, y, y + 1, OUT, o, '#2f2a24', { bottom: true }); W.panel('canopy', a, c, y, y + 1, o + 0.08); W.panel('canopy', c, z, y, y + 1, o + 0.08);
    for (const s of [0, 1]) { const e = front(B, dress, W.F.at(s ? z : a, OUT), W.F.at(s ? z : a, o), W.F.at(c, o / 2)); e.panel('canopy', 0, e.len, y, y + 1, 0.08); }
    const V = [[a + 0.2, OUT + 0.1], [z - 0.2, OUT + 0.1], [z - 0.2, o - 0.2], [a + 0.2, o - 0.2]].map(([t, m]) => { const w = W.F.at(t, m); return [w[0], y - 0.03, w[1]]; }), U = [[0, 0], [4, 0], [4, 2], [0, 2]]; for (const T of [[0, 1, 2], [0, 2, 3]]) { const [A, C, D] = T.map((k) => V[k]), up = (C[2] - A[2]) * (D[0] - A[0]) - (C[0] - A[0]) * (D[2] - A[2]) > 0, Q = up ? [T[0], T[2], T[1]] : T; dress.tri(Q.map((k) => V[k]), [0, -1, 0], 'soffit', Q.map((k) => U[k])); }
    W.box(a - 0.1, z + 0.1, y + 1, y + 1.18, OUT, o + 0.12, GOLD); for (let k = 0; k <= 8; k++) W.slab([[a + k - 0.16, y + 1.18], [a + k + 0.16, y + 1.18], [a + k, y + 1.7]], [], o - 0.1, o + 0.1, GOLD, { cast: false, edges: false }); for (const t of [a - 1.2, z + 1.2]) lamp(W, t, 3.5, OUT, 0.28);
    const M = [W.F.at(a, 0), W.F.at(z, 0), W.F.at(z, o), W.F.at(a, o)]; return { ring: M, y0: y, y1: y + 1.7, mid: W.F.at(c, o / 2) };
  }
  return null;
}
function palmer(B, b, ctx) {
  b.parts.forEach((p, k) => { const o = ctx.part(k); B.building({ outer: o, holes: p.h ?? [] }, 0, p.H, BRICK, { style: 1, color: '#5b6472' }, '#7a6f66'); if (p.H > 90) band(B, o, 0.35, p.H - 0.6, p.H + 0.1, LIGHT, { cast: false }); });
  const inn = [-60, 600], dress = new Dress({ name: 'palmer-dress', W: 1024, H: 1024, regions: REGION, paint: PAINT, glow: 0.5, bg: LIME });
  const NW = [-110.2, 562.8], SW = [-108.2, 640], NE = [-34, 561.3], EN = [-7.3, 576.6], ES = [-6.4, 640.6];
  const C = [base(B, dress, NW, SW, inn, 14, 6), base(B, dress, NE, NW, inn, 14, 6, 2.8), base(B, dress, ES, EN, inn, 11, 5)].filter(Boolean);
  band(B, [NE, NW, SW], OUT + 0.25, Y.two - 0.2, Y.two + 0.2, LIGHT, { skip: [2] }); band(B, [NE, NW, SW], OUT + 0.8, Y.top - 0.35, Y.top + 0.1, LIGHT, { skip: [2] }); band(B, [ES, EN, [-30, 600]], OUT + 0.25, Y.two - 0.2, Y.two + 0.2, LIGHT, { skip: [1, 2] }); band(B, [ES, EN, [-30, 600]], OUT + 0.8, Y.top - 0.35, Y.top + 0.1, LIGHT, { skip: [1, 2] });
  // the brick wings' tops: pale terracotta floors and a cornice, on State and Monroe
  { const W = front(B, dress, NE, NW, inn), S = front(B, dress, NW, SW, inn); for (const [F, a, z] of [[W, 0, W.len], [S, 0, 17.9], [S, 29.7, 47.4], [S, 60.2, S.len]]) { for (const [y0, y1, d] of [[78.6, 79.3, 0.4], [86.4, 87, 0.4], [91.4, 92.5, 0.9]]) F.box(a, z, y0, y1, -0.5, d, LIGHT); for (let t = a + 2.2; t < z - 1; t += 4.4) F.box(t - 0.35, t + 0.35, 79.3, 86.4, -0.3, 0.26, LIGHT); } }
  for (const c of C) { const xs = c.ring.map((q) => q[0]), zs = c.ring.map((q) => q[1]); ctx.overheads?.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: c.y0, maxY: c.y1, minZ: Math.min(...zs), maxZ: Math.max(...zs) }); }
  ctx.dynamic?.push(dress.build());
  return { top: 92.2, solid: 27, overhangs: C.map((c) => ({ x: c.mid[0], z: c.mid[1], r: 5 })) };
}
export const PALMER = [[ID, { id: ID, wall: BRICK, fam: 'brick', noShops: true, build: palmer }]];
