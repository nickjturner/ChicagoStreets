// library-station.js — the 'L' stop at the Harold Washington Library (State/Van Buren, 1997), after the user's photos,
// kept far plainer than the Library itself (user, 2026-12-30: "much lower detail"):
//   • over each side platform a green standing-seam canopy pitched up towards the tracks, hipped at its ends, on green
//     steel posts; green steel gable trusses spanning the tracks between the two canopies, open to the sky between;
//   • on the north side, where OSM maps the station house (a building:part, 1176837075, that the city would otherwise
//     draw as a little three-storey block): at the west end the brick elevator tower under its green cap; beside it the
//     stair up from the sidewalk, rising west between brick walls to a landing at the platform's edge, under a tall
//     green gabled roof with an arched truss in its open ends; and on east from there the long street-level canopy, a
//     green roof pitched up from tall stone columns along the sidewalk to the platform's edge, open underneath. Its
//     own colliders (the tower, the stair, the columns) stand in for the footprint's (signature.js noCollider). The
//     platforms run east from the tower (mapData.js places the station).
// The platforms, their railings, the name signs and the street pylons are the ordinary station's (city.js).

import { SLAB_H } from './mapData.js';

export const LIB_STATION = 'Harold Washington Library';
export const LIB_STATION_HOUSE = 1176837075; // (its footprint: drawn here, by signature.js's say-so)

const LIT = '#e6c288'; // (the stair tower's light after dark)
const GREEN = '#3f7a64', GREEN_DK = '#2f5d4d', STONE = '#cdb89c', STONE_DK = '#b39e83', BRICK = '#9a4834', GLASS = '#2f3c45', TREAD = '#bdb6a8';
export const CANOPY = { CI: 3.4, CO: 7.2, YE: 11.8, YR: 13.0, HIP: 2.4 }; // m out from the track's centreline; eave, ridge

/** The station's canopies and trusses, and the north station house. at(a, l) → [x, z] (a along the platforms, l across). */
export function buildLibraryStation(ctx, st, at, half) {
  const { B, map } = ctx, rot = Math.atan2(st.dx, st.dz), rx = -st.dz, rz = st.dx;
  const P = (a, l, y) => { const [x, z] = at(a, l); return [x, y, z]; };
  const { CI, CO, YE, YR, HIP } = CANOPY, R = half - 0.3;
  const posts = [];
  for (let a = -R + 1.2; a <= R - 1.2 + 1e-6; a += (2 * R - 2.4) / Math.round((2 * R - 2.4) / 6.5)) posts.push(a);
  for (const s of [-1, 1]) {
    const L = (l) => s * l, out = [rx * s, rz * s], run = CO - CI, rise = YR - YE, k = Math.hypot(run, rise);
    // the roof, its two hips, its edge over the tracks, the soffit, the fascia (the line colours and signs hang on it)
    B.face(P(-R + HIP, L(CI), YR), P(R - HIP, L(CI), YR), P(R, L(CO), YE), P(-R, L(CO), YE), [(out[0] * rise) / k, run / k, (out[1] * rise) / k], GREEN, { cast: true });
    for (const e of [-1, 1]) {
      const n = [st.dx * e * rise, HIP, st.dz * e * rise], m = Math.hypot(...n);
      B.face(P(e * (R - HIP), L(CI), YR), P(e * R, L(CO), YE), P(e * R, L(CI), YE), P(e * R, L(CI), YE), n.map((v) => v / m), GREEN, { cast: true });
    }
    B.face(P(-R, L(CI), YE), P(R, L(CI), YE), P(R - HIP, L(CI), YR), P(-R + HIP, L(CI), YR), [-out[0], 0, -out[1]], GREEN_DK);
    B.face(P(-R, L(CI), YE), P(R, L(CI), YE), P(R, L(CO), YE), P(-R, L(CO), YE), [0, -1, 0], GREEN_DK);
    const [fx, fz] = at(0, L(CO - 0.1));
    B.obox(fx, YE - 0.3, fz, 0.2, 0.6, 2 * R, rot, GREEN_DK, { bottom: true });
    for (const a of posts) { const [x, z] = at(a, L(6.2)); B.box(x - 0.14, 8.045, z - 0.14, x + 0.14, YE, z + 0.14, GREEN_DK); }
  }
  // the gable trusses across the tracks, on every other post
  const ridge = YR + 1.9, low = YR - 0.7, crown = YR + 0.9;
  posts.forEach((a, i) => {
    if (i % 2) return;
    const beam = (p, q, w) => B.beam(...P(a, p[0], p[1]), ...P(a, q[0], q[1]), w, GREEN_DK);
    for (const s of [-1, 1]) {
      beam([s * CI, YR], [0, ridge], 0.24); // (the top chord)
      beam([s * CI, low], [0, crown], 0.18); // (the arched bottom chord, in two)
      beam([s * CI * 0.5, (low + crown) / 2], [s * CI * 0.5, (YR + ridge) / 2], 0.12); // (a web)
    }
    beam([0, crown], [0, ridge], 0.12);
  });
  northSide(ctx, st, at, P, rot);
}

/** The north side, on and beside the station house's OSM footprint: the tower, the covered stair, the long canopy. */
function northSide({ B, map, world, overheads, occluders }, st, at, P, rot) {
  const b = map.buildings.find((q) => q.id === LIB_STATION_HOUSE);
  if (!b) return;
  // the footprint in the station's frame: a along, d out from the tracks (on the side it stands)
  const loc = b.o.map(([x, z]) => [(x - st.x) * st.dx + (z - st.z) * st.dz, (x - st.x) * -st.dz + (z - st.z) * st.dx]);
  const s = Math.sign(loc.reduce((t, q) => t + q[1], 0)) || -1, L = (d) => s * d;
  const a0 = Math.min(...loc.map((q) => q[0]));
  const dIn = Math.min(...loc.map((q) => s * q[1])), dOut = Math.max(...loc.map((q) => s * q[1]));
  const Q = (a, d, y) => P(a, L(d), y);
  const N3 = (da, dd, dy) => { const v = [st.dx * da - st.dz * s * dd, dy, st.dz * da + st.dx * s * dd], m = Math.hypot(...v); return v.map((c) => c / m); };
  const ob = (a, d, y0, y1, along, across, color, opts) => { const [x, z] = at(a, L(d)); B.obox(x, (y0 + y1) / 2, z, across, y1 - y0, along, rot, color, { bottom: y0 > 0.05, ...opts }); }; // (off the ground: seen from below)
  const ring = (aA, aB, dA, dB) => [[aA, dA], [aB, dA], [aB, dB], [aA, dB]].map(([a, d]) => at(a, L(d)));
  const bounds = (r, y0, y1) => ({ minX: Math.min(...r.map((q) => q[0])), maxX: Math.max(...r.map((q) => q[0])), minY: y0, maxY: y1, minZ: Math.min(...r.map((q) => q[1])), maxZ: Math.max(...r.map((q) => q[1])) });
  const beam = (p, q, w, color = GREEN_DK) => B.beam(...Q(...p), ...Q(...q), w, color);

  // the elevator tower: brick on a stone plinth, a stone band and a green cornice under its cap, tall lit slits
  const TW = 4.4, tA = a0 + TW / 2, tD = (dIn + dOut) / 2, dep = dOut - dIn, TOP = 14;
  ob(tA, tD, 0, 0.9, TW + 0.3, dep + 0.3, STONE);
  ob(tA, tD, 0.9, TOP - 0.7, TW, dep, BRICK);
  ob(tA, tD, TOP - 0.7, TOP, TW + 0.3, dep + 0.3, STONE);
  ob(tA, tD, TOP, TOP + 0.3, TW + 0.5, dep + 0.5, GREEN_DK);
  B.roof(ring(a0 - 0.25, a0 + TW + 0.25, dIn - 0.25, dOut + 0.25), TOP + 0.3, 2.2, GREEN);
  ob(tA, dOut + 0.02, 4.5, 12.2, 0.9, 0.06, GLASS, { lit: LIT }); // (the slits: on the sidewalk face, the west face)
  ob(a0 - 0.02, tD, 4.5, 12.2, 0.06, 0.9, GLASS, { lit: LIT });
  const tower = ring(a0, a0 + TW, dIn, dOut);
  world.addPolygon(tower, 'tall');
  occluders?.push(bounds(tower, 0, TOP + 2.5));

  // the stair: up from the sidewalk at its east end, two flights rising west (a landing between) to a landing beside the
  // tower that reaches across to the platform's edge; brick walls with a stone coping either side
  const DECK = 8.045, N = 22, RISE = (DECK - SLAB_H) / (2 * N), RUN = 0.28, MID = 1.6, d0 = 7.0, d1 = 9.3, WALL = 0.3, PARA = 1.0;
  const aLw = a0 + TW + 0.3, aLe = aLw + 3.0, aF = aLe + 2 * N * RUN + MID, f1 = aF - N * RUN, f2 = f1 - MID, yM = SLAB_H + N * RISE;
  for (let k = 0; k < 2 * N; k++) {
    const a = k < N ? aF - k * RUN : f2 - (k - N) * RUN, y0 = SLAB_H + k * RISE, y1 = y0 + RISE;
    B.face(Q(a, d0, y0), Q(a, d1, y0), Q(a, d1, y1), Q(a, d0, y1), N3(1, 0, 0), STONE_DK); // (its riser)
    B.face(Q(a, d0, y1), Q(a, d1, y1), Q(a - RUN, d1, y1), Q(a - RUN, d0, y1), [0, 1, 0], TREAD);
  }
  B.face(Q(f1, d0, yM), Q(f1, d1, yM), Q(f2, d1, yM), Q(f2, d0, yM), [0, 1, 0], TREAD);
  const prof = [[aF, SLAB_H], [f1, yM], [f2, yM], [aLe, DECK]];
  for (const [dw, sg] of [[d1, 1], [d0, -1]]) {
    const dO = dw + sg * WALL; // (the wall's outer face)
    for (let i = 0; i < prof.length - 1; i++) {
      const [pa, py] = prof[i], [qa, qy] = prof[i + 1];
      B.face(Q(pa, dO, 0), Q(qa, dO, 0), Q(qa, dO, qy + PARA), Q(pa, dO, py + PARA), N3(0, sg, 0), BRICK, { cast: true });
      B.face(Q(pa, dw, py), Q(qa, dw, qy), Q(qa, dw, qy + PARA), Q(pa, dw, py + PARA), N3(0, -sg, 0), BRICK);
      beam([pa, dw + sg * WALL / 2, py + PARA + 0.06], [qa, dw + sg * WALL / 2, qy + PARA + 0.06], 0.4, STONE);
    }
    B.face(Q(aF, dO, 0), Q(aF, dw, 0), Q(aF, dw, SLAB_H + PARA), Q(aF, dO, SLAB_H + PARA), N3(1, 0, 0), BRICK); // (its foot)
  }
  // (the landing: one slab on two green posts, open beneath, butted against the platform's edge (no overlap: two
  // faces in one plane would fight, and the ink with them), its parapets in brick)
  const dPl = 6.7;
  ob((aLw + aLe) / 2, (dPl + d1 + WALL) / 2, DECK - 0.5, DECK, aLe - aLw, d1 + WALL - dPl, TREAD);
  ob((aLw + aLe) / 2, d1 + WALL / 2, DECK, DECK + PARA, aLe - aLw, WALL, BRICK, { bottom: false });
  ob(aLw + WALL / 2, (dPl + d1 + WALL) / 2, DECK, DECK + PARA, WALL, d1 + WALL - dPl, BRICK, { bottom: false });
  for (const d of [6.95, d1]) { ob(aLw + 0.4, d, 0, DECK - 0.5, 0.3, 0.3, GREEN_DK); world.addCircle(...at(aLw + 0.4, L(d)), 0.25); }
  world.addPolygon(ring(aLe, aF + 0.2, d0 - WALL, d1 + WALL), 'tall');

  // the tall gabled roof over the stair: open ends, each with its arched truss springing from the columns' caps
  const dC = 14.2, aG0 = a0 + TW + 0.3, aG1 = aF + 1.2, dS = 6.9, dN = dC + 0.2, dR = (dS + dN) / 2, yE = 9.9, yR = 13.0;
  const gr = yR - yE, gh = dN - dR;
  B.face(Q(aG0, dN, yE), Q(aG1, dN, yE), Q(aG1, dR, yR), Q(aG0, dR, yR), N3(0, gr, gh), GREEN, { cast: true });
  B.face(Q(aG0, dS, yE), Q(aG1, dS, yE), Q(aG1, dR, yR), Q(aG0, dR, yR), N3(0, -gr, gh), GREEN, { cast: true });
  B.face(Q(aG0, dN, yE - 0.05), Q(aG1, dN, yE - 0.05), Q(aG1, dR, yR - 0.05), Q(aG0, dR, yR - 0.05), N3(0, -gr, -gh), GREEN_DK);
  B.face(Q(aG0, dS, yE - 0.05), Q(aG1, dS, yE - 0.05), Q(aG1, dR, yR - 0.05), Q(aG0, dR, yR - 0.05), N3(0, gr, -gh), GREEN_DK);
  const CAP = 4.7;
  for (const a of [aG0 + 0.15, aG1 - 0.15]) {
    beam([a, dN, yE], [a, dR, yR], 0.3); beam([a, dS, yE], [a, dR, yR], 0.3); // (the gable's rafters)
    const arch = [];
    for (let i = 0; i <= 6; i++) { const t = i / 6; arch.push([a, dC + (dS - dC) * t, CAP + (DECK - CAP) * t + (yR - 0.7 - (CAP + DECK) / 2) * Math.sin(Math.PI * t)]); }
    for (let i = 0; i < 6; i++) beam(arch[i], arch[i + 1], 0.24);
    beam(arch[3], [a, dR, yR], 0.14);
    beam([a, dC, CAP], [a, dN, yE], 0.26); // (a post up from the column's cap to the eave)
    beam([a, dS, SLAB_H], [a, dS, yE], 0.26); // (and on the platform's side, from the sidewalk)
    world.addCircle(...at(a, L(dS)), 0.22);
  }
  overheads?.push(bounds(ring(aG0, aG1, dS, dN), yE - 0.2, yR + 0.1));

  // the long canopy east from there to the platforms' end: tall stone columns, a green beam, the roof pitched up to
  // the platform's edge, hipped at its far end
  // (its top edge runs into the platform's side, half a metre under the platform's edge: two edges that nearly meet
  // would flicker in the ink)
  const aE = 27, dE = dC + 0.4, yC = 5.4, dP = 6.55, yP = 7.6, HIP = 2.5, cr = yP - yC, cd = dE - dP;
  B.face(Q(aG1, dE, yC), Q(aE, dE, yC), Q(aE - HIP, dP, yP), Q(aG1, dP, yP), N3(0, cr, cd), GREEN, { cast: true });
  B.face(Q(aG1, dE, yC - 0.05), Q(aE, dE, yC - 0.05), Q(aE - HIP, dP, yP - 0.05), Q(aG1, dP, yP - 0.05), N3(0, -cr, -cd), GREEN_DK);
  B.face(Q(aE - HIP, dP, yP), Q(aE, dE, yC), Q(aE, dP, yC), Q(aE, dP, yC), N3(cr, 0, HIP), GREEN, { cast: true });
  B.face(Q(aE - HIP, dP, yP - 0.05), Q(aE, dE, yC - 0.05), Q(aE, dP, yC - 0.05), Q(aE, dP, yC - 0.05), N3(-cr, 0, -HIP), GREEN_DK);
  ob((aG0 + aE) / 2, dC, CAP, yC, aE - aG0, 0.5, GREEN_DK); // (the beam along the columns)
  const cols = [];
  for (const [p, q] of [[aG0 + 0.15, aG1 - 0.15], [aG1 - 0.15, aE - 0.8]]) { // (one under each arched truss)
    const n = Math.max(1, Math.round((q - p) / 6.2));
    for (let i = cols.length ? 1 : 0; i <= n; i++) cols.push(p + ((q - p) * i) / n);
  }
  for (const a of cols) {
    ob(a, dC, 0, 0.7, 1.15, 1.15, STONE_DK);
    ob(a, dC, 0.7, CAP - 0.45, 0.8, 0.8, STONE);
    ob(a, dC, CAP - 0.45, CAP, 1.2, 1.2, STONE_DK);
    world.addCircle(...at(a, L(dC)), 0.62);
  }
  overheads?.push(bounds(ring(aG1, aE, dP, dE), yC - 0.2, yP + 0.1));
}

/** For signature.js: the station house's footprint is drawn by the station (above), so the city leaves it alone. */
export const LIB_STATION_SIG = [LIB_STATION_HOUSE, { id: LIB_STATION_HOUSE, wall: GREEN, fam: 'stone', H: 5, noShops: true, noCollider: true, build: () => ({ top: 1 }) }];
