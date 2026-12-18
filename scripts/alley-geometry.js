// alley-geometry.js — shared offline geometry for the alley spot finders (find-moving-truck-spots.js,
// find-alley-dumpster-spots.js). Everything is read from the baked map, public/chicago-loop.json:
//   • solid: what a car can't drive into — the building colliders and the landmarks' outlines
//   • slab: the raised sidewalk blocks (an alley's own asphalt is the gap between them)
//   • the streets' carriageways, lawns / plazas, water, and buildings raised only a little over the ground
// Each polygon set is filed by 40 m square so point, clearance and ray queries only look at what's near.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/chicago-loop.json'), 'utf8'));

export function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
export function distToSeg(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

const CELL = 40;
const key = (cx, cz) => cx * 100003 + cz;

/** A set of polygons ({ outer, holes }) filed by square: inside, clearance to the nearest edge, first edge along a ray. */
export class PolySet {
  constructor(polys) {
    this.polys = polys.map((p) => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of p.outer) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      return { rings: [p.outer, ...(p.holes ?? [])], outer: p.outer, holes: p.holes ?? [], x0, x1, z0, z1 };
    });
    this.grid = new Map();
    this.polys.forEach((p, i) => {
      for (let cx = Math.floor(p.x0 / CELL); cx <= Math.floor(p.x1 / CELL); cx++)
        for (let cz = Math.floor(p.z0 / CELL); cz <= Math.floor(p.z1 / CELL); cz++) {
          const k = key(cx, cz);
          (this.grid.get(k) ?? this.grid.set(k, []).get(k)).push(i);
        }
    });
  }
  near(x0, z0, x1, z1) {
    const out = new Set();
    for (let cx = Math.floor(Math.min(x0, x1) / CELL); cx <= Math.floor(Math.max(x0, x1) / CELL); cx++)
      for (let cz = Math.floor(Math.min(z0, z1) / CELL); cz <= Math.floor(Math.max(z0, z1) / CELL); cz++) for (const i of this.grid.get(key(cx, cz)) ?? []) out.add(i);
    return out;
  }
  contains(x, z) {
    for (const i of this.near(x, z, x, z)) {
      const p = this.polys[i];
      if (x < p.x0 || x > p.x1 || z < p.z0 || z > p.z1 || !inRing(x, z, p.outer)) continue;
      if (!p.holes.some((h) => inRing(x, z, h))) return true;
    }
    return false;
  }
  /** Signed distance to the nearest edge within `R` (negative inside a polygon, R when there's nothing that close). */
  clearance(x, z, R = 12) {
    let best = R;
    for (const i of this.near(x - R, z - R, x + R, z + R)) {
      const p = this.polys[i];
      if (x < p.x0 - best || x > p.x1 + best || z < p.z0 - best || z > p.z1 + best) continue;
      for (const r of p.rings) for (let a = 0, b = r.length - 1; a < r.length; b = a++) best = Math.min(best, distToSeg(x, z, r[b][0], r[b][1], r[a][0], r[a][1]));
    }
    return this.contains(x, z) ? -best : best;
  }
  /** Distance along the ray (x, z) + t·(dx, dz) to the first polygon edge it crosses, up to `max` (else Infinity). */
  ray(x, z, dx, dz, max = 20) {
    let best = Infinity;
    for (const i of this.near(x, z, x + dx * max, z + dz * max)) for (const r of this.polys[i].rings) for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
      const ax = r[b][0], az = r[b][1], sx = r[a][0] - ax, sz = r[a][1] - az, den = dx * sz - dz * sx;
      if (Math.abs(den) < 1e-9) continue;
      const px = ax - x, pz = az - z, t = (px * sz - pz * sx) / den, u = (px * dz - pz * dx) / den;
      if (t > 1e-3 && t <= max && t < best && u >= 0 && u <= 1) best = t;
    }
    return best;
  }
}

/** Polylines with half-widths ({ pts, half }) filed by square: is (x, z) inside one's corridor (+ pad)? */
export class LineSet {
  constructor(lines) {
    this.segs = [];
    for (const [li, l] of lines.entries()) for (let i = 1; i < l.pts.length; i++) this.segs.push({ li, ax: l.pts[i - 1][0], az: l.pts[i - 1][1], bx: l.pts[i][0], bz: l.pts[i][1], half: l.half });
    this.grid = new Map();
    this.segs.forEach((s, i) => {
      const h = s.half + 2;
      for (let cx = Math.floor((Math.min(s.ax, s.bx) - h) / CELL); cx <= Math.floor((Math.max(s.ax, s.bx) + h) / CELL); cx++)
        for (let cz = Math.floor((Math.min(s.az, s.bz) - h) / CELL); cz <= Math.floor((Math.max(s.az, s.bz) + h) / CELL); cz++) {
          const k = key(cx, cz);
          (this.grid.get(k) ?? this.grid.set(k, []).get(k)).push(i);
        }
    });
  }
  /** The first line (index) whose corridor (half + pad) holds (x, z), skipping `except` (a Set of line indices). */
  hit(x, z, pad = 0, except = null) {
    for (const i of this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
      const s = this.segs[i];
      if (except?.has(s.li)) continue;
      if (distToSeg(x, z, s.ax, s.az, s.bx, s.bz) < s.half + pad) return s.li;
    }
    return -1;
  }
}

const ring = (o) => ({ outer: o, holes: [] });
export const SOLID = new PolySet([...DATA.colliders.buildings.map(ring), ...(DATA.landmarks ?? []).flatMap((l) => (l.outlines ?? []).map(ring))]);
export const SLAB = new PolySet(DATA.blocks);
export const GREEN = new PolySet([...(DATA.parks ?? []), ...(DATA.plazas ?? []), ...(DATA.gardens ?? [])]);
export const WATER = new PolySet(DATA.water ?? []);
/** Buildings raised only a little over the ground (an arcade, a low overhang): nothing tall may stand under them. */
export const LOW = new PolySet(DATA.buildings.filter((b) => b.m > 0 && b.m < 4.6).map((b) => ring(b.o)));
export const EDGES = DATA.edges;
/** Every drivable way's carriageway, by edge index (the streets', and the alleys' and service roads' own). */
export const WAYS = new LineSet(EDGES.map((e) => ({ pts: e.pts, half: e.lvl < 0 ? -99 : e.w / 2 })));
export const STREETS = new Set(EDGES.map((e, i) => (e.cls !== 'service' ? i : -1)).filter((i) => i >= 0));

export function edgeLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
}
/** The point s m along a polyline, with its direction there. */
export function sampleAt(pts, s) {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const l = Math.hypot(bx - ax, bz - az);
    if (acc + l >= s || i === pts.length - 1) {
      const t = l > 1e-6 ? Math.max(0, Math.min(1, (s - acc) / l)) : 0;
      return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx: (bx - ax) / (l || 1), dz: (bz - az) / (l || 1) };
    }
    acc += l;
  }
  const p = pts[pts.length - 1];
  return { x: p[0], z: p[1], dx: 0, dz: 1 };
}

// an alley (or a service way that reads as one): not a garage ramp, a taxi drop-off or a loading dock's own drive
export const BAD_NAME = /garage|taxi|drop off|entrance|exit|parking|ramp|driveway|access|dock/i;
export const isAlley = (e) => e.cls === 'service' && e.w <= 7 && !BAD_NAME.test(e.name ?? '') && !e.br && !(e.lvl ?? 0) && !e.prof;
/** Inside the model, clear of the boundary freight line by `pad` m. */
export const inside = (x, z, pad) => {
  const b = DATA.bounds;
  return Math.min(x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z) >= pad;
};

/** Mulberry32: a small seeded generator, so a re-run picks the same spots. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
