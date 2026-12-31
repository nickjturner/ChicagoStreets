// casino-dress.js — what the casino (casino.js) wears that the merged static city can't carry: high-resolution painted
// and shaped pieces in their own small group, like the Chicago Theatre's sign (theatre-sign.js), after the user's
// photos of the building as a casino:
//   • the gold domes on the four corner towers: smooth (cel bands, not facets), a drum, a finial;
//   • the tiled entrances in the towers' street faces and the grand portal on Ohio: one painted panel each — the
//     gold border of blue-and-red star tiles, the horseshoe arch with its striped voussoirs, arabesques in the
//     spandrels, the brass lattice in the arch (amber light through it after dark), the glass doors under it;
//   • the tall red banners hung down the towers: the word in a bold script, CHICAGO under it, a lamp over each;
//   • the big sign over the street-floor windows: "Casino" in raised red script channel letters (traced from a heavy
//     script face, so it reads like the operator's script sign: the word, not the name or the logo), lit red after
//     dark;
//   • the marquee's face over the Ohio doors: the script word in gold between rows of bulbs.
// Built at load from canvases (a headless build has none: then the domes only). Seven-odd draw calls, ~7k triangles.
import * as THREE from 'three';
import { freeCanvasWhenUploaded } from './free-array.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getGradientMap, nightLevel } from './materials.js';
import { groundAt } from './terrain.js';

const SCRIPT = '"Snell Roundhand", "Brush Script MT", "Segoe Script", "Lucida Handwriting", cursive';
const GOLD = '#d7a948', GOLD_DK = '#9c7428';

/** Toon with a painted map and an emissive map that comes up after dark (`floor`: its share by day). */
export function paintedToon(map, emissiveMap, { floor = 0.15, key, color = '#ffffff', both = false }) {
  const m = new THREE.MeshToonMaterial({ color, map, emissiveMap, emissive: emissiveMap ? 0xffffff : 0x000000, gradientMap: getGradientMap(), side: both ? THREE.DoubleSide : THREE.FrontSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightLevel;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance *= mix(${floor.toFixed(2)}, 1.0, uNight);`);
  };
  m.customProgramCacheKey = () => `casino-dress-${key}`;
  return m;
}
const canvasTex = (cv) => {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return freeCanvasWhenUploaded(t);
};
const canvas = (w, h) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv; };
/** The same painting twice: its colours, and its glow (emit = true: only what lights up after dark, on black). */
const painted = (w, h, paint) => [false, true].map((emit) => { const cv = canvas(w, h); paint(cv.getContext('2d'), w, h, emit); return canvasTex(cv); });

// --- the tiled entrance ---------------------------------------------------------------------------------------------
/** An eight-point star tile at (x, y), r across. */
function star(g, x, y, r, fill, line) {
  g.save(); g.translate(x, y);
  g.beginPath();
  for (let k = 0; k < 16; k++) { const a = (k * Math.PI) / 8, q = k % 2 ? r * 0.62 : r; g.lineTo(Math.cos(a) * q, Math.sin(a) * q); }
  g.closePath(); g.fillStyle = fill; g.fill(); g.lineWidth = r * 0.12; g.strokeStyle = line; g.stroke();
  g.restore();
}
/**
 * A tiled entrance, W × H m, painted at `ppm` px a metre: (emit) its glow only. The doors' glass DH m tall, the arch's
 * horseshoe over them (radius R, its centre at AY), a border band B wide round it all.
 */
function paintEntrance(W, H, { DH = 3.4, R = 2.3, AY = 5.9, Bw = 0.7, ppm = 72 } = {}) {
  return (g, w, h, emit) => {
    const X = (m) => (m + W / 2) * ppm, Y = (m) => h - m * ppm, S = (m) => m * ppm;
    g.fillStyle = emit ? '#000' : '#b4643e'; g.fillRect(0, 0, w, h);
    if (!emit) {
      // the border: gold, a dark line each side, star tiles along it
      g.fillStyle = '#d9b672';
      g.fillRect(0, 0, w, S(Bw)); g.fillRect(0, 0, S(Bw), h); g.fillRect(w - S(Bw), 0, S(Bw), h);
      g.strokeStyle = '#4a2a1a'; g.lineWidth = S(0.05);
      g.strokeRect(S(0.06), S(0.06), w - S(0.12), h); g.strokeRect(S(Bw) - S(0.04), S(Bw) - S(0.04), w - 2 * S(Bw) + S(0.08), h);
      const step = S(Bw) * 0.92;
      for (let x = S(Bw) / 2; x < w; x += step) star(g, x, S(Bw) / 2, S(Bw) * 0.36, '#2f5fa8', '#1d2f55');
      for (let y = S(Bw) * 1.5; y < h; y += step) for (const x of [S(Bw) / 2, w - S(Bw) / 2]) star(g, x, y, S(Bw) * 0.36, (Math.round(y / step) % 2) ? '#2f5fa8' : '#b8473a', '#1d2f55');
      // arabesques in the spandrels: gold scrolls on the terracotta
      g.strokeStyle = '#e2bf78'; g.lineWidth = S(0.06);
      for (const sd of [-1, 1]) for (let k = 0; k < 3; k++) {
        const cx = X(sd * (R + 0.55 - k * 0.15)), cy = Y(AY + R * 0.35 + k * 0.75), rr = S(0.32 - k * 0.05);
        g.beginPath(); g.arc(cx, cy, rr, sd > 0 ? 0 : Math.PI, (sd > 0 ? 0 : Math.PI) + 5.2); g.stroke();
        g.beginPath(); g.arc(cx, cy, rr * 0.45, 0, Math.PI * 2); g.stroke();
      }
    }
    // the horseshoe: the arc past the half circle to 0.35 R under its centre, then straight jambs
    const jaw = R * 0.86, a0 = Math.PI - Math.asin(0.35), a1 = Math.asin(0.35) + Math.PI * 2;
    const arch = (r, jw) => {
      g.beginPath(); g.moveTo(X(-jw), Y(0)); g.lineTo(X(-jw), Y(AY - r * 0.35));
      g.arc(X(0), Y(AY), S(r), a0, a1, false); g.lineTo(X(jw), Y(0)); g.closePath();
    };
    if (!emit) {
      // its voussoirs, striped cream and red, round the opening
      arch(R + 0.42, jaw + 0.42); g.fillStyle = '#efe0bd'; g.fill();
      g.save(); arch(R + 0.42, jaw + 0.42); g.clip();
      for (let k = 0; k < 26; k++) {
        const a = Math.PI + (k / 26) * Math.PI, a2 = a + Math.PI / 52;
        g.beginPath(); g.moveTo(X(0), Y(AY)); g.arc(X(0), Y(AY), S(R + 0.6), a, a2); g.closePath(); g.fillStyle = '#b3403a'; g.fill();
      }
      g.restore();
    }
    // the opening: the lattice over warm light in the arch, the glass doors under it
    g.save(); arch(R, jaw); g.clip();
    g.fillStyle = emit ? '#e8a24a' : '#3a2a1e'; g.fillRect(0, 0, w, h);
    const c = S(0.22);
    g.strokeStyle = emit ? '#000' : '#c79a52'; g.lineWidth = c * 0.32;
    for (let k = -40; k < 40; k++) {
      g.beginPath(); g.moveTo(X(-W) + k * c, Y(DH)); g.lineTo(X(-W) + k * c + h, Y(DH) - h); g.stroke();
      g.beginPath(); g.moveTo(X(W) - k * c, Y(DH)); g.lineTo(X(W) - k * c - h, Y(DH) - h); g.stroke();
    }
    // the doors: glass in bronze frames, a transom bar
    g.fillStyle = emit ? '#b88a52' : '#141c27'; g.fillRect(X(-jaw), Y(DH), S(2 * jaw), S(DH));
    if (!emit) {
      g.fillStyle = '#7a5a34';
      for (const x of [-jaw, -jaw / 2, 0, jaw / 2, jaw]) g.fillRect(X(x) - S(0.06), Y(DH), S(0.12), S(DH));
      g.fillRect(X(-jaw), Y(DH) - S(0.08), S(2 * jaw), S(0.16));
      g.fillStyle = 'rgba(150,175,205,0.35)'; g.fillRect(X(-jaw), Y(DH), S(2 * jaw), S(DH * 0.3)); // (the sky in the glass)
    } else {
      g.fillStyle = '#000';
      for (const x of [-jaw, -jaw / 2, 0, jaw / 2, jaw]) g.fillRect(X(x) - S(0.06), Y(DH), S(0.12), S(DH));
    }
    g.restore();
    if (!emit) { g.lineWidth = S(0.07); g.strokeStyle = '#3d2418'; arch(R, jaw); g.stroke(); }
  };
}

// --- the banner and the marquee -------------------------------------------------------------------------------------
function paintBanner(W, H, ppm) {
  return (g, w, h, emit) => {
    g.fillStyle = emit ? '#2a0306' : '#cf1f2b'; g.fillRect(0, 0, w, h);
    g.strokeStyle = emit ? '#000' : '#f4ece0'; g.lineWidth = w * 0.025; g.strokeRect(w * 0.07, w * 0.07, w - w * 0.14, h - w * 0.14);
    // reading up the banner, as the real ones do: the script word drawn out long, CHICAGO in spaced capitals under it,
    // a little diamond either end
    g.fillStyle = emit ? '#fff4e6' : '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.save(); g.translate(w * 0.42, h * 0.6); g.rotate(-Math.PI / 2); g.scale(1.9, 1);
    g.font = `900 ${Math.round(w * 0.6)}px ${SCRIPT}`;
    g.fillText('Casino', 0, 0);
    g.restore();
    g.save(); g.translate(w * 0.8, h * 0.6); g.rotate(-Math.PI / 2);
    g.font = `700 ${Math.round(w * 0.17)}px "Helvetica Neue", Arial, sans-serif`;
    g.fillText('C   H   I   C   A   G   O', 0, 0);
    g.restore();
    for (const y of [h * 0.12, h * 0.95]) { g.beginPath(); g.moveTo(w / 2, y - w * 0.12); g.lineTo(w / 2 + w * 0.12, y); g.lineTo(w / 2, y + w * 0.12); g.lineTo(w / 2 - w * 0.12, y); g.closePath(); g.fill(); }
  };
}
function paintMarquee(W, H) {
  return (g, w, h, emit) => {
    g.fillStyle = emit ? '#000' : '#3b0d13'; g.fillRect(0, 0, w, h);
    g.strokeStyle = emit ? '#000' : GOLD; g.lineWidth = h * 0.05; g.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h - h * 0.12);
    const n = Math.floor(w / (h * 0.28));
    for (let k = 0; k <= n; k++) for (const y of [h * 0.17, h * 0.83]) {
      g.beginPath(); g.arc((k + 0.5) * (w / (n + 1)), y, h * 0.06, 0, Math.PI * 2); g.fillStyle = emit ? '#ffd890' : '#fff1c8'; g.fill();
    }
    g.fillStyle = emit ? '#ffcf73' : '#f3d27a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 ${Math.round(h * 0.62)}px ${SCRIPT}`;
    g.fillText('Casino', w / 2, h * 0.53);
  };
}

// --- the script sign: the word traced off a canvas into outlines, stood up as channel letters ------------------------
/** The outlines where a canvas's alpha crosses ½ (marching squares, interpolated), as loops of [x, y] px. */
function traceAlpha(alpha, w, h) {
  const v = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : alpha[y * w + x] / 255);
  const pts = new Map(), links = new Map();
  const key = (x, y, horiz) => ((y + 1) * (w + 2) + (x + 1)) * 2 + (horiz ? 0 : 1);
  const point = (x, y, horiz) => { // (the crossing on the edge from (x, y) along +x or +y)
    const k = key(x, y, horiz);
    if (!pts.has(k)) {
      const a = v(x, y), b = horiz ? v(x + 1, y) : v(x, y + 1), t = Math.abs(b - a) > 1e-6 ? (0.5 - a) / (b - a) : 0.5;
      pts.set(k, horiz ? [x + t, y] : [x, y + t]);
    }
    return k;
  };
  const link = (p, q) => { (links.get(p) ?? links.set(p, []).get(p)).push(q); (links.get(q) ?? links.set(q, []).get(q)).push(p); };
  for (let y = -1; y < h; y++) for (let x = -1; x < w; x++) {
    const tl = v(x, y) > 0.5, tr = v(x + 1, y) > 0.5, br = v(x + 1, y + 1) > 0.5, bl = v(x, y + 1) > 0.5;
    const c = (tl ? 8 : 0) | (tr ? 4 : 0) | (br ? 2 : 0) | (bl ? 1 : 0);
    if (c === 0 || c === 15) continue;
    const T = () => point(x, y, true), Bm = () => point(x, y + 1, true), L = () => point(x, y, false), R = () => point(x + 1, y, false);
    switch (c) {
      case 1: case 14: link(L(), Bm()); break;
      case 2: case 13: link(Bm(), R()); break;
      case 3: case 12: link(L(), R()); break;
      case 4: case 11: link(T(), R()); break;
      case 6: case 9: link(T(), Bm()); break;
      case 7: case 8: link(L(), T()); break;
      case 5: link(L(), T()); link(Bm(), R()); break;
      case 10: link(T(), R()); link(L(), Bm()); break;
      default: break;
    }
  }
  const loops = [], seen = new Set();
  for (const start of links.keys()) {
    if (seen.has(start)) continue;
    const loop = [];
    let prev = null, cur = start;
    while (cur != null && !seen.has(cur)) {
      seen.add(cur); loop.push(pts.get(cur));
      const nb = links.get(cur), next = nb.find((q) => q !== prev && !seen.has(q)) ?? null;
      prev = cur; cur = next;
    }
    if (loop.length > 8) loops.push(loop);
  }
  return loops;
}
/** Ramer–Douglas–Peucker on a closed loop. */
function simplify(loop, eps) {
  const rdp = (pts) => {
    if (pts.length < 3) return pts;
    const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1], L = Math.hypot(bx - ax, by - ay) || 1e-9;
    let best = -1, bd = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L;
      if (d > bd) { bd = d; best = i; }
    }
    if (bd <= eps) return [pts[0], pts[pts.length - 1]];
    return [...rdp(pts.slice(0, best + 1)).slice(0, -1), ...rdp(pts.slice(best))];
  };
  const half = Math.floor(loop.length / 2);
  return [...rdp([...loop.slice(0, half + 1)]).slice(0, -1), ...rdp([...loop.slice(half), loop[0]]).slice(0, -1)];
}
const area2 = (p) => p.reduce((s, [x, y], i) => { const [x2, y2] = p[(i + 1) % p.length]; return s + x * y2 - x2 * y; }, 0);
const inPoly = (x, y, p) => { let s = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [xi, yi] = p[i], [xj, yj] = p[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) s = !s; } return s; };

/** The word in the script face as shapes, `height` m from its lowest to its highest point (x centred, y up from 0). */
function scriptShapes(text, height) {
  const px = 200, cv = canvas(Math.round(px * text.length * 0.8 + px), Math.round(px * 1.9)), g = cv.getContext('2d');
  g.font = `900 ${px}px ${SCRIPT}`; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineWidth = px * 0.035; g.lineJoin = 'round';
  g.fillText(text, px * 0.4, px * 1.35); g.strokeText(text, px * 0.4, px * 1.35); // (a touch bolder: the sign's heavy script)
  const data = g.getImageData(0, 0, cv.width, cv.height).data, alpha = new Uint8ClampedArray(cv.width * cv.height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
  const loops = traceAlpha(alpha, cv.width, cv.height).map((l) => simplify(l, 0.7)).filter((l) => l.length >= 3 && Math.abs(area2(l)) > 20);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const l of loops) for (const [x, y] of l) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const k = height / (y1 - y0 || 1), cx = (x0 + x1) / 2;
  const to = (l) => l.map(([x, y]) => new THREE.Vector2((x - cx) * k, (y1 - y) * k));
  // outers hold the loops inside them an odd number of deep; those are their holes
  const depth = loops.map((l, i) => loops.reduce((n, m, j) => n + (j !== i && inPoly(l[0][0], l[0][1], m) ? 1 : 0), 0));
  const shapes = [];
  loops.forEach((l, i) => {
    if (depth[i] % 2) return;
    const s = new THREE.Shape(to(l));
    loops.forEach((m, j) => { if (depth[j] === depth[i] + 1 && inPoly(m[0][0], m[0][1], l)) s.holes.push(new THREE.Path(to(m))); });
    shapes.push(s);
  });
  return { shapes, width: (x1 - x0) * k };
}
/** A shape stood `depth` deep along +z: its face (z = depth) and its returns (walls); no back. [face, returns]. */
function channel(shape, depth) {
  const o = shape.getPoints(), hs = shape.holes.map((h) => h.getPoints());
  if (THREE.ShapeUtils.isClockWise(o)) o.reverse();
  for (const h of hs) if (!THREE.ShapeUtils.isClockWise(h)) h.reverse();
  const all = [o, ...hs].flat(), face = [], walls = [];
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(o, hs)) for (const p of [all[a], all[b], all[c]]) face.push(p.x, p.y, depth);
  for (const loop of [o, ...hs]) for (let i = 0; i < loop.length; i++) {
    const a = loop[i], b = loop[(i + 1) % loop.length];
    for (const [p, z] of [[a, 0], [b, 0], [b, depth], [a, 0], [b, depth], [a, depth]]) walls.push(p.x, p.y, z);
  }
  const geo = (arr) => { const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); gg.computeVertexNormals(); return gg; };
  return [geo(face), geo(walls)];
}

/** A frame on a wall: x to the viewer's right, y up, z out of the wall (n); origin (x, groundAt + y, z). */
const onWall = (p, y) => new THREE.Matrix4().makeBasis(new THREE.Vector3(p.nz, 0, -p.nx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(p.nx, 0, p.nz)).setPosition(p.x, groundAt(p.x, p.z) + y, p.z);

/**
 * The casino's dressing. entrances / portals: [{ x, z, nx, nz, w, h }] (the panel's foot in the middle, on the face it
 * stands on, facing n); banners: [{ x, z, nx, nz, y0, y1, w }]; signs: [{ x, z, nx, nz, y, h }] (the sign's foot in
 * its middle); marquee: { x, z, nx, nz, y0, y1, w }; domes: [{ x, z, y, r, h }].
 */
export function casinoDress({ entrances = [], portals = [], banners = [], signs = [], marquee = null, domes = [] }) {
  const group = new THREE.Group();
  group.name = 'casino-dress';
  const add = (geos, mat, cast = false) => {
    if (!geos.length) return;
    const m = new THREE.Mesh(geos.length === 1 ? geos[0] : mergeGeometries(geos), mat);
    m.castShadow = cast; m.receiveShadow = true; m.matrixAutoUpdate = false; group.add(m);
  };
  // the gold domes: smooth, on a drum, a ball and a spike on top
  // (floodlit after dark, as in the photos: a warm glow that comes up with the night)
  const lit = (color, glow, key) => {
    const m = new THREE.MeshToonMaterial({ color, emissive: glow, gradientMap: getGradientMap() });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = nightLevel;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= uNight;');
    };
    m.customProgramCacheKey = () => `casino-dress-${key}`;
    return m;
  };
  const gold = lit(GOLD, '#6a4c12', 'gold'), dark = lit(GOLD_DK, '#3a2a08', 'gold-dark');
  const domeG = [], drumG = [];
  for (const d of domes) {
    const y = groundAt(d.x, d.z) + d.y;
    domeG.push(new THREE.SphereGeometry(1, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(d.r, d.h, d.r).translate(d.x, y + 1.2, d.z));
    domeG.push(new THREE.SphereGeometry(0.42, 12, 8).translate(d.x, y + 1.2 + d.h + 0.3, d.z));
    domeG.push(new THREE.ConeGeometry(0.16, 1.3, 8).translate(d.x, y + 1.2 + d.h + 1.25, d.z));
    drumG.push(new THREE.CylinderGeometry(d.r + 0.15, d.r + 0.35, 1.2, 32).translate(d.x, y + 0.6, d.z));
  }
  add(domeG, gold, true);
  add(drumG, dark, true);
  if (typeof document === 'undefined') { group.updateMatrixWorld(true); return group; } // (a headless build: no canvas)
  // the tiled entrances and the grand portal: one painted panel each
  const panels = (list, W, H, opts, key) => {
    if (!list.length) return;
    const ppm = 72, [map, emap] = painted(Math.round(W * ppm), Math.round(H * ppm), paintEntrance(W, H, { ...opts, ppm }));
    add(list.map((p) => new THREE.PlaneGeometry(W, H).translate(0, H / 2, 0).applyMatrix4(onWall(p, p.y ?? 0))), paintedToon(map, emap, { floor: 0.04, key }));
  };
  panels(entrances, 6.8, 9.4, {}, 'entrance');
  panels(portals, 9.6, 14.6, { DH: 4.2, R: 3.6, AY: 8.4, Bw: 0.85 }, 'portal');
  // the banners, and a lamp on an arm over each
  if (banners.length) {
    const W = banners[0].w, H = banners[0].y1 - banners[0].y0, ppm = 120, [map, emap] = painted(Math.round(W * ppm), Math.round(H * ppm), paintBanner(W, H, ppm));
    add(banners.map((b) => new THREE.PlaneGeometry(W, H).translate(0, H / 2, 0.02).applyMatrix4(onWall(b, b.y0))), paintedToon(map, emap, { floor: 0.35, key: 'banner' }));
    const arms = [], lamps = [];
    for (const b of banners) {
      arms.push(new THREE.BoxGeometry(0.12, 0.12, 0.9).translate(0, H + 0.35, 0.45).applyMatrix4(onWall(b, b.y0)));
      lamps.push(new THREE.BoxGeometry(0.34, 0.2, 0.3).translate(0, H + 0.25, 0.95).applyMatrix4(onWall(b, b.y0)));
    }
    add(arms, new THREE.MeshToonMaterial({ color: '#2d2b2e', gradientMap: getGradientMap() }));
    add(lamps, new THREE.MeshBasicMaterial({ color: '#fff3d6' }));
  }
  // the script sign(s): red channel letters, their faces lit after dark, their returns a deeper red
  if (signs.length) {
    const faces = [], walls = [];
    for (const s of signs) {
      const { shapes } = scriptShapes('Casino', s.h);
      const M = onWall(s, s.y);
      for (const sh of shapes) { const [f, w] = channel(sh, 0.28); faces.push(f.applyMatrix4(M)); walls.push(w.applyMatrix4(M)); }
    }
    const face = new THREE.MeshToonMaterial({ color: '#e3202b', emissive: '#ff2a1f', gradientMap: getGradientMap() });
    face.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = nightLevel;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= mix(0.12, 1.1, uNight);');
    };
    face.customProgramCacheKey = () => 'casino-dress-sign';
    add(faces, face, true);
    add(walls, new THREE.MeshToonMaterial({ color: '#8e1119', gradientMap: getGradientMap() }), true);
  }
  // the marquee's face
  if (marquee) {
    const W = marquee.w, H = marquee.y1 - marquee.y0, [map, emap] = painted(Math.round(W * 110), Math.round(H * 110), paintMarquee(W, H));
    add([new THREE.PlaneGeometry(W, H).translate(0, H / 2, 0).applyMatrix4(onWall(marquee, marquee.y0))], paintedToon(map, emap, { floor: 0.4, key: 'marquee' }));
  }
  group.updateMatrixWorld(true);
  if (import.meta.env?.DEV) {
    let tris = 0, calls = 0;
    group.traverse((o) => { if (o.isMesh) { tris += (o.geometry.index ?? o.geometry.getAttribute('position')).count / 3; calls++; } });
    console.info(`casino dress: ${tris} tris, ${calls} draw calls`);
  }
  return group;
}
