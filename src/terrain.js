// terrain.js — gentle real-world ground relief for the diorama.
//
// The baked map carries a smoothed elevation grid (USGS NED / Copernicus, metres relative to a
// downtown datum). On top of that every river bridge gets a soft approach rise, like Chicago's
// bascule crossings. Everything static is authored flat and then *draped* onto this field once at
// load (adaptive tessellation + vertical displacement: drape.js, run by the builder's mesh worker), so roads,
// curbs, sidewalks, bridge decks, buildings, the 'L' and props all share one surface; the river and lake stay
// perfectly flat. Dynamic things (cars, trains, camera) ask groundAt(x, z) for the same height.
import * as THREE from 'three';
import { WATER_Y } from './mapData.js';
import { groundOn, liftWeight, drapeArrays } from './drape.js';
import { inRing } from './ring.js';

export const BRIDGE_RISE = 1.8; // m — decks sit clearly above the banks (and ~7 m over the water)
const BRIDGE_FALL = 58; // m — distance over which an approach eases back to grade (≤ ~5.5 % slope)
const CELL = 4; // lookup grid resolution (m)
const MARGIN = 120;

let grid = null; // { x0, z0, nx, nz, cell, h: Float32Array }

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
  // levelled zones (bake: map.flats — DuSable Park): the ground inside is set flat at `y`, easing back to the street
  // grade within `blend` m of each soft road's kerb, so the roads beside it keep their own grade
  const flats = (map.flats ?? []).map((f) => {
    let fx0 = Infinity, fx1 = -Infinity, fz0 = Infinity, fz1 = -Infinity;
    for (const [px, pz] of f.outer) { fx0 = Math.min(fx0, px); fx1 = Math.max(fx1, px); fz0 = Math.min(fz0, pz); fz1 = Math.max(fz1, pz); }
    return { ...f, fx0, fx1, fz0, fz1 };
  });
  const kerbShare = (x, z, soft, blend) => { // (how far into the zone, 0 at a kerb … 1; a line may have a blend of its own)
    let best = Infinity;
    for (const { pts, half, blend: own = blend } of soft) for (let k = 1; k < pts.length; k++) {
      const [ax, az] = pts[k - 1], dx = pts[k][0] - ax, dz = pts[k][1] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, (Math.hypot(x - ax - dx * t, z - az - dz * t) - half) / own);
    }
    return best;
  };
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
      let v = dem(x, z) + rise;
      for (const f of flats) {
        if (x < f.fx0 || x > f.fx1 || z < f.fz0 || z > f.fz1 || !inRing(x, z, f.outer)) continue;
        const w = f.soft?.length ? smoother(Math.max(0, Math.min(1, kerbShare(x, z, f.soft, f.blend)))) : 1;
        v += (f.y - v) * w;
      }
      h[j * nx + i] = v;
    }
  }
  grid = { x0, z0, nx, nz, cell: CELL, h };
  let lo = Infinity, hi = -Infinity;
  for (const v of h) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return { min: lo, max: hi, source: map.elevation?.source ?? 'flat (no elevation data)' };
}

/** Ground height (m) of the street grade at (x, z). */
export function groundAt(x, z) {
  return grid ? groundOn(grid, x, z) : 0;
}

/** The ground lookup grid (null before initTerrain): the mesh worker drapes against a copy of it. */
export function terrainGrid() {
  return grid;
}

/** Ground slope (rise per metre) along +x and +z. */
export function groundSlope(x, z, out = { x: 0, z: 0 }) {
  const e = 1.5;
  out.x = (groundAt(x + e, z) - groundAt(x - e, z)) / (2 * e);
  out.z = (groundAt(x, z + e) - groundAt(x, z - e)) / (2 * e);
  return out;
}

/** Where a point built at height `y` (street level 0, Riverwalk / river below) ends up once draped. */
export function drapeY(x, y, z) {
  return y + groundAt(x, z) * liftWeight(y, WATER_Y);
}

/**
 * Drape a static geometry onto the terrain (drape.js drapeArrays: long triangles split where the ground curves under
 * them, every vertex lifted by groundAt × weight(y), facade window grids moved with their walls). `full` lifts every
 * vertex by the whole ground height (for pieces that sit below street level but belong to the street). Returns a new
 * geometry. (The static city's buckets are draped in the mesh worker: builder.js.)
 */
export function drapeGeometry(src, full = false) {
  if (!grid) return src;
  const geo = src.index ? src.toNonIndexed() : src;
  const list = Object.entries(geo.attributes).map(([name, a]) => ({ name, array: a.array, itemSize: a.itemSize, normalized: a.normalized }));
  const result = new THREE.BufferGeometry();
  for (const a of drapeArrays(grid, WATER_Y, list, full)) result.setAttribute(a.name, new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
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
