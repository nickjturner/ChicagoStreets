// car-heavy.js — the big vehicles (the CTA bus, the open-top tour bus, vans, the ambulance, the fire engine, the garbage
// truck, the snow plow) in the cars' graphic language (car-hq.js, after the game's icon): bodies drawn as side profiles
// with rounded edges and real wheel arches, dark glass in gloss-black surrounds, LED lamps in black housings, the
// tail's glowing red-orange bars, silver trim, dark plates and lathed wheels with dished rims.
//
// Everything is written straight into one of car.js's PartBuilders (vertex colours and lamp tags, drawn with the shared
// cel-shaded vehicle toon: one draw call a body, no reflections), so the models keep everything the game reads off them:
// the brake overlay, the x-ray outline, the lamps, the fire engine's deck gun, the ambulance's doors, the tour bus's
// seats. `?hq=0` brings back the old box-built ones.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// The scheme (none of them a pure grey: a parked van's paint is its pure-grey vertices, street-parking.js)
export const HV = {
  glass: '#222b38', // dark tinted glass
  gloss: '#0d0d11', // gloss-black surrounds, housings, bumpers
  black: '#17171c', // matte black trim, cladding
  silver: '#c3c8d0',
  steel: '#8e939c',
  liner: '#0f0f13', // inside the wheel arches
  tyre: '#1c1c20',
  rim: '#cdd2da',
  hub: '#7c818a',
  head: '#eef2f6',
  drl: '#fbfdff',
  tail: '#d92b1d', // the icon's red-orange
  core: '#ff7a3a',
  amber: '#e08a1c',
  plate: '#1c1e25',
  sign: '#ffb02e',
  white: '#f2f2ee',
};

// --- writing into a PartBuilder ---------------------------------------------------------------------------------------
const _col = new THREE.Color(), _u = new THREE.Vector3(), _v = new THREE.Vector3(), _fn = new THREE.Vector3();
/**
 * Append a geometry to the PartBuilder (positions only are read). Normals: smooth across edges gentler than `crease`
 * radians, faceted across sharper ones. `color`: one colour, or (cx, cy, cz, nx, ny, nz) → a colour per triangle, from
 * its centre and its normal.
 */
export function put(pb, g, color, lamp = 0, crease = 0.6) {
  if (g.index) { const n = g.toNonIndexed(); g.dispose(); g = n; }
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  g.clearGroups();
  if (crease > 0) g = toCreasedNormals(g.scale(10, 10, 10), crease).scale(0.1, 0.1, 0.1); // (its vertex hash works in 1/100 of a unit)
  else g.computeVertexNormals();
  const p = g.getAttribute('position').array, n = g.getAttribute('normal').array, each = typeof color === 'function';
  if (!each) _col.set(color);
  for (let i = 0; i < p.length; i += 9) {
    if (each) {
      _u.set(p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]);
      _v.set(p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]);
      _fn.crossVectors(_u, _v).normalize();
      _col.set(color((p[i] + p[i + 3] + p[i + 6]) / 3, (p[i + 1] + p[i + 4] + p[i + 7]) / 3, (p[i + 2] + p[i + 5] + p[i + 8]) / 3, _fn.x, _fn.y, _fn.z));
    }
    for (let k = 0; k < 9; k += 3) {
      pb.pos.push(p[i + k], p[i + k + 1], p[i + k + 2]);
      pb.nrm.push(n[i + k], n[i + k + 1], n[i + k + 2]);
      pb.col.push(_col.r, _col.g, _col.b);
      pb.lamp.push(lamp);
    }
  }
  g.dispose();
}

/** A closed outline [[u, v, r]…] traced into a path, each corner rounded over r (clamped to its edges). */
function trace(path, pts) {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x, y, r = 0] = pts[i], p = pts[(i + n - 1) % n], q = pts[(i + 1) % n];
    const d0 = Math.hypot(p[0] - x, p[1] - y) || 1, d1 = Math.hypot(q[0] - x, q[1] - y) || 1;
    const rr = Math.min(r, d0 * 0.45, d1 * 0.45);
    if (rr < 1e-4) { if (i) path.lineTo(x, y); else path.moveTo(x, y); continue; }
    const ax = x + ((p[0] - x) * rr) / d0, ay = y + ((p[1] - y) * rr) / d0;
    if (i) path.lineTo(ax, ay); else path.moveTo(ax, ay);
    path.quadraticCurveTo(x, y, x + ((q[0] - x) * rr) / d1, y + ((q[1] - y) * rr) / d1);
  }
  path.closePath();
  return path;
}
function shapeOf(pts, holes = []) {
  const s = trace(new THREE.Shape(), pts);
  for (const h of holes) s.holes.push(trace(new THREE.Path(), h));
  return s;
}
/** A shape extruded along +z over [0, depth], its edges rounded over `bevel` in `segs` rings. */
function extrude(sh, depth, bevel, segs = 1, curve = 3) {
  const bt = segs > 0 ? Math.min(bevel, depth * 0.45) : 0;
  const g = new THREE.ExtrudeGeometry(sh, {
    depth: Math.max(1e-4, depth - 2 * bt), steps: 1, curveSegments: Math.max(1, curve),
    bevelEnabled: bt > 1e-5, bevelThickness: bt, bevelSize: bt, bevelOffset: -bt, bevelSegments: Math.max(1, segs),
  });
  return g.translate(0, 0, bt);
}
function flip(g) {
  const a = g.getAttribute('position').array;
  for (let i = 0; i < a.length; i += 9) for (let k = 0; k < 3; k++) { const t = a[i + 3 + k]; a[i + 3 + k] = a[i + 6 + k]; a[i + 6 + k] = t; }
  return g;
}
function mirrorX(g) {
  const a = g.getAttribute('position').array;
  for (let i = 0; i < a.length; i += 3) a[i] = -a[i];
  return flip(g);
}

/** Points round a wheel arch (z, y) from its back foot over the top to its front foot, on the floor line yB. */
export function archPts(zc, yc, R, yB, segs = 10) {
  const a0 = Math.asin(Math.max(-1, Math.min(1, (yB - yc) / R))), out = [];
  for (let i = 0; i <= segs; i++) { const a = Math.PI - a0 - ((Math.PI - 2 * a0) * i) / segs; out.push([zc + R * Math.cos(a), yc + R * Math.sin(a), 0]); }
  return out;
}
/** A rectangle's outline from (u0, v0) to (u1, v1), its corners rounded over r. */
export const rect = (u0, v0, u1, v1, r = 0) => [[u0, v0, r], [u1, v0, r], [u1, v1, r], [u0, v1, r]];
/** A circle's outline (n-gon) round (u, v). */
export const circle = (u, v, r, n = 10) => Array.from({ length: n }, (_, i) => [u + r * Math.cos((i / n) * Math.PI * 2), v + r * Math.sin((i / n) * Math.PI * 2), 0]);

/** A closed side outline, sampled: where its front / back is at a height, where its top / bottom is at a z. */
export class Outline {
  constructor(pts, div = 8) {
    this.p = shapeOf(pts).getPoints(div).map((v) => [v.x, v.y]);
  }
  zAt(y, front = true) {
    let best = front ? -Infinity : Infinity;
    const p = this.p;
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      if ((a[1] - y) * (b[1] - y) > 0 || a[1] === b[1]) continue;
      const z = a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
      best = front ? Math.max(best, z) : Math.min(best, z);
    }
    return Number.isFinite(best) ? best : 0;
  }
  yAt(z, top = true) {
    let best = top ? -Infinity : Infinity;
    const p = this.p;
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      if ((a[0] - z) * (b[0] - z) > 0 || a[0] === b[0]) continue;
      const y = a[1] + ((z - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
      best = top ? Math.max(best, y) : Math.min(best, y);
    }
    return Number.isFinite(best) ? best : 0;
  }
}

// --- the parts --------------------------------------------------------------------------------------------------------
/** The inside of an arch is dark; everything else `color` (a colour or a per-triangle function, as put()). */
const archDark = (arches, color) => (cx, cy, cz, nx, ny, nz) => (Math.abs(nx) < 0.5 && arches.some((a) => Math.hypot(cz - a.z, cy - a.y) < a.r + 0.03) ? HV.liner : typeof color === 'function' ? color(cx, cy, cz, nx, ny, nz) : color);
/**
 * A body: a side profile [[z, y, r]…] extruded across the vehicle from x0 to x1, its long edges rounded over `bevel`.
 * `arches` [{ z, y, r }]: the wheel arches cut in its foot (outline them in it with archPts), dark inside.
 */
export function body(pb, pts, x0, x1, color, { bevel = 0.06, segs = 2, curve = 4, lamp = 0, crease = 0.6, arches = [] } = {}) {
  const g = extrude(shapeOf(pts), x1 - x0, bevel, segs, curve);
  g.rotateY(-Math.PI / 2).translate(x1, 0, 0); // (shape u → z, extrusion → x0 … x1)
  put(pb, g, arches.length ? archDark(arches, color) : color, lamp, crease);
}
/** A shape [[z, y, r]…] standing on both flanks (or one: side = ±1), from hw + x0 out to hw + x1. */
export function flank(pb, pts, hw, x0, x1, color, { side = 0, bevel = 0.004, lamp = 0, holes = [], crease = 0.6, segs = 1, curve = 2 } = {}) {
  for (const s of side ? [side] : [-1, 1]) {
    const g = extrude(shapeOf(pts, holes), x1 - x0, bevel, segs, curve);
    g.rotateY(-Math.PI / 2).translate(hw + x1, 0, 0);
    if (s < 0) mirrorX(g);
    put(pb, g, color, lamp, crease);
  }
}
/**
 * A shape [[x, y, r]…] on an end face, `t` thick, its back `inset` into the face: on the nose (end = 1) or the tail
 * (end = -1). `at`: the face's z, a number or a function of y (a raked windscreen). `mirror`: and its mirror image.
 */
export function face(pb, pts, at, t, color, { end = 1, inset = 0, bevel = 0.004, lamp = 0, holes = [], crease = 0.6, mirror = false, segs = 1, curve = 2 } = {}) {
  const zAt = typeof at === 'function' ? at : () => at;
  for (const m of mirror ? [1, -1] : [1]) {
    const P = m < 0 ? pts.map(([x, y, r]) => [-x, y, r]) : pts, H = m < 0 ? holes.map((h) => h.map(([x, y, r]) => [-x, y, r])) : holes;
    const g = extrude(shapeOf(P, H), t, bevel, segs, curve), a = g.getAttribute('position').array;
    for (let i = 0; i < a.length; i += 3) a[i + 2] = zAt(a[i + 1]) + end * (a[i + 2] - inset);
    if (end < 0) flip(g);
    put(pb, g, color, lamp, crease);
  }
}
/** A rounded box centred on (x, y, z). */
export function rbox(pb, x, y, z, w, h, d, r, color, lamp = 0, segs = 1) {
  const rr = Math.min(r, w / 2, h / 2, d / 2) * 0.98;
  const g = rr > 0.004 ? new RoundedBoxGeometry(w, h, d, segs, rr) : new THREE.BoxGeometry(w, h, d);
  put(pb, g.translate(x, y, z), color, lamp, 0.85);
}
/** A slanted bar from a to b ([x, y, z]), w × h in section (its h axis as near up as the bar allows). */
export function bar(pb, a, b, w, h, color, lamp = 0) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
  const g = new THREE.BoxGeometry(w, h, len).translate(0, 0, len / 2);
  const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), d.clone().negate(), Math.abs(d.y) / len > 0.95 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0));
  g.applyMatrix4(m).translate(a[0], a[1], a[2]);
  put(pb, g, color, lamp, 0);
}
/**
 * The band from z0 to z1 (rear to front), y0 to y1, along a flank, cut round the wheel arches (`pad` clear of them):
 * its pieces' outlines (an arch taller than the band splits it).
 */
export function band(z0, z1, y0, y1, arches, pad = 0.02, n = 10) {
  const A = arches.map((a) => ({ z: a.z, y: a.y, r: a.r + pad }));
  const foot = (z) => { let b = y0; for (const a of A) { const dz = z - a.z; if (Math.abs(dz) < a.r) b = Math.max(b, a.y + Math.sqrt(a.r * a.r - dz * dz)); } return b; };
  const zs = new Set([z0, z1]);
  for (const a of A) {
    for (let i = 0; i <= 2 * n; i++) zs.add(a.z - a.r + (a.r * i) / n);
    for (const y of [y0, y1]) { const d = y - a.y; if (Math.abs(d) < a.r) { const dz = Math.sqrt(a.r * a.r - d * d); zs.add(a.z - dz); zs.add(a.z + dz); } }
  }
  const Z = [...zs].filter((z) => z >= z0 && z <= z1).sort((p, q) => p - q), pieces = [];
  let run = null;
  for (let i = 0; i < Z.length; i++) {
    const b = foot(Z[i]);
    if (b < y1 - 1e-4) {
      if (!run) { run = []; if (i > 0) run.push([Z[i - 1], y1, 0]); }
      run.push([Z[i], b, 0]);
    } else if (run) { run.push([Z[i], y1, 0]); pieces.push(run); run = null; }
  }
  if (run) pieces.push(run);
  return pieces.map((r) => {
    const out = r.slice(), last = r[r.length - 1], first = r[0];
    if (last[1] < y1 - 1e-4) out.push([last[0], y1, 0]);
    if (first[1] < y1 - 1e-4) out.push([first[0], y1, 0]);
    return out;
  }).filter((p) => p.length >= 3);
}
/** A flare round an arch: a strip `w` wide over it, from its feet at y0. */
export function flare(a, w, y0, pad = 0.01, n = 12) {
  const inner = archPts(a.z, a.y, a.r + pad, y0, n), outer = archPts(a.z, a.y, a.r + pad + w, y0, n).reverse();
  return [...inner, ...outer];
}

/**
 * A wheel, its axle along x through (x, y, z), its face out towards side s (±1): a lathed tyre with rounded shoulders,
 * a dished rim with holes round it and a hub.
 */
export function wheel(pb, x, y, z, R, w, s, { rimFrac = 0.6, rim = HV.rim, hub = HV.hub, tyre = HV.tyre, holes = 8, segs = 16, dish = 0.05 } = {}) {
  const h = w / 2, rr = R * rimFrac, parts = [];
  const lathe = (pts, color, n = segs) => parts.push([new THREE.LatheGeometry(pts.map(([r, a]) => new THREE.Vector2(r, a)), n).rotateZ(-Math.PI / 2), color, 0.8]);
  const wall = (sg) => [[rr - 0.01, sg * (h - 0.05)], [rr + 0.05, sg * (h + 0.002)], [R - 0.07, sg * (h + 0.01)], [R - 0.02, sg * (h - 0.02)]];
  lathe([...wall(-1), [R, -h + 0.07], [R, h - 0.07], ...wall(1).reverse()], tyre); // bead, sidewall, shoulder, tread
  const fx = h - 0.035, hubR = rr * 0.38;
  const dishAt = (r) => fx - dish * Math.min(1, Math.max(0, (rr - 0.04 - r) / (rr - 0.04 - hubR)));
  lathe([[rr + 0.012, fx - 0.04], [rr + 0.008, fx + 0.004], [rr - 0.02, fx + 0.006], [rr - 0.04, fx], [hubR, fx - dish]], rim); // the lip, the dish
  lathe([[hubR, fx - dish], [hubR * 0.92, fx - dish + 0.035], [hubR * 0.45, fx - dish + 0.05], [0.001, fx - dish + 0.055]], hub, Math.max(8, segs >> 1)); // the hub
  for (let i = 0; i < holes; i++) {
    const ang = ((i + 0.5) / holes) * Math.PI * 2, rc = (rr - 0.04 + hubR) / 2;
    parts.push([new THREE.CircleGeometry(rr * 0.085, 6).rotateY(Math.PI / 2).translate(dishAt(rc) + 0.006, Math.sin(ang) * rc, Math.cos(ang) * rc), HV.liner, 0]);
  }
  for (const [g, color, crease] of parts) {
    if (s < 0) g.rotateY(Math.PI);
    put(pb, g.translate(x, y, z), color, 0, crease);
  }
}

// --- lamps ------------------------------------------------------------------------------------------------------------
/**
 * A tail lamp on the tail face at `at`: a gloss-black housing, the red-orange lens `pad` inside it and a brighter core
 * strip; on both sides. Returns the lens's rectangle for the brake lights [x, y, z, w, h] (both sides).
 */
function tailLamp(pb, LAMP, at, x0, y0, x1, y1, { pad = 0.035, r = 0.04, core = true, housing = true } = {}) {
  const zAt = typeof at === 'function' ? at : () => at;
  if (housing) face(pb, rect(x0, y0, x1, y1, r), at, 0.03, HV.gloss, { end: -1, mirror: true });
  const lx0 = x0 + pad, lx1 = x1 - pad, ly0 = y0 + pad, ly1 = y1 - pad;
  face(pb, rect(lx0, ly0, lx1, ly1, r * 0.7), at, 0.045, HV.tail, { end: -1, mirror: true, lamp: LAMP.tail });
  if (core) {
    const wide = lx1 - lx0 > ly1 - ly0, cx = (lx0 + lx1) / 2, cy = (ly0 + ly1) / 2, k = 0.32;
    const c = wide ? rect(lx0 + 0.04, cy - (ly1 - ly0) * k / 2, lx1 - 0.04, cy + (ly1 - ly0) * k / 2, 0.01) : rect(cx - (lx1 - lx0) * k / 2, ly0 + 0.04, cx + (lx1 - lx0) * k / 2, ly1 - 0.04, 0.01);
    face(pb, c, at, 0.05, HV.core, { end: -1, mirror: true, lamp: LAMP.tail });
  }
  const w = lx1 - lx0, h = ly1 - ly0, x = (lx0 + lx1) / 2, y = (ly0 + ly1) / 2, z = zAt(y);
  return [[x, y, z, w, h], [-x, y, z, w, h]];
}
/** A headlamp on the nose at `at`: a gloss-black housing with round LED lenses in it and a running-light strip. */
function headLamp(pb, LAMP, at, x0, y0, x1, y1, { lenses = 2, drl = 'top', r = 0.05 } = {}) {
  face(pb, rect(x0, y0, x1, y1, r), at, 0.03, HV.gloss, { mirror: true });
  const h = y1 - y0, lr = Math.min(h * 0.32, (x1 - x0) / (lenses * 2 + 1)), cy = drl === 'top' ? y0 + h * 0.42 : y0 + h / 2;
  for (let i = 0; i < lenses; i++) {
    const cx = x0 + ((x1 - x0) * (i + 0.5)) / lenses;
    face(pb, circle(cx, cy, lr, 12), at, 0.042, HV.head, { mirror: true, lamp: LAMP.head });
  }
  if (drl === 'top') face(pb, rect(x0 + 0.025, y1 - 0.045, x1 - 0.025, y1 - 0.022, 0.01), at, 0.042, HV.drl, { mirror: true, lamp: LAMP.head });
  else if (drl === 'under') face(pb, rect(x0 + 0.025, y0 + 0.022, x1 - 0.025, y0 + 0.045, 0.01), at, 0.042, HV.drl, { mirror: true, lamp: LAMP.head });
}
/** A dark plate on an end face. */
function plateOn(pb, at, y, end, w = 0.34, h = 0.16) {
  face(pb, rect(-w / 2, y - h / 2, w / 2, y + h / 2, 0.015), at, 0.05, HV.plate, { end });
  face(pb, rect(-w / 2 + 0.02, y - h / 2 + 0.02, w / 2 - 0.02, y + h / 2 - 0.02, 0.008), at, 0.053, '#2c2f39', { end });
}
/** Glass in a gloss-black surround on a flank: outline pts, the surround `rim` wider. */
function sideGlass(pb, pts, hw, { rim = 0.035, side = 0, out = 0 } = {}) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const grow = pts.map(([u, v, r = 0]) => { const du = u - cx, dv = v - cy, l = Math.hypot(du, dv) || 1; return [u + (du / l) * rim * 1.2, v + (dv / l) * rim * 1.2, r + rim]; });
  flank(pb, grow, hw, -0.004 + out, 0.008 + out, HV.gloss, { side });
  flank(pb, pts, hw, -0.004 + out, 0.014 + out, HV.glass, { side, bevel: 0.006 });
}

// --- the vehicles ------------------------------------------------------------------------------------------------------
// Each writes its body into `pb` and returns its size, axles and wheels, and its brake lights' lenses.

/**
 * CTA 40-ft low-floor bus: a white body rounded at the roof, the blue skirt and red pinstripe of the CTA's livery, a long
 * dark window band, a wraparound black windscreen surround with the amber destination sign, LED headlamps, a bike rack;
 * glass doors on the kerb side (front and middle), the engine grille and tall tail lamps at the back, an AC pod on the roof.
 */
function bus(pb, color, { LAMP }) {
  const L = 12, W = 2.6, hw = W / 2, wz = 3.3, R = 0.52, AR = 0.64, yB = 0.32, top = 3.08, fz = L / 2, BV = 0.085;
  const BLUE = '#1d5aa8', RED = '#c8323c', BAND = 0.98;
  const arches = [{ z: -wz, y: R, r: AR }, { z: wz, y: R, r: AR }];
  const outline = [[fz, yB, 0.06], [fz, BAND, 0], [fz, 1.04, 0], [fz - 0.06, 2.62, 0.05], [fz - 0.16, top, 0.34], [-fz + 0.1, top, 0.26], [-fz, 2.62, 0.05], [-fz, BAND, 0], [-fz, yB + 0.06, 0.08], ...archPts(-wz, R, AR, yB, 14), ...archPts(wz, R, AR, yB, 14)];
  const O = new Outline(outline), front = (y) => O.zAt(y, true), back = (y) => O.zAt(y, false);
  // the body: blue under the band line all round (its rounded foot and ends too), white above
  body(pb, outline, -hw, hw, (cx, cy, cz, nx) => (Math.abs(nx) < 0.97 && cy < BAND ? BLUE : color), { bevel: BV, segs: 2, curve: 5, arches });
  for (const p of band(-fz + BV, fz - BV, yB + BV, BAND, arches, BV)) flank(pb, p, hw, -0.004, 0.004, BLUE);
  for (const p of band(-fz + BV, fz - BV, 1.02, 1.08, arches, BV)) flank(pb, p, hw, -0.004, 0.006, RED);
  // the window band and its panes
  flank(pb, rect(-fz + 0.2, 1.42, fz - 0.2, 2.88, 0.1), hw, -0.004, 0.008, HV.gloss);
  for (let z = -5.65; z < 5.5; z += 1.4) flank(pb, rect(z, 1.5, Math.min(z + 1.3, 5.62), 2.8, 0.05), hw, -0.004, 0.013, HV.glass, { bevel: 0.005 });
  // the kerb side (-x): glass doors, front and middle
  for (const [z0, z1] of [[4.5, 5.62], [-0.82, 0.32]]) {
    flank(pb, rect(z0, yB + 0.08, z1, 2.9, 0.04), hw, -0.004, 0.018, HV.gloss, { side: -1 });
    const zm = (z0 + z1) / 2;
    for (const [a, b] of [[z0 + 0.05, zm - 0.015], [zm + 0.015, z1 - 0.05]]) flank(pb, rect(a, yB + 0.16, b, 2.8, 0.03), hw, -0.004, 0.024, HV.glass, { side: -1, bevel: 0.005 });
  }
  // the nose: the black surround, windscreen, destination sign, wipers
  face(pb, rect(-hw + 0.1, 1.1, hw - 0.1, 2.98, 0.08), front, 0.02, HV.gloss);
  face(pb, rect(-hw + 0.17, 1.16, hw - 0.17, 2.6, 0.08), front, 0.028, HV.glass, { bevel: 0.006 });
  face(pb, rect(-0.92, 2.7, 0.92, 2.9, 0.02), front, 0.026, '#1a1408');
  face(pb, rect(-0.82, 2.74, 0.82, 2.86, 0.01), front, 0.03, HV.sign, { lamp: LAMP.sign });
  for (const sx of [-1, 1]) face(pb, [[sx * 0.92, 1.22, 0], [sx * 0.88, 1.2, 0], [sx * 0.2, 1.92, 0], [sx * 0.24, 1.94, 0]], front, 0.036, HV.black);
  // lamps, bumper, plate, bike rack
  headLamp(pb, LAMP, front, 0.7, 0.62, 1.16, 0.88, { lenses: 2 });
  face(pb, rect(1.0, 0.92, 1.16, 0.97, 0.01), front, 0.03, HV.amber, { mirror: true });
  face(pb, rect(-hw + 0.06, yB + 0.02, hw - 0.06, 0.6, 0.05), front, 0.07, HV.gloss);
  face(pb, rect(-1.0, 0.58, 1.0, 0.61, 0.01), front, 0.075, HV.silver);
  plateOn(pb, front, 0.46, 1, 0.34, 0.15);
  const rz = fz + 0.13;
  for (const sx of [-1, 1]) {
    pb.box(sx * 0.55, 0.82, rz, 0.05, 0.5, 0.05, HV.silver);
    pb.box(sx * 0.55, 0.58, fz + 0.07, 0.05, 0.05, 0.14, HV.silver);
  }
  pb.box(0, 1.06, rz, 1.18, 0.05, 0.05, HV.silver);
  pb.box(0, 0.8, rz, 1.1, 0.03, 0.03, HV.silver);
  // mirrors out on arms from the roof's front corners
  for (const sx of [-1, 1]) {
    rbox(pb, sx * (hw + 0.1), 2.94, fz - 0.32, 0.3, 0.05, 0.05, 0.02, HV.black);
    rbox(pb, sx * (hw + 0.24), 2.66, fz - 0.32, 0.05, 0.56, 0.05, 0.02, HV.black);
    rbox(pb, sx * (hw + 0.25), 2.3, fz - 0.28, 0.08, 0.44, 0.24, 0.035, HV.gloss);
  }
  // the tail: rear window, engine grille, tall lamps, bumper, plate
  face(pb, rect(-1.02, 2.08, 1.02, 2.94, 0.08), back, 0.02, HV.gloss, { end: -1 });
  face(pb, rect(-0.92, 2.16, 0.92, 2.82, 0.06), back, 0.028, HV.glass, { end: -1, bevel: 0.006 });
  face(pb, rect(-0.86, 1.14, 0.86, 1.76, 0.05), back, 0.02, HV.gloss, { end: -1 }); // (four slats, not six: it took up too much of the tail; low, just over the blue band)
  for (let y = 1.24; y < 1.72; y += 0.13) pb.box(0, y, -fz - 0.03, 1.56, 0.035, 0.03, HV.steel);
  const brakes = tailLamp(pb, LAMP, back, 0.94, 0.66, 1.2, 1.92);
  face(pb, rect(0.98, 0.7, 1.16, 0.94, 0.02), back, 0.046, HV.amber, { end: -1, mirror: true });
  face(pb, rect(-hw + 0.06, yB + 0.02, hw - 0.06, 0.6, 0.05), back, 0.07, HV.gloss, { end: -1 });
  face(pb, rect(-1.0, 0.58, 1.0, 0.61, 0.01), back, 0.075, HV.silver, { end: -1 });
  plateOn(pb, back, 0.8, -1, 0.34, 0.15);
  // the roof: AC pod and the radiator hump over the engine
  rbox(pb, 0, top + 0.15, 1.8, 1.9, 0.32, 3.2, 0.14, '#e1e4ea', 0, 2);
  rbox(pb, 0, top + 0.07, -4.5, 1.7, 0.16, 2.0, 0.07, '#d4d8df');
  return { length: L, width: W, wheelZ: wz, wheelX: 1.06, wheelR: R, tyreW: 0.42, brakes, wheel: { rimFrac: 0.56, holes: 10 } };
}

/**
 * A small box truck (a delivery van): a cab in the paint — a short sloping hood, a raked windscreen, black cladding along
 * its foot and round its arch, a black grille, swept LED headlamps — and behind it, on its own frame, the taller,
 * wider cargo box in white with a band of the paint along it, amber markers along its top front, a roll-up door at the
 * back between tall tail lamps up the box's rear posts, a step bumper under it.
 */
function van(pb, color, { LAMP }) {
  const L = 5.6, W = 2.4, hw = W / 2, cw = 1.12, wz = 1.8, R = 0.42, AR = 0.5, yB = 0.36, fz = 2.8, BV = 0.07, CL = 0.62;
  const BOX = '#f3f2ee', BY = 0.58, TOP = 2.9, Z0 = 0.62; // (the box: not a pure grey, so a parked one keeps it white)
  const fa = { z: wz, y: R, r: AR }, ra = { z: -wz, y: R, r: AR };
  // the frame under the box, a mudguard over the rear wheels
  rbox(pb, 0, BY - 0.1, -1.0, 1.5, 0.2, 3.6, 0.04, HV.black);
  for (const sx of [-1, 1]) body(pb, flare({ z: -wz, y: R, r: R }, 0.05, R + 0.06, 0.06, 10), sx < 0 ? -hw + 0.02 : hw - 0.4, sx < 0 ? -hw + 0.4 : hw - 0.02, HV.black, { bevel: 0.01, segs: 1, curve: 1 });
  // the cab
  const cab = [[fz, yB, 0.08], [fz + 0.02, CL, 0], [fz + 0.02, 0.95, 0.04], [fz - 0.18, 1.2, 0.2], [2.02, 1.36, 0.1], [1.25, 2.14, 0.14], [1.02, 2.22, 0.1], [0.7, 2.22, 0.04], [0.7, 0.44, 0], ...archPts(wz, R, AR, yB, 12)];
  const C = new Outline(cab), front = (y) => C.zAt(y, true);
  body(pb, cab, -cw, cw, (cx, cy, cz, nx) => (Math.abs(nx) < 0.97 && cy < CL ? HV.black : color), { bevel: BV, segs: 2, curve: 5, arches: [fa] });
  for (const p of band(0.72, fz - BV, yB + BV, CL, [fa], BV)) flank(pb, p, cw, -0.004, 0.006, HV.black);
  flank(pb, flare(fa, 0.07, CL - 0.02, BV - 0.01), cw, -0.004, 0.02, HV.black);
  face(pb, [[-1.02, 1.38, 0.04], [1.02, 1.38, 0.04], [0.97, 2.18, 0.05], [-0.97, 2.18, 0.05]], front, 0.02, HV.gloss);
  face(pb, [[-0.97, 1.43, 0.04], [0.97, 1.43, 0.04], [0.92, 2.12, 0.05], [-0.92, 2.12, 0.05]], front, 0.028, HV.glass, { bevel: 0.006 });
  sideGlass(pb, [[0.86, 1.44, 0.03], [1.78, 1.44, 0.03], [1.16, 2.1, 0.05], [0.86, 2.1, 0.04]], cw);
  for (const sx of [-1, 1]) pb.box(sx * (cw + 0.008), 1.3, 1.2, 0.02, 0.05, 0.2, HV.black);
  // the nose: grille, lamps, bumper, plate, mirrors
  face(pb, rect(-0.58, 0.66, 0.58, 0.96, 0.05), front, 0.02, HV.gloss);
  face(pb, rect(-0.5, 0.79, 0.5, 0.825, 0.01), front, 0.03, HV.silver);
  headLamp(pb, LAMP, front, 0.6, 0.9, 1.04, 1.12, { lenses: 2 });
  face(pb, rect(0.96, 0.94, 1.04, 1.06, 0.015), front, 0.044, HV.amber, { mirror: true });
  face(pb, rect(-cw + 0.04, yB + 0.02, cw - 0.04, 0.64, 0.05), front, 0.07, HV.gloss);
  face(pb, rect(-0.44, 0.4, 0.44, 0.45, 0.01), front, 0.08, HV.silver);
  plateOn(pb, front, 0.54, 1, 0.34, 0.15);
  for (const sx of [-1, 1]) {
    rbox(pb, sx * (cw + 0.09), 1.62, 1.82, 0.2, 0.05, 0.07, 0.02, HV.black);
    rbox(pb, sx * (cw + 0.2), 1.76, 1.8, 0.07, 0.4, 0.22, 0.03, HV.gloss);
  }
  // the cargo box: square-cut, its edges rounded, a dark gap to the cab, the paint's band along it, markers
  const box = [[Z0, BY, 0.04], [Z0, TOP, 0.08], [-fz, TOP, 0.08], [-fz, BY, 0.04]];
  body(pb, box, -hw, hw, BOX, { bevel: 0.05, segs: 2, curve: 3 });
  rbox(pb, 0, 1.4, Z0 + 0.06, 2 * cw - 0.1, 1.6, 0.12, 0.02, HV.black);
  flank(pb, rect(-fz + 0.1, 1.06, Z0 - 0.08, 1.56, 0.03), hw, -0.004, 0.008, color);
  flank(pb, rect(-fz + 0.1, 1.62, Z0 - 0.08, 1.67, 0.01), hw, -0.004, 0.008, color);
  for (const sx of [-1, 1]) {
    for (const z of [Z0 - 0.12, -fz + 0.12]) rbox(pb, sx * (hw - 0.1), TOP + 0.03, z, 0.12, 0.06, 0.08, 0.02, z > 0 ? HV.amber : HV.tail);
    rbox(pb, sx * (hw + 0.004), BY + 0.04, -1.0, 0.02, 0.08, 3.4, 0.01, HV.black); // the box's rub rail
  }
  // the back: the roll-up door between the rear posts, its handle, the tall lamps, step bumper, plate
  face(pb, rect(-hw + 0.16, BY + 0.06, hw - 0.16, TOP - 0.14, 0.02), -fz, 0.012, '#dcdbd6', { end: -1 });
  for (let y = BY + 0.26; y < TOP - 0.2; y += 0.2) pb.box(0, y, -fz - 0.016, 2 * hw - 0.36, 0.02, 0.01, '#bdbcb7');
  pb.box(0, BY + 0.26, -fz - 0.03, 0.3, 0.05, 0.03, HV.black);
  const brakes = tailLamp(pb, LAMP, -fz, 1.0, 0.74, 1.16, 1.6, { pad: 0.025 });
  face(pb, rect(1.02, 0.62, 1.14, 0.72, 0.015), -fz, 0.046, HV.amber, { end: -1, mirror: true });
  rbox(pb, 0, 0.46, -fz - 0.1, 2 * hw - 0.2, 0.14, 0.24, 0.03, HV.gloss);
  rbox(pb, 0, 0.54, -fz - 0.16, 0.9, 0.04, 0.16, 0.01, HV.silver);
  face(pb, rect(-0.17, 0.3, 0.17, 0.43, 0.01), (y) => -fz - 0.22, 0.02, HV.plate, { end: -1 });
  return { length: L, width: W, wheelZ: wz, wheelX: 0.95, wheelR: R, tyreW: 0.34, brakes, wheel: { rimFrac: 0.62, holes: 6, dish: 0.04 } };
}

const darker = (hex, k) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();

/**
 * Chicago Fire Department ambulance: a short van cab (its hood, a raked windscreen, a black grille, silver bumper) and
 * the white box module behind it, the red stripe bands, a Star of Life on each side, the red / white lightbar on the
 * cab and red lamps at the module's corners (where ambient.js's blinkers sit), tall tail lamps either side of the rear
 * doors (car.js hangs the doors themselves, so Medevac can swing them).
 */
function ambulance(pb, color, { LAMP, starOfLife }) {
  const L = 6.4, W = 2.45, hw = W / 2, cw = 1.14, wz = 2.15, R = 0.46, AR = 0.55, fz = L / 2, BV = 0.07;
  const RED = '#d42a30', WHITE = color;
  const fa = { z: wz, y: R, r: AR }, ra = { z: -wz, y: R, r: AR };
  const cab = [[fz, 0.4, 0.08], [fz + 0.02, 0.95, 0.04], [fz - 0.16, 1.24, 0.16], [2.68, 1.38, 0.08], [2.44, 2.38, 0.08], [2.36, 2.44, 0.1], [1.15, 2.44, 0], [1.15, 0.44, 0], ...archPts(wz, R, AR, 0.4, 12)];
  const C = new Outline(cab), front = (y) => C.zAt(y, true);
  body(pb, cab, -cw, cw, (cx, cy, cz, nx) => (Math.abs(nx) < 0.97 && cy < 0.62 ? HV.black : WHITE), { bevel: BV, segs: 2, curve: 5, arches: [fa] });
  const mod = [[1.18, 0.5, 0.04], [1.18, 3.06, 0.1], [-fz + 0.05, 3.06, 0.1], [-fz + 0.05, 0.5, 0.04], ...archPts(-wz, R, AR, 0.5, 12)];
  body(pb, mod, -hw, hw, WHITE, { bevel: 0.08, segs: 2, curve: 4, arches: [ra] });
  // the cab: black cladding at its foot and round its arch, glass, door handles, mirrors
  for (const p of band(1.2, fz - BV, 0.4 + BV, 0.62, [fa], BV)) flank(pb, p, cw, -0.004, 0.006, HV.black);
  flank(pb, flare(fa, 0.06, 0.6, BV - 0.01), cw, -0.004, 0.018, HV.black);
  face(pb, [[-1.04, 1.4, 0.04], [1.04, 1.4, 0.04], [1.0, 2.36, 0.05], [-1.0, 2.36, 0.05]], front, 0.02, HV.gloss);
  face(pb, [[-0.99, 1.45, 0.04], [0.99, 1.45, 0.04], [0.95, 2.3, 0.05], [-0.95, 2.3, 0.05]], front, 0.028, HV.glass, { bevel: 0.006 });
  sideGlass(pb, [[1.32, 1.5, 0.03], [2.5, 1.5, 0.03], [2.36, 2.3, 0.04], [1.32, 2.3, 0.04]], cw);
  for (const sx of [-1, 1]) {
    pb.box(sx * (cw + 0.008), 1.36, 1.5, 0.02, 0.05, 0.2, HV.black);
    rbox(pb, sx * (cw + 0.08), 1.6, 2.5, 0.18, 0.05, 0.07, 0.02, HV.black);
    rbox(pb, sx * (cw + 0.17), 1.74, 2.48, 0.07, 0.36, 0.2, 0.03, HV.gloss);
  }
  // the nose: grille, lamps, silver bumper, plate
  face(pb, rect(-0.58, 0.68, 0.58, 0.98, 0.05), front, 0.02, HV.gloss);
  for (const y of [0.76, 0.84, 0.92]) face(pb, rect(-0.5, y - 0.012, 0.5, y + 0.012, 0.005), front, 0.03, HV.steel);
  headLamp(pb, LAMP, front, 0.62, 0.9, 1.04, 1.12, { lenses: 2 });
  face(pb, rect(0.96, 0.94, 1.04, 1.06, 0.015), front, 0.044, HV.amber, { mirror: true });
  face(pb, rect(-cw + 0.03, 0.42, cw - 0.03, 0.66, 0.06), front, 0.08, HV.silver);
  plateOn(pb, front, 0.54, 1, 0.34, 0.15);
  // the module: red bands, the Star of Life, corner lamps, a roof unit
  for (const p of band(-fz + 0.14, 1.1, 0.5 + 0.09, 0.9, [ra], 0.09)) flank(pb, p, hw, -0.004, 0.006, RED);
  for (const p of band(1.2, fz - BV, 0.7, 0.86, [fa], BV)) flank(pb, p, cw, -0.004, 0.006, RED);
  flank(pb, rect(-fz + 0.14, 1.28, 1.1, 1.62, 0.02), hw, -0.004, 0.006, RED);
  flank(pb, rect(-fz + 0.14, 1.67, 1.1, 1.71, 0.01), hw, -0.004, 0.006, RED);
  for (const sx of [-1, 1]) {
    starOfLife(pb, [sx * (hw + 0.006), 2.3, -0.95], [0, 0, -sx], [0, 1, 0], [sx, 0, 0], 0.46, { step: 0.008 });
    for (const z of [-3.0, 1.1]) rbox(pb, sx * (hw - 0.12), 3.0, z, 0.24, 0.16, 0.24, 0.04, '#ff3a46', LAMP.policeR);
  }
  face(pb, rect(-0.9, 2.62, 0.9, 2.86, 0.03), 1.18, 0.02, RED);
  rbox(pb, 0, 3.14, -1.2, 1.2, 0.16, 1.4, 0.06, '#dfe2e8');
  // the tail: lamps up the corner posts beside the doors, the step, plate
  const back = -fz + 0.05;
  const brakes = tailLamp(pb, LAMP, back, 1.0, 0.7, 1.19, 1.72, { pad: 0.03 });
  face(pb, rect(1.03, 0.74, 1.16, 0.92, 0.02), back, 0.046, HV.amber, { end: -1, mirror: true });
  face(pb, rect(1.03, 1.86, 1.16, 2.02, 0.02), back, 0.046, HV.white, { end: -1, mirror: true });
  rbox(pb, 0, 0.56, -fz - 0.12, 2.2, 0.1, 0.36, 0.03, HV.steel);
  face(pb, rect(-hw + 0.04, 0.44, hw - 0.04, 0.5, 0.02), back, 0.06, HV.gloss, { end: -1 });
  // the lightbar on the cab roof (ambient.js BARS: lamps at x ±0.24 / ±0.7, y 2.6, z 2.2)
  rbox(pb, 0, 2.49, 2.2, 1.92, 0.1, 0.38, 0.04, HV.gloss);
  [-0.7, -0.24, 0.24, 0.7].forEach((x, k) => rbox(pb, x, 2.6, 2.2, 0.42, 0.14, 0.32, 0.05, k % 2 ? '#f4f4f0' : '#ff3a46', k % 2 ? LAMP.fireW : LAMP.policeR));
  return { length: L, width: W, wheelZ: wz, wheelX: 0.96, wheelR: R, tyreW: 0.36, brakes, wheel: { rimFrac: 0.6, holes: 8 } };
}

/**
 * Chicago fire engine: a flat-fronted custom cab (red, the white roof, a big two-pane windscreen, a chrome grille, quad
 * lamps, an extended bumper), the red body with silver roll-up lockers, a white rub stripe, the hose bed and ladder
 * rack on top, the red / white lightbar (ambient.js BARS) and tall tail lamps. The deck gun is car.js's own turret.
 */
function fire(pb, color, { LAMP }) {
  const L = 8.4, W = 2.5, hw = W / 2, wz = 2.75, R = 0.58, AR = 0.68, fz = L / 2, BV = 0.07, WHITE = '#f4f2ec', ROOF = 2.6;
  const fa = { z: wz, y: R, r: AR }, ra = { z: -wz, y: R, r: AR };
  const cab = [[fz, 0.42, 0.06], [fz + 0.02, 1.5, 0.04], [fz - 0.08, 1.62, 0.06], [fz - 0.22, 2.48, 0.1], [fz - 0.35, ROOF, 0.16], [1.95, ROOF, 0.06], [1.95, 0.5, 0], ...archPts(wz, R, AR, 0.42, 14)];
  const C = new Outline(cab), front = (y) => C.zAt(y, true);
  body(pb, cab, -hw, hw, (cx, cy, cz, nx) => (Math.abs(nx) < 0.97 && cy > 2.45 ? WHITE : color), { bevel: BV, segs: 2, curve: 5, arches: [fa] });
  flank(pb, rect(2.02, 2.45, fz - 0.4, ROOF - BV, 0), hw, -0.004, 0.004, WHITE);
  const bod = [[1.9, 0.55, 0.03], [1.9, 2.78, 0.06], [-fz, 2.78, 0.06], [-fz, 0.55, 0.04], ...archPts(-wz, R, AR, 0.55, 14)];
  body(pb, bod, -hw, hw, color, { bevel: 0.06, segs: 2, curve: 4, arches: [ra] });
  // the cab's glass, door seams and mirrors
  face(pb, rect(-1.16, 1.64, 1.16, 2.52, 0.06), front, 0.02, HV.gloss);
  for (const sx of [-1, 1]) face(pb, [[sx * 0.05, 1.7, 0.03], [sx * 1.1, 1.7, 0.05], [sx * 1.1, 2.45, 0.06], [sx * 0.05, 2.45, 0.03]], front, 0.028, HV.glass, { bevel: 0.006 });
  sideGlass(pb, [[3.0, 1.72, 0.03], [3.9, 1.72, 0.03], [3.82, 2.38, 0.04], [3.0, 2.38, 0.04]], hw);
  sideGlass(pb, rect(2.12, 1.72, 2.86, 2.38, 0.04), hw);
  for (const z of [2.93, 2.06]) pb.box(0, 1.5, z, W + 0.016, 1.84, 0.02, HV.black);
  for (const sx of [-1, 1]) {
    pb.box(sx * (hw + 0.008), 1.5, 3.7, 0.02, 0.05, 0.2, HV.silver);
    rbox(pb, sx * (hw + 0.12), 2.1, fz - 0.2, 0.26, 0.05, 0.05, 0.02, HV.silver);
    rbox(pb, sx * (hw + 0.26), 2.0, fz - 0.18, 0.07, 0.5, 0.22, 0.03, HV.gloss);
  }
  // the nose: chrome grille, quad lamps, amber signals, the extended bumper, plate
  face(pb, rect(-0.6, 0.8, 0.6, 1.46, 0.04), front, 0.03, HV.silver);
  for (let y = 0.88; y < 1.42; y += 0.09) face(pb, rect(-0.54, y, 0.54, y + 0.035, 0.005), front, 0.04, HV.gloss);
  headLamp(pb, LAMP, front, 0.68, 0.98, 1.16, 1.3, { lenses: 2, drl: 'under' });
  face(pb, rect(0.7, 1.34, 1.14, 1.42, 0.02), front, 0.04, HV.amber, { mirror: true });
  face(pb, rect(0.7, 0.66, 1.14, 0.9, 0.03), front, 0.03, HV.gloss, { mirror: true });
  rbox(pb, 0, 0.62, fz + 0.16, W + 0.06, 0.32, 0.36, 0.06, HV.silver, 0, 2);
  plateOn(pb, (y) => fz + 0.34, 0.62, 1, 0.34, 0.15);
  // the body: roll-up lockers (silver, ribbed) clear of the rear arch, the white rub stripe
  const lockers = [[0.42, 1.78, 1.0], [-1.0, 0.32, 1.0], [-2.0, -1.1, 1.0], [-3.42, -2.08, 1.4], [-fz + 0.12, -3.5, 1.0]];
  for (const [z0, z1, y0] of lockers) {
    flank(pb, rect(z0, y0, z1, 2.62, 0.03), hw, -0.004, 0.01, HV.silver);
    for (let y = y0 + 0.12; y < 2.56; y += 0.13) for (const sx of [-1, 1]) pb.box(sx * (hw + 0.012), y, (z0 + z1) / 2, 0.01, 0.025, z1 - z0 - 0.06, HV.steel);
  }
  for (const p of band(-fz + 0.08, 1.86, 0.8, 0.92, [ra], 0.08)) flank(pb, p, hw, -0.004, 0.008, WHITE);
  for (const p of band(2.0, fz - BV, 0.8, 0.92, [fa], 0.08)) flank(pb, p, hw, -0.004, 0.008, WHITE);
  // the top: hose bed and the ladder rack
  rbox(pb, 0, 2.86, -2.1, W - 0.5, 0.16, 3.7, 0.05, HV.black);
  for (const sx of [-1, 1]) {
    rbox(pb, sx * 0.78, 3.05, -1.5, 0.09, 0.09, 5.2, 0.03, HV.silver);
    for (const z of [-3.7, 0.7]) pb.box(sx * 0.78, 2.92, z, 0.06, 0.2, 0.06, HV.silver);
  }
  for (let z = -3.9; z <= 0.9; z += 0.6) pb.box(0, 3.05, z, 1.56, 0.05, 0.07, HV.silver);
  // the tail: tall lamps, a silver roll-up door between them, the step, plate
  const back = -fz;
  const brakes = tailLamp(pb, LAMP, back, 0.96, 0.66, 1.2, 1.72, { pad: 0.03 });
  face(pb, rect(1.0, 1.82, 1.16, 2.0, 0.02), back, 0.046, HV.amber, { end: -1, mirror: true });
  face(pb, rect(-0.84, 0.98, 0.84, 2.62, 0.03), back, 0.012, HV.silver, { end: -1 });
  for (let y = 1.08; y < 2.56; y += 0.13) pb.box(0, y, back - 0.016, 1.6, 0.025, 0.01, HV.steel);
  rbox(pb, 0, 0.6, back - 0.2, W - 0.2, 0.12, 0.42, 0.03, HV.steel);
  face(pb, rect(-hw + 0.04, 0.55, hw - 0.04, 0.86, 0.04), back, 0.05, HV.gloss, { end: -1 });
  plateOn(pb, back, 0.74, -1, 0.34, 0.15);
  // the lightbar (ambient.js BARS: lamps at x ±0.25 / ±0.75, y 2.8, z 3.3)
  rbox(pb, 0, 2.66, 3.3, 2.04, 0.12, 0.44, 0.04, HV.gloss);
  [-0.75, -0.25, 0.25, 0.75].forEach((x, k) => rbox(pb, x, 2.8, 3.3, 0.46, 0.16, 0.36, 0.05, k % 2 ? '#f4f2ec' : '#ff3a46', k % 2 ? LAMP.fireW : LAMP.policeR));
  return { length: L, width: W, wheelZ: wz, wheelX: 1.04, wheelR: R, tyreW: 0.42, brakes, wheel: { rimFrac: 0.56, holes: 10 } };
}

/**
 * Chicago Streets & Sanitation garbage truck, the department's own light sky blue: a tall flat-fronted low-entry cab
 * (a big two-pane windscreen, amber markers along the roof, the bronze fascia and bumper with the lamps set in it, the
 * city seal and the department's lettering on the doors, mirrors out on arms), the rear-loader packer body on its
 * frame with rounded shoulders, framed panels and red / white tape, the tailgate sloping down to the hopper over the
 * riding steps, amber strobes on it (ambient.js flashes them), bronze wheels on a tandem rear axle under mudguards.
 */
function garbage(pb, color, { LAMP }) {
  const L = 9.6, W = 2.5, hw = W / 2, wz = 3.0, R = 0.58, AR = 0.68, fz = L / 2, BV = 0.07;
  const BRONZE = '#d2b690', SHADE = '#9fd2e6', NAVY = '#2b3d58', DARK = '#2a2b32';
  const fa = { z: wz, y: R, r: AR };
  // the frame the body sits on, the tanks behind the front wheels
  rbox(pb, 0, 0.92, -0.3, 1.5, 0.36, 8.6, 0.05, DARK);
  for (const sx of [-1, 1]) rbox(pb, sx * (hw - 0.3), 0.82, 1.62, 0.5, 0.52, 0.72, 0.08, HV.black);
  // the cab
  const cab = [[fz, 0.45, 0.06], [fz + 0.02, 1.28, 0.03], [fz, 1.98, 0.04], [fz - 0.14, 2.96, 0.06], [fz - 0.2, 3.2, 0.12], [2.2, 3.2, 0.08], [2.2, 0.62, 0], ...archPts(wz, R, AR, 0.45, 14)];
  const C = new Outline(cab), front = (y) => C.zAt(y, true);
  body(pb, cab, -hw, hw, (cx, cy, cz, nx) => (Math.abs(nx) < 0.97 && cy < 1.3 && cz > fz - 0.5 ? BRONZE : color), { bevel: BV, segs: 2, curve: 5, arches: [fa] });
  face(pb, rect(-hw + 0.06, 2.02, hw - 0.06, 2.98, 0.06), front, 0.02, HV.gloss);
  for (const sx of [-1, 1]) face(pb, [[sx * 0.06, 2.07, 0.03], [sx * 1.12, 2.07, 0.05], [sx * 1.12, 2.92, 0.06], [sx * 0.06, 2.92, 0.03]], front, 0.028, HV.glass, { bevel: 0.006 });
  for (const x of [-0.62, 0.55]) face(pb, rect(x - 0.02, 2.4, x + 0.02, 2.88, 0.01), front, 0.04, HV.black);
  for (let i = 0; i < 5; i++) rbox(pb, -0.9 + i * 0.45, 3.24, fz - 0.24, 0.14, 0.07, 0.08, 0.02, HV.amber);
  face(pb, rect(-0.7, 1.32, 0.7, 1.82, 0.04), front, 0.012, SHADE);
  // the bronze fascia: lamps set in it, bumper, plate
  face(pb, rect(-hw + 0.06, 0.6, hw - 0.06, 1.28, 0.04), front, 0.01, BRONZE);
  headLamp(pb, LAMP, front, 0.62, 0.9, 1.02, 1.12, { lenses: 2 });
  face(pb, rect(1.04, 0.88, 1.16, 1.12, 0.02), front, 0.04, HV.amber, { mirror: true });
  rbox(pb, 0, 0.52, fz + 0.12, W + 0.06, 0.28, 0.26, 0.06, BRONZE, 0, 2);
  plateOn(pb, (y) => fz + 0.25, 0.54, 1, 0.34, 0.15);
  // the cab's sides: the low-entry step and its window, the door's glass, seal and lettering, the mirrors
  for (const sx of [-1, 1]) rbox(pb, sx * (hw - 0.16), 0.48, 4.12, 0.34, 0.3, 0.56, 0.05, BRONZE);
  sideGlass(pb, rect(4.0, 0.98, 4.5, 1.62, 0.04), hw);
  sideGlass(pb, [[3.7, 2.08, 0.03], [4.55, 2.08, 0.03], [4.5, 2.92, 0.04], [3.7, 2.92, 0.04]], hw);
  sideGlass(pb, rect(2.42, 2.08, 3.56, 2.92, 0.04), hw);
  for (const z of [3.62, 4.62]) pb.box(0, 1.6, z, W + 0.016, 1.6, 0.02, HV.black);
  flank(pb, circle(3.0, 1.95, 0.2, 16), hw, -0.004, 0.01, NAVY);
  flank(pb, circle(3.0, 1.95, 0.16, 16), hw, -0.004, 0.016, HV.white);
  flank(pb, circle(3.0, 1.95, 0.075, 12), hw, -0.004, 0.022, '#c9a64a');
  for (const [y, l] of [[1.64, 0.62], [1.56, 0.5]]) flank(pb, rect(3.0 - l / 2, y - 0.022, 3.0 + l / 2, y + 0.022), hw, -0.004, 0.012, NAVY);
  for (const sx of [-1, 1]) {
    rbox(pb, sx * (hw + 0.18), 2.82, fz - 0.16, 0.36, 0.05, 0.05, 0.02, DARK);
    rbox(pb, sx * (hw + 0.38), 2.5, fz - 0.16, 0.1, 0.62, 0.28, 0.04, color);
    rbox(pb, sx * (hw + 0.38), 2.02, fz - 0.16, 0.1, 0.22, 0.22, 0.05, HV.gloss);
  }
  // the packer body: rounded shoulders, a dark gap behind the cab, framed panels, tape along its foot
  const gateZ = -fz + 1.9;
  pb.box(0, 2.2, 2.14, W - 0.24, 2.0, 0.12, DARK);
  body(pb, [[2.08, 1.24, 0.05], [2.08, 3.66, 0.1], [gateZ, 3.66, 0.1], [gateZ, 1.24, 0.05]], -hw, hw, color, { bevel: 0.24, segs: 3, curve: 3 });
  flank(pb, rect(gateZ + 0.24, 1.5, 2.0 - 0.2, 1.62, 0), hw, -0.004, 0.006, SHADE);
  for (let z = gateZ + 0.26, k = 0; z < 1.7; z += 0.3, k++) flank(pb, rect(z, 1.66, z + 0.3, 1.74), hw, -0.004, 0.01, k % 2 ? '#f4f4f0' : '#d8323c');
  for (const zc of [gateZ + 0.95, gateZ + 2.25]) flank(pb, rect(zc - 0.56, 2.06, zc + 0.56, 3.14, 0.04), hw, -0.004, 0.012, '#d3e5ec', { holes: [rect(zc - 0.5, 2.12, zc + 0.5, 3.08, 0.03)] });
  flank(pb, rect(1.5, 1.6, 1.96, 3.3, 0.04), hw, -0.004, 0.008, DARK);
  // the tailgate: tall where it meets the body, sloping down and back to the hopper's sill behind the wheels
  const gate = [[gateZ, 1.24, 0.03], [gateZ, 3.7, 0.06], [-fz + 0.5, 3.1, 0.14], [-fz, 0.95, 0.06], [-3.76, 0.95, 0.04], [-3.72, 1.24, 0.03]];
  body(pb, gate, -hw, hw, color, { bevel: 0.1, segs: 2, curve: 3 });
  const G = new Outline(gate), back = (y) => G.zAt(y, false);
  face(pb, rect(-hw + 0.3, 1.05, hw - 0.3, 1.95, 0.06), back, 0.03, '#15161b', { end: -1 });
  face(pb, rect(-hw + 0.4, 1.55, hw - 0.4, 1.9, 0.03), back, 0.045, '#5a5f6a', { end: -1 });
  for (let x = -hw + 0.16, k = 0; x < hw - 0.22; x += 0.3, k++) face(pb, rect(x, 2.2, x + 0.3, 2.28), back, 0.02, k % 2 ? '#f4f4f0' : '#d8323c', { end: -1 });
  const brakes = tailLamp(pb, LAMP, back, 0.86, 1.08, 1.12, 1.42, { pad: 0.03 });
  rbox(pb, 0, 0.98, -fz - 0.05, W - 0.2, 0.14, 0.3, 0.03, HV.steel);
  for (const sx of [-1, 1]) {
    rbox(pb, sx * (hw - 0.25), 3.2, -fz + 0.62, 0.22, 0.18, 0.22, 0.05, '#ffb02e', LAMP.amber); // tailgate strobes (ambient.js GARBAGE.beacons)
    rbox(pb, sx * (hw - 0.35), 0.58, -fz - 0.12, 0.6, 0.07, 0.42, 0.02, HV.steel); // riding steps
    rbox(pb, sx * (hw + 0.06), 1.9, -fz + 0.65, 0.05, 1.2, 0.05, 0.02, HV.steel); // grab bars
    for (const y of [1.35, 2.45]) pb.box(sx * (hw + 0.03), y, -fz + 0.65, 0.08, 0.05, 0.05, HV.steel);
    bar(pb, [sx * (hw + 0.07), 1.3, gateZ + 0.2], [sx * (hw + 0.07), 2.9, -fz + 0.6], 0.12, 0.12, DARK); // the tailgate's lift ram
    pb.box(sx * (hw - 0.25), 0.6, -3.66, 0.5, 0.7, 0.03, HV.black); // mud flaps
  }
  // mudguards over the tandem rear axle
  for (const z of [-3.0, -1.62]) for (const sx of [-1, 1]) {
    const g = flare({ z, y: R, r: R }, 0.05, R + 0.1, 0.06, 10);
    body(pb, g, sx < 0 ? -hw : hw - 0.46, sx < 0 ? -hw + 0.46 : hw, HV.black, { bevel: 0.01, segs: 1, curve: 1 });
  }
  return { length: L, width: W, wheelZ: wz, wheelX: 1.04, wheelR: R, tyreW: 0.42, extraAxle: -1.62, brakes, wheel: { rimFrac: 0.56, holes: 10, rim: '#cbb08a', hub: '#8d7756' } };
}

/**
 * Streets & Sanitation winter truck: an orange flat-fronted cab, the V-box salt hopper on its frame (the load of salt
 * on top), a curved yellow moldboard angled across the nose on its push frame, the spinner and chute at the back,
 * amber beacons on the cab roof (winter.js flashes them).
 */
function plow(pb, color, { LAMP }) {
  const L = 8.0, W = 2.5, hw = W / 2, wz = 2.6, R = 0.58, AR = 0.68, fz = 3.8, BV = 0.07, ROOF = 2.84, DARK = '#2a2b32';
  const fa = { z: wz, y: R, r: AR };
  rbox(pb, 0, 0.92, -0.2, 1.5, 0.36, 7.4, 0.05, DARK); // the frame
  const cab = [[fz, 0.5, 0.06], [fz + 0.02, 1.55, 0.04], [fz - 0.04, 1.9, 0.05], [fz - 0.2, 2.72, 0.08], [fz - 0.3, ROOF, 0.14], [1.7, ROOF, 0.06], [1.7, 0.62, 0], ...archPts(wz, R, AR, 0.5, 14)];
  const C = new Outline(cab), front = (y) => C.zAt(y, true);
  body(pb, cab, -hw, hw, (cx, cy, cz, nx) => (Math.abs(nx) < 0.97 && cy < 0.78 ? HV.black : color), { bevel: BV, segs: 2, curve: 5, arches: [fa] });
  face(pb, rect(-hw + 0.08, 1.92, hw - 0.08, 2.76, 0.06), front, 0.02, HV.gloss);
  face(pb, rect(-hw + 0.14, 1.97, hw - 0.14, 2.7, 0.05), front, 0.028, HV.glass, { bevel: 0.006 });
  sideGlass(pb, [[2.0, 1.95, 0.03], [3.5, 1.95, 0.03], [3.42, 2.66, 0.04], [2.0, 2.66, 0.04]], hw);
  pb.box(0, 1.55, 2.9, W + 0.016, 1.6, 0.02, HV.black);
  face(pb, rect(-0.66, 0.84, 0.66, 1.5, 0.05), front, 0.02, HV.gloss);
  for (let y = 0.92; y < 1.46; y += 0.1) face(pb, rect(-0.58, y, 0.58, y + 0.04, 0.005), front, 0.03, HV.steel);
  headLamp(pb, LAMP, front, 0.72, 1.12, 1.14, 1.36, { lenses: 2 });
  face(pb, rect(0.74, 0.96, 1.12, 1.06, 0.02), front, 0.04, HV.amber, { mirror: true });
  for (const sx of [-1, 1]) {
    rbox(pb, sx * (hw + 0.12), 2.2, fz - 0.24, 0.26, 0.05, 0.05, 0.02, HV.black);
    rbox(pb, sx * (hw + 0.26), 2.06, fz - 0.22, 0.07, 0.5, 0.22, 0.03, HV.gloss);
  }
  // the beacon bar and its amber beacons
  rbox(pb, 0, 2.9, fz - 1.05, 1.4, 0.1, 0.36, 0.04, HV.gloss);
  for (const sx of [-1, 1]) rbox(pb, sx * 0.5, 3.04, fz - 1.05, 0.34, 0.24, 0.3, 0.08, '#ffb02e', LAMP.amber);
  // the salt hopper: a V-box along the frame, its ribs, the load heaped in it
  const hop = [[-hw, 2.86, 0.06], [hw, 2.86, 0.06], [1.08, 1.5, 0.1], [0.56, 1.12, 0.08], [-0.56, 1.12, 0.08], [-1.08, 1.5, 0.1]];
  face(pb, hop, -3.3, 4.5, color, { bevel: 0.06, segs: 2, curve: 3 });
  for (let z = -3.0; z <= 1.0; z += 0.8) for (const sx of [-1, 1]) bar(pb, [sx * 1.2, 2.8, z], [sx * 0.98, 1.4, z], 0.06, 0.08, darker(color, 0.78));
  rbox(pb, 0, 2.9, -1.05, W - 0.3, 0.06, 4.2, 0.02, '#5a3d2a');
  rbox(pb, 0, 2.98, -1.05, W - 0.5, 0.2, 3.6, 0.09, '#e4ded6', 0, 2);
  // the spreader at the back: chute, spinner, the rear light bar with its lamps, mud flaps
  rbox(pb, 0, 0.95, -L / 2 + 0.3, 0.9, 0.5, 0.5, 0.06, DARK);
  // the spinner: a flat disc under the chute
  for (const [r, y, c] of [[0.45, 0.62, '#9aa1ad'], [0.12, 0.66, DARK]]) {
    const g = new THREE.CylinderGeometry(r, r, 0.05, 16).translate(0, y, -L / 2 + 0.3);
    put(pb, g, c, 0, 0.7);
  }
  rbox(pb, 0, 1.0, -3.6, W - 0.1, 0.26, 0.2, 0.04, HV.gloss);
  const brakes = tailLamp(pb, LAMP, -3.7, 0.72, 0.89, 1.14, 1.11, { pad: 0.025, housing: false });
  for (const sx of [-1, 1]) pb.box(sx * (hw - 0.22), 0.5, -3.5, 0.5, 0.6, 0.03, HV.black);
  // mudguards over the rear axle
  for (const sx of [-1, 1]) body(pb, flare({ z: -wz, y: R, r: R }, 0.05, R + 0.1, 0.06, 10), sx < 0 ? -hw : hw - 0.46, sx < 0 ? -hw + 0.46 : hw, HV.black, { bevel: 0.01, segs: 1, curve: 1 });
  // the moldboard: a curved blade angled across the nose (its left end forward), a black cutting edge, the push frame
  const mold = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8, a = t * 1.4; mold.push([0.22 * Math.sin(a) - 0.1 * t, 0.3 + 1.0 * t, i === 8 ? 0.03 : 0]); }
  const back2 = mold.slice().reverse().map(([z, y]) => [z - 0.1, y, 0]);
  const blade = (pts, y0, color2) => {
    const g = extrude(shapeOf(pts), 3.3, 0.02, 1, 2);
    g.rotateY(-Math.PI / 2).translate(1.65, 0, 0);
    const a = g.getAttribute('position').array;
    for (let i = 0; i < a.length; i += 3) a[i + 2] += fz + 1.0 - 0.212 * a[i];
    put(pb, g, color2, 0, 0.6);
  };
  blade([...mold, ...back2], 0.3, '#ffc21a');
  blade([[0.02, 0.18, 0], [0.04, 0.34, 0], [-0.08, 0.34, 0], [-0.1, 0.18, 0]], 0.18, '#1d1d24');
  for (const sx of [-1, 1]) {
    bar(pb, [sx * 0.6, 0.8, fz - 0.1], [sx * 0.6, 0.8, fz + 0.95 - 0.212 * sx * 0.6], 0.16, 0.16, DARK);
    bar(pb, [sx * 0.6, 1.3, fz + 0.02], [sx * 0.6, 0.85, fz + 0.9 - 0.212 * sx * 0.6], 0.1, 0.1, DARK);
  }
  return { length: L, width: W, wheelZ: wz, wheelX: 1.04, wheelR: R, tyreW: 0.42, brakes, wheel: { rimFrac: 0.56, holes: 10 } };
}

/**
 * Open-top double-decker sightseeing bus: the maroon body rounded at its ends, a cream waist stripe and cream band at
 * the deck line, a dark lower-deck window band, the front door on the kerb side; the open upper deck — waist-high
 * walls with a rounded front, a silver grab rail, a little wind deflector and rows of blue seats (car.js seats its
 * riders on them).
 */
function tourbus(pb, color, { LAMP }) {
  const L = 11.2, W = 2.55, hw = W / 2, wz = 3.4, R = 0.52, AR = 0.64, yB = 0.34, fz = L / 2, BV = 0.08, DECK = 2.8;
  const CREAM = '#f3e6c4', SEAT = '#2f5fb8', FLOOR = '#7d8290', SKIRT = darker(color, 0.7), BAND = 0.98;
  const arches = [{ z: -wz, y: R, r: AR }, { z: wz, y: R, r: AR }];
  // (a point at 2.6, front and back: the cream band's foot. The colour goes by whole triangles, so it needs an edge there)
  const outline = [[fz, yB, 0.06], [fz, BAND, 0], [fz, 1.04, 0], [fz - 0.05, 2.5, 0.04], [fz - 0.067, 2.6, 0], [fz - 0.1, DECK, 0.1], [-fz + 0.08, DECK, 0.1], [-fz + 0.027, 2.6, 0], [-fz, 2.5, 0], [-fz, BAND, 0], [-fz, yB + 0.06, 0.08], ...archPts(-wz, R, AR, yB, 14), ...archPts(wz, R, AR, yB, 14)];
  const O = new Outline(outline), front = (y) => O.zAt(y, true), back = (y) => O.zAt(y, false);
  body(pb, outline, -hw, hw, (cx, cy, cz, nx, ny) => (ny > 0.9 && cy > DECK - 0.02 ? FLOOR : Math.abs(nx) < 0.97 && cy < BAND ? SKIRT : Math.abs(nx) < 0.97 && cy > 2.6 ? CREAM : color), { bevel: BV, segs: 2, curve: 4, arches });
  for (const p of band(-fz + BV, fz - BV, yB + BV, BAND, arches, BV)) flank(pb, p, hw, -0.004, 0.004, SKIRT);
  for (const p of band(-fz + BV, fz - BV, 1.1, 1.18, arches, BV)) flank(pb, p, hw, -0.004, 0.006, CREAM);
  flank(pb, rect(-fz + BV, 2.6, fz - BV, DECK - BV), hw, -0.004, 0.006, CREAM);
  // the lower deck's windows, its door
  flank(pb, rect(-fz + 0.3, 1.32, fz - 0.25, 2.5, 0.08), hw, -0.004, 0.008, HV.gloss);
  for (let z = -5.2; z < 5.2; z += 1.3) flank(pb, rect(z, 1.38, Math.min(z + 1.2, 5.25), 2.44, 0.05), hw, -0.004, 0.013, HV.glass, { bevel: 0.005 });
  flank(pb, rect(4.05, yB + 0.08, 5.05, 2.52, 0.04), hw, -0.004, 0.018, HV.gloss, { side: -1 });
  for (const [a, b] of [[4.1, 4.535], [4.565, 5.0]]) flank(pb, rect(a, yB + 0.16, b, 2.44, 0.03), hw, -0.004, 0.024, HV.glass, { side: -1, bevel: 0.005 });
  // the nose: windscreen, destination sign, lamps, bumper, plate, mirrors
  face(pb, rect(-hw + 0.1, 1.08, hw - 0.1, 2.56, 0.06), front, 0.02, HV.gloss);
  face(pb, rect(-hw + 0.17, 1.14, hw - 0.17, 2.2, 0.06), front, 0.028, HV.glass, { bevel: 0.006 });
  face(pb, rect(-0.8, 2.28, 0.8, 2.48, 0.02), front, 0.026, '#1a1408');
  face(pb, rect(-0.72, 2.32, 0.72, 2.44, 0.01), front, 0.03, HV.sign, { lamp: LAMP.sign });
  headLamp(pb, LAMP, front, 0.72, 0.6, 1.14, 0.86, { lenses: 2 });
  face(pb, rect(-hw + 0.06, yB + 0.02, hw - 0.06, 0.56, 0.05), front, 0.07, HV.gloss);
  plateOn(pb, front, 0.45, 1, 0.34, 0.15);
  for (const sx of [-1, 1]) {
    rbox(pb, sx * (hw + 0.1), 2.3, fz - 0.35, 0.3, 0.05, 0.05, 0.02, HV.black);
    rbox(pb, sx * (hw + 0.24), 2.06, fz - 0.33, 0.08, 0.44, 0.22, 0.035, HV.gloss);
  }
  // the tail: engine grille, lamps, bumper, plate
  face(pb, rect(-0.86, 1.0, 0.86, 2.3, 0.05), back, 0.02, HV.gloss, { end: -1 });
  for (let y = 1.1; y < 2.24; y += 0.14) pb.box(0, y, -fz - 0.03, 1.56, 0.035, 0.03, HV.steel);
  const brakes = tailLamp(pb, LAMP, back, 0.94, 0.62, 1.19, 1.86);
  face(pb, rect(0.98, 1.96, 1.15, 2.2, 0.02), back, 0.046, HV.amber, { end: -1, mirror: true });
  face(pb, rect(-hw + 0.06, yB + 0.02, hw - 0.06, 0.56, 0.05), back, 0.07, HV.gloss, { end: -1 });
  plateOn(pb, back, 0.74, -1, 0.34, 0.15);
  // the open upper deck: walls (the front one rounded over), the grab rail, the deflector, stairwell, seats
  for (const sx of [-1, 1]) body(pb, [[-fz + 0.2, DECK - 0.02, 0], [fz - 0.3, DECK - 0.02, 0], [fz - 0.3, 3.6, 0.04], [-fz + 0.2, 3.6, 0.04]], sx < 0 ? -hw : hw - 0.12, sx < 0 ? -hw + 0.12 : hw, color, { bevel: 0.03, segs: 1, curve: 2 });
  body(pb, [[fz - 0.42, DECK - 0.02, 0], [fz - 0.08, DECK - 0.02, 0], [fz - 0.14, 3.42, 0.22], [fz - 0.42, 3.62, 0.04]], -hw, hw, color, { bevel: 0.04, segs: 2, curve: 4 });
  body(pb, [[-fz + 0.02, DECK - 0.02, 0], [-fz + 0.22, DECK - 0.02, 0], [-fz + 0.22, 3.62, 0.04], [-fz + 0.06, 3.5, 0.12]], -hw, hw, color, { bevel: 0.04, segs: 2, curve: 3 });
  for (const sx of [-1, 1]) {
    rbox(pb, sx * (hw - 0.06), 3.86, -0.1, 0.06, 0.06, L - 0.5, 0.025, HV.silver);
    for (let z = -fz + 0.6; z <= fz - 0.5; z += 1.6) pb.box(sx * (hw - 0.06), 3.73, z, 0.05, 0.26, 0.05, HV.silver);
  }
  face(pb, rect(-1.0, 3.64, 1.0, 3.96, 0.04), fz - 0.3, 0.03, '#3a4656');
  rbox(pb, -hw + 0.5, DECK + 0.03, -fz + 1.0, 0.75, 0.04, 1.5, 0.01, '#2a2b32');
  const seats = [];
  for (let z = fz - 1.3; z >= -fz + 2.1; z -= 0.92) {
    for (const x of [-0.92, -0.48, 0.48, 0.92]) {
      pb.box(x, DECK + 0.3, z, 0.42, 0.1, 0.42, SEAT);
      pb.box(x, DECK + 0.58, z - 0.2, 0.42, 0.5, 0.07, SEAT);
      pb.box(x, DECK + 0.14, z, 0.1, 0.26, 0.1, '#3d4250');
      seats.push({ x, y: DECK + 0.35, z: z + 0.02 });
    }
  }
  return { length: L, width: W, wheelZ: wz, wheelX: 1.04, wheelR: R, tyreW: 0.42, brakes, seats, wheel: { rimFrac: 0.56, holes: 10 } };
}

/**
 * The enclosed tour coach (tour-coach.js: the Orleans St bridge easter egg and the Week 2 Day 1 story coach): deep green,
 * a cream roof rounded over at both ends, the gold coach stripe under a cream beltline, a tall dark window band, a big
 * raked windscreen, luggage bays along the skirt, the door ahead of the front axle on `doorSide`. No lettering.
 * `wheels`: fit its own wheels (the easter egg's; car.js fits a driven coach's).
 */
export function coach(pb, LAMP, { doorSide = 1, wheels = false } = {}) {
  const L = 12, W = 2.55, hw = W / 2, wf = 3.7, wr = -3.3, R = 0.55, AR = 0.66, yB = 0.42, fz = L / 2, BV = 0.09;
  const BODY = '#2f5a4c', SKIRT = '#1f3d34', CREAM = '#f0ebdb', GOLD = '#c9a35a', BAY = '#4f7468', ds = doorSide < 0 ? -1 : 1;
  const arches = [{ z: wr, y: R, r: AR }, { z: wf, y: R, r: AR }];
  const outline = [[fz, yB, 0.08], [fz + 0.02, 1.3, 0], [fz, 1.62, 0.06], [fz - 0.18, 3.16, 0.1], [fz - 0.42, 3.5, 0.42], [-fz + 0.25, 3.5, 0.35], [-fz, 3.06, 0.06], [-fz, 1.3, 0], [-fz, yB + 0.06, 0.08], ...archPts(wr, R, AR, yB, 14), ...archPts(wf, R, AR, yB, 14)];
  const O = new Outline(outline), front = (y) => O.zAt(y, true), back = (y) => O.zAt(y, false);
  body(pb, outline, -hw, hw, (cx, cy, cz, nx) => (Math.abs(nx) < 0.97 ? (cy > 3.12 ? CREAM : cy < 1.3 ? SKIRT : BODY) : BODY), { bevel: BV, segs: 2, curve: 5, arches });
  for (const p of band(-fz + BV, fz - BV, yB + BV, 1.3, arches, BV)) flank(pb, p, hw, -0.004, 0.004, SKIRT);
  for (const [z0, z1] of [[-2.5, -0.8], [-0.7, 1.0], [1.1, 2.9]]) flank(pb, rect(z0, 0.62, z1, 1.2, 0.03), hw, -0.004, 0.01, BAY);
  flank(pb, rect(-fz + BV, 1.49, fz - BV, 1.55), hw, -0.004, 0.008, GOLD);
  flank(pb, rect(-fz + BV, 1.58, fz - BV, 1.68), hw, -0.004, 0.008, CREAM);
  flank(pb, rect(-fz + 0.2, 3.14, fz - 0.4, 3.5 - BV), hw, -0.004, 0.004, CREAM);
  flank(pb, rect(-fz + 0.3, 1.86, fz - 0.45, 3.1, 0.1), hw, -0.004, 0.008, HV.gloss);
  for (let z = -5.6; z < 5.4; z += 1.45) flank(pb, rect(z, 1.94, Math.min(z + 1.35, 5.45), 3.02, 0.06), hw, -0.004, 0.013, HV.glass, { bevel: 0.005 });
  flank(pb, rect(4.5, yB + 0.1, 5.45, 3.08, 0.05), hw, -0.004, 0.018, HV.gloss, { side: ds });
  for (const [a, b] of [[4.55, 4.96], [4.99, 5.4]]) flank(pb, rect(a, yB + 0.18, b, 3.0, 0.03), hw, -0.004, 0.024, HV.glass, { side: ds, bevel: 0.005 });
  // the nose: the big raked windscreen, a sun visor band, grille, lamps, bumper, plate, mirrors on arms
  face(pb, rect(-hw + 0.1, 1.66, hw - 0.1, 3.34, 0.1), front, 0.02, HV.gloss);
  face(pb, rect(-hw + 0.17, 1.72, hw - 0.17, 3.08, 0.08), front, 0.028, HV.glass, { bevel: 0.006 });
  for (const sx of [-1, 1]) face(pb, [[sx * 0.98, 1.8, 0], [sx * 0.94, 1.78, 0], [sx * 0.22, 2.56, 0], [sx * 0.26, 2.58, 0]], front, 0.036, HV.black);
  face(pb, rect(-0.56, 0.74, 0.56, 1.2, 0.04), front, 0.02, HV.gloss);
  for (const y of [0.84, 0.96, 1.08]) face(pb, rect(-0.5, y - 0.015, 0.5, y + 0.015, 0.005), front, 0.03, HV.silver);
  headLamp(pb, LAMP, front, 0.62, 0.82, 1.16, 1.08, { lenses: 3 });
  face(pb, rect(-hw + 0.06, yB + 0.02, hw - 0.06, 0.66, 0.05), front, 0.07, HV.gloss);
  plateOn(pb, front, 0.54, 1, 0.34, 0.15);
  for (const sx of [-1, 1]) {
    rbox(pb, sx * (hw + 0.12), 3.02, fz - 0.42, 0.28, 0.05, 0.05, 0.02, HV.black);
    bar(pb, [sx * (hw + 0.25), 3.02, fz - 0.42], [sx * (hw + 0.28), 2.86, fz + 0.06], 0.05, 0.05, HV.black);
    rbox(pb, sx * (hw + 0.28), 2.6, fz + 0.1, 0.08, 0.5, 0.22, 0.035, HV.gloss);
  }
  // the tail: rear window, engine grille, tall lamps, bumper, plate; the roof's air unit
  face(pb, rect(-1.0, 2.12, 1.0, 3.02, 0.08), back, 0.02, HV.gloss, { end: -1 });
  face(pb, rect(-0.9, 2.2, 0.9, 2.92, 0.06), back, 0.028, HV.glass, { end: -1, bevel: 0.006 });
  face(pb, rect(-0.86, 1.0, 0.86, 1.86, 0.05), back, 0.02, HV.gloss, { end: -1 });
  for (let y = 1.1; y < 1.82; y += 0.13) pb.box(0, y, -fz - 0.03, 1.56, 0.035, 0.03, HV.steel);
  const brakes = tailLamp(pb, LAMP, back, 0.94, 0.72, 1.19, 1.94);
  face(pb, rect(-hw + 0.06, yB + 0.02, hw - 0.06, 0.66, 0.05), back, 0.07, HV.gloss, { end: -1 });
  plateOn(pb, back, 0.86, -1, 0.34, 0.15);
  rbox(pb, 0, 3.6, -2.1, 1.4, 0.22, 2.4, 0.09, '#b9bcc2');
  if (wheels) for (const z of [wf, wr]) for (const sx of [-1, 1]) wheel(pb, sx * 1.06, R, z, R, 0.42, sx, { rimFrac: 0.56, holes: 10 });
  return { length: L, width: W, wheelZ: wf, wheelZRear: wr, wheelX: 1.06, wheelR: R, tyreW: 0.42, brakes, wheel: { rimFrac: 0.56, holes: 10 } };
}
const tourcoach = (pb, color, { LAMP }) => coach(pb, LAMP, { doorSide: -1 });

export const HEAVY = { bus, van, ambulance, fire, garbage, plow, tourbus, tourcoach };

/** One of the ambulance's rear doors, hinged at x = 0 and closing towards x = -sx·w (car.js hangs and swings it). */
export function ambulanceDoor(pb, sx, w) {
  const x = (-sx * w) / 2;
  rbox(pb, x, 1.78, -0.04, w - 0.01, 2.36, 0.08, 0.03, '#f4f4f0');
  pb.box(x, 1.45, -0.085, w - 0.02, 0.34, 0.012, '#d42a30');
  pb.box(x, 1.69, -0.085, w - 0.02, 0.04, 0.012, '#d42a30');
  rbox(pb, x, 2.36, -0.085, w * 0.7, 0.6, 0.016, 0.04, HV.gloss);
  rbox(pb, x, 2.36, -0.092, w * 0.62, 0.52, 0.012, 0.035, HV.glass);
  pb.box(-sx * (w - 0.1), 1.2, -0.09, 0.04, 0.22, 0.03, HV.black);
}
