// collision.js — fast 2D (XZ-plane) collision against static footprints.
// Boxes (AABB), circles and arbitrary polygons (for future OSM footprints) live in a
// uniform spatial hash; dynamic bodies are approximated by a chain of circles, which
// slide cleanly along walls and round off corners so nothing ever snags.
import { inRing } from './ring.js';

const cellKey = (ix, iz) => ((ix + 4096) << 13) | (iz + 4096);

class SpatialHash {
  constructor(cell) {
    this.cell = cell;
    this.map = new Map();
    this.stamp = 1;
  }
  insert(item) {
    const c = this.cell;
    const ix0 = Math.floor(item.minX / c), ix1 = Math.floor(item.maxX / c);
    const iz0 = Math.floor(item.minZ / c), iz1 = Math.floor(item.maxZ / c);
    item._s = 0;
    for (let ix = ix0; ix <= ix1; ix++)
      for (let iz = iz0; iz <= iz1; iz++) {
        const k = cellKey(ix, iz);
        let list = this.map.get(k);
        if (!list) this.map.set(k, (list = []));
        list.push(item);
      }
  }
  query(minX, minZ, maxX, maxZ, out) {
    out.length = 0;
    const s = ++this.stamp;
    const c = this.cell;
    const ix0 = Math.floor(minX / c), ix1 = Math.floor(maxX / c);
    const iz0 = Math.floor(minZ / c), iz1 = Math.floor(maxZ / c);
    for (let ix = ix0; ix <= ix1; ix++)
      for (let iz = iz0; iz <= iz1; iz++) {
        const list = this.map.get(cellKey(ix, iz));
        if (!list) continue;
        for (const it of list) {
          if (it._s === s) continue;
          it._s = s;
          if (it.maxX < minX || it.minX > maxX || it.maxZ < minZ || it.minZ > maxZ) continue;
          out.push(it);
        }
      }
    return out;
  }
  remove(item) {
    const c = this.cell;
    for (let ix = Math.floor(item.minX / c); ix <= Math.floor(item.maxX / c); ix++)
      for (let iz = Math.floor(item.minZ / c); iz <= Math.floor(item.maxZ / c); iz++) {
        const k = cellKey(ix, iz), list = this.map.get(k), i = list ? list.indexOf(item) : -1;
        if (i < 0) continue;
        list.splice(i, 1);
        if (!list.length) this.map.delete(k);
      }
  }
}

const BOX = 0, CIRCLE = 1, POLY = 2;

export class CollisionWorld {
  constructor(cell = 24) {
    this.hash = new SpatialHash(cell);
    this.count = 0;
    this._tmp = [];
  }

  addBox(minX, minZ, maxX, maxZ, tag = null) {
    if (maxX < minX) [minX, maxX] = [maxX, minX];
    if (maxZ < minZ) [minZ, maxZ] = [maxZ, minZ];
    const it = { type: BOX, minX, minZ, maxX, maxZ, tag };
    this.hash.insert(it);
    this.count++;
    return it; // set it.off = true to switch a collider off (spawned / seasonal props)
  }

  addCircle(x, z, r, tag = null) {
    const it = { type: CIRCLE, x, z, r, minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, tag };
    this.hash.insert(it);
    this.count++;
    return it;
  }

  /** Closed polygon footprint, points as [[x,z],...] (ready for OSM building outlines). */
  addPolygon(points, tag = null) {
    // drop repeated / closing duplicate vertices so there are no zero-length edges
    points = points.filter((p, i) => {
      const q = points[(i + points.length - 1) % points.length];
      return Math.abs(p[0] - q[0]) > 1e-3 || Math.abs(p[1] - q[1]) > 1e-3;
    });
    if (points.length < 3) return null;
    const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
    const it = {
      type: POLY, pts: points, tag,
      minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs),
    };
    this.hash.insert(it);
    this.count++;
    return it;
  }

  /** Take a collider out of the world for good (one made for a while: a shoved parked car's rest pose). */
  remove(it) {
    if (!it) return;
    this.hash.remove(it);
    this.count--;
  }

  /**
   * True if the segment (ax, az) → (bx, bz) crosses the outline of any polygon collider passing `filter` — e.g. a
   * boundary wall (`it.wall`): is a spot on the far side of it from a street?
   */
  crosses(ax, az, bx, bz, filter) {
    const list = this.hash.query(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), this._cross ?? (this._cross = []));
    const rx = bx - ax, rz = bz - az;
    for (const it of list) {
      if (it.type !== POLY || it.off || !filter(it)) continue;
      const p = it.pts;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        const sx = p[i][0] - p[j][0], sz = p[i][1] - p[j][1], den = rx * sz - rz * sx;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((p[j][0] - ax) * sz - (p[j][1] - az) * sx) / den, u = ((p[j][0] - ax) * rz - (p[j][1] - az) * rx) / den;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true;
      }
    }
    return false;
  }

  /** True if a circle at (x,z) would touch any collider (used to place props on free ground). */
  hits(x, z, r) {
    const res = this.resolveCircle(x, z, r, this._probe || (this._probe = {}));
    return res.hit;
  }

  /** The colliders whose bounds come within a circle (switched-off ones included). Reused array. */
  near(x, z, r) {
    return this.hash.query(x - r, z - r, x + r, z + r, this._near ?? (this._near = []));
  }

  /**
   * Push a circle out of every overlapping collider.
   * Writes the corrected centre plus the accumulated contact normal into `out` (and `item`: the collider it
   * went deepest into).
   */
  resolveCircle(x, z, r, out, filter = null) {
    let nxSum = 0, nzSum = 0, hit = false, maxDepth = 0, deepest = null;
    const list = this.hash.query(x - r, z - r, x + r, z + r, this._tmp);
    for (let pass = 0; pass < 3; pass++) { // 3 passes settle concave building corners
      for (const it of list) {
        if (it.off || (filter && !filter(it))) continue;
        let nx = 0, nz = 0, depth = 0;
        if (it.type === BOX) {
          const cx = Math.max(it.minX, Math.min(x, it.maxX));
          const cz = Math.max(it.minZ, Math.min(z, it.maxZ));
          const dx = x - cx, dz = z - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 > r * r) continue;
          if (d2 > 1e-10) {
            const d = Math.sqrt(d2);
            nx = dx / d; nz = dz / d; depth = r - d;
          } else {
            // centre inside the box: leave through the nearest face
            const l = x - it.minX, rr = it.maxX - x, t = z - it.minZ, b = it.maxZ - z;
            const m = Math.min(l, rr, t, b);
            if (m === l) { nx = -1; depth = l + r; }
            else if (m === rr) { nx = 1; depth = rr + r; }
            else if (m === t) { nz = -1; depth = t + r; }
            else { nz = 1; depth = b + r; }
          }
        } else if (it.type === CIRCLE) {
          const dx = x - it.x, dz = z - it.z;
          const rs = r + it.r;
          const d2 = dx * dx + dz * dz;
          if (d2 > rs * rs) continue;
          const d = Math.sqrt(d2) || 1e-5;
          nx = dx / d; nz = dz / d; depth = rs - d;
        } else {
          const res = circleVsPolygon(x, z, r, it.pts);
          if (!res) continue;
          nx = res.nx; nz = res.nz; depth = res.depth;
        }
        if (depth <= 0) continue;
        x += nx * depth;
        z += nz * depth;
        nxSum += nx * depth;
        nzSum += nz * depth;
        if (depth > maxDepth) { maxDepth = depth; deepest = it; }
        hit = true;
      }
      if (!hit) break;
    }
    const nl = Math.hypot(nxSum, nzSum) || 1;
    out.x = x;
    out.z = z;
    out.nx = nxSum / nl;
    out.nz = nzSum / nl;
    out.hit = hit;
    out.depth = maxDepth;
    out.item = deepest;
    return out;
  }
}

function circleVsPolygon(x, z, r, pts) {
  let best = Infinity, bx = 0, bz = 0;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const ax = pts[j][0], az = pts[j][1], cx = pts[i][0], cz = pts[i][1];
    if (az > z !== cz > z && x < ((ax - cx) * (z - cz)) / (az - cz) + cx) inside = !inside;
    const ex = cx - ax, ez = cz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    const px = ax + ex * t, pz = az + ez * t;
    const d2 = (x - px) ** 2 + (z - pz) ** 2;
    if (d2 < best) { best = d2; bx = px; bz = pz; }
  }
  const d = Math.sqrt(best);
  if (!inside && d > r) return null;
  let nx = x - bx, nz = z - bz;
  const l = Math.hypot(nx, nz) || 1;
  nx /= l; nz /= l;
  if (inside) return { nx: -nx, nz: -nz, depth: d + r };
  return { nx, nz, depth: r - d };
}


/** Ground height lookup (raised sidewalks, park lawns, bridge walkways) for ride height & prop placement. */
export class SurfaceMap {
  constructor(cell = 32) {
    this.hash = new SpatialHash(cell);
    this._tmp = [];
  }
  addRect(x0, z0, x1, z1, h) {
    this.hash.insert({ minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1), h });
  }
  /** Polygon {outer, holes} at height h. */
  addPolygon(poly, h) {
    const xs = poly.outer.map((p) => p[0]), zs = poly.outer.map((p) => p[1]);
    this.hash.insert({ minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), h, poly });
  }
  /**
   * A sloped strip from (ax, az) at height ya to (bx, bz) at yb, half-width hw — an underpass floor or a
   * ramp dipping below the street. Strips override the flat heights and may be negative.
   */
  addSlope(ax, az, bx, bz, hw, ya, yb, ring = null, cover = null) {
    const L = Math.hypot(bx - ax, bz - az) || 1, pad = hw + 0.4;
    this.hash.insert({
      minX: Math.min(ax, bx) - pad, maxX: Math.max(ax, bx) + pad, minZ: Math.min(az, bz) - pad, maxZ: Math.max(az, bz) + pad,
      // ring: clip to a pit outline; cover: (x, z) => true where a street-level lid is built over the floor
      h: -Infinity, slope: { ax, az, ux: (bx - ax) / L, uz: (bz - az) / L, L, hw, ya, yb, ring, cover },
    });
  }
  /**
   * Height above street grade at (x, z). Where a sunk street runs under a cover (Grand under Michigan) there are two:
   * the street-level cover on top, or with `below` the tunnel floor underneath.
   */
  heightAt(x, z, below = false) {
    const list = this.hash.query(x, z, x, z, this._tmp);
    for (const it of list) {
      const q = it.slope;
      if (!q) continue;
      const a = (x - q.ax) * q.ux + (z - q.az) * q.uz;
      if (a < -0.3 || a > q.L + 0.3 || Math.abs((z - q.az) * q.ux - (x - q.ax) * q.uz) > q.hw) continue;
      if (q.ring && !inRing(x, z, q.ring)) continue;
      if (!below && q.cover?.(x, z)) continue;
      return q.ya + (q.yb - q.ya) * Math.max(0, Math.min(1, a / q.L));
    }
    let h = 0;
    for (const it of list) {
      if (it.h <= h) continue;
      if (it.poly && !(inRing(x, z, it.poly.outer) && !it.poly.holes.some((r) => inRing(x, z, r)))) continue;
      h = it.h;
    }
    return h;
  }
}

/** Segment-vs-AABB (slab test) used for camera occlusion checks. */
export function segmentHitsBox(ax, ay, az, bx, by, bz, box) {
  let t0 = 0, t1 = 1;
  const d = [bx - ax, by - ay, bz - az];
  const o = [ax, ay, az];
  const mn = [box.minX, box.minY, box.minZ];
  const mx = [box.maxX, box.maxY, box.maxZ];
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-9) {
      if (o[k] < mn[k] || o[k] > mx[k]) return false;
    } else {
      let ta = (mn[k] - o[k]) / d[k], tb = (mx[k] - o[k]) / d[k];
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta);
      t1 = Math.min(t1, tb);
      if (t0 > t1) return false;
    }
  }
  return true;
}
