// mesh-work.js — turning the static builder's buckets into the city's meshes, on plain typed arrays and without
// three.js, so it runs in the mesh worker (mesh-worker.js) as well as in the page (builder.js: headless builds, and
// any browser without module workers). Each bucket (a 'job': its triangles, merged) is draped onto the ground
// (drape.js), and its triangles are filed by mesh: shader class × map square × low / tall × small / big. Each mesh's
// attributes are then laid end to end, the colour riding on the vertices.
//
// The work can be done a ring of map squares at a time, nearest the player first (runPass's `ring`): a square's
// meshes come out of its ring's pass exactly as they come out of one pass over everything.
import { drapeArrays, groundOn } from './drape.js';
import { freeArray } from './free-array.js';

// Map squares CHUNK on a side, so frustum culling skips what's off-screen. 400 m, not smaller: the low chase
// views (and the open-road tilt) can see to the horizon, where every mesh × square is a draw call.
export let CHUNK = 400;
/** Debug (?chunk=800, main.js): set the map-square size (m) before the city is built. */
export function setChunkSize(size) {
  CHUNK = size >= 100 && size <= 1024 ? size : 400;
}
const TALL = 6; // m over the ground: taller pieces are 'high' (skyline: they get a fog silhouette)
const SMALL = 2; // m: things smaller than this are filed apart (draw-distance.js drops them once under a pixel)
const GLOBAL = 200; // m: triangles longer than this (the table, the plinth, the lake) aren't cut into squares
// Fog silhouette (mesh-work.js: silhouetteTriangles): a whole map square past the fog, drawn as one flat outline
// against the sky. Only the big upright walls of its tall buildings are kept — no flat roof caps (never seen from
// the low chase camera), no window panes / signs / trim bands (cast:false classes are left out), no small roof
// plant or masts (size and edge tests). Each building is left as its extruded footprint prism, so the skyline
// outline is the same in far fewer triangles.
const SIL_MIN_SIZE = 6; // m: the piece (the building or prop) a triangle belongs to
const SIL_MIN_EDGE = 1.5; // m: shortest side of the triangle (drops masts, antennas, thin trim bands and braces)
const SIL_MIN_HSPAN = 3; // m: horizontal reach of the triangle (drops skinny tall boxes)
const SIL_MAX_NY = 0.9; // |normal.y| above this: a flat roof / underside cap, not a wall
// flat face normals in four bytes, not twelve (it pays for the colours) — but not on the facades: their window grid
// is laid out along the wall from its normal times its world position, where a byte's rounding shifts it a window
const QUANT_NORMALS = true;

/** A map square's number (as meshes carry it in userData.cell) → its corner [x0, z0]. */
export function cellCorner(cell) {
  return [(Math.floor(cell / 1024) - 512) * CHUNK, ((cell % 1024) - 512) * CHUNK];
}
/** The map square (x, z) falls in. */
export function cellAt(x, z) {
  return (Math.floor(x / CHUNK) + 512) * 1024 + (Math.floor(z / CHUNK) + 512);
}
/** How far (m) map square `cell` comes to (x, z): 0 inside it. */
export function cellDistance(cell, x, z) {
  const [x0, z0] = cellCorner(cell);
  return Math.hypot(Math.max(x0 - x, 0, x - x0 - CHUNK), Math.max(z0 - z, 0, z - z0 - CHUNK));
}
/** Which ring (index into `radii`, ascending, the last Infinity) map square `cell` is in, round `focus`. */
export function ringOf(cell, focus, radii) {
  const d = cellDistance(cell, focus.x, focus.z);
  let r = 0;
  while (r < radii.length - 1 && d > radii[r]) r++;
  return r;
}

/**
 * One pass over every job: the meshes of the map squares in ring `ring` round `focus` (and, in ring 0, the giant
 * triangles that aren't cut into squares). No ring: everything, in one go.
 * @param {object[]} jobs  { attrs: [{name, array, itemSize, normalized, perTri}], sunk, cls: {key, keep, vc, glows,
 *   exactNormals, silhouette}, rgb, glowRgb } in bucket order
 * @param {{grid:object, waterY:number}} env  the ground lookup grid (terrain.js) and the water level
 *   `last`: nobody needs the jobs after this pass, so each one's arrays are freed as soon as it's draped.
 * @returns {{meshes: object[], silhouettes: object[], triangles: number}} meshes in the order they were first
 *   filed: { key, cls, part, cell, feat, attrs, index, box, sphere }; silhouettes: { cell, attrs, index, box, sphere }
 */
export function runPass(jobs, env, { ring = null, focus = null, radii = null, last = false } = {}) {
  const { grid, waterY } = env;
  const ground = (x, z) => groundOn(grid, x, z);
  let accept = null, keep = null;
  if (ring != null) {
    const rings = new Map(), inRing = (cell) => {
      let r = rings.get(cell);
      if (r === undefined) rings.set(cell, (r = ringOf(cell, focus, radii)));
      return r === ring;
    };
    accept = (key) => (key < 0 ? ring === 0 : inRing(Math.floor(key / 4)));
    // a triangle is draped in this pass if any square its footprint touches is in the ring — or, in ring 0, if it
    // could come out of the drape as a giant (its pieces are no longer than it is, plus the most the ground can
    // lift one end over the other)
    let lo = Infinity, hi = -Infinity;
    for (const v of grid.h) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const giant = GLOBAL - (Math.max(0, hi) - Math.min(0, lo)) - 1, EPS = 1e-3;
    keep = (P, i) => {
      const o = i * 3;
      const ax = P[o], ay = P[o + 1], az = P[o + 2], bx = P[o + 3], by = P[o + 4], bz = P[o + 5], cx = P[o + 6], cy = P[o + 7], cz = P[o + 8];
      if (ring === 0) {
        const e2 = Math.max((bx - ax) ** 2 + (by - ay) ** 2 + (bz - az) ** 2, (cx - bx) ** 2 + (cy - by) ** 2 + (cz - bz) ** 2, (ax - cx) ** 2 + (ay - cy) ** 2 + (az - cz) ** 2);
        if (e2 > giant * giant) return true;
      }
      const i0 = Math.floor((Math.min(ax, bx, cx) - EPS) / CHUNK), i1 = Math.floor((Math.max(ax, bx, cx) + EPS) / CHUNK);
      const j0 = Math.floor((Math.min(az, bz, cz) - EPS) / CHUNK), j1 = Math.floor((Math.max(az, bz, cz) + EPS) / CHUNK);
      for (let ix = i0; ix <= i1; ix++)
        for (let iz = j0; iz <= j1; iz++) if (inRing((ix + 512) * 1024 + (iz + 512))) return true;
      return false;
    };
  }
  const out = new Map(); // mesh key → the triangles bound for that mesh, from every job of its class
  let triangles = 0;
  for (const job of jobs) {
    const corners = job.attrs.map(perCorner);
    const draped = drapeArrays(grid, waterY, corners, job.sunk, keep);
    corners.forEach((a, i) => { if (a !== job.attrs[i]) freeArray(a.array); });
    if (last) for (const a of job.attrs) freeArray(a.array);
    triangles += route(draped, job, out, ground, accept);
    for (const a of draped) freeArray(a.array);
  }
  const meshes = [], tall = new Map(); // map square → its tall pieces' simplified wall triangles (its fog silhouette)
  for (const [key, p] of out) {
    const attrs = join(p);
    // each triangle's piece size (m), in the same order as the joined triangles (used by the silhouette filter)
    const sizes = new Float32Array(p.n);
    for (let o = 0, i = 0; i < p.chunks.length; i++) { const c = p.chunks[i]; sizes.set(c.pieceSizes, o); o += c.n; }
    for (const c of p.chunks) { c.arrays.forEach(freeArray); freeArray(c.pieceSizes); }
    p.chunks = null; // (let the pieces go as each mesh is made)
    const position = attrs[0].array;
    const mesh = { key, cls: p.cls.key, part: p.part, cell: p.cell, feat: p.cls.keep ? Infinity : p.feat, attrs, index: null, ...extent(position) };
    meshes.push(mesh);
    if (p.part === 'high' && p.cls.silhouette && p.cls.cast !== false) {
      const walls = silhouetteTriangles(position, sizes);
      if (walls.length) (tall.get(p.cell) ?? tall.set(p.cell, []).get(p.cell)).push(walls);
    }
    if (!attrs.some((a) => a.name === 'pid')) mesh.index = weld(attrs); // (a pole's vertices stay in runs: poles.js)
  }
  const silhouettes = [];
  for (const [cell, arrays] of tall) {
    const position = new Float32Array(arrays.reduce((s, a) => s + a.length, 0));
    let o = 0;
    for (const a of arrays) { position.set(a, o); o += a.length; freeArray(a); }
    const ext = extent(position), attrs = [{ name: 'position', array: position, itemSize: 3, normalized: false }];
    const index = weld(attrs);
    silhouettes.push({ cell, attrs, index, ...ext });
  }
  return { meshes, silhouettes, triangles };
}

/**
 * The fog silhouette's triangles from one tall mesh's position array: only the plain upright walls of big pieces.
 * Flat caps (roofs, box tops and undersides), thin trim / masts / braces and roof-top plant are dropped, so each
 * tall building stands as a minimal extruded prism — the same outline against the sky, far fewer triangles.
 */
function silhouetteTriangles(pos, sizes) {
  const tris = pos.length / 9, keep = [];
  for (let t = 0; t < tris; t++) {
    if (sizes[t] < SIL_MIN_SIZE) continue;
    const o = t * 9;
    const ax = pos[o], ay = pos[o + 1], az = pos[o + 2];
    const bx = pos[o + 3], by = pos[o + 4], bz = pos[o + 5];
    const cx = pos[o + 6], cy = pos[o + 7], cz = pos[o + 8];
    const abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az;
    const nx = aby * acz - abz * acy, ny = abz * acx - abx * acz, nz = abx * acy - aby * acx;
    const L = Math.hypot(nx, ny, nz);
    if (L < 1e-6 || Math.abs(ny) > SIL_MAX_NY * L) continue; // horizontal cap (not seen from the street)
    const e0 = Math.hypot(abx, aby, abz), e1 = Math.hypot(cx - bx, cy - by, cz - bz), e2 = Math.hypot(acx, acy, acz);
    if (Math.min(e0, e1, e2) < SIL_MIN_EDGE) continue; // thin trim band, mast, antenna, brace
    const hspan = Math.max(Math.hypot(abx, abz), Math.hypot(cx - bx, cz - bz), Math.hypot(acx, acz));
    if (hspan < SIL_MIN_HSPAN) continue; // skinny tall box
    keep.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  }
  return new Float32Array(keep);
}

/** A job's attribute with a value for every corner (those kept once a triangle are spread over its three). */
function perCorner(a) {
  if (!a.perTri) return a;
  const { array: src, itemSize: s } = a, out = new Float32Array(src.length * 3);
  for (let t = 0, o = 0; t < src.length; t += s) for (let k = 0; k < 3; k++) for (let c = 0; c < s; c++) out[o++] = src[t + c];
  return { ...a, array: out, perTri: false };
}

/**
 * Share the corners that are the same in every attribute, bit for bit: `attrs` are cut down in place to the different
 * ones, and the triangles come back as an index into them, in the same order. The picture is the same; there's about
 * half as much to hold, and for the graphics chip to work through.
 */
function weld(attrs) {
  const n = attrs[0].array.length / attrs[0].itemSize;
  const W = attrs.map((a) => new Uint32Array(a.array.buffer, a.array.byteOffset, a.array.byteLength >> 2)), S = W.map((w) => w.length / n);
  let bits = 4;
  while (1 << bits < n * 1.5) bits++;
  const mask = (1 << bits) - 1, table = new Int32Array(1 << bits).fill(-1), index = new Uint32Array(n);
  let m = 0;
  for (let v = 0; v < n; v++) {
    let h = 0;
    for (let k = 0; k < W.length; k++) { const w = W[k], s = S[k]; for (let c = v * s, e = c + s; c < e; c++) { h = Math.imul(h ^ w[c], 0x9e3779b1); h ^= h >>> 15; } }
    let slot = h & mask, u;
    for (; (u = table[slot]) >= 0; slot = (slot + 1) & mask) {
      let same = true;
      for (let k = 0; same && k < W.length; k++) { const w = W[k], s = S[k]; for (let c = 0; c < s; c++) if (w[u * s + c] !== w[v * s + c]) { same = false; break; } }
      if (same) break;
    }
    if (u < 0) {
      table[slot] = u = m++;
      if (u !== v) for (let k = 0; k < W.length; k++) { const w = W[k], s = S[k]; for (let c = 0; c < s; c++) w[u * s + c] = w[v * s + c]; }
    }
    index[v] = u;
  }
  freeArray(table);
  for (const a of attrs) { const all = a.array; a.array = all.slice(0, m * a.itemSize); freeArray(all); }
  if (m > 65535) return index;
  const small = Uint16Array.from(index);
  freeArray(index);
  return small;
}

/** File a job's draped triangles under out's mesh keys (only the keys `accept` takes, if given): returns how many. */
function route(draped, job, out, ground, accept) {
  const { cls, rgb, glowRgb } = job;
  const pos = draped[0].array, size = draped.find((a) => a.name === 'size').array, tris = pos.length / 9;
  const attrs = draped.filter((a) => a.name !== 'size');
  const names = attrs.map((a) => a.name);
  const slot = new Int32Array(tris), groups = [], index = new Map();
  let filed = 0;
  for (let t = 0; t < tris; t++) {
    const o = t * 9;
    const ax = pos[o], ay = pos[o + 1], az = pos[o + 2], bx = pos[o + 3], by = pos[o + 4], bz = pos[o + 5], cx = pos[o + 6], cy = pos[o + 7], cz = pos[o + 8];
    const e2 = Math.max((bx - ax) ** 2 + (by - ay) ** 2 + (bz - az) ** 2, (cx - bx) ** 2 + (cy - by) ** 2 + (cz - bz) ** 2, (ax - cx) ** 2 + (ay - cy) ** 2 + (az - cz) ** 2);
    let key = -1; // -1: a giant triangle, kept whole
    if (e2 <= GLOBAL * GLOBAL) {
      const mx = (ax + bx + cx) / 3, mz = (az + bz + cz) / 3;
      const high = Math.max(ay, by, cy) > ground(mx, mz) + TALL ? 1 : 0;
      const small = !cls.keep && size[t * 3] < SMALL ? 1 : 0;
      key = (((Math.floor(mx / CHUNK) + 512) * 1024 + (Math.floor(mz / CHUNK) + 512)) * 2 + high) * 2 + small;
    }
    if (accept && !accept(key)) { slot[t] = -1; continue; }
    let g = index.get(key);
    if (g === undefined) { g = groups.length; index.set(key, g); groups.push({ key, n: 0, feat: 0, w: 0, arrays: null }); }
    slot[t] = g;
    const G = groups[g];
    G.n++;
    filed++;
    if (size[t * 3] > G.feat) G.feat = size[t * 3];
  }
  for (const G of groups) { G.arrays = attrs.map((a) => new a.array.constructor(G.n * 3 * a.itemSize)); G.sizes = new Float32Array(G.n); }
  for (let t = 0; t < tris; t++) {
    if (slot[t] < 0) continue;
    const G = groups[slot[t]];
    for (let i = 0; i < attrs.length; i++) {
      const src = attrs[i].array, dst = G.arrays[i], s = attrs[i].itemSize * 3, so = t * s, d = G.w * s;
      for (let k = 0; k < s; k++) dst[d + k] = src[so + k];
    }
    G.sizes[G.w] = size[t * 3];
    G.w++;
  }
  for (const G of groups) {
    const global = G.key < 0, cell = global ? null : Math.floor(G.key / 4);
    const part = global ? 'global' : Math.floor(G.key / 2) % 2 ? 'high' : 'low';
    const k = `${cls.key}#${G.key}`;
    let o = out.get(k);
    if (!o) out.set(k, (o = { cls, part, cell, chunks: [], n: 0, feat: 0 }));
    o.chunks.push({ names, sizes: attrs.map((a) => a.itemSize), normalized: attrs.map((a) => a.normalized), arrays: G.arrays, pieceSizes: G.sizes, n: G.n, color: rgb, glow: glowRgb });
    o.n += G.n;
    o.feat = Math.max(o.feat, global ? Infinity : G.feat);
  }
  return filed;
}

/** One mesh's attributes from its chunks, end to end, plus the per-vertex colour (sRGB bytes: materials.js toonVC). */
function join(p) {
  const verts = p.n * 3, attrs = [];
  const spec = new Map(); // name → [itemSize, normalized, typed-array constructor]
  for (const c of p.chunks) c.names.forEach((nm, i) => { if (!spec.has(nm)) spec.set(nm, [c.sizes[i], c.normalized[i], c.arrays[i].constructor]); });
  for (const [nm, [s, normalized, Ctor]] of spec) {
    if (nm === 'normal' && QUANT_NORMALS && !p.cls.exactNormals) {
      const q = new Int8Array(verts * 4);
      let v = 0;
      for (const c of p.chunks) {
        const a = c.arrays[c.names.indexOf('normal')];
        for (let i = 0; i < c.n * 3; i++, v++) {
          q[v * 4] = Math.round(a[i * 3] * 127); q[v * 4 + 1] = Math.round(a[i * 3 + 1] * 127); q[v * 4 + 2] = Math.round(a[i * 3 + 2] * 127);
        }
      }
      attrs.push({ name: 'normal', array: q, itemSize: 4, normalized: true });
      continue;
    }
    const arr = new Ctor(verts * s);
    let o = 0;
    for (const c of p.chunks) {
      const i = c.names.indexOf(nm), len = c.n * 3 * s;
      if (i >= 0) arr.set(c.arrays[i], o);
      else arr.fill(nm === 'pid' ? -1 : 0, o, o + len);
      o += len;
    }
    attrs.push({ name: nm, array: arr, itemSize: s, normalized });
  }
  const bytes = (name, of) => {
    const col = new Uint8Array(verts * 4);
    let v = 0;
    for (const c of p.chunks) {
      const [r, g, b] = of(c);
      for (let i = 0; i < c.n * 3; i++, v++) { col[v * 4] = r; col[v * 4 + 1] = g; col[v * 4 + 2] = b; col[v * 4 + 3] = 255; }
    }
    attrs.push({ name, array: col, itemSize: 4, normalized: true });
  };
  if (p.cls.vc) bytes('color', (c) => c.color);
  if (p.cls.glows) bytes('glow', (c) => c.glow);
  return attrs;
}

/** The box and bounding sphere of a position array, worked as three.js's computeBoundingBox / computeBoundingSphere. */
function extent(a) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < a.length; i += 3) {
    const x = a[i], y = a[i + 1], z = a[i + 2];
    if (x < x0) x0 = x; if (y < y0) y0 = y; if (z < z0) z0 = z;
    if (x > x1) x1 = x; if (y > y1) y1 = y; if (z > z1) z1 = z;
  }
  const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5, cz = (z0 + z1) * 0.5;
  let r2 = 0;
  for (let i = 0; i < a.length; i += 3) {
    const dx = cx - a[i], dy = cy - a[i + 1], dz = cz - a[i + 2], d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > r2) r2 = d2;
  }
  return { box: [x0, y0, z0, x1, y1, z1], sphere: [cx, cy, cz, Math.sqrt(r2)] };
}
