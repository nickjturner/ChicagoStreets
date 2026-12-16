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
  // physical tow hook: the lead pursuer tethers the player when pinning or slowing them, then the rope's
  // spring/damper pulls the player toward the cruiser while extra drag resists driving away
  hook: {
    range: 10, // m: closest approach that can throw the hook
    restPad: 0.6, // m: rest length is this much shorter than the gap at attach (a little tension at once)
    minRest: 2.0, maxRest: 6.5, // m: clamp on the rope's rest length
    spring: 9, // m/s² of pull per metre of stretch
    damp: 2.4, // 1/s damping on the rope's separation rate
    maxPull: 16, // m/s² cap on the tow force
    drag: 0.35, // 1/s extra drag on a taut rope
    breakDist: 30, // m: rope lets go only after stretching this far...
    breakTime: 0.8, // s ... for this long (hysteresis: never detaches on a jolt)
    breakSpeed: 30, // m/s separation speed...
    snapTime: 0.6, // s ... sustained before the rope snaps
  },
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
    this.hook = null; // physical tow tether: { car, rest, t, looseT, snapT, dist, tension }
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

  /** True when the physical tow tether is attached (optionally to a specific car). */
  attachedTo(car = null) {
    return !!this.hook && (!car || this.hook.car === car);
  }

  /** Hook point on the cruiser's nose and the player's tail, plus the distance between them. */
  hookGap(car, player) {
    const cyaw = car.knock?.yaw ?? car.yaw ?? Math.atan2(car.pos.dx ?? 0, car.pos.dz ?? 1);
    const cfx = Math.sin(cyaw), cfz = Math.cos(cyaw);
    const pfx = Math.sin(player.heading ?? 0), pfz = Math.cos(player.heading ?? 0);
    const ch = (car.half ?? 2.2) * 0.75, ph = (player.half ?? 2.2) * 0.75;
    const ax = car.pos.x + cfx * ch, az = car.pos.z + cfz * ch;
    const px = player.pos.x - pfx * ph, pz = player.pos.z - pfz * ph;
    return { ax, az, px, pz, dist: Math.hypot(ax - px, az - pz) || 1e-4 };
  }

  /** Throw the tow hook from `car` to the player. False if it was already on that car. */
  attach(car, player, spec = this.cfg.hook) {
    if (!car || !player) return false;
    if (this.hook?.car === car) return false;
    const d = this.hookGap(car, player).dist;
    const rest = Math.max(spec.minRest, Math.min(spec.maxRest, d - spec.restPad));
    this.hook = { car, rest, t: 0, looseT: 0, snapT: 0, dist: d, tension: 0 };
    return true;
  }

  /** Let the tether go (only if it belongs to `car`, when one is given). */
  detach(car = null) {
    if (!this.hook || (car && this.hook.car !== car)) return false;
    this.hook = null;
    return true;
  }

  /** Forget a recycled / removed car: drop its tether and its leash state. */
  drop(car) {
    if (this.hook?.car === car) this.hook = null;
    this.state.delete(car);
  }

  /**
   * One frame of the physical tow rope: spring pull toward the cruiser's hook point, damper on the
   * separation rate, extra drag while taut, and hysteresis so it only lets go when genuinely stretched
   * out or snapped by a sustained breakaway.
   */
  updateHook(car, player, dt, spec = this.cfg.hook) {
    const h = this.hook;
    if (!h || h.car !== car) return null;
    h.t += dt;
    const { ax, az, px, pz, dist } = this.hookGap(car, player);
    h.dist = dist;
    const ux = (ax - px) / dist, uz = (az - pz) / dist; // player tail → cruiser nose
    const cvx = car.knock ? car.knock.vx : (car.pos.dx ?? 0) * (car.speed ?? 0);
    const cvz = car.knock ? car.knock.vz : (car.pos.dz ?? 0) * (car.speed ?? 0);
    const pvx = player.vel?.x ?? 0, pvz = player.vel?.y ?? 0;
    const sep = (cvx - pvx) * ux + (cvz - pvz) * uz; // + = rope stretching
    if (dist > spec.breakDist) h.looseT += dt; else h.looseT = 0;
    if (sep > spec.breakSpeed) h.snapT += dt; else h.snapT = 0;
    if (h.looseT > spec.breakTime || h.snapT > spec.snapTime) {
      this.hook = null;
      return { attached: false, detached: true, dist, rest: h.rest, tension: 0, stretch: 0 };
    }
    const stretch = Math.max(0, dist - h.rest);
    let tension = 0;
    if (stretch > 0) {
      tension = Math.min(spec.maxPull, spec.spring * stretch + spec.damp * Math.max(0, sep));
      if (tension > 0 && player.vel) {
        player.vel.x += ux * tension * dt;
        player.vel.y += uz * tension * dt;
        // extra drag on the taut rope (stronger as it stretches)
        const f = Math.max(0, 1 - spec.drag * Math.min(1, stretch / 1.5 + 0.25) * dt);
        player.vel.x *= f;
        player.vel.y *= f;
      }
    }
    h.tension = tension;
    return { attached: true, detached: false, dist, rest: h.rest, tension, stretch };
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
    this.hook = null;
  }
}
