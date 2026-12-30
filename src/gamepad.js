// gamepad.js — game controller support (browser and iOS home-screen PWA). Polls the Gamepad API
// every animation frame, because Safari — and iOS standalone apps especially — may not fire
// `gamepadconnected` reliably until the first button press; polling picks a controller up as soon as
// the browser reports one. Values feed Input.pad, which merges with the keyboard and touch controls.
//
// This controller reports its face buttons in Nintendo label order: A = 0, B = 1, X = 2, Y = 3.
//   left stick X                      steer (+1 = left, the car's convention)
//   A (0) / R2 (7)                    accelerate
//   B (1) / L2 (6)                    brake / reverse
//   Y (3)                             handbrake
//   R1 (5)                            NOS (race; held like the N key, so each boost is a fresh press)
//   X (2)                             change camera
//   L1 (4)                            next radio station
//   R3 (11, press the right stick)    kids control on / off (hard to hit by accident mid-drive)
//   Select / Back (8)                 open / close the big map
//   Start (9)                         open / close the pause menu
// While the pause menu is open: D-pad / left stick up-down moves the focus, left-right changes a
// slider or select, A presses the focused button, B goes back a page (from the list: closes the menu).
// The pause menu's Controls page lists these buttons while a controller is connected (`connected`).
// More buttons can be added with `onButton(index, fn)`.
const STICK_DEAD = 0.18; // left stick deadzone
const STICK_EXPO = 1.8; // >1 = gentler near the centre, so small pushes make small turns
const TRIGGER_DEAD = 0.05; // analog trigger threshold
const MENU_STICK_DEAD = 0.5; // stick push that counts as a menu direction
const MENU_DELAY = 0.4; // s held before a direction repeats
const MENU_REPEAT = 0.12; // s between repeats

// standard (positional) mapping button indices
export const PAD_BUTTON = { A: 0, B: 1, X: 2, Y: 3, L1: 4, R1: 5, L2: 6, R2: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
// Nintendo face labels: the controller reports them in label order (A = 0, B = 1, X = 2, Y = 3)
export const NINTENDO_BUTTON = { A: PAD_BUTTON.A, B: PAD_BUTTON.B, X: PAD_BUTTON.X, Y: PAD_BUTTON.Y };

const btnValue = (buttons, i) => {
  const b = buttons?.[i];
  if (!b) return 0;
  return Math.max(b.value ?? 0, b.pressed ? 1 : 0);
};

export class GamepadControls {
  /**
   * @param {import('./input.js').Input} input
   * @param {{ onCamera?: () => void, onPause?: () => void, onRadio?: () => void, onMap?: () => void, onKids?: () => void,
   *   isMenuOpen?: () => boolean, onMenuNav?: (dx: number, dy: number) => void,
   *   onMenuConfirm?: () => void, onMenuBack?: () => void, onPadsChange?: (count: number) => void }} [actions]
   *   (onPadsChange: the number of connected controllers changed)
   */
  constructor(input, { onCamera, onPause, onRadio, onMap, onKids, isMenuOpen, onMenuNav, onMenuConfirm, onMenuBack, onPadsChange } = {}) {
    this.input = input;
    this.actions = new Map(); // button index → one-shot action (on press edge)
    if (onCamera) this.actions.set(NINTENDO_BUTTON.X, onCamera);
    if (onPause) this.actions.set(PAD_BUTTON.START, onPause);
    if (onRadio) this.actions.set(PAD_BUTTON.L1, onRadio);
    if (onMap) this.actions.set(PAD_BUTTON.BACK, onMap);
    if (onKids) this.actions.set(PAD_BUTTON.R3, onKids);
    this.isMenuOpen = isMenuOpen;
    this.onMenuNav = onMenuNav;
    this.onMenuConfirm = onMenuConfirm;
    this.onMenuBack = onMenuBack;
    this.onPadsChange = onPadsChange;
    this.count = 0; // controllers connected (as the browser reports them: Safari may wait for a first button press)
    this.menu = { x: 0, y: 0, t: 0, confirm: false, back: false }; // menu navigation state
    this.pressed = new Map(); // gamepad index → Uint8Array of the buttons held last frame
    this._tick = this._tick.bind(this);
    this._raf = requestAnimationFrame(this._tick);
  }

  /** A controller is connected. */
  get connected() {
    return this.count > 0;
  }

  /** Add another button action later (standard mapping index, fires once per press). */
  onButton(index, fn) {
    this.actions.set(index, fn);
    return this;
  }

  destroy() {
    cancelAnimationFrame(this._raf);
    this.actions.clear();
    this.pressed.clear();
  }

  _tick() {
    this._raf = requestAnimationFrame(this._tick);
    const pads = navigator.getGamepads?.() ?? [];
    const out = this.input.pad;
    const menuOpen = !!this.isMenuOpen?.();
    let steer = 0, throttle = 0, brake = 0, handbrake = false, nos = false;
    let menuX = 0, menuY = 0, menuConfirm = false, menuBack = false;
    const seen = new Set();
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      seen.add(gp.index);
      const b = gp.buttons ?? [];
      // left stick: +1 = left (the car's convention), with a deadzone and an expo curve
      const ax = gp.axes?.[0] ?? 0;
      if (Math.abs(ax) > STICK_DEAD) {
        const n = (Math.abs(ax) - STICK_DEAD) / (1 - STICK_DEAD);
        const s = -Math.sign(ax) * n ** STICK_EXPO;
        if (Math.abs(s) > Math.abs(steer)) steer = s;
      }
      const up = Math.max(btnValue(b, NINTENDO_BUTTON.A), btnValue(b, PAD_BUTTON.R2) > TRIGGER_DEAD ? btnValue(b, PAD_BUTTON.R2) : 0);
      const down = Math.max(btnValue(b, NINTENDO_BUTTON.B), btnValue(b, PAD_BUTTON.L2) > TRIGGER_DEAD ? btnValue(b, PAD_BUTTON.L2) : 0);
      throttle = Math.max(throttle, Math.min(1, up));
      brake = Math.max(brake, Math.min(1, down));
      if (btnValue(b, NINTENDO_BUTTON.Y) > 0.5) handbrake = true;
      if (btnValue(b, PAD_BUTTON.R1) > 0.5) nos = true;

      // pause menu navigation (D-pad or left stick; A = confirm, B = back)
      if (menuOpen) {
        const ay = gp.axes?.[1] ?? 0;
        if (Math.abs(ax) > MENU_STICK_DEAD) menuX = Math.sign(ax);
        if (Math.abs(ay) > MENU_STICK_DEAD) menuY = Math.sign(ay);
        if (btnValue(b, PAD_BUTTON.UP) > 0.5) menuY = -1;
        if (btnValue(b, PAD_BUTTON.DOWN) > 0.5) menuY = 1;
        if (btnValue(b, PAD_BUTTON.LEFT) > 0.5) menuX = -1;
        if (btnValue(b, PAD_BUTTON.RIGHT) > 0.5) menuX = 1;
        if (btnValue(b, NINTENDO_BUTTON.A) > 0.5) menuConfirm = true;
        if (btnValue(b, NINTENDO_BUTTON.B) > 0.5) menuBack = true;
      }

      // one-shot button actions on the press edge (per controller, so hot-plugging is clean)
      const prev = this.pressed.get(gp.index);
      const cur = new Uint8Array(b.length);
      for (let i = 0; i < b.length; i++) cur[i] = btnValue(b, i) > 0.5 ? 1 : 0;
      if (prev) {
        for (const [i, fn] of this.actions) if (cur[i] && !prev[i]) fn();
      }
      this.pressed.set(gp.index, cur);
    }
    // forget controllers that went away
    for (const i of [...this.pressed.keys()]) if (!seen.has(i)) this.pressed.delete(i);
    if (seen.size !== this.count) { this.count = seen.size; this.onPadsChange?.(this.count); }

    // apply menu navigation with press + hold repeat
    const m = this.menu;
    if (menuOpen) {
      const now = performance.now();
      const dx = menuY !== 0 ? 0 : menuX;
      const dy = menuY !== 0 ? menuY : 0;
      if (dx || dy) {
        if (dx !== m.x || dy !== m.y) {
          m.x = dx; m.y = dy; m.t = now + MENU_DELAY * 1000;
          this.onMenuNav?.(dx, dy);
        } else if (now >= m.t) {
          m.t = now + MENU_REPEAT * 1000;
          this.onMenuNav?.(dx, dy);
        }
      } else { m.x = 0; m.y = 0; m.t = 0; }
      if (menuConfirm && !m.confirm) this.onMenuConfirm?.();
      if (menuBack && !m.back) this.onMenuBack?.();
      m.confirm = menuConfirm;
      m.back = menuBack;
    } else { m.x = 0; m.y = 0; m.t = 0; m.confirm = false; m.back = false; }

    out.steer = Math.abs(steer) > 1e-3 ? steer : 0;
    out.throttle = throttle;
    out.brake = brake;
    out.handbrake = handbrake;
    out.nos = nos;
  }
}
