// metra.js — Metra commuter rail in the South Loop (user spec):
//   • the Metra Electric, sunk in a three-track channel down the east side of Michigan Ave from Monroe St to
//     the freight line (the bake carves the channel out of the ground: map.metra): concrete retaining walls
//     under a coping and an iron fence, ballast and three tracks, catenary portals, a tunnel mouth under Monroe
//     St into the underground Millennium Station, a portal under the freight embankment at the south edge, side
//     platforms at Van Buren St and Museum Campus / 11th St, and a bridge deck wherever a street crosses;
//   • the trains: Highliner-style bi-level electric sets on the Metra Electric (out of the tunnel from
//     Millennium Station and off the south edge, and back), and a diesel push-pull set — locomotive, gallery
//     cars and a cab car — on the Rock Island line out of LaSalle Street Station (rails.js lays its track).
// Static geometry goes through the shared builder (the sunk pieces ride the ground relief); the trains are a
// handful of moving meshes, hidden whenever they are in a tunnel or off the model.
import * as THREE from 'three';
import { PartBuilder, LAMP } from './car.js';
import { PALETTE, vehicleMaterial } from './materials.js';
import { SLAB_H } from './mapData.js';
import { groundAt } from './terrain.js';
import { Polyline, offsetPolyline } from './path.js';

const C = {
  wall: '#b3adc3', pilaster: '#a39db6', coping: '#d3cede', floor: '#8a8398', ballast: '#8e869c', tie: '#5b4b48', rail: '#d2d4de',
  void: '#16131e', fence: '#3d3a4c', slab: '#a8a2ba', mast: '#6c7486', platform: '#c9c3dd', edge: '#f0d040', canopy: '#2f5ea8', post: '#6c7180',
  metraBlue: '#1f4f9c',
};
// track centres, metres to the right of southbound travel: the southbound track (west), the middle, the northbound (east)
export const ME_TRACKS = { south: 4.4, mid: 0, north: -4.4 };
const SW = 2.8; // sidewalk on a bridge deck, each side of the roadway
const RAIL_UP = 0.5; // rail top above the channel floor
// the stations in the cut (OSM): Van Buren Street, Museum Campus / 11th Street
const STATIONS = [{ name: 'Van Buren Street', x: 276, z: 980 }, { name: 'Museum Campus/11th Street', x: 379, z: 1861 }];
const PLATFORM = 110, PLAT_W = 2.3;

/** A quad prism: ring of 4 [x, z] corners, y0 → y1: a top in `top`, the sides in `side` (no bottom). */
function prism(B, ring, y0, y1, top, side, opts = {}) {
  const [a, b, c, d] = ring;
  B.face([a[0], y1, a[1]], [b[0], y1, b[1]], [c[0], y1, c[1]], [d[0], y1, d[1]], [0, 1, 0], top, opts);
  for (let i = 0; i < 4; i++) {
    const p = ring[i], q = ring[(i + 1) % 4], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    let nx = (q[1] - p[1]) / L, nz = -(q[0] - p[0]) / L;
    const mx = (a[0] + b[0] + c[0] + d[0]) / 4, mz = (a[1] + b[1] + c[1] + d[1]) / 4;
    if ((p[0] - mx) * nx + (p[1] - mz) * nz < 0) { nx = -nx; nz = -nz; } // outward
    B.face([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], [nx, 0, nz], side, opts);
  }
}

/** Ballast bed, ties and the two rails of one track along `pts` ([[x, z]…]), bed top at y. */
export function layTrack(B, pts, y, opts = {}, tie = 1.6) {
  if (pts.length < 2) return 0;
  const flat = pts.flat();
  B.sweep(flat, false, -1.55, 1.55, y - 0.25, y, C.ballast, { ...opts, cast: false });
  for (const sd of [-1, 1]) B.sweep(flat, false, sd * 0.72 - 0.06, sd * 0.72 + 0.06, y + 0.05, y + 0.2, C.rail, { ...opts, cast: false });
  const pl = new Polyline(flat), q = {};
  let n = 0;
  for (let s = tie / 2; s < pl.length; s += tie) {
    pl.sample(s, q);
    const rx = -q.dz, rz = q.dx, hw = 1.25, hd = 0.12, yt = y + 0.04;
    B.face([q.x + rx * hw - q.dx * hd, yt, q.z + rz * hw - q.dz * hd], [q.x + rx * hw + q.dx * hd, yt, q.z + rz * hw + q.dz * hd], [q.x - rx * hw + q.dx * hd, yt, q.z - rz * hw + q.dz * hd], [q.x - rx * hw - q.dx * hd, yt, q.z - rz * hw - q.dz * hd], [0, 1, 0], C.tie, { ...opts, cast: false });
    n++;
  }
  return n;
}

/** Segment / segment intersection: [t on ab, u on cd] or null. */
function segX(ax, az, bx, bz, cx, cz, dx, dz) {
  const rx = bx - ax, rz = bz - az, sx = dx - cx, sz = dz - cz, den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((cx - ax) * sz - (cz - az) * sx) / den, u = ((cx - ax) * rz - (cz - az) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : null;
}

export function buildMetraElectric(ctx) {
  const { map, B, world, keepClear, surface } = ctx;
  const M = map.metra, fr = map.freight;
  if (!M?.pts?.length || !fr) return null;
  const D = M.depth, HW = M.hw, SUNK = { sunk: true }, FLAT = { sunk: true, cast: false };
  // the open channel: the tunnel mouth (s = 0) to the freight embankment's inner face
  const full = new Polyline(M.pts.flat()), q = {};
  let sEnd = full.length;
  for (let s = 0; s < full.length; s += 0.25) { full.sample(s, q); if (q.z >= fr.Z1) { sEnd = s; break; } }
  const pts = [];
  for (let s = 0; s < sEnd - 0.5; s += 4) { full.sample(s, q); pts.push([q.x, q.z]); }
  full.sample(sEnd, q);
  pts.push([q.x, q.z]);
  const line = new Polyline(pts.flat()), L = line.length;
  const frame = (s) => { line.sample(s, q); return { x: q.x, z: q.z, dx: q.dx, dz: q.dz, mx: -q.dz, mz: q.dx }; }; // m = right of southbound
  const nearestS = (x, z) => { let best = 0, bd = Infinity; for (let s = 0; s <= L; s += 2) { line.sample(s, q); const d = Math.hypot(q.x - x, q.z - z); if (d < bd) { bd = d; best = s; } } return best; };

  // --- streets crossing the channel: a deck for each, the fence / coping / colliders broken under it ---------
  const crossings = [];
  for (const e of map.edges) {
    if (!(e.w >= 3)) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i];
      if (Math.max(ax, bx) < 150 || Math.min(az, bz) > fr.Z1 || Math.max(az, bz) < pts[0][1] - 20) continue;
      for (let k = 1; k < pts.length; k++) {
        const hit = segX(ax, az, bx, bz, pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1]);
        if (!hit) continue;
        const sl = Math.hypot(bx - ax, bz - az) || 1, x = ax + (bx - ax) * hit[0], z = az + (bz - az) * hit[0];
        crossings.push({ e, x, z, ux: (bx - ax) / sl, uz: (bz - az) / sl, w: e.w, s: line.cum[k - 1] + hit[1] * (line.cum[k] - line.cum[k - 1]) });
      }
    }
  }
  crossings.sort((a, b) => a.s - b.s);
  // the point at road-lateral a (right of the road's direction) and channel-lateral l (right of southbound)
  const P = (c, a, l) => {
    const f = frame(c.s), nx = -c.uz, nz = c.ux;
    // c + n·a + u·t = c + m·l + d·k  →  u·t − d·k = m·l − n·a
    const rx = f.mx * l - nx * a, rz = f.mz * l - nz * a, det = -c.ux * f.dz + f.dx * c.uz;
    const t = (rx * -f.dz + f.dx * rz) / (det || 1e-9);
    const k = (c.ux * rz - c.uz * rx) / (det || 1e-9);
    return { p: [c.x + nx * a + c.ux * t, c.z + nz * a + c.uz * t], k };
  };
  // twin carriageways close together share one deck: no parapet (or sidewalk) between them
  for (const c of crossings) { c.inner = { '-1': false, '1': false }; c.A = c.w / 2 + SW + 0.5; }
  for (let i = 0; i < crossings.length; i++) for (let j = i + 1; j < crossings.length; j++) {
    const a = crossings[i], b = crossings[j];
    if (b.s - a.s > 60) break;
    if (Math.abs(a.ux * b.ux + a.uz * b.uz) < 0.94) continue; // not parallel
    const off = (b.x - a.x) * -a.uz + (b.z - a.z) * a.ux; // b's centreline, in a's road-lateral
    const gap = Math.abs(off) - (a.w + b.w) / 2;
    if (gap > 2 * SW + 4) continue;
    const side = Math.sign(off) || 1;
    a.inner[side] = true;
    const bside = Math.sign((a.x - b.x) * -b.uz + (a.z - b.z) * b.ux) || 1;
    b.inner[bside] = true;
    if (gap > 0.2) a.median = { side, a0: side * (a.w / 2), a1: side * (Math.abs(off) - b.w / 2) };
  }
  const bridged = { '-1': [], '1': [] }; // s-intervals along each channel edge under a deck
  const LB = HW + 0.8; // the decks bear on the coping
  const decks = [];
  for (const c of crossings) {
    const ext = (a) => [P(c, a, -LB), P(c, a, LB)];
    const ring = (a0, a1) => { const [p0, p1] = ext(a0), [p3, p2] = ext(a1); return [p0.p, p1.p, p2.p, p3.p]; };
    const aL = c.inner[-1] ? -c.w / 2 : -c.A, aR = c.inner[1] ? c.w / 2 : c.A;
    // the slab and its roadway
    prism(B, ring(aL, aR), -1.15, -0.03, C.slab, C.slab, { cast: false });
    B.face(...ring(-c.w / 2, c.w / 2).map(([x, z]) => [x, -0.012, z]), [0, 1, 0], PALETTE.asphalt, { cast: false, surface: 'asphalt' });
    decks.push(ring(aL, aR));
    // sidewalks and parapets on the outer sides
    for (const sd of [-1, 1]) {
      if (c.inner[sd]) continue;
      const a0 = sd * (c.w / 2), a1 = sd * (c.w / 2 + SW);
      const walk = ring(Math.min(a0, a1), Math.max(a0, a1));
      prism(B, walk, -0.03, SLAB_H, PALETTE.sidewalk, PALETTE.curb, { cast: false });
      surface.addPolygon({ outer: walk, holes: [] }, SLAB_H);
      const b0 = sd * (c.w / 2 + SW), b1 = sd * c.A, par = ring(Math.min(b0, b1), Math.max(b0, b1));
      prism(B, par, SLAB_H, SLAB_H + 1.05, C.coping, C.wall);
      world.addPolygon(par, 'tall');
    }
    if (c.median) {
      const m = ring(Math.min(c.median.a0, c.median.a1), Math.max(c.median.a0, c.median.a1));
      prism(B, m, -0.03, SLAB_H, PALETTE.sidewalk, PALETTE.curb, { cast: false });
      surface.addPolygon({ outer: m, holes: [] }, SLAB_H);
    }
    // girders under the deck edges, facing along the channel
    for (const l of [-LB + 0.4, LB - 0.4]) {
      const g0 = P(c, aL, l).p, g1 = P(c, aR, l).p;
      B.beam(g0[0], -1.5, g0[1], g1[0], -1.5, g1[1], 0.7, '#5d6478', { depth: 0.7, sunk: true });
    }
    for (const l of [-1, 1]) {
      const ks = [P(c, aL, l * LB).k, P(c, aR, l * LB).k];
      bridged[l].push([c.s + Math.min(...ks) - 0.3, c.s + Math.max(...ks) + 0.3]);
    }
  }
  const underDeck = (side, s) => bridged[side].some(([a, b]) => s > a && s < b);

  // --- the channel: floor, retaining walls with pilasters, coping, an iron fence on top -----------------------
  B.sweep(pts.flat(), false, -HW - 0.1, HW + 0.1, -D - 0.6, -D, C.floor, FLAT);
  for (const sd of [-1, 1]) {
    const [l0, l1] = sd > 0 ? [HW - 0.55, HW + 0.1] : [-HW - 0.1, -HW + 0.55];
    B.sweep(pts.flat(), false, l0, l1, -D - 0.6, 0.12, C.wall, SUNK);
    for (let s = 6; s < L - 3; s += 12) { // pilasters on the face
      const f = frame(s), l = sd * (HW - 0.75), x = f.x + f.mx * l, z = f.z + f.mz * l;
      B.obox(x, -D / 2, z, 0.5, D, 1.1, Math.atan2(f.dx, f.dz), C.pilaster, { sunk: true, cast: false });
    }
  }
  // coping + fence + colliders, in runs between the decks
  let fencePosts = 0;
  for (const sd of [-1, 1]) {
    let run = [];
    const flush = () => {
      if (run.length >= 2) {
        const lc0 = sd > 0 ? HW - 0.6 : -HW - 0.4, lc1 = sd > 0 ? HW + 0.4 : -HW + 0.6;
        B.sweep(run.flat(), false, lc0, lc1, 0.12, 0.42, C.coping, { sunk: true, cast: false });
        const lf = sd * (HW + 0.1);
        const fl = offsetPolyline(run, lf).flat();
        for (const y of [0.95, 1.45]) B.sweep(fl, false, -0.04, 0.04, y, y + 0.07, C.fence, { cast: false });
        const pl = new Polyline(fl), t = {};
        for (let s = 0; s <= pl.length; s += 3.2) {
          pl.sample(s, t);
          B.box(t.x - 0.05, 0.42, t.z - 0.05, t.x + 0.05, 1.55, t.z + 0.05, C.fence, { cast: false });
          fencePosts++;
        }
        // the collider: a thin strip along the fence line, in ~20 m pieces
        const edge = offsetPolyline(run, sd * (HW + 0.35)), inner = offsetPolyline(run, sd * (HW - 0.2));
        for (let i = 0; i < edge.length - 1; i += 5) {
          const j = Math.min(edge.length - 1, i + 5);
          const it = world.addPolygon([edge[i], edge[j], inner[j], inner[i]], 'tall');
          if (it) it.wall = true;
        }
      }
      run = [];
    };
    // every 2 m, plus exactly where each deck begins and ends (the fence's collider meets the parapet: no gap)
    const marks = [L, ...bridged[sd].flat().filter((v) => v > 0 && v < L)];
    for (let s = 0; s < L; s += 2) marks.push(s);
    marks.sort((p, r) => p - r);
    for (const ss of marks) {
      if (bridged[sd].some(([a, b]) => ss > a + 1e-6 && ss < b - 1e-6)) { flush(); continue; }
      const f = frame(ss);
      if (run.length && Math.hypot(run[run.length - 1][0] - f.x, run[run.length - 1][1] - f.z) < 0.05) continue;
      run.push([f.x, f.z]);
    }
    flush();
  }

  // --- three tracks, the catenary portals over them ------------------------------------------------------------
  let ties = 0;
  for (const l of Object.values(ME_TRACKS)) ties += layTrack(B, offsetPolyline(pts, l), -D + 0.3, FLAT);
  for (let s = 30; s < L - 10; s += 48) {
    const f = frame(s);
    if (bridged[-1].some(([a, b]) => s > a - 6 && s < b + 6) || bridged[1].some(([a, b]) => s > a - 6 && s < b + 6)) continue;
    const rot = Math.atan2(f.dx, f.dz);
    for (const sd of [-1, 1]) {
      const x = f.x + f.mx * sd * (HW - 0.95), z = f.z + f.mz * sd * (HW - 0.95);
      B.obox(x, -D + 3.3, z, 0.35, 6.6, 0.35, rot, C.mast, { sunk: true, cast: false });
    }
    B.obox(f.x, -1.05, f.z, (HW - 0.8) * 2, 0.35, 0.4, rot, C.mast, { sunk: true, cast: false }); // the cross-span
    for (const l of Object.values(ME_TRACKS)) B.obox(f.x + f.mx * l, -1.45, f.z + f.mz * l, 0.12, 0.5, 0.12, rot, C.mast, { sunk: true, cast: false }); // droppers
  }

  // --- side platforms in the cut: Van Buren Street, Museum Campus / 11th Street ------------------------------
  const stops = [];
  for (const st of STATIONS) {
    const sc = nearestS(st.x, st.z);
    if (sc < PLATFORM / 2 + 5 || sc > L - PLATFORM / 2 - 5) continue;
    stops.push({ name: st.name, s: sc });
    const seg = [];
    for (let s = sc - PLATFORM / 2; s <= sc + PLATFORM / 2 + 0.01; s += 5) { const f = frame(s); seg.push([f.x, f.z]); }
    for (const sd of [-1, 1]) {
      const [l0, l1] = sd > 0 ? [HW - 0.55 - PLAT_W, HW - 0.55] : [-HW + 0.55, -HW + 0.55 + PLAT_W];
      B.sweep(seg.flat(), false, l0, l1, -D, -D + 1.25, C.platform, SUNK);
      const le = sd > 0 ? l0 : l1;
      B.sweep(seg.flat(), false, le - (sd > 0 ? 0 : 0.35), le + (sd > 0 ? 0.35 : 0), -D + 1.25, -D + 1.27, C.edge, FLAT); // the yellow edge
      // a canopy over the middle of the platform, on a row of posts
      const mid = seg.slice(Math.floor(seg.length / 2) - 4, Math.floor(seg.length / 2) + 5);
      B.sweep(mid.flat(), false, l0 - (sd > 0 ? 0.6 : 0), l1 + (sd > 0 ? 0 : 0.6), -D + 4.1, -D + 4.35, C.canopy, SUNK);
      for (const [x, z] of mid) { const lp = (l0 + l1) / 2, f = frame(nearestS(x, z)); B.box(x + f.mx * lp - 0.1, -D + 1.25, z + f.mz * lp - 0.1, x + f.mx * lp + 0.1, -D + 4.1, z + f.mz * lp + 0.1, C.post, { sunk: true, cast: false }); }
      // the stairs up to the street at the platform's north end, against the wall
      const f = frame(sc - PLATFORM / 2 + 8), ls = sd * (HW - 0.55 - 0.9);
      const sx = f.x + f.mx * ls, sz = f.z + f.mz * ls, rot = Math.atan2(f.dx, f.dz);
      for (let k = 0; k < 6; k++) B.obox(sx - f.dx * k * 1.6, -D + 1.25 + (k + 0.5) * ((D - 1.25) / 6), sz - f.dz * k * 1.6, 1.8, (D - 1.25) / 6, 1.7, rot, C.platform, { sunk: true, cast: false });
    }
  }

  // --- the tunnel mouth under Monroe St: the underground Millennium Station lies beyond ---------------------
  {
    const f = frame(0), rot = Math.atan2(f.dx, f.dz);
    B.obox(f.x - f.dx * 0.3, -D / 2 + 0.15, f.z - f.dz * 0.3, HW * 2 + 0.2, D + 0.3, 0.6, rot, C.wall, SUNK); // the headwall
    B.obox(f.x + f.dx * 0.02, -D + 2.9, f.z + f.dz * 0.02, 14.2, 5.8, 0.06, rot, C.void, FLAT); // the dark mouth
    B.obox(f.x + f.dx * 0.06, -D + 6.05, f.z + f.dz * 0.06, 15, 0.45, 0.1, rot, C.metraBlue, FLAT); // a Metra-blue band over it
    B.obox(f.x + f.dx * 0.3, 0.27, f.z + f.dz * 0.3, HW * 2 + 1.4, 0.3, 1.4, rot, C.coping, { sunk: true, cast: false }); // the parapet cap
    // a railing along the headwall's top, and its collider: nobody drives off Monroe St into the cut
    const e0 = [f.x - f.mx * (HW + 0.4), f.z - f.mz * (HW + 0.4)], e1 = [f.x + f.mx * (HW + 0.4), f.z + f.mz * (HW + 0.4)];
    for (const y of [0.95, 1.45]) B.beam(e0[0] + f.dx * 0.35, y, e0[1] + f.dz * 0.35, e1[0] + f.dx * 0.35, y, e1[1] + f.dz * 0.35, 0.07, C.fence, { cast: false });
    for (let k = 0; k <= 6; k++) { const t = k / 6, x = e0[0] + (e1[0] - e0[0]) * t + f.dx * 0.35, z = e0[1] + (e1[1] - e0[1]) * t + f.dz * 0.35; B.box(x - 0.05, 0.42, z - 0.05, x + 0.05, 1.55, z + 0.05, C.fence, { cast: false }); }
    const wall = world.addPolygon([[e0[0] - f.dx * 0.2, e0[1] - f.dz * 0.2], [e1[0] - f.dx * 0.2, e1[1] - f.dz * 0.2], [e1[0] + f.dx * 0.9, e1[1] + f.dz * 0.9], [e0[0] + f.dx * 0.9, e0[1] + f.dz * 0.9]], 'tall');
    if (wall) wall.wall = true;
  }
  // --- the portal under the freight embankment at the south edge ---------------------------------------------
  {
    const f = frame(L);
    const at = (l) => { // the channel's side at lateral l, on the embankment face z = Z1
      const k = (fr.Z1 - f.z - f.mz * l) / (f.dz || 1e-6);
      return [f.x + f.mx * l + f.dx * k, fr.Z1];
    };
    const [xa] = at(-HW + 0.6), [xb] = at(HW - 0.6), x0 = Math.min(xa, xb), x1 = Math.max(xa, xb);
    B.box(x0, -D, fr.Z1 - 0.06, x1, -0.6, fr.Z1 + 1, C.void, FLAT);
    B.box(x0 - 0.8, -0.7, fr.Z1 - 0.5, x1 + 0.8, 0.2, fr.Z1 + 0.05, '#4d5468', SUNK); // the lintel girder
  }

  keepClear.push({ poly: [...offsetPolyline(pts, -HW - 1.5), ...offsetPolyline(pts, HW + 1.5).reverse()] });
  map.metra.decks = decks; // (the HUD's maps draw the streets across the cut)
  map.metra.open = pts;

  // --- the trains: two Highliner sets, each running a trip south (on the west track) then north (on the east) --
  const tracks = {}, rail = (x, z) => groundAt(x, z) - D + 0.3 + 0.2;
  for (const [k, l] of Object.entries(ME_TRACKS)) tracks[k] = new Polyline(offsetPolyline(M.pts, l).flat());
  const stopsOn = (pl) => stops.map((st) => {
    const f = frame(st.s), t = {};
    let best = 0, bd = Infinity;
    for (let s = Math.max(0, st.s - 40); s <= st.s + 40; s += 0.5) { pl.sample(s, t); const d = Math.hypot(t.x - f.x, t.z - f.z); if (d < bd) { bd = d; best = s; } }
    return best;
  });
  const shown = (s) => s > -14 && s < sEnd + 14; // (a car half in the tunnel mouth: the headwall / embankment hides the rest)
  const cars = [highliner(true), highliner(false), highliner(false), highliner(true, true)];
  const group = new THREE.Group();
  group.name = 'metra-electric';
  const trains = [];
  const routes = { 1: { path: tracks.south, stops: stopsOn(tracks.south) }, [-1]: { path: tracks.north, stops: stopsOn(tracks.north) } };
  for (const [i, dir] of [[0, 1], [1, -1]]) {
    const t = new CommuterTrain({ name: `metra-electric-${i}`, cars, routes, rail, shown, first: dir, wait: i * 25, vmax: 17, dwell: 14, ends: [-60, sEnd + 60] });
    group.add(t.group);
    trains.push(t);
  }
  for (const t of trains) t.others = trains;
  (ctx.dynamic ??= []).push(group);
  (ctx.animated ??= []).push({ update: (dt) => { for (const t of trains) t.update(dt); } });
  ctx.metraTrains = trains;
  return { length: Math.round(L), crossings: crossings.length, stops: stops.map((s) => s.name), ties, fencePosts };
}

// --- rolling stock ---------------------------------------------------------------------------------------------
const STAINLESS = '#c9ced8', STAINLESS_DK = '#a8aeba', GLASS = '#2c3446', UNDER = '#3a3d48', ROOF = '#9aa0ac';

function bogies(pb, L, W) {
  for (const z of [-L / 2 + 3.1, L / 2 - 3.1]) {
    pb.box(0, 0.62, z, W - 0.6, 0.5, 3.0, '#2b2d36');
    for (const dz of [-1.0, 1.0]) for (const s of [-1, 1]) pb.wheel(s * 0.95, 0.45, z + dz, 0.45, 0.2, '#22242b');
  }
  pb.box(0, 1.15, 0, W - 0.35, 0.45, L - 1.2, UNDER);
}

/**
 * A Highliner-style bi-level electric car (26 m): stainless body, two window bands, a pantograph on the motor
 * cars and, for a cab car, the raked cab with its windscreen, headlights and a Metra-blue nose. Built facing +z
 * (the cab, if any, at the +z end); `rear` marks the north-end cab car (turned round when placed).
 */
function highliner(cab, rear = false) {
  const pb = new PartBuilder(), L = 25.9, W = 3.2;
  bogies(pb, L, W);
  pb.box(0, 2.9, 0, W, 3.1, L - (cab ? 1.6 : 0.2), STAINLESS);
  pb.box(0, 2.25, 0, W + 0.04, 0.7, L - (cab ? 2.4 : 1.2), GLASS); // the lower deck's windows
  pb.box(0, 3.65, 0, W + 0.04, 0.7, L - (cab ? 2.4 : 1.2), GLASS); // the upper deck's
  pb.box(0, 1.55, 0, W + 0.05, 0.16, L - (cab ? 1.8 : 0.4), C.metraBlue);
  pb.box(0, 2.95, 0, W + 0.05, 0.1, L - (cab ? 1.8 : 0.4), '#c8323c');
  for (const z of [-L / 2 + 4.2, L / 2 - 4.2]) pb.box(0, 2.3, z, W + 0.06, 2.0, 1.3, STAINLESS_DK); // the doors
  pb.taper(4.45, 4.75, { x: W / 2, z0: -L / 2 + 0.6, z1: L / 2 - (cab ? 1.4 : 0.6) }, { x: W / 2 - 0.45, z0: -L / 2 + 0.8, z1: L / 2 - (cab ? 1.8 : 0.8) }, ROOF);
  // the pantograph: a folded diamond on its base frame
  const pz = cab ? -L / 2 + 6 : L / 2 - 6;
  pb.box(0, 4.85, pz, 1.6, 0.18, 1.8, '#4a4e5a');
  pb.box(0, 5.2, pz - 0.5, 0.1, 0.1, 1.6, '#4a4e5a');
  pb.box(0, 5.45, pz, 1.4, 0.08, 0.1, '#4a4e5a');
  if (cab) {
    const zf = L / 2 - 0.8;
    pb.taper(1.3, 4.45, { x: W / 2, z0: zf - 0.01, z1: zf + 0.75 }, { x: W / 2 - 0.15, z0: zf - 0.01, z1: zf + 0.2 }, C.metraBlue); // the raked nose
    pb.box(0, 3.55, zf + 0.42, W - 0.6, 1.0, 0.25, GLASS); // the windscreen
    for (const s of [-1, 1]) {
      pb.box(s * 1.05, 1.95, zf + 0.72, 0.4, 0.22, 0.1, '#fff1bf', LAMP.head);
      pb.box(s * 1.05, 2.3, zf + 0.68, 0.22, 0.14, 0.1, '#e8403d', LAMP.tail);
    }
  } else {
    pb.box(0, 2.6, L / 2, W - 0.4, 2.6, 0.2, '#8a909c'); // the diaphragm
  }
  return { geo: pb.build().geometry, L, flip: rear };
}

/** A gallery bi-level coach (25.9 m): fluted stainless, the gallery's window row over the lower deck's. */
function galleryCar(cab, rear = false) {
  const pb = new PartBuilder(), L = 25.9, W = 3.2;
  bogies(pb, L, W);
  pb.box(0, 2.85, 0, W, 3.0, L - 0.3, STAINLESS);
  for (let z = -L / 2 + 1; z < L / 2 - 0.8; z += 1.1) pb.box(0, 2.85, z, W + 0.05, 3.0, 0.08, STAINLESS_DK); // the fluting
  pb.box(0, 2.2, 0, W + 0.07, 0.75, L - 6, GLASS);
  pb.box(0, 3.7, 0, W + 0.07, 0.6, L - 6, GLASS);
  for (const z of [-0.8, 0.8]) pb.box(0, 2.4, z, W + 0.08, 2.2, 1.3, STAINLESS_DK); // the centre doors
  pb.taper(4.35, 4.7, { x: W / 2, z0: -L / 2 + 0.2, z1: L / 2 - 0.2 }, { x: W / 2 - 0.5, z0: -L / 2 + 0.5, z1: L / 2 - 0.5 }, ROOF);
  if (cab) {
    const zf = L / 2 - 0.15;
    pb.box(0, 2.6, zf + 0.12, W - 0.1, 3.4, 0.22, C.metraBlue); // the cab end
    pb.box(0, 3.75, zf + 0.25, W - 0.7, 0.75, 0.06, GLASS);
    for (const s of [-1, 1]) {
      pb.box(s * 1.0, 1.75, zf + 0.26, 0.4, 0.22, 0.08, '#fff1bf', LAMP.head);
      pb.box(s * 1.2, 4.25, zf + 0.26, 0.2, 0.14, 0.08, '#e8403d', LAMP.tail);
    }
  }
  return { geo: pb.build().geometry, L, flip: rear };
}

/** A diesel locomotive (20.5 m): full-width silver cowl body, blue skirt with a red stripe, cab and nose at +z. */
function locomotive() {
  const pb = new PartBuilder(), L = 20.5, W = 3.1;
  bogies(pb, L, W);
  pb.box(0, 1.0, 0, 2.6, 0.9, 5.5, '#26252e'); // the fuel tank
  pb.box(0, 3.05, -0.6, W, 3.3, L - 3.2, '#b9bec9'); // the cowl
  pb.box(0, 1.65, 0, W + 0.04, 0.62, L - 0.4, '#1f3f7a'); // the blue skirt
  pb.box(0, 2.02, 0, W + 0.05, 0.12, L - 0.6, '#c8323c'); // the red stripe
  pb.box(0, 4.75, -2.5, 1.6, 0.12, 9, '#3a3946'); // the radiator fans' walkway on the roof
  for (const z of [-6, -3.5, -1]) pb.box(0, 4.82, z, 1.2, 0.1, 1.2, '#26252e');
  pb.box(0, 4.95, 2.2, 0.5, 0.5, 0.6, '#26252e'); // the stack
  const zc = L / 2 - 2.2;
  pb.box(0, 3.35, zc, W, 2.7, 1.6, '#b9bec9'); // the cab
  pb.box(0, 4.0, zc + 0.82, W - 0.5, 0.75, 0.06, GLASS);
  for (const s of [-1, 1]) pb.box(s * 1.56, 4.0, zc, 0.04, 0.7, 1.1, GLASS);
  pb.taper(1.35, 3.0, { x: W / 2, z0: zc + 0.8, z1: L / 2 + 0.2 }, { x: W / 2 - 0.2, z0: zc + 0.8, z1: L / 2 - 0.4 }, '#1f3f7a'); // the nose
  pb.box(0, 2.5, L / 2 + 0.1, 0.8, 0.26, 0.1, '#fff6d8', LAMP.head);
  pb.box(0, 4.6, -L / 2 + 1.3, 0.8, 0.22, 0.1, '#ff5a50', LAMP.tail);
  return { geo: pb.build().geometry, L, flip: false };
}

/** The Rock Island set: the locomotive at the south (outbound) end, three gallery cars, the cab car north. */
export function rockIslandConsist() {
  return [locomotive(), galleryCar(false), galleryCar(false), galleryCar(false), galleryCar(true, true)];
}

const _f = {}, _r = {};
/**
 * A commuter train running out-and-back trips on an open line (path arc length s runs north → south): it
 * comes out of the far end, calls at the platforms on the way (`stops`, arc lengths of the platform centres),
 * runs off the other end, waits out of sight and comes back the other way. `routes[dir]` = { path, stops } for
 * southbound (1) and northbound (−1) running; `rail(x, z)` = rail-top height; `shown(s)` hides a car whose
 * centre is in a tunnel or off the model; `cars` are ordered south end first.
 */
export class CommuterTrain {
  constructor({ name, cars, routes, rail, shown, first = 1, wait = 0, vmax = 16, dwell = 12, ends, gap = 0.9, pause = [18, 40] }) {
    Object.assign(this, { routes, rail, shown, vmax, dwell, ends, pause });
    this.group = new THREE.Group();
    this.group.name = name;
    this.cars = [];
    let off = 0;
    for (const c of cars) {
      const m = new THREE.Mesh(c.geo, vehicleMaterial());
      m.castShadow = true;
      m.rotation.order = 'YXZ';
      m.visible = false;
      this.group.add(m);
      this.cars.push({ m, L: c.L, flip: c.flip, off: off + c.L / 2 });
      off += c.L + gap;
    }
    this.len = off - gap;
    this.dir = -first; // begin() turns it round
    this.wait = wait;
    this.others = [];
    this.south = -1e9;
    this.speed = 0;
    this.dwellLeft = 0;
    if (wait <= 0) this.begin();
  }

  begin() {
    this.dir = -this.dir;
    const r = this.routes[this.dir];
    this.path = r.path;
    this.stops = r.stops.slice();
    // southbound: the whole train still north of ends[0] (in the tunnel / the station); northbound: all of it
    // still south of ends[1] (under the embankment / off the model)
    this.south = this.dir > 0 ? this.ends[0] : this.ends[1] + this.len;
    this.speed = this.vmax * 0.8;
    this.running = true;
  }

  at(s, out) { // arc → point, carried straight on past either end
    const p = this.path, L = p.length;
    if (s < 0) { p.sample(0, out); out.x += out.dx * s; out.z += out.dz * s; }
    else if (s > L) { p.sample(L, out); out.x += out.dx * (s - L); out.z += out.dz * (s - L); }
    else p.sample(s, out);
    return out;
  }

  get lead() { return this.dir > 0 ? this.south : this.south - this.len; }

  update(dt) {
    if (!this.running) {
      if ((this.wait -= dt) > 0) return;
      this.begin();
    }
    if (this.dwellLeft > 0) { this.dwellLeft -= dt; this.speed = 0; }
    else {
      // the next platform (its centre lines up with the train's middle) and the train ahead on the same track
      const mid = this.south - this.len / 2;
      let lim = Infinity;
      for (const s of this.stops) {
        const d = (s - mid) * this.dir;
        if (d > -1) lim = Math.min(lim, Math.max(0, d));
      }
      for (const o of this.others) {
        if (o === this || !o.running || o.path !== this.path) continue;
        const rear = o.dir > 0 ? o.south - o.len : o.south, d = (rear - this.lead) * this.dir;
        if (d > 0) lim = Math.min(lim, Math.max(0, d - 40));
      }
      const vt = Math.min(this.vmax, Math.sqrt(2 * 1.0 * Math.max(0, lim - 0.1)) + (lim > 0.4 ? 0.2 : 0));
      this.speed += Math.max(-2.5, Math.min(0.9, (vt - this.speed) * 2)) * dt;
      this.speed = Math.max(0, this.speed);
      const stop = this.stops.find((s) => Math.abs(s - mid) < 0.8);
      if (stop != null && this.speed < 1.2) { this.dwellLeft = this.dwell; this.speed = 0; this.stops = this.stops.filter((s) => s !== stop); }
    }
    this.south += this.dir * this.speed * dt;
    const done = this.dir > 0 ? this.south - this.len > this.ends[1] : this.south < this.ends[0];
    if (done) {
      this.running = false;
      this.wait = this.pause[0] + Math.random() * (this.pause[1] - this.pause[0]);
      for (const c of this.cars) c.m.visible = false;
      return;
    }
    this.place();
  }

  place() {
    for (const c of this.cars) {
      const sc = this.south - c.off;
      c.m.visible = this.shown(sc);
      if (!c.m.visible) continue;
      const k = c.L / 2 - 3.1;
      const f = this.at(sc + k, _f), r = this.at(sc - k, _r); // f: the south bogie, r: the north one
      const yF = this.rail(f.x, f.z), yR = this.rail(r.x, r.z), run = Math.hypot(f.x - r.x, f.z - r.z) || 1;
      c.m.position.set((f.x + r.x) / 2, (yF + yR) / 2, (f.z + r.z) / 2);
      c.m.rotation.y = Math.atan2(f.x - r.x, f.z - r.z) + (c.flip ? Math.PI : 0);
      c.m.rotation.x = -Math.atan2(yF - yR, run) * (c.flip ? -1 : 1);
    }
  }
}
