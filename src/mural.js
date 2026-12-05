// mural.js — a simplified take on Eduardo Kobra's Muddy Waters mural (2016) on the north wall of the
// Stevens Building, 17 N State St, looking up State St towards Washington. Kobra builds his portraits
// from rainbow mosaics of triangles; here the wall is a grid of flat-coloured triangles whose palette
// follows the regions of a head-and-shoulders portrait (rainbow background, warm skin, dark pompadour,
// blue suit), with crisp flat facial features laid over the top. One vertex-coloured mesh, no textures.
import * as THREE from 'three';
import { muralMaterial } from './materials.js';
import { drapeGeometry } from './terrain.js';
import { inRing } from './mapData.js';

const STEVENS_STATE_ST = 1175466069; // OSM way: the State St frontage of the Stevens Building
const W = 26, H = 31, BASE = 6, CELL = 0.9; // metres (~100 ft tall); the 1-storey neighbour to the north is ~5 m tall

const PAL = {
  bg: ['#f2c14e', '#f78154', '#e94f64', '#b84c9e', '#5d5fd6', '#3fa7d6', '#37c1a5', '#9bd35a', '#ffd166', '#ef476f', '#06d6a0', '#118ab2'],
  skin: ['#8a4b2e', '#a85a32', '#c26b3a', '#d9824a', '#7a3f2a', '#b4553c', '#e09a52', '#9c4f37', '#d94f3d', '#e6b04a'],
  hair: ['#1d1a2e', '#2c2347', '#3a2d5c', '#151321', '#2a2a3f'],
  suit: ['#24335e', '#2f4b8a', '#1f6f8b', '#3b3f8f', '#2a5a7a'],
  shirt: ['#f4f1ea', '#e8e4f0', '#efe9dc'],
  tie: ['#b8324a', '#8f2340', '#c84a3a'],
};
const DARK = '#1a1424', WHITE = '#f6f2e8', NOSE = '#5e2f22';

// portrait regions in mural space: x 0…1 left → right as seen from the street, y 0…1 bottom → top
const ell = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1;
const poly = (pts) => (x, y) => inRing(x, y, pts);
const mirror = (pts) => pts.map(([x, y]) => [1 - x, y]);
const REGIONS = [ // first match wins
  ['tie', poly([[0.47, 0.27], [0.53, 0.27], [0.555, 0.06], [0.5, 0.0], [0.445, 0.06]])],
  ['shirt', poly([[0.38, 0.31], [0.5, 0.13], [0.62, 0.31]])],
  ['skin', ell(0.5, 0.55, 0.215, 0.27)], // face
  ['skin', ell(0.275, 0.56, 0.035, 0.065)], // ears
  ['skin', ell(0.725, 0.56, 0.035, 0.065)],
  ['skin', poly([[0.41, 0.27], [0.59, 0.27], [0.58, 0.37], [0.42, 0.37]])], // neck
  ['hair', ell(0.5, 0.76, 0.25, 0.18)], // pompadour
  ['suit', poly([[0.06, 0], [0.94, 0], [0.9, 0.19], [0.7, 0.3], [0.3, 0.3], [0.1, 0.19]])],
];
// crisp features drawn just in front of the mosaic
const FEATURES = [
  [DARK, [[0.34, 0.665], [0.46, 0.672], [0.46, 0.645], [0.35, 0.638]]], // brows
  [DARK, mirror([[0.34, 0.665], [0.46, 0.672], [0.46, 0.645], [0.35, 0.638]])],
  [WHITE, [[0.355, 0.6], [0.38, 0.618], [0.42, 0.618], [0.445, 0.6], [0.42, 0.585], [0.38, 0.585]]], // eyes
  [WHITE, mirror([[0.355, 0.6], [0.38, 0.618], [0.42, 0.618], [0.445, 0.6], [0.42, 0.585], [0.38, 0.585]])],
  [DARK, [[0.388, 0.588], [0.412, 0.588], [0.412, 0.614], [0.388, 0.614]]], // pupils
  [DARK, mirror([[0.388, 0.588], [0.412, 0.588], [0.412, 0.614], [0.388, 0.614]])],
  [NOSE, [[0.5, 0.6], [0.452, 0.475], [0.548, 0.475]]],
  [DARK, [[0.38, 0.425], [0.5, 0.45], [0.62, 0.425], [0.6, 0.44], [0.5, 0.462], [0.4, 0.44]]], // moustache
  [DARK, [[0.4, 0.412], [0.6, 0.412], [0.565, 0.36], [0.435, 0.36]]], // smiling mouth
  [WHITE, [[0.425, 0.405], [0.575, 0.405], [0.555, 0.385], [0.445, 0.385]]], // teeth
];

function hash(i, j, k) {
  let h = (i * 374761393 + j * 668265263 + k * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Find the Stevens Building's north wall and paint the mural on it. Returns a Mesh (or null). */
export function buildMuddyWatersMural(map) {
  const b = map.buildings.find((q) => q.id === STEVENS_STATE_ST);
  if (!b) return null;
  // the wall whose outward normal points most nearly north (−z) and is long enough to carry it
  const ring = b.o;
  let cx = 0, cz = 0;
  for (const [x, z] of ring) { cx += x; cz += z; }
  cx /= ring.length; cz /= ring.length;
  let wall = null;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < W + 4) continue;
    let nx = (bz - az) / L, nz = -(bx - ax) / L;
    if (nx * ((ax + bx) / 2 - cx) + nz * ((az + bz) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
    if (!wall || nz < wall.nz) wall = { ax, az, bx, bz, L, nx, nz };
  }
  if (!wall || wall.nz > -0.7) return null;
  // the viewer faces −n, so their right hand points along (n.z, −n.x)
  const rx = wall.nz, rz = -wall.nx;
  const ends = [[wall.ax, wall.az], [wall.bx, wall.bz]].sort((p, q) => (p[0] * rx + p[1] * rz) - (q[0] * rx + q[1] * rz));
  const [lx, lz] = ends[0]; // left end as seen from the street
  const u0 = wall.L - W - 4; // leave 4 m of plain wall at the State St (right) end
  const OUT = 0.12;
  const at = (x, y, out = OUT) => [lx + rx * (u0 + x * W) + wall.nx * out, BASE + y * H, lz + rz * (u0 + x * W) + wall.nz * out];

  const pos = [], col = [], c = new THREE.Color();
  const tri = (p, q, r, hex) => {
    c.set(hex);
    for (const v of [p, q, r]) { pos.push(...v); col.push(c.r, c.g, c.b); }
  };
  // mosaic: every cell split on alternating diagonals (Kobra's zig-zag triangles)
  const nx = Math.round(W / CELL), ny = Math.round(H / CELL);
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const x0 = i / nx, x1 = (i + 1) / nx, y0 = j / ny, y1 = (j + 1) / ny;
    const flip = (i + j) % 2 === 0;
    const tris = flip ? [[[x0, y0], [x1, y0], [x1, y1]], [[x0, y0], [x1, y1], [x0, y1]]] : [[[x0, y0], [x1, y0], [x0, y1]], [[x1, y0], [x1, y1], [x0, y1]]];
    tris.forEach((t, k) => {
      const mx = (t[0][0] + t[1][0] + t[2][0]) / 3, my = (t[0][1] + t[1][1] + t[2][1]) / 3;
      const region = REGIONS.find(([, inside]) => inside(mx, my))?.[0] ?? 'bg';
      const pal = PAL[region];
      tri(at(...t[0]), at(...t[1]), at(...t[2]), pal[Math.floor(hash(i, j, k) * pal.length)]);
    });
  }
  // features: fan-triangulated convex shapes, a few cm proud of the mosaic
  FEATURES.forEach(([hex, pts], f) => {
    const out = OUT + 0.04 + f * 0.012; // each later layer a little further out (pupils over eyes, teeth over mouth)
    for (let k = 1; k < pts.length - 1; k++) tri(at(...pts[0], out), at(...pts[k], out), at(...pts[k + 1], out), hex);
  });
  // wind every triangle to face the street
  for (let t = 0; t < pos.length; t += 9) {
    const ax = pos[t + 3] - pos[t], ay = pos[t + 4] - pos[t + 1], az = pos[t + 5] - pos[t + 2];
    const bx = pos[t + 6] - pos[t], by = pos[t + 7] - pos[t + 1], bz = pos[t + 8] - pos[t + 2];
    const fx = ay * bz - az * by, fz = ax * by - ay * bx;
    if (fx * wall.nx + fz * wall.nz < 0) {
      for (let k = 0; k < 3; k++) [pos[t + 3 + k], pos[t + 6 + k]] = [pos[t + 6 + k], pos[t + 3 + k]];
      for (let k = 0; k < 3; k++) [col[t + 3 + k], col[t + 6 + k]] = [col[t + 6 + k], col[t + 3 + k]];
    }
  }
  let geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  geo = drapeGeometry(geo); // ride the ground relief exactly like the wall behind it
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, muralMaterial());
  mesh.name = 'muddy-waters-mural';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
