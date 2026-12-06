// terrain.js — gentle real-world ground relief for the diorama.
//
// The baked map carries a smoothed elevation grid (USGS NED / Copernicus, metres relative to a
// downtown datum). On top of that every river bridge gets a soft approach rise, like Chicago's
// bascule crossings. Everything static is authored flat and then *draped* onto this field once at
// load (adaptive tessellation + vertical displacement), so roads, curbs, sidewalks, bridge decks,
// buildings, the 'L' and props all share one surface; the river and lake stay perfectly flat.
// Dynamic things (cars, trains, camera) ask groundAt(x, z) for the same height.
import * as THREE from 'three';
import { WATER_Y } from './mapData.js';

export const BRIDGE_RISE = 1.8; // m — decks sit clearly above the banks (and ~7 m over the water)
const BRIDGE_FALL = 58; // m — distance over which an approach eases back to grade (≤ ~5.5 % slope)
const CELL = 4; // lookup grid resolution (m)
const MARGIN = 120;

let grid = null; // { x0, z0, nx, nz, h: Float32Array }

const smoother = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/** Catmull-Rom sampler over the baked elevation grid (C1-smooth, interpolating). */
function demSampler(E) {
  if (!E?.cm?.length) return () => 0;
  const { x0, z0, step, cols, rows } = E;
  const v = Float32Array.from(E.cm, (c) => c / 100);
  const at = (c, r) => v[Math.max(0, Math.min(rows - 1, r)) * cols + Math.max(0, Math.min(cols - 1, c))];
  const cr = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  return (x, z) => {
    const fx = (x - x0) / step, fz = (z - z0) / step;
    const c = Math.floor(fx), r = Math.floor(fz), tx = fx - c, tz = fz - r;
    const row = (rr) => cr(at(c - 1, rr), at(c, rr), at(c + 1, rr), at(c + 2, rr), tx);
    return cr(row(r - 1), row(r), row(r + 1), row(r + 2), tz);
  };
}

/** Build the lookup grid from the map's elevation + bridge spans. Call once before building the city. */
export function initTerrain(map) {
  const b = map.bounds;
  const x0 = b.minX - MARGIN, z0 = b.minZ - MARGIN;
  const nx = Math.ceil((b.maxX - b.minX + 2 * MARGIN) / CELL) + 1;
  const nz = Math.ceil((b.maxZ - b.minZ + 2 * MARGIN) / CELL) + 1;
  const h = new Float32Array(nx * nz);
  const dem = demSampler(map.elevation);
  const spans = (map.bridges ?? [])
    .filter((br) => br.pts?.length >= 2)
    .map((br) => {
      const [ax, az] = br.pts[0], [bx, bz] = br.pts[br.pts.length - 1];
      const r = BRIDGE_FALL + br.w / 2;
      return { ax, az, bx, bz, x0: Math.min(ax, bx) - r, x1: Math.max(ax, bx) + r, z0: Math.min(az, bz) - r, z1: Math.max(az, bz) + r, core: br.w / 2 };
    });
  for (let j = 0; j < nz; j++) {
    const z = z0 + j * CELL;
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * CELL;
      let rise = 0;
      for (const s of spans) {
        if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
        const dx = s.bx - s.ax, dz = s.bz - s.az;
        const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
        const d = Math.max(0, Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) - s.core);
        if (d < BRIDGE_FALL) rise = Math.max(rise, BRIDGE_RISE * smoother(1 - d / BRIDGE_FALL));
      }
      h[j * nx + i] = dem(x, z) + rise;
    }
  }
  grid = { x0, z0, nx, nz, h };
  let lo = Infinity, hi = -Infinity;
  for (const v of h) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return { min: lo, max: hi, source: map.elevation?.source ?? 'flat (no elevation data)' };
}

/** Ground height (m) of the street grade at (x, z). */
export function groundAt(x, z) {
  if (!grid) return 0;
  const { x0, z0, nx, nz, h } = grid;
  let fx = (x - x0) / CELL, fz = (z - z0) / CELL;
  fx = Math.max(0, Math.min(nx - 1.001, fx));
  fz = Math.max(0, Math.min(nz - 1.001, fz));
  const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
  const k = j * nx + i;
  const a = h[k] + (h[k + 1] - h[k]) * tx;
  const c = h[k + nx] + (h[k + nx + 1] - h[k + nx]) * tx;
  return a + (c - a) * tz;
}

/** Ground slope (rise per metre) along +x and +z. */
export function groundSlope(x, z, out = { x: 0, z: 0 }) {
  const e = 1.5;
  out.x = (groundAt(x + e, z) - groundAt(x - e, z)) / (2 * e);
  out.z = (groundAt(x, z + e) - groundAt(x, z - e)) / (2 * e);
  return out;
}

/** 0 at/below the water surface (stays flat), 1 from just below street level up. */
function weight(y) {
  const t = Math.max(0, Math.min(1, (y - (WATER_Y + 0.2)) / (-2 - (WATER_Y + 0.2))));
  return t * t * (3 - 2 * t);
}
/** Where a point built at height `y` (street level 0, Riverwalk / river below) ends up once draped. */
export function drapeY(x, y, z) {
  return y + groundAt(x, z) * weight(y);
}

/**
 * Drape a static geometry onto the terrain: split triangles whose horizontal edges are long enough
 * for the ground to curve under them, then lift every vertex by groundAt × weight(y). Facade window
 * grids (attribute `facade` = style, topY, baseY) move with their walls. `full` lifts every vertex by the
 * whole ground height (for pieces that sit below street level but belong to the street). Returns a new geometry.
 */
export function drapeGeometry(src, full = false) {
  if (!grid) return src;
  const wt = full ? () => 1 : weight; // below-street pieces (underpass floors, ramp pits) follow the street exactly
  const geo = src.index ? src.toNonIndexed() : src;
  const names = Object.keys(geo.attributes).sort((a, b) => (a === 'position' ? -1 : b === 'position' ? 1 : 0));
  const attrs = names.map((n) => geo.attributes[n]);
  const sizes = attrs.map((a) => a.itemSize);
  const stride = sizes.reduce((s, v) => s + v, 0);
  const nIdx = names.indexOf('normal');
  const nOff = nIdx < 0 ? -1 : sizes.slice(0, nIdx).reduce((s, v) => s + v, 0);
  const fIdx = names.indexOf('facade');
  const fOff = fIdx < 0 ? -1 : sizes.slice(0, fIdx).reduce((s, v) => s + v, 0);
  const count = geo.attributes.position.count;

  const vert = (i) => {
    const v = new Float64Array(stride);
    let o = 0;
    for (let k = 0; k < attrs.length; k++) {
      const arr = attrs[k].array, s = sizes[k];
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
  const needs = (a, b) => {
    const dx = b[0] - a[0], dz = b[2] - a[2], L2 = dx * dx + dz * dz;
    if (L2 < 9) return 0; // < 3 m
    if (wt(a[1]) === 0 && wt(b[1]) === 0) return 0;
    if (L2 > 48 * 48) return L2;
    const dev = groundAt((a[0] + b[0]) / 2, (a[2] + b[2]) / 2) - (groundAt(a[0], a[2]) + groundAt(b[0], b[2])) / 2;
    return Math.abs(dev) > 0.02 ? L2 : 0;
  };
  const out = [];
  const emit = (a, b, c, depth) => {
    if (depth < 14) {
      const e0 = needs(a, b), e1 = needs(b, c), e2 = needs(c, a);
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
    out.push(a, b, c);
  };
  for (let i = 0; i < count; i += 3) emit(vert(i), vert(i + 1), vert(i + 2), 0);

  const result = new THREE.BufferGeometry();
  const arrays = sizes.map((s) => new Float32Array(out.length * s));
  // vertices are shared between split triangles: never mutate them, lift each copy as it is written
  for (let v = 0; v < out.length; v++) {
    const p = out[v];
    const dy = groundAt(p[0], p[2]) * wt(p[1]);
    let o = 0;
    for (let k = 0; k < sizes.length; k++) {
      const s = sizes[k], arr = arrays[k];
      for (let c = 0; c < s; c++, o++) {
        let val = p[o];
        if (o === 1 || (fOff >= 0 && (o === fOff + 1 || o === fOff + 2))) val += dy;
        arr[v * s + c] = val;
      }
    }
  }
  names.forEach((n, k) => result.setAttribute(n, new THREE.BufferAttribute(arrays[k], sizes[k], attrs[k].normalized)));
  if (geo !== src) geo.dispose();
  src.dispose();
  return result;
}

/** Shift an axis-aligned box ({minY,maxY,…}) by the ground height under its footprint. */
export function liftBox(box) {
  const cx = (box.minX + box.maxX) / 2, cz = (box.minZ + box.maxZ) / 2;
  let lo = Infinity, hi = -Infinity;
  for (const [x, z] of [[cx, cz], [box.minX, box.minZ], [box.maxX, box.minZ], [box.minX, box.maxZ], [box.maxX, box.maxZ]]) {
    const g = groundAt(x, z);
    lo = Math.min(lo, g);
    hi = Math.max(hi, g);
  }
  box.minY += lo;
  box.maxY += hi;
  return box;
}
