// pause-menu.js — the pause overlay: resume, restart (mission modes only), change vehicle, and the
// player's volume settings, with a controls reference that matches the platform. Opening it pauses the
// game loop and sound through main.js's onOpen callback (syncPause). P is the pause key; Esc is left to
// the browser, which uses it to exit fullscreen.
import { loadSettings, normalizeSettings, saveSettings } from './settings.js';

const RANGE_KEYS = ['master', 'radio', 'sfx'];
const LABELS = { master: 'MASTER VOLUME', radio: 'RADIO', sfx: 'SOUND EFFECTS' };
const KEYBOARD_CONTROLS = [
  ['W A S D / ARROWS', 'Drive'],
  ['SPACE', 'Handbrake'],
  ['N', 'NOS (race)'],
  ['R', 'Radio'],
  ['H', 'Horn / Siren'],
  ['M', 'Change vehicle'],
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
  ['TOP-RIGHT ICONS', 'Car: change vehicle · radio: next station · camera: switch view'],
  ['MAP', 'Tap the radar to view the map'],
  ['PAUSE ICON', 'Top left: open this menu'],
];
// keys a focused button or slider inside the panel may use natively (Tab is trapped by the menu)
const NATIVE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Enter', 'NumpadEnter', 'Space']);
const FOCUSABLE = 'button, input, [href], [tabindex]:not([tabindex="-1"])';
const pct = (v) => `${Math.round(v * 100)}%`;

// Judder hunting on a phone (2026-12-20): a performance test mode, kept on the device and applied by reloading
// (main.js reads it at start; works in the home-screen app, where there's no address bar for ?shadows=0 / ?occlusion=0).
const PERF_KEY = 'cs-perf-test';
const PERF_MODES = ['', 'noocc', 'shadows', 'short'];
const PERF_LABELS = { '': 'NORMAL', noocc: 'NO OCCLUSION', shadows: 'NO SHADOWS', short: 'SHORT SHADOWS' };
/** The saved test mode: '' (normal), 'noocc' (everything behind the buildings drawn again: occlusion.js off),
 *  'shadows' (sun shadows off) or 'short' (a 120 m shadow box, not 190 m). (BIG SQUARES, 800 m, juddered at once on
 *  the iPhone; SMALL SQUARES, 200 m, helped and became the phone default.) */
export function perfTestMode() {
  try {
    const m = localStorage.getItem(PERF_KEY) ?? '';
    return PERF_MODES.includes(m) ? m : '';
  } catch {
    return '';
  }
}
export const perfTestLabel = (m = perfTestMode()) => PERF_LABELS[m];

export class PauseMenu {
  /**
   * @param {{ input: import('./input.js').Input, audio?: { setVolumes?: Function },
   *   canRestart?: () => boolean, onOpen?: (open: boolean) => void,
   *   onRestart?: () => void, onChangeVehicle?: () => void,
   *   getCameraMode?: () => string, onCameraToggle?: () => void,
   *   getKidsControl?: () => boolean, onKidsToggle?: () => void }} deps
   */
  constructor({ input, audio, canRestart, onOpen, onRestart, onChangeVehicle, getCameraMode, onCameraToggle, getKidsControl, onKidsToggle } = {}) {
    Object.assign(this, { input, audio, canRestart, onOpen, onRestart, onChangeVehicle, getCameraMode, onCameraToggle, getKidsControl, onKidsToggle });
    this.settings = loadSettings();
    this.open = false;
    this._saveT = null;
    this._prevFocus = null;

    // Keyboard on desktop; thumb gestures and HUD buttons on a phone / tablet (TouchControls sets input.touchDevice first).
    const touch = !!input?.touchDevice;
    const controls = touch ? TOUCH_CONTROLS : KEYBOARD_CONTROLS;
    const hint = touch ? 'TAP RESUME OR OUTSIDE TO GO BACK' : 'P TO RESUME';

    const el = (this.el = document.createElement('div'));
    el.id = 'pause-menu';
    el.innerHTML = `
      <div class="pm-panel" role="dialog" aria-modal="true" aria-labelledby="pm-title">
        <div class="pm-head">
          <div class="pm-title outline-y" id="pm-title">PAUSED</div>
          <div class="pm-sub outline-w">CHICAGO STREETS</div>
        </div>
        <div class="pm-actions">
          <button class="pm-btn pm-primary" type="button" data-act="resume">RESUME</button>
          <button class="pm-btn" type="button" data-act="restart" hidden>RESTART</button>
          <button class="pm-btn" type="button" data-act="vehicle">CHANGE VEHICLE</button>
        </div>
        <div class="pm-grid">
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
            ${touch ? `<div class="pm-row pm-camera-row">
              <span class="pm-label">PERF TEST · RELOADS</span>
              <button class="pm-btn pm-perf-btn" type="button" data-act="perf" aria-label="Performance test mode">${perfTestLabel()}</button>
            </div>` : ''}
          </section>
          <section class="pm-section">
            <div class="pm-keys">
              ${controls.map(([keys, what]) => `<div class="pm-key-row"><kbd>${keys}</kbd><span>${what}</span></div>`).join('')}
            </div>
          </section>
        </div>
        <div class="pm-hint outline-w">${hint}</div>
      </div>`;
    document.body.appendChild(el);

    this.panel = el.querySelector('.pm-panel');
    this.resumeBtn = el.querySelector('[data-act="resume"]');
    this.restartBtn = el.querySelector('[data-act="restart"]');
    this.resumeBtn.addEventListener('click', () => this.hide());
    this.restartBtn.addEventListener('click', () => {
      if (this.restartBtn.hidden) return;
      this.hide();
      this.onRestart?.();
    });
    el.querySelector('[data-act="vehicle"]').addEventListener('click', () => {
      if (this.onChangeVehicle) { this.dismiss(false); this.onChangeVehicle(); } // (the car screen takes over; the game stays paused)
      else this.hide();
    });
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
    el.querySelector('[data-act="perf"]')?.addEventListener('click', () => {
      const next = PERF_MODES[(PERF_MODES.indexOf(perfTestMode()) + 1) % PERF_MODES.length];
      try { localStorage.setItem(PERF_KEY, next); } catch { return; }
      this.flushSave();
      location.reload(); // (the shadow pass and the map squares are set up at start)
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

  /** Keys while open (returns true = consumed, nothing reaches the car or the other shortcuts). */
  key(e) {
    if (e.type !== 'keydown') return true;
    if (e.code === 'Escape') return false; // Esc belongs to the browser (exits fullscreen), never to pause
    if (e.code === 'KeyP') {
      e.preventDefault();
      if (!e.repeat) this.hide();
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
