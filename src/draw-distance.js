// draw-distance.js — the static city is drawn in map squares per shader (builder.js), and low chase views and
// the open-road skyline tilt can see across the whole map, so each frame the far work that can't be seen is
// dropped:
//   • small things under a pixel: a mesh of small things (each under 2 m) whose biggest piece would be less than
//     a pixel from here isn't drawn — the far kerbside furniture, signs and lamp heads down a long avenue;
//   • what the fog hides: past the fog's far end (by view depth, which is how the fog is worked out) everything is
//     drawn flat fog colour. A piece there whose top is below the eye is seen against the ground behind it, also
//     fog colour — so it isn't drawn, as long as the sight line over it comes down on the model (or the table the
//     model stands on) rather than on the empty space past it. A map square wholly past the fog draws its tall
//     pieces as one fog-coloured silhouette: the same outline against the sky, in one draw call;
//   • what the buildings hide (occlusion.js, when `occlusion` is set): a piece whose top stays under the skyline of
//     the blocks in front of it, swept from the camera — the Loop behind the streetwall, a plaza three blocks over.
// Fogged and hidden pieces stay in the shadow pass (layer 1, which the sun's shadow camera also renders: main.js), so a
// far tower's long shadow at dusk still falls across the street. Nothing that can be seen changes, so nothing
// pops: this only saves draw calls and vertices.
// Instanced / batched sets elsewhere (the twin lamps, the parked cars, road works, café furniture) opt in with
// `userData.far` = { feat, low, detailMax, detailMin, pad }: the same pixel and fog rules, plus a detail swap
// (detailMax: drawn only while that size (m) is a pixel or more; detailMin: its stand-in past that).
import { fogSilhouetteMaterial } from './materials.js';

const PX = 1; // pixels: smaller than this, a small-things mesh isn't drawn
const MARGIN = 1.5; // m: a piece's top must be this far under the eye to count as seen against the ground
// layer masks: drawn / shadow pass only (layer 1, which only the sun's shadow camera has) / not at all
const SHOWN = 1, SHADOW_ONLY = 2, HIDDEN = 0;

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
    this.extras = [];
    this.sil = new Map(); // map square → { mesh, box, active }
    root.updateMatrixWorld(true);
    root.traverse((o) => this.add(o));
    this.hidden = 0; // (counts, for the dev console)
    this.fogged = 0;
    this.occluded = 0;
    this.occlusion = null; // occlusion.js: pieces the buildings hide from the camera aren't drawn (they still cast)
    this.minAngle = 0; // radians a pixel spans (props.js and street-parking.js size their reach with it)
  }

  /** Take in one more mesh (a static-city mesh or fog silhouette streamed in after the start: mesh-stream.js, or a
   *  set with `userData.far`); its world matrix must be current. Anything else is left alone. */
  add(o) {
    if (o.userData.far) return this.track(o, o.userData.far);
    if (!o.isMesh || (o.userData.silhouette == null && o.userData.feat == null)) return;
    const b = bounds(o);
    if (!b) return;
    if (o.userData.silhouette != null) this.sil.set(o.userData.silhouette, { ...b, mesh: o, active: false });
    else this.items.push({ ...b, mesh: o, feat: o.userData.feat, part: o.userData.part ?? 'low', cell: o.userData.cell });
  }

  /** Put an instanced / batched set under the pixel and fog rules (see the top of the file). */
  track(o, { feat = Infinity, low = true, detailMax = null, detailMin = null, pad = 0 } = {}) {
    const b = bounds(o, pad);
    if (!b) return;
    this.extras.push({ ...b, mesh: o, feat, low, detailMax, detailMin });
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
    if (fog) fogSilhouetteMaterial().color.copy(fog.color);
    const occ = this.occlusion;
    occ?.update(camera, far);
    const past = (b) => // nearest view depth over the box (depth is linear, so the nearest corner is picked per axis)
      (fx > 0 ? fx * (b.x0 - cx) : fx * (b.x1 - cx)) + (fy > 0 ? fy * (b.y0 - cy) : fy * (b.y1 - cy)) + (fz > 0 ? fz * (b.z0 - cz) : fz * (b.z1 - cz)) > far;
    for (const s of this.sil.values()) {
      s.active = Math.hypot(s.x - cx, s.y - cy, s.z - cz) - s.r > far && past(s);
      s.mesh.layers.mask = s.active && !occ?.hidden(s) ? SHOWN : HIDDEN;
    }
    let hidden = 0, fogged = 0, occluded = 0;
    for (const it of this.items) {
      const dist = Math.hypot(it.x - cx, it.y - cy, it.z - cz) - it.r; // the nearest it could be
      let mask = SHOWN;
      if (dist > 1 && it.feat <= dist * minAngle) { mask = HIDDEN; hidden++; }
      // (depth ≤ distance: only something farther than the fog's end can be past it)
      else if (it.part !== 'global' && dist > far && past(it) && ((it.part === 'high' && this.sil.get(it.cell)?.active) || this.groundBehind(it, cx, cy, cz))) { mask = SHADOW_ONLY; fogged++; }
      else if (occ && it.part !== 'global' && occ.hidden(it)) { mask = SHADOW_ONLY; occluded++; } // (behind the buildings)
      it.mesh.layers.mask = mask;
    }
    for (const it of this.extras) {
      const dist = Math.hypot(it.x - cx, it.y - cy, it.z - cz) - it.r;
      let mask = SHOWN;
      if (dist > 1 && it.feat <= dist * minAngle) mask = HIDDEN;
      else if (it.detailMax != null && dist > it.detailMax / minAngle) mask = HIDDEN; // its detail is under a pixel: the stand-in draws
      else if (it.detailMin != null && dist <= it.detailMin / minAngle) mask = HIDDEN; // (the stand-in, while the detailed one draws)
      else if (it.low && dist > far && past(it) && this.groundBehind(it, cx, cy, cz)) mask = SHADOW_ONLY;
      else if (occ?.hidden(it)) { mask = SHADOW_ONLY; occluded++; }
      it.mesh.layers.mask = mask;
    }
    this.hidden = hidden;
    this.fogged = fogged;
    this.occluded = occluded;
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
