// draw-distance.js — the static city is drawn in map squares per shader (builder.js), and low chase views and
// the open-road skyline tilt can see across the whole map, so each frame the far work that can't be seen is
// dropped:
//   • small things under a pixel: a mesh of small things (each under 2 m) whose biggest piece would be less than
//     a pixel from here isn't drawn — the far kerbside furniture, signs and lamp heads down a long avenue;
//   • what the fog hides: past the fog's far end (by view depth, which is how the fog is worked out) everything is
//     drawn flat fog colour. A piece there whose top is below the eye is seen against the ground behind it, also
//     fog colour — so it isn't drawn, as long as the sight line over it comes down on the model (or the table the
//     model stands on) rather than on the empty space past it. Nor is a low piece there whose top is within a pixel of
//     eye level (across the lake from Navy Pier that was all of downtown's street level, a million triangles); low
//     pieces count as lost from LOST of the way into the fog. A map square wholly past the fog draws its tall
//     pieces as one fog-coloured silhouette: the same outline against the sky, in one draw call;
//   • what the buildings hide (occlusion.js, when `occlusion` is set): a piece whose top stays under the skyline of
//     the blocks in front of it, swept from the camera — the Loop behind the streetwall, a plaza three blocks over.
// Fogged and hidden pieces stay in the shadow pass (layer 1, which the sun's shadow camera also renders: main.js) while
// their map square is inside the sun's shadow frustum, so a nearby tower's long shadow at dusk still falls across the
// street. Shadow casters are tiered by distance from the camera: everything casts within `shadowNear` (140 m); past
// that only the tall building chunks cast (no props, trees, lamps or impostors). Tall building chunks cast at every
// distance: the sun's shadow camera frustum culls them itself, and a tall tower up to ~1.1 km up-sun of the shadow
// box can still throw a long shadow into it at a low sun angle — cutting them off nearer would make that shadow pop
// in as the car drives. Past `shadowNear` a square's tall pieces cast as its fog silhouette does: the same building masses
// in one call and a fraction of the triangles (its cornices and mullions are finer than the shadow is drawn from there), so a
// far square needn't be sent to the graphics card in full just to throw its shadow. Vehicles, bridges and L-pillars aren't handled here
// and always keep their shadows.
// Instanced / batched sets elsewhere (the parked cars, road works, café furniture) opt in with
// `userData.far` = { feat, low, detailMax, detailMin, pad }: the same pixel and fog rules, plus a detail swap
// (detailMax: drawn only while that size (m) is a pixel or more; detailMin: its stand-in past that).
// Everything else under the watched root (watch: the scene) — the trains, boats, bridge leaves, crane sites, the
// easter eggs, the events' vehicles … — goes to the shadow pass only, mesh by mesh, while the buildings hide it.
// (props.js PropSet and the traffic keep their own layers, with their own per-instance / per-car tests.)
import * as THREE from 'three';
import { fogSilhouetteMaterial } from './materials.js';
import { cellCorner, CHUNK } from './mesh-work.js';

const PX = 1; // pixels: smaller than this, a small-things mesh isn't drawn
const MARGIN = 1.5; // m: a piece's top must be this far under the eye to count as seen against the ground
// m: every caster casts within this reach (main.js sets it). Past it only tall building chunks cast, at any distance.
const SHADOW_NEAR = 140;
// shader class keys whose tall pieces are building shells / landmark walls (not props, foliage, signs or lamps)
const BUILDING_CLASS = /^(facade|toon)\|/;
// layer masks: drawn / shadow pass only (layer 1, which only the sun's shadow camera has) / not at all
const SHOWN = 1, SHADOW_ONLY = 2, HIDDEN = 0;
const LOST = 0.7; // share of the way from the fog's near end to its far end: past it a low piece (a few pixels high there) is all but fog
const WATCH_PAD = 1; // m round a watched mesh's box (a shader may sway it a little)
const REGATHER = 15; // frames between looks at what's under the watched root (trains, boats, events come and go)
const _frustum = new THREE.Frustum(), _vp = new THREE.Matrix4(), _wb = new THREE.Box3(), _wbox = { x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0 };

export class DrawDistance {
  /**
   * @param {THREE.Object3D} root  every static-city mesh under it (those built with a `userData.feat`), the fog
   *   silhouettes (`userData.silhouette`) and any set opting in with `userData.far`
   * @param {{minX:number, maxX:number, minZ:number, maxZ:number, pad:number, floorY:number, tablePad:number, tableY:number}} model
   *   the model's footprint (the map bounds) and what lies under the sight line past it: the plinth's top at floorY
   *   out to `pad` past the bounds, then the table at tableY out to `tablePad`
   */
  constructor(root, model = null) {
    this.model = model;
    this.items = [];
    this.squares = new Map(); // map square → its items and the box round them (null: the giant pieces): tested whole first
    this.thinned = null; // the group whose children are only what this frame could draw (thin)
    this.extras = [];
    this.sil = new Map(); // map square → { mesh, box, active }
    this.tracked = new Set(); // every mesh above (the watch leaves them be)
    this.watchRoot = null;
    this.watched = [];
    this.watchHidden = 0;
    this.fogFar = Infinity; // m: the fog's far end this frame (props.js PropSet goes by it too)
    this.lost = Infinity; // m: where the fog has as good as hidden a low piece (LOST; PropSet too)
    root.updateMatrixWorld(true);
    root.traverse((o) => this.add(o));
    this.hidden = 0; // (counts, for the dev console)
    this.fogged = 0;
    this.occluded = 0;
    this.occlusion = null; // occlusion.js: pieces the buildings hide from the camera aren't drawn (they still cast)
    this.shadowNear = SHADOW_NEAR; // m: everything with a casting class casts shadows inside this reach
    this.minAngle = 0; // radians a pixel spans (props.js and street-parking.js size their reach with it)
  }

  /** Take in one more mesh (a static-city mesh or fog silhouette streamed in after the start: mesh-stream.js, or a
   *  set with `userData.far`); its world matrix must be current. Anything else is left alone. */
  add(o) {
    if (o.userData.far) return this.track(o, o.userData.far);
    if (!o.isMesh || (o.userData.silhouette == null && o.userData.feat == null)) return;
    const b = bounds(o);
    if (!b) return;
    this.tracked.add(o);
    if (o.userData.silhouette != null) {
      o.castShadow = false; // (update: only for a far square, in its buildings' stead)
      o.receiveShadow = false;
      this.sil.set(o.userData.silhouette, { ...b, mesh: o, active: false });
    } else {
      // a tall building chunk (facade or plain wall class, above TALL): the only mid-range shadow casters
      const key = o.userData.key ?? '';
      const canyon = o.userData.part === 'high' && BUILDING_CLASS.test(key);
      const it = { ...b, mesh: o, feat: o.userData.feat, part: o.userData.part ?? 'low', cell: o.userData.cell, cast: o.castShadow, canyon };
      this.items.push(it);
      const cell = it.part === 'global' ? null : it.cell ?? null, q = this.squares.get(cell);
      if (!q) this.squares.set(cell, { cell, items: [it], x0: b.x0, y0: b.y0, z0: b.z0, x1: b.x1, y1: b.y1, z1: b.z1 });
      else {
        q.items.push(it);
        q.x0 = Math.min(q.x0, b.x0); q.y0 = Math.min(q.y0, b.y0); q.z0 = Math.min(q.z0, b.z0);
        q.x1 = Math.max(q.x1, b.x1); q.y1 = Math.max(q.y1, b.y1); q.z1 = Math.max(q.z1, b.z1);
      }
    }
  }

  /**
   * Keep only what this frame could draw among `group`'s children (the static city's thousands of meshes): the renderer
   * goes through every object in the scene several times a frame (matrices, the shadow pass, the main pass), and most
   * of these are off screen or behind the buildings. Children that aren't this class's own stay.
   */
  thin(group) {
    this.thinned = group;
  }

  /** Put an instanced / batched set under the pixel and fog rules (see the top of the file). */
  track(o, { feat = Infinity, low = true, detailMax = null, detailMin = null, pad = 0 } = {}) {
    const b = bounds(o, pad);
    if (!b) return;
    this.tracked.add(o);
    this.extras.push({ ...b, mesh: o, feat, low, detailMax, detailMin, cast: o.castShadow });
  }

  /**
   * Watch everything else under `root` (the scene): each frame a mesh the buildings hide goes to the shadow pass only
   * (layer 1), mesh by mesh. Left alone: the meshes above, anything whose owner keeps its layers (`userData.ownLayers`
   * on it or a parent: props.js PropSet, the traffic), meshes with no bounds to go by (frustumCulled off), big
   * instanced / batched sets, and what `skip(o)` says (the player's car and its x-ray outline).
   */
  watch(root, skip = () => false) {
    this.watchRoot = root;
    this.watchSkip = skip;
    this._gatherIn = 0;
  }

  /** Who's under the watched root now (every REGATHER frames). One no longer watched is drawn again as it was. */
  _gather() {
    const next = [], skip = this.watchSkip, tracked = this.tracked;
    const visit = (o) => {
      if (!o.visible || o.userData.ownLayers || skip(o)) return;
      if (o.isMesh && !tracked.has(o) && o.frustumCulled !== false && !o.isBatchedMesh && !(o.isInstancedMesh && o.count > 256)) next.push(o);
      for (const c of o.children) visit(c);
    };
    visit(this.watchRoot);
    const keep = new Set(next);
    for (const m of this.watched) if (m.userData.occluded && !keep.has(m)) { m.layers.mask = SHOWN; m.userData.occluded = false; }
    this.watched = next;
  }

  /** Each frame (from update): the watched meshes in view that the buildings hide → shadow pass only; the rest drawn. */
  _watch(camera) {
    if (!this.watchRoot) return;
    if (--this._gatherIn <= 0) { this._gather(); this._gatherIn = REGATHER; }
    const occ = this.occlusion?.ready ? this.occlusion : null;
    _frustum.setFromProjectionMatrix(_vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let n = 0;
    for (const m of this.watched) {
      if (m.layers.mask !== SHOWN && !m.userData.occluded) continue; // (layers someone else has set)
      let hide = false;
      if (occ) {
        // in view? by last frame's world matrix (the renderer works this frame's out later), with room for a move
        if (!watchBox(m, 4) || !_frustum.intersectsBox(_wb)) continue; // (off screen: as it was, till it's back in view)
        m.updateWorldMatrix(true, false); // (where it is now)
        const b = watchBox(m);
        if (!b) continue;
        hide = occ.hidden(b);
      }
      if (hide) n++;
      if (hide === !!m.userData.occluded) continue;
      m.userData.occluded = hide;
      m.layers.mask = hide ? SHADOW_ONLY : SHOWN;
    }
    this.watchHidden = n;
  }

  /**
   * @param {THREE.PerspectiveCamera} camera (world matrix up to date)
   * @param {number} pxHigh the drawing buffer's height in pixels
   * @param {THREE.Fog} [fog]
   */
  update(camera, pxHigh, fog = null) {
    const e = camera.matrixWorld.elements, cx = e[12], cy = e[13], cz = e[14];
    const fx = -e[8], fy = -e[9], fz = -e[10]; // the way it looks
    const minAngle = (PX * (camera.fov * Math.PI) / 180) / Math.max(1, pxHigh); // radians a pixel spans
    this.minAngle = minAngle;
    const far = fog ? fog.far : Infinity;
    this.fogFar = far;
    if (fog) fogSilhouetteMaterial().color.copy(fog.color);
    const occ = this.occlusion;
    occ?.update(camera, far);
    const lost = (this.lost = fog ? fog.near + (far - fog.near) * LOST : far);
    const past = (b, end = far) => // nearest view depth over the box (depth is linear, so the nearest corner is picked per axis)
      (fx > 0 ? fx * (b.x0 - cx) : fx * (b.x1 - cx)) + (fy > 0 ? fy * (b.y0 - cy) : fy * (b.y1 - cy)) + (fz > 0 ? fz * (b.z0 - cz) : fz * (b.z1 - cz)) > end;
    let hidden = 0, fogged = 0, occluded = 0;
    // shadow casting per map square (nearest point of the square to the camera): a tall building chunk always
    // casts (the shadow camera frustum culls what cannot land in the shadow box); anything else casts only while
    // its square is inside shadowNear
    const cellDist = new Map();
    const nearOf = (cell) => {
      let d = cellDist.get(cell);
      if (d === undefined) {
        const [x0, z0] = cellCorner(cell);
        const dx = Math.max(x0 - cx, 0, cx - x0 - CHUNK), dz = Math.max(z0 - cz, 0, cz - z0 - CHUNK);
        cellDist.set(cell, (d = Math.hypot(dx, dz)));
      }
      return d;
    };
    for (const [cell, s] of this.sil) {
      s.active = Math.hypot(s.x - cx, s.y - cy, s.z - cz) - s.r > far && past(s);
      s.casts = this.squares.has(cell) && nearOf(cell) > this.shadowNear; // (in its tall pieces' stead)
      s.mesh.castShadow = s.casts;
      s.mesh.layers.mask = (s.active && !occ?.hidden(s) ? SHOWN : HIDDEN) | (s.casts ? SHADOW_ONLY : HIDDEN);
    }
    const kids = this.thinned?.children;
    if (kids) { // (its other children — the stand-ins, the shader warmers — first; then what's picked below)
      let n = 0;
      for (const o of kids) if (!this.tracked.has(o)) kids[n++] = o;
      kids.length = n;
      for (const s of this.sil.values()) if (s.mesh.layers.mask) kids.push(s.mesh);
    }
    _frustum.setFromProjectionMatrix(_vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const q of this.squares.values()) {
      // the whole square off screen or behind the buildings: its pieces can only cast
      let unseen = false;
      if (q.cell !== null) {
        _wb.min.set(q.x0, q.y0, q.z0); _wb.max.set(q.x1, q.y1, q.z1);
        if (!_frustum.intersectsBox(_wb)) unseen = true;
        else if (occ?.hidden(q)) { unseen = true; occluded += q.items.length; }
      }
      const near = q.cell === null || nearOf(q.cell) <= this.shadowNear, tall = !this.sil.get(q.cell)?.casts; // (tall: its own tall pieces cast)
      for (const it of q.items) {
        if (unseen) {
          const cast = it.cast && ((it.canyon && tall) || near);
          if (it.cast && it.mesh.castShadow !== cast) it.mesh.castShadow = cast;
          let mask = cast ? SHADOW_ONLY : HIDDEN;
          if (cast) { const dist = Math.hypot(it.x - cx, it.y - cy, it.z - cz) - it.r; if (dist > 1 && it.feat <= dist * minAngle) mask = HIDDEN; }
          it.mesh.layers.mask = mask;
          if (kids && mask) kids.push(it.mesh);
          continue;
        }
        const dist = Math.hypot(it.x - cx, it.y - cy, it.z - cz) - it.r; // the nearest it could be
        let mask = SHOWN;
        if (dist > 1 && it.feat <= dist * minAngle) { mask = HIDDEN; hidden++; }
        // (depth ≤ distance: only something farther than the fog's end can be past it)
        else if (it.part !== 'global' && dist > far && past(it) && ((it.part === 'high' && this.sil.get(it.cell)?.active) || this.groundBehind(it, cx, cy, cz))) { mask = SHADOW_ONLY; fogged++; }
        else if (it.part === 'low' && lost < far && dist > lost && it.y1 - cy < dist * minAngle && past(it, lost)) { mask = SHADOW_ONLY; fogged++; }
        else if (occ && it.part !== 'global' && occ.hidden(it)) { mask = SHADOW_ONLY; occluded++; } // (behind the buildings)
        if (it.cast) {
          const cast = (it.canyon && tall) || it.cell == null || near;
          if (it.mesh.castShadow !== cast) it.mesh.castShadow = cast;
          if (!cast && mask === SHADOW_ONLY) mask = HIDDEN; // (nothing to cast: out of the shadow pass too)
        } else if (mask === SHADOW_ONLY) mask = HIDDEN;
        it.mesh.layers.mask = mask;
        if (kids && mask) kids.push(it.mesh);
      }
    }
    for (const it of this.extras) {
      const dist = Math.hypot(it.x - cx, it.y - cy, it.z - cz) - it.r;
      let mask = SHOWN;
      if (dist > 1 && it.feat <= dist * minAngle) mask = HIDDEN;
      else if (it.detailMax != null && dist > it.detailMax / minAngle) mask = HIDDEN; // its detail is under a pixel: the stand-in draws
      else if (it.detailMin != null && dist <= it.detailMin / minAngle) mask = HIDDEN; // (the stand-in, while the detailed one draws)
      else if (it.low && dist > far && past(it) && this.groundBehind(it, cx, cy, cz)) mask = SHADOW_ONLY;
      else if (occ?.hidden(it)) { mask = SHADOW_ONLY; occluded++; }
      // instanced / batched sets are props, lamps, parked cars and pop-ups: they cast only in the near tier
      if (it.cast) {
        const castNear = dist <= this.shadowNear;
        if (it.mesh.castShadow !== castNear) it.mesh.castShadow = castNear;
        if (!castNear && mask === SHADOW_ONLY) mask = HIDDEN;
      }
      it.mesh.layers.mask = mask;
    }
    this.hidden = hidden;
    this.fogged = fogged;
    this.occluded = occluded;
    this._watch(camera);
  }

  /**
   * Is the box seen against the ground (fog colour, like the box) from the eye at (cx, cy, cz)? Its top is under
   * the eye, and the sight line over its top at each corner comes down on the plinth inside the model, or failing
   * that on the table round it — not past the table's edge, where the sky dome shows.
   */
  groundBehind(b, cx, cy, cz) {
    const M = this.model;
    if (!M) return false;
    const h = cy - b.y1;
    if (h < MARGIN) return false;
    const k1 = (cy - M.floorY) / h, k2 = (cy - M.tableY) / h;
    for (let i = 0; i < 4; i++) {
      const dx = (i & 1 ? b.x1 : b.x0) - cx, dz = (i & 2 ? b.z1 : b.z0) - cz, d = Math.hypot(dx, dz);
      if (d < 1) continue;
      const ux = dx / d, uz = dz / d;
      if (d * k1 <= exit(cx, cz, ux, uz, M.minX - M.pad, M.maxX + M.pad, M.minZ - M.pad, M.maxZ + M.pad)) continue;
      if (d * k2 <= exit(cx, cz, ux, uz, M.minX - M.tablePad, M.maxX + M.tablePad, M.minZ - M.tablePad, M.maxZ + M.tablePad)) continue;
      return false;
    }
    return true;
  }
}

/** How far from (cx, cz) along (ux, uz) to the edge of the rectangle (negative if it starts outside). */
function exit(cx, cz, ux, uz, x0, x1, z0, z1) {
  const tx = ux > 1e-9 ? (x1 - cx) / ux : ux < -1e-9 ? (x0 - cx) / ux : Infinity;
  const tz = uz > 1e-9 ? (z1 - cz) / uz : uz < -1e-9 ? (z0 - cz) / uz : Infinity;
  return Math.min(tx, tz);
}

/**
 * A watched mesh's world box (padded, by `more` m on top) into _wbox ({x0…z1}, for occlusion.js) and _wb (a Box3, for the frustum); null
 * if it's empty. Its local box is worked out again whenever its positions (or an instanced mesh's matrices) change.
 */
function watchBox(m, more = 0) {
  const g = m.geometry, pos = g?.attributes?.position;
  if (!pos) return null;
  let src;
  if (m.isInstancedMesh) {
    const v = m.instanceMatrix.version;
    if (m.boundingBox === null || m.userData.boxAt !== v) { m.computeBoundingBox(); m.userData.boxAt = v; }
    src = m.boundingBox;
  } else {
    if (g.boundingBox === null || g.userData.boxAt !== pos.version) { g.computeBoundingBox(); g.userData.boxAt = pos.version; }
    src = g.boundingBox;
  }
  if (src.isEmpty()) return null;
  const e = m.matrixWorld.elements, lo = src.min, hi = src.max;
  const lx = (lo.x + hi.x) / 2, ly = (lo.y + hi.y) / 2, lz = (lo.z + hi.z) / 2, hx = (hi.x - lo.x) / 2, hy = (hi.y - lo.y) / 2, hz = (hi.z - lo.z) / 2;
  const x = e[0] * lx + e[4] * ly + e[8] * lz + e[12], y = e[1] * lx + e[5] * ly + e[9] * lz + e[13], z = e[2] * lx + e[6] * ly + e[10] * lz + e[14];
  const pad = WATCH_PAD + more;
  const ex = Math.abs(e[0]) * hx + Math.abs(e[4]) * hy + Math.abs(e[8]) * hz + pad;
  const ey = Math.abs(e[1]) * hx + Math.abs(e[5]) * hy + Math.abs(e[9]) * hz + pad;
  const ez = Math.abs(e[2]) * hx + Math.abs(e[6]) * hy + Math.abs(e[10]) * hz + pad;
  if (!(Number.isFinite(x) && Number.isFinite(ey))) return null;
  _wbox.x0 = x - ex; _wbox.x1 = x + ex; _wbox.y0 = y - ey; _wbox.y1 = y + ey; _wbox.z0 = z - ez; _wbox.z1 = z + ez;
  _wb.min.set(_wbox.x0, _wbox.y0, _wbox.z0);
  _wb.max.set(_wbox.x1, _wbox.y1, _wbox.z1);
  return _wbox;
}

/** World bounds of a mesh / instanced set: the box (x0…z1) and its sphere (x, y, z, r); null if it's empty. */
function bounds(o, pad = 0) {
  const src = o.isInstancedMesh || o.isBatchedMesh ? o : o.geometry;
  if (!src.boundingBox) src.computeBoundingBox();
  if (!src.boundingSphere) src.computeBoundingSphere();
  const box = src.boundingBox.clone().applyMatrix4(o.matrixWorld), s = src.boundingSphere.clone().applyMatrix4(o.matrixWorld);
  if (box.isEmpty() || !Number.isFinite(s.radius)) return null;
  return {
    x0: box.min.x - pad, y0: box.min.y - pad, z0: box.min.z - pad, x1: box.max.x + pad, y1: box.max.y + pad, z1: box.max.z + pad,
    x: s.center.x, y: s.center.y, z: s.center.z, r: s.radius + pad,
  };
}
