// harbor.js — what stands on the water between Monroe Street and Navy Pier, drawn plainly after aerials and photos: the
// yacht club that is a moored ship, the one on the quay at Monroe, the marine police and Coast Guard station, the lock's
// control house with its watch tower and gate cabins, and the lighthouse out on the breakwater. The bake had guessed most
// of their heights from the floor areas (the ship was a 13-storey block). Lake Point Tower, by the pier's gate, is here too.
// The lighthouse really stands 400 m past the map's edge: it is brought in to just inside it, due west, at its real size.
import * as THREE from 'three';
import { place } from './builder.js';
import { WINTER } from './calendar.js';
import { WATER_Y } from './mapData.js';
import { sides, wall } from './water-plant.js';

const SHIP = 151974782, STATION = 210969054, CLUB = 210969079, CLUB_LODGE = 235553157, LOCK_TOWER = 925740536, LOCK_SHOP = 210969109;
const WHITE = '#eef0ee', HULL = '#262c36', TRIM = '#c9cdd0', GLASS = '#3a4854', STEEL = '#8696a3', STEEL_ROOF = '#a9b3bb', STONE = '#a49c90', ROCK = '#8f8a80', IRON = '#2b3036';
const SNOW = '#e9ebf2', RED = '#b5483c', BLUE = '#3f5f9c', SAND = '#d8b98e', BROWN = WINTER ? SNOW : '#8a5f50', WARM = { lit: '#ffd9a0' };
const LAKE_POINT = 150408224, LAKE_POINT_H = 191, BRONZE = '#38322e', BRONZE_GLASS = '#5c524b', BRONZE_ROOF = '#4a4541';
const box = (x0, x1, z0, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const solid = (B, ring, y0, y1, color, roof = color, opts) => B.extrude({ outer: ring, holes: [] }, y0, y1, roof, color, opts);

/** Plain walls with a strip of windows per floor ([bottom, top] heights) and a flat roof, all in one plane. */
function block(B, ring, y0, H, color, roof, bands, { bay = 4, gap = 0.7 } = {}) {
  let c = 0;
  sides(ring, (at, L, n) => {
    const k = Math.floor(L / bay), d = L / (k || 1);
    let y = y0;
    if (k) for (const [a, b] of bands) {
      wall(B, at, n, 0, L, y, a, color);
      for (let i = 0; i < k; i++) wall(B, at, n, i * d + gap, (i + 1) * d - gap, a, b, GLASS, (c++ * 7) % 11 < 5 ? WARM : {});
      for (let i = 0; i <= k; i++) wall(B, at, n, Math.max(0, i * d - gap), Math.min(L, i * d + gap), a, b, color);
      y = b;
    }
    wall(B, at, n, 0, L, y, H - 0.4, color);
  });
  solid(B, ring, H - 0.4, H, TRIM, roof);
}
/** A hipped roof cut off flat on top: eaves on the box, its top drawn in by d. */
function hip(B, [x0, x1, z0, z1], y, h, d, color, top = color) {
  const a = box(x0, x1, z0, z1), b = box(x0 + d, x1 - d, z0 + d, z1 - d), s = Math.hypot(h, d);
  [[0, -1], [1, 0], [0, 1], [-1, 0]].forEach(([nx, nz], i) => {
    const j = (i + 1) % 4;
    B.face([a[i][0], y, a[i][1]], [a[j][0], y, a[j][1]], [b[j][0], y + h, b[j][1]], [b[i][0], y + h, b[i][1]], [(nx * h) / s, d / s, (nz * h) / s], color, { cast: true });
  });
  B.quad(x0 + d, z0 + d, x1 - d, z1 - d, y + h, top);
}

// --- the buildings ----------------------------------------------------------------------------------------------------
/** The yacht club's ship, bow to the west: a dark hull with a white band, two decks of cabins, the bridge and a funnel. */
const ship = (B, b, { ring }) => {
  solid(B, ring, WATER_Y - 1, 0.6, HULL);
  solid(B, ring, 0.6, 3.6, WHITE, TRIM);
  block(B, box(1146, 1231, 193.4, 208.4), 3.6, 6.6, WHITE, TRIM, [[4.5, 5.7]], { bay: 7 });
  block(B, box(1149, 1190, 194.6, 207.2), 6.6, 9.2, WHITE, TRIM, [[7.2, 8.3]], { bay: 7 });
  block(B, box(1201, 1224, 194.6, 207.2), 6.6, 9, WHITE, TRIM, [[7.2, 8.3]], { bay: 7 });
  block(B, box(1150, 1157, 193.4, 208.4), 9.2, 11.8, WHITE, TRIM, [[10, 11.1]], { bay: 2.6, gap: 0.25 }); // the bridge
  const stack = (y, h, r, color) => B.geometry(new THREE.CylinderGeometry(r, r, h, 10), place(1195.5, y + h / 2, 201, 1.5, 1, 1), color);
  stack(6.6, 6.4, 1.9, RED); stack(13, 1.3, 1.95, HULL);
  B.box(1160.9, 9.2, 200.9, 1161.2, 19, 201.2, TRIM); // the mast
  return { top: 9.2, solid: 6 };
};
/** White, under a blue roof, with the old lookout tower. */
const station = (B, b, { ring }) => {
  block(B, ring, 0, 4.2, WHITE, STEEL_ROOF, [[1.2, 2.9]]);
  const main = [1325.4, 1338.4, -227, -194.6], tower = [1326.6, 1331.3, -220.4, -215.6];
  block(B, box(...main), 4.2, 7.6, WHITE, TRIM, [[5, 6.6]]);
  hip(B, [main[0] - 0.5, main[1] + 0.5, main[2] - 0.5, main[3] + 0.5], 7.6, 2.6, 4, BLUE, TRIM);
  block(B, box(...tower), 7.6, 13.4, WHITE, TRIM, [[11.2, 12.7]], { bay: 2.3, gap: 0.2 });
  B.roof(box(tower[0] - 0.4, tower[1] + 0.4, tower[2] - 0.4, tower[3] + 0.4), 13.4, 2, BLUE);
  return { top: 10.2, solid: 7 };
};
const LOCK_HOUSE = [[1612.5, -315], [1619.9, -314.1], [1647.3, -312.4], [1677.1, -313.5], [1687.7, -314.6], [1689.8, -315.9], [1690.5, -318.3], [1690.1, -320.7], [1687.7, -322.3], [1619.8, -321.4]];
/** The lock's long low control house, round at its lake end, with the watch room raised over the middle. */
const lock = (B, b, { ring, world }) => {
  block(B, LOCK_HOUSE, 0, 4.4, STEEL, STEEL_ROOF, [[1.6, 3]], { bay: 6 });
  solid(B, ring, 4.4, 8, STEEL);
  solid(B, ring, 8, 10.6, GLASS, GLASS, WARM);
  solid(B, ring, 10.6, 11.8, STEEL, STEEL_ROOF);
  world.addPolygon(LOCK_HOUSE);
  return { top: 11.8, solid: 10 };
};
const low = (H, color, roof, bands, opts) => (B, b, { ring }) => { block(B, ring, 0, H, color, roof, bands, opts); return { top: H }; };

const entry = (id, H, color, build) => [id, { id, H, wall: color, fam: 'stone', noShops: true, build }];
/** Lake Point Tower: dark bronze glass on its three-lobed plan all the way up, the round core showing on the roof. (The bake's
 *  own massing ran only the core up, over a 12 m clover.) Plain: it is seen from afar. */
const lakePoint = (B, b, { ring, part }) => {
  const facade = { style: 3, color: BRONZE_GLASS };
  B.building({ outer: ring, holes: [] }, 0, LAKE_POINT_H, BRONZE, facade, BRONZE_ROOF);
  B.building({ outer: part(0), holes: [] }, LAKE_POINT_H, LAKE_POINT_H + 6.5, BRONZE, { style: 0, color: BRONZE_GLASS }, BRONZE_ROOF);
  return { top: LAKE_POINT_H, solid: LAKE_POINT_H, boxes: [{ ring: part(0), top: LAKE_POINT_H + 6.5 }] };
};
export const HARBOR = [
  entry(LAKE_POINT, LAKE_POINT_H, BRONZE, lakePoint),
  entry(SHIP, 9.2, WHITE, ship), entry(STATION, 10.2, WHITE, station), entry(LOCK_TOWER, 11.8, STEEL, lock), entry(LOCK_SHOP, 4, STEEL, low(4, STEEL, STEEL_ROOF, [[1.4, 2.7]])),
  entry(CLUB, 7.4, SAND, low(7.4, SAND, BROWN, [[0.9, 2.9], [4.3, 6.2]])), entry(CLUB_LODGE, 4, SAND, low(4, SAND, BROWN, [[1, 2.7]])),
];

/** The ship floats: the quay the bake put under it goes (land, paving, kerb rail and the gap in the water). */
export function prepHarbor(map) {
  if (!map.buildings.some((b) => b.id === SHIP)) return; // (not this map)
  const under = (ring) => ring.every(([x, z]) => x > 1126 && x < 1243 && z > 191 && z < 212), off = (p) => !under(p.outer);
  for (const k of ['land', 'blocks', 'railings']) map[k] = map[k].filter(off);
  for (const w of map.water) w.holes = w.holes.filter((h) => !under(h));
}

// --- the lock's gate cabins and the lighthouse --------------------------------------------------------------------------
const CABINS = [
  [[1535.8, -311.2], [1531.8, -311.2], [1530.7, -312.6], [1530.5, -316.7], [1537.3, -316.9], [1537.4, -313]], [[1533.2, -275.8], [1533.2, -278.9], [1534.4, -279.8], [1535.6, -279.6], [1536.1, -275.9]],
  [[1733.4, -317.8], [1731.9, -316.5], [1730.3, -317.7], [1730.2, -320.6], [1733.3, -320.7]], [[1730, -280], [1730, -283.1], [1732.2, -284.5], [1734.2, -284.5], [1735.1, -283.1], [1735.1, -280]],
];
const LX = 2500, LZ = -400; // (really at 2963, -400)

export function buildHarbor({ map, B, world }) {
  if (!map.buildings.some((b) => b.id === SHIP)) return;
  for (const ring of CABINS) { block(B, ring, 0, 3.4, STEEL, STEEL_ROOF, [[1.5, 2.6]], { bay: 2.4, gap: 0.3 }); world.addPolygon(ring); }
  lighthouse(B);
}
function lighthouse(B) {
  const y0 = WATER_Y + 5, cyl = (r0, r1, y, h, color, n = 12, opts) => B.geometry(new THREE.CylinderGeometry(r1, r0, h, n), place(LX, y + h / 2, LZ), color, opts);
  solid(B, box(LX - 6.5, LX + 6.5, LZ - 10.5, LZ + 10.5), WATER_Y - 2, y0, STONE);
  // the two keepers' buildings, white under red roofs, either side of the tower
  for (const s of [-1, 1]) {
    const z = [LZ + s * 1.5, LZ + s * 9].sort((a, b) => a - b), r = box(LX - 4.4, LX + 4.4, ...z);
    block(B, r, y0, y0 + 3.4, WHITE, WHITE, [[y0 + 1, y0 + 2.4]], { bay: 3.6, gap: 1.1 });
    hip(B, [LX - 4.8, LX + 4.8, z[0] - 0.4, z[1] + 0.4], y0 + 3.4, 2.4, 3.2, WINTER ? '#c9857c' : RED);
  }
  // the tower: white, tapering, a dark gallery, the lantern
  cyl(3.5, 2.7, y0, 14, WHITE);
  for (const y of [7.5, 11]) for (const s of [-1, 1]) B.box(LX + s * 3.05 - 0.25, y0 + y, LZ - 0.45, LX + s * 3.05 + 0.25, y0 + y + 1.3, LZ + 0.45, GLASS);
  cyl(3.7, 3.7, y0 + 14, 0.6, IRON); cyl(2.1, 2.1, y0 + 14.6, 1.9, WHITE); cyl(2.6, 2.6, y0 + 16.5, 0.3, IRON);
  cyl(1.6, 1.6, y0 + 16.8, 2.1, '#7d3a36', 8, { lit: '#ff5a46' }); // (its light is red)
  cyl(2, 0.15, y0 + 18.9, 1.7, IRON, 8);
  // the breakwater's rocks, running off to the north
  for (let i = 0; i < 27; i++) {
    const z = LZ - 15 - i * 11, k = (i * 37) % 11, w = 6 + (k % 4);
    B.obox(LX - 0.0011 * (LZ - z) ** 1.9 * 0.5, WATER_Y + 0.3, z, w, 3.4 + k * 0.12, 11.6, ((k - 5) * 0.03), i % 3 ? ROCK : STONE, { cast: false });
  }
}
