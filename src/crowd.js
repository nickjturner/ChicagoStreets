// crowd.js — the city's crowds (the Christkindlmarket, the Taste of Chicago, the concerts, the parade's kerbs): people.js's
// crowd cuts, one instanced mesh per cut, every person their own colours and their own movement (crowdMaterial swings
// their limbs: a real stride, an idle sway, a wave or a cheer), and behaving as people do in such a place —
//   • 'wander': walking between the stalls (stopping in front of one to browse) and points about the place, on their
//     own pace, stepping round each other, turning as they go; standing a while, then off again;
//   • 'stand': at ease where they are, facing their way (a stage), each on their own beat — some wave or cheer now and
//     then, the dancers bounce;
//   • 'sit': seated (on a bench, a chair, the ground), at ease.
// Only a wandering crowd costs anything per frame (its people's places and strides); the rest move on the crowd clock.
//
// Drawn (cullCrowds, from main.js once a frame): only the people on screen, over a pixel and not behind the buildings
// (occlusion.js), the whole place skipped at once when it's off screen or behind them — and each one further off than
// people.js CROWD_FEAT spans in a pixel as their cut's far build (a second instanced mesh per cut), the way the
// sidewalk crowd draws its walkers. (A crowd built with `cull: false` keeps every person in a fixed slot of one mesh
// a cut, for a caller that moves them itself: millennium.js's skaters.)
import * as THREE from 'three';
import { crowdCut, CROWD_FEAT, CLOSE_FEAT } from './people.js';
import { crowdMaterial } from './materials.js';

const SUMMER_TOPS = ['#c8323c', '#2f6fd6', '#2f7a4a', '#e0b33a', '#d86a2c', '#f4f2ec', '#1f4f7a', '#3fae6b', '#24242c', '#8a8f9c', '#4fb3bf', '#efe3c8', '#e85a8a', '#3a3b44'];
const WINTER_TOPS = ['#24242c', '#2f3d5c', '#7a1f2b', '#3a5a40', '#5a5f6e', '#8a6a48', '#c8323c', '#2f6fd6', '#e0b33a', '#3a3b44', '#6b4a32', '#d86a2c', '#1f4f7a'];
const BOTTOMS = ['#3d5a8c', '#2e4470', '#56709e', '#2a2d38', '#2c2f3c', '#3a3b44', '#6b5a44', '#4a4f57', '#24242c', '#8a7a62', '#3d5a8c'];
const SHORTS = ['#3d5a8c', '#8a7a62', '#2c2f3c', '#6b8a5a', '#efe3c8', '#24242c'];
const HATS = ['#c8323c', '#2f6fd6', '#24242c', '#e0b33a', '#2f9a4a', '#f2f0ea', '#7a1f2b', '#d86a2c'];
const SKIN = ['#f7dcc8', '#f0c6a2', '#e7b48f', '#dda77c', '#d29b72', '#c98d63', '#bd7f57', '#ad7149', '#9c6440', '#8a5a3c', '#7a4c31', '#6a4029', '#573322', '#42251a'];
const HAIR = ['#141110', '#1f1815', '#2a1d16', '#3b2a1e', '#4a3426', '#5a4030', '#6b4a32', '#8a6a48', '#b08a58', '#c9a35a', '#a34e2a', '#8f887f', '#b9b4ad', '#e4e1dc'];
const SKIRTS = ['#24242c', '#3d5a8c', '#c8323c', '#2f6fd6', '#efe3c8', '#3a5a40', '#e0b33a', '#7a1f2b', '#8a8f9c'];
// the cuts (people.js crowdCut): men's, women's (':f': her build and hair, a skirt with the summer tee) and baseball caps
const CUTS = { summer: ['tee', 'tee:cap', 'tee:f', 'tank', 'tee:f', 'hoodie:f', 'jacket:cap'], winter: ['jacket', 'jacket:cap', 'jacket:f', 'hoodie', 'hoodie:f', 'coat', 'coat:f', 'puffer'] };
const SEATED = { summer: ['tee', 'tee:f', 'jacket:cap', 'hoodie:f'], winter: ['jacket', 'jacket:f', 'coat:f', 'puffer'] };
/** The crowds' wardrobe, for other crowds built on the same figures (sidewalk-crowd.js). */
export const WARDROBE = { SUMMER_TOPS, WINTER_TOPS, BOTTOMS, SHORTS, HATS, SKIN, HAIR, SKIRTS, CUTS };

// --- the walk (crowdMaterial draws it): the stride's phase goes on by exactly the ground covered, over a stride that
// lengthens with the pace as people's do (the walk ratio: about 0.0065 m a step per step a minute — 1.48 m a stride, 1.9
// steps a second at 1.4 m/s), each person's own a little longer or shorter, so the planted feet never slide ---
/** m: the longest stride the figures take (a sprint, a leap: their cadence quickens instead). */
export const STRIDE_MAX = 1.7;
/** The stride's phase with the legs apart (one heel just down ahead, the other foot back on its toe): a leap's. */
export const GAIT_APART = 0.314;
const TAU = Math.PI * 2;
/** A full stride (two steps, m) at v m/s. */
export const strideAt = (v) => Math.min(STRIDE_MAX, 2 * Math.sqrt(0.39 * Math.max(0, v)));
/** A person's own stride length (× strideAt), from their offset (no draw on anyone's random stream); a skirt's shorter. */
export const strideScale = (off, skirt = false) => (0.93 + 0.14 * ((Math.sin(off * 91.7) * 43758.5453) % 1 + 1) % 1) * (skirt ? 0.9 : 1);
/**
 * Person p has covered ds m in dt s: their ground speed (eased: p.gv), the stride for it (p.sl, by their own p.gk), and
 * the phase on by that ground over that stride. (From a standstill the speed's taken as it is, not eased up from an old one.)
 */
export function gaitStep(p, ds, dt) {
  const v = dt > 0 ? ds / dt : 0;
  p.gv = p.amp > 0.05 && p.gv != null ? p.gv + (v - p.gv) * Math.min(1, dt * 6) : v;
  p.sl = Math.max(0.3, strideAt(p.gv) * (p.gk ?? 1));
  p.phase = (p.phase + (TAU * ds) / p.sl) % TAU;
}
/** iAnim.y: the stride the shader draws, in 1.44 m units — the stride eased in and out with p.amp (0 standing). */
export const gaitAttr = (p) => (p.amp * (p.sl ?? 1.44)) / 1.44;

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0), _c = new THREE.Color();
const _fr = new THREE.Frustum(), _vp = new THREE.Matrix4(), _box = { x0: 0, x1: 0, z0: 0, z1: 0, y1: 0 };
const LIVE = new Set(); // the crowds drawn person by person (cullCrowds)
/** The most of one crowd drawn in their close cut at once (the nearest; any more in the everyday one). */
const closeMax = () => (typeof document !== 'undefined' && document.documentElement?.classList.contains('touch-device') ? 10 : 24);
/** A culled mesh drawing its first n instances: only those uploaded. */
const drawn = (m, n) => {
  m.count = n;
  m.visible = n > 0;
  if (!n) return;
  m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, n * 16); m.instanceMatrix.needsUpdate = true;
  for (const a of m.userData.attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
};
/** Once a frame, after the camera has moved (main.js): every crowd's people on screen into its meshes, near or far. */
export function cullCrowds(camera, view = null) {
  if (!LIVE.size) return;
  _fr.setFromProjectionMatrix(_vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (const c of LIVE) c.cull(camera, view, _fr);
}
const inRing = (x, z, ring) => {
  let s = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) s = !s;
  }
  return s;
};
const turnToward = (a, b, max) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + Math.max(-max, Math.min(max, d)); };

export class Crowd {
  /**
   * `spots` [{ x, y, z, rot }] — where each starts (rot: the way they face). Options: mode ('wander', 'stand', 'sit'),
   * season ('summer' / 'winter': their clothes), pose for 'sit' ('bench', 'chair', 'ground'), shares of temperament
   * (wave, cheer, dance), and for 'wander': `area` (a ring they stay in), `blocked(x, z)`, `attractions` [{ x, z, rot,
   * spread }] (a stall's front: rot is the way they face it), `yAt(x, z)` (the ground under them). `cast`: those on
   * screen cast shadows while the place is within the near shadow reach (draw-distance.js).
   */
  constructor(spots, rng, { mode = 'stand', season = 'summer', pose = 'bench', geo = null, kind = null, wave = 0, cheer = 0, dance = 0, area = null, blocked = () => false, attractions = [], yAt = null, name = 'crowd', cull = true, cast = false } = {}) {
    this.mode = mode; this.rng = rng; this.area = area; this.blocked = blocked; this.attractions = attractions; this.yAt = yAt;
    this.cast = cast; this.culled = cull; this.shown = true; this.drawn = true;
    const cuts = mode === 'sit' ? SEATED[season] : CUTS[season];
    const tops = season === 'winter' ? WINTER_TOPS : SUMMER_TOPS, pick = (a) => a[Math.floor(rng() * a.length) % a.length];
    this.people = spots.map((s) => {
      const cut = Math.floor(rng() * cuts.length) % cuts.length, [cn, look] = cuts[cut].split(':'), r = rng();
      return {
        x: s.x, y: s.y, z: s.z, yaw: s.rot, face: s.rot, cut,
        top: pick(tops), bot: cn === 'tank' ? pick(SHORTS) : look === 'f' && cn === 'tee' && mode !== 'sit' ? pick(SKIRTS) : pick(BOTTOMS), skin: pick(SKIN), hair: cn === 'puffer' || look === 'cap' ? pick(HATS) : pick(HAIR),
        off: rng() * 6.283, kind: kind ?? (r < dance ? 3 : r < dance + cheer ? 2 : r < dance + cheer + wave ? 1 : 0),
        phase: rng() * 6.283, amp: 0, state: 'idle', t: rng() * 6, speed: 1.0 + rng() * 0.4, tx: s.x, tz: s.z, stuck: 0,
        skirt: look === 'f' && cn === 'tee' && mode !== 'sit', gv: 0, sl: 1.44,
      };
    });
    for (const p of this.people) p.gk = strideScale(p.off, p.skirt);
    this.seated = mode === 'sit'; // (iAnim.w + 8: no weight shifted from leg to leg)
    const geoPose = geo ?? (mode === 'sit' ? pose : 'stand'), mat = crowdMaterial(); // (geo 'skate': on blades, temperament 4)
    for (const p of this.people) { p.col = new Float32Array(12); [p.top, p.bot, p.skin, p.hair].forEach((c, k) => { _c.set(c); p.col.set([_c.r, _c.g, _c.b], k * 3); }); p.mx = new Float32Array(16); }
    // per cut: its mesh (culled: and its far build's), sized for all its people
    const make = (list, far) => {
      const geo = crowdCut(cuts[list[0].cut], geoPose, far).clone(), n = far === 'close' ? Math.min(list.length, closeMax()) : list.length;
      const attr = (k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * k), k); if (cull) a.setUsage(THREE.DynamicDrawUsage); return a; };
      const A = { iTop: attr(3), iBot: attr(3), iSkin: attr(3), iHair: attr(3), iAnim: attr(4) };
      for (const [k, a] of Object.entries(A)) geo.setAttribute(k, a);
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.name = far === 'close' ? `${name}-close` : far ? `${name}-far` : name;
      m.castShadow = false;
      m.receiveShadow = true;
      m.userData.A = A;
      m.userData.attrs = [A.iTop, A.iBot, A.iSkin, A.iHair, A.iAnim];
      if (cull) { m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0; } // (each person culled on their own)
      return m;
    };
    this.meshes = []; this.full = []; this.far = []; this.close = [];
    cuts.forEach((cn, ci) => {
      const list = this.people.filter((p) => p.cut === ci);
      if (!list.length) return;
      const m = make(list, false);
      this.meshes.push(m); this.full[ci] = m;
      if (cull) { this.meshes.push((this.far[ci] = make(list, true)), (this.close[ci] = make(list, 'close'))); for (const p of list) this.place(p); return; }
      list.forEach((p, i) => { p.mesh = m; p.i = i; this.write(m, i, p); });
      m.instanceMatrix.needsUpdate = true;
    });
    // (one bounding sphere round the whole place, as its people move about in it; and its box, for the skyline test)
    const xs = (area ?? spots.map((s) => [s.x, s.z])).map((p) => p[0]), zs = (area ?? spots.map((s) => [s.x, s.z])).map((p) => p[1]);
    this.sphere = null;
    if (xs.length) {
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2, cy = spots[0]?.y ?? 0;
      const r = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2 + 3;
      this.sphere = new THREE.Sphere(new THREE.Vector3(cx, cy + 1, cz), r);
      for (const m of this.meshes) m.boundingSphere = this.sphere.clone();
      this.box = { x0: Math.min(...xs) - 1, x1: Math.max(...xs) + 1, z0: Math.min(...zs) - 1, z1: Math.max(...zs) + 1, y1: Math.max(...spots.map((s) => s.y)) + 2.2 };
    }
    if (mode === 'wander') for (const p of this.people) { p.state = 'idle'; p.t = rng() * 5; }
    if (cull) LIVE.add(this);
  }
  /** A person's place and heading (culled: kept for cull to copy; else into their own slot). */
  place(p) {
    _m.compose(_p.set(p.x, p.y, p.z), _q.setFromAxisAngle(_up, p.yaw), _s);
    if (this.culled) _m.toArray(p.mx);
    else p.mesh.setMatrixAt(p.i, _m);
  }
  /** Person p into slot i of mesh m: their place, their colours, their stride. */
  write(m, i, p) {
    const A = m.userData.A;
    if (this.culled) m.instanceMatrix.array.set(p.mx, i * 16);
    else this.place(p);
    const c = p.col, at = m.userData.attrs; // (iTop, iBot, iSkin, iHair: their rgb in col, in that order)
    for (let k = 0; k < 4; k++) { const a = at[k].array; a[i * 3] = c[k * 3]; a[i * 3 + 1] = c[k * 3 + 1]; a[i * 3 + 2] = c[k * 3 + 2]; }
    A.iAnim.setXYZW(i, p.phase, gaitAttr(p), p.off, this.seated ? p.kind + 8 : p.kind);
  }
  show(on) {
    this.shown = on;
    if (!this.culled) for (const m of this.meshes) m.visible = on;
    else if (!on && this.drawn) this.hide();
  }
  get visible() { return this.shown; }
  hide() { for (const m of this.meshes) { m.count = 0; m.visible = false; } this.drawn = false; }
  /**
   * The people on screen, over a pixel and not behind the buildings, into their cut's meshes — the full build, or the
   * far one for those further off than CROWD_FEAT spans in a pixel (cullCrowds: `fr` this frame's view).
   */
  cull(camera, view, fr) {
    let on = this.shown && !!this.sphere;
    for (let o = this.meshes[0]?.parent; on && o; o = o.parent) on = o.visible; // (its event, its season: off)
    const cam = camera.position, occ = view?.occlusion?.ready ? view.occlusion : null, minAngle = view?.minAngle ?? 0;
    if (on && !fr.intersectsSphere(this.sphere)) on = false;
    if (on && occ && this.box && occ.hidden(this.box)) on = false; // (the whole place behind the buildings)
    if (!on) { if (this.drawn) this.hide(); return; }
    if (this.cast) { const near = this.sphere.center.distanceTo(cam) - this.sphere.radius < (view?.shadowNear ?? 140); for (const m of this.meshes) m.castShadow = near; }
    const lodR = minAngle > 0 ? CROWD_FEAT / minAngle : Infinity, P = fr.planes, nFull = this._nF ?? (this._nF = []), nFar = this._nR ?? (this._nR = []), nNear = this._nC ?? (this._nC = []);
    for (let ci = 0; ci < this.full.length; ci++) { nFull[ci] = 0; nFar[ci] = 0; nNear[ci] = 0; }
    const seen = this._seen ?? (this._seen = []), closeR = minAngle > 0 ? CLOSE_FEAT / minAngle : 0;
    seen.length = 0;
    let nClose = 0;
    for (const p of this.people) {
      const dx = p.x - cam.x, dy = p.y + 0.9 - cam.y, dz = p.z - cam.z, d = Math.hypot(dx, dy, dz);
      if (d > 0 && 1.75 / d < minAngle) continue;
      let inView = true;
      for (let k = 0; k < 6 && inView; k++) inView = P[k].normal.x * p.x + P[k].normal.y * (p.y + 0.9) + P[k].normal.z * p.z + P[k].constant >= -1.0;
      if (!inView) continue;
      if (occ && d > 25) {
        _box.x0 = p.x - 0.45; _box.x1 = p.x + 0.45; _box.z0 = p.z - 0.45; _box.z1 = p.z + 0.45; _box.y1 = p.y + 1.8;
        if (occ.hidden(_box)) continue;
      }
      p.d = d;
      if (d < closeR) nClose++;
      seen.push(p);
    }
    // the close cut for the nearest few (closeMax) inside closeR (painted faces over a pixel), the far cut past lodR
    let cut = closeR;
    const most = (this._closeMax ??= closeMax());
    if (nClose > most) { const ds = seen.filter((p) => p.d < closeR).map((p) => p.d).sort((a, b) => a - b); cut = ds[most - 1] + 1e-6; }
    for (const p of seen) {
      if (p.d < cut && nNear[p.cut] < this.close[p.cut].instanceMatrix.count) this.write(this.close[p.cut], nNear[p.cut]++, p);
      else if (p.d > lodR) this.write(this.far[p.cut], nFar[p.cut]++, p);
      else this.write(this.full[p.cut], nFull[p.cut]++, p);
    }
    for (let ci = 0; ci < this.full.length; ci++) if (this.full[ci]) { drawn(this.full[ci], nFull[ci]); drawn(this.far[ci], nFar[ci]); drawn(this.close[ci], nNear[ci]); }
    this.drawn = true;
  }
  /** Off to somewhere new: a stall's front (to browse it) or a free spot about the place. */
  pick(p) {
    const r = this.rng;
    if (this.attractions.length && r() < 0.55) {
      const a = this.attractions[Math.floor(r() * this.attractions.length) % this.attractions.length], sp = a.spread ?? 1.6;
      p.tx = a.x + (r() - 0.5) * sp * Math.cos(a.rot) * 2; p.tz = a.z - (r() - 0.5) * sp * Math.sin(a.rot) * 2; p.face = a.rot;
    } else {
      const ring = this.area;
      if (!ring) { p.state = 'idle'; p.t = 3 + r() * 6; return; }
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      for (let k = 0; k < 12; k++) {
        const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0);
        if (inRing(x, z, ring) && !this.blocked(x, z)) { p.tx = x; p.tz = z; p.face = r() * Math.PI * 2; break; }
      }
    }
    p.state = 'walk'; p.stuck = 0;
  }
  /** Per frame (while it's shown): a wandering crowd walks; the others need nothing (the crowd clock moves them). */
  update(dt, from = null) {
    if (this.mode !== 'wander' || !this.shown || dt <= 0) return;
    const c = this.sphere?.center; // (far off, they keep their places)
    if (from && c && Math.hypot(from.x - c.x, from.z - c.z) > 320) return;
    dt = Math.min(dt, 0.1);
    const P = this.people, grid = new Map(), key = (x, z) => `${Math.floor(x / 1.2)},${Math.floor(z / 1.2)}`;
    for (const p of P) { const k = key(p.x, p.z); let c = grid.get(k); if (!c) grid.set(k, (c = [])); c.push(p); }
    const touched = new Set();
    for (const p of P) {
      if (p.state === 'idle') {
        p.t -= dt;
        const amp = Math.max(0, p.amp - dt * 3), yaw = turnToward(p.yaw, p.face, dt * 2);
        if (amp !== p.amp || yaw !== p.yaw) { p.amp = amp; p.yaw = yaw; touched.add(p); }
        if (p.t <= 0) this.pick(p);
        continue;
      }
      let dx = p.tx - p.x, dz = p.tz - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.4) { p.state = 'idle'; p.t = 2 + this.rng() * 8; continue; }
      dx /= d; dz /= d;
      // stepping round the people about them
      let sx = 0, sz = 0;
      const gx = Math.floor(p.x / 1.2), gz = Math.floor(p.z / 1.2);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of grid.get(`${gx + i},${gz + j}`) ?? []) {
        if (q === p) continue;
        const ex = p.x - q.x, ez = p.z - q.z, e = Math.hypot(ex, ez);
        if (e < 0.75 && e > 1e-4) { const f = (0.75 - e) / e; sx += ex * f; sz += ez * f; }
      }
      let vx = dx * p.speed + sx * 2.2, vz = dz * p.speed + sz * 2.2;
      const v = Math.hypot(vx, vz);
      if (v > p.speed) { vx *= p.speed / v; vz *= p.speed / v; }
      const nx = p.x + vx * dt, nz = p.z + vz * dt;
      if (this.blocked(nx, nz) || (this.area && !inRing(nx, nz, this.area))) { if ((p.stuck += dt) > 0.6) this.pick(p); continue; }
      const step = Math.hypot(nx - p.x, nz - p.z);
      p.stuck = step < p.speed * dt * 0.25 ? p.stuck + dt : 0;
      if (p.stuck > 3) { p.state = 'idle'; p.t = 1 + this.rng() * 3; } // (hemmed in: wait a moment, then choose again)
      p.x = nx; p.z = nz;
      if (this.yAt) p.y = this.yAt(nx, nz);
      gaitStep(p, step, dt);
      p.amp = Math.min(1, p.amp + dt * 3);
      if (v > 0.05) p.yaw = turnToward(p.yaw, Math.atan2(vx, vz), dt * 5);
      touched.add(p);
    }
    if (this.culled) { for (const p of touched) this.place(p); return; } // (cull draws them where they now are)
    const dirty = new Set();
    for (const p of touched) {
      this.place(p);
      p.mesh.geometry.getAttribute('iAnim').setXYZW(p.i, p.phase, gaitAttr(p), p.off, this.seated ? p.kind + 8 : p.kind);
      dirty.add(p.mesh);
    }
    for (const m of dirty) { m.instanceMatrix.needsUpdate = true; m.geometry.getAttribute('iAnim').needsUpdate = true; }
  }
}

/**
 * Where a crowd may walk, sampled once on a grid of `cell` m over `area`'s bounds (as the place stands when it's built —
 * before its own fences and colliders go up round it): `open(x, z)` → true for ground they can stand on. Returns the
 * `blocked(x, z)` test a wandering crowd steers by.
 */
export function walkGrid(area, open, cell = 0.5) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of area) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const nx = Math.max(1, Math.ceil((x1 - x0) / cell)), nz = Math.max(1, Math.ceil((z1 - z0) / cell)), ok = new Uint8Array(nx * nz);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell;
    ok[i * nz + j] = inRing(x, z, area) && open(x, z) ? 1 : 0;
  }
  return (x, z) => {
    const i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell);
    return i < 0 || j < 0 || i >= nx || j >= nz || !ok[i * nz + j];
  };
}
