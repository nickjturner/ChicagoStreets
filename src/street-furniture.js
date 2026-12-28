// street-furniture.js — the city's repeated street furniture as clean multi-part models in the cars' graphic language
// (lathed bases and shafts, tubes bent into arms, rounded housings; smooth-shaded toon, the palette's own colours),
// built once and drawn as instances (props.js PropSet: only the ones in sight, a copy per kind, never merged per pole):
//   • cobraLamp — the cream street light: cast base, tapered pole, a davit arm curving out over the road, the head
//   • twinLamp — Chicago's twin-globe iron lamp on Michigan, State and Wacker
//   • signal parts — the signal pole (with the head on it for the cross street), its mast arm (a unit length, scaled),
//     the head hanging at the arm's end, the green street-name blade, and the lenses (three a head: red, amber,
//     green — only the lit one glows: materials.js signalMaterials)
// Every model's local +z is "towards the road" where it has a direction; y = 0 is the sidewalk under it.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PartBuilder, LAMP } from './car.js';
import { put, rbox } from './car-heavy.js';
import { PALETTE } from './materials.js';

const lathe = (pts, n = 14) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);
/** A tube along points [[x, y, z]…] (a smooth curve through them). */
const tube = (pts, r, segs = 16, radial = 8) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), segs, r, radial, false);

// --- the cream street light ----------------------------------------------------------------------------------------
export const COBRA = { armY: 7.5, reach: 3.1 }; // (the head's height over the sidewalk and its reach out from the pole)
/** The cream street light (its arm reaching along +z): about 1.3k triangles. */
export function cobraLamp() {
  const pb = new PartBuilder(), POST = PALETTE.lampPost, HEAD = PALETTE.lampHead, DARK = '#3a3448';
  put(pb, lathe([[0.001, 0], [0.27, 0], [0.27, 0.07], [0.22, 0.12], [0.2, 0.42], [0.16, 0.5], [0.15, 0.62], [0.001, 0.62]], 12), POST, 0, 0.7); // the cast base
  put(pb, lathe([[0.135, 0.6], [0.085, 7.0], [0.001, 7.02]], 10), POST, 0, 0.7); // the tapered pole
  put(pb, tube([[0, 6.85, 0], [0, 7.3, 0.12], [0, 7.52, 0.6], [0, 7.56, 1.4], [0, 7.52, 2.6], [0, 7.48, 2.9]], 0.07, 20, 7), POST, 0, 0.8); // the davit arm
  put(pb, tube([[0, 6.6, 0], [0, 6.95, 0.3], [0, 7.3, 0.4], [0, 7.44, 0.5]], 0.035, 10, 6), POST, 0, 0.8); // its little brace
  // the head: a rounded shell, longer than it is wide, a dark rim, the lens underneath (lit after dark)
  const z0 = COBRA.reach, y0 = COBRA.armY;
  put(pb, new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.26, 0.18, 0.62).translate(0, y0 - 0.04, z0), HEAD, 0, 0.9);
  put(pb, new THREE.CylinderGeometry(1, 1, 0.06, 16).scale(0.265, 1, 0.625).translate(0, y0 - 0.07, z0), DARK, 0, 0.9);
  put(pb, new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(0.2, 0.07, 0.5).translate(0, y0 - 0.1, z0), '#fff1d6', LAMP.head, 0.9);
  return pb.build().geometry;
}

// --- the twin-globe iron lamp --------------------------------------------------------------------------------------
const IRON_GREEN = '#22382c', IRON_BLACK = '#16181d', GLOBE = '#f6efe2';
/** One twin-globe lamp (its crossbar along local x): the fluted dark-green post, scrolled brackets, two glowing globes. */
export function twinLamp() {
  const pb = new PartBuilder();
  put(pb, lathe([[0.001, 0], [0.3, 0], [0.3, 0.08], [0.25, 0.14], [0.25, 0.4], [0.2, 0.46], [0.17, 0.62], [0.13, 0.7], [0.001, 0.7]], 8).rotateY(Math.PI / 8), IRON_BLACK, 0, 0.5); // octagonal cast base
  put(pb, lathe([[0.13, 0.68], [0.1, 0.9], [0.085, 3.4], [0.11, 3.48], [0.11, 3.56], [0.001, 3.58]], 12), IRON_GREEN, 0, 0.7); // the post and its collar
  for (let k = 0; k < 6; k++) { // flutes up the post
    const a = (k / 6) * Math.PI * 2;
    pb.box(Math.cos(a) * 0.09, 2.15, Math.sin(a) * 0.09, 0.02, 2.5, 0.02, IRON_BLACK);
  }
  rbox(pb, 0, 3.62, 0, 0.26, 0.1, 0.26, 0.03, IRON_BLACK);
  put(pb, tube([[-0.68, 3.74, 0], [-0.3, 3.78, 0], [0, 3.79, 0], [0.3, 3.78, 0], [0.68, 3.74, 0]], 0.055, 14, 7), IRON_GREEN, 0, 0.8); // the crossbar
  for (const sx of [-1, 1]) {
    put(pb, tube([[sx * 0.1, 3.35, 0], [sx * 0.3, 3.42, 0], [sx * 0.5, 3.56, 0], [sx * 0.58, 3.7, 0]], 0.03, 10, 6), IRON_GREEN, 0, 0.8); // the scroll brackets
    put(pb, tube([[sx * 0.3, 3.42, 0], [sx * 0.28, 3.33, 0], [sx * 0.2, 3.32, 0], [sx * 0.2, 3.38, 0]], 0.022, 8, 5), IRON_GREEN, 0, 0.8);
    put(pb, lathe([[0.001, 3.74], [0.07, 3.76], [0.12, 3.84], [0.13, 3.9], [0.001, 3.9]], 10).translate(sx * 0.62, 0, 0), IRON_BLACK, 0, 0.7); // the globe's holder
    put(pb, new THREE.SphereGeometry(0.27, 16, 12).scale(1, 1.12, 1).translate(sx * 0.62, 4.17, 0), GLOBE, LAMP.head, 0.9);
    put(pb, lathe([[0.001, 4.46], [0.05, 4.46], [0.03, 4.52], [0.001, 4.55]], 8).translate(sx * 0.62, 0, 0), IRON_BLACK, 0, 0.7);
  }
  put(pb, lathe([[0.001, 3.8], [0.06, 3.8], [0.05, 4.1], [0.08, 4.16], [0.04, 4.26], [0.001, 4.3]], 10), IRON_BLACK, 0, 0.7); // the centre finial
  return pb.build().geometry;
}

// --- traffic signals -----------------------------------------------------------------------------------------------
// The pole stands on its corner, the mast arm reaching out over the road along local −x; the head on the pole (for the
// cross street) faces local −x, out at x = +0.5; the head at the arm's end faces local +z. (city.js's corner (1, −1); the
// other corner is the same turned half round.) Heights are over the sidewalk.
export const SIGNAL = { armY: 5.73, poleHead: { x: 0.5, y: 3.78, face: -Math.PI / 2 }, armHead: { y: 4.8 } };
const HOUSING = '#2b2e36', PLATE = '#111216';
const LENS_Y = [0.33, 0, -0.33], LENS_R = 0.11, LENS_Z = 0.165; // red, amber, green: over the head's centre, on its face
/** A signal head facing +z, centred on the origin (through M): the black backplate, housing and three hooded visors. */
function head(pb, M) {
  const on = (g, color, crease = 0.8) => put(pb, g.applyMatrix4(M), color, 0, crease);
  put(pb, new RoundedBoxGeometry(0.64, 1.24, 0.03, 1, 0.012).translate(0, 0, -0.19).applyMatrix4(M), PLATE, 0, 0.85); // the backplate
  put(pb, new RoundedBoxGeometry(0.38, 1.06, 0.34, 1, 0.05).translate(0, 0, -0.02).applyMatrix4(M), HOUSING, 0, 0.85);
  const hood = new THREE.Shape().absarc(0, 0, 0.155, 0, Math.PI, false);
  hood.lineTo(-0.13, 0);
  hood.absarc(0, 0, 0.13, Math.PI, 0, true);
  for (const y of LENS_Y) on(new THREE.ExtrudeGeometry(hood, { depth: 0.2, bevelEnabled: false, curveSegments: 8 }).translate(0, y, 0.15), HOUSING, 0.9); // the visors over the top of each lens
}
/** The pole (with the cross street's head on it). */
export function signalPole() {
  const pb = new PartBuilder(), P = PALETTE.signalPole;
  put(pb, lathe([[0.001, 0], [0.3, 0], [0.3, 0.09], [0.23, 0.16], [0.2, 0.46], [0.16, 0.56], [0.001, 0.56]], 12), P, 0, 0.7); // the base
  put(pb, lathe([[0.15, 0.54], [0.115, 5.95], [0.13, 5.97], [0.13, 6.04], [0.001, 6.06]], 12), P, 0, 0.7); // the shaft, its cap
  put(pb, new THREE.SphereGeometry(0.1, 10, 6).translate(0, 6.08, 0), P, 0, 0.9);
  put(pb, new THREE.CylinderGeometry(0.17, 0.17, 0.3, 12).translate(0, SIGNAL.armY, 0), P, 0, 0.7); // the arm's collar
  const { x, y, face } = SIGNAL.poleHead;
  for (const dy of [0.3, -0.3]) pb.box(x / 2, y + dy, 0, x - 0.1, 0.07, 0.07, P); // the brackets out to its head
  head(pb, new THREE.Matrix4().makeRotationY(face).setPosition(x, y, 0));
  return pb.build().geometry;
}
/** The mast arm: a tapered tube a metre long from the pole out along −x (each instance is scaled to its length). */
export function signalArm() {
  const pb = new PartBuilder();
  put(pb, new THREE.CylinderGeometry(0.065, 0.105, 1, 12, 1).rotateZ(Math.PI / 2).translate(-0.5, SIGNAL.armY, 0), PALETTE.signalPole, 0, 0.7);
  return pb.build().geometry;
}
/** The head hung at the arm's end (facing +z), its hanger up to the arm. */
export function signalArmHead() {
  const pb = new PartBuilder(), y = SIGNAL.armHead.y;
  put(pb, new THREE.CylinderGeometry(0.04, 0.04, SIGNAL.armY - y - 0.6, 8).translate(0, (SIGNAL.armY + y + 0.6) / 2, 0), PALETTE.signalPole, 0, 0.7);
  put(pb, new THREE.CylinderGeometry(0.08, 0.08, 0.14, 10).translate(0, SIGNAL.armY, 0), PALETTE.signalPole, 0, 0.7); // its clamp on the arm
  head(pb, new THREE.Matrix4().makeTranslation(0, y, 0));
  return pb.build().geometry;
}
/** Chicago's green street-name blade, riding on the arm (along x), white lettering both sides. */
export function signalBlade() {
  const pb = new PartBuilder(), y = SIGNAL.armY + 0.33;
  put(pb, new RoundedBoxGeometry(2.3, 0.34, 0.06, 1, 0.025).translate(0, y, 0), PALETTE.streetSign, 0, 0.85);
  put(pb, new RoundedBoxGeometry(2.22, 0.27, 0.065, 1, 0.02).translate(0, y, 0), '#f2f3ee', 0, 0.85); // the white border line…
  put(pb, new RoundedBoxGeometry(2.18, 0.23, 0.07, 1, 0.018).translate(0, y, 0), PALETTE.streetSign, 0, 0.85); // …inside the edge
  for (const s of [-1, 1]) for (let k = 0; k < 5; k++) pb.box(-0.82 + k * 0.41, y, s * 0.037, 0.3, 0.12, 0.01, PALETTE.signText);
  for (const x of [-0.7, 0.7]) pb.box(x, SIGNAL.armY + 0.12, 0, 0.06, 0.16, 0.08, PALETTE.signalPole); // clamps to the arm
  return pb.build().geometry;
}
/** One head's three lenses (an `aspect` of 0 red, 1 amber, 2 green per vertex: materials.js lights the one showing),
 *  the head facing `face` (radians about y) at (x, y, z). */
export function signalLenses({ x = 0, y = 0, z = 0, face = 0 } = {}) {
  const M = new THREE.Matrix4().makeRotationY(face).setPosition(x, y, z), parts = [];
  LENS_Y.forEach((ly, k) => {
    const g = new THREE.CircleGeometry(LENS_R, 16).translate(0, ly, LENS_Z).applyMatrix4(M);
    g.setAttribute('aspect', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(k), 1));
    parts.push(g);
  });
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}
