// theatre-sign.js — the Chicago Theatre's vertical sign and the medallion at its foot, built the way the real ones are
// (after the user's photo, ~/Downloads/Chicago-theatre.jpg): a shaped blade — a tall shaft with rounded shoulders, an
// ornate crown with a peaked, scalloped top, a tapering foot — its faces painted red, a wide border of amber bulbs round
// a round-topped field, gold filigree on the crown and shoulders; deep channel letters standing off both faces, their
// fronts all bulbs, their returns orange; and at its foot, on the marquee's crest, the round bulb-ringed medallion with
// the name across it in channel letters. The name is THEATRE, not the real sign's CHICAGO (the theatre's mark), and
// the crown carries an ornament, not the sponsor's plate. The bulbs show by day and glow after dark (the night level).
//
// Local frame (theatreSign's group): x out from the wall over the sidewalk, y up from the street, z along the wall
// (the State St front's t, north); the blade's two faces look along ±z, up and down State St.
import * as THREE from 'three';
import { getGradientMap, nightLevel, toonLit } from './materials.js';
import { groundAt } from './terrain.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// --- the letters: bold sign capitals, a unit tall (x centred, y 0 … 1), outline and holes ------------------------------
const GLYPH = {
  T: { o: [[-0.37, 1], [-0.37, 0.77], [-0.12, 0.77], [-0.12, 0], [0.12, 0], [0.12, 0.77], [0.37, 0.77], [0.37, 1]] },
  H: { o: [[-0.35, 0], [-0.11, 0], [-0.11, 0.4], [0.11, 0.4], [0.11, 0], [0.35, 0], [0.35, 1], [0.11, 1], [0.11, 0.6], [-0.11, 0.6], [-0.11, 1], [-0.35, 1]] },
  E: { o: [[-0.3, 0], [0.3, 0], [0.3, 0.22], [-0.06, 0.22], [-0.06, 0.4], [0.22, 0.4], [0.22, 0.6], [-0.06, 0.6], [-0.06, 0.78], [0.3, 0.78], [0.3, 1], [-0.3, 1]] },
  A: { o: [[-0.39, 0], [-0.15, 0], [-0.11, 0.2], [0.11, 0.2], [0.15, 0], [0.39, 0], [0.13, 1], [-0.13, 1]], h: [[[-0.065, 0.4], [0.065, 0.4], [0, 0.66]]] },
  R: {
    o: [[-0.34, 0], [-0.1, 0], [-0.1, 0.4], [-0.02, 0.4], [0.11, 0], [0.36, 0], [0.2, 0.45], [0.3, 0.52], [0.34, 0.64], [0.34, 0.8], [0.3, 0.92], [0.2, 1], [-0.34, 1]],
    h: [[[-0.1, 0.62], [0.06, 0.62], [0.11, 0.67], [0.11, 0.76], [0.06, 0.8], [-0.1, 0.8]]],
  },
};
/** One channel letter `h` m tall, `depth` deep: [face, returns] geometries (x centred, y 0 … h, out along +z). */
function letter(ch, h, depth, wide = 1) { // (wide: the letter drawn out sideways)
  const G = GLYPH[ch], v = (p) => p.map(([x, y]) => new THREE.Vector2(x * h * wide, y * h));
  const shape = new THREE.Shape(v(G.o));
  for (const hole of G.h ?? []) shape.holes.push(new THREE.Path(v(hole)));
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.018, bevelSegments: 1, curveSegments: 4 });
  return split(g);
}
/** An ExtrudeGeometry's lids and sides, apart ([group 0, group 1]; it is not indexed). */
function split(g) {
  const ranges = [[], []];
  for (const gr of g.groups) ranges[Math.min(1, gr.materialIndex)].push([gr.start, gr.count]);
  const out = ranges.map((rs) => {
    const r = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv']) {
      const a = g.getAttribute(name), n = rs.reduce((m, [, c]) => m + c, 0), arr = new Float32Array(n * a.itemSize);
      let o = 0;
      for (const [s, c] of rs) { arr.set(a.array.subarray(s * a.itemSize, (s + c) * a.itemSize), o); o += c * a.itemSize; }
      r.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
    }
    return r;
  });
  g.dispose();
  return out;
}

// --- materials: toon, the bulbs' glow by day a little and fully after dark -----------------------------------------
function glowToon(map, emissiveMap, { floor = 0.25, key }) {
  const m = new THREE.MeshToonMaterial({ map, emissiveMap, emissive: 0xffffff, gradientMap: getGradientMap() });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightLevel;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance *= mix(${floor.toFixed(2)}, 1.0, uNight);`);
  };
  m.customProgramCacheKey = () => `theatre-sign-glow-${key}`;
  return m;
}
const canvasTex = (cv, repeat = 0) => {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  return t;
};
/** A tile of bulbs (one to a tile, on the letter's face colour), and its glow. */
function bulbTiles(face, ring, glowFace = '#7a4512') {
  const make = (emit) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    g.fillStyle = emit ? glowFace : face; g.fillRect(0, 0, 64, 64);
    g.beginPath(); g.arc(32, 32, 21, 0, Math.PI * 2);
    g.fillStyle = emit ? '#fff3d2' : '#fffbf1'; g.fill();
    if (!emit) { g.lineWidth = 5; g.strokeStyle = ring; g.stroke(); }
    return canvasTex(cv, 4.2); // (a bulb every 0.24 m: the letters' lids are in metres)
  };
  return [make(false), make(true)];
}

// --- the blade: its profile, and the painting on its faces (u across the face from its centre, y up, in metres) -----
const BLADE = { y0: 6.8, yc: 25.4, thick: 1.2, x0: 1.45, depth: 3.2 }; // (x0: off the wall, clear in front of the cornice's 1.3 m)
const LIFT = 2.4; // m the sign stands above where it was drawn: its foot clear of the marquee's name and medallion // foot, crown's base, thickness, off the wall, depth
const PEAK = BLADE.yc + 3.35, U = 2.1, Y0 = BLADE.y0 - 0.1, Y1 = PEAK + 0.1; // (the painting's extent)
function profile(path, xc = 0) { // the blade's outline (in u, or local x when xc is its centre), round the right first
  const { y0, yc } = BLADE, p = (u, y) => [xc + u, y], S = [1, -1];
  path.moveTo(...p(-0.95, y0));
  path.lineTo(...p(0.95, y0));
  for (const s of S) {
    if (s > 0) {
      path.quadraticCurveTo(...p(1.6, y0), ...p(1.6, y0 + 0.9));
      path.lineTo(...p(1.6, yc));
      path.quadraticCurveTo(...p(1.62, yc + 0.25), ...p(1.98, yc + 0.4));
      path.lineTo(...p(2.02, yc + 1.85));
      path.quadraticCurveTo(...p(1.95, yc + 2.45), ...p(1.35, yc + 2.45));
      path.quadraticCurveTo(...p(0.75, yc + 2.45), ...p(0.6, yc + 2.75));
      path.quadraticCurveTo(...p(0.35, yc + 3.3), ...p(0, PEAK));
    } else {
      path.quadraticCurveTo(...p(-0.35, yc + 3.3), ...p(-0.6, yc + 2.75));
      path.quadraticCurveTo(...p(-0.75, yc + 2.45), ...p(-1.35, yc + 2.45));
      path.quadraticCurveTo(...p(-1.95, yc + 2.45), ...p(-2.02, yc + 1.85));
      path.lineTo(...p(-1.98, yc + 0.4));
      path.quadraticCurveTo(...p(-1.62, yc + 0.25), ...p(-1.6, yc));
      path.lineTo(...p(-1.6, y0 + 0.9));
      path.quadraticCurveTo(...p(-1.6, y0), ...p(-0.95, y0));
    }
  }
  return path;
}
// the round-topped field and the bulb band round it: half-width w, from y (its foot) up to the arch's springing
const FIELD = { w: 1.02, yb: BLADE.y0 + 1.05, ya: BLADE.yc - 0.95 }, BAND = 0.4;
function arched(g, w, yb, ya) { g.beginPath(); g.moveTo(-w, yb); g.lineTo(w, yb); g.lineTo(w, ya); g.arc(0, ya, w, 0, Math.PI, false); g.closePath(); }
/** Points every `step` m along the U of a round-topped line at half-width w (up one side, over, down the other). */
function alongArch(w, yb, ya, step) {
  const pts = [], arc = Math.PI * w, run = ya - yb, total = 2 * run + arc;
  for (let s = step / 2; s < total; s += step) {
    if (s < run) pts.push([-w, yb + s]);
    else if (s < run + arc) { const a = Math.PI - (s - run) / w; pts.push([Math.cos(a) * w, ya + Math.sin(a) * w]); }
    else pts.push([w, ya - (s - run - arc)]);
  }
  return pts;
}
/** The faces' painting (`emit`: its glow — the bulbs bright, the red a little, the rest dark) on a canvas, and the
 *  returns' strip (the blade's edges: red, a run of bulbs down the middle) in its right fifth. */
function paintBlade(emit) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 2176;
  const g = cv.getContext('2d'), k = (0.8 * cv.width) / (2 * U), kv = cv.height / (Y1 - Y0);
  const C = emit
    ? { frame: '#000000', red: '#3c0505', field: '#520808', band: '#7a3e0a', gold: '#3e2a08', line: '#000000', bulb: '#fff1c8', ring: '#7a3e0a', edge: '#300404' }
    : { frame: '#7e0d15', red: '#c11f28', field: '#d9262d', band: '#f19a25', gold: '#efbb4a', line: '#a3161e', bulb: '#fff4d2', ring: '#c8661a', edge: '#b41c25' };
  g.fillStyle = C.frame; g.fillRect(0, 0, cv.width, cv.height);
  g.setTransform(k, 0, 0, -kv, U * k, Y1 * kv); // (now in metres: u across, y up)
  const bulb = (u, y, r = 0.08) => { g.beginPath(); g.arc(u, y, r, 0, Math.PI * 2); g.fillStyle = C.bulb; g.fill(); if (!emit) { g.lineWidth = 0.022; g.strokeStyle = C.ring; g.stroke(); } };
  const scroll = (u, y, r, a0, a1, w = 0.07) => { g.beginPath(); g.arc(u, y, r, a0, a1); g.lineWidth = w; g.strokeStyle = C.gold; g.stroke(); };
  // the blade's red, its gold edge line, a dark rim
  g.beginPath(); profile(g); g.closePath(); g.fillStyle = C.red; g.fill();
  g.lineWidth = 0.5; g.strokeStyle = C.gold; g.stroke();
  g.lineWidth = 0.3; g.strokeStyle = C.frame; g.stroke();
  // the bulb band round the field, two rows of bulbs in it; the field
  const { w, yb, ya } = FIELD, { yc, y0 } = BLADE;
  arched(g, w + BAND, yb - BAND, ya); g.fillStyle = C.band; g.fill();
  for (const d of [0.11, 0.3]) for (const [u, y] of alongArch(w + d, yb - BAND, ya, 0.21)) bulb(u, y);
  for (let u = -w - 0.1; u <= w + 0.1; u += 0.21) for (const d of [0.11, 0.3]) bulb(u, yb - d); // (along its foot)
  arched(g, w, yb, ya); g.fillStyle = C.field; g.fill();
  g.lineWidth = 0.06; g.strokeStyle = C.line; g.stroke();
  // the crown: the ornament plate (where the real one's sponsor is: here a gold scroll), bulbs along its top
  const py = yc + 1.45;
  g.beginPath(); g.roundRect(-1.72, py - 0.62, 3.44, 1.24, 0.22); g.fillStyle = C.field; g.fill(); g.lineWidth = 0.08; g.strokeStyle = C.gold; g.stroke();
  for (let u = -1.55; u <= 1.56; u += 0.2) { bulb(u, py + 0.48, 0.065); bulb(u, py - 0.48, 0.065); }
  g.beginPath(); g.moveTo(0, py + 0.32); g.lineTo(0.3, py); g.lineTo(0, py - 0.32); g.lineTo(-0.3, py); g.closePath(); g.fillStyle = C.gold; g.fill();
  for (const s of [-1, 1]) { scroll(s * 0.72, py, 0.24, 0, Math.PI * 2); scroll(s * 1.18, py, 0.14, 0, Math.PI * 2, 0.06); }
  for (let t = 0.06; t < 0.96; t += 0.075) { // bulbs along the crown's scalloped top (a curve from ear to peak to ear)
    const a = (t - 0.5) * 2, u = a * 1.32, y = yc + 2.28 + (1 - a * a) * 0.72;
    bulb(u, y, 0.07);
  }
  for (let k = -2; k <= 2; k++) { // the fan at the peak
    g.save(); g.translate(0, yc + 2.78); g.rotate((k * Math.PI) / 9); g.beginPath(); g.ellipse(0, 0.2, 0.07, 0.2, 0, 0, Math.PI * 2); g.fillStyle = C.gold; g.fill(); g.restore();
  }
  for (const s of [-1, 1]) { // filigree: scrolls up the crown's sides and at the shoulders, under it
    scroll(s * 1.78, yc + 0.95, 0.32, s > 0 ? Math.PI * 0.5 : -Math.PI * 0.5, s > 0 ? Math.PI * 1.5 : Math.PI * 0.5);
    scroll(s * 1.62, yc + 0.32, 0.16, 0, Math.PI * 2, 0.06);
    scroll(s * 1.44, yc - 0.42, 0.2, s > 0 ? Math.PI * 0.6 : -Math.PI * 0.4, s > 0 ? Math.PI * 1.6 : Math.PI * 0.6, 0.06);
  }
  // the foot: a gold band, a scroll either side
  g.beginPath(); g.rect(-1.6, y0 - 0.1, 3.2, 0.42); g.fillStyle = C.gold; g.fill();
  for (const s of [-1, 1]) scroll(s * 1.1, y0 + 0.72, 0.22, 0, Math.PI * 2, 0.06);
  // the returns' strip: red, gold lines down its sides, a run of bulbs down its middle
  g.setTransform(1, 0, 0, 1, 0, 0);
  const x0 = 0.8 * cv.width, wpx = cv.width - x0;
  g.fillStyle = C.edge; g.fillRect(x0, 0, wpx, cv.height);
  g.fillStyle = C.gold; g.fillRect(x0 + 4, 0, 5, cv.height); g.fillRect(cv.width - 9, 0, 5, cv.height);
  for (let y = 12; y < cv.height; y += 0.3 * kv) { g.beginPath(); g.arc(x0 + wpx / 2, y, 0.075 * kv, 0, Math.PI * 2); g.fillStyle = C.bulb; g.fill(); }
  return canvasTex(cv);
}
/** The blade: its profile extruded across its thickness, the painting laid over both faces and the strip on its edges. */
function blade() {
  const { thick, x0, depth } = BLADE, xc = x0 + depth / 2;
  const g = new THREE.ExtrudeGeometry(profile(new THREE.Shape(), xc), { depth: thick, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 1, curveSegments: 10 });
  g.translate(0, 0, -thick / 2);
  const pos = g.getAttribute('position'), uv = g.getAttribute('uv'), lid = g.groups.filter((r) => r.materialIndex === 0);
  const isLid = new Uint8Array(pos.count);
  for (const r of lid) isLid.fill(1, r.start, r.start + r.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), u = (x - xc + U) / (2 * U), v = (y - Y0) / (Y1 - Y0);
    if (isLid[i]) uv.setXY(i, 0.8 * (z > 0 ? u : 1 - u), v); // (each face reads the same way round from its own side)
    else uv.setXY(i, 0.8 + 0.2 * Math.min(1, Math.max(0, (z + thick / 2 + 0.05) / (thick + 0.1))), v);
  }
  g.clearGroups();
  return g;
}

// --- the medallion at the foot (after ~/Downloads/The-Chicago-Theatre-Streetscape.jpg): a thick ring of gold bulbs, a
// red ring, and on a light-blue disc the city's red Y (Chicago's own device, the river's branches; not the theatre's mark)
function paintMedallion(emit) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const g = cv.getContext('2d'), R = 256;
  g.setTransform(R, 0, 0, R, R, R); // (unit radius, y down; the street-facing cap shows the canvas turned half round)
  const ring = (r, c) => { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fillStyle = c; g.fill(); };
  const bulb = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = emit ? '#fff1c8' : '#fff6d6'; g.fill(); if (!emit) { g.lineWidth = 0.012; g.strokeStyle = '#c87a1a'; g.stroke(); } };
  ring(1, emit ? '#3e2a08' : '#f2b630');
  for (const [r, n] of [[0.915, 40], [0.8, 34]]) for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; bulb(Math.cos(a) * r, Math.sin(a) * r, 0.042); }
  ring(0.72, emit ? '#4a0707' : '#d8262e');
  ring(0.64, emit ? '#0a2a48' : '#45a8e2');
  // the Y, its arms up and its stem down as seen from the street (drawn turned half round)
  const Y = [[[0, 0.06], [-0.43, 0.5]], [[0, 0.06], [0.43, 0.5]], [[0, 0.06], [0, -0.62]]];
  g.lineCap = 'butt'; g.lineJoin = 'miter'; g.lineWidth = 0.22; g.strokeStyle = emit ? '#4a0707' : '#d8262e';
  for (const [[x0, y0], [x1, y1]] of Y) { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
  for (const [[x0, y0], [x1, y1]] of Y) { const L = Math.hypot(x1 - x0, y1 - y0); for (let d = 0.08; d < L - 0.04; d += 0.115) bulb(x0 + ((x1 - x0) * d) / L, y0 + ((y1 - y0) * d) / L, 0.032); }
  return canvasTex(cv);
}

/**
 * The sign and its medallion as a group, placed by `at` — { x, z, nx, nz }: the foot of the wall under the sign, and
 * the wall's outward normal (State St). `logoAt` (m along the wall, +t, from the sign): the name's centre on the
 * marquee's crest. `crest`: { y, x } the medallion's foot and how far out it stands.
 */
export function theatreSign(at, { logoAt = 0, crest = { y: 6.5, x: 4.3 }, swirlHalf = 0, ends = null } = {}) {
  const group = new THREE.Group();
  group.name = 'theatre-sign';
  if (typeof document === 'undefined') return group; // (a headless build: no canvas to paint on)
  const n = new THREE.Vector3(at.nx, 0, at.nz), up = new THREE.Vector3(0, 1, 0), t = new THREE.Vector3().crossVectors(n, up);
  group.matrixAutoUpdate = false;
  group.matrix.makeBasis(n, up, t).setPosition(at.x, groundAt(at.x, at.z), at.z); // (on the ground, as the static city is laid on it)
  const add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix(); group.add(m); return m; };
  // the blade, its painting on its faces
  add(blade().translate(0, LIFT, 0), glowToon(paintBlade(false), paintBlade(true), { floor: 0.3, key: 'blade' }));
  { // (lifted clear of the marquee's name and medallion: a stem down to the canopy, gold collars at either end)
    const { x0, depth, y0 } = BLADE, xc = x0 + depth / 2, hgt = y0 + LIFT - crest.y;
    add(new THREE.BoxGeometry(1.1, hgt, 0.8).translate(xc - 0.4, crest.y + hgt / 2, 0), toonLit('#a81822', '#4a0707'));
    for (const y of [crest.y + 0.12, y0 + LIFT - 0.12]) add(new THREE.BoxGeometry(1.3, 0.24, 1.0).translate(xc - 0.4, y, 0), toonLit('#e2a33a', '#4a3008'));
  }
  // its channel letters, top to bottom on both faces
  const [tile, tileE] = bulbTiles('#ffe2a1', '#f0a347');
  const faces = [], sides = [], { thick, x0, depth } = BLADE, xc = x0 + depth / 2, H = 2.05;
  const M = new THREE.Matrix4(), R = new THREE.Matrix4().makeRotationY(Math.PI);
  'THEATRE'.split('').forEach((ch, i) => {
    const cy = FIELD.ya + 0.3 - H - i * 2.37 + LIFT;
    for (const s of [1, -1]) {
      const [f, r] = letter(ch, H, 0.2);
      M.makeTranslation(xc, cy, s * (thick / 2 + 0.04));
      if (s < 0) M.multiply(R); // (the far face's letters turned round, so they read from that side)
      faces.push(f.applyMatrix4(M)); sides.push(r.applyMatrix4(M));
    }
  });
  add(mergeGeometries(faces), glowToon(tile, tileE, { floor: 0.35, key: 'letters' }));
  add(mergeGeometries(sides), toonLit('#e8741f', '#5a2606'));
  // the medallion on the marquee's crest, the name across it
  const mr = 1.55, my = crest.y + mr;
  const disc = new THREE.CylinderGeometry(mr, mr, 0.35, 48).rotateZ(Math.PI / 2).translate(crest.x, my, logoAt);
  const medal = glowToon(paintMedallion(false), paintMedallion(true), { floor: 0.3, key: 'medallion' });
  add(disc, [toonLit('#e2a33a', '#4a3008'), medal, medal]);
  const [wtile, wtileE] = bulbTiles('#fff3dc', '#e8743a', '#d9b27c'); // (the name's faces lit right across after dark)
  const lf = [], ls = [], lh = 1.3, pitch = 1.42, RY = new THREE.Matrix4().makeRotationY(Math.PI / 2); // (the name ~9.5 m across, wide letters, as the real one)
  'THEATRE'.split('').forEach((ch, i) => {
    const [f, r] = letter(ch, lh, 0.26, 1.3), off = (i - 3) * pitch; // (off: to the viewer's right, which is −z here)
    M.makeTranslation(crest.x + 0.2, my - lh / 2 - 0.1, logoAt - off).multiply(RY);
    lf.push(f.applyMatrix4(M)); ls.push(r.applyMatrix4(M));
  });
  add(mergeGeometries(lf), glowToon(wtile, wtileE, { floor: 0.35, key: 'logo' }));
  add(mergeGeometries(ls), toonLit('#d0222a', '#5a0a0a'));
  // the marquee's crest: its red-and-gold swirls along the canopy's top, behind the medallion and the name
  if (swirlHalf > 0) {
    const M2 = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)).setPosition(crest.x - 0.36, crest.y - 0.05, logoAt);
    add(swirlBand(swirlHalf).applyMatrix4(M2), glowToon(paintSwirls(swirlHalf, false), paintSwirls(swirlHalf, true), { floor: 0.3, key: 'swirls' }));
  }
  // the crest carried on down each end of the marquee (`ends`: { north, south } the ends' z, { n0, n1 } how far out)
  if (ends) {
    const h = (ends.n1 - ends.n0) / 2, xm = (ends.n0 + ends.n1) / 2, mat = glowToon(paintSide(h, false), paintSide(h, true), { floor: 0.3, key: 'swirl-ends' });
    const N = new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)).setPosition(xm, crest.y - 0.05, ends.north - 0.2);
    const Sm = new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1)).setPosition(xm, crest.y - 0.05, ends.south + 0.2);
    add(sideBand(h, false).applyMatrix4(N), mat);
    add(sideBand(h, true).applyMatrix4(Sm), mat);
  }
  group.updateMatrixWorld(true);
  return group;
}

// --- the marquee's crest (after the user's photo of the marquee straight on, ~/Downloads/t.jpeg): low behind the
// medallion, a scroll lobe either side, rising at each end into a great curl; red, its rim and its scrolls gold and
// lined with bulbs. In its own plane: u across (the viewer's right), v up from the canopy's top. ---
const SW_U = 8.8, SW_V = 2.2; // (the painting's half-width and height, m)
/** The crest's top edge, one side (sx = +1: the right), from its foot at the end in to the middle: [[ctrl, end], …]. */
function swirlEdge(half, sx) {
  const f = half / 8.4, p = (u, v) => [sx * u * f, v];
  return { foot: p(8.4, 0), start: p(8.4, 0.55), segs: [
    [p(8.7, 0.9), p(8.55, 1.35)], [p(8.3, 2.0), p(7.2, 1.55)], [p(6.4, 1.2), p(5.5, 0.75)],
    [p(4.8, 0.5), p(4.2, 0.8)], [p(3.0, 1.25), p(1.9, 0.75)], [p(0.9, 0.55), p(0, 0.55)],
  ] };
}
function swirlPath(path, half) {
  const R = swirlEdge(half, 1), L = swirlEdge(half, -1);
  path.moveTo(...L.foot); path.lineTo(...R.foot); path.lineTo(...R.start);
  for (const [c, e] of R.segs) path.quadraticCurveTo(...c, ...e);
  const back = [...L.segs].reverse(); // (the left side, from the middle out: each curve run backwards)
  for (let i = 0; i < back.length; i++) { const [c] = back[i], e = i + 1 < back.length ? back[i + 1][1] : L.start; path.quadraticCurveTo(...c, ...e); }
  path.closePath();
  return path;
}
/** Points every `step` m along the crest's top edge (both sides). */
function swirlEdgePoints(half, step) {
  const out = [];
  for (const sx of [1, -1]) {
    const E = swirlEdge(half, sx);
    let a = E.start;
    for (const [c, e] of E.segs) {
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]) + Math.hypot(e[0] - c[0], e[1] - c[1]);
      for (let d = 0; d < len; d += step) { const t = d / len, q = (k) => (1 - t) ** 2 * a[k] + 2 * (1 - t) * t * c[k] + t * t * e[k]; out.push([q(0), q(1)]); }
      a = e;
    }
  }
  return out;
}
function swirlBand(half) {
  const g = new THREE.ExtrudeGeometry(swirlPath(new THREE.Shape(), half), { depth: 0.14, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1, curveSegments: 10 });
  const pos = g.getAttribute('position'), uv = g.getAttribute('uv'), lid = new Uint8Array(pos.count);
  for (const r of g.groups) if (r.materialIndex === 0) lid.fill(1, r.start, r.start + r.count);
  for (let i = 0; i < pos.count; i++) {
    if (lid[i]) uv.setXY(i, (pos.getX(i) + SW_U) / (2 * SW_U), pos.getY(i) / SW_V);
    else uv.setXY(i, 0.5, 0.03); // (its edges: the gold band along the painting's foot)
  }
  g.clearGroups();
  return g;
}
function paintSwirls(half, emit) {
  const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 256;
  const g = cv.getContext('2d'), k = cv.width / (2 * SW_U);
  const C = emit ? { red: '#3c0505', gold: '#3e2a08', bulb: '#fff1c8' } : { red: '#c21f2a', gold: '#efb53c', bulb: '#fff4d2' };
  g.fillStyle = C.gold; g.fillRect(0, 0, cv.width, cv.height);
  g.setTransform(k, 0, 0, -k, SW_U * k, SW_V * k); // (metres: u across, v up)
  const bulb = (u, v, r = 0.05) => { g.beginPath(); g.arc(u, v, r, 0, Math.PI * 2); g.fillStyle = C.bulb; g.fill(); if (!emit) { g.lineWidth = 0.014; g.strokeStyle = '#c8661a'; g.stroke(); } };
  g.beginPath(); swirlPath(g, half); g.fillStyle = C.red; g.fill();
  g.lineWidth = 0.18; g.strokeStyle = C.gold; g.stroke();
  g.fillStyle = C.gold; g.fillRect(-SW_U, 0, 2 * SW_U, 0.14); // (the gold foot)
  for (const [u, v] of swirlEdgePoints(half, 0.17)) bulb(u, v - 0.07);
  for (let u = -half + 0.1; u <= half - 0.1; u += 0.2) bulb(u, 0.07, 0.04);
  const f = half / 8.4;
  for (const sx of [-1, 1]) {
    // a C-scroll in the lobe, bulbs along it
    const cu = sx * 3.05 * f, cv0 = 0.62;
    g.beginPath(); g.arc(cu, cv0, 0.3, 0.25 * Math.PI, 1.75 * Math.PI, sx < 0); g.lineWidth = 0.09; g.strokeStyle = C.gold; g.stroke();
    for (let a = 0.3; a < 1.72; a += 0.16) { const t = (sx < 0 ? Math.PI - a * Math.PI : a * Math.PI); bulb(cu + Math.cos(t) * 0.3, cv0 + Math.sin(t) * 0.3, 0.04); }
    // the end's great curl: a spiral in to its eye
    const su = sx * 7.75 * f, sv = 1.12;
    g.beginPath();
    for (let t = 0; t <= 1; t += 0.02) { const a = t * Math.PI * 3, r = 0.52 * (1 - t * 0.85), u = su + sx * Math.cos(a) * r, v = sv + Math.sin(a) * r; if (t === 0) g.moveTo(u, v); else g.lineTo(u, v); }
    g.lineWidth = 0.1; g.strokeStyle = C.gold; g.stroke();
    for (let t = 0; t <= 1; t += 0.06) { const a = t * Math.PI * 3, r = 0.52 * (1 - t * 0.85); bulb(su + sx * Math.cos(a) * r, sv + Math.sin(a) * r, 0.04); }
    // a fan of leaves where the lobes meet
    const lu = sx * 5.35 * f;
    for (let i = -2; i <= 2; i++) { g.save(); g.translate(lu, 0.35); g.rotate((i * Math.PI) / 10); g.beginPath(); g.ellipse(0, 0.2, 0.06, 0.2, 0, 0, Math.PI * 2); g.fillStyle = C.gold; g.fill(); g.restore(); }
  }
  return canvasTex(cv);
}

// --- the crest down each end of the marquee: from low at the wall, a scroll lobe on the way, rising to meet the front's
// great curl at the corner — the same red, gold and bulbs (u from the wall, −h, out to the corner, +h; `mirror` for the
// far end, so both read from outside) ---
const sideSegs = (h) => [[[h - 0.5, 1.5], [h - 1.0, 0.95]], [[0.1 * h, 0.45], [-0.25 * h, 0.85]], [[-0.6 * h, 1.2], [-0.9 * h, 0.7]], [[-h, 0.55], [-h, 0.4]]];
function sidePath(path, h, m = 1) {
  path.moveTo(-h * m, 0); path.lineTo(h * m, 0); path.lineTo(h * m, 1.15);
  for (const [c, e] of sideSegs(h)) path.quadraticCurveTo(c[0] * m, c[1], e[0] * m, e[1]);
  path.closePath();
  return path;
}
function sideBand(h, mirror) {
  const m = mirror ? -1 : 1;
  const g = new THREE.ExtrudeGeometry(sidePath(new THREE.Shape(), h, m), { depth: 0.14, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1, curveSegments: 10 });
  const pos = g.getAttribute('position'), uv = g.getAttribute('uv'), lid = new Uint8Array(pos.count);
  for (const r of g.groups) if (r.materialIndex === 0) lid.fill(1, r.start, r.start + r.count);
  for (let i = 0; i < pos.count; i++) uv.setXY(i, lid[i] ? (pos.getX(i) * m + h + 0.2) / (2 * h + 0.4) : 0.5, lid[i] ? pos.getY(i) / SW_V : 0.03);
  g.clearGroups();
  return g;
}
function paintSide(h, emit) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256;
  const g = cv.getContext('2d'), U = h + 0.2, k = cv.width / (2 * U);
  const C = emit ? { red: '#3c0505', gold: '#3e2a08', bulb: '#fff1c8' } : { red: '#c21f2a', gold: '#efb53c', bulb: '#fff4d2' };
  g.fillStyle = C.gold; g.fillRect(0, 0, cv.width, cv.height);
  g.setTransform(k, 0, 0, -(cv.height / SW_V), U * k, cv.height);
  const bulb = (u, v, r = 0.05) => { g.beginPath(); g.ellipse(u, v, r, r * (k / (cv.height / SW_V)), 0, 0, Math.PI * 2); g.fillStyle = C.bulb; g.fill(); };
  g.beginPath(); sidePath(g, h); g.fillStyle = C.red; g.fill();
  g.lineWidth = 0.16; g.strokeStyle = C.gold; g.stroke();
  g.fillStyle = C.gold; g.fillRect(-U, 0, 2 * U, 0.14);
  let a = [h, 1.15];
  for (const [c, e] of sideSegs(h)) {
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]) + Math.hypot(e[0] - c[0], e[1] - c[1]);
    for (let d = 0; d < len; d += 0.17) { const t = d / len, q = (j) => (1 - t) ** 2 * a[j] + 2 * (1 - t) * t * c[j] + t * t * e[j]; bulb(q(0), q(1) - 0.07); }
    a = e;
  }
  for (let u = -h + 0.1; u <= h - 0.1; u += 0.2) bulb(u, 0.07, 0.04);
  const cu = -0.55 * h, cv0 = 0.55; // a C-scroll in the lobe
  g.beginPath(); g.arc(cu, cv0, 0.26, 0.25 * Math.PI, 1.75 * Math.PI); g.lineWidth = 0.08; g.strokeStyle = C.gold; g.stroke();
  const su = h - 0.55, sv = 0.95; // and a little curl at the corner
  g.beginPath();
  for (let t = 0; t <= 1; t += 0.03) { const an = t * Math.PI * 2.5, r = 0.32 * (1 - t * 0.85), u = su + Math.cos(an) * r, v = sv + Math.sin(an) * r; if (t === 0) g.moveTo(u, v); else g.lineTo(u, v); }
  g.lineWidth = 0.08; g.stroke();
  return canvasTex(cv);
}
