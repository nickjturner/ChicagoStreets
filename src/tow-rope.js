// tow-rope.js — the elastic catch-up leash for a street race's PURSUING POLICE ONLY.
//
// Rival street racers never use this file: they drive the pre-approved baked racing spline at full
// autonomous pace (1.0–1.08× by rank). Only the lead pursuing squad car in race-police.js is tied to
// the player by this leash, so the chase stays in the lower frame and a stopped or nearby player is
// never lost. Everything here is a target-speed multiplier and a pause on it: nothing in this file
// moves a car, steers it, or touches its grip. The squad car still brakes for corners and slides off a
// hit — the leash only says how quick it may go.
//
//   Rear tow-rope: nothing inside `police.near` m; from there the pursuer's target speed blends up to
//   `police.pace` of the player's own speed (or `towFloor` while the player is stopped) by `police.max` m,
//   and past that it is pulled at up to `police.farPace` over the next `police.span` m, reeling it back
//   to the boundary. The lead pursuer's speed is capped by race-police.js's own hard ceiling.
//
//   Breakaway grace: a NOS shot or clean drift exit pauses the catch-up boost for `grace` s, so good
//   driving earns real room from the police.
//
//   One-way bypass: a pursuer `bypass.far` m back and out of shot may ignore the one-way signs until it
//   is back inside `bypass.close` m or in shot again, so a one-way shortcut never leaves it circling a
//   multi-block detour.
//
// The numbers are read live every frame: in dev, change window.__chicago.tow in the console.
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a || 1)); return t * t * (3 - 2 * t); };

export const TOW = {
  // police only: a short leash (6 m to 18 m), a harder pull — a pursuer is never a speck in the mirror
  police: { near: 6, max: 18, pace: 1.05, farPace: 1.34, span: 20 },
  // off-camera one-way bypass: on beyond `far`, off again inside `close`
  bypass: { far: 45, close: 35 },
  grace: 4.2, // s a breakaway pause lasts (enough to open a gap, short enough to matter)
  jolt: 5, // m/s of speed lost in one tick that means it just hit traffic, a wall or a roadblock
  ease: 1.6, // 1/s: how fast a multiplier is eased in (the pace never jumps)
};

/** The rear tow-rope's target-speed multiplier for a car `behind` m back. 1 inside `near`, `pace` at `max`, `farPace` beyond. */
export const rearMul = (behind, spec = TOW.police) => {
  if (!(behind > spec.near)) return 1;
  if (behind <= spec.max) return 1 + (spec.pace - 1) * smoothstep(spec.near, spec.max, behind);
  return spec.pace + (spec.farPace - spec.pace) * smoothstep(spec.max, spec.max + spec.span, behind);
};

/**
 * The police tow-rope state: the eased multiplier, the breakaway grace timer and the one-way bypass
 * flag, by car. The street race owns one of these and hands it to its police.
 */
export class TowRope {
  constructor(cfg = TOW) {
    this.cfg = cfg; // (live: the console can retune the bands mid-race)
    this.breakawayT = 0; // s of the player's own breakaway still running
    this.state = new Map(); // car → { rear, grace, bypass, speed }
  }

  /** A car's leashing state. */
  of(car) {
    let s = this.state.get(car);
    if (!s) this.state.set(car, (s = { rear: 1, grace: 0, bypass: false, speed: 0 }));
    return s;
  }

  /** Good driving: the trailing pursuer's catch-up boost pauses for `t` s (default `grace`). */
  breakaway(t = null) {
    this.breakawayT = Math.max(this.breakawayT, t ?? this.cfg.grace);
  }

  /** This car hit something: its own catch-up pauses for `grace` s. */
  jolt(car) {
    this.of(car).grace = this.cfg.grace;
  }

  /** True while no catch-up boost may apply to this car (the player's breakaway, or its own crash). */
  paused(car) {
    return this.breakawayT > 0 || this.of(car).grace > 0;
  }

  /** The rear tow-rope's target-speed multiplier for `car`, eased in over `dt` s (paused inside a grace window). */
  rear(car, behind, spec = this.cfg.police, dt = 0.25) {
    const s = this.of(car);
    const want = this.paused(car) ? Math.min(1, rearMul(behind, spec)) : rearMul(behind, spec);
    s.rear += (want - s.rear) * Math.min(1, this.cfg.ease * dt);
    return s.rear;
  }

  /**
   * The one-way bypass for `car`: on once it is `bypass.far` m back and out of shot, off again inside
   * `bypass.close` m or as soon as it is in shot (hysteresis, so the pathfinder never flip-flops).
   */
  bypassOn(car, behind, seen) {
    const s = this.of(car), B = this.cfg.bypass;
    if (!seen && behind > B.far) s.bypass = true;
    else if (seen || behind < B.close) s.bypass = false;
    return s.bypass;
  }

  /**
   * Watch a car's speed: a sudden loss in one tick means it hit traffic, a wall or a roadblock, which earns it
   * the breakaway grace. Never writes to the car — the collision itself is traffic.js's business.
   */
  watch(car, speed, dt) {
    const s = this.of(car);
    if (Number.isFinite(speed) && speed < s.speed - this.cfg.jolt && s.speed > 10) s.grace = this.cfg.grace;
    if (Number.isFinite(speed)) s.speed = speed;
  }

  /** Run the timers down (once a frame). */
  tick(dt) {
    this.breakawayT = Math.max(0, this.breakawayT - dt);
    for (const s of this.state.values()) s.grace = Math.max(0, s.grace - dt);
  }

  /** A fresh race: every timer and multiplier back to stock. */
  reset() {
    this.breakawayT = 0;
    this.state.clear();
  }
}
