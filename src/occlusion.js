// occlusion.js — what the buildings hide. The Loop is a grid of solid blocks: from the street, most of the city is
// behind the first wall, yet the frustum and the fog (draw-distance.js) would still send all of it to the GPU — the
// Christkindlmarket drawn from Michigan Ave, the whole Loop behind the Michigan streetwall. Phones choke on it.
//
// The city is extruded footprints, so this is a 2.5D test:
//   • grid (once, at load): every solid block standing on the street (builder.js `solids`: the prisms
//     StaticBuilder.building draws from street level) scanline-filled into a height map of CELL m squares. A grid point
//     takes the tallest block over it; a square counts as solid only up to the lowest of its four corners, so it
//     is covered wherever it claims to be (a shared party wall closes, an alley as wide as a square stays open).
//   • sweep (per frame): rays fanned across the view at BIN steps march the grid outward from the camera, each
//     keeping the steepest building top it has passed (its skyline), read off at the STOPS distances. A square
//     only counts for the stops past where the ray leaves it.
//   • test: a piece (its world box) is hidden when its top, seen from its nearest point, stays under the skyline
//     of every bin it spans, counting only the buildings wholly in front of it. A bin's skyline is the lower of
//     its two edge rays. Anything off the fan, over the camera, or nearer than the first stop is never hidden.
// Conservative throughout: a missed occluder only means something hidden gets drawn.
const CELL = 4; // m: the height map's squares
const BIN = (0.3 * Math.PI) / 180; // rad between rays
const STOPS = [16, 24, 36, 52, 75, 105, 145, 200, 270, 360, 480, 640, 850, 1120, 1500, 2000, 2700]; // m
const S = STOPS.length;
const NEAR = 6; // m: squares this close to the camera never occlude (it can graze a wall)
const SPAN = (85 * Math.PI) / 180; // the widest the fan opens either side of the view's centre
const LIFT = 0.5; // m: a piece's top counts this much higher (a margin on the skyline)
const EYE_MIN = 0.3; // m: an eye lower than this over the ground counts as below the street
const SHIFT = 4, BLOCK = 1 << SHIFT; // squares to a side of a block of the coarse map
const MAX_Y = 600; // m: nothing in the city stands taller (a ray whose skyline clears this can stop early)

/**
 * The height map of the solid blocks. solids: [{ o: [[x, z]…] outline, y1: top over its ground }];
 * groundAt(x, z): the ground under it (a block stands on the lowest ground under its corners).
 */
export function buildOcclusionGrid(solids, bounds, groundAt) {
  const x0 = Math.floor(bounds.minX / CELL) * CELL - CELL, z0 = Math.floor(bounds.minZ / CELL) * CELL - CELL;
  const nx = Math.ceil((bounds.maxX - x0) / CELL) + 1, nz = Math.ceil((bounds.maxZ - z0) / CELL) + 1;
  const W = nx + 1, pts = new Float32Array(W * (nz + 1)); // grid points: the tallest top over each (0: none)
  const xs = [];
  for (const { o, y1 } of solids) {
    let bz0 = Infinity, bz1 = -Infinity, base = Infinity;
    for (const [x, z] of o) { bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z); base = Math.min(base, groundAt(x, z)); }
    const top = base + y1;
    if (!(top > 0.5)) continue;
    // scanline fill (even–odd, like ring.js inRing): each row of grid points between the outline's crossings
    const j0 = Math.max(0, Math.ceil((bz0 - z0) / CELL)), j1 = Math.min(nz, Math.floor((bz1 - z0) / CELL));
    for (let j = j0; j <= j1; j++) {
      const z = z0 + j * CELL;
      xs.length = 0;
      for (let e = 0, n = o.length, f = n - 1; e < n; f = e++) {
        const [xa, za] = o[e], [xb, zb] = o[f];
        if (za > z !== zb > z) xs.push(((xb - xa) * (z - za)) / (zb - za) + xa);
      }
      xs.sort((p, q) => p - q);
      for (let c = 0; c + 1 < xs.length; c += 2) {
        const i0 = Math.max(0, Math.ceil((xs[c] - x0) / CELL)), i1 = Math.min(nx, Math.ceil((xs[c + 1] - x0) / CELL) - 1);
        for (let i = i0, k = j * W + i0; i <= i1; i++, k++) if (pts[k] < top) pts[k] = top;
      }
    }
  }
  const top = new Uint16Array(nx * nz); // dm: each square's solid top (the lowest of its corners), 0: open
  let maxTop = 0, solid = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * W + i, t = Math.min(pts[k], pts[k + 1], pts[k + W], pts[k + W + 1]);
    if (t > 0) { top[j * nx + i] = Math.min(65535, Math.floor(t * 10)); solid++; if (t > maxTop) maxTop = t; }
  }
  // (and the tallest over each block of 16 × 16 squares: a ray goes straight past a block that can't raise its skyline)
  const bx = Math.ceil(nx / BLOCK), high = new Uint16Array(bx * Math.ceil(nz / BLOCK));
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const b = (j >> SHIFT) * bx + (i >> SHIFT), t = top[j * nx + i];
    if (t > high[b]) high[b] = t;
  }
  return { x0, z0, nx, nz, cell: CELL, top, high, bx, maxTop, solid };
}

export class Occlusion {
  /** grid: buildOcclusionGrid's; groundAt(x, z): the ground's height (it isn't at 0 everywhere: terrain.js). */
  constructor(grid, groundAt) {
    this.g = grid;
    this.groundAt = groundAt;
    this.enabled = true;
    this.ready = false;
    this.hor = new Float32Array(0); // per ray × stop: the steepest building top (rise / run) passed by that stop
    this.cx = this.cy = this.cz = 0;
    this.yaw = 0;
    this.half = 0; // rad: the fan's reach either side of yaw
    this.bins = 0;
  }

  /** Sweep the skyline from the camera (world matrix and projection current), out to `far` m. */
  update(camera, far = 2700) {
    this.ready = false;
    if (!this.enabled || !this.g) return;
    const e = camera.matrixWorld.elements, cy = e[13];
    // below the street (a tunnel, a ramp down) the blocks don't stand on what it sees. By the ground under the camera,
    // not a fixed height: the streets dip below 0, and a low camera there drew the whole city (3M triangles for 0.8M)
    if (cy < this.groundAt(e[12], e[14]) + EYE_MIN) return;
    this.cx = e[12]; this.cy = cy; this.cz = e[14];
    const yaw = Math.atan2(-e[8], -e[10]);
    // the fan covers the view: the four corners of the far plane, as bearings either side of where it looks
    const inv = camera.projectionMatrixInverse.elements;
    let half = 0;
    for (const [px, py] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      // view-space direction of the corner (unproject the far-plane point), then to world
      const w = inv[3] * px + inv[7] * py + inv[11] + inv[15];
      const vx = (inv[0] * px + inv[4] * py + inv[8] + inv[12]) / w, vy = (inv[1] * px + inv[5] * py + inv[9] + inv[13]) / w, vz = (inv[2] * px + inv[6] * py + inv[10] + inv[14]) / w;
      const dx = e[0] * vx + e[4] * vy + e[8] * vz, dz = e[2] * vx + e[6] * vy + e[10] * vz;
      if (dx * dx + dz * dz < 1e-9) { half = SPAN; break; } // (looking straight down: the whole fan)
      half = Math.max(half, Math.abs(wrap(Math.atan2(dx, dz) - yaw)));
    }
    half = Math.min(SPAN, half + 2 * BIN);
    const bins = Math.ceil((2 * half) / BIN), rays = bins + 1;
    if (this.hor.length < rays * S) this.hor = new Float32Array(rays * S * 2);
    this.yaw = yaw; this.half = half; this.bins = bins;
    const limit = Math.min(far, STOPS[S - 1]);
    for (let r = 0; r < rays; r++) this.march(yaw - half + r * BIN, r * S, limit);
    this.ready = true;
  }

  /** One ray: walk the height map from the camera along bearing `az`, writing the skyline at each stop. */
  march(az, base, limit) {
    const g = this.g, C = g.cell, nx = g.nx, nz = g.nz, top = g.top, hor = this.hor, cy = this.cy;
    const ux = Math.sin(az), uz = Math.cos(az);
    let i = Math.floor((this.cx - g.x0) / C), j = Math.floor((this.cz - g.z0) / C);
    const si = ux > 0 ? 1 : -1, sj = uz > 0 ? 1 : -1;
    const dX = ux !== 0 ? C / Math.abs(ux) : Infinity, dZ = uz !== 0 ? C / Math.abs(uz) : Infinity;
    let tX = ux !== 0 ? (g.x0 + (i + (ux > 0 ? 1 : 0)) * C - this.cx) / ux : Infinity;
    let tZ = uz !== 0 ? (g.z0 + (j + (uz > 0 ? 1 : 0)) * C - this.cz) / uz : Infinity;
    const reach = Math.max(1, MAX_Y - cy);
    let t0 = 0, run = -Infinity, k = 0, block = -1;
    const high = g.high, bx = g.bx, last = BLOCK - 1;
    while (t0 < limit && i >= 0 && j >= 0 && i < nx && j < nz) {
      const b = (j >> SHIFT) * bx + (i >> SHIFT);
      if (b !== block) {
        block = b;
        const H = high[b] * 0.1;
        if (H === 0 || (H > cy ? t0 > 0 && H - cy <= run * t0 : run >= 0)) { // nothing in this block rises above it: on to the next
          const ni = si > 0 ? last - (i & last) : i & last, nj = sj > 0 ? last - (j & last) : j & last;
          const eX = tX === Infinity ? Infinity : tX + ni * dX, eZ = tZ === Infinity ? Infinity : tZ + nj * dZ;
          if (eX < eZ) {
            i += si * (ni + 1); t0 = eX; tX = eX + dX;
            if (tZ <= t0) { const m = Math.floor((t0 - tZ) / dZ) + 1; j += sj * m; tZ += m * dZ; }
          } else {
            j += sj * (nj + 1); t0 = eZ; tZ = eZ + dZ;
            if (tX < t0) { const m = Math.ceil((t0 - tX) / dX); i += si * m; tX += m * dX; }
          }
          continue;
        }
      }
      const t1 = Math.min(tX, tZ);
      while (k < S && STOPS[k] < t1) hor[base + k++] = run; // (stops before this square leaves the ray: without it)
      const T = top[j * nx + i] * 0.1;
      if (T > 0 && t0 > NEAR) {
        const v = (T - cy) / (T > cy ? t0 : t1); // the steepest its top rises (or least it falls) across the square
        if (v > run) {
          run = v;
          if (run * t1 > reach) break; // nothing past here can rise above it
        }
      }
      if (tX < tZ) { i += si; t0 = tX; tX += dX; } else { j += sj; t0 = tZ; tZ += dZ; }
    }
    while (k < S) hor[base + k++] = run;
  }

  /** Is the world box {x0, x1, y1, z0, z1} hidden behind the buildings from the last sweep? */
  hidden(b) {
    if (!this.ready) return false;
    const cx = this.cx, cz = this.cz;
    const dx = cx < b.x0 ? b.x0 - cx : cx > b.x1 ? cx - b.x1 : 0, dz = cz < b.z0 ? b.z0 - cz : cz > b.z1 ? cz - b.z1 : 0;
    if (dx === 0 && dz === 0) return false; // (over it)
    const dn = Math.hypot(dx, dz);
    if (dn < STOPS[0]) return false;
    let k = S - 1;
    while (STOPS[k] > dn) k--;
    const rise = (b.y1 + LIFT - this.cy) / dn; // the steepest its top rises above the eye
    // its bearings: the four corners, either side of the view's centre (a box can't wrap behind the camera here:
    // the camera is outside it, and anything reaching past the fan's edge is left drawn)
    let lo = Infinity, hi = -Infinity;
    for (let c = 0; c < 4; c++) {
      const a = wrap(Math.atan2((c & 1 ? b.x1 : b.x0) - cx, (c & 2 ? b.z1 : b.z0) - cz) - this.yaw);
      if (a < lo) lo = a;
      if (a > hi) hi = a;
    }
    if (lo < -this.half || hi > this.half || hi - lo > Math.PI) return false;
    const b0 = Math.floor((lo + this.half) / BIN), b1 = Math.min(this.bins - 1, Math.floor((hi + this.half) / BIN));
    const hor = this.hor;
    for (let bin = b0; bin <= b1; bin++) {
      const h = Math.min(hor[bin * S + k], hor[(bin + 1) * S + k]);
      if (!(rise < h)) return false;
    }
    return true;
  }
}

function wrap(a) {
  return a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a;
}
