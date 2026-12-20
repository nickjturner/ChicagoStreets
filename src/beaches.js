// beaches.js — sand on the lake (user, 2026-12-12): Oak Street Beach in the bend of the shore north of Oak St, Ohio
// Street Beach round the cove between Lake Shore Drive and the Olive Park breakwater, and 12th Street Beach along
// Northerly Island's open-lake side, from the bake's map.beaches (a waterline and a back line, paired point for point). The sand lies level along a dry berm under a low concrete wall, then slopes down
// into the lake, darker where it is wet, with a line of foam at the water's edge. The wall stands along the back,
// a low parapet from the park side, and the whole crescent is a collider: no car gets onto the sand (the free
// driver's raster blocks it too). The summer beach days (beachgoers, parasols, lifeguards …) are park-events.js's.
// Static geometry through the shared builder; no lights, no new materials.
import { SLAB_H, WATER_Y } from './mapData.js';
import { WINTER } from './calendar.js';

export const BEACH_BERM = -1.3; // the dry sand along the wall (street level 0): the wall stands ~2 m proud of it
const SLOPE = 0.12; // the foreshore's fall toward the water
// (December–February: snow on the dry sand, like the rest of the city)
const SAND = WINTER ? '#e9ecf3' : '#efdcb0', SAND_MID = WINTER ? '#dde1ea' : '#e7d1a0', SAND_WET = '#cdb07c', FOAM = '#f3fbff', WALL = '#d1cbc0', COPING = '#e8e3d9';
const WALL_TOP = SLAB_H + 0.75; // knee-high from the park side
// the sand's cross-section: distances in from the waterline (negative: under the water), each capped at the wall
const COLS = [-4, -0.6, 0, 1.2, 3, 6, 10, 15, 21, 27, (BEACH_BERM - WATER_Y - 0.08) / SLOPE, 36, 44, 52, 60];

/** Sand height `d` m in from the waterline (negative: under the water). */
export const sandY = (d) => Math.min(BEACH_BERM, WATER_Y + 0.08 + SLOPE * d);

/**
 * A beach's frame: per sample of the waterline its point, the unit normal in toward the wall, the shore tangent,
 * the depth to the wall `w` and the distance along the shore `s`; `at(k, d)` = [x, z] `d` m in from sample k
 * (k fractional), `ring` = the whole crescent's outline.
 */
export function beachFrame(b) {
  const S = b.shore, K = b.back, m = S.length - 1;
  // which way is inland: the widest sample's waterline → wall
  let wi = 0;
  S.forEach(([x, z], k) => { if (Math.hypot(K[k][0] - x, K[k][1] - z) > Math.hypot(K[wi][0] - S[wi][0], K[wi][1] - S[wi][1])) wi = k; });
  const ref = [K[wi][0] - S[wi][0], K[wi][1] - S[wi][1]];
  let s = 0;
  const rows = S.map(([x, z], k) => {
    const a = S[Math.max(0, k - 2)], c = S[Math.min(m, k + 2)], tl = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
    const tx = (c[0] - a[0]) / tl, tz = (c[1] - a[1]) / tl;
    const w = Math.hypot(K[k][0] - x, K[k][1] - z);
    let nx = w > 0.5 ? (K[k][0] - x) / w : -tz, nz = w > 0.5 ? (K[k][1] - z) / w : tx;
    if (w <= 0.5 && nx * ref[0] + nz * ref[1] < 0) { nx = -nx; nz = -nz; }
    if (k) s += Math.hypot(x - S[k - 1][0], z - S[k - 1][1]);
    return { x, z, nx, nz, tx, tz, w, s };
  });
  const at = (k, d) => {
    const i = Math.max(0, Math.min(m - 1, Math.floor(k))), f = Math.max(0, Math.min(1, k - i)), A = rows[i], B = rows[i + 1];
    const x = A.x + (B.x - A.x) * f, z = A.z + (B.z - A.z) * f;
    let nx = A.nx + (B.nx - A.nx) * f, nz = A.nz + (B.nz - A.nz) * f;
    const L = Math.hypot(nx, nz) || 1;
    nx /= L; nz /= L;
    return [x + nx * d, z + nz * d];
  };
  const wAt = (k) => { const i = Math.max(0, Math.min(m - 1, Math.floor(k))), f = Math.max(0, Math.min(1, k - i)); return rows[i].w + (rows[i + 1].w - rows[i].w) * f; };
  return { name: b.name, rows, m, at, wAt, ring: [...S, ...K.slice().reverse()], back: K, length: s };
}

export function buildBeaches(ctx) {
  const { map, B, world, keepClear } = ctx;
  ctx.beaches = [];
  for (const b of map.beaches ?? []) {
    if (!(b.shore?.length > 3) || b.shore.length !== b.back?.length) continue;
    const F = beachFrame(b), { rows, m } = F;
    // the sand: rows along the shore, columns at fixed distances in from the waterline (stopping at the wall)
    const cols = rows.map((r) => [...new Set(COLS.map((d) => Math.min(d, r.w)))]);
    const P = (k, d) => { const [x, z] = F.at(k, d); return [x, sandY(d), z]; };
    for (let k = 0; k < m; k++) {
      const ca = cols[k], cb = cols[k + 1], n = Math.max(ca.length, cb.length);
      for (let j = 0; j < n - 1; j++) {
        const a0 = ca[Math.min(j, ca.length - 1)], a1 = ca[Math.min(j + 1, ca.length - 1)];
        const b0 = cb[Math.min(j, cb.length - 1)], b1 = cb[Math.min(j + 1, cb.length - 1)];
        if (a1 - a0 < 0.05 && b1 - b0 < 0.05) continue;
        const p0 = P(k, a0), p1 = P(k + 1, b0), p2 = P(k + 1, b1), p3 = P(k, a1);
        const ux = p2[0] - p0[0], uy = p2[1] - p0[1], uz = p2[2] - p0[2], vx = p3[0] - p1[0], vy = p3[1] - p1[1], vz = p3[2] - p1[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const L = Math.hypot(nx, ny, nz) || 1;
        if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
        const mid = (a0 + a1 + b0 + b1) / 4;
        B.face(p0, p1, p2, p3, [nx / L, ny / L, nz / L], mid < 2 ? SAND_WET : mid < 7 ? SAND_MID : SAND, { receive: true });
      }
    }
    // a line of foam where the sand runs under the water
    const foam = [];
    for (let k = 0; k <= m; k++) { const [x, z] = F.at(k, -0.8); foam.push(x, z); }
    B.sweep(foam, false, -0.55, 0.55, WATER_Y + 0.04, WATER_Y + 0.04, FOAM, { cast: false, sides: false });
    // the wall along the back: down past the sand into the lake at its ends, a pale coping on top
    const wall = F.back.flat();
    B.sweep(wall, false, -0.28, 0.28, WATER_Y - 0.6, WALL_TOP, WALL);
    B.sweep(wall, false, -0.34, 0.34, WALL_TOP, WALL_TOP + 0.08, COPING, { cast: false });
    world.addPolygon(F.ring); // (the whole crescent: cars stop at the wall)
    keepClear.push({ poly: F.ring }); // no trees, lamps or props on the sand
    ctx.beaches.push(F);
  }
  return ctx.beaches.length;
}

/** How far in from the waterline the wall stands at the point of a beach's shore nearest (x, z) (0: no beach there). */
export function beachDepthNear(beaches, x, z, r = 6) {
  let best = 0, bd = r;
  for (const F of beaches ?? []) for (const q of F.rows) {
    const d = Math.hypot(q.x - x, q.z - z);
    if (d < bd) { bd = d; best = q.w; }
  }
  return best;
}
