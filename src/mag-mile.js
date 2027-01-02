// mag-mile.js — North Michigan Avenue's landscaping, from the bridge up to the Water Tower, replanted with the seasons.
//
// Drawn from a photo of the real thing (spring 2007) and the designers' own accounts of it:
//   • the medians: long buff concrete planters filling the islands the map already has, packed with one bold planting,
//     small ornamental trees standing in them;
//   • the sidewalks: raised concrete beds behind the kerb with sloping sides, a low black picket fence
//     round the top and a row of the city's standard trees, between the twin-globe lamps;
//   • the beds on the bridge plaza and round the Water Tower and pumping station: raised concrete too, replanted alike.
// The real beds are replanted three times a year and cleared for the winter. Here, by the Chicago calendar
// (calendar.js; preview with ?month=1 … 12):
//   March            the first daffodils and pansies under bare trees
//   April, May       tulips, in drifts of two colours that change from block to block, pansies along the edges
//   June – August    cannas and grasses over hot annuals and lime and purple foliage
//   September – Nov  chrysanthemums, ornamental kale and tan grasses; from October pumpkins, straw bales and corn shocks
//   December – Feb   evergreen boughs and red twigs in the snow; white lights wound up the bare trees (December, January)
//
// The walls are static city geometry and solid. Everything planted is instanced (props.js PropSet: one set for each
// shape, its flowers coloured per instance) with a far model of a dozen triangles, so a whole season is a handful of draws.
// Placed after the lamps, signals, street signs and bus stops, which keep their spots; what comes later (hydrants, news
// boxes, shelters, the crowd's walk lines) goes round them, as round anything solid.
import * as THREE from 'three';
import { PropSet } from './props.js';
import { PartBuilder, LAMP } from './car.js';
import { put } from './car-heavy.js';
import { PALETTE, plantingMaterial, thinLampMaterial } from './materials.js';
import { MONTH, WINTER } from './calendar.js';
import { SLAB_H, inRing, mulberry32 } from './mapData.js';
import { CROWN_BASE, bareLimbs, treeAt, treeRng, twigs } from './trees.js';
import { Polyline } from './path.js';
import { groundAt } from './terrain.js';

const STREET = /^N Michigan Ave/, Z0 = -1312, Z1 = -452; // Pearson St (the Water Tower) down to the bridge plaza
const SPRING = MONTH === 4 || MONTH === 5, SUMMER = MONTH >= 6 && MONTH <= 8, AUTUMN = MONTH >= 9 && MONTH <= 11;
const HARVEST = MONTH === 10 || MONTH === 11, LIGHTS = MONTH === 12 || MONTH === 1;
const CONCRETE = '#c9bda6', CAP = '#dbd1bd', IRON = '#1d1e24';
const SOIL = WINTER ? '#eceef4' : SUMMER || SPRING ? '#4d6b35' : '#5d4a38'; // (under the plants: their own green, mulch or snow)
const WALL = 0.72, BED = 0.44; // m: a median planter's wall, a sidewalk bed's sloping sides

/** The median islands between the two carriageways ({ outer, z0, z1 }). */
function islands(map) {
  return map.blocks.filter(({ outer }) => {
    const xs = outer.map((p) => p[0]), zs = outer.map((p) => p[1]), z0 = Math.min(...zs), z1 = Math.max(...zs);
    return Math.max(...xs) - Math.min(...xs) < 9 && z1 - z0 > 9 && Math.min(...xs) > 155 && Math.max(...xs) < 182 && z0 > Z0 && z1 < Z1;
  });
}

/**
 * A ring drawn in wherever it comes within `gap` m of its block's kerb. (The road is a little wider here than the real one,
 * so the map's beds round the Water Tower ran out over the sidewalk to the kerb.)
 */
function offKerb(map, outer, gap, kerb = null) { // (kerb: another ring to keep inside of)
  const c = [0, 1].map((k) => outer.reduce((s, p) => s + p[k], 0) / outer.length);
  kerb ??= map.blocks.find((b) => inRing(c[0], c[1], b.outer))?.outer;
  if (!kerb) return outer;
  const pts = [];
  outer.forEach(([ax, az], i) => { const [bx, bz] = outer[(i + 1) % outer.length], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az))); for (let k = 0; k < n; k++) pts.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]); });
  for (let pass = 0; pass < 3; pass++) for (const p of pts) { // (again: at a corner, clear of one kerb can be near the next)
    let best = Infinity, qx = 0, qz = 0;
    kerb.forEach(([ax, az], i) => { const [bx, bz] = kerb[(i + 1) % kerb.length], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / (dx * dx + dz * dz || 1))), x = ax + dx * t, z = az + dz * t, d = Math.hypot(p[0] - x, p[1] - z); if (d < best) { best = d; qx = x; qz = z; } });
    const inside = inRing(p[0], p[1], kerb) ? 1 : -1;
    if (inside * best >= gap || best < 1e-6) { if (best >= 1e-6) continue; const l = Math.hypot(c[0] - qx, c[1] - qz); p[0] = qx + ((c[0] - qx) / l) * gap; p[1] = qz + ((c[1] - qz) / l) * gap; continue; }
    p[0] = qx + ((p[0] - qx) / best) * inside * gap; p[1] = qz + ((p[1] - qz) / best) * inside * gap;
  }
  const h = pts.length >> 1; // (the straight runs' points dropped again, each half of the ring in turn)
  return [...thin(pts.slice(0, h + 1), 0.1).slice(0, -1), ...thin([...pts.slice(h), pts[0]], 0.1).slice(0, -1)];
}

/** Before anything is built: the map's few little beds in those islands give way (they keep their turn of the draws). */
export function prepMagMile(map) {
  const isles = islands(map);
  for (const g of map.gardens ?? []) {
    const x = g.outer.reduce((s, p) => s + p[0], 0) / g.outer.length, z = g.outer.reduce((s, p) => s + p[1], 0) / g.outer.length;
    if (isles.some((b) => inRing(x, z, b.outer))) g.phantom = true;
    else if (x > 120 && x < 202 && ((z > -435 && z < -412) || (z > -1306 && z < -1230))) { g.phantom = true; (map.mileBeds ??= []).push({ outer: offKerb(map, g.outer, z > -500 ? 0.5 : 3.3), tower: z < -500 && x < 165 }); } // (the bridge plaza's two, the Water Tower's and the pumping station's: rebuilt raised and solid)
  }
  // the lawns they stand on, where those ran out over the sidewalk too; then the tower's beds kept wholly on its lawn
  const span = (o, k) => Math.max(...o.map((q) => q[k])) - Math.min(...o.map((q) => q[k]));
  const lawns = map.parks.filter(({ outer: o }) => o.every(([x, z]) => x > 120 && x < 205 && z > -1310 && z < -1228));
  for (const p of lawns) p.outer = offKerb(map, p.outer, 2.9);
  const lawn = lawns.filter((p) => p.outer.every(([x]) => x < 165)).sort((a, b) => span(b.outer, 1) - span(a.outer, 1))[0];
  if (!lawn) return;
  for (const b of map.mileBeds ?? []) if (b.tower) b.outer = offKerb(map, b.outer, 0.5, lawn.outer);
  for (const p of lawns) if (p !== lawn && p.outer.every(([x]) => x < 165)) p.outer = offKerb(map, p.outer, 0.2, lawn.outer);
}

// --- the plants ------------------------------------------------------------------------------------------------------
const TINT = (v = 1) => [1 + v, 1 + v, 1 + v]; // a colour over 1: the instance's own colour, v times as bright (plantingMaterial)
const rgb = (c) => { if (Array.isArray(c)) return c; const k = new THREE.Color(c); return [k.r, k.g, k.b]; };
/** Flat-shaded triangles, each side its own colour. */
class Shape {
  constructor() { this.p = []; this.c = []; }
  tri(a, b, c, color) { this.p.push(...a, ...b, ...c); const k = rgb(color); this.c.push(...k, ...k, ...k); return this; }
  /** A blade: a leaf from its root to its tip, bent at `mid`, seen from both sides. */
  blade(root, mid, tip, w, color, tipColor = color) {
    const dx = tip[0] - root[0], dz = tip[2] - root[2], l = Math.hypot(dx, dz) || 1, nx = (-dz / l) * w, nz = (dx / l) * w;
    const a = [mid[0] + nx, mid[1], mid[2] + nz], b = [mid[0] - nx, mid[1], mid[2] - nz];
    this.tri(root, a, b, color).tri(a, tip, b, tipColor);
    return this;
  }
  /** A solid of revolution's outline in n flat sides: rings of [radius, y]; color one, or one for each band. */
  turn(x, z, n, rings, color, a0 = 0) {
    const P = (r, y, k) => [x + Math.cos(a0 + (k / n) * Math.PI * 2) * r, y, z + Math.sin(a0 + (k / n) * Math.PI * 2) * r];
    for (let i = 0; i + 1 < rings.length; i++) {
      const [r0, y0] = rings[i], [r1, y1] = rings[i + 1], col = Array.isArray(color) && Array.isArray(color[0]) ? color[i] : Array.isArray(color) && typeof color[0] === 'string' ? color[i] : color;
      for (let k = 0; k < n; k++) {
        if (r1 > 0.001) this.tri(P(r0, y0, k), P(r1, y1, k), P(r1, y1, k + 1), col);
        if (r0 > 0.001) this.tri(P(r0, y0, k), P(r1, y1, k + 1), P(r0, y0, k + 1), col);
      }
    }
    return this;
  }
  build(far = null, feat = 0.07) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeVertexNormals(); // (no shared corners: flat)
    if (far) g.userData.lod = { geometry: far.build(), feat };
    return g;
  }
}
const ring = (n, r, f, turn = 0) => { for (let k = 0; k < n; k++) { const a = turn + (k / n) * Math.PI * 2; f(Math.cos(a) * r, Math.sin(a) * r, a, k); } };
const GREEN = '#4f8a3a', DEEP = '#36692f';
/** What a low planting is from a way off: a flat-topped hump, its sides in leaf, its top in flower. */
const hump = (r, h, side, top) => new Shape().turn(0, 0, 6, [[r, 0], [r * 0.86, h * 0.68], [0, h]], [rgb(side), rgb(top)]);

const PLANTS = {
  tulip: () => {
    const s = new Shape(), r = mulberry32(7);
    ring(7, 0.3, (x, z, a) => s.blade([x * 0.7, 0, z * 0.7], [x * 1.1, 0.26, z * 1.1], [x * 1.5, 0.36, z * 1.5], 0.06, GREEN, DEEP), 0.3);
    const head = (x, z, y) => s.turn(x, z, 4, [[0.035, y], [0.085, y + 0.09], [0.05, y + 0.2], [0, y + 0.17]], [TINT(0.8), TINT(1), TINT(0.62)], r() * 3);
    head(0, 0, 0.42);
    ring(7, 0.27, (x, z) => head(x + (r() - 0.5) * 0.1, z + (r() - 0.5) * 0.1, 0.34 + r() * 0.12));
    return s.build(hump(0.5, 0.52, GREEN, TINT(0.95)));
  },
  daffodil: () => {
    const s = new Shape(), r = mulberry32(3);
    ring(9, 0.24, (x, z) => s.blade([x * 0.6, 0, z * 0.6], [x, 0.2, z], [x * 1.3, 0.34, z * 1.3], 0.035, '#6d9c48'));
    ring(4, 0.22, (x, z) => s.turn(x, z, 5, [[0.09, 0.36 + r() * 0.06], [0.03, 0.4], [0, 0.46]], TINT(1)), 0.5);
    return s.build(hump(0.42, 0.34, '#6d9c48', '#a9b04a'));
  },
  // a low dome dotted with flowers: pansies, annuals, chrysanthemums, coleus
  mound: () => {
    const s = new Shape(), r = mulberry32(11);
    s.turn(0, 0, 7, [[0.5, 0], [0.46, 0.2], [0.26, 0.34], [0, 0.38]], [rgb(DEEP), TINT(0.72), TINT(0.95)]);
    for (let i = 0; i < 9; i++) { const a = i * 2.4, q = 0.1 + 0.36 * Math.sqrt(r()); s.turn(Math.cos(a) * q, Math.sin(a) * q, 4, [[0.075, 0.4 - q * q * 0.75], [0, 0.46 - q * q * 0.75]], TINT(1.18), a); }
    return s.build(hump(0.52, 0.4, DEEP, TINT(0.98)));
  },
  canna: () => {
    const s = new Shape();
    ring(7, 0.34, (x, z, a, k) => s.blade([x * 0.2, 0, z * 0.2], [x * 0.9, 0.62 + (k % 3) * 0.12, z * 0.9], [x * 1.5, 0.98 + (k % 3) * 0.16, z * 1.5], 0.13, k % 2 ? '#5c9a3c' : '#7a3a4a', k % 2 ? '#7cb24a' : '#8f4656'));
    ring(3, 0.12, (x, z, a, k) => s.turn(x, z, 4, [[0.02, 0.95], [0.1, 1.22 + k * 0.1], [0, 1.46 + k * 0.1]], TINT(1)));
    return s.build(new Shape().turn(0, 0, 5, [[0.22, 0], [0.5, 0.75], [0.16, 1.1], [0, 1.45]], [rgb('#5c9a3c'), rgb('#6f8f44'), TINT(1)]));
  },
  grass: () => {
    const s = new Shape();
    ring(11, 0.3, (x, z, a, k) => s.blade([x * 0.25, 0, z * 0.25], [x * 0.85, 0.5 + (k % 3) * 0.08, z * 0.85], [x * (1.7 - (k % 3) * 0.25), 0.62 + (k % 3) * 0.2, z * (1.7 - (k % 3) * 0.25)], 0.05, TINT(0.72), TINT(1.05)));
    return s.build(new Shape().turn(0, 0, 6, [[0.12, 0], [0.42, 0.6], [0, 0.8]], [TINT(0.72), TINT(1)]));
  },
  fern: () => {
    const s = new Shape();
    ring(12, 0.5, (x, z, a, k) => s.blade([0, 0.05, 0], [x * 0.6, 0.42 + (k % 2) * 0.14, z * 0.6], [x * 1.15, 0.24 + (k % 2) * 0.2, z * 1.15], 0.1, '#3f7a34', '#68a346'));
    return s.build(hump(0.5, 0.5, '#3f7a34', '#5a9140'));
  },
  kale: () => {
    const s = new Shape();
    for (const [n, r, h, c] of [[7, 0.34, 0.16, '#7fa27c'], [6, 0.22, 0.26, TINT(0.78)], [4, 0.1, 0.32, TINT(1.1)]]) ring(n, r, (x, z) => s.blade([x * 0.15, 0.06, z * 0.15], [x * 0.75, h, z * 0.75], [x * 1.15, h * 0.85, z * 1.15], r * 0.5, c), n);
    return s.build(hump(0.38, 0.28, '#7fa27c', TINT(0.95)));
  },
  pumpkin: () => {
    const s = new Shape(), n = 10, R = [[0.1, 0.0], [0.27, 0.07], [0.31, 0.2], [0.22, 0.34], [0.05, 0.35]];
    s.turn(0, 0, n, R, [TINT(0.66), TINT(0.85), TINT(1), TINT(0.9)]);
    for (let i = 0; i < s.p.length; i += 3) { const a = Math.atan2(s.p[i + 2], s.p[i]), k = Math.round((a / (Math.PI * 2)) * n) % 2 ? 0.88 : 1.04; s.p[i] *= k; s.p[i + 2] *= k; } // (its ribs)
    s.turn(0.01, 0, 4, [[0.04, 0.33], [0.025, 0.45], [0, 0.45]], '#6b6a35');
    return s.build(new Shape().turn(0, 0, 6, [[0.14, 0], [0.31, 0.18], [0, 0.37]], [TINT(0.8), TINT(0.98)]), 0.05);
  },
  bale: () => {
    const s = new Shape(), q = (a, b, c, d, k) => s.tri(a, b, c, k).tri(a, c, d, k), x = 0.5, y = 0.42, z = 0.25, S = '#d9b75a', D = '#b8923f', T = '#e9cf7c';
    q([-x, 0, z], [x, 0, z], [x, y, z], [-x, y, z], S); q([x, 0, -z], [-x, 0, -z], [-x, y, -z], [x, y, -z], S);
    q([x, 0, z], [x, 0, -z], [x, y, -z], [x, y, z], D); q([-x, 0, -z], [-x, 0, z], [-x, y, z], [-x, y, -z], D); q([-x, y, z], [x, y, z], [x, y, -z], [-x, y, -z], T);
    for (const e of [-0.2, 0.2]) q([e - 0.02, y + 0.005, z], [e + 0.02, y + 0.005, z], [e + 0.02, y + 0.005, -z], [e - 0.02, y + 0.005, -z], '#8a5a2c'); // the twine
    return s.build();
  },
  // a shock of dried corn stalks tied round the middle
  shock: () => {
    const s = new Shape();
    s.turn(0, 0, 7, [[0.34, 0], [0.15, 0.95], [0.3, 1.6]], ['#b08a48', '#c9a45c']);
    s.turn(0, 0, 7, [[0.175, 0.88], [0.175, 1.02]], '#a8402c');
    ring(8, 0.26, (x, z, a, k) => s.blade([x * 0.7, 1.15, z * 0.7], [x * 1.3, 1.6 + (k % 2) * 0.12, z * 1.3], [x * 2.1, 1.5 + (k % 3) * 0.22, z * 2.1], 0.06, '#d4b36a', '#e2c987'));
    return s.build(new Shape().turn(0, 0, 5, [[0.34, 0], [0.16, 0.95], [0.46, 1.75]], ['#b08a48', '#cda95f']));
  },
  // cut evergreen boughs, snow on their tips
  bough: () => {
    const s = new Shape();
    s.turn(0, 0, 6, [[0.5, 0], [0.16, 0.36], [0, 0.62]], ['#35593f', '#456f4c']);
    ring(6, 0.5, (x, z) => s.blade([x * 0.2, 0.2, z * 0.2], [x * 0.7, 0.34, z * 0.7], [x * 1.1, 0.12, z * 1.1], 0.14, '#3f6747', '#e9edf4'), 0.4);
    return s.build(hump(0.52, 0.56, '#3b6144', '#7f9a88'));
  },
  // a holiday ornament as big as a beach ball, its gold cap
  ornament: () => {
    const s = new Shape();
    s.turn(0, 0, 8, [[0.12, 0.12], [0.31, 0.27], [0.34, 0.46], [0.22, 0.66], [0.06, 0.74]], [TINT(0.66), TINT(0.85), TINT(1.05), TINT(1.2)]);
    s.turn(0, 0, 5, [[0.07, 0.72], [0.07, 0.82], [0, 0.82]], '#e0b64a');
    return s.build(new Shape().turn(0, 0, 5, [[0.1, 0.12], [0.34, 0.42], [0, 0.76]], [TINT(0.75), TINT(1.1)]), 0.06);
  },
  twigs: () => {
    const s = new Shape();
    ring(10, 0.2, (x, z, a, k) => s.blade([x * 0.3, 0, z * 0.3], [x, 0.6, z], [x * (1.5 + (k % 3) * 0.3), 1.05 + (k % 3) * 0.14, z * (1.5 + (k % 3) * 0.3)], 0.022, '#a5382f', '#c9483a'));
    return s.build(new Shape().turn(0, 0, 4, [[0.05, 0], [0.24, 1.1]], '#ad4a42'));
  },
};
const FEAT = { bale: 0.6, ornament: 0.5, pumpkin: 0.4, shock: 0.8, canna: 0.8 }; // m: what must be over a pixel for one to be drawn (default 0.5)

// --- the seasons' planting plans ---------------------------------------------------------------------------------------
// each block its own pair of colours: [drift, drift, edging]
const TULIPS = [['#e23b3b', '#f6c934', '#7a5bd0'], ['#f08bb4', '#fbf3ef', '#8f6ae0'], ['#8a3fa8', '#f4a03a', '#f6e27a'], ['#f6c934', '#fbf3ef', '#5b6fd6'], ['#e8502f', '#f08bb4', '#fbf3ef']];
const ANNUALS = [['#e8452f', '#f2a322', '#a9c94a'], ['#d93a86', '#a9c94a', '#6c3a8a'], ['#f2a322', '#6c3a8a', '#a9c94a']];
const MUMS = [['#c8541f', '#e6b32c', '#8c2f45'], ['#8c2f45', '#e6b32c', '#c8541f'], ['#e6b32c', '#d9772a', '#a8402c']];
export const PUMPKINS = ['#e87a1e', '#e0691a', '#ef9232', '#f0e2c8'];

/** What stands at a spot: u m along the bed, e 0 at its edge … 1 on its centre line, in block k. [shape, colour, size]. */
function pick(k, u, e, side, r) {
  const drift = Math.sin(u * 0.62 + k) + 0.35 * Math.sin(u * 1.7 + k * 2) > 0 ? 0 : 1, edge = e < 0.45;
  if (MONTH === 3) return edge ? ['mound', r() < 0.5 ? '#7a5bd0' : '#f6e27a', 0.62] : ['daffodil', r() < 0.7 ? '#f6d02c' : '#fbf3d8', 1];
  if (SPRING) {
    const P = TULIPS[k % TULIPS.length];
    if (side && e > 0.6 && Math.sin(u * 1.1) > 0.72) return ['fern', null, 1.1];
    return edge && side ? ['mound', P[2], 0.72] : ['tulip', P[edge ? 1 - drift : drift], 1 + r() * 0.15];
  }
  if (SUMMER) {
    const P = ANNUALS[k % ANNUALS.length];
    if (edge) return ['mound', r() < 0.3 ? P[2] : P[drift], 0.9 + r() * 0.2];
    return drift ? ['canna', P[0], 0.9 + r() * 0.25] : r() < 0.45 ? ['grass', '#9dbb58', 1.15] : ['mound', P[1], 1.15];
  }
  if (AUTUMN) {
    const P = MUMS[k % MUMS.length];
    if (edge) return Math.sin(u * 0.9 + k) > 0.35 ? ['kale', r() < 0.6 ? '#9a5aa8' : '#f0ead8', 1.05] : ['mound', P[drift], 0.95];
    return drift ? ['grass', '#d9b878', 1.25] : ['mound', P[2], 1.15];
  }
  if (r() < 0.25) return null; // (winter: gaps of snow)
  return !edge && drift ? ['twigs', null, 1 + r() * 0.3] : ['bough', null, 0.9 + r() * 0.3];
}

/** Plant a bed: `at(u, v)` its frame (u along, v across, both m from its middle), half sizes hu(v) and hv(u). */
export function plantBed(out, { at, hu, hv, y, k, side, trees, rot, choose = pick, extras = [] }, r) { // (choose: another street's plan; extras: [kind, u, v, size, colour, room])
  const taken = [...trees.map((u) => [u, 0, 0.45]), ...extras.map(([, u, v, , , q]) => [u, v, q])];
  const add = (kind, u, v, s, tint, turn = r() * 6.3) => { const [x, z] = at(u, v); (out[kind] ??= []).push({ x, z, y, s, rot: turn, tint }); };
  if (HARVEST && hu > 2.2 && choose === pick) { // the harvest groups: a corn shock, a bale or two and a heap of pumpkins, every dozen metres
    const n = Math.max(1, Math.round((hu * 2) / 13));
    for (let i = 0; i < n; i++) {
      let u = -hu + ((i + 0.5) * hu * 2) / n;
      if (trees.some((t) => Math.abs(t - u) < 1.6)) u += 2.1;
      if (Math.abs(u) > hu - 1.3) continue;
      const w = Math.min(hv(u), 1.1);
      add('shock', u, 0, 1 + r() * 0.15, null);
      add('bale', u + 0.95, -w * 0.25, 1, null, rot + 1.4 + r() * 0.35);
      for (let j = 0; j < 7; j++) add('pumpkin', u - 0.5 + (j % 4) * 0.52 + r() * 0.15, (j < 4 ? 1 : -1) * w * (0.5 + r() * 0.16), 0.75 + r() * 0.55, PUMPKINS[Math.floor(r() * 3.6)]);
      taken.push([u + 0.3, 0, 1.25]);
    }
  }
  for (const [kind, u, v, s, tint] of extras) add(kind, u, v, s, tint);
  const STEP = 0.84;
  for (let u = -hu + 0.42; u <= hu - 0.3; u += STEP) {
    const w = hv(u) - 0.3, rows = Math.max(3, Math.round((w * 2) / STEP) + 1); // (always a middle row: the tall ones)
    for (let j = 0; j < rows; j++) {
      const v = (-w + (j / (rows - 1)) * w * 2) * (side ? 1.12 : 1), uu = u + (j % 2 ? STEP / 2 : 0) + (r() - 0.5) * 0.14;
      if (uu > hu - 0.25 || taken.some(([a, b, q]) => Math.hypot(a - uu, (b - v) * 0.8) < q)) continue;
      const p = choose(k, uu, 1 - Math.abs(-1 + (2 * j) / (rows - 1)), side, r);
      if (p) add(p[0], uu, v, p[2] * (side && j % (rows - 1) === 0 ? 0.78 : 1), p[1]); // (a narrow bed's edging: smaller)
    }
  }
}

// --- the trees ---------------------------------------------------------------------------------------------------------
// The city's standard tree (trees.js), with its seasons. Over the holidays they carry white lights, so they are instances then.
const treeSeed = (i) => { const q = treeRng(i + 900); let n = 0; return () => (++n === 3 ? 0.99 : q()); }; // (the third draw picks a pine: never here)

/** A bare tree wound with lights, for a crown of radius 1 (trees.js' proportions). */
function litTreeGeometry() {
  const BASE = CROWN_BASE, limbs = bareLimbs(9);
  const limb = (pb, p, q, a, b) => {
    const A = new THREE.Vector3(...p), d = new THREE.Vector3(...q).sub(A), l = d.length();
    put(pb, new THREE.CylinderGeometry(b, a, l, 4, 1, true).translate(0, l / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(...p), PALETTE.trunk, 0, 0);
  };
  const make = (far) => {
    const pb = new PartBuilder();
    limb(pb, [0, 0, 0], [0, BASE, 0], 0.12, 0.1);
    limb(pb, [0, BASE, 0], [0.04, BASE + 1.85, -0.03], 0.1, 0.015);
    for (const [p, m, q] of limbs) {
      limb(pb, p, m, 0.05, 0.035); limb(pb, m, q, 0.035, 0.01);
      if (!far) for (const t of twigs([p, m, q])) limb(pb, m, t, 0.024, 0.008);
    }
    const bulb = (x, y, z, w) => put(pb, new THREE.TetrahedronGeometry(w).translate(x, y, z), '#ffdf9e', LAMP.head, 0);
    for (let i = 0, n = far ? 8 : 26; i < n; i++) { const a = i * (far ? 2.5 : 1.15); bulb(Math.cos(a) * 0.135, 0.2 + (i * 2.2) / n, Math.sin(a) * 0.135, far ? 0.09 : 0.046); } // wound up the trunk
    for (const L of limbs) for (let i = 0, n = far ? 3 : 10; i < n; i++) {
      const u = ((i + 0.7) / n) * 2, [p, q] = u < 1 ? [L[0], L[1]] : [L[1], L[2]], f = u % 1, j = i * 2.3;
      bulb(p[0] + (q[0] - p[0]) * f + Math.cos(j) * 0.06, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f + Math.sin(j) * 0.06, far ? 0.095 : 0.05);
    }
    return pb.build().geometry;
  };
  const g = make(false);
  g.userData.lod = { geometry: make(true), feat: 0.16 };
  return g;
}

/** A metre of the picket fence (along x): four square pickets through one rail. */
function fenceGeometry() {
  const s = new Shape(), bar = (x0, x1, y0, y1, d) => { for (const e of [1, -1]) { const A = [e > 0 ? x0 : x1, y0, e * d], B = [e > 0 ? x1 : x0, y0, e * d], C = [B[0], y1, e * d], D = [A[0], y1, e * d]; s.tri(A, B, C, IRON).tri(A, C, D, IRON); } };
  bar(-0.5, 0.5, 0.13, 0.17, 0.015);
  for (let i = 0; i < 4; i++) bar(-0.4 + i * 0.25 - 0.022, -0.4 + i * 0.25 + 0.022, 0, 0.34, 0.022);
  return s.build();
}

// --- laying it out ------------------------------------------------------------------------------------------------------
/** A median planter's two sides up an island: runs of { z, a, b } (its west and east walls), broken round signal posts. */
function medianRuns(ctx, isle) {
  const posts = ctx.poles.list.filter((p) => p.kind !== 'twin' && inRing(p.x, p.z, isle.outer)), zs = isle.outer.map((p) => p[1]), runs = [];
  let run = null;
  for (let z = Math.min(...zs) + 0.5; z < Math.max(...zs); z += 0.5) {
    const xs = [];
    isle.outer.forEach(([ax, az], i) => { const [bx, bz] = isle.outer[(i + 1) % isle.outer.length]; if ((az > z) !== (bz > z)) xs.push(ax + ((bx - ax) * (z - az)) / (bz - az)); });
    const a = Math.min(...xs) + 0.4, b = Math.max(...xs) - 0.4;
    if (xs.length && b - a > 1.5 && !posts.some((p) => Math.abs(p.z - z) < 1.5)) { if (!run) runs.push((run = [])); run.push({ z, a, b }); } else run = null;
  }
  return runs.filter((q) => q.length > 8);
}

const edgeDist = (x, z, ring) => {
  let best = Infinity;
  ring.forEach(([ax, az], i) => { const [bx, bz] = ring[(i + 1) % ring.length], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t)); });
  return best;
};

/** A bed of any shape (the bridge plaza's, the Water Tower's): the same plants, the edging round its rim. */
function plantShape(out, outer, y, k, r) {
  const xs = outer.map((p) => p[0]), zs = outer.map((p) => p[1]), groups = [], STEP = 1.1;
  const add = (kind, x, z, s, tint, rot = r() * 6.3) => (out[kind] ??= []).push({ x, z, y, s, rot, tint });
  if (HARVEST) for (let x = Math.min(...xs) + 3; x < Math.max(...xs); x += 8) for (let z = Math.min(...zs) + 3; z < Math.max(...zs); z += 8) {
    if (!inRing(x, z, outer) || edgeDist(x, z, outer) < 1.7) continue;
    groups.push([x, z]);
    add('shock', x, z, 1.1, null); add('bale', x + 0.95, z - 0.3, 1, null, r() * 3);
    for (let j = 0; j < 7; j++) add('pumpkin', x + Math.cos(j * 0.9) * 0.95, z + Math.sin(j * 0.9) * 0.95, 0.8 + r() * 0.55, PUMPKINS[Math.floor(r() * 3.6)]);
  }
  for (let x = Math.min(...xs); x < Math.max(...xs); x += STEP) for (let z = Math.min(...zs); z < Math.max(...zs); z += STEP) {
    const px = x + (r() - 0.5) * 0.35, pz = z + (r() - 0.5) * 0.35;
    if (!inRing(px, pz, outer) || groups.some(([a, b]) => Math.hypot(a - px, b - pz) < 1.6)) continue;
    const d = edgeDist(px, pz, outer);
    if (d < 0.6) continue;
    const q = pick(k, pz * 0.7 + Math.sin(px * 0.45) * 2.4, Math.min(1, (d - 0.3) / 1.9), true, r);
    if (q) add(q[0], px, pz, q[2] * (d < 1.15 ? 1 : 1.25), q[1]);
  }
}

/** Drop the points of a line that lie within `tol` of the chord past them. */
const thin = (P, tol) => {
  if (P.length < 3) return P;
  const [a, b] = [P[0], P[P.length - 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let best = tol, at = 0;
  for (let i = 1; i < P.length - 1; i++) { const d = Math.abs((P[i][0] - a[0]) * (b[1] - a[1]) - (P[i][1] - a[1]) * (b[0] - a[0])) / l; if (d > best) { best = d; at = i; } }
  return at ? [...thin(P.slice(0, at + 1), tol).slice(0, -1), ...thin(P.slice(at), tol)] : [a, b];
};

/** A concrete planter of any shape: its wall, the coping round its top, solid. */
export function raisedBed({ B, world }, outer, h) {
  let a = 0;
  outer.forEach(([x, z], i) => { const [x1, z1] = outer[(i + 1) % outer.length]; a += x * z1 - x1 * z; });
  B.extrude({ outer, holes: [] }, SLAB_H, SLAB_H + h, SOIL, CONCRETE);
  B.sweep(outer.flat(), true, a < 0 ? -0.04 : -0.26, a < 0 ? 0.26 : 0.04, SLAB_H + h - 0.1, SLAB_H + h + 0.06, WINTER ? '#f1f3f8' : CAP);
  world.addPolygon(outer);
}

/** The planters, beds, fences, trees and this month's planting. Counts for the stats. */
export function buildMagMile(ctx) {
  const { map, B, world, surface } = ctx, r = mulberry32(1993), out = {}, trees = [], fence = [], stats = { medians: 0, beds: 0 };
  const crossings = [...new Set(map.nodes.filter((n) => n.major >= 3 && n.x > 150 && n.x < 190 && n.z > Z0 - 20 && n.z < Z1 + 20).map((n) => Math.round(n.z / 40)))].sort((a, b) => a - b);
  const block = (z) => crossings.filter((c) => c * 40 < z).length; // (which block: it picks the colours)
  const tree = (x, z, y, s) => { if (!map.noLamps?.some((q) => Math.hypot(q[0] - x, q[1] - z) < q[2])) { trees.push({ x, z, y, s, rot: r() * 6.3 }); return true; } return false; };

  const raised = (outer, h) => raisedBed(ctx, outer, h);
  for (const { outer } of map.mileBeds ?? []) {
    raised(outer, BED + 0.1);
    plantShape(out, outer, SLAB_H + BED + 0.1, block(outer[0][1]), r);
  }

  for (const isle of islands(map)) for (const run of medianRuns(ctx, isle)) {
    const n = run.length, blunt = (q, i) => { const t = Math.min(1, Math.min(i, n - 1 - i) / 2), m = (q.a + q.b) / 2, h = ((q.b - q.a) / 2) * (0.62 + 0.38 * Math.sqrt(t)); return { z: q.z, a: m - h, b: m + h }; };
    const Q = run.map(blunt), outer = [...thin(Q.map((q) => [q.a, q.z]), 0.06), ...thin(Q.map((q) => [q.b, q.z]), 0.06).reverse()];
    raised(outer, WALL);
    const mid = (run[0].z + run[n - 1].z) / 2, hu = (run[n - 1].z - run[0].z) / 2, q = (u) => Q[Math.max(0, Math.min(n - 1, Math.round((u + hu) / 0.5)))];
    const y = SLAB_H + WALL, k = block(mid), stand = [], lamps = ctx.poles.list.filter((p) => p.kind === 'twin' && inRing(p.x, p.z, outer));
    const count = Math.floor((hu * 2) / 12);
    for (let i = 0; i < count; i++) { // the ornamental trees, clear of the lamps
      const u = -hu + ((i + 0.5) * hu * 2) / count, c = q(u);
      if (lamps.some((p) => Math.abs(p.z - (mid + u)) < 3.2) || !tree((c.a + c.b) / 2, mid + u, y, 0.56 + r() * 0.08)) continue;
      stand.push(u);
    }
    for (const p of lamps) stand.push(p.z - mid);
    plantBed(out, { at: (u, v) => { const c = q(u); return [(c.a + c.b) / 2 + v, mid + u]; }, hu: hu - 0.25, hv: (u) => (q(u).b - q(u).a) / 2 - 0.2, y, k, side: false, trees: stand, rot: 0 }, r);
    stats.medians++;
  }

  // the sidewalk beds: where a strip behind the kerb is free, with room left to walk past it
  const t = {}, W = 2.1, TOP = 1.6, done = [];
  const near = (x, z, list, d) => list.some((p) => Math.hypot(p.x - x, p.z - z) < d);
  for (const e of map.edges) {
    if (!STREET.test(e.name ?? '') || e.bridge) continue;
    const pl = new Polyline(e.pts.flat()), A = map.nodes[e.a], N = map.nodes[e.b];
    for (const side of [-1, 1]) {
      const spot = (s, over) => { pl.sample(s, t); const off = side * (map.curbAt(e, side, t.x, t.z) + 0.5 + over); return [t.x - t.dz * off, t.z + t.dx * off]; };
      const free = (s) => {
        const [x, z] = spot(s, W / 2);
        if (z < Z0 || z > Z1 || ctx.decks?.query(x, z).length || !ctx.onSidewalk(x, z, W / 2 + 0.1)) return false;
        if (near(x, z, ctx.busStops ?? [], 8) || near(x, z, ctx.signPosts ?? [], 2.6) || near(x, z, map.subway ?? [], 8) || near(x, z, done, 2)) return false;
        for (const over of [W + 0.9, W + 2.2]) { const [px, pz] = spot(s, over); if (surface.heightAt(px, pz) < SLAB_H - 0.01 || world.hits(px, pz, 0.6)) return false; } // (the way past)
        return true;
      };
      const runs = [];
      let s0 = null;
      const end = e.len - Math.max(7, N.clear + 4);
      for (let s = Math.max(7, A.clear + 4); s <= end + 0.5; s += 0.5) {
        const ok = s <= end && free(s);
        if (ok && s0 == null) s0 = s;
        if (!ok && s0 != null) { runs.push([s0, s - 0.5]); s0 = null; }
      }
      for (const [a, b] of runs) {
        const room = b - a - 1, n = Math.max(1, Math.round(room / 24)), pitch = room / n, L = Math.round(Math.min(15, pitch - (pitch > 12 ? 4.5 : 0)) - 0.5); // (L: the top's length, whole fence panels)
        if (L < 5) continue;
        for (let i = 0; i < n; i++) {
          const s = a + 0.5 + pitch * (i + 0.5), [cx, cz] = spot(s, W / 2), dx = t.dx, dz = t.dz; // (spot leaves the street's way in t)
          const at = (u, v) => [cx + dx * u - dz * v, cz + dz * u + dx * v], P = (u, v, y) => { const q = at(u, v); return [q[0], y, q[1]]; };
          const hu = L / 2, hv = TOP / 2, fu = hu + 0.25, fv = W / 2, y0 = SLAB_H, y1 = SLAB_H + BED;
          const turned = (v) => [-dz * v, 0.5, dx * v];
          for (const v of [-1, 1]) B.face(P(-v * fu, v * fv, y0), P(v * fu, v * fv, y0), P(v * hu, v * hv, y1), P(-v * hu, v * hv, y1), turned(v), CONCRETE, { size: L });
          for (const u of [-1, 1]) B.face(P(u * fu, u * fv, y0), P(u * fu, -u * fv, y0), P(u * hu, -u * hv, y1), P(u * hu, u * hv, y1), [dx * u, 0.5, dz * u], CONCRETE, { size: L });
          B.face(P(-hu, -hv, y1), P(-hu, hv, y1), P(hu, hv, y1), P(hu, -hv, y1), [0, 1, 0], SOIL, { size: L });
          world.addPolygon([at(-fu, -fv), at(fu, -fv), at(fu, fv), at(-fu, fv)]);
          for (let j = 0; j < 4; j++) done.push({ x: at(-hu + (j * L) / 3, 0)[0], z: at(-hu + (j * L) / 3, 0)[1] });
          const rot = Math.atan2(-dz, dx);
          for (const v of [-1, 1]) for (let j = 0; j < L; j++) { const [x, z] = at(-hu + 0.5 + j, v * (hv - 0.07)); fence.push({ x, z, y: y1, rot, s: 1, w: 1 }); }
          for (const u of [-1, 1]) { const [x, z] = at(u * (hu - 0.07), 0); fence.push({ x, z, y: y1, rot: rot + Math.PI / 2, s: 1, w: TOP - 0.14 }); }
          const stand = [], m = Math.max(1, Math.round(L / 7));
          for (let j = 0; j < m; j++) { const u = -hu + ((j + 0.5) * L) / m, [x, z] = at(u, 0); if (tree(x, z, y1, 0.74 + r() * 0.12)) stand.push(u); }
          plantBed(out, { at, hu: hu - 0.12, hv: () => hv - 0.12, y: y1, k: block(cz), side: true, trees: stand, rot }, r);
          stats.beds++;
        }
      }
    }
  }

  emitPlanting(ctx, out, trees, 'mile');
  plantSet(ctx, fence, fenceGeometry(), plantingMaterial(), 'mile-fence', { cast: false, feat: 0.28 });
  return { ...stats, trees: trees.length, fence: fence.length, plants: Object.fromEntries(Object.entries(out).map(([k, l]) => [k, l.length])) };
}

// --- everything planted, as instances ------------------------------------------------------------------------------------
function plantSet(ctx, list, geometry, material, name, opts) {
  if (!list.length) return;
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
  const tints = list.some((p) => p.tint), set = new PropSet(geometry, material, list, name, tints, opts);
  list.forEach((p, i) => {
    set.setMatrixAt(i, M.compose(V.set(p.x, groundAt(p.x, p.z) + p.y, p.z), Q.setFromAxisAngle(UP, p.rot), S.set(p.s * (p.w ?? 1), p.s, p.s)));
    if (tints) set.setColorAt(i, C.set(p.tint ?? '#ffffff'));
  });
  (ctx.dynamic ??= []).push(...set.meshes);
  (ctx.propSets ??= []).push(set);
}
/** A street's plants ({ kind: [{ x, z, y, s, rot, tint }] }) and trees ([{ x, z, y, s, rot }]); `seed`: its trees' own. */
export function emitPlanting(ctx, out, trees, name, seed = 0) {
  if (LIGHTS) plantSet(ctx, trees.map((t, i) => ({ ...t, s: (1.5 + treeSeed(i + seed)()) * t.s })), litTreeGeometry(), thinLampMaterial(), `${name}-trees`, { feat: Infinity }); // (s: the crown's radius, by treeAt's own first draw)
  else trees.forEach((t, i) => treeAt(ctx.B, t.x, t.z, t.y, treeSeed(i + seed), { scale: t.s, patch: false }));
  for (const [kind, list] of Object.entries(out)) plantSet(ctx, list, PLANTS[kind](), plantingMaterial(), `${name}-${kind}`, { cast: false, feat: FEAT[kind] ?? 0.5 });
}
