// hud.js — minimalist retro HUD in the CJS2 style (rounded white/yellow type with a purple
// outline): location banner, speedometer + speed bar, rotating radar, FPS.
import { distToL } from './mapData.js';

const RADAR_PX = 190; // CSS px
const RADAR_RANGE = 170; // world units from centre to edge
const RADAR_RES = 0.5; // px per metre in the pre-rendered map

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
        <button class="hud-mode" type="button" title="Choose a car (M)" aria-label="Choose a car"><svg class="hud-mode-icon" viewBox="0 0 34 22" aria-hidden="true"><path fill="#ffd84a" d="M2.5 14.6v-3.4c0-1 .7-1.8 1.6-2l3.7-.9 3.3-4c.5-.6 1.2-.9 1.9-.9h8.2c.8 0 1.5.4 2 1l2.9 3.8 3.4.7c1.1.2 1.9 1.1 1.9 2.2v3.5c0 .7-.5 1.2-1.2 1.2H3.7c-.7 0-1.2-.5-1.2-1.2Z"/><path fill="#4a2d7d" d="M13.6 5.6 11.4 8.4h5.6V5.6Zm5.1 0v2.8h6.1l-2.1-2.8Z"/><circle cx="9.2" cy="15.6" r="3.4" fill="#2a1f4a"/><circle cx="25.2" cy="15.6" r="3.4" fill="#2a1f4a"/><circle cx="9.2" cy="15.6" r="1.3" fill="#ffd84a"/><circle cx="25.2" cy="15.6" r="1.3" fill="#ffd84a"/></svg><span class="hud-mode-label"></span><span class="hud-mode-short">CARS</span></button>
        <button class="hud-radio" type="button" title="Radio: next station (R)" aria-label="Next radio station"><svg viewBox="0 0 28 22" aria-hidden="true"><path fill="#ffd84a" d="M4 7.5h20c1.4 0 2.5 1.1 2.5 2.5v8c0 1.4-1.1 2.5-2.5 2.5H4c-1.4 0-2.5-1.1-2.5-2.5v-8C1.5 8.6 2.6 7.5 4 7.5Z"/><path fill="none" stroke="#ffd84a" stroke-width="1.8" stroke-linecap="round" d="M6 7 20 1.8"/><circle cx="19.5" cy="14" r="3.6" fill="#2a1f4a"/><circle cx="19.5" cy="14" r="1.3" fill="#ffd84a"/><path fill="#2a1f4a" d="M5 11h8v1.6H5zm0 3.2h8v1.6H5z"/></svg><span class="hud-radio-label">RADIO · R</span><span class="hud-radio-short">RADIO</span></button>
        <div class="hud-audio outline-w"></div>
      </div>
      <div class="hud-radar"><canvas></canvas><div class="hud-radar-pin"></div></div>
      <div class="hud-speedo">
        <div class="hud-speed"><span class="hud-speed-num outline-w">0</span><span class="hud-speed-unit outline-y">MPH</span></div>
        <div class="hud-bar"><div class="hud-bar-fill"></div></div>
        <div class="hud-gear outline-y">D</div>
      </div>
      <div class="hud-toast outline-w"></div>
      <div class="hud-card"><div class="hud-card-stars outline-y"></div><div class="hud-card-lines outline-w"></div></div>
      <div class="hud-mission"><span class="hud-mission-timer outline-w"></span><span class="hud-mission-tank outline-y"></span></div>
      <div class="hud-help">WASD / ARROWS drive &nbsp;·&nbsp; SPACE handbrake &nbsp;·&nbsp; R radio (hold: reset) &nbsp;·&nbsp; H siren &nbsp;·&nbsp; T time of day &nbsp;·&nbsp; M cars</div>
      <a class="hud-attrib" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">Map data © OpenStreetMap contributors</a>
    `;
    document.body.appendChild(root);
    this.el = {
      area: root.querySelector('.hud-area'),
      street: root.querySelector('.hud-street'),
      fps: root.querySelector('.hud-fps'),
      clock: root.querySelector('.hud-clock'),
      mode: root.querySelector('.hud-mode'),
      radio: root.querySelector('.hud-radio'),
      audio: root.querySelector('.hud-audio'),
      pin: root.querySelector('.hud-radar-pin'),
      mission: root.querySelector('.hud-mission'),
      missionTimer: root.querySelector('.hud-mission-timer'),
      missionTank: root.querySelector('.hud-mission-tank'),
      toast: root.querySelector('.hud-toast'),
      card: root.querySelector('.hud-card'),
      cardStars: root.querySelector('.hud-card-stars'),
      cardLines: root.querySelector('.hud-card-lines'),
      speed: root.querySelector('.hud-speed-num'),
      bar: root.querySelector('.hud-bar-fill'),
      gear: root.querySelector('.hud-gear'),
      help: root.querySelector('.hud-help'),
    };
    this.canvas = root.querySelector('.hud-radar canvas');
    this.ctx = this.canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = this.canvas.height = RADAR_PX * this.dpr;
    this.worldImage = this.renderWorld();
    this.fpsAcc = 0;
    this.fpsFrames = 0;
    this.lastText = {};
    this.el.mode.addEventListener('click', () => this.onModeClick?.());
    this.el.radio.addEventListener('click', () => this.onRadioClick?.());
    if (document.documentElement.classList.contains('touch-device'))
      this.el.help.textContent = 'LEFT THUMB: drag up to go, down to brake  ·  RIGHT THUMB: drag to steer';
    setTimeout(() => this.el.help.classList.add('fade'), 9000);
  }

  /** Corner garage button: car icon + the current mode (the button opens the Car Selection Screen). */
  setMode(label) {
    this.el.mode.querySelector('.hud-mode-label').textContent = `${label} · M`;
  }

  /**
   * Mission panel under the top edge: a countdown and a tank gauge (either may be null). null hides it.
   * @param {{ timer?: string|null, urgent?: boolean, tank?: string|null } | null} m
   */
  setMission(m) {
    const el = this.el.mission;
    el.classList.toggle('show', !!m);
    if (!m) return;
    if (this.el.missionTimer.textContent !== (m.timer ?? '')) this.el.missionTimer.textContent = m.timer ?? '';
    if (this.el.missionTank.textContent !== (m.tank ?? '')) this.el.missionTank.textContent = m.tank ?? '';
    this.el.missionTimer.style.display = m.timer ? '' : 'none';
    this.el.missionTank.style.display = m.tank ? '' : 'none';
    el.classList.toggle('urgent', !!m.urgent);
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
    if (!headline) { el.classList.remove('show'); return; }
    this.el.cardStars.textContent = headline;
    this.el.cardLines.replaceChildren(...lines.map((t) => Object.assign(document.createElement('div'), { textContent: t })));
    el.classList.add('show');
    this._cardT = setTimeout(() => el.classList.remove('show'), ms);
  }

  /** A one-off sound a mission asks for by name (wired to the audio by audio/index.js). */
  cue(name) {
    this.onCue?.(name);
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

  /** Pre-render the whole map once at RADAR_RES px per metre. */
  renderWorld() {
    const { minX, maxX, minZ, maxZ } = this.map.bounds;
    const c = document.createElement('canvas');
    c.width = Math.ceil((maxX - minX) * RADAR_RES);
    c.height = Math.ceil((maxZ - minZ) * RADAR_RES);
    const g = c.getContext('2d');
    g.scale(RADAR_RES, RADAR_RES);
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
    for (const p of this.map.blocks) poly(p, '#a9a4d0');
    for (const p of this.map.parks) poly(p, '#8fbf4a');
    for (const p of this.map.plazas ?? []) poly(p, '#cdc6e2');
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
    if (best?.bridge && area !== 'CHICAGO RIVER') area = 'CHICAGO RIVER';
    const underL = distToL(this.map.elevated, x, z) < 9;
    if (underL && area === 'THE LOOP') area = 'THE LOOP · UNDER THE L';
    return { street: (best?.name ?? '').toUpperCase(), area };
  }

  update(dt, s) {
    // FPS
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc >= 0.5) {
      this.text('fps', this.el.fps, `${Math.round(this.fpsFrames / this.fpsAcc)} FPS`);
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
    if (s.clock) this.text('clock', this.el.clock, s.clock);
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
    this.drawRadar(s);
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
    // traffic dots
    for (const c of s.traffic) {
      if (!c.path) continue;
      g.fillStyle = c.kind === 'taxi' ? '#ffd23f' : '#ffffff';
      g.fillRect(c.pos.x - s.x - 2.5, c.pos.z - s.z - 2.5, 5, 5);
    }
    g.fillStyle = '#f2a33a';
    for (const p of s.train) g.fillRect(p.x - s.x - 3.5, p.z - s.z - 3.5, 7, 7);
    g.fillStyle = '#ffffff';
    for (const p of s.boats ?? []) {
      g.beginPath();
      g.arc(p.x - s.x, p.z - s.z, 5, 0, Math.PI * 2);
      g.fill();
    }
    // mission extras: the taxi's waiting fares (small yellow diamonds with a dark rim), the tour bus's
    // unvisited sights (flashing magenta / white circles)
    const flash = Math.sin(performance.now() / 140) > 0;
    for (const p of s.blips ?? []) {
      const bx = p.x - s.x, bz = p.z - s.z, r = 9;
      if (p.kind === 'sight') {
        g.beginPath();
        g.arc(bx, bz, r, 0, Math.PI * 2);
        g.fillStyle = flash ? '#ff4fd8' : '#ffffff';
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
    g.restore();

    // mission target (suspect / fire / firehouse): a pulsing blip on the map while it's in range; out of
    // range it sits on the radar's outline ring, in its direction
    const pin = this.el.pin;
    if (s.target) {
      const dx = s.target.x - s.x, dz = s.target.z - s.z;
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 120);
      const kind = s.target.kind ?? 'suspect'; // suspect: red / blue · fire: orange / yellow · station: white / red · finish: yellow / black
      const col = kind === 'fire' ? (pulse > 0.5 ? '#ff7a1a' : '#ffd23f') : kind === 'station' ? (pulse > 0.5 ? '#ffffff' : '#ff3b4a')
        : kind === 'finish' ? (pulse > 0.5 ? '#ffe14a' : '#1d1d24') : kind === 'medical' ? (pulse > 0.5 ? '#ff3b4a' : '#ffffff')
        : kind === 'hospital' ? (pulse > 0.5 ? '#2a5ac8' : '#ffffff') : kind === 'fare' ? (pulse > 0.5 ? '#ffd23f' : '#1d1d24')
        : kind === 'dropoff' ? (pulse > 0.5 ? '#3ddc84' : '#ffffff') : kind === 'sight' ? (pulse > 0.5 ? '#ff4fd8' : '#ffffff')
        : kind === 'depot' ? (pulse > 0.5 ? '#ffd84a' : '#c8282f') : pulse > 0.5 ? '#ff3b4a' : '#3a7dff';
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
