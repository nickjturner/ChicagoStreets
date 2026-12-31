// mapData.js — loads the baked OpenStreetMap snapshot (data/chicago-loop.json, produced by
// `npm run fetch-map`) and derives what the game needs: road adjacency, junction clearances,
// region lookup and the 'L' Loop rectangle from the real Lake / Wabash / Van Buren / Wells axes.
//
// JSON schema (metres, +x east, +z south, origin = bbox centre):
//   land/blocks/plazas/railings: [{outer:[[x,z]…], holes:[[[x,z]…]…]}]   water: [… + kind:'river'|'lake']
//   parks: lawns [… + name?]   parkAreas: named park outlines   paths: [{pts, w}] (footpaths in parks)
//   buildings: [{id, o, h?, H, m?, est?, c?:'#hex', mat?, roof?:{shape,h}, parts?:[{o, h?, H, m?, roof?, c?}]}]
//   colliders: {buildings:[ring…], water:[ring…]}  — cleaned, merged, deduplicated outer rings
//   nodes: [{x,z,sig?,edge?,deg,osm?,h?}]   edges: [{a,b,pts,name,cls,w,lanes,one?,br?,ai?,ut?,way,layer?,lvl?,prof?}]
//   lower: [{way,name,cls,layer,lvl:-1,w,pts}]  (hidden level −1: Lower Wacker / tunnels)
//   bridges: [{edge,pts,w,name}]   barricades: [{x,z,ax,az,len,kind}]   trees: [[x,z]…]
//   landmarks: {willis:{x,z,size,rot}, marina:[{x,z,r}…], bean, picasso, flamingo}
//   streets: {Name:{axis:'ns',x}|{axis:'ew',z}}   river: {main:[[x,z]…], branch:[[x,z]…]}
//   elevated: {corners:[NW,NE,SE,SW], radius, trackOffset, legs:{wells?, lake?}}  ('L' fitted to the real streets)
//   elevation?: {x0, z0, step, cols, rows, cm:[…], datum, source}  (smoothed ground relief, cm)

export const SLAB_H = 0.25; // raised curb / sidewalk height
export const WATER_Y = -5; // deep channel: tour boats clear the bascule decks
/** Rendered height = real OSM height × this (1 = true Chicago skyline). */
export const HEIGHT_SCALE = 1;
export const FRINGE = 110; // the model carries on about a block past the map edge (freight.js), then the frame
/** How much the 'L' climbs where a leg leaves the map, to clear the freight trains up on the embankment. */
export const L_LIFT = 4.9;
const MINOR = new Set(['service']);
import { filletPolyline } from './path.js';
import { inRing } from './ring.js';

// CTA route colours (official palette)
export const CTA = {
  red: '#c60c30', blue: '#00a1de', brown: '#62361b', green: '#009b3a', orange: '#f9461c', pink: '#e27ea6', purple: '#522398', yellow: '#f9e300',
};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Load and prepare the baked map. The shipped file is gzip-compressed (see vite.config.js). When the
 *  server sends it as raw gzip the browser unpacks it with DecompressionStream; when the server marks
 *  it Content-Encoding: gzip (static hosts do) the browser has already unpacked it, so read JSON
 *  directly. A plain .json URL still works for tests and scripts. */
export async function loadChicagoMap(url = './chicago-loop.json.gz') {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status}). Run "npm run fetch-map" first.`);
  if (url.endsWith('.gz') && !res.headers.get('content-encoding')) {
    if (typeof DecompressionStream !== 'function') throw new Error('This browser cannot unpack the game map (DecompressionStream is not supported).');
    return prepareMap(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json());
  }
  return prepareMap(await res.json());
}

const polyLength = (pts) => {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
};

export { inRing }; // (ring.js: indexed for big rings, same answers)
export const inPoly = (x, z, p) => inRing(x, z, p.outer) && !p.holes.some((h) => inRing(x, z, h));
/** Distance from (x, z) to the segment a → b ([x, z] each). */
function distToSeg(x, z, [ax, az], [bx, bz]) {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

export function prepareMap(d) {
  const nodes = d.nodes.map((n, i) => ({ id: i, x: n.x, z: n.z, signal: !!n.sig, boundary: !!n.edge, degree: n.deg, clear: 0, major: 0, osm: n.osm, h: n.h ?? 0 }));
  const edges = d.edges.map((e, i) => ({
    id: i, a: e.a, b: e.b, pts: e.pts, name: e.name, cls: e.cls, w: e.w, lanes: e.lanes,
    one: e.one ?? 0, bridge: !!e.br, ai: !!e.ai, minor: MINOR.has(e.cls), len: polyLength(e.pts), uturn: !!e.ut, // (ut: a median crossover)
    way: e.way, layer: e.layer ?? 0, lvl: e.lvl ?? 0, prof: e.prof ?? null, // OSM way + vertical level + deck profile (cm)
  }));
  const adjacency = nodes.map(() => []);
  for (const e of edges) {
    adjacency[e.a].push({ edge: e, other: e.b, atStart: true });
    adjacency[e.b].push({ edge: e, other: e.a, atStart: false });
  }
  // A "junction" is where 3+ real streets meet (alleys/driveways don't interrupt lane paint, and nor does a
  // U-turn opening through a median: no clearance there, so no zebras or stop bars across the through lanes).
  for (const n of nodes) {
    const major = adjacency[n.id].filter((x) => !x.edge.minor);
    n.major = major.length;
    if ((major.length >= 3 || (n.signal && major.length >= 2)) && !major.some((x) => x.edge.uturn)) n.clear = Math.max(...major.map((x) => x.edge.w)) / 2 + 1.5;
  }

  const elevated = prepareElevated(d);
  const main = d.river.main, branch = d.river.branch;
  const interp = (line, key, val, other) => {
    if (line.length < 2) return null;
    const a = line[0][key] <= line[line.length - 1][key] ? line : line.slice().reverse();
    if (val <= a[0][key]) return a[0][other];
    for (let i = 1; i < a.length; i++) {
      if (val <= a[i][key]) {
        const t = (val - a[i - 1][key]) / (a[i][key] - a[i - 1][key] || 1);
        return a[i - 1][other] + (a[i][other] - a[i - 1][other]) * t;
      }
    }
    return a[a.length - 1][other];
  };
  const boxed = (polys) =>
    polys.map((p) => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of p.outer) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      return { p, x0, x1, z0, z1 };
    });
  const areaOf = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); };
  // the most specific park wins (the Museum Campus over the Grant Park outline that takes it in)
  const waterBoxes = boxed(d.water), parkBoxes = boxed((d.parkAreas ?? []).slice().sort((p, q) => areaOf(p.outer) - areaOf(q.outer)));
  const hit = (boxes, x, z) => boxes.find((b) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && inPoly(x, z, b.p))?.p;
  const michiganX = d.streets.Michigan?.x ?? Infinity;
  const chicagoZ = d.streets.Chicago?.z ?? -Infinity, oakZ = d.streets.Oak?.z ?? -Infinity, lasalleX = d.streets.LaSalle?.x ?? -Infinity;
  const congressZ = d.streets['Ida B. Wells']?.z ?? d.streets.Congress?.z ?? Infinity;
  // the beaches: on the sand, or driving along their wall
  const beachBoxes = boxed((d.beaches ?? []).map((b) => ({ outer: [...b.shore, ...b.back.slice().reverse()], holes: [], name: b.name, back: b.back })));
  const nearBeach = (x, z) => beachBoxes.find((b) => x >= b.x0 - 12 && x <= b.x1 + 12 && z >= b.z0 - 12 && z <= b.z1 + 12 &&
    (inPoly(x, z, b.p) || b.p.back.some((q, i) => i && distToSeg(x, z, b.p.back[i - 1], q) < 12)))?.p;
  /** Neighbourhood / park / water name for the HUD. */
  const regionAt = (x, z) => {
    const beach = nearBeach(x, z);
    if (beach) return beach.name.toUpperCase();
    const w = hit(waterBoxes, x, z);
    if (w) return w.kind === 'lake' ? 'LAKE MICHIGAN' : 'CHICAGO RIVER';
    const park = hit(parkBoxes, x, z);
    if (park) return park.name.toUpperCase();
    const north = main.length > 1 && z < interp(main, 0, x, 1);
    const west = branch.length > 1 && x < interp(branch, 1, z, 0);
    if (west) return north ? 'RIVER WEST' : 'WEST LOOP';
    if (north && z < chicagoZ) {
      // north of Chicago Ave: the Gold Coast (Streeterville runs up to Oak St east of Michigan)
      if (x > michiganX && z > oakZ) return 'STREETERVILLE';
      return x < lasalleX ? 'NEAR NORTH SIDE' : 'GOLD COAST';
    }
    if (north) return x > michiganX ? 'STREETERVILLE' : 'RIVER NORTH';
    if (z > congressZ + 10) return west ? 'WEST LOOP' : 'SOUTH LOOP'; // south of Ida B. Wells Dr (Congress)
    return 'THE LOOP';
  };

  // CPD sawhorses that the bake leaves standing across a street's lanes stop cars dead. Drop them on the
  // stretches that have to run clear: no sawhorses, no collision polygon, no minimap dot.
  let barricades = d.barricades ?? [], ramps = d.ramps;
  const dropBarricades = (hit) => {
    const kept = [], remap = new Map();
    for (let i = 0; i < barricades.length; i++) {
      if (hit(barricades[i])) continue;
      remap.set(i, kept.length);
      kept.push(barricades[i]);
    }
    if (kept.length === barricades.length) return;
    barricades = kept;
    ramps = d.ramps?.map((r) => (r.barricade != null && remap.has(r.barricade) ? { ...r, barricade: remap.get(r.barricade) } : r));
  };
  const distTo = ([ax, az, bx, bz], x, z) => {
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t);
  };
  /** A barricade test for the stretch of edges whose name matches `re`, between z0 and z1. */
  const onStreet = (re, z0, z1, near = 12) => {
    const segs = [];
    for (const e of edges) if (re.test(e.name ?? '')) for (let i = 1; i < e.pts.length; i++) segs.push([...e.pts[i - 1], ...e.pts[i]]);
    return (b) => b.z > z0 && b.z < z1 && segs.some((s) => distTo(s, b.x, b.z) < near);
  };
  // Clark St runs clear from Polk St through to Roosevelt Rd. The bake leaves CPD sawhorses standing in
  // its roadway just north of Roosevelt (where Clark dips under the Rock Island tracks), closing the street.
  const zPolk = d.streets?.Polk?.z, zRoo = d.streets?.Roosevelt?.z;
  if (zPolk != null && zRoo != null) dropBarricades(onStreet(/\bClark\b/i, zPolk - 10, zRoo + 10));
  // Upper Columbus Dr runs clear from Randolph north to the bridge. The bake leaves sawhorses across its
  // lanes where Lower Columbus surfaces at Randolph (south) and at the Upper Wacker junction by the bridge
  // (north), and on the Lower Wacker ramp mouth beside the bridge at Columbus & Wacker: that one is 15 m
  // off the Columbus centreline, hence the wider reach.
  const zRandolph = d.streets?.Randolph?.z, zRiver = d.streets?.River?.z;
  if (zRandolph != null && zRiver != null) dropBarricades(onStreet(/Columbus Dr/i, zRiver + 25, zRandolph + 45, 15));

  return { ...d, nodes, edges, adjacency, elevated, regionAt, barricades, ...(ramps ? { ramps } : {}) };
}

// --- the 'L' ------------------------------------------------------------------------------------
/**
 * Loop quadrilateral (fitted to Lake / Wabash / Van Buren / Wells), the Wells St (Brown) and Lake St
 * (Green) legs out over the river and the South Side leg (Green) down the State / Wabash alley, structure
 * centrelines, train routes and stations. Every leg runs on past the map edge — climbing over the freight
 * line on the embankment and out across the city beyond — to the model's frame, where the structure stops
 * like a cut-away and the trains run on out of sight.
 */
function prepareElevated(d) {
  const st = d.streets, E = d.elevated ?? {};
  const sx = (k) => st[k]?.x, sz = (k) => st[k]?.z;
  const corners = E.corners ?? (() => {
    const x0 = sx('Wells') ?? -630, x1 = sx('Wabash') ?? 5, z0 = sz('Lake') ?? 0, z1 = sz('Van Buren') ?? 984;
    return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  })();
  const radius = E.radius ?? 16, trackOffset = E.trackOffset ?? 2.5;
  const [NW, NE, SE, SW] = corners;
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const unit = (p, q) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / L, (q[1] - p[1]) / L]; };
  const along = (p, dir, t) => [p[0] + dir[0] * t, p[1] + dir[1] * t];
  const legs = E.legs ?? {};
  const legOut = (leg, from = NW) => { let i = 1; while (i < leg.length - 1 && Math.hypot(leg[i][0] - from[0], leg[i][1] - from[1]) < 30) i++; return leg[i]; };
  // the structure stops at the model's frame (the routes run on past it, so trains leave the model whole)
  const b = d.bounds;
  const frame = { x0: b.minX - FRINGE, x1: b.maxX + FRINGE, z0: b.minZ - FRINGE, z1: b.maxZ + FRINGE };
  const inFrame = (p) => p[0] > frame.x0 && p[0] < frame.x1 && p[1] > frame.z0 && p[1] < frame.z1;
  const toFrame = (pts) => {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      if (inFrame(pts[i])) { out.push(pts[i]); continue; }
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      let t = 1;
      for (const [v0, v1, lim] of [[ax, bx, frame.x0], [ax, bx, frame.x1], [az, bz, frame.z0], [az, bz, frame.z1]]) if ((v0 - lim) * (v1 - lim) < 0) t = Math.min(t, (lim - v0) / (v1 - v0));
      out.push([ax + (bx - ax) * t, az + (bz - az) * t]);
      break;
    }
    return out;
  };

  // closed loop, starting mid-way along Lake St so the seam sits on a straight (clockwise: E on Lake)
  const loop = filletPolyline([mid(NW, NE), NE, SE, SW, NW], radius, true);
  const pieces = [{ pts: [...loop, loop[0]], kind: 'loop' }];
  if (legs.wells) pieces.push({ pts: toFrame([along(NW, unit(NW, SW), radius + 4), ...legs.wells]), kind: 'leg' });
  if (legs.lake) pieces.push({ pts: toFrame([along(NW, unit(NW, NE), radius + 4), ...legs.lake]), kind: 'leg' });
  if (legs.wells && legs.lake) {
    pieces.push({ pts: filletPolyline([along(NW, unit(NW, NE), 30), NW, legOut(legs.wells)], radius), kind: 'junction' });
    pieces.push({ pts: filletPolyline([along(NW, unit(NW, SW), 30), NW, legOut(legs.lake)], radius), kind: 'junction' });
  }
  if (legs.south) { // Tower 12: straight on down from Wabash, and the curve off Van Buren
    pieces.push({ pts: toFrame([along(SE, unit(SE, NE), radius + 4), ...filletPolyline(legs.south, radius)]), kind: 'leg' });
    pieces.push({ pts: filletPolyline([along(SE, unit(SE, SW), 30), SE, legOut(legs.south, SE)], radius), kind: 'junction' });
  }

  // train routes (centrelines; trains run on the right-hand track)
  const routes = [{ id: 'loop', color: CTA.orange, label: 'Orange', closed: true, pts: loop }];
  if (legs.wells) {
    const inbound = legs.wells.slice().reverse();
    routes.push({ id: 'brown', color: CTA.brown, label: 'Brown', closed: false, pts: filletPolyline([...inbound, SW, SE, NE, NW, ...legs.wells.slice(1)], radius) });
  }
  if (legs.lake && legs.south) {
    // the real Green Line: up from the South Side, north on Wabash, west on Lake and out over the river —
    // and back the other way next time (bidir: alternate trips run the route in reverse)
    routes.push({ id: 'green', color: CTA.green, label: 'Green', closed: false, bidir: true, pts: filletPolyline([...legs.south.slice().reverse(), NE, NW, ...legs.lake.slice(1)], radius) });
  } else if (legs.lake) {
    const inbound = legs.lake.slice().reverse();
    routes.push({ id: 'green', color: CTA.green, label: 'Green', closed: false, pts: filletPolyline([...inbound, NE, SE, SW, NW, ...legs.lake.slice(1)], radius) });
  } else if (legs.south) {
    const inbound = legs.south.slice().reverse();
    routes.push({ id: 'green', color: CTA.green, label: 'Green', closed: false, pts: filletPolyline([...inbound, NE, NW, SW, SE, ...legs.south.slice(1)], radius) });
  }

  // stations: real Loop stops (+ Merchandise Mart on the Wells leg), placed on the fitted sides
  const sideAt = (a, b, key, v) => { const t = (v - a[key]) / (b[key] - a[key] || 1); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
  const avg = (p, q) => (p != null && q != null ? (p + q) / 2 : null);
  const specs = [
    { name: 'Clark/Lake', side: [NW, NE], key: 0, at: avg(sx('Clark'), sx('LaSalle')), lines: ['brown', 'green', 'orange', 'pink', 'purple', 'blue'] },
    { name: 'State/Lake', side: [NW, NE], key: 0, at: avg(sx('State'), sx('Wabash')), lines: ['brown', 'green', 'orange', 'pink', 'purple'] },
    { name: 'Washington/Wabash', side: [NE, SE], key: 1, at: avg(sz('Washington'), sz('Madison')), lines: ['brown', 'green', 'orange', 'pink', 'purple'] },
    { name: 'Adams/Wabash', side: [NE, SE], key: 1, at: avg(sz('Adams'), sz('Monroe')), lines: ['brown', 'green', 'orange', 'pink', 'purple'] },
    // (the Library's platforms run east from its elevator tower, just east of Plymouth Ct, in front of the Library: library-station.js)
    { name: 'Harold Washington Library', side: [SW, SE], key: 0, at: sx('Plymouth') != null ? sx('Plymouth') + 40 : null, lines: ['brown', 'orange', 'pink', 'purple'] },
    { name: 'LaSalle/Van Buren', side: [SW, SE], key: 0, at: avg(sx('LaSalle'), sx('Clark')), lines: ['brown', 'orange', 'pink', 'purple'] },
    { name: 'Quincy', side: [NW, SW], key: 1, at: sz('Quincy') ?? avg(sz('Adams'), sz('Jackson')), lines: ['brown', 'orange', 'pink', 'purple'] },
    { name: 'Washington/Wells', side: [NW, SW], key: 1, at: avg(sz('Washington'), sz('Madison')), lines: ['brown', 'orange', 'pink', 'purple'] },
  ];
  const stations = [];
  for (const sp of specs) {
    if (sp.at == null) continue;
    const [a, b] = sp.side;
    const p = sideAt(a, b, sp.key, sp.at);
    const dir = unit(a, b);
    // keep the 60 m platform clear of the corner curves
    const tA = (p[0] - a[0]) * dir[0] + (p[1] - a[1]) * dir[1], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (tA < radius + 32 || tA > len - radius - 32) continue;
    stations.push({ name: sp.name, x: p[0], z: p[1], dx: dir[0], dz: dir[1], lines: sp.lines });
  }
  if (legs.wells) {
    const zK = sz('Kinzie');
    const zH = sz('Hubbard');
    const target = zK != null ? (zH != null ? (zK + zH) / 2 : zK - 35) : null;
    if (target != null) {
      const leg = legs.wells;
      for (let i = 1; i < leg.length; i++) {
        const [ax, az] = leg[i - 1], [bx, bz] = leg[i];
        if ((az - target) * (bz - target) > 0) continue;
        const t = (target - az) / (bz - az || 1);
        const dir = unit(leg[i - 1], leg[i]);
        stations.push({ name: 'Merchandise Mart', x: ax + (bx - ax) * t, z: target, dx: -dir[0], dz: -dir[1], lines: ['brown', 'purple'] });
        break;
      }
    }
  }
  // Roosevelt, on the South Side leg: the platform north of Roosevelt Rd, clear of the climb over the freight line
  let southEnd = null;
  const zR = sz('Roosevelt');
  if (legs.south && zR != null) {
    const target = zR - 105, leg = legs.south;
    for (let i = 1; i < leg.length; i++) {
      const [ax, az] = leg[i - 1], [bx, bz] = leg[i];
      if ((az - target) * (bz - target) > 0) continue;
      const t = (target - az) / (bz - az || 1), dir = unit(leg[i - 1], leg[i]);
      stations.push({ name: 'Roosevelt', x: ax + (bx - ax) * t, z: target, dx: dir[0], dz: dir[1], lines: ['green', 'orange', 'red'] });
      southEnd = target + 34;
      break;
    }
  }
  // the climb: full height over the freight corridor and beyond, easing down into the city over RAMP metres
  const FULL = 21, RAMP = { west: 150, north: 150, south: southEnd != null ? Math.max(70, Math.min(150, b.maxZ - southEnd - FULL)) : 150 };
  const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  const climb = (inward, ramp) => (inward < FULL + ramp ? smooth((FULL + ramp - inward) / ramp) : 0);
  const liftAt = (x, z) => {
    return Math.max(climb(x - b.minX, RAMP.west), climb(z - b.minZ, RAMP.north), climb(b.maxZ - z, RAMP.south)) * L_LIFT;
  };
  return { corners, radius, trackOffset, railTop: 7.82, legs, loop, pieces, routes, stations, frame, inFrame, liftAt };
}

/** Distance from (x, z) to the nearest 'L' structure centreline. */
export function distToL(elevated, x, z) {
  let best = Infinity;
  for (const p of elevated.pieces) {
    const pts = p.pts;
    for (let i = 1; i < pts.length; i++) {
      const ax = pts[i - 1][0], az = pts[i - 1][1], bx = pts[i][0], bz = pts[i][1];
      if (Math.min(ax, bx) - best > x || Math.max(ax, bx) + best < x || Math.min(az, bz) - best > z || Math.max(az, bz) + best < z) continue;
      const dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
  }
  return best;
}
