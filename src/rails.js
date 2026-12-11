// rails.js — the railways of the South Loop and the West Loop (scripts/fetch-chicago.js → map.rails, real OSM
// tracks; never the ones underground or under a roof):
//   • the Union Station / Amtrak / Metra yards on the west bank and the Metra Electric down the Grant Park cut:
//     ballast beds, ties and rails at grade, rails laid flush where a street crosses them;
//   • the Rock Island line out of LaSalle Street Station on its embankment (concrete walls and a ballast top,
//     about 6 m up), crossing the streets on steel girder spans;
//   • where a main line reaches the south edge it climbs onto the freight line's embankment and curves into its
//     track, so every line joins the freight railway looping round the model; yard tracks end at buffer stops.
//     The Rock Island is the exception: it runs straight on south over the freight line and off the model;
//   • the tracks come straight out of the buildings over them (user spec): the Rock Island out of LaSalle Street
//     Station's train shed, already up at embankment height, and the Union Station lines out from under the post
//     office south of Harrison, across Polk St — each through a dark opening in the building's face.
// A diesel push-pull set (metra.js) runs the Rock Island: out of the station, south and off the edge, and back.
// All static geometry through the shared builder (a few colour buckets); embankment walls collide.
import { PALETTE } from './materials.js';
import { filletPolyline, Polyline } from './path.js';
import { RAIL, FRINGE } from './freight.js';
import { groundAt } from './terrain.js';
import { CommuterTrain, rockIslandConsist } from './metra.js';

const C = { ballast: '#8e869c', bed: '#a09aae', tie: '#5b4b48', rail: '#d2d4de', wall: '#aaa4bb', coping: '#d3cede', steel: '#4d5468', steel2: '#636b80', bumper: '#d94a3a', bumperY: '#f0c040' };
const BASE = 0.25; // the yards are sidewalk-level slabs
const H_RI = 6; // the Rock Island embankment: girder spans clear a double-decker
const STEP = 4, TIE = 1.6;
// where tracks come out from under a building: north ends inside these boxes run on north to the building's face
const EMERGE = [
  { name: 'LaSalle Street Station', x0: -540, x1: -455, z0: 1150, z1: 1200 }, // the train shed over Ida B. Wells Dr
  { name: 'Union Station', x0: -1010, x1: -940, z0: 1515, z1: 1545 }, // the post office over the south approach
];
export const isRockIsland = (r) => r.main && r.pts.every(([x]) => x > -620 && x < -320) && r.pts.some(([, z]) => z > 1150);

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
  // it stays down to cross, or (already up on its embankment) passes over on an open girder span. Service roads
  // and alleys only count where the rails cross them at grade (set into the asphalt, no ballast or ties on it).
  const G = 40, grid = new Map();
  for (const e of map.edges) {
    for (let i = 1; i < e.pts.length; i++) {
      const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], pad = e.w / 2 + 2.5; // (every cell its asphalt reaches)
      for (let gx = Math.floor((Math.min(ax, bx) - pad) / G); gx <= Math.floor((Math.max(ax, bx) + pad) / G); gx++)
        for (let gz = Math.floor((Math.min(az, bz) - pad) / G); gz <= Math.floor((Math.max(az, bz) + pad) / G); gz++) {
          const k = `${gx},${gz}`;
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push([ax, az, bx, bz, e.w / 2, !!ctx.decks?.byEdge?.get(e), !!e.minor]); // (raised = a real deck in the game)
        }
    }
  }
  const roadAt = (x, z, pad = 0.5, minor = false) => (grid.get(`${Math.floor(x / G)},${Math.floor(z / G)}`) ?? []).find(([ax, az, bx, bz, hw, , isMinor]) => {
    if (isMinor && !minor) return false;
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t) < hw + pad;
  });
  const onRoad = (x, z, pad) => !!roadAt(x, z, pad);
  const onAnyRoad = (x, z) => !!roadAt(x, z, 0.3, true); // (at grade: alleys and service roads too)

  // --- out from under a building: the first footprint edge a ray from (x, z) along (dx, dz) meets ----------------
  const rings = [...map.buildings.map((bd) => ({ o: bd.o, m: bd.m ?? 0 })), ...(map.landmarks ?? []).flatMap((l) => (l.outlines ?? []).map((o) => ({ o, m: 0 })))];
  const hitBuilding = (x, z, dx, dz, maxD) => {
    const ex = x + dx * maxD, ez = z + dz * maxD, bx0 = Math.min(x, ex), bx1 = Math.max(x, ex), bz0 = Math.min(z, ez), bz1 = Math.max(z, ez);
    let best = null;
    for (const { o, m } of rings) {
      if (!o.some(([px, pz]) => px > bx0 - 150 && px < bx1 + 150 && pz > bz0 - 150 && pz < bz1 + 150)) continue;
      for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
        const [ax, az] = o[j], [cx, cz] = o[i], sx = cx - ax, sz = cz - az, den = dx * sz - dz * sx;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((ax - x) * sz - (az - z) * sx) / den, u = ((ax - x) * dz - (az - z) * dx) / den;
        if (t < 0 || t > maxD || u < 0 || u > 1 || (best && t >= best.d)) continue;
        const sl = Math.hypot(sx, sz) || 1;
        best = { d: t, m, ex: sx / sl, ez: sz / sl };
      }
    }
    return best;
  };

  // --- which line is which, and its height along the way -------------------------------------------------
  const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
  // the Rock Island leaves the station shed up at embankment height and eases down onto the freight line's level
  const hRI = (z) => (z < Z1 - 70 ? H_RI : H_RI + (RAIL.H - H_RI) * ease((z - (Z1 - 70)) / 70));
  const tracks = [], portals = [], faces = [];
  let bumpers = 0, merged = 0;
  for (const r of list) {
    let pts = r.pts.map((p) => [p[0], p[1]]);
    if (pts[0][1] > pts[pts.length - 1][1]) pts.reverse(); // run north → south
    const ri = isRockIsland(r);
    // a line out from under a building: carried on north to its face
    const zone = EMERGE.find((zn) => pts[0][0] > zn.x0 && pts[0][0] < zn.x1 && pts[0][1] > zn.z0 && pts[0][1] < zn.z1);
    let emerged = false;
    if (zone) {
      const [ax, az] = pts[0], [bx, bz] = pts[1], L = Math.hypot(ax - bx, az - bz) || 1, dx = (ax - bx) / L, dz = (az - bz) / L; // back up the line
      const hit = hitBuilding(ax, az, dx, dz, 60);
      if (hit && hit.d > 0.5) {
        pts.unshift([ax + dx * (hit.d - 0.15), az + dz * (hit.d - 0.15)]);
        faces.push({ zone: zone.name, x: ax + dx * hit.d, z: az + dz * hit.d, dx, dz, ex: hit.ex, ez: hit.ez, y0: ri ? H_RI : 0, y1: (ri ? Math.max(H_RI, hit.m) : 0) + 6.2 });
        emerged = true;
      }
    }
    const reachesEdge = pts[pts.length - 1][1] > Z1 - 12;
    let h = () => 0, merge = false, bumper = null, offEdge = false;
    if (ri) {
      h = hRI;
      if (reachesEdge) { // straight on south over the freight line and the blocks beyond, to the model's frame
        const [ax, az] = pts[pts.length - 2], [bx, bz] = pts[pts.length - 1], L = Math.hypot(bx - ax, bz - az) || 1, dx = (bx - ax) / L, dz = (bz - az) / L;
        const k = (b.maxZ + FRINGE + 1 - bz) / Math.max(0.3, dz);
        pts.push([bx + dx * k, bz + dz * k]);
        offEdge = true;
      }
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
    tracks.push({ pts, h, ri, bumper, main: !!r.main, emerged, offEdge });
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
    const n = Math.max(1, Math.ceil(S.L / 2)), smp = []; // (2 m: a ballast bed stops within a metre of a crossing street)
    for (let i = 0; i <= n; i++) {
      S.at((i / n) * S.L, q);
      const o = q.z - b.maxZ; // past the map edge: out over the blocks beyond (their frontage road and back street)
      const up = raised(q.z);
      smp.push({ x: q.x, z: q.z, dx: q.dx, dz: q.dz, road: o > 0 ? o < 11.5 || o > FRINGE - 13.5 : up ? onRoad(q.x, q.z) : onAnyRoad(q.x, q.z), up, top: q.z > Z1 - 1 && o <= 0 });
    }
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
        for (let a = 0; a < core.length - 1; a += 10) { // collide in ~20 m strips
          const p0 = core[a], p1 = core[Math.min(core.length - 1, a + 10)], rx = -p0.dz, rz = p0.dx, rx1 = -p1.dz, rz1 = p1.dx;
          if (p0.z > Z1) continue; // (beyond the freight line: scenery)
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
      if (!raised(q.z) && onAnyRoad(q.x, q.z)) continue;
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

  // where the tracks come out of a building: one dark opening across the face for the whole fan of them, a
  // steel lintel over it (just proud of the facade, facing back down the tracks)
  const openings = [];
  for (const zone of new Set(faces.map((f) => f.zone))) {
    const fs = faces.filter((f) => f.zone === zone), f0 = fs[0];
    const along = (f) => (f.x - f0.x) * f0.ex + (f.z - f0.z) * f0.ez;
    const a0 = Math.min(...fs.map(along)) - 3.2, a1 = Math.max(...fs.map(along)) + 3.2;
    const P = (a, out) => [f0.x + f0.ex * a - f0.dx * out, f0.z + f0.ez * a - f0.dz * out];
    const y0 = Math.min(...fs.map((f) => f.y0)), y1 = Math.max(...fs.map((f) => f.y1));
    const [p0, p1] = [P(a0, 0.08), P(a1, 0.08)];
    B.face([p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]], [-f0.dx, 0, -f0.dz], '#16131e', { cast: false });
    const [l0, l1] = [P(a0 - 0.5, 0.25), P(a1 + 0.5, 0.25)];
    B.beam(l0[0], y1 + 0.35, l0[1], l1[0], y1 + 0.35, l1[1], 0.7, C.steel, { depth: 0.5 });
    openings.push({ zone, tracks: fs.length });
  }

  // --- the Rock Island's diesel set: one track chained from the station shed to the frame ---------------------
  // (pieces join where one ends within a few metres of the next one's start, heading on within 25°)
  const ri = tracks.filter((t) => t.ri && t.pts.length >= 2);
  const lenOf = (p) => p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
  const headDir = (p, end) => { const [a, c] = end ? [p[p.length - 2], p[p.length - 1]] : [p[0], p[1]]; const L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return [(c[0] - a[0]) / L, (c[1] - a[1]) / L]; };
  const next = ri.map((ti) => ri.map((tj, j) => {
    if (ti === tj) return null;
    const e = ti.pts[ti.pts.length - 1], st = tj.pts[0];
    if (Math.hypot(e[0] - st[0], e[1] - st[1]) > 3) return null;
    const [ax, az] = headDir(ti.pts, true), [bx, bz] = headDir(tj.pts, false), cos = ax * bx + az * bz;
    return cos > Math.cos((25 * Math.PI) / 180) ? { j, cost: lenOf(tj.pts) + (1 - cos) * 400 } : null;
  }).filter(Boolean));
  let route = null;
  ri.forEach((t, s0) => {
    if (!t.emerged) return;
    const dist = new Map([[s0, lenOf(t.pts)]]), prev = new Map(), open = [s0];
    while (open.length) {
      open.sort((a, c) => dist.get(a) - dist.get(c));
      const i = open.shift();
      for (const { j, cost } of next[i]) {
        const d = dist.get(i) + cost;
        if (!dist.has(j) || d < dist.get(j)) { dist.set(j, d); prev.set(j, i); open.push(j); }
      }
    }
    for (const [i, d] of dist) {
      if (!ri[i].offEdge || (route && d >= route.d)) continue;
      const chain = [i];
      while (prev.has(chain[0])) chain.unshift(prev.get(chain[0]));
      route = { d, chain };
    }
  });
  let diesel = null;
  if (route) {
    const pts = [];
    for (const i of route.chain) for (const p of ri[i].pts) if (!pts.length || Math.hypot(p[0] - pts[pts.length - 1][0], p[1] - pts[pts.length - 1][1]) > 0.3) pts.push(p);
    const path = new Polyline(pts.flat()), frameZ = b.maxZ + FRINGE, tmp = {};
    const train = new CommuterTrain({
      name: 'metra-rock-island', cars: rockIslandConsist(), routes: { 1: { path, stops: [] }, [-1]: { path, stops: [] } },
      rail: (x, z) => groundAt(x, z) + hRI(z) + BASE + 0.32,
      shown: (s) => s > -11 && (path.sample(s, tmp), tmp.z < frameZ - 2), // in the shed / off the model: hidden
      first: 1, wait: 8, vmax: 14, ends: [-6, path.length + 12], pause: [25, 60],
    });
    (ctx.dynamic ??= []).push(train.group);
    (ctx.animated ??= []).push(train);
    ctx.rockIsland = { path, train };
    diesel = Math.round(path.length);
  }
  return { tracks: tracks.length, merged, bumpers, portals: groups.length, ties, openings, diesel };
}
