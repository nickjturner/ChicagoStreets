// rails.js — the railways of the South Loop and the West Loop (scripts/fetch-chicago.js → map.rails, real OSM
// tracks; never the ones underground or under a roof):
//   • the Union Station / Amtrak / Metra yards on the west bank and the Metra Electric down the Grant Park cut:
//     ballast beds, ties and rails at grade, rails laid flush where a street crosses them;
//   • the Rock Island line out of LaSalle Street Station on its embankment (concrete walls and a ballast top,
//     about 6 m up), crossing the streets on steel girder spans;
//   • where a main line reaches the south edge it climbs onto the freight line's embankment and curves into its
//     track, so every line joins the freight railway looping round the model; yard tracks end at buffer stops.
// All static geometry through the shared builder (a few colour buckets); embankment walls collide.
import { PALETTE } from './materials.js';
import { filletPolyline } from './path.js';
import { RAIL } from './freight.js';

const C = { ballast: '#8e869c', bed: '#a09aae', tie: '#5b4b48', rail: '#d2d4de', wall: '#aaa4bb', coping: '#d3cede', steel: '#4d5468', steel2: '#636b80', bumper: '#d94a3a', bumperY: '#f0c040' };
const BASE = 0.25; // the yards are sidewalk-level slabs
const H_RI = 6; // the Rock Island embankment: girder spans clear a double-decker
const STEP = 4, TIE = 1.6;

/** Point / heading along a polyline at arc length s. */
function sampler(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = cum[cum.length - 1];
  return {
    L,
    at(s, out) {
      s = Math.max(0, Math.min(L, s));
      let i = 1;
      while (i < cum.length - 1 && cum[i] < s) i++;
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], l = cum[i] - cum[i - 1] || 1, t = (s - cum[i - 1]) / l;
      out.x = ax + (bx - ax) * t; out.z = az + (bz - az) * t; out.dx = (bx - ax) / l; out.dz = (bz - az) / l;
      return out;
    },
  };
}

export function buildRails(ctx) {
  const { map, B, world } = ctx;
  const fr = map.freight, b = map.bounds;
  const list = map.rails ?? [];
  if (!list.length || !fr) return null;
  const Z1 = fr.Z1, zTrack = b.maxZ - RAIL.tracks[1]; // the freight line's inner face / its nearer track

  // every street (raised or not), as a coarse segment grid: a track never climbs or builds a wall under one —
  // it stays down to cross, or (already up on its embankment) passes over on an open girder span
  const G = 40, grid = new Map();
  for (const e of map.edges) {
    if (e.minor) continue;
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i];
      for (let gx = Math.floor(Math.min(ax, bx) / G); gx <= Math.floor(Math.max(ax, bx) / G); gx++)
        for (let gz = Math.floor(Math.min(az, bz) / G); gz <= Math.floor(Math.max(az, bz) / G); gz++) {
          const k = `${gx},${gz}`;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push([ax, az, bx, bz, e.w / 2, !!ctx.decks?.byEdge?.get(e)]); // (raised = a real deck in the game)
        }
    }
  }
  const roadAt = (x, z, pad = 0.5) => (grid.get(`${Math.floor(x / G)},${Math.floor(z / G)}`) ?? []).find(([ax, az, bx, bz, hw]) => {
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t) < hw + pad;
  });
  const onRoad = (x, z, pad) => !!roadAt(x, z, pad);

  // --- which line is which, and its height along the way -------------------------------------------------
  const isRI = (r) => r.main && r.pts.every(([x]) => x > -620 && x < -320) && r.pts.some(([, z]) => z > 1150);
  const riZ0 = Math.min(...list.filter(isRI).flatMap((r) => r.pts.map((p) => p[1])), Infinity);
  const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  const tracks = [], portals = [];
  let bumpers = 0, merged = 0;
  for (const r of list) {
    let pts = r.pts.map((p) => [p[0], p[1]]);
    if (pts[0][1] > pts[pts.length - 1][1]) pts.reverse(); // run north → south
    const ri = isRI(r);
    const reachesEdge = pts[pts.length - 1][1] > Z1 - 12;
    let h = () => 0, merge = false, bumper = null;
    if (ri) {
      h = (z) => (z < riZ0 + 100 ? 1 + (H_RI - 1) * ease((z - riZ0) / 100) : z < Z1 - 70 ? H_RI : H_RI + (RAIL.H - H_RI) * ease((z - (Z1 - 70)) / 70));
      merge = reachesEdge;
    } else if (r.main && reachesEdge) {
      // the streets it crosses on the way to the edge: [enter, leave, raised deck?]
      const S = sampler(pts), q = {}, xs = [];
      let cur = null;
      for (let s = 0; s < S.L; s += 2) {
        S.at(s, q);
        if (q.z >= Z1) break;
        const rd = q.z > Z1 - 600 && roadAt(q.x, q.z, 2);
        if (rd && !cur) cur = [q.z, q.z, rd[5]];
        else if (rd) { cur[1] = q.z; cur[2] ||= rd[5]; }
        else if (cur) { xs.push(cur); cur = null; }
      }
      if (cur) xs.push(cur);
      for (let k = xs.length - 1; k > 0; k--) if (xs[k][0] - xs[k - 1][1] < 30) { xs[k - 1][1] = xs[k][1]; xs[k - 1][2] ||= xs[k][2]; xs.splice(k, 1); } // dual carriageways = one crossing
      const last = xs[xs.length - 1], prev = xs[xs.length - 2];
      const after = last ? last[1] + 8 : -Infinity;
      if (Z1 - after >= 70) { // room to climb after the last street: up the ramp onto the freight line
        const z0 = Math.max(Z1 - 130, after), span = Z1 - z0;
        h = (z) => RAIL.H * ease((z - z0) / span);
        merge = true;
      } else if (last && !last[2] && last[0] - 140 > (prev ? prev[1] + 8 : -Infinity)) {
        // climb before it, cross it on a girder span high enough for a double-decker, ease down onto the line
        const z0 = last[0] - 140, zTop = last[0] - 10, zOff = last[1];
        h = (z) => (z < zOff ? H_RI * ease((z - z0) / (zTop - z0)) : H_RI + (RAIL.H - H_RI) * ease((z - zOff) / Math.max(10, Z1 - zOff)));
        merge = true;
      } else { // stuck under a raised deck up to the wall: into a portal in the freight embankment
        let cut = S.L;
        for (let s = 0; s < S.L; s += 1) { S.at(s, q); if (q.z > Z1 - 0.3) { cut = s; break; } }
        const keep = [];
        for (let s = 0; s < cut; s += STEP) { S.at(s, q); keep.push([q.x, q.z]); }
        S.at(cut, q); keep.push([q.x, q.z]);
        pts = keep;
        portals.push(q.x);
      }
    } else if (reachesEdge) {
      // a yard track: buffer stop short of the freight line's wall
      const S = sampler(pts), q = {};
      let cut = S.L;
      for (let s = 0; s < S.L; s += 1) { S.at(s, q); if (q.z > Z1 - 12) { cut = s; break; } }
      const keep = [];
      for (let s = 0; s < cut; s += STEP) { S.at(s, q); keep.push([q.x, q.z]); }
      S.at(cut, q); keep.push([q.x, q.z]);
      pts = keep;
      bumper = { x: q.x, z: q.z, dx: q.dx, dz: q.dz };
      bumpers++;
    }
    if (merge) {
      // into the freight line: off the end of the line, curving west onto its nearer track
      const S = sampler(pts), q = {};
      let sCut = S.L;
      for (let s = 0; s < S.L; s += 1) { S.at(s, q); if (q.z > Z1 - 22) { sCut = s; break; } }
      const keep = [];
      for (let s = 0; s < sCut; s += STEP) { S.at(s, q); keep.push([q.x, q.z]); }
      S.at(sCut, q);
      const cornerX = q.x + (q.dz > 0.2 ? (q.dx / q.dz) * (zTrack - q.z) : 0);
      pts = filletPolyline([...keep, [q.x, q.z], [cornerX, zTrack], [cornerX - 90, zTrack]], 34);
      merged++;
    }
    tracks.push({ pts, h, ri, bumper, main: !!r.main });
  }

  // --- geometry ------------------------------------------------------------------------------------------
  const q = {};
  let ties = 0;
  for (const t of tracks) {
    const S = sampler(t.pts);
    if (S.L < 4) continue;
    const mark = B.mark();
    const hz = (z) => t.h(z);
    const raised = (z) => hz(z) > 0.35;
    // samples: position, heading, height, over a street?, up on the freight line's own embankment?
    const n = Math.max(1, Math.ceil(S.L / STEP)), smp = [];
    for (let i = 0; i <= n; i++) { S.at((i / n) * S.L, q); smp.push({ x: q.x, z: q.z, dx: q.dx, dz: q.dz, road: onRoad(q.x, q.z), up: raised(q.z), top: q.z > Z1 - 1 }); }
    // runs of one kind: bed (at grade) · xing (rails set in a street) · bank (embankment) · span (girders over a
    // street) · top (on the freight line's embankment, which is already there)
    const kind = (p) => (p.top ? 'top' : p.up ? (p.road ? 'span' : 'bank') : p.road ? 'xing' : 'bed');
    const mid = (p, r) => ({ ...p, x: (p.x + r.x) / 2, z: (p.z + r.z) / 2 });
    let i0 = 0;
    for (let i = 1; i <= smp.length; i++) {
      if (i < smp.length && kind(smp[i]) === kind(smp[i0])) continue;
      const k = kind(smp[i0]), core = smp.slice(i0, i);
      // the run meets its neighbours half-way between samples
      const run = [...(i0 > 0 ? [mid(smp[i0 - 1], smp[i0])] : []), ...core, ...(i < smp.length ? [mid(smp[i - 1], smp[i])] : [])];
      i0 = i;
      if (run.length < 2) continue;
      const line = run.flatMap((p) => [p.x, p.z]);
      const yRail = k === 'xing' ? 0.02 : BASE + 0.2;
      if (k === 'bed') B.sweep(line, false, -1.8, 1.8, BASE, BASE + 0.16, C.ballast, { cast: false });
      if (k === 'top') B.sweep(line, false, -1.6, 1.6, BASE, BASE + 0.16, C.ballast, { cast: false });
      if (k === 'bank') { // the embankment: walls built flush with the ground, lifted by the warp below
        B.sweep(line, false, -3.4, 3.4, BASE - 8, BASE, C.wall);
        B.sweep(line, false, -3.6, -3.1, BASE, BASE + 0.35, C.coping, { cast: false });
        B.sweep(line, false, 3.1, 3.6, BASE, BASE + 0.35, C.coping, { cast: false });
        B.sweep(line, false, -2.2, 2.2, BASE, BASE + 0.2, C.ballast, { cast: false });
        for (let a = 0; a < core.length - 1; a += 5) { // collide in ~20 m strips
          const p0 = core[a], p1 = core[Math.min(core.length - 1, a + 5)], rx = -p0.dz, rz = p0.dx, rx1 = -p1.dz, rz1 = p1.dx;
          world.addPolygon([[p0.x + rx * 3.4, p0.z + rz * 3.4], [p1.x + rx1 * 3.4, p1.z + rz1 * 3.4], [p1.x - rx1 * 3.4, p1.z - rz1 * 3.4], [p0.x - rx * 3.4, p0.z - rz * 3.4]]);
        }
      }
      if (k === 'span') { // a steel girder span over the street (the deck and its two plate girders)
        B.sweep(line, false, -2.4, 2.4, BASE - 0.5, BASE + 0.2, C.steel2, { cast: false });
        for (const sd of [-1, 1]) B.sweep(line, false, sd > 0 ? 2.2 : -2.75, sd > 0 ? 2.75 : -2.2, BASE - 1.1, BASE + 1.1, C.steel);
      }
      for (const sd of [-1, 1]) B.sweep(line, false, sd * 0.72 - 0.06, sd * 0.72 + 0.06, yRail, yRail + 0.12, C.rail, { cast: false });
    }
    // ties (flat tops), except across a street
    for (let s = TIE / 2; s < S.L; s += TIE) {
      S.at(s, q);
      if (onRoad(q.x, q.z) && !raised(q.z)) continue;
      const y = BASE + 0.2, rx = -q.dz, rz = q.dx, hw = 1.25, hd = 0.12;
      B.face([q.x + rx * hw - q.dx * hd, y, q.z + rz * hw - q.dz * hd], [q.x + rx * hw + q.dx * hd, y, q.z + rz * hw + q.dz * hd], [q.x - rx * hw + q.dx * hd, y, q.z - rz * hw + q.dz * hd], [q.x - rx * hw - q.dx * hd, y, q.z - rz * hw - q.dz * hd], [0, 1, 0], C.tie);
      ties++;
    }
    if (t.bumper) { // the buffer stop: a red frame with a yellow beam
      const { x, z, dx, dz } = t.bumper, rot = Math.atan2(dx, dz);
      B.obox(x, BASE + 0.6, z, 2.4, 0.5, 0.5, rot, C.bumperY);
      for (const sd of [-1, 1]) B.obox(x - dz * sd * 0.9 - dx * 0.6, BASE + 0.45, z + dx * sd * 0.9 - dz * 0.6, 0.25, 0.9, 1.4, rot, C.bumper);
      world.addCircle(x, z, 1.2);
    }
    B.warpSince(mark, (x, z) => hz(z)); // the embankments and the climbs
  }
  // the portals: dark openings in the freight embankment's inner wall (neighbouring tracks share one), a steel
  // lintel over each and pilasters either side — the lines carry on inside to join the freight railway
  portals.sort((p, r) => p - r);
  const groups = [];
  for (const x of portals) { const g = groups[groups.length - 1]; if (g && x - g[1] < 9) g[1] = x; else groups.push([x, x]); }
  for (const [a, c] of groups) {
    const x0 = a - 3.4, x1 = c + 3.4;
    B.box(x0, 0, Z1 - 0.04, x1, RAIL.H - 0.9, Z1 + 1.2, '#16131e', { cast: false }); // the dark opening
    B.box(x0 - 0.6, RAIL.H - 1.0, Z1 - 0.5, x1 + 0.6, RAIL.H - 0.2, Z1 + 0.1, C.steel); // the lintel girder
    for (const px of [x0 - 0.9, x1 + 0.1]) B.box(px, 0, Z1 - 0.55, px + 0.8, RAIL.H - 0.1, Z1 + 0.1, C.wall); // pilasters
  }
  return { tracks: tracks.length, merged, bumpers, portals: groups.length, ties };
}
