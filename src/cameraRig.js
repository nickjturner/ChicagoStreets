// cameraRig.js — CJS2-style high-angle chase camera, flown like a camera helicopter: steep tilt, a lens that
// opens up with speed; its heading is a damped spring, not a lock to the car's nose, so it swings wide through an
// intersection and settles back behind the car with a slight overshoot; its follow distance sits closer at a
// standstill and eases back to the baseline as speed builds (with a short stretch as NOS lights, so the car
// never shrinks away down a street), while its body is damped toward that spot (so it trails a little at
// speed, showing off a slide). The look-at point
// follows a touch more lazily, it shakes on hard hits — it swings around or tilts up when a building would
// block the line of sight, and its body is pulled in short of any wall it would otherwise swing through.
// In a street race, with a cruiser on your tail, it also pulls back a little and tips its look-at point toward
// your rear (partway out to the cruiser), so the lights and bumpers stay in the lower frame; a cruiser right on
// the bumper adds a fine, sustained tremble to the body. Both ease in as it closes and out as it drops back.
// Three framing moods blend in on top: up to speed on a wide, straight road it sinks and tilts up to frame
// the skyline; parked a few seconds, hands off, it drifts down and in for a close, low look at the car, panned
// round to whichever side has the most room; and given a sight to frame (the tour bus's photo stop) it comes
// round low behind the bus and tilts up to look straight at the sight over it.
// Most smoothing is exponential (1 - e^(-k·dt)), and the heading spring runs on fixed 1/240 s steps, so it
// all feels the same at 60 Hz and 120 Hz+.
import * as THREE from 'three';
import { angleDiff } from './path.js';
import { segmentHitsBox } from './collision.js';
import { inRing } from './ring.js';
import { PHYS } from './car.js';
import { groundAt } from './terrain.js';

const DEG = Math.PI / 180;
const LIFT_TILT = 28 * DEG; // looking down on a building we're driving through (plan view of its roof)
// trail = how far the camera body lags behind its ideal spot at top speed (the helicopter's lag — it also
// pulls the view back a little). skyPitch / skyDrop: on an open road the camera tilts up by this many degrees
// and sinks this many metres.
// Chase-helicopter tuning (read live every frame — in dev, change window.__chicago.rig.cfg in the console):
//   yawSpring / yawDamping  heading spring stiffness (rad/s² per rad) and rotational damping (1/s). Lower
//                           stiffness or damping = a wider, lazier swing through turns; more damping = tighter.
//   closeAt / closeFull     at a standstill the camera sits closeAt × `base` closer to the car (a heavier, lower
//                           street-level view); that ease returns to the baseline by closeFull m/s (25 mph).
//   elasticMax / nosStretchT
//                           NOS: the extra share of `base` held for the first nosStretchT s of a burst, then it
//                           settles back to the baseline (it is not held for the whole burst).
//   elasticRate             how quickly the NOS stretch eases in and out (1/s).
//   brakeOn / brakeFull     deceleration (m/s², positive) where the lens starts / finishes dropping its NOS
//                           kick under hard braking.
//   fovMin / fovMax         the lens at rest / at top speed (degrees). Kept narrow: town speeds sit near
//                           fovMin, and even top speed opens the blocks only a little.
//   nosFov                  extra degrees while NOS fires (eased in and out; dropped under hard braking).
//   fovRate                 how quickly the lens eases toward that (1/s).
//   lookAhead / lookFull    m the look-at point moves further ahead along the way the car is going, reaching
//                           that at lookFull × top speed: the car sits lower in the frame, more road in view.
//   speedShake / speedShakeOn
//                           m of fine, fast body vibration above speedShakeOn m/s (70 mph), growing to top speed.
//   pursuitPull             race mode: share of `base` added to the follow distance while a cruiser is after you.
//   pursuitLook             0…1: how far the look-at point shifts toward your rear / the nearest cruiser.
//   pursuitNear / pursuitFar
//                           m: closer than near, the pursuit framing comes in; beyond far it lets go (the gap
//                           between holds it, so it never flickers); pursuitClose m: inside this the tremor grows.
//   pursuitRate             how quickly the framing and the tremor ease in and out (1/s).
//   tremor                  m: the body's fine tremble with a cruiser on your bumper (0 turns it off).
export const CHASE = {
  pitch: 35, base: 42, trail: 7, maxPitch: 84, edgeMax: 60, skyPitch: 10, skyDrop: 2,
  fovMin: 55, fovMax: 63, nosFov: 2, fovRate: 2.5,
  lookAhead: 4, lookFull: 0.75, speedShake: 0.045, speedShakeOn: 31.3, // (70 mph)
  closeAt: 0.22, closeFull: 11.2, elasticMax: 0.07, nosStretchT: 1.5, elasticRate: 6, brakeOn: 3, brakeFull: 10,
  pursuitPull: 0.2, pursuitLook: 0.4, pursuitNear: 30, pursuitFar: 35, pursuitClose: 12, pursuitRate: 2.2, tremor: 0.06,
  yawSpring: 22, yawDamping: 8,
}; // 35°, the phones' angle (user: lower the desktop to match mobile)
// Phones in landscape: the short, wide screen makes the desktop framing feel distant, so sit closer and
// slightly tighter. (Still well under VIEW_CEILING, which assumes the desktop rig.)
export const CHASE_MOBILE = { ...CHASE, base: 30, trail: 4, closeAt: 0.16, fovMin: 52, fovMax: 60, nosFov: 2, skyPitch: 12, skyDrop: 1.5 }; // phones: closer (user); less trail, as the low angle shows far more for it; a touch more open-road tilt for the narrower lens
// --- Low chase camera (C cycles the views) ----------------------------------------------------------
// A camera set back behind the car's tail, looking ahead of it down the road. It pulls back and opens its
// lens a little with speed and acceleration, eases in under hard braking, and while reversing it swings
// smoothly round to face back past the car and lifts slightly, so obstacles behind stay in view. Position,
// look-at point and heading are damped exponentially (frame-rate independent), and a sweep from the car to
// the camera keeps it clear of buildings, L-train pillars and lowered ceilings.
// height sits 2.7 m higher than before so the camera looks down on the roof and hood instead of flat from
// behind; lookUp aims at road level just past the front bumper, so the hood and headlight throw show and
// the storefronts and awnings still sit in frame.
// bigRise / bigBack: extra camera height / distance for bigger vehicles (EMT, fire engine, tour bus, city
// bus), scaled by their length beyond a sedan's; lookExtra keeps the aim point ahead of the longer nose.
// lClear: under the 'L' it sinks to this far (m) below the cross beams, but never lower than lMin above the road;
// it starts down lSoon s of travel before the tracks, easing in at lIn and back up at lOut (1/s).
export const LOW_CHASE = {
  dist: 9.2, height: 6.2, pivot: 1.6, lookUp: 0.05, lookAhead: 9.4, lookSpeed: 7.0,
  bigRise: 1.6, bigBack: 3.2, bigSpan: 3.6,
  speedPull: 3.4, accelPull: 1.4, accelFull: 14, brakePull: 1.8, brakeOn: 3, brakeFull: 10,
  fovMin: 56, fovMax: 71, fovRate: 2.4, yawRate: 5.2, posRate: 7.5, aimRate: 6.0,
  reverseLift: 0.8, reverseRate: 3.2, clear: 0.8, slideRate: 14,
  lClear: 1, lMin: 2.8, lSoon: 0.45, lIn: 5, lOut: 2.2,
};
// Camera framing follows the viewport itself, not the touch / mobile flag: a tablet shares the touch flag
// with a phone but its big screen needs the desktop camera distance. The short edge picks the framing
// smoothly (tight phone zoom below 500 px, full desktop pull-back from 700 px) and the aspect ratio adds
// extra distance on narrow (4:3 tablet) screens so the horizontal road sightline matches a 16:9 desktop.
const PHONE_SHORT = 500, TABLET_SHORT = 700, REF_ASPECT = 16 / 9;

// View adjustments tried when the car is hidden, cheapest first (yaw swing vs. tilting up).
const YAW_STEPS = [0, -14, 14, -28, 28, -42, 42, -56, 56, -70, 70].map((d) => d * DEG);
const PITCH_STEPS = [0, 7, 14, 21, 29].map((d) => d * DEG);
const PITCH_COST = 0.8; // per radian, relative to yaw — tilting up reads gentler than swinging
// Near the model's edge the view turns in toward the city — the edge and the void past it fall behind the
// camera — and rises no further than edgeMax. It starts turning and rising WALL_FAR m out and is at both from
// WALL_NEAR m in, whichever way the car faces (user: "raise it to a maximum of 60 degrees, but turn it in
// towards the city instead of fixing behind the hero car").
const WALL_FAR = 80, WALL_NEAR = 12;
// The camera body is kept CLEAR m off a wall it would cross (the near plane is 1 m, so the wall never opens
// up), and never comes closer than CAM_MIN m to the look-at point to get there.
const CLEAR = 1.2, CAM_MIN = 5;
// Low chase: an overhead structure whose underside is less than this far above the road under the car (m) is
// something it is driving on, not under.
const OVERHEAD_MIN = 1.5;
// The pursuit tremor's frequency (Hz): fast enough to read as a shiver through the body, slow enough that a
// 60 Hz frame still shows it as movement rather than noise. Its size is CHASE.tremor.
const TREMOR_HZ = 14;
// The model's edge melts into the fog: closer than EDGE_HAZE m it must stay out of frame; from there to
// EDGE_GONE m the top of the frame may show progressively more beyond it (up to EDGE_SLACK above it).
const EDGE_HAZE = 650, EDGE_GONE = 1400, EDGE_SLACK = 6 * DEG;
// A low camera (the parked orbit, the photo pose) sees the model's edge as a sliver right on the horizon:
// up to VOID_OK below it, that's fine to show.
const VOID_OK = 0.5 * DEG;
// Follow stiffnesses (per second): the camera body and the look-at point. The heading is a spring instead
// (CHASE.yawSpring / yawDamping), so it swings wide through turns before settling back behind the car.
const FOLLOW = { pos: 6.5, aim: 4.0 };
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
/** Chase-camera tuning for a viewport (CSS pixels): phone framing on small screens, desktop framing on
 *  tablets / desktops, blended smoothly by short edge, with a small aspect-ratio pull-back on 4:3 screens. */
export function chaseConfigForViewport(width = window.innerWidth, height = window.innerHeight) {
  const w = width > 0 ? width : 1280, h = height > 0 ? height : 720;
  const shortEdge = Math.min(w, h), aspect = w / Math.max(1, h);
  const size = smooth01((shortEdge - PHONE_SHORT) / (TABLET_SHORT - PHONE_SHORT));
  const aspectPull = 1 + Math.max(0, REF_ASPECT - aspect) * 0.22;
  const mix = (a, b) => a + (b - a) * size;
  return {
    ...CHASE,
    base: mix(CHASE_MOBILE.base, CHASE.base) * aspectPull,
    trail: mix(CHASE_MOBILE.trail, CHASE.trail),
    closeAt: mix(CHASE_MOBILE.closeAt, CHASE.closeAt),
    fovMin: mix(CHASE_MOBILE.fovMin, CHASE.fovMin),
    fovMax: mix(CHASE_MOBILE.fovMax, CHASE.fovMax),
    skyPitch: mix(CHASE_MOBILE.skyPitch, CHASE.skyPitch),
    skyDrop: mix(CHASE_MOBILE.skyDrop, CHASE.skyDrop),
  };
}
/** Low chase-camera tuning for a viewport: a little closer on phones, pulled back on 4:3 screens. */
export function lowChaseConfigForViewport(width = window.innerWidth, height = window.innerHeight) {
  const w = width > 0 ? width : 1280, h = height > 0 ? height : 720;
  const shortEdge = Math.min(w, h), aspect = w / Math.max(1, h);
  const size = smooth01((shortEdge - PHONE_SHORT) / (TABLET_SHORT - PHONE_SHORT));
  const aspectPull = 1 + Math.max(0, REF_ASPECT - aspect) * 0.25;
  return { ...LOW_CHASE, dist: LOW_CHASE.dist * (0.86 + 0.14 * size) * aspectPull };
}
/** Steady lag (seconds of travel) of an exponential damper `x += (goal - x)·(1 - e^(-k·dt))` chasing a goal
 *  that moves at constant speed: dt / (e^(k·dt) - 1). It tends to 1/k but shifts a little with frame rate,
 *  so the rig feeds the car's velocity forward by the difference and frames identically at 60 Hz or 144 Hz. */
const settle = (k, dt) => dt / Math.expm1(k * dt);

// Highest point the chase camera's body ever reaches, plus margins: at full NOS stretch and with the pursuit
// framing out in race mode, looking straight down beside the boundary wall, on a raised deck, with the Loop's
// ground relief and shake. The rig never flies higher (the parked orbit and the crane-ups are held under it), so
// no roof above this is ever seen from above and roof detail up there is never built. (The open-road tilt lets
// the top of the frame look slightly upward, but only at walls: a roof can't be seen from below.)
export const VIEW_CEILING =
  CHASE.base * (1 + CHASE.elasticMax + CHASE.pursuitPull) * Math.sin(Math.max(CHASE.pitch * DEG + PITCH_STEPS[PITCH_STEPS.length - 1], CHASE.edgeMax * DEG)) + 7 + 4 + 1;

export class CameraRig {
  /**
   * @param {THREE.PerspectiveCamera} camera  @param {Array} occluders solid AABBs {minX..maxZ}
   * @param {{width?: number, height?: number}} [opts] initial viewport size (defaults to the window)
   */
  constructor(camera, occluders, { width = window.innerWidth, height = window.innerHeight } = {}) {
    this.camera = camera;
    this.cfg = chaseConfigForViewport(width, height);
    this.lowCfg = lowChaseConfigForViewport(width, height);
    this.occluders = occluders;
    this.ceilings = []; // structures the car can drive under (the L, canopies, tunnels: walls / ceilings for the low chase)
    this.world = null; // (main.js): the city's collision world, for the low chase's pillar / post sweep
    this.mode = 'heli'; // 'heli' (high helicopter chase) or 'chase' (low chase)
    this.chaseYaw = Math.PI; // rad: the heading the low chase looks along
    this.chasePos = new THREE.Vector3(); // the low chase's damped camera body
    this.chaseAim = new THREE.Vector3(); // the low chase's damped look-at point
    this.chaseDist = this.lowCfg.dist; // its current follow distance (m)
    this.chaseFov = this.lowCfg.fovMin; // its current lens (degrees)
    this.chaseDrop = 0; // m: how far it has sunk to pass under the 'L'
    this.chaseRev = 0; // 0…1: how far it has swung round to look back while reversing
    this._chasePivot = new THREE.Vector3();
    this._chaseGoal = new THREE.Vector3();
    this._chaseLook = new THREE.Vector3();
    this._chaseNear = [];
    this.liftPitch = 0; // extra downward tilt while lifted over one
    this.bounds = null; // the model's edges (main.js): near them the camera looks down more, keeping the void out of frame
    this.wallDist = null; // (x, z) → metres to the boundary wall (main.js): beside it the view turns inward
    this.input = null; // the driving input (main.js): hands on the controls end the parked orbit
    this.focus = null; // {x, z} a sight to frame (the tour bus's photo stop), set each frame by main.js
    this.noOrbit = false; // (fire.js): hold the gameplay camera — no idle parked-car orbit while a dispatch is active
    // the camera body never flies higher above the car than VIEW_CEILING allows for (NOS stretch included)
    this.hMax = this.cfg.base * (1 + this.cfg.elasticMax + this.cfg.pursuitPull) * Math.sin(this.cfg.edgeMax * DEG);
    this.edgePitch = 0; // extra pitch near the model's edge (never past edgeMax)
    this.edgeYaw = 0; // rad: near the model's edge, how far the view has turned in toward the city
    this.baseYaw = Math.PI;
    this.yawVel = 0; // rad/s: the heading spring's velocity (it overshoots slightly as it catches up)
    this._yawAcc = 0; // s banked for the spring's fixed 1/240 s steps
    this.yaw = Math.PI;
    this.accel = 0; // m/s²: smoothed longitudinal acceleration, from the car's own forward speed (the lens uses it)
    this._prevSpeed = 0;
    this.elastic = 0; // NOS stretch on the follow distance (0…elasticMax), eased in and out
    this.nosT = 0; // s left of the stretch (the first moment of a NOS burst)
    this._wasNos = false;
    this.vib = 0; // m: the high-speed chassis micro-shake's amplitude this frame
    this.fov = this.cfg.fovMin; // degrees: the lens, eased between fovMin and fovMax (+ nosFov) with speed
    this.pursuit = null; // { x, z }: the nearest cruiser after you (main.js, race mode); null when clear
    this.pursuitOn = false; // held between pursuitNear and pursuitFar, so the framing never flickers
    this.pursuitW = 0; // 0…1: how much pursuit framing is applied
    this.tremor = 0; // m: the body's fine tremble with a cruiser on your bumper
    this._tremorPhase = 0; // rad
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
    this._pAim = new THREE.Vector3(); // (the pursuit framing's look-at: your rear, partway out to the cruiser)
    this._pC = new THREE.Vector3(); // (the cruiser's spot)
    this._pts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  }

  /** Recompute camera framing after the viewport changes (size or orientation). */
  setViewport(width = window.innerWidth, height = window.innerHeight) {
    this.cfg = chaseConfigForViewport(width, height);
    this.lowCfg = lowChaseConfigForViewport(width, height);
  }

  /** Pick the camera view: 'heli' (the high helicopter chase) or 'chase' (the low chase). */
  setMode(mode) {
    this.mode = mode === 'chase' ? 'chase' : 'heli';
    return this.mode;
  }

  addShake(amount) {
    this.shake = Math.min(1.6, this.shake + amount);
  }

  desiredYaw(car) {
    if (car.spin?.t > 0) return car.spin.yaw; // spun out (busted): hold the view the way it was going, and watch it spin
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
    this.yawVel = 0;
    this.accel = this.elastic = 0;
    this.nosT = 0;
    this._wasNos = false;
    this.vib = 0;
    this._prevSpeed = car.speed ?? 0;
    this.avoid.yaw = this.avoid.pitch = this.goal.yaw = this.goal.pitch = 0;
    this.avoid.dist = this.goal.dist = 1;
    this._wasOrbiting = false;
    this.posed = 0;
    this.arm = this._armGoal = 1;
    this.open = this._openGoal = this.orbit = this.pose = this.poseT = this.swing = this.idleT = this.lift = 0;
    this.edgePitch = this.edgeYaw = 0;
    this.pursuit = null; // (main.js sets it again next frame): a snap starts from the normal framing
    this.pursuitOn = false;
    this.pursuitW = this.tremor = 0;
    this._probeT = 0;
    this.chaseYaw = this.desiredYaw(car);
    this.chaseRev = 0;
    this.chaseDist = this.lowCfg.dist;
    this.chaseFov = this.lowCfg.fovMin;
    this.chaseAim.copy(car.pos);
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
      if (!segmentHitsBox(a.x, a.y, a.z, b.x, b.y, b.z, o)) continue;
      if (!o.rings || this._enter(a.x, a.y, a.z, b.x - a.x, b.y - a.y, b.z - a.z, o) <= 1) return true;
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
    // parked: stopped, hands off (a cutscene, a race countdown or a live fire dispatch doesn't count)
    const inp = this.input;
    const hands = !!inp && (inp.throttleAxis > 0.04 || inp.brakeAxis > 0.04 || Math.abs(inp.steerAxis) > 0.04 || inp.handbrake);
    const held = !!inp && (inp.cutscene || inp.throttleLock);
    // (once it's orbiting only the controls end it: a knock from passing traffic just shoves the car along)
    const still = this.idleT > IDLE_T || this.speed < 0.5;
    this.idleT = still && !hands && !held && !this.noOrbit && dt > 0 ? this.idleT + dt : 0;
    const orbiting = this.idleT > IDLE_T && !this.noOrbit;
    this.orbit += ((orbiting ? 1 : 0) - this.orbit) * k(orbiting ? ORBIT.in : ORBIT.out);
    const orbitDist = Math.max(ORBIT.near * cfg.base, (car.half ?? 2.2) * ORBIT.len);
    if (orbiting && !this._wasOrbiting) this._pickSide(car, orbitDist); // just settled: which side has the room?
    // a sight to frame: one eased move in (restarted from wherever the camera is if the parked look hands back to it)
    const f = this.focus;
    if (f) {
      const ax = f.x - car.pos.x, az = f.z - car.pos.z, d = Math.hypot(ax, az);
      const half = (this.fov / 2) * DEG, deck = (car.half ?? 2.2) * 0.4, hc = POSE.height, mid = f.y ?? 5;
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

  /** Metres from (x, z) to the model's edge: the boundary wall where there is one, else the map's own edge. */
  _edgeDist(x, z) {
    let d = this.wallDist ? this.wallDist(x, z) : Infinity;
    const b = this.bounds;
    if (b) d = Math.min(d, x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z);
    return d;
  }

  /**
   * Near the model's edge the view turns in toward the city, so the edge and the void past it fall behind the
   * camera instead of being kept out of frame by a near-vertical rise. The turn eases in over WALL_FAR m and is
   * complete from WALL_NEAR m in; "in" is the way the edge distance grows, whichever side of the map it is.
   */
  _edgeYaw() {
    if (this.posed > 0.35) return 0; // (a sight to frame keeps the heading it was posed with)
    const x = this.target.x, z = this.target.z, d = this._edgeDist(x, z);
    if (!(d < WALL_FAR)) return 0;
    const s = Math.max(0, Math.min(1, (WALL_FAR - d) / (WALL_FAR - WALL_NEAR)));
    const want = s * s * (3 - 2 * s);
    const h = 6; // (m: a central difference of the edge distance gives the way in)
    const gx = this._edgeDist(x + h, z) - this._edgeDist(x - h, z);
    const gz = this._edgeDist(x, z + h) - this._edgeDist(x, z - h);
    if (Math.hypot(gx, gz) < 1e-3) return 0;
    const here = this.baseYaw + this.swingEff + this.avoid.yaw;
    return angleDiff(here, Math.atan2(gx, gz)) * want;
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
    // close to the wall: up toward edgeMax, smoothly
    let wall = 0;
    if (this.wallDist) {
      const s = Math.max(0, Math.min(1, (WALL_FAR - this.wallDist(tx, tz)) / (WALL_FAR - WALL_NEAR)));
      wall = Math.max(0, s * s * (3 - 2 * s) * (this.cfg.edgeMax * DEG - p0));
    }
    if (D > EDGE_GONE) return wall;
    // and always enough that the top of the frame stops short of the model's edge (allowing for the trail,
    // which lowers the real angle a little at speed)
    const slack = EDGE_SLACK * Math.max(0, (D - EDGE_HAZE) / (EDGE_GONE - EDGE_HAZE));
    // (never past edgeMax: the turn inward handles the rest, so the old rise to near-vertical is gone)
    const half = (this.fov / 2) * DEG, pMax = Math.min(this.cfg.maxPitch, this.cfg.edgeMax) * DEG, trail = this.cfg.trail * Math.min(1, this.speed / PHYS.maxSpeed);
    const dist = this.viewDist * this.avoid.dist;
    for (let p = p0; p <= pMax + 1e-6; p += 1.5 * DEG) {
      const V = dist * Math.sin(p), H = dist * Math.cos(p) + trail;
      // the frame's top edge (below the horizontal; negative = above it) against the line down to the edge —
      // unless that line is so close to the horizon that the void past the edge is only a sliver
      const edge = Math.atan2(V, H + D);
      if (edge <= VOID_OK || Math.atan2(V, H) - half >= edge - slack) return Math.max(wall, p - p0);
    }
    return Math.max(0, wall, pMax - p0);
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

  /** Where the segment a → a + d first enters `box` (its real footprint, where it has `rings`), as a fraction 0…1 (Infinity if it misses). */
  _enter(ax, ay, az, dx, dy, dz, b) {
    let t0 = 0, t1 = 1, ta, tb, s;
    if (Math.abs(dx) < 1e-9) { if (ax < b.minX || ax > b.maxX) return Infinity; } else {
      ta = (b.minX - ax) / dx; tb = (b.maxX - ax) / dx;
      if (ta > tb) { s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) return Infinity;
    }
    if (Math.abs(dy) < 1e-9) { if (ay < b.minY || ay > b.maxY) return Infinity; } else {
      ta = (b.minY - ay) / dy; tb = (b.maxY - ay) / dy;
      if (ta > tb) { s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) return Infinity;
    }
    if (Math.abs(dz) < 1e-9) { if (az < b.minZ || az > b.maxZ) return Infinity; } else {
      ta = (b.minZ - az) / dz; tb = (b.maxZ - az) / dz;
      if (ta > tb) { s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) return Infinity;
    }
    if (!b.rings) return t0;
    // the box's corners can stand well out over the street beside an angled building: go by its outline
    const x = ax + dx * t0, z = az + dz * t0;
    let best = Infinity;
    for (const r of b.rings) {
      if (inRing(x, z, r)) return t0;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const ex = r[i][0] - r[j][0], ez = r[i][1] - r[j][1], den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-9) continue;
        const ox = r[j][0] - ax, oz = r[j][1] - az;
        const t = (ox * ez - oz * ex) / den, u = (ox * dz - oz * dx) / den;
        if (u >= 0 && u <= 1 && t >= t0 && t <= t1 && t < best) best = t;
      }
    }
    return best;
  }

  /**
   * Keep the camera body out of the buildings. The view solver only steps in when the car itself is hidden;
   * the wide swing through a turn, the trail at speed and the elastic stretch can all drag the body through a
   * wall while the car stays in view. So a hard limit on top: the line from the look-at point to the body must
   * cross no building — if it does, the body is pulled in along that line to just short of the first wall.
   * It comes in at once (no frame is spent inside one) and eases back out through the body's own damping.
   */
  _keepClear(p = this.pos) {
    const v = this.view;
    const dx = p.x - v.x, dy = p.y - v.y, dz = p.z - v.z, dist = Math.hypot(dx, dy, dz);
    if (dist < 1e-3) return;
    const minX = Math.min(v.x, p.x), maxX = Math.max(v.x, p.x);
    const minY = Math.min(v.y, p.y), maxY = Math.max(v.y, p.y);
    const minZ = Math.min(v.z, p.z), maxZ = Math.max(v.z, p.z);
    let t = 1;
    for (const o of this.occluders) {
      if (o.maxX < minX || o.minX > maxX || o.maxY < minY || o.minY > maxY || o.maxZ < minZ || o.minZ > maxZ) continue;
      const h = this._enter(v.x, v.y, v.z, dx, dy, dz, o);
      if (h > 0 && h < t) t = h;
    }
    if (t >= 1) return;
    const room = Math.max(CAM_MIN, t * dist - CLEAR);
    if (room >= dist) return;
    const s = room / dist;
    p.set(v.x + dx * s, v.y + dy * s, v.z + dz * s);
  }

  /**
   * Advance the heading spring toward `goal` on fixed 1/240 s steps (banked in `_yawAcc`), so the swing is
   * the same at 30, 60 or 144 Hz. Slightly underdamped, it trails the goal through a turn — swinging wide of
   * the car — then catches up with a small overshoot; `yawSpring` (stiffness) and `yawDamping` set how wide
   * and how quick it does that.
   */
  _springYaw(goal, dt, instant) {
    if (instant) { this.baseYaw = goal; this.yawVel = this._yawAcc = 0; return; }
    if (!(dt > 0)) return;
    const cfg = this.cfg, h = 1 / 240;
    this._yawAcc = Math.min(this._yawAcc + dt, 0.1); // (never bank a stall-sized burst)
    while (this._yawAcc >= h) {
      const err = angleDiff(this.baseYaw, goal); // (where we are → the goal: the spring pulls toward it)
      this.yawVel += (cfg.yawSpring * err - cfg.yawDamping * this.yawVel) * h;
      this.baseYaw += this.yawVel * h;
      this._yawAcc -= h;
    }
  }

  // --- low chase camera ---------------------------------------------------------------------
  /** Heading the low chase looks along: the car's nose (leaning toward where it really travels through a
   *  slide), turned right round while reversing so the view faces back past the tail. */
  _chaseYawGoal(car) {
    let yaw = car.spin?.t > 0 ? car.spin.yaw : car.heading;
    const v = Math.hypot(car.vel.x, car.vel.y);
    if (v > 3 && !(car.spin?.t > 0)) {
      const along = (car.vel.x * Math.sin(car.heading) + car.vel.y * Math.cos(car.heading)) / v;
      yaw += angleDiff(yaw, Math.atan2(car.vel.x, car.vel.y)) * 0.5 * Math.max(0, along) * Math.min(1, v / 10);
    }
    if (car.speed < -0.4) yaw += Math.PI; // reversing
    return yaw;
  }

  /** Segment a → b against a box grown by `pad`: fraction 0…1 where it first enters (Infinity if clear). */
  _enterPadded(ax, ay, az, dx, dy, dz, b, pad) {
    let t0 = 0, t1 = 1, ta, tb, s;
    const x0 = b.minX - pad, x1 = b.maxX + pad, y0 = b.minY - pad, y1 = b.maxY + pad, z0 = b.minZ - pad, z1 = b.maxZ + pad;
    if (Math.abs(dx) < 1e-9) { if (ax < x0 || ax > x1) return Infinity; } else {
      ta = (x0 - ax) / dx; tb = (x1 - ax) / dx;
      if (ta > tb) { s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) return Infinity;
    }
    if (Math.abs(dy) < 1e-9) { if (ay < y0 || ay > y1) return Infinity; } else {
      ta = (y0 - ay) / dy; tb = (y1 - ay) / dy;
      if (ta > tb) { s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) return Infinity;
    }
    if (Math.abs(dz) < 1e-9) { if (az < z0 || az > z1) return Infinity; } else {
      ta = (z0 - az) / dz; tb = (z1 - az) / dz;
      if (ta > tb) { s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) return Infinity;
    }
    return t0;
  }

  /** The sweep's clearance off something `gap` m from the car: less when the car itself is already close beside
   *  it, so a wall alongside never swallows the start of the sweep (which would flick the camera in and out). */
  _padFor(gap) {
    return Math.min(this.lowCfg.clear, Math.max(0, gap) * 0.7);
  }

  /** Metres from a point to a box (0 inside it). */
  _boxGap(p, b) {
    return Math.hypot(Math.max(b.minX - p.x, 0, p.x - b.maxX), Math.max(b.minY - p.y, 0, p.y - b.maxY), Math.max(b.minZ - p.z, 0, p.z - b.maxZ));
  }

  /** The low chase's sweep against a building's real outline: each wall a thin slab grown by the clearance. */
  _enterWalls(a, dx, dy, dz, b) {
    let best = Infinity;
    for (const r of b.rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [x0, z0] = r[j], ex = r[i][0] - x0, ez = r[i][1] - z0, L = Math.hypot(ex, ez);
      if (L < 1e-6) continue;
      const ux = ex / L, uz = ez / L, ox = a.x - x0, oz = a.z - z0;
      const w = this._wall ?? (this._wall = { minZ: 0, maxZ: 0 }); // (in the wall's own frame: x along it, z off it)
      w.minX = 0; w.maxX = L; w.minY = b.minY; w.maxY = b.maxY;
      const p = this._wallP ?? (this._wallP = { x: 0, y: 0, z: 0 });
      p.x = ox * ux + oz * uz; p.y = a.y; p.z = oz * ux - ox * uz;
      const h = this._enterPadded(p.x, p.y, p.z, dx * ux + dz * uz, dy, dz * ux - dx * uz, w, this._padFor(this._boxGap(p, w)));
      if (h > 0 && h < best) best = h;
    }
    return best;
  }

  /**
   * Nearest fraction 0…1 along a → b where the segment enters a solid (buildings, overhead ceilings / L
   * structures, and the city's untagged round pillars / posts), each grown by the low chase's clearance.
   * 1 = the whole segment is clear.
   */
  _chaseSweep(a, b, pillars, floor) {
    const pad = this.lowCfg.clear, dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const minX = Math.min(a.x, b.x) - pad, maxX = Math.max(a.x, b.x) + pad;
    const minY = Math.min(a.y, b.y) - pad, maxY = Math.max(a.y, b.y) + pad;
    const minZ = Math.min(a.z, b.z) - pad, maxZ = Math.max(a.z, b.z) + pad;
    let t = 1;
    for (let pass = 0; pass < 2; pass++) {
      const list = pass === 0 ? this.occluders : this.ceilings;
      if (!list) continue;
      for (const c of list) {
        if (c.maxX + pad < minX || c.minX - pad > maxX || c.maxY + pad < minY || c.minY - pad > maxY || c.maxZ + pad < minZ || c.minZ - pad > maxZ) continue;
        const o = c.underL === undefined ? c : this._lBox(c, a.x, a.z);
        // a deck, a ramp or a tunnel's lid we're on top of is our road, not a ceiling (its box takes in its slope,
        // so it stands a little over the road): only what clears the car's roof can be overhead
        if (pass === 1 && o.minY < floor + OVERHEAD_MIN) continue;
        const h = o.rings ? this._enterWalls(a, dx, dy, dz, o) : this._enterPadded(a.x, a.y, a.z, dx, dy, dz, o, this._padFor(this._boxGap(a, o)));
        if (h > 0 && h < t) t = h;
      }
    }
    // L-train pillars and other round street colliders (the car's own collision world; untagged posts only)
    const w = this.world;
    if (pillars && w?.hash) {
      const near = w.hash.query(minX, minZ, maxX, maxZ, this._chaseNear);
      const dd = dx * dx + dz * dz;
      if (dd > 1e-9) for (const it of near) {
        if (it.type !== 1 || it.off || it.tag || it.r < 0.45 || it.r > 1.4) continue;
        const ox = a.x - it.x, oz = a.z - it.z, r = it.r + this._padFor(Math.hypot(ox, oz) - it.r);
        const c = ox * ox + oz * oz - r * r;
        if (c <= 0) continue;
        const bq = ox * dx + oz * dz;
        if (bq >= 0) continue;
        const disc = bq * bq - dd * c;
        if (disc < 0) continue;
        const h = (-bq - Math.sqrt(disc)) / dd;
        if (h > 0 && h < t) t = h;
      }
    }
    return t;
  }

  /** An 'L' box as it stands here: one runs a whole street, its foot at the lowest ground along it, while the steel
   *  follows the street's rise and fall. So its underside is measured from the ground at (x, z). */
  _lBox(o, x, z) {
    const b = this._lb ?? (this._lb = {});
    b.minX = o.minX; b.maxX = o.maxX; b.minZ = o.minZ; b.maxZ = o.maxZ; b.maxY = o.maxY;
    b.minY = groundAt(x, z) + o.underL;
    return b;
  }

  /** How far (m) the low chase must sink from height `h` above the car to run below the 'L': its tracks over
   *  the stretch from the camera's spot to just ahead of the car. 0 when they're clear of it. */
  _underL(car, sy, cy, h) {
    const L = this.lowCfg, x = car.pos.x, z = car.pos.z, y = car.pos.y;
    const bx = -sy * this.chaseDist, bz = -cy * this.chaseDist; // (car → camera)
    const ax = x + car.vel.x * L.lSoon, az = z + car.vel.y * L.lSoon; // (where the car will be)
    const dx = x + bx - ax, dz = z + bz - az;
    let drop = 0;
    for (const c of this.ceilings) {
      if (c.underL === undefined) continue;
      const o = this._lBox(c, x, z);
      if (o.minY < y + OVERHEAD_MIN) continue;
      const d = Math.min(h - L.lMin, y + h - (o.minY - L.lClear));
      if (d <= drop) continue;
      const mid = (o.minY + o.maxY) / 2;
      if (this._enterPadded(ax, mid, az, dx, 0, dz, o, L.clear) <= 1) drop = d;
    }
    return drop;
  }

  /** Per frame for the low chase camera: speed / braking dynamics, smoothing and collision pull-in. */
  _updateChase(dt, car, instant, k) {
    const L = this.lowCfg;
    const vmax = Math.max(8, car.phys?.maxSpeed ?? PHYS.maxSpeed);
    const sf = smooth01(Math.min(1, Math.abs(car.speed) / vmax)); // 0…1 speed share
    const down = smooth01((-this.accel - L.brakeOn) / Math.max(1e-3, L.brakeFull - L.brakeOn));
    const brakeW = down * (car.speed > 0.5 ? 1 : 0);
    const accW = smooth01((this.accel - 1.5) / Math.max(1e-3, L.accelFull - 1.5));
    const revGoal = car.speed < -0.5 ? 1 : 0;
    this.chaseRev = instant ? revGoal : this.chaseRev + (revGoal - this.chaseRev) * k(L.reverseRate);
    const revW = this.chaseRev;
    // heading: damped toward the goal; turning right round for reverse is eased a little slower
    const yawGoal = this._chaseYawGoal(car);
    if (instant) this.chaseYaw = yawGoal;
    else this.chaseYaw += angleDiff(this.chaseYaw, yawGoal) * k(L.yawRate * (1 - 0.35 * revW));
    this.yaw = this.chaseYaw;
    const sy = Math.sin(this.chaseYaw), cy = Math.cos(this.chaseYaw);
    // bigger vehicles (ambulance, fire engine, tour bus, city bus): 0 for a sedan, 1 for a city bus's length
    const extra = Math.max(0, (car.half ?? 2.2) - 2.4);
    const big = Math.min(1, extra / L.bigSpan);
    // distance: pulls back with speed and acceleration, eases in under hard braking; a bigger vehicle sits back further
    const nosKick = car.nos && car.speed > 4 ? 0.8 : 0;
    const distGoal = L.dist + L.bigBack * big + L.speedPull * sf + L.accelPull * accW - L.brakePull * brakeW + nosKick;
    this.chaseDist = instant ? distGoal : this.chaseDist + (distGoal - this.chaseDist) * k(3.2);
    // and sits a little higher so the low view clears its roof and shows its hood
    const tall = big;
    const open = L.height + L.bigRise * big + 0.22 * sf + L.reverseLift * revW - 0.18 * brakeW;
    // under the 'L' it sinks below the cross beams
    const drop = this._underL(car, sy, cy, open);
    this.chaseDrop = instant ? drop : this.chaseDrop + (drop - this.chaseDrop) * k(drop > this.chaseDrop ? L.lIn : L.lOut);
    const hGoal = open - this.chaseDrop;
    // the look-at point: a little ahead of the car down the road (behind it while reversing), past a longer nose
    const la = L.lookAhead + extra * big + L.lookSpeed * sf;
    this._chaseLook.set(
      car.pos.x + sy * la,
      car.pos.y + L.lookUp + 0.25 * sf + tall * 0.4 + 0.2 * revW,
      car.pos.z + cy * la,
    );
    if (instant) this.chaseAim.copy(this._chaseLook);
    else this.chaseAim.lerp(this._chaseLook, k(L.aimRate));
    this.target.copy(this.chaseAim);
    // lens: opens slightly with speed and acceleration, tightens under braking
    const fovGoal = L.fovMin + (L.fovMax - L.fovMin) * (0.65 * sf * sf + 0.35 * sf) + 1.4 * accW - 1.2 * brakeW
      + (car.nos && car.speed > 4 ? 2.0 : 0);
    this.chaseFov = instant ? fovGoal : this.chaseFov + (fovGoal - this.chaseFov) * k(L.fovRate);
    this.fov = this.chaseFov;
    const cam = this.camera;
    if (cam.fov !== this.fov) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
    // the ideal spot low behind the car's tail, then pulled forward short of any wall, ceiling or pillar
    const pivot = this._chasePivot.set(car.pos.x, car.pos.y + L.pivot + tall * 0.4, car.pos.z);
    const goal = this._chaseGoal.set(car.pos.x - sy * this.chaseDist, car.pos.y + hGoal, car.pos.z - cy * this.chaseDist);
    const pillars = !car.deck && (car.elev ?? 0) < 1.5;
    goal.lerpVectors(pivot, goal, this._chaseSweep(pivot, goal, pillars, car.pos.y));
    if (instant) this.chasePos.copy(goal);
    else {
      // quick when an obstacle pushes the camera in, relaxed when the way opens up again
      const closing = goal.distanceToSquared(pivot) < this.chasePos.distanceToSquared(pivot);
      this.chasePos.lerp(goal, k(closing ? L.slideRate : L.posRate));
      // hard guarantee: never a frame inside a wall, ceiling or pillar (the clearance sweep again)
      const hitT = this._chaseSweep(pivot, this.chasePos, pillars, car.pos.y);
      if (hitT < 1) this.chasePos.lerpVectors(pivot, this.chasePos, hitT);
      this.chasePos.y = Math.max(this.chasePos.y, car.pos.y + 0.75); // never under the road
    }
    this.dist = this.chaseDist;
    this.pos.copy(this.chasePos);
    cam.position.copy(this.chasePos);
    if (this.shake > 0.001) {
      const s = this.shake * 0.45;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      cam.position.z += (Math.random() - 0.5) * s;
      this.shake *= Math.exp(-7 * dt);
    }
    cam.lookAt(this.chaseAim);
  }

  update(dt, car, instant = false) {
    const k = (rate) => (instant ? 1 : 1 - Math.exp(-rate * dt));

    const cfg = this.cfg;
    const speed = (this.speed = Math.hypot(car.vel.x, car.vel.y));
    // Longitudinal acceleration (signed, along the car's nose), smoothed: the lens drops its NOS kick when the
    // driver brakes hard. The car's forward speed is already stepped this frame, so its frame-to-frame change
    // is the measure. (forward only: backing up is not braking hard)
    const raw = instant || !(dt > 0) || car.speed <= 0.1 ? 0 : (car.speed - this._prevSpeed) / dt;
    this._prevSpeed = car.speed;
    this.accel += (Math.max(-40, Math.min(40, raw)) - this.accel) * k(8);
    if (this.mode === 'chase') { this._updateChase(dt, car, instant, k); return; }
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
      // and, at speed, a little further ahead along the way it is really going: the car sits slightly lower in
      // the frame with more road in view (eased in by lookFull × top speed; never enough to lose the car)
      const ahead = cfg.lookAhead * smooth01(speed / Math.max(1e-3, cfg.lookFull * PHYS.maxSpeed));
      this._lead.x += vx * ahead;
      this._lead.z += vz * ahead;
    }
    const kt = k(FOLLOW.aim), fa = instant || dt <= 0 ? 0 : settle(FOLLOW.aim, dt) - 1 / FOLLOW.aim; // (lag exactly v/k)
    this.target.x += (car.pos.x + this._lead.x + car.vel.x * fa - this.target.x) * kt;
    this.target.y += (car.pos.y + this.lift - this.target.y) * kt;
    this.target.z += (car.pos.z + this._lead.z + car.vel.y * fa - this.target.z) * kt;
    // Race mode: a cruiser after you (main.js) pulls the framing back and tips the look-at point toward your
    // rear, partway out to the nearest one, so its lights and bumpers stay in the lower frame. The near / far
    // gap holds the framing between 30 and 35 m, so it cannot flicker on and off; it eases in and out at
    // pursuitRate either way, and is back to normal a second or so after the pursuit ends.
    const pur = this.pursuit;
    const pd = pur ? Math.hypot(pur.x - car.pos.x, pur.z - car.pos.z) : Infinity;
    if (pd < cfg.pursuitNear) this.pursuitOn = true;
    else if (pd > cfg.pursuitFar) this.pursuitOn = false;
    this.pursuitW += ((this.pursuitOn ? 1 : 0) - this.pursuitW) * k(cfg.pursuitRate);
    // the tremor swells inside pursuitClose m: sustained while it is there, never a one-off knock
    const tail = smooth01((cfg.pursuitClose - pd) / Math.max(1e-3, cfg.pursuitClose));
    this.tremor += (cfg.tremor * tail * this.pursuitW - this.tremor) * k(cfg.pursuitRate * 1.6);
    this.hMax = cfg.base * (1 + cfg.elasticMax + cfg.pursuitPull) * Math.sin(cfg.edgeMax * DEG); // (live tuning)
    const down = smooth01((-this.accel - cfg.brakeOn) / Math.max(1e-3, cfg.brakeFull - cfg.brakeOn)); // (deceleration is −accel)
    // NOS: a short, snappy stretch as the boost lights, then the camera settles back to the baseline distance
    // (not held for the whole burst, so the car never shrinks away down the road).
    const nos = !!car.nos && speed > 4;
    if (nos && !this._wasNos) this.nosT = cfg.nosStretchT;
    this._wasNos = nos;
    if (!instant && dt > 0) this.nosT = Math.max(0, this.nosT - dt);
    this.elastic += ((this.nosT > 0 ? cfg.elasticMax : 0) - this.elastic) * k(cfg.elasticRate);
    // Dynamic lens: the resting view keeps a wide-ish, undistorted angle on the city; speed opens it toward
    // fovMax (the square of the speed keeps a steady cruise steady), and a NOS burst adds nosFov on top —
    // dropped again if the driver brakes hard. Eased at fovRate, so it never snaps.
    const s = Math.min(1, speed / PHYS.maxSpeed);
    const fovGoal = cfg.fovMin + (cfg.fovMax - cfg.fovMin) * s * s + (car.nos && speed > 4 && down < 0.5 ? cfg.nosFov : 0);
    this.fov += (fovGoal - this.fov) * k(cfg.fovRate);
    // Follow distance: close at a standstill (closeAt of `base`), easing back to the baseline by closeFull m/s,
    // plus the short NOS stretch and the race-mode pursuit pull; the moods move it a little too (in on the open
    // road, out for the parked orbit). Under a building that spans the road, back along the view line until
    // we're above its roof. Never higher than VIEW_CEILING allows for.
    // (the closeness is for the chase view only: the parked orbit and the posed shot set their own distance)
    const near = cfg.closeAt * (1 - smooth01(speed / Math.max(1e-3, cfg.closeFull))) * (1 - this.orbit) * (1 - this.posed);
    let want = cfg.base * (1 - near + this.elastic + cfg.pursuitPull * this.pursuitW) + this.modeDist;
    if (!lift && this.pitch > 0.1) want = Math.min(want, this.hMax / Math.sin(this.pitch));
    this.dist += (Math.max(want, lift) - this.dist) * k(lift ? 4 : 1.8);
    this.liftPitch += ((lift ? LIFT_TILT : 0) - this.liftPitch) * k(lift ? 4 : 2.2);
    this._frame(car);
    // the look-at point shifts toward your rear, partway out to the cruiser: its lights and bumpers come into
    // the lower frame while the car stays in shot (and the body, set off that point, draws back with it)
    if (this.pursuitW > 1e-3 && pur) {
      const half = car.half ?? 2.2, fx = Math.sin(car.heading), fz = Math.cos(car.heading);
      this._pAim.set(car.pos.x - fx * (half + 5), car.pos.y + 1.1, car.pos.z - fz * (half + 5))
        .lerp(this._pC.set(pur.x, car.pos.y + 1.1, pur.z), 0.45);
      this.view.lerp(this._pAim, cfg.pursuitLook * this.pursuitW * (1 - this.posed));
    }
    this._springYaw(this.desiredYaw(car), dt, instant);

    this._chooseView(dt, car);
    const returning = this.goal.yaw === 0 && this.goal.pitch === 0 && this.goal.dist === 1;
    const ka = k(returning ? 1.6 : 3.2);
    this.avoid.yaw += (this.goal.yaw - this.avoid.yaw) * ka;
    this.avoid.pitch += (this.goal.pitch - this.avoid.pitch) * ka;
    this.avoid.dist += (this.goal.dist - this.avoid.dist) * ka;
    this.arm += (this._armGoal - this.arm) * ka;

    // near the model's edge: turn the view in toward the city (the edge falls behind the camera), then rise —
    // up to edgeMax only — where the frame would still show past it
    const ey = this._edgeYaw();
    this.edgeYaw += angleDiff(this.edgeYaw, ey) * k(ey !== 0 ? 2.4 : 1.6);
    this.yaw = this.baseYaw + this.swingEff + this.avoid.yaw + this.edgeYaw;
    const ep = this._edgePitch(); // near the model's edge: rise and look down, so the frame stays on the model
    this.edgePitch += (ep - this.edgePitch) * k(ep > this.edgePitch ? 3 : 1.4);
    this.pitch = Math.min(Math.max(this.cfg.maxPitch, this.cfg.edgeMax) * DEG, this.cfg.pitch * DEG + this.modePitchEff + this.avoid.pitch + this.liftPitch + this.edgePitch);
    const cam = this.camera;
    if (cam.fov !== this.fov) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
    // the camera body: damped toward the ideal spot in world space, so it lags through turns (swinging wide
    // of them) and trails a little at speed. Part of the car's velocity is fed forward so the trail at top
    // speed is exactly cfg.trail metres, at any frame rate.
    this._camPos(this.yaw, this.pitch, this._ideal, this.avoid.dist);
    this._keepClear(this._ideal); // (keep the spot the body aims for clear of walls, before damping to it)
    const kp = k(FOLLOW.pos);
    if (instant) this.pos.copy(this._ideal);
    else if (dt > 0) {
      const ff = settle(FOLLOW.pos, dt) - this.cfg.trail / PHYS.maxSpeed;
      this.pos.x += (this._ideal.x + car.vel.x * ff - this.pos.x) * kp;
      this.pos.y += (this._ideal.y - this.pos.y) * kp;
      this.pos.z += (this._ideal.z + car.vel.y * ff - this.pos.z) * kp;
    }
    this._keepClear(); // never inside a building, whatever the swing, the trail or the stretch does (safety check)
    this._lag.subVectors(this.pos, this._ideal);
    cam.position.copy(this.pos);
    if (this.shake > 0.001) {
      const s = this.shake * 0.6;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      cam.position.z += (Math.random() - 0.5) * s;
      this.shake *= Math.exp(-7 * dt);
    }
    // the pursuit tremor: a fast, sustained shiver on the body while a cruiser is on your bumper (world space:
    // it reads on the car and the street alike; the phase is fixed to real time, so 60 Hz and 144 Hz match)
    this._tremorPhase = (this._tremorPhase + dt * Math.PI * 2 * TREMOR_HZ) % (Math.PI * 2);
    if (this.tremor > 1e-4) {
      const a = this.tremor, ph = this._tremorPhase;
      cam.position.x += Math.sin(ph) * a;
      cam.position.y += Math.sin(ph * 1.61 + 1.3) * a * 0.8;
      cam.position.z += Math.cos(ph * 0.83 + 0.6) * a;
    }
    // speed micro-shake: above 70 mph the chassis buzzes, a fine fast vibration that grows toward top speed, so
    // speed is felt in the body instead of bought with a wider lens
    this.vib = cfg.speedShake * smooth01((speed - cfg.speedShakeOn) / Math.max(1e-3, PHYS.maxSpeed - cfg.speedShakeOn));
    if (this.vib > 1e-5) {
      const ph = this._tremorPhase, a = this.vib;
      cam.position.x += Math.sin(ph * 1.21 + 0.9) * a;
      cam.position.y += Math.sin(ph * 1.63 + 2.4) * a * 0.7;
      cam.position.z += Math.cos(ph * 1.37 + 0.3) * a * 0.8;
    }
    cam.lookAt(this.view);
  }
}
