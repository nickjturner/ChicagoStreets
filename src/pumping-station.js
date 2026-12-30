// pumping-station.js — the Chicago Avenue Pumping Station (1869), across Michigan from the Water Tower and built with it of the
// same yellow Joliet limestone, drawn by id (signature.js) after photos: the tall engine hall on the corner of Chicago
// Avenue, its hip roof and ventilators over a corbelled cornice; the two-storey front on Michigan standing forward of it,
// crenellated, a gabled doorway between slim turrets in its middle; octagonal turrets at every corner; the round stone
// chimney; and the two low wings behind, on Chicago Avenue and Pearson Street. OSM has the three as separate buildings,
// the wings' heights guessed (they stood 25–30 m tall): they are drawn here as one. Openings are cut and the detail
// painted (facade-kit.js); the walls are smooth, their courses only hinted at, to sit with the Water Tower's.
import * as THREE from 'three';
import { Dress, carved, fill, frameOn, rectPts, wall } from './facade-kit.js';
import { slate } from './churches.js';

const ID = 148560424, SOUTH = 1284267230, NORTH = 753825656; // the main building, its wings
export const LIME = '#e2cf9c', LIGHT = '#efe0b6', DARK = '#c9b37c', SHADE = '#a8935f', SLATE = slate('#59606b'), LEAD = '#4a4640', WOOD = '#5a3423', LINE = 'rgba(92,72,34,0.6)', SOFT = 'rgba(92,72,34,0.09)', PANE = '#3a3630';

const REGION = {
  hall: { x: 4, y: 4, w: 200, h: 620, mw: 3.4, y0: 0, mh: 10.6 },
  front: { x: 212, y: 4, w: 190, h: 580, mw: 3.1, y0: 0, mh: 9.5 },
  door: { x: 410, y: 4, w: 170, h: 250, mw: 2.4, y0: 0, mh: 3.6 },
  slit: { x: 588, y: 4, w: 72, h: 216, mw: 1.1, y0: 0, mh: 3.3 },
  sash: { x: 668, y: 4, w: 88, h: 150, mw: 1.3, y0: 0, mh: 2.2 },
  gable: { x: 410, y: 262, w: 300, h: 748, mw: 4, y0: 0, mh: 10.6 },
  plain: { x: 764, y: 4, w: 200, h: 400, mw: 4, y0: 0, mh: 8 },
  stack: { x: 764, y: 412, w: 160, h: 600, mw: 4, y0: 10, mh: 24 },
};
const HALL = { w: 1.1, lo: [1.7, 4.9], hi: [6.1, 8.7] }, FRONT = { w: 1.3, lo: [1.6, 3.8], hi: [5.5, 7.7] };
export const stone = (g, w, y0, y1) => { fill(g, LIME, -1, y0 - 1, w + 2, y1 - y0 + 2); g.fillStyle = SOFT; for (let y = Math.ceil(y0 / 0.6) * 0.6; y < y1; y += 0.6) g.fillRect(-1, y, w + 2, 0.035); };
export const label = (g, x, w, y1) => { fill(g, LINE, x - w / 2 - 0.26, y1 + 0.06, w + 0.52, 0.34); fill(g, LIGHT, x - w / 2 - 0.22, y1 + 0.1, w + 0.44, 0.24); for (const s of [-1, 1]) fill(g, LIGHT, x + s * (w / 2 + 0.13) - 0.09, y1 - 0.4, 0.18, 0.6); fill(g, LIGHT, x - w / 2 - 0.05, y1 - 0.02, w + 0.1, 0.12); };
export const corbels = (g, w, y, h, n) => { fill(g, SHADE, -1, y, w + 2, h); for (let k = 0; k < n; k++) { const s = w / n, x = k * s; g.fillStyle = LIGHT; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + h * 0.1); g.lineTo(x + s * 0.3, y + h * 0.1); g.lineTo(x + s * 0.3, y + h * 0.5); g.arc(x + s * 0.65, y + h * 0.5, s * 0.35, Math.PI, 0, true); g.lineTo(x + s, y + h); g.closePath(); g.fill(); } fill(g, LIGHT, -1, y + h, w + 2, 0.18); fill(g, LINE, -1, y + h - 0.02, w + 2, 0.04); };
export const leaded = (g, emit, w, h, f) => { fill(g, emit ? `rgb(${255 * f | 0},${200 * f | 0},${120 * f | 0})` : '#3b4250', -1, -1, w + 2, h + 2); if (!emit) { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, 'rgba(130,150,170,0.55)'); q.addColorStop(1, 'rgba(20,22,34,0.3)'); fill(g, q, 0, 0, w, h); } g.strokeStyle = emit ? '#000' : '#23262d'; g.lineWidth = 0.03; for (let k = -12; k < 24; k++) for (const s of [-1, 1]) { g.beginPath(); g.moveTo(k * 0.3, 0); g.lineTo(k * 0.3 + s * h, h); g.stroke(); } g.lineWidth = 0.12; g.strokeStyle = emit ? '#000' : PANE; g.strokeRect(0.05, 0.05, w - 0.1, h - 0.1); fill(g, emit ? '#000' : PANE, 0, h * 0.5 - 0.05, w, 0.1); };
export const PAINT = {
  plain(g, emit) { if (!emit) stone(g, 4, 0, 8); },
  stack(g, emit) { if (!emit) stone(g, 4, 10, 34); },
  hall(g, emit) { if (emit) return; stone(g, 3.4, 0, 10.6); fill(g, DARK, -1, -1, 6, 2.0); fill(g, LIGHT, -1, 1.0, 6, 0.2); fill(g, LINE, -1, 0.97, 6, 0.04); label(g, 1.7, HALL.w, HALL.lo[1]); label(g, 1.7, HALL.w, HALL.hi[1]); fill(g, LIGHT, 1.7 - 0.72, HALL.hi[0] - 0.2, 1.44, 0.2); corbels(g, 3.4, 9.35, 0.95, 5); },
  front(g, emit) { if (emit) return; stone(g, 3.1, 0, 9.5); fill(g, DARK, -1, -1, 6, 2.0); fill(g, LIGHT, -1, 1.0, 6, 0.2); fill(g, LINE, -1, 0.97, 6, 0.04); label(g, 1.55, FRONT.w, FRONT.lo[1]); label(g, 1.55, FRONT.w, FRONT.hi[1]); fill(g, LIGHT, -1, 4.75, 6, 0.24); fill(g, LINE, -1, 4.72, 6, 0.04); fill(g, LIGHT, 0.7, FRONT.hi[0] - 0.18, 1.7, 0.18); corbels(g, 3.1, 8.35, 0.8, 5); },
  gable(g, emit) { // the doorway's bay: a hood over the door, a pair of lancets, a trefoil in the gable
    if (emit) return; stone(g, 4, 0, 10.6); fill(g, DARK, -1, -1, 6, 2.0); fill(g, LIGHT, -1, 1.0, 6, 0.2); fill(g, LIGHT, -1, 4.3, 6, 0.8); for (let k = 0; k < 6; k++) carved(g, () => { g.beginPath(); g.arc(0.55 + k * 0.58, 4.7, 0.2, 0, Math.PI * 2); }, 0.03, DARK);
    for (const [w, c] of [[0.34, LIGHT], [0.05, LINE]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(0.6, 0); g.lineTo(0.6, 2.6); g.quadraticCurveTo(0.8, 3.5, 2, 3.9); g.quadraticCurveTo(3.2, 3.5, 3.4, 2.6); g.lineTo(3.4, 0); g.stroke(); }
    carved(g, () => { g.beginPath(); for (const [x, y] of [[2, 9.3], [1.72, 8.85], [2.28, 8.85]]) { g.moveTo(x + 0.3, y); g.arc(x, y, 0.3, 0, Math.PI * 2); } }, 0.05, DARK); fill(g, LIGHT, 0.4, 8.0, 3.2, 0.2);
  },
  door(g, emit) { fill(g, emit ? '#000' : WOOD, -1, -1, 5, 6); if (emit) { fill(g, '#ffc878', 0.3, 2.35, 1.8, 0.8); return; } for (let k = 0; k < 10; k++) fill(g, '#3f2417', k * 0.24, 0, 0.03, 3.6); fill(g, '#2e1a10', 1.17, 0, 0.06, 3.6); for (const y of [0.45, 1.9]) for (const s of [0, 1]) fill(g, '#26262a', s ? 1.35 : 0.1, y, 0.95, 0.09); fill(g, '#6d7a88', 0.3, 2.35, 1.8, 0.8); for (const x of [0.86, 1.44]) fill(g, WOOD, x, 2.3, 0.1, 1); fill(g, '#c39a52', 1.3, 1.15, 0.08, 0.2); },
  slit(g, emit) { leaded(g, emit, 1.1, 3.3, 0.9); }, sash(g, emit) { leaded(g, emit, 1.3, 2.2, 0.7); },
};

const DRUM = new THREE.CylinderGeometry(1, 1, 1, 8).rotateY(Math.PI / 8).translate(0, 0.5, 0), FLARE = new THREE.CylinderGeometry(1.24, 0.98, 1, 8).rotateY(Math.PI / 8).translate(0, 0.5, 0);
const STACK = new THREE.CylinderGeometry(1.5, 1.95, 1, 16).translate(0, 0.5, 0), LIP = new THREE.CylinderGeometry(1.95, 1.5, 1, 16).translate(0, 0.5, 0), RIM = new THREE.CylinderGeometry(1.95, 1.95, 1, 16).translate(0, 0.5, 0);
const put = (B, g, x, y, z, r, h, c, opts) => B.geometry(g, new THREE.Matrix4().makeScale(r, h, r).setPosition(x, y, z), c, opts);
/** An octagonal turret at (x, z), r across the flats' middle, its top at h: stepped foot, string courses, a flared crenellated
 *  top. y0: where it starts, if not on the ground. */
export function turret(B, x, z, r, h, foot = true, y0 = 0) {
  put(B, DRUM, x, y0, z, r, h - 1.7 - y0, LIME); if (foot) { put(B, DRUM, x, 0, z, r * 1.3, 1.2, DARK); put(B, FLARE, x, 1.2, z, r * 1.06, 0.4, LIGHT, { cast: false }); }
  for (const y of [y0 + (h - y0) * 0.45, h - 3.4]) put(B, DRUM, x, y, z, r * 1.13, 0.24, LIGHT, { cast: false });
  put(B, FLARE, x, h - 1.7, z, r, 0.75, DARK); put(B, DRUM, x, h - 0.95, z, r * 1.24, 0.4, LIGHT);
  for (let k = 0; k < 8; k += 1) { const a = (k / 8) * Math.PI * 2 + Math.PI / 8; if (k % 2 && r < 0.8) continue; B.obox(x + Math.sin(a) * r * 1.02, h - 0.2, z + Math.cos(a) * r * 1.02, r * 0.52, 0.75, r * 0.34, a, LIME); }
}
/** The gabled doorway's bay on the wall M about t = mid: 4 m wide, 0.3 m forward, 12.9 m to its finial (regions gable, door, slit). */
export function doorBay(M, mid) {
  const D = [[mid - 1.05, 0.25], [mid + 1.05, 0.25], [mid + 1.05, 2.5], [mid + 0.72, 3.15], [mid, 3.6], [mid - 0.72, 3.15], [mid - 1.05, 2.5]], L2 = [-0.62, 0.62].map((d) => [[mid + d - 0.42, 5.5], [mid + d + 0.42, 5.5], [mid + d + 0.42, 7.1], [mid + d, 7.75], [mid + d - 0.42, 7.1]]);
  M.skin('gable', (t, y) => [t - mid + 2, y], [[mid - 2, 0], [mid + 2, 0], [mid + 2, 8.9], [mid, 11.2], [mid - 2, 8.9]], [D, ...L2], -0.7, 0.3, LIME); M.skin('door', (t, y) => [t - mid + 1.2, y - 0.25], D, [], null, -0.25);
  L2.forEach((h, i) => M.skin('slit', (t, y) => [t - mid - [-0.62, 0.62][i] + 0.55, y - 5.5], h, [], null, -0.2));
  M.slab([[mid - 2.1, 8.6], [mid - 2.1, 9.2], [mid, 11.75], [mid + 2.1, 9.2], [mid + 2.1, 8.6], [mid, 11.05]], [], -0.5, 0.6, LIGHT); M.box(mid - 0.11, mid + 0.11, 11.6, 12.9, -0.06, 0.16, LIGHT); M.box(mid - 1.5, mid + 1.5, 0, 0.25, 0, 0.7, LIGHT, { cast: false });
}
function pumping(B, b, ctx) {
  const dress = new Dress({ name: 'pumping-dress', W: 1024, H: 1024, regions: REGION, paint: PAINT, glow: 0.5, bg: LIME });
  const on = (p, q, inn) => { const F = frameOn(p, q, inn), W = wall(B, F, dress); W.len = F.len; return W; };
  const body = (o, y) => B.extrude({ outer: o, holes: [] }, 0, y, SLATE, LIME);
  /** A run of bays of the hall's or the front's kind; door: which bay has a door in place of its lower window. */
  const run = (W, kind, y1, { door = -1, t0 = 0, t1 = W.len, one = false } = {}) => {
    const M = kind === 'hall' ? HALL : FRONT, mw = REGION[kind].mw, k = Math.max(1, Math.round((t1 - t0) / mw)), p = (t1 - t0) / k, win = kind === 'hall' ? 'slit' : 'sash';
    for (let i = 0; i < k; i++) {
      const x = t0 + i * p, c = x + p / 2, H = REGION[kind].mh, uv = (t, y) => [mw / 2 + (t - c) * Math.min(1, mw / p), y], holes = [];
      const lower = i === door ? [[c - 1.05, 0.001], [c + 1.05, 0.001], [c + 1.05, 2.3], [c + 0.72, 2.95], [c, 3.4], [c - 0.72, 2.95], [c - 1.05, 2.3]] : rectPts(c, M.w, M.lo[0], M.lo[1]);
      holes.push(lower); if (!one) holes.push(rectPts(c, M.w, M.hi[0], M.hi[1]));
      if (one) { W.skin('plain', (t, y) => [2 + (t - c), y], rectPts(c, p, 0, y1), holes, -0.6, 0, LIME, { edges: false }); W.box(c - M.w / 2 - 0.2, c + M.w / 2 + 0.2, M.lo[1], M.lo[1] + 0.3, 0, 0.2, LIGHT, { cast: false }); }
      else W.skin(kind, uv, rectPts(c, p, 0, H), holes, -0.6, 0, LIME, { edges: false });
      if (i === door) { W.skin('door', (t, y) => [t - c + 1.2, y], lower, [], null, -0.45); W.slab([[c - 1.5, 0], [c - 1.12, 0], [c - 1.12, 2.35], [c - 0.77, 3.02], [c, 3.5], [c + 0.77, 3.02], [c + 1.12, 2.35], [c + 1.12, 0], [c + 1.5, 0], [c + 1.5, 2.45], [c + 1.05, 3.35], [c, 3.98], [c - 1.05, 3.35], [c - 1.5, 2.45]], [], 0, 0.26, LIGHT, { cast: false }); }
      else W.skin(win, (t, y) => [t - c + M.w / 2, y - M.lo[0]], holes[0], [], null, -0.45);
      if (!one) W.skin(win, (t, y) => [t - c + M.w / 2, ((y - M.hi[0]) / (M.hi[1] - M.hi[0])) * REGION[win].mh], holes[1], [], null, -0.45);
      for (const [a] of one || i === door ? [] : [M.lo]) W.box(c - M.w / 2 - 0.16, c + M.w / 2 + 0.16, a - 0.2, a, 0, 0.18, LIGHT, { cast: false });
    }
    W.box(t0, t1, 0, 0.95, 0, 0.18, DARK, { cast: false });
    if (kind === 'hall' && !one) { W.dentils(t0, t1, 9.45, 10.3, 0, 0.42, 0.68, LIGHT); W.box(t0, t1, 10.3, 10.8, -0.6, 0.55, LIGHT); }
    else if (!one) { W.dentils(t0, t1, 8.4, 9.15, 0, 0.32, 0.62, LIGHT); W.box(t0, t1, 9.15, 9.6, -0.6, 0.42, LIGHT); const m = Math.max(2, Math.round((t1 - t0) / 1.25)), s = (t1 - t0) / m; for (let i = 0; i < m; i++) W.box(t0 + i * s + s * 0.2, t0 + i * s + s * 0.8, 9.6, 10.35, -0.12, 0.42, LIME); }
    else W.box(t0, t1, y1 - 0.45, y1, -0.6, 0.36, LIGHT);
  };
  /** A hip roof over x0..x1 × z0..z1 from y up to y1, its ridge along the longer side. */
  const hip = (x0, x1, z0, z1, y, y1) => { const w = x1 - x0, d = z1 - z0, r = Math.min(w, d) / 2, m = (x0 + x1) / 2, n = (z0 + z1) / 2, A = w > d ? [[x0 + r, y1, n], [x1 - r, y1, n]] : [[m, y1, z0 + r], [m, y1, z1 - r]], c = [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], s = (y1 - y) / r, l = Math.hypot(1, s), up = 1 / l, o = s / l;
    const F = w > d ? [[c[0], c[1], A[1], A[0], [0, up, -o]], [c[1], c[2], A[1], A[1], [o, up, 0]], [c[2], c[3], A[0], A[1], [0, up, o]], [c[3], c[0], A[0], A[0], [-o, up, 0]]] : [[c[0], c[1], A[0], A[0], [0, up, -o]], [c[1], c[2], A[1], A[0], [o, up, 0]], [c[2], c[3], A[1], A[1], [0, up, o]], [c[3], c[0], A[0], A[1], [-o, up, 0]]];
    for (const [p, q, u, v, nn] of F) B.face(p, q, u, v, nn, SLATE, { cast: true }); };
  // --- the engine hall and the front on Michigan ---
  const X0 = 193.1, X1 = 212.3, Z0 = -1290.6, Z1 = -1245.7, V0 = 185.3, V1 = -1260, V2 = -1278.3, inn = [203, -1268];
  body([[X0 + 0.7, Z0 + 0.7], [X1 - 0.5, Z0 + 0.7], [X1 - 0.5, Z1 - 0.7], [X0 + 0.7, Z1 - 0.7]], 10.4); body([[V0 + 0.7, V2 + 0.7], [X0 + 2, V2 + 0.7], [X0 + 2, V1 - 0.7], [V0 + 0.7, V1 - 0.7]], 9.3);
  run(on([X0, Z1], [X1, Z1], inn), 'hall', 10.6, { door: 2 }); run(on([X0, V1], [X0, Z1], inn), 'hall', 10.6); run(on([X0, Z0], [X0, V2], inn), 'hall', 10.6); run(on([X1, Z0], [X0, Z0], inn), 'hall', 10.6);
  run(on([V0, V1], [X0, V1], [190, -1268]), 'front', 9.5); run(on([X0, V2], [V0, V2], [190, -1268]), 'front', 9.5);
  const M = on([V0, V2], [V0, V1], inn), mid = M.len / 2;
  run(M, 'front', 9.5, { t1: mid - 2 }); run(M, 'front', 9.5, { t0: mid + 2 });
  doorBay(M, mid); // (standing forward between two slim turrets)
  for (const s of [-1, 1]) turret(B, V0 - 0.1, (V1 + V2) / 2 + s * 2.35, 0.55, 13, true);
  hip(X0 - 0.3, X1 + 0.3, Z0 - 0.3, Z1 + 0.3, 10.8, 15.4);
  for (const z of [-1281, -1268, -1255.5]) { B.box(200.7, 13.2, z - 2.4, 204.7, 16.2, z + 2.4, LEAD); B.box(200.2, 16.2, z - 2.9, 205.2, 16.55, z + 2.9, SLATE, { bottom: true }); for (let k = 0; k < 5; k++) for (const x of [200.62, 204.7]) B.box(x, 14.9, z - 2 + k * 0.9, x + 0.08, 15.8, z - 1.55 + k * 0.9, '#c8c2b2', { cast: false }); }
  // the turrets: the great one on the corner of Michigan and Chicago, the others lesser
  turret(B, X0 + 0.2, Z1 - 0.1, 1.45, 16.4); turret(B, X1 - 0.1, Z1 - 0.1, 1.2, 14.6); turret(B, X0 + 0.2, Z0 + 0.2, 1.1, 13.6); turret(B, X1 - 0.2, Z0 + 0.2, 1.1, 13.6);
  turret(B, V0 + 0.15, V1 - 0.15, 0.95, 12.6); turret(B, V0 + 0.15, V2 + 0.15, 0.95, 12.6);
  // --- the wings behind ---
  const wing = (x0, x1, z0, z1, h, sides) => { body([[x0 + 0.6, z0 + 0.6], [x1 - 0.6, z0 + 0.6], [x1 - 0.6, z1 - 0.6], [x0 + 0.6, z1 - 0.6]], h - 0.3); const c = [(x0 + x1) / 2, (z0 + z1) / 2], P = { s: [[x0, z1], [x1, z1]], e: [[x1, z1], [x1, z0]], n: [[x1, z0], [x0, z0]], w: [[x0, z0], [x0, z1]] }; for (const k of sides) run(on(...P[k], c), 'hall', h, { one: true }); hip(x0 - 0.3, x1 + 0.3, z0 - 0.3, z1 + 0.3, h, h + 3.6); };
  wing(212.8, 228.1, -1284.9, -1242.9, 7.4, ['s', 'e']); wing(213, 249, -1302.8, -1281.6, 7.4, ['n', 'e', 's', 'w']);
  for (const [x, z] of [[228.2, -1243.2], [213.2, -1302.4], [248.8, -1302.8], [235.3, -1302.8]]) turret(B, x, z, 0.8, 9.8);
  // --- the chimney ---
  const cx = 214.6, cz = -1263; put(B, STACK, cx, 7, cz, 1, 27, LIME); put(B, LIP, cx, 34, cz, 1, 1.1, DARK); put(B, RIM, cx, 35.1, cz, 1, 0.9, LIGHT); for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; B.obox(cx + Math.sin(a) * 1.72, 36.4, cz + Math.cos(a) * 1.72, 0.66, 0.8, 0.44, a, LIME); } for (const y of [14, 24]) put(B, RIM, cx, y, cz, y === 14 ? 0.99 : 0.9, 0.3, LIGHT, { cast: false });
  ctx.dynamic?.push(dress.build());
  return { top: 15.4, solid: 9, boxes: [{ ring: [[cx - 2, cz - 2], [cx + 2, cz - 2], [cx + 2, cz + 2], [cx - 2, cz + 2]], top: 37 }] };
}
const wingOnly = () => ({ top: 11, solid: 7 }); // (drawn with the main building)
export const PUMPING = [
  [ID, { id: ID, wall: LIME, fam: 'stone', H: 10.6, noShops: true, build: pumping }],
  [SOUTH, { id: SOUTH, wall: LIME, fam: 'stone', H: 8, noShops: true, build: wingOnly }],
  [NORTH, { id: NORTH, wall: LIME, fam: 'stone', H: 8, noShops: true, build: wingOnly }],
];
