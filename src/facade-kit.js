// facade-kit.js — cutting and painting a landmark's front, shared by the Art Institute (aic-front.js, aic-dress.js) and
// Symphony Center (symphony.js): wall() draws on a wall in its own frame, cutting real openings through a skin of stone;
// a Dress collects the faces to be painted and draws them as one mesh from one canvas atlas (and a small glow atlas for
// after dark). The painting helpers work in metres, y up. A headless build has no canvas: a Dress is then empty.
import * as THREE from 'three';
import { getGradientMap, nightLevel } from './materials.js';
import { groundAt } from './terrain.js';
import { freeArray } from './free-array.js';

// --- shapes ----------------------------------------------------------------------------------------------------------------
/** An arched opening's outline (y up), from its foot y0 to the springing ys, w wide, round-headed: anticlockwise. */
export const archPts = (t, w, y0, ys, n = 12) => [[t - w / 2, y0], [t + w / 2, y0], ...Array.from({ length: n + 1 }, (_, k) => [t + Math.cos((k / n) * Math.PI) * (w / 2), ys + Math.sin((k / n) * Math.PI) * (w / 2)])];
export const rectPts = (t, w, y0, y1) => [[t - w / 2, y0], [t + w / 2, y0], [t + w / 2, y1], [t - w / 2, y1]];

/** Drawing on a wall: F = { x, z, nx, nz, tx, tz }, everything in (t along it, y up, n out of it). */
export function wall(B, F, dress) {
  const at = (t, y, n) => [F.x + F.tx * t + F.nx * n, y, F.z + F.tz * t + F.nz * n];
  const flip = -F.tz * F.nx + F.tx * F.nz < 0 ? -1 : 1; // (frontEdge's frames are mirrored: keep the matrices right-handed)
  const mat = (t, y, n, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().makeBasis(new THREE.Vector3(F.tx * flip, 0, F.tz * flip), new THREE.Vector3(0, 1, 0), new THREE.Vector3(F.nx, 0, F.nz)).scale(new THREE.Vector3(sx, sy, sz)).setPosition(...at(t, y, n));
  const box = (t0, t1, y0, y1, n0, n1, color, opts) => B.mbox(mat((t0 + t1) / 2, (y0 + y1) / 2, (n0 + n1) / 2), Math.abs(t1 - t0), y1 - y0, n1 - n0, color, opts);
  const geo = (g, t, y, n, color, opts, s = [1, 1, 1]) => B.geometry(g, mat(t, y, n, ...s), color, opts);
  const soup = (P, color, opts) => { // triangles [a, b, c, normal] given in (t, y, n), wound to face their normal
    const pos = [];
    for (const [a, b, c, m] of P) {
      const A = at(...a), Q = at(...b), C = at(...c), u = Q.map((v, i) => v - A[i]), v = C.map((w, i) => w - A[i]);
      const N = [F.tx * m[0] + F.nx * m[2], m[1], F.tz * m[0] + F.nz * m[2]];
      const d = (u[1] * v[2] - u[2] * v[1]) * N[0] + (u[2] * v[0] - u[0] * v[2]) * N[1] + (u[0] * v[1] - u[1] * v[0]) * N[2];
      pos.push(...A, ...(d >= 0 ? [...Q, ...C] : [...C, ...Q]));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    B.geometry(g, new THREE.Matrix4(), color, opts);
  };
  /** A flat shape facing out at n1 with its edges run back to n0 (`ends` false: only the upright ones): outline `pts`, `holes` cut through (their reveals drawn). */
  const slab = (pts, holes, n0, n1, color, { edges = true, front = true, ends = true, ...opts } = {}) => {
    const V = (p) => p.map(([x, y]) => new THREE.Vector2(x, y)), all = [pts, ...holes].flat(), T = [];
    if (front) for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(V(pts), holes.map(V))) T.push([[...all[a], n1], [...all[b], n1], [...all[c], n1], [0, 0, 1]]);
    [pts, ...holes].forEach((loop, k) => {
      if (!k && !edges) return;
      const s = (THREE.ShapeUtils.area(V(loop)) > 0 ? 1 : -1) * (k ? -1 : 1);
      loop.forEach((p, i) => { const q = loop[(i + 1) % loop.length], m = [(q[1] - p[1]) * s, -(q[0] - p[0]) * s, 0]; if (Math.hypot(m[0], m[1]) > 1e-6 && (ends || Math.abs(m[0]) > 1e-6)) T.push([[...p, n0], [...q, n0], [...q, n1], m], [[...p, n0], [...q, n1], [...p, n1], m]); });
    });
    soup(T, color, opts);
  };
  /** A slab whose face is painted (the dress's `region`; uv(t, y) → metres in it); its edges and reveals plain stone. */
  const skin = (region, uv, pts, holes, n0, n1, color, opts = {}) => {
    const V = (p) => p.map(([x, y]) => new THREE.Vector2(x, y)), all = [pts, ...holes].flat(), n = [F.nx, 0, F.nz];
    for (const T of THREE.ShapeUtils.triangulateShape(V(pts), holes.map(V))) {
      const [a, b, c] = T.map((i) => all[i]), Q = [a, b, c].map((p) => at(p[0], p[1], n1));
      const out = ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) * flip > 0; // (wound to face out of the wall)
      dress.tri(out ? Q : [Q[0], Q[2], Q[1]], n, region, (out ? [a, b, c] : [a, c, b]).map((p) => uv(p[0], p[1])));
    }
    if (n0 !== null) slab(pts, holes, n0, n1, color, { front: false, ...opts });
  };
  /** A moulded ring round an arch's head, `d` wide (`flat`: its face alone, laid just off the wall). */
  const archivolt = (t, w, ys, d, n0, n1, color, n = 12, flat = false) => {
    const arc = (r) => Array.from({ length: n + 1 }, (_, k) => [t + Math.cos((k / n) * Math.PI) * r, ys + Math.sin((k / n) * Math.PI) * r]);
    slab([...arc(w / 2 + d), ...arc(w / 2 + 0.02).reverse()], [], n0, flat ? n0 + 0.05 : n1, color, { cast: false, edges: !flat });
  };
  // (what follows leaves out the faces that lie against the wall or under a cornice, where nobody sees them)
  const quad = (a, b, c, d, m) => [[a, b, c, m], [a, c, d, m]];
  const ribs = (t0, t1, y0, y1, n0, n1) => [...quad([t0, y0, n1], [t1, y0, n1], [t1, y1, n1], [t0, y1, n1], [0, 0, 1]), ...quad([t0, y0, n0], [t0, y0, n1], [t0, y1, n1], [t0, y1, n0], [-1, 0, 0]), ...quad([t1, y0, n0], [t1, y0, n1], [t1, y1, n1], [t1, y1, n0], [1, 0, 0])];
  /** An upright strip on the wall: its face and two sides. */
  const rib = (t0, t1, y0, y1, n0, n1, color, opts) => soup(ribs(t0, t1, y0, y1, n0, n1), color, opts);
  /** A ledge on the wall: its face, and its underside (its top, if below eye level). */
  const sill = (t0, t1, y0, y1, n0, n1, color, opts = { cast: false }) => { const y = y0 > 4 ? y0 : y1; soup([...quad([t0, y0, n1], [t1, y0, n1], [t1, y1, n1], [t0, y1, n1], [0, 0, 1]), ...quad([t0, y, n0], [t1, y, n0], [t1, y, n1], [t0, y, n1], [0, y0 > 4 ? -1 : 1, 0])], color, opts); };
  /** Flat strips [t0, t1, y0, y1, n] facing out, in one colour. */
  const strips = (S, color, opts = { cast: false }) => soup(S.flatMap(([t0, t1, y0, y1, n]) => quad([t0, y0, n], [t1, y0, n], [t1, y1, n], [t0, y1, n], [0, 0, 1])), color, opts);
  /** A row of blocks under a cornice: face and sides (`top`: standing free, their tops seen). */
  const dentils = (t0, t1, y0, y1, n0, n1, step, color, top = false) => {
    const k = Math.max(1, Math.round((t1 - t0) / step)), T = [];
    for (let i = 0; i < k; i++) { const c = t0 + ((i + 0.5) * (t1 - t0)) / k, a = c - step * 0.26, z = c + step * 0.26; T.push(...ribs(a, z, y0, y1, n0, n1)); if (top) T.push(...quad([a, y1, n0], [z, y1, n0], [z, y1, n1], [a, y1, n1], [0, 1, 0])); }
    soup(T, color, { cast: false });
  };
  /** The same row painted: a band leaning out from (y0, n0) to (y1, n1), `region` (see brackets) repeated every `len` m or so. */
  const cove = (region, t0, t1, y0, y1, n0, n1, len) => {
    const r = dress.regions[region], k = Math.max(1, Math.round((t1 - t0) / len)), p = (t1 - t0) / k, n = [F.nx, 0, F.nz];
    for (let i = 0; i < k; i++) {
      const a = t0 + i * p, Q = [at(a, y0, n0), at(a + p, y0, n0), at(a + p, y1, n1), at(a, y1, n1)], U = [[0, r.y0], [r.mw, r.y0], [r.mw, r.y0 + r.mh], [0, r.y0 + r.mh]];
      for (const T of flip > 0 ? [[0, 1, 2], [0, 2, 3]] : [[0, 2, 1], [0, 3, 2]]) dress.tri(T.map((j) => Q[j]), n, region, T.map((j) => U[j]));
    }
  };
  return { at, box, geo, soup, slab, skin, archivolt, rib, sill, strips, dentils, cove };
}
/** The frame of the wall p → q ([x, z]) of a building whose inside is at `inn`: t from p along it, n out; `len` its length. */
export function frameOn(p, q, inn) {
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]), tx = (q[0] - p[0]) / len, tz = (q[1] - p[1]) / len;
  const s = (inn[0] - p[0]) * -tz + (inn[1] - p[1]) * tx > 0 ? -1 : 1;
  return { x: p[0], z: p[1], tx, tz, nx: -tz * s, nz: tx * s, len, at: (t, n) => [p[0] + tx * t - tz * s * n, p[1] + tz * t + tx * s * n] };
}
/** A ring let out by d (in, if less than 0), its corners mitred. */
export function ringOut(ring, d) {
  const k = ring.length, area = ring.reduce((a, p, i) => { const q = ring[(i + 1) % k]; return a + p[0] * q[1] - q[0] * p[1]; }, 0), s = area > 0 ? 1 : -1;
  const nrm = (i) => { const p = ring[(i + k) % k], q = ring[(i + 1) % k], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(s * (q[1] - p[1])) / l, (-s * (q[0] - p[0])) / l]; };
  return ring.map((p, i) => { const a = nrm(i - 1), b = nrm(i), m = d / Math.max(0.3, 1 + a[0] * b[0] + a[1] * b[1]); return [p[0] + (a[0] + b[0]) * m, p[1] + (a[1] + b[1]) * m]; });
}
/** A moulding run round a ring from y0 to y1, standing d out of it: its face, its top and its underside. `skip`: edges left bare. */
export function band(B, ring, d, y0, y1, color, { skip = [], ...opts } = {}) {
  const o = ringOut(ring, d), k = ring.length, P = (p, y) => [p[0], y, p[1]], o1 = ringOut(ring, d + 1);
  for (let i = 0; i < k; i++) {
    if (skip.includes(i)) continue;
    const j = (i + 1) % k, a = o[i], b = o[j], mx = o1[i][0] + o1[j][0] - a[0] - b[0], mz = o1[i][1] + o1[j][1] - a[1] - b[1], l = Math.hypot(mx, mz) || 1;
    const ex = b[0] - a[0], ez = b[1] - a[1], el = Math.hypot(ex, ez) || 1, sg = Math.sign((-ez / el) * (mx / l) + (ex / el) * (mz / l)) || 1;
    B.face(P(a, y0), P(b, y0), P(b, y1), P(a, y1), [(-ez / el) * sg, 0, (ex / el) * sg], color, { cast: true, ...opts });
    B.face(P(a, y1), P(b, y1), P(ring[j], y1), P(ring[i], y1), [0, 1, 0], color, opts);
    B.face(P(a, y0), P(b, y0), P(ring[j], y0), P(ring[i], y0), [0, -1, 0], color, opts);
  }
}
export const lathe = (pts, n) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);

// --- painting (metres, y up) ------------------------------------------------------------------------------------------------
export const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const STONE = '#dfd1b0', LIGHT = '#efe4c8', LINE = 'rgba(92,72,44,0.62)', HI = 'rgba(255,248,226,0.7)', DEEP = '#a8946c';
/** Smooth stone over x0 … x1, y0 … y1 (no blocks or joints: the user's choice, 2026-12-30). */
export const plain = (g, x0, x1, y0, y1) => { g.fillStyle = STONE; g.fillRect(x0, y0, x1 - x0, y1 - y0); };
/** A moulding along y0 … y1: a light band, lit over, shadowed under. */
export function moulding(g, x0, x1, y0, y1, c = LIGHT) {
  g.fillStyle = c; g.fillRect(x0, y0, x1 - x0, y1 - y0);
  g.fillStyle = HI; g.fillRect(x0, y1 - 0.05, x1 - x0, 0.05); g.fillStyle = LINE; g.fillRect(x0, y0 - 0.03, x1 - x0, 0.06);
}
/** Egg-and-dart (n eggs) along y0 … y1. */
export function eggs(g, x0, x1, y0, y1, step) {
  const n = Math.max(1, Math.round((x1 - x0) / step)), s = (x1 - x0) / n, h = y1 - y0;
  g.fillStyle = DEEP; g.fillRect(x0, y0, x1 - x0, h);
  for (let k = 0; k < n; k++) {
    const c = x0 + (k + 0.5) * s;
    g.fillStyle = LIGHT; g.beginPath(); g.ellipse(c, y0 + h * 0.52, s * 0.3, h * 0.42, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = STONE; g.fillRect(c + s * 0.46, y0, s * 0.08, h); g.fillRect(c - s * 0.54, y0, s * 0.08, h);
  }
}
/** A carved shape: its shadow, its body, a lit edge. */
export function carved(g, draw, d = 0.05, body = LIGHT) {
  g.save(); g.translate(d, -d); g.fillStyle = 'rgba(80,60,34,0.6)'; draw(); g.fill(); g.restore();
  g.fillStyle = body; draw(); g.fill(); g.strokeStyle = LINE; g.lineWidth = 0.022; g.stroke();
}
export function wreath(g, x, y, r) {
  g.fillStyle = DEEP; g.beginPath(); g.arc(x, y, r * 1.2, 0, Math.PI * 2); g.fill();
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; carved(g, () => { g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92, r * 0.27, r * 0.14, a + 1.1, 0, Math.PI * 2); }, 0.02); }
  carved(g, () => { g.beginPath(); g.arc(x, y, r * 0.45, 0, Math.PI * 2); }, 0.03);
}
/** Glass with bronze bars, or (emit) its light. */
export const GLASS = (g, emit, x, y, w, h) => { if (emit) g.fillStyle = '#ffd28c'; else { const q = g.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, '#232730'); q.addColorStop(1, '#46515e'); g.fillStyle = q; } g.fillRect(x, y, w, h); };
/** Paint for a cove: n blocks across mw × mh m, the shade between them. */
export const brackets = (n, mw, mh, light, dark) => (g, emit) => { if (emit) return; fill(g, dark, -1, -1, mw + 2, mh + 2); const s = mw / n; for (let k = -1; k <= n; k++) { const x = (k + 0.24) * s; fill(g, light, x, -1, s * 0.52, mh + 2); fill(g, 'rgba(40,30,22,0.2)', x + s * 0.44, -1, s * 0.08, mh + 2); fill(g, 'rgba(40,30,22,0.22)', x, -1, s * 0.52, 1 + mh * 0.14); } fill(g, 'rgba(40,30,22,0.16)', -1, mh * 0.88, mw + 2, 1); };
export const fill = (g, c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
/** A framed window w × h at (x, y): cols × rows of panes in `frame`, its glass lit f (0 … 1) after dark, a blind part down. */
export function sashes(g, emit, { x = 0, y = 0, w, h, cols = 1, rows = 2, frame = '#3a342e', bar = 0.09, f = 0.6, blind = 0, top = '#2b333f', foot = '#5d7086' }) {
  if (emit) { fill(g, `rgb(${Math.round(255 * f)},${Math.round(210 * f)},${Math.round(140 * f)})`, x, y, w, h); g.fillStyle = '#000'; } else {
    const q = g.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, foot); q.addColorStop(1, top);
    fill(g, q, x, y, w, h);
    if (blind) fill(g, 'rgba(228,224,210,0.55)', x, y + h * (1 - blind), w, h * blind);
    fill(g, 'rgba(12,14,24,0.4)', x, y + h - 0.22, w, 0.22); // (the reveal's shade on it)
    g.fillStyle = frame;
  }
  for (let k = 0; k <= cols; k++) { const e = k === 0 || k === cols, b = e ? bar : bar * 0.8; g.fillRect(k === cols ? x + w - b : x + (k * w) / cols - (k ? b / 2 : 0), y, b, h); }
  for (let k = 0; k <= rows; k++) { const e = k === 0 || k === rows, b = e ? bar : bar * 0.8; g.fillRect(x, k === rows ? y + h - b : y + (k * h) / rows - (k ? b / 2 : 0), w, b); }
}
/** The glazing of an arched window's head: a rim and a fan of bars about (x, ys). */
export function fan(g, emit, x, ys, r, n, frame, bar = 0.1) {
  g.strokeStyle = emit ? '#000' : frame; g.lineWidth = bar;
  for (const k of [r - bar / 2, r * 0.45]) { g.beginPath(); g.arc(x, ys, k, 0, Math.PI); g.stroke(); }
  for (let k = 1; k < n; k++) { const a = (k / n) * Math.PI; g.beginPath(); g.moveTo(x + Math.cos(a) * r * 0.45, ys + Math.sin(a) * r * 0.45); g.lineTo(x + Math.cos(a) * r, ys + Math.sin(a) * r); g.stroke(); }
}
/** A swag of fruit and leaves hung from (x0, y) to (x1, y), sagging by d. */
export function garland(g, x0, x1, y, d, r = 0.12, body = LIGHT) {
  const n = Math.max(4, Math.round((x1 - x0) / (r * 1.5)));
  for (let k = 0; k <= n; k++) { const t = k / n, s = r * (0.7 + 1.2 * t * (1 - t) * 1.6); carved(g, () => { g.beginPath(); g.arc(x0 + (x1 - x0) * t, y - 4 * d * t * (1 - t), s, 0, Math.PI * 2); }, 0.03, body); }
}

/** A 1 × 1 texture of one colour. */
const flats = new Map();
function flat(color) {
  if (!flats.has(color)) {
    const c = new THREE.Color(color).getHex(), t = new THREE.DataTexture(new Uint8Array([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255]), 1, 1);
    t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
    flats.set(color, t);
  }
  return flats.get(color);
}

/** A landmark's painted atlas and its glow, held only while it's in use. There are dozens of them: every one painted at
 *  load and kept ran iPhones out of memory, and one painted whole as it comes into sight holds up that frame. So they're
 *  painted ahead (step, once a frame), the nearest first, a few ms a frame — a region at a time on a canvas, then up to
 *  the graphics card a strip at a time — and a front stands in its plain wall colour till then.
 *    • Each comes in two sizes: in full within FULL of the camera, and at SMALL of that, a sixteenth of the memory, for
 *      one farther off that's in sight or within NEAR. (From FULL on, a screen pixel covers several of the full one's
 *      texels: the graphics card was drawing from its small mipmaps anyway.)
 *    • All of them together stay within LIMIT. Each frame the nearest are picked for the full size, as many as fit
 *      (plan); the others keep to the small one. A full one in place has a head start of KEEP over one that isn't, and
 *      what's hidden for a moment hardly loses its turn: else they'd push each other out and be painted over and over
 *      as you drive by. Full ones not picked stay till their room is needed (makeRoom).
 *    • The glow is only painted once it's getting dark. What hasn't been drawn for IDLE, and isn't near, goes anyway. */
export class PaintedWhenSeen {
  static LIMIT = 192e6; // bytes on the graphics card (main.js: less on phones)
  static FULL = 160; // m, on a screen TALL pixels high (farther on a taller one, nearer on a phone held sideways)
  static TALL = 1200;
  static KEEP = 40; // m
  static SMALL = 1 / 4;
  static NEAR = 260; // m
  static IDLE = 20000; // ms
  static BUDGET = 2.5; // ms a frame (URGENT: for a front that's right there, bare)
  static URGENT = 7;
  static ROWS = 64; // rows of the atlas in a strip
  static all = [];
  static held = 0; // bytes, the one being painted included
  static painted = 0; // (a count, for the dev console)
  static job = null; // the one being painted: { front, size, emit, bytes, steps }
  /** paint(emit, scale): a generator painting the colours, or (emit) what glows after dark, a piece at a time; it returns
   *  the canvas. `bg`: the plain colour till then; the full atlas is W × H, its glow `glow` of that each way. */
  constructor(paint, bg, { W, H, glow }) {
    Object.assign(this, { paint, bg, W, H, glow });
    this.drawn = -Infinity;
    this.full = { map: null, emap: null, scale: 1 }; this.small = { map: null, emap: null, scale: PaintedWhenSeen.SMALL };
  }
  get map() { return this.full.map ?? this.small.map; }
  attach(mesh) {
    this.mesh = mesh;
    mesh.geometry.computeBoundingSphere();
    this.at = mesh.geometry.boundingSphere; // (built in place: world positions)
    mesh.onBeforeRender = () => { this.drawn = performance.now(); }; // (not in the shadow pass)
    PaintedWhenSeen.all.push(this);
  }
  /** Its material (the plain colours for now). */
  dress(opts) {
    return (this.material = new THREE.MeshToonMaterial({ map: flat(this.bg), emissiveMap: flat('#000000'), emissive: 0xffffff, gradientMap: getGradientMap(), ...opts }));
  }
  /** The best it has, on the wall. */
  show() {
    this.material.map = this.map ?? flat(this.bg);
    this.material.emissiveMap = this.full.emap ?? this.small.emap ?? flat('#000000');
  }
  bytes(scale, emit) { const k = scale * (emit ? this.glow : 1); return Math.round(this.W * k) * Math.round(this.H * k) * 4 * (4 / 3); } // (with its mipmaps)
  weight(size) { return (size.map ? this.bytes(size.scale, false) : 0) + (size.emap ? this.bytes(size.scale, true) : 0); }
  drop(size) {
    PaintedWhenSeen.held -= this.weight(size);
    size.map?.dispose(); size.emap?.dispose();
    size.map = size.emap = null;
    this.show();
  }

  /** Picks the fronts to have in full (f.pick): the nearest within reach, as many as the limit holds beside the small ones. */
  static plan(reach, near, dark) {
    const P = PaintedWhenSeen, cost = (f, k) => f.bytes(k, false) + (dark ? f.bytes(k, true) : 0), run = [];
    let room = P.LIMIT;
    for (const f of P.all) {
      f.pick = false;
      if (f.seen || f.d < near || f.small.map) room -= cost(f, P.SMALL);
      if (f.d < reach * (f.full.map ? 1.3 : 1)) { f.turn = Math.max(0, f.d) + (f.seen ? 0 : P.KEEP / 2) - (f.full.map ? P.KEEP : 0); run.push(f); }
    }
    run.sort((a, b) => a.turn - b.turn);
    for (const f of run) { const c = cost(f, 1); if (c <= room) { f.pick = true; room -= c; } }
  }
  /** Let go of enough to hold `bytes` more: full ones not picked (the longest unseen first; one in sight only if its
   *  small one is there to take over), then small ones out of sight and far off. False (and all kept): no room yet. */
  static makeRoom(bytes, front, near) {
    let over = PaintedWhenSeen.held + bytes - PaintedWhenSeen.LIMIT;
    if (over <= 0) return true;
    const out = [];
    for (const f of PaintedWhenSeen.all) {
      if (f === front) continue;
      if (f.full.map && !f.pick && (!f.seen || f.small.map)) out.push({ f, size: f.full, rank: 0 });
      if (f.small.map && !f.seen && f.d >= near) out.push({ f, size: f.small, rank: 1 });
    }
    out.sort((a, b) => a.rank - b.rank || a.f.drawn - b.f.drawn || b.f.d - a.f.d);
    const go = [];
    for (const o of out) { if (over <= 0) break; go.push(o); over -= o.f.weight(o.size); }
    if (over > 0) return false;
    for (const { f, size } of go) f.drop(size);
    return true;
  }

  /** Once a frame, before it's drawn. `all`: whatever is wanted, in one go (behind the splash). */
  static step(renderer, camera, all = false) {
    const P = PaintedWhenSeen, t0 = performance.now(), e = camera.matrixWorld.elements, dark = nightLevel.value > 0;
    const reach = P.FULL * Math.max(0.5, renderer.domElement.height / P.TALL), near = Math.max(P.NEAR, reach + 100), wants = [];
    for (const f of P.all) {
      f.d = Math.hypot(f.at.center.x - e[12], f.at.center.y - e[13], f.at.center.z - e[14]) - f.at.radius;
      f.seen = t0 - f.drawn < 500;
      if (!f.seen && f.d > near && t0 - f.drawn > P.IDLE) for (const size of [f.full, f.small]) if (size.map) f.drop(size);
    }
    P.plan(reach, near, dark);
    for (const f of P.all) {
      if (!f.seen && f.d >= near) continue;
      const lacks = (size) => !size.map || (dark && !size.emap), order = f.map ? 1e5 + f.d : f.d; // (bare walls before sharper ones)
      if (f.pick) { if (lacks(f.full)) wants.push({ f, size: f.full, order }); }
      else if (lacks(f.small)) wants.push({ f, size: f.small, order });
      else if (f.full.map && f.d > reach * 1.3) f.drop(f.full);
    }
    if (!P.job) {
      wants.sort((a, b) => a.order - b.order);
      for (const { f, size } of wants) if (P.begin(renderer, f, size, near) || (size === f.full && !f.map && P.begin(renderer, f, f.small, near))) break;
      if (!P.job) return;
    }
    const until = t0 + (all ? Infinity : !P.job.front.map && P.job.front.d < 70 ? P.URGENT : P.BUDGET);
    do {
      if (P.job.steps.next().done) {
        P.job = null;
        if (all) P.step(renderer, camera, true);
        return;
      }
    } while (performance.now() < until);
  }
  static begin(renderer, front, size, near) {
    const emit = !!size.map, bytes = front.bytes(size.scale, emit);
    if (!PaintedWhenSeen.makeRoom(bytes, front, near)) return false;
    PaintedWhenSeen.held += bytes;
    PaintedWhenSeen.painted++;
    PaintedWhenSeen.job = { front, size, emit, bytes, steps: front.make(renderer, size, emit) };
    return true;
  }

  /** The work on one atlas, in steps. */
  *make(renderer, size, emit) {
    const cv = yield* this.paint(emit, size.scale), { width: W, height: H } = cv, g = cv.getContext('2d'), gl = renderer.getContext(), { state } = renderer;
    // (an empty texture of three.js's own, with room for its mipmaps; then filled strip by strip)
    const t = new THREE.DataTexture(null, W, H);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.source.dataReady = false; t.needsUpdate = true;
    renderer.initTexture(t);
    const bind = () => { state.activeTexture(gl.TEXTURE0); state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(t).__webglTexture); };
    yield;
    for (let y = 0; y < H; y += PaintedWhenSeen.ROWS) {
      const h = Math.min(PaintedWhenSeen.ROWS, H - y), { data } = g.getImageData(0, y, W, h);
      bind();
      state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); // (the atlas's top row is v = 1)
      state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      state.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, H - y - h, W, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(data.buffer));
      state.unbindTexture();
      freeArray(data);
      yield;
    }
    cv.width = cv.height = 0; // (free the canvas now, not at some later collection)
    bind();
    gl.generateMipmap(gl.TEXTURE_2D);
    state.unbindTexture();
    size[emit ? 'emap' : 'map'] = t;
    this.show();
  }
}
/** A canvas to paint an atlas on that will be read back (kept in the page's memory, not the graphics card's). */
export function atlasCanvas(W, H) {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  return [cv, cv.getContext('2d', { willReadFrequently: true })];
}

/** Collects the painted faces (world positions, heights over the ground) and makes them one mesh. */
export class Dress {
  /** name; atlas size W × H; regions { name: { x, y, w, h (px), mw, mh (its metres across, up), y0 (its foot's height) } };
   *  paint { name(g, emit) }, in those metres, y up; glow: the glow atlas's scale; bg: the ground colour. */
  constructor({ name, W, H, regions, paint, glow = 0.25, bg = STONE }) { Object.assign(this, { name, W, H, regions, paint, glow, bg }); this.pos = []; this.nrm = []; this.uv = []; }
  /** A triangle of world points [x, y, z] facing n, with each corner's (u, y) metres in `region`. */
  tri(P, n, region, U) {
    P.forEach((p, i) => { this.pos.push(p[0], p[1] + groundAt(p[0], p[2]), p[2]); this.nrm.push(...n); this.uv.push(...this.uvIn(this.regions[region], U[i][0], U[i][1])); });
  }
  /** The atlas's uv for (u, y) metres in a region. */
  uvIn(r, u, y) { return [(r.x + (u / r.mw) * r.w) / this.W, 1 - (r.y + r.h - ((y - r.y0) / r.mh) * r.h) / this.H]; }
  /** Paints the atlas (emit: its glow) at `scale` on a fresh canvas, a region a step. */
  *paintAtlas(emit, scale = 1) {
    const k = scale * (emit ? this.glow : 1), [cv, g] = atlasCanvas(Math.round(this.W * k), Math.round(this.H * k));
    g.fillStyle = emit ? '#000' : this.bg; g.fillRect(0, 0, cv.width, cv.height);
    for (const [name, r] of Object.entries(this.regions)) {
      g.save();
      g.beginPath(); g.rect((r.x - 3) * k, (r.y - 3) * k, (r.w + 6) * k, (r.h + 6) * k); g.clip(); // (a gutter of the region's own edge)
      const sx = (r.w / r.mw) * k, sy = (r.h / r.mh) * k;
      g.setTransform(sx, 0, 0, -sy, r.x * k, (r.y + r.h) * k + r.y0 * sy);
      this.paint[name](g, emit);
      g.restore();
      yield;
    }
    return cv;
  }
  build() {
    const group = new THREE.Group();
    group.name = this.name;
    // (a headless build has no canvas, or a stand-in that can't paint: then nothing)
    const probe = typeof document === 'undefined' ? null : document.createElement('canvas')?.getContext?.('2d');
    if (!probe || !probe.createLinearGradient?.(0, 0, 0, 1)) return group;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    const seen = new PaintedWhenSeen((emit, scale) => this.paintAtlas(emit, scale), this.bg, this), mat = seen.dress();
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = nightLevel;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 0.9 * uNight;');
    };
    mat.customProgramCacheKey = () => 'stone-dress';
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    seen.attach(mesh);
    group.add(mesh);
    group.updateMatrixWorld(true);
    return group;
  }
}
