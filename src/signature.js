// signature.js — ordinary OSM buildings the city draws its own way, by OSM id (they keep the bake's collider, the
// camera's occluder and the far stand-in; city.js buildBuildings hands each to its builder): the Near North
// churches (churches.js), the casino in the old Medinah Temple (casino.js), the tops of 35 East Wacker and 150 N
// Michigan (skyline-tops.js). An entry: { wall (its colour, for the stand-in too), fam (its palette family, for the
// roof trim), H (the height the city takes for it, in place of the bake's: several were guesses), noShops (no shop
// fronts or construction scaffolds on it), build(B, b, ctx) → { top, boxes?, solid?, overhangs? } }. An entry
// without build is drawn as an ordinary building, in its own colour and height.
import { CHURCHES } from './churches.js';
import { CASINO } from './casino.js';
import { SKYLINE } from './skyline-tops.js';

export const SIGNATURE = new Map([...CHURCHES, ...CASINO, ...SKYLINE]);

/** Before anything is built: the heights the city takes for these buildings, and which keep their walls clear. */
export function prepSignature(map) {
  for (const b of map.buildings) {
    const s = SIGNATURE.get(b.id);
    if (!s) continue;
    if (s.H) b.H = s.H;
    if (s.noShops) b.sig = true; // (shopfronts.js, crane-sites.js: no shop fronts, no scaffolds)
  }
}
