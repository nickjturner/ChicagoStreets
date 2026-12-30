// museum-banner-scenes.js — the sets for the Art Institute's two entrance banners (src/aic-banners.js), built in the game
// itself and photographed by scripts/museum-banners.mjs: the couple with the pitchfork before their white farmhouse
// (after Grant Wood, 1930), played by the game's own people, and the vase of sunflowers (after Van Gogh, 1888).
// Each set is a group facing +z, framed 1 m wide × 2.17 m tall (FRAME): the scene's own metres, y from its foot.
import * as THREE from 'three';
import { PartBuilder } from '/src/car.js';
import { buildPerson } from '/src/people.js';
import { limb } from '/src/easter-eggs.js';
import { vehicleMaterial, getGradientMap } from '/src/materials.js';

export const FRAME = { w: 1, h: 2.17 };

const flat = (w, h, color, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color })); m.position.set(x, y, z); return m; };
const mesh = (pb, mat = vehicleMaterial()) => { const m = new THREE.Mesh(pb.build().geometry, mat); m.castShadow = true; m.receiveShadow = true; return m; };
const toon = (color, extra = {}) => new THREE.MeshToonMaterial({ color, gradientMap: getGradientMap(), ...extra });
const ellipse = (cx, cy, rx, ry, n = 14) => Array.from({ length: n }, (_, k) => [cx + Math.cos((k / n) * Math.PI * 2) * rx, cy + Math.sin((k / n) * Math.PI * 2) * ry]);
/** A seeded random stream, so a re-shoot is the same picture. */
const seeded = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// --- the couple with the pitchfork --------------------------------------------------------------------------------------
function farmer() {
  const pb = buildPerson({ lod: 0, sex: 'm', style: 'suit', coat: '#23252f', legs: '#6f93ba', shirt: '#f4f0e2', tie: '#f4f0e2', skin: '#dba27c', hair: '#4a3c34', hairStyle: 'bald', hat: false, face: 'long', height: 1.05, seed: 3, arms: { '-1': { to: [-0.2, 1.05, 0.25], pole: [-1, -0.3, -0.35] }, 1: 'down' } });
  const f = pb.fig, H = f.head, paint = (pts, c, lift = 0.004) => f.paint(pb, pts, c, { lift });
  const rect = (x0, x1, y0, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  // the jacket open on the collarless shirt and the bib of the overalls
  paint(rect(-0.078, 0.078, 1.1, 1.5), '#f4f0e2', 0.005);
  for (const x of [-0.05, -0.028, 0.028, 0.05]) paint(rect(x - 0.003, x + 0.003, 1.26, 1.44), '#8fb59a', 0.0055);
  paint(rect(-0.085, 0.085, 0.8, 1.24), '#6f93ba', 0.0065);
  paint(rect(-0.085, 0.085, 1.222, 1.24), '#4e6f96', 0.008);
  paint(rect(-0.055, 0.055, 1.05, 1.17), '#8aabd0', 0.008); // the bib's pocket
  paint(rect(-0.055, 0.055, 1.158, 1.17), '#4e6f96', 0.0095);
  for (const y of [1.3, 1.385]) paint(ellipse(0, y, 0.008, 0.008, 8), '#b9a27a', 0.007);
  const k = f.k / 0.86; // the shirt's collar band, buttoned with a brass stud
  pb.box(0, 1.452 * k, 0.076, 0.056, 0.05, 0.03, '#f4f0e2');
  pb.box(0, 1.452 * k, 0.093, 0.012, 0.012, 0.006, '#c79a3a');
  const g = new THREE.Group();
  // the pitchfork, upright in his fist: the ash handle, the ferrule, three long tines
  const h = f.hands[-1], x = h[0], z = h[2] + 0.004, y0 = 1.2, fk = new PartBuilder(), steel = '#aeb6c2';
  limb(fk, [x, 0, z], [x, y0 - 0.06, z], [0.03, 0.03], [0.027, 0.027], '#9a6236');
  limb(fk, [x, y0 - 0.1, z], [x, y0, z], [0.034, 0.034], [0.026, 0.026], '#6d7480');
  for (let k = 0; k < 4; k++) limb(fk, [x - 0.02, h[1] + 0.034 - k * 0.021, z + 0.012], [x + 0.022, h[1] + 0.03 - k * 0.021, z + 0.02], [0.021, 0.02], [0.019, 0.018], '#dba27c'); // his fingers round it
  const W = 0.088, R = 0.06, top = 1.55, bow = [[0, 0]];
  for (let k = 0; k <= 5; k++) { const a = (k / 5) * (Math.PI / 2); bow.push([W - R + Math.sin(a) * R, R - Math.cos(a) * R]); }
  bow.push([W, top - y0]);
  for (const s of [-1, 1]) for (let k = 0; k + 1 < bow.length; k++) { const t = k + 2 === bow.length ? 0.007 : 0.015; limb(fk, [x + s * bow[k][0], y0 + bow[k][1], z], [x + s * bow[k + 1][0], y0 + bow[k + 1][1], z], [0.015, 0.015], [t, t], steel); }
  limb(fk, [x, y0 - 0.01, z], [x, top + 0.01, z], [0.016, 0.016], [0.007, 0.007], steel);
  g.add(mesh(pb), mesh(fk));
  // his round wire glasses
  const wire = toon('#4c4a4e');
  for (const s of [-1, 1]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.0026, 6, 24), wire); r.position.set(s * 0.034, H.eye - 0.002, H.face + 0.012); r.rotation.y = s * 0.22; g.add(r); }
  const br = new PartBuilder();
  limb(br, [-0.009, H.eye + 0.002, H.face + 0.018], [0.009, H.eye + 0.002, H.face + 0.018], [0.004, 0.004], [0.004, 0.004], '#4c4a4e');
  for (const s of [-1, 1]) limb(br, [s * 0.059, H.eye, H.face + 0.006], [s * 0.084, H.eye + 0.002, 0], [0.004, 0.004], [0.004, 0.004], '#4c4a4e');
  g.add(mesh(br));
  return g;
}
function daughter() {
  const pb = buildPerson({ lod: 0, sex: 'f', style: 'dress', coat: '#7a4526', sleeve: 'long', cuff: '#23252f', sleeveBands: [{ u0: 0, u1: 0.94, color: '#23252f' }], skin: '#eab694', hair: '#d9a94e', hairStyle: 'long', hat: false, height: 0.985, seed: 8, arms: 'down' });
  const f = pb.fig, paint = (pts, c, lift = 0.004) => f.paint(pb, pts, c, { lift });
  // the black dress over the apron's scooped neck, edged with white rickrack; the apron's little ringed dots
  const scoop = (t) => [t * 0.17, 1.27 + 0.13 * t * t];
  const edge = Array.from({ length: 15 }, (_, k) => scoop(-1 + (k * 2) / 14));
  for (let k = 0; k + 1 < edge.length; k++) paint([edge[k], edge[k + 1], [edge[k + 1][0], 1.48], [edge[k][0], 1.48]], '#23252f');
  for (let k = 0; k < 26; k++) { const a = scoop(-1 + (k * 2) / 26), b = scoop(-1 + ((k + 1) * 2) / 26), za = k % 2 ? 0.006 : -0.006; paint([[a[0], a[1] - 0.005 + za], [b[0], b[1] - 0.005 - za], [b[0], b[1] + 0.005 - za], [a[0], a[1] + 0.005 + za]], '#f6f0e0', 0.006); }
  for (let r = 0; r < 9; r++) for (let c = -3; c <= 3; c++) { const x = (c + (r % 2 ? 0.5 : 0)) * 0.05, y = 1.25 - r * 0.052; if (Math.abs(x) < 0.15 && y > 0.88 && y < scoop(x / 0.17)[1] - 0.025) paint(ellipse(x, y, 0.0055, 0.0055, 8), '#e8b878', 0.005); }
  const k = f.k / 0.86, SK = [[0.52, 0.205, 0.172], [0.72, 0.198, 0.152], [0.9, 0.17, 0.125]]; // (and on down the skirt)
  for (let r = 0; r < 7; r++) for (let c = -3; c <= 3; c++) {
    const x = (c + (r % 2 ? 0.5 : 0)) * 0.05, y = 0.855 - r * 0.052, i = y > 0.72 ? 1 : 0, t = (y - SK[i][0]) / (SK[i + 1][0] - SK[i][0]);
    const a = (SK[i][1] + (SK[i + 1][1] - SK[i][1]) * t) * f.g, b = (SK[i][2] + (SK[i + 1][2] - SK[i][2]) * t) * f.df, z = b * (1 - Math.abs(x / a) ** 2.4) ** (1 / 2.4) + 0.008, E = ellipse(x, y * k, 0.0055, 0.0055, 8);
    if (y > 0.54 && Math.abs(x) < 0.16) for (let q = 1; q < 7; q++) pb.tri([...E[0], z], [...E[q], z], [...E[q + 1], z], '#e8b878');
  }
  // the white collar, the cameo at her throat
  for (const s of [-1, 1]) paint([[0, 1.445], [s * 0.05, 1.475], [s * 0.1, 1.44], [s * 0.066, 1.375]], '#fbf7ec', 0.007);
  paint(ellipse(0, 1.41, 0.017, 0.022), '#8a3f1e', 0.009);
  paint(ellipse(0, 1.41, 0.012, 0.017), '#e58a4a', 0.0105);
  paint(ellipse(0.001, 1.412, 0.006, 0.01, 10), '#fbe6cc', 0.012);
  const g = new THREE.Group();
  g.add(mesh(pb));
  return g;
}
function farmhouse() {
  const pb = new PartBuilder(), white = '#f4efdc', shade = '#cfc8b4', trim = '#fffbee', roof = '#8a6a5a', dark = '#3b4152';
  const face = (pts, z, c) => { for (let i = 1; i + 1 < pts.length; i++) pb.tri([...pts[0], z], [...pts[i], z], [...pts[i + 1], z], c); };
  // the gable end: board and batten under a steep roof
  const X = 0, HW = 0.36, E = 1.76, P = 2.36, Z = 0;
  face([[X - HW, E - 0.3], [X + HW, E - 0.3], [X + HW, E], [X, P], [X - HW, E]], Z, white);
  for (let x = -0.32; x <= 0.33; x += 0.064) { const yt = P - (Math.abs(x) / HW) * (P - E) - 0.03; pb.box(X + x, (E - 0.3 + yt) / 2, Z + 0.006, 0.011, yt - E + 0.3, 0.012, shade); }
  for (const s of [-1, 1]) { limb(pb, [X, P + 0.012, Z + 0.03], [X + s * (HW + 0.05), E - 0.07, Z + 0.03], [0.04, 0.07], [0.04, 0.07], trim); limb(pb, [X, P + 0.045, Z], [X + s * (HW + 0.075), E - 0.075, Z], [0.03, 0.15], [0.03, 0.15], roof); }
  limb(pb, [X, P, Z], [X, P + 0.13, Z], [0.009, 0.009], [0.006, 0.006], dark); // the lightning rod, its glass ball
  pb.box(X, P + 0.1, Z, 0.024, 0.024, 0.024, '#4f9fb8');
  // the pointed Gothic window: its trim, the dark glass, the tracery
  const arch = (w, y0, ys, yt) => { const L = [], n = 7; for (let k = 0; k <= n; k++) { const t = ((k / n) * Math.PI) / 3; L.push([w * (2 * Math.cos(t) - 1), ys + ((yt - ys) * Math.sin(t)) / Math.sin(Math.PI / 3)]); } return [[-w, y0], [w, y0], ...L, ...L.slice(0, -1).reverse().map(([x, y]) => [-x, y])]; };
  const at = (pts, z, c) => { const m = [0, 1.9]; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; pb.tri([X + m[0], m[1], z], [X + a[0], a[1], z], [X + b[0], b[1], z], c); } };
  at(arch(0.1, 1.77, 1.97, 2.175), Z + 0.026, trim);
  at(arch(0.078, 1.79, 1.97, 2.14), Z + 0.034, dark);
  pb.box(X, 1.89, Z + 0.038, 0.012, 0.2, 0.01, trim);
  pb.box(X, 1.93, Z + 0.038, 0.156, 0.012, 0.01, trim);
  for (const s of [-1, 1]) limb(pb, [X, 1.98, Z + 0.04], [X + s * 0.045, 2.06, Z + 0.04], [0.012, 0.01], [0.012, 0.01], trim);
  pb.box(X, 1.765, Z + 0.04, 0.23, 0.02, 0.03, trim);
  // the porch: its roof across the front, posts, the wall and windows behind
  pb.quad([-0.72, 1.56, 0.2], [0.46, 1.56, 0.2], [0.42, 1.72, 0.01], [-0.66, 1.72, 0.01], roof);
  pb.box(-0.13, 1.545, 0.2, 1.2, 0.035, 0.03, trim);
  pb.box(-0.14, 1.0, -0.02, 1.08, 1.1, 0.02, white);
  for (let x = -0.6; x < 0.4; x += 0.064) pb.box(x, 1.05, -0.004, 0.009, 1.0, 0.012, shade);
  for (const x of [-0.46, 0.0]) { pb.box(x, 1.3, 0.006, 0.18, 0.34, 0.02, trim); pb.box(x, 1.3, 0.014, 0.145, 0.305, 0.02, dark); pb.box(x, 1.3, 0.022, 0.01, 0.3, 0.02, trim); pb.box(x, 1.3, 0.022, 0.145, 0.01, 0.02, trim); }
  for (const x of [-0.62, 0.2, 0.42]) pb.box(x, 1.05, 0.19, 0.026, 1.0, 0.026, trim);
  // the red barn off to the right
  pb.box(0.72, 1.2, -0.3, 0.42, 0.9, 0.3, '#b8463a');
  for (let x = 0.53; x < 0.92; x += 0.05) pb.box(x, 1.2, -0.146, 0.008, 0.9, 0.01, '#8f332c');
  pb.quad([0.48, 1.6, -0.12], [0.96, 1.6, -0.12], [0.96, 1.84, -0.32], [0.54, 1.84, -0.32], '#8d7468');
  return mesh(pb);
}
export function pitchfork() {
  const g = new THREE.Group();
  g.add(flat(6, 1.6, '#eef0cf', 0, 1.4, -2.6), flat(6, 0.42, '#d3e8d6', 0, 2.3, -2.55), flat(6, 1.6, '#a9d6de', 0, 3.3, -2.5)); // the sky in flat bands
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(8, 5).rotateX(-Math.PI / 2), toon('#7fae55')); lawn.position.set(0, 0.35, -1.6); g.add(lawn);
  for (const [x, y, r, c] of [[-0.62, 1.7, 0.24, '#5f9a4a'], [-0.4, 1.78, 0.2, '#6fae52'], [-0.85, 1.8, 0.22, '#6fae52'], [0.44, 1.6, 0.15, '#6fae52'], [0.58, 1.68, 0.17, '#5f9a4a']]) { const t = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 18), toon(c)); t.position.set(x, y, -2.1); g.add(t); }
  const house = farmhouse(); house.position.set(-0.08, -0.13, -1.4); house.scale.setScalar(1.12); g.add(house);
  const man = farmer(); man.position.set(0.2, 0, 0); g.add(man);
  const her = daughter(); her.position.set(-0.23, 0, -0.17); her.rotation.y = 0.24; g.add(her);
  return { group: g, y0: 0.42 };
}

// --- the sunflowers -----------------------------------------------------------------------------------------------------
const YELLOWS = ['#ffcf2e', '#f7b71d', '#ffdc55', '#eea51a'], OCHRES = ['#d98f1c', '#c67a17', '#e6a527'], GREENS = ['#4f8f3a', '#6aa845', '#3c7a42'];
/**
 * A sunflower's head into `pb` at p, facing d, R to its petals' tips. 'open': a ring or two of petals round a seeded
 * disc; 'pom': a double one, all short petals round a green eye; 'droop': petals fallen forward off a nodding head.
 */
function bloom(pb, p, d, R, kind, rnd) {
  const D = new THREE.Vector3(...d).normalize(), U = new THREE.Vector3(0, 1, 0).addScaledVector(D, -D.y).normalize(), V = new THREE.Vector3().crossVectors(D, U);
  const at = (a, r, h) => { const c = Math.cos(a) * r, s = Math.sin(a) * r; return [p[0] + U.x * c + V.x * s + D.x * h, p[1] + U.y * c + V.y * s + D.y * h, p[2] + U.z * c + V.z * s + D.z * h]; };
  const petal = (a, r0, h0, r1, h1, w, c) => { // a kite folded along its rib
    const rm = r0 + (r1 - r0) * 0.45, hm = h0 + (h1 - h0) * 0.45 + 0.004, B = at(a, r0, h0), T = at(a, r1, h1), M = at(a, rm, hm + w * 0.25), L = at(a - w / rm, rm, hm - w * 0.12), Q = at(a + w / rm, rm, hm - w * 0.12);
    pb.tri(B, L, M, c); pb.tri(L, T, M, c); pb.tri(B, M, Q, c); pb.tri(M, T, Q, c);
  };
  const dome = (r, h0, h1, c, n = 18, rings = 4) => { for (let k = 0; k < rings; k++) { const a0 = (k / rings) * (Math.PI / 2), a1 = ((k + 1) / rings) * (Math.PI / 2); for (let i = 0; i < n; i++) { const t0 = (i / n) * Math.PI * 2, t1 = ((i + 1) / n) * Math.PI * 2, f = (t, q) => at(t, r * Math.cos(q), h0 + (h1 - h0) * Math.sin(q)); if (k + 1 === rings) pb.tri(f(t0, a0), f(t0, a1), f(t1, a0), c); else pb.quad(f(t0, a0), f(t0, a1), f(t1, a1), f(t1, a0), c); } } };
  const pick = (A) => A[Math.floor(rnd() * A.length)];
  if (kind === 'pom') {
    dome(R * 0.8, -R * 0.15, R * 0.42, '#b86f16');
    for (let k = 0; k < 7; k++) { const q = (k / 7) * 1.25, n = Math.round(26 * Math.cos(q)) + 3; for (let i = 0; i < n; i++) { const a = ((i + (k % 2) / 2) / n) * Math.PI * 2 + rnd() * 0.08, r = R * 0.72 * Math.cos(q), h = R * 0.42 * Math.sin(q); petal(a, r, h, r + R * (0.28 - 0.1 * (k / 7)), h + R * (0.02 + 0.16 * Math.sin(q)), R * 0.09, k < 1 ? pick(YELLOWS) : pick(OCHRES)); } }
    dome(R * 0.2, R * 0.4, R * 0.56, '#7fa838', 12, 2);
    return;
  }
  for (let i = 0; i < 13; i++) petal(((i + 0.5) / 13) * Math.PI * 2, R * 0.35, -0.012, R * (0.72 + rnd() * 0.16), -0.02 - rnd() * 0.02, R * 0.09, pick(GREENS)); // the green sepals behind
  for (const [n, k, lift] of [[17, 1, 0], [15, 0.86, 0.01]]) for (let i = 0; i < n; i++) {
    const a = ((i + lift * 50) / n) * Math.PI * 2 + (rnd() - 0.5) * 0.12, len = R * k * (0.9 + rnd() * 0.16);
    if (kind === 'droop') petal(a, R * 0.42, lift, len * 0.86, R * (0.24 + rnd() * 0.3) + lift, R * 0.13, pick(YELLOWS)); else petal(a, R * 0.4, lift, len, R * (rnd() * 0.14 - 0.02) + lift, R * 0.14, pick(YELLOWS));
  }
  dome(R * 0.5, 0, R * 0.17, '#c9641c');
  dome(R * 0.34, R * 0.1, R * 0.24, '#6e3a1a');
  dome(R * 0.14, R * 0.2, R * 0.29, '#a8b23e', 12, 2);
}
export function sunflowers() {
  const g = new THREE.Group(), rnd = seeded(1888), pb = new PartBuilder(), st = new PartBuilder(), Z = -0.05;
  g.add(flat(6, 6, '#fbeea2', 0, 1.5, -1.2));
  const TABLE = 0.42, table = new THREE.Mesh(new THREE.BoxGeometry(6, 1, 1.4), toon('#dfa62c')); table.position.set(0, TABLE - 0.5, -0.35); g.add(table);
  g.add(flat(6, 0.016, '#3f74b8', 0, TABLE + 0.008, -1.06)); // the blue line along the table's far edge
  // the earthenware vase: glazed yellow above, cream below, a blue line between
  const prof = [[0.115, 0], [0.13, 0.015], [0.205, 0.2], [0.222, 0.29], [0.218, 0.37], [0.185, 0.45], [0.135, 0.5], [0.135, 0.53], [0.15, 0.545]].map(([r, y]) => new THREE.Vector2(r, y));
  const cut = 3, lathe = (pts, c) => { const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 48), toon(c, { side: THREE.DoubleSide })); m.position.set(0, TABLE, 0); m.castShadow = m.receiveShadow = true; g.add(m); };
  lathe(prof.slice(0, cut + 1), '#fbe7ad'); lathe(prof.slice(cut), '#efa928');
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.2225, 0.006, 8, 48).rotateX(Math.PI / 2), toon('#3f74b8')); band.position.set(0, TABLE + 0.29, 0); g.add(band);
  // the bunch, back to front: [x, y, z, facing x, facing y, R, kind]
  const neck = [0, TABLE + 0.5, 0], B = [
    [0.07, 2.13, -0.16, 0.05, 0.12, 0.16, 'pom'], [-0.21, 2.0, -0.14, -0.2, 0.15, 0.165, 'open'], [0.31, 1.88, -0.12, 0.35, 0.1, 0.15, 'droop'],
    [-0.02, 1.8, -0.04, 0, 0.1, 0.165, 'open'], [-0.33, 1.71, -0.06, -0.35, 0.05, 0.14, 'pom'], [0.2, 1.62, 0.0, 0.15, 0.05, 0.155, 'pom'],
    [-0.15, 1.52, 0.04, -0.1, 0, 0.165, 'pom'], [0.36, 1.43, 0.0, 0.4, -0.05, 0.13, 'open'], [0.08, 1.35, 0.1, 0.08, 0, 0.17, 'open'],
    [-0.33, 1.32, 0.05, -0.4, -0.1, 0.15, 'open'], [-0.1, 1.12, 0.14, -0.08, -0.05, 0.16, 'pom'], [0.2, 1.09, 0.14, 0.2, -0.15, 0.14, 'pom'], [-0.35, 0.98, 0.08, -0.4, -0.5, 0.11, 'droop'], [0.38, 0.95, 0.08, 0.45, -0.45, 0.12, 'droop'],
  ];
  for (const [x, y, z, fx, fy, R, kind] of B) {
    const P = [x, y, z + Z], back = [x - fx * 0.05, y - 0.03, z + Z - 0.04], mid = [x * 0.6, (y + neck[1]) / 2 + 0.04, (z + Z) * 0.6 - 0.05];
    let a = [x * 0.12, neck[1], -0.02];
    for (let k = 1; k <= 6; k++) { const t = k / 6, q = [0, 1, 2].map((i) => (1 - t) ** 2 * [x * 0.12, neck[1], -0.02][i] + 2 * t * (1 - t) * mid[i] + t * t * back[i]); limb(st, a, q, [0.017, 0.017], [0.017, 0.017], GREENS[0]); a = q; }
    bloom(pb, P, [fx, fy, 1], R, kind, rnd);
  }
  // a few leaves off the stems
  for (const [x, y, z, a, L] of [[-0.2, 1.68, -0.1, 2.6, 0.2], [0.16, 1.95, -0.16, 0.5, 0.17], [0.22, 1.27, 0.02, -0.3, 0.2], [-0.2, 1.24, 0.0, 3.5, 0.18], [0.02, 0.97, 0.2, -0.9, 0.16]]) {
    const u = [Math.cos(a), Math.sin(a)], n = [-u[1], u[0]], P = (s, w, h) => [x + u[0] * s * L + n[0] * w * L, y + u[1] * s * L + n[1] * w * L, z + h], c = GREENS[1];
    const rib = [P(0, 0, 0), P(0.4, 0, 0.03), P(1, 0, 0)];
    for (const w of [-0.26, 0.26]) { pb.tri(rib[0], P(0.35, w, 0), rib[1], c); pb.tri(P(0.35, w, 0), rib[2], rib[1], c); }
  }
  g.add(mesh(pb, new THREE.MeshToonMaterial({ vertexColors: true, side: THREE.DoubleSide, gradientMap: getGradientMap() })), mesh(st));
  return { group: g, y0: 0.18 };
}
