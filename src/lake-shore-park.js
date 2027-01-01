// lake-shore-park.js — Lake Shore Park's running track and tennis courts, behind the Museum of Contemporary Art. The two
// courts are where OpenStreetMap has them, side by side in a fence at the park's west end; the track is traced off an aerial:
// a long soft red loop (about a quarter mile) round the courts and the open field, trees along the streets outside it.
// The bake drew the courts' pad as a second lawn on the park's: prepContemporaryArt flags it `phantom`.
import { court, courtFence } from './museum-campus.js';
import { inRing, mulberry32 } from './mapData.js';
import { treeAt } from './trees.js';

const TRACK = { x0: 506.8, x1: 665, z0: -1300, z1: -1254.5, r: 14, hw: 1.9 }; // its middle line, its half width
const RED = '#bd7a62', LINE = '#e3cfc0', PAD = '#8fa39a';
export const TENNIS = { x0: 511, x1: 539.6, z0: -1292, z1: -1260 };

/** A rounded rectangle, n steps to a corner. */
const loop = ({ x0, x1, z0, z1, r }, n = 6) => [[x1 - r, z1 - r, 0], [x0 + r, z1 - r, 1], [x0 + r, z0 + r, 2], [x1 - r, z0 + r, 3]]
  .flatMap(([x, z, q]) => Array.from({ length: n + 1 }, (_, k) => { const a = ((q + k / n) * Math.PI) / 2; return [x + Math.cos(a) * r, z + Math.sin(a) * r]; }));

export function buildLakeShorePark(ctx) {
  const { map, B, world, surface, keepClear } = ctx, T = TENNIS, cx = (T.x0 + T.x1) / 2, cz = (T.z0 + T.z1) / 2;
  if (!map.parks?.some((p) => p.bare && inRing(cx, cz, p.outer))) return; // (not this map)
  const y = surface.heightAt(600, cz), mid = loop(TRACK).flat(), flat = { cast: false, sides: false };
  B.sweep(mid, true, -TRACK.hw, TRACK.hw, y + 0.02, y + 0.02, RED, { ...flat, offset: -1 });
  for (const l of [-TRACK.hw, -0.05, TRACK.hw - 0.1]) B.sweep(mid, true, l, l + 0.1, y + 0.03, y + 0.03, LINE, { ...flat, offset: -2 });
  const { x0, x1, z0, z1 } = TRACK; keepClear.push({ x0: x0 - 3, x1: x1 + 3, z0: z0 - 3, z1: z1 + 3 }); // (no scattered tree on the track or the field)
  // the courts, on one pad
  B.box(T.x0, y - 0.05, T.z0, T.x1, y + 0.04, T.z1, PAD, { cast: false });
  for (const x of [517.3, 531.9]) court(B, world, keepClear, x, cz, 0, 'tennis', y, false);
  courtFence(B, world, cx, cz, (T.x1 - T.x0) / 2, (T.z1 - T.z0) / 2, 0, y);
  // the trees between the track and the streets
  const rng = mulberry32(808);
  for (const [z, a] of [[-1307.6, 520], [-1246.6, 527]]) for (let x = a; x < 662; x += 20) {
    const px = x + (rng() - 0.5) * 7, pz = z + (rng() - 0.5) * 1.6;
    treeAt(B, px, pz, y, rng); world.addCircle(px, pz, 0.4);
  }
}
