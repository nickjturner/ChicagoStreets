// tribune-tower.js — Tribune Tower (435 N Michigan; Howells & Hood, 1925), after photos. The tower is an eight-sided shaft: broad
// faces of three window bays, canted corners of two, a great pier on each corner of the plan from the base to the sky. Over the
// top windows runs a pierced Gothic parapet; behind it the eight piers stand free and carry arched flying buttresses to the
// lantern, an octagon of tall windows with a smaller stage and a ring of pinnacles on top. East of it a slim annex half as high.
// At its foot, on Michigan, a deep round arch over carved tracery and the doors, under a row of three hooded balconies. The
// piers, buttresses, pinnacles and the arch are shapes; windows, tracery and carving are paint (facade-kit.js). No lettering.
import * as THREE from 'three';
import { Dress, archPts, fill, frameOn, moulding, rectPts, ringOut, sashes, wall } from './facade-kit.js';
import { front, hash, pack, shopFront } from './loop-kit.js';
import { HEIGHT_SCALE } from './mapData.js';

const STONE = '#ddd6c6', LIGHT = '#ebe5d7', DARK = '#bdb4a0', DEEP = '#8d8472', ROOF = '#b3ab9a', SLATE = '#5c6470', IRON = '#454b50', PANEL = '#74746c', GREEN = '#66715c', BRONZE = '#8a6a3c';
const H = 141 * HEIGHT_SCALE, Y = { shop: 4.2, bal: 12.6, base: 20, arch: H * 0.625, screen: H * 0.685, deck: H * 0.752, tip: H * 0.79, pier: H * 0.875, lantern: H * 0.905, top: H * 0.965 };
// the tower's middle, turn and half sizes; the corners cut from its base and from its shaft; the lantern's share of the shaft
const C = { x: 210, z: -514.5, rot: 0.03, a: 13.3, b: 15.3 }, SHAFT = { a: 12.6, b: 14.6, ca: 6, cb: 7 }, LAN = 0.5, TOP = 0.38, FREE = 0.88;
const at = (a, b) => [C.x + a * Math.cos(C.rot) + b * Math.sin(C.rot), C.z - a * Math.sin(C.rot) + b * Math.cos(C.rot)];
/** The shaft's eight corners, k times as far out as they are: from the west face's north end, round by the south. */
const octagon = (k = 1) => { const { a, b, ca, cb } = SHAFT; return [[-a, cb - b], [-a, b - cb], [ca - a, b], [a - ca, b], [a, b - cb], [a, cb - b], [a - ca, -b], [ca - a, -b]].map(([x, z]) => at(x * k, z * k)); };

// --- the paint -------------------------------------------------------------------------------------------------------------
const W3 = 12.9, W2 = 7.2, FL = 3.6, HEAD = Y.screen - Y.arch, SCR = Y.tip - Y.screen, LH = Y.lantern - Y.deck, TH = Y.top - Y.lantern;
const REGION = pack(1024, 1024, {
  w3A: [W3, FL * 4, 14], w3B: [W3, FL * 4, 14], w2A: [W2, FL * 4, 14], w2B: [W2, FL * 4, 14], head3: [W3, HEAD, 14], head2: [W2, HEAD, 14], scr3: [W3, SCR, 15], scr2: [W2, SCR, 15],
  lan: [6, LH, 16], top: [4.6, TH, 18], fly: [6, 6, 10], side: [5.9, Y.base, 25], mid: [11.6, Y.bal, 18], log: [11.6, 9.8, 28], door: [5.8, 10.4, 36], balc: [4, 1.4, 30], flag: [3, 1.8, 24],
});
/** A pointed or (round) round-headed opening's path, w wide about x, from y0 to its springing ys. */
const lancet = (g, x, w, y0, ys, round = false) => { g.beginPath(); g.moveTo(x - w / 2, y0); g.lineTo(x - w / 2, ys); if (round) g.arc(x, ys, w / 2, Math.PI, 0, true); else { g.quadraticCurveTo(x - w * 0.42, ys + w * 0.55, x, ys + w * 0.9); g.quadraticCurveTo(x + w * 0.42, ys + w * 0.55, x + w / 2, ys); } g.lineTo(x + w / 2, y0); g.closePath(); };
/** A pierced opening in stone: a lit edge, the shade in it. */
const pierced = (g, x, w, y0, ys, round) => { g.save(); g.translate(0.07, -0.07); g.fillStyle = LIGHT; lancet(g, x, w + 0.1, y0, ys, round); g.fill(); g.restore(); g.fillStyle = DEEP; lancet(g, x, w, y0, ys, round); g.fill(); };
/** A band of quatrefoils between two rails, one every `step` or so. */
const rail = (g, x0, x1, y0, y1, step) => {
  fill(g, STONE, x0, y0, x1 - x0, y1 - y0); const n = Math.max(1, Math.round((x1 - x0) / step)), s = (x1 - x0) / n, r = Math.min(s, y1 - y0) * 0.2, y = (y0 + y1) / 2;
  g.fillStyle = DEEP; for (let i = 0; i < n; i++) for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.beginPath(); g.arc(x0 + (i + 0.5) * s + u * r * 0.85, y + v * r * 0.85, r, 0, Math.PI * 2); g.fill(); }
  moulding(g, x0, x1, y1 - 0.25, y1, LIGHT); moulding(g, x0, x1, y0, y0 + 0.2, LIGHT);
};
/** Four floors of n bays: in each a tall dark strip, windows and iron panels by turns. */
const floors = (mw, n, seed) => (g, emit) => {
  const p = mw / n; if (!emit) fill(g, STONE, -1, -1, mw + 2, FL * 4 + 2);
  for (let i = 0; i < n; i++) { const x = i * p + 0.62, w = p - 1.24; if (!emit) fill(g, DARK, x - 0.14, -1, w + 0.28, FL * 4 + 2); if (!emit) fill(g, PANEL, x, -1, w, FL * 4 + 2);
    for (let j = 0; j < 4; j++) { const r = hash(i + 4 * j, seed, 7); sashes(g, emit, { x, y: j * FL + 1.1, w, h: 2.3, cols: 2, rows: 2, frame: IRON, bar: 0.12, f: r < 0.35 ? 0.75 : r < 0.5 ? 0.3 : 0.05, blind: r > 0.75 ? 0.4 : 0 }); if (!emit) fill(g, '#8a897e', x + 0.2, j * FL + 0.3, w - 0.4, 0.5); } }
};
/** The top floors: the strips run up to round heads. */
const heads = (mw, n) => (g, emit) => {
  const p = mw / n; if (!emit) fill(g, STONE, -1, -1, mw + 2, HEAD + 2);
  for (let i = 0; i < n; i++) { const c = (i + 0.5) * p, w = p - 1.24, ys = HEAD - w / 2 - 0.7; if (!emit) { g.fillStyle = LIGHT; lancet(g, c, w + 0.7, -1, ys, true); g.fill(); g.fillStyle = PANEL; lancet(g, c, w, -1, ys, true); g.fill(); }
    sashes(g, emit, { x: c - w / 2, y: 0.9, w, h: 2.3, cols: 2, rows: 2, frame: IRON, bar: 0.12, f: 0.5 });
    g.save(); lancet(g, c, w, 4, ys, true); g.clip(); sashes(g, emit, { x: c - w / 2, y: 4.1, w, h: HEAD - 4.4, cols: 2, rows: 2, frame: IRON, bar: 0.12, f: 0.6 }); g.restore(); }
};
/** The parapet: a pierced rail, tall lancets by twos in each bay, plain gablets over them. */
const screen = (mw, n) => (g, emit) => {
  if (emit) return; const p = mw / n; fill(g, STONE, -1, -1, mw + 2, SCR + 2); rail(g, -1, mw + 1, 0.2, 2.3, 1.2);
  for (let i = 0; i < n; i++) { const c = (i + 0.5) * p; for (const s of [-1, 1]) pierced(g, c + s * p * 0.19, p * 0.25, 3, Y.deck - Y.screen - 1.5); fill(g, LIGHT, c - p * 0.42, 2.5, 0.22, SCR); fill(g, LIGHT, c + p * 0.42 - 0.22, 2.5, 0.22, SCR); pierced(g, c, p * 0.2, Y.deck - Y.screen + 0.5, Y.deck - Y.screen + 1.2); }
};
const GLOW = '#4d3c22'; // (the floodlit stone of the lantern after dark)
const hood = (g, c, w, y) => { g.strokeStyle = LIGHT; g.lineWidth = 0.28; g.beginPath(); g.moveTo(c - w / 2, y); g.lineTo(c, y + w * 0.75); g.lineTo(c + w / 2, y); g.stroke(); };
/** A pair of tall windows under pointed heads, a carved canopy over them. */
const paired = (g, emit, c, w, y0, y1) => {
  if (!emit) { fill(g, DARK, c - w / 2 - 0.2, y0, w + 0.4, y1 - y0 + 0.9); fill(g, LIGHT, c - 0.14, y0, 0.28, y1 - y0 + 0.9); }
  for (const s of [-1, 1]) { const x = c + s * w * 0.26, q = w * 0.42; g.save(); lancet(g, x, q, y0, y1 - q * 0.6); g.clip(); sashes(g, emit, { x: x - q / 2, y: y0, w: q, h: y1 - y0 + 0.5, cols: 2, rows: 4, frame: IRON, bar: 0.1, f: 0.6 }); g.restore(); }
};
const PAINT = {
  w3A: floors(W3, 3, 1), w3B: floors(W3, 3, 5), w2A: floors(W2, 2, 2), w2B: floors(W2, 2, 8), head3: heads(W3, 3), head2: heads(W2, 2), scr3: screen(W3, 3), scr2: screen(W2, 2),
  lan(g, emit) { // a lantern wall: one great round-headed window in three lights, a pierced rail over it
    const ys = LH - 6.2; fill(g, emit ? GLOW : STONE, -1, -1, 8, LH + 2);
    if (!emit) { g.fillStyle = LIGHT; lancet(g, 3, 4.1, -1, ys, true); g.fill(); g.fillStyle = DARK; lancet(g, 3, 3.6, -1, ys, true); g.fill(); }
    g.save(); lancet(g, 3, 3.2, -1, ys, true); g.clip(); fill(g, emit ? '#ffcf86' : '#39424e', 0, -1, 6, LH + 2); const c = emit ? '#2a2012' : LIGHT;
    for (const x of [2.47, 3.53]) fill(g, c, x - 0.11, -1, 0.22, LH); for (let y = 1; y < LH; y += 3.1) fill(g, c, 0, y, 6, 0.28); g.restore();
    if (!emit) rail(g, -1, 7, LH - 3, LH, 1.5);
  },
  top(g, emit) { // the little stage on top: a pair of lancets, a rail
    fill(g, emit ? GLOW : STONE, -1, -1, 7, TH + 2);
    if (emit) { g.fillStyle = '#ffcf86'; for (const s of [-1, 1]) { lancet(g, 2.3 + s * 0.75, 1, 0.6, TH - 3.9); g.fill(); } } else { for (const s of [-1, 1]) pierced(g, 2.3 + s * 0.75, 1, 0.6, TH - 3.9); moulding(g, -1, 6, TH - 1.2, TH, LIGHT); }
  },
  fly(g, emit) { fill(g, emit ? '#2c2314' : STONE, -1, -1, 8, 8); if (!emit) moulding(g, -1, 7, 5.1, 5.6, LIGHT); },
  side(g, emit) { // a side bay of the base: over the shop, a wide window, a pair, then tall ones on a balcony
    const c = 2.95; if (!emit) { fill(g, STONE, -1, -1, 8, 22); fill(g, GREEN, c - 2.05, Y.shop - 0.1, 4.1, 0.55); for (let k = 0; k < 10; k++) fill(g, '#828c74', c - 1.95 + k * 0.4, Y.shop, 0.2, 0.55); }
    if (!emit) for (const [w, y, h] of [[3.1, 5.9, 2.4], [3.3, 9.6, 2.1]]) { fill(g, DARK, c - w / 2 - 0.12, y - 0.1, w + 0.24, h + 0.25); }
    sashes(g, emit, { x: c - 1.55, y: 5.9, w: 3.1, h: 2.4, cols: 6, rows: 3, frame: IRON, bar: 0.08, f: 0.6 });
    for (const s of [-1, 1]) sashes(g, emit, { x: c + s * 0.95 - 0.7, y: 9.6, w: 1.4, h: 2.1, cols: 3, rows: 3, frame: IRON, bar: 0.08, f: s > 0 ? 0.6 : 0.1 });
    paired(g, emit, c, 3.5, 13.4, 17); if (!emit) for (const s of [-1, 1]) hood(g, c + s * 0.9, 1.7, 17.2); 
  },
  mid(g, emit) { // the middle of the side streets' fronts: three pairs of windows, high windows below
    if (!emit) { fill(g, STONE, -1, -1, 14, 15); fill(g, DARK, -1, -1, 14, 1.4); }
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) { const c = 1.93 + i * 3.87 + s * 0.8; sashes(g, emit, { x: c - 0.62, y: 9.2, w: 1.24, h: 2.1, cols: 3, rows: 3, frame: IRON, bar: 0.08, f: hash(i, s, 3) }); sashes(g, emit, { x: c - 0.62, y: 5.6, w: 1.24, h: 2.1, cols: 3, rows: 3, frame: IRON, bar: 0.08, f: 0.4 }); }
  },
  log(g, emit) { // the three hooded balconies: carved fronts, tall windows, gablets over them
    if (!emit) { fill(g, STONE, -1, -1, 14, 12); rail(g, -1, 13, 0.1, 1.9, 1.25); }
    for (let i = 0; i < 3; i++) { const c = 1.93 + i * 3.87; paired(g, emit, c, 2.9, 2.1, 5.7); if (!emit) { hood(g, c, 3, 6); pierced(g, c, 0.7, 6.2, 6.6); } }
  },
  door(g, emit) { // under the arch: carved stone tracery in two lights over two bronze doors
    const c = 2.9; fill(g, emit ? '#3a2b14' : LIGHT, -1, -1, 8, 12.5);
    if (!emit) { // (shields among scrolling stems, the shade behind them)
      g.save(); lancet(g, c, 5.2, 3.95, 7.2, true); g.clip(); fill(g, DEEP, 0, 0, 6, 11); g.strokeStyle = STONE; g.lineWidth = 0.17;
      for (const m of [-1, 1]) for (let r = 0; r < 4; r++) { const x = c + m * 1.32, y = 4.75 + r * 1.42; for (const q of [-1, 1]) { g.beginPath(); g.arc(x + q * 0.66, y + 0.71, 0.5, 0, Math.PI * 2); g.stroke(); } g.fillStyle = LIGHT; g.beginPath(); g.moveTo(x - 0.4, y + 0.42); g.lineTo(x + 0.4, y + 0.42); g.lineTo(x + 0.4, y - 0.05); g.quadraticCurveTo(x + 0.3, y - 0.42, x, y - 0.55); g.quadraticCurveTo(x - 0.3, y - 0.42, x - 0.4, y - 0.05); g.fill(); }
      g.restore(); g.strokeStyle = STONE; g.lineWidth = 0.2; lancet(g, c, 5.2, 3.95, 7.2, true); g.stroke();
    }
    fill(g, emit ? '#1c1509' : LIGHT, c - 0.2, 0, 0.4, 9.7); if (!emit) moulding(g, -1, 7, 3.6, 3.95, LIGHT);
    for (const s of [-1, 1]) { const x = c + s * 1.35; g.save(); lancet(g, x, 2, 0, 2.5, true); g.clip(); sashes(g, emit, { x: x - 1, y: 0, w: 2, h: 3.6, cols: 2, rows: 1, frame: BRONZE, bar: 0.18, f: 1 }); fill(g, emit ? '#000' : BRONZE, x - 1, 2.4, 2, 0.2); fill(g, emit ? '#000' : BRONZE, x - 1, 0, 2, 0.4); g.restore(); }
  },
  balc(g, emit) { if (!emit) rail(g, -1, 5, 0, 1.4, 1.1); },
  flag(g, emit) { if (emit) return; for (let k = 0; k < 13; k++) fill(g, k % 2 ? '#f3f0ea' : '#b5333b', -1, (k * 1.8) / 13, 5, 1.8 / 13 + 0.01); fill(g, '#34416f', -1, 0.83, 2.2, 2); g.fillStyle = '#f3f0ea'; for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { g.beginPath(); g.arc(0.16 + i * 0.29, 0.99 + j * 0.3, 0.06, 0, Math.PI * 2); g.fill(); } },
};

// --- the shapes ------------------------------------------------------------------------------------------------------------
const SPIRE = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1, true).rotateY(Math.PI / 4).translate(0, 0.5, 0); // a unit pinnacle on a unit square
/** A free pier h m tall (1 across, from its middle), plain, as it's only seen from afar: six flat sides, flaring a little to a blunt point. */
const turret = (h) => {
  const ring = (r, y) => Array.from({ length: 6 }, (_, k) => [Math.cos((k * Math.PI) / 3) * r, y, Math.sin((k * Math.PI) / 3) * r]), R = [ring(1, 0), ring(1, h - 3), ring(1.2, h - 2.2)], P = [];
  for (let k = 0; k < 6; k++) { const q = (k + 1) % 6; for (const m of [0, 1]) P.push(R[m][k], R[m + 1][q], R[m][q], R[m][k], R[m + 1][k], R[m + 1][q]); P.push(R[2][k], [0, h + 0.5, 0], R[2][q]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P.flat(), 3)); g.computeVertexNormals(); return g;
};
/** The frame on a corner p of the plan, looking out from the middle (t round the plan, n out). */
const outward = (p) => { const l = Math.hypot(p[0] - C.x, p[1] - C.z), nx = (p[0] - C.x) / l, nz = (p[1] - C.z) / l; return { x: p[0], z: p[1], nx, nz, tx: -nz, tz: nx }; };
const o = { cast: false };

/** A parapet's jagged top over n bays: a gablet to each. */
const gablets = (t0, t1, n, y0, y1, y2) => [[t0, y0], [t1, y0], [t1, y1], ...Array.from({ length: n }, (_, i) => { const p = (t1 - t0) / n, z = t1 - i * p; return [[z - p / 2, y2], [z - p, y1]]; }).flat()];
/** Painted floors up a wall between t0 and t1, `n` bays, thin piers between the bays. */
function clad(W, t0, t1, n, y0, y1, seed) {
  const k = Math.max(1, Math.round((y1 - y0) / (FL * 4))), h = (y1 - y0) / k;
  for (let j = 0; j < k; j++) W.panel(`w${n}${(j + seed) % 2 ? 'A' : 'B'}`, t0, t1, y0 + j * h, y0 + (j + 1) * h);
}

function shaft(B, dress) {
  const V = octagon(), mid = [C.x, C.z];
  B.building({ outer: ringOut(V, -0.1), holes: [] }, Y.base - 0.5, Y.deck, STONE, { style: 0, color: STONE }, ROOF);
  V.forEach((p, i) => {
    const q = V[(i + 1) % 8], n = i % 2 ? 2 : 3, W = front(B, dress, q, p, mid), a = 1, z = W.len - 1, s = (z - a) / n;
    clad(W, a, z, n, Y.base, Y.arch, i); W.panel(`head${n}`, a, z, Y.arch, Y.screen);
    const r = dress.regions[`scr${n}`], S = 0.45; // (the parapet stands a little out over the windows)
    W.skin(`scr${n}`, (t, y) => [((t - a) / (z - a)) * r.mw, y - Y.screen], gablets(a, z, n, Y.screen, Y.deck, Y.tip - 0.6), [], S, S); W.sill(a, z, Y.screen - 0.05, Y.screen + 0.3, 0, S + 0.15, LIGHT);
    for (let k = 1; k < n; k++) { const t = a + k * s; W.rib(t - 0.28, t + 0.28, Y.base, Y.deck, 0, 0.75, LIGHT, o); }
    // the great pier on the corner, stepping in under its pinnacle
    const P = wall(B, outward(p), dress); P.rib(-1.25, 1.25, Y.base - 0.5, Y.screen, -1, 1.0, STONE); P.rib(-0.5, 0.5, Y.base - 0.5, Y.screen + 2, 0.9, 1.4, LIGHT, o); P.rib(-1.05, 1.05, Y.screen, Y.deck, -1, 0.8, STONE, o); P.geo(SPIRE, 0, Y.deck, -0.1, LIGHT, o, [2.1, 5.5, 1.8]);
  });
}

function crown(B, dress, ctx) {
  const mid = [C.x, C.z], L = octagon(LAN), T = octagon(TOP), F = octagon(FREE), S = octagon();
  B.building({ outer: ringOut(L, -0.1), holes: [] }, Y.deck, Y.lantern, STONE, { style: 0, color: STONE }, ROOF);
  B.building({ outer: ringOut(T, -0.1), holes: [] }, Y.lantern, Y.top, STONE, { style: 0, color: STONE }, ROOF);
  const h = Y.pier - Y.deck, pier = turret(h);
  for (let i = 0; i < 8; i++) {
    front(B, dress, L[(i + 1) % 8], L[i], mid).panel('lan', 0, Math.hypot(L[i][0] - L[(i + 1) % 8][0], L[i][1] - L[(i + 1) % 8][1]), Y.deck, Y.lantern);
    const U = front(B, dress, T[(i + 1) % 8], T[i], mid); U.panel('top', 0, U.len, Y.lantern, Y.top);
    // a pinnacle on each corner of the two stages
    const A = wall(B, outward(L[i]), dress), Z = wall(B, outward(T[i]), dress);
    A.rib(-0.8, 0.8, Y.deck, Y.lantern + 1, -0.6, 0.7, LIGHT); A.geo(SPIRE, 0, Y.lantern + 1, 0, STONE, o, [1.6, 5.2, 1.5]);
    Z.geo(SPIRE, 0, Y.top - 1.5, -0.1, LIGHT, o, [1.5, H - Y.top + 1.5, 1.5]);
    // the free pier, and its flying buttress: a round arch under a pierced rail
    const P = wall(B, outward(F[i]), dress), rad = Math.hypot(F[i][0] - L[i][0], F[i][1] - L[i][1]);
    P.geo(pier, 0, Y.deck, 0, STONE, undefined, [1.2, 1, 1.75]);
    const y1 = Y.pier - 3.6, g0 = 0.5, g1 = rad - 1.4, r = (g1 - g0) / 2, c = (g0 + g1) / 2, ys = y1 - 2.7 - r;
    const arch = [[g0, ys], [g0, y1 + 0.5], [g1, y1], [g1, ys], ...Array.from({ length: 3 }, (_, k) => { const a = ((k + 1) / 4) * Math.PI; return [c + Math.cos(a) * r, ys + Math.sin(a) * r]; })];
    for (const s of [-1, 1]) {
      const { nx, nz } = outward(L[i]), W = wall(B, { x: L[i][0], z: L[i][1], tx: nx, tz: nz, nx: -nz * s, nz: nx * s }, dress);
      W.skin('fly', (t, y) => [((t - g0) / (g1 - g0)) * 6, y - y1 + 5.4], arch, [], s > 0 ? -0.45 : null, 0.45, LIGHT, o);
    }
  }
  // the flag
  const top = H + 9; B.beam(C.x, Y.top, C.z, C.x, top, C.z, 0.22, LIGHT, o);
  const Q = [[C.x, top - 2.6, C.z], [C.x + 4, top - 2.9, C.z + 1.2], [C.x + 4, top - 0.5, C.z + 1.2], [C.x, top - 0.2, C.z]], U = [[0, 0], [3, 0], [3, 1.8], [0, 1.8]], N = [-0.287, 0, 0.958];
  for (const [s, T3] of [[1, [[0, 1, 2], [0, 2, 3]]], [-1, [[0, 2, 1], [0, 3, 2]]]]) for (const t of T3) dress.tri(t.map((j) => Q[j]), N.map((v) => v * s), 'flag', t.map((j) => U[j]));
}

/** A front of the base: a side bay at each end, in the middle the arch (Michigan) or windows, the balconies over it. */
function base(B, W, arch, ctx) {
  const CW = 11.6, c = W.len / 2, w = c - CW / 2; bay(B, W, w / 2, w, 1); bay(B, W, W.len - w / 2, w, -1);
  if (arch) {
    const ys = 7.3, D = -3.2, A = archPts(c, 7.2, 0, ys, 14), I = archPts(c, 5.8, 0, ys, 12);
    W.slab(rectPts(c, CW, 0, Y.bal), [A], -1.5, 0, STONE); W.slab(rectPts(c, 7.8, 0, 11.2), [I], D, -1.5, LIGHT); W.archivolt(c, 7.2, ys, 0.85, 0, 0.12, LIGHT, 14, true);
    for (const s of [-1, 1]) W.box(c + s * 4.02 - 0.42, c + s * 4.02 + 0.42, 0, 1.3, 0, 0.25, LIGHT, o);
    W.skin('door', (t, y) => [t - c + 2.9, y], I, [], null, D + 0.05); W.box(c - 3.6, c + 3.6, 0, 0.26, D, 0, DARK, o);
  } else W.panel('mid', c - CW / 2, c + CW / 2, 0, Y.bal);
  // the balconies: a shallow box on a corbel, four piers with pinnacles between the gablets
  const a = c - CW / 2, z = c + CW / 2, n = 0.9, r = dress3(W, a, z, n); W.box(a, z, Y.bal, Y.bal + 0.45, 0, n + 0.2, LIGHT, o); W.box(a + 0.5, z - 0.5, Y.bal - 0.55, Y.bal, 0, 0.55, DARK, o);
  for (const [t, s] of [[a, -1], [z, 1]]) W.box(Math.min(t, t - s * 0.3), Math.max(t, t - s * 0.3), Y.bal, Y.base + 0.4, 0, n - 0.03, STONE, o);
  for (let k = 0; k < 4; k++) { const t = a + 0.2 + (k * (CW - 0.4)) / 3; W.rib(t - 0.3, t + 0.3, Y.bal - 0.9, 20.6, n - 0.1, n + 0.35, LIGHT, o); W.geo(SPIRE, t, 20.6, n, LIGHT, o, [0.7, 2.6, 0.7]); }
  return r;
}
const dress3 = (W, a, z, n) => W.skin('log', (t, y) => [t - a, y - Y.bal], gablets(a, z, 3, Y.bal, 19.4, 22), [], null, n);
/** A side bay about t = c: a shop, painted windows, a little balcony. */
function bay(B, W, c, w, door) {
  const hole = rectPts(c, 3.7, 0.25, Y.shop - 0.1); W.panel('side', c - w / 2, c + w / 2, 0, Y.base, 0, [hole], -0.45, STONE); shopFront(B, W, c, 3.7, 0.25, Y.shop - 0.1, -0.35, { frame: GREEN, door });
  W.box(c - 2, c + 2, 12.4, 13.8, 0, 0.7, STONE, o); W.panel('balc', c - 2, c + 2, 12.4, 13.8, 0.73);
}

/** The slim annex behind: a link, then a slab with its own pierced parapet and pinnacles. */
function annex(B, dress) {
  const box = (a0, a1, b) => [[a0, -b], [a0, b], [a1, b], [a1, -b]].map(([a, z]) => at(a, z)), top = H * 0.545;
  const link = box(12, 18, 8.5), slab = box(17.5, 26, 11.5), mid = (r) => [(r[0][0] + r[2][0]) / 2, (r[0][1] + r[2][1]) / 2], y0 = 21.5;
  B.building({ outer: ringOut(link, -0.1), holes: [] }, y0, top - 3, STONE, { style: 0, color: STONE }, ROOF); B.roof(link, top - 3, 4, SLATE);
  B.building({ outer: ringOut(slab, -0.1), holes: [] }, y0, top, STONE, { style: 0, color: STONE }, ROOF);
  for (const s of [1, 2]) { const [p, q] = s === 1 ? [link[1], link[2]] : [link[3], link[0]], W = front(B, dress, p, q, mid(link)); clad(W, 0.8, W.len - 0.2, 2, y0, top - 3.4, s); }
  for (const [i, n, seed] of [[1, 2, 1], [2, 3, 2], [3, 2, 3]]) {
    const W = front(B, dress, slab[i], slab[(i + 1) % 4], mid(slab)), a = 0.7, z = W.len - 0.7, r = dress.regions[`scr${n}`]; clad(W, a, z, n, y0, top - 7, seed);
    W.panel(`head${n}`, a, z, top - 7, top - 1); W.skin(`scr${n}`, (t, y) => [((t - a) / (z - a)) * r.mw, ((y - top + 1) / 6.5) * r.mh], gablets(a, z, n, top - 1, top + 3.5, top + 5.5), [], null, 0.3);
  }
  for (const p of slab) { const F = outward(p), l = Math.hypot(p[0] - mid(slab)[0], p[1] - mid(slab)[1]); F.nx = (p[0] - mid(slab)[0]) / l; F.nz = (p[1] - mid(slab)[1]) / l; F.tx = -F.nz; F.tz = F.nx; const W = wall(B, F, dress); W.rib(-0.9, 0.9, y0, top + 4, -1.2, 0.6, STONE); W.geo(SPIRE, 0, top + 4, -0.3, LIGHT, o, [1.8, 5, 1.8]); }
}

export function tribuneTower(ctx, lm) {
  const { B, occluders } = ctx, dress = new Dress({ name: 'tribune-dress', W: 1024, H: 1024, regions: REGION, paint: PAINT, glow: 0.5, bg: STONE }), { a, b } = C, mid = [C.x, C.z];
  // the six-storey building behind and round the court: the site, less the tower's own corner of it
  const site = lm.outlines[0], rest = [[222.6, -499.5], [222.6, -530.5], ...site.filter(([x, z]) => z < -530.2 || x > 230)];
  B.building({ outer: rest, holes: [] }, 0, 22, STONE, { style: 1, color: '#66718a' }, ROOF);
  // the tower's base, drawn in behind its cut walls, a niche in it for the arch
  const R = [[-a, -11.7], [-a, 11.7], [5 - a, b], [a, b], [a, -b], [5 - a, -b]].map((p) => at(...p)), k = 0.55, x = k - a;
  B.building({ outer: [[x, -11.5], [x, -3.95], [x + 2.75, -3.95], [x + 2.75, 3.95], [x, 3.95], [x, 11.5], [5 - a, b - k], [a, b - k], [a, k - b], [5 - a, k - b]].map((p) => at(...p)), holes: [] }, 0, Y.base - 0.1, STONE, { style: 0, color: STONE }, ROOF);
  const walls = [[0, 1], [1, 2], [2, 3], [4, 5], [5, 0]].map(([i, j]) => front(B, dress, R[i], R[j], mid));
  walls.forEach((W, i) => { if (i % 3 === 1 || i === 4) bay(B, W, W.len / 2, W.len, 1); else base(B, W, i === 0, ctx); W.box(0, W.len, Y.base - 0.35, Y.base + 0.15, -0.8, 0.3, LIGHT, o); });
  shaft(B, dress); crown(B, dress, ctx); annex(B, dress);
  const box = (r, top) => { const xs = r.map((p) => p[0]), zs = r.map((p) => p[1]); occluders.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: 0, maxY: top, minZ: Math.min(...zs), maxZ: Math.max(...zs), rings: [r] }); };
  box(octagon(), Y.lantern); box([[17.5, -11.5], [17.5, 11.5], [26, 11.5], [26, -11.5]].map((p) => at(...p)), H * 0.545);
  (ctx.dynamic ??= []).push(dress.build());
}
