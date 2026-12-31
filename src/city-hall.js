// city-hall.js — City Hall and the County Building (Holabird & Roche, 1911; OSM ways 108240964 and 108240968), the one granite
// block between LaSalle, Randolph, Clark and Washington, drawn by id (signature.js) after photos: a two-storey base close to
// the kerb, over it the giant Corinthian columns, seven storeys tall, all the way round between solid corners, dark metal
// window bays deep behind them; the wreathed entablature, the great cornice, the attic. Three bronze doorways between carved
// reliefs in the middle of the LaSalle and Clark fronts. City Hall's entry draws the whole block; the county's only its body.
import { Dress, band, brackets, carved, eggs, fill, garland, moulding, rectPts, sashes, wreath } from './facade-kit.js';
import { ABC, LINE, SOFT, doors, front, giant, grid, lamp, pack, paneR, panes } from './loop-kit.js';

const CITY = 108240964, COUNTY = 108240968;
const GRAN = '#ddd8cd', LIGHT = '#ece8de', DARK = '#b5aea1', METAL = '#3c4240', METAL_LT = '#5d665f', ROOF = '#8d887e';
const Y = { base: 12.6, col: 13.3, ent: 36.4, cor: 41, attic: 42.4, top: 46.6 }, PAV = 8.7, BACK = -1.75;
const REGION = pack(1024, 1024, {
  dent: [5.5, 0.6, 34],   base: [5.6, 12.6, 30], pav: [8.7, 23.1, 18], stackA: [5, 23.1, 28], stackB: [5, 23.1, 28], ent: [5.6, 4.6, 34], attic: [5.6, 4.2, 30], relief: [1.7, 3.6, 56], door: [3.3, 5.2, 42], ...paneR('w', 3, 3.8, 34), ...paneR('n', 1.9, 2.9, 34),
});
const stack = (seed) => (g, emit) => { // a bay of dark metal and glass behind the columns, six floors of it
  fill(g, emit ? '#000' : METAL, -1, -1, 8, 26);
  for (let k = 0; k < 6; k++) { const y = 0.7 + k * 3.75; for (let i = 0; i < 3; i++) sashes(g, emit, { x: 0.35 + i * 1.46, y, w: 1.38, h: 2.55, rows: 2, frame: METAL, f: [0.75, 0.15, 0.5, 0.65, 0.1][(k * 3 + i + seed) % 5], blind: (k + i + seed) % 4 ? 0 : 0.4 }); if (!emit) { fill(g, METAL_LT, 0.3, y + 2.72, 4.4, 0.1); fill(g, METAL_LT, 0.3, y + 3.42, 4.4, 0.1); for (let i = 0; i < 3; i++) { g.strokeStyle = METAL_LT; g.lineWidth = 0.06; g.strokeRect(0.5 + i * 1.46, y + 2.9, 1.08, 0.42); } } }
};
const PAINT = {
  dent: brackets(5, 5.5, 0.6, LIGHT, '#b9b2a4'),
  base(g, emit) { if (emit) return; const c = 2.8; fill(g, GRAN, -1, -1, 9, 15); fill(g, DARK, -1, -1, 9, 1.75); moulding(g, -1, 7, 0.75, 0.95, LIGHT); fill(g, SOFT, c - 1.75, 1.0, 3.5, 4.1); fill(g, LIGHT, c - 1.68, 4.85, 3.36, 0.34); moulding(g, -1, 7, 5.75, 6.25, LIGHT); fill(g, SOFT, c - 1.75, 6.5, 3.5, 5); fill(g, LIGHT, c - 1.75, 11.0, 3.5, 0.45); moulding(g, -1, 7, 11.95, 12.6, LIGHT); },
  pav(g, emit) { if (emit) return; fill(g, GRAN, -1, -1, 12, 26); fill(g, SOFT, 0.5, 0.5, 0.05, 22); fill(g, SOFT, 8.15, 0.5, 0.05, 22); for (let k = 0; k < 6; k++) { const y = 0.7 + k * 3.75; fill(g, LIGHT, 2.95, y - 0.3, 2.8, 0.24); fill(g, SOFT, 3.15, y - 0.06, 2.4, 3.2); fill(g, LIGHT, 3.05, y + 2.98, 2.6, 0.22); } },
  stackA: stack(0), stackB: stack(2),
  ent(g, emit) { if (emit) return; fill(g, GRAN, -1, -1, 9, 7); moulding(g, -1, 7, 0.0, 0.5, LIGHT); fill(g, SOFT, -1, 0.95, 9, 0.05); moulding(g, -1, 7, 1.35, 1.55, LIGHT); wreath(g, 2.8, 2.75, 0.62); garland(g, 0, 2.0, 3.05, 0.45, 0.11, LIGHT); garland(g, 3.6, 5.6, 3.05, 0.45, 0.11, LIGHT); eggs(g, 0, 5.6, 4.05, 4.45, 0.35); },
  attic(g, emit) { fill(g, emit ? '#000' : GRAN, -1, -1, 9, 7); if (!emit) { fill(g, DARK, 0.7, 0.7, 4.2, 2.2); moulding(g, -1, 7, 3.6, 4.2, LIGHT); } for (let i = 0; i < 3; i++) sashes(g, emit, { x: 0.85 + i * 1.35, y: 0.9, w: 1.2, h: 1.8, rows: 2, frame: METAL, f: i === 1 ? 0.5 : 0.2 }); },
  relief(g, emit) { // a robed figure holding a sheaf, in a sunk panel
    if (emit) return; fill(g, LIGHT, -1, -1, 4, 6); fill(g, DARK, 0.1, 0.15, 1.5, 3.3); const S = (d) => carved(g, d, 0.05, LIGHT);
    S(() => { g.beginPath(); g.moveTo(0.42, 0.25); g.quadraticCurveTo(0.5, 1.3, 0.56, 2.3); g.quadraticCurveTo(0.85, 2.62, 1.12, 2.3); g.quadraticCurveTo(1.16, 1.2, 1.32, 0.25); g.closePath(); }); S(() => { g.beginPath(); g.arc(0.86, 2.86, 0.25, 0, Math.PI * 2); });
    S(() => { g.beginPath(); g.moveTo(1.08, 2.25); g.lineTo(1.42, 1.6); g.lineTo(1.28, 1.5); g.lineTo(0.98, 1.95); g.closePath(); }); S(() => { g.beginPath(); g.ellipse(1.42, 1.9, 0.12, 0.72, -0.1, 0, Math.PI * 2); }); g.strokeStyle = LINE; g.lineWidth = 0.03; for (const x of [0.66, 0.86, 1.06]) { g.beginPath(); g.moveTo(x, 0.3); g.lineTo(0.8 + (x - 0.86) * 0.6, 1.8); g.stroke(); }
  },
  door(g, emit) { doors(g, emit, 3.3, 5.2, 4); if (!emit) { fill(g, '#8a6a34', 0, 3.75, 3.3, 0.12); eggs(g, 0.1, 3.2, 2.56, 2.7, 0.2); } },
  ...panes('w', { w: 3, h: 3.8, cols: 2, rows: 2, frame: METAL, bar: 0.13 }), ...panes('n', { w: 1.9, h: 2.9, cols: 2, rows: 2, frame: METAL, bar: 0.1 }),
};
function street(W, n, entrance) {
  const L = W.len, p = (L - PAV * 2) / n, wins = [{ d: 0, w: 3, a: 1.1, b: 4.85 }, { d: 0, w: 3, a: 6.75, b: 11 }], mid = (n - 1) / 2, bay = (t0, t1, k) => grid(W, { t0, t1, n: k, ys: [0, Y.base], region: 'base', wins, panes: ABC('w'), wall: GRAN, sill: LIGHT, seed: k, flat: 6 });
  bay(0, PAV, 1); bay(L - PAV, L, 1);
  if (!entrance) bay(PAV, L - PAV, n);
  else {
    const a = PAV + (mid - 1) * p, z = a + 3 * p; bay(PAV, a, mid - 1); bay(z, L - PAV, mid - 1);
    for (let i = 0; i < 3; i++) {
      const x = a + i * p, c = x + p / 2, D = rectPts(c, 3.3, 0.001, 5.2), H = rectPts(c, 3, 7, 11);
      W.panel('base', x, x + p, 0, Y.base, 0, [D, H], -1.1, GRAN); W.pane('door', D, c, 3.3, 0, 5.2, -0.95); W.pane('wA', H, c, 3, 7, 11);
      W.slab([[c - 2.05, 0], [c - 1.68, 0], [c - 1.68, 5.25], [c + 1.68, 5.25], [c + 1.68, 0], [c + 2.05, 0], [c + 2.05, 5.75], [c - 2.05, 5.75]], [], 0, 0.4, LIGHT); W.box(c - 2.3, c + 2.3, 5.75, 6.3, 0, 0.75, LIGHT); W.dentils(c - 2.1, c + 2.1, 5.45, 5.75, 0.4, 0.62, 0.6, LIGHT);
    }
    for (let i = 0; i <= 3; i++) { const t = a + i * p, w = 0.62; W.panel('relief', t - w, t + w, 1.5, 4.6, 0.2); W.sill(t - w, t + w, 1.25, 1.5, 0, 0.34, LIGHT); W.sill(t - w, t + w, 4.6, 4.85, 0, 0.34, LIGHT); }
    for (const t of [a - 1.2, z + 1.2]) lamp(W, t, 3.6, 0, 0.3);
  }
  // the columns before their deep metal bays, between the solid corners
  for (const t of [0, L - PAV]) { const c = t + PAV / 2, H = [...Array(6)].map((_, k) => rectPts(c, 1.9, Y.col + 0.7 + k * 3.75, Y.col + 3.6 + k * 3.75)); W.panel('pav', t, t + PAV, Y.col, Y.ent, 0); H.forEach((h, k) => W.pane('n' + 'ABC'[(k * 2 + (t ? 1 : 0)) % 3], h, c, 1.9, Y.col + 0.7 + k * 3.75, Y.col + 3.6 + k * 3.75, 0.03)); }
  for (const t of [PAV, L - PAV]) W.slab([[t - 0.01, Y.col], [t + 0.01, Y.col], [t + 0.01, Y.ent], [t - 0.01, Y.ent]], [], BACK, 0, GRAN, { front: false });
  for (let i = 0; i < n; i++) W.panel(i % 2 ? 'stackA' : 'stackB', PAV + i * p, PAV + (i + 1) * p, Y.col, Y.ent, BACK);
  for (let i = 1; i < n; i++) giant(W, PAV + i * p, -0.3, Y.col, Y.ent, 1.08, GRAN, LIGHT);
  for (const t of [PAV + 0.55, L - PAV - 0.55]) W.box(t - 0.55, t + 0.55, Y.col, Y.ent, BACK, -0.3, GRAN);
  const m = Math.round(L / 5.6); W.box(0, L, Y.ent, Y.cor, BACK - 0.6, 0.12, GRAN, { bottom: true });
  for (let i = 0; i < m; i++) { W.panel('ent', (i * L) / m, ((i + 1) * L) / m, Y.ent, Y.cor, 0.24); W.panel('attic', (i * L) / m, ((i + 1) * L) / m, Y.attic, Y.top, 0); }
  W.cove('dent', 0, L, Y.cor - 0.05, Y.cor + 0.55, 0.26, 1.2, 5.5);
}
const body = (B, b, west) => B.building({ outer: b.o.map(([x, z]) => [west ? (x < -494 ? x + 2.4 : x) : (x > -404.5 ? x - 2.4 : x), z < 156.5 ? z + 2.4 : z > 266.5 ? z - 2.4 : z]), holes: [] }, 0, Y.top - 0.4, GRAN, { style: 1, color: '#5b6472' }, ROOF);
function cityHall(B, b, ctx) {
  const NW = [-497.1, 156], SW = [-495.5, 267.8], NE = [-403.7, 154.9], SE = [-402.3, 266.8], inn = [-450, 211], ring = [NW, NE, SE, SW];
  const dress = new Dress({ name: 'city-hall-dress', W: 1024, H: 1024, regions: REGION, paint: PAINT, glow: 0.5, bg: GRAN });
  body(B, b, true);
  street(front(B, dress, NW, SW, inn), 17, true); street(front(B, dress, SE, NE, inn), 17, true); street(front(B, dress, NE, NW, inn), 13, false); street(front(B, dress, SW, SE, inn), 13, false);
  band(B, ring, 0.3, 5.8, 6.2, LIGHT); band(B, ring, 0.55, Y.base - 0.5, Y.base, LIGHT); band(B, ring, 0.9, Y.base, Y.col, LIGHT);
  band(B, ring, 1.6, Y.cor + 0.55, Y.cor + 1.0, LIGHT); band(B, ring, 1.95, Y.cor + 1.0, Y.attic, LIGHT); band(B, ring, 0.35, Y.top - 0.5, Y.top, LIGHT);
  for (const [p, q] of [[NW, SW], [SE, NE], [NE, NW], [SW, SE]]) { const W = front(B, dress, p, q, inn); W.box(0, W.len, Y.base, Y.col, BACK - 0.6, 0.05, LIGHT); W.box(0, W.len, Y.top - 0.5, Y.top, -2.6, 0.05, LIGHT); }
  ctx.dynamic?.push(dress.build());
  return { top: Y.top, solid: 44 };
}
const county = (B, b) => { body(B, b, false); return { top: Y.top, solid: 44 }; }; // (its fronts are drawn with City Hall's)
export const CITY_HALL = [[CITY, { id: CITY, wall: GRAN, fam: 'stone', H: Y.top, noShops: true, build: cityHall }], [COUNTY, { id: COUNTY, wall: GRAN, fam: 'stone', H: Y.top, noShops: true, build: county }]];
