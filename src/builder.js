// builder.js — batches static geometry into one merged mesh per material colour (mergeGeometries).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toon, toonFacade, toonSurface, toonLit, lightPool, unlit, grateMaterial } from './materials.js';
import { drapeGeometry } from './terrain.js';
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

export class StaticBuilder {
  constructor() {
    this.buckets = new Map();
    this.corners = new Float32Array(24);
    this.normals = new Float32Array(18);
    // the smashable pole being emitted (poles.js), or −1: boxes / beams / geometry() emitted while it's set
    // carry its id in a `pid` vertex attribute (−1 everywhere else in the same buckets), so one pole can be
    // found in the merged meshes and knocked out later
    this.pid = -1;
  }

  /** Tag the vertices just emitted into bucket `b` (from float index n0) with the current pole id. */
  _tag(b, n0) {
    if (this.pid < 0) return;
    b.pid ??= [];
    while (b.pid.length < n0 / 3) b.pid.push(-1); // whatever else went into the bucket meanwhile
    for (let i = n0; i < b.pos.length; i += 3) b.pid.push(this.pid);
  }

  bucket(color, { cast = true, receive = true, offset = 0, facade = false, glow = false, grate = false, surface = null, sunk = false, lit = null, pool = false, mass = false } = {}) {
    const key = `${color}|${cast}|${receive}|${offset}|${facade}|${glow}|${grate}|${surface}|${sunk}|${lit}|${pool}|${mass}`;
    let b = this.buckets.get(key);
    if (!b) {
      // lit = glow colour after dark (toonLit); pool = additive ground light pool (night only); mass = lots of
      // little pieces that read together as one patch from afar (flower-bed blooms): never cut for size
      b = { color, cast: cast && !glow && !grate && !pool, receive: receive && !pool, offset, facade, glow, grate, surface, sunk, lit, pool, mass, pos: [], nrm: [], geos: [] };
      this.buckets.set(key, b);
    }
    return b;
  }

  _emitBox(b, bottom) {
    const n0 = b.pos.length;
    const c = this.corners;
    const N = this.normals;
    for (let f = 0; f < 6; f++) {
      if (f === 3 && !bottom) continue;
      const F = FACES[f];
      const nx = N[f * 3], ny = N[f * 3 + 1], nz = N[f * 3 + 2];
      const a = F[3] * 3, bb = F[4] * 3, cc = F[5] * 3, d = F[6] * 3;
      for (const i of [a, bb, cc, a, cc, d]) {
        b.pos.push(c[i], c[i + 1], c[i + 2]);
        b.nrm.push(nx, ny, nz);
      }
    }
    this._tag(b, n0);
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
    this._emitBox(this.bucket(color, opts), opts.bottom);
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
    this._emitBox(this.bucket(color, opts), opts.bottom);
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
    this._emitBox(this.bucket(color, opts), true);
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
    const v = [x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z1, x1, y, z0, x0, y, z0];
    for (let i = 0; i < 18; i += 3) {
      b.pos.push(v[i], v[i + 1], v[i + 2]);
      b.nrm.push(0, 1, 0);
    }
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
    this.bucket(color, { cast: false, grate: true }).geos.push(g);
  }

  /** Snapshot of how much geometry every bucket holds (for shiftSince). */
  mark() {
    const m = new Map();
    for (const [k, b] of this.buckets) m.set(k, { pos: b.pos.length, geos: b.geos.length });
    return m;
  }

  /** Lift everything emitted since `mark` by dy (e.g. a whole bridge raised onto a viaduct). */
  shiftSince(mark, dy) {
    for (const [k, b] of this.buckets) {
      const m = mark.get(k) ?? { pos: 0, geos: 0 };
      for (let i = m.pos + 1; i < b.pos.length; i += 3) b.pos[i] += dy;
      for (let i = m.geos; i < b.geos.length; i++) {
        b.geos[i].translate(0, dy, 0);
        const f = b.geos[i].getAttribute('facade');
        if (f) for (let j = 0; j < f.count; j++) { f.setY(j, f.getY(j) + dy); f.setZ(j, f.getZ(j) + dy); }
      }
    }
  }

  /** Lift every vertex emitted since `mark` by fn(x, z) — bends straight runs into a climb (flat shading
   *  derives its normals from the faces, so nothing else needs fixing). Plain triangles only. */
  warpSince(mark, fn) {
    for (const [k, b] of this.buckets) {
      const m = mark.get(k) ?? { pos: 0, geos: 0 };
      for (let i = m.pos; i < b.pos.length; i += 3) b.pos[i + 1] += fn(b.pos[i], b.pos[i + 2]);
    }
  }

  /** Flat quad with an explicit normal (window panes, facade stripes). */
  face(p0, p1, p2, p3, n, color, opts = {}) {
    this._quad(this.bucket(color, { cast: false, ...opts }), p0, p1, p2, p3, n[0], n[1], n[2]);
  }

  /** Emit a quad with explicit normal; winding is auto-corrected to face the normal. */
  _quad(b, p0, p1, p2, p3, nx, ny, nz) {
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
    const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
    const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
    const order = cx * nx + cy * ny + cz * nz >= 0 ? [p0, p1, p2, p0, p2, p3] : [p0, p2, p1, p0, p3, p2];
    for (const p of order) {
      b.pos.push(p[0], p[1], p[2]);
      b.nrm.push(nx, ny, nz);
    }
  }

  /**
   * Sweep a rectangular cross-section along a 2D polyline (flat [x,z,...]) with mitred joints.
   * Lateral offsets l0..l1 are measured to the right of the travel direction.
   */
  sweep(pts, closed, l0, l1, y0, y1, color, opts = {}) {
    const n = pts.length / 2;
    const b = this.bucket(color, opts);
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
      this._quad(b, P(i, l1, y0), P(j, l1, y0), P(j, l1, y1), P(i, l1, y1), rx, 0, rz);
      this._quad(b, P(i, l0, y0), P(j, l0, y0), P(j, l0, y1), P(i, l0, y1), -rx, 0, -rz);
    }
    if (!closed && opts.sides !== false) {
      for (const [i, k] of [[0, 1], [n - 1, n - 2]]) {
        let dx = pts[i * 2] - pts[k * 2], dz = pts[i * 2 + 1] - pts[k * 2 + 1];
        const dl = Math.hypot(dx, dz) || 1;
        dx /= dl; dz /= dl;
        this._quad(b, P(i, l0, y0), P(i, l1, y0), P(i, l1, y1), P(i, l0, y1), dx, 0, dz);
      }
    }
  }

  /**
   * Any BufferGeometry (cylinders, cones, extrusions...) placed with a matrix.
   * Re-normalised flat for the faceted low-poly look; merged per colour in build().
   */
  geometry(geo, matrix, color, opts = {}) {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(matrix);
    for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name);
    g.clearGroups();
    g.computeVertexNormals();
    if (this.pid >= 0) g.setAttribute('pid', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(this.pid), 1));
    this.bucket(color, opts).geos.push(g);
  }

  /** Extrude a footprint polygon {outer, holes} between y0 and y1 → [caps, sides] geometries (no bottom cap). */
  _extrudeParts(poly, y0, y1) {
    const shape = new THREE.Shape(poly.outer.map(([x, z]) => new THREE.Vector2(x, z)));
    for (const h of poly.holes ?? []) if (h.length >= 3) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, z))));
    const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.01, y1 - y0), bevelEnabled: false, curveSegments: 1 });
    g.rotateX(Math.PI / 2); // shape (x, z) → world xz; extrusion runs downward from y = 0
    g.translate(0, y1, 0);
    const pos = g.getAttribute('position').array;
    const parts = [null, null];
    for (const grp of g.groups) {
      let arr = pos.slice(grp.start * 3, (grp.start + grp.count) * 3);
      if (grp.materialIndex === 0) {
        // keep only upward-facing cap triangles (the bottom is never seen)
        const keep = [];
        for (let i = 0; i < arr.length; i += 9) {
          const ax = arr[i + 3] - arr[i], az = arr[i + 5] - arr[i + 2];
          const bx = arr[i + 6] - arr[i], bz = arr[i + 8] - arr[i + 2];
          if (az * bx - ax * bz > 0) for (let k = 0; k < 9; k++) keep.push(arr[i + k]);
        }
        arr = new Float32Array(keep);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      geo.computeVertexNormals();
      parts[grp.materialIndex] = parts[grp.materialIndex] ? mergeGeometries([parts[grp.materialIndex], geo]) : geo;
    }
    g.dispose();
    return parts;
  }

  /** Extruded polygon slab/solid (land, sidewalks, lawns, railings). */
  extrude(poly, y0, y1, capColor, sideColor = capColor, opts = {}, sideOpts = opts) {
    const [caps, sides] = this._extrudeParts(poly, y0, y1);
    if (caps?.getAttribute('position').count) this.bucket(capColor, opts).geos.push(caps);
    if (sides?.getAttribute('position').count) this.bucket(sideColor, sideOpts).geos.push(sides);
  }

  /** Building shell with facade-pattern attributes (window grid style + glass colour); roof cap in roofColor. */
  building(poly, y0, y1, color, facade, roofColor = color, opts = {}) {
    const fc = new THREE.Color(facade.color);
    const parts = this._extrudeParts(poly, y0, y1);
    parts.forEach((geo, i) => {
      if (!geo?.getAttribute('position').count) return;
      const n = geo.getAttribute('position').count;
      const fa = new Float32Array(n * 4), col = new Float32Array(n * 3);
      const style = i === 1 ? facade.style : 0;
      for (let k = 0; k < n; k++) {
        fa[k * 4] = style; fa[k * 4 + 1] = y1; fa[k * 4 + 2] = y0;
        col[k * 3] = fc.r; col[k * 3 + 1] = fc.g; col[k * 3 + 2] = fc.b;
      }
      geo.setAttribute('facade', new THREE.BufferAttribute(fa, 4));
      geo.setAttribute('facadeColor', new THREE.BufferAttribute(col, 3));
      this.bucket(i === 1 ? color : roofColor, { ...opts, facade: true }).geos.push(geo);
    });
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
    const b = this.bucket(color, opts);
    const apex = [cx, y + h, cz];
    for (let i = 0; i < ring.length; i++) {
      const p = [ring[i][0], y, ring[i][1]], q = [ring[(i + 1) % ring.length][0], y, ring[(i + 1) % ring.length][1]];
      const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2];
      const bx = apex[0] - p[0], by = apex[1] - p[1], bz = apex[2] - p[2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const L = Math.hypot(nx, ny, nz) || 1;
      let tri = [p, q, apex];
      if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; tri = [q, p, apex]; }
      for (const v of tri) {
        b.pos.push(v[0], v[1], v[2]);
        b.nrm.push(nx / L, ny / L, nz / L);
      }
    }
  }

  build() {
    const group = new THREE.Group();
    group.name = 'static-city';
    let triangles = 0;
    for (const b of this.buckets.values()) {
      const geos = [];
      if (b.pos.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
        geos.push(g);
      }
      geos.push(...b.geos);
      // a bucket holding any smashable pole: every vertex in it carries a pole id (−1 = not a pole)
      if (b.pid || b.geos.some((g) => g.getAttribute('pid'))) {
        for (const g of geos) {
          if (g.getAttribute('pid')) continue;
          const ids = new Float32Array(g.getAttribute('position').count).fill(-1);
          if (g === geos[0] && b.pos.length && b.pid) ids.set(b.pid.slice(0, ids.length));
          g.setAttribute('pid', new THREE.BufferAttribute(ids, 1));
        }
      }
      if (!geos.length) continue;
      let merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      for (const g of geos) if (g !== merged) g.dispose();
      merged = drapeGeometry(merged, b.sunk); // onto the real ground relief (water stays flat; sunk = trench / ramp pieces ride it fully)
      triangles += merged.getAttribute('position').count / 3;
      const material = b.pool ? lightPool(b.color) : b.lit ? toonLit(b.color, b.lit, { offset: b.offset }) : b.glow ? unlit(b.color) : b.grate ? grateMaterial(b.color) : b.facade ? toonFacade(b.color) : b.surface ? toonSurface(b.color, b.surface, { offset: b.offset }) : toon(b.color, { offset: b.offset });
      // big buckets are cut into neighbourhood chunks so frustum culling skips everything off-screen
      for (const geo of merged.getAttribute('position').count / 3 > CHUNK_MIN ? splitByCell(merged, CHUNK) : [merged]) {
        geo.computeBoundingSphere();
        const mesh = new THREE.Mesh(geo, material);
        // (draw-distance.js: too small to see from here, it isn't drawn — but anything that glows is kept, as a
        // bright speck still shows: the lamp heads and lit windows down a long road at dusk)
        mesh.userData.feat = b.glow || b.lit || b.pool || b.mass ? Infinity : longestEdge(geo);
        mesh.castShadow = b.cast;
        mesh.receiveShadow = b.receive;
        mesh.matrixAutoUpdate = false;
        if (b.pool) mesh.userData.pool = true; // (a smashed pole's light pool just goes; it doesn't fly)
        group.add(mesh);
      }
    }
    this.stats = { meshes: group.children.length, triangles };
    this.buckets.clear();
    return group;
  }
}

// --- neighbourhood chunks ----------------------------------------------------------------------
// A bucket spanning the whole map is cut into CHUNK-sized squares (by triangle centroid), so frustum culling
// skips what's off-screen. Small buckets stay whole to keep draw calls down. 400 m, not smaller: the low chase
// views (and the open-road tilt) can see to the horizon, where every bucket × square is a draw call — this
// halves them there for ~15% more triangles drawn close up.
const CHUNK = 400, CHUNK_MIN = 4000;

/** The longest triangle edge in a geometry (m): about the size of the biggest thing in it. */
function longestEdge(geo) {
  const p = geo.getAttribute('position').array, idx = geo.index?.array;
  const n = idx ? idx.length : p.length / 3;
  let m = 0;
  for (let t = 0; t + 2 < n; t += 3) {
    const a = (idx ? idx[t] : t) * 3, b = (idx ? idx[t + 1] : t + 1) * 3, c = (idx ? idx[t + 2] : t + 2) * 3;
    const abx = p[b] - p[a], aby = p[b + 1] - p[a + 1], abz = p[b + 2] - p[a + 2];
    const bcx = p[c] - p[b], bcy = p[c + 1] - p[b + 1], bcz = p[c + 2] - p[b + 2];
    const cax = p[a] - p[c], cay = p[a + 1] - p[c + 1], caz = p[a + 2] - p[c + 2];
    m = Math.max(m, abx * abx + aby * aby + abz * abz, bcx * bcx + bcy * bcy + bcz * bcz, cax * cax + cay * cay + caz * caz);
  }
  return Math.sqrt(m);
}

/** Split a non-indexed geometry into one geometry per CHUNK cell. */
function splitByCell(geo, cell) {
  if (geo.index) geo = geo.toNonIndexed();
  const pos = geo.getAttribute('position').array, tris = pos.length / 9;
  const cellOf = new Int32Array(tris), counts = new Map();
  for (let t = 0; t < tris; t++) {
    const o = t * 9;
    const cx = Math.floor((pos[o] + pos[o + 3] + pos[o + 6]) / (3 * cell)), cz = Math.floor((pos[o + 2] + pos[o + 5] + pos[o + 8]) / (3 * cell));
    const k = (cx + 1024) * 2048 + (cz + 1024);
    cellOf[t] = k;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  if (counts.size < 2) return [geo];
  const names = Object.keys(geo.attributes);
  const parts = new Map();
  for (const [k, n] of counts) parts.set(k, { n: 0, arrays: names.map((nm) => new Float32Array(n * 3 * geo.attributes[nm].itemSize)) });
  for (let t = 0; t < tris; t++) {
    const p = parts.get(cellOf[t]);
    for (let i = 0; i < names.length; i++) {
      const a = geo.attributes[names[i]], s = a.itemSize * 3;
      p.arrays[i].set(a.array.subarray(t * s, t * s + s), p.n * s);
    }
    p.n++;
  }
  geo.dispose();
  return [...parts.values()].map((p) => {
    const g = new THREE.BufferGeometry();
    names.forEach((nm, i) => g.setAttribute(nm, new THREE.BufferAttribute(p.arrays[i], geo.attributes[nm].itemSize)));
    return g;
  });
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
