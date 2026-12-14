// crane-drop.js — the shared construction-crane rig and the flatbed spill's steel pipe geometry.
//
// The crane used to drop a load across a side street as a rare one-off event. It now stands at the
// city's construction sites (crane-sites.js), parked on the walk with its telescopic boom out over the
// kerb lane while the concrete block (crane-block.js) hangs from its hook. `craneTruck()` builds the truck
// body and `craneBoom(reach, tipY)` the boom, which rides on its own pivot so the rig can swing it round
// as the player approaches.
//
// The steel pipe below belongs to the flatbed's spill (pipe-spill.js): one length of 600 mm steel main,
// its socket joint and dark bore.
import * as THREE from 'three';
import { PartBuilder } from './car.js';
import { beam, geo } from './easter-eggs.js';

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E3 = new THREE.Euler(), P3 = new THREE.Vector3(), S3 = new THREE.Vector3();
const mat = (x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) => M.compose(P3.set(x, y, z), Q.setFromEuler(E3.set(rx, ry, rz, 'YXZ')), S3.set(sx, sy, sz));
const CYL8 = new THREE.CylinderGeometry(1, 1, 1, 8);
const RING = new THREE.TorusGeometry(1, 0.2, 4, 8);
const TRUCK_W = 2.55, TRUCK_L = 11.6; // m: the crane truck parked on the walk

export const BOOM = { x: 0.35, y: 2.55, z: -1.3, tipZ: 0.1 }; // the boom's foot on the deck, and its head's offset

/**
 * The rig: a big all-terrain crane truck parked along the kerb, local +z down the street and local +x
 * out over the road, its outriggers on the paving. This is the body only: the boom (craneBoom) rides on
 * its own pivot at BOOM, so the rig can swing it round over the lanes and back along the walk.
 */
export function craneTruck() {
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
    pb.box(s * 0.85, 1.15, 5.62, 0.5, 0.26, 0.1, '#fffbe6'); // headlight
    pb.box(s * (TRUCK_W / 2 + 0.14), 2.9, 4.9, 0.07, 0.2, 0.55, dark); // mirror arm
  }
  pb.box(0, 1.05, 5.66, 2.5, 0.42, 0.18, steel); // bumper
  pb.box(0, 1.95, 5.66, 1.5, 0.55, 0.06, '#5a5b61'); // grille
  pb.box(0, 3.12, 4.3, 1.9, 0.14, 1.4, cream); // roof
  pb.box(0.5, 3.26, 3.9, 0.26, 0.16, 0.26, '#ffa72a'); // amber beacon
  pb.box(-0.64, 3.21, 3.9, 0.5, 0.2, 0.5, steel); // air intake
  // rear: chevron board and tail lights
  pb.box(0, 2.2, -5.62, 2.3, 0.9, 0.1, '#f4f2ec');
  for (let k = 0; k < 5; k++) pb.box(-0.95 + k * 0.48, 2.2, -5.68, 0.22, 0.85, 0.04, k % 2 ? red : '#f4f2ec');
  for (const s of [-1, 1]) pb.box(s * 0.85, 1.2, -5.63, 0.4, 0.24, 0.08, '#ff3046');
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
  pb.box(0.3, 3.5, -2.4, 0.24, 0.16, 0.24, '#ffa72a'); // amber beacon
  return pb.build().geometry;
}

/**
 * The boom: three telescopic sections luffing up and out to `reach`, the luffing ram, and the boom head
 * with its sheave, hook block and stowed sling. Its origin is the boom's foot (BOOM), so turning the mesh
 * about its own y swings the boom round the slew ring.
 */
export function craneBoom(reach, tipY = 12.3) {
  const pb = new PartBuilder();
  const yel = '#f0b52a', yelDeep = '#c08c1c', steel = '#8d929c', dark = '#3a3b42';
  const px = BOOM.x, py = BOOM.y, pz = BOOM.z, tipZ = BOOM.tipZ;
  // three telescopic sections, the first two-thirds of the boom
  const at = (t) => [px + (reach - px) * t, py + (tipY - py) * t, pz + (tipZ - pz) * t];
  const w = [0.44, 0.33, 0.24];
  for (let i = 0; i < 3; i++) beam(pb, at(i * 0.34), at(0.36 + i * 0.34), w[i], i === 0 ? yel : yelDeep);
  beam(pb, [0.55, 2.3, -0.4], at(0.3), 0.16, steel); // luffing ram
  // the boom head: sheave, hook block and a stowed sling
  geo(pb, CYL8, mat(reach, tipY, tipZ, 0.2, 0.3, 0.2, 0, 0, Math.PI / 2), steel);
  pb.box(reach, tipY - 0.35, tipZ, 0.13, 0.5, 0.13, steel);
  pb.box(reach, tipY - 0.72, tipZ, 0.36, 0.26, 0.22, dark);
  geo(pb, RING, mat(reach, tipY - 0.95, tipZ, 0.16, 0.16, 0.16, 0, Math.PI / 2), steel);
  const g = pb.build().geometry;
  g.translate(-px, -py, -pz); // pivot on the boom's foot
  return g;
}

/**
 * Where the boom head is when the boom is swung `swing` rad about the slew ring: the offset from its
 * resting place over the block, in the rig's own frame.
 */
export function boomSway(reach, tipY, swing) {
  const ox = reach - BOOM.x, oz = BOOM.tipZ - BOOM.z;
  const cs = Math.cos(swing), ss = Math.sin(swing);
  return { dx: ox * cs + oz * ss - ox, dz: oz * cs - ox * ss - oz };
}

/**
 * One length of steel pipe (about 320 mm across, axis along local x, centred on its own axis) — every
 * pipe is its own mesh, so they can hang together and scatter when they hit the road.
 */
export const PIPE_R = 0.3; // m: a 600 mm steel main, big enough to read as a roadblock
export function pipeGeom(len, color) {
  const pb = new PartBuilder();
  geo(pb, CYL8, mat(0, 0, 0, PIPE_R, len, PIPE_R, 0, 0, Math.PI / 2), color); // the pipe
  geo(pb, CYL8, mat(-len / 2 + 0.3, 0, 0, PIPE_R * 1.16, 0.34, PIPE_R * 1.16, 0, 0, Math.PI / 2), '#8d7c63'); // socket joint
  for (const s of [-1, 1]) geo(pb, CYL8, mat(s * (len / 2 + 0.005), 0, 0, PIPE_R * 0.78, 0.03, PIPE_R * 0.78, 0, 0, Math.PI / 2), '#2f2f33'); // dark bore
  return pb.build().geometry;
}
