// tow-rope.js — the elastic leash on the field: a two-way rubber band that keeps the pack competitive ahead
// and in frame behind, however the player gets there (a shortcut, a plaza, the wrong way down a one-way).
//
// Everything here is a target-speed multiplier and a pause on it: nothing in this file moves a car, steers it,
// or touches its grip. The drivers (ai-pilot.js) and the cars (traffic.js, race-police.js) still brake for their
// corners, lose their line to a roadblock and slide off a PIT — the leash only says how quick they may go.
//
//   Forward leash (a car AHEAD of the player, by road-distance progress to the same gate): nothing inside
//   `ahead.start` m; from there its target speed eases down to `ahead.pace` of the player's own speed by
//   `ahead.full` m, and it gets no boost on top. The front-runner (the one nearest the gate) runs on the looser
//   `leader` figures, so there is always a leader in shot to hunt down and one crash is never an uncatchable gap.
//
//   Rear tow-rope (a car BEHIND): nothing inside `near` m; from `near` to `max` its target speed blends up to
//   `pace` of the player's own (headlights, sirens and PIT setups stay in the lower frame); past `max` it climbs
//   to `farPace` over the next `span` m, reeling it back to the boundary. Rivals and police have their own bands.
//
//   Breakaway grace: a NOS shot, a clean corner exit, or a rival / cruiser hitting traffic or a roadblock pauses
//   the catch-up boost for `grace` s, so good driving (and the other driver's bad luck) earns real room.
//
//   One-way bypass: a car `bypass.far` m back and out of shot may ignore the one-way signs until it is back
//   inside `bypass.close` m or in shot again, so a shortcut down a one-way street never leaves it circling a
//   multi-block detour.
//
// The numbers are read live every frame: in dev, change window.__chicago.tow in the console.
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a || 1)); return t * t * (3 - 2 * t); };

export const TOW = {
  // rivals: the rear tow-rope (8 m to 28 m pressed, then a hard pull to reel it back to 28 m)
  rival: { near: 8, max: 28, pace: 1.05, farPace: 1.3, span: 22 },
  // police: a shorter leash (6 m to 18 m), a harder pull — a pursuer is never a speck in the mirror
  police: { near: 6, max: 18, pace: 1.05, farPace: 1.34, span: 20 },
  // the forward leash on a rival ahead of the player (25–32 m in, down to 0.92× your speed)
  ahead: { start: 25, full: 32, pace: 0.92 },
  // … and the front-runner's looser one (40–46 m, 0.95×): a clear leader, always in sight
  leader: { start: 40, full: 46, pace: 0.95 },
  // off-camera one-way bypass: on beyond `far`, off again inside `close`
  bypass: { far: 45, close: 35 },
  grace: 4.2, // s a breakaway pause lasts (3.5–5 s: enough to open a gap, short enough to matter)
  jolt: 5, // m/s of speed lost in one tick that means it just hit traffic, a wall or a roadblock
  ease: 1.6, // 1/s: how fast a multiplier is eased in (the pace never jumps)
};

/** The rear tow-rope's target-speed multiplier for a car `behind` m back. 1 inside `near`, `pace` at `max`, `farPace` beyond. */
export const rearMul = (behind, spec) => {
  if (!(behind > spec.near)) return 1;
  if (behind <= spec.max) return 1 + (spec.pace - 1) * smoothstep(spec.near, spec.max, behind);
  return spec.pace + (spec.farPace - spec.pace) * smoothstep(spec.max, spec.max + spec.span, behind);
};

/** The forward leash's target-speed multiplier for a car `ahead` m up the road. 1 inside `start`, `pace` by `full`. */
export const leadMul = (ahead, spec) => {
  if (!(ahead > spec.start)) return 1;
  return 1 + (spec.pace - 1) * smoothstep(spec.start, spec.full, ahead);
};

/**
 * The leashes on one race: the eased multipliers, the breakaway grace timers and the one-way bypass flags, by
 * car. The race owns one of these and hands it to its police, so a NOS shot pauses the cruisers' catch-up too.
 */
export class TowRope {
  constructor(cfg = TOW) {
    this.cfg = cfg; // (live: the console can retune the bands mid-race)
    this.breakawayT = 0; // s of the player's own breakaway still running
    this.state = new Map(); // car → { rear, lead, grace, bypass, speed }
  }

  /** A car's leashing state. */
  of(car) {
    let s = this.state.get(car);
    if (!s) this.state.set(car, (s = { rear: 1, lead: 1, grace: 0, bypass: false, speed: 0 }));
    return s;
  }

  /** Good driving: every trailing car's catch-up boost pauses for `t` s (default `grace`). */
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
  rear(car, behind, spec = this.cfg.rival, dt = 0.25) {
    const s = this.of(car);
    const want = this.paused(car) ? Math.min(1, rearMul(behind, spec)) : rearMul(behind, spec);
    s.rear += (want - s.rear) * Math.min(1, this.cfg.ease * dt);
    return s.rear;
  }

  /** The forward leash's target-speed multiplier for `car`, eased in over `dt` s. */
  lead(car, ahead, spec = this.cfg.ahead, dt = 0.25) {
    const s = this.of(car);
    s.lead += (leadMul(ahead, spec) - s.lead) * Math.min(1, this.cfg.ease * dt);
    return s.lead;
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
