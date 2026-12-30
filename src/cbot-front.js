// cbot-front.js — the Board of Trade's Jackson Blvd entrance (landmarks.js cbot): an Art Deco limestone portal
// with three bronze-and-glass doorways set deep in it, under a carved frieze between reeded pilasters and a
// stepped cornice. The portal stone and the door leaves are painted at high resolution (facade-kit.js Dress):
// reeded piers, moulded jambs, bronze frames, tall glass panes in bronze muntins, a geometric transom grille
// and bright bronze pull bars; the glass glows warm after dark. A headless build has no canvas: then only the
// stone portal stands.
import { Dress, LINE, moulding, wall } from './facade-kit.js';

const STONE = '#d6cfc0', TRIM = '#e6e0d3', SHADE = '#b9b09e';
const BRONZE = '#5b4629', BRONZE_LT = '#8a6a3c', BRONZE_HI = '#b8945a', BRONZE_DK = '#2f2518';
const DOOR_W = 2.5, SILL = 0.22, TOP = 4.62, DOORS = [-3.05, 0, 3.05];
const PORTAL_W = 12.3, PIL_C = 5.72, PIL_W = 0.86, LIN = PIL_C - PIL_W / 2; // (the lintel's/frieze's half width: 5.29)
const FRIEZE_H = 5.45 - TOP;

const REGION = { // px in the atlas; m: its metres across and up, from (0, y0)
  portal: { x: 4, y: 4, w: 960, h: 362, mw: PORTAL_W, y0: 0, mh: TOP },
  frieze: { x: 4, y: 372, w: 826, h: 65, mw: 2 * LIN, y0: TOP, mh: FRIEZE_H },
  door: { x: 708, y: 444, w: 300, h: 555, mw: DOOR_W, y0: 0, mh: TOP },
};
const fill = (g, c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
/** Glass: a cool dark reflection by day, warm light `k` bright after dark. */
function glass(g, emit, x, y, w, h, k = 1) {
  if (emit) { fill(g, `rgba(255,210,140,${k})`, x, y, w, h); return; }
  const q = g.createLinearGradient(0, y, 0, y + h);
  q.addColorStop(0, '#3a4452'); q.addColorStop(0.55, '#566478'); q.addColorStop(1, '#38404d');
  fill(g, q, x, y, w, h);
}
/** A vertical reeded (fluted) stone panel: narrow shadowed grooves between lit fillets. */
function reeded(g, x0, x1, y0, y1) {
  fill(g, '#dbd5c7', x0, y0, x1 - x0, y1 - y0);
  const n = Math.max(1, Math.round((x1 - x0) / 0.17)), s = (x1 - x0) / n;
  for (let k = 0; k < n; k++) {
    const x = x0 + k * s + s * 0.18;
    fill(g, 'rgba(92,72,44,0.34)', x, y0, s * 0.3, y1 - y0);
    fill(g, 'rgba(255,250,236,0.5)', x + s * 0.34, y0, s * 0.22, y1 - y0);
  }
}

const PAINT = {
  portal(g, emit) { // the stone around the three doorways, u from −6.15 to 6.15
    if (emit) return;
    const U = (t) => t + PORTAL_W / 2;
    fill(g, STONE, -1, -0.5, PORTAL_W + 2, TOP + 1);
    // the plinth along the foot
    fill(g, SHADE, -1, -0.5, PORTAL_W + 2, 0.95);
    moulding(g, -1, PORTAL_W + 1, 0.45, 0.56, TRIM);
    // the end piers: deep reeding between a base and a small capital (the outer part hides behind the pilasters)
    for (const s of [-1, 1]) {
      const a = s < 0 ? -6.15 : 4.3, b = s < 0 ? -4.3 : 6.15;
      reeded(g, U(a) + 0.04, U(b) - 0.04, 0.68, 4.28);
      moulding(g, U(a), U(b), 4.28, 4.42, TRIM); moulding(g, U(a), U(b), 0.56, 0.68, TRIM);
    }
    // the piers between the doorways: a raised, reeded panel with a capital and base
    for (const c of [-1.525, 1.525]) {
      const x0 = U(c - 0.24), x1 = U(c + 0.24);
      fill(g, 'rgba(92,72,44,0.35)', x0 - 0.02, 0.62, 0.48, 3.66);
      fill(g, TRIM, x0, 0.64, 0.44, 3.62);
      reeded(g, x0 + 0.07, x1 - 0.07, 0.74, 4.14);
      moulding(g, x0 - 0.05, x1 + 0.05, 4.14, 4.28, '#efe9dc');
      moulding(g, x0 - 0.05, x1 + 0.05, 0.52, 0.66, '#efe9dc');
    }
    // a stepped moulding round each doorway
    for (const c of DOORS) {
      for (const s of [-1, 1]) {
        const x = U(c) + s * (DOOR_W / 2 + 0.1);
        fill(g, TRIM, x - 0.09, 0.56, 0.18, TOP - 0.56);
        fill(g, LINE, x + s * 0.105 - 0.012, 0.56, 0.024, TOP - 0.56);
      }
    }
  },
  frieze(g, emit) { // the carved band over the doors: a chevron zigzag and a stepped centre motif
    if (emit) return;
    g.save(); g.translate(0, TOP); // (paint in the region's own heights: TOP to TOP + FRIEZE_H)
    const w = 2 * LIN, y0 = 0, h = FRIEZE_H;
    fill(g, TRIM, -1, -1, w + 2, h + 2);
    fill(g, SHADE, -1, -0.1, w + 2, 0.12); fill(g, 'rgba(255,250,236,0.7)', -1, h - 0.1, w + 2, 0.1);
    const cy = h * 0.52;
    // the chevron band either side of the centre motif
    for (const s of [-1, 1]) {
      const x0 = w / 2 + s * 1.15, x1 = w / 2 + s * (w / 2 - 0.35), n = 9;
      for (const [dx, dy, c, lw] of [[0.02, -0.02, 'rgba(92,72,44,0.55)', 0.07], [0, 0, TRIM, 0.045]]) {
        g.strokeStyle = c; g.lineWidth = lw; g.lineJoin = 'miter'; g.beginPath();
        for (let k = 0; k <= n; k++) {
          const t = k / n, x = x0 + (x1 - x0) * t, y = cy + (k % 2 ? 0.19 : -0.19);
          if (!k) g.moveTo(x + dx, y + dy); else g.lineTo(x + dx, y + dy);
        }
        g.stroke();
      }
    }
    // the centre motif: a stepped diamond with a small boss, and short reeded bars either side
    const cx = w / 2;
    for (const [r, c] of [[0.34, 'rgba(92,72,44,0.55)'], [0.28, TRIM], [0.2, 'rgba(92,72,44,0.5)'], [0.15, '#efe9dc']]) {
      g.fillStyle = c; g.beginPath(); g.moveTo(cx, cy + r); g.lineTo(cx + r, cy); g.lineTo(cx, cy - r); g.lineTo(cx - r, cy); g.closePath(); g.fill();
    }
    for (const s of [-1, 1]) {
      fill(g, 'rgba(92,72,44,0.45)', cx + s * 0.72 - 0.025, cy - 0.24, 0.05, 0.48);
      fill(g, '#efe9dc', cx + s * 0.8 - 0.03, cy - 0.2, 0.06, 0.4);
      fill(g, 'rgba(92,72,44,0.45)', cx + s * 0.98 - 0.025, cy - 0.24, 0.05, 0.48);
      fill(g, '#efe9dc', cx + s * 1.06 - 0.03, cy - 0.2, 0.06, 0.4);
    }
    g.restore();
  },
  door(g, emit) { // one doorway: bronze frame, a pair of doors, the transom grille over them
    const w = DOOR_W;
    const B = emit ? '#000' : BRONZE, BL = emit ? '#000' : BRONZE_LT, BH = emit ? '#000' : BRONZE_HI, BD = emit ? '#000' : BRONZE_DK;
    glass(g, emit, -1, 0, w + 2, TOP + 1, 0.9); // dark interior behind every pane
    if (!emit) fill(g, 'rgba(14,16,20,0.45)', -1, 0, w + 2, TOP + 1);
    const bar = (x, y, bw, bh, c = B) => fill(g, c, x, y, bw, bh);
    // jambs and head
    bar(0, 0, 0.14, TOP); bar(w - 0.14, 0, 0.14, TOP); bar(0, TOP - 0.14, w, 0.14);
    bar(0.14, 0, 0.035, TOP, BL); bar(w - 0.175, 0, 0.035, TOP, BL);
    // the transom bar and the grille above it
    const ty = 3.5, ty0 = ty + 0.21, ty1 = TOP - 0.14, my = (ty0 + ty1) / 2;
    bar(0, ty, w, 0.18); bar(0, ty + 0.18, w, 0.035, BL); bar(0, ty - 0.03, w, 0.03, BD);
    for (const x of [0.48, w / 2 - 0.035, w - 0.535]) bar(x, ty0, x === w / 2 - 0.035 ? 0.07 : 0.055, ty1 - ty0);
    bar(0, ty0, w, 0.045);
    // the transom's chevrons and centre diamond
    g.strokeStyle = B; g.lineWidth = 0.07; g.lineJoin = 'miter'; g.beginPath();
    const n = 8, x0 = 0.22, x1 = w - 0.22;
    for (let k = 0; k <= n; k++) { const x = x0 + ((x1 - x0) * k) / n, y = my + (k % 2 ? 0.115 : -0.115); if (!k) g.moveTo(x, y); else g.lineTo(x, y); }
    g.stroke();
    g.fillStyle = B; g.beginPath(); g.moveTo(w / 2, my + 0.19); g.lineTo(w / 2 + 0.22, my); g.lineTo(w / 2, my - 0.19); g.lineTo(w / 2 - 0.22, my); g.closePath(); g.fill();
    g.strokeStyle = BL; g.lineWidth = 0.025; g.beginPath(); g.moveTo(w / 2, my + 0.11); g.lineTo(w / 2 + 0.13, my); g.lineTo(w / 2, my - 0.11); g.lineTo(w / 2 - 0.13, my); g.closePath(); g.stroke();
    // the two leaves: stiles, rails, bronze muntins, glass panes, kick plates, pulls
    const mid = w / 2;
    for (const s of [-1, 1]) {
      const a = s < 0 ? 0.14 : mid + 0.03, b = s < 0 ? mid - 0.03 : w - 0.14, lw = b - a;
      // stiles and rails
      bar(a, SILL, 0.11, ty - SILL); bar(b - 0.11, SILL, 0.11, ty - SILL);
      bar(a, ty - 0.16, lw, 0.16); bar(a, ty - 0.2, lw, 0.035, BL);
      bar(a, 1.22, lw, 0.18); bar(a, 1.37, lw, 0.035, BL);
      bar(a, SILL, lw, 0.42); bar(a, SILL + 0.42, lw, 0.04, BL);
      bar(a, SILL + 0.06, lw, 0.06, BD); // the kick plate
      for (let k = 0; k < 5; k++) fill(g, BH, a + 0.2 + k * (lw - 0.4) / 4 - 0.018, SILL + 0.22, 0.036, 0.036);
      // the raised panel on the bottom rail
      g.strokeStyle = emit ? '#000' : BL; g.lineWidth = 0.025; g.strokeRect(a + 0.16, SILL + 0.12, lw - 0.32, 0.24);
      // centre muntin, splitting the upper and lower glass into panes
      bar(a + lw / 2 - 0.028, SILL + 0.46, 0.056, ty - 0.16 - SILL - 0.46);
      // the panes' reflections (day only)
      if (!emit) for (const [gy, gh] of [[1.4, ty - 0.16 - 1.4], [SILL + 0.46, 1.22 - SILL - 0.46]]) for (const px of [a + 0.15, a + lw / 2 + 0.06]) {
        const pw = lw / 2 - 0.2;
        fill(g, 'rgba(190,210,225,0.14)', px, gy, pw * 0.35, gh); fill(g, 'rgba(190,210,225,0.09)', px + pw * 0.5, gy, pw * 0.2, gh);
      }
      // pulls: a bright bronze bar on standoffs near the meeting stile
      const hx = mid + s * 0.125;
      bar(hx - 0.028, 1.44, 0.056, 0.82, BH); fill(g, emit ? '#000' : '#d7b678', hx - 0.028, 1.44, 0.018, 0.82);
      for (const hy of [1.52, 2.18]) bar(hx - s * 0.05 - 0.02, hy, 0.04, 0.05, BL);
      // hinges on the outer stiles
      for (const hy of [0.72, 1.86, 3.0]) { const ox = s < 0 ? a : b - 0.09; bar(ox + 0.02, hy, 0.07, 0.14, BL); bar(ox + 0.045, hy + 0.02, 0.02, 0.1, BH); }
    }
    // the meeting stile cover
    bar(mid - 0.03, SILL, 0.06, ty - SILL, BD);
  },
};

/**
 * The entrance on the front face F (landmarks.js cbot): painted stone skin with the three doorways cut through,
 * deep reveals, the painted bronze-and-glass doors, reeded pilasters, lintel, frieze and stepped cornice.
 * Returns the painted group for ctx.dynamic.
 */
export function cbotFront(B, F) {
  const dress = new Dress({ name: 'cbot-dress', W: 1024, H: 1024, regions: REGION, paint: PAINT, glow: 0.25, bg: STONE });
  const W = wall(B, F, dress);
  const rect = (t0, t1, y0, y1) => [[t0, y0], [t1, y0], [t1, y1], [t0, y1]];
  // the portal stands proud of the wall behind it (the base block is flush at n 0): the stone skin's three doorway
  // openings are cut clean through with deep reveals, and the painted doors are set back in them against the wall
  W.skin('portal', (t, y) => [t + PORTAL_W / 2, y], rect(-PORTAL_W / 2, PORTAL_W / 2, 0, TOP),
    DOORS.map((c) => rect(c - DOOR_W / 2, c + DOOR_W / 2, SILL, TOP)), 0.04, 0.57, STONE);
  for (const c of DOORS) W.skin('door', (t, y) => [t - (c - DOOR_W / 2), y], rect(c - DOOR_W / 2, c + DOOR_W / 2, 0, TOP), [], null, 0.065);
  // the reeded pilasters framing the portal, with stepped bases and capitals
  for (const s of [-1, 1]) {
    const t = s * PIL_C, h = PIL_W / 2;
    W.box(t - h, t + h, 0, 5.62, 0, 0.68, TRIM);
    W.box(t - h - 0.12, t + h + 0.12, 0, 0.55, 0, 0.78, '#e9e3d6');
    W.box(t - h - 0.06, t + h + 0.06, 0.55, 0.7, 0, 0.74, '#efe9dc');
    W.box(t - h - 0.06, t + h + 0.06, 4.58, 4.78, 0, 0.74, '#efe9dc');
    W.box(t - h - 0.12, t + h + 0.12, 5.26, 5.62, 0, 0.78, '#e9e3d6');
  }
  // the lintel between them, its painted frieze, and the stepped cornice over it
  W.box(-LIN, LIN, TOP, 5.45, 0, 0.62, TRIM, { bottom: true });
  W.skin('frieze', (t, y) => [t + LIN, y], rect(-LIN, LIN, TOP, 5.45), [], null, 0.64, TRIM, { cast: false });
  W.box(-6.35, 6.35, 5.45, 5.68, 0, 0.76, '#e9e3d6', { bottom: true });
  W.box(-6.5, 6.5, 5.68, 5.86, 0, 0.9, '#efeade');
  return dress.build();
}
