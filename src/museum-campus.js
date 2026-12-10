// museum-campus.js — the Museum Campus, moved up to just south of Balbo Dr (scripts/fetch-chicago.js makes
// the land out of the south end of Monroe Harbor; each museum keeps its real east–west position):
//   • the Field Museum: long white-marble Greek-revival hall, Ionic porticoes north and south up grand steps,
//     the skylit central hall rising above the wings
//   • the Shedd Aquarium: Greek-cross plan round an octagonal hall under a stepped pyramidal roof and lantern,
//     a Doric portico facing west, and the curved glass Oceanarium on the lake side
//   • the Adler Planetarium: twelve-sided rosy-granite drum with corner piers under a dark copper dome, the
//     glass Sky Pavilion wrapped round its lake side
//   • Northerly Island: lakefront path loop, a sandy beach on the open-lake side, and the summer amphitheater
//     (white tent-peak roof over the stage, a fan of seating and a lawn)
// All static geometry through the shared builder — no lights, no new materials, a handful of colour buckets.
import * as THREE from 'three';
import { GEO, place } from './builder.js';
import { PALETTE } from './materials.js';

const MARBLE = '#f1ece2', MARBLE_SH = '#ddd6ca', MARBLE_DK = '#c9c1b4', ROOF = '#b9b3c4', SKY = '#c7dbe8', GLASS = '#9fc8dc';
const GRANITE = '#c79c9a', GRANITE_DK = '#a77e80', COPPER = '#5f8f84', STEP = '#e3ddd2';

// local shapes: triangular prism (pediments: apex up at y 1, base at y −0.5, half-base 0.866 in x, 1 deep in z),
// 12-sided drum, frustum roofs
const TRI = new THREE.CylinderGeometry(1, 1, 1, 3).rotateX(-Math.PI / 2);
const CYL12 = new THREE.CylinderGeometry(1, 1, 1, 12);
const FRUSTUM8 = new THREE.CylinderGeometry(0.42, 1, 1, 8);
const COL = GEO.cyl8;

/** A row of columns between (x0, z0) and (x1, z1) (n of them), standing y0 → y1. */
function colonnade(B, x0, z0, x1, z1, n, y0, y1, r, color) {
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1), x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
    B.geometry(COL, place(x, (y0 + y1) / 2, z, r, y1 - y0, r), MARBLE);
    B.box(x - r * 1.35, y1 - 0.5, z - r * 1.35, x + r * 1.35, y1, z + r * 1.35, MARBLE_SH, { cast: false }); // capital
  }
}

/** A pediment: base width w at height yb, rising h, d deep, centred on (x, z) (rotY π/2 for an east/west front). */
function pediment(B, x, yb, z, w, h, d, rotY, color) {
  B.geometry(TRI, place(x, yb + h / 3, z, w / 1.732, h / 1.5, d, rotY), color);
}

/** Grand steps: `n` treads down from y0 to ground, facing (nx, nz) from the line centred at (x, z) of width w. */
function steps(B, x, z, nx, nz, w, y0, n, tread) {
  const rot = Math.atan2(nx, nz);
  for (let k = 0; k < n; k++) {
    const h = y0 * (1 - k / n), d = tread * (k + 0.5);
    B.obox(x + nx * d, h / 2, z + nz * d, w, h, tread * 1.02, rot, STEP, { cast: false });
  }
}

/** A portico: columns, entablature and a pediment, on the facade line z = zf facing nz (±1), centred on x. */
function portico(B, x, zf, nz, w, depth, y0, colH, nCols) {
  const zc = zf + nz * depth;
  colonnade(B, x - w / 2 + 1.5, zc - nz * 1.2, x + w / 2 - 1.5, zc - nz * 1.2, nCols, y0, y0 + colH, 0.85, MARBLE);
  const yE = y0 + colH;
  B.box(x - w / 2, yE, Math.min(zf, zc) - 0.4, x + w / 2, yE + 2.4, Math.max(zf, zc) + 0.4, MARBLE); // entablature
  B.box(x - w / 2 - 0.4, yE + 2.4, Math.min(zf, zc) - 0.8, x + w / 2 + 0.4, yE + 2.9, Math.max(zf, zc) + 0.8, MARBLE_SH, { cast: false }); // cornice
  pediment(B, x, yE + 2.9, (zf + zc) / 2, w + 0.6, 4.8, Math.abs(zc - zf) + 1.2, 0, MARBLE);
  B.box(x - w / 2, y0 - 0.2, Math.min(zf, zc), x + w / 2, y0, Math.max(zf, zc), MARBLE_SH, { cast: false }); // portico floor
}

/** Pilaster strips along a long facade z = zf from x0 to x1 (every `gap` m), y0 → y1, standing out by `out`. */
function pilasters(B, x0, x1, zf, nz, y0, y1, gap, color) {
  for (let x = x0 + gap / 2; x < x1; x += gap) B.box(x - 0.7, y0, Math.min(zf, zf + nz * 0.6), x + 0.7, y1, Math.max(zf, zf + nz * 0.6), color, { cast: false });
}

/** Northerly Island's pavilion stage (park-events.js puts the summer band on it): deck front edge faces +x. */
export const pavilionStage = (lm) => ({ x: 1532, z: lm.z - 70, deck: 1.6 });

/** An axis-aligned rectangle as a ring [[x, z]…]. */
const rect = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

export const CAMPUS_BUILDERS = {
  // The Field Museum (x 656–896, z 1430–1567): north front up the steps toward Balbo.
  field({ B, world, occluders, keepClear }, lm) {
    const cx = lm.x, cz = lm.z, HW = 120, HD = 68.5, x0 = cx - HW, x1 = cx + HW, z0 = cz - HD, z1 = cz + HD;
    const POD = 3.2, H = 19, MID = 24;
    B.box(x0 - 2, 0, z0 - 2, x1 + 2, POD, z1 + 2, MARBLE_DK); // the podium
    // wings and the central pavilion; the long galleries between sit a touch lower and further back
    for (const [a, b, h, inset] of [[x0, x0 + 58, H, 0], [x1 - 58, x1, H, 0], [x0 + 58, cx - 46, H - 2, 5], [cx + 46, x1 - 58, H - 2, 5], [cx - 46, cx + 46, MID, 0]]) {
      B.box(a, POD, z0 + inset, b, POD + h, z1 - inset, MARBLE);
      B.box(a - 0.6, POD + h - 1.2, z0 + inset - 0.6, b + 0.6, POD + h, z1 - inset + 0.6, MARBLE_SH, { cast: false }); // cornice
      B.box(a + 1, POD + h, z0 + inset + 1, b - 1, POD + h + 0.8, z1 - inset - 1, ROOF, { cast: false }); // roof
      for (const [zf, nz] of [[z0 + inset, -1], [z1 - inset, 1]]) pilasters(B, a, b, zf, nz, POD + 1.5, POD + h - 1.5, 7, MARBLE_SH);
    }
    // the skylit central hall (Stanley Field Hall) above the pavilion, and its attic
    B.box(cx - 34, POD + MID, z0 + 22, cx + 34, POD + MID + 5, z1 - 22, MARBLE_SH);
    B.box(cx - 30, POD + MID + 5, z0 + 26, cx + 30, POD + MID + 6.5, z1 - 26, SKY, { cast: false });
    // porticoes north (the front) and south, up grand steps
    for (const [zf, nz] of [[z0, -1], [z1, 1]]) {
      portico(B, cx, zf, nz, 62, 8, POD, 15, 8);
      steps(B, cx, zf + nz * 8, 0, nz, 70, POD, 6, 2.2);
    }
    // the corner pavilions' recessed porches (dark doorways) on the end walls
    B.box(x0 - 0.3, POD, cz - 9, x0, POD + 9, cz + 9, '#5a5468', { cast: false });
    B.box(x1, POD, cz - 9, x1 + 0.3, POD + 9, cz + 9, '#5a5468', { cast: false });
    world.addBox(x0 - 2, z0 - 2, x1 + 2, z1 + 2);
    world.addBox(cx - 35, z0 - 22, cx + 35, z0); // the steps up the front
    world.addBox(cx - 35, z1, cx + 35, z1 + 22);
    occluders.push({ minX: x0 - 2, maxX: x1 + 2, minY: 0, maxY: POD + MID + 6.5, minZ: z0 - 10, maxZ: z1 + 10 });
    keepClear.push({ x0: x0 - 8, x1: x1 + 8, z0: z0 - 28, z1: z1 + 28 });
    lm.footprint = [rect(x0, z0, x1, z1)]; // (its walls, for a 5-alarm fire: fire.js)
    lm.footH = POD + H;
  },

  // The Shedd Aquarium (x 962–1123, z 1430–1570): Greek cross round the octagon, portico west, Oceanarium east.
  shedd({ B, world, occluders, keepClear }, lm) {
    const cz = lm.z, ox = 1012, oz = cz, POD = 2.2, H = 15;
    B.box(962 - 2, 0, 1450, 1080, POD, 1550, MARBLE_DK);
    // the four arms
    for (const [a0, a1, b0, b1] of [[962, 1062, oz - 15, oz + 15], [ox - 15, ox + 15, 1450, 1550]]) {
      B.box(a0, POD, b0, a1, POD + H, b1, MARBLE);
      B.box(a0 - 0.6, POD + H - 1, b0 - 0.6, a1 + 0.6, POD + H, b1 + 0.6, MARBLE_SH, { cast: false });
      B.box(a0 + 1, POD + H, b0 + 1, a1 - 1, POD + H + 0.7, b1 - 1, ROOF, { cast: false });
    }
    // the corner pavilions filling the cross's crooks (lower)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box(Math.min(ox + sx * 15, ox + sx * 40), POD, Math.min(oz + sz * 15, oz + sz * 40), Math.max(ox + sx * 15, ox + sx * 40), POD + H - 4, Math.max(oz + sz * 15, oz + sz * 40), MARBLE_SH);
    // the octagonal central hall, its stepped pyramidal roof and the lantern
    B.geometry(GEO.cyl8, place(ox, POD + H + 3, oz, 21, 6, 21, Math.PI / 8), MARBLE);
    B.geometry(FRUSTUM8, place(ox, POD + H + 6 + 4, oz, 20, 8, 20, Math.PI / 8), '#cfc8bd');
    B.geometry(GEO.cyl8, place(ox, POD + H + 14 + 1.8, oz, 6.5, 3.6, 6.5, Math.PI / 8), MARBLE);
    B.geometry(FRUSTUM8, place(ox, POD + H + 17.6 + 1.6, oz, 6.8, 3.2, 6.8, Math.PI / 8), '#cfc8bd');
    // the Doric portico facing west (toward the Field Museum) and its steps
    colonnade(B, 955, oz - 12, 955, oz + 12, 6, POD, POD + 11, 0.95, MARBLE);
    B.box(951, POD + 11, oz - 15, 962, POD + 13.4, oz + 15, MARBLE);
    pediment(B, 956.5, POD + 13.4, oz, 30.5, 4.4, 12, Math.PI / 2, MARBLE);
    steps(B, 951, oz, -1, 0, 32, POD, 5, 2);
    // the Oceanarium: a curved glass wall on the lake side under a flat white roof
    const arc = [];
    for (let k = 0; k <= 14; k++) { const a = -Math.PI / 2 + (k / 14) * Math.PI; arc.push(1062 + Math.cos(a) * 58, oz + Math.sin(a) * 50); }
    B.sweep(arc, false, 0, 30, POD, POD + 12, GLASS, { cast: false }); // (the arc runs anticlockwise: +l is inward)
    for (let k = 0; k <= 14; k += 2) { const a = -Math.PI / 2 + (k / 14) * Math.PI; B.box(1062 + Math.cos(a) * 58 - 0.5, POD, oz + Math.sin(a) * 50 - 0.5, 1062 + Math.cos(a) * 58 + 0.5, POD + 12, oz + Math.sin(a) * 50 + 0.5, '#f4f4f6', { cast: false }); }
    B.sweep(arc, false, -1, 31, POD + 12, POD + 13.2, '#f4f4f6');
    B.box(1040, 0, oz - 52, 1064, POD + 12, oz + 52, MARBLE_SH); // where the glass meets the old building
    world.addBox(949, oz - 16, 1062, oz + 16);
    world.addBox(ox - 41, 1449, ox + 41, 1551);
    world.addCircle(1072, oz, 48);
    occluders.push({ minX: 950, maxX: 1121, minY: 0, maxY: POD + H + 21, minZ: 1448, maxZ: 1552 });
    keepClear.push({ x0: 940, x1: 1126, z0: 1440, z1: 1560 });
    // its walls, for a 5-alarm fire (fire.js): the cross with its filled crooks, the west arm, the north and
    // south arms, and the Oceanarium's glass half-round on the lake side
    const ocean = [];
    for (let k = 0; k <= 14; k++) { const a = Math.PI / 2 - (k / 14) * Math.PI; ocean.push([1062 + Math.cos(a) * 58, oz + Math.sin(a) * 50]); }
    lm.footprint = [rect(ox - 40, oz - 40, 1062, oz + 40), rect(962, oz - 15, ox - 40, oz + 15), rect(ox - 15, 1450, ox + 15, oz - 40), rect(ox - 15, oz + 40, ox + 15, 1550), ocean];
    lm.footH = POD + H;
  },

  // The Adler Planetarium (x 1591–1666, z 1430–1534): twelve-sided drum, copper dome, glass Sky Pavilion.
  adler({ B, world, occluders, keepClear }, lm) {
    const cx = 1612, cz = lm.z, R = 24, H = 13;
    B.geometry(CYL12, place(cx, 0.8, cz, R + 4, 1.6, R + 4, Math.PI / 12), STEP); // the terrace
    B.geometry(CYL12, place(cx, 1.6 + H / 2, cz, R, H, R, Math.PI / 12), GRANITE);
    for (let k = 0; k < 12; k++) { // corner piers, standing proud, a touch taller
      const a = (k / 12) * Math.PI * 2, x = cx + Math.cos(a) * R, z = cz + Math.sin(a) * R;
      B.obox(x, 1.6 + (H + 1.4) / 2, z, 2.2, H + 1.4, 2.2, -a, GRANITE_DK);
    }
    B.geometry(CYL12, place(cx, 1.6 + H + 0.6, cz, R + 0.6, 1.2, R + 0.6, Math.PI / 12), GRANITE_DK); // the cornice
    B.geometry(CYL12, place(cx, 1.6 + H + 1.2 + 1.6, cz, 15.5, 3.2, 15.5, Math.PI / 12), GRANITE); // the drum
    B.geometry(GEO.dome, place(cx, 1.6 + H + 4.4, cz, 14.5, 11, 14.5), COPPER);
    B.geometry(GEO.cyl8, place(cx, 1.6 + H + 15.6, cz, 1.4, 1.2, 1.4), COPPER);
    // the Sky Pavilion: a low glass crescent round the lake (east) side, a white rim on top
    const arc = [];
    for (let k = 0; k <= 16; k++) { const a = -Math.PI * 0.55 + (k / 16) * Math.PI * 1.1; arc.push(cx + Math.cos(a) * 46, cz + Math.sin(a) * 46); }
    B.sweep(arc, false, 0, 18, 0, 9, GLASS, { cast: false });
    B.sweep(arc, false, -0.6, 19, 9, 10, '#f4f4f6');
    // the entrance steps, west toward the causeway
    steps(B, cx - R - 4, cz, -1, 0, 18, 1.6, 3, 1.6);
    world.addCircle(cx, cz, R + 4);
    world.addCircle(cx + 18, cz, 30);
    occluders.push({ minX: cx - R - 4, maxX: cx + 47, minY: 0, maxY: 1.6 + H + 16, minZ: cz - 47, maxZ: cz + 47 });
    keepClear.push({ x: cx + 10, z: cz, r: 58 });
    lm.footprint = [Array.from({ length: 12 }, (_, k) => [cx + Math.cos((k / 12) * Math.PI * 2) * R, cz + Math.sin((k / 12) * Math.PI * 2) * R])]; // the drum, for a 5-alarm fire (fire.js)
    lm.footH = 1.6 + H;
  },

  // Northerly Island: the lakefront path loop, the beach and the summer amphitheater.
  northerly({ B, world, occluders, keepClear, map }, lm) {
    const isle = (map.parkAreas ?? []).find((p) => p.name === 'Northerly Island');
    if (isle) {
      // the path: the shoreline pulled in ~12 m toward the island's middle
      const ring = isle.outer, n = ring.length;
      let mx = 0, mz = 0;
      for (const [x, z] of ring) { mx += x; mz += z; }
      mx /= n; mz /= n;
      const path = [];
      for (const [x, z] of ring) { const d = Math.hypot(x - mx, z - mz) || 1, k = Math.max(0, d - 13) / d; path.push(mx + (x - mx) * k, mz + (z - mz) * k); }
      B.sweep(path, true, -1.8, 1.8, 0.37, 0.37, PALETTE.path, { cast: false, sides: false }); // (just over the turf)
      // the beach along the open-lake (east) shore
      const beach = [];
      for (const [x, z] of ring) if (x > mx + 40) beach.push([x, z]);
      beach.sort((a, b) => a[1] - b[1]);
      if (beach.length > 2) {
        const pts = [];
        for (const [x, z] of beach) { const d = Math.hypot(x - mx, z - mz) || 1; pts.push(x - ((x - mx) / d) * 1, z - ((z - mz) / d) * 1); }
        B.sweep(pts, false, 0, 9, 0.365, 0.365, '#efdcb0', { cast: false, sides: false });
      }
    }
    // the amphitheater: stage on the west side facing east across a seating fan and a lawn
    const { x: sx, z: sz } = pavilionStage(lm);
    B.box(sx - 9, 0, sz - 16, sx + 7, 1.6, sz + 16, '#8f8aa0'); // the stage deck
    B.box(sx - 11, 0, sz - 18, sx - 8, 9, sz + 18, '#5d5870'); // the back wall
    for (const s of [-1, 1]) B.box(sx - 11, 0, sz + s * 18 - 1.5, sx + 8, 12, sz + s * 18 + 1.5, '#e9e6ef'); // the towers
    for (const [dz, h] of [[-11, 15], [0, 17], [11, 15]]) { // the white tent peaks over the stage
      B.geometry(GEO.cone6, place(sx - 1, 12 + (h - 12) / 2, sz + dz, 9.5, h - 12, 7.5), '#f6f5fa');
      B.geometry(GEO.cyl8, place(sx - 1, (h + 0.8) / 2, sz + dz, 0.25, h + 0.8, 0.25), '#d6d2e0');
    }
    for (let r = 0; r < 7; r++) { // the seating fan: concentric rising terraces
      const rad = 22 + r * 5, arc = [];
      for (let k = 0; k <= 10; k++) { const a = -Math.PI * 0.42 + (k / 10) * Math.PI * 0.84; arc.push(sx + Math.cos(a) * rad, sz + Math.sin(a) * rad); }
      B.sweep(arc, false, -2.4, 2.4, 0, 0.35 + r * 0.32, r % 2 ? '#c9c3d6' : '#bdb6cc');
    }
    world.addBox(sx - 11, sz - 19.5, sx + 8, sz + 19.5);
    occluders.push({ minX: sx - 11, maxX: sx + 8, minY: 0, maxY: 17, minZ: sz - 20, maxZ: sz + 20 });
    keepClear.push({ x: sx + 30, z: sz, r: 62 });
  },
};

// --- Grant Park South: softball diamonds and courts ----------------------------------------------------------
const FAN = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false, -Math.PI / 4, Math.PI / 2); // a quarter wedge round +z
const DIRT = '#c9a27a', BASE = '#f7f5ee', LINE = '#f4f3ee', FENCE = '#8b8899', COURT = '#6d9cc0', COURT_RIM = '#8fb47c', HARD = '#c98a5e';

/** A softball diamond: home plate at (x, z), the outfield toward heading `rot` (0 = +z). */
function diamond(B, world, keepClear, x, z, rot, y0) {
  const fx = Math.sin(rot), fz = Math.cos(rot), rx = fz, rz = -fx, at = (f, r) => [x + fx * f + rx * r, z + fz * f + rz * r];
  B.geometry(FAN, place(x, y0 + 0.02, z, 26, 0.04, 26, rot), DIRT, { cast: false }); // the skinned infield
  const [mx, mz] = at(9.5, 0);
  B.obox(mx, y0 + 0.05, mz, 11.5, 0.03, 11.5, rot + Math.PI / 4, PALETTE.grass, { cast: false }); // the infield grass
  B.geometry(GEO.cyl8, place(mx, y0 + 0.07, mz, 2.2, 0.06, 2.2), DIRT, { cast: false }); // the circle
  for (const [f, r] of [[0, 0], [9.6, 9.6], [19.2, 0], [9.6, -9.6]]) { const [bx, bz] = at(f, r); B.obox(bx, y0 + 0.08, bz, 0.6, 0.08, 0.6, rot + Math.PI / 4, BASE, { cast: false }); }
  for (const s of [-1, 1]) { // the foul lines out to the fence
    const [ax, az] = at(0, 0), [bx, bz] = at(42, s * 42);
    B.beam(ax, y0 + 0.05, az, bx, y0 + 0.05, bz, 0.14, LINE, { cast: false });
  }
  // the backstop: a few posts and a mesh band behind home
  for (let k = -2; k <= 2; k++) {
    const a = rot + Math.PI + k * 0.38, px = x + Math.sin(a) * 7, pz = z + Math.cos(a) * 7;
    B.box(px - 0.08, 0, pz - 0.08, px + 0.08, 4.6, pz + 0.08, FENCE);
    if (k < 2) {
      const a2 = a + 0.38, qx = x + Math.sin(a2) * 7, qz = z + Math.cos(a2) * 7;
      B.beam(px, 2.4, pz, qx, 2.4, qz, 0.06, FENCE, { cast: false });
      B.beam(px, 4.5, pz, qx, 4.5, qz, 0.06, FENCE, { cast: false });
      world.addCircle(px, pz, 0.3);
    }
  }
  for (const s of [-1, 1]) { // team benches
    const [bx, bz] = at(4, s * 12);
    B.obox(bx, 0.45, bz, 0.5, 0.9, 6, rot + s * Math.PI / 4, '#7a6a5c');
  }
  keepClear.push({ x: mx, z: mz, r: 30 });
}

/** A court (tennis or basketball), long axis along heading `rot`. */
function court(B, world, keepClear, x, z, rot, kind, y0) {
  const L = kind === 'tennis' ? 23.8 : 28, W = kind === 'tennis' ? 11 : 15;
  B.obox(x, y0 + 0.02, z, W + 6, 0.04, L + 8, rot, COURT_RIM, { cast: false });
  B.obox(x, y0 + 0.05, z, W, 0.04, L, rot, kind === 'tennis' ? COURT : HARD, { cast: false });
  const fx = Math.sin(rot), fz = Math.cos(rot), rx = fz, rz = -fx;
  const line = (f0, r0, f1, r1) => B.beam(x + fx * f0 + rx * r0, y0 + 0.08, z + fz * f0 + rz * r0, x + fx * f1 + rx * r1, y0 + 0.08, z + fz * f1 + rz * r1, 0.1, LINE, { cast: false });
  for (const s of [-1, 1]) { line(-L / 2, s * W / 2, L / 2, s * W / 2); line(s * L / 2, -W / 2, s * L / 2, W / 2); }
  if (kind === 'tennis') {
    line(0, -W / 2 - 0.9, 0, W / 2 + 0.9);
    B.obox(x, y0 + 0.5, z, W + 1.8, 0.9, 0.06, rot, '#3c3a48', { cast: false }); // the net
    for (const s of [-1, 1]) line(s * 6.4, -4.1, s * 6.4, 4.1);
    line(-6.4, 0, 6.4, 0);
  } else {
    line(0, -W / 2, 0, W / 2);
    for (const s of [-1, 1]) { // the hoops
      const hx = x + fx * s * (L / 2 + 0.6), hz = z + fz * s * (L / 2 + 0.6);
      B.box(hx - 0.12, 0, hz - 0.12, hx + 0.12, 3.6, hz + 0.12, '#4a4a58');
      B.obox(hx - fx * s * 0.5, 3.5, hz - fz * s * 0.5, 1.8, 1.1, 0.08, rot, '#f4f3ee');
      B.geometry(GEO.torus, place(hx - fx * s * 1.1, 3.1, hz - fz * s * 1.1, 0.36, 0.36, 0.36, 0, Math.PI / 2), '#e2552e', { cast: false });
      world.addCircle(hx, hz, 0.25);
    }
  }
  keepClear.push({ x, z, r: Math.hypot(L, W) / 2 + 4 });
}

// (home plate / court centre, heading of the outfield / long axis)
// The diamonds face south-east: their foul lines run off away from Balbo Dr, which is only 45 m north of the
// top two home plates, so facing north-east threw a foul line straight across the road.
export const GRANT_PARK_SOUTH = [
  { kind: 'diamond', x: 365, z: 1440, rot: Math.PI * 0.25 },
  { kind: 'diamond', x: 365, z: 1600, rot: Math.PI * 0.25 },
  { kind: 'diamond', x: 505, z: 1460, rot: Math.PI * 0.25 },
  { kind: 'diamond', x: 505, z: 1640, rot: Math.PI * 0.25 },
  { kind: 'tennis', x: 512, z: 1815, rot: 0 },
  { kind: 'tennis', x: 532, z: 1815, rot: 0 },
  { kind: 'basket', x: 560, z: 1818, rot: 0 },
];

/** Grant Park's south fields: softball diamonds between the Metra cut and Columbus Dr and on Hutchinson
 *  Field, courts by Roosevelt and Columbus — each only where the lawn is clear. */
export function buildGrantParkSouth(ctx, spots) {
  const { B, world, keepClear, surface } = ctx;
  let n = 0;
  for (const s of spots) {
    const y0 = surface.heightAt(s.x, s.z); // on the lawn (0.35 m: slab + turf)
    if (s.kind === 'diamond') diamond(B, world, keepClear, s.x, s.z, s.rot, y0);
    else court(B, world, keepClear, s.x, s.z, s.rot, s.kind, y0);
    n++;
  }
  return n;
}
