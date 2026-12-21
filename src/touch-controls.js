// touch-controls.js — invisible two-thumb driving for phones and tablets. Nothing is drawn while you
// drive: the left half of the screen is the pedals (drag up to accelerate, down to brake / reverse),
// the right half steers (drag sideways). Each thumb is tracked by its Touch.identifier, so steering and
// pedals never interfere. Values ease back to neutral when a thumb lifts. Feeds Input.touch, which
// merges with the keyboard, so desktop play is untouched.
//
// Fire Dispatch's turret mode (input.turretMode) turns the right half into an aim stick / dial: the
// left thumb keeps the pedals and the right thumb drags a joystick that aims the roof cannon (touch.turretAim)
// and plays the water while displaced past a small deadzone (touch.turretFire).
//
// Phones play landscape only: we try to lock the orientation, and in portrait a minimal
// "Rotate to landscape" card covers the game and driving input is paused.

/** Phones / tablets: no hover and a coarse primary pointer, or a touch screen reporting a mobile / tablet
 *  user agent or viewport (iPadOS desktop-class UA included). Touch laptops with a mouse don't qualify. */
export const isTouchDevice = () => {
  if (window.matchMedia?.('(hover: none) and (pointer: coarse)').matches) return true;
  const maxTouch = navigator.maxTouchPoints ?? 0;
  if (maxTouch <= 0) return false;
  const ua = navigator.userAgent ?? '';
  if (/Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(ua)) return true;
  if (/Macintosh/i.test(ua) && maxTouch > 1) return true; // iPadOS reports a desktop Mac user agent
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const shortSide = Math.min(window.innerWidth || 0, window.innerHeight || 0);
  return coarse && shortSide > 0 && shortSide <= 1024; // small touch viewport (phone / tablet)
};

const DEAD = 10; // px of slop before a drag counts
const TURRET_DEAD = 12; // px: the aim stick's deadzone (inside it the cannon holds and the water stops)
const DIAL_R = 46; // px: how far the dial's thumb travels from its centre

export class TouchControls {
  /** @param {import('./input.js').Input} input */
  constructor(input) {
    this.input = input;
    this.mobile = isTouchDevice();
    this.steerTouch = null; // { id, x0, x }
    this.pedalTouch = null; // { id, y0, y }
    this.spinTouch = null; // the turret aim stick: { id, x0, y0, x, y }
    this.input.touchDevice = this.mobile; // (fire.js reads this to use the aim stick / auto spray)
    this.target = { steer: 0, throttle: 0, brake: 0 };
    this.locked = false;
    this.kidsButtonsOn = false; // Kids Control on a touch device: big on-screen left / brake / right buttons
    this.held = { left: false, brake: false, right: false };
    this.kidsButtons = null;

    const opts = { passive: false };
    window.addEventListener('touchstart', (e) => this.start(e), opts);
    window.addEventListener('touchmove', (e) => this.move(e), opts);
    window.addEventListener('touchend', (e) => this.end(e), opts);
    window.addEventListener('touchcancel', (e) => this.end(e), opts);
    window.addEventListener('contextmenu', (e) => { if (this.mobile) e.preventDefault(); });

    if (this.mobile) {
      document.documentElement.classList.add('touch-device');
      // the turret aim dial (shown only while Fire Dispatch's turret mode is on)
      this.dial = document.createElement('div');
      this.dial.className = 'turret-dial';
      this.dial.innerHTML = '<div class="turret-dial-ring"><div class="turret-dial-thumb"></div></div>';
      document.body.appendChild(this.dial);
      this.dialThumb = this.dial.querySelector('.turret-dial-thumb');
      // Kids Control: a large left button, a brake button and a large right button at the bottom
      this.kidsBar = document.createElement('div');
      this.kidsBar.className = 'kids-buttons';
      this.kidsBar.innerHTML = `
        <button class="kids-btn kids-left" type="button" aria-label="Steer left"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#ffd84a" stroke="#3a2470" stroke-width="4" stroke-linejoin="round" d="M34 8 14 24l20 16z"/></svg></button>
        <button class="kids-btn kids-brake" type="button" aria-label="Brake">BRAKE</button>
        <button class="kids-btn kids-right" type="button" aria-label="Steer right"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#ffd84a" stroke="#3a2470" stroke-width="4" stroke-linejoin="round" d="M14 8l20 16-20 16z"/></svg></button>`;
      document.body.appendChild(this.kidsBar);
      this.kidsButtons = {
        left: this.kidsBar.querySelector('.kids-left'),
        brake: this.kidsBar.querySelector('.kids-brake'),
        right: this.kidsBar.querySelector('.kids-right'),
      };
      for (const [key, btn] of Object.entries(this.kidsButtons)) {
        const set = (down) => (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!this.kidsButtonsOn) return;
          this.held[key] = down;
          btn.classList.toggle('down', down);
        };
        btn.addEventListener('touchstart', set(true), { passive: false });
        btn.addEventListener('touchend', set(false), { passive: false });
        btn.addEventListener('touchcancel', set(false), { passive: false });
        btn.addEventListener('mousedown', set(true));
        btn.addEventListener('mouseup', set(false));
        btn.addEventListener('mouseleave', set(false));
      }
      this.rotate = document.createElement('div');
      this.rotate.id = 'rotate';
      this.rotate.innerHTML = '<div class="rotate-phone"></div><div class="rotate-text outline-w">ROTATE TO LANDSCAPE</div>';
      document.body.appendChild(this.rotate);
      const check = () => this.checkOrientation();
      window.addEventListener('resize', check);
      window.addEventListener('orientationchange', check);
      screen.orientation?.addEventListener?.('change', check);
      check();
    }
  }

  /** Kids Control on / off: show the large left / brake / right buttons in place of the invisible thumb zones. */
  setKidsButtons(on) {
    this.kidsButtonsOn = !!on && this.mobile;
    if (!this.kidsBar) return;
    this.kidsBar.classList.toggle('show', this.kidsButtonsOn);
    if (!this.kidsButtonsOn) {
      this.held.left = this.held.brake = this.held.right = false;
      for (const btn of Object.values(this.kidsButtons ?? {})) btn.classList.remove('down');
    } else this.release();
  }

  /** Portrait on a phone: cover the game and pause driving until it's turned sideways. */
  checkOrientation() {
    const portrait = window.innerHeight > window.innerWidth;
    this.rotate.classList.toggle('show', portrait);
    this.input.paused = portrait;
    if (portrait) this.release();
  }

  /** Landscape lock needs fullscreen on most mobile browsers, and both need a user gesture. */
  tryLock() {
    if (this.locked || !this.mobile) return;
    this.locked = true;
    const lock = () => screen.orientation?.lock?.('landscape').catch(() => {});
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).then(lock, lock);
    else lock();
  }

  // --- gestures ------------------------------------------------------------------------------------
  start(e) {
    if (e.target.closest?.('a, button, #car-select, #pause-menu, .hud-radar, .hud-bigmap, .hud-clock')) return; // links, buttons, the car screen, the pause menu (sliders, scroll, tap outside), the maps and the clock (debug taps) stay tappable
    e.preventDefault();
    this.tryLock();
    if (this.input.blocked || this.kidsButtonsOn) return;
    for (const t of e.changedTouches) {
      if (t.clientX >= window.innerWidth / 2) { // right thumb steers, left thumb works the pedals
        if (this.input.turretMode) { // … or aims the turret stick from where the thumb lands
          if (!this.spinTouch) this.spinTouch = { id: t.identifier, x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY };
        } else if (!this.steerTouch) this.steerTouch = { id: t.identifier, x0: t.clientX, x: t.clientX };
      } else if (!this.pedalTouch) this.pedalTouch = { id: t.identifier, y0: t.clientY, y: t.clientY };
    }
  }

  move(e) {
    if (this.kidsButtonsOn || (!this.steerTouch && !this.pedalTouch && !this.spinTouch)) return;
    e.preventDefault();
    const steerMax = Math.max(60, Math.min(140, window.innerWidth * 0.11));
    const pedalMax = Math.max(55, Math.min(120, window.innerHeight * 0.16));
    for (const t of e.changedTouches) {
      const s = this.steerTouch, p = this.pedalTouch, w = this.spinTouch;
      if (w && t.identifier === w.id) { w.x = t.clientX; w.y = t.clientY; continue; }
      if (s && t.identifier === s.id) {
        s.x = t.clientX;
        // dragging past full lock drags the origin along, so reversing direction responds at once
        const dx = s.x - s.x0;
        if (Math.abs(dx) > steerMax) s.x0 = s.x - Math.sign(dx) * steerMax;
      } else if (p && t.identifier === p.id) {
        p.y = t.clientY;
        const dy = p.y - p.y0;
        if (Math.abs(dy) > pedalMax) p.y0 = p.y - Math.sign(dy) * pedalMax;
      }
    }
  }

  end(e) {
    for (const t of e.changedTouches) {
      if (this.steerTouch?.id === t.identifier) this.steerTouch = null;
      if (this.pedalTouch?.id === t.identifier) this.pedalTouch = null;
      if (this.spinTouch?.id === t.identifier) this.spinTouch = null;
    }
  }

  release() {
    this.steerTouch = this.pedalTouch = this.spinTouch = null;
  }

  /** Per frame: map the drags to steering / pedals and ease Input.touch towards them. */
  update(dt) {
    const steerMax = Math.max(60, Math.min(140, window.innerWidth * 0.11));
    const pedalMax = Math.max(55, Math.min(120, window.innerHeight * 0.16));
    const axis = (d, max) => {
      const m = Math.max(0, Math.min(1, (Math.abs(d) - DEAD) / (max - DEAD)));
      return Math.sign(d) * m * (0.35 + 0.65 * m); // gentle near centre, full at max travel
    };
    const T = this.target;
    // steer: +1 = left (the car's convention), so dragging left (dx < 0) steers left
    // (turret mode: the right half is the aim stick, so there is no steering to read)
    if (this.input.turretMode && this.steerTouch) this.steerTouch = null;
    const out = this.input.touch;
    if (this.kidsButtonsOn) {
      // Kids Control: the big buttons steer and brake; the auto driver holds the speed
      T.steer = (this.held.left ? 1 : 0) - (this.held.right ? 1 : 0);
      T.throttle = 0;
      T.brake = this.held.brake ? 1 : 0;
    } else {
      T.steer = this.steerTouch && !this.input.turretMode ? -axis(this.steerTouch.x - this.steerTouch.x0, steerMax) : 0;
      const pedal = this.pedalTouch ? -axis(this.pedalTouch.y - this.pedalTouch.y0, pedalMax) : 0; // up = +
      T.throttle = Math.max(0, pedal);
      T.brake = Math.max(0, -pedal);
    }
    const ks = 1 - Math.exp(-dt * ((this.kidsButtonsOn ? this.held.left || this.held.right : this.steerTouch) ? 22 : 9)); // follow the thumb closely, settle softly
    const kp = 1 - Math.exp(-dt * ((this.kidsButtonsOn ? this.held.brake : this.pedalTouch) ? 22 : 12));
    out.steer += (T.steer - out.steer) * ks;
    out.throttle += (T.throttle - out.throttle) * kp;
    out.brake += (T.brake - out.brake) * kp;
    // the handbrake on a phone: pull the pedal thumb well down while steering hard at speed — the brake turns into
    // a handbrake flick (mostly sliding, only a little braking) so you can throw the car into a drift
    out.handbrake = !this.kidsButtonsOn && T.brake > 0.55 && Math.abs(T.steer) > 0.5 && this.input.vehicleSpeed > 9;
    if (out.handbrake) out.brake = Math.min(out.brake, 0.15);
    if (Math.abs(out.steer) < 1e-3) out.steer = 0;
    if (out.throttle < 1e-3) out.throttle = 0;
    if (out.brake < 1e-3) out.brake = 0;
    // turret aim stick: left = pedals, right = aim (up = ahead, right = right of the truck; yaw is − on the right)
    if (this.input.turretMode) {
      const w = this.spinTouch;
      let dx = 0, dy = 0, fire = false, aim = out.turretAim;
      if (w) {
        dx = w.x - w.x0; dy = w.y - w.y0;
        if (Math.hypot(dx, dy) > TURRET_DEAD) {
          fire = true;
          aim = Math.atan2(-dx, -dy);
        }
      }
      out.turretFire = fire;
      if (fire) out.turretAim = aim;
      if (this.dial) {
        this.dial.classList.add('show');
        this.dial.classList.toggle('aiming', fire);
        const cx = w ? w.x0 : window.innerWidth * 0.76, cy = w ? w.y0 : window.innerHeight * 0.56;
        this.dial.style.left = `${cx}px`;
        this.dial.style.top = `${cy}px`;
        const len = Math.hypot(dx, dy), k = len > DIAL_R ? DIAL_R / len : 1;
        this.dialThumb.style.transform = `translate(calc(-50% + ${dx * k}px), calc(-50% + ${dy * k}px))`;
      }
    } else {
      if (this.spinTouch) this.spinTouch = null;
      out.turretFire = false;
      if (this.dial) { this.dial.classList.remove('show', 'aiming'); }
    }
  }
}
