// crane-recovery.js — the Crane-Style Recovery RTE: a flatbed recovery truck at the kerb, outriggers
// deployed and amber strobes going, its blue claw crane hoisting a broken-down sedan beside the bed
// as the player approaches. Civilian traffic merges out of the blocked lanes into the open lane(s) while the
// crane works. Hit the recovery truck above dropMph (15 mph by default) and the hoist cable snaps:
// the car falls under gravity, bounces on its suspension, throws sparks and a metallic clang, then
// lies smoking on the road as a solid traffic obstacle. The whole cluster is a lightweight
// static/kinematic scene that despawns once the player is more than clearDist (100 m) away.
//
// Tuning is exported and mutable on ambient.recoveryTuning (also window.__chicago.ambient).
import * as THREE from 'three';
import { PartBuilder, buildCarModel, LAMP } from './car.js';
import { vehicleMaterial, toon } from './materials.js';
import { groundAt } from './terrain.js';
import { beam, geo } from './easter-eggs.js';
import { MPH } from './modes/collisions.js';

export const CRANE_RECOVERY_TUNING = {
  minLanes: 2, // lane metadata minimum (two-way streets may have 1 lane each way: traffic then passes in the oncoming lane)
  spawnMin: 84, // m: nearest distance from the player a scene may spawn
  spawnMax: 98, // m: farthest (kept inside clearDist so a fresh cluster never self-despawns)
  spawnAhead: 0.05, // fraction of the spawn distance that must be ahead of the player's heading
  clearDist: 100, // m: whole cluster (truck, boom, cable, car, smoke source) despawns immediately past this
  curbGap: 0.18, // m: truck flank to kerb
  lateralGap: 0.35, // m: gap between the recovery truck's road-side flank and the broken-down car
  passHalfWidth: 1.15, // m: half a civilian car, for the open-lane fit test
  passClearance: 0.55, // m: extra lateral margin between the broken car and a passing car
  liftStartDist: 78, // m: hoist starts once the player is inside this range
  liftHeight: 3.4, // m: full hoist height of the car above the road (clears the flatbed)
  hoistSpeedMin: 0.35, // m/s of hoist at a crawl (also the minimum lift rate)
  hoistSpeedGain: 0.055, // m/s of hoist per m/s of player closing speed
  hoistSpeedMax: 2.4, // m/s cap on hoist rate
  dropMph: 15, // mph: hitting the truck strictly above this snaps the cable
  gravity: 9.81, // m/s²: full rigid-body gravity on the dropped car
  restitution: 0.22, // vertical bounce kept on road contact
  bounceMin: 0.9, // m/s: impacts below this settle instead of bouncing
  bounceFriction: 0.62, // horizontal speed kept per bounce
  suspensionStiffness: 95, // body spring on the dropped car
  suspensionDamping: 8.5, // body damper
  suspensionKick: 0.14, // m/s of body slam per m/s of landing impact
  settleStiffness: 78, // righting torque stiffness once landed
  settleDamping: 9.5, // righting torque damping
  groundFriction: 5.5, // m/s² scrubbed while sliding on the road
  boomTipY: 8.2, // m above the truck root at full extension (claw crane head)
  boomMinExt: 0.55, // fraction of full boom length when stowed
  boomStowAngle: 1.45, // rad: stowed boom lies rearward along the flatbed (+ = rearward, away from the cab)
  boomStowDrop: 0.55, // rad: lower luff angle while stowed
  cableShowProgress: 0.14, // hoist progress at which the cable sling draws taut
  mergeAhead: 48, // m before the scene where blocked-lane traffic begins merging (picker keeps this run-up inside the lane)
  mergeBehind: 11, // m after the scene before traffic returns to its lane
  smokeRate: 12, // puffs per second from the dropped car's hood
  smokeSize: 0.95, // base smoke puff size
  smokeLife: 1.7, // s per smoke puff (persistent emitter while in range)
  sparks: 28, // sparce count on the landing burst
};

export const TRUCK_LEN = 11.6;
export const TRUCK_WID = 2.55;
export const TRUCK_HALF_L = TRUCK_LEN / 2;
export const TRUCK_HALF_W = TRUCK_WID / 2;
export const CAR_LEN = 4.8;
export const CAR_WID = 2.3;
export const CAR_HALF_L = CAR_LEN / 2;
export const CAR_HALF_W = CAR_WID / 2;
export const CAR_Z = -0.65; // truck-local z of the broken car (clear of both outrigger pairs)
export const COM_Y = 0.72; // car centre of mass above its wheels
export const SLING_TOP_Y = 2.75; // top shackle above the car's wheels (wheel-base coords)
export const OUTRIGGER_Z = [2.6, -4.0];
export const OUTRIGGER_X = 1.95;
const TRUCK_HALF_SCENE = TRUCK_HALF_L + 1.3;
const HOOK_DROP = 1.06; // claw hub lifting eye below the boom tip
const SLING_ANCHOR_Y = SLING_TOP_Y + 0.22;
const TRUCK_COLLIDER_R = 1.3;
const CAR_COLLIDER_R = 1.12;
const CAR_OFFSETS = [-1.45, 0, 1.45];
const BOOM_COLORS = ['#3d70c9', '#2f5fb5', '#244a91'];
const CLAW_BASE = { x: -0.35, y: 1.42, z: 1.25 }; // crane slew post at the front of the flatbed, behind the cab guard
const CYL10 = new THREE.CylinderGeometry(1, 1, 1, 10);
const _gm = new THREE.Matrix4(), _gq = new THREE.Quaternion(), _ge = new THREE.Euler(), _gp = new THREE.Vector3(), _gs = new THREE.Vector3();
const gmat = (x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) => _gm.compose(_gp.set(x, y, z), _gq.setFromEuler(_ge.set(rx, ry, rz, 'YXZ')), _gs.set(sx, sy, sz));

const CIVIL = ['#c8433a', '#3a74ff', '#3f9a55', '#8892a6', '#f2f0ea', '#e8a33a'];

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _dir = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** Lateral layout of the scene relative to a street centreline (all offsets +right). */
export function recoveryLayout(e, T = CRANE_RECOVERY_TUNING) {
  const halfW = e.w / 2;
  const latT = halfW - T.curbGap - TRUCK_HALF_W; // recovery truck axis
  const carX = TRUCK_HALF_W + T.lateralGap + CAR_HALF_W; // truck-local +x is toward the road centre
  const latC = latT - carX; // broken car axis
  const innerLat = latC - CAR_HALF_W; // street-side edge of the whole occupied strip
  const openLimit = innerLat - T.passHalfWidth - T.passClearance; // furthest-right lane centre that stays clear
  return { halfW, latT, latC, carX, innerLat, openLimit };
}

// --- geometry helpers --------------------------------------------------------------------------------
function boomSectionGeom(w, color) {
  const pb = new PartBuilder();
  beam(pb, [0, 0, 0], [1, 0, 0], w, color);
  return pb.build().geometry;
}

function flatbedTruck() {
  const pb = new PartBuilder();
  const yel = '#f0b52a', yelDeep = '#c08c1c', white = '#e8ebee', blue = '#2f5fb5', blueDeep = '#244a91', blueHi = '#3d70c9', steel = '#8f939d', dark = '#2d2f36';
  const deck = '#3a3e48', deckHi = '#525767', glass = '#243747', tyre = '#23242b', red = '#d4323b', cream = '#f4f1e8';
  // ladder chassis, rear underrun bar and hitch
  pb.box(0, 0.72, -0.1, 1.95, 0.28, 10.9, dark);
  pb.box(0, 0.62, -5.68, 2.35, 0.26, 0.16, dark);
  pb.box(0, 0.86, -5.74, 0.46, 0.24, 0.1, steel);
  // cab at the front: white upper body, blue lower panels and bumper
  pb.box(0, 2.02, 4.08, 2.42, 1.86, 2.72, white);
  pb.box(0, 1.14, 4.28, 2.46, 0.42, 2.26, blue);
  pb.box(0, 0.86, 5.56, 2.5, 0.42, 0.28, blue);
  pb.box(0, 1.82, 5.47, 1.34, 0.56, 0.1, dark); // grille
  for (let k = 0; k < 3; k++) pb.box(0, 1.67 + k * 0.15, 5.535, 1.08, 0.045, 0.03, steel);
  pb.box(0, 2.54, 5.47, 2.02, 0.7, 0.075, glass); // windscreen
  pb.box(0, 3.0, 4.05, 2.12, 0.14, 1.7, white); // roof
  pb.box(0, 3.07, 3.5, 1.7, 0.2, 0.46, white); // roof fairing
  for (const s of [-1, 1]) {
    pb.box(s * 1.225, 2.52, 4.12, 0.055, 0.66, 1.12, glass); // side window
    pb.box(s * 0.92, 1.34, 5.585, 0.42, 0.22, 0.08, '#fff4d2', LAMP.head);
    pb.box(s * 1.36, 2.5, 5.02, 0.2, 0.36, 0.26, dark); // mirror
    pb.box(s * 1.28, 2.36, 5.02, 0.16, 0.07, 0.07, dark);
    pb.box(s * 1.23, 1.6, 3.6, 0.04, 1.0, 0.08, '#b9bdc4'); // door edge
    pb.box(s * 1.04, 0.98, 4.85, 0.24, 0.12, 0.72, steel); // step
    pb.box(s * 1.08, 0.72, 3.25, 0.3, 0.48, 0.8, dark); // under-cab locker
  }
  // cab guard behind the cab
  for (const s of [-1, 1]) pb.box(s * 0.96, 1.95, 2.16, 0.12, 1.72, 0.12, dark);
  pb.box(0, 2.78, 2.16, 2.06, 0.12, 0.12, dark);
  pb.box(0, 2.27, 2.16, 1.9, 0.08, 0.08, yelDeep);
  for (const s of [-0.5, 0.5]) pb.box(s, 2.0, 2.16, 0.08, 1.52, 0.08, yelDeep);
  // flatbed deck: slab, tread strips, yellow side rails, tie-downs and tool lockers
  pb.box(0, 1.01, -1.86, 2.5, 0.3, 7.62, deck);
  for (let z = -5.38; z < 1.86; z += 0.62) pb.box(0, 1.168, z, 2.26, 0.03, 0.12, deckHi);
  for (const s of [-1, 1]) {
    pb.box(s * 1.225, 1.22, -1.86, 0.1, 0.14, 7.62, yelDeep);
    pb.box(s * 1.245, 1.02, -1.86, 0.055, 0.3, 7.2, '#4a4e58');
    for (const z of [-4.85, -3.05, -1.25, 0.55, 1.55]) pb.box(s * 1.283, 1.2, z, 0.05, 0.12, 0.16, steel);
    pb.box(s * 1.04, 0.72, -2.0, 0.26, 0.5, 1.55, dark);
    pb.box(s * 1.18, 0.72, -2.0, 0.04, 0.36, 1.25, deckHi);
  }
  // tail board: red/cream chevrons, yellow plate, tail lamps, amber markers, mudflaps
  for (let k = 0; k < 6; k++) pb.box(-1.0 + k * 0.4, 1.12, -5.69, 0.34, 0.16, 0.08, k % 2 ? cream : red);
  pb.box(0, 0.94, -5.73, 0.56, 0.24, 0.08, '#f2c230');
  pb.box(0, 0.94, -5.775, 0.44, 0.13, 0.02, dark);
  for (const s of [-1, 1]) {
    pb.box(s * 0.92, 0.94, -5.69, 0.36, 0.22, 0.08, red, LAMP.tail);
    pb.box(s * 0.72, 1.37, -5.69, 0.2, 0.16, 0.08, '#ffae32', LAMP.amber);
    pb.box(s * 1.04, 0.52, -5.52, 0.18, 0.34, 0.62, '#3b3e47');
  }
  // wheels: steer axle and rear axle
  for (const z of [4.05, -3.55]) {
    for (const s of [-1, 1]) {
      pb.wheel(s * 1.04, 0.57, z, 0.57, 0.46, tyre);
      pb.box(s * 1.1, 1.17, z, 0.4, 0.08, 1.32, dark); // mudguard lip
    }
    pb.box(0, 0.82, z, 1.86, 0.2, 1.25, '#25272e');
  }
  // outriggers deployed: beams, jack legs and pads
  for (const z of OUTRIGGER_Z) for (const s of [-1, 1]) {
    beam(pb, [s * 0.9, 0.98, z], [s * OUTRIGGER_X, 0.98, z], 0.18, yelDeep);
    pb.box(s * OUTRIGGER_X, 0.53, z, 0.22, 0.94, 0.22, steel);
    pb.box(s * (OUTRIGGER_X - 0.13), 0.76, z, 0.3, 0.34, 0.32, yel);
    pb.box(s * OUTRIGGER_X, 0.08, z, 0.86, 0.16, 0.86, '#555861');
  }
  // crane slew pedestal at the front of the flatbed, painted to match the cab
  pb.box(CLAW_BASE.x, 1.23, CLAW_BASE.z, 1.02, 0.14, 1.02, dark);
  geo(pb, CYL10, gmat(CLAW_BASE.x, 1.36, CLAW_BASE.z, 0.42, 0.24, 0.42), blueDeep);
  pb.box(CLAW_BASE.x, 1.6, CLAW_BASE.z - 0.3, 0.66, 0.42, 0.34, blue);
  pb.box(CLAW_BASE.x - 0.42, 1.55, CLAW_BASE.z, 0.16, 0.5, 0.56, blueHi);
  pb.box(CLAW_BASE.x + 0.42, 1.55, CLAW_BASE.z, 0.16, 0.5, 0.56, blueHi);
  // exhaust stack behind the cab
  pb.box(-1.07, 2.25, 2.72, 0.15, 1.55, 0.15, steel);
  pb.box(-1.07, 3.05, 2.72, 0.19, 0.12, 0.19, dark);
  return pb.build().geometry;
}

/** Blue claw frame at the crane head: a slung cross-frame with four hooked fingers that grab the car. */
function clawGeom() {
  const pb = new PartBuilder();
  const blue = '#2f5fb5', blueDeep = '#244a91', blueHi = '#3d70c9', steel = '#8f939d', dark = '#2d2f36';
  pb.box(0, 0.02, 0, 0.52, 0.36, 0.46, dark); // swivel block
  pb.box(0, 0.25, 0, 0.34, 0.14, 0.34, steel);
  pb.box(0, -0.25, 0, 0.26, 0.44, 0.26, steel); // down ram
  pb.box(0, -0.5, 0, 0.38, 0.18, 0.38, blueDeep);
  pb.box(0, -0.73, 0, 0.64, 0.32, 0.64, blue); // hub
  pb.box(0, -0.9, 0, 0.74, 0.14, 0.74, blueDeep);
  for (const sz of [-1, 1]) {
    pb.box(0, -1.0, sz * 1.38, 3.1, 0.18, 0.24, blueHi); // crossbar
    for (const sx of [-1, 1]) {
      beam(pb, [sx * 0.28, -0.88, sz * 0.28], [sx * 1.24, -0.98, sz * 1.38], 0.11, blueDeep);
      pb.box(sx * 1.55, -0.93, sz * 1.45, 0.3, 0.3, 0.3, blueDeep); // knuckle
      pb.box(sx * 1.36, -1.25, sz * 1.62, 0.09, 0.4, 0.09, dark); // finger ram
      beam(pb, [sx * 1.55, -1.06, sz * 1.45], [sx * 1.55, -1.46, sz * 1.45], 0.14, blue);
      beam(pb, [sx * 1.55, -1.46, sz * 1.45], [sx * 1.32, -1.6, sz * 1.3], 0.13, blueDeep);
      pb.box(sx * 1.27, -1.63, sz * 1.26, 0.2, 0.12, 0.2, dark); // rubber grip pad
    }
  }
  pb.box(0, -1.0, 0, 0.26, 0.16, 3.0, blueHi); // spine tying the crossbars
  pb.box(0, -1.1, 0, 0.26, 0.18, 0.26, steel); // lifting eye
  return pb.build().geometry;
}

function boomRamGeom() {
  const pb = new PartBuilder();
  const steel = '#8f939d', dark = '#2d2f36';
  beam(pb, [0.18, -0.36, 0], [1.05, -0.18, 0], 0.2, dark); // sleeve
  beam(pb, [1.0, -0.19, 0], [1.6, -0.08, 0], 0.13, steel); // rod
  pb.box(1.62, -0.08, 0, 0.16, 0.3, 0.28, dark);
  return pb.build().geometry;
}

function slingGeom() {
  const pb = new PartBuilder();
  const strap = '#3566bd', steel = '#8d929c', blue = '#244a91';
  const topY = SLING_TOP_Y;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      beam(pb, [sx * 0.98, 0.42, sz * 1.55], [sx * 1.04, 1.25, sz * 1.35], 0.11, strap); // under the sill
      beam(pb, [sx * 1.04, 1.25, sz * 1.35], [sx * 0.62, topY - 0.34, sz * 0.35], 0.11, strap); // up the flank
      beam(pb, [sx * 0.62, topY - 0.34, sz * 0.35], [0, topY - 0.1, 0], 0.115, strap); // up to the shackle
    }
  }
  beam(pb, [-0.9, topY - 0.14, 0], [0.9, topY - 0.14, 0], 0.13, blue); // spreader
  pb.box(0, topY + 0.04, 0, 0.28, 0.22, 0.28, steel); // shackle block
  pb.box(0, topY + 0.18, 0, 0.14, 0.12, 0.14, strap);
  return pb.build().geometry;
}

// --- the scene cluster --------------------------------------------------------------------------------
export class CraneRecoveryStop {
  constructor({ scene, map, city, traffic, effects, audio, player, spot, amber, hazardGeo, barGeo }) {
    Object.assign(this, { scene, map, city, traffic, effects, audio, player, spot });
    const T = CRANE_RECOVERY_TUNING;
    this.x = spot.x; this.z = spot.z;
    this.truckX = spot.x; this.truckZ = spot.z;
    this.yaw = spot.yaw;
    this.cosYaw = Math.cos(this.yaw); this.sinYaw = Math.sin(this.yaw);
    this.fx = Math.sin(this.yaw); this.fz = Math.cos(this.yaw);
    this.rx = -this.fz; this.rz = this.fx;
    this.halfW = spot.halfW;
    this.latT = spot.latT;
    this.openLat = spot.openLat;
    this.carLocalX = spot.carLocalX;
    this.carX = this.truckX + this.cosYaw * this.carLocalX + CAR_Z * this.sinYaw;
    this.carZ = this.truckZ - this.sinYaw * this.carLocalX + CAR_Z * this.cosYaw;
    this.groundY = groundAt(this.truckX, this.truckZ);
    this.carGroundY = groundAt(this.carX, this.carZ);
    this.dist = Infinity;
    this.clock = 0;
    this.swayT = Math.random() * 6.28;
    this.progress = 0;
    this.swing = T.boomStowAngle;
    this.luff = 0;
    this.boomLen = 0;
    this.extend = T.boomMinExt;
    this.swingN = 0; this.extN = 0; this.hoistN = 0;
    this.carLift = 0;
    this.headLocal = { x: CLAW_BASE.x, y: CLAW_BASE.y, z: CLAW_BASE.z };
    this.state = 'approach'; // approach → falling → landed
    this.suspY = 0; this.suspV = 0;
    this.fall = null;
    this.smokeOn = false; this.smokeAcc = 0;
    this.droppedCar = null;
    this.disposed = false;
    this.geos = [];

    // scene container: truck rig, hoisted/falling car and cable all live under one group
    const group = new THREE.Group();
    group.name = 'crane-recovery-cluster';
    scene.add(group);
    this.group = group;

    const mat = vehicleMaterial();
    const root = new THREE.Group();
    root.name = 'crane-recovery-truck';
    root.position.set(this.truckX, this.groundY, this.truckZ);
    root.rotation.order = 'YXZ';
    root.rotation.y = this.yaw;
    group.add(root);
    this.root = root;

    // flatbed recovery truck with deployed outriggers and body lamps
    const truckGeom = flatbedTruck();
    const truckMesh = new THREE.Mesh(truckGeom, mat);
    truckMesh.castShadow = truckMesh.receiveShadow = true;
    truckMesh.name = 'crane-recovery-rig';
    root.add(truckMesh);
    this.geos.push(truckGeom);

    // flashing amber strobes: cab roof pair, cab-guard beacon and rear deck corners
    const strobes = [
      [-0.6, 3.2, 4.25, 0.34, 0.22, 0.34], [0.6, 3.2, 4.25, 0.34, 0.22, 0.34],
      [0, 2.94, 2.16, 0.28, 0.2, 0.26],
      [-1.07, 1.42, -5.45, 0.26, 0.2, 0.3], [1.07, 1.42, -5.45, 0.26, 0.2, 0.3],
    ];
    for (const [lx, ly, lz, sx, sy, sz] of strobes) {
      const m = new THREE.Mesh(barGeo, amber);
      m.position.set(lx, ly, lz);
      m.scale.set(sx, sy, sz);
      root.add(m);
    }

    // rotating and telescoping rear boom on the crane's slew ring
    const pivot = new THREE.Group();
    pivot.name = 'crane-recovery-boom';
    pivot.position.set(CLAW_BASE.x, CLAW_BASE.y, CLAW_BASE.z);
    root.add(pivot);
    this.boomPivot = pivot;
    const luff = new THREE.Group();
    luff.name = 'crane-recovery-boom-luff';
    pivot.add(luff);
    this.boomLuff = luff;

    const baseG = boomSectionGeom(0.42, BOOM_COLORS[0]);
    const midG = boomSectionGeom(0.32, BOOM_COLORS[1]);
    const outerG = boomSectionGeom(0.24, BOOM_COLORS[2]);
    const ramG = boomRamGeom();
    this.geos.push(baseG, midG, outerG, ramG);
    this.boomBase = new THREE.Mesh(baseG, mat);
    this.boomMid = new THREE.Mesh(midG, mat);
    this.boomOuter = new THREE.Mesh(outerG, mat);
    const ram = new THREE.Mesh(ramG, mat);
    for (const m of [this.boomBase, this.boomMid, this.boomOuter, ram]) {
      m.castShadow = true;
      luff.add(m);
    }

    const headG = clawGeom();
    this.geos.push(headG);
    const head = new THREE.Group();
    head.name = 'crane-recovery-claw';
    const headMesh = new THREE.Mesh(headG, mat);
    headMesh.castShadow = true;
    head.add(headMesh);
    root.add(head);
    this.headGroup = head;
    this.clawMesh = headMesh;

    // hoist cable: hangs down from the hook block to the car's sling
    const cableG = new THREE.BoxGeometry(0.075, 1, 0.075).translate(0, -0.5, 0);
    this.geos.push(cableG);
    const cable = new THREE.Mesh(cableG, toon('#26272d'));
    cable.name = 'crane-recovery-cable';
    cable.castShadow = true;
    cable.visible = false;
    group.add(cable);
    this.cable = cable;

    // broken-down civilian sedan, rigged on its sling, hazard lamps blinking
    const carModel = buildCarModel('sedan', CIVIL[(Math.random() * CIVIL.length) | 0]);
    if (carModel.beam) carModel.beam.visible = false;
    carModel.brake.visible = false;
    carModel.root.position.set(0, -COM_Y, 0);
    const carRoot = new THREE.Group();
    carRoot.name = 'crane-recovery-car';
    carRoot.rotation.order = 'YXZ';
    carRoot.position.set(this.carX, this.carGroundY + COM_Y, this.carZ);
    carRoot.rotation.y = this.yaw;
    carRoot.add(carModel.root);
    group.add(carRoot);
    this.carRoot = carRoot;
    this.carModel = carModel;
    this.carShadow = carModel.root.getObjectByName('contact-shadow');
    this.carPivotY = carModel.wheelR ?? 0.34;

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const lamp = new THREE.Mesh(hazardGeo, amber);
        lamp.position.set(sx * (CAR_HALF_W - 0.32), 0.88, sz * (CAR_HALF_L - 0.06));
        lamp.scale.set(1.05, 1.05, 1.05);
        carModel.root.add(lamp);
      }
    }

    const slingG = slingGeom();
    this.geos.push(slingG);
    const sling = new THREE.Mesh(slingG, mat);
    sling.name = 'crane-recovery-sling';
    sling.castShadow = true;
    sling.position.set(0, -this.carPivotY, 0);
    carModel.body.add(sling);
    this.sling = sling;

    // traffic merge zone: civilian cars in the occupied lanes merge into the open lane(s)
    this.zone = {
      edge: spot.edge, dir: spot.dir, x: this.truckX, z: this.truckZ,
      dx: spot.dx, dz: spot.dz, rx: spot.rx, rz: spot.rz,
      openLat: spot.openLat, halfLen: TRUCK_HALF_SCENE + 0.5,
      ahead: T.mergeAhead, behind: T.mergeBehind,
    };
    traffic.recoveryZones ?? (traffic.recoveryZones = []);
    traffic.recoveryZones.push(this.zone);

    // solid parked recovery truck in the traffic list (player collides via traffic.impulse)
    const offsets = [-4.5, -2.25, 0, 2.25, 4.5];
    this.truckCar = {
      id: 'ambient-recovery-truck', kind: 'truck', parked: true, fixed: true, prop: false, mass: 20,
      model: { root, brake: { visible: false }, length: TRUCK_LEN, width: TRUCK_WID },
      half: TRUCK_HALF_L, offsets, halfW: TRUCK_HALF_W + 0.05, elev: 0, caught: false,
      path: null, speed: 0, yaw: this.yaw, knock: null, soft: 0, pull: 0, dwell: 0, served: null,
      bump: { x: 0, z: 0, vx: 0, vz: 0 },
      pos: { x: this.truckX, z: this.truckZ, dx: this.fx, dz: this.fz },
      circles: offsets.map((o) => ({ x: this.truckX + this.fx * o, z: this.truckZ + this.fz * o, r: TRUCK_COLLIDER_R })),
      onImpact: (hit, px, pz) => this.onTruckImpact(hit, px, pz),
      recoveryZone: this.zone,
    };
    traffic.cars.push(this.truckCar);

    this.setBoomPose(0);
    this.placeSuspendedCar();
  }

  /** Truck-local (x: toward road centre, y up, z forward) to world. */
  localToWorld(lx, ly, lz, out) {
    out.set(
      this.truckX + lx * this.cosYaw + lz * this.sinYaw,
      this.groundY + ly,
      this.truckZ - lx * this.sinYaw + lz * this.cosYaw,
    );
    return out;
  }

  /** Position the flatbed crane boom, claw frame and car lift from the hoist progress (0…1). */
  setBoomPose(progress) {
    const T = CRANE_RECOVERY_TUNING;
    const swingN = smooth(0, 0.26, progress);
    const extN = smooth(0.06, 0.5, progress);
    const hoistN = smooth(0.2, 1, progress);
    const dx = this.carLocalX - CLAW_BASE.x, dz = CAR_Z - CLAW_BASE.z;
    const reachXZ = Math.hypot(dx, dz);
    const rise = Math.max(1, T.boomTipY - CLAW_BASE.y);
    const luffLift = Math.atan2(rise, reachXZ);
    const maxLen = Math.hypot(rise, reachXZ);
    const swingLift = Math.atan2(-dz, dx);
    const swing = T.boomStowAngle + (swingLift - T.boomStowAngle) * swingN;
    const luff = luffLift - T.boomStowDrop * (1 - swingN);
    const ext = T.boomMinExt + (1 - T.boomMinExt) * extN;
    const L = maxLen * ext;

    this.swing = swing; this.luff = luff; this.extend = ext; this.boomLen = L;
    this.swingN = swingN; this.extN = extN; this.hoistN = hoistN;
    this.boomPivot.rotation.y = swing;
    this.boomLuff.rotation.z = luff;
    const s1 = L * 0.34, s2 = L * 0.33, s3 = L * 0.34;
    this.boomBase.scale.x = s1; this.boomBase.position.x = 0;
    this.boomMid.scale.x = s2; this.boomMid.position.x = s1 * 0.95;
    this.boomOuter.scale.x = s3; this.boomOuter.position.x = (s1 + s2) * 0.94;

    const hr = L * Math.cos(luff);
    this.headLocal = {
      x: CLAW_BASE.x + Math.cos(swing) * hr,
      y: CLAW_BASE.y + L * Math.sin(luff),
      z: CLAW_BASE.z - Math.sin(swing) * hr,
    };
    this.headGroup.position.set(this.headLocal.x, this.headLocal.y, this.headLocal.z);
    this.headGroup.rotation.y = 0; // the claw frame stays square to the car below it
    const open = 0.7 + 0.3 * smooth(0.12, 0.62, progress);
    this.clawMesh.scale.set(open, 1, open);
    this.carLift = T.liftHeight * hoistN;
  }

  placeSuspendedCar() {
    const sw = (0.006 + 0.014 * this.hoistN) * this.hoistN;
    const pitch = Math.sin(this.swayT * 1.15) * sw;
    const roll = Math.sin(this.swayT * 0.9 + 1.3) * sw * 0.8;
    this.carRoot.position.set(this.carX, this.carGroundY + this.carLift + COM_Y, this.carZ);
    this.carRoot.rotation.set(pitch, this.yaw, roll);
    this.carModel.body.position.y = this.carPivotY;
    if (this.carShadow) this.carShadow.visible = this.carLift < 0.05; // (on the hook: no patch hanging under it)
    this.carRoot.updateMatrixWorld(true);
  }

  /** Point the hoist cable from the hook block (world `top`) to the sling apex (world `anchor`). */
  placeCable(top, anchor) {
    _dir.copy(anchor).sub(top);
    const len = _dir.length();
    if (len < 0.05) { this.cable.visible = false; return; }
    _dir.divideScalar(len);
    this.cable.visible = true;
    this.cable.position.copy(top);
    this.cable.scale.set(1, Math.max(0.1, len), 1); // geometry hangs along local -Y
    _q.setFromUnitVectors(_down, _dir);
    this.cable.quaternion.copy(_q);
  }

  /** Is the player's car touching (or a hair off) the recovery truck's collision circles? */
  playerNearTruck(slack = 1.0) {
    const P = this.player;
    if (!P?.pos) return false;
    const hx = Math.sin(P.heading ?? 0), hz = Math.cos(P.heading ?? 0);
    const circles = P.circles?.length ? P.circles : [{ off: 0, r: 1.2 }];
    for (const c of circles) {
      const cx = P.pos.x + hx * c.off, cz = P.pos.z + hz * c.off;
      for (const q of this.truckCar.circles) {
        if (Math.hypot(cx - q.x, cz - q.z) <= c.r + q.r + slack) return true;
      }
    }
    return false;
  }

  /** traffic.impulse callback when any car hits the recovery truck; only the player can trip the drop. */
  onTruckImpact(hit, px, pz) {
    if (this.disposed || this.state !== 'approach') return;
    const P = this.player;
    if ((P?.impact ?? 0) + 0.05 < hit) return; // (a shove from traffic, not the player's car)
    if (!this.playerNearTruck(1.2)) return;
    const threshold = CRANE_RECOVERY_TUNING.dropMph * MPH;
    if (hit > threshold) this.release(hit);
  }

  /** Snap the cable and let the car fall under full gravity. */
  release(hit = 0) {
    if (this.state !== 'approach') return;
    this.state = 'falling';
    this.cable.visible = false;
    this.sling.visible = false;
    const r = this.carRoot;
    this.fall = {
      x: r.position.x, y: r.position.y, z: r.position.z,
      vx: 0, vy: 0, vz: 0,
      yaw: this.yaw, pitch: r.rotation.x, roll: r.rotation.z,
      wx: (Math.random() - 0.5) * 0.36, wy: (Math.random() - 0.5) * 0.24, wz: (Math.random() - 0.5) * 0.36,
      bounces: 0, time: 0, landed: false, justLanded: false, landedImpact: 0, hit,
    };
    this.suspY = 0; this.suspV = 0;
    this.audio?.sfx?.strapSnap?.(this.dist);
  }

  /** Integrate the dropped car: full gravity, ground contacts, rigid bounce and suspension spring. */
  updateDrop(dt) {
    const T = CRANE_RECOVERY_TUNING, f = this.fall;
    if (!f) return;
    f.time += dt;
    const g = Math.max(0.01, T.gravity);
    const steps = Math.max(1, Math.min(6, Math.ceil(dt / 0.008)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      f.vy -= g * h;
      f.x += f.vx * h; f.z += f.vz * h; f.y += f.vy * h;
      f.pitch += f.wx * h; f.roll += f.wz * h; f.yaw += f.wy * h;
      if (f.landed) {
        f.wx += (-T.settleStiffness * f.pitch - T.settleDamping * f.wx) * h;
        f.wz += (-T.settleStiffness * f.roll - T.settleDamping * f.wz) * h;
        f.wy *= Math.exp(-4.5 * h);
        const sp = Math.hypot(f.vx, f.vz);
        if (sp > 1e-4) {
          const dec = Math.min(sp, T.groundFriction * h);
          f.vx -= (f.vx / sp) * dec; f.vz -= (f.vz / sp) * dec;
        }
      } else {
        const damp = Math.exp(-0.08 * h);
        f.wx *= damp; f.wz *= damp; f.wy *= damp;
      }
      // body-on-suspension spring (visual bounce, wheels stay on the chassis)
      this.suspV += (-T.suspensionStiffness * this.suspY - T.suspensionDamping * this.suspV) * h;
      this.suspY += this.suspV * h;
      if (this.suspY < -0.26) { this.suspY = -0.26; if (this.suspV < 0) this.suspV *= -0.25; }
      else if (this.suspY > 0.2) { this.suspY = 0.2; if (this.suspV > 0) this.suspV = 0; }

      // lowest car corner for the current tilt
      _q.setFromEuler(_e.set(f.pitch, 0, f.roll, 'YXZ'));
      let minY = Infinity;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        _v.set(sx * CAR_HALF_W, sy * COM_Y, sz * CAR_HALF_L).applyQuaternion(_q);
        if (_v.y < minY) minY = _v.y;
      }
      const contactY = groundAt(f.x, f.z) - minY;
      if (f.y <= contactY) {
        const impact = -f.vy;
        f.y = contactY;
        if (!f.landed) {
          f.landed = true;
          f.justLanded = true;
          f.landedImpact = Math.max(0, impact);
        }
        if (impact > T.bounceMin) {
          f.vy = impact * T.restitution;
          this.suspV -= Math.min(impact, 11) * T.suspensionKick;
          const signX = Math.random() < 0.5 ? -1 : 1, signZ = Math.random() < 0.5 ? -1 : 1;
          f.wx += (Math.random() - 0.5) * 0.4 + signX * Math.min(0.5, impact * 0.04);
          f.wz += (Math.random() - 0.5) * 0.4 + signZ * Math.min(0.5, impact * 0.04);
          f.vx *= T.bounceFriction; f.vz *= T.bounceFriction;
          if (f.bounces > 0) this.onBounce(f, impact);
          f.bounces++;
        } else {
          f.vy = f.vy > 0.4 ? f.vy * 0.25 : 0;
        }
      }
      if (f.landed && Math.hypot(f.vx, f.vz) < 0.03 && Math.abs(f.vy) < 0.08) { f.vx = 0; f.vz = 0; if (Math.abs(f.vy) < 0.3) f.vy = 0; }
    }
    f.pitch = clamp(f.pitch, -0.65, 0.65);
    f.roll = clamp(f.roll, -0.65, 0.65);

    this.carRoot.position.set(f.x, f.y, f.z);
    this.carRoot.rotation.set(f.pitch, f.yaw, f.roll);
    this.carModel.body.position.y = this.carPivotY + this.suspY;
    if (this.carShadow) this.carShadow.visible = !!f.landed;
    this.carRoot.updateMatrixWorld(true);
    if (this.droppedCar) this.updateDroppedObstacle(f);
    if (f.justLanded) {
      f.justLanded = false;
      this.onLanded(f, f.landedImpact);
    }
  }

  /** First contact with the road: sparks, metallic impact audio, smoke, and a live road obstacle. */
  onLanded(f, impact) {
    const T = CRANE_RECOVERY_TUNING;
    this.smokeOn = true;
    this.smokeAcc = 0.8;
    // sparks thrown out from under the car where it slams the asphalt
    const n = Math.max(8, Math.min(36, Math.round(T.sparks)));
    for (let i = 0; i < 3; i++) {
      const off = (i - 1) * 1.25;
      const sx = f.x + this.fx * off + (Math.random() - 0.5) * 0.7;
      const sz = f.z + this.fz * off + (Math.random() - 0.5) * 0.7;
      this.effects?.sparks?.burst?.(sx, groundAt(sx, sz) + 0.14, sz, i === 0 ? -1 : 1, Math.ceil(n / 3));
    }
    // initial smoke burst, then the persistent hood emitter
    for (let i = 0; i < 9; i++) this.emitSmokePuff(true);
    // the metallic drop clang
    this.audio?.sfx?.metalImpact?.(this.dist, 1);
    this.addDroppedObstacle(f);
  }

  /** Secondary bounce: quieter clank and a few more sparks. */
  onBounce(f, impact) {
    if (impact > 1.8) {
      this.audio?.sfx?.metalImpact?.(this.dist, clamp(0.35 + impact * 0.08, 0.3, 0.7));
      this.effects?.sparks?.burst?.(f.x, groundAt(f.x, f.z) + 0.12, f.z, Math.random() < 0.5 ? -1 : 1, 6);
    }
  }

  addDroppedObstacle(f) {
    if (this.droppedCar) return;
    const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
    const car = {
      id: 'ambient-recovery-car', kind: 'sedan', parked: true, fixed: true, prop: false, mass: 1.3,
      model: { root: this.carRoot, brake: this.carModel.brake, length: CAR_LEN, width: CAR_WID },
      half: CAR_HALF_L, offsets: CAR_OFFSETS.slice(), halfW: CAR_HALF_W,
      elev: 0, caught: false, path: null, speed: 0, yaw: f.yaw, knock: null, soft: 0, pull: 0, dwell: 0, served: null,
      bump: { x: 0, z: 0, vx: 0, vz: 0 },
      pos: { x: f.x, z: f.z, dx: fx, dz: fz },
      circles: CAR_OFFSETS.map((o) => ({ x: f.x + fx * o, z: f.z + fz * o, r: CAR_COLLIDER_R })),
      recoveryZone: this.zone,
    };
    this.traffic.cars.push(car);
    this.droppedCar = car;
    this.updateDroppedObstacle(f);
  }

  updateDroppedObstacle(f) {
    const car = this.droppedCar;
    if (!car) return;
    const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
    car.pos.x = f.x; car.pos.z = f.z; car.pos.dx = fx; car.pos.dz = fz; car.yaw = f.yaw;
    for (let i = 0; i < car.circles.length; i++) {
      const o = CAR_OFFSETS[i];
      car.circles[i].x = f.x + fx * o;
      car.circles[i].z = f.z + fz * o;
    }
  }

  /** One smoke puff at the car's hood (body-local point, converted through its current tilt/suspension). */
  emitSmokePuff(burst = false) {
    const T = CRANE_RECOVERY_TUNING;
    const smoke = this.effects?.smoke;
    if (!smoke || !this.carModel) return;
    _v.set(
      0.12 + (Math.random() - 0.5) * 0.38,
      1.02 - this.carPivotY + (Math.random() - 0.5) * 0.14,
      1.28 + (Math.random() - 0.5) * 0.32,
    );
    this.carModel.body.localToWorld(_v);
    const k = burst ? 1.25 : 1;
    smoke.spawn(
      _v.x, _v.y, _v.z,
      this.rx * (0.15 + Math.random() * 0.75) + (Math.random() - 0.5) * 0.45,
      (1.35 + Math.random() * 1.25) * (burst ? 1.15 : 1),
      this.rz * (0.15 + Math.random() * 0.75) + (Math.random() - 0.5) * 0.45,
      T.smokeSize * k * (0.78 + Math.random() * 0.5),
      T.smokeLife * (0.8 + Math.random() * 0.4),
    );
  }

  emitSmoke(dt) {
    this.smokeAcc = Math.min(5, this.smokeAcc + dt * Math.max(0, CRANE_RECOVERY_TUNING.smokeRate));
    while (this.smokeAcc >= 1) {
      this.smokeAcc -= 1;
      this.emitSmokePuff(false);
    }
  }

  update(dt, player) {
    if (this.disposed) return;
    if (player) this.player = player;
    const T = CRANE_RECOVERY_TUNING;
    this.clock += dt;
    this.swayT += dt;
    const px = player.pos.x, pz = player.pos.z;
    const dx = this.truckX - px, dz = this.truckZ - pz;
    const dist = Math.hypot(dx, dz);
    this.dist = dist;

    if (this.state === 'approach') {
      // fallback check: a player impact recorded last frame while still touching the truck
      const impact = player.impact ?? 0;
      if (impact > T.dropMph * MPH && this.playerNearTruck(1.1)) this.release(impact);

      if (this.state === 'approach' && dist <= T.liftStartDist) {
        const vx = player.vel?.x ?? 0, vz = player.vel?.y ?? 0;
        const closing = dist > 1e-3 ? Math.max(0, (vx * dx + vz * dz) / dist) : 0;
        const rate = Math.min(T.hoistSpeedMax, T.hoistSpeedMin + T.hoistSpeedGain * closing);
        this.progress = Math.min(1, this.progress + (rate / Math.max(0.5, T.liftHeight)) * dt);
      }
      if (this.state === 'approach') {
        this.setBoomPose(this.progress);
        this.placeSuspendedCar();
        // cable runs from the hook block to the sling apex once the boom is over the car
        this.localToWorld(this.headLocal.x, this.headLocal.y - HOOK_DROP, this.headLocal.z, _v);
        const attached = this.progress >= T.cableShowProgress;
        this.sling.visible = true;
        if (attached) {
          _v2.set(0, SLING_ANCHOR_Y - this.carPivotY, 0);
          this.carModel.body.localToWorld(_v2);
          this.placeCable(_v, _v2);
        } else this.cable.visible = false;
      }
    }

    if (this.state === 'falling' || this.state === 'landed') {
      this.updateDrop(dt);
      this.cable.visible = false;
      this.sling.visible = false;
      if (this.fall?.landed) this.state = 'landed';
    }

    if (this.smokeOn) this.emitSmoke(dt);
  }

  /** Light box-pile contacts live on the moving-truck cluster; the recovery scene has none. */
  contactBoxes() {
    return 0;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.smokeOn = false;
    for (const car of [this.truckCar, this.droppedCar]) {
      if (!car) continue;
      const i = this.traffic.cars.indexOf(car);
      if (i >= 0) this.traffic.cars.splice(i, 1);
    }
    const zi = this.traffic.recoveryZones?.indexOf(this.zone) ?? -1;
    if (zi >= 0) this.traffic.recoveryZones.splice(zi, 1);
    this.droppedCar = null;
    this.scene.remove(this.group);
    for (const g of this.geos) g?.dispose?.();
    this.geos.length = 0;
    if (this.carModel) {
      this.carModel.built?.geometry?.dispose?.();
      this.carModel.brake?.geometry?.dispose?.();
      this.carModel.root?.traverse?.((o) => { if (o.material?.userData?.own) o.material.dispose(); });
    }
  }
}
