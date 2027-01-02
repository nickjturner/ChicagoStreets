// water-plant.js — the water purification plant on the peninsula north of Navy Pier. Drawn simply, after aerials and photos
// from the Ferris wheel: two wide single-storey filter halls (red brick panels between pale piers under a deep white edge),
// the dark glass office block standing between them with a small penthouse, the plant's chimney, and the security entrance at
// the end of Streeter Drive. OpenStreetMap has no heights here, so the bake had guessed them from the floor areas (68 m
// and 71 m for the halls); the ones below are measured off the photos against the halls' known width.
// The fences, gates, guard house and entrance canopy stand where OpenStreetMap maps them. The gate arms snap off when a
// car drives into them (poles.js), so nobody is locked in or out.
import * as THREE from 'three';
import { place } from './builder.js';
import { WINTER } from './calendar.js';
import { SLAB_H as S } from './mapData.js';

const HALL_H = 6.8, OFFICE_H = 13, POWER_H = 11, CHIMNEY_H = 30, LEVEL = 1; // (m; LEVEL: the ground the plant stands on)
const BRICK = '#96523f', PIER = '#d9d4c8', EDGE = '#e8e6df', BASE = '#b9b4a8', GLASS = '#34434f', FIN = '#8d979e', DARK = '#3b444b', IRON = '#23282c';
const ROOF = WINTER ? '#e9ebf2' : '#d3d4d2', ROOF_DARK = '#8b8d90', SEDUM = WINTER ? '#e9ebf2' : '#8d9160';
const HALL_W = 1275043289, HALL_E = 1275043288, OFFICE = 1275043286, POWER = 1275043287, OUTLET = 17503351, LINK = 1275043291, PUMPS = [211064213, 211064215], KIOSK = 211064214;
const FORECOURT = 211064216; // (mapped as a building: the deck the forecourt stands on, its top level with the drive)

// --- the buildings ----------------------------------------------------------------------------------------------------
/** Each side of a ring, left to right, with its outward normal: f(at(t, y), length, normal). */
export function sides(ring, f) {
  let area = 0;
  ring.forEach(([x, z], i) => { const [u, v] = ring[(i + 1) % ring.length]; area += x * v - u * z; });
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az), s = Math.sign(area);
    if (L < 0.3) return;
    f((t, y) => [ax + ((bx - ax) * t) / L, y, az + ((bz - az) * t) / L], L, [(s * (bz - az)) / L, 0, (-s * (bx - ax)) / L]);
  });
}
export const wall = (B, at, n, t0, t1, y0, y1, color, opts) => B.face(at(t0, y0), at(t1, y0), at(t1, y1), at(t0, y1), n, color, { cast: true, ...opts });

/** Brick panels between pale piers, all in one plane: a concrete foot, a deep white edge, a flat roof. */
function brick(B, ring, H, bay = 7.2) {
  const foot = 0.9, top = H - 1.2, w = 0.35;
  sides(ring, (at, L, n) => {
    wall(B, at, n, 0, L, 0, foot, BASE);
    const k = Math.max(1, Math.round(L / bay)), d = L / k;
    if (L < 3) { wall(B, at, n, 0, L, foot, top, PIER); return; }
    for (let i = 0; i < k; i++) wall(B, at, n, i * d + w, (i + 1) * d - w, foot, top, BRICK);
    for (let i = 0; i <= k; i++) wall(B, at, n, Math.max(0, i * d - w), Math.min(L, i * d + w), foot, top, PIER);
  });
  B.extrude({ outer: ring, holes: [] }, top, H, ROOF, EDGE);
  return H;
}
/** Dark glass between upright fins, a belt at each floor; some of the windows are lit after dark. */
function glass(B, ring, y0, H, floors, roof, bay = 4) {
  const top = H - 0.9, h = (top - y0) / floors, w = 0.22, belt = 0.6;
  let c = 0;
  sides(ring, (at, L, n) => {
    const k = Math.max(1, Math.round(L / bay)), d = L / k;
    for (let f = 0; f < floors; f++) {
      const a = y0 + f * h;
      wall(B, at, n, 0, L, a, a + belt, DARK);
      for (let i = 0; i < k; i++) wall(B, at, n, i * d + w, (i + 1) * d - w, a + belt, a + h, GLASS, (c++ * 7) % 11 < 4 ? { lit: '#ffd9a0' } : {});
      for (let i = 0; i <= k; i++) wall(B, at, n, Math.max(0, i * d - w), Math.min(L, i * d + w), a + belt, a + h, FIN);
    }
  });
  B.extrude({ outer: ring, holes: [] }, top, H, roof, DARK);
  return H;
}
const box = (x0, x1, z0, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

const hall = (B, b, { ring }) => {
  brick(B, ring, HALL_H);
  // the west hall's roof still has its eight dark fields
  if (b.id === HALL_W && !WINTER) for (const [x0, x1] of [[1430, 1475], [1484, 1527], [1537, 1580], [1590, 1631]]) for (const [z0, z1] of [[-1053, -1000], [-993, -939]]) B.quad(x0, z0, x1, z1, HALL_H + 0.06, ROOF_DARK);
  return { top: HALL_H, solid: HALL_H - 1 };
};
const office = (B, b, { ring, world }) => {
  glass(B, ring, 0, OFFICE_H, 2, SEDUM);
  glass(B, box(1657, 1683, -988, -937), OFFICE_H, OFFICE_H + 3.8, 1, SEDUM);
  // the canopy over the walk to its front door
  B.box(1662.4, 4, -929, 1672.8, 4.5, -894.5, WINTER ? SEDUM : '#9a9c8c', { bottom: true });
  for (const z of [-897, -911.5, -926]) for (const x of [1663.4, 1671.8]) { B.box(x - 0.17, 0, z - 0.17, x + 0.17, 4, z + 0.17, PIER); world.addCircle(x, z, 0.3); }
  return { top: OFFICE_H, solid: OFFICE_H - 1, boxes: [{ ring: box(1657, 1683, -988, -937), top: OFFICE_H + 3.8 }] };
};
const power = (B, b, { ring, world }) => {
  glass(B, ring, 0, POWER_H, 2, ROOF);
  B.geometry(new THREE.CylinderGeometry(1.5, 1.9, CHIMNEY_H, 12, 1, true), place(1682.9, CHIMNEY_H / 2, -1080.2), EDGE);
  B.geometry(new THREE.CylinderGeometry(1.52, 1.52, 1.6, 12), place(1682.9, CHIMNEY_H + 0.8, -1080.2), DARK);
  world.addCircle(1682.9, -1080.2, 2);
  return { top: POWER_H, solid: POWER_H - 1 };
};
const low = (H, paint = brick) => (B, b, { ring }) => { paint(B, ring, H); return { top: H }; };
const plain = (B, ring, H) => B.extrude({ outer: ring, holes: [] }, 0, H, ROOF, BASE);

const entry = (id, H, color, build) => [id, { id, H, wall: color, fam: 'stone', noShops: true, build }];
export const WATER_PLANT = [
  entry(HALL_W, HALL_H, BRICK, hall), entry(HALL_E, HALL_H, BRICK, hall), entry(OFFICE, OFFICE_H, GLASS, office), entry(POWER, POWER_H, GLASS, power),
  entry(OUTLET, 5, BASE, low(5, plain)), entry(LINK, 4, BASE, low(4, plain)), entry(KIOSK, 3, BASE, low(3, plain)), ...PUMPS.map((id) => entry(id, 4.5, BRICK, low(4.5))),
];

// --- the ground -------------------------------------------------------------------------------------------------------
// the way in from the gates to the plant's drive, which the bake left out (closed to traffic): its two edges, from the drive
const ROAD_N = [[1287, -826.6], [1277, -821.5], [1266, -814.5], [1256, -806.5], [1249, -799.8], [1245.6, -794.8]], ROAD_S = [[1256, -786], [1268, -795.5], [1278, -804], [1287, -811.5], [1296, -817.5], [1303, -820.6]];
const DRIVE = [[1295.5, -827.9], [1311.4, -821.8]]; // (the corners of the drive's stub in the paving's outline)

export function prepWaterPlant(map) {
  if (!map.buildings.some((b) => b.id === HALL_W)) return; // (not this map)
  map.buildings = map.buildings.filter((b) => b.id !== FORECOURT);
  if (map.colliders?.buildings) map.colliders.buildings = map.colliders.buildings.filter((r) => !r.every(([x, z]) => x > 1629 && x < 1709 && z > -883 && z < -834));
  map.flats = [...(map.flats ?? []), { name: 'Water plant', outer: [[1366, -824], [1992, -828], [1992, -1186], [1414, -1186], [1414, -1020], [1366, -1020]], y: LEVEL, blend: 24, soft: [{ pts: [[1366, -824], [1366, -1020]], half: 0 }] }];
  const near = (r, [x, z]) => r.findIndex((p) => Math.hypot(p[0] - x, p[1] - z) < 0.4);
  for (const b of map.blocks) {
    const i = near(b.outer, DRIVE[0]), j = near(b.outer, DRIVE[1]);
    if (i < 0 || j < i) continue;
    b.outer.splice(i + 1, j - i - 1, ...ROAD_N, ...ROAD_S);
    b.holes = b.holes.filter((h) => !h.every(([x, z]) => x > 1248 && x < 1265 && z > -806 && z < -787)); // (a stray bit of lane inside it)
  }
}

// --- the fence and the entrance ---------------------------------------------------------------------------------------
const FENCES = [
  // along the drive's north side, from the guard house to the halls: it keeps the plant apart from the park
  [[1235.8, -790.7], [1231.9, -794.4], [1237.8, -800.7], [1245.4, -808.9], [1253.1, -814.9], [1267.3, -825.3], [1287.5, -835.3], [1300.8, -840.2], [1314.7, -843.3], [1331, -845.8], [1361.2, -846.4], [1410, -847], [1407.8, -972]],
  [[1406.7, -1016.2], [1404, -1142], [1421.5, -1142.3], [1421, -1170.6]], // on from the outlet building to the lake
  // along its south side to the water
  [[1255.8, -777.5], [1258.6, -775.7], [1272.2, -789.1], [1281.6, -798.4], [1292.5, -807], [1304.1, -814.1], [1314.4, -818.3], [1324.7, -821.2], [1336.1, -823], [1361.2, -823.5]],
  // the park's own, either side of its gate
  [[1246, -969.5], [1215.1, -904.6], [1182.8, -836.7], [1172.8, -818.5], [1160.1, -790.9], [1163.6, -788.9]],
  [[1168.6, -786.2], [1170.7, -785.1], [1177.4, -779.4], [1186.1, -774.4], [1198.1, -771.8], [1205.9, -772.7], [1213.3, -774.7], [1219.8, -778.6], [1223.9, -783.5], [1231.9, -794.4]],
  [[1170.7, -785.1], [1198.3, -842.7], [1245.7, -843.9], [1290.9, -845.3], [1293.5, -837.7]],
];
const GATES = [[[1255.8, -777.5], [1247.9, -783.3]], [[1235.8, -790.7], [1242.9, -785.1]]]; // in, out: the fence's end, the guard house's corner
const GUARD = [[1245, -787.8], [1249, -784.6], [1245.7, -780.4], [1241.7, -783.6]], CANOPY = [[1239.2, -795.1], [1258.2, -780.6], [1251.9, -772.4], [1232.9, -786.9]];
const FENCE_H = 2.4;

/** One straight length of bars, both faces; posts stand at its ends. */
function bars(B, [ax, az], [bx, bz], h = FENCE_H, y = S) {
  const L = Math.hypot(bx - ax, bz - az), n = [(bz - az) / L, 0, -(bx - ax) / L], r = (v) => ((v - 0.18) * 1.7) / (h - 0.4); // (a rail low down, one near the top)
  B.grateQuad([[ax, y, az], [bx, y, bz], [bx, y + h, bz], [ax, y + h, az]], [[r(0), 0], [r(0), L * 1.9], [r(h), L * 1.9], [r(h), 0]], n, IRON, true, 'fence');
}
const post = (B, x, z, h = FENCE_H + 0.15, w = 0.07, color = IRON) => B.box(x - w, S, z - w, x + w, S + h, z + w, color, { cast: false });
const strip = ([ax, az], [bx, bz], w) => { const L = Math.hypot(bx - ax, bz - az), x = (-(bz - az) / L) * w, z = ((bx - ax) / L) * w; return [[ax + x, az + z], [bx + x, bz + z], [bx - x, bz - z], [ax - x, az - z]]; };

export function buildWaterPlant({ map, B, world, poles, overheads }) {
  if (!map.buildings.some((b) => b.id === HALL_W)) return;
  for (const line of FENCES) line.forEach((p, i) => {
    post(B, ...p);
    const q = line[i + 1];
    if (!q) return;
    world.addPolygon(strip(p, q, 0.12));
    const k = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 9), at = (t) => [p[0] + ((q[0] - p[0]) * t) / k, p[1] + ((q[1] - p[1]) * t) / k];
    for (let j = 0; j < k; j++) { bars(B, at(j), at(j + 1)); if (j) post(B, ...at(j)); }
  });
  // the guard house between the two lanes: a low wall, glass all round, a flat roof
  const g = { outer: GUARD, holes: [] };
  B.extrude(g, S, S + 1, EDGE, BRICK);
  sides(GUARD, (at, L, n) => {
    wall(B, at, n, 0.15, L - 0.15, S + 1, S + 2.5, GLASS, { lit: '#ffe2ae' });
    for (const t of [0, L - 0.15]) wall(B, at, n, t, t + 0.15, S + 1, S + 2.5, PIER);
  });
  B.extrude(g, S + 2.5, S + 2.9, EDGE, EDGE);
  world.addPolygon(GUARD);
  // the canopy over both lanes
  B.extrude({ outer: CANOPY, holes: [] }, S + 4.8, S + 5.5, ROOF, EDGE);
  B.face(...CANOPY.map(([x, z]) => [x, S + 4.8, z]), [0, -1, 0], BASE); // (its underside)
  const C = (u, v) => [0, 1].map((k) => CANOPY[0][k] + (CANOPY[1][k] - CANOPY[0][k]) * u + (CANOPY[3][k] - CANOPY[0][k]) * v);
  for (const u of [0.04, 0.96]) for (const v of [0.1, 0.9]) { const [x, z] = C(u, v); post(B, x, z, 4.8, 0.16, PIER); world.addCircle(x, z, 0.3); }
  for (const u of [0.22, 0.78]) { const [x, z] = C(u, 0.5); B.obox(x, S + 4.76, z, 3, 0.08, 0.3, Math.atan2(14.5, 19), '#fff6dc', { lit: '#fff1cf', cast: false, bottom: true }); }
  const xs = CANOPY.map((p) => p[0]), zs = CANOPY.map((p) => p[1]);
  overheads.push({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: 4.8, maxY: 5.5, minZ: Math.min(...zs), maxZ: Math.max(...zs) });
  for (const [a, b] of GATES) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, at = (t) => [a[0] + ux * t, a[1] + uz * t], rot = Math.atan2(-uz, ux);
    // the arm, red and white, pivoting on a yellow box beside the guard house
    const [bx, bz] = at(L - 0.5); B.obox(bx, S + 0.55, bz, 0.5, 1.1, 0.5, rot, '#e5b62c'); world.addCircle(bx, bz, 0.35);
    const t0 = 0.5, t1 = L - 0.75, m = at((t0 + t1) / 2), id = poles.add(m[0], m[1], 'arm', 2), n = 8;
    B.pid = id;
    for (let k = 0; k < n; k++) { const [x, z] = at(t0 + ((t1 - t0) * (k + 0.5)) / n); B.obox(x, S + 1, z, (t1 - t0) / n, 0.16, 0.1, rot, k % 2 ? '#f4f2ec' : '#d23b2e', { bottom: true }); }
    B.pid = -1;
    poles.list[id].col = world.addPolygon(strip(at(t0), at(t1), 0.1), { pole: id, snap: true });
  }
  // the park's gate stands open, folded back against the fence, behind three painted blocks
  for (const [p, q] of [[[1163.6, -788.9], [1165.3, -793.2]], [[1168.6, -786.2], [1170.6, -790.4]]]) { bars(B, p, q); post(B, ...q); world.addPolygon(strip(p, q, 0.1)); }
  for (const [x, z] of [[1158, -789.4], [1160.3, -788], [1171.5, -781.6]]) { B.geometry(new THREE.CylinderGeometry(0.26, 0.48, 0.8, 4), place(x, S + 0.4, z, 1, 1, 1, 0.5), '#e5b62c'); world.addCircle(x, z, 0.45); }
}
