// car-select.js — the Car Selection Screen: a row of vehicle cards (car, mode, one-line blurb, a little
// rendered portrait of the toy car). M (desktop) or the corner garage button opens it and pauses driving;
// M / Escape / Close dismisses it. ← → / A D or the side arrows cycle the focused card (wrapping), a
// horizontal swipe does the same on touch screens, and Enter / Space or a click / tap on a card picks it:
// the car is swapped, its mode starts (the previous mode's entities cleared) and the screen closes.
//
// The cards come from the mode manager's list (MODES), so a new vehicle + mode is one entry there.
import * as THREE from 'three';
import { buildCarModel } from './car.js';

const SWIPE = 40; // px of horizontal travel that counts as a swipe

export class CarSelect {
  /**
   * @param {{ modes: import('./modes/mode-manager.js').ModeManager, input: import('./input.js').Input,
   *   renderer: THREE.WebGLRenderer }} deps
   */
  constructor({ modes, input, renderer }) {
    Object.assign(this, { modes, input, renderer });
    this.list = modes.list(); // [{ id, name, mode, desc, car: [kind, colour] }]
    this.focus = 0;
    this.open = false;
    this.portraits = new Map();

    const el = (this.el = document.createElement('div'));
    el.id = 'car-select';
    el.innerHTML = `
      <div class="cs-panel">
        <div class="cs-title outline-y">CHOOSE YOUR RIDE</div>
        <div class="cs-stage">
          <button class="cs-arrow cs-prev" type="button" aria-label="Previous car">&#8249;</button>
          <div class="cs-viewport"><div class="cs-track"></div></div>
          <button class="cs-arrow cs-next" type="button" aria-label="Next car">&#8250;</button>
        </div>
        <div class="cs-hint outline-w"></div>
        <button class="cs-close" type="button">CLOSE</button>
      </div>`;
    document.body.appendChild(el);
    this.track = el.querySelector('.cs-track');
    this.cards = this.list.map((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cs-card';
      b.innerHTML = `
        <div class="cs-portrait"><img alt=""></div>
        <div class="cs-name outline-w">${c.name}</div>
        <div class="cs-mode">${c.mode}</div>
        <div class="cs-desc">${c.desc}</div>
        <div class="cs-badge">DRIVING</div>`;
      b.addEventListener('click', () => {
        if (performance.now() < this.noClickUntil) return; // that was the end of a swipe
        if (i === this.focus) this.choose(); else this.setFocus(i);
      });
      this.track.appendChild(b);
      return b;
    });
    el.querySelector('.cs-prev').addEventListener('click', () => this.step(-1));
    el.querySelector('.cs-next').addEventListener('click', () => this.step(1));
    el.querySelector('.cs-close').addEventListener('click', () => this.hide());
    el.addEventListener('click', (e) => { if (e.target === el) this.hide(); }); // tap outside the panel
    el.querySelector('.cs-hint').textContent = document.documentElement.classList.contains('touch-device')
      ? 'SWIPE TO BROWSE  ·  TAP A CAR TO DRIVE IT'
      : '← → BROWSE  ·  ENTER SELECT  ·  ESC CLOSE';
    // swipes anywhere on the screen
    this.noClickUntil = 0;
    let sx = null, sy = 0;
    el.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; sx = t.clientX; sy = t.clientY; }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (sx == null) return;
      const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
      sx = null;
      if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy) * 1.2) {
        this.step(dx < 0 ? 1 : -1);
        this.noClickUntil = performance.now() + 350;
      }
    }, { passive: true });
    window.addEventListener('resize', () => this.open && this.layout());
  }

  toggle() {
    if (this.open) this.hide(); else this.show();
  }

  show() {
    if (this.open) return;
    this.open = true;
    this.focus = Math.max(0, this.list.findIndex((c) => c.id === this.modes.id));
    this.paintPortraits();
    this.input.menu = true; // driving input off while the screen is up
    this.input.intercept = (e) => this.key(e);
    this.el.classList.add('show');
    this.refresh();
  }

  hide() {
    if (!this.open) return;
    this.open = false;
    this.input.menu = false;
    this.input.intercept = null;
    this.el.classList.remove('show');
  }

  /** Keys while open (returns true = consumed, nothing reaches the car or the other shortcuts). */
  key(e) {
    if (e.type !== 'keydown') return true;
    switch (e.code) {
      case 'ArrowLeft': case 'KeyA': this.step(-1); break;
      case 'ArrowRight': case 'KeyD': this.step(1); break;
      case 'Enter': case 'NumpadEnter': case 'Space': if (!e.repeat) this.choose(); break;
      case 'Escape': case 'KeyM': if (!e.repeat) this.hide(); break;
      default: break;
    }
    e.preventDefault();
    return true;
  }

  step(d) {
    this.setFocus((this.focus + d + this.list.length) % this.list.length);
  }

  setFocus(i) {
    this.focus = i;
    this.refresh();
  }

  choose() {
    this.modes.set(this.list[this.focus].id);
    this.hide();
  }

  refresh() {
    this.cards.forEach((b, i) => {
      b.classList.toggle('focus', i === this.focus);
      b.classList.toggle('active', this.list[i].id === this.modes.id);
    });
    this.layout();
  }

  /** Slide the row so the focused card sits in the middle. */
  layout() {
    const card = this.cards[this.focus];
    if (!card) return;
    const vp = this.track.parentElement;
    const x = card.offsetLeft + card.offsetWidth / 2 - vp.clientWidth / 2;
    this.track.style.transform = `translateX(${-x}px)`;
  }

  /** Each card's toy-car portrait, rendered once with the game's own renderer and materials. */
  paintPortraits() {
    this.list.forEach((c, i) => {
      if (this.portraits.has(c.id)) return;
      let url = '';
      try { url = portrait(this.renderer, ...c.car); } catch (err) { console.warn('car portrait failed', err); }
      this.portraits.set(c.id, url);
      if (url) this.cards[i].querySelector('img').src = url;
    });
  }
}

/** Render one car model (three-quarter view from the front, above) to a transparent PNG data URL. */
function portrait(renderer, kind, color, w = 520, h = 300) {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#9a8fc8', 1.5));
  const sun = new THREE.DirectionalLight('#ffffff', 2.4);
  sun.position.set(-5, 9, 7);
  scene.add(sun);
  const m = buildCarModel(kind, color);
  m.beam.parent?.remove(m.beam); // the headlight fans would blow up the framing box
  m.brake.parent?.remove(m.brake);
  m.root.visible = true;
  m.root.rotation.y = 0.7; // nose towards the viewer's left
  scene.add(m.root);
  m.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(m.root), c = box.getCenter(new THREE.Vector3()), r = box.getSize(new THREE.Vector3()).length() / 2;
  const cam = new THREE.PerspectiveCamera(26, w / h, 0.1, 200);
  const dist = (r / Math.sin((26 * Math.PI) / 360)) * 0.72;
  cam.position.set(c.x + dist * 0.12, c.y + dist * 0.5, c.z + dist * 0.86);
  cam.lookAt(c.x, c.y - r * 0.08, c.z);
  const rt = new THREE.WebGLRenderTarget(w, h);
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  const prevRT = renderer.getRenderTarget(), prevColor = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, cam);
  const px = new Uint8Array(w * h * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
  renderer.setRenderTarget(prevRT);
  renderer.setClearColor(prevColor, prevAlpha);
  rt.dispose();
  m.root.traverse((o) => o.geometry?.dispose());
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d'), img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); // GL rows are bottom-up
  g.putImageData(img, 0, 0);
  return cv.toDataURL('image/png');
}
