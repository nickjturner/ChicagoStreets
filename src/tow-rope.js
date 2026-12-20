// tow-rope.js — the one-way catch-up assist for a street race's PURSUING POLICE ONLY.
//
// Nothing here ever touches the player car: no pull, no drag, no mass or speed change. It only tells
// a pursuing squad car how much speed and forward/grip assist it may use to close the gap.
//
//   Catch-up bonus: nothing inside `catchUp.settle` m (alongside or right on the bumper); the bonus
//   eases in up to `catchUp.minBonus` m/s by `catchUp.near` m (12 m), then up to `catchUp.maxBonus`
//   m/s by `catchUp.full` m (240 m), so a cruiser 12–240 m back runs at the player's speed + 12–16 m/s
//   and reels the player back in across long straightaways.
//   Race-police.js adds the bonus to the player's current speed and ai-pilot.js applies the smooth
//   forward acceleration and lateral grip toward the player intercept point.
//
//   Breakaway grace: a NOS shot or clean drift exit pauses the catch-up bonus for `grace` s, so good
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
  // police only: one-way catch-up assist, strongest well back and eased off inside 12 m
  catchUp: {
    settle: 4, // m: alongside / right on the bumper: no bonus
    near: 12, // m: close striking range: bonus eases down here
    full: 240, // m: well back: bonus reaches its maximum
    minBonus: 12, // m/s (≈27 mph) at the near edge of pursuit range
    maxBonus: 16, // m/s (≈36 mph) well back, across long straightaways
    accel: 10, // m/s² forward acceleration assist toward the player intercept
    grip: 2.5, // 1/s lateral-grip damping toward the player intercept
  },
  // off-camera one-way bypass: on beyond `far`, off again inside `close`
  bypass: { far: 45, close: 35 },
  grace: 2.0, // s a player breakaway (NOS / drift exit) pauses catch-up: breathing room, not an escape
  joltGrace: 2.5, // s a pursuing cruiser's own crash pauses its catch-up
  jolt: 5, // m/s of speed lost in one tick that means it just hit traffic, a wall or a roadblock
  ease: 1.6, // 1/s: how fast the bonus is eased in (the pace never jumps)
};

/** The one-way catch-up bonus (m/s) for a cruiser `behind` m back: 0 close in, up to minBonus then maxBonus. */
export const catchUpBonus = (behind, spec = TOW.catchUp) => {
  if (!(behind > spec.settle)) return 0;
  if (behind <= spec.near) return spec.minBonus * smoothstep(spec.settle, spec.near, behind);
  return spec.minBonus + (spec.maxBonus - spec.minBonus) * smoothstep(spec.near, spec.full, behind);
};

/**
 * The police catch-up state: the eased speed bonus, the breakaway grace timer and the one-way bypass
 * flag, by car. The street race owns one of these and hands it to its police.
 */
export class TowRope {
  constructor(cfg = TOW) {
    this.cfg = cfg; // (live: the console can retune the bands mid-race)
    this.breakawayT = 0; // s of the player's own breakaway still running
    this.state = new Map(); // car → { bonus, grace, bypass, speed }
  }

  /** A car's catch-up state. */
  of(car) {
    let s = this.state.get(car);
    if (!s) this.state.set(car, (s = { bonus: 0, grace: 0, bypass: false, speed: 0 }));
    return s;
  }

  /** Good driving: the trailing pursuer's catch-up bonus pauses for `t` s (default `grace`). */
  breakaway(t = null) {
    this.breakawayT = Math.max(this.breakawayT, t ?? this.cfg.grace);
  }

  /** This car hit something: its own catch-up pauses for `joltGrace` s. */
  jolt(car) {
    this.of(car).grace = this.cfg.joltGrace;
  }

  /** True while no catch-up bonus may apply to this car (the player's breakaway, or its own crash). */
  paused(car) {
    return this.breakawayT > 0 || this.of(car).grace > 0;
  }

  /** The one-way catch-up speed bonus (m/s) for `car` `behind` m back, eased over `dt` s. */
  catchUp(car, behind, dt = 0.25, spec = this.cfg.catchUp) {
    const s = this.of(car);
    if (this.paused(car)) {
      s.bonus = Math.max(0, s.bonus - 24 * dt);
    } else {
      const want = catchUpBonus(behind, spec);
      s.bonus += (want - s.bonus) * Math.min(1, this.cfg.ease * dt);
    }
    return s.bonus;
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
   * the breakaway grace. Never writes to the player or the car — the collision itself is traffic.js's business.
   */
  watch(car, speed, dt) {
    const s = this.of(car);
    if (Number.isFinite(speed) && speed < s.speed - this.cfg.jolt && s.speed > 10) s.grace = this.cfg.joltGrace;
    if (Number.isFinite(speed)) s.speed = speed;
  }

  /** Forget a recycled / removed car: drop its catch-up state. */
  drop(car) {
    this.state.delete(car);
  }

  /** Run the timers down (once a frame). */
  tick(dt) {
    this.breakawayT = Math.max(0, this.breakawayT - dt);
    for (const s of this.state.values()) s.grace = Math.max(0, s.grace - dt);
  }

  /** A fresh race: every timer and bonus back to stock. */
  reset() {
    this.breakawayT = 0;
    this.state.clear();
  }
}
