// find-moving-truck-spots.js — offline analysis (run with `node scripts/find-moving-truck-spots.js`).
// Scans the baked map's alleys and narrow side streets and the actual building footprints to find every
// straight stretch where a box truck can park flush against one building wall and leave at least one full
// car-width gap to the opposite wall. Writes the verified static spot list to src/moving-truck-spots.js so
// the game does no map-load scanning at runtime.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/chicago-loop.json'), 'utf8'));

// Must match the runtime tuning defaults in moving-truck.js (spot analysis is done to these figures).
const TRUCK_LEN = 7.2; // m, box truck length
const TRUCK_WID = 2.45; // m, box truck width
const FLUSH = 0.22; // m from the truck's wall-side flank to the wall
const GAP_MIN = 3.0; // m of clear passable width beside the truck (a car is ~2.4 m wide)
const LEN_MARGIN = 0.8; // m of straight, clear alley beyond each end of the truck
const WALL_CLEAR = 0.16; // m minimum clear of every building footprint

// --- geometry helpers -----------------------------------------------------------------------------
function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function distToSeg(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}
function pointInPoly(x, z, poly) {
  if (!inRing(x, z, poly.outer)) return false;
  for (const h of poly.holes ?? []) if (inRing(x, z, h)) return false;
  return true;
}

// Building footprints with bounding boxes (used both for containment and nearest-wall distances).
const BUILDINGS = (DATA.buildings ?? []).map((b) => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of b.o) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { o: b.o, x0, x1, z0, z1, H: b.H ?? 10 };
});

// A uniform grid over building footprints so nearest-wall queries stay fast.
const CELL = 40;
const grid = new Map();
const cellKey = (cx, cz) => cx * 100003 + cz;
for (let bi = 0; bi < BUILDINGS.length; bi++) {
  const b = BUILDINGS[bi];
  const cx0 = Math.floor((b.x0 - 12) / CELL), cx1 = Math.floor((b.x1 + 12) / CELL);
  const cz0 = Math.floor((b.z0 - 12) / CELL), cz1 = Math.floor((b.z1 + 12) / CELL);
  for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
    const k = cellKey(cx, cz);
    let arr = grid.get(k);
    if (!arr) grid.set(k, (arr = []));
    arr.push(bi);
  }
}
function nearbyBuildings(x, z) {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), out = new Set();
  for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iz = cz - 1; iz <= cz + 1; iz++) {
    const arr = grid.get(cellKey(ix, iz));
    if (arr) for (const bi of arr) out.add(bi);
  }
  return out;
}
/** Signed clearance at (x, z) from the nearest building footprint: negative inside, positive outside. */
function wallClearance(x, z) {
  let best = Infinity;
  for (const bi of nearbyBuildings(x, z)) {
    const b = BUILDINGS[bi];
    if (x < b.x0 - best || x > b.x1 + best || z < b.z0 - best || z > b.z1 + best) continue;
    let inside = inRing(x, z, b.o);
    for (let i = 0, j = b.o.length - 1; i < b.o.length; j = i++) {
      const d = distToSeg(x, z, b.o[j][0], b.o[j][1], b.o[i][0], b.o[i][1]);
      if (d < best) best = d;
    }
    if (inside) best = Math.min(best, 0); // inside counts as blocked
  }
  return best;
}

/** Nearest building wall hit along a ray from (x, z) in unit direction (dx, dz), up to maxDist. */
function rayWall(x, z, dx, dz, maxDist = 60) {
  let best = maxDist, bestBi = -1;
  const ex = x + dx * maxDist, ez = z + dz * maxDist;
  const minX = Math.min(x, ex) - 1, maxX = Math.max(x, ex) + 1, minZ = Math.min(z, ez) - 1, maxZ = Math.max(z, ez) + 1;
  const seen = new Set();
  const cells = Math.max(1, Math.ceil((maxDist * 2) / CELL));
  const c0x = Math.floor(minX / CELL), c1x = Math.floor(maxX / CELL), c0z = Math.floor(minZ / CELL), c1z = Math.floor(maxZ / CELL);
  for (let cx = c0x; cx <= c1x; cx++) for (let cz = c0z; cz <= c1z; cz++) {
    const arr = grid.get(cellKey(cx, cz));
    if (arr) for (const bi of arr) seen.add(bi);
  }
  for (const bi of seen) {
    const b = BUILDINGS[bi];
    if (b.x1 < minX || b.x0 > maxX || b.z1 < minZ || b.z0 > maxZ) continue;
    const o = b.o;
    for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
      const ax = o[j][0], az = o[j][1], bx = o[i][0], bz = o[i][1];
      if (Math.max(ax, bx) < minX || Math.min(ax, bx) > maxX || Math.max(az, bz) < minZ || Math.min(az, bz) > maxZ) continue;
      const sx = bx - ax, sz = bz - az;
      const den = dx * sz - dz * sx;
      if (Math.abs(den) < 1e-9) continue;
      const px = ax - x, pz = az - z;
      const t = (px * sz - pz * sx) / den; // distance along the ray
      const u = (px * dz - pz * dx) / den; // position along the wall segment
      if (t > 0.05 && t < best && u >= 0 && u <= 1) { best = t; bestBi = bi; }
    }
  }
  return bestBi >= 0 ? { dist: best, bi: bestBi } : null;
}

// --- candidate edges ------------------------------------------------------------------------------
const BAD_NAME = /garage|taxi|drop off|entrance|exit|parking|ramp|driveway|access|dock/i;
const isAlley = (e) => e.cls === 'service' && e.w <= 7 && !BAD_NAME.test(e.name ?? '');
// Narrow side streets: a street at most 6.5 m wide (kerb to kerb), not a ramp, link or wide arterial.
const NARROW = new Set(['residential', 'tertiary', 'unclassified', 'living_street']);
const isNarrowStreet = (e) => NARROW.has(e.cls ?? '') && e.w <= 6.5 && !BAD_NAME.test(e.name ?? '');
const MAX_CLEAR = 12; // m: building to building — past this it is not a tucked-away alley slot
const MAX_GAP = 6.5; // m: keep the side squeeze car-width-ish, not a wide open lot

function edgeLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
}
function sampleAt(pts, s) {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const l = Math.hypot(bx - ax, bz - az);
    if (acc + l >= s || i === pts.length - 1) {
      const t = l > 1e-6 ? Math.max(0, Math.min(1, (s - acc) / l)) : 0;
      const dx = (bx - ax) / (l || 1), dz = (bz - az) / (l || 1);
      return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx, dz, seg: i };
    }
    acc += l;
  }
  const p = pts[pts.length - 1];
  return { x: p[0], z: p[1], dx: 0, dz: 1, seg: pts.length - 1 };
}

const spots = [];
const seenKeys = new Set();

for (const e of DATA.edges) {
  const alley = isAlley(e), street = isNarrowStreet(e);
  if (!alley && !street) continue;
  if (e.br) continue;
  if ((e.lvl ?? 0) !== 0) continue;
  // Keep inside the model, clear of the boundary freight line (the runtime BOUNDARY_CLEAR is 130 m).
  const bnd = DATA.bounds;
  if (e.pts.some(([x, z]) => Math.min(x - bnd.minX, bnd.maxX - x, z - bnd.minZ, bnd.maxZ - z) < 140)) continue;
  const pts = e.pts;
  const L = edgeLength(pts);
  const half = TRUCK_LEN / 2 + LEN_MARGIN;
  if (L < half * 2 + 0.5) continue;
  const nodeA = DATA.nodes[e.a], nodeB = DATA.nodes[e.b];
  // Keep clear of junctions so the truck is not standing in a crossing street.
  const startS = Math.max(half + 0.5, (nodeA?.clear ?? 0) + 2);
  const endS = Math.min(L - half - 0.5, L - (nodeB?.clear ?? 0) - 2);
  if (endS <= startS) continue;

  for (let s = startS; s <= endS; s += 1.0) {
    const p = sampleAt(pts, s);
    // Completely straight over the truck length + margin (no sharp bends in the middle).
    const pA = sampleAt(pts, s - TRUCK_LEN / 2), pB = sampleAt(pts, s + TRUCK_LEN / 2);
    const dot = pA.dx * pB.dx + pA.dz * pB.dz;
    if (dot < 0.965) continue; // > ~15 deg bend: skip
    const tx = p.dx, tz = p.dz;
    const rx = tz, rz = -tx; // right-hand perpendicular (in x,z with +z south)

    for (const wallSide of [1, -1]) { // +1: hug the wall on the right of travel, -1: left
      const wn = [rx * wallSide, rz * wallSide];
      const on = [-rx * wallSide, -rz * wallSide];
      // Ray to the wall on both sides from the centreline.
      const wHit = rayWall(p.x, p.z, wn[0], wn[1], 16);
      if (!wHit) continue;
      const dWall = wHit.dist;
      if (dWall < TRUCK_WID / 2 + FLUSH + 0.05) continue; // centreline too close to the wall
      // Truck axis offset from the centreline toward the wall: wall-side flank FLUSH off the wall.
      const off = dWall - FLUSH - TRUCK_WID / 2;
      const tx0 = p.x + wn[0] * off, tz0 = p.z + wn[1] * off;

      // Truck axis must be straight along the edge and the whole box clear of buildings.
      let ok = true;
      for (let ls = -TRUCK_LEN / 2; ls <= TRUCK_LEN / 2 + 0.01 && ok; ls += 0.6) {
        const q = sampleAt(pts, s + ls);
        // Distance of this edge sample from the truck axis line (account for curvature).
        const along = (q.x - p.x) * tx + (q.z - p.z) * tz;
        const px = p.x + tx * ls, pz = p.z + tz * ls;
        const cxp = tx0 + tx * ls, czp = tz0 + tz * ls;
        // Check the truck rectangle at this cross-section: centre and both flanks.
        for (const sideOff of [0, -TRUCK_WID / 2, TRUCK_WID / 2]) {
          const sx = cxp + wn[0] * (sideOff + (p.x - tx0) * wn[0] + (p.z - tz0) * wn[1]) * 0; // (axis is parallel)
          const ptX = cxp + wn[0] * sideOff, ptZ = czp + wn[1] * sideOff;
          if (wallClearance(ptX, ptZ) < WALL_CLEAR) { ok = false; break; }
        }
      }
      if (!ok) continue;

      // Measure the clear gap from the truck's opposite flank to the opposite building wall along the whole length.
      let gap = Infinity;
      for (let ls = -TRUCK_LEN / 2; ls <= TRUCK_LEN / 2 + 0.01; ls += 0.6) {
        const cxp = tx0 + tx * ls + on[0] * (TRUCK_WID / 2);
        const czp = tz0 + tz * ls + on[1] * (TRUCK_WID / 2);
        const hit = rayWall(cxp, czp, on[0], on[1], 20);
        const g = hit ? hit.dist : 20;
        if (g < gap) gap = g;
      }
      if (gap < GAP_MIN || gap > MAX_GAP) continue;

      // Keep the gap itself clear of buildings along its length (no corner poking in).
      let gapOk = true;
      for (let ls = -TRUCK_LEN / 2; ls <= TRUCK_LEN / 2 + 0.01 && gapOk; ls += 0.9) {
        for (let go = 0.5; go < gap - 0.2; go += 0.7) {
          const gx = tx0 + tx * ls + on[0] * (TRUCK_WID / 2 + go);
          const gz = tz0 + tz * ls + on[1] * (TRUCK_WID / 2 + go);
          if (wallClearance(gx, gz) < 0.3) { gapOk = false; break; }
        }
      }
      if (!gapOk) continue;

      // Keep clear of the map boundary / freight line (runtime also checks, but keep the list clean).
      if (DATA.freight?.wallDist?.(p.x, p.z) < 130) continue;

      const oppWall = rayWall(p.x, p.z, on[0], on[1], 30)?.dist;
      const clearW = dWall + (oppWall ?? gap + TRUCK_WID + FLUSH);
      if (!oppWall || clearW > MAX_CLEAR) continue; // both walls close: a tucked-away alley slot

      const key = `${Math.round(p.x / 4)}|${Math.round(p.z / 4)}|${wallSide}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      spots.push({
        x: +tx0.toFixed(2), z: +tz0.toFixed(2), // truck centre
        yaw: +Math.atan2(tx, tz).toFixed(4), // truck heading (local +z along travel)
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

// Sort into a deterministic list (north-to-south, west-to-east) and drop near-duplicates along one alley.
spots.sort((a, b) => a.z - b.z || a.x - b.x);
const kept = [];
for (const sp of spots) {
  if (kept.some((k) => Math.hypot(k.x - sp.x, k.z - sp.z) < 14)) continue;
  kept.push(sp);
}

const out = `// moving-truck-spots.js — PRE-MAPPED valid alley spots for the U-Haul style Moving Truck RTE.
// Generated offline by scripts/find-moving-truck-spots.js from public/chicago-loop.json: building
// footprints were measured on both sides of every alley / narrow side street. Every entry has at least
// ${GAP_MIN.toFixed(1)} m clear gap beside a ${TRUCK_WID.toFixed(2)} m wide × ${TRUCK_LEN.toFixed(1)} m long truck parked flush
// (${FLUSH} m) against the designated building wall. No runtime map scanning: pick from this list.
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
const gaps = kept.map((s) => s.gap);
if (gaps.length) console.log(`gap min/median/max: ${Math.min(...gaps)} / ${gaps.sort((a, b) => a - b)[gaps.length >> 1]} / ${gaps[gaps.length - 1]}`);
console.log('by cls/edge:', [...new Set(kept.map((s) => `${s.cls}:${s.edge}`))].slice(0, 30).join(', '));
