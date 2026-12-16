// race.js — Street Race: the player's orange import tuner lines up with three rival tuners at a landmark
// intersection, a 3-2-1-GO countdown holds the throttle, then the pack runs out to a turnaround landmark
// and back to the checkered finish at the Start/Finish landmark. The two landmarks are 40–70 s apart at
// PACE, so an out-and-back race lasts a few minutes; all landmarks stay inside the playable map bounds.
// Passing B tops up the NOS bottle — no banner for it: the ring turns green and the bottle fills. Rivals
// drive like street racers (ai-pilot.js): off the lanes,
// on the quickest route to the next checkpoint (a shortest-path tree grown back from it, one-way streets
// taken either way) but cutting every corner they can — across sidewalks, plazas and parks, straight at the
// checkpoint once it's in plain sight — threading through the traffic and shoving what they can't get round,
// on the rails only over bridges and raised roads, with strong rubber-banding that keeps it close. Your position on the HUD, the rivals as dots in their own colours on the minimap;
// during the countdown a full-screen route map shows the whole course — the route line and three dots, a
// green start, a blue checkpoint and a checkered finish, no words — then clears at GO. A race has no GPS
// line of its own, and the finish stays on the minimap as a faded checkered dot from the grid on. The whole
// finish junction is a checkered box, the checks running right out to glowing checkered
// posts on the sidewalk corners (you can arrive from any direction) — except at Buckingham Fountain,
// where the box sits on the plaza beside the fountain and the racers come off Columbus Drive up the walk
// to it, and at the Wrigley Building, where it fills the gap between the two towers on their east
// (Michigan Ave) frontage and the racers come in off the avenue. Rivals over the line roll on through the
// box and pull up past it (at Buckingham: at the back of it), leaving the way in clear. The next race sets itself up a few seconds after the line, never
// starting or finishing where the last one did.
//   • The leash (tow-rope.js) keeps the pack together, two ways, however you get there — a shortcut, a plaza,
//     the wrong way down a one-way. A rival BEHIND is towed up: pressed from 8 m, blended to 1.05× your own
//     speed by 28 m, pulled at up to 1.3× beyond that until it is back on the boundary, quicker through the
//     corners and on the best line every time; out of shot it also holds the ideal line and ignores slow
//     traffic. More than 45 m back AND out of shot it may ignore the one-way signs until it closes to 35 m. A
//     rival AHEAD is held down: eased to 0.92× your own speed from 25 m to 32 m up the road, the front-runner on
//     a looser 0.95× from 40 m, so there is always a leader in sight and one crash is never an uncatchable gap.
//     Each win trims the help. A NOS shot, a clean drift exit, or a rival or cruiser hitting traffic pauses the
//     tow for 4.2 s. At the bottom of the ranking they launch off the grid a touch softer than your own car can
//     for the first few seconds, so a clean start gets you away in front.
//   • Each colour is a fixed personality (read at a glance): the blue Technician drives the clean, optimal
//     line with smooth turns; the red Bruiser defends the inside line and leans on you side by side; the green
//     Wildcard brakes late and now and then runs wide.
//   • The police (race-police.js) heat up with your Chicago Rank, not with the session. Below #15 in Chicago
//     nobody is stationed for you at all. At #15–#6 single cruisers wait along the course (where is for you to
//     find out): drive by one and it comes after you, a touch quicker than you flat out, one at a time. At
//     #5–#1 they stand in pairs, two may chase at once, and 1–2 roadblocks wait 150–220 m up the line from the
//     last checkpoint and the finish, with a gap left on one side and blue sawhorses across the face. Two
//     police hits bust you: the first only steps the tail out (sparks and a hard jolt), the second spins you out
//     and the race and the streak end. Boxed in and held under 15 mph for 2.5 s at #5–#1, and that's a bust too.
//   • Hold a drift and you come out of it accelerating extra hard; tuck in behind another car and the
//     slipstream gives you stronger acceleration and a little more top speed. Nothing on screen — you feel it.
//   • One NOS shot per race (Shift / N, or the touch NOS button): a blue flame out of the exhausts and a
//     hard shove for nearly four seconds. Passing the checkpoint tops the bottle up for another shot.
//   • The Chicago Street Racer Ranking: only your last 10 finishes count. Each one scores by position
//     (1st +20, 2nd +8, 3rd +2, 4th / DNF / busted −10), the window is added up, clamped to 0–100 pts and
//     mapped straight onto a rank from #25 in Chicago (0 pts) up to #1 in Chicago (100). Five wins on the trot
//     from a clean career is 100 pts — #1. The rank, not the session, sets how quick and how sharp the rivals
//     are and how hard the police come, so a bad patch drops you back down the ladder. Behind it the streak:
//     every 1st place adds one, anything else ends it, and the all-time best is kept with the window. Nothing
//     here is lost to a reload; the tuner card in the Mode Select shows the rank and the best streak.
import * as THREE from 'three';
import { BOUNDARY_CLEAR } from '../traffic.js';
import { PartBuilder, LAMP, setUnderglowNight, PHYS } from '../car.js';
import { vehicleMaterial, lampLevels } from '../materials.js';
import { groundAt } from '../terrain.js';
import { SLAB_H } from '../mapData.js';
import { Polyline } from '../path.js';
import { RacePolice, policeFor } from './race-police.js';
import { IMPACT_MAJOR, MPH } from './collisions.js';
import { Pilot } from '../ai-pilot.js';
import { TOW, TowRope } from '../tow-rope.js';
import { RacePaddock, PADDOCK } from './race-paddock.js';

// curated race landmarks (the Start/Finish and Turnaround candidates, filtered to the playable map bounds in resolveSpots)
const LANDMARKS = [
  ['Daley Plaza', 'picasso'], ['Millennium Park', 'bean'], ['Willis Tower', 'willis'], ['the Art Institute', 'artinst'],
  ['the Chicago Theatre', 'theatre'], ['Buckingham Fountain', 'buckingham'], ['the Merchandise Mart', 'mart'],
  ['the Board of Trade', 'cbot'], ['Harold Washington Library', 'library'], ['the Civic Opera House', 'opera'],
  ['the Wrigley Building', 'wrigley'], ['the Tribune Tower', 'tribune'], ['the Water Tower', 'watertower'],
];
// --- rival personalities: a colour is a driving style, so you learn to read the paint ----------------------
// Each personality is a driver's tuning (read by ai-pilot.js): `line` how hard it holds the course's ideal
// line, `inside` m it shifts to the inside of a corner, `wide`/`wideMax` how often and how far it runs wide,
// `brake` its corner braking margin (over 1 brakes earlier), `contact` how close it will run and touch (0–1),
// `steer` a steering-smoothness scale.
const PERSONAS = {
  technician: { label: 'Technician', wander: 0.06, line: 0.45, inside: 0, wide: 0, wideMax: 0, brake: 1.08, contact: 0, steer: 0.92 }, // clean, optimal line, smooth turns
  bruiser: { label: 'Bruiser', wander: 0.12, line: 0.2, inside: 2.6, wide: 0, wideMax: 0, brake: 0.98, contact: 0.7, steer: 1.05 }, // defends the inside, leans on you
  wildcard: { label: 'Wildcard', wander: 0.18, line: 0.1, inside: 0, wide: 0.13, wideMax: 3.2, brake: 0.82, contact: 0.25, steer: 1.1 }, // brakes late, runs wide now and then
};
const RIVALS = [
  { variant: 0, color: '#3f6fe0', cruise: 40.5, accel: 24.5, turnV: 28.5, persona: 'technician', name: 'BLUE' }, // blue boxy coupe: clean and quick
  { variant: 1, color: '#e5283a', cruise: 40, accel: 25, turnV: 29, persona: 'bruiser', name: 'RED' }, // red fastback: defends, leans on you
  { variant: 2, color: '#34cf6a', cruise: 41, accel: 26, turnV: 30, persona: 'wildcard', name: 'GREEN' }, // green winged coupe: late and loose
];
const RIVAL_MAX = PHYS.maxSpeed; // m/s — no rival in shot ever goes quicker than the hero car's own top speed
// the districts over the river: a checkpoint or finish up here puts the north side on the course
const NORTH = new Set(['RIVER NORTH', 'STREETERVILLE', 'NEAR NORTH SIDE', 'GOLD COAST']);
const CAREER_KEY = 'cs-race-career'; // the persistent career: the rolling window, the streak, the all-time best
const OLD_BEST_KEY = 'cs-race-streak'; // (the old best-streak keys: read once, to carry an old career over)
const OLD_CURRENT_KEY = 'cs-race-current';
const PACE = 20; // m/s the route pairing is measured at
// Out-and-back landmark route tuning: the start/finish landmark and turnaround landmark must be
// 40–70 s apart at PACE, so the out-and-back race is a few minutes long without a long motorway haul.
export const RACE_ROUTE = {
  minSec: 40, // s: minimum road time between the two landmarks at PACE
  maxSec: 70, // s: maximum road time between the two landmarks at PACE
  minDist: PACE * 40, // m (800 m)
  maxDist: PACE * 70, // m (1400 m)
};
// Turnaround checkpoint/loop tuning: a wide clear zone so high-speed handbrake hairpins and sweeping
// plaza turns never wedge a racer; ordinary traffic is moved off it while the race runs.
export const TURN = {
  zoneR: 28, // m: radius of the blue turnaround loop / checkpoint gate
  ringWidth: 4.2, // m: width of the glowing loop band
  clearR: 44, // m: ordinary traffic cleared round the turnaround node while racing
};
const CP_R = 22; // m: fallback rival checkpoint radius (used for any non-turnaround check)
const NOS_TOPUP = 2.2; // s added to a NOS shot still burning at a checkpoint
export const RACE_TUNING = { route: RACE_ROUTE, turn: TURN, paddock: PADDOCK };
// --- the Chicago Street Racer Ranking: the tuning for the rolling form guide ---------------------------------
// Only your last RANK.window races count. Each finish scores by position, the window is added up and clamped to
// RANK.min…RANK.max, and the total maps in a straight line onto a rank: RANK.worst (#25 in Chicago) at the
// bottom, RANK.best (#1 in Chicago) at the top. Five wins on the trot from a clean career make 5 × 20 = 100 pts.
export const RANK = {
  window: 10, // races in the rolling window (older results drop off the back)
  points: { 1: 20, 2: 8, 3: 2, 4: -10, busted: -10, dnf: -10 }, // by finishing position, and for a DNF or a bust
  min: 0, // the window's points are clamped between these two…
  max: 100, // …so five straight wins is 100 pts
  worst: 25, // the rank at min points: #25 in Chicago
  best: 1, // …and at max points: #1 in Chicago
  heat: 8, // how hard the rivals are at #1 (the old winning-streak cap); 0 at #25
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** The points a single finish scores: 1st, 2nd, 3rd, 4th, or 'busted' / 'dnf'. */
export const pointsFor = (place) => RANK.points[place] ?? RANK.points[place >= 4 ? 4 : 'dnf'];
/** The rolling window's total, clamped to RANK.min…RANK.max. */
export const windowPoints = (results) => clamp(results.reduce((sum, p) => sum + pointsFor(p), 0), RANK.min, RANK.max);
/** The Chicago rank the points earn: a straight line from #25 (0 pts) to #1 in Chicago (100 pts). */
export const rankFor = (pts) => Math.round(RANK.worst - ((RANK.worst - RANK.best) * clamp(pts, RANK.min, RANK.max)) / (RANK.max - RANK.min));

/** How hard a race is at a given heat (0 = the bottom of the ranking, RANK.heat = #1 in Chicago). */
const level = (n) => ({
  cruise: Math.min(2.5, n * 0.4), // m/s on the rivals' cruise (capped at your own top speed)
  accel: Math.min(6, n * 0.9),
  turn: Math.min(5.5, n * 0.8), // m/s through corners: the real difficulty once they're at the cap
  push: Math.min(8, 5 + n * 0.4), // how hard a trailing rival is helped: the far tier's boost, as 1.35 + push × 0.01
  ease: Math.max(3, 9 - n * 0.8), // how hard a leading rival eases off: lowers the far cap of 0.96 toward 0.95
  wander: Math.max(0.35, 1 - n * 0.12), // rivals take the best line more often
  launch: n ? 0 : 0.85, // bottom of the ranking: off the grid they accelerate at this share of what your car can (0 = their own full pace)
});
// the race's own share of the leash (the leash figures themselves are in tow-rope.js, shared with the police):
// what a rival does out of shot and behind, over and above the target speed
const BAND = {
  camCap: 1.3, // out of shot a towed rival may run this much over your own top speed to close in
  nearCap: 1.15, // …and in shot this much: a towed rival must be able to make ground on you, or the tow does nothing
  accelShare: 1.2, // how much of its boost goes into acceleration as well (none at all while it is ahead)
  turnShare: 18, // m/s of extra corner speed per 1.0 of boost
  lineBias: 0.55, // out of shot and behind: how hard it bends onto its ideal line
  relief: 1, // …and how far it ignores slow traffic (0–1)
  nearRelief: 0.65, // a rival far behind IN shot leans on slow traffic too (past the pilot's 0.5 threshold)
};
const RANK_T = 0.25; // s between looks at the field (positions, and the leash on every rival)
const ALERT_T = 3.5; // s the police alert holds the grid before the course map and the countdown
const KEEP_CLEAR = 180; // m kept clear around a gate: about two Loop blocks, so no drop on the run in
const LAUNCH_T = 5, LAUNCH_FADE = 2; // s after GO the softer launch holds, then s it takes to come up to full pace
const NOS_T = 3.9; // s of NOS
// knocks cost you control: a hit over 65 mph can spin the car right round, a lesser hit only fishtails it
const HIT = {
  floor: IMPACT_MAJOR, // m/s (15 mph): a lighter knock than this costs nothing — you only lose control on a real hit
  huge: 65 * MPH, // m/s (65 mph): at or above this a hit can spin you out
  tail: 0.7, // s of fishtail after a hit of 15–65 mph: the tail drifts out and the tyres let go a little
  big: 1.1, // s of fishtail after a hit over 65 mph that doesn't spin you
  spin: 0.1, // chance a hit over 65 mph spins you out instead (one in ten)
  spinT: 2.2, // s a spin-out lasts, sliding to near enough a stop
  spinGap: 15, // s with no spin-out possible after one (so a bad patch never pins you twice)
  cooldown: 0.9, // s before another knock can take the car again (a scrape along a wall is one hit)
};
const POST_OUT = 1.6; // m the corner posts (and the checks) reach past the junction, out on the sidewalk corners
const FRESH = 60; // m: a new race starts and finishes at least this far from the last one's start and finish
const LANE_OFF = { 'racer-0': -4, 'racer-1': 0, 'racer-2': 4 }; // up an off-road finish walk side by side
const ORD = (n) => `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;
const smoothstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const shuffle = (a) => { const out = a.slice(); for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out; };
const _p = {};
const _sp = {}; // (a point on the course's ideal line)

/**
 * The Wrigley Building's race finish: on the paving in the gap between the two towers, on their east
 * (Michigan Ave) frontage. The mouth of the gap is the closest pair of corners on that frontage — the north
 * tower's south-east corner and the south tower's north-east corner — and the checkered box covers the
 * middle of it. `u` points in off the avenue (the walk in from the junction at the curb, and the gate's axis).
 */
function wrigleyFinish(lm) {
  const rings = lm.outlines ?? [];
  if (rings.length < 2) return null;
  const east = rings.map((r) => r.filter(([x]) => x > lm.x)); // (the Michigan Ave frontage: the eastern corners)
  if (!east[0].length || !east[1].length) return null;
  let a = null, b = null, bd = Infinity;
  for (const p of east[0]) for (const q of east[1]) {
    const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
    if (d < bd) { bd = d; a = p; b = q; }
  }
  const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2; // the middle of the gap's mouth
  const entry = { x: x + 23, z: z + 1 }; // (the curb out in front, on the avenue)
  const L = Math.hypot(entry.x - x, entry.z - z) || 1;
  return { x, z, y: SLAB_H + 0.02, ux: (x - entry.x) / L, uz: (z - entry.z) / L, half: 5, walk: 4, entry };
}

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
    this.tow = new TowRope(); // (the elastic leash: shared with the police, so one breakaway frees you of both)
    this.tuning = RACE_TUNING; // exposed live tuning: route pairing, turnaround zone, paddock tiers
    this.paddock = new RacePaddock({ scene, map, city, traffic });
    this.police = new RacePolice({ traffic, player, hud, rig, input, distancesTo: (id) => this.distancesTo(id), pilot: this.pilot, tow: this.tow });
    const prior = traffic.onPlayerHit; // (Police Pursuit's takedowns)
    traffic.onPlayerHit = (car, speed, closing, px, pz) => (car.cop ? this.police.hit(car, closing ?? 0) : prior?.(car, speed, closing, px, pz) ?? false);
    this.checks = [];
    this.gate = null;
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
    const { map, traffic } = this;
    const { minX, maxX, minZ, maxZ } = map.bounds;
    const inBounds = (x, z) => x > minX && x < maxX && z > minZ && z < maxZ;
    const hubs = map.nodes.filter((n) => inBounds(n.x, n.z) && traffic.out[n.id]?.length >= 2 && (map.adjacency[n.id] ?? []).filter((x) => !x.edge.minor).length >= 3);
    const spots = [];
    for (const [label, kind] of LANDMARKS) {
      const l = map.landmarks.find((q) => q.kind === kind || q.id === kind);
      if (!l) continue;
      const lx = l.x ?? l.obb?.cx ?? l.outlines?.[0]?.[0]?.[0], lz = l.z ?? l.obb?.cz ?? l.outlines?.[0]?.[0]?.[1];
      if (lx == null || !inBounds(lx, lz)) continue; // strictly inside the playable map
      let best = null, bd = 220;
      for (const n of hubs) { const d = Math.hypot(n.x - lx, n.z - lz); if (d < bd) { bd = d; best = n; } }
      if (best) spots.push({ label, kind, node: best, landmark: true });
    }
    const wall = map.freight?.wallDist;
    return wall ? spots.filter((s) => wall(s.node.x, s.node.z) >= BOUNDARY_CLEAR) : spots;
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

  /** The course's own line (the ideal racing line), as a polyline — built once per course. */
  courseSpline() {
    if (this._splineFor !== this.course) {
      this._splineFor = this.course;
      this._spline = new Polyline((this.course?.line ?? []).flat());
    }
    return this._spline;
  }

  /** A point `ahead` m along the ideal line from the point of it nearest (x, z): null if the car is well off it. */
  linePoint(car, x, z, ahead) {
    const L = this.courseSpline(), ai = car.ai;
    if (!L || L.length < 30 || !ai) return null;
    // Out-and-back: the return leg retraces the outbound streets, so keep the search inside the current
    // leg's arc-length window — otherwise the two overlapping passes confuse forward/reverse progress.
    const leg = Math.min(car.leg ?? 0, 1);
    const span = this.course?.legS ?? [0, L.length];
    const lo = span[leg] ?? 0, hi = span[leg + 1] ?? L.length;
    let s = ai.splLeg === leg ? ai.splS : null;
    if (s == null || s < lo - 8 || s > hi + 8) { // first look on this leg: a coarse scan of the leg only
      let bd = Infinity;
      s = lo;
      for (let q = lo; q <= hi; q += 10) {
        L.sample(q, _sp);
        const d = (_sp.x - x) ** 2 + (_sp.z - z) ** 2;
        if (d < bd) { bd = d; s = q; }
      }
      ai.splLeg = leg;
      ai.splS = s;
    }
    // then only around where it was: the line is followed, never jumped across the turnaround
    let bd = Infinity, best = s;
    for (let q = Math.max(lo, s - 45); q <= Math.min(hi, s + 70); q += 3) {
      L.sample(q, _sp);
      const d = (_sp.x - x) ** 2 + (_sp.z - z) ** 2;
      if (d < bd) { bd = d; best = q; }
    }
    if (bd > 900) return null; // (more than 30 m off the course: no bias now)
    ai.splS = best;
    L.sample(Math.min(hi, best + ahead), _sp);
    return { x: _sp.x, z: _sp.z };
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
   * The next Out-and-Back Landmark Race: Start/Finish Landmark A → Turnaround Landmark B → back to
   * Start/Finish Landmark A. Both spots are in-bounds landmarks, and their road distance is
   * RACE_ROUTE.minDist–RACE_ROUTE.maxDist (40–70 s at PACE). `force` picks the two landmarks by
   * label, for testing.
   */
  pickCourse(force = null) {
    const lm = this.spots;
    if (lm.length < 2) return null;
    if (force?.start && (force?.turn || force?.finish)) {
      const a = lm.find((s) => s.label === force.start), b = lm.find((s) => s.label === (force.turn ?? force.finish));
      if (a && b && a !== b) {
        const leg = this.goalDist(b.node)[a.node.id];
        if (leg != null && leg >= RACE_ROUTE.minDist && leg <= RACE_ROUTE.maxDist) return this.makeCourse(a, b, [leg, leg]);
      }
    }
    const open = (s) => !this.city?.eggs?.spawnBlocked?.(s.node.x, s.node.z); // not the parade's block
    const pool = lm.filter(open).length >= 2 ? lm.filter(open) : lm;
    const fresh = (s) => !(this.lastRace ?? []).some((p) => Math.hypot(s.node.x - p.x, s.node.z - p.z) < FRESH);
    const pairs = [];
    for (let i = 0; i < pool.length; i++) for (let j = 0; j < pool.length; j++) {
      if (i === j) continue;
      const a = pool[i], b = pool[j];
      const d = this.goalDist(b.node)[a.node.id];
      if (d == null) continue;
      const stale = (fresh(a) ? 0 : 1200) + (fresh(b) ? 0 : 1200);
      const inBand = d >= RACE_ROUTE.minDist && d <= RACE_ROUTE.maxDist ? 0 : 2500;
      const mid = (RACE_ROUTE.minDist + RACE_ROUTE.maxDist) / 2;
      const score = stale + inBand + Math.abs(d - mid);
      pairs.push({ a, b, d, score });
    }
    if (!pairs.length) return null;
    pairs.sort((p, q) => p.score - q.score);
    const inBand = pairs.filter((p) => p.d >= RACE_ROUTE.minDist && p.d <= RACE_ROUTE.maxDist);
    const valid = inBand.length ? inBand : pairs.filter((p) => p.d >= RACE_ROUTE.minDist);
    if (valid.length) {
      // choose among the best few so successive races vary while staying in the 40–70 s pair band
      const top = valid.slice(0, Math.min(valid.length, 14));
      const pick = top[(Math.random() * top.length) | 0];
      return this.makeCourse(pick.a, pick.b, [pick.d, pick.d]);
    }
    // pathological map fallback: the furthest pair available (still the widest out-and-back there is)
    pairs.sort((p, q) => q.d - p.d);
    const pick = pairs[0];
    return this.makeCourse(pick.a, pick.b, [pick.d, pick.d]);
  }

  /** The wide clear turnaround checkpoint/loop at the Turnaround Landmark junction. */
  turnBox(node) {
    const r = TURN.zoneR;
    return { x: node.x, z: node.z, y: 0, ux: 0, uz: 1, r, hx: r, hz: r, turn: true };
  }

  /** Assemble the course object (outbound leg, turnaround loop, return leg, and the route map line). */
  makeCourse(a, turn, legs) {
    const goals = [
      { node: turn.node, dist: this.goalDist(turn.node) }, // outbound: start → turnaround
      { node: a.node, dist: this.goalDist(a.node) }, // return: turnaround → start/finish
    ];
    const line = [], steps = [], legS = [0]; // (steps: the quickest route street by street, for the police)
    let from = a.node, routeLen = 0;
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
    return {
      start: a, // Start/Finish Landmark
      turn, // Turnaround Landmark
      fin: a, // (kept as an alias for police / HUD code that reads course.fin)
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
      legs,
      total: legs.reduce((s, v) => s + v, 0),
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

  stop() {
    // quitting mid-race is a DNF: it goes into the window and ends the streak
    if (this.active && (this.state === 'grid' || this.state === 'race')) this.recordResult('dnf');
    this.active = false;
    this.state = 'idle';
    this.clearRace();
    this.input.throttleLock = false;
    this.calm();
    this.hud.showNos(false);
    this.hud.toast(null);
    this.hud.card(null);
    this.hud.setMission(null);
    this.hud.hideRouteMap();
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
    if (this.gate) { this.scene.remove(this.gate); this.gate.geometry.dispose(); this.gate = null; }
    for (const c of this.checks) {
      if (!c.mesh) continue;
      this.scene.remove(c.mesh);
      c.mesh.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
    }
    this.checks = [];
  }

  /** New race (optionally a given start / finish by label, for testing). */
  setupRace(force = null) {
    this.clearRace();
    this._dist = new Map();
    const course = this.pickCourse(force);
    if (!course) { this.state = 'done'; this.next = 0.5; return; }
    this.course = course;
    const { start, fin, turn } = course;
    const at = fin.at ?? fin.node; // where the finish line really is (back at the Start/Finish landmark)
    const dist = course.goals[0].dist; // (the grid faces the turnaround landmark)
    const T = this.traffic;
    // grid candidates: each street out of the start junction long enough for the grid — or, where the first
    // street is only a short link (to the far carriageway of a boulevard), the street that carries on from it
    const ok = (q) => !q.edge.closed && dist[q.to] != null;
    const opts = [];
    for (const q of T.outAll[start.node.id] ?? []) {
      if (!ok(q)) continue;
      if (q.edge.len > 40) { opts.push({ o: q, from: start.node, cost: q.edge.len + dist[q.to] }); continue; }
      for (const q2 of T.outAll[q.to] ?? []) if (ok(q2) && q2.to !== start.node.id && q2.edge.len > 40) opts.push({ o: q2, from: this.map.nodes[q.to], cost: q.edge.len + q2.edge.len + dist[q2.to] });
    }
    if (!opts.length) { this.state = 'done'; this.next = 0.5; return; }
    // of those about as short as the best route, start on the one that faces the checkpoint (so the grid isn't
    // pointing away from the objective with everyone turning round at GO)
    const best = Math.min(...opts.map((c) => c.cost));
    const bx = course.goals[0].node.x - start.node.x, bz = course.goals[0].node.z - start.node.z, bl = Math.hypot(bx, bz) || 1;
    const facing = (c) => {
      const path = T.lanePath(c.o.edge, c.o.dir, 0);
      path.sample(Math.min(path.length, 40), _p);
      const dx = _p.x - start.node.x, dz = _p.z - start.node.z, l = Math.hypot(dx, dz) || 1;
      return (dx * bx + dz * bz) / (l * bl);
    };
    const near = opts.filter((c) => c.cost <= best * 1.15 + 60);
    near.sort((a, b) => facing(b) - facing(a) || a.cost - b.cost);
    const o = near[0].o, lanes = T.lanesFor(o.edge).length, s0 = (near[0].from.clear ?? 8) + 6;
    const slots = lanes >= 2
      ? [[0, s0 + 9], [1, s0 + 9], [0, s0], [1, s0]] // two rows of two, the player front left
      : [[0, s0 + 24], [0, s0 + 16], [0, s0 + 8], [0, s0]];
    const [pl, ps] = slots[0];
    T.lanePath(o.edge, o.dir, pl).sample(ps, _p);
    this.player.reset(_p.x, _p.z, Math.atan2(_p.dx, _p.dz));
    this.player.vel.set(0, 0);
    this.lastRace = [start.node, turn.node, ...(fin.at ? [fin.at] : [])];
    const lastGoal = course.goals.length - 1;
    this.goal = { node: fin.node, dist: course.goals[lastGoal].dist, at, finale: fin.at ? this.finale(fin.node, fin.at) : null };
    this.goals = course.goals.map((g, i) => (i === lastGoal ? { ...g, finale: this.goal.finale } : { ...g }));
    this.checks = course.checks.map((c) => this.buildCheck(c));
    const L = (this.lv = level(this.heat())); // (the rank sets the field's pace: no session streak any more)
    this.rivals = RIVALS.map((r, i) => {
      const pet = PERSONAS[r.persona];
      const car = T.addRacer({ ...r, cruise: Math.min(RIVAL_MAX, r.cruise + L.cruise), accel: r.accel + L.accel, turnV: r.turnV + L.turn, wander: pet.wander * L.wander, edge: o.edge, dir: o.dir, lane: slots[i + 1][0], s: slots[i + 1][1], goal: this.goals[0] });
      car.leg = 0;
      car.name = r.name; // (BLUE, RED, GREEN: the name on the result card's finishing order)
      car.persona = r.persona; // (its colour's personality: Technician, Bruiser, Wildcard)
      car.style = pet;
      return car;
    });
    for (const r of this.rivals) {
      r.fullAccel = r.accel; // (the bottom rank's soft launch eases them up to it)
      r.baseWander = r.wander;
      // off the grid and off the lanes at GO, with its own personality and the course's ideal line to bend onto
      this.pilot.attach(r, (c) => this.aim(c), { style: r.style, spline: (x, z, ahead) => this.linePoint(r, x, z, ahead) });
    }
    this.launching = L.launch > 0;
    // clear ordinary traffic off the grid and round the wide turnaround loop
    for (const c of T.cars) {
      if (c.agile || !c.path) continue;
      if (Math.hypot(c.pos.x - _p.x, c.pos.z - _p.z) < 70) T.spawnNear(c, _p.x, _p.z, 120, 220);
      else if (Math.hypot(c.pos.x - turn.node.x, c.pos.z - turn.node.z) < TURN.clearR) T.spawnNear(c, _p.x, _p.z, 120, 220);
    }
    this.rig?.snap(this.player);
    this.buildGate(this.junctionBox(fin.node));
    this.label = `${start.label} · out and back to ${turn.label}`;
    const rank = this.rank(), streak = this.current();
    // the start/finish paddock: rank-scaled crowd and parked cars at the Start/Finish landmark
    this.paddock.build({ startNode: start.node, grid: { edge: o.edge, dir: o.dir, s0, from: near[0].from }, finishBox: this.box, rank });
    // the police: stationed along the course by rank (where, is for the player to find out)
    this.police.setup(course, rank);
    this.hud.toast(`#${rank} IN CHICAGO${streak ? ` · STREAK ${streak}` : ''}: ${this.label}`, 3600, 'dispatch');
    // a full NOS bottle (held keys don't fire it on the grid)
    this.extras = { drift: 0, exit: 0, draft: false, nos: 0, nosUsed: false, nosHeld: true, clock: 0, lastHit: -9, lastSpin: -99 };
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
    this.position = 1; // on the grid: the front row, the player's slot first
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
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(1, r - band * 0.35), r + band * 0.65, wide ? 72 : 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#39d6ff', transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    g.add(ring);
    const postGeo = new THREE.BoxGeometry(wide ? 0.6 : 0.45, wide ? 4.0 : 3.4, wide ? 0.6 : 0.45);
    const postMat = new THREE.MeshBasicMaterial({ color: '#39d6ff' });
    if (wide) { // lit posts round the wide loop rim, standing clear of the carriageway
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(Math.cos(a) * r, 2.0, Math.sin(a) * r);
        g.add(post);
      }
    } else for (const sa of [-1, 1]) for (const sl of [-1, 1]) {
      const a = sa * box.hx, l = sl * box.hz;
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(a * box.uz + l * box.ux, 1.7, -a * box.ux + l * box.uz); // (the box's own frame)
      g.add(post);
    }
    g.position.set(box.x, groundAt(box.x, box.z) + 0.08, box.z);
    this.scene.add(g);
    return { label: spot.label, mark: spot.mark, node: spot.node, box, mesh: g, ring, posts: postGeo, postMat, passed: false };
  }

  /**
   * The finish: a checkered box with glowing checkered posts on its four corners — the posts stand out on the
   * sidewalk corners and the checks run right out to them (across each street mouth, from post to post).
   */
  buildGate({ x: gx, z: gz, y: gy, ux, uz, hx: bx, hz: bz }) {
    const sq = 1.6, hx = bx + POST_OUT, hz = bz + POST_OUT;
    const pb = new PartBuilder();
    const nx = Math.max(4, Math.round((hx * 2) / sq)), nz = Math.max(4, Math.round((hz * 2) / sq));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      pb.box(-hx + (i + 0.5) * ((hx * 2) / nx), 0.035, -hz + (j + 0.5) * ((hz * 2) / nz), (hx * 2) / nx, 0.05, (hz * 2) / nz, (i + j) % 2 ? '#f4f4f0' : '#1d1d24');
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { // corner posts, on the checks' corners
      const x = sx * hx, z = sz * hz;
      for (let k = 0; k < 5; k++) pb.box(x, 0.5 + k * 0.95, z, 0.7, 0.95, 0.7, k % 2 ? '#f4f4f0' : '#1d1d24');
      pb.box(x, 5.2, z, 0.9, 0.5, 0.9, '#ffe14a', LAMP.sign); // glowing cap
    }
    const mesh = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
    mesh.name = 'race-finish';
    mesh.position.set(gx, groundAt(gx, gz) + gy, gz);
    mesh.rotation.y = Math.atan2(ux, uz);
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.gate = mesh;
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
        for (const r of this.rivals) { r.hold = false; r.speed = this.launching ? 0 : 2; }
        this.launch();
        this.paddock?.cheer(PADDOCK.cheerLaunch); // the crowd erupts off the line
      }
      this.pulseChecks();
      this.showPlace();
      return;
    }
    if (this.state === 'race' || this.state === 'done') {
      if (this.state === 'race') { this.elapsed += dt; this.launch(); }
      if (this.state === 'race') this.passChecks();
      if (this.state === 'race') this.clearTurnTraffic(dt);
      // rivals through the turnaround loop: flip from the outbound leg to the return leg
      for (const r of this.rivals) {
        if (!r.path || r.finished || r.leg >= this.goals.length - 1) continue;
        const g = this.goals[r.leg];
        const gateR = r.leg === 0 ? TURN.zoneR : CP_R;
        if (Math.hypot(r.pos.x - g.node.x, r.pos.z - g.node.z) < gateR) {
          r.leg++; r.goal = this.goals[r.leg];
          if (r.ai) { r.ai.splS = null; r.ai.splLeg = r.leg; r.ai.tgKey = null; r.ai.bestT = Infinity; r.ai.progT = 0; }
        }
      }
      // finishers
      for (const r of this.rivals) { // (over the line only on the last/return leg)
        if (r.finished || !r.path || (r.leg ?? 0) < this.goals.length - 1 || !this.inBox(r.pos.x, r.pos.z)) continue;
        r.rollOn = this.rollOn(r);
        r.finished = true;
        this.finishers.push(r);
        this.paddock?.cheer(PADDOCK.cheerFinish);
      }
      if (this.state === 'race') { this.raceExtras(dt); this.takeHits(); }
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
      // positions and the leash on the field
      if ((this.rankClock -= dt) <= 0) {
        this.rankClock = RANK_T;
        // Out-and-back progress: every car's remaining road distance to the finish, counting the full return
        // leg while it is still outbound. Comparing one total per car keeps forward/reverse progress honest
        // whichever leg either car is on (and the same numbers drive the leash and the running order).
        const pLeg = this.playerLeg();
        const playerRem = this.remainingFor(pLeg, P.pos.x, P.pos.z);
        const field = [
          { who: 'player', leg: pLeg, remaining: playerRem },
          ...this.rivals.map((r) => ({
            who: r,
            leg: r.leg ?? 0,
            remaining: r.path ? this.remainingFor(r.leg ?? 0, r.pos.x, r.pos.z) : Infinity,
          })),
        ];
        // the leash (tow-rope.js), on each car's remaining distance to the finish and the straight-line
        // distance from you: delta > 0 means the rival is nearer the finish than you, so it is ahead
        const lv = this.lv, PV = Math.max(0, Math.abs(P.speed));
        const aheadSpec = { ...TOW.ahead, pace: Math.max(0.88, TOW.ahead.pace - lv.push * 0.004) }; // (a streak trims the help)
        const leaderSpec = { ...TOW.leader, pace: Math.max(0.9, TOW.leader.pace - lv.push * 0.004) };
        const rearSpec = { ...TOW.rival, farPace: Math.min(1.35, TOW.rival.farPace + lv.push * 0.01) };
        // the front-runner: the rival nearest the gate the player is running to. It gets the looser forward leash,
        // so there is always a clear leader in sight to hunt down
        let leader = null, leadBest = Infinity;
        for (const f of field) if (f.who !== 'player' && !f.who.finished && f.remaining < leadBest) { leadBest = f.remaining; leader = f.who; }
        for (const f of field) if (f.who !== 'player' && !f.who.finished) {
          const w = f.who;
          const dist = Math.hypot(w.pos.x - P.pos.x, w.pos.z - P.pos.z); // (world distance: shortcuts and all)
          const delta = playerRem - f.remaining; // > 0: it is nearer the finish than you, so it is ahead
          const seen = this.traffic.sight?.sees(w.pos.x, w.pos.z, { r: 3 }) ?? true;
          // a rival that just hit traffic, a wall or a roadblock: its catch-up pauses for a few seconds
          this.tow.watch(w, w.knock ? Math.hypot(w.knock.vx, w.knock.vz) : Math.abs(w.speed ?? 0), RANK_T);
          const ahead = delta > 0;
          // world distance and the road-distance gap, whichever is the bigger trail: a cut down a one-way street
          // reads as the trail it is, not as a rival glued to your bumper
          const trail = Math.max(-delta, 0, dist);
          let mul, bias = 0; // bias: how far out of shot and behind it is (onto the line, through slow traffic)
          if (ahead) {
            // ahead: eased down to 0.92× your own speed from 25 m to 32 m up the road (0.95× for the front-runner,
            // on its 40 m leash), and given no boost on top — it can only break away as fast as you let it
            mul = this.tow.lead(w, delta, w === leader ? leaderSpec : aheadSpec, RANK_T);
          } else {
            // behind: the tow-rope. Pressed gently from 8 m, blended to 1.05× by 28 m, pulled at up to 1.3× past it
            mul = this.tow.rear(w, trail, rearSpec, RANK_T);
            bias = seen ? 0 : smoothstep(TOW.rival.near, TOW.rival.max, trail);
          }
          w.bandMul = mul; // (eased in tow-rope.js: the pace never jumps)
          const ref = Math.max(PV, w.base * (ahead ? 0.6 : 0.45)); // (a stopped player never stops the field)
          // a rival behind is allowed past your own top speed to close on you — a touch in shot, more out of shot;
          // a rival ahead is held down by its own multiplier (0.92× of your speed), so it can't break away
          const cap = (P.phys?.maxSpeed ?? RIVAL_MAX) * (seen ? BAND.nearCap : BAND.camCap);
          w.cruise = Math.max(12, Math.min(cap, ref * mul));
          w.speedMul = Math.max(0.85, Math.min(1.45, w.cruise / Math.max(8, w.base))); // (ai-pilot scales handling by it)
          w.turnV = w.baseTurn + Math.max(0, mul - 1) * BAND.turnShare; // quicker through the corners behind
          w.wander = mul > 1.02 ? 0 : w.baseWander ?? w.wander; // behind, it takes the best line every time
          if (!this.launching) w.accel = w.fullAccel * (mul > 1 ? 1 + (mul - 1) * BAND.accelShare : 1); // (no boost, no NOS, while ahead)
          if (w.ai) {
            // out of shot and behind: onto the ideal line, and blind to slow traffic. Far behind IN shot it leans
            // on slow traffic as well (shoving it aside rather than queueing a block back behind it)
            w.ai.trafficRelief = seen ? BAND.nearRelief * smoothstep(rearSpec.max, rearSpec.max + 40, trail) : bias * BAND.relief;
            w.ai.lineBias = (w.ai.lineBase ?? 0) + bias * BAND.lineBias;
            // a long way back and out of shot (a one-way cut you took): its wayfinder may ignore the one-way
            // signs until it is back close (or back in shot), so it is never trapped in a multi-block detour
            w.ai.bypass = this.tow.bypassOn(w, trail, seen) ? 1 : 0;
          }
        }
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
    this.hud.setMission({ timer: next, tank: ORD(this.playerPlace || this.position || 1).toUpperCase(), place: true, stack: !!next });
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
      c.postMat.color.set('#3ddc84');
      c.ring.material.opacity = 0.16;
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
    const next = this.nextCheck(), pulse = 0.38 + 0.22 * Math.sin(performance.now() / 220);
    for (const c of this.checks) {
      if (c.passed) {
        c.ring.material.color.set('#3ddc84');
        c.postMat.color.set('#3ddc84');
        c.ring.material.opacity = 0.16;
      } else if (c === next) {
        c.ring.material.color.set('#39d6ff');
        c.postMat.color.set('#39d6ff');
        c.ring.material.opacity = pulse;
      } else {
        c.ring.material.opacity = 0.12;
      }
    }
  }

  /** The finish for the minimap: a faded checkered dot, on the maps the whole race (null once it's over). */
  finishMark() {
    if (!this.active || !this.goal || this.state === 'done') return null;
    return { x: this.goal.at.x, z: this.goal.at.z };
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

  /**
   * The bottom rank's launch: for the first few seconds after GO each rival accelerates at a share of what the
   * player's own car manages at the rival's speed (its power curve, rolling resistance and drag), then
   * eases up to its full pace — so they can't out-drag you off the line.
   */
  launch() {
    if (!this.launching) return;
    const k = this.lv.launch, P = this.player.phys ?? PHYS;
    const f = smoothstep(LAUNCH_T, LAUNCH_T + LAUNCH_FADE, this.elapsed);
    for (const r of this.rivals) {
      const v = Math.max(0, r.speed);
      const you = P.accel * Math.max(0, 1 - (v / P.maxSpeed) ** 2) - P.rolling - P.drag * v * v;
      const soft = Math.max(1.5, k * you); // (never quite nothing: a rival still creeps on at your top speed)
      r.accel = soft + (r.fullAccel - soft) * f;
    }
    if (f >= 1) this.launching = false;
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

  /**
   * A knock on the way round costs control (this frame's `player.impact`, the closing speed of the worst hit):
   *   • under 15 mph — nothing, so a scrape costs you no control at all;
   *   • 15–65 mph — the tail steps out and the tyres let go a moment: a fishtail you can gather up;
   *   • over 65 mph — a fishtail, and one hit in ten spins the car right out the way it pushed it, with at
   *     least `spinGap` s before the next spin-out is possible.
   * One knock at a time: `cooldown` before the next can take the car.
   */
  takeHits() {
    const P = this.player, X = this.extras, imp = P.impact;
    if (!(imp >= HIT.floor) || X.clock - X.lastHit < HIT.cooldown) return;
    X.lastHit = X.clock;
    const dir = P.hitDir ?? (Math.random() < 0.5 ? -1 : 1); // (no side known: either way)
    const huge = imp >= HIT.huge;
    if (huge && X.clock - X.lastSpin >= HIT.spinGap && Math.random() < HIT.spin) {
      X.lastSpin = X.clock;
      P.spinOut?.(dir, HIT.spinT);
      this.rig?.addShake?.(1.1);
      return;
    }
    P.kick?.(dir, huge ? HIT.big : HIT.tail);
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
    let c = null;
    try { c = JSON.parse(localStorage.getItem(CAREER_KEY)); } catch { /* private mode */ }
    if (!c || typeof c !== 'object') c = this.carriedOver();
    this._career = {
      recentResults: Array.isArray(c.recentResults) ? c.recentResults.slice(-RANK.window) : [],
      currentStreak: Math.max(0, Number(c.currentStreak) || 0),
      bestStreak: Math.max(0, Number(c.bestStreak) || 0),
    };
    this._career.bestStreak = Math.max(this._career.bestStreak, this._career.currentStreak);
    return this._career;
  }

  /** A career from the two old streak keys (before the ranking, only the streaks were kept). */
  carriedOver() {
    const read = (key) => { try { return Math.max(0, Number(localStorage.getItem(key)) || 0); } catch { return 0; } };
    const currentStreak = read(OLD_CURRENT_KEY);
    return { recentResults: [], currentStreak, bestStreak: Math.max(read(OLD_BEST_KEY), currentStreak) };
  }

  saveCareer() {
    try { localStorage.setItem(CAREER_KEY, JSON.stringify(this.career())); } catch { /* private mode: this visit only */ }
  }

  /** The rolling window's points (0–100): how the last 10 finishes add up. */
  rankPoints() {
    return windowPoints(this.career().recentResults);
  }

  /** Chicago Rank: #25 at 0 pts, #1 in Chicago at 100 pts. */
  rank() {
    return rankFor(this.rankPoints());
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
    this._career = { recentResults: [], currentStreak: 0, bestStreak: 0 };
    try {
      localStorage.removeItem(CAREER_KEY);
      localStorage.removeItem(OLD_BEST_KEY);
      localStorage.removeItem(OLD_CURRENT_KEY);
    } catch { /* private mode */ }
    return this._career;
  }

  /** The Mode Select card's lines: the current Chicago Rank and the all-time best streak. */
  bestLine() {
    return `#${this.rank()} IN CHICAGO\nBEST STREAK: ${this.best()}`;
  }

  /** The finishing order by name: the player and the three named rivals (the player last if still out). */
  leaderboard() {
    const fin = this.finishers ?? [];
    const names = fin.map((f) => (f === 'player' ? 'YOU' : f.name ?? 'RIVAL'));
    // (the ones still out: the smallest remaining out-and-back distance to the finish first)
    const out = (this.rivals ?? []).filter((r) => !fin.includes(r))
      .sort((a, b) => this.remainingFor(a.leg ?? 0, a.pos.x, a.pos.z) - this.remainingFor(b.leg ?? 0, b.pos.x, b.pos.z));
    for (const r of out) names.push(r.name ?? 'RIVAL');
    if (!fin.includes('player')) names.push('YOU');
    return names.map((name, i) => ({ place: i + 1, name }));
  }

  /**
   * The race goes into the career: the window, the streak and the rank. One card says how it went (no banner
   * as well): the place, the new rank with the places gained or lost, the streak, and the named rivals behind
   * it on the finishing order.
   */
  endRace(place) {
    this.calm();
    this.hud.showNos(false);
    const r = this.recordResult(place === 'busted' ? 'busted' : place);
    const busted = place === 'busted', win = place === 1;
    const arrow = r.delta > 0 ? `▲ +${r.delta}` : r.delta < 0 ? `▼ ${r.delta}` : '–';
    const head = win ? `WIN · STREAK ${r.streak}` : busted ? 'BUSTED' : `${ORD(place).toUpperCase()} PLACE`;
    this.hud.card(head, [
      `#${r.rank} IN CHICAGO  ${arrow}`,
      `STREAK ${r.streak} · BEST STREAK ${r.best}`,
      ...(win && r.streak > 1 && r.streak === r.best ? ['NEW BEST STREAK!'] : []),
      ...(!win && r.was ? [`STREAK LOST AT ${r.was}`] : []),
      ...this.leaderboard().map((row) => `${ORD(row.place).toUpperCase()}  ${row.name}`),
    ], 7000);
    // the police come out (or come back) at #15: the word is out before the next race
    if (policeFor(r.rank).stations && !policeFor(r.before).stations) this.alertDue = true;
  }

  /** Where a rival's driver heads (ai-pilot.js): the turnaround loop on leg 0, then the start/finish gate. */
  aim(r) {
    const last = this.goals.length - 1, leg = Math.min(r.leg ?? 0, last), g = this.goals[leg];
    const at = leg === last ? this.goal.at : g.node;
    return { x: at.x, z: at.z, dist: g.dist };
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
