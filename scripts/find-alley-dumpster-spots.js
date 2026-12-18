// find-alley-dumpster-spots.js — offline analysis (run with `node scripts/find-alley-dumpster-spots.js` after a map
// re-bake, then find-moving-truck-spots.js: the truck spots keep clear of these bins). Picks where the alleys' steel
// dumpsters stand (src/alley-dumpsters.js): back to a building wall with its lids hinged on the wall side, long side
// along it, on the alley's asphalt (or wholly up on a sidewalk strip deep enough to hold it — never astride a kerb),
// with a car's room left to get by in front of it, clear of the alley's mouths and side alleys.
// About half the alleys get one or two, a seeded pick so a re-run gives the same list. Writes
// src/alley-dumpster-spots.js.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, SOLID, SLAB, GREEN, WATER, LOW, EDGES, WAYS, STREETS, edgeLength, sampleAt, isAlley, inside, seeded } from './alley-geometry.js';

const BIN = { L: 1.96, D: 1.2 }; // (dumpster.js BIN: length along the wall, depth out from it)
const BACK = 0.15; // m from its back to the wall (or the kerb it stands against)
const PASS = 3.0; // m left clear in front of it to the opposite wall: a car (2.3 m) gets by
const MOUTH = 7; // m from any street's carriageway: not out at the alley's mouth, where the street can see it
const SPACING = 28; // m between two bins down one alley
const PER = 55; // m of usable alley per bin
const SHARE = 0.55; // of the alleys get any
const BOUNDARY = 135; // m in from the map edge

/** Own edge + its straight-on continuations at plain bends: a bin may stand in their corridor, not a side alley's. */
const deg = new Map();
for (const o of EDGES) for (const n of [o.a, o.b]) deg.set(n, (deg.get(n) ?? 0) + 1);
function ownWays(ei) {
  const e = EDGES[ei], own = new Set([ei]);
  for (const n of [e.a, e.b]) if ((deg.get(n) ?? 0) <= 2) EDGES.forEach((o, j) => { if (j !== ei && (o.a === n || o.b === n)) own.add(j); });
  return own;
}

/** A bin at (cx, cz), long side along (hx, hz), its back toward (nx, nz): where it stands, or why it can't. */
function place(cx, cz, hx, hz, nx, nz, own) {
  let slab = null;
  for (const a of [-BIN.L / 2, 0, BIN.L / 2]) for (const b of [-BIN.D / 2, 0, BIN.D / 2]) {
    const x = cx + hx * a + nx * b, z = cz + hz * a + nz * b;
    if (SOLID.clearance(x, z, 2) < 0.08) return 'building';
    const on = SLAB.contains(x, z);
    if (slab === null) slab = on;
    else if (slab !== on) return 'kerb'; // astride a kerb
    if (GREEN.contains(x, z) || WATER.contains(x, z)) return 'lawn';
    if (LOW.contains(x, z)) return 'overhang';
    if (WAYS.hit(x, z, 1.0, own) >= 0) return 'side alley';
    if (!inside(x, z, BOUNDARY)) return 'boundary';
  }
  // not out at the mouth: well back from every street's carriageway
  for (const a of [-BIN.L / 2, BIN.L / 2]) {
    const x = cx + hx * a, z = cz + hz * a;
    for (let k = 0; k < 8; k++) {
      const t = (k / 8) * Math.PI * 2, px = x + Math.cos(t) * MOUTH, pz = z + Math.sin(t) * MOUTH;
      const hit = WAYS.hit(px, pz, 0, own);
      if (hit >= 0 && STREETS.has(hit)) return 'mouth';
    }
  }
  // a car's room in front of it, all along it, to the opposite wall
  for (const a of [-BIN.L / 2 + 0.1, 0, BIN.L / 2 - 0.1]) {
    const fx = cx + hx * a - nx * (BIN.D / 2), fz = cz + hz * a - nz * (BIN.D / 2);
    if (SOLID.ray(fx, fz, -nx, -nz, 20) < PASS) return 'no room';
    for (let o = 0.3; o < PASS - 0.2; o += 0.6) if (SOLID.clearance(fx - nx * o, fz - nz * o, 1) < 0.15) return 'no room';
  }
  return { slab };
}

const rand = seeded(20261218);
const faults = {};
const bins = [];
for (const [ei, e] of EDGES.entries()) {
  if (!isAlley(e)) continue;
  const L = edgeLength(e.pts);
  if (L < 14) continue;
  const own = ownWays(ei), cands = [];
  for (let s = 3; s <= L - 3; s += 1) {
    const p = sampleAt(e.pts, s);
    if (SLAB.contains(p.x, p.z)) continue;
    const pa = sampleAt(e.pts, s - 1.5), pb = sampleAt(e.pts, s + 1.5);
    if (pa.dx * pb.dx + pa.dz * pb.dz < 0.97) continue; // on a bend
    const hx = p.dx, hz = p.dz;
    for (const side of [1, -1]) {
      const nx = hz * side, nz = -hx * side; // toward that side's wall
      const wall = SOLID.ray(p.x, p.z, nx, nz, 9);
      if (!(wall < 9)) continue;
      // the wall runs on behind the whole bin (not a corner or a gap between two buildings)
      const ends = [-BIN.L / 2 - 0.2, BIN.L / 2 + 0.2].map((a) => SOLID.ray(p.x + hx * a, p.z + hz * a, nx, nz, 9));
      if (ends.some((d) => !(Math.abs(d - wall) < 0.35))) { faults.wall = (faults.wall ?? 0) + 1; continue; }
      // against the wall: on a sidewalk strip deep enough to hold it, else on the asphalt against its kerb
      const kerb = SLAB.ray(p.x, p.z, nx, nz, 9), strip = wall - kerb;
      const back = kerb < wall && strip < BIN.D + BACK + 0.25 ? kerb : wall;
      const d = back - BACK - BIN.D / 2;
      if (d < 0.2) { faults.narrow = (faults.narrow ?? 0) + 1; continue; }
      const cx = p.x + nx * d, cz = p.z + nz * d, r = place(cx, cz, hx, hz, nx, nz, own);
      if (typeof r === 'string') { faults[r] = (faults[r] ?? 0) + 1; continue; }
      // facing the alley: DumpsterStop's front is street · (its right of travel)
      const yaw = Math.atan2(hx, hz), street = -(nx * hz - nz * hx) > 0 ? 1 : -1;
      cands.push({ ei, s, side, x: +cx.toFixed(2), z: +cz.toFixed(2), yaw: +yaw.toFixed(4), street, slab: r.slab ? 1 : 0 });
    }
  }
  if (!cands.length || rand() > SHARE) continue;
  // one or two (more down a long one), spaced out, at seeded places along it
  const usable = cands[cands.length - 1].s - cands[0].s;
  const want = Math.max(1, Math.min(3, Math.round(usable / PER)));
  const order = cands.map((c) => ({ c, k: rand() })).sort((a, b) => a.k - b.k).map((q) => q.c);
  const mine = [];
  for (const c of order) {
    if (mine.length >= want) break;
    if (mine.some((m) => Math.abs(m.s - c.s) < SPACING) || bins.some((b) => Math.hypot(b.x - c.x, b.z - c.z) < 14)) continue;
    mine.push(c);
  }
  bins.push(...mine);
}
bins.sort((a, b) => a.z - b.z || a.x - b.x);
const list = bins.map(({ x, z, yaw, street, slab }) => ({ x, z, yaw, street, ...(slab ? { slab } : {}) }));

const out = `// alley-dumpster-spots.js — where the alleys' steel dumpsters stand (src/alley-dumpsters.js).
// Generated offline by scripts/find-alley-dumpster-spots.js from public/chicago-loop.json (re-run it after a map
// re-bake, before find-moving-truck-spots.js): back to a building wall, long side along it, on the asphalt (slab: 1 =
// wholly up on a sidewalk strip), ${PASS} m left in front to get by, clear of the alleys' mouths and side alleys.
// x, z: its middle; yaw: along the wall; street: DumpsterStop's front side (+1: its root's +x).
export const ALLEY_BINS = ${JSON.stringify(list)};
`;
fs.writeFileSync(path.join(ROOT, 'src/alley-dumpster-spots.js'), out);
const alleys = EDGES.filter(isAlley).length;
console.log(`alley dumpsters: ${list.length} (${list.filter((b) => b.slab).length} up on a sidewalk strip) down ${new Set(bins.map((b) => b.ei)).size} of ${alleys} alley edges`);
console.log('rejections:', Object.entries(faults).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' · '));
