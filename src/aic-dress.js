// aic-dress.js — the Art Institute front's stone faces (aic-front.js cuts them), painted at high resolution the way the
// Library's walls are (library-dress.js): smooth plain walls (no blocks or joints), the
// carved reliefs of robed figures, winged figures in the loggia's spandrels, wreaths, swags and egg-and-dart along the
// friezes and cornices, the bronze doors. The pavilion is mirror-symmetric, so the atlas holds half of it, and one bay
// of the wings. One atlas (and a quarter-size glow atlas: doors and windows after dark), one draw call. A headless
// build has no canvas: then nothing (the walls behind stand alone).
import { DEEP, Dress, GLASS, brackets, LIGHT, LINE, STONE, carved, eggs, moulding, plain, rng, wreath } from './facade-kit.js';

/** The front's measures (m), shared with its shapes (aic-front.js). u: from the pavilion's middle, or across a bay. */
export const AIC = {
  HW: 15.1, // the painted half's width (the ground floor's; the upper floors use less of it)
  G1: 8.2, S0: 8.75, S1: 16.4, F1: 17.8, // tops: the ground floor; the string course; the loggia; the frieze
  P: 5.4, E: 8.85, // the arches' pitch; the loggia's half width
  door: { w: 3, y0: 2.22, ys: 5.5 }, blind: { c: 11.4, w: 2.9, y0: 2.9, ys: 5.5 }, arch: { w: 4, y0: 8.75, ys: 14 },
  BAY: 4.2, W1: 17.4, wing: { w: 2.7, y0: 9.3, ys: 12.8 }, win: { w: 2.1, y0: 3.6, y1: 6.8 },
  PX: 16.05, PY: 18.8, PH: 6.3, // the pediment's half width, foot and height
  RW: 4.4, RH: 1.86, // a relief
};
const AW = 2048, AH = 1024;
const REGION = {
  dent: { x: 1390, y: 472, w: 210, h: 18, mw: 4.2, y0: 0, mh: 0.35 },
  // px in the atlas; m: its metres across and up, from (0, y0)
  ground: { x: 4, y: 4, w: 846, h: 459, mw: AIC.HW, y0: 0, mh: 8.2 },
  loggia: { x: 4, y: 472, w: 496, h: 428, mw: AIC.E, y0: 8.75, mh: 7.65 },
  side: { x: 508, y: 472, w: 336, h: 428, mw: 6.3, y0: 8.75, mh: 7.65 },
  gable: { x: 858, y: 4, w: 756, h: 298, mw: AIC.PX, y0: 18.8, mh: 6.3 },
  frieze: { x: 858, y: 310, w: 756, h: 78, mw: AIC.HW, y0: 16.4, mh: 1.4 },
  cornice: { x: 858, y: 396, w: 756, h: 40, mw: AIC.PX, y0: 18.15, mh: 0.65 },
  relief: { x: 858, y: 472, w: 520, h: 220, mw: AIC.RW, y0: 0, mh: AIC.RH },
  wing: { x: 1622, y: 4, w: 240, h: 994, mw: AIC.BAY, y0: 0, mh: 17.4 },
  door: { x: 1870, y: 4, w: 144, h: 459, mw: 1.5, y0: 2.22, mh: 4.78 },
  win: { x: 1870, y: 472, w: 170, h: 259, mw: 2.1, y0: 3.6, mh: 3.2 },
};

/** A robed figure in relief, its feet at (x, y), h tall, facing `f` (±1), its near arm by `pose` (0 down, 1 out, 2 up). */
function robed(g, x, y, h, f, pose, R) {
  const X = (u) => x + u * f * h, Y = (v) => y + v * h;
  carved(g, () => { g.beginPath(); g.moveTo(X(-0.15), Y(0)); g.quadraticCurveTo(X(-0.16), Y(0.35), X(-0.09), Y(0.55)); g.quadraticCurveTo(X(-0.15), Y(0.7), X(-0.1), Y(0.82)); g.lineTo(X(0.08), Y(0.82)); g.quadraticCurveTo(X(0.14), Y(0.68), X(0.1), Y(0.55)); g.quadraticCurveTo(X(0.19), Y(0.3), X(0.21), Y(0)); g.closePath(); }, 0.045);
  g.strokeStyle = LINE; g.lineWidth = 0.02; // the robe's folds
  for (let k = 0; k < 6; k++) { const u = -0.1 + k * 0.052; g.beginPath(); g.moveTo(X(u * 0.55), Y(0.58 - R() * 0.05)); g.quadraticCurveTo(X(u * 0.7 + 0.02), Y(0.3), X(u * 1.15 + 0.02), Y(0.02)); g.stroke(); }
  g.beginPath(); g.moveTo(X(-0.1), Y(0.78)); g.quadraticCurveTo(X(0.05), Y(0.66), X(0.1), Y(0.56)); g.moveTo(X(-0.09), Y(0.57)); g.quadraticCurveTo(X(0), Y(0.53), X(0.1), Y(0.56)); g.stroke();
  const E = pose === 2 ? [0.2, 0.86] : pose === 1 ? [0.2, 0.68] : [0.13, 0.62], H = pose === 2 ? [0.16, 1.02] : pose === 1 ? [0.33, 0.72] : [0.19, 0.46];
  for (const [w, c] of [[0.085, 'rgba(92,72,44,0.8)'], [0.06, LIGHT]]) { g.strokeStyle = c; g.lineWidth = w * h; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(X(0.05), Y(0.76)); g.lineTo(X(E[0]), Y(E[1])); g.lineTo(X(H[0]), Y(H[1])); g.stroke(); }
  g.lineCap = 'butt';
  carved(g, () => { g.beginPath(); g.ellipse(X(0.015), Y(0.915), 0.062 * h, 0.08 * h, 0, 0, Math.PI * 2); }, 0.03);
  g.fillStyle = '#c9b68c'; g.beginPath(); g.ellipse(X(-0.015), Y(0.95), 0.066 * h, 0.05 * h, 0.3 * f, 0, Math.PI * 2); g.fill(); // hair
}
// --- the pieces ------------------------------------------------------------------------------------------------------------
const PAINT = {
  dent: brackets(5, 4.2, 0.35, '#e6dabc', '#c2b28c'),
  ground(g, emit) {
    if (emit) return;
    const { door, blind, P, G1, HW } = AIC;
    plain(g, -1, HW + 1, 0, G1);
    moulding(g, -1, HW + 1, -0.1, 1.17, '#d3c39c');
    for (const { c, w, y0, ys } of [{ c: 0, ...door }, { c: P, ...door }, { ...blind }]) { // each arch: a moulding round it
      const r0 = w / 2;
      g.strokeStyle = LIGHT; g.lineWidth = 0.16; g.beginPath(); g.moveTo(c - r0 - 0.08, y0); g.lineTo(c - r0 - 0.08, ys); g.arc(c, ys, r0 + 0.08, Math.PI, 0, true); g.lineTo(c + r0 + 0.08, y0); g.stroke();
      g.strokeStyle = LINE; g.lineWidth = 0.035; g.beginPath(); g.moveTo(c - r0 - 0.17, y0); g.lineTo(c - r0 - 0.17, ys); g.arc(c, ys, r0 + 0.17, Math.PI, 0, true); g.lineTo(c + r0 + 0.17, y0); g.stroke();
    }
  },
  loggia(g, emit) {
    if (emit) return;
    const { arch, P, E, S0, S1 } = AIC, r = arch.w / 2;
    plain(g, -1, E + 1, S0, S1);
    for (const c of [0, P]) {
      // the spandrels: a winged figure leaning on the arch either side, her wing up into the corner, drapery behind
      for (const s of [-1, 1]) {
        const q = (a, d) => [c + s * Math.cos(a) * (r + d), arch.ys + Math.sin(a) * (r + d)];
        g.fillStyle = '#c4b184'; g.beginPath(); g.moveTo(...q(0.12, 0.36)); for (let a = 0.12; a < 1.25; a += 0.08) g.lineTo(...q(a, 0.36)); g.lineTo(c + s * 0.6, S1 - 0.08); g.lineTo(c + s * 2.66, S1 - 0.08); g.lineTo(c + s * 2.66, arch.ys + 0.2); g.closePath(); g.fill();
        const [hx, hy] = [c + s * 2.12, 15.72];
        for (let k = 0; k < 6; k++) carved(g, () => { const a = 0.25 + k * 0.2; g.beginPath(); g.ellipse(hx + s * (0.1 + Math.cos(a) * 0.24), hy - 0.18 + Math.sin(a) * 0.3, 0.32, 0.055, s > 0 ? a : Math.PI - a, 0, Math.PI * 2); }, 0.02, '#e6d9b8');
        carved(g, () => { g.beginPath(); g.moveTo(hx - s * 0.12, hy - 0.1); g.lineTo(hx + s * 0.16, hy - 0.12); g.quadraticCurveTo(hx + s * 0.34, hy - 0.8, hx + s * 0.44, hy - 1.5); g.lineTo(hx + s * 0.2, hy - 1.5); g.quadraticCurveTo(hx - s * 0.02, hy - 0.8, hx - s * 0.12, hy - 0.1); g.closePath(); }, 0.04);
        g.strokeStyle = LINE; g.lineWidth = 0.025; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(hx + s * k * 0.06, hy - 0.4); g.quadraticCurveTo(hx + s * (0.14 + k * 0.05), hy - 0.9, hx + s * (0.24 + k * 0.07), hy - 1.45); g.stroke(); }
        for (const [w, col] of [[0.13, 'rgba(92,72,44,0.8)'], [0.09, LIGHT]]) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(hx, hy - 0.18); g.lineTo(hx - s * 0.42, hy + 0.12); g.lineTo(hx - s * 0.95, hy + 0.36); g.stroke(); }
        carved(g, () => { g.beginPath(); g.ellipse(hx - s * 0.04, hy + 0.1, 0.12, 0.15, 0, 0, Math.PI * 2); }, 0.03);
        // the pier: a panelled pilaster, its capital at the springing
        const a = c + s * r, b = c + s * 2.62, x0 = Math.min(a, b), w = Math.abs(b - a);
        g.fillStyle = LIGHT; g.fillRect(x0, S0, w, arch.ys - S0); g.strokeStyle = LINE; g.lineWidth = 0.04; g.strokeRect(x0 + 0.13, S0 + 0.75, w - 0.26, arch.ys - S0 - 1.35);
        moulding(g, x0 - 0.06, x0 + w + 0.06, S0 + 0.4, S0 + 0.55); eggs(g, x0 - 0.06, x0 + w + 0.06, arch.ys - 0.4, arch.ys - 0.18, 0.13); moulding(g, x0 - 0.08, x0 + w + 0.08, arch.ys - 0.18, arch.ys);
      }
      g.lineWidth = 0.1; g.setLineDash([0.09, 0.07]); g.strokeStyle = DEEP; g.beginPath(); g.arc(c, arch.ys, r + 0.42, 0, Math.PI); g.stroke(); g.setLineDash([]); // beads round the arch
    }
    moulding(g, -1, E + 1, S1 - 0.09, S1 + 0.1);
  },
  side(g, emit) {
    if (emit) return;
    plain(g, -1, 8, 8.75, 16.4);
    eggs(g, -1, 8, 13.2, 13.4, 0.2); moulding(g, -1, 8, 16.22, 16.42);
  },
  gable(g, emit) {
    if (emit) return;
    plain(g, -1, AIC.PX + 1, AIC.PY, AIC.PY + AIC.PH + 0.2);
  },
  frieze(g, emit) {
    if (emit) return;
    const y0 = AIC.S1, y1 = AIC.F1;
    g.fillStyle = STONE; g.fillRect(-1, y0 - 1, AIC.HW + 2, 4);
    moulding(g, -1, AIC.HW + 1, y0 - 0.1, y0 + 0.18); g.fillStyle = LINE; g.fillRect(-1, y0 + 0.3, AIC.HW + 2, 0.03);
    // swags hung between rosettes (where the real frieze has its lettering)
    const n = 7, s = 14.6 / n;
    for (let k = 0; k < n; k++) {
      const a = k * s, b = a + s;
      for (const [w, c] of [[0.2, 'rgba(80,60,34,0.6)'], [0.14, LIGHT]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(a + 0.3, y0 + 1.0); g.quadraticCurveTo((a + b) / 2, y0 + 0.28, b - 0.3, y0 + 1.0); g.stroke(); }
      g.fillStyle = DEEP; for (let q = 1; q < 12; q++) { const t = q / 12, x = a + 0.3 + t * (s - 0.6), y = y0 + 1.0 - 1.44 * t * (1 - t); g.beginPath(); g.arc(x, y, 0.03, 0, Math.PI * 2); g.fill(); }
      wreath(g, a, y0 + 0.86, 0.23);
    }
    eggs(g, -1, AIC.HW + 1, y1 - 0.2, y1 + 0.1, 0.18);
  },
  cornice(g, emit) {
    if (emit) return;
    g.fillStyle = STONE; g.fillRect(-1, 17, AIC.PX + 2, 3);
    eggs(g, -1, AIC.PX + 1, 18.15, 18.34, 0.2); moulding(g, -1, AIC.PX + 1, 18.34, 18.42);
    for (let x = 0.55; x < AIC.PX; x += 1.1) { carved(g, () => { g.beginPath(); g.arc(x, 18.6, 0.11, 0, Math.PI * 2); }, 0.02); g.fillStyle = LINE; g.beginPath(); g.arc(x, 18.58, 0.035, 0, Math.PI * 2); g.fill(); } // lion masks along the gutter
    moulding(g, -1, AIC.PX + 1, 18.73, 18.9);
  },
  relief(g, emit) {
    if (emit) return;
    const { RW, RH } = AIC, R = rng(31);
    g.fillStyle = LIGHT; g.fillRect(-1, -1, RW + 2, RH + 2);
    g.fillStyle = '#b9a578'; g.fillRect(0.14, 0.14, RW - 0.28, RH - 0.28);
    g.strokeStyle = LINE; g.lineWidth = 0.03; g.strokeRect(0.14, 0.14, RW - 0.28, RH - 0.28);
    [[0.48, 1, 1], [0.98, -1, 0], [1.5, 1, 2], [2.08, -1, 1], [2.62, 1, 0], [3.14, -1, 2], [3.78, -1, 1]].forEach(([x, f, p], i) => robed(g, x, 0.16, 1.44 + (i % 3) * 0.04, f, p, R));
  },
  wing(g, emit) {
    if (emit) return;
    const { BAY, W1, wing, win } = AIC, c = BAY / 2, r = wing.w / 2;
    plain(g, 0, BAY, 1.9, 8.2);
    g.strokeStyle = LIGHT; g.lineWidth = 0.18; g.strokeRect(c - win.w / 2 - 0.09, win.y0 - 0.09, win.w + 0.18, win.y1 - win.y0 + 0.18);
    plain(g, 0, BAY, 8.8, 15.5);
    // the piers: a panel, a moulded impost; the arch's mouldings; a wreath in the spandrel (half at each edge)
    for (const x of [0, BAY - (c - r)]) { const w = c - r; g.fillStyle = LIGHT; g.fillRect(x, 8.8, w, wing.ys - 8.8); eggs(g, x, x + w, wing.ys - 0.5, wing.ys - 0.3, 0.14); }
    for (const x of [0, BAY]) { g.strokeStyle = LINE; g.lineWidth = 0.04; g.strokeRect(x - 0.5, 9.5, 1, 2.5); wreath(g, x, 14.55, 0.42); }
    for (const [d, w, col] of [[0.44, 0.2, STONE], [0.55, 0.035, LINE], [0.36, 0.035, LINE]]) { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.arc(c, wing.ys, r + d, 0, Math.PI); g.stroke(); }
    // the frieze and the cornice
    g.fillStyle = STONE; g.fillRect(0, 15.5, BAY, W1 - 15.5); moulding(g, 0, BAY, 15.44, 15.62);
    for (let k = 0; k < 6; k++) { const x = (k + 0.5) * (BAY / 6); carved(g, () => { g.beginPath(); g.moveTo(x, 16.28); g.quadraticCurveTo(x + 0.24, 16.0, x + 0.1, 15.76); g.lineTo(x - 0.1, 15.76); g.quadraticCurveTo(x - 0.24, 16.0, x, 16.28); g.closePath(); }, 0.025); g.fillStyle = LINE; g.fillRect(x - 0.012, 15.78, 0.024, 0.4); }
    eggs(g, 0, BAY, 16.7, 16.9, 0.2); moulding(g, 0, BAY, 16.9, 16.98);
    for (let k = 0; k < 4; k++) { const x = (k + 0.5) * (BAY / 4); carved(g, () => { g.beginPath(); g.arc(x, 17.15, 0.1, 0, Math.PI * 2); }, 0.02); }
    moulding(g, 0, BAY, 17.3, 17.5);
  },
  door(g, emit) { // (the left half's mirror: u from the door's middle out)
    const { y0, ys } = AIC.door, B = emit ? '#000' : '#8a6438', B2 = emit ? '#000' : '#c1955a', D = emit ? '#000' : '#4d3622', H = 4.78;
    GLASS(g, emit, -1, y0 - 1, 4, H + 2);
    g.fillStyle = B; for (const x of [0, 0.72, 1.36]) { g.fillRect(x - 0.07, y0, 0.14, ys - y0); }
    g.fillStyle = B2; for (const x of [0.72, 1.36]) g.fillRect(x - 0.07, y0, 0.03, ys - y0);
    g.fillStyle = B; g.fillRect(0, y0, 2, 0.45); g.fillStyle = D; for (const x of [0.12, 0.84]) g.fillRect(x, y0 + 0.09, 0.44, 0.27);
    g.fillStyle = B; g.fillRect(0, y0 + 2.45, 2, 0.32); g.fillStyle = B2; g.fillRect(0, y0 + 2.71, 2, 0.05); g.fillStyle = D; g.fillRect(0, y0 + 2.45, 2, 0.04);
    for (let x = 0.1; x < 1.5; x += 0.2) { g.fillStyle = B2; g.beginPath(); g.arc(x, y0 + 2.6, 0.045, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = B2; g.fillRect(0.11, y0 + 0.95, 0.045, 0.75); g.fillRect(0.58, y0 + 0.95, 0.045, 0.75); // the pulls
    g.strokeStyle = B; g.lineWidth = 0.1; g.beginPath(); g.arc(0, ys, 0.72, 0, Math.PI); g.stroke(); // the fanlight
    g.beginPath(); g.arc(0, ys, 1.44, 0, Math.PI); g.stroke(); g.lineWidth = 0.06;
    for (let k = 0; k <= 4; k++) { const a = (k / 8) * Math.PI; g.beginPath(); g.moveTo(Math.cos(a) * 0.72, ys + Math.sin(a) * 0.72); g.lineTo(Math.cos(a) * 1.5, ys + Math.sin(a) * 1.5); g.stroke(); }
    g.fillRect(0, ys - 0.05, 2, 0.1);
  },
  win(g, emit) {
    const { w, y0, y1 } = AIC.win;
    GLASS(g, emit, 0, y0, w, y1 - y0);
    if (emit) { g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, y0, w, y1 - y0); }
    g.fillStyle = emit ? '#000' : '#4a3a2a'; g.fillRect(0, y0, 0.1, 4); g.fillRect(w - 0.1, y0, 0.1, 4); g.fillRect(0, y0, w, 0.1); g.fillRect(0, y1 - 0.1, w, 0.1);
    for (const x of [w / 3, (2 * w) / 3]) g.fillRect(x - 0.03, y0, 0.06, 4);
    for (const y of [y0 + 1.05, y0 + 2.1]) g.fillRect(0, y - 0.03, w, 0.06);
    if (!emit) { g.fillStyle = 'rgba(190,210,225,0.16)'; g.beginPath(); g.moveTo(0.3, y1); g.lineTo(1.0, y1); g.lineTo(0.4, y0); g.lineTo(-0.3, y0); g.closePath(); g.fill(); }
  },
};
/** The front's painted faces, to be filled by its shapes. */
export const aicDress = () => new Dress({ name: 'aic-dress', W: AW, H: AH, regions: REGION, paint: PAINT });
