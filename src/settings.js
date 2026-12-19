// settings.js — player settings (master, radio and sound-effect volume, camera view, kids control), kept between
// visits through save.js under the `settings` key. Every value is clamped on load and on save, so a
// hand-edited or old record can never break the game. Old records without `radio`, `camera`, or with the
// removed `music`, shake or quality fields, load cleanly: missing volumes default to 100%, the camera to
// the helicopter chase, and removed fields are ignored.
import { load, save } from './save.js';

export const CAMERA_MODES = Object.freeze(['heli', 'chase']); // high helicopter chase · low chase camera
export const DEFAULTS = Object.freeze({ master: 1, radio: 1, sfx: 1, camera: 'heli', kids: false });

const clamp01 = (v, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : fallback;
};

/** A clean settings object: missing or bad values fall back to the defaults. */
export function normalizeSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    master: clamp01(s.master, DEFAULTS.master),
    radio: clamp01(s.radio, DEFAULTS.radio),
    sfx: clamp01(s.sfx, DEFAULTS.sfx),
    camera: CAMERA_MODES.includes(s.camera) ? s.camera : DEFAULTS.camera,
    kids: s.kids === true,
  };
}

/** The saved settings, or the defaults when there are none (or storage is unavailable). */
export function loadSettings() {
  try {
    return normalizeSettings(load('settings', null));
  } catch {
    return { ...DEFAULTS };
  }
}

/** Save a clean copy of `settings` and return it. */
export function saveSettings(settings) {
  const clean = normalizeSettings(settings);
  try { save('settings', clean); } catch { /* private mode: this session only */ }
  return clean;
}
