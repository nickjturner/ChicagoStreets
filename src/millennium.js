// millennium.js — Millennium Park rebuilt as a raised toy deck (the real park is a roof over rail yards
// and garages): a 1.6 m paved deck inside a clean concrete retaining wall, with wide stair blocks and
// gentle ramps cut into its edges (cars can climb them), and on top, laid out as in the real park:
//   • Crown Fountain (south-west): two glass-block towers either end of a recessed shallow basin, their
//     faces glowing softly after dark
//   • McCormick Tribune Plaza (west, on Michigan Ave): a sunken plaza pad with the glass cafe pavilion —
//     umbrellas and tables spring to fall, the ice rink with skaters from Nov 20 to Jan 31
//   • the giant polished-chrome Chicago hot dog on its stepped plinth (where the Bean is)
//   • Wrigley Square's peristyle (north-west), the Great Lawn under the Pritzker trellis (landmarks.js),
//     Lurie Garden's hedges and planting (south-east), and only a handful of trees
// Everything is static geometry in the shared builder; only the skaters move.
import { Crowd } from './crowd.js';
import * as THREE from 'three';
import { GEO, place } from './builder.js';
import { treeAt, treeRng } from './trees.js';
import { PALETTE } from './materials.js';
import { vehicleMaterial } from './materials.js';
import { SLAB_H, inRing, mulberry32 } from './mapData.js';
import { groundAt } from './terrain.js';
import { person, SKIN, HAIR, OUTFITS } from './easter-eggs.js';
import { chicagoDate } from './time-of-day.js';
import { WINTER, MONTH } from './calendar.js';

export const DECK_Y = 1.6, TERRACE_Y = 3.6;
const BASIN_Y = 1.5;
const C = {
  deck: '#cfc9de', wall: '#b1abc6', coping: '#e2ddeb', granite: '#dcd8e6', granite2: '#d0cbdd', ramp: '#d9cfbd',
  glass: '#e4ecf3', glassLine: '#c9d6e3', basin: '#3a3a48', limestone: '#e4dece', hedge: '#4c7a36', bed: '#6a8f3c',
  ice: '#e3f4fb', board: '#f6f7fb', boardTrim: '#2f5fb8', wood: '#b08458',
};
const SILVER = '#e3e7ef'; // the chrome Chicago dog: one uniform polished silver, like the Bean

const centroid = (ring) => ring.reduce((a, q) => [a[0] + q[0] / ring.length, a[1] + q[1] / ring.length], [0, 0]);
const rect = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
/** Rounded rectangle ring (corner radius r, `seg` facets per corner). */
function roundRect(x0, z0, x1, z1, r, seg = 3) {
  const out = [];
  const corners = [[x1 - r, z0 + r, -Math.PI / 2], [x1 - r, z1 - r, 0], [x0 + r, z1 - r, Math.PI / 2], [x0 + r, z0 + r, Math.PI]];
  for (const [cx, cz, a0] of corners) for (let k = 0; k <= seg; k++) { const a = a0 + (k / seg) * (Math.PI / 2); out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
  return out;
}

/**
 * The Jay Pritzker Pavilion's fixed seating: a rectangle from the stage apron toward the Great Lawn, sunk
 * into the terrace (the hole is cut here, the tiers are built in landmarks.js). A standing pit `pit` deep at
 * the apron, then `tiers` concrete tiers `tier` deep, each with two rows of seats, climbing to the lawn.
 */
export function pritzkerBowl(lm) {
  const pts = lm.outlines?.length ? lm.outlines.flat() : [[lm.x - 46, lm.z - 11], [lm.x + 46, lm.z + 11]];
  const xs = pts.map((p) => p[0]), cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const z0 = Math.max(...pts.map((p) => p[1])) + 14; // the apron (the stage reaches 14 m past the proscenium)
  const pit = 3.5, tier = 4, tiers = 8;
  return { cx, x0: cx - 27, x1: cx + 27, z0, z1: z0 + pit + tier * tiers, pit, tier, tiers };
}

/**
 * Before anything is built: find the park and take the generic lawn / garden / plaza / basin pieces off
 * it (they would poke through the deck). Remembers the real Crown Fountain pool for the rebuild.
 */
export function prepMillennium(map) {
  const park = map.parks.find((p) => p.name === 'Millennium Park');
  if (!park) return null;
  const ring = park.outer.filter((p, i, a) => { const q = a[(i + a.length - 1) % a.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05; });
  const inside = (o) => { const [x, z] = centroid(o); return inRing(x, z, ring); };
  const crown = map.basins?.find((b) => /crown/i.test(b.name ?? '') && inside(b.outer));
  map.parks = map.parks.filter((p) => !inside(p.outer));
  for (const k of ['gardens', 'plazas', 'basins']) if (map[k]) map[k] = map[k].filter((p) => !inside(p.outer));
  const bb = (o) => { const xs = o.map((p) => p[0]), zs = o.map((p) => p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }; };
  map.millennium = { ring, crown: crown ? bb(crown.outer) : null };
  return map.millennium;
}

// --- the deck outline with its stair / ramp notches ------------------------------------------------------
/**
 * Splice rectangular notches into the park outline. Each notch {x, z, w, depth} sits on the outline nearest
 * (x, z), w wide and cut `depth` inward. Returns the new ring, which segments are walls (everything but each
 * notch's inner edge), and the notches with their corner points.
 */
function notchRing(ring, notches) {
  const n = ring.length;
  // start the ring as far from any notch as possible (no notch may wrap past index 0)
  let start = 0, bestD = -1;
  for (let i = 0; i < n; i++) {
    const d = Math.min(...notches.map((N) => Math.hypot(ring[i][0] - N.x, ring[i][1] - N.z)));
    if (d > bestD) { bestD = d; start = i; }
  }
  const R = [...ring.slice(start), ...ring.slice(0, start)];
  const cum = [0];
  for (let i = 0; i < n; i++) { const a = R[i], b = R[(i + 1) % n]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const at = (s) => {
    let i = 0;
    while (i < n - 1 && cum[i + 1] < s) i++;
    const a = R[i], b = R[(i + 1) % n], k = (s - cum[i]) / ((cum[i + 1] - cum[i]) || 1);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  };
  for (const N of notches) {
    let best = null;
    for (let i = 0; i < n; i++) {
      const [ax, az] = R[i], [bx, bz] = R[(i + 1) % n], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((N.x - ax) * dx + (N.z - az) * dz) / L2));
      const d = Math.hypot(N.x - ax - dx * t, N.z - az - dz * t);
      if (!best || d < best.d) best = { d, s: cum[i] + t * Math.sqrt(L2) };
    }
    N.s0 = best.s - N.w / 2;
    N.s1 = best.s + N.w / 2;
    N.A = at(N.s0);
    N.B = at(N.s1);
    const L = Math.hypot(N.B[0] - N.A[0], N.B[1] - N.A[1]) || 1, tx = (N.B[0] - N.A[0]) / L, tz = (N.B[1] - N.A[1]) / L;
    const mx = (N.A[0] + N.B[0]) / 2, mz = (N.A[1] + N.B[1]) / 2;
    const sgn = inRing(mx - tz * 2, mz + tx * 2, ring) ? 1 : -1;
    N.nx = -tz * sgn; N.nz = tx * sgn; // inward
    N.tx = tx; N.tz = tz;
    N.Ai = [N.A[0] + N.nx * N.depth, N.A[1] + N.nz * N.depth];
    N.Bi = [N.B[0] + N.nx * N.depth, N.B[1] + N.nz * N.depth];
    N.mouth = [mx, mz];
    N.back = [mx + N.nx * N.depth, mz + N.nz * N.depth];
  }
  notches.sort((a, b) => a.s0 - b.s0);
  const out = [], wall = [];
  let k = 0;
  for (let i = 0; i < n; i++) {
    const s = cum[i];
    while (k < notches.length && notches[k].s0 <= s) {
      const N = notches[k++];
      out.push(N.A, N.Ai, N.Bi, N.B);
      wall.push(true, false, true, true); // A→Ai side, Ai→Bi inner edge (open), Bi→B side, B→next outline
    }
    if (notches.some((N) => s > N.s0 && s < N.s1)) continue; // inside a notch: dropped
    out.push(R[i]);
    wall.push(true);
  }
  while (k < notches.length) { const N = notches[k++]; out.push(N.A, N.Ai, N.Bi, N.B); wall.push(true, false, true, true); }
  return { ring: out, wall, notches };
}

/** A sweep along a closed ring, on its inside (inside = true) or outside. */
function rimSweep(B, ring, inside, w, y0, y1, color, opts = {}) {
  const [ax, az] = ring[0], [bx, bz] = ring[1], L = Math.hypot(bx - ax, bz - az) || 1;
  const rightIn = inRing((ax + bx) / 2 - ((bz - az) / L) * 0.2, (az + bz) / 2 + ((bx - ax) / L) * 0.2, ring);
  const right = inside === rightIn;
  B.sweep(ring.flat(), true, right ? 0 : -w, right ? w : 0, y0, y1, color, opts);
}

// --- builders -------------------------------------------------------------------------------------------
/**
 * One raised level: the notched ring extruded up to height y, its drive surface, a coping parapet with wall
 * colliders on every wall edge, and stair blocks / ramps (both drivable) in its notches, each climbing from
 * whatever ground its mouth opens onto. `flat` notches are just openings (nothing built in them).
 */
function raise(ctx, ring, notches, y, holes = [], gates = []) { // (gates: [x, z, width] gaps left in its edge wall)
  const { B, world, surface } = ctx;
  const lv = notchRing(ring, notches);
  for (const N of lv.notches) N.y0 = surface.heightAt(N.mouth[0] - N.nx * 0.8, N.mouth[1] - N.nz * 0.8); // (before this level exists)
  const poly = { outer: lv.ring, holes };
  B.extrude(poly, 0, y, C.deck, C.wall, { surface: 'paving' }, {});
  surface.addPolygon(poly, y);
  const R = lv.ring;
  for (let i = 0; i < R.length; i++) {
    if (!lv.wall[i]) continue;
    const [ax, az] = R[i], [bx, bz] = R[(i + 1) % R.length], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    if (L < 0.05) continue;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    let nx = -dz / L, nz = dx / L;
    if (!inRing(mx + nx * 0.3, mz + nz * 0.3, R)) { nx = -nx; nz = -nz; }
    const ux = dx / L, uz = dz / L, runs = [];
    let from = 0;
    for (const [s, w] of gates.map(([x, z, w]) => [(x - ax) * ux + (z - az) * uz, w, Math.abs((z - az) * ux - (x - ax) * uz)]).filter(([s, , off]) => off < 0.5 && s > 0 && s < L).sort((p, q) => p[0] - q[0])) { runs.push([from, s - w / 2]); from = s + w / 2; }
    runs.push([from, L]);
    for (const [s0, s1] of runs) {
      const a = s0 ? s0 : -0.2, b = s1 < L ? s1 : L + 0.2, m = (a + b) / 2, P = (s, o) => [ax + ux * s + nx * o, az + uz * s + nz * o];
      B.obox(ax + ux * m + nx * 0.2, y + 0.27, az + uz * m + nz * 0.2, 0.4, 0.54, b - a, Math.atan2(dx, dz), C.coping);
      world.addPolygon([P(s0, 0), P(s1, 0), P(s1, 0.5), P(s0, 0.5)]);
    }
  }
  for (const N of lv.notches) {
    if (N.flat) continue;
    const y0 = N.y0, rise = y - y0, rot = Math.atan2(N.nx, N.nz);
    if (N.stair) {
      const steps = Math.max(5, Math.round(rise / 0.22)), run = N.depth / steps;
      for (let k = 0; k < steps; k++) {
        const top = y0 + ((k + 1) / steps) * rise, d = (k + 0.5) * run;
        B.obox(N.mouth[0] + N.nx * d, top / 2, N.mouth[1] + N.nz * d, N.w, top, run + 0.02, rot, k % 2 ? C.granite : C.granite2);
      }
      for (const sd of [-1, 1]) { // handrails
        const ex = N.tx * sd * (N.w / 2 - 0.25), ez = N.tz * sd * (N.w / 2 - 0.25);
        B.beam(N.mouth[0] + ex, y0 + 0.95, N.mouth[1] + ez, N.back[0] + ex, y + 0.95, N.back[1] + ez, 0.1, '#8d93a6', { cast: false });
        for (const f of [0.05, 0.95]) B.beam(N.mouth[0] + ex + N.nx * N.depth * f, y0 + rise * f, N.mouth[1] + ez + N.nz * N.depth * f, N.mouth[0] + ex + N.nx * N.depth * f, y0 + rise * f + 0.95, N.mouth[1] + ez + N.nz * N.depth * f, 0.1, '#8d93a6', { cast: false });
      }
    } else {
      const P = (p, h) => [p[0], h, p[1]];
      B.face(P(N.A, y0 + 0.01), P(N.B, y0 + 0.01), P(N.Bi, y), P(N.Ai, y), [-N.nx * rise / N.depth, 1, -N.nz * rise / N.depth], C.ramp, { cast: false });
      for (let k = 1; k < 4; k++) { // painted chevrons up the ramp
        const f = k / 4.2, h = y0 + rise * f + 0.02, cx = N.mouth[0] + N.nx * N.depth * f, cz = N.mouth[1] + N.nz * N.depth * f;
        for (const sd of [-1, 1]) B.beam(cx + N.tx * sd * 1.6, h, cz + N.tz * sd * 1.6, cx + N.nx * 1.4, h + rise * 1.4 / N.depth, cz + N.nz * 1.4, 0.32, '#f2efe6', { cast: false });
      }
    }
    surface.addSlope(N.mouth[0], N.mouth[1], N.back[0], N.back[1], N.w / 2, y0, y);
  }
  return lv;
}

export function buildMillennium(ctx) {
  const mp = ctx.map.millennium;
  if (!mp) return null;
  const { B, keepClear } = ctx;
  keepClear.push({ poly: mp.ring }); // no generic trees, lamps or props on the deck

  // 1) the main deck (1.6 m): stair blocks on Michigan Ave, Randolph and towards Grant Park, gentle car ramps
  // from Randolph, Columbus Dr and Monroe, and McCormick Tribune Plaza left open at street level on Michigan
  const cb = mp.crown ?? { x0: 201, x1: 214, z0: 439, z1: 507 };
  const basin = { x0: cb.x0 - 1, x1: cb.x1 + 1, z0: cb.z0 - 1, z1: cb.z1 + 1 };
  const deck = raise(ctx, mp.ring, [
    { x: 177, z: 277, w: 16, depth: 5.6, stair: true }, // Michigan Ave at Washington
    { x: 177.3, z: 341, w: 90, depth: 48, flat: true }, // McCormick Tribune Plaza: street level, open to Michigan Ave
    { x: 178, z: 397, w: 10, depth: 5.6, stair: true }, // Michigan Ave at Madison
    { x: 215, z: 166, w: 16, depth: 5.6, stair: true }, // Randolph, by the peristyle
    { x: 292, z: 171, w: 10, depth: 15 }, // ramp from Randolph
    { x: 443, z: 282, w: 10, depth: 15 }, // ramp from Columbus Dr
    { x: 431.5, z: 472, w: 14, depth: 5.6, stair: true }, // Columbus Dr, into Lurie Garden
    { x: 262, z: 531, w: 10, depth: 15 }, // ramp from Monroe
    { x: 404, z: 527, w: 14, depth: 5.6, stair: true }, // Monroe, Lurie Garden corner
  ], DECK_Y, [rect(basin.x0, basin.z0, basin.x1, basin.z1)]);
  rimSweep(B, deck.ring, false, 0.12, SLAB_H, SLAB_H + 0.35, '#9d97b4', { cast: false }); // the wall's darker plinth course

  // 2) the upper terrace (3.6 m) — the Chicago dog's plaza and the Pritzker precinct, on the garage roof,
  // overlooking the rink: grand stairs down to the rink, stairs and ramps down to the deck. The Pritzker's
  // fixed seating sits in a hole cut down to the deck (landmarks.js steps its tiers up out of it).
  const pl = ctx.map.landmarks?.find((l) => l.kind === 'pritzker'), bowl = pl && pritzkerBowl(pl);
  raise(ctx, [[224, 296], [300, 296], [300, 236], [418, 236], [418, 430], [224, 430]], [
    { x: 224, z: 304, w: 10, depth: 9, stair: true }, // down to the rink (north end)
    { x: 224, z: 378, w: 10, depth: 9, stair: true }, // down to the rink (south end)
    { x: 282, z: 296, w: 12, depth: 6, stair: true }, // from the lawns to the north
    { x: 255, z: 430, w: 14, depth: 6, stair: true }, // from the Crown Fountain side
    { x: 304, z: 430, w: 10, depth: 16 }, // car ramp from the south lawn
    { x: 418, z: 282, w: 10, depth: 16 }, // car ramp from Columbus Dr
  ], TERRACE_Y, bowl ? [rect(bowl.x0, bowl.z0, bowl.x1, bowl.z1)] : [], ctx.map.maggieDaley ? [[418, 411.2, 6.6]] : []); // (the gap: onto the footbridge over Columbus, maggie-daley.js)

  const pad = deck.notches.find((N) => N.flat);
  lawns(ctx);
  plaza(ctx, pad);
  crownFountain(ctx, basin, cb);
  chicagoDog(ctx, 247, 340);
  peristyle(ctx, 199, 191);
  lurieGarden(ctx);
  trees(ctx);
  return deck;
}

/** Flush lawn panels with a stone edge (each on whichever level it sits). */
function lawns({ B, map, surface }) {
  const panels = [
    roundRect(186, 178, 244, 262, 6), // Wrigley Square
    roundRect(254, 192, 296, 290, 4),
    roundRect(232, 434, 312, 514, 5), // the south lawn
    roundRect(421, 180, 435, 268, 3), // along Columbus Dr
    roundRect(421, 298, 434, 424, 3),
    roundRect(268, 306, 298, 388, 4), // on the terrace, east of the chrome dog
    roundRect(182, 412, 196, 526, 3), // along Michigan, beside the Crown Fountain
  ];
  for (const p of panels) {
    const [cx, cz] = centroid(p), y = surface.heightAt(cx, cz);
    map.parks.push({ outer: p, holes: [], deck: true }); // (the minimap paints them green; the tree scatter stays off the deck)
    B.extrude({ outer: p, holes: [] }, y, y + 0.06, PALETTE.grass, PALETTE.grass, { cast: false, surface: 'lawn' }, { cast: false });
    rimSweep(B, p, false, 0.3, y, y + 0.1, C.coping, { cast: false });
  }
}

const season = (() => {
  const q = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  if (q.has('rink')) return q.get('rink') !== '0';
  const d = chicagoDate(), month = MONTH, day = Number(q.get('day')) || d.day; // (MONTH: ?month= or the debug panel's)
  return (month === 11 && day >= 20) || month === 12 || month === 1; // McCormick Tribune Ice Rink: Nov 20 – Jan 31
})();

/**
 * McCormick Tribune Plaza at street level, walled by the deck to the north and south and by the terrace to
 * the east — where the cafe's glass front faces the ice (the patio's tables and umbrellas spring to fall).
 */
function plaza(ctx, N) {
  const { B, world } = ctx;
  const y = SLAB_H;
  B.extrude({ outer: [N.A, N.Ai, N.Bi, N.B], holes: [] }, y, y + 0.03, C.granite, C.granite, { cast: false, surface: 'paving' }, { cast: false });
  // the cafe (Park Grill): a long glass front set into the terrace wall, a canopy over it, the terrace above
  const x1 = 224.2, x0 = 216.5, z0 = 314, z1 = 368;
  B.box(x0, y, z0, x1, y + 3.0, z1, '#a9c4d6');
  for (let z = z0; z <= z1 + 0.01; z += 3) B.box(x0 - 0.08, y, z - 0.12, x0 + 0.05, y + 3.0, z + 0.12, '#e9edf3', { cast: false }); // mullions
  B.box(x0 - 1.4, y + 3.0, z0 - 0.4, x1, y + 3.3, z1 + 0.4, '#eef0f5'); // canopy
  for (const z of [z0 + 8, (z0 + z1) / 2, z1 - 8]) B.box(x0 - 0.15, y + 0.9, z - 1.2, x0 - 0.05, y + 2.1, z + 1.2, '#2f2a38', { cast: false }); // doors
  world.addBox(x0, z0, x1, z1);
  const area = { x0: 182, x1: 211, z0: 300, z1: 382 };
  if (season) iceRink(ctx, area, y);
  else patio(ctx, area, y);
}

/**
 * The cafe's patio (spring to fall): a dozen-odd tables scattered loosely in front of the glass — a fresh
 * arrangement every visit, not a grid — some under umbrellas, two to four chairs each, turned every which way.
 * Diners' chatter drifts off it (ctx.chatter → street-dining.js chatterLevel → the crowd cue).
 */
function patio({ B, world, chatter }, a, y) {
  const rng = mulberry32((Date.now() ^ 0x5eed) >>> 0);
  const cols = ['#f2c43c', '#2f7fd0', '#e8eaf0', '#c8323c'];
  const placed = [];
  const n = 11 + Math.floor(rng() * 6);
  for (let tries = 0; placed.length < n && tries < 400; tries++) {
    // denser toward the glass (east), thinning out toward Michigan Ave
    const x = a.x1 - 2.6 - (a.x1 - a.x0 - 5.2) * rng() ** 1.4, z = a.z0 + 3 + (a.z1 - a.z0 - 6) * rng();
    if (placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < 5.2)) continue;
    placed.push([x, z]);
    const rot = rng() * Math.PI * 2, chairs = 2 + Math.floor(rng() * 3);
    B.geometry(GEO.cyl8, place(x, y + 0.75, z, 0.8, 0.06, 0.8), '#eeeef4'); // table top
    B.box(x - 0.06, y, z - 0.06, x + 0.06, y + 0.75, z + 0.06, '#8d93a6', { cast: false }); // its stem
    if (rng() < 0.7) { // an umbrella
      B.box(x - 0.06, y + 0.75, z - 0.06, x + 0.06, y + 2.5, z + 0.06, '#8d93a6', { cast: false });
      B.geometry(GEO.pyramid, place(x, y + 2.75, z, 3.4, 0.7, 3.4, rot), cols[Math.floor(rng() * cols.length)]);
    }
    for (let c = 0; c < chairs; c++) {
      const ang = rot + (c / chairs) * Math.PI * 2 + (rng() - 0.5) * 0.4, ox = Math.cos(ang) * 1.1, oz = Math.sin(ang) * 1.1;
      B.box(x + ox - 0.22, y, z + oz - 0.22, x + ox + 0.22, y + 0.45, z + oz + 0.22, '#6d728a', { cast: false });
    }
    world.addCircle(x, z, 1.4);
  }
  chatter?.push({ x: (a.x0 + a.x1) / 2, z: (a.z0 + a.z1) / 2, r0: 18, r1: 70, size: 0.55 }); // a busy park café
}

/** The ice: a rounded slab inside white dasher boards, with a few skaters circling. */
function iceRink(ctx, a, y) {
  const { B, world } = ctx;
  const ring = roundRect(a.x0, a.z0, a.x1, a.z1, 6, 4);
  B.extrude({ outer: ring, holes: [] }, y, y + 0.06, C.ice, C.ice, { cast: false });
  rimSweep(B, ring, false, 0.22, y, y + 0.75, C.board);
  rimSweep(B, ring, false, 0.24, y + 0.12, y + 0.26, C.boardTrim, { cast: false });
  world.addPolygon(ring); // the boards: the skaters' ice is off limits to cars
  // skaters: instanced figures (one draw call per outfit), each with their own speed, orbit, wander and phase,
  // skates on the ice wherever they are (the ice is draped on the ground relief, so each samples its own spot)
  const cx = (a.x0 + a.x1) / 2, cz = (a.z0 + a.z1) / 2, ra = (a.x1 - a.x0) / 2 - 2.6, rb = (a.z1 - a.z0) / 2 - 3.2;
  if (ctx.map.millennium) ctx.map.millennium.rink = { x: cx, z: cz, x0: a.x0, x1: a.x1, z0: a.z0, z1: a.z1 }; // (the tree and the crowd zone go by it)
  const ICE = y + 0.06; // the ice slab's top, above street level
  const rinkTopY = (x, z) => groundAt(x, z) + ICE;
  // (crowd.js people on blades, in winter clothes: their legs push out to the side in turn and their arms swing a
  // little out for balance — the crowd shader's skater — in time with each one's own stride)
  const PER = 12, BLADE = 0.07;
  const rng = mulberry32(1120);
  const agents = [];
  for (let i = 0; i < PER; i++) {
    const k = 0.42 + rng() * 0.55; // orbit size (fraction of the rink)
    agents.push({
      k,
      t: rng() * Math.PI * 2, // where round the rink they start
      v: 2.2 + rng() * 2.4, // cruising speed, m/s
      wa: 0.04 + rng() * 0.08, wf: 1 + Math.floor(rng() * 3), wp: rng() * 6.28, // the path wanders in and out
      ecc: 0.9 + rng() * 0.2, // a rounder or longer ellipse than the next skater
      sf: 0.75 + rng() * 0.5, sp: rng() * 6.28, // stride rate and phase
      h: 0, lean: 0, dir: rng() < 0.85 ? 1 : -1, // a few go the other way round
    });
  }
  const crowd = new Crowd(agents.map(() => ({ x: cx, y: rinkTopY(cx, cz) + BLADE, z: cz, rot: 0 })), mulberry32(1121), { mode: 'stand', season: 'winter', geo: 'skate', kind: 4, name: 'skaters', cull: false }); // (moved here, slot by slot)
  agents.forEach((s, j) => { s.p = crowd.people[j]; });
  const meshes = crowd.meshes;
  for (const m of meshes) m.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, rinkTopY(cx, cz) + 1, cz), Math.hypot(ra, rb) + 3); // they move: cull by the rink
  const group = new THREE.Group();
  group.name = 'ice-skaters';
  group.add(...meshes);
  (ctx.dynamic ??= []).push(group);
  const dummy = new THREE.Object3D();
  dummy.rotation.order = 'YXZ';
  let clock = 0;
  const at = (s, t, out) => { // a point on the skater's own wandering ellipse (written into out[0..1])
    const r = s.k + s.wa * Math.sin(t * s.wf + s.wp);
    out[0] = cx + Math.cos(t) * ra * Math.min(1, r * s.ecc);
    out[1] = cz + Math.sin(t) * rb * Math.min(1, r / s.ecc);
  };
  const p0 = [0, 0], p1 = [0, 0];
  const update = (dt) => {
    clock += dt;
    for (const s of agents) {
      // advance by arc length: angular rate = speed / local radius (so the speed is the skater's own, wherever they are)
      at(s, s.t, p0);
      at(s, s.t + 0.01 * s.dir, p1);
      const step = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 0.01 || 1;
      s.t += ((s.v * dt) / step) * s.dir;
      at(s, s.t, p0);
      at(s, s.t + 0.01 * s.dir, p1);
      const h = Math.atan2(p1[0] - p0[0], p1[1] - p0[1]);
      // lean into the turn (roll from the turn rate × speed), eased; pivot at the blades so they stay on the ice
      let dh = h - s.h;
      dh -= Math.round(dh / (Math.PI * 2)) * Math.PI * 2;
      const turn = dt > 0 ? dh / dt : 0;
      s.lean += (Math.max(-0.3, Math.min(0.3, -turn * s.v * 0.09)) - s.lean) * Math.min(1, dt * 6);
      s.h = h;
      // the stride: a push from side to side and a slight forward bend, in time with each skater's own rhythm
      const ph = clock * s.sf * Math.PI * 2 + s.sp;
      dummy.position.set(p0[0], rinkTopY(p0[0], p0[1]) + BLADE, p0[1]);
      dummy.rotation.set(0.12 + Math.abs(Math.sin(ph)) * 0.05, h, s.lean + Math.sin(ph) * 0.05);
      dummy.updateMatrix();
      s.p.mesh.setMatrixAt(s.p.i, dummy.matrix);
      s.p.mesh.geometry.getAttribute('iAnim').setX(s.p.i, ph); // (the push and the arms' swing)
    }
    for (const m of meshes) { m.instanceMatrix.needsUpdate = true; m.geometry.getAttribute('iAnim').needsUpdate = true; }
  };
  update(0);
  (ctx.animated ??= []).push({ update });
}

/** Plensa's Crown Fountain: glass-block towers at either end of a shallow black-granite basin. */
function crownFountain({ B, world, surface }, basin, cb) {
  const ring = rect(basin.x0, basin.z0, basin.x1, basin.z1);
  B.extrude({ outer: ring, holes: [] }, 0, BASIN_Y, C.basin, C.basin, { cast: false });
  B.box(cb.x0, BASIN_Y, cb.z0, cb.x1, BASIN_Y + 0.03, cb.z1, PALETTE.water, { cast: false }); // the water film
  surface.addPolygon({ outer: ring, holes: [] }, BASIN_Y); // splash straight through
  rimSweep(B, ring, false, 0.7, DECK_Y, DECK_Y + 0.07, C.coping, { cast: false }); // stone coping
  const x = (basin.x0 + basin.x1) / 2, y0 = DECK_Y, H = 15.2, hw = 3.5, hd = 2.5;
  for (const s of [-1, 1]) {
    const tz = s < 0 ? basin.z0 - hd - 0.4 : basin.z1 + hd + 0.4;
    B.box(x - hw, y0, tz - hd, x + hw, y0 + H, tz + hd, C.glass);
    B.box(x - hw - 0.1, y0 + H, tz - hd - 0.1, x + hw + 0.1, y0 + H + 0.25, tz + hd + 0.1, '#d6dde6'); // cap
    // the glass-block grid on the three outer faces
    for (const [fx, fz, nx, nz, w] of [[x - hw - 0.02, tz, -1, 0, hd], [x + hw + 0.02, tz, 1, 0, hd], [x, tz + s * (hd + 0.02), 0, s, hw]]) {
      const ax = nz !== 0 ? 1 : 0, az = nx !== 0 ? 1 : 0; // along-face axis
      for (let t = -w + w / 2; t < w - 0.01; t += w / 2) B.face([fx + ax * (t - 0.05), y0, fz + az * (t - 0.05)], [fx + ax * (t + 0.05), y0, fz + az * (t + 0.05)], [fx + ax * (t + 0.05), y0 + H, fz + az * (t + 0.05)], [fx + ax * (t - 0.05), y0 + H, fz + az * (t - 0.05)], [nx, 0, nz], C.glassLine);
      for (let y = 1.9; y < H; y += 1.9) B.face([fx - ax * w, y0 + y - 0.05, fz - az * w], [fx + ax * w, y0 + y - 0.05, fz + az * w], [fx + ax * w, y0 + y + 0.05, fz + az * w], [fx - ax * w, y0 + y + 0.05, fz - az * w], [nx, 0, nz], C.glassLine);
    }
    // the inner (pool-facing) screen: a giant face, softly glowing after dark
    const fz = tz - s * (hd + 0.03), n = [0, 0, -s];
    // (each feature stands `d` in front of the skin, toward the pool, so the two never fight over one plane)
    const q = (x0, y1, x1, y2, c, lit, d = 0) => {
      const z = fz - s * d;
      B.face([x + x0, y0 + y1, z], [x + x1, y0 + y1, z], [x + x1, y0 + y2, z], [x + x0, y0 + y2, z], n, c, { lit });
    };
    q(-2.9, 2.6, 2.9, 13.8, s < 0 ? '#d9a27c' : '#9a6a4c', s < 0 ? '#f3c29c' : '#c08a66');
    q(-2.9, 12.4, 2.9, 13.8, '#3b2e2a', '#5a4640', 0.01); // hair
    q(-1.7, 9.6, -0.6, 10.4, '#2b2b2e', '#3b3b40', 0.02);
    q(0.6, 9.6, 1.7, 10.4, '#2b2b2e', '#3b3b40', 0.02);
    q(-0.35, 7.4, 0.35, 9.2, s < 0 ? '#c88f6c' : '#86593e', s < 0 ? '#e4b08c' : '#a87452', 0.02); // nose
    q(-0.6, 5.4, 0.6, 6.4, '#5a2a2e', '#7a3a3e', 0.02); // the open mouth
    // ... spouting an arc of water into the pool
    const mz = fz - s * 0.05;
    let px = x, py = y0 + 5.9, pz = mz;
    for (let k = 1; k <= 6 && py > BASIN_Y + 0.06; k++) {
      const ny = Math.max(BASIN_Y + 0.05, y0 + 5.9 + 0.5 * k - 0.34 * k * k), nzz = mz - s * k * 1.4;
      B.beam(px, py, pz, x, ny, nzz, 0.22, PALETTE.glint, { cast: false });
      px = x; py = ny; pz = nzz;
    }
    world.addBox(x - hw, tz - hd, x + hw, tz + hd);
  }
}

/**
 * The polished-chrome Chicago dog, Cloud Gate-sized (~20 m long, ~12 m wide, ~8.5 m tall) and all one silver:
 * the bun and the dog arch up in the middle and come down to the plinth at both ends, like the Bean, the dog a
 * little slimmer than either half of the bun and nestled down in it, one wiggly line of mustard along the top.
 */
function chicagoDog({ B, world, keepClear }, X, Z) {
  const Y0 = TERRACE_Y;
  B.box(X - 13, Y0, Z - 28, X + 13, Y0 + 0.03, Z + 28, C.granite, { cast: false, surface: 'paving' }); // its plaza
  const tiers = [[15, 27], [13.4, 25.4], [11.8, 23.8]];
  tiers.forEach(([w, l], i) => B.box(X - w / 2, Y0 + i * 0.25, Z - l / 2, X + w / 2, Y0 + (i + 1) * 0.25, Z + l / 2, i % 2 ? C.granite2 : C.granite));
  world.addBox(X - 7.5, Z - 13.5, X + 7.5, Z + 13.5);
  keepClear.push({ x: X, z: Z, r: 16 });
  const Y = Y0 + 0.75, HL = 10, RISE = 2.45; // half-length of the bun; how high the middle arches
  const curve = (u) => [Z + u * HL, Y + RISE * (1 - u * u)]; // u: −1 … 1 along the bun (the ends on the plinth)
  /**
   * One smooth tube swept along the curve: an elliptical cross-section (rx × ry, offset ox / oy, rolled about
   * the tube's axis) lofted through `n` stations from u0 to u1, closed with domed ends.
   */
  const tube = (u0, u1, n, rx, ry, ox, oy, roll = 0) => {
    const RAD = 10, CAP = 3, rings = [];
    const station = (u) => {
      const [z, y] = curve(u), [z2, y2] = curve(u + 0.001), L = Math.hypot(z2 - z, y2 - y);
      return { z, y, tz: (z2 - z) / L, ty: (y2 - y) / L };
    };
    const ringAt = (st, scale, push) => {
      const pts = []; // side axis = world x, up axis = (0, tz, −ty) in the y–z plane
      for (let k = 0; k < RAD; k++) {
        const f = (k / RAD) * Math.PI * 2, a = rx * Math.cos(f) * scale, b = ry * Math.sin(f) * scale;
        const sx = a * Math.cos(roll) - b * Math.sin(roll), up = a * Math.sin(roll) + b * Math.cos(roll);
        pts.push([X + ox + sx, st.y + oy + st.tz * up + st.ty * push, st.z - st.ty * up + st.tz * push]); // side · up · along
      }
      return pts;
    };
    const s0 = station(u0), s1 = station(u1), capLen = Math.min(rx, ry) * 0.95;
    for (let c = CAP; c >= 1; c--) { const d = (c / (CAP + 1)) * capLen; rings.push(ringAt(s0, Math.sqrt(1 - (d / capLen) ** 2), -d)); }
    for (let k = 0; k <= n; k++) rings.push(ringAt(station(u0 + ((u1 - u0) * k) / n), 1, 0));
    for (let c = 1; c <= CAP; c++) { const d = (c / (CAP + 1)) * capLen; rings.push(ringAt(s1, Math.sqrt(1 - (d / capLen) ** 2), d)); }
    const tip0 = [X + ox, s0.y + oy - s0.ty * capLen, s0.z - s0.tz * capLen], tip1 = [X + ox, s1.y + oy + s1.ty * capLen, s1.z + s1.tz * capLen];
    const pos = [];
    const tri = (a, b2, c2) => pos.push(...a, ...b2, ...c2);
    for (let r = 0; r < rings.length - 1; r++) for (let k = 0; k < RAD; k++) {
      const a = rings[r][k], b2 = rings[r][(k + 1) % RAD], c2 = rings[r + 1][(k + 1) % RAD], d = rings[r + 1][k];
      tri(a, b2, c2); tri(a, c2, d); // (wound outward)
    }
    for (let k = 0; k < RAD; k++) {
      tri(tip0, rings[0][(k + 1) % RAD], rings[0][k]);
      const L = rings[rings.length - 1];
      tri(tip1, L[k], L[(k + 1) % RAD]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    B.geometry(g, new THREE.Matrix4(), SILVER);
  };
  tube(-1, 1, 14, 4.2, 1.0, 0, 1.0); // the bun's base
  for (const sd of [-1, 1]) tube(-1, 1, 14, 2.5, 2.25, sd * 3.0, 2.0, -sd * 0.35); // the two halves, splayed
  const DR = 1.5, DY = 3.6; // the dog's radius and height in the bun (its top ~0.85 m over the halves')
  tube(-1.15, 1.15, 16, DR, DR, 0, DY); // the dog, poking a little out of both ends
  // one wiggly line of mustard along the top of the dog
  let prev = null;
  for (let k = 0; k <= 40; k++) {
    const u = -1.05 + (k / 40) * 2.1, dx = Math.sin(k / 40 * Math.PI * 6) * 0.7, [z, y] = curve(u);
    const p = [X + dx, y + DY + Math.sqrt(DR * DR - dx * dx) - 0.05, z];
    if (prev) B.beam(prev[0], prev[1], prev[2], p[0], p[1], p[2], 0.55, SILVER, { cast: false });
    prev = p;
  }
}

/** Wrigley Square's Millennium Monument: a semicircle of Doric columns opening onto the lawn. */
function peristyle({ B, world }, X, Z) {
  const R = 10.5, n = 13, y0 = DECK_Y, H = 8.4;
  const face = Math.atan2(215 - X, 221 - Z) + Math.PI; // the open side faces the lawn (south-east)
  const span = Math.PI * 1.05;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = face - span / 2 + (i / (n - 1)) * span, x = X + Math.sin(a) * R, z = Z + Math.cos(a) * R;
    pts.push([x, z, a]);
    B.box(x - 0.75, y0, z - 0.75, x + 0.75, y0 + 0.5, z + 0.75, C.limestone);
    B.geometry(GEO.cyl8, place(x, y0 + 0.5 + H / 2, z, 0.5, H, 0.5), '#ece6d6');
    B.box(x - 0.7, y0 + 0.5 + H, z - 0.7, x + 0.7, y0 + 0.85 + H, z + 0.7, C.limestone);
    world.addCircle(x, z, 0.8);
  }
  for (let i = 1; i < n; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az);
    B.obox((ax + bx) / 2, y0 + H + 1.45, (az + bz) / 2, 1.3, 1.2, L + 1.3, Math.atan2(bx - ax, bz - az), C.limestone);
  }
  B.geometry(GEO.cyl16, place(X, y0 + 0.05, Z, R + 1.4, 0.1, R + 1.4), C.granite, { cast: false }); // the paved half-moon
}

/** Lurie Garden: the tall hedge "shoulder" on two sides, perennial beds either side of the Seam boardwalk. */
function lurieGarden({ B, world, map }) {
  const x0 = 326, x1 = 424, z0 = 436, z1 = 518, y = DECK_Y;
  // the shoulder hedge (north and west sides), with a gap in each for the paths
  for (const [ax, az, bx, bz] of [[x0, z0, 360, z0 + 2.2], [372, z0, x1, z0 + 2.2], [x0, z0, x0 + 2.2, 470], [x0, 482, x0 + 2.2, z1]]) {
    B.box(ax, y, az, bx, y + 3.4, bz, C.hedge);
    B.box(ax + 0.2, y + 3.4, az + 0.2, bx - 0.2, y + 3.7, bz - 0.2, '#5a8a40', { cast: false });
    world.addBox(ax, az, bx, bz); // hedge blocks the car
  }
  // the Seam: a diagonal boardwalk with a strip of water alongside
  const sx0 = 352, sz0 = z0 + 2, sx1 = 400, sz1 = z1;
  const L = Math.hypot(sx1 - sx0, sz1 - sz0), ux = (sx1 - sx0) / L, uz = (sz1 - sz0) / L, rx = uz, rz = -ux;
  B.obox((sx0 + sx1) / 2, y + 0.05, (sz0 + sz1) / 2, 4, 0.1, L, Math.atan2(ux, uz), C.wood, { cast: false });
  B.obox((sx0 + sx1) / 2 + rx * 2.9, y + 0.03, (sz0 + sz1) / 2 + rz * 2.9, 1.6, 0.06, L, Math.atan2(ux, uz), PALETTE.water, { cast: false });
  // two big perennial beds (raised, kerbed), drifts of muted colour (in December–February: dormant under snow)
  const DRIFT = WINTER ? ['#eef0f6', '#e4e7ef', '#d9d2c4', '#eef0f6', '#c9c2b2'] : ['#9b72c8', '#c86f9e', '#e8c45a', '#f0eee8', '#7a9a48'];
  const sideOf = (x, z) => (x - sx0) * rx + (z - sz0) * rz;
  const xd = (z) => sx0 + ((z - sz0) * ux) / uz; // the boardwalk's centre line
  const za = z0 + 4.5, zb = z1 - 3;
  for (const side of [-1, 1]) {
    const ring = side < 0
      ? [[x0 + 4.5, za], [xd(za) - 3.4, za], [xd(zb) - 3.4, zb], [x0 + 4.5, zb]]
      : [[xd(za) + 5.4, za], [x1 - 3, za], [x1 - 3, zb], [xd(zb) + 5.4, zb]];
    B.extrude({ outer: ring, holes: [] }, y, y + 0.35, WINTER ? '#e6e9f1' : C.bed, '#c9bfa8');
    world.addPolygon(ring); // kerbed garden bed stays solid
    map.parks.push({ outer: ring, holes: [], deck: true });
    // long soft drifts of perennials laid roughly along the boardwalk (not a grid)
    const xs = ring.map((p) => p[0]), zs = ring.map((p) => p[1]), rot = Math.atan2(ux, uz);
    let k = 0;
    for (let z = Math.min(...zs) + 5; z < Math.max(...zs) - 4; z += 7.5) for (let x = Math.min(...xs) + 6; x < Math.max(...xs) - 5; x += 12) {
      const h = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453, r = h - Math.floor(h); // stable hash
      const px = x + (r - 0.5) * 6, pz = z + (r - 0.5) * 3;
      if (!inRing(px, pz, ring) || Math.abs(sideOf(px, pz)) < 5) continue;
      const len = 8 + r * 9, wid = 2.4 + ((r * 7) % 1) * 2;
      const ex = Math.sin(rot) * len / 2, ez = Math.cos(rot) * len / 2;
      if (!inRing(px - ex, pz - ez, ring) || !inRing(px + ex, pz + ez, ring)) continue;
      B.obox(px, y + 0.5, pz, wid, 0.3, len, rot + (r - 0.5) * 0.5, DRIFT[k++ % DRIFT.length], { cast: false });
      if (k % 2 === 0) B.geometry(GEO.ico, place(px + 2.5, y + 0.95, pz, 1.1, 0.75, 1.1, k), WINTER ? '#b9b19c' : '#5f8a3a'); // (winter: dry seed heads)
    }
  }
}

/** Only a handful of trees (the real park is full of them): small groves along the edges and lawns. */
function trees({ B, world, surface }) {
  const spots = [
    [236, 192], [239, 216], [235, 240], [240, 256], // Wrigley Square's east side
    [262, 190], [292, 198], [268, 238], [292, 252], [272, 282], [292, 279],
    [236, 404], [258, 410], [281, 404], [303, 410], [191, 414], // the promenade south of the plaza
    [242, 446], [264, 470], [292, 448], [305, 496], [251, 505], [283, 506], // the south lawn
    [424, 190], [424, 214], [424, 238], [424, 262], [423, 330], [423, 354], // along Columbus
    [190, 520], [228, 522],
  ];
  spots.forEach(([x, z], i) => {
    treeAt(B, x, z, surface.heightAt(x, z), treeRng(i + 1));
    world.addCircle(x, z, 0.4);
  });
}
