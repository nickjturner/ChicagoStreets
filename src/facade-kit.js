// facade-kit.js — cutting and painting a landmark's front, shared by the Art Institute (aic-front.js, aic-dress.js) and
// Symphony Center (symphony.js): wall() draws on a wall in its own frame, cutting real openings through a skin of stone;
// a Dress collects the faces to be painted and draws them as one mesh from one canvas atlas (and a small glow atlas for
// after dark). The painting helpers work in metres, y up. A headless build has no canvas: a Dress is then empty.
import * as THREE from 'three';
import { getGradientMap, nightLevel } from './materials.js';
import { groundAt } from './terrain.js';

// --- shapes ----------------------------------------------------------------------------------------------------------------
/** An arched opening's outline (y up), from its foot y0 to the springing ys, w wide, round-headed: anticlockwise. */
export const archPts = (t, w, y0, ys, n = 12) => [[t - w / 2, y0], [t + w / 2, y0], ...Array.from({ length: n + 1 }, (_, k) => [t + Math.cos((k / n) * Math.PI) * (w / 2), ys + Math.sin((k / n) * Math.PI) * (w / 2)])];
export const rectPts = (t, w, y0, y1) => [[t - w / 2, y0], [t + w / 2, y0], [t + w / 2, y1], [t - w / 2, y1]];

/** Drawing on a wall: F = { x, z, nx, nz, tx, tz }, everything in (t along it, y up, n out of it). */
export function wall(B, F, dress) {
  const at = (t, y, n) => [F.x + F.tx * t + F.nx * n, y, F.z + F.tz * t + F.nz * n];
  const flip = -F.tz * F.nx + F.tx * F.nz < 0 ? -1 : 1; // (frontEdge's frames are mirrored: keep the matrices right-handed)
  const mat = (t, y, n, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().makeBasis(new THREE.Vector3(F.tx * flip, 0, F.tz * flip), new THREE.Vector3(0, 1, 0), new THREE.Vector3(F.nx, 0, F.nz)).scale(new THREE.Vector3(sx, sy, sz)).setPosition(...at(t, y, n));
  const box = (t0, t1, y0, y1, n0, n1, color, opts) => B.mbox(mat((t0 + t1) / 2, (y0 + y1) / 2, (n0 + n1) / 2), Math.abs(t1 - t0), y1 - y0, n1 - n0, color, opts);
  const geo = (g, t, y, n, color, opts, s = [1, 1, 1]) => B.geometry(g, mat(t, y, n, ...s), color, opts);
  const soup = (P, color, opts) => { // triangles [a, b, c, normal] given in (t, y, n), wound to face their normal
    const pos = [];
    for (const [a, b, c, m] of P) {
      const A = at(...a), Q = at(...b), C = at(...c), u = Q.map((v, i) => v - A[i]), v = C.map((w, i) => w - A[i]);
      const N = [F.tx * m[0] + F.nx * m[2], m[1], F.tz * m[0] + F.nz * m[2]];
      const d = (u[1] * v[2] - u[2] * v[1]) * N[0] + (u[2] * v[0] - u[0] * v[2]) * N[1] + (u[0] * v[1] - u[1] * v[0]) * N[2];
      pos.push(...A, ...(d >= 0 ? [...Q, ...C] : [...C, ...Q]));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    B.geometry(g, new THREE.Matrix4(), color, opts);
  };
  /** A flat shape facing out at n1 with its edges run back to n0: outline `pts`, `holes` cut through (their reveals drawn). */
  const slab = (pts, holes, n0, n1, color, { edges = true, front = true, ...opts } = {}) => {
    const V = (p) => p.map(([x, y]) => new THREE.Vector2(x, y)), all = [pts, ...holes].flat(), T = [];
    if (front) for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(V(pts), holes.map(V))) T.push([[...all[a], n1], [...all[b], n1], [...all[c], n1], [0, 0, 1]]);
    [pts, ...holes].forEach((loop, k) => {
      if (!k && !edges) return;
      const s = (THREE.ShapeUtils.area(V(loop)) > 0 ? 1 : -1) * (k ? -1 : 1);
      loop.forEach((p, i) => { const q = loop[(i + 1) % loop.length], m = [(q[1] - p[1]) * s, -(q[0] - p[0]) * s, 0]; if (Math.hypot(m[0], m[1]) > 1e-6) T.push([[...p, n0], [...q, n0], [...q, n1], m], [[...p, n0], [...q, n1], [...p, n1], m]); });
    });
    soup(T, color, opts);
  };
  /** A slab whose face is painted (the dress's `region`; uv(t, y) → metres in it); its edges and reveals plain stone. */
  const skin = (region, uv, pts, holes, n0, n1, color, opts = {}) => {
    const V = (p) => p.map(([x, y]) => new THREE.Vector2(x, y)), all = [pts, ...holes].flat(), n = [F.nx, 0, F.nz];
    for (const T of THREE.ShapeUtils.triangulateShape(V(pts), holes.map(V))) {
      const [a, b, c] = T.map((i) => all[i]), Q = [a, b, c].map((p) => at(p[0], p[1], n1));
      const out = ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) * flip > 0; // (wound to face out of the wall)
      dress.tri(out ? Q : [Q[0], Q[2], Q[1]], n, region, (out ? [a, b, c] : [a, c, b]).map((p) => uv(p[0], p[1])));
    }
    if (n0 !== null) slab(pts, holes, n0, n1, color, { front: false, ...opts });
  };
  /** A moulded ring round an arch's head, `d` wide. */
  const archivolt = (t, w, ys, d, n0, n1, color, n = 12) => {
    const arc = (r) => Array.from({ length: n + 1 }, (_, k) => [t + Math.cos((k / n) * Math.PI) * r, ys + Math.sin((k / n) * Math.PI) * r]);
    slab([...arc(w / 2 + d), ...arc(w / 2 + 0.02).reverse()], [], n0, n1, color, { cast: false });
  };
  const dentils = (t0, t1, y0, y1, n0, n1, step, color) => { const k = Math.max(1, Math.round((t1 - t0) / step)); for (let i = 0; i < k; i++) { const c = t0 + ((i + 0.5) * (t1 - t0)) / k; box(c - step * 0.26, c + step * 0.26, y0, y1, n0, n1, color, { cast: false }); } };
  return { at, box, geo, slab, skin, archivolt, dentils };
}
export const lathe = (pts, n) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);

// --- painting (metres, y up) ------------------------------------------------------------------------------------------------
export const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const STONE = '#dfd1b0', LIGHT = '#efe4c8', LINE = 'rgba(92,72,44,0.62)', HI = 'rgba(255,248,226,0.7)', DEEP = '#a8946c';
/** Smooth stone over x0 … x1, y0 … y1 (no blocks or joints: the user's choice, 2026-12-30). */
export const plain = (g, x0, x1, y0, y1) => { g.fillStyle = STONE; g.fillRect(x0, y0, x1 - x0, y1 - y0); };
/** A moulding along y0 … y1: a light band, lit over, shadowed under. */
export function moulding(g, x0, x1, y0, y1, c = LIGHT) {
  g.fillStyle = c; g.fillRect(x0, y0, x1 - x0, y1 - y0);
  g.fillStyle = HI; g.fillRect(x0, y1 - 0.05, x1 - x0, 0.05); g.fillStyle = LINE; g.fillRect(x0, y0 - 0.03, x1 - x0, 0.06);
}
/** Egg-and-dart (n eggs) along y0 … y1. */
export function eggs(g, x0, x1, y0, y1, step) {
  const n = Math.max(1, Math.round((x1 - x0) / step)), s = (x1 - x0) / n, h = y1 - y0;
  g.fillStyle = DEEP; g.fillRect(x0, y0, x1 - x0, h);
  for (let k = 0; k < n; k++) {
    const c = x0 + (k + 0.5) * s;
    g.fillStyle = LIGHT; g.beginPath(); g.ellipse(c, y0 + h * 0.52, s * 0.3, h * 0.42, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = STONE; g.fillRect(c + s * 0.46, y0, s * 0.08, h); g.fillRect(c - s * 0.54, y0, s * 0.08, h);
  }
}
/** A carved shape: its shadow, its body, a lit edge. */
export function carved(g, draw, d = 0.05, body = LIGHT) {
  g.save(); g.translate(d, -d); g.fillStyle = 'rgba(80,60,34,0.6)'; draw(); g.fill(); g.restore();
  g.fillStyle = body; draw(); g.fill(); g.strokeStyle = LINE; g.lineWidth = 0.022; g.stroke();
}
export function wreath(g, x, y, r) {
  g.fillStyle = DEEP; g.beginPath(); g.arc(x, y, r * 1.2, 0, Math.PI * 2); g.fill();
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; carved(g, () => { g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.92, y + Math.sin(a) * r * 0.92, r * 0.27, r * 0.14, a + 1.1, 0, Math.PI * 2); }, 0.02); }
  carved(g, () => { g.beginPath(); g.arc(x, y, r * 0.45, 0, Math.PI * 2); }, 0.03);
}
/** Glass with bronze bars, or (emit) its light. */
export const GLASS = (g, emit, x, y, w, h) => { if (emit) g.fillStyle = '#ffd28c'; else { const q = g.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, '#232730'); q.addColorStop(1, '#46515e'); g.fillStyle = q; } g.fillRect(x, y, w, h); };


/** Collects the painted faces (world positions, heights over the ground) and makes them one mesh. */
export class Dress {
  /** name; atlas size W × H; regions { name: { x, y, w, h (px), mw, mh (its metres across, up), y0 (its foot's height) } };
   *  paint { name(g, emit) }, in those metres, y up; glow: the glow atlas's scale; bg: the ground colour. */
  constructor({ name, W, H, regions, paint, glow = 0.25, bg = STONE }) { Object.assign(this, { name, W, H, regions, paint, glow, bg }); this.pos = []; this.nrm = []; this.uv = []; }
  /** A triangle of world points [x, y, z] facing n, with each corner's (u, y) metres in `region`. */
  tri(P, n, region, U) {
    P.forEach((p, i) => { this.pos.push(p[0], p[1] + groundAt(p[0], p[2]), p[2]); this.nrm.push(...n); this.uv.push(...this.uvIn(this.regions[region], U[i][0], U[i][1])); });
  }
  /** The atlas's uv for (u, y) metres in a region. */
  uvIn(r, u, y) { return [(r.x + (u / r.mw) * r.w) / this.W, 1 - (r.y + r.h - ((y - r.y0) / r.mh) * r.h) / this.H]; }
  atlas() {
    return [false, true].map((emit) => {
      const k = emit ? this.glow : 1, cv = document.createElement('canvas');
      cv.width = this.W * k; cv.height = this.H * k;
      const g = cv.getContext('2d');
      g.fillStyle = emit ? '#000' : this.bg; g.fillRect(0, 0, cv.width, cv.height);
      for (const [name, r] of Object.entries(this.regions)) {
        g.save();
        g.beginPath(); g.rect((r.x - 3) * k, (r.y - 3) * k, (r.w + 6) * k, (r.h + 6) * k); g.clip(); // (a gutter of the region's own edge)
        const sx = (r.w / r.mw) * k, sy = (r.h / r.mh) * k;
        g.setTransform(sx, 0, 0, -sy, r.x * k, (r.y + r.h) * k + r.y0 * sy);
        this.paint[name](g, emit);
        g.restore();
      }
      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      return t;
    });
  }
  build() {
    const group = new THREE.Group();
    group.name = this.name;
    // (a headless build has no canvas, or a stand-in that can't paint: then nothing)
    const probe = typeof document === 'undefined' ? null : document.createElement('canvas')?.getContext?.('2d');
    if (!probe || !probe.createLinearGradient?.(0, 0, 0, 1)) return group;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    const [map, emap] = this.atlas(), mat = new THREE.MeshToonMaterial({ map, emissiveMap: emap, emissive: 0xffffff, gradientMap: getGradientMap() });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = nightLevel;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 0.9 * uNight;');
    };
    mat.customProgramCacheKey = () => 'stone-dress';
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    group.add(mesh);
    group.updateMatrixWorld(true);
    return group;
  }
}
