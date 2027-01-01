// input.js — keyboard state (WASD / arrows / space) plus one-shot key callbacks, merged with the
// analog touch axes from touch-controls.js. `paused` (phone held in portrait) and `menu` (the Car
// Selection Screen is up) zero all driving input; `intercept` lets an open menu take every key.
const BLOCK = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab']); // (Tab = the big map, not focus hopping)

export class Input {
  constructor(target = window) {
    this.keys = new Set();
    this.handlers = new Map();
    this.upHandlers = new Map();
    // analog, written by TouchControls. `turretAim` is the aim stick's angle relative to the truck and
    // `turretFire` is true while the thumb is displaced past its deadzone (Fire Dispatch turret mode)
    this.touch = { steer: 0, throttle: 0, brake: 0, handbrake: false, turretAim: 0, turretFire: false };
    // analog, written by GamepadControls (game controller): steer +1 = left, pedals 0 … 1
    // (`aim`: the right stick, Fire Dispatch's hose)
    this.pad = { steer: 0, aim: 0, throttle: 0, brake: 0, handbrake: false, nos: false, connected: false };
    this.touchDevice = false; // set by TouchControls on a phone / tablet
    this.assist = null; // { steer, throttle } from kids-control.js: the auto driver, used under the player's own controls
    this.vehicleSpeed = 0; // the player's forward speed (car.js writes it): touch braking turns into the handbrake at speed
    this.turretMode = false; // (fire.js): the right touch zone is a turret aim stick, not the steering
    this.paused = false;
    this.menu = false;
    this.throttleLock = false; // a race countdown: steer and brake, but no go until GO!
    this.cutscene = false; // a short scripted moment (loading a patient): no driving at all
    this.intercept = null;
    target.addEventListener('keydown', (e) => {
      if (this.intercept?.(e)) return;
      // (menus let their own controls use Tab / arrows / Space; driving is blocked by `menu`)
      if (BLOCK.has(e.code) && !this.menu) e.preventDefault();
      if (!e.repeat) this.handlers.get(e.code)?.();
      this.keys.add(e.code);
    });
    target.addEventListener('keyup', (e) => { this.keys.delete(e.code); this.upHandlers.get(e.code)?.(); });
    window.addEventListener('blur', () => this.keys.clear());
  }
  on(code, fn, up = null) {
    this.handlers.set(code, fn);
    if (up) this.upHandlers.set(code, up);
  }
  has(...codes) {
    return codes.some((c) => this.keys.has(c));
  }
  get blocked() {
    return this.paused || this.menu || this.cutscene;
  }
  /** −1 … 1, +1 = full left (keyboard and touch combined). The player's steering overrides the assist. */
  get steerAxis() {
    if (this.blocked) return 0;
    const kb = (this.has('KeyA', 'ArrowLeft') ? 1 : 0) - (this.has('KeyD', 'ArrowRight') ? 1 : 0);
    const player = Math.max(-1, Math.min(1, kb + this.touch.steer + this.pad.steer));
    if (Math.abs(player) > 0.04) return player;
    return this.assist?.steer ?? 0;
  }
  /** −1 … 1, +1 = left: the fire hose on a game controller, whichever stick is pushed further. */
  get padAim() {
    if (this.blocked) return 0;
    const { steer, aim } = this.pad;
    return Math.abs(aim) > Math.abs(steer) ? aim : steer;
  }
  /** Race NOS: N, the touch NOS button, or the controller's R1. */
  get nos() {
    return !this.blocked && (this.has('KeyN') || !!this.touch.nos || !!this.pad.nos);
  }

  /** 0 … 1. The player's throttle or brake overrides the assist's throttle. */
  get throttleAxis() {
    if (this.blocked || this.throttleLock) return 0;
    const player = Math.max(this.has('KeyW', 'ArrowUp') ? 1 : 0, this.touch.throttle, this.pad.throttle);
    if (player > 0.04) return player;
    if (Math.max(this.has('KeyS', 'ArrowDown') ? 1 : 0, this.touch.brake, this.pad.brake) > 0.04) return 0;
    return this.assist?.throttle ?? 0;
  }
  /** 0 … 1: the throttle held while it's locked (a race countdown) — the engine revs against the start line. */
  get revAxis() {
    return this.throttleLock && !this.blocked ? Math.max(this.has('KeyW', 'ArrowUp') ? 1 : 0, this.touch.throttle, this.pad.throttle) : 0;
  }
  /** 0 … 1. The player's brake or throttle overrides the assist's brake. */
  get brakeAxis() {
    if (this.blocked) return 0;
    const player = Math.max(this.has('KeyS', 'ArrowDown') ? 1 : 0, this.touch.brake, this.pad.brake);
    if (player > 0.04) return player;
    if (Math.max(this.has('KeyW', 'ArrowUp') ? 1 : 0, this.touch.throttle, this.pad.throttle) > 0.04) return 0;
    return this.assist?.brake ?? 0;
  }
  get throttle() {
    return this.throttleAxis > 0.04;
  }
  get brake() {
    return this.brakeAxis > 0.04;
  }
  get left() {
    return this.steerAxis > 0.04;
  }
  get right() {
    return this.steerAxis < -0.04;
  }
  get handbrake() {
    return !this.blocked && (this.has('Space') || !!this.touch.handbrake || !!this.pad.handbrake);
  }
}
