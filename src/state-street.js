// state-street.js — State St from Wacker Dr to Jackson Blvd: short raised concrete planters along both kerbs, one between each
// pair of lamps, with a standard tree where the sidewalk is wide and flowers alone where it is tight; and the median
// between Wacker and Lake, a small plaza of planters with tables and chairs (the city made it one in 2013).
//
// Planted with the seasons like Michigan Avenue (mag-mile.js: its plant shapes, its lit trees) but plainer: one flower
// colour to a block, a few pumpkins in October and November, evergreens with big ornaments in December.
//
// Placed after the lamps, signals, street signs and bus stops, which keep their spots; what comes later goes round them.
import { emitPlanting, plantBed, raisedBed, PUMPKINS } from './mag-mile.js';
import { InstanceKit, UMBRELLAS, bistroSet, canopy } from './street-dining.js';
import { MONTH, WINTER } from './calendar.js';
import { SLAB_H, inRing, mulberry32 } from './mapData.js';
import { Polyline } from './path.js';
import { drapeY } from './terrain.js';

const STREET = /^[NS] State St/, Z0 = -119, Z1 = 837; // Wacker Dr to Jackson Blvd
const H = 0.58; // m: a planter's wall
const WIDE = 6.7; // m of sidewalk: room for a tree's planter and the crowd past it
const TREE = { L: 4.4, W: 1.7, gap: 15 }, SMALL = { L: 2.8, W: 1.15, gap: 27 }; // gap: m between the middles of two, at least

const TULIP = ['#e23b3b', '#f6c934', '#f08bb4', '#8a3fa8', '#fbf3ef'], ANNUAL = ['#e8452f', '#d93a86', '#f2a322', '#7a4fc0'], MUM = ['#e6b32c', '#c8541f', '#8c2f45'];
const ORNAMENT = ['#c8202c', '#d9a62e', '#c9d2dc'];
/** One colour to a block: what stands at a spot (as mag-mile.js pick). */
function choose(k, u, e, side, r) {
  const edge = e < 0.45;
  if (MONTH === 3) return edge ? ['mound', '#7a5bd0', 0.6] : ['daffodil', '#f6d02c', 1];
  if (MONTH <= 5 && !WINTER) return ['tulip', TULIP[k % TULIP.length], 1 + r() * 0.12];
  if (MONTH >= 6 && MONTH <= 8) return edge ? ['mound', ANNUAL[k % ANNUAL.length], 0.9 + r() * 0.15] : ['grass', '#9dbb58', 1.05];
  if (!WINTER) return edge ? ['mound', MUM[k % MUM.length], 0.92] : ['grass', '#d9b878', 1.1];
  return edge ? ['bough', null, 0.8 + r() * 0.2] : r() < 0.6 ? ['twigs', null, 0.9 + r() * 0.2] : null;
}
/** The season's extras on a planter of half length hu, half width hv: pumpkins at one end, or ornaments. */
function extras(hu, hv, r) {
  if (MONTH === 10 || MONTH === 11) return [[0.3, 0.1], [0.72, -0.22], [0.78, 0.3]].map(([a, v]) => ['pumpkin', hu - a - 0.1, v * hv * 1.4, 0.85 + r() * 0.45, PUMPKINS[Math.floor(r() * 3.6)], 0.42]);
  if (MONTH === 12) return [[-0.62, 0.25], [0.6, -0.28]].map(([a, v], i) => ['ornament', a * hu, v * hv, 0.95 + r() * 0.3, ORNAMENT[(i + Math.floor(r() * 3)) % 3], 0.45]);
  return [];
}

export function buildStateStreet(ctx) {
  const { map, world, surface } = ctx, r = mulberry32(1871), out = {}, trees = [], done = [], stats = { treePlanters: 0, flowerPlanters: 0, median: 0, tables: 0 };
  const near = (x, z, list, d) => (list ?? []).some((p) => Math.hypot(p.x - x, p.z - z) < d);
  const crossings = [-119, -1, 140, 278, 412, 553, 696, 837], block = (z) => crossings.filter((c) => c < z).length;
  /** One planter: middle (cx, cz), its length along (dx, dz). */
  const planter = (cx, cz, dx, dz, L, W, tree) => {
    const hu = L / 2, hv = W / 2, at = (u, v) => [cx + dx * u - dz * v, cz + dz * u + dx * v], c = 0.22; // (c: its corners cut)
    raisedBed(ctx, [[-hu + c, -hv], [hu - c, -hv], [hu, -hv + c], [hu, hv - c], [hu - c, hv], [-hu + c, hv], [-hu, hv - c], [-hu, -hv + c]].map(([u, v]) => at(u, v)), H);
    if (tree) trees.push({ x: cx, z: cz, y: SLAB_H + H, s: 0.74 + r() * 0.1, rot: r() * 6.3 });
    plantBed(out, { at, hu: hu - 0.2, hv: () => hv - 0.18, y: SLAB_H + H, k: block(cz), side: true, trees: tree ? [0] : [], rot: Math.atan2(-dz, dx), choose, extras: extras(hu - 0.2, hv - 0.18, r) }, r);
    done.push({ x: cx, z: cz });
  };

  // --- the sidewalks ---
  const t = {};
  for (const e of map.edges) {
    if (!STREET.test(e.name ?? '') || e.bridge) continue;
    const pl = new Polyline(e.pts.flat()), A = map.nodes[e.a], N = map.nodes[e.b];
    for (const side of [-1, 1]) {
      const spot = (s, over) => { pl.sample(s, t); const off = side * (map.curbAt(e, side, t.x, t.z) + 0.55 + over); return [t.x - t.dz * off, t.z + t.dx * off]; };
      const isle = (x, z) => x > -147 && x < -138 && z > Z0 && z < -8; // (the median: below)
      const walk = (s) => { let d = 0; for (; d < 9; d += 0.25) { const [x, z] = spot(s, 2 + d); if (world.hits(x, z, 0.1) || surface.heightAt(x, z) < SLAB_H - 0.01) break; } return d + 2.55; }; // kerb to wall
      const free = (s, W) => {
        const [x, z] = spot(s, W / 2);
        if (z < Z0 + 8 || z > Z1 - 8 || isle(x, z) || ctx.decks?.query(x, z).length || !ctx.onSidewalk(x, z, W / 2 + 0.25)) return false;
        return !near(x, z, ctx.busStops, 9) && !near(x, z, ctx.signPosts, 2.6) && !near(x, z, map.subway, 10) && Math.abs(z + 1) > 13; // (clear of the 'L' over Lake)
      };
      for (let s = Math.max(8, A.clear + 5), end = e.len - Math.max(8, N.clear + 5); s <= end; s += 0.5) {
        const room = Math.min(walk(s), walk(Math.max(0, s - 2)), walk(Math.min(e.len, s + 2))), P = room >= WIDE ? TREE : SMALL;
        if (room < 4.7) continue;
        // the middle of the free run from here (as far as it is worth going: lamps and the rest cut it)
        let b = s;
        while (b <= end && b - s < P.gap + 6 && free(b, P.W)) b += 0.5;
        b -= 0.5;
        if (b - s < P.L + 1.6) { s = Math.max(s, b); continue; }
        const m = (s + b) / 2, [x, z] = spot(m, P.W / 2), dx = t.dx, dz = t.dz;
        if (near(x, z, done, P.gap)) { s += 2; continue; }
        planter(x, z, dx, dz, P.L, P.W, P === TREE);
        stats[P === TREE ? 'treePlanters' : 'flowerPlanters']++;
        s = b;
      }
    }
  }

  // --- the median, Wacker to Lake: planters with trees up its middle, a pair of tables between them ---
  const isle = map.blocks.find((b) => inRing(-142.5, -60, b.outer))?.outer, kit = new InstanceKit('state-plaza', 420);
  if (isle) {
    kit.define('set', bistroSet({ chair: '#b3262e', metal: '#2b2d33', top: '#e9e7e0', pole: MONTH >= 5 && MONTH <= 9 })).define('canopy', canopy());
    const span = (z) => { const xs = []; isle.forEach(([ax, az], i) => { const [bx, bz] = isle[(i + 1) % isle.length]; if ((az > z) !== (bz > z)) xs.push(ax + ((bx - ax) * (z - az)) / (bz - az)); }); return [Math.min(...xs), Math.max(...xs)]; };
    const mid = (z) => { const [a, b] = span(z); return (a + b) / 2; }, N = 5, z0 = -99, z1 = -24, step = (z1 - z0) / (N - 1);
    const clear = (x, z, q) => !world.hits(x, z, q);
    const shade = UMBRELLAS[2];
    for (let i = 0; i < N; i++) {
      for (const off of [0, 2, -2, 4, -4]) { // (slid along off a lamp)
        const z = z0 + i * step + off, x = mid(z), [a, b] = span(z), dx = mid(z + 2) - mid(z - 2), l = Math.hypot(dx, 4), W = Math.min(2.3, b - a - 2.4);
        if (W < 1.5 || [-2.5, -1.25, 0, 1.25, 2.5].some((u) => !clear(x + (dx / l) * u, z + (4 / l) * u, W / 2 + 0.3))) continue;
        planter(x, z, dx / l, 4 / l, 5, W, true);
        stats.median++;
        break;
      }
      if (i === N - 1 || MONTH < 4 || MONTH > 11) continue; // (the tables go in for the winter)
      for (const o of [-2.6, 2.6]) {
        const z = z0 + (i + 0.5) * step + o, x = mid(z), rot = (r() - 0.5) * 0.5;
        if (!clear(x, z, 1.1)) continue;
        kit.add('set', x, drapeY(x, SLAB_H, z), z, rot);
        if (MONTH >= 5 && MONTH <= 9) kit.add('canopy', x, drapeY(x, SLAB_H, z), z, rot, { color: shade });
        world.addCircle(x, z, 0.85);
        stats.tables++;
      }
    }
    if (stats.tables) for (const [id, kind] of Object.entries(kit.kinds)) if (!kind.items.length) delete kit.kinds[id];
    if (stats.tables) kit.build(ctx);
  }

  emitPlanting(ctx, out, trees, 'state', 400);
  return { ...stats, at: done.map((p) => [Math.round(p.x), Math.round(p.z)]), plants: Object.fromEntries(Object.entries(out).map(([k, l]) => [k, l.length])) };
}
