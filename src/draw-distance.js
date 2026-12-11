// draw-distance.js — the static city is drawn in chunks per material (builder.js). Low chase views and the
// open-road skyline tilt can see across the whole map, so each frame any chunk too small to make out from here
// (its biggest triangle under a pixel tall) is skipped: the far blocks' kerbs, signs, lamp posts and street
// furniture down a long avenue. It can't be seen, so nothing pops; it only saves the draw calls.
// (Chunks lost in the fog are still drawn: past the fog's far end they're flat fog colour, and at dusk and
// night that still reads as a skyline silhouette against the sky dome.)
const PX = 1; // pixels: smaller than this, a chunk isn't drawn

export class DrawDistance {
  /** @param {THREE.Object3D} root  every static-city mesh under it (those built with a `userData.feat`) */
  constructor(root) {
    this.items = [];
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh || o.userData.feat == null) return;
      const g = o.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      const s = g.boundingSphere.clone().applyMatrix4(o.matrixWorld);
      this.items.push({ mesh: o, x: s.center.x, y: s.center.y, z: s.center.z, r: s.radius, feat: o.userData.feat });
    });
    this.hidden = 0;
  }

  /**
   * @param {THREE.PerspectiveCamera} camera (world matrix up to date)
   * @param {number} pxHigh the drawing buffer's height in pixels
   */
  update(camera, pxHigh) {
    const e = camera.matrixWorld.elements, cx = e[12], cy = e[13], cz = e[14];
    const minAngle = (PX * (camera.fov * Math.PI) / 180) / Math.max(1, pxHigh); // radians a pixel spans
    let hidden = 0;
    for (const it of this.items) {
      const dx = it.x - cx, dy = it.y - cy, dz = it.z - cz;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) - it.r; // the nearest it could be
      const show = dist <= 1 || it.feat > dist * minAngle;
      it.mesh.visible = show;
      if (!show) hidden++;
    }
    this.hidden = hidden;
  }
}
