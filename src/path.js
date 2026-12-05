// path.js — tiny polyline/arc-length helpers shared by the L track, the train and traffic.

export class Polyline {
  /** @param {number[]|Float32Array} pts flat [x0,z0,x1,z1,...] */
  constructor(pts, closed = false) {
    this.p = pts;
    this.closed = closed;
    this.n = pts.length / 2;
    this.segs = closed ? this.n : this.n - 1;
    this.cum = new Float32Array(this.segs + 1);
    let acc = 0;
    for (let i = 0; i < this.segs; i++) {
      const j = (i + 1) % this.n;
      acc += Math.hypot(pts[j * 2] - pts[i * 2], pts[j * 2 + 1] - pts[i * 2 + 1]);
      this.cum[i + 1] = acc;
    }
    this.length = acc;
  }

  /** Position + unit tangent at arc length s (wraps if closed, clamps if open). */
  sample(s, out) {
    const L = this.length;
    if (this.closed) s = ((s % L) + L) % L;
    else s = Math.max(0, Math.min(L, s));
    let lo = 0, hi = this.segs - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.cum[mid] <= s) lo = mid;
      else hi = mid - 1;
    }
    const i = lo, j = (i + 1) % this.n;
    const p = this.p;
    const segLen = this.cum[i + 1] - this.cum[i] || 1e-6;
    const t = Math.min(1, Math.max(0, (s - this.cum[i]) / segLen));
    const ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
    out.x = ax + (bx - ax) * t;
    out.z = az + (bz - az) * t;
    out.dx = (bx - ax) / segLen;
    out.dz = (bz - az) / segLen;
    return out;
  }
}

/**
 * Closed, clockwise (as seen from above, +z = south) rounded rectangle.
 * `offset` grows the rectangle outward, keeping corner centres fixed.
 */
export function roundedRectPoints(rect, radius, offset = 0, step = 1.5) {
  const x0 = rect.x0 - offset, x1 = rect.x1 + offset, z0 = rect.z0 - offset, z1 = rect.z1 + offset;
  const r = radius + offset;
  const pts = [];
  const arc = (cx, cz, a0, a1) => {
    const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) * r) / step));
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      pts.push(cx + Math.cos(a) * r, cz + Math.sin(a) * r);
    }
  };
  arc(x1 - r, z0 + r, -Math.PI / 2, 0); // NE
  arc(x1 - r, z1 - r, 0, Math.PI / 2); // SE
  arc(x0 + r, z1 - r, Math.PI / 2, Math.PI); // SW
  arc(x0 + r, z0 + r, Math.PI, Math.PI * 1.5); // NW
  return pts;
}

/** Quadratic Bézier sampled to a flat point list. */
export function quadBezier(x0, z0, cx, cz, x1, z1, n = 10) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push(u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * z0 + 2 * u * t * cz + t * t * z1);
  }
  return pts;
}

/** Cubic Bézier sampled to a flat point list. */
export function cubicBezier(x0, z0, c1x, c1z, c2x, c2z, x1, z1, n = 14) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    pts.push(a * x0 + b * c1x + c * c2x + d * x1, a * z0 + b * c1z + c * c2z + d * z1);
  }
  return pts;
}

export function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function angleDiff(a, b) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Shift a polyline [[x,z]…] sideways (positive = right of travel) with mitred joints. */
export function offsetPolyline(pts, off) {
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    let nx = 0, nz = 0;
    for (const [a, b] of [[i - 1, i], [i, i + 1]]) {
      if (a < 0 || b >= n) continue;
      const dx = pts[b][0] - pts[a][0], dz = pts[b][1] - pts[a][1];
      const L = Math.hypot(dx, dz) || 1;
      nx += -dz / L;
      nz += dx / L;
    }
    const L = Math.hypot(nx, nz) || 1;
    nx /= L;
    nz /= L;
    let scale = 1; // mitre so parallel segments stay exactly `off` apart
    if (i > 0 && i < n - 1) {
      const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1];
      const Ls = Math.hypot(dx, dz) || 1;
      scale = 1 / Math.max(0.4, nx * (-dz / Ls) + nz * (dx / Ls));
    }
    out.push([pts[i][0] + nx * off * scale, pts[i][1] + nz * off * scale]);
  }
  return out;
}

/**
 * Round every corner of a polyline ([[x,z]…]) with a circular arc of `radius` (shrunk where the
 * neighbouring segments are short). Closed polylines are rounded at every vertex and returned
 * without repeating the first point.
 */
export function filletPolyline(pts, radius, closed = false, step = 2) {
  const n = pts.length;
  const out = [];
  if (n < 3) return pts.map((p) => [p[0], p[1]]);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (!closed && (i === 0 || i === n - 1)) { out.push([p[0], p[1]]); continue; }
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    let ux = p[0] - a[0], uz = p[1] - a[1], vx = b[0] - p[0], vz = b[1] - p[1];
    const lu = Math.hypot(ux, uz), lv = Math.hypot(vx, vz);
    if (lu < 1e-6 || lv < 1e-6) continue;
    ux /= lu; uz /= lu; vx /= lv; vz /= lv;
    const cross = ux * vz - uz * vx, dot = ux * vx + uz * vz;
    const theta = Math.atan2(Math.abs(cross), dot); // turn angle
    if (theta < 0.01) { out.push([p[0], p[1]]); continue; }
    const tan = Math.tan(theta / 2);
    const t = Math.min(radius * tan, 0.45 * lu, 0.45 * lv);
    const r = t / tan, s = Math.sign(cross);
    const t1x = p[0] - ux * t, t1z = p[1] - uz * t;
    const cx = t1x - s * uz * r, cz = t1z + s * ux * r;
    const a0 = Math.atan2(t1z - cz, t1x - cx);
    const m = Math.max(2, Math.ceil((theta * r) / step));
    for (let k = 0; k <= m; k++) {
      const ang = a0 + (s * theta * k) / m;
      out.push([cx + Math.cos(ang) * r, cz + Math.sin(ang) * r]);
    }
  }
  return out;
}
