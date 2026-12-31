// drape.js — the ground relief lookup and the drape of authored-flat geometry onto it, on plain typed arrays and
// without three.js, so the mesh worker (mesh-worker.js) runs the very same arithmetic as the main thread
// (terrain.js keeps the grid and answers groundAt from it with groundOn below).

import { freeArray } from './free-array.js';

/** Ground height on a lookup grid {x0, z0, nx, nz, cell, h} at (x, z): bilinear between its posts. */
export function groundOn(grid, x, z) {
  const { x0, z0, nx, nz, cell, h } = grid;
  let fx = (x - x0) / cell, fz = (z - z0) / cell;
  fx = Math.max(0, Math.min(nx - 1.001, fx));
  fz = Math.max(0, Math.min(nz - 1.001, fz));
  const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
  const k = j * nx + i;
  const a = h[k] + (h[k + 1] - h[k]) * tx;
  const c = h[k + nx] + (h[k + nx + 1] - h[k + nx]) * tx;
  return a + (c - a) * tz;
}

/** How much of the ground's height a point built at height `y` takes: 0 at / below the water surface (it stays
 *  flat), 1 from just below street level up. */
export function liftWeight(y, waterY) {
  const t = Math.max(0, Math.min(1, (y - (waterY + 0.2)) / (-2 - (waterY + 0.2))));
  return t * t * (3 - 2 * t);
}

/**
 * Drape triangles onto the terrain: split those whose horizontal edges are long enough for the ground to curve
 * under them, then lift every vertex by ground × weight(y). Facade window grids (attribute `facade` = style, topY,
 * baseY) move with their walls. `full` lifts every vertex by the whole ground height (pieces below street level that
 * belong to the street: underpass floors, ramp pits).
 * @param {{name:string, array:ArrayLike<number>, itemSize:number, normalized:boolean}[]} list  non-indexed triangles
 * @param {(P:ArrayLike<number>, v:number) => boolean} [keep]  only drape the triangles from vertex v for which this
 *   says yes (by their authored positions P); the rest are left out
 * @returns the draped attributes (all Float32Array), position first, then the rest in their order
 */
export function drapeArrays(grid, waterY, list, full = false, keep = null) {
  // (groundOn / liftWeight, the grid's fields read once rather than per call: the same sums)
  const { x0: gx0, z0: gz0, nx: gnx, nz: gnz, cell: gc, h: gh } = grid;
  const ground = (x, z) => {
    let fx = (x - gx0) / gc, fz = (z - gz0) / gc;
    fx = Math.max(0, Math.min(gnx - 1.001, fx));
    fz = Math.max(0, Math.min(gnz - 1.001, fz));
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const k = j * gnx + i;
    const a = gh[k] + (gh[k + 1] - gh[k]) * tx;
    const c = gh[k + gnx] + (gh[k + gnx + 1] - gh[k + gnx]) * tx;
    return a + (c - a) * tz;
  };
  const w0 = waterY + 0.2, w1 = -2 - (waterY + 0.2);
  const wt = full ? () => 1 : (y) => { const t = Math.max(0, Math.min(1, (y - w0) / w1)); return t * t * (3 - 2 * t); };
  const names = list.map((a) => a.name).sort((a, b) => (a === 'position' ? -1 : b === 'position' ? 1 : 0));
  const attrs = names.map((n) => list.find((a) => a.name === n));
  const sizes = attrs.map((a) => a.itemSize), srcs = attrs.map((a) => a.array);
  const offs = [];
  let stride = 0;
  for (const s of sizes) { offs.push(stride); stride += s; }
  const nIdx = names.indexOf('normal'), nOff = nIdx < 0 ? -1 : offs[nIdx];
  const fIdx = names.indexOf('facade'), fOff = fIdx < 0 ? -1 : offs[fIdx];
  const P = srcs[0], count = P.length / 3;
  // the components the lift moves (position y; facade topY, baseY) as [attribute, component]
  const lifts = [1, ...(fOff >= 0 ? [fOff + 1, fOff + 2] : [])].filter((o) => o < stride).map((o) => {
    let k = 0;
    while (k + 1 < offs.length && offs[k + 1] <= o) k++;
    return [k, o - offs[k]];
  });

  // the output grows as triangles are split
  let cap = Math.ceil(count * 1.15) + 96, n = 0;
  let outs = sizes.map((s) => new Float32Array(cap * s));
  const room = (k) => {
    if (n + k <= cap) return;
    while (cap < n + k) cap *= 2;
    outs = outs.map((o, i) => { const a = new Float32Array(cap * sizes[i]); a.set(o); freeArray(o); return a; });
  };

  // a run of source vertices [v0, v1) from triangles that need no split, copied as they are, then lifted
  const copy = (v0, v1) => {
    const m = v1 - v0;
    room(m);
    for (let k = 0; k < sizes.length; k++) outs[k].set(srcs[k].subarray(v0 * sizes[k], v1 * sizes[k]), n * sizes[k]);
    for (let v = 0; v < m; v++) {
      const i = v0 + v, dy = ground(P[i * 3], P[i * 3 + 2]) * wt(P[i * 3 + 1]);
      for (const [k, c] of lifts) { const s = sizes[k]; outs[k][(n + v) * s + c] = srcs[k][i * s + c] + dy; }
    }
    n += m;
  };
  // a vertex of a split triangle (all its attributes, worked in doubles)
  const write = (p) => {
    const dy = ground(p[0], p[2]) * wt(p[1]);
    let o = 0;
    for (let k = 0; k < sizes.length; k++) {
      const s = sizes[k], dst = outs[k];
      for (let c = 0; c < s; c++, o++) {
        let val = p[o];
        if (o === 1 || (fOff >= 0 && (o === fOff + 1 || o === fOff + 2))) val += dy;
        dst[n * s + c] = val;
      }
    }
    n++;
  };
  const vert = (i) => {
    const v = new Float64Array(stride);
    let o = 0;
    for (let k = 0; k < sizes.length; k++) {
      const arr = srcs[k], s = sizes[k];
      for (let c = 0; c < s; c++) v[o++] = arr[i * s + c];
    }
    return v;
  };
  const mid = (a, b) => {
    const m = new Float64Array(stride);
    for (let i = 0; i < stride; i++) m[i] = (a[i] + b[i]) / 2;
    if (nOff >= 0) {
      const L = Math.hypot(m[nOff], m[nOff + 1], m[nOff + 2]) || 1;
      m[nOff] /= L; m[nOff + 1] /= L; m[nOff + 2] /= L;
    }
    return m;
  };
  // does edge a–b need splitting (its length², or 0)?
  const needs = (ax, ay, az, bx, by, bz) => {
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    if (L2 < 9) return 0; // < 3 m
    if (wt(ay) === 0 && wt(by) === 0) return 0;
    if (L2 > 48 * 48) return L2;
    const dev = ground((ax + bx) / 2, (az + bz) / 2) - (ground(ax, az) + ground(bx, bz)) / 2;
    return Math.abs(dev) > 0.02 ? L2 : 0;
  };
  const emit = (a, b, c, depth) => {
    if (depth < 14) {
      const e0 = needs(a[0], a[1], a[2], b[0], b[1], b[2]), e1 = needs(b[0], b[1], b[2], c[0], c[1], c[2]), e2 = needs(c[0], c[1], c[2], a[0], a[1], a[2]);
      if (e0 || e1 || e2) {
        // split the longest edge that needs it (winding preserved)
        if (e0 >= e1 && e0 >= e2) { const m = mid(a, b); emit(a, m, c, depth + 1); emit(m, b, c, depth + 1); return; }
        if (e1 >= e2) { const m = mid(b, c); emit(b, m, a, depth + 1); emit(m, c, a, depth + 1); return; }
        const m = mid(c, a);
        emit(c, m, b, depth + 1);
        emit(m, a, b, depth + 1);
        return;
      }
    }
    room(3);
    write(a); write(b); write(c);
  };

  let run = -1; // the first vertex of the current run of triangles that need no split (−1: none)
  for (let i = 0; i < count; i += 3) {
    if (keep && !keep(P, i)) {
      if (run >= 0) { copy(run, i); run = -1; }
      continue;
    }
    const ax = P[i * 3], ay = P[i * 3 + 1], az = P[i * 3 + 2];
    const bx = P[i * 3 + 3], by = P[i * 3 + 4], bz = P[i * 3 + 5];
    const cx = P[i * 3 + 6], cy = P[i * 3 + 7], cz = P[i * 3 + 8];
    if (needs(ax, ay, az, bx, by, bz) || needs(bx, by, bz, cx, cy, cz) || needs(cx, cy, cz, ax, ay, az)) {
      if (run >= 0) { copy(run, i); run = -1; }
      emit(vert(i), vert(i + 1), vert(i + 2), 0);
      continue;
    }
    if (run < 0) run = i;
  }
  if (run >= 0) copy(run, count);
  return names.map((name, k) => {
    const array = outs[k].slice(0, n * sizes[k]);
    freeArray(outs[k]);
    return { name, array, itemSize: sizes[k], normalized: attrs[k].normalized };
  });
}
