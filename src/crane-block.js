// crane-block.js — the concrete block hanging from a construction crane (crane-sites.js): one large
// rectangular block, cast as two matching fractured halves held tight together so it hangs as a single slab.
// Its faces are weathered gray concrete with form seams, tie holes and damp patches, and the crack down the
// middle shows the rebar. It hangs from a spreader beam and four slings under the crane's cable; where it
// lands the two halves slide apart, each its own mesh with its own solid box under it.
//
// The steel pipes (pipeGeom, PIPE_R in crane-drop.js) belong to the flatbed's spill (pipe-spill.js): nothing
// here touches them.
import * as THREE from 'three';
import { PartBuilder } from './car.js';
import { beam, geo } from './easter-eggs.js';

export const BLOCK = {
  H: 1.5, // m: tall
  D: 1.9, // m: deep, along the street
  GAP: 0.58, // m: the cracked gap the two halves open up at impact (wide enough to read as a break in the overhead camera)
  SLING: 1.05, // m: the spreader beam's height above the top of the block
};
export const SLING_TOP = BLOCK.SLING + 0.5; // m above the block's top: where the crane's hook line ends

const CONCRETE = ['#a9a6a1', '#9f9c97', '#b2afa8', '#a3a09b']; // weathered gray, slab by slab
const DARK = '#8b8884', LIGHT = '#bab7b0', RUST = '#8a5636', TIE = '#6e6b68', STEEL = '#9aa0a8';

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E3 = new THREE.Euler(), P3 = new THREE.Vector3(), S3 = new THREE.Vector3();
const mat = (x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0) => M.compose(P3.set(x, y, z), Q.setFromEuler(E3.set(rx, ry, rz, 'YXZ')), S3.set(sx, sy, sz));
const ROD = new THREE.CylinderGeometry(1, 1, 1, 6);
const LOOP = new THREE.TorusGeometry(1, 0.2, 4, 8);
const BOX = new THREE.BoxGeometry(1, 1, 1);

/**
 * One half of the block, `side` = +1 or −1: the way its half runs from the crack (local x = 0) out to its
 * end at `side` · len/2. The long axis is local x, so the pair spans across the road; local y is up, local z
 * along the street. Four cast slabs make up the depth, each with its own few centimetres of jag at the crack.
 */
export function blockHalfGeom(len, side) {
  const pb = new PartBuilder();
  const HL = len / 2, H = BLOCK.H, D = BLOCK.D;
  const jag = [0.03, 0, 0.045, 0.015], dz = D / jag.length;
  jag.forEach((j, i) => {
    const za = -D / 2 + i * dz, x0 = side * j, x1 = side * HL;
    pb.box((x0 + x1) / 2, H / 2, za + dz / 2, Math.abs(x1 - x0), H, dz - 0.004, CONCRETE[i % CONCRETE.length]);
  });
  // the cast coping along the top, a touch wider and paler, and the grubby plinth at the bottom
  // (both start a couple of centimetres in from the crack, so the two halves never share a face)
  pb.box(side * (HL + 0.02) / 2, H + 0.04, 0, HL - 0.02, 0.12, D + 0.05, LIGHT);
  pb.box(side * (HL + 0.02) / 2, 0.1, 0, HL - 0.02, 0.24, D + 0.02, DARK);
  // form seams: two horizontal lifts and one vertical pour joint on each face
  for (const y of [H * 0.38, H * 0.72]) pb.box((side * HL) / 2, y, D / 2 + 0.006, HL * 0.96, 0.035, 0.012, DARK);
  pb.box(side * HL * 0.42, H / 2, D / 2 + 0.006, 0.03, H * 0.66, 0.012, DARK);
  pb.box((side * HL) / 2, H * 0.55, -D / 2 - 0.006, HL * 0.9, 0.03, 0.012, DARK);
  // form-tie holes and the damp and pale patches the weather leaves
  for (const x of [0.22, 0.55, 0.8]) for (const y of [H * 0.36, H * 0.7]) pb.box(side * HL * x, y, D / 2 + 0.008, 0.07, 0.07, 0.02, TIE);
  pb.box(side * HL * 0.3, H * 0.55, D / 2 + 0.003, HL * 0.3, H * 0.18, 0.006, DARK);
  pb.box(side * HL * 0.66, H * 0.25, D / 2 + 0.003, HL * 0.2, H * 0.12, 0.006, LIGHT);
  // the rebar at the crack: three rusted rods poking out of the break (hidden in the other half until it splits)
  for (const [y, z] of [[H * 0.4, -0.5], [H * 0.56, 0.12], [H * 0.74, 0.55]]) {
    geo(pb, ROD, mat(-side * 0.22, y, z, 0.035, 0.44, 0.035, 0, 0, Math.PI / 2), RUST);
  }
  // two cast-in lifting loops on top, one per sling leg
  for (const z of [-0.45, 0.45]) geo(pb, LOOP, mat(side * HL * 0.56, H + 0.05, z, 0.13, 0.13, 0.13), STEEL);
  return pb.build().geometry;
}

/**
 * The rig over the block: a steel spreader beam with four sling legs down to the lifting loops, and the hook
 * block the crane's line comes down to. Local y = 0 is the top of the block.
 */
export function blockSlingGeom(len) {
  const pb = new PartBuilder();
  const HL = len / 2, S = BLOCK.SLING;
  pb.box(0, S, 0, HL * 1.24, 0.16, 0.16, STEEL); // the spreader beam
  for (const s of [-1, 1]) for (const z of [-0.45, 0.45]) {
    beam(pb, [s * HL * 0.56, 0.2, z], [s * HL * 0.56, S - 0.08, z * 0.5], 0.045, '#4a4b52'); // a sling leg
  }
  pb.box(0, S + 0.16, 0, 0.22, 0.32, 0.22, '#3a3b42'); // the hook block
  pb.box(0, S + 0.38, 0, 0.12, 0.22, 0.12, STEEL);
  return pb.build().geometry;
}

/**
 * The rubble the break leaves round the seam: a dozen or so chunks of concrete lying on the road each side
 * of the cracked gap, with a few small chips in the gap itself, and a couple past the ends of the crack.
 * Local origin is the middle of the crack, with y = 0 on the road; the caller turns it to the street.
 */
export function blockRubbleGeom(rng = Math.random) {
  const pb = new PartBuilder();
  for (let i = 0; i < 14; i++) {
    const big = i < 5, s = big ? 0.2 + rng() * 0.16 : 0.09 + rng() * 0.12;
    const side = rng() < 0.5 ? -1 : 1;
    const x = side * (BLOCK.GAP / 2 + 0.12 + rng() * (big ? 0.95 : 0.5)); // out from the seam
    const z = (rng() - 0.5) * (BLOCK.D + 1.2); // along the crack, and a little past both ends
    const y = s * 0.32;
    geo(pb, BOX, mat(x, y, z, s * (1 + rng() * 0.6), s * (0.6 + rng() * 0.5), s * (0.8 + rng() * 0.5), rng() * Math.PI, (rng() - 0.5) * 0.5, (rng() - 0.5) * 0.5), CONCRETE[(i * 3) % CONCRETE.length]);
  }
  for (let i = 0; i < 4; i++) { // chips that fell into the gap itself
    const s = 0.05 + rng() * 0.05;
    geo(pb, BOX, mat((rng() - 0.5) * 0.24, s * 0.3, (rng() - 0.5) * 0.9, s, s * 0.7, s, rng() * Math.PI, (rng() - 0.5) * 0.6, (rng() - 0.5) * 0.6), CONCRETE[1 + (i % 2)]);
  }
  return pb.build().geometry;
}

/**
 * The dust cloud where the block lands: grit and concrete dust thrown out from under it along its long
 * axis, (`ux`, `uz`) being that axis in the world, then a low ring that rolls out over the lanes and up
 * the kerb. Run through the shared drift smoke (effects.js).
 */
export function blockDust(effects, { x, y, z, ux, uz, len, rng = Math.random }) {
  const smoke = effects?.smoke;
  if (!smoke?.spawn) return;
  // the thick of it: many small puffs lifting off the whole length of the break
  for (let i = 0; i < 34; i++) {
    const along = (rng() - 0.5) * (len + 3.6); // out along the block, and a little past both ends
    const under = (rng() - 0.5) * (BLOCK.D + 2.6); // in under it (across the long axis)
    const out = (rng() - 0.5) * 4.6;
    smoke.spawn(
      x + ux * along - uz * under, y + 0.15 + rng() * 1.2, z + uz * along + ux * under,
      ux * out, 1.0 + rng() * 2.6, uz * out, 0.42 + rng() * 0.72, 1.7 + rng() * 1.2,
    );
  }
  // the wave: a low ring of dust running out from under the block in every direction
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + rng() * 0.24;
    const ca = Math.cos(a), sa = Math.sin(a);
    const r = len / 2 + 0.6 + rng() * 3.6;
    const speed = 2.4 + rng() * 2.8;
    smoke.spawn(
      x + (ux * ca - uz * sa) * r, y + 0.2 + rng() * 0.6, z + (uz * ca + ux * sa) * r,
      (ux * ca - uz * sa) * speed, 0.3 + rng() * 1.0, (uz * ca + ux * sa) * speed,
      0.3 + rng() * 0.5, 1.9 + rng() * 1.0,
    );
  }
}
