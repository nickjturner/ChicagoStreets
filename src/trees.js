// trees.js — the park trees. One trunk, then a canopy of 2–3 overlapping low-poly lobes: a darker skirt of
// boughs at the bottom, the body in the park green, a brighter crown on top, all flat shaded so every facet
// catches the sun and the canopy reads as a solid, turning shape instead of a flat disc. A soft dark patch
// on the ground under the trunk roots each tree.
//
// The canopies are emitted as `foliage` geometry: they go to their own material (materials.js
// toonFoliageVC), which flat shades them and marks them in the colour target's alpha, so the comic filters
// (comic.js) can step their ink off the leaves.
import * as THREE from 'three';
import { GEO, place } from './builder.js';
import { PALETTE } from './materials.js';

/** The tree look. Build-time values: change them and reload. */
export const TREE = {
  lobes: 3,          // canopy lobes: 2 or 3 (a third of the trees get 2)
  spread: 0.55,      // how far a lobe sits off the trunk, × the canopy radius
  crownLift: 1.5,    // the sunlit crown's height over the canopy base, × the radius
  bodyLift: 0.95,    // the middle lobe's height over it
  skirtLift: 0.5,    // the dark lower boughs' height
  shadow: 1.2,       // the ground patch's radius, × the canopy radius (0 = none)
  pine: 0.2,         // share of the trees that are conifers
};

const LEAVES = [PALETTE.leafShade, PALETTE.leaf, PALETTE.leaf2, PALETTE.leafSun];

/** A small deterministic generator (seed → rnd in 0…1), so a tree looks the same every build. */
export function treeRng(seed) {
  let s = (Math.imul(seed, 2654435761) + 1) >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/**
 * Plant one tree at (x, z) with its base at ground height y.
 * @param {import('./builder.js').StaticBuilder} B
 * @param {() => number} rnd  a seed's generator (see treeRng)
 * @param {{scale?:number, leaves?:string[], patch?:boolean}} opts  scale: 1 is a park tree 6–8 m tall; leaves: other colours
 *   for a broadleaf's [lower boughs, body, body, crown]; patch: false where the ground patch would hang over a bed's edge
 */
export function treeAt(B, x, z, y, rnd, { scale = 1, leaves = LEAVES, patch = true } = {}) {
  const r = (1.5 + rnd() * 1.0) * scale;
  const h = r * 2.0;
  const top = y + h + 0.6;
  const rot = rnd() * Math.PI * 2;
  const opts = { foliage: true };
  B.box(x - 0.17, y, z - 0.17, x + 0.17, top, z + 0.17, PALETTE.trunk);

  const lobe = (cy, sx, sy, color, ang) => {
    const off = TREE.spread * r;
    B.geometry(GEO.ico, place(x + Math.cos(ang) * off, cy, z + Math.sin(ang) * off, sx, sy, sx, rot + ang), color, opts);
  };

  if (rnd() < TREE.pine) {
    // a conifer: three stacked cones, dark at the skirt, bright at the tip
    B.geometry(GEO.cone6, place(x, top + r * 0.5, z, r * 1.15, r * 1.45, r * 1.15, rot), PALETTE.leaf2, opts);
    B.geometry(GEO.cone6, place(x, top + r * 1.0, z, r * 0.9, r * 1.35, r * 0.9, rot + 0.5), PALETTE.pine, opts);
    B.geometry(GEO.cone6, place(x, top + r * 1.45, z, r * 0.6, r * 1.2, r * 0.6, rot + 1.1), PALETTE.leafSun, opts);
  } else {
    const a0 = rnd() * Math.PI * 2, a1 = a0 + 2.0 + rnd() * 1.2, a2 = a1 + 1.8 + rnd();
    const body = rnd() < 0.5 ? leaves[1] : leaves[2];
    lobe(top + r * TREE.skirtLift, r * 1.02, r * 0.82, leaves[0], a0);
    lobe(top + r * TREE.bodyLift, r * 0.88, r * 0.95, body, a1);
    if (TREE.lobes > 2 && rnd() < 0.7) lobe(top + r * TREE.crownLift, r * 0.58, r * 0.62, leaves[3], a2);
  }

  // the soft dark patch under the trunk: a circle of the tree-shadow material, one merged draw call
  if (TREE.shadow > 0 && patch) {
    const rad = r * TREE.shadow;
    const disc = new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2);
    const geo = disc.index ? disc.toNonIndexed() : disc;
    if (geo !== disc) disc.dispose();
    geo.scale(rad, 1, rad).translate(x, y + 0.03, z);
    geo.userData.size = rad * 2;
    B.bucket('#2a2440', { treeShadow: true, cast: false, receive: false }).geos.push(geo);
  }
}
