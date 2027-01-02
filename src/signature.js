// signature.js — ordinary OSM buildings the city draws its own way, by OSM id (they keep the bake's collider, the
// camera's occluder and the far stand-in; city.js buildBuildings hands each to its builder): the Near North
// churches (churches.js), the casino in the old Medinah Temple (casino.js), the tops of 35 East Wacker and 150 N
// Michigan (skyline-tops.js), Symphony Center (symphony.js), the Cultural Center (cultural-center.js), Holy Name Cathedral
// (holy-name.js), the Auditorium, the Fine Arts Building and the Blackstone (michigan-south.js), the old pumping station
// (pumping-station.js), City Hall (city-hall.js), the Reid, Murdoch building (reid-murdoch.js), the Rookery, Marquette,
// Monadnock and Reliance (loop-fronts.js), the Palace theatre (palace.js), the Palmer House (palmer-house.js), Chase Tower (chase-tower.js), Block 37 (block-37.js), Water Tower Place and 900 N Michigan (mag-mile-malls.js), the glass store on the river (riverfront-store.js), the Library 'L' stop's station house (drawn with its station: library-station.js).
// An entry: { wall (its colour, for the stand-in too), fam (its palette family, for the roof trim), H (the height
// the city takes for it, in place of the bake's: several were guesses), parts (its masses in place of the bake's), noShops (no shop fronts or construction
// scaffolds on it), noCollider (its footprint's collider dropped: its builder adds its own), build(B, b, ctx) → { top,
// boxes?, solid?, overhangs?, arcade? (buildArcade's boxes, for a building over a covered walk) } }. An entry without build is drawn as an ordinary building, in its own colour and height.
import { CHURCHES } from './churches.js';
import { CASINO } from './casino.js';
import { SKYLINE } from './skyline-tops.js';
import { SYMPHONY } from './symphony.js';
import { CULTURAL } from './cultural-center.js';
import { HOLY_NAME } from './holy-name.js';
import { MICHIGAN_SOUTH } from './michigan-south.js';
import { PUMPING } from './pumping-station.js';
import { CITY_HALL } from './city-hall.js';
import { REID } from './reid-murdoch.js';
import { LOOP_FRONTS } from './loop-fronts.js';
import { PALACE } from './palace.js';
import { PALMER } from './palmer-house.js';
import { CHASE } from './chase-tower.js';
import { BLOCK_37 } from './block-37.js';
import { MAG_MALLS } from './mag-mile-malls.js';
import { LIB_STATION_SIG } from './library-station.js';
import { NEWBERRY } from './newberry.js';
import { WABASH_PUB } from './wabash-pub.js';
import { NAVY_PIER } from './navy-pier.js';
import { WATER_PLANT } from './water-plant.js';
import { HARBOR } from './harbor.js';
import { RIVERFRONT_STORE } from './riverfront-store.js';

export const SIGNATURE = new Map([...CHURCHES, ...CASINO, ...SKYLINE, ...SYMPHONY, ...CULTURAL, ...HOLY_NAME, ...MICHIGAN_SOUTH, ...PUMPING, ...CITY_HALL, ...REID, ...LOOP_FRONTS, ...PALACE, ...PALMER, ...CHASE, ...BLOCK_37, ...MAG_MALLS, ...NEWBERRY, ...WABASH_PUB, ...NAVY_PIER, ...WATER_PLANT, ...HARBOR, ...RIVERFRONT_STORE, LIB_STATION_SIG]);

/** Before anything is built: the heights the city takes for these buildings, and which keep their walls clear. */
export function prepSignature(map) {
  for (const b of map.buildings) {
    const s = SIGNATURE.get(b.id);
    if (!s) continue;
    if (s.H) b.H = s.H;
    if (s.parts) b.parts = s.parts;
    if (s.ownFront) b.ownFront = s.ownFront; // (the kind of place its builder draws itself: shopfronts.js leaves it to it)
    if (s.noShops) b.sig = true; // (shopfronts.js, crane-sites.js: no shop fronts, no scaffolds)
    if (s.noCollider && map.colliders?.buildings) { // (open underneath: its builder adds its own colliders)
      const xs = b.o.map((q) => q[0]), zs = b.o.map((q) => q[1]), x0 = Math.min(...xs) - 0.6, x1 = Math.max(...xs) + 0.6, z0 = Math.min(...zs) - 0.6, z1 = Math.max(...zs) + 0.6;
      map.colliders.buildings = map.colliders.buildings.filter((r) => !r.every(([x, z]) => x >= x0 && x <= x1 && z >= z0 && z <= z1));
    }
  }
}
