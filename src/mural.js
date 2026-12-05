// mural.js — a low-poly nod to Eduardo Kobra's Muddy Waters mural (2016) on the north wall of the
// Stevens Building, 17 N State St, looking up State St towards Washington: a chunky faceted bluesman,
// head turned to the right and singing, holding a big red electric guitar across the middle of the
// wall, on a rainbow wall of big triangles. Every shape is a handful of flat facets — no attempt at a
// likeness. One vertex-coloured mesh, no textures.
import * as THREE from 'three';
import { muralMaterial } from './materials.js';
import { drapeGeometry } from './terrain.js';

const STEVENS_STATE_ST = 1175466069; // OSM way: the State St frontage of the Stevens Building
const W = 26, H = 31, BASE = 6, CELL = 3.25; // metres (~100 ft tall); the 1-storey neighbour to the north is ~5 m tall

const PAL = {
  bg: ['#e94f64', '#b84c9e', '#7b3fa0', '#5d5fd6', '#d14d8b', '#ef476f', '#3fa7d6', '#ff8c42', '#9b5de5', '#37c1a5'],
  skin: ['#6b3a24', '#7a4128', '#8a4b2e', '#5a301e', '#9c5a36', '#3f6fb0', '#c2703a'], // deep browns, a blue and an amber facet
  hand: ['#7a4128', '#3fa7d6', '#5a301e', '#f78154'],
  hair: ['#1d1a2e', '#2c2347', '#151321'],
  jacket: ['#2f2f3a', '#3d3d4a', '#4b4b5a', '#262630'],
  arm: ['#353542', '#43434f', '#2b2b36'],
  patch: ['#37c1a5', '#f78154', '#e94f64', '#3fa7d6', '#f2c14e'],
};
const DARK = '#1a1424';

// the figure, in wall metres: x 0…W left → right as seen from the street, y 0…H bottom → top
const TORSO = [[1.5, 0], [24.5, 0], [24, 10], [22.5, 15.5], [18, 17.5], [8, 17.5], [3.5, 15.5], [2, 10]];
const NECK = [[11.6, 16.5], [15.2, 16.5], [15, 19.5], [12, 19.5]];
const HAIR = [[8.6, 24], [9.4, 28.2], [12.5, 30.4], [16.4, 30.2], [18.6, 28.4], [15.5, 27.6], [12.4, 26], [11.4, 22.5], [9.6, 21]];
const FACE = [[10.5, 21], [11.2, 26.3], [13.5, 28.2], [17.3, 28], [19, 26], [19.6, 23.6], [21, 22.2], [19.6, 21.4], [19.4, 20], [17.5, 18.6], [13.5, 18.6], [11.4, 19.5]];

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
  const atM = (x, y, out = OUT) => at(Math.max(0, Math.min(1, x / W)), Math.max(0, Math.min(1, y / H)), out); // metres, kept on the wall

  const pos = [], col = [], c = new THREE.Color();
  const tri = (p, q, r, hex) => {
    c.set(hex);
    for (const v of [p, q, r]) { pos.push(...v); col.push(c.r, c.g, c.b); }
  };
  // the wall: big rainbow triangles on alternating diagonals (Kobra's zig-zag)
  const nx = Math.round(W / CELL), ny = Math.round(H / CELL);
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const x0 = i / nx, x1 = (i + 1) / nx, y0 = j / ny, y1 = (j + 1) / ny;
    const tris = (i + j) % 2 === 0 ? [[[x0, y0], [x1, y0], [x1, y1]], [[x0, y0], [x1, y1], [x0, y1]]] : [[[x0, y0], [x1, y0], [x0, y1]], [[x1, y0], [x1, y1], [x0, y1]]];
    tris.forEach((t, k) => tri(at(...t[0]), at(...t[1]), at(...t[2]), PAL.bg[Math.floor(hash(i, j, k) * PAL.bg.length)]));
  }
  // everything else: flat shapes, each fanned from its centre into a few coloured facets, each layer a
  // touch further out than the last
  let layer = 0;
  const facet = (pts, pal, salt = 0, patch = 0) => {
    const out = OUT + 0.04 + layer++ * 0.014;
    let cx = 0, cy = 0;
    for (const [x, y] of pts) { cx += x / pts.length; cy += y / pts.length; }
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k], q = pts[(k + 1) % pts.length], h = hash(k, salt, 1);
      const hex = patch && h < patch ? PAL.patch[Math.floor(hash(k, salt, 2) * PAL.patch.length)] : pal[Math.floor(h * pal.length) % pal.length];
      tri(atM(cx, cy, out), atM(p[0], p[1], out), atM(q[0], q[1], out), hex);
    }
  };
  const flat = (pts, hex) => facet(pts, [hex]);
  const hexagon = (cx, cy, rx, ry, pal, salt = 0, n = 6) => facet(Array.from({ length: n }, (_, k) => [cx + Math.cos((k / n) * 6.283 + 0.3) * rx, cy + Math.sin((k / n) * 6.283 + 0.3) * ry]), pal, salt);
  // body and head
  facet(TORSO, PAL.jacket, 1);
  facet([[5.6, 13.6], [7, 11.8], [5.6, 10], [4.2, 11.8]], ['#37c1a5', '#2fa38b'], 16); // a couple of Kobra patchwork diamonds
  facet([[21.4, 5.4], [23, 3.4], [21.4, 1.4], [19.8, 3.4]], ['#f78154', '#e5673e'], 17);
  facet(NECK, PAL.skin, 2);
  facet(HAIR, PAL.hair, 3);
  facet(FACE, PAL.skin, 4);
  hexagon(12.3, 23.2, 0.9, 1.3, ['#9c5a36'], 5); // ear
  flat([[16.2, 25.6], [18.8, 26.1], [18.9, 25.4], [16.3, 25.0]], DARK); // brow
  flat([[16.7, 24.5], [18.4, 24.9], [18.5, 24.2], [16.9, 23.9]], DARK); // eye
  flat([[17.0, 20.6], [19.3, 21.0], [19.1, 19.4], [17.5, 19.1]], DARK); // open mouth, singing
  hexagon(7.4, 14.2, 0.9, 0.9, ['#e0b04a', '#c9962f'], 6); // gold pin
  // arms: the fretting arm (his left, our right) bends up to the neck; the strumming arm reaches across
  facet([[21.5, 16.2], [24.6, 13.5], [24.2, 8.2], [21.8, 9.6]], PAL.arm, 7); // upper arm
  facet([[22, 7.6], [24.6, 9.8], [20.4, 16.6], [18.2, 14.6]], PAL.arm, 8); // forearm
  facet([[4.6, 16], [1.6, 13.2], [2.2, 7.4], [5.0, 9.4]], PAL.arm, 9); // strumming upper arm
  // the guitar: big, red, slung across the middle of the wall, neck rising to the upper right
  const gx = 11.5, gy = 8.6, ang = Math.atan2(19.3 - gy, 23.8 - gx), ca = Math.cos(ang), sa = Math.sin(ang);
  const G = (pts, k = 1) => pts.map(([u, v]) => [gx + u * k * ca - v * k * sa, gy + u * k * sa + v * k * ca]); // u along the neck, v across
  const BIG = 1.25; // the body (and its pickguard / bridge) scaled up
  const BODY = [[-6, 0], [-5.2, -3], [-2.6, -4.3], [0.6, -3.8], [2.2, -2.8], [4.6, -3], [5.8, -1.4], [5.6, 1.2], [4.4, 2.8], [2, 2.6], [0.4, 3.6], [-2.6, 4.4], [-5.2, 3.2]];
  facet(G(BODY, BIG), ['#d8343a', '#c42a33', '#e5484c', '#b0232c'], 10);
  facet(G([[-2.8, -0.6], [-1.4, -2.8], [1.8, -2.4], [3.2, -0.8], [2.4, 1.6], [-0.4, 2], [-2.2, 1.2]], BIG), ['#f6f2e8', '#e6e1d6'], 11); // pickguard
  flat(G([[-4.1, -1.5], [-3.4, -1.5], [-3.4, 1.5], [-4.1, 1.5]], BIG), '#3a3a46'); // bridge
  flat(G([[6.6, -0.85], [15.4, -0.75], [15.4, 0.75], [6.6, 0.85]]), '#2a1f1a'); // neck
  for (const u of [8.4, 10.2, 11.9, 13.4, 14.7]) flat(G([[u, -0.85], [u + 0.24, -0.85], [u + 0.24, 0.85], [u, 0.85]]), '#c9c4b8'); // frets
  flat(G([[15.4, -1.0], [18.1, -1.25], [18.3, 1.05], [15.4, 1.0]]), '#1d1a2e'); // headstock
  for (const u of [16.2, 17.0, 17.8]) hexagon(...G([[u, 1.45]])[0], 0.3, 0.3, ['#e6e1d6'], 12);
  // hands in rainbow facets: one round the neck, one strumming over the body (with its forearm)
  hexagon(...G([[11.2, 0]])[0], 1.8, 1.6, PAL.hand, 13);
  facet([[2.2, 6.6], [5.0, 9.6], [11.0, 7.6], [9.8, 4.8]], PAL.arm, 14); // strumming forearm over the guitar
  hexagon(...G([[-2, -1.4]])[0], 1.9, 1.7, PAL.hand, 15);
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
