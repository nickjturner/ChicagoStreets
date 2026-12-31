// aic-banners.js — the two tall exhibition banners on the front of the Art Institute, hung in the loggia's outer
// arches (aic-front.js), over the doors either side of the entrance: the couple with the pitchfork, played by the game's own people, and the vase of sunflowers.
// The pictures (src/banners/*.webp) are photographs of sets built in the game, in its own toon shading and comic ink
// (scripts/museum-banners.mjs takes them). Each hangs off the wall on an iron rod with a weight bar at its foot, and is
// floodlit after dark. Four draw calls, ~100 triangles.
import * as THREE from 'three';
import { PartBuilder } from './car.js';
import { paintedToon } from './casino-dress.js';
import { vehicleMaterial } from './materials.js';
import { groundAt } from './terrain.js';

const ART = {
  pitchfork: new URL('./banners/pitchfork.webp', import.meta.url).href,
  sunflowers: new URL('./banners/sunflowers.webp', import.meta.url).href,
};
const W = 2.74, H = 5.95, FOOT = 9.42; // m: the cloth, and its foot over the ground (just clear of the balustrade, its top under the arch)
const OUT = 0.3; // m the cloth hangs off the wall
const IRON = '#3b3a44';

/** A picture, read and unpacked in the background: left to the graphics card's first use of it, a phone unpacks it in the
 *  middle of a frame (the hitch as the Art Institute came into view). Its bitmap goes once it's uploaded. */
function picture(url) {
  const t = new THREE.Texture();
  const show = (image, flipY) => { t.image = image; t.flipY = flipY; t.needsUpdate = true; };
  const plain = () => new THREE.ImageLoader().load(url, (img) => show(img, true));
  if (typeof createImageBitmap !== 'function') plain();
  else {
    fetch(url).then((r) => r.blob()).then((b) => createImageBitmap(b, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })).then((bmp) => {
      t.onUpdate = () => { t.image = null; t.onUpdate = null; bmp.close(); };
      show(bmp, false);
    }).catch(plain);
  }
  return t;
}

/** The banners: [{ art, x, z, nx, nz }], each centred at (x, z) on the wall that faces n. */
export function aicBanners(list) {
  const group = new THREE.Group();
  group.name = 'aic-banners';
  for (const { art, x, z, nx, nz } of list) {
    const g = new THREE.Group(), pb = new PartBuilder();
    g.position.set(x, groundAt(x, z) + FOOT, z);
    g.rotation.y = Math.atan2(nx, nz); // (its own +z out of the wall)
    pb.box(0, H + 0.06, OUT, W + 0.12, 0.12, 0.12, IRON); // the rod
    pb.box(0, -0.05, OUT, W + 0.08, 0.1, 0.1, IRON); // the weight bar
    for (const s of [-1, 1]) pb.box(s * (W / 2 - 0.05), H + 0.06, OUT / 2, 0.1, 0.1, OUT, IRON); // the brackets
    const iron = new THREE.Mesh(pb.build().geometry, vehicleMaterial());
    iron.castShadow = true;
    g.add(iron);
    if (globalThis.document?.createElementNS) { // (a headless build's stand-in document loads no pictures)
      const map = picture(ART[art]);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
      // (a little of its own light by day too: the front faces west, in shade until the afternoon)
      const mat = paintedToon(map, map, { floor: 0.5, key: 'aic-banner' });
      mat.emissive.setScalar(0.55);
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(W, H).translate(0, H / 2, OUT), mat);
      cloth.receiveShadow = true;
      g.add(cloth);
    }
    group.add(g);
  }
  group.updateMatrixWorld(true);
  return group;
}
