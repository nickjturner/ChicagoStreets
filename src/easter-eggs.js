// easter-eggs.js — little Chicago nods hidden around the map, all in the flat toy style:
//
//   Permanent   • two stranded holiday travellers and their luggage at the open west end of the north
//                 platform at LaSalle/Van Buren
//               • a scaffolded building on Dearborn St (sidewalk shed + pipe scaffold) with a giant
//                 inflatable union rat and picket signs on the sidewalk beside it — see SCAFFOLD below
//               • an old black-and-white cruiser with two singers in black suits, hats and dark glasses
//                 dancing at their mic stands: always out, somewhere inside the L's loop (a new spot each visit)
//               • the beef sandwich shop at 666 N Orleans, on the west side (Mr. Beef's low-poly brick
//                 stand with its white single-storey wing along the south wall, its signs a beef sandwich
//                 and a hanging BEEF blade), a little car park south of it, and Sydney and Carmy in the lot
//               • the Bucket Boys: five seated street drummers on the east Michigan Ave sidewalk a block
//                 south of Millennium Park, across from the Art Institute, beating upside-down 5-gallon
//                 buckets (a bucket groove fades in with distance — see bucketCue in audio/music.js)
//               • the State Street preacher at 17 N State: suit, handheld mic, sermon notes, and his wheeled
//                 suitcase with the amp and megaphone strapped on top; his sermon crackles out of it
//                 (preacherCue in audio/preacher.js)
//   Pop-ups     • a street parade on the Dearborn St block beside Federal Plaza: marching band, a float
//                 with dancers and a performer up top, crowds behind barriers; the block is closed to traffic.
//                 It appears out of sight at random intervals, only between 9 am and 8 pm, and the band,
//                 float and flag bearers march slowly on south through the blockade while the crowd stays put.
//   Seasonal    • March: the river runs Kelly green (city.js reads SEASON)
//   (Chicago    • December: Christkindlmarket fills Daley Plaza (stalls, light-wrapped trees, crowds, crowd
//    date)        barriers); Macy's State St with Marshall Field's gold Christmas horns,
//                 lit garland and glowing display windows (its corner clocks are there all year)
//
// Every cluster is one vertex-coloured mesh (one draw call, frustum culled). Bulbs use the vehicle
// lamp tags, so they glow with the shared night level like car lights. No real lights anywhere.
// Preview: ?month=3 or ?month=12 forces a season; ?eggs=all spawns every pop-up straight away.
import * as THREE from 'three';
import { PartBuilder, LAMP, assembleVehicle } from './car.js';
import { buildPerson, personArmV2, crowdBody as crowdFigureBody, crowdHead as crowdFigureHead } from './people.js';
import { Crowd, walkGrid } from './crowd.js';
import { addTourCoach } from './tour-coach.js';
import { macysBays } from './macys.js';
import { vehicleMaterial, dancerMaterial, crowdTime, PALETTE, getGradientMap } from './materials.js';
import { groundAt } from './terrain.js';
import { SLAB_H, inRing, mulberry32 } from './mapData.js';
import { MONTH } from './calendar.js';
import { Polyline } from './path.js';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';

// --- calendar --------------------------------------------------------------------------------------
const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
export { MONTH }; // the Chicago calendar month (calendar.js; preview: ?month=8)
export const SEASON = { stPatricks: MONTH === 3, holidays: MONTH === 12 };
export const KELLY_GREEN = '#33b24a';

// The scaffolded building: a generic building fronting this street, as near the Chicago Theatre (the
// start) as one comes — Dearborn St, a block west of State (State has enough going on). It is one of the
// crane drop locations now, so the scaffold and rat move to a new frontage each launch.
const SCAFFOLD = { street: /dearborn/i, near: 'theatre' };

// --- low-poly kit ----------------------------------------------------------------------------------
const _v = new THREE.Vector3(), _u = new THREE.Vector3(), _w = new THREE.Vector3(), _d = new THREE.Vector3();
/** Oriented square beam from a to b (cluster-local [x, y, z]). */
export function beam(pb, a, b, w, color, lamp = 0) {
  _d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const L = _d.length();
  if (L < 1e-4) return;
  _d.divideScalar(L);
  _v.set(Math.abs(_d.y) < 0.9 ? 0 : 1, Math.abs(_d.y) < 0.9 ? 1 : 0, 0);
  _u.crossVectors(_v, _d).normalize(); // ⟂ d
  _w.crossVectors(_d, _u); // (u, w, d) right-handed
  const c = [];
  for (let i = 0; i < 8; i++) {
    const p = i & 4 ? b : a, su = (i & 1 ? 0.5 : -0.5) * w, sw = (i & 2 ? 0.5 : -0.5) * w;
    c.push([p[0] + _u.x * su + _w.x * sw, p[1] + _u.y * su + _w.y * sw, p[2] + _u.z * su + _w.z * sw]);
  }
  pb.hexa(c, color, lamp);
}
/** Any THREE geometry, placed by a matrix, merged into the builder (cylinders, cones, rings …). */
export function geo(pb, g, m, color, lamp = 0) {
  const t = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(m);
  t.deleteAttribute('normal');
  t.computeVertexNormals();
  const p = t.getAttribute('position'), n = t.getAttribute('normal'), c = new THREE.Color(color);
  for (let i = 0; i < p.count; i++) {
    pb.pos.push(p.getX(i), p.getY(i), p.getZ(i));
    pb.nrm.push(n.getX(i), n.getY(i), n.getZ(i));
    pb.col.push(c.r, c.g, c.b);
    pb.lamp.push(lamp);
  }
  t.dispose();
}
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E3 = new THREE.Euler(), P3 = new THREE.Vector3(), S3 = new THREE.Vector3();
const mat = (x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) => M.compose(P3.set(x, y, z), Q.setFromEuler(E3.set(rx, ry, rz, 'YXZ')), S3.set(sx, sy, sz));
const CYL8 = new THREE.CylinderGeometry(1, 1, 1, 8), CONE8 = new THREE.ConeGeometry(1, 1, 8), ICO = new THREE.IcosahedronGeometry(1, 0);
const RING = new THREE.TorusGeometry(1, 0.28, 5, 12);
const HAT_CYL = new THREE.CylinderGeometry(1, 1, 1, 18), HAT_CROWN = new THREE.CylinderGeometry(0.88, 1, 1, 18); // (the singers' hats)
/** Copy another builder's parts in, turned by `rot` about Y and moved to (x, y, z). */
export function merge(pb, sub, x, y, z, rot = 0) {
  const c = Math.cos(rot), s = Math.sin(rot), base = pb.pos.length / 3;
  for (let i = 0; i < sub.pos.length; i += 3) {
    const px = sub.pos[i], pz = sub.pos[i + 2], nx = sub.nrm[i], nz = sub.nrm[i + 2];
    pb.pos.push(x + px * c + pz * s, y + sub.pos[i + 1], z - px * s + pz * c);
    pb.nrm.push(nx * c + nz * s, sub.nrm[i + 1], -nx * s + nz * c);
  }
  for (let i = 0; i < sub.col.length; i++) pb.col.push(sub.col[i]); // (a loop: spreading a big figure's arrays overflows the stack)
  for (let i = 0; i < sub.lamp.length; i++) pb.lamp.push(sub.lamp[i]);
  for (const d of sub.dances ?? []) { // dancing figures inside come along, turned with the rest
    (pb.dances ??= []).push({ ...d, start: d.start + base, end: d.end + base, base: d.base + y, ax: d.ax * c + d.az * s, az: -d.ax * s + d.az * c });
  }
}
/**
 * merge() a figure that dances: bobs `bounce` m and leans `sway` (per m of height) side to side,
 * `freq` beats a second from `phase` — animated in the vertex shader (dancerMaterial).
 */
export function dance(pb, sub, x, y, z, rot, { phase = 0, bounce = 0.1, sway = 0.08, freq = 1 } = {}) {
  const start = pb.pos.length / 3;
  merge(pb, sub, x, y, z, rot);
  (pb.dances ??= []).push({ start, end: pb.pos.length / 3, base: y, ax: Math.cos(rot), az: -Math.sin(rot), phase, bounce, sway, freq });
}
/** Finished cluster → mesh standing on the ground at (x, z), local +z turned to face `rot`. */
function mesh(pb, x, z, rot, y = 0, name = 'egg') {
  const g = pb.build().geometry;
  if (pb.dances?.length) {
    const n = g.getAttribute('position').count, A = new Float32Array(n * 4), X = new Float32Array(n * 3);
    for (const d of pb.dances) for (let i = d.start; i < d.end; i++) {
      A[i * 4] = d.phase; A[i * 4 + 1] = d.bounce; A[i * 4 + 2] = d.sway; A[i * 4 + 3] = d.base;
      X[i * 3] = d.ax; X[i * 3 + 1] = d.az; X[i * 3 + 2] = d.freq;
    }
    g.setAttribute('anim', new THREE.BufferAttribute(A, 4));
    g.setAttribute('animAxis', new THREE.BufferAttribute(X, 3));
  }
  const m = new THREE.Mesh(g, pb.dances?.length ? dancerMaterial() : vehicleMaterial());
  m.name = name;
  m.castShadow = m.receiveShadow = true;
  m.position.set(x, groundAt(x, z) + y, z);
  m.rotation.y = rot;
  m.updateMatrix();
  m.matrixAutoUpdate = false;
  return m;
}

// --- figures (toy proportions, facing +z) ------------------------------------------------------------
// Chicago's street cast, shared by every pedestrian in the game — sidewalk walkers, taxi hailers, café
// diners, parade spectators, the Christkindlmarket shoppers and every festival crowd (Taste of Chicago,
// Lollapalooza, the Pritzker lawn, the Northerly Island pavilion). Skin runs from porcelain to deep
// mahogany with warm, neutral and olive undertones; hair from black through brown, auburn and blonde to
// salt-and-pepper, grey and white; clothes in the mixed brights and neutrals of a summer city. Picks are
// per person and weighted towards the deeper tones, so a crowded street reads like Chicago's mix
// rather than an even spread; the variety costs nothing at draw time, since crowds stay one instanced
// or merged mesh per kind with the colour in the shared material's per-instance / per-vertex data.
/** A colour a shade darker (f < 1) or lighter. */
const shade = (c, f) => '#' + new THREE.Color(c).multiplyScalar(f).getHexString();
export const SKIN = [
  '#f7dcc8', '#f0c6a2', '#e7b48f', '#dda77c', '#d29b72', '#c98d63', '#bd7f57',
  '#ad7149', '#9c6440', '#8a5a3c', '#7a4c31', '#6a4029', '#573322', '#42251a',
];
export const HAIR = [
  '#141110', '#1f1815', '#2a1d16', '#3b2a1e', '#4a3426', '#5a4030', '#6b4a32', '#7a5a3a',
  '#8a6a48', '#9c7a52', '#b08a58', '#c9a35a', '#d9b25a', '#a34e2a', '#8a3a1e', '#8f887f',
  '#b9b4ad', '#e4e1dc',
];
export const OUTFITS = [
  '#c8323c', '#2f6fd6', '#2f7a4a', '#e0b33a', '#7b3fa0', '#d86a2c', '#f4f2ec', '#1f4f7a',
  '#e85a8a', '#3fae6b', '#24242c', '#8a8f9c', '#6b4a32', '#b84c78', '#4fb3bf', '#c9a35a',
  '#5c5f9e', '#a8b04a', '#efe3c8', '#3a3b44',
];
// Relative weights for the palette (lightest first): a gentle ramp towards the deeper tones. Tune a
// number here and every pedestrian in the game follows — lightest 15%, light-medium 18%, medium 21%,
// brown 25%, deepest 20% of heads. (The named figures — the travellers, singers and skaters — keep
// their hand-picked tones.)
const SKIN_WEIGHTS = [5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 8, 8, 10, 10];
const SKIN_CUM = [];
for (let i = 0, sum = 0; i < SKIN.length; i++) SKIN_CUM.push((sum += SKIN_WEIGHTS[i]));
/** A skin tone from the shared palette, weighted towards the deeper end. */
export function pickSkin(rng = Math.random) {
  const k = rng() * SKIN_CUM[SKIN_CUM.length - 1];
  for (let i = 0; i < SKIN_CUM.length; i++) if (k < SKIN_CUM[i]) return SKIN[i];
  return SKIN[SKIN.length - 1];
}
/**
 * A tapered block: an axis-aligned rectangle `b` = { x, z, w, d } (centre, width across x, depth along z) at
 * height y0, up to another, `t`, at y1. Twelve triangles like a box, but it can narrow, flare or lean.
 */
export function frustum(pb, y0, y1, b, t, color) {
  const c = [];
  for (let i = 0; i < 8; i++) {
    const r = i & 2 ? t : b;
    c.push([(r.x ?? 0) + (i & 1 ? 0.5 : -0.5) * r.w, i & 2 ? y1 : y0, (r.z ?? 0) + (i & 4 ? 0.5 : -0.5) * r.d]);
  }
  pb.hexa(c, color);
}
/**
 * A tapered limb from point a to point b, cross-section `sa` = [across, deep] at a and `sb` at b ("across" runs
 * along the figure's x wherever the limb allows). Twelve triangles.
 */
export function limb(pb, a, b, sa, sb, color) {
  _d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const L = _d.length();
  if (L < 1e-4) return;
  _d.divideScalar(L);
  _u.set(1 - _d.x * _d.x, -_d.x * _d.y, -_d.x * _d.z); // the figure's x, square to the limb …
  if (_u.lengthSq() < 0.05) _u.set(-_d.z * _d.x, -_d.z * _d.y, 1 - _d.z * _d.z); // (… or its z, for a limb held out along x)
  _u.normalize();
  _w.crossVectors(_d, _u); // (u, w, d) right-handed, as hexa() wants its corners
  const c = [];
  for (let i = 0; i < 8; i++) {
    const p = i & 4 ? b : a, s = i & 4 ? sb : sa, su = (i & 1 ? 0.5 : -0.5) * s[0], sw = (i & 2 ? 0.5 : -0.5) * s[1];
    c.push([p[0] + _u.x * su + _w.x * sw, p[1] + _u.y * su + _w.y * sw, p[2] + _u.z * su + _w.z * sw]);
  }
  pb.hexa(c, color);
}

// The detailed figure's blocks: octagonal, their four long edges cut off (a rounder low-poly body), ~28 triangles each.
const OCT = [[1, 1 - 2 * 0.3], [1 - 2 * 0.3, 1], [-1 + 2 * 0.3, 1], [-1, 1 - 2 * 0.3], [-1, -1 + 2 * 0.3], [-1 + 2 * 0.3, -1], [1 - 2 * 0.3, -1], [1, -1 + 2 * 0.3]]; // (×half-sizes; corners cut 30 %)
const _v3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/** The prism between two 8-point rings (its sides and both caps), every face turned away from its middle. */
function octPrism(pb, A, B, color) {
  const C = [0, 0, 0], n = A.length;
  for (const p of [...A, ...B]) for (let i = 0; i < 3; i++) C[i] += p[i] / (2 * n);
  const face = (P) => {
    const m = [0, 0, 0];
    for (const p of P) for (let i = 0; i < 3; i++) m[i] += p[i] / P.length;
    const e1 = _v3(P[1], P[0]), e2 = _v3(P[2], P[0]), o = _v3(m, C);
    const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const Q = nx * o[0] + ny * o[1] + nz * o[2] >= 0 ? P : [...P].reverse();
    for (let i = 1; i + 1 < Q.length; i++) pb.tri(Q[0], Q[i], Q[i + 1], color);
  };
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; face([A[i], A[j], B[j], B[i]]); }
  face(A); face(B);
}
/** frustum(), octagonal. */
export function frustum8(pb, y0, y1, b, t, color) {
  const ring = (r, y) => OCT.map(([u, v]) => [(r.x ?? 0) + (u * r.w) / 2, y, (r.z ?? 0) + (v * r.d) / 2]);
  octPrism(pb, ring(b, y0), ring(t, y1), color);
}
/** limb(), octagonal. */
export function limb8(pb, a, b, sa, sb, color) {
  _d.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const L = _d.length();
  if (L < 1e-4) return;
  _d.divideScalar(L);
  _u.set(1 - _d.x * _d.x, -_d.x * _d.y, -_d.x * _d.z);
  if (_u.lengthSq() < 0.05) _u.set(-_d.z * _d.x, -_d.z * _d.y, 1 - _d.z * _d.z);
  _u.normalize();
  _w.crossVectors(_d, _u);
  const ring = (p, sec) => OCT.map(([u, v]) => { const su = (u * sec[0]) / 2, sw = (v * sec[1]) / 2; return [p[0] + _u.x * su + _w.x * sw, p[1] + _u.y * su + _w.y * sw, p[2] + _u.z * su + _w.z * sw]; });
  octPrism(pb, ring(a, sa), ring(b, sb), color);
}

// Arm poses for person(): the elbow's offset from the shoulder, then the wrist's from the elbow (figure
// units, before the scale; x is mirrored for the arm on −x).
const ARM_POSES = {
  down: [[0, -0.3, -0.01], [-0.005, -0.25, 0.03]], // hanging close against the body, a slight bend at the elbow
  carry: [[0.02, -0.27, 0.02], [-0.04, -0.07, 0.26]], // forearm out in front: a box, drumsticks, a flag pole
  up: [[0.1, 0.27, 0.02], [0.02, 0.26, 0.03]], // raised: waving, cheering
  reach: [[0, -0.03, 0.29], [-0.01, 0, 0.26]], // straight out ahead at shoulder height (a grab bar)
  out: [[0.27, -0.12, 0], [0.25, -0.06, 0.03]], // held out to the side for balance (skaters)
  phone: [[0.05, -0.25, 0.08], null], // hand up at the ear
  mic: [[-0.01, -0.26, 0.06], [-0.13, 0.17, 0.14]], // fist up in front of the chest, under the chin (a handheld mic)
  hold: [[0.05, -0.27, 0.03], [0.05, -0.03, 0.25]], // forearm out ahead and a little wide, at the waist (papers)
};
/**
 * One of a person()'s arms, posed (`ARM_POSES`), on side `s` (±1 along x) of the figure `fig` (person()'s
 * pb.fig). `origin`: build it with the shoulder at (0, 0, 0) instead — a separate part to swing about
 * (taxi.js's waving fare). Returns the hand's centre [x, y, z].
 */
export function personArm(pb, fig, s, pose = 'down', { origin = false } = {}) {
  if (fig.v2) return personArmV2(pb, fig, s, pose, { origin });
  const { k, am } = fig, P = ARM_POSES[pose] ?? ARM_POSES.down;
  const S = origin ? [0, 0, 0] : [s * fig.shoulder[0], fig.shoulder[1], fig.shoulder[2]];
  const E = [S[0] + s * P[0][0] * k, S[1] + P[0][1] * k, S[2] + P[0][2] * k];
  const W = P[1] ? [E[0] + s * P[1][0] * k, E[1] + P[1][1] * k, E[2] + P[1][2] * k]
    : [S[0] + s * (fig.head.w / 2 + 0.03 * k - fig.shoulder[0]), S[1] + fig.head.y0 + 0.02 * k - fig.shoulder[1], S[2] + 0.05 * k]; // (phone: by the cheek)
  const dx = W[0] - E[0], dy = W[1] - E[1], dz = W[2] - E[2], L = Math.hypot(dx, dy, dz), f = (0.09 * k) / L;
  const H = [W[0] + dx * f, W[1] + dy * f, W[2] + dz * f];
  if (fig.detail) { // an elbow, the sleeve's cuff, a flat palm and a thumb
    limb8(pb, S, E, [0.155 * k * am, 0.165 * k * am], [0.12 * k * am, 0.13 * k * am], fig.coat);
    limb8(pb, E, W, [0.122 * k * am, 0.13 * k * am], [0.095 * k * am, 0.1 * k * am], fig.sleeve);
    if (fig.sleeve !== fig.skin) { // (a long sleeve's cuff, a shade darker, over the wrist)
      const c = (0.045 * k) / L, C0 = [W[0] - dx * c, W[1] - dy * c, W[2] - dz * c];
      limb8(pb, C0, W, [0.112 * k * am, 0.118 * k * am], [0.108 * k * am, 0.114 * k * am], fig.cuff);
    }
    const H2 = [W[0] + dx * f * 1.15, W[1] + dy * f * 1.15, W[2] + dz * f * 1.15];
    limb(pb, W, H2, [0.055 * k * am, 0.1 * k * am], [0.05 * k * am, 0.085 * k * am], fig.handColor); // the palm, flat to the side
    const T0 = [W[0] - s * 0.012 * k, W[1] - dy * f * 0.2, W[2] + 0.04 * k], T1 = [T0[0] - s * 0.008 * k, T0[1] - 0.045 * k, T0[2] + 0.02 * k];
    limb(pb, T0, T1, [0.03 * k, 0.03 * k], [0.026 * k, 0.026 * k], fig.handColor); // the thumb
  } else {
    limb(pb, S, E, [0.15 * k * am, 0.16 * k * am], [0.13 * k * am, 0.14 * k * am], fig.coat); // upper arm
    limb(pb, E, W, [0.13 * k * am, 0.135 * k * am], [0.11 * k * am, 0.115 * k * am], fig.sleeve); // forearm
    limb(pb, W, H, [0.11 * k * am, 0.12 * k * am], [0.1 * k * am, 0.1 * k * am], fig.handColor); // hand
  }
  return [(W[0] + H[0]) / 2, (W[1] + H[1]) / 2, (W[2] + H[2]) / 2];
}
/** The torso's section { w, d, z } at height y (a built person()'s pb.fig, seated or not). */
export function torsoAt(fig, y) {
  const T = fig.TD ?? fig.T; // (a detailed figure's torso has more sections: its waist and shoulders)
  let i = 0;
  while (i < T.length - 2 && y >= T[i + 1].y) i++;
  const a = T[i], b = T[i + 1], f = Math.max(0, Math.min(1, (y - a.y) / (b.y - a.y)));
  return { w: a.w + (b.w - a.w) * f, d: a.d + (b.d - a.d) * f, z: a.z + (b.z - a.z) * f };
}
/** A band round a person()'s torso, centred at height y, h tall, just proud of the cloth (hi-vis stripes, seams). */
export function torsoBand(pb, fig, y, h, color, grow = 0.012 * fig.k) {
  if (fig.band) { fig.band(pb, y, h, color); return; } // (people.js figures: flush with the cloth, a row of it)
  if (fig.ring) { const A = fig.ring(y - h / 2, grow), B = fig.ring(y + h / 2, grow); for (let i = 0; i < A.length; i++) { const j = (i + 1) % A.length; pb.quad(A[i], B[i], B[j], A[j], color); } return; } // (turned outward)
  const a = torsoAt(fig, y - h / 2), b = torsoAt(fig, y + h / 2);
  (fig.detail ? frustum8 : frustum)(pb, y - h / 2, y + h / 2, { ...a, w: a.w + grow, d: a.d + grow }, { ...b, w: b.w + grow, d: b.d + grow }, color);
}
/**
 * A thin plate on a person()'s torso, front (or `back`), from height y0 to y1, centred at x and w wide,
 * following the cloth's slope (split at the chest): braces, bibs, a band's front panel.
 */
export function onTorso(pb, fig, y0, y1, x, w, color, { lift = 0.01 * fig.k, back = false } = {}) {
  if (fig.paint) { fig.paint(pb, [[x - w / 2, y0], [x + w / 2, y0], [x + w / 2, y1], [x - w / 2, y1]], color, { back }); return; } // (people.js figures: painted flat on the cloth)
  const cuts = [y0, ...(fig.TD ?? fig.T).slice(1, -1).map((t) => t.y).filter((y) => y > y0 && y < y1), y1], sg = back ? -1 : 1, d = 0.012 * fig.k;
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = torsoAt(fig, cuts[i]), b = torsoAt(fig, cuts[i + 1]);
    frustum(pb, cuts[i], cuts[i + 1], { x, w, d, z: a.z + sg * (a.d / 2 + lift) }, { x, w, d, z: b.z + sg * (b.d / 2 + lift) }, color);
  }
}
/**
 * A low-poly standing figure (feet at y 0, facing +z) as a PartBuilder; also used by medevac.js. Every part is
 * a tapered block (frustum / limb): trousers narrowing to the ankle, a torso broad at the chest with sloped
 * shoulders, a head narrower at the jaw under a hair cap, three-part arms and wedge shoes — about 200
 * triangles. Chunky toy proportions, about six heads tall, at `scale` (default 1.12) times a 2 m figure.
 * Arms: `arms` = a pose for both (see ARM_POSES); `up`, `reach`, `phone` = ±1, that side posed so; `noArm` =
 * ±1 (or `wave`, +1) leaves that arm off for the caller to add. `sleeve: 'short'` bares the forearms.
 * The returned builder carries `pb.fig`, the figure's measurements (seated ones included), so callers can
 * dress it (hats, bands, things in hand) without copying the numbers. `rig` (standing only): the legs and arms
 * go into their own builders instead, each about its hip / shoulder pivot, in `pb.rig` (see walkingPerson).
 */
export function person(o = {}) {
  // every figure is people.js's now: an adult of ~1.70 m, the reference's shapes (lod: 0 near, 1 everyday, 2 far)
  return buildPerson({ ...o, lod: o.lod ?? (o.detail === true ? 0 : o.detail === false ? 2 : 1) });
}
/** The old blocky figure (the toy-proportioned one before people.js), kept for nothing but comparison. */
export function personBlocky(o = {}) {
  const pb = new PartBuilder();
  const k = o.scale ?? 1.12, g = o.girth ?? (o.wide ? 1.48 : 1), df = 1 + (g - 1) * 0.6; // girth: width multiplier
  const skin = o.skin ?? pickSkin(), coat = o.coat ?? '#3a3f55', legs = o.legs ?? '#2c2f3c', shoes = o.shoes ?? '#24222c';
  const hair = o.hair ?? '#4a3426', hip = 0.95 * k, sh = 1.6 * k, yc = sh - 0.22 * k, top = sh + 0.03 * k; // crotch, shoulder, chest, collar
  const lg = Math.min(1.5, df), lx = 0.105 * k * Math.min(1.4, g), fx = 0.11 * k * Math.min(1.4, g); // leg girth, hip and ankle x
  const sit = o.sit ?? 0; // seat height (m): the hips rest there, the thighs go forward and the feet stay down
  const rig = o.rig && !sit ? { legs: {}, arms: {}, legAt: {}, armAt: {} } : null;
  // `detail`: the near figure (walkingPerson's, within its LOD distance) — the same skeleton, shaped: knees, soles, a
  // waist and shoulders, belt, collar and zip, cuffs, palms and thumbs, ears, a nose, eyes, brows and a mouth, a fringe
  const D = !!o.detail && !sit, sole = D ? (o.sole ?? (o.tie || o.long ? '#161412' : '#ebe7df')) : null, lift = D ? 0.03 * k : 0;
  const shoe = (x, z0, into) => { // a wedge: tall at the heel, low at the toe (on a sole, detailed)
    const hw = 0.075 * k * Math.min(1.4, df), c = [];
    for (let i = 0; i < 8; i++) {
      const up = i & 2, front = i & 4, w = hw - (up ? 0.01 * k : 0);
      c.push([x + (i & 1 ? w : -w), up ? (front ? 0.065 : 0.11) * k : lift, z0 + (front ? (up ? 0.14 : 0.22) : up ? -0.075 : -0.085) * k]);
    }
    into.hexa(c, shoes);
    if (D) {
      frustum(into, 0, lift, { x, w: 2 * hw + 0.008 * k, d: 0.32 * k, z: z0 + 0.065 * k }, { x, w: 2 * hw + 0.008 * k, d: 0.315 * k, z: z0 + 0.065 * k }, sole);
      frustum(into, lift, 0.06 * k, { x, w: 2 * hw - 0.004 * k, d: 0.06 * k, z: z0 + 0.19 * k }, { x, w: 2 * hw - 0.012 * k, d: 0.05 * k, z: z0 + 0.18 * k }, sole); // the toe cap
    }
  };
  for (const s of [-1, 1]) {
    if (sit) {
      const H = [s * lx, sit - 0.08 * k, -0.02 * k], K = [s * fx, sit - 0.08 * k, 0.42 * k], A = [s * fx, 0.07 * k, 0.44 * k];
      limb(pb, H, K, [0.21 * k * lg, 0.2 * k * lg], [0.16 * k * lg, 0.16 * k * lg], legs); // thigh over the seat edge
      limb(pb, K, A, [0.16 * k * lg, 0.16 * k * lg], [0.15 * k * lg, 0.15 * k * lg], legs); // shin
      shoe(s * fx, A[2], pb);
    } else {
      const L = rig ? (rig.legs[s] = new PartBuilder()) : pb;
      if (D) { // shin, knee, thigh, the hem over the shoe
        const knee = { x: s * (fx * 0.55 + lx * 0.45), w: 0.148 * k * lg, d: 0.165 * k * lg, z: 0.018 * k };
        frustum8(L, 0.13 * k, 0.5 * k, { x: s * fx, w: 0.125 * k * lg, d: 0.14 * k * lg, z: 0.005 * k }, knee, legs);
        frustum8(L, 0.5 * k, hip + 0.08 * k, knee, { x: s * lx, w: 0.2 * k * lg, d: 0.25 * k * lg }, legs);
        frustum8(L, 0.075 * k, 0.135 * k, { x: s * fx, w: 0.145 * k * lg, d: 0.158 * k * lg, z: 0.005 * k }, { x: s * fx, w: 0.135 * k * lg, d: 0.15 * k * lg, z: 0.005 * k }, legs);
      } else frustum(L, 0.07 * k, hip + 0.08 * k, { x: s * fx, w: 0.15 * k * lg, d: 0.16 * k * lg, z: 0.005 * k }, { x: s * lx, w: 0.21 * k * lg, d: 0.26 * k * lg }, legs);
      shoe(s * fx, 0, L);
      if (rig) rig.legAt[s] = [s * lx, hip + 0.02 * k, 0]; // the hip joint
    }
  }
  const upper = pb.pos.length / 3; // when seated, everything above the hips drops onto the seat
  // torso: hem (just below the crotch) → chest → collar; the chest → collar taper is the sloped shoulders
  const T = [
    { y: hip - 0.03 * k, w: 0.47 * k * g, d: 0.28 * k * df, z: 0 },
    { y: yc, w: 0.5 * k * g, d: 0.3 * k * df, z: 0 },
    { y: top, w: 0.36 * k * Math.min(1.3, g), d: 0.21 * k * df, z: -0.015 * k },
  ];
  // (detailed: a waist between the hem and the chest, the shoulders squared off under the collar)
  const TD = D ? [T[0], { y: hip + 0.2 * k, w: 0.44 * k * g, d: 0.265 * k * df, z: 0 }, T[1], { y: sh - 0.05 * k, w: 0.51 * k * g, d: 0.28 * k * df, z: -0.005 * k }, T[2]] : T;
  for (let i = 0; i + 1 < TD.length; i++) (D ? frustum8 : frustum)(pb, TD[i].y, TD[i + 1].y, TD[i], TD[i + 1], coat);
  const hs = 1.2 * k * (g > 1.2 ? 1.1 : 1) * (D ? 0.9 : 1), chin = sh + 0.06 * k, cheek = chin + 0.1 * hs, crown = chin + (D ? 0.215 : 0.23) * hs, brow = cheek + 0.045 * hs;
  const fig = pb.fig = {
    k, g, df, am: Math.min(1.6, df), sh, hip, T, ...(D ? { TD, detail: true } : {}), coat, sleeve: o.sleeve === 'short' ? skin : coat, handColor: o.gloves ?? skin, skin, cuff: shade(coat, 0.78),
    shoulder: [T[1].w / 2 + 0.03 * k * Math.min(1.6, df), sh - 0.06 * k, 0], feet: fx,
    head: { y0: chin, y1: crown, brow, w: 0.2 * hs, d: 0.225 * hs, top: crown + 0.04 * hs, eye: cheek + 0.02 * hs, face: 0.114 * hs },
    hands: {},
  };
  if (o.long) frustum(pb, hip - 0.4 * k, T[0].y + 0.02 * k, { w: T[0].w + 0.06 * k, d: T[0].d + 0.05 * k }, { w: T[0].w + 0.012 * k, d: T[0].d + 0.012 * k }, coat); // overcoat skirt
  if (D) { // the clothes' seams: a belt (or a hoodie's hem band and zip), the collar
    if (o.hood || o.quilt) {
      torsoBand(pb, fig, T[0].y + 0.035 * k, 0.07 * k, fig.cuff);
      onTorso(pb, fig, T[0].y + 0.07 * k, top - 0.03 * k, 0, 0.02 * k, shade(coat, 0.55));
    } else if (!o.long) {
      torsoBand(pb, fig, hip + 0.1 * k, 0.05 * k, '#2a2420');
      onTorso(pb, fig, hip + 0.08 * k, hip + 0.12 * k, 0, 0.05 * k, '#c9b27a', { lift: 0.02 * k }); // its buckle
    }
    frustum8(pb, top - 0.04 * k, top + 0.035 * k, { w: 0.38 * k * Math.min(1.3, g), d: 0.24 * k * df, z: -0.015 * k }, { w: 0.31 * k * Math.min(1.3, g), d: 0.2 * k * df, z: -0.02 * k }, o.shirt && !o.tie ? o.shirt : fig.cuff);
  }
  if (o.quilt) for (const y of [hip + 0.12 * k, hip + 0.32 * k, hip + 0.52 * k]) torsoBand(pb, fig, y, 0.04 * k, o.quilt, 0.03); // puffy parka seams
  if (o.shirt) { // the shirt front in a V of open collar, down the slope of the chest (and a tie on it, down to the belt)
    const zb = T[1].d / 2 + 0.006 * k, zt = T[2].z + T[2].d / 2 + 0.006 * k;
    frustum(pb, yc, top, { w: 0.03 * k, d: 0.012 * k, z: zb }, { w: 0.15 * k, d: 0.012 * k, z: zt }, o.shirt);
    if (o.tie) {
      const lo = hip + 0.22 * k, zl = torsoAt(fig, lo).d / 2 + 0.008 * k;
      frustum(pb, lo, yc, { w: 0.065 * k, d: 0.012 * k, z: zl }, { w: 0.055 * k, d: 0.012 * k, z: zb + 0.006 * k }, o.tie);
      frustum(pb, yc, top - 0.03 * k, { w: 0.055 * k, d: 0.012 * k, z: zb + 0.006 * k }, { w: 0.045 * k, d: 0.012 * k, z: zt + 0.004 * k }, o.tie);
    }
  }
  for (const s of [-1, 1]) {
    if ((o.wave && s === 1) || o.noArm === s) continue; // that arm is a separate part (taxi.js hailers' waving one)
    const pose = o.up === s ? 'up' : o.reach === s ? 'reach' : o.phone === s ? 'phone' : o.arms ?? 'down';
    fig.hands[s] = personArm(rig ? (rig.arms[s] = new PartBuilder()) : pb, fig, s, pose);
    if (rig) rig.armAt[s] = [s * fig.shoulder[0], fig.shoulder[1], fig.shoulder[2]];
  }
  if (o.hood) frustum(pb, sh - 0.08 * k, top + 0.05 * k, { w: 0.34 * k * Math.min(1.3, g), d: 0.12 * k, z: -0.15 * k * df }, { w: 0.3 * k * Math.min(1.3, g), d: 0.12 * k, z: -0.13 * k * df }, coat); // parka hood bunched at the collar
  (D ? frustum8 : frustum)(pb, sh - 0.02 * k, chin + 0.02 * k, { w: 0.095 * hs, d: 0.095 * hs, z: 0.005 * k }, { w: 0.085 * hs, d: 0.085 * hs, z: 0.01 * k }, skin); // neck
  const J = { w: 0.13 * hs, d: 0.15 * hs, z: 0.03 * hs }, C = { w: 0.2 * hs, d: 0.225 * hs, z: 0.005 * hs }, R = { w: 0.175 * hs, d: 0.2 * hs, z: -0.005 * hs };
  (D ? frustum8 : frustum)(pb, chin, cheek, J, C, skin); // jaw, narrow at the chin
  if (D) { // the cranium in two, its widest at the brow; the face on it
    const Cb = { w: 0.205 * hs, d: 0.232 * hs, z: 0 }, eye = cheek + 0.02 * hs, fz = 0.119 * hs;
    frustum8(pb, cheek, brow, C, Cb, skin);
    frustum8(pb, brow, crown, Cb, R, skin);
    const ear = shade(skin, 0.86), dark = '#231b18', lip = '#' + new THREE.Color(skin).lerp(new THREE.Color('#7a3a33'), 0.45).getHexString();
    for (const sx of [-1, 1]) pb.box(sx * (C.w / 2 + 0.004 * hs), cheek + 0.01 * hs, -0.012 * hs, 0.016 * hs, 0.05 * hs, 0.042 * hs, ear); // the ears (under the hairline)
    frustum(pb, eye - 0.048 * hs, eye + 0.004 * hs, { w: 0.042 * hs, d: 0.036 * hs, z: fz + 0.012 * hs }, { w: 0.026 * hs, d: 0.012 * hs, z: fz + 0.001 * hs }, shade(skin, 0.93)); // the nose
    const flat = (x, y, hw, hh, z, c) => pb.quad([x - hw, y - hh, z], [x + hw, y - hh, z], [x + hw, y + hh, z], [x - hw, y + hh, z], c);
    for (const sx of [-1, 1]) {
      flat(sx * 0.042 * hs, eye, 0.016 * hs, 0.009 * hs, fz + 0.001 * hs, dark); // the eyes (inside the face's flat front)
      flat(sx * 0.044 * hs, eye + 0.019 * hs, 0.019 * hs, 0.005 * hs, fz + 0.001 * hs, shade(hair, 0.7)); // the brows (under the hairline)
    }
    flat(0, chin + 0.045 * hs, 0.026 * hs, 0.006 * hs, 0.113 * hs, lip); // the mouth
    if (!o.cap && !o.trapper) { // the hair's fringe over the brow, the sideburns
      if (o.fringe) frustum8(pb, brow - 0.012 * hs, brow + 0.03 * hs, { w: 0.16 * hs, d: 0.024 * hs, z: 0.107 * hs }, { w: 0.186 * hs, d: 0.03 * hs, z: 0.105 * hs }, hair);
      for (const sx of [-1, 1]) pb.box(sx * (C.w / 2 + 0.002 * hs), cheek + 0.05 * hs, 0.03 * hs, 0.014 * hs, 0.065 * hs, 0.035 * hs, hair);
    }
  } else frustum(pb, cheek, crown, C, R, skin); // cranium
  if (o.trapper) { // leather trapper hat: crown, fur brim and ear flaps
    const fur = o.fur ?? '#8a6a48';
    frustum(pb, brow - 0.02 * hs, crown + 0.07 * hs, { w: 0.22 * hs, d: 0.25 * hs, z: -0.005 * hs }, { w: 0.18 * hs, d: 0.2 * hs, z: -0.01 * hs }, o.trapper);
    frustum(pb, brow - 0.035 * hs, brow + 0.03 * hs, { w: 0.235 * hs, d: 0.265 * hs }, { w: 0.235 * hs, d: 0.265 * hs }, fur);
    for (const s of [-1, 1]) frustum(pb, cheek - 0.07 * hs, brow, { x: s * 0.105 * hs, w: 0.035 * hs, d: 0.13 * hs, z: -0.01 * hs }, { x: s * 0.11 * hs, w: 0.035 * hs, d: 0.14 * hs, z: -0.01 * hs }, fur);
  } else {
    // hair down the back of the head, and a cap of it over the crown (under any cap)
    if (D) frustum8(pb, chin + 0.05 * hs, brow, { w: 0.16 * hs, d: 0.05 * hs, z: -0.072 * hs }, { w: 0.19 * hs, d: 0.05 * hs, z: -0.094 * hs }, hair); // (inside the head's cut corners)
    else frustum(pb, chin + 0.05 * hs, brow + 0.01 * hs, { w: 0.17 * hs, d: 0.05 * hs, z: -0.075 * hs }, { w: 0.205 * hs, d: 0.05 * hs, z: -0.1 * hs }, hair);
    if (!o.cap && D) { // (detailed: a thin layer hugging the skull, domed over the crown)
      frustum8(pb, brow - 0.005 * hs, crown + 0.012 * hs, { w: 0.211 * hs, d: 0.238 * hs, z: 0 }, { w: 0.186 * hs, d: 0.21 * hs, z: -0.007 * hs }, hair);
      frustum8(pb, crown + 0.012 * hs, crown + 0.036 * hs, { w: 0.186 * hs, d: 0.21 * hs, z: -0.007 * hs }, { w: 0.12 * hs, d: 0.14 * hs, z: -0.01 * hs }, hair);
    }
    else if (!o.cap) frustum(pb, brow, crown + 0.04 * hs, { w: 0.21 * hs, d: 0.24 * hs, z: 0 }, { w: 0.17 * hs, d: 0.2 * hs, z: -0.01 * hs }, hair);
  }
  if (o.moustache) frustum(pb, chin + 0.05 * hs, chin + 0.075 * hs, { w: 0.09 * hs, d: 0.012 * hs, z: 0.118 * hs }, { w: 0.1 * hs, d: 0.012 * hs, z: 0.12 * hs }, o.moustache);
  if (o.cap) { // a peaked cap: crown and brim (and a band round it, for a police cap)
    frustum(pb, brow - 0.01 * hs, crown + 0.045 * hs, { w: 0.21 * hs, d: 0.24 * hs, z: -0.005 * hs }, { w: 0.17 * hs, d: 0.19 * hs, z: -0.01 * hs }, o.cap);
    frustum(pb, brow - 0.012 * hs, brow + 0.008 * hs, { w: 0.17 * hs, d: 0.12 * hs, z: 0.16 * hs }, { w: 0.17 * hs, d: 0.11 * hs, z: 0.155 * hs }, o.cap);
    if (o.capBand) frustum(pb, brow - 0.005 * hs, brow + 0.04 * hs, { w: 0.216 * hs, d: 0.246 * hs, z: -0.005 * hs }, { w: 0.21 * hs, d: 0.24 * hs, z: -0.006 * hs }, o.capBand);
    fig.head.top = crown + 0.045 * hs;
  }
  if (sit) { // the built upper body keeps its proportions; it just sits down over the seat
    const drop = hip - sit;
    for (let i = upper * 3 + 1; i < pb.pos.length; i += 3) pb.pos[i] -= drop;
    fig.sh -= drop; fig.hip -= drop; fig.shoulder[1] -= drop;
    for (const t of T) t.y -= drop;
    for (const key of ['y0', 'y1', 'brow', 'top', 'eye']) fig.head[key] -= drop;
    for (const s in fig.hands) fig.hands[s][1] -= drop;
  }
  if (rig) { // each limb about its own pivot
    for (const [parts, at] of [[rig.legs, rig.legAt], [rig.arms, rig.armAt]]) for (const s in parts) {
      const P = parts[s].pos, [x, y, z] = at[s];
      for (let i = 0; i < P.length; i += 3) { P[i] -= x; P[i + 1] -= y; P[i + 2] -= z; }
    }
    pb.rig = rig;
  }
  return pb;
}
/**
 * A person() that walks (the medics, the taxi fares): the body as one mesh and each leg and arm its own, on a
 * pivot at the hip / shoulder. `group` stands at its feet like any person() mesh (move and turn it as one);
 * `stride(dist, legs, arms)` poses it `dist` metres into a walk, the legs and arms swinging `legs` / `arms`
 * radians each way (0, 0: standing), dipping a little at the long point of each step so the feet stay down.
 * `arms[s]` / `legs[s]` are the pivots (s = ±1: a waving fare's raised arm swings about its shoulder); `step` the
 * metres a step, and `steps(s, len)` maps s of a len-metre walk to a whole number of steps, so it ends standing.
 */
/** Within this many metres of the camera a walker is the detailed figure; past it the plain one (walkingPerson). */
export const WALKER_NEAR = 28;
export function walkingPerson(o = {}, material = vehicleMaterial()) {
  // the detailed figure (person()'s `detail`) within WALKER_NEAR m of the camera, the plain one past it: each part a
  // THREE.LOD of the two (the same skeleton, so the swap doesn't move a limb); `detail: false` builds the plain one only
  o = { ...o, skin: o.skin ?? pickSkin() }; // (one pick for both builds)
  const pb = person({ ...o, rig: true, detail: false }), R = pb.rig, group = new THREE.Group(), root = new THREE.Group();
  const pd = o.detail === false ? null : person({ ...o, rig: true, detail: true }), RD = pd?.rig;
  if (typeof o.decorate === 'function') { o.decorate(pb); if (pd) o.decorate(pd); } // (extra pieces in the body's own frame, e.g. a phone)
  const mesh = (b) => { const m = new THREE.Mesh(b.build().geometry, material); m.castShadow = true; return m; };
  const lod = (b, bd) => {
    if (!bd) return mesh(b);
    const l = new THREE.LOD();
    l.addLevel(mesh(bd), 0);
    l.addLevel(mesh(b), WALKER_NEAR);
    return l;
  };
  const part = (b, bd, at) => {
    const pivot = new THREE.Group();
    pivot.position.set(...at);
    pivot.add(lod(b, bd));
    root.add(pivot);
    return pivot;
  };
  root.add(lod(pb, pd));
  group.add(root);
  const legs = {}, arms = {};
  for (const s of [-1, 1]) {
    legs[s] = part(R.legs[s], RD?.legs[s], R.legAt[s]);
    if (R.arms[s]) arms[s] = part(R.arms[s], RD?.arms[s], R.armAt[s]);
  }
  const hipY = R.legAt[1][1], STEP = 0.75 * pb.fig.k; // metres a step
  const stride = (dist, legAmp = 0.42, armAmp = 0.34) => {
    const a = Math.sin((dist / STEP) * Math.PI), sw = a * legAmp * (pb.fig.skirt ? 0.72 : 1); // (a skirt: a shorter stride)
    legs[-1].rotation.x = sw;
    legs[1].rotation.x = -sw;
    if (arms[-1]) arms[-1].rotation.x = -a * armAmp;
    if (arms[1]) arms[1].rotation.x = a * armAmp;
    root.position.y = -hipY * (1 - Math.cos(sw)); // straight legs swung apart: the hips come down a touch
  };
  const steps = (s, len) => (len > 0 ? (s / len) * Math.max(1, Math.round(len / STEP)) * STEP : 0);
  return { group, stride, steps, step: STEP, legs, arms, fig: pb.fig };
}

// --- the props ---------------------------------------------------------------------------------------
/**
 * The two stranded holiday travellers from the end of the film: the buttoned-up ad man in a grey
 * overcoat with his briefcase, and the big, cheerful salesman — about twice his width — in a bright
 * blue quilted parka and a fur-trimmed trapper hat, with his enormous steamer trunk. Facing each other.
 */
function travellers() {
  // (after the film's stills: the two of them side by side, the trunk carried between them by its end handles)
  const pb = new PartBuilder();
  // the ad man: lean, silver hair, a long grey overcoat open over a grey suit, white shirt, maroon tie; his black case
  const neal = person({ sex: 'm', style: 'coat', long: true, coat: '#5b5e66', legs: '#45474e', shirt: '#f2f0ea', tie: '#7a2430', hair: '#d6d3cc', hairStyle: 'side', hat: false, skin: '#efc3a4', shoes: '#1c1c22', girth: 0.88, face: 'long', height: 1.03 });
  merge(pb, neal, -0.74, 0, 0, 0);
  pb.box(-0.74 + neal.fig.hands[-1][0], neal.fig.hands[-1][1] - 0.24, 0, 0.12, 0.42, 0.56, '#1b1b20'); // the black case
  pb.box(-0.74 + neal.fig.hands[-1][0], neal.fig.hands[-1][1] - 0.02, 0, 0.03, 0.04, 0.14, '#111114'); // its handle
  // the salesman: big and round in a royal-blue down parka (its hood down), brown trousers, black boots, red gloves,
  // a dark cap with its ear flaps tied up, a moustache; a tan bag in his other hand, another on a strap across him
  const del = person({ sex: 'm', style: 'puffer', coat: '#2a5ad6', quilt: '#2248b4', hood: true, legs: '#3b2a22', shoes: '#19181a', gloves: '#c8323c', hair: '#2a1d16', hairStyle: 'short', cap: '#1d1b1b', skin: '#e8b896', moustache: '#2e2018', girth: 1.32, belly: 1, face: 'round', height: 1.05 });
  { // the cap's ear flaps, folded up against its sides, their fleece showing
    const f = del.fig, H = f.head;
    for (const sx of [-1, 1]) {
      del.box(sx * (H.w / 2 + 0.024), H.brow + 0.03, -0.012, 0.01, 0.044, 0.085, '#1d1b1b'); // (flat against the cap)
      del.box(sx * (H.w / 2 + 0.026), H.brow + 0.009, -0.012, 0.008, 0.008, 0.08, '#6a5644'); // its fleece edge
    }
    // the bag's strap from his right shoulder across his chest to the bag at his left hip
    f.paint(del, [[-0.17, 1.44], [-0.115, 1.44], [0.24, 1.0], [0.185, 1.0]], '#7a5636');
    f.paint(del, [[-0.17, 1.44], [-0.115, 1.44], [0.24, 1.0], [0.185, 1.0]].map(([x, y]) => [-x, y]), '#7a5636', { back: true });
    del.box(f.T[0].w / 2 + 0.03, 0.97, 0.03, 0.08, 0.2, 0.26, '#9a6a3a');
  }
  merge(pb, del, 0.76, 0, 0, 0);
  pb.box(0.76 + del.fig.hands[1][0], del.fig.hands[1][1] - 0.18, 0, 0.15, 0.3, 0.38, '#a8743f'); // the tan bag
  pb.box(0.76 + del.fig.hands[1][0], del.fig.hands[1][1] - 0.02, 0, 0.03, 0.05, 0.16, '#7a5636');
  // the steamer trunk between them: olive canvas, dark leather bands and edges, brass corners, travel stickers, a
  // handle at each end where they hold it
  const tx0 = -0.74 + neal.fig.hands[1][0] + 0.06, tx1 = 0.76 + del.fig.hands[-1][0] - 0.06, tc = (tx0 + tx1) / 2, tl = tx1 - tx0, ty = Math.min(neal.fig.hands[1][1], del.fig.hands[-1][1]) - 0.06;
  pb.box(tc, ty - 0.24, 0, tl, 0.46, 0.5, '#6d6a44');
  pb.box(tc, ty - 0.005, 0, tl + 0.02, 0.03, 0.52, '#4a3020'); // its lid edge
  for (const t of [-0.3, 0.3]) pb.box(tc + t * tl, ty - 0.24, 0, 0.05, 0.47, 0.51, '#4a3020'); // leather bands
  for (const sx of [-1, 1]) for (const sy of [0, 1]) for (const sz of [-1, 1]) pb.box(tc + sx * (tl / 2 - 0.025), ty - 0.46 + sy * 0.44, sz * 0.235, 0.06, 0.05, 0.05, '#b8954a'); // brass corners
  for (const sx of [-1, 1]) pb.box(tc + sx * (tl / 2 + 0.03), ty - 0.02, 0, 0.04, 0.03, 0.14, '#3a2416'); // the end handles
  [[-0.2, -0.16, '#d8b44a'], [0.05, -0.28, '#c8323c'], [0.25, -0.12, '#efe3c8'], [-0.05, -0.38, '#2f6fd6'], [0.18, -0.35, '#3f8a4a']].forEach(([dx, dy, c]) => pb.box(tc + dx * tl, ty + dy, 0.252, 0.09, 0.07, 0.006, c)); // stickers
  return pb;
}

/** An old black-and-white cruiser with a roof loudspeaker (local +z forward). */
function cruiser() {
  const pb = new PartBuilder();
  const L = 5.6, W = 2.1, black = '#16171d', white = '#f2f2ee', chrome = '#c9ccd4';
  pb.box(0, 0.75, 0, W, 0.6, L, black);
  pb.taper(1.05, 1.62, { x: W / 2 - 0.05, z0: -1.3, z1: 0.9 }, { x: W / 2 - 0.22, z0: -0.95, z1: 0.45 }, '#a8c4d8');
  pb.box(0, 1.66, -0.25, W - 0.42, 0.08, 1.4, black);
  for (const s of [-1, 1]) pb.box(s * (W / 2 + 0.01), 0.8, -0.1, 0.03, 0.5, 2.2, white); // white doors
  for (const z of [L / 2 + 0.05, -L / 2 - 0.05]) pb.box(0, 0.55, z, W + 0.05, 0.16, 0.12, chrome);
  for (const s of [-1, 1]) {
    pb.box(s * 0.65, 0.82, L / 2 + 0.02, 0.36, 0.2, 0.05, '#fffbe6', LAMP.head);
    pb.box(s * 0.75, 0.82, -L / 2 - 0.02, 0.32, 0.18, 0.05, '#ff3046', LAMP.tail);
  }
  // the big roof loudspeaker: a flared horn on a bracket, pointing ahead, driver can behind it
  pb.box(0, 1.86, -0.1, 0.16, 0.36, 0.16, '#3a3b44');
  pb.box(0, 1.72, -0.1, 0.7, 0.06, 0.5, '#3a3b44'); // roof mount
  geo(pb, new THREE.CylinderGeometry(0.6, 0.13, 1.25, 10, 1, true), mat(0, 2.18, 0.42, 1, 1, 1, 0, Math.PI / 2), '#d9dade');
  geo(pb, CYL8, mat(0, 2.18, 1.0, 0.54, 0.04, 0.54, 0, Math.PI / 2), '#55565f'); // inside of the horn
  geo(pb, CYL8, mat(0, 2.18, -0.38, 0.26, 0.42, 0.26, 0, Math.PI / 2), '#a9abb3'); // driver can
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) pb.wheel(sx * 0.98, 0.42, sz * 1.7, 0.42, 0.34, '#26233a');
  return pb;
}

/**
 * Two singers at microphone stands beside the cruiser — the tall thin one and the short stocky one, in
 * black suits, skinny ties, black hats and dark glasses — dancing in step like the parade's dancers.
 */
function singers() {
  const pb = new PartBuilder();
  const suit = { coat: '#1c1d25', legs: '#1c1d25', shirt: '#f4f4f0', tie: '#16161c', shoes: '#111' };
  const black = '#121217';
  const step = { bounce: 0.22, sway: 0.15, freq: 104 / 120 }; // a bob on every beat of their 104 BPM cue (music.js)
  // Elwood is the tall thin one (long face, trousers cut short over white socks); Jake is the short round one — about a
  // head shorter than his brother, with a full face and a smaller-brimmed hat
  for (const [x, o, hat] of [[-0.75, { height: 1.085, girth: 0.84, face: 'long', socks: '#f2f0ea', hair: HAIR[2], skin: SKIN[1] }, { brim: 1, crown: 1.08 }], [0.85, { height: 0.955, girth: 1.36, belly: 1.3, face: 'round', hair: HAIR[4], skin: SKIN[2] }, { brim: 0.86, crown: 0.92 }]]) {
    // short, neat hair kept under the hat (no locks or curls showing below its brim)
    const p = person({ ...suit, ...o, sex: 'm', hairStyle: 'crop', hat: false }), H = p.fig.head, hs = H.w / 0.2; // (the head's own scale)
    // a narrow-brimmed black hat, set straight: the brim, a crown tapering a little, its band
    const by = H.brow + 0.02, cz = -0.004, ch = 0.105 * hat.crown;
    geo(p, HAT_CYL, mat(0, by, cz, 0.132 * hat.brim, 0.012, 0.152 * hat.brim), black); // brim
    geo(p, HAT_CROWN, mat(0, by + ch / 2 + 0.005, cz - 0.004, 0.09, ch, 0.106), black); // crown
    geo(p, HAT_CYL, mat(0, by + 0.017, cz - 0.004, 0.0915, 0.022, 0.1075), '#34343e'); // band
    // dark shades: two lenses a little wider at the top, the bar over them, the arms back to the ears
    const ey = H.eye + 0.002, lz = 0.099, ink = '#0b0b0e';
    for (const sx of [-1, 1]) {
      const c = [];
      for (let i = 0; i < 8; i++) { const top = i & 2, w = (top ? 0.026 : 0.021) * (i & 1 ? 1 : -1); c.push([sx * 0.035 + w, ey + (top ? 0.017 : -0.015), lz + (i & 4 ? 0.008 : 0)]); }
      p.hexa(c, ink);
      beam(p, [sx * 0.06, ey + 0.012, lz + 0.004], [sx * 0.081, ey + 0.01, -0.01], 0.006, ink);
    }
    p.box(0, ey + 0.015, lz + 0.005, 0.124, 0.008, 0.009, ink); // the bar and bridge
    dance(pb, p, x, 0, 0, 0, step);
    const mouth = H.y0 + 0.05 * hs;
    geo(pb, CYL8, mat(x, 0.02, 0.75, 0.22, 0.04, 0.22), '#2b2b30');
    beam(pb, [x, 0, 0.75], [x, mouth - 0.1, 0.66], 0.04, '#8c8f99');
    beam(pb, [x, mouth - 0.1, 0.66], [x, mouth - 0.02, 0.48], 0.07, '#2b2b30'); // the mic
  }
  return pb;
}

/** An upside-down 5-gallon bucket (about 0.55 m across), its taut base up to take the sticks. */
function bucket(pb, x, z, color) {
  geo(pb, CYL8, mat(x, 0.19, z, 0.27, 0.38, 0.27), color); // the pail
  geo(pb, CYL8, mat(x, 0.385, z, 0.255, 0.025, 0.255), '#d8d3c6'); // the base, now the drumhead
  geo(pb, CYL8, mat(x, 0.03, z, 0.285, 0.05, 0.285), color); // the open rim on the pavement
  for (const s of [-1, 1]) pb.box(x + s * 0.27, 0.26, z, 0.035, 0.12, 0.14, '#8d929c'); // the wire handle clips
}

/**
 * One Bucket Boy, seated on his bucket (facing +z): a person() figure with `sit` set, forearms out
 * over the drum and a stick in each hand.
 */
function bucketBoy(d) {
  const sit = 0.4, skin = d.skin ?? SKIN[8];
  const p = person({ sit, scale: 1.06, coat: d.shirt, legs: d.legs, shoes: '#f2f0e8', skin, hair: d.hair ?? HAIR[3], cap: d.cap, hood: d.hood, arms: 'carry' });
  for (const s of [-1, 1]) {
    const [hx, hy, hz] = p.fig.hands[s]; // forearms out over the drum
    beam(p, [hx, hy + 0.02, hz], [s * 0.1, 0.45, 0.66], 0.032, '#d9b25a'); // drumstick
  }
  return p;
}

/** The five drummers in their row along local x (the street lies beyond local +z). */
const BUCKET_CREW = [
  { x: -2.24, z: 0.18, face: 0.2, drum: '#e9e5d8', shirt: '#c8323c', legs: '#2e3a5c', cap: '#24242c', skin: SKIN[9], hair: HAIR[1], phase: 0 },
  { x: -1.12, z: -0.1, face: -0.08, drum: '#c96a3a', shirt: '#f4f2ec', legs: '#2b2c33', hood: true, skin: SKIN[3], hair: HAIR[3], phase: 1.3 },
  { x: 0, z: 0.14, face: 0.04, drum: '#3f6fae', shirt: '#e0b33a', legs: '#3a3b44', cap: '#3a3b44', skin: SKIN[12], hair: HAIR[1], phase: 2.5 },
  { x: 1.12, z: -0.06, face: -0.18, drum: '#dccdb2', shirt: '#2f7a4a', legs: '#2b2c33', skin: SKIN[6], hair: HAIR[2], phase: 3.7 },
  { x: 2.24, z: 0.2, face: 0.26, drum: '#e6e2d4', shirt: '#3f6fae', legs: '#3a3b44', cap: '#c8323c', skin: SKIN[11], hair: HAIR[0], phase: 4.9 },
];
/** The Bucket Boys: five seated drummers bobbing against still buckets, on the street's 110 BPM beat. */
function bucketBoys() {
  const pb = new PartBuilder();
  for (const d of BUCKET_CREW) {
    const dx = Math.sin(d.face) * 0.72, dz = Math.cos(d.face) * 0.72;
    bucket(pb, d.x, d.z - 0.06, d.seat ?? '#dfd9c8'); // the seat
    bucket(pb, d.x + dx, d.z + dz, d.drum); // the drum ahead of it
    dance(pb, bucketBoy(d), d.x, 0, d.z, d.face, { phase: d.phase, bounce: 0.07, sway: 0.035, freq: 110 / 60 });
  }
  return pb;
}

/**
 * The State Street preacher's wheeled suitcase (facing +z, its base at y 0) with his PA strapped on top: a little amp
 * and a megaphone lying on it, the bell turned out to the street. Returns the builder and the cable's way in.
 */
function preacherCase() {
  const pb = new PartBuilder(), bag = '#1c1d23', trim = '#2b2c33', top = 0.7;
  pb.box(0, 0.375, 0, 0.44, 0.65, 0.26, bag); // the case, upright on its wheels
  pb.box(0, 0.33, 0.14, 0.38, 0.42, 0.03, trim); // the front pocket
  pb.box(0, 0.545, 0.157, 0.36, 0.014, 0.008, '#6c6f7a'); // its zip …
  pb.box(0.13, 0.52, 0.16, 0.03, 0.05, 0.01, '#9a9da6'); // … and the pull
  for (const x of [-0.17, 0.17]) {
    geo(pb, CYL8, mat(x, 0.04, -0.1, 0.04, 0.035, 0.04, 0, 0, Math.PI / 2), '#111114'); // a wheel at the back
    pb.box(x, 0.025, 0.1, 0.04, 0.05, 0.04, '#111114'); // a foot at the front
    pb.box(x * 0.75, top + 0.035, -0.105, 0.025, 0.07, 0.025, '#3a3b42'); // the pull handle, telescoped down
  }
  pb.box(0, top + 0.07, -0.105, 0.28, 0.03, 0.035, '#3a3b42');
  // the amp: a small black box, knobs and a red power light on its face
  pb.box(-0.03, top + 0.08, 0.025, 0.34, 0.16, 0.2, '#26272d');
  for (const x of [-0.13, -0.07, -0.01]) pb.box(x, top + 0.09, 0.13, 0.03, 0.03, 0.01, '#b9bcc6');
  pb.box(0.08, top + 0.09, 0.13, 0.02, 0.02, 0.01, '#e0343c', LAMP.tail);
  // the megaphone on top, its bell turned out toward the street and away from him: light grey horn, dark
  // mouth, the driver can and pistol grip behind
  const ry = 0.45, yh = top + 0.27, sy = Math.sin(ry), cy = Math.cos(ry), at = (a) => [0.02 + sy * a, yh, 0.01 + cy * a];
  const horn = new THREE.CylinderGeometry(0.15, 0.06, 0.34, 10, 1, true);
  geo(pb, horn, mat(...at(0.07), 1, 1, 1, ry, Math.PI / 2), '#d6d8dd'); // the horn
  geo(pb, horn, mat(...at(0.07), -0.96, 0.99, 0.96, ry, Math.PI / 2), '#b4b7bf'); // its inside (mirrored: faces in)
  geo(pb, CYL8, mat(...at(-0.08), 0.068, 0.01, 0.068, ry, Math.PI / 2), '#3c3d44'); // the driver's grille, down the throat
  geo(pb, CYL8, mat(...at(-0.16), 0.07, 0.13, 0.07, ry, Math.PI / 2), '#303137'); // the driver can
  const [gx, , gz] = at(-0.15);
  pb.box(gx, yh - 0.1, gz, 0.035, 0.12, 0.05, '#303137'); // the grip, resting on the amp
  // a red bungee over the lot
  pb.box(-0.03, top + 0.165, 0.025, 0.36, 0.012, 0.03, '#b8302f');
  for (const x of [-0.21, 0.15]) pb.box(x, top + 0.08, 0.025, 0.012, 0.17, 0.03, '#b8302f');
  return { pb, socket: [-0.15, 0.3, 0] }; // (inside the case: the mic lead goes in at its side)
}

const PREACHER = {
  building: 1175466069, // OSM: the Stevens Building, 17 N State St (between Madison and Washington)
  out: 1.5, // m off the wall
  bag: { x: 0.8, z: 0.14, rot: -0.3 }, // the suitcase, on his left and a little ahead of him
};
/**
 * The State Street preacher (17 N State), facing +z: a charcoal suit, white shirt, dark tie, a gold pin on his left
 * lapel, preaching into a handheld mic in his right fist with his sermon notes in his left hand. His suitcase stands
 * on his left (preacherCase), the mic's lead drooping to it. He rocks a little as he preaches (dance(): the lead goes
 * with him, and its end sits inside the case, so the small side-to-side shift only slides it along its own line).
 */
function preacher() {
  const pb = new PartBuilder();
  const p = person({ coat: '#3b3d46', legs: '#3b3d46', shirt: '#f2f1ec', tie: '#5e2a36', shoes: '#131317', skin: SKIN[12], hair: HAIR[0], noArm: -1, arms: 'hold' });
  const f = p.fig, k = f.k, H = f.head;
  const [hx, hy, hz] = personArm(p, f, -1, 'mic'); // his right fist, up in front of his chest
  { const y = f.T[1].y + 0.08 * k, t = torsoAt(f, y); p.box(0.13 * k, y, t.z + t.d / 2 + 0.012, 0.055 * k, 0.055 * k, 0.015, '#d9b25a'); } // the pin
  // the mic: a black handle out of his fist, its grille under his mouth
  const m0 = [hx + 0.01, hy - 0.07, hz + 0.01], m1 = [hx * 0.5, H.y0 - 0.03, hz - 0.005];
  beam(p, m0, m1, 0.038, '#16161a');
  geo(p, ICO, mat(m1[0], m1[1] + 0.03, m1[2], 0.045, 0.05, 0.045), '#5b5e68');
  // sermon notes in his left hand, held up and fanned
  const [lx, ly, lz] = f.hands[1];
  for (const [ry, rx, c] of [[0.5, -1.0, '#f6f5ef'], [0.78, -0.86, '#e6e4da']]) {
    const sx = Math.sin(ry) * Math.cos(rx), sy = -Math.sin(rx), sz = Math.cos(ry) * Math.cos(rx); // the sheet's long axis
    geo(p, new THREE.BoxGeometry(1, 1, 1), mat(lx + sx * 0.12, ly + sy * 0.12, lz + sz * 0.12, 0.21, 0.008, 0.28, ry, rx), c);
  }
  // the lead: down from the mic, in front of his legs, along the pavement and into the side of the case
  const B = PREACHER.bag, bag = preacherCase(), c = Math.cos(B.rot), s = Math.sin(B.rot), [sx, sy, sz] = bag.socket;
  const end = [B.x + sx * c + sz * s, sy, B.z - sx * s + sz * c];
  const lead = [m0, [hx - 0.03, 1.0, hz + 0.1], [0.05, 0.3, 0.42], [0.35, 0.03, 0.4], [end[0] - 0.12, 0.08, end[2] + 0.05], end];
  for (let i = 1; i < lead.length; i++) beam(p, lead[i - 1], lead[i], 0.018, '#0e0e11');
  dance(pb, p, 0, 0, 0, 0, { phase: 0.6, bounce: 0.012, sway: 0.022, freq: 0.5 });
  merge(pb, bag.pb, B.x, 0, B.z, B.rot);
  return pb;
}

/**
 * A cook in a white tee and a blue apron, standing at their feet facing +z: Sydney with her braids and
 * a bead at each end, Carmy with his short, wavy brown hair. Built on the near (lod 0) figure from
 * people.js, the most detailed pedestrian model, so the proportions match every pedestrian.
 */
function apronCook(o = {}) {
  const pb = person({
    ...o, lod: 0, style: 'tee', coat: '#f4f2ec', sleeve: 'short', hat: false,
    sex: o.braids ? 'f' : 'm', hairStyle: o.hairStyle ?? (o.braids ? 'crop' : 'short'),
  });
  const f = pb.fig, k = f.k, H = f.head, hair = o.hair ?? '#1f1815';
  const apron = o.apron ?? '#2f5f9e', tie = shade(apron, 0.78), hem = f.T[0].y, waist = f.hip + 0.1 * k, chest = f.T[1].y;
  const front = (y, lift) => { const t = torsoAt(f, y); return t.z + t.d / 2 + lift; };
  onTorso(pb, f, waist, chest - 0.02 * k, 0, 0.28 * k * f.g, apron); // bib
  frustum(pb, hem - 0.42 * k, waist, { w: 0.48 * k * f.g, d: 0.02, z: front(hem, 0.03) }, { w: 0.46 * k * f.g, d: 0.02, z: front(waist, 0.014) }, apron); // skirt, out over the trousers
  torsoBand(pb, f, waist, 0.07 * k, tie); // the strings, round the waist …
  onTorso(pb, f, waist - 0.26 * k, waist, 0, 0.1 * k, tie, { back: true }); // … tied at the back
  for (const s of [-1, 1]) onTorso(pb, f, chest - 0.02 * k, f.T[2].y, s * 0.11 * k, 0.05 * k, apron); // neck straps
  if (o.braids) { // Sydney's braids: two each side, over the shoulders and down the chest, a bead at each end
    for (const sx of [-1, 1]) for (const [out, back, drop, w] of [[0.92, 0, 0, 0.032], [1.08, 0.045, 0.06, 0.027]]) {
      const x = sx * 0.08 * out;
      const p0 = [sx * 0.065, H.brow - 0.02, -0.018 - back * 0.3];
      const p1 = [x, H.y0 + 0.01, 0.028 - back * 0.6];
      const y2 = chest + 0.05 - drop, p2 = [x * 1.05, y2, front(y2, 0.03 + back * 0.5)];
      const y3 = chest - (0.2 + drop) * k, p3 = [x, y3, front(y3, 0.035 + back * 0.5)];
      limb(pb, p0, p1, [w, w], [w, w], hair);
      limb(pb, p1, p2, [w, w], [w * 0.95, w * 0.95], hair);
      limb(pb, p2, p3, [w * 0.95, w * 0.95], [w * 0.7, w * 0.7], hair);
      geo(pb, ICO, mat(p3[0], p3[1] - 0.014, p3[2], 0.018, 0.024, 0.018), '#c9a35a');
    }
  }
  if (o.dorag) { // Sydney's red durag: the wrap over the crown, the band round the brow, and the knot and tails at the back
    const red = o.dorag, darkRed = shade(red, 0.78), cy = H.brow + 0.012, cz = -0.006;
    geo(pb, new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, 1.75), mat(0, cy, cz, 0.087, 0.1, 0.107), red);
    geo(pb, new THREE.CylinderGeometry(0.087, 0.089, 0.05, 16, 1, true), mat(0, H.brow + 0.005, cz, 1, 1, 1.23), darkRed);
    geo(pb, ICO, mat(0.01, H.brow + 0.005, -0.116, 0.03, 0.026, 0.025), darkRed); // the knot
    limb(pb, [0.01, H.brow, -0.118], [-0.015, H.y0 - 0.01, -0.135], [0.03, 0.018], [0.028, 0.014], red);
    limb(pb, [0.02, H.brow - 0.01, -0.115], [0.05, H.y0 - 0.02, -0.12], [0.028, 0.018], [0.022, 0.012], darkRed);
  }
  if (o.height) for (let i = 1; i < pb.pos.length; i += 3) pb.pos[i] *= o.height; // (a shorter figure, feet still on the ground)
  return pb;
}

/**
 * A framed picture of an Italian beef sandwich (local: centred on 0, facing +z, w × h metres): a long
 * sesame roll, wet beef and giardiniera. The shop's sign, in place of the real-world lettering.
 */
function beefSandwichSign(w = 4.6, h = 2.4, frame = '#b5342f') {
  const pb = new PartBuilder();
  const bun = '#d9a45f', crust = '#b1743a', crumb = '#f0d8a8';
  const beef = ['#6f3a22', '#83492b', '#5c2e1b'], peppers = ['#3f7a3a', '#c8323c', '#e0a12c'];
  pb.box(0, 0, 0, w + 0.26, h + 0.26, 0.16, frame); // frame
  pb.box(0, 0, 0.09, w, h, 0.06, '#f3ecda'); // cream board
  pb.box(0, 0, 0.13, w - 0.34, h - 0.34, 0.03, '#f8f1dd'); // picture field
  const hw = w * 0.35, cy = -0.04 * h;
  pb.box(0, cy - 0.3, 0.16, 2 * hw, 0.3, 0.09, crust); // bottom bun
  pb.box(0, cy - 0.44, 0.16, 2 * hw - 0.24, 0.1, 0.08, bun);
  for (let i = 0; i < 5; i++) { // ragged slabs of wet beef
    const t = i / 4;
    pb.box(-hw + 0.24 + t * (2 * hw - 0.48), cy + 0.04 + (i % 2) * 0.06, 0.16, 0.5 + (i % 3) * 0.16, 0.2, 0.1, beef[i % 3]);
  }
  for (let i = 0; i < 9; i++) { // celery, carrot and pepper from the giardiniera
    const t = i / 8;
    pb.box(-hw + 0.2 + t * (2 * hw - 0.4), cy + 0.2 + (i % 3) * 0.05, 0.17, 0.15, 0.14, 0.11, peppers[i % 3]);
  }
  pb.box(0, cy + 0.44, 0.16, 2 * hw, 0.3, 0.1, bun); // top bun
  pb.box(0, cy + 0.62, 0.16, 2 * hw - 0.5, 0.16, 0.09, bun);
  for (let i = 0; i < 6; i++) pb.box(-hw + 0.34 + (i / 5) * (2 * hw - 0.68), cy + 0.7 - (i % 2) * 0.02, 0.23, 0.09, 0.05, 0.03, crumb); // sesame seeds
  return pb;
}

// Letters for the hanging blade sign: a chunky 5×7 pixel font (B, E and F only).
const BEEF_FONT = {
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
};
/** The word BEEF in raised pixel letters on both faces (±x) of the blade sign at (bx, by, bz). */
function beefBladeLetters(pb, bx, by, bz, cell, color) {
  const word = 'BEEF', cols = word.length * 6 - 1, thick = 0.03;
  for (const s of [-1, 1]) for (let li = 0; li < word.length; li++) {
    const rows = BEEF_FONT[word[li]];
    rows.forEach((row, r) => {
      for (let c = 0; c < row.length; c++) {
        if (row[c] !== '#') continue;
        let e = c;
        while (e + 1 < row.length && row[e + 1] === '#') e++;
        const a0 = (li * 6 - cols / 2 + c) * cell, a1 = (li * 6 - cols / 2 + e + 1) * cell;
        const z = bz + s * (a0 + a1) / 2; // (reads left to right on each face after mirrorX)
        pb.box(bx + s * 0.105, by + (3 - r) * cell, z, thick, cell, a1 - a0, color);
        c = e;
      }
    });
  }
}

// The cooks in the car park (final frame: +z faces Orleans, +x runs north): just south of the white
// wing's wall, both turned south with their backs to it.
const BEEF_CREW = [{ x: -4.2, z: -4.6, face: -Math.PI / 2 }, { x: -4.2, z: -5.9, face: -Math.PI / 2 }];
/**
 * The bake's low box on the west side of Orleans, one lot north of Erie, is the footprint the beef stand
 * takes: drop that one building (and its collider ring) before the city is built, so the modelled shop
 * and its car park can stand on the site.
 */
export function clearBeefSite(map) {
  const ox = map.streets?.Orleans?.x;
  if (ox == null) return false;
  let ez = null, ed = 45;
  for (const e of map.edges) {
    if (e.minor || !/erie/i.test(e.name ?? '')) continue;
    for (const [x, z] of e.pts) { const d = Math.abs(x - ox); if (d < ed) { ed = d; ez = z; } }
  }
  if (ez == null) return false;
  const at = map.buildings.findIndex((b) => (b.H ?? 0) < 12 && inRing(ox - 16, ez - 51, b.o));
  if (at < 0) return false;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of map.buildings[at].o) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  map.buildings.splice(at, 1);
  if (map.colliders?.buildings) {
    map.colliders.buildings = map.colliders.buildings.filter((r) => {
      let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
      for (const [x, z] of r) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); }
      return !(b > x0 - 1 && a < x1 + 1 && d > z0 - 1 && c < z1 + 1);
    });
  }
  return true;
}
/**
 * Mr. Beef's: a two-storey brick sandwich stand (local +z out to the street, local +x south), with a
 * white-painted single-storey wing along its whole south wall, out in the car park, and a little
 * parking lot south of that: painted stalls, wheel stops, a blue P on a mast and a fence at the back.
 */
function beefShop() {
  const pb = new PartBuilder();
  const brick = '#8f4a37', brickDark = '#763b2c', cream = '#efe6cf', stone = '#c8bda4';
  const glass = '#2c3f52', dark = '#2b2c33', red = '#b5342f', roof = '#4a4b52', steel = '#8d929c';

  // --- the brick box ----------------------------------------------------------------------------
  pb.box(-7, 0.22, -6, 14.1, 0.44, 12.1, stone); // plinth
  pb.box(-7, 3.8, -6, 14, 7.2, 12, brick); // walls
  pb.box(-7, 7.35, -6, 14.4, 0.3, 12.4, cream); // cornice
  for (let x = -13.6; x <= -0.4; x += 0.6) pb.box(x, 7.12, 0.02, 0.24, 0.16, 0.16, cream); // dentils
  pb.box(-7, 7.42, -6, 13.6, 0.08, 11.6, roof); // deck
  for (const [x, z, w, dd] of [[-7, -0.05, 14.2, 0.3], [-7, -11.95, 14.2, 0.3], [-13.95, -6, 0.3, 12], [-0.05, -6, 0.3, 12]]) pb.box(x, 7.8, z, w, 0.6, dd, brickDark); // parapet
  for (const [x, z, w, dd] of [[-7, -0.05, 14.4, 0.42], [-7, -11.95, 14.4, 0.42], [-13.95, -6, 0.42, 12.1], [-0.05, -6, 0.42, 12.1]]) pb.box(x, 8.12, z, w, 0.1, dd, stone); // coping
  pb.box(-2.6, 8.3, -10.4, 1.0, 1.4, 1.0, brickDark); // chimney
  pb.box(-2.6, 9.02, -10.4, 1.14, 0.14, 1.14, stone);
  pb.box(-10.2, 7.8, -8.6, 1.5, 0.7, 1.1, steel); // roof units
  pb.box(-10.2, 7.6, -8.6, 1.1, 0.3, 0.8, dark);
  geo(pb, CYL8, mat(-5.0, 7.85, -9.2, 0.45, 0.7, 0.45), steel);
  geo(pb, CYL8, mat(-5.0, 8.2, -9.2, 0.55, 0.08, 0.55), dark);
  for (const x of [-13.7, -0.3]) pb.box(x, 3.6, 0.15, 0.12, 7.2, 0.12, '#5a5b61'); // downspouts

  // --- the storefront --------------------------------------------------------------------------
  pb.box(-7, 1.95, 0.04, 12.4, 3.1, 0.08, dark); // frame
  pb.box(-10.6, 1.95, 0.1, 3.2, 2.5, 0.05, glass); // left window
  pb.box(-3.9, 1.95, 0.1, 3.8, 2.5, 0.05, glass); // right window
  pb.box(-7.3, 1.9, 0.1, 2.0, 2.7, 0.05, glass); // door
  for (const x of [-8.6, -6.1, -5.9]) pb.box(x, 1.95, 0.12, 0.18, 3.1, 0.06, dark); // mullions and the door jamb
  pb.box(-7, 3.02, 0.12, 12.4, 0.12, 0.06, dark); // transom
  pb.box(-7.3, 0.48, 0.12, 2.0, 0.26, 0.06, '#5a5b61'); // kick plate
  pb.box(-6.55, 1.5, 0.15, 0.06, 0.5, 0.05, '#c9a35a'); // handle
  pb.box(-7, 0.4, 0.03, 12.2, 0.36, 0.06, brickDark); // bulkhead
  geo(pb, new THREE.BoxGeometry(1, 1, 1), mat(-7, 3.42, 0.78, 10.9, 0.12, 1.6, 0, 0.22), red); // awning
  pb.box(-7, 3.2, 1.57, 10.9, 0.3, 0.06, red); // valance
  pb.box(-7, 3.05, 1.58, 10.9, 0.06, 0.08, '#f3ecda');
  for (const x of [-11.4, -7, -2.6]) {
    beam(pb, [x, 3.5, 1.05], [x, 3.2, 1.05], 0.025, dark); // pendant cords
    pb.box(x, 3.12, 1.05, 0.14, 0.15, 0.14, '#fff1c8', LAMP.head);
  }

  // --- the windows over it, and the sandwich for a sign -----------------------------------------
  for (const x of [-11.1, -2.9]) {
    pb.box(x, 5.0, 0.05, 2.5, 1.6, 0.08, cream); // stone surround
    pb.box(x, 5.0, 0.11, 2.2, 1.32, 0.05, glass);
    pb.box(x, 5.0, 0.14, 0.07, 1.32, 0.03, cream);
    pb.box(x, 4.2, 0.14, 2.6, 0.12, 0.24, stone); // sill
  }
  merge(pb, beefSandwichSign(4.6, 2.4), -7, 5.2, 0.02); // the shop's sign: a beef sandwich

  // a projecting blade sign at the south corner, BEEF lettered on both faces
  const bx = -1.1, bz = 1.35, by = 5.9;
  beam(pb, [bx, by + 0.45, 0.04], [bx, by + 0.45, bz], 0.1, steel);
  beam(pb, [bx, by - 0.5, 0.04], [bx, by + 0.25, bz], 0.08, steel);
  pb.box(bx, by, bz, 0.14, 1.25, 2.0, red);
  pb.box(bx, by, bz, 0.18, 1.05, 1.72, '#f3ecda', LAMP.sign);
  beefBladeLetters(pb, bx, by, bz, 0.065, '#7a221e');
  pb.box(bx, by - 0.95, bz, 0.12, 0.12, 0.12, '#fff1c8', LAMP.head);

  // --- the south wall, facing the car park ------------------------------------------------------
  merge(pb, beefSandwichSign(4.2, 2.1, '#9c6a3c'), 0.06, 4.6, -6, Math.PI / 2); // a painted sandwich
  pb.box(0.05, 5.05, -10.6, 0.06, 1.3, 1.7, glass);
  pb.box(0.04, 5.05, -10.6, 0.1, 1.5, 2.0, cream);

  // --- the white-painted single-storey wing along the south wall, out in the car park -----------
  pb.box(1.5, -0.005, -6, 3.0, 0.49, 12.0, stone); // plinth, down to the lot's paving
  pb.box(1.5, 1.7, -6, 2.9, 3.4, 11.9, '#f8f5ec'); // white-painted boards, the full depth of the shop
  for (let y = 0.55; y < 3.3; y += 0.36) { // clapboard lines on the lot side and both ends
    pb.box(2.96, y, -6, 0.04, 0.04, 11.9, '#e3ded0');
    pb.box(1.5, y, 0.02, 2.9, 0.04, 0.04, '#e3ded0');
    pb.box(1.5, y, -11.98, 2.9, 0.04, 0.04, '#e3ded0');
  }
  pb.box(1.5, 3.5, -6, 3.7, 0.2, 12.7, '#fdfbf4'); // white fascia
  pb.box(1.5, 3.62, -6, 3.9, 0.16, 12.9, roof); // the little grey roof, overhanging all round
  for (const z of [-3, -6, -9]) { // the row of windows along the lot
    pb.box(2.98, 1.95, z, 0.06, 1.3, 1.7, '#d9d5c7');
    pb.box(3.0, 1.95, z, 0.04, 1.1, 1.5, glass);
    pb.box(3.02, 1.95, z, 0.03, 1.1, 0.06, '#f8f5ec');
  }
  pb.box(1.5, 1.2, 0.03, 1.0, 2.2, 0.06, '#d9d5c7'); // door out to the street
  pb.box(1.5, 2.4, 0.05, 1.1, 0.12, 0.06, '#f8f5ec');

  // --- the little car park, immediately south of the wing --------------------------------------
  const asphalt = PALETTE.asphalt, paint = PALETTE.laneWhite;
  pb.box(9, -0.11, -9.5, 12, 0.28, 19, asphalt); // the lot, down to the ground at the old kerb cut
  pb.box(5.4, -0.11, 2.0, 4.4, 0.28, 3.2, asphalt); // the kerb cut across the sidewalk
  for (let i = 0; i <= 6; i++) pb.box(11.1, 0.045, -2.8 - i * 2.7, 5.2, 0.02, 0.1, paint); // stall lines
  for (let i = 0; i < 6; i++) pb.box(12.8, 0.12, -4.15 - i * 2.7, 0.22, 0.2, 1.6, '#b9b4a8'); // wheel stops
  for (let x = 0.6; x <= 14.4; x += 2.2) pb.box(x, 0.6, -18.9, 0.08, 1.2, 0.08, dark); // back fence
  for (const y of [0.55, 1.1]) pb.box(7.5, y, -18.9, 14.0, 0.06, 0.06, dark);
  for (let z = -2.2; z >= -18.0; z -= 2.2) pb.box(14.4, 0.6, z, 0.08, 1.2, 0.08, dark); // side fence
  for (const y of [0.55, 1.1]) pb.box(14.4, y, -9.5, 0.06, 0.06, 19.0, dark);
  pb.box(4.6, 1.8, -1.2, 0.1, 3.6, 0.1, '#9aa1ad'); // the P sign on its mast
  pb.box(4.6, 3.75, -1.2, 1.3, 1.3, 0.1, '#2459c9');
  // a capital P: the stem on the left, the bowl closed on the upper half (px is flipped so it reads
  // correctly after mirrorX)
  for (const [px, py, pw, ph] of [[0.30, 0, 0.2, 1.0], [-0.10, 0.4, 0.6, 0.2], [-0.10, 0, 0.6, 0.2], [-0.30, 0.25, 0.2, 0.5]]) pb.box(4.6 + px, 3.75 + py, -1.14, pw, ph, 0.04, '#ffffff');

  // --- Sydney and Carmy, out front in their whites and blues ------------------------------------
  const cooks = [
    { skin: SKIN[10], hair: HAIR[1], braids: true, hairStyle: 'crop', dorag: '#b3262b', apron: '#2f5f9e', legs: '#33415c', shoes: '#f2f0e8' }, // Sydney
    { skin: SKIN[2], hair: HAIR[3], hairStyle: 'tousled', seed: 'carmy2', girth: 1.03, height: 0.94, apron: '#24548c', legs: '#2b2f3a', shoes: '#1f2128' }, // Carmy
  ];
  return { pb, cooks };
}

/**
 * Mirror a finished cluster across its local x = 0 (faces stay outward): the west-side frame. `k`
 * shortens the parts on the local −x side (the shop building) along the street, so the stand fits the
 * bake's lot; the car park and the wing on the +x side keep their size.
 */
function mirrorX(pb, k = 1) {
  const out = new PartBuilder();
  for (let i = 0; i < pb.pos.length; i += 9) { // one triangle: three vertices, three floats each
    for (const v of [0, 2, 1]) { // reversed order keeps the winding outward
      const j = i + v * 3;
      const x = pb.pos[j] < 0 ? pb.pos[j] * k : pb.pos[j];
      const nx = pb.nrm[j] < 0 ? pb.nrm[j] * k : pb.nrm[j];
      const ny = pb.nrm[j + 1], nz = pb.nrm[j + 2], L = Math.hypot(nx, ny, nz) || 1;
      out.pos.push(-x, pb.pos[j + 1], pb.pos[j + 2]);
      out.nrm.push(-nx / L, ny / L, nz / L);
      out.col.push(pb.col[j], pb.col[j + 1], pb.col[j + 2]);
      out.lamp.push(pb.lamp[j / 3]);
    }
  }
  return out;
}

/** A giant inflatable union rat (about 6.5 m): grey, pink snout and belly, red eyes, buck teeth. */
function inflatableRat() {
  const pb = new PartBuilder();
  const grey = '#8d8c99', dark = '#6d6c79', pink = '#ee93ad', red = '#d6283a', white = '#f6f4ee';
  pb.box(0, 0.12, 0, 3.2, 0.24, 3.0, '#2c2c34'); // ballast base
  pb.hexa([[-1.35, 0.24, -1.1], [1.35, 0.24, -1.1], [-0.95, 3.7, -0.75], [0.95, 3.7, -0.75], [-1.35, 0.24, 1.15], [1.35, 0.24, 1.15], [-0.95, 3.7, 0.7], [0.95, 3.7, 0.7]], grey); // body
  pb.box(0, 1.9, 0.98, 1.6, 2.6, 0.5, pink); // belly
  for (const s of [-1, 1]) { // arms raised in protest, pink claws
    beam(pb, [s * 1.0, 3.2, 0.3], [s * 1.75, 4.2, 0.9], 0.55, grey);
    for (const c of [-0.18, 0, 0.18]) beam(pb, [s * 1.75, 4.2, 0.9], [s * 1.9, 4.55, 1.1 + c], 0.12, pink);
    pb.box(s * 0.7, 0.45, 1.25, 0.8, 0.42, 0.9, dark); // feet
  }
  // head: a wedge narrowing to a long snout, ears, red eyes, buck teeth
  pb.hexa([[-0.95, 3.55, -0.7], [0.95, 3.55, -0.7], [-0.85, 5.2, -0.55], [0.85, 5.2, -0.55], [-0.45, 3.75, 1.75], [0.45, 3.75, 1.75], [-0.35, 4.45, 1.75], [0.35, 4.45, 1.75]], grey);
  pb.box(0, 4.08, 1.86, 0.62, 0.55, 0.3, pink); // snout tip
  for (const s of [-1, 1]) {
    pb.box(s * 0.55, 4.75, 0.75, 0.3, 0.34, 0.2, red); // angry red eyes
    pb.box(s * 0.62, 5.0, 0.7, 0.42, 0.1, 0.24, dark); // brows
    pb.box(s * 0.85, 5.55, -0.25, 0.75, 0.9, 0.22, grey); // ears
    pb.box(s * 0.85, 5.55, -0.12, 0.5, 0.62, 0.06, pink);
  }
  for (const s of [-1, 1]) pb.box(s * 0.12, 3.62, 1.72, 0.2, 0.42, 0.12, white); // buck teeth
  for (let k = 0; k < 6; k++) { // tail curling across the base
    const a0 = (k / 6) * 2.4, a1 = ((k + 1) / 6) * 2.4;
    beam(pb, [Math.sin(a0) * 1.6, 0.4, -1.2 - Math.cos(a0) * 0.9], [Math.sin(a1) * 1.6, 0.4, -1.2 - Math.cos(a1) * 0.9], 0.32 - k * 0.03, pink);
  }
  return pb;
}

/** A small wooden picket sign on a stake (blank board with a red band). */
function picketSign(pb, x, z, rot, lean = 0.12) {
  const sub = new PartBuilder();
  beam(sub, [0, 0, 0], [0, 1.45, lean], 0.07, '#a87a4c');
  sub.box(0, 1.35, lean * 0.93 + 0.04, 0.75, 0.52, 0.04, '#f4f1e8');
  sub.box(0, 1.5, lean * 0.93 + 0.065, 0.75, 0.12, 0.02, '#c8232c');
  merge(pb, sub, x, 0, z, rot);
}

/** Pipe scaffold up a wall over a green sidewalk shed. Local: x along the wall, +z out to the curb. */
export function scaffold(width, height, depth) {
  const pb = new PartBuilder();
  const steel = '#9aa0ad', plank = '#c4a06a', shed = '#3f6b4f', tarp = '#4c78a8';
  const SHED = 3.1, half = width / 2;
  // sidewalk shed: posts at the curb edge and against the wall, plywood deck and a painted parapet
  for (let x = -half; x <= half + 0.01; x += 3) for (const z of [0.25, depth]) beam(pb, [x, 0, z], [x, SHED, z], 0.16, shed);
  pb.box(0, SHED + 0.1, depth / 2 + 0.1, width + 0.4, 0.2, depth + 0.4, shed);
  pb.box(0, SHED + 0.65, depth + 0.3, width + 0.4, 0.9, 0.08, shed);
  pb.box(0, SHED + 0.21, depth / 2 + 0.1, width + 0.2, 0.02, depth + 0.2, plank);
  // pipe scaffold above the shed: standards, ledgers each lift, planked lifts, X-bracing, some tarp
  const lifts = Math.max(2, Math.floor((height - SHED) / 2.1)), top = SHED + lifts * 2.1, OUT = 1.45;
  const bays = Math.max(2, Math.round(width / 2.4)), bay = width / bays;
  for (let i = 0; i <= bays; i++) for (const z of [0.3, OUT]) beam(pb, [-half + i * bay, SHED, z], [-half + i * bay, top + 1, z], 0.08, steel);
  for (let l = 0; l <= lifts; l++) {
    const y = SHED + 0.3 + l * 2.1;
    for (const z of [0.3, OUT]) beam(pb, [-half, y, z], [half, y, z], 0.07, steel);
    if (l > 0) {
      pb.box(0, y + 0.05, (0.3 + OUT) / 2, width, 0.06, OUT - 0.25, plank);
      beam(pb, [-half, y + 1.0, OUT], [half, y + 1.0, OUT], 0.06, steel); // guard rail
    }
  }
  for (let i = 0; i < bays; i += 2) for (let l = 0; l < lifts; l++) {
    const y = SHED + 0.3 + l * 2.1;
    beam(pb, [-half + i * bay, y, OUT], [-half + (i + 1) * bay, y + 2.1, OUT], 0.05, steel);
  }
  for (let i = 1; i < bays; i += 3) pb.box(-half + (i + 0.5) * bay, top - 1.6, OUT + 0.06, bay, 3.2, 0.03, tarp);
  return pb;
}

/** A spectator / shopper in winter clothes; some wave, some are kids, a few hold little flags. */
function spectator(rng, { flag = false } = {}) {
  const pb = new PartBuilder();
  // (the draws as they always were, so the rest of the crowd falls the same: but no children now, everyone an adult
  // of ~1.70 m — people.js's crowd figure)
  const kid = rng() < 0.16, k = kid ? 0.7 : 1.05 + rng() * 0.12, coat = OUTFITS[Math.floor(rng() * OUTFITS.length)]; // eslint-disable-line no-unused-vars
  const skin = pickSkin(rng), legs = rng() < 0.6 ? '#2e3a5c' : '#24242c';
  rng(); // (the old blocks' chest width)
  const wave = rng() < 0.3, hand = [0.3, 1.88, 0.05];
  crowdFigureBody(pb, coat, { legs, up: wave });
  if (rng() < 0.35) crowdFigureHead(pb, skin, { beanie: OUTFITS[Math.floor(rng() * OUTFITS.length)] });
  else crowdFigureHead(pb, skin, { hair: HAIR[Math.floor(rng() * HAIR.length)] });
  if (flag && wave) { // a little stars-and-stripes on a stick
    beam(pb, [hand[0], hand[1] - 0.05, hand[2]], [hand[0], hand[1] + 0.5, hand[2]], 0.03, '#d9d4c8');
    pb.box(hand[0] + 0.2, hand[1] + 0.38, hand[2], 0.36, 0.22, 0.02, '#c8323c');
    pb.box(hand[0] + 0.11, hand[1] + 0.44, hand[2] + 0.01, 0.16, 0.1, 0.02, '#2a3f8f');
  }
  return pb;
}

/** A marching-band musician: maroon and white uniform, white shako and plume, with an instrument. */
function bandMember(kind, rng) {
  // (a trumpeter's hands go to the horn: the right on the valves, the left round the pipe in front of them)
  const ty = 1.613 - 0.062, tilt = 0.12, tp = (z) => [0, ty + (z - 0.1) * Math.tan(tilt), z]; // (the horn rises a little from the lips)
  const arms = kind === 'brass' ? { '-1': { to: [-0.012, tp(0.22)[1] - 0.06, 0.2] }, 1: { to: [0.02, tp(0.31)[1] - 0.055, 0.29] } } : kind === 'sousa' ? 'down' : 'carry';
  const pb = person({ coat: '#7a1f2b', legs: '#7a1f2b', shoes: '#f4f2ec', skin: pickSkin(rng), hair: HAIR[Math.floor(rng() * HAIR.length)], arms, hairStyle: 'crop', hat: false });
  const f = pb.fig, k = f.k, H = f.head, hs = H.w / 0.2;
  onTorso(pb, f, f.hip + 0.05 * k, f.T[2].y - 0.02 * k, 0, 0.24 * k, '#f4f2ec'); // white front panel
  for (const s of [-1, 1]) frustum(pb, 0.1 * k, f.hip, { x: s * (f.feet + 0.08 * k), w: 0.012, d: 0.06 * k }, { x: s * 0.215 * k, w: 0.012, d: 0.07 * k }, '#f4f2ec'); // trouser stripes
  frustum(pb, H.brow - 0.01, H.brow + 0.26 * k, { w: 0.22 * hs, d: 0.25 * hs }, { w: 0.24 * hs, d: 0.27 * hs }, '#f4f2ec'); // shako
  pb.box(0, H.brow + 0.38 * k, 0, 0.08, 0.3, 0.08, '#ffffff'); // plume
  const mouth = H.y0 + 0.04 * hs;
  if (kind === 'sousa') { // white fibreglass sousaphone: bell over the shoulder, tubing round the body
    geo(pb, new THREE.CylinderGeometry(0.62, 0.14, 0.9, 10, 1, true), mat(-0.18, 2.35, 0.25, 1, 1, 1, 0, Math.PI / 2 - 0.35), '#f4f2ec');
    geo(pb, RING, mat(0, 1.35, 0, 0.42, 0.42, 0.42, 0, 1.2), '#f4f2ec');
  } else if (kind === 'brass') { // a trumpet: mouthpiece, lead pipe, the valve block and its loop under, the flared bell
    const gold = '#d4a73a', dark = '#a07a24', at = (z, dy = 0) => { const q = tp(z); return [q[0], q[1] + dy, q[2]]; };
    beam(pb, at(H.face + 0.004), at(0.44), 0.016, gold);
    beam(pb, at(0.16, -0.045), at(0.42, -0.045), 0.014, gold); // the tuning loop under
    beam(pb, at(0.16, -0.045), at(0.18, 0), 0.014, gold);
    pb.box(0, at(0.27, -0.02)[1], at(0.27)[2], 0.034, 0.07, 0.085, dark); // valve casings
    for (const z of [0.245, 0.27, 0.295]) pb.box(0, at(z, 0.025)[1], at(z)[2], 0.012, 0.02, 0.012, '#f2efe6'); // valve buttons
    geo(pb, new THREE.CylinderGeometry(0.068, 0.016, 0.17, 12, 1, true), mat(...at(0.525), 1, 1, 1, 0, Math.PI / 2 - tilt), gold); // the bell
    geo(pb, new THREE.CylinderGeometry(0.068, 0.016, 0.17, 12, 1, true), mat(...at(0.525), -0.94, 0.99, 0.94, 0, Math.PI / 2 - tilt), dark); // its inside
  } else if (kind === 'drum') {
    geo(pb, CYL8, mat(0, 1.05, 0.32, 0.3, 0.26, 0.3), '#f4f2ec');
    geo(pb, CYL8, mat(0, 1.19, 0.32, 0.31, 0.03, 0.31), '#c8323c');
  }
  return pb;
}

/** Steel "bike rack" crowd barrier panel from a to b (local, on the ground). */
function bikeRack(pb, ax, az, bx, bz, y = 0) {
  const steel = '#a9afba';
  beam(pb, [ax, y + 1.05, az], [bx, y + 1.05, bz], 0.05, steel);
  beam(pb, [ax, y + 0.2, az], [bx, y + 0.2, bz], 0.05, steel);
  for (let i = 0; i <= 6; i++) {
    const t = i / 6, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    beam(pb, [x, y + 0.2, z], [x, y + 1.05, z], i % 6 ? 0.025 : 0.05, steel);
  }
  const L = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / L, nz = (bx - ax) / L;
  for (const t of [0.05, 0.95]) {
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    beam(pb, [x - nx * 0.3, y + 0.02, z - nz * 0.3], [x + nx * 0.3, y + 0.02, z + nz * 0.3], 0.05, steel); // feet
    beam(pb, [x, y + 0.02, z], [x, y + 0.2, z], 0.05, steel);
  }
}

/** A wooden police sawhorse (white board with a blue band) across x at (x, z). */
function sawhorse(pb, x, z, w = 2.2) {
  for (const s of [-1, 1]) for (const t of [-1, 1]) beam(pb, [x + s * (w / 2 - 0.15), 0, z + t * 0.32], [x + s * (w / 2 - 0.15), 1.0, z], 0.07, '#b88a5c');
  pb.box(x, 0.92, z, w, 0.26, 0.05, '#f4f4f0');
  pb.box(x, 0.92, z + 0.03, w, 0.1, 0.02, '#2c55c4');
  pb.box(x, 0.42, z, w - 0.2, 0.14, 0.04, '#f4f4f0');
}

/** A Von Steuben-style float: navy skirt with silver fringe, evergreens, flags, dancers, a performer on top. */
function streetFloat(rng) {
  const pb = new PartBuilder();
  const L = 12.5, W = 4.2, H = 1.35, navy = '#1e2c5e';
  pb.box(0, H / 2 + 0.1, 0, W, H - 0.2, L, navy);
  pb.box(0, H, 0, W + 0.1, 0.12, L + 0.1, '#f4f2ec'); // top trim
  for (let i = 0; i < 40; i++) for (const s of [-1, 1]) pb.box(s * (W / 2 + 0.04), 0.32, -L / 2 + (i + 0.5) * (L / 40), 0.03, 0.42, L / 40 - 0.04, i % 2 ? '#e3e6ee' : '#b9bfcc'); // fringe
  for (let i = 0; i < 12; i++) for (const s of [-1, 1]) pb.box(-W / 2 + (i + 0.5) * (W / 12), 0.32, s * (L / 2 + 0.04), W / 12 - 0.03, 0.42, 0.03, i % 2 ? '#e3e6ee' : '#b9bfcc');
  for (let z = -L / 2 + 0.8; z <= L / 2 - 0.7; z += 1.55) for (const s of [-1, 1]) { // evergreens along both edges
    beam(pb, [s * 1.7, H, z], [s * 1.7, H + 0.35, z], 0.12, '#5b3b28');
    geo(pb, CONE8, mat(s * 1.7, H + 1.15, z, 0.55, 1.6, 0.55), '#2f6b3c');
  }
  pb.box(0, H + 0.3, -0.8, W - 1.4, 0.6, 7.5, navy); // stage tiers
  pb.box(0, H + 0.61, -0.8, W - 1.3, 0.04, 7.6, '#f4f2ec');
  pb.box(0, H + 0.9, -3.2, 2.2, 0.6, 2.4, navy);
  for (const [x, z] of [[-1.9, 6.0], [1.9, 6.0], [-1.9, -6.0], [1.9, -6.0]]) { // US flags on the corners
    beam(pb, [x, H, z], [x, H + 3.4, z], 0.07, '#d9d9df');
    for (let r = 0; r < 5; r++) pb.box(x + (x > 0 ? 0.65 : -0.65), H + 3.0 - r * 0.15, z, 1.2, 0.15, 0.03, r % 2 ? '#f4f4f0' : '#c8323c');
    pb.box(x + (x > 0 ? 0.33 : -0.33), H + 2.86, z + 0.01, 0.55, 0.45, 0.04, '#2a3f8f');
  }
  // dancers in dirndls and lederhosen on the lower tier
  const top = H + 0.63;
  [[-0.9, 1.5, 'd'], [0.9, 1.5, 'd'], [-0.9, -0.5, 'l'], [0.9, -0.5, 'd'], [0, 0.6, 'l'], [-0.4, 2.6, 'd']].forEach(([x, z, kind]) => {
    const skin = pickSkin(rng), hair = HAIR[Math.floor(rng() * HAIR.length)];
    const p = kind === 'd'
      ? person({ coat: rng() < 0.5 ? '#c8323c' : '#2f7a4a', legs: skin, shirt: '#f8f6f0', hair, skin })
      : person({ coat: '#f8f6f0', legs: '#6b4a32', hair, cap: '#2f5d3a', skin });
    if (kind === 'd') p.box(0, 0.78, 0, 0.66, 0.5, 0.42, rng() < 0.5 ? '#c8323c' : '#2f7a4a'); // full skirt
    else for (const s of [-1, 1]) onTorso(p, p.fig, p.fig.hip, p.fig.T[2].y, s * 0.13, 0.055, '#4a3020'); // braces
    dance(pb, p, x, top, z, rng() * 1.2 - 0.6, { phase: rng() * 6.28, bounce: 0.26, sway: 0.17, freq: 1.05 });
  });
  // the performer up top: jeans and a jumper, arms up to the crowd
  const lead = person({ coat: '#5a5f6e', legs: '#3d5a8c', shirt: '#f4f4f0', hair: HAIR[Math.floor(rng() * HAIR.length)], skin: pickSkin(rng), up: -1 }); // left arm raised
  dance(pb, lead, 0, H + 1.2, -3.2, 0, { bounce: 0.22, sway: 0.2, freq: 1.05 });
  for (const [x, z, c] of [[-1.4, 4.4, '#f08ab0'], [1.5, 3.8, '#ffd23f'], [1.3, -5.0, '#f08ab0']]) { // balloons
    beam(pb, [x, H, z], [x, H + 2.4, z], 0.02, '#e8e8e8');
    geo(pb, ICO, mat(x, H + 2.75, z, 0.38, 0.46, 0.38), c);
  }
  return pb;
}

/**
 * The whole parade on a closed street block (local: +z along the street, x across; road at y = 0).
 * Returns the fixed part — sawhorses, barriers and the cheering crowd — and the marching column (band,
 * float, flag bearers) on its own, so the column can march south while the crowd stays put.
 */
function streetParade(L, w, onWalk, rng, floatAt = null) {
  const fans = []; // the spectators' spots (block-local), for their crowd
  const pb = new PartBuilder();
  // police sawhorses across both ends of the block
  for (const z of [-L / 2, L / 2]) for (let x = -w / 2 + 1.1; x <= w / 2 - 1.0; x += 2.4) sawhorse(pb, x, z);
  // crowd barriers along both curbs, spectators packed behind them on the sidewalks
  for (const s of [-1, 1]) {
    const bx = s * (w / 2 + 0.55);
    for (let z = -L / 2; z < L / 2 - 0.5; z += 2.4) bikeRack(pb, bx, z + 0.05, bx, Math.min(L / 2, z + 2.35), SLAB_H);
    for (const [off, gap] of [[1.2, 0.8], [1.95, 0.95], [2.7, 1.2]]) {
      for (let z = -L / 2 + 0.5; z < L / 2 - 0.5; z += gap * (0.8 + rng() * 0.45)) {
        const x = s * (w / 2 + off) + (rng() - 0.5) * 0.25;
        if (!onWalk(x, z)) continue;
        rng(); rng(); rng(); rng(); // (the old figures' beat: drawn still, so the column after falls as it always did)
        const flag = rng() < 0.2;
        spectator(rng, { flag });
        fans.push({ x, z, rot: s > 0 ? -Math.PI / 2 + (rng() - 0.5) * 0.6 : Math.PI / 2 + (rng() - 0.5) * 0.6 }); // (crowd.js: watching, waving)
      }
    }
  }
  // in the street: the marching band leads, the float follows, flag bearers bring up the rear — a
  // column of its own, so it can march slowly south through the blockade
  const column = new PartBuilder();
  const kinds = ['sousa', 'sousa', 'brass', 'brass', 'brass', 'drum'];
  // line the float up with `floatAt` (local z) when given, keeping band and flags inside the barriers
  const lead = kinds.length * 1.9 + 8.5; // band front → float centre
  const front = floatAt == null ? L / 2 - 9 : Math.max(-L / 2 + lead + 11, Math.min(L / 2 - 4, floatAt + lead));
  kinds.forEach((kind, r) => {
    for (let c = 0; c < 5; c++) dance(column, bandMember(kind, rng), (c - 2) * 1.55 + (rng() - 0.5) * 0.15, 0, front - r * 1.9, (rng() - 0.5) * 0.25, { bounce: 0.2, sway: 0.03, freq: 1 }); // high-stepping in time
  });
  const fz = front - kinds.length * 1.9 - 8.5;
  merge(column, streetFloat(rng), 0, 0, fz, 0);
  for (let c = 0; c < 4; c++) {
    const fb = person({ coat: '#2a3f8f', legs: '#f4f2ec', shirt: '#f4f2ec', skin: pickSkin(rng), hair: HAIR[Math.floor(rng() * HAIR.length)], arms: 'carry' });
    const [px, , pz] = fb.fig.hands[1]; // the pole in the hand
    beam(fb, [px, 0.9, pz], [px, 3.6, pz], 0.06, '#d9d9df');
    for (let r = 0; r < 5; r++) fb.box(px + 0.7, 3.4 - r * 0.16, pz, 1.35, 0.16, 0.03, r % 2 ? '#f4f4f0' : '#c8323c');
    fb.box(px + 0.33, 3.25, pz + 0.01, 0.6, 0.48, 0.04, '#2a3f8f');
    dance(column, fb, (c - 1.5) * 1.8, 0, fz - 9.5, 0, { phase: Math.PI / 2, bounce: 0.16, sway: 0.05, freq: 1 });
  }
  return { still: pb, column, front, fans };
}

/** Christkindlmarket stalls: 'hut' = timber with a red-and-white striped roof, 'tent' = white chalet tent. */
export function stall(style, rng, { wreath = true } = {}) {
  const pb = new PartBuilder();
  const W = 4.4, D = 3.0, EAVE = 2.7, RIDGE = 3.9;
  const wall = style === 'hut' ? '#a8754a' : '#f2efe6';
  pb.box(0, 0.08, 0, W, 0.16, D, '#6e4b33');
  pb.box(0, EAVE / 2, 0, W, EAVE, D, wall);
  pb.box(0, 1.6, D / 2 + 0.01, W - 0.8, 1.15, 0.02, '#f2c98a', LAMP.sign); // lit serving hatch
  pb.box(0, 1.0, D / 2 + 0.25, W, 0.1, 0.5, '#8a5d3b'); // counter
  // gable roof: striped red / white strips for huts, plain white for tents
  const strips = style === 'hut' ? 8 : 1;
  for (let i = 0; i < strips; i++) {
    const x0 = -W / 2 - 0.2 + (i * (W + 0.4)) / strips, x1 = -W / 2 - 0.2 + ((i + 1) * (W + 0.4)) / strips;
    const c = style === 'hut' ? (i % 2 ? '#f4f2ec' : '#c8323c') : '#f7f5ef';
    const eave = (z) => [[x0, EAVE, z], [x1, EAVE, z], [x0, EAVE + 0.12, z], [x1, EAVE + 0.12, z]];
    const ridge = [[x0, RIDGE, 0], [x1, RIDGE, 0], [x0, RIDGE + 0.12, 0], [x1, RIDGE + 0.12, 0]];
    pb.hexa([...eave(-D / 2 - 0.35), ...ridge], c);
    pb.hexa([...ridge, ...eave(D / 2 + 0.35)], c);
  }
  // gable ends + a wreath over the hatch, string lights on the front eave
  for (const s of [-1, 1]) pb.hexa([[s * W / 2, EAVE, -D / 2], [s * W / 2 + 0.02 * s, EAVE, -D / 2], [s * W / 2, RIDGE, 0], [s * W / 2 + 0.02 * s, RIDGE, 0], [s * W / 2, EAVE, D / 2], [s * W / 2 + 0.02 * s, EAVE, D / 2], [s * W / 2, RIDGE, 0], [s * W / 2 + 0.02 * s, RIDGE, 0]].map((p, i, a) => (s > 0 ? p : a[i ^ 1])), wall);
  if (wreath) {
    geo(pb, RING, mat(0, 3.15, D / 2 + 0.12, 0.42, 0.42, 0.42), '#2f6b3c');
    pb.box(0, 2.82, D / 2 + 0.2, 0.22, 0.16, 0.06, '#c8323c');
  }
  let k = 0;
  for (let x = -W / 2; x <= W / 2 + 0.01; x += 0.36, k++) pb.box(x, EAVE - 0.06, D / 2 + 0.38, 0.13, 0.13, 0.13, k % 3 ? '#fff4d6' : '#ffc24a', k % 3 ? LAMP.head : LAMP.sign);
  if (rng() < 0.5) pb.box(-W / 2 + 0.6, 1.2, D / 2 + 0.55, 0.5, 0.4, 0.4, '#c8323c'); // goods on the counter
  return pb;
}

/** A bare plaza tree wrapped in white fairy lights. */
function lightTree(rng) {
  const pb = new PartBuilder();
  beam(pb, [0, 0, 0], [0, 3.2, 0], 0.3, '#4a3426');
  const tips = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rng() * 0.5, h = 2.4 + rng() * 0.9;
    const tip = [Math.cos(a) * (1.6 + rng() * 0.8), h + 2.2 + rng() * 1.2, Math.sin(a) * (1.6 + rng() * 0.8)];
    beam(pb, [0, h, 0], tip, 0.14, '#4a3426');
    tips.push([[0, h, 0], tip]);
  }
  for (const [a, b] of tips) for (let t = 0.15; t <= 1.0; t += 0.14) {
    pb.box(a[0] + (b[0] - a[0]) * t + (rng() - 0.5) * 0.2, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t + (rng() - 0.5) * 0.2, 0.12, 0.12, 0.12, '#fff6dc', LAMP.head);
  }
  for (let y = 0.6; y < 3.2; y += 0.28) pb.box(Math.cos(y * 3) * 0.17, y, Math.sin(y * 3) * 0.17, 0.11, 0.11, 0.11, '#fff6dc', LAMP.head); // wrapped trunk
  return pb;
}

/** A decorated tree with glowing baubles and a star; `s` scales it, `ornaments` counts the lights. */
function tree(s = 1, ornaments = 34) {
  const pb = new PartBuilder();
  pb.box(0, 0.4 * s, 0, 1.6 * s, 0.8 * s, 1.6 * s, '#b3312c');
  beam(pb, [0, 0.8 * s, 0], [0, 1.6 * s, 0], 0.4 * s, '#5b3b28');
  const tiers = [[1.6, 3.6, 2.9], [3.6, 3.2, 2.3], [5.4, 2.9, 1.7], [7.1, 2.4, 1.1]];
  for (const [y, h, r] of tiers) geo(pb, CONE8, mat(0, (y + h / 2) * s, 0, r * s, h * s, r * s), '#2f6b3c');
  const rng = mulberry32(7);
  for (let k = 0; k < ornaments; k++) {
    const yk = 1.9 + rng() * 6.2, y = yk * s, r = Math.max(0.3, 2.8 * (1 - (yk - 1.6) / 8.2)) * s, a = rng() * Math.PI * 2;
    const kind = k % 3;
    pb.box(Math.cos(a) * r, y, Math.sin(a) * r, 0.24 * s, 0.24 * s, 0.24 * s, ['#fff1c8', '#ff4a4a', '#ffc24a'][kind], [LAMP.head, LAMP.tail, LAMP.sign][kind]);
  }
  geo(pb, ICO, mat(0, 9.7 * s, 0, 0.45 * s, 0.45 * s, 0.2 * s), '#ffd24a', LAMP.sign); // star
  return pb;
}

// --- placement helpers ---------------------------------------------------------------------------------
function makeFree(ctx) {
  const { surface, world } = ctx;
  return (x, z, r = 0.5) => surface.heightAt(x, z) >= SLAB_H - 0.01 && !world.hits(x, z, r) && !ctx.insideBuilding(x, z, 0.2);
}
/** Is the rotated rectangle (half sizes hx along local x, hz along local z) all on free sidewalk / plaza? */
function rectFree(free, x, z, rot, hx, hz, step = 1.1) {
  const c = Math.cos(rot), s = Math.sin(rot);
  for (let a = -hx; a <= hx + 1e-6; a += Math.max(0.5, Math.min(step, hx))) for (let b = -hz; b <= hz + 1e-6; b += Math.max(0.5, Math.min(step, hz))) {
    if (!free(x + a * c + b * s, z - a * s + b * c, 0.35)) return false;
  }
  return true;
}
function rectRing(x, z, rot, hx, hz) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]);
}
/** A closed ring cut by a line: only the part where side(x, z) ≥ 0 kept (Sutherland–Hodgman), its order kept. */
function clipRing(ring, side) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], sa = side(a[0], a[1]), sb = side(b[0], b[1]);
    if (sa >= 0) out.push(a);
    if ((sa >= 0) !== (sb >= 0)) { const t = sa / (sa - sb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}
/** Inset a closed ring by d metres (inwards): every offset vertex is the miter join of its two offset edges. */
function insetRing(ring, d) {
  const edges = [];
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-6) continue;
    let nx = -(bz - az) / L, nz = (bx - ax) / L;
    if (!inRing((ax + bx) / 2 + nx * 0.5, (az + bz) / 2 + nz * 0.5, ring)) { nx = -nx; nz = -nz; } // inwards
    edges.push({ px: ax + nx * d, pz: az + nz * d, dx: bx - ax, dz: bz - az });
  }
  const out = [];
  if (edges.length < 3) return out;
  for (let i = 0; i < edges.length; i++) {
    const a = edges[(i + edges.length - 1) % edges.length], b = edges[i];
    const den = a.dx * b.dz - a.dz * b.dx;
    if (Math.abs(den) < 1e-6) { out.push([b.px, b.pz]); continue; }
    const t = ((b.px - a.px) * b.dz - (b.pz - a.pz) * b.dx) / den;
    out.push([a.px + a.dx * t, a.pz + a.dz * t]);
  }
  return out;
}

// --- the Orleans St bridge: a rare coach over a tour boat -----------------------------------------------
// Once every several minutes, and only when an architecture tour boat is about to slide under the Orleans
// Street bridge, a plain enclosed tour coach drives in along the street from the south, crosses the span
// and drives on north — a normal vehicle, appearing and leaving out of shot. As the coach crosses the
// middle, a comically large brown splat lets go of the underside and lands on the boat below: it is painted
// onto the boat (a decal projected onto its mesh, riding with it) and fades away a few seconds later. The
// coach is one merged mesh and the stain one more draw call while it lasts, with no colliders, no traffic
// entry and no player physics.
const ORLEANS = /orleans/i;
const COACH_SPEED = [8, 12]; // m/s along the street: each run picks its pace to meet the boat under the span
const COACH_GAP = [420, 1080]; // s between crossings (7–18 minutes): rare
const COACH_RUN = 140; // m of street it drives either side of the bridge, in and out of sight
const COACH_LANE = 2.0; // m right of the centreline: the kerb lane, like the traffic
const _run = { x: 0, z: 0, dx: 0, dz: 1 }, _ahead = { x: 0, z: 0, hx: 0, hz: 1 };

/**
 * The street out from a junction, kept to the straightest continuation (`dir`) for about `reach` m:
 * points [[x, z]…] from the node outwards. Orleans runs on as Franklin at Upper Wacker, so the coach
 * follows the same line of street rather than stopping at the bridge.
 */
function streetRun(map, nodeId, prevEdge, dir, reach) {
  const pts = [];
  let n = map.nodes[nodeId], edge = prevEdge, dx = dir[0], dz = dir[1], total = 0;
  if (!n) return pts;
  pts.push([n.x, n.z]);
  for (let k = 0; k < 60 && total < reach; k++) {
    let best = null;
    for (const a of map.adjacency[n.id] ?? []) {
      if (a.edge === edge || a.edge.minor || a.edge.closed) continue;
      const p = a.atStart ? a.edge.pts : a.edge.pts.slice().reverse(); // from this junction outwards
      const [x, z] = p[1] ?? p[0], L = Math.hypot(x - n.x, z - n.z) || 1;
      const dot = ((x - n.x) * dx + (z - n.z) * dz) / L;
      if (dot < 0.7 || (best && dot <= best.dot)) continue; // a crossing street, not the way on
      best = { a, p, dot };
    }
    if (!best) break;
    for (let i = 1; i < best.p.length; i++) {
      const [x, z] = best.p[i], last = pts[pts.length - 1];
      total += Math.hypot(x - last[0], z - last[1]);
      pts.push([x, z]);
    }
    const q = best.p, [x0, z0] = q[q.length - 2] ?? q[0], [x1, z1] = q[q.length - 1];
    const L = Math.hypot(x1 - x0, z1 - z0) || 1;
    dx = (x1 - x0) / L; dz = (z1 - z0) / L;
    edge = best.a.edge; n = map.nodes[best.a.other];
    if (!n) break;
  }
  return pts;
}

/**
 * A plain enclosed tour coach (local +z forward): deep green body, cream roof, gold coach stripe and a
 * dark window band. No lettering and no white/blue CTA livery, so it never reads as a city bus.
 */
function tourCoach() {
  const pb = new PartBuilder();
  addTourCoach(pb, LAMP, { doorSide: 1, wheels: true });
  return pb;
}

let splatTex = null;
/**
 * The brown splat painted onto the boat: a lumpy cartoon cowpat with a dark rim, a glossy highlight, and
 * streaks flung out to droplets, on a clear background (null where there is no canvas, e.g. headless).
 */
function splatTexture() {
  if (splatTex !== null) return splatTex || null;
  try {
    const S = 256, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d'), rng = mulberry32(4417), C = S / 2;
    const blob = (x, y, r, wob, color) => { // a wobbly disc
      const ph = [rng() * 6.3, rng() * 6.3, rng() * 6.3];
      g.beginPath();
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const k = 1 + wob * (0.5 * Math.sin(3 * a + ph[0]) + 0.3 * Math.sin(5 * a + ph[1]) + 0.2 * Math.sin(8 * a + ph[2]));
        g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r * k, y + Math.sin(a) * r * k);
      }
      g.fillStyle = color;
      g.fill();
    };
    const streaks = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rng() * 0.5, r = 62 + rng() * 34; // (all inside the canvas)
      streaks.push({ a, r, w: 7 + rng() * 6, d: 5 + rng() * 7 });
    }
    for (const [pad, color] of [[4, '#24140a'], [0, '#4f2e15']]) { // dark rim first, then the body over it
      for (const k of streaks) {
        g.beginPath(); // a tapering streak out to its droplet
        g.moveTo(C + Math.cos(k.a - 0.16) * 40, C + Math.sin(k.a - 0.16) * 40);
        g.lineTo(C + Math.cos(k.a) * k.r + Math.cos(k.a + Math.PI / 2) * (k.w / 3 + pad), C + Math.sin(k.a) * k.r + Math.sin(k.a + Math.PI / 2) * (k.w / 3 + pad));
        g.lineTo(C + Math.cos(k.a) * k.r - Math.cos(k.a + Math.PI / 2) * (k.w / 3 + pad), C + Math.sin(k.a) * k.r - Math.sin(k.a + Math.PI / 2) * (k.w / 3 + pad));
        g.lineTo(C + Math.cos(k.a + 0.16) * 40, C + Math.sin(k.a + 0.16) * 40);
        g.fillStyle = color;
        g.fill();
        blob(C + Math.cos(k.a) * k.r, C + Math.sin(k.a) * k.r, k.w * 0.9 + pad, 0.15, color);
        blob(C + Math.cos(k.a) * (k.r + k.d + 6), C + Math.sin(k.a) * (k.r + k.d + 6), k.w * 0.4 + pad, 0.1, color); // a flung drop past it
      }
      blob(C, C, 62 + pad, 0.22, color); // the main pat
    }
    blob(C - 10, C - 8, 38, 0.25, '#62391b'); // a lumpier crown
    blob(C + 18, C + 14, 20, 0.3, '#3c2210');
    blob(C - 22, C - 24, 11, 0.2, '#9a6a3c'); // the glossy shine
    blob(C - 30, C - 12, 5, 0.1, '#c49a68');
    splatTex = new THREE.CanvasTexture(c);
    splatTex.colorSpace = THREE.SRGBColorSpace;
    splatTex.wrapS = splatTex.wrapT = THREE.ClampToEdgeWrapping;
    return splatTex;
  } catch {
    splatTex = false;
    return null;
  }
}

const SPLAT = 8.5; // m across, streaks and all: comically large, over the boat's sides
const _local = new THREE.Vector3(), _at = new THREE.Vector3(), _spin = new THREE.Euler(), _box = new THREE.Vector3();
const IDENTITY = new THREE.Matrix4();

/**
 * The stain's geometry, in the boat's own frame: the splat projected straight down onto the boat at (0, z)
 * on its keel, so it wraps over whatever is there (canopy, deck, heads, rails) and runs down their sides.
 * Only faces near the top are painted: nothing more than 1.3 m below where it lands, and no undersides.
 */
function stainGeometry(body, z, spin) {
  const pos = body.getAttribute('position'), nor = body.getAttribute('normal'), idx = body.index;
  const n = idx ? idx.count : pos.count, at = (i) => (idx ? idx.getX(i) : i);
  const reach = SPLAT * 0.72; // (the projector turns about its axis)
  const keep = [], keepN = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e = new THREE.Vector3(), f = new THREE.Vector3();
  let top = -Infinity;
  for (let i = 0; i + 2 < n; i += 3) {
    a.fromBufferAttribute(pos, at(i)); b.fromBufferAttribute(pos, at(i + 1)); c.fromBufferAttribute(pos, at(i + 2));
    if (Math.min(a.x, b.x, c.x) > reach || Math.max(a.x, b.x, c.x) < -reach) continue;
    if (Math.min(a.z, b.z, c.z) > z + reach || Math.max(a.z, b.z, c.z) < z - reach) continue;
    e.subVectors(b, a).cross(f.subVectors(c, a)).normalize(); // (the face normal, for meshes without one)
    const ny = nor ? (nor.getY(at(i)) + nor.getY(at(i + 1)) + nor.getY(at(i + 2))) / 3 : e.y;
    if (ny < -0.3) continue; // an underside: the splat comes from above
    keep.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    for (const v of [i, i + 1, i + 2]) {
      if (nor) keepN.push(nor.getX(at(v)), nor.getY(at(v)), nor.getZ(at(v)));
      else keepN.push(e.x, e.y, e.z);
    }
    if (ny > 0.5) { // the top it lands on: the highest upward face over the keel at z
      const d = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((0 - a.x) * (c.z - a.z) - (c.x - a.x) * (z - a.z)) / d, w = ((b.x - a.x) * (z - a.z) - (0 - a.x) * (b.z - a.z)) / d;
      if (u >= 0 && w >= 0 && u + w <= 1) top = Math.max(top, a.y + u * (b.y - a.y) + w * (c.y - a.y));
    }
  }
  if (!keep.length || top === -Infinity) return null;
  const src = new THREE.BufferGeometry();
  src.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
  src.setAttribute('normal', new THREE.Float32BufferAttribute(keepN, 3));
  // the projector: looking down (its z is the boat's up), from 2 m over the top it lands on to 1.3 m below it
  const out = new DecalGeometry({ geometry: src, matrixWorld: IDENTITY }, _at.set(0, top + 0.35, z), _spin.set(-Math.PI / 2, 0, spin), _box.set(SPLAT, SPLAT, 3.3));
  src.dispose();
  return out.getAttribute('position').count ? out : (out.dispose(), null);
}

class OrleansBusEgg {
  constructor(ctx, rng = Math.random) {
    this.ctx = ctx;
    this.rng = rng;
    this.group = new THREE.Group();
    this.group.name = 'egg-orleans-bus';
    this.bus = assembleVehicle(tourCoach().build());
    this.bus.name = 'egg-tour-coach';
    this.bus.visible = false;
    this.group.add(this.bus);
    this.stain = null; // the brown splat painted onto the boat (made on the first drop)
    this.boats = null; // main.js hands over the Boats fleet
    this.bridge = null;
    this.state = 'idle';
    this.cool = 0;
    this.stainAge = -1;
  }

  /** Find the Orleans Street crossing; with none on the map the event stays off. */
  place() {
    const br = this.ctx.map.bridges?.find((b) => ORLEANS.test(b.name ?? ''));
    if (!br || br.pts.length < 2) return false;
    const [x0, z0] = br.pts[0], [x1, z1] = br.pts[br.pts.length - 1];
    const L = Math.hypot(x1 - x0, z1 - z0) || 1;
    this.x = (x0 + x1) / 2;
    this.z = (z0 + z1) / 2;
    this.dx = (x1 - x0) / L; // the bridge's own direction: the coach drives on along the street
    this.dz = (z1 - z0) / L;
    this.half = L / 2;
    this.rot = Math.atan2(this.dx, this.dz);
    this.path = this.makeRun(br);
    if (!this.path) return false;
    this.midS = this.spanS; // how far the coach drives from its start to the middle of the span
    const force = params.get('eggs');
    this.cool = force === 'all' || force?.split(',').includes('orleans') ? 4 : 50 + this.rng() * 160;
    this.bridge = br;
    this.bus.rotation.y = this.rot;
    this.path.sample(0, _run);
    this.bus.position.set(_run.x, 0.02, _run.z);
    return { x: Math.round(this.x), z: Math.round(this.z), span: Math.round(L), run: Math.round(this.path.length) };
  }

  /** The coach's run: the same street each way from the bridge, so it drives in and out like traffic. */
  makeRun(br) {
    const { map } = this.ctx, e = map.edges?.[br.edge];
    if (!e || e.pts.length < 2) return null;
    const [ax, az] = e.pts[0], [bx, bz] = e.pts[e.pts.length - 1];
    const L = Math.hypot(bx - ax, bz - az) || 1;
    const north = streetRun(map, e.a, e, [(ax - bx) / L, (az - bz) / L], COACH_RUN).reverse(); // its start → the span
    const south = streetRun(map, e.b, e, [(bx - ax) / L, (bz - az) / L], COACH_RUN); // the span → the far end
    let head = 0; // the drive from the start to the span's south end (node a)
    for (let i = 1; i < north.length; i++) head += Math.hypot(north[i][0] - north[i - 1][0], north[i][1] - north[i - 1][1]);
    this.spanS = head + L / 2;
    const pts = [];
    for (const [x, z] of [...north, ...e.pts.slice(1), ...south.slice(1)]) {
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(x - last[0], z - last[1]) > 0.3) pts.push([x, z]);
    }
    return pts.length > 3 ? new Polyline(pts.flat()) : null;
  }

  /** Every frame: wait for a rare slot, then time the run so the coach crosses over the boat. */
  update(dt, player) {
    if (!this.bridge) return;
    this.stainStep(dt);
    if (this.state === 'run') this.run(dt);
    else if ((this.cool -= dt) <= 0) this.start(player);
  }

  /** A slot opens only while a tour boat is about to pass below and the player can watch. */
  start(player) {
    const boats = this.boats?.boats;
    if (!boats) return;
    const px = player?.pos?.x, pz = player?.pos?.z;
    if (px != null) {
      const d = Math.hypot(px - this.x, pz - this.z);
      if (d < 16 || d > 340) return; // never through the player, and only where it can be seen
    }
    // never start it in shot: it comes in from up the street, out of sight
    this.path.sample(0, _run);
    if (this.ctx.sight?.sees(_run.x, _run.z, { h: 3.6, r: 2.8, far: 420 })) return;
    // meet a boat under the span, not before or after: when its own course ahead (turns and all, from the
    // river's fleet) takes it under the bridge in the time the coach needs to reach the middle at a coach's
    // pace, the coach drives at the pace that gets it there as the boat does
    const t0 = this.midS / COACH_SPEED[1], t1 = this.midS / COACH_SPEED[0], STEP = 0.2;
    const across = () => (_ahead.x - this.x) * -this.dz + (_ahead.z - this.z) * this.dx; // + / − : either side of the span
    let pick = null;
    for (const b of boats) {
      if (b.taxi || b.hidden || b.speed < 2.5 || !b.ship?.at) continue;
      const g = b.group.position;
      if (Math.hypot(g.x - this.x, g.z - this.z) > 240) continue;
      b.ship.at(t0, _ahead);
      let prev = across();
      for (let t = t0 + STEP; t <= t1 && !pick; t += STEP) {
        b.ship.at(t, _ahead);
        const a = across();
        const under = Math.abs((_ahead.x - this.x) * this.dx + (_ahead.z - this.z) * this.dz) < this.half;
        if (under && Math.sign(a) !== Math.sign(prev)) {
          pick = b;
          this.speed = this.midS / (t - (STEP * Math.abs(a)) / (Math.abs(a) + Math.abs(prev))); // (where it crosses, between steps)
        }
        prev = a;
      }
      if (pick) break;
    }
    if (!pick) return;
    this.boat = pick;
    this.state = 'run';
    this.s = 0;
    this.dropped = false;
    this.bus.visible = true;
    this.path.sample(0, _run);
    this.bus.position.set(_run.x, 0.02, _run.z);
    this.bus.rotation.y = Math.atan2(_run.dx, _run.dz);
  }

  run(dt) {
    this.s = Math.min(this.path.length, this.s + this.speed * dt);
    const p = this.path.sample(this.s, _run);
    this.bus.position.set(p.x - p.dz * COACH_LANE, 0.02, p.z + p.dx * COACH_LANE); // the kerb lane, right of the way it drives
    this.bus.rotation.y = Math.atan2(p.dx, p.dz);
    if (!this.dropped && this.s >= this.midS) {
      this.dropped = true; // over the middle of the span: let it go
      if (this.boat) this.drop(this.boat, this.bus.position.x, this.bus.position.z);
    }
    if (this.s >= this.path.length) {
      // the end of its run: only vanish once it is out of shot
      if (this.ctx.sight?.sees(this.bus.position.x, this.bus.position.z, { h: 3.6, r: 2.8, far: 420 })) return;
      this.bus.visible = false;
      this.state = 'idle';
      this.boat = null;
      this.cool = COACH_GAP[0] + this.rng() * (COACH_GAP[1] - COACH_GAP[0]);
    }
  }

  /**
   * Let it go: a brown splat lands on the boat straight below the coach — on its keel, at the point under
   * the coach, kept on board — and is painted onto the boat itself, so it sails on with it.
   */
  drop(boat, x, z) {
    const g = boat.group, body = g.children.find((c) => c.isMesh && c.name !== 'wake' && c !== this.stain);
    const tex = splatTexture();
    if (!body || !tex) return;
    g.updateMatrixWorld();
    g.worldToLocal(_local.set(x, g.position.y, z));
    const reach = Math.max(1, (boat.ship?.hl ?? 10) - 3.5); // on deck, clear of the bow and stern tips
    const shape = stainGeometry(body.geometry, Math.max(-reach, Math.min(reach, _local.z)), this.rng() * Math.PI * 2);
    if (!shape) return;
    if (!this.stain) {
      this.stain = new THREE.Mesh(shape, new THREE.MeshToonMaterial({
        map: tex, gradientMap: getGradientMap(), transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      }));
      this.stain.name = 'egg-boat-stain';
      this.stain.renderOrder = 2;
    } else {
      this.stain.geometry.dispose();
      this.stain.geometry = shape;
    }
    this.stain.material.opacity = 1;
    g.add(this.stain); // (rides on the boat: off its old one, if any)
    this.stainAge = 0;
  }

  /** The stain stays on the boat for a few seconds, then fades away. */
  stainStep(dt) {
    if (this.stainAge < 0 || !this.stain) return;
    this.stainAge += dt;
    const HOLD = 5.5, FADE = 1.5; // (long enough to see it come out from under the bridge)
    this.stain.material.opacity = Math.max(0, 1 - Math.max(0, this.stainAge - HOLD) / FADE);
    if (this.stainAge >= HOLD + FADE) {
      this.stain.removeFromParent();
      this.stainAge = -1;
    }
  }
}

// --- the system ----------------------------------------------------------------------------------------
// proximity music (src/audio/music.js): full volume inside the first radius, silent beyond the second
const SOUND_RANGE = { singers: [18, 110], parade: [40, 170], bucketBoys: [16, 120], preacher: [10, 85] }; // each carries about a block: follow your ears
/** Is the in-game hour `h` inside [a, b)? */
const hourIn = (h, [a, b]) => h >= a && h < b;

/** The loudest of a list of zones at (x, z), squared for a gentle fade (0…1). */
function zoneLevel(zones, x, z) {
  let best = 0;
  for (const s of zones) {
    const k = Math.max(0, Math.min(1, (s.r1 - Math.hypot(s.x - x, s.z - z)) / (s.r1 - s.r0)));
    if (k > best) best = k;
  }
  return best * best;
}

/** How big the crowd around (x, z) is (0…1): the zone's own size, thinned out towards its edge. */
function zoneSize(zones, x, z) {
  let best = 0, size = 0;
  for (const s of zones) {
    const k = Math.max(0, Math.min(1, (s.r1 - Math.hypot(s.x - x, s.z - z)) / (s.r1 - s.r0)));
    if (k > best) { best = k; size = s.size ?? 0.6; }
  }
  return size * (0.5 + 0.5 * best);
}

/**
 * The old fixed scaffold spot: the nearest building wall to the Chicago Theatre on Dearborn St, with
 * sidewalk in front. It stays in the crane drop location list, and is offered to the scaffold egg like
 * any other location. Returns the scaffold's own frame: `ux, uz` points into the building (toward the
 * wall), `dx, dz` runs along it, and `rot` turns local +z out to the street.
 */
export function dearbornScaffoldSpot(ctx) {
  const { map } = ctx;
  const th = map.landmarks.find((l) => l.kind === SCAFFOLD.near);
  if (!th) return null;
  // the street's centreline segments; the target = its nearest point to the theatre
  const segs = [];
  for (const e of map.edges) {
    if (e.minor || !SCAFFOLD.street.test(e.name ?? '') || ctx.decks?.byEdge?.get(e) || e.br) continue;
    for (let i = 1; i < e.pts.length; i++) segs.push({ a: e.pts[i - 1], b: e.pts[i], w: e.w });
  }
  const onStreet = (x, z) => {
    let best = null;
    for (const g of segs) {
      const [ax, az] = g.a, [bx, bz] = g.b, dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
      if (!best || d < best.d) best = { d, px, pz, w: g.w };
    }
    return best;
  };
  const tgt = onStreet(th.x, th.z);
  if (!tgt) return null;
  const tx = tgt.px, tz = tgt.pz;
  // the nearest generic building wall (≥ 18 m long, ≥ 12 m tall) fronting that street, sidewalk in front
  const free = makeFree(ctx);
  let best = null;
  for (const b of map.buildings) {
    if ((b.H ?? 0) < 12 || b.m) continue;
    const ring = b.o;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
      if (L < 18) continue;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      let nx = (bz - az) / L, nz = -(bx - ax) / L;
      if (inRing(mx + nx * 0.5, mz + nz * 0.5, ring)) { nx = -nx; nz = -nz; }
      const d = Math.hypot(mx - tx, mz - tz);
      if (d > 260 || (best && d >= best.d)) continue;
      const st = onStreet(mx, mz); // the street must be right in front of this wall, facing it
      if (!st || st.d > st.w / 2 + 10 || ((st.px - mx) * nx + (st.pz - mz) * nz) < st.d * 0.9) continue;
      if (!free(mx + nx * 2, mz + nz * 2, 0.3)) continue;
      best = { d, ax, az, bx, bz, L, nx, nz, mx, mz, H: b.H };
    }
  }
  if (!best) return null;
  // sidewalk depth in front of the wall (stop at the curb), shed posts just inside it
  let depth = 1.5;
  while (depth < 7 && ctx.surface.heightAt(best.mx + best.nx * (depth + 0.6), best.mz + best.nz * (depth + 0.6)) >= SLAB_H - 0.01) depth += 0.25;
  depth = Math.max(2.2, depth - 0.45);
  const width = Math.min(best.L - 2, 26), height = Math.min(best.H - 1, 15);
  return {
    scafX: best.mx, scafZ: best.mz,
    ux: -best.nx, uz: -best.nz, // into the wall; out to the street is (-ux, -uz)
    dx: best.nz, dz: -best.nx, // along the wall
    rot: Math.atan2(best.nx, best.nz), width, depth, height,
    ax: best.ax, az: best.az, bx: best.bx, bz: best.bz,
  };
}

/**
 * Would a scaffold at `site` (a crane drop location: scafX / scafZ mid-wall, ux / uz into the wall, dx / dz along it,
 * `width` and `depth`) cover one of the sidewalk acts in ctx.sidewalkActs (the State Street preacher)?
 */
export function coversSidewalkAct(ctx, site) {
  for (const a of ctx.sidewalkActs ?? []) {
    const rx = a.x - site.scafX, rz = a.z - site.scafZ;
    const along = Math.abs(rx * site.dx + rz * site.dz), out = -(rx * site.ux + rz * site.uz);
    if (along < site.width / 2 + a.r && out > -a.r && out < (site.depth ?? 6) + a.r) return true;
  }
  return false;
}

export class EasterEggs {
  constructor(ctx, scaffoldLocations = null) {
    this.ctx = ctx;
    this.scaffoldLocations = scaffoldLocations; // crane drop locations (crane-sites.js), picked fresh each launch
    this.group = new THREE.Group();
    this.group.name = 'easter-eggs';
    this.free = makeFree(ctx);
    this.rng = mulberry32((Date.now() / 1000) | 0);
    this.pops = []; // pop-up eggs (and the singers, which never leave)
    this.claims = []; // { x, z, r }: ground other nods stand on, kept clear of the singers
    this.clock = 1;
    this.hour = 12; // the Chicago clock (main.js hands it in each frame)
    this.stats = {};
    const tryBuild = (name, fn) => { try { this.stats[name] = fn.call(this) ?? true; } catch (err) { console.warn(`easter egg "${name}" skipped:`, err); this.stats[name] = false; } };
    tryBuild('travellers', this.placeTravellers);
    tryBuild('preacher', this.placePreacher); // (before the scaffold: it keeps off his frontage)
    tryBuild('scaffold', this.placeScaffold);
    tryBuild('beefShop', this.placeBeefShop);
    tryBuild('parade', this.placeParade);
    tryBuild('bucketBoys', this.placeBucketBoys);
    if (SEASON.holidays) {
      tryBuild('christkindlmarket', this.placeMarket);
      tryBuild('macys', this.placeMacys);
      tryBuild('rinkTree', this.placeRinkTree);
    }
    tryBuild('singers', this.placeSingers); // last: clear of everything above
    this.orleans = new OrleansBusEgg(ctx, this.rng); // the rare Orleans St coach, timed to a tour boat below
    this.group.add(this.orleans.group);
    tryBuild('orleansBus', () => this.orleans.place());
    this.holidayZones(); // the zones the carols and the crowd murmur carry into (December)
    const force = params.get('eggs');
    for (const p of this.pops) {
      if (p.fixed) continue;
      p.cool = force === 'all' || force?.split(',').includes(p.id) ? 0 : (p.first ?? 8) + this.rng() * (p.first ? 150 : 50);
      if (p.cool === 0) this.spawn(p, p.spots[0]);
    }
  }

  /** Register a collider that can be switched on and off with its egg. */
  collide(list, kind, ...args) {
    const it = kind === 'poly' ? this.ctx.world.addPolygon(...args) : this.ctx.world.addCircle(...args);
    if (it) list.push(it);
    return it;
  }

  // permanent ---------------------------------------------------------------------------------------
  placeTravellers() {
    const E = this.ctx.map.elevated;
    const st = E.stations.find((s) => /lasalle/i.test(s.name) && /van buren/i.test(s.name)) ?? E.stations.find((s) => /van buren/i.test(s.name));
    if (!st) return false;
    // the north platform (its centre 5.2 m across the tracks), out past the canopy at the west end
    const rx = -st.dz, rz = st.dx, side = rz * 5.2 < 0 ? 1 : -1, west = st.dx < 0 ? 1 : -1;
    const a = west * 24, l = side * 5.3;
    const x = st.x + st.dx * a + rx * l, z = st.z + st.dz * a + rz * l;
    this.group.add(mesh(travellers(), x, z, Math.atan2(-rx * side, -rz * side), 8.05, 'egg-travellers')); // facing the tracks
    return st.name;
  }

  placeScaffold() {
    const spots = this.scaffoldLocations?.filter((s) => !coversSidewalkAct(this.ctx, s)); // (never over the preacher)
    if (!spots?.length) return false;
    // one of this launch's crane drop locations (including the old Dearborn spot), picked fresh each visit
    const spot = spots[Math.floor(Math.random() * spots.length)];
    const { scafX, scafZ, ux, uz, dx, dz, rot, width, depth, height } = spot;
    const { map } = this.ctx;
    this.ctx.eggScaffold = spot; // crane-sites.js keeps the cranes off this frontage
    this.group.add(mesh(scaffold(width, height, depth), scafX - ux * 0.06, scafZ - uz * 0.06, rot, SLAB_H, 'egg-scaffold'));
    // curb-side shed posts, wholly on the sidewalk
    for (let a = -width / 2; a <= width / 2 + 0.01; a += 3) {
      this.ctx.world.addCircle(scafX - ux * depth + dx * a, scafZ - uz * depth + dz * a, 0.14);
    }
    const hs = width / 2 + 0.4, across0 = -0.5, across1 = depth + 0.5;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const a of [-hs, hs]) for (const b of [across0, across1]) {
      const x = scafX + dx * a - ux * b, z = scafZ + dz * a - uz * b;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    this.ctx.keepClear.push({ x0, x1, z0, z1 });
    this.claims.push({ x: scafX - ux * (depth / 2), z: scafZ - uz * (depth / 2), r: width / 2 + 25 }); // the shed, and the rat just past it
    // the rat on the sidewalk just past one end of the shed, facing the street, picket signs beside it
    for (const [end, gap] of [[1, 3.4], [-1, 3.4], [1, 7], [-1, 7], [1, 11], [-1, 11]]) {
      const a = end * (width / 2 + gap), d = Math.max(1.7, depth / 2 + 0.3); // mid-sidewalk, clear of the shed
      const x = scafX + dx * a - ux * d, z = scafZ + dz * a - uz * d;
      if (!this.free(x, z, 1.3) || (map.subway ?? []).some((e) => Math.hypot(e.x - x, e.z - z) < 9)) continue; // not jammed against subway stairs
      const pb = inflatableRat();
      picketSign(pb, 2.1 * -end, 1.2, -0.3 * end);
      picketSign(pb, 2.6 * -end, 0.3, 0.2 * end, 0.18);
      this.group.add(mesh(pb, x, z, rot, SLAB_H, 'egg-rat'));
      this.ctx.world.addCircle(x, z, 1.5);
      this.ctx.keepClear.push({ x, z, r: 4 });
      return { wall: [Math.round(scafX), Math.round(scafZ)], rat: [Math.round(x), Math.round(z)], location: { x: Math.round(scafX), z: Math.round(scafZ) } };
    }
    return { wall: [Math.round(scafX), Math.round(scafZ)], rat: false, location: { x: Math.round(scafX), z: Math.round(scafZ) } };
  }

  /**
   * Mr. Beef's at 666 N Orleans: the brick stand on the west side of the street, one lot north of the
   * block's Erie corner, with its white wing along the south wall, its little car park laid out south
   * of that and the cooks in the lot. The cluster is mirrored so that local +z faces Orleans (east),
   * local +x runs north, and the lot (local −x) falls south of the shop.
   */
  placeBeefShop() {
    const { map } = this.ctx;
    const ox = map.streets?.Orleans?.x;
    if (ox == null) return false;
    // Erie's z beside Orleans (the baked grid tilts a little from the nominal street values)
    let ez = null, ed = 45;
    for (const e of map.edges) {
      if (e.minor || !/erie/i.test(e.name ?? '')) continue;
      for (const [x, z] of e.pts) { const d = Math.abs(x - ox); if (d < ed) { ed = d; ez = z; } }
    }
    if (ez == null) return false;
    // Mr. Beef's site: the west side of Orleans, one lot north of the Erie corner, so the stand takes
    // the next building's place on the block and the car park sits in the lot south of it.
    // clearBeefSite() has already taken the bake's low box off the plot.
    const front = ox - 15; // the shop's face, a sidewalk back from the west curb
    const anchorZ = ez - 47.5; // its south wall, and the car park's north edge
    const rot = Math.PI / 2; // local +z faces east, across Orleans; +x runs north
    const cx = front - 6, cz = anchorZ - 4.4; // the shop's middle
    if (this.ctx.insideBuilding(cx, cz, 1) || !rectFree(this.free, cx, cz, rot, 4.4, 6)) return false;
    // the lot is our own paving, so it only has to stay clear of colliders and buildings
    const lotFree = (x, z) => !this.ctx.world.hits(x, z, 0.35) && !this.ctx.insideBuilding(x, z, 0.2);
    if (!rectFree(lotFree, front - 9.5, anchorZ + 9, rot, 6, 9.5, 1.5)) return false; // the lot, south of the wing
    const shop = beefShop();
    const pb = mirrorX(shop.pb, 8.8 / 14); // the stand is 8.8 m along the street, the lot keeps its size
    BEEF_CREW.forEach((c, i) => merge(pb, apronCook(shop.cooks[i]), c.x, 0, c.z, c.face));
    this.group.add(mesh(pb, front, anchorZ, rot, SLAB_H, 'egg-beef-shop'));
    const W = this.ctx.world;
    W.addPolygon(rectRing(front - 6, anchorZ - 4.4, rot, 4.4, 6)); // the shop
    W.addPolygon(rectRing(front - 6, anchorZ - 1.5, rot, 1.5, 6)); // the white wing
    W.addBox(front - 19.3, anchorZ, front - 18.7, anchorZ + 15); // the lot's back fence
    W.addBox(front - 19, anchorZ + 14.1, front, anchorZ + 14.7); // and its side fence
    W.addCircle(front - 1.2, anchorZ + 4.6, 0.25); // the P sign
    for (const c of BEEF_CREW) W.addCircle(front + c.z, anchorZ - c.x, 0.4); // nobody gets run over
    this.ctx.keepClear.push({ x0: front - 20, x1: front + 0.5, z0: anchorZ - 19, z1: anchorZ + 16 });
    this.claims.push({ x: front - 6, z: anchorZ + 7, r: 26 });
    return { front: Math.round(front), south: Math.round(anchorZ) };
  }

  // pop-ups -----------------------------------------------------------------------------------------
  /** A pop-up: mesh per spot (built once), colliders per spot, toggled on spawn / despawn. */
  addPop(id, build, spots) {
    if (!spots.length) return false;
    const pop = { id, spots: spots.map((s) => ({ ...s, mesh: null, cols: [] })), active: null, alive: 0, cool: 0 };
    this.traffic = this.traffic ?? null; // main.js hands over the TrafficSystem
    for (const s of pop.spots) {
      s.mesh = mesh(build(s), s.x, s.z, s.rot, s.y ?? SLAB_H, `egg-${id}`);
      s.mesh.visible = false;
      this.group.add(s.mesh);
      for (const x of s.extras ?? []) { // pieces that move on their own (the parade's marching column)
        x.mesh = mesh(x.build(), s.x, s.z, s.rot, s.y ?? SLAB_H, `egg-${id}-${x.name}`);
        x.mesh.visible = false;
        this.group.add(x.mesh);
      }
      for (const c of s.colliders ?? []) {
        const it = c.ring ? this.ctx.world.addPolygon(c.ring) : this.ctx.world.addCircle(c.x, c.z, c.r);
        if (it) { it.off = true; s.cols.push(it); }
      }
    }
    this.pops.push(pop);
    return spots.length;
  }

  placeParade() {
    const { map } = this.ctx;
    const fl = map.landmarks.find((l) => l.kind === 'flamingo');
    if (!fl) return false;
    // the Dearborn St block beside Federal Plaza: the Dearborn edge passing nearest the Flamingo
    let best = null;
    for (const e of map.edges) {
      if (e.minor || !/dearborn/i.test(e.name ?? '')) continue;
      for (let i = 1; i < e.pts.length; i++) {
        const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], dx = bx - ax, dz = bz - az;
        const t = Math.max(0, Math.min(1, ((fl.x - ax) * dx + (fl.z - az) * dz) / (dx * dx + dz * dz || 1)));
        const d = Math.hypot(fl.x - ax - dx * t, fl.z - az - dz * t);
        if (!best || d < best.d) best = { d, e };
      }
    }
    if (!best || best.d > 90) return false;
    const e = best.e, A = map.nodes[e.a], N = map.nodes[e.b];
    const s0 = (A.clear ?? 8) + 1.5, s1 = e.len - (N.clear ?? 8) - 1.5, L = s1 - s0;
    if (L < 45) return false;
    const pl = new Polyline(e.pts.flat()), m = {};
    pl.sample((s0 + s1) / 2, m);
    // the parade marches south (+z): the band leads at the local +z end
    const south = m.dz >= 0 ? 1 : -1, rot = Math.atan2(m.dx * south, m.dz * south), w = e.w, c = Math.cos(rot), sn = Math.sin(rot);
    const world = (lx, lz) => [m.x + lx * c + lz * sn, m.z - lx * sn + lz * c];
    const onWalk = (lx, lz) => { const [x, z] = world(lx, lz); return this.free(x, z, 0.28); };
    const cols = [];
    for (const lz of [-L / 2, L / 2]) { const [x, z] = world(0, lz); cols.push({ ring: rectRing(x, z, rot, w / 2 + 0.6, 0.45) }); } // the closed ends
    for (const sd of [-1, 1]) { const [x, z] = world(sd * (w / 2 + 1.75), 0); cols.push({ ring: rectRing(x, z, rot, 1.3, L / 2) }); } // barrier + crowd strips
    this.claims.push({ x: m.x, z: m.z, r: L / 2 + 15 });
    const rng = mulberry32(1986);
    const floatAt = (fl.x - m.x) * sn + (fl.z - m.z) * c; // opposite the open plaza by the Flamingo
    const parade = streetParade(L, w, onWalk, rng, floatAt);
    // the column marches south (the block's local +z) and stops short of the sawhorses at the south end
    const drift = { speed: 0.4, limit: Math.max(0, L / 2 - parade.front - 2), dir: [Math.sin(rot), Math.cos(rot)] };
    const spot = { x: m.x, z: m.z, rot, y: 0, colliders: cols, edges: [e], extras: [{ name: 'column', build: () => parade.column, drift }] };
    { // the spectators: crowd.js people, standing behind the barriers watching the column, some waving or cheering
      const y = groundAt(m.x, m.z) + SLAB_H;
      spot.crowd = new Crowd(parade.fans.map((p) => { const [x, z] = world(p.x, p.z); return { x, y, z, rot: rot + p.rot }; }), mulberry32(1987), { mode: 'stand', season: 'winter', wave: 0.35, cheer: 0.12, name: 'parade-spectators' });
      spot.crowd.show(false);
      this.group.add(...spot.crowd.meshes);
    }
    this.addPop('parade', () => parade.still, [spot]);
    // the Federal Plaza block and the closed street: mission targets keep out of it while the parade is out
    this.paradeZone = { x: m.x, z: m.z, r: Math.max(75, L / 2 + 40) };
    const pop = this.pops[this.pops.length - 1];
    pop.hours = [9, 20]; // 9:00 AM – 8:00 PM, in-game time
    pop.gap = [240, 540]; // s between parades (4–9 minutes)
    pop.first = 120; // … and a slow first cool-off
    pop.chance = 0.12; // at each 2.5 s check, well down from the other pop-ups' 30%
    return pop.spots.length;
  }

  /**
   * The singers and their cruiser never leave: one spot inside the L's loop, picked afresh each visit —
   * mid-block on a sidewalk, out from under the tracks and clear of the other nods.
   */
  placeSingers() {
    const { map } = this.ctx;
    const loop = map.elevated?.corners;
    if (!loop) return false;
    const ringDist = (x, z) => {
      let d = Infinity;
      for (let i = 0; i < loop.length; i++) {
        const [ax, az] = loop[i], [bx, bz] = loop[(i + 1) % loop.length], dx = bx - ax, dz = bz - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t));
      }
      return d;
    };
    const cands = [];
    for (const e of map.edges) {
      if (e.minor || !e.name || e.br || this.ctx.decks?.byEdge?.get(e)) continue;
      for (let i = 1; i < e.pts.length; i++) {
        const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], L = Math.hypot(bx - ax, bz - az);
        if (L < 40) continue;
        const ux = (bx - ax) / L, uz = (bz - az) / L;
        for (let s = 18; s < L - 18; s += 12) for (const side of [-1, 1]) {
          const off = side * ((this.ctx.map.curbAt?.(e, side, ax + ux * s, az + uz * s) ?? e.w / 2) + 2.0); // (behind a parking bay where there is one)
          const cx = ax + ux * s - uz * off, cz = az + uz * s + ux * off;
          if (!inRing(cx, cz, loop) || ringDist(cx, cz) < 18) continue; // inside the loop, out from under the L
          if (this.claims.some((c) => Math.hypot(c.x - cx, c.z - cz) < c.r)) continue;
          if ((map.subway ?? []).some((q) => Math.hypot(q.x - cx, q.z - cz) < 10)) continue; // not on the subway stairs
          const rot = Math.atan2(ux, uz); // the car points along the street
          if (!rectFree(this.free, cx + ux * 1.4, cz + uz * 1.4, rot, 1.25, 4.6)) continue; // car + singers in a row on the sidewalk
          cands.push({ x: cx, z: cz, rot, side, ux, uz, street: e.name });
        }
      }
    }
    if (!cands.length) return false;
    const spot = cands[Math.floor(this.rng() * cands.length)];
    const { x, z, rot, ux, uz } = spot;
    // the car is parked at an angle, nose turned 30° off the kerb into the road, so its box is wider
    spot.colliders = [{ ring: rectRing(x, z, rot, 1.9, 2.9) }, { x: x + ux * 4.7, z: z + uz * 4.7, r: 1.3 }];
    // the street lies along the cluster's local +x on side +1 (−x on side −1): the singers face it,
    // and the cruiser points its nose part way into it
    this.addPop('singers', (s) => {
      const toward = s.side > 0 ? 1 : -1, pb = new PartBuilder();
      merge(pb, cruiser(), 0, 0, 0, toward * Math.PI / 6); // ~30° from the kerb, into the road
      merge(pb, singers(), -0.1, 0, 4.6, toward * Math.PI / 2);
      return pb;
    }, [spot]);
    const pop = this.pops[this.pops.length - 1];
    pop.fixed = true;
    this.spawn(pop, pop.spots[0]);
    this.ctx.keepClear.push({ x: x + ux * 1.6, z: z + uz * 1.6, r: 8 }); // no lamp posts or hydrants in the act
    return { x: Math.round(x), z: Math.round(z), street: spot.street, of: cands.length };
  }

  /**
   * The Bucket Boys: five street drummers seated on their upside-down buckets, busking on the east
   * Michigan Avenue sidewalk a block south of Millennium Park's corner, across from the Art Institute.
   * They sit on the walk, clear of the roadway, facing the traffic, and their beat carries about a
   * block and a half.
   */
  placeBucketBoys() {
    const { map, surface } = this.ctx;
    const bean = map.landmarks.find((l) => l.kind === 'bean');
    const art = map.landmarks.find((l) => l.kind === 'artinst');
    const anchor = bean ?? art;
    if (!anchor) return false;
    const cands = []; // every free stretch of Michigan Ave sidewalk, either side
    for (const e of map.edges) {
      if (e.minor || !/michigan/i.test(e.name ?? '') || e.br || this.ctx.decks?.byEdge?.get(e)) continue;
      for (let i = 1; i < e.pts.length; i++) {
        const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], L = Math.hypot(bx - ax, bz - az);
        if (L < 24) continue;
        const ux = (bx - ax) / L, uz = (bz - az) / L;
        for (let s = 4; s <= L - 4; s += 3) for (const side of [-1, 1]) {
          const db = Math.hypot(ax + ux * s - anchor.x, az + uz * s - anchor.z);
          if (Math.min(db, art ? Math.hypot(ax + ux * s - art.x, az + uz * s - art.z) : db) > 240) continue;
          for (const out of [1.7, 2.1, 2.5, 2.9]) { // from just off the curb to the back of the walk
            const off = side * (e.w / 2 + out), cx = ax + ux * s - uz * off, cz = az + uz * s + ux * off;
            if (Math.abs(surface.heightAt(cx, cz) - SLAB_H) > 0.12) continue; // the street-level walk, not the park deck
            if ((map.subway ?? []).some((q) => Math.hypot(q.x - cx, q.z - cz) < 8)) continue; // not on the subway stairs
            const rot = Math.atan2(uz * side, -ux * side); // face the street across the curb
            if (!rectFree(this.free, cx, cz, rot, 2.6, 1.2, 0.85)) continue;
            cands.push({ x: cx, z: cz, rot, east: -uz * side > 0.4, street: e.name });
            break; // one row per spot along the street
          }
        }
      }
    }
    if (!cands.length) return false;
    // the stretch they busk on today: between the park and the museum, on the walk both face
    let home = null;
    for (const c of cands) {
      const score = Math.max(Math.hypot(c.x - bean.x, c.z - bean.z), art ? Math.hypot(c.x - art.x, c.z - art.z) : 0);
      if (!home || score < home.score) home = { ...c, score };
    }
    // one block south: the next junction on Michigan, then the middle of the block beyond it
    const zs = [];
    for (const e of map.edges) {
      if (e.minor || !/michigan/i.test(e.name ?? '')) continue;
      for (const n of [e.a, e.b]) { const p = map.nodes[n]; if (p && Math.abs(p.x - home.x) < 26) zs.push(p.z); }
    }
    zs.sort((a, b) => a - b);
    const zA = zs.find((z) => z > home.z + 30), zB = zs.find((z) => z > (zA ?? home.z) + 45);
    const targetZ = zA != null && zB != null ? (zA + zB) / 2 : home.z + 140;
    let spot = null;
    for (const c of cands) {
      if (!c.east || Math.abs(c.z - targetZ) > 60) continue;
      const score = Math.abs(c.z - targetZ) + Math.abs(c.x - home.x) * 0.25;
      if (!spot || score < spot.score) spot = { ...c, score };
    }
    if (!spot) return false;
    const { x, z, rot } = spot;
    this.addPop('bucketBoys', () => bucketBoys(), [{ x, z, rot, colliders: [{ ring: rectRing(x, z, rot, 2.6, 1.3) }] }]);
    const pop = this.pops[this.pops.length - 1];
    pop.fixed = true; // always out, like the singers
    this.spawn(pop, pop.spots[0]);
    this.claims.push({ x, z, r: 10 });
    this.ctx.keepClear.push({ x, z, r: 7 }); // no lamp posts or hydrants in the act
    return { x: Math.round(x), z: Math.round(z), street: spot.street, east: spot.east, art: Math.round(Math.hypot(x - art.x, z - art.z)) };
  }

  /**
   * The State Street preacher: always out, on the east walk of State St at No. 17 (the Stevens Building, between
   * Madison and Washington), a step off the wall and facing the street, his suitcase PA beside him. His sermon
   * carries most of a block (preacherCue). The singers, the scaffold egg and the crane sites all keep off his spot.
   */
  placePreacher() {
    const { map } = this.ctx;
    const b = map.buildings.find((q) => q.id === PREACHER.building);
    if (!b) return false;
    const segs = []; // State St's centreline
    for (const e of map.edges) if (!e.minor && /\bstate st\b/i.test(e.name ?? '')) for (let i = 1; i < e.pts.length; i++) segs.push([e.pts[i - 1], e.pts[i]]);
    const toState = (x, z) => {
      let best = null;
      for (const [[ax, az], [bx, bz]] of segs) {
        const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
        if (!best || d < best.d) best = { d, px, pz };
      }
      return best;
    };
    // the building's State St face: the wall nearest the street's centreline, facing it
    const ring = b.o;
    let face = null;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
      if (L < 8) continue;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      let nx = (bz - az) / L, nz = -(bx - ax) / L;
      if (inRing(mx + nx * 0.5, mz + nz * 0.5, ring)) { nx = -nx; nz = -nz; }
      const st = toState(mx, mz);
      if (!st || st.d > 30 || (st.px - mx) * nx + (st.pz - mz) * nz < st.d * 0.9) continue;
      if (!face || st.d < face.d) face = { d: st.d, ax, az, ux: (bx - ax) / L, uz: (bz - az) / L, L, nx, nz };
    }
    if (!face) return false;
    // mid-front, or the nearest free stretch of walk either side of it
    const rot = Math.atan2(face.nx, face.nz), B = PREACHER.bag;
    let spot = null;
    for (const off of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6]) {
      const a = face.L / 2 + off;
      const x = face.ax + face.ux * a + face.nx * PREACHER.out, z = face.az + face.uz * a + face.nz * PREACHER.out;
      const c = Math.cos(rot), s = Math.sin(rot);
      if (!rectFree(this.free, x + c * B.x * 0.45, z - s * B.x * 0.45, rot, 0.8, 0.45, 0.5)) continue; // him and his case
      spot = { x, z, bx: x + c * B.x + s * B.z, bz: z - s * B.x + c * B.z };
      break;
    }
    if (!spot) return false;
    const { x, z } = spot;
    this.addPop('preacher', () => preacher(), [{ x, z, rot, colliders: [{ x, z, r: 0.42 }, { x: spot.bx, z: spot.bz, r: 0.36 }] }]);
    const pop = this.pops[this.pops.length - 1];
    pop.fixed = true; // always out, like the Bucket Boys
    this.spawn(pop, pop.spots[0]);
    this.claims.push({ x, z, r: 14 });
    this.ctx.keepClear.push({ x, z, r: 3.5 }); // no hydrants or news boxes in his pulpit
    (this.ctx.sidewalkActs ??= []).push({ x, z, r: 6 }); // no scaffold over him (crane-sites.js)
    return { x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, wall: Math.round(face.L) };
  }

  spawn(pop, spot) {
    pop.active = spot;
    pop.alive = 0;
    spot.mesh.visible = true;
    for (const x of spot.extras ?? []) { x.moved = 0; x.mesh.position.set(spot.x, x.mesh.position.y, spot.z); x.mesh.updateMatrix(); x.mesh.visible = true; }
    spot.crowd?.show(true);
    for (const c of spot.cols) c.off = false;
    if (spot.edges) { // close the street: no cars routed in, any already there recycled elsewhere
      for (const e of spot.edges) e.closed = true;
      this.traffic?.clearEdges(spot.edges);
    }
  }

  despawn(pop) {
    const s = pop.active;
    if (!s) return;
    s.mesh.visible = false;
    for (const x of s.extras ?? []) x.mesh.visible = false;
    s.crowd?.show(false);
    for (const c of s.cols) c.off = true;
    for (const e of s.edges ?? []) e.closed = false;
    pop.active = null;
    const [lo, hi] = pop.gap ?? [60, 150];
    pop.cool = lo + this.rng() * (hi - lo);
  }

  /** How loud each pop-up's music is for a listener at (x, z): 0…1, fading in as you approach. */
  soundLevels(x, z) {
    const out = this._levels ??= { singers: 0, parade: 0, bucketBoys: 0, preacher: 0, christmas: 0, crowd: 0, crowdSize: 0 };
    out.singers = out.parade = out.bucketBoys = out.preacher = out.christmas = out.crowd = out.crowdSize = 0;
    for (const p of this.pops) {
      const r = SOUND_RANGE[p.id], s = p.active;
      if (!r || !s) continue;
      const k = Math.max(0, Math.min(1, (r[1] - Math.hypot(s.x - x, s.z - z)) / (r[1] - r[0])));
      out[p.id] = k * k;
    }
    if (this.zones) {
      out.christmas = zoneLevel(this.zones.christmas, x, z);
      out.crowd = zoneLevel(this.zones.crowd, x, z);
      out.crowdSize = zoneSize(this.zones.crowd, x, z); // the market is a crowd, the ice rink a little thinner
    }
    return out;
  }

  /** Could the camera see a pop-up at spot `s`? (`sight` is set by main.js; a pop-up is big, so it counts far off.) */
  seen(s) {
    return !!this.sight?.sees(s.x, s.z, { h: 14, r: 16, far: 1300 });
  }

  /** Is (x, z) in the parade's zone while it is out? Missions and objectives keep out of it. */
  spawnBlocked(x, z) {
    const pop = this.pops.find((p) => p.id === 'parade');
    return !!pop?.active && !!this.paradeZone && Math.hypot(x - this.paradeZone.x, z - this.paradeZone.z) < this.paradeZone.r;
  }

  /** Every couple of seconds: spawn pop-ups out of sight, retire them once the player is far away (the singers stay put). */
  update(dt, player, hour = this.hour) {
    this.hour = hour;
    crowdTime.value = (crowdTime.value + dt) % 3600; // the parade crowd's dance (vertex shader)
    this.marketCrowd?.update(dt, player?.pos); // (the market's shoppers walk about)
    this.orleans?.update(dt, player); // the bridge egg keeps its own frame clock
    // a pop-up's extra pieces: the parade column marches slowly south, through the blockade
    for (const p of this.pops) {
      const s = p.active;
      for (const x of s?.extras ?? []) {
        if (!x.drift || x.moved >= x.drift.limit) continue;
        x.moved = Math.min(x.drift.limit, x.moved + x.drift.speed * dt);
        const [dx, dz] = x.drift.dir;
        x.mesh.position.set(s.x + dx * x.moved, x.mesh.position.y, s.z + dz * x.moved);
        x.mesh.updateMatrix(); // mesh() turns auto-update off
      }
    }
    if ((this.clock -= dt) > 0) return;
    const step = 2.5;
    this.clock = step;
    const px = player.pos.x, pz = player.pos.z;
    for (const p of this.pops) {
      if (p.fixed) continue;
      if (p.active) {
        p.alive += step;
        if (p.hours && !hourIn(this.hour, p.hours)) this.despawn(p); // outside its hours it packs up
        else if (p.alive > 25 && Math.hypot(p.active.x - px, p.active.z - pz) > 650 && !this.seen(p.active)) this.despawn(p);
        continue;
      }
      if (p.hours && !hourIn(this.hour, p.hours)) continue; // 9 am – 8 pm for the parade
      if ((p.cool -= step) > 0) continue;
      const spots = p.spots.filter((s) => { const d = Math.hypot(s.x - px, s.z - pz); return d > 180 && d < 900 && !this.seen(s); });
      if (!spots.length || this.rng() > (p.chance ?? 0.3)) continue;
      this.spawn(p, spots[Math.floor(this.rng() * spots.length)]);
    }
  }

  // seasonal (December) -----------------------------------------------------------------------------
  placeMarket() {
    const pic = this.ctx.map.landmarks.find((l) => l.kind === 'picasso');
    if (!pic) return false;
    const rng = mulberry32(1225);
    // Daley Plaza = the city block round the Picasso (Washington / Dearborn / Randolph / Clark)
    const block = this.ctx.map.blocks.find((q) => inRing(pic.x, pic.z, q.outer));
    const inBlock = (x, z) => !block || inRing(x, z, block.outer);
    // the market is the plaza south of the Daley Center (the Picasso's side of its south face), not the walks north
    // of it by Randolph: the block cut along that face, 1.5 m out from it
    const daley = block && (this.ctx.map.buildings ?? []).filter((b) => b.o?.length >= 3 && inRing(b.o.reduce((m, p) => m + p[0], 0) / b.o.length, b.o.reduce((m, p) => m + p[1], 0) / b.o.length, block.outer))
      .sort((a, b) => b.H - a.H)[0];
    let face = null; // the building's face toward the Picasso: a point on it, its normal toward the plaza, its span
    if (daley) for (let i = 0; i < daley.o.length; i++) {
      const [ax, az] = daley.o[i], [bx, bz] = daley.o[(i + 1) % daley.o.length], L = Math.hypot(bx - ax, bz - az);
      if (L < 5) continue;
      let nx = -(bz - az) / L, nz = (bx - ax) / L;
      const d = (pic.x - ax) * nx + (pic.z - az) * nz;
      if (d < 0) { nx = -nx; nz = -nz; }
      if (!face || Math.abs(d) < face.d) face = { ax, az, bx, bz, nx, nz, d: Math.abs(d), L };
    }
    const plazaSide = (off) => (x, z) => (face ? (x - face.ax) * face.nx + (z - face.az) * face.nz - off : 1);
    // the closed barrier line sits 0.9 m inside the block's curb ring (cut off at the building), with mitered
    // corners so the panels meet; stalls and visitors stay inside it (visitors a body's width further in, so nobody
    // stands outside the railing)
    const fenceRing0 = block && block.outer.length >= 3 ? insetRing(block.outer, 0.9) : null;
    const fenceRing = fenceRing0 && face ? clipRing(fenceRing0, plazaSide(1.5)) : fenceRing0;
    const visitorRing = fenceRing && fenceRing.length >= 3 ? insetRing(fenceRing, 0.7) : null;
    const inFence = (x, z) => !fenceRing ? inBlock(x, z) : inRing(x, z, fenceRing);
    const free = (x, z, r) => inFence(x, z) && this.free(x, z, r);
    // stalls on the street grid, scattered over the whole plaza (8 m aisles, a step between neighbours, as many as
    // ever but picked at random across it, not packed round the Picasso), keeping a clearing round the sculpture
    const cands = [];
    for (let dz = -72; dz <= 72; dz += 12.5) for (const [row, face] of [[-1.55, Math.PI], [1.55, 0]]) {
      for (let dx = -72; dx <= 72; dx += 6.2) {
        const r = Math.hypot(dx, dz + row);
        if (r >= 13) cands.push({ x: pic.x + dx, z: pic.z + dz + row, rot: face, r });
      }
    }
    const stallRing = fenceRing && fenceRing.length >= 3 ? insetRing(fenceRing, 4) : null; // (well in off the walks round it)
    for (const c of cands) c.r = stallRing && !inRing(c.x, c.z, stallRing) ? Infinity : rng(); // (a random order: scattered, not filled from the middle)
    cands.sort((a, b) => a.r - b.r);
    const stalls = [];
    for (const c of cands) {
      if (stalls.length >= 64 || c.r === Infinity) break;
      if (!rectFree(free, c.x, c.z, c.rot, 2.4, 1.85, 0.9)) continue;
      stalls.push({ ...c, style: rng() < 0.6 ? 'hut' : 'tent' });
    }
    if (!stalls.length) return false;
    this.claims.push({ x: pic.x, z: pic.z, r: 85 });
    const inStall = (x, z, pad = 0.6) => stalls.some((h) => Math.abs(h.x - x) < 2.2 + pad && Math.abs(h.z - z) < 1.5 + pad + 0.35);
    // light-wrapped trees and the big tree in the aisles / clearing
    const trees = [];
    for (let k = 0; k < 400 && trees.length < 9; k++) {
      const a = rng() * Math.PI * 2, r = 9 + rng() * 40, x = pic.x + Math.cos(a) * r, z = pic.z + Math.sin(a) * r;
      if (inStall(x, z, 1.4) || trees.some((t) => Math.hypot(t.x - x, t.z - z) < 9) || !rectFree(free, x, z, 0, 1.0, 1.0, 0.7)) continue;
      trees.push({ x, z });
    }
    let big = null;
    for (let r = 15; r <= 30 && !big; r += 2) for (let a = 0; a < Math.PI * 2; a += 0.3) {
      const x = pic.x + Math.cos(a) * r, z = pic.z + Math.sin(a) * r;
      if (!inStall(x, z, 2) && !trees.some((t) => Math.hypot(t.x - x, t.z - z) < 5) && rectFree(free, x, z, 0, 1.7, 1.7, 0.8)) { big = { x, z }; break; }
    }
    // shoppers filling the aisles and the clearing
    const people = [];
    for (let k = 0; k < 9000 && people.length < 420; k++) {
      // most browse in front of a counter, the rest wander the plaza
      let x, z;
      if (rng() < 0.7) {
        const h = stalls[Math.floor(rng() * stalls.length)], out = 2.3 + rng() * 2.6, along = (rng() - 0.5) * 4.6;
        const fx = Math.sin(h.rot), fz = Math.cos(h.rot);
        x = h.x + fx * out + fz * along; z = h.z + fz * out - fx * along;
      } else { x = pic.x + (rng() - 0.5) * 120; z = pic.z + (rng() - 0.5) * 130; }
      if (Math.hypot(x - pic.x, z - pic.z) < 6 || inStall(x, z, 0.4)) continue;
      if (visitorRing && !inRing(x, z, visitorRing)) continue; // everyone stands inside the railing
      if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 1.2) || (big && Math.hypot(big.x - x, big.z - z) < 2.4)) continue;
      if (people.some((p) => Math.abs(p.x - x) < 0.7 && Math.abs(p.z - z) < 0.7) || !free(x, z, 0.3)) continue;
      people.push({ x, z });
    }
    const pb = new PartBuilder();
    for (const h of stalls) merge(pb, stall(h.style, rng), h.x - pic.x, 0, h.z - pic.z, h.rot);
    for (const t of trees) merge(pb, lightTree(rng), t.x - pic.x, 0, t.z - pic.z, rng() * 6);
    if (big) merge(pb, tree(), big.x - pic.x, 0, big.z - pic.z);
    // the shoppers (crowd.js): wandering the aisles in their winter clothes, stopping at a stall to look, stepping round
    // each other and the trees, never past the railing. (The old figures' draws are still drawn, so everything after
    // them falls as it always did.)
    const plazaY = groundAt(pic.x, pic.z) + SLAB_H, spots = [];
    for (const p of people) {
      spectator(rng);
      const rot = rng() * Math.PI * 2;
      rng(); rng(); rng(); rng();
      spots.push({ x: p.x, y: plazaY, z: p.z, rot });
    }
    const fronts = stalls.map((h) => ({ x: h.x + Math.sin(h.rot) * 2.7, z: h.z + Math.cos(h.rot) * 2.7, rot: h.rot + Math.PI, spread: 1.6 }));
    let area = visitorRing;
    if (!area) { const xs = stalls.map((h) => h.x), zs = stalls.map((h) => h.z); area = [[Math.min(...xs) - 5, Math.min(...zs) - 5], [Math.max(...xs) + 5, Math.min(...zs) - 5], [Math.max(...xs) + 5, Math.max(...zs) + 5], [Math.min(...xs) - 5, Math.max(...zs) + 5]]; }
    this.marketCrowd = new Crowd(spots, mulberry32(1226), {
      mode: 'wander', season: 'winter', area, attractions: fronts, yAt: () => plazaY, name: 'christkindlmarket-shoppers',
      // (sampled now, before the market's own colliders go up round it)
      blocked: walkGrid(area, (x, z) => !inStall(x, z, 0.25) && Math.hypot(x - pic.x, z - pic.z) >= 5.5 && !trees.some((t) => Math.hypot(t.x - x, t.z - z) < 1.0) && !(big && Math.hypot(big.x - x, big.z - z) < 2.3) && free(x, z, 0.25)),
    });
    // crowd barriers just inside the block's curb edge: one unbroken ring, panels end to end (no gaps, mitered corners)
    const fence = [];
    const ring = fenceRing ?? [];
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const n = Math.max(1, Math.ceil(L / 2.4));
      for (let k = 0; k < n; k++) {
        const t0 = k / n, t1 = (k + 1) / n;
        const px = ax + (bx - ax) * t0, pz = az + (bz - az) * t0, qx = ax + (bx - ax) * t1, qz = az + (bz - az) * t1;
        if (face && Math.abs(plazaSide(1.5)(ax, az)) < 0.05 && Math.abs(plazaSide(1.5)(bx, bz)) < 0.05) { // (on the cut line)
          const u = (((px + qx) / 2 - face.ax) * (face.bx - face.ax) + ((pz + qz) / 2 - face.az) * (face.bz - face.az)) / face.L;
          if (u > -0.5 && u < face.L + 0.5) continue; // (in front of the building: its wall closes the market)
        }
        bikeRack(pb, px - pic.x, pz - pic.z, qx - pic.x, qz - pic.z);
        fence.push([px, pz, qx, qz]);
      }
    }
    this.group.add(mesh(pb, pic.x, pic.z, 0, SLAB_H, 'egg-christkindlmarket'));
    this.group.add(...this.marketCrowd.meshes);
    const W = this.ctx.world;
    for (const h of stalls) W.addPolygon(rectRing(h.x, h.z, h.rot, 2.25, 1.55));
    for (const t of trees) W.addCircle(t.x, t.z, 0.4);
    if (big) W.addCircle(big.x, big.z, 1.0);
    for (const p of people) W.addCircle(p.x, p.z, 0.32); // nobody gets run over
    for (const [px, pz, qx, qz] of fence) {
      const L = Math.hypot(qx - px, qz - pz) || 1, nx = -(qz - pz) / L * 0.12, nz = (qx - px) / L * 0.12;
      W.addPolygon([[px - nx, pz - nz], [qx - nx, qz - nz], [qx + nx, qz + nz], [px + nx, pz + nz]]);
    }
    return { stalls: stalls.length, trees: trees.length, people: people.length, fence: fence.length, bigTree: !!big };
  }

  /**
   * The zones December's carols and crowd carry into: the Christkindlmarket on Daley Plaza, Macy's on
   * State, and the McCormick Tribune ice rink (whose crowd murmurs like the market's).
   */
  holidayZones() {
    if (!SEASON.holidays) return;
    const { map } = this.ctx;
    const zones = (this.zones = { christmas: [], crowd: [] });
    const add = (list, x, z, r0, r1, size = 0.6) => { if (x != null && z != null) list.push({ x, z, r0, r1, size }); };
    const pic = map.landmarks.find((l) => l.kind === 'picasso');
    if (pic) {
      add(zones.christmas, pic.x, pic.z, 55, 195); // the market fills the block
      add(zones.crowd, pic.x, pic.z, 45, 165, 1); // stalls, queues and drinkers: the thickest crowd of December
    }
    const mac = map.landmarks.find((l) => l.kind === 'macys');
    if (mac) {
      const ob = mac.obb ?? mac.obbs?.reduce((a, b) => (a.hw * a.hd > b.hw * b.hd ? a : b));
      add(zones.christmas, mac.x ?? ob?.cx, mac.z ?? ob?.cz, 40, 155); // the gold horns over the State St windows
    }
    const rink = map.millennium?.rink;
    if (rink) {
      add(zones.christmas, rink.x, rink.z, 55, 185);
      add(zones.crowd, rink.x, rink.z, 45, 160, 0.8); // skaters and onlookers: busy, but spread round the boards
    }
  }

  /**
   * A big decorated Christmas tree on the park deck just north of the ice rink, picked off the flat
   * deck clear of the hedges and monuments, with its own collider and a ring kept clear of props.
   */
  placeRinkTree() {
    const rink = this.ctx.map.millennium?.rink;
    if (!rink) return false;
    const { surface } = this.ctx;
    let spot = null;
    for (let dz = 7; dz <= 34 && !spot; dz += 2) {
      for (let dx = -11; dx <= 11; dx += 2) {
        const x = rink.x + dx, z = rink.z0 - dz, y = surface.heightAt(x, z);
        if (y < SLAB_H + 0.5) continue; // on the raised deck, not down in the plaza
        if (!this.free(x, z, 2.7)) continue;
        let flat = true;
        for (let a = 0; a < Math.PI * 2 && flat; a += Math.PI / 4) {
          const px = x + Math.cos(a) * 3.4, pz = z + Math.sin(a) * 3.4;
          if (Math.abs(surface.heightAt(px, pz) - y) > 0.05 || this.ctx.world.hits(px, pz, 1.4)) flat = false;
        }
        if (flat) spot = { x, z, y };
      }
    }
    if (!spot) return false;
    const s = 1.5;
    this.group.add(mesh(tree(s, 96), spot.x, spot.z, this.rng() * Math.PI * 2, spot.y - groundAt(spot.x, spot.z), 'egg-rink-tree'));
    this.ctx.world.addCircle(spot.x, spot.z, 2.3 * s);
    this.ctx.keepClear.push({ x: spot.x, z: spot.z, r: 5 });
    return { x: Math.round(spot.x), z: Math.round(spot.z) };
  }

  placeMacys() {
    const lm = this.ctx.map.landmarks.find((l) => l.kind === 'macys');
    if (!lm) return false;
    const ob = lm.obb ?? lm.obbs.reduce((a, b) => (a.hw * a.hd > b.hw * b.hd ? a : b));
    const ux = Math.cos(ob.rot), uz = -Math.sin(ob.rot);
    // the State St (west) face: local +z out to the street, local +x along the facade
    const nx = -ux, nz = -uz, fx = ob.cx + nx * ob.hw, fz = ob.cz + nz * ob.hw, half = ob.hd;
    const pb = new PartBuilder();
    const green = '#2f6b3c', red = '#c8232c';
    // a red valance over each show window (the windows themselves are dressed for December: shop-atlas.js)
    for (const x of macysBays(half)) pb.box(x, 3.62, 0.2, 4.8, 0.22, 0.05, red);
    // a swagged garland of greenery with warm lights above the awning
    for (let x = -half + 1; x < half - 1; x += 6) {
      let prev = null;
      for (let k = 0; k <= 6; k++) {
        const t = k / 6, p = [x + t * 6, 4.6 - Math.sin(Math.PI * t) * 0.6, 0.55];
        if (prev) beam(pb, prev, p, 0.32, green);
        if (k < 6) pb.box(p[0] + 0.5, p[1] - 0.18, 0.75, 0.13, 0.13, 0.13, k % 2 ? '#ffc24a' : '#fff1c8', k % 2 ? LAMP.sign : LAMP.head);
        prev = p;
      }
    }
    // the gold Christmas horns (as on Marshall Field's): pairs fanning out over the garland, each a
    // long gold pipe with a big flared bell, tied with red ribbon, gold ornament balls hanging below
    const gold = '#e6b84e', goldDeep = '#b8862e', ribbon = '#d8343a';
    const BELL = new THREE.CylinderGeometry(1.0, 0.13, 1.7, 12, 1, true);
    const horn = (x, y, el, splay, L) => {
      const dx = Math.cos(el) * Math.sin(splay), dy = Math.sin(el), dz = Math.cos(el) * Math.cos(splay);
      const P = (t) => [x + dx * t, y + dy * t, 0.45 + dz * t];
      const place = (t, sx, sy, sz) => mat(...P(t), sx, sy, sz, splay, Math.PI / 2 - el); // local +Y along the horn
      beam(pb, P(0), P(L - 1.5), 0.26, gold); // the pipe
      geo(pb, BELL, place(L - 0.85, 1, 1, 1), gold); // flared bell
      geo(pb, CYL8, place(L - 0.05, 0.9, 0.05, 0.9), goldDeep); // inside of the bell
      for (const f of [0.22, 0.45, 0.68]) geo(pb, CYL8, place((L - 1.5) * f, 0.2, 0.22, 0.2), ribbon); // ribbon ties
    };
    for (let x = -half + 9; x <= half - 9; x += 9) {
      beam(pb, [x + 0.3, 6.1, 0.05], [x + 0.3, 6.6, 0.5], 0.3, goldDeep); // wall bracket
      horn(x, 6.7, 0.88, 0.2, 6.4);
      horn(x + 0.6, 6.5, 0.55, -0.16, 5.2);
      for (const [t, drop] of [[1.6, 0.9], [2.6, 1.3]]) { // ornament balls on short cords
        const bx = x + 0.3 + Math.sin(0.02) * t, by = 6.6 + Math.sin(0.7) * t, bz = 0.45 + Math.cos(0.7) * t;
        beam(pb, [bx, by, bz], [bx, by - drop, bz], 0.03, goldDeep);
        geo(pb, ICO, mat(bx, by - drop - 0.3, bz, 0.32, 0.32, 0.32), gold);
      }
    }
    this.group.add(mesh(pb, fx, fz, Math.atan2(nx, nz), 0, 'egg-macys-holiday'));
    this.claims.push({ x: fx, z: fz, r: half + 10 });
    return true;
  }
}
