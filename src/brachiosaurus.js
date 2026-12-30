// brachiosaurus.js — the Field Museum's Brachiosaurus: the dark bronze cast of the skeleton that stands out on the
// museum's north-west terrace (museum-campus.js lays the terrace and calls this), facing north-west toward the Drive.
// Bones from brachio-sculpt.js; dark gunmetal bronze, washed paler on the tops where the weather gets at it, with warm
// bronze showing through in blotches and the skull's eyes and nostrils dark. Tier 1 ink, like the lions and the cars,
// so every bone gets its line. Two levels (THREE.LOD): the detailed one within BRACHIO_NEAR metres of the camera, the
// plain one past it — both made at load (a few ms). Every vertex is draped onto the ground under it, as the static
// city is, so the feet stand exactly on the terrace's paving.
import * as THREE from 'three';
import { getGradientMap, tagTier1 } from './materials.js';
import { groundAt } from './terrain.js';
import { sculptBrachio, BRACHIO_FEET, BRACHIO_MID } from './brachio-sculpt.js';

export const BRACHIO_NEAR = 75; // (m from the camera: the detailed level within it, the plain one past it)

let material = null;
const brachioMaterial = () => (material ??= tagTier1(new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: getGradientMap(), vertexColors: true })));

const C = (hex) => new THREE.Color(hex); // (linear, as vertex colours are taken)
const BRONZE = { dark: C('#4e575c'), mid: C('#7b858b'), light: C('#b0bbc1'), warm: C('#927f62'), hollow: C('#15181a') };
const sstep = (a, b, t) => { const u = Math.min(1, Math.max(0, (t - a) / (b - a))); return u * u * (3 - 2 * u); };

/** The bronze: gunmetal, paler on the tops, dark underneath and at the feet, blotched warm; the skull's hollows black. */
function paint({ position: p, normal: n, part }) {
  const col = new Float32Array(p.length), c = new THREE.Color();
  for (let i = 0, v = 0; i < p.length; i += 3, v++) {
    if (part[v] === 1) c.copy(BRONZE.hollow);
    else {
      const x = p[i], y = p[i + 1], z = p[i + 2], ny = n[i + 1];
      c.copy(BRONZE.mid).lerp(BRONZE.light, sstep(0.1, 0.9, ny) * 0.75).lerp(BRONZE.dark, sstep(-0.1, -0.8, ny) * 0.55);
      const mott = Math.sin(x * 1.7 + y * 2.3 + z * 3.1) * Math.sin(x * 0.9 - z * 2.2 + y * 1.4); // (the bronze's blotches)
      if (mott > 0) c.lerp(BRONZE.warm, mott * 0.45);
      if (y < 1) c.lerp(BRONZE.dark, sstep(1, 0.1, y) * 0.35); // (the feet, splashed and shaded)
    }
    col[i] = c.r; col[i + 1] = c.g; col[i + 2] = c.b;
  }
  return col;
}

/** A level's mesh: its sculpt turned to face (fx, fz) from the shoulders' point (sx, sz), relative to the LOD's (mx, my, mz),
 *  each vertex draped onto the ground under it. */
function level(lod, sx, sz, fx, fz, mx, my, mz, top) {
  const g = sculptBrachio(lod), p = g.position, n = g.normal, rx = -fz, rz = fx; // (right = forward × up)
  const color = paint(g), pos = new Float32Array(p.length), nrm = new Float32Array(n.length);
  for (let i = 0; i < p.length; i += 3) {
    const wx = sx + fx * p[i] + rx * p[i + 2], wz = sz + fz * p[i] + rz * p[i + 2];
    pos[i] = wx - mx; pos[i + 1] = p[i + 1] + groundAt(wx, wz) + top - my; pos[i + 2] = wz - mz;
    nrm[i] = fx * n[i] + rx * n[i + 2]; nrm[i + 1] = n[i + 1]; nrm[i + 2] = fz * n[i] + rz * n[i + 2];
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geo.setIndex(new THREE.BufferAttribute(g.index, 1));
  geo.computeBoundingSphere();
  const m = new THREE.Mesh(geo, brachioMaterial());
  m.castShadow = true; m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  return m;
}

/** The shoulders' ground point and forward / right axes for a skeleton centred on (x, z) facing (nx, nz). */
function frame({ x, z, nx, nz }) {
  const l = Math.hypot(nx, nz) || 1, fx = nx / l, fz = nz / l;
  return { fx, fz, rx: -fz, rz: fx, sx: x - fx * BRACHIO_MID, sz: z - fz * BRACHIO_MID };
}

/** Where its feet stand ([x, z, r] each), for the car to hit. */
export function brachioFeet(spot) {
  const { fx, fz, rx, rz, sx, sz } = frame(spot);
  return BRACHIO_FEET.map(([a, b, r]) => [sx + fx * a + rx * b, sz + fz * a + rz * b, r]);
}

/**
 * The skeleton, its middle (nose to tail) at (x, z), facing (nx, nz), standing on a surface `top` m above the ground
 * (a terrace's paving). → a THREE.LOD.
 */
export function brachiosaurus(spot) {
  const { fx, fz, sx, sz } = frame(spot), top = spot.top ?? 0;
  const lod = new THREE.LOD();
  lod.name = 'field-brachiosaurus';
  const my = groundAt(spot.x, spot.z) + top;
  lod.position.set(spot.x, my, spot.z);
  lod.addLevel(level(0, sx, sz, fx, fz, spot.x, my, spot.z, top), 0);
  lod.addLevel(level(1, sx, sz, fx, fz, spot.x, my, spot.z, top), BRACHIO_NEAR);
  lod.updateMatrix();
  lod.matrixAutoUpdate = false;
  lod.updateMatrixWorld(true);
  return lod;
}
