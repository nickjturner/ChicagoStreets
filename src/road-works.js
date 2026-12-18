// road-works.js — session road works: at the start of every visit, eight blocks are closed for the
// whole session (fewer only if the map can't spare that many apart from one another). Each site is one road segment bounded by two real junctions, shut at both ends with
// striped barriers, cones and a ROAD CLOSED board, with a small Chicago crew (hi-vis vests and hard hats)
// standing round a dug-up trench in the middle of the block.
//
// The blocked streets are taken from the drivable road graph, never on the wide arterials (LaSalle, State,
// Michigan, Wacker, Lake Shore, Columbus, Roosevelt), never on a bridge, a ramp or a raised deck, and never
// where closing them would cut any part of the city off (a connectivity check on the drivable graph). The
// segment's `edge.closed = true` flag is the same one the summer dining block and the parade use: traffic,
// GPS, the racers and every mission's start point, fare, call and stop already skip closed edges.
//
// The barriers carry solid collision (a Major collision if you hit one), so you have to go round the block.
import * as THREE from 'three';
import { PartBuilder } from './car.js';
import { SLAB_H, mulberry32 } from './mapData.js';
import { drapeY } from './terrain.js';
import { Polyline } from './path.js';
import { InstanceKit, pushGeo } from './street-dining.js';
import { pickSkin } from './easter-eggs.js';
import { logEvent } from './event-log.js';
import { APPROVED_ROUTES } from './data/approved-race-routes.js';

// --- the rules ----------------------------------------------------------------------------------------
// the arterials and the landmark frontages stay open (the tour bus and the taxi trade depend on them)
const KEEP_OPEN = /\b(lasalle|state|michigan|wacker|lake shore|columbus|roosevelt|solidarity|expressway|ramp|bridge)\b/i;
const MIN_LEN = 60; // m: a real block, long enough to read as a work zone
const MIN_W = 7.5, MAX_W = 16.5; // m of carriageway: side and cross streets, not the wide avenues
const COUNT = 8; // blocks closed each session
const MIN_GAP = 220; // m between two work zones, so they are rarely in sight of each other
const MIN_GAP_TIGHT = 150; // m: … relaxed to this if the wide spacing can't fit all of them
const BOUNDARY_CLEAR = 120; // m from the freight wall, like every mission start
const DIG_INSET = 0.18; // share of the block left plain at each end of the excavation

// --- keep the approved Street Race courses open ----------------------------------------------------------
// Race rivals follow fixed pre-baked splines (race.js) and cannot route round a wall-to-wall work zone, so
// road works never pick a block that an approved race course runs along.
let RACE_SEGS = null;
function raceRouteSegments() {
  if (RACE_SEGS) return RACE_SEGS;
  const segs = [];
  for (const r of APPROVED_ROUTES) {
    if (r.approved !== true) continue;
    for (const name of ['legalGpsRoute', 'outlawDirectRoute']) {
      const set = r[name];
      if (!set) continue;
      const wps = [...(set.outboundWaypoints ?? []), ...(set.turnaroundWaypoints ?? []), ...(set.returnWaypoints ?? [])];
      for (let i = 1; i < wps.length; i++) {
        const a = wps[i - 1], b = wps[i];
        const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
        if (len < 0.5) continue;
        segs.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, ux: dx / len, uz: dz / len });
      }
    }
  }
  RACE_SEGS = segs;
  return segs;
}
/** True when a race course runs along this edge (near and roughly parallel to it), not just across it. */
function carriesRaceRoute(e, segs) {
  const pts = e.pts, reach = e.w / 2 + 8;
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1][0], az = pts[i - 1][1], bx = pts[i][0], bz = pts[i][1];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    if (l2 < 1) continue;
    const l = Math.sqrt(l2), ex = dx / l, ez = dz / l;
    for (const s of segs) {
      if (Math.abs(s.ux * ex + s.uz * ez) < 0.55) continue; // along the block, not a crossing street
      const t = Math.max(0, Math.min(1, ((s.x - ax) * dx + (s.z - az) * dz) / l2));
      if (Math.hypot(s.x - ax - dx * t, s.z - az - dz * t) <= reach) return true;
    }
  }
  return false;
}

// --- the crew and kit (local: floor at y 0, +z forward) -----------------------------------------------
export const HI_VIS = ['#d7f43a', '#f4791e', '#e8f24a']; // fluorescent yellow-green and work orange
export const HATS = ['#f2c21a', '#f2c21a', '#f4f4f0']; // yellow and white hard hats

/** A 2.4 m striped barricade (local x across the street): orange and white board on A-frame feet. */
export function barrier() {
  const pb = new PartBuilder();
  for (let k = 0; k < 6; k++) pb.box(-1.0 + k * 0.4, 1.02, 0, 0.4, 0.3, 0.07, k % 2 ? '#f4f2ec' : '#f07018');
  pb.box(0, 1.24, 0, 2.2, 0.08, 0.09, '#3a3b42'); // top rail
  pb.box(0, 0.72, 0, 2.2, 0.06, 0.06, '#3a3b42'); // lower rail
  for (const x of [-1.02, 1.02]) {
    for (const z of [-0.3, 0.3]) pb.box(x, 0.52, z, 0.07, 1.04, 0.07, '#c9ccd6');
    pb.box(x, 0.05, 0, 0.34, 0.1, 0.7, '#3a3b42'); // foot
  }
  pb.box(0, 1.36, 0, 0.22, 0.14, 0.16, '#ffa72a'); // amber flasher
  return pb.build().geometry;
}

/** A 0.72 m traffic cone: orange with a white collar band on a dark base. */
export function cone() {
  const pb = new PartBuilder();
  pb.box(0, 0.03, 0, 0.44, 0.06, 0.44, '#2b2c33');
  pushGeo(pb, new THREE.ConeGeometry(0.21, 0.7, 8), M4(0, 0.38, 0), '#f07018');
  pushGeo(pb, new THREE.CylinderGeometry(0.145, 0.16, 0.13, 8), M4(0, 0.46, 0), '#f4f2ec');
  return pb.build().geometry;
}

// --- ROAD CLOSED in a chunky 5×7 pixel font, lettered like the TAXI topper ----------------------------------
const FONT = {
  R: ['####.', '#...#', '#...#', '####.', '#..#.', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
};
/**
 * One word of real lettering, centred on (cx, cy) on a face at `cz`: `cell` metres per pixel, one box per
 * run of dark pixels. `flip` letters the far side so it reads the right way round from behind.
 */
function wordBoxes(pb, word, cx, cy, cz, cell, color, flip = false) {
  const cols = word.length * 6 - 1, chars = [...word];
  chars.forEach((ch, i) => {
    const rows = FONT[ch];
    if (!rows) return;
    const li = i; // the far face reads the same word: each glyph is mirrored about its own centre
    rows.forEach((row, r) => {
      for (let c = 0; c < row.length; c++) {
        if (row[c] !== '#') continue;
        let e = c;
        while (e + 1 < row.length && row[e + 1] === '#') e++;
        const a0 = (li * 6 - cols / 2 + c) * cell, a1 = (li * 6 - cols / 2 + e + 1) * cell;
        const y = cy + (3 - r) * cell;
        const x = (a0 + a1) / 2, w = a1 - a0;
        pb.box(flip ? -x : x, y, cz, w, cell, 0.02, color);
        c = e;
      }
    });
  });
}

/** A ROAD CLOSED board on two legs, lettered in the pixel font. */
export function closedSign() {
  const pb = new PartBuilder();
  for (const x of [-0.62, 0.62]) pb.box(x, 0.9, 0, 0.09, 1.8, 0.09, '#59616e');
  pb.box(0, 2.2, 0, 1.76, 1.06, 0.09, '#f4f2ec');
  pb.box(0, 2.71, 0, 1.8, 0.12, 0.11, '#f07018');
  pb.box(0, 1.69, 0, 1.8, 0.12, 0.11, '#f07018');
  wordBoxes(pb, 'ROAD', 0, 2.4, 0.06, 0.045, '#2b2c33');
  wordBoxes(pb, 'CLOSED', 0, 2.0, 0.06, 0.045, '#2b2c33');
  return pb.build().geometry;
}

/** A ROAD CLOSED plate that bolts onto the top of a barricade (dark lettering on both faces; `letters` false:
 *  the plain plate drawn in its place once the lettering is under a pixel). */
export function closedPlate(letters = true) {
  const pb = new PartBuilder();
  for (const x of [-0.46, 0.46]) pb.box(x, 1.28, -0.03, 0.07, 0.14, 0.07, '#3a3b42'); // mounts on the top rail
  pb.box(0, 1.82, 0, 1.36, 0.98, 0.06, '#f4f2ec'); // the plate
  if (letters) for (const [z, flip] of [[0.04, false], [-0.04, true]]) {
    wordBoxes(pb, 'ROAD', 0, 2.1, z, 0.036, '#23242a', flip);
    wordBoxes(pb, 'CLOSED', 0, 1.7, z, 0.036, '#23242a', flip);
  }
  return pb.build().geometry;
}

/** A low pile of spoil, with a smaller one heaped against it. */
function dirtPile() {
  const pb = new PartBuilder();
  pushGeo(pb, new THREE.ConeGeometry(0.95, 0.5, 7), M4(0, 0.24, 0), '#6b5741');
  pushGeo(pb, new THREE.ConeGeometry(0.5, 0.3, 6), M4(0.55, 0.14, 0.35), '#7a6449');
  pushGeo(pb, new THREE.ConeGeometry(0.34, 0.22, 5), M4(-0.42, 0.1, -0.4), '#5c4a37');
  return pb.build().geometry;
}

/** A knocked-out lump of asphalt from the edge of the cut. */
function chunk() {
  const pb = new PartBuilder();
  pb.box(0, 0.09, 0, 0.62, 0.18, 0.5, '#3b3c44');
  pb.box(0.1, 0.2, 0.06, 0.34, 0.1, 0.3, '#33343b');
  return pb.build().geometry;
}

/** A crew member's body: dark trousers and boots, hi-vis vest (white: the instance colour tints it). */
export function crewBody() {
  const pb = new PartBuilder();
  for (const s of [-1, 1]) {
    pb.box(s * 0.11, 0.42, 0, 0.16, 0.84, 0.19, '#2f3947');
    pb.box(s * 0.11, 0.06, 0.04, 0.17, 0.12, 0.3, '#24272e');
  }
  pb.box(0, 1.12, 0, 0.44, 0.56, 0.26, '#ffffff'); // vest
  pb.box(0, 1.02, 0, 0.46, 0.08, 0.28, '#c9ccd6'); // reflective bands
  pb.box(0, 1.26, 0, 0.46, 0.07, 0.28, '#c9ccd6');
  for (const s of [-1, 1]) {
    pb.box(s * 0.27, 1.12, 0, 0.12, 0.5, 0.17, '#ffffff'); // hi-vis sleeves
    pb.box(s * 0.27, 0.86, 0, 0.11, 0.1, 0.15, '#d9b58c'); // hands
  }
  pb.box(0, 1.42, 0, 0.2, 0.07, 0.19, '#8d97a6'); // collar
  return pb.build().geometry;
}
export function crewHead() {
  const pb = new PartBuilder();
  pb.box(0, 1.58, 0, 0.24, 0.26, 0.24, '#ffffff');
  return pb.build().geometry;
}
/** A hard hat: dome, brim and a ridge over the crown (white: the instance colour tints it). */
export function crewHat() {
  const pb = new PartBuilder();
  pushGeo(pb, new THREE.SphereGeometry(0.16, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.55), M4(0, 1.68, 0), '#ffffff');
  pushGeo(pb, new THREE.CylinderGeometry(0.21, 0.21, 0.03, 10), M4(0, 1.68, 0), '#ffffff');
  pb.box(0, 1.8, 0, 0.06, 0.06, 0.28, '#ffffff');
  return pb.build().geometry;
}

const M4 = (x, y, z, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz));

// --- choosing the blocks ------------------------------------------------------------------------------
/**
 * Pick this session's closed blocks (COUNT of them) and flag their edges closed. Runs before the city's
 * street furniture and before any mission is built, so nothing spawns inside a work zone.
 */
export function planRoadWorks(map, ctx) {
  const dec = ctx.decks;
  const wall = map.freight?.wallDist ?? null;
  // the drivable graph as one undirected map: closing an edge must never cut a part of town off
  const adj = new Map();
  const link = (a, b, e) => {
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push({ n: b, e });
    adj.get(b).push({ n: a, e });
  };
  for (const e of map.edges) if (e.ai && e.len >= 8 && (e.lvl ?? 0) === 0) link(e.a, e.b, e);

  /** Nodes still reachable from `start` with `skip` shut. */
  const reach = (start, skip) => {
    const seen = new Set([start]), stack = [start];
    while (stack.length) {
      const n = stack.pop();
      for (const q of adj.get(n) ?? []) {
        if (q.e === skip || q.e.closed || seen.has(q.n)) continue;
        seen.add(q.n);
        stack.push(q.n);
      }
    }
    return seen;
  };

  const rng = Math.random; // a fresh draw every visit: nothing is saved
  const raceSegs = raceRouteSegments();
  const cands = [];
  for (const e of map.edges) {
    if (!e.ai || e.minor || e.br || e.openBridge || e.prof || (e.lvl ?? 0) !== 0 || e.closed) continue;
    if (e.len < MIN_LEN || e.w < MIN_W || e.w > MAX_W) continue;
    if (KEEP_OPEN.test(e.name ?? '') || /link/.test(e.cls ?? '')) continue; // arterials, bridges and ramps stay open
    if (raceSegs.length && carriesRaceRoute(e, raceSegs)) continue; // approved race courses stay open
    const A = map.nodes[e.a], N = map.nodes[e.b];
    if (!(A.major >= 3 && N.major >= 3 && A.clear > 0 && N.clear > 0)) continue; // bounded by two junctions
    if (dec?.byEdge?.get(e)) continue; // not up on a raised deck
    if (map.diningBlock?.edges?.includes(e)) continue; // the summer dining block is already shut
    const pl = new Polyline(e.pts.flat());
    const mid = {};
    pl.sample(e.len / 2, mid);
    if (wall && wall(mid.x, mid.z) < BOUNDARY_CLEAR) continue; // clear of the boundary freight line
    if (dec?.query?.(mid.x, mid.z, []).length) continue;
    cands.push({ edge: e, x: mid.x, z: mid.z });
  }

  const sites = [];
  for (let i = cands.length - 1; i > 0; i--) { // shuffle, so the pick differs every session
    const j = Math.floor(rng() * (i + 1));
    [cands[i], cands[j]] = [cands[j], cands[i]];
  }
  // two passes: well spread first, then closer together if the first couldn't place them all
  for (const gap of [MIN_GAP, MIN_GAP_TIGHT]) {
    for (const c of cands) {
      if (sites.length >= COUNT) break;
      if (c.edge.closed || sites.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < gap)) continue;
      // every junction that could reach this block must still be reachable without it
      const before = reach(c.edge.a, null);
      const after = reach(c.edge.a, c.edge);
      if (after.size !== before.size) continue; // a single-access block, a dead end or a loop→spur: skip
      c.edge.closed = true; // traffic, GPS, racers and mission spawns all skip closed edges
      sites.push(c);
    }
  }
  for (const s of sites) logEvent('spawn', 'works', { street: s.edge.name ?? 'alley', x: Math.round(s.x), z: Math.round(s.z) });
  return { sites, edges: sites.map((s) => s.edge) };
}

// --- drawing the sites ----------------------------------------------------------------------------------
/** Put the barriers, cones, signage, crew and the dug-up road in for every site planned this session. */
export function buildRoadWorks(ctx) {
  const works = ctx.roadWorks;
  if (!works?.sites.length) return { sites: 0, cups: 0, pieces: 0 };
  const { map, B, world } = ctx;
  const kit = new InstanceKit('works', 420); // one draw call per piece per ~420 m chunk
  kit.define('barrier', barrier())
    .define('cone', cone())
    .define('sign', closedSign())
    .define('plate', closedPlate(), { far: closedPlate(false), detail: 0.25 }) // (the letters are 0.25 m tall)
    .define('dirt', dirtPile())
    .define('chunk', chunk())
    .define('crewBody', crewBody())
    .define('crewHead', crewHead())
    .define('crewHat', crewHat());
  const rng = mulberry32(4711);
  const UPV = [0, 1, 0];
  const yAt = (x, z) => drapeY(x, 0, z) + Math.max(0, ctx.surface.heightAt(x, z)); // roads and pavements
  const probe = {};
  let crew = 0;

  for (const site of works.sites) {
    const e = site.edge;
    const A = map.nodes[e.a], N = map.nodes[e.b];
    const pl = new Polyline(e.pts.flat());
    const w = e.w;
    const t = {};
    const along = (s, l) => { pl.sample(s, t); return [t.x - t.dz * l, t.z + t.dx * l, Math.atan2(t.dx, t.dz)]; };
    // How far the closure reaches to each side: out to the building wall, sidewalks included.
    // null = no block front beside this point (the junction, a lot or a park)
    const reach = (s, sd) => {
      for (let d = w / 2 + 0.2; d <= w / 2 + 20; d += 0.35) {
        const [x, z] = along(s, sd * d);
        if (world.resolveCircle(x, z, 0.55, probe, (it) => it.tag === 'tall').hit) return d - 0.25; // the wall
        if (ctx.surface.heightAt(x, z) < SLAB_H - 0.06) return null; // a lot or a park: no block front here
      }
      return null;
    };
    // The block's own building line: step in from the junction to where the buildings begin on both sides,
    // so the barriers stand just inside the block, not out ahead of it.
    const line = (from, to) => {
      const step = to > from ? 1 : -1;
      for (let s = from; step > 0 ? s < to : s > to; s += step) if (reach(s, 1) != null && reach(s, -1) != null) return s;
      return from;
    };
    const A0 = (A.clear ?? 8) + 3, N0 = e.len - (N.clear ?? 8) - 3;
    const s0 = line(A0, Math.min(N0, A0 + 45)) + 1.4;
    const s1 = line(N0, Math.max(A0, N0 - 45)) - 1.4;
    if (s1 - s0 < 24) continue;

    // --- the two ends: a solid line of barriers from building to building, with a board ---
    for (const s of [s0, s1]) {
      const [cx, cz, rot] = along(s, 0);
      const hi = reach(s, 1) ?? w / 2 + 2.4, lo = -(reach(s, -1) ?? w / 2 + 2.4); // lateral span: wall to wall
      // barriers spaced evenly wall to wall, so the line closes on the buildings at both sides
      const nBar = Math.max(1, Math.round((hi - lo) / 2.45));
      // a couple of ROAD CLOSED plates bolted on top of the barricades
      const withPlate = new Set([Math.round((nBar - 1) * 0.3), Math.round((nBar - 1) * 0.72)]);
      for (let i = 0; i < nBar; i++) {
        const [x, z] = along(s, lo + (i + 0.5) * ((hi - lo) / nBar));
        const y = yAt(x, z);
        kit.add('barrier', x, y, z, rot, { color: '#ffffff' });
        if (withPlate.has(i)) kit.add('plate', x, y, z, rot);
      }
      // the ROAD CLOSED board on the pavement, facing the traffic that would have come in
      const [sx, sz] = along(s + (s < e.len / 2 ? 2.4 : -2.4), Math.min(hi - 2.2, w / 2 + 2.4));
      kit.add('sign', sx, yAt(sx, sz), sz, rot + (s < e.len / 2 ? Math.PI : 0));
      // solid collision from building to building, so nobody squeezes past on the paving
      const ux = Math.sin(rot), uz = Math.cos(rot), rx = -uz, rz = ux, hw = Math.max(hi, -lo) + 0.15, hd = 0.6;
      world.addPolygon([
        [cx + rx * hw - ux * hd, cz + rz * hw - uz * hd],
        [cx + rx * hw + ux * hd, cz + rz * hw + uz * hd],
        [cx - rx * hw + ux * hd, cz - rz * hw + uz * hd],
        [cx - rx * hw - ux * hd, cz - rz * hw - uz * hd],
      ], { roadblock: 'works' });
    }

    // --- the excavation: a dark asphalt break with a dirt and gravel floor inside it ---
    const span = s1 - s0;
    const d0 = s0 + span * DIG_INSET, d1 = s1 - span * DIG_INSET;
    const dHalf = Math.max(1.9, Math.min((w - 3.2) / 2, w * 0.31));
    // (the merged city geometry is draped onto the relief at build, so these are street-level heights)
    const quad = (sa, sb, la, lb, color, y, offset) => {
      const [ax, az] = along(sa, la), [bx, bz] = along(sa, lb), [cx, cz] = along(sb, lb), [dx, dz] = along(sb, la);
      B.face([ax, y, az], [bx, y, bz], [cx, y, cz], [dx, y, dz], UPV, color, { offset });
    };
    for (let s = d0; s < d1 - 0.01; s += 5.5) {
      const sb = Math.min(d1, s + 5.5);
      quad(s, sb, -dHalf, dHalf, '#34353c', 0.02, -2); // broken asphalt lip
      quad(s, sb, -dHalf + 0.5, dHalf - 0.5, '#6a5540', 0.03, -3); // the dug floor: dirt and gravel
      quad(s, sb, -dHalf + 1.3, dHalf - 1.3, '#7b6448', 0.04, -4); // the loose spoil in the middle
    }
    // lumps of broken asphalt round the rim, cones along the edge of the cut, and the spoil heaped up
    for (let s = d0; s <= d1; s += 4.2) {
      for (const sd of [-1, 1]) {
        const [x, z] = along(s + (rng() - 0.5) * 2, sd * (dHalf + (rng() - 0.5) * 0.7));
        kit.add('chunk', x, yAt(x, z) + 0.02, z, rng() * 6.28);
      }
    }
    for (let s = d0 + 2; s <= d1 - 1; s += 7) {
      for (const sd of [-1, 1]) {
        const [x, z] = along(s + (rng() - 0.5) * 2.5, sd * Math.min(w / 2 - 2.2, dHalf + 1.5));
        kit.add('dirt', x, yAt(x, z), z, rng() * 6.28, { scale: [0.75 + rng() * 0.4, 0.8 + rng() * 0.35, 0.75 + rng() * 0.4] });
        world.addCircle(x, z, 0.85, { roadblock: 'works' });
      }
    }

    // --- the crew: a pair just inside each barrier, where you see them as you come up to the block ---
    let n = 0;
    const crewSpots = [];
    for (const [end, dir] of [[s0, 1], [s1, -1]]) {
      for (let k = 0; k < 2; k++) {
        const s = end + dir * (4.6 + k * 4.4) + (rng() - 0.5) * 1.4;
        const [x, z] = along(s, (k ? 1 : -1) * Math.min(w / 2 - 1.6, 2.9) + (rng() - 0.5) * 0.9);
        const yaw = rng() * 6.28;
        const y = yAt(x, z);
        kit.add('crewBody', x, y, z, yaw, { color: HI_VIS[Math.floor(rng() * HI_VIS.length)] });
        kit.add('crewHead', x, y, z, yaw, { color: pickSkin(rng) });
        kit.add('crewHat', x, y, z, yaw, { color: HATS[Math.floor(rng() * HATS.length)] });
        world.addCircle(x, z, 0.5, { roadblock: 'works' });
        crewSpots.push([x, z]);
        n++;
        crew++;
      }
    }
    // --- cones: dropped about the hole inside the closed block, never lined up ---
    const nCones = 10 + Math.floor(rng() * 7);
    for (let i = 0; i < nCones; i++) {
      let x = 0, z = 0;
      for (let tries = 0; tries < 6; tries++) {
        // round the hole, not in a neat line: a random spot beside the cut
        const s = Math.max(s0 + 2, Math.min(s1 - 2, d0 - 2 + rng() * (d1 - d0 + 4))), side = rng() < 0.5 ? -1 : 1;
        [x, z] = along(s, side * (dHalf + 0.3 + rng() * Math.max(0.6, w / 2 - dHalf - 1.2)));
        if (!crewSpots.some(([qx, qz]) => Math.hypot(qx - x, qz - z) < 1.9)) break; // not on top of a worker
      }
      kit.add('cone', x, yAt(x, z), z, (rng() - 0.5) * 0.6);
    }
    // the machine snout and hose lying in the cut: a couple of dark boxes at the floor level
    const [bx, bz] = along(d0 + span * 0.42, -dHalf * 0.4);
    B.obox(bx, 0.2, bz, 1.4, 0.36, 0.9, Math.atan2(t.dx, t.dz), '#4a4b54', { cast: false });
    site.crew = n;
  }

  const meshes = kit.build(ctx);
  return { sites: works.sites.length, blocks: works.sites.map((s) => s.edge.name ?? 'alley'), crew, pieces: kit.count(), meshes: meshes.length };
}
