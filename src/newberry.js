// newberry.js — the Newberry Library (60 W Walton, Henry Ives Cobb, 1893; OSM way 144015996), drawn by id (signature.js) after
// photos: pink Connecticut granite on the north side of Washington Square. Five parts on Walton: a pavilion at each end, a
// taller-looking one in the middle, a set-back link either side of it. In the middle three great round doorways, stepped back
// between colonnettes; over the belt the two-storey arched windows, a small arcade, the bracketed cornice with its green
// copper cresting, the hipped slate roofs. The end pavilions turn the corners onto Clark and Dearborn; behind stands the plain
// brick book tower. Few carvings and smooth walls (the user's choice), nothing under ~0.2 m deep is a shape, the back is plain:
// openings near the street are cut, the rest painted (facade-kit.js). The sign over the door says only LIBRARY.
import * as THREE from 'three';
import { Dress, archPts, band, fill, moulding, rectPts, ringOut, sashes } from './facade-kit.js';
import { ABC, front, hash, pack } from './loop-kit.js';

const ID = 144015996;
const STONE = '#c8b2a8', LIGHT = '#dccbc1', BASE = '#b5a097', DARK = '#94807a', DEEP = '#6d5a54', COLUMN = '#b08a7e', FRAME = '#2f3a38', BRICK = '#9a7060', COPPER = '#6fb09a', SLATE = '#525966', SLATE_DK = '#454b57';
const HEDGE = '#4c6b41', IRON = '#26282d', GOLD = '#d9b45e', FLAG = '#2f4c80';
const Y = { belt: 9.6, mid: 10.2, str: 20.6, frieze: 25.4, cor: 27.3 }, HALL = 25, TOWER = 39;
const DOORS = [[-5.9, 4.4], [0, 4.8], [5.9, 4.4]], SPRING = 5.4, PAV = [-5.3, 0, 5.3]; // the doorways' middles and widths; a pavilion's arches
const BW = { w: 1.9, y0: 2.7, y1: 7.7 }; // a base window
const o = { cast: false };

// --- the paint -------------------------------------------------------------------------------------------------------------
const UP = Y.cor - Y.belt, REGION = pack(2048, 1024, {
  pav: [24, UP, 30, Y.belt], link: [15.7, UP, 30, Y.belt], arch: [3.2, 9.2, 46, Y.mid], archB: [3.2, 9.2, 46, Y.mid], tall: [2, 8.2, 44, Y.mid], tallB: [2, 8.2, 44, Y.mid],
  bwA: [BW.w, 5, 42], bwB: [BW.w, 5, 42], bwC: [BW.w, 5, 42], order: [4.8, 7.4, 44, 0.45], twin: [3.3, 6.7, 52, 0.45], door: [3.7, 6.9, 60, 0.45],
});
const arc = (g, x, ys, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, ys, r, 0, Math.PI * 2); g.fill(); };
const LINE = 'rgba(70,46,36,0.55)';
/** A round-headed window's painted glass, w wide about x, y0 to its springing ys, a sash bar down it and one at the springing. */
function light(g, emit, x, w, y0, ys, f) {
  const r = w / 2; g.save(); g.beginPath(); g.moveTo(x - r, y0); g.lineTo(x + r, y0); g.lineTo(x + r, ys); g.arc(x, ys, r, 0, Math.PI); g.closePath(); g.clip();
  sashes(g, emit, { x: x - r, y: y0, w, h: ys + r - y0, cols: 2, rows: 1, frame: FRAME, bar: 0.09, f }); fill(g, emit ? '#000' : FRAME, x - r, ys - 0.05, w, 0.09); g.restore();
}
/** The voussoirs round an arch's head: one pale ring, a line either side. */
function ring(g, x, ys, r, d) { g.strokeStyle = LIGHT; g.lineWidth = d; g.beginPath(); g.arc(x, ys, r + d / 2, 0, Math.PI); g.stroke(); g.strokeStyle = LINE; g.lineWidth = 0.05; for (const k of [r + d, r + 0.03]) { g.beginPath(); g.arc(x, ys, k, 0, Math.PI); g.stroke(); } }
/** Slim round shafts at xs, y0 … y1: lit on one side, a plain cap and foot. */
function shafts(g, xs, y0, y1, w = 0.3) { for (const x of xs) { fill(g, DEEP, x - w / 2 - 0.05, y0, w + 0.1, y1 - y0); fill(g, COLUMN, x - w / 2, y0, w, y1 - y0); fill(g, LIGHT, x - w / 2 + 0.04, y0, w * 0.25, y1 - y0); fill(g, LIGHT, x - w / 2 - 0.06, y0, w + 0.12, 0.2); fill(g, LIGHT, x - w / 2 - 0.08, y1 - 0.35, w + 0.16, 0.35); } }
/** What every wall has over the arches: the string course, then the frieze and the cornice's brackets. */
function top(g, w) { moulding(g, -1, w + 1, Y.str - 0.15, Y.str + 0.15, LIGHT); moulding(g, -1, w + 1, Y.frieze - 0.35, Y.frieze, LIGHT); fill(g, DARK, -1, Y.frieze + 0.05, w + 2, 2); const n = Math.round(w / 1.1); for (let k = 0; k <= n; k++) fill(g, LIGHT, (k * w) / n - 0.17, Y.frieze + 0.3, 0.34, 1.6); }
const bigArch = (lit) => (g, emit) => { // two storeys of a pavilion's window: square lights below, round ones and a small rose above
  if (!emit) fill(g, DARK, -1, 9, 6, 12);
  for (const s of [-1, 1]) {
    const x = 1.6 + s * 0.78; sashes(g, emit, { x: x - 0.6, y: 10.3, w: 1.2, h: 2.7, cols: 2, rows: 1, frame: FRAME, f: lit ? 0.7 : 0.12 }); sashes(g, emit, { x: x - 0.6, y: 13.15, w: 1.2, h: 0.85, rows: 1, frame: FRAME, f: lit ? 0.7 : 0.12 });
    if (!emit) fill(g, STONE, x - 0.66, 14.15, 1.32, 1.5);
    light(g, emit, x, 1.2, 15.8, 17.3, lit ? 0.25 : 0.65);
  }
  if (!emit) shafts(g, [1.6], 10.2, 17.3, 0.26); arc(g, 1.6, 18.35, 0.42, emit ? '#5a4020' : LIGHT); arc(g, 1.6, 18.35, 0.3, emit ? '#7a5a30' : '#46525c');
};
const linkArch = (lit) => (g, emit) => {
  if (!emit) fill(g, DARK, -1, 9, 4, 11);
  sashes(g, emit, { x: 0.12, y: 10.3, w: 1.76, h: 2.7, cols: 2, rows: 1, frame: FRAME, f: lit ? 0.7 : 0.15 }); sashes(g, emit, { x: 0.12, y: 13.15, w: 1.76, h: 0.85, cols: 2, rows: 1, frame: FRAME, f: lit ? 0.7 : 0.15 });
  if (!emit) fill(g, STONE, 0.1, 14.15, 1.8, 1.3); light(g, emit, 1, 1.76, 15.6, 17.4, lit ? 0.2 : 0.6);
};
const baseWin = (f) => (g, emit) => { sashes(g, emit, { y: 0, w: BW.w, h: 3.2, cols: 2, rows: 1, frame: FRAME, f }); sashes(g, emit, { y: 3.65, w: BW.w, h: 1.35, cols: 2, rows: 1, frame: FRAME, f }); };
const PAINT = {
  pav(g, emit) { // a pavilion over the belt
    if (!emit) { fill(g, STONE, -1, 8, 27, 21); for (const c of PAV) { ring(g, 12 + c, 17.6, 1.6, 0.75); shafts(g, [12 + c - 1.85, 12 + c + 1.85], Y.mid, 17.6); } top(g, 24); }
    for (let k = 0; k < 8; k++) { const x = 12 + (k - 3.5) * 1.75; if (!emit) { ring(g, x, 23.3, 0.55, 0.28); fill(g, DEEP, x - 0.56, 21, 1.12, 2.35); } light(g, emit, x, 1.0, 21, 23.3, hash(k, 3) < 0.5 ? 0.6 : 0.1); }
    if (!emit) shafts(g, Array.from({ length: 9 }, (_, k) => 12 + (k - 4) * 1.75), 21, 23.3, 0.24);
  },
  link(g, emit) { // a link: five bays between tall shafts, a row of square windows
    const p = 15.7 / 5; if (!emit) { fill(g, STONE, -1, 8, 18, 21); for (let k = 0; k < 5; k++) ring(g, (k + 0.5) * p, 17.2, 1, 0.3); shafts(g, [0.35, p, 2 * p, 3 * p, 4 * p, 15.35], Y.mid, 18.9, 0.42); moulding(g, -1, 17, 18.9, 19.2, LIGHT); top(g, 15.7); }
    for (let k = 0; k < 10; k++) { const x = (k + 0.5) * (p / 2) - 0.5; if (!emit) fill(g, DEEP, x - 0.08, 21.1, 1.16, 3.2); sashes(g, emit, { x, y: 21.1, w: 1, h: 3.1, rows: 2, frame: FRAME, f: hash(k, 8) < 0.45 ? 0.65 : 0.1 }); }
  },
  arch: bigArch(true), archB: bigArch(false), tall: linkArch(true), tallB: linkArch(false),
  bwA: baseWin(0.75), bwB: baseWin(0.12), bwC: baseWin(0.45),
  order(g, emit) { // a doorway's inner step: a pair of shafts each side, plain rounds over them (drawn from the middle: x = 2.4)
    if (emit) return; fill(g, STONE, -1, -1, 7, 10); g.strokeStyle = LINE; g.lineWidth = 0.05; for (const r of [1.68, 1.86, 2.04, 2.22]) { g.beginPath(); g.arc(2.4, SPRING, r, 0, Math.PI); g.stroke(); }
  },
  twin(g, emit) { // beside the door: two windows and their round heads, a small rose, over a plain foot
    if (!emit) fill(g, STONE, -1, -1, 6, 10);
    for (const s of [-1, 1]) { const x = 1.65 + s * 0.72; if (!emit) fill(g, DEEP, x - 0.54, 2.3, 1.08, 2.75); sashes(g, emit, { x: x - 0.48, y: 2.3, w: 0.96, h: 2.7, rows: 1, frame: FRAME, f: 0.75 }); light(g, emit, x, 0.86, 5.4, 5.5, 0.6); }
    if (!emit) { shafts(g, [1.65], 2.1, 5.2, 0.26); moulding(g, -1, 5, 1.95, 2.15, LIGHT); } arc(g, 1.65, 6.35, 0.36, emit ? '#000' : LIGHT); arc(g, 1.65, 6.35, 0.25, emit ? '#6a4c26' : '#3c4650');
  },
  door(g, emit) { // the door: bronze and glass under the sign, a plain round of stone over it
    if (!emit) { fill(g, LIGHT, -1, -1, 6, 10); moulding(g, -1, 5, 5.05, 5.4, LIGHT); }
    const x0 = 0.35, w = 3; fill(g, emit ? '#000' : '#1d2023', x0, 0, w, 4.8);
    for (let k = 0; k < 4; k++) fill(g, emit ? '#ffd28c' : '#46525c', x0 + 0.12 + k * 0.71, 0.75, 0.62, 2.45); for (const s of [-1, 1]) fill(g, emit ? '#000' : GOLD, 1.85 + s * 0.13 - 0.03, 1.4, 0.06, 0.75);
    fill(g, emit ? '#000' : GOLD, x0, 3.35, w, 0.07);
    g.save(); g.translate(1.85, 4.08); g.scale(0.0062, -0.0062); g.font = '600 100px Optima, "Palatino Linotype", Georgia, serif'; g.letterSpacing = '0.08em'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = emit ? '#ffe0a0' : GOLD; g.fillText('LIBRARY', 4, 4); g.restore();
  },
};

// --- the walls ---------------------------------------------------------------------------------------------------------------
/** The belt course up: the painted wall with its tall arched windows cut (middles cs, w wide, springing ys, tops y1). */
function upper(W, region, cs, w, ys, y1, panes, seed) {
  const c = W.len / 2, mw = REGION[region].mw, holes = cs.map((d) => archPts(c + d, w, Y.mid, ys, 8));
  W.skin(region, (t, y) => [region === 'link' ? (t / W.len) * mw : t - c + mw / 2, y], rectPts(c, W.len, Y.belt, Y.cor), holes, -0.5, 0, STONE, { edges: false });
  cs.forEach((d, i) => W.pane(panes[hash(i, seed) < 0.5 ? 0 : 1], holes[i], c + d, w, Y.mid, y1, -0.5));
}
/** The rough base: plain stone with deep windows at c + ds, a stone bar across each. */
function base(W, ds, seed) {
  const c = W.len / 2, holes = ds.map((d) => rectPts(c + d, BW.w, BW.y0, BW.y1));
  W.slab(rectPts(c, W.len, 0, Y.belt), holes, -0.55, 0, BASE, { edges: false });
  ds.forEach((d, i) => { W.pane(ABC('bw')[Math.floor(hash(i, seed, 2) * 3)], holes[i], c + d, BW.w, BW.y0, BW.y1, -0.55); W.box(c + d - BW.w / 2, c + d + BW.w / 2, BW.y0 + 3.2, BW.y0 + 3.65, -0.5, -0.02, BASE, o); });
}
/** The middle's street floor: the three round doorways, their piers, the steps, the flag. */
function entrance(B, W, ctx) {
  const c = W.len / 2, y0 = 0.45, holes = DOORS.map(([d, w]) => archPts(c + d, w, y0, SPRING, 14));
  W.slab(rectPts(c, W.len, 0, Y.belt), holes, -0.5, 0, BASE, { edges: false });
  DOORS.forEach(([d, w], i) => {
    const t = c + d, w1 = w - 1.1, H = archPts(t, w1, y0, SPRING, 12);
    W.archivolt(t, w, SPRING, d ? 0.62 : 0.58, 0, 0.24, LIGHT, 14);
    W.skin('order', (x, y) => [x - t + 2.4, y], holes[i], [H], -1.05, -0.5, STONE, { edges: false });
    for (const s of [-1, 1]) for (const k of [0.14, 0.41]) W.geo(SHAFT, t + s * (w / 2 - k), 1.9, -0.44, COLUMN, o, [0.105, SPRING - 2.35, 0.14]); // (the shafts, half round)
    for (const s of [-1, 1]) { const m = t + s * (w / 2 - 0.27); W.box(m - 0.28, m + 0.28, y0, 1.9, -0.6, -0.18, LIGHT, o); W.box(m - 0.28, m + 0.28, SPRING - 0.45, SPRING, -0.6, -0.22, LIGHT, o); }
    const r = d ? 'twin' : 'door', q = REGION[r]; W.skin(r, (x, y) => [x - t + q.mw / 2, y - y0 + (d ? y0 : 0)], H, [], null, -1.05);
  });
  // the piers between and beside the arches: pale shafts on a foot, a plain cap at the springing
  const [L, M, R] = DOORS.map(([d, w]) => [c + d - w / 2, c + d + w / 2]);
  for (const [a, z] of [[L[0] - 0.75, L[0]], [L[1], M[0]], [M[1], R[0]], [R[1], R[1] + 0.75]]) { W.box(a, z, y0, SPRING - 0.45, 0, 0.2, LIGHT, o); W.box(a - 0.02, z + 0.02, SPRING - 0.45, SPRING, 0, 0.34, LIGHT, o); W.box(a - 0.05, z + 0.05, 0, 1.9, 0, 0.42, LIGHT); }
  // the steps, three of them, between two stone blocks
  const a = c - 9.4, z = c + 9.4; for (let k = 0; k < 3; k++) W.box(a, z, 0, 0.45 - k * 0.1, k ? 0.75 + (k - 1) * 0.4 : -1.05, 0.75 + k * 0.4, LIGHT, k ? o : undefined);
  for (const s of [-1, 1]) { const t = c + s * 10; W.box(t - 0.5, t + 0.5, 0, 1.7, 0, 1.5, STONE); W.box(t - 0.6, t + 0.6, 1.7, 1.95, 0, 1.6, LIGHT); ctx.world?.addPolygon?.([[-0.5, 0], [0.5, 0], [0.5, 1.5], [-0.5, 1.5]].map(([x, n]) => W.F.at(t + x, n))); }
  ctx.keepClear?.push({ poly: [[a - 1.2, 0], [z + 1.2, 0], [z + 1.2, 2.4], [a - 1.2, 2.4]].map(([t, n]) => W.F.at(t, n)) });
  // a plain blue flag on a pole over the door
  const P = [W.at(c, 9.9, 0.2), W.at(c, 12.9, 2.7)], at = (k, dy) => [P[0][0] + (P[1][0] - P[0][0]) * k, P[0][1] + (P[1][1] - P[0][1]) * k - dy, P[0][2] + (P[1][2] - P[0][2]) * k];
  B.beam(...P[0], ...P[1], 0.09, IRON, o); for (const s of [-1, 1]) B.face(at(0.36, 0), at(0.97, 0), at(0.97, 2.1), at(0.36, 1.7), [W.F.tx * s, 0, W.F.tz * s], FLAG);
}
const SHAFT = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true, -Math.PI / 2, Math.PI).translate(0, 0.5, 0);

/** The hipped slate roofs, in the frame F of the whole front (t along it, n out of it): a long one from t0 to t1, its eaves
 *  at n = ns and nn, and a cross hip over each pavilion [a, z], its front eaves at nf, running back into it. */
function roofs(B, F, [t0, t1], ns, nn, nf, pavs) {
  const y = Y.cor + 0.1, k = 0.58, run = (ns - nn) / 2, h = run * k, nm = (ns + nn) / 2, at = ([t, v, n]) => { const [x, z] = F.at(t, n); return [x, v, z]; };
  const up = (P, t, n) => { const l = Math.hypot(t, 1, n); B.face(...(P.length < 4 ? [...P, P[2]] : P).map(at), [(F.tx * t + F.nx * n) / l, 1 / l, (F.tz * t + F.nz * n) / l], t ? SLATE_DK : SLATE, { cast: true }); }; // (the side slopes a shade darker: from above the light alone hardly tells them apart)
  const A = [t0 + run, y + h, nm], Z = [t1 - run, y + h, nm], sw = [t0, y, ns], se = [t1, y, ns], nw = [t0, y, nn], ne = [t1, y, nn];
  up([sw, se, Z, A], 0, k); up([nw, ne, Z, A], 0, -k); up([sw, nw, A], -k, 0); up([se, ne, Z], k, 0);
  for (const [a, z] of pavs) {
    const c = (a + z) / 2, half = (z - a) / 2, ph = Math.min(half * k, h - 0.05), s = ph / half, top = [c, y + ph, nf - half], back = [c, y + ph, ns - ph / k];
    up([[a, y, nf], [z, y, nf], top], 0, s); up([[a, y, nf], top, back, [a, y, ns]], -s, 0); up([[z, y, nf], top, back, [z, y, ns]], s, 0);
  }
}

function newberry(B, b, ctx) {
  const P = b.o, SW = P[36], NW = P[37], NE = P[26], SE = P[27], inn = [-360, -1586];
  // the front from Clark to Dearborn, up Dearborn, along the back, down Clark
  const S = [36, 35, 34, 33, 32, 31, 30, 29, 28, 27].map((i) => P[i]), ring = [...S, NE, [-336.3, -1595.7], [-336.3, -1601.1], P[0], P[38], NW];
  const dress = new Dress({ name: 'newberry-dress', W: 2048, H: 1024, regions: REGION, paint: PAINT, glow: 0.5, bg: STONE }), W = (p, q) => front(B, dress, p, q, inn);
  const nBack = [10, 11, 12, 13, 14]; // (the ring's edges at the back: plain walls, no mouldings)
  // the body, drawn in behind the cut walls; the back's windows from the facade shader
  const small = ringOut(ring, -1.15), body = small.map((p, i) => (i >= 10 ? [p[0], ring[i][1]] : p));
  B.building({ outer: body, holes: [] }, 0, Y.cor, STONE, { style: 1, color: '#59646e' }, DARK);
  B.building({ outer: TOWER_RING(P), holes: [] }, 0, TOWER, BRICK, { style: 0, color: BRICK }, DARK);
  band(B, TOWER_RING(P), 0.18, TOWER - 1.2, TOWER + 0.5, LIGHT);
  B.building({ outer: [P[23], P[24], P[25], [-336.3, -1595.7]], holes: [] }, 0, 5, BASE, { style: 0, color: BASE }, DARK);
  // the street walls
  const pavilion = (w, seed) => { base(w, PAV, seed); upper(w, 'pav', PAV, 3.2, 17.6, 19.4, ['arch', 'archB'], seed); };
  for (let i = 0; i < S.length - 1; i++) {
    let w = W(S[i], S[i + 1]);
    if (w.len < 5) { const e = i === 1 ? S[0] : i === 7 ? S[9] : S[i === 3 ? 5 : 4]; w = front(B, dress, S[i], S[i + 1], [e[0], e[1] - 1]); w.slab(rectPts(w.len / 2, w.len, 0, Y.belt), [], 0, 0, BASE, { edges: false }); w.slab(rectPts(w.len / 2, w.len, Y.belt, Y.cor), [], 0, 0, STONE, { edges: false }); continue; } // (a pavilion's flank)
    if (i === 4) { entrance(B, w, ctx); upper(w, 'pav', PAV, 3.2, 17.6, 19.4, ['arch', 'archB'], 4); continue; }
    if (i === 0 || i === 8) { pavilion(w, i); continue; }
    const p = w.len / 5, ds = [-2, -1, 0, 1, 2].map((k) => k * p); base(w, ds, i); upper(w, 'link', ds, 2, 17.2, 18.4, ['tall', 'tallB'], i);
    // a low clipped hedge in the forecourt before the link
    w.box(0.4, w.len - 0.4, 0, 1.05, 0.5, 2.3, HEDGE); ctx.world?.addPolygon?.([[0.4, 0], [w.len - 0.4, 0], [w.len - 0.4, 2.3], [0.4, 2.3]].map(([t, n]) => w.F.at(t, n)));
  }
  pavilion(W(SE, NE), 21); pavilion(W(NW, SW), 22);
  // the mouldings round the street sides, the cornice and its copper cresting
  for (const [d, y0, y1, c] of [[0.3, Y.belt - 0.1, Y.belt + 0.4, LIGHT], [1.05, Y.cor - 0.35, Y.cor + 0.1, STONE], [1.12, Y.cor + 0.1, Y.cor + 0.45, COPPER]]) band(B, ring, d, y0, y1, c, { skip: nBack });
  const e = 1.05, F = W(SW, SE).F, t = (q) => (q[0] - F.x) * F.tx + (q[1] - F.z) * F.tz;
  roofs(B, F, [-e, F.len + e], e - 3, -23.7 - e, e, [[-e, t(P[35]) + e], [t(P[32]) - e, t(P[31]) + e], [t(P[28]) - e, F.len + e]]);
  ctx.dynamic?.push(dress.build());
  return { top: Y.cor, solid: HALL, boxes: [{ ring: TOWER_RING(P), top: TOWER }] };
}
/** The book tower's own outline: the bake's, its round stair turrets and all, closed along the library's back wall. */
const TOWER_RING = (P) => P.slice(0, 23);
export const NEWBERRY = [[ID, { id: ID, wall: STONE, fam: 'stone', H: TOWER, noShops: true, build: newberry }]];
