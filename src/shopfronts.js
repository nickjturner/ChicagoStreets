// shopfronts.js — street-level shop and restaurant fronts, only where the map says there are shops:
//   • the shopping corridors — State St through the Loop and the Magnificent Mile (N Michigan Ave north of the
//     river) — on every building front facing them, in big store units (14–20 m);
//   • anywhere else, only on buildings OSM maps as shops or places to eat: the bake files each shop=* / dining
//     amenity=* point under its building (`pois`: [x, z, kind]) and marks buildings mapped as shops themselves
//     (`shop`); a point dresses the stretch of its building's street front nearest it, a shop building all of them;
//   • Printer's Row's Dearborn fronts (the old printing-house lofts with restaurants at street level);
//   • the Financial District's sidewalk cafés (street-dining.js): the front behind each becomes the café, under the
//     café's own awning;
//   • the downtown grocery stores, where the real ones are (groceries.js): a long glass front onto aisles and produce,
//     sliding doors under a canopy, a big sign over the cornice and a row of shopping carts by the door (props.js).
// Everything else keeps the facade shader's street level: lobbies, recessed glass entries and a muted trim band.
//
// A dressed front: the ground floor parted from the floors above by a stone cornice (~4.5 m), piers between the
// units, and in each unit a window onto a lit interior (a picture from the shop atlas, shop-atlas.js — racks of
// clothes, shelving, papered-over glass when the shop is empty, or booths / a bar / a café counter behind a dark lower
// panel when it's a place to eat), a door set back in its frame, a sign band and, on many, an awning (navy, burgundy,
// dark green or charcoal) over the sidewalk. Matched places get a blade sign saying what they are (CAFE, DINER, GRILL,
// BAR, EAT for any other restaurant, OPEN for a shop), standing out over the sidewalk where the chase cam sees it down
// the street. It all merges into the static city — the windows and sign faces into the building shells' own meshes —
// so it adds no draw calls, no colliders, and no sidewalk furniture moves for it.
//
// Planned early (planShopfronts, before the colliders), built late (emitShopfronts, once the cafés and the popcorn
// shops have claimed their fronts).
import * as THREE from 'three';
import { SLAB_H, mulberry32, inRing, distToL } from './mapData.js';
import { isPostOffice } from './post-office.js';
import { arcadeTrim } from './arcades.js';
import { TILE, SIGN, NAME_BOARD, BANNER, BANNER_ASPECT } from './shop-atlas.js';
import { GROCERS, GROCERY_LOOKS } from './groceries.js';

const CORRIDORS = [
  { name: /^(n|s)\.? state st/i, zMin: -170, zMax: 1130 }, // State St: Wacker → Congress
  { name: /^n\.? michigan ave/i, zMin: -Infinity, zMax: -380 }, // the Magnificent Mile, north of the river
];
const DEARBORN = /\bDearborn St\b/; // (Printer's Row: buildings the bake marks `pr`)

// each kind of place: its interior picture(s), its blade sign, and how likely an awning, a lit window after dark, a sign
const KINDS = {
  cafe: { tiles: [TILE.CAFE], word: 'CAFE', dining: true, awning: 0.85, lit: 0.9, sign: 1 },
  bar: { tiles: [TILE.BAR], word: 'BAR', dining: true, awning: 0.55, lit: 0.95, sign: 1 },
  diner: { tiles: [TILE.BOOTHS], word: 'DINER', dining: true, awning: 0.8, lit: 0.92, sign: 1 },
  grill: { tiles: [TILE.BOOTHS, TILE.BAR], word: 'GRILL', dining: true, awning: 0.75, lit: 0.92, sign: 1 },
  eat: { tiles: [TILE.BOOTHS, TILE.BOOTHS, TILE.CAFE], word: 'EAT', dining: true, awning: 0.8, lit: 0.9, sign: 1 },
  apparel: { tiles: [TILE.APPAREL, TILE.BOUTIQUE, TILE.DENIM], word: 'OPEN', awning: 0.45, lit: 0.72, sign: 0.5 }, // (the shader mixes the three pane by pane)
  goods: { tiles: [TILE.GOODS], word: 'OPEN', awning: 0.45, lit: 0.72, sign: 0.5 },
  closed: { tiles: [TILE.CLOSED], word: null, awning: 0.1, lit: 0, sign: 0 },
};
const ROW_MIX = ['eat', 'eat', 'cafe', 'bar', 'diner', 'goods', 'apparel']; // Printer's Row with nothing mapped: mostly places to eat

// muted (user: shop awnings were too colourful): navy, burgundy, dark green, charcoal
export const AWNINGS = ['#1f2b44', '#5b2633', '#233f30', '#2d2f35']; // (the sidewalk cafés' too: street-dining.js)
const FASCIA = ['#2a2a33', '#3b2f2f', '#24323f', '#2f3a32', '#4a4048', '#e3ddcf'];
const FASCIA_DINING = ['#3b2f2f', '#2f3a32', '#24323f', '#2a2a33', '#3a2a22'];
const TRIM = ['#d3cab8', '#bdb3a0', '#9a9184', '#46434a']; // the stone cornice and piers
const PANELS = [...AWNINGS, '#1c1c22']; // blade signs
export const CREAM = '#e9e2cf';
const FRAME = '#2b2d36', DOOR = '#23252e', RISER = '#4e4a56', LETTER = '#f6efd9', GLASS = '#3a3a42';
const IRON = '#1f2c28', IRON_ORN = '#30423b', IRON_GLASS = '#b8d6e6';

const Y0 = SLAB_H; // the sidewalk
const PIER_W = 0.45, GLASS_LO = 0.5, GLASS_HI = 3.45, FASCIA_HI = 4.25, CORNICE = [4.3, 4.62], PANE = 4.6;
const SIGN_LO = 4.75, SIGN_HI = 7.15, SIGN_OUT = [0.25, 1.15];

/** Distance from (x, z) to a front's wall line (its segment), and how far along it. */
function onFront(f, x, z) {
  const a = (x - f.ax) * f.tx + (z - f.az) * f.tz, c = Math.max(0, Math.min(f.L, a));
  return { a, d: Math.hypot(x - f.ax - f.tx * c, z - f.az - f.tz * c) };
}

/** Share of a building's outline its street-level parts cover (city.js groundCoverage: < 0.75 → a podium is drawn). */
function groundCoverage(b) {
  const xs = b.o.map((p) => p[0]), zs = b.o.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const step = Math.max(1.5, Math.max(x1 - x0, z1 - z0) / 40), ground = b.parts.filter((p) => (p.m ?? 0) < 1);
  let tot = 0, hit = 0;
  for (let x = x0 + step / 2; x < x1; x += step) for (let z = z0 + step / 2; z < z1; z += step) {
    if (!inRing(x, z, b.o)) continue;
    tot++;
    if (ground.some((p) => inRing(x, z, p.o))) hit++;
  }
  return tot ? hit / tot : 1;
}

/**
 * Which building fronts get shops, and what kind (before the colliders: it only reads the map and the ground).
 * Returns the plan, with cafe() / take() for the cafés and the popcorn shops to claim theirs before it's built.
 */
export function planShopfronts(ctx) {
  const { map, decks, surface } = ctx;
  const onWalk = (x, z) => surface.heightAt(x, z) >= SLAB_H - 0.01;
  // the streets a front can face (at grade), filed by 50 m square (padded by 20 m: a probe looks in its own square)
  const CELL = 50, cells = new Map(), key = (i, j) => i * 65536 + j;
  let corrBox = null;
  for (const e of map.edges) {
    if (e.minor || e.lvl < 0 || decks?.byEdge?.get(e) || e.openBridge) continue;
    const corr = CORRIDORS.find((c) => c.name.test(e.name ?? '')), dear = DEARBORN.test(e.name ?? '');
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], mz = (az + bz) / 2;
      const s = { ax, az, bx, bz, w: e.w, corr: corr && mz >= corr.zMin && mz <= corr.zMax ? corr : null, dear };
      if (s.corr) {
        corrBox ??= { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
        corrBox.x0 = Math.min(corrBox.x0, ax, bx); corrBox.x1 = Math.max(corrBox.x1, ax, bx);
        corrBox.z0 = Math.min(corrBox.z0, az, bz); corrBox.z1 = Math.max(corrBox.z1, az, bz);
      }
      for (let ci = Math.floor((Math.min(ax, bx) - 20) / CELL); ci <= Math.floor((Math.max(ax, bx) + 20) / CELL); ci++)
        for (let cj = Math.floor((Math.min(az, bz) - 20) / CELL); cj <= Math.floor((Math.max(az, bz) + 20) / CELL); cj++) {
          const k = key(ci, cj);
          (cells.get(k) ?? cells.set(k, []).get(k)).push(s);
        }
    }
  }
  // the street a wall at (mx, mz) looks onto: running along it, in front of it, within a sidewalk's reach
  const facing = (mx, mz, tx, tz, nx, nz) => {
    let best = null, bd = Infinity;
    for (const g of cells.get(key(Math.floor(mx / CELL), Math.floor(mz / CELL))) ?? []) {
      const dx = g.bx - g.ax, dz = g.bz - g.az, L = Math.hypot(dx, dz) || 1;
      if (Math.abs((dx * tx + dz * tz) / L) < 0.8) continue;
      const t = Math.max(0, Math.min(1, ((mx - g.ax) * dx + (mz - g.az) * dz) / (L * L)));
      const px = g.ax + dx * t, pz = g.az + dz * t, d = Math.hypot(mx - px, mz - pz);
      if (d > g.w / 2 + 15 || d >= bd || (px - mx) * nx + (pz - mz) * nz < d * 0.8) continue;
      bd = d;
      best = g;
    }
    return best;
  };
  // buildings filed by 64 m square (the cafés look up the wall behind them)
  const BC = 64, bCells = new Map();
  for (const b of map.buildings) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of b.o) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    for (let i = Math.floor(x0 / BC); i <= Math.floor(x1 / BC); i++) for (let j = Math.floor(z0 / BC); j <= Math.floor(z1 / BC); j++) {
      const k = key(i, j);
      (bCells.get(k) ?? bCells.set(k, []).get(k)).push(b);
    }
  }

  // a building's street fronts: ring edges with a sidewalk in front and a street beyond it
  const memo = new Map();
  const frontsOf = (b) => {
    let fr = memo.get(b);
    if (fr) return fr;
    memo.set(b, (fr = []));
    if ((b.H ?? 0) < 4.6 || b.m || b.sullivan || isPostOffice(b)) return fr;
    // where the drawn walls are: the outline, unless its mapped parts stand back from it (city.js: no podium then)
    const ground = b.parts && groundCoverage(b) >= 0.75 ? b.parts.filter((p) => (p.m ?? 0) < 1) : null;
    const solid = ground ? (x, z) => ground.some((p) => inRing(x, z, p.o)) : () => true;
    const ring = b.o, n = ring.length;
    for (let i = 0; i < n; i++) {
      const wall = arcadeTrim(b, ...ring[i], ...ring[(i + 1) % n]); // (not across an arcade: its shops are behind the walk)
      if (!wall) continue;
      const [ax, az, bx, bz] = wall, L = Math.hypot(bx - ax, bz - az);
      if (L < 3.5) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L, mx = (ax + bx) / 2, mz = (az + bz) / 2;
      let nx = tz, nz = -tx;
      if (inRing(mx + nx * 0.3, mz + nz * 0.3, ring)) { nx = -nx; nz = -nz; } // outward
      if (!onWalk(mx + nx * 1.5, mz + nz * 1.5)) continue; // a sidewalk (or a plaza) in front
      const st = facing(mx, mz, tx, tz, nx, nz);
      if (!st) continue;
      fr.push({ b, i, ax, az, tx, tz, nx, nz, L, corr: !!st.corr, dear: st.dear, solid, runs: [], pois: [], cafes: [], taken: [] });
    }
    return fr;
  };

  const active = new Set();
  /** A stretch `w` m wide round `a` along front f (slid to fit), or the given [a0, a1]. */
  const addRun = (f, a0, a1, mode) => {
    a0 = Math.max(0.5, a0);
    a1 = Math.min(f.L - 0.5, a1);
    if (a1 - a0 < 2.4) return null;
    const r = { a0, a1, mode };
    f.runs.push(r);
    active.add(f);
    return r;
  };
  const around = (f, a, w, mode) => {
    w = Math.min(w, f.L - 1);
    const a0 = Math.min(Math.max(a - w / 2, 0.5), f.L - 0.5 - w);
    return addRun(f, a0, a0 + w, mode);
  };

  let pois = 0;
  for (const b of map.buildings) {
    const near = corrBox && b.o.some(([x, z]) => x > corrBox.x0 - 40 && x < corrBox.x1 + 40 && z > corrBox.z0 - 40 && z < corrBox.z1 + 40);
    if (!near && !b.pr && !b.shop && !b.pois) continue;
    const fr = frontsOf(b);
    for (const f of fr) {
      if (f.corr) addRun(f, 0.6, f.L - 0.6, 'corridor');
      else if (b.pr && f.dear) addRun(f, 0.6, f.L - 0.6, 'row');
      else if (b.shop) addRun(f, 0.6, f.L - 0.6, 'shop');
    }
    // each mapped place on the front nearest it (one deep inside a big building — a mall's food court — has none)
    for (const [x, z, kind] of b.pois ?? []) {
      let best = null, bd = 18;
      for (const f of fr) { const q = onFront(f, x, z); if (q.d < bd) { bd = q.d; best = f; } }
      if (!best || !KINDS[kind]) continue;
      const a = Math.max(0, Math.min(best.L, onFront(best, x, z).a));
      best.pois.push({ a, kind });
      pois++;
      if (!best.runs.some((r) => a >= r.a0 - 1 && a <= r.a1 + 1)) around(best, a, 8.4, 'poi');
    }
  }

  // the grocery stores (groceries.js): each given stretch of wall on the front it lies along (any piece of the building)
  const grocers = [];
  for (const site of GROCERS) {
    const pieces = map.buildings.filter((b) => b.id === site.id);
    let got = 0;
    for (const spec of site.fronts) {
      let hit = null;
      for (const b of pieces) for (const f of frontsOf(b)) {
        const P = onFront(f, ...spec.p), Q = onFront(f, ...spec.q);
        if (P.d < 2.5 && Q.d < 2.5 && (!hit || P.d + Q.d < hit.d)) hit = { f, P, Q, d: P.d + Q.d };
      }
      if (!hit) continue;
      const { f, P, Q } = hit, flip = Q.a < P.a; // (the fractions run from p to q, whichever way the front runs)
      const r = addRun(f, Math.min(P.a, Q.a), Math.max(P.a, Q.a), 'grocery');
      if (!r) continue;
      const at = (t) => (t == null ? null : flip ? r.a1 - t * (r.a1 - r.a0) : r.a0 + t * (r.a1 - r.a0));
      r.groc = { look: GROCERY_LOOKS[site.look], door: at(spec.door), sign: at(spec.sign), second: at(spec.second), name: site.name };
      got++;
    }
    grocers.push({ name: site.name, real: site.real, fronts: got, of: site.fronts.length });
  }

  return {
    active, pois, grocers,
    carts: [], // the grocery stores' cart rows, once built: { x, z, ux, uz, n } — first cart, along the wall, how many (props.js)
    overhangs: [], // what stands out over the sidewalk once built: awnings, blade signs, the grocery stores ({ x, z, r }: centre and reach)
    /** Does an awning or a blade sign stand out over the walk within r m of (x, z)? (crane-sites.js keeps clear) */
    overhangNear(x, z, r) {
      if (!this._ohGrid) {
        this._ohGrid = new Map();
        for (const o of this.overhangs) { const k = key(Math.floor(o.x / CELL), Math.floor(o.z / CELL)); (this._ohGrid.get(k) ?? this._ohGrid.set(k, []).get(k)).push(o); }
      }
      const n = Math.ceil((r + 12) / CELL), i0 = Math.floor(x / CELL), j0 = Math.floor(z / CELL);
      for (let i = i0 - n; i <= i0 + n; i++) for (let j = j0 - n; j <= j0 + n; j++)
        for (const o of this._ohGrid.get(key(i, j)) ?? []) if (Math.hypot(o.x - x, o.z - z) < r + o.r) return true;
      return false;
    },
    /**
     * A sidewalk café (street-dining.js) against a building wall: (x, z) on the wall, (nx, nz) out of it, `w` m of
     * front under its awning. That stretch becomes the place the tables belong to — what OSM says is there if it's a
     * place to eat, else a café — and keeps the café's own awning. False if there's no building front there.
     */
    cafe({ x, z, nx, nz, w }) {
      const ix = x - nx * 0.6, iz = z - nz * 0.6; // just inside the wall
      for (const b of bCells.get(key(Math.floor(ix / BC), Math.floor(iz / BC))) ?? []) {
        if (!inRing(ix, iz, b.o)) continue;
        for (const f of frontsOf(b)) {
          if (f.nx * nx + f.nz * nz < 0.9) continue;
          const q = onFront(f, x, z);
          if (q.d > 1.6) continue;
          around(f, q.a, w, 'cafe');
          f.cafes.push([q.a - w / 2, q.a + w / 2]);
          if (!f.pois.some((p) => KINDS[p.kind].dining && Math.abs(p.a - q.a) < 12)) f.pois.push({ a: q.a, kind: 'cafe', cafe: true });
          return true;
        }
      }
      return false;
    },
    /**
     * A wall that isn't a mapped building's — a landmark's own (Dearborn Station's east bay: the bar): a place of `kind`
     * from a0 to a1 along it (from (ax, az) toward (bx, bz)), facing (nx, nz); `cafe`: tables out front under their own
     * awning (so no awning of its own). No cornice: the landmark draws its own string courses.
     */
    wall({ id, H, ax, az, bx, bz, nx, nz }, kind, { a0, a1, cafe = false }) {
      const L = Math.hypot(bx - ax, bz - az);
      const f = { b: { id, H }, i: 0, ax, az, tx: (bx - ax) / L, tz: (bz - az) / L, nx, nz, L, corr: false, dear: false, solid: () => true, runs: [], pois: [{ a: (a0 + a1) / 2, kind }], cafes: cafe ? [[a0, a1]] : [], taken: [], noCornice: true };
      return addRun(f, a0, a1, 'poi') ? f : null;
    },
    /** A front someone else has built (a popcorn shop): the wall from p to q ([x, z]) is left alone. */
    take(p, q) {
      for (const f of active) {
        const A = onFront(f, p[0], p[1]), Bq = onFront(f, q[0], q[1]);
        if (A.d < 1.5 && Bq.d < 1.5) f.taken.push([Math.min(A.a, Bq.a), Math.max(A.a, Bq.a)]);
      }
    },
  };
}

/** Intervals [a0, a1] minus the `cut` ones (sorted, merged where they touch). */
function subtract(list, cut) {
  let out = list.slice().sort((p, q) => p[0] - q[0]);
  for (const [c0, c1] of cut) out = out.flatMap(([a0, a1]) => (c1 <= a0 || c0 >= a1 ? [[a0, a1]] : [[a0, c0], [c1, a1]].filter(([s, e]) => e - s > 0.01)));
  return out;
}

/** Build the planned fronts into the static city (after the cafés and the popcorn shops have claimed theirs). */
export function emitShopfronts(ctx) {
  const { B, map, surface } = ctx;
  const plan = ctx.shopfronts;
  const stats = { fronts: 0, units: 0, dining: 0, shops: 0, closed: 0, signs: 0, awnings: 0, cafes: 0, pois: plan?.pois ?? 0, grocers: 0 };
  for (const b of map.buildings) if (b.sullivan) sullivanIronFront(B, b);
  if (!plan) return stats;
  const onWalk = (x, z) => surface.heightAt(x, z) >= SLAB_H - 0.01;
  const nearL = (x, z) => !!map.elevated?.pieces && distToL(map.elevated, x, z) < 6.5;
  const PRI = { corridor: 4, row: 3, shop: 2, cafe: 1, poi: 0 };
  for (const f of plan.active) {
    const b = f.b;
    // a grocery store's stretch is its own (the rest of the front's units stop a pier short of it)
    const grocs = f.runs.filter((r) => r.mode === 'grocery' && !f.taken.some(([s, e]) => s < r.a1 && e > r.a0));
    const cut = [...f.taken, ...grocs.map((r) => [r.a0 - PIER_W, r.a1 + PIER_W])];
    // the runs merged where they meet (the stronger mode wins), less what others have built
    const sorted = f.runs.filter((r) => r.mode !== 'grocery').sort((p, q) => p.a0 - q.a0), runs = [];
    for (const r of sorted) {
      const last = runs[runs.length - 1];
      if (last && r.a0 < last.a1 + 1.2) { last.a1 = Math.max(last.a1, r.a1); if (PRI[r.mode] > PRI[last.mode]) last.mode = r.mode; }
      else runs.push({ ...r });
    }
    const pieces = runs.flatMap((r) => subtract([[r.a0, r.a1]], cut).map(([a0, a1]) => ({ ...r, a0, a1 }))).filter((r) => r.a1 - r.a0 >= 2.4);
    if (!pieces.length && !grocs.length) continue;
    stats.fronts++;
    const rng = mulberry32((((b.id % 2147483646) * 7 + f.i * 131 + 3) >>> 0) || 1);
    const trim = TRIM[(b.id >>> 3) % TRIM.length];
    const { tx, tz, nx, nz } = f, rot = Math.atan2(nx, nz);
    const at = (a, out) => [f.ax + tx * a + nx * out, f.az + tz * a + nz * out];
    const box3 = (a, out, y, sa, sy, sn, color, opts) => { const [x, z] = at(a, out); B.obox(x, y, z, sa, sy, sn, rot, color, opts); };
    const solidAt = (a) => { const [x, z] = at(a, -0.4); return f.solid(x, z); };
    // the ground floor parted from the floors above: a stone cornice along the whole front (where its wall is drawn)
    const cornice = (s, e) => { if (e - s > 1) box3((s + e) / 2, 0.15, Y0 + (CORNICE[0] + CORNICE[1]) / 2, e - s, CORNICE[1] - CORNICE[0], 0.3, trim); };
    for (const [s, e] of f.noCornice ? [] : subtract([[0.25, f.L - 0.25]], f.taken)) {
      const steps = Math.max(1, Math.ceil((e - s) / 2));
      let start = null, prev = s;
      for (let k = 0; k <= steps; k++) {
        const a = s + ((e - s) * k) / steps;
        if (solidAt(a)) { start ??= a; prev = a; }
        else { if (start != null) cornice(start, prev); start = null; }
      }
      if (start != null) cornice(start, prev);
    }
    for (const r of grocs) groceryFront(B, box3, at, r, { f, b, trim, onWalk, solidAt, stats, plan });
    const signs = [];
    for (const run of pieces) {
      // the run's units: big stores on the corridors; elsewhere one per mapped place (split half way between them)
      const inRun = f.pois.filter((p) => p.a >= run.a0 - 1 && p.a <= run.a1 + 1).sort((p, q) => p.a - q.a);
      const len = run.a1 - run.a0;
      let cuts = [];
      if (run.mode === 'corridor') { const n = Math.max(1, Math.round(len / (14 + rng() * 6))); for (let k = 1; k < n; k++) cuts.push(run.a0 + (len * k) / n); }
      else if (inRun.length >= 2) {
        for (let k = 1; k < inRun.length; k++) cuts.push((inRun[k - 1].a + inRun[k].a) / 2);
        cuts = cuts.filter((c, k) => c - (k ? cuts[k - 1] : run.a0) >= 4.5 && run.a1 - c >= 4.5);
      } else if (!inRun.length) { const n = Math.max(1, Math.round(len / (7 + rng() * 3))); for (let k = 1; k < n; k++) cuts.push(run.a0 + (len * k) / n); }
      const edges = [run.a0, ...cuts, run.a1];
      let skipped = false;
      for (let k = 0; k + 1 < edges.length; k++) {
        const u0 = edges[k], u1 = edges[k + 1], uc = (u0 + u1) / 2;
        if (!solidAt(uc) || !solidAt(u0 + 0.3) || !solidAt(u1 - 0.3)) { skipped = true; continue; } // (the wall stands back here)
        // what it is: the mapped place in it, else what the stretch is
        let poi = null;
        for (const p of inRun) if (p.a >= u0 - 0.5 && p.a <= u1 + 0.5 && (!poi || Math.abs(p.a - uc) < Math.abs(poi.a - uc))) poi = p;
        let kind = poi?.kind, matched = !!poi;
        if (!kind) {
          if (run.mode === 'row') { kind = ROW_MIX[Math.floor(rng() * ROW_MIX.length)]; matched = k === 0 || rng() < 0.5; }
          else if (run.mode === 'shop') { kind = b.shop === 'retail' ? (rng() < 0.5 ? 'apparel' : 'goods') : b.shop; matched = true; }
          else kind = rng() < 0.06 ? 'closed' : rng() < 0.5 ? 'apparel' : 'goods';
        }
        const K = KINDS[kind] ?? KINDS.goods;
        const cafeCover = f.cafes.some(([s, e]) => Math.min(e, u1) - Math.max(s, u0) > 0.3 * (u1 - u0));
        const unit = { u0, u1, K, matched, pier0: k === 0 || skipped, cafeCover, lit: rng() < K.lit, tile: K.tiles[Math.floor(rng() * K.tiles.length)] };
        skipped = false;
        shopUnit(B, box3, at, unit, { f, b, rng, trim, onWalk, nearL, signs, stats, overhangs: plan.overhangs });
        stats.units++;
        if (kind === 'closed') stats.closed++;
        else if (K.dining) stats.dining++;
        else stats.shops++;
        if (cafeCover) stats.cafes++;
      }
    }
  }
  return stats;
}

/** One shop unit between piers at u0 and u1 along the front: window, door, sign band, maybe an awning and a blade sign. */
function shopUnit(B, box3f, at, U, { f, b, rng, trim, onWalk, nearL, signs, stats, overhangs }) {
  const { u0, u1, K } = U, n2 = [f.nx, f.nz], size = u1 - u0;
  // every piece is filed as part of the whole front (draw-distance.js drops small things apart: none of these alone)
  const box3 = (a, out, y, sa, sy, sn, color, opts) => box3f(a, out, y, sa, sy, sn, color, { ...opts, size });
  for (const a of U.pier0 ? [u0, u1] : [u1]) box3(a, 0.1, Y0 + CORNICE[0] / 2, PIER_W, CORNICE[0], 0.24, trim); // the piers (shared with the next unit)
  const a0 = u0 + PIER_W / 2, a1 = u1 - PIER_W / 2, w = a1 - a0, ac = (a0 + a1) / 2;
  if (w < 2) return;
  // the door, set back in a frame at one end; the window across the rest
  const doorLeft = rng() < 0.5, dw = Math.max(1.1, Math.min(1.7, w * 0.28));
  const da = doorLeft ? a0 + dw / 2 + 0.14 : a1 - dw / 2 - 0.14;
  const g0 = doorLeft ? a0 + dw + 0.28 : a0, g1 = doorLeft ? a1 : a1 - dw - 0.28, gw = g1 - g0;
  if (gw > 1) {
    box3((g0 + g1) / 2, 0.06, Y0 + GLASS_LO / 2, gw, GLASS_LO, 0.12, RISER); // the stall riser
    // the panes: about PANE m each with their edges nudged a little, and about a third of neighbouring pairs made one
    // double-width window (never three in a row); each pane is a room of its own behind the glass (materials.js)
    const n = Math.max(1, Math.round(gw / PANE)), cuts = [];
    let merged = false;
    for (let m = 1; m < n; m++) {
      const c = g0 + (gw * (m + (rng() - 0.5) * 0.3)) / n;
      if (!merged && rng() < 0.35) { merged = true; continue; }
      merged = false;
      cuts.push(c);
    }
    const edges = [g0, ...cuts, g1];
    for (let m = 0; m + 1 < edges.length; m++) B.shopQuad(at(edges[m], 0.05), at(edges[m + 1], 0.05), Y0 + GLASS_LO, Y0 + GLASS_HI, n2, U.tile, U.lit, GLASS, 0, size);
    for (const c of cuts) box3(c, 0.09, Y0 + (GLASS_LO + GLASS_HI) / 2, 0.1, GLASS_HI - GLASS_LO, 0.1, FRAME); // mullions
  }
  for (const s of [-1, 1]) box3(da + s * (dw / 2 + 0.07), 0.15, Y0 + GLASS_HI / 2, 0.14, GLASS_HI, 0.3, FRAME); // the door's jambs…
  box3(da, 0.15, Y0 + 3.2, dw + 0.28, 0.5, 0.3, FRAME); // …and head, standing out round the door
  box3(da, 0.03, Y0 + 1.45, dw, 2.9, 0.05, DOOR); // the door, back in its frame
  B.shopQuad(at(da - dw * 0.3, 0.065), at(da + dw * 0.3, 0.065), Y0 + 1.0, Y0 + 2.6, n2, U.tile, U.lit, GLASS, 0, size); // its glass
  // the sign band, with a name board on it (no shop names: a plain lettering bar)
  const fascia = (K.dining ? FASCIA_DINING : FASCIA)[Math.floor(rng() * (K.dining ? FASCIA_DINING : FASCIA).length)];
  box3(ac, 0.08, Y0 + (GLASS_HI + FASCIA_HI) / 2, w + 0.1, FASCIA_HI - GLASS_HI, 0.16, fascia);
  if (K.word) { // (a flat board on the band, lit after dark: in the facade meshes, like the windows)
    const lw = Math.min(w * 0.5, 5), ym = Y0 + (GLASS_HI + FASCIA_HI) / 2;
    B.shopQuad(at(ac - lw / 2, 0.165), at(ac + lw / 2, 0.165), ym - 0.14, ym + 0.14, n2, NAME_BOARD, U.lit, fascia === '#e3ddcf' ? '#24242c' : LETTER, 0, size);
  }
  // an awning over the window and door, clear of the curb (a café's tables keep the café's own)
  if (!U.cafeCover && rng() < K.awning) {
    let walk = 0.4;
    while (walk < 6 && onWalk(...at(ac, walk))) walk += 0.2;
    const depth = Math.min(1.6, walk - 1.1);
    if (depth >= 0.9) {
      const col = AWNINGS[Math.floor(rng() * AWNINGS.length)], hi = Y0 + 3.42, lo = Y0 + 2.78, pitch = Math.atan2(hi - lo, depth);
      const [x, z] = at(ac, depth / 2);
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, Math.atan2(f.nx, f.nz), 0, 'YXZ')).setPosition(x, (hi + lo) / 2, z);
      B.mbox(m, w - 0.12, 0.08, depth / Math.cos(pitch), col, { size });
      overhangs.push({ x, z, r: w / 2 });
      box3(ac, depth, lo - 0.14, w - 0.12, 0.3, 0.05, K.dining && rng() < 0.5 ? CREAM : col, { cast: false }); // the valance
      stats.awnings++;
    }
  }
  // a blade sign by the door, saying what the place is (matched places only), out over the sidewalk
  if (!K.word || !U.matched || rng() >= K.sign || (b.H ?? 0) < Y0 + SIGN_HI + 0.5) return;
  const sa = doorLeft ? u0 + 0.05 : u1 - 0.05; // on the pier beside the door
  if (signs.some((q) => Math.abs(q - sa) < 6)) return;
  const tip = at(sa, SIGN_OUT[1] + 0.1);
  if (nearL(tip[0], tip[1]) || !onWalk(...at(sa, SIGN_OUT[1]))) return;
  signs.push(sa);
  overhangs.push({ x: tip[0], z: tip[1], r: 1 });
  const panel = PANELS[Math.floor(rng() * PANELS.length)], word = SIGN[K.word], ym = Y0 + (SIGN_LO + SIGN_HI) / 2, T = 0.14;
  box3(sa, (SIGN_OUT[0] + SIGN_OUT[1]) / 2, ym, T, SIGN_HI - SIGN_LO, SIGN_OUT[1] - SIGN_OUT[0], panel); // the panel
  for (const s of [-1, 1]) { // a face each way along the street
    const p = at(sa + s * (T / 2 + 0.006), SIGN_OUT[0]), q = at(sa + s * (T / 2 + 0.006), SIGN_OUT[1]);
    B.shopQuad(p, q, Y0 + SIGN_LO, Y0 + SIGN_HI, [f.tx * s, f.tz * s], word, true, panel, 0, size);
  }
  box3(sa, (SIGN_OUT[1] + 0.12) / 2, Y0 + SIGN_HI + 0.08, 0.07, 0.08, SIGN_OUT[1] + 0.12, FRAME); // its bracket
  stats.signs++;
}

// --- the grocery stores (groceries.js) -----------------------------------------------------------------------------
const DOOR_W = 2.6, CART_LEN = 0.95, CART_PITCH = 0.34, CARTS = 6;
/**
 * A grocery store's stretch of front, r.a0 → r.a1: glass bays between piers onto its aisles and produce (lit after
 * dark), sliding doors under a canopy with a nested row of carts beside them (placed by props.js), a fascia in the
 * store's colour and its big sign — on the wall over the cornice, or standing up off the roof's edge on a low
 * building — and a smaller second sign where it has one. All of it in the static city, like the other fronts.
 */
function groceryFront(B, box3f, at, r, { f, b, trim, onWalk, solidAt, stats, plan }) {
  const { look, door, sign, second } = r.groc, size = r.a1 - r.a0, n2 = [f.nx, f.nz];
  const box3 = (a, out, y, sa, sy, sn, color, opts) => box3f(a, out, y, sa, sy, sn, color, { ...opts, size });
  const walkTo = (a) => { let w = 0.4; while (w < 8 && onWalk(...at(a, w))) w += 0.2; return w; }; // (sidewalk out from the wall, m)
  // the doorway, kept clear of the ends
  let dr = null;
  if (door != null && size > DOOR_W + 3) {
    const c = Math.max(r.a0 + DOOR_W / 2 + 0.9, Math.min(r.a1 - DOOR_W / 2 - 0.9, door));
    dr = [c - DOOR_W / 2 - PIER_W / 2, c + DOOR_W / 2 + PIER_W / 2];
  }
  // glass bays about 4.8 m wide between piers, either side of the doorway
  for (const [s, e] of dr ? subtract([[r.a0, r.a1]], [dr]) : [[r.a0, r.a1]]) {
    const nb = Math.max(1, Math.round((e - s) / 4.8)), bw = (e - s) / nb;
    for (let k = 0; k <= nb; k++) box3(s + k * bw, 0.1, Y0 + CORNICE[0] / 2, PIER_W, CORNICE[0], 0.24, trim);
    for (let k = 0; k < nb; k++) {
      const g0 = s + k * bw + PIER_W / 2, g1 = s + (k + 1) * bw - PIER_W / 2;
      if (g1 - g0 < 0.6 || !solidAt((g0 + g1) / 2)) continue;
      box3((g0 + g1) / 2, 0.06, Y0 + GLASS_LO / 2, g1 - g0, GLASS_LO, 0.12, RISER); // the stall riser
      B.shopQuad(at(g0, 0.05), at(g1, 0.05), Y0 + GLASS_LO, Y0 + GLASS_HI, n2, TILE.GROCERY, true, GLASS, 0, size);
    }
  }
  box3((r.a0 + r.a1) / 2, 0.08, Y0 + (GLASS_HI + FASCIA_HI) / 2, size + 0.1, FASCIA_HI - GLASS_HI, 0.16, look.fascia);
  if (dr) {
    // sliding doors in a dark frame (the store seen through them), a flat canopy on two tie rods over them
    const dc = (dr[0] + dr[1]) / 2;
    for (const s of [-1, 1]) box3(dc + s * (DOOR_W / 2 - 0.04), 0.12, Y0 + 1.55, 0.08, 3.1, 0.18, FRAME);
    box3(dc, 0.12, Y0 + (3.05 + GLASS_HI) / 2, DOOR_W, GLASS_HI - 3.05, 0.18, FRAME);
    B.shopQuad(at(dc - DOOR_W / 2 + 0.08, 0.04), at(dc + DOOR_W / 2 - 0.08, 0.04), Y0 + 0.02, Y0 + 3.05, n2, TILE.GROCERY, true, GLASS, 0, size);
    box3(dc, 0.07, Y0 + 1.53, 0.07, 3.02, 0.06, FRAME); // where the two leaves meet
    const walk = walkTo(dc), depth = Math.min(2.0, walk - 1.2), cw = DOOR_W + 2.4;
    if (depth >= 0.9) {
      box3(dc, depth / 2, Y0 + 3.62, cw, 0.24, depth, look.canopy);
      box3(dc, depth / 2, Y0 + 3.49, cw - 0.2, 0.02, depth - 0.12, '#efe9da', { cast: false }); // its pale soffit
      for (const s of [-1, 1]) {
        const [x0, z0] = at(dc + s * (cw / 2 - 0.3), 0.05), [x1, z1] = at(dc + s * (cw / 2 - 0.3), depth - 0.1);
        B.beam(x0, Y0 + 4.5, z0, x1, Y0 + 3.74, z1, 0.05, FRAME, { size });
      }
      const [x, z] = at(dc, depth / 2);
      plan.overhangs.push({ x, z, r: cw / 2 });
    }
    // the carts: a nested row along the wall beside the doors, on the side with more room
    const left = dr[0] - r.a0, right = r.a1 - dr[1], dir = right >= left ? 1 : -1;
    const n = Math.min(CARTS, Math.floor((Math.max(left, right) - 0.6 - CART_LEN - 0.4) / CART_PITCH) + 1);
    if (n >= 3 && walk >= 2.8) {
      const [x, z] = at(dir > 0 ? dr[1] + 0.6 + CART_LEN / 2 : dr[0] - 0.6 - CART_LEN / 2, 0.85);
      plan.carts.push({ x, z, ux: f.tx * dir, uz: f.tz * dir, n });
    }
  }
  // the big sign (and the second): a panel in the store's colour with the word on it, lit after dark
  const signs = [];
  const bigSign = (word, t, panel, hMax) => {
    if (t == null) return;
    const { tile, frac } = BANNER[word];
    let h = hMax, w = h * BANNER_ASPECT * frac;
    if (w > size - 0.8) { w = size - 0.8; h = w / (BANNER_ASPECT * frac); }
    if (h < 0.55) return;
    const c = Math.max(r.a0 + w / 2 + 0.4, Math.min(r.a1 - w / 2 - 0.4, t));
    if (signs.some(([s, e]) => c - w / 2 < e + 0.8 && c + w / 2 > s - 0.8) || !solidAt(c - w / 2) || !solidAt(c + w / 2)) return;
    const H = b.H ?? 0, high = H >= Y0 + CORNICE[1] + 0.35 + h + 0.5;
    const y0 = high ? Y0 + CORNICE[1] + 0.35 : Math.max(Y0 + FASCIA_HI + 0.05, H - h * 0.4);
    const out = high ? 0.1 : 0.45; // (a low building's stands proud of the cornice, braced back to the roof)
    box3(c, out, y0 + h / 2, w + 0.3, h + 0.3, 0.2, panel);
    B.shopQuad(at(c - w / 2, out + 0.105), at(c + w / 2, out + 0.105), y0, y0 + h, n2, tile, true, panel, 0, size, frac);
    if (!high) for (const s of [-1, 1]) box3(c + s * w * 0.32, out / 2, H + 0.35, 0.12, 0.7, out, FRAME);
    signs.push([c - w / 2, c + w / 2]);
    stats.signs++;
  };
  bigSign(look.word, sign, look.panel, 1.5);
  if (look.second) bigSign(look.second, second, look.secondPanel, 0.95);
  const [x, z] = at((r.a0 + r.a1) / 2, 1);
  plan.overhangs.push({ x, z, r: size / 2 }); // (no crane site's scaffold over it)
  stats.grocers++;
}

// --- the Sullivan Center (State & Madison) -----------------------------------------------------------
/** The store on the SE corner of State & Madison: rounded rotunda corner, white terracotta (before extrusion). */
export function prepShoppingStreets(map) {
  const node = junction(map, /\bstate st/i, /\bmadison st/i);
  if (!node) return null;
  const b = map.buildings.find((q) => !q.m && inRing(node.x + 22, node.z + 22, q.o));
  if (!b) return null;
  const ring = b.o, n = ring.length, d = (p) => Math.hypot(p[0] - node.x, p[1] - node.z);
  let ci = 0;
  ring.forEach((p, i) => { if (d(p) < d(ring[ci])) ci = i; });
  const near = (i) => Math.hypot(ring[i][0] - ring[ci][0], ring[i][1] - ring[ci][1]) < 6;
  let i0 = ci, i1 = ci;
  for (let k = 0; k < n - 3 && near((i0 - 1 + n) % n); k++) i0 = (i0 - 1 + n) % n;
  for (let k = 0; k < n - 3 && near((i1 + 1) % n); k++) i1 = (i1 + 1) % n;
  const P = ring[(i0 - 1 + n) % n], A = ring[i0], Bv = ring[i1], Q = ring[(i1 + 1) % n];
  const unit = (x, z) => { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
  const u1 = unit(A[0] - P[0], A[1] - P[1]), u2 = unit(Q[0] - Bv[0], Q[1] - Bv[1]);
  const den = u1[0] * u2[1] - u1[1] * u2[0];
  if (Math.abs(den) < 0.5) return null; // not a square-ish corner
  const t = ((Bv[0] - A[0]) * u2[1] - (Bv[1] - A[1]) * u2[0]) / den;
  const C = [A[0] + u1[0] * t, A[1] + u1[1] * t], R = 7.5;
  const T1 = [C[0] - u1[0] * R, C[1] - u1[1] * R], O = [T1[0] + u2[0] * R, T1[1] + u2[1] * R];
  const a0 = Math.atan2(T1[1] - O[1], T1[0] - O[0]), a1 = Math.atan2(C[1] + u2[1] * R - O[1], C[0] + u2[0] * R - O[0]);
  let da = a1 - a0;
  while (da > Math.PI) da -= 2 * Math.PI;
  while (da < -Math.PI) da += 2 * Math.PI;
  const out = [];
  for (let k = (i1 + 1) % n; k !== i0; k = (k + 1) % n) out.push(ring[k]);
  for (let k = 0; k <= 8; k++) out.push([O[0] + Math.cos(a0 + (da * k) / 8) * R, O[1] + Math.sin(a0 + (da * k) / 8) * R]);
  b.o = out;
  b.c = '#f1ede4'; // white terracotta upper floors
  b.sullivan = { O, R, minX: Math.min(...out.map((p) => p[0])), minZ: Math.min(...out.map((p) => p[1])) };
  return b.id;
}

function junction(map, ra, rb) {
  const ids = new Set(map.edges.filter((e) => ra.test(e.name ?? '')).flatMap((e) => [e.a, e.b]));
  for (const e of map.edges) {
    if (!rb.test(e.name ?? '')) continue;
    for (const i of [e.a, e.b]) if (ids.has(i)) return map.nodes[i];
  }
  return null;
}

/**
 * Its famous ornamental cast-iron front over the first two storeys, wrapping the rotunda: dark green
 * iron with big framed windows (lit after dark), bands of low-poly ornament and a cornice ledge.
 */
function sullivanIronFront(B, b) {
  const S = b.sullivan, ring = b.o, y0 = SLAB_H, TOP = 9.6;
  let cx = 0, cz = 0;
  for (const [x, z] of ring) { cx += x / ring.length; cz += z / ring.length; }
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], L = Math.hypot(bx - ax, bz - az);
    if (L < 0.5) continue;
    const tx = (bx - ax) / L, tz = (bz - az) / L;
    let nx = tz, nz = -tx;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if ((mx - cx) * nx + (mz - cz) * nz < 0) { nx = -nx; nz = -nz; }
    const onArc = Math.hypot(mx - S.O[0], mz - S.O[1]) < S.R + 0.5;
    const front = onArc || (nx < -0.4 && mx < S.minX + 4) || (nz < -0.4 && mz < S.minZ + 4); // State / Madison / rotunda
    if (!front) continue;
    const rot = Math.atan2(nx, nz);
    const box3 = (a, out, y, sa, sy, sn, color, opts) => B.obox(ax + tx * a + nx * out, y, az + tz * a + nz * out, sa, sy, sn, rot, color, opts);
    box3(L / 2, 0.15, (y0 + TOP) / 2, L + 0.06, TOP - y0, 0.3, IRON); // the iron skin
    box3(L / 2, 0.4, TOP + 0.12, L + 0.12, 0.24, 0.55, IRON); // cornice ledge
    const bays = Math.max(1, Math.round(L / 5.5)), bw = L / bays;
    for (let k = 0; k < bays; k++) {
      const ac = (k + 0.5) * bw, w = Math.max(0.3, bw - (onArc ? 0.25 : 0.9));
      box3(ac, 0.32, y0 + 2.5, w, 3.0, 0.05, IRON_GLASS, { cast: false, lit: '#ffe2b0' }); // shop window / doors
      box3(ac, 0.32, 6.9, w, 3.0, 0.05, IRON_GLASS, { cast: false, lit: '#ffe2b0' }); // second-floor window
      if (!onArc) for (const y of [y0 + 2.5, 6.9]) box3(ac, 0.36, y, 0.1, 3.0, 0.06, IRON); // centre mullion
    }
    // ornament: two staggered rows in the spandrel band, one under the cornice, studs up each pier
    for (const [y, off] of [[4.75, 0], [5.15, 0.35], [9.05, 0.17]]) {
      for (let a = 0.35 + off; a < L - 0.2; a += 0.7) box3(a, 0.36, y, 0.3, 0.3, 0.14, IRON_ORN);
    }
    if (!onArc) for (let k = 0; k <= bays; k++) for (const y of [1.8, 3.4, 6.2, 7.8]) box3(k * bw, 0.36, y, 0.34, 0.34, 0.16, IRON_ORN);
  }
}
