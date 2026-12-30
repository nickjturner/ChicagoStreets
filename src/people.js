// people.js — the game's people, after the user's reference (~/Downloads/1752a021-…jpg: a set of low-poly city people):
// adults of about 1.70 m (no children) of an ordinary build — a real chest, shoulders and hips, the arms hung under
// the shoulder line — every part a faceted loft of rings, and dressed in clothes that differ in cut, not just colour:
// a T-shirt or a tank top, a hoodie (its hood up or down, a pouch pocket, ribbed cuffs and hem), a two-tone track
// suit (a contrasting yoke and sleeve tops, white stripes down the legs), an open jacket over a T-shirt, a shirt with
// its sleeves rolled, a suit and tie, a long coat, a puffer; loose trousers, jeans, track pants or shorts; trainers,
// boots, shoes or sandals; caps, beanies, glasses. Faces are painted on, flat (eyes, brows, the nose's shadow, the
// mouth), not modelled. Whatever a caller leaves open is picked from the person's own seed (their colours), so a crowd
// of the same call is a crowd of different people.
//
// buildPerson(o) returns a PartBuilder with `pb.fig` (the measurements every caller dresses a figure by: easter-eggs.js
// person() is this) and, with `o.rig`, the legs and arms apart about their hip / shoulder pivots (walkingPerson).
// `o.lod`: 0 near (every seam, the face), 1 everyday, 2 far (six-sided, colour blocks only) — the same skeleton at
// every level, so a walker's swap between them moves nothing.
import * as THREE from 'three';
import { PartBuilder } from './car.js';

export const HEIGHT = 1.7; // m, to the crown

const _c = new THREE.Color(), _d = new THREE.Color();
const shade = (c, f) => '#' + _c.set(c).multiplyScalar(f).getHexString();
const mix = (a, b, f) => '#' + _c.set(a).lerp(_d.set(b), f).getHexString();
const light = (c) => _c.set(c).getHSL({ h: 0, s: 0, l: 0 }).l;
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const lerp = (a, b, t) => a + (b - a) * t;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const midp = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// --- rings, lofts, tubes ------------------------------------------------------------------------------------------------
/** N points round (cx, cz) at height y, half-sizes a (x) and b (z): a superellipse (p > 2 squarer), a face to the front. */
function ring(N, y, a, b, cx = 0, cz = 0, p = 2.3) {
  const out = [];
  for (let i = 0; i < N; i++) {
    const t = Math.PI / 2 + Math.PI / N + (i / N) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    out.push([cx + a * Math.sign(c) * Math.abs(c) ** (2 / p), y, cz + b * Math.sign(s) * Math.abs(s) ** (2 / p)]);
  }
  return out;
}
/** A polygon's normal by Newell's sum (sound when corners coincide: a hairline's clamped rings). */
const newell = (P) => {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); }
  return [x, y, z];
};
/** A polygon turned to face along d. */
function facetTo(pb, P, c, d) {
  const n = newell(P), Q = n[0] * d[0] + n[1] * d[1] + n[2] * d[2] >= 0 ? P : [...P].reverse();
  if (Q.length === 4) pb.quad(Q[0], Q[1], Q[2], Q[3], c);
  else for (let i = 1; i + 1 < Q.length; i++) pb.tri(Q[0], Q[i], Q[i + 1], c);
}
const centre = (R) => R.reduce((m, p) => [m[0] + p[0] / R.length, m[1] + p[1] / R.length, m[2] + p[2] / R.length], [0, 0, 0]);
/** A convex polygon, turned to face away from C. */
function facet(pb, P, c, C) {
  const m = centre(P), n = newell(P), o = sub(m, C);
  const Q = n[0] * o[0] + n[1] * o[1] + n[2] * o[2] >= 0 ? P : [...P].reverse();
  if (Q.length === 4) pb.quad(Q[0], Q[1], Q[2], Q[3], c);
  else for (let i = 1; i + 1 < Q.length; i++) pb.tri(Q[0], Q[i], Q[i + 1], c);
}
/** The surface a run of rings makes (each band its colour, or colours(band, side) per facet), capped on request. */
function loft(pb, rings, colors, { capStart = false, capEnd = false } = {}) {
  const colOf = (r, i) => (typeof colors === 'function' ? colors(r, i) : Array.isArray(colors) ? colors[r] : colors);
  for (let r = 0; r + 1 < rings.length; r++) {
    const A = rings[r], B = rings[r + 1], C = centre([...A, ...B]);
    for (let i = 0; i < A.length; i++) { const j = (i + 1) % A.length; facet(pb, [A[i], A[j], B[j], B[i]], colOf(r, i), C); }
  }
  const all = centre(rings.flat());
  if (capStart) facet(pb, rings[0], colOf(0, 0), all);
  if (capEnd) facet(pb, rings[rings.length - 1], colOf(rings.length - 2, 0), all);
}
/** Rings along a run of points, square to it (rx across the figure's x where the run allows), sections [rx, rz]. */
function tubeRings(pts, secs, N, p = 2.2) {
  return pts.map((P, i) => {
    const d = norm(sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]));
    let u = [1 - d[0] * d[0], -d[0] * d[1], -d[0] * d[2]];
    if (Math.hypot(...u) < 0.2) u = [-d[2] * d[0], -d[2] * d[1], 1 - d[2] * d[2]];
    u = norm(u);
    const w = cross(d, u), [rx, rz] = secs[i];
    return ring(N, 0, rx, rz, 0, 0, p).map(([x, , z]) => [P[0] + u[0] * x + w[0] * z, P[1] + u[1] * x + w[1] * z, P[2] + u[2] * x + w[2] * z]);
  });
}
function tube(pb, pts, secs, colors, N, { capStart = false, capEnd = true, p = 2.2 } = {}) { loft(pb, tubeRings(pts, secs, N, p), colors, { capStart, capEnd }); }
/** A profile [[y, a, b, cz], …] (ascending y) sampled at y. */
function at(P, y) {
  if (y <= P[0][0]) return { a: P[0][1], b: P[0][2], cz: P[0][3] ?? 0 };
  for (let i = 0; i + 1 < P.length; i++) if (y <= P[i + 1][0]) {
    const t = (y - P[i][0]) / (P[i + 1][0] - P[i][0]);
    return { a: lerp(P[i][1], P[i + 1][1], t), b: lerp(P[i][2], P[i + 1][2], t), cz: lerp(P[i][3] ?? 0, P[i + 1][3] ?? 0, t) };
  }
  const L = P[P.length - 1];
  return { a: L[1], b: L[2], cz: L[3] ?? 0 };
}

// --- the body (1.70 m; a = half-width, b = half-depth, cz = the section's centre; the clothes' outer surface) ----------
const TORSO = [ // crotch → hips → waist → chest → shoulders → the trapezius' slope → the neck's foot
  [0.78, 0.15, 0.11, 0], [0.88, 0.185, 0.125, -0.005], [1.0, 0.172, 0.12, 0.004], [1.12, 0.178, 0.125, 0.01], [1.24, 0.192, 0.132, 0.016],
  [1.33, 0.205, 0.122, 0.01], [1.405, 0.204, 0.104, 0], [1.436, 0.185, 0.09, -0.004], [1.456, 0.13, 0.08, -0.006], [1.47, 0.066, 0.06, 0],
];
const TORSO_F = [ // hers: shoulders well inside her hips, a narrow waist, a bust
  [0.78, 0.155, 0.112, 0], [0.88, 0.192, 0.13, -0.008], [1.0, 0.15, 0.11, 0.004], [1.12, 0.156, 0.114, 0.01], [1.24, 0.164, 0.132, 0.028],
  [1.33, 0.156, 0.11, 0.01], [1.396, 0.15, 0.091, 0], [1.426, 0.135, 0.08, -0.004], [1.445, 0.098, 0.07, -0.006], [1.461, 0.052, 0.049, 0],
];
const CROWN = 1.72;
const HEAD = [ // chin → jaw → cheeks → eyes → brow, then a round cranium up to the crown (no peak)
  [1.5, 0.032, 0.03, 0.068], [1.522, 0.06, 0.07, 0.022], [1.565, 0.072, 0.09, 0.008], [1.61, 0.077, 0.098, 0.004],
  [1.635, 0.078, 0.1, 0], [1.662, 0.0765, 0.098, -0.003], [1.686, 0.067, 0.086, -0.006], [1.703, 0.053, 0.068, -0.008],
  [1.714, 0.034, 0.044, -0.01], [CROWN, 0.012, 0.016, -0.01],
];
const HEAD_FAR = [0, 1, 3, 4, 6, 8, 9]; // (the rings the far figure and the crowds keep)
const HIP = 0.87, HIP_X = 0.095, SH = 1.385, SH_X = 0.19, SH_X_F = 0.14; // the joints the rig turns about (the shoulder's under its line)
// hairlines: the lowest the hair (a cap, a beanie, a hood) comes at each angle round the head — 0 straight ahead, π
// behind — as [angle, y] knots, straight between
const LINES = {
  short: [[0, 1.668], [0.6, 1.664], [1.05, 1.632], [1.35, 1.598], [1.75, 1.612], [2.3, 1.572], [Math.PI, 1.552]],
  long: [[0, 1.664], [0.72, 1.652], [0.98, 1.5], [1.57, 1.45], [2.2, 1.39], [Math.PI, 1.35]],
  fringe: [[0, 1.642], [0.72, 1.64], [0.98, 1.5], [1.57, 1.45], [2.2, 1.39], [Math.PI, 1.35]],
  bob: [[0, 1.646], [0.72, 1.644], [0.98, 1.52], [1.57, 1.49], [Math.PI, 1.49]],
  cap: [[0, 1.652], [1.57, 1.642], [Math.PI, 1.628]],
  beanie: [[0, 1.646], [Math.PI, 1.62]],
  hood: [[0, 1.672], [0.78, 1.664], [1.0, 1.5], [1.4, 1.44], [Math.PI, 1.42]],
};
const lineAt = (K, psi) => {
  const p = Math.abs(psi);
  for (let i = 0; i + 1 < K.length; i++) if (p <= K[i + 1][0]) return lerp(K[i][1], K[i + 1][1], (p - K[i][0]) / (K[i + 1][0] - K[i][0]));
  return K[K.length - 1][1];
};
/**
 * A shell over the head (unscaled y): `t` proud of it at the sides, `top` over the crown, from the hairline K up; with
 * `drop`, hanging on below the chin to that height (long hair, a bob, a hood), `flare` wider at its foot. Built as
 * columns — each from its own point on the hairline up to the crown, so no face folds — whose foot sits on the head
 * (no gap under the edge) wherever there's head under it. `quiff`: the front lifted. Returns rings, bottom to top.
 */
function shellRings(N, K, t, top, { drop = null, flare = 0, quiff = false, wavy = false, far = false, steps = far ? 4 : N >= 16 ? 9 : 7 } = {}) {
  const H = far ? HEAD_FAR.map((i) => HEAD[i]) : HEAD;
  let prof = [];
  for (let i = 1; i < H.length; i++) {
    const [y, a, b, cz] = H[i], pr = H[i - 1], nx = H[Math.min(i + 1, H.length - 1)];
    const da = nx[1] - pr[1], dy = nx[0] - pr[0], l = Math.hypot(da, dy) || 1, nr = dy / l, ny = -da / l; // (outward)
    const T = t + (top - t) * Math.max(0, ny);
    prof.push([y + ny * T, a + nr * T, b + nr * T, cz]);
  }
  if (drop != null) {
    const ys = drop < 1.45 ? [drop, (drop + 1.5) / 2, 1.5] : [drop, 1.5];
    const hang = ys.map((y) => { const k = (1.5 - y) / Math.max(0.01, 1.5 - drop); return [y, 0.078 + t + flare * k, 0.1 + t + flare * k, -0.012 - 0.012 * k]; });
    prof = [...hang, ...prof.filter((q) => q[0] > 1.54)];
  }
  const ytop = prof[prof.length - 1][0], cols = [];
  for (let j = 0; j < N; j++) {
    const tt = Math.PI / 2 + Math.PI / N + (j / N) * Math.PI * 2, c = Math.cos(tt), sn = Math.sin(tt), psi = Math.atan2(c, sn);
    const dx = Math.sign(c) * Math.abs(c) ** (2 / 2.25), dz = Math.sign(sn) * Math.abs(sn) ** (2 / 2.25), yb = Math.min(lineAt(K, psi), ytop - 0.02);
    const col = [];
    for (let k = 0; k <= steps; k++) {
      const y = yb + (ytop - yb) * Math.sin(((k / steps) * Math.PI) / 2), onHead = k === 0 && (yb >= 1.565 || (drop == null && yb >= 1.54));
      const S = at(onHead ? H : prof, y), e = onHead ? 0.001 : 0;
      let p = [(S.a + e) * dx, y, S.cz + (S.b + e) * dz];
      if (quiff) { const q = Math.max(0, Math.cos(psi)) ** 2 * Math.min(1, Math.max(0, (y - 1.655) / 0.05)) * 0.02; p = [p[0], p[1] + q, p[2] + q * 0.6]; }
      if (wavy && !onHead) { // (soft ridges running round the head, so the short hair reads as tousled, not a smooth cap)
        const f = 1 + Math.sin(((k / steps) * Math.PI) / 2) * 0.06 * Math.sin(3 * psi + 15 * y) * Math.sin(2 * psi - 12 * y + 0.7);
        p = [p[0] * f, p[1] + Math.max(0, Math.sin(((k / steps) * Math.PI) / 2)) * 0.008 * Math.sin(4 * psi + 11 * y), p[2] * f];
      }
      col.push(p);
    }
    cols.push(col);
  }
  return Array.from({ length: steps + 1 }, (_, k) => cols.map((col) => col[k]));
}
/** A convex polygon (2D) cut to the inside of another convex polygon (Sutherland–Hodgman). */
function clipConvex(subject, clip) {
  let area = 0;
  for (let i = 0; i < clip.length; i++) { const a = clip[i], b = clip[(i + 1) % clip.length]; area += a[0] * b[1] - b[0] * a[1]; }
  const sg = area >= 0 ? 1 : -1;
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i], b = clip[(i + 1) % clip.length], side = (p) => sg * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
    const inp = out;
    out = [];
    for (let k = 0; k < inp.length; k++) {
      const p = inp[k], q = inp[(k + 1) % inp.length], sp = side(p), sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    }
  }
  return out;
}
/**
 * A flat pattern on a torso: the convex polygon `poly` ([x, y], seen from the front, or from behind with `back`) cut to
 * each of the torso's own facets and laid on that facet, just proud of it (`lift`) — so it reads as part of the cloth,
 * not a piece on it (every piece lifted the same way, toward the viewer, so they meet across the facets' folds with no
 * crack between). `rows`: the torso's drawn rings [[y, points]], bottom to top. With `top`, `poly` is [x, z] seen from
 * above, laid on the facets facing up (a strap over a shoulder).
 */
function paintOn(pb, rows, poly, color, { back = false, top = false, lift = 0.0018 } = {}) {
  const sg = back ? -1 : 1, py = poly.map((p) => p[1]), y0 = top ? -Infinity : Math.min(...py), y1 = top ? Infinity : Math.max(...py);
  for (let r = 0; r + 1 < rows.length; r++) {
    const [ya, A] = rows[r], [yb, B] = rows[r + 1];
    if (yb <= y0 + 1e-6 || ya >= y1 - 1e-6) continue;
    const C = centre([...A, ...B]);
    for (let i = 0; i < A.length; i++) {
      const j = (i + 1) % A.length, Q = [A[i], A[j], B[j], B[i]], m = centre(Q);
      let n = newell(Q);
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      n = n.map((v) => v / l);
      if (n[0] * (m[0] - C[0]) + n[2] * (m[2] - C[2]) < 0) n = n.map((v) => -v); // (outward)
      if (top) { // (`top`: the polygon in [x, z] seen from above, onto the facets facing up: over the shoulders)
        if (n[1] < 0.3) continue;
        const piece = clipConvex(poly, Q.map((p) => [p[0], p[2]]));
        if (piece.length >= 3) facetTo(pb, piece.map(([x, z]) => [x, m[1] - (n[0] * (x - m[0]) + n[2] * (z - m[2])) / n[1] + lift * 1.4, z]), color, n);
        continue;
      }
      if (n[2] * sg < 0.3) continue; // (facing the way it's painted from)
      const piece = clipConvex(poly, Q.map((p) => [p[0], p[1]]));
      if (piece.length < 3) continue;
      facetTo(pb, piece.map(([x, y]) => [x, y, m[2] - (n[0] * (x - m[0]) + n[1] * (y - m[1])) / n[2] + sg * lift * 1.4]), color, n);
    }
  }
}
/** A ring of a torso's drawn surface at height y (between its rows), pushed out `grow`. */
function rowRing(rows, y, grow) {
  let r = 0;
  while (r < rows.length - 2 && y > rows[r + 1][0]) r++;
  const [ya, A] = rows[r], [yb, B] = rows[r + 1], t = Math.max(0, Math.min(1, (y - ya) / (yb - ya || 1))), C = centre([...A, ...B]);
  return A.map((p, i) => {
    const x = lerp(p[0], B[i][0], t), z = lerp(p[2], B[i][2], t), dx = x - C[0], dz = z - C[2], d = Math.hypot(dx, dz) || 1;
    return [x + (dx / d) * grow, y, z + (dz / d) * grow];
  });
}
/** A band round a torso, flush with it (a reflective stripe, apron strings): its own surface's rings, just proud. */
function bandOn(pb, rows, y, h, color, grow = 0.0018) {
  const edges = [y - h / 2, ...rows.map((r) => r[0]).filter((v) => v > y - h / 2 && v < y + h / 2), y + h / 2];
  for (let k = 0; k + 1 < edges.length; k++) {
    const A = rowRing(rows, edges[k] + 1e-5, grow), B = rowRing(rows, edges[k + 1] - 1e-5, grow), C = centre([...A, ...B]);
    for (let i = 0; i < A.length; i++) { const j = (i + 1) % A.length; facet(pb, [A[i], A[j], B[j], B[i]], color, C); }
  }
}
/** An almond eye's outline (unscaled [x, y]): pointed corners, the upper lid higher, the outer corner (side sx) raised. */
function almond(x0, y0, sx, n) {
  const a = 0.0125, up = 0.0098, lo = 0.0082, tilt = 0.1, out = [];
  for (let k = 0; k <= n; k++) { const u = -1 + (2 * k) / n; out.push([x0 + u * a, y0 + up * (1 - u * u) ** 0.6 + tilt * sx * u * a]); }
  for (let k = n - 1; k >= 1; k--) { const u = -1 + (2 * k) / n; out.push([x0 + u * a, y0 - lo * (1 - u * u) ** 0.6 + tilt * sx * u * a]); }
  return out;
}
/** A baseball cap's peak (unscaled y): curved across, out from the crown's front (dir 1; −1: worn backwards). */
function capPeak(pb, P, c, dir = 1, t = 0.02, { y0 = 1.652, len: L = 0.074, droop = 0.01 } = {}) {
  const K = 6, H = at(HEAD, y0), pts = [], th = 0.008;
  for (let i = 0; i <= K; i++) {
    const u = (i / K) * 2 - 1, x = u * 0.088, f = Math.max(0, 1 - Math.abs(x / (H.a + t)) ** 2.25) ** (1 / 2.25);
    const zi = H.cz + dir * (H.b + t) * f, len = L * (1 - 0.45 * u * u), yo = y0 - droop - 0.014 * u * u;
    pts.push([[x, y0, zi], [x * 1.06, yo, zi + dir * len]]);
  }
  const up = (q) => [q[0], P(q[1]), q[2]], dn = (q) => [q[0], P(q[1]) - th, q[2]], under = shade(c, 0.72);
  for (let i = 0; i < K; i++) {
    const [Ai, Ao] = pts[i], [Bi, Bo] = pts[i + 1];
    facetTo(pb, [up(Ai), up(Bi), up(Bo), up(Ao)], c, [0, 1, 0]);
    facetTo(pb, [dn(Ai), dn(Bi), dn(Bo), dn(Ao)], under, [0, -1, 0]);
    facetTo(pb, [up(Ao), up(Bo), dn(Bo), dn(Ao)], c, [0, 0, dir]);
  }
}
// arm poses: the elbow's offset from the shoulder joint, then the wrist's from the elbow (m; x mirrored on −x)
const POSES = {
  down: [[0.04, -0.315, -0.01], [0.02, -0.25, 0.035]], // hanging, a little out from the hips, the elbow just bent
  carry: [[0.03, -0.27, 0.03], [-0.04, -0.06, 0.25]],
  up: [[0.1, 0.27, 0.02], [0.02, 0.25, 0.03]],
  reach: [[0, -0.03, 0.29], [-0.01, 0, 0.25]],
  out: [[0.27, -0.12, 0], [0.24, -0.06, 0.03]],
  phone: [[0.05, -0.25, 0.08], null],
  mic: [[-0.01, -0.26, 0.06], [-0.13, 0.17, 0.14]],
  hold: [[0.05, -0.27, 0.03], [0.05, -0.03, 0.24]],
};

// --- what they wear ------------------------------------------------------------------------------------------------------
const TOPS = ['tee', 'tee', 'tank', 'hoodie', 'hoodie', 'tracksuit', 'tracksuit', 'jacket', 'jacket', 'shirt', 'shirt', 'coat', 'puffer'];
const ACCENTS = ['#ecebe5', '#e8712a', '#d8392e', '#2f6fd6', '#f2c14e', '#2f9a4a', '#24242c', '#7a1f2b', '#4fb3bf'];
const TEES = ['#f2f0ea', '#24242c', '#d8452e', '#2f9a4a', '#e0b33a', '#2f6fd6', '#8a8f9c', '#e8712a'];
const JEANS = ['#3d5a8c', '#2e4470', '#56709e', '#2a2d38'];
const TOPS_F = ['tee', 'tee', 'tee', 'hoodie', 'tracksuit', 'jacket', 'jacket', 'shirt', 'coat', 'coat', 'puffer', 'dress', 'dress'];
const SKIRTS = ['#24242c', '#3d5a8c', '#c8323c', '#2f6fd6', '#efe3c8', '#3a5a40', '#e0b33a', '#7a1f2b', '#8a8f9c'];
/**
 * The outfit: the caller's options first (a tie: a suit; long: a coat; quilt: a puffer; hood: a hoodie; shirt: a shirt or
 * an open jacket over it; short sleeves: a tee), the rest from the person's own seed.
 */
function outfit(o) {
  const coat = o.coat ?? '#3a3f55', seed = hash(`${coat}|${o.legs}|${o.skin}|${o.hair}|${o.seed ?? ''}`);
  const r = (k) => ((Math.imul(seed ^ (k * 0x9e3779b1), 0x85ebca6b) >>> 0) % 10007) / 10007;
  const pick = (k, arr) => arr[Math.floor(r(k) * arr.length) % arr.length];
  // a woman or a man (a caller's `sex`, else the seed's: a tie, a moustache or a trapper hat, a man)
  const fem = o.sex ? o.sex === 'f' : !(o.tie || o.moustache || o.trapper) && r(30) < 0.5;
  const top0 = o.style ?? (o.tie ? 'suit' : o.long ? 'coat' : o.quilt ? 'puffer' : o.hood ? 'hoodie' : o.shirt ? (r(1) < 0.5 ? 'shirt' : 'jacket') : o.sleeve === 'short' ? (fem || r(2) < 0.75 ? 'tee' : 'tank') : pick(3, fem ? TOPS_F : TOPS));
  const top = fem && top0 === 'tank' ? 'tee' : top0; // (no strappy tops on the women)
  const accent = o.band ?? (top === 'tracksuit' ? (light(coat) > 0.7 ? pick(4, ACCENTS.slice(1)) : r(5) < 0.55 ? '#ecebe5' : pick(6, ACCENTS)) : top === 'hoodie' ? (r(7) < 0.5 ? shade(coat, 0.75) : mix(coat, '#ffffff', 0.45)) : shade(coat, 0.75));
  const under = o.shirt ?? pick(8, TEES.filter((c) => c !== coat));
  let bottomKind = o.legs ? (top === 'tank' || (top === 'tee' && r(9) < 0.3) ? 'shorts' : top === 'tracksuit' ? 'track' : 'trousers') : top === 'tracksuit' ? 'track' : top === 'tank' || (top === 'tee' && r(9) < 0.3) ? 'shorts' : r(10) < 0.55 ? 'jeans' : 'trousers';
  if (fem && top === 'dress') bottomKind = 'bare'; // (a dress: its own skirt over bare legs or tights)
  else if (fem && (bottomKind === 'jeans' || bottomKind === 'trousers') && (top === 'tee' || top === 'shirt' || top === 'jacket') && r(31) < 0.45) bottomKind = 'skirt';
  else if (fem && (bottomKind === 'jeans' || bottomKind === 'trousers') && (top === 'hoodie' || top === 'puffer') && r(31) < 0.5) bottomKind = 'leggings';
  const bottom = top === 'dress' ? coat : bottomKind === 'skirt' ? (o.legs ?? pick(34, SKIRTS)) : bottomKind === 'leggings' ? (o.legs ?? pick(35, ['#24242c', '#2a2830', '#3a3b44'])) : top === 'tracksuit' && !o.legs ? coat : top === 'suit' && !o.legs ? coat : o.legs ?? (bottomKind === 'jeans' ? pick(11, JEANS) : pick(12, ['#2c2f3c', '#3a3b44', '#6b5a44', '#4a4f57', '#24242c', '#8a7a62']));
  const bare = bottomKind === 'skirt' || bottomKind === 'bare', tights = bare && r(32) < 0.45 ? pick(36, ['#24242c', '#2a2830', '#3a3036']) : null;
  const shoeKind = bare ? (r(14) < 0.35 ? 'boot' : 'shoe') : top === 'suit' || top === 'coat' ? 'shoe' : bottomKind === 'shorts' && r(13) < 0.55 ? 'sandal' : r(14) < 0.2 ? 'boot' : 'trainer';
  const shoes = o.shoes ?? (shoeKind === 'trainer' ? pick(15, ['#f2f0ea', '#24242c', '#8a8f9c', '#d8392e', '#2f6fd6']) : shoeKind === 'boot' ? pick(16, ['#5a4030', '#24222c', '#7a5a3a']) : shoeKind === 'sandal' ? '#2a2622' : '#16141a');
  // hair: hers long (or with a fringe), a bob, a ponytail, a bun; his short, cropped, a quiff, buzzed, bald; an afro
  // among the darker-skinned; a baseball cap on about a quarter (some worn backwards), a beanie on some
  const darkSkin = !!o.skin && light(o.skin) < 0.42;
  const WOMEN = darkSkin ? ['long', 'afro', 'bun', 'ponytail', 'bob', 'long', 'fringe'] : ['long', 'long', 'bob', 'ponytail', 'bun', 'fringe', 'bob'];
  const MEN = darkSkin ? ['short', 'crop', 'buzz', 'afro', 'bald', 'side', 'crop'] : ['short', 'short', 'crop', 'side', 'side', 'buzz', 'bald'];
  let hairStyle = o.hairStyle ?? pick(17, fem ? WOMEN : MEN);
  const hoodUp = o.hoodUp ?? (top === 'hoodie' && r(21) < 0.4);
  const head = o.beanie ? 'beanie' : o.cap || o.trapper || hoodUp || o.hat === false ? null : r(18) < 0.07 ? 'beanie' : r(19) < 0.2 ? 'cap' : null;
  if ((head || o.cap) && hairStyle === 'afro') hairStyle = 'crop';
  if ((head || o.cap) && hairStyle === 'bun') hairStyle = 'ponytail';
  return {
    fem, top, coat, accent, under, bottomKind, bottom, tights, shoeKind, shoes, sole: o.sole ?? (shoeKind === 'trainer' ? '#ecebe5' : '#1e1c1a'),
    neck: o.neck ?? (r(37) < 0.7 ? 'round' : 'v'), // (a tee's or a dress's neckline)
    hairStyle, head, headCol: o.beanie ?? pick(20, ['#24242c', '#d8392e', '#2f6fd6', '#e0b33a', '#2f9a4a', '#8a8f9c', '#f2f0ea', '#7a1f2b']), hoodUp, backCap: r(33) < 0.22,
    girth: o.girth ?? (o.wide ? 1.4 : fem ? 0.92 + r(25) * 0.16 : 0.94 + r(25) * 0.18), tall: (fem ? 0.965 : 1) * (1 + (r(26) - 0.5) * 0.035), // (she's a little shorter)
  };
}

/**
 * One person (see the file's head). Options as person()'s always were — coat, legs, shoes, skin, hair, shirt, tie,
 * hood, cap / capBand, trapper / fur, long, quilt, sleeve ('short'), gloves, moustache, girth / wide, arms / up /
 * reach / phone / noArm / wave, sit, rig — plus style (a top: 'tee', 'tank', 'hoodie', 'tracksuit', 'jacket',
 * 'shirt', 'suit', 'coat', 'puffer'), band, hoodUp, hairStyle, glasses, beard, seed, lod. (`scale` is ignored:
 * everyone stands about 1.70 m.)
 */
export function buildPerson(o = {}) {
  const pb = new PartBuilder(), lod = o.lod ?? 1, near = lod === 0, far = lod >= 2;
  const N = far ? 6 : near ? 10 : 8, NH = far ? 6 : near ? 12 : 10, NL = far ? 6 : 8; // ring sides: torso, head, limbs
  const W = outfit(o), skin = o.skin ?? '#d29b72', hair = o.hair ?? '#3b2a1e', g = W.girth, gd = 1 + (g - 1) * 0.6;
  const s = W.tall, P = (y) => y * s, sit = o.sit ?? 0;
  const rig = o.rig && !sit ? { legs: {}, arms: {}, legAt: {}, armAt: {} } : null;
  const top = W.top, col = W.coat, acc = W.accent;
  const longTop = top === 'coat', hemY = { tee: 0.95, tank: 0.95, hoodie: 0.86, tracksuit: 0.88, jacket: 0.86, shirt: 0.99, suit: 0.8, coat: 0.5, puffer: 0.86, dress: 0.95 }[top];
  const bare = W.bottomKind === 'skirt' || W.bottomKind === 'bare', TOR = W.fem ? TORSO_F : TORSO, shX = W.fem ? SH_X_F : SH_X;
  const tucked = top === 'shirt' || top === 'suit';
  // --- the legs: loose trousers (or shorts over bare shins), the shoes ---
  const legPts = (sx) => [[sx * 0.105, P(0.05), 0.01], [sx * 0.102, P(0.3), 0.012], [sx * 0.1, P(0.48), 0.018], [sx * 0.096, P(0.7), 0.008], [sx * 0.085, P(0.9), 0]]; // (the top in under the hips)
  const legSecs = W.bottomKind === 'shorts'
    ? [[0.034, 0.036], [0.048, 0.052], [0.056, 0.058], [0.085, 0.09], [0.086, 0.1]]
    : bare || W.bottomKind === 'leggings' ? [[0.036, 0.04], [0.05, 0.054], [0.058, 0.06], [0.078, 0.084], [0.084, 0.096]] // (bare, in tights or leggings)
      : (W.fem ? [[0.066, 0.07], [0.068, 0.072], [0.071, 0.075], [0.084, 0.09], [0.084, 0.098]] : [[0.07, 0.075], [0.072, 0.077], [0.075, 0.08], [0.088, 0.094], [0.086, 0.1]]);
  const leg = (sx, into) => {
    const pts = legPts(sx), secs = legSecs.map(([a, b]) => [a * gd, b * gd]);
    const keep = far ? [0, 2, 4] : near ? [0, 1, 2, 3, 4] : [0, 2, 3, 4];
    const kp = keep.map((i) => pts[i]), ks = keep.map((i) => secs[i]);
    // (shorts: the bare shin below the knee, the hem a touch wider; track pants: white stripes down the outer side)
    const colors = (band, side) => {
      const y = (kp[band][1] + kp[band + 1][1]) / 2 / s;
      if (W.bottomKind === 'shorts' && y < 0.5) return skin;
      if (bare) return W.tights ?? skin;
      if (W.bottomKind === 'track' && !far && sideOf(side, sx)) return acc;
      return W.bottom;
    };
    loft(into, tubeRings(kp, ks, NL), colors, { capStart: true, capEnd: false });
    shoe(sx * 0.105, into);
  };
  // the facet of a leg ring nearest the figure's outside (track pants' stripe)
  const sideOf = (i, sx) => { const t = Math.PI / 2 + Math.PI / NL + ((i + 0.5) / NL) * Math.PI * 2; return Math.cos(t) * sx > 0.9; };
  const shoe = (x, into) => {
    const w = 0.055 * Math.min(1.2, gd), q = (z0, z1, y0, y1, w0, w1, c) => { const v = []; for (let i = 0; i < 8; i++) { const up = i & 2, f = i & 4, ww = (f ? w1 : w0) - (up ? 0.008 : 0); v.push([x + (i & 1 ? ww : -ww), up ? y1 : y0, f ? z1 : z0]); } into.hexa(v, c); };
    if (W.shoeKind === 'sandal') { // the bare foot on a sole, two straps over it
      q(-0.07, 0.2, 0, 0.02, w + 0.004, w * 0.9, W.sole);
      q(-0.06, 0.18, 0.02, 0.07, w * 0.85, w * 0.7, skin);
      if (!far) for (const z of [0.02, 0.12]) q(z - 0.015, z + 0.015, 0.03, 0.075, w * 0.9, w * 0.9, W.shoes);
      return;
    }
    const tall = W.shoeKind === 'boot' ? 0.16 : W.shoeKind === 'shoe' ? 0.085 : 0.1;
    q(-0.075, 0.21, 0, 0.028, w + 0.006, w * 0.9 + 0.006, W.sole); // the sole
    if (far) { q(-0.07, 0.2, 0.028, tall, w, w * 0.85, W.shoes); return; }
    q(-0.07, 0.07, 0.028, tall, w, w * 0.98, W.shoes); // heel and instep
    q(0.07, 0.205, 0.028, 0.075, w * 0.98, w * 0.8, W.shoes); // the toe
    if (W.shoeKind === 'trainer' && light(W.shoes) < 0.6) q(0.13, 0.21, 0.028, 0.06, w * 0.86, w * 0.8, W.sole); // a toe cap
  };
  for (const sx of [-1, 1]) {
    if (sit) continue;
    const L = rig ? (rig.legs[sx] = new PartBuilder()) : pb;
    leg(sx, L);
    if (rig) rig.legAt[sx] = [sx * HIP_X, P(HIP), 0];
  }
  if (sit) for (const sx of [-1, 1]) { // seated: thighs out over the seat edge, shins down, the feet on the ground
    const H0 = [sx * HIP_X, sit + 0.08, 0], K = [sx * 0.105, sit + 0.07, 0.44], A = [sx * 0.105, 0.1, 0.47];
    tube(pb, [H0, K, A], [[0.1 * gd, 0.105 * gd], [0.075, 0.08], [0.07, 0.075]], W.bottomKind === 'shorts' ? [W.bottom, skin] : W.bottom, NL, { capStart: true });
    pb.box(sx * 0.105, 0.014, 0.54, 0.12, 0.028, 0.29, W.sole);
    pb.box(sx * 0.105, 0.06, 0.53, 0.105, 0.07, 0.26, W.shoes);
  }
  const upper = pb.pos.length / 3; // when seated, everything from here up drops onto the seat
  // --- the torso: coloured by height (trousers to the waist, the top's hem band, its yoke) and, for the tank top, bare
  // above the chest ---
  const tp = TOR.map(([y, a, b, cz]) => [P(y), a * (y > 0.8 && y < 1.42 ? g : 1), b * (y > 0.8 && y < 1.42 ? gd : 1), cz]);
  const yoke = top === 'tracksuit' ? 1.3 : null;
  const cuts = new Set((far ? tp.filter((_, i) => i !== 2 && i !== 4) : tp).map((t) => t[0]));
  for (const y of far ? [Math.max(0.79, hemY)] : [Math.max(0.79, hemY), hemY + 0.05, 0.965, 1.005, ...(yoke ? [yoke] : []), 1.34]) if (y > 0.785 && y < 1.47) cuts.add(P(y));
  // rows of the top's own surface in another colour (not bands laid on it): a striped top's stripes (o.stripes, from
  // just under the collar down to the hem), a puffer's quilting, a caller's bands (o.bands [{ y0, y1, color }])
  const SP = o.stripes ? { pitch: 0.095, width: 0.045, ...o.stripes } : null, rowBands = [];
  if (SP) for (let c = 1.405; c > hemY + SP.width * 0.6; c -= SP.pitch) rowBands.push([c - SP.width / 2, c + SP.width / 2, SP.color]);
  if (top === 'puffer' && !far) for (const y of [1.0, 1.12, 1.24]) rowBands.push([y - 0.014, y + 0.014, o.quilt ?? shade(col, 0.82)]);
  for (const bd of o.bands ?? []) rowBands.push([bd.y0, bd.y1, bd.color]);
  for (const [a, b] of rowBands) for (const y of [a, b]) if (y > 0.785 && y < 1.47) cuts.add(P(y));
  const ys = [...cuts].sort((a, b) => a - b);
  const torsoAt = (y) => at(tp, y);
  const ribbed = top === 'hoodie' || top === 'tracksuit' || top === 'puffer' || top === 'jacket';
  const torsoCol = (band) => {
    const y = (ys[band] + ys[band + 1]) / 2 / s;
    if (top === 'dress') return col;
    if (!longTop && y < hemY) return W.bottom;
    if (tucked && y > 0.965 && y < 1.005) return '#2a2420'; // the belt
    if (ribbed && !far && y < hemY + 0.05) return top === 'tracksuit' ? acc : shade(col, 0.82); // the hem band
    if (yoke && y > yoke) return acc;
    const rb = rowBands.find(([a, b]) => y > a && y < b);
    if (rb) return rb[2];
    return col;
  };
  loft(pb, ys.map((y) => { const T = torsoAt(y); return ring(N, y, T.a, T.b, 0, T.cz, 2.6); }), torsoCol, { capStart: true });
  if (bare && !longTop) { // a skirt (a dress's, in its colour): A-line from the hips to just past the knee
    const T0 = torsoAt(P(0.9));
    loft(pb, [ring(N, P(0.52), 0.205 * g, 0.172 * gd, 0, 0.004, 2.4), ring(N, P(0.72), 0.198 * g, 0.152 * gd, 0, 0.002, 2.5), ring(N, P(0.9), T0.a + 0.006, T0.b + 0.006, 0, T0.cz, 2.6)], W.bottom);
  }
  // --- the front's details, flat patterns in the cloth (painted on the torso's own facets, not pieces laid on it): a
  // hoodie's pouch and strings, a track top's zip, an open jacket's T-shirt and edges, the shirt's V, lapels and tie, a
  // shirt's placket, a tank's straps, a tee's neckline ---
  const rows = ys.map((y) => { const T = torsoAt(y); return [y, ring(N, y, T.a, T.b, 0, T.cz, 2.6)]; }), ny = TOR[TOR.length - 1][0];
  const paint = (pts, c, lift = 0.0018) => paintOn(pb, rows, pts.map(([x, y]) => [x, P(y)]), c, { lift });
  const rect = (x0, x1, y0, y1) => [[Math.min(x0, x1), y0], [Math.max(x0, x1), y0], [Math.max(x0, x1), y1], [Math.min(x0, x1), y1]];
  if (!far) {
    if (top === 'hoodie') {
      paint([[-0.12, 0.9], [0.12, 0.9], [0.1, 1.06], [-0.1, 1.06]], shade(col, 0.88)); // the pouch
      if (!W.hoodUp) for (const sx of [-1, 1]) paint(rect(sx * 0.035, sx * 0.045, 1.24, 1.43), acc); // the strings
    }
    if (top === 'tracksuit') paint(rect(-0.005, 0.005, hemY + 0.05, 1.44), mix(col, '#ffffff', 0.6)); // the zip
    if (top === 'jacket') { // open over a T-shirt (up to its neck), its edges a darker shade
      paint(rect(-0.055, 0.055, hemY + 0.05, ny + 0.012), W.under);
      for (const sx of [-1, 1]) paint(rect(sx * 0.075, sx * 0.055, hemY + 0.05, ny + 0.012), shade(col, 0.86));
    }
    if (top === 'suit' || top === 'coat') { // the shirt's V between the lapels, the tie
      const vb = top === 'suit' ? 1.15 : 1.2; // (the V's foot: the jacket buttoned under it)
      const vx = (0.07 * (ny + 0.012 - vb)) / (1.44 - vb); // (the shirt's V right up to the collar: no band of jacket between)
      const V = [[-vx, ny + 0.012], [vx, ny + 0.012], [0, vb]];
      paint(V, o.shirt ?? '#f2f0ea');
      for (const sx of [-1, 1]) paint([[sx * 0.072, 1.445], [sx * 0.115, 1.39], [sx * 0.012, vb - 0.02], [sx * 0.002, vb]], shade(col, 0.8), 0.0026);
      if (top === 'suit') { // the tie: its knot under the collar (the folded cloth a shade apart), then the blade on down,
        // cut by the V's sides, so it goes on behind the jacket where the lapels close over it
        const tc = o.tie ?? W.under, knotC = light(tc) < 0.2 ? mix(tc, '#ffffff', 0.1) : shade(tc, 0.72);
        const blade = clipConvex([[-0.012, 1.428], [0.012, 1.428], [0.025, 1.25], [0.025, 1.0], [-0.025, 1.0], [-0.025, 1.25]], V);
        const knot = clipConvex([[-0.02, 1.468], [0.02, 1.468], [0.012, 1.428], [-0.012, 1.428]], V);
        if (blade.length >= 3) paint(blade, tc, 0.003);
        if (knot.length >= 3) paint(knot, knotC, 0.003);
      }
    }
    if (top === 'shirt') paint(rect(-0.01, 0.01, 1.0, 1.42), shade(col, 0.9)); // the placket
    // the neckline: a round neck (on most tees), a V, a sleeveless top's deeper scoop
    if (top === 'tank') paint([[-0.07, ny + 0.012], [0.07, ny + 0.012], [0.055, ny - 0.04], [0.025, ny - 0.06], [-0.025, ny - 0.06], [-0.055, ny - 0.04]], skin);
    else if ((top === 'tee' || top === 'dress') && W.neck === 'v') paint([[-0.058, ny + 0.012], [0.058, ny + 0.012], [0, ny - 0.07]], skin);
    else if (top === 'tee' || top === 'dress') paint([[-0.05, ny + 0.012], [0.05, ny + 0.012], [0.04, ny - 0.028], [0.02, ny - 0.04], [-0.02, ny - 0.04], [-0.04, ny - 0.028]], skin);
  }
  // the collar (a ring round the neck's foot) only on what has one: a shirt's (a suit's shirt's), a track top's zip-up
  // collar, a puffer's stand-up one; a hood down behind it or up round the head, a coat's skirt
  if (!far && (top === 'shirt' || top === 'suit' || top === 'tracksuit' || top === 'puffer')) {
    const cc = top === 'shirt' ? col : top === 'suit' ? (o.shirt ?? '#f2f0ea') : top === 'tracksuit' ? acc : shade(col, 0.82);
    const hi = top === 'shirt' || top === 'puffer' ? 1.5 : 1.48;
    loft(pb, [ring(N, P(1.43), 0.095, 0.076, 0, -0.004, 2.4), ring(N, P(hi), 0.075, 0.068, 0, -0.008, 2.4)], cc);
  }
  if (top === 'hoodie' && !W.hoodUp) loft(pb, [ring(N, P(1.39), 0.13, 0.065, 0, -0.09, 2.4), ring(N, P(1.5), 0.11, 0.058, 0, -0.105, 2.4)], [col], { capEnd: true });
  if (longTop) { const Tc = torsoAt(P(0.88)); loft(pb, [ring(N, P(0.5), 0.22 * g, 0.155 * gd, 0, 0, 2.4), ring(N, P(0.88), Tc.a + 0.016, Tc.b + 0.016, 0, Tc.cz, 2.6)], col, { capStart: true }); }
  // --- neck and head ---
  const nk = W.fem ? 0.86 : 1; // (her neck slimmer)
  loft(pb, [ring(NL, P(1.45), 0.058 * nk, 0.056 * nk, 0, 0.002), ring(NL, P(1.54), 0.052 * nk, 0.05 * nk, 0, 0.008)], skin);
  const hp = HEAD.map(([y, a, b, cz]) => [P(y), a, b, cz]), hpDraw = far ? HEAD_FAR.map((i) => hp[i]) : hp;
  loft(pb, hpDraw.map(([y, a, b, cz]) => ring(NH, y, a, b, 0, cz, 2.25)), skin, { capEnd: true, capStart: true });
  const headAt = (y) => at(hp, y);
  const face = (x, y, lift = 0.0015) => { const T = headAt(y), f = Math.max(0, 1 - Math.abs(x / T.a) ** 2.25) ** (1 / 2.25); return [x, y, T.cz + T.b * f + lift]; };
  // the face: two big round black eyes and nothing else (no brows, nose, mouth or glasses)
  for (const sx of [-1, 1]) { // (almond-shaped, the outer corners a touch up)
    const x0 = sx * 0.031, y0 = 1.612, C = face(x0, P(y0 + 0.001), 0.0015), R = almond(x0, y0, sx, far ? 3 : 6).map(([x, y]) => face(x, P(y), 0.0015));
    for (let i = 0; i < R.length; i++) facetTo(pb, [C, R[i], R[(i + 1) % R.length]], '#121214', [0, 0, 1]);
  }
  const earsHidden = ['long', 'fringe', 'bob', 'afro'].includes(W.hairStyle) || W.hoodUp || o.trapper;
  if (!far && !earsHidden) for (const sx of [-1, 1]) { const T = headAt(P(1.6)); pb.box(sx * (T.a + 0.003), P(1.598), T.cz - 0.012, 0.012, 0.042, 0.03, shade(skin, 0.9)); } // the ears
  // the hair: a shell over the round crown down to its hairline (shellRings), in its style
  const capped = !!(o.cap || o.trapper || W.head), hs = W.hairStyle, NHH = far ? 8 : near ? 16 : 12;
  const shell = (K, t, top, c, opt = {}) => loft(pb, shellRings(NHH, K, t, top, { ...opt, far, ...(far ? { steps: 3 } : {}) }).map((R) => R.map(([x, y, z]) => [x, P(y), z])), c, { capEnd: true });
  if (hs !== 'bald' && !o.trapper && !W.hoodUp) {
    const hc = hs === 'buzz' ? mix(hair, skin, 0.35) : hair;
    if (hs === 'long' || hs === 'fringe') shell(LINES[hs], 0.012, 0.02, hc, { drop: 1.35, flare: 0.012 });
    else if (hs === 'bob') shell(LINES.bob, 0.016, 0.022, hc, { drop: 1.49, flare: 0.016 });
    else if (hs === 'afro') shell(LINES.short, 0.032, 0.05, hc);
    else if (hs === 'tousled') shell(LINES.short, 0.016, 0.03, hc, { wavy: true }); // short, wavy, a little fuller
    else shell(LINES.short, { buzz: 0.003, crop: 0.006, ponytail: 0.008, bun: 0.008 }[hs] ?? 0.01, { buzz: 0.004, crop: 0.009, ponytail: 0.012, bun: 0.012 }[hs] ?? 0.018, hc, { quiff: hs === 'side' });
    if (hs === 'ponytail') tube(pb, [[0, P(1.676), -0.098], [0, P(1.6), -0.132], [0, P(1.47), -0.135]], [[0.03, 0.026], [0.034, 0.03], [0.014, 0.014]], hc, far ? 4 : 6, { capStart: true, capEnd: true });
    if (hs === 'bun') loft(pb, [[1.664, 0.022], [1.684, 0.04], [1.712, 0.04], [1.73, 0.02]].map(([y, r]) => ring(far ? 6 : 8, P(y), r, r * 0.9, 0, -0.112, 2.2)), hc, { capStart: true, capEnd: true });
  }
  // headwear: a baseball cap (the caller's, or theirs: some worn backwards), a beanie, a trapper hat; a hood up
  const H0 = headAt(P(1.64)), capC = o.cap ?? (W.head === 'cap' ? W.headCol : null);
  if (capC && (o.capStyle === 'police' || o.capBand)) { // a police officer's peaked cap: the checkered band, a crown flaring to a flat top, a short black visor, the badge
    const Hc = headAt(P(1.65)), band = o.capBand ?? '#f2f2ee';
    loft(pb, [1.648, 1.668, 1.688].map((y) => ring(NH, P(y), Hc.a + 0.022, Hc.b + 0.022, 0, Hc.cz, 2.25)), (r, i) => ((i + r) % 2 ? band : o.capChecks ?? '#15171d'));
    loft(pb, [ring(NH, P(1.688), Hc.a + 0.022, Hc.b + 0.022, 0, Hc.cz, 2.25), ring(NH, P(1.738), Hc.a + 0.036, Hc.b + 0.042, 0, Hc.cz - 0.006, 2.4), ring(NH, P(1.756), Hc.a + 0.04, Hc.b + 0.047, 0, Hc.cz - 0.008, 2.4)], capC, { capEnd: true });
    capPeak(pb, P, '#101116', 1, 0.022, { y0: 1.65, len: 0.055, droop: 0.012 }); // (the visor over the brow, the eyes clear under it)
    if (!far) pb.box(0, P(1.714), Hc.cz + Hc.b + 0.034, 0.028, 0.03, 0.008, '#d9b24a');
  } else if (capC) {
    shell(LINES.cap, 0.02, 0.03, capC);
    capPeak(pb, P, capC, W.backCap && !o.cap ? -1 : 1);
  }
  if (W.head === 'beanie') {
    shell(LINES.beanie, 0.018, 0.045, W.headCol);
    if (!far) loft(pb, [ring(NH, P(1.638), H0.a + 0.024, H0.b + 0.024, 0, H0.cz - 0.004, 2.3), ring(NH, P(1.672), H0.a + 0.024, H0.b + 0.024, 0, H0.cz - 0.004, 2.3)], shade(W.headCol, 0.8)); // its turn-up, above the eyes
  }
  if (o.trapper) {
    const fur = o.fur ?? '#8a6a48';
    loft(pb, [ring(NH, P(1.625), H0.a + 0.014, H0.b + 0.014, 0, H0.cz, 2.3), ring(NH, P(1.752), H0.a * 0.8, H0.b * 0.8, 0, H0.cz, 2.3)], o.trapper, { capEnd: true });
    loft(pb, [ring(NH, P(1.615), H0.a + 0.022, H0.b + 0.022, 0, H0.cz, 2.3), ring(NH, P(1.65), H0.a + 0.022, H0.b + 0.022, 0, H0.cz, 2.3)], fur);
    for (const sx of [-1, 1]) pb.box(sx * (H0.a + 0.017), P(1.585), H0.cz - 0.005, 0.018, 0.08, 0.08, fur);
  }
  if (top === 'hoodie' && W.hoodUp) shell(LINES.hood, 0.024, 0.032, col, { drop: 1.42, flare: 0.02 }); // up round the head, the face open
  // --- the measurements callers dress by (person()'s pb.fig) ---
  const T3 = [0.9, 1.24, 1.44].map((y) => { const T = torsoAt(P(y)); return { y: P(y), w: 2 * T.a, d: 2 * T.b, z: T.cz }; });
  const TD = ys.map((y) => { const T = torsoAt(y); return { y, w: 2 * T.a, d: 2 * T.b, z: T.cz }; });
  const sleeve = o.sleeve === 'long' ? 'long' : top === 'tank' || top === 'tee' || top === 'dress' || o.sleeve === 'short' ? 'short' : top === 'shirt' ? 'rolled' : 'long';
  const fig = pb.fig = {
    v2: true, k: 0.86 * s, g, df: gd, am: 1, sh: P(1.395), hip: P(0.9), T: T3, TD, coat: col, sleeve: sleeve === 'long' ? col : skin, sleeveKind: sleeve,
    handColor: o.gloves ?? skin, skin, cuff: o.cuff ?? (ribbed ? (top === 'tracksuit' ? acc : shade(col, 0.82)) : top === 'suit' || top === 'coat' ? (o.shirt ?? '#f2f0ea') : shade(col, 0.85)),
    accent: acc, style: top, lod, tank: top === 'tank', raglan: top === 'tracksuit' ? acc : null, stripes: SP, sleeveBands: o.sleeveBands ?? null,
    rows, paint: (into, poly, c, opt = {}) => paintOn(into, fig.rows, poly, c, { lift: 0.0026, ...opt }), band: (into, y, h, c) => bandOn(into, fig.rows, y, h, c, 0.0026),
    shoulder: [shX * Math.min(1.15, g), P(SH), 0], feet: 0.105, armOut: W.fem ? 0.045 : 0, skirt: bare && !longTop, fem: W.fem,
    ring: (y, grow = 0) => { const T = torsoAt(y); return ring(N, y, T.a + grow, T.b + grow, 0, T.cz, 2.6); },
    head: { y0: P(1.5), y1: P(CROWN), brow: P(1.635), w: 0.156, d: 0.2, top: P(capped ? CROWN + 0.03 : hs === 'bald' ? CROWN : hs === 'afro' ? CROWN + 0.05 : CROWN + 0.018), eye: P(1.613), face: 0.102 },
    hands: {}, detail: near,
  };
  // --- arms ---
  for (const sx of [-1, 1]) {
    if ((o.wave && sx === 1) || o.noArm === sx) continue;
    const pose = o.up === sx ? 'up' : o.reach === sx ? 'reach' : o.phone === sx ? 'phone' : o.arms ?? 'down';
    fig.hands[sx] = personArmV2(rig ? (rig.arms[sx] = new PartBuilder()) : pb, fig, sx, pose);
    if (rig) rig.armAt[sx] = [sx * fig.shoulder[0], fig.shoulder[1], fig.shoulder[2]];
  }
  if (sit) { // the upper body keeps its proportions; it sits down onto the seat
    const drop = P(HIP) - sit - 0.04;
    for (let i = upper * 3 + 1; i < pb.pos.length; i += 3) pb.pos[i] -= drop;
    fig.sh -= drop; fig.hip -= drop; fig.shoulder[1] -= drop;
    for (const t of [...fig.T, ...fig.TD]) t.y -= drop;
    for (const key of ['y0', 'y1', 'brow', 'top', 'eye']) fig.head[key] -= drop;
    for (const k in fig.hands) fig.hands[k][1] -= drop;
    const r0 = fig.ring; fig.ring = (y, grow) => r0(y + drop, grow).map(([x, yy, z]) => [x, yy - drop, z]);
    fig.rows = fig.rows.map(([y, R]) => [y - drop, R.map(([x, yy, z]) => [x, yy - drop, z])]);
  }
  if (rig) {
    for (const [parts, atp] of [[rig.legs, rig.legAt], [rig.arms, rig.armAt]]) for (const k in parts) {
      const Pp = parts[k].pos, [x, y, z] = atp[k];
      for (let i = 0; i < Pp.length; i += 3) { Pp[i] -= x; Pp[i + 1] -= y; Pp[i + 2] -= z; }
    }
    pb.rig = rig;
  }
  return pb;
}

/** Where a hanging ('down') arm of a buildPerson() figure runs, about its shoulder pivot (a walker's arm part): the
 *  shoulder S, elbow E and wrist W — for dressing the arm (bands on a sleeve). */
export function armDown(fig, sx) {
  const out = fig.armOut ?? 0, [e, w] = POSES.down;
  const E = [sx * (e[0] + out * 0.6), e[1], e[2]];
  return { S: [0, 0, 0], E, W: [E[0] + sx * (w[0] + out * 0.4), E[1] + w[1], E[2] + w[2]] };
}
/**
 * One arm of a buildPerson() figure, posed (POSES), on side sx (±1): from under the shoulder line down — the sleeve
 * (long with its cuff, short and loose, rolled to the elbow, or none) over the upper arm, elbow and forearm, then the
 * hand: palm, curled fingers, thumb. `origin`: built about its shoulder joint at (0, 0, 0). Returns the hand's centre.
 */
export function personArmV2(pb, fig, sx, pose = 'down', { origin = false } = {}) {
  const lod = fig.lod ?? 1, NL = lod >= 2 ? 6 : 8, Pz = POSES[pose] ?? POSES.down;
  const S = origin ? [0, 0, 0] : [sx * fig.shoulder[0], fig.shoulder[1], fig.shoulder[2]], out = pose === 'down' ? fig.armOut ?? 0 : 0;
  const E = [S[0] + sx * (Pz[0][0] + out * 0.6), S[1] + Pz[0][1], S[2] + Pz[0][2]];
  const W = Pz[1] ? [E[0] + sx * (Pz[1][0] + out * 0.4), E[1] + Pz[1][1], E[2] + Pz[1][2]]
    : [S[0] - sx * (fig.shoulder[0] - fig.head.w / 2 - 0.02), fig.head.eye - (origin ? fig.shoulder[1] : 0) - 0.02, S[2] + 0.05]; // (phone: by the cheek)
  const g = Math.min(1.2, 1 + (fig.g - 1) * 0.7) * (fig.fem ? 0.86 : 1), cl = fig.coat, sk = fig.skin, kind = fig.sleeveKind ?? 'long';
  // the run: the shoulder (tucked in under the torso's shoulder line), the deltoid, upper arm, elbow, forearm, cuff, wrist
  const all = [[S[0] - sx * 0.025, S[1] + 0.004, S[2]], midp(S, E, 0.14), midp(S, E, 0.55), E, midp(E, W, 0.4), midp(E, W, 0.86), W];
  const loose = kind === 'short' ? (fig.fem ? 1.03 : 1.12) : 1; // (a T-shirt's sleeve flares a little; hers fitted)
  const allSecs = [[0.05, 0.05], [0.062, 0.066], [0.058, 0.061], [0.05, 0.053], [0.05, 0.052], [0.046, 0.047], [0.03, 0.032]];
  const keep = lod >= 2 ? [0, 3, 6] : lod === 1 ? [0, 1, 3, 4, 5, 6] : [0, 1, 2, 3, 4, 5, 6];
  let pts = keep.map((i) => all[i]), secs = keep.map((i) => [allSecs[i][0] * g, allSecs[i][1] * g]);
  let u = keep.map((i) => [0, 0.06, 0.25, 0.5, 0.7, 0.9, 1][i]); // (how far along the arm each ring is)
  // rows of the sleeve itself in another colour: a striped top's stripes on a long sleeve, a caller's sleeve bands
  // (fig.sleeveBands [{ u0, u1, color }], u along the arm 0 → 1) — rings at their edges, not bands laid on it
  const SP = fig.stripes && kind === 'long' && lod < 2 ? fig.stripes : null, bandsU = [];
  const armL = Math.hypot(...sub(E, S)) + Math.hypot(...sub(W, E));
  if (SP) for (let c = 0.1; c < 0.86; c += SP.pitch / armL) bandsU.push([c - SP.width / 2 / armL, c + SP.width / 2 / armL, SP.color]);
  if (lod < 2) for (const bd of fig.sleeveBands ?? []) bandsU.push([bd.u0, bd.u1, bd.color]);
  if (bandsU.length) {
    const U = [0, 0.06, 0.25, 0.5, 0.7, 0.9, 1], sample = (t) => {
      let i = 0; while (i < U.length - 2 && t > U[i + 1]) i++;
      const f = (t - U[i]) / (U[i + 1] - U[i]);
      return [midp(all[i], all[i + 1], f), [lerp(allSecs[i][0], allSecs[i + 1][0], f) * g, lerp(allSecs[i][1], allSecs[i + 1][1], f) * g]];
    };
    const us = [...new Set([...u, ...bandsU.flatMap(([a, b]) => [a, b]).filter((t) => t > 0.01 && t < 0.99)])].sort((a, b) => a - b);
    pts = us.map((t) => (u.includes(t) ? pts[u.indexOf(t)] : sample(t)[0]));
    secs = us.map((t) => (u.includes(t) ? secs[u.indexOf(t)] : sample(t)[1]));
    u = us;
  }
  const cols = (band) => {
    const m = (u[band] + u[band + 1]) / 2;
    if (fig.tank) return sk;
    const bd = m < 0.95 && bandsU.find(([a, b]) => m > a && m < b);
    if (bd && (kind !== 'short' || m < 0.22)) return bd[2];
    if (kind === 'short') return m < 0.22 ? (fig.style === 'tank' ? sk : cl) : sk;
    if (kind === 'rolled') return m < 0.42 ? cl : m < 0.52 ? shade(cl, 0.9) : sk;
    if (m > 0.95) return sk;
    if (fig.raglan && m < 0.2) return fig.raglan; // (a track top's contrasting sleeve tops)
    if (lod < 2 && m > 0.82) return fig.cuff;
    return cl;
  };
  const rings = tubeRings(pts, secs.map(([a, b], i) => (u[i] > 0.05 && u[i] < 0.3 && kind === 'short' ? [a * loose, b * loose] : [a, b])), NL);
  loft(pb, rings, cols, { capStart: true, capEnd: false });
  // the hand: a plain mitten on along the forearm (no fingers, no thumb)
  const d = norm(sub(W, E)), H1 = [W[0] + d[0] * 0.085, W[1] + d[1] * 0.085, W[2] + d[2] * 0.085], hc = fig.handColor;
  const tip = [W[0] + d[0] * 0.13, W[1] + d[1] * 0.13, W[2] + d[2] * 0.13];
  const hk = fig.fem ? 0.9 : 1;
  tube(pb, [W, H1, tip], [[0.026 * hk, 0.04 * hk], [0.024 * hk, 0.044 * hk], [0.014 * hk, 0.03 * hk]], hc, lod >= 2 ? 4 : 6, { capStart: true, capEnd: true, p: 3 });
  return [(W[0] + H1[0]) / 2, (W[1] + H1[1]) / 2, (W[2] + H1[2]) / 2];
}

// --- the crowds' figure: instanced in hundreds and seen packed from a distance (park-events.js festivals, the parade's
// spectators, the café diners), so the same build in few six-sided rings (~200 triangles): the body in one colour and
// the head apart, so a crowd can colour each per person ---
const CROWD_TORSO = [[0.8, 0.15, 0.11, 0], [0.9, 0.185, 0.125, -0.005], [1.12, 0.178, 0.125, 0.01], [1.3, 0.2, 0.125, 0.01], [1.405, 0.2, 0.1, 0], [1.44, 0.172, 0.088, -0.004], [1.462, 0.12, 0.078, -0.006], [1.478, 0.066, 0.06, 0]];
const CROWD_HEAD = [[1.46, 0.056, 0.054, 0], [1.52, 0.06, 0.07, 0.02], [1.61, 0.077, 0.098, 0.004], [1.67, 0.073, 0.095, -0.006], [1.705, 0.042, 0.052, -0.01]];
/** A crowd figure's body into `pb`: standing (one arm `up`), sitting on the ground legs out (`sit`), or on a chair at a
 *  table (`chair`: a 0.47 m seat, forearms on the table). */
export function crowdBody(pb, color, { legs = color, up = false, sit = false, chair = false } = {}) {
  const dy = sit ? -0.68 : chair ? -0.3 : 0, T = (rows) => rows.map(([y, a, b, cz]) => ring(6, y + dy, a, b, 0, cz, 2.4));
  loft(pb, T(CROWD_TORSO), color, { capStart: true, capEnd: true });
  for (const sx of [-1, 1]) {
    if (sit) tube(pb, [[sx * 0.095, 0.14, 0], [sx * 0.105, 0.1, 0.45], [sx * 0.105, 0.08, 0.85]], [[0.1, 0.105], [0.075, 0.08], [0.07, 0.075]], legs, 6, { capStart: true });
    else if (chair) {
      tube(pb, [[sx * 0.095, 0.56, -0.02], [sx * 0.105, 0.53, 0.42], [sx * 0.105, 0.06, 0.46]], [[0.1, 0.105], [0.075, 0.08], [0.07, 0.075]], legs, 6, { capStart: true });
      pb.box(sx * 0.105, 0.04, 0.53, 0.11, 0.08, 0.27, legs);
    } else {
      tube(pb, [[sx * 0.105, 0.05, 0.01], [sx * 0.1, 0.48, 0.018], [sx * 0.095, 0.88, 0]], [[0.07, 0.075], [0.075, 0.08], [0.1, 0.105]], legs, 6, { capStart: true });
      pb.box(sx * 0.105, 0.045, 0.06, 0.11, 0.09, 0.27, legs); // the foot
    }
    const S = [sx * 0.19, 1.385 + dy, 0], arm = up && sx > 0 && !sit && !chair;
    const E = arm ? [sx * 0.29, 1.6, 0.03] : chair ? [sx * 0.23, 0.82, 0.06] : [sx * 0.23, 1.07 + dy, 0.01];
    const W = arm ? [sx * 0.31, 1.86, 0.05] : chair ? [sx * 0.2, 0.79, 0.32] : [sx * 0.25, 0.82 + dy, 0.035];
    tube(pb, [[S[0] - sx * 0.02, S[1] + 0.004, 0], E, W], [[0.06, 0.064], [0.052, 0.055], [0.045, 0.047]], color, 6, { capEnd: true });
  }
}
/** A crowd figure's head (and neck) into `pb`, in `skin`; with `hair` or a `beanie`, its cap over the crown. */
export function crowdHead(pb, skin, { hair = null, beanie = null, sit = false, chair = false } = {}) {
  const dy = sit ? -0.68 : chair ? -0.3 : 0;
  loft(pb, CROWD_HEAD.map(([y, a, b, cz]) => ring(6, y + dy, a, b, 0, cz, 2.3)), skin, { capEnd: true });
  const cap = beanie ?? hair;
  if (cap) loft(pb, [ring(6, (beanie ? 1.6 : 1.62) + dy, 0.086, 0.108, 0, 0, 2.3), ring(6, (beanie ? 1.74 : 1.72) + dy, 0.054, 0.07, 0, -0.01, 2.3)], cap, { capEnd: true });
}

// --- the crowds' cuts (crowd.js): the crowd build, better made — eight-sided torso and head, a painted face, hair —
// in a handful of cuts (a zip jacket, a hoodie, a long coat, a puffer and beanie; a tee, a tank top and shorts), each
// vertex marked with its colour slot (0 the top, 1 the trousers, 2 the skin, 3 the hair or hat, 4 its own colour: the
// vertex colour then only shades the slot's) and its part (0 the body, 1 / 2 the legs, 3 / 4 the arms: the crowd
// shader swings them), so one instanced mesh per cut dresses and moves every person in it their own way ---
class SlotBuilder extends PartBuilder {
  constructor() { super(); this.slots = []; this.parts = []; }
  as(slot, part, fn) { const n0 = this.pos.length / 3; fn(this); for (let i = n0; i < this.pos.length / 3; i++) { this.slots.push(slot); this.parts.push(part); } }
  build() {
    const r = super.build();
    r.geometry.setAttribute('slot', new THREE.Float32BufferAttribute(this.slots, 1));
    r.geometry.setAttribute('part', new THREE.Float32BufferAttribute(this.parts, 1));
    return r;
  }
}
const CUT_TORSO = [[0.78, 0.15, 0.11, 0], [0.88, 0.185, 0.125, -0.005], [1.0, 0.172, 0.12, 0.004], [1.12, 0.178, 0.125, 0.01], [1.24, 0.192, 0.132, 0.016], [1.33, 0.205, 0.122, 0.01], [1.405, 0.204, 0.104, 0], [1.436, 0.185, 0.09, -0.004], [1.456, 0.13, 0.08, -0.006], [1.47, 0.066, 0.06, 0]];
const TORSO_FAR = [0, 1, 3, 6, 8, 9], HEAD_FARTHER = [0, 1, 3, 6, 9]; // (the far cut's rings: CUT_TORSO / TORSO_F rows, HEAD rows)
/** m: the finest the full cuts' build goes (the eyes, a hem band, a sole): a crowd figure further off than this spans in
 *  a pixel is drawn as its far cut (crowd.js, sidewalk-crowd.js: CROWD_FEAT / draw-distance.js minAngle). */
export const CROWD_FEAT = 0.06;
const cutCache = new Map();
/** One crowd cut's geometry — 'jacket', 'hoodie', 'coat', 'puffer', 'tee', 'tank' — as a man's, or (':f') a woman's
 *  build and hair, or (':cap') in a baseball cap; standing, seated ('chair', 'bench': on a seat ~0.47 m up, forearms on
 *  a table; 'ground': legs out) or on skates ('skate'). Cached: clone it to instance it.
 *  `far`: the same cut for a figure a few pixels high (crowd.js, sidewalk-crowd.js: past CROWD_FEAT a pixel) — the
 *  silhouette, its colour slots and its swinging parts kept, in six-sided rings and four-sided limbs, the trim finer
 *  than CROWD_FEAT left off (the eyes, the soles, the ribbing and quilting, the zip and the pocket, the tee's neckline,
 *  the hair under a cap): about a third of the triangles. */
export function crowdCut(cut, pose = 'stand', far = false) {
  const key = `${cut}|${pose}${far ? '|far' : ''}`;
  if (cutCache.has(key)) return cutCache.get(key);
  const [base, look] = cut.split(':'), fem = look === 'f', capOn = look === 'cap';
  const b = new SlotBuilder(), TOP = 0, BOT = 1, SKIN = 2, HAIR = 3, FIX = 4, W = '#ffffff', N = far ? 6 : 8, NL = far ? 4 : 6;
  const skate = pose === 'skate', stand = pose === 'stand' || skate, seat = pose === 'chair' || pose === 'bench', dy = pose === 'ground' ? -0.68 : seat ? -0.3 : 0;
  const hem = { jacket: 0.86, hoodie: 0.86, coat: 0.5, puffer: 0.86, tee: 0.95, tank: 0.95 }[base] ?? 0.9;
  const skirt = fem && base === 'tee' && pose === 'stand'; // (her skirt in the bottoms' colour, bare legs, a shorter stride: parts 5 / 6)
  const shoeC = base === 'coat' || skirt ? '#2a2420' : base === 'tank' ? '#3a3632' : '#2c2c30', soleC = base === 'coat' || skirt ? '#1e1c1a' : '#e8e6e0';
  const lk = fem ? 0.94 : 1;
  // the legs (swinging when standing), trousers to the shoe, or shorts (a skirt) over bare legs
  for (const sx of [-1, 1]) {
    const part = stand ? (sx < 0 ? (skirt ? 5 : 1) : skirt ? 6 : 2) : 0;
    let A, Kn, Hp;
    if (stand) { A = [sx * 0.105, 0.06, 0.01]; Kn = [sx * 0.1, 0.48, 0.018]; Hp = [sx * 0.085, 0.9, 0]; }
    else if (seat) { Hp = [sx * 0.095, 0.56, -0.02]; Kn = [sx * 0.105, 0.53, 0.42]; A = [sx * 0.105, 0.07, 0.46]; }
    else { Hp = [sx * 0.095, 0.14, 0]; Kn = [sx * 0.105, 0.1, 0.45]; A = [sx * 0.105, 0.08, 0.85]; }
    const thigh = stand ? [Kn, Hp] : [Hp, Kn], shin = stand ? [A, Kn] : [Kn, A];
    const ts = (stand ? [[0.075, 0.08], [0.086, 0.1]] : [[0.1, 0.105], [0.077, 0.082]]).map(([p, q]) => [p * lk, q * lk]);
    const ss = (stand ? [[0.07, 0.075], [0.075, 0.08]] : [[0.075, 0.08], [0.07, 0.075]]).map(([p, q]) => [p * lk, q * lk]);
    if (skirt) {
      b.as(SKIN, part, () => tube(b, thigh, ts.map(([p, q]) => [p * 0.8, q * 0.8]), W, NL, { capStart: true, capEnd: false }));
      b.as(SKIN, part, () => tube(b, shin, ss.map(([p, q]) => [p * 0.62, q * 0.62]), W, NL, { capStart: false, capEnd: false }));
    } else {
      b.as(BOT, part, () => tube(b, thigh, ts, W, NL, { capStart: true, capEnd: false }));
      if (base === 'tank') b.as(SKIN, part, () => tube(b, shin, ss.map(([p, q]) => [p * 0.62, q * 0.62]), W, NL, { capStart: false, capEnd: false }));
      else b.as(BOT, part, () => tube(b, shin, ss, W, NL, { capStart: false, capEnd: false }));
    }
    const fz = stand ? 0.06 : seat ? 0.53 : 0.95, fy = 0;
    if (pose === 'ground') { b.as(FIX, part, () => b.box(sx * 0.105, 0.1, 0.92, 0.1, 0.14, 0.08, shoeC)); continue; }
    if (far) { const h = skate ? 0.14 : 0.0925; b.as(FIX, part, () => b.box(sx * 0.105, fy + (skate ? 0.06 : h / 2), fz, 0.11, h, 0.27, skate ? '#f2f0ea' : shoeC)); continue; } // (sole and shoe in one)
    b.as(FIX, part, () => b.box(sx * 0.105, fy + 0.014, fz + 0.005, 0.12, 0.028, 0.28, soleC));
    b.as(FIX, part, () => b.box(sx * 0.105, fy + 0.06, fz - 0.005, 0.105, skate ? 0.14 : 0.065, 0.26, skate ? '#f2f0ea' : shoeC)); // (a skater's white boots)
    if (skate) b.as(FIX, part, () => b.box(sx * 0.105, -0.035, 0.065, 0.025, 0.07, 0.36, '#d9dce6')); // the blade, under the boot
  }
  // the torso (his or hers): trousers to the hem, a ribbed hem band, the top (a tank top bare above the chest)
  const tor = (fem ? TORSO_F : CUT_TORSO).map(([y, a, c, cz]) => [y + dy, a, c, cz]), Y = (y) => y + dy;
  const tY = (fem ? TORSO_F : CUT_TORSO).at(-1)[0]; // (the top stops at the neck's foot: no band of it round her neck)
  const rows = far ? tor.filter((_, i) => TORSO_FAR.includes(i)) : tor; // (the rings drawn: the far cut's fewer, on the same profile)
  const seg = (y0, y1, slot, col, capStart = false) => {
    const ys = [Y(y0), ...rows.map((t) => t[0]).filter((y) => y > Y(y0) + (far ? 0.03 : 1e-4) && y < Y(y1) - 1e-4), Y(y1)]; // (no sliver bands in the far cut)
    b.as(slot, 0, () => loft(b, ys.map((y) => { const T = at(tor, y); return ring(N, y, T.a, T.b, 0, T.cz, 2.6); }), col, { capStart }));
  };
  const ribbed = !far && (base === 'jacket' || base === 'hoodie' || base === 'puffer');
  const h0 = Math.max(0.78, hem);
  if (h0 > 0.781) seg(0.78, h0, BOT, W, true);
  const top0 = ribbed ? h0 + 0.05 : h0;
  if (ribbed) seg(h0, top0, TOP, '#c4c4c4', h0 <= 0.781);
  const quilt = base === 'puffer' && !far ? [1.0, 1.12, 1.24].flatMap((y) => [y - 0.014, y + 0.014]) : [];
  if (quilt.length) { const e = [top0, ...quilt, tY]; for (let k = 0; k + 1 < e.length; k++) seg(e[k], e[k + 1], TOP, k % 2 ? '#cfcfcf' : W); } // (the quilting: rows of the cloth)
  else seg(top0, tY, TOP, W, base === 'coat');
  if (skirt) { const T0 = at(tor, Y(0.9)); b.as(BOT, 0, () => loft(b, [ring(N, Y(0.52), 0.205, 0.172, 0, 0.004, 2.4), ring(N, Y(0.72), 0.198, 0.152, 0, 0.002, 2.5), ring(N, Y(0.9), T0.a + 0.006, T0.b + 0.006, 0, T0.cz, 2.6)], W)); }
  // the front's details, flat patterns in the cloth (painted on the torso's own facets), and the collar (no buttons)
  const rowsC = [...new Set([0.78, h0, top0, tY, ...quilt].map(Y).concat(rows.map((t) => t[0]).filter((y) => y > Y(0.78) && y < Y(tY))))]
    .sort((p, q) => p - q).map((y) => { const T = at(tor, y); return [y, ring(N, y, T.a, T.b, 0, T.cz, 2.6)]; });
  const plate = (pts, slot, col) => b.as(slot, 0, () => paintOn(b, rowsC, pts.map(([x, y]) => [x, Y(y)]), col));
  const rectC = (x0, x1, y0, y1) => [[Math.min(x0, x1), y0], [Math.max(x0, x1), y0], [Math.max(x0, x1), y1], [Math.min(x0, x1), y1]];
  if (base === 'jacket' && !far) plate(rectC(-0.006, 0.006, hem + 0.05, 1.44), FIX, '#cfcdc6');
  if (base === 'hoodie' && !far) { plate([[-0.12, 0.9], [0.12, 0.9], [0.1, 1.06], [-0.1, 1.06]], TOP, '#d4d4d4'); for (const sx of [-1, 1]) plate(rectC(sx * 0.034, sx * 0.045, 1.25, 1.43), FIX, '#eeece6'); }
  const ny = tor[tor.length - 1][0] - dy; // (the neck's foot: a tee's round neck, a sleeveless top's deeper scoop, no straps)
  if (base === 'coat') { const vx = (0.07 * (ny + 0.012 - 1.22)) / 0.22; plate([[-vx, ny + 0.012], [vx, ny + 0.012], [0, 1.22]], FIX, '#e6e3dc'); }
  if (base === 'tee' && !far) plate([[-0.05, ny + 0.012], [0.05, ny + 0.012], [0.04, ny - 0.028], [0.02, ny - 0.04], [-0.02, ny - 0.04], [-0.04, ny - 0.028]], SKIN, W);
  if (base === 'tank') plate([[-0.07, ny + 0.012], [0.07, ny + 0.012], [0.055, ny - 0.04], [0.025, ny - 0.06], [-0.025, ny - 0.06], [-0.055, ny - 0.04]], SKIN, W);
  if (base === 'coat') { const Tc = at(tor, Y(0.88)); b.as(TOP, 0, () => loft(b, [ring(N, Y(0.5), 0.22, 0.155, 0, 0, 2.4), ring(N, Y(0.88), Tc.a + 0.016, Tc.b + 0.016, 0, Tc.cz, 2.6)], W, { capStart: true })); }
  if (base === 'puffer') b.as(TOP, 0, () => loft(b, [ring(N, Y(1.43), 0.095, 0.076, 0, -0.004, 2.4), ring(N, Y(1.5), 0.075, 0.068, 0, -0.008, 2.4)], '#d0d0d0')); // (its stand-up collar; nothing else has one)
  if (base === 'hoodie') b.as(TOP, 0, () => loft(b, [ring(N, Y(1.39), 0.13, 0.065, 0, -0.09, 2.4), ring(N, Y(1.5), 0.11, 0.058, 0, -0.105, 2.4)], W, { capEnd: true }));
  // the neck, the head (round on top), two almond black eyes, the hair or the hat
  const nk = fem ? 0.86 : 1;
  b.as(SKIN, 0, () => loft(b, [ring(NL, Y(1.45), 0.058 * nk, 0.056 * nk, 0, 0.002), ring(NL, Y(1.54), 0.052 * nk, 0.05 * nk, 0, 0.008)], W));
  const hp = (far ? HEAD_FARTHER : HEAD_FAR).map((i) => HEAD[i]).map(([y, a, c, cz]) => [Y(y), a, c, cz]);
  b.as(SKIN, 0, () => loft(b, hp.map(([y, a, c, cz]) => ring(N, y, a, c, 0, cz, 2.25)), W, { capStart: true, capEnd: true }));
  const face = (x, y) => { const T = at(hp, Y(y)), f = Math.max(0, 1 - Math.abs(x / T.a) ** 2.25) ** (1 / 2.25); return [x, Y(y), T.cz + T.b * f + 0.002]; };
  if (!far) for (const sx of [-1, 1]) b.as(FIX, 0, () => {
    const C = face(sx * 0.031, 1.613), R = almond(sx * 0.031, 1.612, sx, 4).map(([x, y]) => face(x, y));
    for (let i = 0; i < R.length; i++) facetTo(b, [C, R[i], R[(i + 1) % R.length]], '#121214', [0, 0, 1]);
  });
  const shellB = (slot, K, t, top, opt = {}, col = W) => b.as(slot, 0, () => loft(b, shellRings(N, K, t, top, { ...opt, far: true, ...(far ? { steps: 2 } : {}) }).map((R) => R.map(([x, y, z]) => [x, Y(y), z])), col, { capEnd: true }));
  if (base === 'puffer') shellB(HAIR, LINES.beanie, 0.018, 0.045); // (a beanie: its colour the hair slot's)
  else if (capOn) { if (!far) shellB(FIX, LINES.short, 0.008, 0.014, { steps: 2 }, '#2a1d16'); shellB(HAIR, LINES.cap, 0.02, 0.03); b.as(HAIR, 0, () => capPeak(b, Y, W)); }
  else if (fem && (base === 'tee' || base === 'coat')) shellB(HAIR, LINES.long, 0.012, 0.02, { drop: 1.35, flare: 0.012 });
  else if (fem && base === 'jacket') shellB(HAIR, LINES.bob, 0.016, 0.022, { drop: 1.49, flare: 0.016 });
  else if (fem) { shellB(HAIR, LINES.short, 0.008, 0.012); b.as(HAIR, 0, () => tube(b, [[0, Y(1.676), -0.098], [0, Y(1.6), -0.132], [0, Y(1.47), -0.135]], [[0.03, 0.026], [0.034, 0.03], [0.014, 0.014]], W, far ? 4 : 5, { capStart: true, capEnd: true })); }
  else shellB(HAIR, LINES.short, 0.009, 0.016);
  // the arms: hanging and swinging when standing (on the table when seated): sleeve and cuff, or bare, the hand
  const shx = fem ? SH_X_F : SH_X, out = fem ? 0.045 : 0, ak = fem ? 0.86 : 1; // (her arms slimmer)
  const tb = (pts, ss, ...rest) => tube(b, pts, ss.map(([p, q]) => [p * ak, q * ak]), ...rest);
  for (const sx of [-1, 1]) {
    const part = stand ? (sx < 0 ? 3 : 4) : 0;
    const S = [sx * shx, Y(SH), 0], S0 = [S[0] - sx * 0.025, S[1] + 0.004, 0];
    const E = stand || pose === 'ground' ? [S[0] + sx * (0.04 + out * 0.6), S[1] - 0.315, -0.01] : [sx * 0.23, 0.85, 0.06];
    const Wr = stand || pose === 'ground' ? [E[0] + sx * (0.02 + out * 0.4), E[1] - 0.25, E[2] + 0.035] : [sx * 0.2, 0.8, 0.32];
    const Sd = midp(S, E, 0.15), Mid = midp(S, E, 0.6), Cf = midp(E, Wr, 0.82);
    const secs = { S0: [0.05, 0.05], Sd: [0.062, 0.066], Mid: [0.056, 0.059], E: [0.05, 0.053], Cf: [0.046, 0.047], W: [0.03, 0.032] };
    if (base === 'tank') b.as(SKIN, part, () => tb(far ? [S0, E, Wr] : [S0, Sd, E, Wr], far ? [[0.05, 0.053], [0.042, 0.044], [0.03, 0.032]] : [secs.S0, [0.05, 0.053], [0.042, 0.044], [0.03, 0.032]], W, NL, { capStart: true, capEnd: false }));
    else if (base === 'tee') {
      b.as(TOP, part, () => tb(far ? [S0, Mid] : [S0, Sd, Mid], far ? [[0.068, 0.072], [0.066, 0.07]] : [secs.S0, [0.068, 0.072], [0.066, 0.07]], W, NL, { capStart: true, capEnd: true }));
      b.as(SKIN, part, () => tb([Mid, E, Wr], [[0.045, 0.047], [0.042, 0.044], [0.03, 0.032]], W, NL, { capStart: false, capEnd: false }));
    } else if (far) b.as(TOP, part, () => tb([S0, E, Wr], [secs.Sd, secs.E, [0.044, 0.045]], W, NL, { capStart: true, capEnd: true })); // (sleeve and cuff in one)
    else {
      b.as(TOP, part, () => tb([S0, Sd, E, Cf], [secs.S0, secs.Sd, secs.E, secs.Cf], W, NL, { capStart: true, capEnd: false }));
      b.as(TOP, part, () => tb([Cf, Wr], [secs.Cf, [0.044, 0.045]], ribbed ? '#c4c4c4' : W, NL, { capStart: false, capEnd: true }));
    }
    const d = norm(sub(Wr, E)), Hd = [Wr[0] + d[0] * 0.13, Wr[1] + d[1] * 0.13, Wr[2] + d[2] * 0.13];
    b.as(SKIN, part, () => tb([Wr, Hd], [[0.026, 0.042], [0.016, 0.032]], W, far ? 3 : 4, { capStart: true, capEnd: true, p: 3 })); // (a mitten)
  }
  const g = b.build().geometry;
  cutCache.set(key, g);
  return g;
}
