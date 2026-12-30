// library-dress.js — the Harold Washington Library's walls, after the user's photos (State St entrance, Van Buren
// face): what the merged static city can't carry, painted at high resolution onto shaped panels in their own group, the
// way the Chicago Theatre's sign and the casino are dressed. Each face is cut into bays, one great window to a bay:
//   • the granite front (n = 0, the footprint's edge), the detail seen from the street: rough rusticated blocks to the
//     springing, a plain band there, smooth granite above with little arched windows in threes, shop windows in the
//     rustication; an entrance arch in every bay, its smooth surround and cable moulding standing through the band (the
//     big door in the middle of State St); the doorway cut ~1 m deep, its brass doors and fanlight at the back;
//   • the brick front (a little behind the granite), seen only from afar (user, 2026-12-30: no detail above the base):
//     plain brick, the great window cut ~0.85 m deep through it, the green steel window at the back.
// Every bay is mirror-symmetric, so the atlas holds half of each and the panels are split down the middle. One atlas
// (and a half-size glow atlas: windows and doors lit after dark), one draw call. A headless build has no canvas: then
// nothing (the static recessed wall stands alone).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getGradientMap, nightLevel } from './materials.js';
import { groundAt } from './terrain.js';

/**
 * The Library's measures (m), shared with its static parts (landmarks.js). n is out from the footprint's edge: the
 * granite front stands on it, the brick front NU behind it, the recessed wall (the windows' and doors' backs) at BACK.
 */
export const LIB = {
  PW: 21, BASE: 10.5, TOP: 44, FR0: 3.0, FR1: 3.9,
  W: 6.6, HO: 4.8, Y0: 11.4, Y1: 37, // the glass's width; the cut's half width; sill, crown
  NU: -0.15, BACK: -1.0,
  small: { w: 3.0, ys: 3.3, band: 0.95 }, big: { w: 4.4, ys: 3.9, band: 1.3 }, // doorways: width, springing, surround
};
/** Bays along a face L long: count, pitch, middles (u, to the viewer's right from the face's middle). */
export function libraryBays(L) {
  const n = Math.max(2, Math.round(L / 20.5)), pitch = L / n;
  return { n, pitch, mids: Array.from({ length: n }, (_, i) => -L / 2 + pitch * (i + 0.5)) };
}

// --- painting helpers (metres, y up) ---------------------------------------------------------------------------------
const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const tone = (hex, f) => { const v = parseInt(hex.slice(1), 16); return `rgb(${[v >> 16, (v >> 8) & 255, v & 255].map((c) => Math.min(255, Math.round(c * f))).join(',')})`; };
/** A round-headed opening's outline: jambs from yb, the head's half ellipse (rx across, r up) springing at ys. */
function arched(g, c, yb, ys, r, rx = r, close = true) {
  g.beginPath(); g.moveTo(c - rx, yb); g.lineTo(c - rx, ys); g.ellipse(c, ys, rx, r, 0, Math.PI, 0, true); g.lineTo(c + rx, yb);
  if (close) g.closePath();
}
function speckle(g, R, x, y, w, h, n, size, cols) {
  for (let i = 0; i < n; i++) { g.fillStyle = cols[(R() * cols.length) | 0]; const s = size * (0.6 + R() * 0.8); g.fillRect(x + R() * w, y + R() * h, s, s); }
}

// --- the brick front: one bay, BASE … TOP (y from BASE); plain, seen only from afar ------------------------------------
function paintUpper(g, emit) {
  const { PW, HO } = LIB, H = LIB.TOP - LIB.BASE, c = PW / 2, yb = LIB.Y0 - LIB.BASE, ys = LIB.Y1 - LIB.BASE - HO;
  g.fillStyle = emit ? '#000' : '#a04d39'; g.fillRect(-1, -1, PW + 2, H + 2);
  if (emit) return;
  // the cornice's shade over the wall's top
  const ao = g.createLinearGradient(0, H, 0, H - 3.2); ao.addColorStop(0, 'rgba(30,8,4,0.45)'); ao.addColorStop(1, 'rgba(30,8,4,0)');
  g.fillStyle = ao; g.fillRect(-1, H - 3.2, PW + 2, 3.2);
  // the window's cut: a lit arris round it; inside, the reveal's own darker brick (the cut's returns are painted from here)
  g.lineWidth = 0.2; g.strokeStyle = '#c9806a'; arched(g, c, yb, ys, HO + 0.1, HO + 0.1, false); g.stroke();
  g.fillStyle = '#8c4130'; arched(g, c, yb - 0.5, ys, HO); g.fill();
}

// --- the window at the back of its cut: Y0 … Y1, 2·HO wide; a few bold bars, read from afar ---------------------------
function paintWindow(g, emit) {
  const Wm = 2 * LIB.HO, H = LIB.Y1 - LIB.Y0, c = LIB.HO, ys = H - LIB.HO, rg = LIB.W / 2, sill = 0.45, R = rng(11);
  g.fillStyle = emit ? '#000' : '#86402b'; g.fillRect(-1, -1, Wm + 2, H + 2);
  if (!emit) { g.fillStyle = '#c48a72'; g.fillRect(-1, -1, Wm + 2, sill + 1); }
  g.save(); arched(g, c, sill, ys, rg); g.clip();
  if (emit) { // the reading rooms lit after dark, some storeys dimmer than others
    g.fillStyle = '#efbb70'; g.fillRect(0, 0, Wm, H);
    for (let y = sill; y < H; y += 4.3) { g.fillStyle = `rgba(0,0,0,${R() * 0.45})`; g.fillRect(0, y, Wm, 4.3); }
  } else {
    const gr = g.createLinearGradient(0, sill, 0, H); gr.addColorStop(0, '#4a5563'); gr.addColorStop(0.55, '#5f6c7a'); gr.addColorStop(1, '#8794a2');
    g.fillStyle = gr; g.fillRect(0, 0, Wm, H);
  }
  const steel = emit ? '#000' : '#3a584a';
  g.fillStyle = steel;
  for (const x of [c - rg / 3, c + rg / 3]) g.fillRect(x - 0.12, sill, 0.24, H);
  for (let y = sill + 4.3; y < ys; y += 4.3) g.fillRect(0, y - 0.15, Wm, 0.3);
  g.fillRect(0, ys - 0.15, Wm, 0.3);
  g.strokeStyle = steel; g.lineWidth = 0.14;
  for (let k = 1; k < 5; k++) { const q = (Math.PI * k) / 5; g.beginPath(); g.moveTo(c, ys); g.lineTo(c + Math.cos(q) * rg, ys + Math.sin(q) * rg); g.stroke(); }
  g.restore();
  g.strokeStyle = steel; g.lineWidth = 0.3; arched(g, c, sill, ys, rg - 0.12, rg - 0.12, false); g.stroke();
}

// --- the granite front: one bay, 0 … BASE, its doorway in the middle --------------------------------------------------
function paintBase(g, emit, big) {
  const { PW, FR0, FR1 } = LIB, H = LIB.BASE, c = PW / 2, { w, ys, band } = big ? LIB.big : LIB.small, rD = w / 2, e = rD + band, R = rng(big ? 23 : 17);
  g.fillStyle = emit ? '#000' : '#b6735f'; g.fillRect(-1, -1, PW + 2, H + 2);
  if (!emit) {
    // smooth granite over the band: no joints, a faint grain
    speckle(g, R, -1, FR1, PW + 2, H - FR1 + 1, 6000, 0.035, ['rgba(70,30,24,0.18)', 'rgba(235,195,175,0.18)', 'rgba(160,80,64,0.22)']);
    // the rusticated blocks under it: rough faces, deep joints, each lit on its upper edge
    g.fillStyle = '#4a261d'; g.fillRect(-1, -1, PW + 2, FR0 + 1);
    for (let y = 0, row = 0; y < FR0 - 0.1; y += 0.75, row++) {
      for (let x = -R() * 1.4; x < PW + 1; ) {
        const L = 1.15 + R() * 0.7, h = 0.75, j = 0.05;
        g.fillStyle = tone('#a8624e', 0.88 + R() * 0.22); g.fillRect(x + j, y + j, L - 2 * j, h - 2 * j);
        speckle(g, R, x + j, y + j, L - 2 * j, h - 2 * j, 140, 0.05, ['rgba(60,25,20,0.4)', 'rgba(230,185,165,0.35)', 'rgba(120,60,48,0.45)']);
        for (let k = 0; k < 4; k++) { g.fillStyle = `rgba(${R() < 0.5 ? '70,30,24' : '220,170,150'},0.18)`; g.beginPath(); g.ellipse(x + j + R() * (L - 0.2), y + j + R() * (h - 0.2), 0.12 + R() * 0.2, 0.06 + R() * 0.1, R(), 0, Math.PI * 2); g.fill(); }
        g.fillStyle = 'rgba(240,195,175,0.38)'; g.fillRect(x + j, y + h - j - 0.07, L - 2 * j, 0.07); g.fillRect(x + j, y + j, 0.05, h - 2 * j);
        g.fillStyle = 'rgba(45,18,12,0.45)'; g.fillRect(x + j, y + j, L - 2 * j, 0.08); g.fillRect(x + L - j - 0.07, y + j, 0.07, h - 2 * j);
        x += L;
      }
    }
    // a plain band at the springing, its edges lit and shadowed
    g.fillStyle = '#bf806b'; g.fillRect(-1, FR0, PW + 2, FR1 - FR0);
    g.fillStyle = 'rgba(240,200,180,0.45)'; g.fillRect(-1, FR1 - 0.08, PW + 2, 0.08);
    g.fillStyle = 'rgba(45,18,12,0.4)'; g.fillRect(-1, FR0, PW + 2, 0.08);
    // the doorway's smooth surround: jambs to the ground, the arch's voussoirs, imposts, a cable moulding round it
    const SM = '#c38672';
    g.fillStyle = SM; g.fillRect(c - e, -1, band, ys + 1); g.fillRect(c + rD, -1, band, ys + 1);
    g.beginPath(); g.arc(c, ys, e, 0, Math.PI); g.arc(c, ys, rD, Math.PI, 0, true); g.closePath(); g.fill();
    speckle(g, R, c - e, 0, 2 * e, ys + e, 2600, 0.03, ['rgba(90,40,30,0.3)', 'rgba(240,205,185,0.3)']);
    g.strokeStyle = 'rgba(85,38,28,0.55)'; g.lineWidth = 0.03;
    const nv = big ? 15 : 11;
    for (let k = 1; k < nv; k++) { const q = (Math.PI * k) / nv; g.beginPath(); g.moveTo(c + Math.cos(q) * rD, ys + Math.sin(q) * rD); g.lineTo(c + Math.cos(q) * e, ys + Math.sin(q) * e); g.stroke(); }
    for (let y = 0.62; y < ys; y += 0.62) for (const x of [c - e, c + rD]) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + band, y); g.stroke(); }
    g.fillStyle = '#d7a18b'; for (const x of [c - e - 0.12, c + rD]) g.fillRect(x, ys - 0.28, band + 0.12, 0.28);
    g.fillStyle = 'rgba(50,20,14,0.45)'; for (const x of [c - e - 0.12, c + rD]) g.fillRect(x, ys - 0.32, band + 0.12, 0.05);
    g.strokeStyle = 'rgba(245,215,200,0.6)'; g.lineWidth = 0.05; g.beginPath(); g.arc(c, ys, rD + 0.05, 0, Math.PI); g.stroke();
    const cable = (draw) => { g.lineWidth = 0.17; g.strokeStyle = '#d6a08b'; draw(); g.stroke(); };
    cable(() => { g.beginPath(); g.moveTo(c - e - 0.08, FR1 + 0.15); g.lineTo(c - e - 0.08, ys); g.arc(c, ys, e + 0.08, Math.PI, 0, true); g.lineTo(c + e + 0.08, FR1 + 0.15); });
    g.strokeStyle = 'rgba(75,32,24,0.7)'; g.lineWidth = 0.035;
    for (let s = 0; s < Math.PI * (e + 0.08); s += 0.13) { const q = Math.PI - s / (e + 0.08), x = c + Math.cos(q) * (e + 0.08), y = ys + Math.sin(q) * (e + 0.08), tx = -Math.sin(q), ty = Math.cos(q); g.beginPath(); g.moveTo(x - 0.08 * Math.cos(q) - 0.05 * tx, y - 0.08 * Math.sin(q) - 0.05 * ty); g.lineTo(x + 0.08 * Math.cos(q) + 0.05 * tx, y + 0.08 * Math.sin(q) + 0.05 * ty); g.stroke(); }
    for (const x of [c - e - 0.08, c + e + 0.08]) for (let y = FR1 + 0.2; y < ys; y += 0.13) { g.beginPath(); g.moveTo(x - 0.08, y - 0.05); g.lineTo(x + 0.08, y + 0.05); g.stroke(); }
    // the base's cornice band; the sidewalk's grime along the foot
    g.fillStyle = '#cb9480'; g.fillRect(-1, H - 0.6, PW + 2, 0.6); g.fillStyle = 'rgba(50,20,14,0.5)'; g.fillRect(-1, H - 0.66, PW + 2, 0.06);
    const gr = g.createLinearGradient(0, 0, 0, 0.7); gr.addColorStop(0, 'rgba(40,20,15,0.35)'); gr.addColorStop(1, 'rgba(40,20,15,0)'); g.fillStyle = gr; g.fillRect(-1, -1, PW + 2, 1.7);
    // the doorway's cut, painted as its returns' stone
    g.fillStyle = '#b0705c'; arched(g, c, -1, ys, rD); g.fill();
    g.fillStyle = 'rgba(80,36,26,0.4)'; for (let y = 0.62; y < ys + rD; y += 0.62) g.fillRect(c - rD, y, w, 0.03);
  }
  // little arched windows in threes over the frieze; shop windows in the rustication
  for (const x of [2.4, 3.8, 5.2, PW - 5.2, PW - 3.8, PW - 2.4]) {
    const yb = 5.4, h = 2.5, ww = 1.1, s = yb + h - ww / 2;
    if (!emit) { g.fillStyle = '#d29c86'; arched(g, x, yb - 0.1, s, ww / 2 + 0.17); g.fill(); g.fillStyle = '#3f2019'; arched(g, x, yb, s, ww / 2 + 0.04); g.fill(); }
    g.fillStyle = emit ? '#f2c47c' : '#3b4654'; arched(g, x, yb + 0.06, s, ww / 2 - 0.05); g.fill();
    g.fillStyle = emit ? '#000' : '#2f4a3f'; g.fillRect(x - 0.025, yb, 0.05, h); g.fillRect(x - ww / 2, s - 0.03, ww, 0.06);
    if (!emit) { g.fillStyle = '#dba68f'; g.fillRect(x - ww / 2 - 0.22, yb - 0.2, ww + 0.44, 0.14); }
  }
  for (const x of [3.8, PW - 3.8]) {
    if (!emit) { g.fillStyle = '#c38672'; g.fillRect(x - 1.6, 0.5, 3.2, 2.35); g.fillStyle = '#331d17'; g.fillRect(x - 1.42, 0.68, 2.84, 2.02); }
    g.fillStyle = emit ? '#f0c27e' : '#313b46'; g.fillRect(x - 1.32, 0.76, 2.64, 1.86);
    g.fillStyle = emit ? '#000' : '#2b3f36'; g.fillRect(x - 1.32, 2.12, 2.64, 0.08); g.fillRect(x - 0.03, 0.76, 0.06, 1.86);
  }
}

// --- a doorway at the back of its cut: brass doors and fanlight, carved rosettes round them ---------------------------
function paintDoor(g, emit, big) {
  const { w, ys } = big ? LIB.big : LIB.small, c = w / 2, H = ys + w / 2, so = 0.3, ri = c - so, leafH = ys - 0.3;
  g.fillStyle = emit ? '#000' : '#7a3f31'; g.fillRect(-1, -1, w + 2, H + 2);
  if (!emit) {
    const rosette = (x, y) => {
      g.fillStyle = '#b06a55'; for (let k = 0; k < 6; k++) { const q = (k * Math.PI) / 3; g.beginPath(); g.arc(x + Math.cos(q) * 0.065, y + Math.sin(q) * 0.065, 0.055, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#5a2a20'; g.beginPath(); g.arc(x, y, 0.035, 0, Math.PI * 2); g.fill();
    };
    const rm = c - so / 2;
    for (let s = 0.2; s < Math.PI * rm; s += 0.36) { const q = s / rm; rosette(c + Math.cos(q) * rm, ys + Math.sin(q) * rm); }
    for (let y = 0.3; y < ys; y += 0.36) { rosette(so / 2, y); rosette(w - so / 2, y); }
    g.strokeStyle = 'rgba(230,180,160,0.6)'; g.lineWidth = 0.03; arched(g, c, 0, ys, ri + 0.02, ri + 0.02, false); g.stroke();
  }
  // the glass behind the brass: the lobby's light after dark
  g.save(); arched(g, c, 0, ys, ri); g.clip();
  if (emit) { g.fillStyle = '#ffd28c'; g.fillRect(0, 0, w, H); } else {
    const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#262c33'); gr.addColorStop(1, '#46505c'); g.fillStyle = gr; g.fillRect(0, 0, w, H);
  }
  const brass = emit ? '#000' : '#c49a4c', hi = emit ? '#000' : '#eccb84', dk = emit ? '#000' : '#7b5822';
  const n = big ? 4 : 2, x0 = so, x1 = w - so, lw = (x1 - x0) / n;
  for (let k = 0; k <= n; k++) { const x = x0 + k * lw; g.fillStyle = brass; g.fillRect(x - 0.06, 0, 0.12, ys); g.fillStyle = hi; g.fillRect(x - 0.06, 0, 0.03, ys); }
  for (let k = 0; k < n; k++) {
    const x = x0 + k * lw;
    g.fillStyle = brass; g.fillRect(x, 0, lw, 0.3); g.fillStyle = dk; g.fillRect(x, 0.3, lw, 0.03);
    g.fillStyle = hi; g.fillRect(k < n / 2 ? x + lw - 0.2 : x + 0.16, 0.95, 0.04, 0.7);
  }
  g.fillStyle = brass; g.fillRect(0, leafH, w, 0.2); g.fillStyle = hi; g.fillRect(0, leafH + 0.16, w, 0.04);
  g.strokeStyle = brass; g.lineWidth = 0.07;
  for (let k = 1; k < 7; k++) { const q = (Math.PI * k) / 7; g.beginPath(); g.moveTo(c, ys); g.lineTo(c + Math.cos(q) * ri, ys + Math.sin(q) * ri); g.stroke(); }
  g.beginPath(); g.arc(c, ys, ri * 0.5, 0, Math.PI); g.stroke();
  g.fillStyle = emit ? '#fff2cc' : '#e9dcc0'; g.beginPath(); g.ellipse(c, ys + ri * 0.2, 0.26, 0.11, 0, 0, Math.PI * 2); g.fill();
  g.restore();
  g.strokeStyle = brass; g.lineWidth = 0.12; arched(g, c, 0, ys, ri - 0.06, ri - 0.06, false); g.stroke();
}

// --- the atlas ------------------------------------------------------------------------------------------------------
const AW = 1024, AH = 1024;
const REGIONS = { // px in the atlas; metres across (each region holds its bay's or opening's left half) and up
  base: { x: 3, y: 3, w: 462, h: 462, mw: LIB.PW / 2, mh: LIB.BASE },
  baseBig: { x: 3, y: 471, w: 462, h: 462, mw: LIB.PW / 2, mh: LIB.BASE },
  doorBig: { x: 471, y: 3, w: 123, h: 342, mw: LIB.big.w / 2, mh: LIB.big.ys + LIB.big.w / 2 },
  door: { x: 600, y: 3, w: 84, h: 269, mw: LIB.small.w / 2, mh: LIB.small.ys + LIB.small.w / 2 },
  upper: { x: 690, y: 3, w: 126, h: 402, mw: LIB.PW / 2, mh: LIB.TOP - LIB.BASE },
  window: { x: 822, y: 3, w: 134, h: 717, mw: LIB.HO, mh: LIB.Y1 - LIB.Y0 },
};
const PAINT = {
  upper: (g, emit) => paintUpper(g, emit), window: (g, emit) => paintWindow(g, emit),
  base: (g, emit) => paintBase(g, emit, false), baseBig: (g, emit) => paintBase(g, emit, true),
  door: (g, emit) => paintDoor(g, emit, false), doorBig: (g, emit) => paintDoor(g, emit, true),
};
/** A region's uv for (u, y) metres in it. */
const uvIn = (r, u, y) => [(r.x + (u / r.mw) * r.w) / AW, 1 - (r.y + r.h - (y / r.mh) * r.h) / AH];

function atlas() {
  const out = [];
  for (const emit of [false, true]) {
    const k = emit ? 0.5 : 1, cv = document.createElement('canvas');
    cv.width = AW * k; cv.height = AH * k;
    const g = cv.getContext('2d');
    for (const [name, r] of Object.entries(REGIONS)) {
      g.save();
      g.beginPath(); g.rect((r.x - 3) * k, (r.y - 3) * k, (r.w + 6) * k, (r.h + 6) * k); g.clip(); // (a 3 px gutter of the region's own edge)
      const sx = (r.w / r.mw) * k, sy = (r.h / r.mh) * k;
      g.setTransform(sx, 0, 0, -sy, r.x * k, (r.y + r.h) * k);
      PAINT[name](g, emit);
      g.restore();
    }
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    out.push(t);
  }
  return out;
}

// --- the panels -----------------------------------------------------------------------------------------------------
/** Points round a round-headed opening (u, y): up the left jamb from yb, over the head (rx across, r up), down the right. */
function archLoop(c, yb, ys, r, rx, segs) {
  const p = [[c - rx, yb]];
  for (let i = 0; i <= segs; i++) { const q = Math.PI - (Math.PI * i) / segs; p.push([c + Math.cos(q) * rx, ys + Math.sin(q) * r]); }
  p.push([c + rx, yb]);
  return p;
}
/** Collects triangles in a face's frame (u to the viewer's right, y up, n out of the wall). */
class Panels {
  constructor() { this.pos = []; this.nrm = []; this.uv = []; }
  tri(a, b, c, n) { // (wound to face n)
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const vs = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] >= 0 ? [a, b, c] : [a, c, b];
    for (const v of vs) { this.pos.push(v[0], v[1], v[2]); this.nrm.push(n[0], n[1], n[2]); this.uv.push(v[3], v[4]); }
  }
  /** A flat front at n: the outline (u, y) less its holes; uv(u, y). */
  front(outline, holes, n, uv) {
    const V = (p) => new THREE.Vector2(p[0], p[1]);
    const o = outline.map(V), hs = holes.map((h) => h.map(V));
    if (THREE.ShapeUtils.isClockWise(o)) o.reverse();
    for (const h of hs) if (!THREE.ShapeUtils.isClockWise(h)) h.reverse();
    const all = [o, ...hs].flat(), P = (i) => [all[i].x, all[i].y, n, ...uv(all[i].x, all[i].y)];
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(o, hs)) this.tri(P(a), P(b), P(c), [0, 0, 1]);
  }
  /** The cut's returns round an opening's loop (open at its foot), n0 … n1, facing into the opening; uv(u, y, f) (f: 0 … 1 out). */
  returns(loop, n0, n1, ref, uv, closed = false) {
    const m = closed ? loop.length : loop.length - 1;
    for (let i = 0; i < m; i++) {
      const a = loop[i], b = loop[(i + 1) % loop.length];
      let nx = -(b[1] - a[1]), ny = b[0] - a[0];
      const L = Math.hypot(nx, ny) || 1; nx /= L; ny /= L;
      if (nx * (ref[0] - (a[0] + b[0]) / 2) + ny * (ref[1] - (a[1] + b[1]) / 2) < 0) { nx = -nx; ny = -ny; }
      const A0 = [a[0], a[1], n0, ...uv(a[0], a[1], 0)], B0 = [b[0], b[1], n0, ...uv(b[0], b[1], 0)];
      const A1 = [a[0], a[1], n1, ...uv(a[0], a[1], 1)], B1 = [b[0], b[1], n1, ...uv(b[0], b[1], 1)];
      this.tri(A0, B0, B1, [nx, ny, 0]); this.tri(A0, B1, A1, [nx, ny, 0]);
    }
  }
  quad(u0, u1, y0, y1, n, uv) {
    const P = (u, y) => [u, y, n, ...uv(u, y)];
    this.tri(P(u0, y0), P(u1, y0), P(u1, y1), [0, 0, 1]); this.tri(P(u0, y0), P(u1, y1), P(u0, y1), [0, 0, 1]);
  }
  geometry(M) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g.applyMatrix4(M);
  }
}

/**
 * The Library's dressing. faces: [{ x, z, nx, nz, L, main }] — each wall's middle on the footprint's edge, its outward
 * normal, its length; main: the State St face (the big door in its middle bay).
 */
export function libraryDress(faces) {
  const group = new THREE.Group();
  group.name = 'library-dress';
  // (a headless build has no canvas, or a stand-in that can't paint: then nothing)
  const probe = typeof document === 'undefined' ? null : document.createElement('canvas')?.getContext?.('2d');
  if (!probe || !probe.createLinearGradient?.(0, 0, 0, 1)) return group;
  const { BASE, TOP, Y0, Y1, HO, NU, BACK, PW } = LIB;
  const geos = [];
  for (const f of faces) {
    const { n: nW, pitch, mids } = libraryBays(f.L), k = pitch / PW, P = new Panels();
    for (const [i, c] of mids.entries()) {
      const big = f.main && i === (nW - 1) / 2, D = big ? LIB.big : LIB.small, rD = D.w / 2;
      // (u → the tile's metres, folded about the bay's middle: the atlas holds the left half. Every panel is split down
      // the middle, the openings' crowns are vertices of their loops, so no triangle straddles the fold)
      const a = c - pitch / 2, b = c + pitch / 2, tu = (u) => { const t = ((u - a) / pitch) * PW; return Math.min(t, PW - t); };
      // the brick front, the window cut through it, the window at the back
      const ua = i === 0 ? -f.L / 2 - NU : a, ub = i === nW - 1 ? f.L / 2 + NU : b; // (the corners: the two fronts meet)
      const ys = Y1 - HO, win = archLoop(c, Y0, ys, HO, HO * k, 8), wm = win.length >> 1, up = REGIONS.upper, uvU = (u, y) => uvIn(up, tu(u), y - BASE);
      P.front([[ua, BASE], [c, BASE], [c, Y0], ...win.slice(0, wm + 1), [c, TOP], [ua, TOP]], [], NU, uvU);
      P.front([[c, BASE], [ub, BASE], [ub, TOP], [c, TOP], ...win.slice(wm), [c, Y0]], [], NU, uvU);
      P.returns(win, BACK, NU, [c, ys - 0.01], (u, y, q) => uvIn(up, PW / 2 - 0.3 - (1 - q) * 0.6, Math.max(Y0, y) - BASE), true);
      const uvW = (u, y) => uvIn(REGIONS.window, HO - Math.abs(u - c) / k, y - Y0);
      P.quad(c - HO * k, c, Y0, Y1, BACK + 0.02, uvW); P.quad(c, c + HO * k, Y0, Y1, BACK + 0.02, uvW);
      // the granite front with its doorway's notch, the doorway's cut, the doors at the back
      const ba = i === 0 ? -f.L / 2 : a, bb = i === nW - 1 ? f.L / 2 : b, bs = big ? REGIONS.baseBig : REGIONS.base, uvB = (u, y) => uvIn(bs, tu(u), y);
      const door = archLoop(c, 0, D.ys, rD, rD * k, 10), dm = door.length >> 1;
      P.front([[ba, 0], ...door.slice(0, dm + 1), [c, BASE], [ba, BASE]], [], 0, uvB);
      P.front([...door.slice(dm), [bb, 0], [bb, BASE], [c, BASE]], [], 0, uvB);
      P.returns(door, BACK, 0, [c, D.ys - 0.01], (u, y, q) => uvIn(bs, PW / 2 - 0.2 - (1 - q) * 0.6, y));
      const dr = big ? REGIONS.doorBig : REGIONS.door, uvD = (u, y) => uvIn(dr, rD - Math.abs(u - c) / k, y);
      P.quad(c - rD * k, c, 0, D.ys + rD, BACK + 0.02, uvD); P.quad(c, c + rD * k, 0, D.ys + rD, BACK + 0.02, uvD);
    }
    const M = new THREE.Matrix4().makeBasis(new THREE.Vector3(f.nz, 0, -f.nx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(f.nx, 0, f.nz)).setPosition(f.x, groundAt(f.x, f.z), f.z);
    geos.push(P.geometry(M));
  }
  const [map, emap] = atlas();
  const mat = new THREE.MeshToonMaterial({ map, emissiveMap: emap, emissive: 0xffffff, gradientMap: getGradientMap() });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightLevel;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= mix(0.0, 0.9, uNight);');
  };
  mat.customProgramCacheKey = () => 'library-dress';
  const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
  group.add(mesh);
  group.updateMatrixWorld(true);
  if (import.meta.env?.DEV) console.info(`library dress: ${mesh.geometry.getAttribute('position').count / 3} tris, 1 draw call`);
  return group;
}
