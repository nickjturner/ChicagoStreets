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
import { SLAB_H, HEIGHT_SCALE, mulberry32, inRing, distToL } from './mapData.js';
import { place } from './builder.js';
import { isPostOffice } from './post-office.js';
import { arcadeTrim } from './arcades.js';
import { TILE, IRON_PART, SIGN, NAME_BOARD, BANNER, BANNER_ASPECT } from './shop-atlas.js';
import { GROCERS, GROCERY_LOOKS } from './groceries.js';

const CORRIDORS = [
  { name: /^(n|s)\.? state st/i, zMin: -170, zMax: 1130 }, // State St: Wacker → Congress
  { name: /^n\.? michigan ave/i, zMin: -Infinity, zMax: -380 }, // the Magnificent Mile, north of the river
];
const DEARBORN = /\bDearborn St\b/; // (Printer's Row: buildings the bake marks `pr`)
// stretches of street with no shops, whatever OSM maps along them: a front facing one (its wall's middle between zMin
// and zMax) keeps its lobby street level, and a mapped place whose nearest front faces one is left off (not moved
// round the corner)
const NO_SHOPS = [
  // S Wells, 11th → Roosevelt: the Roosevelt Collection's west side, service and garage entrances in real life (user,
  // 2026-12-30). From just south of 10th: the complex's Wells face starts at z 1768, and 11th St stops at Delano Ct
  { name: /^s\.? wells st/i, zMin: 1765, zMax: 2038 },
  // W 10th St's south side, Wells → the alley: the Roosevelt Collection's north face (user, 2026-12-30). 10th runs at
  // z ≈ 1762, so a front whose middle is south of it is the complex's (the school across the street has none)
  { name: /^w\.? 10th st/i, zMin: 1763, zMax: 1830 },
];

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
const IRON = '#1f2c28', IRON_RELIEF = '#33453d', BRONZE = '#5e4630';
// the store's show-window backdrops (a red, a white, a charcoal: no logo) and its sales floor's department boards
const TARGET_LOOKS = ['#b81e2a', '#ece8e0', '#3a3a42', '#ece8e0', '#b81e2a'], TARGET_BOARDS = '#c41e2a';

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
    const noShop = NO_SHOPS.filter((q) => q.name.test(e.name ?? '')); // (judged at each front's own middle: one segment can run past several blocks)
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], mz = (az + bz) / 2;
      const s = { ax, az, bx, bz, w: e.w, corr: corr && mz >= corr.zMin && mz <= corr.zMax ? corr : null, dear, noShop };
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
    if ((b.H ?? 0) < 4.6 || b.m || b.sullivan || b.sig || isPostOffice(b)) return fr; // (b.sig: the churches, the casino: signature.js)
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
      fr.push({ b, i, ax, az, tx, tz, nx, nz, L, corr: !!st.corr, dear: st.dear, bare: st.noShop.some((q) => mz >= q.zMin && mz <= q.zMax), solid, runs: [], pois: [], cafes: [], taken: [] });
    }
    return fr;
  };

  const active = new Set();
  /** A stretch `w` m wide round `a` along front f (slid to fit), or the given [a0, a1]. */
  const addRun = (f, a0, a1, mode) => {
    if (f.bare) return null; // (NO_SHOPS)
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
      if (kind === b.ownFront) continue; // (drawn with the building: signature.js)
      let best = null, bd = 18;
      for (const f of fr) { const q = onFront(f, x, z); if (q.d < bd) { bd = q.d; best = f; } }
      if (!best || !KINDS[kind] || best.bare) continue;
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
          if (f.nx * nx + f.nz * nz < 0.9 || f.bare) continue;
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
  for (const b of map.buildings) if (b.sullivan) { sullivanIronFront(B, b); sullivanDrum(B, b); }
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
// Its corner is a round drum the whole height of the building: centred DRUM_IN m in from both street walls and
// DRUM_OUT more in radius, so it bulges past them and meets each at a notch (a pier stands in it), DRUM_FACES faces
// round. Narrow windows a storey high between slender round colonnettes; the cast iron wraps its foot.
const DRUM_IN = 5, DRUM_OUT = 0.6, DRUM_FACES = 7;
const TERRACOTTA = '#efe5d0', COLONNETTE = '#f7f2e6'; // (TERRACOTTA: on the stone palette, so city.js keeps it)
const COLONNETTE_GEO = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);

/** The store on the SE corner of State & Madison: its corner drum, white terracotta (before extrusion). */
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
  const C = [A[0] + u1[0] * t, A[1] + u1[1] * t]; // the square corner the two street walls would make
  // (u1 runs along the first wall towards the corner, u2 along the second away from it: the building is on the +u2
  // side of the first, the −u1 side of the second)
  const R = DRUM_IN + DRUM_OUT, O = [C[0] + (u2[0] - u1[0]) * DRUM_IN, C[1] + (u2[1] - u1[1]) * DRUM_IN];
  // where the drum meets each wall: the far crossing of its circle with the wall's line (C + u·s)
  const meet = (u, far) => {
    const dx = C[0] - O[0], dz = C[1] - O[1], b0 = dx * u[0] + dz * u[1], disc = b0 * b0 - (dx * dx + dz * dz) + R * R;
    return disc > 0 ? -b0 + far * Math.sqrt(disc) : null;
  };
  const s1 = meet(u1, -1), s2 = meet(u2, 1);
  if (s1 == null || s2 == null || -s1 > Math.hypot(C[0] - P[0], C[1] - P[1]) - 1 || s2 > Math.hypot(Q[0] - C[0], Q[1] - C[1]) - 1) return null;
  const E1 = [C[0] + u1[0] * s1, C[1] + u1[1] * s1], E2 = [C[0] + u2[0] * s2, C[1] + u2[1] * s2];
  const a0 = Math.atan2(E1[1] - O[1], E1[0] - O[0]), a1 = Math.atan2(E2[1] - O[1], E2[0] - O[0]);
  let da = a1 - a0; // (the short way round: over the corner)
  while (da > Math.PI) da -= 2 * Math.PI;
  while (da < -Math.PI) da += 2 * Math.PI;
  const arc = [];
  for (let k = 0; k <= DRUM_FACES; k++) arc.push([O[0] + Math.cos(a0 + (da * k) / DRUM_FACES) * R, O[1] + Math.sin(a0 + (da * k) / DRUM_FACES) * R]);
  const out = [];
  for (let k = (i1 + 1) % n; k !== i0; k = (k + 1) % n) out.push(ring[k]);
  out.push(...arc);
  b.o = out;
  b.c = TERRACOTTA; // white terracotta upper floors
  // the bake's collider keeps the mapped corner: the drum's bulge is solid too
  map.colliders?.buildings?.push([O, ...arc]);
  b.sullivan = {
    O, R, arc,
    ends: [{ p: E1, t: u1, n: [-u2[0], -u2[1]] }, { p: E2, t: u2, n: [u1[0], u1[1]] }], // where it meets the walls (n: out to the street)
    minX: Math.min(...out.map((p) => p[0])), minZ: Math.min(...out.map((p) => p[1])),
  };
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
 * Its famous ornamental cast-iron front over the first two storeys, wrapping the rotunda — just its big shapes: dark
 * green iron with big framed windows (show windows below, the sales floor above, lit after dark) and a cornice ledge.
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
    if (onArc) { // the rotunda: its entrance
      rotundaFace(B, S.arc.findIndex(([x, z]) => Math.hypot(x - ax, z - az) < 0.01), ax, az, tx, tz, nx, nz, L, TOP);
      continue;
    }
    box3(L / 2, 0.4, TOP + 0.12, L + 0.12, 0.24, 0.55, IRON); // cornice ledge
    const bays = Math.max(1, Math.round(L / 5.5)), bw = L / bays;
    for (let k = 0; k < bays; k++) {
      const ac = (k + 0.5) * bw, w = Math.max(0.3, bw - 0.9);
      // the glass, looking in (shop-atlas.js): show windows along State and Madison, the sales floor above
      const at = (a) => [ax + tx * a + nx * 0.335, az + tz * a + nz * 0.335], p = at(ac - w / 2), q = at(ac + w / 2);
      const look = TARGET_LOOKS[(i * 3 + k) % TARGET_LOOKS.length];
      B.shopQuad(p, q, y0 + 1.0, y0 + 4.0, [nx, nz], TILE.SHOW, true, look);
      B.shopQuad(p, q, 5.4, 8.4, [nx, nz], TILE.FLOOR, true, TARGET_BOARDS);
      for (const y of [y0 + 2.5, 6.9]) box3(ac, 0.36, y, 0.1, 3.0, 0.06, IRON); // centre mullion
    }
  }
  // the rotunda's round iron columns on its joints, base to cornice, each on a plinth and under a capital
  for (let k = 1; k < S.arc.length - 1; k++) {
    const [x, z] = S.arc[k], l = Math.hypot(x - S.O[0], z - S.O[1]), ox = (x - S.O[0]) / l, oz = (z - S.O[1]) / l;
    const cx = x + ox * 0.4, cz = z + oz * 0.4, rot = Math.atan2(ox, oz);
    B.geometry(COLONNETTE_GEO, place(cx, (y0 + TOP - 0.2) / 2, cz, 0.15, TOP - 0.2 - y0, 0.15, rot), IRON);
    B.geometry(COLONNETTE_GEO, place(cx, y0 + 0.3, cz, 0.22, 0.6, 0.22, rot), IRON);
    B.geometry(COLONNETTE_GEO, place(cx, TOP - 0.45, cz, 0.22, 0.5, 0.22, rot), IRON_RELIEF);
  }
}

/**
 * One face of the rotunda's cast iron, the store's entrance — just its big shapes (k: its place round the arc from
 * the first street wall, the middle one facing the corner). At street level a bronze double door (every other face)
 * or a fixed glazed side light between them; over that plain iron with a round-arched transom and a pointed opening
 * in it; a sill, the curved glass of the floor above with its transom bar, and a deep cornice over it all. The
 * openings and all the glass are the facade shader's (TILE.IRON, materials.js: you see the street in the glass, not
 * the store); the columns on the joints are sullivanIronFront's. ~50 triangles.
 */
function rotundaFace(B, k, ax, az, tx, tz, nx, nz, L, TOP) {
  const rot = Math.atan2(nx, nz), n = [nx, nz], mid = L / 2;
  const P = (a, out) => [ax + tx * a + nx * out, az + tz * a + nz * out];
  const box = (a, out, y, sa, sy, sn, color, opts) => { const [x, z] = P(a, out); B.obox(x, y, z, sa, sy, sn, rot, color, opts); };
  const cast = (a0, a1, y0, y1, part, out = 0.32) => B.facadeQuad(P(a0, out), P(a1, out), y0, y1, n, 4 + 2 * TILE.IRON + 1, IRON, { z: part });
  const DOOR = 2.6, SCREEN = [2.75, 5.75], GLASS = [5.95, 8.55];
  if (k % 2) { // the double doors
    for (const s of [-1, 1]) {
      const c = mid + s * 0.43;
      box(c, 0.32, (SLAB_H + DOOR) / 2, 0.84, DOOR - SLAB_H, 0.05, BRONZE);
      cast(c - 0.29, c + 0.29, 0.7, DOOR - 0.18, IRON_PART.GLASS, 0.36);
    }
  } else { // a side light
    box(mid, 0.32, (SLAB_H + DOOR) / 2, L - 0.5, DOOR - SLAB_H, 0.05, BRONZE);
    cast(mid - (L - 0.8) / 2, mid + (L - 0.8) / 2, 0.55, DOOR - 0.15, IRON_PART.GLASS, 0.36);
  }
  box(mid, 0.33, SCREEN[0] - 0.08, L + 0.06, 0.16, 0.1, IRON); // the lintel
  cast(0, L, SCREEN[0], SCREEN[1], IRON_PART.SCREEN);
  box(mid, 0.5, SCREEN[1] + 0.1, L + 0.2, 0.2, 0.4, IRON); // the sill under the glass
  cast(0, L, GLASS[0], GLASS[1], IRON_PART.GLASS);
  box(mid, 0.36, 7.85, L + 0.04, 0.1, 0.1, IRON); // its transom bar
  box(mid, 0.6, TOP + 0.05, L + 0.4, 0.5, 0.9, IRON); // the deep cornice
}

/**
 * The corner drum over the iron, up to the roof's cornice: its faces in the facade shader's drum style (a tall
 * narrow window a storey, materials.js style 0.55), a slender round colonnette with its capital on every joint, a
 * pier in each notch where it meets the street walls (iron below, terracotta above) and the flagpole on top.
 * About 280 triangles.
 */
function sullivanDrum(B, b) {
  const S = b.sullivan, IRON_TOP = 9.6, LEDGE = IRON_TOP + 0.24;
  const top = Math.max(4, b.H * HEIGHT_SCALE) - (b.roof?.h ?? 0) * HEIGHT_SCALE; // (as city.js builds its walls)
  const hi = top - 0.75; // (the underside of the roof's cornice, city.js roofline)
  const radial = ([x, z]) => { const l = Math.hypot(x - S.O[0], z - S.O[1]) || 1; return [(x - S.O[0]) / l, (z - S.O[1]) / l]; };
  for (let k = 0; k < S.arc.length - 1; k++) {
    const p = S.arc[k], q = S.arc[k + 1], n = radial([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]), d = 0.06;
    B.facadeQuad([p[0] + n[0] * d, p[1] + n[1] * d], [q[0] + n[0] * d, q[1] + n[1] * d], IRON_TOP, top, n, 0.55, TERRACOTTA);
  }
  // colonnettes on the joints, standing half out of the wall, each under a fatter capital
  const capH = 0.6, shaft = hi - capH - LEDGE;
  for (let k = 1; k < S.arc.length - 1; k++) {
    const [x, z] = S.arc[k], [nx, nz] = radial(S.arc[k]), cx = x + nx * 0.16, cz = z + nz * 0.16, rot = Math.atan2(nx, nz);
    B.geometry(COLONNETTE_GEO, place(cx, LEDGE + shaft / 2, cz, 0.27, shaft, 0.27, rot), COLONNETTE);
    B.geometry(COLONNETTE_GEO, place(cx, hi - capH / 2, cz, 0.38, capH, 0.38, rot), COLONNETTE);
  }
  // the piers in the notches
  for (const { p, t, n } of S.ends) {
    const rot = Math.atan2(n[0], n[1]), x = p[0] + n[0] * 0.12 - t[0] * 0.1, z = p[1] + n[1] * 0.12 - t[1] * 0.1;
    B.obox(x, (SLAB_H + LEDGE) / 2, z, 0.9, LEDGE - SLAB_H, 0.6, rot, IRON);
    B.obox(x, (LEDGE + hi) / 2, z, 0.8, hi - LEDGE, 0.5, rot, COLONNETTE);
  }
  // the flag on its pole, over the drum's middle (it flies along the drum's axis, out over the corner)
  const [fx, fz] = S.arc[Math.floor(S.arc.length / 2)], [ux, uz] = radial([fx, fz]);
  const px = S.O[0] + ux * (S.R - 2.2), pz = S.O[1] + uz * (S.R - 2.2), PH = 8.5, frot = Math.atan2(ux, uz); // (an obox's depth along u)
  B.box(px - 0.07, top, pz - 0.07, px + 0.07, top + PH, pz + 0.07, '#dcdcdc');
  B.obox(px, top + PH + 0.12, pz, 0.24, 0.24, 0.24, 0, '#d2ad4c', { cast: false });
  const FW = 2.6, FH = 1.5, fy = top + PH - 0.15 - FH / 2, at = (a) => [px + ux * a, pz + uz * a];
  const [mx, mz] = at(FW / 2), [kx, kz] = at(FW * 0.2);
  B.obox(mx, fy, mz, 0.04, FH, FW, frot, '#b8323a');
  for (const dy of [-0.32, 0.12]) B.obox(mx, fy + dy, mz, 0.06, 0.2, FW, frot, '#f2efe8', { cast: false }); // (two of its white stripes)
  B.obox(kx, fy + FH * 0.24, kz, 0.08, FH * 0.52, FW * 0.4, frot, '#2c3a78', { cast: false });
}
