// pipe-spill.js — the flatbed pipe truck in the city's ordinary traffic.
//
// A red flatbed loaded with steel pipe is one of the city's cars now: it is spawned and recycled like the rest of
// the traffic, and it drives the lanes, stops at signals, turns at junctions and queues behind other cars. Its load
// of nine to twelve lengths of pipe is strapped down and rides with the truck (hasSpilled = false).
//
// If something hits it hard enough — the player's car, or a fast AI vehicle such as a police cruiser or a street
// racer — the straps snap, the stakes on both sides fold down, and the pipes come off toward the rear and the
// sides. The pipes are live rigid bodies (pipe-physics.js): each gets its own shove, lift, slide and spin, then
// bounces, rolls, crosses the others and piles up. They meet whatever is there: the kerbs and sidewalks, buildings,
// lamp posts and signal poles (they stand; the pipes bounce off), parked cars (woken so they can be shoved), the
// traffic (knocked loose) and the player's car (shoved by a rolling pipe; a hit at speed is a crash). The truck
// itself brakes to a stop where it was hit, hazards blinking, and ordinary traffic brakes for a band across the
// carriageway over the truck and the pipes on it (re-measured as they roll). It all packs away once the player has
// driven well clear, and a fresh loaded flatbed joins the traffic elsewhere.
//
// The trigger is the closing speed of the contact, worked out where the hit is solved (traffic.impulse: the
// player's crash in car.js, the traffic's own contacts in traffic.js) and handed to the truck's onImpact. Gentle
// low-speed bumper taps are under the threshold (SPILL_HIT: the games' Major hit, 15 mph) and change nothing.
//
// A loaded truck can also lose its load on its own. When one comes up ahead of the player, inside a look-ahead that
// grows a little with the player's speed, it rolls the dice once (hasRolledAutonomousSpill) and one time in ten the
// tyres let go: a brake-and-screech, a short skid across its lane with the rear wheels leaving dark marks on the
// asphalt, then the load comes off the bed exactly as a hard hit takes it, the truck slewing round to a crooked
// stop with its hazards blinking. The marks are this module's
// own small mesh (not the player's shared skid ring buffer), so they go with the spill: once the player is well
// clear the whole lot is taken away — the truck, the skid marks and every pipe.
//
// There is one flatbed, and most of the time there isn't: a loaded truck drives a stint of 60–120 s, then (once the
// camera can't see it) it leaves the traffic for 240–360 s before a fresh one may rejoin, 200–400 m out round the
// player and never on a shut stretch of road. When the cooldown runs out a coin toss decides each check, so it does
// not always come back on the first one. It is out about one time in five.
import * as THREE from 'three';
import { PartBuilder, LAMP } from './car.js';
import { vehicleMaterial, PALETTE } from './materials.js';
import { groundAt } from './terrain.js';
import { beam, geo } from './easter-eggs.js';
import { logEvent } from './event-log.js';
import { pipeGeom, PIPE_R } from './crane-drop.js';
import { PipeSim, PIPE_CELL } from './pipe-physics.js';
import { IMPACT_MAJOR } from './modes/collisions.js';
import { HQ_ON } from './car-hq.js';

const TRUCK_L = 11.8, TRUCK_W = 2.55; // m: the flatbed, bumper to under-ride bar (local +z forward, the cab at the front)
const DECK = 1.45, BUNK = 1.55; // m: the bed's floor, and the top of the timber bunks the load rests on
const DECK_Z0 = -5.7, DECK_Z1 = 2.95; // m: the bed's rear end and the headache rack behind the cab
const PIPES = [9, 12]; // lengths of pipe in a load, fewest and most
const LENGTH = [6.4, 8.2]; // m: each length's own length (the crane's 600 mm steel main)
// the load in rows, bottom up, for each count: they nest in the grooves of the row under them
const LOADS = { 9: [4, 3, 2], 10: [4, 3, 2, 1], 11: [4, 3, 4], 12: [4, 3, 4, 1] }; // (a row of four on three)
const CAR_MASS = 0.67; // a sedan's mass in lengths of pipe (a length weighs about one and a half sedans)
const TOPS = { car: 1.45, suv: 1.7, pickup: 1.55, van: 2.3, bus: 3.0, tourbus: 3.0, tourcoach: 3.6, fire: 2.8, garbage: 3.2, ambulance: 2.8, plow: 2.8, dumpster: 1.35 }; // m: roof heights
// (the photoreal test's cars sit at real heights, half a metre under the toy ones: car-hq.js)
if (HQ_ON) Object.assign(TOPS, { car: 0.9, suv: 1.17, pickup: 1.25 });
const SPILL_HIT = IMPACT_MAJOR; // m/s: closing speed of a hit that bursts the load (15 mph: a Major hit)
const CLEAR = 200; // m: drive this far off and the spill packs up (truck, marks and pipes)
const HAZARD_BLINK = 1.1; // Hz
const SPAWN_GAP = 1; // s between tries to put the truck back on a lane
const SELF_SPILL = 0.10; // a loaded truck that comes up ahead of the player skids its load off this often
const APPROACH = 42; // m: how far ahead of the player that is rolled for
const APPROACH_PER_MS = 0.9; // m of extra look-ahead for each m/s the player is going (so it unfolds in front of them)
const SKID_TIME = 1.2; // s: the skid before the load lets go
const SKID_PUSH = 4.6; // m/s: the sideways shove of the skid (off its line, across the lane)
export const PRESENT = [60, 120]; // s: a loaded flatbed's stint in the traffic, shortest and longest
const AWAY = [240, 360]; // s: then it is off the road this long, so one is about one time in five
const RETURN = 0.5; // chance that it comes back on each check once its away time is up
const RETRY_GAP = 5; // s between those checks
const BAND = [200, 400]; // m from the player that it rejoins in: too far to pop into shot, near enough to meet
const CRANE_CLEAR = 60; // m: it never rejoins this close to a crane's drop zone
const BLOCK_CLEAR = 25; // m: nor this close to an active roadblock band (a dropped block or a spill)

/**
 * Is (x, z) clear of the places a road is shut — an active roadblock band (a dropped crane block, a spill's own
 * pile) or a crane's drop zone — so a special vehicle never rejoins the traffic into a jam or under a hanging
 * block? (The flatbed and the winter plow truck both rejoin by this.)
 */
export function clearRoad(traffic, city, x, z) {
  for (const o of traffic?.obstacles ?? []) {
    const ax = x - o.x, az = z - o.z;
    const u = ax * o.ux + az * o.uz, v = -ax * o.uz + az * o.ux; // along the band, and across it
    if (Math.abs(u) < o.hd + BLOCK_CLEAR && Math.abs(v) < o.hw + BLOCK_CLEAR) return false;
  }
  for (const rt of city?.craneSites?.group?.userData?.runtime ?? []) {
    const s = rt.site;
    if (Math.hypot(s.blockX - x, s.blockZ - z) < CRANE_CLEAR) return false;
  }
  return true;
}
export { AWAY, RETURN, RETRY_GAP, BAND };

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E3 = new THREE.Euler(), P3 = new THREE.Vector3(), S3 = new THREE.Vector3();
const mat = (x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) => M.compose(P3.set(x, y, z), Q.setFromEuler(E3.set(rx, ry, rz, 'YXZ')), S3.set(sx, sy, sz));
const CYL10 = new THREE.CylinderGeometry(1, 1, 1, 10);
const PAINTS = ['#9aa3ad', '#8b949f', '#a7b0ba', '#929ba6', '#a2abb5', '#959ea9', '#a0a9b3', '#8f98a3'];
const BRAKE_MAT = new THREE.MeshBasicMaterial({ color: '#ff2a44' });
/**
 * The flatbed's own skid marks: dark quads laid along each rear wheel's path as it scrubs sideways, in one small
 * mesh of their own so they can be taken away with the rest of the spill. (The player's marks are a shared ring
 * buffer in effects.js, which these must not go into: they have to disappear when the spill does.)
 */
class SkidTrail {
  constructor(parent, max = 220) {
    this.max = max;
    this.pos = new Float32Array(max * 18);
    this.geo = new THREE.BufferGeometry();
    this.attr = new THREE.BufferAttribute(this.pos, 3);
    this.attr.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.attr);
    this.geo.setDrawRange(0, 0);
    this.mat = new THREE.MeshBasicMaterial({
      color: PALETTE.skid, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'flatbed-skid-marks';
    parent.add(this.mesh);
    this.n = 0;
  }

  /** One mark from a to b, `w` wide, lying at height y. */
  mark(ax, az, bx, bz, y, w) {
    if (this.n >= this.max) return;
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
    const nx = (-dz / L) * w * 0.5, nz = (dx / L) * w * 0.5;
    const v = [ax + nx, az + nz, ax - nx, az - nz, bx - nx, bz - nz, ax + nx, az + nz, bx - nx, bz - nz, bx + nx, bz + nz];
    const p = this.pos;
    let i = this.n * 18;
    for (let k = 0; k < 12; k += 2) { p[i++] = v[k]; p[i++] = y; p[i++] = v[k + 1]; }
    this.n++;
    this.geo.setDrawRange(0, this.n * 6);
    this.attr.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
const rectRing = (x, z, yaw, hx, hz) => {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]);
};

/**
 * The flatbed (local +z forward): a red day cab with a headache rack behind it, a steel bed with a timber floor
 * and bunks across it, stake pockets along both sides (the stakes themselves are hinged parts), a tandem rear axle,
 * an under-ride bar with red / white chevrons and the tail lamps. Unbadged.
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
  geo(pb, CYL10, mat(-S * 0.92, 0.95, 2.35, 0.32, 0.9, 0.32, 0, 0, Math.PI / 2), '#b9bdc6'); // fuel tank
  pb.box(S * 0.95, 0.95, 2.35, 0.5, 0.5, 0.7, dark); // battery box
  // wheels: the steer axle and a tandem rear, mudguards over the rear pair
  for (const z of [4.0, -2.75, -4.05]) for (const s of [-1, 1]) {
    pb.wheel(s * 1.0, 0.55, z, 0.55, 0.5, tyre);
    pb.rim(s * 1.262, 0.55, z, 0.34, s, '#b9bdc6'); // round rim and a darker hub cap
    pb.rim(s * 1.274, 0.55, z, 0.11, s, '#7c808c', 6);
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

/** The stakes along one side of the bed, as a part hinged at that side's edge (they fold down when the load goes). */
function streetStakes(S) {
  const pb = new PartBuilder();
  for (const z of STAKES) pb.box(-S * 0.06, 0.55, z, 0.1, 1.1, 0.1, '#5d6068');
  return pb.build().geometry;
}

/**
 * Three yellow ratchet straps over the load, cleat to cleat (up the sides, over the top row: `top` its top, `half`
 * its half-width); and, once they've gone, their ends hanging off the bed.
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
  constructor({ map, city, traffic } = {}, rng = Math.random) {
    this.map = map;
    this.city = city;
    this.traffic = traffic ?? null;
    this.rng = rng;
    this.group = new THREE.Group();
    this.group.name = 'pipe-spill';
    this.hazard = new THREE.MeshBasicMaterial({ color: '#ffb02e', transparent: true, opacity: 1 });
    this.hazardGeo = new THREE.BoxGeometry(0.3, 0.16, 0.1);
    this.state = 'cruising';
    this.clock = 0;
    this.spawnT = 0;
    this.duty = this.stint(); // s left of its stint on the road
    this.away = 0; // s left off the road
    // the truck itself: a normal traffic car, its load strapped down
    this.car = this.buildTruck();
    this.defaultImpact = (closing) => { if (closing >= SPILL_HIT) this.spill(); };
    this.car.onImpact = this.defaultImpact;
  }

  // --- the truck --------------------------------------------------------------------------------------------
  /** The flatbed as a traffic car: body, stakes, the strapped load, hazard lamps and brake lights. */
  buildTruck() {
    const S = 1;
    const root = new THREE.Group();
    root.name = 'flatbed-truck';
    const body = new THREE.Mesh(flatbedBody(S), vehicleMaterial());
    body.castShadow = body.receiveShadow = true;
    root.add(body);
    // the stakes, hinged at each side of the bed (they fold down when the load goes)
    const hinge = (side) => {
      const g = new THREE.Group();
      g.position.set(side * TRUCK_W / 2, DECK, 0);
      const m = new THREE.Mesh(streetStakes(side), vehicleMaterial());
      m.castShadow = true;
      g.add(m);
      root.add(g);
      return g;
    };
    const hingeR = hinge(1), hingeL = hinge(-1);
    // the load: nine to twelve lengths, laid fore and aft, nested in rows
    const zc = (DECK_Z0 + DECK_Z1) / 2, rng = this.rng;
    const n = PIPES[0] + Math.floor(rng() * (PIPES[1] - PIPES[0] + 1));
    const rows = LOADS[n], load = new THREE.Group();
    load.name = 'flatbed-load';
    this.bundle = []; // the load as placed: the spill releases exactly these lengths (makeSim)
    let i = 0;
    rows.forEach((k, row) => {
      for (let j = 0; j < k; j++) {
        const len = LENGTH[0] + rng() * (LENGTH[1] - LENGTH[0]), slack = Math.max(0, (DECK_Z1 - DECK_Z0 - len) / 2 - 0.1);
        const across = (j - (k - 1) / 2) * 2 * PIPE_R, y = BUNK + PIPE_R + row * Math.sqrt(3) * PIPE_R, oz = zc + (rng() * 2 - 1) * slack;
        this.bundle.push({ across, y, oz, len, fromTop: rows.length - 1 - row });
        const mesh = new THREE.Mesh(pipeGeom(len, PAINTS[i % PAINTS.length]), vehicleMaterial());
        mesh.name = `flatbed-pipe-${i++}`;
        mesh.rotation.y = -Math.PI / 2; // (the pipe's axis lies along the bed)
        mesh.position.set(across, y, oz);
        mesh.castShadow = mesh.receiveShadow = true;
        load.add(mesh);
      }
    });
    root.add(load);
    const top = BUNK + 2 * PIPE_R + (rows.length - 1) * Math.sqrt(3) * PIPE_R;
    const half = (rows[rows.length - 1] - 1) * PIPE_R + 0.15;
    const straps = new THREE.Mesh(strapGeometry(S, false, top, half), vehicleMaterial());
    straps.castShadow = true;
    const loose = new THREE.Mesh(strapGeometry(S, true), vehicleMaterial());
    loose.visible = false;
    root.add(straps, loose);
    // hazard lamps at the corners: dark until the load goes
    const hazards = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const m = new THREE.Mesh(this.hazardGeo, this.hazard);
      m.position.set(sx * (TRUCK_W / 2 - 0.25), sz > 0 ? 1.22 : 1.12, sz > 0 ? 5.6 : DECK_Z0 - 0.06);
      m.visible = false;
      root.add(m);
      hazards.push(m);
    }
    // brake lights: a bright overlay just proud of the tail lamps (the traffic shows it while braking)
    const bp = new PartBuilder();
    for (const s of [-1, 1]) bp.box(s * 0.95, 1.12, DECK_Z0 - 0.1, 0.4, 0.2, 0.04, '#ffffff');
    const brake = new THREE.Mesh(bp.build().geometry, BRAKE_MAT);
    brake.visible = false;
    root.add(brake);
    root.visible = false; // (shown when the traffic puts it on a lane)
    this.traffic.scene.add(root);
    this.truck = { root, hingeR, hingeL, straps, loose, load, hazards };
    const model = { root, brake, length: TRUCK_L, width: TRUCK_W };
    const offsets = [4.0, 1.3, -1.3, -4.0];
    return {
      id: 'flatbed', kind: 'flatbed', flatbed: true, hasSpilled: false, hasRolledAutonomousSpill: false, model, half: TRUCK_L / 2, offsets,
      cruise: 10 + this.rng() * 1.5, accel: 4.2, mass: 4,
      knock: null, soft: 0, pull: 0, dwell: 0, served: null,
      pos: { x: 0, z: 0, dx: 0, dz: 1 }, bump: { x: 0, z: 0, vx: 0, vz: 0 },
      circles: offsets.map(() => ({ x: 0, z: 0, r: 1.28 })), speed: 0, stuck: 0, ghost: 0, path: null,
    };
  }

  /** A fresh stint on the road, in seconds. */
  stint() { return PRESENT[0] + this.rng() * (PRESENT[1] - PRESENT[0]); }

  /** How long it stays off the road, in seconds. */
  cooldown() { return AWAY[0] + this.rng() * (AWAY[1] - AWAY[0]); }

  /**
   * Is (x, z) clear of the places a road is shut — an active roadblock band (a dropped crane block, a spill's own
   * pile) or a crane's drop zone — so the truck never rejoins the traffic into a jam or under a hanging block?
   */
  clearSpot(x, z) {
    return clearRoad(this.traffic, this.city, x, z);
  }

  /**
   * Stand the loaded flatbed at a fixed lane spot (a story set-piece), waiting for its cue. It stays out of the
   * ambient stint / recycle cycle and never skids its load off on its own until it is released.
   */
  stationTruck(spot, player) {
    const car = this.car;
    if (!car || !spot) return false;
    if (this.spot) this.pack();
    this.skid = null;
    this.marks?.dispose?.();
    this.marks = null;
    const i = this.traffic.cars.indexOf(car);
    if (i >= 0) this.traffic.cars.splice(i, 1);
    car.hasSpilled = false;
    car.hasRolledAutonomousSpill = true; // a staged truck waits, it never rolls the dice
    car.fixed = true; // a clip does not shove the waiting truck
    car.noAvoid = true; // a scripted chase car clips it instead of steering round it
    car.hold = false;
    car.knock = null;
    car.bump.x = car.bump.z = car.bump.vx = car.bump.vz = 0;
    car.weave = 0;
    this.traffic.enterEdge(car, spot.edge, spot.dir, spot.lane, spot.s);
    car.path.sample(car.s, car.pos);
    car.speed = 0;
    car.yaw = null;
    this.traffic.place(car);
    car.model.root.visible = true;
    car.parked = true;
    car.kerb = true; // ordinary traffic sees it at the kerb and goes round it
    car.hold = true;
    this.traffic.cars.push(car);
    this.player = player;
    this.duty = 1e9;
    this.away = 0;
    this.spawnT = 0;
    this.state = 'cruising';
    return true;
  }

  /**
   * Put the truck on a lane in the 200–400 m band round the player (out of shot where possible, and never on a
   * shut stretch of road), and into the traffic.
   */
  spawnTruck(player) {
    const car = this.car;
    this.spawnT = SPAWN_GAP;
    let ok = false;
    for (let i = 0; i < 6 && !ok; i++) { // a few draws: a spot in a shut zone is thrown back
      ok = this.traffic.spawnNear(car, player.pos.x, player.pos.z, BAND[0], BAND[1])
        || this.traffic.spawnNear(car, player.pos.x, player.pos.z, BAND[0], BAND[1] * 1.3, false);
      if (ok && !this.clearSpot(car.pos.x, car.pos.z)) { car.path = null; car.model.root.visible = false; ok = false; }
    }
    if (!ok) return false;
    if (!this.traffic.cars.includes(car)) this.traffic.cars.push(car);
    car.model.root.visible = true;
    car.hold = false;
    car.fixed = false;
    car.parked = false;
    car.hasRolledAutonomousSpill = false; // a fresh load gets its own roll of the dice
    this.state = 'cruising';
    this.duty = this.stint();
    this.away = 0;
    return true;
  }

  /**
   * Its stint done: take the loaded truck off the road for a while (only once the camera can't see it, so nothing
   * pops), so there is a flatbed about about half the time. A fresh loaded one joins when the time is up.
   */
  retire() {
    const car = this.car, i = this.traffic.cars.indexOf(car);
    if (i >= 0) this.traffic.cars.splice(i, 1);
    car.path = null;
    car.speed = 0;
    car.knock = null;
    car.hasRolledAutonomousSpill = false;
    car.model.root.visible = false;
    this.away = this.cooldown();
    this.duty = this.stint();
    this.spawnT = 0;
    this.state = 'away';
  }

  // --- per frame --------------------------------------------------------------------------------------------
  /**
   * Every frame: keep the truck on the road (spawn it again if a reset left it off a lane), run the pipes on if
   * the load has gone, and pack it away once the player has driven clear. Run after the player's car has moved
   * (main.js), so a pipe's shove lands this frame.
   */
  update(dt, player) {
    this.player = player;
    this.clock += dt;
    const car = this.car;
    if (!car) return;
    if (!car.path) {
      if (this.away > 0) { this.away = Math.max(0, this.away - dt); return; } // off the road: no flatbed about for now
      if ((this.spawnT -= dt) > 0) return;
      // its cooldown is over: a coin toss decides whether it comes back on this check, so it doesn't always
      // reappear the moment the clock runs out
      if (this.rng() >= RETURN || !this.spawnTruck(player)) this.spawnT = RETRY_GAP;
      return;
    }
    if (this.skid) { this.runSkid(dt); return; } // it is skidding in: the load lets go at the end of it
    if (!car.hasSpilled) {
      this.rollAutonomous(player);
      // its stint on the road runs down: once it is out of shot, it leaves the traffic for as long again
      if ((this.duty -= dt) <= 0 && !this.traffic.sight?.sees(car.pos.x, car.pos.z)) this.retire();
      return;
    }
    // a mode reset may have put the truck somewhere else: its spill stays where it was, so pack it away
    if (this.spot && Math.hypot(car.pos.x - this.x, car.pos.z - this.z) > 12) { this.pack(); return; }
    if (!this.spot) return;
    this.hazard.opacity = (this.clock * HAZARD_BLINK) % 1 < 0.5 ? 1 : 0.12;
    this.age = (this.age ?? 0) + dt;
    this.live(dt, player);
    const d = Math.hypot(car.pos.x - player.pos.x, car.pos.z - player.pos.z);
    if (d > CLEAR) this.reload(player);
  }

  // --- the truck losing its load on its own ------------------------------------------------------------------
  /**
   * A loaded truck that has come up ahead of the player rolls for a skid once, and never again: the dice are rolled
   * the first time it is inside the look-ahead (a little longer the faster the player is going, so they see it
   * unfold in front of them), and the flag on the car keeps it from re-rolling frame after frame.
   */
  rollAutonomous(player) {
    const car = this.car;
    if (car.hasRolledAutonomousSpill || car.knock || car.fixed) return;
    const hx = Math.sin(player.heading), hz = Math.cos(player.heading);
    const dx = car.pos.x - player.pos.x, dz = car.pos.z - player.pos.z;
    const ahead = dx * hx + dz * hz;
    const reach = APPROACH + Math.max(0, Math.hypot(player.vel.x, player.vel.y)) * APPROACH_PER_MS;
    if (ahead <= 0 || Math.hypot(dx, dz) > reach) return; // not in front of the player, or too far off yet
    if (car.speed < 2) return; // (a truck sitting at a light rolls when it pulls away, not while it waits)
    car.hasRolledAutonomousSpill = true; // one roll, however long it stays ahead of them
    if (this.rng() < SELF_SPILL) this.startSkid(player);
  }

  /**
   * The tyres let go: a screech, and the truck shoved off its line with the body swinging out. It slides and spins
   * on the traffic's own knocked-car physics (traffic.impulse), so it brakes, scrubs to a stop and ends crooked,
   * all on the road where the traffic can see it. The load stays strapped on until the skid is over (runSkid).
   */
  startSkid(player) {
    const car = this.car, yaw = car.yaw ?? Math.atan2(car.pos.dx, car.pos.dz);
    const side = this.rng() < 0.5 ? 1 : -1; // it bites one way: right of its lane, or across the centre line
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    this.traffic.impulse(car, rx * side * SKID_PUSH - fx * 1.2, rz * side * SKID_PUSH - fz * 1.2,
      car.pos.x - fx * car.half * 0.6, car.pos.z - fz * car.half * 0.6);
    if (car.knock) car.knock.w = side * 0.55; // … and slews round, so it ends at a crooked stop
    car.model.brake.visible = true;
    this.marks = new SkidTrail(this.group);
    this.skid = { t: 0, last: new Map(), markT: 0 };
    const pl = player.pos;
    this.audio?.sfx?.tireScreech?.(Math.hypot(car.pos.x - pl.x, car.pos.z - pl.z));
    logEvent('skid', 'spill', { street: car.edge?.name, x: Math.round(car.pos.x), z: Math.round(car.pos.z) });
  }

  /** The skid running: a mark under each rear wheel, then the load lets go (spill). */
  runSkid(dt) {
    const sk = this.skid, root = this.truck.root;
    sk.t += dt;
    if ((sk.markT -= dt) <= 0) { // (the wheels' tracks, sampled every few frames)
      sk.markT = 0.03;
      const yaw = root.rotation.y, cos = Math.cos(yaw), sin = Math.sin(yaw), y = root.position.y + 0.03;
      for (const lx of [-1.0, 1.0]) for (const lz of [-2.75, -4.05]) {
        const x = root.position.x + lx * cos + lz * sin, z = root.position.z - lx * sin + lz * cos;
        const key = `${lx}:${lz}`, was = sk.last.get(key);
        if (was && Math.hypot(x - was.x, z - was.z) > 0.05) this.marks.mark(was.x, was.z, x, z, y, 0.26);
        sk.last.set(key, { x, z });
      }
    }
    if (sk.t >= SKID_TIME) { this.skid = null; this.spill('skid'); }
  }

  // --- the spill --------------------------------------------------------------------------------------------
  /** The ground for the pipes — the surface's height over CELL m columns (terrain plus slab, cached). */
  groundEnv() {
    const surface = this.city.surface, cache = new Map(), C = PIPE_CELL;
    const raw = (ix, iz) => {
      const k = ix * 131072 + iz;
      let h = cache.get(k);
      if (h === undefined) { h = surface?.heightAt?.((ix + 0.5) * C, (iz + 0.5) * C) ?? 0; cache.set(k, h); }
      return h;
    };
    return { height: (ix, iz) => groundAt((ix + 0.5) * C, (iz + 0.5) * C) + raw(ix, iz) };
  }

  /**
   * The load and its spill: 9–12 lengths of pipe stacked on the bed up to four rows high, let go from the top down,
   * each with its own shove off the bed (a fling across the street, a shot back off the end, a slide and a spin),
   * then it's all physics: they bounce, roll, cross, pile up and run into whatever is there (pipe-physics.js).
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
      filter: (it) => !it.tag?.cut, // (the truck is its boxes; trench walls are below the street)
    });
    const r = this.rng, phi = s.yaw - Math.PI / 2, q = [0, Math.sin(phi / 2), 0, Math.cos(phi / 2)];
    const lx = (x) => [cos * x, -sin * x], lz = (z) => [sin * z, cos * z]; // the truck's own axes in the world
    const load = this.bundle.map((p) => ({ ...p, y: gy + p.y })); // (the lengths really strapped on the bed)
    // their parts in it: one or two off the top thrown clear across the street (fliers), one shot back off the end
    // of the bed, two or three that catch an end as they land and slew round
    const pickOf = (list, k) => { const out = []; list = list.slice(); while (out.length < k && list.length) out.push(list.splice((r() * list.length) | 0, 1)[0]); return out; };
    const fliers = pickOf(load.filter((p) => p.fromTop <= 1), 2 + (r() < 0.5 ? 1 : 0));
    const backs = pickOf(load.filter((p) => !fliers.includes(p)), 1 + (r() < 0.5 ? 1 : 0));
    const spinners = pickOf(load, 4 + ((r() * 2) | 0));
    for (const p of load) {
      const [ax, az] = lx(S * p.across), [bx, bz] = lz(p.oz);
      // the shove: off the open side (the top ones and the open side's first, hardest), a lift, a slide fore or
      // aft, a yaw, the swing as it drops clear, the roll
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

  /**
   * A hard enough hit, or the end of a skid: the straps let go, the pipes come off and the truck stops where it is
   * (`cause` is 'hit' or 'skid', for the event log).
   */
  spill(cause = 'hit') {
    const car = this.car;
    if (!car || car.hasSpilled || !car.path) return;
    this.skid = null;
    car.hasSpilled = true;
    car.fixed = true; // (traffic.impulse leaves it be: it stops here)
    car.parked = true; // (not recycled while the spill is out)
    car.hold = true; // no throttle: a traffic car standing still, brakes on
    car.speed = 0;
    car.knock = null; // (a skid's slide ends here: the truck is stopped, not sliding)
    car.yaw = car.yaw ?? Math.atan2(car.pos.dx, car.pos.dz);
    car.bump.x = car.bump.z = car.bump.vx = car.bump.vz = 0;
    const yaw = car.yaw ?? Math.atan2(car.pos.dx, car.pos.dz);
    const x = car.pos.x, z = car.pos.z;
    this.x = x;
    this.z = z;
    const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw), w = car.edge?.w ?? 8;
    this.spot = { x, z, yaw, S: 1, cx: x, cz: z, fx, fz, rx, rz, kn: w / 2, kf: w / 2, edge: car.edge };
    this.edge = car.edge;
    // the truck's own parts: the load gone, the straps gone, the stakes folded, the hazards on
    const T = this.truck;
    car.yaw = yaw;
    T.root.rotation.y = yaw; // the crooked stop the skid left it at
    T.root.rotation.z = 0; // … standing level again
    T.load.visible = false;
    T.straps.visible = false;
    T.loose.visible = true;
    for (const m of T.hazards) m.visible = true;
    this.hazard.opacity = 1;
    this.sim = this.makeSim(this.spot, this.groundEnv());
    this.pipes = this.sim.bodies.map((b, i) => {
      const mesh = new THREE.Mesh(pipeGeom(b.h * 2, PAINTS[i % PAINTS.length]), vehicleMaterial());
      mesh.name = `pipe-spill-pipe-${i}`;
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      return { mesh, b };
    });
    this.posePipes();
    this.clanged = false;
    this.t = 0;
    this.age = 0;
    this.bandT = 0;
    this.band();
    this.state = 'spilling';
    const pl = this.player?.pos;
    this.audio?.sfx?.strapSnap?.(pl ? Math.hypot(x - pl.x, z - pl.z) : 30);
    logEvent('spawn', 'spill', { street: car.edge?.name, x: Math.round(x), z: Math.round(z), pipes: this.pipes.length, cause });
  }

  /** Every pipe's mesh where its body is. */
  posePipes() {
    for (const { mesh, b } of this.pipes) {
      mesh.position.set(b.x, b.y, b.z);
      mesh.quaternion.set(b.qx, b.qy, b.qz, b.qw);
    }
  }

  /**
   * The spill running: the stakes folding, the pipes stepped on with every car round them (the player's and the
   * traffic's), each car given what the pipes did to it; clangs as they hit; parked cars in the way woken into the
   * traffic so they can be shoved; the traffic's roadblock kept over the pile.
   */
  live(dt, player) {
    this.t += dt;
    const t = this.t, T = this.truck, sim = this.sim;
    const fold = Math.min(1.75, 1.75 * (t / 0.35) ** 2);
    T.hingeR.rotation.z = -fold; // the stakes fold down, both sides
    T.hingeL.rotation.z = fold;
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
      if (o === this.car || !o.circles?.length || (o.pool && !o.path) || (o.elev ?? 0) > 1.5 || (o.pos.x - cx) ** 2 + (o.pos.z - cz) ** 2 > R2) continue;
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
   * The traffic's roadblock: one band across the carriageway over the stretch of the street the truck and the pipes
   * on it reach (re-measured as they roll), so the traffic there stops short of the pile both ways.
   */
  band() {
    const s = this.spot, q = this.traffic?.obstacles;
    if (!q || !s) return;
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
    for (const { b } of this.pipes ?? []) { take(b.x - b.ax * b.h, b.z - b.az * b.h); take(b.x + b.ax * b.h, b.z + b.az * b.h); }
    for (const o of this.obstacles ?? []) { const i = q.indexOf(o); if (i >= 0) q.splice(i, 1); }
    const um = (u0 + u1) / 2;
    this.obstacles = [{ x: s.cx + s.fx * um, z: s.cz + s.fz * um, ux: s.fx, uz: s.fz, hw: Math.max(s.kn, s.kf) + 0.5, hd: (u1 - u0) / 2 + PIPE_R + 0.4 }];
    q.push(...this.obstacles);
  }

  /** Where the spill is while it's out (for the radar and the ?events panel), else null. */
  marker() {
    const car = this.car;
    if (!car?.hasSpilled || !this.spot) return null;
    return { kind: 'spill', x: this.x, z: this.z, street: this.edge?.name, age: this.age ?? 0 };
  }

  /**
   * Pack the spill away: the pipes, the skid marks, the roadblock; the load back on the bed. The truck
   * stays where traffic put it until spawnTruck moves it on.
   */
  pack() {
    const car = this.car;
    if (car?.hasSpilled) logEvent('clear', 'spill', { street: this.edge?.name, age: Math.round(this.age ?? 0) });
    for (const p of this.pipes ?? []) {
      this.group.remove(p.mesh);
      p.mesh.geometry.dispose();
    }
    this.pipes = null;
    this.marks?.dispose(); // the skid marks (only a skid leaves any)
    this.marks = null;
    this.skid = null;
    this.sim = null;
    this.spot = null;
    this.edge = null;
    const q = this.traffic?.obstacles;
    for (const o of this.obstacles ?? []) { const i = q?.indexOf(o) ?? -1; if (i >= 0) q.splice(i, 1); }
    this.obstacles = null;
    this.age = 0;
    this.hazard.opacity = 1;
    const T = this.truck;
    for (const m of T.hazards) m.visible = false;
    T.load.visible = true;
    T.straps.visible = true;
    T.loose.visible = false;
    T.hingeR.rotation.z = T.hingeL.rotation.z = 0;
    if (car) {
      car.hasSpilled = false;
      car.hasRolledAutonomousSpill = false; // a fresh load can lose it on its own again
      car.knock = null;
      car.fixed = false;
      car.noAvoid = false;
      car.parked = false;
      car.kerb = false;
      car.hold = false;
      car.speed = car.cruise * 0.5;
      car.stuck = 0;
      car.ghost = 0;
    }
    this.state = 'cruising';
  }

  /** Pack it away and put a fresh loaded flatbed into the traffic, out of the player's sight. */
  reload(player) {
    this.pack();
    this.spawnTruck(player);
  }
}
