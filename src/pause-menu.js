// pause-menu.js — the pause overlay. It opens on a list: resume, restart (mission modes only), change car (the car
// screen), story mode (the story screen), settings and controls. Settings is its own page (the volumes, the camera
// view, kids control); controls is another, showing the controller's buttons when a game controller is connected, the
// thumb gestures on a touch screen, or the keys on a computer. In debug mode (five taps on the HUD clock:
// debug-mode.js) the list adds a debug page: perf test modes, time of day, month and comic filter. Opening it pauses
// the game loop and sound through main.js's onOpen callback (syncPause). P is the pause key; Esc is left to the
// browser, which uses it to exit fullscreen. Back (the button, Backspace or the controller's B) leaves a page.
import { loadSettings, normalizeSettings, saveSettings } from './settings.js';
import { PERF_MODES, PERF_LABELS, FILTER_LABELS, MONTH_LABELS } from './debug-mode.js';

const RANGE_KEYS = ['master', 'radio', 'sfx'];
const LABELS = { master: 'MASTER VOLUME', radio: 'RADIO', sfx: 'SOUND EFFECTS' };
const KEYBOARD_CONTROLS = [
  ['W A S D / ARROWS', 'Drive'],
  ['SPACE', 'Handbrake'],
  ['N', 'NOS (race)'],
  ['R', 'Radio'],
  ['H', 'Horn / Siren'],
  ['M', 'Change car'],
  ['C', 'Switch camera: heli / low chase'],
  ['K', 'Kids control on / off'],
  ['V', 'Comic look on / off'],
  ['TAB', 'View map'],
  ['P', 'Pause'],
];
const TOUCH_CONTROLS = [
  ['LEFT THUMB', 'Up: gas · down: brake / reverse'],
  ['RIGHT THUMB', 'Drag left / right to steer'],
  ['BRAKE + STEER', 'Handbrake slide at speed'],
  ['NOS', 'Boost button (race)'],
  ['RADIO ICON', 'Next station'],
  ['CAMERA ICON', 'Switch camera: heli / low chase'],
  ['MAP', 'Tap the radar to view the map'],
  ['PAUSE ICON', 'Top left: open this menu'],
];
// gamepad.js: the controller reports its face buttons in Nintendo label order
const PAD_CONTROLS = [
  ['LEFT STICK', 'Steer'],
  ['A / R2', 'Gas'],
  ['B / L2', 'Brake / reverse'],
  ['Y', 'Handbrake'],
  ['R1', 'NOS (race)'],
  ['X', 'Switch camera: heli / low chase'],
  ['L1', 'Radio'],
  ['PRESS RIGHT STICK', 'Kids control on / off'],
  ['SELECT', 'View map'],
  ['START', 'Pause'],
  ['EITHER STICK', 'Aim the fire hose'],
  ['A / B / X / Y', 'Story phone: close (stick scrolls)'],
  ['D-PAD / STICK + A', 'Menus: move and pick'],
  ['B', 'Menus: back'],
  ['L1 / R1', 'Story screen: change week'],
];
const CONTROL_SETS = {
  pad: { label: 'GAME CONTROLLER', rows: PAD_CONTROLS },
  touch: { label: 'TOUCH SCREEN', rows: TOUCH_CONTROLS },
  keys: { label: 'KEYBOARD', rows: KEYBOARD_CONTROLS },
};
const PAGE_TITLES = { main: 'PAUSED', settings: 'SETTINGS', controls: 'CONTROLS', debug: 'DEBUG' };
// keys a focused button or slider inside the panel may use natively (Tab is trapped by the menu)
const NATIVE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Enter', 'NumpadEnter', 'Space']);
const FOCUSABLE = 'button, input, select, [href], [tabindex]:not([tabindex="-1"])';
const TOD_MODES = ['live', 'dawn', 'noon', 'dusk', 'night']; // (time-of-day.js MODES)
const pct = (v) => `${Math.round(v * 100)}%`;

export class PauseMenu {
  /**
   * @param {{ input: import('./input.js').Input, audio?: { setVolumes?: Function },
   *   canRestart?: () => boolean, onOpen?: (open: boolean) => void,
   *   onRestart?: () => void, onChangeVehicle?: () => void, onStory?: () => void,
   *   hasGamepad?: () => boolean, getCameraMode?: () => string, onCameraToggle?: () => void,
   *   getKidsControl?: () => boolean, onKidsToggle?: () => void, debug?: DebugControls }} deps
   *   (onChangeVehicle / onStory: the pause menu has already dismissed itself, so the game stays paused into that screen)
   *
   * @typedef {{ isOn: () => boolean, realMonth: number, perf: () => string, setPerf: (m: string) => void,
   *   tod: () => string, setTod: (m: string) => void, month: () => number, setMonth: (m: number) => void,
   *   filter: () => number, setFilter: (n: number) => void, exit: () => void }} DebugControls
   *   (main.js: the perf mode and the month are applied by reloading, the time of day and the filter live)
   */
  constructor({ input, audio, canRestart, onOpen, onRestart, onChangeVehicle, onStory, hasGamepad, getCameraMode, onCameraToggle, getKidsControl, onKidsToggle, debug } = {}) {
    Object.assign(this, { input, audio, canRestart, onOpen, onRestart, onChangeVehicle, onStory, hasGamepad, getCameraMode, onCameraToggle, getKidsControl, onKidsToggle, debug });
    this.settings = loadSettings();
    this.open = false;
    this.page = 'main';
    this._saveT = null;
    this._prevFocus = null;
    this._controlsKind = null;

    const el = (this.el = document.createElement('div'));
    el.id = 'pause-menu';
    el.innerHTML = `
      <div class="pm-panel" role="dialog" aria-modal="true" aria-labelledby="pm-title" data-page="main">
        <div class="pm-head">
          <div class="pm-title outline-y" id="pm-title">PAUSED</div>
          <div class="pm-sub outline-w">CHICAGO STREETS</div>
        </div>
        <div class="pm-page pm-list" data-page="main">
          <button class="pm-btn pm-primary" type="button" data-act="resume">RESUME</button>
          <button class="pm-btn" type="button" data-act="restart" hidden>RESTART</button>
          <button class="pm-btn" type="button" data-act="vehicle">CHANGE CAR</button>
          <button class="pm-btn" type="button" data-act="story">STORY MODE</button>
          <button class="pm-btn" type="button" data-go="settings">SETTINGS</button>
          <button class="pm-btn" type="button" data-go="controls">CONTROLS</button>
          <button class="pm-btn pm-debug-btn" type="button" data-go="debug" hidden>DEBUG</button>
        </div>
        <div class="pm-page" data-page="settings" hidden>
          <section class="pm-section">
            ${RANGE_KEYS.map((key) => `
              <label class="pm-row">
                <span class="pm-label">${LABELS[key]}</span>
                <span class="pm-val" data-val="${key}"></span>
                <input class="pm-range" type="range" min="0" max="100" step="1" data-set="${key}" aria-label="${LABELS[key]}">
              </label>`).join('')}
            <div class="pm-row pm-camera-row">
              <span class="pm-label">CAMERA VIEW</span>
              <button class="pm-btn pm-camera-btn" type="button" data-act="camera" title="Switch camera view (C)" aria-label="Switch camera view">HELI</button>
            </div>
            <div class="pm-row pm-camera-row">
              <span class="pm-label">KIDS CONTROL</span>
              <button class="pm-btn pm-kids-btn" type="button" data-act="kids" title="Kids control (K)" aria-label="Kids control">OFF</button>
            </div>
          </section>
        </div>
        <div class="pm-page" data-page="controls" hidden>
          <section class="pm-section pm-controls">
            <div class="pm-keys"></div>
          </section>
        </div>
        <div class="pm-page" data-page="debug" hidden>
          <section class="pm-section pm-debug" aria-label="Debug">
            <div class="pm-debug-group">
              <span class="pm-label">PERF TEST · RELOADS</span>
              <div class="pm-chips">${PERF_MODES.map((m) => `<button class="pm-chip" type="button" data-perf="${m}">${PERF_LABELS[m]}</button>`).join('')}</div>
            </div>
            <div class="pm-debug-group">
              <span class="pm-label">TIME OF DAY</span>
              <div class="pm-chips">${TOD_MODES.map((m) => `<button class="pm-chip" type="button" data-tod="${m}">${m.toUpperCase()}</button>`).join('')}</div>
            </div>
            <label class="pm-debug-group">
              <span class="pm-label">MONTH · RELOADS</span>
              <select class="pm-select" data-month aria-label="Month">
                <option value="0">AUTO (${MONTH_LABELS[(debug?.realMonth ?? 1) - 1]})</option>
                ${MONTH_LABELS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('')}
              </select>
            </label>
            <div class="pm-debug-group">
              <span class="pm-label">FILTER</span>
              <div class="pm-chips">${[0, 1, 2, 3].map((n) => `<button class="pm-chip" type="button" data-filter="${n}">${FILTER_LABELS[n]}</button>`).join('')}</div>
            </div>
            <button class="pm-btn pm-debug-exit" type="button" data-act="debug-exit">EXIT DEBUG MODE</button>
          </section>
        </div>
        <div class="pm-foot" hidden>
          <button class="pm-btn pm-back" type="button" data-act="back">BACK</button>
        </div>
        <div class="pm-hint outline-w"></div>
      </div>`;
    document.body.appendChild(el);

    this.panel = el.querySelector('.pm-panel');
    this.titleEl = el.querySelector('.pm-title');
    this.subEl = el.querySelector('.pm-sub');
    this.hintEl = el.querySelector('.pm-hint');
    this.footEl = el.querySelector('.pm-foot');
    this.keysEl = el.querySelector('.pm-keys');
    this.debugBtn = el.querySelector('[data-go="debug"]');
    this.resumeBtn = el.querySelector('[data-act="resume"]');
    this.restartBtn = el.querySelector('[data-act="restart"]');
    this.resumeBtn.addEventListener('click', () => this.hide());
    this.restartBtn.addEventListener('click', () => {
      if (this.restartBtn.hidden) return;
      this.hide();
      this.onRestart?.();
    });
    // another full-screen menu takes over: close this one without resuming, so the game stays paused into it
    const handOff = (fn) => { if (fn) { this.dismiss(false); fn(); } else this.hide(); };
    el.querySelector('[data-act="vehicle"]').addEventListener('click', () => handOff(this.onChangeVehicle));
    el.querySelector('[data-act="story"]').addEventListener('click', () => handOff(this.onStory));
    for (const b of el.querySelectorAll('[data-go]')) b.addEventListener('click', () => this.go(b.dataset.go));
    el.querySelector('[data-act="back"]').addEventListener('click', () => this.back());
    el.addEventListener('click', (e) => { if (e.target === el) this.hide(); }); // tap the backdrop = resume
    this.cameraBtn = el.querySelector('[data-act="camera"]');
    this.cameraBtn.addEventListener('click', () => {
      this.onCameraToggle?.();
      this.sync();
      this.scheduleSave();
    });
    this.kidsBtn = el.querySelector('[data-act="kids"]');
    this.kidsBtn.addEventListener('click', () => {
      this.onKidsToggle?.();
      this.sync();
      this.scheduleSave();
    });
    // the debug panel (main.js does the work: a perf mode or a month reloads the game)
    const dbg = this.debug;
    for (const b of el.querySelectorAll('[data-perf]')) b.addEventListener('click', () => {
      if (b.dataset.perf === dbg?.perf()) return;
      this.flushSave();
      dbg?.setPerf(b.dataset.perf);
    });
    for (const b of el.querySelectorAll('[data-tod]')) b.addEventListener('click', () => { dbg?.setTod(b.dataset.tod); this.sync(); });
    for (const b of el.querySelectorAll('[data-filter]')) b.addEventListener('click', () => { dbg?.setFilter(Number(b.dataset.filter)); this.sync(); });
    this.monthSelect = el.querySelector('[data-month]');
    this.monthSelect.addEventListener('change', () => {
      this.flushSave();
      dbg?.setMonth(Number(this.monthSelect.value));
    });
    el.querySelector('[data-act="debug-exit"]').addEventListener('click', () => {
      this.flushSave();
      dbg?.exit();
      this.sync(); // (the DEBUG list button hides, and the page goes back to the list)
      this.resumeBtn.focus({ preventScroll: true });
    });
    for (const range of el.querySelectorAll('.pm-range')) {
      range.addEventListener('input', () => this.setValue(range.dataset.set, Number(range.value) / 100));
      range.addEventListener('change', () => this.flushSave()); // (release / key step: save now)
    }

    this.apply();
    this.sync();
  }

  /** Push the volume settings to the audio engine. */
  apply() {
    const s = this.settings;
    this.audio?.setVolumes?.({ master: s.master, radio: s.radio, sfx: s.sfx });
  }

  /** Show the saved values on the sliders and labels, and the current camera view on its button. */
  sync() {
    for (const key of RANGE_KEYS) {
      const range = this.el.querySelector(`[data-set="${key}"]`);
      const val = this.el.querySelector(`[data-val="${key}"]`);
      const n = Math.round(this.settings[key] * 100);
      if (range && Number(range.value) !== n) range.value = String(n);
      if (val) val.textContent = pct(this.settings[key]);
    }
    const cam = this.getCameraMode?.() ?? this.settings.camera;
    if (cam !== this.settings.camera) this.settings = normalizeSettings({ ...this.settings, camera: cam });
    const label = cam === 'chase' ? 'CHASE CAM' : 'HELI';
    if (this.cameraBtn && this.cameraBtn.textContent !== label) this.cameraBtn.textContent = label;
    const kids = this.getKidsControl?.() ?? this.settings.kids;
    if (kids !== this.settings.kids) this.settings = normalizeSettings({ ...this.settings, kids });
    const kidsLabel = kids ? 'ON' : 'OFF';
    if (this.kidsBtn && this.kidsBtn.textContent !== kidsLabel) this.kidsBtn.textContent = kidsLabel;
    // debug mode: a DEBUG entry in the list, and its page showing what's in effect
    const dbg = this.debug, on = !!dbg?.isOn();
    this.debugBtn.hidden = !on;
    if (!on && this.page === 'debug') this.go('main');
    if (on) {
      const press = (sel, key, value) => { for (const b of this.el.querySelectorAll(sel)) b.setAttribute('aria-pressed', String(b.dataset[key] === String(value))); };
      press('[data-perf]', 'perf', dbg.perf());
      press('[data-tod]', 'tod', dbg.tod());
      press('[data-filter]', 'filter', dbg.filter());
      this.monthSelect.value = String(dbg.month());
    }
  }

  /**
   * Which controls the Controls page shows: a connected game controller first, then a touch screen, else the
   * keyboard (TouchControls sets input.touchDevice before the menu is built).
   */
  controlsKind() {
    if (this.hasGamepad?.()) return 'pad';
    return this.input?.touchDevice ? 'touch' : 'keys';
  }

  /** Fill the Controls page for the current platform (only rebuilt when that changes). */
  renderControls() {
    const kind = this.controlsKind();
    if (kind !== this._controlsKind) {
      this._controlsKind = kind;
      this.keysEl.innerHTML = CONTROL_SETS[kind].rows.map(([keys, what]) => `<div class="pm-key-row"><kbd>${keys}</kbd><span>${what}</span></div>`).join('');
    }
    if (this.page === 'controls') this.subEl.textContent = CONTROL_SETS[kind].label;
  }

  /** The line under the panel: how to resume (and go back) with what the player is holding. */
  syncHint() {
    const kind = this.controlsKind(), sub = this.page !== 'main';
    const text = kind === 'pad' ? (sub ? 'B TO GO BACK · START TO RESUME' : 'START TO RESUME')
      : kind === 'touch' ? 'TAP OUTSIDE TO RESUME'
      : ''; // (keyboard: no hint line; P still resumes and Backspace still goes back)
    if (this.hintEl.textContent !== text) this.hintEl.textContent = text;
    this.hintEl.hidden = !text;
  }

  /** gamepad.js: a controller came or went. The Controls page and the hint follow it while the menu is up. */
  padsChanged() {
    if (!this.open) return;
    this.renderControls();
    this.syncHint();
  }

  /** Show one page of the menu: the list (main), settings, controls or debug. */
  go(page) {
    if (!PAGE_TITLES[page] || (page === 'debug' && !this.debug?.isOn())) page = 'main';
    const from = this.page;
    this.page = page;
    this.panel.dataset.page = page;
    for (const p of this.panel.querySelectorAll('.pm-page')) p.hidden = p.dataset.page !== page;
    this.footEl.hidden = page === 'main';
    this.titleEl.textContent = PAGE_TITLES[page];
    this.subEl.textContent = page === 'main' ? 'CHICAGO STREETS' : '';
    this.subEl.hidden = page !== 'main' && page !== 'controls';
    if (page === 'controls') this.renderControls();
    this.syncHint();
    this.panel.scrollTop = 0;
    if (!this.open || page === from) return;
    // keyboard / controller focus: the page's first control, or back on the list button that opened the page
    const target = page === 'main' ? this.panel.querySelector(`[data-go="${from}"]`) : this.focusables()[0];
    (target && target.offsetParent !== null ? target : this.resumeBtn).focus({ preventScroll: true });
  }

  /** Back: from a page to the list; from the list, resume. */
  back() {
    if (this.page !== 'main') this.go('main');
    else this.hide();
  }

  /** One setting changed: clamp, apply live, refresh the readouts and save (debounced while dragging). */
  setValue(key, value) {
    const prev = this.settings;
    const next = normalizeSettings({ ...prev, [key]: value });
    if (next[key] === prev[key]) { this.sync(); return; }
    this.settings = next;
    this.apply();
    this.sync();
    this.scheduleSave();
  }

  /** Dragging a slider fires `input` many times a second; storage only needs a write when it settles. */
  scheduleSave() {
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => { this._saveT = null; saveSettings(this.settings); }, 150);
  }

  flushSave() {
    if (!this._saveT) return;
    clearTimeout(this._saveT);
    this._saveT = null;
    saveSettings(this.settings);
  }

  /** Keep the controls behind the modal out of the Tab order and the accessibility tree. */
  setHudInert(on) {
    const hud = document.getElementById('hud');
    if (hud) hud.inert = on;
  }

  focusables() {
    return [...(this.panel?.querySelectorAll(FOCUSABLE) ?? [])].filter((el) => !el.disabled && el.offsetParent !== null);
  }

  /** Keep keyboard focus inside the dialog: Tab / Shift+Tab cycle through its controls. */
  cycleFocus(back) {
    const list = this.focusables();
    if (!list.length) return;
    const i = list.indexOf(document.activeElement);
    const next = i < 0 ? (back ? list.length - 1 : 0) : (i + (back ? -1 : 1) + list.length) % list.length;
    list[next].focus({ preventScroll: true });
  }

  show() {
    if (this.open) return;
    // Restart is a mission action: it is hidden in Free Drive and anywhere no mission is running.
    this.restartBtn.hidden = !this.canRestart?.();
    this.go('main'); // (always opens on the list)
    this.open = true;
    this._prevFocus = document.activeElement;
    this.input.menu = true;
    this.input.intercept = (e) => this.key(e);
    this.sync();
    this.el.classList.add('show');
    this.setHudInert(true);
    this.onOpen?.(true);
    requestAnimationFrame(() => { if (this.open) this.resumeBtn.focus({ preventScroll: true }); });
  }

  /**
   * Close the menu without telling main.js to resume: used when another menu takes over (change vehicle),
   * so the game never unpauses between the two menus. `restoreFocus` returns focus where it was before.
   */
  dismiss(restoreFocus = true) {
    if (!this.open) return;
    this.flushSave();
    this.open = false;
    this.input.menu = false;
    this.input.intercept = null;
    this.el.classList.remove('show');
    this.setHudInert(false);
    const prev = this._prevFocus;
    this._prevFocus = null;
    if (restoreFocus && prev && prev.isConnected && prev !== document.body) prev.focus?.({ preventScroll: true });
    else if (this.el.contains(document.activeElement)) document.activeElement.blur();
  }

  hide() {
    if (!this.open) return;
    this.dismiss(true);
    this.onOpen?.(false);
  }

  toggle() {
    if (this.open) this.hide(); else this.show();
  }

  /** Game controller: up / down moves the focus, left / right changes a slider or select (on the list: moves too). */
  gamepadNav(dx, dy) {
    if (!this.open) return;
    if (!dy && this.page === 'main') dy = dx; // (the list wraps into two columns on a short landscape phone)
    if (dy) {
      const list = this.focusables();
      if (!list.length) return;
      const i = list.indexOf(document.activeElement);
      const next = i < 0 ? 0 : (i + dy + list.length) % list.length;
      list[next].focus({ preventScroll: true });
      return;
    }
    if (!dx) return;
    const el = document.activeElement;
    if (!el || !this.panel?.contains?.(el)) return;
    if (el.classList.contains('pm-range')) {
      const min = Number(el.min ?? 0), max = Number(el.max ?? 100);
      const next = Math.max(min, Math.min(max, Number(el.value) + dx * 5));
      if (next !== Number(el.value)) {
        el.value = String(next);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } else if (el.tagName === 'SELECT') {
      const n = el.options.length;
      const next = (el.selectedIndex + dx + n) % n;
      if (next !== el.selectedIndex) {
        el.selectedIndex = next;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  }

  /** Game controller: A presses the focused button. */
  gamepadConfirm() {
    if (!this.open) return;
    const el = document.activeElement;
    if (el && this.panel?.contains?.(el) && el.tagName === 'BUTTON' && !el.disabled) el.click();
  }

  /** Game controller: B goes back a page, or closes the pause menu from the list. */
  gamepadBack() {
    if (this.open) this.back();
  }

  /** Keys while open (returns true = consumed, nothing reaches the car or the other shortcuts). */
  key(e) {
    if (e.type !== 'keydown') return true;
    if (e.code === 'Escape') return false; // Esc belongs to the browser (exits fullscreen), never to pause
    if (e.code === 'KeyP') {
      e.preventDefault();
      if (!e.repeat) this.hide();
      return true;
    }
    if (e.code === 'Backspace') { // back a page (the list: nothing — P resumes)
      e.preventDefault();
      if (!e.repeat && this.page !== 'main') this.go('main');
      return true;
    }
    if (e.code === 'Tab') { // modal: Tab cycles inside the panel, never into the hidden HUD
      e.preventDefault();
      this.cycleFocus(e.shiftKey);
      return true;
    }
    const inPanel = !!e.target && !!this.panel?.contains?.(e.target);
    if (inPanel && NATIVE_KEYS.has(e.code)) return false; // let sliders and buttons use the key
    e.preventDefault();
    return true;
  }
}
