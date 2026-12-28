// time-of-day.js — real-time Chicago day/night. The sun follows its true path over the Loop for the
// current America/Chicago date and time; sky, fog, ambient and sun/moon light blend between four looks
// (Dawn, Noon, Dusk, Night) by the sun's elevation, and one shared night level lights windows, lamps,
// the theatre marquee and car lights. No per-lamp lights and no shader recompiles: only uniforms move.
//
// Preview: T cycles Live → Dawn → Noon → Dusk → Night; 1–4 jump straight to one; 0 returns to live.
// Switching runs a quick time-lapse forward to the new time instead of snapping.
import * as THREE from 'three';
import { nightLevel, lampLevels, nightOnly } from './materials.js';

const LAT = 41.8858, LON = -87.6263, TZ = 'America/Chicago';
const DEG = Math.PI / 180;
const HOUR = 3600e3;

/** Sun elevation / azimuth (radians; azimuth clockwise from north) over the Loop at UTC time `ms`. */
export function solarPosition(ms) {
  const d = ms / 86400e3 + 2440587.5 - 2451545.0; // days since J2000
  const g = (357.529 + 0.98560028 * d) * DEG; // mean anomaly
  const q = 280.459 + 0.98564736 * d; // mean longitude (deg)
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG; // ecliptic longitude
  const e = (23.439 - 0.00000036 * d) * DEG; // obliquity
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (((18.697374558 + 24.06570982441908 * d) % 24) + 24) % 24; // hours
  const H = (gmst * 15 + LON) * DEG - ra; // local hour angle
  const lat = LAT * DEG;
  const el = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(lat) - Math.sin(lat) * Math.cos(H));
  return { el, az: (az + 2 * Math.PI) % (2 * Math.PI) };
}

// --- Chicago wall clock -----------------------------------------------------------------------------
const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
});
function wall(ms) {
  const o = {};
  for (const p of fmt.formatToParts(ms)) if (p.type !== 'literal') o[p.type] = +p.value;
  return o;
}
/** UTC ms of local hour `h` (fractional) on the Chicago calendar day containing `ms`. */
function chicagoDayAt(ms, h) {
  const w = wall(ms);
  const offset = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - Math.floor(ms / 1000) * 1000;
  return Date.UTC(w.year, w.month - 1, w.day) + h * HOUR - offset;
}
/** Today's calendar date in Chicago: { year, month (1–12), day }. */
export function chicagoDate(ms = Date.now()) {
  const w = wall(ms);
  return { year: w.year, month: w.month, day: w.day };
}
function clockLabel(ms) {
  const w = wall(ms), h = w.hour % 12 || 12;
  return `${h}:${String(w.minute).padStart(2, '0')} ${w.hour < 12 ? 'AM' : 'PM'}`;
}
/** The Chicago wall-clock hour (fractional, 0–24) at `ms`. */
export function chicagoHour(ms = Date.now()) {
  const w = wall(ms);
  return w.hour + w.minute / 60 + w.second / 3600;
}
// the time being shown in game (the live Chicago time, or a preview time from T / 1–4)
let shownMs = null;
/** UTC ms of the in-game time currently shown (falls back to live time before the first update). */
export function gameTimeMs() {
  return shownMs ?? Date.now();
}
/** The in-game Chicago wall-clock time as HH:MM (not the player's device clock). */
export function chicagoTimeLabel(ms = gameTimeMs()) {
  const w = wall(ms);
  return `${String(w.hour).padStart(2, '0')}:${String(w.minute).padStart(2, '0')}`;
}

// --- the four looks (calibrated against the CJS2 daylight palette for Noon) --------------------------
const LOOKS = {
  noon: { hemiSky: '#d5d8ff', hemiGround: '#b9a9c4', hemi: 1.41, sun: '#fffee6', sunI: 2.2, fog: '#dcd5ec', near: 380, far: 2000, horizon: '#e4dcef', zenith: '#a9b0e6' },
  dawn: { hemiSky: '#f1c6c4', hemiGround: '#a28ab4', hemi: 1.27, sun: '#ffc489', sunI: 1.8, fog: '#f0cbbd', near: 280, far: 1600, horizon: '#f8caa6', zenith: '#a2a7e0' },
  dusk: { hemiSky: '#c39ad8', hemiGround: '#7f5f96', hemi: 1.15, sun: '#ff9d5c', sunI: 1.6, fog: '#cfa1c4', near: 230, far: 1350, horizon: '#ffae7e', zenith: '#6b5cb1' },
  night: { hemiSky: '#5a6cc8', hemiGround: '#3a3a6e', hemi: 1.55, sun: '#b4c6ff', sunI: 1.05, fog: '#2f3a78', near: 170, far: 1150, horizon: '#46529a', zenith: '#1a2148' },
};
// The exposure (the renderer runs without tone mapping, so it's the lights): a touch under the CJS2 calibration so lit
// snow stays off-white instead of blowing out, and the fill under that again, so shade on the snow is a soft blue-grey
// and the wet asphalt a darker charcoal. (Lamps, lit windows and signs are emissive: they keep their full glow.)
const EXPOSURE = 0.9, FILL = 0.88;
const COLOR_KEYS = ['hemiSky', 'hemiGround', 'sun', 'fog', 'horizon', 'zenith'];
const NUM_KEYS = ['hemi', 'sunI', 'near', 'far'];
for (const look of Object.values(LOOKS)) for (const k of COLOR_KEYS) look[k] = new THREE.Color(look[k]);

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Blend the looks for a sun elevation (degrees); `morning` picks Dawn vs Dusk for the golden hour. */
function lookFor(elDeg, morning, out) {
  const golden = morning ? LOOKS.dawn : LOOKS.dusk;
  const [other, t] = elDeg >= 4 ? [LOOKS.noon, smooth(4, 26, elDeg)] : [LOOKS.night, smooth(-1, -10, elDeg)];
  for (const k of COLOR_KEYS) (out[k] ??= new THREE.Color()).copy(golden[k]).lerp(other[k], t);
  for (const k of NUM_KEYS) out[k] = golden[k] + (other[k] - golden[k]) * t;
  return out;
}

const MODES = ['live', 'dawn', 'noon', 'dusk', 'night'];
// direction towards a light at azimuth `az` / elevation `el` (x east, y up, z south)
const towards = (az, el, out = new THREE.Vector3()) => out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
const MOON = towards(155 * DEG, 52 * DEG); // moonlight from the south-south-east, 52° up

export class TimeOfDay {
  /** @param {{scene: THREE.Scene, hemi: THREE.HemisphereLight, sun: THREE.DirectionalLight, sky: THREE.Mesh}} o */
  constructor({ scene, hemi, sun, sky }) {
    Object.assign(this, { scene, hemi, sun, sky });
    this.mode = 'live';
    this.vt = Date.now(); // the time being shown (UTC ms)
    this.anim = null; // { from, to, t } while time-lapsing to a new mode
    this.lightDir = new THREE.Vector3(); // direction *towards* the sun / moon (for the shadow camera)
    this.dirVersion = 0; // bumps when lightDir moves enough to re-aim the shadow camera
    this.night = 0;
    this.label = '';
    this._look = {};
    this._dir = new THREE.Vector3();
    this._sunDir = new THREE.Vector3();
    this.update(0);
  }

  /** UTC ms of a preset on the Chicago day containing `ms` (dawn / dusk follow the real sunrise / sunset). */
  presetTime(mode, ms) {
    const t0 = chicagoDayAt(ms, 0);
    if (mode === 'night') return t0 + 22.5 * HOUR;
    let rise = null, set = null, noon = t0 + 12 * HOUR, best = -Infinity, prev = solarPosition(t0).el;
    for (let m = 2; m <= 24 * 60; m += 2) {
      const t = t0 + m * 60e3, el = solarPosition(t).el;
      if (prev <= 0 && el > 0 && rise === null) rise = t;
      if (prev > 0 && el <= 0) set = t;
      if (el > best) { best = el; noon = t; }
      prev = el;
    }
    if (mode === 'noon') return noon;
    if (mode === 'dawn') return (rise ?? t0 + 7 * HOUR) + 20 * 60e3; // sun ~3° up: warm gold
    return (set ?? t0 + 17 * HOUR) + 8 * 60e3; // just after sunset: amber / violet, lamps coming on
  }

  /** Switch mode with a short forward time-lapse. */
  set(mode) {
    if (!MODES.includes(mode)) return;
    this.mode = mode;
    const now = Date.now();
    let to = mode === 'live' ? now : this.presetTime(mode, this.vt);
    while (to < this.vt - 60e3) to += 24 * HOUR; // always run forward through the day
    if (to - this.vt > 24 * HOUR) to -= 24 * HOUR;
    this.anim = { from: this.vt, to, t: 0 };
  }

  cycle() {
    this.set(MODES[(MODES.indexOf(this.mode) + 1) % MODES.length]);
  }

  update(dt) {
    // --- the time being shown ---
    if (this.anim) {
      this.anim.t = Math.min(1, this.anim.t + dt / 1.6);
      const k = this.anim.t, e = k * k * (3 - 2 * k);
      this.vt = this.anim.from + (this.anim.to - this.anim.from) * e;
      if (this.anim.t >= 1) {
        this.anim = null;
        if (this.mode === 'live') this.vt = Date.now();
      }
    } else if (this.mode === 'live') this.vt = Date.now();

    const { el, az } = solarPosition(this.vt);
    const elDeg = el / DEG;
    const morning = az < Math.PI; // sun in the eastern half of the sky
    const L = lookFor(elDeg, morning, this._look);

    // --- light direction: the real sun (kept ≥ 14° up so shadows stay readable), handing over to the moon ---
    const sel = Math.max(el, 14 * DEG);
    towards(az, sel, this._sunDir);
    this._dir.copy(this._sunDir).lerp(MOON, smooth(1, -8, elDeg)).normalize();
    if (this.anim || this._dir.angleTo(this.lightDir) > 0.002 || this.dirVersion === 0) {
      this.lightDir.copy(this._dir); // re-aim in small steps only (each re-aim nudges shadow texels)
      this.dirVersion++;
    }

    // --- lights, sky, fog ---
    this.hemi.color.copy(L.hemiSky);
    this.hemi.groundColor.copy(L.hemiGround);
    this.hemi.intensity = L.hemi * EXPOSURE * FILL;
    this.sun.color.copy(L.sun);
    this.sun.intensity = L.sunI * EXPOSURE;
    const fog = this.scene.fog;
    fog.color.copy(L.fog);
    fog.near = L.near;
    fog.far = L.far;
    this.scene.background.copy(L.fog);
    const u = this.sky.material.uniforms;
    u.horizon.value.copy(L.horizon);
    u.zenith.value.copy(L.zenith);

    // --- the night level: windows, lamps, light pools, car lights ---
    this.night = smooth(2, -6, elDeg);
    nightLevel.value = this.night;
    const lamps = Math.min(1, this.night * 1.6);
    lampLevels.head.value = lamps;
    lampLevels.tail.value = lamps * 0.85;
    for (const m of nightOnly) m.visible = this.night > 0.01;

    this.label = `${this.mode === 'live' ? 'LIVE' : this.mode.toUpperCase()} · ${clockLabel(this.vt)}`;
    shownMs = this.vt; // the in-game clock other UI (the Story Mode phone) reads
    this.hour = chicagoHour(this.vt); // the Chicago hour being shown (water-taxi service follows it)
  }
}
