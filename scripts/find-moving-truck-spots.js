// find-moving-truck-spots.js — offline analysis (run with `node scripts/find-moving-truck-spots.js`; after any map
// re-bake that moves the alleys, and after find-alley-dumpster-spots.js: the alleys' dumpsters are in the way too).
// Scans the baked map's alleys and narrow side streets for every straight stretch where the whole Moving Truck scene
// fits: the box truck parked against one side of the alley — flush to the building wall, or to the kerb of the
// sidewalk strip in front of it, so all four wheels stand on the asphalt — with its mirrors, the lowered ramp behind
// it and the two movers at the foot of the ramp all clear of buildings, sidewalks, lawns, crossing streets and side
// alleys, and the car-width gap beside it (where the box pile goes) open to the opposite wall. Writes the verified
// static spot list to src/moving-truck-spots.js so the game does no map-load scanning at runtime.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DATA, SOLID, SLAB, GREEN, WATER, LOW, EDGES, WAYS, STREETS, PolySet, edgeLength, sampleAt, isAlley, BAD_NAME, inside } from './alley-geometry.js';
import { ALLEY_BINS } from '../src/alley-dumpster-spots.js';

// Must match the runtime tuning defaults in moving-truck.js (spot analysis is done to these figures).
const TRUCK_LEN = 7.2; // m, box truck length (body; the bumper and plate stand 0.18 m proud of it)
const TRUCK_WID = 2.45; // m, box truck width (the mirrors stand 0.16 m out from each flank)
const FLUSH = 0.22; // m from the truck's wall-side flank to the wall (or the kerb)
const GAP_MIN = 3.0; // m of clear passable width beside the truck (a car is ~2.3 m across its collision circles)
const MAX_GAP = 8.5; // m: the open side may run on to a set-back wall; the walls stay within MAX_CLEAR (a tucked-away alley, not a lot)
const MAX_CLEAR = 12; // m: building to building — past this it is not a tucked-away alley slot
const WALL_CLEAR = 0.16; // m minimum clear of every building footprint
const BOUNDARY = 140; // m in from the map edge (the runtime keeps 130 m off the freight wall)

// The scene in the truck's own frame (+z its nose, +x right of travel): [x0, x1, z0, z1] (moving-truck.js layout)
const W2 = TRUCK_WID / 2;
const SCENE = {
  body: [-W2, W2, -TRUCK_LEN / 2, TRUCK_LEN / 2 + 0.18],
  mirrors: [-W2 - 0.16, W2 + 0.16, 2.5, 2.75],
  ramp: [-0.46, 0.46, -TRUCK_LEN / 2 - 2.36, -TRUCK_LEN / 2], // (run 2.34 m from the rear sill)
  movers: [-1.0, 1.0, -TRUCK_LEN / 2 - 3.35, -TRUCK_LEN / 2 - 2.4], // (the two movers and their box, 0.55 m past the ramp)
};
// the alleys' dumpsters (alley-dumpsters.js), each with a hand's breadth round it: as solid as the walls
const BINS = new PolySet(ALLEY_BINS.map((b) => {
  const hx = Math.sin(b.yaw), hz = Math.cos(b.yaw), a = 0.98 + 0.25, d = 0.6 + 0.25;
  return { outer: [[a, d], [-a, d], [-a, -d], [a, -d]].map(([la, ld]) => [b.x + hx * la + hz * ld, b.z + hz * la - hx * ld]) };
}));
const clearOf = (x, z, R) => Math.min(SOLID.clearance(x, z, R), BINS.clearance(x, z, R));
const BACK = TRUCK_LEN / 2 + 3.6, FRONT = TRUCK_LEN / 2 + 0.6; // m of straight alley the scene needs behind / ahead of the truck's middle

// Narrow side streets: a street at most 6.5 m wide (kerb to kerb), not a ramp, link or wide arterial — and one the
// traffic doesn't drive (the truck is solid to the player, but the traffic doesn't see it: it would drive through)
const NARROW = new Set(['residential', 'tertiary', 'unclassified', 'living_street']);
const isNarrowStreet = (e) => NARROW.has(e.cls ?? '') && !e.ai && e.w <= 6.5 && !BAD_NAME.test(e.name ?? '') && !e.br && !(e.lvl ?? 0) && !e.prof;

/** The edges a scene on edge `ei` may overlap: its own, and the ones carrying straight on from it at a plain bend (no junction). */
function ownWays(ei) {
  const e = EDGES[ei], own = new Set([ei]);
  for (const n of [e.a, e.b]) if ((DATA.nodes[n]?.deg ?? 0) <= 2) EDGES.forEach((o, j) => { if (j !== ei && (o.a === n || o.b === n)) own.add(j); });
  return own;
}

/** Why a scene region at truck centre (cx, cz), heading (hx, hz) is no good (or null): samples it on a 0.5 m grid. */
const steps = (a, b, max) => { const n = Math.max(1, Math.ceil((b - a) / max)); return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n); };
function regionFault([x0, x1, z0, z1], cx, cz, hx, hz, own, clear) {
  const rx = hz, rz = -hx; // right of travel
  for (const lx of steps(x0, x1, 0.4)) for (const lz of steps(z0, z1, 0.4)) { // (corners included)
    const x = cx + rx * lx + hx * lz, z = cz + rz * lx + hz * lz;
    if (!inside(x, z, BOUNDARY)) return 'boundary';
    if (SOLID.clearance(x, z, 3) < clear) return 'building';
    if (BINS.clearance(x, z, 3) < 0) return 'dumpster';
    if (SLAB.contains(x, z)) return 'sidewalk';
    if (GREEN.contains(x, z)) return 'lawn';
    if (WATER.contains(x, z)) return 'water';
    if (LOW.contains(x, z)) return 'overhang';
    if (WAYS.hit(x, z, 0.3, own) >= 0) return 'crossing';
  }
  return null;
}

const spots = [];
const faults = {};
const fault = (why) => { faults[why] = (faults[why] ?? 0) + 1; };

for (const [ei, e] of EDGES.entries()) {
  if (!isAlley(e) && !isNarrowStreet(e)) continue;
  const pts = e.pts, L = edgeLength(pts);
  if (L < BACK + FRONT + 2) continue;
  const own = ownWays(ei);
  for (let s = 1; s <= L - 1; s += 1.0) {
    const p = sampleAt(pts, s);
    if (SLAB.contains(p.x, p.z) || !inside(p.x, p.z, BOUNDARY)) continue;
    for (const h of [1, -1]) { // the truck's nose along the edge, or back along it
      // the scene needs straight alley from BACK m behind its middle to FRONT m ahead (no sharp bend in it)
      const sb = s - h * BACK, sf = s + h * FRONT;
      if (Math.min(sb, sf) < 0.5 || Math.max(sb, sf) > L - 0.5) continue;
      const pa = sampleAt(pts, sb), pb = sampleAt(pts, sf);
      if (pa.dx * pb.dx + pa.dz * pb.dz < 0.965 || pa.dx * p.dx + pa.dz * p.dz < 0.965) continue; // > ~15° bend
      const hx = p.dx * h, hz = p.dz * h, rx = hz, rz = -hx;
      for (const wallSide of [1, -1]) { // +1: against the side on the right of travel, −1: the left
        const nx = rx * wallSide, nz = rz * wallSide;
        // the alley's edge on that side: the building wall, or the kerb of a sidewalk strip in front of it
        const wall = SOLID.ray(p.x, p.z, nx, nz, 16);
        if (!(wall < 16)) { fault('no wall'); continue; }
        const edge = Math.min(wall, SLAB.ray(p.x, p.z, nx, nz, 16));
        if (edge < W2 + FLUSH + 0.05) { fault('too narrow'); continue; }
        const off = edge - FLUSH - W2, cx = p.x + nx * off, cz = p.z + nz * off;
        // the gap beside it: at least GAP_MIN to the opposite wall all along the truck, no corner poking in
        const gx = -nx, gz = -nz;
        let gap = Infinity;
        for (let lz = -TRUCK_LEN / 2; lz <= TRUCK_LEN / 2 + 0.01; lz += 0.6) {
          const fx = cx + gx * W2 + hx * lz, fz = cz + gz * W2 + hz * lz;
          gap = Math.min(gap, SOLID.ray(fx, fz, gx, gz, 20), BINS.ray(fx, fz, gx, gz, 20));
        }
        if (gap < GAP_MIN || gap > MAX_GAP) { fault(gap < GAP_MIN ? 'gap too narrow' : 'gap too wide'); continue; }
        let gapOk = true;
        for (let lz = -TRUCK_LEN / 2; lz <= TRUCK_LEN / 2 + 0.01 && gapOk; lz += 0.9)
          for (let go = 0.3; go <= GAP_MIN - 0.2 && gapOk; go += 0.6) {
            const x = cx + gx * (W2 + go) + hx * lz, z = cz + gz * (W2 + go) + hz * lz;
            if (clearOf(x, z, 2) < 0.3 || WAYS.hit(x, z, 0.3, own) >= 0 || WATER.contains(x, z)) gapOk = false;
          }
        if (!gapOk) { fault('gap blocked'); continue; }
        // a tucked-away alley slot: walls both sides, not a wide-open lot
        const opp = SOLID.ray(p.x, p.z, gx, gz, 30), clearW = wall + opp;
        if (!(opp < 30) || clearW > MAX_CLEAR) { fault('not tucked away'); continue; }
        // the truck, its mirrors, the ramp and the movers: on the alley, clear of everything
        let why = null;
        for (const [name, r] of Object.entries(SCENE)) if ((why = regionFault(r, cx, cz, hx, hz, own, name === 'mirrors' ? 0.05 : WALL_CLEAR))) { why = `${name}: ${why}`; break; }
        if (why) { fault(why); continue; }
        spots.push({
          x: +cx.toFixed(2), z: +cz.toFixed(2), // truck centre
          yaw: +Math.atan2(hx, hz).toFixed(4), // truck heading (local +z along travel)
          wallSide, // which side of the alley the truck hugs (in travel direction)
          gap: +gap.toFixed(2),
          w: +clearW.toFixed(2), // building-to-building clearance
          len: TRUCK_LEN,
          wid: TRUCK_WID,
          edge: e.name || 'alley',
          cls: e.cls,
          ex: +p.x.toFixed(2), ez: +p.z.toFixed(2), // alley centreline point
        });
      }
    }
  }
}

// Sort into a deterministic list (north-to-south, west-to-east) and drop near-duplicates along one alley.
spots.sort((a, b) => a.z - b.z || a.x - b.x || a.yaw - b.yaw);
const kept = [];
for (const sp of spots) {
  if (kept.some((k) => Math.hypot(k.x - sp.x, k.z - sp.z) < 14)) continue;
  kept.push(sp);
}

const out = `// moving-truck-spots.js — PRE-MAPPED valid alley spots for the U-Haul style Moving Truck RTE.
// Generated offline by scripts/find-moving-truck-spots.js from public/chicago-loop.json. Every entry fits the
// whole scene: a ${TRUCK_WID.toFixed(2)} m wide × ${TRUCK_LEN.toFixed(1)} m long truck parked flush (${FLUSH} m) against one side of the
// alley (a building wall, or the kerb of the sidewalk strip in front of it: all wheels on the asphalt), its mirrors,
// ramp and movers clear of buildings, the alleys' dumpsters, sidewalks, lawns, crossing streets and side alleys, and at least
// ${GAP_MIN.toFixed(1)} m of clear gap beside it to the opposite wall. No runtime map scanning: pick from this list.
export const TRUCK_SPOT_TUNING = {
  truckLen: ${TRUCK_LEN},
  truckWid: ${TRUCK_WID},
  flush: ${FLUSH},
  minGap: ${GAP_MIN},
  wallClear: ${WALL_CLEAR},
};

// x, z: truck centre; yaw: heading (+z forward); wallSide: +1 wall on right of travel / -1 on left;
// gap: clear width between the truck's far side and the opposite wall; w: total wall-to-wall clearance.
export const TRUCK_SPOTS = ${JSON.stringify(kept, null, 2)};
`;
fs.writeFileSync(path.join(ROOT, 'src/moving-truck-spots.js'), out);
console.log(`Edges scanned; found ${spots.length} candidates, kept ${kept.length} spots.`);
const gaps = kept.map((s) => s.gap).sort((a, b) => a - b);
if (gaps.length) console.log(`gap min/median/max: ${gaps[0]} / ${gaps[gaps.length >> 1]} / ${gaps[gaps.length - 1]}`);
console.log('rejections:', Object.entries(faults).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${k} ${v}`).join(' · '));
