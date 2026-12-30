// intl-school.js — the British International School of Chicago's South Loop campus (161 W 9th St): the block between
// 9th and 10th from Wells to the alley (user, 2026-12-30), laid out from OSM and an aerial:
//   • the school: three storeys over the block's east half in pale precast, its doors under a canopy on 9th, and on its
//     roof a garden (the Roosevelt Collection's rooftop park): an oval lawn in a keyhole of walks round a planted bed,
//     a loop walk round both through more beds and small trees, a shade pavilion at the north-west corner over the stair
//     up from 9th, a little fenced dog run at the north-east, the building's plant in a strip down the east side;
//   • its soccer pitch along Wells: artificial turf (green all year), small-sided markings, goals at the north and south
//     ends — the long axis runs north–south, a degree off true like the street grid here —, a low black rail round it
//     (user: no floodlights, no bleachers, the fence down to its bottom rail) with a gap on 9th and one by the school.
// The bake mapped the rooftop park and the pitch as lawns at street level. They stay in map.parks flagged `phantom`:
// nothing draws them, but the park tree scatter still takes its draws for them (city.js buildTrees), so every park after
// them keeps its trees. Static geometry through the shared builder; no lights.
import { GEO, place } from './builder.js';
import { PALETTE } from './materials.js';
import { SLAB_H, inRing, mulberry32 } from './mapData.js';
import { WINTER } from './calendar.js';
import { treeAt } from './trees.js';

// the school: OSM's rooftop park with its dog run and the plant strip, squared to 9th, 10th and the alley
const SCHOOL = [[-547.3, 1677.9], [-496.9, 1675.7], [-496.3, 1754.1], [-546.9, 1754.9]];
const BLOCK = { x0: -600, x1: -494, z0: 1668, z1: 1760 }; // (9th to 10th, Wells to the alley)
const ROOF = 13.2, UPSTAND = 0.55, RAIL = 1.1; // the roof deck; the parapet's solid part and the guard rail over it
const WALL = '#d8d1c4', WALL_DK = '#a79f94', GLASS = '#55627a', COPING = '#ebe6dc', DECK = '#cdc7bc', PLANTER = '#b4ab9d';
const FRAME = '#3a3c44', DOOR = '#3b4150', CANOPY = '#41444d', IRON = '#2a2c33';
const BED = WINTER ? '#eef0f6' : '#6c6a46', GRASSES = '#c8b48a', TURF = '#4c8a46', DOG_TURF = '#5d9a4f', LINE = '#f4f3ee';
// the pitch: its carpet (the fence on its edge) round a centre, turned `rot` off north (+z) toward +x; the touchlines
// and goal lines inside it, the field's middle `f0` south of the carpet's
const PITCH = { x: -573.5, z: 1716.1, rot: 0.019, hw: 19.3, hd: 36.4 };
const FIELD = { hw: 18.0, hd: 32.5, f0: 0.7 };
const RAIL_H = 1.2; // the rail round the pitch

const pip = (x, z, ring) => inRing(x, z, ring);
const area = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return a / 2; };

/** A convex ring moved in by d (each edge in parallel, corners re-met). */
function inset(ring, d) {
  const n = ring.length, s = area(ring) > 0 ? 1 : -1, lines = [];
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % n], L = Math.hypot(bx - ax, bz - az);
    const nx = (-(bz - az) / L) * s, nz = ((bx - ax) / L) * s; // inward
    lines.push([ax + nx * d, az + nz * d, (bx - ax) / L, (bz - az) / L]);
  }
  return lines.map((l, i) => {
    const m = lines[(i + n - 1) % n], den = m[2] * l[3] - m[3] * l[2];
    const t = ((l[0] - m[0]) * l[3] - (l[1] - m[1]) * l[2]) / den;
    return [m[0] + m[2] * t, m[1] + m[3] * t];
  });
}

// --- the roof garden's plan: walks are the deck between the beds; every bed is a band between two curves round a
// centre C, each curve its distance from C at each bearing -----------------------------------------------------------
const C = [-523.0, 1715.0];
const LAWN = { x: -523.2, z: 1731.0, a: 11.0, b: 17.3 }, KEEP = { x: -523.4, z: 1701.5, a: 9.4, b: 12.0 }; // the oval lawn; the bed in the keyhole's top, down to the lawn
const LOOP = { x: -525.0, z: 1715.4, a: 18.0, b: 34.2, n: 4 }; // the loop walk's middle line (a superellipse)
const WALK = 2.2, LOOP_HW = 1.15;
const rayEllipse = (e, th, grow = 0) => {
  const dx = Math.cos(th), dz = Math.sin(th), a = e.a + grow, b = e.b + grow, px = C[0] - e.x, pz = C[1] - e.z;
  const A = (dx * dx) / (a * a) + (dz * dz) / (b * b), Bq = 2 * ((px * dx) / (a * a) + (pz * dz) / (b * b)), Cq = (px * px) / (a * a) + (pz * pz) / (b * b) - 1;
  const disc = Bq * Bq - 4 * A * Cq;
  return disc < 0 ? 0 : (-Bq + Math.sqrt(disc)) / (2 * A);
};
const raySuper = (s, th, grow = 0) => { // (C is the loop's own middle near enough: offset by the difference)
  const dx = Math.cos(th), dz = Math.sin(th), a = s.a + grow, b = s.b + grow;
  let lo = 0, hi = 80; // bisect: the superellipse round (s.x, s.z) along the ray from C
  for (let k = 0; k < 30; k++) {
    const t = (lo + hi) / 2, x = C[0] + dx * t - s.x, z = C[1] + dz * t - s.z;
    if (Math.abs(x / a) ** s.n + Math.abs(z / b) ** s.n < 1) lo = t; else hi = t;
  }
  return lo;
};
const keyhole = (th, grow) => Math.max(rayEllipse(LAWN, th, grow), rayEllipse(KEEP, th, grow));
const at = (th, r) => [C[0] + Math.cos(th) * r, C[1] + Math.sin(th) * r];
/** A bed between curves rIn and rOut over bearings th0 → th1 (radians, +x = 0, +z = π/2), in `n` steps. */
function band(rIn, rOut, th0, th1, n = 24) {
  const outer = [], inner = [];
  for (let k = 0; k <= n; k++) {
    const th = th0 + ((th1 - th0) * k) / n, r0 = rIn(th), r1 = rOut(th);
    if (r1 - r0 < 0.6) continue;
    outer.push(at(th, r1));
    inner.unshift(at(th, r0));
  }
  return outer.length >= 2 ? [...outer, ...inner] : null;
}
const deg = (d) => (d * Math.PI) / 180;

/** The roof garden's plan: lawn, beds, and the spots for its trees and shrubs. */
export function schoolGarden() {
  const deck = inset(SCHOOL, 0.35); // inside the parapet
  const deckR = (th) => { // C to the parapet's inside along a bearing
    let lo = 0, hi = 80;
    for (let k = 0; k < 30; k++) { const t = (lo + hi) / 2; if (pip(...at(th, t), deck)) lo = t; else hi = t; }
    return lo;
  };
  const PLANT_X = -503.4; // (the plant strip down the east side, from here to the parapet)
  const lawn = Array.from({ length: 40 }, (_, k) => { const t = (k / 40) * Math.PI * 2; return [LAWN.x + Math.cos(t) * LAWN.a, LAWN.z + Math.sin(t) * LAWN.b]; });
  const keep = Array.from({ length: 32 }, (_, k) => { const t = (k / 32) * Math.PI * 2; return [KEEP.x + Math.cos(t) * KEEP.a, KEEP.z + Math.sin(t) * KEEP.b]; });
  const ringIn = (th) => keyhole(th, WALK), ringOut = (th) => raySuper(LOOP, th, -LOOP_HW);
  const edgeIn = (th) => raySuper(LOOP, th, LOOP_HW), edgeOut = (th) => deckR(th) - 0.3;
  const beds = [
    // between the keyhole and the loop: north-east round to the south (the east side runs unbroken), a gap for the
    // walk in from the north, one in from the west
    band(ringIn, ringOut, deg(-80), deg(80), 36),
    band(ringIn, ringOut, deg(100), deg(170), 18),
    band(ringIn, ringOut, deg(190), deg(262), 18),
    // between the loop and the parapet: the long bed down the west side, the south-west corner; the east side between
    // the loop and the plant strip
    band(edgeIn, edgeOut, deg(125), deg(215), 24),
    band(edgeIn, (th) => Math.min(edgeOut(th), (PLANT_X - 0.3 - C[0]) / Math.max(1e-3, Math.cos(th))), deg(-55), deg(62), 24),
  ].filter(Boolean);
  // trees: a few small ones in the beds (an evergreen or two among them), shrubs and grasses scattered through
  const rng = mulberry32(161);
  const all = [...beds, keep], inBed = (x, z, m) => [[0, 0], [m, 0], [-m, 0], [0, m], [0, -m]].every(([dx, dz]) => all.some((b) => pip(x + dx, z + dz, b)));
  const trees = [], tufts = [];
  // (where the aerial shows them: evergreens in the north beds and the keyhole's, bare trees down the east bed)
  for (const [x, z] of [[-535.6, 1692.0], [-512.8, 1693.0], [-516.5, 1706.0], [-504.8, 1724.0], [-504.8, 1733.0], [-504.8, 1742.0], [-538.4, 1730.7], [-545.4, 1735.1]])
    if (inBed(x, z, 0.6)) trees.push([x, z]);
  for (let k = 0; k < 220 && tufts.length < 70; k++) {
    const x = -546 + rng() * 42, z = 1678 + rng() * 76;
    if (inBed(x, z, 0.5) && !trees.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 1.6)) tufts.push([x, z, rng()]);
  }
  return { deck, lawn, keep, beds, trees, tufts, plantX: PLANT_X };
}

/** The bake's lawns on the block become phantoms (see the top), and the school joins the landmarks. Before the build. */
export function prepIntlSchool(map) {
  if (!map.blocks?.some((b) => pip(-522, 1716, b.outer))) return null; // (not this map)
  for (const p of map.parks ?? []) {
    const xs = p.outer.map((q) => q[0]), zs = p.outer.map((q) => q[1]);
    if (Math.min(...xs) > BLOCK.x0 && Math.max(...xs) < BLOCK.x1 && Math.min(...zs) > BLOCK.z0 && Math.max(...zs) < BLOCK.z1) p.phantom = true;
  }
  const lm = { id: 'intl-school', kind: 'intlschool', name: 'British International School of Chicago', x: -522, z: 1716, outlines: [SCHOOL], H: ROOF + RAIL };
  (map.landmarks ??= []).push(lm);
  return lm;
}

/** The school, its roof garden and the pitch (a landmark builder: south-loop.js). */
export function buildIntlSchool(ctx) {
  const { B, world, occluders, keepClear, surface } = ctx;
  // --- the school --------------------------------------------------------------------------------------------------
  B.building({ outer: SCHOOL, holes: [] }, 0, ROOF, WALL, { style: 1, color: GLASS }, DECK);
  const IN = area(SCHOOL) > 0 ? 1 : -1; // (the sweep's lateral offsets run to the right of travel: inside is IN's side)
  const ribbon = (ring, l0, l1, y0, y1, color, opts) => B.sweep(ring.flat(), true, IN > 0 ? l0 : -l1, IN > 0 ? l1 : -l0, y0, y1, color, opts); // (l: + = in)
  ribbon(SCHOOL, 0, 0.35, ROOF, ROOF + UPSTAND - 0.12, WALL); // the parapet, flush with the walls below
  ribbon(SCHOOL, 0, 0.35, ROOF + UPSTAND - 0.12, ROOF + UPSTAND, COPING, { cast: false }); // its coping
  ribbon(SCHOOL, -0.25, 0, 4.9, 5.3, WALL_DK, { cast: false, buried: IN > 0 ? 'l1' : 'l0' }); // a string course over the ground floor (its back in the wall)
  // the guard rail over the parapet: posts and a top rail, the garden seen through it
  for (let i = 0; i < SCHOOL.length; i++) {
    const [ax, az] = SCHOOL[i], [bx, bz] = SCHOOL[(i + 1) % SCHOOL.length], L = Math.hypot(bx - ax, bz - az);
    const tx = (bx - ax) / L, tz = (bz - az) / L, nx = -tz * IN, nz = tx * IN; // (n: inward)
    const P = (s) => [ax + tx * s + nx * 0.17, az + tz * s + nz * 0.17];
    const n = Math.max(1, Math.round(L / 2.4));
    for (let k = 0; k <= n; k++) { const [x, z] = P((L * k) / n); B.box(x - 0.04, ROOF + UPSTAND, z - 0.04, x + 0.04, ROOF + RAIL, z + 0.04, IRON, { cast: false }); }
    const [x0, z0] = P(0), [x1, z1] = P(L);
    B.beam(x0, ROOF + RAIL - 0.03, z0, x1, ROOF + RAIL - 0.03, z1, 0.07, IRON, { cast: false });
  }
  // the doors on 9th, mid-front: a dark frame standing out of the wall, lit glass in it, a canopy over the walk
  {
    const [ax, az] = SCHOOL[0], [bx, bz] = SCHOOL[1], L = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / L, tz = (bz - az) / L;
    const nx = tz, nz = -tx; // (outward: north)
    const rot = Math.atan2(-tz, tx), s0 = L / 2, W = 7.2, H = 3.6;
    const P = (s, o) => [ax + tx * s + nx * o, az + tz * s + nz * o];
    for (const s of [s0 - W / 2 - 0.3, s0 + W / 2 + 0.3]) { const [x, z] = P(s, 0.25); B.obox(x, (SLAB_H + H + 0.4) / 2, z, 0.6, H + 0.4 - SLAB_H, 0.5, rot, FRAME); }
    { const [x, z] = P(s0, 0.25); B.obox(x, H + 0.2, z, W + 1.2, 0.4, 0.5, rot, FRAME); }
    const g0 = P(s0 - W / 2, 0.2), g1 = P(s0 + W / 2, 0.2);
    B.face([g0[0], SLAB_H, g0[1]], [g1[0], SLAB_H, g1[1]], [g1[0], H, g1[1]], [g0[0], H, g0[1]], [nx, 0, nz], DOOR, { lit: '#f2e3c0' });
    for (let k = 1; k < 4; k++) { const [x, z] = P(s0 - W / 2 + (W * k) / 4, 0.2); B.obox(x, (SLAB_H + H) / 2, z, 0.1, H - SLAB_H, 0.12, rot, FRAME, { cast: false }); } // (mullions, through the glass)
    const [cx, cz] = P(s0, 1.45); // the canopy: its back sunk in the wall, 15 cm over the frame
    B.obox(cx, 4.3, cz, W + 5, 0.3, 3.5, rot, CANOPY, { bottom: true });
    keepClear.push({ poly: [P(s0 - W / 2 - 3, 0), P(s0 + W / 2 + 3, 0), P(s0 + W / 2 + 3, 3.4), P(s0 - W / 2 - 3, 3.4)] }); // (no lamp or sign under it)
  }
  world.addPolygon(SCHOOL);
  occluders.push({ minX: -547.3, maxX: -496.3, minY: 0, maxY: ROOF + RAIL, minZ: 1675.7, maxZ: 1754.9 });
  keepClear.push({ poly: SCHOOL });

  // --- the roof garden ---------------------------------------------------------------------------------------------
  const G = schoolGarden(), Y = ROOF;
  B.extrude({ outer: G.lawn, holes: [] }, Y, Y + 0.16, PALETTE.grass, PLANTER, { cast: false, surface: 'lawn' }, { cast: false });
  for (const bed of [...G.beds, G.keep]) B.extrude({ outer: bed, holes: [] }, Y, Y + 0.45, BED, PLANTER, { cast: false }, { cast: false });
  const rng = mulberry32(916);
  for (const [x, z] of G.trees) treeAt(B, x, z, Y + 0.45, rng, { scale: 0.62 });
  for (const [x, z, t] of G.tufts) {
    const y = Y + 0.45;
    if (t < 0.4) B.geometry(GEO.cone6, place(x, y + 0.45, z, 0.55, 0.9, 0.55, t * 9), GRASSES, { cast: false }); // ornamental grass
    else B.geometry(GEO.ico, place(x, y + 0.35, z, 0.85 + t * 0.4, 0.55 + t * 0.2, 0.85 + t * 0.4, t * 7), t < 0.75 ? PALETTE.leaf2 : PALETTE.leafShade, { foliage: true, cast: false });
  }
  // the pavilion over the walk at the north-west corner: a flat roof on slim posts, the stair's head house at its end
  {
    const x0 = -543.0, x1 = -527.6, z0 = 1678.3, z1 = 1683.2, top = Y + 3.2;
    B.box(x0, top, z0, x1, top + 0.28, z1, COPING, { bottom: true });
    for (const x of [x0 + 0.3, (x0 + x1) / 2, x1 - 0.3]) for (const z of [z0 + 0.3, z1 - 0.3]) B.box(x - 0.09, Y, z - 0.09, x + 0.09, top, z + 0.09, IRON, { cast: false });
    B.box(-546.7, Y, 1678.4, -543.4, Y + 3.6, 1683.4, WALL_DK); // (the stair up from 9th)
  }
  // the dog run at the north-east: artificial turf behind a low fence
  {
    const x0 = -502.6, x1 = -497.5, z0 = 1676.6, z1 = 1686.6;
    B.box(x0, Y, z0, x1, Y + 0.15, z1, DOG_TURF, { cast: false });
    for (const [px, pz] of [[x0, z0], [x0, z1], [x1, z1], [x0, (z0 + z1) / 2]]) B.box(px - 0.04, Y, pz - 0.04, px + 0.04, Y + 1.2, pz + 0.04, IRON, { cast: false });
    B.beam(x0, Y + 1.15, z0, x0, Y + 1.15, z1, 0.05, IRON, { cast: false });
    B.beam(x0, Y + 1.15, z1, x1, Y + 1.15, z1, 0.05, IRON, { cast: false });
  }
  // the plant strip down the east side: air handlers, condensers, the lift's head house
  for (const [z0, z1, h, c] of [[1689, 1700, 2.2, '#b9bcc4'], [1703, 1709, 1.6, '#c8cad0'], [1711.5, 1715.5, 3.4, WALL_DK], [1718, 1730, 2.0, '#b9bcc4'], [1733, 1738, 1.4, '#c8cad0'], [1741, 1752, 2.2, '#b9bcc4']])
    B.box(G.plantX + 0.6, Y, z0, -497.6, Y + h, z1, c);

  // --- the pitch ---------------------------------------------------------------------------------------------------
  const { x, z, rot, hw, hd } = PITCH, fx = Math.sin(rot), fz = Math.cos(rot), rx = fz, rz = -fx;
  const P = (a, f) => [x + rx * a + fx * f, z + rz * a + fz * f];
  const y0 = SLAB_H + 0.1, carpet = [P(-hw, -hd), P(hw, -hd), P(hw, hd), P(-hw, hd)];
  B.extrude({ outer: carpet, holes: [] }, SLAB_H - 0.02, y0, TURF, TURF, { cast: false }, { cast: false });
  surface.addPolygon({ outer: carpet, holes: [] }, y0);
  keepClear.push({ poly: carpet });
  // the markings: paint on the turf (flat ribbons pulled forward like the road paint), field coordinates (a, f)
  const paint = (pts, hw = 0.09) => B.sweep(pts.flatMap(([a, f]) => P(a, f + FIELD.f0)), false, -hw, hw, y0 + 0.02, y0 + 0.02, LINE, { cast: false, sides: false, offset: -2 });
  const line = (a0, f0, a1, f1) => paint([[a0, f0], [a1, f1]]);
  const arc = (a, f, r, t0, t1, n) => paint(Array.from({ length: n + 1 }, (_, k) => { const u = t0 + ((t1 - t0) * k) / n; return [a + Math.sin(u) * r, f + Math.cos(u) * r]; }));
  const { hw: W, hd: D } = FIELD;
  for (const s of [-1, 1]) { line(-W, s * D, W, s * D); line(s * W, -D, s * W, D); } // the touchlines and goal lines
  line(-W, 0, W, 0); // halfway
  arc(0, 0, 5.5, 0, Math.PI * 2, 24); // the centre circle
  for (const s of [-1, 1]) {
    const g = s * D, inn = -s; // (inn: toward the middle)
    line(-12, g + inn * 9.5, 12, g + inn * 9.5); line(-12, g, -12, g + inn * 9.5); line(12, g, 12, g + inn * 9.5); // the penalty area
    line(-5.5, g + inn * 4.7, 5.5, g + inn * 4.7); line(-5.5, g, -5.5, g + inn * 4.7); line(5.5, g, 5.5, g + inn * 4.7); // the goal area
    const spot = g + inn * 7;
    arc(0, spot, 5.5, s > 0 ? Math.PI - 1.1 : -1.1, s > 0 ? Math.PI + 1.1 : 1.1, 8); // the arc outside the box
    for (const c of [-1, 1]) { const u0 = s > 0 ? (c > 0 ? Math.PI : Math.PI / 2) : (c > 0 ? -Math.PI / 2 : 0); arc(c * W, g, 0.9, u0, u0 + Math.PI / 2, 3); } // (corner arcs, into the field)
    // the goal: white posts and bar on the line, the net's frame back behind it
    const gf = g + FIELD.f0 - inn * 0.06, back = g + FIELD.f0 - inn * 1.5;
    for (const c of [-3, 3]) {
      const [px, pz] = P(c, gf), [qx, qz] = P(c, back);
      B.box(px - 0.06, y0, pz - 0.06, px + 0.06, y0 + 2.1, pz + 0.06, '#f6f5f0');
      B.beam(px, y0 + 2.05, pz, qx, y0 + 0.9, qz, 0.05, '#6e6c78', { cast: false });
      B.beam(qx, y0, qz, qx, y0 + 0.9, qz, 0.05, '#6e6c78', { cast: false });
      world.addCircle(px, pz, 0.12);
    }
    { const [px, pz] = P(-3, gf), [qx, qz] = P(3, gf); B.beam(px, y0 + 2.07, pz, qx, y0 + 2.07, qz, 0.12, '#f6f5f0'); }
    { const [px, pz] = P(-3, back), [qx, qz] = P(3, back); B.beam(px, y0 + 0.05, pz, qx, y0 + 0.05, qz, 0.05, '#6e6c78', { cast: false }); }
  }
  paint([[0, -0.15], [0, 0.15]], 0.15); // the centre spot
  for (const s of [-1, 1]) paint([[0, s * (FIELD.hd - 7) - 0.12], [0, s * (FIELD.hd - 7) + 0.12]], 0.12); // the penalty spots
  // the rail round the carpet's edge: posts and one rail along their tops, a gap on 9th and one by the school
  const runs = [
    [[-hw, -hd], [-16.4, -hd]], [[-12.8, -hd], [hw, -hd]], // the north side, its gate near Wells
    [[hw, -hd], [hw, 20.2]], [[hw, 23.8], [hw, hd]], // the school's side, its gate toward the south end
    [[hw, hd], [-hw, hd]], [[-hw, hd], [-hw, -hd]],
  ];
  for (const [[a0, f0], [a1, f1]] of runs) {
    const [ax, az] = P(a0, f0), [bx, bz] = P(a1, f1), L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 3));
    for (let k = 0; k <= n; k++) { const t = k / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t; B.box(px - 0.05, SLAB_H, pz - 0.05, px + 0.05, SLAB_H + RAIL_H, pz + 0.05, IRON, { cast: false }); }
    B.beam(ax, SLAB_H + RAIL_H, az, bx, SLAB_H + RAIL_H, bz, 0.06, IRON, { cast: false }); // (the posts' tops in it)
    const nx = (-(bz - az) / L) * 0.1, nz = ((bx - ax) / L) * 0.1;
    world.addPolygon([[ax - nx, az - nz], [bx - nx, bz - nz], [bx + nx, bz + nz], [ax + nx, az + nz]]);
  }
  return { school: SCHOOL, pitch: carpet };
}
