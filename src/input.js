// input.js — keyboard state (WASD / arrows / space) plus one-shot key callbacks, merged with the
// analog touch axes from touch-controls.js. `paused` (phone held in portrait) zeroes all driving input.
const BLOCK = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

export class Input {
  constructor(target = window) {
    this.keys = new Set();
    this.handlers = new Map();
    this.touch = { steer: 0, throttle: 0, brake: 0 }; // analog, written by TouchControls
    this.paused = false;
    target.addEventListener('keydown', (e) => {
      if (BLOCK.has(e.code)) e.preventDefault();
      if (!e.repeat) this.handlers.get(e.code)?.();
      this.keys.add(e.code);
    });
    target.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }
  on(code, fn) {
    this.handlers.set(code, fn);
  }
  has(...codes) {
    return codes.some((c) => this.keys.has(c));
  }
  /** −1 … 1, +1 = full left (keyboard and touch combined). */
  get steerAxis() {
    if (this.paused) return 0;
    const kb = (this.has('KeyA', 'ArrowLeft') ? 1 : 0) - (this.has('KeyD', 'ArrowRight') ? 1 : 0);
    return Math.max(-1, Math.min(1, kb + this.touch.steer));
  }
  /** 0 … 1 */
  get throttleAxis() {
    return this.paused ? 0 : Math.max(this.has('KeyW', 'ArrowUp') ? 1 : 0, this.touch.throttle);
  }
  /** 0 … 1 */
  get brakeAxis() {
    return this.paused ? 0 : Math.max(this.has('KeyS', 'ArrowDown') ? 1 : 0, this.touch.brake);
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
    return !this.paused && this.has('Space');
  }
}
