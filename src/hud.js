// hud.js — minimalist retro HUD in the CJS2 style (rounded white/yellow type with a purple
// outline): location banner, speedometer + speed bar, rotating radar, FPS.
import { distToL } from './mapData.js';
import { canFullscreen, isAppMode, toggleFullscreen } from './fullscreen.js';

const RADAR_PX = 190; // CSS px
const RADAR_RANGE = 170; // world units from centre to edge
const RADAR_RES = 0.5; // px per metre in the pre-rendered map
const ROUTE_PAD = 380; // m of map kept round the street race's course: three Loop blocks out from its checkpoints
const STATION_BLUE = '#2f6cf0'; // the fire engine's firehouses on the maps
const COP_RED = '#ff2f38', COP_BLUE = '#3a6dff'; // a street race's squad cars, flashing on the maps
// the city's own events on the maps (main.js cityEvents): small, quiet marks under the mission's blips — a
// triangle for something stood in the road (road works, a crash, a breakdown, a garbage truck), a dot for an emergency vehicle
// or a fire (flashing in its lights' colours), a square for a crane's pipe drop, a flatbed's spilled load or a lifting bridge
const EVENT_MARK = {
  works: { shape: 'tri', fill: '#f07018' },
  crash: { shape: 'tri', fill: '#ffb02e' },
  breakdown: { shape: 'tri', fill: '#ffe066' },
  garbage: { shape: 'tri', fill: '#8fd16a' },
  recovery: { shape: 'tri', fill: '#f0b52a' },
  fire: { shape: 'dot', fill: '#ff5a1f', alt: '#ffd23f' },
  engine: { shape: 'dot', fill: '#d8262f', alt: '#ffffff' },
  ambulance: { shape: 'dot', fill: '#ffffff', alt: '#ff2f38' },
  medical: { shape: 'dot', fill: '#ffffff', alt: '#ff2f38' },
  chase: { shape: 'dot', fill: COP_RED, alt: COP_BLUE },
  stop: { shape: 'dot', fill: COP_BLUE, alt: COP_RED },
  pipes: { shape: 'sq', fill: '#f0b52a' },
  block: { shape: 'sq', fill: '#b9b5c0' }, // the concrete block a crane drops
  spill: { shape: 'sq', fill: '#e2574c' },
  bridge: { shape: 'sq', fill: '#39d6ff' },
  // a river bridge wave: amber flashing before it lifts, red flashing while it moves, cyan once it stands
  // open (so an active flotilla walks down the river on the maps)
  bridgeWarn: { shape: 'sq', fill: '#ffd23f', alt: '#ff2f38' },
  bridgeLift: { shape: 'sq', fill: '#ff2f38', alt: '#ffffff' },
  bridgeOpen: { shape: 'sq', fill: '#39d6ff' },
};
/** One event mark centred on (x, y), `r` across from its middle, outlined `lw` wide (upright on the canvas). */
function eventMark(g, kind, x, y, r, lw, flash) {
  const st = EVENT_MARK[kind];
  if (!st) return;
  g.beginPath();
  if (st.shape === 'tri') {
    g.moveTo(x, y - r);
    g.lineTo(x + r * 0.95, y + r * 0.7);
    g.lineTo(x - r * 0.95, y + r * 0.7);
    g.closePath();
  } else if (st.shape === 'sq') g.rect(x - r * 0.72, y - r * 0.72, r * 1.44, r * 1.44);
  else g.arc(x, y, r * 0.8, 0, Math.PI * 2);
  g.fillStyle = st.alt && flash ? st.alt : st.fill;
  g.strokeStyle = '#2a1f4a';
  g.lineWidth = lw;
  g.globalAlpha = 0.92;
  g.fill();
  g.stroke();
  g.globalAlpha = 1;
}
/** A checkered target disc centred on (x, y), radius `R`: a 4×4 checker pattern clipped to a circle.
 *  `on` flashes the white checkers gold when active (same colour flash as the other mission blips). */
function finishCheckers(g, x, y, R, lw, active, on, alpha) {
  g.save();
  g.globalAlpha = alpha;
  g.save();
  g.beginPath();
  g.arc(x, y, R, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = '#1d1d24';
  g.fillRect(x - R, y - R, R * 2, R * 2);
  g.fillStyle = active && on ? '#ffe14a' : '#f4f4f0';
  const q = (R * 2) / 4;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2 === 0) g.fillRect(x - R + i * q, y - R + j * q, q, q);
  g.restore();
  g.beginPath();
  g.arc(x, y, R, 0, Math.PI * 2);
  g.lineWidth = lw;
  g.strokeStyle = active ? (on ? '#ffe14a' : '#ffffff') : 'rgba(220,220,228,0.85)';
  g.stroke();
  g.restore();
}
/** The mission target's blip colour (pulsing between two): suspect red / blue · fire orange / yellow · station white / red … */
function targetColor(kind, pulse) {
  const on = pulse > 0.5;
  switch (kind) {
    case 'fire': return on ? '#ff7a1a' : '#ffd23f';
    case 'water': return on ? '#39d6ff' : '#ffffff';
    case 'station': return on ? '#ffffff' : '#ff3b4a';
    case 'finish': return on ? '#ffe14a' : '#1d1d24';
    case 'checkpoint': return on ? '#39d6ff' : '#ffffff';
    case 'medical': return on ? '#ff3b4a' : '#ffffff';
    case 'hospital': return on ? '#2a5ac8' : '#ffffff';
    case 'fare': return on ? '#ffd23f' : '#1d1d24';
    case 'dropoff': return on ? '#3ddc84' : '#ffffff';
    case 'sight': return on ? '#ff4fd8' : '#ffffff';
    case 'depot': return on ? '#ffd84a' : '#7a1f2b';
    default: return on ? '#ff3b4a' : '#3a7dff';
  }
}
// labels on the big map (world x, z): districts, water, a few landmarks
// the NOS button: the word NOS lettered like "STREETS" on the splash and the icon — chunky italic red brush
// letters with torn edges, a black outline, a dark-red 3D drop and speed lines trailing off to the left
const NOS_GLYPHS = [
  'M0 60V0h16l18 34V0h16v60H34L16 26v34z', // N
  'M68 0h32l10 10v40l-10 10H68l-10-10V10zM75 15v30h18V15z', // O (a hole)
  'M126 0h42v14h-32v9h24l8 8v21l-8 8h-42V46h34v-9h-26l-8-8V8z', // S
].join('');
const NOS_SVG = `<svg viewBox="-70 -14 252 92" width="100%" height="100%" aria-hidden="true">
  <defs>
    <filter id="nos-torn" x="-10%" y="-20%" width="120%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.9 0.06" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="5" xChannelSelector="R" yChannelSelector="G"/></filter>
    <linearGradient id="nos-red" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5a3c"/><stop offset="1" stop-color="#d81f1a"/></linearGradient>
  </defs>
  <g transform="skewX(-14)" filter="url(#nos-torn)">
    <g fill="#e2271f" stroke="#140708" stroke-width="3" stroke-linejoin="round"><path d="M-62 17h50l-3 6h-50z"/><path d="M-58 29h46l-3 6h-46z"/><path d="M-54 41h42l-3 6h-42z"/></g>
    <path d="${NOS_GLYPHS}" fill="#140708" fill-rule="evenodd" transform="translate(6 7)" stroke="#140708" stroke-width="7" stroke-linejoin="round"/>
    <path d="${NOS_GLYPHS}" fill="#7d1610" fill-rule="evenodd" transform="translate(4 4.5)"/>
    <path d="${NOS_GLYPHS}" fill="url(#nos-red)" fill-rule="evenodd" stroke="#140708" stroke-width="4.5" stroke-linejoin="round" paint-order="stroke"/>
  </g>
</svg>`;

const MAP_LABELS = [
  ['THE LOOP', -310, 520, 1], ['RIVER NORTH', -330, -800, 1], ['STREETERVILLE', 560, -980, 1], ['GOLD COAST', -60, -1720, 1],
  ['GRANT PARK', 600, 760, 1], ['WEST LOOP', -960, 250, 1], ['SOUTH LOOP', -250, 1640, 1], ['NAVY PIER', 1560, -560, 0],
  ['MUSEUM CAMPUS', 960, 1700, 0], ['NORTHERLY ISLAND', 1625, 1940, 0],
  ['LAKE MICHIGAN', 1500, 300, 2], ['CHICAGO RIVER', -150, -255, 2],
];

export class HUD {
  constructor(map) {
    this.map = map;
    const root = document.createElement('div');
    root.id = 'hud';
    root.innerHTML = `
      <div class="hud-loc">
        <div class="hud-area outline-y"></div>
        <div class="hud-street outline-w"></div>
      </div>
      <div class="hud-tr">
        <div class="hud-fps outline-w">-- FPS</div>
        <div class="hud-clock outline-w"></div>
        <div class="hud-pills">
        <button class="hud-pause" type="button" title="Pause (P)" aria-label="Pause"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="4" width="5" height="16" rx="1.6" fill="#ffd84a"/><rect x="14" y="4" width="5" height="16" rx="1.6" fill="#ffd84a"/></svg><span class="hud-pause-label">PAUSE · P</span></button>
        <button class="hud-mode" type="button" title="Choose a car (M)" aria-label="Choose a car"><svg class="hud-mode-icon" viewBox="0 0 34 22" aria-hidden="true"><path fill="#ffd84a" d="M2.5 14.6v-3.4c0-1 .7-1.8 1.6-2l3.7-.9 3.3-4c.5-.6 1.2-.9 1.9-.9h8.2c.8 0 1.5.4 2 1l2.9 3.8 3.4.7c1.1.2 1.9 1.1 1.9 2.2v3.5c0 .7-.5 1.2-1.2 1.2H3.7c-.7 0-1.2-.5-1.2-1.2Z"/><path fill="#4a2d7d" d="M13.6 5.6 11.4 8.4h5.6V5.6Zm5.1 0v2.8h6.1l-2.1-2.8Z"/><circle cx="9.2" cy="15.6" r="3.4" fill="#2a1f4a"/><circle cx="25.2" cy="15.6" r="3.4" fill="#2a1f4a"/><circle cx="9.2" cy="15.6" r="1.3" fill="#ffd84a"/><circle cx="25.2" cy="15.6" r="1.3" fill="#ffd84a"/></svg><span class="hud-mode-label"></span><span class="hud-mode-short">CARS</span></button>
        <button class="hud-story" type="button" title="Story Mode" aria-label="Story Mode"><svg viewBox="0 0 24 20" aria-hidden="true"><path fill="#ffd84a" stroke="#2a1f4a" stroke-width="1.6" stroke-linejoin="round" d="M2.5 3.5c3-1 6.3-.8 9.5.8 3.2-1.6 6.5-1.8 9.5-.8v13c-3-1-6.3-.8-9.5.8-3.2-1.6-6.5-1.8-9.5-.8Z"/><path fill="none" stroke="#2a1f4a" stroke-width="1.5" d="M12 4.3v13"/><path fill="none" stroke="#4a2d7d" stroke-width="1.2" stroke-linecap="round" d="M5 7.2c1.6-.2 3.2 0 4.7.6M5 10.2c1.6-.2 3.2 0 4.7.6M14.3 7.8c1.5-.6 3.1-.8 4.7-.6M14.3 10.8c1.5-.6 3.1-.8 4.7-.6"/></svg><span class="hud-story-label">STORY</span></button>
        <button class="hud-radio" type="button" title="Radio: next station (R)" aria-label="Next radio station"><svg viewBox="0 0 28 22" aria-hidden="true"><path fill="#ffd84a" d="M4 7.5h20c1.4 0 2.5 1.1 2.5 2.5v8c0 1.4-1.1 2.5-2.5 2.5H4c-1.4 0-2.5-1.1-2.5-2.5v-8C1.5 8.6 2.6 7.5 4 7.5Z"/><path fill="none" stroke="#ffd84a" stroke-width="1.8" stroke-linecap="round" d="M6 7 20 1.8"/><circle cx="19.5" cy="14" r="3.6" fill="#2a1f4a"/><circle cx="19.5" cy="14" r="1.3" fill="#ffd84a"/><path fill="#2a1f4a" d="M5 11h8v1.6H5zm0 3.2h8v1.6H5z"/></svg><span class="hud-radio-label">RADIO · R</span><span class="hud-radio-short">RADIO</span></button>
        <button class="hud-camera" type="button" title="Switch camera (C)" aria-label="Switch camera"><svg viewBox="0 0 28 22" aria-hidden="true"><path fill="#ffd84a" d="M2 7c0-1.1.9-2 2-2h11c1.1 0 2 .9 2 2v8c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2Z"/><path fill="#ffd84a" d="M18.5 10.4 24.8 6.9c.8-.4 1.7.2 1.7 1.1v6c0 .9-.9 1.5-1.7 1.1L18.5 11.6Z"/><circle cx="8" cy="11" r="2.7" fill="#2a1f4a"/><circle cx="8" cy="11" r="1.1" fill="#ffd84a"/></svg></button>
        <div class="hud-audio outline-w"></div>
        </div>
      </div>
      <div class="hud-radar" title="View map (Tab)"><canvas></canvas><canvas class="hud-rim-flag"></canvas><div class="hud-radar-pin"></div></div>
      <div class="hud-bigmap"><div class="hud-bigmap-frame"><canvas></canvas><div class="hud-bigmap-where outline-w"></div><div class="hud-bigmap-hint outline-w"></div></div></div>
      <div class="hud-routemap"><div class="hud-routemap-frame"><canvas></canvas><div class="hud-routemap-title outline-y"></div><div class="hud-routemap-legend outline-w"></div></div></div>
      <div class="hud-speedo">
        <div class="hud-speed"><span class="hud-speed-num outline-w">0</span><span class="hud-speed-unit outline-y">MPH</span></div>
        <div class="hud-bar"><div class="hud-bar-fill"></div></div>
        <div class="hud-gear outline-y">D</div>
      </div>
      <button class="hud-fullscreen" type="button" title="Fullscreen" aria-label="Fullscreen"><svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="17" fill="#ffd84a"/><g fill="#4a2d7d"><g class="fs-out"><path d="M13 13h10L13 23z"/><path d="M31 31H21l10-10z"/></g><g class="fs-in"><path d="M21 21 21 11 11 21z"/><path d="M23 23 23 33 33 23z"/></g></g></svg></button>
      <div class="hud-toast outline-w"></div>
      <div class="hud-card"><div class="hud-card-stars outline-y"></div><div class="hud-card-lines outline-w"></div><div class="hud-card-receipt"></div><div class="hud-card-result"><div class="hud-result-head"></div><div class="hud-result-rank"></div><div class="hud-result-streak"></div><div class="hud-result-standings"></div></div></div>
      <div class="hud-mission"><span class="hud-mission-heart"><svg viewBox="0 0 32 28" aria-hidden="true"><path d="M16 26.5 3.6 14.2C.4 11 .5 5.8 3.8 2.9c3-2.6 7.5-2.2 10.2.8L16 5.9l2-2.2c2.7-3 7.2-3.4 10.2-.8 3.3 2.9 3.4 8.1.2 11.3z" fill="#ff4a5a" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"/></svg></span><span class="hud-mission-timer outline-w"></span><span class="hud-mission-meter"><i></i><b class="outline-w"></b></span><span class="hud-mission-tank outline-y"></span></div>
      <button class="hud-nos" type="button" aria-label="NOS">${NOS_SVG}</button>
      <div class="hud-help"><span>WASD / ARROWS drive</span> · <span>SPACE handbrake</span> · <span>N NOS (race)</span> · <span>R radio</span> · <span>H horn/siren</span> · <span>M cars</span> · <span>C camera</span> · <span>TAB view map</span> · <span>P pause</span></div>
      <a class="hud-attrib" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">Map data © OpenStreetMap contributors</a>
    `;
    document.body.appendChild(root);
    this.el = {
      area: root.querySelector('.hud-area'),
      street: root.querySelector('.hud-street'),
      fps: root.querySelector('.hud-fps'),
      clock: root.querySelector('.hud-clock'),
      mode: root.querySelector('.hud-mode'),
      story: root.querySelector('.hud-story'),
      radio: root.querySelector('.hud-radio'),
      pause: root.querySelector('.hud-pause'),
      camera: root.querySelector('.hud-camera'),
      audio: root.querySelector('.hud-audio'),
      pin: root.querySelector('.hud-radar-pin'),
      finishFlag: root.querySelector('.hud-rim-flag'),
      mission: root.querySelector('.hud-mission'),
      missionTimer: root.querySelector('.hud-mission-timer'),
      missionTank: root.querySelector('.hud-mission-tank'),
      missionHeart: root.querySelector('.hud-mission-heart'),
      missionMeter: root.querySelector('.hud-mission-meter'),
      missionMeterFill: root.querySelector('.hud-mission-meter i'),
      missionMeterLabel: root.querySelector('.hud-mission-meter b'),
      nos: root.querySelector('.hud-nos'),
      fullscreen: root.querySelector('.hud-fullscreen'),
      toast: root.querySelector('.hud-toast'),
      card: root.querySelector('.hud-card'),
      cardStars: root.querySelector('.hud-card-stars'),
      cardLines: root.querySelector('.hud-card-lines'),
      cardReceipt: root.querySelector('.hud-card-receipt'),
      resultHead: root.querySelector('.hud-result-head'),
      resultRank: root.querySelector('.hud-result-rank'),
      resultStreak: root.querySelector('.hud-result-streak'),
      resultStandings: root.querySelector('.hud-result-standings'),
      speed: root.querySelector('.hud-speed-num'),
      bar: root.querySelector('.hud-bar-fill'),
      gear: root.querySelector('.hud-gear'),
      help: root.querySelector('.hud-help'),
      radar: root.querySelector('.hud-radar'),
      bigmap: root.querySelector('.hud-bigmap'),
      bigWhere: root.querySelector('.hud-bigmap-where'),
      bigHint: root.querySelector('.hud-bigmap-hint'),
      routemap: root.querySelector('.hud-routemap'),
      routeTitle: root.querySelector('.hud-routemap-title'),
      routeLegend: root.querySelector('.hud-routemap-legend'),
    };
    this.routeCanvas = root.querySelector('.hud-routemap canvas');
    this.routeOpen = false;
    this.bigCanvas = root.querySelector('.hud-bigmap canvas');
    this.bigCtx = this.bigCanvas.getContext('2d');
    this.bigOpen = false;
    this.canvas = root.querySelector('.hud-radar canvas:not(.hud-rim-flag)');
    this.ctx = this.canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = this.canvas.height = RADAR_PX * this.dpr;
    this.el.finishFlag.width = this.el.finishFlag.height = Math.round(48 * this.dpr);
    this.worldImage = this.renderWorld();
    this.fpsAcc = 0;
    this.fpsFrames = 0;
    // debug mode (debug-mode.js) adds the slowest drawn frame in the window (real ms) — at the 30 fps lock one 50 ms
    // frame among fifteen 33 ms ones barely moves the average, but it is the judder — and where its time went
    this.fpsWorst = 0;
    this.fpsLast = 0;
    this.debug = false;
    this.perf = null; // (main.js: the worst of the window)
    // five quick taps on the clock: debug mode on / off (main.js)
    this._taps = 0;
    this._tapAt = 0;
    this.el.clock.addEventListener('pointerdown', () => {
      const now = performance.now();
      this._taps = now - this._tapAt < 600 ? this._taps + 1 : 1;
      this._tapAt = now;
      if (this._taps >= 5) { this._taps = 0; this.onClockTaps?.(); }
    });
    this.lastText = {};
    this.el.mode.addEventListener('click', () => this.onModeClick?.());
    this.el.story.addEventListener('click', () => this.onStoryClick?.());
    this.el.radio.addEventListener('click', () => this.onRadioClick?.());
    this.el.pause.addEventListener('click', () => this.onPauseClick?.());
    this.el.camera.addEventListener('click', () => this.onCameraClick?.());
    // the big map: tap / click the minimap to open it, anywhere on it to close (Tab on a keyboard, main.js)
    this.el.radar.addEventListener('click', () => this.toggleBigMap(true));
    this.setupFullscreen(); // (hidden in a home-screen app: that is fullscreen already)
    this.el.bigmap.addEventListener('click', () => this.toggleBigMap(false));
    window.addEventListener('resize', () => {
      if (this.bigOpen) { this.sizeBigMap(); if (this.lastState) this.drawBigMap(this.lastState); }
      if (this.routeOpen) this.drawRouteMap();
    });
    this.touch = document.documentElement.classList.contains('touch-device'); // (the key hints are hidden by the CSS)
    setTimeout(() => this.el.help.classList.add('fade'), 9000);
  }

  /** Corner car button: car icon + the current mode (the button opens the Car Selection Screen). */
  setMode(label) {
    this.el.mode.querySelector('.hud-mode-label').textContent = `${label} · M`;
  }

  /** Touch camera button: highlight the current view (heli / low chase) and describe it for assistive tech. */
  setCamera(mode) {
    this.cameraMode = mode;
    const b = this.el.camera;
    const chase = mode === 'chase';
    b.classList.toggle('chase', chase);
    b.title = chase ? 'Camera: chase (C)' : 'Camera: heli (C)';
    b.setAttribute('aria-label', `Switch camera, now ${chase ? 'chase' : 'heli'}`);
  }

  /**
   * The fullscreen button (bottom right): shown in a desktop browser and in a mobile browser, hidden in a
   * home-screen app — that already runs with no browser bars — and where the page cannot go fullscreen
   * (iPhone Safari). While the page is fullscreen the arrows turn inward and the button leaves fullscreen.
   */
  setupFullscreen() {
    const b = this.el.fullscreen;
    if (isAppMode() || !canFullscreen()) return; // (left display: none by the CSS)
    b.classList.add('show');
    const sync = () => {
      const on = !!document.fullscreenElement;
      b.classList.toggle('on', on);
      b.title = on ? 'Exit fullscreen' : 'Fullscreen';
      b.setAttribute('aria-label', b.title);
    };
    sync();
    document.addEventListener('fullscreenchange', sync);
    b.addEventListener('click', (e) => { e.stopPropagation(); toggleFullscreen(); b.blur(); });
  }

  /**
   * Mission panel under the top edge: a countdown and a tank gauge (either may be null). null hides it.
   * `place`: the tank line is the street race's position on its own, shown big.
   * @param {{ timer?: string|null, urgent?: boolean, tank?: string|null, place?: boolean, stack?: boolean } | null} m
   */
  setMission(m) {
    const el = this.el.mission;
    el.classList.toggle('show', !!m);
    if (!m) return;
    if (this.el.missionTimer.textContent !== (m.timer ?? '')) this.el.missionTimer.textContent = m.timer ?? '';
    if (this.el.missionTank.textContent !== (m.tank ?? '')) this.el.missionTank.textContent = m.tank ?? '';
    this.el.missionTimer.style.display = m.timer ? '' : 'none';
    this.el.missionTank.style.display = m.tank ? '' : 'none';
    // a beating heart (the EMT): `beat` = seconds per beat, quicker as the patient weakens
    this.el.missionHeart.style.display = m.heart ? '' : 'none';
    if (m.heart) this.el.missionHeart.style.setProperty('--beat', `${(m.beat ?? 0.9).toFixed(2)}s`);
    el.classList.toggle('minimal', !!m.heart);
    el.classList.toggle('place', !!m.place); // the race: the position alone, big
    el.classList.toggle('stacked', !!m.stack); // the tour: the countdown and the tips line in two pills, one above the other
    // an optional meter (0…1): the EMT's patient stability
    const hasMeter = m.meter != null;
    this.el.missionMeter.style.display = hasMeter ? '' : 'none';
    if (hasMeter) {
      const k = Math.max(0, Math.min(1, m.meter));
      this.el.missionMeterFill.style.width = `${(k * 100).toFixed(1)}%`;
      this.el.missionMeterFill.style.background = m.meterColor ?? (k > 0.6 ? '#5fe08a' : k > 0.3 ? '#ffc23d' : '#ff5a4a');
      if (this.el.missionMeterLabel.textContent !== (m.meterLabel ?? '')) this.el.missionMeterLabel.textContent = m.meterLabel ?? '';
      this.el.missionMeter.classList.toggle('full', !!m.meterFull);
      this.el.missionMeter.classList.toggle('hit', !!m.meterHit);
    }
    el.classList.toggle('urgent', !!m.urgent);
  }

  /** The touch NOS button (race mode, until it's fired): `onNos(down)` on press / release. */
  showNos(on) {
    const b = this.el.nos;
    b.classList.toggle('show', !!on);
    if (!this._nosWired) {
      this._nosWired = true;
      const set = (down) => (e) => { e.preventDefault(); e.stopPropagation(); b.classList.toggle('down', down); this.onNos?.(down); };
      b.addEventListener('touchstart', set(true), { passive: false });
      b.addEventListener('touchend', set(false), { passive: false });
      b.addEventListener('touchcancel', set(false), { passive: false });
      b.addEventListener('mousedown', set(true));
      b.addEventListener('mouseup', set(false));
      b.addEventListener('mouseleave', set(false));
    }
  }

  /** Brief centred banner (dispatch calls, takedowns). null clears it. */
  toast(text, ms = 3000, kind = '') {
    clearTimeout(this._toastT);
    const el = this.el.toast;
    if (!text) { el.classList.remove('show'); return; }
    this.onToast?.(text, kind);
    el.textContent = text;
    el.className = `hud-toast outline-w show ${kind}`;
    this._toastT = setTimeout(() => el.classList.remove('show'), ms);
  }

  /**
   * A brief rating card under the top edge (the taxi's trip summary): a big headline (stars) and a few
   * smaller lines. null clears it.
   */
  card(headline, lines = [], ms = 4500) {
    clearTimeout(this._cardT);
    const el = this.el.card;
    if (!headline) { el.classList.remove('show', 'result', 'receipt'); return; }
    el.classList.remove('result', 'receipt');
    this.el.cardStars.textContent = headline;
    this.el.cardLines.replaceChildren(...lines.map((t) => Object.assign(document.createElement('div'), { textContent: t })));
    el.classList.add('show');
    this._cardT = setTimeout(() => el.classList.remove('show'), ms);
  }

  /**
   * The taxi's fare receipt: a gold star rating header over an inset receipt box with the itemized
   * lines (label left, amount right) and the bold total under a dashed rule. null clears it.
   */
  receipt({ stars = 0, score = null, items = [], total = '' }, ms = 5200) {
    clearTimeout(this._cardT);
    const el = this.el.card;
    const wrap = this.el.cardReceipt;
    if (!items.length) { el.classList.remove('show', 'result', 'receipt'); return; }
    this.el.cardStars.textContent = '';
    this.el.cardLines.replaceChildren();
    const head = document.createElement('div');
    head.className = 'hud-receipt-rating';
    const starEl = document.createElement('span');
    starEl.className = 'hud-receipt-stars';
    for (let i = 0; i < 5; i++) {
      const s = document.createElement('span');
      s.className = `hud-receipt-star${i < stars ? ' on' : ''}`;
      s.textContent = i < stars ? '★' : '☆';
      starEl.append(s);
    }
    const scoreEl = document.createElement('span');
    scoreEl.className = 'hud-receipt-score';
    scoreEl.textContent = score ?? stars.toFixed(1);
    head.append(starEl, scoreEl);
    const box = document.createElement('div');
    box.className = 'hud-receipt-box';
    const row = (label, amount, cls = '') => {
      const r = document.createElement('div');
      r.className = `hud-receipt-row${cls ? ` ${cls}` : ''}`;
      const l = document.createElement('span');
      l.className = 'hud-receipt-label';
      l.textContent = label;
      const a = document.createElement('span');
      a.className = 'hud-receipt-amount';
      a.textContent = amount;
      r.append(l, a);
      return r;
    };
    for (const it of items) box.append(row(it.label, it.amount));
    box.append(row('Total', total, 'total'));
    wrap.replaceChildren(head, box);
    el.classList.remove('result');
    el.classList.add('receipt', 'show');
    this._cardT = setTimeout(() => el.classList.remove('show'), ms);
  }

  /**
   * The street race's result card: a big coloured outcome headline, the Chicago rank, one compact streak
   * pill and the four-place standings in an inset table. null clears it.
   */
  _raceRows(rows) {
    return rows.map((row) => {
      const line = document.createElement('div');
      line.className = `hud-result-row${row.you ? ' you' : ''}`;
      const pos = Object.assign(document.createElement('span'), { className: 'hud-result-pos', textContent: String(row.place) });
      const name = document.createElement('span');
      name.className = 'hud-result-name';
      if (row.color) {
        const pip = document.createElement('i');
        pip.className = 'hud-result-pip';
        pip.style.background = row.color;
        name.append(pip);
      }
      name.append(document.createTextNode(row.name));
      line.append(pos, name);
      if (row.time) line.append(Object.assign(document.createElement('span'), { className: 'hud-result-time', textContent: row.time }));
      return line;
    });
  }

  raceResult({ outcome, tone = 'gold', rank, delta = 0, streak = 0, rows = [] }, ms = 7000) {
    clearTimeout(this._cardT);
    const el = this.el.card;
    if (!outcome) { el.classList.remove('show', 'result', 'receipt'); return; }
    this.el.cardStars.textContent = '';
    this.el.cardLines.replaceChildren();
    const head = this.el.resultHead;
    head.textContent = outcome;
    head.className = `hud-result-head tone-${tone}`;
    const rankEl = this.el.resultRank;
    rankEl.replaceChildren(`#${rank} IN CHICAGO`);
    if (delta > 0) rankEl.append(Object.assign(document.createElement('span'), { className: 'up', textContent: `▲ +${delta}` }));
    else if (delta < 0) rankEl.append(Object.assign(document.createElement('span'), { className: 'down', textContent: `▼ ${delta}` }));
    this.el.resultStreak.textContent = `STREAK ${streak}`;
    this.el.resultStandings.replaceChildren(...this._raceRows(rows));
    el.classList.remove('receipt');
    el.classList.add('result', 'show');
    this._cardT = setTimeout(() => el.classList.remove('show'), ms);
  }

  /** Redraw the result card's standings only (a late finisher's time appears without restarting the card timer). */
  updateRaceResult(rows) {
    this.el.resultStandings.replaceChildren(...this._raceRows(rows));
  }

  /** A one-off sound a mission asks for by name (wired to the audio by audio/index.js). */
  cue(name, ...args) {
    this.onCue?.(name, ...args);
  }

  /** A small, brief line under the radio button: the station name, "RADIO OFF", siren muted… */
  audioLabel(text, ms = 2600) {
    clearTimeout(this._audioT);
    const el = this.el.audio;
    el.textContent = `♪ ${text}`;
    el.classList.add('show');
    this._audioT = setTimeout(() => el.classList.remove('show'), ms);
  }

  text(key, el, value) {
    if (this.lastText[key] !== value) {
      el.textContent = value;
      this.lastText[key] = value;
    }
  }

  /** Draw every map layer in world coordinates offset by (minX, minZ); shared by the radar and crops. */
  drawWorldMap(g, minX, minZ) {
    const { maxX, maxZ } = this.map.bounds;
    const poly = (p, color) => {
      g.beginPath();
      for (const ring of [p.outer, ...(p.holes ?? [])]) {
        ring.forEach(([x, z], i) => (i ? g.lineTo(x - minX, z - minZ) : g.moveTo(x - minX, z - minZ)));
        g.closePath();
      }
      g.fillStyle = color;
      g.fill('evenodd');
    };
    g.fillStyle = '#3a3460';
    g.fillRect(0, 0, maxX - minX, maxZ - minZ);
    for (const p of this.map.water) poly(p, p.kind === 'lake' ? '#58c8e0' : '#5fd0e2');
    for (const p of this.map.land) poly(p, '#6e6a9c');
    for (const b of this.map.beaches ?? []) poly({ outer: [...b.shore, ...b.back.slice().reverse()] }, '#e9d6a4'); // the sand (cut out of the land)
    for (const p of this.map.blocks) poly(p, '#a9a4d0');
    for (const p of this.map.parks) poly(p, '#8fbf4a');
    for (const p of this.map.plazas ?? []) poly(p, '#cdc6e2');
    const tg = this.map.tailgate; // South Stadium tailgate lot and its access roads (road colour)
    if (tg) {
      poly({ outer: tg.lot }, '#6e6a9c');
      for (const d of tg.roads ?? []) poly({ outer: [[d.x0, d.z0], [d.x1, d.z0], [d.x1, d.z1], [d.x0, d.z1]] }, '#6e6a9c');
    }
    for (const me of [this.map.metra, this.map.unionCut]) { // the sunk rail cuts (Metra Electric, Union Station), the streets crossing them on their decks
      if (!me?.open?.length) continue;
      g.strokeStyle = '#8e869c';
      g.lineWidth = me.hw * 2;
      g.lineCap = 'butt';
      g.beginPath();
      me.open.forEach(([x, z], i) => (i ? g.lineTo(x - minX, z - minZ) : g.moveTo(x - minX, z - minZ)));
      g.stroke();
      for (const d of me.decks ?? []) poly({ outer: d }, '#6e6a9c');
    }
    const fr = this.map.freight; // the freight corridor round the edge
    if (fr) {
      const band = (x0, z0, x1, z1) => poly({ outer: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] }, '#8e869c');
      band(minX, minZ, fr.X0, maxZ);
      band(fr.X0, minZ, fr.nLand, fr.Z0);
      band(fr.X0, fr.Z1, fr.sLand, maxZ);
      for (const f of fr.fillets ?? []) poly({ outer: f }, '#8e869c');
    }
    g.strokeStyle = '#d84a4c';
    g.lineCap = 'butt';
    for (const b of this.map.bridges) {
      g.lineWidth = b.w + 6;
      g.beginPath();
      b.pts.forEach(([x, z], i) => (i ? g.lineTo(x - minX, z - minZ) : g.moveTo(x - minX, z - minZ)));
      g.stroke();
    }
    for (const b of this.map.buildings) poly({ outer: b.o, holes: [] }, b.H > 100 ? '#c9c2dd' : '#f2d4c4');
    for (const f of this.map.fuel ?? []) { // gas stations: the store, the canopy over the pumps
      poly({ outer: f.store }, '#f2d4c4');
      const c = f.canopy, hl = c.len / 2, hd = c.dep / 2;
      poly({ outer: [[-hl, -hd], [hl, -hd], [hl, hd], [-hl, hd]].map(([a, b]) => [c.x + c.ux * a - c.uz * b, c.z + c.uz * a + c.ux * b]) }, '#f4f2f8');
    }
    for (const lm of this.map.landmarks ?? []) {
      if (lm.kind === 'willis') {
        const h = lm.size / 2;
        g.fillStyle = '#3f3a6a';
        g.fillRect(lm.x - h - minX, lm.z - h - minZ, h * 2, h * 2);
      } else if (lm.kind === 'marina') {
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(lm.x - minX, lm.z - minZ, lm.r, 0, Math.PI * 2);
        g.fill();
      } else {
        g.fillStyle = '#ffd84a';
        g.beginPath();
        g.arc(lm.x - minX, lm.z - minZ, 7, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.fillStyle = '#2c55c4';
    for (const b of this.map.barricades) g.fillRect(b.x - minX - 3, b.z - minZ - 3, 6, 6);
    g.strokeStyle = '#f2a33a';
    g.lineWidth = 3;
    g.setLineDash([6, 4]);
    for (const piece of this.map.elevated.pieces) {
      g.beginPath();
      piece.pts.forEach(([x, z], i) => (i ? g.lineTo(x - minX, z - minZ) : g.moveTo(x - minX, z - minZ)));
      g.stroke();
    }
  }

  /** Pre-render the whole map once at RADAR_RES px per metre. */
  renderWorld() {
    const { minX, maxX, minZ, maxZ } = this.map.bounds;
    const c = document.createElement('canvas');
    c.width = Math.ceil((maxX - minX) * RADAR_RES);
    c.height = Math.ceil((maxZ - minZ) * RADAR_RES);
    const g = c.getContext('2d');
    g.scale(RADAR_RES, RADAR_RES);
    this.drawWorldMap(g, minX, minZ);
    return c;
  }

  /** High-resolution square crop of the real map centred on (x, z), `radius` metres each way. */
  renderMapCrop(x, z, radius = 160, size = 512) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const { minX, minZ } = this.map.bounds;
    const scale = size / (radius * 2);
    g.fillStyle = '#3a3460';
    g.fillRect(0, 0, size, size);
    g.setTransform(scale, 0, 0, scale, size / 2 - (x - minX) * scale, size / 2 - (z - minZ) * scale);
    this.drawWorldMap(g, minX, minZ);
    return c;
  }

  /** Street name (OSM, with Chicago's N/S/E/W prefix) + neighbourhood. */
  locate(x, z) {
    let best = null, bestD = Infinity;
    for (const e of this.map.edges) {
      const reach = e.w / 2 + 1.5;
      const pts = e.pts;
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
        if (Math.min(ax, bx) - reach > x || Math.max(ax, bx) + reach < x || Math.min(az, bz) - reach > z || Math.max(az, bz) + reach < z) continue;
        const dx = bx - ax, dz = bz - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
        if (d < reach && d < bestD && (e.name || !best?.name)) {
          bestD = d;
          best = e;
        }
      }
    }
    let area = this.map.regionAt(x, z);
    this.riverSpans ??= new Set((this.map.bridges ?? []).map((b) => this.map.edges[b.edge])); // (over the water, not the Metra cut)
    if (best?.bridge && this.riverSpans.has(best) && area !== 'CHICAGO RIVER') area = 'CHICAGO RIVER';
    const underL = distToL(this.map.elevated, x, z) < 9;
    if (underL && area === 'THE LOOP') area = 'THE LOOP · UNDER THE L';
    return { street: (best?.name ?? '').toUpperCase(), area };
  }

  update(dt, s) {
    this.lastState = s; // (the big map redraws itself from this when a full-screen menu pauses the frame loop)
    // FPS
    this.fpsAcc += dt;
    this.fpsFrames++;
    const now = performance.now(), gap = now - this.fpsLast;
    this.fpsLast = now;
    if (gap < 250) this.fpsWorst = Math.max(this.fpsWorst, gap); // (not the gap over a pause)
    if (this.fpsAcc >= 0.5) {
      let line = `${Math.round(this.fpsFrames / this.fpsAcc)} FPS`;
      const p = this.perf;
      if (this.debug) {
        line += ` · ${Math.round(this.fpsWorst)} MS`;
        if (p) {
          line += `\nSIM ${Math.round(p.sim)} ×${p.steps} · PREP ${Math.round(p.prep)} · DRAW ${Math.round(p.draw)}`;
          line += `\n${p.calls} CALLS (SHADOW ${p.shadowCalls}) · ${(p.tris / 1e6).toFixed(2)}M TRIS · OCC ${p.occluded}${p.mode ? ` · ${p.mode}` : ''}`;
        }
      }
      if (p) p.sim = p.prep = p.draw = p.calls = p.shadowCalls = p.tris = p.steps = p.occluded = 0;
      this.text('fps', this.el.fps, line);
      this.fpsAcc = 0;
      this.fpsFrames = 0;
      this.fpsWorst = 0;
    }
    // The DOM readouts run at 10 Hz and the minimap at 15 Hz on every device, not once per animation
    // frame: the map is a per-pixel canvas redraw and the text costs a layout each time. The timers keep
    // their remainder, and the street lookup gets the full elapsed time, so the rates hold at 60 Hz,
    // 120 Hz and slow frames alike. A frame slower than the period just fires once: the timer never
    // goes below zero, so it builds no backlog to burn off later as a run of every-frame redraws.
    this.domClock = (this.domClock ?? 0) - dt;
    this.domDt = (this.domDt ?? 0) + dt;
    if (this.domClock <= 0) {
      this.domClock = Math.max(0, this.domClock + 0.1);
      this.updateDom(this.domDt, s);
      this.domDt = 0;
    }
    this.radarClock = (this.radarClock ?? 0) - dt;
    if (this.radarClock <= 0) {
      this.radarClock = Math.max(0, this.radarClock + 1 / 15);
      this.drawRadar(s);
    }
    if (this.bigOpen) this.drawBigMap(s);
  }

  /** The DOM half of the HUD: clock, speedometer, gear, street / area banner. Throttled to 10 Hz on every device. */
  updateDom(dt, s) {
    // on touch devices the clock drops its LIVE / DUSK … tag and keeps just the time
    if (s.clock) this.text('clock', this.el.clock, this.touch ? s.clock.replace(/^[^·]*·\s*/, '') : s.clock);
    const mph = Math.round(Math.abs(s.speed) * 2.237);
    this.text('speed', this.el.speed, String(mph));
    this.el.bar.style.width = `${Math.min(100, (Math.abs(s.speed) / 44) * 100)}%`;
    this.text('gear', this.el.gear, s.speed < -0.5 ? 'R' : Math.abs(s.speed) < 0.5 ? 'N' : 'D');

    if ((this.locClock = (this.locClock ?? 0) - dt) <= 0) {
      this.locClock = 0.12;
      const loc = this.locate(s.x, s.z);
      this.text('street', this.el.street, loc.street);
      this.text('area', this.el.area, loc.area);
    }
  }

  /** Open / close (or flip) the full-city map; onBigMap(open) lets main.js pause driving while it's up. */
  toggleBigMap(open = !this.bigOpen) {
    if (open === this.bigOpen) return;
    this.bigOpen = open;
    this.el.bigmap.classList.toggle('show', open);
    if (open) {
      this.sizeBigMap();
      if (this.lastState) this.drawBigMap(this.lastState); // (the first draw: frames may pause while it's up)
      this.el.bigHint.textContent = document.documentElement.classList.contains('touch-device') ? 'TAP TO CLOSE' : 'TAB OR CLICK TO CLOSE';
    }
    this.onBigMap?.(open);
  }

  /** Fit the whole map (north up) into the screen, keeping its shape. */
  sizeBigMap() {
    const { minX, maxX, minZ, maxZ } = this.map.bounds;
    const W = maxX - minX, H = maxZ - minZ;
    const k = Math.min((window.innerWidth * 0.94 - 10) / W, (window.innerHeight * 0.9 - 10) / H);
    this.bigK = k;
    this.bigCanvas.style.width = `${Math.round(W * k)}px`;
    this.bigCanvas.style.height = `${Math.round(H * k)}px`;
    this.bigCanvas.width = Math.round(W * k * this.dpr);
    this.bigCanvas.height = Math.round(H * k * this.dpr);
    // buildBigMapBase keys its cache on the canvas size, so the static layer survives reopening the
    // map and is rebuilt only after a resize.
  }

  /** The static big-map layer (map image, district labels, north arrow), cached until the canvas resizes. */
  buildBigMapBase() {
    const w = this.bigCanvas.width, h = this.bigCanvas.height;
    const key = `${w}x${h}`;
    if (this.bigBase && this.bigBaseKey === key) return this.bigBase;
    const c = this.bigBase ?? (this.bigBase = document.createElement('canvas'));
    c.width = w;
    c.height = h;
    const g = c.getContext('2d'), { minX, minZ } = this.map.bounds, k = this.bigK * this.dpr, d = this.dpr;
    const X = (x) => (x - minX) * k, Z = (z) => (z - minZ) * k;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(this.worldImage, 0, 0, w, h);
    // labels
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    const ls = Math.max(0.55, Math.min(1, this.bigK / 0.25)); // labels shrink with a small (phone) map
    for (const [text, x, z, kind] of MAP_LABELS) {
      if (x < minX || z < minZ || X(x) > w || Z(z) > h) continue;
      g.font = `${kind === 2 ? 'italic ' : ''}bold ${Math.round((kind === 1 ? 15 : 12) * ls * d)}px "Arial Rounded MT Bold", "Nunito", system-ui, sans-serif`;
      const half = g.measureText(text).width / 2 + 4 * d, lx = Math.max(half, Math.min(w - half, X(x))); // kept inside the frame
      g.lineWidth = 4 * ls * d;
      g.strokeStyle = kind === 2 ? '#2f6d8a' : '#3a2a68';
      g.fillStyle = kind === 2 ? '#e8fbff' : '#ffffff';
      g.globalAlpha = kind === 1 ? 0.92 : 0.85;
      g.strokeText(text, lx, Z(z));
      g.fillText(text, lx, Z(z));
    }
    g.globalAlpha = 1;
    // north
    g.font = `bold ${16 * d}px "Arial Rounded MT Bold", "Nunito", system-ui, sans-serif`;
    g.lineWidth = 4 * d;
    g.strokeStyle = '#4a2d7d';
    g.fillStyle = '#ffd84a';
    g.strokeText('N ▲', w - 30 * d, 22 * d);
    g.fillText('N ▲', w - 30 * d, 22 * d);
    this.bigBaseKey = key;
    return c;
  }

  /** The full-city map: north up, where you are, the objective and a dashed line pointing the way. */
  drawBigMap(s) {
    const g = this.bigCtx, { minX, minZ } = this.map.bounds, k = this.bigK * this.dpr, d = this.dpr;
    const X = (x) => (x - minX) * k, Z = (z) => (z - minZ) * k;
    const now = performance.now(), pulse = 0.5 + 0.5 * Math.sin(now / 140);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = true;
    g.globalAlpha = 1;
    g.lineJoin = 'round';
    g.setLineDash([]);
    g.drawImage(this.buildBigMapBase(), 0, 0); // (world image + labels + north arrow, cached)
    // the city's own events (road works, crashes, fires, runs …), under the mission's marks
    for (const m of s.events ?? []) eventMark(g, m.kind, X(m.x), Z(m.z), 5 * d, 1.5 * d, pulse > 0.5);
    // mission extras (waiting fares, unvisited sights)
    for (const p of s.blips ?? []) {
      const done = p.kind === 'sightDone', station = p.kind === 'station';
      if (p.kind === 'police') { // a squad car: red / blue, flashing once it's after you
        g.beginPath();
        g.arc(X(p.x), Z(p.z), (p.hunting ? 7 : 6) * d, 0, Math.PI * 2);
        g.fillStyle = p.hunting ? (pulse > 0.5 ? COP_RED : COP_BLUE) : COP_BLUE;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2 * d;
        g.fill();
        g.stroke();
        continue;
      }
      g.beginPath();
      g.arc(X(p.x), Z(p.z), (p.kind === 'sight' ? 6 + pulse * 2 : done || station ? 6 : p.kind === 'water' ? 5.5 : 4.5) * d, 0, Math.PI * 2);
      g.fillStyle = p.kind === 'water' ? '#39d6ff' : station ? (p.flash && pulse > 0.5 ? '#ffffff' : STATION_BLUE) : done ? '#3ddc84' : p.kind === 'sight' ? (pulse > 0.5 ? '#ff4fd8' : '#ffffff') : '#ffd23f';
      g.strokeStyle = '#1d1d24';
      g.lineWidth = 2 * d;
      g.fill();
      g.stroke();
      if (done) { // a tick
        g.beginPath();
        g.moveTo(X(p.x) - 3 * d, Z(p.z));
        g.lineTo(X(p.x) - 0.5 * d, Z(p.z) + 2.5 * d);
        g.lineTo(X(p.x) + 3.5 * d, Z(p.z) - 2.5 * d);
        g.strokeStyle = '#ffffff';
        g.lineWidth = 1.8 * d;
        g.stroke();
      }
    }
    // the GPS route line: the street route to the mission's objective (taxi after pick-up, fire, EMT)
    if (s.route?.length > 1) {
      g.beginPath();
      s.route.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))));
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.lineWidth = (s.routeWidth ?? 9) * k;
      g.strokeStyle = 'rgba(75,225,255,0.8)';
      g.stroke();
    }
    // the street race's ghosted next checkpoint, a dim dashed ring
    if (s.preview) {
      g.setLineDash([4 * d, 5 * d]);
      g.beginPath();
      g.arc(X(s.preview.x), Z(s.preview.z), 8 * d, 0, Math.PI * 2);
      g.lineWidth = 2.5 * d;
      g.strokeStyle = 'rgba(170,200,215,0.8)';
      g.stroke();
      g.setLineDash([]);
    }
    // the street race's finish: one checkered circle all race — faded outbound, full flashing on the return
    if (s.finish) {
      const active = !!s.finish.active, on = Math.sin(now / 140) > 0;
      finishCheckers(g, X(s.finish.x), Z(s.finish.z), 8 * d, 2.5 * d, active, on, active ? 1 : 0.45);
    }
    // the street race's rivals, in their own car colours (its squad cars are blips)
    for (const c of s.traffic ?? []) {
      if (!c.racer || c.cop || !c.path) continue;
      g.beginPath();
      g.arc(X(c.pos.x), Z(c.pos.z), 5.5 * d, 0, Math.PI * 2);
      g.fillStyle = c.color ?? '#ffffff';
      g.strokeStyle = '#1d1d24';
      g.lineWidth = 2 * d;
      g.fill();
      g.stroke();
    }
    const px = X(s.x), pz = Z(s.z);
    // the objective, and a dashed line from you to it (the finish is already drawn as one checkered icon)
    if (s.target) {
      const tx = X(s.target.x), tz = Z(s.target.z), col = targetColor(s.target.kind ?? 'suspect', pulse);
      g.setLineDash([7 * d, 6 * d]);
      g.lineDashOffset = -now / 40;
      g.lineWidth = 3 * d;
      g.strokeStyle = '#ffffff';
      g.beginPath();
      g.moveTo(px, pz);
      g.lineTo(tx, tz);
      g.stroke();
      g.setLineDash([]);
      if (!(s.target.kind === 'finish' && s.finish)) {
        for (const [r, c] of [[(9 + pulse * 5) * d, 'rgba(255,255,255,0.35)'], [7 * d, col]]) {
          g.beginPath();
          g.arc(tx, tz, r, 0, Math.PI * 2);
          g.fillStyle = c;
          g.fill();
        }
        g.lineWidth = 2.5 * d;
        g.strokeStyle = '#ffffff';
        g.stroke();
      }
    }
    // you: a halo and an arrow pointing where the car faces (north up: heading 0 faces south, down the page)
    g.beginPath();
    g.arc(px, pz, (13 + pulse * 3) * d, 0, Math.PI * 2);
    g.fillStyle = 'rgba(239, 91, 46, 0.25)';
    g.fill();
    g.save();
    g.translate(px, pz);
    g.rotate(Math.PI - s.heading);
    const a = 10 * d;
    g.beginPath();
    g.moveTo(0, -a);
    g.lineTo(a * 0.72, a * 0.78);
    g.lineTo(0, a * 0.36);
    g.lineTo(-a * 0.72, a * 0.78);
    g.closePath();
    g.fillStyle = '#ef5b2e';
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2.5 * d;
    g.fill();
    g.stroke();
    g.restore();
    const where = `${this.el.street.textContent}${this.el.area.textContent ? ` · ${this.el.area.textContent}` : ''}`;
    if (this.el.bigWhere.textContent !== where) this.el.bigWhere.textContent = where;
  }

  /**
   * The street race's route map: the whole course full screen during the countdown — the route line and three
   * dots, a green start, a blue checkpoint, a checkered finish, with no words on the map — and gone the moment
   * the race starts. `route` comes from race.js:
   * { title, legend, line: [[x,z]…], marks: [{ x, z, kind: 'start'|'check'|'finish' }] }.
   */
  showRouteMap(route) {
    if (!route) { this.hideRouteMap(); return; }
    this.route = route;
    this.routeOpen = true;
    this.el.routeTitle.textContent = route.title ?? '';
    this.el.routeLegend.textContent = route.legend ?? '';
    this.el.routemap.classList.add('show');
    this.drawRouteMap();
  }

  hideRouteMap() {
    if (!this.routeOpen) return;
    this.routeOpen = false;
    this.route = null;
    this.el.routemap.classList.remove('show');
  }

  /** Fit the course into the screen (keeping its shape) and draw the map and its marks. */
  drawRouteMap() {
    const r = this.route, c = this.routeCanvas;
    if (!r?.line?.length) return;
    const g = c.getContext('2d'), d = this.dpr;
    const { minX, maxX, minZ, maxZ } = this.map.bounds;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of r.line) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const pad = ROUTE_PAD; // m: three city blocks of streets and rooftops outside the course
    x0 = Math.max(minX, x0 - pad); x1 = Math.min(maxX, x1 + pad);
    z0 = Math.max(minZ, z0 - pad); z1 = Math.min(maxZ, z1 + pad);
    const W = x1 - x0 || 1, H = z1 - z0 || 1;
    // the title and the legend stay on screen: the canvas takes the width and height that are left
    const cs = getComputedStyle(this.el.routemap);
    const chrome = this.el.routeTitle.offsetHeight + this.el.routeLegend.offsetHeight + 20 + 18; // title + legend + gaps + canvas border
    const availW = window.innerWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 18;
    const availH = window.innerHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - chrome;
    const k = Math.max(0.02, Math.min(availW / W, Math.max(120, availH) / H));
    c.style.width = `${Math.round(W * k)}px`;
    c.style.height = `${Math.round(H * k)}px`;
    c.width = Math.round(W * k * d);
    c.height = Math.round(H * k * d);
    const X = (x) => (x - x0) * k * d, Z = (z) => (z - z0) * k * d;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    g.imageSmoothingEnabled = true;
    g.drawImage(this.worldImage, (x0 - minX) * RADAR_RES, (z0 - minZ) * RADAR_RES, W * RADAR_RES, H * RADAR_RES, 0, 0, c.width, c.height);
    // the course line, GPS style (on this map only: no route line while the race runs), then the three dots
    if (r.line.length > 1) {
      g.beginPath();
      r.line.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))));
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.lineWidth = 6 * d;
      g.strokeStyle = 'rgba(75,225,255,0.85)';
      g.stroke();
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const m of r.marks) {
      const px = X(m.x), pz = Z(m.z);
      if (m.kind === 'finish' || m.kind === 'startfinish') {
        const R = 13 * d, n = 4, sq = (R * 2) / n, combined = m.kind === 'startfinish';
        if (combined) { // green start halo behind the checkered Start/Finish mark
          g.beginPath();
          g.arc(px, pz, R + 5 * d, 0, Math.PI * 2);
          g.strokeStyle = '#3ddc84';
          g.lineWidth = 4 * d;
          g.stroke();
        }
        g.save();
        g.beginPath();
        g.arc(px, pz, R, 0, Math.PI * 2);
        g.clip();
        g.fillStyle = '#1d1d24';
        g.fillRect(px - R, pz - R, R * 2, R * 2);
        g.fillStyle = '#f4f4f0';
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if ((i + j) % 2) g.fillRect(px - R + i * sq, pz - R + j * sq, sq, sq);
        g.restore();
        g.beginPath();
        g.arc(px, pz, R, 0, Math.PI * 2);
        g.strokeStyle = combined ? '#3ddc84' : '#ffffff';
        g.lineWidth = 3 * d;
        g.stroke();
      } else {
        g.beginPath();
        g.arc(px, pz, 13 * d, 0, Math.PI * 2);
        g.fillStyle = m.kind === 'start' ? '#3ddc84' : '#39d6ff'; // a green start, a blue turnaround, no letters
        g.strokeStyle = '#1d1d24';
        g.lineWidth = 3 * d;
        g.fill();
        g.stroke();
        continue;
      }
    }
  }

  drawRadar(s) {
    const g = this.ctx;
    const size = this.canvas.width;
    const half = size / 2;
    const scale = (half / RADAR_RANGE);
    const { minX, minZ } = this.map.bounds;
    // rotate so camera-forward is "up"
    const alpha = -Math.PI / 2 - Math.atan2(Math.cos(s.camYaw), Math.sin(s.camYaw));
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, size, size);
    g.save();
    g.beginPath();
    g.arc(half, half, half - 2 * this.dpr, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#3a3460';
    g.fillRect(0, 0, size, size);
    g.translate(half, half);
    g.rotate(alpha);
    g.scale(scale, scale);
    g.imageSmoothingEnabled = false;
    g.drawImage(this.worldImage, -(s.x - minX), -(s.z - minZ), this.worldImage.width / RADAR_RES, this.worldImage.height / RADAR_RES);
    // the GPS route line, under the markers — as wide as the narrowest street it runs along
    if (s.route?.length > 1) {
      g.beginPath();
      s.route.forEach(([x, z], i) => (i ? g.lineTo(x - s.x, z - s.z) : g.moveTo(x - s.x, z - s.z)));
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.lineWidth = s.routeWidth ?? 9;
      g.strokeStyle = 'rgba(75,225,255,0.85)';
      g.stroke();
    }
    // (no dots for ordinary traffic: only what matters is marked — rivals, blips, the target, the city's events)
    g.fillStyle = '#f2a33a';
    for (const p of s.train) g.fillRect(p.x - s.x - 3.5, p.z - s.z - 3.5, 7, 7);
    g.fillStyle = '#ffffff';
    for (const p of s.boats ?? []) {
      g.beginPath();
      g.arc(p.x - s.x, p.z - s.z, 5, 0, Math.PI * 2);
      g.fill();
    }
    // the street race's rivals: bigger dots in their own car colours, on top of the traffic (squad cars: blips)
    for (const c of s.traffic) {
      if (!c.racer || c.cop || !c.path) continue;
      g.beginPath();
      g.arc(c.pos.x - s.x, c.pos.z - s.z, 7, 0, Math.PI * 2);
      g.fillStyle = c.color ?? '#ffffff';
      g.strokeStyle = '#1d1d24';
      g.lineWidth = 3;
      g.fill();
      g.stroke();
    }
    const flash = Math.sin(performance.now() / 140) > 0;
    // the city's own events in range: small marks, kept upright against the turning map
    for (const m of s.events ?? []) {
      const ex = m.x - s.x, ez = m.z - s.z;
      if (ex * ex + ez * ez > RADAR_RANGE * RADAR_RANGE * 1.1) continue;
      g.save();
      g.translate(ex, ez);
      g.rotate(-alpha);
      eventMark(g, m.kind, 0, 0, 7, 2.4, flash);
      g.restore();
    }
    // mission extras: the taxi's waiting fares (small yellow diamonds with a dark rim), the tour bus's
    // unvisited sights (flashing magenta / white circles), the fire engine's firehouses (blue dots, flashing
    // blue / white when it's time to go for water)
    for (const p of s.blips ?? []) {
      const bx = p.x - s.x, bz = p.z - s.z, r = 9;
      if (p.kind === 'police') { // a street race's squad car: blue waiting, flashing red / blue once it's after you
        g.beginPath();
        g.arc(bx, bz, p.hunting ? r : r * 0.85, 0, Math.PI * 2);
        g.fillStyle = p.hunting ? (flash ? COP_RED : COP_BLUE) : COP_BLUE;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 3;
        g.fill();
        g.stroke();
        continue;
      }
      if (p.kind === 'water') { // a hydrant to refill at (blue, white rim)
        g.beginPath();
        g.arc(bx, bz, r * 0.8, 0, Math.PI * 2);
        g.fillStyle = '#39d6ff';
        g.strokeStyle = '#ffffff';
        g.lineWidth = 3;
        g.fill();
        g.stroke();
        continue;
      }
      if (p.kind === 'station') {
        const lit = p.flash && flash;
        g.beginPath();
        g.arc(bx, bz, r * 0.9, 0, Math.PI * 2);
        g.fillStyle = lit ? '#ffffff' : STATION_BLUE;
        g.strokeStyle = lit ? STATION_BLUE : '#ffffff';
        g.lineWidth = 3;
        g.fill();
        g.stroke();
        continue;
      }
      if (p.kind === 'sight' || p.kind === 'sightDone') {
        g.beginPath();
        g.arc(bx, bz, p.kind === 'sightDone' ? r * 0.75 : r, 0, Math.PI * 2);
        g.fillStyle = p.kind === 'sightDone' ? '#3ddc84' : flash ? '#ff4fd8' : '#ffffff';
        g.strokeStyle = '#2a1f4a';
        g.lineWidth = 3;
        g.fill();
        g.stroke();
        continue;
      }
      g.beginPath();
      g.moveTo(bx, bz - r); g.lineTo(bx + r, bz); g.lineTo(bx, bz + r); g.lineTo(bx - r, bz);
      g.closePath();
      g.fillStyle = '#ffd23f';
      g.strokeStyle = '#1d1d24';
      g.lineWidth = 3;
      g.fill();
      g.stroke();
    }
    // the street race's ghosted next checkpoint: a dim dashed ring in the world, under the markers
    if (s.preview) {
      g.setLineDash([4, 4]);
      g.beginPath();
      g.arc(s.preview.x - s.x, s.preview.z - s.z, 10, 0, Math.PI * 2);
      g.lineWidth = 2.5;
      g.strokeStyle = 'rgba(170,200,215,0.75)';
      g.stroke();
      g.setLineDash([]);
    }
    g.restore();

    // mission extras out of range (the tour's sights still to see, waiting fares, race rivals): small dots on
    // the rim, in their direction, so every one of them is always on the radar
    {
      const ca = Math.cos(alpha), sa = Math.sin(alpha), rim = half - 4 * this.dpr;
      const edge = (x, z, fill) => {
        const dx = x - s.x, dz = z - s.z, px = (dx * ca - dz * sa) * scale, py = (dx * sa + dz * ca) * scale, d = Math.hypot(px, py);
        if (d <= half - 9 * this.dpr) return; // on the map itself
        g.beginPath();
        g.arc(half + (px / d) * rim, half + (py / d) * rim, 4.5 * this.dpr, 0, Math.PI * 2);
        g.fillStyle = fill;
        g.strokeStyle = '#2a1f4a';
        g.lineWidth = 2 * this.dpr;
        g.fill();
        g.stroke();
      };
      for (const p of s.blips ?? []) {
        if (p.kind === 'sightDone' || (p.kind === 'station' && !p.flash)) continue; // (firehouses: only when they're calling you in)
        if (p.kind === 'police' && !p.hunting) continue; // (a squad car on the rim only once it's after you)
        edge(p.x, p.z, p.kind === 'police' ? (flash ? COP_RED : COP_BLUE) : p.kind === 'water' ? '#39d6ff' : p.kind === 'station' ? (flash ? '#ffffff' : STATION_BLUE) : p.kind === 'sight' ? (flash ? '#ff4fd8' : '#ffffff') : '#ffd23f');
      }
      for (const c of s.traffic) if (c.racer && !c.cop && c.path) edge(c.pos.x, c.pos.z, c.color ?? '#ffffff');
      if (s.preview) edge(s.preview.x, s.preview.z, 'rgba(170,200,215,0.85)'); // the race's next-next checkpoint
      // the race's finish: a checkered circle inside the map when in range, otherwise on the radar's rim —
      // faded outbound, flashing on the return
      const flag = this.el.finishFlag;
      if (s.finish) {
        const dx = s.finish.x - s.x, dz = s.finish.z - s.z;
        const px = (dx * ca - dz * sa) * scale, py = (dx * sa + dz * ca) * scale, d = Math.hypot(px, py);
        const active = !!s.finish.active, k = this.dpr, fr = 9 * k;
        if (d <= half - 3 * k - fr) { // in range: inside the map, like the checkpoint blip
          flag.style.display = 'none';
          finishCheckers(g, half + px, half + py, fr, 3 * k, active, flash, active ? 1 : 0.42);
        } else {
          const ux = d > 0 ? px / d : 0, uy = d > 0 ? py / d : -1; // (at the finish itself: straight up the rim)
          const R = RADAR_PX / 2 + 2.5; // the middle of the radar's outline ring
          flag.style.display = 'block';
          flag.style.transform = `translate(${(RADAR_PX / 2 + ux * R).toFixed(1)}px, ${(RADAR_PX / 2 + uy * R).toFixed(1)}px) translate(-50%, -50%)`;
          const size = flag.width;
          const fg = flag.getContext('2d');
          fg.setTransform(1, 0, 0, 1, 0, 0);
          fg.clearRect(0, 0, size, size);
          finishCheckers(fg, size / 2, size / 2, fr, 3 * k, active, flash, active ? 1 : 0.42);
        }
      } else flag.style.display = 'none';
    }

    // mission target (suspect / fire / firehouse): a pulsing blip on the map while it's in range; out of
    // range it sits on the radar's outline ring, in its direction. The finish is drawn only by its own
    // ring-mounted checkered icon above, so never add a second target blip for it.
    const pin = this.el.pin;
    const finishOwn = s.target?.kind === 'finish' && s.finish;
    if (s.target && !finishOwn) {
      const dx = s.target.x - s.x, dz = s.target.z - s.z;
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 120);
      const kind = s.target.kind ?? 'suspect'; // suspect: red / blue · fire: orange / yellow · station: white / red · finish: yellow / black
      const col = targetColor(kind, pulse);
      const ca = Math.cos(alpha), sa = Math.sin(alpha);
      const px = (dx * ca - dz * sa) * scale, py = (dx * sa + dz * ca) * scale; // radar pixels from centre
      const br = Math.max(5 * this.dpr, (7 + pulse * 3) * scale), d = Math.hypot(px, py);
      if (d <= half - 3 * this.dpr - br) {
        g.save();
        g.beginPath();
        g.arc(half + px, half + py, br, 0, Math.PI * 2);
        g.fillStyle = col;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2 * this.dpr;
        g.fill();
        g.stroke();
        g.restore();
        pin.style.display = 'none';
      } else {
        const R = RADAR_PX / 2 + 2.5, ux = px / d, uy = py / d; // the middle of the white outline
        pin.style.display = 'block';
        pin.style.transform = `translate(${(RADAR_PX / 2 + ux * R).toFixed(1)}px, ${(RADAR_PX / 2 + uy * R).toFixed(1)}px) translate(-50%, -50%)`;
        pin.style.background = col;
      }
    } else pin.style.display = 'none';

    // player arrow
    g.save();
    g.translate(half, half);
    g.rotate(Math.atan2(Math.cos(s.heading), Math.sin(s.heading)) + alpha + Math.PI / 2);
    const a = 9 * this.dpr;
    g.beginPath();
    g.moveTo(0, -a);
    g.lineTo(a * 0.7, a * 0.75);
    g.lineTo(0, a * 0.35);
    g.lineTo(-a * 0.7, a * 0.75);
    g.closePath();
    g.fillStyle = '#ef5b2e';
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2 * this.dpr;
    g.fill();
    g.stroke();
    g.restore();

    // north marker on the rim
    const nAng = alpha - Math.PI / 2;
    const rr = half - 14 * this.dpr;
    g.save();
    g.font = `bold ${13 * this.dpr}px "Arial Rounded MT Bold", "Nunito", system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 4 * this.dpr;
    g.strokeStyle = '#4a2d7d';
    g.fillStyle = '#ffd84a';
    const nx = half + Math.cos(nAng) * rr, ny = half + Math.sin(nAng) * rr;
    g.strokeText('N', nx, ny);
    g.fillText('N', nx, ny);
    g.restore();
  }
}
