// pipe-spill.js — a rare dynamic city event, the flatbed's cousin of the crane's pipe drop (crane-drop.js): a
// flatbed truck loaded with steel pipes stands slewed across a smaller street — the end nearest you at the kerb,
// angling away across the lanes, as if it was pulling out (or had swung in) — and just as you come up the block
// its load goes: the straps snap, the stakes on its open side fold down, and 9–12 lengths of pipe come off toward
// you, top row first.
//
// It's live rigid-body physics (pipe-physics.js), stepped every frame: each pipe gets its own shove, lift, slide
// and spin, then bounces, rolls, crosses the others and piles up — and meets whatever is there: the kerbs and
// sidewalks wherever they are, buildings, lamp posts and signal poles (they stand; the pipes bounce off), the
// truck, parked cars (woken so they can be shoved), the traffic (knocked loose) and the player's car (shoved by a
// rolling pipe; a hit at speed is a crash; a car can push a pipe, by their masses). The truck is solid like a
// wall, and grips a car pushed into it rather than letting it slide by. Ordinary traffic on the street brakes
// for a band over the truck and the pipes on it (re-measured as they roll), both ways. It all packs away once
// you've driven well clear and none of it is in shot.
//
// Where: the sanitation truck's streets (ambient.js smallStreet): three lanes at most in all (a one-way that is
// half of a divided avenue counts both halves), wide enough to get by a truck; a real kerb with a sidewalk
// behind it, never beside curb parking on the truck's side of the street, never on a bridge, a deck, a ramp or a
// Lower Wacker level, inside the block and clear of the boundary freight line. The kerbs are found on the slab
// itself, and the truck's slew set from the street's width so it leaves about a lane (TRUCK_GAP) beside its far
// end for the pipes.
//
// When: like the crane's drop, a memoryless rate (an exponential gap, mean MEAN_GAP s of play, never in the first
// MIN_GAP) and only in Free Drive or on a live mission leg; never while the crane's drop is out (nor it while this
// is). When a mode guides the player, the site is taken on the GPS line; otherwise on the street the car is
// heading down. A site the camera can't see yet (round the corner) is preferred. Preview: ?spill=1 spills one
// about four seconds after the first eligible block comes into view; ?spillGap=30 sets the gap in seconds.
import * as THREE from 'three';
import { PartBuilder, LAMP } from './car.js';
import { vehicleMaterial } from './materials.js';
import { SLAB_H } from './mapData.js';
import { groundAt } from './terrain.js';
import { Polyline } from './path.js';
import { beam, geo, person, pickSkin } from './easter-eggs.js';
import { BOUNDARY_CLEAR } from './traffic.js';
import { logEvent } from './event-log.js';
import { pipeGeom, PIPE_R } from './crane-drop.js';
import { PipeSim, PIPE_CELL } from './pipe-physics.js';

const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const FORCED = params.get('spill') === '1';
const GAP_ARG = Number.parseFloat(params.get('spillGap') ?? '');
const TEST_GAP = Number.isFinite(GAP_ARG) && GAP_ARG > 0 ? GAP_ARG : params.has('spillGap') ? 30 : 0;

const MEAN_GAP = 300; // s of play between spills: 5 min on average, drawn from an exponential
const MIN_GAP = 60; // s: never in the first minute of play, nor straight after the last one
const TRUCK_L = 11.8, TRUCK_W = 2.55; // m: the flatbed, bumper to under-ride bar (local +z forward, the cab at the front)
const DECK = 1.45, BUNK = 1.55; // m: the bed's floor, and the top of the timber bunks the load rests on
const DECK_Z0 = -5.7, DECK_Z1 = 2.95; // m: the bed's rear end and the headache rack behind the cab
const PIPES = [9, 12]; // lengths of pipe in a load, fewest and most
const LENGTH = [6.4, 8.2]; // m: each length's own length (the crane's 600 mm steel main)
// the load in rows, bottom up, for each count: they nest in the grooves of the row under them
const LOADS = { 9: [4, 3, 2], 10: [4, 3, 2, 1], 11: [4, 3, 4], 12: [4, 3, 4, 1] }; // (a row of four on three: held by the stakes)
const CAR_MASS = 0.67; // a sedan's mass in lengths of pipe (a length weighs about one and a half sedans)
const TOPS = { car: 1.45, van: 2.3, bus: 3.0, tourbus: 3.0, fire: 2.8, garbage: 3.2, ambulance: 2.8, plow: 2.8, dumpster: 1.35 }; // m: roof heights
const TRUCK_GAP = 2.8; // m of carriageway the slewed truck leaves beside its tail (the pipes fill it)
const NOSE_GAP = 0.5; // m from its nose corner to the kerb
const SLEW = [9, 42]; // degrees: the least and most it stands across the street
const MAX_WIDE = 14; // m kerb to kerb: a street wider than this is let be (one load won't reach across it)
const REACH = 14; // m along the street either side of the truck that the site needs (the spill's room)
const SPOT_EVERY = 22; // m between sites along one block
const BAY_GAP = 3; // m clear of curb parking (on the truck's side) beyond the site, like the garbage truck
const VIEW = [34, 100]; // m ahead of the player: the nearest and furthest a site is taken at
const SPILL = 1.2, LEAD = 0.5; // s: the pipes coming down, and to spare
const SIGHT = 0.35, CORNER = 10, ON_ROUTE = 7; // (as the crane's: off the line of travel, round a corner, the GPS line)
const CLEAR = 250, CLEAR_BEHIND = 120; // m: drive this far off (or this far past it) and it packs up, out of shot
const SCAN = 0.1; // s between looks for a site
const HAZARD_BLINK = 1.1; // Hz

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E3 = new THREE.Euler(), P3 = new THREE.Vector3(), S3 = new THREE.Vector3();
const mat = (x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) => M.compose(P3.set(x, y, z), Q.setFromEuler(E3.set(rx, ry, rz, 'YXZ')), S3.set(sx, sy, sz));
const CYL10 = new THREE.CylinderGeometry(1, 1, 1, 10);
const PAINTS = ['#9aa3ad', '#8b949f', '#a7b0ba', '#929ba6', '#a2abb5', '#959ea9', '#a0a9b3', '#8f98a3'];
const rectRing = (x, z, yaw, hx, hz) => {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]);
};

/**
 * The flatbed (local +z forward, the street side of the bed at local x = S·W/2): a red day cab with a headache
 * rack behind it, a steel bed with a timber floor and bunks across it, stakes standing in the pockets along the
 * kerb side (the street side's are a separate part: they fold down when the load goes), a tandem rear axle, an
 * under-ride bar with red / white chevrons and the tail lamps. Unbadged.
 */
function flatbedBody(S) {
  const pb = new PartBuilder();
  const red = '#c23a36', redDeep = '#962a28', steel = '#8d929c', dark = '#2f3036', glass = '#2b3d4d', tyre = '#2b2c33';
  const wood = '#8f6c48', woodDark = '#6e5236', bed = '#4a4d55', W = TRUCK_W, zc = (DECK_Z0 + DECK_Z1) / 2, dl = DECK_Z1 - DECK_Z0;
  // chassis rails, the bed and its timber floor, rub rails along both sides
  pb.box(0, 0.95, -0.4, 1.05, 0.34, 10.9, dark);
  pb.box(0, DECK - 0.12, zc, W, 0.24, dl, bed);
  pb.box(0, DECK + 0.01, zc, W - 0.12, 0.03, dl - 0.1, wood);
  for (const s of [-1, 1]) {
    pb.box(s * (W / 2 - 0.02), DECK - 0.16, zc, 0.06, 0.3, dl, '#3b3e45');
    for (let z = DECK_Z0 + 0.5; z < DECK_Z1 - 0.2; z += 1.0) pb.box(s * (W / 2 + 0.01), DECK - 0.1, z, 0.05, 0.16, 0.14, '#33363c'); // stake pockets
  }
  for (const z of [-5.0, -2.75, -0.45, 1.95]) pb.box(0, (DECK + BUNK) / 2 + 0.01, z, W - 0.1, BUNK - DECK, 0.26, woodDark); // bunks
  // the stakes on the kerb side, still standing
  for (const z of STAKES) pb.box(-S * (W / 2 - 0.06), DECK + 0.55, z, 0.1, 1.1, 0.1, '#5d6068');
  // headache rack: two posts, a top rail and slats
  for (const s of [-1, 1]) pb.box(s * 1.1, 2.2, DECK_Z1 + 0.08, 0.14, 1.55, 0.14, steel);
  pb.box(0, 2.95, DECK_Z1 + 0.08, 2.36, 0.14, 0.16, steel);
  for (let y = 1.7; y < 2.9; y += 0.25) pb.box(0, y, DECK_Z1 + 0.08, 2.1, 0.05, 0.05, '#6f747e');
  // the cab: body, a darker lower front and bumper, windscreen and side glass, roof with marker lamps
  const cz = 4.45;
  pb.box(0, 1.95, cz, 2.45, 1.9, 2.5, red);
  pb.box(0, 1.15, cz + 0.25, 2.5, 0.55, 2.1, redDeep);
  pb.box(0, 2.45, cz + 1.26, 2.1, 0.95, 0.06, glass); // windscreen
  for (const s of [-1, 1]) {
    pb.box(s * 1.235, 2.4, cz + 0.4, 0.04, 0.85, 1.3, glass); // side window
    pb.box(s * 1.24, 1.75, cz + 0.4, 0.03, 0.05, 1.3, redDeep); // door seam
    pb.box(s * 0.85, 1.2, cz + 1.32, 0.46, 0.24, 0.08, '#fffbe6', LAMP.head); // headlight
    pb.box(s * 1.1, 1.22, cz + 1.31, 0.14, 0.24, 0.07, '#ff9a2a'); // turn signal
    pb.box(s * (W / 2 + 0.2), 2.7, cz + 1.05, 0.34, 0.05, 0.05, dark); // mirror arm
    pb.box(s * (W / 2 + 0.36), 2.45, cz + 1.05, 0.1, 0.55, 0.26, dark); // mirror
    pb.box(s * (W / 2 - 0.12), 0.55, cz - 0.55, 0.3, 0.12, 0.5, steel); // cab step
  }
  pb.box(0, 0.9, cz + 1.38, 2.55, 0.36, 0.2, steel); // bumper
  pb.box(0, 1.75, cz + 1.29, 1.4, 0.55, 0.05, '#5a5b61'); // grille
  for (let k = 0; k < 4; k++) pb.box(0, 1.55 + k * 0.13, cz + 1.315, 1.3, 0.04, 0.02, '#7c7e86');
  pb.box(0, 0.95, cz + 1.49, 0.42, 0.16, 0.02, '#f2f2ec'); // plate
  pb.box(0, 2.95, cz, 2.4, 0.12, 2.45, red); // roof
  for (let i = 0; i < 5; i++) pb.box(-0.8 + i * 0.4, 3.04, cz + 1.12, 0.14, 0.07, 0.08, '#ffb02e'); // roof marker lamps
  geo(pb, CYL10, mat(-S * 0.92, 0.95, 2.35, 0.32, 0.9, 0.32, 0, 0, Math.PI / 2), '#b9bdc6'); // fuel tank (kerb side)
  pb.box(S * 0.95, 0.95, 2.35, 0.5, 0.5, 0.7, dark); // battery box
  // wheels: the steer axle and a tandem rear, mudguards over the rear pair
  for (const z of [4.0, -2.75, -4.05]) for (const s of [-1, 1]) {
    pb.wheel(s * 1.0, 0.55, z, 0.55, 0.5, tyre);
    pb.box(s * 1.26, 0.55, z, 0.04, 0.5, 0.5, '#b9bdc6');
  }
  for (const s of [-1, 1]) pb.box(s * 1.05, 1.16, -3.4, 0.55, 0.06, 2.6, dark);
  // the back: under-ride bar in chevrons, tail lamps
  pb.box(0, 0.62, DECK_Z0 - 0.1, 2.3, 0.2, 0.12, dark);
  for (let k = 0; k < 6; k++) pb.box(-0.95 + k * 0.38, 0.62, DECK_Z0 - 0.17, 0.18, 0.18, 0.02, k % 2 ? '#d8323c' : '#f4f2ec');
  for (const s of [-1, 1]) {
    pb.box(s * 0.95, 1.12, DECK_Z0 - 0.04, 0.36, 0.18, 0.08, '#ff3046', LAMP.tail);
    pb.box(s * 1.2, 1.12, DECK_Z0 - 0.04, 0.12, 0.18, 0.08, '#ff9a2a');
  }
  return pb.build().geometry;
}
const STAKES = [-5.35, -3.55, -1.75, 0.05, 1.85, 2.75];

/** The stakes on the bed's open side, as a part hinged at the bed's edge (they fold down when the load goes). */
function streetStakes(S) {
  const pb = new PartBuilder();
  for (const z of STAKES) pb.box(-S * 0.06, 0.55, z, 0.1, 1.1, 0.1, '#5d6068');
  return pb.build().geometry;
}

/**
 * Three yellow ratchet straps over the load, cleat to cleat (up the sides, over the top row: `top` its top, `half`
 * its half-width); and, once they've gone, their ends hanging off the kerb side.
 */
function strapGeometry(S, snapped, top = BUNK + 2 * PIPE_R + Math.sqrt(3) * PIPE_R, half = 0.72) {
  const pb = new PartBuilder(), y = top, side = Math.max(DECK + 0.62, top - 0.45), yel = '#e8bf22';
  for (const z of [-4.3, -1.4, 1.5]) {
    if (snapped) { beam(pb, [-S * (TRUCK_W / 2 + 0.03), DECK, z], [-S * (TRUCK_W / 2 + 0.06), DECK - 0.85, z + 0.12], 0.05, yel); continue; }
    const k = -S * (TRUCK_W / 2 + 0.02), o = S * (TRUCK_W / 2 + 0.02);
    beam(pb, [k, DECK - 0.1, z], [k, side, z], 0.05, yel);
    beam(pb, [k, side, z], [-S * half, y + 0.02, z], 0.05, yel);
    if (half > 0.05) beam(pb, [-S * half, y + 0.02, z], [S * half, y + 0.02, z], 0.05, yel);
    beam(pb, [S * half, y + 0.02, z], [o, side, z], 0.05, yel);
    beam(pb, [o, side, z], [o, DECK - 0.1, z], 0.05, yel);
    pb.box(k, DECK + 0.25, z, 0.08, 0.16, 0.1, '#3a3b40'); // ratchet
  }
  return pb.build().geometry;
}

export class PipeSpill {
  constructor({ map, city, traffic, streetOk, canFire, routeOf, avoidOf, eventsOf } = {}, rng = Math.random) {
    this.map = map;
    this.city = city;
    this.traffic = traffic ?? null;
    this.streetOk = streetOk ?? (() => true); // the sanitation truck's streets (ambient.js smallStreet)
    this.canFire = canFire ?? null; // may the event fire now? (free drive, or driving to a live objective)
    this.routeOf = routeOf ?? null; // the mode's GPS line as [[x, z]…], or null when it guides nobody
    this.avoidOf = avoidOf ?? null; // zones to keep out of ([{ x, z, r }]): a race's gates, for one
    this.eventsOf = eventsOf ?? null; // the ambient events out now (markers), kept clear of
    this.rng = rng;
    this.group = new THREE.Group();
    this.group.name = 'pipe-spill';
    this.group.visible = false;
    this.hazard = new THREE.MeshBasicMaterial({ color: '#ffb02e', transparent: true, opacity: 1 });
    this.hazardGeo = new THREE.BoxGeometry(0.3, 0.16, 0.1);
    this.spots = this.traffic ? this.findSpots() : [];
    this.state = 'idle';
    this.cool = FORCED ? 4 : this.nextGap();
    this.scan = 0;
    this.clock = 0;
    this.forced = FORCED;
  }

  /** Seconds until the next spill: exponential, mean MEAN_GAP, never under MIN_GAP. */
  nextGap() {
    if (TEST_GAP) return TEST_GAP * (0.85 + this.rng() * 0.3);
    return Math.max(MIN_GAP, -Math.log(1 - this.rng()) * MEAN_GAP);
  }

  // --- sites ------------------------------------------------------------------------------------------------
  /**
   * Every place the flatbed could stand: on the sanitation truck's streets, a site every SPOT_EVERY m down each
   * block (with REACH m of street either side), against either kerb of a one-way and the right-hand kerb of
   * each way of a two-way street, facing the way that side's traffic runs.
   */
  findSpots() {
    const out = [], decks = this.city?.decks, nodes = this.map.nodes, a = {}, b = {};
    for (const d of this.traffic.directed) {
      const e = d.edge;
      if (e.minor || e.br || e.openBridge || e.prof || !e.ai || e.w < 6.5 || e.len < 2 * REACH + 16) continue;
      if ((e.lvl ?? 0) !== 0 || decks?.byEdge?.get(e)) continue; // not Lower Wacker, not up on a deck
      if (!this.streetOk(e)) continue;
      const pl = new Polyline((d.dir > 0 ? e.pts : e.pts.slice().reverse()).flat());
      const A = nodes[d.dir > 0 ? e.a : e.b], B = nodes[d.dir > 0 ? e.b : e.a];
      const s0 = (A?.clear ?? 8) + 4 + REACH, s1 = pl.length - (B?.clear ?? 8) - 4 - REACH;
      for (const side of e.one ? [1, -1] : [1]) {
        for (let s = s0; s <= s1 + 0.01; s += SPOT_EVERY) {
          pl.sample(s, a);
          // a straight bit of street: the truck and its spill are laid out on one line
          pl.sample(Math.max(0, s - REACH), b);
          const bx = b.dx, bz = b.dz;
          pl.sample(Math.min(pl.length, s + REACH), b);
          if (bx * a.dx + bz * a.dz < 0.995 || b.dx * a.dx + b.dz * a.dz < 0.995) continue;
          const rx = -a.dz * side, rz = a.dx * side; // out to the truck's kerb
          const fwd = side > 0 || e.one ? 1 : -1; // facing the way that side's traffic runs
          const sd = side * d.dir; // that kerb's side of the edge, in the edge's own point order (map.curbAt's)
          const walk = (this.map.curbAt?.(e, sd, a.x, a.z) ?? e.w / 2) + 1.4;
          if ((this.city.surface?.heightAt?.(a.x + rx * walk, a.z + rz * walk) ?? SLAB_H) < SLAB_H - 0.05) continue; // a real kerb
          if (this.map.freight?.wallDist?.(a.x, a.z) < BOUNDARY_CLEAR) continue;
          const spot = { edge: e, sd, cx: a.x, cz: a.z, fx: a.dx * fwd, fz: a.dz * fwd, rx, rz, w: e.w };
          if (this.bays(spot)) continue;
          this.pose(spot);
          if (!this.footClear(spot)) continue;
          out.push(spot);
        }
      }
    }
    return out;
  }

  /** Curb parking on the truck's side anywhere along the site, or within BAY_GAP of it? */
  bays(s) {
    if (!this.map.curbAt) return false;
    const reach = REACH + BAY_GAP;
    for (let t = -reach; t <= reach + 0.01; t += 2) {
      if (this.map.curbAt(s.edge, s.sd, s.cx + s.fx * t, s.cz + s.fz * t) > s.edge.w / 2 + 0.05) return true;
    }
    return false;
  }

  /**
   * The truck's pose at a site: slewed by `slew` across the street (wider streets, more), the end nearest the
   * player NOSE_GAP m off its kerb and the far end TRUCK_GAP m short of the far kerb — so it angles away from
   * them across the lanes, its open side toward them. `d`: +1 if the player comes along the site's facing (from
   * behind it: the truck was pulling out from the kerb, its nose swung out), −1 if they come the other way (it
   * had swung in, nose first). A car running into it slides along it out toward the pipes, not in to the kerb.
   * `kn`, `kf`: the near and far kerbs' offsets from the centreline (the map's width until the real ones are
   * found: environment). Sets x, z, yaw, slew and S (the bed's open side in the truck's own x).
   */
  pose(s, kn = s.w / 2, kf = s.w / 2, d = 1) {
    const R = Math.hypot(TRUCK_L, TRUCK_W), phi = Math.atan2(TRUCK_W, TRUCK_L);
    const E = kn + kf - NOSE_GAP - TRUCK_GAP; // how far across the street it reaches
    const deg = (Math.asin(Math.min(1, E / R)) - phi) * (180 / Math.PI);
    const slew = (Math.max(SLEW[0], Math.min(SLEW[1], deg)) * Math.PI) / 180;
    const c = Math.cos(slew), sn = Math.sin(slew);
    const v = kn - NOSE_GAP - (TRUCK_L / 2) * sn - (TRUCK_W / 2) * c; // centreline → its middle, toward its kerb
    s.slew = slew;
    s.x = s.cx + s.rx * v;
    s.z = s.cz + s.rz * v;
    const hx = s.fx * c - d * s.rx * sn, hz = s.fz * c - d * s.rz * sn; // heading: out from the kerb, or in to it
    s.yaw = Math.atan2(hx, hz);
    // its own x axis is (cos yaw, −sin yaw): the open side of the bed is the one away from the kerb
    s.S = Math.cos(s.yaw) * s.rx - Math.sin(s.yaw) * s.rz > 0 ? -1 : 1;
    return s;
  }

  /** Is the truck's footprint clear of every collider (lamp posts, the 'L' columns, hydrants …)? */
  footClear(s) {
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    for (let t = -TRUCK_L / 2 + TRUCK_W / 2; t <= TRUCK_L / 2 - TRUCK_W / 2 + 0.01; t += 1.0) {
      if (this.city.world.hits(s.x + fx * t, s.z + fz * t, TRUCK_W / 2 + 0.1)) return false;
    }
    return true;
  }

  // --- per frame --------------------------------------------------------------------------------------------
  /**
   * Every frame: look for a site and spill there; while it's out, run the pipes on (with the cars round them),
   * and pack it away once the player is well clear and none of it is in shot. Run after the player's car has
   * moved (main.js), so a pipe's shove lands this frame.
   */
  update(dt, player) {
    this.player = player;
    this.clock += dt;
    // keep a third of a second of travel: the line from there to here is the car's real direction
    this.headT = (this.headT ?? 0) + dt;
    if (!this.head || this.headT >= 0.33) {
      this.head = { x: player.pos.x, z: player.pos.z };
      this.headT = 0;
    }
    if (this.state === 'spilling' || this.state === 'settled') {
      this.hazard.opacity = (this.clock * HAZARD_BLINK) % 1 < 0.5 ? 1 : 0.15;
      this.age += dt;
      this.live(dt, player);
      const dx = this.x - player.pos.x, dz = this.z - player.pos.z, d = Math.hypot(dx, dz);
      const behind = dx * Math.sin(player.heading) + dz * Math.cos(player.heading) < 0;
      if ((d > CLEAR || (d > CLEAR_BEHIND && behind)) && !this.inShot()) this.clear();
      return;
    }
    if ((this.cool -= dt) > 0) return;
    if (!this.canFire?.()) return;
    if ((this.scan -= dt) > 0) return;
    this.scan = SCAN;
    const spot = this.pick(player);
    if (spot) this.start(spot);
  }

  /** Could the camera see any of it (the truck, the pile)? */
  inShot() {
    if (!this.sight) return false;
    if (this.sight.sees(this.x, this.z, { h: 3.5, r: 8 })) return true;
    for (const p of this.pipes ?? []) if (this.sight.sees(p.mesh.position.x, p.mesh.position.z, { h: 2, r: 4.5 })) return true;
    return false;
  }

  /** How far ahead the site should be at this speed: the pipes down a moment before the car arrives. */
  lead(v) {
    return Math.max(VIEW[0], Math.min(VIEW[1], v * (SPILL + LEAD)));
  }

  /**
   * The site the player is about to reach. The distance scales with speed; the line is taken over the last
   * third of a second of travel, so a car halfway round a corner still finds the street it is turning into.
   * Of the sites that fit, one the camera can't see yet (round the corner) is taken first.
   */
  pick(player) {
    const px = player.pos.x, pz = player.pos.z, v = Math.abs(player.speed ?? 0);
    let fx = Math.sin(player.heading), fz = Math.cos(player.heading);
    if (this.head) {
      const hx = px - this.head.x, hz = pz - this.head.z, hd = Math.hypot(hx, hz);
      if (hd > 1.5) { fx = hx / hd; fz = hz / hd; }
    }
    const zones = this.avoidOf?.() ?? null, events = this.eventsOf?.() ?? null;
    const ok = (s) => {
      if (s.edge.closed) return false; // (a parade or a pop-up has the street shut)
      for (const a of zones ?? []) if (Math.hypot(a.x - s.x, a.z - s.z) < a.r) return false;
      for (const m of events ?? []) if (Math.hypot(m.x - s.x, m.z - s.z) < 60) return false;
      return this.zoneClear(s);
    };
    const route = this.routeOf?.() ?? null;
    const found = route && route.length > 2 ? this.pickOnRoute(route, px, pz, v, ok) : this.pickAhead(px, pz, v, fx, fz, ok);
    return found;
  }

  /** A site on the GPS line ahead, measured along the road; one out of shot first. */
  pickOnRoute(route, px, pz, v, ok) {
    const n = route.length;
    let i0 = 0, bd = Infinity;
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(route[i][0] - px, route[i][1] - pz);
      if (d < bd) { bd = d; i0 = i; }
    }
    const lead = this.lead(v), lo = Math.max(VIEW[0], lead * 0.75), hi = lead * 1.5;
    let best = null, bestScore = Infinity, t = 0;
    for (let i = i0; i < n - 1; i++) {
      const ax = route[i][0], az = route[i][1], bx = route[i + 1][0], bz = route[i + 1][1];
      t += Math.hypot(bx - ax, bz - az);
      if (t > hi + 40) break;
      if (t < lo || t > hi || t / Math.max(v, 6) < SPILL + 0.2) continue;
      for (const s of this.spots) {
        const lat = Math.hypot(s.cx - bx, s.cz - bz);
        if (lat > ON_ROUTE) continue;
        const score = Math.abs(t - lead) + lat * 2 + (this.seen(s) ? 40 : 0);
        if (score < bestScore && ok(s)) { bestScore = score; best = { ...s, d: (bx - ax) * s.fx + (bz - az) * s.fz >= 0 ? 1 : -1 }; }
      }
    }
    return best;
  }

  /** The block the car's nose is pointed at (and the one it is already turning into); one out of shot first. */
  pickAhead(px, pz, v, fx, fz, ok) {
    const lead = this.lead(v), lo = Math.max(VIEW[0], lead * 0.82), hi = lead * 1.35;
    let best = null, bestScore = Infinity;
    for (const s of this.spots) {
      const dx = s.cx - px, dz = s.cz - pz, ahead = dx * fx + dz * fz;
      if (ahead < lo || ahead > hi) continue;
      if (ahead / Math.max(v, 6) < SPILL + 0.2) continue; // never on the car: it has to be a roadblock
      const lat = Math.abs(dx * fz - dz * fx);
      if (lat > ahead * SIGHT + CORNER) continue;
      const score = lat + (this.seen(s) ? 40 : 0);
      if (score < bestScore && ok(s)) { bestScore = score; best = { ...s, d: fx * s.fx + fz * s.fz >= 0 ? 1 : -1 }; }
    }
    return best;
  }

  seen(s) {
    return !!this.sight?.sees(s.x, s.z, { h: 3.5, r: 7 });
  }

  /** No traffic on the site (the truck's footprint and the street beside it, REACH m either way). */
  zoneClear(s) {
    for (const c of this.traffic?.cars ?? []) {
      if (!(c.path || c.parked)) continue;
      const dx = c.pos.x - s.cx, dz = c.pos.z - s.cz;
      if (Math.abs(dx * s.fx + dz * s.fz) < REACH + (c.half ?? 2.4) && Math.abs(dx * s.rx + dz * s.rz) < s.w / 2 + 1) return false;
    }
    return true;
  }

  // --- the spill --------------------------------------------------------------------------------------------
  /**
   * The ground round site `s` for the pipes — the surface's height over CELL m columns (terrain plus slab,
   * cached) — and the site's real kerbs, found on the slab every 1.5 m beside the truck (the map's width can
   * be a metre or so out), with the truck posed against them (s.kn, s.kf: the near and far kerbs' offsets from
   * the centreline). Null if the street is too wide or the truck won't stand there.
   */
  environment(s) {
    const surface = this.city.surface, cache = new Map(), C = PIPE_CELL;
    const raw = (ix, iz) => {
      const k = ix * 131072 + iz;
      let h = cache.get(k);
      if (h === undefined) { h = surface?.heightAt?.((ix + 0.5) * C, (iz + 0.5) * C) ?? 0; cache.set(k, h); }
      return h;
    };
    const slab = (x, z) => Math.min(raw(Math.floor(x / C), Math.floor(z / C)), SLAB_H);
    const height = (ix, iz) => groundAt((ix + 0.5) * C, (iz + 0.5) * C) + raw(ix, iz);
    // the kerb on one side (dir ±1 along r: +1 the truck's) beside centreline point (x, z): out in 0.4 m steps to
    // the slab, then halved down to a few cm; null where there's none in reach (a junction, a plaza)
    const kerbAt = (x, z, dir) => {
      for (let v = 1; v <= s.w / 2 + 5; v += 0.4) {
        if (slab(x + s.rx * dir * v, z + s.rz * dir * v) < SLAB_H - 0.05) continue;
        let lo = v - 0.4, hi = v;
        for (let k = 0; k < 4; k++) {
          const m = (lo + hi) / 2;
          if (slab(x + s.rx * dir * m, z + s.rz * dir * m) < SLAB_H - 0.05) lo = m; else hi = m;
        }
        return (lo + hi) / 2;
      }
      return null;
    };
    const near = [], far = [];
    for (let t = -8; t <= 8.01; t += 1.5) {
      const x = s.cx + s.fx * t, z = s.cz + s.fz * t, kn = kerbAt(x, z, 1), kf = kerbAt(x, z, -1);
      if (kn != null) near.push(kn);
      if (kf != null) far.push(kf);
    }
    if (near.length < 5 || far.length < 5) return null;
    s.kn = near.sort((a, b) => a - b)[near.length >> 1];
    s.kf = far.sort((a, b) => a - b)[far.length >> 1];
    if (s.kn + s.kf > MAX_WIDE) return null;
    this.pose(s, s.kn, s.kf, s.d ?? 1);
    if (!this.footClear(s)) return null;
    return { height };
  }

  /**
   * The load and its spill: 9–12 lengths of pipe (each its own length) stacked on the bed up to four rows high,
   * let go from the top down, each with its own shove off the open side (all of it comes off), a lift, a slide fore
   * or aft, a spin and the swing it takes as it drops clear; two or three flung right across the street, one or
   * two shot back off the end of the bed, four or five slewing round as they land — then it's all physics: they bounce, roll, cross, pile up and run into
   * whatever is there (pipe-physics.js).
   */
  makeSim(s, env) {
    const cos = Math.cos(s.yaw), sin = Math.sin(s.yaw), S = s.S, zc = (DECK_Z0 + DECK_Z1) / 2;
    // the truck's parts as boxes: the bed (down to the axles), the cab and rack, the stakes still standing
    const box = (lx, lz, hx, hz, y0, y1) => ({ x: s.x + lx * cos + lz * sin, z: s.z - lx * sin + lz * cos, c: cos, s: sin, hx, hz, y0, y1 });
    const gy = groundAt(s.x, s.z);
    const boxes = [
      box(0, zc, TRUCK_W / 2, (DECK_Z1 - DECK_Z0) / 2, gy + 0.25, gy + BUNK),
      box(0, (DECK_Z1 + TRUCK_L / 2) / 2, TRUCK_W / 2 - 0.02, (TRUCK_L / 2 - DECK_Z1) / 2, gy + 0.3, gy + 3.05),
      box(-S * (TRUCK_W / 2 - 0.06), zc, 0.06, (DECK_Z1 - DECK_Z0) / 2 - 0.1, gy + BUNK, gy + DECK + 1.1),
    ];
    const sim = new PipeSim({
      r: PIPE_R, height: env.height, world: this.city.world, boxes,
      filter: (it) => it !== this.truckCollider && !it.tag?.cut, // (the truck is its boxes; trench walls are below the street)
    });
    const r = this.rng, phi = s.yaw - Math.PI / 2, q = [0, Math.sin(phi / 2), 0, Math.cos(phi / 2)];
    const lx = (x) => [cos * x, -sin * x], lz = (z) => [sin * z, cos * z]; // the truck's own axes in the world
    const n = PIPES[0] + Math.floor(r() * (PIPES[1] - PIPES[0] + 1));
    const rows = LOADS[n], load = [];
    rows.forEach((k, row) => {
      for (let j = 0; j < k; j++) {
        const len = LENGTH[0] + r() * (LENGTH[1] - LENGTH[0]), slack = (DECK_Z1 - DECK_Z0 - len) / 2 - 0.1;
        load.push({
          across: (j - (k - 1) / 2) * 2 * PIPE_R, // (+: the open side)
          y: gy + BUNK + PIPE_R + row * Math.sqrt(3) * PIPE_R, fromTop: rows.length - 1 - row, len,
          oz: zc + (r() * 2 - 1) * Math.max(0, slack),
        });
      }
    });
    // their parts in it: one or two off the top thrown clear across the street (fliers), one shot back off the end
    // of the bed (the truck lurched as it pulled out), two or three that catch an end as they land and slew round
    const pickOf = (list, k) => { const out = []; list = list.slice(); while (out.length < k && list.length) out.push(list.splice((r() * list.length) | 0, 1)[0]); return out; };
    const fliers = pickOf(load.filter((p) => p.fromTop <= 1), 2 + (r() < 0.5 ? 1 : 0));
    const backs = pickOf(load.filter((p) => !fliers.includes(p)), 1 + (r() < 0.5 ? 1 : 0));
    const spinners = pickOf(load, 4 + ((r() * 2) | 0));
    sim.stackTop = BUNK + 2 * PIPE_R + (rows.length - 1) * Math.sqrt(3) * PIPE_R;
    sim.topHalf = (rows[rows.length - 1] - 1) * PIPE_R + 0.15;
    for (const p of load) {
      const [ax, az] = lx(S * p.across), [bx, bz] = lz(p.oz);
      // the shove: off the open side (the top ones and the open side's first, hardest), a lift, a slide fore or
      // aft, a yaw, the swing as it drops clear, the roll
      // (every one hard enough to clear the bed: the kerb side's have the whole bed to cross, so they go last)
      let out = 1.6 + r() * 2.8 + p.fromTop * 0.4 + (p.across * S < 0 ? 0.6 : 0), up = 0.3 + r() * 1.3, along = (r() - 0.4) * 2.8;
      let release = p.fromTop * 0.16 + (p.across * S < 0 ? 0.15 : 0) + r() * 0.35;
      if (fliers.includes(p)) { out = 4.6 + r() * 2.8; up = 1.4 + r() * 1.2; along = (r() - 0.5) * 2.0; release = p.fromTop * 0.1 + r() * 0.12; }
      if (backs.includes(p)) { out = 0.9 + r() * 1.2; up = 0.6 + r() * 0.7; along = -(3.5 + r() * 3.0); }
      const yaw = (r() - 0.5) * 1.4, tip = (r() < 0.5 ? -1 : 1) * (0.4 + r() * 1.4), roll = -out / PIPE_R * 0.5;
      const landSpin = spinners.includes(p) ? (r() < 0.5 ? -1 : 1) * (1.3 + r() * 1.1) : 0;
      const [vx1, vz1] = lx(S * out), [vx2, vz2] = lz(along), [wx, wz] = lz(roll * S);
      sim.add({ x: s.x + ax + bx, y: p.y, z: s.z + az + bz, q, len: p.len, release, v: [vx1 + vx2, up, vz1 + vz2], w: [wx, yaw, wz], tip, landSpin });
    }
    return sim;
  }

  /** The truck appears with its load at site `s`, and the load goes. */
  start(s) {
    const site = { ...s }, env = this.environment(site);
    const p = this.player?.pos, v = Math.abs(this.player?.speed ?? 0);
    const ahead = p ? Math.hypot(site.cx - p.x, site.cz - p.z) : Infinity;
    if (!env || !this.zoneClear(site) || ahead < Math.max(18, v * SPILL)) { this.cool = 1; return; } // look again in a moment
    s = site;
    this.spot = s;
    this.edge = s.edge;
    this.x = s.x;
    this.z = s.z;
    const gy = groundAt(s.x, s.z);
    // the truck, its straps, the stakes that fold, its hazards
    const root = new THREE.Group();
    root.name = 'pipe-spill-truck';
    root.position.set(s.x, gy, s.z);
    root.rotation.y = s.yaw;
    const body = new THREE.Mesh(flatbedBody(s.S), vehicleMaterial());
    body.castShadow = body.receiveShadow = true;
    const stakes = new THREE.Mesh(streetStakes(s.S), vehicleMaterial());
    stakes.castShadow = true;
    const hinge = new THREE.Group();
    hinge.position.set(s.S * TRUCK_W / 2, DECK, 0);
    hinge.add(stakes);
    root.add(body, hinge);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const m = new THREE.Mesh(this.hazardGeo, this.hazard);
      m.position.set(sx * (TRUCK_W / 2 - 0.3), sz > 0 ? 0.92 : 1.12, sz > 0 ? TRUCK_L / 2 + 0.01 : DECK_Z0 - 0.09);
      root.add(m);
    }
    this.truck = { root, hinge, geos: [body.geometry, stakes.geometry] };
    this.group.add(root);
    this.driver = this.driverAt(s); // out of the cab and on the sidewalk by it, a hand to their head
    // the truck is solid for the cars like a wall; the pipes meet everything through the physics
    this.truckCollider = this.city.world.addPolygon(rectRing(s.x, s.z, s.yaw, TRUCK_W / 2 + 0.05, TRUCK_L / 2 + 0.05), { roadblock: 'truck', grip: true });
    this.sim = this.makeSim(s, env);
    // the straps over the load as stacked
    const straps = new THREE.Mesh(strapGeometry(s.S, false, this.sim.stackTop, this.sim.topHalf), vehicleMaterial());
    const loose = new THREE.Mesh(strapGeometry(s.S, true), vehicleMaterial());
    loose.visible = false;
    root.add(straps, loose);
    Object.assign(this.truck, { straps, loose });
    this.truck.geos.push(straps.geometry, loose.geometry);
    this.pipes = this.sim.bodies.map((b, i) => {
      const mesh = new THREE.Mesh(pipeGeom(b.h * 2, PAINTS[i % PAINTS.length]), vehicleMaterial());
      mesh.name = `pipe-spill-pipe-${i}`;
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      return { mesh, b };
    });
    this.posePipes();
    this.group.visible = true;
    this.clanged = false;
    this.t = 0;
    this.age = 0;
    this.bandT = 0;
    this.band();
    this.state = 'spilling';
    this.audio?.sfx?.strapSnap?.(ahead);
    logEvent('spawn', 'spill', { street: s.edge.name, dist: ahead, x: Math.round(s.x), z: Math.round(s.z), pipes: this.pipes.length });
  }

  /** The driver on the sidewalk beside the cab, looking at the load, a hand to their head. */
  driverAt(s) {
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    const kerb = (this.map.curbAt?.(s.edge, s.sd, s.cx, s.cz) ?? s.w / 2) + 0.9;
    for (const a of [3.5, 1.0, 6.0, -2.0]) {
      const x = s.cx + s.rx * kerb + s.fx * a, z = s.cz + s.rz * kerb + s.fz * a;
      if ((this.city.surface?.heightAt?.(x, z) ?? 0) < SLAB_H - 0.02 || this.city.world.hits(x, z, 0.4)) continue;
      const coat = '#e8742a';
      const pb = person({ coat, legs: '#2c3446', cap: '#24324a', skin: pickSkin(), shoes: '#1c1c22', noArm: 1 });
      pb.box(0.31, 1.86, 0.06, 0.13, 0.5, 0.13, coat); // the arm up …
      pb.box(0.24, 2.12, 0.04, 0.12, 0.12, 0.12, '#c99a72'); // … the hand on their head
      for (const y of [1.25, 1.5]) pb.box(0, y, 0, 0.58, 0.05, 0.35, '#e8ebee'); // hi-vis bands
      const m = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
      m.castShadow = true;
      m.position.set(x, groundAt(x, z) + SLAB_H, z);
      m.rotation.y = Math.atan2(s.x - fx * 3 - x, s.z - fz * 3 - z); // facing the bed
      this.group.add(m);
      return m;
    }
    return null;
  }

  /** Every pipe's mesh where its body is. */
  posePipes() {
    for (const { mesh, b } of this.pipes) {
      mesh.position.set(b.x, b.y, b.z);
      mesh.quaternion.set(b.qx, b.qy, b.qz, b.qw);
    }
  }

  /**
   * The spill running: the stakes folding, the straps gone, the pipes stepped on with every car round them (the
   * player's and the traffic's), each car given what the pipes did to it; clangs as they hit; parked cars in the
   * way woken into the traffic so they can be shoved; the traffic's roadblock kept over the pile.
   */
  live(dt, player) {
    this.t += dt;
    const t = this.t, T = this.truck, sim = this.sim;
    T.hinge.rotation.z = -this.spot.S * Math.min(1.75, 1.75 * (t / 0.35) ** 2); // the open side's stakes fold down
    if (t > 0.02 && T.straps.visible) { T.straps.visible = false; T.loose.visible = true; }
    const cars = this.carsNear(player);
    sim.setCars(cars);
    if (!sim.resting || cars.some((c) => Math.hypot(c.vx, c.vz) > 0.5)) sim.advance(dt);
    this.applyCars(cars, player);
    this.posePipes();
    // the clangs: the first hard landing the big one, the rest smaller knocks
    const pl = player.pos;
    for (const k of sim.impacts) {
      const d = Math.hypot(k.x - pl.x, k.z - pl.z);
      if (!this.clanged && k.v > 3) { this.clanged = true; this.audio?.sfx?.pipeClang?.(d); }
      else if (this.clock - (this.lastKnock ?? -1) > 0.05) { this.lastKnock = this.clock; this.audio?.sfx?.pipeKnock?.(d); }
    }
    sim.impacts.length = 0;
    // a pipe rolling at a parked car: wake it, so it can be shoved instead of standing like a wall
    if ((this.wakeT = (this.wakeT ?? 0) - dt) <= 0) {
      this.wakeT = 0.2;
      for (const { b } of this.pipes) if (!b.sleep && !b.held && Math.hypot(b.vx, b.vz) > 1.5) this.city.parked?.wakeAround?.(b.x, b.z, b.h + 1);
    }
    if ((this.bandT -= dt) <= 0) { this.bandT = 0.5; this.band(); }
    if (this.state === 'spilling' && sim.resting) this.state = 'settled';
  }

  /**
   * The cars round the pile for the physics: the player's and every traffic car (moving, parked or knocked loose)
   * within reach, as bodies with their circles, roof height, velocity and mass (in pipes: CAR_MASS a sedan, a bus
   * five sedans, the player's car a sedan's worth). The garbage truck never moves.
   */
  carsNear(player) {
    const out = this._cars ?? (this._cars = []), pool = this._carPool ?? (this._carPool = []);
    out.length = 0;
    let n = 0;
    const take = () => pool[n] ?? (pool[n] = { circles: [] });
    const cx = this.x, cz = this.z, R2 = 45 * 45;
    if ((player.elev ?? 0) < 1.5 && (player.pos.x - cx) ** 2 + (player.pos.z - cz) ** 2 < R2) {
      const c = take(), fx = Math.sin(player.heading), fz = Math.cos(player.heading);
      c.ref = player; c.player = true;
      c.x = player.pos.x; c.z = player.pos.z; c.y0 = player.pos.y ?? groundAt(c.x, c.z); c.top = TOPS[player.kind] ?? TOPS.car;
      c.vx = player.vel.x; c.vz = player.vel.y;
      c.im = 1 / (CAR_MASS * ((player.phys?.mass ?? 0.4) / 0.4));
      c.circles.length = 0;
      for (const q of player.circles) c.circles.push({ x: player.pos.x + fx * q.off, z: player.pos.z + fz * q.off, r: q.r });
      out.push(c); n++;
    }
    const v = this._v ?? (this._v = {});
    for (const o of this.traffic?.cars ?? []) {
      if (!o.circles?.length || (o.elev ?? 0) > 1.5 || (o.pos.x - cx) ** 2 + (o.pos.z - cz) ** 2 > R2) continue;
      const c = take();
      this.traffic.velocityOf(o, v);
      c.ref = o; c.player = false;
      c.x = o.pos.x; c.z = o.pos.z; c.y0 = o.model.root.position.y; c.top = TOPS[o.kind] ?? TOPS.car;
      c.vx = v.x; c.vz = v.z;
      c.im = o.fixed ? 0 : 1 / (CAR_MASS * (o.mass ?? 1));
      c.circles.length = 0;
      for (const q of o.circles) c.circles.push({ x: q.x, z: q.z, r: q.r });
      out.push(c); n++;
    }
    return out;
  }

  /** What the pipes did to each car: the player's shoved and pushed clear (a hard one a crash); the traffic knocked. */
  applyCars(cars, player) {
    for (const c of cars) {
      const dv = Math.hypot(c.dvx, c.dvz), dp = Math.hypot(c.dpx, c.dpz);
      if (dv < 0.02 && dp < 0.002) continue;
      if (c.player) {
        player.vel.x += c.dvx; player.vel.y += c.dvz;
        player.pos.x += c.dpx; player.pos.z += c.dpz;
        if (c.hit > 1) player.impact = Math.max(player.impact ?? 0, c.hit);
        continue;
      }
      const o = c.ref;
      if (o.fixed) continue;
      if (dv > 0.1) this.traffic.impulse(o, c.dvx, c.dvz, c.hx ?? c.x, c.hz ?? c.z);
      if (o.knock) { o.knock.x += c.dpx; o.knock.z += c.dpz; }
    }
  }

  /**
   * The traffic's roadblock: one band across the carriageway over the stretch of the site's street the truck
   * and the pipes on it reach (re-measured as they roll), so the traffic there stops short of the pile both ways.
   */
  band() {
    const s = this.spot, q = this.traffic?.obstacles;
    if (!q) return;
    let u0 = Infinity, u1 = -Infinity;
    const lim = Math.max(s.kn, s.kf) + 1.5;
    const take = (x, z) => {
      const v = (x - s.cx) * s.rx + (z - s.cz) * s.rz;
      if (Math.abs(v) > lim) return;
      const u = (x - s.cx) * s.fx + (z - s.cz) * s.fz;
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
    };
    for (const [a, b] of rectRing(s.x, s.z, s.yaw, TRUCK_W / 2, TRUCK_L / 2)) take(a, b);
    for (const { b } of this.pipes) { take(b.x - b.ax * b.h, b.z - b.az * b.h); take(b.x + b.ax * b.h, b.z + b.az * b.h); }
    for (const o of this.obstacles ?? []) { const i = q.indexOf(o); if (i >= 0) q.splice(i, 1); }
    const um = (u0 + u1) / 2;
    this.obstacles = [{ x: s.cx + s.fx * um, z: s.cz + s.fz * um, ux: s.fx, uz: s.fz, hw: Math.max(s.kn, s.kf) + 0.5, hd: (u1 - u0) / 2 + PIPE_R + 0.4 }];
    q.push(...this.obstacles);
  }

  /** Where the spill is while it's out (for the radar and the ?events panel), else null. */
  marker() {
    return this.state === 'spilling' || this.state === 'settled' ? { kind: 'spill', x: this.x, z: this.z, street: this.edge?.name, age: this.age ?? 0 } : null;
  }

  /** Pack it all away: the truck, the pipes, the driver; the roadblock off. */
  clear() {
    if (this.state === 'spilling' || this.state === 'settled') logEvent('clear', 'spill', { street: this.edge?.name, age: Math.round(this.age ?? 0) });
    this.state = 'idle';
    this.cool = this.forced ? 20 : this.nextGap();
    this.group.visible = false;
    const q = this.traffic?.obstacles;
    for (const o of this.obstacles ?? []) { const i = q?.indexOf(o) ?? -1; if (i >= 0) q.splice(i, 1); }
    this.obstacles = null;
    if (this.truckCollider) this.city.world.remove(this.truckCollider);
    this.truckCollider = null;
    for (const p of this.pipes ?? []) {
      this.group.remove(p.mesh);
      p.mesh.geometry.dispose();
    }
    this.pipes = null;
    if (this.truck) {
      this.group.remove(this.truck.root);
      for (const g of this.truck.geos) g.dispose();
      this.truck = null;
    }
    if (this.driver) { this.group.remove(this.driver); this.driver.geometry.dispose(); this.driver = null; }
    this.sim = null;
    this.edge = this.spot = null;
  }
}
