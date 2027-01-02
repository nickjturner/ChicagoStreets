// builder.js — batches static geometry into merged meshes: one per shader class per map square, the colours riding
// on the vertices (the merging itself: mesh-work.js, off the main thread in the game: mesh-stream.js).
import * as THREE from 'three';
import { toonVC, toonFacade, toonSurface, toonLitVC, lightPoolVC, unlitVC, grateMaterial, toonFoliageVC, toonThinVC, toonTier1VC, treeShadowMaterial } from './materials.js';
import { terrainGrid } from './terrain.js';
import { WATER_Y } from './mapData.js';
import { runPass } from './mesh-work.js';
import { Floats, TriStore, storeAttrs } from './tri-store.js';
import { MeshStream, staticMesh, silhouetteMesh } from './mesh-stream.js';
import { Polyline } from './path.js';

// Box corners: bit0 -> +x, bit1 -> +y, bit2 -> +z.  Faces wound CCW seen from outside.
const FACES = [
  [1, 0, 0, 5, 1, 3, 7],
  [-1, 0, 0, 0, 4, 6, 2],
  [0, 1, 0, 6, 7, 3, 2],
  [0, -1, 0, 0, 1, 5, 4],
  [0, 0, 1, 4, 5, 7, 6],
  [0, 0, -1, 1, 0, 2, 3],
];

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _nm = new THREE.Matrix3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3(1, 1, 1);
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();

const CAPS = new Floats(), SIDES = new Floats(); // (_extrudeParts' results, reused)
/** Drop the points of a closed ring that sit on the one before (as THREE.ExtrudeGeometry does). */
function dropRepeats(r) {
  let prev = r[0];
  for (let i = 1; i <= r.length; i++) {
    const k = i % r.length, p = r[k], dx = p.x - prev.x, dy = p.y - prev.y, m = Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(prev.x), Math.abs(prev.y));
    if (dx * dx + dy * dy <= 1e-10 * 1e-10 * m * m) { r.splice(k, 1); i--; continue; }
    prev = p;
  }
}

export class StaticBuilder {
  constructor() {
    this.buckets = new Map();
    this.corners = new Float32Array(24);
    this.normals = new Float32Array(18);
    // the smashable pole being emitted (poles.js), or −1: boxes / beams / geometry() emitted while it's set
    // carry its id in a `pid` vertex attribute (−1 everywhere else in the same buckets), so one pole can be
    // found in the merged meshes and knocked out later
    this.pid = -1;
    this.shopQuads = new Map(); // colour → shop windows / sign faces waiting to be merged (shopQuad)
  }

  /** Tag the vertices just emitted into bucket `b` (from float index n0) with the current pole id. */
  _tag(b, n0) {
    if (this.pid >= 0) b.plain.tag(n0 / 9, this.pid); // (−1 for whatever else went into the bucket meanwhile)
  }

  /** Note the size (m) of the thing whose triangles were just emitted into `b` (from float index n0): build()
   *  files small things apart from big ones, so one too small to make out from afar is skipped whole. */
  _size(b, n0, size) {
    b.plain.size.fillTo(n0 / 9, Infinity);
    b.plain.size.fillTo(b.pos.length / 9, size);
  }

  bucket(color, { cast = true, receive = true, offset = 0, facade = false, glow = false, grate = false, surface = null, sunk = false, lit = null, pool = false, mass = false, foliage = false, thin = false, treeShadow = false, tier1 = false } = {}) {
    const key = `${color}|${cast}|${receive}|${offset}|${facade}|${glow}|${grate}|${surface}|${sunk}|${lit}|${pool}|${mass}|${foliage}|${thin}|${treeShadow}|${tier1}`;
    let b = this.buckets.get(key);
    if (!b) {
      // lit = glow colour after dark (toonLit); pool = additive ground light pool (night only); mass = lots of
      // little pieces that read together as one patch from afar (flower-bed blooms): never cut for size;
      // foliage = tree canopies (flat shaded, and marked in the alpha for the comic filters); thin = thin street
      // furniture (lamp posts, signal arms, signposts: marked in the alpha too, so the comic filters keep the
      // outline off them); treeShadow = the soft dark patch on the ground under a tree
      b = { color, cast: cast && !glow && !grate && !pool, receive: receive && !pool, offset, facade, glow, grate, surface, sunk, lit, pool, mass, foliage, thin, treeShadow, tier1 };
      // its triangles: those emitted one by one (`pos` / `nrm`: that store's), and the whole geometries placed in it
      const plain = (b.plain = new TriStore()), placed = (b.placed = new TriStore());
      b.pos = plain.pos; b.nrm = plain.nrm;
      b.geos = { push(g) { placed.addGeometry(g, g.userData.size ?? sizeOf(g)); g.dispose(); } }; // (copied in: the geometry itself isn't kept)
      this.buckets.set(key, b);
    }
    return b;
  }

  _emitBox(b, bottom, size = 0) {
    const n0 = b.pos.length;
    const c = this.corners;
    const N = this.normals;
    for (let f = 0; f < 6; f++) {
      if (f === 3 && !bottom) continue;
      const F = FACES[f];
      const nx = N[f * 3], ny = N[f * 3 + 1], nz = N[f * 3 + 2];
      const a = F[3] * 3, bb = F[4] * 3, cc = F[5] * 3, d = F[6] * 3;
      for (const i of [a, bb, cc, a, cc, d]) b.pos.push3(c[i], c[i + 1], c[i + 2]);
      b.nrm.push3(nx, ny, nz); // (one normal a triangle)
      b.nrm.push3(nx, ny, nz);
    }
    this._tag(b, n0);
    // corners 1, 2 and 4 are corner 0 moved along the box's own x, y and z
    const edge = (k) => Math.hypot(c[k * 3] - c[0], c[k * 3 + 1] - c[1], c[k * 3 + 2] - c[2]);
    this._size(b, n0, Math.max(edge(1), edge(2), edge(4), size)); // (opts.size: the thing it's part of, if bigger)
  }

  _axisNormals() {
    const N = this.normals;
    for (let f = 0; f < 6; f++) {
      N[f * 3] = FACES[f][0];
      N[f * 3 + 1] = FACES[f][1];
      N[f * 3 + 2] = FACES[f][2];
    }
  }

  /** Axis-aligned box from min/max corners. */
  box(x0, y0, z0, x1, y1, z1, color, opts = {}) {
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (y1 < y0) [y0, y1] = [y1, y0];
    if (z1 < z0) [z0, z1] = [z1, z0];
    const c = this.corners;
    for (let i = 0; i < 8; i++) {
      c[i * 3] = i & 1 ? x1 : x0;
      c[i * 3 + 1] = i & 2 ? y1 : y0;
      c[i * 3 + 2] = i & 4 ? z1 : z0;
    }
    this._axisNormals();
    this._emitBox(this.bucket(color, opts), opts.bottom, opts.size);
  }

  /** Box centred at (cx,cy,cz) with size (sx,sy,sz), rotated about Y. */
  obox(cx, cy, cz, sx, sy, sz, rotY, color, opts = {}) {
    const cs = Math.cos(rotY), sn = Math.sin(rotY);
    const c = this.corners;
    for (let i = 0; i < 8; i++) {
      const lx = (i & 1 ? 0.5 : -0.5) * sx;
      const ly = (i & 2 ? 0.5 : -0.5) * sy;
      const lz = (i & 4 ? 0.5 : -0.5) * sz;
      c[i * 3] = cx + lx * cs + lz * sn;
      c[i * 3 + 1] = cy + ly;
      c[i * 3 + 2] = cz - lx * sn + lz * cs;
    }
    const N = this.normals;
    for (let f = 0; f < 6; f++) {
      const [nx, ny, nz] = FACES[f];
      N[f * 3] = nx * cs + nz * sn;
      N[f * 3 + 1] = ny;
      N[f * 3 + 2] = -nx * sn + nz * cs;
    }
    this._emitBox(this.bucket(color, opts), opts.bottom, opts.size);
  }

  /** Unit box scaled by (sx,sy,sz) then transformed by an arbitrary matrix. */
  mbox(matrix, sx, sy, sz, color, opts = {}) {
    const c = this.corners;
    for (let i = 0; i < 8; i++) {
      _v.set((i & 1 ? 0.5 : -0.5) * sx, (i & 2 ? 0.5 : -0.5) * sy, (i & 4 ? 0.5 : -0.5) * sz).applyMatrix4(matrix);
      c[i * 3] = _v.x;
      c[i * 3 + 1] = _v.y;
      c[i * 3 + 2] = _v.z;
    }
    _nm.getNormalMatrix(matrix);
    const N = this.normals;
    for (let f = 0; f < 6; f++) {
      _n.set(FACES[f][0], FACES[f][1], FACES[f][2]).applyMatrix3(_nm).normalize();
      N[f * 3] = _n.x;
      N[f * 3 + 1] = _n.y;
      N[f * 3 + 2] = _n.z;
    }
    this._emitBox(this.bucket(color, opts), true, opts.size);
  }

  /** Square-section beam between two points (truss members, braces, sculptures). */
  beam(x0, y0, z0, x1, y1, z1, w, color, opts = {}) {
    _dir.set(x1 - x0, y1 - y0, z1 - z0);
    const len = _dir.length();
    if (len < 1e-4) return;
    _dir.divideScalar(len);
    _q.setFromUnitVectors(_up, _dir);
    _mid.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    _m.compose(_mid, _q, _s);
    this.mbox(_m, w, len, opts.depth ?? w, color, opts);
  }

  /** Flat up-facing decal quad (road markings etc). */
  quad(x0, z0, x1, z1, y, color, opts = {}) {
    if (x1 < x0) [x0, x1] = [x1, x0];
    if (z1 < z0) [z0, z1] = [z1, z0];
    const b = this.bucket(color, { cast: false, offset: -2, ...opts });
    const n0 = b.pos.length;
    const v = [x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z1, x1, y, z0, x0, y, z0];
    for (let i = 0; i < 18; i += 3) {
      b.pos.push3(v[i], v[i + 1], v[i + 2]);
      if (i % 9 === 0) b.nrm.push3(0, 1, 0);
    }
    this._size(b, n0, Math.max(x1 - x0, z1 - z0));
  }

  /**
   * One grated quad in any plane (a raised bascule leaf's deck): corners p[0..3] ([x, y, z]) with their (along,
   * across) metres uv[0..3] for grateMaterial, facing n; `both` adds the back face (the grating seen from below).
   */
  grateQuad(p, uv, n, color, both = true, kind = true) { // (kind 'fence': bars you still see through from afar)
    const pos = [], nrm = [], gr = [];
    const ax = p[1][0] - p[0][0], ay = p[1][1] - p[0][1], az = p[1][2] - p[0][2];
    const bx = p[2][0] - p[0][0], by = p[2][1] - p[0][1], bz = p[2][2] - p[0][2];
    const front = (ay * bz - az * by) * n[0] + (az * bx - ax * bz) * n[1] + (ax * by - ay * bx) * n[2] >= 0;
    for (const [order, sg] of [[front ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2], 1], ...(both ? [[front ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3], -1]] : [])]) {
      for (const k of order) {
        pos.push(...p[k]);
        nrm.push(n[0] * sg, n[1] * sg, n[2] * sg);
        gr.push(...uv[k]);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('grate', new THREE.Float32BufferAttribute(gr, 2));
    g.userData.size = Math.max(Math.hypot(ax, ay, az), Math.hypot(bx, by, bz));
    this.bucket(color, { cast: false, grate: kind }).geos.push(g);
  }

  /**
   * Flat grated deck ribbon along a polyline ([[x,z]…]) between arc lengths s0..s1 and lateral offsets
   * l0..l1, at height y. Carries the `grate` (along, across) metres attribute for grateMaterial.
   */
  grateRibbon(pts, s0, s1, l0, l1, y, color) {
    const pl = new Polyline(pts.flat());
    const pos = [], nrm = [], gr = [];
    const a = {}, b = {};
    const step = 2;
    for (let s = s0; s < s1 - 1e-3; s += step) {
      const e = Math.min(s1, s + step);
      pl.sample(s, a);
      pl.sample(e, b);
      const P = (q, l) => [q.x - q.dz * l, y, q.z + q.dx * l];
      const quad = [[P(a, l0), s, l0], [P(b, l0), e, l0], [P(b, l1), e, l1], [P(a, l1), s, l1]];
      for (const k of [0, 2, 1, 0, 3, 2]) {
        const [p, u, v] = quad[k];
        pos.push(...p);
        nrm.push(0, 1, 0);
        gr.push(u, v);
      }
    }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('grate', new THREE.Float32BufferAttribute(gr, 2));
    g.userData.size = s1 - s0;
    this.bucket(color, { cast: false, grate: true }).geos.push(g);
  }

  /** Snapshot of how much geometry every bucket holds (for shiftSince). */
  mark() {
    const m = new Map();
    for (const [k, b] of this.buckets) m.set(k, { pos: b.pos.length, geos: b.placed.pos.length });
    return m;
  }

  /** Lift everything emitted since `mark` by dy (e.g. a whole bridge raised onto a viaduct). */
  shiftSince(mark, dy) {
    for (const [k, b] of this.buckets) {
      const m = mark.get(k) ?? { pos: 0, geos: 0 };
      for (let i = m.pos + 1; i < b.pos.length; i += 3) b.pos.a[i] += dy;
      const P = b.placed, f = P.extra?.get('facade')?.data;
      for (let i = m.geos + 1; i < P.pos.length; i += 3) P.pos.a[i] += dy;
      if (f) for (let i = (m.geos / 3) * 4; i < f.length; i += 4) { f.a[i + 1] += dy; f.a[i + 2] += dy; } // (topY, baseY)
    }
  }

  /** Lift every vertex emitted since `mark` by fn(x, z) — bends straight runs into a climb (flat shading
   *  derives its normals from the faces, so nothing else needs fixing). Plain triangles only. */
  warpSince(mark, fn) {
    for (const [k, b] of this.buckets) {
      const m = mark.get(k) ?? { pos: 0, geos: 0 };
      for (let i = m.pos; i < b.pos.length; i += 3) b.pos.a[i + 1] += fn(b.pos.a[i], b.pos.a[i + 2]);
    }
  }

  /** Flat quad with an explicit normal (window panes, facade stripes). */
  face(p0, p1, p2, p3, n, color, opts = {}) {
    const b = this.bucket(color, { cast: false, ...opts }), n0 = b.pos.length;
    this._quad(b, p0, p1, p2, p3, n[0], n[1], n[2]);
    const side = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    this._size(b, n0, Math.max(side(p0, p1), side(p1, p2), side(p2, p3), side(p3, p0)));
  }

  /** Emit a quad with explicit normal; winding is auto-corrected to face the normal. */
  _quad(b, p0, p1, p2, p3, nx, ny, nz) {
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
    const order = cx * nx + cy * ny + cz * nz >= 0 ? [p0, p1, p2, p0, p2, p3] : [p0, p2, p1, p0, p3, p2];
    for (const p of order) b.pos.push3(p[0], p[1], p[2]);
    b.nrm.push3(nx, ny, nz);
    b.nrm.push3(nx, ny, nz);
  }

  /**
   * Sweep a rectangular cross-section along a 2D polyline (flat [x,z,...]) with mitred joints.
   * Lateral offsets l0..l1 are measured to the right of the travel direction.
   */
  sweep(pts, closed, l0, l1, y0, y1, color, opts = {}) {
    const n = pts.length / 2;
    const b = this.bucket(color, opts), n0 = b.pos.length;
    let run = 0; // (its size: the length of the run)
    for (let i = 1; i < n + (closed ? 1 : 0); i++) run += Math.hypot(pts[(i % n) * 2] - pts[(i - 1) * 2], pts[(i % n) * 2 + 1] - pts[(i - 1) * 2 + 1]);
    const lat = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const ip = closed ? (i - 1 + n) % n : Math.max(0, i - 1);
      const inx = closed ? (i + 1) % n : Math.min(n - 1, i + 1);
      let d0x = pts[i * 2] - pts[ip * 2], d0z = pts[i * 2 + 1] - pts[ip * 2 + 1];
      let d1x = pts[inx * 2] - pts[i * 2], d1z = pts[inx * 2 + 1] - pts[i * 2 + 1];
      let l = Math.hypot(d0x, d0z);
      if (l < 1e-6) { d0x = d1x; d0z = d1z; l = Math.hypot(d0x, d0z); }
      if (!(l > 1e-6)) { d0x = 1; d0z = 0; l = 1; } // fully degenerate point: any direction, never NaN
      d0x /= l; d0z /= l;
      l = Math.hypot(d1x, d1z);
      if (l < 1e-6) { d1x = d0x; d1z = d0z; } else { d1x /= l; d1z /= l; }
      let ax = d0x + d1x, az = d0z + d1z;
      const al = Math.hypot(ax, az) || 1;
      ax /= al; az /= al;
      const scale = 1 / Math.max(0.35, ax * d1x + az * d1z);
      lat[i * 2] = -az * scale;
      lat[i * 2 + 1] = ax * scale;
    }
    const P = (i, l, y) => [pts[i * 2] + lat[i * 2] * l, y, pts[i * 2 + 1] + lat[i * 2 + 1] * l];
    const segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % n;
      let dx = pts[j * 2] - pts[i * 2], dz = pts[j * 2 + 1] - pts[i * 2 + 1];
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl; dz /= dl;
      const rx = -dz, rz = dx;
      this._quad(b, P(i, l0, y1), P(i, l1, y1), P(j, l1, y1), P(j, l0, y1), 0, 1, 0);
      if (opts.sides === false) continue; // flat ribbon (curb caps, paint)
      // (buried: 'l0' / 'l1' = that side is sunk in a wall and never seen, so it gets no face)
      if (opts.buried !== 'l1') this._quad(b, P(i, l1, y0), P(j, l1, y0), P(j, l1, y1), P(i, l1, y1), rx, 0, rz);
      if (opts.buried !== 'l0') this._quad(b, P(i, l0, y0), P(j, l0, y0), P(j, l0, y1), P(i, l0, y1), -rx, 0, -rz);
    }
    if (!closed && opts.sides !== false) {
      for (const [i, k] of [[0, 1], [n - 1, n - 2]]) {
        let dx = pts[i * 2] - pts[k * 2], dz = pts[i * 2 + 1] - pts[k * 2 + 1];
        const dl = Math.hypot(dx, dz) || 1;
        dx /= dl; dz /= dl;
        this._quad(b, P(i, l0, y0), P(i, l1, y0), P(i, l1, y1), P(i, l0, y1), dx, 0, dz);
      }
    }
    this._size(b, n0, Math.max(run, Math.abs(y1 - y0), Math.abs(l1 - l0)));
  }

  /**
   * Any BufferGeometry (cylinders, cones, extrusions...) placed with a matrix.
   * Re-normalised flat for the faceted low-poly look; merged per colour in build().
   */
  geometry(geo, matrix, color, opts = {}) {
    // (written straight into the bucket's store: a geometry made and dropped for each of the city's thousands of placed
    // pieces was a third of a GB of litter)
    const p = geo.getAttribute('position').array, idx = geo.index?.array, n = idx ? idx.length : p.length / 3, e = matrix.elements;
    const store = this.bucket(color, opts).placed, t0 = store.count;
    store.pos.room(n * 3);
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let k = 0; k < n; k++) {
      const i = (idx ? idx[k] : k) * 3, x = p[i], y = p[i + 1], z = p[i + 2], w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
      const X = Math.fround((e[0] * x + e[4] * y + e[8] * z + e[12]) * w), Y = Math.fround((e[1] * x + e[5] * y + e[9] * z + e[13]) * w), Z = Math.fround((e[2] * x + e[6] * y + e[10] * z + e[14]) * w);
      store.pos.push3(X, Y, Z);
      if (X < x0) x0 = X; if (X > x1) x1 = X;
      if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
      if (Z < z0) z0 = Z; if (Z > z1) z1 = Z;
    }
    store.flatNormals(t0, Math.max(x1 - x0, y1 - y0, z1 - z0));
    if (this.pid >= 0) store.tag(t0, this.pid);
  }

  /**
   * Extrude a footprint polygon {outer, holes} between y0 and y1 → { caps, sides, size }: their triangles' corners
   * (Floats, good until the next call; no bottom cap). THREE.ExtrudeGeometry's triangles, in its order, without the
   * lists and texture coordinates it makes on the way.
   */
  _extrudeParts(poly, y0, y1) {
    const depth = Math.max(0.01, y1 - y0), caps = CAPS, sides = SIDES;
    caps.length = sides.length = 0;
    const ring = (o) => { // (its points, a repeated one dropped)
      const out = [];
      for (const [x, z] of o) { const q = out[out.length - 1]; if (!q || q.x !== x || q.y !== z) out.push(new THREE.Vector2(x, z)); }
      return out;
    };
    const outer = ring(poly.outer), holes = [];
    for (const h of poly.holes ?? []) if (h.length >= 3) holes.push(ring(h));
    if (!THREE.ShapeUtils.isClockWise(outer)) {
      outer.reverse();
      for (const h of holes) if (THREE.ShapeUtils.isClockWise(h)) h.reverse();
    }
    for (const r of [outer, ...holes]) dropRepeats(r);
    const flat = [outer, ...holes].flat(); // (before the triangulation, which may drop a ring's closing point)
    const faces = THREE.ShapeUtils.triangulateShape(outer, holes);
    // the shape's (x, z) laid flat, its extrusion running down from y1
    const s = Math.sin(Math.PI / 2), c = Math.cos(Math.PI / 2), f = Math.fround, D = f(depth);
    const put = (to, p, low) => {
      const x = f(p.x), v = f(p.y), w = low ? D : 0;
      to.push3(x, f(f(c * v - s * w) + y1), f(s * v + c * w));
    };
    for (const low of [false, true]) for (const t of faces) { // (only the upward-facing cap triangles: the bottom is never seen)
      const P = flat[t[low ? 0 : 2]], Q = flat[t[1]], R = flat[t[low ? 2 : 0]], n0 = caps.length;
      put(caps, P, low); put(caps, Q, low); put(caps, R, low);
      const a = caps.a, ax = a[n0 + 3] - a[n0], az = a[n0 + 5] - a[n0 + 2], bx = a[n0 + 6] - a[n0], bz = a[n0 + 8] - a[n0 + 2];
      if (!(az * bx - ax * bz > 0)) caps.length = n0;
    }
    for (const r of [outer, ...holes]) for (let j = r.length - 1; j >= 0; j--) {
      const p = r[j], q = r[j === 0 ? r.length - 1 : j - 1];
      put(sides, p, false); put(sides, q, false); put(sides, p, true);
      put(sides, q, false); put(sides, q, true); put(sides, p, true);
    }
    // caps and sides are one thing: its footprint's span or its height, whichever is more
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of poly.outer) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return { caps, sides, size: Math.max(x1 - x0, z1 - z0, Math.abs(y1 - y0)) };
  }

  /** Extruded polygon slab/solid (land, sidewalks, lawns, railings). */
  extrude(poly, y0, y1, capColor, sideColor = capColor, opts = {}, sideOpts = opts) {
    const { caps, sides, size } = this._extrudeParts(poly, y0, y1);
    if (caps.length) this.bucket(capColor, opts).placed.addFlat(caps, size);
    if (sides.length) this.bucket(sideColor, sideOpts).placed.addFlat(sides, size);
  }

  /** Building shell with facade-pattern attributes (window grid style + glass colour); roof cap in roofColor. */
  building(poly, y0, y1, color, facade, roofColor = color, opts = {}) {
    // a solid block standing on the street: what the view can't see past (occlusion.js), when this.solids is a list
    if (this.solids && y0 <= 0.5 && y1 >= 3) this.solids.push({ o: poly.outer, y1 });
    const fc = new THREE.Color(facade.color);
    const { caps, sides, size } = this._extrudeParts(poly, y0, y1);
    [caps, sides].forEach((part, i) => {
      if (!part.length) return;
      const store = this.bucket(i === 1 ? color : roofColor, { ...opts, facade: true }).placed;
      store.addFlat(part, size);
      const fa = store.extraOf('facade', 4), col = store.extraOf('facadeColor', 3);
      const style = i === 1 ? facade.style : 0, raised = y0 > 1 ? 1 : 0; // (raised: no street level to dress)
      for (let k = part.length / 3; k > 0; k--) {
        fa.push3(style, y1, y0);
        fa.push(raised);
        col.push3(fc.r, fc.g, fc.b);
      }
    });
  }

  /**
   * A picture on a wall — a shop window's interior or a blade sign's face (shopfronts.js) — for the facade shader to
   * paint from the shop atlas (shop-atlas.js): the upright rectangle from p to q ([x, z], either order) between y0 and
   * y1, facing n ([nx, nz]). `tile` = the atlas picture, `lit` = it glows after dark, `repeat` (m) = the picture
   * repeats across the glass about every so many metres (0: once), `size` = the thing it's part of (m: see _size).
   * It merges with the building shells (no draw call of its own); its vertex colour is `color` (a sign's panel, a
   * name board take it).
   */
  shopQuad(p, q, y0, y1, n, tile, lit, color, repeat = 0, size = 0, z = 0) {
    const W = Math.hypot(q[0] - p[0], q[1] - p[1]), panes = repeat > 0 ? Math.max(1, Math.round(W / repeat)) : 1;
    this.facadeQuad(p, q, y0, y1, n, 4 + 2 * tile + (lit ? 1 : 0), color, { panes, size, z }); // (z: a wide sign word's share of its strip)
  }

  /**
   * A wall quad p → q from y0 to y1 facing n = [nx, nz], in facade `style`, laid out across its own width: its
   * facadeColor is (u of its left edge, its width / panes — signed along u —, z). The shop windows and signs use it
   * (shopQuad), and patterns drawn per face (the MCC's slit windows, mcc.js).
   */
  facadeQuad(p, q, y0, y1, n, style, color, { panes = 1, z = 0, size = 0 } = {}) {
    // the shader's u runs along (−nz, nx), which is leftward as seen from in front: start from the left edge
    const tx = -n[1], tz = n[0];
    if ((q[0] - p[0]) * tx + (q[1] - p[1]) * tz > 0) [p, q] = [q, p];
    const uL = p[0] * tx + p[1] * tz, uR = q[0] * tx + q[1] * tz, W = Math.hypot(q[0] - p[0], q[1] - p[1]);
    let c = this.shopQuads.get(color);
    if (!c) this.shopQuads.set(color, (c = new TriStore()));
    const du = (uR - uL) / panes;
    const P = [[p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]];
    const ax = P[1][0] - P[0][0], az = P[1][2] - P[0][2]; // (wound to face n: (p→q) × up points along (−az, ax))
    const order = -az * n[0] + ax * n[1] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    const fac = c.extraOf('facade', 4), col = c.extraOf('facadeColor', 3);
    for (const k of order) {
      c.pos.push3(P[k][0], P[k][1], P[k][2]);
      fac.push3(style, y1, y0);
      fac.push(0);
      col.push3(uL, du, z);
    }
    for (let t = 0; t < 2; t++) { c.nrm.push3(n[0], 0, n[1]); c.size.push(Math.max(W, y1 - y0, size)); }
  }

  /** The shop quads gathered so far go into their colours' buckets (before the buckets are merged). */
  _flushShopQuads() {
    for (const [color, c] of this.shopQuads) this.bucket(color, { facade: true }).quads = c;
    this.shopQuads.clear();
  }

  /**
   * Tapered rectangular tower (the Hancock's battered walls): footprint (hw0, hd0) at y0 narrowing
   * linearly to (hw1, hd1) at y1, centred on (cx, cz) and turned by rot. Walls carry the facade window
   * pattern (lit at night like any building); the roof is a flat cap.
   */
  taperedBuilding(cx, cz, rot, hw0, hd0, hw1, hd1, y0, y1, color, facade, roofColor = color) {
    const ux = Math.cos(rot), uz = -Math.sin(rot), vx = Math.sin(rot), vz = Math.cos(rot);
    const corner = (sa, sb, hw, hd, y) => new THREE.Vector3(cx + sa * hw * ux + sb * hd * vx, y, cz + sa * hw * uz + sb * hd * vz);
    const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const lo = ring.map(([a, b]) => corner(a, b, hw0, hd0, y0)), hi = ring.map(([a, b]) => corner(a, b, hw1, hd1, y1));
    const fc = new THREE.Color(facade.color);
    const pack = (tris, style, bucketColor) => {
      const pos = [], fa = [], col = [];
      for (const t of tris) for (const v of t) { pos.push(v.x, v.y, v.z); fa.push(style, y1, y0, 0); col.push(fc.r, fc.g, fc.b); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      geo.setAttribute('facade', new THREE.Float32BufferAttribute(fa, 4));
      geo.setAttribute('facadeColor', new THREE.Float32BufferAttribute(col, 3));
      geo.userData.size = Math.max(2 * hw0, 2 * hd0, y1 - y0);
      this.bucket(bucketColor, { facade: true }).geos.push(geo);
    };
    const walls = [];
    const c = new THREE.Vector3(cx, (y0 + y1) / 2, cz), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      let quad = [lo[i], lo[j], hi[j], hi[i]];
      n.crossVectors(e1.subVectors(quad[1], quad[0]), e2.subVectors(quad[3], quad[0]));
      m.addVectors(lo[i], hi[j]).multiplyScalar(0.5).sub(c);
      if (n.dot(m) < 0) quad = [lo[j], lo[i], hi[i], hi[j]]; // wind outwards
      walls.push([quad[0], quad[1], quad[2]], [quad[0], quad[2], quad[3]]);
    }
    pack(walls, facade.style, color);
    let cap = [hi[0], hi[1], hi[2], hi[3]];
    n.crossVectors(e1.subVectors(cap[1], cap[0]), e2.subVectors(cap[2], cap[0]));
    if (n.y < 0) cap = cap.reverse();
    pack([[cap[0], cap[1], cap[2]], [cap[0], cap[2], cap[3]]], 0, roofColor);
  }

  /** Pyramid / dome-ish roof from a footprint ring up to an apex above its centroid. */
  roof(ring, y, h, color, opts = {}) {
    let cx = 0, cz = 0;
    for (const [x, z] of ring) { cx += x; cz += z; }
    cx /= ring.length;
    cz /= ring.length;
    const b = this.bucket(color, opts), n0 = b.pos.length;
    let span = h;
    for (const [x, z] of ring) span = Math.max(span, 2 * Math.hypot(x - cx, z - cz));
    const apex = [cx, y + h, cz];
    for (let i = 0; i < ring.length; i++) {
      const p = [ring[i][0], y, ring[i][1]], q = [ring[(i + 1) % ring.length][0], y, ring[(i + 1) % ring.length][1]];
      const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2];
      const bx = apex[0] - p[0], by = apex[1] - p[1], bz = apex[2] - p[2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const L = Math.hypot(nx, ny, nz) || 1;
      let tri = [p, q, apex];
      if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; tri = [q, p, apex]; }
      for (const v of tri) b.pos.push3(v[0], v[1], v[2]);
      b.nrm.push3(nx / L, ny / L, nz / L);
    }
    this._size(b, n0, span);
  }

  /**
   * The buckets as merging jobs for mesh-work.js (in bucket order), and the shader classes their meshes take:
   * each bucket's pieces in one triangle list. The buckets go.
   */
  _jobs() {
    this._flushShopQuads();
    const jobs = [], classes = new Map(); // class key → its shader and flags (classOf)
    for (const b of this.buckets.values()) {
      const stores = [b.plain, b.placed, b.quads].filter((t) => t?.count);
      if (!stores.length) continue;
      // a bucket holding any smashable pole: every vertex in it carries a pole id (−1 = not a pole)
      const hasPid = stores.some((t) => t.pid);
      const cls = classOf(b, hasPid, classes);
      jobs.push({
        attrs: storeAttrs(stores, hasPid), // (the bucket's own are emptied into it)
        sunk: b.sunk, // (sunk = trench / ramp pieces ride the ground fully; water stays flat)
        cls: { key: cls.key, keep: cls.keep, vc: cls.vc, glows: cls.glows, exactNormals: cls.exactNormals, silhouette: cls.silhouette, cast: cls.cast },
        rgb: cls.vc ? srgbBytes(b.color) : null,
        glowRgb: cls.glows ? srgbBytes(b.lit) : null,
      });
    }
    this.buckets.clear();
    return { jobs, classes };
  }

  /**
   * The static city, merged here and now: one mesh per shader (and its offset / shadow flags) per map square, tall
   * or low, small things or big — the colour rides on the vertices, so a square's hundred-odd colours draw in a
   * handful of calls — and a fog silhouette per square (mesh-work.js; draw-distance.js: small things too small to
   * make out from here aren't drawn; past the fog the low ones go, and a square wholly lost in it draws its tall
   * ones as one fog-coloured silhouette).
   */
  build() {
    const { jobs, classes } = this._jobs();
    const res = runPass(jobs, groundEnv());
    const group = new THREE.Group();
    group.name = 'static-city';
    for (const m of res.meshes) group.add(staticMesh(m, classes));
    for (const s of res.silhouettes) group.add(silhouetteMesh(s));
    this.stats = { meshes: res.meshes.length + res.silhouettes.length, triangles: res.triangles, silhouettes: res.silhouettes.length };
    return group;
  }

  /**
   * The same city, merged off the main thread a ring of map squares at a time round `focus` (mesh-stream.js): hook
   * onMesh, then start() it; its group fills as the squares come in, and `near` resolves once those round the
   * focus are in.
   */
  buildStreamed(focus) {
    const { jobs, classes } = this._jobs();
    const stream = new MeshStream(classes, focus, jobs, groundEnv());
    this.stats = stream.stats;
    return stream;
  }
}

/** What the drape needs (mesh-work.js): the ground lookup grid and the water level. */
function groundEnv() {
  return { grid: terrainGrid() ?? { x0: 0, z0: 0, nx: 2, nz: 2, cell: 1e9, h: new Float32Array(4) }, waterY: WATER_Y };
}

// --- sorting the triangles into meshes (mesh-work.js does the sorting; these are the three.js ends) ------------

/** The mesh class a bucket's triangles join (`classes`: this build's, by key): its shader and the flags that make
 *  a separate draw call. (Only the bucket's flags are kept, not the bucket: its vertex arrays go once it's filed.) */
function classOf(b, hasPid, classes) {
  const { color, cast, receive, offset, surface } = b, facade = !!b.facade, pool = !!b.pool;
  let key, make, vc = true, keep = false, silhouette = true;
  let glows = false; // (lit: its after-dark glow colour rides on the vertices too)
  if (pool) { key = 'pool'; make = () => lightPoolVC(); keep = true; silhouette = false; }
  else if (b.lit) { key = `lit|${offset}`; make = () => toonLitVC({ offset }); keep = true; glows = true; }
  else if (b.glow) { key = 'glow'; make = () => unlitVC(); keep = true; }
  else if (b.grate) { const airy = b.grate === 'fence'; key = `grate|${color}|${airy}`; make = () => grateMaterial(color, undefined, airy); vc = false; silhouette = false; }
  else if (b.treeShadow) { key = 'treeShadow'; make = () => treeShadowMaterial(); vc = false; silhouette = false; }
  else if (b.foliage) { key = 'foliage'; make = () => toonFoliageVC(); }
  else if (b.thin) { key = 'thin'; make = () => toonThinVC(); silhouette = false; }
  else if (b.tier1) { key = 'tier1'; make = () => toonTier1VC(); } // (landmark details that pop: the full Tier 1 line)
  else if (facade) { key = 'facade'; make = () => toonFacade(); }
  else if (surface) { key = `surface|${surface}|${offset}`; make = () => toonSurface(surface, { offset }); }
  else { key = `toon|${offset}`; make = () => toonVC({ offset }); }
  if (b.mass) { key += '|mass'; keep = true; }
  key += `|${cast}|${receive}${hasPid ? '|pid' : ''}`;
  let c = classes.get(key);
  if (!c) {
    let mat = null;
    c = { key, vc, glows, keep, cast, receive, pool, exactNormals: facade, silhouette: silhouette && !hasPid, material: () => (mat ??= make()) };
    classes.set(key, c);
  }
  return c;
}

const srgbCache = new Map();
/** A colour's sRGB bytes as written ('#rrggbb' → r, g, b): the shader turns them linear (materials.js toonVC). */
function srgbBytes(color) {
  let v = srgbCache.get(color);
  if (!v) {
    const hex = new THREE.Color(color).getHex(); // (THREE.Color keeps it linear; getHex gives back the sRGB value)
    srgbCache.set(color, (v = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255]));
  }
  return v;
}

/** A geometry's biggest dimension (m). */
function sizeOf(g) {
  if (!g.boundingBox) g.computeBoundingBox();
  const b = g.boundingBox;
  return Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
}

// --- shared low-poly primitives & placement helper (used by city.js and landmarks.js) ------
export const GEO = {
  ico: new THREE.IcosahedronGeometry(1, 0),
  ico2: new THREE.IcosahedronGeometry(1, 2),
  cone6: new THREE.ConeGeometry(1, 1, 6),
  cone12: new THREE.ConeGeometry(1, 1, 12),
  cyl8: new THREE.CylinderGeometry(1, 1, 1, 8),
  cyl16: new THREE.CylinderGeometry(1, 1, 1, 16),
  dome: new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2),
  torus: new THREE.TorusGeometry(1, 0.22, 6, 16),
  pyramid: new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4),
};
const _pm = new THREE.Matrix4();
const _pq = new THREE.Quaternion();
const _pp = new THREE.Vector3();
const _ps = new THREE.Vector3();
const _pe = new THREE.Euler();
/** Matrix for position / scale / rotation (Y, then X, then Z). Reused — consume immediately. */
export function place(x, y, z, sx = 1, sy = 1, sz = 1, rotY = 0, rotX = 0, rotZ = 0) {
  _pe.set(rotX, rotY, rotZ, 'YXZ');
  _pq.setFromEuler(_pe);
  return _pm.compose(_pp.set(x, y, z), _pq, _ps.set(sx, sy, sz));
}
