// stadium.js — shared Week 2 stadium landmarks and clean entrance props: the south tailgate lot, the fan
// drop-off curb stop on S Special Olympics Dr, the players' / VIP side gate on the stadium's west wall, the
// stadium medical bay on the south wall, the 520 S Michigan pick-up stop, and the Day 3 highway escape point.
import * as THREE from 'three';
import { PartBuilder } from '../../car.js';
import { vehicleMaterial } from '../../materials.js';
import { groundAt } from '../../terrain.js';
import { SLAB_H } from '../../mapData.js';

export const STADIUM = Object.freeze({
  center: Object.freeze({ x: 792, z: 1806 }),
  lot: Object.freeze({ cx: 792, cz: 2040, rx: 40, rz: 52, y: 0.42 }),
  fanDropoff: Object.freeze({ x: 699.4, z: 2038.5 }), // fan drop-off on S Special Olympics Dr, beside the stadium
  vipEntrance: Object.freeze({ x: 697, z: 1806 }), // Players' / VIP side gate stop on the stadium's west path
  vipGate: Object.freeze({ x: 702, z: 1806 }), // flush players' / VIP gate on the west stadium wall
  medicalStop: Object.freeze({ x: 792, z: 1916 }), // ambulance pickup zone on the south stadium path
  medicalBay: Object.freeze({ x: 792, z: 1898 }), // flush Stadium Medical Bay on the south wall
  patient: Object.freeze({ x: 792, z: 1908 }), // Dwayne's stretcher spot at the medical bay doorway (hidden until loading)
  tailgateFire: Object.freeze({ x: 792, z: 2040 }), // centre of the south tailgate lot
  rivalIdle: Object.freeze({ x: 771.5, z: 2043 }), // rival fan's muscle car idling near the west lot exit (Days 2 & 3)
  rivalCrashCar: Object.freeze({ x: 764.5, z: 2036.8, yaw: 0.45 }), // parked car the rival clips on the way out
  rivalCrashGrill: Object.freeze({ x: 767.8, z: 2040.4, yaw: 0.3 }), // tailgate grill the rival clips before the car
  pursuitStart: Object.freeze({ x: 690, z: 2032 }), // suspect on S Special Olympics Dr, stadium perimeter
  playerPursuitStart: Object.freeze({ x: 1535, z: 1461 }), // Officer Lawson starts on Solidarity Dr beside the Adler Planetarium, heading west toward the Shedd Aquarium
  escapePoint: Object.freeze({ x: -1125, z: 1133 }), // Eisenhower Expressway westbound escape trigger
  hydrantSpot: Object.freeze({ x: 735, z: 2047 }), // hydrant moved near the tailgate lot entrance (Day 2)
  pickup520: Object.freeze({ x: 154.45, z: 1170.05 }), // 520 S Michigan Ave kerb stop (Days 1 & 4)
  lobby520: Object.freeze({ x: 143.4, z: 1174.6 }), // 520 S Michigan Ave building entrance
  alley520: Object.freeze({ x: 88.7, z: 1174.6 }), // back service alley behind 520 S Michigan (Day 4 pickup reroute)
  backDoor520: Object.freeze({ x: 90.92, z: 1174.6 }), // west (alley) doorway of 520 S Michigan, flush on the wall
  busStart: Object.freeze({ x: 153.5, z: 1080.1 }), // S Michigan Ave north of the 520 stop, facing south
  taxiStart: Object.freeze({ x: 153.9, z: 1101.3 }), // S Michigan Ave north of the 520 stop, facing south
});

/** The tailgate fire spots (first fire + the rival's crash car and grill) that fans must stand well back from. */
export const TAILGATE_FIRE_ZONE = Object.freeze([
  Object.freeze({ x: STADIUM.tailgateFire.x, z: STADIUM.tailgateFire.z }),
  Object.freeze({ x: STADIUM.rivalCrashCar.x, z: STADIUM.rivalCrashCar.z }),
  Object.freeze({ x: STADIUM.rivalCrashGrill.x, z: STADIUM.rivalCrashGrill.z }),
]);

/** World height at (x, z) including the campus slab / lot surface. */
export function surfaceY(city, x, z) {
  return groundAt(x, z) + Math.max(0, city?.surface?.heightAt ? city.surface.heightAt(x, z) : 0);
}

function finishGate(group, mesh) {
  return {
    group,
    dispose() {
      group.removeFromParent();
      mesh.geometry?.dispose?.();
    },
  };
}

/** A modest flush lobby doorway at 520 S Michigan Ave (fans exit here on Day 1, Dwayne waits here on Day 4). */
export function buildLobbyEntrance(city) {
  const x = STADIUM.lobby520.x, z = STADIUM.lobby520.z;
  const pb = new PartBuilder();
  const NAVY = '#14264a', ORANGE = '#f27a24', GLASS = '#202a38', FRAME = '#c9ccd6';
  for (const sx of [-1.85, 1.85]) pb.box(sx, 1.55, 0.09, 0.22, 3.1, 0.18, FRAME); // jambs
  pb.box(0, 3.12, 0.09, 4.0, 0.24, 0.2, FRAME); // lintel
  pb.box(0, 1.45, 0.05, 3.4, 2.85, 0.08, GLASS); // dark glass double doors
  pb.box(0, 1.45, 0.09, 0.08, 2.8, 0.1, FRAME); // centre mullion
  for (const sx of [-0.35, 0.35]) pb.box(sx, 1.35, 0.14, 0.06, 0.55, 0.06, '#e6e2d8'); // door pulls
  pb.box(0, 3.32, 0.62, 4.2, 0.2, 1.1, NAVY); // shallow canopy
  pb.box(0, 3.28, 1.16, 4.2, 0.12, 0.06, ORANGE); // canopy orange trim
  pb.box(0, 3.62, 0.18, 4.1, 0.38, 0.1, NAVY); // header sign
  pb.box(0, 3.62, 0.24, 2.6, 0.12, 0.06, '#f4efe2');
  const group = new THREE.Group();
  group.name = 'week2-520-michigan-lobby';
  const mesh = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
  mesh.castShadow = true;
  group.add(mesh);
  group.position.set(x, surfaceY(city, x + 0.5, z), z);
  group.rotation.y = Math.PI / 2; // faces east, onto S Michigan Ave
  return finishGate(group, mesh);
}

/** Small flush service doorway on the alley (west) side of 520 S Michigan Ave. */
export function buildBackDoor(city) {
  const x = STADIUM.backDoor520.x, z = STADIUM.backDoor520.z;
  const pb = new PartBuilder();
  const FRAME = '#c9ccd6', DOOR = '#26303f', NAVY = '#14264a';
  for (const sz of [-1.0, 1.0]) pb.box(sz, 1.25, 0.08, 0.2, 2.5, 0.18, FRAME);
  pb.box(0, 2.58, 0.08, 2.3, 0.22, 0.2, FRAME);
  pb.box(0, 1.22, 0.04, 1.75, 2.35, 0.08, DOOR);
  pb.box(0, 2.86, 0.48, 2.5, 0.18, 0.9, NAVY);
  pb.box(0.5, 1.25, 0.11, 0.07, 0.35, 0.07, '#e6e2d8');
  const group = new THREE.Group();
  group.name = 'week2-520-michigan-backdoor';
  const mesh = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
  mesh.castShadow = true;
  group.add(mesh);
  group.position.set(x, surfaceY(city, x - 1, z), z);
  group.rotation.y = -Math.PI / 2; // faces west, onto the service alley
  return finishGate(group, mesh);
}

/** Flush Players' / VIP side gate on the stadium's west wall, away from the fan entrance. */
export function buildPlayersGate(city) {
  const x = STADIUM.vipGate.x, z = STADIUM.vipGate.z;
  const pb = new PartBuilder();
  const NAVY = '#14264a', ORANGE = '#f27a24', GLASS = '#1b2230', FRAME = '#d7d2c4';
  for (const sx of [-2.75, 2.75]) pb.box(sx, 1.8, 0.1, 0.28, 3.6, 0.2, FRAME); // gate posts
  pb.box(0, 3.65, 0.1, 5.8, 0.32, 0.22, FRAME); // lintel
  pb.box(0, 1.7, 0.06, 5.2, 3.3, 0.08, GLASS); // recessed dark doors
  for (const sx of [-0.04, 0.04]) pb.box(sx, 1.7, 0.1, 0.06, 3.2, 0.08, FRAME);
  for (const sx of [-0.32, 0.32]) pb.box(sx, 1.5, 0.14, 0.06, 0.7, 0.06, '#e6e2d8');
  pb.box(0, 3.98, 0.55, 6.2, 0.22, 1.0, NAVY); // shallow canopy
  pb.box(0, 3.94, 1.05, 6.2, 0.12, 0.06, ORANGE);
  pb.box(0, 4.34, 0.16, 5.6, 0.44, 0.12, NAVY); // sign band
  pb.box(0, 4.34, 0.23, 3.6, 0.14, 0.06, '#f4efe2');
  pb.box(0, 4.2, 0.23, 2.2, 0.08, 0.06, ORANGE);
  const group = new THREE.Group();
  group.name = 'week2-players-vip-gate';
  const mesh = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
  mesh.castShadow = true;
  group.add(mesh);
  group.position.set(x, surfaceY(city, x - 1, z), z);
  group.rotation.y = -Math.PI / 2; // faces west, onto the stadium loop path
  return finishGate(group, mesh);
}

/** Flush Stadium Medical Bay on the stadium's south wall (where the EMTs bring Dwayne out on the stretcher). */
export function buildMedicalBay(city) {
  const x = STADIUM.medicalBay.x, z = STADIUM.medicalBay.z;
  const pb = new PartBuilder();
  const DARK = '#161c28', FRAME = '#d7d2c4', RED = '#c8323c', WHITE = '#f4efe2', NAVY = '#14264a';
  for (const sx of [-2.5, 2.5]) pb.box(sx, 1.65, 0.1, 0.28, 3.3, 0.2, FRAME);
  pb.box(0, 3.38, 0.1, 5.3, 0.3, 0.22, FRAME);
  pb.box(0, 1.55, 0.06, 4.7, 3.0, 0.08, DARK); // dark medical bay opening
  pb.box(0, 1.55, 0.1, 0.08, 2.95, 0.1, FRAME);
  pb.box(0, 3.72, 0.55, 5.8, 0.22, 1.0, RED); // red ambulance bay canopy
  pb.box(0, 3.68, 1.05, 5.8, 0.14, 0.06, WHITE);
  pb.box(0, 4.1, 0.15, 5.0, 0.48, 0.12, NAVY); // sign band
  // white sign panel with a red medical cross
  pb.box(0, 4.1, 0.22, 3.0, 0.34, 0.06, WHITE);
  pb.box(0, 4.1, 0.27, 0.44, 0.12, 0.04, RED);
  pb.box(0, 4.1, 0.27, 0.12, 0.3, 0.04, RED);
  const group = new THREE.Group();
  group.name = 'week2-stadium-medical-bay';
  const mesh = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
  mesh.castShadow = true;
  group.add(mesh);
  group.position.set(x, surfaceY(city, x, z + 2), z);
  // faces south (+z), onto the stadium loop path
  return finishGate(group, mesh);
}

export { SLAB_H };
