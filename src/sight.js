// sight.js — can the camera see a spot this frame? Things that appear or disappear round the player (traffic
// recycled to a new street, the ambient crashes / chases / fires, the pop-up easter eggs) ask before they do
// it, so nothing pops in or out in shot. The low chase angles and the open-road skyline tilt can see a long
// way down a straight road, so plain distance from the player no longer means "off screen".
//
// Seen = inside the camera's view, nearer than `far` (past that it's a speck in the haze) and not hidden
// behind a building (the camera's own occluder boxes, the same ones the chase rig dodges). `strict` asks the
// buildings' height map instead (occlusion.js, main.js sets `occlusion`): a building's box takes in the open
// corners of an L-shaped block and the gaps between its parts, so the box test calls some of what shows through
// them hidden; the height map is filled to the footprints and only ever errs towards seen. The traffic uses it to
// bring cars in and out.
import * as THREE from 'three';
import { groundAt } from './terrain.js';
import { segmentHitsBox } from './collision.js';

export const SEE_FAR = 800; // m: a car further off than this is a few pixels in the haze
const _pv = new THREE.Matrix4(), _sphere = new THREE.Sphere(), _c = new THREE.Vector3(), _dir = new THREE.Vector3();

export class Sight {
  /** @param {THREE.Camera} camera  @param {Array} occluders building AABBs {minX..maxZ, maxY} */
  constructor(camera, occluders = []) {
    this.camera = camera;
    this.occluders = occluders;
    this.frustum = new THREE.Frustum();
    this.ready = false; // (nothing is "seen" until the first frame has placed the camera)
    this.occlusion = null; // occlusion.js's sweep from the same camera (the `strict` test)
    this._box = {};
    // rad: how far the view swung over the last frame (its direction, and half the lens's change): what's tested
    // against this frame's view is drawn after the next move, so a careful caller pads its test by about this
    this.swing = 0;
    this._look = new THREE.Vector3();
    this._fov = null;
  }

  /** Once a frame, after the camera has moved (its world matrix up to date). */
  update() {
    const cam = this.camera;
    _pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(_pv);
    cam.getWorldDirection(_dir);
    const lens = this._fov == null ? 0 : (Math.abs(cam.fov - this._fov) * Math.PI) / 360;
    this.swing = this.ready ? _dir.angleTo(this._look) + lens : 0;
    this._look.copy(_dir);
    this._fov = cam.fov;
    this.ready = true;
  }

  /**
   * Could something standing at (x, z) be on screen? `y` its base (default: the ground there), `h` how tall
   * it is, `r` how far it spreads; `far` the distance past which it no longer counts as seen; `occlusion`
   * false to skip the building test (cheaper, more cautious); `strict` to take the height map's word for it
   * (where there's no sweep — the camera down under a deck or in a tunnel — the box test, as ever).
   */
  sees(x, z, { y = null, h = 2, r = 4, far = SEE_FAR, occlusion = true, strict = false } = {}) {
    if (!this.ready) return false;
    const c = this.camera.position, base = y ?? groundAt(x, z);
    const dx = x - c.x, dz = z - c.z;
    if (dx * dx + dz * dz > far * far) return false;
    if (!this.frustum.intersectsSphere(_sphere.set(_c.set(x, base + h / 2, z), Math.max(r, h / 2)))) return false;
    if (!occlusion) return true;
    if (strict && this.occlusion?.ready) {
      // (the sweep is the last frame's, as the frustum is: the box is padded for the camera's move since)
      const b = this._box, R = r * 0.75;
      b.x0 = x - R; b.x1 = x + R; b.z0 = z - R; b.z1 = z + R; b.y1 = base + h + 0.4;
      return !this.occlusion.hidden(b);
    }
    // in the view: seen unless a building stands between the camera and both its foot and its top
    return !this.blocked(x, base + 0.6, z) || !this.blocked(x, base + h, z);
  }

  /** Is the line from the camera to (x, y, z) cut by a building? */
  blocked(x, y, z) {
    const c = this.camera.position;
    const minX = Math.min(c.x, x), maxX = Math.max(c.x, x), minZ = Math.min(c.z, z), maxZ = Math.max(c.z, z), minY = Math.min(c.y, y);
    for (const o of this.occluders) {
      if (o.maxX < minX || o.minX > maxX || o.maxZ < minZ || o.minZ > maxZ || o.maxY < minY) continue;
      if (segmentHitsBox(c.x, c.y, c.z, x, y, z, o)) return true;
    }
    return false;
  }
}
