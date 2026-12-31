// loop-fronts.js — four of the Loop's first skyscrapers, drawn by id (signature.js) after photos:
//   • the Rookery (Burnham & Root, 1888; OSM way 73706154): red-brown stone and brick, rough granite at the street with a great
//     round entrance arch on LaSalle, a tall arcade up the middle floors, a crenellated top with little corner turrets;
//   • the Marquette (Holabird & Roche, 1895; OSM way 124865455): brown terracotta, wide three-part windows between strong
//     piers, a columned entrance on Dearborn with bronze reliefs over its doors, three ornate floors under a deep cornice;
//   • the Monadnock (Burnham & Root, 1891, its south half Holabird & Roche, 1893; OSM way 73671128): sheer dark brick, flaring
//     at the foot and the top, rounded at the corners, rows of oriels; arches and a projecting cornice on the south half;
//   • the Reliance (Burnham's office, 1895; OSM way 124865461): cream terracotta and glass, oriels, a thin flat cornice.
import * as THREE from 'three';
import { Dress, brackets, archPts, band, carved, eggs, fan, fill, moulding, rectPts, sashes } from './facade-kit.js';
import { ABC, GOLD, IRON, LINE, SOFT, doors, front, grid, lamp, oriel, pack, paneR, panes, shopFront } from './loop-kit.js';

const steps = (y0, h, n) => Array.from({ length: n + 1 }, (_, k) => y0 + k * h);
const inset = (ring, d) => { const x = ring.map((p) => p[0]), z = ring.map((p) => p[1]), cx = (Math.min(...x) + Math.max(...x)) / 2, cz = (Math.min(...z) + Math.max(...z)) / 2; return ring.map(([a, b]) => [a + Math.sign(cx - a) * d, b + Math.sign(cz - b) * d]); };
const arcHood = (g, c, w, y0, ys, d, col) => { for (const [o, l, k] of [[d / 2, d, col], [0.03, 0.06, LINE], [d, 0.06, LINE]]) { const r = w / 2 + o; g.strokeStyle = k; g.lineWidth = l; g.beginPath(); g.moveTo(c - r, y0); g.lineTo(c - r, ys); g.arc(c, ys, r, Math.PI, 0, true); g.lineTo(c + r, y0); g.stroke(); } };
const rosettes = (g, x0, x1, y, r, n, col) => { for (let k = 0; k < n; k++) { const x = x0 + ((k + 0.5) * (x1 - x0)) / n; carved(g, () => { g.beginPath(); for (let a = 0; a < 4; a++) { const c = (a / 2) * Math.PI; g.moveTo(x + Math.cos(c) * r * 0.55 + r * 0.45, y + Math.sin(c) * r * 0.55); g.arc(x + Math.cos(c) * r * 0.55, y + Math.sin(c) * r * 0.55, r * 0.45, 0, Math.PI * 2); } }, 0.02, col); } };

// --- the Rookery --------------------------------------------------------------------------------------------------------------
const RB = '#a87462', RL = '#c28f7b', RD = '#7e5144', GR = '#bd9482', GR_LT = '#d3ae9c', RF = '#4a2b26';
const RY = { base: 8.8, cor: 9.4, three: 13.2, four: 24.6, arc: 41, attic: 48.4, top: 52 };
const RK_R = pack(1024, 1024, {
  base: [5.2, 9.4, 32], win: [5.2, 3.8, 34], arc: [5.2, 16.4, 26], attic: [5.2, 3.7, 34], top: [5.2, 3.6, 26], pier: [2, 6, 24], gran: [2, 6, 12], shopA: [3.9, 3.7, 32, 4.1], shopB: [3.9, 3.7, 32, 4.1], in: [3.7, 14.4, 27], in2: [3.7, 14.4, 27], mid: [9, 3.8, 34], midA: [9, 3.8, 34], door: [5.4, 6.4, 42], ...paneR('w', 1.75, 2.7, 34),
});
const rkArc = (s) => (g, emit) => { fill(g, emit ? '#000' : RD, -1, -1, 6, 17); for (let k = 0; k < 3; k++) for (const i of [0, 1]) sashes(g, emit, { x: 0.15 + i * 1.78, y: 0.35 + k * 3.85, w: 1.62, h: 2.75, rows: 2, frame: RF, f: [0.7, 0.2, 0.5, 0.1, 0.6][(k * 2 + i + s) % 5], blind: (k + i + s) % 3 ? 0 : 0.4 }); if (!emit) for (let k = 0; k < 3; k++) { fill(g, RL, 0, 3.3 + k * 3.85, 3.7, 0.12); rosettes(g, 0.2, 3.5, 3.72 + k * 3.85, 0.2, 7, RL); fill(g, RL, 0, 4.02 + k * 3.85, 3.7, 0.12); } g.save(); g.beginPath(); g.rect(0, 12, 3.7, 3); g.clip(); sashes(g, emit, { x: 0.12, y: 12, w: 3.46, h: 2.4, cols: 2, rows: 1, frame: RF, f: 0.5 }); g.restore(); if (!emit) fill(g, RL, 1.74, 0, 0.22, 12.4); };
const rkMid = (f) => (g, emit) => { fill(g, emit ? '#000' : RB, -1, -1, 11, 6); if (!emit) { fill(g, RD, 0.5, 0.45, 8, 2.95); rosettes(g, 0.6, 8.4, 0.2, 0.17, 18, RL); fill(g, RL, 0.3, 3.45, 8.4, 0.2); } for (let k = 0; k < 4; k++) sashes(g, emit, { x: 0.65 + k * 1.98, y: 0.6, w: 1.76, h: 2.7, rows: 2, frame: RF, f: f * (k % 2 ? 1 : 0.6) }); if (!emit) for (let k = 0; k <= 4; k++) fill(g, RL, 0.44 + k * 1.98, 0.5, 0.18, 2.9); };
const RK_P = {
  pier(g, emit) { if (!emit) fill(g, RB, -1, -1, 4, 8); },
  gran(g, emit) { if (!emit) fill(g, GR, -1, -1, 4, 8); },
  base(g, emit) { if (emit) return; fill(g, GR, -1, -1, 8, 12); for (let k = 0; k < 26; k++) { const x = (k * 0.618 % 1) * 5.2, y = (k * 0.379 % 1) * 8.4; fill(g, k % 2 ? 'rgba(255,225,205,0.16)' : 'rgba(60,24,14,0.13)', x < 2.6 ? x * 0.24 : 5.2 - (5.2 - x) * 0.24, y, 0.5, 0.3); } moulding(g, -1, 7, 8.5, 9.4, GR_LT); eggs(g, 0, 5.2, 8.72, 9.1, 0.35); },
  win(g, emit) { if (emit) return; fill(g, RB, -1, -1, 8, 6); fill(g, RD, 0.55, 0.42, 4.1, 2.95); fill(g, RL, 0.45, 0.24, 4.3, 0.2); fill(g, RL, 0.45, 3.32, 4.3, 0.3); for (const x of [0.28, 4.92]) fill(g, 'rgba(255,220,195,0.14)', x - 0.1, 0, 0.2, 3.8); },
  arc(g, emit) { if (emit) return; fill(g, RB, -1, -1, 8, 19); arcHood(g, 2.6, 3.7, 0.4, 13, 0.36, RL); for (const x of [0.36, 4.84]) { fill(g, RL, x - 0.36, 12.5, 0.72, 0.55); rosettes(g, x - 0.34, x + 0.34, 12.78, 0.16, 2, RB); } moulding(g, -1, 7, 15.75, 16.4, RL); eggs(g, 0, 5.2, 15.9, 16.2, 0.3); },
  attic(g, emit) { fill(g, emit ? '#000' : RB, -1, -1, 8, 6); if (!emit) { fill(g, RD, 0.35, 0.55, 4.5, 2.45); fill(g, RL, 0.25, 0.35, 4.7, 0.22); } for (let k = 0; k < 3; k++) sashes(g, emit, { x: 0.45 + k * 1.48, y: 0.7, w: 1.34, h: 2.15, rows: 2, frame: RF, f: [0.5, 0.15, 0.35][k] }); },
  top(g, emit) { if (emit) return; fill(g, RB, -1, -1, 8, 6); moulding(g, -1, 7, 0, 0.5, RL); for (let k = 0; k < 7; k++) { g.fillStyle = RD; g.beginPath(); g.arc((k + 0.5) * 0.743, 1.35, 0.26, 0, Math.PI); g.lineTo((k + 0.5) * 0.743 - 0.26, 0.75); g.lineTo((k + 0.5) * 0.743 + 0.26, 0.75); g.closePath(); g.fill(); } moulding(g, -1, 7, 2.0, 2.35, RL); },
  shopA(g, emit) { fill(g, emit ? '#000' : RD, 0, 4.1, 3.9, 0.9); if (!emit) rosettes(g, 0.1, 3.8, 4.55, 0.24, 7, RL); for (const x of [0.1, 2]) sashes(g, emit, { x, y: 5, w: 1.8, h: 2.7, rows: 2, frame: RF, f: 0.6 }); },
  shopB(g, emit) { fill(g, emit ? '#000' : RD, 0, 4.1, 3.9, 0.9); if (!emit) rosettes(g, 0.1, 3.8, 4.55, 0.24, 7, RL); for (const x of [0.1, 2]) sashes(g, emit, { x, y: 5, w: 1.8, h: 2.7, rows: 2, frame: RF, f: 0.25, blind: 0.4 }); },
  in: rkArc(0), in2: rkArc(3), mid: rkMid(0.8), midA: rkMid(0.3),
  door(g, emit) { doors(g, emit, 5.4, 6.4, 6, GOLD); fan(g, emit, 2.7, 3.6, 2.7, 9, GOLD, 0.12); },
  ...panes('w', { w: 1.75, h: 2.7, cols: 1, rows: 2, frame: RF }),
};
/** A Rookery street bay: the shop, a spandrel and the second floor's windows over it (painted). */
const rkShop = (B, W, m, w, d, i, top = 7.8) => { shopFront(B, W, m, w, 0, 4.1, d, { frame: RF, door: i % 2 ? 1 : 0 }); W.pane(i % 2 ? 'shopA' : 'shopB', rectPts(m, w, 4.1, top), m, w, 4.1, top, d); };
/** One side: end piers, bays by 5.2 m, and (mid) the entrance bay standing forward, a turret either side of its top. */
function rookerySide(B, dress, p, q, inn, mid) {
  const W = front(B, dress, p, q, inn), L = W.len, E = 2, M = mid ? 12 : 0, half = (L - 2 * E - M) / 2, spans = mid ? [[E, E + half], [L - E - half, L - E]] : [[E, L - E]], c = L / 2;
  for (const [a, z] of [[0, E], [L - E, L]]) { W.panel('base', a, a + 0.02, 0, RY.cor); W.panel('pier', a, z, RY.cor, RY.attic + 0.4); W.box(a, z, 0, RY.base - 0.3, -0.5, 0.2, GR); }
  for (const [a, z] of spans) {
    const n = Math.round((z - a) / 5.2), bp = (z - a) / n, wins = [{ d: -0.98, w: 1.75, a: 0.5, b: 3.2 }, { d: 0.98, w: 1.75, a: 0.5, b: 3.2 }];
    grid(W, { t0: a, t1: z, n, ys: [0, RY.cor], region: 'base', wins: [{ d: 0, w: 3.9, a: 0.001, b: 7.8 }], glass: (m, w, y0, y1, d, i) => rkShop(B, W, m, w, d, i), wall: GR, depth: 0.55 });
    grid(W, { t0: a, t1: z, n, ys: [RY.cor, ...steps(RY.three, 3.8, 3)], region: 'win', wins, panes: ABC('w'), wall: RB, seed: 3, flat: RY.three });
    for (let i = 0; i < n; i++) {
      const x = a + i * bp, m = x + bp / 2, H = archPts(m, 3.7, RY.four + 0.4, RY.four + 13, 8);
      W.panel('arc', x, x + bp, RY.four, RY.arc, 0, [H], -0.75, RB); W.pane(i % 2 ? 'in' : 'in2', H, m, 3.7, RY.four + 0.4, RY.four + 14.8, -0.6); W.archivolt(m, 3.7, RY.four + 13, 0.34, 0, 0.22, RL, 8, true);
      for (const y of [RY.arc, RY.arc + 3.7]) W.panel('attic', x, x + bp, y, y + 3.7); W.panel('top', x, x + bp, RY.attic, RY.top);
      if (i) { W.rib(x - 0.36, x + 0.36, RY.cor, RY.four + 12.5, 0, 0.3, RB); W.rib(x - 0.46, x + 0.46, RY.four + 12.5, RY.four + 13.1, 0, 0.42, RL); }
      W.rib(x + bp / 2 - 1.95 - 0.28, x + bp / 2 - 1.95, 0, 7.8, 0, 0.16, GR_LT, { cast: false });
    }
  }
  if (mid) {
    const a = c - 6, z = c + 6, O = 0.7, arch = mid === 2, D = archPts(c, 5.4, 0.001, 3.6, 16), S = rectPts(c, 7.6, 0.001, 7.6);
    W.panel('base', a, a + 0.02, 0, 0.1); W.panel('gran', a, z, 0, RY.cor, O, [arch ? D : S], -0.7, GR); if (arch) W.pane('door', D, c, 5.4, 0, 6.4, -0.5); else { for (const s of [0, 1]) rkShop(B, W, c - 1.9 + s * 3.8, 3.8, -0.3, s, 7.6); }
    if (arch) { for (let k = 0; k < 15; k++) { const u = (k / 15) * Math.PI + 0.02, v = ((k + 1) / 15) * Math.PI - 0.02, r0 = 2.72, r1 = 4.0; W.slab([[r0, u], [r1, u], [r1, v], [r0, v]].map(([r, t]) => [c + Math.cos(t) * r, 3.6 + Math.sin(t) * r]), [], O - 0.05, O + 0.32 + (k % 2) * 0.12, k % 2 ? GR_LT : RL); } for (const s of [-1, 1]) { W.box(c + s * 3.36 - 0.64, c + s * 3.36 + 0.64, 0, 3.55, O, O + 0.36, GR); lamp(W, c + s * 4.7, 4.2, O, 0.28); } }
    W.box(a - 0.1, z + 0.1, RY.base - 0.3, RY.cor, -0.5, O + 0.45, GR_LT);
    const ys = [...steps(RY.cor, 3.8, 10)]; for (let j = 0; j < 10; j++) W.panel((j * 3 + mid) % 5 < 3 ? 'mid' : 'midA', c - 4.4, c + 4.4, ys[j], ys[j + 1], 0.35); W.panel('attic', c - 4.4, c + 4.4, ys[10], RY.attic + 1, 0.35);
    for (const s of [-1, 1]) { const t = c + s * 5.2; W.box(t - 0.8, t + 0.8, RY.cor, RY.top + 1, -0.5, O + 0.2, RB); for (const y of [RY.three, RY.four, RY.arc]) W.box(t - 0.95, t + 0.95, y - 0.25, y + 0.2, 0, O + 0.36, RL); W.geo(TUR, t, RY.top + 0.4, O - 0.4, RB); W.geo(CONE, t, RY.top + 3.6, O - 0.4, RL); }
    for (const y of [RY.three + 0.05, 32.2]) { W.box(c - 4.4, c + 4.4, y, y + 0.35, 0.3, 1.5, RL, { bottom: true }); W.box(c - 4.4, c + 4.4, y + 0.35, y + 1.15, 1.2, 1.45, RB); W.dentils(c - 4.2, c + 4.2, y - 0.5, y, 0.35, 1.2, 1.2, RL); }
    W.panel('top', c - 4.4, c + 4.4, RY.attic, RY.top, 0.4); W.box(c - 4.4, c + 4.4, RY.top, RY.top + 1.2, -0.6, 0.6, RB); W.dentils(c - 4.2, c + 4.2, RY.top + 1.2, RY.top + 2, -0.2, 0.5, 1.4, RB, true);
  }
  for (const [a, z] of mid ? [[0, c - 6], [c + 6, L]] : [[0, L]]) W.dentils(a, z, RY.top, RY.top + 0.9, -0.5, 0.12, 2.1, RB, true);
}
const TUR = new THREE.CylinderGeometry(0.95, 0.95, 3.2, 8).translate(0, 1.6, 0), CONE = new THREE.CylinderGeometry(0.1, 1.15, 2.4, 8).translate(0, 1.2, 0);
function rookery(B, b, ctx) {
  const [SE, SW, NW, NE] = b.o, inn = [-463, 741], ring = [SE, SW, NW, NE], dress = new Dress({ name: 'rookery-dress', W: 1024, H: 1024, regions: RK_R, paint: RK_P, glow: 0.5, bg: RB });
  B.extrude({ outer: inset(ring, 0.8), holes: [] }, 0, RY.top - 0.4, '#6f655c', RB);
  rookerySide(B, dress, NW, SW, inn, 2); rookerySide(B, dress, NE, NW, inn, 1); rookerySide(B, dress, SW, SE, inn, 0); rookerySide(B, dress, SE, NE, inn, 0);
  band(B, ring, 0.34, RY.base - 0.2, RY.cor, GR_LT); band(B, ring, 0.32, RY.three - 0.3, RY.three + 0.2, RL); band(B, ring, 0.3, RY.four - 0.2, RY.four + 0.2, RL); band(B, ring, 0.4, RY.arc - 0.35, RY.arc + 0.1, RL); band(B, ring, 0.6, RY.attic - 0.1, RY.attic + 0.45, RL);
  for (const p of ring) { const m = new THREE.Matrix4().setPosition(p[0] + Math.sign(inn[0] - p[0]) * 0.6, RY.top - 3.5, p[1] + Math.sign(inn[1] - p[1]) * 0.6); B.geometry(new THREE.CylinderGeometry(1.15, 1.15, 6, 8).translate(0, 3, 0), m, RB); B.geometry(new THREE.CylinderGeometry(0.1, 1.4, 2.8, 8).translate(0, 7.4, 0), m, RL); }
  ctx.dynamic?.push(dress.build()); return { top: RY.top, solid: 50 };
}

// --- the Marquette --------------------------------------------------------------------------------------------------------------
const MB = '#a47c68', ML = '#bf9984', MD = '#7c5a4a', MF = '#2f2a28', BRZ = '#4d5a4c';
const MY = { g: 5.2, two: 9.4, three: 13.6, top: 53.2, cor: 62.2, roof: 65.6 };
const MQ_R = pack(1024, 1024, { street: [9.4, 5.2, 30], two: [9.4, 4.2, 30], rust: [9.4, 3.96, 32], plain: [9.4, 3.96, 32], orn: [9.4, 3, 32], relief: [2.6, 1.3, 56], door: [2.6, 3.1, 46], pier: [2, 6, 20], ...paneR('w', 6.8, 2.55, 30) });
const chicago = (w, h, f, frame, tint = {}) => (g, emit) => { const s = w * 0.2; for (const [x, v, r] of [[0, s, 2], [s, w - 2 * s, 1], [w - s, s, 2]]) sashes(g, emit, { x, y: 0, w: v, h, rows: r, frame, bar: 0.13, f, blind: f < 0.3 ? 0.4 : 0, ...tint }); };
const MQ_P = {
  pier(g, emit) { if (!emit) fill(g, MB, -1, -1, 4, 8); },
  street(g, emit) { if (emit) return; fill(g, MB, -1, -1, 12, 8); fill(g, MD, -1, -1, 12, 1.5); moulding(g, -1, 11, 4.65, 5.2, ML); },
  two(g, emit) { if (emit) return; fill(g, MB, -1, -1, 12, 7); fill(g, ML, 0.95, 0.4, 7.5, 0.2); fill(g, MD, 1.05, 0.6, 7.3, 2.95); moulding(g, -1, 11, 3.75, 4.2, ML); },
  rust(g, emit) { if (emit) return; fill(g, MB, -1, -1, 12, 7); for (let k = 0; k < 5; k++) for (const x of [-1, 8.25]) { fill(g, 'rgba(40,16,8,0.34)', x, 0.1 + k * 0.79, 2.15, 0.1); fill(g, 'rgba(255,210,180,0.12)', x, 0.2 + k * 0.79, 2.15, 0.08); } fill(g, ML, 1.1, 0.55, 7.2, 0.18); },
  plain(g, emit) { if (emit) return; fill(g, MB, -1, -1, 12, 7); for (const x of [0.62, 8.78]) { fill(g, MD, x - 0.06, 0, 0.12, 4); fill(g, ML, x + 0.06, 0, 0.1, 4); } fill(g, ML, 1.1, 0.55, 7.2, 0.18); fill(g, 'rgba(40,16,8,0.25)', 1.1, 3.42, 7.2, 0.1); },
  orn(g, emit) { fill(g, emit ? '#000' : MB, -1, -1, 12, 6); if (!emit) { moulding(g, -1, 11, 0, 0.3, ML); for (const x of [0.35, 4.7, 9.05]) { fill(g, MD, x - 0.5, 0.4, 1, 2.4); for (const s of [-0.24, 0.24]) fill(g, ML, x + s - 0.13, 0.45, 0.26, 2.2); rosettes(g, x - 0.5, x + 0.5, 2.62, 0.2, 3, ML); } } for (let k = 0; k < 4; k++) sashes(g, emit, { x: [1.05, 2.65, 5.4, 7.0][k], y: 0.6, w: 1.4, h: 2, rows: 2, frame: MF, f: [0.5, 0.15, 0.35, 0.6][k] }); },
  relief(g, emit) { // bronze: people, a canoe on the water, hills behind them
    if (emit) return; fill(g, BRZ, -1, -1, 5, 4); fill(g, '#39463b', 0.06, 0.06, 2.48, 1.18); const C = (d) => carved(g, d, 0.03, '#7b8a74'); C(() => { g.beginPath(); g.moveTo(0.1, 0.75); g.quadraticCurveTo(0.7, 1.15, 1.3, 0.8); g.quadraticCurveTo(1.9, 1.2, 2.5, 0.75); g.lineTo(2.5, 0.68); g.lineTo(0.1, 0.68); g.closePath(); });
    for (const [x, h] of [[0.45, 0.82], [0.85, 0.7], [1.3, 0.88], [1.75, 0.72], [2.15, 0.82]]) { C(() => { g.beginPath(); g.moveTo(x - 0.16, 0.2); g.lineTo(x - 0.1, h - 0.16); g.lineTo(x + 0.1, h - 0.16); g.lineTo(x + 0.16, 0.2); g.closePath(); }); C(() => { g.beginPath(); g.arc(x, h, 0.1, 0, Math.PI * 2); }); } C(() => { g.beginPath(); g.moveTo(0.15, 0.34); g.quadraticCurveTo(1.3, 0.05, 2.45, 0.34); g.lineTo(2.25, 0.12); g.lineTo(0.35, 0.12); g.closePath(); });
  },
  door(g, emit) { doors(g, emit, 2.6, 3.1, 2, GOLD); },
  wA: chicago(6.8, 2.55, 0.75, MF), wB: chicago(6.8, 2.55, 0.12, MF), wC: chicago(6.8, 2.55, 0.42, MF),
};
function marquette(B, b, ctx) {
  const [SW, NW, NE, SE] = b.o, inn = [-291, 661], dress = new Dress({ name: 'marquette-dress', W: 1024, H: 1024, regions: MQ_R, paint: MQ_P, glow: 0.5, bg: MB }), up = steps(MY.three, 3.96, 10);
  B.extrude({ outer: [[SW[0] + 0.1, SW[1] - 0.8], [NW[0] + 0.1, NW[1] + 0.8], [NE[0] - 0.8, NE[1] + 0.8], [SE[0] - 0.8, SE[1] - 0.8]], holes: [] }, 0, MY.roof - 0.4, '#6f655c', MB);
  for (const [p, q, n, east] of [[SE, NE, 6, true], [NE, NW, 4, false], [SW, SE, 4, false]]) {
    const W = front(B, dress, p, q, inn), L = W.len, bp = L / n, w = bp - 2.5, big = [{ d: 0, w, a: 0.75, b: 3.4 }];
    for (let i = 0; i < n; i++) {
      const x = i * bp, c = x + bp / 2, end = i === 0 || i === n - 1, o = { t0: x, t1: x + bp, n: 1, wall: MB, panes: ABC('w'), seed: i + n };
      if (!(east && (i === 2 || i === 3))) { grid(W, { ...o, ys: [0, MY.g], region: 'street', wins: [{ d: 0, w: bp - 2.3, a: 0.001, b: 4.1 }], glass: (m, mw, y0, y1, d) => shopFront(B, W, m, mw, 0, y1, d, { frame: MF, door: [1, 0, -1][i % 3] }), depth: 0.5 }); grid(W, { ...o, ys: [MY.g, MY.two], region: 'two', wins: [{ d: 0, w, a: 0.65, b: 3.45 }] }); }
      grid(W, { ...o, ys: [MY.two, MY.three], region: 'rust', wins: big }); grid(W, { ...o, ys: up, region: end ? 'rust' : 'plain', wins: [{ d: 0, w, a: 0.75, b: 3.3 }], depth: end ? 0.5 : 0.35 });
      for (let j = 0; j < 3; j++) W.panel('orn', x, x + bp, MY.top + j * 3, MY.top + (j + 1) * 3);
      if (i && !end) W.box(x - 0.5, x + 0.5, MY.three + 0.2, MY.top - 0.2, 0, 0.28, MB); else if (i) W.box(x - 0.42, x + 0.1, MY.three + 0.2, MY.top - 0.2, 0, 0.28, MB);
    }
    if (east) { // the entrance: four doorways between granite columns, a bronze relief over each, windows over them
      const a = 2 * bp, z = 4 * bp, s = (z - a - 1.4) / 4; W.panel('pier', a, z, 0, MY.two, 0, [rectPts((a + z) / 2, z - a - 1.4, 0.001, 8.5)], -0.7, MB);
      for (let i = 0; i < 4; i++) { const t = a + 0.7 + i * s; W.panel('door', t, t + s, 0, 3.3, -0.6); W.panel('relief', t, t + s, 3.6, 5.1, -0.4); W.panel('wA', t, t + s, 5.6, 8.5, -0.55); W.box(t, t + s, 3.3, 3.6, -0.7, -0.2, ML); W.box(t, t + s, 5.1, 5.6, -0.7, -0.1, ML); }
      for (let i = 0; i <= 4; i++) { const t = a + 0.7 + i * s, k = i % 4 ? 0 : i ? -0.2 : 0.2; W.box(t + k - 0.62, t + k + 0.62, 0, 0.9, -0.55, 0.8, ML); W.geo(COL, t + k, 0.9, 0.2, '#b98f79', undefined, [0.5, 6.9, 0.5]); W.box(t + k - 0.62, t + k + 0.62, 7.8, 8.5, -0.55, 0.8, ML); }
      W.box(a - 0.2, z + 0.2, 8.5, MY.two, -0.4, 0.95, ML); for (const t of [a - 0.4, z + 0.4]) lamp(W, t, 3.4, 0, 0.26);
    }
    W.dentils(0.4, L - 0.4, MY.cor + 0.3, MY.cor + 1.5, 0, 1.5, 1.9, ML);
  }
  const ring = [SW, NW, NE, SE], skip = [0]; band(B, ring, 0.3, MY.g - 0.4, MY.g, ML, { skip: [0, 2] }); band(B, ring, 0.5, MY.two - 0.35, MY.two + 0.1, ML, { skip }); band(B, ring, 0.45, MY.three - 0.3, MY.three + 0.15, ML, { skip });
  band(B, ring, 0.6, MY.top - 0.3, MY.top + 0.2, ML, { skip }); band(B, ring, 0.02, MY.cor, MY.cor + 1.5, MB, { skip }); band(B, ring, 1.9, MY.cor + 1.5, MY.cor + 2.1, ML, { skip }); band(B, ring, 2.2, MY.cor + 2.1, MY.cor + 2.7, ML, { skip }); band(B, ring, 0.05, MY.cor + 2.7, MY.roof, MB, { skip });
  ctx.dynamic?.push(dress.build()); return { top: MY.roof, solid: 64 };
}
const COL = new THREE.CylinderGeometry(0.92, 1.08, 1, 14).translate(0, 0.5, 0);

// --- the Monadnock --------------------------------------------------------------------------------------------------------------
const DB = '#8a7064', DL = '#9d8274', SB = '#987262', SL = '#b8917e', DF = '#241f1d';
const NY = { g: 5.4, two: 7, f: 3.7, cove: 55, top: 60 };
const NK_R = pack(1024, 1024, { brick: [2, 6, 20], brickS: [2, 6, 20], dent: [6, 1, 34], face: [2.7, 11.1, 40], faceB: [2.7, 11.1, 40], side: [1.2, 11.1, 40], sideB: [1.2, 11.1, 40], door: [3.6, 5.4, 40], faceS: [2.7, 11.1, 40], faceT: [2.7, 11.1, 40], sideS: [1.2, 11.1, 40], ...paneR('n', 1.3, 2.3, 34) });
/** Three floors of an oriel's face or side, w wide, lit f[floor]; `lip`: a moulding painted at each floor. */
const bow = (w, col, light, f, lip = false) => (g, emit) => { fill(g, emit ? '#000' : col, -1, -1, 5, 14); for (let k = 0; k < 3; k++) { const y = k * 3.7, l = f[k], two = w > 2; if (!emit) { fill(g, light, -1, y + 0.62, 5, 0.16); if (lip) { fill(g, SL, -1, y - 0.1, 5, 0.2); fill(g, 'rgba(40,20,14,0.4)', -1, y + 3.42, 5, 0.18); } } for (const [x, v] of two ? [[0.12, 1.17], [1.41, 1.17]] : [[0.14, 0.92]]) sashes(g, emit, { x, y: y + 0.8, w: v, h: 2.3, rows: 2, frame: DF, f: x < 1 ? l : l * 0.6, blind: two && l < 0.3 ? 0.4 : 0 }); } };
const NK_P = {
  brick(g, emit) { if (!emit) fill(g, DB, -1, -1, 4, 8); }, brickS(g, emit) { if (!emit) fill(g, SB, -1, -1, 4, 8); },
  dent: brackets(4, 6, 1, SL, '#7d5c4e'),
  face: bow(2.7, DB, DL, [0.75, 0.15, 0.7]), faceB: bow(2.7, DB, DL, [0.15, 0.75, 0.2]), side: bow(1.2, DB, DL, [0.5, 0.12, 0.45]), sideB: bow(1.2, DB, DL, [0.12, 0.5, 0.15]),
  faceS: bow(2.7, SB, SL, [0.7, 0.2, 0.6], true), faceT: bow(2.7, SB, SL, [0.2, 0.7, 0.15], true), sideS: bow(1.2, SB, SL, [0.4, 0.1, 0.5], true),
  door(g, emit) { doors(g, emit, 3.6, 5.4, 4, '#6a4a2a'); fan(g, emit, 1.8, 3.6, 1.8, 7, '#6a4a2a'); },
  ...panes('n', { w: 1.3, h: 2.3, rows: 2, frame: DF }),
};
/** A strip of wall along t0 … t1 leaning from (y0, n0) to (y1, n1). */
const lean = (B, W, t0, t1, y0, y1, n0, n1, color) => { const V = (t, y, n) => { const p = W.F.at(t, n); return [p[0], y, p[1]]; }, l = Math.hypot(y1 - y0, n1 - n0), h = (y1 - y0) / l, u = (n0 - n1) / l; B.face(V(t0, y0, n0), V(t1, y0, n0), V(t1, y1, n1), V(t0, y1, n1), [W.F.nx * h, u, W.F.nz * h], color, { cast: true }); };
const FLR = Array.from({ length: 14 }, (_, k) => NY.two + k * NY.f); // (the second floor to the cove)
const PROFILE = [[0, 0.5], [NY.g, 0.5], [NY.g + 0.9, 0.14], [NY.two, 0], [NY.cove + 0.3, 0], [NY.cove + 2, 0.22], [NY.cove + 3.4, 0.7], [NY.cove + 4.2, 1.15], [NY.top, 1.15]];
/** The north half's bays over t0 … t1: an oriel and a single window by turns. */
function northBays(B, dress, W, t0, t1, n, seed) {
  const p = (t1 - t0) / n;
  for (let i = 0; i < n; i++) {
    const x = t0 + i * p, c = x + p * 0.62, k = x + p * 0.17, wide = Math.min(4.4, p * 0.8), D = rectPts(c - 0.2, wide, 0.7, 4.7);
    W.panel('brick', x, x + p, 0, NY.g, 0.5, [D], -0.2, DB); shopFront(B, W, c - 0.2, wide, 0.7, 4.7, 0.05, { frame: '#3a2a20', foot: 0.95 });
    // (its lowest floor's windows are cut in; higher up they are painted on)
    W.panel('brick', x, x + p, FLR[1], FLR[13]);
    for (let j = 0; j < 13; j++) { const y = FLR[j], H = [rectPts(k, 1.25, y + 0.8, y + 3.1)], low = j === 0 || j === 12; if (low) H.push(rectPts(c, 2.6, y + 0.8, y + 3.1)); if (!j) W.panel('brick', x, x + p, y, FLR[1], 0, H, -0.5, DB); H.forEach((h, q) => W.pane('n' + 'ABC'[(i * 2 + j + q + seed) % 3], h, q ? c : k, q ? 2.6 : 1.25, y + 0.8, y + 3.1, j ? 0.03 : -0.38)); }
    oriel(B, dress, W, c, 4.0, 2.4, 0.95, FLR.slice(1, 13), { face: ['face', 'faceB'], side: ['side', 'sideB'], trim: DB, foot: 0.7, head: 0.6, seed: i + seed, tall: 3 });
  }
  for (let j = 1; j + 1 < PROFILE.length; j++) if (j !== 3) lean(B, W, t0, t1, PROFILE[j][0], PROFILE[j + 1][0], PROFILE[j][1], PROFILE[j + 1][1], DB);
}
function southBays(B, dress, W, t0, t1, n, seed, door) {
  const p = (t1 - t0) / n;
  for (let i = 0; i < n; i++) {
    const x = t0 + i * p, c = x + p / 2, d = i === door, D = d ? archPts(c, 3.6, 0.001, 3.6, 14) : rectPts(c, 4.4, 0.001, 4.2), U = rectPts(c, 4, 6.2, 8.6);
    W.panel('brickS', x, x + p, 0, 9.6, 0.3, [D, U], -0.5, SB); if (d) W.pane('door', D, c, 3.6, 0, 5.4, -0.2); else shopFront(B, W, c, 4.4, 0, 4.2, -0.2, { frame: '#3a2a20', door: [1, -1, 0][i % 3] }); W.pane('faceS', U, c, 4, 5.4, 9.2, -0.1);
    if (d) { W.archivolt(c, 3.6, 3.6, 0.6, 0.3, 0.6, SL, 10); for (const s of [-2.6, 2.6]) lamp(W, c + s, 3, 0.3, 0.24); } W.rib(x - (i ? 0.5 : 0), x + 0.5, 0, 9.1, 0.3, 0.62, SL);
    for (let j = 0; j < 12; j++) { const y = 10.2 + j * NY.f, k = [x + 0.95, x + p - 0.95], H = k.map((t) => rectPts(t, 0.95, y + 0.8, y + 3.1)); if (!j) W.panel('brickS', x, x + p, 9.6, y + NY.f, 0, H, -0.5, SB); H.forEach((h, q) => W.pane('n' + 'ABC'[(i + j * 2 + q + seed) % 3], h, k[q], 0.95, y + 0.8, y + 3.1, j ? 0.03 : -0.38)); }
    oriel(B, dress, W, c, 3.9, 2.4, 0.95, Array.from({ length: 12 }, (_, j) => 10.2 + j * NY.f), { face: ['faceS', 'faceT'], side: ['sideS'], trim: SL, foot: 0.6, head: 0.5, seed: i + seed, tall: 3 }); W.panel('brickS', x, x + p, 10.2 + NY.f, NY.top);
  }
  W.box(t0, t1, 9.1, 9.7, -0.3, 0.85, SL); W.box(t0, t1, 54.4, 54.9, 0, 0.4, SL); W.cove('dent', t0 + 0.2, t1 - 0.2, 57.0, 58, 0.03, 1.5, 6); W.box(t0, t1, 58, 58.8, -0.4, 1.8, SL, { bottom: true });
}
function monadnock(B, b, ctx) {
  const [NE, NW, SW, SE] = b.o, inn = [-274, 912], dress = new Dress({ name: 'monadnock-dress', W: 1024, H: 1024, regions: NK_R, paint: NK_P, glow: 0.5, bg: DB }), R = 1.0;
  B.extrude({ outer: inset([NE, NW, SW, SE], 0.95), holes: [] }, 0, NY.top - 0.4, '#5f564f', DB);
  const N = front(B, dress, NE, NW, inn), E = front(B, dress, SE, NE, inn), Wt = front(B, dress, NW, SW, inn), S = front(B, dress, SW, SE, inn), h = E.len / 2;
  northBays(B, dress, N, R, N.len - R, 3, 1); northBays(B, dress, E, h, E.len - R, 9, 4); northBays(B, dress, Wt, R, h, 9, 7);
  southBays(B, dress, E, 0, h, 9, 2, 4); southBays(B, dress, Wt, h, Wt.len, 9, 5, 4); southBays(B, dress, S, 0, S.len, 3, 3, 1);
  for (const [p, a0] of [[NE, 0], [NW, Math.PI / 2]]) { // the north corners, rounded, on the same flare
    const c = [p[0] + Math.sign(inn[0] - p[0]) * R, p[1] + Math.sign(inn[1] - p[1]) * R];
    for (let j = 0; j + 1 < PROFILE.length; j++) { const [y0, n0] = PROFILE[j], [y1, n1] = PROFILE[j + 1]; B.geometry(new THREE.CylinderGeometry(R + n1, R + n0, y1 - y0, 6, 1, true, a0 ? Math.PI : Math.PI / 2, Math.PI / 2), new THREE.Matrix4().setPosition(c[0], (y0 + y1) / 2, c[1]), DB); }
  }
  { const T = [N.F.at(0, 1.15), N.F.at(N.len, 1.15)], a = E.F.at(h, 1.15), d = Wt.F.at(h, 1.15); B.extrude({ outer: [[T[0][0] - 1, T[0][1] + 1], [T[1][0] + 1, T[1][1] + 1], [d[0] + 1, d[1]], [a[0] - 1, a[1]]], holes: [] }, NY.top - 0.5, NY.top, '#5f564f'); for (const W of [E, Wt]) { W.box(h - 0.12, h + 0.12, NY.cove, NY.top, -0.5, 1.15, DB); W.box(h - 0.12, h + 0.12, 0, NY.two, -0.5, 0.5, DB); } }
  ctx.dynamic?.push(dress.build()); return { top: NY.top, solid: 58 };
}

// --- the Reliance ---------------------------------------------------------------------------------------------------------------
const CR = '#e6dfca', CL = '#f3eedf', CD = '#b9b09a', TF = '#4b5a55', GRN = '#5a4642', GRL = '#7d625b', SEA = { top: '#3f5a58', foot: '#9dbdb4' };
const LY = { base: 8.6, f: 3.95, cor: 59.95 };
const RE_R = pack(1024, 1024, { flat: [5, 3.95, 40], pier: [2, 3.95, 40], face: [3, 3.95, 44], faceB: [3, 3.95, 44], side: [1.4, 3.95, 44], sideB: [1.4, 3.95, 44], shop: [5, 3.4, 34, 4], shop2: [5, 3.4, 34, 4], frieze: [5, 1.6, 34], stone: [2, 4, 20], ...paneR('w', 4.2, 2.7, 34) });
const span = (g, w) => { fill(g, CR, -1, -1, w + 2, 7); fill(g, CL, -1, 0.02, w + 2, 0.16); fill(g, CD, -1, 0.18, w + 2, 0.72); fill(g, CR, -1, 0.22, w + 2, 0.64); rosettes(g, 0, w, 0.54, 0.24, Math.max(2, Math.round(w / 0.62)), CL); fill(g, CL, -1, 0.9, w + 2, 0.14); fill(g, CL, -1, 3.78, w + 2, 0.17); };
const cream = (w, f) => (g, emit) => { if (emit) fill(g, '#000', -1, -1, 6, 7); else span(g, w); const m = 0.16; if (w > 2) chicagoIn(g, emit, m, w - 2 * m, f); else sashes(g, emit, { x: m, y: 1.08, w: w - 2 * m, h: 2.65, rows: 2, frame: TF, f, top: '#3f5a58', foot: '#9dbdb4' }); };
const chicagoIn = (g, emit, x, w, f) => { sashes(g, emit, { x, y: 1.08, w, h: 2.65, rows: 1, frame: TF, bar: 0.11, f, top: '#3f5a58', foot: '#9dbdb4' }); g.fillStyle = emit ? `rgba(0,0,0,0.35)` : 'rgba(240,236,220,0.5)'; for (const s of [0, 1]) { const a = s ? x + w - 0.11 : x + 0.11, b = s ? a - 0.75 : a + 0.75; g.beginPath(); g.moveTo(a, 3.6); g.lineTo(b, 3.6); g.lineTo(a, 1.6); g.closePath(); g.fill(); } }; // (a big pane, its curtains drawn aside)
const RE_P = {
  flat(g, emit) { if (!emit) { span(g, 5); fill(g, CD, 0.33, 1.02, 4.34, 2.76); } }, pier(g, emit) { if (emit) return; span(g, 2); fill(g, CR, -1, 0, 4, 4); for (const x of [0.35, 0.75, 1.15, 1.55]) { fill(g, CL, x, 0, 0.16, 4); fill(g, CD, x + 0.16, 0, 0.06, 4); } },
  face: cream(3, 0.75), faceB: cream(3, 0.2), side: cream(1.4, 0.5), sideB: cream(1.4, 0.15),
  shop(g, emit) { fill(g, emit ? '#000' : '#7a5a34', 0, 4, 5, 0.5); for (const x of [0.1, 2.55]) sashes(g, emit, { x, y: 4.5, w: 2.35, h: 2.8, rows: 1, frame: '#7a5a34', f: 0.8 }); }, shop2(g, emit) { fill(g, emit ? '#000' : '#7a5a34', 0, 4, 5, 0.5); for (const x of [0.1, 2.55]) sashes(g, emit, { x, y: 4.5, w: 2.35, h: 2.8, rows: 1, frame: '#7a5a34', f: 0.5 }); },
  frieze(g, emit) { if (emit) return; fill(g, CR, -1, -1, 8, 4); for (let k = 0; k < 10; k++) { fill(g, '#5a564c', 0.12 + k * 0.5, 0.5, 0.26, 0.6); fill(g, CL, 0.4 + k * 0.5, 0.3, 0.1, 1); } fill(g, CL, -1, 1.35, 8, 0.25); }, stone(g, emit) { if (!emit) fill(g, GRN, -1, -1, 4, 6); },
  wA: (g, e) => chicago(4.2, 2.7, 0.75, TF, SEA)(g, e), wB: (g, e) => chicago(4.2, 2.7, 0.14, TF, SEA)(g, e), wC: (g, e) => chicago(4.2, 2.7, 0.42, TF, SEA)(g, e),
};
function reliance(B, b, ctx) {
  const NW = [-178.1, 292.1], NE = [-151.2, 291.9], SE = [-151.1, 309.4], SW = [-178, 309.2], inn = [-165, 300], ring = [NW, NE, SE, SW], ys = steps(LY.base, LY.f, 13);
  const dress = new Dress({ name: 'reliance-dress', W: 1024, H: 1024, regions: RE_R, paint: RE_P, glow: 0.5, bg: CR });
  B.extrude({ outer: [[NW[0] + 0.1, NW[1] + 0.8], [NE[0] - 0.8, NE[1] + 0.8], [SE[0] - 0.8, SE[1] - 0.1], [SW[0] + 0.1, SW[1] - 0.1]], holes: [] }, 0, LY.cor + 0.8, '#8a857a', CR);
  for (const [p, q, plan] of [[NW, NE, [['f', 5.2], ['o', 5.6], ['f', 4.2], ['o', 5.6], ['f', 0]]], [NE, SE, [['f', 5.2], ['o', 5.8], ['f', 0]]]]) {
    const W = front(B, dress, p, q, inn), L = W.len, P = 0.75, used = plan.reduce((s, x) => s + x[1], 0) + 2 * P; let t = P;
    for (let j = 0; j < 13; j++) for (const [a, z] of [[0, P], [L - P, L]]) W.panel('pier', a, z, ys[j], ys[j + 1]);
    plan.forEach(([kind, w0], i) => {
      const w = w0 || L - used, c = t + w / 2;
      if (kind === 'f') grid(W, { t0: t, t1: t + w, n: 1, ys, region: 'flat', wins: [{ d: 0, w: w - 0.8, a: 1.1, b: 3.75 }], panes: ABC('w'), wall: CR, depth: 0.28, seed: i + L });
      else oriel(B, dress, W, c, w, 3.2, 1.05, ys, { face: ['face', 'faceB'], side: ['side', 'sideB'], trim: CL, foot: 0.7, head: 0.2, lip: 0.14, seed: i + 2 });
      t += w;
    });
    for (let j = 1; j < 13; j++) { let x = 0; for (const [a, z] of plan.reduce((A, [k, w0]) => { const w = w0 || L - used; if (k === 'f') A.push([x ? x : 0, x + w + (x ? 0 : P)]); x += w + (x ? 0 : P); return A; }, [])) W.box(a, Math.min(z, L), ys[j] - 0.06, ys[j] + 0.14, 0, 0.18, CL, { cast: false }); }
    // the street floors: dark granite piers, two-storey shop windows
    const n = Math.round(L / 5.8), bp = L / n; for (let i = 0; i < n; i++) { const c = (i + 0.5) * bp, H = rectPts(c, bp - 1, 0.001, 7.4); W.panel('stone', i * bp, (i + 1) * bp, 0, LY.base - 0.5, 0, [H], -0.7, GRN); shopFront(B, W, c, bp - 1, 0, 4, -0.5, { frame: '#7a5a34', door: i % 2 ? 1 : 0 }); W.pane(i % 2 ? 'shop' : 'shop2', rectPts(c, bp - 1, 4, 7.4), c, bp - 1, 4, 7.4, -0.5); W.box(i * bp - (i ? 0.4 : 0), i * bp + 0.4, 0, 7.6, 0, 0.26, GRL); } W.box(L - 0.4, L, 0, 7.6, 0, 0.26, GRL); W.box(0, L, 7.6, LY.base - 0.5, -0.6, 0.5, GRL);
    const m = Math.round(L / 5); for (let i = 0; i < m; i++) W.panel('frieze', (i * L) / m, ((i + 1) * L) / m, LY.cor, LY.cor + 1.6, 0.24); W.box(0, L, LY.cor + 0.2, LY.cor + 1.6, -0.8, 0.2, CR);
  }
  band(B, ring, 0.2, LY.base - 0.5, LY.base, CR, { skip: [2, 3] }); band(B, ring, 1.9, LY.cor + 1.6, LY.cor + 2.0, CL, { skip: [2, 3] }); B.extrude({ outer: ring, holes: [] }, LY.cor + 1.6, LY.cor + 1.98, '#8a857a', CL);
  ctx.dynamic?.push(dress.build()); return { top: LY.cor + 2, solid: 58 };
}
const entry = (id, wall, H, build, fam = 'stone') => [id, { id, wall, fam, H, noShops: true, build }];
export const LOOP_FRONTS = [entry(73706154, RB, RY.top, rookery, 'brick'), entry(124865455, MB, MY.roof, marquette, 'brick'), entry(73671128, DB, NY.top, monadnock, 'brick'), entry(124865461, CR, LY.cor + 2, reliance)];
