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
import { namePanel } from './street-names.js';

const lathe = (pts, n = 14) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);
/** A tube along points [[x, y, z]…] (a smooth curve through them). */
const tube = (pts, r, segs = 16, radial = 8) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), segs, r, radial, false);

// Far models (props.js PropSet `userData.lod`): what a model is drawn as once its finest rounding (LOD_FEAT, m) spans
// under a pixel — the same outline, colours and lit parts as a handful of prisms and boxes, ~100 triangles where the
// full model has 1–2k (on a phone that's past ~140 m, where an open view can hold hundreds of lamps and posts)
const LOD_FEAT = 0.25;
/** `geometry` with its far model attached, and what it casts its shadow with near by (`shadow`: the far model unless its
 *  outline is too thin for a shadow seen close up). */
const withFar = (geometry, far, shadow = far) => {
  geometry.userData.lod = { geometry: far, feat: LOD_FEAT, shadow };
  return geometry;
};
/** A plain box w × h × d centred on (x, y, z) in M's frame (M optional), for the far models. */
const farBox = (pb, w, h, d, x, y, z, color, M = null, lamp = 0) => {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  put(pb, M ? g.applyMatrix4(M) : g, color, lamp, 0);
};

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
  return withFar(pb.build().geometry, cobraLampFar());
}
/** Its far model (~100 triangles): base and pole as one five-sided prism, the arm a three-sided tube, the head's shell
 *  and lit lens as two low domes. */
function cobraLampFar() {
  const pb = new PartBuilder(), POST = PALETTE.lampPost, z0 = COBRA.reach, y0 = COBRA.armY;
  put(pb, lathe([[0.001, 0], [0.25, 0], [0.2, 0.42], [0.135, 0.62], [0.085, 7.0], [0.001, 7.02]], 5), POST, 0, 0.7);
  put(pb, tube([[0, 6.85, 0], [0, 7.3, 0.12], [0, 7.52, 0.6], [0, 7.56, 1.4], [0, 7.52, 2.6], [0, 7.48, 2.9]], 0.07, 6, 3), POST, 0, 0.8);
  put(pb, new THREE.SphereGeometry(1, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.265, 0.21, 0.625).translate(0, y0 - 0.07, z0), PALETTE.lampHead, 0, 0.9);
  put(pb, new THREE.SphereGeometry(1, 6, 1, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(0.24, 0.1, 0.58).translate(0, y0 - 0.07, z0), '#fff1d6', LAMP.head, 0.9);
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
  return withFar(pb.build().geometry, twinLampFar(), twinLampShadow());
}
/** Its far model (~120 triangles): the base and the post as prisms, the crossbar a bar, the two lit globes. */
function twinLampFar() {
  const pb = new PartBuilder();
  put(pb, lathe([[0.001, 0], [0.3, 0], [0.25, 0.4], [0.13, 0.7], [0.001, 0.7]], 4).rotateY(Math.PI / 4), IRON_BLACK, 0, 0.5);
  put(pb, lathe([[0.13, 0.68], [0.085, 3.4], [0.11, 3.56], [0.001, 3.58]], 5), IRON_GREEN, 0, 0.7);
  farBox(pb, 1.36, 0.11, 0.11, 0, 3.76, 0, IRON_GREEN);
  for (const sx of [-1, 1]) put(pb, new THREE.SphereGeometry(0.27, 6, 3).scale(1, 1.12, 1).translate(sx * 0.62, 4.17, 0), GLOBE, LAMP.head, 0.9);
  return pb.build().geometry;
}

/** What it casts its shadow with (~420 triangles): the full lamp's outline — its round parts a touch over size, as a prism
 *  inside a circle throws a thinner shadow (the far model's globes all but vanished from the pavement at noon). */
function twinLampShadow() {
  const pb = new PartBuilder(), up = 1.08;
  put(pb, lathe([[0.001, 0], [0.3, 0], [0.25, 0.4], [0.13, 0.7], [0.001, 0.7]].map(([r, y]) => [r * up, y]), 6), IRON_BLACK, 0, 0);
  put(pb, lathe([[0.13, 0.68], [0.105, 0.9], [0.095, 3.4], [0.12, 3.6], [0.001, 3.62]].map(([r, y]) => [r * up, y]), 6), IRON_GREEN, 0, 0);
  farBox(pb, 1.36, 0.09, 0.09, 0, 3.76, 0, IRON_GREEN);
  put(pb, lathe([[0.001, 3.8], [0.065, 3.8], [0.08, 4.16], [0.001, 4.3]], 4), IRON_BLACK, 0, 0);
  for (const sx of [-1, 1]) {
    put(pb, tube([[sx * 0.1, 3.35, 0], [sx * 0.3, 3.42, 0], [sx * 0.5, 3.56, 0], [sx * 0.58, 3.7, 0]], 0.03, 3, 3), IRON_GREEN, 0, 0);
    put(pb, new THREE.CylinderGeometry(0.14, 0.09, 0.16, 6, 1).translate(sx * 0.62, 3.82, 0), IRON_BLACK, 0, 0);
    put(pb, new THREE.SphereGeometry(0.27 * 1.04, 10, 6).scale(1, 1.12, 1).translate(sx * 0.62, 4.17, 0), GLOBE, 0, 0);
  }
  return pb.build().geometry;
}

// --- traffic signals -----------------------------------------------------------------------------------------------
// The pole stands on its corner, the mast arm reaching out over the road along local −x; the head on the pole (for the
// cross street) faces local −x, on that face of the pole at x = −0.42 (between the pole and the traffic it faces, as a
// side-mounted head is: never behind the pole, looking into it); the head at the arm's end faces local +z. (city.js's corner (1, −1); the
// other corner is the same turned half round.) Heights are over the sidewalk.
export const SIGNAL = { armY: 5.73, poleHead: { x: -0.42, y: 3.78, face: -Math.PI / 2 }, armHead: { y: 4.8 } };
const HOUSING = '#2b2e36', PLATE = '#111216';
const LENS_Y = [0.33, 0, -0.33], LENS_R = 0.125, LENS_Z = 0.165; // red, amber, green: over the head's centre, on its face
/** A signal head facing +z, centred on the origin (through M): the black backplate (`plate`), housing and three hooded visors. */
function head(pb, M, { plate = true } = {}) {
  const on = (g, color, crease = 0.8) => put(pb, g.applyMatrix4(M), color, 0, crease);
  if (plate) put(pb, new RoundedBoxGeometry(0.64, 1.24, 0.03, 1, 0.012).translate(0, 0, -0.19).applyMatrix4(M), PLATE, 0, 0.85); // the backplate
  put(pb, new RoundedBoxGeometry(0.38, 1.06, 0.34, 1, 0.05).translate(0, 0, -0.02).applyMatrix4(M), HOUSING, 0, 0.85);
  const hood = new THREE.Shape().absarc(0, 0, 0.155, 0, Math.PI, false);
  hood.lineTo(-0.13, 0);
  hood.absarc(0, 0, 0.13, Math.PI, 0, true);
  for (const y of LENS_Y) on(new THREE.ExtrudeGeometry(hood, { depth: 0.2, bevelEnabled: false, curveSegments: 8 }).translate(0, y, 0.15), HOUSING, 0.9); // the visors over the top of each lens
}
/** A head's far model, as `head` (its lenses are their own sets, never swapped): the housing and backplate as boxes. */
function farHead(pb, M, { plate = true } = {}) {
  if (plate) farBox(pb, 0.64, 1.24, 0.03, 0, 0, -0.19, PLATE, M);
  farBox(pb, 0.38, 1.06, 0.34, 0, 0, -0.02, HOUSING, M);
}
/** The pole (with the cross street's head on it). */
export function signalPole() {
  const pb = new PartBuilder(), P = PALETTE.signalPole;
  put(pb, lathe([[0.001, 0], [0.3, 0], [0.3, 0.09], [0.23, 0.16], [0.2, 0.46], [0.16, 0.56], [0.001, 0.56]], 12), P, 0, 0.7); // the base
  put(pb, lathe([[0.15, 0.54], [0.115, 5.95], [0.13, 5.97], [0.13, 6.04], [0.001, 6.06]], 12), P, 0, 0.7); // the shaft, its cap
  put(pb, new THREE.SphereGeometry(0.1, 10, 6).translate(0, 6.08, 0), P, 0, 0.9);
  put(pb, new THREE.CylinderGeometry(0.17, 0.17, 0.3, 12).translate(0, SIGNAL.armY, 0), P, 0, 0.7); // the arm's collar
  const { x, y, face } = SIGNAL.poleHead;
  for (const dy of [0.3, -0.3]) pb.box(x / 2, y + dy, 0, Math.abs(x) - 0.1, 0.07, 0.07, P); // the brackets out to its head
  head(pb, new THREE.Matrix4().makeRotationY(face).setPosition(x, y, 0));
  return withFar(pb.build().geometry, signalPoleFar());
}
/** Its far model (~100 triangles): base and shaft as one prism, the arm's collar, the head as boxes. */
function signalPoleFar() {
  const pb = new PartBuilder(), P = PALETTE.signalPole, { x, y, face } = SIGNAL.poleHead;
  put(pb, lathe([[0.001, 0], [0.3, 0], [0.2, 0.46], [0.15, 0.56], [0.115, 5.95], [0.13, 6.04], [0.001, 6.06]], 5), P, 0, 0.7);
  farBox(pb, 0.34, 0.3, 0.34, 0, SIGNAL.armY, 0, P);
  farBox(pb, Math.abs(x) - 0.1, 0.07, 0.07, x / 2, y, 0, P);
  farHead(pb, new THREE.Matrix4().makeRotationY(face).setPosition(x, y, 0));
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
  const far = new PartBuilder();
  farBox(far, 0.08, SIGNAL.armY - y - 0.6, 0.08, 0, (SIGNAL.armY + y + 0.6) / 2, 0, PALETTE.signalPole);
  farHead(far, new THREE.Matrix4().makeTranslation(0, y, 0));
  return withFar(pb.build().geometry, far.build().geometry);
}
/** Chicago's green street-name blade, hung under the arm (along x) on two straps; its lettering is armNames'. */
const ARM_BLADE_Y = SIGNAL.armY - 0.42;
export function signalBlade() {
  const pb = new PartBuilder(), y = ARM_BLADE_Y;
  put(pb, new RoundedBoxGeometry(2.3, 0.34, 0.05, 1, 0.024).translate(0, y, 0), PALETTE.streetSign, 0, 0.85); // (its faces: armNames)
  for (const x of [-0.7, 0.7]) pb.box(x, (SIGNAL.armY + y + 0.17) / 2, 0, 0.05, SIGNAL.armY - y - 0.17, 0.05, PALETTE.signalPole); // the straps up to the arm
  return pb.build().geometry;
}
/** The arm blade's name, both faces (street-names.js: slot 0). */
export function armNames() {
  const parts = [];
  namePanel(parts, new THREE.Matrix4(), 0, ARM_BLADE_Y, 2.3, 0.34, 0.0262, 0);
  const g = mergeGeometries(parts);
  for (const q of parts) q.dispose();
  return g;
}
/** One head's three lenses (an `aspect` of 0 red, 1 amber, 2 green per vertex: materials.js lights the one showing),
 *  the head facing `face` (radians about y) at (x, y, z). */
export function signalLenses({ x = 0, y = 0, z = 0, face = 0 } = {}) {
  const M = new THREE.Matrix4().makeRotationY(face).setPosition(x, y, z), parts = [];
  LENS_Y.forEach((ly, k) => {
    const g = new THREE.CircleGeometry(LENS_R, 16).translate(0, ly, LENS_Z).applyMatrix4(M), n = g.getAttribute('position').count;
    g.setAttribute('aspect', new THREE.Float32BufferAttribute(new Float32Array(n).fill(k), 1));
    g.setAttribute('rim', new THREE.Float32BufferAttribute(Float32Array.from({ length: n }, (_, i) => (i ? 1 : 0)), 1)); // (0 at its centre: the hot core)
    parts.push(g);
  });
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

/** The glow round each of a head's lenses (materials.js signalHaloMaterials: only the lit one's shows), as signalLenses. */
export function signalHalos({ x = 0, y = 0, z = 0, face = 0 } = {}) {
  const M = new THREE.Matrix4().makeRotationY(face).setPosition(x, y, z), parts = [];
  LENS_Y.forEach((ly, k) => {
    const g = new THREE.PlaneGeometry(0.84, 0.84).translate(0, ly, LENS_Z + 0.02).applyMatrix4(M);
    g.setAttribute('aspect', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(k), 1));
    parts.push(g);
  });
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

// --- the corner post: Chicago's usual signal ------------------------------------------------------------------------
// Most of the city's junctions have no mast arm: on each corner a plain round post with a three-light head bolted to it
// for each street (short brackets, no backplate), the two green street-name blades crossed under them, reaching out
// over the junction, and the pedestrian signals under those. (city.js keeps the mast arms for the big junctions.) Same
// frame as the mast-arm pole: the junction lies towards local −x and +z; the head for the street along z faces +z, the
// one for the street along x faces −x.
// each head on the post's face toward the traffic it faces (the NS head out along +z, the EW head out along −x), its
// brackets straight back to the post, the two set a little apart across the corner so neither's visors run into the
// other's housing
export const POST = { y: 3.6, ns: { x: 0.09, z: 0.33, face: 0 }, ew: { x: -0.33, z: -0.09, face: -Math.PI / 2 } };
// the blades, crossed under the heads: one out along −x (spanning the street along x), one out along +z, a hand apart
const POST_BLADES = [new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, 2.86, 0), new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(0, 2.54, 0)];
/** A short street-name blade from the post out along +x (its faces, border and name: postNames). */
function postBlade(pb, M) {
  const on = (g, color, crease = 0.85) => put(pb, g.applyMatrix4(M), color, 0, crease);
  on(new RoundedBoxGeometry(1.3, 0.3, 0.05, 1, 0.024).translate(0.82, 0, 0), PALETTE.streetSign); // (clear of the post: its end's lettering shows)
  on(new THREE.BoxGeometry(0.1, 0.24, 0.07).translate(0.12, 0, 0), PALETTE.signalPole); // its clamp on the post
}
/** The corner post, with its two heads, the pedestrian signals and the crossed blades (~2.4k triangles). */
export function signalPost() {
  const pb = new PartBuilder(), P = PALETTE.signalPole, y = POST.y;
  put(pb, lathe([[0.001, 0], [0.24, 0], [0.24, 0.08], [0.17, 0.14], [0.14, 0.42], [0.12, 0.5], [0.001, 0.5]], 12), P, 0, 0.7); // the base
  put(pb, lathe([[0.11, 0.48], [0.085, 4.2], [0.1, 4.23], [0.001, 4.26]], 12), P, 0, 0.7); // the post and its cap
  for (const h of [POST.ns, POST.ew]) {
    const M = new THREE.Matrix4().makeRotationY(h.face).setPosition(h.x, y, h.z);
    head(pb, M, { plate: false });
    for (const dy of [0.36, -0.36]) put(pb, new THREE.BoxGeometry(0.06, 0.06, 0.22).translate(0, dy, -0.24).applyMatrix4(M), P, 0, 0); // the brackets back to the post
    // the pedestrian signal under it: a small black box, its hand lens unlit
    const Q = new THREE.Matrix4().makeRotationY(h.face).setPosition(h.x * 0.85, 2.12, h.z * 0.85);
    put(pb, new RoundedBoxGeometry(0.3, 0.32, 0.24, 1, 0.03).applyMatrix4(Q), '#2b2e36', 0, 0.85);
    put(pb, new THREE.BoxGeometry(0.22, 0.22, 0.02).translate(0, 0, 0.125).applyMatrix4(Q), '#c8691e', 0, 0);
    put(pb, new THREE.BoxGeometry(0.05, 0.05, 0.2).translate(0, 0, -0.2).applyMatrix4(Q), P, 0, 0);
  }
  for (const M of POST_BLADES) postBlade(pb, M);
  return withFar(pb.build().geometry, signalPostFar());
}
/** Its far model (~120 triangles): the post as a prism, each head, pedestrian signal and blade a box. */
function signalPostFar() {
  const pb = new PartBuilder(), P = PALETTE.signalPole;
  put(pb, lathe([[0.001, 0], [0.24, 0], [0.14, 0.42], [0.11, 0.5], [0.085, 4.2], [0.001, 4.26]], 5), P, 0, 0.7);
  for (const h of [POST.ns, POST.ew]) {
    farHead(pb, new THREE.Matrix4().makeRotationY(h.face).setPosition(h.x, POST.y, h.z), { plate: false });
    farBox(pb, 0.3, 0.32, 0.24, 0, 0, 0, '#2b2e36', new THREE.Matrix4().makeRotationY(h.face).setPosition(h.x * 0.85, 2.12, h.z * 0.85));
  }
  for (const M of POST_BLADES) farBox(pb, 1.3, 0.3, 0.05, 0.82, 0, 0, PALETTE.streetSign, M);
  return pb.build().geometry;
}
/** The post blades' names, both faces of each (street-names.js: slot 0 the blade out along −x, slot 1 along +z). */
export function postNames() {
  const parts = [];
  POST_BLADES.forEach((M, k) => namePanel(parts, M, 0.82, 0, 1.3, 0.3, 0.0262, k));
  const g = mergeGeometries(parts);
  for (const q of parts) q.dispose();
  return g;
}

