// signature.js — ordinary OSM buildings the city draws its own way, by OSM id (they keep the bake's collider, the
// camera's occluder and the far stand-in; city.js buildBuildings hands each to its builder): the Near North
// churches (churches.js), the casino in the old Medinah Temple (casino.js), the tops of 35 East Wacker and 150 N
// Michigan (skyline-tops.js), Symphony Center (symphony.js), the Library 'L' stop's station house (drawn with its station: library-station.js).
// An entry: { wall (its colour, for the stand-in too), fam (its palette family, for the roof trim), H (the height
// the city takes for it, in place of the bake's: several were guesses), noShops (no shop fronts or construction
// scaffolds on it), noCollider (its footprint's collider dropped: its builder adds its own), build(B, b, ctx) → { top,
// boxes?, solid?, overhangs? } }. An entry without build is drawn as an ordinary building, in its own colour and height.
import { CHURCHES } from './churches.js';
import { CASINO } from './casino.js';
import { SKYLINE } from './skyline-tops.js';
import { SYMPHONY } from './symphony.js';
import { LIB_STATION_SIG } from './library-station.js';

export const SIGNATURE = new Map([...CHURCHES, ...CASINO, ...SKYLINE, ...SYMPHONY, LIB_STATION_SIG]);

/** Before anything is built: the heights the city takes for these buildings, and which keep their walls clear. */
export function prepSignature(map) {
  for (const b of map.buildings) {
    const s = SIGNATURE.get(b.id);
    if (!s) continue;
    if (s.H) b.H = s.H;
    if (s.noShops) b.sig = true; // (shopfronts.js, crane-sites.js: no shop fronts, no scaffolds)
    if (s.noCollider && map.colliders?.buildings) { // (open underneath: its builder adds its own colliders)
      const xs = b.o.map((q) => q[0]), zs = b.o.map((q) => q[1]), x0 = Math.min(...xs) - 0.6, x1 = Math.max(...xs) + 0.6, z0 = Math.min(...zs) - 0.6, z1 = Math.max(...zs) + 0.6;
      map.colliders.buildings = map.colliders.buildings.filter((r) => !r.every(([x, z]) => x >= x0 && x <= x1 && z >= z0 && z <= z1));
    }
  }
}
