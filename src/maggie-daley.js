// maggie-daley.js — Maggie Daley Park, between Columbus Drive and Lake Shore Drive, kept simple: the snaking steel-clad
// footbridge over Columbus from Millennium Park, the skating ribbon round its climbing rocks, a small mini golf course, the
// play garden's two towers and rope bridge, and trees, benches and lamps along the walks. Routes and outlines are
// OpenStreetMap's; the looks are from photos. The mini golf's nine greens and its windmill are made up.
// The bake laid one big lawn over the whole park, hiding the lawns and winding walks under it: prepMaggieDaley takes it off.
// The footbridge can be driven end to end: a deck of its own (roads.js addPath), from the terrace by the Pritzker, through a
// gap in its wall, to the park's walks. Cars pass under it over Columbus; where it is too low for that, its sides are solid.
import * as THREE from 'three';
import { GEO, place } from './builder.js';
import { WINTER } from './calendar.js';
import { Crowd } from './crowd.js';
import { SLAB_H as S, inRing, mulberry32 } from './mapData.js';
import { bench, lamp } from './navy-pier.js';
import { stop, strolls } from './park-crowds.js';
import { groundAt } from './terrain.js';
import { treeAt } from './trees.js';

const BOX = { x0: 470, x1: 722, z0: 160, z1: 530 };
const STEEL = '#d3d8de', STEEL_DK = '#b4bbc4', WOOD = '#a98a63', CONCRETE = '#c9c5bd', ORANGE = '#e0702c', TIMBER = '#9a7a55', IRON = '#4a5058', GREY = '#a7abb0';
const ICE = WINTER ? '#a5d8ee' : '#c3d3dc', RIM = '#f0efec', GREEN = WINTER ? '#dfe9e2' : '#3fa653', EDGE = '#e9dfc9', SEA = '#3f8fa6', TEAL = '#4fa59a', LIME = '#a9bd58';
const NORTH_LAWN = [[547.2, 484.5], [598.5, 483.2], [663.3, 482.2], [664.3, 519], [547.6, 519.4]]; // (the old mini golf site by Monroe, bare paving in the bake)
// lawns the bake lacks: round the footbridge's bends, and down the middle of the formal garden
const MORE_LAWNS = [[[483.5, 319], [500, 322], [512, 314], [530, 312], [545, 321], [545.5, 344], [540, 351.5], [524, 356], [505, 361], [489, 355], [483.5, 341]], [[725.5, 234], [736, 234], [736, 281], [725.5, 281]]];
const GOLF = [[526.9, 375.3], [526.6, 364.2], [521, 364.4], [517.6, 368.9], [509.8, 366.1], [502.1, 373.3], [501.9, 380.5], [493.7, 385.5], [494.2, 393.6], [498.4, 397], [494.4, 412.5], [498.7, 421.3], [507.6, 423.2], [512.6, 429.1], [518.7, 421.7], [519.8, 413.7], [516.3, 406], [508.2, 399.3], [506.5, 393.7], [507.8, 387.7], [512, 382.8], [520.1, 381], [527.8, 385.1], [536.8, 393.1], [546.7, 395.5], [558.1, 391.2], [554.3, 387.1], [546.6, 390.6], [537.7, 387.5], [531.8, 381.7]];

const mid = (o) => [o.reduce((a, p) => a + p[0], 0) / o.length, o.reduce((a, p) => a + p[1], 0) / o.length];
const inPark = (o) => { const [x, z] = mid(o); return x > BOX.x0 && x < BOX.x1 && z > BOX.z0 && z < BOX.z1; };

export function prepMaggieDaley(map) {
  const cover = map.parks.find((p) => p.name === 'Grant Park' && inRing(600, 245, p.outer) && inRing(520, 480, p.outer) && inRing(700, 200, p.outer));
  if (!cover) return; // (not this map)
  cover.standing = [[745, 100], [1000, 100], [1000, 560], [745, 560]]; // (its trees by the tennis courts, on Peanut Park's own lawn, stay)
  cover.phantom = cover.asBuilt = true; // (it still takes its turn of the tree scatter: city.js buildTrees)
  for (const outer of [NORTH_LAWN, ...MORE_LAWNS]) map.parks.push({ outer, holes: [], name: 'Maggie Daley Park', bare: true });
  map.noLamps = [[466.8, 325, 4], [479.5, 325.4, 4]]; // (Columbus's street lights taller than the footbridge's deck over them)
  map.maggieDaley = true;
}

export function buildMaggieDaley(ctx) {
  if (!ctx.map.maggieDaley) return;
  const spots = []; // where people stop: [x, z, the way they face]
  const P = { ...ctx, y: (x, z) => ctx.surface.heightAt(x, z), person: (x, z, rot) => spots.push([x, z, rot]) };
  footbridge(P); ribbon(P, ctx); golf(P); playGarden(P); vents(P); planting(P); walks(ctx, spots);
}

// --- the footbridge ---------------------------------------------------------------------------------------------------
const BRIDGE = [[417.9, 411.2], [420.3, 411.1], [422.7, 410], [424.9, 407.6], [426.6, 404.4], [427.3, 401.2], [427.1, 398.4], [425.9, 395.1], [422.4, 389.5], [421.1, 385.9], [421, 382.1], [422, 378.9], [424.8, 375.7], [427.9, 373.1], [430.3, 369.8], [431.4, 366.2], [431.2, 362.8], [429.4, 357.1], [429.1, 353.1], [429.5, 348.7], [430.8, 344.5], [432.8, 340.7], [436.3, 335.4], [440.3, 332.1], [445.2, 328.8], [449.8, 326.5], [455, 325.2], [460.8, 324.4], [467.5, 324.3], [475.3, 325.5], [481.5, 328], [487.5, 331.6], [493.4, 336.7], [496, 340.5], [500.2, 347.8], [502.5, 349.9], [504.8, 351.1], [507.8, 351.7], [511.4, 351.3], [514, 349.9], [516.2, 347.6], [517.4, 344.8], [518.2, 340.8], [518, 331.7], [518.4, 328.2], [519.3, 325.1], [521.8, 322.3], [525.7, 320.6], [529.4, 320.6], [532.8, 321.6], [536.1, 324.2], [537.6, 327.4], [537.8, 330.5], [536.8, 334.1], [532.9, 341.5], [531.4, 345.4], [531.2, 348.3], [531.7, 352.4], [532.9, 355.3], [535, 357.1], [537.8, 357.8], [541.8, 357.2], [546.3, 356.6], [550.6, 357.4], [552.8, 358.8]];
const TOP = 7, DECK_W = 3.2, WEST = 3.62; // (m: the deck over Columbus, its half width, the Pritzker's terrace)
// half the cross-section, from the deck's edge out: the parapet, its bulging steel side, the belly ([across, up from the deck])
const SIDE = [[DECK_W, 0], [3.3, 1.05], [3.7, 1.1], [4.7, 0.2], [4.4, -0.8], [2.5, -1.5]];

function footbridge({ B, world, decks, overheads }) {
  const n = BRIDGE.length, run = [0];
  for (let i = 1; i < n; i++) run.push(run[i - 1] + Math.hypot(BRIDGE[i][0] - BRIDGE[i - 1][0], BRIDGE[i][1] - BRIDGE[i - 1][1]));
  const s0 = run[BRIDGE.findIndex((p) => p[0] > 444)], s1 = run[BRIDGE.findIndex((p) => p[0] > 487)], L = run[n - 1];
  const ease = (t) => t * t * (3 - 2 * t) * 0.35 + t * 0.65;
  const h = run.map((s) => (s < s0 ? WEST + (TOP - WEST) * ease(s / s0) : s < s1 ? TOP : S + 0.02 + (TOP - S - 0.02) * ease((L - s) / (L - s1))));
  const nor = BRIDGE.map((_, i) => { const a = BRIDGE[Math.max(0, i - 1)], b = BRIDGE[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });
  const at = (i, l, y) => [BRIDGE[i][0] + nor[i][0] * l, h[i] + y, BRIDGE[i][1] + nor[i][1] * l];
  const face = (p, q, r, s, up, color, opts) => { // (its normal worked out, on the side `up` points to)
    const a = [r[0] - p[0], r[1] - p[1], r[2] - p[2]], b = [s[0] - q[0], s[1] - q[1], s[2] - q[2]];
    let m = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; const l = Math.hypot(...m) * (m[0] * up[0] + m[1] * up[1] + m[2] * up[2] < 0 ? -1 : 1);
    B.face(p, q, r, s, m.map((v) => v / l), color, opts);
  };
  const base = (i) => (BRIDGE[i][0] < 433 ? 1.6 : BRIDGE[i][0] < 444 ? 0.3 : S), belly = (i, y) => (y === -1.5 && h[i] - 1.5 - base(i) < 1.3 ? base(i) - h[i] : y); // (near its ends it stands on the ground)
  for (let i = 0; i + 1 < n; i++) {
    const j = i + 1, N = nor[i], skin = i % 2 ? STEEL : '#cad0d7';
    face(at(i, -DECK_W, 0), at(j, -DECK_W, 0), at(j, DECK_W, 0), at(i, DECK_W, 0), [0, 1, 0], WOOD);
    for (const s of [-1, 1]) for (let k = 0; k + 1 < SIDE.length; k++) {
      const [l0, y0] = SIDE[k], [l1, y1] = SIDE[k + 1];
      const up = k === 0 ? [-N[0] * s, 0, -N[1] * s] : k === 1 ? [0, 1, 0] : k === 4 ? [N[0] * s * 0.3, -1, N[1] * s * 0.3] : [N[0] * s, k === 2 ? 0.8 : -0.1, N[1] * s];
      face(at(i, s * l0, y0), at(j, s * l0, y0), at(j, s * l1, belly(j, y1)), at(i, s * l1, belly(i, y1)), up, k === 0 ? STEEL_DK : k === 4 ? GREY : skin, { cast: k === 2 });
    }
    face(at(i, -2.5, belly(i, -1.5)), at(j, -2.5, belly(j, -1.5)), at(j, 2.5, belly(j, -1.5)), at(i, 2.5, belly(i, -1.5)), [0, -1, 0], GREY);
    // its parapets, felt at its own level; below, solid where a car couldn't pass under it, an overhead where it can
    const strip = (a, b) => [at(i, a, 0), at(j, a, 0), at(j, b, 0), at(i, b, 0)].map((p) => [p[0], p[2]]), ring = strip(-4.5, 4.5), low = Math.min(h[i], h[j]);
    for (const s of [-1, 1]) decks.levelWorld.addPolygon(strip(s * DECK_W, s * 4.5), { y: (h[i] + h[j]) / 2 });
    if (low - 1.5 - base(i) < 3.2) { if (low > 0.5) world.addPolygon(ring, 'ground'); else for (const s of [-1, 1]) world.addPolygon(strip(s * DECK_W, s * 4.5), 'ground'); }
    else { const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]); overheads.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: low - 1.5, maxY: low - 0.1, minZ: Math.min(...zs), maxZ: Math.max(...zs) }); }
  }
  // the way a car takes over it, run on a few metres onto the level ground at both ends
  const [[wx, wz], [vx, vz]] = BRIDGE, [[ex, ez], [fx, fz]] = [BRIDGE[n - 1], BRIDGE[n - 2]], wl = Math.hypot(wx - vx, wz - vz), el = Math.hypot(ex - fx, ez - fz), RUN = 4, ALL = L + RUN * 2;
  const line = [[wx + ((wx - vx) / wl) * RUN, wz + ((wz - vz) / wl) * RUN], ...BRIDGE, [ex + ((ex - fx) / el) * RUN, ez + ((ez - fz) / el) * RUN]];
  const hAt = (s) => { if (s <= 0) return h[0]; if (s >= L) return h[n - 1]; let k = 1; while (run[k] < s) k++; return h[k - 1] + ((h[k] - h[k - 1]) * (s - run[k - 1])) / (run[k] - run[k - 1]); };
  const N = Math.ceil(ALL);
  decks.addPath(line, Array.from({ length: N + 1 }, (_, k) => hAt((k / N) * ALL - RUN)), DECK_W * 2);
  for (const [i, s] of [[0, -1], [n - 1, 1]]) for (const e of [-1, 1]) face(at(i, e * 3.3, 1.05), at(i, e * 3.7, 1.1), at(i, e * 4.7, 0.2), at(i, e * 4.4, -0.8), [nor[i][1] * s, 0, -nor[i][0] * s], STEEL_DK), face(at(i, e * 3.3, 1.05), at(i, e * 4.4, -0.8), at(i, e * 4.4, -2), at(i, e * DECK_W, -2), [nor[i][1] * s, 0, -nor[i][0] * s], STEEL_DK);
  // its piers: one on Columbus's median, the others in the parks
  const pier = (x, z, i) => { B.box(x - 0.7, 0, z - 0.7, x + 0.7, h[i] - 1.45, z + 0.7, CONCRETE); world.addCircle(x, z, 1.05); };
  pier(464.3, 324.4, BRIDGE.findIndex((p) => p[0] === 460.8));
  for (const x of [436.3, 496, 518]) { const i = BRIDGE.findIndex((p) => p[0] === x); pier(...BRIDGE[i], i); }
}

// --- the skating ribbon ---------------------------------------------------------------------------------------------------
const RIBBON = [[620.1, 222], [621.8, 216.1], [619.4, 210.1], [613.8, 206.9], [607.7, 208.6], [603.1, 212.7], [598, 215.7], [592, 216.3], [581.9, 213.3], [574.6, 213.5], [569.1, 215.7], [565.8, 218.8], [563.2, 224.2], [562.3, 229.1], [562.1, 238.2], [559.6, 243.8], [556.1, 248.3], [550.9, 252], [544.9, 255.2], [537.7, 255.3], [528.7, 252.4], [523.9, 252.3], [519.5, 253.7], [515.7, 256.5], [513.1, 260.3], [511.9, 264.7], [511.9, 269.3], [513.4, 273.5], [516.2, 277], [519.9, 279.5], [524.3, 280.7], [528.9, 280.3], [539.7, 277.5], [549.3, 271.3], [555.4, 268.3], [562.1, 266.6], [569, 266.9], [573.9, 268.7], [578.3, 272], [585.6, 282.3], [592.8, 286.1], [600.8, 287.8], [609, 287], [616.4, 282.9], [622.2, 276.6], [625.8, 268.9], [626.3, 261.1], [622.7, 254.1], [616.5, 245.5], [614, 241.2], [612.9, 236.4], [613.2, 231.5], [615.2, 227.1]];
const RW = 3.1;

function ribbon({ B, world, person }, ctx) {
  const pts = RIBBON.flat(), y = S + 0.16; // (over the lawn's edge where it brushes one)
  B.sweep(pts, true, -RW, RW, S, y, ICE, { cast: false });
  // a low concrete wall down both sides; the whole strip is solid, so no car gets onto it
  for (const l of [-RW - 0.4, RW]) { B.sweep(pts, true, l, l + 0.4, S, S + 0.8, CONCRETE, {}); B.sweep(pts, true, l - 0.05, l + 0.45, S + 0.8, S + 0.9, RIM, { cast: false }); }
  RIBBON.forEach(([ax, az], i) => {
    const [bx, bz] = RIBBON[(i + 1) % RIBBON.length], l = Math.hypot(bx - ax, bz - az), W = RW + 0.45, nx = (-(bz - az) / l) * W, nz = ((bx - ax) / l) * W, ux = ((bx - ax) / l) * 0.6, uz = ((bz - az) / l) * 0.6;
    world.addPolygon([[ax - ux + nx, az - uz + nz], [bx + ux + nx, bz + uz + nz], [bx + ux - nx, bz + uz - nz], [ax - ux - nx, az - uz - nz]]);
  });
  // the climbing rocks and the skate house inside it
  for (const [x, z, r, hh, a, c] of [[595, 233, 6, 11, 0.4, '#b9bcc2'], [603, 250, 6.6, 9.5, 1.3, '#a4a8b0'], [589, 255, 3.6, 5.5, 0.9, '#c8cacf']]) {
    B.geometry(new THREE.CylinderGeometry(r * 0.55, r, hh, 6), place(x, S + hh / 2, z, 1.25, 1, 0.8, a), c);
    world.addCircle(x, z, r * 1.02);
  }
  B.box(572.8, S, 239, 581.8, S + 3.2, 251.2, '#6c7780'); B.box(572.2, S + 3.2, 238.4, 582.4, S + 3.7, 251.8, WINTER ? '#e9ebf2' : '#e4e2dc');
  for (const x of [572.74, 581.86]) B.face([x, S + 0.8, 240.2], [x, S + 0.8, 250], [x, S + 2.8, 250], [x, S + 2.8, 240.2], [Math.sign(x - 577), 0, 0], '#33434f', { lit: '#ffd9a0' });
  world.addPolygon([[572.8, 239], [581.8, 239], [581.8, 251.2], [572.8, 251.2]]);
  for (const [x, z, r] of [[585.5, 243, 1.6], [586.5, 245, 1.1], [610, 268.5, 0], [505.5, 262, 1.5], [557, 226, 1.6], [590, 222.5, 3.1]]) person(x, z, r);
  skaters(ctx, y);
}
/** A few people going round it: on the ice in winter, on wheels the rest of the year. */
function skaters(ctx, y) {
  const n = RIBBON.length, len = RIBBON.map(([x, z], i) => Math.hypot(RIBBON[(i + 1) % n][0] - x, RIBBON[(i + 1) % n][1] - z)), L = len.reduce((a, b) => a + b, 0);
  const rng = mulberry32(1907), COUNT = 10, out = [0, 0];
  const at = (s, l) => { s = ((s % L) + L) % L; let i = 0; while (s > len[i]) s -= len[i++]; const a = RIBBON[i], b = RIBBON[(i + 1) % n], t = s / len[i], ux = (b[0] - a[0]) / len[i], uz = (b[1] - a[1]) / len[i]; out[0] = a[0] + ux * s - uz * l; out[1] = a[1] + uz * s + ux * l; return t; };
  const who = Array.from({ length: COUNT }, (_, i) => ({ s: (i / COUNT) * L + rng() * 12, l: (rng() - 0.5) * 3.6, v: 2.6 + rng() * 2.2, f: 0.75 + rng() * 0.45, p: rng() * 6.28 }));
  const crowd = new Crowd(who.map(() => ({ x: RIBBON[0][0], y: groundAt(...RIBBON[0]) + y, z: RIBBON[0][1], rot: 0 })), mulberry32(1908), { mode: 'stand', season: WINTER ? 'winter' : 'summer', geo: 'skate', kind: 4, name: 'ribbon-skaters', cull: false }); // (moved here)
  const [cx, cz] = mid(RIBBON);
  for (const m of crowd.meshes) m.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, groundAt(cx, cz) + 1, cz), 72);
  const group = new THREE.Group(); group.name = 'ribbon-skaters'; group.add(...crowd.meshes); (ctx.dynamic ??= []).push(group);
  const o = new THREE.Object3D(); o.rotation.order = 'YXZ';
  let clock = 0;
  const update = (dt) => {
    clock += dt;
    who.forEach((w, i) => {
      w.s += w.v * dt;
      at(w.s + 1.2, w.l); const hx = out[0], hz = out[1]; at(w.s - 1.2, w.l); // (the way they face, smoothed over the bends)
      const x = (hx + out[0]) / 2, z = (hz + out[1]) / 2, ph = clock * w.f * Math.PI * 2 + w.p, p = crowd.people[i];
      o.position.set(x, groundAt(x, z) + y + 0.07, z); o.rotation.set(0.13, Math.atan2(hx - out[0], hz - out[1]), Math.sin(ph) * 0.05); o.updateMatrix();
      p.mesh.setMatrixAt(p.i, o.matrix); p.mesh.geometry.getAttribute('iAnim').setX(p.i, ph);
    });
    for (const m of crowd.meshes) { m.instanceMatrix.needsUpdate = true; m.geometry.getAttribute('iAnim').needsUpdate = true; }
  };
  update(0);
  (ctx.animated ??= []).push({ update });
}

// --- mini golf ------------------------------------------------------------------------------------------------------------
// nine greens along the course's crescent: the tee first, the cup at the end
const HOLES = [
  [[520, 371], [512, 370.5]], [[509, 374], [503, 381]], [[498.5, 385], [497.5, 394.5]], [[503.5, 387], [503, 396]], [[501, 399.5], [497.8, 408]],
  [[510.5, 403], [516, 409.5], [516.2, 417]], [[497, 411.5], [500.6, 420.3]], [[524, 378.5], [532, 386]], [[537, 390.5], [550, 392.3]],
];
function golf({ B, world, person }) {
  const y = S + 0.05;
  B.extrude({ outer: GOLF, holes: [] }, S, y, WINTER ? '#e4e6ec' : '#d8c49b', EDGE, { cast: false }); // (its sandy paths)
  HOLES.forEach((line, i) => {
    const pts = line.flat(), [ax, az] = line.at(-2), [bx, bz] = line.at(-1), L = Math.hypot(bx - ax, bz - az), cx = bx - ((bx - ax) / L) * 1.1, cz = bz - ((bz - az) / L) * 1.1;
    B.sweep(pts, false, -1.55, 1.55, y, y + 0.14, EDGE, { cast: false });
    B.sweep(pts, false, -1.3, 1.3, y, y + 0.17, GREEN, { cast: false });
    B.box(cx - 0.16, y, cz - 0.16, cx + 0.16, y + 0.19, cz + 0.16, IRON, { cast: false });
    B.box(cx - 0.035, y, cz - 0.035, cx + 0.035, y + 2.3, cz + 0.035, RIM);
    B.box(cx + 0.03, y + 1.75, cz - 0.02, cx + 0.8, y + 2.25, cz + 0.02, ['#d8392f', '#f0c330', '#2f6fd6'][i % 3]);
    if (i === 2 || i === 6) { const [x, z] = [(ax + bx) / 2 + 0.5, (az + bz) / 2]; B.geometry(GEO.ico, place(x, y + 0.3, z, 0.55, 0.45, 0.5), GREY); }
    if (i !== 8 && i % 2 === 0) person(cx + 1.9, cz + 0.6, Math.atan2(-1.9, -0.6));
  });
  // a small windmill over the long hole by the bridge
  const x = 543.5, z = 391.4, w = '#f2efe6';
  for (const s of [-1, 1]) B.box(x - 0.9, y, z + s * 1.15 - 0.3, x + 0.9, y + 1.1, z + s * 1.15 + 0.3, w);
  B.geometry(new THREE.CylinderGeometry(0.95, 1.6, 2.6, 8), place(x, y + 2.4, z), w); B.geometry(new THREE.CylinderGeometry(0.05, 1.25, 1.2, 8), place(x, y + 4.3, z), '#c8442f');
  for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + (k * Math.PI) / 2; B.beam(x, y + 3.2, z - 1.5, x + Math.cos(a) * 2.2, y + 3.2 + Math.sin(a) * 2.2, z - 1.5, 0.22, TIMBER); }
  world.addCircle(x, z, 1.5);
  person(535.5, 386.6, 0.9); person(551.5, 394.2, -2);
}

// --- the play garden --------------------------------------------------------------------------------------------------------
const PLAY = [
  [TEAL, [[665.7, 424.9], [662.4, 423.7], [657.9, 428.5], [660.1, 436.5], [662.2, 449.2], [658.1, 457.2], [662, 461.2], [680.9, 463.5], [683.2, 468.3], [695.7, 466.9], [696.3, 447.2], [694.2, 429.5], [686, 434.3], [678.8, 430.2], [678.5, 421.4], [668.9, 421.3]]],
  [LIME, [[577.9, 435.3], [580.4, 428.5], [594.5, 425.6], [602.7, 425.3], [601.6, 436.8], [590.9, 441.5]]],
  [SEA, [[614.2, 427.1], [606.9, 427.9], [603.9, 434.9], [610.5, 442], [614.8, 442.9], [619.3, 439.9], [621.1, 434.8]]],
  [SEA, [[610, 400.5], [611.1, 390.9], [619.4, 373], [622.2, 370.3], [633.6, 372.1], [644.9, 379], [654.6, 380.6], [651.9, 391.9], [638.4, 399.7], [630.5, 409.3], [614.7, 412]]],
  [LIME, [[658.7, 370.7], [674.3, 360.6], [691, 375.5], [694.8, 384.1], [690.1, 399.7], [676.6, 403.5], [668.9, 400], [658.7, 386.2]]],
];
/** An open steel chute down `curve`, its sides turned up, on posts with a cradle under it. */
function slide(B, world, curve) {
  const K = 16, CUT = [[-0.72, 0.5], [-0.5, 0], [0.5, 0], [0.72, 0.5]], up = new THREE.Vector3(0, 1, 0);
  const at = Array.from({ length: K + 1 }, (_, k) => { const p = curve.getPointAt(k / K), t = curve.getTangentAt(k / K).setY(0).normalize(); return { p, r: new THREE.Vector3().crossVectors(t, up) }; });
  const V = (k, l, y) => [at[k].p.x + at[k].r.x * l, at[k].p.y + y, at[k].p.z + at[k].r.z * l];
  for (let k = 0; k < K; k++) for (let c = 0; c < 3; c++) {
    const [l0, y0] = CUT[c], [l1, y1] = CUT[c + 1], r = at[k].r, side = c - 1, Q = [V(k, l0, y0), V(k + 1, l0, y0), V(k + 1, l1, y1), V(k, l1, y1)];
    const n = side ? [-r.x * side * 0.92, 0.4, -r.z * side * 0.92] : [0, 1, 0];
    B.face(...Q, n, side ? '#eef1f4' : '#d5dbe1', { cast: !side });
    B.face(...Q.map(([x, y, z]) => [x + r.x * side * 0.06, y - (side ? 0 : 0.06), z + r.z * side * 0.06]), n.map((v) => -v), '#8f99a3', { cast: false });
  }
  for (const k of [3, 6, 9, 12]) {
    const { p, r } = at[k], rot = Math.atan2(-r.z, r.x);
    B.obox(p.x, p.y - 0.12, p.z, 1.5, 0.12, 0.16, rot, IRON);
    for (const s of p.y > 2.2 ? [-0.62, 0.62] : [0]) B.obox(p.x + r.x * s, (S + p.y - 0.14) / 2, p.z + r.z * s, 0.16, p.y - 0.14 - S, 0.16, rot, IRON);
    world.addCircle(p.x, p.z, 0.7);
  }
}
function playGarden({ B, world, person }) {
  for (const [c, o] of PLAY) B.extrude({ outer: o, holes: [] }, S, S + 0.05, WINTER ? '#dfe3ec' : c, c, { cast: false });
  // the two timber towers, the rope bridge between them, a slide off each
  const T = [[660.5, 427], [691.5, 442.4]], H = 9, D = 4.6, [[ax, az], [bx, bz]] = T, L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, rot = Math.atan2(-uz, ux);
  T.forEach(([x, z], i) => {
    for (const a of [-1.7, 1.7]) for (const b of [-1.7, 1.7]) B.obox(x + ux * a - uz * b, S + (H + 0.6) / 2, z + uz * a + ux * b, 0.3, H + 0.6, 0.3, rot, GREY);
    B.obox(x, S + H / 2 + 1.1, z, 3.3, H - 2.2, 3.3, rot, TIMBER, { bottom: true });
    for (const s of [-1, 1]) B.obox(x + ux * 1.66 * s, S + D + 1.1, z + uz * 1.66 * s, 0.06, 2.1, 1.5, rot, '#4b3d30'); // (the way through it)
    const fx = x - uz * 1.7, fz = z + ux * 1.7; B.box(fx - 0.04, S + H, fz - 0.04, fx + 0.04, S + H + 3, fz + 0.04, GREY); B.box(fx, S + H + 2.2, fz - 0.02, fx + 1.3, S + H + 3, fz + 0.02, i ? '#2f6fd6' : '#d8392f');
    world.addPolygon([[-2, -2], [2, -2], [2, 2], [-2, 2]].map(([a, b]) => [x + ux * a - uz * b, z + uz * a + ux * b]));
    const sx = i ? 1 : -1, V = (a, yy, b) => new THREE.Vector3(x + ux * a * sx - uz * b, S + yy, z + uz * a * sx + ux * b);
    const curve = new THREE.CatmullRomCurve3(i ? [V(1.5, 4.75, 0), V(3.2, 4.5, 0.3), V(5, 3.6, 3), V(3.6, 2.5, 6.2), V(0.4, 1.4, 7.4), V(-2.6, 0.6, 7.6), V(-4.2, 0.5, 7.6)] : [V(1.5, 4.75, 0), V(3.2, 4.5, 0.3), V(4.6, 3.6, -3), V(3, 2.4, -6), V(0, 1.3, -7.2), V(-2.6, 0.6, -7.8), V(-4.2, 0.5, -7.8)]);
    slide(B, world, curve);
  });
  const P = (t, l, yy) => [ax + ux * t - uz * l, S + yy, az + uz * t + ux * l], a = 1.8, e = L - 1.8, K = 8;
  for (let k = 0; k < K; k++) {
    const t0 = a + ((e - a) * k) / K, t1 = a + ((e - a) * (k + 1)) / K, sag = (t) => 2.6 * (((t - L / 2) / (L / 2 - a)) ** 2) + 1.1; // (the ropes, over the deck)
    for (const l of [-0.8, 0.8]) { B.beam(...P(t0, l, D + sag(t0)), ...P(t1, l, D + sag(t1)), 0.16, ORANGE); B.beam(...P(t1, l, D), ...P(t1, l, D + sag(t1)), 0.09, ORANGE, { cast: false }); }
  }
  B.obox((ax + bx) / 2, S + D - 0.1, (az + bz) / 2, e - a, 0.2, 1.7, rot, TIMBER, { bottom: true });
  // a little boat run aground in the harbor, a mast and a wheelhouse
  const X = 612.5, Z = 435; B.geometry(new THREE.CylinderGeometry(2.6, 1.9, 1.5, 6), place(X, S + 0.75, Z, 1.5, 1, 0.62, 0.5), '#d8392f'); B.obox(X - 0.8, S + 2, Z + 0.4, 1.6, 1.2, 1.3, 0.5, RIM); B.box(X + 0.9, S + 1.4, Z - 0.6, X + 1.04, S + 5.4, Z - 0.46, TIMBER); world.addCircle(X, Z, 2.6);
  for (const [x, z, r] of [[668, 437, 0.6], [671.5, 440, 3.5], [684, 452, 1], [676, 456, 2.5], [617.5, 431, 4], [608, 430, 1], [640, 388, 0.3], [627, 377, 2.4], [680, 390, 5], [588, 434, 1.4]]) person(x, z, r);
}

/** The garage's air vents: low louvred boxes in the beds. */
function vents({ B, world }) {
  for (const [x, z] of [[540.3, 373.7], [539.2, 300.6], [537.8, 227.6], [647.3, 225.5], [648.3, 298.5], [649.6, 371.7], [650.6, 444.8], [541.7, 446.8]]) {
    B.box(x - 5, S, z - 4.3, x + 5, S + 1.5, z + 4.3, '#8d9492'); B.box(x - 5.3, S + 1.5, z - 4.6, x + 5.3, S + 1.75, z + 4.6, WINTER ? '#e9ebf2' : '#a9afa9', { bottom: true });
    world.addPolygon([[x - 5, z - 4.3], [x + 5, z - 4.3], [x + 5, z + 4.3], [x - 5, z + 4.3]]);
  }
}

// --- trees, benches, lamps --------------------------------------------------------------------------------------------------
const edge = (x, z, o) => { let d = Infinity; for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const [ax, az] = o[j], dx = o[i][0] - ax, dz = o[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t)); } return d; };
const along = (line, closed) => (x, z) => edge(x, z, closed ? line : [...line, ...[...line].reverse()]);

function planting({ B, map, world, y }) {
  const rng = mulberry32(2014), set = [], toBridge = along(BRIDGE), toRibbon = along(RIBBON, true);
  const tree = (x, z, gap) => {
    if (toBridge(x, z) < 7 || toRibbon(x, z) < RW + 3.2 || world.hits(x, z, 1.6) || set.some((p) => Math.hypot(p[0] - x, p[1] - z) < gap)) return false;
    treeAt(B, x, z, y(x, z), rng, { scale: 0.85 + rng() * 0.3 }); world.addCircle(x, z, 0.4); set.push([x, z]); return true;
  };
  const lawns = map.parks.filter((p) => !p.phantom && p !== map.parks[0] && inPark(p.outer));
  for (const p of lawns) {
    const xs = p.outer.map((q) => q[0]), zs = p.outer.map((q) => q[1]), x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs) - x0, d = Math.max(...zs) - z0;
    const open = /Great Lawn/.test(p.name ?? ''), grove = p.outer === NORTH_LAWN; // the meadows keep their middles clear; the south end is a grove
    for (let k = 0, left = Math.min(grove ? 26 : 9, Math.round((w * d) / (grove ? 150 : 210))); k < 90 && left > 0; k++) {
      const x = x0 + rng() * w, z = z0 + rng() * d, e = inRing(x, z, p.outer) && !p.holes.some((q) => inRing(x, z, q)) ? edge(x, z, p.outer) : -1;
      if (e < 1.6 || (open && e > 6)) continue;
      if (tree(x, z, grove ? 6 : 5.5)) left--;
    }
  }
  // benches and lamps along the walks, where there is room on the paving beside a lawn
  const spots = [];
  for (const p of lawns) for (let i = 0; i < p.outer.length; i += 3) {
    const [ax, az] = p.outer[i], [bx, bz] = p.outer[(i + 1) % p.outer.length], l = Math.hypot(bx - ax, bz - az);
    if (l < 1.5) continue;
    let nx = -(bz - az) / l, nz = (bx - ax) / l; const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (inRing(mx + nx * 0.5, mz + nz * 0.5, p.outer)) { nx = -nx; nz = -nz; }
    const x = mx + nx * 0.75, z = mz + nz * 0.75, paved = (d) => Math.abs(y(mx + nx * d, mz + nz * d) - S) < 0.02;
    if (x < BOX.x0 + 6 || z > 522 || !paved(0.4) || !paved(1.5) || !paved(3) || toBridge(x, z) < 6 || toRibbon(x, z) < RW + 1.4 || world.hits(x, z, 0.9) || world.hits(mx + nx * 3, mz + nz * 3, 0.6)) continue;
    if (spots.some((q) => Math.hypot(q[0] - x, q[1] - z) < 24)) continue;
    spots.push([x, z]);
    bench(B, x, z, Math.atan2(nx, nz)); lamp(B, x + nz * 1.9, z - nx * 1.9); world.addCircle(x, z, 0.7); world.addCircle(x + nz * 1.9, z - nx * 1.9, 0.25);
  }
}

// --- the people ---------------------------------------------------------------------------------------------------------------
const STROLL = 75; // people out on the walks at the busiest hour of a summer's day
/** Real walkers (park-crowds.js): lines round every lawn, and the places they stop. */
function walks(ctx, spots) {
  const { map, surface } = ctx, lawns = map.parks.filter((q) => !q.phantom && q !== map.parks[0] && inPark(q.outer));
  const rings = lawns.map(({ outer: O }) => O.flatMap(([ax, az], i) => {
    const [bx, bz] = O[(i + 1) % O.length], l = Math.hypot(bx - ax, bz - az);
    if (l < 0.3) return [];
    let nx = -(bz - az) / l, nz = (bx - ax) / l;
    if (inRing((ax + bx) / 2 + nx * 0.2, (az + bz) / 2 + nz * 0.2, O)) { nx = -nx; nz = -nz; }
    return [[ax + nx * 1.9, az + nz * 1.9], [bx + nx * 1.9, bz + nz * 1.9]];
  }).filter(([x, z]) => !inRing(x, z, O) && edge(x, z, O) > 1.5)).filter((r) => r.length > 2);
  const len = rings.reduce((t, r) => t + r.reduce((a, p, i) => a + Math.hypot(p[0] - r[(i + 1) % r.length][0], p[1] - r[(i + 1) % r.length][1]), 0), 0);
  strolls(ctx, rings, Math.min(0.5, STROLL / (len * 0.26)), (x, z) => surface.heightAt(x, z) >= S - 0.01);
  for (const [x, z, yaw] of spots) stop(ctx, x, z, 1, yaw, 3);
}
