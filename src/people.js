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
const centre = (R) => R.reduce((m, p) => [m[0] + p[0] / R.length, m[1] + p[1] / R.length, m[2] + p[2] / R.length], [0, 0, 0]);
/** A convex polygon, turned to face away from C. */
function facet(pb, P, c, C) {
  const m = centre(P), n = cross(sub(P[1], P[0]), sub(P[2], P[0])), o = sub(m, C);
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
  [1.33, 0.205, 0.122, 0.01], [1.395, 0.205, 0.1, 0], [1.44, 0.14, 0.082, -0.006], [1.475, 0.066, 0.06, 0],
];
const HEAD = [ // chin → jaw → cheeks → eyes → brow → temples → crown
  [1.5, 0.032, 0.03, 0.068], [1.522, 0.06, 0.07, 0.022], [1.565, 0.072, 0.09, 0.008], [1.61, 0.077, 0.098, 0.004],
  [1.635, 0.078, 0.1, 0], [1.668, 0.073, 0.095, -0.006], [1.69, 0.053, 0.07, -0.01], [1.703, 0.015, 0.02, -0.012],
];
const HIP = 0.87, HIP_X = 0.095, SH = 1.36, SH_X = 0.19; // the joints the rig turns about (the shoulder's under its line)
// arm poses: the elbow's offset from the shoulder joint, then the wrist's from the elbow (m; x mirrored on −x)
const POSES = {
  down: [[0.04, -0.29, -0.01], [0.02, -0.25, 0.035]], // hanging, a little out from the hips, the elbow just bent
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
/**
 * The outfit: the caller's options first (a tie: a suit; long: a coat; quilt: a puffer; hood: a hoodie; shirt: a shirt or
 * an open jacket over it; short sleeves: a tee), the rest from the person's own seed.
 */
function outfit(o) {
  const coat = o.coat ?? '#3a3f55', seed = hash(`${coat}|${o.legs}|${o.skin}|${o.hair}|${o.seed ?? ''}`);
  const r = (k) => ((Math.imul(seed ^ (k * 0x9e3779b1), 0x85ebca6b) >>> 0) % 10007) / 10007;
  const pick = (k, arr) => arr[Math.floor(r(k) * arr.length) % arr.length];
  const top = o.style ?? (o.tie ? 'suit' : o.long ? 'coat' : o.quilt ? 'puffer' : o.hood ? 'hoodie' : o.shirt ? (r(1) < 0.5 ? 'shirt' : 'jacket') : o.sleeve === 'short' ? (r(2) < 0.75 ? 'tee' : 'tank') : pick(3, TOPS));
  const accent = o.band ?? (top === 'tracksuit' ? (light(coat) > 0.7 ? pick(4, ACCENTS.slice(1)) : r(5) < 0.55 ? '#ecebe5' : pick(6, ACCENTS)) : top === 'hoodie' ? (r(7) < 0.5 ? shade(coat, 0.75) : mix(coat, '#ffffff', 0.45)) : shade(coat, 0.75));
  const under = o.shirt ?? pick(8, TEES.filter((c) => c !== coat));
  const bottomKind = o.legs ? (top === 'tank' || (top === 'tee' && r(9) < 0.3) ? 'shorts' : top === 'tracksuit' ? 'track' : 'trousers') : top === 'tracksuit' ? 'track' : top === 'tank' || (top === 'tee' && r(9) < 0.3) ? 'shorts' : r(10) < 0.55 ? 'jeans' : 'trousers';
  const bottom = top === 'tracksuit' && !o.legs ? coat : top === 'suit' && !o.legs ? coat : o.legs ?? (bottomKind === 'jeans' ? pick(11, JEANS) : pick(12, ['#2c2f3c', '#3a3b44', '#6b5a44', '#4a4f57', '#24242c', '#8a7a62']));
  const shoeKind = top === 'suit' || top === 'coat' ? 'shoe' : bottomKind === 'shorts' && r(13) < 0.55 ? 'sandal' : r(14) < 0.2 ? 'boot' : 'trainer';
  const shoes = o.shoes ?? (shoeKind === 'trainer' ? pick(15, ['#f2f0ea', '#24242c', '#8a8f9c', '#d8392e', '#2f6fd6']) : shoeKind === 'boot' ? pick(16, ['#5a4030', '#24222c', '#7a5a3a']) : shoeKind === 'sandal' ? '#2a2622' : '#16141a');
  const hairStyle = o.hairStyle ?? pick(17, ['short', 'short', 'crop', 'spiky', 'side', 'long', 'buzz', 'bald']);
  const head = o.cap || o.trapper ? null : r(18) < 0.14 ? 'beanie' : r(19) < 0.12 ? 'cap' : null;
  return {
    top, coat, accent, under, bottomKind, bottom, shoeKind, shoes, sole: o.sole ?? (shoeKind === 'trainer' ? '#ecebe5' : '#1e1c1a'),
    hairStyle, head, headCol: pick(20, ['#24242c', '#d8392e', '#2f6fd6', '#e0b33a', '#2f9a4a', '#8a8f9c']), hoodUp: o.hoodUp ?? (top === 'hoodie' && r(21) < 0.4),
    glasses: o.glasses ?? (r(22) < 0.15 ? (r(23) < 0.5 ? '#141414' : '#3a3a3a') : null), beard: o.beard ?? (r(24) < 0.18),
    girth: o.girth ?? (o.wide ? 1.4 : 0.94 + r(25) * 0.18), tall: 1 + (r(26) - 0.5) * 0.035, pocket: r(27) < 0.6,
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
  const longTop = top === 'coat', hemY = { tee: 0.95, tank: 0.95, hoodie: 0.86, tracksuit: 0.88, jacket: 0.86, shirt: 0.99, suit: 0.8, coat: 0.5, puffer: 0.86 }[top];
  const tucked = top === 'shirt' || top === 'suit';
  // --- the legs: loose trousers (or shorts over bare shins), the shoes ---
  const legPts = (sx) => [[sx * 0.105, P(0.05), 0.01], [sx * 0.102, P(0.3), 0.012], [sx * 0.1, P(0.48), 0.018], [sx * 0.098, P(0.7), 0.008], [sx * HIP_X, P(0.9), 0]];
  const legSecs = W.bottomKind === 'shorts'
    ? [[0.034, 0.036], [0.048, 0.052], [0.056, 0.058], [0.085, 0.09], [0.1, 0.105]]
    : [[0.07, 0.075], [0.072, 0.077], [0.075, 0.08], [0.088, 0.094], [0.1, 0.105]];
  const leg = (sx, into) => {
    const pts = legPts(sx), secs = legSecs.map(([a, b]) => [a * gd, b * gd]);
    const keep = far ? [0, 2, 4] : near ? [0, 1, 2, 3, 4] : [0, 2, 3, 4];
    const kp = keep.map((i) => pts[i]), ks = keep.map((i) => secs[i]);
    // (shorts: the bare shin below the knee, the hem a touch wider; track pants: white stripes down the outer side)
    const colors = (band, side) => {
      const y = (kp[band][1] + kp[band + 1][1]) / 2 / s;
      if (W.bottomKind === 'shorts' && y < 0.5) return skin;
      if (W.bottomKind === 'track' && !far && sideOf(side, sx)) return acc;
      return W.bottom;
    };
    loft(into, tubeRings(kp, ks, NL), colors, { capStart: true, capEnd: false });
    if (W.bottomKind === 'shorts' && !far) loft(into, [ring(NL, P(0.5), 0.064 * gd, 0.066 * gd, sx * 0.1, 0.018), ring(NL, P(0.56), 0.07 * gd, 0.072 * gd, sx * 0.1, 0.016)], W.bottom);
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
  const tp = TORSO.map(([y, a, b, cz]) => [P(y), a * (y > 0.8 && y < 1.42 ? g : 1), b * (y > 0.8 && y < 1.42 ? gd : 1), cz]);
  const yoke = top === 'tracksuit' ? 1.3 : null;
  const cuts = new Set((far ? tp.filter((_, i) => i !== 2 && i !== 4) : tp).map((t) => t[0]));
  for (const y of far ? [Math.max(0.79, hemY)] : [Math.max(0.79, hemY), hemY + 0.05, 0.965, 1.005, ...(yoke ? [yoke] : []), 1.34]) if (y > 0.785 && y < 1.47) cuts.add(P(y));
  const ys = [...cuts].sort((a, b) => a - b);
  const torsoAt = (y) => at(tp, y);
  const ribbed = top === 'hoodie' || top === 'tracksuit' || top === 'puffer' || top === 'jacket';
  const torsoCol = (band) => {
    const y = (ys[band] + ys[band + 1]) / 2 / s;
    if (!longTop && y < hemY) return W.bottom;
    if (tucked && y > 0.965 && y < 1.005) return '#2a2420'; // the belt
    if (ribbed && !far && y < hemY + 0.05) return top === 'tracksuit' ? acc : shade(col, 0.82); // the hem band
    if (top === 'tank' && y > 1.34) return skin;
    if (yoke && y > yoke) return acc;
    return col;
  };
  loft(pb, ys.map((y) => { const T = torsoAt(y); return ring(N, y, T.a, T.b, 0, T.cz, 2.6); }), torsoCol, { capStart: true });
  // --- the front's cut: a hoodie's pouch and strings, a track top's zip, an open jacket's T-shirt, lapels and tie, a
  // shirt's placket and buttons, a coat's buttons, a tank's straps and scoop ---
  const front = (y, x, lift) => { const T = torsoAt(y); const f = Math.max(0, 1 - Math.abs(x / T.a) ** 2.6) ** (1 / 2.6); return T.cz + T.b * f + lift; };
  const plate = (pts, c, lift = 0.004) => {
    let q = pts.map(([x, y]) => [x, P(y), front(P(y), x, lift)]);
    if (cross(sub(q[1], q[0]), sub(q[2], q[0]))[2] < 0) q = q.reverse();
    if (q.length === 4) pb.quad(q[0], q[1], q[2], q[3], c); else for (let i = 1; i + 1 < q.length; i++) pb.tri(q[0], q[i], q[i + 1], c);
  };
  const strip = (x0, x1, y0, y1, c, lift) => { for (let y = y0; y < y1 - 1e-6; y += 0.08) { const ya = y, yb = Math.min(y1, y + 0.08); plate([[x0, ya], [x1, ya], [x1, yb], [x0, yb]], c, lift); } };
  if (!far) {
    if (top === 'hoodie') {
      plate([[-0.12, 0.9], [0.12, 0.9], [0.1, 1.06], [-0.1, 1.06]], shade(col, 0.88), 0.006); // the pouch
      if (!W.hoodUp) for (const sx of [-1, 1]) strip(sx * 0.035, sx * 0.045, 1.24, 1.43, acc, 0.007); // the strings
    }
    if (top === 'tracksuit') strip(-0.005, 0.005, hemY, 1.44, mix(col, '#ffffff', 0.6), 0.006); // the zip
    if (top === 'jacket') { // open over a T-shirt, its edges standing a little proud
      strip(-0.055, 0.055, hemY + 0.02, 1.43, W.under, 0.003);
      for (const sx of [-1, 1]) strip(sx * 0.055, sx * 0.075, hemY, 1.43, shade(col, 0.86), 0.008);
    }
    if (top === 'suit' || top === 'coat') { // lapels in a V over the shirt, the tie, buttons
      plate([[-0.07, 1.44], [0.07, 1.44], [0, 1.2]], o.shirt ?? '#f2f0ea', 0.004);
      if (top === 'suit') plate([[-0.022, 1.42], [0.022, 1.42], [0.016, 1.05], [-0.016, 1.05]], o.tie ?? W.under, 0.007);
      for (const sx of [-1, 1]) plate([[sx * 0.072, 1.445], [sx * 0.115, 1.39], [sx * 0.012, 1.18], [sx * 0.002, 1.2]], shade(col, 0.8), 0.009);
      for (const y of top === 'coat' ? [1.12, 0.95, 0.78] : [1.12, 1.02]) plate([[0.03, y], [0.045, y], [0.045, y + 0.015], [0.03, y + 0.015]], shade(col, 0.6), 0.011);
    }
    if (top === 'shirt') {
      strip(-0.01, 0.01, 1.0, 1.42, shade(col, 0.9), 0.005); // the placket
      for (let y = 1.37; y > 1.03; y -= 0.075) plate([[-0.006, y], [0.006, y], [0.006, y - 0.012], [-0.006, y - 0.012]], shade(col, 0.68), 0.008);
    }
    if (top === 'tank') for (const sx of [-1, 1]) strip(sx * 0.08, sx * 0.11, 1.34, 1.44, col, 0.004); // the straps
    if (top === 'tee') plate([[-0.055, 1.455], [0.055, 1.455], [0, 1.4]], skin, 0.004); // the neck
  }
  // the collar (a ring round the neck's foot), a hood down behind it or up round the head, a coat's skirt, puffer seams
  if (!far && top !== 'tank') {
    const cc = top === 'tee' ? shade(col, 0.85) : top === 'shirt' ? col : top === 'tracksuit' ? acc : shade(col, 0.82);
    const hi = top === 'shirt' || top === 'coat' || top === 'puffer' ? 1.5 : 1.48;
    loft(pb, [ring(N, P(1.43), 0.095, 0.076, 0, -0.004, 2.4), ring(N, P(hi), 0.075, 0.068, 0, -0.008, 2.4)], cc);
  }
  if (top === 'hoodie' && !W.hoodUp) loft(pb, [ring(N, P(1.39), 0.13, 0.065, 0, -0.09, 2.4), ring(N, P(1.5), 0.11, 0.058, 0, -0.105, 2.4)], [col], { capEnd: true });
  if (longTop) loft(pb, [ring(N, P(0.5), 0.22 * g, 0.15 * gd, 0, 0, 2.4), ring(N, P(0.88), 0.19 * g, 0.13 * gd, 0, -0.005, 2.6)], col, { capStart: true });
  if (top === 'puffer' && !far) for (const y of [1.0, 1.12, 1.24]) { const T = torsoAt(P(y)); loft(pb, [ring(N, P(y) - 0.014, T.a + 0.014, T.b + 0.014, 0, T.cz, 2.6), ring(N, P(y) + 0.014, T.a + 0.014, T.b + 0.014, 0, T.cz, 2.6)], o.quilt ?? shade(col, 0.82)); }
  // --- neck and head; the face painted on ---
  loft(pb, [ring(NL, P(1.45), 0.058, 0.056, 0, 0.002), ring(NL, P(1.54), 0.052, 0.05, 0, 0.008)], skin);
  const hp = HEAD.map(([y, a, b, cz]) => [P(y), a, b, cz]), hpDraw = far ? hp.filter((_, i) => [0, 1, 3, 5, 7].includes(i)) : hp;
  loft(pb, hpDraw.map(([y, a, b, cz]) => ring(NH, y, a, b, 0, cz, 2.25)), skin, { capEnd: true, capStart: true });
  const headAt = (y) => at(hp, y);
  const face = (x, y, lift = 0.0015) => { const T = headAt(y), f = Math.max(0, 1 - Math.abs(x / T.a) ** 2.25) ** (1 / 2.25); return [x, y, T.cz + T.b * f + lift]; };
  const paint = (corners, c, lift) => {
    const q = corners.map(([x, y]) => face(x, P(y), lift)), n = cross(sub(q[1], q[0]), sub(q[2], q[0]));
    if (n[2] >= 0) pb.quad(q[0], q[1], q[2], q[3], c); else pb.quad(q[3], q[2], q[1], q[0], c);
  };
  if (!far) {
    const dark = '#2a201c', brow = shade(hair, 0.62), lip = mix(skin, '#7a3a33', 0.45), shadow = shade(skin, 0.82);
    for (const sx of [-1, 1]) {
      paint([[sx * 0.018, 1.606], [sx * 0.043, 1.606], [sx * 0.041, 1.613], [sx * 0.02, 1.613]], dark); // the eyes
      paint([[sx * 0.014, 1.621], [sx * 0.047, 1.624], [sx * 0.047, 1.629], [sx * 0.014, 1.627]], brow); // the brows
    }
    paint([[0.004, 1.575], [0.013, 1.575], [0.009, 1.603], [0.004, 1.603]], shadow); // the nose: its shadow, flat
    paint([[-0.011, 1.573], [0.011, 1.573], [0.011, 1.577], [-0.011, 1.577]], shadow);
    paint([[-0.019, 1.548], [0.019, 1.548], [0.017, 1.553], [-0.017, 1.553]], lip); // the mouth
    if (W.beard) paint([[-0.05, 1.515], [0.05, 1.515], [0.06, 1.56], [-0.06, 1.56]], mix(skin, hair, 0.55), 0.001); // stubble on the jaw
    if (o.moustache) paint([[-0.022, 1.556], [0.022, 1.556], [0.02, 1.565], [-0.02, 1.565]], o.moustache, 0.003);
    if (W.glasses) { for (const sx of [-1, 1]) paint([[sx * 0.011, 1.599], [sx * 0.049, 1.599], [sx * 0.049, 1.621], [sx * 0.011, 1.621]], W.glasses, 0.005); paint([[-0.012, 1.614], [0.012, 1.614], [0.012, 1.618], [-0.012, 1.618]], W.glasses, 0.005); }
    for (const sx of [-1, 1]) { const T = headAt(P(1.6)); pb.box(sx * (T.a + 0.003), P(1.598), T.cz - 0.012, 0.012, 0.042, 0.03, shade(skin, 0.9)); } // the ears
  }
  // hair: a shell over the crown and down the back (its front cut along the brow), its style's extra
  const capped = !!(o.cap || o.trapper || W.head), hs = W.hairStyle;
  if (hs !== 'bald' || capped) {
    const thick = hs === 'buzz' ? 0.003 : hs === 'crop' ? 0.006 : 0.009;
    const hy = far ? [1.555, 1.635, 1.715] : near ? [1.555, 1.6, 1.635, 1.668, 1.69, 1.703, 1.718] : [1.555, 1.6, 1.635, 1.69, 1.718];
    const rings = hy.map((y, i) => {
      const T = headAt(P(Math.min(y, 1.703))), last = i === hy.length - 1;
      const R = ring(NH, P(hs === 'buzz' ? Math.min(y, 1.708) : y), last ? T.a * 0.3 : T.a + thick, last ? T.b * 0.3 : T.b + thick, 0, T.cz - 0.003, 2.25);
      return R.map(([x, y2, z]) => (i < 2 && z > T.cz + T.b * 0.25 ? [x * 0.97, P(1.637), z * 0.98] : [x, y2, z])); // (the hair line)
    });
    if (hs !== 'bald') loft(pb, rings, hs === 'buzz' ? mix(hair, skin, 0.35) : hair, { capEnd: true });
    if (!far && hs === 'spiky') for (const [x, z] of [[-0.03, 0.07], [0, 0.085], [0.03, 0.07], [-0.015, 0.035], [0.02, 0.03]]) {
      const b = P(1.69), t = [x * 1.2, b + 0.04, z + 0.012];
      pb.tri([x - 0.022, b, z - 0.02], [x + 0.022, b, z - 0.02], t, hair); pb.tri([x + 0.022, b, z - 0.02], [x, b, z + 0.022], t, hair); pb.tri([x, b, z + 0.022], [x - 0.022, b, z - 0.02], t, hair);
    }
    if (!far && hs === 'side') paint([[-0.07, 1.632], [0.035, 1.645], [0.035, 1.665], [-0.07, 1.665]], hair, 0.01); // a swept fringe
    if (hs === 'long') loft(pb, [ring(NH, P(1.38), 0.08, 0.035, 0, -0.07, 2.2), ring(NH, P(1.6), 0.088, 0.055, 0, -0.06, 2.2)], hair, { capStart: true }); // down the back
  }
  // headwear: a peaked cap (the caller's, or theirs), a beanie, a trapper hat; a hood up
  const H0 = headAt(P(1.64)), capC = o.cap ?? (W.head === 'cap' ? W.headCol : null);
  if (capC) {
    loft(pb, [ring(NH, P(1.632), H0.a + 0.01, H0.b + 0.01, 0, H0.cz, 2.3), ring(NH, P(1.712), H0.a * 0.84, H0.b * 0.84, 0, H0.cz - 0.01, 2.3), ring(NH, P(1.728), H0.a * 0.4, H0.b * 0.4, 0, H0.cz - 0.012, 2.3)], capC, { capEnd: true });
    pb.box(0, P(1.634), H0.cz + H0.b + 0.045, 0.14, 0.008, 0.09, capC); // the brim
    if (o.capBand) loft(pb, [ring(NH, P(1.634), H0.a + 0.013, H0.b + 0.013, 0, H0.cz, 2.3), ring(NH, P(1.665), H0.a + 0.012, H0.b + 0.012, 0, H0.cz, 2.3)], o.capBand);
  }
  if (W.head === 'beanie') {
    loft(pb, [ring(NH, P(1.625), H0.a + 0.012, H0.b + 0.012, 0, H0.cz - 0.004, 2.3), ring(NH, P(1.72), H0.a * 0.8, H0.b * 0.8, 0, H0.cz - 0.01, 2.3), ring(NH, P(1.75), H0.a * 0.3, H0.b * 0.3, 0, H0.cz - 0.012, 2.3)], W.headCol, { capEnd: true });
    if (!far) loft(pb, [ring(NH, P(1.622), H0.a + 0.016, H0.b + 0.016, 0, H0.cz - 0.004, 2.3), ring(NH, P(1.655), H0.a + 0.016, H0.b + 0.016, 0, H0.cz - 0.004, 2.3)], shade(W.headCol, 0.8)); // its turn-up
  }
  if (o.trapper) {
    const fur = o.fur ?? '#8a6a48';
    loft(pb, [ring(NH, P(1.625), H0.a + 0.014, H0.b + 0.014, 0, H0.cz, 2.3), ring(NH, P(1.735), H0.a * 0.8, H0.b * 0.8, 0, H0.cz, 2.3)], o.trapper, { capEnd: true });
    loft(pb, [ring(NH, P(1.615), H0.a + 0.022, H0.b + 0.022, 0, H0.cz, 2.3), ring(NH, P(1.65), H0.a + 0.022, H0.b + 0.022, 0, H0.cz, 2.3)], fur);
    for (const sx of [-1, 1]) pb.box(sx * (H0.a + 0.017), P(1.585), H0.cz - 0.005, 0.018, 0.08, 0.08, fur);
  }
  if (top === 'hoodie' && W.hoodUp) { // up round the head, the face left open, its rim
    const R = (y, k, open = 0.5) => { const T = headAt(P(y)); return ring(NH, P(y), T.a * k + 0.014, T.b * k + 0.016, 0, T.cz - 0.012, 2.3).map(([x, yy, z]) => (z > T.cz + T.b * open ? [x * 1.04, yy, T.cz + T.b * open] : [x, yy, z])); };
    loft(pb, [R(1.46, 1.3), R(1.56, 1.14), R(1.64, 1.1), R(1.7, 1.0), R(1.738, 0.55)], col, { capEnd: true });
    if (!far) loft(pb, [R(1.5, 1.2, 0.52), R(1.72, 0.9, 0.52)].map((rr) => rr.map(([x, y, z]) => [x, y, z + 0.004])), acc); // (its rim, round the face)
  }
  // --- the measurements callers dress by (person()'s pb.fig) ---
  const T3 = [0.9, 1.24, 1.44].map((y) => { const T = torsoAt(P(y)); return { y: P(y), w: 2 * T.a, d: 2 * T.b, z: T.cz }; });
  const TD = ys.map((y) => { const T = torsoAt(y); return { y, w: 2 * T.a, d: 2 * T.b, z: T.cz }; });
  const sleeve = top === 'tank' || top === 'tee' || o.sleeve === 'short' ? 'short' : top === 'shirt' ? 'rolled' : 'long';
  const fig = pb.fig = {
    v2: true, k: 0.86 * s, g, df: gd, am: 1, sh: P(1.395), hip: P(0.9), T: T3, TD, coat: col, sleeve: sleeve === 'long' ? col : skin, sleeveKind: sleeve,
    handColor: o.gloves ?? skin, skin, cuff: ribbed ? (top === 'tracksuit' ? acc : shade(col, 0.82)) : top === 'suit' || top === 'coat' ? (o.shirt ?? '#f2f0ea') : shade(col, 0.85),
    accent: acc, style: top, lod, tank: top === 'tank', raglan: top === 'tracksuit' ? acc : null,
    shoulder: [SH_X * Math.min(1.15, g), P(SH), 0], feet: 0.105,
    ring: (y, grow = 0) => { const T = torsoAt(y); return ring(N, y, T.a + grow, T.b + grow, 0, T.cz, 2.6); },
    head: { y0: P(1.5), y1: P(1.703), brow: P(1.635), w: 0.156, d: 0.2, top: P(capped ? 1.73 : hs === 'bald' ? 1.703 : 1.718), eye: P(1.61), face: 0.102 },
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

/**
 * One arm of a buildPerson() figure, posed (POSES), on side sx (±1): from under the shoulder line down — the sleeve
 * (long with its cuff, short and loose, rolled to the elbow, or none) over the upper arm, elbow and forearm, then the
 * hand: palm, curled fingers, thumb. `origin`: built about its shoulder joint at (0, 0, 0). Returns the hand's centre.
 */
export function personArmV2(pb, fig, sx, pose = 'down', { origin = false } = {}) {
  const lod = fig.lod ?? 1, NL = lod >= 2 ? 6 : 8, Pz = POSES[pose] ?? POSES.down;
  const S = origin ? [0, 0, 0] : [sx * fig.shoulder[0], fig.shoulder[1], fig.shoulder[2]];
  const E = [S[0] + sx * Pz[0][0], S[1] + Pz[0][1], S[2] + Pz[0][2]];
  const W = Pz[1] ? [E[0] + sx * Pz[1][0], E[1] + Pz[1][1], E[2] + Pz[1][2]]
    : [S[0] - sx * (fig.shoulder[0] - fig.head.w / 2 - 0.02), fig.head.eye - (origin ? fig.shoulder[1] : 0) - 0.02, S[2] + 0.05]; // (phone: by the cheek)
  const g = Math.min(1.2, 1 + (fig.g - 1) * 0.7), cl = fig.coat, sk = fig.skin, kind = fig.sleeveKind ?? 'long';
  // the run: the shoulder (tucked in under the torso's shoulder line), the deltoid, upper arm, elbow, forearm, cuff, wrist
  const all = [[S[0] - sx * 0.025, S[1] + 0.012, S[2]], midp(S, E, 0.14), midp(S, E, 0.55), E, midp(E, W, 0.4), midp(E, W, 0.86), W];
  const loose = kind === 'short' ? 1.12 : 1; // (a T-shirt's sleeve flares a little)
  const allSecs = [[0.05, 0.05], [0.062, 0.066], [0.058, 0.061], [0.05, 0.053], [0.05, 0.052], [0.046, 0.047], [0.03, 0.032]];
  const keep = lod >= 2 ? [0, 3, 6] : lod === 1 ? [0, 1, 3, 4, 5, 6] : [0, 1, 2, 3, 4, 5, 6];
  const pts = keep.map((i) => all[i]), secs = keep.map((i) => [allSecs[i][0] * g, allSecs[i][1] * g]);
  const u = keep.map((i) => [0, 0.06, 0.25, 0.5, 0.7, 0.9, 1][i]); // (how far along the arm each ring is)
  const cols = (band) => {
    const m = (u[band] + u[band + 1]) / 2;
    if (fig.tank) return sk;
    if (kind === 'short') return m < 0.22 ? (fig.style === 'tank' ? sk : cl) : sk;
    if (kind === 'rolled') return m < 0.42 ? cl : m < 0.52 ? shade(cl, 0.9) : sk;
    if (m > 0.95) return sk;
    if (fig.raglan && m < 0.2) return fig.raglan; // (a track top's contrasting sleeve tops)
    if (lod < 2 && m > 0.82) return fig.cuff;
    return cl;
  };
  const rings = tubeRings(pts, secs.map(([a, b], i) => (u[i] > 0.05 && u[i] < 0.3 && kind === 'short' ? [a * loose, b * loose] : [a, b])), NL);
  loft(pb, rings, cols, { capStart: true, capEnd: false });
  // the hand: palm on along the forearm, fingers curling in, a thumb to the front
  const d = norm(sub(W, E)), H1 = [W[0] + d[0] * 0.085, W[1] + d[1] * 0.085, W[2] + d[2] * 0.085];
  const curl = [H1[0] - sx * 0.012 + d[0] * 0.06, H1[1] + d[1] * 0.06, H1[2] + d[2] * 0.06 - 0.012], hc = fig.handColor;
  if (lod >= 2) tube(pb, [W, curl], [[0.026, 0.042], [0.018, 0.036]], hc, 4, { capStart: true, capEnd: true, p: 3 });
  else {
    tube(pb, [W, H1], [[0.026, 0.042], [0.022, 0.048]], hc, lod === 1 ? 4 : 6, { capStart: true, capEnd: false, p: 3 });
    tube(pb, [H1, curl], [[0.02, 0.046], [0.017, 0.036]], hc, lod === 1 ? 4 : 6, { capEnd: true, p: 3 });
  }
  if (lod === 0) { const T0 = [W[0] - sx * 0.006, W[1] - 0.025, W[2] + 0.032], T1 = [T0[0] - sx * 0.006, T0[1] - 0.05, T0[2] + 0.018]; tube(pb, [T0, T1], [[0.013, 0.014], [0.011, 0.012]], hc, 4, { capEnd: true }); }
  return [(W[0] + H1[0]) / 2, (W[1] + H1[1]) / 2, (W[2] + H1[2]) / 2];
}

// --- the crowds' figure: instanced in hundreds and seen packed from a distance (park-events.js festivals, the parade's
// spectators, the café diners), so the same build in few six-sided rings (~200 triangles): the body in one colour and
// the head apart, so a crowd can colour each per person ---
const CROWD_TORSO = [[0.8, 0.15, 0.11, 0], [0.9, 0.185, 0.125, -0.005], [1.12, 0.178, 0.125, 0.01], [1.3, 0.2, 0.125, 0.01], [1.4, 0.2, 0.1, 0], [1.45, 0.13, 0.08, 0], [1.48, 0.066, 0.06, 0]];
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
    const S = [sx * 0.19, 1.36 + dy, 0], arm = up && sx > 0 && !sit && !chair;
    const E = arm ? [sx * 0.29, 1.6, 0.03] : chair ? [sx * 0.23, 0.82, 0.06] : [sx * 0.23, 1.07 + dy, 0.01];
    const W = arm ? [sx * 0.31, 1.86, 0.05] : chair ? [sx * 0.2, 0.79, 0.32] : [sx * 0.25, 0.82 + dy, 0.035];
    tube(pb, [[S[0] - sx * 0.02, S[1] + 0.01, 0], E, W], [[0.06, 0.064], [0.052, 0.055], [0.045, 0.047]], color, 6, { capEnd: true });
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
const CUT_TORSO = [[0.78, 0.15, 0.11, 0], [0.88, 0.185, 0.125, -0.005], [1.0, 0.172, 0.12, 0.004], [1.12, 0.178, 0.125, 0.01], [1.24, 0.192, 0.132, 0.016], [1.33, 0.205, 0.122, 0.01], [1.395, 0.205, 0.1, 0], [1.44, 0.14, 0.082, -0.006], [1.475, 0.066, 0.06, 0]];
const cutCache = new Map();
/** One crowd cut's geometry ('jacket', 'hoodie', 'coat', 'puffer', 'tee', 'tank'), standing or seated ('chair', 'bench':
 *  on a seat ~0.47 m up, forearms on a table; 'ground': on the ground, legs out). Cached: clone it to instance it. */
export function crowdCut(cut, pose = 'stand') {
  const key = `${cut}|${pose}`;
  if (cutCache.has(key)) return cutCache.get(key);
  const b = new SlotBuilder(), TOP = 0, BOT = 1, SKIN = 2, HAIR = 3, FIX = 4, W = '#ffffff', N = 8, NL = 6;
  const skate = pose === 'skate', stand = pose === 'stand' || skate, seat = pose === 'chair' || pose === 'bench', dy = pose === 'ground' ? -0.68 : seat ? -0.3 : 0;
  const hem = { jacket: 0.86, hoodie: 0.86, coat: 0.5, puffer: 0.86, tee: 0.95, tank: 0.95 }[cut] ?? 0.9;
  const shoeC = cut === 'coat' ? '#2a2420' : cut === 'tank' ? '#3a3632' : '#2c2c30', soleC = cut === 'coat' ? '#1e1c1a' : '#e8e6e0';
  // the legs (swinging when standing), trousers to the shoe, or shorts over bare shins
  for (const sx of [-1, 1]) {
    const part = stand ? (sx < 0 ? 1 : 2) : 0;
    let A, Kn, Hp;
    if (stand) { A = [sx * 0.105, 0.06, 0.01]; Kn = [sx * 0.1, 0.48, 0.018]; Hp = [sx * 0.095, 0.9, 0]; }
    else if (seat) { Hp = [sx * 0.095, 0.56, -0.02]; Kn = [sx * 0.105, 0.53, 0.42]; A = [sx * 0.105, 0.07, 0.46]; }
    else { Hp = [sx * 0.095, 0.14, 0]; Kn = [sx * 0.105, 0.1, 0.45]; A = [sx * 0.105, 0.08, 0.85]; }
    const thigh = stand ? [Kn, Hp] : [Hp, Kn], shin = stand ? [A, Kn] : [Kn, A];
    const ts = stand ? [[0.075, 0.08], [0.1, 0.105]] : [[0.1, 0.105], [0.077, 0.082]], ss = stand ? [[0.07, 0.075], [0.075, 0.08]] : [[0.075, 0.08], [0.07, 0.075]];
    b.as(BOT, part, () => tube(b, thigh, ts, W, NL, { capStart: true, capEnd: false }));
    if (cut === 'tank') b.as(SKIN, part, () => tube(b, shin, ss.map(([a, c]) => [a * 0.62, c * 0.62]), W, NL, { capStart: false, capEnd: false }));
    else b.as(BOT, part, () => tube(b, shin, ss, W, NL, { capStart: false, capEnd: false }));
    const fz = stand ? 0.06 : seat ? 0.53 : 0.95, fy = stand ? 0 : seat ? 0 : 0.0;
    if (pose === 'ground') { b.as(FIX, part, () => b.box(sx * 0.105, 0.1, 0.92, 0.1, 0.14, 0.08, shoeC)); continue; }
    b.as(FIX, part, () => b.box(sx * 0.105, fy + 0.014, fz + 0.005, 0.12, 0.028, 0.28, soleC));
    b.as(FIX, part, () => b.box(sx * 0.105, fy + 0.06, fz - 0.005, 0.105, skate ? 0.14 : 0.065, 0.26, skate ? '#f2f0ea' : shoeC)); // (a skater's white boots)
    if (skate) b.as(FIX, part, () => b.box(sx * 0.105, -0.035, 0.065, 0.025, 0.07, 0.36, '#d9dce6')); // the blade, under the boot
  }
  // the torso: trousers to the hem, a ribbed hem band, the top (a tank top bare above the chest)
  const tor = CUT_TORSO.map(([y, a, c, cz]) => [y + dy, a, c, cz]), Y = (y) => y + dy;
  const seg = (y0, y1, slot, col, capStart = false) => {
    const ys = [Y(y0), ...tor.map((t) => t[0]).filter((y) => y > Y(y0) + 1e-4 && y < Y(y1) - 1e-4), Y(y1)];
    b.as(slot, 0, () => loft(b, ys.map((y) => { const T = at(tor, y); return ring(N, y, T.a, T.b, 0, T.cz, 2.6); }), col, { capStart }));
  };
  const ribbed = cut === 'jacket' || cut === 'hoodie' || cut === 'puffer';
  const h0 = Math.max(0.78, hem);
  if (h0 > 0.781) seg(0.78, h0, BOT, W, true);
  const top0 = ribbed ? h0 + 0.05 : h0;
  if (ribbed) seg(h0, top0, TOP, '#c4c4c4', h0 <= 0.781);
  if (cut === 'tank') { seg(top0, 1.34, TOP, W); seg(1.34, 1.475, SKIN, W); } else seg(top0, 1.475, TOP, W, cut === 'coat');
  // the front's cut and the collar
  const front = (y, x, lift) => { const T = at(tor, Y(y)); const f = Math.max(0, 1 - Math.abs(x / T.a) ** 2.6) ** (1 / 2.6); return T.cz + T.b * f + lift; };
  const plate = (pts, slot, col, lift = 0.005) => b.as(slot, 0, () => {
    let q = pts.map(([x, y]) => [x, Y(y), front(y, x, lift)]);
    if (cross(sub(q[1], q[0]), sub(q[2], q[0]))[2] < 0) q = q.reverse();
    if (q.length === 4) b.quad(q[0], q[1], q[2], q[3], col); else b.tri(q[0], q[1], q[2], col);
  });
  if (cut === 'jacket') plate([[-0.006, hem + 0.05], [0.006, hem + 0.05], [0.006, 1.43], [-0.006, 1.43]], FIX, '#cfcdc6');
  if (cut === 'hoodie') { plate([[-0.12, 0.9], [0.12, 0.9], [0.1, 1.06], [-0.1, 1.06]], TOP, '#d4d4d4', 0.007); for (const sx of [-1, 1]) plate([[sx * 0.035, 1.25], [sx * 0.046, 1.25], [sx * 0.044, 1.43], [sx * 0.033, 1.43]], FIX, '#eeece6', 0.008); }
  if (cut === 'coat') { plate([[-0.07, 1.44], [0.07, 1.44], [0, 1.22]], FIX, '#e6e3dc'); for (const y of [1.12, 0.95, 0.75]) plate([[0.03, y], [0.046, y], [0.046, y + 0.016], [0.03, y + 0.016]], TOP, '#6a6a6a', 0.012); }
  if (cut === 'tee') plate([[-0.055, 1.455], [0.055, 1.455], [0, 1.4]], SKIN, W);
  if (cut === 'tank') for (const sx of [-1, 1]) plate([[sx * 0.08, 1.34], [sx * 0.11, 1.34], [sx * 0.11, 1.44], [sx * 0.08, 1.44]], TOP, W);
  if (cut === 'coat') b.as(TOP, 0, () => loft(b, [ring(N, Y(0.5), 0.22, 0.15, 0, 0, 2.4), ring(N, Y(0.88), 0.19, 0.13, 0, -0.005, 2.6)], W, { capStart: true }));
  if (cut === 'puffer') for (const y of [1.0, 1.12, 1.24]) { const T = at(tor, Y(y)); b.as(TOP, 0, () => loft(b, [ring(N, Y(y) - 0.014, T.a + 0.014, T.b + 0.014, 0, T.cz, 2.6), ring(N, Y(y) + 0.014, T.a + 0.014, T.b + 0.014, 0, T.cz, 2.6)], '#cfcfcf')); }
  if (cut !== 'tank') b.as(TOP, 0, () => loft(b, [ring(N, Y(1.43), 0.095, 0.076, 0, -0.004, 2.4), ring(N, Y(cut === 'coat' || cut === 'puffer' ? 1.5 : 1.48), 0.075, 0.068, 0, -0.008, 2.4)], '#d0d0d0'));
  if (cut === 'hoodie') b.as(TOP, 0, () => loft(b, [ring(N, Y(1.39), 0.13, 0.065, 0, -0.09, 2.4), ring(N, Y(1.5), 0.11, 0.058, 0, -0.105, 2.4)], W, { capEnd: true }));
  // the neck, the head, the face painted on it, the hair (a beanie with the puffer)
  b.as(SKIN, 0, () => loft(b, [ring(NL, Y(1.45), 0.058, 0.056, 0, 0.002), ring(NL, Y(1.54), 0.052, 0.05, 0, 0.008)], W));
  const hp = HEAD.filter((_, i) => i !== 2 && i !== 5).map(([y, a, c, cz]) => [Y(y), a, c, cz]);
  b.as(SKIN, 0, () => loft(b, hp.map(([y, a, c, cz]) => ring(N, y, a, c, 0, cz, 2.25)), W, { capStart: true, capEnd: true }));
  const face = (x, y) => { const T = at(hp, Y(y)), f = Math.max(0, 1 - Math.abs(x / T.a) ** 2.25) ** (1 / 2.25); return [x, Y(y), T.cz + T.b * f + 0.002]; };
  const paint = (slot, corners, col) => b.as(slot, 0, () => { const q = corners.map(([x, y]) => face(x, y)); if (cross(sub(q[1], q[0]), sub(q[2], q[0]))[2] >= 0) b.quad(q[0], q[1], q[2], q[3], col); else b.quad(q[3], q[2], q[1], q[0], col); });
  for (const sx of [-1, 1]) {
    paint(SKIN, [[sx * 0.021, 1.604], [sx * 0.04, 1.604], [sx * 0.039, 1.611], [sx * 0.022, 1.611]], '#141414'); // (small, apart: no blindfold)
    paint(HAIR, [[sx * 0.018, 1.625], [sx * 0.046, 1.627], [sx * 0.046, 1.631], [sx * 0.018, 1.629]], '#8c8c8c');
  }
  paint(SKIN, [[-0.02, 1.547], [0.02, 1.547], [0.018, 1.553], [-0.018, 1.553]], '#b07a70');
  const beanie = cut === 'puffer';
  const hy = beanie ? [1.625, 1.7, 1.745] : [1.565, 1.64, 1.718];
  b.as(HAIR, 0, () => loft(b, hy.map((y, i) => { const T = at(hp, Y(Math.min(y, 1.703))), last = i === hy.length - 1, k = beanie ? 0.014 : 0.008; return ring(N, Y(y), last ? T.a * 0.35 : T.a + k, last ? T.b * 0.35 : T.b + k, 0, T.cz - 0.004, 2.25).map(([x, yy, z]) => (!beanie && i === 0 && z > T.cz + T.b * 0.25 ? [x * 0.97, Y(1.637), z * 0.98] : [x, yy, z])); }), W, { capEnd: true }));
  // the arms: hanging and swinging when standing (on the table when seated): sleeve and cuff, or bare, the hand
  for (const sx of [-1, 1]) {
    const part = stand ? (sx < 0 ? 3 : 4) : 0;
    const S = [sx * 0.19, Y(1.36), 0], S0 = [S[0] - sx * 0.025, S[1] + 0.012, 0];
    const E = stand || pose === 'ground' ? [S[0] + sx * 0.04, S[1] - 0.29, -0.01] : [sx * 0.23, 0.85, 0.06];
    const Wr = stand || pose === 'ground' ? [E[0] + sx * 0.02, E[1] - 0.25, E[2] + 0.035] : [sx * 0.2, 0.8, 0.32];
    const Sd = midp(S, E, 0.15), Mid = midp(S, E, 0.6), Cf = midp(E, Wr, 0.82);
    const secs = { S0: [0.05, 0.05], Sd: [0.062, 0.066], Mid: [0.056, 0.059], E: [0.05, 0.053], Cf: [0.046, 0.047], W: [0.03, 0.032] };
    if (cut === 'tank') b.as(SKIN, part, () => tube(b, [S0, Sd, E, Wr], [secs.S0, [0.05, 0.053], [0.042, 0.044], [0.03, 0.032]], W, NL, { capStart: true, capEnd: false }));
    else if (cut === 'tee') {
      b.as(TOP, part, () => tube(b, [S0, Sd, Mid], [secs.S0, [0.068, 0.072], [0.066, 0.07]], W, NL, { capStart: true, capEnd: true }));
      b.as(SKIN, part, () => tube(b, [Mid, E, Wr], [[0.045, 0.047], [0.042, 0.044], [0.03, 0.032]], W, NL, { capStart: false, capEnd: false }));
    } else {
      b.as(TOP, part, () => tube(b, [S0, Sd, E, Cf], [secs.S0, secs.Sd, secs.E, secs.Cf], W, NL, { capStart: true, capEnd: false }));
      b.as(TOP, part, () => tube(b, [Cf, Wr], [secs.Cf, [0.044, 0.045]], ribbed ? '#c4c4c4' : W, NL, { capStart: false, capEnd: true }));
    }
    const d = norm(sub(Wr, E)), Hd = [Wr[0] + d[0] * 0.14, Wr[1] + d[1] * 0.14, Wr[2] + d[2] * 0.14];
    b.as(SKIN, part, () => tube(b, [Wr, Hd], [[0.026, 0.044], [0.018, 0.036]], W, 4, { capStart: true, capEnd: true, p: 3 }));
  }
  const g = b.build().geometry;
  cutCache.set(key, g);
  return g;
}
