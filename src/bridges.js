// bridges.js — Chicago bascule bridges over the Main and South Branches, built from the real OSM
// crossings in public/chicago-loop.json (aligned to each street's angle and width), in the same
// outline-free flat toon style as the rest of the diorama.
//
//   • standard bascule: double-leaf deck, side trusses that are deep at the trunnions and shallow
//     where the leaves meet, Beaux-Arts limestone bridgehouses on the abutment corners
//   • DuSable (Michigan Ave): no trusses — limestone balustrades, ornamental lamp posts and four grand
//     bridgehouses with flagpoles framing the Wrigley and London Guarantee buildings
//   • Wells St / Lake St: tall through-trusses with an upper trestle deck that carries the 'L'
//
// Decks sit flush with the street asphalt (top at y = 0); every outer edge gets a solid collider.
import { GEO, place } from './builder.js';
import { PALETTE } from './materials.js';
import { SLAB_H, WATER_Y, inPoly } from './mapData.js';
import { offsetPolyline } from './path.js';

const STEELS = ['#8b929c', '#58705f', '#9a5040']; // weathered steel grey, muted dark green, oxide red
const STONE = '#e6d8bc', STONE_DARK = '#cdbd9c', SLATE = '#4f5763', COPPER = '#6f9a86';
const DECK_STEEL = '#5f6772', GLASS = '#5f6a80';
export const L_DECK = { beamBottom: 5.6, beamTop: 6.3 }; // matches the Loop 'L' structure

const hash = (s) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7) >>> 0;
const flat = (pts) => pts.flat();
const plLength = (pts) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
function distToPts(x, z, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}
function ribbonPoly(pts, l0, l1) {
  const a = offsetPolyline(pts, l0), b = offsetPolyline(pts, l1);
  return { outer: a.concat(b.reverse()), holes: [] };
}
function segmentRect(ax, az, bx, bz, half) {
  const L = Math.hypot(bx - ax, bz - az) || 1;
  const rx = (-(bz - az) / L) * half, rz = ((bx - ax) / L) * half;
  return [[ax + rx, az + rz], [bx + rx, bz + rz], [bx - rx, bz - rz], [ax - rx, az - rz]];
}

/**
 * The crossings that can lift (bridge-lift.js swings their leaves): the standard single-deck bascules over
 * the river. Never the raised-for-good Kinzie St and Ida B. Wells / Eisenhower crossings, the 'L'-carrying
 * spans, a high bridge over a slip, or half of a twin carriageway.
 */
export function liftableBridges(map) {
  const { wells, lake } = lBridges(map);
  const skip = new Set([...wells, ...lake]);
  return (map.bridges ?? []).filter((b) => {
    if (!b.name || skip.has(b) || /kinzie/i.test(b.name)) return false;
    if (b.h != null || !(b.w >= 6.5)) return false;
    if (!b.sides?.[0] || !b.sides?.[1]) return false;
    const e = map.edges[b.edge];
    if (!e || e.closed || e.openBridge || e.minor) return false;
    const [x0, z0] = b.pts[0], [x1, z1] = b.pts[b.pts.length - 1];
    const L = Math.hypot(x1 - x0, z1 - z0);
    if (L < 40 || L > 110) return false;
    return (map.water ?? []).some((w) => inPoly((x0 + x1) / 2, (z0 + z1) / 2, w));
  });
}

/** Which crossings carry the 'L' (the Wells St and Lake St legs leave the Loop over the river). */
export function lBridges(map) {
  const legs = map.elevated.legs ?? {};
  const onLeg = (leg) => (leg ? map.bridges.filter((b) => {
    const mx = (b.pts[0][0] + b.pts[b.pts.length - 1][0]) / 2, mz = (b.pts[0][1] + b.pts[b.pts.length - 1][1]) / 2;
    let best = Infinity;
    for (let i = 1; i < leg.length; i++) {
      const [ax, az] = leg[i - 1], [bx, bz] = leg[i];
      const dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((mx - ax) * dx + (mz - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(mx - ax - dx * t, mz - az - dz * t));
    }
    return best < b.w / 2 + 3;
  }) : []);
  return { wells: onLeg(legs.wells), lake: onLeg(legs.lake) };
}

// --- side structures -------------------------------------------------------------------------
/**
 * Pony/through truss along a straight chord. `topAt(t)` gives the top-chord height for t∈[0,1]
 * along the span (bascule leaves are deepest at the trunnions, shallow at mid-span).
 */
function truss(B, ax, az, bx, bz, color, topAt) {
  const L = Math.hypot(bx - ax, bz - az);
  if (L < 6) return;
  const ux = (bx - ax) / L, uz = (bz - az) / L;
  const P = (t) => [ax + ux * L * t, az + uz * L * t];
  const Y0 = 0.7;
  const n = Math.max(3, Math.round(L / 5.5));
  B.beam(ax, 0.45, az, bx, 0.45, bz, 0.55, color); // bottom chord
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const t = i / n, [x, z] = P(t), y = topAt(t);
    B.beam(x, Y0, z, x, y, z, 0.38, color); // vertical
    if (prev) {
      B.beam(prev[0], prev[2] + 0.2, prev[1], x, y + 0.2, z, 0.5, color); // top chord follows the leaf profile
      const [px, pz, py] = prev;
      if (i <= n / 2) B.beam(px, Y0, pz, x, y, z, 0.2, color);
      else B.beam(x, Y0, z, px, py, pz, 0.2, color);
    }
    prev = [x, z, y];
  }
}

/** Limestone balustrade with ornamental lamp posts (DuSable Bridge). */
function balustrade(B, ax, az, bx, bz) {
  const L = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / L, uz = (bz - az) / L;
  const rot = Math.atan2(ux, uz);
  B.obox((ax + bx) / 2, SLAB_H + 0.55, (az + bz) / 2, 0.55, 1.1, L, rot, STONE);
  B.obox((ax + bx) / 2, SLAB_H + 1.2, (az + bz) / 2, 0.75, 0.2, L, rot, STONE_DARK);
  for (let s = 0; s <= L; s += 10) {
    const x = ax + ux * s, z = az + uz * s;
    B.box(x - 0.45, SLAB_H, z - 0.45, x + 0.45, SLAB_H + 1.5, z + 0.45, STONE_DARK);
    B.box(x - 0.12, SLAB_H + 1.5, z - 0.12, x + 0.12, SLAB_H + 6, z + 0.12, '#3f5a4c');
    B.geometry(GEO.ico, place(x, SLAB_H + 6.3, z, 0.42, 0.42, 0.42), PALETTE.lampHead, { lit: '#ffdc9a' });
  }
}

/** Beaux-Arts limestone bridgehouse; `grand` = DuSable's towers with flagpoles. */
function bridgehouse(B, world, x, z, rot, { grand = false, roof = SLATE, overRiverwalk = false } = {}) {
  const w = grand ? 9 : 5.2, h = grand ? 13 : 5.6, rh = grand ? 4.2 : 2.3;
  // pier + rusticated plinth from the water up (cantilevered over the Riverwalk where it passes below)
  const base = overRiverwalk ? WATER_Y + 1.1 + 3.2 : WATER_Y - 0.5;
  B.obox(x, (base + 1) / 2, z, w + 0.9, 1 - base, w + 0.9, rot, STONE_DARK);
  B.obox(x, 1 + (h - 1) / 2, z, w, h - 1, w, rot, STONE);
  B.obox(x, h + 0.25, z, w + 0.7, 0.5, w + 0.7, rot, STONE_DARK); // cornice
  for (let k = 0; k < 4; k++) {
    const a = rot + (k * Math.PI) / 2, nx = Math.sin(a), nz = Math.cos(a);
    B.obox(x + nx * (w / 2 + 0.04), h * 0.55, z + nz * (w / 2 + 0.04), w * 0.34, h * 0.42, 0.08, a, GLASS, { cast: false, lit: '#ffc86e' }); // tender's windows, lit at night
    if (grand) for (const s of [-1, 1]) B.obox(x + nx * (w / 2 + 0.25) + nz * s * w * 0.32, (h + 1) / 2, z + nz * (w / 2 + 0.25) - nx * s * w * 0.32, 0.7, h - 1, 0.5, a, STONE_DARK);
  }
  B.geometry(GEO.pyramid, place(x, h + 0.5 + rh / 2, z, w + 0.4, rh, w + 0.4, rot), roof);
  if (grand) {
    const top = h + 0.5 + rh;
    B.box(x - 0.12, top - 0.3, z - 0.12, x + 0.12, top + 7.5, z + 0.12, '#f1f1f1');
    // Chicago flag: white field, two light-blue stripes, red stars
    const fx = Math.sin(rot + Math.PI / 2), fz = Math.cos(rot + Math.PI / 2);
    const cx = x + fx * 1.4, cz = z + fz * 1.4;
    B.obox(cx, top + 6.4, cz, 0.06, 1.7, 2.7, rot + Math.PI / 2, '#f7f7f4', { cast: false });
    for (const dy of [-0.45, 0.45]) B.obox(cx, top + 6.4 + dy, cz, 0.08, 0.28, 2.7, rot + Math.PI / 2, '#7fc4e8', { cast: false });
    for (const ds of [-0.9, -0.3, 0.3, 0.9]) B.obox(cx + fx * ds, top + 6.4, cz + fz * ds, 0.09, 0.22, 0.22, rot + Math.PI / 2, '#d8343a', { cast: false });
  }
  const half = w / 2 + 0.45, cs = Math.cos(rot), sn = Math.sin(rot);
  world.addPolygon([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + a * half * cs + b * half * sn, z - a * half * sn + b * half * cs]));
}

// --- one crossing ------------------------------------------------------------------------------
function buildBridge(ctx, br, kind, { high = false, lift = false } = {}) {
  const { B, world, surface, map } = ctx;
  if (br.pts.length < 2) return;
  const pts = br.pts;
  const sides = br.sides ?? [1, 1]; // 0 = that side faces the twin carriageway
  const hw = br.w / 2;
  const walk = kind === 'dusable' ? 4.5 : 3;
  const outer = hw + walk;
  const steel = STEELS[hash(br.name || `${pts[0]}`) % STEELS.length];

  // Twin carriageways (dual bridges) close the slot between them with grating so the pair reads and
  // drives as one wide deck.
  const [x0, z0] = pts[0], [x1, z1] = pts[pts.length - 1];
  const L = Math.hypot(x1 - x0, z1 - z0) || 1;
  const ux = (x1 - x0) / L, uz = (z1 - z0) / L, rx = -uz, rz = ux;
  const rot = Math.atan2(ux, uz);
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
  const fill = [0, 0];
  for (const [i, s] of [[0, -1], [1, 1]]) {
    if (sides[i]) continue;
    let best = Infinity;
    for (const o of map.bridges) {
      if (o === br) continue;
      const d = distToPts(mx, mz, o.pts);
      const side = ((o.pts[0][0] + o.pts[o.pts.length - 1][0]) / 2 - mx) * rx + ((o.pts[0][1] + o.pts[o.pts.length - 1][1]) / 2 - mz) * rz;
      if (Math.sign(side) !== s || d > hw + o.w / 2 + 12) continue;
      best = Math.min(best, d - o.w / 2 - hw);
    }
    fill[i] = Number.isFinite(best) ? Math.max(0, best / 2 + 0.08) : 0.2;
  }
  const g0 = sides[0] ? -hw : -hw - fill[0], g1 = sides[1] ? hw : hw + fill[1];

  // open steel grating over the river (it laps ~1–2 m onto the banks, over the street asphalt). A liftable
  // bridge's leaves come from bridge-lift.js, which swings them: only its fixed approaches are built here.
  const Lp = plLength(pts);
  const band = [L * 0.12, L * 0.88];
  if (lift) {
    B.grateRibbon(pts, 1, band[0], g0, g1, 0.04, '#9aa3b2');
    B.grateRibbon(pts, band[1], Lp - 1, g0, g1, 0.04, '#9aa3b2');
  } else B.grateRibbon(pts, 1, Lp - 1, g0, g1, 0.04, '#9aa3b2');
  surface.addPolygon(ribbonPoly(pts, g0, g1), 0.04); // tyres sit exactly on the grate
  if (!lift) {
    // what shows through the grid: longitudinal girders + floor beams (no solid slab)
    for (let l = g0 + 0.35; l <= g1 - 0.3; l += 2.4) B.sweep(flat(pts), false, l - 0.18, l + 0.18, -1.5, -0.02, DECK_STEEL);
    B.sweep(flat(pts), false, g0 - 0.25, g0 + 0.05, -1.6, 0.02, DECK_STEEL); // edge stringers
    B.sweep(flat(pts), false, g1 - 0.05, g1 + 0.25, -1.6, 0.02, DECK_STEEL);
    for (let d = 2; d < L - 1; d += 4) {
      const cx = x0 + ux * d, cz = z0 + uz * d, lc = (g0 + g1) / 2;
      B.obox(cx + rx * lc, -0.75, cz + rz * lc, g1 - g0, 0.6, 0.35, rot, DECK_STEEL, { cast: false });
    }
  }
  // solid walkways on the outer edges (steel pan under concrete); the leaves carry their own
  [[-outer, -hw], [hw, outer]].forEach(([l0, l1], i) => {
    if (!sides[i] || lift) return;
    B.sweep(flat(pts), false, l0 - (i ? 0 : 0.5), l1 + (i ? 0.5 : 0), -1.6, -0.3, DECK_STEEL);
    B.sweep(flat(pts), false, l0, l1, -0.3, SLAB_H, kind === 'dusable' ? STONE_DARK : PALETTE.sidewalk);
    surface.addPolygon(ribbonPoly(pts, l0, l1), SLAB_H);
  });

  // bascule leaf joint at mid-span (a heavy steel seam across the grid) + stone trunnion piers
  if (!lift) B.obox(mx + rx * (g0 + g1) / 2, 0.06, mz + rz * (g0 + g1) / 2, g1 - g0, 0.08, 0.35, rot, '#59606c', { cast: false });
  const onRw = (x, z) => (map.riverwalk?.polys ?? []).some((p) => inPoly(x, z, p));
  for (const t0 of [0.12, 0.88]) {
    // trunnion piers step out past the Riverwalk so the promenade runs on underneath
    let t = t0;
    const toward = t0 < 0.5 ? 1 : -1;
    for (let k = 0; k < 20 && [-1, 0, 1].some((sd) => onRw(x0 + ux * L * t + rx * sd * outer, z0 + uz * L * t + rz * sd * outer)); k++) t += (toward * 1) / L;
    const px = x0 + ux * L * t, pz = z0 + uz * L * t;
    B.obox(px, (WATER_Y - 0.5 - 1.8) / 2, pz, outer * 2 + 1.5, -1.8 - (WATER_Y - 0.5), 3.2, rot, STONE_DARK, { cast: false });
  }

  // side structures + colliders (outer edges only)
  for (const s of [-1, 1]) {
    if (!sides[s < 0 ? 0 : 1]) continue;
    const o = s * (outer + 0.45);
    const ax = x0 + rx * o, az = z0 + rz * o, bx = x1 + rx * o, bz = z1 + rz * o;
    if (kind === 'dusable') balustrade(B, ax, az, bx, bz);
    else if (kind === 'l') truss(B, ax, az, bx, bz, steel, () => L_DECK.beamBottom);
    else if (!lift) truss(B, ax, az, bx, bz, steel, (t) => 2.6 + 3.4 * Math.abs(2 * t - 1) ** 1.25);
    const line = offsetPolyline(pts, o);
    for (let i = 1; i < line.length; i++) world.addPolygon(segmentRect(line[i - 1][0], line[i - 1][1], line[i][0], line[i][1], 0.5));
  }

  // 'L' trestle: cross beams on top of the through-trusses carry the elevated tracks
  if (kind === 'l') {
    const n = Math.max(3, Math.round(L / 5.5));
    for (let i = 0; i <= n; i++) {
      const t = i / n, cx = x0 + ux * L * t, cz = z0 + uz * L * t;
      B.obox(cx, (L_DECK.beamBottom + L_DECK.beamTop) / 2, cz, (outer + 0.45) * 2 + 0.6, L_DECK.beamTop - L_DECK.beamBottom, 0.8, rot, steel);
    }
    for (const s of [-1, 1]) {
      const o = s * (outer + 0.45);
      B.beam(x0 + rx * o, L_DECK.beamTop + 0.1, z0 + rz * o, x1 + rx * o, L_DECK.beamTop + 0.1, z1 + rz * o, 0.5, steel); // upper chords
    }
    ctx.overheads.push({
      minX: Math.min(x0, x1) - outer, maxX: Math.max(x0, x1) + outer, minY: L_DECK.beamBottom, maxY: 8,
      minZ: Math.min(z0, z1) - outer, maxZ: Math.max(z0, z1) + outer,
    });
  }

  // Beaux-Arts bridgehouses on the river wall at the abutments: DuSable gets all four corners,
  // the others a diagonal pair (as on most Chicago bascules). Skipped where a building stands.
  if (high) return;
  const grand = kind === 'dusable';
  const hsz = grand ? 9 : 5.2;
  const wetStart = Math.min(L * 0.3, 4), wetEnd = Math.max(L * 0.7, L - 3); // pts run ~4 m / 3 m onto land
  const corners = grand ? [[-1, -1], [1, -1], [-1, 1], [1, 1]] : [[-1, -1], [1, 1]];
  for (const [end, s] of corners) {
    if (!sides[s < 0 ? 0 : 1]) continue;
    const along = end < 0 ? wetStart - hsz * 0.15 : wetEnd + hsz * 0.15;
    const lat = s * (outer + 1 + hsz / 2);
    const hx = x0 + ux * along + rx * lat, hz = z0 + uz * along + rz * lat;
    if (ctx.insideBuilding(hx, hz, hsz / 2)) continue;
    const rwHere = (map.riverwalk?.polys ?? []).some((p) => [[0, 0], [hsz / 2, 0], [-hsz / 2, 0], [0, hsz / 2], [0, -hsz / 2]].some(([dx, dz]) => inPoly(hx + dx, hz + dz, p)));
    bridgehouse(B, world, hx, hz, rot, { grand, roof: grand || (hash(br.name || '') & 1) ? COPPER : SLATE, overRiverwalk: rwHere });
  }
}

// --- the bridges left raised: both leaves up -----------------------------------------------------------------
// The Ida B. Wells Dr (Congress Pkwy / Eisenhower) crossing, as seen from the river in front of the Old Post
// Office, and the Kinzie St bridge over the North Branch (user spec: lifted for good, like its famous
// railroad neighbour): each double-leaf bascule stands open, so the street ends at gate arms on each bank
// instead of at barricades. Not drivable, not routed, and never part of a bridge lift (bridge-lift.js).
const OPEN_BRIDGE = /eisenhower|congress|ida b\.? wells|kinzie/i;
const LEAF_TILT = 76 * Math.PI / 180;

/** A box given in a leaf / span frame: P(s, l, y) maps local coords to world; faces get explicit normals. */
function frameBox(B, P, s0, s1, l0, l1, y0, y1, color, opts = { cast: true }) {
  const c = (s, l, y) => P(s, l, y);
  const n = (a, b) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1; return d.map((v) => v / L); };
  const S = n(c(0, 0, 0), c(1, 0, 0)), Lv = n(c(0, 0, 0), c(0, 1, 0)), Y = n(c(0, 0, 0), c(0, 0, 1)), neg = (v) => v.map((x) => -x);
  B.face(c(s0, l0, y1), c(s1, l0, y1), c(s1, l1, y1), c(s0, l1, y1), Y, color, opts);
  B.face(c(s0, l0, y0), c(s1, l0, y0), c(s1, l1, y0), c(s0, l1, y0), neg(Y), color, opts);
  B.face(c(s0, l0, y0), c(s1, l0, y0), c(s1, l0, y1), c(s0, l0, y1), neg(Lv), color, opts);
  B.face(c(s0, l1, y0), c(s1, l1, y0), c(s1, l1, y1), c(s0, l1, y1), Lv, color, opts);
  B.face(c(s0, l0, y0), c(s0, l1, y0), c(s0, l1, y1), c(s0, l0, y1), neg(S), color, opts);
  B.face(c(s1, l0, y0), c(s1, l1, y0), c(s1, l1, y1), c(s1, l0, y1), S, color, opts);
}

/** Flag the open crossings' road edges before anything paints or furnishes them (and close them to traffic). */
export function markOpenBridges(map) {
  for (const br of map.bridges ?? []) {
    const e = OPEN_BRIDGE.test(br.name ?? '') && map.edges[br.edge];
    if (e) { e.closed = true; e.openBridge = true; }
  }
}

function openBridge(ctx, br) {
  const { B, map, decks } = ctx;
  const e = map.edges[br.edge];
  if (e) e.closed = true; // traffic never routes onto it
  const pts = br.pts, sides = br.sides ?? [1, 1], h = br.h ?? 0;
  const [x0, z0] = pts[0], [x1, z1] = pts[pts.length - 1];
  const L = Math.hypot(x1 - x0, z1 - z0) || 1, ux = (x1 - x0) / L, uz = (z1 - z0) / L, rx = -uz, rz = ux, rot = Math.atan2(ux, uz);
  const hw = br.w / 2, g0 = sides[0] ? -hw - 3 : -hw - 0.4, g1 = sides[1] ? hw + 3 : hw + 0.4; // outer walkways; twin side tight
  const steel = '#8f97a3', steelDark = '#6c7480', grate = '#9aa3b2';
  for (const [t, dir] of [[0.12, 1], [0.88, -1]]) {
    const hx = x0 + ux * L * t, hz = z0 + uz * L * t, dx = ux * dir, dz = uz * dir; // hinge; (dx, dz) toward mid-river
    const ct = Math.cos(LEAF_TILT), st = Math.sin(LEAF_TILT);
    const leaf = (s, l, y) => { const a = s * ct - y * st; return [hx + dx * a + rx * l, h + s * st + y * ct, hz + dz * a + rz * l]; };
    const span = (s, l, y) => [hx - dx * s + rx * l, h + y, hz - dz * s + rz * l]; // fixed approach: s back toward the bank
    const len = L * 0.38 - 0.4;
    // the raised leaf: grated deck on its floor beams, side trusses deep at the trunnion
    frameBox(B, leaf, 0, len, g0, g1, -1.1, -0.1, steelDark);
    frameBox(B, leaf, 0.3, len - 0.3, g0 + 0.3, g1 - 0.3, -0.1, 0.0, grate, { cast: false });
    for (const l of [g0 - 0.3, g1 + 0.3]) {
      const top = (s) => 6.4 - 5.0 * (s / len);
      B.beam(...leaf(0, l, 0.1), ...leaf(len, l, 0.1), 0.5, steel);
      B.beam(...leaf(0, l, top(0)), ...leaf(len, l, top(len)), 0.55, steel);
      for (let s = 0; s <= len + 0.01; s += len / 6) {
        B.beam(...leaf(s, l, 0.1), ...leaf(s, l, top(s)), 0.32, steel);
        if (s + len / 6 <= len + 0.01) B.beam(...leaf(s, l, top(s)), ...leaf(s + len / 6, l, 0.1), 0.26, steel);
      }
    }
    // fixed span from the bank to the trunnion, with the roadway, and the stone trunnion pier under it
    const back = L * t + 0.5;
    frameBox(B, span, 0, back, g0, g1, -1.2, 0.0, steelDark);
    frameBox(B, span, 0, back, -hw, hw, 0.0, 0.03, PALETTE.asphalt, { cast: false });
    for (const [l0, l1] of [[g0, -hw], [hw, g1]]) if (l1 - l0 > 0.5) frameBox(B, span, 0, back, l0, l1, 0.0, SLAB_H, PALETTE.sidewalk, { cast: false });
    B.obox(hx - dx * 2.2, (WATER_Y - 0.5 + h - 1.2) / 2, hz - dz * 2.2, g1 - g0 + 2, h - 1.2 - (WATER_Y - 0.5), 5.2, rot, STONE_DARK);
    // gate arms across the roadway, red lamps lit at night
    const gs = 3.2;
    for (const l of [g0 + 0.2, g1 - 0.2]) frameBox(B, span, gs - 0.2, gs + 0.2, l - 0.2, l + 0.2, 0, 1.25, '#e9e6de');
    const nSeg = Math.max(4, Math.round((g1 - g0) / 1.2));
    for (let i = 0; i < nSeg; i++) {
      const l0 = g0 + 0.2 + ((g1 - g0 - 0.4) * i) / nSeg, l1 = g0 + 0.2 + ((g1 - g0 - 0.4) * (i + 1)) / nSeg;
      frameBox(B, span, gs - 0.1, gs + 0.1, l0, l1, 0.95, 1.15, i % 2 ? '#f4f2ec' : '#d8343a');
    }
    for (const l of [g0 + 0.2, g1 - 0.2, (g0 + g1) / 2]) {
      const [x, y, z] = span(gs, l, 1.4);
      B.box(x - 0.17, y - 0.17, z - 0.17, x + 0.17, y + 0.17, z + 0.17, '#ff4a3c', { lit: '#ff3b30', cast: false });
    }
    // parapets along the fixed span; the leaf stands across the road, so nothing gets past onto thin air
    for (const l of [g0 + 0.2, g1 - 0.2]) frameBox(B, span, 0, back, l - 0.2, l + 0.2, 0, 1.0, STONE_DARK);
    if (decks) {
      const y = e ? decks.edgeY(e, L * t) : h;
      const rect = (sa, sb, la, lb) => [span(sa, la, 0), span(sa, lb, 0), span(sb, lb, 0), span(sb, la, 0)].map(([x, , z]) => [x, z]);
      const walls = [rect(gs + 0.35, gs - 0.35, g0 - 1, g1 + 1), rect(back + 2, -0.6, g0 - 0.2, g0 + 0.4), rect(back + 2, -0.6, g1 - 0.4, g1 + 0.2)];
      for (const r of walls) decks.world.addPolygon(r, { y }); // felt only up at deck level (Wacker passes beneath)
    }
  }
}

export function buildBridges(ctx) {
  const { wells, lake } = lBridges(ctx.map);
  const lSet = new Set([...wells, ...lake]);
  const liftSet = new Set(liftableBridges(ctx.map)); // bridge-lift.js swings these leaves
  for (const br of ctx.map.bridges) {
    if (OPEN_BRIDGE.test(br.name ?? '')) { openBridge(ctx, br); continue; }
    const kind = /michigan/i.test(br.name) ? 'dusable' : lSet.has(br) ? 'l' : 'bascule';
    if (!br.h) { buildBridge(ctx, br, kind, { lift: liftSet.has(br) }); continue; }
    // a high bridge carrying a raised street (e.g. Lake Shore Drive over the Ogden Slip): the whole
    // structure rides at the viaduct height, standing on tall piers down to the water
    const mark = ctx.B.mark();
    buildBridge(ctx, br, kind, { high: true });
    ctx.B.shiftSince(mark, br.h);
    const [x0, z0] = br.pts[0], [x1, z1] = br.pts[br.pts.length - 1];
    const L = Math.hypot(x1 - x0, z1 - z0) || 1, ux = (x1 - x0) / L, uz = (z1 - z0) / L, rx = -uz, rz = ux;
    for (const t of [0.12, 0.5, 0.88]) for (const sd of [-1, 1]) {
      const px = x0 + ux * L * t + rx * sd * (br.w / 2 + 1), pz = z0 + uz * L * t + rz * sd * (br.w / 2 + 1);
      ctx.B.box(px - 0.8, WATER_Y - 0.5, pz - 0.8, px + 0.8, br.h - 1.6, pz + 0.8, STONE_DARK);
    }
  }
}
