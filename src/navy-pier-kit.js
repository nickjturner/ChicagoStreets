// navy-pier-kit.js — shared palette, canvas-atlas packer, painted-facade helpers and low-poly roofs for the Navy Pier
// rebuild (navy-pier-buildings.js, navy-pier-east.js, navy-pier.js). Walls are smooth (no brick joints), with real
// openings cut through a skin of wall and the detail painted (facade-kit.js).
import * as THREE from 'three';
import { Dress, archPts, rectPts, wall, frameOn } from './facade-kit.js';

export const C = {
  brick: '#a3624c', brickD: '#8a4f3c', brickL: '#b97a62', brickH: '#b07158',
  cream: '#efe4cc', light: '#f7f0de', shade: '#cbbd9f', stone: '#e2d6bd', base: '#d9cdb4',
  copper: '#6fa287', copperL: '#8ab79c', copperD: '#527d69', copperG: '#5e8f7a',
  steel: '#f1f4f8', ink: '#242b36', navy: '#22395c', glassT: '#5d94a4', glassD: '#2b3a4d', glassL: '#7fb0c0',
  gold: '#e2b24a', roof: '#a9a59c', roofD: '#7f7c76', slate: '#56636f', wood: '#9a6f4d', woodD: '#74503a',
  canvas: '#f4f1e9', teal: '#2f8086', red: '#b8383c', tealD: '#255f68',
};
export const S = 0.25; // SLAB_H
export const TERRACE = 4.6; // the height of Pier Park's terrace floor over the pier base (m): the park is the roof of the plinth building

/** Pack region rectangles into an atlas: defs [[name, mw, mh, y0, pxPerMetre], …] → regions for a Dress. */
export function atlas(W, H, defs) {
  let x = 3, y = 3, row = 0;
  const R = {};
  for (const [name, mw, mh, y0, s] of defs) {
    const w = Math.ceil(mw * s), h = Math.ceil(mh * s);
    if (x + w + 3 > W) { x = 3; y += row + 5; row = 0; }
    R[name] = { x, y, w, h, mw, mh, y0: y0 ?? 0 };
    x += w + 4; row = Math.max(row, h);
  }
  if (y + row > H) console.warn('navy-pier: atlas overflow', W, H, y + row, Object.keys(R).join(','));
  return R;
}

export const fill = (g, c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); };

/** Lettering h metres tall, centred at (x, y) (or aligned), upright in the y-up paint frame. */
export function label(g, text, x, y, h, color, { font = 'Georgia, "Times New Roman", serif', weight = 700, spacing = 0.1, align = 'center', rot = 0 } = {}) {
  g.save();
  g.translate(x, y); if (rot) g.rotate(rot);
  g.scale(h / 100, -h / 100);
  g.font = `${weight} 100px ${font}`;
  g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = color;
  if (spacing) g.letterSpacing = `${spacing}em`;
  g.fillText(text, 0, 0);
  g.restore();
}
/** Lettering one letter to a line, going down from yTop (a vertical blade sign). */
export function lettersDown(g, text, x, yTop, step, h, color, opts = {}) {
  [...text].forEach((ch, i) => label(g, ch, x, yTop - i * step, h, color, opts));
}

/** Sky / interior glass gradient. */
export function glassGrad(g, x, y, w, h, top = '#253442', bottom = '#6d8496') {
  const q = g.createLinearGradient(0, y, 0, y + h);
  q.addColorStop(0, bottom); q.addColorStop(1, top);
  g.fillStyle = q; g.fillRect(x, y, w, h);
}
/** Lit window in the glow pass (alpha f of the warm colour). */
export function glow(g, x, y, w, h, f = 0.8, c = '255,196,120') { g.fillStyle = `rgba(${c},${f})`; g.fillRect(x, y, w, h); }

/** A grid of framed windows: real panes in the map pass, a share of them lit in the glow pass. */
export function windowGrid(g, emit, x, y, w, h, cols, rows, { frame = '#2b333c', f = 0.55, seed = 1, top = '#28333f', bottom = '#62788b', blind = 0.2 } = {}) {
  const pw = w / cols, ph = h / rows, b = 0.07;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const u = Math.sin((i + 1) * 12.9898 + (j + 2) * 78.233 + seed * 7.13) * 43758.5453, r = u - Math.floor(u);
    const px = x + i * pw + b / 2, py = y + j * ph + b / 2, ww = pw - b, hh = ph - b;
    if (emit) { if (r < f) glow(g, px, py, ww, hh, 0.35 + 0.5 * r); continue; }
    glassGrad(g, px, py, ww, hh, top, bottom);
    if (r < blind) fill(g, 'rgba(232,226,212,0.45)', px, py + hh * 0.55, ww, hh * 0.45);
  }
  if (emit) return;
  g.strokeStyle = frame; g.lineWidth = 0.075;
  g.strokeRect(x + 0.035, y + 0.035, w - 0.07, h - 0.07);
  g.beginPath();
  for (let i = 1; i < cols; i++) { g.moveTo(x + i * pw, y); g.lineTo(x + i * pw, y + h); }
  for (let j = 1; j < rows; j++) { g.moveTo(x, y + j * ph); g.lineTo(x + w, y + j * ph); }
  g.stroke();
}

/** A painted round-headed window (opening not cut): frame, glass, bars, fan; lit in the glow pass. */
export function archWindow(g, emit, cx, w, y0, ys, { frame = C.cream, f = 0.7, bar = 0.07, sill = true, lit = true } = {}) {
  const r = w / 2, top = ys + r;
  const path = () => { g.beginPath(); g.moveTo(cx - r, y0); g.lineTo(cx - r, ys); g.arc(cx, ys, r, Math.PI, 0, true); g.lineTo(cx + r, y0); g.closePath(); };
  if (emit) { if (lit) { g.fillStyle = `rgba(255,198,122,${f})`; path(); g.fill(); } return; }
  g.fillStyle = 'rgba(40,26,16,0.35)'; g.fillRect(cx - r - 0.16, top + 0.04, 2 * r + 0.32, 0.18); // shadow under the hood
  g.fillStyle = frame; g.beginPath(); g.moveTo(cx - r - 0.2, y0 - (sill ? 0.16 : 0)); g.lineTo(cx - r - 0.2, ys); g.arc(cx, ys, r + 0.2, Math.PI, 0, true); g.lineTo(cx + r + 0.2, y0 - (sill ? 0.16 : 0)); g.closePath(); g.fill();
  if (sill) fill(g, C.light, cx - r - 0.34, y0 - 0.26, 2 * r + 0.68, 0.24);
  path(); glassGrad(g, cx - r, y0, w, top - y0, '#26323e', '#6b8194');
  g.save(); path(); g.clip();
  if (frame !== 'none') {
    g.strokeStyle = frame; g.lineWidth = bar;
    g.beginPath(); g.moveTo(cx, y0); g.lineTo(cx, top); g.moveTo(cx - r, ys); g.lineTo(cx + r, ys);
    g.moveTo(cx - r * 0.5, ys); g.lineTo(cx - r * 0.5, top); g.moveTo(cx + r * 0.5, ys); g.lineTo(cx + r * 0.5, top);
    for (const k of [r * 0.42]) { g.moveTo(cx - k, ys); g.arc(cx, ys, k, Math.PI, 0, true); }
    for (let k = 1; k < 5; k++) { const a = Math.PI * (k / 5); g.moveTo(cx + Math.cos(a) * r * 0.42, ys + Math.sin(a) * r * 0.42); g.lineTo(cx + Math.cos(a) * r, ys + Math.sin(a) * r); }
    g.stroke();
  }
  g.restore();
}

/** A painted rectangular sash window (frame, glass, bars); lit in the glow pass. */
export function sash(g, emit, x, y, w, h, { frame = '#2d353e', f = 0.55, cols = 2, rows = 2, lit = true, sill = true, blind = 0.18 } = {}) {
  if (emit) { if (lit) glow(g, x + 0.05, y + 0.05, w - 0.1, h - 0.1, f); return; }
  if (sill) { fill(g, 'rgba(30,20,12,0.32)', x - 0.1, y - 0.14, w + 0.2, 0.08); fill(g, C.light, x - 0.14, y - 0.08, w + 0.28, 0.14); }
  fill(g, frame, x - 0.07, y - 0.07, w + 0.14, h + 0.14);
  glassGrad(g, x, y, w, h, '#26313d', '#667d90');
  if (blind) fill(g, 'rgba(236,229,214,0.5)', x, y + h * (1 - blind), w, h * blind);
  g.fillStyle = frame;
  for (let i = 1; i < cols; i++) g.fillRect(x + (i * w) / cols - 0.035, y, 0.07, h);
  for (let j = 1; j < rows; j++) g.fillRect(x, y + (j * h) / rows - 0.035, w, 0.07);
}

/** Soft shadow under a cornice or string course (painted in the map pass). */
export const underShadow = (g, x, y, w, d = 0.25, a = 0.28) => fill(g, `rgba(30,18,10,${a})`, x, y - d, w, d);
/** A smooth brick field with a few soft patches (no joints). */
export function brickField(g, x, y, w, h, base = C.brick, seed = 3) {
  fill(g, base, x, y, w, h);
  for (let i = 0; i < Math.min(40, Math.round(w * h * 0.03)); i++) {
    const u = Math.sin(i * 91.7 + seed * 13.3) * 43758.5453, v = Math.sin(i * 37.1 + seed * 5.9) * 24634.6345;
    const rx = x + (u - Math.floor(u)) * Math.max(1, w - 4), ry = y + (v - Math.floor(v)) * Math.max(1, h - 2), rw = 2 + ((u * 7) % 1 + 1) % 1 * 4, rh = 0.5 + ((v * 5) % 1 + 1) % 1 * 0.9;
    fill(g, `rgba(255,236,214,${0.035 + 0.04 * ((u * 3) % 1)})`, rx, ry, rw, rh);
  }
}

// --- wall frames (t along the wall, n out of it) ---------------------------------------------------------------
export const south = (x0, x1, z, innZ = z - 6) => frameOn([x0, z], [x1, z], [(x0 + x1) / 2, innZ]);
export const north = (x0, x1, z, innZ = z + 6) => frameOn([x1, z], [x0, z], [(x0 + x1) / 2, innZ]);
export const west = (x, z0, z1, innX = x + 6) => frameOn([x, z0], [x, z1], [innX, (z0 + z1) / 2]);
export const east = (x, z0, z1, innX = x - 6) => frameOn([x, z1], [x, z0], [innX, (z0 + z1) / 2]);
/** A wall along any p → q with the inside point given. */
export const wallOn = (p, q, inside) => frameOn(p, q, inside);

export { Dress, archPts, rectPts, wall };

/** A region's uv function: u from the region's left, v from its base yBase (use with region.y0 = yBase). */
export const uvFrom = (t0, y0 = 0, k = 1) => (x, y) => [(x - t0) * k, y - y0];

export const rectRing = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
export const circleRing = (cx, cz, r, n = 28) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [cx + Math.cos(a) * r, cz + Math.sin(a) * r]; });

/** Footprint bounds. */
export function boundsOf(ring) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { x0, x1, z0, z1 };
}

/** A parapet / coping band round a rectangle (four boxes). */
export function parapetRect(B, x0, z0, x1, z1, y0, y1, t, color, opts) {
  B.box(x0 - t, y0, z0 - t, x1 + t, y1, z0 + t, color, opts);
  B.box(x0 - t, y0, z1 - t, x1 + t, y1, z1 + t, color, opts);
  B.box(x0 - t, y0, z0 + t, x0 + t, y1, z1 - t, color, opts);
  B.box(x1 - t, y0, z0 + t, x1 + t, y1, z1 - t, color, opts);
}

// --- roofs -----------------------------------------------------------------------------------------------------

/**
 * A copper barrel vault along x: spans zc ± halfZ, springing at yEave, rising `rise`; faceted (flat toon shading),
 * optional end caps, standing ribs and two skylight strips on the crown.
 */
export function barrelVaultX(B, x0, x1, zc, halfZ, yEave, rise, color = C.copper, { n = 10, caps = true, ribs = 0, ribCol = C.copperD, ribW = 0.34, capCol = null, skylight = null, skylit = null } = {}) {
  const pt = (a) => [zc - Math.cos(a) * halfZ, yEave + Math.sin(a) * rise];
  const nrm = (a) => { const v = new THREE.Vector3(0, Math.sin(a) / rise, -Math.cos(a) / halfZ).normalize(); return [v.x, v.y, v.z]; };
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI, a1 = ((i + 1) / n) * Math.PI, [zA, yA] = pt(a0), [zB, yB] = pt(a1), nn = nrm((a0 + a1) / 2);
    B.face([x0, yA, zA], [x1, yA, zA], [x1, yB, zB], [x0, yB, zB], nn, color);
  }
  const capC = capCol ?? color;
  if (caps) for (const x of [x0, x1]) for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI, a1 = ((i + 1) / n) * Math.PI, [zA, yA] = pt(a0), [zB, yB] = pt(a1);
    B.face([x, yEave, zc], [x, yA, zA], [x, yB, zB], [x, yB, zB], [x === x0 ? -1 : 1, 0, 0], capC);
  }
  for (let k = 0; k < ribs; k++) {
    const x = ribs > 1 ? x0 + ((k + 0.5) * (x1 - x0)) / ribs : (x0 + x1) / 2;
    let p = null;
    for (let i = 0; i <= n; i++) {
      const [z, y] = pt((i / n) * Math.PI), q = [x, y + 0.12, z];
      if (p) B.beam(p[0], p[1], p[2], q[0], q[1], q[2], ribW, ribCol, { cast: false });
      p = q;
    }
  }
  if (skylight) {
    const hw = skylight / 2, y = yEave + rise + 0.06, seg = 14;
    for (let x = x0 + 3; x + seg <= x1 - 2; x += seg + 2.5) {
      B.box(x, y, zc - hw, x + seg, y + 0.16, zc + hw, '#b9d6e3', skylit ? { lit: skylit, cast: false } : { cast: false });
      B.box(x, y + 0.02, zc - 0.08, x + seg, y + 0.2, zc + 0.08, '#63727d', { cast: false });
      B.box(x, y + 0.02, zc - hw, x + 0.1, y + 0.2, zc + hw, '#63727d', { cast: false });
      B.box(x + seg - 0.1, y + 0.02, zc - hw, x + seg, y + 0.2, zc + hw, '#63727d', { cast: false });
    }
  }
}

/** A copper half-ellipsoid dome on (cx, cz), radius rx × rz, eave yEave, height rise. */
export function domeEllipse(B, cx, cz, rx, rz, yEave, rise, color = C.copper, { rings = 9, segs = 24, ribs = 16, ribCol = C.copperL, ribW = 0.3, bands = [], bandCol = C.copperD } = {}) {
  const pt = (t, f) => [cx + rx * Math.cos(t) * Math.cos(f), yEave + rise * Math.sin(t), cz + rz * Math.cos(t) * Math.sin(f)];
  const nrm = (t, f) => { const v = new THREE.Vector3(Math.cos(t) * Math.cos(f) / rx, Math.sin(t) / rise, Math.cos(t) * Math.sin(f) / rz).normalize(); return [v.x, v.y, v.z]; };
  for (let i = 0; i < rings; i++) {
    const t0 = (i / rings) * (Math.PI / 2), t1 = ((i + 1) / rings) * (Math.PI / 2);
    for (let j = 0; j < segs; j++) {
      const f0 = (j / segs) * Math.PI * 2, f1 = ((j + 1) / segs) * Math.PI * 2;
      const a = pt(t0, f0), b = pt(t0, f1), c2 = pt(t1, f1), d = pt(t1, f0), nn = nrm((t0 + t1) / 2, (f0 + f1) / 2);
      if (i === rings - 1) B.face(a, b, d, d, nn, color); else B.face(a, b, c2, d, nn, color);
    }
  }
  // meridian ribs
  for (let k = 0; k < ribs; k++) {
    const f = (k / ribs) * Math.PI * 2; let p = null;
    for (let i = 0; i <= 7; i++) {
      const t = 0.02 + (i / 7) * 1.48, q = pt(t, f).map((v, idx) => (idx === 1 ? v + 0.1 : v + (v - (idx === 0 ? cx : cz)) * 0.006));
      if (p) B.beam(p[0], p[1], p[2], q[0], q[1], q[2], ribW, ribCol, { cast: false });
      p = q;
    }
  }
  for (const t of bands) {
    let p = null;
    for (let k = 0; k <= segs; k++) {
      const f = (k / segs) * Math.PI * 2, [x, y, z] = pt(t, f), q = [x + (x - cx) * 0.008, y + 0.1, z + (z - cz) * 0.008];
      if (p) B.beam(p[0], p[1], p[2], q[0], q[1], q[2], 0.22, bandCol, { cast: false });
      p = q;
    }
  }
  // base ring
  let p = null;
  for (let k = 0; k <= segs; k++) {
    const f = (k / segs) * Math.PI * 2, q = [cx + Math.cos(f) * (rx + 0.15), yEave - 0.05, cz + Math.sin(f) * (rz + 0.15)];
    if (p) B.beam(p[0], p[1], p[2], q[0], q[1], q[2], 0.5, bandCol);
    p = q;
  }
}

/** A round lantern / cupola: drum, columns painted, cap cone and finial, in cream or copper. */
export function cupola(B, x, z, y0, { r = 3.2, drum = 4.2, cap = 4.4, color = C.cream, roof = C.copperG, finial = C.gold, ly = null } = {}) {
  const yTop = y0 + drum;
  B.geometry(GEO_cyl16, new THREE.Matrix4().makeScale(r, drum, r).setPosition(x, y0 + drum / 2, z), color);
  B.geometry(GEO_cyl16, new THREE.Matrix4().makeScale(r + 0.42, 0.42, r + 0.42).setPosition(x, yTop + 0.15, z), color);
  for (let k = 0; k < 8; k++) { // open dark arches between the pilasters
    const a = (k / 8) * Math.PI * 2, ax = Math.sin(a), az = Math.cos(a);
    B.obox(x + ax * (r * 0.98), y0 + drum * 0.5, z + az * (r * 0.98), r * 0.56, drum * 0.62, 0.12, a, '#33414c', { cast: false });
    const b = a + Math.PI / 8;
    B.obox(x + Math.sin(b) * (r * 1.01), y0 + drum * 0.52, z + Math.cos(b) * (r * 1.01), 0.3, drum * 0.98, 0.22, b, color, { cast: false });
  }
  const yc = yTop + 0.36 + cap;
  B.geometry(GEO_pyr, new THREE.Matrix4().makeScale(r * 2.55, cap, r * 2.55).setPosition(x, yTop + 0.36 + cap / 2, z), roof);
  B.geometry(GEO_ico, new THREE.Matrix4().makeScale(0.34, 0.34, 0.34).setPosition(x, yc + 0.22, z), finial, { cast: false });
  B.beam(x, yc + 0.2, z, x, yc + 1.35, z, 0.09, finial, { cast: false });
  return yc + 1.35;
}
import { GEO, place } from './builder.js';
const GEO_cyl16 = GEO.cyl16, GEO_pyr = GEO.pyramid, GEO_ico = GEO.ico, GEO_ico2 = GEO.ico2, GEO_cone12 = GEO.cone12;
export { GEO, place };
