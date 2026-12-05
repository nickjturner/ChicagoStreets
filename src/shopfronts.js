// shopfronts.js — street-level shops along Chicago's shopping streets: State St through the Loop and the
// Magnificent Mile (N Michigan Ave north of the river). Every generic building wall that fronts one of
// them gets a row of chunky low-poly shop units: display windows (warm-lit after dark), a door, a stone
// stall riser, a coloured sign band with a lettering bar, and on about half of them an awning over the
// sidewalk (the part the chase cam sees best). Piers between units. Static boxes, chunked and culled
// with the rest of the city.
import { SLAB_H, mulberry32, inRing } from './mapData.js';

const STREETS = [
  { name: /^(n|s)\.? state st/i, zMin: -170, zMax: 1130 }, // State St: Wacker → Congress
  { name: /^n\.? michigan ave/i, zMin: -Infinity, zMax: -380 }, // the Magnificent Mile, north of the river
];
// muted, department-store tones (a few colours: also keeps the draw calls down)
const SIGNS = ['#2a2a33', '#3b2f2f', '#24323f', '#2f3a32', '#e8e3d6', '#4a4048'];
const AWNINGS = ['#2a2a33', '#3d4a5c', '#5b3a3a', '#2f4a3a', '#d9d4c8', '#6b5b4b'];
const IRON = '#1f2c28', IRON_ORN = '#30423b', IRON_GLASS = '#b8d6e6';
const GLASS = '#a8d0ea', GLASS_LIT = '#ffd9a0', DOOR = '#2b2d3a', RISER = '#4e4a56', PIER = '#cfc6b4', LETTER = '#f6efd9';

export function buildShopfronts({ map, B, decks, surface }) {
  // centreline segments of the shopping streets (at grade, inside their stretch)
  const segs = [];
  for (const e of map.edges) {
    const st = STREETS.find((s) => s.name.test(e.name ?? ''));
    if (!st || e.minor || decks?.byEdge?.get(e) || e.openBridge) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const a = e.pts[i - 1], b = e.pts[i], mz = (a[1] + b[1]) / 2;
      if (mz >= st.zMin && mz <= st.zMax) segs.push({ a, b, w: e.w });
    }
  }
  if (!segs.length) return 0;
  const box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const s of segs) for (const [x, z] of [s.a, s.b]) { box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x); box.z0 = Math.min(box.z0, z); box.z1 = Math.max(box.z1, z); }
  const nearest = (x, z) => {
    let best = null;
    for (const g of segs) {
      const [ax, az] = g.a, [bx, bz] = g.b, dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
      if (!best || d < best.d) best = { d, px, pz, w: g.w };
    }
    return best;
  };
  const onWalk = (x, z) => surface.heightAt(x, z) >= SLAB_H - 0.01;
  let units = 0;
  for (const b of map.buildings) {
    if ((b.H ?? 0) < 6 || b.m) continue;
    if (b.sullivan) { sullivanIronFront(B, b); continue; }
    const ring = b.o;
    let cx = 0, cz = 0;
    for (const [x, z] of ring) { cx += x / ring.length; cz += z / ring.length; }
    if (cx < box.x0 - 40 || cx > box.x1 + 40 || cz < box.z0 - 40 || cz > box.z1 + 40) continue;
    const rng = mulberry32((b.id % 2147483646) + 7);
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
      if (L < 6) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L;
      let nx = tz, nz = -tx;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if ((mx - cx) * nx + (mz - cz) * nz < 0) { nx = -nx; nz = -nz; } // outward
      const st = nearest(mx, mz);
      if (!st || st.d > st.w / 2 + 11 || (st.px - mx) * nx + (st.pz - mz) * nz < st.d * 0.85) continue; // must face the street
      if (!onWalk(mx + nx * 1.5, mz + nz * 1.5)) continue; // sidewalk in front
      const rot = Math.atan2(nx, nz);
      const at = (a, out) => [ax + tx * a + nx * out, az + tz * a + nz * out];
      const box3 = (a, out, y, sa, sy, sn, color, opts) => { const [x, z] = at(a, out); B.obox(x, y, z, sa, sy, sn, rot, color, opts); };
      const margin = 0.8, n = Math.max(1, Math.round((L - 2 * margin) / (14 + rng() * 6))), uw = (L - 2 * margin) / n; // big stores
      const y0 = SLAB_H;
      for (let k = 0; k <= n; k++) box3(margin + k * uw, 0.1, y0 + 2.3, 0.5, 4.6, 0.22, PIER); // piers
      for (let k = 0; k < n; k++) {
        const a0 = margin + k * uw + 0.25, a1 = a0 + uw - 0.5, ac = (a0 + a1) / 2, w = a1 - a0;
        const doorLeft = rng() < 0.5, dw = Math.min(1.6, w * 0.3);
        const da = doorLeft ? a0 + dw / 2 : a1 - dw / 2, wa0 = doorLeft ? a0 + dw : a0, wa1 = doorLeft ? a1 : a1 - dw;
        box3(ac, 0.07, y0 + 0.25, w, 0.5, 0.12, RISER); // stall riser
        box3((wa0 + wa1) / 2, 0.05, y0 + 1.95, wa1 - wa0, 2.9, 0.08, GLASS, { cast: false, lit: GLASS_LIT }); // display window
        const panes = Math.max(2, Math.round((wa1 - wa0) / 3.2));
        for (let m = 1; m < panes; m++) box3(wa0 + ((wa1 - wa0) * m) / panes, 0.1, y0 + 1.95, 0.12, 2.9, 0.1, DOOR); // mullions
        box3(da, 0.08, y0 + 1.3, dw, 2.6, 0.1, DOOR); // door
        box3(da, 0.11, y0 + 1.6, dw * 0.6, 1.4, 0.04, GLASS, { cast: false, lit: GLASS_LIT }); // door glass
        const sign = SIGNS[Math.floor(rng() * SIGNS.length)];
        box3(ac, 0.12, y0 + 3.95, w + 0.3, 0.8, 0.16, sign); // sign band
        box3(ac, 0.2, y0 + 3.95, Math.min(w * 0.55, 6), 0.3, 0.06, sign === '#f2efe6' ? '#24242c' : LETTER, { cast: false, lit: '#fff1c8' }); // lettering
        if (rng() < 0.45 && onWalk(...at(ac, 2.2))) { // awning over the sidewalk
          const col = AWNINGS[Math.floor(rng() * AWNINGS.length)];
          box3(ac, 0.75, y0 + 3.42, w - 0.2, 0.14, 1.3, col);
          box3(ac, 1.38, y0 + 3.22, w - 0.2, 0.38, 0.06, col);
        }
        units++;
      }
    }
  }
  return units;
}

// --- the Sullivan Center (State & Madison) -----------------------------------------------------------
/** The store on the SE corner of State & Madison: rounded rotunda corner, white terracotta (before extrusion). */
export function prepShoppingStreets(map) {
  const node = junction(map, /\bstate st/i, /\bmadison st/i);
  if (!node) return null;
  const b = map.buildings.find((q) => !q.m && inRing(node.x + 22, node.z + 22, q.o));
  if (!b) return null;
  const ring = b.o, n = ring.length, d = (p) => Math.hypot(p[0] - node.x, p[1] - node.z);
  let ci = 0;
  ring.forEach((p, i) => { if (d(p) < d(ring[ci])) ci = i; });
  const near = (i) => Math.hypot(ring[i][0] - ring[ci][0], ring[i][1] - ring[ci][1]) < 6;
  let i0 = ci, i1 = ci;
  for (let k = 0; k < n - 3 && near((i0 - 1 + n) % n); k++) i0 = (i0 - 1 + n) % n;
  for (let k = 0; k < n - 3 && near((i1 + 1) % n); k++) i1 = (i1 + 1) % n;
  const P = ring[(i0 - 1 + n) % n], A = ring[i0], Bv = ring[i1], Q = ring[(i1 + 1) % n];
  const unit = (x, z) => { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
  const u1 = unit(A[0] - P[0], A[1] - P[1]), u2 = unit(Q[0] - Bv[0], Q[1] - Bv[1]);
  const den = u1[0] * u2[1] - u1[1] * u2[0];
  if (Math.abs(den) < 0.5) return null; // not a square-ish corner
  const t = ((Bv[0] - A[0]) * u2[1] - (Bv[1] - A[1]) * u2[0]) / den;
  const C = [A[0] + u1[0] * t, A[1] + u1[1] * t], R = 7.5;
  const T1 = [C[0] - u1[0] * R, C[1] - u1[1] * R], O = [T1[0] + u2[0] * R, T1[1] + u2[1] * R];
  const a0 = Math.atan2(T1[1] - O[1], T1[0] - O[0]), a1 = Math.atan2(C[1] + u2[1] * R - O[1], C[0] + u2[0] * R - O[0]);
  let da = a1 - a0;
  while (da > Math.PI) da -= 2 * Math.PI;
  while (da < -Math.PI) da += 2 * Math.PI;
  const out = [];
  for (let k = (i1 + 1) % n; k !== i0; k = (k + 1) % n) out.push(ring[k]);
  for (let k = 0; k <= 8; k++) out.push([O[0] + Math.cos(a0 + (da * k) / 8) * R, O[1] + Math.sin(a0 + (da * k) / 8) * R]);
  b.o = out;
  b.c = '#f1ede4'; // white terracotta upper floors
  b.sullivan = { O, R, minX: Math.min(...out.map((p) => p[0])), minZ: Math.min(...out.map((p) => p[1])) };
  return b.id;
}

function junction(map, ra, rb) {
  const ids = new Set(map.edges.filter((e) => ra.test(e.name ?? '')).flatMap((e) => [e.a, e.b]));
  for (const e of map.edges) {
    if (!rb.test(e.name ?? '')) continue;
    for (const i of [e.a, e.b]) if (ids.has(i)) return map.nodes[i];
  }
  return null;
}

/**
 * Its famous ornamental cast-iron front over the first two storeys, wrapping the rotunda: dark green
 * iron with big framed windows (lit after dark), bands of low-poly ornament and a cornice ledge.
 */
function sullivanIronFront(B, b) {
  const S = b.sullivan, ring = b.o, y0 = SLAB_H, TOP = 9.6;
  let cx = 0, cz = 0;
  for (const [x, z] of ring) { cx += x / ring.length; cz += z / ring.length; }
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
    if (L < 0.5) continue;
    const tx = (bx - ax) / L, tz = (bz - az) / L;
    let nx = tz, nz = -tx;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if ((mx - cx) * nx + (mz - cz) * nz < 0) { nx = -nx; nz = -nz; }
    const onArc = Math.hypot(mx - S.O[0], mz - S.O[1]) < S.R + 0.5;
    const front = onArc || (nx < -0.4 && mx < S.minX + 4) || (nz < -0.4 && mz < S.minZ + 4); // State / Madison / rotunda
    if (!front) continue;
    const rot = Math.atan2(nx, nz);
    const box3 = (a, out, y, sa, sy, sn, color, opts) => B.obox(ax + tx * a + nx * out, y, az + tz * a + nz * out, sa, sy, sn, rot, color, opts);
    box3(L / 2, 0.15, (y0 + TOP) / 2, L + 0.06, TOP - y0, 0.3, IRON); // the iron skin
    box3(L / 2, 0.4, TOP + 0.12, L + 0.12, 0.24, 0.55, IRON); // cornice ledge
    const bays = Math.max(1, Math.round(L / 5.5)), bw = L / bays;
    for (let k = 0; k < bays; k++) {
      const ac = (k + 0.5) * bw, w = Math.max(0.3, bw - (onArc ? 0.25 : 0.9));
      box3(ac, 0.32, y0 + 2.5, w, 3.0, 0.05, IRON_GLASS, { cast: false, lit: '#ffe2b0' }); // shop window / doors
      box3(ac, 0.32, 6.9, w, 3.0, 0.05, IRON_GLASS, { cast: false, lit: '#ffe2b0' }); // second-floor window
      if (!onArc) for (const y of [y0 + 2.5, 6.9]) box3(ac, 0.36, y, 0.1, 3.0, 0.06, IRON); // centre mullion
    }
    // ornament: two staggered rows in the spandrel band, one under the cornice, studs up each pier
    for (const [y, off] of [[4.75, 0], [5.15, 0.35], [9.05, 0.17]]) {
      for (let a = 0.35 + off; a < L - 0.2; a += 0.7) box3(a, 0.36, y, 0.3, 0.3, 0.14, IRON_ORN);
    }
    if (!onArc) for (let k = 0; k <= bays; k++) for (const y of [1.8, 3.4, 6.2, 7.8]) box3(k * bw, 0.36, y, 0.34, 0.34, 0.16, IRON_ORN);
  }
}
