// crane-drop.js — a rare dynamic city event: on a narrow side street, a crane truck parked at the kerb
// swings a load of steel pipes over the carriageway and lets it go just as the block comes into view.
// Every pipe is its own mesh: they hang together, fall, then scatter a little as they hit the road
// (with a metallic clang), and lie kerb to kerb as a solid roadblock (a Major collision if you hit it
// at speed). It clears away once you have driven well out of range. Traffic is blocked by it too:
// ordinary cars brake and stop dead behind the pipes, and queue behind each other.
//
// When a mode guides the player (taxi with a fare, fire, medevac), the site is taken from the GPS line
// instead of from the nose: the drop lands on the road they are being sent down, past the next corner.
// The event only fires in Free Drive or on a live mission leg — never while the player waits for work.
//
// Not on the wide arterials and avenues (LaSalle, State, Michigan, Wacker, Lake Shore by name; anything
// over 12.2 m of carriageway by width), never on a raised deck, a bridge or a Lower Wacker level, and
// never on a service alley.
//
// Frequency: a memoryless rate — no fixed wait, so a drop can come at any moment of play after the first
// MIN_GAP seconds. Gaps are drawn from an exponential distribution with a mean of MEAN_GAP (5 min of
// gameplay): most sessions of ten minutes or so see one, and once the gap is up the drop waits for the
// next narrow side street the player turns down. Nothing is saved, because the exponential has no memory:
// a fresh page load draws the same distribution as a paused one. Preview: ?crane=1 drops one about four
// seconds after the first eligible block comes into view.
import * as THREE from 'three';
import { PartBuilder, LAMP } from './car.js';
import { vehicleMaterial, getGradientMap } from './materials.js';
import { SLAB_H } from './mapData.js';
import { groundAt } from './terrain.js';
import { Polyline } from './path.js';
import { beam, geo } from './easter-eggs.js';
import { logEvent } from './event-log.js';

const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const FORCED = params.get('crane') === '1' || params.get('cranedrop') === '1';
// ?drop=<seconds> for playtesting: drops come this often instead of the rare timing. Plain ?drop= means 30 s.
const DROP_ARG = Number.parseFloat(params.get('drop') ?? '');
const TEST_GAP = Number.isFinite(DROP_ARG) && DROP_ARG > 0 ? DROP_ARG : params.has('drop') ? 30 : 0;

// wide roads: named avenues and arterials never take the drop, and neither does anything wide
const WIDE = /\b(lasalle|state|michigan|wacker|lake shore)\b/i;
const MIN_W = 8.0, MAX_W = 12.2; // m of carriageway: side and cross streets only
const MEAN_GAP = 300; // s of play between drops: 5 min on average, drawn from an exponential
const MIN_GAP = 45; // s: never in the first 45 s of play, nor straight after the last one
const VIEW = [26, 72]; // m ahead of the player: the shortest and longest distance a site is taken at
const LEAD = 0.45; // s: aim for the pipes to be down this long before the player reaches them
const SIGHT = 0.35; // how far off the line of travel a site can be (as a share of its distance) and still count
const CORNER = 10; // m of extra slack at that width, so a car half way round a corner still finds its next street
const ON_ROUTE = 7; // m: a site this close to the GPS line counts as on the route the player is being guided along
const DROP_H = 10.8; // m the load is released from, above the road
const FALL = 1.35; // s of fall
const CLEAR = 240; // m: drive this far away and the event packs up
const CLEAR_BEHIND = 110; // m behind the player after which the roadblock is packed away too
const SCAN = 0.1; // s between looks for a block in view
const SPOT_EVERY = 34; // m between drop sites along one stretch of street
const TRUCK_W = 2.55, TRUCK_L = 11.6; // m: the crane truck parked on the walk

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E3 = new THREE.Euler(), P3 = new THREE.Vector3(), S3 = new THREE.Vector3();
const mat = (x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) => M.compose(P3.set(x, y, z), Q.setFromEuler(E3.set(rx, ry, rz, 'YXZ')), S3.set(sx, sy, sz));
const CYL8 = new THREE.CylinderGeometry(1, 1, 1, 8);
const RING = new THREE.TorusGeometry(1, 0.2, 4, 8);
const rectRing = (x, z, rot, hx, hz) => {
  const c = Math.cos(rot), s = Math.sin(rot);
  return [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]);
};

/**
 * The rig: a big all-terrain crane truck parked along the kerb, local +z down the street and local +x
 * out over the road. Its telescopic boom luffs up and out to `reach`, so the hook block hangs over the
 * drop point and the outriggers sit on the paving.
 */
function craneTruck(reach) {
  const pb = new PartBuilder();
  const yel = '#f0b52a', yelDeep = '#c08c1c', steel = '#8d929c', dark = '#3a3b42', glass = '#2b3d4d';
  const tyre = '#2b2c33', cream = '#e8e4d8', red = '#c8323c';
  // chassis, carrier deck and the crane's own deck house
  pb.box(0, 1.0, 0, 2.4, 0.5, 11.2, dark);
  pb.box(0, 1.55, -1.9, TRUCK_W, 0.75, 7.2, yel);
  pb.box(0, 1.95, -1.9, TRUCK_W + 0.04, 0.1, 7.1, yelDeep); // deck rail
  for (let z = -5.1; z < 1.3; z += 1.6) pb.box(0, 1.62, z, TRUCK_W + 0.06, 0.5, 0.16, yelDeep); // locker doors
  // cab at the front (local +z): windscreen, side glass, grille, bumper, lights
  pb.box(0, 2.05, 4.3, 2.45, 1.9, 2.5, yel);
  pb.box(0, 1.2, 4.3, 2.5, 0.55, 2.5, yelDeep);
  pb.box(0, 2.35, 5.57, 2.1, 1.1, 0.08, glass); // windscreen
  for (const s of [-1, 1]) {
    pb.box(s * 1.24, 2.3, 4.35, 0.06, 0.95, 1.5, glass); // side window
    pb.box(s * 0.85, 1.15, 5.62, 0.5, 0.26, 0.1, '#fffbe6', LAMP.head); // headlight
    pb.box(s * (TRUCK_W / 2 + 0.14), 2.9, 4.9, 0.07, 0.2, 0.55, dark); // mirror arm
  }
  pb.box(0, 1.05, 5.66, 2.5, 0.42, 0.18, steel); // bumper
  pb.box(0, 1.95, 5.66, 1.5, 0.55, 0.06, '#5a5b61'); // grille
  pb.box(0, 3.12, 4.3, 1.9, 0.14, 1.4, cream); // roof
  pb.box(0.5, 3.26, 3.9, 0.26, 0.16, 0.26, '#ffa72a', LAMP.sign); // amber beacon
  pb.box(-0.64, 3.21, 3.9, 0.5, 0.2, 0.5, steel); // air intake
  // rear: chevron board and tail lights
  pb.box(0, 2.2, -5.62, 2.3, 0.9, 0.1, '#f4f2ec');
  for (let k = 0; k < 5; k++) pb.box(-0.95 + k * 0.48, 2.2, -5.68, 0.22, 0.85, 0.04, k % 2 ? red : '#f4f2ec');
  for (const s of [-1, 1]) pb.box(s * 0.85, 1.2, -5.63, 0.4, 0.24, 0.08, '#ff3046', LAMP.tail);
  // three axles (a steer axle and a rear bogie) with mudguards
  for (const z of [3.5, -2.9, -4.2]) {
    for (const s of [-1, 1]) pb.wheel(s * 1.12, 0.64, z, 0.64, 0.44, tyre);
    pb.box(0, 1.24, z, 2.3, 0.16, 1.5, '#24252b');
  }
  // outriggers on all four corners, jacks down on their pads
  for (const z of [2.6, -4.0]) for (const s of [-1, 1]) {
    beam(pb, [s * 0.9, 1.15, z], [s * 1.95, 1.15, z], 0.2, yelDeep); // beam out
    pb.box(s * 1.95, 0.62, z, 0.24, 1.15, 0.24, steel); // jack leg
    pb.box(s * 1.95, 0.09, z, 0.9, 0.18, 0.9, '#5d5f66'); // pad
  }
  // slew ring, deck house and the operator's cab, facing the road
  geo(pb, CYL8, mat(0, 2.02, -1.5, 1.05, 0.36, 1.05), dark);
  pb.box(-0.35, 2.75, -1.5, 1.5, 1.1, 2.2, cream);
  pb.box(0.42, 2.9, -1.0, 0.1, 0.7, 1.3, glass); // cab window, looking out over the boom
  pb.box(0.3, 3.4, -1.5, 1.7, 0.14, 2.3, yelDeep);
  pb.box(0.3, 3.5, -2.4, 0.24, 0.16, 0.24, '#ffa72a', LAMP.sign);
  // telescopic boom: three sections, luffing up and out to the load
  const px = 0.35, pz = -1.3, py = 2.55;
  const tipY = 12.3, tipZ = 0.1;
  const at = (t) => [px + (reach - px) * t, py + (tipY - py) * t, pz + (tipZ - pz) * t];
  const w = [0.44, 0.33, 0.24];
  for (let i = 0; i < 3; i++) beam(pb, at(i * 0.34), at(0.36 + i * 0.34), w[i], i === 0 ? yel : yelDeep);
  beam(pb, [0.55, 2.3, -0.4], at(0.3), 0.16, steel); // luffing ram
  // the boom head: sheave, hook block and a stowed sling
  geo(pb, CYL8, mat(reach, tipY, tipZ, 0.2, 0.3, 0.2, 0, 0, Math.PI / 2), steel);
  pb.box(reach, tipY - 0.35, tipZ, 0.13, 0.5, 0.13, steel);
  pb.box(reach, tipY - 0.72, tipZ, 0.36, 0.26, 0.22, dark);
  geo(pb, RING, mat(reach, tipY - 0.95, tipZ, 0.16, 0.16, 0.16, 0, Math.PI / 2), steel);
  return pb.build().geometry;
}

/**
 * One length of steel pipe (about 320 mm across, axis along local x, centred on its own axis) — every
 * pipe is its own mesh, so they can hang together and scatter when they hit the road.
 */
export const PIPE_R = 0.3; // m: a 600 mm steel main, big enough to read as a roadblock (the flatbed's spill uses it too: pipe-spill.js)
export function pipeGeom(len, color) {
  const pb = new PartBuilder();
  geo(pb, CYL8, mat(0, 0, 0, PIPE_R, len, PIPE_R, 0, 0, Math.PI / 2), color); // the pipe
  geo(pb, CYL8, mat(-len / 2 + 0.3, 0, 0, PIPE_R * 1.16, 0.34, PIPE_R * 1.16, 0, 0, Math.PI / 2), '#8d7c63'); // socket joint
  for (const s of [-1, 1]) geo(pb, CYL8, mat(s * (len / 2 + 0.005), 0, 0, PIPE_R * 0.78, 0.03, PIPE_R * 0.78, 0, 0, Math.PI / 2), '#2f2f33'); // dark bore
  return pb.build().geometry;
}

export class CraneDrop {
  constructor({ map, city, traffic, canFire, routeOf, avoidOf } = {}, rng = Math.random) {
    this.canFire = canFire ?? null; // may the event fire now? (free drive, or driving to a live objective)
    this.routeOf = routeOf ?? null; // the mode's GPS line as [[x, z]…], or null when it guides nobody
    this.avoidOf = avoidOf ?? null; // zones to keep out of ([{ x, z, r }]): a race's gates, for one
    this.map = map;
    this.city = city;
    this.traffic = traffic ?? null;
    this.rng = rng;
    this.group = new THREE.Group();
    this.group.name = 'crane-drop';
    this.group.visible = false;
    this.plainMat = new THREE.MeshToonMaterial({ color: '#2b2b30', gradientMap: getGradientMap() });
    this.cableGeo = new THREE.BoxGeometry(0.09, 1, 0.09);
    this.cableGeo.translate(0, -0.5, 0); // hangs down from the boom head
    this.cable = new THREE.Mesh(this.cableGeo, this.plainMat);
    this.cable.name = 'crane-hook-line';
    this.group.add(this.cable);
    this.spots = this.findSpots();
    this.state = 'idle';
    this.cool = FORCED ? 4 : this.nextGap();
    this.scan = 0;
    this.forced = FORCED;
  }

  /** Seconds until the next drop: exponential, mean MEAN_GAP, never under MIN_GAP. */
  nextGap() {
    if (TEST_GAP) return TEST_GAP * (0.85 + this.rng() * 0.3); // ?drop=N: about every N s (playtest)
    return Math.max(MIN_GAP, -Math.log(1 - this.rng()) * MEAN_GAP);
  }

  /** Every mid-block stretch of narrow side street, as a drop site: one about every 34 m along it. */
  findSpots() {
    const out = [];
    const decks = this.city?.decks;
    for (const e of this.map.edges) {
      if (e.minor || !e.name || e.br || e.prof || e.closed || e.openBridge || !e.ai) continue;
      if ((e.lvl ?? 0) !== 0) continue; // not Lower Wacker or a tunnel
      if (e.w < MIN_W || e.w > MAX_W) continue; // wide arterials and avenues are out
      if (WIDE.test(e.name)) continue;
      if (decks?.byEdge?.get(e)) continue; // not up on a viaduct deck
      if (e.len < 70) continue;
      const A = this.map.nodes[e.a], N = this.map.nodes[e.b];
      const s0 = (A.clear ?? 8) + 14, s1 = e.len - (N.clear ?? 8) - 14;
      if (s1 - s0 < 22) continue;
      const pl = new Polyline(e.pts.flat());
      const m = {};
      // (not beside a street-parking bay: the pipes are cut kerb to kerb of the carriageway, and the truck needs the walk)
      const bay = (x, z) => [-1, 1].some((sd) => (this.map.curbAt?.(e, sd, x, z) ?? 0) > e.w / 2 + 0.05);
      for (let s = s0 + 17; s <= s1 + 0.01; s += SPOT_EVERY) { // a few sites per block, so a turn of luck is rare
        pl.sample(s, m);
        if ([-7, 0, 7].some((a) => bay(m.x + m.dx * a, m.z + m.dz * a))) continue;
        out.push({ edge: e, x: m.x, z: m.z, dx: m.dx, dz: m.dz });
      }
    }
    return out;
  }

  /**
   * Every frame: start a drop when a site comes into view, run the fall, and pack the roadblock away
   * once the player is well clear.
   */
  update(dt, player) {
    this.player = player; // for the clang's distance falloff
    // keep a third of a second of travel: the line from there to here is the car's real direction
    this.headT = (this.headT ?? 0) + dt;
    if (!this.head || this.headT >= 0.33) {
      this.head = { x: player.pos.x, z: player.pos.z };
      this.headT = 0;
    }
    if (this.state === 'falling') {
      this.fallStep(dt);
      return;
    }
    if (this.state === 'settled') {
      this.age += dt;
      if (this.t < this.settleAt) { // let the pipes finish bouncing and come to rest flat on the road
        this.t += dt;
        this.placePipes(Math.min(this.t, this.settleAt));
      }
      const dx = this.x - player.pos.x, dz = this.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      const behind = dx * Math.sin(player.heading) + dz * Math.cos(player.heading) < 0;
      // pack up when well past it (so a new drop can come soon) or when far away in any direction
      if (d > CLEAR || (d > CLEAR_BEHIND && behind)) this.clear();
      return;
    }
    if ((this.cool -= dt) > 0) return;
    if (!this.canFire?.()) return; // free drive or a live mission leg only: never while waiting for work
    if ((this.scan -= dt) > 0) return;
    this.scan = SCAN;
    const spot = this.pick(player);
    if (spot) this.start(spot);
  }

  /**
   * The block the player is about to reach, picked so the load lands just before they get there. The
   * distance scales with speed: a faster car needs the drop let go sooner. The line is taken over the
   * last third of a second of travel, so a car halfway round a corner still finds the street it is
   * turning into (the nose alone points at the corner building).
   */
  pick(player) {
    const px = player.pos.x, pz = player.pos.z;
    const v = Math.abs(player.speed ?? 0);
    let fx = Math.sin(player.heading), fz = Math.cos(player.heading);
    if (this.head) { // where the car has actually been going, which is steady through a corner
      const hx = px - this.head.x, hz = pz - this.head.z, hd = Math.hypot(hx, hz);
      if (hd > 1.5) { fx = hx / hd; fz = hz / hd; }
    }
    // zones another mode keeps clear (a race's gates): no drop site inside one of them
    const zones = this.avoidOf?.() ?? null;
    const clear = (x, z) => {
      if (!zones) return true;
      for (const a of zones) if (Math.hypot(a.x - x, a.z - z) < a.r) return false;
      return true;
    };
    // when a mode guides the player, the drop goes on the guided road or not at all: that is the road
    // they will drive, past the corner they are being sent round. No route: use the nose.
    const route = this.routeOf?.() ?? null;
    if (route && route.length > 2) return this.pickOnRoute(route, px, pz, v, clear);
    return this.pickAhead(px, pz, v, fx, fz, clear);
  }

  /**
   * A site on the GPS line ahead, measured along the road, so a corner costs what it really costs. Only
   * sites a few metres from the line count, and the car must still have time to see the load fall.
   */
  pickOnRoute(route, px, pz, v, clear) {
    const n = route.length;
    let i0 = 0, bd = Infinity;
    for (let i = 0; i < n; i++) { // where the car is on the line right now
      const d = Math.hypot(route[i][0] - px, route[i][1] - pz);
      if (d < bd) { bd = d; i0 = i; }
    }
    const lead = Math.max(VIEW[0], Math.min(VIEW[1], v * (FALL + LEAD)));
    const lo = Math.max(VIEW[0], lead * 0.7), hi = lead * 1.6; // a wider band: sites on a route are 34 m apart
    let best = null, bestScore = Infinity, t = 0; // t: m along the line from the car
    for (let i = i0; i < n - 1; i++) {
      const ax = route[i][0], az = route[i][1], bx = route[i + 1][0], bz = route[i + 1][1];
      t += Math.hypot(bx - ax, bz - az);
      if (t > hi + 40) break; // the line runs on to the objective: only the near part matters
      if (t < lo || t > hi || t / Math.max(v, 6) < FALL + 0.3) continue; // in the band, and down before the car arrives
      for (const s of this.spots) {
        const lat = Math.hypot(s.x - bx, s.z - bz);
        if (lat > ON_ROUTE || !clear(s.x, s.z)) continue;
        const score = Math.abs(t - lead) + lat * 2;
        if (score < bestScore) { bestScore = score; best = { ...s, lat, ahead: t }; }
      }
    }
    return best;
  }

  /** The block the car's nose is pointed at (and the one it is already turning into). */
  pickAhead(px, pz, v, fx, fz, clear) {
    let best = null;
    // let go far enough ahead that the pipes are down a moment before the car gets there
    const lead = Math.max(VIEW[0], Math.min(VIEW[1], v * (FALL + LEAD)));
    const lo = Math.max(VIEW[0], lead * 0.82), hi = lead * 1.35;
    for (const s of this.spots) {
      const dx = s.x - px, dz = s.z - pz;
      const ahead = dx * fx + dz * fz; // up the line of travel
      if (ahead < lo || ahead > hi) continue;
      if (ahead / Math.max(v, 6) < FALL + 0.3) continue; // never drop it on the car: it has to be a roadblock
      const lat = Math.abs(dx * fz - dz * fx); // across it
      if (lat > ahead * SIGHT + CORNER) continue; // off to the side of the street, or round the corner
      if (!clear(s.x, s.z)) continue; // a gate the race keeps clear
      if (!best || lat < best.lat) best = { ...s, lat, ahead };
    }
    return best;
  }

  /** Park the crane truck at the kerb, hang the load of pipes and let it go. */
  start(spot) {
    const e = spot.edge;
    this.spot = spot;
    this.edge = e;
    this.x = spot.x;
    this.z = spot.z;
    this.rot = Math.atan2(spot.dx, spot.dz); // local +z runs down the street
    this.len = e.w + 0.6; // the steel pipes overhang the kerbs by 0.3 m each side: the whole street is shut
    this.groundY = groundAt(this.x, this.z); // the Loop sits about 1.8 m above the map datum: ride the relief

    // the crane truck stands on the walk at the kerb, on whichever side has one, boom out over the road
    const reach = e.w / 2 + 2.6;
    let side = this.rng() < 0.5 ? 1 : -1;
    for (const s of [1, -1]) {
      const bx = this.x + s * spot.dz * reach, bz = this.z - s * spot.dx * reach;
      if (this.city.surface.heightAt(bx, bz) >= SLAB_H - 0.02) { side = s; break; }
    }
    const bx = this.x + side * spot.dz * reach, bz = this.z - side * spot.dx * reach;
    this.truck = { x: bx, z: bz, y: groundAt(bx, bz) + this.city.surface.heightAt(bx, bz), rot: this.rot + (side > 0 ? Math.PI : 0) };

    const rig = new THREE.Mesh(craneTruck(reach), vehicleMaterial());
    rig.name = 'crane-drop-truck';
    rig.castShadow = rig.receiveShadow = true;
    rig.position.set(bx, this.truck.y, bz);
    rig.rotation.y = this.truck.rot; // local +x points at the load
    this.rig = rig;
    this.group.add(rig);

    // five separate lengths of pipe hanging in the sling, each with its own spot and its own scatter
    const paints = ['#9aa3ad', '#8b949f', '#a7b0ba', '#929ba6', '#a2abb5'];
    const slots = [[-0.62, 0], [0, 0], [0.62, 0], [-0.31, 0.52], [0.31, 0.52]]; // (across the road, on top)
    this.pipes = slots.map(([lz, up], i) => {
      const mesh = new THREE.Mesh(pipeGeom(this.len, paints[i]), vehicleMaterial());
      mesh.name = `crane-drop-pipe-${i}`;
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      return {
        mesh,
        hangZ: lz + (this.rng() - 0.5) * 0.06, // across the road, in the sling
        hangH: DROP_H + up, // height of this pipe's axis at release
        endZ: lz * 1.9 + (this.rng() - 0.5) * 1.5, // where it comes to rest: knocked about
        endX: (this.rng() - 0.5) * 2.2,
        endYaw: (this.rng() - 0.5) * 0.5,
        tilt: (this.rng() - 0.5) * 0.12,
        delay: this.rng() * 0.1, // they do not land all at once
        down: false,
      };
    });
    this.clanged = false;
    // when the last pipe has hit and finished bouncing: until then the pile is still moving
    this.settleAt = Math.max(...this.pipes.map((p) => p.delay)) + FALL + 0.72;

    this.jibY = this.truck.y + 12.3; // the boom head, where the hook line hangs from
    this.hookAt = (y) => { // the line from the boom head down to the top of the load
      const top = y + 0.9;
      this.cable.position.set(this.x, this.jibY, this.z);
      this.cable.scale.y = Math.max(0.2, this.jibY - top);
      this.cable.visible = true;
    };
    this.placePipes(0);
    this.hookAt(this.groundY + DROP_H);
    this.group.visible = true;

    // the pipes and the parked truck are solid from the start; the pipes stay switched off until they land
    this.collider = this.city.world.addPolygon(rectRing(this.x, this.z, this.rot, this.len / 2, 0.7), { roadblock: 'pipes' });
    if (this.collider) this.collider.off = true;
    this.truckCollider = this.city.world.addPolygon(rectRing(bx, bz, this.truck.rot, TRUCK_W / 2 + 0.05, TRUCK_L / 2), { roadblock: 'truck' });
    this.state = 'falling';
    logEvent('spawn', 'pipes', { street: e.name, dist: Math.hypot(this.x - (this.player?.pos.x ?? this.x), this.z - (this.player?.pos.z ?? this.z)), x: Math.round(this.x), z: Math.round(this.z) });
    this.t = 0;
    this.age = 0;
  }

  /**
   * Every pipe where it should be `t` s after release: hanging in the sling, falling, then bouncing a
   * little and coming to rest with its own small scatter across the road.
   */
  placePipes(t) {
    const cos = Math.cos(this.rot), sin = Math.sin(this.rot);
    for (const p of this.pipes) {
      const k = Math.max(0, Math.min(1, (t - p.delay) / FALL));
      const drop = 1 - k * k; // release height → the road
      let h = PIPE_R + (p.hangH - PIPE_R) * drop;
      const s = k * k; // the scatter eases in as the pipe meets the road
      const lx = p.endX * s, lz = p.hangZ + (p.endZ - p.hangZ) * s;
      const b = t - p.delay - FALL;
      if (k >= 1) { // it hits, bounces, and rattles down again
        if (b < 0.36) h += Math.sin((b / 0.36) * Math.PI) * 0.24;
        else if (b < 0.68) h += Math.sin(((b - 0.36) / 0.32) * Math.PI) * 0.09;
      }
      const tilt = p.tilt * Math.sin(Math.min(1, k) * Math.PI) * (1 - s * 0.5); // swings on the way down
      p.mesh.position.set(this.x + lx * cos + lz * sin, this.groundY + h, this.z - lx * sin + lz * cos);
      p.mesh.rotation.set(0, this.rot + p.endYaw * s, tilt);
      if (k >= 1 && !p.down) { p.down = true; this.pipeLanded(p); }
    }
  }

  /** A pipe hits the road: the first calls a heavy metallic clang, the rest smaller ringing knocks. */
  pipeLanded(p) {
    const at = p.mesh.position, pl = this.player?.pos;
    const d = pl ? Math.hypot(at.x - pl.x, at.z - pl.z) : 0;
    if (!this.clanged) { this.clanged = true; this.audio?.sfx?.pipeClang?.(d); }
    else this.audio?.sfx?.pipeKnock?.(d);
  }

  /** The pipes swing a touch, fall, scatter and settle across the road. */
  fallStep(dt) {
    this.t += dt;
    this.placePipes(this.t);
    const k = Math.min(1, this.t / FALL);
    this.hookAt(this.groundY + DROP_H * (1 - k * k));
    if (this.pipes.some((p) => !p.down)) return;
    this.cable.visible = false; // solid now; the last bounces play out in the settled branch of update()
    if (this.collider) this.collider.off = false;
    if (this.traffic) {
      // one solid band across the carriageway: ordinary traffic brakes for it and stops dead at the pipes
      const q = this.traffic.obstacles ?? (this.traffic.obstacles = []);
      this.obstacles = [{ x: this.x, z: this.z, ux: this.spot.dx, uz: this.spot.dz, hw: this.len / 2 + 0.8, hd: 0.9 }];
      q.push(...this.obstacles);
    }
    this.state = 'settled';
    this.age = 0;
  }

  /** Where the drop is while it's out (for the radar and the ?events panel), else null. */
  marker() {
    return this.state === 'idle' ? null : { kind: 'pipes', x: this.x, z: this.z, street: this.edge?.name, age: this.age ?? 0 };
  }

  /** Pack the rig and the pipes away, and switch the roadblock off. */
  clear() {
    if (this.state !== 'idle') logEvent('clear', 'pipes', { street: this.edge?.name, age: Math.round(this.age ?? 0) });
    this.state = 'idle';
    this.cool = this.forced ? 20 : this.nextGap();
    this.group.visible = false;
    if (this.collider) this.collider.off = true;
    if (this.truckCollider) this.truckCollider.off = true;
    for (const o of this.obstacles ?? []) {
      const i = this.traffic?.obstacles?.indexOf(o) ?? -1;
      if (i >= 0) this.traffic.obstacles.splice(i, 1);
    }
    this.obstacles = null;
    for (const p of this.pipes ?? []) {
      this.group.remove(p.mesh);
      p.mesh.geometry.dispose();
    }
    this.pipes = null;
    if (this.rig) {
      this.group.remove(this.rig);
      this.rig.geometry.dispose();
      this.rig = null;
    }
    this.edge = this.spot = null;
  }
}
