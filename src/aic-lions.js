// aic-lions.js — Edward Kemeys's two bronze lions (1894) at the foot of the Art Institute's Michigan Ave stair, after
// photos of the real pair: larger than life (~2.9 m to the top of the head), each striding on a bronze base on
// its granite pedestal, both facing the avenue — the north one with its head up and its jaw open, the south one with
// its head level and its mouth shut ("on the prowl"). Heavy shaggy manes down the chest and over the shoulders, deep
// chests, tucked bellies, massive forelegs, the tail hung in a long S down to the base. Verdigris patina, pale where
// the weather washes it, dark bronze in the hollows.
//
// Sculpted, not boxed (lion-sculpt.js): smooth normals, so the cel shading falls in clean bands and the comic ink
// finds the silhouette, the mane's locks and the jaw; Tier 1 ink, like the cars and people. Two levels (THREE.LOD):
// the detailed mesh (~1.2k triangles) within LION_NEAR metres of the camera, a plain one (~500) past it. The plain
// ones are made at load (~15 ms each); the detailed ones are sculpted in a worker (lion-worker.js) and swapped in
// when they arrive, the plain one standing in until then. In December each wears a holiday wreath with a red bow,
// as the real ones do (lion-wreath.js; preview with ?month=12).
import * as THREE from 'three';
import { getGradientMap, tagTier1 } from './materials.js';
import { groundAt } from './terrain.js';
import { sculptLion, BASE_DROP } from './lion-sculpt.js';
import { sculptWreath } from './lion-wreath.js';
import { MONTH } from './calendar.js';

export const LION_NEAR = 55; // (m from the camera: the detailed mesh within it, the plain one past it)
const NEAR = { h: 0.08, tris: 1200 }, FAR = { h: 0.15, tris: 500 }; // (how finely each is sculpted (m), and what it is cut down to)

let material = null;
const lionMaterial = () => (material ??= tagTier1(new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: getGradientMap(), vertexColors: true })));

function lionMesh({ position, normal, color, index }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, lionMaterial());
  m.castShadow = true; m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  return m;
}

/**
 * The pair: `spots` = [{ x, z, top, nx, nz, pose, bow }] — each lion's middle on its pedestal (top: the pedestal's
 * height above the ground there), the way it faces (nx, nz), its pose ('roar' | 'prowl') and the side its December
 * wreath's bow is on (+1 its right, −1 its left). → a group of two LODs.
 */
export function aicLions(spots) {
  const group = new THREE.Group();
  group.name = 'aic-lions';
  const up = new THREE.Vector3(0, 1, 0), lods = new Map();
  for (const s of spots) {
    const lod = new THREE.LOD();
    lod.name = `aic-lion-${s.pose}`;
    lod.addLevel(lionMesh(sculptLion(s.pose, FAR.h, FAR.tris)), 0);
    if (MONTH === 12) lod.add(lionMesh(sculptWreath(s.pose, s.bow ?? 1))); // (not a level: shown at every distance)
    const fwd = new THREE.Vector3(s.nx, 0, s.nz).normalize(), right = new THREE.Vector3().crossVectors(fwd, up);
    lod.matrixAutoUpdate = false;
    lod.matrix.makeBasis(fwd, up, right).setPosition(s.x, groundAt(s.x, s.z) + s.top + BASE_DROP, s.z);
    lod.matrix.decompose(lod.position, lod.quaternion, lod.scale); // (LOD measures from its world position)
    group.add(lod);
    lods.set(s.pose, lod);
  }
  group.updateMatrixWorld(true);
  if (typeof Worker !== 'undefined') { // (a headless build keeps the plain ones)
    const worker = new Worker(new URL('./lion-worker.js', import.meta.url), { type: 'module' });
    let left = lods.size;
    worker.onmessage = ({ data }) => {
      const lod = lods.get(data.pose);
      if (data.error) console.warn('aic-lions: the detailed lion was not made', data.error);
      else if (lod) {
        lod.levels[0].distance = LION_NEAR; // (the plain one moves out past LION_NEAR, the detailed one in front of it)
        lod.addLevel(lionMesh(data), 0);
        lod.updateMatrixWorld(true);
      }
      if (--left === 0) worker.terminate();
    };
    for (const pose of lods.keys()) worker.postMessage({ pose, ...NEAR });
  }
  return group;
}
