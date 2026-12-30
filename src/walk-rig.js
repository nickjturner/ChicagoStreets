// walk-rig.js — the jointed figure under walkingPerson() (easter-eggs.js): people.js's body, legs and arms as one skinned
// mesh on hip, knee, shoulder and elbow bones (one draw call a person, the sun's shadow bending with them), and the walk
// that poses it. The walk is the sidewalk crowds' own (materials.js crowdMaterial: crowdRock / crowdLeg), worked out here
// a person at a time: the planted shoe rolls heel → toe with the body riding over it, so it doesn't slide; the knee folds
// only to swing the foot through; the arms swing against the legs, the elbows bending on the forward swing.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const clamp01 = (t) => Math.max(0, Math.min(1, t));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2, HEEL = 0.075, TOE = 0.205; // m: the shoe's back and front corners from the ankle

/** A planted foot q m past its foot-flat moment, on a straight leg H m long: [hip angle, the hips' drop] (crowdRock). */
function rock(q, H) {
  if (q < 0) {
    const a = Math.asin(Math.max(-1, Math.min(1, (HEEL + q) / Math.hypot(H, HEEL)))) - Math.atan2(HEEL, H);
    return [a, H * Math.cos(a) - HEEL * Math.sin(a) - H];
  }
  const a = Math.asin(Math.max(-1, Math.min(1, (q - TOE) / Math.hypot(H, TOE)))) + Math.atan2(TOE, H);
  return [a, H * Math.cos(a) + TOE * Math.sin(a) - H];
}
/** One leg at u of its cycle on a stride of S m: [hip angle, knee bend, the hips' height it allows (null in the air)] (crowdLeg). */
function legAt(u, S, sk, H) {
  const beta = 0.61 - 0.03 * smooth(1.1, 1.6, S), q0 = -0.34 * beta * S;
  if (u < beta) {
    const [a, y] = rock(q0 + u * S, H);
    return [a, 0, y - 0.04 * sk * smooth(beta - 0.05, beta, u)];
  }
  const s = (u - beta) / (1 - beta), hs = rock(q0, H)[0], to = rock(q0 + beta * S, H)[0];
  const a = mix(to, hs - 0.08 * sk, smooth(0, 0.4, s)) + 0.08 * sk * smooth(0.6, 1, s);
  return [a, 0.95 * sk * Math.sin((Math.PI / 2) * Math.min(s / 0.3, 1)) * (1 - smooth(0.5, 1, s)), null];
}

// the bones, in the order the vertices name them
const BODY = 0, LEG = { '-1': 1, 1: 2 }, KNEE = { '-1': 3, 1: 4 }, ARM = { '-1': 5, 1: 6 }, ELBOW = { '-1': 7, 1: 8 };

/** pb (a person() built with `rig`) as one geometry, each vertex on its bones; the limbs back at their joints. */
function skinnedGeometry(pb) {
  const R = pb.rig, s = R.legAt[1][1] / 0.87, hem = pb.fig.skirt || pb.fig.style === 'coat'; // s: their height
  const piece = (b, at, bones) => { // bones(x, y, z) → [bone, weight, bone, weight, …], about the piece's own joint
    const g = b.build().geometry, P = g.getAttribute('position'), n = P.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) bones(P.getX(i), P.getY(i), P.getZ(i)).forEach((v, j) => { (j % 2 ? sw : si)[i * 4 + (j >> 1)] = v; });
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    return at ? g.translate(...at) : g;
  };
  const parts = [piece(pb, null, (x, y) => {
    if (!hem || y > 0.76 * s) return [BODY, 1];
    const w = 0.85 * (1 - smooth(0.62 * s, 0.76 * s, y)), r = smooth(-0.07, 0.07, x); // a skirt's or coat's hem goes with the legs
    return [BODY, 1 - w, LEG[-1], w * (1 - r), LEG[1], w * r];
  })];
  for (const k of [-1, 1]) {
    const ky = R.kneeAt[k][1];
    parts.push(piece(R.legs[k], R.legAt[k], (x, y) => { const w = 1 - smooth(ky - 0.04, ky + 0.03, y); return [LEG[k], 1 - w, KNEE[k], w]; }));
    if (!R.arms[k]) continue;
    const e = R.elbowAt[k]; // (none on a posed arm: a wave, a phone at the ear, stays as built)
    parts.push(piece(R.arms[k], R.armAt[k], (x, y) => { const w = e ? 1 - smooth(e[1] - 0.04, e[1] + 0.04, y) : 0; return [ARM[k], 1 - w, ELBOW[k], w]; }));
  }
  const geo = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return geo;
}

/**
 * The figure on its bones: `far` its person() build (rig: true), `near` the detailed one drawn within `nearR` m (or null).
 * Returns { group, stride, rest, reach, ease, steps, step, legs, arms, knees, elbows, fig } (see walkingPerson).
 */
export function jointedPerson(far, near, material, nearR) {
  const R = far.rig, group = new THREE.Group(), root = new THREE.Group(), H = R.legAt[1][1];
  const bone = (at, parent) => { const b = new THREE.Bone(); if (at) b.position.set(...at); parent.add(b); return b; };
  const body = bone(null, root), legs = {}, knees = {}, arms = {}, elbows = {};
  const bones = [body], still = bone(null, body); // (still: stands in for the joints a figure hasn't got)
  for (const k of [-1, 1]) {
    bones[LEG[k]] = legs[k] = bone(R.legAt[k], body);
    bones[KNEE[k]] = knees[k] = bone(R.kneeAt[k], legs[k]);
    if (R.arms[k]) arms[k] = bone(R.armAt[k], body);
    if (R.arms[k] && R.elbowAt[k]) elbows[k] = bone(R.elbowAt[k], arms[k]);
    bones[ARM[k]] = arms[k] ?? still;
    bones[ELBOW[k]] = elbows[k] ?? still;
  }
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones); // (their inverses taken here, as built)
  // the bones about the figure's own root, not the world: single floats are too coarse 2 km out for a face's thin paint
  const inv = new THREE.Matrix4(), m = new THREE.Matrix4();
  skeleton.update = function update() {
    inv.copy(root.matrixWorld).invert();
    for (let i = 0; i < this.bones.length; i++) m.multiplyMatrices(inv, this.bones[i].matrixWorld).multiply(this.boneInverses[i]).toArray(this.boneMatrices, i * 16);
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  };
  const mesh = (pb) => {
    const o = new THREE.SkinnedMesh(skinnedGeometry(pb), material);
    o.bindMode = THREE.DetachedBindMode;
    o.bind(skeleton, new THREE.Matrix4());
    o.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.5); // (any pose: arms up, a full stride)
    o.castShadow = true;
    o.geometry.addEventListener('dispose', () => skeleton.dispose()); // (callers dispose the geometries: the bones' texture goes too)
    return o;
  };
  if (near) {
    const l = new THREE.LOD();
    l.addLevel(mesh(near), 0);
    l.addLevel(mesh(far), nearR);
    root.add(l);
  } else root.add(mesh(far));
  group.add(root);

  const skirt = R.legs[1] && far.fig.skirt, STEP = 0.75 * far.fig.k; // metres a step
  const rest = () => {
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    for (const k of [-1, 1]) for (const b of [legs[k], knees[k], arms[k], elbows[k]]) b?.rotation.set(0, 0, 0);
  };
  // how far below the hips leg k's shoe comes as it's posed (its lower corner, heel or toe), the body leaning `lean`
  const thigh = -R.kneeAt[1][1], shin = H - thigh;
  const reach = (k, lean = 0) => {
    const a = legs[k].rotation.x + lean, f = a + knees[k].rotation.x;
    return thigh * Math.cos(a) + shin * Math.cos(f) + Math.max(TOE * Math.sin(f), -HEEL * Math.sin(f));
  };
  const stride = (dist, legAmp = 0.42, armAmp = 0.34, len = 2 * STEP) => {
    const on = smooth(0, STEP * 0.8, dist), u1 = (((dist / len) % 1) + 1) % 1, u2 = (u1 + 0.5) % 1; // (off from a stand over the first step)
    const S = len * on * clamp01(legAmp / 0.42) * (skirt ? 0.9 : 1), sk = Math.sqrt(clamp01(S / 0.9));
    const run = smooth(0.6, 0.8, legAmp) * on; // past a walk: a run, the knees driving through, the elbows held bent
    const g = { '-1': legAt(u1, S, sk, H), 1: legAt(u2, S, sk, H) };
    let y = Math.max(g[-1][2] ?? -1, g[1][2] ?? -1); // (whichever foot holds the body highest: none goes through the ground)
    const amp = armAmp / 0.34;
    for (const k of [-1, 1]) {
      const u = k < 0 ? u1 : u2, sw = Math.cos(TAU * (u - 0.04));
      let [hip, knee] = g[k];
      if (run > 0) {
        const c = Math.cos(TAU * u); // (1: this foot out ahead)
        hip = mix(hip, -0.18 - legAmp * c, run);
        knee = mix(knee, 0.3 + 1.25 * Math.max(0, -Math.sin(TAU * (u + 0.04))), run);
      }
      legs[k].rotation.x = hip;
      knees[k].rotation.x = knee;
      if (arms[k]) arms[k].rotation.x = mix((-0.05 * on + 0.28 * sw) * sk * amp, armAmp * sw, run);
      if (elbows[k]) elbows[k].rotation.x = -mix((0.16 + 0.22 * (0.5 - 0.5 * sw)) * sk * Math.min(1, amp), 1.35, run);
    }
    // a run: off the ground with the legs apart, down on the foot passing under (never through the ground)
    if (run > 0) y = mix(y, Math.max(-0.1 + 0.02 * Math.cos(2 * TAU * u1), Math.max(reach(-1), reach(1)) - H), run);
    root.position.y = y;
  };
  // s of a len-metre walk as a whole number of steps; and how much of the stride is on there (0 at both ends: standing)
  const steps = (s, len) => (len > 0 ? (s / len) * Math.max(1, Math.round(len / STEP)) * STEP : 0);
  const ease = (s, len) => smooth(0, Math.min(STEP * 0.8, len / 2), Math.min(s, len - s));
  return { group, stride, rest, reach, ease, steps, step: STEP, legs, arms, knees, elbows, fig: far.fig };
}
