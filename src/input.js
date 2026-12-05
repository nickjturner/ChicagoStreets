// input.js — keyboard state (WASD / arrows / space) plus one-shot key callbacks.
const BLOCK = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

export class Input {
  constructor(target = window) {
    this.keys = new Set();
    this.handlers = new Map();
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
  get throttle() {
    return this.has('KeyW', 'ArrowUp');
  }
  get brake() {
    return this.has('KeyS', 'ArrowDown');
  }
  get left() {
    return this.has('KeyA', 'ArrowLeft');
  }
  get right() {
    return this.has('KeyD', 'ArrowRight');
  }
  get handbrake() {
    return this.has('Space');
  }
}
