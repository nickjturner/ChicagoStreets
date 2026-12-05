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
        <button class="hud-mode" type="button" title="Switch mode (M)"></button>
      </div>
      <div class="hud-radar"><canvas></canvas></div>
      <div class="hud-speedo">
        <div class="hud-speed"><span class="hud-speed-num outline-w">0</span><span class="hud-speed-unit outline-y">MPH</span></div>
        <div class="hud-bar"><div class="hud-bar-fill"></div></div>
        <div class="hud-gear outline-y">D</div>
      </div>
      <div class="hud-toast outline-w"></div>
      <div class="hud-help">WASD / ARROWS drive &nbsp;·&nbsp; SPACE handbrake &nbsp;·&nbsp; R reset &nbsp;·&nbsp; T time of day &nbsp;·&nbsp; M mode</div>
      <a class="hud-attrib" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">Map data © OpenStreetMap contributors</a>
    `;
    document.body.appendChild(root);
    this.el = {
      area: root.querySelector('.hud-area'),
      street: root.querySelector('.hud-street'),
      fps: root.querySelector('.hud-fps'),
      clock: root.querySelector('.hud-clock'),
      mode: root.querySelector('.hud-mode'),
      toast: root.querySelector('.hud-toast'),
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
    if (document.documentElement.classList.contains('touch-device'))
      this.el.help.textContent = 'LEFT THUMB: drag to steer  ·  RIGHT THUMB: drag up to go, down to brake';
    setTimeout(() => this.el.help.classList.add('fade'), 9000);
  }

  /** Corner mode button label (the button itself toggles via onModeClick). */
  setMode(label) {
    this.el.mode.textContent = `${label} · M`;
  }

  /** Brief centred banner (dispatch calls, takedowns). null clears it. */
  toast(text, ms = 3000, kind = '') {
    clearTimeout(this._toastT);
    const el = this.el.toast;
    if (!text) { el.classList.remove('show'); return; }
    el.textContent = text;
    el.className = `hud-toast outline-w show ${kind}`;
    this._toastT = setTimeout(() => el.classList.remove('show'), ms);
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
    g.restore();

    // pursuit target: a pulsing blip inside the radar, an arrow on the rim pointing at it when outside
    if (s.target) {
      const dx = s.target.x - s.x, dz = s.target.z - s.z, d = Math.hypot(dx, dz);
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 120);
      const col = pulse > 0.5 ? '#ff3b4a' : '#3a7dff';
      if (d < RADAR_RANGE - 12) {
        g.save();
        g.translate(half, half);
        g.rotate(alpha);
        g.scale(scale, scale);
        g.beginPath();
        g.arc(dx, dz, 7 + pulse * 3, 0, Math.PI * 2);
        g.fillStyle = col;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 3;
        g.fill();
        g.stroke();
        g.restore();
      } else {
        const ca = Math.cos(alpha), sa = Math.sin(alpha);
        const sx = dx * ca - dz * sa, sy = dx * sa + dz * ca, ang = Math.atan2(sy, sx);
        const r = half - 13 * this.dpr, t = 9 * this.dpr;
        g.save();
        g.translate(half + Math.cos(ang) * r, half + Math.sin(ang) * r);
        g.rotate(ang);
        g.beginPath();
        g.moveTo(t, 0);
        g.lineTo(-t * 0.7, t * 0.8);
        g.lineTo(-t * 0.35, 0);
        g.lineTo(-t * 0.7, -t * 0.8);
        g.closePath();
        g.fillStyle = col;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2 * this.dpr;
        g.fill();
        g.stroke();
        g.restore();
      }
    }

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
