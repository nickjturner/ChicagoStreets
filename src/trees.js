// trees.js — the city's trees, by the season (calendar.js): green from April to September, gold, orange or red in October
// and browner in November, bare from December to March (the same trunk, with the branches that were inside the crown). The
// conifers stay green.
//
// The tree: One trunk, then a canopy of 2–3 overlapping low-poly lobes: a darker skirt of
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
import { MONTH, WINTER } from './calendar.js';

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

export const BARE = WINTER || MONTH === 3;
// a broadleaf's [lower boughs, body, body, crown] in autumn
const FALL = MONTH === 10 ? [['#b9771f', '#e0a32c', '#d8942a', '#f3cb4c'], ['#a9531c', '#d9782a', '#cf6a26', '#f0a040'], ['#8f2f22', '#c04a2c', '#b5402a', '#de7040']]
  : MONTH === 11 ? [['#8a5a22', '#b57f2e', '#a87028', '#cf9c42'], ['#7d3f1e', '#a95a28', '#9c4e24', '#c47a3a'], ['#6b2a22', '#93402c', '#88382a', '#ad5a3a']] : null;
/** This month's leaf colours for the tree at (x, z), or null while it is green. (By its place: no draw of the seed's.) */
export const fallLeaves = (x, z) => (FALL ? FALL[Math.floor((Math.abs(Math.sin(x * 12.99 + z * 78.23) * 43758.5) % 1) * 3)] : null);

/** A bare crown's limbs for a tree of radius 1: [trunk, elbow, tip] each, where the leaves were. */
export const CROWN_BASE = 2.35;
export function bareLimbs(n) {
  return Array.from({ length: n }, (_, i) => { // (round the trunk by the golden angle, the lowest from just inside the crown)
    const a = i * 2.4, f = i / (n - 1), y0 = CROWN_BASE - 0.12 + f * 1.05, y1 = CROWN_BASE + 0.42 + f * 1.25, R = 1.2 * Math.sqrt(1 - ((y1 - CROWN_BASE - 0.75) / 1.3) ** 2), c = Math.cos(a) * R, d = Math.sin(a) * R;
    return [[0, y0, 0], [c * 0.55, y0 + (y1 - y0) * 0.45, d * 0.55], [c, y1, d]];
  });
}
/** A limb's two twigs, from its elbow. */
export const twigs = ([, , q]) => [-1, 1].map((e) => [q[0] * 0.85 - e * q[2] * 0.42, q[1] + 0.14 - e * 0.1, q[2] * 0.85 + e * q[0] * 0.42]);

let branches = null;
/** The branches alone (no trunk), ~130 triangles. */
function branchGeometry() {
  if (branches) return branches;
  const P = [], U = new THREE.Vector3(), V = new THREE.Vector3(), D = new THREE.Vector3();
  const limb = (p, q, a, b) => { // three-sided, to a point when b is 0
    D.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]).normalize(); U.set(D.y, -D.x, 0.3).cross(D).normalize(); V.crossVectors(D, U);
    const at = (o, r, k) => { const t = (k / 3) * Math.PI * 2, c = Math.cos(t) * r, s = Math.sin(t) * r; return [o[0] + U.x * c + V.x * s, o[1] + U.y * c + V.y * s, o[2] + U.z * c + V.z * s]; };
    for (let k = 0; k < 3; k++) { const A = at(p, a, k), B = at(p, a, k + 1), C = at(q, b, k + 1); P.push(...A, ...B, ...C); if (b) P.push(...A, ...C, ...at(q, b, k)); }
  };
  limb([0, CROWN_BASE - 0.05, 0], [0.04, CROWN_BASE + 1.85, -0.03], 0.1, 0);
  for (const l of bareLimbs(8)) { limb(l[0], l[1], 0.055, 0.036); limb(l[1], l[2], 0.036, 0); for (const t of twigs(l)) limb(l[1], t, 0.027, 0); }
  branches = new THREE.BufferGeometry();
  branches.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
  return branches;
}
/** The bare crown of a tree standing at height y: w its radius, top the height of its topmost twig. */
export function bareCrown(B, x, z, y, w, top, rot = 0) {
  B.geometry(branchGeometry(), place(x, y, z, w, (top - y) / (CROWN_BASE + 1.85), w, rot), PALETTE.trunk, { foliage: true }); // (with the leaves: no draw call of its own)
}

/** A small deterministic generator (seed → rnd in 0…1), so a tree looks the same every build. */
export function treeRng(seed) {
  let s = (Math.imul(seed, 2654435761) + 1) >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/**
 * Plant one tree at (x, z) with its base at ground height y.
 * @param {import('./builder.js').StaticBuilder} B
 * @param {() => number} rnd  a seed's generator (see treeRng)
 * @param {{scale?:number, patch?:boolean}} opts  scale: 1 is a park tree 6–8 m tall;
 *   patch: false where the ground patch would hang over a bed's edge
 */
export function treeAt(B, x, z, y, rnd, { scale = 1, patch = true } = {}) {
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
    const leaves = fallLeaves(x, z) ?? [PALETTE.leafShade, PALETTE.leaf, PALETTE.leaf2, PALETTE.leafSun];
    const body = rnd() < 0.5 ? leaves[1] : leaves[2], sun = TREE.lobes > 2 && rnd() < 0.7; // (drawn in every season: the seed's next tree stays as it was)
    if (BARE) bareCrown(B, x, z, y, r, top + r * 1.85, rot);
    else {
      lobe(top + r * TREE.skirtLift, r * 1.02, r * 0.82, leaves[0], a0);
      lobe(top + r * TREE.bodyLift, r * 0.88, r * 0.95, body, a1);
      if (sun) lobe(top + r * TREE.crownLift, r * 0.58, r * 0.62, leaves[3], a2);
    }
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
