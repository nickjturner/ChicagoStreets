// cameraRig.js — CJS2-style high-angle chase camera, flown like a camera helicopter: steep tilt, wide-ish
// lens; its body is damped toward the ideal spot behind the car (so it trails a little at speed and swings
// wide through corners, showing off a slide), the look-at point and heading follow a touch more lazily, it
// shakes on hard hits — and it swings around or tilts up when a building would block the line of sight.
// Three framing moods blend in on top: up to speed on a wide, straight road it sinks and tilts up to frame
// the skyline; parked a few seconds, hands off, it drifts down and in for a close, low look at the car, panned
// round to whichever side has the most room; and given a sight to frame (the tour bus's photo stop) it comes
// round low behind the bus and tilts up to look straight at the sight over it.
// All smoothing is exponential (1 - e^(-k·dt)), so it feels the same at 60 Hz and 120 Hz+.
import * as THREE from 'three';
import { lerpAngle, angleDiff } from './path.js';
import { segmentHitsBox } from './collision.js';
import { PHYS } from './car.js';

const DEG = Math.PI / 180;
const LIFT_TILT = 28 * DEG; // looking down on a building we're driving through (plan view of its roof)
// pull = extra distance at top speed (kept subtle: the diorama stays close); trail = how far the camera body
// lags behind its ideal spot at top speed (the helicopter's lag — it also pulls the view back a little).
// skyPitch / skyDrop: on an open road the camera tilts up by this many degrees and sinks this many metres.
export const CHASE = { pitch: 35, base: 42, pull: 2.5, trail: 7, fov: 55, maxPitch: 84, edgeMax: 88, skyPitch: 10, skyDrop: 2 }; // 35°, the phones' angle (user: lower the desktop to match mobile)
// Phones in landscape: the short, wide screen makes the desktop framing feel distant, so sit closer and
// slightly tighter. (Still well under VIEW_CEILING, which assumes the desktop rig.)
export const CHASE_MOBILE = { ...CHASE, base: 30, trail: 4, fov: 50, skyPitch: 12, skyDrop: 1.5 }; // phones: closer (user); less trail, as the low angle shows far more for it; a touch more open-road tilt for the narrower lens

// View adjustments tried when the car is hidden, cheapest first (yaw swing vs. tilting up).
const YAW_STEPS = [0, -14, 14, -28, 28, -42, 42, -56, 56, -70, 70].map((d) => d * DEG);
const PITCH_STEPS = [0, 7, 14, 21, 29].map((d) => d * DEG);
const PITCH_COST = 0.8; // per radian, relative to yaw — tilting up reads gentler than swinging
// Beside the boundary wall the camera goes (nearly) straight down: it starts rising WALL_FAR m out and is
// at edgeMax from WALL_NEAR m in, whichever way the car faces (user: "as vertical as you can").
const WALL_FAR = 80, WALL_NEAR = 12;
// The model's edge melts into the fog: closer than EDGE_HAZE m it must stay out of frame; from there to
// EDGE_GONE m the top of the frame may show progressively more beyond it (up to EDGE_SLACK above it).
const EDGE_HAZE = 650, EDGE_GONE = 1400, EDGE_SLACK = 6 * DEG;
// A low camera (the parked orbit, the photo pose) sees the model's edge as a sliver right on the horizon:
// up to VOID_OK below it, that's fine to show.
const VOID_OK = 0.5 * DEG;
// Follow stiffnesses (per second): the camera body, then the look-at point and heading a little lazier, so
// the view swings wide through turns before settling back behind the car.
const FOLLOW = { pos: 6.5, aim: 4.0, yaw: 4.0 };
const LEAD = 0.42, LEAD_MAX = 17; // look-at point ahead of the car: s per (m/s), metres (the aim's lag eats ~0.25 s of it)
const TO_VEL = 0.5; // how far the lead leans from the car's nose toward where it's actually travelling
// Open road: up to speed on a wide, straight stretch the camera sinks a little and tilts up (cfg.skyPitch /
// skyDrop), so the top of the frame opens onto the skyline down the street; a tight side street, a bend or
// slowing down eases it back. Probed every `probe` s: speed v0→v1 m/s, clear road ahead ahead0→ahead1 m,
// building front to building front wide0→wide1 m (the narrowest of three spots along the next 70 m).
const OPEN = { v0: 11, v1: 20, ahead0: 60, ahead1: 120, wide0: 32, wide1: 50, side: 60, probe: 0.15, in: 0.7, out: 1.4 };
// Parked: IDLE_T s at a standstill with hands off the controls and the camera drifts down and in for a close,
// low look at the car, panned round to whichever side of it has the most room (user: "check which side of the
// car has the most space available and pan either left or right"). When it settles it measures the open
// space either side once, eases round (k `pan`) to that side — a front three-quarter view if there's room
// for one (PARK_SWINGS, in order of preference), else the roomiest bearing there — then sways gently (±`sway`
// over `swayT` s) so the shot stays alive. `near` × the chase distance out (more for a big vehicle: `len` × its
// half length), `pitch` above the horizontal, aimed `lift` m up the car, so the skyline fills the top of the
// frame (user: "a good look at the car, and a view of the city"). Touching the controls swings it back behind
// the car. A building in the way anyway: the arm pulls in toward the car first, tilting up a little only if
// that isn't enough, and never sinks below `minH` m to do it.
const IDLE_T = 5.5;
const ORBIT = { near: 0.4, len: 4.2, pitch: 11 * DEG, lift: 0.9, in: 0.5, out: 3, back: 2.2, minH: 3.5, pan: 0.8, sway: 12 * DEG, swayT: 26 };
// camera swings round from behind the car (|swing| 120° = ahead of it, a front three-quarter view), per side
const PARK_SWINGS = [120, 90, 145, 65].map((d) => d * DEG);
// (pull-ins / tilts when a building is in the way, cheapest first: pulling in costs (1 − scale), tilting 3 per radian)
const ORBIT_DODGE = [1, 0.8, 0.62, 0.46].flatMap((ds) => [0, 10, 20].map((d) => ({ ds, dp: d * DEG })))
  .sort((a, b) => (1 - a.ds) + a.dp * 3 - ((1 - b.ds) + b.dp * 3));
// A sight to frame (the tour bus's photo stop; `rig.focus` = { x, z, y: how high its middle is }): one eased
// move over `time` s (user: slower, pitched up, "by 3 s it should be at the center point of the target"). The
// camera comes round low to the far side of the bus from the sight and tilts up to it, ending `back` m (plus
// the bus's length) behind the bus and `height` m up — about the top deck — looking straight at the sight's
// middle: the bus in the foreground, the sight in the centre of the frame. It never looks so far up that the
// bus's top deck drops out of the shot (`margin` inside the frame's foot), and for a tall sight close by (the
// Water Tower) it backs off, up to `maxBack` m, until the sight's top and the bus both fit. Released: back
// behind the bus over `out` s.
const POSE = { time: 3, out: 1.4, back: 3, height: 5, maxBack: 34, minBack: 11, margin: 3 * DEG };
// (a building in the way of the camera's path or its low spot: it comes in closer behind the bus, down to
// minBack m — never up: tilting round a point that far off would crane it high and lose the bus)
const POSE_PULLS = [0, 0.25, 0.5, 0.75, 1];
const smooth01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Steady lag (seconds of travel) of an exponential damper `x += (goal - x)·(1 - e^(-k·dt))` chasing a goal
 *  that moves at constant speed: dt / (e^(k·dt) - 1). It tends to 1/k but shifts a little with frame rate,
 *  so the rig feeds the car's velocity forward by the difference and frames identically at 60 Hz or 144 Hz. */
const settle = (k, dt) => dt / Math.expm1(k * dt);

// Highest point the chase camera's body ever reaches, plus margins: at top speed (max pull-back) looking
// straight down beside the boundary wall, on a raised deck, with the Loop's ground relief and shake. The rig
// never flies higher (the parked orbit and the crane-ups are held under it), so no roof above this is ever
// seen from above and roof detail up there is never built. (The open-road tilt lets the top of the frame
// look slightly upward, but only at walls: a roof can't be seen from below.)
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
    this.input = null; // the driving input (main.js): hands on the controls end the parked orbit
    this.focus = null; // {x, z} a sight to frame (the tour bus's photo stop), set each frame by main.js
    // the camera body never flies higher above the car than VIEW_CEILING allows for
    this.hMax = (this.cfg.base + this.cfg.pull) * Math.sin(this.cfg.edgeMax * DEG);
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
    this.avoid = { yaw: 0, pitch: 0, dist: 1 }; // offsets currently applied (smoothed; dist = a scale, the orbit's pull-in)
    this.goal = { yaw: 0, pitch: 0, dist: 1 }; // offsets that give a clear view
    this.clearFor = 0;
    // the framing moods, each blended 0…1: open road (skyline), parked orbit, posed on a sight
    this.open = 0;
    this._openGoal = 0;
    this._probeT = 0;
    this._near = []; // the tall occluders round the car, for the open-road probe
    this.idleT = 0; // s at a standstill, hands off
    this.orbit = 0; // the parked look at the car (0…1)
    this._parkSwing = 0; // the side and bearing it pans round to, picked when it settles
    this._parkT = 0;
    this.pose = 0; // eased progress of the move round to a sight (poseT linear)
    this.poseT = 0;
    this._swing0 = 0; // where that move started from
    this._wasOrbiting = false;
    this._aim = new THREE.Vector3(); // the sight's middle
    this._poseYaw = 0; // looking straight at it over the bus …
    this._poseBack = 0; // … from this far behind the bus, low down (POSE.height) …
    this.arm = 1; // … times this (less when a building is in the way)
    this._armGoal = 1;
    this._centre = new THREE.Vector3(); // (the posed camera's spot, worked out each frame)
    this.lift = 0; // the look-at point raised off the road (parked)
    this.view = new THREE.Vector3(); // what the camera looks at: the chase target, or (posed) the sight
    this.viewDist = this.dist;
    this.posed = 0;
    this.swingEff = 0; // swing and pitch as the frame actually uses them (= swing / modePitch unless posed)
    this.modePitchEff = 0;
    this.swing = 0; // yaw round the car (parked / posed), on top of the chase heading
    this.modePitch = 0;
    this.modeDist = 0;
    this._lead = new THREE.Vector3();
    this._cam = new THREE.Vector3();
    this._pts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  }

  addShake(amount) {
    this.shake = Math.min(1.6, this.shake + amount);
  }

  desiredYaw(car) {
    if (car.spin) return car.spin.yaw; // spun out (busted): hold the view the way it was going, and watch it spin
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
    this.avoid.dist = this.goal.dist = 1;
    this._wasOrbiting = false;
    this.posed = 0;
    this.arm = this._armGoal = 1;
    this.open = this._openGoal = this.orbit = this.pose = this.poseT = this.swing = this.idleT = this.lift = 0;
    this._probeT = 0;
    this.target.copy(car.pos);
    this.update(0, car, true);
  }

  // --- line of sight ---------------------------------------------------------------------
  _camPos(yaw, pitch, out, ds = 1) {
    const cp = Math.cos(pitch), sp = Math.sin(pitch), d = this.viewDist * ds, v = this.view;
    return out.set(v.x - Math.sin(yaw) * cp * d, v.y + sp * d, v.z - Math.cos(yaw) * cp * d);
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

  _test(dy, dp, ds = 1) {
    const pitch = Math.min(this.cfg.maxPitch * DEG, this.cfg.pitch * DEG + this.modePitchEff + dp);
    return this._hidden(this._camPos(this.baseYaw + this.swingEff + dy, pitch, this._cam, ds).add(this._lag));
  }

  _chooseView(dt, car) {
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    this._pts[0].set(car.pos.x, car.pos.y + 1.2, car.pos.z);
    this._pts[1].set(car.pos.x + fx * 2.1, car.pos.y + 0.9, car.pos.z + fz * 2.1);
    this._pts[2].set(car.pos.x - fx * 2.1, car.pos.y + 0.9, car.pos.z - fz * 2.1);

    if (this.posed > 0.3) {
      // framing a sight: come in closer behind the bus (each try is the real spot, worked out by _frame); if
      // nothing clears it, stay in close and low anyway — the x-ray outline covers a moment behind something
      const keep = this.arm, span = Math.max(0, 1 - POSE.minBack / Math.max(POSE.minBack, this._poseBack));
      let pull = 1;
      for (const q of POSE_PULLS) {
        this.arm = 1 - q * span;
        this._frame(car);
        if (!this._test(0, 0)) { pull = q; break; }
      }
      this.arm = keep;
      this._frame(car);
      this._armGoal = 1 - pull * span;
      this.goal = { yaw: 0, pitch: 0, dist: 1 };
      return;
    }
    this._armGoal = 1;
    if (!this._test(0, 0)) {
      // default view is clear — drift back to it once it has stayed clear for a moment
      this.clearFor += dt;
      if (this.clearFor > 0.35) { this.goal.yaw = this.goal.pitch = 0; this.goal.dist = 1; }
      return;
    }
    this.clearFor = 0;
    if (this.idleT > IDLE_T) {
      // the parked orbit keeps its own heading round the car: the arm pulls in toward the car (and only then
      // tilts up a little) as little as it can as it goes round — no holding on to a bigger workaround
      const p0 = this.cfg.pitch * DEG + this.modePitchEff;
      const tilt = (o) => Math.max(o.dp, o.ds < 1 ? Math.asin(Math.min(1, ORBIT.minH / (this.viewDist * o.ds))) - p0 : 0);
      const o = ORBIT_DODGE.find((q) => !this._test(0, tilt(q), q.ds)) ?? ORBIT_DODGE[ORBIT_DODGE.length - 1];
      this.goal = { yaw: 0, pitch: tilt(o), dist: o.ds };
      return;
    }
    if (!this._test(this.goal.yaw, this.goal.pitch, this.goal.dist)) return; // current workaround still works
    let best = null, bestCost = Infinity;
    for (const dp of PITCH_STEPS)
      for (const dy of YAW_STEPS) {
        const cost = Math.abs(dy) + dp * PITCH_COST + Math.abs(dy - this.avoid.yaw) * 0.6 + Math.abs(dp - this.avoid.pitch) * 0.4;
        if (cost >= bestCost || this._test(dy, dp)) continue;
        best = { yaw: dy, pitch: dp, dist: 1 };
        bestCost = cost;
      }
    // nothing clears it (e.g. boxed in by towers): go as high as allowed; the x-ray outline covers the rest
    this.goal = best ?? { yaw: this.avoid.yaw, pitch: PITCH_STEPS[PITCH_STEPS.length - 1], dist: 1 };
  }

  // --- framing moods ---------------------------------------------------------------------
  /** Distance (m) along (dx, dz) from (x, z) to the first tall building, up to `max` (0 if inside one). */
  _rayClear(x, z, dx, dz, max) {
    let best = max;
    for (const o of this._near) {
      // slab test on the box's footprint
      let t0 = 0, t1 = best;
      if (Math.abs(dx) < 1e-6) { if (x < o.minX || x > o.maxX) continue; } else {
        let a = (o.minX - x) / dx, b = (o.maxX - x) / dx;
        if (a > b) [a, b] = [b, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, b);
        if (t0 > t1) continue;
      }
      if (Math.abs(dz) < 1e-6) { if (z < o.minZ || z > o.maxZ) continue; } else {
        let a = (o.minZ - z) / dz, b = (o.maxZ - z) / dz;
        if (a > b) [a, b] = [b, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, b);
        if (t0 > t1) continue;
      }
      best = t0;
      if (best <= 0) return 0;
    }
    return best;
  }

  /**
   * How "open road" the car's spot is, 0…1: up to speed, the road clear well ahead along the way it's going,
   * and the buildings set wide apart either side of it all along the next stretch (a broad avenue, a
   * boulevard by the park, the drive along the river or the lake — not a Loop canyon or an alley).
   */
  _openRoad(car) {
    const v = this.speed, sF = smooth01((v - OPEN.v0) / (OPEN.v1 - OPEN.v0));
    if (sF <= 0) return 0;
    const x = car.pos.x, z = car.pos.z, y = car.pos.y, R = 170;
    this._near.length = 0;
    for (const o of this.occluders) {
      if (o.maxY < y + 8 || o.minY > y + 6 || o.maxX < x - R || o.minX > x + R || o.maxZ < z - R || o.minZ > z + R) continue;
      this._near.push(o);
    }
    const fx = car.vel.x / v, fz = car.vel.y / v;
    const ahead = this._rayClear(x, z, fx, fz, OPEN.ahead1 + 30);
    const straight = smooth01((ahead - OPEN.ahead0) / (OPEN.ahead1 - OPEN.ahead0));
    if (straight <= 0) return 0;
    let wide = Infinity;
    for (const s of [0, 35, 70]) {
      const px = x + fx * s, pz = z + fz * s;
      wide = Math.min(wide, this._rayClear(px, pz, -fz, fx, OPEN.side) + this._rayClear(px, pz, fz, -fx, OPEN.side));
    }
    return sF * straight * smooth01((wide - OPEN.wide0) / (OPEN.wide1 - OPEN.wide0));
  }

  /** Blend the framing moods toward what the moment calls for, and swing round the car for them. */
  _moods(dt, car, k, lifted) {
    const cfg = this.cfg;
    // open road (never while lifted over a building)
    if ((this._probeT -= dt) <= 0) {
      this._probeT = OPEN.probe;
      this._openGoal = lifted ? 0 : this._openRoad(car);
    }
    const og = lifted ? 0 : this._openGoal;
    this.open += (og - this.open) * k(og > this.open ? OPEN.in : OPEN.out);
    // parked: stopped, hands off (a cutscene or a race countdown doesn't count)
    const inp = this.input;
    const hands = !!inp && (inp.throttleAxis > 0.04 || inp.brakeAxis > 0.04 || Math.abs(inp.steerAxis) > 0.04 || inp.handbrake);
    const held = !!inp && (inp.cutscene || inp.throttleLock);
    // (once it's orbiting only the controls end it: a knock from passing traffic just shoves the car along)
    const still = this.idleT > IDLE_T || this.speed < 0.5;
    this.idleT = still && !hands && !held && dt > 0 ? this.idleT + dt : 0;
    const orbiting = this.idleT > IDLE_T;
    this.orbit += ((orbiting ? 1 : 0) - this.orbit) * k(orbiting ? ORBIT.in : ORBIT.out);
    const orbitDist = Math.max(ORBIT.near * cfg.base, (car.half ?? 2.2) * ORBIT.len);
    if (orbiting && !this._wasOrbiting) this._pickSide(car, orbitDist); // just settled: which side has the room?
    // a sight to frame: one eased move in (restarted from wherever the camera is if the parked look hands back to it)
    const f = this.focus;
    if (f) {
      const ax = f.x - car.pos.x, az = f.z - car.pos.z, d = Math.hypot(ax, az);
      const half = (cfg.fov / 2) * DEG, deck = (car.half ?? 2.2) * 0.4, hc = POSE.height, mid = f.y ?? 5;
      let back = (car.half ?? 2.2) * 2.2 + POSE.back;
      // a tall sight close by: back off until its top (twice its middle) and the bus both fit in the frame
      while (back < POSE.maxBack && Math.atan2(mid * 2 - hc, d + back) + Math.atan2(hc - deck, back) > 2 * (half - POSE.margin)) back += 2;
      this._poseBack = back;
      // look up at its middle — but no further than keeps the top deck in shot, from where the camera really is
      const at = Math.max(POSE.minBack, back * this.arm), up = half - Math.atan2(hc - deck, at) - POSE.margin;
      this._aim.set(f.x, car.pos.y + Math.min(mid, hc + Math.tan(up) * (d + at)), f.z);
      this._poseYaw = d > 0.5 ? Math.atan2(ax, az) : this.baseYaw; // straight at it, over the bus
      if (this.poseT === 0 || (this._wasOrbiting && !orbiting)) { this._swing0 = this.swing; this.poseT = 0; }
      this.poseT = Math.min(1, this.poseT + dt / POSE.time);
    } else this.poseT = Math.max(0, this.poseT - dt / POSE.out);
    this._wasOrbiting = orbiting;
    this.pose = smooth01(this.poseT);
    // the swing round the car: parked, it pans round to the roomy side and sways there; framing a sight, it
    // comes round in step with the move; otherwise it swings back behind the car the short way
    if (orbiting) {
      this._parkT += dt;
      const goal = this._parkSwing + ORBIT.sway * Math.sin((this._parkT / ORBIT.swayT) * Math.PI * 2);
      this.swing += angleDiff(this.swing, goal) * k(ORBIT.pan);
    } else if (f) {
      this.swing = this._swing0 + angleDiff(this._swing0, angleDiff(this.baseYaw, this._poseYaw)) * this.pose;
    } else {
      this.swing += angleDiff(this.swing, 0) * k(ORBIT.back);
    }
    // close and low for the parked look at the car (the sight's framing, worked out in _frame, gives way to it)
    const base = cfg.pitch * DEG, parked = this.orbit, posed = this.pose * (1 - this.orbit);
    this.modePitch = -this.open * cfg.skyPitch * DEG + parked * (ORBIT.pitch - base);
    this.modeDist = -this.open * cfg.skyDrop + parked * (orbitDist - cfg.base);
    this.lift = parked * ORBIT.lift;
    this.posed = posed;
  }

  /**
   * Parked: measure the open space round the car from where the camera would sit (out past the arm's length)
   * and pick the side — and the bearing on it — the shot pans round to.
   */
  _pickSide(car, armLength) {
    const x = car.pos.x, z = car.pos.z, y = car.pos.y, R = 90, need = armLength + 4;
    this._near.length = 0;
    for (const o of this.occluders) {
      if (o.maxY < y + 2 || o.minY > y + 4 || o.maxX < x - R || o.minX > x + R || o.maxZ < z - R || o.minZ > z + R) continue;
      this._near.push(o);
    }
    const room = (sw) => { const a = this.baseYaw + sw; return this._rayClear(x, z, -Math.sin(a), -Math.cos(a), 60); }; // (the camera sits opposite its look)
    let best = null;
    for (const side of [1, -1]) {
      const rooms = PARK_SWINGS.map((sw) => room(side * sw));
      const total = rooms.reduce((t, r) => t + r, 0);
      // the preferred bearing with room for the arm, else whichever has the most room
      let i = rooms.findIndex((r) => r >= need);
      if (i < 0) i = rooms.indexOf(Math.max(...rooms));
      if (!best || total > best.total) best = { total, swing: side * PARK_SWINGS[i] };
    }
    this._parkSwing = best.swing;
    this._parkT = 0;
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
   * map bounds; past it is empty space). Checks the view's centre line and its two sides. Far off, the haze
   * swallows the edge, so the frame may look a little past it there.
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
    const p0 = this.cfg.pitch * DEG + this.modePitchEff + this.avoid.pitch + this.liftPitch;
    // close to the wall: towards straight down, smoothly
    let wall = 0;
    if (this.wallDist) {
      const s = Math.max(0, Math.min(1, (WALL_FAR - this.wallDist(tx, tz)) / (WALL_FAR - WALL_NEAR)));
      wall = Math.max(0, s * s * (3 - 2 * s) * (this.cfg.edgeMax * DEG - p0));
    }
    if (D > EDGE_GONE) return wall;
    // and always enough that the top of the frame stops short of the model's edge (allowing for the trail,
    // which lowers the real angle a little at speed)
    const slack = EDGE_SLACK * Math.max(0, (D - EDGE_HAZE) / (EDGE_GONE - EDGE_HAZE));
    const half = (this.cfg.fov / 2) * DEG, pMax = this.cfg.maxPitch * DEG, trail = this.cfg.trail * Math.min(1, this.speed / PHYS.maxSpeed);
    const dist = this.viewDist * this.avoid.dist;
    for (let p = p0; p <= pMax + 1e-6; p += 1.5 * DEG) {
      const V = dist * Math.sin(p), H = dist * Math.cos(p) + trail;
      // the frame's top edge (below the horizontal; negative = above it) against the line down to the edge —
      // unless that line is so close to the horizon that the void past the edge is only a sliver
      const edge = Math.atan2(V, H + D);
      if (edge <= VOID_OK || Math.atan2(V, H) - half >= edge - slack) return Math.max(wall, p - p0);
    }
    return Math.max(wall, pMax - p0);
  }

  /**
   * What the camera looks at, and from where (as the yaw / pitch / distance the rest of the rig works with).
   * Normally the chase target. Framing a sight, the camera's spot is eased round the bus on a cylinder — its
   * height and distance going straight down from the chase spot to the low spot behind the bus, so it never
   * rises on the way — while the look-at point slides over to the sight's middle: the move ends looking
   * straight at it.
   */
  _frame(car) {
    const e = this.posed;
    this.view.copy(this.target);
    this.viewDist = this.dist;
    this.swingEff = this.swing;
    this.modePitchEff = this.modePitch;
    if (!(e > 0)) return;
    const p = this.cfg.pitch * DEG + this.modePitch, yaw = this.baseYaw + this.swing;
    const r = (this.dist * Math.cos(p) + (this._poseBack - this.dist * Math.cos(p)) * e) * this.arm;
    const h = this.dist * Math.sin(p) + (POSE.height - this.dist * Math.sin(p)) * e;
    const c = this._centre.copy(this.target).lerp(car.pos, e); // (the chase target leads the car when it's moving)
    c.set(c.x - Math.sin(yaw) * r, c.y + h, c.z - Math.cos(yaw) * r); // the camera's spot
    this.view.lerp(this._aim, e);
    const dx = this.view.x - c.x, dz = this.view.z - c.z, flat = Math.hypot(dx, dz) || 1e-3;
    this.viewDist = Math.hypot(flat, c.y - this.view.y);
    this.swingEff = angleDiff(this.baseYaw, Math.atan2(dx, dz));
    this.modePitchEff = Math.atan2(c.y - this.view.y, flat) - this.cfg.pitch * DEG;
  }

  update(dt, car, instant = false) {
    const k = (rate) => (instant ? 1 : 1 - Math.exp(-rate * dt));

    const speed = (this.speed = Math.hypot(car.vel.x, car.vel.y));
    const lift = this._ceilingLift(car);
    this._moods(dt, car, k, lift > 0);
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
    this.target.y += (car.pos.y + this.lift - this.target.y) * kt;
    this.target.z += (car.pos.z + this._lead.z + car.vel.y * fa - this.target.z) * kt;
    // a subtle pull-back with speed (plus the moods: in a little on the open road, out for the orbit); under
    // a building that spans the road, back along the view line until we're above its roof. Never higher than
    // VIEW_CEILING allows for.
    let want = this.cfg.base + this.cfg.pull * Math.min(1, speed / PHYS.maxSpeed) + this.modeDist;
    if (!lift && this.pitch > 0.1) want = Math.min(want, this.hMax / Math.sin(this.pitch));
    this.dist += (Math.max(want, lift) - this.dist) * k(lift ? 4 : 1.8);
    this.liftPitch += ((lift ? LIFT_TILT : 0) - this.liftPitch) * k(lift ? 4 : 2.2);
    this._frame(car);
    this.baseYaw = lerpAngle(this.baseYaw, this.desiredYaw(car), k(FOLLOW.yaw));

    this._chooseView(dt, car);
    const returning = this.goal.yaw === 0 && this.goal.pitch === 0 && this.goal.dist === 1;
    const ka = k(returning ? 1.6 : 3.2);
    this.avoid.yaw += (this.goal.yaw - this.avoid.yaw) * ka;
    this.avoid.pitch += (this.goal.pitch - this.avoid.pitch) * ka;
    this.avoid.dist += (this.goal.dist - this.avoid.dist) * ka;
    this.arm += (this._armGoal - this.arm) * ka;

    this.yaw = this.baseYaw + this.swingEff + this.avoid.yaw;
    const ep = this._edgePitch(); // near the model's edge: rise and look down, so the frame stays on the model
    this.edgePitch += (ep - this.edgePitch) * k(ep > this.edgePitch ? 3 : 1.4);
    this.pitch = Math.min(Math.max(this.cfg.maxPitch, this.cfg.edgeMax) * DEG, this.cfg.pitch * DEG + this.modePitchEff + this.avoid.pitch + this.liftPitch + this.edgePitch);
    const cam = this.camera;
    if (cam.fov !== this.cfg.fov) {
      cam.fov = this.cfg.fov;
      cam.updateProjectionMatrix();
    }
    // the camera body: damped toward the ideal spot in world space, so it lags through turns (swinging wide
    // of them) and trails a little at speed. Part of the car's velocity is fed forward so the trail at top
    // speed is exactly cfg.trail metres, at any frame rate.
    this._camPos(this.yaw, this.pitch, this._ideal, this.avoid.dist);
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
    cam.lookAt(this.view);
  }
}
