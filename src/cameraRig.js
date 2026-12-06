// cameraRig.js — CJS2-style high-angle chase camera, flown like a camera helicopter: steep tilt, wide-ish
// lens; its body is damped toward the ideal spot behind the car (so it trails a little at speed and swings
// wide through corners, showing off a slide), the look-at point and heading follow a touch more lazily, it
// shakes on hard hits — and it swings around or tilts up when a building would block the line of sight.
// All smoothing is exponential (1 - e^(-k·dt)), so it feels the same at 60 Hz and 120 Hz+.
import * as THREE from 'three';
import { lerpAngle, angleDiff } from './path.js';
import { segmentHitsBox } from './collision.js';
import { PHYS } from './car.js';

const DEG = Math.PI / 180;
const LIFT_TILT = 28 * DEG; // looking down on a building we're driving through (plan view of its roof)
// pull = extra distance at top speed (kept subtle: the diorama stays close); trail = how far the camera body
// lags behind its ideal spot at top speed (the helicopter's lag — it also pulls the view back a little)
export const CHASE = { pitch: 45, base: 42, pull: 2.5, trail: 7, fov: 55, maxPitch: 84, edgeMax: 88 }; // 45° chase (user: "another 10 degrees" lower)
// Phones in landscape: the short, wide screen makes the desktop framing feel distant, so sit closer,
// a little lower and slightly tighter. (Still well under VIEW_CEILING, which assumes the desktop rig.)
export const CHASE_MOBILE = { ...CHASE, pitch: 35, base: 30, trail: 4, fov: 50 }; // phones: closer and lower (user: "another 5 degrees"); less trail, as the low angle shows far more for it

// View adjustments tried when the car is hidden, cheapest first (yaw swing vs. tilting up).
const YAW_STEPS = [0, -14, 14, -28, 28, -42, 42, -56, 56, -70, 70].map((d) => d * DEG);
const PITCH_STEPS = [0, 7, 14, 21, 29].map((d) => d * DEG);
const PITCH_COST = 0.8; // per radian, relative to yaw — tilting up reads gentler than swinging
// Beside the boundary wall the camera goes (nearly) straight down: it starts rising WALL_FAR m out and is
// at edgeMax from WALL_NEAR m in, whichever way the car faces (user: "as vertical as you can").
const WALL_FAR = 80, WALL_NEAR = 12;
// Follow stiffnesses (per second): the camera body, then the look-at point and heading a little lazier, so
// the view swings wide through turns before settling back behind the car.
const FOLLOW = { pos: 6.5, aim: 4.0, yaw: 4.0 };
const LEAD = 0.42, LEAD_MAX = 17; // look-at point ahead of the car: s per (m/s), metres (the aim's lag eats ~0.25 s of it)
const TO_VEL = 0.5; // how far the lead leans from the car's nose toward where it's actually travelling
/** Steady lag (seconds of travel) of an exponential damper `x += (goal - x)·(1 - e^(-k·dt))` chasing a goal
 *  that moves at constant speed: dt / (e^(k·dt) - 1). It tends to 1/k but shifts a little with frame rate,
 *  so the rig feeds the car's velocity forward by the difference and frames identically at 60 Hz or 144 Hz. */
const settle = (k, dt) => dt / Math.expm1(k * dt);

// Highest point the chase camera can ever show. The pitch never drops below ~39° (45° less the trail at top
// speed) and that is more than half the vertical FOV, so even the top edge of the frame looks downward:
// nothing above the camera itself is on screen. Camera height peaks at top speed (max pull-back) at the steepest pitch (looking
// straight down beside the boundary wall); add a raised deck under the car, the Loop's ground relief and
// shake. Detail above this is never seen.
export const VIEW_CEILING =
  (CHASE.base + CHASE.pull) * Math.sin(Math.max(CHASE.pitch * DEG + PITCH_STEPS[PITCH_STEPS.length - 1], CHASE.edgeMax * DEG)) + 7 + 4 + 1;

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
    this.wallDist = null; // (x, z) → metres to the boundary wall (main.js): beside it the camera looks straight down
    this.edgePitch = 0;
    this.baseYaw = Math.PI;
    this.yaw = Math.PI;
    this.pitch = this.cfg.pitch * DEG;
    this.dist = this.cfg.base;
    this.target = new THREE.Vector3(); // the look-at point
    this.pos = new THREE.Vector3(); // the camera body (before shake)
    this.speed = 0;
    this._ideal = new THREE.Vector3();
    this._lag = new THREE.Vector3(); // body − ideal spot (the trail), so line-of-sight tests use where the camera really is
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
    return this._hidden(this._camPos(this.baseYaw + dy, pitch, this._cam).add(this._lag));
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
    const p0 = this.cfg.pitch * DEG + this.avoid.pitch + this.liftPitch;
    // close to the wall: towards straight down, smoothly
    let wall = 0;
    if (this.wallDist) {
      const s = Math.max(0, Math.min(1, (WALL_FAR - this.wallDist(tx, tz)) / (WALL_FAR - WALL_NEAR)));
      wall = Math.max(0, s * s * (3 - 2 * s) * (this.cfg.edgeMax * DEG - p0));
    }
    if (D > 160) return wall;
    // and always enough that the top of the frame stops short of the model's edge (allowing for the trail,
    // which lowers the real angle a little at speed)
    const half = (this.cfg.fov / 2) * DEG, pMax = this.cfg.maxPitch * DEG, trail = this.cfg.trail * Math.min(1, this.speed / PHYS.maxSpeed);
    for (let p = p0; p <= pMax + 1e-6; p += 1.5 * DEG) {
      const V = this.dist * Math.sin(p), H = this.dist * Math.cos(p) + trail;
      const top = Math.atan2(V, H) - half; // the frame's top edge, below the horizontal
      if (top <= 0.02) continue;
      const reach = V / Math.tan(top) - H; // ground it shows ahead of the car
      if (reach <= D) return Math.max(wall, p - p0);
    }
    return Math.max(wall, pMax - p0);
  }

  update(dt, car, instant = false) {
    const k = (rate) => (instant ? 1 : 1 - Math.exp(-rate * dt));

    const speed = (this.speed = Math.hypot(car.vel.x, car.vel.y));
    // the look-at point: ahead of the car along its nose, leaning toward where it's really travelling (the
    // nose part is the velocity's share along the nose, so a spin never flips it), damped a little lazier
    // than the camera body
    this._lead.set(0, 0, 0);
    if (speed > 0.5) {
      const fx = Math.sin(car.heading), fz = Math.cos(car.heading), vx = car.vel.x / speed, vz = car.vel.y / speed, along = vx * fx + vz * fz;
      this._lead.set(fx * along * (1 - TO_VEL) + vx * TO_VEL, 0, fz * along * (1 - TO_VEL) + vz * TO_VEL);
      this._lead.setLength(Math.min(speed * LEAD, LEAD_MAX));
    }
    const kt = k(FOLLOW.aim), fa = instant || dt <= 0 ? 0 : settle(FOLLOW.aim, dt) - 1 / FOLLOW.aim; // (lag exactly v/k)
    this.target.x += (car.pos.x + this._lead.x + car.vel.x * fa - this.target.x) * kt;
    this.target.y += (car.pos.y - this.target.y) * kt;
    this.target.z += (car.pos.z + this._lead.z + car.vel.y * fa - this.target.z) * kt;
    // a subtle pull-back with speed; under a building that spans the road, back along the view line until
    // we're above its roof
    const lift = this._ceilingLift(car);
    this.dist += (Math.max(this.cfg.base + this.cfg.pull * Math.min(1, speed / PHYS.maxSpeed), lift) - this.dist) * k(lift ? 4 : 1.8);
    this.liftPitch += ((lift ? LIFT_TILT : 0) - this.liftPitch) * k(lift ? 4 : 2.2);
    this.baseYaw = lerpAngle(this.baseYaw, this.desiredYaw(car), k(FOLLOW.yaw));

    this._chooseView(dt, car);
    const returning = this.goal.yaw === 0 && this.goal.pitch === 0;
    const ka = k(returning ? 1.6 : 3.2);
    this.avoid.yaw += (this.goal.yaw - this.avoid.yaw) * ka;
    this.avoid.pitch += (this.goal.pitch - this.avoid.pitch) * ka;

    this.yaw = this.baseYaw + this.avoid.yaw;
    const ep = this._edgePitch(); // near the model's edge: rise and look down, so the frame stays on the model
    this.edgePitch += (ep - this.edgePitch) * k(ep > this.edgePitch ? 3 : 1.4);
    this.pitch = Math.min(Math.max(this.cfg.maxPitch, this.cfg.edgeMax) * DEG, this.cfg.pitch * DEG + this.avoid.pitch + this.liftPitch + this.edgePitch);
    const cam = this.camera;
    if (cam.fov !== this.cfg.fov) {
      cam.fov = this.cfg.fov;
      cam.updateProjectionMatrix();
    }
    // the camera body: damped toward the ideal spot in world space, so it lags through turns (swinging wide
    // of them) and trails a little at speed. Part of the car's velocity is fed forward so the trail at top
    // speed is exactly cfg.trail metres, at any frame rate.
    this._camPos(this.yaw, this.pitch, this._ideal);
    const kp = k(FOLLOW.pos);
    if (instant) this.pos.copy(this._ideal);
    else if (dt > 0) {
      const ff = settle(FOLLOW.pos, dt) - this.cfg.trail / PHYS.maxSpeed;
      this.pos.x += (this._ideal.x + car.vel.x * ff - this.pos.x) * kp;
      this.pos.y += (this._ideal.y - this.pos.y) * kp;
      this.pos.z += (this._ideal.z + car.vel.y * ff - this.pos.z) * kp;
    }
    this._lag.subVectors(this.pos, this._ideal);
    cam.position.copy(this.pos);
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
