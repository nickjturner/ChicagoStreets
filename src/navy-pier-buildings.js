// navy-pier-buildings.js — the west half of Navy Pier rebuilt from reference photos: the Headhouse (Family Pavilion) with
// its two brick corner towers, the Crystal Gardens conservatory (a glass house under a copper barrel vault), the white tent
// of the Skyline Stage, the small retail and arcade buildings, the garage, the glass theatre with its green blade sign on
// Dock Street, the long service building along Grand Avenue, the kiosks and the boathouse in the marina. Each building is
// drawn on its OSM footprint by id (signature.js); painted fronts are Dress meshes (ctx.dynamic); the walls are smooth.
import * as THREE from 'three';
import {
  C, S, TERRACE, atlas, fill, label, lettersDown, glassGrad, glow, windowGrid, archWindow, sash, underShadow, brickField,
  south, north, west, east, wallOn, uvFrom, rectPts, archPts, circleRing, rectRing, boundsOf, parapetRect, barrelVaultX,
  cupola, Dress, wall, GEO, place,
} from './navy-pier-kit.js';
import { wreath } from './facade-kit.js';

// --- small shared helpers -------------------------------------------------------------------------------------------------
const dressOf = (name, W, H, defs, paint, bg = C.cream) => {
  const regions = atlas(W, H, defs);
  return new Dress({ name, W, H, regions, paint, bg, glow: 0.5 });
};
const oct = (cx, cz, r, n = 8, rot = Math.PI / 8) => Array.from({ length: n }, (_, i) => { const a = rot + (i / n) * Math.PI * 2; return [cx + Math.cos(a) * r, cz + Math.sin(a) * r]; });
const rect = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
/** Arch-topped outline (y up, centred on t, springing at ys, rise `rise`). */
const gablePts = (t, hw, y0, ys, rise, n = 14) => [[t - hw, y0], [t + hw, y0], ...Array.from({ length: n + 1 }, (_, k) => { const a = (k / n) * Math.PI; return [t + Math.cos(a) * hw, ys + Math.sin(a) * rise]; })];
/** Lift a building's static geometry and its painted dress onto the upper terrace (navy-pier.js: the park sits on the plinth roof). */
function liftToTerrace(B, mark, dress) {
  B.shiftSince(mark, TERRACE);
  for (let i = 1; i < dress.pos.length; i += 3) dress.pos[i] += TERRACE;
}
/** Keep furniture off a plan rectangle. */
const clear = (ctx, x0, x1, z0, z1) => ctx.keepClear?.push({ x0, x1, z0, z1 });
/** A copper barrel vault along z (the Crystal Gardens' glass house), spanning xc ± halfX. */
function barrelVaultZ(B, z0, z1, xc, halfX, yEave, rise, color, { n = 10, ribs = 0, ribCol = '#f0f4f6', ribW = 0.3, skylight = 0, skylit = null } = {}) {
  const P = (a) => [xc - Math.cos(a) * halfX, yEave + Math.sin(a) * rise];
  const N = (a) => { const v = new THREE.Vector3(-Math.cos(a) / halfX, Math.sin(a) / rise, 0).normalize(); return [v.x, v.y, v.z]; };
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI, a1 = ((i + 1) / n) * Math.PI, [xA, yA] = P(a0), [xB, yB] = P(a1), nn = N((a0 + a1) / 2);
    B.face([xA, yA, z0], [xB, yB, z0], [xB, yB, z1], [xA, yA, z1], nn, color);
  }
  for (let k = 0; k < ribs; k++) {
    const z = ribs > 1 ? z0 + ((k + 0.5) * (z1 - z0)) / ribs : (z0 + z1) / 2;
    let p = null;
    for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI, [x, y] = P(a), q = [x, y + 0.08, z]; if (p) B.beam(p[0], p[1], p[2], q[0], q[1], q[2], ribW, ribCol, { cast: false }); p = q; }
  }
  if (skylight) {
    const hw = skylight / 2, y = yEave + rise + 0.08;
    for (let z = z0 + 3; z + 9 <= z1 - 2; z += 11.5) B.box(xc - hw, y, z, xc + hw, y + 0.16, z + 9, '#c3dde8', skylit ? { lit: skylit, cast: false } : { cast: false });
  }
}
/** A round-headed arch outline (y up, centred on t, springing at ys, rise `rise`): from the right foot over the top to the left. */
const arcPts = (t, hw, ys, rise, n = 16) => Array.from({ length: n + 1 }, (_, k) => { const a = (k / n) * Math.PI; return [t + Math.cos(a) * hw, ys + Math.sin(a) * rise]; });

// ===========================================================================================================================
// 1. Headhouse / Family Pavilion (752899916): a high-quality classical facade after the Symphony Center's build: a stone
//    ground storey under smooth brick, round-headed arches cut through the wall with stone archivolts and keystones, a
//    projecting central pavilion with its great portal and wreath medallion, a set-back upper storey, and two octagonal
//    brick corner towers with cream bands and copper-capped cupolas.
// ===========================================================================================================================
const HH = { ID: 752899916, x0: 1371.2, x1: 1445.4, z0: -701.4, z1: -616.6, E: 14.6, L: 74.2, D: 84.8, INSET: 5.2 };
const HH_BAYS = [4.9333, 14.8, 24.6667, 49.5333, 59.4, 69.2667]; // the six wing bays' centres along the front (t from the west corner)
const HH_ARCH = { w: 3.2, y0: 5.65, ys: 10.0 }, HH_BASE = { w: 2.7, y0: 1.15, ys: 2.75 }; // tall first-floor arch and ground arch
const HH_PAV = { t0: 29.6, t1: 44.6, c: 37.1, wins: [3.9, 7.5, 11.1], w: 1.65, y0: 10.35, ys: 11.15 }; // the central pavilion (wins in its own frame)
const HH_PORTAL = { w: 6.0, y0: 0.7, ys: 4.35 };
const HH_SBAY = Array.from({ length: 8 }, (_, i) => (i + 0.5) * 10.6), HH_SARCH = { w: 3.0, y0: 5.65, ys: 9.7 }, HH_SBASE = { w: 2.6, y0: 1.15, ys: 2.65 };
const HH_UP = { w: 1.85, y0: 15.55, ys: 16.75 }, HH_UPW = 63.8, HH_UY1 = 18.6; // the upper storey: nine arches on each face
const HH_TW = 4.1, HH_TWL = [[1.5, 0.75, 2.15], [1.75, 6.3, 9.05], [1.75, 15.0, 17.75]]; // tower face width and its three arches [w, y0, ys]
/** Painted stone surround round an arch opening of a cut skin: a light ring of width d, a shaded foot and a dark reveal edge. */
function archSurround(g, c, w, y0, ys, d, col, line = 'rgba(46,30,18,0.4)') {
  g.fillStyle = col; g.beginPath(); g.moveTo(c - w / 2 - d, y0); g.lineTo(c - w / 2 - d, ys); g.arc(c, ys, w / 2 + d, Math.PI, 0, true); g.lineTo(c + w / 2 + d, y0); g.closePath(); g.fill();
  g.fillStyle = 'rgba(46,30,18,0.2)'; g.fillRect(c - w / 2 - d, y0 - 0.2, w + 2 * d, 0.07);
  g.strokeStyle = line; g.lineWidth = 0.09; g.beginPath(); g.moveTo(c - w / 2 - 0.04, y0); g.lineTo(c - w / 2 - 0.04, ys); g.arc(c, ys, w / 2 + 0.04, Math.PI, 0, true); g.lineTo(c + w / 2 + 0.04, y0); g.stroke();
}
const HHP = {
  glass(g, emit) { // 1 m × 1 m: the dark glazing seen through every cut opening (lit warmly after dark)
    if (emit) { fill(g, 'rgb(92,74,48)', 0, 0, 1, 1); return; }
    const q = g.createLinearGradient(0, 0, 0, 1); q.addColorStop(0, '#22303d'); q.addColorStop(0.55, '#33485a'); q.addColorStop(1, '#5d7689'); fill(g, q, 0, 0, 1, 1);
  },
  front(g, emit) { // 74.2 m wide: stone ground storey, smooth brick, frieze, the pavilion's pilasters and wreath
    const t0 = HH_PAV.t0, w0 = HH_PAV.t1 - t0, pc = t0 + 7.5;
    if (emit) { label(g, 'FAMILY PAVILION', pc, 13.34, 0.56, '#ffe8b8', { spacing: 0.24 }); return; }
    brickField(g, -1, 4.95, 76.2, 7.9, C.brick, 5);
    fill(g, C.stone, -1, 0, 76.2, 4.95); fill(g, C.shade, -1, 0, 76.2, 0.55);
    fill(g, C.cream, -1, 4.55, 76.2, 0.42); fill(g, C.shade, -1, 4.55, 76.2, 0.1); underShadow(g, 0, 4.97, 74.2, 0.28);
    fill(g, C.shade, -1, 12.85, 76.2, 0.14); fill(g, C.cream, -1, 12.99, 76.2, 0.78); fill(g, C.shade, -1, 13.77, 76.2, 0.6);
    for (const c of HH_BAYS) { archSurround(g, c, HH_ARCH.w, HH_ARCH.y0, HH_ARCH.ys, 0.4, C.light); archSurround(g, c, HH_BASE.w, HH_BASE.y0, HH_BASE.ys, 0.32, C.cream); }
    fill(g, C.light, t0, 4.95, w0, 7.95); fill(g, C.stone, t0, 0, w0, 4.95); fill(g, C.shade, t0, 0, w0, 0.45);
    fill(g, C.shade, t0, 4.55, w0, 0.42); fill(g, C.cream, t0, 4.6, w0, 0.34);
    for (const t of [t0 + 0.34, t0 + w0 - 1.06]) {
      fill(g, C.stone, t, 4.95, 0.72, 7.9); fill(g, C.shade, t, 4.95, 0.08, 7.9);
      fill(g, C.cream, t - 0.1, 12.3, 0.92, 0.65); fill(g, C.light, t - 0.08, 4.9, 0.88, 0.32);
    }
    archSurround(g, pc, HH_PORTAL.w, HH_PORTAL.y0, HH_PORTAL.ys, 0.48, C.cream);
    for (const c of HH_PAV.wins) archSurround(g, t0 + c, HH_PAV.w, HH_PAV.y0, HH_PAV.ys, 0.24, C.stone);
    const gy = 8.95;
    g.fillStyle = C.stone; g.beginPath(); g.arc(pc, gy, 1.34, 0, Math.PI * 2); g.fill();
    g.strokeStyle = C.shade; g.lineWidth = 0.14; g.beginPath(); g.arc(pc, gy, 1.34, 0, Math.PI * 2); g.stroke();
    wreath(g, pc, gy, 0.9);
    label(g, 'FAMILY PAVILION', pc, 13.34, 0.56, C.brickD, { spacing: 0.24 });
  },
  side(g, emit) { // 84.8 m: eight bays of tall stone arches over smooth brick
    const L = HH.D;
    if (emit) { label(g, 'NAVY PIER', L / 2, 13.34, 0.6, '#ffe8b8', { spacing: 0.3 }); return; }
    brickField(g, -1, 4.95, L + 2, 7.9, C.brick, 9);
    fill(g, C.stone, -1, 0, L + 2, 4.95); fill(g, C.shade, -1, 0, L + 2, 0.55);
    fill(g, C.cream, -1, 4.55, L + 2, 0.42); fill(g, C.shade, -1, 4.55, L + 2, 0.1); underShadow(g, 0, 4.97, L, 0.28);
    fill(g, C.shade, -1, 12.85, L + 2, 0.14); fill(g, C.cream, -1, 12.99, L + 2, 0.78); fill(g, C.shade, -1, 13.77, L + 2, 0.6);
    for (const c of HH_SBAY) { archSurround(g, c, HH_SARCH.w, HH_SARCH.y0, HH_SARCH.ys, 0.38, C.light); archSurround(g, c, HH_SBASE.w, HH_SBASE.y0, HH_SBASE.ys, 0.3, C.cream); }
    label(g, 'NAVY PIER', L / 2, 13.34, 0.58, C.brickD, { spacing: 0.3 });
  },
  upper(g, emit) { // 63.8 m × 4 m: brick between stone window surrounds under the attic band
    if (emit) return;
    const W = HH_UPW, bay = W / 9;
    brickField(g, -1, HH.E, W + 2, 4.0, C.brick, 7); fill(g, 'rgba(28,16,8,0.34)', -1, HH.E, W + 2, 0.42);
    fill(g, C.shade, -1, 18.16, W + 2, 0.1); fill(g, C.cream, -1, 18.26, W + 2, 0.34);
    for (let i = 0; i < 9; i++) archSurround(g, (i + 0.5) * bay, HH_UP.w, HH_UP.y0, HH_UP.ys, 0.26, C.light);
  },
  twr(g, emit) { // 4.1 m × 24.6 m: one tower face with three stacked arches
    if (emit) { g.fillStyle = 'rgba(255,198,122,0.5)'; for (const [w, y0, ys] of HH_TWL) { g.beginPath(); g.moveTo(2.05 - w / 2, y0); g.lineTo(2.05 - w / 2, ys); g.arc(2.05, ys, w / 2, Math.PI, 0, true); g.lineTo(2.05 + w / 2, y0); g.closePath(); g.fill(); } return; }
    brickField(g, -1, 0, 6.1, 24.6, C.brick, 11);
    fill(g, C.stone, -1, 0, 6.1, 4.2); fill(g, C.shade, -1, 0, 6.1, 0.5); underShadow(g, 0, 4.6, 4.1, 0.24);
    fill(g, C.cream, -1, 11.85, 6.1, 0.75); fill(g, C.shade, -1, 11.85, 6.1, 0.1);
    fill(g, C.cream, -1, 22.3, 6.1, 2.3); fill(g, C.shade, -1, 22.3, 6.1, 0.14); fill(g, C.light, -1, 24.3, 6.1, 0.24);
    for (const [w, y0, ys] of HH_TWL) archSurround(g, 2.05, w, y0, ys, 0.22, C.light);
  },
};
function headhouse(B, b, ctx) {
  const { x0, x1, z0, z1, E, L, D } = HH;
  const pz = z1 + 0.35, px0 = x0 + HH_PAV.t0, px1 = x0 + HH_PAV.t1, pc = HH_PAV.c - HH_PAV.t0;
  // the brick body and the projecting central pavilion
  B.box(x0 + 0.45, S, z0 + 0.45, x1 - 0.45, E, z1 - 0.45, C.brick, { surface: 'paving' });
  B.box(px0, S, z1 - 0.42, px1, E - 0.02, pz - 0.34, C.light);
  // the upper storey (set back 5.2 m on every side) with its band, parapet and roof
  const ux0 = x0 + HH.INSET, ux1 = x1 - HH.INSET, uz0 = z0 + 10.5, uz1 = z1 - 10.5, UW = ux1 - ux0;
  B.box(ux0 + 0.4, E - 0.02, uz0 + 0.4, ux1 - 0.4, HH_UY1, uz1 - 0.4, C.brick);
  B.box(ux0 - 0.15, HH_UY1, uz0 - 0.15, ux1 + 0.15, 18.98, uz1 + 0.15, C.cream);
  B.box(ux0 - 0.32, 18.98, uz0 - 0.32, ux1 + 0.32, 19.2, uz1 + 0.32, C.stone);
  parapetRect(B, ux0 + 1.2, uz0 + 1.2, ux1 - 1.2, uz1 - 1.2, 19.2, 19.95, 0.3, C.brickL);
  B.box(ux0 + 2.6, 19.2, uz0 + 2.6, ux1 - 2.6, 20.35, uz1 - 2.6, C.roofD, { cast: false });
  // the painted dress
  const dress = dressOf('headhouse-dress', 2048, 1024, [
    ['front', L, E, 0, 20], ['side', D, E, 0, 12], ['upper', HH_UPW, 4.0, E, 12], ['twr', HH_TW, 24.6, 0, 12], ['glass', 1, 1, 0, 24],
  ], HHP, C.brick);
  // helpers on a wall: glazing behind a cut arch, the stone archivolt, keystone and imposts round it, a glazing bar
  const glassArch = (W, c, w, y0, ys, n) => W.skin('glass', (t, y) => [Math.max(0, Math.min(1, (t - c + w / 2) / w)), Math.max(0, Math.min(1, (y - y0) / (ys + w / 2 - y0)))], archPts(c, w, y0, ys), [], null, n, '#26333f', { cast: false });
  const archDress = (W, c, w, y0, ys, d) => {
    W.archivolt(c, w, ys, d, -0.02, 0.14, C.light, 14);
    W.box(c - 0.17, c + 0.17, ys + w / 2 - 0.1, ys + w / 2 + 0.34, -0.02, 0.24, C.cream);
    for (const s of [-1, 1]) W.box(c + s * (w / 2 + 0.13) - 0.16, c + s * (w / 2 + 0.13) + 0.16, ys - 0.16, ys + 0.06, -0.02, 0.18, C.light);
  };
  const mull = (W, c, w, y0, ys, n, col = C.cream) => {
    W.box(c - 0.05, c + 0.05, y0, ys + w / 2 - 0.12, n - 0.06, n + 0.04, col, { cast: false });
    W.box(c - w / 2 + 0.04, c + w / 2 - 0.04, ys - 0.05, ys + 0.05, n - 0.06, n + 0.04, col, { cast: false });
  };
  const bay = (W, c, spec, d, { n = -0.3, col = C.cream } = {}) => {
    glassArch(W, c, spec.w, spec.y0, spec.ys, n); mull(W, c, spec.w, spec.y0, spec.ys, n, col); archDress(W, c, spec.w, spec.y0, spec.ys, d);
    W.box(c - spec.w / 2 - 0.24, c + spec.w / 2 + 0.24, spec.y0 - 0.24, spec.y0, -0.1, 0.24, C.light);
  };
  const cornice = (W, a, bb, deep = 1) => {
    W.dentils(a + 0.1, bb - 0.1, 13.75, 13.95, 0, 0.36, 0.62, C.light);
    W.box(a, bb, 13.95, 14.28, -0.1, 0.55 * deep, C.light);
    W.box(a, bb, 14.28, E, -0.1, 0.9 * deep, C.cream);
  };
  // --- the south front: two wings either side of the projecting pavilion
  const Fs = south(x0, x1, z1, z1 - 6), Ws = wall(B, Fs, dress);
  for (const [idx, ta, tb, pil] of [[[0, 1, 2], 0.34, 29.26, [0.36, 9.8667, 19.733, 29.24]], [[3, 4, 5], 44.94, 73.86, [44.96, 54.467, 64.333, 73.84]]]) {
    const holes = [];
    for (const i of idx) holes.push(archPts(HH_BAYS[i], HH_ARCH.w, HH_ARCH.y0, HH_ARCH.ys), archPts(HH_BAYS[i], HH_BASE.w, HH_BASE.y0, HH_BASE.ys));
    Ws.skin('front', uvFrom(0, 0), rectPts((ta + tb) / 2, tb - ta, 0, E), holes, -0.45, 0, C.light);
    for (const i of idx) { const c = HH_BAYS[i]; bay(Ws, c, HH_ARCH, 0.38); bay(Ws, c, HH_BASE, 0.3); }
    Ws.box(ta, tb, 4.55, 4.95, -0.06, 0.16, C.cream);
    for (const p of pil) {
      Ws.box(p - 0.36, p + 0.36, 4.98, 12.3, -0.05, 0.12, C.light);
      Ws.box(p - 0.46, p + 0.46, 12.3, 12.82, -0.05, 0.22, C.cream);
      Ws.box(p - 0.44, p + 0.44, 4.55, 4.98, -0.05, 0.2, C.cream);
    }
    cornice(Ws, ta, tb);
  }
  // the pavilion: its own wall plane 0.35 m proud, the great portal, three small arches, the wreath
  const Fp = south(px0, px1, pz, z1 - 6), Wp = wall(B, Fp, dress);
  const pholes = [archPts(pc, HH_PORTAL.w, HH_PORTAL.y0, HH_PORTAL.ys), ...HH_PAV.wins.map((c) => archPts(c, HH_PAV.w, HH_PAV.y0, HH_PAV.ys))];
  Wp.skin('front', (t, y) => [t + HH_PAV.t0, y], rectPts(7.5, 15, 0, E), pholes, -0.3, 0, C.light);
  glassArch(Wp, pc, HH_PORTAL.w, HH_PORTAL.y0, HH_PORTAL.ys, -0.28);
  for (const t of [pc, pc - 1.5, pc + 1.5]) Wp.box(t - 0.06, t + 0.06, HH_PORTAL.y0, HH_PORTAL.ys, -0.24, -0.14, '#33363a', { cast: false });
  for (const y of [3.55, 4.35]) Wp.box(pc - 2.9, pc + 2.9, y - 0.06, y + 0.06, -0.24, -0.14, '#33363a', { cast: false });
  archDress(Wp, pc, HH_PORTAL.w, HH_PORTAL.y0, HH_PORTAL.ys, 0.46);
  for (const c of HH_PAV.wins) bay(Wp, c, HH_PAV, 0.2, { n: -0.28, col: C.stone });
  Wp.box(0, 15, 4.55, 4.95, -0.05, 0.16, C.cream);
  cornice(Wp, 0, 15, 1.06);
  B.box(px0 - 0.26, S, z1 - 0.44, px0 + 0.02, 13.95, pz - 0.05, C.light); B.box(px1 - 0.02, S, z1 - 0.44, px1 + 0.26, 13.95, pz - 0.05, C.light); // its return walls
  // the north face: the same front region, openings cut and glazed
  const Fn = north(x0, x1, z0, z0 + 6), Wn = wall(B, Fn, dress);
  const nholes = [...HH_BAYS.flatMap((c) => [archPts(c, HH_ARCH.w, HH_ARCH.y0, HH_ARCH.ys), archPts(c, HH_BASE.w, HH_BASE.y0, HH_BASE.ys)]), archPts(HH_PAV.c, HH_PORTAL.w, HH_PORTAL.y0, HH_PORTAL.ys), ...HH_PAV.wins.map((c) => archPts(HH_PAV.t0 + c, HH_PAV.w, HH_PAV.y0, HH_PAV.ys))];
  Wn.skin('front', uvFrom(0, 0), rectPts(L / 2, L, 0, E), nholes, -0.45, 0, C.light);
  for (const c of HH_BAYS) { bay(Wn, c, HH_ARCH, 0.38); bay(Wn, c, HH_BASE, 0.3); }
  glassArch(Wn, HH_PAV.c, HH_PORTAL.w, HH_PORTAL.y0, HH_PORTAL.ys, -0.3); archDress(Wn, HH_PAV.c, HH_PORTAL.w, HH_PORTAL.y0, HH_PORTAL.ys, 0.46);
  for (const c of HH_PAV.wins) { glassArch(Wn, HH_PAV.t0 + c, HH_PAV.w, HH_PAV.y0, HH_PAV.ys, -0.3); archDress(Wn, HH_PAV.t0 + c, HH_PAV.w, HH_PAV.y0, HH_PAV.ys, 0.2); }
  Wn.box(0, L, 4.55, 4.95, -0.06, 0.16, C.cream); cornice(Wn, 0, L);
  // --- the east and west sides: eight bays each
  const Fe = east(x1, z1, z0, x1 - 6), We = wall(B, Fe, dress);
  const Fw = west(x0, z0, z1, x0 + 6), Ww = wall(B, Fw, dress);
  for (const W of [We, Ww]) {
    const holes = [];
    for (const c of HH_SBAY) holes.push(archPts(c, HH_SARCH.w, HH_SARCH.y0, HH_SARCH.ys), archPts(c, HH_SBASE.w, HH_SBASE.y0, HH_SBASE.ys));
    W.skin('side', uvFrom(0, 0), rectPts(D / 2, D, 0, E), holes, -0.45, 0, C.light);
    for (const c of HH_SBAY) { bay(W, c, HH_SARCH, 0.36); bay(W, c, HH_SBASE, 0.28); }
    for (let i = 0; i <= 8; i++) {
      const p = Math.min(D - 0.36, Math.max(0.36, i * 10.6));
      W.box(p - 0.36, p + 0.36, 4.98, 12.3, -0.05, 0.12, C.light);
      W.box(p - 0.46, p + 0.46, 12.3, 12.82, -0.05, 0.22, C.cream);
      W.box(p - 0.44, p + 0.44, 4.55, 4.98, -0.05, 0.2, C.cream);
    }
    W.box(0, D, 4.55, 4.95, -0.06, 0.16, C.cream); cornice(W, 0, D);
  }
  // --- the upper storey: nine arches on each face
  const ubay = UW / 9, uc = Array.from({ length: 9 }, (_, i) => (i + 0.5) * ubay), uholes = uc.map((c) => archPts(c, HH_UP.w, HH_UP.y0, HH_UP.ys));
  for (const F of [south(ux0, ux1, uz1, uz1 - 5), east(ux1, uz1, uz0, ux1 - 5), west(ux0, uz0, uz1, ux0 + 5), north(ux0, ux1, uz0, uz0 + 5)]) {
    const W = wall(B, F, dress);
    W.skin('upper', uvFrom(0, E), rectPts(UW / 2, UW, E, HH_UY1), uholes, -0.4, 0, C.light);
    for (const c of uc) bay(W, c, HH_UP, 0.22, { n: -0.26, col: C.stone });
    W.box(0, UW, 18.24, HH_UY1, -0.05, 0.12, C.cream);
  }
  // --- the two octagonal corner towers: smooth brick faces with cut arches, cream bands and copper-capped cupolas
  let topOut = 19.95;
  const towers = [[x0 + 6.4, z1 - 12.2, 5.1], [x0 + 5.6, z0 + 14.0, 5.3]];
  for (const [tx, tz, r] of towers) {
    const ring = oct(tx, tz, r, 8);
    B.extrude({ outer: oct(tx, tz, r - 0.2, 8), holes: [] }, S, 24.6, C.brick, C.brick);
    B.extrude({ outer: oct(tx, tz, r + 0.3, 8), holes: [] }, 12.1, 12.6, C.cream, C.cream);
    B.extrude({ outer: oct(tx, tz, r + 0.32, 8), holes: [] }, 22.6, 24.8, C.cream, C.cream);
    for (let k = 0; k < 8; k++) {
      const p = ring[k], q = ring[(k + 1) % 8], F = wallOn(p, q, [tx, tz]), Wt = wall(B, F, dress), kx = HH_TW / F.len, c = F.len / 2;
      const holes = HH_TWL.map(([w, y0, ys]) => archPts(c, w / kx, y0, ys));
      Wt.skin('twr', (t, y) => [t * kx, y], rectPts(c, F.len, 0, 24.6), holes, -0.2, 0.06, C.stone);
      for (const [w, y0, ys] of HH_TWL) {
        const wf = w / kx;
        Wt.skin('glass', (t, y) => [Math.max(0, Math.min(1, (t - c + wf / 2) / wf)), Math.max(0, Math.min(1, (y - y0) / (ys + wf / 2 - y0)))], archPts(c, wf, y0, ys), [], null, -0.16, '#26333f', { cast: false });
        Wt.archivolt(c, wf, ys, 0.18, -0.02, 0.16, C.light, 12);
        Wt.box(c - 0.15, c + 0.15, ys + wf / 2 - 0.08, ys + wf / 2 + 0.24, -0.02, 0.22, C.cream);
      }
    }
    topOut = Math.max(topOut, cupola(B, tx, tz, 24.8, { r: 3.3, drum: 3.5, cap: 4.6, color: C.cream, roof: C.copper, ly: true }));
    ctx.world?.addPolygon?.(oct(tx, tz, r + 0.2, 8));
  }
  // --- the entrance: landing and steps, the bronze-and-glass marquee on tie rods, lanterns and sconces
  const ex = x0 + HH_PAV.c, bronze = '#34363a';
  B.box(ex - 5.4, S - 0.2, pz, ex + 5.4, 0.68, pz + 2.4, C.stone, { surface: 'paving' });
  for (let i = 0; i < 3; i++) B.box(ex - 5.6 - i * 0.3, S - 0.2, pz + 2.4 + i * 0.46, ex + 5.6 + i * 0.3, 0.68 - (i + 1) * 0.14, pz + 2.4 + (i + 1) * 0.46, C.stone);
  for (const s of [-1, 1]) { B.box(ex + s * 5.58 - 0.24, S - 0.2, pz, ex + s * 5.58 + 0.24, 1.18, pz + 2.46, C.stone); B.geometry(GEO.ico, place(ex + s * 5.58, 1.46, pz + 2.46, 0.5, 0.5, 0.5), C.stone, { cast: false }); }
  const my = 4.2, mz = pz + 3.1, mh = 4.35;
  B.box(ex - mh + 0.16, my + 0.04, pz, ex + mh - 0.16, my + 0.13, mz - 0.2, '#a9c9d1', { cast: false });
  B.box(ex - mh, my, mz - 0.22, ex + mh, my + 0.21, mz, bronze);
  for (const s of [-1, 1]) B.box(ex + s * mh - 0.11, my, pz, ex + s * mh + 0.11, my + 0.21, mz, bronze);
  for (const x of [ex - 1.45, ex + 1.45]) B.box(x - 0.06, my, pz, x + 0.06, my + 0.19, mz - 0.2, bronze, { cast: false });
  for (const s of [-1, 1]) {
    B.beam(ex + s * (mh - 0.32), my + 0.2, mz - 0.3, ex + s * (mh - 0.32), 8.5, pz + 0.04, 0.07, bronze, { cast: false });
    const lx = ex + s * (mh - 0.55), lz = mz - 0.55;
    B.beam(lx, my, lz, lx, my - 0.4, lz, 0.05, bronze, { cast: false });
    B.box(lx - 0.2, my - 0.86, lz - 0.2, lx + 0.2, my - 0.44, lz + 0.2, '#ffe3a6', { cast: false, lit: '#ffdf9e' });
    B.box(lx - 0.27, my - 0.44, lz - 0.27, lx + 0.27, my - 0.36, lz + 0.27, bronze, { cast: false });
    B.box(lx - 0.24, my - 0.94, lz - 0.24, lx + 0.24, my - 0.86, lz + 0.24, bronze, { cast: false });
    const sx = ex + s * 4.15;
    B.box(sx - 0.12, 3.3, pz, sx + 0.12, 3.6, pz + 0.3, bronze, { cast: false });
    B.box(sx - 0.18, 3.36, pz + 0.28, sx + 0.18, 3.98, pz + 0.62, '#ffe3a6', { cast: false, lit: '#ffdf9e' });
    B.box(sx - 0.24, 3.98, pz + 0.22, sx + 0.24, 4.08, pz + 0.68, bronze, { cast: false });
  }
  ctx.world?.addBox?.(ex - 5.8, pz, ex + 5.8, pz + 3.9); // the entrance steps and landing
  clear(ctx, x0 - 1, x1 + 1, z0 - 1, z1 + 0.6);
  clear(ctx, ex - 6.8, ex + 6.8, z1, z1 + 4.9);
  ctx.world?.addPolygon?.(rectRing(x0, z0, x1, z1), 'tall');
  ctx.dynamic.push(dress.build());
  return { top: topOut, solid: 17 };
}

// ===========================================================================================================================
// 2. Crystal Gardens (752899914): a stone-based glass house under a copper barrel vault, and its east bay.
// ===========================================================================================================================
const CG = { ID: 752899914, x0: 1447.2, x1: 1485, z0: -690.8, z1: -630.2, B: 3.2, E: 14.6, R: 6.6, BX0: 1485, BX1: 1497.4, BZ0: -679.5, BZ1: -643.5 };
function paintPalm(g, x, y, h) { // a painted palm inside the glass house: a leaning trunk and arching fronds
  g.save(); g.strokeStyle = '#6f5a3c'; g.lineWidth = 0.32; g.lineCap = 'round';
  g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 0.5, y + h * 0.5, x + 0.2, y + h); g.stroke();
  g.fillStyle = '#3f7a4c'; g.strokeStyle = '#3f7a4c'; g.lineWidth = 0.26;
  for (let k = 0; k < 7; k++) {
    const a = -Math.PI * 0.95 + (k / 6) * Math.PI * 0.9, ex = x + 0.2 + Math.cos(a) * 2.5, ey = y + h + Math.sin(a) * 1.5 - 0.2;
    g.beginPath(); g.moveTo(x + 0.2, y + h); g.quadraticCurveTo(x + 0.2 + Math.cos(a) * 1.5, y + h + Math.sin(a) * 1.5 + 0.5, ex, ey); g.stroke();
  }
  g.restore();
}
function crystalEnd(g, emit) { // the south / north glass gable: 37.8 m wide, 21.2 m to the crown
  const W = 37.8, cx = W / 2, E = CG.E, R = CG.R;
  if (emit) {
    glassGrad(g, 1.2, CG.B + 0.1, W - 2.4, E - CG.B - 0.6, '#ffd898', '#ffedc4');
    g.fillStyle = '#ffdf9e'; g.beginPath(); g.arc(cx, E, W / 2 - 0.9, 0, Math.PI); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.55)'; for (let i = 1; i < 14; i++) g.fillRect(1.9 + (i * (W - 3.8)) / 14 - 0.12, CG.B, 0.24, E - CG.B);
    for (let i = 0; i < 9; i++) { const x = 3.3 + i * ((W - 6.6) / 8); archWindow(g, emit, x, i === 4 ? 3.6 : 2.6, i === 4 ? 0.06 : 0.55, i === 4 ? 2.0 : 1.7, { frame: '#000', f: 0.75, bar: 0.08, lit: true }); }
    return;
  }
  fill(g, C.stone, -1, 0, W + 2, CG.B); fill(g, C.shade, -1, 0, W + 2, 0.55);
  underShadow(g, 0, CG.B, W, 0.3); fill(g, C.cream, -1, CG.B - 0.12, W + 2, 0.34);
  // base arcade: a centre door, 8 shop windows
  for (let i = 0; i < 9; i++) {
    const x = 3.3 + i * ((W - 6.6) / 8);
    archWindow(g, emit, x, i === 4 ? 3.6 : 2.6, i === 4 ? 0.06 : 0.55, i === 4 ? 2.0 : 1.7, { frame: i === 4 ? C.cream : '#3d352c', f: 0.7, bar: 0.08, sill: i !== 4 });
  }
  // the glass wall: sky-tinted panes, white iron mullions, palms and warm lights inside
  fill(g, '#8db6c0', 1.1, E, W - 2.2, 0.5);
  glassGrad(g, 1.1, CG.B + 0.2, W - 2.2, E - CG.B - 0.2, '#41616f', '#a9ccd2');
  for (let i = 0; i < 7; i++) paintPalm(g, 4.2 + i * 4.9 + (i % 2) * 0.6, CG.B + 0.2, 5.6 + (i % 3) * 1.2);
  fill(g, 'rgba(255,214,150,0.28)', 1.6, CG.B + 0.4, W - 3.2, 2.4); // (lit floor)
  g.strokeStyle = '#f2f5f1'; g.lineWidth = 0.2; g.strokeRect(1.4, CG.B + 0.1, W - 2.8, E - CG.B);
  for (let i = 1; i < 14; i++) fill(g, '#f2f5f1', 1.4 + (i * (W - 2.8)) / 14 - 0.09, CG.B, 0.18, E - CG.B);
  for (const y of [CG.B + 3.8, E - 2.2]) fill(g, '#f2f5f1', 1.4, y - 0.08, W - 2.8, 0.16);
  // the gable fan
  g.save(); g.beginPath(); g.rect(-1, E, W + 2, R + 1); g.clip();
  glassGrad(g, 1.0, E + 0.2, W - 2.0, R, '#3f6070', '#9cc3ca');
  fill(g, 'rgba(255,214,150,0.3)', 1.5, E + 0.2, W - 3.0, 1.8);
  for (let i = 1; i < 12; i++) { const x = (i / 12 - 0.5) * 2 * (W / 2 - 1.2); const yy = Math.sqrt(Math.max(0, 1 - (x / (W / 2 - 1.2)) ** 2)) * R; fill(g, '#f2f5f1', cx + x - 0.085, E, 0.17, yy); }
  g.strokeStyle = '#f2f5f1'; g.lineWidth = 0.3; g.beginPath(); g.ellipse(cx, E, W / 2 - 1.05, R - 0.15, 0, Math.PI, 0); g.stroke();
  g.beginPath(); g.ellipse(cx, E, (W / 2 - 1.05) * 0.5, (R - 0.15) * 0.5, 0, Math.PI, 0); g.stroke();
  g.restore();
  fill(g, '#8db6c0', -1, 0, 1.4, E + R); fill(g, '#8db6c0', W - 0.4, 0, 1.6, E + R);
  fill(g, '#33424c', -1, E + R - 0.1, W + 2, R + 1.2); // (sky beyond the gable: trims the painted corners)
}
function crystalSide(g, emit) { // 60.6 m along the house: stone base, glass wall, iron mullions
  const W = 60.6, B = CG.B, E = CG.E;
  if (emit) {
    glassGrad(g, 0.4, B + 0.2, W - 0.8, E - B - 0.3, '#ffd28c', '#ffe9bd');
    g.fillStyle = 'rgba(0,0,0,0.5)'; for (let i = 0; i < 16; i++) g.fillRect(0.4 + (i * (W - 0.8)) / 16 - 0.1, B, 0.2, E - B);
    for (let i = 0; i < 15; i++) { const x = 2.2 + i * ((W - 4.4) / 14); archWindow(g, emit, x, 2.7, 0.7, 1.75, { frame: '#000', f: 0.7, bar: 0.08, lit: true }); }
    return;
  }
  fill(g, C.stone, -1, 0, W + 2, B); fill(g, C.shade, -1, 0, W + 2, 0.55); underShadow(g, 0, B, W, 0.3); fill(g, C.cream, -1, B - 0.12, W + 2, 0.34);
  for (let i = 0; i < 15; i++) { const x = 2.2 + i * ((W - 4.4) / 14); archWindow(g, emit, x, 2.7, 0.7, 1.75, { frame: '#3d352c', f: 0.65, bar: 0.08 }); }
  if (emit) return;
  glassGrad(g, 0.4, B + 0.22, W - 0.8, E - B - 0.22, '#41616f', '#a9ccd2');
  for (let i = 0; i < 11; i++) paintPalm(g, 3.4 + i * 5.3 + (i % 2) * 0.5, B + 0.22, 5.2 + (i % 3) * 1.4);
  fill(g, 'rgba(255,214,150,0.28)', 0.8, B + 0.4, W - 1.6, 2.3);
  g.strokeStyle = '#f2f5f1'; g.lineWidth = 0.2; g.strokeRect(0.7, B + 0.1, W - 1.4, E - B);
  for (let i = 1; i < 22; i++) fill(g, '#f2f5f1', 0.7 + (i * (W - 1.4)) / 22 - 0.09, B, 0.18, E - B);
  for (const y of [B + 3.8, E - 2.2]) fill(g, '#f2f5f1', 0.7, y - 0.08, W - 1.4, 0.16);
  fill(g, C.cream, -1, E, W + 2, 0.42); fill(g, C.shade, -1, E - 0.14, W + 2, 0.16);
}
function crystalBay(g, emit) { // the east bay: cream stone, tall arched windows, cornice (36 x 10.6)
  const W = 36, H = 10.6;
  if (!emit) {
    fill(g, C.cream, -1, 0, W + 2, H); fill(g, C.base, -1, 0, W + 2, 1.5); fill(g, C.shade, -1, 0, W + 2, 0.4);
    fill(g, C.light, -1, 8.5, W + 2, 0.34); fill(g, C.shade, -1, 8.36, W + 2, 0.14); fill(g, C.cream, -1, 8.84, W + 2, 1.1);
    for (let x = 0; x <= W; x += 4.5) fill(g, C.light, x - 0.25, 1.5, 0.5, 7.0);
  }
  for (let i = 0; i < 7; i++) {
    const x = 3.2 + i * 4.93;
    archWindow(g, emit, x, 2.9, 2.2, 5.6, { frame: C.cream, f: 0.5, bar: 0.08 });
    if (!emit) fill(g, C.light, x - 1.7, 1.9, 3.4, 0.26);
  }
  if (!emit) label(g, 'CRYSTAL GARDENS', W / 2, 9.4, 0.72, C.brickD, { spacing: 0.22 });
  else label(g, 'CRYSTAL GARDENS', W / 2, 9.4, 0.72, '#ffe9b8', { spacing: 0.22 });
}
function crystalGardens(B, b, ctx) {
  const { x0, x1, z0, z1, B: B0, E, R, BX0, BX1, BZ0, BZ1 } = CG, W = x1 - x0, L = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  // the glass mass, a stone kerb at its foot, and the copper barrel vault over it
  B.box(x0, S, z0, x1, E, z1, '#7ea7b2');
  B.box(x0 - 0.28, S, z0 - 0.28, x1 + 0.28, B0, z1 + 0.28, C.stone);
  barrelVaultZ(B, z0, z1, cx, W / 2, E, R, C.copper, { n: 12, ribs: 9, ribCol: C.copperL, ribW: 0.36, skylight: 5.2, skylit: '#ffe2a8' });
  parapetRect(B, x0 - 0.1, z0 - 0.1, x1 + 0.1, z1 + 0.1, E - 0.3, E + 0.24, 0.26, C.cream);
  // east bay
  B.box(BX0, S, BZ0, BX1, 10.2, BZ1, C.cream);
  B.box(BX0 - 0.15, 10.0, BZ0 - 0.15, BX1 + 0.15, 10.6, BZ1 + 0.15, C.shade);
  barrelVaultZ(B, BZ0 + 0.6, BZ1 - 0.6, (BX0 + BX1) / 2 + 0.3, (BX1 - BX0) / 2 - 0.3, 10.6, 2.2, '#b7d3dc', { n: 6, ribs: 6, ribCol: '#f2f5f1', ribW: 0.22, skylight: 2.4 });
  // painted fronts
  const dress = dressOf('crystal-dress', 2048, 1024, [['end', W, 21.2, 0, 8], ['side', L, E, 0, 8], ['bay', 36, 10.6, 0, 8], ['roofE', 12.4, 2.4, 0, 8]], {
    end: crystalEnd, side: crystalSide, bay: crystalBay,
    roofE(g, emit) { if (!emit) glassGrad(g, 0, 0, 12.4, 2.4, '#41616f', '#a9ccd2'); else glassGrad(g, 0, 0, 12.4, 2.4, '#ffd28c', '#ffe9bd'); },
  }, C.cream);
  const FS = south(x0, x1, z1, z1 - 6), Ws = wall(B, FS, dress);
  Ws.skin('end', uvFrom(0, 0), rectPts(W / 2, W, 0, E), [], -0.3, 0.07, C.cream);
  Ws.skin('end', uvFrom(0, 0), arcPts(W / 2, W / 2 - 0.02, E, R), [], -0.3, 0.07, C.copper);
  const FN = north(x0, x1, z0, z0 + 6), Wn = wall(B, FN, dress);
  Wn.skin('end', uvFrom(0, 0), rectPts(W / 2, W, 0, E), [], -0.3, 0.07, C.cream);
  Wn.skin('end', uvFrom(0, 0), arcPts(W / 2, W / 2 - 0.02, E, R), [], -0.3, 0.07, C.copper);
  const FW = west(x0, z0, z1, x0 + 6), Wl = wall(B, FW, dress);
  Wl.skin('side', uvFrom(0, 0), rectPts(L / 2, L, 0, E), [], -0.3, 0.07, C.cream);
  const FE = east(x1, z0, z1, x1 - 6), We = wall(B, FE, dress);
  We.skin('side', uvFrom(0, 0), rectPts(L / 2, L, 0, E), [], -0.3, 0.07, C.cream);
  // the bay's east face and south end
  const FBe = east(BX1, BZ0, BZ1, BX1 - 5), Wbe = wall(B, FBe, dress);
  Wbe.skin('bay', uvFrom(0, 0), rectPts((BZ1 - BZ0) / 2, BZ1 - BZ0, 0, 10.6), [], -0.3, 0.07, C.cream);
  const FBs = south(BX0, BX1, BZ1, BZ1 - 5), Wbs = wall(B, FBs, dress);
  Wbs.skin('bay', uvFrom(0, 0), rectPts((BX1 - BX0) / 2, BX1 - BX0, 0, 10.6), [], -0.3, 0.07, C.cream);
  // a row of café umbrellas and planters on the walk between the house and the wheel plaza
  ctx.world?.addPolygon?.(rectRing(x0, z0, x1, z1), 'tall'); ctx.world?.addPolygon?.(rectRing(BX0, BZ0, BX1, BZ1), 'tall'); // the glass house and its east bay
  clear(ctx, x0 - 1, z0 - 1, BX1 + 1, z1 + 1);
  ctx.dynamic.push(dress.build());
  return { top: E + R + 0.1, solid: E, boxes: [{ ring: rect(BX0, BZ0, BX1, BZ1), top: 13 }] };
}

// ===========================================================================================================================
// 3. Skyline Stage (205025619): a low oval drum under a white tent with masts and cables, its doors on the south.
// ===========================================================================================================================
const SS = { ID: 205025619, x0: 1582.7, x1: 1658.2, z0: -689.4, z1: -638.1, cx: 1620.4, cz: -663.7, rx: 34.2, rz: 22.6, E: 5.6, TOP: 13.8 };
function stageFront(g, emit) { // 56 x 5.6
  const W = 56, H = SS.E, bw = W / 8;
  if (!emit) {
    fill(g, '#ded8c8', -1, 0, W + 2, H); fill(g, '#c7c0ae', -1, 0, W + 2, 0.42);
    fill(g, C.navy, -1, 4.3, W + 2, 0.5); fill(g, C.gold, -1, 4.22, W + 2, 0.1);
    fill(g, C.cream, -1, 4.8, W + 2, 0.84); fill(g, C.shade, -1, 4.8, W + 2, 0.1);
    for (let i = 0; i <= 8; i++) fill(g, '#cfc8b6', i * bw - 0.32, 0.42, 0.64, 3.85);
  }
  for (let i = 0; i < 8; i++) {
    const x = (i + 0.5) * bw;
    if (i === 3 || i === 4) { // the double glass doors under a striped awning
      if (!emit) { for (let k = 0; k < 8; k++) fill(g, k % 2 ? C.light : C.teal, i * bw, 3.55, bw, 0.5); }
      sash(g, emit, x - 2.3, 0.12, 4.6, 3.1, { frame: '#2a3038', f: 0.85, cols: 4, rows: 1, sill: false, blind: 0 });
    } else {
      sash(g, emit, x - 2.4, 1.0, 4.8, 2.6, { frame: '#2a3038', f: 0.6, cols: 3, rows: 1 });
      if (!emit) { fill(g, '#8b7a62', x - 2.6, 3.7, 5.2, 0.14); }
    }
  }
  label(g, 'SKYLINE STAGE', W / 2, 4.5, 0.72, emit ? '#ffe6b0' : C.cream, { spacing: 0.26 });
}
function skylineStage(B, b, ctx) {
  const mark = B.mark(); // (lifted onto the terrace)
  const { cx, cz, rx, rz, E, TOP } = SS, ell = circleRing(0, 0, 1, 36).map(([x, z]) => [cx + x * rx, cz + z * rz]);
  B.extrude({ outer: ell, holes: [] }, S, E, '#d7d1bf', '#dcd6c6');
  for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; B.box(cx + Math.cos(a) * rx - 0.16, S, cz + Math.sin(a) * rz - 0.16, cx + Math.cos(a) * rx + 0.16, E - 0.1, cz + Math.sin(a) * rz + 0.16, C.cream, { cast: false }); }
  // the straight entrance front on the south
  B.box(1592.0, S, -641.2, 1648.0, E, -640.2, '#ded8c8');
  B.box(1591.3, E - 0.14, -641.7, 1648.7, E + 0.2, -639.7, C.cream);
  // the tent roof, white, faceted, with its masts and cables
  const n = 9, segs = 36, H = TOP - E;
  const pt = (i, j) => { const t = (i / n) * Math.PI / 2, a = (j / segs) * Math.PI * 2, r = Math.cos(t), y = E + H * Math.pow(Math.sin(t), 0.9); return [cx + Math.cos(a) * rx * 1.07 * r, y, cz + Math.sin(a) * rz * 1.07 * r]; };
  const nrm = (t, a) => { const v = new THREE.Vector3((Math.cos(t) * Math.cos(a)) / (rx * 1.07), Math.sin(t) / H / 0.9, (Math.cos(t) * Math.sin(a)) / (rz * 1.07)).normalize(); return [v.x, v.y, v.z]; };
  for (let i = 0; i < n; i++) {
    const t0 = (i / n) * Math.PI / 2, t1 = ((i + 1) / n) * Math.PI / 2;
    for (let j = 0; j < segs; j++) {
      const a0 = (j / segs) * Math.PI * 2, a1 = ((j + 1) / segs) * Math.PI * 2, A = pt(i, j), Bq = pt(i, j + 1), Cq = pt(i + 1, j + 1), D = pt(i + 1, j), nn = nrm((t0 + t1) / 2, (a0 + a1) / 2), col = i % 2 ? C.light : C.canvas;
      if (i === n - 1) B.face(A, Bq, D, D, nn, col, { cast: true }); else B.face(A, Bq, Cq, D, nn, col, { cast: true });
    }
  }
  for (let k = 0; k < 12; k++) { // seams from the apex to the eave
    const a = (k / 12) * Math.PI * 2; let p = [cx, TOP + 0.08, cz];
    for (let i = 1; i <= 5; i++) { const t = (i / 5) * Math.PI / 2, r = Math.cos(t), q = [cx + Math.cos(a) * rx * 1.07 * r, E + H * Math.pow(Math.sin(t), 0.9) + 0.09, cz + Math.sin(a) * rz * 1.07 * r]; B.beam(p[0], p[1], p[2], q[0], q[1], q[2], 0.16, '#d6d2c6', { cast: false }); p = q; }
  }
  for (const a of [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4]) {
    const bx = cx + Math.cos(a) * rx * 0.82, bz = cz + Math.sin(a) * rz * 0.82;
    B.beam(bx, E, bz, bx, TOP + 2.0, bz, 0.26, C.steel);
    B.beam(bx, TOP + 1.8, bz, cx, TOP + 0.1, cz, 0.1, '#c9cdd4', { cast: false });
  }
  B.beam(cx, TOP - 0.4, cz, cx, TOP + 3.6, cz, 0.22, C.steel);
  B.geometry(GEO.ico, new THREE.Matrix4().makeScale(0.3, 0.3, 0.3).setPosition(cx, TOP + 3.66, cz), C.gold, { cast: false });
  // painted entrance front
  const dress = dressOf('stage-dress', 1024, 256, [['front', 56, SS.E, 0, 10]], { front: stageFront }, '#ded8c8');
  const F = south(1592, 1648, -640.2, -645), Wf = wall(B, F, dress);
  Wf.skin('front', uvFrom(0, 0), rectPts(28, 56, 0, SS.E), [], -0.35, 0.07, '#ded8c8');
  clear(ctx, SS.x0 - 1, SS.z0 - 1, SS.x1 + 1, SS.z1 + 5.2);
  ctx.world?.addPolygon?.(ell); ctx.world?.addPolygon?.(rectRing(1592.0, -641.2, 1648.0, -640.2), 'tall'); // the oval and its straight entrance front
  liftToTerrace(B, mark, dress);
  ctx.dynamic.push(dress.build());
  return { top: TOP + 3.8, solid: 13 };
}

// ===========================================================================================================================
// 4. Retail grill (741288456): a small two-storey cream and brick pavilion with its teal awning and grill sign.
// ===========================================================================================================================
const RG = { ID: 741288456, x0: 1597.5, x1: 1615.8, z0: -640.9, z1: -628.7, E: 9.0 };
function grillFront(g, emit) {
  const W = 18.3;
  if (!emit) {
    fill(g, C.cream, -1, 0, W + 2, 7.2); fill(g, C.base, -1, 0, W + 2, 0.55); fill(g, C.shade, -1, 0, W + 2, 0.2);
    brickField(g, -1, 7.2, W + 2, 1.8, C.brick, 4);
    fill(g, C.shade, -1, 7.1, W + 2, 0.14);
    fill(g, C.navy, -1, 4.95, W + 2, 1.55); fill(g, C.gold, -1, 4.87, W + 2, 0.1);
    for (let k = 0; k < 12; k++) fill(g, k % 2 ? C.light : C.teal, k * (W / 12), 4.35, W / 12, 0.46);
    fill(g, C.shade, -1, 4.28, W + 2, 0.1);
    fill(g, '#3a342e', -1, 6.5, W + 2, 0.24); fill(g, '#3a342e', -1, 3.7, W + 2, 0.3);
    for (const x of [0.3, 6.5, 12.0, W - 0.3]) fill(g, '#3a342e', x - 0.16, 0.55, 0.32, 6.2);
    fill(g, C.shade, -1, 0.55, W + 2, 0.55);
  }
  for (let i = 0; i < 3; i++) {
    const x = 3.3 + i * 5.85;
    if (i === 1) { // the grill's serving counter and open kitchen
      sash(g, emit, x - 2.3, 1.0, 4.6, 2.5, { frame: '#3a342e', f: 0.85, cols: 2, rows: 1, sill: false, blind: 0 });
      if (!emit) { fill(g, C.wood, x - 2.3, 0.55, 4.6, 0.5); fill(g, C.red, x - 2.1, 3.62, 4.2, 0.3); }
    } else sash(g, emit, x - 2.3, 1.05, 4.6, 2.4, { frame: '#3a342e', f: 0.6, cols: 3, rows: 1 });
    sash(g, emit, x - 1.0, 7.65, 2.0, 1.1, { frame: C.cream, f: 0.55, cols: 2, rows: 1, sill: false });
  }
  label(g, 'PIER GRILL', W / 2, 5.72, 0.92, emit ? '#ffe7b4' : C.cream, { spacing: 0.24 });
}
function grillSide(g, emit) { // 12.2 x 9.0
  const W = 12.2;
  if (!emit) {
    fill(g, C.cream, -1, 0, W + 2, 7.2); fill(g, C.base, -1, 0, W + 2, 0.55); brickField(g, -1, 7.2, W + 2, 1.8, C.brick, 6);
    fill(g, C.shade, -1, 7.1, W + 2, 0.14); fill(g, C.light, -1, 8.8, W + 2, 0.2);
    for (const x of [0.2, 6.1, W - 0.35]) fill(g, C.light, x - 0.2, 0.55, 0.4, 6.5);
  }
  for (let i = 0; i < 2; i++) { const x = 3.3 + i * 5.7; sash(g, emit, x - 1.7, 4.15, 3.4, 2.3, { frame: C.cream, f: 0.5, cols: 2, rows: 2 }); sash(g, emit, x - 1.0, 7.65, 2.0, 1.1, { frame: C.cream, f: 0.5, cols: 2, rows: 1, sill: false }); }
  archWindow(g, emit, 6.1, 3.6, 0.05, 2.55, { frame: C.cream, f: 0.7, bar: 0.09, sill: false });
}
function retailGrill(B, b, ctx) {
  const mark = B.mark(); // (lifted onto the terrace)
  const { x0, x1, z0, z1, E } = RG, L = x1 - x0, D = z1 - z0;
  B.box(x0, S, z0, x1, 7.2, z1, C.cream, { surface: 'paving' });
  B.box(x0, 7.2, z0, x1, E, z1, C.brick);
  B.box(x0 - 0.22, 7.1, z0 - 0.22, x1 + 0.22, 7.42, z1 + 0.22, C.cream);
  parapetRect(B, x0, z0, x1, z1, E, E + 0.5, 0.22, C.brickL);
  B.box(x0 + 3, E, z0 + 4, x1 - 5, E + 0.9, z1 - 3, C.roofD, { cast: false });
  B.box(x0 + 0.6, 4.35, z1, x1 - 0.6, 4.55, z1 + 1.25, C.teal); // the awning
  B.box(x0 + 0.6, 4.26, z1 + 1.12, x1 - 0.6, 4.58, z1 + 1.28, C.tealD, { cast: false });
  const dress = dressOf('grill-dress', 1024, 256, [['front', L, E, 0, 14], ['side', D, E, 0, 14]], { front: grillFront, side: grillSide }, C.cream);
  const Fs = south(x0, x1, z1, z1 - 5), Ws = wall(B, Fs, dress);
  Ws.skin('front', uvFrom(0, 0), rectPts(L / 2, L, 0, E), [], -0.3, 0.06, C.cream);
  const Fe = east(x1, z0, z1, x1 - 4), We = wall(B, Fe, dress);
  We.skin('side', uvFrom(0, 0), rectPts(D / 2, D, 0, E), [], -0.3, 0.06, C.cream);
  ctx.world?.addPolygon?.(rectRing(x0, z0, x1, z1), 'tall');
  clear(ctx, x0 - 1.5, z0 - 1, x1 + 1.5, z1 + 1.8);
  liftToTerrace(B, mark, dress);
  ctx.dynamic.push(dress.build());
  return { top: E + 0.5, solid: E };
}

// ===========================================================================================================================
// 5. Arcade (741288438): a cream colonnade building whose south-west front runs in a shallow bend to the east.
// ===========================================================================================================================
const AC = { ID: 741288438, E: 10.4, front: [[1620.7, -632], [1628, -634.7], [1633.8, -635.6], [1640.5, -635], [1646.8, -633.1], [1654.2, -629.6], [1666.6, -622.5]], ring: [[1620.7, -632], [1628, -634.7], [1633.8, -635.6], [1640.5, -635], [1646.8, -633.1], [1654.2, -629.6], [1666.6, -622.5], [1669.2, -624.2], [1669.2, -648], [1620.7, -648]] };
function arcadePaint(g, emit) { // a 46 m strip of bays, 10.4 m tall
  const W = 46, H = AC.E, bay = 4.6;
  if (!emit) {
    fill(g, C.cream, -1, 0, W + 2, H + 1); fill(g, C.base, -1, 0, W + 2, 1.3); fill(g, C.shade, -1, 0, W + 2, 0.36);
    for (let k = 0; k <= 10; k++) fill(g, C.light, k * bay - 0.28, 1.3, 0.56, 8.2);
    fill(g, C.shade, -1, 9.4, W + 2, 0.14); fill(g, C.cream, -1, 9.54, W + 2, 0.86); fill(g, C.light, -1, 9.4, W + 2, 0.14);
    for (let k = 0; k < 46; k += 1.15) fill(g, C.shade, k, 9.95, 0.5, 0.28);
  }
  for (let k = 0; k < 10; k++) {
    const x = (k + 0.5) * bay;
    archWindow(g, emit, x, 3.3, 0.06, 2.35, { frame: C.light, f: 0.7, bar: 0.1, sill: false });
    archWindow(g, emit, x, 2.3, 5.3, 7.1, { frame: C.cream, f: 0.5, bar: 0.08 });
    if (!emit) { fill(g, C.light, x - 1.55, 5.05, 3.1, 0.2); fill(g, 'rgba(60,40,24,0.35)', x - 1.9, 4.05, 3.8, 0.2); }
  }
}
function arcade(B, b, ctx) {
  const mark = B.mark(); // (lifted onto the terrace)
  const { ring, front, E } = AC;
  B.extrude({ outer: ring, holes: [] }, S, E - 0.2, C.roof, C.cream);
  const bb = boundsOf(ring);
  parapetRect(B, bb.x0, bb.z0, bb.x1, bb.z1, E - 0.2, E + 0.35, 0.26, C.light);
  B.box(bb.x0 + 3, E - 0.2, bb.z0 + 3, bb.x1 - 3, E + 1.1, bb.z1 - 4, C.roofD, { cast: false });
  const dress = dressOf('arcade-dress', 1024, 256, [['arc', 46, E, 0, 8]], { arc: arcadePaint }, C.cream);
  const inside = [1643, -634];
  for (let i = 0; i + 1 < front.length; i++) {
    const p = front[i], q = front[i + 1], F = wallOn(p, q, inside), W = wall(B, F, dress);
    W.skin('arc', (x, y) => [x - F.len / 2 + 23, y], rectPts(F.len / 2, F.len, 0, E), [], -0.25, 0.07, C.cream);
  }
  ctx.world?.addPolygon?.(ring, 'tall'); // the bend-fronted footprint as built
  clear(ctx, bb.x0 - 1, bb.z0 - 1, bb.x1 + 1, bb.z1 + 1);
  liftToTerrace(B, mark, dress);
  ctx.dynamic.push(dress.build());
  return { top: E + 0.35, solid: E };
}

// ===========================================================================================================================
// 6. Annex (741288466): the narrow brick service block between the arcade and the garage.
// ===========================================================================================================================
const AX = { ID: 741288466, x0: 1667.7, x1: 1673.5, z0: -694.1, z1: -635.9, E: 9.6 };
function annexEnd(g, emit) {
  const W = 5.8;
  if (!emit) {
    brickField(g, -1, 0, W + 2, 10.6, C.brick, 8); fill(g, C.stone, -1, 0, W + 2, 1.4); fill(g, C.shade, -1, 0, W + 2, 0.32);
    fill(g, C.cream, -1, 8.5, W + 2, 0.36); fill(g, C.shade, -1, 8.36, W + 2, 0.14); fill(g, C.cream, -1, 8.86, W + 2, 0.9);
  }
  sash(g, emit, 0.75, 2.1, 1.9, 2.4, { frame: C.cream, f: 0.5, cols: 2, rows: 2 });
  sash(g, emit, 3.15, 2.1, 1.9, 2.4, { frame: C.cream, f: 0.5, cols: 2, rows: 2 });
  sash(g, emit, 0.9, 5.5, 1.6, 2.2, { frame: C.cream, f: 0.45, cols: 1, rows: 2, sill: false });
  sash(g, emit, 3.3, 5.5, 1.6, 2.2, { frame: C.cream, f: 0.45, cols: 1, rows: 2, sill: false });
}
function annex(B, b, ctx) {
  const { x0, x1, z0, z1, E } = AX;
  B.box(x0, S, z0, x1, E, z1, C.brick);
  B.box(x0 - 0.15, 8.5, z0 - 0.15, x1 + 0.15, 8.9, z1 + 0.15, C.cream);
  B.box(x0 - 0.15, E, z0 - 0.15, x1 + 0.15, E + 0.32, z1 + 0.15, C.cream);
  const dress = dressOf('annex-dress', 256, 256, [['end', 5.8, 10.6, 0, 18]], { end: annexEnd }, C.brick);
  const F = south(x0, x1, z1, z1 - 4), Wf = wall(B, F, dress);
  Wf.skin('end', uvFrom(0, 0), rectPts(2.9, 5.8, 0, 9.6), [], -0.25, 0.06, C.brick);
  ctx.world?.addPolygon?.(rectRing(x0, z0, x1, z1), 'tall');
  ctx.dynamic.push(dress.build());
  return { top: E + 0.32, solid: E };
}

// ===========================================================================================================================
// 7. Garage (742046949): a concrete car park, open bands of floors, and its stair tower with a blue parking sign.
// ================================================================================================---------------------------
const GA = { ID: 742046949, x0: 1669, x1: 1737.5, z0: -701.1, z1: -627.9, E: 13.8, T: 19.0, SE: 19.6 };
function garagePaint(g, emit) { // 68.5 x 13.8
  const W = 68.5, H = GA.E;
  if (emit) {
    for (const [y, f] of [[3.0, 0.4], [6.1, 0.5], [9.2, 0.55]]) for (let x = 2; x < W - 4; x += 6.8) glow(g, x, y, 4.2, 0.24, f * 0.5, '255,214,150');
    return;
  }
  fill(g, '#d9d3c6', -1, 0, W + 2, H + 1); fill(g, '#c4bdae', -1, 0, W + 2, 0.5);
  for (const [y, h] of [[3.0, 2.5], [6.1, 2.5], [9.2, 2.5]]) {
    fill(g, '#3d434c', -1, y, W + 2, h);
    for (let x = 0; x <= W + 0.01; x += 6.85) fill(g, '#d9d3c6', x - 0.3, y, 0.6, h);
    fill(g, 'rgba(130,140,150,0.35)', -1, y + h - 0.5, W + 2, 0.5);
    fill(g, '#e7e1d4', -1, y + h, W + 2, 0.65); fill(g, 'rgba(40,30,20,0.25)', -1, y + h, W + 2, 0.14);
  }
  // ground floor: a few doors and windows, the ramp mouth
  for (let i = 0; i < 6; i++) { const x = 6 + i * 11; if (i === 4) { fill(g, '#2b3036', x - 2.2, 0.1, 4.4, 2.7); fill(g, C.gold, x - 2.4, 2.8, 4.8, 0.16); } else { fill(g, '#4a525c', x - 1.7, 0.9, 3.4, 1.8); g.strokeStyle = '#c9c2b4'; g.lineWidth = 0.12; g.strokeRect(x - 1.7, 0.9, 3.4, 1.8); } }
  for (let k = 0; k < 9; k++) fill(g, C.cream, 1 + k * 8.5, 12.2, 0.55, 1.6);
  fill(g, C.shade, -1, 12.0, W + 2, 0.2); fill(g, '#e7e1d4', -1, 13.3, W + 2, 0.85); fill(g, 'rgba(40,30,20,0.22)', -1, 13.3, W + 2, 0.16);
}
function parkingSign(g, emit) { // 4 x 4: a blue disc with a white P
  if (!emit) { fill(g, '#1f4c8a', 0, 0, 4, 4); g.fillStyle = '#f2f5f8'; g.beginPath(); g.arc(2, 2, 1.55, 0, Math.PI * 2); g.fill(); }
  label(g, 'P', 2, 2.02, 2.2, emit ? '#ffe9b8' : '#1f4c8a', { font: 'Arial, Helvetica, sans-serif', spacing: 0, weight: 800 });
}
function garage(B, b, ctx) {
  const { x0, x1, z0, z1, E, T, SE } = GA, L = x1 - x0, D = z1 - z0;
  B.box(x0, S, z0, x1, E, z1, '#d9d3c6');
  parapetRect(B, x0, z0, x1, z1, E, E + 0.85, 0.28, '#e7e1d4');
  // the roof: a deck of parked cars' bays painted as dark strips, a lift and stair bulkheads
  B.box(x0 + 4, E, z0 + 6, x0 + 16, E + 2.6, z0 + 16, '#cfc8b8'); B.box(x0 + 4.2, E + 2.6, z0 + 6.2, x0 + 15.8, E + 2.9, z0 + 15.8, '#b6af9f');
  B.box(x1 - 14, E, z0 + 6, x1 - 6, E + 2.2, z0 + 12, '#cfc8b8');
  for (let x = x0 + 3; x < x1 - 4; x += 3.1) B.box(x, E + 0.02, z1 - 22, x + 0.14, E + 0.08, z1 - 7, C.light, { cast: false });
  // the stair tower at the south-west corner, with the blue parking sign
  B.box(x0 + 0.4, S, z1 - 8.4, x0 + 8.4, T - 0.6, z1 - 0.2, '#e4ded0');
  B.box(x0 + 0.15, T - 0.6, z1 - 8.65, x0 + 8.65, T, z1 + 0.05, C.cream);
  B.box(x0 + 2.2, T, z1 - 7.8, x0 + 6.6, T + 1.6, z1 - 2.2, '#b9b3a5', { cast: false });
  // facades painted
  const dress = dressOf('garage-dress', 2048, 512, [['gar', L, E, 0, 7], ['sign', 4, 4, 0, 24]], { gar: garagePaint, sign: parkingSign }, '#d9d3c6');
  const Fs = south(x0, x1, z1, z1 - 5), Ws = wall(B, Fs, dress);
  Ws.skin('gar', uvFrom(0, 0), rectPts(L / 2, L, 0, E), [], -0.3, 0.06, '#d9d3c6');
  const Fe = east(x1, z0, z1, x1 - 5), We = wall(B, Fe, dress);
  We.skin('gar', uvFrom(0, 0, D / L), rectPts(D / 2, D, 0, E), [], -0.3, 0.06, '#d9d3c6');
  // the parking sign on the stair tower's south and west faces
  const sx = x0 + 4.4, sz = z1 - 0.05;
  B.box(sx - 1.9, 14.6, sz - 0.02, sx + 1.9, 18.6, sz + 0.24, '#1f4c8a');
  const Fsig = south(sx - 1.9, sx + 1.9, sz + 0.24, sz), Wsig = wall(B, Fsig, dress);
  Wsig.skin('sign', uvFrom(0, 0), rectPts(2, 4, 0, 4), [], -0.1, 0.03, '#1f4c8a');
  B.box(x0 + 0.22, 14.6, z1 - 6.4, x0 + 0.48, 18.6, z1 - 2.6, '#1f4c8a');
  const Fsig2 = west(x0 + 0.22, z1 - 6.4, z1 - 2.6, x0 + 2), Wsig2 = wall(B, Fsig2, dress);
  Wsig2.skin('sign', uvFrom(0, 0), rectPts(2, 4, 0, 4), [], -0.1, 0.03, '#1f4c8a');
  ctx.world?.addPolygon?.(rectRing(x0, z0, x1, z1), 'tall');
  ctx.world?.addBox?.(x0 + 0.4, z1 - 8.4, x0 + 8.4, z1 - 0.2);
  clear(ctx, x0 - 1, z0 - 1, x1 + 1, z1 + 1);
  ctx.dynamic.push(dress.build());
  return { top: SE, solid: E, boxes: [{ ring: rect(x0 + 0.4, z1 - 8.4, x0 + 8.4, z1 - 0.2), top: T }] };
}

// ===========================================================================================================================
// 8. Glass theatre (753474606): a tall curtain-walled house on Dock Street, its glass prow to the west, a glass hip crown,
//    the red-and-gold marquee, and the vertical green blade sign with its letters running down: T H E A T E R.
// ===========================================================================================================================
const TH = { ID: 753474606, x0: 1673, x1: 1742.4, z0: -631.4, z1: -610.0, E: 23.6, CROWN: 4.5, prow: [[1662.0, -616.6], [1669.5, -625.6], [1673.0, -629.3], [1673.0, -610.0]], PE: 13.6 }; // (set 3.6 m back from Dock Street)
function theatreSouth(g, emit) {
  const W = 69.4, E = TH.E;
  if (!emit) {
    fill(g, '#dfe3e7', -1, 0, W + 2, E + 1);
    fill(g, C.cream, -1, 0, W + 2, 0.5); fill(g, C.shade, -1, 0, W + 2, 0.18);
    fill(g, C.navy, -1, 21.9, W + 2, 1.7); fill(g, C.gold, -1, 21.82, W + 2, 0.1); fill(g, C.gold, -1, 23.52, W + 2, 0.09);
    fill(g, '#2b333c', -1, 4.9, W + 2, 0.42); fill(g, '#2b333c', -1, 5.5, W + 2, 0.16);
    g.fillStyle = '#c3cad1';
    for (let x = 2.2; x < W; x += 4.34) g.fillRect(x - 0.12, 5.66, 0.24, 16.2);
    for (const y of [10.0, 15.9]) g.fillRect(2.2, y - 0.08, W - 4.4, 0.16);
  }
  windowGrid(g, emit, 2.2, 5.7, W - 4.4, 16.1, 16, 7, { frame: '#9aa4ae', f: 0.48, seed: 7, blind: 0.12, top: '#263b4a', bottom: '#7ea5b6' });
  for (let i = 0; i < 5; i++) {
    const x = 7.5 + i * 13.6;
    sash(g, emit, x - 2.2, 0.15, 4.4, 3.6, { frame: '#2b333c', f: 0.9, cols: 4, rows: 1, sill: false, blind: 0 });
    if (!emit) { fill(g, C.cream, x - 2.55, 3.9, 5.1, 0.2); fill(g, '#2b333c', x - 0.05, 0.15, 0.1, 3.6); }
  }
  label(g, 'THEATER', W / 2, 22.78, 1.15, emit ? '#ffe6ae' : C.cream, { spacing: 0.34 });
}
function theatreWest(g, emit) {
  const W = 25, E = TH.E;
  if (!emit) {
    fill(g, '#dfe3e7', -1, 0, W + 2, E + 1); fill(g, C.cream, -1, 0, W + 2, 0.5);
    fill(g, C.navy, -1, 21.9, W + 2, 1.7); fill(g, C.gold, -1, 21.82, W + 2, 0.1);
    fill(g, '#2b333c', -1, 5.1, W + 2, 0.36);
    for (let x = 1.6; x < W; x += 4.36) fill(g, '#c3cad1', x - 0.12, 5.46, 0.24, 16.4);
  }
  windowGrid(g, emit, 1.6, 5.5, W - 3.2, 16.35, 6, 7, { frame: '#9aa4ae', f: 0.4, seed: 11, top: '#263b4a', bottom: '#7ea5b6' });
  for (const x of [6.2, 12.5, 18.8]) sash(g, emit, x - 1.9, 0.15, 3.8, 3.9, { frame: '#2b333c', f: 0.85, cols: 3, rows: 1, sill: false, blind: 0 });
}
function theatreProw(g, emit) {
  const W = 11.7, H = 13.6;
  if (!emit) {
    fill(g, '#dfe3e7', -1, 0, W + 2, H + 1); fill(g, C.cream, -1, 0, W + 2, 0.5);
    glassGrad(g, 0.6, 0.5, W - 1.2, H - 0.6, '#263b4a', '#7ea5b6');
    g.strokeStyle = '#dfe3e7'; g.lineWidth = 0.22;
    for (let k = -3; k < 10; k++) { g.beginPath(); g.moveTo(k * 2.4, 0.5); g.lineTo(k * 2.4 + 8, H); g.stroke(); }
    for (let y = 2.6; y < H; y += 2.3) fill(g, '#dfe3e7', 0.6, y - 0.06, W - 1.2, 0.12);
    fill(g, C.navy, -1, H - 0.9, W + 2, 0.9); fill(g, C.gold, -1, H - 0.98, W + 2, 0.1);
  } else fill(g, 'rgba(255,196,120,0.45)', 0.8, 5.2, W - 1.6, H - 6.2);
  for (const x of [2.6, 5.85, 9.1]) sash(g, emit, x - 1.3, 0.12, 2.6, 4.4, { frame: emit ? '#000' : '#2b333c', f: 0.95, cols: 2, rows: 1, sill: false, blind: 0 });
}
function bladePaint(g, emit) { // 2.4 m wide, from y = 6.0 to 18.8
  if (emit) { fill(g, '#0b2e24', 0, 6, 2.4, 12.8); lettersDown(g, 'THEATER', 1.2, 17.9, 1.7, 1.25, '#fff2cf', { spacing: 0 }); return; }
  fill(g, '#17614a', 0, 6, 2.4, 12.8);
  g.strokeStyle = '#e8d9a8'; g.lineWidth = 0.09; g.strokeRect(0.14, 6.14, 2.12, 12.52);
  lettersDown(g, 'THEATER', 1.2, 17.85, 1.69, 1.2, '#f6f0dc', { spacing: 0 });
}
function marqueePaint(g, emit) { // 60 m fascia, y 4.25 .. 5.05
  if (emit) { fill(g, '#3a1416', 0, 4.25, 60, 0.8); label(g, 'THEATER', 30, 4.65, 0.52, '#ffe9b8', { spacing: 0.36 }); return; }
  fill(g, '#7d1f24', 0, 4.25, 60, 0.8); fill(g, C.gold, 0, 4.25, 60, 0.06); fill(g, C.gold, 0, 4.99, 60, 0.06);
  g.fillStyle = '#ffe6b0'; for (let x = 1.1; x < 60; x += 1.5) { g.beginPath(); g.arc(x + 0.25, 4.39, 0.055, 0, Math.PI * 2); g.fill(); }
  label(g, 'THEATER', 30, 4.68, 0.5, '#f6ecd2', { spacing: 0.36 });
}
function theatre(B, b, ctx) {
  const { x0, x1, z0, z1, E, CROWN, prow, PE } = TH, L = x1 - x0, D = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  // the house: a tall glass block, cream steel frame, roof slab and a glass hip crown
  B.box(x0, S, z0, x1, E, z1, '#41627a', { surface: 'paving' });
  for (const [px, pz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) B.box(px - 0.42, S, pz - 0.42, px + 0.42, E + 0.1, pz + 0.42, C.cream);
  B.box(x0 - 0.55, E - 0.3, z0 - 0.55, x1 + 0.55, E + 0.7, z1 + 0.55, C.cream);
  B.box(x0 - 0.3, E - 0.75, z0 - 0.3, x1 + 0.3, E - 0.3, z1 + 0.3, C.navy);
  const bx0 = x0 + 3, bx1 = x1 - 3, bz0 = z0 + 4.2, bz1 = z1 - 4.2, yb = E + 0.7, yh = yb + CROWN, rx0 = x0 + 13, rx1 = x1 - 11, GL = '#6d97ab', GS = '#86abbb';
  const sN = (() => { const v = new THREE.Vector3(0, bz1 - cz, CROWN).normalize(); return [0, v.y, v.z]; })();
  const sW = (() => { const v = new THREE.Vector3(bx0 - rx0, 0, CROWN).normalize(); return [v.x, v.y, v.z]; })();
  const sE = (() => { const v = new THREE.Vector3(rx1 - bx1, 0, CROWN).normalize(); return [v.x, v.y, v.z]; })();
  B.face([bx1, yb, bz1], [bx0, yb, bz1], [rx0, yh, cz], [rx1, yh, cz], sN, GL);
  B.face([bx0, yb, bz0], [bx1, yb, bz0], [rx1, yh, cz], [rx0, yh, cz], [0, sN[1], -sN[2]], GL);
  B.face([bx0, yb, bz1], [bx0, yb, bz0], [rx0, yh, cz], [rx0, yh, cz], sW, GS);
  B.face([bx1, yb, bz0], [bx1, yb, bz1], [rx1, yh, cz], [rx1, yh, cz], sE, GS);
  B.beam(rx0 - 0.3, yh + 0.12, cz, rx1 + 0.3, yh + 0.12, cz, 0.34, C.steel, { cast: false });
  for (let k = 1; k < 6; k++) { const x = bx0 + ((k + 0.3) * (bx1 - bx0)) / 6.6; B.beam(x, yb + 0.08, bz1, rx0 + ((x - bx0) / (bx1 - bx0)) * (rx1 - rx0), yh + 0.08, cz, 0.2, '#dde3e8', { cast: false }); }
  // the glass prow to the west
  B.extrude({ outer: prow, holes: [] }, S, PE, '#5e8799', '#4a7186');
  B.box(1663.2, PE, -628.2, 1673.2, PE + 0.5, z1 + 0.4, C.cream);
  B.box(1661.4, PE + 0.2, -617.6, 1665.2, PE + 1.1, -615.0, C.navy);
  // painted curtain walls
  const dress = dressOf('theatre-dress', 2048, 1024, [['south', L, E, 0, 16], ['west', D, E, 0, 16], ['prow', 11.7, PE, 0, 14], ['blade', 2.4, 12.8, 6.0, 22], ['marq', 60, 0.8, 4.25, 24]],
    { south: theatreSouth, west: theatreWest, prow: theatreProw, blade: bladePaint, marq: marqueePaint }, '#dfe3e7');
  const Fs = south(x0, x1, z1, z1 - 5), Ws = wall(B, Fs, dress);
  Ws.skin('south', uvFrom(0, 0), rectPts(L / 2, L, 0, E), [], -0.3, 0.07, '#dfe3e7');
  const Fw = west(x0, z0, z1, x0 + 5), Ww2 = wall(B, Fw, dress);
  Ww2.skin('west', uvFrom(0, 0), rectPts(D / 2, D, 0, E), [], -0.3, 0.07, '#dfe3e7');
  const pA = prow[0], pB = prow[1], Fp = wallOn(pA, pB, [1670, -618]), Wp = wall(B, Fp, dress);
  Wp.skin('prow', uvFrom(0, 0, 11.7 / Fp.len), rectPts(Fp.len / 2, Fp.len, 0, PE), [], -0.3, 0.08, '#dfe3e7');
  const pC = prow[3], Fp2 = wallOn(pC, pA, [1669, -613]), L2 = Math.hypot(pA[0] - pC[0], pA[1] - pC[1]), Wp2 = wall(B, Fp2, dress);
  Wp2.skin('prow', uvFrom(0, 0, 11.7 / L2), rectPts(L2 / 2, L2, 0, PE), [], -0.3, 0.08, '#dfe3e7');
  // the blade sign: a green box standing out of the corner, gold cap, letters on both faces
  const bl0 = 1671.4, bl1 = 1673.8, bz = z1 + 0.3, bd = 0.8;
  B.box(bl0, 6.0, bz, bl1, 18.8, bz + bd, '#17614a');
  B.box(bl0 - 0.12, 18.8, bz - 0.1, bl1 + 0.12, 19.15, bz + bd + 0.1, C.gold);
  B.box(bl0 - 0.1, 5.7, bz - 0.08, bl1 + 0.1, 6.0, bz + bd + 0.08, C.gold);
  for (const y of [7.4, 12.4, 17.4]) B.box(bl1 - 0.3, y, bz + 0.2, bl1 + 0.45, y + 0.3, bz + 0.6, C.ink, { cast: false });
  const Fb1 = south(bl0, bl1, bz + bd, bz), Wb1 = wall(B, Fb1, dress);
  Wb1.skin('blade', uvFrom(0, 0), rectPts(1.2, 2.4, 6.0, 18.8), [], 0.02, 0.05, '#17614a');
  const Fb2 = north(bl0, bl1, bz, bz + 1), Wb2 = wall(B, Fb2, dress);
  Wb2.skin('blade', uvFrom(0, 0), rectPts(1.2, 2.4, 6.0, 18.8), [], 0.02, 0.05, '#17614a');
  // the marquee over the doors, with its bulbs
  const mq0 = 1677, mq1 = 1737, mz = z1 + 2.9;
  B.box(mq0, 4.25, z1, mq1, 5.05, mz, C.cream);
  B.box(mq0 - 0.1, 5.05, z1, mq1 + 0.1, 5.17, mz + 0.1, C.navy);
  B.box(mq0 - 0.1, 4.2, mz - 0.12, mq1 + 0.1, 4.25, mz + 0.02, C.gold, { cast: false });
  const Fm = south(mq0, mq1, mz, mz - 1), Wm = wall(B, Fm, dress);
  Wm.skin('marq', uvFrom(0, 0), rectPts(30, 60, 4.25, 5.05), [], -0.12, 0.04, '#7d1f24');
  for (let x = mq0 + 1.2; x < mq1 - 0.6; x += 2.0) B.box(x - 0.16, 4.19, z1 + 0.7, x + 0.16, 4.25, z1 + 1.0, '#ffe3a6', { cast: false, lit: '#ffdf9e' });
  for (const x of [mq0 + 0.5, mq1 - 0.5]) B.beam(x, 5.05, mz - 0.3, x, 6.6, z1 + 0.2, 0.07, C.ink, { cast: false });
  ctx.overheads?.push({ minX: mq0, maxX: mq1, minY: 4.2, maxY: 5.2, minZ: z1, maxZ: mz });
  ctx.world?.addPolygon?.(rectRing(x0, z0, x1, z1), 'tall'); ctx.world?.addPolygon?.(prow, 'tall'); // the glass theatre and its west prow as built
  ctx.dynamic.push(dress.build());
  return { top: yh + 0.3, solid: E, boxes: [{ ring: rect(bx0, bz0, bx1, bz1), top: yh + 0.3 }] };
}

// ===========================================================================================================================
// 9. Loading dock (741288423): a long low service building along Grand Avenue, its tall doors and piers painted north.
// ===========================================================================================================================
const LD = { ID: 741288423, x0: 1648.4, x1: 1740.5, z0: -707.8, z1: -676.1, E: 9.2 }; // (set 4 m back from E Grand Ave)
function dockPaint(g, emit) { // 88 x 9.2
  const W = 88, H = LD.E;
  if (!emit) {
    fill(g, '#ddd6c6', -1, 0, W + 2, H + 1); fill(g, C.base, -1, 0, W + 2, 1.1); fill(g, C.shade, -1, 0, W + 2, 0.32);
    fill(g, C.shade, -1, 7.3, W + 2, 0.16); fill(g, C.cream, -1, 7.46, W + 2, 1.3); fill(g, C.light, -1, 8.7, W + 2, 0.14);
    for (let k = 0; k < 11; k++) fill(g, C.shade, 1 + k * 2.0, 7.9, 0.8, 0.42);
  }
  for (let i = 0; i < 9; i++) {
    const x = 4.9 + i * 9.78, big = i % 3 === 1;
    if (big) { // a tall loading door with its striped hood
      if (!emit) { fill(g, '#c9c2b2', x - 3.0, 0.1, 6.0, 5.4); fill(g, '#59616b', x - 2.5, 0.1, 5.0, 5.1); g.strokeStyle = '#8b949c'; g.lineWidth = 0.08; for (let y = 0.7; y < 5.2; y += 0.55) { g.beginPath(); g.moveTo(x - 2.5, y); g.lineTo(x + 2.5, y); g.stroke(); } fill(g, C.teal, x - 3.1, 5.5, 6.2, 0.3); }
      if (emit) glow(g, x - 2.2, 5.55, 4.4, 0.16, 0.8);
    } else {
      sash(g, emit, x - 2.6, 2.0, 5.2, 2.4, { frame: '#3a4048', f: 0.45, cols: 4, rows: 1 });
      archWindow(g, emit, x, 2.8, 0.08, 2.0, { frame: '#3a4048', f: 0.4, bar: 0.08, sill: false });
    }
  }
  if (!emit) for (let x = 0; x <= W; x += 9.78) fill(g, C.light, x - 0.3, 1.1, 0.6, 6.2);
}
function loadingDock(B, b, ctx) {
  const { x0, x1, z0, z1, E } = LD, L = x1 - x0, D = z1 - z0;
  B.box(x0, S, z0, x1, E, z1, '#ddd6c6');
  parapetRect(B, x0, z0, x1, z1, E, E + 0.7, 0.28, C.cream);
  // rooftop monitors and vents
  B.box(x0 + 8, E, z0 + 7, x0 + 34, E + 1.5, z0 + 11, '#cfc8b8'); B.box(x0 + 42, E, z0 + 7, x0 + 66, E + 1.5, z0 + 11, '#cfc8b8');
  for (const x of [x0 + 18, x0 + 54]) for (const z of [z0 + 22, z0 + 27]) { B.box(x - 0.6, E, z - 0.6, x + 0.6, E + 1.7, z + 0.6, '#b8b2a4'); B.box(x - 0.85, E + 1.7, z - 0.85, x + 0.85, E + 1.95, z + 0.85, '#9aa0a6', { cast: false }); }
  const dress = dressOf('dock-dress', 1024, 256, [['dock', 88, E, 0, 9]], { dock: dockPaint }, '#ddd6c6');
  const Fn = north(x0 + 2.5, x1 - 1.5, z0, z0 + 6), Wn = wall(B, Fn, dress), Ln = L - 4;
  Wn.skin('dock', uvFrom(0, 0, 88 / Ln), rectPts(Ln / 2, Ln, 0, E), [], -0.3, 0.06, '#ddd6c6');
  ctx.world?.addPolygon?.(rectRing(x0, z0, x1, z1), 'tall');
  clear(ctx, x0 - 1, z0 - 2.5, x1 + 1, z1 + 1);
  ctx.dynamic.push(dress.build());
  return { top: E + 1.5, solid: E };
}

// ===========================================================================================================================
// 10. Kiosks, the shore café, the little bar pavilion and the roof lantern of the terrace bar.
// ===========================================================================================================================
function signDress(name, text, bg, fg, w, h, y0, { lh = h * 0.62, spacing = 0.16, font } = {}) {
  return dressOf(name, 1024, 128, [['s', w, h, y0, 30]], {
    s(g, emit) { if (emit) { label(g, text, w / 2, y0 + h * 0.54, lh, '#ffe9b8', { spacing, font }); return; } fill(g, bg, 0, y0, w, h); label(g, text, w / 2, y0 + h * 0.54, lh, fg, { spacing, font }); },
  }, bg);
}
const K1 = { ID: 741288436, x0: 1502.7, x1: 1515.2, z0: -697.4, z1: -691.5 }; // coffee kiosk on the north walk
function kioskCook(B, b, ctx) {
  const { x0, x1, z0, z1 } = K1;
  B.box(x0, S, z0, x1, 1.0, z1, C.stone); B.box(x0 + 0.15, 1.0, z0 + 0.15, x1 - 0.15, 3.2, z1 - 0.15, C.cream);
  B.roof(rectRing(x0 - 0.4, z0 - 0.4, x1 + 0.4, z1 + 0.4), 3.2, 2.1, C.teal);
  B.beam(x0 + 1.5, 3.2, (z0 + z1) / 2, x0 + 1.5, 5.75, (z0 + z1) / 2, 0.12, C.copperD, { cast: false });
  B.box(x0 + 1.3, 2.15, z1 - 0.02, x1 - 0.5, 3.3, z1 + 0.14, C.navy);
  const sd = signDress('kiosk-sign', 'COFFEE', C.navy, C.cream, 9.0, 1.15, 0);
  const F = south(x0 + 1.3, x1 - 0.5, z1 + 0.14, z1), Wd = wall(B, F, sd);
  Wd.skin('s', uvFrom(0, 0, 9.0 / (x1 - x0 - 1.8)), rectPts((x1 - x0 - 1.8) / 2, x1 - x0 - 1.8, 2.15, 3.3), [], -0.08, 0.03, C.navy);
  B.box(x0 + 0.5, 1.1, z1 - 0.05, x1 - 0.5, 2.1, z1 + 0.08, '#39525f', { cast: false, lit: '#ffd38c' });
  B.box(x0 - 0.2, 2.85, z1, x1 + 0.2, 3.0, z1 + 1.15, C.teal); B.box(x0 - 0.2, 2.78, z1 + 1.02, x1 + 0.2, 3.03, z1 + 1.17, C.tealD, { cast: false });
  ctx.world?.addPolygon?.(rectRing(x0, z0, x1, z1), 'tall');
  clear(ctx, x0 - 1, z0 - 1, x1 + 1, z1 + 1.6);
  ctx.dynamic.push(sd.build());
  return { top: 5.8, solid: 3.2 };
}
const K2 = { ID: 753752418, x0: 1525.3, x1: 1543.7, z0: -704.4, z1: -700.4 }; // the trolley shelter
function kioskShelter(B, b, ctx) {
  const { x0, x1, z0, z1 } = K2;
  for (const x of [x0 + 0.4, (x0 + x1) / 2, x1 - 0.4]) for (const z of [z0 + 0.35, z1 - 0.35]) B.box(x - 0.08, S, z - 0.08, x + 0.08, 3.5, z + 0.08, C.steel);
  // a canopy of four shallow pitched strips
  for (let k = 0; k < 4; k++) { const za = z0 - 0.35 + k * 1.12; B.mbox(new THREE.Matrix4().makeRotationX((k < 2 ? -1 : 1) * 0.11).setPosition((x0 + x1) / 2, 3.62 + (k === 1 || k === 2 ? 0.07 : 0), za + 0.56), x1 - x0 + 0.8, 0.1, 1.22, k % 2 ? '#b7d3dc' : '#cfe2e8'); }
  B.box(x0, 3.5, (z0 + z1) / 2 - 0.12, x1, 3.74, (z0 + z1) / 2 + 0.12, C.steel);
  B.box(x0 + 0.2, 0.85, z0 + 0.1, x1 - 0.2, 3.1, z0 + 0.2, '#a4c4cf', { cast: false }); // back glass
  B.box(x0 + 0.4, 0.85, z0 + 0.14, x0 + 0.52, 3.1, z1 - 0.2, '#a4c4cf', { cast: false });
  for (const x of [x0 + 3.2, x1 - 3.2]) { B.box(x - 1.4, 0.62, z0 + 0.9, x + 1.4, 0.72, z0 + 1.35, C.wood); for (const s of [-1, 1]) B.box(x + s * 1.1 - 0.06, S, z0 + 1.0, x + s * 1.1 + 0.06, 0.62, z0 + 1.2, C.ink); }
  B.box(x1 - 1.5, 1.0, z0 + 0.25, x1 - 0.4, 2.9, z0 + 0.34, '#2f4f63', { cast: false, lit: '#ffd9a0' }); // the lit poster case
  const sd = signDress('shelter-sign', 'TROLLEY', C.navy, C.cream, 7, 0.55, 0);
  B.box(x0 + 5.2, 3.76, z1 - 0.12, x0 + 12.2, 4.34, z1 + 0.06, C.navy);
  const F = south(x0 + 5.2, x0 + 12.2, z1 + 0.06, z1), Wd = wall(B, F, sd);
  Wd.skin('s', uvFrom(0, 0), rectPts(3.5, 7, 0, 0.55), [], -0.06, 0.03, C.navy);
  ctx.world?.addPolygon?.(rectRing(x0, z0, x1, z1), 'tall');
  clear(ctx, x0 - 1, z0 - 1.5, x1 + 1, z1 + 1.2);
  ctx.dynamic.push(sd.build());
  return { top: 4.4, solid: 3.5 };
}
const K3 = { ID: 427537798, x0: 1429, x1: 1444.8, z0: -593, z1: -585.5 }; // the shore café on the South Dock (clear of Dock Street)
function kioskShore(B, b, ctx) {
  const { x0, x1, z0, z1 } = K3, cx = (x0 + x1) / 2;
  B.box(x0 - 0.6, 0.3, z0 - 0.3, x1 + 0.6, 0.95, z1 + 0.85, C.woodD, { surface: 'paving' }); // its low timber deck (carries the tables)
  B.box(x0, 0.95, z0, x1, 3.9, z1, C.cream); B.box(x0 - 0.1, 0.95, z0 - 0.1, x1 + 0.1, 1.6, z1 + 0.1, C.tealD);
  B.box(x0 - 0.45, 3.9, z0 - 0.45, x1 + 0.45, 4.16, z1 + 0.45, C.cream);
  B.roof(rectRing(x0 - 0.25, z0 - 0.25, x1 + 0.25, z1 - 0.25), 4.16, 1.55, C.teal);
  // the striped awning and the serving hatch
  for (let k = 0; k < 10; k++) { const a = x0 - 0.2 + k * ((x1 - x0 + 0.4) / 10); B.mbox(new THREE.Matrix4().makeRotationX(0.3).setPosition(a + (x1 - x0 + 0.4) / 20, 3.38, z1 + 0.7), (x1 - x0 + 0.4) / 10, 0.07, 1.4, k % 2 ? C.cream : C.teal); } // (short enough to stay inside the lake railing)
  B.box(x0 + 1.0, 1.85, z1 - 0.02, x1 - 1.0, 3.2, z1 + 0.1, '#39525f', { cast: false, lit: '#ffd38c' });
  B.box(x0 + 0.7, 1.7, z1, x1 - 0.7, 1.88, z1 + 0.42, C.wood);
  const sd = signDress('shore-sign', 'SHORE CAFE', C.tealD, C.cream, 11, 0.95, 0);
  B.box(x0 + 2.0, 3.3, z1 - 0.02, x1 - 2.0, 4.25, z1 + 0.12, C.tealD);
  const F = south(x0 + 2.0, x1 - 2.0, z1 + 0.12, z1), Wd = wall(B, F, sd);
  Wd.skin('s', uvFrom(0, 0, 11 / (x1 - x0 - 4)), rectPts((x1 - x0 - 4) / 2, x1 - x0 - 4, 3.3, 4.25), [], -0.07, 0.03, C.tealD);
  // a few tables on the deck
  for (const x of [x0 + 0.2, x1 - 0.2]) { B.box(x - 0.45, 0.95, z1 + 0.7, x + 0.45, 1.68, z1 + 0.78, C.light); B.beam(x, 0.95, z1 + 0.74, x, 1.58, z1 + 0.74, 0.08, C.ink, { cast: false }); }
  ctx.world?.addPolygon?.(rectRing(x0, z0, x1, z1), 'tall');
  ctx.dynamic.push(sd.build());
  return { top: 5.8, solid: 4.16 };
}
const K4 = { ID: 741288427, x0: 2115.2, x1: 2121.3, z0: -657.5, z1: -647.6 }; // the little glass bar beside the terrace
function kioskBar(B, b, ctx) {
  const { x0, x1, z0, z1 } = K4;
  B.box(x0, S, z0, x1, 4.2, z1, '#5b8592');
  for (const [px, pz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [(x0 + x1) / 2, z0], [(x0 + x1) / 2, z1]]) B.box(px - 0.14, S, pz - 0.14, px + 0.14, 4.2, pz + 0.14, C.cream);
  B.box(x0 - 0.55, 4.2, z0 - 0.5, x1 + 0.55, 4.62, z1 + 0.5, C.cream); B.box(x0 - 0.5, 4.62, z0 - 0.45, x1 + 0.5, 4.74, z1 + 0.45, C.navy, { cast: false });
  B.box(x0 - 0.12, 1.0, z0 + 2.3, x0 + 1.4, 3.05, z1 - 2.3, '#2d4a5c', { cast: false, lit: '#ffd38c' }); // the open front, lit inside
  B.box(x0 - 0.25, 2.95, z0 - 0.3, x1 + 0.25, 3.12, z1 + 0.3, C.wood);
  const sd = signDress('bar-sign', 'BAR', C.navy, C.cream, 5.0, 0.8, 0);
  B.box(x0 - 0.16, 3.2, z0 + 2.0, x0 - 0.02, 4.0, z1 - 2.0, C.navy);
  const F = west(x0 - 0.16, z0 + 2.0, z1 - 2.0, x0 + 1), Wd = wall(B, F, sd);
  Wd.skin('s', uvFrom(0, 0, 5 / (z1 - z0 - 4)), rectPts((z1 - z0 - 4) / 2, z1 - z0 - 4, 3.2, 4.0), [], -0.07, 0.03, C.navy);
  ctx.world?.addPolygon?.(rectRing(x0, z0, x1, z1), 'tall');
  clear(ctx, x0 - 1, z0 - 1, x1 + 1, z1 + 1);
  ctx.dynamic.push(sd.build());
  return { top: 4.74, solid: 4.2 };
}
function barLantern(B, b, ctx) { // 211064223: rebuilt as the lantern on the terrace bar's roof (the pavilion is lakeview's)
  const top = cupola(B, 2173.15, -653.85, 15.3, { r: 2.1, drum: 2.5, cap: 2.9, color: C.cream, roof: C.copper });
  return { top, solid: 15.2 };
}
// ===========================================================================================================================
// 11. Boathouse (1417040524): a timber and cream hut on piles in the marina, west of the north shore.
// ===========================================================================================================================
const BH = { ID: 1417040524, x0: 1647.8, x1: 1663, z0: -743.1, z1: -731.4 };
function boathouse(B, b, ctx) {
  const { x0, x1, z0, z1 } = BH;
  for (const x of [x0 - 0.9, x0 + 3.5, x1 - 3.5, x1 + 0.9]) for (const z of [z0 - 0.4, (z0 + z1) / 2, z1 + 0.4]) B.box(x - 0.22, -7.5, z - 0.22, x + 0.22, -4.4, z + 0.22, C.woodD);
  B.box(x0 - 1.6, -4.62, z0 - 1.0, x1 + 1.6, -4.36, z1 + 1.0, C.wood);
  B.box(x0 - 1.6, -4.72, z0 - 1.0, x1 + 1.6, -4.6, z1 + 1.0, C.woodD, { cast: false });
  B.box(x0 + 0.6, -4.36, z0 + 0.8, x1 - 0.6, 1.35, z1 - 0.6, C.cream);
  B.box(x0 + 0.55, -4.36, z0 + 0.75, x1 - 0.55, -2.5, z1 - 0.55, C.tealD);
  B.box(x0 + 0.45, -2.5, z0 + 0.7, x1 - 0.45, -2.36, z1 - 0.7, C.cream, { cast: false });
  for (const x of [x0 + 3, x0 + 7, x1 - 3]) B.box(x - 0.6, -1.9, z1 - 0.62, x + 0.6, 0.2, z1 - 0.5, '#3d5a66', { cast: false, lit: '#ffd38c' });
  B.roof(rectRing(x0 - 0.25, z0 + 0.15, x1 + 0.25, z1 - 0.1), 1.35, 1.85, C.copper);
  B.box(1649.2, 1.35, -741.8, 1653.6, 4.5, -737.6, C.cream);
  for (let k = 0; k < 3; k++) B.box(1649.75 + k * 1.3, 2.8, -741.9, 1650.45 + k * 1.3, 3.9, -741.75, '#39525f', { cast: false, lit: '#ffe0a4' });
  B.roof(rectRing(1648.95, -742.05, 1653.85, -737.35), 4.5, 1.8, C.copper);
  B.beam(1651.4, 6.2, -739.7, 1651.4, 8.2, -739.7, 0.09, C.steel, { cast: false });
  B.box(1651.1, 8.0, -740.0, 1651.7, 8.4, -739.4, C.gold, { cast: false });
  const sd = signDress('boat-sign', 'BOATS', C.navy, C.cream, 6, 0.8, 0);
  B.box(x0 + 4.2, 0.3, z1 - 0.66, x1 - 4.2, 1.15, z1 - 0.5, C.navy);
  const F = south(x0 + 4.2, x1 - 4.2, z1 - 0.5, z1 - 1), Wd = wall(B, F, sd);
  Wd.skin('s', uvFrom(0, 0, 6 / (x1 - x0 - 8.4)), rectPts((x1 - x0 - 8.4) / 2, x1 - x0 - 8.4, 0.3, 1.1), [], -0.07, 0.03, C.navy);
  clear(ctx, x0 - 2, z0 - 2, x1 + 2, z1 + 2);
  ctx.dynamic.push(sd.build());
  return { top: 8.4, solid: 1.4 };
}

export const NAVY_PIER_WEST = new Map([
  [HH.ID, { id: HH.ID, wall: C.brick, fam: 'brick', H: 34.5, noShops: true, build: headhouse }],
  [CG.ID, { id: CG.ID, wall: C.cream, fam: 'stone', H: 21.3, noShops: true, build: crystalGardens }],
  [SS.ID, { id: SS.ID, wall: '#d7d1bf', fam: 'stone', H: 17.6, noShops: true, build: skylineStage }],
  [RG.ID, { id: RG.ID, wall: C.cream, fam: 'stone', H: 9.5, noShops: true, build: retailGrill }],
  [AC.ID, { id: AC.ID, wall: C.cream, fam: 'stone', H: 10.75, noShops: true, build: arcade }],
  [AX.ID, { id: AX.ID, wall: C.brick, fam: 'brick', H: 9.9, noShops: true, build: annex }],
  [GA.ID, { id: GA.ID, wall: '#d9d3c6', fam: 'stone', H: 19.6, noShops: true, build: garage }],
  [TH.ID, { id: TH.ID, wall: '#41627a', fam: 'tower', H: 29.0, noShops: true, build: theatre }],
  [LD.ID, { id: LD.ID, wall: '#ddd6c6', fam: 'stone', H: 10.7, noShops: true, build: loadingDock }],
  [K1.ID, { id: K1.ID, wall: C.cream, fam: 'stone', H: 5.8, noShops: true, build: kioskCook }],
  [K2.ID, { id: K2.ID, wall: C.steel, fam: 'stone', H: 4.4, noShops: true, build: kioskShelter }],
  [K3.ID, { id: K3.ID, wall: C.cream, fam: 'stone', H: 5.8, noShops: true, build: kioskShore }],
  [K4.ID, { id: K4.ID, wall: '#5b8592', fam: 'tower', H: 4.8, noShops: true, build: kioskBar }],
  [211064223, { id: 211064223, wall: C.cream, fam: 'stone', H: 22.6, noShops: true, noCollider: true, build: barLantern }],
  [BH.ID, { id: BH.ID, wall: C.cream, fam: 'stone', H: 8.4, noShops: true, build: boathouse }],
]);