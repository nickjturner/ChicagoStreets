// race.js — Street Race: the player's orange import tuner lines up with three rival tuners at a landmark
// intersection, a 3-2-1-GO countdown holds the throttle, then the pack runs out to a turnaround landmark
// and back to the checkered finish at the Start/Finish landmark. Every live race selects ONLY a pre-baked,
// pre-approved Out-and-Back route from the Approved Routes List (src/data/approved-race-routes.json);
// unbaked or unapproved landmark pairs are ignored. Passing B tops up the NOS bottle — no banner for it:
// the ring turns green and the bottle fills.
//   • Rival racers are true autonomous racing AI (ai-pilot.js): each follows the pre-approved baked
//     Out-and-Back spline (outbound leg, turnaround loop, return leg) with smooth lookahead steering and
//     real vehicle acceleration/braking. They run at the baked target-speed profile scaled smoothly
//     0.90×–1.00× by difficulty tier (with 0.88×–1.06× acceleration and small per-car offsets), plus subtle
//     bounded rubber-banding that is zero within 65 m, capped on Easy, and fades out in the final 180 m.
//     No player input mirroring and no artificial cornering speed throttle. A dynamic lateral lane-offset avoidance layer shifts them
//     smoothly across lanes at speed to pass slower cars, civilian traffic, player wrecks/spins and active
//     city events without slamming on the brakes or copying player crashes.
//   • The one-way catch-up assist (tow-rope.js) applies ONLY to pursuing police cars (race-police.js): they
//     gain speed and forward/grip assist to close on you, while your car gets zero drag or pull. Rivals use
//     only their own gentle, bounded distance-based pace modifier (rivalPaceFor / rubberBandMul).
//   • Each colour is a fixed personality (read at a glance): the blue Technician drives the clean, optimal
//     line with smooth turns; the red Bruiser leans on you side by side; the green Wildcard is the quickest
//     and most aggressive through traffic.
//   • The police (race-police.js) heat up with your Chicago Rank, not with the session. Below #15 in Chicago
//     nobody is stationed for you at all. At #15–#6 separate cruisers wait at two spots along the course (where
//     is for you to find out): drive by them and both come after you at once, targeting your car directly
//     with short velocity lead (never the race checkpoints or spline) and pursuing aggressively. At #5–#1 they
//     stand in pairs at two spots, all four may chase at once, and 1–2 roadblocks wait
//     150–220 m up the line from the
//     last checkpoint and the finish, with a gap left on one side and blue sawhorses across the face. Two
//     police hits bust you: the first only steps the tail out (sparks and a hard jolt), the second spins you out
//     and the race and the streak end. Boxed in and held under 15 mph for 2.5 s at #5–#1, and that's a bust too.
//   • Hold a drift and you come out of it accelerating extra hard; tuck in behind another car and the
//     slipstream gives you stronger acceleration and a little more top speed. Nothing on screen — you feel it.
//   • One NOS shot per race (N, or the touch NOS button): a blue flame out of the exhausts and a
//     hard shove for nearly four seconds. Passing the checkpoint tops the bottle up for another shot.
//   • The Chicago Street Racer Ranking: only your last 6 finishes count. Each one scores by position
//     (1st +20, 2nd +4, 3rd −6, 4th −14, DNF / busted −18), the window is added up, clamped to 0–100 pts and
//     mapped straight onto a rank from #25 in Chicago (0 pts) up to #1 in Chicago (100). Five wins on the trot
//     from a clean career is 100 pts — #1. The #1 crown rule: while your win streak is 0, your rank is capped
//     at #2, so any non-win, bust or DNF immediately costs you #1. The rank, not the session, sets how quick
//     and how sharp the rivals are and how hard the police come, so a bad patch drops you back down the ladder.
//     Behind it the streak: every 1st place adds one, anything else ends it, and the all-time best is kept
//     with the window. Nothing here is lost to a reload; the tuner card in the Mode Select shows the rank and
//     the best streak.
import * as THREE from 'three';
import { BOUNDARY_CLEAR } from '../traffic.js';
import { setUnderglowNight } from '../car.js';
import { lampLevels } from '../materials.js';
import { groundAt } from '../terrain.js';
import { Polyline, offsetPolyline } from '../path.js';
import { resolveLandmarkSpot } from '../landmark-anchor.js';
import { RacePolice, policeFor } from './race-police.js';
import { Pilot } from '../ai-pilot.js';
import { TowRope } from '../tow-rope.js';
import { RacePaddock, PADDOCK } from './race-paddock.js';
import { approvedRoutes, routeSetForRank, ROUTE_SETS } from '../data/approved-race-routes.js';
import { save } from '../save.js';
import { RANK, pointsFor, windowPoints, rankFor, rankForCareer, legacyCareer, savedCareer, resetCareerSave } from './race-rank.js';

export { RANK, pointsFor, windowPoints, rankFor, rankForCareer }; // (ranking helpers live in race-rank.js)

// curated race landmarks (the Start/Finish and Turnaround candidates, filtered to the playable map bounds in resolveSpots)
const LANDMARKS = [
  ['Daley Plaza', 'picasso'], ['Millennium Park', 'bean'], ['Willis Tower', 'willis'], ['the Art Institute', 'artinst'],
  ['the Chicago Theatre', 'theatre'], ['Buckingham Fountain', 'buckingham'], ['the Merchandise Mart', 'mart'],
  ['the Board of Trade', 'cbot'], ['Harold Washington Library', 'library'], ['the Civic Opera House', 'opera'],
  ['the Wrigley Building', 'wrigley'], ['the Tribune Tower', 'tribune'], ['the Water Tower', 'watertower'],
  ['the Field Museum', 'field'],
];
// --- rival personalities: a colour is a driving style, so you learn to read the paint ----------------------
// Each personality is a driver's tuning (read by ai-pilot.js): `contact` how close it will run and touch
// (0–1), `steer` a steering-smoothness scale. All three follow the same pre-approved baked spline.
const PERSONAS = {
  technician: { label: 'Technician', contact: 0, steer: 1.0 }, // clean, optimal line, smooth turns
  bruiser: { label: 'Bruiser', contact: 0.7, steer: 1.04 }, // leans on you side by side
  wildcard: { label: 'Wildcard', contact: 0.25, steer: 1.08 }, // quickest and most aggressive through traffic
};
const RIVALS = [
  { variant: 0, color: '#3f6fe0', accel: 28, turnV: 28.5, persona: 'technician', name: 'BLUE' }, // blue boxy coupe: clean and quick
  { variant: 1, color: '#e5283a', accel: 28, turnV: 29, persona: 'bruiser', name: 'RED' }, // red fastback: leans on you
  { variant: 2, color: '#34cf6a', accel: 28, turnV: 30, persona: 'wildcard', name: 'GREEN' }, // green winged coupe: quickest
];
const RIVAL_TOP = 44; // m/s tuner-class top speed (car.js TUNER.maxSpeed); tier pace scales it 0.90×–1.00×
// --- difficulty pace and rubber-banding tuning ----------------------------------------------------------
// Race tiers scale rival top speed smoothly from 0.90× to 1.00× the player's tuner top speed, and accel
// proportionally from 0.88× to 1.06×. Small per-car offsets spread the three-car pack naturally.
export const AI_PACE = {
  speedMin: 0.90, speedMax: 1.00,
  accelMin: 0.88, accelMax: 1.06,
  variance: [-0.02, 0, 0.02], // per-rival speed/accel offset by grid slot
  rubberBand: {
    deadzone: 65, // m: no assist inside this progress gap
    fullGap: 250, // m: gap where catch-up/ease-off reach full strength
    catchUp: 0.06, // max +6% for a trailing rival
    easeOff: 0.05, // max −5% for a runaway leader
    finalCutoff: 180, // m: rubber-banding fades to zero inside the final 180 m
    easyCap: 0.96, // lowest-tier AI never exceeds this share of player top speed
  },
};
const smoothstep = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };

/** Base and variance pace for a rival: tier speed/accel scale 0.90–1.00 / 0.88–1.06 plus slot offset. */
export function rivalPaceFor(heat, slot = 0) {
  const h = clamp(Number(heat) || 0, 0, 1);
  const v = AI_PACE.variance[slot] ?? 0;
  return {
    heat: h,
    pace: clamp(AI_PACE.speedMin + (AI_PACE.speedMax - AI_PACE.speedMin) * h + v, AI_PACE.speedMin, AI_PACE.speedMax),
    accel: clamp(AI_PACE.accelMin + (AI_PACE.accelMax - AI_PACE.accelMin) * h + v, AI_PACE.accelMin, AI_PACE.accelMax),
  };
}

/**
 * Distance-based rubber-banding multiplier on a rival's pace. `gap` is playerProgress − aiProgress
 * (positive = rival trailing). Fades to 1 inside the final 180 m and inside the 65 m deadzone.
 */
export function rubberBandMul(gap, remainingToFinish, basePace, cfg = AI_PACE.rubberBand) {
  const fade = clamp(remainingToFinish / cfg.finalCutoff, 0, 1);
  const d = Math.abs(gap);
  if (fade <= 0 || d <= cfg.deadzone) return 1;
  const strength = smoothstep((d - cfg.deadzone) / (cfg.fullGap - cfg.deadzone)) * fade;
  let mul = gap > 0 ? 1 + cfg.catchUp * strength : 1 - cfg.easeOff * strength; // trailing: +6%, leading: −5%
  if (basePace < cfg.easyCap) mul = Math.min(mul, cfg.easyCap / basePace); // Easy AI cap ~0.96×
  return mul;
}
// the districts over the river: a checkpoint or finish up here puts the north side on the course
const NORTH = new Set(['RIVER NORTH', 'STREETERVILLE', 'NEAR NORTH SIDE', 'GOLD COAST']);
// Approved Routes List tuning: live races select only pre-baked, approved Out-and-Back routes (>= 600 m).
export const RACE_ROUTE = {
  minDistanceMeters: 600, // m: minimum baked Out-and-Back course distance for an approved route
};
// Turnaround checkpoint/loop tuning: a wide clear zone so high-speed handbrake hairpins and sweeping
// plaza turns never wedge a racer; ordinary traffic is moved off it while the race runs.
export const TURN = {
  zoneR: 28, // m: radius of the blue turnaround loop / checkpoint gate
  ringWidth: 4.2, // m: width of the glowing loop band
  clearR: 44, // m: ordinary traffic cleared round the turnaround node while racing
};
// elevated 3D checkpoint rings (turnaround + checkered finish): Taxi drop-off halo styling, lifted clean of the road
const RING_STYLE = { lift: 0.7, tube: 0.24, beam: 10 }; // torus centre height above the group base, tube radius, halo beam height (m)
const RING_BASE = 0.05; // group base above the terrain (m); the ring bottom stays >= 0.51 m clear of the asphalt
const FINISH_SCALE = 1.33; // the finish checkered wall's diameter is about a third bigger than the finish box
/** A Taxi-style open light wall standing on the ring: double-sided, additive flat colour or a mapped pattern. */
function haloBeam(r, color, opacity = 0.14, map = null, height = RING_STYLE.beam) {
  const mat = map
    ? new THREE.MeshBasicMaterial({ map, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false })
    : new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
  return new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.97, r, height, 48, 1, true).translate(0, height / 2, 0),
    mat,
  );
}
/** Crisp black-and-white checkered racing texture: `cols` across, `rows` down, each cell `cell` px. */
function checkerTexture(cols = 128, rows = 4, cell = 8) {
  const c = document.createElement('canvas');
  c.width = cols * cell; c.height = rows * cell;
  const g = c.getContext('2d');
  const cw = c.width / cols, ch = c.height / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    g.fillStyle = (i + j) % 2 ? '#f4f4f0' : '#15151c';
    g.fillRect(i * cw, j * ch, cw, ch);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const NOS_TOPUP = 2.2; // s added to a NOS shot still burning at a checkpoint
export const RACE_TUNING = { route: RACE_ROUTE, turn: TURN, paddock: PADDOCK };
// --- the Chicago Street Racer Ranking (tuning + helpers in race-rank.js, shared with the mode cards) ---------
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * The three rivals' individual Chicago ranks around the player's rank: slot 0 is one rank below the
 * player (#r+1), slot 1 is #r, slot 2 is one rank above (#r−1). Around the Top 10 boundary this makes a
 * single race include mixed rank tiers so each rival follows its own baked route set.
 */
export function rivalRanksFor(playerRank) {
  const r = clamp(Math.round(Number(playerRank) || RANK.worst), RANK.best, RANK.worst);
  return RIVALS.map((_, i) => clamp(r + 1 - i, RANK.best, RANK.worst));
}

/** How hard a race is at a given heat (0 = the bottom of the ranking, RANK.heat = #1 in Chicago). */
const level = (n) => {
  const heat = clamp(n / RANK.heat, 0, 1); // 0 at #25 in Chicago … 1 at #1
  return { heat, pace: AI_PACE.speedMin + (AI_PACE.speedMax - AI_PACE.speedMin) * heat }; // 0.90×–1.00×
};
const RANK_T = 0.25; // s between looks at the field (positions on the HUD)
const ALERT_T = 3.5; // s the police alert holds the grid before the course map and the countdown
const KEEP_CLEAR = 180; // m kept clear around a gate: about two Loop blocks, so no drop on the run in
const NOS_T = 3.9; // s of NOS
const POST_OUT = 1.6; // m the corner posts (and the checks) reach past the junction, out on the sidewalk corners
const LANE_OFF = { 'racer-0': -4, 'racer-1': 0, 'racer-2': 4 }; // up an off-road finish walk side by side
const ORD = (n) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;
const _p = {};

/** The NOS flame: twin blue cones out of the exhausts (unlit, additive), pointing back (−z) from z = 0. */
function makeFlame() {
  const g = new THREE.Group();
  g.name = 'nos-flame';
  const outer = new THREE.MeshBasicMaterial({ color: '#3d8bff', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  const inner = new THREE.MeshBasicMaterial({ color: '#e6f4ff', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const sx of [-0.42, 0.42]) {
    const pipe = new THREE.Group();
    pipe.position.x = sx;
    pipe.add(new THREE.Mesh(new THREE.ConeGeometry(0.26, 1.7, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.85), outer));
    pipe.add(new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.95, 8).rotateX(-Math.PI / 2).translate(0, 0, -0.47), inner));
    g.add(pipe);
  }
  g.visible = false;
  return g;
}

export class StreetRace {
  constructor({ traffic, hud, map, scene, player, camera, rig, input, city, pilot }) {
    Object.assign(this, { traffic, hud, map, scene, player, camera, rig, input, city });
    this.hud.onNos = (down) => { this.input.touch.nos = down; if (down) this.input.touch.nosTap = true; }; // (latched: a tap between frames still counts)
    this.active = false;
    this.siren = false;
    this.state = 'idle';
    this.rivals = [];
    this.pilot = pilot ?? new Pilot({ traffic, city, map }); // (the rivals' and the squad cars' driver: off the lanes)
    this.tow = new TowRope(); // (police-only pursuit leash: rivals never use it)
    this.tuning = RACE_TUNING; // exposed live tuning: route pairing, turnaround zone, paddock tiers
    this.paddock = new RacePaddock({ scene, map, city, traffic });
    this.police = new RacePolice({ traffic, player, hud, rig, input, distancesTo: (id) => this.distancesTo(id), pilot: this.pilot, tow: this.tow });
    const prior = traffic.onPlayerHit; // (Police Pursuit's takedowns)
    traffic.onPlayerHit = (car, speed, closing, px, pz) => (car.cop ? this.police.hit(car, closing ?? 0) : prior?.(car, speed, closing, px, pz) ?? false);
    this.checks = [];
    this.gate = null;
    this.recentRaceIds = []; // route ids played in this session (max 5, oldest evicted)
    this.spots = this.resolveSpots();
    this.links = new Map(); // node → the streets out of it, both ways (for the route line on the map)
    for (const d of traffic.directedAll) {
      const from = d.dir > 0 ? d.edge.a : d.edge.b;
      if (!this.links.has(from)) this.links.set(from, []);
      this.links.get(from).push(d);
    }
  }

  // --- race landmarks ----------------------------------------------------------------------------------
  /**
   * The race's landmark spots: only landmarks whose anchor and nearest junction are strictly inside the
   * playable map bounds (so any out-of-bounds landmark such as Wrigley Field is excluded), and whose
   * junction stays a block clear of the boundary freight track.
   */
  resolveSpots() {
    const { map } = this;
    const wall = map.freight?.wallDist;
    const spots = [];
    for (const [label, kind] of LANDMARKS) {
      const spot = resolveLandmarkSpot(map, kind, { wallDist: wall, minWall: BOUNDARY_CLEAR });
      if (spot) spots.push({ label, kind, node: spot.node, landmark: true, anchor: spot.anchor });
    }
    return spots;
  }

  /** A junction over the river? (the course's northern leg) */
  isNorth(node) {
    return NORTH.has(this.map.regionAt(node.x, node.z));
  }

  /** The two streets meeting at a junction, widest first — a checkpoint's name. */
  nodeLabel(node) {
    const adj = (this.map.adjacency[node.id] ?? []).filter((a) => !a.edge.minor && a.edge.name).sort((a, b) => b.edge.w - a.edge.w);
    const names = [...new Set(adj.map((a) => a.edge.name))];
    return names.length >= 2 ? `${names[0]} & ${names[1]}` : names[0] ?? 'checkpoint';
  }

  /** Shortest road distance from every node to `goal` (either way down a one-way): the shared pilot's search. */
  distancesTo(goal) {
    return this.pilot.distancesTo(goal);
  }

  /** Distances to a node, cached for this race's course search (cleared at every setup). */
  goalDist(node) {
    const cache = this._dist ?? (this._dist = new Map());
    let d = cache.get(node.id);
    if (!d) { d = this.distancesTo(node.id); cache.set(node.id, d); }
    return d;
  }

  /** The road from `fromNode` to `toNode` as a point list, with the junction each step reaches and the street it takes. */
  routeLine(fromNode, toNode, dist) {
    const pts = [[fromNode.x, fromNode.z]], nodes = [fromNode], cum = [0], steps = [];
    let n = fromNode, L = 0;
    const seen = new Set([fromNode.id]);
    while (n.id !== toNode.id && pts.length < 4000) {
      let best = null, bc = Infinity;
      for (const d of this.links.get(n.id) ?? []) {
        if (d.edge.closed) continue;
        const c = d.edge.len + (dist[d.to] ?? Infinity);
        if (c < bc) { bc = c; best = d; }
      }
      if (!best || seen.has(best.to)) break;
      seen.add(best.to);
      steps.push({ d: best, s0: L });
      const e = best.edge, p = best.dir > 0 ? e.pts : e.pts.slice().reverse();
      for (const q of p) { const last = pts[pts.length - 1]; if (Math.hypot(q[0] - last[0], q[1] - last[1]) > 1) pts.push(q); }
      L += e.len;
      n = this.map.nodes[best.to];
      nodes.push(n); cum.push(L);
    }
    const end = pts[pts.length - 1];
    if (Math.hypot(end[0] - toNode.x, end[1] - toNode.z) > 1) pts.push([toNode.x, toNode.z]);
    return { pts, nodes, cum, steps, len: L };
  }

  // --- the course ---------------------------------------------------------------------------------------
  /**
   * The next Out-and-Back Landmark Race, selected STRICTLY from the Approved Routes List: only entries
   * with approved === true, valid baked waypoint legs and distance >= 600 m are considered. Unbaked or
   * unapproved landmark pairs are ignored. Without `force`, one approved route is picked uniformly at random
   * from the routes not in the last five played this session (recentRaceIds). `force` picks an approved route
   * by landmark labels (or routeId) for testing without changing the history; an unapproved pair returns null.
   */
  pickCourse(force = null) {
    const lm = this.spots;
    if (!lm.length) return null;
    const byKind = new Map(lm.map((s) => [s.kind, s]));
    const routes = approvedRoutes().filter((r) => byKind.has(r.startLandmarkId) && byKind.has(r.turnaroundLandmarkId));
    if (!routes.length) return null;
    const make = (route) => {
      const a = byKind.get(route.startLandmarkId), b = byKind.get(route.turnaroundLandmarkId);
      if (!a || !b || a === b) return null;
      const legOut = this.goalDist(b.node)[a.node.id];
      const legRet = this.goalDist(a.node)[b.node.id];
      if (legOut == null || legRet == null) return null;
      return this.makeCourse(a, b, [legOut, legRet], route, routeSetForRank(this.rank()));
    };
    if (force?.routeId) {
      const route = routes.find((r) => r.id === force.routeId);
      return route ? make(route) : null;
    }
    if (force?.start && (force?.turn || force?.finish)) {
      const a = lm.find((s) => s.label === force.start), b = lm.find((s) => s.label === (force.turn ?? force.finish));
      if (!a || !b || a === b) return null;
      const route = routes.find((r) => r.startLandmarkId === a.kind && r.turnaroundLandmarkId === b.kind);
      return route ? make(route) : null; // strictly approved routes only
    }
    const open = (s) => !this.city?.eggs?.spawnBlocked?.(s.node.x, s.node.z); // not the parade's block
    const openRoutes = routes.filter((route) => open(byKind.get(route.startLandmarkId)) && open(byKind.get(route.turnaroundLandmarkId)));
    const pickedUp = new Set(this.recentRaceIds);
    const freshOpen = openRoutes.filter((r) => !pickedUp.has(r.id));
    const freshAll = routes.filter((r) => !pickedUp.has(r.id));
    const shuffle = (list) => {
      const a = list.slice();
      for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
      return a;
    };
    // Prefer open, unplayed routes; if a blocked block or a small pool leaves none, widen without
    // ever picking one of the last five while another approved route is available.
    const pools = [freshOpen, freshAll, openRoutes, routes];
    let selected = null;
    for (const pool of pools) {
      if (!pool.length) continue;
      for (const route of shuffle(pool)) {
        const course = make(route);
        if (course) { selected = { route, course }; break; }
      }
      if (selected) break;
    }
    if (!selected) return null;
    this.recentRaceIds.push(selected.route.id);
    while (this.recentRaceIds.length > 5) this.recentRaceIds.shift();
    return selected.course;
  }

  /** Straight-corridor runs on a set of baked waypoints: consecutive segments within 12° over >= 150 m. */
  buildStraights(wps) {
    const cosT = Math.cos((12 * Math.PI) / 180), minLen = 150;
    const out = [];
    let s = 0, run = null;
    const flush = (end) => {
      if (run && end - run.s0 >= minLen) out.push({ s0: run.s0, s1: end, ux: run.ux, uz: run.uz });
      run = null;
    };
    for (let i = 1; i < wps.length; i++) {
      const dx = wps[i].x - wps[i - 1].x, dz = wps[i].z - wps[i - 1].z, len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      const ux = dx / len, uz = dz / len;
      if (run && ux * run.ux + uz * run.uz > cosT) { /* continue the same straight */ }
      else { flush(s); run = { s0: s, ux, uz }; }
      s += len;
    }
    flush(s);
    return out;
  }

  /** Width of the nearest road edge aligned with (ux, uz) at (x, z), or null when none is close. */
  roadWidthAt(x, z, ux, uz) {
    const edges = this.map.edges ?? [];
    let best = null, bd = Infinity;
    for (const e of edges) {
      if (!e.ai || e.closed || e.len < 8 || !Number.isFinite(e.w)) continue;
      let near = false;
      for (const [px, pz] of e.pts) if (Math.abs(px - x) < 26 && Math.abs(pz - z) < 26) { near = true; break; }
      if (!near) continue;
      for (let i = 1; i < e.pts.length; i++) {
        const [ax, az] = e.pts[i - 1], [bx, bz] = e.pts[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
        const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
        if (d > 22) continue;
        const l = Math.sqrt(l2) || 1, align = Math.abs((dx / l) * ux + (dz / l) * uz);
        if (align < 0.65) continue;
        const score = d + (1 - align) * 8;
        if (score < bd) { bd = score; best = e; }
      }
    }
    return best ? best.w : null;
  }

  /** Street width along a straight corridor, sampled against the nearest aligned road edge. */
  straightWidth(seg, line) {
    const p = {};
    let minW = Infinity;
    for (const f of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      line.sample(seg.s0 + (seg.s1 - seg.s0) * f, p);
      const w = this.roadWidthAt(p.x, p.z, seg.ux, seg.uz);
      if (w != null) minW = Math.min(minW, w);
    }
    return Number.isFinite(minW) ? minW : 11.2;
  }

  /** Local street half-width profile along the whole route (used to keep every lane shift inside the road). */
  buildWidths(wps) {
    const out = [];
    let s = 0;
    for (let i = 1; i < wps.length; i++) {
      const a = wps[i - 1], b = wps[i], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      const w = this.roadWidthAt((a.x + b.x) / 2, (a.z + b.z) / 2, dx / len, dz / len);
      out.push({ s: s + len / 2, half: w == null ? null : w / 2 });
      s += len;
    }
    return out;
  }

  /** Full-length lane path for grid placement (not clipped at the far junction, so short opening edges fit). */
  gridLanePath(edge, dir, lane) {
    const pts = dir > 0 ? edge.pts : edge.pts.slice().reverse();
    const off = this.traffic.lanesFor(edge)[lane] ?? 0;
    return new Polyline(offsetPolyline(pts, off).flat());
  }

  /**
   * The starting grid on the opening street of the baked route. It follows the actual opening baked step
   * and spline tangent (never the crow-flies bearing to the finish), continuing along the same street if
   * the first split link is too short for the grid. Also returns the opening launch corridor for the paddock.
   */
  launchGrid(course, routeSetName = null) {
    const T = this.traffic, map = this.map, { start } = course;
    const set = routeSetName ?? course.primaryRouteSet ?? 'legalGpsRoute';
    const racerRoute = course.racerRoutes?.[set] ?? course.racerRoute;
    if (!racerRoute?.line) return null;
    const L = racerRoute.line;
    // Use a short initial baseline (first 8 m) so the grid heading locks to the opening road segment itself
    // and cannot be skewed toward a corner later down the route.
    const p0 = L.sample(0, {}), p1 = L.sample(Math.min(8, L.length), {});
    const tX = p1.x - p0.x, tZ = p1.z - p0.z, tL = Math.hypot(tX, tZ) || 1;
    const tx = tX / tL, tz = tZ / tL;
    const edgeAlign = (edge, dir) => {
      const pts = dir > 0 ? edge.pts : edge.pts.slice().reverse();
      if (pts.length < 2) return false;
      const dx = pts[1][0] - pts[0][0], dz = pts[1][1] - pts[0][1], l = Math.hypot(dx, dz) || 1;
      return (dx / l) * tx + (dz / l) * tz >= Math.cos((30 * Math.PI) / 180);
    };
    const fits = (edge, dir) => {
      const from = map.nodes[dir > 0 ? edge.a : edge.b];
      const pad = (from?.clear ?? 8) + 6, n = T.lanesFor(edge).length;
      return edge.len >= pad + (n >= 2 ? 9 + 5 : 24 + 5);
    };
    const steps = course.stepsBySet?.[set] ?? course.steps ?? [];
    let startIdx = steps.findIndex((st) => st.d && (st.d.from === start.node.id || st.d.edge.a === start.node.id || st.d.edge.b === start.node.id));
    if (startIdx < 0) startIdx = 0;
    let chosen = null, turnedFit = null, nodeId = start.node.id;
    for (let i = startIdx; i < steps.length; i++) {
      const d = steps[i].d;
      if (!d || !d.edge || d.edge.closed || !d.edge.ai) continue;
      // Follow the connected step chain only: bakedSteps can match a waypoint segment to a nearby
      // side/carriageway edge that does not start at the current junction.
      const startsAt = d.dir > 0 ? d.edge.a === nodeId : d.edge.b === nodeId;
      if (!startsAt) continue;
      nodeId = d.to;
      if (edgeAlign(d.edge, d.dir)) {
        if (fits(d.edge, d.dir)) { chosen = { d, s0: steps[i].s0 ?? 0 }; break; }
        continue; // short aligned split link: walk on along the same road
      }
      // Opening connector too short for the grid: take the first fitting edge after this single corner.
      if (!turnedFit && fits(d.edge, d.dir)) turnedFit = { d, s0: steps[i].s0 ?? 0 };
      if (turnedFit) break;
    }
    if (!chosen) chosen = turnedFit;
    if (!chosen) { // fallback: an edge out of the start junction matching the route's opening tangent
      let best = null, bd = Infinity;
      for (const q of T.outAll[start.node.id] ?? []) {
        if (q.edge.closed || !q.edge.ai || !fits(q.edge, q.dir) || !edgeAlign(q.edge, q.dir)) continue;
        const path = T.lanePath(q.edge, q.dir, 0);
        path.sample(0, _p);
        const d = Math.hypot(_p.x - p0.x, _p.z - p0.z);
        if (d < bd) { bd = d; best = q; }
      }
      if (!best) return null;
      chosen = { d: best, s0: 0 };
    }
    const d = chosen.d, edge = d.edge, dir = d.dir;
    const fromNode = map.nodes[dir > 0 ? edge.a : edge.b];
    const startPad = (fromNode?.clear ?? 8) + 6;
    const nLanes = T.lanesFor(edge).length;
    const slots = nLanes >= 2
      ? [[0, startPad + 9], [1, startPad + 9], [0, startPad], [1, startPad]] // two rows of two, player front left
      : [[0, startPad + 24], [0, startPad + 16], [0, startPad + 8], [0, startPad]];
    // The first baked road segment (incident to the start junction) names the paddock's launch street,
    // even when the grid sits on a same-street continuation just past a short split link.
    const first = steps[startIdx]?.d;
    const launchEdge = first?.edge ?? edge, launchDir = first?.dir ?? dir;
    const launchPts = [];
    const addPt = (q) => {
      const last = launchPts[launchPts.length - 1];
      if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 0.8) launchPts.push([q[0], q[1]]);
    };
    let launchW = Infinity, launchLen = 0;
    for (let i = startIdx; i < steps.length; i++) {
      const st = steps[i].d;
      if (!st || !st.edge || st.edge.closed) continue;
      if (i > startIdx && !edgeAlign(st.edge, st.dir)) break;
      const pts = st.dir > 0 ? st.edge.pts : st.edge.pts.slice().reverse();
      for (const q of pts) addPt(q);
      launchW = Math.min(launchW, st.edge.w ?? 11.2);
      launchLen = 0;
      for (let k = 1; k < launchPts.length; k++) launchLen += Math.hypot(launchPts[k][0] - launchPts[k - 1][0], launchPts[k][1] - launchPts[k - 1][1]);
      if (i > startIdx && launchLen >= 95) break;
    }
    if (launchPts.length < 2) {
      const pts = launchDir > 0 ? launchEdge.pts : launchEdge.pts.slice().reverse();
      for (const q of pts) addPt(q);
      launchW = launchEdge.w ?? 11.2;
      launchLen = 0;
      for (let k = 1; k < launchPts.length; k++) launchLen += Math.hypot(launchPts[k][0] - launchPts[k - 1][0], launchPts[k][1] - launchPts[k - 1][1]);
    }
    if (!Number.isFinite(launchW)) launchW = launchEdge.w ?? 11.2;
    const launchDist = (chosen.s0 ?? 0) + startPad + (nLanes >= 2 ? 9 : 24);
    return { edge, dir, nLanes, slots, s0: startPad, from: fromNode, launchEdge, launchDir, launchPts, launchW, launchDist, launchLen };
  }

  /**
   * Build the rival racers' continuous Out-and-Back spline from a baked Approved Routes List entry:
   * outbound leg -> turnaround loop -> return leg, with the baked target-speed profile sampled by arc length.
   */
  buildRacerRoute(route, routeId = route.id ?? null, routeSetName = null) {
    const out = route.outboundWaypoints, turn = route.turnaroundWaypoints, ret = route.returnWaypoints;
    const wps = [...out, ...turn, ...ret];
    const flat = [], s = [0];
    let acc = 0;
    for (let i = 0; i < wps.length; i++) {
      flat.push(wps[i].x, wps[i].z);
      if (i > 0) {
        acc += Math.hypot(wps[i].x - wps[i - 1].x, wps[i].z - wps[i - 1].z);
        s.push(acc);
      }
    }
    const line = new Polyline(flat);
    const outEnd = s[out.length - 1] ?? 0;
    const turnEnd = s[out.length + turn.length - 1] ?? line.length;
    const speeds = wps.map((w) => w.targetSpeed);
    const speedAt = (q) => {
      if (q <= 0) return speeds[0];
      if (q >= line.length) return speeds[speeds.length - 1];
      let lo = 0, hi = s.length - 1;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (s[mid] <= q) lo = mid; else hi = mid;
      }
      const u = (q - s[lo]) / (s[hi] - s[lo] || 1);
      return speeds[lo] + (speeds[hi] - speeds[lo]) * u;
    };
    return { line, wpS: s, wpV: speeds, outEnd, turnEnd, total: line.length, speedAt, routeId, routeSet: routeSetName, straights: this.buildStraights(wps), widths: this.buildWidths(wps) };
  }

  /**
   * Street-by-street steps along the baked route (for police stations and roadblocks): match each baked
   * waypoint segment to its nearest drivable street edge, keeping the baked route as the single source of
   * truth even when it uses an alley or shortcut branch.
   */
  bakedSteps(route, racerRoute) {
    const wps = [...route.outboundWaypoints, ...route.turnaroundWaypoints, ...route.returnWaypoints];
    const edges = (this.map.edges ?? []).filter((e) => e.ai && !e.closed && e.len >= 8);
    const segDist = (px, pz, pts) => {
      let best = Infinity;
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
        const d = Math.hypot(px - ax - dx * t, pz - az - dz * t);
        if (d < best) best = d;
      }
      return best;
    };
    const steps = [];
    for (let i = 1; i < wps.length; i++) {
      const a = wps[i - 1], b = wps[i];
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      const ux = dx / len, uz = dz / len, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      let best = null, bs = Infinity;
      for (const e of edges) {
        const pts = e.pts;
        const ex = pts[pts.length - 1][0] - pts[0][0], ez = pts[pts.length - 1][1] - pts[0][1];
        const el = Math.hypot(ex, ez) || 1;
        const align = Math.abs((ex * ux + ez * uz) / el);
        if (align < 0.45) continue;
        const d = segDist(mx, mz, pts);
        if (d > 22) continue;
        const score = d + (1 - align) * 8;
        if (score < bs) { bs = score; best = e; }
      }
      if (!best) continue;
      const ex = best.pts[best.pts.length - 1][0] - best.pts[0][0], ez = best.pts[best.pts.length - 1][1] - best.pts[0][1];
      const dir = ex * ux + ez * uz >= 0 ? 1 : -1;
      const last = steps[steps.length - 1];
      if (last && last.d.edge === best && last.d.dir === dir) continue;
      steps.push({
        d: { edge: best, dir, from: dir > 0 ? best.a : best.b, to: dir > 0 ? best.b : best.a },
        s0: racerRoute.wpS[i - 1] ?? 0,
      });
    }
    return steps;
  }

  /** The wide clear turnaround checkpoint/loop at the Turnaround Landmark junction. */
  turnBox(node) {
    const r = TURN.zoneR;
    return { x: node.x, z: node.z, y: 0, ux: 0, uz: 1, r, hx: r, hz: r, turn: true };
  }

  /** Assemble the course object (outbound leg, turnaround loop, return leg, and the route map line). */
  makeCourse(a, turn, legs, route = null, primaryRouteSet = 'legalGpsRoute') {
    const goals = [
      { node: turn.node, dist: this.goalDist(turn.node) }, // outbound: start → turnaround
      { node: a.node, dist: this.goalDist(a.node) }, // return: turnaround → start/finish
    ];
    let racerRoutes = null;
    if (route) {
      racerRoutes = {};
      for (const name of ROUTE_SETS) if (route[name]) racerRoutes[name] = this.buildRacerRoute(route[name], route.id, name);
      if (!Object.keys(racerRoutes).length) racerRoutes = null;
    }
    const primarySet = racerRoutes ? (racerRoutes[primaryRouteSet] ? primaryRouteSet : ROUTE_SETS.find((n) => racerRoutes[n])) : null;
    const racerRoute = primarySet ? racerRoutes[primarySet] : null;
    if (racerRoutes) {
      for (const name of Object.keys(racerRoutes)) {
        for (const seg of racerRoutes[name].straights ?? []) seg.halfWidth = this.straightWidth(seg, racerRoutes[name].line) / 2;
      }
    }
    let line = [], steps = [], legS = [0], routeLen = 0, courseLegs = legs, stepsBySet = null;
    if (racerRoute) {
      // The primary baked route set is the source of truth for the player's course geometry: map line,
      // leg boundaries, remaining-distance totals and police placement. Each rival follows its own
      // rank-tier route set from course.racerRoutes.
      stepsBySet = {};
      for (const name of Object.keys(racerRoutes)) stepsBySet[name] = this.bakedSteps(route[name], racerRoutes[name]);
      const primary = route[primarySet];
      const wps = [...primary.outboundWaypoints, ...primary.turnaroundWaypoints, ...primary.returnWaypoints];
      line = wps.map((w) => [w.x, w.z]);
      routeLen = racerRoute.total;
      legS = [0, racerRoute.turnEnd, routeLen];
      courseLegs = [racerRoute.turnEnd, routeLen - racerRoute.turnEnd];
      steps = stepsBySet[primarySet] ?? [];
    }
    if (!steps.length) { // (fallback for a course without a baked route: shortest-path street steps)
      let from = a.node;
      routeLen = 0; line = []; steps = []; legS = [0];
      for (let i = 0; i < goals.length; i++) {
        const r = this.routeLine(from, goals[i].node, goals[i].dist);
        for (const q of r.pts) {
          const last = line[line.length - 1];
          if (!last || Math.hypot(q[0] - last[0], q[1] - last[1]) > 1) line.push(q);
        }
        for (const st of r.steps) steps.push({ d: st.d, s0: routeLen + st.s0 });
        routeLen += r.len;
        legS.push(routeLen);
        from = goals[i].node;
      }
      courseLegs = legs;
    }
    const sl = line.length ? line[0] : [a.node.x, a.node.z];
    return {
      start: a, // Start/Finish Landmark
      startLinePos: { x: sl[0], z: sl[1] }, // the race start line (police/roadblocks keep 75 m clear of it)
      turn, // Turnaround Landmark
      fin: a, // (kept as an alias for police / HUD code that reads course.fin)
      routeId: route?.id ?? null,
      approvedRoute: route, // the baked Approved Routes List entry this race is running
      primaryRouteSet: primarySet, // route set that drives the player's course map, grid and police placement
      racerRoute, // primary route set as a ready Out-and-Back spline
      racerRoutes, // both baked route sets as ready splines: legalGpsRoute and outlawDirectRoute
      stepsBySet, // street steps for each baked route set (police stations/roadblocks follow the primary set)
      checks: [{
        label: turn.label,
        node: turn.node,
        landmark: true,
        mark: 'B',
        box: this.turnBox(turn.node),
      }],
      goals,
      line,
      steps,
      legS,
      routeLen,
      legs: courseLegs,
      total: courseLegs.reduce((s, v) => s + v, 0),
      title: `${a.label.toUpperCase()}  OUT & BACK`,
      legend: `START/FINISH ${a.label.toUpperCase()} · TURNAROUND ${turn.label.toUpperCase()} · RETURN TO FINISH`,
      // on the map: a checkered start/finish dot at the landmark and a blue turnaround loop
      marks: [
        { x: a.node.x, z: a.node.z, kind: 'startfinish' },
        { x: turn.node.x, z: turn.node.z, kind: 'check' },
      ],
    };
  }

  // --- lifecycle ------------------------------------------------------------------------------------------
  start() {
    this.active = true;
    this.alertDue = policeFor(this.rank()).stations > 0; // the police are out at this rank: say so first
    this.setupRace();
  }

  stop(recordDnf = true) {
    // quitting mid-race is a DNF: it goes into the window and ends the streak
    if (recordDnf && this.active && (this.state === 'grid' || this.state === 'race')) this.recordResult('dnf');
    this.active = false;
    this.state = 'idle';
    this.resultLive = false;
    this.clearRace();
    this.input.throttleLock = false;
    this.calm();
    this.hud.showNos(false);
    this.hud.toast(null);
    this.hud.card(null);
    this.hud.setMission(null);
    this.hud.hideRouteMap();
  }

  /** The pause menu's Restart: a fresh race from the grid with no DNF for the abandoned one. */
  restart() {
    this.stop(false);
    this.start();
  }

  /** Back to plain driving: no drift-exit kick, no slipstream, no NOS, no flame. */
  calm() {
    const P = this.player;
    P.accelMul = 1; P.topBoost = 0; P.nos = false;
    if (this.flameMesh) this.flameMesh.visible = false;
    this.input.touch.nos = false;
    this.input.touch.nosTap = false;
  }

  clearRace() {
    for (const r of this.rivals) this.traffic.removeSuspect(r);
    this.rivals = [];
    this.police.clear();
    this.paddock?.clear();
    if (this.gate) {
      this.scene.remove(this.gate);
      this.gate.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose?.(); o.material?.dispose?.(); });
      this.gate = null;
    }
    for (const c of this.checks) {
      if (!c.mesh) continue;
      this.scene.remove(c.mesh);
      c.mesh.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
    }
    this.checks = [];
  }

  /** New race (optionally a given start / finish by label, for testing). */
  setupRace(force = null) {
    this.resultLive = false; // (the last card can take no more late finishers)
    this.clearRace();
    this._dist = new Map();
    const course = this.pickCourse(force);
    if (!course) { this.course = null; this.state = 'done'; this.next = 0.5; return; } // (no approved route yet)
    this.course = course;
    const { start, fin, turn } = course;
    const at = fin.at ?? fin.node; // where the finish line really is (back at the Start/Finish landmark)
    const T = this.traffic;
    // The starting grid follows the baked route's actual opening edge and spline tangent — never the
    // crow-flies bearing to the turnaround, which could face a perpendicular street or the wrong way.
    const grid = this.launchGrid(course);
    if (!grid) { this.course = null; this.state = 'done'; this.next = 0.5; return; }
    const lanePaths = new Map(); // launch grid -> lane -> Polyline
    const gridPath = (g, lane) => {
      let byLane = lanePaths.get(g);
      if (!byLane) { byLane = new Map(); lanePaths.set(g, byLane); }
      let p = byLane.get(lane);
      if (!p) { p = this.gridLanePath(g.edge, g.dir, lane); byLane.set(lane, p); }
      return p;
    };
    const grids = new Map([[course.primaryRouteSet ?? 'legalGpsRoute', grid]]);
    const gridFor = (setName) => {
      let g = grids.get(setName);
      if (g === undefined) { g = this.launchGrid(course, setName) ?? grid; grids.set(setName, g); }
      return g;
    };
    const s0 = grid.s0;
    // Randomize the grid positions: the four slots go to the player and the three rivals in random order.
    const order = [0, 1, 2, 3];
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const playerSlot = order[0], rivalSlot = order.slice(1);
    const [pl, ps] = grid.slots[playerSlot];
    gridPath(grid, pl).sample(ps, _p);
    this.player.reset(_p.x, _p.z, Math.atan2(_p.dx, _p.dz));
    this.player.vel.set(0, 0);
    const lastGoal = course.goals.length - 1;
    this.goal = { node: fin.node, dist: course.goals[lastGoal].dist, at, finale: fin.at ? this.finale(fin.node, fin.at) : null };
    this.goals = course.goals.map((g, i) => (i === lastGoal ? { ...g, finale: this.goal.finale } : { ...g }));
    this.checks = course.checks.map((c) => this.buildCheck(c));
    const L = (this.lv = level(this.heat())); // (the rank sets the rivals' pace: 1.00×–1.08× rank × global 1.05× in ai-pilot)
    const rivalRanks = rivalRanksFor(this.rank());
    this.rivals = RIVALS.map((r, i) => {
      // (each rival holds its own grid lane off the line: see the grid-lane setup after attach below)
      const pet = PERSONAS[r.persona];
      // difficulty-tier pace: 0.90×–1.00× top speed, 0.88×–1.06× accel, with per-car spread (−0.02/0/+0.02)
      const pt = rivalPaceFor(L.heat, i);
      const pace = pt.pace;
      // individual rank tier picks the baked route: rank > 10 -> legalGpsRoute, rank <= 10 -> outlawDirectRoute
      const rivalRank = rivalRanks[i];
      const routeSet = routeSetForRank(rivalRank);
      const g = gridFor(routeSet);
      const slot = g.slots[Math.min(rivalSlot[i], g.slots.length - 1)], path = gridPath(g, slot[0]);
      const car = T.addRacer({ ...r, cruise: RIVAL_TOP * pace, accel: r.accel * pt.accel, turnV: r.turnV, wander: 0, edge: g.edge, dir: g.dir, lane: slot[0], s: Math.min(slot[1], path.length - 0.05), path, goal: this.goals[0] });
      car.leg = 0;
      car.name = r.name; // (BLUE, RED, GREEN: the name on the result card's finishing order)
      car.persona = r.persona; // (its colour's personality: Technician, Bruiser, Wildcard)
      car.style = pet;
      car.pace = pace;
      car.rank = rivalRank; // its own Chicago rank (drives route-tier selection)
      car.routeSet = routeSet; // legalGpsRoute for rank > 10, outlawDirectRoute for rank <= 10
      car.racerRoute = course.racerRoutes?.[routeSet] ?? course.racerRoute;
      car.speedMul = 1; // stock grip/brakes: the baked speed profile is already within the car's handling
      car.base = car.cruise;
      car.basePace = pace; // (tier + variance pace before rubber-banding)
      car.paceNow = pace;
      car.paceTarget = pace;
      car.aiRem = null;
      car.routeRoll = 0;
      return car;
    });
    for (const r of this.rivals) {
      // autonomous racing AI on its own rank-tier baked Out-and-Back spline (no catch-up assist, no
      // player mirroring); mixed-rank races let each rival follow the route matching its rank tier.
      const rr = r.racerRoute ?? course.racerRoute;
      this.pilot.attach(r, null, { style: r.style, route: rr, pace: r.pace });
      const sp = {}, line = rr.line, outLegEnd = rr.outEnd ?? rr.turnEnd ?? line.length;
      // Hold the car's own grid lane off the baked line. Starting every rival at laneOff 0 made them all
      // merge onto the centreline at GO and fight for the same line; keeping each car in its grid column
      // gives the pack a clear 3.7 m lane split off the launch. Search only the outbound leg: the grid
      // sits at the start, where the return leg ends close by on the other side of the same junction.
      let bs = 0, bd = Infinity, bx = 0, bz = 0, bdx = 0, bdz = 1;
      for (let q = 0; q <= outLegEnd; q += 4) {
        line.sample(q, sp);
        const d = (sp.x - r.pos.x) ** 2 + (sp.z - r.pos.z) ** 2;
        if (d < bd) { bd = d; bs = q; bx = sp.x; bz = sp.z; bdx = sp.dx; bdz = sp.dz; }
      }
      const lat = Math.max(-5.2, Math.min(5.2, (r.pos.x - bx) * -bdz + (r.pos.z - bz) * bdx));
      r.ai.splS = bs;
      r.ai.laneStart = lat; // (hold the grid lane only off the launch; after it the baked line is home)
      r.ai.laneOff = r.ai.laneWant = lat;
    }
    // clear ordinary traffic off the grid and round the wide turnaround loop
    for (const c of T.cars) {
      if (c.agile || !c.path) continue;
      if (Math.hypot(c.pos.x - _p.x, c.pos.z - _p.z) < 70) T.spawnNear(c, _p.x, _p.z, 120, 220);
      else if (Math.hypot(c.pos.x - turn.node.x, c.pos.z - turn.node.z) < TURN.clearR) T.spawnNear(c, _p.x, _p.z, 120, 220);
    }
    this.rig?.snap(this.player);
    this.buildGate(this.finishBox(fin.node, course.racerRoute ?? course.racerRoutes?.[course.primaryRouteSet ?? 'legalGpsRoute'] ?? course.racerRoutes?.outlawDirectRoute));
    this.label = `${start.label} · out and back to ${turn.label}`;
    const rank = this.rank(), streak = this.current();
    // the start/finish paddock: rank-scaled crowd and parked cars at the Start/Finish landmark
    this.paddock.build({
      startNode: start.node,
      grid: { edge: grid.edge, dir: grid.dir, s0, from: grid.from, launchEdge: grid.launchEdge, launchDir: grid.launchDir, launchPts: grid.launchPts, launchW: grid.launchW, launchDist: grid.launchDist },
      finishBox: this.box, rank,
    });
    // the police: stationed along the course by rank (where, is for the player to find out)
    this.police.setup(course, rank);
    this.hud.toast(`#${rank} IN CHICAGO${streak ? ` · STREAK ${streak}` : ''}: ${this.label}`, 3600, 'dispatch');
    // a full NOS bottle (held keys don't fire it on the grid)
    this.extras = { drift: 0, exit: 0, draft: false, nos: 0, nosUsed: false, nosHeld: true, clock: 0 };
    this.calm();
    this.hud.showNos(true);
    // at a rank with the police out (or back in the top tier): the police alert first, holding the grid
    this.alertT = this.alertDue && this.police.cops.length ? ALERT_T : 0;
    this.alertDue = false;
    if (this.alertT) {
      this.hud.hideRouteMap();
      this.hud.card('POLICE ALERT', ['The police have been informed street racers are out'], ALERT_T * 1000);
      this.hud.cue('dispatch');
    } else this.hud.showRouteMap(course); // the whole course, up through 3-2-1-GO
    this.state = 'grid';
    this.timer = 4.2 + this.alertT; // (the alert), banner, then 3 · 2 · 1 · GO!
    this.lastCount = null;
    this.input.throttleLock = true;
    this.finishers = [];
    this.playerPlace = 0;
    this.playerTime = null; // s: the player's finishing time this race (null until over the line)
    this.resultLive = false; // true while the result card is up and can still take a late finisher's time
    this.position = playerSlot < 2 ? 1 : 3; // on the grid: the front row is #1, the back row #3
    this.elapsed = 0;
    this.rankClock = 0;
    this.ranks = [];
    this.tow.reset(); // (a new race: every leash and grace back to stock)
  }

  /**
   * An off-road finish: from the junction at the foot of the walk, each racer's own line up the walk into the
   * checkered box, ending side by side inside it (traffic.js drives it as the racer's last leg).
   */
  finale(node, f) {
    const rx = -f.uz, rz = f.ux; // across the walk
    return {
      node: node.id,
      path: (car) => {
        const o = Math.max(-f.walk + 2, Math.min(f.walk - 2, LANE_OFF[car.id] ?? 0)), at = (along, lat) => [f.x + f.ux * along + rx * lat, f.z + f.uz * along + rz * lat];
        const back = (f.x - node.x) * f.ux + (f.z - node.z) * f.uz; // the junction, measured back down the walk
        return new Polyline([...at(-back + 7, o), ...at(-back + 16, o), ...at(-f.half, o * 0.9), ...at(f.half - 1, o * 0.9)]); // (pulled up at the back of the box)
      },
    };
  }

  /** The finish box on the plaza: square on the paving, lined up with the walk. */
  plazaBox(f) {
    return { x: f.x, z: f.z, y: f.y ?? 0, ux: f.ux, uz: f.uz, hx: f.half, hz: f.half };
  }

  /**
   * The finish box at the start/finish junction, oriented across the baked route's closing road segment
   * (the return leg's final tangent) so the 3D finish gate, minimap box and roll-on line up with the road
   * the cars actually finish on. Falls back to junctionBox's widest-street alignment when no route line exists.
   */
  finishBox(node, racerRoute) {
    const L = racerRoute?.line;
    if (!L || L.length < 8) return this.junctionBox(node);
    const end = L.sample(L.length, {});
    // average the final 10 m of the return leg so a corner cut cannot twist the gate off the road
    const p0 = L.sample(Math.max(0, L.length - 10), {});
    let ux = end.x - p0.x, uz = end.z - p0.z;
    const l = Math.hypot(ux, uz);
    if (l < 1) { ux = end.dx; uz = end.dz; } else { ux /= l; uz /= l; }
    const adj = (this.map.adjacency[node.id] ?? []).filter((a) => !a.edge.minor);
    let along = 10, across = 10;
    for (const a of adj) {
      const pts = a.edge.a === node.id ? a.edge.pts : a.edge.pts.slice().reverse();
      if (pts.length < 2) continue;
      const ex = pts[1][0] - pts[0][0], ez = pts[1][1] - pts[0][1], el = Math.hypot(ex, ez) || 1;
      const par = Math.abs((ex * ux + ez * uz) / el);
      if (par > 0.7) across = Math.max(across, a.edge.w); else along = Math.max(along, a.edge.w);
    }
    return { x: node.x, z: node.z, y: 0, ux, uz, hx: across / 2 + 0.5, hz: along / 2 + 0.5 };
  }

  /** The finish box at a junction: the whole junction, lined up with its widest street. */
  junctionBox(node) {
    const adj = (this.map.adjacency[node.id] ?? []).filter((a) => !a.edge.minor);
    const e = adj.reduce((a, b) => (b.edge.w > a.edge.w ? b : a), adj[0])?.edge;
    let ux = 0, uz = 1;
    if (e) {
      const pts = e.a === node.id ? e.pts : e.pts.slice().reverse();
      const L = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) || 1;
      ux = (pts[1][0] - pts[0][0]) / L; uz = (pts[1][1] - pts[0][1]) / L;
    }
    // box size: the junction itself — the widest street one way, the widest crossing street the other
    let along = 10, across = 10;
    for (const a of adj) {
      const pts = a.edge.a === node.id ? a.edge.pts : a.edge.pts.slice().reverse();
      const L = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) || 1;
      const par = Math.abs(((pts[1][0] - pts[0][0]) * ux + (pts[1][1] - pts[0][1]) * uz) / L);
      if (par > 0.7) across = Math.max(across, a.edge.w); else along = Math.max(along, a.edge.w);
    }
    return { x: node.x, z: node.z, y: 0, ux, uz, hx: across / 2 + 0.5, hz: along / 2 + 0.5 };
  }

  /** (x, z) in the box's own frame: `a` across it, `l` along it. */
  local(x, z, B = this.box) {
    const dx = x - B.x, dz = z - B.z;
    return { a: dx * B.uz - dz * B.ux, l: dx * B.ux + dz * B.uz };
  }

  /** On the checks (within `m` m of them — a car's nose over the edge counts). */
  inBox(x, z, m = 1) {
    const p = this.local(x, z);
    return Math.abs(p.a) <= this.box.hx + m && Math.abs(p.l) <= this.box.hz + m;
  }

  /** In a checkpoint's gate (`m` m outside it counts): a wide circle for the turnaround, a box otherwise. */
  inGate(B, x, z, m = 1) {
    if (B.r != null) return Math.hypot(x - B.x, z - B.z) <= B.r + m;
    const p = this.local(x, z, B);
    return Math.abs(p.a) <= B.hx + m && Math.abs(p.l) <= B.hz + m;
  }

  /**
   * A checkpoint gate. The turnaround is a wide glowing blue loop (TURN.zoneR radius) with lit posts
   * round its rim — clear road for a handbrake hairpin or a sweeping plaza turn; smaller gates use the
   * old junction ring. It turns green (and goes quiet) once you're through it.
   */
  buildCheck(spot) {
    const box = spot.box;
    const wide = box.r != null;
    const r = wide ? box.r : Math.max(box.hx, box.hz) + 2.2;
    const band = wide ? TURN.ringWidth : 1.6;
    const g = new THREE.Group();
    g.name = `race-check-${spot.mark}`;
    let ring, disc = null, beam = null, postGeo = null, postMat = null;
    if (wide) {
      // Taxi-style elevated loop: opaque torus, additive ground disc and a tall light halo beam, clear of the street
      ring = new THREE.Mesh(
        new THREE.TorusGeometry(r, RING_STYLE.tube, 6, 96).rotateX(Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#39d6ff' }),
      );
      ring.position.y = RING_STYLE.lift;
      disc = new THREE.Mesh(
        new THREE.CircleGeometry(r, 72).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#39d6ff', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
      );
      disc.position.y = 0.01;
      beam = haloBeam(r, '#1f84a8');
      g.add(ring, disc, beam);
    } else {
      ring = new THREE.Mesh(
        new THREE.RingGeometry(Math.max(1, r - band * 0.35), r + band * 0.65, 48).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#39d6ff', transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      postGeo = new THREE.BoxGeometry(0.45, 3.4, 0.45);
      postMat = new THREE.MeshBasicMaterial({ color: '#39d6ff' });
      g.add(ring);
      for (const sa of [-1, 1]) for (const sl of [-1, 1]) {
        const a = sa * box.hx, l = sl * box.hz;
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(a * box.uz + l * box.ux, 1.7, -a * box.ux + l * box.uz); // (the box's own frame)
        g.add(post);
      }
    }
    g.position.set(box.x, groundAt(box.x, box.z) + RING_BASE, box.z);
    this.scene.add(g);
    return { label: spot.label, mark: spot.mark, node: spot.node, box, mesh: g, ring, disc, beam, posts: postGeo, postMat, passed: false };
  }

  /**
   * The finish: a full checkered halo wall, about a third bigger than the finish box, with a soft ground disc.
   */
  buildGate({ x: gx, z: gz, ux, uz, hx: bx, hz: bz }) {
    const hx = bx + POST_OUT, hz = bz + POST_OUT;
    const r = Math.max(hx, hz) * FINISH_SCALE; // the finish box, with a diameter about a third bigger than its footprint
    const g = new THREE.Group();
    g.name = 'race-finish';
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(r, 72).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#f4f4f0', transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    );
    disc.position.y = 0.01;
    const beam = haloBeam(r, '#ffffff', 0.55, checkerTexture(64, 5, 16), 5);
    g.add(disc, beam);
    g.position.set(gx, groundAt(gx, gz) + RING_BASE, gz);
    g.rotation.y = Math.atan2(ux, uz);
    g.visible = false; // the finish ring appears on the road only once the turnaround checkpoint is reached
    this.scene.add(g);
    this.gate = g;
    this.box = { x: gx, z: gz, ux, uz, hx, hz }; // reaching the checks counts
  }

  /**
   * A rival over the line rolls straight on through the box and pulls up past its far side, clear of it, so
   * the way into the box stays open — the first one over the furthest on, so the later ones stop short of it.
   */
  rollOn(r) {
    const B = this.box, p = this.local(r.pos.x, r.pos.z);
    const ha = r.pos.dx * B.uz - r.pos.dz * B.ux, hl = r.pos.dx * B.ux + r.pos.dz * B.uz; // heading, box frame
    const exit = (q, h, H) => (h > 1e-3 ? (H - q) / h : h < -1e-3 ? (-H - q) / h : Infinity);
    const through = Math.max(0, Math.min(exit(p.a, ha, B.hx), exit(p.l, hl, B.hz), 60));
    const ahead = this.finishers.filter((f) => f !== 'player').length; // rivals already over
    return through + (r.half ?? 2.2) + 2 + 8 * Math.max(0, 2 - ahead);
  }

  // --- per frame ------------------------------------------------------------------------------------------
  update(dt) {
    if (!this.active) return;
    setUnderglowNight(lampLevels.head.value); // faint by day, glowing after dark
    const P = this.player;
    // paddock: alive on the grid, distance-culled while the field is away, back for the finish
    this.paddock?.update(dt, P, this.rivals, this.state === 'grid' || this.state === 'done');
    if (this.state === 'grid') {
      this.timer -= dt;
      if (this.alertT > 0 && (this.alertT -= dt) <= 0) this.hud.showRouteMap(this.course); // the alert's read: the course
      P.vel.multiplyScalar(Math.max(0, 1 - dt * 6)); // stay on the line
      const count = this.timer > 3 ? null : this.timer > 2 ? '3' : this.timer > 1 ? '2' : this.timer > 0 ? '1' : 'GO!';
      if (count && count !== this.lastCount) { this.hud.toast(count, count === 'GO!' ? 900 : 800, 'caught'); this.lastCount = count; }
      if (this.timer <= 0) {
        this.state = 'race';
        this.hud.hideRouteMap(); // (the course map clears as the race starts)
        this.input.throttleLock = false;
        for (const r of this.rivals) { r.hold = false; r.speed = 2; }
        this.paddock?.cheer(PADDOCK.cheerLaunch); // the crowd erupts off the line
      }
      this.pulseChecks();
      this.showPlace();
      return;
    }
    if (!this.course) { if ((this.next -= dt) <= 0) this.setupRace(); return; } // (waiting for an approved route)
    if (this.state === 'race' || this.state === 'done') {
      if (this.state === 'race' || this.state === 'done') this.elapsed += dt; // (keeps running after your finish for the rivals' times)
      if (this.state === 'race') this.passChecks();
      if (this.state === 'race') this.clearTurnTraffic(dt);
      // rivals through the turnaround loop: flip from the outbound leg to the return leg when their
      // progress along the baked spline passes the end of the turnaround waypoints
      for (const r of this.rivals) {
        if (r.finished || r.leg >= this.goals.length - 1) continue;
        const s = r.ai?.splS;
        const rt = r.ai?.route ?? r.racerRoute ?? this.course.racerRoute;
        if (r.leg === 0 && s != null && s >= rt.turnEnd - 1.5) {
          r.leg = 1; r.goal = this.goals[1];
          if (r.ai) { r.ai.splLeg = 1; r.ai.anchor = null; }
        }
      }
      // rubber-banding: ease each rival's pace toward its distance-based target (zero inside final 180 m)
      if (this.state === 'race') {
        for (const r of this.rivals) {
          if (!r.ai || r.finished) continue;
          const cur = r.paceNow ?? r.basePace;
          const next = cur + ((r.paceTarget ?? r.basePace) - cur) * Math.min(1, dt * 1.5);
          r.paceNow = next;
          r.ai.pace = next;
          r.cruise = RIVAL_TOP * next;
        }
      }
      // finishers
      for (const r of this.rivals) { // (over the line only on the last/return leg)
        if (r.finished || (r.leg ?? 0) < this.goals.length - 1 || !this.inBox(r.pos.x, r.pos.z)) continue;
        r.rollOn = this.rollOn(r);
        r.routeRoll = 0;
        r.finished = true;
        r.finishTime = this.elapsed;
        this.finishers.push(r);
        this.paddock?.cheer(PADDOCK.cheerFinish);
        if (this.resultLive) this.hud.updateRaceResult(this.resultRows()); // (a late finisher's time joins the card)
      }
      if (this.state === 'race') this.raceExtras(dt);
      this.tow.tick(dt); // (the breakaway timers)
      this.police.update(dt, this.state === 'race');
      if (this.state === 'race' && this.police.busted) { // spun out, smoking: the race and the streak are over
        this.state = 'done';
        this.next = 7;
        this.playerPlace = 0;
        this.endRace('busted');
      }
      const through = this.checks.every((c) => c.passed); // the finish only counts after the turnaround loop
      if (this.state === 'race' && through && this.inBox(P.pos.x, P.pos.z)) {
        this.finishers.push('player');
        this.playerTime = this.elapsed;
        this.playerPlace = this.finishers.length;
        this.hud.cue('chime'); // (the result is on the card, no banner)
        this.paddock?.cheer(PADDOCK.cheerFinish);
        this.state = 'done';
        this.next = 7;
        this.endRace(this.playerPlace);
      }
      // the rivals have all crossed and the player's nowhere near: call it
      if (this.state === 'race' && this.finishers.length >= 3) {
        this.lateFor = (this.lateFor ?? 0) + dt;
        if (this.lateFor > 40) { this.hud.cue('fail'); this.state = 'done'; this.next = 5; this.playerPlace = 4; this.endRace(4); }
      } else this.lateFor = 0;
      // positions on the field and rubber-band targets (rivals are autonomous: no input mirroring)
      if ((this.rankClock -= dt) <= 0) {
        this.rankClock = RANK_T;
        // Out-and-back progress: every car's remaining road distance to the finish, counting the full return
        // leg while it is still outbound. Comparing one total per car keeps forward/reverse progress honest
        // whichever leg either car is on.
        const pLeg = this.playerLeg();
        const playerRem = this.remainingFor(pLeg, P.pos.x, P.pos.z);
        for (let i = 0; i < this.rivals.length; i++) {
          const r = this.rivals[i];
          const aiRem = this.remainingFor(r.leg ?? 0, r.pos.x, r.pos.z);
          r.aiRem = aiRem;
          // gap = playerProgress − aiProgress = remainingAI − remainingPlayer
          const gap = aiRem - playerRem;
          r.paceTarget = r.basePace * rubberBandMul(gap, playerRem, r.basePace);
        }
        const field = [
          { who: 'player', leg: pLeg, remaining: playerRem },
          ...this.rivals.map((r) => ({
            who: r,
            leg: r.leg ?? 0,
            remaining: r.aiRem,
          })),
        ];
        // over the line first, then the nearer the finish
        field.sort((a, b) => {
          const fa = this.finishers.indexOf(a.who), fb = this.finishers.indexOf(b.who);
          if (fa >= 0 || fb >= 0) return (fa < 0 ? 99 : fa) - (fb < 0 ? 99 : fb);
          return a.remaining - b.remaining;
        });
        this.position = field.findIndex((f) => f.who === 'player') + 1;
      }
      this.pulseChecks();
      this.showPlace();
      if (this.state === 'done' && (this.next -= dt) <= 0) this.setupRace();
    }
  }

  /**
   * The top of the HUD: the gate still to reach (NEXT CHECKPOINT: CLARK & WELLS, then FINISH: …) over the
   * position — 1ST, 2ND, 3RD or 4TH. Once the race is over, just where you finished.
   */
  showPlace() {
    const next = this.state === 'done' ? null : this.nextLabel();
    const pin = this.state === 'race' ? (this.police?.pinProgress?.() ?? 0) : 0;
    this.hud.setMission({
      timer: next, tank: ORD(this.playerPlace || this.position || 1).toUpperCase(), place: true, stack: !!next,
      meter: pin > 0 ? pin : null, meterLabel: pin > 0 ? 'PINNED — MOVE!' : '', meterColor: pin > 0.65 ? '#ff5a4a' : '#ffc23d',
    });
  }

  /** Distance-remaining HUD: the next objective and the road distance to it (turnaround, then finish). */
  nextLabel() {
    const P = this.player, c = this.nextCheck();
    if (c) {
      const d = this.remAt(P.pos.x, P.pos.z, this.course.goals[0].dist, c.node.x, c.node.z);
      return `TURNAROUND: ${this.course.turn.label.toUpperCase()} · ${this.distTxt(d)}`;
    }
    const at = this.goal.at;
    const d = this.remAt(P.pos.x, P.pos.z, this.course.goals[1].dist, at.x, at.z);
    return `RETURN TO FINISH: ${this.course.start.label.toUpperCase()} · ${this.distTxt(d)}`;
  }

  /** Compact distance text for the HUD: 840 M / 1.2 KM. */
  distTxt(d) {
    d = Math.max(0, d);
    return d >= 1000 ? `${(d / 1000).toFixed(1)} KM` : `${Math.round(d / 10) * 10} M`;
  }

  /**
   * Route-independent road distance from (x, z) to a gate: its nearest junction plus that junction's
   * shortest road distance to the gate (straight line fallback off-grid).
   */
  remAt(x, z, dist, gx, gz) {
    let best = Infinity;
    for (const n of this.map.nodes) {
      const dx = n.x - x, dz = n.z - z;
      if (Math.abs(dx) > 90 || Math.abs(dz) > 90) continue;
      const dd = dist?.[n.id];
      if (dd != null) best = Math.min(best, Math.hypot(dx, dz) + dd);
    }
    return Number.isFinite(best) ? best : Math.hypot(gx - x, gz - z);
  }

  /** The player's current leg: 0 outbound to the turnaround, 1 returning to the finish. */
  playerLeg() {
    return this.checks.every((c) => c.passed) ? 1 : 0;
  }

  /** A car's total road distance remaining to the finish (outbound: to turnaround + full return leg). */
  remainingFor(leg, x, z) {
    if (!this.course) return Infinity;
    if ((leg ?? 0) <= 0) {
      const g = this.course.goals[0];
      return this.remAt(x, z, g.dist, g.node.x, g.node.z) + (this.course.legs[1] ?? 0);
    }
    const g = this.course.goals[1];
    return this.remAt(x, z, g.dist, g.node.x, g.node.z);
  }

  /** Keep ordinary traffic off the wide turnaround loop while the race is running. */
  clearTurnTraffic(dt) {
    if ((this.turnClearT = (this.turnClearT ?? 0) - dt) > 0) return;
    this.turnClearT = 0.6;
    const turn = this.course?.turn?.node, P = this.player, T = this.traffic;
    if (!turn) return;
    for (const c of T.cars) {
      if (c.agile || c.parked || !c.path) continue;
      if (Math.hypot(c.pos.x - turn.x, c.pos.z - turn.z) < TURN.clearR) T.spawnNear(c, P.pos.x, P.pos.z, 120, 220);
    }
  }

  /** A junction's name, short for the top of the HUD: "N Rush St & E Hubbard St" → "RUSH & HUBBARD". */
  shortName(label) {
    const trim = (s) => s.replace(/^(N|S|E|W)\s+/i, '').replace(/\s+(St|Ave|Blvd|Dr|Rd|Pl|Ct|Way|Pkwy|Ter)$/i, '').trim();
    const parts = label.split(/\s*&\s*/);
    if (parts.length >= 2) return `${trim(parts[0])} & ${trim(parts[1])}`.toUpperCase();
    return label.toUpperCase();
  }

  /** Through the checkpoint: the ring turns green and the NOS bottle tops up (no banner). */
  passChecks() {
    const P = this.player;
    for (let i = 0; i < this.checks.length; i++) {
      const c = this.checks[i];
      if (c.passed || (i > 0 && !this.checks[i - 1].passed)) continue; // in order
      if (!this.inGate(c.box, P.pos.x, P.pos.z, 6)) continue;
      c.passed = true;
      c.ring.material.color.set('#3ddc84');
      if (c.disc) { c.disc.material.color.set('#3ddc84'); c.disc.material.opacity = 0.12; }
      if (c.beam) { c.beam.material.color.set('#1f8a55'); c.beam.material.opacity = 0.08; }
      c.postMat?.color.set('#3ddc84');
      this.topUp();
      this.hud.cue('nos', 0.6);
    }
  }

  /** A fresh NOS shot; a shot still burning just gets longer. */
  topUp() {
    const X = this.extras;
    if (!X) return;
    if (X.nos > 0) X.nos = Math.min(NOS_T, X.nos + NOS_TOPUP);
    X.nosUsed = false;
    X.nosHeld = !!this.input.nos; // (a held key must be pressed again)
    this.hud.showNos(true);
  }

  /** The next gate on the course still to pass, or null when the finish is open. */
  nextCheck() {
    if (this.checks.length && this.checks.every((c) => c.passed)) return null;
    return this.checks.find((c) => !c.passed) ?? null;
  }

  /** The checkpoint you're heading for glows bright and breathes. (No route line on the course: it's to find.) */
  pulseChecks() {
    const next = this.nextCheck(), pulse = 0.65 + 0.3 * Math.sin(performance.now() / 220);
    for (const c of this.checks) {
      if (c.passed) {
        c.ring.material.color.set('#3ddc84');
        if (c.disc) { c.disc.material.color.set('#3ddc84'); c.disc.material.opacity = 0.12; }
        if (c.beam) { c.beam.material.color.set('#1f8a55'); c.beam.material.opacity = 0.08; }
        c.postMat?.color.set('#3ddc84');
      } else if (c === next) {
        c.ring.material.color.set('#39d6ff');
        if (c.disc) { c.disc.material.color.set('#39d6ff'); c.disc.material.opacity = 0.16 + 0.08 * pulse; }
        if (c.beam) { c.beam.material.color.set('#1f84a8'); c.beam.material.opacity = 0.11 + 0.05 * pulse; }
        c.postMat?.color.set('#39d6ff');
      } else {
        if (c.disc) c.disc.material.opacity = 0.1;
        if (c.beam) c.beam.material.opacity = 0.06;
      }
    }
    // the finish ring appears on the road only after the turnaround checkpoint is reached
    if (this.gate) this.gate.visible = this.checks.length > 0 && this.checks.every((c) => c.passed);
  }

  /**
   * The finish for the minimap: one ring-mounted checkered icon all race (null once it's over).
   * `active` is false on the outbound leg (faded) and true once the turnaround is cleared (full flashing).
   */
  finishMark() {
    if (!this.active || !this.goal || this.state === 'done') return null;
    return { x: this.goal.at.x, z: this.goal.at.z, active: this.playerLeg() === 1 };
  }

  /** Racing: a drop may fire, as long as it is not in the run into a gate (see keepClear). */
  onTask() {
    return this.active && this.state === 'race';
  }

  /**
   * Two blocks either side of every gate still to pass (and the finish) stay clear of city events, so the
   * run into a checkpoint is never blocked.
   */
  keepClear() {
    if (!this.active) return null;
    const out = [];
    if (this.course?.start) out.push({ x: this.course.start.node.x, z: this.course.start.node.z, r: KEEP_CLEAR });
    for (const c of this.checks ?? []) if (c.node) out.push({ x: c.node.x, z: c.node.z, r: KEEP_CLEAR });
    if (this.goal?.at) out.push({ x: this.goal.at.x, z: this.goal.at.z, r: KEEP_CLEAR });
    return out.length ? out : null;
  }

  /** No GPS route line in a race: the course is the player's to find. */
  gps() {
    return null;
  }

  /** Drift exits, the slipstream and the NOS shot, fed into the car's physics. */
  raceExtras(dt) {
    const P = this.player, X = this.extras, sp = Math.abs(P.speed);
    X.clock += dt;
    // a held drift (≥ 0.4 s) pays out as a hard exit when you straighten up — longer drift, longer kick
    if (Math.abs(P.slip) > 3 && sp > 9) X.drift += dt;
    else {
      // a held drift (0.4 s) is the exit kick; only a longer, deliberate one (0.8 s) earns the breakaway — a
      // fishtail off a wall must never hand out the same grace as a corner taken well
      if (X.drift > 0.4) X.exit = Math.min(2.6, 0.7 + X.drift * 0.7);
      if (X.drift > 0.8) this.tow.breakaway();
      X.drift = 0;
    }
    X.exit = Math.max(0, X.exit - dt);
    // the slipstream: tucked in right behind a car going our way
    X.draft = false;
    if (sp > 14) {
      const fx = Math.sin(P.heading), fz = Math.cos(P.heading);
      for (const c of this.traffic.cars) {
        if (!c.path || !c.model.root.visible || c.speed < 8) continue;
        const dx = c.pos.x - P.pos.x, dz = c.pos.z - P.pos.z, along = dx * fx + dz * fz;
        if (along < 4 || along > 24 || Math.abs(dx * fz - dz * fx) > 2.2 || c.pos.dx * fx + c.pos.dz * fz < 0.85) continue;
        X.draft = true;
        break;
      }
    }
    // a NOS shot (a fresh press, not a key held down since the grid)
    const press = this.input.nos, tap = !!this.input.touch.nosTap;
    this.input.touch.nosTap = false;
    if (((press && !X.nosHeld) || tap) && !X.nosUsed) {
      X.nosUsed = true;
      X.nos = NOS_T;
      this.tow.breakaway(); // (a NOS shot earns real room: the tow pauses for a few seconds)
      this.hud.cue('nos', NOS_T);
      this.hud.showNos(false);
      this.rig?.addShake?.(0.5);
    }
    X.nosHeld = press;
    X.nos = Math.max(0, X.nos - dt);
    // into the car
    let mul = 1, top = 0;
    if (X.exit > 0) { mul = Math.max(mul, 1.55); top = Math.max(top, 3); }
    if (X.draft) { mul = Math.max(mul, 1.35); top = Math.max(top, 4); }
    if (X.nos > 0) { mul = 2.1; top = 15; }
    P.accelMul = mul; P.topBoost = top; P.nos = X.nos > 0;
    this.flame(X.nos);
  }

  /** The blue NOS flame out of the exhausts, flickering, fading as the bottle empties. */
  flame(t) {
    const P = this.player;
    if (!this.flameMesh) this.flameMesh = makeFlame();
    const f = this.flameMesh, root = P.model?.root;
    if (!(t > 0) || !root) { f.visible = false; return; }
    if (f.parent !== root) root.add(f);
    f.position.set(0, 0.42, -(P.half ?? 2.2) + 0.05);
    f.visible = true;
    const fade = Math.min(1, t / 0.5);
    for (const pipe of f.children) pipe.scale.set(0.8 + fade * 0.2, 0.8 + fade * 0.2, (0.75 + Math.random() * 0.5) * (0.35 + fade * 0.65));
  }

  // --- the Chicago Street Racer Ranking ---------------------------------------------------------------------
  /** The saved career, read once: the rolling window, the streak in play and the all-time best. */
  career() {
    if (this._career) return this._career;
    this._career = savedCareer();
    return this._career;
  }

  /** A career from the two old streak keys (before the ranking, only the streaks were kept). */
  carriedOver() {
    return legacyCareer();
  }

  saveCareer() {
    save('race', this.career());
  }

  /** The rolling window's points (0–100): how the last 6 finishes add up. */
  rankPoints() {
    return windowPoints(this.career().recentResults);
  }

  /** Chicago Rank: #25 at 0 pts, #1 in Chicago at 100 pts (capped at #2 while the win streak is 0). */
  rank() {
    return rankForCareer(this.career());
  }

  /** The streak in play: consecutive 1st places. */
  current() {
    return this.career().currentStreak;
  }

  /** The all-time best streak. */
  best() {
    return this.career().bestStreak;
  }

  /** How hard the field is: 0 at #25 in Chicago, RANK.heat at #1 (and down again if you slip). */
  heat() {
    const span = Math.max(1, RANK.worst - RANK.best);
    return (RANK.heat * clamp(RANK.worst - this.rank(), 0, span)) / span;
  }

  /**
   * A finish goes into the window (the oldest drops off the back), the streak moves (a win extends it, anything
   * else ends it) and the all-time best is kept. Returns what the result card needs: the streak before and
   * after, the best, the new rank, and the places it gained (+) or lost (−).
   */
  recordResult(place) {
    this._career = null; // read the latest career: another tab may have raced since this one loaded it
    const c = this.career(), before = this.rank(), was = c.currentStreak;
    c.recentResults = [...c.recentResults, place].slice(-RANK.window);
    if (place === 1) {
      c.currentStreak = was + 1;
      c.bestStreak = Math.max(c.bestStreak, c.currentStreak);
    } else c.currentStreak = 0;
    this.saveCareer();
    const rank = this.rank();
    return { was, streak: c.currentStreak, best: c.bestStreak, rank, before, delta: before - rank };
  }

  /** Wipe the career back to a clean sheet (the Mode Select screen's reset): a new #25 and no streak. */
  resetCareer() {
    this._career = StreetRace.resetCareer();
    return this._career;
  }

  /** The same reset without constructing the race (mode-manager calls this when race is not built yet). */
  static resetCareer() {
    return resetCareerSave();
  }

  /** The Mode Select card's lines: the current Chicago Rank and the all-time best streak. */
  static bestLine() {
    const c = savedCareer();
    return `#${rankFor(windowPoints(c.recentResults))} in Chicago\nBest Win Streak - ${c.bestStreak}`;
  }
  bestLine() {
    return `#${this.rank()} in Chicago\nBest Win Streak - ${this.best()}`;
  }

  /**
   * The finishing order by name: the player and the three named rivals (the player last if still out),
   * each with its finishing time (seconds) once over the line, or null while still out.
   */
  leaderboard() {
    const fin = this.finishers ?? [];
    const done = fin.map((f) => (f === 'player'
      ? { name: 'YOU', time: this.playerTime ?? null }
      : { name: f.name ?? 'RIVAL', time: f.finishTime ?? null }));
    // (the ones still out: the smallest remaining out-and-back distance to the finish first)
    const out = (this.rivals ?? []).filter((r) => !fin.includes(r))
      .sort((a, b) => this.remainingFor(a.leg ?? 0, a.pos.x, a.pos.z) - this.remainingFor(b.leg ?? 0, b.pos.x, b.pos.z));
    for (const r of out) done.push({ name: r.name ?? 'RIVAL', time: null });
    if (!fin.includes('player')) done.push({ name: 'YOU', time: null });
    return done.map((e, i) => ({ place: i + 1, name: e.name, time: e.time }));
  }

  /** The result card's rows from the current standings, times formatted m:ss.t (left off until a finish). */
  resultRows() {
    const pip = new Map(RIVALS.map((rv) => [rv.name, rv.color]));
    const pretty = (name) => name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
    const clock = (t) => {
      const tenths = Math.round(t * 10), m = Math.floor(tenths / 600), s = (tenths % 600) / 10;
      return `${m}:${s.toFixed(1).padStart(4, '0')}`;
    };
    const busted = !!this.police?.busted;
    return this.leaderboard().map((row) => ({
      place: row.place,
      name: pretty(row.name),
      you: row.name === 'YOU',
      color: row.name === 'YOU' ? '#FFD43B' : pip.get(row.name),
      time: row.name === 'YOU' && busted ? 'BUSTED' : row.time != null ? clock(row.time) : null,
    }));
  }

  /**
   * The race goes into the career: the window, the streak and the rank. One card says how it went (no banner
   * as well): the outcome headline, the new Chicago rank (with places gained or lost when they change), the
   * streak once, and the four-place standings in an inset table.
   */
  endRace(place) {
    this.calm();
    this.hud.showNos(false);
    const r = this.recordResult(place === 'busted' ? 'busted' : place);
    const busted = place === 'busted';
    const outcome = busted ? 'BUSTED' : place === 1 ? 'WIN' : place === 2 ? '2ND' : place === 3 ? '3RD' : 'LAST';
    const tone = busted || place >= 4 ? 'coral' : place === 1 ? 'gold' : place === 2 ? 'silver' : 'bronze';
    this.resultLive = true;
    this.hud.raceResult({ outcome, tone, rank: r.rank, delta: r.delta, streak: r.streak, rows: this.resultRows() }, 7000);
    // the police come out (or come back) at #15: the word is out before the next race
    if (policeFor(r.rank).stations && !policeFor(r.before).stations) this.alertDue = true;
  }

  /** Minimap extras: the squad cars, stationed or after you. */
  blips() {
    return this.active ? this.police.blips() : null;
  }

  /** Squad cars running their sirens (ambient.js mixes them in with its own). */
  sirenCars() {
    return this.active ? this.police.sirenCars() : [];
  }

  /** Minimap objective: the next checkpoint, then the finish line. */
  target() {
    if (!this.active || !this.goal || this.state === 'done') return null;
    const c = this.nextCheck();
    if (c) return { x: c.node.x, z: c.node.z, kind: 'checkpoint' };
    return { x: this.goal.at.x, z: this.goal.at.z, kind: 'finish' };
  }
}
