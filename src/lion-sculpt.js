// lion-sculpt.js — the Art Institute lions' shapes (aic-lions.js places them): each a signed-distance model — ellipsoids
// and tapered limbs blended with smooth unions, the mane's locks cut into its surface — meshed by surface nets, its
// normals from the field's gradient (eased over the mesh), its verdigris painted per vertex. Pure: no page, no
// materials, so it runs in a worker (lion-worker.js) as well as on the page.
//
// A lion's frame: x forward, y up from the top of its bronze base, z to its right.
import * as THREE from 'three';

export const BASE_DROP = 0.18; // the bronze base's thickness under the paws (its underside sits on the pedestal)

// --- distance pieces (plain numbers: the field is sampled ~60k times a lion) ------------------------------------------
function ell(x, y, z, cx, cy, cz, rx, ry, rz) { // ellipsoid (iq's bound)
  const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
  const k0 = Math.sqrt(px * px + py * py + pz * pz);
  const qx = px / rx, qy = py / ry, qz = pz / rz, k1 = Math.sqrt(qx * qx + qy * qy + qz * qz);
  return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}
/** A tapered limb from a (radius ra) to b (radius rb): iq's round cone, its constants worked out once. */
function cone(a, b, ra, rb) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], l2 = bx * bx + by * by + bz * bz, rr = ra - rb;
  return { ax: a[0], ay: a[1], az: a[2], bx, by, bz, l2, rr, a2: l2 - rr * rr, il2: 1 / l2, ra, rb };
}
function coneD(c, x, y, z) {
  const px = x - c.ax, py = y - c.ay, pz = z - c.az, yy = px * c.bx + py * c.by + pz * c.bz, zz = yy - c.l2;
  const ux = px * c.l2 - c.bx * yy, uy = py * c.l2 - c.by * yy, uz = pz * c.l2 - c.bz * yy, x2 = ux * ux + uy * uy + uz * uz;
  const y2 = yy * yy * c.l2, z2 = zz * zz * c.l2, k = Math.sign(c.rr) * c.rr * c.rr * x2;
  if (Math.sign(zz) * c.a2 * z2 > k) return Math.sqrt(x2 + z2) * c.il2 - c.rb;
  if (Math.sign(yy) * c.a2 * y2 < k) return Math.sqrt(x2 + y2) * c.il2 - c.ra;
  return (Math.sqrt(x2 * c.a2 * c.il2) + yy * c.rr) * c.il2 - c.ra;
}
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);

// --- the two poses ---------------------------------------------------------------------------------------------------
// head: the skull's centre (x, y); pitch: its nose raised (rad); jaw: the mouth open (rad); turn: the head turned a
// little (rad, to its left +); fore / hind: each side's paw moved forward (m) for the stride ([right, left])
const POSES = {
  roar: { head: [1.42, 2.48], pitch: 0.2, jaw: 0.42, turn: 0.06, fore: [0.17, -0.07], hind: [-0.12, 0.17] },
  prowl: { head: [1.52, 2.32], pitch: 0.02, jaw: 0.02, turn: -0.05, fore: [-0.06, 0.18], hind: [0.16, -0.1] },
};
const HS = 1.15; // (the head's pieces are drawn at a real lion's size, then scaled to the sculpture's)

/** The lion's distance field for a pose: field(x, y, z) → metres (negative inside), part(x, y, z) → what's there. */
export function lionField(pose) {
  const P = POSES[pose];
  const [hx, hy] = P.head, cp = Math.cos(P.pitch), sp = Math.sin(P.pitch), ct = Math.cos(P.turn), st = Math.sin(P.turn);
  const cj = Math.cos(P.jaw), sj = Math.sin(P.jaw);
  // the neck: from between the shoulders up to the back of the skull
  const N0 = [0.78, 1.62, 0], N1 = [hx - 0.28 * cp, hy - 0.28 * sp - 0.06, 0];
  const neck = cone(N0, N1, 0.42, 0.32);
  const nx = N1[0] - N0[0], ny = N1[1] - N0[1], nl = Math.hypot(nx, ny), nux = nx / nl, nuy = ny / nl; // the neck's axis
  const MC = [N0[0] + nx * 0.45, N0[1] + ny * 0.45]; // the mane's middle
  // the legs, each a chain of tapered pieces down to a paw (s = +1 right, −1 left): massive forelegs, the hind legs
  // bent at the stifle and the hock
  const legs = [];
  for (const [i, s] of [[0, 1], [1, -1]]) {
    const df = P.fore[i], dh = P.hind[i];
    const S = [0.7, 1.22, 0.25 * s], E = [0.55 + df * 0.25, 0.68, 0.28 * s], W = [0.72 + df, 0.22, 0.26 * s], F = [0.82 + df, 0.11, 0.26 * s];
    legs.push({ c: [cone(S, E, 0.25, 0.185), cone(E, W, 0.175, 0.12), cone(W, F, 0.12, 0.115)], paw: [F[0] + 0.08, 0.095, F[2], 0.22, 0.105, 0.15] });
    const K0 = [-0.88, 1.12, 0.22 * s], K = [-0.6 + dh * 0.45, 0.64, 0.26 * s], H = [-1.04 + dh, 0.38, 0.25 * s], G = [-0.93 + dh, 0.11, 0.25 * s];
    legs.push({ c: [cone(K0, K, 0.27, 0.165), cone(K, H, 0.155, 0.095), cone(H, G, 0.095, 0.105)], paw: [G[0] + 0.07, 0.095, G[2], 0.21, 0.1, 0.14] });
  }
  const barrel = cone([0.32, 1.34, 0], [-0.66, 1.3, 0], 0.5, 0.42);

  // the head, in its own frame (real-lion size, × HS): x' along the nose, y' up through the brow, z' to its right
  const toHead = (x, y, z) => {
    const dx = x - hx, dy = y - hy;
    const ax = dx * ct - z * st, az = dx * st + z * ct; // (turned)
    return [(ax * cp + dy * sp) / HS, (-ax * sp + dy * cp) / HS, az / HS]; // (and pitched)
  };
  const fromHead = (a, b, c) => {
    const ax = (a * cp - b * sp) * HS, az = c * HS;
    return [hx + ax * ct + az * st, hy + (a * sp + b * cp) * HS, -ax * st + az * ct];
  };
  // the jaw hinges below the ear: open by `jaw`
  const toJaw = (x, y, z) => { const jx = x - 0.04, jy = y + 0.12; return [jx * cj - jy * sj, jx * sj + jy * cj, z]; };

  function head(x, y, z) {
    const [a, b, c] = toHead(x, y, z);
    let d = ell(a, b, c, 0, 0, 0, 0.3, 0.27, 0.27); // the skull
    d = smin(d, ell(a, b, c, 0.17, 0.07, 0, 0.2, 0.17, 0.23), 0.08); // the broad brow
    d = smin(d, ell(a, b, c, 0.29, -0.05, 0, 0.22, 0.165, 0.19), 0.1); // the muzzle: short and blunt
    d = smin(d, ell(a, b, c, 0.27, 0.04, 0, 0.2, 0.105, 0.13), 0.06); // the broad bridge of the nose
    d = smin(d, ell(a, b, c, 0.47, -0.005, 0, 0.075, 0.08, 0.12), 0.04); // the nose pad
    for (const s of [-1, 1]) {
      d = smin(d, ell(a, b, c, 0.38, -0.11, 0.085 * s, 0.12, 0.1, 0.1), 0.05); // whisker pads
      d = smin(d, ell(a, b, c, 0.12, -0.07, 0.17 * s, 0.19, 0.15, 0.1), 0.07); // cheeks
      d = smin(d, ell(a, b, c, -0.08, 0.25, 0.16 * s, 0.07, 0.09, 0.05), 0.04); // ears
      d = smax(d, -ell(a, b, c, 0.22, 0.06, 0.12 * s, 0.055, 0.04, 0.045), 0.03); // eye sockets, under the brow
    }
    d = smax(d, -ell(a, b, c, 0.475, 0.04, 0, 0.03, 0.025, 0.035), 0.02); // (the nostrils' cleft)
    const [ja, jb] = toJaw(a, b, c);
    d = smin(d, ell(ja, jb, c, 0.22, -0.1, 0, 0.22, 0.085, 0.14), 0.05); // the lower jaw
    if (P.jaw > 0.1) { // the open mouth: hollowed between the jaws, fangs at the corners
      const ma = (a + ja) / 2 - 0.02, mb = (b + jb) / 2 - 0.02;
      d = smax(d, -ell(ma, mb, c, 0.37, -0.12, 0, 0.19, 0.065, 0.1), 0.03);
      for (const s of [-1, 1]) {
        d = smin(d, ell(a, b, c, 0.4, -0.17, 0.07 * s, 0.025, 0.055, 0.025), 0.01); // upper fangs
        d = smin(d, ell(ja, jb, c, 0.39, -0.05, 0.065 * s, 0.025, 0.05, 0.025), 0.01); // lower fangs
      }
    }
    return d * HS;
  }

  /** How high on a lock of the mane: 0 down in a groove, 1 along a ridge. */
  function lock(x, y, z) {
    const dx = x - MC[0], dy = y - MC[1], al = dx * nux + dy * nuy, ac = -dx * nuy + dy * nux;
    return Math.abs(Math.sin(Math.atan2(z, ac + 0.25 * dy) * 5 + al * 5 + Math.sin(al * 7) * 0.7));
  }

  // the mane: a heavy ruff framing the face, down the neck, the chest and over the shoulders, its locks cut into it
  function mane(x, y, z) {
    const dx = x - MC[0], dy = y - MC[1];
    const al = dx * nux + dy * nuy, ac = -dx * nuy + dy * nux; // (along the neck, across it)
    let d = ell(al, ac, z, 0.04, 0.05, 0, 0.66, 0.62, 0.55); // round the neck
    const [a, b, c] = toHead(x, y, z);
    d = smin(d, ell(a, b, c, -0.25, 0.0, 0, 0.27, 0.5, 0.48) * HS, 0.14); // the ruff, behind the cheeks, high over the brow
    d = smin(d, ell(x, y, z, 1.0, 1.18, 0, 0.32, 0.5, 0.36), 0.16); // hanging down the chest
    d = smin(d, ell(x, y, z, 0.58, 1.74, 0, 0.5, 0.4, 0.48), 0.14); // over the shoulders
    if (d > 0.12) return d;
    // locks: a few bold ridges that run back from the face and curl round the neck
    return d - 0.085 * (lock(x, y, z) * 1.5 - 0.8);
  }

  function body(x, y, z) {
    let d = coneD(barrel, x, y, z);
    d = smin(d, ell(x, y, z, 0.6, 1.33, 0, 0.6, 0.55, 0.41), 0.14); // the deep chest
    d = smin(d, ell(x, y, z, -0.92, 1.3, 0, 0.5, 0.38, 0.36), 0.14); // the hips
    d = smin(d, ell(x, y, z, -1.32, 1.4, 0, 0.15, 0.14, 0.14), 0.12); // (the tail's root)
    d = smax(d, -ell(x, y, z, -0.15, 0.62, 0, 0.62, 0.2, 0.55), 0.22); // (the belly tucked up behind the ribs)
    for (const s of [-1, 1]) {
      d = smin(d, ell(x, y, z, 0.66, 1.18, 0.26 * s, 0.32, 0.5, 0.17), 0.1); // shoulder and upper foreleg
      d = smin(d, ell(x, y, z, -0.85, 1.02, 0.22 * s, 0.42, 0.48, 0.19), 0.1); // the haunch
    }
    d = smin(d, coneD(neck, x, y, z), 0.12);
    if (y > 1.6) return d; // (the legs end below the shoulders)
    for (const L of legs) {
      if (Math.abs(z - L.paw[2]) > 0.55 || Math.abs(x - L.paw[0]) > 0.8) continue; // (too far from this leg to touch it)
      let l = coneD(L.c[0], x, y, z);
      l = smin(l, coneD(L.c[1], x, y, z), 0.07);
      l = smin(l, coneD(L.c[2], x, y, z), 0.05);
      const [px, py, pz, rx, ry, rz] = L.paw;
      l = smin(l, ell(x, y, z, px, py, pz, rx, ry, rz), 0.06);
      if (y < 0.27) for (const t of [-1, 0, 1]) l = smin(l, ell(x, y, z, px + rx * 0.72, py - 0.01, pz + t * rz * 0.55, 0.07, 0.07, 0.065), 0.03); // toes
      d = smin(d, l, 0.1);
    }
    return d;
  }

  const field = (x, y, z) => {
    let d = body(x, y, z);
    // (the head and the mane only where they can be: a cheap bound first)
    if (Math.hypot(x - hx, y - hy, z) < 1.2) d = smin(d, head(x, y, z), 0.09);
    if (Math.hypot(x - MC[0], y - MC[1], z) < 1.6) d = smin(d, mane(x, y, z), 0.08);
    return Math.max(d, -y - 0.02); // (nothing below the base's top)
  };
  // what a point of the surface is: 'mouth' inside the open jaw, a 'lock' of the mane, the 'mane' between them, or the body
  const part = (x, y, z) => {
    const [a, b, c] = toHead(x, y, z), [ja, jb] = toJaw(a, b, c);
    if (P.jaw > 0.1 && a > 0.18 && a < 0.54 && Math.abs(c) < 0.11 && b < -0.06 && jb > -0.1) return 'mouth';
    const mn = mane(x, y, z);
    if (mn > 0.06 || mn > body(x, y, z) - 0.01 || mn > head(x, y, z)) return 'body';
    return lock(x, y, z) > 0.66 ? 'lock' : 'mane';
  };
  return { field, part, fromHead, neck: { from: N0, to: N1 }, box: [[-1.55, -0.05, -0.66], [hx + 0.8, hy + 0.62, 0.66]] };
}

/** The bronze base: a plain flat block, its underside left out. */
function base() {
  const x0 = -1.86, x1 = 1.5, z0 = -0.7, z1 = 0.7, y0 = -BASE_DROP, y1 = 0.02, pos = [], nrm = [], col = [], idx = [];
  const side = (n, c, ...q) => { const o = pos.length / 3; for (const v of q) { pos.push(...v); nrm.push(...n); col.push(c.r, c.g, c.b); } idx.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  side([0, 1, 0], PATINA.baseLight, [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]);
  side([0, 0, 1], PATINA.base, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
  side([0, 0, -1], PATINA.base, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
  side([1, 0, 0], PATINA.base, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
  side([-1, 0, 0], PATINA.base, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
  return { pos, nrm, col, idx };
}

// --- surface nets: the zero surface of f in a box, at spacing h → indexed triangles -----------------------------------
function surfaceNets(f, box, h) {
  const [[x0, y0, z0], [x1, y1, z1]] = box;
  const nx = Math.ceil((x1 - x0) / h) + 3, ny = Math.ceil((y1 - y0) / h) + 3, nz = Math.ceil((z1 - z0) / h) + 3;
  const ox = x0 - h, oy = y0 - h, oz = z0 - h;
  const v = new Float32Array(nx * ny * nz), I = (i, j, k) => i + nx * (j + ny * k);
  // a coarse pass first: the fine field is sampled only near the surface (the rest takes the coarse value's sign)
  const K = 4, cnx = Math.ceil(nx / K) + 1, cny = Math.ceil(ny / K) + 1, cnz = Math.ceil(nz / K) + 1, cv = new Float32Array(cnx * cny * cnz);
  for (let k = 0; k < cnz; k++) for (let j = 0; j < cny; j++) for (let i = 0; i < cnx; i++) cv[i + cnx * (j + cny * k)] = f(ox + i * K * h, oy + j * K * h, oz + k * K * h);
  const band = h * K * 0.87 + 2.5 * h; // (half the coarse cell's diagonal, and a margin for the locks' steep field)
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const ci = Math.round(i / K), cj = Math.round(j / K), ck = Math.round(k / K), c = cv[ci + cnx * (cj + cny * ck)];
    v[I(i, j, k)] = Math.abs(c) > band * 1.3 ? c : f(ox + i * h, oy + j * h, oz + k * h);
  }
  // a vertex in every cell the surface crosses: the mean of its edges' crossings
  const cell = new Int32Array(nx * ny * nz).fill(-1), pos = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cx = (c) => c & 1, cy = (c) => (c >> 1) & 1, cz = (c) => (c >> 2) & 1, val = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let neg = 0;
    for (let c = 0; c < 8; c++) { val[c] = v[I(i + cx(c), j + cy(c), k + cz(c))]; if (val[c] < 0) neg++; }
    if (neg === 0 || neg === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of E) {
      if ((val[a] < 0) === (val[b] < 0)) continue;
      const t = val[a] / (val[a] - val[b]);
      sx += cx(a) + (cx(b) - cx(a)) * t; sy += cy(a) + (cy(b) - cy(a)) * t; sz += cz(a) + (cz(b) - cz(a)) * t; n++;
    }
    cell[I(i, j, k)] = pos.length / 3;
    pos.push(ox + (i + sx / n) * h, oy + (j + sy / n) * h, oz + (k + sz / n) * h);
  }
  // a quad across every grid edge the surface crosses, joining the four cells round it
  const idx = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) [b, d] = [d, b];
    const dac = (pos[a * 3] - pos[c * 3]) ** 2 + (pos[a * 3 + 1] - pos[c * 3 + 1]) ** 2 + (pos[a * 3 + 2] - pos[c * 3 + 2]) ** 2;
    const dbd = (pos[b * 3] - pos[d * 3]) ** 2 + (pos[b * 3 + 1] - pos[d * 3 + 1]) ** 2 + (pos[b * 3 + 2] - pos[d * 3 + 2]) ** 2;
    if (dac < dbd) idx.push(a, b, c, a, c, d); else idx.push(a, b, d, b, c, d); // (split on the shorter diagonal)
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s0 = v[I(i, j, k)] < 0;
    if (s0 !== (v[I(i + 1, j, k)] < 0)) quad(cell[I(i, j - 1, k - 1)], cell[I(i, j, k - 1)], cell[I(i, j, k)], cell[I(i, j - 1, k)], !s0);
    if (s0 !== (v[I(i, j + 1, k)] < 0)) quad(cell[I(i - 1, j, k - 1)], cell[I(i - 1, j, k)], cell[I(i, j, k)], cell[I(i, j, k - 1)], !s0);
    if (s0 !== (v[I(i, j, k + 1)] < 0)) quad(cell[I(i - 1, j - 1, k)], cell[I(i, j - 1, k)], cell[I(i, j, k)], cell[I(i - 1, j, k)], !s0);
  }
  return { pos, idx };
}

/** Each vertex pulled onto the surface (a Newton step, kept inside its cell), the field's gradient its normal. */
function settle(f, pos, h) {
  const nrm = new Float32Array(pos.length), e = h * 0.25, lim = h * 0.4;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2], d = f(x, y, z);
    let gx = f(x + e, y, z) - d, gy = f(x, y + e, z) - d, gz = f(x, y, z + e) - d;
    const gl = Math.hypot(gx, gy, gz) || 1;
    gx /= gl; gy /= gl; gz /= gl;
    const s = Math.max(-lim, Math.min(lim, (d * e) / gl)); // (d / |grad f|: how far off the surface it lies)
    pos[i] = x - gx * s; pos[i + 1] = y - gy * s; pos[i + 2] = z - gz * s;
    nrm[i] = gx; nrm[i + 1] = gy; nrm[i + 2] = gz;
  }
  return nrm;
}

/**
 * The mesh cut down to about `target` triangles, the cheapest edge folded away first (Garland and Heckbert's quadric
 * error): flat flanks end up as a few big triangles, the face, the paws and the mane's locks keep theirs. `weight`(x, y, z)
 * makes a place dearer to simplify.
 */
function simplify({ pos, idx }, target, weight = () => 1) {
  const n = pos.length / 3, Q = new Float64Array(n * 10), T = idx.slice(), alive = new Uint8Array(T.length / 3).fill(1), stamp = new Uint32Array(n);
  const tris = Array.from({ length: n }, () => new Set()), p = Float64Array.from(pos);
  const normal = (a, b, c) => { // (the triangle's normal, as long as twice its area)
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  };
  let count = 0;
  for (let t = 0; t < T.length; t += 3) {
    const [a, b, c] = [T[t], T[t + 1], T[t + 2]], N = normal(a * 3, b * 3, c * 3), l = Math.hypot(...N);
    for (const v of [a, b, c]) tris[v].add(t / 3);
    count++;
    if (l < 1e-12) continue;
    const [x, y, z] = N.map((v) => v / l), d = -(x * p[a * 3] + y * p[a * 3 + 1] + z * p[a * 3 + 2]);
    const w = l * weight(p[a * 3], p[a * 3 + 1], p[a * 3 + 2]), q = [x * x, x * y, x * z, x * d, y * y, y * z, y * d, z * z, z * d, d * d];
    for (const v of [a, b, c]) for (let k = 0; k < 10; k++) Q[v * 10 + k] += q[k] * w;
  }
  const q = new Float64Array(10);
  const err = (x, y, z) => q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9];
  // an edge's cost and where its two ends would meet: the quadric's lowest point, or the best of the ends and the middle
  const plan = (a, b) => {
    for (let k = 0; k < 10; k++) q[k] = Q[a * 10 + k] + Q[b * 10 + k];
    const A = p.subarray(a * 3, a * 3 + 3), B = p.subarray(b * 3, b * 3 + 3), M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
    const len2 = (A[0] - B[0]) ** 2 + (A[1] - B[1]) ** 2 + (A[2] - B[2]) ** 2;
    const c0 = q[4] * q[7] - q[5] * q[5], c1 = q[2] * q[5] - q[1] * q[7], c2 = q[1] * q[5] - q[2] * q[4], det = q[0] * c0 + q[1] * c1 + q[2] * c2;
    let best = null, e = Infinity;
    const spots = [M, A, B];
    if (Math.abs(det) > 1e-14) {
      const s = [-(c0 * q[3] + c1 * q[6] + c2 * q[8]) / det, -(c1 * q[3] + (q[0] * q[7] - q[2] * q[2]) * q[6] + (q[1] * q[2] - q[0] * q[5]) * q[8]) / det, -(c2 * q[3] + (q[1] * q[2] - q[0] * q[5]) * q[6] + (q[0] * q[4] - q[1] * q[1]) * q[8]) / det];
      if ((s[0] - M[0]) ** 2 + (s[1] - M[1]) ** 2 + (s[2] - M[2]) ** 2 < len2) spots.push(s);
    }
    for (const s of spots) { const v = err(s[0], s[1], s[2]); if (v < e) { e = v; best = [s[0], s[1], s[2]]; } }
    return { a, b, at: best, cost: Math.max(0, e) + len2 * 1e-7, sa: stamp[a], sb: stamp[b] }; // (a nudge: short edges first where it is flat)
  };
  const heap = [];
  const push = (o) => { let i = heap.push(o) - 1; while (i) { const u = (i - 1) >> 1; if (heap[u].cost <= o.cost) break; heap[i] = heap[u]; i = u; } heap[i] = o; };
  const pop = () => {
    const top = heap[0], o = heap.pop(), m = heap.length;
    if (m) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= m) break; if (c + 1 < m && heap[c + 1].cost < heap[c].cost) c++; if (heap[c].cost >= o.cost) break; heap[i] = heap[c]; i = c; } heap[i] = o; }
    return top;
  };
  const ring = (v) => { const s = new Set(); for (const t of tris[v]) for (let k = 0; k < 3; k++) s.add(T[t * 3 + k]); s.delete(v); return s; };
  for (let v = 0; v < n; v++) for (const u of ring(v)) if (u > v) push(plan(v, u));
  while (count > target && heap.length) {
    const { a, b, at, sa, sb } = pop();
    if (sa !== stamp[a] || sb !== stamp[b]) continue; // (one of its ends has moved since)
    const ra = ring(a), rb = ring(b);
    let shared = 0;
    for (const v of ra) if (rb.has(v)) shared++;
    if (shared !== 2) continue; // (folding it would pinch the surface)
    let flips = false;
    for (const v of [a, b]) for (const t of tris[v]) { // (no triangle may turn over)
      const c = [T[t * 3], T[t * 3 + 1], T[t * 3 + 2]];
      if (c.includes(a) && c.includes(b)) continue;
      const was = normal(c[0] * 3, c[1] * 3, c[2] * 3), old = [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]];
      p.set(at, v * 3);
      const now = normal(c[0] * 3, c[1] * 3, c[2] * 3);
      p.set(old, v * 3);
      if (was[0] * now[0] + was[1] * now[1] + was[2] * now[2] < 0.25 * Math.hypot(...was) * Math.hypot(...now)) { flips = true; break; }
    }
    if (flips) continue;
    p.set(at, a * 3);
    for (let k = 0; k < 10; k++) Q[a * 10 + k] += Q[b * 10 + k];
    for (const t of tris[b]) {
      const i = [0, 1, 2].find((k) => T[t * 3 + k] === b);
      if (tris[a].has(t)) { alive[t] = 0; count--; for (let k = 0; k < 3; k++) if (T[t * 3 + k] !== b) tris[T[t * 3 + k]].delete(t); } else { T[t * 3 + i] = a; tris[a].add(t); }
    }
    tris[b].clear();
    stamp[a]++; stamp[b]++;
    for (const u of ring(a)) push(plan(a, u));
  }
  const at = new Int32Array(n).fill(-1), out = { pos: [], idx: [] };
  for (let t = 0; t < alive.length; t++) if (alive[t]) for (let k = 0; k < 3; k++) {
    const v = T[t * 3 + k];
    if (at[v] < 0) { at[v] = out.pos.length / 3; out.pos.push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]); }
    out.idx.push(at[v]);
  }
  return out;
}

// --- the patina: light verdigris where the weather washes, dark bronze in the hollows --------------------------------
const C = (hex) => new THREE.Color(hex); // (linear, as vertex colours are taken)
const PATINA = { light: C('#84b8a7'), mid: C('#548a7b'), dark: C('#2a443d'), mane: C('#356053'), lock: C('#5c9482'), mouth: C('#2a443d'), nose: C('#41705f'), base: C('#456b60'), baseLight: C('#5f9283') };
const sstep = (a, b, t) => { const u = Math.min(1, Math.max(0, (t - a) / (b - a))); return u * u * (3 - 2 * u); };

/**
 * Painted a triangle at a time by what it is, corners doubled where two kinds meet: the mane's edge and its locks come
 * out crisp, as if drawn, with no triangles spent on them.
 */
function paint(f, part, { pos, idx }, nrm) {
  const out = { pos: [], nrm: [], col: [], idx: [] }, seen = new Map(), c = new THREE.Color();
  for (let t = 0; t < idx.length; t += 3) {
    const mid = [0, 1, 2].map((k) => (pos[idx[t] * 3 + k] + pos[idx[t + 1] * 3 + k] + pos[idx[t + 2] * 3 + k]) / 3), what = part(...mid);
    for (let q = 0; q < 3; q++) {
      const v = idx[t + q], key = `${v}${what}`;
      if (!seen.has(key)) {
        const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2], nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
        // hollows: how far the field opens out a hand's breadth off the surface (1 = open, 0 = a crease)
        const r = 0.09, open = Math.min(1, Math.max(0, f(x + nx * r, y + ny * r, z + nz * r) / r));
        if (what === 'mouth') c.copy(PATINA.mouth);
        else if (what === 'mane' || what === 'lock') c.copy(PATINA[what]);
        else {
          c.copy(PATINA.mid).lerp(PATINA.light, 0.35 + 0.65 * sstep(0.1, 0.75, ny)); // (washed pale on top)
          c.lerp(PATINA.dark, sstep(0.7, 0.25, open) * 0.6); // (dark bronze down in the creases)
        }
        seen.set(key, out.pos.length / 3);
        out.pos.push(x, y, z); out.nrm.push(nx, ny, nz); out.col.push(c.r, c.g, c.b);
      }
      out.idx.push(seen.get(key));
    }
  }
  return out;
}

/**
 * Normals eased toward their neighbours' (the field's gradient is noisy across the mane's steep locks: speckled cels):
 * each pass about half its own, half the ring round it — more washes the locks out of the shading.
 */
function smoothNormals(nrm, idx, passes) {
  for (let p = 0; p < passes; p++) {
    const acc = Float32Array.from(nrm, (v) => v * 12); // (~12 neighbour terms: each edge is counted from both its triangles)
    for (let t = 0; t < idx.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const a = idx[t + k] * 3, b = idx[t + ((k + 1) % 3)] * 3;
        acc[a] += nrm[b]; acc[a + 1] += nrm[b + 1]; acc[a + 2] += nrm[b + 2];
        acc[b] += nrm[a]; acc[b + 1] += nrm[a + 1]; acc[b + 2] += nrm[a + 2];
      }
    }
    for (let i = 0; i < nrm.length; i += 3) {
      const l = Math.hypot(acc[i], acc[i + 1], acc[i + 2]) || 1;
      nrm[i] = acc[i] / l; nrm[i + 1] = acc[i + 1] / l; nrm[i + 2] = acc[i + 2] / l;
    }
  }
}

function meshPart(f, part, box, h, { dropBelow = -Infinity, target, weight } = {}) {
  const fine = surfaceNets(f, box, h);
  settle(f, fine.pos, h);
  const { pos, idx } = simplify(fine, target, weight);
  const nrm = settle(f, pos, h * 0.5); // (the normals, taken again where the corners ended up)
  smoothNormals(nrm, idx, 2);
  const keep = [];
  for (let t = 0; t < idx.length; t += 3) { // (what rests on the pedestal is never seen)
    const a = idx[t], b = idx[t + 1], cc = idx[t + 2];
    if (Math.max(pos[a * 3 + 1], pos[b * 3 + 1], pos[cc * 3 + 1]) < dropBelow) continue;
    keep.push(a, b, cc);
  }
  return paint(f, part, { pos, idx: keep }, nrm);
}

/** The tail: a tapered tube hung from the rump in a long S down to the base, its tuft curled at the end. */
function tail(pose, seg, rad) {
  const s = pose === 'roar' ? 1 : -1; // (each hangs to the side away from the other)
  const curve = new THREE.CatmullRomCurve3([
    [-1.2, 1.38, 0], [-1.48, 1.3, 0.02 * s], [-1.68, 1.05, 0.06 * s], [-1.76, 0.68, 0.1 * s], [-1.7, 0.32, 0.14 * s], [-1.52, 0.12, 0.17 * s], [-1.33, 0.1, 0.16 * s],
  ].map((p) => new THREE.Vector3(...p)));
  const tube = new THREE.TubeGeometry(curve, seg, 1, rad, false), p = tube.getAttribute('position'), n = tube.getAttribute('normal');
  const pt = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { // (taper: each ring scaled about its point on the curve)
    const ring = Math.floor(i / (rad + 1)), u = ring / seg;
    curve.getPointAt(u, pt);
    const r = 0.105 - 0.045 * u + 0.03 * sstep(0.82, 1, u);
    p.setXYZ(i, pt.x + (p.getX(i) - pt.x) * r, pt.y + (p.getY(i) - pt.y) * r, pt.z + (p.getZ(i) - pt.z) * r);
  }
  // the tuft: a squashed ball at the tip
  const end = curve.getPointAt(1), ball = new THREE.SphereGeometry(1, rad + 1, 5), bp = ball.getAttribute('position');
  const nv = p.count + bp.count, pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
  pos.set(p.array); nrm.set(n.array);
  const R = [0.13, 0.075, 0.09], nn = new THREE.Vector3();
  for (let i = 0; i < bp.count; i++) {
    const o = (p.count + i) * 3;
    pos[o] = end.x + 0.03 + bp.getX(i) * R[0]; pos[o + 1] = end.y + 0.01 + bp.getY(i) * R[1]; pos[o + 2] = end.z + bp.getZ(i) * R[2];
    nn.set(bp.getX(i) / R[0], bp.getY(i) / R[1], bp.getZ(i) / R[2]).normalize();
    nrm[o] = nn.x; nrm[o + 1] = nn.y; nrm[o + 2] = nn.z;
  }
  const c = new THREE.Color();
  for (let i = 0; i < nv; i++) {
    const ny = nrm[i * 3 + 1], tuft = i >= p.count;
    c.copy(tuft ? PATINA.mane : PATINA.mid).lerp(PATINA.light, tuft ? 0 : sstep(0.2, 0.8, ny)).lerp(PATINA.dark, sstep(0, -0.8, ny) * 0.6);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  const idx = [...tube.index.array, ...Array.from(ball.index.array, (i) => i + p.count)];
  tube.dispose(); ball.dispose();
  return { pos, nrm, col, idx };
}

/** Parts ({ pos, nrm, col, idx }) → one indexed mesh's arrays. */
export function merge(parts) {
  let nv = 0, ni = 0;
  for (const p of parts) { nv += p.pos.length / 3; ni += p.idx.length; }
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), col = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const p of parts) {
    pos.set(p.pos, ov * 3); nrm.set(p.nrm, ov * 3); col.set(p.col, ov * 3);
    for (let i = 0; i < p.idx.length; i++) idx[oi + i] = p.idx[i] + ov;
    ov += p.pos.length / 3; oi += p.idx.length;
  }
  return { position: pos, normal: nrm, color: col, index: nv > 65535 ? idx : Uint16Array.from(idx) };
}

/** The face's shadows, laid on its surface: an almond eye under each brow, the nose, and the shut mouth's line. */
function features(L, pose, mesh) {
  const pos = [], nrm = [], col = [], idx = [], O = new THREE.Vector3(), D = new THREE.Vector3(), N = new THREE.Vector3();
  const ray = new THREE.Ray(), hit = new THREE.Vector3(), V = (i) => new THREE.Vector3().fromArray(mesh.pos, i * 3), faces = [];
  for (let t = 0; t < mesh.idx.length; t += 3) { const f = [V(mesh.idx[t]), V(mesh.idx[t + 1]), V(mesh.idx[t + 2])]; if (f[0].x > 1) faces.push(f); }
  // the first point of the face met from `from` (the head's frame) going `way`, stood just off it
  let tone = PATINA.mane; // (shadows in the bronze, not drawn lines: the mane's own dark green)
  const land = (from, way, off = 0.022) => {
    O.set(...L.fromHead(...from)); D.set(...L.fromHead(from[0] + way[0], from[1] + way[1], from[2] + way[2])).sub(O).normalize();
    ray.set(O, D);
    let best = Infinity;
    for (const [a, b, c] of faces) if (ray.intersectTriangle(a, b, c, true, hit)) { const d = hit.distanceTo(ray.origin); if (d < best) { best = d; N.crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize(); } }
    if (best < Infinity) O.addScaledVector(D, best);
    pos.push(O.x + N.x * off, O.y + N.y * off, O.z + N.z * off); nrm.push(N.x, N.y, N.z);
    col.push(tone.r, tone.g, tone.b);
    return pos.length / 3 - 1;
  };
  const tri = (a, b, c) => { // (wound to face out)
    const P = [a, b, c].map((i) => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])), n = P[1].clone().sub(P[0]).cross(P[2].sub(P[0]));
    idx.push(...(n.x * nrm[a * 3] + n.y * nrm[a * 3 + 1] + n.z * nrm[a * 3 + 2] > 0 ? [a, b, c] : [a, c, b]));
  };
  const fan = (pts) => { for (let i = 1; i < pts.length - 1; i++) tri(pts[0], pts[i], pts[i + 1]); };
  for (const s of [-1, 1]) {
    fan([[0.3, 0.045], [0.255, 0.1], [0.17, 0.1], [0.2, 0.05]].map(([a, b]) => land([a + 0.3, b + 0.03, s * 0.6], [-0.3, -0.03, -s * 0.45])));
    if (pose === 'prowl') { // (the roaring one's open jaw is its own dark)
      const line = [[0.5, -0.11], [0.47, -0.125], [0.43, -0.14], [0.38, -0.15], [0.32, -0.15], [0.25, -0.14]].map(([a, b], i) => [0.013, -0.013].map((w) => land(i ? [a + (i < 3 ? 0.23 : 0), b + w * (i === 5 ? 0.3 : 1), s * 0.6] : [0.9, b + w, 0], i ? [i < 3 ? -0.5 : 0, 0, -s] : [-1, 0, 0], i ? 0.025 : 0.01)));
      for (const i of [0, 1, 2, 3, 4]) fan([line[i][0], line[i][1], line[i + 1][1], line[i + 1][0]]);
    }
  }
  tone = PATINA.nose;
  fan([[0.0, 0], [0.045, 0.085], [0.055, 0], [0.045, -0.085], [-0.03, -0.06], [-0.065, 0], [-0.03, 0.06], [0.045, 0.085]].map(([b, c]) => land([0.9, b, c], [-1, 0, 0], 0.025))); // the nose
  return { pos, nrm, col, idx };
}

/**
 * One lion and its base → typed arrays in the lion's frame. Sculpted finely (h: the spacing, m), then cut down to about
 * `tris` triangles in all: far better looking than a coarse sculpture of the same count. The face keeps most of them,
 * then the mane's locks; the smooth body and legs get by on few.
 */
export function sculptLion(pose, h, tris) {
  const L = lionField(pose), [hx, hy] = POSES[pose].head, near = tris > 1000;
  const weight = (x, y, z) => (Math.hypot(x - hx - 0.25, y - hy, z) < 0.45 ? 5 : x > 0.2 && y > 0.9 ? 1.6 : 0.6);
  const lion = meshPart(L.field, L.part, L.box, h, { dropBelow: -0.015, target: tris - (near ? 130 : 70), weight });
  return merge([lion, features(L, pose, lion), base(), tail(pose, near ? 8 : 5, near ? 5 : 3)]);
}
