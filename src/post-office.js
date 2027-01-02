// post-office.js — the Old Chicago Main Post Office (Graham, Anderson, Probst & White, 1921 / 1932):
// the Art Deco limestone block straddling the Eisenhower Expressway / Ida B. Wells Dr at the river.
// About 800 × 345 ft: a ~190 ft main mass with square ~230 ft towers at the four corners, the lower
// original 1921 building as a set-back strip along the east (river) front between the towers, and the
// 3.5-acre rooftop park on top. The expressway runs straight through the ground floor in a tunnel:
// portals in the east and west fronts, a dark lined bore with lamps, a median wall between the
// carriageways, the building spanning overhead.
//
// The bake hands us the OSM footprint already cut into ground pieces around the roadway (those stay the
// colliders); here the whole building is drawn over them as one mass with the tunnel through it.
import * as THREE from 'three';
import { GEO, place } from './builder.js';
import { BARE, bareCrown, fallLeaves } from './trees.js';

const OPO_WAY = 24989834; // OSM way "Old Main Post Office"
export const isPostOffice = (b) => b.id === OPO_WAY;

const MAIN = 58, TOWER = 70, CROWN = 3.2, EAST_H = 34, BASE = 7.5; // m (190 ft / 230 ft / the 1921 block)
const EAST_D = 22, TOWER_A = 24, TOWER_B = 27, PROUD = 0.45; // east strip depth, tower plan, towers stand proud
const CLEAR = 6.2; // tunnel soffit above the roadway
const LIME = '#ddd1b5', LIME_BASE = '#c6b896', LIME_TRIM = '#cfc2a3', ROOF = '#cbbfa3';
const GLASS = { style: 1, color: '#6f7b91' };
const BORE = '#4d4b55', SOFFIT = '#3a3942', LAWN = '#79b65a', PATH = '#e6dcc4';

export function buildOldPostOffice({ map, B, occluders, overheads, decks }) {
  const pieces = map.buildings.filter(isPostOffice);
  if (pieces.length < 2) return null;
  const pts = pieces.flatMap((b) => b.o);
  // frame: the long north–south walls give the axis; a = across (east +), b = along (south +)
  let ubx = 0, ubz = 0, mx = 0, mz = 0;
  for (const [x, z] of pts) { mx += x / pts.length; mz += z / pts.length; }
  for (const b of pieces) for (let i = 0; i < b.o.length; i++) {
    const [px, pz] = b.o[i], [qx, qz] = b.o[(i + 1) % b.o.length], dx = qx - px, dz = qz - pz;
    if (Math.hypot(dx, dz) < 40 || Math.abs(dz) < Math.abs(dx) * 3) continue;
    const s = dz < 0 ? -1 : 1; // all pointing south, weighted by length
    ubx += dx * s; ubz += dz * s;
  }
  const ul = Math.hypot(ubx, ubz);
  if (!ul) return null;
  ubx /= ul; ubz /= ul;
  const uax = ubz, uaz = -ubx; // east-ish
  const toA = (x, z) => (x - mx) * uax + (z - mz) * uaz, toB = (x, z) => (x - mx) * ubx + (z - mz) * ubz;
  const W = (a, b) => [mx + a * uax + b * ubx, mz + a * uaz + b * ubz];
  const rect = (a0, a1, b0, b1) => [W(a0, b0), W(a1, b0), W(a1, b1), W(a0, b1)];
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (const [x, z] of pts) { const a = toA(x, z), b = toB(x, z); a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
  a0 += 0.6; a1 -= 0.6; b0 += 0.6; b1 -= 0.6; // ignore the little OSM notches
  // the tunnel band: between the northern ground piece and the southern one; the thin one between is the median
  const span = (b) => { const bs = b.o.map(([x, z]) => toB(x, z)); return [Math.min(...bs), Math.max(...bs)]; };
  const ranges = pieces.map(span).sort((p, q) => p[0] - q[0]);
  const north = ranges[0], south = ranges[ranges.length - 1];
  const t0 = north[1] - 0.4, t1 = south[0] + 0.4; // tunnel faces, just inside the ground pieces' walls
  const median = ranges.length > 2 ? ranges.find((r) => r !== north && r !== south) : null;
  if (!(t1 - t0 > 12 && t1 - t0 < 45)) return null;

  // roadway height through the bore (the expressway ramps up westward onto its Canal St structure)
  const roadY = (a) => {
    let y = 0;
    for (const bb of [t0 + 4, (t0 + t1) / 2, t1 - 4]) {
      const [x, z] = W(a, bb);
      for (const d of decks?.list ?? []) {
        if (x < d.box.x0 || x > d.box.x1 || z < d.box.z0 || z > d.box.z1) continue;
        const n = decks.nearest(d, x, z, {});
        if (n.d < d.w / 2 + 1) y = Math.max(y, decks.heightAt(d, n.s));
      }
    }
    return y;
  };
  const eastA = a1 - EAST_D;
  // four slabs over the bore (main mass in three stretches, then the east strip), each with its own soffit
  const slabs = [];
  const mid = (a0 + eastA) / 2;
  for (const [sa0, sa1] of [[a0, (a0 + mid) / 2], [(a0 + mid) / 2, mid], [mid, eastA], [eastA, a1]]) {
    const soffit = Math.max(roadY(sa0), roadY(sa1), roadY((sa0 + sa1) / 2)) + CLEAR;
    slabs.push({ sa0, sa1, soffit, top: sa1 <= eastA + 0.01 ? MAIN : EAST_H });
  }

  const solid = (ring, y0, y1, color = LIME, facade = GLASS) => B.building({ outer: ring, holes: [] }, y0, y1, color, facade, ROOF);
  const block = (ra0, ra1, rb0, rb1, top) => { // limestone mass with a darker plinth band
    solid(rect(ra0, ra1, rb0, rb1), 0, BASE, LIME_BASE);
    solid(rect(ra0, ra1, rb0, rb1), BASE, top);
  };
  const occ = (ra0, ra1, rb0, rb1, y0, y1, list = occluders) => {
    const r = rect(ra0, ra1, rb0, rb1), xs = r.map((p) => p[0]), zs = r.map((p) => p[1]);
    list.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: y0, maxY: y1, minZ: Math.min(...zs), maxZ: Math.max(...zs) });
  };
  const parapet = (ra0, ra1, rb0, rb1, y, h = 1.0, t = 0.5) =>
    B.building({ outer: rect(ra0, ra1, rb0, rb1), holes: [rect(ra0 + t, ra1 - t, rb0 + t, rb1 - t)] }, y, y + h, LIME_TRIM, { style: 0, color: GLASS.color }, LIME_TRIM);

  // main mass (north and south of the bore) and the lower east strip between the east towers
  block(a0, eastA, b0, t0, MAIN); occ(a0, eastA, b0, t0, 0, MAIN);
  block(a0, eastA, t1, b1, MAIN); occ(a0, eastA, t1, b1, 0, MAIN);
  const eb0 = b0 + TOWER_B - 0.5, eb1 = b1 - TOWER_B + 0.5;
  block(eastA, a1, eb0, t0, EAST_H); occ(eastA, a1, eb0, t0, 0, EAST_H);
  block(eastA, a1, t1, eb1, EAST_H); occ(eastA, a1, t1, eb1, 0, EAST_H);
  // the span over the roadway: one slab per stretch, flat dark soffit underneath
  for (const s of slabs) {
    solid(rect(s.sa0, s.sa1, t0, t1), s.soffit, s.top);
    occ(s.sa0, s.sa1, t0, t1, s.soffit, s.top, overheads); // like the L: driving under it shows the car's outline, the camera stays put
    const q = rect(s.sa0, s.sa1, t0, t1).map(([x, z]) => [x, s.soffit - 0.02, z]);
    B.face(q[0], q[1], q[2], q[3], [0, -1, 0], SOFFIT);
  }
  parapet(a0, eastA, b0, b1, MAIN);
  parapet(eastA, a1, eb0, eb1, EAST_H, 0.9);
  // corner towers, standing a little proud of both fronts, with a set-back Art Deco crown
  for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const ta0 = sa < 0 ? a0 - PROUD : a1 - TOWER_A, ta1 = sa < 0 ? a0 + TOWER_A : a1 + PROUD;
    const tb0 = sb < 0 ? b0 - PROUD : b1 - TOWER_B, tb1 = sb < 0 ? b0 + TOWER_B : b1 + PROUD;
    block(ta0, ta1, tb0, tb1, TOWER);
    parapet(ta0, ta1, tb0, tb1, TOWER, 0.9);
    const ci = 4.5;
    solid(rect(ta0 + ci, ta1 - ci, tb0 + ci, tb1 - ci), TOWER, TOWER + CROWN, LIME_TRIM);
    occ(ta0, ta1, tb0, tb1, 0, TOWER + CROWN);
  }

  // Art Deco piers up the long fronts (between the towers) and a cornice band on top
  const piers = (a, nSign, fb0, fb1, y0, y1, portal = null) => {
    const nx = uax * nSign, nz = uaz * nSign, rot = Math.atan2(nx, nz);
    for (let b = fb0 + 2.5; b <= fb1 - 2.5; b += 5.2) {
      const lo = portal && b > t0 - 1.5 && b < t1 + 1.5 ? Math.max(y0, portal.soffit + 3) : y0; // over the portal: from the lintel up
      if (y1 - lo < 2) continue;
      const [x, z] = W(a, b);
      B.obox(x + nx * 0.3, (lo + y1) / 2, z + nz * 0.3, 0.9, y1 - lo, 0.6, rot, LIME_TRIM);
    }
    const [x, z] = W(a, (fb0 + fb1) / 2); // cornice band
    B.obox(x + nx * 0.35, y1 + 0.6, z + nz * 0.35, fb1 - fb0, 1.2, 0.7, rot, LIME_TRIM);
  };
  // east front = the 1921 strip's wall, west front = the main mass's Canal St wall
  piers(a1, 1, b0 + TOWER_B, b1 - TOWER_B, BASE, EAST_H - 1.6, slabs[3]);
  piers(a0, -1, b0 + TOWER_B, b1 - TOWER_B, BASE, MAIN - 1.6, slabs[0]);
  piers(eastA, 1, b0 + TOWER_B, b1 - TOWER_B, EAST_H + 0.9, MAIN - 1.6); // the main mass above the strip

  // the bore: dark lining on its walls, lamps along both sides, portal surrounds, the median wall
  const lining = (bb, nb) => {
    for (const s of slabs) {
      const p = (a, y) => { const [x, z] = W(a, bb + nb * 0.04); return [x, y, z]; };
      B.face(p(s.sa0, 0), p(s.sa1, 0), p(s.sa1, s.soffit), p(s.sa0, s.soffit), [ubx * nb, 0, ubz * nb], BORE);
      for (let a = s.sa0 + 3; a < s.sa1 - 1; a += 9) {
        const [x, z] = W(a, bb + nb * 0.25);
        B.obox(x, s.soffit - 0.9, z, 0.3, 0.3, 1.6, Math.atan2(uax, uaz), '#fff1c8', { cast: false, lit: '#ffcf7a' });
      }
    }
  };
  lining(t0, 1);
  lining(t1, -1);
  if (median) for (const s of slabs) {
    const m0 = median[0], m1 = median[1];
    if (m1 - m0 < 0.3) continue;
    B.extrude({ outer: rect(s.sa0, s.sa1, m0, m1), holes: [] }, 0, s.soffit, LIME_BASE, BORE);
  }
  for (const [a, nSign, s] of [[a1, 1, slabs[3]], [a0, -1, slabs[0]]]) { // portal surrounds
    const n = [uax * nSign, uaz * nSign], rot = Math.atan2(n[0], n[1]);
    const [lx, lz] = W(a, (t0 + t1) / 2);
    B.obox(lx + n[0] * 0.35, s.soffit + 0.8, lz + n[1] * 0.35, t1 - t0 + 2.6, 1.6, 0.7, rot, LIME_BASE); // lintel
    for (const bb of [t0 - 0.6, t1 + 0.6]) {
      const [x, z] = W(a, bb);
      B.obox(x + n[0] * 0.35, s.soffit / 2 + 0.4, z + n[1] * 0.35, 1.3, s.soffit + 0.8, 0.7, rot, LIME_BASE); // jambs
    }
    for (let i = -2; i <= 2; i++) { // carved relief panels over the lintel
      const [x, z] = W(a, (t0 + t1) / 2 + i * 4.2);
      B.obox(x + n[0] * 0.75, s.soffit + 2.1, z + n[1] * 0.75, 1.1, 0.9, 0.3, rot, LIME_TRIM);
    }
  }

  // where the expressway rides up on its deck (fetch-chicago.js HOLD: one level from the river through the building), the
  // portal's lower part is the building's own stone base: the roadway enters the facade at its upper level
  for (const [a, nSign, s] of [[a1, 1, slabs[3]], [a0, -1, slabs[0]]]) {
    const rY = s.soffit - CLEAR;
    if (rY < 1.2) continue;
    const n = [uax * nSign, uaz * nSign], rot = Math.atan2(n[0], n[1]);
    const [lx, lz] = W(a, (t0 + t1) / 2), h = rY - 0.9;
    B.obox(lx + n[0] * 0.35, h / 2, lz + n[1] * 0.35, t1 - t0 + 1.4, h, 0.7, rot, LIME_BASE);
    B.obox(lx + n[0] * 0.55, h - 0.25, lz + n[1] * 0.55, t1 - t0 + 1.8, 0.5, 0.5, rot, LIME_TRIM); // its coping under the deck
  }

  // the rooftop park on the main mass: lawn, a long promenade and crossing paths, trees, planters
  const RY = MAIN + 0.05, ri = 2.2;
  const ra0 = a0 + ri + 0.5, ra1 = eastA - ri, rb0 = b0 + TOWER_B + 1, rb1 = b1 - TOWER_B - 1;
  const flat = (qa0, qa1, qb0, qb1, y, c) => { const q = rect(qa0, qa1, qb0, qb1).map(([x, z]) => [x, y, z]); B.face(q[0], q[1], q[2], q[3], [0, 1, 0], c); };
  flat(ra0, ra1, rb0 - TOWER_B + 2, rb1 + TOWER_B - 2, RY, LAWN); // runs between the towers too
  const pm = (ra0 + ra1) / 2;
  flat(pm - 2, pm + 2, rb0 - TOWER_B + 2, rb1 + TOWER_B - 2, RY + 0.03, PATH);
  for (let b = rb0 + 10; b < rb1; b += 34) flat(ra0, ra1, b - 1.5, b + 1.5, RY + 0.035, PATH);
  for (let b = rb0 + 4; b < rb1 - 2; b += 7.5) for (const off of [-9, -16, 9, 16]) {
    const a = pm + off;
    if (a < ra0 + 2 || a > ra1 - 2) continue;
    const [x, z] = W(a, b + (off > 0 ? 2.5 : 0));
    if (BARE) bareCrown(B, x, z, RY, 1.1, RY + 3.7);
    else B.geometry(GEO.ico, place(x, RY + 2.2, z, 1.6, 1.5, 1.6), fallLeaves(x, z)?.[1] ?? '#4f8f45');
    B.box(x - 0.15, RY, z - 0.15, x + 0.15, RY + 1.2, z + 0.15, '#6b4a32');
  }
  return { tunnel: [t0, t1], soffits: slabs.map((s) => +s.soffit.toFixed(1)) };
}
