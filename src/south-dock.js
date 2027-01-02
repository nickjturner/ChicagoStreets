// south-dock.js — Navy Pier's South Dock, from the architects' site plan, their photos and a USGS aerial: one level, paved
// promenade for people on foot, from the building fronts to the water and right round the end of the pier. A grove stands
// before the Headhouse, slanted beds face the Wave Wall's stair, and planters of trees share the water's edge with the lake
// pavilions (navy-pier-east.js) and small timber kiosks. The restaurants are inside the buildings; a few set tables out in
// front. OpenStreetMap has a lane here (Dock St and a loop at the end): it is left out of the street network (walk-ways.js).
import { C, S, GEO, place } from './navy-pier-kit.js';
import { treeAt, treeRng } from './trees.js';
import { WAVE, BED_GREEN, waveFoot } from './wave-wall.js';
import { WINTER } from './calendar.js';

export const PROM_Y = S + 0.06; // the paving, just over the pier's slab
const SHORE_S = [[1360, -585.2], [1384.8, -585.5], [1429.1, -586.5], [1444.8, -586.8], [1463.4, -587.2], [1501, -588.0], [1513.1, -588.2], [1606.5, -590.2], [1812.9, -594.6], [1895.5, -596.4], [1977.6, -598.1], [2090.8, -599.8], [2104.1, -599.9]];
// the round lookout at the south-east corner, then the walk round the end of the pier
const LOOKOUT = [[2104.4, -597.4], [2107, -595.4], [2111.5, -592.9], [2117, -592.0], [2123, -592.9], [2127.6, -596.0], [2130.4, -597.6], [2130.4, -630.9]];
const TIP = [[2145, -630.9], [2200, -631.2], [2240, -632.5], [2280, -634.1], [2295.6, -635.7], [2298.2, -652], [2298.2, -702], [2296.5, -723.8], [2200, -722.4], [2129, -719.7]];

/** z of a west→east polyline at x. */
export function zAt(pts, x) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [x0, z0] = pts[i - 1], [x1, z1] = pts[i]; return z0 + ((z1 - z0) * (x - x0)) / (x1 - x0); }
  return pts[pts.length - 1][1];
}
export const sampleX = (x0, x1, step, f) => { const out = []; for (let x = x0; x < x1; x += step) out.push(f(x)); out.push(f(x1)); return out; };
export const shoreAt = (x) => zAt(SHORE_S, x), edgeAt = (x) => shoreAt(x) + 1.75; // the sea wall, and the promenade's edge over it
const blend = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The middle of the clear way along the promenade: south of the grove, along the foot of the stair, then between the trees. */
export const walkMid = (x) => { const w = blend(x, 1500, 1532), e = blend(x, 1588, 1622); return (-597 * (1 - w) - 607.4 * w) * (1 - e) + (shoreAt(x) - 8.6) * e; };
/** The rail along the water, west → east → round the end. */
export const waterRail = () => [...sampleX(1386, 2100, 6, (x) => [x, edgeAt(x) - 0.28]), ...LOOKOUT.map(([x, z]) => [x - (x > 2129 ? 0.3 : 0), z - 0.3]), ...TIP.map(([x, z]) => [x - (x > 2290 ? 0.4 : 0), z + (z > -700 ? -0.4 : 0.4)])];

const STRIP = 2.6; // the plain concrete strip along the water (m)
const field = (in_ = STRIP) => [
  [1351.8, -585.4], ...sampleX(1385, 2100, 12, (x) => [x, edgeAt(x) - in_]), [2104.1, edgeAt(2100) - in_], ...LOOKOUT, ...TIP,
  [2118.6, -722], [2118.6, -712], [2112.5, -709], [2112.5, -640.2], [2100.6, -640.2], [2088.4, -630], [1743, -630], [1743, -611.2], [1673, -611.2], [1662, -618], [1620.7, -631.5],
  ...waveFoot(), [1498.5, -628.2], [1446.5, -628.2], [1446.5, -616.5], [1351.8, -616.5],
];

/** The whole promenade's outline (map.promenade: the minimap, the street name, no kerb lines). */
export const promenadeRing = () => field(0);

const leafy = (seed) => { const r = treeRng(seed); let n = 0; return () => (++n === 3 ? 0.99 : r()); }; // (the third draw picks a pine: never here)
const PLANTERS = [[1634, 1650], [1662, 1678], [1690, 1712], [1724, 1746], [1758, 1780], [1790, 1806], [1836, 1858], [1868, 1888], [1918, 1938], [1948, 1968], [2000, 2019], [2031, 2052], [2062, 2078]];
const KIOSKS = [1656, 1718, 1785, 2025, 2086];
// tables in front of the ground-floor restaurants: [x0, x1, z0, z1, umbrella]
const PATIOS = [
  [1376, 1396, -614.6, -611.9, C.navy], [1421, 1441, -614.6, -611.9, C.navy], // the Headhouse
  [1503, 1521, -611.0, -608.3, C.teal], [1595, 1612, -611.0, -608.3, C.teal], // the shops under the Wave Wall
  [1764, 1796, -627.0, -618.5, C.red], // the court west of the hotel
  [1832, 1852, -612.4, -609.7, C.navy], [1915, 1935, -614.2, -611.5, C.teal], [2000, 2020, -615.8, -613.1, C.red], // the hotel's ground floor
];
/** Where people gather on the promenade: [x, z] by the patios and the pavilions. */
export const DOCK_SPOTS = PATIOS.map(([x0, x1, , z1]) => [(x0 + x1) / 2, z1 + 1.3]);

export function buildSouthDock({ B, world, surface }, { lamp, bench, railing }) {
  const y = PROM_Y, flat = { cast: false }, wood = '#a67c54', woodD = '#7c5a3d';
  const sheet = (outer, col) => { B.extrude({ outer, holes: [] }, 0, y, col, '#a89f8e', { cast: false, surface: 'paving' }, flat); surface.addPolygon({ outer, holes: [] }, y); };
  sheet(field(), '#cfc7b8');
  sheet([...sampleX(1385, 2100, 12, (x) => [x, edgeAt(x)]), [2104.1, edgeAt(2100)], [2104.1, edgeAt(2100) - STRIP], ...sampleX(1385, 2100, 12, (x) => [x, edgeAt(x) - STRIP]).reverse()], '#e0d9cc');
  railing(B, waterRail(), y, 1.08, '#8b949c', 6, '#b5744a'); // (steel posts, a timber top rail)
  // --- trees: seeded by their place along the dock
  let seed = 500;
  const tree = (x, z, up = 0, scale = 1.25) => { treeAt(B, x, z, y + up, leafy(seed++), { scale }); world.addCircle(x, z, 0.35); };
  for (const z of [-609.3, -603.6]) for (let x = 1378; x < 1496; x += 8) if (x < 1398 || x > 1419) tree(x, z); // the grove (open at the Headhouse door)
  for (let x = 1390; x < 1496; x += 8) if (x < 1425 || x > 1449) tree(x, edgeAt(x) - 4.6);
  for (let x = 1690; x < 2078; x += 12) tree(x, shoreAt(x) - 13.4); // the inner row, along the theatre and the hotel
  for (let x = 2142; x < 2240; x += 11) tree(x, -633.4); // on to the end of the pier, on the water side
  // --- planted beds in stone kerbs
  const bed = (ring, h = 0.5) => {
    const cx = ring.reduce((a, p) => a + p[0], 0) / ring.length, cz = ring.reduce((a, p) => a + p[1], 0) / ring.length;
    B.extrude({ outer: ring, holes: [] }, 0, y + h, C.stone, C.stone);
    B.extrude({ outer: ring.map(([x, z]) => [x + Math.sign(cx - x) * 0.3, z + Math.sign(cz - z) * 0.3]), holes: [] }, y + h, y + h + 0.1, BED_GREEN, BED_GREEN, { cast: false, surface: 'lawn' });
    world.addPolygon(ring);
  };
  for (const [x0, x1] of PLANTERS) {
    const za = edgeAt(x0) - 3.4, zb = edgeAt(x1) - 3.4, n = Math.round((x1 - x0) / 7.5);
    bed([[x0, za - 2.6], [x1, zb - 2.6], [x1, zb], [x0, za]]);
    for (let i = 0; i < n; i++) { const x = x0 + ((i + 0.5) * (x1 - x0)) / n; tree(x, edgeAt(x) - 4.7, 0.5); }
  }
  const xc = (WAVE.x0 + WAVE.x1) / 2;
  for (const m of [-1, 1]) for (const [a, b] of [[12.5, 16], [24, 28.5]]) { // the slanted beds facing the stair
    const p = (d, z) => [xc + m * d, z];
    bed([p(a - 2.1, -603.4), p(a + 2.1, -603.4), p(b + 2.1, -595), p(b - 2.1, -595)]);
    for (const t of [0.25, 0.78]) tree(xc + m * (a + (b - a) * t), -603.4 + 8.4 * t, 0.5);
  }
  for (let k = 0; k < 3; k++) B.box(xc - 2.9, y, -603.4 + k * 1.8, xc + 2.9, y + 0.42 * (k + 1), -601.6 + k * 1.8, k % 2 ? '#b48a60' : wood); // three broad timber steps between them, to sit on
  world.addBox(xc - 2.9, -603.4, xc + 2.9, -598);
  // --- small timber kiosks with a lit hatch each side
  for (const x of KIOSKS) {
    const z = edgeAt(x) - 4.6;
    B.box(x - 2, y, z - 1.3, x + 2, y + 1.0, z + 1.3, wood); B.box(x - 2, y + 2.3, z - 1.3, x + 2, y + 3.1, z + 1.3, woodD);
    B.box(x - 1.85, y + 1.0, z - 1.15, x + 1.85, y + 2.3, z + 1.15, '#4a5a66', { cast: false, lit: '#ffd38c' });
    world.addBox(x - 2, z - 1.3, x + 2, z + 1.3, 'tall');
  }
  // --- tables out in front of the restaurants, behind low planters (the umbrellas are put away for the winter)
  for (const [x0, x1, z0, z1, col] of PATIOS) {
    const xm = (x0 + x1) / 2;
    for (const [a, b] of [[x0, xm - 1.2], [xm + 1.2, x1]]) { B.box(a, y, z1, b, y + 0.6, z1 + 0.4, C.stone, flat); B.box(a + 0.08, y + 0.6, z1 + 0.06, b - 0.08, y + 0.85, z1 + 0.34, '#5f8a4a', flat); world.addBox(a, z1, b, z1 + 0.4); }
    for (let z = z0 + 1.2; z < z1 - 0.8; z += 3) for (let x = x0 + 1.6; x < x1 - 1; x += 3.4) {
      B.box(x - 0.45, y + 0.7, z - 0.45, x + 0.45, y + 0.76, z + 0.45, '#e9e2d2', flat);
      for (const s of [-1, 1]) B.box(x + s * 0.85 - 0.22, y, z - 0.22, x + s * 0.85 + 0.22, y + 0.46, z + 0.22, '#4a5560', flat);
      B.box(x - 0.04, y, z - 0.04, x + 0.04, y + (WINTER ? 0.7 : 2.3), z + 0.04, '#4a5560', flat);
      if (!WINTER) B.geometry(GEO.cone6, place(x, y + 2.45, z, 1.45, 0.55, 1.45), col);
      world.addCircle(x, z, 0.9);
    }
  }
  // --- lamps and benches along the water, and posts across the two ways in (a gap in the middle)
  for (const x of [1400, 1460, 1525, 1592, 1682, 1752, 1830, 1912, 1994, 2056]) { const z = edgeAt(x) - 1.0; lamp(B, x, z, y, 5.2); world.addCircle(x, z, 0.2); }
  for (const x of [1412, 1475, 1510, 1612, 1701, 1769, 1847, 1928, 2010, 2042]) { const z = edgeAt(x) - 1.2; bench(B, x, z, 0, y); world.addCircle(x, z, 0.6); }
  for (const z of [-612.5, -610, -607.5, -605, -591, -588.5]) { B.box(1354.4, y, z - 0.12, 1354.64, y + 0.95, z + 0.12, '#8b949c'); world.addCircle(1354.5, z, 0.2); }
}
