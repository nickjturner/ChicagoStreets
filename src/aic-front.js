// aic-front.js — the Art Institute's Michigan Avenue front (the 1893 Allerton Building), after the user's photo of it: the
// entrance pavilion under its great pediment — palmettes on the gable's peak and corners, a dentilled cornice, a loggia
// of three arches between four Corinthian columns, a carved relief on the wall either side, the ground floor
// with its three arched doors and a blind arch at each end — and the long wings, blind arcades over square windows under
// their own cornice. Openings are cut right through a skin of stone that stands off the wall behind, so they have real
// depth; their faces are painted, smooth stone with the carving on it (aic-dress.js). The two exhibition banners hang in the loggia's outer arches (aic-banners.js). (The frieze has swags
// where the real one spells the museum's name.)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AIC, aicDress } from './aic-dress.js';
import { archPts, lathe, rectPts, wall } from './facade-kit.js';

const STONE = '#dccfb0', LIGHT = '#e6dbc0', DARK = '#bfb08e', ROOF = '#a9a08c';
const GLASS = '#2c2a34', SHADE = '#3c342f', GLOW = '#ffd48a';

/** The pavilion's arches: centres along the front (m from its middle), and the loggia's opening. */
export const LOGGIA = { pitch: 5.4, w: 4, sill: 8.75, spring: 14, back: -0.42 };

/** A boss: a round face and its rim (no back, it sits on the wall). */
const boss = (r0, r1, n) => mergeGeometries([new THREE.CylinderGeometry(r0, r1, 1, n, 1, true), new THREE.CircleGeometry(r0, n).rotateX(-Math.PI / 2).translate(0, 0.5, 0)]).rotateX(Math.PI / 2);
const ROUNDEL = boss(1, 1.15, 10), BOSS = boss(0.5, 0.6, 7);
const HEAD = new THREE.IcosahedronGeometry(1, 0);
const BASE = lathe([[0.62, 0], [0.62, 0.15], [0.52, 0.22], [0.45, 0.38]], 10), NECK = lathe([[0.385, 0], [0.46, 0.08], [0.385, 0.16]], 10);
const SHAFT = (() => { // fluted: 12 grooves
  const g = new THREE.CylinderGeometry(0.4, 0.46, 1, 24, 1, true), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) if (i % 25 % 2) { p.setX(i, p.getX(i) * 0.86); p.setZ(i, p.getZ(i) * 0.86); }
  return g.translate(0, 0.5, 0);
})();
const BELL = lathe([[0.38, 0], [0.4, 0.5], [0.62, 0.84]], 8);
const LEAF = (r, y, h, n, turn) => mergeGeometries(Array.from({ length: n }, (_, k) => new THREE.ConeGeometry(0.17, h, 4, 1, true).scale(1, 1, 0.5).rotateX(0.32).translate(0, y + h / 2, r).rotateY(((k + turn) / n) * Math.PI * 2)));
const LEAVES = mergeGeometries([LEAF(0.44, 0, 0.52, 8, 0), LEAF(0.5, 0.26, 0.56, 8, 0.5)]);
const URN = lathe([[0.42, 0], [0.24, 0.24], [0.56, 0.48], [1.02, 0.72], [1.22, 1.04], [1.22, 1.14], [0.5, 1.14]], 10);

/** One wing's wall from t0 to t1 (`flat`: the block's ends, their windows and arches painted on, not cut in), its face at n: square windows below, a blind arcade over them, frieze and cornice. */
function arcade(W, t0, t1, n, flat = false) {
  const k = Math.max(1, Math.round((t1 - t0) / AIC.BAY)), p = (t1 - t0) / k, face = n + 0.45, { wing, win } = AIC;
  const run = (region, a, b, c, d, f) => { for (let i = 0; i < k; i++) { const x = t0 + i * p; W.skin(region, (t, y) => [((t - x) / p) * AIC.BAY, y], [[x, a], [x + p, a], [x + p, b], [x, b]], [], null, d); } W.slab([[t0, a], [t1, a], [t1, b], [t0, b]], [], c, d, f, { front: false }); };
  for (let i = 0; i < k; i++) {
    const x = t0 + i * p, t = x + p / 2, head = archPts(t, wing.w, wing.y0, wing.ys, 7);
    W.skin('wing', (u, y) => [((u - x) / p) * AIC.BAY, y], [[x, 0], [x + p, 0], [x + p, 15.5], [x, 15.5]], flat ? [] : [rectPts(t, win.w, win.y0, win.y1), head], flat ? null : n, face, STONE);
    W.skin('gable', (u, y) => [u - x + 2, y + 10], head, [], null, flat ? face + 0.02 : n + 0.05); // the blind arch's back wall
    W.skin('win', (u, y) => [u - t + win.w / 2, y], rectPts(t, win.w, win.y0, win.y1), [], null, flat ? face + 0.02 : n + 0.08);
    W.sill(t - 1.3, t + 1.3, 3.2, 3.6, face, face + 0.18, LIGHT); // the sills
    W.sill(t - 1.5, t + 1.5, 9.0, 9.3, face, face + 0.16, LIGHT);
    W.archivolt(t, wing.w, wing.ys, 0.3, face, face + 0.16, LIGHT, 7, true);
  }
  for (let i = 0; i <= k; i++) { // an impost band across each pier
    const t = t0 + i * p, g = p / 2 - wing.w / 2;
    W.sill(Math.max(t0, t - g), Math.min(t1, t + g), 12.52, 12.82, face, face + 0.18, LIGHT);
  }
  W.box(t0, t1, 0, 1.9, n, face + 0.3, DARK); // the plinth
  W.box(t0, t1, 8.2, 8.8, n, face + 0.35, LIGHT); // the string course
  run('wing', 15.5, 16.4, n, face + 0.16, STONE); // the frieze
  W.cove('dent', t0, t1, 16.4, 16.7, face + 0.16, face + 0.75, 4.2);
  run('wing', 16.7, 17.4, n, face + 1.0, LIGHT); // the cornice
}

/** A palmette (the shell-like finial on a pediment): leaves fanned h tall about (t, y), curls at its foot; `half`: ±1, leaning in from that corner. */
function palmette(W, t, y, h, n0, n1, half = 0) {
  const leaf = (a, L, w) => { const c = Math.cos(a), s = Math.sin(a), P = [[0.12, 0], [0.74, w], [0.97, w * 0.5], [0.97, -w * 0.5], [0.74, -w]]; return P.map(([r, q]) => [t + (c * r - s * q) * L, y + (s * r + c * q) * L]); };
  const fan = half ? [0, 1, 2, 3, 4].map((k) => Math.PI / 2 + half * k * 0.36) : [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((k) => Math.PI / 2 + k * 0.35);
  fan.forEach((a, i) => { const m = half ? i : Math.abs(i - 4); W.slab(leaf(a, h * (1 - 0.1 * m), 0.17), [], n0, n1 + (i % 2 ? 0 : 0.16), LIGHT); });
  W.geo(ROUNDEL, t, y + h * 0.1, n1 + 0.16, LIGHT, { cast: false }, [h * 0.2, h * 0.2, 0.3]);
  for (const sd of half ? [half] : [-1, 1]) W.geo(ROUNDEL, t - sd * h * 0.5, y + h * 0.12, (n0 + n1) / 2 + 0.1, LIGHT, undefined, [h * 0.17, h * 0.17, n1 - n0]);
}

/**
 * The whole front; returns its painted faces, for the caller to draw (a group, over the static stone). F: the entrance pavilion's face, in its middle; hw: half its width; dep: how far it stands out from
 * the wings; t0, t1: the wings' ends; D: the depth of the block behind.
 */
export function aicFront(B, F, { hw, dep, t0, t1, D }) {
  const dress = aicDress(), W = wall(B, F, dress), P = LOGGIA.pitch, back = -dep, fold = (t, y) => [Math.abs(t), y];
  // --- the wings, and the block's two ends in the same dress ---
  arcade(W, t0, -hw + 0.3, back + 0.2);
  arcade(W, hw - 0.3, t1, back + 0.2);
  for (const s of [-1, 1]) {
    const e = s < 0 ? t0 : t1, mid = back + 0.2 - D / 2, x = F.x + F.tx * e + F.nx * mid, z = F.z + F.tz * e + F.nz * mid;
    arcade(wall(B, { x, z, nx: F.tx * s, nz: F.tz * s, tx: F.nx, tz: F.nz }, dress), -D / 2, D / 2 + 0.45, 0, true);
  }
  // --- the pavilion's body, behind its skins ---
  W.box(-hw, hw, 0, 18.4, back - 0.3, -0.5, STONE);
  W.box(-hw, hw, 0, 8.2, -0.5, 0.2, STONE);
  // the ground floor: three arched doors and a blind arch either end
  const G = 1.25, SILL = 2.22, door = [-P, 0, P], blind = [-11.4, 11.4];
  // (a front with an arch in its middle, in two halves about it: the paint is mirrored)
  const halves = (region, x, y0, y1, mid, holes, n0, n1, color) => { for (const s of [-1, 1]) {
    const arc = archPts(0, mid.w, mid.y0, mid.ys, mid.n).slice(1, 2 + mid.n / 2 + 1).map(([t, y]) => [t * s, y]); // its half: foot, springing … crown
    const foot = mid.y0 > y0 ? [[0, y0], [s * x, y0]] : [[s * x, y0]];
    W.skin(region, fold, [...foot, [s * x, y1], [0, y1], ...arc.slice().reverse(), ...(mid.y0 > y0 ? [[0, mid.y0]] : [])], holes(s), null, n1);
  } W.slab(rectPts(0, 2 * x, y0, y1), [archPts(0, mid.w, mid.y0, mid.ys, mid.n), ...holes(-1), ...holes(1)], n0, n1, color, { front: false }); };
  halves('ground', hw + 0.2, 0, 8.2, { ...AIC.door, n: 12 }, (s) => [archPts(s * P, 3, SILL, 5.5), archPts(s * AIC.blind.c, 2.9, 2.9, 5.5)], back, G, STONE);
  for (const t of blind) W.skin('gable', (x, y) => [x - t + 3, y + 16.5], archPts(t, 2.9, 2.9, 5.5), [], null, 0.95); // the blind arches' backs
  for (const t of door) for (const s of [-1, 1]) W.skin('door', (x, y) => [Math.abs(x - t), y], [[t, SILL], ...archPts(0, 3, SILL, 5.5).slice(1, 9).map(([x, y]) => [t + x * s, y])], [], null, 0.3);
  for (const t of [...door, ...blind]) W.slab([[t - 0.24, 6.9], [t + 0.24, 6.9], [t + 0.36, 8.2], [t - 0.36, 8.2]], [], G, G + 0.2, LIGHT, { cast: false }); // the keystones
  for (const t of [-P * 1.5, -P / 2, P / 2, P * 1.5, -hw + 0.7, hw - 0.7]) { W.geo(ROUNDEL, t, 7.15, G + 0.08, LIGHT, { cast: false }, [0.42, 0.52, 0.2]); W.geo(BOSS, t, 7.15, G + 0.2, DARK, { cast: false }, [0.44, 0.6, 0.2]); }
  W.box(-hw - 0.55, hw + 0.55, 8.2, LOGGIA.sill, back, G + 0.4, LIGHT); // the string course
  // the loggia: three arches in a skin set back between the columns, dark behind; a balustrade across each
  const E = P * 1.5 + 0.75, S = 1.0, C = 0.3, top = 16.4;
  halves('loggia', E, LOGGIA.sill, top, { ...AIC.arch, n: 16 }, (s) => [archPts(s * P, LOGGIA.w, LOGGIA.sill + 0.01, LOGGIA.spring, 16)], -0.5, C, STONE);
  for (const t of door) {
    W.slab(archPts(t, LOGGIA.w, LOGGIA.sill, LOGGIA.spring, 16), [], -0.5, LOGGIA.back, SHADE, { cast: false, edges: false });
    W.archivolt(t, LOGGIA.w, LOGGIA.spring, 0.34, C, C + 0.18, LIGHT, 16, true);
    W.box(t - 0.2, t + 0.2, 15.85, top, C, C + 0.42, LIGHT, { cast: false }); // the keystone
    W.box(t - 2, t + 2, 9.16, 9.32, -0.12, 0.14, LIGHT, { cast: false }); // the balustrade's rail and balusters
    for (let k = 0; k < 9; k++) W.rib(t - 1.78 + k * 0.445 - 0.08, t - 1.78 + k * 0.445 + 0.08, LOGGIA.sill, 9.16, -0.08, 0.1, LIGHT, { cast: false });
  }
  // the middle arch: a tall window, lit from inside after dark
  W.slab(archPts(0, 3.4, 9.4, LOGGIA.spring, 12), [], LOGGIA.back, LOGGIA.back + 0.16, GLASS, { cast: false, lit: GLOW, edges: false });
  for (const x of [-0.6, 0.6]) W.box(x - 0.05, x + 0.05, 9.4, 15.5, LOGGIA.back + 0.16, LOGGIA.back + 0.32, SHADE, { cast: false });
  for (const y of [11.6, 13.9]) W.box(-1.7, 1.7, y - 0.05, y + 0.05, LOGGIA.back + 0.16, LOGGIA.back + 0.32, SHADE, { cast: false });
  // the four columns, on plinths, their capitals under the frieze
  for (const t of [-1.5, -0.5, 0.5, 1.5].map((k) => k * P)) {
    W.box(t - 0.68, t + 0.68, LOGGIA.sill, 9.0, C - 0.2, 1.36, LIGHT);
    W.geo(BASE, t, 9.0, 0.66, LIGHT);
    W.geo(SHAFT, t, 9.38, 0.66, LIGHT, undefined, [1, 5.9, 1]);
    W.geo(NECK, t, 15.24, 0.66, LIGHT);
    W.geo(BELL, t, 15.36, 0.66, DARK);
    W.geo(LEAVES, t, 15.36, 0.66, LIGHT);
    for (const sd of [-1, 1]) W.geo(ROUNDEL, t + sd * 0.52, 16.06, 1.12, LIGHT, { cast: false }, [0.17, 0.17, 0.2]); // the volutes
    W.box(t - 0.66, t + 0.66, 16.2, top, C, 1.3, LIGHT);
  }
  // the walls either side: a course across, over it the relief of robed figures (painted) in its frame
  for (const s of [-1, 1]) {
    const [a, b] = s < 0 ? [-hw, -E] : [E, hw], m = (a + b) / 2, h = 2.2;
    W.skin('side', (t, y) => [Math.abs(t) - E, y], [[a, LOGGIA.sill], [b, LOGGIA.sill], [b, top], [a, top]], [], -0.5, S, STONE);
    W.box(a - (s < 0 ? 0.15 : 0), b + (s > 0 ? 0.15 : 0), 13.4, 13.75, -0.5, S + 0.2, LIGHT, { cast: false });
    W.box(a, b, LOGGIA.sill, 9.4, -0.5, S + 0.18, LIGHT, { cast: false });
    W.skin('relief', (t, y) => [t - m + h, y - 14.12], [[m - h, 14.12], [m + h, 14.12], [m + h, 14.12 + AIC.RH], [m - h, 14.12 + AIC.RH]], [], S, S + 0.16, LIGHT, { cast: false });
  }
  // --- the entablature and the pediment ---
  const strip = (region, x, y0, y1, n0, n1, color, opts) => { for (const [a, b] of [[-x, 0], [0, x]]) W.skin(region, fold, [[a, y0], [b, y0], [b, y1], [a, y1]], [], n0, n1, color, opts); };
  strip('frieze', hw, top, 17.8, -0.5, 1.3, STONE);
  W.cove('dent', -hw, hw, 17.8, 18.15, 1.32, 2.0, 4.2);
  W.box(-hw, hw, 17.8, 18.15, -0.5, 1.3, STONE);
  const X = hw + 1.05, Y = 18.8, A = 25, N1 = 2.3, sl = (A - Y) / X, d = 1.0; // (its half-width, foot, peak, face and slope)
  strip('cornice', X, 18.15, Y, back - 0.6, N1, LIGHT); // the cornice
  for (const s of [-1, 1]) W.skin('gable', fold, [[0, Y], [s * (X - 0.4), Y], [0, A - 0.4 * sl]], [], null, 1.3); // the tympanum
  W.slab([[-X, Y], [-X + (d * 1.1) / sl, Y], [0, A - d * 1.1], [X - (d * 1.1) / sl, Y], [X, Y], [X, Y + 0.12], [0, A + 0.12], [-X, Y + 0.12]], [], 0, N1, LIGHT); // the raking cornice
  W.slab([[-X + (d * 1.1) / sl, Y], [-X + (d * 1.65) / sl, Y], [0, A - d * 1.65], [X - (d * 1.65) / sl, Y], [X - (d * 1.1) / sl, Y], [0, A - d * 1.1]], [], 1.3, 1.75, DARK, { cast: false }); // the shaded band under it
  for (const s of [-1, 1]) for (let k = 1; k < 19; k++) { // brackets up the rake
    const t = k * 0.8, y = A - d * 1.1 - t * sl, w = 0.2;
    if (y - 0.5 > Y) W.slab([[s * (t - w), y + w * sl], [s * (t + w), y - w * sl], [s * (t + w), y - w * sl - 0.34], [s * (t - w), y + w * sl - 0.34]], [], 1.3, 2.05, LIGHT, { cast: false });
  }
  W.slab([[-X, Y], [X, Y], [X, Y + 0.12], [0, A + 0.12], [-X, Y + 0.12]], [], back - 9, 0, ROOF); // the gable roof running back
  W.box(-0.95, 0.95, A - 0.3, A + 0.45, 0.7, 2.0, LIGHT); // the palmettes, on their blocks
  palmette(W, 0, A + 0.45, 2.3, 1.0, 1.6);
  for (const s of [-1, 1]) { W.box(s * (X - 0.55) - 0.55, s * (X - 0.55) + 0.55, Y, Y + 0.75, 0.7, 2.0, LIGHT); palmette(W, s * (X - 0.1), Y + 0.75, 1.6, 1.0, 1.6, s); }
  return dress.build();
}

/**
 * The broad stair down to the avenue: from the doors' sill out to `out` m, `w` wide at its foot, and the four stone
 * pedestals on it, each with a bowl of tall grass.
 */
export function aicStair(B, F, { w, out }) {
  const W = wall(B, F), base = 0.42, steps = 9, rise = 0.2, land = 2.9;
  // (the forecourt lawns stand 0.35 m proud of the street, so the stair rises from a plinth at that height)
  W.box(-w / 2 - 0.3, w / 2 + 0.3, 0, base, 0, out + 0.6, '#cfc4a8');
  for (let k = 0; k < steps; k++) W.box(-w / 2 + k * 0.2, w / 2 - k * 0.2, 0, base + (k + 1) * rise, 0, out - (k * (out - land)) / (steps - 1), k % 2 ? '#e3d9c2' : '#d6cab0');
  for (const t of [-14.6, -8.1, 8.1, 14.6]) {
    const n = 3.3;
    W.box(t - 1.15, t + 1.15, 0, 1.9, n - 1.15, n + 1.15, DARK);
    W.box(t - 0.95, t + 0.95, 1.9, 3.3, n - 0.95, n + 0.95, STONE);
    W.box(t - 1.15, t + 1.15, 3.3, 3.55, n - 1.15, n + 1.15, LIGHT);
    W.geo(URN, t, 3.55, n, LIGHT);
    for (let k = 0; k < 12; k++) { // the grass: blades arching out of the bowl
      const a = (k / 12) * Math.PI * 2, r = k % 2 ? 0.5 : 0.95, g = new THREE.ConeGeometry(0.26, 1.35, 3, 1, true).translate(0, 0.62, 0).rotateZ(-r).rotateY(a);
      W.geo(g, t + Math.cos(a) * 0.35, 4.6, n - Math.sin(a) * 0.35, k % 3 ? '#5f8f3e' : '#4b7a36', { cast: false });
      g.dispose();
    }
    W.geo(HEAD, t, 4.8, n, '#4b7a36', undefined, [0.8, 0.6, 0.8]);
  }
}
