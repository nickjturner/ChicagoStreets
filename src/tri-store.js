// tri-store.js — the triangles a builder bucket has gathered (builder.js), in typed arrays that grow as they fill. The
// city is millions of triangles; as plain lists of numbers they took over half a GB, and each list's outgrown copies
// were litter an iPhone hadn't swept up when it killed the page. What is the same across a triangle (its flat normal,
// the size of the thing it's part of, its pole) is kept once a triangle; mesh-work.js spreads it over the corners, a
// bucket at a time.
import { freeArray } from './free-array.js';

/** A Float32Array that grows: `a` holds `length` numbers (its spare room beyond that is junk). */
export class Floats {
  constructor() {
    this.a = new Float32Array(0);
    this.length = 0;
  }

  /** Room for k more. */
  room(k) {
    const need = this.length + k;
    if (need <= this.a.length) return;
    const n = Math.max(48, need, Math.ceil(this.a.length * 1.6)), old = this.a;
    if (old.length && old.buffer.transfer) { this.a = new Float32Array(old.buffer.transfer(n * 4)); return; }
    this.a = new Float32Array(n);
    this.a.set(old.subarray(0, this.length));
  }

  push(v) {
    if (this.length === this.a.length) this.room(1);
    this.a[this.length++] = v;
  }

  push3(x, y, z) {
    if (this.length + 3 > this.a.length) this.room(3);
    const a = this.a;
    a[this.length++] = x; a[this.length++] = y; a[this.length++] = z;
  }

  /** Fill up to `n` numbers with v. */
  fillTo(n, v) {
    if (n <= this.length) return;
    this.room(n - this.length);
    this.a.fill(v, this.length, n);
    this.length = n;
  }

  append(array) {
    this.room(array.length);
    this.a.set(array, this.length);
    this.length += array.length;
  }

  view() {
    return this.a.subarray(0, this.length);
  }

  free() {
    freeArray(this.a);
    this.a = new Float32Array(0);
    this.length = 0;
  }
}

/** Triangles: `pos` nine numbers each, `nrm` three (nine once `smooth`: a normal per corner), `size` and `pid` one, and
 *  `extra` (the facade's, the grating's) as they come, per corner. */
export class TriStore {
  constructor() {
    this.pos = new Floats();
    this.nrm = new Floats();
    this.smooth = false;
    this.size = new Floats(); // (may stop short: the rest are Infinity)
    this.pid = null; // (likewise: −1)
    this.extra = null; // name → { itemSize, data: Floats }
  }

  get count() {
    return this.pos.length / 9;
  }

  _smooth() {
    if (this.smooth) return;
    const flat = this.nrm.view(), all = new Floats();
    all.room(flat.length * 3);
    for (let i = 0; i < flat.length; i += 3) for (let k = 0; k < 3; k++) all.push3(flat[i], flat[i + 1], flat[i + 2]);
    this.nrm.free();
    this.nrm = all;
    this.smooth = true;
  }

  extraOf(name, itemSize) {
    this.extra ??= new Map();
    let e = this.extra.get(name);
    if (!e) this.extra.set(name, (e = { itemSize, data: new Floats() }));
    return e.data;
  }

  /** Take in a non-indexed BufferGeometry whose pieces are `size` m across (its own `size` attribute first). */
  addGeometry(g, size) {
    const { position, normal, size: sizes, pid, ...rest } = g.attributes, t0 = this.count, tris = position.count / 3;
    this.pos.append(position.array);
    const N = normal.array;
    if (!this.smooth) {
      for (let i = 0; i < N.length; i += 9) {
        if (N[i] !== N[i + 3] || N[i + 1] !== N[i + 4] || N[i + 2] !== N[i + 5] || N[i] !== N[i + 6] || N[i + 1] !== N[i + 7] || N[i + 2] !== N[i + 8]) { this._smooth(); break; }
      }
    }
    if (this.smooth) this.nrm.append(N);
    else for (let i = 0; i < N.length; i += 9) this.nrm.push3(N[i], N[i + 1], N[i + 2]);
    this.size.fillTo(t0, Infinity);
    if (sizes) for (let t = 0; t < tris; t++) this.size.push(sizes.array[t * 3]);
    else this.size.fillTo(t0 + tris, size);
    if (pid) this.tag(t0, pid.array[0]);
    for (const [name, a] of Object.entries(rest)) this.extraOf(name, a.itemSize).append(a.array);
  }

  /** The corners of the triangles from t0 on are in: their flat normals (reckoned as THREE does), and their size. */
  flatNormals(t0, size) {
    const p = this.pos.a, f = Math.fround;
    for (let i = t0 * 9; i < this.pos.length; i += 9) {
      const cx = p[i + 6] - p[i + 3], cy = p[i + 7] - p[i + 4], cz = p[i + 8] - p[i + 5], ax = p[i] - p[i + 3], ay = p[i + 1] - p[i + 4], az = p[i + 2] - p[i + 5];
      const x = f(cy * az - cz * ay), y = f(cz * ax - cx * az), z = f(cx * ay - cy * ax), k = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      for (let n = this.smooth ? 3 : 1; n > 0; n--) this.nrm.push3(x * k, y * k, z * k);
    }
    this.size.fillTo(t0, Infinity);
    this.size.fillTo(this.count, size);
  }

  /** Take in flat triangles, `corners` (Floats) nine numbers each, of a thing `size` m across. */
  addFlat(corners, size) {
    const t0 = this.count;
    this.pos.append(corners.view());
    this.flatNormals(t0, size);
  }

  /** The triangles from t0 on belong to pole `id`. */
  tag(t0, id) {
    this.pid ??= new Floats();
    this.pid.fillTo(t0, -1);
    this.pid.fillTo(this.count, id);
  }

  free() {
    for (const f of [this.pos, this.nrm, this.size, this.pid, ...[...(this.extra?.values() ?? [])].map((e) => e.data)]) f?.free();
  }
}

/** The stores' triangles, one store after the next, as a merging job's attributes (mesh-work.js; `perTri`: one value a
 *  triangle, not a corner). The stores are emptied. */
export function storeAttrs(stores, hasPid) {
  const on = stores.filter((s) => s.count);
  if (on.some((s) => s.smooth)) for (const s of on) s._smooth();
  for (const s of on) { s.size.fillTo(s.count, Infinity); if (hasPid) (s.pid ??= new Floats()).fillTo(s.count, -1); }
  const join = (parts) => {
    if (parts.length === 1) { // (its own array, cut to length)
      const { a, length } = parts[0], b = a.buffer;
      parts[0].a = new Float32Array(0); parts[0].length = 0;
      return b.transfer ? new Float32Array(b.transfer(length * 4)) : a.slice(0, length);
    }
    const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p.view(), o); o += p.length; p.free(); }
    return out;
  };
  const attr = (name, itemSize, parts, perTri = false) => ({ name, array: join(parts), itemSize, normalized: false, perTri });
  const out = [
    attr('position', 3, on.map((s) => s.pos)),
    attr('normal', 3, on.map((s) => s.nrm), !on[0].smooth),
    attr('size', 1, on.map((s) => s.size), true),
  ];
  const names = on[0].extra ? [...on[0].extra] : [];
  if (on.some((s) => (s.extra?.size ?? 0) !== names.length)) throw new Error('a builder bucket mixes pieces with and without extra attributes');
  for (const [name, { itemSize }] of names) out.push(attr(name, itemSize, on.map((s) => s.extra.get(name).data)));
  if (hasPid) out.push(attr('pid', 1, on.map((s) => s.pid), true));
  return out;
}
