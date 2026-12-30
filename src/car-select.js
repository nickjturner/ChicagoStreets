// car-select.js — the Car Selection Screen: a row of vehicle cards (car, mode, one-line blurb, a little
// rendered portrait of the toy car, drawn in the active comic filter's look). M (desktop) or the pause menu's CHANGE CAR opens it and pauses driving;
// M / Escape / Close dismisses it. ← → / A D or the side arrows cycle the focused card (wrapping), a
// horizontal swipe does the same on touch screens, and Enter / Space or a click / tap on a card picks it:
// the car is swapped, its mode starts (the previous mode's entities cleared) and the screen closes.
//
// The cards come from the mode manager's list (MODES), so a new vehicle + mode is one entry there.
import * as THREE from 'three';
import { withStudioEnv } from './car-hq.js';
import { buildCarModel } from './car.js';

const SWIPE = 40; // px of horizontal travel that counts as a swipe
const PORTRAIT_LINE = 6; // line reach multiplier for the 520×300 portraits: shown at half size, so the ink is drawn heavier

export class CarSelect {
  /**
   * @param {{ modes: import('./modes/mode-manager.js').ModeManager, input: import('./input.js').Input,
   *   renderer: THREE.WebGLRenderer, freeStats?: import('./modes/free-stats.js').FreeDriveStats,
   *   comic?: import('./comic.js').ComicFilter }} deps
   */
  constructor({ modes, input, renderer, freeStats, comic }) {
    Object.assign(this, { modes, input, renderer, freeStats, comic });
    this.list = modes.list(); // [{ id, name, mode, desc, car: [kind, colour] }]
    this.focus = 0;
    this.open = false;
    this.busy = false; // a mode is loading (the screen stays up until it starts)
    this._chooseToken = 0;
    this.portraits = new Map();
    this.portraitKey = null; // the filter the cached portraits were drawn with

    const el = (this.el = document.createElement('div'));
    el.id = 'car-select';
    el.innerHTML = `
      <div class="cs-panel">
        <div class="cs-title outline-y">CHOOSE YOUR RIDE</div>
        <div class="cs-stage">
          <button class="cs-arrow cs-prev" type="button" aria-label="Previous car"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
          <div class="cs-viewport"><div class="cs-track"></div></div>
          <button class="cs-arrow cs-next" type="button" aria-label="Next car"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        </div>
        <div class="cs-hint outline-w"></div>
        <div class="cs-foot">
          <button class="cs-trophy" type="button" aria-label="Free Drive stats" title="Free Drive stats"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#ffd84a" stroke="#4a2d7d" stroke-width="1.7" stroke-linejoin="round" d="M7.2 3h9.6v5.2a4.8 4.8 0 0 1-9.6 0Z"/><path fill="none" stroke="#4a2d7d" stroke-width="1.7" d="M7.2 4.6H4.4a3.2 3.2 0 0 0 3.2 5M16.8 4.6h2.8a3.2 3.2 0 0 1-3.2 5"/><path fill="#ffd84a" stroke="#4a2d7d" stroke-width="1.4" d="M11.2 13.2h1.6v2.4h-1.6z"/><path fill="#ffd84a" stroke="#4a2d7d" stroke-width="1.7" stroke-linejoin="round" d="M8.2 20.6c0-2.1 1.8-2.8 3.1-2.8h1.4c1.3 0 3.1.7 3.1 2.8Z"/></svg><span>STATS</span></button>
          <button class="cs-close" type="button">CLOSE</button>
        </div>
      </div>`;
    document.body.appendChild(el);
    // the trophy's stats panel: a compact card over the Car Selection Screen (no extra pause needed —
    // that screen already stops driving and sound)
    const stats = (this.statsEl = document.createElement('div'));
    stats.id = 'free-stats';
    stats.innerHTML = `
      <div class="fs-panel">
        <div class="fs-title">FREE DRIVE STATS</div>
        <div class="fs-list"></div>
        <button class="cs-close" type="button">CLOSE</button>
      </div>`;
    document.body.appendChild(stats);
    this.statsList = stats.querySelector('.fs-list');
    this.statsOpen = false;
    this.track = el.querySelector('.cs-track');
    // an endless carousel: three copies of the row; the focus moves freely along them and is quietly
    // re-centred on the middle copy after each slide, so it never rewinds to the start
    const n = this.list.length;
    this.vpos = n; // position along all copies (the middle copy starts at n)
    this.cards = Array.from({ length: n * 3 }, (_, v) => {
      const i = v % n, c = this.list[i];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cs-card';
      b.innerHTML = `
        <div class="cs-portrait"><img alt=""></div>
        <div class="cs-name outline-w">${c.name}</div>
        <div class="cs-mode">${c.mode}</div>
        <div class="cs-desc">${c.desc}</div>
        <div class="cs-stats"></div>
        <div class="cs-badge">DRIVING</div>`;
      b.addEventListener('click', () => {
        if (this.busy || performance.now() < this.noClickUntil) return; // (loading, or the end of a swipe)
        if (v === this.vpos) this.choose(); else this.moveTo(v);
      });
      this.track.appendChild(b);
      return b;
    });
    el.querySelector('.cs-prev').addEventListener('click', () => this.step(-1));
    el.querySelector('.cs-next').addEventListener('click', () => this.step(1));
    el.querySelector('.cs-close').addEventListener('click', () => this.hide());
    el.querySelector('.cs-trophy').addEventListener('click', () => this.showStats());
    stats.querySelector('.cs-close').addEventListener('click', () => this.hideStats());
    stats.addEventListener('click', (e) => { if (e.target === stats) this.hideStats(); }); // tap outside the card
    el.addEventListener('click', (e) => { if (e.target === el) this.hide(); }); // tap outside the panel
    this.hint = el.querySelector('.cs-hint');
    this.hintText = document.documentElement.classList.contains('touch-device')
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
    window.addEventListener('resize', () => this.open && this.layout(false));
  }

  toggle() {
    if (this.open) this.hide(); else this.show();
  }

  show() {
    if (this.open) return;
    this.open = true;
    this.modes.preload?.(); // start fetching the Street Race routes while the player browses
    this.focus = Math.max(0, this.list.findIndex((c) => c.id === this.modes.id));
    this.vpos = this.list.length + this.focus;
    this.paintPortraits();
    this.input.menu = true; // driving input off while the screen is up
    this.input.intercept = (e) => this.key(e);
    this.el.classList.add('show');
    this.refresh(false);
    this.paintHint();
    this.onOpen?.(true); // main.js pauses frames + sound while a full-screen menu is up
  }

  hide() {
    if (!this.open) return;
    if (this.busy) { // closed while a mission was loading: cancel that switch
      this.busy = false;
      this._chooseToken = (this._chooseToken ?? 0) + 1;
      this.modes.cancelPending?.();
    }
    this.hideStats();
    this.open = false;
    this.input.menu = false;
    this.input.intercept = null;
    this.el.classList.remove('show');
    this.onOpen?.(false);
  }

  /** The trophy button: Free Drive's eight stats, from the tracker main.js hands over. */
  showStats() {
    const rows = this.freeStats?.summary?.() ?? [];
    this.statsList.replaceChildren(...rows.map(([k, v]) => {
      const row = document.createElement('div');
      row.className = 'fs-row';
      const key = document.createElement('span');
      key.className = 'fs-k';
      key.textContent = k;
      const val = document.createElement('span');
      val.className = 'fs-v';
      val.textContent = v;
      row.append(key, val);
      return row;
    }));
    this.statsOpen = true;
    this.statsEl.classList.add('show');
  }

  hideStats() {
    if (!this.statsOpen) return;
    this.statsOpen = false;
    this.statsEl.classList.remove('show');
  }

  /** Keys while open (returns true = consumed, nothing reaches the car or the other shortcuts). */
  key(e) {
    if (e.type !== 'keydown') return true;
    if (this.busy) { // a mission is loading: ignore input; Escape / M closes and cancels
      if ((e.code === 'Escape' || e.code === 'KeyM') && !e.repeat) this.hide();
      e.preventDefault();
      return true;
    }
    if (this.statsOpen) { // the stats card covers the cards: any of the closing keys dismisses it
      if (['Escape', 'KeyM', 'Enter', 'NumpadEnter', 'Space'].includes(e.code) && !e.repeat) this.hideStats();
      e.preventDefault();
      return true;
    }
    switch (e.code) {
      case 'ArrowLeft': case 'KeyA': this.step(-1); break;
      case 'ArrowRight': case 'KeyD': this.step(1); break;
      case 'Enter': case 'NumpadEnter': case 'Space': if (!e.repeat) this.choose(); break;
      case 'KeyR': if (!e.repeat) this.resetCareer(); break; // (only on the Street Race card)
      case 'Escape': case 'KeyM': if (!e.repeat) this.hide(); break;
      default: break;
    }
    e.preventDefault();
    return true;
  }

  /** Game controller: left / right browses the cards. */
  gamepadNav(dx) {
    if (!this.open || this.busy || this.statsOpen || !dx) return;
    this.step(dx);
  }

  /** Game controller: A picks the focused card, or closes the stats card. */
  gamepadConfirm() {
    if (!this.open || this.busy) return;
    if (this.statsOpen) this.hideStats();
    else this.choose();
  }

  /** Game controller: B closes the stats card, the screen, or a loading mission. */
  gamepadBack() {
    if (!this.open) return;
    if (this.statsOpen) { this.hideStats(); return; }
    this.hide();
  }

  step(d) {
    if (this.busy) return;
    const n = this.list.length;
    if (this.vpos + d < 0 || this.vpos + d > 3 * n - 1) this.recentre(); // (fast repeats outran the re-centring)
    this.moveTo(this.vpos + d);
  }

  /** Slide to position v along the copies. */
  moveTo(v) {
    const n = this.list.length;
    this.vpos = v;
    this.focus = ((v % n) + n) % n;
    this.refresh();
    clearTimeout(this._recentreT);
    this._recentreT = setTimeout(() => this.recentre(), 320); // after the slide has finished
  }

  /** Jump (no animation) to the same car in the middle copy. */
  recentre() {
    const n = this.list.length, v = n + this.focus;
    if (v === this.vpos) return;
    this.vpos = v;
    this.refresh(false);
  }

  setFocus(i) {
    this.moveTo(this.list.length + i);
  }

  /**
   * The bottom hint. On the Street Race card it also offers the reset of the saved Chicago ranking; a `note`
   * replaces it for a few seconds (the reset's own confirmation).
   */
  paintHint(note = null) {
    if (note) {
      this._note = note;
      clearTimeout(this._noteT);
      this._noteT = setTimeout(() => { this._note = null; this.paintHint(); }, 4000);
    }
    const race = this.list[this.focus]?.id === 'race';
    this.hint.textContent = this._note ?? `${this.hintText}${race ? '  ·  R RESET CAREER' : ''}`;
  }

  /**
   * Reset the Street Race career (the rolling window, the rank and the best streak). Two presses, so a slip on
   * the keys never wipes it: the first asks, the second (within 4 s) does it.
   */
  resetCareer() {
    if (this.list[this.focus]?.id !== 'race') return;
    if (performance.now() < (this.resetAt ?? 0)) {
      this.resetAt = 0;
      this.modes.resetStats('race');
      this.refresh();
      this.paintHint('CHICAGO RANKING RESET — #25 IN CHICAGO');
      return;
    }
    this.resetAt = performance.now() + 4000;
    this.paintHint('PRESS R AGAIN TO RESET YOUR CHICAGO RANKING');
  }

  async choose() {
    if (this.busy) return;
    const id = this.list[this.focus].id;
    const token = (this._chooseToken = (this._chooseToken ?? 0) + 1);
    this.busy = true;
    this._note = null;
    clearTimeout(this._noteT);
    this.hint.textContent = 'LOADING…';
    let ok = false;
    try {
      ok = await this.modes.set(id);
    } catch (err) {
      console.error('mode select failed:', err);
    }
    if (token !== this._chooseToken) return; // closed or superseded while it loaded
    this.busy = false;
    if (ok) this.hide();
    else this.paintHint(); // failed: stay open so the player can retry
  }

  refresh(animate = true) {
    const n = this.list.length;
    this.cards.forEach((b, v) => {
      const id = this.list[v % n].id;
      b.classList.toggle('focus', v === this.vpos);
      b.classList.toggle('active', id === this.modes.id);
      const line = this.modes.stats?.(id) ?? ''; // the mode's saved best score / stat (a \n starts a second line)
      const stats = b.querySelector('.cs-stats');
      if (stats.dataset.line !== line) {
        stats.dataset.line = line;
        stats.replaceChildren(...line.split('\n').map((t) => Object.assign(document.createElement('span'), { textContent: t })));
      }
    });
    this.layout(animate);
    if (this.open) this.paintHint();
  }

  /** Slide the row so the focused card sits in the middle (instantly when re-centring). */
  layout(animate = true) {
    const card = this.cards[this.vpos];
    if (!card) return;
    const vp = this.track.parentElement;
    const x = card.offsetLeft + card.offsetWidth / 2 - vp.clientWidth / 2;
    if (!animate) {
      this.track.style.transition = 'none';
      for (const c of this.cards) c.style.transition = 'none';
    }
    this.track.style.transform = `translateX(${-x}px)`;
    if (!animate) {
      void this.track.offsetWidth; // apply the jump before the transitions come back
      this.track.style.transition = '';
      for (const c of this.cards) c.style.transition = '';
    }
  }

  /** Each card's toy-car portrait, rendered once per active filter with the game's own renderer and materials. */
  paintPortraits() {
    const key = this.comic?.enabled ? this.comic.profile : 'off';
    if (this.portraitKey !== key) { // the filter changed: the old pictures show the wrong look
      this.portraits.clear();
      this.portraitKey = key;
    }
    this.list.forEach((c, i) => {
      if (this.portraits.has(c.id)) return;
      let url = '';
      try { url = carPortrait(this.renderer, ...c.car, this.comic); } catch (err) { console.warn('car portrait failed', err); }
      this.portraits.set(c.id, url);
      if (url) for (let v = i; v < this.cards.length; v += this.list.length) this.cards[v].querySelector('img').src = url;
    });
  }
}

let backdropGeo = null, backdropMat = null;
/** A depth-only sphere behind the car for a filtered portrait: the filter treats an empty background as far
 *  sky and thins the silhouette ink, while in the game the car always sits against the city (comic.js `sky`). */
function backdrop(center) {
  backdropGeo ??= new THREE.SphereGeometry(60, 16, 12);
  backdropMat ??= new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.BackSide });
  const m = new THREE.Mesh(backdropGeo, backdropMat);
  m.position.copy(center);
  return m;
}

/** Render one car model (three-quarter view from the front, above) to a transparent PNG data URL, through
 *  the active comic filter when one is on, so the card shows the car in the look the game is using. */
export function carPortrait(...args) {
  return withStudioEnv(() => portrait(...args)); // (the high-detail cars reflect a fixed noon sky on the cards: car-hq.js)
}
function portrait(renderer, kind, color, comic, w = 520, h = 300, cropAspect = 0) {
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
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  let cropRect = null;
  if (cropAspect > 0) { // tight crop around the car's projected bounds, for story card portraits
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const p = new THREE.Vector3();
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      p.set(x, y, z).project(cam);
      const px = (p.x * 0.5 + 0.5) * w, py = (0.5 - p.y * 0.5) * h;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px);
      y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    let cw = (x1 - x0) * 1.08, ch = (y1 - y0) * 1.08;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    if (cw / ch > cropAspect) ch = cw / cropAspect; else cw = ch * cropAspect;
    cw = Math.min(cw, w); ch = Math.min(ch, h);
    const sx = Math.max(0, Math.min(w - cw, cx - cw / 2));
    const sy = Math.max(0, Math.min(h - ch, cy - ch / 2));
    cropRect = { sx, sy, sw: cw, sh: ch };
  }
  const rt = new THREE.WebGLRenderTarget(w, h);
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  const prevRT = renderer.getRenderTarget(), prevColor = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  if (comic?.enabled) {
    m.root.traverse((o) => { if (o.name === 'contact-shadow') o.visible = false; }); // (drawn straight on the transparent target, the filter reads the shadow as an opaque dark patch)
    scene.add(backdrop(c));
    comic.renderTo(scene, cam, rt, w, h, PORTRAIT_LINE);
  } else {
    renderer.render(scene, cam);
  }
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
  if (cropRect) {
    const out = document.createElement('canvas');
    out.width = Math.round(cropRect.sw);
    out.height = Math.round(cropRect.sh);
    out.getContext('2d').drawImage(cv, cropRect.sx, cropRect.sy, cropRect.sw, cropRect.sh, 0, 0, out.width, out.height);
    return out.toDataURL('image/png');
  }
  return cv.toDataURL('image/png');
}
