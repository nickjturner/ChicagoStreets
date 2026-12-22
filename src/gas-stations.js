// gas-stations.js — the five real filling stations inside the map (OSM amenity=fuel: Chicago & Orleans, Chicago &
// Wells, LaSalle & Ontario, Congress between Federal and Dearborn, Roosevelt & Wabash), all built to one generic,
// unbranded design. The bake (map.fuel) gives each its street-level forecourt with the curb cuts, the canopy (centre,
// long axis, length × depth), the store's footprint and the price sign's spot:
//   • a concrete forecourt with expansion joints, the store kept on a raised apron
//   • a flat white canopy on slim columns, a coloured stripe round its fascia, recessed lights underneath that pool
//     on the concrete after dark; under it a row of kerbed pump islands across the canopy, each with two dispensers
//     (lit screens) either side of its column and yellow crash posts at its ends; a few cars filling up
//   • a few yellow-lined stalls, nose in, along the forecourt's back edges and the store's apron, a car or two in them
//   • a one-storey store: glass front toward the pumps, the stripe colour along its fascia, FOOD MART over the doors,
//     an ice chest and an air machine on the apron
//   • a price sign in a planter on the corner: GAS on top, three grades and their prices in red LED digits
// Each station wears its own stripe colour (no brand names, no logos). Colliders: the islands, the sign's planter, the
// air machine and ice chest (the store collides from the bake); the canopy is an overhead (the car's outline shows
// under it, like under the L).
import * as THREE from 'three';
import { place } from './builder.js';
import { PALETTE } from './materials.js';
import { SLAB_H, inRing, mulberry32 } from './mapData.js';
import { PARKED, parkedLength } from './street-parking.js';
import { frame, outerEdges, word, wordWidth, halo } from './river-north.js';

const CLEAR = 4.7; // canopy soffit height (m)
const FASCIA = 1.05; // its fascia, soffit to roof
const ISL_H = 0.18; // pump island kerb height
const ISL_W = 1.4; // island width (across the lanes)
const SPACING = 8; // island spacing along the canopy (m)
const CAR_OFF = 2.2; // a filling-up car's centreline from its island's
const STORE_H = 4.4;
const WHITE = '#f3f2f6', CONC = '#c9c5bf', JOINT = '#aea9a2', ISLAND = '#dedbd6', POST = '#f2c230';
const LED = '#ff5a3c', LED_LIT = '#ff3a1c';
// one stripe colour per station (red, blue, teal, orange, violet) and its after-dark glow
const LIVERIES = [['#d8343a', '#ff4a44'], ['#2a62c9', '#4f8bff'], ['#16a39a', '#2fe0d2'], ['#ef7d22', '#ffa040'], ['#7a4fc9', '#a77bff']];
const GRADES = [['REG', 0], ['PLUS', 0.4], ['PREM', 0.8]];
const POOL_DISC = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
const SHRUB = new THREE.IcosahedronGeometry(1, 0);

/** Distance from (x, z) to the segment a–b. */
const segDist = (x, z, [ax, az], [bx, bz]) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};
const centroid = (ring) => { let x = 0, z = 0; for (const p of ring) { x += p[0]; z += p[1]; } return [x / ring.length, z / ring.length]; };

export function buildGasStations(ctx) {
  const { map, B, world, keepClear, occluders, overheads } = ctx;
  const stations = map.fuel ?? [];
  let pumps = 0, cars = 0;
  stations.forEach((f, idx) => {
    const rng = mulberry32(9100 + idx);
    const [band, glow] = LIVERIES[idx % LIVERIES.length];
    const court = { outer: f.outer, holes: f.holes ?? [] };
    const onCourt = (x, z) => inRing(x, z, court.outer) && !court.holes.some((h) => inRing(x, z, h));
    keepClear.push({ poly: f.outer }); // no lamps, trees or props on the forecourt

    // --- the forecourt: concrete, jointed in 4.5 m squares square to the canopy ------------------------------------
    B.extrude(court, 0, 0.025, CONC, CONC, { cast: false });
    const C = f.canopy, hl = C.len / 2, hd = C.dep / 2;
    const F = frame(C.x, C.z, C.ux, C.uz, -C.uz, C.ux); // a along the canopy, b across it
    {
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const [x, z] of f.outer) {
        const a = (x - C.x) * C.ux + (z - C.z) * C.uz, b = -(x - C.x) * C.uz + (z - C.z) * C.ux;
        a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
      }
      const J = 4.5, w = 0.05, o = { cast: false, offset: -2 };
      const inside = (a, b) => onCourt(...F.at(a, b));
      for (let a = Math.ceil(a0 / J) * J; a < a1; a += J) for (let b = Math.floor(b0 / J) * J; b < b1; b += J)
        if (inside(a, b) && inside(a, b + J)) F.flat(B, a - w, a + w, b, b + J, 0.03, JOINT, o);
      for (let b = Math.ceil(b0 / J) * J; b < b1; b += J) for (let a = Math.floor(a0 / J) * J; a < a1; a += J)
        if (inside(a, b) && inside(a + J, b)) F.flat(B, a, a + J, b - w, b + w, 0.03, JOINT, o);
    }

    // --- the canopy -------------------------------------------------------------------------------------------------
    const TOP = CLEAR + FASCIA;
    F.box(B, -hl, hl, -hd, hd, CLEAR, TOP, WHITE, { bottom: true });
    F.flat(B, -hl + 0.35, hl - 0.35, -hd + 0.35, hd - 0.35, TOP + 0.01, '#cfd0d8', { cast: false }); // the roof inside its parapet
    const s0 = CLEAR + 0.34, s1 = CLEAR + 0.74, lit = { lit: glow };
    F.faceB(B, -hd - 0.02, -hl, hl, s0, s1, -1, band, lit);
    F.faceB(B, hd + 0.02, -hl, hl, s0, s1, 1, band, lit);
    F.faceA(B, -hl - 0.02, -hd, hd, s0, s1, -1, band, lit);
    F.faceA(B, hl + 0.02, -hd, hd, s0, s1, 1, band, lit);
    // recessed lights in the soffit, and their light on the concrete after dark
    const down = (a0, a1, b0, b1, y, color, opts) => B.face(F.p(a0, y, b0), F.p(a1, y, b0), F.p(a1, y, b1), F.p(a0, y, b1), [0, -1, 0], color, opts);
    const nL = Math.max(2, Math.round(C.len / 3.6));
    for (let i = 0; i < nL; i++) for (const b of [-hd / 2, hd / 2]) {
      const a = -hl + (C.len * (i + 0.5)) / nL;
      down(a - 0.5, a + 0.5, b - 0.5, b + 0.5, CLEAR - 0.012, '#f4f1e6', { cast: false, lit: '#fff6d8' });
      const [qx, qz] = F.at(a, b); // (overlapping two-step pools: brightest under the middle of the canopy, soft at its edges)
      B.geometry(POOL_DISC, place(qx, 0.05, qz, 3.8, 1, 3.8), '#17150e', { pool: true });
      B.geometry(POOL_DISC, place(qx, 0.06, qz, 2.2, 1, 2.2), '#15130d', { pool: true });
    }
    const box = [[-hl, -hd], [hl, -hd], [hl, hd], [-hl, hd]].map(([a, b]) => F.at(a, b));
    overheads.push({ minX: Math.min(...box.map((p) => p[0])), maxX: Math.max(...box.map((p) => p[0])), minY: CLEAR, maxY: TOP, minZ: Math.min(...box.map((p) => p[1])), maxZ: Math.max(...box.map((p) => p[1])) });

    // --- the pump islands: across the canopy, a column in the middle, a dispenser either side ---------------------
    const n = Math.max(1, Math.round(C.len / SPACING)), IL = Math.min(C.dep - 2.2, 7.2), DB = Math.min(1.75, IL / 2 - 1.1);
    const islands = [];
    for (let k = 0; k < n; k++) {
      const a = -hl + (C.len * (k + 0.5)) / n;
      islands.push(a);
      F.box(B, a - ISL_W / 2, a + ISL_W / 2, -IL / 2, IL / 2, 0, ISL_H, ISLAND);
      for (const sb of [-1, 1]) F.box(B, a - ISL_W / 2 - 0.01, a + ISL_W / 2 + 0.01, sb * IL / 2 - (sb > 0 ? 0.45 : 0), sb * IL / 2 + (sb < 0 ? 0.45 : 0), ISL_H - 0.04, ISL_H + 0.005, POST, { cast: false }); // painted noses
      world.addPolygon([F.at(a - ISL_W / 2, -IL / 2), F.at(a + ISL_W / 2, -IL / 2), F.at(a + ISL_W / 2, IL / 2), F.at(a - ISL_W / 2, IL / 2)]);
      // the column, a band of the stripe colour round its foot
      F.box(B, a - 0.2, a + 0.2, -0.2, 0.2, ISL_H, CLEAR, '#e2e3ea');
      F.box(B, a - 0.24, a + 0.24, -0.24, 0.24, ISL_H, ISL_H + 1.2, band);
      // crash posts at the ends
      for (const sb of [-1, 1]) for (const da of [-0.38, 0.38]) F.box(B, a + da - 0.1, a + da + 0.1, sb * (IL / 2 - 0.3) - 0.1, sb * (IL / 2 - 0.3) + 0.1, ISL_H, ISL_H + 1.0, POST);
      // the dispensers: screens and nozzles on both faces, a lit header in the stripe colour, the hoses hung down
      for (const sb of [-1, 1]) {
        const b = sb * DB;
        F.box(B, a - 0.3, a + 0.3, b - 0.6, b + 0.6, ISL_H, ISL_H + 1.75, '#eceef3');
        F.box(B, a - 0.33, a + 0.33, b - 0.64, b + 0.64, ISL_H + 1.75, ISL_H + 2.08, band, lit);
        for (const s of [-1, 1]) {
          F.faceA(B, a + s * 0.305, b - 0.36, b + 0.36, ISL_H + 1.12, ISL_H + 1.52, s, '#1d2433', { lit: '#8fe3ff' });
          F.faceA(B, a + s * 0.305, b - 0.4, b + 0.4, ISL_H + 0.25, ISL_H + 0.9, s, '#d3d6de');
          for (const db of [-0.38, 0, 0.38]) {
            F.box(B, a + s * 0.3, a + s * 0.42, b + db - 0.07, b + db + 0.07, ISL_H + 0.72, ISL_H + 0.98, db ? '#2b2e36' : band);
          }
          B.beam(...F.p(a + s * 0.36, ISL_H + 1.7, b + 0.45), ...F.p(a + s * 0.48, ISL_H + 0.55, b + 0.62), 0.045, '#25272e');
          B.beam(...F.p(a + s * 0.48, ISL_H + 0.55, b + 0.62), ...F.p(a + s * 0.4, ISL_H + 0.85, b + 0.38), 0.045, '#25272e');
        }
        pumps++;
      }
    }

    // --- the store ----------------------------------------------------------------------------------------------------
    const ring = f.store;
    B.building({ outer: ring, holes: [] }, 0, STORE_H, '#ece6da', { style: 0, color: '#8ea5c4' }, '#c9c3b8');
    const [sx, sz] = centroid(ring), toCanopy = [C.x - sx, C.z - sz];
    const edges = outerEdges(ring, 2);
    const front = edges.slice().sort((p, q) => (q.nx * toCanopy[0] + q.nz * toCanopy[1]) * Math.min(q.half, 8) - (p.nx * toCanopy[0] + p.nz * toCanopy[1]) * Math.min(p.half, 8))[0];
    for (const e of edges) {
      const P = (t, y, nn) => [e.x + e.tx * t + e.nx * nn, y, e.z + e.tz * t + e.nz * nn];
      B.face(P(-e.half, STORE_H - 0.95, 0.04), P(e.half, STORE_H - 0.95, 0.04), P(e.half, STORE_H - 0.2, 0.04), P(-e.half, STORE_H - 0.2, 0.04), [e.nx, 0, e.nz], band, lit);
    }
    if (front) {
      const e = front, P = (t, y, nn) => [e.x + e.tx * t + e.nx * nn, y, e.z + e.tz * t + e.nz * nn];
      const quad = (t0, t1, y0, y1, nn, color, opts) => B.face(P(t0, y0, nn), P(t1, y0, nn), P(t1, y1, nn), P(t0, y1, nn), [e.nx, 0, e.nz], color, opts);
      const g0 = -e.half + 0.5, g1 = e.half - 0.5;
      quad(g0, g1, SLAB_H + 0.35, 3.05, 0.03, '#8ea5c4', { lit: '#ffe2a8' }); // the glass front
      quad(-1.0, 1.0, SLAB_H, 2.55, 0.05, '#5d7192', { lit: '#ffd896' }); // the doors
      const rot = Math.atan2(e.nx, e.nz);
      for (let t = g0; t <= g1 + 0.01; t += (g1 - g0) / Math.max(1, Math.round((g1 - g0) / 1.6))) {
        const [x, , z] = P(t, 0, 0.07);
        B.obox(x, 1.7, z, 0.09, 2.7, 0.09, rot, '#e8e6ef');
      }
      { const [x, , z] = P(0, 0, 0.07); B.obox(x, 3.05, z, 2 * e.half - 1, 0.1, 0.09, rot, '#e8e6ef'); }
      // FOOD MART over the doors, white on the stripe
      const text = 'FOOD MART', cell = Math.min(0.11, (2 * e.half - 1.6) / wordWidth(text, 1));
      const [wx, , wz] = P(0, 0, 0.06);
      word(B, text, wx, STORE_H - 0.575, wz, e.nx, e.nz, cell, '#ffffff', { lit: '#fff4de' });
      // on the apron: the ice chest by the doors, the air machine toward the far end
      if (e.half > 3.2) {
        const [ix, , iz] = P(Math.min(e.half - 1.3, 2.4), 0, 0.75);
        B.obox(ix, SLAB_H + 0.58, iz, 1.6, 1.16, 0.78, rot, '#f6f7fb');
        B.obox(ix, SLAB_H + 1.2, iz, 1.66, 0.08, 0.84, rot, '#3a78d6');
        word(B, 'ICE', ix + e.nx * 0.4, SLAB_H + 0.62, iz + e.nz * 0.4, e.nx, e.nz, 0.085, '#3a78d6', { lit: '#7fb4ff' });
        world.addPolygon(rectRing(ix, iz, 1.7, 0.9, rot));
        const [ax, , az] = P(-Math.min(e.half - 0.9, 3.4), 0, 0.6);
        B.obox(ax, SLAB_H + 0.75, az, 0.62, 1.5, 0.48, rot, band);
        B.obox(ax, SLAB_H + 1.58, az, 0.66, 0.16, 0.52, rot, '#2b2e36');
        word(B, 'AIR', ax + e.nx * 0.25, SLAB_H + 1.15, az + e.nz * 0.25, e.nx, e.nz, 0.045, '#ffffff', { lit: '#ffffff' });
        B.beam(ax + e.nx * 0.25, SLAB_H + 0.7, az + e.nz * 0.25, ax + e.nx * 0.45 + e.tx * 0.3, SLAB_H + 0.08, az + e.nz * 0.45 + e.tz * 0.3, 0.04, '#25272e');
        world.addCircle(ax, az, 0.45);
      }
    }
    for (const k of [-1, 1]) { // rooftop units
      const [x, z] = centroid(ring);
      const o = front ? [front.tx * k * 2.2 - front.nx * 1.5, front.tz * k * 2.2 - front.nz * 1.5] : [k * 2, 0];
      B.box(x + o[0] - 0.7, STORE_H, z + o[1] - 0.6, x + o[0] + 0.7, STORE_H + 0.9, z + o[1] + 0.6, '#dad7e2');
    }
    {
      const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
      keepClear.push({ x0: Math.min(...xs) - 1.5, x1: Math.max(...xs) + 1.5, z0: Math.min(...zs) - 1.5, z1: Math.max(...zs) + 1.5 });
      occluders.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: 0, maxY: STORE_H, minZ: Math.min(...zs), maxZ: Math.max(...zs) });
    }

    // --- the price sign on the corner ---------------------------------------------------------------------------------
    {
      const [px, pz] = f.sign, [cx, cz] = centroid(f.outer);
      let nx = px - cx, nz = pz - cz;
      const l = Math.hypot(nx, nz) || 1;
      nx /= l; nz /= l; // facing out from the forecourt, toward the corner
      const rot = Math.atan2(nx, nz), W = 2.5;
      B.obox(px, 0.23, pz, W - 0.2, 0.46, 1.1, rot, PALETTE.curb); // the planter
      B.obox(px, 0.47, pz, W - 0.45, 0.06, 0.85, rot, '#5d4632', { cast: false });
      for (const t of [-0.8, 0.8]) B.geometry(SHRUB, place(px + nz * t, 0.7, pz - nx * t, 0.38, 0.3, 0.36), '#4f9a43');
      world.addPolygon(rectRing(px, pz, W - 0.2, 1.1, rot));
      keepClear.push({ x0: px - 2.5, x1: px + 2.5, z0: pz - 2.5, z1: pz + 2.5 });
      B.obox(px, 0.5 + 1.15, pz, 0.5, 2.3, 0.32, rot, '#3a3e4a'); // the post up to the board
      B.obox(px, 3.95, pz, W, 2.55, 0.36, rot, '#1b1d24'); // the price board
      B.obox(px, 5.88, pz, W, 1.3, 0.4, rot, band); // GAS on top
      B.obox(px, 5.24, pz, W + 0.06, 0.06, 0.42, rot, '#ffffff');
      const base = 3.19 + Math.floor(rng() * 7) * 0.1 + (rng() < 0.5 ? 0 : 0.1);
      for (const s of [-1, 1]) {
        const fx = nx * s, fz = nz * s, rx = fz, rz = -fx; // this face's normal and the viewer's right
        const at = (t, y, d) => [px + fx * d + rx * t, y, pz + fz * d + rz * t];
        const [gx, , gz] = at(0, 0, 0.21);
        word(B, 'GAS', gx, 5.95, gz, fx, fz, 0.15, '#ffffff', { lit: '#ffffff' });
        halo(B, gx - fx * 0.005, 5.95, gz - fz * 0.005, fx, fz, 2.2, 1.0, glow);
        GRADES.forEach(([label, up], r) => {
          const y = 4.8 - r * 0.82;
          const [lx, , lz] = at(-0.66, 0, 0.19), [dx, , dz] = at(0.5, 0, 0.19);
          word(B, label, lx, y, lz, fx, fz, 0.045, '#e9e9f0', { lit: '#ffffff' });
          word(B, (base + up).toFixed(2), dx, y, dz, fx, fz, 0.1, LED, { lit: LED_LIT });
        });
      }
    }

    // --- parking stalls, nose in, along the forecourt's back edges and the store's apron (never along a street, clear
    // of the canopy, the curb cuts and the sign): up to six an edge, centred on it, a few of them taken ----------------
    {
      const SW = 2.7, SD = 5.4, PER_EDGE = 6, MAX = 12;
      const offStreet = (x, z) => !map.edges.some((e) => e.cls !== 'service' && e.pts.some((p, i) => i > 0 && segDist(x, z, e.pts[i - 1], p) < e.w / 2 + 1));
      const underCanopy = (x, z) => { const a = (x - C.x) * C.ux + (z - C.z) * C.uz, b = -(x - C.x) * C.uz + (z - C.z) * C.ux; return Math.abs(a) < hl + 2.5 && Math.abs(b) < hd + 2.5; };
      const inDrive = (x, z) => (f.drives ?? []).some(([dx, dz, ux, uz]) => segDist(x, z, [dx, dz], [dx + ux * 9, dz + uz * 9]) < 5);
      const bySign = (x, z) => Math.hypot(x - f.sign[0], z - f.sign[1]) < 3.2;
      const ok = (x, z) => onCourt(x, z) && !underCanopy(x, z) && !inDrive(x, z) && !bySign(x, z);
      const paint = (p0, p1, w) => { // a painted line from p0 to p1 on the concrete
        const dx = p1[0] - p0[0], dz = p1[1] - p0[1], l = Math.hypot(dx, dz) || 1, ox = (-dz / l) * w, oz = (dx / l) * w;
        B.face([p0[0] - ox, 0.035, p0[1] - oz], [p0[0] + ox, 0.035, p0[1] + oz], [p1[0] + ox, 0.035, p1[1] + oz], [p1[0] - ox, 0.035, p1[1] - oz], [0, 1, 0], POST, { cast: false, offset: -2 });
      };
      let total = 0;
      const ring = f.outer, srng = mulberry32(9200 + idx); // (its own dice: the pumps' cars don't move)
      for (let i = 0; i < ring.length && total < MAX; i++) {
        const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
        if (L < 2 * SW + 0.6) continue;
        const tx = (bx - ax) / L, tz = (bz - az) / L, mx = (ax + bx) / 2, mz = (az + bz) / 2;
        let nx = -tz, nz = tx; // inward
        if (!onCourt(mx + nx * 0.5, mz + nz * 0.5)) { nx = -nx; nz = -nz; }
        if (!offStreet(mx - nx * 4, mz - nz * 4)) continue; // a street frontage
        const at = (t, d) => [ax + tx * t + nx * d, az + tz * t + nz * d];
        const n = Math.floor((L - 0.6) / SW), t0 = (L - n * SW) / 2;
        let ks = [];
        for (let k = 0; k < n; k++) {
          const t = t0 + k * SW;
          if ([[t + 0.1, 0.3], [t + SW - 0.1, 0.3], [t + SW - 0.1, SD], [t + 0.1, SD]].every(([s, d]) => ok(...at(s, d)))) ks.push(k);
        }
        const take = Math.min(PER_EDGE, MAX - total);
        if (ks.length > take) ks = ks.sort((p, q) => Math.abs(p - (n - 1) / 2) - Math.abs(q - (n - 1) / 2)).slice(0, take).sort((p, q) => p - q);
        total += ks.length;
        const rot = Math.atan2(nx, nz);
        ks.forEach((k, j) => {
          const t = t0 + k * SW;
          paint(at(t, 0.4), at(t, SD), 0.06);
          if (ks[j + 1] !== k + 1) paint(at(t + SW, 0.4), at(t + SW, SD), 0.06); // (the last of a run closes it)
          const [cx, cz] = at(t + SW / 2, 1.0);
          B.obox(cx, 0.07, cz, 1.7, 0.14, 0.22, rot, PALETTE.curb, { cast: false }); // wheel stop
          if (srng() < 0.3) {
            const [kind, color] = PARKED[Math.floor(srng() * PARKED.length)];
            if (parkedLength(kind) <= SD - 0.4) { ctx.parked.add(ctx, kind, color, ...at(t + SW / 2, 2.9), Math.atan2(-nx, -nz) + (srng() - 0.5) * 0.06); cars++; }
          }
        });
      }
    }

    // --- a few cars filling up ----------------------------------------------------------------------------------------
    for (const a of islands) for (const s of [-1, 1]) {
      if (rng() > 0.42) continue;
      const [kind, color] = PARKED[Math.floor(rng() * PARKED.length)];
      const len = parkedLength(kind);
      if (len > IL && len > 4.8) continue; // (as before: nothing longer than a sedan where the island's shorter than it)
      const aa = a + s * CAR_OFF, bb = (rng() - 0.5) * 0.6, fwd = rng() < 0.5 ? 1 : -1;
      const ends = [[aa - 1.2, bb - len / 2], [aa + 1.2, bb - len / 2], [aa + 1.2, bb + len / 2], [aa - 1.2, bb + len / 2]];
      if (!ends.every(([p, q]) => onCourt(...F.at(p, q)))) continue;
      const [x, z] = F.at(aa, bb);
      ctx.parked.add(ctx, kind, color, x, z, Math.atan2(-C.uz * fwd, C.ux * fwd) + (rng() - 0.5) * 0.05);
      cars++;
    }
  });
  ctx.fuelStats = { stations: stations.length, pumps, cars };
}

/** A w × d rectangle centred on (x, z), turned like an obox by rot (w along its local x). */
function rectRing(x, z, w, d, rot) {
  const cs = Math.cos(rot), sn = Math.sin(rot);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + (a * w / 2) * cs + (b * d / 2) * sn, z - (a * w / 2) * sn + (b * d / 2) * cs]);
}
