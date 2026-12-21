// plow-patrol.js — the Streets & Sanitation winter salt / plow truck in the city's ordinary traffic.
//
// One plow truck, and most of the time there isn't: it works the main routes on the same schedule as the flatbed
// pipe truck (pipe-spill.js): a stint of 60–120 s on the road, then (once the camera can't see it) it leaves the
// traffic for 240–360 s, and a coin toss each 5 s decides when a fresh one comes back, 200–400 m out round the
// player. Its amber beacons flash with the winter lamp channel (winter.js).
import { buildCarModel } from './car.js';
import { PRESENT, AWAY, RETURN, RETRY_GAP, BAND, clearRoad } from './pipe-spill.js';

const SPAWN_GAP = 1; // s between tries to put the plow back on a lane

export class PlowPatrol {
  constructor({ traffic, city } = {}, rng = Math.random) {
    this.traffic = traffic;
    this.city = city;
    this.rng = rng;
    this.away = 0; // s left off the road
    this.duty = this.stint(); // s left of its stint on the road
    this.spawnT = 0;
    this.car = this.buildPlow();
  }

  /** The plow truck as a traffic car (it keeps to the main roads: car.plow). */
  buildPlow() {
    const model = buildCarModel('plow', '#f07a1a');
    model.root.visible = false;
    this.traffic.scene.add(model.root);
    const offsets = [3.0, 1.0, -1.0, -3.0];
    const meshes = [];
    model.root.traverse((o) => { if (o.isMesh) meshes.push(o); });
    return {
      id: 'plow', pool: false, meshes, tall: 3.6, kind: 'plow', plow: true, model, half: model.length / 2, offsets,
      cruise: 9 + this.rng(), accel: 3.2, mass: 4,
      gap0: 3 + this.rng() * 2.5, headway: 1.4 + this.rng() * 0.5,
      knock: null, soft: 0, pull: 0, dwell: 0, served: null,
      pos: { x: 0, z: 0, dx: 0, dz: 1 }, bump: { x: 0, z: 0, vx: 0, vz: 0 },
      circles: offsets.map(() => ({ x: 0, z: 0, r: 1.3 })), speed: 0, stuck: 0, ghost: 0, path: null,
    };
  }

  /** A fresh stint on the road, in seconds. */
  stint() { return PRESENT[0] + this.rng() * (PRESENT[1] - PRESENT[0]); }

  /** How long it stays off the road, in seconds. */
  cooldown() { return AWAY[0] + this.rng() * (AWAY[1] - AWAY[0]); }

  /** Put the plow on a lane in the 200–400 m band round the player (out of shot where possible), into the traffic. */
  spawnPlow(player) {
    const car = this.car;
    this.spawnT = SPAWN_GAP;
    let ok = false;
    for (let i = 0; i < 6 && !ok; i++) {
      ok = this.traffic.spawnNear(car, player.pos.x, player.pos.z, BAND[0], BAND[1])
        || this.traffic.spawnNear(car, player.pos.x, player.pos.z, BAND[0], BAND[1] * 1.3, false);
      if (ok && !clearRoad(this.traffic, this.city, car.pos.x, car.pos.z)) { car.path = null; car.model.root.visible = false; ok = false; }
    }
    if (!ok) return false;
    if (!this.traffic.cars.includes(car)) this.traffic.cars.push(car);
    car.model.root.visible = true;
    car.knock = null;
    car.hold = false;
    car.fixed = false;
    car.parked = false;
    this.duty = this.stint();
    this.away = 0;
    return true;
  }

  /** Its stint done: take it off the road (only once the camera can't see it), away for a while. */
  retire() {
    const car = this.car, i = this.traffic.cars.indexOf(car);
    if (i >= 0) this.traffic.cars.splice(i, 1);
    car.path = null;
    car.speed = 0;
    car.knock = null;
    car.model.root.visible = false;
    this.away = this.cooldown();
    this.duty = this.stint();
    this.spawnT = 0;
  }

  /** Every frame: keep the one plow on its schedule (a stint on the road, then a longer rest off it). */
  update(dt, player) {
    const car = this.car;
    if (!car.path) {
      if (this.away > 0) { this.away = Math.max(0, this.away - dt); return; } // off the road: no plow about for now
      if ((this.spawnT -= dt) > 0) return;
      if (this.rng() >= RETURN || !this.spawnPlow(player)) this.spawnT = RETRY_GAP;
      return;
    }
    if ((this.duty -= dt) <= 0 && !this.traffic.sight?.sees(car.pos.x, car.pos.z)) this.retire();
  }
}
