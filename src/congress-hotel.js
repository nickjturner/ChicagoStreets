// congress-hotel.js — the Congress Plaza Hotel, 520 S Michigan Ave (OSM way 147077307): it stays an ordinary OSM
// building; this adds what reads from the street. The guests' layby is cut out of the Michigan walk in the bake
// (fetch-chicago.js LAYBYS 'congress', a deep street-parking bay: street-parking.js parks a hotel car or two in it),
// and over the walk behind it hangs the hotel's long maroon canopy: a deep fascia with a gold line round it, a pale
// soffit with downlights (lit after dark, with their light on the walk), held off the wall by tie rods. Under it,
// the entrance: stone piers either side of bronze-framed glass doors, warm-lit inside after dark. The fascia carries
// no lettering (no real branding). Merged into the static city (no draw calls), no collider (it hangs 4 m up), on
// the shop fronts' overhang list (no scaffold through it) and kept clear of lamps and props. About 380 triangles, a quarter of them the night light pools.
import * as THREE from 'three';
import { SLAB_H, inRing } from './mapData.js';
import { place } from './builder.js';

export const CONGRESS_ID = 147077307;
const LEN = 18; // m: the canopy along the front
const SOFFIT = SLAB_H + 3.9, FASCIA = 0.95; // its underside over the walk, and its depth
const KERB_GAP = 0.3; // how far short of the layby's curb it stops
const MAROON = '#7a2233', GOLD = '#c9a24e', SOFFIT_C = '#eee5d3', ROD = '#2c2a2e';
const STONE = '#d6ccbb', BRONZE = '#6b4f2e', GLASS = '#2a2f38', GLASS_LIT = '#ffd9a0';
const POOL_DISC = new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2);
const _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0), _z = new THREE.Vector3();

/** The longest ring edge looking most along (dx, dz), outward: { ax, az, bx, bz, nx, nz, L }, or null. */
function wallFacing(ring, dx, dz) {
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
    if (L < 12) continue;
    let nx = (bz - az) / L, nz = -(bx - ax) / L;
    if (inRing((ax + bx) / 2 + nx * 0.3, (az + bz) / 2 + nz * 0.3, ring)) { nx = -nx; nz = -nz; }
    if (nx * dx + nz * dz < 0.9 || (best && best.L > L)) continue;
    best = { ax, az, bx, bz, nx, nz, L };
  }
  return best;
}

/**
 * Hang the canopy and build the entrance (once the buildings are built and the shop fronts planned, before the
 * furniture: its stretch of walk is kept clear). Returns { x, z, nx, nz, layby } — the doors' spot on the wall and
 * the layby's middle at the curb — or null if the building isn't on the map.
 */
export function buildCongressHotel(ctx) {
  const { B, map } = ctx;
  const b = map.buildings.find((q) => q.id === CONGRESS_ID);
  const w = b && wallFacing(b.arc?.g ?? b.o, 1, 0); // the Michigan front (at street level: the Congress side's arcade is cut out of it)
  if (!w) return null;
  // t runs along the front from its Congress (north) end, n out over the walk
  const [sx, sz, ex, ez] = w.az < w.bz ? [w.ax, w.az, w.bx, w.bz] : [w.bx, w.bz, w.ax, w.az];
  const tx = (ex - sx) / w.L, tz = (ez - sz) / w.L, nx = w.nx, nz = w.nz;
  const T = (x, z) => (x - sx) * tx + (z - sz) * tz, N = (x, z) => (x - sx) * nx + (z - sz) * nz;
  // the layby (the bake's): its middle along the front, and its curb's distance out from the wall (without it, a
  // canopy of the usual reach where the real guest drive is, a third of the way down from Congress)
  const st = (map.kerbStrips ?? []).find((s) => s.layby === 'congress');
  let mid = w.L * 0.32, reach = 4.2, curb = null;
  if (st) {
    const p = {};
    st.line.sample(st.line.length / 2, p);
    const ox = -p.dz * st.sd, oz = p.dx * st.sd; // out of the road, toward the wall
    const cx = p.x + ox * st.d, cz = p.z + oz * st.d; // the layby's curb, halfway along
    mid = T(cx, cz);
    reach = Math.max(3, N(cx, cz) - KERB_GAP);
    curb = { x: cx, z: cz };
  }
  const P = (t, n) => [sx + tx * t + nx * n, sz + tz * t + nz * n];
  _x.set(tx, 0, tz);
  _z.set(nx, 0, nz);
  if (_x.clone().cross(_y).dot(_z) < 0) _x.negate(); // (keep the basis right-handed: a box is symmetric along t)
  // a box in the front's frame: centre (t, y, n), size (st, sy, sn)
  const box = (t, y, n, lt, ly, ln, color, opts) => {
    const [x, z] = P(t, n);
    B.mbox(_m.makeBasis(_x, _y, _z).setPosition(x, y, z), lt, ly, ln, color, { size: LEN, ...opts });
  };
  // a rectangle facing out of the front (+n), t0..t1 along it, y0..y1 up, n out
  const front = (t0, t1, y0, y1, n, color, opts) => {
    const [ax, az] = P(t0, n), [bx, bz] = P(t1, n);
    B.face([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], [nx, 0, nz], color, opts);
  };
  // a rectangle facing along the front (s = ±1: toward Harrison / Congress), n0..n1 out, y0..y1 up, at t
  const side = (t, s, n0, n1, y0, y1, color, opts) => {
    const [ax, az] = P(t, n0), [bx, bz] = P(t, n1);
    B.face([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], [tx * s, 0, tz * s], color, opts);
  };
  const h = LEN / 2, t0 = mid - h, t1 = mid + h, top = SOFFIT + FASCIA;

  // --- the canopy: the maroon box, a gold line round its fascia, the pale soffit and its downlights --------------
  box(mid, SOFFIT + FASCIA / 2, reach / 2 + 0.05, LEN, FASCIA, reach - 0.1, MAROON);
  for (const y of [SOFFIT + 0.14, top - 0.14]) {
    front(t0, t1, y - 0.03, y + 0.03, reach + 0.012, GOLD, { cast: false });
    side(t0, -1, 0.05, reach, y - 0.03, y + 0.03, GOLD, { cast: false });
    side(t1, 1, 0.05, reach, y - 0.03, y + 0.03, GOLD, { cast: false });
  }
  const down = (ta, tb, na, nb, y, color, opts) => {
    const [ax, az] = P(ta, na), [bx, bz] = P(tb, na), [cx, cz] = P(tb, nb), [dx, dz] = P(ta, nb);
    B.face([ax, y, az], [bx, y, bz], [cx, y, cz], [dx, y, dz], [0, -1, 0], color, opts);
  };
  down(t0 + 0.08, t1 - 0.08, 0.13, reach - 0.08, SOFFIT - 0.01, SOFFIT_C, { cast: false });
  const nL = Math.round(LEN / 3);
  for (let i = 0; i < nL; i++) {
    const t = t0 + (LEN * (i + 0.5)) / nL;
    for (const n of [reach * 0.3, reach * 0.72]) down(t - 0.3, t + 0.3, n - 0.3, n + 0.3, SOFFIT - 0.02, '#f4f1e6', { cast: false, lit: '#fff6d8' });
    const [qx, qz] = P(t, reach * 0.5); // (their light on the walk after dark)
    B.geometry(POOL_DISC, place(qx, SLAB_H + 0.04, qz, 2.6, 1, 2.6), '#17150e', { pool: true });
  }
  // the tie rods, from the wall two storeys up to the fascia's outer top edge
  for (const t of [t0 + 1.2, mid - LEN / 6, mid + LEN / 6, t1 - 1.2]) {
    const [ax, az] = P(t, 0.1), [bx, bz] = P(t, reach - 0.35);
    B.beam(ax, top + 3.1, az, bx, top - 0.05, bz, 0.07, ROD, { size: LEN });
    box(t, top + 3.1, 0.06, 0.28, 0.4, 0.12, ROD); // (its plate on the wall)
  }

  // --- the entrance under it: stone piers, bronze-framed glass doors, a transom; warm inside after dark --------
  const DW = 7.2, dh = SLAB_H + 3.05, d0 = mid - DW / 2, d1 = mid + DW / 2;
  front(d0, d1, SLAB_H, dh, 0.03, GLASS, { lit: GLASS_LIT });
  for (const t of [d0 - 0.35, d1 + 0.35]) box(t, (SLAB_H + SOFFIT) / 2, 0.14, 0.7, SOFFIT - SLAB_H, 0.28, STONE);
  box(mid, dh + 0.12, 0.08, DW, 0.24, 0.16, BRONZE); // the transom bar
  front(d0, d1, dh + 0.24, SOFFIT - 0.05, 0.04, GLASS, { lit: '#e8b878' }); // the transom light
  for (let k = 0; k <= 6; k++) box(d0 + (DW * k) / 6, (SLAB_H + dh) / 2, 0.08, 0.12, dh - SLAB_H, 0.16, BRONZE); // the door frames
  box(mid, SLAB_H + 0.06, 0.6, DW + 1.4, 0.12, 1.2, '#b9b2a6', { cast: false }); // a stone step across the doors

  // --- what the rest of the city has to know ---------------------------------------------------------------------
  const corners = [P(t0, 0), P(t1, 0), P(t1, reach), P(t0, reach)];
  // no lamp, hydrant, tree or prop under it or hard by its ends (the layby beyond the curb stays open)
  ctx.keepClear.push({ poly: [P(t0 - 2, 0), P(t1 + 2, 0), P(t1 + 2, reach + KERB_GAP - 0.05), P(t0 - 2, reach + KERB_GAP - 0.05)] });
  ctx.shopfronts?.take(P(t0 - 0.5, 0), P(t1 + 0.5, 0)); // (no shop front across the entrance)
  const [cx, cz] = P(mid, reach / 2);
  ctx.shopfronts?.overhangs.push({ x: cx, z: cz, r: h }); // (no construction scaffold up through it)
  const xs = corners.map((p) => p[0]), zs = corners.map((p) => p[1]);
  ctx.overheads.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: SOFFIT, maxY: top, minZ: Math.min(...zs), maxZ: Math.max(...zs) }); // (the car's outline shows under it)
  const [dx, dz] = P(mid, 0);
  return { x: dx, z: dz, nx, nz, layby: curb };
}
