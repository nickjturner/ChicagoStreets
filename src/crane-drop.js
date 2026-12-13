// crane-drop.js — a rare dynamic city event: on a narrow side street, a crane truck parked at the kerb
// swings a load of concrete over the carriageway and lets it go just as the block comes into view.
// The load is one big concrete block, cast as two fractured halves held tight together (crane-block.js)
// and slung from a spreader under the hook. Where it lands it breaks in two — dust, a heavy thud, the
// halves apart with the rebar showing — and sits kerb to kerb as a solid roadblock (a Major collision if
// you hit it at speed). It clears away once you have driven well out of range. Traffic is blocked by it
// too: ordinary cars brake and stop dead behind it, and queue behind each other.
//
// The steel pipes of the flatbed's spill (pipeGeom, PIPE_R below) are untouched by this: pipe-spill.js uses
// them for its own event.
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
import { BLOCK, SLING_TOP, blockHalfGeom, blockSlingGeom, blockRubbleGeom, blockDust } from './crane-block.js';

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
const DROP_H = 8.6; // m the block's underside is released from, above the road: over the tallest traffic (the Tour Bus is 3 m)
const FALL = 1.35; // s of fall
const BREAK = 0.45; // s the two halves take to slide apart and lean away after the hit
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
    this.effects = null; // main.js: the shared drift smoke, for the dust puff where the block lands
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

  /** Park the crane truck at the kerb, hang the concrete block and let it go. */
  start(spot) {
    const e = spot.edge;
    this.spot = spot;
    this.edge = e;
    this.x = spot.x;
    this.z = spot.z;
    this.rot = Math.atan2(spot.dx, spot.dz); // local +z runs down the street, local +x across it
    this.len = e.w + 0.6; // the block overhangs the kerbs by 0.3 m each side: the whole street is shut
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

    // the load: one large rectangular concrete block, cast as two matching fractured halves held tight
    // together. Its long axis runs across the street (local x), so it comes down spanning both lanes.
    // Each half is its own mesh, so the pair can break apart where it lands.
    this.halves = [1, -1].map((side, i) => {
      const mesh = new THREE.Mesh(blockHalfGeom(this.len, side), vehicleMaterial());
      mesh.name = `crane-block-half-${i}`;
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      return { mesh, side };
    });
    this.sling = new THREE.Mesh(blockSlingGeom(this.len), vehicleMaterial());
    this.sling.name = 'crane-block-sling';
    this.sling.castShadow = true;
    this.group.add(this.sling);
    this.hit = false; // has it reached the road yet
    this.breakT = 0; // s since the hit: how far the two halves have slid apart

    this.jibY = this.truck.y + 12.3; // the boom head, where the hook line hangs from
    this.hookAt = (y) => { // the line from the boom head down to the top of the sling
      this.cable.position.set(this.x, this.jibY, this.z);
      this.cable.scale.y = Math.max(0.2, this.jibY - y);
      this.cable.visible = !this.hit;
    };
    this.placeBlock(0);
    this.group.visible = true;

    // two solid boxes, one per half, switched on when the block lands: solid road obstacles for every car.
    // They sit where the halves come to rest, a little apart.
    const cos = Math.cos(this.rot), sin = Math.sin(this.rot), off = BLOCK.GAP / 2 + this.len / 4;
    this.colliders = [1, -1].map((side) => {
      const it = this.city.world.addPolygon(rectRing(this.x + side * off * cos, this.z - side * off * sin, this.rot, this.len / 4 + 0.06, BLOCK.D / 2 + 0.05), { roadblock: 'block' });
      if (it) it.off = true;
      return it;
    });
    this.truckCollider = this.city.world.addPolygon(rectRing(bx, bz, this.truck.rot, TRUCK_W / 2 + 0.05, TRUCK_L / 2), { roadblock: 'truck' });
    this.state = 'falling';
    logEvent('spawn', 'block', { street: e.name, dist: Math.hypot(this.x - (this.player?.pos.x ?? this.x), this.z - (this.player?.pos.z ?? this.z)), x: Math.round(this.x), z: Math.round(this.z) });
    this.t = 0;
    this.age = 0;
  }

  /**
   * Where the block is `t` s after release: hanging from the hook with its underside at DROP_H (well over
   * the tallest traffic), then falling under its own weight. Once it has hit, the two halves slide apart
   * into the cracked gap and lean away from each other.
   */
  placeBlock(t) {
    const cos = Math.cos(this.rot), sin = Math.sin(this.rot);
    const k = Math.max(0, Math.min(1, t / FALL));
    const cy = this.groundY + BLOCK.H / 2 + DROP_H * (1 - k * k); // the bottom: released at DROP_H, then down to the road
    const e = this.hit ? Math.min(1, this.breakT / BREAK) : 0;
    const slide = e * e * (3 - 2 * e) * (BLOCK.GAP / 2); // eased out, a half on each side
    for (const h of this.halves) {
      const ox = h.side * slide;
      h.mesh.position.set(this.x + ox * cos, cy, this.z - ox * sin);
      h.mesh.rotation.set(h.side * 0.03 * e, this.rot + h.side * 0.06 * e, h.side * 0.025 * e); // leaning apart
    }
    const top = cy + BLOCK.H / 2;
    this.sling.position.set(this.x, top, this.z);
    this.sling.rotation.y = this.rot;
    this.sling.visible = !this.hit;
    this.hookAt(top + SLING_TOP);
  }

  /**
   * The block hits the road: a dust puff, a heavy thud, the two halves break apart where they stand, and
   * both become solid road obstacles — for the player's car (the collision world) and for ordinary traffic
   * (a band each, so cars brake and queue behind the halves).
   */
  impact() {
    this.hit = true;
    this.breakT = 0;
    this.cable.visible = false;
    const pl = this.player?.pos;
    const d = pl ? Math.hypot(this.x - pl.x, this.z - pl.z) : 0;
    if (this.audio?.sfx?.eng?.ready) this.audio.sfx.thud(Math.max(0.2, 1 - d / 180)); // the weight of it, quieter the further off the rig is
    blockDust(this.effects, { x: this.x, y: this.groundY, z: this.z, ux: Math.cos(this.rot), uz: -Math.sin(this.rot), len: this.len, rng: this.rng });
    for (const c of this.colliders ?? []) if (c) c.off = false;
    // rubble strewn round the seam, so the break reads from overhead
    this.rubble = new THREE.Mesh(blockRubbleGeom(this.rng), vehicleMaterial());
    this.rubble.name = 'crane-block-rubble';
    this.rubble.castShadow = this.rubble.receiveShadow = true;
    this.rubble.position.set(this.x, this.groundY, this.z);
    this.rubble.rotation.y = this.rot;
    this.group.add(this.rubble);
    if (this.traffic) {
      const cos = Math.cos(this.rot), sin = Math.sin(this.rot), off = BLOCK.GAP / 2 + this.len / 4;
      const q = this.traffic.obstacles ?? (this.traffic.obstacles = []);
      this.obstacles = [1, -1].map((side) => ({ // one band per half, across the carriageway
        x: this.x + side * off * cos, z: this.z - side * off * sin, ux: this.spot.dx, uz: this.spot.dz,
        hw: this.len / 4 + 0.35, hd: BLOCK.D / 2 + 0.15,
      }));
      q.push(...this.obstacles);
    }
  }

  /** The block falls, breaks in two where it lands, and then sits still as a roadblock. */
  fallStep(dt) {
    this.t += dt;
    if (this.t >= FALL && !this.hit) this.impact();
    if (this.hit) {
      this.breakT += dt;
      if (this.breakT >= BREAK) {
        this.state = 'settled'; // solid now; the halves stay where they broke apart
        this.age = 0;
      }
    }
    this.placeBlock(Math.min(this.t, FALL));
  }

  /** Where the drop is while it's out (for the radar and the ?events panel), else null. */
  marker() {
    return this.state === 'idle' ? null : { kind: 'block', x: this.x, z: this.z, street: this.edge?.name, age: this.age ?? 0 };
  }

  /** Pack the rig and the block away, and switch the roadblock off. */
  clear() {
    if (this.state !== 'idle') logEvent('clear', 'block', { street: this.edge?.name, age: Math.round(this.age ?? 0) });
    this.state = 'idle';
    this.cool = this.forced ? 20 : this.nextGap();
    this.group.visible = false;
    for (const c of this.colliders ?? []) if (c) this.city.world.remove(c);
    this.colliders = null;
    if (this.truckCollider) this.truckCollider.off = true;
    for (const o of this.obstacles ?? []) {
      const i = this.traffic?.obstacles?.indexOf(o) ?? -1;
      if (i >= 0) this.traffic.obstacles.splice(i, 1);
    }
    this.obstacles = null;
    for (const h of this.halves ?? []) {
      this.group.remove(h.mesh);
      h.mesh.geometry.dispose();
    }
    this.halves = null;
    if (this.sling) {
      this.group.remove(this.sling);
      this.sling.geometry.dispose();
      this.sling = null;
    }
    if (this.rubble) {
      this.group.remove(this.rubble);
      this.rubble.geometry.dispose();
      this.rubble = null;
    }
    if (this.rig) {
      this.group.remove(this.rig);
      this.rig.geometry.dispose();
      this.rig = null;
    }
    this.edge = this.spot = null;
  }
}
