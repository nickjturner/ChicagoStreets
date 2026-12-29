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
    // locks: ridges that run back from the face and curl round the neck, in ragged tiers
    const th = Math.atan2(z, ac + 0.25 * (y - MC[1]));
    const lock = Math.sin(th * 9 + al * 6 + Math.sin(al * 13) * 0.6);
    const tier = Math.sin(al * 14 + th * 2.2);
    return d - 0.055 * (lock * lock * 1.4 - 0.5) - 0.025 * tier;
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
  // what a point of the surface is: 'mouth' inside the open jaw, 'mane', or the body
  const part = (x, y, z) => {
    const [a, b, c] = toHead(x, y, z), [ja, jb] = toJaw(a, b, c);
    if (P.jaw > 0.1 && a > 0.18 && a < 0.54 && Math.abs(c) < 0.11 && b < -0.06 && jb > -0.1) return 'mouth';
    const mn = mane(x, y, z), bd = body(x, y, z);
    return mn < bd - 0.01 && mn < 0.06 ? 'mane' : 'body';
  };
  return { field, part, neck: { from: N0, to: N1 }, box: [[-1.55, -0.05, -0.66], [hx + 0.8, hy + 0.62, 0.66]] };
}

/** The rocky bronze base: a low slab with broken edges, a few boulders on its top. */
function baseField(x, y, z) {
  const cx = -0.18, hx = 1.6, hz = 0.72, hy = (BASE_DROP + 0.05) / 2, cy = 0.03 - hy;
  const qx = Math.abs(x - cx) - hx + 0.12, qy = Math.abs(y - cy) - hy + 0.05, qz = Math.abs(z) - hz + 0.12;
  let d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - 0.08; // (a rounded slab)
  d -= 0.03 * Math.sin(x * 4.3 + z * 2.1) * Math.sin(z * 5.2 - x * 1.7) + 0.015 * Math.sin(x * 11.1 + z * 7.3); // broken
  d = smin(d, ell(x, y, z, -1.45, 0.02, 0.38, 0.3, 0.1, 0.24), 0.08); // boulders
  d = smin(d, ell(x, y, z, 1.02, 0.0, -0.4, 0.26, 0.08, 0.22), 0.08);
  d = smin(d, ell(x, y, z, -0.3, 0.0, 0.52, 0.3, 0.06, 0.16), 0.06);
  return d;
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

// --- the patina: light verdigris where the weather washes, dark bronze in the hollows --------------------------------
const C = (hex) => new THREE.Color(hex); // (linear, as vertex colours are taken)
const PATINA = { light: C('#84b8a7'), mid: C('#548a7b'), blue: C('#5f9a94'), dark: C('#2a443d'), mane: C('#4a7d6f'), maneLight: C('#6fa594'), mouth: C('#1c2826'), base: C('#456b60'), baseLight: C('#5f9283') };
const sstep = (a, b, t) => { const u = Math.min(1, Math.max(0, (t - a) / (b - a))); return u * u * (3 - 2 * u); };

function paint(f, part, pos, nrm, kind) {
  const col = new Float32Array(pos.length), c = new THREE.Color();
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2], ny = nrm[i + 1];
    // hollows: how far the field opens out a hand's breadth off the surface (1 = open, 0 = a crease)
    const r = 0.09, open = Math.min(1, Math.max(0, f(x + nrm[i] * r, y + nrm[i + 1] * r, z + nrm[i + 2] * r) / r));
    const what = part ? part(x, y, z) : kind;
    if (what === 'mouth') { c.copy(PATINA.mouth); }
    else {
      const [lo, hi] = what === 'mane' ? [PATINA.mane, PATINA.maneLight] : what === 'base' ? [PATINA.base, PATINA.baseLight] : [PATINA.mid, PATINA.light];
      c.copy(lo).lerp(hi, sstep(0.15, 0.75, ny) * sstep(0.55, 0.9, open)); // (washed pale on top)
      const mott = Math.sin(x * 2.7 + y * 1.9 + z * 3.1) * Math.sin(x * 1.3 - z * 2.6 + y * 3.7); // (the patina's blotches)
      c.lerp(mott > 0 ? PATINA.blue : hi, Math.abs(mott) * 0.35);
      const run = Math.abs(nrm[i + 1]) < 0.55 ? sstep(0.75, 1, Math.abs(Math.sin(x * 9.1 + z * 13.7 + Math.sin(y * 3.1) * 0.8))) : 0; // (rain runs down the flanks)
      c.lerp(PATINA.light, run * 0.3);
      c.lerp(PATINA.dark, sstep(0.75, 0.3, open) * 0.85); // (dark bronze down in the creases)
      if (y < 0.35 && what !== 'base') c.lerp(PATINA.dark, sstep(0.35, 0.05, y) * 0.35); // (paws and the base's shadowed foot)
    }
    col[i] = c.r; col[i + 1] = c.g; col[i + 2] = c.b;
  }
  return col;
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

function meshPart(f, part, box, h, kind, { dropBelow = -Infinity } = {}) {
  const { pos, idx } = surfaceNets(f, box, h);
  const nrm = settle(f, pos, h);
  smoothNormals(nrm, idx, 1);
  const col = paint(f, part, pos, nrm, kind);
  const keep = [];
  for (let t = 0; t < idx.length; t += 3) { // (what rests on the pedestal is never seen)
    const a = idx[t], b = idx[t + 1], cc = idx[t + 2];
    if (Math.max(pos[a * 3 + 1], pos[b * 3 + 1], pos[cc * 3 + 1]) < dropBelow) continue;
    keep.push(a, b, cc);
  }
  return { pos, nrm, col, idx: keep };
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

/** One lion and its base, at a detail (h: the mesh's spacing, m) → typed arrays in the lion's frame. */
export function sculptLion(pose, h) {
  const L = lionField(pose), fine = h < 0.1;
  const lion = meshPart(L.field, L.part, L.box, h, 'body', { dropBelow: -0.015 });
  const base = meshPart(baseField, null, [[-1.95, -BASE_DROP - 0.06, -0.86], [1.6, 0.14, 0.86]], h * 1.6, 'base', { dropBelow: -BASE_DROP + 0.02 });
  return merge([lion, base, tail(pose, fine ? 28 : 14, fine ? 8 : 5)]);
}
