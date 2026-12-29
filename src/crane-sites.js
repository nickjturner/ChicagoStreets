// crane-sites.js — construction sites at the city's building frontages.
//
// At every launch the city scans its streets for up to 50 valid frontages, and picks 8 of them. A valid
// frontage is a straight, drivable block with a building wall fronting the sidewalk: no junction beside
// it, no bridge or raised deck, no length of the L overhead, no narrow alley or service way, no
// street-parking bay, and no shop awning or blade sign out over the walk (shopfronts.js). From that pool it picks 8 sites spread across the city and clear of the session's
// road works, then stands at each one:
//
//   • the scaffold flush against the wall, its collision wholly inside the curb (so a wide vehicle
//     like the Tour Bus passes without snagging on it),
//   • the crane alongside it on the walk at the kerb, its telescopic boom out over the kerb lane,
//   • the concrete block (crane-block.js) hanging from the hook across the two kerb lanes at
//     drive-under clearance.
//
// The rig works the load: while the player is still off, the boom lies swung back along the walk and the
// block hangs low; as the player draws near the boom swings round over the lanes and the block comes up,
// and it all settles back once the player is well clear. So a site reads as working even when the cable
// holds and nothing drops.
//
// Only streets of three lanes or fewer take a site: the block covers two of them, and the rest of the
// street stays open to traffic.
//
// Two query flags help testing (they change nothing unless used):
//   ?cranes=N  sets how many sites stand at this launch (1 to MAX_POOL), and
//   ?snap=P    sets the chance a pass drops the block (0 to 1; 1 always drops, 0 never).
//
// Besides that chance roll on an approach, ramming the crane truck at 15 mph or more (a Major hit) trips
// the load: the cable snaps and the block drops.
//
// Nothing here is a marker: no icon, blip or event is added to the map or the minimap.
import * as THREE from 'three';
import { SLAB_H, distToL, inRing } from './mapData.js';
import { groundAt } from './terrain.js';
import { vehicleMaterial, getGradientMap } from './materials.js';
import { Polyline } from './path.js';
import { arcadeTrim } from './arcades.js';
import { scaffold, dearbornScaffoldSpot, coversSidewalkAct } from './easter-eggs.js';
import { BLOCK, SLING_TOP, blockHalfGeom, blockSlingGeom, blockRubbleGeom, blockDust } from './crane-block.js';
import { craneTruck, craneBoom, boomSway, BOOM } from './crane-drop.js';
import { IMPACT_MAJOR } from './modes/collisions.js';
import { GROCERS } from './groceries.js';
import { ontarioBlockInfo } from './mission-block.js';

export const MAX_POOL = 50; // up to 50 valid building frontages across the city
export const PER_LAUNCH = 8; // construction sites standing at any one launch
export const WEEK2_E11TH_CRANE = Object.freeze({ x: 130, z: 1827 }); // fixed Week 2 Day 3 set-piece on E 11th St (north kerb, westbound lanes)

// testing flags: ?cranes=N sites per launch, ?snap=P chance a pass drops the block
const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const CRANES_ARG = Number.parseInt(params.get('cranes') ?? '', 10);
const SNAP_ARG = Number.parseFloat(params.get('snap') ?? '');
const SITES_PER_LAUNCH = Number.isFinite(CRANES_ARG) ? Math.max(1, Math.min(MAX_POOL, CRANES_ARG)) : PER_LAUNCH;

const MIN_W = 8.0; // m of carriageway: a narrow alley is not a construction site
const MAX_LANES = 3; // the block covers two lanes, so the street keeps a lane open
const STRAIGHT = 1.2; // m a street may bend over its length and still count as straight
const SIDE_INSET = 12; // m kept from a junction's clear zone at each end of the block
const STEP = 32; // m between candidate spots along one street
const WALK_MIN = 3.1, WALK_MAX = 9.0; // m of sidewalk from the curb to the wall
const SCAFFOLD_MAX = 2.4, SCAFFOLD_GAP = 0.55; // m deep, and the margin kept inside the curb
const WIDTH_MIN = 8, WIDTH_MAX = 14; // m of scaffold along the wall
const POOL_CELL = 110; // m: one pool site per cell, so the pool spreads across the city
const POOL_SPACING = 55; // m between two pool sites
const WORKS_CLEAR = 80; // m from a road-works block (an active roadblock)
const PICK_MIN = 140; // m: the 8 sites are at least this far apart where the pool allows
const BLOCK_NEAR = 0.35; // m from the curb to the near end of the dropped block (the halves spread out from the hanging one)
const BLOCK_MIN = 4.8; // m: a shorter block no longer reads as two lanes, so that frontage is no site
const BOOM_PIVOT = { x: BOOM.x, y: BOOM.y }; // (craneBoom) the boom's foot on the truck's deck
const BOOM_MARGIN = 0.45; // m the boom stays above the top of the block at the top of its lift
const TRUCK_INSET = 2.5; // m from the curb to the crane truck's centre: the whole rig stands on the walk
const CLEARANCE = 5.2; // m from the road to the underside of the hanging block (the Tour Bus is 3 m)
const TRUCK_W = 2.55, TRUCK_L = 11.6; // m: the crane truck parked on the walk
const PROBE = {};
const tall = (it) => it?.tag === 'tall';

const rectRing = (x, z, rot, hx, hz) => {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]);
};

function distToSeg(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

function shuffle(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// --- the rules -----------------------------------------------------------------------------------
/** A street the city can shut a lane of: named, straight, drivable, off any bridge, deck or the L. */
function streetOk(ctx, e) {
  if (!e.ai || e.minor || !e.name || e.br || e.prof || e.closed || e.openBridge) return false;
  if ((e.lvl ?? 0) !== 0) return false; // not Lower Wacker or a tunnel
  if (e.w < MIN_W) return false; // narrow alleys and service ways are out
  const lanes = e.lanes ?? Math.round(e.w / 3.2); // (a missing lane count falls back to the width)
  if (lanes > MAX_LANES) return false; // the block covers two lanes: a wider street is no site
  if (!e.one) return false; // a two-way street's two nearest lanes are one each way: shutting both stops the street
  if (/service|alley|ramp|link|pedway|tunnel/i.test(`${e.name} ${e.cls ?? ''}`)) return false;
  if (ctx.decks?.byEdge?.get(e)) return false; // not up on a viaduct deck
  if (e.len < WIDTH_MAX + SIDE_INSET * 2 + 8) return false;
  // straight: no interior point strays far from the chord
  const [ax, az] = e.pts[0], [bx, bz] = e.pts[e.pts.length - 1];
  const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
  for (let i = 1; i < e.pts.length - 1; i++) {
    if (Math.abs((e.pts[i][0] - ax) * dz - (e.pts[i][1] - az) * dx) / L > STRAIGHT) return false;
  }
  return true;
}

/** The building wall out from (x, z) on the (ux, uz) side, if the sidewalk runs all the way to it. */
function wallProbe(ctx, x, z, ux, uz, curb) {
  for (let d = curb + 0.25; d <= curb + WALK_MAX; d += 0.2) {
    const px = x + ux * d, pz = z + uz * d;
    if (ctx.surface.heightAt(px, pz) < SLAB_H - 0.02) return null; // a lot, a park or the river: no frontage
    if (ctx.world.resolveCircle(px, pz, 0.25, PROBE, tall).hit) {
      const dd = Math.max(curb + 0.1, d - 0.2); // back off the probe's radius: the wall itself, 5 cm clear
      return { x: x + ux * dd, z: z + uz * dd, d: dd };
    }
  }
  return null;
}

/** Building walls in a coarse grid, for a wall's height and its run along the street. */
function wallIndex(map) {
  const CELL = 32, grid = new Map();
  const add = (s) => {
    const i0 = Math.floor(Math.min(s.ax, s.bx) / CELL), i1 = Math.floor(Math.max(s.ax, s.bx) / CELL);
    const j0 = Math.floor(Math.min(s.az, s.bz) / CELL), j1 = Math.floor(Math.max(s.az, s.bz) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = `${i}:${j}`, list = grid.get(k);
      if (list) list.push(s); else grid.set(k, [s]);
    }
  };
  for (const b of map.buildings ?? []) {
    const H = b.H ?? 0;
    if (H < 10 || b.m || b.sig) continue; // low sheds and the bake's modifiers are no frontage for a scaffold (nor a church: signature.js)
    const ring = b.o ?? [];
    for (let i = 0; i < ring.length; i++) {
      const wall = arcadeTrim(b, ...ring[i], ...ring[(i + 1) % ring.length]); // (no scaffold across an arcade)
      if (!wall) continue;
      const [ax, az, bx, bz] = wall;
      if (Math.hypot(bx - ax, bz - az) < 7) continue;
      add({ ax, az, bx, bz, H });
    }
  }
  return (x, z) => {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL);
    let best = null, bd = 1.5;
    for (let ii = i - 1; ii <= i + 1; ii++) for (let jj = j - 1; jj <= j + 1; jj++) {
      const list = grid.get(`${ii}:${jj}`);
      if (!list) continue;
      for (const s of list) {
        const d = distToSeg(x, z, s.ax, s.az, s.bx, s.bz);
        if (d < bd) { bd = d; best = s; }
      }
    }
    return best;
  };
}

/** Landmark outlines as bounding boxes, so a site never lands inside a modelled landmark. */
function landmarkBoxes(map) {
  const out = [];
  for (const l of map.landmarks ?? []) for (const ring of l.outlines ?? []) {
    if (!ring || ring.length < 3) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of ring) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    out.push({ ring, x0, x1, z0, z1 });
  }
  return out;
}

function nearLandmark(boxes, x, z, r) {
  for (const b of boxes) {
    if (x < b.x0 - r || x > b.x1 + r || z < b.z0 - r || z > b.z1 + r) continue;
    if (inRing(x, z, b.ring)) return true;
    for (let i = 0; i < b.ring.length; i++) {
      const [ax, az] = b.ring[i], [bx, bz] = b.ring[(i + 1) % b.ring.length];
      if (distToSeg(x, z, ax, az, bx, bz) < r) return true;
    }
  }
  return false;
}

/** The crane truck's body and outriggers clear of everything solid on the walk and at the kerb. */
function truckFits(ctx, tx, tz, dx, dz, ux, uz) {
  const hl = TRUCK_L / 2 - 0.15;
  for (let a = -hl; a <= hl; a += 1.3) for (const d of [-1.2, -0.6, 0, 0.6, 1.2]) {
    const px = tx + dx * a + ux * d, pz = tz + dz * a + uz * d;
    if (ctx.surface.heightAt(px, pz) < SLAB_H - 0.02) return false;
    if (ctx.world.hits(px, pz, 0.75)) return false;
  }
  // the outriggers reach past the body: a lamp post at the kerb must not be in their way
  for (const bz of [2.6, -4.0]) for (const d of [-1.95, -1.4, -0.9, 0.9, 1.4, 1.95]) {
    const px = tx + dx * bz + ux * d, pz = tz + dz * bz + uz * d;
    if (ctx.world.hits(px, pz, 0.55)) return false; // the pad's width, plus the wall
  }
  return true;
}

/** A lamp post under the block's two-lane swing, or with its arm over it, rules the frontage out. */
function blockedByPole(ctx, site) {
  const half = site.blockLen / 2;
  for (const p of ctx.poles?.list ?? []) {
    const rx = p.x - site.blockX, rz = p.z - site.blockZ;
    if (Math.abs(rx * site.dx + rz * site.dz) > BLOCK.D / 2 + 1.5) continue; // not the block's length of street
    const across = rx * site.ux + rz * site.uz; // toward the building
    if (across > -half - 0.5 && across < half + 3.6) return true; // under it, or its arm reaches over it
  }
  return false;
}

/** The Week 1 crash-site grocery (Ontario St): keep crane sites off its frontage and off its whole block. */
function blockedByMissionStore(site, missionEdge = null) {
  if (missionEdge && site.edge === missionEdge) return true; // no concrete-block crane on the story block
  const store = GROCERS.find((s) => s.name === 'Ontario St');
  if (!store) return false;
  const pad = 10; // m kept clear round the store front, crane truck and hanging block
  for (const front of store.fronts ?? []) {
    const [ax, az] = front.p, [bx, bz] = front.q;
    if (distToSeg(site.scafX, site.scafZ, ax, az, bx, bz) < site.width / 2 + pad) return true;
    if (distToSeg(site.truckX, site.truckZ, ax, az, bx, bz) < pad) return true;
    if (distToSeg(site.blockX, site.blockZ, ax, az, bx, bz) < pad) return true;
  }
  return false;
}

/** The scaffold's own patch: nothing solid already standing on the sidewalk in front of the wall. */
function scaffoldFits(ctx, site) {
  for (let a = -site.width / 2 + 0.4; a <= site.width / 2 - 0.39; a += 1.5) {
    for (const d of [0.5, site.depth / 2, site.depth + 0.2]) {
      const px = site.scafX + site.dx * a - site.ux * d, pz = site.scafZ + site.dz * a - site.uz * d;
      if (ctx.world.hits(px, pz, 0.16)) return false;
    }
  }
  return true;
}

// --- the pool ------------------------------------------------------------------------------------
/**
 * One candidate frontage at arc length s on edge e, on `side`, or null if the wall, walk or room for the
 * scaffold and truck is not there.
 */
function siteAt(map, ctx, e, pl, s, side, s0, s1, wallOf, missionEdge = null) {
  const m = {};
  pl.sample(s, m);
  const { dx, dz } = m;
  const ux = side * dz, uz = -side * dx; // out from the centreline to this kerb
  const curb = map.curbAt ? map.curbAt(e, side, m.x, m.z) : e.w / 2;
  if (curb > e.w / 2 + 0.05) return null; // a street-parking bay: leave it clear
  const wall = wallProbe(ctx, m.x, m.z, ux, uz, curb);
  if (!wall) return null;
  const walk = wall.d - curb;
  if (walk < WALK_MIN || walk > WALK_MAX) return null;
  if (distToL(map.elevated, wall.x, wall.z) < 14) return null; // not beside the L's columns
  const seg = wallOf(wall.x, wall.z);
  if (!seg) return null;
  const height = Math.min((seg.H ?? 12) - 1, 15);
  if (height < 8) return null;
  // the wall's run along the street, from the scaffold's centre
  const a = (seg.ax - wall.x) * dx + (seg.az - wall.z) * dz;
  const b = (seg.bx - wall.x) * dx + (seg.bz - wall.z) * dz;
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const width = Math.min(WIDTH_MAX, hi - lo - 0.9);
  if (width < WIDTH_MIN) return null;
  let off = 0;
  const minOff = lo + 0.45 + width / 2, maxOff = hi - 0.45 - width / 2;
  if (minOff > 0) off = minOff;
  else if (maxOff < 0) off = maxOff;
  // the wall must still be on the same line at the scaffold's centre
  const m2 = {};
  pl.sample(s + off, m2);
  const curb2 = map.curbAt ? map.curbAt(e, side, m2.x, m2.z) : e.w / 2;
  if (Math.abs(curb2 - curb) > 0.12) return null;
  const wall2 = wallProbe(ctx, m2.x, m2.z, ux, uz, curb2);
  if (!wall2 || Math.abs(wall2.d - wall.d) > 0.8) return null;
  const depth = Math.min(SCAFFOLD_MAX, walk - SCAFFOLD_GAP);
  if (depth < 1.9) return null;
  const scafX = m2.x + ux * wall2.d, scafZ = m2.z + uz * wall2.d;
  if (ctx.shopfronts?.overhangNear(scafX, scafZ, width / 2 + 1.5)) return null; // not up through a shop's awning or blade sign
  // the block fills two lanes of the one-way street, from a little off the curb to a hand's width
  // into the second lane; it grows with the break so the dropped halves still span the two lanes
  const laneW = Math.min(3.7, e.w / Math.max(1, e.lanes ?? Math.round(e.w / 3.2)));
  const blockLen = 2 * laneW - BLOCK_NEAR - 0.25 - BLOCK.GAP; // the halves spread BLOCK.GAP apart at impact
  if (blockLen < BLOCK_MIN) return null;
  const blockIn = BLOCK_NEAR + blockLen / 2 + BLOCK.GAP / 2; // m the block's centre hangs in from the curb
  // the crane on the walk at the kerb, inside the curb and clear of the wall; the longer block needs a longer reach
  const reach = TRUCK_INSET + blockIn;
  const truckLat = Math.min(curb2 + TRUCK_INSET, wall2.d - TRUCK_W / 2 - 0.3);
  if (truckLat < curb2 + TRUCK_W / 2 + 0.12) return null;
  // luff the boom steeper for the longer block: it must pass above the block's near end at the top of its lift
  const xNear = reach - (blockLen + BLOCK.GAP) / 2;
  const overhead = CLEARANCE + BLOCK.H + SAFE_LIFT + BOOM_MARGIN;
  const tipY = Math.max(12.3, BOOM_PIVOT.y + (overhead - BOOM_PIVOT.y) * (reach - BOOM_PIVOT.x) / Math.max(0.2, xNear - BOOM_PIVOT.x));
  for (const dir of [1, -1]) {
    const ts = s + off + dir * (width / 2 + TRUCK_L / 2 + 0.8);
    if (ts - TRUCK_L / 2 < s0 - 4 || ts + TRUCK_L / 2 > s1 + 4) continue;
    const tm = {};
    pl.sample(ts, tm);
    const tx = tm.x + ux * truckLat, tz = tm.z + uz * truckLat;
    if (!truckFits(ctx, tx, tz, dx, dz, ux, uz)) continue;
    const site = {
      edge: e, side, s: s + off, dx, dz, ux, uz,
      curb: curb2, walk, width, depth, height,
      scafX, scafZ, rot: Math.atan2(-ux, -uz), // local +z runs from the wall out to the curb
      truckX: tx, truckZ: tz, truckLat, reach, tipY,
      rigRot: Math.atan2(dx, dz) + (side > 0 ? Math.PI : 0),
      blockX: tm.x + ux * (truckLat - reach),
      blockZ: tm.z + uz * (truckLat - reach),
      blockLen,
    };
    if (!scaffoldFits(ctx, site)) continue;
    if (blockedByPole(ctx, site)) continue;
    if (blockedByMissionStore(site, missionEdge)) continue;
    return site;
  }
  return null;
}

/**
 * Up to MAX_POOL valid frontages, one per 110 m city cell, kept apart from each other. The order is a
 * fresh shuffle every launch.
 */
function spreadPool(cands, rng) {
  const order = shuffle(cands.slice(), rng), cells = new Set(), out = [];
  for (const c of order) {
    if (out.length >= MAX_POOL) break;
    const k = `${Math.floor(c.scafX / POOL_CELL)}:${Math.floor(c.scafZ / POOL_CELL)}`;
    if (cells.has(k)) continue;
    if (out.some((p) => Math.hypot(p.scafX - c.scafX, p.scafZ - c.scafZ) < POOL_SPACING)) continue;
    cells.add(k);
    out.push(c);
  }
  return out;
}

/** The launch's sites from the pool, as far from each other as the pool allows (farthest-point picks). */
function pickSites(pool, rng) {
  if (pool.length <= SITES_PER_LAUNCH) return pool.slice();
  let best = null, bestGap = -1;
  for (let tryNo = 0; tryNo < 16; tryNo++) {
    const chosen = [pool[Math.floor(rng() * pool.length)]];
    while (chosen.length < SITES_PER_LAUNCH) {
      let pick = null, far = -1;
      for (const c of pool) {
        if (chosen.includes(c)) continue;
        let near = Infinity;
        for (const q of chosen) near = Math.min(near, Math.hypot(q.scafX - c.scafX, q.scafZ - c.scafZ));
        if (near > far) { far = near; pick = c; }
      }
      if (!pick) break;
      chosen.push(pick);
    }
    let gap = Infinity;
    for (let i = 0; i < chosen.length; i++) {
      for (let j = i + 1; j < chosen.length; j++) {
        gap = Math.min(gap, Math.hypot(chosen[i].scafX - chosen[j].scafX, chosen[i].scafZ - chosen[j].scafZ));
      }
    }
    if (gap > bestGap) { bestGap = gap; best = chosen; }
    if (bestGap >= PICK_MIN) break;
  }
  return best ?? pool.slice(0, SITES_PER_LAUNCH);
}

/** Every valid crane frontage this launch (before the pool cap), with road works kept clear. */
function findCandidates(map, ctx) {
  const works = ctx.roadWorks?.sites ?? [];
  const shut = new Set(ctx.roadWorks?.edges ?? []);
  const missionEdge = ontarioBlockInfo(map)?.edge ?? null; // no crane on the Week 1 story block
  const wallOf = wallIndex(map);
  const landmarks = landmarkBoxes(map);
  const cands = [];
  for (const e of map.edges) {
    if (shut.has(e) || !streetOk(ctx, e)) continue;
    const A = map.nodes[e.a], N = map.nodes[e.b];
    const s0 = Math.max(12, A?.clear ?? 8) + SIDE_INSET;
    const s1 = e.len - Math.max(12, N?.clear ?? 8) - SIDE_INSET;
    if (s1 - s0 < WIDTH_MAX) continue;
    const pl = new Polyline(e.pts.flat());
    const m = {};
    for (let s = s0; s <= s1; s += STEP) {
      pl.sample(s, m);
      if (distToL(map.elevated, m.x, m.z) < 12) continue;
      if (nearLandmark(landmarks, m.x, m.z, 6)) continue;
      if (works.some((w) => Math.hypot(w.x - m.x, w.z - m.z) < WORKS_CLEAR)) continue;
      for (const side of [1, -1]) {
        const c = siteAt(map, ctx, e, pl, s, side, s0, s1, wallOf, missionEdge);
        if (!c) continue;
        if (works.some((w) => Math.hypot(w.x - c.scafX, w.z - c.scafZ) < WORKS_CLEAR)) continue;
        cands.push(c);
      }
    }
  }
  return cands;
}

/** The old fixed scaffold-and-rat spot on Dearborn, as a drop location (kept out of crane picks). */
function dearbornDropLocation(map, ctx) {
  const s = dearbornScaffoldSpot(ctx);
  if (!s) return null;
  return {
    edge: null, side: 0, s: 0, dx: s.dx, dz: s.dz, ux: s.ux, uz: s.uz,
    curb: 0, walk: s.depth, width: s.width, depth: s.depth, height: s.height,
    scafX: s.scafX, scafZ: s.scafZ, rot: s.rot, eggOnly: true, permanent: true,
  };
}

/** The crane drop locations for this launch, with the old Dearborn scaffold spot added in. */
export function planScaffoldLocations(map, ctx, rng = Math.random) {
  const pool = spreadPool(findCandidates(map, ctx), rng);
  const dear = dearbornDropLocation(map, ctx);
  if (dear && !pool.some((p) => Math.hypot(p.scafX - dear.scafX, p.scafZ - dear.scafZ) < POOL_SPACING)) pool.push(dear);
  return pool;
}

/**
 * Find the launch's construction sites. Runs after the road works are planned (so no site can clash with
 * one of their roadblocks) and after the props are built (so a lamp post or shelter already on the walk
 * rules a frontage out). The scaffold egg's own location is in the drop lists but never gets a crane.
 */
export function planCraneSites(map, ctx, rng = Math.random) {
  const cands = findCandidates(map, ctx);
  const pool = spreadPool(cands, rng);
  const dear = dearbornDropLocation(map, ctx);
  if (dear && !pool.some((p) => Math.hypot(p.scafX - dear.scafX, p.scafZ - dear.scafZ) < POOL_SPACING)) pool.push(dear);
  const egg = ctx.eggScaffold;
  const usable = pool.filter((p) => !p.eggOnly && !(egg && Math.hypot(p.scafX - egg.scafX, p.scafZ - egg.scafZ) < POOL_SPACING) && !coversSidewalkAct(ctx, p)); // (never over the State St preacher)
  const sites = pickSites(usable, rng);
  // Week 2 Day 3 needs a construction crane on E 11th St for the scripted concrete-block drop.
  const storySite = week2E11thSite(map, ctx);
  if (storySite) {
    const has = sites.some((s) => s.edge === storySite.edge && Math.hypot(s.blockX - storySite.blockX, s.blockZ - storySite.blockZ) < 10);
    if (!has) {
      const inPool = usable.find((s) => s.edge === storySite.edge && Math.hypot(s.blockX - storySite.blockX, s.blockZ - storySite.blockZ) < 10);
      const chosen = inPool ?? storySite;
      if (sites.length < SITES_PER_LAUNCH) sites.push(chosen);
      else sites[sites.length - 1] = chosen;
    }
  }
  return { pool, sites, candidates: cands.length };
}

/**
 * The fixed E 11th St crane for Week 2 Day 3: north kerb (westbound lanes) near x = 130, opposite the
 * buildings on the north side. E 11th St's sidewalk is narrower than the usual construction-site rule,
 * so this site is placed by hand on the existing crane rig and concrete-block prop.
 */
function week2E11thSite(map, ctx) {
  const wallOf = wallIndex(map);
  const side = -1; // north kerb = the westbound lane
  for (const e of map.edges) {
    if (e.name !== 'E 11th St' || !e.ai || e.minor || e.br || e.prof || e.closed || (e.lvl ?? 0) !== 0 || e.w < MIN_W) continue;
    if (ctx.decks?.byEdge?.get(e)) continue;
    const xs = e.pts.map((p) => p[0]);
    if (Math.min(...xs) > WEEK2_E11TH_CRANE.x || Math.max(...xs) < WEEK2_E11TH_CRANE.x) continue;
    const pl = new Polyline(e.pts.flat());
    const m = {};
    let bestS = 0, bestDx = Infinity;
    for (let s = 4; s <= e.len - 4; s += 1) {
      pl.sample(s, m);
      const d = Math.abs(m.x - WEEK2_E11TH_CRANE.x);
      if (d < bestDx) { bestDx = d; bestS = s; }
    }
    pl.sample(bestS, m);
    const len = Math.hypot(m.dx, m.dz) || 1, dx = m.dx / len, dz = m.dz / len;
    const ux = side * dz, uz = -side * dx;
    const curb = map.curbAt ? map.curbAt(e, side, m.x, m.z) : e.w / 2;
    const wall = wallProbe(ctx, m.x, m.z, ux, uz, curb);
    if (!wall) continue;
    const walk = wall.d - curb;
    if (walk < 2.6) continue;
    const seg = wallOf(wall.x, wall.z);
    if (!seg || (seg.H ?? 12) < 10) continue;
    if (distToL(map.elevated, wall.x, wall.z) < 12) continue;
    const width = 14, depth = Math.min(SCAFFOLD_MAX, walk - 0.4), height = Math.min((seg.H ?? 12) - 1, 15);
    const scafX = m.x + ux * wall.d, scafZ = m.z + uz * wall.d;
    const lanes = e.lanes ?? Math.round(e.w / 3.2);
    const laneW = Math.min(3.7, e.w / Math.max(1, lanes));
    const blockLen = 2 * laneW - BLOCK_NEAR - 0.25 - BLOCK.GAP;
    if (blockLen < BLOCK_MIN) continue;
    const blockIn = BLOCK_NEAR + blockLen / 2 + BLOCK.GAP / 2;
    const reach = TRUCK_INSET + blockIn;
    const truckLat = wall.d - TRUCK_W / 2 - 0.28; // on the walk, close to the wall
    if (truckLat < curb + TRUCK_W / 2 + 0.08) continue;
    const xNear = reach - (blockLen + BLOCK.GAP) / 2;
    const overhead = CLEARANCE + BLOCK.H + SAFE_LIFT + BOOM_MARGIN;
    const tipY = Math.max(12.3, BOOM_PIVOT.y + (overhead - BOOM_PIVOT.y) * (reach - BOOM_PIVOT.x) / Math.max(0.2, xNear - BOOM_PIVOT.x));
    const truckOff = width / 2 + TRUCK_L / 2 + 0.8;
    const tm = {};
    pl.sample(Math.max(2, bestS + truckOff), tm);
    const east = { x: tm.x + ux * truckLat, z: tm.z + uz * truckLat };
    pl.sample(Math.min(e.len - 2, bestS - truckOff), tm);
    const west = { x: tm.x + ux * truckLat, z: tm.z + uz * truckLat };
    const truck = truckOff <= bestS ? west : east; // the truck on the longer side of the scaffold
    return {
      edge: e, side, s: bestS, dx, dz, ux, uz,
      curb, walk, width, depth, height,
      scafX, scafZ, rot: Math.atan2(-ux, -uz),
      truckX: truck.x, truckZ: truck.z, truckLat, reach, tipY,
      rigRot: Math.atan2(dx, dz) + (side > 0 ? Math.PI : 0),
      // the block hangs under the boom head: aligned with the truck along the street, `reach` out over the road
      blockX: truck.x - ux * reach,
      blockZ: truck.z - uz * reach,
      blockLen,
    };
  }
  return null;
}

// --- the sites -----------------------------------------------------------------------------------
const BASE_DIST = 40; // m: the approach trigger at a crawl
const LEAD_TIME = 1.6; // s of travel added to it, so a fast approach triggers early enough to watch
const SNAP_CHANCE = Number.isFinite(SNAP_ARG) ? Math.max(0, Math.min(1, SNAP_ARG)) : 0.125; // 12.5% of approaches snap the cable; the rest lift the block clear
const SAFE_LIFT = 0.4; // m the block rises on a safe pass (under the boom)
const SNAP_LIFT = 0.4; // m it rises before the cable lets go
const SAFE_RESET = 120; // m: a safe site lowers again once the player is this far off
const DROPPED_RESET = 190; // m: a dropped site resets once the player is this far off
const BREAK = 0.45; // s the two halves take to slide apart after the hit
const GRAVITY = 9.8;
// the approach: the boom swings round over the lanes and the load comes up as the player draws near
const APPROACH_NEAR = 72; // m: inside this the boom is round over the lanes and the load is up
const APPROACH_FAR = 115; // m: outside this the boom is back along the walk and the load is down
const SWING_MAX = 0.26; // rad the boom lies off the site line while the player is still away
const LIFT_MAX = 1.6; // m the load rises as the player comes in
const SLEW_RATE = 1.6; // 1/s: how fast the approach comes in and goes back out
const SNAP_SETTLE = 6; // 1/s: a triggered site swings its load back over the lanes at once
const CRANE_HIT_SLACK = 0.6; // m: how near the truck the car may be a frame after ramming it

/** The player's car is touching (or a hair off) the crane truck's footprint. */
function touchingCrane(rt, player) {
  const s = rt.site;
  if (!player?.pos) return false;
  const c = Math.cos(s.rigRot), sn = Math.sin(s.rigRot);
  const fx = Math.sin(player.heading ?? 0), fz = Math.cos(player.heading ?? 0);
  const circles = player.circles?.length ? player.circles : [{ off: 0, r: 1.2 }];
  for (const q of circles) {
    const dx = player.pos.x + fx * q.off - s.truckX, dz = player.pos.z + fz * q.off - s.truckZ;
    const a = dx * c - dz * sn, b = dx * sn + dz * c; // in the truck's own frame
    if (Math.abs(a) <= TRUCK_W / 2 + q.r + CRANE_HIT_SLACK && Math.abs(b) <= TRUCK_L / 2 + q.r + CRANE_HIT_SLACK) return true;
  }
  return false;
}

/** Put the halves, sling and cable where the runtime says the block is. */
function placeBlock(rt) {
  const s = rt.site;
  const e = rt.breakE ?? 0;
  const slide = e * e * (3 - 2 * e) * (BLOCK.GAP / 2);
  const hanging = !rt.landed;
  // a hanging block rides with the boom's head; once it has landed it stays where it fell
  const ox = hanging ? rt.swayX : 0, oz = hanging ? rt.swayZ : 0;
  for (const h of rt.halves) {
    const hs = h.side * slide;
    h.mesh.position.set(s.blockX + hs * s.ux + ox, rt.bottom, s.blockZ + hs * s.uz + oz);
    h.mesh.rotation.set(h.side * 0.03 * e, rt.blockYaw + h.side * 0.06 * e, h.side * 0.025 * e);
  }
  rt.sling.visible = hanging;
  rt.cable.visible = hanging;
  if (hanging) {
    rt.sling.position.set(s.blockX + ox, rt.bottom + BLOCK.H, s.blockZ + oz);
    rt.sling.rotation.y = rt.blockYaw;
    rt.cable.position.set(s.blockX + ox, rt.jibY, s.blockZ + oz);
    rt.cable.scale.y = Math.max(0.2, rt.jibY - (rt.bottom + BLOCK.H + SLING_TOP));
    rt.light.position.set(s.blockX + ox, rt.jibY - 0.5, s.blockZ + oz);
  }
}

/** The block hits the road: fracture, dust, thud, and two solid roadblocks across the lanes. */
function impact(ctx, rt, host) {
  const s = rt.site;
  rt.landed = true;
  rt.breakT = 0;
  rt.breakE = 0;
  rt.cable.visible = false;
  rt.sling.visible = false;
  rt.light.visible = false;
  blockDust(host.effects, { x: s.blockX, y: rt.roadY, z: s.blockZ, ux: s.ux, uz: s.uz, len: s.blockLen, rng: Math.random });
  if (host.audio?.sfx?.eng?.ready) host.audio.sfx.thud(0.85);
  rt.rubble = new THREE.Mesh(blockRubbleGeom(Math.random), rt.mat);
  rt.rubble.name = 'crane-site-rubble';
  rt.rubble.castShadow = rt.rubble.receiveShadow = true;
  rt.rubble.position.set(s.blockX, rt.roadY, s.blockZ);
  rt.rubble.rotation.y = rt.blockYaw;
  rt.group.add(rt.rubble);
  const off = BLOCK.GAP / 2 + s.blockLen / 4;
  rt.colliders = [1, -1].map((side) => ctx.world.addPolygon(
    rectRing(s.blockX + side * off * s.ux, s.blockZ + side * off * s.uz, rt.blockYaw, s.blockLen / 4 + 0.06, BLOCK.D / 2 + 0.05),
    { roadblock: 'block' },
  ));
  if (host.traffic) {
    const q = host.traffic.obstacles ?? (host.traffic.obstacles = []);
    rt.obstacles = [1, -1].map((side) => ({
      x: s.blockX + side * off * s.ux, z: s.blockZ + side * off * s.uz,
      ux: s.dx, uz: s.dz, hw: s.blockLen / 4 + 0.35, hd: BLOCK.D / 2 + 0.15,
    }));
    q.push(...rt.obstacles);
  }
}

/** Clear a dropped site: take the halves and rubble away, hang a fresh block, go idle. */
function resetSite(ctx, rt, host) {
  for (const c of rt.colliders) if (c) ctx.world.remove(c);
  rt.colliders = [];
  for (const o of rt.obstacles) {
    const i = host.traffic?.obstacles?.indexOf(o) ?? -1;
    if (i >= 0) host.traffic.obstacles.splice(i, 1);
  }
  rt.obstacles = [];
  if (rt.rubble) {
    rt.group.remove(rt.rubble);
    rt.rubble.geometry.dispose();
    rt.rubble = null;
  }
  rt.state = 'IDLE';
  rt.hasRolledForApproach = false;
  rt.scriptedHold = false;
  rt.landed = false;
  rt.lift = 0;
  rt.approach = 0;
  rt.swing = SWING_MAX;
  rt.swayX = 0;
  rt.swayZ = 0;
  rt.bottom = rt.roadY + CLEARANCE;
  rt.breakE = 0;
  rt.breakT = 0;
  rt.light.visible = false;
  placeBlock(rt);
}

/**
 * Every frame: each site swings its boom round over the lanes and lifts the load as the player draws
 * near, puts the load back once the player is well clear, snaps the cable on a rare approach and lifts
 * it clear on the rest.
 */
export function updateCraneSites(ctx, group, dt, player, host = {}) {
  for (const rt of group.userData.runtime ?? []) {
    const s = rt.site;
    const dx = s.blockX - player.pos.x, dz = s.blockZ - player.pos.z;
    const dist = Math.hypot(dx, dz);
    const speed = Math.abs(player.speed ?? 0);
    // the approach: 0 with the player far off, 1 once they are in close
    const near = Math.max(0, Math.min(1, (APPROACH_FAR - dist) / (APPROACH_FAR - APPROACH_NEAR)));
    rt.approach += (near - rt.approach) * Math.min(1, dt * SLEW_RATE);
    // a triggered site brings its load back over the lanes quickly, so a fast approach still drops it true
    const rate = rt.state === 'IDLE' ? SLEW_RATE : SNAP_SETTLE;
    const swingTo = rt.state === 'IDLE' ? SWING_MAX * (1 - rt.approach) : 0;
    rt.swing += (swingTo - rt.swing) * Math.min(1, dt * rate);
    rt.boom.rotation.y = rt.swing;
    const sway = boomSway(s.reach, s.tipY, rt.swing);
    const cr = Math.cos(s.rigRot), sr = Math.sin(s.rigRot);
    rt.swayX = sway.dx * cr + sway.dz * sr;
    rt.swayZ = -sway.dx * sr + sway.dz * cr;
    // ramming the crane truck at 15 mph or more trips the load as well as the chance roll below
    if ((rt.state === 'IDLE' || rt.state === 'LIFTING_SAFE') && (player.impact ?? 0) >= IMPACT_MAJOR && touchingCrane(rt, player)) {
      rt.hasRolledForApproach = true;
      rt.state = 'SNAPPING';
      rt.snapT = 0;
      rt.snapTime = 0.25 + Math.random() * 0.15; // a short lift, then the cable lets go
    }
    if (rt.state === 'IDLE') {
      if (!rt.hasRolledForApproach && !rt.scriptedHold && speed > 1) {
        const triggerDist = BASE_DIST + speed * LEAD_TIME;
        const ahead = dx * Math.sin(player.heading) + dz * Math.cos(player.heading) > 0;
        if (dist < triggerDist && ahead) {
          rt.hasRolledForApproach = true; // one roll per approach, never every frame
          if (Math.random() < SNAP_CHANCE) {
            rt.state = 'SNAPPING';
            rt.snapT = 0;
            rt.snapTime = 0.4 + Math.random() * 0.2; // 0.4–0.6 s of lift before the cable lets go
          } else {
            rt.state = 'LIFTING_SAFE';
          }
        }
      }
    } else if (rt.state === 'LIFTING_SAFE') {
      const target = dist > SAFE_RESET ? 0 : SAFE_LIFT;
      rt.lift += (target - rt.lift) * Math.min(1, dt * 2.5);
      if (target === 0 && rt.lift < 0.02) {
        rt.state = 'IDLE';
        rt.hasRolledForApproach = false;
        rt.lift = 0;
        rt.bottom = rt.roadY + CLEARANCE;
      }
    } else if (rt.state === 'SNAPPING') {
      rt.snapT += dt;
      rt.lift = Math.min(SNAP_LIFT, rt.lift + (SNAP_LIFT / rt.snapTime) * dt);
      rt.light.visible = Math.floor(rt.snapT * 14) % 2 === 0; // the warning light flashes
      if (rt.snapT >= rt.snapTime) {
        rt.light.visible = false;
        rt.state = 'DROPPED';
        rt.falling = true;
        rt.fallT = 0;
        rt.releaseBottom = rt.bottom;
        rt.fallTime = Math.sqrt((2 * (rt.releaseBottom - rt.roadY)) / GRAVITY);
        host.audio?.sfx?.clatter?.(); // the cable's snap
      }
    } else if (rt.state === 'DROPPED') {
      if (rt.falling) {
        rt.fallT += dt;
        const k = Math.min(1, rt.fallT / rt.fallTime);
        rt.bottom = rt.roadY + (rt.releaseBottom - rt.roadY) * (1 - k * k);
        if (k >= 1) {
          rt.falling = false;
          impact(ctx, rt, host);
        }
      } else {
        rt.breakT += dt;
        rt.breakE = Math.min(1, rt.breakT / BREAK);
        if (dist > DROPPED_RESET) resetSite(ctx, rt, host);
      }
    }
    // the load rides up with the approach (and the little lift of a snap) while it still hangs
    if (!rt.landed && !rt.falling) rt.bottom = rt.roadY + CLEARANCE + LIFT_MAX * rt.approach + rt.lift;
    placeBlock(rt);
  }
}

/** Build the scaffolding, cranes and hanging blocks for this launch's sites. */
export function buildCraneSites(ctx, plan) {
  const group = new THREE.Group();
  group.name = 'crane-sites';
  group.userData = { pool: plan.pool.length, candidates: plan.candidates, sites: plan.sites.length };
  if (!plan.sites.length) return group;
  const mat = vehicleMaterial();
  const cableMat = new THREE.MeshToonMaterial({ color: '#2b2b30', gradientMap: getGradientMap() });
  const cableGeo = new THREE.BoxGeometry(0.09, 1, 0.09);
  cableGeo.translate(0, -0.5, 0); // hangs down from the boom head
  const lightGeo = new THREE.SphereGeometry(0.24, 8, 6);
  const lightMat = new THREE.MeshBasicMaterial({ color: '#ffb020' });
  const floor = (x, z) => groundAt(x, z) + Math.max(0, ctx.surface.heightAt(x, z));
  const runtime = [];
  let pieces = 0;

  for (const [i, site] of plan.sites.entries()) {
    // --- the scaffold against the wall ---
    const walkY = floor(site.scafX, site.scafZ);
    const scaf = new THREE.Mesh(scaffold(site.width, site.height, site.depth).build().geometry, mat);
    scaf.name = `crane-site-scaffold-${i}`;
    scaf.castShadow = scaf.receiveShadow = true;
    scaf.position.set(site.scafX - site.ux * 0.06, walkY, site.scafZ - site.uz * 0.06);
    scaf.rotation.y = site.rot;
    group.add(scaf);
    // collision stays wholly on the sidewalk: inner edge at the wall, outer edge inside the curb
    const scx = site.scafX - site.ux * (site.depth / 2), scz = site.scafZ - site.uz * (site.depth / 2);
    ctx.world.addPolygon(rectRing(scx, scz, site.rot, site.width / 2, site.depth / 2), { scaffold: true });
    pieces++;

    // --- the crane on the walk beside it, boom out over the kerb lane ---
    const truckY = floor(site.truckX, site.truckZ);
    const rig = new THREE.Mesh(craneTruck(), mat);
    rig.name = `crane-site-crane-${i}`;
    rig.castShadow = rig.receiveShadow = true;
    rig.position.set(site.truckX, truckY, site.truckZ);
    rig.rotation.y = site.rigRot;
    group.add(rig);
    // the boom rides on its own pivot at the slew ring, so it can swing round over the lanes
    const boomPivot = new THREE.Group();
    boomPivot.name = `crane-site-boom-${i}`;
    boomPivot.position.set(BOOM.x, BOOM.y, BOOM.z);
    const boom = new THREE.Mesh(craneBoom(site.reach, site.tipY), mat);
    boom.castShadow = boom.receiveShadow = true;
    boomPivot.add(boom);
    rig.add(boomPivot);
    ctx.world.addPolygon(rectRing(site.truckX, site.truckZ, site.rigRot, TRUCK_W / 2, TRUCK_L / 2), { crane: true });
    pieces += 2;

    // --- the concrete block hanging across the two kerb lanes at drive-under clearance ---
    // (turned a quarter turn from the street: its long axis runs across the carriageway)
    const roadY = floor(site.blockX, site.blockZ);
    const bottom = roadY + CLEARANCE;
    const blockYaw = site.rot + Math.PI / 2;
    const halves = [];
    for (const side of [1, -1]) {
      const half = new THREE.Mesh(blockHalfGeom(site.blockLen, side), mat);
      half.name = `crane-site-block-${i}-${side}`;
      half.castShadow = half.receiveShadow = true;
      half.position.set(site.blockX, bottom, site.blockZ);
      half.rotation.y = blockYaw;
      group.add(half);
      halves.push({ mesh: half, side });
      pieces++;
    }
    const sling = new THREE.Mesh(blockSlingGeom(site.blockLen), mat);
    sling.name = `crane-site-sling-${i}`;
    sling.castShadow = true;
    sling.position.set(site.blockX, bottom + BLOCK.H, site.blockZ);
    sling.rotation.y = blockYaw;
    group.add(sling);
    const jibY = truckY + site.tipY; // the boom head (craneBoom)
    const cable = new THREE.Mesh(cableGeo, cableMat);
    cable.name = `crane-site-cable-${i}`;
    cable.position.set(site.blockX, jibY, site.blockZ);
    cable.scale.y = Math.max(0.2, jibY - (bottom + BLOCK.H + SLING_TOP));
    group.add(cable);
    const light = new THREE.Mesh(lightGeo, lightMat);
    light.name = `crane-site-light-${i}`;
    light.position.set(site.blockX, jibY - 0.5, site.blockZ);
    light.visible = false;
    group.add(light);
    pieces += 3;

    runtime.push({
      site, group, mat, halves, sling, cable, light, jibY, truckY, roadY, blockYaw, boom: boomPivot,
      state: 'IDLE', hasRolledForApproach: false, lift: 0, bottom, landed: false,
      approach: 0, swing: SWING_MAX, swayX: 0, swayZ: 0,
      falling: false, breakE: 0, breakT: 0, snapT: 0, snapTime: 0,
      fallT: 0, fallTime: 0, releaseBottom: 0, colliders: [], obstacles: [], rubble: null,
    });

    // keep the parking and any later furniture off the walk the rig stands on
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const ring of [rectRing(scx, scz, site.rot, site.width / 2 + 0.5, site.depth / 2 + 0.5),
      rectRing(site.truckX, site.truckZ, site.rigRot, TRUCK_W / 2 + 0.5, TRUCK_L / 2 + 0.5)]) {
      for (const [x, z] of ring) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      }
    }
    ctx.keepClear.push({ x0, x1, z0, z1 });
  }
  group.userData.runtime = runtime;
  group.userData.pieces = pieces;
  return group;
}
