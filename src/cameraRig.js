// cameraRig.js — CJS2-style high-angle chase camera: steep tilt, wide-ish lens, rotates with the
// car, leads ahead of velocity, pulls back with speed, shakes on hard hits — and swings around or
// tilts up when a building would block the line of sight to the car.
import * as THREE from 'three';
import { lerpAngle, angleDiff } from './path.js';
import { segmentHitsBox } from './collision.js';
import { PHYS } from './car.js';

const DEG = Math.PI / 180;
const LIFT_TILT = 28 * DEG; // looking down on a building we're driving through (plan view of its roof)
export const CHASE = { pitch: 45, base: 42, zoom: 0.6, fov: 55, maxPitch: 84 }; // 45° chase (user: "another 10 degrees" lower)
// Phones in landscape: the short, wide screen makes the desktop framing feel distant, so sit closer,
// a little lower and slightly tighter. (Still well under VIEW_CEILING, which assumes the desktop rig.)
export const CHASE_MOBILE = { ...CHASE, pitch: 35, base: 30, fov: 50 }; // phones: closer and lower (user: "another 5 degrees")

// View adjustments tried when the car is hidden, cheapest first (yaw swing vs. tilting up).
const YAW_STEPS = [0, -14, 14, -28, 28, -42, 42, -56, 56, -70, 70].map((d) => d * DEG);
const PITCH_STEPS = [0, 7, 14, 21, 29].map((d) => d * DEG);
const PITCH_COST = 0.8; // per radian, relative to yaw — tilting up reads gentler than swinging

// Highest point the chase camera can ever show. The pitch never drops below 45° and that is more than
// half the vertical FOV, so even the top edge of the frame looks downward: nothing above the camera
// itself is on screen. Camera height peaks at top speed (max pull-back) with the occlusion tilt maxed;
// add a raised deck under the car, the Loop's ground relief and shake. Detail above this is never seen.
export const VIEW_CEILING =
  (CHASE.base + PHYS.maxSpeed * CHASE.zoom) * Math.sin((CHASE.pitch * DEG + PITCH_STEPS[PITCH_STEPS.length - 1])) + 7 + 4 + 1;

export class CameraRig {
  /**
   * @param {THREE.PerspectiveCamera} camera  @param {Array} occluders solid AABBs {minX..maxZ}
   * @param {{mobile?: boolean}} [opts] mobile = the closer phone framing
   */
  constructor(camera, occluders, { mobile = false } = {}) {
    this.camera = camera;
    this.cfg = mobile ? CHASE_MOBILE : CHASE;
    this.occluders = occluders;
    this.ceilings = []; // tall structures the car can drive under (the Old Post Office over the Eisenhower)
    this.liftPitch = 0; // extra downward tilt while lifted over one
    this.bounds = null; // the model's edges (main.js): near them the camera looks down more, keeping the void out of frame
    this.edgePitch = 0;
    this.baseYaw = Math.PI;
    this.yaw = Math.PI;
    this.pitch = this.cfg.pitch * DEG;
    this.dist = this.cfg.base;
    this.target = new THREE.Vector3();
    this.shake = 0;
    this.avoid = { yaw: 0, pitch: 0 }; // offsets currently applied (smoothed)
    this.goal = { yaw: 0, pitch: 0 }; // offsets that give a clear view
    this.clearFor = 0;
    this._lead = new THREE.Vector3();
    this._cam = new THREE.Vector3();
    this._pts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  }

  addShake(amount) {
    this.shake = Math.min(1.6, this.shake + amount);
  }

  desiredYaw(car) {
    let yaw = car.heading;
    const v = Math.hypot(car.vel.x, car.vel.y);
    if (car.speed > 4 && v > 4) {
      // look where the car is going during a slide, not just where it points
      yaw += angleDiff(yaw, Math.atan2(car.vel.x, car.vel.y)) * 0.55;
    }
    return yaw;
  }

  snap(car) {
    this.baseYaw = this.desiredYaw(car);
    this.avoid.yaw = this.avoid.pitch = this.goal.yaw = this.goal.pitch = 0;
    this.target.copy(car.pos);
    this.update(0, car, true);
  }

  // --- line of sight ---------------------------------------------------------------------
  _camPos(yaw, pitch, out) {
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    return out.set(this.target.x - Math.sin(yaw) * cp * this.dist, this.target.y + sp * this.dist, this.target.z - Math.cos(yaw) * cp * this.dist);
  }

  _segBlocked(a, b) {
    const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x), minZ = Math.min(a.z, b.z), maxZ = Math.max(a.z, b.z);
    for (const o of this.occluders) {
      if (o.maxX < minX || o.minX > maxX || o.maxZ < minZ || o.minZ > maxZ || o.maxY < Math.min(a.y, b.y)) continue;
      if (segmentHitsBox(a.x, a.y, a.z, b.x, b.y, b.z, o)) return true;
    }
    return false;
  }

  /** Hidden if at least two of (roof centre, nose, tail) are blocked. */
  _hidden(cam) {
    let n = 0;
    for (const p of this._pts) if (this._segBlocked(cam, p) && ++n >= 2) return true;
    return false;
  }

  _test(dy, dp) {
    const pitch = Math.min(this.cfg.maxPitch * DEG, this.cfg.pitch * DEG + dp);
    return this._hidden(this._camPos(this.baseYaw + dy, pitch, this._cam));
  }

  _chooseView(dt, car) {
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    this._pts[0].set(car.pos.x, car.pos.y + 1.2, car.pos.z);
    this._pts[1].set(car.pos.x + fx * 2.1, car.pos.y + 0.9, car.pos.z + fz * 2.1);
    this._pts[2].set(car.pos.x - fx * 2.1, car.pos.y + 0.9, car.pos.z - fz * 2.1);

    if (!this._test(0, 0)) {
      // default view is clear — drift back to it once it has stayed clear for a moment
      this.clearFor += dt;
      if (this.clearFor > 0.35) this.goal.yaw = this.goal.pitch = 0;
      return;
    }
    this.clearFor = 0;
    if (!this._test(this.goal.yaw, this.goal.pitch)) return; // current workaround still works
    let best = null, bestCost = Infinity;
    for (const dp of PITCH_STEPS)
      for (const dy of YAW_STEPS) {
        const cost = Math.abs(dy) + dp * PITCH_COST + Math.abs(dy - this.avoid.yaw) * 0.6 + Math.abs(dp - this.avoid.pitch) * 0.4;
        if (cost >= bestCost || this._test(dy, dp)) continue;
        best = { yaw: dy, pitch: dp };
        bestCost = cost;
      }
    // nothing clears it (e.g. boxed in by towers): go as high as allowed; the x-ray outline covers the rest
    this.goal = best ?? { yaw: this.avoid.yaw, pitch: PITCH_STEPS[PITCH_STEPS.length - 1] };
  }

  // --- per frame -------------------------------------------------------------------------
  /** Camera distance that clears the roof of a tall span over the car (0 when not under one). */
  _ceilingLift(car) {
    let need = 0;
    const sp = Math.sin(this.cfg.pitch * DEG + LIFT_TILT);
    for (const o of this.ceilings) {
      if (o.maxY < 25 || car.pos.y > o.minY) continue; // the L and other low structures: we're always above
      if (car.pos.x < o.minX - 25 || car.pos.x > o.maxX + 25 || car.pos.z < o.minZ - 25 || car.pos.z > o.maxZ + 25) continue; // (rise early)
      need = Math.max(need, (o.maxY + 20 - car.pos.y) / sp); // well clear of the roof, looking down on it
    }
    return need;
  }

  /**
   * Extra pitch so the top of the frame stops short of the model's edge (the plinth lip is 8 m beyond the
   * map bounds; past it is empty space). Checks the view's centre line and its two sides.
   */
  _edgePitch() {
    const b = this.bounds;
    if (!b) return 0;
    const L = 24, tx = this.target.x, tz = this.target.z; // (past the tracks: the frontage road and the first buildings beyond, never the void)
    let D = Infinity;
    for (const off of [0, 0.62, -0.62]) {
      const a = this.yaw + off, dx = Math.sin(a), dz = Math.cos(a);
      let t = Infinity;
      if (dx > 1e-3) t = Math.min(t, (b.maxX + L - tx) / dx); else if (dx < -1e-3) t = Math.min(t, (b.minX - L - tx) / dx);
      if (dz > 1e-3) t = Math.min(t, (b.maxZ + L - tz) / dz); else if (dz < -1e-3) t = Math.min(t, (b.minZ - L - tz) / dz);
      D = Math.min(D, t * Math.cos(off));
    }
    if (D > 160) return 0;
    const half = (this.cfg.fov / 2) * DEG, p0 = this.cfg.pitch * DEG + this.avoid.pitch + this.liftPitch, pMax = this.cfg.maxPitch * DEG;
    for (let p = p0; p <= pMax + 1e-6; p += 1.5 * DEG) {
      const top = p - half; // the frame's top edge, below the horizontal
      if (top <= 0.02) continue;
      const reach = (this.dist * Math.sin(p)) / Math.tan(top) - this.dist * Math.cos(p); // ground it shows ahead of the car
      if (reach <= D) return p - p0;
    }
    return pMax - p0;
  }

  update(dt, car, instant = false) {
    const k = (rate) => (instant ? 1 : 1 - Math.exp(-rate * dt));

    const speed = Math.hypot(car.vel.x, car.vel.y);
    this._lead.set(car.vel.x * 0.34, 0, car.vel.y * 0.34);
    if (this._lead.length() > 13) this._lead.setLength(13);
    const kt = k(5);
    this.target.x += (car.pos.x + this._lead.x - this.target.x) * kt;
    this.target.y += (car.pos.y - this.target.y) * kt;
    this.target.z += (car.pos.z + this._lead.z - this.target.z) * kt;
    // under a building that spans the road: pull back along the view line until we're above its roof
    const lift = this._ceilingLift(car);
    this.dist += (Math.max(this.cfg.base + speed * this.cfg.zoom, lift) - this.dist) * k(lift ? 4 : 1.8);
    this.liftPitch += ((lift ? LIFT_TILT : 0) - this.liftPitch) * k(lift ? 4 : 2.2);
    this.baseYaw = lerpAngle(this.baseYaw, this.desiredYaw(car), k(2.6));

    this._chooseView(dt, car);
    const returning = this.goal.yaw === 0 && this.goal.pitch === 0;
    const ka = k(returning ? 1.6 : 3.2);
    this.avoid.yaw += (this.goal.yaw - this.avoid.yaw) * ka;
    this.avoid.pitch += (this.goal.pitch - this.avoid.pitch) * ka;

    this.yaw = this.baseYaw + this.avoid.yaw;
    const ep = this._edgePitch(); // near the model's edge: rise and look down, so the frame stays on the model
    this.edgePitch += (ep - this.edgePitch) * k(ep > this.edgePitch ? 3 : 1.4);
    this.pitch = Math.min(this.cfg.maxPitch * DEG, this.cfg.pitch * DEG + this.avoid.pitch + this.liftPitch + this.edgePitch);
    const cam = this.camera;
    if (cam.fov !== this.cfg.fov) {
      cam.fov = this.cfg.fov;
      cam.updateProjectionMatrix();
    }
    this._camPos(this.yaw, this.pitch, cam.position);
    if (this.shake > 0.001) {
      const s = this.shake * 0.6;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      cam.position.z += (Math.random() - 0.5) * s;
      this.shake *= Math.exp(-7 * dt);
    }
    cam.lookAt(this.target);
  }
}
